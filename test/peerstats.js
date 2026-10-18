'use strict';
// Phase 1 item 3: robust peer statistics and peer selection. Run: node test/peerstats.js
const assert = require('assert');
const P = require('../lib/memo/peerstats');
let pass = 0, fail = 0;
const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const row = (ticker, o = {}) => ({ ticker, name: ticker + ' Inc', ev_to_ebitda: 12, pe_ratio: 18, ev_to_revenue: 3, revenue_growth_yoy_pct: 5, operating_margin_pct: 25, ebitda_margin_pct: 30, market_cap_usd_m: 100000, revenue_ltm_usd_m: 40000, sic: '2834', ...o });

console.log('\nquantiles');
test('median and quartiles use linear interpolation (type 7)', () => {
  const v = [1, 2, 3, 4, 5, 6, 7, 8];
  assert.equal(P.quantile(v, 0.5), 4.5); assert.equal(P.quantile(v, 0.25), 2.75); assert.equal(P.quantile(v, 0.75), 6.25);
});
console.log('\nNM classification');
test('negative multiple is NM (negative)', () => assert.deepEqual(P.classify('pe_ratio', -12), { value: null, nm: 'negative' }));
test('zero multiple is NM (negative)', () => assert.equal(P.classify('ev_to_ebitda', 0).nm, 'negative'));
test('extreme P/E (>80x) is NM (extreme)', () => assert.equal(P.classify('pe_ratio', 140).nm, 'extreme'));
test('extreme EV/EBITDA (>60x) is NM, 45x is not', () => { assert.equal(P.classify('ev_to_ebitda', 75).nm, 'extreme'); assert.equal(P.classify('ev_to_ebitda', 45).nm, null); });
test('null stays null with no NM tag (not available is different from NM)', () => assert.deepEqual(P.classify('pe_ratio', null), { value: null, nm: null }));
console.log('\nrobust stats');
test('median/IQR over included peers, with NM counts and an outlier that cannot move the median', () => {
  const rows = [10, 11, 12, 13, 14, 400, -5].map((x, i) => row('P' + i, { ev_to_ebitda: x }));
  const s = P.robustStats(rows, 'ev_to_ebitda');
  assert.equal(s.n, 5); assert.equal(s.median, 12); assert.equal(s.q1, 11); assert.equal(s.q3, 13);
  assert.equal(s.nm_extreme, 1); assert.equal(s.nm_negative, 1); assert.equal(s.low, 11); assert.equal(s.high, 13); assert.equal(s.basis, 'IQR');
});
test('thin sample (n<4) is labelled and falls back to min-max for low/high', () => {
  const s = P.robustStats([row('A', { pe_ratio: 10 }), row('B', { pe_ratio: 20 })], 'pe_ratio');
  assert.equal(s.n, 2); assert.equal(s.thin, true); assert.equal(s.low, 10); assert.equal(s.high, 20); assert.equal(s.basis, 'min-max (n<4)');
});
test('excluded peers do not enter statistics', () => {
  const rows = [row('A', { pe_ratio: 10 }), row('B', { pe_ratio: 50, included: false }), row('C', { pe_ratio: 12 }), row('D', { pe_ratio: 14 }), row('E', { pe_ratio: 16 })];
  const s = P.robustStats(rows, 'pe_ratio');
  assert.equal(s.n, 4); assert.equal(s.max, 16);
});
console.log('\npeer selection');
const target = row('JNJ', { revenue_growth_yoy_pct: 6, operating_margin_pct: 27, market_cap_usd_m: 450000, revenue_ltm_usd_m: 94000 });
test('similar large pharma scores high; loss-making micro-cap biotech scores low and is auto-excluded with a reason', () => {
  const peers = [row('MRK', { revenue_growth_yoy_pct: 7, operating_margin_pct: 30, revenue_ltm_usd_m: 64000, market_cap_usd_m: 250000 }),
    row('BIOX', { revenue_growth_yoy_pct: 140, operating_margin_pct: -400, revenue_ltm_usd_m: 30, market_cap_usd_m: 500, ev_to_ebitda: null, pe_ratio: null, sic_match: 'sibling SIC 283x' })];
  const r = P.applyPeerSelection(peers, { target, userSupplied: false });
  const mrk = r.find(x => x.ticker === 'MRK'), bio = r.find(x => x.ticker === 'BIOX');
  assert.ok(mrk.similarity > 0.7, mrk.similarity); assert.equal(mrk.included, true);
  assert.ok(bio.similarity < 0.35, bio.similarity); assert.equal(bio.included, false);
  assert.ok(/business mix|growth|margin|too small to compare/i.test(bio.excluded_reason), bio.excluded_reason); // a large target now screens a 0.1%-of-size peer on size first
});
test('user toggle: exclude removes a peer, include overrides an automatic exclusion', () => {
  const peers = [row('MRK'), row('BIOX', { revenue_growth_yoy_pct: 140, operating_margin_pct: -400, revenue_ltm_usd_m: 30, market_cap_usd_m: 500 })];
  const a = P.applyPeerSelection(peers, { target, exclude: ['MRK'], include: ['BIOX'] });
  assert.equal(a.find(x => x.ticker === 'MRK').included, false);
  assert.match(a.find(x => x.ticker === 'MRK').excluded_reason, /excluded by you/i);
  assert.equal(a.find(x => x.ticker === 'BIOX').included, true);
  assert.equal(a.find(x => x.ticker === 'BIOX').included_by, 'user');
});
test('user-supplied peers are never auto-excluded', () => {
  const r = P.applyPeerSelection([row('BIOX', { revenue_growth_yoy_pct: 140, operating_margin_pct: -400, revenue_ltm_usd_m: 30, market_cap_usd_m: 500 })], { target, userSupplied: true });
  assert.equal(r[0].included, true);
});
test('similarity components are reported', () => {
  const r = P.applyPeerSelection([row('MRK')], { target })[0];
  assert.ok(r.similarity_components.growth != null && r.similarity_components.margin != null && r.similarity_components.size != null);
});
console.log('\nF6: business mix (R&D, gross margin, revenue mix) and "why this peer"');
const fs = require('fs'), path = require('path');
const Seg = require('../lib/memo/segments'), Drv = require('../lib/memo/drivers');
const mixFrom = (file, period) => { const h = fs.readFileSync(path.join(__dirname, 'fixtures', file), 'utf8'); return Drv.revenueMix(Seg.revenueBreakdown(h, period), Drv.memberLabels(h)); };
const jnjMix = mixFrom('jnj/10k/main.htm', '2025-12-28'), abbvMix = mixFrom('abbv/excerpt.html', '2025-12-31'), msftMix = mixFrom('msft/excerpt.html', '2026-06-30');
test('mix overlap: JNJ (Oncology/Immunology/Neuroscience ...) shares real business lines with ABBV, none with MSFT', () => {
  const a = P.mixSimilarity(jnjMix, abbvMix), m = P.mixSimilarity(jnjMix, msftMix);
  assert.ok(a.overlap > 0.1 && a.shared.some(s => /immunology/i.test(s.label)) && a.shared.some(s => /oncology/i.test(s.label)), JSON.stringify(a.shared.slice(0, 3)));
  assert.equal(m.overlap, null); assert.equal(m.measured, false); // no shared label = not measured, never 0%
});
test('mix is part of the similarity score: a measured overlap ranks above an unmeasured one; unmeasured says so and is not scored as 0', () => {
  const t = row('JNJ', { mix: jnjMix, rd_intensity_pct: 16, gross_margin_pct: 68, operating_margin_pct: 27, revenue_growth_yoy_pct: 6 });
  const p1 = row('ABBV', { mix: abbvMix, rd_intensity_pct: 17, gross_margin_pct: 70, operating_margin_pct: 26, revenue_growth_yoy_pct: 7 });
  const p2 = row('MSFTX', { mix: msftMix, rd_intensity_pct: 17, gross_margin_pct: 70, operating_margin_pct: 26, revenue_growth_yoy_pct: 7 });
  const s1 = P.similarity(t, p1), s2 = P.similarity(t, p2);
  assert.ok(s1.components.mix > 0.1 && s2.components.mix === undefined, 'mix component only when measured');
  assert.ok(P.why(t, p2, s2).some(x => /not measured/.test(x)) && !P.why(t, p2, s2).some(x => /overlap 0%/.test(x)));
});
test('R&D intensity and gross margin enter the score (a 2% R&D generic vs a 16% R&D innovator)', () => {
  const t = row('JNJ', { rd_intensity_pct: 16, gross_margin_pct: 68 });
  const a = P.similarity(t, row('A', { rd_intensity_pct: 17, gross_margin_pct: 70 })), b = P.similarity(t, row('B', { rd_intensity_pct: 2, gross_margin_pct: 35 }));
  assert.ok(a.score > b.score); assert.ok(a.components.rd > 0.9 && b.components.rd < 0.31);
});
test('"why this peer" lists the facts behind the score, target first', () => {
  const t = row('JNJ', { mix: jnjMix, rd_intensity_pct: 16, gross_margin_pct: 68, operating_margin_pct: 27, revenue_growth_yoy_pct: 6, revenue_ltm_usd_m: 94000 });
  const p = row('ABBV', { mix: abbvMix, rd_intensity_pct: 17.3, gross_margin_pct: 70, operating_margin_pct: 25, revenue_growth_yoy_pct: 8.6, revenue_ltm_usd_m: 61160, sic_match: 'exact SIC 2834' });
  const r = P.applyPeerSelection([p], { target: t })[0];
  const text = r.why.join('; ');
  assert.ok(/same SIC code/.test(text) && /revenue 0\.65x/.test(text) && /growth 8\.6% vs 6\.0%/.test(text) && /R&D 17\.3% of revenue vs 16\.0%/.test(text) && /revenue-mix overlap/.test(text), text);
});
test('an excluded peer says which component failed, including a non-overlapping revenue mix', () => {
  // a mid-size target (below the 'large issuer' screen), so the similarity components are what excludes the peer
  const t = row('JNJ', { mix: jnjMix, operating_margin_pct: 27, revenue_growth_yoy_pct: 6, revenue_ltm_usd_m: 9400, market_cap_usd_m: 45000 });
  const p = row('SOFT', { mix: msftMix, operating_margin_pct: -5, revenue_growth_yoy_pct: 40, revenue_ltm_usd_m: 200, market_cap_usd_m: 900, sic: '7372' });
  const r = P.applyPeerSelection([p], { target: t })[0];
  assert.equal(r.included, false); assert.match(r.excluded_reason, /mix overlaps only 0%|margin structure|growth differs/);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
