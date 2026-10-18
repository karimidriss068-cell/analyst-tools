'use strict';
// Phase 3 F1/F2 acceptance: readable product names, contribution to growth, segment economics, competition / pipeline passages.
// JNJ (full 10-K inline XBRL) + ABBV and MSFT (excerpts of their FY2025 / FY2026 10-Ks made by scripts/make-excerpt.js). Run: node test/drivers.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const Seg = require('../lib/memo/segments');
const D = require('../lib/memo/drivers');
const Doc = require('../lib/memo/doc');
const fx = n => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };

const jnj = fx('jnj/10k/main.htm');
const jl = D.memberLabels(jnj), jb = Seg.revenueBreakdown(jnj, '2025-12-28'), jc = D.contributions(jb, jl);
console.log('\nJNJ');
test('product names are the filing\'s own row labels, not camel-case member ids', () => {
  assert.equal(jl.get('jnj:DARZALEXMember'), 'DARZALEX');
  assert.equal(jl.get('jnj:INVEGASUSTENNAXEPLIONTRINZATREVICTAMember'), 'INVEGA SUSTENNA / XEPLION / INVEGA TRINZA / TREVICTA');
  assert.equal(jl.get('jnj:OncologyMember'), 'Oncology');
  assert.equal(jl.get('jnj:MedTechMember'), 'MedTech');
});
test('every product and area member of the disclosure has a readable label', () => {
  const miss = [...jb.groups.product, ...jb.groups.area].filter(r => !jl.has(r.member));
  assert.equal(miss.length, 0, miss.map(r => r.member).join());
});
test('no bogus labels (units, headers, "Worldwide")', () => {
  for (const [m, l] of jl) assert.ok(!/worldwide|dollars|millions/i.test(l), m + ' -> ' + l);
});
test('total revenue grew 6.0% (+5,372m)', () => { assert.equal(Math.round(jc.total_growth * 1000) / 10, 6.0); assert.equal(Math.round(jc.total_change / 1e6), 5372); });
test('DARZALEX contributes +3.02pp and half of the change; STELARA -4.82pp', () => {
  const d = jc.groups.product.find(r => r.label === 'DARZALEX'), s = jc.groups.product.find(r => r.label === 'STELARA');
  assert.equal(Math.round(d.contribution_pp * 10000) / 100, 3.02); assert.ok(d.share_of_total_change > 0.49 && d.share_of_total_change < 0.51);
  assert.equal(Math.round(s.contribution_pp * 10000) / 100, -4.82);
});
test('contributions of the disclosed product lines add up to the total growth (within 0.2pp)', () => {
  const sum = jc.groups.product.reduce((a, r) => a + r.contribution_pp, 0);
  assert.ok(Math.abs(sum - jc.total_growth) < 0.002, sum + ' vs ' + jc.total_growth);
});
test('top contributors / detractors are ordered and carry the parent area', () => {
  assert.equal(jc.top_contributors[0].label, 'DARZALEX'); assert.equal(jc.top_contributors[0].area, 'Oncology');
  assert.equal(jc.top_detractors[0].label, 'STELARA');
});
const je = D.segmentEconomics(jnj, '2025-12-28', jl);
test('segment economics: Innovative Medicine profit 22,266m (36.9%), MedTech 4,113m (12.2%), with capex and D&A', () => {
  const im = je.find(s => s.label === 'Innovative Medicine'), mt = je.find(s => s.label === 'MedTech');
  assert.equal(Math.round(im.profit.value / 1e6), 22266); assert.equal(Math.round(im.margin * 1000) / 10, 36.9);
  assert.equal(Math.round(mt.profit.value / 1e6), 4113); assert.equal(Math.round(mt.margin * 1000) / 10, 12.2);
  assert.ok(im.capex && im.da && mt.capex && mt.da);
});
const jp = D.businessPassages(Doc.markedOf({ html: jnj }));
test('competition passage is verbatim Item 1 text under the heading "Competition"', () => {
  assert.equal(jp.competition.heading, 'Competition'); assert.match(jp.competition.text, /compete with companies both locally and globally/);
});
test('missing pipeline section is reported (null), not invented', () => assert.equal(jp.pipeline, null));

const abbv = fx('abbv/excerpt.html'), abbvMeta = JSON.parse(fx('abbv/excerpt.meta.json'));
console.log('\nABBV (single segment, products by therapeutic portfolio)');
const al = D.memberLabels(abbv), ab = Seg.revenueBreakdown(abbv, abbvMeta.period), ac = D.contributions(ab, al);
test('Skyrizi +10.4pp and Humira -7.9pp, labelled with their portfolio', () => {
  const sk = ac.groups.product.find(r => r.label === 'Skyrizi'), hu = ac.groups.product.find(r => r.label === 'Humira');
  assert.equal(Math.round(sk.contribution_pp * 1000) / 10, 10.4); assert.equal(sk.area, 'Immunology');
  assert.equal(Math.round(hu.contribution_pp * 1000) / 10, -7.9);
});
test('disclosed product list covers 97.5% of revenue; the remainder (collaboration and other revenue) is not product-tagged and is not invented', () => {
  const sum = ab.groups.product.reduce((a, r) => a + r.current, 0);
  assert.ok(sum / ab.total > 0.97 && sum / ab.total < 1.0, sum / ab.total);
  assert.equal(ab.checks.find(c => c.group === 'product').status, 'COVERAGE');
});
test('no segment-profit disclosure: economics empty (reported as a gap, not zeros)', () => assert.deepEqual(D.segmentEconomics(abbv, abbvMeta.period, al), []));
test('competition and R&D passages found', () => {
  const p = D.businessPassages(Doc.markedOf({ html: abbv }));
  assert.equal(p.competition.heading, 'Competition'); assert.match(p.pipeline.heading, /Research and Development/);
});

const msft = fx('msft/excerpt.html'), msftMeta = JSON.parse(fx('msft/excerpt.meta.json'));
console.log('\nMSFT (3 segments; product axis holds two partitions)');
const ml = D.memberLabels(msft), mb = Seg.revenueBreakdown(msft, msftMeta.period), mc = D.contributions(mb, ml);
test('segment profit and margin: Intelligent Cloud 56,972m / 41.3%', () => {
  const e = D.segmentEconomics(msft, msftMeta.period, ml).find(s => s.label === 'Intelligent Cloud');
  assert.equal(Math.round(e.profit.value / 1e6), 56972); assert.equal(Math.round(e.margin * 1000) / 10, 41.3); assert.equal(e.profit.concept, 'OperatingIncomeLoss');
});
test('the coarser "Product" / "Service and other" split is removed so contributions are not double counted', () => {
  assert.deepEqual(mc.coarser_view_removed.sort(), ['Product', 'Service and other']);
  const sum = mc.groups.product.reduce((a, r) => a + r.contribution_pp, 0);
  assert.ok(Math.abs(sum - mc.total_growth) < 0.01, sum + ' vs ' + mc.total_growth);
});
test('largest growth driver is Server products and cloud services (+11.0pp)', () => {
  assert.equal(mc.top_contributors[0].label, 'Server products and cloud services'); assert.equal(Math.round(mc.top_contributors[0].contribution_pp * 1000) / 10, 11.0);
});
test('Item 1 not locatable in the excerpt -> reason code, no invented passage', () => {
  const p = D.businessPassages(Doc.markedOf({ html: msft }));
  assert.equal(p.competition, null); assert.equal(p.reason, 'ITEM_1_NOT_LOCATED');
});
test('passage extractor refuses table-like text (digit share) and short sections', () => {
  assert.equal(D.extractPassage('\u0001Competition\u0002 short.', /^competition/i), null);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
