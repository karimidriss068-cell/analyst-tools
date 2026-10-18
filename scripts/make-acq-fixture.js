#!/usr/bin/env node
'use strict';
// test/fixtures/acquisitions/<TICKER>/: real inputs for lib/memo/acquisitions.js.
//   tenk-ix.html     the xbrli contexts and ix:nonFraction elements of the latest 10-K that the module reads (acquisition + yearly-total elements)
//   rows.json        the 10-K / 8-K rows of the SEC filing index (8-Ks with Item 2.01 are kept in full; others trimmed)
//   8k-<accn>.html   the first 40 KB of each Item 2.01 8-K primary document
// usage: node scripts/make-acq-fixture.js JNJ ABBV
const fs = require('fs');
const path = require('path');
const sec = require('../lib/sec');
const { filingRows, latestFiling } = require('../lib/filings');
const names = require('../lib/memo/acquisitions');
const ROOT = path.join(__dirname, '..', 'test', 'fixtures', 'acquisitions');
const RELEVANT = /BusinessCombination|PaymentsToAcquireBusinesses|BusinessAcquisition|GoodwillAcquiredDuringPeriod|FinitelivedIntangibleAssetsAcquired|us-gaap:Goodwill"/;
(async () => {
  for (const t of process.argv.slice(2)) {
    const ent = await sec.resolveFilerEntity(t), sub = await sec.getSubmissions(ent.cik), rows = filingRows(sub);
    const k = await latestFiling(sub, ent.cik, '10-K');
    const html = await sec.secFetch(k.url, { text: true, ttlMs: 0 });
    const facts = [...html.matchAll(/<ix:nonFraction\b[^>]*>[\s\S]*?<\/ix:nonFraction>/g)].map(m => m[0]).filter(f => RELEVANT.test(f));
    const refs = new Set(facts.map(f => /contextRef="([^"]+)"/.exec(f)[1]));
    const ctxs = [...html.matchAll(/<xbrli:context\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/xbrli:context>/g)].filter(m => refs.has(m[1])).map(m => m[0]);
    const dir = path.join(ROOT, t);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'tenk-ix.html'), `<html><body><xbrli:xbrl>${ctxs.join('')}</xbrli:xbrl>${facts.join('')}</body></html>`);
    const keep = rows.filter(r => (/^8-K/.test(r.form) && /(^|,)\s*2\.01\s*(,|$)/.test(r.items || '')) || r === rows[rows.length - 1] || /^10-K$/.test(r.form)).map(r => ({ form: r.form, filed: r.filed, reportDate: r.reportDate, accession: r.accession, primaryDoc: r.primaryDoc, items: r.items }));
    // the oldest row of the index decides whether the window is truncated: keep the real oldest filing date
    const oldest = rows[rows.length - 1];
    fs.writeFileSync(path.join(dir, 'rows.json'), JSON.stringify({ cik: ent.cik, tenk: { accession: k.accession, url: k.url, filed: k.filed }, oldest_filed: oldest.filed, rows: keep }, null, 1));
    let n = 0;
    for (const r of keep.filter(r => /^8-K/.test(r.form) && /2\.01/.test(r.items || '')).slice(0, 4)) {
      const h = await sec.secFetch(sec.filingUrl(ent.cik, r.accession) + r.primaryDoc, { text: true, ttlMs: 0 });
      const i = h.search(/item\s*2\.01/i);
      fs.writeFileSync(path.join(dir, `8k-${r.accession}.html`), h.slice(Math.max(0, i - 2000), Math.max(0, i - 2000) + 40000));
      n++;
    }
    console.log(t, 'facts', facts.length, 'contexts', ctxs.length, '8-K 2.01 kept', keep.filter(r => /^8-K/.test(r.form)).length, 'docs', n);
  }
})();
