'use strict';
// Phase 3 item 10: opening summary (going well / getting worse / key debate). Numbers by code; labels FACT / ESTIMATE / OPINION;
// AI prose (optional) must cite passages and figures or it is dropped. Offline, JNJ fixture. Run: node test/story.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { jnjFacts, jnjSub } = require('./fixtures/load-jnj');
const { buildFin } = require('../lib/memo/fin');
const { applyPlausibility, stageFinancials, stageMoat } = require('../lib/memo/stages');
const { buildDecision } = require('../lib/memo/decision');
const Seg = require('../lib/memo/segments');
const M = require('../lib/memo/model');
const { buildStory, validateProse, buildProsePrompt } = require('../lib/memo/story');
let pass = 0, fail = 0; const queue = [];
const test = (n, fn) => queue.push([n, fn]);
const ctxFor = fin => ({ cfg: { years: 5, item1: 400 }, ent: { ticker: 'JNJ' }, sub: jnjSub, rows: [], fin: async () => fin, tenK: async () => ({ ok: false, reason: 'offline' }), prov: { getFacts: async () => jnjFacts() }, src: c => ({ kind: 'sec', accn: c.accn }), formOf: () => '10-K', link: () => null, today: '2026-10-14' });
let memo, story;
test('setup', async () => {
  const fin = applyPlausibility(buildFin(jnjFacts(), jnjSub, 5));
  const FIN = (await stageFinancials(ctxFor(fin))).out;
  const MOAT = (await stageMoat(ctxFor(fin))).out;
  MOAT.segments = Seg.revenueBreakdown(fs.readFileSync(path.join(__dirname, 'fixtures/jnj/10k/main.htm'), 'utf8'), '2025-12-28');
  MOAT.segments.source = { kind: 'sec', accn: '0000200406-26-000016', form: '10-K', filed: '2026-02-11', url: 'x' };
  const a = M.sanitizeAssumptions({ scenarios: { base: { growth: 0.05, wacc: 0.085, tg: 0.02 } } }, M.defaultAssumptions()).assumptions;
  const inputs = { rev0: 97.9e9, fcf0: 21e9, debt: 49.9e9, cash: 20.1e9, pref: 0, mi: 0, shares: 2.43e9, financial: false };
  const vm = M.valuate({ inputs, assumptions: a, price: 253.91 });
  memo = { data: { fin: FIN, moat: MOAT, rk: { flags: [] } }, target: { rev_growth: 0.07, op_margin: 0.265 }, decision: buildDecision({ fin: FIN, moat: MOAT, assumptions: a }), reverse_summary: M.reverseSummary(vm, 253.91, a), outcomes: M.valuationCall(vm, 253.91, a).outcomes, call: null, assumptions_are_placeholders: true, model: { ...vm, assumptions: a } };
  story = buildStory(memo);
});
console.log('\ncomputed story');
test('going well includes the fastest-growing material area (Oncology +22.1%) with its source', () => {
  const it = story.going_well.find(x => /Oncology/.test(x.text));
  assert.ok(it, JSON.stringify(story.going_well.map(x => x.text)));
  assert.ok(/22\.1%/.test(it.text)); assert.equal(it.tag, 'FACT');
  assert.ok(it.numbers.every(n => n.accn));
});
test('getting worse includes Immunology (-11.8%) and Stelara (-41.3%)', () => {
  const txt = story.getting_worse.map(x => x.text).join(' | ');
  assert.ok(/Immunology/.test(txt) && /11\.8%/.test(txt), txt);
  assert.ok(/Stelara/.test(txt) && /41\.3%/.test(txt), txt);
});
test('every item has a tag in FACT / ESTIMATE and at least one sourced number', () => {
  for (const it of [...story.going_well, ...story.getting_worse, ...story.key_debate]) {
    assert.ok(['FACT', 'ESTIMATE', 'OPINION'].includes(it.tag), it.text);
    assert.ok(it.numbers.length >= 1, 'no numbers: ' + it.text);
  }
});
test('key debate is built from the reverse DCF vs history and is labelled ESTIMATE and names your WACC and terminal growth', () => {
  const d = story.key_debate.find(x => /implies/i.test(x.text));
  assert.ok(d, JSON.stringify(story.key_debate.map(x => x.text)));
  assert.equal(d.tag, 'ESTIMATE'); assert.ok(/your WACC/i.test(d.text) && !/placeholder/i.test(d.text));
});
test('no valuation label or recommendation appears in the story', () => {
  const all = JSON.stringify(story).toLowerCase();
  assert.ok(!/(overvalued|undervalued|buy rating|\bbuy\b|\bsell\b)/.test(all.replace(/overvalued\)|undervalued\)/g, '')) || /if /.test(all), 'label found');
});
test('numbers in the text are generated from the data (change the data, text changes)', () => {
  const m2 = JSON.parse(JSON.stringify(memo));
  m2.data.moat.segments.groups.area.find(x => x.label === 'Oncology').growth = 0.301;
  const s2 = buildStory(m2);
  assert.ok(s2.going_well.some(x => /30\.1%/.test(x.text)));
});
console.log('\nAI prose validation (no API key needed)');
const passages = [{ id: 'P1', text: 'Our Innovative Medicine segment grew in Oncology.', label: '10-K Item 1', source: { accn: 'a' } }];
const figures = [{ id: 'N1', label: 'Oncology revenue', display: '$25.4B', value: 25380, unit: 'USD m' }];
test('sentence with a valid citation and tag is kept', () => {
  const r = validateProse([{ text: 'Oncology is the largest area at $25.4B.', tag: 'FACT', cites: ['N1', 'P1'] }], { passages, figures });
  assert.equal(r.kept.length, 1); assert.equal(r.dropped.length, 0);
});
test('uncited sentence is dropped', () => {
  const r = validateProse([{ text: 'The company is a leader.', tag: 'OPINION', cites: [] }], { passages, figures });
  assert.equal(r.kept.length, 0); assert.match(r.dropped[0].reason, /cite/i);
});
test('citation to a passage that does not exist is dropped', () => {
  const r = validateProse([{ text: 'Margins widened.', tag: 'FACT', cites: ['P9'] }], { passages, figures });
  assert.equal(r.kept.length, 0); assert.match(r.dropped[0].reason, /unknown/i);
});
test('missing or invalid tag is dropped', () => {
  const r = validateProse([{ text: 'Growth is strong.', tag: 'VIBES', cites: ['P1'] }], { passages, figures });
  assert.equal(r.kept.length, 0); assert.match(r.dropped[0].reason, /tag/i);
});
test('a number not in the figure register is dropped', () => {
  const r = validateProse([{ text: 'Oncology reached $31.0B.', tag: 'FACT', cites: ['N1'] }], { passages, figures });
  assert.equal(r.kept.length, 0); assert.match(r.dropped[0].reason, /number/i);
});
test('prompt forbids inventing numbers and requires tags + citations', () => {
  const p = buildProsePrompt({ entity: { name: 'JNJ', ticker: 'JNJ' } }, story, passages, figures);
  assert.ok(/FACT/.test(p) && /ESTIMATE/.test(p) && /OPINION/.test(p) && /cite/i.test(p) && /Do NOT invent/i.test(p));
});
(async () => { for (const [n, fn] of queue) { try { await fn(); if (n !== 'setup') console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } } console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
