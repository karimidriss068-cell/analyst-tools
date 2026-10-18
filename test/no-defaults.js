'use strict';
// Rule: every number in the memo is in a filing, or computed from filed figures with the formula shown, or typed in by the user.
// Nothing forward-looking has a default, an estimate or an industry average behind it.
//   1. defaults: every forward-looking field is null; the source files carry no numeric default for them
//   2. a memo made with no user input has no forward-looking output (no DCF, scenario, weighted value, label, projection) and no assumption numbers
//   3. the number register: every filing-sourced figure has a source or a formula, and every MODEL number says how it was computed
//   4. what appears once the user sets assumptions is labelled as theirs
// Run: node test/no-defaults.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const M = require('../lib/memo/model');
const { withUser, FULL, BASE_ONLY } = require('./helpers/with-user');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const FX = path.join(__dirname, 'fixtures', 'memo');
const memos = fs.readdirSync(FX).filter(f => f.endsWith('.json')).sort().map(f => [f.replace('.json', ''), JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'))]);
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

console.log('\n1 defaults');
test('every forward-looking field is null by default, and defaultAssumptions takes no argument that could feed one', () => {
  const d = M.defaultAssumptions();
  for (const k of ['bear', 'base', 'bull']) for (const f of ['growth', 'wacc', 'tg', 'marginDelta', 'prob']) assert.strictEqual(d.scenarios[k][f], null, `${k}.${f}`);
  assert.strictEqual(d.callThreshold, null);
  assert.equal(M.defaultAssumptions.length, 0);
});
test('no source file assigns a numeric default to growth, WACC, terminal growth, margin change, probability or the label threshold', () => {
  // an assignment such as "wacc: 0.09", "tg = 0.025", "prob: 0.25" or "callThreshold: 0.15" would be a default
  const re = /\b(wacc|tg|growth|prob|marginDelta|callThreshold|terminal(?:Growth)?)\b\s*[:=]\s*-?(?:0?\.\d+|\d+(?:\.\d+)?)\b/g;
  const files = ['lib/memo/model.js', 'lib/memo/assemble.js', 'lib/memo/decision.js', 'lib/memo/docmodel.js', 'lib/memo/stages.js', 'lib/memo/story.js', 'lib/memo/render-xlsx.js', 'lib/memo/render-docx.js', 'lib/memo/render-pdf.js', 'lib/memo/settings.js', 'api/memo.js', 'public/app.js', 'public/memo.html', 'public/settings.html'];
  const bad = [];
  for (const f of files) for (const m of read(f).matchAll(re)) bad.push(`${f}: ${m[0]}`);
  assert.deepStrictEqual(bad, []);
});
test('the fixed ranges of the grids are lists to look across, not a case: no entry is a user input and no grid marks a cell', () => {
  assert.deepStrictEqual(M.GRID_WACC, [0.07, 0.08, 0.09, 0.10, 0.11, 0.12]);
  assert.deepStrictEqual(M.GRID_TG, [0.01, 0.015, 0.02, 0.025, 0.03]);
  const doc = read('lib/memo/docmodel.js');
  assert.ok(!/i === 2 && j === 2/.test(doc) && !/i === 2 && j === 2/.test(read('lib/memo/render-xlsx.js')), 'no centre-cell highlight');
});

console.log('\n2 a memo made with no user input has no forward-looking output');
for (const [name, m] of memos) {
  test(`${name}: no forward DCF, scenario, weighted value, label, projection or assumption number`, () => {
    assert.equal(m.model.available, false);
    if (!m.model.reason || !/Revenue|revenue|Financial|free cash flow/.test(m.model.reason)) assert.equal(m.model.needsInput, true, m.model.reason);
    for (const k of ['bear', 'base', 'bull']) for (const f of ['growth', 'wacc', 'tg', 'marginDelta', 'prob']) assert.strictEqual(m.model.assumptions.scenarios[k][f], null);
    assert.ok(!m.model.scenarios && !m.model.weighted && !m.model.sens, 'no DCF output');
    assert.equal(m.call, null); assert.equal(m.projection.available, false); assert.equal(m.cases.available, false); assert.equal(m.outcome_table.available, false);
    assert.equal(m.football.weighted == null, true);
    assert.ok(!m.football.items.some(i => i.kind === 'dcf'));
    assert.deepStrictEqual(m.numbers.filter(n => n.status === 'ASSUMPTION'), []);
    const model = m.numbers.filter(n => n.status === 'MODEL').map(n => n.key);
    assert.ok(model.every(k => /^model\.reverse_(low|high)$/.test(k)), 'only the reverse-DCF range may be a model number: ' + model.join());
    assert.equal(m.decision.cost_of_capital, null);
    assert.ok(m.decision.rows.every(r => r.roic_spread == null));
    if (m.data.val.capm) { assert.strictEqual(m.data.val.capm.ke, null); assert.ok(!('erp_placeholder' in m.data.val.capm)); }
  });
}

console.log('\n3 the number register');
for (const [name, m] of memos) {
  test(`${name}: every filing-sourced figure has a source or a formula; every model number says how it was computed`, () => {
    const dp = m.numbers.filter(n => ['VERIFIED', 'SOURCED', 'DERIVED', 'UNVERIFIED'].includes(n.status));
    const noSrc = dp.filter(n => !(n.src && (n.src.url || n.src.accn || n.src.label)) && !/Computed|formula/i.test(n.method || ''));
    assert.deepStrictEqual(noSrc.map(n => n.key), []);
    const derived = dp.filter(n => n.status === 'DERIVED');
    assert.deepStrictEqual(derived.filter(n => !/Computed|DERIVED|formula|=|\+|-|\//.test(n.method || '')).map(n => n.key), [], 'derived numbers show their formula');
    const mod = m.numbers.filter(n => n.status === 'MODEL');
    assert.deepStrictEqual(mod.filter(n => !(n.method && n.method.length > 20)).map(n => n.key), []);
    assert.ok(m.numbers.every(n => n.status !== 'ASSUMPTION' || (n.value != null && /Your input/.test(n.method))), 'assumption numbers exist only when set by the user');
  });
}
test('the register gains the history and shareholder-yield figures, each with the filing and the formula', () => {
  const m = memos.find(([n]) => n === 'jnj-deep')[1];
  const sec = m.numbers.filter(n => n.section === 'History and yield');
  assert.ok(sec.length >= 15, 'found ' + sec.length);
  for (const n of sec) { assert.ok(n.src && n.src.accn && n.src.url, n.key + ' needs a filing'); assert.match(n.method, /^Computed: /); assert.ok(n.value != null && isFinite(n.value)); assert.equal(n.status, 'DERIVED'); }
  for (const k of ['hist.cagr3', 'hist.cagr5']) assert.ok(sec.some(n => n.key === k), k);
  assert.ok(sec.some(n => /^yield\.fy\d+\.yield$/.test(n.key)));
});

console.log('\n4 once the user sets assumptions');
test('only what the user typed is registered as an assumption, and it says so; the rest stay "not set"', () => {
  const m = withUser(memos.find(([n]) => n === 'jnj-deep')[1], BASE_ONLY);
  assert.equal(m.model.available, true);
  assert.equal(m.model.scenarios.base.set, true); assert.equal(m.model.scenarios.bear.set, false); assert.equal(m.model.weighted, null);
  assert.equal(m.call, null); // no probabilities, no threshold
  assert.match(m.call_withheld.reason, /threshold/);
});
test('with all inputs the weighted value and the label exist and both come from the inputs alone', () => {
  const m = withUser(memos.find(([n]) => n === 'xom-quick')[1], FULL);
  assert.ok(m.model.weighted > 0); assert.ok(m.call && m.call.threshold === 0.15);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
