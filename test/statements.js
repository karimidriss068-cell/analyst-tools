'use strict';
// Independent statement reader: reads JNJ FY2025 10-K HTML tables (no XBRL facts). Run: node test/statements.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const S = require('../lib/audit/statements');
const html = fs.readFileSync(path.join(__dirname, 'fixtures/jnj/10k/main.htm'), 'utf8');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const { statements: st } = S.findStatements(html);
test('number parser: parentheses negative, dash zero, commas and $', () => {
  assert.equal(S.parseNum('(1,234.5)'), -1234.5); assert.equal(S.parseNum('$ 25,399'), 25399); assert.equal(S.parseNum('—'), 0); assert.equal(S.parseNum('abc'), null);
});
test('finds the three primary statements', () => { assert.ok(st.income && st.balance && st.cashflow, Object.keys(st).join()); });
test('income statement: scale millions, latest year 2025 first', () => { assert.equal(st.income.scale, 1e6); assert.equal(Math.max(...st.income.years), 2025); });
test('reads sales to customers from the table (94,193)', () => assert.equal(S.readRow(st.income, [/^sales to customers$/i]).value, 94193));
test('reads net earnings from the table (26,804)', () => assert.equal(S.readRow(st.income, [/^net earnings$/i]).value, 26804));
test('reads cash dividends paid from the cash-flow table (12,381 as an outflow)', () => { const r = S.readRow(st.cashflow, [/dividends to shareholders|cash dividends|dividends paid/i]); assert.equal(Math.abs(r.value), 12381); });
test('reports which table and heading a figure came from', () => { const d = S.describe(st.income); assert.ok(d.table_index >= 0 && /statements? of earnings|income/i.test(d.heading || ''), JSON.stringify(d)); });
test('dividends per share from the equity-statement label: JNJ 5.14 (last row = latest year)', () => {
  const r = S.readDividendPerShare(S.tables(html), null, 2025); assert.equal(r.value, 5.14);
});
test('dividends per share from MD&A prose', () => {
  const r = S.readDividendPerShare([], 'Cash dividends declared per common share totaled $ 6.65 in 2025, $ 6.29 in 2024', 2025); assert.equal(r.value, 6.65);
  assert.equal(S.readDividendPerShare([], 'Cash dividends declared per common share totaled $ 6.65 in 2025', 2024), null);
});
test('dividends per share from a newest-first amount list (KO label, PEP prose)', () => {
  const ko = S.readDividendPerShare([{ index: 27, rows: [['Dividends (per share - $ 2.04 , $ 1.94 and $ 1.84 in 2025, 2024 and 2023, respectively)', '(8,779)', '(8,359)']] }], '', 2025);
  assert.equal(ko.value, 2.04);
  const pep = S.readDividendPerShare([], '(a) Cash dividends declared per common share were $ 5.6225 , $ 5.3300 and $ 4.9450 for 2025, 2024 and 2023, respectively.', 2025);
  assert.equal(pep.value, 5.6225);
});
test('diluted EPS under a header section (PFE style)', () => {
  const stmt = { table: { rows: [['Revenues'], ['Total revenues', '62,579', '63,627'], ['Earnings per common share--diluted :'], ['Net income attributable to Pfizer Inc. common shareholders', '1.36', '1.41'], ['Weighted-average shares--diluted', '5,713', '5,700']] }, years: [2025, 2024] };
  assert.equal(S.readDilutedEps(stmt).value, 1.36);
});
test('operating income row-build skips subtotals, interest/other lines and unlabeled totals (LLY style)', () => {
  const stmt = { table: { rows: [['Revenue', '65,179'], ['Cost of sales', '11,052'], ['Research and development', '13,337'], ['Marketing, selling, and administrative', '11,094'], ['Acquired in-process research and development', '2,910'], ['Asset impairment, restructuring, and other special charges', '484'], ['Other-net, (income) expense', '571'], ['39,448'], ['Income before income taxes', '25,731']] }, years: null };
  const rb = S.operatingIncomeRowBuild(stmt, [/^revenue$/i], [/before income taxes/i]);
  assert.equal(rb.value, 26302);
});
test('footnote markers and "(Note 7)" suffixes do not defeat label matching', () => {
  assert.equal(S.normLabel('Loans and notes payable (Note 7)'), 'Loans and notes payable');
  assert.equal(S.normLabel('Cost of sales (a), (b)'), 'Cost of sales');
});
test('dividends per share: a quarterly row under an annual year header is not used (CVX 1.71) - the label amount list wins (6.84)', () => {
  const tbl = [{ index: 142, rows: [['', '2025', '2024'], ['Dividends per share', '1.71', '1.71', '1.71']] }, { index: 160, rows: [['Cash dividends ($ 6.04 per share)', '-', '(11,336)'], ['Cash dividends ($ 6.52 per share)', '-', '(11,801)'], ['Cash dividends ($ 6.84 per share)', '-', '(12,751)']] }];
  assert.equal(S.readDividendPerShare(tbl, '', 2025).value, 6.84);
});
test('dividends per share: numeric row with matching year columns is preferred (JPM 5.80 over the equity-statement list)', () => {
  const tbl = [{ index: 64, rows: [['', '2025', '2024', '2023'], ['Cash dividends declared per share', '5.80', '4.80', '4.10']] }, { index: 335, rows: [['Common stock dividends ( $ 5.80 , $ 4.80 and $ 4.10 per share for 2025, 2024 and 2023, respectively)', '(16,060)', '(13,786)']] }];
  assert.equal(S.readDividendPerShare(tbl, '', 2025).value, 5.80);
});
test('note-reference column is dropped (XOM: "Earnings per share | 2 | 6.70 | 7.84 | 8.89")', () => {
  assert.deepEqual(S.valuesOf(['Earnings per share', '2', '6.70', '7.84', '8.89'], [2025, 2024, 2023]), [6.70, 7.84, 8.89]);
  assert.deepEqual(S.valuesOf(['Net income', '12', '40', '30'], [2025, 2024]), [40, 30]);
});
test('dividends per share from "of $5.94, $5.53 and $5.10 were declared in the years ended December 31, 2025" (CAT) and "were $2.27, $2.06 and $1.87 for the years ended ..." (NEE)', () => {
  assert.equal(S.readDividendPerShare([], 'Dividends per share of common stock of $ 5.94 , $ 5.53 and $ 5.10 were declared in the years ended December 31, 2025, 2024 and 2023', 2025).value, 5.94);
  assert.equal(S.readDividendPerShare([], '(a) Dividends per share were $ 2.27 , $ 2.06 and $ 1.87 for the years ended December 31, 2025, 2024 and 2023, respectively', 2025).value, 2.27);
});
test('diluted EPS: IBM-style section picks the "Total" row, and ignores the weighted share count (948,675,228)', () => {
  const stmt = { table: { rows: [['Net income (1)', '10,593', '6,023'], ['Assuming dilution'], ['Continuing operations', 'H', '11.14', '6.42'], ['Total', 'H', '11.17', '6.43'], ['Basic'], ['Weighted-average number of common shares outstanding'], ['Assuming dilution', '948,675,228', '937,161,224']] }, years: [2025, 2024] };
  assert.equal(S.readDilutedEps(stmt).value, 11.17);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
