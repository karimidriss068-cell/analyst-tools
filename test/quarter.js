'use strict';
// Phase 2 item 8: latest-quarter panel from the newest earnings 8-K. Offline: JNJ Q3-2026 release (8-K 0000200406-26-000189). Run: node test/quarter.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const Q = require('../lib/memo/quarter');
const { jnjFacts } = require('./fixtures/load-jnj');
const dir = path.join(__dirname, 'fixtures/jnj');
const html = fs.readFileSync(path.join(dir, '8k/ex991.htm'), 'utf8');
const indexHtml = fs.readFileSync(path.join(dir, '8k/index.htm'), 'utf8');
const sub = JSON.parse(fs.readFileSync(path.join(dir, 'submissions.json'), 'utf8'));
let pass = 0, fail = 0;
const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const rel = Q.parseRelease(html);

console.log('\nparse the earnings release');
test('quarter label is read from the headline, not guessed', () => assert.ok(/Q3 2026|third-quarter 2026/i.test(rel.quarter_label), rel.quarter_label));
test('reported sales: 25,399 vs 23,993, +5.9% (USD millions)', () => {
  assert.equal(rel.metrics.sales.current, 25399); assert.equal(rel.metrics.sales.prior_year, 23993); assert.equal(rel.metrics.sales.pct_change, 5.9);
  assert.equal(rel.units, 'USD millions');
});
test('net earnings: 210 vs 5,152 (-95.9%)', () => { assert.equal(rel.metrics.net_income.current, 210); assert.equal(rel.metrics.net_income.prior_year, 5152); assert.equal(rel.metrics.net_income.pct_change, -95.9); });
test('diluted EPS: 0.09 vs 2.12', () => { assert.equal(rel.metrics.eps.current, 0.09); assert.equal(rel.metrics.eps.prior_year, 2.12); });
test('a metric that is not in the release is null, not invented', () => assert.equal(Q.parseRelease('<html><body><p>Hello</p></body></html>').metrics.sales, null));
test('exhibit link is located from the filing index (EX-99.1)', () => {
  const u = Q.findExhibit(indexHtml, 200406, '0000200406-26-000189');
  assert.equal(u, 'https://www.sec.gov/Archives/edgar/data/200406/000020040626000189/a2026q3exhibit991.htm');
});

console.log('\nbanner and comparisons');
const facts = jnjFacts();
const lastQ = Q.lastQuarterFromFacts(facts);
test('last quarter (Q2 2026, ended 2026-06-28) comes from the 10-Q, discrete 3-month values', () => {
  assert.equal(lastQ.end, '2026-06-28'); assert.ok(lastQ.revenue.v > 24e9 && lastQ.revenue.v < 27e9, lastQ.revenue.v);
});
const recent = sub.filings.recent;
const filings = recent.form.map((f, i) => ({ form: f, filed: recent.filingDate[i], reportDate: recent.reportDate[i], items: recent.items[i], accession: recent.accessionNumber[i] }));
const exUrl = Q.findExhibit(indexHtml, 200406, '0000200406-26-000189');
const panel = Q.buildPanel({ release: rel, filing: filings.find(f => f.accession === '0000200406-26-000189'), filings, dataEnd: '2026-06-28', lastQuarter: lastQ, facts, exhibitUrl: exUrl });
test('banner appears: results newer than the financial data', () => {
  assert.equal(panel.newer_than_data, true);
  assert.ok(/newer results/i.test(panel.banner) && /2026-10-13/.test(panel.banner) && /2026-06-28/.test(panel.banner), panel.banner);
});
test('vs last quarter (sequential): computed from the 10-Q quarter, with both values and the change', () => {
  const s = panel.vs_last_quarter.find(r => r.key === 'sales');
  assert.equal(s.current, 25399e6); assert.equal(s.previous, lastQ.revenue.v);
  assert.ok(Math.abs(s.change_pct - (25399e6 / lastQ.revenue.v - 1)) < 1e-9);
});
test('vs prior-year quarter: release figure cross-checked with the prior-year 10-Q (match)', () => {
  const s = panel.vs_prior_year.find(r => r.key === 'sales');
  assert.equal(s.prior, 23993e6);
  assert.ok(s.xbrl_check && s.xbrl_check.status === 'MATCH', JSON.stringify(s.xbrl_check));
});
test('no banner when the 10-Q is newer than the 8-K', () => {
  const p = Q.buildPanel({ release: rel, filing: { ...filings.find(f => f.accession === '0000200406-26-000189'), filed: '2026-07-01' }, filings, dataEnd: '2026-06-28', lastQuarter: lastQ, facts });
  assert.equal(p.newer_than_data, false); assert.equal(p.banner, null);
});
test('every figure carries the filing accession as its source', () => assert.ok(panel.source.accn === '0000200406-26-000189' && /a2026q3exhibit991/.test(panel.source.url)));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
