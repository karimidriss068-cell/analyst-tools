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
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
