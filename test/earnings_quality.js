'use strict';
// Unit tests for lib/memo/earnings_quality.js
// Run: node test/earnings_quality.js
const assert = require('assert');
const { computeEarningsQuality } = require('../lib/memo/earnings_quality');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  PASS', name); pass++; }
  catch (e) { console.error('  FAIL', name, '-', e.message); fail++; }
}

// ---------------------------------------------------------------------------
// Helpers to build minimal fin objects
// ---------------------------------------------------------------------------
function cell(v, tag) { return { v, tag: tag || 'TestTag', accn: 'test-accn', form: '10-K', filed: '2024-02-01', end: '2023-12-31' }; }
function ltmCell(v, tag) { return { v, tag: tag || 'TestTag', accn: 'test-accn', form: '10-K', filed: '2024-02-01', periodEnd: '2023-12-31', ltm: true, basis: 'LTM' }; }

function makeFin({ ni, ocf, sbc, rev, a0, a1, recv, inv, pay, cogs, hasY1 = true } = {}) {
  const y0 = {
    fy: 2023, end: '2023-12-31',
    revenue: rev != null ? cell(rev, 'Revenues') : null,
    cogs: cogs != null ? cell(cogs, 'CostOfRevenue') : null,
    bal: {
      assets: a0 != null ? cell(a0, 'Assets') : null,
      receivables: recv != null ? cell(recv, 'AccountsReceivableNetCurrent') : null,
      inventory: inv != null ? cell(inv, 'InventoryNet') : null,
      payables: pay != null ? cell(pay, 'AccountsPayableCurrent') : null,
    },
  };
  const y1 = hasY1 ? {
    fy: 2022, end: '2022-12-31',
    bal: { assets: a1 != null ? cell(a1, 'Assets') : null },
  } : null;
  return {
    ltm: {
      netIncome: ni != null ? ltmCell(ni, 'NetIncomeLoss') : null,
      ocf: ocf != null ? ltmCell(ocf, 'NetCashProvidedByUsedInOperatingActivities') : null,
      sbc: sbc != null ? ltmCell(sbc, 'ShareBasedCompensation') : null,
      revenue: rev != null ? ltmCell(rev, 'Revenues') : null,
    },
    years: hasY1 ? [y0, y1] : [y0],
  };
}

const ctx = { link: accn => 'https://example.com/' + accn };

// ---------------------------------------------------------------------------
// 1. Accruals ratio
// ---------------------------------------------------------------------------
console.log('\nAccruals ratio');

test('positive accruals (NI > OCF)', () => {
  const fin = makeFin({ ni: 1e9, ocf: 600e6, a0: 10e9, a1: 8e9 });
  const r = computeEarningsQuality(fin, ctx);
  const eq = r.out;
  // (1e9 - 0.6e9) / 9e9 = 0.4/9 ≈ 0.0444
  assert.ok(eq.accruals !== null);
  assert.ok(eq.accruals.v > 0);
  assert.ok(Math.abs(eq.accruals.v - 0.4e9 / 9e9) < 1e-9);
  assert.equal(eq.accruals.flag, false); // 0.044 < 0.10
});

test('negative accruals (OCF > NI)', () => {
  const fin = makeFin({ ni: 500e6, ocf: 1.2e9, a0: 10e9, a1: 8e9 });
  const r = computeEarningsQuality(fin, ctx);
  assert.ok(r.out.accruals.v < 0);
  assert.equal(r.out.accruals.flag, false);
});

test('accruals flagged when |ratio| > 0.10', () => {
  // (2e9 - 0) / 10e9 = 0.2 > 0.10
  const fin = makeFin({ ni: 2e9, ocf: 0, a0: 10e9, a1: 10e9 });
  const r = computeEarningsQuality(fin, ctx);
  assert.ok(r.out.accruals.flag, 'should be flagged');
});

test('accruals NOT_FOUND when assets missing', () => {
  const fin = makeFin({ ni: 1e9, ocf: 0.8e9, a0: null, a1: null });
  const r = computeEarningsQuality(fin, ctx);
  assert.equal(r.out.accruals, null);
  const num = r.nums.find(n => n.key === 'eq.accruals');
  assert.equal(num.status, 'NOT_FOUND');
});

test('accruals NOT_FOUND when only one year of assets', () => {
  const fin = makeFin({ ni: 1e9, ocf: 0.8e9, a0: 10e9, a1: null, hasY1: false });
  const r = computeEarningsQuality(fin, ctx);
  assert.equal(r.out.accruals, null);
  const num = r.nums.find(n => n.key === 'eq.accruals');
  assert.equal(num.status, 'NOT_FOUND');
});

test('accruals NOT_FOUND when NI missing', () => {
  const fin = makeFin({ ni: null, ocf: 0.8e9, a0: 10e9, a1: 9e9 });
  const r = computeEarningsQuality(fin, ctx);
  assert.equal(r.out.accruals, null);
});

// ---------------------------------------------------------------------------
// 2. Cash conversion
// ---------------------------------------------------------------------------
console.log('\nCash conversion');

test('CCR > 1.0 (strong cash)', () => {
  const fin = makeFin({ ni: 1e9, ocf: 1.5e9 });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.ok(Math.abs(eq.cash_conv.v - 1.5) < 1e-9);
  assert.equal(eq.cash_conv.flag, false);
});

test('CCR < 0.80 flagged (when NI positive)', () => {
  const fin = makeFin({ ni: 1e9, ocf: 700e6 });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.ok(eq.cash_conv.flag, 'should be flagged');
});

test('CCR < 0.80 NOT flagged when NI is negative', () => {
  // NI negative: ratio is negative, flag only triggers when NI > 0
  const fin = makeFin({ ni: -500e6, ocf: 300e6 });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.equal(eq.cash_conv.flag, false);
});

test('CCR NOT_FOUND when NI is zero', () => {
  const fin = makeFin({ ni: 0, ocf: 500e6 });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.equal(eq.cash_conv, null);
  const num = computeEarningsQuality(fin, ctx).nums.find(n => n.key === 'eq.cash_conv');
  assert.equal(num.status, 'NOT_FOUND');
});

// ---------------------------------------------------------------------------
// 3. DSO
// ---------------------------------------------------------------------------
console.log('\nDSO');

test('DSO computed correctly', () => {
  // AR = 30 days of revenue: recv = rev/365 * 30
  const rev = 3650e6; // $3.65B
  const recv = rev / 365 * 30; // 30 days
  const fin = makeFin({ rev, recv });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.ok(Math.abs(eq.dso.v - 30) < 0.01);
});

test('DSO NOT_FOUND when AR missing', () => {
  const fin = makeFin({ rev: 1e9, recv: null });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.equal(eq.dso, null);
});

test('DSO NOT_FOUND when revenue zero', () => {
  const fin = makeFin({ rev: 0, recv: 100e6 });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.equal(eq.dso, null);
});

// ---------------------------------------------------------------------------
// 4. DIO
// ---------------------------------------------------------------------------
console.log('\nDIO');

test('DIO computed correctly', () => {
  const cogs = 3650e6;
  const inv = cogs / 365 * 45; // 45 days
  const fin = makeFin({ rev: 5e9, cogs, inv });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.ok(Math.abs(eq.dio.v - 45) < 0.01);
});

test('DIO NOT_FOUND when inventory missing', () => {
  const fin = makeFin({ cogs: 1e9, inv: null });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.equal(eq.dio, null);
});

test('DIO NOT_FOUND when COGS missing', () => {
  const fin = makeFin({ inv: 100e6, cogs: null });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.equal(eq.dio, null);
  const num = computeEarningsQuality(fin, ctx).nums.find(n => n.key === 'eq.dio');
  assert.equal(num.status, 'NOT_FOUND');
});

// ---------------------------------------------------------------------------
// 5. DPO
// ---------------------------------------------------------------------------
console.log('\nDPO');

test('DPO computed correctly', () => {
  const cogs = 3650e6;
  const pay = cogs / 365 * 60; // 60 days
  const fin = makeFin({ rev: 5e9, cogs, pay });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.ok(Math.abs(eq.dpo.v - 60) < 0.01);
});

test('DPO NOT_FOUND when payables missing', () => {
  const fin = makeFin({ cogs: 1e9, pay: null });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.equal(eq.dpo, null);
});

// ---------------------------------------------------------------------------
// 6. SBC % revenue
// ---------------------------------------------------------------------------
console.log('\nSBC % revenue');

test('SBC 3% not flagged', () => {
  const fin = makeFin({ sbc: 30e6, rev: 1e9 });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.ok(Math.abs(eq.sbc_rev.v - 0.03) < 1e-9);
  assert.equal(eq.sbc_rev.flag, false);
});

test('SBC 8% flagged', () => {
  const fin = makeFin({ sbc: 80e6, rev: 1e9 });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.ok(eq.sbc_rev.flag, 'should be flagged at 8%');
});

test('SBC NOT_FOUND when SBC missing', () => {
  const fin = makeFin({ sbc: null, rev: 1e9 });
  const eq = computeEarningsQuality(fin, ctx).out;
  assert.equal(eq.sbc_rev, null);
});

// ---------------------------------------------------------------------------
// 7. nums array completeness
// ---------------------------------------------------------------------------
console.log('\nnums completeness');

test('nums always has exactly 6 entries regardless of missing data', () => {
  const fin = makeFin({}); // everything null
  const r = computeEarningsQuality(fin, ctx);
  assert.equal(r.nums.length, 6);
});

test('all 6 mkNum keys present', () => {
  const fin = makeFin({});
  const r = computeEarningsQuality(fin, ctx);
  const keys = r.nums.map(n => n.key);
  assert.ok(keys.includes('eq.accruals'));
  assert.ok(keys.includes('eq.cash_conv'));
  assert.ok(keys.includes('eq.dso'));
  assert.ok(keys.includes('eq.dio'));
  assert.ok(keys.includes('eq.dpo'));
  assert.ok(keys.includes('eq.sbc_rev'));
});

test('all NOT_FOUND nums have null value', () => {
  const fin = makeFin({});
  const r = computeEarningsQuality(fin, ctx);
  for (const n of r.nums) {
    assert.equal(n.status, 'NOT_FOUND');
    assert.equal(n.value, null);
  }
});

test('flagged nums have UNVERIFIED status', () => {
  const fin = makeFin({ ni: 3e9, ocf: 0, a0: 10e9, a1: 10e9 }); // big accruals flag
  const r = computeEarningsQuality(fin, ctx);
  const accruals = r.nums.find(n => n.key === 'eq.accruals');
  assert.equal(accruals.status, 'UNVERIFIED');
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
