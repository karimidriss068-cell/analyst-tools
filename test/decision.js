'use strict';
// Phase 2 items 5-7 (decision numbers, 3-year projection, reverse DCF). Offline, JNJ fixture. Run: node test/decision.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { jnjFacts, jnjSub } = require('./fixtures/load-jnj');
const { buildFin } = require('../lib/memo/fin');
const { applyPlausibility, stageFinancials, stageMoat } = require('../lib/memo/stages');
const { buildDecision } = require('../lib/memo/decision');
const M = require('../lib/memo/model');
const queue = []; const test = (n, fn) => queue.push([n, fn]);
const concept = (t) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/jnj/concepts', t + '.json'), 'utf8')).units.USD;
const fy = (arr, end) => arr.filter(o => o.end === end && o.form === '10-K' && o.fp === 'FY' && (Date.parse(o.end) - Date.parse(o.start)) / 864e5 > 340).pop().val;

const ctxFor = fin => ({ cfg: { years: 5, item1: 400 }, ent: { ticker: 'JNJ' }, sub: jnjSub, rows: [], fin: async () => fin, tenK: async () => ({ ok: false, reason: 'offline' }), prov: { getFacts: async () => jnjFacts() }, src: c => ({ kind: 'sec', accn: c.accn }), formOf: () => '10-K', link: () => null, today: '2026-10-14' });
let D, D0, FIN, MOAT;
test('setup', async () => {
  const fin = applyPlausibility(buildFin(jnjFacts(), jnjSub, 5));
  FIN = (await stageFinancials(ctxFor(fin))).out;
  MOAT = (await stageMoat(ctxFor(fin))).out;
  D = buildDecision({ fin: FIN, moat: MOAT, assumptions: M.sanitizeAssumptions({ scenarios: { base: { growth: 0.05, wacc: 0.085, tg: 0.02 } } }, M.defaultAssumptions()).assumptions, capm: null });
  D0 = buildDecision({ fin: FIN, moat: MOAT, assumptions: M.sanitizeAssumptions(null, M.defaultAssumptions()).assumptions, capm: null });
});
console.log('\nItem 5: decision numbers');
test('FY2025 free cash flow = operating cash flow - capex, from the fixture', () => {
  const ocf = fy(concept('NetCashProvidedByUsedInOperatingActivities'), '2025-12-28'), cap = fy(concept('PaymentsToAcquirePropertyPlantAndEquipment'), '2025-12-28');
  const r = D.rows.find(x => x.fy === 2025);
  assert.equal(r.fcf.v, ocf - cap);
  assert.ok(/operating cash flow/i.test(r.fcf.formula));
});
test('payout ratios: dividends / net income and dividends / FCF', () => {
  const r = D.rows.find(x => x.fy === 2025);
  assert.ok(Math.abs(r.payout_earnings.v - 12381e6 / r.ni.v) < 1e-9);
  assert.ok(Math.abs(r.payout_fcf.v - 12381e6 / r.fcf.v) < 1e-9);
  assert.ok(r.payout_earnings.v > 0.3 && r.payout_earnings.v < 0.7, r.payout_earnings.v);
});
test('dividend history lists every year with a value and its source', () => {
  assert.ok(D.rows.filter(r => r.dividends && r.dividends.v > 0).length >= 4);
  assert.ok(D.rows[0].dividends.accn);
});
test('buybacks and total shareholder return / FCF', () => {
  const r = D.rows.find(x => x.fy === 2025);
  assert.equal(r.buybacks.v, 5953e6);
  assert.ok(Math.abs(r.shareholder_return_fcf.v - (12381e6 + 5953e6) / r.fcf.v) < 1e-9);
});
test('share count trend over the window is computed from diluted shares', () => {
  assert.ok(D.trends.share_count && D.trends.share_count.pct != null);
  assert.ok(D.trends.share_count.from_fy < D.trends.share_count.to_fy);
});
test('net debt = total debt - cash & short-term investments, trend shown', () => {
  const r = D.rows.find(x => x.fy === 2025);
  if (r.net_debt) assert.equal(r.net_debt.v, r.debt.v - r.cash.v);
  assert.ok(D.rows.some(x => x.net_debt));
});
test('ROIC vs cost of capital: the spread uses the WACC the user set, and is empty when none is set', () => {
  const r = D.rows.find(x => x.roic);
  assert.ok(r, 'ROIC present now that operating income is derived');
  assert.equal(D.cost_of_capital.basis, 'user'); assert.equal(D.cost_of_capital.value, 0.085);
  assert.ok(Math.abs(r.roic_spread.v - (r.roic.v - D.cost_of_capital.value)) < 1e-12);
  assert.strictEqual(D0.cost_of_capital, null, 'no WACC set: no cost of capital');
  assert.ok(D0.rows.every(x => x.roic_spread == null), 'no WACC set: no ROIC spread');
  assert.ok(D0.rows.some(x => x.roic), 'ROIC itself is a filed-figure ratio and stays');
});
test('a figure that is missing stays null with a reason (never invented)', () => {
  const x = buildDecision({ fin: { years: [{ fy: 2025, end: '2025-12-28', netIncome: { v: 10, accn: 'a' }, dividends: null, fcf: null }] }, moat: null, assumptions: { scenarios: { base: { wacc: 0.09 } }, provenance: { base: { wacc: 'user' } } } });
  assert.equal(x.rows[0].payout_fcf, null); assert.ok(x.rows[0].missing.includes('payout_fcf'));
});

console.log('\nItem 6: 3-year projection');
const a = M.sanitizeAssumptions({ scenarios: { base: { growth: 0.05, wacc: 0.085, tg: 0.02 } } }, M.defaultAssumptions()).assumptions;
test('projection is revenue x margin, three years, from your base-case growth and the filed LTM margin', () => {
  const p = M.projection3({ rev0: 100, fcf0: 20, assumptions: a });
  assert.equal(p.rows.length, 3);
  const g = a.scenarios.base.growth;
  assert.ok(Math.abs(p.rows[0].revenue - 100 * (1 + g)) < 1e-9);
  assert.ok(Math.abs(p.rows[0].fcf - p.rows[0].revenue * 0.20) < 1e-9);
  assert.equal(p.basis, 'base-case');
  assert.equal(M.projection3({ rev0: 100, fcf0: 20, assumptions: M.sanitizeAssumptions(null, M.defaultAssumptions()).assumptions }).available, false, 'no growth set: no projection');
});
test('user growth/margin per year override the defaults and change the basis to user', () => {
  const p = M.projection3({ rev0: 100, fcf0: 20, assumptions: a, user: { growth: [0.10, 0.05, 0.0], margin: [0.22, 0.22, 0.21] } });
  assert.ok(Math.abs(p.rows[0].revenue - 110) < 1e-9); assert.ok(Math.abs(p.rows[1].revenue - 115.5) < 1e-9);
  assert.ok(Math.abs(p.rows[2].fcf - 115.5 * 0.21) < 1e-9); assert.equal(p.basis, 'user');
});
test('out-of-range user input is rejected with a message, not silently clamped', () => {
  assert.throws(() => M.projection3({ rev0: 100, fcf0: 20, assumptions: a, user: { growth: [2.5, 0, 0] } }), /growth/);
});
test('no FCF or revenue -> unavailable with reason (no invented base)', () => {
  const p = M.projection3({ rev0: null, fcf0: 20, assumptions: a });
  assert.equal(p.available, false); assert.ok(p.reason);
});

console.log('\nItem 7: reverse DCF');
test('implied growth reproduces the price when re-inserted (price 200)', () => {
  const inputs = { rev0: 94e9, fcf0: 21e9, debt: 45e9, cash: 20e9, pref: 0, mi: 0, shares: 2.4e9, financial: false };
  const vm = M.valuate({ inputs, assumptions: a, price: 200 });
  const b = a.scenarios.base;
  const chk = M.dcf({ ...vm.base, g: vm.reverse.impliedGrowth, tg: b.tg, mT: vm.m0 + b.marginDelta, wacc: b.wacc }).perShare;
  assert.ok(Math.abs(chk - 200) < 0.01);
  const txt = M.reverseSummary(vm, 200, a);
  assert.ok(/implies|implied/i.test(txt.headline) && /your/i.test(txt.note) && !/placeholder/i.test(JSON.stringify(txt)), JSON.stringify(txt));
});
(async () => { let pass = 0, fail = 0; for (const [n, fn] of queue) { try { await fn(); if (n !== 'setup') console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } } console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
