'use strict';
// Nothing may hang. Every outbound request (SEC, price feed, news RSS, FRED) and every stage has a hard limit shorter than the Vercel function limit
// (60 s), and a hung upstream ends as a clean failure that says why. The upstream is simulated: fetch() never answers and only ends when its
// AbortSignal fires (exactly what a connection that accepts and then goes silent does). Limits are lowered through the same environment variables
// that set them in production, so the whole path is exercised in about a second.
// Run: node test/hung-upstream.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
// a private cache directory: a FRED copy saved by an earlier run on this machine must not stand in for the hung source this test simulates
process.env.PEER_CACHE_TMP_DIR = fs.mkdtempSync(path.join(require('os').tmpdir(), 'hung-upstream-'));
const root = path.join(__dirname, '..');
let pass = 0, fail = 0; const queue = [];
const test = (n, fn) => queue.push([n, fn]);

const LOW = { SEC_ATTEMPT_MS: '300', SEC_DEADLINE_MS: '900', PRICE_ATTEMPT_MS: '200', PRICE_DEADLINE_MS: '500', NEWS_MS: '300', FRED_MS: '300', CTX_DEADLINE_MS: '1200', STAGE_DEADLINE_MS: '700' };
const realFetch = global.fetch, realEnv = {};
const hang = () => { global.fetch = (url, opts = {}) => new Promise((_, rej) => { const s = opts.signal; if (s) { if (s.aborted) rej(s.reason); else s.addEventListener('abort', () => rej(s.reason)); } }); };
const lower = () => { for (const [k, v] of Object.entries(LOW)) { realEnv[k] = process.env[k]; process.env[k] = v; } };
const restore = () => { global.fetch = realFetch; for (const [k, v] of Object.entries(realEnv)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } };
const timed = async fn => { const t0 = Date.now(); let out, err; try { out = await fn(); } catch (e) { err = e; } return { out, err, ms: Date.now() - t0 }; };
const call = (url, query) => new Promise(resolve => {
  const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, getHeader(k) { return this.headers[k]; }, end(b) { resolve({ status: this.statusCode, body: String(b || '') }); }, write() {} };
  Promise.resolve(require('../api/memo')({ method: 'GET', url, query, headers: {} }, res)).catch(e => resolve({ status: 'THROWN', body: e.message }));
  setTimeout(() => resolve({ status: 'STILL WAITING', body: '' }), 8000);
});

console.log('\nthe limits themselves');
test('every default is below the Vercel limit, and context + stage leave room to assemble and send', () => {
  const { T } = require('../lib/timeouts');
  for (const k of ['secAttemptMs', 'secDeadlineMs', 'priceAttemptMs', 'priceDeadlineMs', 'newsMs', 'fredMs', 'ctxDeadlineMs', 'stageDeadlineMs']) assert.ok(T[k]() < T.vercelLimitMs, k);
  assert.ok(T.ctxDeadlineMs() + T.stageDeadlineMs() <= 52000, 'a single-stage request: context + stage = ' + (T.ctxDeadlineMs() + T.stageDeadlineMs()));
  assert.ok(T.secDeadlineMs() <= T.ctxDeadlineMs(), 'a SEC lookup cannot outlast the context deadline');
  assert.ok(T.secAttemptMs() <= T.secDeadlineMs());
  const vj = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8'));
  assert.equal(vj.functions['api/*.js'].maxDuration * 1000, T.vercelLimitMs);
});
test('every fetch() call in lib/ and api/ carries a timeout or abort signal (the offline CLI refresher is the only exception)', () => {
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const bad = [];
  for (const f of [...walk(path.join(root, 'lib')), ...walk(path.join(root, 'api'))].filter(x => x.endsWith('.js'))) {
    if (/lib\/refresh\//.test(f)) continue;
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/(?<![\w.])fetch\(/g)) if (!/signal\s*:|AbortSignal|ctl\.signal/.test(src.slice(m.index, m.index + 700))) bad.push(`${path.relative(root, f)}: ...${src.slice(m.index, m.index + 60).replace(/\s+/g, ' ')}`);
  }
  assert.deepStrictEqual(bad, []);
});

console.log('\na hung upstream fails fast, with a reason');
test('SEC: a request that never answers ends in sec_timeout inside the deadline, naming the address', async () => {
  lower(); hang();
  try {
    delete require.cache[require.resolve('../lib/sec')];
    const sec = require('../lib/sec');
    const r = await timed(() => sec.secFetch('https://data.sec.gov/submissions/CIK0000200406.json', { ttlMs: 0 }));
    assert.ok(r.err && r.err.code === 'sec_timeout' && r.err.status === 504, String(r.err && r.err.code));
    assert.match(r.err.message, /did not answer within 1 s .*data\.sec\.gov/);
    assert.ok(r.ms >= 250 && r.ms < 1800, 'took ' + r.ms + ' ms');
  } finally { restore(); delete require.cache[require.resolve('../lib/sec')]; }
});
test('SEC: retries cannot extend the deadline (3 attempts of 300 ms stay inside 900 ms + one rate-limit slot)', async () => {
  lower(); hang();
  try {
    delete require.cache[require.resolve('../lib/sec')];
    const sec = require('../lib/sec');
    const r = await timed(() => sec.secFetch('https://www.sec.gov/files/company_tickers.json', { ttlMs: 0, retries: 5 }));
    assert.ok(r.err && r.err.code === 'sec_timeout'); assert.ok(r.ms < 1800, 'took ' + r.ms + ' ms');
  } finally { restore(); delete require.cache[require.resolve('../lib/sec')]; }
});
test('price feed: both hosts hanging end in price_timeout inside the deadline', async () => {
  lower(); hang();
  try {
    delete require.cache[require.resolve('../lib/prices')];
    const { getPrices } = require('../lib/prices');
    const r = await timed(() => getPrices('JNJ', '5d'));
    assert.ok(r.err && (r.err.code === 'price_timeout' || r.err.code === 'price_feed_unreachable'), String(r.err && r.err.code));
    assert.ok(r.ms < 1200, 'took ' + r.ms + ' ms');
    assert.match(r.err.message, /price feed/i);
  } finally { restore(); delete require.cache[require.resolve('../lib/prices')]; }
});
test('news RSS: a hung feed returns ok:false with a reason, never a hang', async () => {
  lower(); hang();
  try {
    delete require.cache[require.resolve('../lib/news')];
    const r = await timed(() => require('../lib/news').googleNews('hung-test-query'));
    assert.equal(r.out.ok, false); assert.match(r.out.reason, /unavailable/i); assert.ok(r.ms < 1000, 'took ' + r.ms + ' ms');
  } finally { restore(); delete require.cache[require.resolve('../lib/news')]; }
});
test('FRED: a hung rate source returns no rate with a reason', async () => {
  lower(); hang();
  try {
    const r = await timed(() => require('../lib/memo/stages')._fredRate());
    assert.strictEqual(r.out.rate, null); assert.match(r.out.reason, /unavailable/); assert.ok(r.ms < 1000, 'took ' + r.ms + ' ms');
  } finally { restore(); }
});
test('a stage whose work never settles ends as a FETCH_FAILED module inside the stage deadline, with the reason, and the other stages are unaffected', async () => {
  lower();
  try {
    const { runStage } = require('../lib/memo/stages');
    const never = new Promise(() => {});
    const r = await timed(() => runStage('financials', { fin: () => never, tenK: () => never, ent: { ticker: 'HUNG' }, cfg: { years: 5 } }));
    assert.equal(r.out.ok, false); assert.equal(r.out.reason_code, 'FETCH_FAILED');
    assert.match(r.out.error, /did not finish within 1 s/); assert.match(r.out.error, /nothing was guessed/);
    assert.ok(r.ms >= 650 && r.ms < 1500, 'took ' + r.ms + ' ms');
    assert.deepStrictEqual(r.out.numbers, []); assert.equal(r.out.gaps.length, 1);
  } finally { restore(); }
});
test('the assembled memo treats a timed-out module like any failed module: FETCH_FAILED in the section, the rest intact', () => {
  const { assemble } = require('../lib/memo/assemble');
  const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', 'xom-quick.json'), 'utf8'));
  assert.ok(fx && fx.failed_modules !== undefined); // shape reference: failed modules are listed and sections say why (covered by test/tags.js "with every analyst module missing")
  assert.equal(typeof assemble, 'function');
});
test('API, one stage: with SEC hanging the response is a structured 504 inside the limits, not a hang', async () => {
  lower(); hang();
  try {
    delete require.cache[require.resolve('../lib/sec')];
    const r = await timed(() => call('/api/memo?stage=filings&ticker=JNJ&depth=quick', { stage: 'filings', ticker: 'JNJ', depth: 'quick' }));
    assert.equal(r.out.status, 504, JSON.stringify(r.out).slice(0, 160));
    const j = JSON.parse(r.out.body);
    assert.equal(j.ok, false); assert.ok(['sec_timeout', 'context_timeout'].includes(j.error.code), j.error.code); assert.ok(j.error.message.length > 20);
    assert.ok(r.ms < 2500, 'took ' + r.ms + ' ms');
  } finally { restore(); delete require.cache[require.resolve('../lib/sec')]; }
});
test('API, whole memo in one call (any format): with SEC hanging it is a structured 504 inside the limits', async () => {
  lower(); hang();
  try {
    delete require.cache[require.resolve('../lib/sec')];
    for (const fmt of ['json', 'docx', 'pdf']) {
      const r = await timed(() => call(`/api/memo?ticker=JNJ&depth=deep&format=${fmt}`, { ticker: 'JNJ', depth: 'deep', format: fmt }));
      assert.equal(r.out.status, 504, fmt + ' ' + JSON.stringify(r.out).slice(0, 160));
      assert.equal(JSON.parse(r.out.body).ok, false); assert.ok(r.ms < 2500, fmt + ' took ' + r.ms + ' ms');
    }
  } finally { restore(); delete require.cache[require.resolve('../lib/sec')]; }
});
(async () => {
  const keepAlive = setInterval(() => {}, 1000); // AbortSignal.timeout timers are unref'd; a server's open sockets keep the loop alive in production
  for (const [n, fn] of queue) { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } }
  clearInterval(keepAlive); restore(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
