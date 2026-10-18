'use strict';
// Phase 2 batch 1 fixes found by independent verification against 10-K statements: face-of-statement operating income and balance-sheet total debt.
// Run: node test/face-debt.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { faceNonOperating } = require('../lib/memo/ixstatement');
const { buildFin } = require('../lib/memo/fin');
const { computeDebt } = require('../lib/memo/debt');
const { TAGS } = require('../lib/xbrl');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };

const nf = (name, v, extra = '') => `<ix:nonFraction name="us-gaap:${name}" contextRef="c1" unitRef="usd" scale="6" ${extra}>${v}</ix:nonFraction>`;
const row = (label, name, v, extra) => `<tr><td>${label}</td><td>${name ? nf(name, v, extra) : ''}</td></tr>`;
const table = rows => `<html><body><table>${rows.join('')}<tr><td>Net income</td><td>7,771</td></tr><tr><td>Diluted earnings per share</td><td>1.36</td></tr></table></body></html>`;

console.log('\nface-of-statement operating income');
test('PFE-style: one "Other (income)/deductions-net" line that already contains interest -> OI = pretax + 6,724 = 14,244 (not 16,312)', () => {
  const html = table([row('Total revenues', 'Revenues', '62,579'), row('Cost of sales', 'CostOfGoodsAndServicesSold', '16,067'), row('Other (income)/deductions--net', 'OtherNonoperatingIncomeExpense', '6,724', 'sign="-"'),
    row('Income from continuing operations before provision for taxes on income', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', '7,520')]);
  const f = faceNonOperating(html);
  assert.equal(f.items.length, 1); assert.equal(f.operating_income, 14244e6);
});
test('JNJ-style: interest income, interest expense and other are separate lines -> 25,287 from the real 10-K', () => {
  const f = faceNonOperating(fs.readFileSync(path.join(__dirname, 'fixtures/jnj/10k/main.htm'), 'utf8'));
  assert.deepEqual(f.items.map(i => i.concept), ['InvestmentIncomeInterest', 'InterestExpenseNonoperating', 'OtherNonoperatingIncomeExpense']);
  assert.equal(f.operating_income, 25287e6);
});
test('MRK-style: "Earnings per Common Share Assuming Dilution" is recognised as the diluted EPS row', () => {
  const html = `<table>${row('Sales', 'Revenues', '65,011')}${row('Other (income) expense, net', 'OtherNonoperatingIncomeExpense', '151', 'sign="-"')}${row('Income Before Taxes', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', '21,067')}<tr><td>Net Income</td><td>18,263</td></tr><tr><td>Earnings per Common Share Assuming Dilution</td><td>7.28</td></tr></table>`;
  assert.equal(faceNonOperating(html).operating_income, 21218e6);
});
test('no income statement found -> null (caller keeps the facts-only derivation)', () => assert.equal(faceNonOperating('<html><table><tr><td>x</td></tr></table></html>'), null));
test('buildFin with face items uses ONLY the presented concepts (interest tags in the notes are ignored)', () => {
  const FY = { start: '2025-01-01', end: '2025-12-31', fy: 2025, fp: 'FY', form: '10-K', filed: '2026-02-20', accn: 'acc' };
  const U = v => ({ units: { USD: [{ ...FY, val: v }] } });
  const facts = { facts: { 'us-gaap': { NetIncomeLoss: U(7771), RevenueFromContractWithCustomerExcludingAssessedTax: U(62579),
    IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest: U(7520), OtherNonoperatingIncomeExpense: U(-6724), InterestExpense: U(2671), InvestmentIncomeInterest: U(603), InterestExpenseNonoperating: U(2671) } } };
  const sub = { sic: '2834' };
  const old = buildFin(facts, sub, 3).years[0].operatingIncome.v;
  const face = buildFin(facts, sub, 3, { face: { items: [{ concept: 'OtherNonoperatingIncomeExpense', kind: 'income', label: 'Other (income)/deductions--net' }] } }).years[0].operatingIncome;
  assert.equal(old, 7520 + 2671 - 603 + 6724); // the double-counting result the audit caught
  assert.equal(face.v, 7520 + 6724); assert.equal(face.face, true); assert.ok(/presented on the income statement/.test(face.formula));
});

console.log('\nface revenue concept');
const { faceRevenue } = require('../lib/memo/ixstatement');
const isRow = (label, name, v) => `<tr><td>${label}</td><td><ix:nonFraction name="us-gaap:${name}" contextRef="c25" scale="6">${v}</ix:nonFraction></td></tr>`;
const ctx25 = '<xbrli:context id="c25"><xbrli:entity/><xbrli:period><xbrli:startDate>2025-01-01</xbrli:startDate><xbrli:endDate>2025-12-31</xbrli:endDate></xbrli:period></xbrli:context>';
const tail = [isRow('Income before income taxes', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', '20,000'), '<tr><td>Net income</td><td>1</td></tr><tr><td>Diluted earnings per share</td><td>1</td></tr>'].join('');
test('NEE-style: one total "Operating revenues" row tagged Revenues (27,412) is the revenue, not the 25,800 contract-revenue disclosure', () => {
  const html = `${ctx25}<table>${isRow('Operating revenues', 'Revenues', '27,412')}${isRow('Fuel, purchased power and interchange', 'FuelCosts', '5,000')}${tail}</table>`;
  const r = faceRevenue(html); assert.equal(r.concept, 'Revenues'); assert.equal(r.value, 27412e6);
});
test('CVX-style: sales, then equity income and other income, then a mixed total -> sales row is the revenue (184,432), not 189,031', () => {
  const html = `${ctx25}<table>${isRow('Sales and other operating revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', '184,432')}${isRow('Income from equity affiliates', 'EquityMethodInvestmentIncome', '3,000')}${isRow('Other income', 'NonoperatingIncome', '1,599')}${isRow('Total Revenues and Other Income', 'Revenues', '189,031')}${isRow('Purchased crude oil', 'CostOfGoodsAndServicesSold', '108,214')}${tail}</table>`;
  const r = faceRevenue(html); assert.equal(r.concept, 'RevenueFromContractWithCustomerExcludingAssessedTax'); assert.equal(r.value, 184432e6); assert.equal(r.mixed_total, true);
});
test('buildFin puts the face revenue concept first in the chain', () => {
  const FY = { start: '2025-01-01', end: '2025-12-31', fy: 2025, fp: 'FY', form: '10-K', filed: '2026-02-20', accn: 'acc' };
  const U = v => ({ units: { USD: [{ ...FY, val: v }] } });
  const facts = { facts: { 'us-gaap': { NetIncomeLoss: U(1), Revenues: U(27412), RevenueFromContractWithCustomerExcludingAssessedTax: U(25800) } } };
  assert.equal(buildFin(facts, { sic: '4911' }, 1).years[0].revenue.v, 25800);
  assert.equal(buildFin(facts, { sic: '4911' }, 1, { faceRevenueConcept: 'Revenues' }).years[0].revenue.v, 27412);
});

console.log('\ndebt concepts presented on the balance-sheet face (inline XBRL)');
const { faceDebt } = require('../lib/memo/ixstatement');
const ctxs = `<xbrli:context id="c25"><xbrli:entity/><xbrli:period><xbrli:instant>2025-12-31</xbrli:instant></xbrli:period></xbrli:context><xbrli:context id="c24"><xbrli:entity/><xbrli:period><xbrli:instant>2024-12-31</xbrli:instant></xbrli:period></xbrli:context>`;
const bsRow = (label, name, v25, v24) => `<tr><td>${label}</td><td><ix:nonFraction name="us-gaap:${name}" contextRef="${v25 === null ? 'c24' : 'c25'}" scale="6">${v25 === null ? v24 : v25}</ix:nonFraction></td><td>${v25 === null ? '' : `<ix:nonFraction name="us-gaap:${name}" contextRef="c24" scale="6">${v24}</ix:nonFraction>`}</td></tr>`;
const bs = rows => `${ctxs}<table>${[bsRow('Total assets', 'Assets', '324,012', '256,938'), ...rows, bsRow('Total liabilities and equity', 'LiabilitiesAndStockholdersEquity', '324,012', '256,938'), '<tr><td>VIE: Short-term borrowings</td><td><ix:nonFraction name="us-gaap:ShortTermBorrowings" contextRef="c25" scale="6">5,779</ix:nonFraction></td></tr>'].join('')}${Array.from({ length: 12 }, (_, i) => bsRow('Other ' + i, 'OtherLiabilitiesCurrent', '1', '1')).join('')}</table>`;
test('CVX-style: only the concepts shown on the balance sheet count; the notes-level DebtCurrent (10,918) is ignored', () => {
  const d = faceDebt(bs([bsRow('Short-term debt', 'ShortTermBorrowings', '977', '4,406'), bsRow('Long-term debt', 'LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities', '39,781', '20,135')]));
  assert.equal(d.total, 40758e6); assert.deepEqual(d.items.map(i => i.concept), ['ShortTermBorrowings', 'LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities']);
});
test('columns listed oldest-first (AMZN): the latest-period fact is used, not the first one', () => {
  const row = `<tr><td>Long-term debt</td><td><ix:nonFraction name="us-gaap:LongTermDebtNoncurrent" contextRef="c24" scale="6">52,623</ix:nonFraction></td><td><ix:nonFraction name="us-gaap:LongTermDebtNoncurrent" contextRef="c25" scale="6">65,648</ix:nonFraction></td></tr>`;
  const d = faceDebt(bs([row]));
  assert.equal(d.items[0].value, 65648e6); assert.equal(d.has_current_line, false);
});
test('rows after "Total liabilities and equity" (parenthetical VIE disclosure) are not counted', () => {
  const d = faceDebt(bs([bsRow('Long-term debt', 'LongTermDebt', '317,816', '283,279')]));
  assert.equal(d.items.length, 1); assert.equal(d.total, 317816e6);
});
test('label-embedded note amounts (PFE "...: 2025-$2,997") do not replace the value cell', () => {
  const row = `<tr><td>Short-term borrowings, including current portion of long-term debt: 2025-$ <ix:nonFraction name="us-gaap:LongTermDebtCurrent" contextRef="c25" scale="6">2,997</ix:nonFraction></td><td><ix:nonFraction name="us-gaap:DebtCurrent" contextRef="c25" scale="6">3,154</ix:nonFraction></td><td><ix:nonFraction name="us-gaap:DebtCurrent" contextRef="c24" scale="6">3,747</ix:nonFraction></td></tr>`;
  const d = faceDebt(bs([row]));
  assert.equal(d.items[0].concept, 'DebtCurrent'); assert.equal(d.items[0].value, 3154e6);
});
const { computeDebtFace } = require('../lib/memo/debt');
test('AMZN: no current-debt line on the balance sheet -> the current portion from the debt note is added and labelled', () => {
  const r = computeDebtFace(tags => { const m = { LongTermDebtNoncurrent: 65648, LongTermDebtCurrent: 2748 }; for (const t of tags) if (t in m) return { tag: t, val: m[t] }; return null; }, { items: [{ concept: 'LongTermDebtNoncurrent', current: false }], has_current_line: false });
  assert.equal(r.debt, 65648 + 2748); assert.ok(/debt note/.test(r.note));
});
test('CVX: a current-debt line exists -> the note-level DebtCurrent is NOT added', () => {
  const r = computeDebtFace(tags => { const m = { ShortTermBorrowings: 977, LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities: 39781, DebtCurrent: 10918, LongTermDebtCurrent: 2345 }; for (const t of tags) if (t in m) return { tag: t, val: m[t] }; return null; },
    { items: [{ concept: 'ShortTermBorrowings', current: true }, { concept: 'LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities', includes_current: true }], has_current_line: true });
  assert.equal(r.debt, 977 + 39781); assert.equal(r.note, null);
});

console.log('\ntotal debt as presented on the balance sheet');
const pick = m => tags => { for (const t of tags) if (t in m) return { tag: t, val: m[t] }; return null; };
test('JNJ: noncurrent 39,438 + loans and notes payable 8,495 = 47,933 (old rule gave 49,933: current portion counted twice)', () => {
  const r = computeDebt(pick({ LongTermDebtNoncurrent: 39438, DebtCurrent: 8500, ShortTermBorrowings: 8495, LongTermDebt: 41438, LongTermDebtCurrent: 2000 }), TAGS);
  assert.equal(r.debt, 47933);
});
test('PFE: noncurrent 61,641 + total current debt 3,154 = 64,795 (old rule missed 157 of other short-term borrowings)', () => {
  assert.equal(computeDebt(pick({ LongTermDebtNoncurrent: 61641, DebtCurrent: 3154, LongTermDebtCurrent: 2997, CommercialPaper: 0 }), TAGS).debt, 64795);
});
test('MRK: noncurrent 46,750 + current debt 2,589 = 49,339 (old rule used only the 2,300 current portion)', () => {
  assert.equal(computeDebt(pick({ LongTermDebtNoncurrent: 46750, DebtCurrent: 2589, LongTermDebtCurrent: 2300 }), TAGS).debt, 49339);
});
test('ABBV: no DebtCurrent; noncurrent 58,941 + current portion 6,056 + short-term borrowings 2,499 = 67,496', () => {
  assert.equal(computeDebt(pick({ LongTermDebtAndCapitalLeaseObligations: 58941, LongTermDebtAndCapitalLeaseObligationsCurrent: 6056, ShortTermBorrowings: 2499, LongTermDebt: 64503 }), TAGS).debt, 67496);
});
test('LLY: noncurrent 40,868 + DebtCurrent 1,635 = 42,503', () => assert.equal(computeDebt(pick({ LongTermDebtNoncurrent: 40868, DebtCurrent: 1635 }), TAGS).debt, 42503));
test('only a total LongTermDebt tag: noncurrent = total - current portion', () => assert.equal(computeDebt(pick({ LongTermDebt: 1000, LongTermDebtCurrent: 100, ShortTermBorrowings: 50 }), TAGS).debt, 900 + 100 + 50));
test('nothing tagged -> found=false (never a silent zero)', () => assert.equal(computeDebt(pick({}), TAGS).found, false));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
