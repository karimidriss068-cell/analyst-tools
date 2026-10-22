'use strict';
// Peer-count rule (lib/comps.js WIDEN): fewer than 4 meaningful values for any multiple -> widen in labelled steps (1: the whole SIC industry group,
// 2-3: the size band 5% -> 3% -> 2%), stopping at 4 or at the 2% floor, and saying plainly when fewer than 4 could be found. No network: every
// collaborator of buildComps is stubbed. Run: node test/peer-widening.js
const assert = require('assert');
process.env.PEER_CACHE = 'off';
const comps = require('../lib/comps'), PS = require('../lib/memo/peerstats');
const D = comps._deps, orig = { ...D };
let pass = 0, fail = 0; const queue = []; const test = (n, fn) => queue.push([n, fn]);
// a company: revenue and market cap in USD, EBITDA margin 25%, net margin 15%; multiples follow from price x shares
const co = (ticker, revB, mcapB, extra = {}) => ({ ticker, revB, mcapB, ...extra });
let world = {}, groupCalls = 0;
function install({ target, sameCode, group, financial = false }) {
  world = Object.fromEntries([target, ...sameCode, ...group].map(c => [c.ticker, c]));
  groupCalls = 0;
  D.resolveFilerEntity = async t => ({ cik: 'C' + t, ticker: t, name: t });
  const fund = c => ({ name: c.ticker + ' Inc', cik: 'C' + c.ticker, sic: '2080', sicDescription: 'Beverages', financial, revenue: financial ? null : { value: c.revB * 1e9, growth: 0.05 }, operatingIncome: { value: c.revB * 1e9 * 0.2 }, netIncome: { value: (c.ni != null ? c.ni : c.revB * 0.15) * 1e9 }, ebitda: { value: (c.ebitda != null ? c.ebitda : c.revB * 0.25) * 1e9 }, epsDiluted: { value: (c.ni != null ? c.ni : c.revB * 0.15) * 1e9 / 1e9 }, shares: { value: 1e9 }, balance: { cash: 0, debt: 0, preferred: 0, minority: 0 }, latestFiling: null });
  D.getFundamentals = async cik => fund(world[cik.slice(1)]);
  D.peerFundamentals = async cik => ({ f: fund(world[cik.slice(1)]), figures: { source: 'cache' } });
  D.getPrices = async t => ({ price: world[t].mcapB, asOf: '2026-10-21', source: 'stub' }); // price x 1e9 shares = market cap
  const row = (c, m) => ({ ticker: c.ticker, name: c.ticker, cik: 'C' + c.ticker, size: c.revB * 1e9, sic_match: m });
  D.pickPeers = async ({ n }) => ({ peers: sameCode.slice(0, n).map(c => row(c, 'exact SIC 2080')), sizeLabel: 'stub', candidates: sameCode.length, widened: false, targetSize: target.revB * 1e9 });
  D.pickGroupPeers = async ({ n, skip }) => { groupCalls++; return { peers: group.filter(c => !skip.has(c.ticker)).slice(0, n).map(c => row(c, 'sibling SIC 208x')), group: '208x', candidates: group.length, codes: [], failed_codes: [], targetSize: target.revB * 1e9 }; };
}
const run = (t, o = {}) => comps.buildComps({ ticker: t, maxPeers: 8, extra: 6, ...o });
const incl = c => c.peers.filter(p => p.included !== false).map(p => p.ticker);

test('4 or more meaningful values for every multiple: no widening, the group search is never called', async () => {
  install({ target: co('BIG', 40, 300), sameCode: [co('A', 30, 200), co('B', 20, 150), co('C', 25, 100), co('E', 35, 220)], group: [co('G1', 30, 200)] });
  const c = await run('BIG'); assert.equal(c.widening, null); assert.equal(groupCalls, 0); assert.deepEqual(incl(c).sort(), ['A', 'B', 'C', 'E']);
});
test('step 1 (industry group) adds candidates and stops as soon as every multiple has 4 meaningful values', async () => {
  install({ target: co('BIG', 40, 300), sameCode: [co('A', 30, 200), co('B', 20, 150), co('T1', 0.1, 1)], group: [co('G1', 30, 220), co('G2', 25, 160), co('G3', 22, 140)] });
  const c = await run('BIG');
  assert.ok(c.widening && c.widening.reached, JSON.stringify(c.widening && c.widening.steps));
  assert.equal(c.widening.steps.length, 1); assert.equal(c.widening.steps[0].key, 'industry_group');
  assert.ok(incl(c).includes('G1') && incl(c).length >= 4, incl(c).join(','));
  assert.equal(c.peers.find(p => p.ticker === 'G1').widen_step, 1);
  assert.ok(c.peers.find(p => p.ticker === 'G1').why.some(w => /widening step 1/.test(w)));
  assert.match(c.widening.message, /Step 1, Wider industry group/); assert.match(c.widening.message, /every multiple now has at least 4/);
  assert.equal(c.peers.find(p => p.ticker === 'T1').included, false, 'the tiny same-code peer stays excluded: the size band was never relaxed');
});
test('steps 2-3 relax the size band 5% -> 3% -> 2% only as far as needed, and never below 2%', async () => {
  // target market cap 1000; peers at 4% (passes at 3%), 2.5% (passes at 2%), 1.5% (never: below the floor)
  install({ target: co('BIG', 100, 1000), sameCode: [co('A', 60, 400), co('B', 50, 300), co('C', 4, 40)], group: [co('D', 3, 25), co('F', 2, 15)] });
  const c = await run('BIG');
  const keys = c.widening.steps.map(x => x.key + (x.size_band_pct ? x.size_band_pct : ''));
  assert.deepEqual(keys, ['industry_group', 'size_band3', 'size_band2']);
  assert.ok(incl(c).includes('C') && incl(c).includes('D') && !incl(c).includes('F'), incl(c).join(','));
  assert.match(c.peers.find(p => p.ticker === 'F').excluded_reason, /limit 2\.0%/);
  assert.equal(c.widening.size_floor_pct, 2);
});
test('stops at the floor and says plainly that fewer than 4 could be found, with the count per multiple', async () => {
  install({ target: co('BIG', 100, 1000), sameCode: [co('A', 60, 400), co('T', 0.5, 5)], group: [co('U', 0.4, 4)] });
  const c = await run('BIG');
  assert.equal(c.widening.reached, false);
  assert.match(c.widening.message, /Fewer than 4 could be found for EV\/EBITDA \(1\), P\/E \(1\), EV\/Revenue \(1\)/);
  assert.match(c.widening.message, /not relaxed below 2%/);
  assert.match(c.method.peer_widening, /Fewer than 4/);
  assert.deepEqual(incl(c), ['A']);
});
test('a negative multiple counts as not meaningful: widening runs when only 3 peers have a meaningful P/E', async () => {
  install({ target: co('BIG', 40, 300), sameCode: [co('A', 30, 200), co('B', 20, 150), co('C', 25, 100), co('L', 30, 180, { ni: -2 })], group: [co('G1', 30, 220)] });
  const c = await run('BIG');
  assert.ok(c.widening, 'widening should run'); assert.equal(c.widening.per_multiple_before.pe_ratio, 3); assert.ok(c.widening.reached);
});
test('a bank (EV multiples not meaningful) is counted on P/E only', async () => {
  install({ target: co('BANK', 40, 300), sameCode: [co('A', 30, 200), co('B', 20, 150), co('C', 25, 100), co('E', 35, 220)], group: [], financial: true });
  const c = await run('BANK'); assert.equal(c.widening, null, JSON.stringify(c.widening));
});
test('user-supplied peers are never widened', async () => {
  install({ target: co('BIG', 40, 300), sameCode: [], group: [co('G1', 30, 220)] });
  world.X = co('X', 30, 200);
  const c = await run('BIG', { peers: 'X' }); assert.equal(c.widening, null); assert.equal(groupCalls, 0);
});
test('a failed group search is reported in the message, not hidden, and the memo still builds', async () => {
  install({ target: co('BIG', 40, 300), sameCode: [co('A', 30, 200)], group: [] });
  D.pickGroupPeers = async () => { throw new Error('EDGAR down'); };
  const c = await run('BIG'); assert.match(c.widening.message, /industry-group search failed: EDGAR down/);
});
test('quick and deep select the same peers and the same medians after widening (inclusion never uses the revenue mix)', async () => {
  install({ target: co('BIG', 40, 300), sameCode: [co('A', 30, 200), co('B', 20, 150)], group: [co('G1', 30, 220), co('G2', 25, 160)] });
  const q = await run('BIG');
  const d = await run('BIG', { mixProvider: async r => [{ label: r.ticker === 'G1' ? 'Other' : 'Drinks', share: 1 }], targetMix: [{ label: 'Drinks', share: 1 }] });
  assert.deepEqual(incl(q), incl(d));
  for (const k of ['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue']) assert.deepEqual(q.stats_peers_only[k], d.stats_peers_only[k], k);
});
test('the size screen still defaults to 5% when no widening is needed (healthcare and every other target unchanged)', () => {
  const t = { market_cap_usd_m: 100000, revenue_ltm_usd_m: 50000 };
  assert.match(PS.mixScreen(t, { ticker: 'S', market_cap_usd_m: 4000, revenue_ltm_usd_m: 10000 }), /limit 5\.0%/);
  assert.equal(PS.mixScreen(t, { ticker: 'S', market_cap_usd_m: 4000, revenue_ltm_usd_m: 10000 }, 0.03), null);
});
(async () => {
  console.log('\npeer widening rule');
  for (const [n, fn] of queue) { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } }
  Object.assign(D, orig);
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
