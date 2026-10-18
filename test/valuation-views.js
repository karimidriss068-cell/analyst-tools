'use strict';
// Phase 3 F3/F5 acceptance on JNJ, ABBV, MSFT inputs (test/fixtures/valuation-inputs.json, taken from real memo runs 2026-10-15):
// three-case projection with dividend/buyback cover, assumption-to-outcome grid, and the business translation of the reverse DCF.
const assert = require('assert');
const M = require('../lib/memo/model');
const fx = require('./fixtures/valuation-inputs.json');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };

for (const [tk, d] of Object.entries(fx.tickers)) {
  console.log('\n' + tk);
  const defaults = M.defaultAssumptions();
  // test inputs a user could type; the tool supplies none of them
  const g0 = Math.max(0.02, Math.min(0.12, d.ltm_growth == null ? 0.05 : d.ltm_growth));
  const a = M.sanitizeAssumptions({ scenarios: { bear: { growth: g0 - 0.04, wacc: 0.095, tg: 0.015, prob: 0.25 }, base: { growth: g0, wacc: 0.085, tg: 0.02, prob: 0.5 }, bull: { growth: g0 + 0.04, wacc: 0.075, tg: 0.025, prob: 0.25 } }, callThreshold: 0.15 }, defaults).assumptions;
  const inputs = { rev0: d.rev0, fcf0: d.fcf0, debt: d.debt, cash: d.cash, pref: 0, mi: 0, shares: d.shares, financial: false };
  const vm = M.valuate({ inputs, assumptions: a, price: d.price });
  const cases = M.projectionCases({ vm, assumptions: a, cash: { dividends: d.dividends, buybacks: d.buybacks } });
  test('three cases x three years, same path as the DCF (year-1 revenue = revenue x (1 + case growth))', () => {
    assert.ok(cases.available);
    for (const k of ['bear', 'base', 'bull']) {
      assert.equal(cases.cases[k].rows.length, 3);
      assert.ok(Math.abs(cases.cases[k].rows[0].revenue - d.rev0 * (1 + a.scenarios[k].growth)) < 1);
    }
  });
  test('bear < base < bull on cumulative 3-year FCF', () => {
    assert.ok(cases.cases.bear.cumulative_fcf < cases.cases.base.cumulative_fcf && cases.cases.base.cumulative_fcf < cases.cases.bull.cumulative_fcf);
  });
  test('dividend cover = FCF / dividends paid (held flat, stated), and sustainability text names the lowest cover', () => {
    const r = cases.cases.base.rows[0];
    assert.ok(Math.abs(r.dividend_cover - r.fcf / d.dividends) < 1e-9);
    assert.ok(Math.abs(r.shareholder_return_cover - r.fcf / (d.dividends + d.buybacks)) < 1e-9);
    const s = cases.sustainability.find(x => x.case === 'base'); assert.ok(/FCF/.test(s.text) && typeof s.covered === 'boolean');
  });
  test('the cases come from your assumptions; user growth/margin per year override only the base case', () => {
    assert.equal(cases.basis.base, 'your assumptions');
    const u = M.projectionCases({ vm, assumptions: a, user: { growth: [0.10, 0.05, 0.00], margin: [0.30, 0.30, 0.30] }, cash: { dividends: d.dividends, buybacks: d.buybacks } });
    assert.equal(u.basis.base, 'user'); assert.ok(Math.abs(u.cases.base.rows[0].revenue - d.rev0 * 1.10) < 1);
    assert.ok(Math.abs(u.cases.bear.rows[0].revenue - cases.cases.bear.rows[0].revenue) < 1e-6);
  });
  const ot = M.outcomeTable(vm, d.price, a);
  test('outcome grid is 5x5; value rises with growth and with margin; the centre cell equals the base DCF', () => {
    assert.equal(ot.grid.length, 5); assert.equal(ot.grid[0].length, 5);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) assert.ok(ot.grid[i][j + 1].value > ot.grid[i][j].value, 'margin monotonic');
    for (let j = 0; j < 5; j++) for (let i = 0; i < 4; i++) assert.ok(ot.grid[i + 1][j].value > ot.grid[i][j].value, 'growth monotonic');
    assert.ok(Math.abs(ot.grid[2][2].value - vm.scenarios.base.perShare) < 1e-6);
  });
  test('bands are conditional statements about the price (above / near / below), never a rating', () => {
    const th = a.callThreshold;
    for (const row of ot.grid) for (const c of row) {
      const exp = c.value >= d.price * (1 + th) ? 'above' : c.value <= d.price * (1 - th) ? 'below' : 'near';
      assert.equal(c.band, exp);
    }
  });
  test('required growth at the base margin equals the reverse-DCF implied growth, and re-inserted it reproduces the price', () => {
    const g = ot.required_growth_by_margin[2].growth_for_price;
    assert.ok(Math.abs(g - vm.reverse.impliedGrowth) < 1e-6);
    const px = M.dcf({ ...vm.base, g, tg: a.scenarios.base.tg, mT: vm.m0 + a.scenarios.base.marginDelta, wacc: a.scenarios.base.wacc }).perShare;
    assert.ok(Math.abs(px - d.price) < 0.01);
  });
  const bt = M.businessTranslation(vm, d.price, a, { revenue_history: d.revenue_history, rev_cagr: d.rev_cagr, rev_cagr_years: d.rev_cagr_years });
  test('business translation: year-5 revenue = revenue x (1 + implied growth)^5, in dollars, with the multiple of historical annual additions', () => {
    assert.ok(bt.available);
    assert.ok(Math.abs(bt.revenue_y5 / (d.rev0 * Math.pow(1 + bt.implied_growth, 5)) - 1) < 1e-9);
    assert.ok(bt.lines.length >= 2 && /implies/.test(bt.lines[0]) && /\$/.test(bt.lines[1]));
    assert.ok(!/PLACEHOLDER|placeholder/.test(bt.lines.join(' ')) && /your/.test(bt.lines[0]), 'it speaks of your discount rate');
  });
  test('only the cases you set are projected: base alone gives one case and no sustainability line for the others', () => {
    const ab = M.sanitizeAssumptions({ scenarios: { base: { growth: g0, wacc: 0.085, tg: 0.02 } } }, defaults).assumptions;
    const vb = M.valuate({ inputs, assumptions: ab, price: d.price });
    const cb = M.projectionCases({ vm: vb, assumptions: ab, cash: { dividends: d.dividends, buybacks: d.buybacks } });
    assert.deepStrictEqual(cb.done, ['base']); assert.deepStrictEqual(Object.keys(cb.cases), ['base']); assert.equal(cb.sustainability.length, 1);
  });
}
console.log('\nedge cases');
test('no price or no DCF: unavailable with a reason, no numbers', () => {
  const a = M.sanitizeAssumptions(null, M.defaultAssumptions()).assumptions;
  assert.equal(M.outcomeTable(null, 100, a).available, false);
  assert.equal(M.projectionCases({ vm: { available: false, reason: 'x' }, assumptions: a }).available, false);
  assert.equal(M.businessTranslation({ available: false }, 100, a).available, false);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
