#!/usr/bin/env node
'use strict';
// Builds / refreshes the peer cache that ships with the deploy (data/peer-cache): each peer's FILED XBRL figures, the industry (SIC) lists and the size tables.
// Refresh rule: a peer's figures are re-read ONLY when its latest 10-K / 10-Q accession in EDGAR submissions differs from the cached one (data.sec.gov sends no ETag,
// so the accession is the freshness test; the same one `npm run refresh` uses for "what's new"). Unchanged peers cost one small request.
// Usage: node scripts/refresh-peer-cache.js [--from-fixtures] [--sp500] [--mix] [--force] [TICKER ...]   (SEC_USER_AGENT should carry a contact email)
//   --sp500          every company in config/sp500.json (see scripts/update-sp500-list.js) AND the peer candidates the selection rules would draw for each
//                    (lib/peers.js pickPeers, 14 candidates: the 8 peers used plus 6 spares), so any S&P 500 memo finds its peers' figures in the shipped cache.
//                    Also the next 14 candidates of each target's whole SIC industry group (lib/peers.js pickGroupPeers), which the widening rule
//                    reads when fewer than 4 peers have a meaningful multiple. About 2,500 companies; the first full run takes about an hour, later runs only re-read companies that have filed.
//   --from-fixtures  the companies and peers of the frozen test memos, plus the industry (SIC) lists and size tables
//   --mix            revenue mixes of the deep-memo peers (deep memos only; large 10-K downloads, not done for the S&P 500 set)
// Writes data/peer-cache/** and data/peer-cache/manifest.json (what was built, when, from which list). Commit the result.
const path = require('path'), fs = require('fs');
process.env.PEER_CACHE_TMP_DIR = process.env.PEER_CACHE_TMP_DIR || path.join(__dirname, '..', 'data', 'peer-cache'); // write straight into the shipped directory
const { peerFundamentals } = require('../lib/peerfig');
const { cikBySic, } = require('../lib/peers');
const S = require('../lib/sec');
const persist = require('../lib/persist');
const { peerMix } = require('../lib/mixcache');
(async () => {
  const args = process.argv.slice(2), force = args.includes('--force');
  const tickers = new Set(args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--limit').map(S.normTicker)), sics = new Set(['2833', '2834', '2835', '2836', '3841', '3842', '3845']);
  if (args.includes('--from-fixtures')) {
    const dir = path.join(__dirname, '..', 'test', 'fixtures', 'memo');
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
      const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      tickers.add(m.entity.ticker); for (const p of (m.data.val && m.data.val.peers) || []) tickers.add(p.ticker);
      const sic = m.data.fil && m.data.fil.entity && m.data.fil.entity.sic; if (sic) sics.add(String(sic));
    }
  }
  const tm = await S.tickerMap(), log = [];
  let live = 0, same = 0, failed = 0;
  const manifest = { built_at: new Date().toISOString(), fundamentals_note: 'Peers\' filed XBRL figures (lib/xbrl.js getFundamentals); a copy is re-checked by its latest 10-K / 10-Q accession when older than 6 hours.' };
  if (args.includes('--sp500')) {
    const sp = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'sp500.json'), 'utf8'));
    const { pickPeers, pickGroupPeers } = require('../lib/peers'), { pmap } = S, groupCand = new Set();
    const li = args.indexOf('--limit'), targets = sp.constituents.map(c => c.ticker).slice(0, li >= 0 ? Number(args[li + 1]) : undefined), unresolved = [], cand = new Set(), failures = [];
    let done = 0;
    const stamp = () => process.stdout.write(`\r${done}/${targets.length} targets, ${cand.size} candidate peers so far   `);
    await pmap(targets, 3, async t => {
      const row = tm.byTicker.get(t); if (!row) { unresolved.push(t); done++; return; }
      try {
        const r = await peerFundamentals(row.cik, { ticker: t, log, ttlMs: 0 }); r.figures.source === 'live' ? live++ : same++;
        const f = r.f, financial = /^(6)/.test(f.sic || '') && Number(f.sic) <= 6799;
        if (f.sic) {
          const pk = await pickPeers({ sic: f.sic, cik: row.cik, financial, targetSizeFallback: f.revenue && !f.financial ? f.revenue.value : null, n: 14, log }); for (const p of pk.peers) cand.add(p.ticker);
          // the widening rule's step 1 (lib/comps.js): the next 14 of the whole SIC industry group, nearest in size; cached for every target because whether the
          // rule runs depends on live prices
          const gp = await pickGroupPeers({ sic: f.sic, cik: row.cik, financial, targetSizeFallback: f.revenue && !f.financial ? f.revenue.value : null, n: 14, skip: new Set(pk.peers.map(p => p.ticker)), log });
          for (const p of gp.peers) { cand.add(p.ticker); groupCand.add(p.ticker); }
        }
      } catch (e) { failures.push(`${t}: ${e.message}`); }
      done++; if (done % 10 === 0) stamp();
    });
    stamp(); console.log('');
    for (const t of cand) tickers.add(t);
    for (const t of targets) tickers.add(t);
    manifest.sp500 = { source: sp.source, retrieved: sp.retrieved, constituents: sp.count, unresolved, target_failures: failures, candidate_peers: cand.size, group_candidates: groupCand.size };
    console.log(`S&P 500: ${targets.length - unresolved.length} resolved, ${unresolved.length} not in company_tickers.json (${unresolved.join(', ')}), ${failures.length} failed, ${cand.size} candidate peers`);
  }
  const quiet = tickers.size > 200;
  const missing = [];
  await S.pmap([...tickers].sort(), 3, async t => {
    const row = tm.byTicker.get(t); if (!row) { if (!quiet) console.log(`${t.padEnd(7)} not in company_tickers.json`); missing.push(t); return; }
    try {
      const r = await peerFundamentals(row.cik, { ticker: t, log, ttlMs: 0 });
      const lf = r.figures.latest_filing;
      if (!quiet) console.log(`${t.padEnd(7)} ${r.figures.source.padEnd(14)} ${lf ? lf.form + ' filed ' + lf.filed + ' period ' + lf.period_end : 'no periodic filing'}${r.figures.error ? '  ERROR ' + r.figures.error : ''}`);
      if (r.figures.source === 'live') live++; else if (r.figures.source === 'cache') same++; else { failed++; console.log(`${t} ${r.figures.source}: ${r.figures.error}`); }
    } catch (e) { failed++; console.log(`${t.padEnd(7)} FAILED ${e.message}`); }
  });
  manifest.fundamentals_requested = tickers.size; manifest.fundamentals_failed = failed; manifest.not_in_company_tickers = missing;
  for (const sic of [...sics].sort()) { try { const s = await cikBySic(sic, 40, log); console.log(`SIC ${sic}: ${s.size} registrants`); } catch (e) { failed++; console.log(`SIC ${sic} FAILED ${e.message}`); } }
  try { const { pickPeers } = require('../lib/peers'); const sz = await require('../lib/peers')._sizeProxy(false, log); console.log(`size table (revenue): ${sz.sizes.size} companies, ${sz.source}`); const fz = await require('../lib/peers')._sizeProxy(true, log); console.log(`size table (assets): ${fz.sizes.size} companies, ${fz.source}`); } catch (e) { failed++; console.log('size tables FAILED ' + e.message); }
  // revenue mix of each deep-memo peer (from its latest 10-K inline XBRL), keyed by the 10-K accession: a filed document never changes, so it is read once
  if (args.includes('--mix')) {
    const prov = require('../lib/providers/edgar'), Dc = require('../lib/memo/doc'), Seg = require('../lib/memo/segments'), Drv = require('../lib/memo/drivers');
    const mt = new Set(); const dir = path.join(__dirname, '..', 'test', 'fixtures', 'memo');
    for (const f of fs.readdirSync(dir).filter(f => /-deep\.json$/.test(f))) { const m = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); for (const p of (m.data.val && m.data.val.peers) || []) mt.add(p.ticker); }
    let got = 0, kept = 0;
    for (const t of [...mt].sort()) {
      const row = tm.byTicker.get(t); if (!row) continue;
      try {
        const mixOf = (html, period) => Drv.revenueMix(Seg.revenueBreakdown(html, period), Drv.memberLabels(html)) || null;
        const before = persist.get('k10ptr', row.cik);
        const mix = await peerMix({ getFilingIndex: e => prov.getFilingIndex(e), getDocumentHtml: u => prov.getDocumentHtml(u), latest10K: Dc.latest10K, mixOf }, { ...row, ticker: t }, { log });
        if (before) kept++; else got++;
        console.log(`mix ${t.padEnd(6)} ${mix ? mix.length + ' lines' : 'none'}`);
      } catch (e) { failed++; console.log(`mix ${t} FAILED ${e.message}`); }
    }
    console.log(`revenue mix: ${got} read, ${kept} already cached`);
  }
  try {
    const count = d => { try { return fs.readdirSync(path.join(process.env.PEER_CACHE_TMP_DIR, d)).length; } catch (e) { return 0; } };
    const prev = (() => { try { return JSON.parse(fs.readFileSync(path.join(process.env.PEER_CACHE_TMP_DIR, 'manifest.json'), 'utf8')); } catch (e) { return {}; } })();
    Object.assign(manifest, { files: { fundamentals: count('fundamentals'), sic: count('sic'), sizes: count('sizes'), mix: count('mix'), k10ptr: count('k10ptr') } });
    if (!manifest.sp500 && prev.sp500) manifest.sp500 = prev.sp500; // a partial refresh keeps the record of the last full S&P 500 build
    fs.writeFileSync(path.join(process.env.PEER_CACHE_TMP_DIR, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    console.log('manifest written: ' + JSON.stringify(manifest.files) + '; index.json: ' + require('./peer-cache-index').build() + ' tickers');
  } catch (e) { console.log('manifest not written: ' + e.message); }
  console.log(`done: ${live} re-read (new filing or first copy), ${same} unchanged, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
