'use strict';
// Data-correctness fixes ported from the live site's server code, on real SEC companyfacts (test/fixtures/da-revenue):
//  * D&A completeness: depreciation-only tags understate EBITDA (ABBV 777M vs 7,869M with amortization of intangibles)
//  * revenue: among elements covering the same period take the largest (WMT: total revenues incl. membership income)
// Run: node test/da-revenue.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const X = require('../lib/xbrl');
const { buildFin } = require('../lib/memo/fin');
const load = t => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'da-revenue', t + '.json'), 'utf8'));
let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); console.log('  PASS', name); pass++; } catch (e) { console.error('  FAIL', name, '-', e.message); fail++; } };
const m = v => Math.round(v / 1e6);

test('ABBV: depreciation (777M) + amortization of intangibles = 7,869M in the comps path', () => {
  const d = X.daLTM(load('ABBV').facts);
  assert.equal(d.tag, 'Depreciation+AmortizationOfIntangibleAssets');
  assert.ok(m(d.value) > 7500 && m(d.value) < 8200, String(m(d.value)));
  assert.match(d.basis, /depreciation \+ amortization of intangibles/);
});
test('ABBV: the memo path (fin.js) agrees: LTM D&A, fiscal-year D&A and EBITDA include amortization', () => {
  const f = load('ABBV'), fin = buildFin(f.facts, f.submissions, 2);
  assert.ok(m(fin.ltm.da.v) > 7500, 'LTM da ' + m(fin.ltm.da.v));
  assert.ok(m(fin.years[0].da.v) > 7500, 'FY da ' + m(fin.years[0].da.v));
  assert.ok(fin.years[0].da.derived && /amortization of intangibles/.test(fin.years[0].da.formula));
  assert.ok(m(fin.ltm.ebitda.v) > 23000, 'EBITDA ' + m(fin.ltm.ebitda.v));
});
test('TMO and MSFT-style issuers: depreciation-only tag is completed with amortization', () => {
  const d = X.daLTM(load('TMO').facts);
  assert.equal(d.tag, 'Depreciation+AmortizationOfIntangibleAssets');
  assert.ok(m(d.value) > 2500 && m(d.value) < 3400, String(m(d.value)));
});
test('MCD: the combined element (DepreciationAndAmortization, 2,266M) beats the depletion-labelled one (466M) and says so', () => {
  const d = X.daLTM(load('MCD').facts);
  assert.equal(d.tag, 'DepreciationAndAmortization');
  assert.ok(m(d.value) > 2000 && m(d.value) < 2600);
  assert.match(d.basis, /larger, more complete D&A figure/);
});
test('JNJ: an issuer whose first-priority D&A element is already complete is unchanged', () => {
  const f = load('JNJ');
  const old = X.flowLTM(f.facts, X.TAGS.da), nw = X.daLTM(f.facts);
  assert.equal(nw.tag, old.tag);
  assert.equal(nw.value, old.value);
});
test('WMT: total revenues (Revenues, 735.8B) is chosen over net sales (728.5B) for the same period, with the reason in the basis', () => {
  const f = load('WMT');
  const old = X.flowLTM(f.facts, X.TAGS.revenue), nw = X.revenueLTM(f.facts);
  assert.ok(nw.value > old.value);
  assert.equal(nw.tag, 'Revenues');
  assert.match(nw.basis, /same period, larger total revenue/);
  assert.equal(X.revenueTags(f.facts)[0], 'Revenues');
});
test('revenue: where one element covers the period fully the first-priority element is kept', () => {
  const f = load('ABBV'), old = X.flowLTM(f.facts, X.TAGS.revenue), nw = X.revenueLTM(f.facts);
  assert.equal(nw.tag, old.tag);
  assert.equal(nw.value, old.value);
});
test('WMT: the annual tear-sheet table uses total revenues (FY ended 2026-01-31: 713,163M, not net sales 706,413M)', () => {
  const t = require('../lib/annual').annualTable(load('WMT').facts, '5331', 2);
  assert.equal(t.years[0].fiscal_year_end, '2026-01-31');
  assert.equal(Math.round(t.years[0].revenue_usd_m), 713163);
});
test('depreciation-only with no amortization element is flagged, not silently used', () => {
  const facts = { facts: { 'us-gaap': { Depreciation: { units: { USD: [{ start: '2025-01-01', end: '2025-12-31', val: 5e8, accn: 'a-1', fy: 2025, fp: 'FY', form: '10-K', filed: '2026-02-01' }] } } } } };
  const d = X.daLTM(facts);
  assert.equal(d.depOnly, true);
  assert.match(X.extract(facts, { sic: '3570', filings: { recent: { form: [], accessionNumber: [], filingDate: [], reportDate: [], primaryDocument: [] } } }).notes.join(' '), /depreciation-only/);
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
