'use strict';
// Peer data reliability: filed figures are cached (a fresh copy is used without a request, an older one is re-read only when a new filing appears), failed fetches are
// retried with backoff and logged, a fetch that still fails falls back to the last good copy LABELLED with its date, and an empty peer result is always explained.
// Run: node test/peer-cache.js
const fs = require('fs'), os = require('os'), path = require('path');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'peer-cache-test-')), EMPTY = fs.mkdtempSync(path.join(os.tmpdir(), 'peer-cache-empty-'));
process.env.PEER_CACHE_TMP_DIR = TMP; process.env.PEER_CACHE_BUNDLED_DIR = EMPTY;
const assert = require('assert');
const persist = require('../lib/persist'), PF = require('../lib/peerfig');
const REAL = path.join(__dirname, '..', 'data', 'peer-cache');
let pass = 0, fail = 0; const test = async (n, fn) => { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const realEntry = t => JSON.parse(fs.readFileSync(path.join(REAL, 'fundamentals', t + '.json'), 'utf8'));
const cikOf = { MRK: '0000310158', PFE: '0000078003', LLY: '0000059478', JNJ: '0000200406', ABBV: '0001551152' };
const fund = t => JSON.parse(JSON.stringify(realEntry(cikOf[t]).value));
const noSleep = { sleep: async () => {}, random: () => 0.5 };
const withWarnSilenced = async fn => { const w = console.warn, lines = []; console.warn = x => lines.push(String(x)); try { return await fn(lines); } finally { console.warn = w; } };

(async () => {
  console.log('\nretry with backoff');
  await test('a failing fetch is retried three times with growing waits, then the error is thrown with the attempt count', async () => {
    const waits = []; let calls = 0;
    await withWarnSilenced(async () => { try { await persist.withRetry(async () => { calls++; throw Object.assign(new Error('boom'), { code: 'sec_timeout' }); }, { sleep: async ms => waits.push(ms), random: () => 0.5, label: 'x' }); assert.fail('should throw'); } catch (e) { assert.equal(e.attempts, 3); assert.equal(e.message, 'boom'); } });
    assert.equal(calls, 3); assert.equal(waits.length, 2); assert.ok(waits[1] > waits[0] * 1.5, 'backoff grows: ' + waits.join(','));
  });
  await test('a transient failure that then succeeds returns the value and the number of attempts', async () => {
    let calls = 0; const r = await withWarnSilenced(() => persist.withRetry(async i => { calls++; if (i < 2) throw new Error('flaky'); return 42; }, { ...noSleep }));
    assert.deepStrictEqual([r.value, r.attempts, calls], [42, 2, 2]);
  });
  await test('a permanent error (not found, no US-GAAP facts) is not retried', async () => {
    let calls = 0; await withWarnSilenced(async () => { try { await persist.withRetry(async () => { calls++; throw Object.assign(new Error('x'), { code: 'no_us_gaap_facts' }); }, { ...noSleep }); } catch (e) { /* expected */ } }); assert.equal(calls, 1);
  });
  await test('the retry budget stops further attempts when the time is used up', async () => {
    let clock = 0, calls = 0; await withWarnSilenced(async () => { try { await persist.withRetry(async () => { calls++; clock += 9000; throw new Error('slow'); }, { now: () => clock, sleep: async () => {}, random: () => 0.5, budgetMs: 14000 }); } catch (e) { /* expected */ } }); assert.ok(calls < 3, 'calls ' + calls);
  });

  console.log('\nfiled figures: cache, re-check by accession, labelled fallback');
  let loads = 0, latest = 'ACC-1', failLoad = false, failLatest = false, clockNow = Date.parse('2026-10-22T12:00:00Z');
  const now = () => clockNow;
  PF._deps.load = async cik => { loads++; if (failLoad) throw Object.assign(new Error('SEC EDGAR did not answer within 15 s'), { code: 'sec_timeout' }); const f = fund('MRK'); f.latestFiling = { ...f.latestFiling, accession: latest }; return f; };
  PF._deps.latestAccession = async () => { if (failLatest) throw Object.assign(new Error('submissions unreachable'), { code: 'sec_unreachable' }); return latest; };
  const get = (o = {}) => PF.peerFundamentals(cikOf.MRK, { ticker: 'MRK', retry: noSleep, now, ...o });
  await test('first read is live and saved; a second read inside six hours makes no request', async () => {
    const a = await get(); assert.equal(a.figures.source, 'live'); assert.equal(loads, 1);
    clockNow += 3600e3; const b = await get(); assert.equal(b.figures.source, 'cache'); assert.equal(loads, 1, 'no second load');
    assert.deepStrictEqual(b.f.revenue, a.f.revenue);
  });
  await test('after six hours the copy is re-checked by the latest filing accession: unchanged -> kept, no companyfacts read', async () => {
    clockNow += 7 * 3600e3; const c = await get(); assert.equal(c.figures.source, 'cache'); assert.equal(loads, 1); assert.ok(Date.parse(c.figures.checked_at) >= clockNow - 1000, 'checked_at moved forward');
  });
  await test('a new filing (new accession) triggers a re-read of the figures', async () => {
    clockNow += 7 * 3600e3; latest = 'ACC-2'; const d = await get(); assert.equal(d.figures.source, 'live'); assert.equal(loads, 2); assert.equal(d.figures.latest_filing.accession, 'ACC-2');
  });
  await test('live fetch fails after retries and a copy exists -> the copy is used and labelled (source, saved date, the error); the failure is logged', async () => {
    clockNow += 7 * 3600e3; latest = 'ACC-3'; failLoad = true; const before = loads;
    await withWarnSilenced(async lines => {
      const e = await get(); assert.equal(e.figures.source, 'cache-fallback'); assert.ok(/did not answer/.test(e.figures.error)); assert.ok(e.figures.saved_at && e.f.revenue, 'figures present');
      assert.equal(loads - before, 3, 'three attempts'); assert.ok(lines.some(l => /"evt":"fetch_failed"/.test(l) && /"attempt":3/.test(l)), 'each failed attempt is logged'); assert.ok(lines.some(l => /"evt":"fallback_to_cache"/.test(l)));
    });
    failLoad = false;
  });
  await test('the check itself failing also falls back to the copy (labelled), without reading company facts', async () => {
    clockNow += 7 * 3600e3; failLatest = true; const before = loads;
    const e = await withWarnSilenced(() => get()); assert.equal(e.figures.source, 'cache-fallback'); assert.equal(loads, before); failLatest = false;
  });
  await test('no copy and the fetch fails -> the error is thrown (the caller reports the peer as not read) and logged as no_cache', async () => {
    failLoad = true; await withWarnSilenced(async lines => { try { await PF.peerFundamentals(cikOf.PFE, { ticker: 'PFE', retry: noSleep, now }); assert.fail('should throw'); } catch (e) { assert.ok(/did not answer/.test(e.message)); assert.equal(e.attempts, 3); } assert.ok(lines.some(l => /"evt":"no_cache"/.test(l))); }); failLoad = false;
  });
  await test('the cache survives a restart: a new process reads the saved copy from the temp directory', () => {
    persist.forget(); const e = persist.get('fundamentals', cikOf.MRK); assert.ok(e && e.value && e.saved_at);
  });

  console.log('\nthe comparison table: failed fetch falls back, empty result is labelled');
  const comps = require('../lib/comps');
  const target = fund('JNJ'), px = { price: 100, asOf: '2026-10-22', source: 'test feed' };
  const peers = ['MRK', 'PFE', 'LLY', 'ABBV'].map(t => ({ ticker: t, name: t, cik: cikOf[t], size: 5e10, sic_match: 'exact SIC 2834' }));
  const setup = () => {
    comps._deps.resolveFilerEntity = async t => ({ cik: cikOf[t] || cikOf.JNJ, ticker: t, name: t });
    comps._deps.getFundamentals = async () => target;
    comps._deps.getPrices = async () => px;
    comps._deps.pickPeers = async () => ({ peers, sizeLabel: 'test', candidates: peers.length, widened: false, targetSize: 8e10 });
    comps._deps.pickGroupPeers = async () => ({ peers: [], group: 'test', candidates: 0, codes: [], failed_codes: [] }); // the widening rule's group search finds nothing here: these tests are about fetch failures
    comps._deps.peerFundamentals = PF.peerFundamentals;
  };
  const prime = async () => { persist.forget(); fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true }); failLoad = false; clockNow = Date.now(); PF._deps.load = async cik => { const t = Object.keys(cikOf).find(k => cikOf[k] === cik); return fund(t); }; PF._deps.latestAccession = async cik => { const t = Object.keys(cikOf).find(k => cikOf[k] === cik); return fund(t).latestFiling.accession; }; };
  await test('one peer\'s fetch fails after its copy went stale -> that peer uses its cached figures, labelled; the table still has all peers and the fetch summary counts it', async () => {
    setup(); await prime();
    for (const t of ['MRK', 'PFE', 'LLY', 'ABBV']) await PF.peerFundamentals(cikOf[t], { ticker: t, retry: noSleep });
    // age every copy by two days, then make PFE fail
    for (const t of ['MRK', 'PFE', 'LLY', 'ABBV']) { const e = persist.get('fundamentals', cikOf[t]); persist.put('fundamentals', cikOf[t], { ...e, saved_at: new Date(Date.now() - 2 * 86400e3).toISOString(), checked_at: new Date(Date.now() - 2 * 86400e3).toISOString() }); }
    const pfLoad = PF._deps.load, pfLatest = PF._deps.latestAccession;
    PF._deps.latestAccession = async cik => { if (cik === cikOf.PFE) throw Object.assign(new Error('SEC EDGAR returned HTTP 503'), { code: 'sec_rate_limited' }); return pfLatest(cik); };
    PF._deps.load = async cik => { if (cik === cikOf.PFE) throw Object.assign(new Error('SEC EDGAR returned HTTP 503'), { code: 'sec_rate_limited' }); return pfLoad(cik); };
    const r = await withWarnSilenced(() => comps.buildComps({ ticker: 'JNJ', maxPeers: 4, extra: 0 }));
    const pfe = r.peers.find(p => p.ticker === 'PFE'); assert.ok(pfe, 'PFE still in the table');
    assert.equal(pfe.figures_source.source, 'cache-fallback'); assert.ok(pfe.figures_source.saved_at && pfe.figures_source.filed, 'labelled with its dates'); assert.ok(/503/.test(pfe.figures_source.error));
    assert.equal(r.peers.length, 4); assert.equal(r.fetch.cache_fallback, 1); assert.equal(r.fetch.failed, 0); assert.ok(r.fetch.records.find(x => x.ticker === 'PFE').source === 'cache-fallback');
    assert.ok(r.fetch.log.some(l => l.evt === 'fetch_failed' && /503/.test(l.message)), 'the failure is on the log');
    assert.ok(r.peers.filter(p => p.ticker !== 'PFE').every(p => p.figures_source.source === 'cache'), 'the others come from the cache: ' + r.peers.map(p => p.ticker + ':' + p.figures_source.source).join(','));
    assert.ok(r.stats_peers_only.pe_ratio.n >= 1, 'statistics still computed');
  });
  await test('a peer with no copy and a failing fetch is skipped with the reason and the attempt count, and counted as failed', async () => {
    setup(); await prime(); persist.forget(); fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
    const load0 = PF._deps.load; PF._deps.load = async cik => { if (cik === cikOf.LLY) throw Object.assign(new Error('SEC EDGAR did not answer within 15 s'), { code: 'sec_timeout' }); return load0(cik); };
    const r = await withWarnSilenced(() => comps.buildComps({ ticker: 'JNJ', maxPeers: 4, extra: 0 }));
    const sk = r.skipped.find(x => x.ticker === 'LLY'); assert.ok(sk && sk.fetch_failed && /after 3 attempts/.test(sk.reason) && /did not answer/.test(sk.reason), JSON.stringify(sk)); assert.equal(r.fetch.failed, 1); assert.equal(r.peers.length, 3);
  });
  await test('every peer failing with no copies -> no peers, and the result says why instead of an empty table', async () => {
    setup(); await prime(); persist.forget(); fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
    PF._deps.load = async () => { throw Object.assign(new Error('SEC EDGAR returned HTTP 503'), { code: 'sec_rate_limited' }); };
    const r = await withWarnSilenced(() => comps.buildComps({ ticker: 'JNJ', maxPeers: 4, extra: 0 }));
    assert.equal(r.peers.length, 0); assert.equal(r.fetch.failed, 4); assert.equal(r.skipped.filter(x => x.fetch_failed).length, 4);
  });
  await test('an empty peer result is shown in the memo as a labelled message at every depth (opening section, peer section, summary), with the reason, never as a blank table', async () => {
    const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), { sanitizeSettings } = require('../lib/memo/settings');
    const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
    for (const n of ['jnj-quick', 'jnj-deep']) {
      const memo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', n + '.json'), 'utf8'));
      memo.data.val.peers = []; memo.data.val.peer_stats = null; memo.data.val.peers_skipped = [{ ticker: 'MRK', reason: 'Could not be read after 3 attempts: SEC EDGAR returned HTTP 503', fetch_failed: true }];
      memo.data.val.peer_error = 'no peer could be used: 4 of 4 peer fetches failed (MRK: SEC EDGAR returned HTTP 503) and no cached figures exist for them';
      const doc = sector.injectDoc(D.build(memo, sanitizeSettings({}), { prior: null }), memo), nfs = doc.blocks.filter(b => b.nf).map(b => txt(b.r));
      const peerMsgs = nfs.filter(t => /Peer table \(no peers are shown, so no peer median is computed\)/.test(t)); assert.ok(peerMsgs.length >= 1, n + ': peer message'); assert.ok(peerMsgs.every(t => /NOT FOUND \[FETCH_FAILED\]/.test(t) && /4 of 4 peer fetches failed/.test(t)));
      const sum = doc.blocks.slice(0, doc.blocks.findIndex(b => b.k === 'mark')), sm = sum.filter(b => b.nf).map(b => txt(b.r)).find(t => /Valuation against peers/.test(t)); assert.ok(sm && /FETCH_FAILED/.test(sm) && /peer fetches failed/.test(sm), n + ': summary message');
      assert.ok(/peer valuation: not found/.test(txt(sum[sum.length - 1].r)), 'the closing line names it');
    }
  });
  await test('a peer table that uses cached figures says so, with the filing and the saved date, in the memo', () => {
    const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), { sanitizeSettings } = require('../lib/memo/settings');
    const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
    const memo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', 'jnj-quick.json'), 'utf8'));
    memo.data.val.peers[0].figures_source = { source: 'cache-fallback', saved_at: '2026-10-19T08:00:00.000Z', filed: '2026-08-06', period_end: '2026-06-30', error: 'HTTP 503' };
    const doc = sector.injectDoc(D.build(memo, sanitizeSettings({}), { prior: null }), memo), all = JSON.stringify(doc.blocks.map(b => txt(b.r)));
    assert.ok(/Cached peer figures: /.test(all) && all.includes(memo.data.val.peers[0].ticker + ' (filing of 2026-08-06, period 2026-06-30, saved 2026-10-19)'), 'label present');
  });

  console.log('\nthe time budget, FRED and the Server-Timing header');
  await test('a peer that cannot be read inside the shared time budget uses its cached figures (labelled) or is listed as not read, and the table is built in time', async () => {
    setup(); await prime();
    for (const t of ['MRK', 'PFE', 'LLY', 'ABBV']) await PF.peerFundamentals(cikOf[t], { ticker: t, retry: noSleep });
    for (const t of ['MRK', 'PFE', 'LLY', 'ABBV']) { const e = persist.get('fundamentals', cikOf[t]); persist.put('fundamentals', cikOf[t], { ...e, saved_at: new Date(Date.now() - 2 * 86400e3).toISOString(), checked_at: new Date(Date.now() - 2 * 86400e3).toISOString() }); }
    const pfLatest = PF._deps.latestAccession, pfLoad = PF._deps.load;
    PF._deps.latestAccession = async cik => { if (cik === cikOf.PFE) await new Promise(r => setTimeout(r, 4000)); return pfLatest(cik); }; // hangs well past the budget
    PF._deps.load = async cik => { if (cik === cikOf.PFE) await new Promise(r => setTimeout(r, 4000)); return pfLoad(cik); };
    const t0 = Date.now(), r = await withWarnSilenced(() => comps.buildComps({ ticker: 'JNJ', maxPeers: 4, extra: 0, deadlineAt: Date.now() + 2500 }));
    assert.ok(Date.now() - t0 < 3500, 'built in ' + (Date.now() - t0) + ' ms'); const pfe = r.peers.find(p => p.ticker === 'PFE'); assert.ok(pfe && pfe.figures_source.source === 'cache-fallback' && /time budget/.test(pfe.figures_source.error), JSON.stringify(pfe && pfe.figures_source));
    // and with no copy it is listed as not read, with the reason
    persist.forget(); fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
    const r2 = await withWarnSilenced(() => comps.buildComps({ ticker: 'JNJ', maxPeers: 4, extra: 0, deadlineAt: Date.now() + 2500 })); const sk = r2.skipped.find(x => x.ticker === 'PFE'); assert.ok(sk && sk.fetch_failed && /time budget/.test(sk.reason), JSON.stringify(sk)); assert.equal(r2.peers.length, 3);
    PF._deps.load = pfLoad; PF._deps.latestAccession = pfLatest;
  });
  await test('FRED: a maintenance page is not read as data; a valid CSV is; when FRED is down the last good value is used and labelled; with none, the reason', async () => {
    const S = require('../lib/memo/stages'); const realFetch = global.fetch;
    const csv = 'DATE,DGS10\n2026-10-20,4.05\n2026-10-21,4.11\n', html = '<!doctype html><html><head><title>Site Maintenance | St. Louis Fed</title></head><body>back soon, 1,2,3</body></html>';
    try {
      persist.forget(); fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
      global.fetch = async () => ({ ok: true, status: 200, text: async () => html });
      let r = await withWarnSilenced(() => S._fredRate()); assert.equal(r.rate, null); assert.ok(/did not return the DGS10 CSV/.test(r.reason), r.reason);
      global.fetch = async () => ({ ok: true, status: 200, text: async () => csv });
      r = await S._fredRate(); assert.ok(Math.abs(r.rate - 0.0411) < 1e-12); assert.equal(r.date, '2026-10-21'); assert.ok(!/cop/.test(r.source));
      const e = persist.get('fred', 'DGS10'); persist.put('fred', 'DGS10', { ...e, saved_at: new Date(Date.now() - 2 * 86400e3).toISOString(), checked_at: new Date(Date.now() - 2 * 86400e3).toISOString() });
      global.fetch = async () => { throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }); };
      r = await withWarnSilenced(() => S._fredRate()); assert.ok(Math.abs(r.rate - 0.0411) < 1e-12); assert.ok(/FRED did not answer, so the copy saved \d{4}-\d{2}-\d{2} is used/.test(r.source), r.source);
      const e2 = persist.get('fred', 'DGS10'); persist.put('fred', 'DGS10', { ...e2, saved_at: new Date(Date.now() - 20 * 86400e3).toISOString(), checked_at: new Date(Date.now() - 20 * 86400e3).toISOString() });
      r = await withWarnSilenced(() => S._fredRate()); assert.equal(r.rate, null, 'a copy older than 14 days is not used'); assert.ok(/unavailable/.test(r.reason));
    } finally { global.fetch = realFetch; }
  });
  await test('a peer\'s revenue mix: the 10-K pointer and the mix (keyed by accession) are read once, then served from the cache; a new 10-K reads the document again', async () => {
    const { peerMix } = require('../lib/mixcache'); persist.forget(); fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
    let idx = 0, docs = 0, acc = '0000310158-26-000010';
    const dep = { getFilingIndex: async () => { idx++; return { acc }; }, getDocumentHtml: async () => { docs++; return '<html/>'; }, latest10K: sub => ({ accession: sub.acc, primaryDoc: 'x.htm', reportDate: '2025-12-31' }), mixOf: () => [{ label: 'A', share: 0.6 }] };
    const row = { ticker: 'MRK', cik: cikOf.MRK };
    assert.deepStrictEqual(await peerMix(dep, row), [{ label: 'A', share: 0.6 }]); assert.deepStrictEqual([idx, docs], [1, 1]);
    await peerMix(dep, row); assert.deepStrictEqual([idx, docs], [1, 1], 'second call: no request');
    const e = persist.get('k10ptr', cikOf.MRK); persist.put('k10ptr', cikOf.MRK, { ...e, saved_at: new Date(Date.now() - 20 * 3600e3).toISOString(), checked_at: new Date(Date.now() - 20 * 3600e3).toISOString() });
    await peerMix(dep, row); assert.deepStrictEqual([idx, docs], [2, 1], 'old pointer re-read, same accession -> the mix is not read again');
    acc = '0000310158-27-000010'; const e2 = persist.get('k10ptr', cikOf.MRK); persist.put('k10ptr', cikOf.MRK, { ...e2, saved_at: new Date(Date.now() - 20 * 3600e3).toISOString(), checked_at: new Date(Date.now() - 20 * 3600e3).toISOString() });
    await peerMix(dep, row); assert.deepStrictEqual([idx, docs], [3, 2], 'a new 10-K accession reads the document');
  });
  await test('FRED never adds to the wait: it starts at once, settle(0) takes it only if it is ready, else the labelled copy, else nothing, and returns immediately', async () => {
    const S = require('../lib/memo/stages'), realFetch = global.fetch; const csv = 'DATE,DGS10\n2026-10-21,4.11\n';
    const slow = ms => async () => { await new Promise(r => setTimeout(r, ms)); return { ok: true, status: 200, text: async () => csv }; };
    const stageSrc = fs.readFileSync(path.join(__dirname, '..', 'lib', 'memo', 'stages.js'), 'utf8');
    assert.ok(stageSrc.indexOf('const fred = startFred()') < stageSrc.indexOf('const compsP = buildComps') && /await fred\.settle\(0\)/.test(stageSrc), 'started before the peer reads, collected with no grace after them');
    try {
      persist.forget(); fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
      global.fetch = slow(1500); let t0 = Date.now(); const none = await withWarnSilenced(() => S.startFred().settle(0)); assert.ok(Date.now() - t0 < 200, 'returned in ' + (Date.now() - t0) + ' ms'); assert.equal(none.rate, null); assert.ok(/had not answered when the other inputs were ready/.test(none.reason));
      await new Promise(r => setTimeout(r, 1700)); const late = persist.get('fred', 'DGS10'); assert.ok(late && Math.abs(late.value.rate - 0.0411) < 1e-12, 'the late answer is saved for the next request');
      const fresh = await S.startFred().settle(0); assert.ok(Math.abs(fresh.rate - 0.0411) < 1e-12, 'a fresh copy is used without a request');
      persist.put('fred', 'DGS10', { ...late, saved_at: new Date(Date.now() - 2 * 86400e3).toISOString(), checked_at: new Date(Date.now() - 2 * 86400e3).toISOString() });
      global.fetch = slow(1500); t0 = Date.now(); const cp = await withWarnSilenced(() => S.startFred().settle(0)); assert.ok(Date.now() - t0 < 200); assert.ok(Math.abs(cp.rate - 0.0411) < 1e-12 && /the copy saved \d{4}-\d{2}-\d{2} is used/.test(cp.source), cp.source);
      global.fetch = slow(5); const live = await S.startFred().settle(500); assert.ok(Math.abs(live.rate - 0.0411) < 1e-12 && !/copy/.test(live.source));
    } finally { global.fetch = realFetch; }
  });
  await test('the peer section shows the as-of dates of the peer figures and of the shipped cache', () => {
    const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), { sanitizeSettings } = require('../lib/memo/settings');
    const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
    for (const n of ['jnj-quick', 'jnj-deep']) {
      const memo = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', n + '.json'), 'utf8'));
      memo.data.val.peer_fetch = { requested: 4, records: [{ ticker: 'MRK', source: 'cache', saved_at: '2026-10-22T08:00:00Z', checked_at: '2026-10-23T08:00:00Z', filed: '2026-08-06' }, { ticker: 'PFE', source: 'cache', saved_at: '2026-10-21T08:00:00Z', checked_at: '2026-10-23T09:00:00Z', filed: '2026-08-05' }, { ticker: 'LLY', source: 'live', saved_at: '2026-10-23T10:00:00Z', checked_at: '2026-10-23T10:00:00Z', filed: '2026-08-07' }, { ticker: 'ABBV', source: 'cache-fallback', saved_at: '2026-10-20T08:00:00Z', checked_at: '2026-10-20T08:00:00Z', filed: '2026-08-01' }], cache_manifest: { built_at: '2026-10-22T01:00:00Z', sp500_retrieved: '2026-10-22' } };
      const doc = sector.injectDoc(D.build(memo, sanitizeSettings({}), { prior: null }), memo), line = doc.blocks.map(b => txt(b.r)).find(t => /^Peer figures as of: /.test(t));
      assert.ok(line, n + ': line present');
      for (const must of ['filed 2026-08-01 to 2026-08-07', '2 of 4 read from the cache', 'saved 2026-10-21 to 2026-10-22', 'last checked against each peer\'s latest filing 2026-10-23', '1 read live', '1 from the cache after a failed fetch', 'built 2026-10-22 (S&P 500 list of 2026-10-22)', 'Prices are live']) assert.ok(line.includes(must), n + ': ' + must + ' | ' + line);
      assert.ok(/\[E\]/.test(line), 'tagged');
    }
  });
  await test('an industry list cut off at a page cap is stored as truncated: it serves a request for the same or fewer pages and is re-read for more (a partial list must never pass for a full one)', async () => {
    const P = require('../lib/peers'), realFetch = global.fetch; persist.forget(); fs.rmSync(TMP, { recursive: true, force: true }); fs.mkdirSync(TMP, { recursive: true });
    let calls = 0; const page = n => `<feed>${Array.from({ length: n }, (_, i) => `<cik>${String(100000 + calls * 1000 + i)}</cik>`).join('')}</feed>`;
    global.fetch = async url => { calls++; const start = Number(/start=(\d+)/.exec(url)[1]) / 100; return { ok: true, status: 200, text: async () => page(start < 8 ? 100 : 40) }; }; // 8 full pages then 40 names: 840 in all
    try {
      const small = await P.cikBySic('9999', 6); assert.equal(small.size, 600); assert.equal(persist.get('sic', '9999').value.truncated, true);
      const c1 = calls; const again = await P.cikBySic('9999', 6); assert.equal(again.size, 600); assert.equal(calls, c1, 'same cap: from the cache');
      const full = await P.cikBySic('9999', 40); assert.equal(full.size, 840, 'a larger cap re-reads the list'); assert.equal(persist.get('sic', '9999').value.truncated, false);
      const c2 = calls; const small2 = await P.cikBySic('9999', 6); assert.equal(small2.size, 840); assert.equal(calls, c2, 'a complete list serves a smaller cap');
    } finally { global.fetch = realFetch; }
  });
  await test('Server-Timing lists each phase in milliseconds', () => {
    const { serverTiming } = require('../api/memo'); assert.equal(serverTiming({ ctx: 812.4, valuation: 16044, val_pick_peers: 3100.6, bad: NaN, 'a b': 5 }), 'ctx;dur=812, valuation;dur=16044, val_pick_peers;dur=3101, a_b;dur=5');
  });
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
