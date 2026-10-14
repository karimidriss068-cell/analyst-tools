'use strict';
// Unit tests for lib/memo/narrative.js — number parsing and cross-check logic.
// Run: node test/narrative.js
const assert = require('assert');
const { parseNumbers, checkNumber } = require('../lib/memo/narrative');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  PASS', name); pass++; }
  catch (e) { console.error('  FAIL', name, '-', e.message); fail++; }
}

// ---------------------------------------------------------------------------
// parseNumbers
// ---------------------------------------------------------------------------
console.log('\nparseNumbers');

test('USD with B suffix', () => {
  const r = parseNumbers('Revenue of $1.5B in the quarter.');
  assert.equal(r.length, 1);
  assert.equal(r[0].raw, '$1.5B');
  assert.equal(r[0].normalized, 1500); // $1.5B → 1500 USD millions
});

test('USD with M suffix', () => {
  const r = parseNumbers('Operating income $450M.');
  assert.equal(r[0].normalized, 450);
});

test('USD with T suffix', () => {
  const r = parseNumbers('Total assets $2.3T.');
  assert.equal(r[0].normalized, 2.3e6); // $2.3T → 2_300_000 USD millions
});

test('negative USD', () => {
  const r = parseNumbers('Net loss of -$183.3M last year.');
  assert.equal(r.length, 1);
  assert.ok(r[0].normalized < 0);
  assert.equal(r[0].normalized, -183.3);
});

test('percentage', () => {
  const r = parseNumbers('Gross margin improved to 42.7%.');
  assert.equal(r.length, 1);
  assert.ok(r[0].isPct);
  assert.ok(Math.abs(r[0].normalized - 0.427) < 1e-9);
});

test('negative percentage', () => {
  const r = parseNumbers('Revenue declined -5.4% year-over-year.');
  assert.ok(r[0].isPct);
  assert.ok(Math.abs(r[0].normalized - (-0.054)) < 1e-9);
});

test('multiple (x suffix)', () => {
  const r = parseNumbers('Trading at 12.5x EV/EBITDA.');
  assert.equal(r.length, 1);
  assert.ok(r[0].isMult);
  assert.equal(r[0].normalized, 12.5);
});

test('plain USD no suffix', () => {
  const r = parseNumbers('Share price $45.60.');
  assert.equal(r.length, 1);
  assert.equal(r[0].normalized, 45.6);
});

test('multiple numbers in sentence', () => {
  const r = parseNumbers('Revenue $2.1B, up 15.0%, at 18x EV/Sales.');
  // Should find $2.1B, 15.0%, 18x
  assert.equal(r.length, 3);
  assert.equal(r.find(x => x.isMult).normalized, 18);
  assert.ok(r.find(x => x.isPct));
});

test('no numbers', () => {
  const r = parseNumbers('The company operates globally with strong brand recognition.');
  assert.equal(r.length, 0);
});

test('USD with comma separators', () => {
  const r = parseNumbers('Cash position of $1,234M.');
  assert.equal(r.length, 1);
  assert.equal(r[0].normalized, 1234);
});

test('returns sorted by index', () => {
  const r = parseNumbers('EV/EBITDA 11x and revenue $5.0B.');
  assert.ok(r[0].index < r[1].index);
});

// ---------------------------------------------------------------------------
// checkNumber
// ---------------------------------------------------------------------------
console.log('\ncheckNumber');

const NUMS = [
  { key: 'ltm.revenue',     label: 'LTM Revenue',     value: 5000,   unit: '$m',  status: 'VERIFIED', display: '$5.0B', src: { form: '10-K' } },
  { key: 'val.ev_ebitda',   label: 'EV/EBITDA',       value: 12.5,   unit: 'x',   status: 'VERIFIED', display: '12.5x', src: { form: '10-K' } },
  { key: 'val.op_margin',   label: 'Operating Margin', value: 0.235,  unit: '%',   status: 'VERIFIED', display: '23.5%', src: { form: '10-K' } },
  { key: 'capm.rf',         label: 'Risk-free Rate',   value: 4.50,   unit: '%',   status: 'SOURCED',  display: '4.50%', src: { form: '10-K' } },
  { key: 'ltm.ebitda',      label: 'LTM EBITDA',       value: 800,    unit: '$m',  status: 'VERIFIED', display: '$800M', src: { form: '10-K' } },
];

const PASSAGES = [
  // $1,234M → normalized 1234; "1,234" appears verbatim in this passage
  { id: 'P1', text: 'The company operates 1,234 retail locations across North America.' },
];

test('exact USD match', () => {
  // $5.0B = 5000 USD millions
  const [p] = parseNumbers('Revenue was $5.0B last year.');
  const r = checkNumber(p, NUMS, []);
  assert.ok(r.ok);
  assert.equal(r.via, 'figures');
  assert.equal(r.num.key, 'ltm.revenue');
});

test('within 1% tolerance', () => {
  // $5.02B = 5020 — 0.4% off from 5000
  const [p] = parseNumbers('Revenue approached $5.02B.');
  const r = checkNumber(p, NUMS, []);
  assert.ok(r.ok);
});

test('outside tolerance is not ok', () => {
  // $5.1B = 5100 — 2% off from 5000
  const [p] = parseNumbers('Revenue of $5.1B.');
  const r = checkNumber(p, NUMS, []);
  assert.ok(!r.ok);
  assert.equal(r.num.key, 'ltm.revenue'); // closest is still revenue
});

test('multiple match', () => {
  const [p] = parseNumbers('At 12.5x EV/EBITDA.');
  const r = checkNumber(p, NUMS, []);
  assert.ok(r.ok);
  assert.equal(r.num.key, 'val.ev_ebitda');
});

test('percentage match decimal stored', () => {
  // 23.5% → normalized 0.235 — register has 0.235
  const [p] = parseNumbers('Operating margin of 23.5%.');
  const r = checkNumber(p, NUMS, []);
  assert.ok(r.ok);
  assert.equal(r.num.key, 'val.op_margin');
});

test('percentage match pct-point stored (rf rate)', () => {
  // 4.50% → normalized 0.045 — register has 4.50 in pct-point form
  const [p] = parseNumbers('risk-free rate of 4.50%.');
  const r = checkNumber(p, NUMS, []);
  assert.ok(r.ok);
  assert.equal(r.num.key, 'capm.rf');
});

test('passage text fallback', () => {
  // $1,234M → normalized 1234; not in NUMS register (no entry near 1234)
  // but "1,234" appears verbatim in P1 passage text
  const [p] = parseNumbers('operates $1,234M worth of retail.');
  assert.ok(p, 'parseNumbers must find $1,234M');
  const r = checkNumber(p, NUMS, PASSAGES);
  assert.ok(r.ok, r.reason);
  assert.equal(r.via, 'passage');
});

test('no match returns ok:false with closest', () => {
  const [p] = parseNumbers('Revenue was $9.9B.');
  const r = checkNumber(p, NUMS, []);
  assert.ok(!r.ok);
  assert.ok(r.num !== null);       // closest found
  assert.ok(r.reason.includes('closest'));
});

test('empty register returns ok:false no closest', () => {
  const [p] = parseNumbers('Revenue $1.0B.');
  const r = checkNumber(p, [], []);
  assert.ok(!r.ok);
  assert.equal(r.num, null);
  assert.ok(r.reason.includes('no matching'));
});

test('NOT_FOUND status excluded from candidates', () => {
  const nums = [{ key: 'x', label: 'X', value: 1000, unit: '$m', status: 'NOT_FOUND', display: '$1.0B' }];
  const [p] = parseNumbers('Revenue $1.0B.');
  const r = checkNumber(p, nums, []);
  assert.ok(!r.ok);
  assert.equal(r.num, null); // NOT_FOUND is excluded
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
