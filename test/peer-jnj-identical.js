'use strict';
// Healthcare behaviour is unchanged by the peer-widening rule: JNJ's peer set and peer medians, computed OFFLINE from the shipped cache with fixed prices,
// equal the golden file captured from the code before the rule existed (test/fixtures/peers/jnj-golden.json), and the widening code does not run for JNJ.
// Run: node test/peer-jnj-identical.js        (WRITE_GOLDEN=1 rewrites the golden file: only do that on purpose)
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
process.env.PEER_CACHE_TMP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'peer-jnj-'));
global.fetch = async () => { throw new Error('offline test: no network allowed'); };
const REAL = path.join(__dirname, '..', 'data', 'peer-cache'), GOLD = path.join(__dirname, 'fixtures', 'peers', 'jnj-golden.json');
const sec = require('../lib/sec');
const index = JSON.parse(fs.readFileSync(path.join(REAL, 'index.json'), 'utf8'));
const byCik = new Map(Object.entries(index).map(([t, c]) => [c, { cik: c, ticker: t, name: t }])), byTicker = new Map(Object.entries(index).map(([t, c]) => [t, { cik: c, ticker: t, name: t }]));
sec.tickerMap = async () => ({ byTicker, byCik });
const comps = require('../lib/comps'), PF = require('../lib/peerfig');
const px = t => 40 + ([...t].reduce((a, c) => a + c.charCodeAt(0), 0) % 160); // fixed, ticker-derived price: the same in every run
comps._deps.getPrices = async t => ({ price: px(t), asOf: '2026-10-21', source: 'fixed test price' });
comps._deps.resolveFilerEntity = async t => ({ cik: index[t], ticker: t, name: t });
comps._deps.getFundamentals = async cik => (await PF.peerFundamentals(cik, { ttlMs: 1e12 })).f;
const run = async opts => {
  const c = await comps.buildComps({ ticker: 'JNJ', maxPeers: 8, extra: 6, extraSegments: [{ label: 'MedTech', sics: ['3841', '3842', '3845'], revenue: 3e10, share: 0.3, max: 3 }], ...opts });
  const incl = c.peers.filter(p => p.included !== false).map(p => p.ticker);
  return { included: incl, excluded: c.peers.filter(p => p.included === false).map(p => [p.ticker, p.excluded_reason]), stats: Object.fromEntries(['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue'].map(k => [k, { n: c.stats_peers_only[k].n, median: c.stats_peers_only[k].median, q1: c.stats_peers_only[k].q1, q3: c.stats_peers_only[k].q3 }])), widening: c.widening || null };
};
let pass = 0, fail = 0; const test = async (n, fn) => { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
(async () => {
  console.log('\nJNJ is unchanged by the peer-widening rule');
  const r = await run({});
  if (process.env.WRITE_GOLDEN) { const { widening, ...g } = r; fs.writeFileSync(GOLD, JSON.stringify(g, null, 1) + '\n'); console.log('golden written:', g.included.join(',')); return; }
  const gold = JSON.parse(fs.readFileSync(GOLD, 'utf8'));
  await test('JNJ has at least 4 peers through the screens, so the widening rule does not run', () => { assert.ok(r.included.length >= 4, r.included.join(',')); assert.equal(r.widening, null); });
  await test('JNJ included peers are identical to the golden (set and order)', () => assert.deepEqual(r.included, gold.included));
  await test('JNJ excluded peers and their reasons are identical to the golden', () => assert.deepEqual(r.excluded, gold.excluded));
  await test('JNJ peer medians, quartiles and counts (EV/EBITDA, P/E, EV/Revenue) are identical to the golden', () => assert.deepEqual(r.stats, gold.stats));
  await test('turning the widening rule off changes nothing for JNJ', async () => { const off = await run({ widen: false }); assert.deepEqual(off.included, r.included); assert.deepEqual(off.stats, r.stats); });
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
