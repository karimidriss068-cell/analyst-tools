'use strict';
// "What drove growth" (revenue by segment and by area, contributions that add to total growth, the filing's own explanation), the company's own
// history (3- and 5-year growth, margins, FCF conversion) and shareholder yield. Real JNJ inputs: the 10-K inline XBRL and companyfacts fixtures.
// Run: node test/growth-history-yield.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const FX = path.join(__dirname, 'fixtures');
const Seg = require('../lib/memo/segments'), Drv = require('../lib/memo/drivers'), PL = require('../lib/memo/pipeline');
const H = require('../lib/memo/history');
const { buildFin } = require('../lib/memo/fin');
const { jnjFacts, jnjSub } = require('./fixtures/load-jnj');
const D = require('../lib/memo/doc');
const { itemSection } = require('../lib/filings');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };

const html = fs.readFileSync(path.join(FX, 'jnj', '10k', 'main.htm'), 'utf8');
const bd = Seg.revenueBreakdown(html, '2025-12-28'), labels = Drv.memberLabels(html);
const c = Drv.contributions(bd, labels), gt = Drv.growthTable(c, bd);

console.log('\nwhat drove growth');
test('JNJ: revenue by segment and by area, for the last two fiscal years, with YoY growth', () => {
  assert.deepStrictEqual(gt.groups.map(g => g.key).slice(0, 2), ['segment', 'area']);
  const seg = gt.groups[0].rows;
  assert.deepStrictEqual(seg.map(r => r.label), ['Innovative Medicine', 'MedTech']);
  assert.equal(seg[0].current, 60401e6); assert.equal(seg[0].prior, 56964e6);
  assert.ok(Math.abs(seg[0].growth - (60401 / 56964 - 1)) < 1e-12);
  assert.ok(gt.groups[1].rows.find(r => r.label === 'Oncology').growth > 0.2);
});
test('the contributions of each table add up to total growth (percentage points), exactly', () => {
  for (const g of gt.groups) {
    const sum = g.rows.reduce((a, r) => a + r.contribution_pp, 0);
    assert.ok(Math.abs(sum - gt.total_growth) < 1e-12, `${g.key}: ${sum} vs ${gt.total_growth}`);
    assert.ok(Math.abs(g.sum_contribution_pp - gt.total_growth) < 1e-12);
    // and the changes add up to the change in total revenue
    assert.ok(Math.abs(g.rows.reduce((a, r) => a + r.change, 0) - gt.total_change) < 1);
  }
  assert.ok(Math.abs(gt.total_growth - (bd.total / bd.prior_total - 1)) < 1e-12);
});
test('members that do not cover the total leave a computed "other / eliminations" row, so the sum still holds', () => {
  const fake = { total: 100, prior_total: 80, groups: { segment: [{ key: 'a', member: 'a', label: 'A', current: 60, prior: 50, growth: 0.2, share: .6 }, { key: 'b', member: 'b', label: 'B', current: 30, prior: 25, growth: 0.2, share: .3 }] } };
  const cc = Drv.contributions(fake, new Map());
  const g = Drv.growthTable(cc, fake).groups[0];
  assert.equal(g.rows.length, 3); assert.match(g.rows[2].label, /^Other \/ eliminations/);
  assert.equal(g.rows[2].change, 5); assert.ok(Math.abs(g.sum_contribution_pp - 0.25) < 1e-12);
  assert.equal(g.reconciles, false);
});
test('a group with fewer than two members is not shown', () => {
  const one = { total: 100, prior_total: 80, groups: { segment: [{ key: 'a', member: 'a', label: 'A', current: 100, prior: 80, growth: 0.25, share: 1 }] } };
  assert.equal(Drv.growthTable(Drv.contributions(one, new Map()), one), null);
});
const text = D.textOf({ html, ok: true });
const mdna = PL.mdnaSection(text, itemSection, D.spaced);
const quotes = PL.driverQuotes(mdna, gt.groups.flatMap(g => g.rows.map(r => r.label)).filter(l => !/^Other/.test(l)));
test('the filing\'s explanation is quoted verbatim from the MD&A: each quote is a substring, names its line, and gives a movement and a cause', () => {
  assert.ok(quotes.length >= 4, 'found ' + quotes.length);
  const flat = mdna.replace(/\s+/g, ' ');
  for (const q of quotes) {
    assert.ok(flat.includes(q.sentence), 'not verbatim: ' + q.sentence.slice(0, 80));
    assert.ok(new RegExp(q.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(q.sentence), q.label);
    assert.match(q.sentence, /due to|driven by|primarily|attributable|reflect|result of|resulting from|because|offset|as a result|favorabl|unfavorabl/i);
  }
  assert.ok(quotes.some(q => q.label === 'Innovative Medicine') && quotes.some(q => /STELARA/.test(q.sentence)));
});
test('no explanation is invented where the filing gives none', () => {
  assert.deepStrictEqual(PL.driverQuotes('Revenue was good. Nothing else to report here at all, as it happens.', ['Oncology']), []);
  assert.deepStrictEqual(PL.driverQuotes(mdna, ['A Segment That Does Not Exist']), []);
});

console.log('\nthe company\'s own history');
const fin6 = buildFin(jnjFacts(), jnjSub, 6);
const hist = H.buildHistory(fin6.years);
test('3- and 5-year revenue CAGR are (revenue now / revenue N years ago)^(1/N) - 1 on filed revenue, with the formula', () => {
  const rev = fy => fin6.years.find(y => y.fy === fy).revenue.v;
  assert.ok(Math.abs(hist.cagr3.v - (Math.pow(rev(2025) / rev(2022), 1 / 3) - 1)) < 1e-12);
  assert.ok(Math.abs(hist.cagr5.v - (Math.pow(rev(2025) / rev(2020), 1 / 5) - 1)) < 1e-12);
  assert.match(hist.cagr3.formula, /revenue FY2025 \/ revenue FY2022\)\^\(1\/3\) - 1/);
  assert.ok(hist.cagr3.sources.length === 2 && hist.cagr3.sources.every(s => /^\d{10}-\d{2}-\d{6}$/.test(s.accn)));
  assert.match(hist.label, /not a forecast/);
});
test('margins and FCF conversion are ratios of filed figures; conversion only where net income is positive', () => {
  const r = hist.rows[0], y = fin6.years[0];
  assert.ok(Math.abs(r.op_margin - y.operatingIncome.v / y.revenue.v) < 1e-12);
  assert.ok(Math.abs(r.fcf_margin - y.fcf.v / y.revenue.v) < 1e-12);
  assert.ok(Math.abs(r.fcf_conversion - y.fcf.v / y.netIncome.v) < 1e-12);
  const neg = H.buildHistory([{ fy: 2025, revenue: { v: 100 }, netIncome: { v: -5 }, fcf: { v: 10 }, operatingIncome: { v: 8 } }]);
  assert.strictEqual(neg.rows[0].fcf_conversion, null);
});
test('missing years are not filled: no 5-year CAGR from 4 years of data, with the reason', () => {
  const h4 = H.buildHistory(fin6.years.slice(0, 4));
  assert.ok(h4.cagr3.v != null); assert.strictEqual(h4.cagr5.v, null); assert.match(h4.cagr5.why, /FY2025 and FY2020/);
  assert.strictEqual(H.buildHistory([]).available, false);
});

console.log('\nshareholder yield');
const MC = 610379e6;
const sy = H.buildYield(fin6.years, MC);
test('yield = (dividends + net repurchases + change in total debt) / market cap, per year, from filed figures', () => {
  const r = sy.rows[0], y0 = fin6.years[0], y1 = fin6.years[1];
  assert.equal(r.fy, 2025);
  const paydown = y1.bal.debt.v - y0.bal.debt.v;
  assert.ok(Math.abs(r.debt_change - paydown) < 1);
  assert.ok(Math.abs(r.total - (y0.dividends.v + y0.buybacks.v + paydown)) < 1);
  assert.ok(Math.abs(r.yield - r.total / MC) < 1e-12);
  assert.ok(Math.abs(r.fcf_yield - y0.fcf.v / MC) < 1e-12);
  assert.ok(Math.abs(r.fcf_conversion - y0.fcf.v / y0.netIncome.v) < 1e-12);
  assert.equal(sy.rows.length, 3);
  assert.match(sy.formula, /dividends paid \+ net share repurchases \+ change in total debt \(borrowing is negative\)\) \/ market cap/);
});
test('net repurchases subtract cash received from issuing shares when the issuer tags it; otherwise gross, and the row says so', () => {
  const mk = iss => [{ fy: 2025, end: '2025-12-31', dividends: { v: 10, accn: 'a' }, buybacks: { v: 50, accn: 'a' }, stockIssued: iss, fcf: { v: 5 }, netIncome: { v: 4 }, bal: { debt: { v: 90, accn: 'a' } } }, { fy: 2024, end: '2024-12-31', bal: { debt: { v: 100, accn: 'b' } } }];
  const a = H.buildYield(mk({ v: 8, accn: 'a' }), 1000).rows[0], b = H.buildYield(mk(null), 1000).rows[0];
  assert.equal(a.net_repurchases, 42); assert.equal(a.issuance_tagged, true); assert.equal(a.total, 10 + 42 + 10); assert.ok(Math.abs(a.yield - 0.062) < 1e-12);
  assert.equal(b.net_repurchases, 50); assert.equal(b.issuance_tagged, false);
});
test('a yield is never completed from a guess: a missing input gives null and names it', () => {
  const r = H.buildYield([{ fy: 2025, end: 'x', buybacks: { v: 5, accn: 'a' }, fcf: { v: 5 }, netIncome: { v: 5 }, bal: { debt: { v: 9 } } }, { fy: 2024, bal: { debt: { v: 9 } } }], 100).rows[0];
  assert.strictEqual(r.yield, null); assert.deepStrictEqual(r.missing, ['dividends paid']);
  assert.strictEqual(H.buildYield([], 100).available, false);
  assert.strictEqual(H.buildYield(fin6.years, null).available, false);
});
test('every component keeps its filing: accession, form and tag', () => {
  for (const s of sy.rows[0].sources) { assert.match(s.accn, /^\d{10}-\d{2}-\d{6}$/); assert.ok(s.form && s.tag); }
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
