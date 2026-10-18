#!/usr/bin/env node
'use strict';
// test/fixtures/coregistrant/: trimmed real SEC records for Prologis (PLD: combined 10-Q of Prologis, Inc. and Prologis, L.P.; the newest facts are
// listed under the co-registrant's CIK) and Realty Income (O: a normal single-registrant filer, the negative case).
// usage: node scripts/make-coreg-fixture.js
const fs = require('fs');
const path = require('path');
const sec = require('../lib/sec');
const out = path.join(__dirname, '..', 'test', 'fixtures', 'coregistrant');
const TAGS = ['Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'NetIncomeLoss', 'Assets'];
const trimFacts = f => { const o = { cik: f.cik, entityName: f.entityName, facts: { 'us-gaap': {} } }; for (const t of TAGS) { const c = (f.facts['us-gaap'] || {})[t]; if (!c) continue; const units = {}; for (const [u, a] of Object.entries(c.units)) units[u] = a.filter(x => x.end >= '2025-01-01'); o.facts['us-gaap'][t] = { label: c.label, units }; } return o; };
const trimSub = s => { const r = s.filings.recent, keep = r.form.map((f, i) => i).filter(i => /^10-[KQ]/.test(r.form[i])).slice(0, 8); const recent = {}; for (const k of Object.keys(r)) if (Array.isArray(r[k])) recent[k] = keep.map(i => r[k][i]); return { cik: s.cik, name: s.name, sic: s.sic, filings: { recent } }; };
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const w = (n, o) => fs.writeFileSync(path.join(out, n), typeof o === 'string' ? o : JSON.stringify(o));
  const meta = {};
  for (const t of ['PLD', 'O']) {
    const ent = await sec.resolveTicker(t), sub = await sec.getSubmissions(ent.cik), r = sub.filings.recent;
    const i = r.form.findIndex(f => /^10-[KQ]$/.test(f)), accn = r.accessionNumber[i];
    const idx = await sec.secFetch(`https://www.sec.gov/Archives/edgar/data/${Number(ent.cik)}/${accn.replace(/-/g, '')}/${accn}-index.htm`, { text: true, ttlMs: 0 });
    const others = [...new Set([...idx.matchAll(/CIK=(\d{10})/g)].map(m => m[1]))].filter(c => c !== sec.pad10(ent.cik));
    w(`${t}-facts.json`, trimFacts(await sec.getFacts(ent.cik)).facts ? trimFacts(await (async () => { const raw = await sec.secFetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${sec.pad10(ent.cik)}.json`, { ttlMs: 0 }); return raw; })()) : {});
    w(`${t}-submissions.json`, trimSub(sub));
    w(`${t}-index.html`, idx.slice(0, 60000));
    for (const c of others) w(`${t}-co-${c}-facts.json`, trimFacts(await sec.secFetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${c}.json`, { ttlMs: 0 })));
    meta[t] = { cik: sec.pad10(ent.cik), accession: accn, form: r.form[i], period: r.reportDate[i], co_registrants: others };
  }
  w('meta.json', meta);
  console.log(JSON.stringify(meta));
})();
