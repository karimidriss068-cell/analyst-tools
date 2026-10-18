'use strict';
// Phase 3 item 9: segment / product revenue from the 10-K inline XBRL. Offline: JNJ FY2025 10-K (0000200406-26-000016). Run: node test/segments.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const S = require('../lib/memo/segments');
const html = fs.readFileSync(path.join(__dirname, 'fixtures/jnj/10k/main.htm'), 'utf8');
let pass = 0, fail = 0;
const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const b = S.revenueBreakdown(html, '2025-12-28');

console.log('\nJNJ FY2025');
test('consolidated revenue is 94,193m and prior year 88,821m', () => { assert.equal(b.total, 94193e6); assert.equal(b.prior_total, 88821e6); });
test('two business segments: Innovative Medicine 60,401m and MedTech 33,792m, reconciling to total', () => {
  const g = b.groups.segment;
  assert.equal(g.length, 2);
  assert.equal(g.find(x => /Innovative/.test(x.label)).current, 60401e6);
  assert.equal(g.find(x => /Med ?Tech/i.test(x.label)).current, 33792e6);
  assert.equal(b.checks.find(c => c.group === 'segment').status, 'RECONCILES');
});
test('therapeutic areas: Oncology 25,380m (+22.1%), Immunology 15,728m (-11.8%) and they add to the total', () => {
  const onc = b.groups.area.find(x => x.label === 'Oncology'), imm = b.groups.area.find(x => x.label === 'Immunology');
  assert.equal(onc.current, 25380e6); assert.equal(Math.round(onc.growth * 1000) / 10, 22.1);
  assert.equal(imm.current, 15728e6); assert.ok(imm.growth < -0.11 && imm.growth > -0.12);
  assert.equal(b.checks.find(c => c.group === 'area').status, 'RECONCILES');
});
test('product revenue: DARZALEX 14,351m under Innovative Medicine / Oncology; share of total computed', () => {
  const d = b.groups.product.find(x => x.label === 'DARZALEX');
  assert.equal(d.current, 14351e6); assert.equal(d.segment, 'Innovative Medicine'); assert.equal(d.area, 'Oncology');
  assert.ok(Math.abs(d.share - 14351 / 94193) < 1e-9);
  assert.ok(d.member.includes('DARZALEX'));
});
test('geography: U.S. 53,752m and Non-U.S. 40,441m reconcile', () => {
  assert.equal(b.groups.geography.find(x => x.label === 'U.S.').current, 53752e6);
  assert.equal(b.checks.find(c => c.group === 'geography').status, 'RECONCILES');
});
test('product group reports coverage of consolidated revenue instead of a false reconciliation', () => assert.equal(b.checks.find(c => c.group === 'product').status, 'COVERAGE'));

console.log('\nparser rules');
const snippet = `<xbrli:context id="c1"><xbrli:entity/><xbrli:period><xbrli:startDate>2025-01-01</xbrli:startDate><xbrli:endDate>2025-12-31</xbrli:endDate></xbrli:period></xbrli:context>
<xbrli:context id="c2"><xbrli:entity><xbrli:segment><xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">x:AlphaMember</xbrldi:explicitMember></xbrli:segment></xbrli:entity><xbrli:period><xbrli:startDate>2025-01-01</xbrli:startDate><xbrli:endDate>2025-12-31</xbrli:endDate></xbrli:period></xbrli:context>
<xbrli:context id="c3"><xbrli:entity><xbrli:segment><xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">x:BetaMember</xbrldi:explicitMember></xbrli:segment></xbrli:entity><xbrli:period><xbrli:startDate>2025-01-01</xbrli:startDate><xbrli:endDate>2025-12-31</xbrli:endDate></xbrli:period></xbrli:context>
<xbrli:context id="q"><xbrli:entity><xbrli:segment><xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">x:AlphaMember</xbrldi:explicitMember></xbrli:segment></xbrli:entity><xbrli:period><xbrli:startDate>2025-10-01</xbrli:startDate><xbrli:endDate>2025-12-31</xbrli:endDate></xbrli:period></xbrli:context>
<ix:nonFraction name="us-gaap:Revenues" contextRef="c1" unitRef="usd" scale="3" decimals="-3">1,000</ix:nonFraction>
<ix:nonFraction name="us-gaap:Revenues" contextRef="c2" unitRef="usd" scale="3" decimals="-3">700</ix:nonFraction>
<ix:nonFraction name="us-gaap:Revenues" contextRef="c3" unitRef="usd" scale="3" decimals="-3" format="ixt:fixed-zero">-</ix:nonFraction>
<ix:nonFraction name="us-gaap:Revenues" contextRef="q" unitRef="usd" scale="3" decimals="-3">9,999</ix:nonFraction>
<ix:nonFraction name="us-gaap:NetIncomeLoss" contextRef="c2" unitRef="usd" scale="3">5</ix:nonFraction>`;
const r = S.revenueBreakdown(snippet, '2025-12-31');
test('scale applied: 1,000 at scale 3 = 1,000,000', () => assert.equal(r.total, 1000000));
test('zero-dash format is 0, not dropped or invented', () => assert.equal(r.groups.segment.find(x => x.label === 'Beta').current, 0));
test('quarterly contexts are ignored (only ~1-year durations)', () => assert.equal(r.groups.segment.find(x => x.label === 'Alpha').current, 700000));
test('non-revenue facts are ignored', () => assert.equal(r.groups.segment.length, 2));
test('members that do not add to total are reported as DOES_NOT_ADD_UP, not hidden', () => assert.equal(r.checks.find(c => c.group === 'segment').status, 'DOES_NOT_ADD_UP'));
test('no revenue facts -> empty result, no crash', () => assert.deepEqual(S.revenueBreakdown('<html></html>', '2025-12-31').groups, {}));

// PepsiCo (10-K FY2025, accession 0000077476-26-000007) tags each operating segment with TWO axes: ConsolidationItemsAxis = OperatingSegmentsMember
// and StatementBusinessSegmentsAxis = <segment>. Values below are the real ones, in a minimal inline-XBRL excerpt.
test('PepsiCo-style segments (operating-segments qualifier + segment axis) are read as segments, and their growth contributions add to total growth', () => {
  const seg = [['PepsiCoFoodsNorthAmericaMember', 27528, 27431], ['PepsiCoBeveragesNorthAmericaMember', 28197, 27769], ['InternationalBeverageFranchiseMember', 4997, 4879], ['EuropeMiddleEastAfricaSegmentMember', 18025, 16658], ['LatinAmericaFoodsSegmentMember', 10549, 10568], ['AsiaPacificFoodsSegmentMember', 4629, 4549]];
  let ctxs = '<xbrli:context id="cT"><xbrli:entity/><xbrli:period><xbrli:startDate>2024-12-29</xbrli:startDate><xbrli:endDate>2025-12-27</xbrli:endDate></xbrli:period></xbrli:context><xbrli:context id="pT"><xbrli:entity/><xbrli:period><xbrli:startDate>2023-12-31</xbrli:startDate><xbrli:endDate>2024-12-28</xbrli:endDate></xbrli:period></xbrli:context>';
  let facts = '<ix:nonFraction name="us-gaap:Revenues" contextRef="cT" unitRef="usd" scale="6" decimals="-6">93,925</ix:nonFraction><ix:nonFraction name="us-gaap:Revenues" contextRef="pT" unitRef="usd" scale="6" decimals="-6">91,854</ix:nonFraction>';
  seg.forEach(([m, cur, pri], i) => {
    for (const [id, y0, y1] of [['c', '2024-12-29', '2025-12-27'], ['p', '2023-12-31', '2024-12-28']]) ctxs += `<xbrli:context id="${id}${i}"><xbrli:entity><xbrli:segment><xbrldi:explicitMember dimension="us-gaap:ConsolidationItemsAxis">us-gaap:OperatingSegmentsMember</xbrldi:explicitMember><xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">pep:${m}</xbrldi:explicitMember></xbrli:segment></xbrli:entity><xbrli:period><xbrli:startDate>${y0}</xbrli:startDate><xbrli:endDate>${y1}</xbrli:endDate></xbrli:period></xbrli:context>`;
    facts += `<ix:nonFraction name="us-gaap:Revenues" contextRef="c${i}" unitRef="usd" scale="6" decimals="-6">${cur.toLocaleString('en-US')}</ix:nonFraction><ix:nonFraction name="us-gaap:Revenues" contextRef="p${i}" unitRef="usd" scale="6" decimals="-6">${pri.toLocaleString('en-US')}</ix:nonFraction>`;
  });
  // an intersegment elimination carries a different consolidation member and must stay out
  ctxs += '<xbrli:context id="e1"><xbrli:entity><xbrli:segment><xbrldi:explicitMember dimension="us-gaap:ConsolidationItemsAxis">us-gaap:IntersegmentEliminationMember</xbrldi:explicitMember><xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">pep:PepsiCoFoodsNorthAmericaMember</xbrldi:explicitMember></xbrli:segment></xbrli:entity><xbrli:period><xbrli:startDate>2024-12-29</xbrli:startDate><xbrli:endDate>2025-12-27</xbrli:endDate></xbrli:period></xbrli:context>';
  facts += '<ix:nonFraction name="us-gaap:Revenues" contextRef="e1" unitRef="usd" scale="6" decimals="-6">-99</ix:nonFraction>';
  const html = `<html><body>${ctxs}${facts}</body></html>`;
  const bd = S.revenueBreakdown(html, '2025-12-27');
  assert.deepStrictEqual(Object.keys(bd.groups), ['segment']);
  assert.equal(bd.groups.segment.length, 6);
  assert.equal(bd.checks.find(c => c.group === 'segment').status, 'RECONCILES');
  const Drv = require('../lib/memo/drivers');
  const gt = Drv.growthTable(Drv.contributions(bd, new Map()), bd);
  const g = gt.groups[0];
  assert.ok(Math.abs(g.sum_contribution_pp - (93925 / 91854 - 1)) < 1e-12);
  assert.ok(Math.abs(g.rows.find(r => /EuropeMiddleEast/i.test(r.label.replace(/ /g, ''))).contribution_pp - (18025 - 16658) / 91854) < 1e-12);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
