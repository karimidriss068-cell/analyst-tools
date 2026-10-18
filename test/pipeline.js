'use strict';
// Pipeline / regulatory / launch passages are quoted, never written: only sentences present in the source text survive.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const PL = require('../lib/memo/pipeline');
let pass = 0, fail = 0;
const test = (n, f) => { try { f(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };

const text = [
  'Third parties have filed biologics license applications with the FDA seeking approval to market biosimilar versions of our product.',
  'The exercise of broad regulatory powers by the FDA may result in increased testing for approval of new drugs.',
  'In March the Company received FDA approval for DRUGX as an add-on treatment for adults with condition Y.',
  'The Company submitted a marketing authorisation application to the EMA for DRUGZ in the third quarter.',
  'We could face delays in clinical trial enrolment that may affect launch timing.',
  'Net sales increased because of volume.',
  'During 2025, the Company advanced its pipeline with several regulatory submissions and approvals as follows:',
  'Product Name', 'ALPHA (alphamab) Treatment of condition A * *', 'BETA (betamab) Treatment of condition B *', 'GAMMA (gammamab) Treatment of condition C *',
  'This is a long narrative paragraph that follows the table and goes on for quite a while so that the reader knows the table has ended; it repeats itself for length. '.repeat(3),
].join('\n');

test('keeps the company\'s own regulatory / launch events, verbatim', () => {
  const got = PL.pick(text);
  assert.ok(got.some(s => /received FDA approval for DRUGX/.test(s)));
  assert.ok(got.some(s => /submitted a marketing authorisation application/.test(s)));
  for (const s of got) assert.ok(text.includes(s), 'sentence must be a verbatim substring: ' + s);
});
test('drops risk statements, third-party actions and modal speculation', () => {
  const got = PL.pick(text).join(' ');
  assert.ok(!/Third parties/.test(got) && !/may result/.test(got) && !/could face/.test(got) && !/Net sales increased/.test(got));
});
test('quotes an approvals table as printed and stops at the narrative paragraph', () => {
  const t = PL.approvalsTable(text);
  assert.ok(t && /advanced its pipeline/.test(t.intro));
  // product + indication rows only: the column header and the per-market tick marks (asterisks) are dropped
  assert.deepStrictEqual(t.rows, ['ALPHA (alphamab) Treatment of condition A', 'BETA (betamab) Treatment of condition B', 'GAMMA (gammamab) Treatment of condition C']);
});
test('no qualifying text returns nothing (the memo then says NOT FOUND)', () => {
  assert.deepStrictEqual(PL.pick('Net sales increased. Margins widened due to mix.'), []);
  assert.equal(PL.approvalsTable('Nothing to see here.\nAt all.'), null);
});
test('real JNJ earnings-release exhibit: quotes launch / approval sentences', () => {
  const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'jnj', '8k', 'ex991.htm'), 'utf8');
  const got = PL.release([html]);
  assert.ok(got.length >= 1 && got.some(s => /approval|launch|market authorization/i.test(s)), JSON.stringify(got));
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
