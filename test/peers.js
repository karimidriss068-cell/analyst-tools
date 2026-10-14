'use strict';
// Unit tests for lib/peers.js scoreCandidate (pure; no network).
// Run: node test/peers.js
const assert = require('assert');
const { scoreCandidate } = require('../lib/peers');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  PASS', name); pass++; }
  catch (e) { console.error('  FAIL', name, '-', e.message); fail++; }
}

console.log('\nscoreCandidate');

test('exact SIC without size ranks at base 100', () => {
  const r = scoreCandidate({ ticker: 'AAA', size: 0, sic_match: 'exact SIC 7372' }, null, 'calendar-2025 revenue (XBRL frames)');
  assert.equal(r.score, 100);
  assert.equal(r.size_distance, null);
  assert.ok(/exact SIC 7372/.test(r.reason));
  assert.ok(/ranked by SIC only/.test(r.reason));
});

test('sibling SIC without size ranks at base 70', () => {
  const r = scoreCandidate({ ticker: 'BBB', size: 100, sic_match: 'sibling SIC 737x' }, null, 'label');
  assert.equal(r.score, 70);
  assert.equal(r.size_distance, null);
});

test('exact SIC with identical size → distance 0, score 100', () => {
  const r = scoreCandidate({ ticker: 'CCC', size: 1e9, sic_match: 'exact SIC 3571' }, 1e9, 'calendar-2025 revenue (XBRL frames)');
  assert.equal(r.size_distance, 0);
  assert.equal(r.score, 100);
  assert.ok(/size distance 0\.00 log/.test(r.reason));
});

test('exact SIC one log-unit away → score 90', () => {
  // ln(e) = 1 when size/target = e
  const target = 1e9;
  const size = target * Math.E;
  const r = scoreCandidate({ ticker: 'DDD', size, sic_match: 'exact SIC 3571' }, target, 'size label');
  assert.ok(Math.abs(r.size_distance - 1) < 1e-9);
  assert.equal(r.score, 90);
});

test('sibling SIC one log-unit away → score 60', () => {
  const target = 1e9;
  const size = target * Math.E;
  const r = scoreCandidate({ ticker: 'EEE', size, sic_match: 'sibling SIC 357x' }, target, 'size label');
  assert.ok(Math.abs(r.size_distance - 1) < 1e-9);
  assert.equal(r.score, 60);
});

test('score rounds to 2 decimal places', () => {
  const target = 100;
  const size = 150; // ln(1.5) ≈ 0.405465
  const r = scoreCandidate({ ticker: 'FFF', size, sic_match: 'exact SIC 1000' }, target, 'L');
  const expected = Math.round((100 - Math.abs(Math.log(1.5)) * 10) * 100) / 100;
  assert.equal(r.score, expected);
});

test('preserves ticker / name / cik / size fields', () => {
  const row = { ticker: 'ZZZ', name: 'Zed Co', cik: '0000123456', size: 5e8, sic_match: 'exact SIC 9999' };
  const r = scoreCandidate(row, 5e8, 'L');
  assert.equal(r.ticker, 'ZZZ');
  assert.equal(r.name, 'Zed Co');
  assert.equal(r.cik, '0000123456');
  assert.equal(r.size, 5e8);
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
