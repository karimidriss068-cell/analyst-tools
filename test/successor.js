'use strict';
// Successor-registrant merging (lib/sec.js) on the real XOM records: ExxonMobil Holdings Corp (CIK 0002115436, the ticker's CIK) succeeded
// Exxon Mobil Corp (CIK 0000034088). Fixtures are trimmed copies of the SEC companyfacts / submissions JSON (scripts/make-successor-fixture.js).
// Run: node test/successor.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const FX = path.join(__dirname, 'fixtures', 'xom-successor');
const load = n => JSON.parse(fs.readFileSync(path.join(FX, n), 'utf8'));
const meta = load('meta.json');
const DOCS = {
  [`https://data.sec.gov/api/xbrl/companyfacts/CIK${meta.successor_cik}.json`]: load('successor-facts.json'),
  [`https://data.sec.gov/api/xbrl/companyfacts/CIK${meta.predecessor_cik}.json`]: load('predecessor-facts.json'),
  [`https://data.sec.gov/submissions/CIK${meta.successor_cik}.json`]: load('successor-submissions.json'),
  [`https://data.sec.gov/submissions/CIK${meta.predecessor_cik}.json`]: load('predecessor-submissions.json'),
  'https://www.sec.gov/files/company_tickers.json': { 0: { cik_str: Number(meta.successor_cik), ticker: 'XOM', title: 'ExxonMobil Holdings Corp' } },
};
global.fetch = async url => {
  const doc = DOCS[url];
  if (!doc) return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(doc)), text: async () => JSON.stringify(doc) };
};
// a fresh copy of the module (its registry of successors is process-global state)
const fresh = () => { for (const k of Object.keys(require.cache)) if (/\/lib\/(sec|providers\/edgar|xbrl|memo\/fin)\.js$/.test(k)) delete require.cache[k]; return require('../lib/sec'); };

let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); console.log('  PASS', name); pass++; } catch (e) { console.error('  FAIL', name, '-', e.message); fail++; } };
const lastEnd = f => { let m = ''; for (const t of Object.values((f.facts || {})['us-gaap'] || {})) for (const u of Object.values(t.units || {})) for (const o of u) if (o.end > m) m = o.end; return m; };
const keyOf = o => [o.accn, o.start || '', o.end, o.fp, o.form, o.frame || ''].join('|');

(async () => {
  console.log('\nreal XOM records: predecessor ' + meta.predecessor_cik + ', successor ' + meta.successor_cik);
  await test('without a registered successor the predecessor record is returned as is (and is a quarter behind)', async () => {
    const sec = fresh();
    const f = await sec.getFacts(meta.predecessor_cik);
    assert.equal(f.mergedSuccessor, undefined);
    assert.ok(lastEnd(f) < lastEnd(load('successor-facts.json')), 'predecessor must be older than successor: ' + lastEnd(f));
  });
  await test('after registerSuccessor, facts include the successor\'s newest period', async () => {
    const sec = fresh();
    sec.registerSuccessor(meta.predecessor_cik, meta.successor_cik);
    const f = await sec.getFacts(meta.predecessor_cik);
    assert.equal(f.mergedSuccessor, meta.successor_cik);
    assert.equal(lastEnd(f), lastEnd(load('successor-facts.json')));
    assert.ok(lastEnd(f) > lastEnd(load('predecessor-facts.json')));
  });
  await test('merged facts are the exact union: no fact lost, none duplicated, each keeps its own accession number', async () => {
    const sec = fresh();
    sec.registerSuccessor(meta.predecessor_cik, meta.successor_cik);
    const f = await sec.getFacts(meta.predecessor_cik);
    const a = load('predecessor-facts.json'), b = load('successor-facts.json');
    for (const tag of Object.keys(a.facts['us-gaap'])) {
      for (const [unit, arr] of Object.entries(a.facts['us-gaap'][tag].units)) {
        const got = f.facts['us-gaap'][tag].units[unit];
        const want = new Set([...arr, ...((((b.facts['us-gaap'] || {})[tag] || {}).units || {})[unit] || [])].map(keyOf));
        assert.equal(got.length, want.size, `${tag}/${unit}: ${got.length} vs ${want.size}`);
        assert.equal(new Set(got.map(keyOf)).size, got.length, 'duplicates in ' + tag);
        assert.ok(got.every(o => o.accn), 'every fact keeps its accession');
      }
    }
  });
  await test('submissions: successor-only filings are added newest first; shared filings are not duplicated', async () => {
    const sec = fresh();
    sec.registerSuccessor(meta.predecessor_cik, meta.successor_cik);
    const s = await sec.getSubmissions(meta.predecessor_cik);
    const r = s.filings.recent;
    assert.equal(new Set(r.accessionNumber).size, r.accessionNumber.length, 'no duplicate accession');
    const pred = new Set(load('predecessor-submissions.json').filings.recent.accessionNumber);
    const only = load('successor-submissions.json').filings.recent.accessionNumber.filter(a => !pred.has(a));
    assert.ok(only.length > 0, 'fixture must contain a successor-only filing');
    for (const a of only) assert.ok(r.accessionNumber.includes(a), 'missing ' + a);
    const dates = r.filingDate.slice();
    assert.deepStrictEqual(dates, dates.slice().sort().reverse(), 'newest first');
    assert.equal(s.mergedSuccessor, meta.successor_cik);
  });
  await test('a filing that exists only under the successor links to the successor\'s EDGAR folder; others keep the predecessor\'s', async () => {
    const sec = fresh();
    sec.registerSuccessor(meta.predecessor_cik, meta.successor_cik);
    await sec.getSubmissions(meta.predecessor_cik);
    const pred = new Set(load('predecessor-submissions.json').filings.recent.accessionNumber);
    const only = load('successor-submissions.json').filings.recent.accessionNumber.find(a => !pred.has(a));
    const own = [...pred][0];
    assert.match(sec.filingUrl(meta.predecessor_cik, only), new RegExp('/data/' + Number(meta.successor_cik) + '/'));
    assert.match(sec.filingUrl(meta.predecessor_cik, own), new RegExp('/data/' + Number(meta.predecessor_cik) + '/'));
  });
  await test('the EDGAR provider resolves ticker XOM to the predecessor and registers the pair (memo uses the newest quarter)', async () => {
    fresh();
    const edgar = require('../lib/providers/edgar');
    const ent = await edgar.resolveEntity('XOM');
    assert.equal(ent.cik, meta.predecessor_cik);
    assert.equal(ent.successorOf.ticker_cik, meta.successor_cik);
    const f = await edgar.getFacts(ent);
    assert.equal(lastEnd(f), lastEnd(load('successor-facts.json')));
  });
  await test('resolveFilerEntity (used by comps, digest and tear sheet as well as the memo) returns the predecessor with the evidence', async () => {
    const sec = fresh();
    const ent = await sec.resolveFilerEntity('XOM');
    assert.equal(ent.cik, meta.predecessor_cik);
    assert.equal(ent.successorOf.ticker_cik, meta.successor_cik);
    assert.match(ent.successorOf.evidence, /accession prefix/);
    const plain = await sec.resolveFilerEntity('XOM').then(e => e.cik);
    assert.equal(plain, meta.predecessor_cik);
  });
  await test('if the successor record cannot be fetched, the predecessor record is returned (no crash)', async () => {
    const sec = fresh();
    sec.registerSuccessor(meta.predecessor_cik, '0000999999');
    const f = await sec.getFacts(meta.predecessor_cik);
    assert.equal(f.mergedSuccessor, undefined);
    assert.equal(lastEnd(f), lastEnd(load('predecessor-facts.json')));
  });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
