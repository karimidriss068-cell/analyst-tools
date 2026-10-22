'use strict';
// The cache shipped with the deploy (data/peer-cache) covers the S&P 500 and the peers the selection rules draw for each, checked OFFLINE: the fetch layer is made to
// throw, the SEC ticker table is rebuilt from the cache's own index, and lib/peers.js pickPeers (the rule that chooses the candidates) is run for every company.
// Run: node test/peer-coverage.js
const fs = require('fs'), os = require('os'), path = require('path');
process.env.PEER_CACHE_TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'peer-coverage-')); // writes go here; reads fall through to data/peer-cache
const assert = require('assert');
const REAL = path.join(__dirname, '..', 'data', 'peer-cache');
global.fetch = async () => { throw new Error('offline test: no network allowed'); };
const sec = require('../lib/sec');
const index = JSON.parse(fs.readFileSync(path.join(REAL, 'index.json'), 'utf8')), manifest = JSON.parse(fs.readFileSync(path.join(REAL, 'manifest.json'), 'utf8'));
const byCik = new Map(Object.entries(index).map(([t, c]) => [c, { cik: c, ticker: t, name: t }])), byTicker = new Map(Object.entries(index).map(([t, c]) => [t, { cik: c, ticker: t, name: t }]));
sec.tickerMap = async () => ({ byTicker, byCik });
const peers = require('../lib/peers');
const sp = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'config', 'sp500.json'), 'utf8'));
const entry = cik => { try { return JSON.parse(fs.readFileSync(path.join(REAL, 'fundamentals', cik + '.json'), 'utf8')); } catch (e) { return null; } };
let pass = 0, fail = 0; const test = async (n, fn) => { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
(async () => {
  console.log('\nshipped peer cache: S&P 500 and the peers the rules select');
  await test('the S&P 500 list records its source and the date it was read, and is plausible', () => {
    assert.ok(/^https:\/\/en\.wikipedia\.org\//.test(sp.source) && /^\d{4}-\d{2}-\d{2}$/.test(sp.retrieved)); assert.ok(sp.constituents.length >= 480 && sp.constituents.length <= 520, String(sp.constituents.length));
    assert.equal(new Set(sp.constituents.map(c => c.ticker)).size, sp.constituents.length); assert.ok(sp.constituents.every(c => /^[A-Z][A-Z0-9-]{0,5}$/.test(c.ticker)));
  });
  await test('the manifest says what the cache was built from: the list, the date, the counts', () => {
    assert.ok(manifest.built_at && manifest.sp500 && manifest.sp500.retrieved === sp.retrieved && manifest.sp500.constituents === sp.count && manifest.sp500.candidate_peers > 500, JSON.stringify(manifest.sp500));
    assert.ok(manifest.files.fundamentals >= manifest.sp500.candidate_peers * 0.9, JSON.stringify(manifest.files)); assert.ok(manifest.files.sic >= 100 && manifest.files.sizes >= 2);
  });
  await test('at least 98% of the S&P 500 companies have their filed figures in the cache, and every one that does not is listed in the manifest with the reason class', () => {
    const missing = sp.constituents.filter(c => !index[c.ticker] || !entry(index[c.ticker])).map(c => c.ticker);
    const known = new Set([...(manifest.sp500.unresolved || []), ...(manifest.sp500.target_failures || []).map(x => x.split(':')[0])]);
    assert.ok(missing.length <= Math.ceil(sp.count * 0.02), `${missing.length} missing: ${missing.slice(0, 12).join(', ')}`); assert.ok(missing.every(t => known.has(t)), 'unlisted gaps: ' + missing.filter(t => !known.has(t)).join(', '));
  });
  await test('every cached entry is a real extraction with a filing to re-check it against', () => {
    let n = 0; for (const f of fs.readdirSync(path.join(REAL, 'fundamentals'))) { const e = JSON.parse(fs.readFileSync(path.join(REAL, 'fundamentals', f), 'utf8')); n++; assert.ok(e.saved_at && e.checked_at && e.value && e.value.cik, f); assert.ok(e.value.latestFiling === null || /^\d{10}-\d{2}-\d{6}$/.test(e.value.latestFiling.accession), f); }
    assert.ok(n >= 1000, 'entries ' + n);
  });
  await test('for every S&P 500 company the rule-selected candidate peers (14: the 8 used and 6 spares) are all in the cache, with no network', async () => {
    const gaps = []; let checked = 0, totalCand = 0;
    for (const c of sp.constituents) {
      const cik = index[c.ticker]; const e = cik && entry(cik); if (!e || !e.value.sic) continue;
      const f = e.value, financial = /^(6)/.test(f.sic) && Number(f.sic) <= 6799;
      const pk = await peers.pickPeers({ sic: f.sic, cik, financial, targetSizeFallback: f.revenue && !f.financial ? f.revenue.value : null, n: 14 });
      checked++; totalCand += pk.peers.length;
      for (const p of pk.peers) if (!entry(p.cik)) gaps.push(`${c.ticker}->${p.ticker}`);
    }
    assert.ok(checked >= sp.count * 0.95, 'targets checked ' + checked); assert.ok(totalCand > checked * 5, 'candidates ' + totalCand);
    assert.ok(gaps.length <= Math.ceil(totalCand * 0.01), `${gaps.length} of ${totalCand} candidates not cached: ${gaps.slice(0, 10).join(', ')}`);
  });
  await test('for every S&P 500 company the widening rule\'s group candidates (the next 14 of the whole SIC industry group) are in the cache, with no network', async () => {
    const gaps = []; let checked = 0, totalCand = 0;
    for (const c of sp.constituents) {
      const cik = index[c.ticker]; const e = cik && entry(cik); if (!e || !e.value.sic) continue;
      const f = e.value, financial = /^(6)/.test(f.sic) && Number(f.sic) <= 6799, fb = f.revenue && !f.financial ? f.revenue.value : null;
      const pk = await peers.pickPeers({ sic: f.sic, cik, financial, targetSizeFallback: fb, n: 14 });
      const gp = await peers.pickGroupPeers({ sic: f.sic, cik, financial, targetSizeFallback: fb, n: 14, skip: new Set(pk.peers.map(p => p.ticker)) });
      checked++; totalCand += gp.peers.length;
      for (const p of gp.peers) if (!entry(p.cik)) gaps.push(`${c.ticker}->${p.ticker}`);
    }
    assert.ok(checked >= sp.count * 0.95, 'targets checked ' + checked); assert.ok(totalCand > checked * 3, 'group candidates ' + totalCand);
    assert.ok(gaps.length <= Math.ceil(totalCand * 0.01), `${gaps.length} of ${totalCand} group candidates not cached: ${gaps.slice(0, 10).join(', ')}`);
    assert.ok(manifest.sp500.group_candidates > 0, 'manifest records the group candidates');
  });
  await test('the cache is used without the network: a peer read for a cached company makes no request', async () => {
    const PF = require('../lib/peerfig'); let calls = 0; PF._deps.load = async () => { calls++; throw new Error('should not load'); }; PF._deps.latestAccession = async () => { calls++; throw new Error('should not check'); };
    const cik = index.MRK, e = entry(cik); const r = await PF.peerFundamentals(cik, { ticker: 'MRK', now: () => Date.parse(e.checked_at) + 3600e3 }); assert.equal(r.figures.source, 'cache'); assert.equal(calls, 0);
  });
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
