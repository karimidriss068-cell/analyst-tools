'use strict';
// Coverage states and reason codes. Run: node test/coverage.js
const assert = require('assert');
const { buildCoverage, REASONS } = require('../lib/audit/coverage');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const FY = { start: '2025-01-01', end: '2025-12-31', fy: 2025, fp: 'FY', form: '10-K', filed: '2026-02-20', accn: 'acc' };
const U = (v, o = {}) => ({ units: { USD: [{ ...FY, val: v, ...o }] } });
const subOf = (sic, extra = {}) => ({ sic, name: 'T', filings: { recent: { form: ['10-K'], reportDate: ['2025-12-31'], filingDate: ['2026-02-20'], accessionNumber: ['acc'], primaryDocument: ['x.htm'], items: [''] } }, ...extra });
const industrial = { NetIncomeLoss: U(100), RevenueFromContractWithCustomerExcludingAssessedTax: U(1000), NetCashProvidedByUsedInOperatingActivities: U(150), PaymentsToAcquirePropertyPlantAndEquipment: U(40) };
const rowOf = (c, k) => c.rows.find(r => r.key === k);

test('every row ends in FOUND, DERIVED or NOT_AVAILABLE with a known reason code (no silent gaps)', () => {
  const c = buildCoverage({ facts: { facts: { 'us-gaap': industrial } }, sub: subOf('3590'), ticker: 'T' });
  assert.equal(c.silent_gaps, 0);
  for (const r of c.rows) { assert.ok(['FOUND', 'DERIVED', 'NOT_AVAILABLE'].includes(r.state), r.key); if (r.state === 'NOT_AVAILABLE') assert.ok(REASONS.includes(r.reason), r.key + ' ' + r.reason); }
});
test('found metric carries tag, value and accession', () => {
  const c = buildCoverage({ facts: { facts: { 'us-gaap': industrial } }, sub: subOf('3590'), ticker: 'T' });
  const r = rowOf(c, 'revenue'); assert.equal(r.state, 'FOUND'); assert.equal(r.value, 1000); assert.equal(r.accn, 'acc'); assert.ok(r.tag);
});
test('FCF is DERIVED with its formula', () => {
  const c = buildCoverage({ facts: { facts: { 'us-gaap': industrial } }, sub: subOf('3590'), ticker: 'T' });
  const r = rowOf(c, 'fcf'); assert.equal(r.state, 'DERIVED'); assert.equal(r.value, 110); assert.ok(/operating cash flow - capital expenditure/.test(r.formula));
});
test('bank: revenue/EBITDA/FCF are NOT_APPLICABLE_SECTOR', () => {
  const c = buildCoverage({ facts: { facts: { 'us-gaap': { NetIncomeLoss: U(100), Assets: U(5000, { start: undefined }) } } }, sub: subOf('6021'), ticker: 'B' });
  for (const k of ['revenue', 'ebitda', 'fcf']) { assert.equal(rowOf(c, k).state, 'NOT_AVAILABLE'); assert.equal(rowOf(c, k).reason, 'NOT_APPLICABLE_SECTOR'); }
});
test('optional item never tagged anywhere -> NOT_DISCLOSED', () => {
  const c = buildCoverage({ facts: { facts: { 'us-gaap': industrial } }, sub: subOf('3590'), ticker: 'T' });
  assert.equal(rowOf(c, 'rd').reason, 'NOT_DISCLOSED');
});
test('item tagged only in older years -> NOT_TAGGED with the last period named', () => {
  const old = { ...industrial, PaymentsForRepurchaseOfCommonStock: { units: { USD: [{ ...FY, start: '2023-01-01', end: '2023-12-31', val: 5 }] } } };
  const r = rowOf(buildCoverage({ facts: { facts: { 'us-gaap': old } }, sub: subOf('3590'), ticker: 'T' }), 'buybacks');
  assert.equal(r.reason, 'NOT_TAGGED'); assert.ok(/2023-12-31/.test(r.detail));
});
test('a newer periodic report on EDGAR does not turn a missing fiscal-year item into DATA_LAG (reason is inherited)', () => {
  const sub = subOf('3590'); sub.filings.recent.form.unshift('10-Q'); sub.filings.recent.reportDate.unshift('2026-06-30'); sub.filings.recent.filingDate.unshift('2026-07-30'); sub.filings.recent.accessionNumber.unshift('q'); sub.filings.recent.primaryDocument.unshift('q.htm'); sub.filings.recent.items.unshift('');
  const c = buildCoverage({ facts: { facts: { 'us-gaap': industrial } }, sub, ticker: 'T' });
  assert.equal(rowOf(c, 'operatingIncome').reason, 'NOT_TAGGED');
  assert.equal(rowOf(c, 'ltm.operatingIncome').reason, 'NOT_TAGGED');   // LTM inherits the fiscal-year reason: a newer 10-Q is not what is missing
  assert.match(rowOf(c, 'ltm.operatingIncome').detail, /Fiscal-year figure is not available/);
  assert.equal(rowOf(c, 'rd').reason, 'NOT_DISCLOSED');                // a complete fiscal year cannot be missing because of a newer 10-Q
});
test('debt repurchases are not share repurchases (PLD "Repurchase of and payments on debt")', () => {
  const old = { ...industrial, PaymentsForRepurchaseOfCommonStock: { units: { USD: [{ ...FY, start: '2024-01-01', end: '2024-12-31', val: 0 }] } } };
  const html = '<table><tr><td>Operating activities</td></tr><tr><td>Net cash provided by operating activities</td><td>1</td></tr><tr><td>Net cash used in investing activities</td><td>1</td></tr><tr><td>Net cash used in financing activities</td><td>1</td></tr><tr><td>Repurchase of and payments on debt</td><td>(701,861)</td></tr></table>';
  const r = rowOf(buildCoverage({ facts: { facts: { 'us-gaap': old } }, sub: subOf('3590'), ticker: 'T', html }), 'buybacks');
  assert.equal(r.reason, 'NOT_DISCLOSED');
});
test('10-K html with no repurchase row turns NOT_TAGGED into NOT_DISCLOSED (PFE case)', () => {
  const old = { ...industrial, PaymentsForRepurchaseOfCommonStock: { units: { USD: [{ ...FY, start: '2024-01-01', end: '2024-12-31', val: 0 }] } } };
  const html = '<table><tr><td>Financing Activities</td></tr><tr><td>Net cash provided by operating activities</td><td>1</td></tr><tr><td>Net cash used in investing activities</td><td>1</td></tr><tr><td>Net cash used in financing activities</td><td>1</td></tr><tr><td>Cash dividends paid</td><td>(5)</td></tr></table>';
  const r = rowOf(buildCoverage({ facts: { facts: { 'us-gaap': old } }, sub: subOf('3590'), ticker: 'T', html }), 'buybacks');
  assert.equal(r.reason, 'NOT_DISCLOSED'); assert.ok(/no such row/.test(r.detail));
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
