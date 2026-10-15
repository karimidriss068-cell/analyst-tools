'use strict';
// Phase 3 F7 acceptance: earnings-release detail on JNJ (Q3-26), MSFT (Q4 FY26) and ABBV (Q3-26 guidance update) releases.
// Reported vs adjusted, the issuer's own reconciliation, reported vs operational growth, guidance raised / lowered / reiterated. Run: node test/release.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const R = require('../lib/memo/release');
const Q = require('../lib/memo/quarter');
const fx = n => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };

console.log('\nJNJ');
const j1 = fx('jnj/8k/ex991.htm'), j2 = fx('jnj/8k/ex992-recon.html');
const jd = R.parseReleaseDetail([{ html: j1, name: 'ex99.1' }, { html: j2, name: 'ex99.2' }]);
const jrel = Q.parseRelease(j1), jsum = R.summarizeDetail(jrel.metrics, jd);
test('reported vs adjusted: net earnings $210m vs adjusted $6,339m (gap $6,129m); EPS $0.09 vs $2.59', () => {
  const n = jsum.reported_vs_adjusted.find(x => x.metric === 'Net income'), e = jsum.reported_vs_adjusted.find(x => x.metric === 'Diluted EPS');
  assert.equal(n.reported, 210); assert.equal(n.adjusted, 6339); assert.equal(n.gap, 6129);
  assert.equal(e.reported, 0.09); assert.equal(e.adjusted, 2.59); assert.equal(e.gap, 2.5);
});
test('the release\'s own reconciliation explains the gap: items sum to 6,129 and reach adjusted earnings exactly', () => {
  const r = jd.reconciliation;
  assert.equal(r.start.value, 210); assert.equal(r.end.value, 6339); assert.equal(r.check.ok, true); assert.equal(r.check.sum_of_items, 6129);
  const lit = r.items.find(i => /litigation/i.test(i.label)); assert.equal(lit.value, 5519);
  assert.ok(r.items.find(i => /amortization/i.test(i.label)).value === 1240);
});
test('reconciliation gap equals the reported-vs-adjusted gap (two independent reads of the release agree)', () => {
  assert.equal(jd.reconciliation.check.sum_of_items, jsum.reported_vs_adjusted[0].gap);
});
test('segment growth reported vs operational: Innovative Medicine +7.7% reported, +7.9% operational, currency -0.2pp', () => {
  const g = jd.growth.find(x => x.label === 'Innovative Medicine');
  assert.equal(g.pct_reported, 7.7); assert.equal(g.pct_operational, 7.9); assert.equal(g.pct_currency, -0.2); assert.equal(g.current, 16757);
  assert.equal(g.currency_effect_pp, -0.2);
});
test('region rows too: International +1.5% reported / +1.8% operational', () => {
  const g = jd.growth.find(x => x.label === 'International'); assert.equal(g.pct_reported, 1.5); assert.equal(g.pct_operational, 1.8);
});
test('guidance table: all five items RAISED vs the July 29 guidance; adjusted EPS midpoint +$0.06', () => {
  assert.equal(jd.guidance.tables.length, 5); assert.ok(jd.guidance.tables.every(t => t.change === 'RAISED'));
  const e = jd.guidance.tables.find(t => /^Adjusted EPS/.test(t.metric));
  assert.equal(e.new.low, 11.05); assert.equal(e.previous.low, 10.96); assert.ok(Math.abs(e.mid_change - 0.06) < 1e-9);
  assert.match(jsum.outlook.text, /5 of 5 items raised/);
});
test('guidance sentence is quoted verbatim, without page boilerplate', () => {
  const q = jd.guidance.statements.find(x => /increasing adjusted EPS/.test(x.quote));
  assert.equal(q.class, 'RAISED'); assert.ok(!/EX-99\.1|Document/.test(q.quote));
});

console.log('\nMSFT (GAAP and non-GAAP side by side, constant currency by segment)');
const m1 = fx('msft/ex991-excerpt.html');
const md = R.parseReleaseDetail([{ html: m1, name: 'ex99.1' }]);
test('GAAP vs non-GAAP: net income $35,766m vs $35,286m; EPS $4.81 vs $4.74', () => {
  const n = md.adjusted.find(r => /^Net Income/i.test(r.label)), e = md.adjusted.find(r => /Diluted Earnings/i.test(r.label));
  assert.equal(n.gaap_current, 35766); assert.equal(n.adjusted_current, 35286); assert.equal(n.gaap_prior, 27233); assert.equal(n.pct_gaap, 31); assert.equal(n.pct_adjusted, 22);
  assert.equal(e.gaap_current, 4.81); assert.equal(e.adjusted_current, 4.74);
});
test('header-aware headline: revenue 90,007 vs 76,441 (not the OpenAI-impact column)', () => {
  const h = R.headlineFromDetail(md);
  assert.equal(h.sales.current, 90007); assert.equal(h.sales.prior_year, 76441); assert.equal(h.net_income.current, 35766); assert.equal(h.net_income.prior_year, 27233);
});
test('segments: Intelligent Cloud +32% reported / +31% constant currency; More Personal Computing -4% / -5%', () => {
  const ic = md.growth.find(x => x.label === 'Intelligent Cloud'), mp = md.growth.find(x => x.label === 'More Personal Computing');
  assert.equal(ic.pct_reported, 32); assert.equal(ic.pct_operational, 31); assert.equal(ic.current, 39306);
  assert.equal(mp.pct_reported, -4); assert.equal(mp.pct_operational, -5);
});
test('no guidance language in this exhibit: empty, not invented', () => {
  assert.equal(md.guidance.tables.length + md.guidance.statements.length + md.guidance.row_changes.length, 0);
});

console.log('\nABBV (guidance update: previously announced vs including acquired IPR&D)');
const ad = R.parseReleaseDetail([{ html: fx('abbv/ex991.htm'), name: 'ex99.1' }]);
test('previous vs updated guidance rows: full-year adjusted EPS 13.87-14.07 -> 13.76-13.96 (-0.11)', () => {
  const r = ad.guidance.row_changes[0];
  assert.deepEqual(r.previous.slice(4), [13.87, 14.07]); assert.deepEqual(r.new.slice(4), [13.76, 13.96]);
  assert.ok(r.deltas.slice(4).every(d => Math.abs(d + 0.11) < 1e-9));
});
test('acquired IPR&D and milestones expense rises 1,035 -> 1,251 (+216) in the same rows', () => {
  const r = ad.guidance.row_changes[0]; assert.equal(r.previous[3], 1035); assert.equal(r.new[3], 1251); assert.equal(r.deltas[3], 216);
});
console.log('\nrobustness');
test('empty or unrelated document: nothing invented', () => {
  const d = R.parseReleaseDetail([{ html: '<html><body><p>Hello</p></body></html>', name: 'x' }]);
  assert.equal(d.adjusted.length + d.growth.length + d.guidance.tables.length, 0); assert.equal(d.reconciliation, null);
});
test('reconciliation that does not add up is flagged, not forced', () => {
  const html = '<table><tr><td>Net Earnings, after tax- as reported</td><td>100</td></tr><tr><td>Pre-tax Adjustments</td></tr><tr><td>Item A</td><td>50</td></tr><tr><td>Adjusted Net Earnings, after tax</td><td>200</td></tr></table>';
  const r = R.reconciliation(Q.tableRows(html)); assert.equal(r.check.ok, false); assert.equal(r.check.difference, -50);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
