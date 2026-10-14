'use strict';
// Phase 1 item 4: no over/undervalued label unless the user set the inputs; defaults are placeholders; outcomes are explained.
// Run: node test/valuation-labels.js
const assert = require('assert');
const M = require('../lib/memo/model');
let pass = 0, fail = 0;
const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
// JNJ-like inputs (USD): LTM revenue 94bn, FCF ~21bn, net debt small, 2.4bn shares
const inputs = { rev0: 94e9, fcf0: 21e9, debt: 45e9, cash: 20e9, pref: 0, mi: 0, shares: 2.4e9, financial: false };
const defaults = M.defaultAssumptions({ revCagr: 0.06, ltmGrowth: 0.05 });
const price = 200;

console.log('\nItem 4: valuation labels');
test('default assumptions are marked as placeholders (provenance) and not user-set', () => {
  const r = M.sanitizeAssumptions(null, defaults);
  assert.equal(r.assumptions.userSet, false);
  assert.equal(r.assumptions.provenance.base.growth, 'placeholder');
  assert.equal(r.assumptions.provenance.base.wacc, 'placeholder');
});
test('user-supplied base growth/WACC/terminal growth are marked user and userSet=true', () => {
  const r = M.sanitizeAssumptions({ scenarios: { base: { growth: 0.04, wacc: 0.085, tg: 0.02 } } }, defaults);
  assert.equal(r.assumptions.provenance.base.growth, 'user'); assert.equal(r.assumptions.provenance.base.wacc, 'user');
  assert.equal(r.assumptions.userSet, true);
});
test('only changing a probability does not count as setting the valuation inputs', () => {
  const r = M.sanitizeAssumptions({ scenarios: { base: { prob: 0.6 }, bear: { prob: 0.2 }, bull: { prob: 0.2 } } }, defaults);
  assert.equal(r.assumptions.userSet, false);
});
test('with defaults: NO call label, a reason that says placeholder, and outcomes still shown', () => {
  const a = M.sanitizeAssumptions(null, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  const c = M.valuationCall(vm, price, a);
  assert.equal(c.call, null);
  assert.ok(/placeholder/i.test(c.withheld.reason), c.withheld.reason);
  assert.ok(c.outcomes && c.outcomes.undervalued && c.outcomes.overvalued);
});
test('with user inputs: a call label is produced', () => {
  const a = M.sanitizeAssumptions({ scenarios: { base: { growth: 0.04, wacc: 0.085, tg: 0.02 } } }, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  const c = M.valuationCall(vm, price, a);
  assert.ok(c.call && ['under', 'fair', 'over'].includes(c.call.key));
  assert.equal(c.withheld, null);
});
test('outcome thresholds are exact: re-running the DCF at the breakeven growth gives price x (1 +/- threshold)', () => {
  const a = M.sanitizeAssumptions(null, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  const { outcomes } = M.valuationCall(vm, price, a);
  const th = a.callThreshold, b = a.scenarios.base;
  const at = g => M.dcf({ ...vm.base, g, tg: b.tg, mT: vm.m0 + b.marginDelta, wacc: b.wacc }).perShare;
  assert.ok(Math.abs(at(outcomes.undervalued.growthAtLeast) - price * (1 + th)) < 0.01);
  assert.ok(Math.abs(at(outcomes.overvalued.growthAtMost) - price * (1 - th)) < 0.01);
  assert.ok(outcomes.undervalued.growthAtLeast > outcomes.overvalued.growthAtMost);
});
test('outcome text states each assumption in plain words', () => {
  const a = M.sanitizeAssumptions(null, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  const { outcomes } = M.valuationCall(vm, price, a);
  assert.ok(/growth/.test(outcomes.undervalued.text) && /WACC/.test(outcomes.undervalued.text) && /%/.test(outcomes.undervalued.text));
});
test('financial companies / missing DCF: no call and a clear reason', () => {
  const a = M.sanitizeAssumptions(null, defaults).assumptions;
  const vm = M.valuate({ inputs: { ...inputs, financial: true }, assumptions: a, price });
  const c = M.valuationCall(vm, price, a);
  assert.equal(c.call, null); assert.ok(c.withheld.reason.length > 10);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
