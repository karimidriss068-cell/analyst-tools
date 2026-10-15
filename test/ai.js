'use strict';
// Phase 5: optional AI commentary. OFF by default; works fully without a key; every sentence is validated against computed values.
// No network and no API credits are used: providers are mocks and global fetch is replaced by a function that fails the test if called.
// Run: node test/ai.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const guard = require('../lib/ai/guard');
const V = require('../lib/ai/validate');
const AI = require('../lib/ai/narrative');
const { sanitizeSettings } = require('../lib/memo/settings');
const D = require('../lib/memo/docmodel');
const TC = require('../lib/memo/tagcheck');

let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); console.log('  PASS', name); pass++; } catch (e) { console.error('  FAIL', name, '-', e.message); fail++; } };
const memo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', 'jnj-deep.json'), 'utf8'));
let fetchCalls = 0;
global.fetch = async () => { fetchCalls++; throw new Error('network must not be used in tests'); };
const tmp = () => path.join(os.tmpdir(), 'ai-ledger-test-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.json');
const env = (o = {}) => ({ AI_NARRATIVE: 'on', AI_PROVIDER: 'mock', AI_LEDGER_PATH: tmp(), AI_RATE_PER_MIN: '100', ...o });
const fakeProvider = (sentences, usage = { input_tokens: 500, output_tokens: 80 }, spy = {}) => ({ id: 'fake', async complete(a) { spy.args = a; return { text: JSON.stringify({ sentences }), usage }; } });

(async () => {
  console.log('\npolicy: off by default, key and kill switch');
  await test('default is OFF: no flag, no key', () => assert.equal(guard.status({}).state, 'off'));
  await test('a key alone does not switch AI on', () => assert.equal(guard.status({ ANTHROPIC_API_KEY: 'sk-test' }).state, 'off'));
  await test('on without a key reports no_key', () => assert.equal(guard.status({ AI_NARRATIVE: 'on' }).state, 'no_key'));
  await test('on with a key is ready', () => assert.equal(guard.status({ AI_NARRATIVE: 'on', ANTHROPIC_API_KEY: 'sk-test' }).state, 'ready'));
  await test('kill switch beats everything, and takes effect on the next call without restart', async () => {
    const e = env();
    assert.equal(guard.status(e).state, 'ready');
    e.AI_KILL_SWITCH = '1';
    assert.equal(guard.status(e).state, 'killed');
    const r = await AI.generate(memo, { env: e, provider: fakeProvider([{ text: 'x' }]) });
    assert.equal(r.state, 'killed'); assert.equal(r.sentences.length, 0);
    delete e.AI_KILL_SWITCH;
    assert.equal(guard.status(e).state, 'ready');
  });
  await test('without a key or flag the tool works fully: no AI call, no network, memo builds and passes the tag gate', async () => {
    const r = await AI.generate(memo, { env: {} });
    assert.equal(r.state, 'off'); assert.deepStrictEqual(r.sentences, []); assert.equal(fetchCalls, 0);
    const m = { ...memo, ai: r };
    const model = D.build(m, sanitizeSettings({}), {});
    assert.equal(TC.check(model.blocks).violations.length, 0);
    assert.equal(model.sections.length, 13);
  });

  console.log('\nvalidator: only computed numbers survive');
  const allowed = V.allowedFrom(memo.numbers);
  const rev = memo.numbers.find(n => n.key === 'fy2025.revenue');
  await test('a sentence restating a computed figure is accepted and tagged [O]', () => {
    const r = V.validateSentence(`Revenue was ${rev.display} in the latest fiscal year.`, allowed);
    assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.tag, 'O');
  });
  await test('an INVENTED number is rejected', () => {
    const r = V.validateSentence('Revenue grew 17.3% last year.', allowed);
    assert.equal(r.ok, false); assert.match(r.reason, /17\.3%.*does not match/);
  });
  await test('a slightly altered real number is rejected (display 12.46% vs written 12.9%)', () => {
    const n = memo.numbers.find(x => /%$/.test(x.display || '') && x.unit === '%' && Math.abs(x.value) > 0.05);
    const real = n.value * 100, wrong = (real + 1.4).toFixed(1) + '%', only = V.allowedFrom([n]);
    assert.equal(V.validateSentence(`The ${n.label} is ${wrong}.`, only).ok, false);
    assert.ok(V.validateSentence(`The ${n.label} is ${n.display}.`, only).ok);
  });
  await test('rating / advice wording, spelled-out numbers, URLs and tags are rejected', () => {
    for (const s of ['The shares are undervalued.', 'Investors should buy now.', 'Sales are about ninety billion.', 'See https://example.com for details.', 'Revenue was strong [F].'])
      assert.equal(V.validateSentence(s, allowed).ok, false, s);
  });
  await test('a model output or assumption is tagged [E]; a sentence is never tagged [F]', () => {
    const m = memo.numbers.find(n => n.status === 'ASSUMPTION' && /\d/.test(n.display || ''));
    const r = V.validateSentence(`The model assumes ${m.display} for ${m.label}.`, allowed);
    assert.ok(r.ok, JSON.stringify(r)); assert.equal(r.tag, 'E');
    for (const s of ['Revenue is large.', `Revenue was ${rev.display}.`]) { const x = V.validateSentence(s, allowed); assert.ok(x.tag === 'O' || x.tag === 'E'); assert.notEqual(x.tag, 'F'); }
  });
  await test('years and fiscal-year labels are not treated as data numbers', () => {
    assert.ok(V.validateSentence('Fiscal 2025 and FY2024 are compared.', allowed).ok);
  });

  console.log('\nend to end through the provider interface (mock; no credits)');
  await test('accepted sentences are tagged, invented / advice sentences are dropped and listed with a reason', async () => {
    const e = env();
    const r = await AI.generate(memo, { env: e });
    assert.equal(r.state, 'done'); assert.equal(r.provider, 'mock');
    assert.ok(r.sentences.length >= 2);
    for (const s of r.sentences) assert.ok(s.tag === 'O' || s.tag === 'E');
    assert.ok(r.rejected.some(x => /99\.9%/.test(x.text) && /does not match/.test(x.reason)), 'invented 99.9% must be rejected');
    assert.ok(r.rejected.some(x => /rating or advice/.test(x.reason)));
    assert.equal(fetchCalls, 0);
  });
  await test('the memo shows AI sentences as [O]/[E] with the gate still green, and never [F]', async () => {
    const r = await AI.generate(memo, { env: env() });
    const model = D.build({ ...memo, ai: r }, sanitizeSettings({}), {});
    assert.equal(TC.check(model.blocks).violations.length, 0);
    const ul = model.blocks.find(b => b.k === 'ul' && b.tags && b.items.some(it => r.sentences.some(s => JSON.stringify(it).includes(s.text.slice(0, 20)))));
    assert.ok(ul, 'AI block present');
    assert.ok(ul.tags.every(t => t === 'O' || t === 'E'));
    const txt = JSON.stringify(ul.items);
    assert.ok(/\[(O|E)\]/.test(txt) && !/\[F\]/.test(txt));
  });
  await test('a provider that invents a number gets that sentence removed even if it cites a figure id', async () => {
    const f1 = AI.figuresOf(memo)[0];
    const p = fakeProvider([{ text: `${f1.label} is ${f1.display}.`, uses: ['F1'] }, { text: 'Free cash flow margin reached 61.7%.', uses: ['F1'] }]);
    const r = await AI.generate(memo, { env: env(), provider: p });
    assert.equal(r.sentences.length, 1); assert.equal(r.rejected.length, 1);
    assert.match(r.rejected[0].reason, /61\.7%/);
  });
  await test('a real number attached to a figure the sentence does not cite is rejected; uncited numbers are rejected', async () => {
    const figs = AI.figuresOf(memo);
    const a = figs[0], b = figs.find(f => f.display !== a.display && /\d/.test(f.display));
    const p = fakeProvider([{ text: `${a.label} is ${b.display}.`, uses: [a.id] }, { text: `${b.label} is ${b.display}.`, uses: [] }, { text: `${b.label} is ${b.display}.`, uses: [b.id] }]);
    const r = await AI.generate(memo, { env: env(), provider: p });
    assert.equal(r.sentences.length, 1); assert.equal(r.rejected.length, 2);
  });
  await test('invalid JSON from the provider shows nothing and says so', async () => {
    const p = { id: 'bad', async complete() { return { text: 'not json', usage: null }; } };
    const r = await AI.generate(memo, { env: env(), provider: p });
    assert.equal(r.state, 'error'); assert.equal(r.sentences.length, 0);
  });
  await test('a failing provider charges the reserved worst case and reports the error', async () => {
    const e = env();
    const p = { id: 'boom', async complete() { throw new Error('upstream 500'); } };
    const r = await AI.generate(memo, { env: e, provider: p });
    assert.equal(r.state, 'error'); assert.match(r.reason, /upstream 500/);
    assert.ok(guard.readLedger(guard.config(e).ledgerPath).usd > 0);
  });

  console.log('\ncaps');
  await test('per-request output cap is passed to the provider and clamped to 2000', async () => {
    const spy = {};
    await AI.generate(memo, { env: env({ AI_MAX_OUTPUT_TOKENS: '123' }), provider: fakeProvider([{ text: 'Revenue is large.' }], undefined, spy) });
    assert.equal(spy.args.maxTokens, 123);
    assert.equal(guard.config({ AI_MAX_OUTPUT_TOKENS: '999999' }).maxOutputTokens, 2000);
  });
  await test('the prompt is trimmed to the input cap, or the call is blocked when it cannot fit', async () => {
    const spy = {};
    const r = await AI.generate(memo, { env: env({ AI_MAX_INPUT_TOKENS: '500' }), provider: fakeProvider([{ text: 'Revenue is large.' }], undefined, spy) });
    if (r.state === 'blocked') assert.equal(r.code, 'input_cap');
    else assert.ok(guard.estTokens(spy.args.prompt) <= 500, 'prompt over cap: ' + guard.estTokens(spy.args.prompt));
  });
  await test('daily spend cap blocks the call before it is made', async () => {
    const e = env({ AI_DAILY_USD_CAP: '0.01' });
    fs.writeFileSync(guard.config(e).ledgerPath, JSON.stringify({ date: new Date().toISOString().slice(0, 10), usd: 0.0099, calls: 3 }));
    let called = false;
    const r = await AI.generate(memo, { env: e, provider: { id: 'spy', async complete() { called = true; return { text: '{"sentences":[]}', usage: null }; } } });
    assert.equal(r.state, 'blocked'); assert.equal(r.code, 'daily_cap'); assert.equal(called, false);
  });
  await test('rate limit blocks the second call within a minute', async () => {
    guard.resetRate();
    const e = env({ AI_RATE_PER_MIN: '1' });
    const p = fakeProvider([{ text: 'Revenue is large.' }]);
    const a = await AI.generate(memo, { env: e, provider: p });
    const b = await AI.generate(memo, { env: e, provider: p });
    assert.equal(a.state, 'done'); assert.equal(b.state, 'blocked'); assert.equal(b.code, 'rate_limit');
    guard.resetRate();
  });
  await test('spend is recorded after a call and accumulates', async () => {
    guard.resetRate();
    const e = env();
    const a = await AI.generate(memo, { env: e, provider: fakeProvider([{ text: 'Revenue is large.' }], { input_tokens: 1000, output_tokens: 200 }) });
    assert.ok(a.usage.cost_usd > 0);
    const led = guard.readLedger(guard.config(e).ledgerPath);
    assert.equal(led.calls, 1); assert.ok(Math.abs(led.usd - a.usage.cost_usd) < 1e-9);
  });
  await test('no secret in the repository: the key is only read from the environment', () => {
    const src = ['guard.js', 'providers.js', 'narrative.js', 'validate.js'].map(f => fs.readFileSync(path.join(__dirname, '..', 'lib', 'ai', f), 'utf8')).join('\n');
    assert.ok(!/sk-ant-[A-Za-z0-9]/.test(src));
    assert.ok(/process\.env|env\.ANTHROPIC_API_KEY/.test(src));
  });
  await test('unknown provider is a clear error, not a crash', async () => {
    const r = await AI.generate(memo, { env: env({ AI_PROVIDER: 'nope' }) });
    assert.equal(r.state, 'error'); assert.match(r.reason, /Unknown AI provider/);
  });
  await test('network was never used', () => assert.equal(fetchCalls, 0));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
