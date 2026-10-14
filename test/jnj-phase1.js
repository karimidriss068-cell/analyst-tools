'use strict';
// Golden-case tests (JNJ, FY ended 2025-12-28) for Phase 1 "TRUST". Offline: uses test/fixtures/jnj.
// Run: node test/jnj-phase1.js
const assert = require('assert');
const { jnjFacts, jnjSub } = require('./fixtures/load-jnj');
const { buildFin } = require('../lib/memo/fin');

let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); console.log('  PASS', name); pass++; } catch (e) { console.error('  FAIL', name, '-', e.message); fail++; } };
const fin = buildFin(jnjFacts(), jnjSub, 5);
const y = fin.years[0];

console.log('\nItem 1: tag fallbacks and derived values');
test('latest fiscal year is FY ended 2025-12-28', () => assert.equal(y.end, '2025-12-28'));
test('R&D uses the total-R&D tag (14,665m), not the 109m in-process line', () => {
  assert.equal(y.rd.v, 14665e6);
  assert.equal(y.rd.tag, 'ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost');
});
test('acquired in-process R&D is kept separately (109m)', () => assert.equal(y.iprd && y.iprd.v, 109e6));
test('dividends paid found via PaymentsOfOrdinaryDividends (12,381m)', () => {
  assert.equal(y.dividends.v, 12381e6);
  assert.equal(y.dividends.tag, 'PaymentsOfOrdinaryDividends');
});
test('buybacks found (5,953m)', () => assert.equal(y.buybacks.v, 5953e6));
test('operating income is derived = pretax + interest expense - interest income - other (25,287m)', () => {
  assert.equal(y.operatingIncome.v, 32581e6 + 971e6 - 1056e6 - 7209e6);
  assert.equal(y.operatingIncome.derived, true);
  assert.ok(/pretax/i.test(y.operatingIncome.formula) && /interest expense/i.test(y.operatingIncome.formula));
  assert.ok(y.operatingIncome.components.length >= 4);
});
test('derived operating income agrees with the bottom-up build within 1%', () => {
  assert.ok(y.operatingIncome.crossCheck && y.operatingIncome.crossCheck.ok, JSON.stringify(y.operatingIncome.crossCheck));
});
test('LTM operating income is available and labelled derived', () => {
  assert.ok(fin.ltm.operatingIncome && fin.ltm.operatingIncome.derived);
  assert.equal(fin.ltm.operatingIncome.ltm, true);
  assert.equal(fin.ltm.operatingIncome.v, 25196e6 + 1012e6 - 912e6 + 630e6); // LTM to 2026-06-28 from 10-K FY2025 + 10-Q YTD
  assert.ok(/LTM to 2026-06-28/.test(fin.ltm.operatingIncome.basis));
});
test('EBITDA is computed from the derived operating income', () => assert.ok(y.ebitda && y.ebitda.v > y.operatingIncome.v));
test('a company that reports OperatingIncomeLoss is NOT marked derived', () => {
  const f = jnjFacts(); const rep = f.facts['us-gaap'].OperatingIncomeLoss.units.USD;
  rep.push({ start: '2024-12-30', end: '2025-12-28', val: 1, accn: 'x', fy: 2025, fp: 'FY', form: '10-K', filed: '2026-02-11' });
  const r = buildFin(f, jnjSub, 5).years[0];
  assert.equal(r.operatingIncome.derived, undefined);
});
test('ROIC can be computed for FY2025 (operating income now present)', () => {
  assert.ok(y.operatingIncome && y.bal.equity);
});

test('LTM R&D uses the total tag (not 109m)', () => assert.ok(fin.ltm.rd.v > 14e9, fin.ltm.rd.v));
test('R&D is a plausible share of revenue (10-25%)', () => { const r = y.rd.v / y.revenue.v; assert.ok(r > 0.10 && r < 0.25, r); });

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
