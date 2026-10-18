'use strict';
// Phase 1: SEC-polite fetcher + snapshots + what's-new. Fully offline (injected fetch). Run: node test/refresh.js
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path');
const { createFetcher, SecHttpError } = require('../lib/refresh/fetcher');
const { takeSnapshot, whatsNew, exhibitsFromIndex, parseWatchlist } = require('../lib/refresh/snapshot');
const fx = path.join(__dirname, 'fixtures/jnj');
const queue = []; const test = (n, fn) => queue.push([n, fn]);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'refresh-'));
const UA = 'AnalystToolsTest/1.0 (contact test@example.com)';
const resp = (status, body = '', headers = {}) => ({ status, ok: status >= 200 && status < 300, headers: { get: k => headers[String(k).toLowerCase()] || null }, arrayBuffer: async () => Buffer.from(body) });
function scripted(list, log = []) { let i = 0; return { impl: async (url, o) => { log.push({ url, headers: o.headers }); const r = list[Math.min(i++, list.length - 1)]; if (r instanceof Error) throw r; return r; }, log }; }
const noSleep = () => { const waits = []; return { sleep: async ms => { waits.push(ms); }, waits }; };

console.log('\nfetcher');
test('refuses to run without a User-Agent that has a contact email', () => {
  assert.throws(() => createFetcher({ userAgent: '' }), /User-Agent/);
  assert.throws(() => createFetcher({ userAgent: 'MyApp' }), /contact/);
});
test('sends the declared User-Agent on every request', async () => {
  const s = scripted([resp(200, '{}')]); const f = createFetcher({ userAgent: UA, fetchImpl: s.impl, sleep: noSleep().sleep });
  await f.get('https://data.sec.gov/x'); assert.equal(s.log[0].headers['User-Agent'], UA);
});
test('429 then 200: retries with exponential backoff and honours Retry-After', async () => {
  const s = scripted([resp(429, '', { 'retry-after': '7' }), resp(503), resp(200, 'ok')]); const n = noSleep();
  const f = createFetcher({ userAgent: UA, fetchImpl: s.impl, sleep: n.sleep, random: () => 0.5, minIntervalMs: 0 });
  const r = await f.get('https://data.sec.gov/y');
  assert.equal(r.body.toString(), 'ok'); assert.equal(f.stats.retries, 2);
  assert.equal(n.waits[0], 7000); // Retry-After wins
  assert.equal(n.waits[1], 2000); // 1000 * 2^1 * (0.75 + 0.5*0.5)
});
test('network error is retried; gives up after the retry budget with a clear error', async () => {
  const s = scripted([new Error('ECONNRESET')]); const f = createFetcher({ userAgent: UA, fetchImpl: s.impl, sleep: noSleep().sleep, retries: 2, minIntervalMs: 0 });
  await assert.rejects(f.get('https://data.sec.gov/z'), e => e instanceof SecHttpError && /network error/.test(e.message));
  assert.equal(s.log.length, 3);
});
test('404 is not retried', async () => {
  const s = scripted([resp(404)]); const f = createFetcher({ userAgent: UA, fetchImpl: s.impl, sleep: noSleep().sleep });
  await assert.rejects(f.get('https://data.sec.gov/none'), e => e.status === 404); assert.equal(s.log.length, 1);
});
test('403 explains the fair-access / User-Agent cause', async () => {
  const s = scripted([resp(403)]); const f = createFetcher({ userAgent: UA, fetchImpl: s.impl, sleep: noSleep().sleep, retries: 1, minIntervalMs: 0 });
  await assert.rejects(f.get('https://www.sec.gov/a'), e => /fair-access|User-Agent/.test(e.message));
});
test('rate limit: requests start at least minIntervalMs apart', async () => {
  let t = 1000; const starts = []; const n = [];
  const f = createFetcher({ userAgent: UA, minIntervalMs: 150, now: () => t, sleep: async ms => { n.push(ms); t += ms; }, fetchImpl: async () => { starts.push(t); return resp(200, 'x'); } });
  await f.get('https://data.sec.gov/1'); await f.get('https://data.sec.gov/2'); await f.get('https://data.sec.gov/3');
  assert.ok(starts[1] - starts[0] >= 150 && starts[2] - starts[1] >= 150, JSON.stringify(starts));
});
test('conditional GET: second request sends If-None-Match and a 304 is served from the disk cache', async () => {
  const dir = tmp(); const s = scripted([resp(200, 'BODY', { etag: '"abc"', 'last-modified': 'Wed, 01 Oct 2026 00:00:00 GMT' }), resp(304)]);
  const f = createFetcher({ userAgent: UA, cacheDir: dir, fetchImpl: s.impl, sleep: noSleep().sleep, minIntervalMs: 0 });
  const a = await f.get('https://data.sec.gov/c'); assert.equal(a.fromCache, false);
  const b = await f.get('https://data.sec.gov/c');
  assert.equal(b.fromCache, true); assert.equal(b.body.toString(), 'BODY');
  assert.equal(s.log[1].headers['If-None-Match'], '"abc"'); assert.ok(s.log[1].headers['If-Modified-Since']);
  assert.equal(f.stats.cache_hits_304, 1);
});

console.log('\nsnapshots');
const read = n => fs.readFileSync(path.join(fx, n));
function fakeSec(extra = {}) {
  const sub = JSON.parse(read('submissions.json').toString());
  const idx = read('8k/index.htm').toString();
  const routes = {
    'https://www.sec.gov/files/company_tickers.json': JSON.stringify({ 0: { cik_str: 200406, ticker: 'JNJ', title: 'JOHNSON & JOHNSON' } }),
    'https://data.sec.gov/submissions/CIK0000200406.json': extra.submissions || JSON.stringify(sub),
    'https://data.sec.gov/api/xbrl/companyfacts/CIK0000200406.json': extra.facts || '{"facts":{}}',
    [`https://www.sec.gov/Archives/edgar/data/200406/000020040626000189/0000200406-26-000189-index.htm`]: idx,
    'https://www.sec.gov/Archives/edgar/data/200406/000020040626000189/a2026q3exhibit991.htm': '<html>release</html>',
    'https://www.sec.gov/Archives/edgar/data/200406/000020040626000189/a2026q3exhibit992.htm': '<html>slides</html>',
  };
  return async url => (url in routes ? resp(200, routes[url]) : (/\.htm$/.test(url) ? resp(200, '<html>doc</html>') : resp(404)));
}
test('exhibit discovery finds EX-99.1 and EX-99.2 from the real 8-K index page', () => {
  const ex = exhibitsFromIndex(read('8k/index.htm').toString());
  assert.deepEqual(ex.map(x => x.type), ['EX-99.1', 'EX-99.2']);
});
test('inline-XBRL exhibits (href via /ix?doc=) are found, EX-13 selectable (IBM annual report exhibit)', () => {
  const html = '<table><tr><td scope="row">5</td><td scope="row">EX-13</td><td scope="row"><a href="/ix?doc=/Archives/edgar/data/51143/000005114326000010/ibm-20251231_d2.htm">ibm-20251231_d2.htm</a></td></tr></table>';
  const r = exhibitsFromIndex(html, /EX-13(?:\.\d+)?/i);
  assert.equal(r.length, 1); assert.equal(r[0].url, 'https://www.sec.gov/Archives/edgar/data/51143/000005114326000010/ibm-20251231_d2.htm');
  assert.equal(exhibitsFromIndex(html).length, 0); // not an EX-99
});
test('snapshot ties every file to its accession and records hashes', async () => {
  const out = tmp(); const f = createFetcher({ userAgent: UA, fetchImpl: fakeSec(), sleep: noSleep().sleep, minIntervalMs: 0 });
  const m = await takeSnapshot({ ticker: 'jnj', fetcher: f, outDir: out, now: () => new Date('2026-10-15T12:00:00Z') });
  assert.equal(m.cik, '0000200406'); assert.equal(m.accessions.latest_earnings_8k, '0000200406-26-000189');
  const ex = m.files.filter(x => x.exhibit); assert.deepEqual(ex.map(x => x.exhibit), ['EX-99.1', 'EX-99.2']);
  assert.ok(ex.every(x => x.accession === '0000200406-26-000189' && /^[0-9a-f]{64}$/.test(x.sha256)));
  assert.ok(m.files.find(x => x.name === 'companyfacts.json'));
  assert.ok(fs.existsSync(path.join(m.dir, 'manifest.json')));
  assert.equal(m.data_through, '2026-06-28');
  assert.equal(m.whats_new.first_snapshot, true);
});
test("what's new: a filing that appeared since the last snapshot is reported", async () => {
  const out = tmp();
  const sub = JSON.parse(read('submissions.json').toString());
  const r = sub.filings.recent;
  const newest = r.accessionNumber[0];
  // first snapshot sees a list WITHOUT the newest filing
  const older = JSON.parse(JSON.stringify(sub)); for (const k of Object.keys(older.filings.recent)) older.filings.recent[k] = older.filings.recent[k].slice(1);
  const f1 = createFetcher({ userAgent: UA, fetchImpl: fakeSec({ submissions: JSON.stringify(older) }), sleep: noSleep().sleep, minIntervalMs: 0 });
  await takeSnapshot({ ticker: 'JNJ', fetcher: f1, outDir: out, now: () => new Date('2026-10-14T12:00:00Z') });
  const f2 = createFetcher({ userAgent: UA, fetchImpl: fakeSec(), sleep: noSleep().sleep, minIntervalMs: 0 });
  const m = await takeSnapshot({ ticker: 'JNJ', fetcher: f2, outDir: out, now: () => new Date('2026-10-15T12:00:00Z') });
  assert.equal(m.whats_new.first_snapshot, false);
  assert.deepEqual(m.whats_new.new_filings.map(x => x.accession), [newest]);
  assert.equal(m.whats_new.new_filings[0].form, r.form[0]);
});
test('companyfacts is reused (no download) when no new filing and the copy is fresh; re-downloaded when a filing appeared', async () => {
  const out = tmp(), cache = tmp(); let factsHits = 0;
  const base = fakeSec();
  const counting = async url => { if (/companyfacts/.test(url)) factsHits++; return base(url); };
  let t = Date.parse('2026-10-15T12:00:00Z');
  const mk = () => createFetcher({ userAgent: UA, cacheDir: cache, fetchImpl: counting, sleep: noSleep().sleep, minIntervalMs: 0, now: () => t });
  await takeSnapshot({ ticker: 'JNJ', fetcher: mk(), outDir: out, now: () => new Date(t) });
  t += 3600e3;
  const m2 = await takeSnapshot({ ticker: 'JNJ', fetcher: mk(), outDir: out, now: () => new Date(t) });
  assert.equal(factsHits, 1, 'second run must not re-download companyfacts');
  assert.equal(m2.files.find(f => f.name === 'companyfacts.json').reused_no_new_filings, true);
  t += 30 * 3600e3; // older than 24 h -> download again
  await takeSnapshot({ ticker: 'JNJ', fetcher: mk(), outDir: out, now: () => new Date(t) });
  assert.equal(factsHits, 2);
});
test('watchlist parser ignores comment lines (regression: comment words were fetched as tickers)', () => {
  const real = fs.readFileSync(path.join(__dirname, '../config/watchlist.txt'), 'utf8');
  const l = parseWatchlist(real);
  assert.equal(l.length, 25); assert.deepEqual(l.slice(0, 5), ['JNJ', 'PFE', 'MRK', 'LLY', 'ABBV']);
  assert.ok(!l.includes('RUN') && !l.includes('BY') && !l.includes('NPM'));
  assert.deepEqual(parseWatchlist('# c\nAAPL, msft # trailing\n\n  brk-b'), ['AAPL', 'MSFT', 'BRK-B']);
});
test('holding-company successor: ticker CIK without a 10-K follows the old registrant (XOM case) and records it', async () => {
  const sub = (name, forms, accs) => JSON.stringify({ name, filings: { recent: { form: forms, filingDate: forms.map(() => '2026-02-11'), reportDate: forms.map(() => '2025-12-31'), accessionNumber: accs, primaryDocument: forms.map(() => 'd.htm'), items: forms.map(() => '') }, files: [] } });
  const routes = {
    'https://www.sec.gov/files/company_tickers.json': JSON.stringify({ 0: { cik_str: 2115436, ticker: 'XOM', title: 'ExxonMobil Holdings Corp' } }),
    'https://data.sec.gov/submissions/CIK0002115436.json': sub('ExxonMobil Holdings Corp', ['8-K', '10-Q'], ['0002115436-26-000006', '0000034088-26-000093']),
    'https://data.sec.gov/submissions/CIK0000034088.json': sub('EXXON MOBIL CORP', ['10-K', '10-Q'], ['0000034088-26-000010', '0000034088-26-000093']),
    'https://data.sec.gov/api/xbrl/companyfacts/CIK0000034088.json': '{"facts":{}}',
  };
  const impl = async url => (url in routes ? resp(200, routes[url]) : (/\.htm$/.test(url) ? resp(200, '<html/>') : resp(404)));
  const f = createFetcher({ userAgent: UA, fetchImpl: impl, sleep: noSleep().sleep, minIntervalMs: 0 });
  const m = await takeSnapshot({ ticker: 'XOM', fetcher: f, outDir: tmp() });
  assert.equal(m.cik, '0000034088'); assert.equal(m.accessions.latest_10k, '0000034088-26-000010');
  assert.equal(m.successor_of.ticker_cik, '0002115436'); assert.equal(m.successor_of.used_name, 'EXXON MOBIL CORP');
});
test('whatsNew: nothing new when the accession list is unchanged', () => {
  const prev = { taken_at: 'x', known_accessions: ['a', 'b'], companyfacts_sha256: 'h' };
  const w = whatsNew(prev, [{ form: '8-K', accession: 'a' }, { form: '10-Q', accession: 'b' }], 'h');
  assert.equal(w.new_filings.length, 0); assert.equal(w.companyfacts_changed, false);
});
test('a missing ticker fails with a clear message', async () => {
  const f = createFetcher({ userAgent: UA, fetchImpl: fakeSec(), sleep: noSleep().sleep, minIntervalMs: 0 });
  await assert.rejects(takeSnapshot({ ticker: 'ZZZZ', fetcher: f, outDir: tmp() }), /not found in SEC company_tickers/);
});
(async () => { let pass = 0, fail = 0; for (const [n, fn] of queue) { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } } console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); })();
