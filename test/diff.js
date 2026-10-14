'use strict';
// Unit tests for lib/memo/diff.js — fuzzy risk heading classification.
// Run: node test/diff.js
const assert = require('assert');
const { wordSimilarity, classifyRiskHeadings, diffSnapshots } = require('../lib/memo/diff');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  PASS', name); pass++; }
  catch (e) { console.error('  FAIL', name, '-', e.message); fail++; }
}

// ---------------------------------------------------------------------------
// wordSimilarity
// ---------------------------------------------------------------------------
console.log('\nwordSimilarity');

test('identical strings → 1.0', () => {
  assert.equal(wordSimilarity('Our ability to retain key personnel may be limited.', 'Our ability to retain key personnel may be limited.'), 1.0);
});

test('empty strings → 1.0', () => {
  assert.equal(wordSimilarity('', ''), 1.0);
});

test('one empty → 0.0', () => {
  assert.equal(wordSimilarity('Something important.', ''), 0.0);
});

test('completely different → low score', () => {
  const s = wordSimilarity('Cybersecurity breaches may expose us to liability.', 'Compliance with environmental laws requires significant expenditure.');
  assert.ok(s < 0.2, `expected < 0.2, got ${s}`);
});

test('minor rewording → high score', () => {
  const a = 'Our revenue may be adversely affected by global economic conditions.';
  const b = 'Our revenue may be adversely affected by global economic conditions and geopolitical risks.';
  const s = wordSimilarity(a, b);
  assert.ok(s >= 0.65, `expected >= 0.65, got ${s}`);
});

test('substantially similar → moderate-high score', () => {
  const a = 'Our ability to attract and retain qualified personnel is critical to our success.';
  const b = 'Our ability to attract, hire and retain qualified employees is critical to business success.';
  const s = wordSimilarity(a, b);
  assert.ok(s >= 0.45, `expected >= 0.45, got ${s}`);
});

test('stop words do not inflate score', () => {
  // Two sentences with only stop words in common should score near 0
  const a = 'We are subject to risks associated with our operations in foreign countries.';
  const b = 'We may fail to generate sufficient revenue to fund our operations.';
  const s = wordSimilarity(a, b);
  assert.ok(s < 0.35, `expected < 0.35, got ${s}`);
});

// ---------------------------------------------------------------------------
// classifyRiskHeadings
// ---------------------------------------------------------------------------
console.log('\nclassifyRiskHeadings');

const R1 = 'Our revenue may be adversely affected by global economic conditions.';
const R1b = 'Our revenue may be adversely affected by global economic conditions and geopolitical risks.';
const R2 = 'Cybersecurity breaches may expose our systems to attack.';
const R3 = 'We depend on key personnel whose loss could harm our business.';
const R4 = 'We operate in a highly competitive market which may reduce our margins.';
const R5 = 'Compliance with changing environmental regulations may increase our costs.';

test('all same → same_count = N, no modified/added/removed', () => {
  const r = classifyRiskHeadings([R1, R2, R3], [R1, R2, R3]);
  assert.equal(r.same_count, 3);
  assert.equal(r.modified.length, 0);
  assert.equal(r.added.length, 0);
  assert.equal(r.removed.length, 0);
});

test('one added → added array has it', () => {
  const r = classifyRiskHeadings([R1, R2], [R1, R2, R3]);
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0], R3);
  assert.equal(r.removed.length, 0);
});

test('one removed → removed array has it', () => {
  const r = classifyRiskHeadings([R1, R2, R3], [R1, R2]);
  assert.equal(r.removed.length, 1);
  assert.equal(r.removed[0], R3);
  assert.equal(r.added.length, 0);
});

test('minor rewording → classified as modified, not added/removed', () => {
  const r = classifyRiskHeadings([R1, R2], [R1b, R2]);
  assert.equal(r.modified.length, 1);
  assert.equal(r.modified[0].prior, R1);
  assert.equal(r.modified[0].now, R1b);
  assert.equal(r.added.length, 0);
  assert.equal(r.removed.length, 0);
});

test('modified entry has similarity field', () => {
  const r = classifyRiskHeadings([R1], [R1b]);
  assert.ok(typeof r.modified[0].similarity === 'number');
  assert.ok(r.modified[0].similarity > 0 && r.modified[0].similarity <= 1);
});

test('completely different heading → added + removed, not modified', () => {
  const r = classifyRiskHeadings([R3], [R5]);
  // R3 = personnel, R5 = environmental — very different
  assert.equal(r.modified.length, 0);
  assert.equal(r.added.length, 1);
  assert.equal(r.removed.length, 1);
});

test('empty prior → all added', () => {
  const r = classifyRiskHeadings([], [R1, R2, R3]);
  assert.equal(r.same_count, 0);
  assert.equal(r.added.length, 3);
  assert.equal(r.removed.length, 0);
  assert.equal(r.modified.length, 0);
});

test('empty current → all removed', () => {
  const r = classifyRiskHeadings([R1, R2], []);
  assert.equal(r.removed.length, 2);
  assert.equal(r.added.length, 0);
});

test('mixed: same + modified + new + removed', () => {
  // prior: R1, R2, R3   current: R1 (same), R1b (modified R1? no — R1 already matched), R4 (new), — wait
  // prior: R2, R3, R4   current: R2 (same), R1b (similar to R1, but R1 not in prior), R3 reworded, R5 new
  const R3b = 'We depend on qualified key employees whose loss could harm operations.';
  const r = classifyRiskHeadings([R2, R3, R4], [R2, R3b, R5]);
  // R2 same, R3→R3b modified, R4 removed, R5 added
  assert.equal(r.same_count, 1, `same_count: ${r.same_count}`);
  assert.equal(r.modified.length, 1, `modified: ${r.modified.length}`);
  assert.equal(r.modified[0].prior, R3);
  assert.equal(r.added.length, 1);
  assert.equal(r.added[0], R5);
  assert.equal(r.removed.length, 1);
  assert.equal(r.removed[0], R4);
});

// ---------------------------------------------------------------------------
// diffSnapshots — new fields
// ---------------------------------------------------------------------------
console.log('\ndiffSnapshots new fields');

const BASE_SNAPSHOT = {
  schema: 'analyst-tools-snapshot/1', ticker: 'TST', as_of: '2024-01-01', depth: 'standard',
  metrics: {}, assumptions: { bear: {}, base: {}, bull: {} },
  risk_headings: [R1, R2, R3],
  going_concern_found: false,
  business_text_head: 'tst inc operates a global network of retail stores selling consumer electronics.',
  accounting_policies_head: 'basis of presentation: the consolidated financial statements have been prepared in accordance with gaap.',
};

test('going_concern_change: false → true', () => {
  const cur = { ...BASE_SNAPSHOT, as_of: '2024-04-01', going_concern_found: true };
  const d = diffSnapshots(BASE_SNAPSHOT, cur);
  assert.ok(d.ok);
  assert.ok(d.going_concern_change !== null);
  assert.equal(d.going_concern_change.prior, false);
  assert.equal(d.going_concern_change.now, true);
});

test('going_concern_change: same state → null', () => {
  const cur = { ...BASE_SNAPSHOT, as_of: '2024-04-01' };
  const d = diffSnapshots(BASE_SNAPSHOT, cur);
  assert.equal(d.going_concern_change, null);
});

test('business_changed: different text', () => {
  const cur = { ...BASE_SNAPSHOT, as_of: '2024-04-01', business_text_head: 'tst inc operates a global network of online and retail stores selling consumer electronics and services.' };
  const d = diffSnapshots(BASE_SNAPSHOT, cur);
  assert.ok(d.business_changed !== null);
  assert.ok(d.business_changed.prior.length > 0);
  assert.ok(d.business_changed.now.length > 0);
});

test('business_changed: same text → null', () => {
  const cur = { ...BASE_SNAPSHOT, as_of: '2024-04-01' };
  const d = diffSnapshots(BASE_SNAPSHOT, cur);
  assert.equal(d.business_changed, null);
});

test('accounting_changed: different policies', () => {
  const cur = { ...BASE_SNAPSHOT, as_of: '2024-04-01', accounting_policies_head: 'basis of presentation: the consolidated financial statements have been prepared in accordance with ifrs.' };
  const d = diffSnapshots(BASE_SNAPSHOT, cur);
  assert.ok(d.accounting_changed !== null);
});

test('risk_headings classification in diffSnapshots', () => {
  const cur = { ...BASE_SNAPSHOT, as_of: '2024-04-01', risk_headings: [R1b, R2, R4] }; // R1→R1b modified, R3 removed, R4 added
  const d = diffSnapshots(BASE_SNAPSHOT, cur);
  assert.ok(d.ok);
  assert.ok(d.risk_headings);
  assert.equal(d.risk_headings.same_count, 1); // R2
  assert.equal(d.risk_headings.modified.length, 1); // R1→R1b
  assert.equal(d.risk_headings.added.length, 1); // R4
  assert.equal(d.risk_headings.removed.length, 1); // R3
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
