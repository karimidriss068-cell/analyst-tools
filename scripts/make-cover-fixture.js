#!/usr/bin/env node
'use strict';
// Builds test/fixtures/cover-shares/<TICKER>.{html,json}: the cover-page share facts of the real latest 10-K/10-Q (only the xbrli contexts
// and ix:nonFraction elements that carry dei:EntityCommonStockSharesOutstanding) plus the weighted-average diluted count from companyfacts.
// usage: node scripts/make-cover-fixture.js GOOGL META BRK-B JNJ
const fs = require('fs');
const path = require('path');
const sec = require('../lib/sec');
const X = require('../lib/xbrl');
const out = path.join(__dirname, '..', 'test', 'fixtures', 'cover-shares');
(async () => {
  fs.mkdirSync(out, { recursive: true });
  for (const t of process.argv.slice(2)) {
    const ent = await sec.resolveTicker(t);
    const sub = await sec.getSubmissions(ent.cik);
    const r = sub.filings.recent, i = r.form.findIndex(f => /^10-[KQ]$/.test(f));
    const accn = r.accessionNumber[i];
    const html = await sec.secFetch(sec.filingUrl(ent.cik, accn) + r.primaryDocument[i], { text: true, ttlMs: 0 });
    const facts = [...html.matchAll(/<ix:nonFraction\b[^>]*name="dei:EntityCommonStockSharesOutstanding"[^>]*>[\s\S]*?<\/ix:nonFraction>/g)].map(m => m[0]);
    const refs = new Set(facts.map(f => /contextRef="([^"]+)"/.exec(f)[1]));
    const ctxs = [...html.matchAll(/<xbrli:context\b[^>]*\bid="([^"]+)"[^>]*>[\s\S]*?<\/xbrli:context>/g)].filter(m => refs.has(m[1])).map(m => m[0]);
    const facts2 = await sec.getFacts(ent.cik);
    const w = X.weightedDilutedLatest(facts2);
    const name = t.replace(/[^A-Z0-9-]/gi, '');
    fs.writeFileSync(path.join(out, name + '.html'), `<html><body><xbrli:xbrl>${ctxs.join('')}</xbrli:xbrl>${facts.join('')}</body></html>`);
    fs.writeFileSync(path.join(out, name + '.json'), JSON.stringify({ ticker: t, cik: sec.pad10(ent.cik), form: r.form[i], accession: accn, filed: r.filingDate[i], weighted: w ? { val: w.val, end: w.end, tag: w.tag } : null, cover_facts: facts.length, contexts: ctxs.length }, null, 1));
    console.log(t, r.form[i], accn, 'facts', facts.length, 'weighted', w ? w.val : null);
  }
})();
