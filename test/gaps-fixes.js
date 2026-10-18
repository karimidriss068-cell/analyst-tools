'use strict';
// Phase 2 batch 1: fixes for gaps found by the coverage report (LLY capex tag, LLY operating income, derived gross profit). Run: node test/gaps-fixes.js
const assert = require('assert');
const { buildFin } = require('../lib/memo/fin');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const FY = { start: '2025-01-01', end: '2025-12-31', fy: 2025, fp: 'FY', form: '10-K', filed: '2026-02-20', accn: 'acc-fy25' };
const U = (v, extra = {}) => ({ units: { USD: [{ ...FY, val: v, ...extra }] } });
const sub = { sic: '2834', name: 'TESTCO' };
const mk = tags => ({ facts: { 'us-gaap': tags } });

test('capex: PaymentsToAcquireOtherPropertyPlantAndEquipment is used when the standard capex tags are absent (LLY)', () => {
  const f = mk({ NetIncomeLoss: U(100), RevenueFromContractWithCustomerExcludingAssessedTax: U(1000), PaymentsToAcquireOtherPropertyPlantAndEquipment: U(7841), NetCashProvidedByUsedInOperatingActivities: U(9000) });
  const y = buildFin(f, sub, 3).years[0];
  assert.equal(y.capex.v, 7841); assert.equal(y.capex.tag, 'PaymentsToAcquireOtherPropertyPlantAndEquipment'); assert.equal(y.fcf.v, 9000 - 7841);
});
test('operating income uses the total non-operating line when present (LLY: pretax 25,731 - nonop (-571) = 26,302), not a partial interest-only build', () => {
  const f = mk({ NetIncomeLoss: U(20000), RevenueFromContractWithCustomerExcludingAssessedTax: U(50000),
    IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest: U(25731), NonoperatingIncomeExpense: U(-571), InterestExpenseNonoperating: U(895) });
  const oi = buildFin(f, sub, 3).years[0].operatingIncome;
  assert.equal(oi.v, 25731 + 571); assert.equal(oi.derived, true); assert.ok(/total non-operating/.test(oi.formula));
});
test('without a total line the interest/other build is still used (JNJ path)', () => {
  const f = mk({ NetIncomeLoss: U(1), RevenueFromContractWithCustomerExcludingAssessedTax: U(100),
    IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest: U(32581), InterestExpenseNonoperating: U(971), InvestmentIncomeInterest: U(1056), OtherNonoperatingIncomeExpense: U(7209) });
  assert.equal(buildFin(f, sub, 3).years[0].operatingIncome.v, 32581 + 971 - 1056 - 7209);
});
test('gross profit is derived = revenue - cost of goods sold when not tagged, labelled DERIVED with formula', () => {
  const f = mk({ NetIncomeLoss: U(1), RevenueFromContractWithCustomerExcludingAssessedTax: U(61160), CostOfGoodsAndServicesSold: U(18204) });
  const g = buildFin(f, sub, 3).years[0].grossProfit;
  assert.equal(g.v, 61160 - 18204); assert.equal(g.derived, true); assert.ok(/revenue - cost of goods sold/.test(g.formula));
});
test('a tagged GrossProfit is used as reported, not derived', () => {
  const f = mk({ NetIncomeLoss: U(1), RevenueFromContractWithCustomerExcludingAssessedTax: U(100), CostOfGoodsAndServicesSold: U(40), GrossProfit: U(61) });
  const g = buildFin(f, sub, 3).years[0].grossProfit;
  assert.equal(g.v, 61); assert.equal(g.derived, undefined);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
