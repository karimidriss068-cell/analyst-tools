#!/usr/bin/env node
'use strict';
// Builds / refreshes the peer cache that ships with the deploy (data/peer-cache): each peer's FILED XBRL figures, the industry (SIC) lists and the size tables.
// Refresh rule: a peer's figures are re-read ONLY when its latest 10-K / 10-Q accession in EDGAR submissions differs from the cached one (data.sec.gov sends no ETag,
// so the accession is the freshness test; the same one `npm run refresh` uses for "what's new"). Unchanged peers cost one small request.
// Usage: node scripts/refresh-peer-cache.js [--from-fixtures] [--force] [TICKER ...]   (SEC_USER_AGENT should carry a contact email)
const path = require('path'), fs = require('fs');
process.env.PEER_CACHE_TMP_DIR = process.env.PEER_CACHE_TMP_DIR || path.join(__dirname, '..', 'data', 'peer-cache'); // write straight into the shipped directory
const { peerFundamentals } = require('../lib/peerfig');
const { cikBySic, } = require('../lib/peers');
const S = require('../lib/sec');
const persist = require('../lib/persist');
(async () => {
  const args = process.argv.slice(2), force = args.includes('--force');
  const tickers = new Set(args.filter(a => !a.startsWith('--')).map(S.normTicker)), sics = new Set(['2833', '2834', '2835', '2836', '3841', '3842', '3845']);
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
  for (const t of [...tickers].sort()) {
    const row = tm.byTicker.get(t); if (!row) { console.log(`${t.padEnd(7)} not in company_tickers.json`); failed++; continue; }
    try {
      const r = await peerFundamentals(row.cik, { ticker: t, log, ttlMs: force ? 0 : 0 });
      const lf = r.figures.latest_filing;
      console.log(`${t.padEnd(7)} ${r.figures.source.padEnd(14)} ${lf ? lf.form + ' filed ' + lf.filed + ' period ' + lf.period_end : 'no periodic filing'}${r.figures.error ? '  ERROR ' + r.figures.error : ''}`);
      if (r.figures.source === 'live') live++; else if (r.figures.source === 'cache') same++; else failed++;
    } catch (e) { failed++; console.log(`${t.padEnd(7)} FAILED ${e.message}`); }
  }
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
        const k = Dc.latest10K(await prov.getFilingIndex({ cik: row.cik })); if (!k) { console.log(`mix ${t.padEnd(6)} no 10-K`); continue; }
        const key = `${row.cik}-${k.accession}`; if (persist.get('mix', key)) { kept++; continue; }
        const html = await prov.getDocumentHtml(S.filingUrl(row.cik, k.accession) + k.primaryDoc);
        const b = Seg.revenueBreakdown(html, k.reportDate), mix = Drv.revenueMix(b, Drv.memberLabels(html)) || null, at = new Date().toISOString();
        persist.put('mix', key, { value: mix, saved_at: at, checked_at: at }); got++; console.log(`mix ${t.padEnd(6)} ${k.accession} ${mix ? mix.length + ' lines' : 'none'}`);
      } catch (e) { failed++; console.log(`mix ${t} FAILED ${e.message}`); }
    }
    console.log(`revenue mix: ${got} read, ${kept} already cached`);
  }
  console.log(`done: ${live} re-read (new filing or first copy), ${same} unchanged, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})();
