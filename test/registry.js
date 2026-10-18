'use strict';
// Tag registry: one unit test per metric (fallback order, unit, period type) + registry integrity. Run: node test/registry.js
const assert = require('assert');
const R = require('../lib/registry/metrics');
let pass = 0, fail = 0;
const test = (n, fn) => { try { fn(); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const obs = (m, val, over = {}) => (m.period === 'instant'
  ? { end: '2025-12-28', val, accn: 'a-1', fy: 2025, fp: 'FY', form: '10-K', filed: '2026-02-11', ...over }
  : { start: '2024-12-30', end: '2025-12-28', val, accn: 'a-1', fy: 2025, fp: 'FY', form: '10-K', filed: '2026-02-11', ...over });
const factsWith = (m, tagVals, unit = m.unit, over = {}) => ({ facts: { [m.namespace || 'us-gaap']: Object.fromEntries(tagVals.map(([t, v]) => [t, { units: { [unit]: [obs(m, v, over)] } }])) } });

console.log('\nregistry integrity');
test('metric keys are unique', () => assert.equal(new Set(R.METRICS.map(m => m.key)).size, R.METRICS.length));
test('every metric has tags, a unit and a period type', () => { for (const m of R.METRICS) { assert.ok(m.tags.length, m.key); assert.ok(m.unit && ['instant', 'duration'].includes(m.period), m.key); assert.ok(m.dimension === 'none', m.key); } });
test('no placeholder tags remain', () => { for (const m of R.METRICS) for (const t of m.tags) assert.ok(!/_NOT_USED$/.test(t), m.key + ' ' + t); });
test('derived rules only reference registry metrics or other derived metrics', () => {
  const known = new Set([...R.METRICS.map(m => m.key), ...R.DERIVED.map(d => d.key)]);
  for (const d of R.DERIVED) for (const r of [...d.requires, ...(d.optional || []), ...((d.alternative && d.alternative.requires) || [])]) for (const part of r.split(/[|+]/)) assert.ok(known.has(part), `${d.key} -> ${part}`);
});

console.log('\nper-metric tests');
for (const m of R.METRICS) {
  const last = m.tags[m.tags.length - 1], first = m.tags[0];
  test(`${m.key}: last fallback tag is used when it is the only one present`, () => {
    const r = R.pickTag(factsWith(m, [[last, 123]]), m.key);
    assert.ok(r, 'not resolved'); assert.equal(r.tag, last); assert.equal(r.value, 123); assert.equal(r.rank, m.tags.length - 1);
  });
  test(`${m.key}: highest-priority tag wins when several are present`, () => {
    const r = R.pickTag(factsWith(m, m.tags.map((t, i) => [t, 100 + i])), m.key);
    assert.equal(r.tag, first); assert.equal(r.value, 100);
  });
  test(`${m.key}: a value in the wrong unit is ignored`, () => {
    const wrong = m.unit === 'USD' ? 'EUR' : 'USD';
    assert.equal(R.pickTag(factsWith(m, [[first, 5]], wrong), m.key), null);
  });
  if (m.period === 'duration') test(`${m.key}: a 90-day (quarterly) value is not taken as an annual figure`, () => {
    assert.equal(R.pickTag(factsWith(m, [[first, 5]], m.unit, { start: '2025-09-29' }), m.key), null);
  });
  else test(`${m.key}: an instant metric ignores duration observations`, () => {
    assert.equal(R.pickTag(factsWith(m, [[first, 5]], m.unit, { start: '2024-12-30' }), m.key), null);
  });
}
console.log(`  ${R.METRICS.length} metrics`);
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
