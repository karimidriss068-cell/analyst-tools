#!/usr/bin/env node
'use strict';
// test/fixtures/da-revenue/<TICKER>.json: trimmed real SEC companyfacts (revenue, operating income, net income and every D&A / amortization tag,
// periods ending on or after 2023-06-30) + submissions header, for the D&A and revenue-selection tests.
// usage: node scripts/make-da-fixture.js ABBV MCD TMO WMT JNJ
const fs = require('fs');
const path = require('path');
const sec = require('../lib/sec');
const X = require('../lib/xbrl');
const out = path.join(__dirname, '..', 'test', 'fixtures', 'da-revenue');
const KEEP = [...X.TAGS.revenue, ...X.TAGS.da, ...X.TAGS.operatingIncome, ...X.TAGS.netIncome, 'OtherDepreciationAndAmortization', ...X.AMORT_TAGS];
(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const t of process.argv.slice(2)) {
    const ent = await sec.resolveTicker(t);
    const f = await sec.getFacts(ent.cik), sub = await sec.getSubmissions(ent.cik);
    const facts = { 'us-gaap': {} };
    for (const tag of new Set(KEEP)) {
      const c = (f.facts['us-gaap'] || {})[tag];
      if (!c) continue;
      const units = {};
      for (const [u, arr] of Object.entries(c.units)) units[u] = arr.filter(o => o.end >= '2023-06-30');
      facts['us-gaap'][tag] = { label: c.label, units };
    }
    const r = sub.filings.recent, keep = r.form.map((x, i) => i).filter(i => /^10-[KQ]/.test(r.form[i])).slice(0, 12);
    const recent = {};
    for (const k of Object.keys(r)) if (Array.isArray(r[k])) recent[k] = keep.map(i => r[k][i]);
    fs.writeFileSync(path.join(out, t + '.json'), JSON.stringify({ ticker: t, cik: sec.pad10(ent.cik), facts: { cik: ent.cik, entityName: f.entityName, facts }, submissions: { cik: ent.cik, name: sub.name, sic: sub.sic, sicDescription: sub.sicDescription, filings: { recent } } }));
    console.log('wrote', t);
  }
})();
