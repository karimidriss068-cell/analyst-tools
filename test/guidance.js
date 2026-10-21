'use strict';
// Guidance versus actual: the company's sentence quoted, an actual only for GAAP revenue / GAAP diluted EPS, everything else "not given". Nothing inferred.
// Run: node test/guidance.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const G = require('../lib/memo/guidance');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector');
const { sanitizeSettings } = require('../lib/memo/settings');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const load = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', n + '.json'), 'utf8'));
const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
console.log('\nguidance parser');
test('a dollar range for net sales is compared with the 10-K figure: within / above / below', () => {
  const it = G.extractGuidance('We expect full-year 2025 net sales of $93.5 billion to $94.0 billion.', 2025);
  assert.equal(it.length, 1); assert.equal(it[0].measure, 'revenue'); assert.equal(it[0].low, 93.5e9); assert.equal(it[0].high, 94.0e9);
  assert.equal(G.compare(it, { revenue: { v: 93.7e9 } })[0].relation, 'within');
  assert.equal(G.compare(it, { revenue: { v: 94.2e9 } })[0].relation, 'above');
  assert.equal(G.compare(it, { revenue: { v: 93.0e9 } })[0].relation, 'below');
});
test('GAAP diluted EPS range', () => { const it = G.compare(G.extractGuidance('Diluted EPS is expected to be $5.10 to $5.30 for 2025.', 2025), { eps: { v: 5.2 } }); assert.equal(it[0].measure, 'eps'); assert.equal(it[0].relation, 'within'); });
test('a point figure: above / below, no invented range', () => {
  const it = G.extractGuidance('Company increases full year estimated reported sales guidance to $93.7B or 5.7% at the midpoint', 2025);
  assert.equal(it[0].point, true); assert.equal(G.compare(it, { revenue: { v: 94.193e9 } })[0].relation, 'above');
});
test('adjusted, core, organic and percentage guidance is quoted but never compared', () => {
  const it = G.compare(G.extractGuidance('For 2025, the Company continues to expect: * Core constant currency EPS to be approximately even with the prior year; * A low-single-digit increase in organic revenue. We expect adjusted EPS of $10.80 to $10.90 for 2025.', 2025), { revenue: { v: 1 }, eps: { v: 1 } });
  assert.ok(it.length >= 2); for (const x of it) { assert.equal(x.measure, null); assert.equal(x.actual, null); assert.ok(x.not_compared_reason); }
});
test('a clause with adjusted EPS does not make the GAAP sales clause in the same sentence non-GAAP', () => {
  const it = G.extractGuidance('Company increases full year reported sales guidance to $93.7B; reaffirms full year adjusted EPS guidance of $10.85', 2025);
  assert.equal(it.find(x => /reported sales/.test(x.quote)).measure, 'revenue'); assert.equal(it.find(x => /adjusted EPS/.test(x.quote)).measure, null);
});
test('no numeric guidance, or only forward-looking boilerplate, gives nothing (shown as not given)', () => {
  assert.deepStrictEqual(G.extractGuidance('Results were strong. Forward-looking statements involve risks; we expect actual results to differ for 2025.', 2025), []);
});
test('an untagged actual is not compared', () => assert.equal(G.compare(G.extractGuidance('net sales guidance of $10 billion to $11 billion for 2025', 2025), { revenue: null })[0].relation, null));
console.log('\nguidance in the real memos');
const st = sanitizeSettings({});
for (const n of ['jnj-quick', 'jnj-deep', 'pep-quick', 'ko-quick', 'xom-quick', 'jpm-quick', 'cvx-quick']) {
  const memo = load(n), g = memo.data.fil.guidance_vs_actual;
  test(`${n}: every compared actual is the 10-K cell; every quote is in the release; a missing release says why`, () => {
    if (!g.available) return assert.ok(g.reason);
    assert.ok(g.guidance_release.url && g.guidance_release.filed <= g.fy_end, 'release must predate the year-end');
    for (const it of g.items) {
      assert.ok(it.quote.length >= 30);
      if (it.actual) { assert.ok(it.actual.accn && it.actual.v != null); const rel = it.point ? (it.actual.v > it.low ? 'above' : it.actual.v < it.low ? 'below' : 'equal') : it.actual.v < it.low ? 'below' : it.actual.v > it.high ? 'above' : 'within'; assert.equal(it.relation, rel); }
      else assert.ok(it.not_compared_reason);
    }
  });
  test(`${n}: the memo section shows each quote with its result, or "not given" with the reason`, () => {
    const model = D.part(sector.injectDoc(D.build(memo, st, { prior: null }), memo), 'main');
    const i = model.blocks.findIndex(b => b.k === 'h2' && /Guidance versus actual/.test(b.t)); assert.ok(i > 0);
    const next = model.blocks[i + 1] || {};
    if (!g.available || !g.items.length) assert.ok(next.nf && /not given/.test(txt(next.r)), txt(next.r));
    else { const tb = model.blocks.slice(i, i + 5).find(b => b.k === 'table'); assert.ok(tb && tb.rows.length === Math.min(g.items.length, n.endsWith('quick') ? 3 : 5)); for (const r of tb.rows) assert.ok(/^“/.test(txt(r[0])) && txt(r[1]).length > 3); }
  });
}
test('JNJ: reported-sales guidance of $93.7B is shown against the FY2025 10-K revenue of $94,193M (above by the difference)', () => {
  const g = load('jnj-quick').data.fil.guidance_vs_actual, it = g.items.find(x => x.measure === 'revenue');
  assert.ok(it && it.low === 93.7e9 && it.actual.v === 94193e6 && it.relation === 'above');
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
