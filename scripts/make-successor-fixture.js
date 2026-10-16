#!/usr/bin/env node
'use strict';
// Builds test/fixtures/xom-successor/*.json: trimmed copies of the real SEC records for a holding-company reorganisation
// (default XOM: ExxonMobil Holdings Corp, CIK 0002115436, successor of Exxon Mobil Corp, CIK 0000034088).
// usage: node scripts/make-successor-fixture.js [TICKER] [PREDECESSOR_CIK]
const fs = require('fs');
const path = require('path');
const sec = require('../lib/sec');
const TAGS = ['Revenues', 'NetIncomeLoss', 'EarningsPerShareDiluted', 'Assets'];
const out = path.join(__dirname, '..', 'test', 'fixtures', 'xom-successor');
function trimFacts(f, since) {
  const t = { cik: f.cik, entityName: f.entityName, facts: { 'us-gaap': {} } };
  for (const tag of TAGS) {
    const src = (f.facts['us-gaap'] || {})[tag];
    if (!src) continue;
    const units = {};
    for (const [u, arr] of Object.entries(src.units)) units[u] = arr.filter(o => o.end >= since);
    t.facts['us-gaap'][tag] = { label: src.label, units };
  }
  return t;
}
function trimSub(s, n) {
  const r = s.filings.recent, keep = [];
  r.form.forEach((f, i) => { if (/^10-[KQ]$/.test(f) || keep.length < n) keep.push(i); });
  const recent = {};
  for (const k of Object.keys(r)) if (Array.isArray(r[k])) recent[k] = keep.slice(0, 60).map(i => r[k][i]);
  return { cik: s.cik, name: s.name, sic: s.sic, sicDescription: s.sicDescription, tickers: s.tickers, filings: { recent } };
}
(async () => {
  const ticker = process.argv[2] || 'XOM', predCik = sec.pad10(process.argv[3] || '34088');
  const ent = await sec.resolveTicker(ticker);
  fs.mkdirSync(out, { recursive: true });
  const w = (n, o) => fs.writeFileSync(path.join(out, n), JSON.stringify(o));
  w('successor-facts.json', trimFacts(await sec.getFacts(ent.cik), '2024-01-01'));
  w('predecessor-facts.json', trimFacts(await sec.getFacts(predCik), '2024-01-01'));
  w('successor-submissions.json', trimSub(await sec.getSubmissions(ent.cik), 15));
  w('predecessor-submissions.json', trimSub(await sec.getSubmissions(predCik), 15));
  w('meta.json', { ticker, successor_cik: sec.pad10(ent.cik), predecessor_cik: predCik, fetched: new Date().toISOString() });
  console.log('wrote', out);
})();
