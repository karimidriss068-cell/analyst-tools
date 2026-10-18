'use strict';
// Valuation inputs start EMPTY. No label (under / fair / over) and no forward DCF exist until the user sets base-case growth, WACC and terminal growth
// (and a threshold for the label). Without them the memo has the reverse DCF over a range of discount rates, and the company's own history.
// Run: node test/valuation-labels.js
const assert = require('assert');
const M = require('../lib/memo/model');
let pass = 0, fail = 0;
const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
// JNJ-like inputs (USD): LTM revenue 94bn, FCF ~21bn, net debt small, 2.4bn shares
const inputs = { rev0: 94e9, fcf0: 21e9, debt: 45e9, cash: 20e9, pref: 0, mi: 0, shares: 2.4e9, financial: false };
const defaults = M.defaultAssumptions();
const price = 200;
const USER = { scenarios: { base: { growth: 0.04, wacc: 0.085, tg: 0.02 } }, callThreshold: 0.15 };
const FIELDS = ['growth', 'wacc', 'tg', 'marginDelta', 'prob'];

console.log('\nvaluation inputs start empty');
test('there are no default assumptions: every forward-looking field of every scenario is null, with no threshold either', () => {
  const d = M.defaultAssumptions();
  for (const k of ['bear', 'base', 'bull']) for (const f of FIELDS) assert.strictEqual(d.scenarios[k][f], null, `${k}.${f}`);
  assert.strictEqual(d.callThreshold, null);
  const r = M.sanitizeAssumptions(null, d);
  assert.equal(r.errors.length, 0); assert.equal(r.assumptions.userSet, false); assert.equal(r.assumptions.probsSet, false);
  for (const k of ['bear', 'base', 'bull']) for (const f of FIELDS) assert.equal(r.assumptions.provenance[k][f], 'not set');
});
test('defaultAssumptions takes no input from the filings: history cannot leak into an assumption', () => {
  assert.equal(M.defaultAssumptions.length, 0);
  const a = M.defaultAssumptions({ revCagr: 0.2, ltmGrowth: 0.3 });
  assert.strictEqual(a.scenarios.base.growth, null);
});
test('user-supplied base growth / WACC / terminal growth are marked user and set userSet', () => {
  const r = M.sanitizeAssumptions(USER, defaults);
  assert.equal(r.assumptions.provenance.base.growth, 'user'); assert.equal(r.assumptions.provenance.base.wacc, 'user');
  assert.equal(r.assumptions.userSet, true);
  assert.equal(r.assumptions.provenance.bear.growth, 'not set');
});
test('setting only probabilities (or only two of the three) does not count as setting the valuation inputs', () => {
  assert.equal(M.sanitizeAssumptions({ scenarios: { base: { prob: 0.6 }, bear: { prob: 0.2 }, bull: { prob: 0.2 } } }, defaults).assumptions.userSet, false);
  assert.equal(M.sanitizeAssumptions({ scenarios: { base: { growth: 0.04, wacc: 0.085 } } }, defaults).assumptions.userSet, false);
});
test('probabilities are only checked once all three are given; a wrong sum is an error', () => {
  assert.equal(M.sanitizeAssumptions({ scenarios: { base: { prob: 0.6 } } }, defaults).errors.length, 0);
  assert.ok(M.sanitizeAssumptions({ scenarios: { base: { prob: 0.6 }, bear: { prob: 0.3 }, bull: { prob: 0.3 } } }, defaults).errors.some(e => /sum/.test(e)));
});

console.log('\nno forward DCF and no label until the inputs are set');
test('with no inputs: the DCF is unavailable, says "enter your assumptions", and carries no value, scenario or weighted number', () => {
  const a = M.sanitizeAssumptions(null, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  assert.equal(vm.available, false); assert.equal(vm.needsInput, true);
  assert.match(vm.reason, /Enter your assumptions/);
  assert.ok(!vm.scenarios && !vm.weighted && !vm.sens, 'no DCF output may exist');
  assert.ok(vm.reverseGrid && vm.reverseGrid.grid.length === M.__GRID_WACC_LEN);
});
test('with no inputs: no call label; the reason says the inputs are not set', () => {
  const a = M.sanitizeAssumptions(null, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  const c = M.valuationCall(vm, price, a);
  assert.equal(c.call, null); assert.match(c.withheld.reason, /Enter your assumptions/); assert.equal(c.outcomes, null);
  assert.equal(M.projection3({ rev0: inputs.rev0, fcf0: inputs.fcf0, assumptions: a }).available, false);
  assert.equal(M.outcomeTable(vm, price, a).available, false);
});
test('with growth, WACC and terminal growth but no threshold: a DCF value exists, still no label', () => {
  const a = M.sanitizeAssumptions({ scenarios: { base: { growth: 0.04, wacc: 0.085, tg: 0.02 } } }, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  assert.equal(vm.available, true); assert.ok(vm.scenarios.base.perShare > 0);
  assert.equal(vm.scenarios.bear.set, false); assert.equal(vm.scenarios.bear.perShare, null); assert.equal(vm.weighted, null);
  const c = M.valuationCall(vm, price, a);
  assert.equal(c.call, null); assert.match(c.withheld.reason, /threshold/);
});
test('base set but bear / bull / probabilities not: no weighted value, no label even with a threshold', () => {
  const a = M.sanitizeAssumptions(USER, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  const c = M.valuationCall(vm, price, a);
  assert.equal(vm.weighted, null); assert.equal(c.call, null); assert.match(c.withheld.reason, /probability-weighted/);
});
test('all three scenarios and the probabilities set, plus a threshold: a call label is produced', () => {
  const a = M.sanitizeAssumptions({ scenarios: { bear: { growth: 0.01, wacc: 0.095, tg: 0.015, prob: 0.25 }, base: { growth: 0.04, wacc: 0.085, tg: 0.02, prob: 0.5 }, bull: { growth: 0.07, wacc: 0.08, tg: 0.025, prob: 0.25 } }, callThreshold: 0.15 }, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  assert.ok(vm.weighted > 0);
  const c = M.valuationCall(vm, price, a);
  assert.ok(c.call && ['under', 'fair', 'over'].includes(c.call.key)); assert.equal(c.withheld, null);
});
test('outcome thresholds are exact: re-running the DCF at the breakeven growth gives price x (1 +/- threshold)', () => {
  const a = M.sanitizeAssumptions(USER, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  const { outcomes } = M.valuationCall(vm, price, a);
  const th = a.callThreshold, b = a.scenarios.base;
  const at = g => M.dcf({ ...vm.base, g, tg: b.tg, mT: vm.m0, wacc: b.wacc }).perShare;
  assert.ok(Math.abs(at(outcomes.undervalued.growthAtLeast) - price * (1 + th)) < 0.01);
  assert.ok(Math.abs(at(outcomes.overvalued.growthAtMost) - price * (1 - th)) < 0.01);
  assert.ok(outcomes.undervalued.growthAtLeast > outcomes.overvalued.growthAtMost);
  assert.ok(/growth/.test(outcomes.undervalued.text) && /WACC/.test(outcomes.undervalued.text) && /%/.test(outcomes.undervalued.text));
});
test('the margin stays at the filed LTM FCF margin unless the user sets a change', () => {
  const a = M.sanitizeAssumptions(USER, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  assert.equal(vm.scenarios.base.mT, vm.m0);
  const a2 = M.sanitizeAssumptions({ scenarios: { base: { growth: 0.04, wacc: 0.085, tg: 0.02, marginDelta: 0.02 } } }, defaults).assumptions;
  assert.ok(Math.abs(M.valuate({ inputs, assumptions: a2, price }).scenarios.base.mT - (vm.m0 + 0.02)) < 1e-12);
});
test('financial companies / missing DCF inputs: no call and a clear reason', () => {
  const a = M.sanitizeAssumptions(USER, defaults).assumptions;
  const vm = M.valuate({ inputs: { ...inputs, financial: true }, assumptions: a, price });
  const c = M.valuationCall(vm, price, a);
  assert.equal(c.call, null); assert.ok(c.withheld.reason.length > 10);
});

console.log('\nreverse DCF over a range, and the sensitivity grid');
test('reverse grid: each cell, put back into the DCF, reproduces the price; the grid is monotonic in WACC', () => {
  const a = M.sanitizeAssumptions(null, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  const g = vm.reverseGrid;
  g.grid.forEach((row, i) => row.forEach((gi, j) => {
    if (gi == null) return;
    const ps = M.dcf({ ...vm.base, g: gi, tg: g.tgs[j], mT: vm.m0, wacc: g.waccs[i] }).perShare;
    assert.ok(Math.abs(ps - price) < 0.01, `cell ${i},${j}: ${ps}`);
  }));
  for (let j = 0; j < g.tgs.length; j++) for (let i = 1; i < g.waccs.length; i++) if (g.grid[i][j] != null && g.grid[i - 1][j] != null) assert.ok(g.grid[i][j] > g.grid[i - 1][j], 'higher WACC needs more growth');
});
test('reverse summary without inputs is a range statement (no single number, no chosen discount rate)', () => {
  const a = M.sanitizeAssumptions(null, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  const r = M.reverseSummary(vm, price, a);
  assert.equal(r.available, true); assert.equal(r.mode, 'range'); assert.strictEqual(r.impliedGrowth, null);
  assert.ok(r.impliedGrowthLow < r.impliedGrowthHigh); assert.match(r.headline, /to .* annual/);
});
test('the sensitivity grid uses fixed ranges, is not centred on any case, and a recomputed cell matches', () => {
  const a = M.sanitizeAssumptions(USER, defaults).assumptions;
  const vm = M.valuate({ inputs, assumptions: a, price });
  assert.deepStrictEqual(vm.sens.waccs, [0.07, 0.08, 0.09, 0.10, 0.11, 0.12]);
  assert.ok(!vm.sens.waccs.includes(a.scenarios.base.wacc), 'the user WACC (8.5%) is not a grid row, so no cell is "the base case"');
  const cell = M.dcf({ ...vm.base, g: 0.04, tg: vm.sens.tgs[2], mT: vm.m0, wacc: vm.sens.waccs[3] }).perShare;
  assert.ok(Math.abs(cell - vm.sens.grid[3][2]) < 1e-9);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
