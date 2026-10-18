'use strict';
// Phase 1 item 3: per-section as-of dates + banners. Run: node test/freshness.js
const assert = require('assert');
const { buildFreshness } = require('../lib/memo/freshness');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const base = () => ({
  fil: { latest_10k: { form: '10-K', filed: '2026-02-11', period: '2025-12-28' }, latest_10q: { form: '10-Q', filed: '2026-07-23', period: '2026-06-28' }, recent: [{ filed: '2026-10-13' }], latest_proxy: { filed: '2026-03-12' } },
  fin: { ltm: { revenue: { periodEnd: '2026-06-28', ltm: true } }, years: [{ end: '2025-12-28' }] },
  val: { price: { as_of: '2026-10-14' } }, moat: {}, mg: null, nw: null, today: '2026-10-15',
  latest_quarter: { newer_than_data: true, banner: 'Newer results exist: Q3 2026 ...', source: { filed: '2026-10-13' } },
});
test('every section has an as-of date and an age in days', () => {
  const f = buildFreshness(base());
  for (const s of f.sections) assert.ok('as_of' in s && 'age_days' in s && s.basis, s.key);
  assert.equal(f.sections.find(s => s.key === 'financials').as_of, '2026-06-28');
  assert.equal(f.sections.find(s => s.key === 'valuation').as_of, '2026-10-14');
  assert.equal(f.sections.find(s => s.key === 'latest_quarter').as_of, '2026-10-13');
  assert.equal(f.sections.find(s => s.key === 'financials').age_days, 109);
});
test('banner when an earnings release is newer than the financial data', () => {
  const f = buildFreshness(base());
  assert.equal(f.newer_earnings, true); assert.equal(f.newer_available, true); assert.ok(f.banners[0].startsWith('Newer results exist'));
});
test('banner when EDGAR has a periodic report newer than the XBRL data used', () => {
  const b = base(); b.latest_quarter = null; b.fin.ltm.revenue.periodEnd = '2026-03-29';
  const f = buildFreshness(b);
  assert.equal(f.newer_periodic, true); assert.ok(/period ended 2026-06-28/.test(f.banners.join(' ')));
});
test('stale-data banner after 135 days', () => {
  const b = base(); b.latest_quarter = null; b.today = '2026-12-01';
  const f = buildFreshness(b);
  assert.ok(f.banners.some(x => /STALE/.test(x)));
});
test('no banner when data is current', () => {
  const b = base(); b.latest_quarter = null; b.today = '2026-07-30';
  const f = buildFreshness(b);
  assert.equal(f.newer_available, false); assert.equal(f.banners.length, 0);
});
test('missing inputs give null as-of, never an invented date', () => {
  const f = buildFreshness({ fil: null, fin: null, val: null, moat: null, mg: null, nw: null, latest_quarter: null, today: '2026-10-15' });
  assert.equal(f.data_through, null); assert.equal(f.sections.find(s => s.key === 'valuation').as_of, null);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
