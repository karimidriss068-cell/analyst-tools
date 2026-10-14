'use strict';
// Phase 1 item 2: plausibility checks. Run: node test/plausibility.js
const assert = require('assert');
const { jnjFacts, jnjSub } = require('./fixtures/load-jnj');
const { buildFin } = require('../lib/memo/fin');
const { checkPlausibility } = require('../lib/memo/plausibility');
let pass = 0, fail = 0;
const queue = [];
const test = (n, fn) => queue.push([n, fn]);
const fin = buildFin(jnjFacts(), jnjSub, 5);
const cell = (v, end = '2025-12-28', start = '2024-12-30') => ({ v, end, start, tag: 't', accn: 'a' });

console.log('\nItem 2: plausibility');
test('the OLD wrong R&D (109m on 94bn revenue, pharma) is suppressed', () => {
  const years = [{ fy: 2025, end: '2025-12-28', revenue: cell(94193e6), rd: cell(109e6) }];
  const r = checkPlausibility({ years, ltm: {}, sic: '2834', financial: false });
  const f = r.get('fy2025.rd');
  assert.ok(f && f.severity === 'suppress' && /R&D/.test(f.reason), JSON.stringify(f));
});
test('corrected JNJ R&D (15.6% of revenue) is not flagged', () => {
  const r = checkPlausibility({ years: fin.years, ltm: fin.ltm, sic: '2834', financial: false });
  assert.equal(r.get('fy2025.rd'), undefined);
});
test('R&D above 60% of revenue is suppressed for any industry', () => {
  const r = checkPlausibility({ years: [{ fy: 2025, end: '2025-12-28', revenue: cell(100e6), rd: cell(80e6) }], ltm: {}, sic: '7372', financial: false });
  assert.equal(r.get('fy2025.rd').severity, 'suppress');
});
test('large YoY jump is flagged for review but still shown', () => {
  const years = [{ fy: 2025, end: '2025-12-28', pretax: cell(32581e6) }, { fy: 2024, end: '2024-12-29', pretax: cell(16687e6, '2024-12-29', '2024-01-01') }];
  const f = checkPlausibility({ years, ltm: {}, sic: '2834', financial: false }).get('fy2025.pretax');
  assert.ok(f && f.severity === 'review' && /95%/.test(f.reason), JSON.stringify(f));
});
test('moderate change (+7%) is not flagged', () => {
  const years = [{ fy: 2025, end: '2025-12-28', revenue: cell(94193e6) }, { fy: 2024, end: '2024-12-29', revenue: cell(88821e6, '2024-12-29', '2024-01-01') }];
  assert.equal(checkPlausibility({ years, ltm: {}, sic: '2834', financial: false }).get('fy2025.revenue'), undefined);
});
test('annual value over a 90-day window is a period mismatch and suppressed', () => {
  const years = [{ fy: 2025, end: '2025-12-28', revenue: cell(25e9, '2025-12-28', '2025-09-29') }];
  const f = checkPlausibility({ years, ltm: {}, sic: '2834', financial: false }).get('fy2025.revenue');
  assert.ok(f && f.severity === 'suppress' && /period/i.test(f.reason));
});
test('EPS x shares vs net income units mismatch is suppressed (EPS 1000x too small)', () => {
  const years = [{ fy: 2025, end: '2025-12-28', netIncome: cell(26e9), eps: { ...cell(0.0104), tag: 'EarningsPerShareDiluted' }, dilShares: cell(2.4e9) }];
  const f = checkPlausibility({ years, ltm: {}, sic: '2834', financial: false }).get('fy2025.eps');
  assert.ok(f && f.severity === 'suppress' && /unit/i.test(f.reason), JSON.stringify(f));
});
test('JNJ real data: nothing is suppressed; only genuine large swings are reviewed', () => {
  const r = checkPlausibility({ years: fin.years, ltm: fin.ltm, sic: '2834', financial: false });
  for (const [k, f] of r) assert.notEqual(f.severity, 'suppress', k + ': ' + f.reason);
});
test('flags carry the raw value and the rule that fired', () => {
  const years = [{ fy: 2025, end: '2025-12-28', revenue: cell(94193e6), rd: cell(109e6) }];
  const f = checkPlausibility({ years, ltm: {}, sic: '2834', financial: false }).get('fy2025.rd');
  assert.equal(f.value, 109e6); assert.ok(f.rule);
});
const { applyPlausibility, stageFinancials } = require('../lib/memo/stages');
const stubCtx = fin => ({ cfg: { years: 5 }, fin: async () => fin, tenK: async () => ({ ok: false, reason: 'offline test' }), src: c => ({ kind: 'sec', accn: c.accn }), formOf: () => '10-K', link: () => null });
test('stage level: a wrong-tag R&D becomes a FLAGGED number with value null and the reason', async () => {
  const f = jnjFacts(); delete f.facts['us-gaap'].ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost; // simulate the old tag choice
  const finBad = applyPlausibility(buildFin(f, jnjSub, 5));
  const r = await stageFinancials(stubCtx(finBad));
  const n = r.nums.find(x => x.key === 'fy2025.rd');
  assert.ok(n, 'fy2025.rd missing'); assert.equal(n.status, 'FLAGGED'); assert.equal(n.value, null);
  assert.ok(/partial tag/.test(n.detail), n.detail);
  assert.ok(r.gaps.some(g => /withheld/.test(g) && /fy2025.rd/.test(g)));
});
test('stage level: the real JNJ R&D shows 14,665m with DERIVED operating income', async () => {
  const r = await stageFinancials(stubCtx(applyPlausibility(buildFin(jnjFacts(), jnjSub, 5))));
  const rd = r.nums.find(x => x.key === 'fy2025.rd'), oi = r.nums.find(x => x.key === 'fy2025.operatingIncome');
  assert.equal(rd.value, 14665); assert.equal(oi.status, 'DERIVED'); assert.equal(oi.value, 25287);
  assert.ok(/pretax income \+ interest expense/.test(oi.method));
});
(async () => {
  for (const [n, fn] of queue) { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
