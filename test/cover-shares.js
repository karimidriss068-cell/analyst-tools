'use strict';
// lib/cover-shares.js on the real cover pages of GOOGL (3 classes), META (2 classes), BRK-B (A/B at 1:1500, stale companyfacts count)
// and JNJ (single class). Fixtures: test/fixtures/cover-shares (scripts/make-cover-fixture.js).
// Run: node test/cover-shares.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const CS = require('../lib/cover-shares');
const FX = path.join(__dirname, 'fixtures', 'cover-shares');
const html = t => fs.readFileSync(path.join(FX, t + '.html'), 'utf8');
const meta = t => JSON.parse(fs.readFileSync(path.join(FX, t + '.json'), 'utf8'));
let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); console.log('  PASS', name); pass++; } catch (e) { console.error('  FAIL', name, '-', e.message); fail++; } };
const fromPage = (t, weighted, opts) => CS.chooseShares(CS.parseCoverShares(html(t)), weighted === undefined ? meta(t).weighted : weighted, `fixture ${t}`, opts);

(async () => {
  await test('GOOGL: three share classes are read from the cover page and summed because they agree with weighted diluted shares', () => {
    const f = CS.parseCoverShares(html('GOOGL'));
    assert.equal(f.length, 3);
    assert.ok(f.every(x => x.members.length === 1 && x.value > 1e8));
    const r = fromPage('GOOGL');
    assert.equal(r.classes, 3);
    assert.ok(Math.abs(r.value - f.reduce((s, x) => s + x.value, 0)) < 1);
    assert.ok(Math.abs(r.check.diff_pct) < 2, 'sum within 2% of weighted: ' + r.check.diff_pct);
    assert.match(r.source, /CommonClassA.*CommonClassB.*CapitalClassC/);
  });
  await test('META: two classes summed (Class A + Class B)', () => {
    const r = fromPage('META');
    assert.equal(r.classes, 2);
    assert.ok(r.value > 2.4e9 && r.value < 2.7e9, String(r.value));
    assert.ok(Math.abs(r.check.diff_pct) <= 10);
  });
  await test('JNJ: one undimensioned fact is used as is', () => {
    const r = fromPage('JNJ');
    assert.equal(r.classes, 1);
    assert.ok(r.value > 2.3e9 && r.value < 2.5e9);
    assert.equal(r.check, undefined);
  });
  await test('BRK-B without a weighted-average count: classes are NOT summed (A shares are worth 1,500 B shares); reason given', () => {
    const r = fromPage('BRK-B', null);
    assert.equal(r.value, null);
    assert.equal(r.classes, 2);
    assert.match(r.why, /no weighted-average diluted share count/);
  });
  await test('BRK-B with a weighted count in Class A equivalents: B-equivalent value for BRK-B, A-equivalent for BRK-A, flagged as an assumption', () => {
    const f = CS.parseCoverShares(html('BRK-B'));
    const A = f.find(x => /ClassA/.test(x.members[0])).value, B = f.find(x => /ClassB/.test(x.members[0])).value;
    const weighted = { val: Math.round(A + B / 1500), end: '2026-06-30' }; // supplied: companyfacts has no diluted count for BRK
    const b = fromPage('BRK-B', weighted, { priceClass: 'B', cik: '1067983' }), a = fromPage('BRK-B', weighted, { priceClass: 'A', cik: '1067983' });
    assert.equal(b.assumption, true);
    assert.ok(Math.abs(b.value - (B + A * 1500)) < 1);
    assert.ok(Math.abs(a.value - (A + B / 1500)) < 1);
    assert.ok(Math.abs(b.value / a.value - 1500) < 1e-6);
    assert.match(b.source, /1,500 Class B/);
  });
  await test('classes that do not reconcile with the weighted count are refused, with the percentage difference', () => {
    const r = fromPage('GOOGL', { val: 5e9, end: '2026-06-30' });
    assert.equal(r.value, null);
    assert.match(r.why, /differs from the weighted-average diluted count/);
  });
  await test('stale companyfacts count (BRK-B: 2011) is not used; fresh one is kept', async () => {
    const sub = { filings: { recent: { form: ['10-Q'], accessionNumber: ['0001193125-26-341032'], primaryDocument: ['x.htm'], filingDate: ['2026-08-10'] } } };
    const stale = await CS.resolveShares({ cik: '0001067983', sub, weighted: null, current: { value: 941481, asOf: '2011-04-29' }, latestPeriodEnd: '2026-06-30', fetchText: async () => html('BRK-B') });
    assert.equal(stale.shares, null);
    assert.match(stale.why, /dated 2011-04-29.*stale/);
    const fresh = await CS.resolveShares({ cik: '1', sub, weighted: null, current: { value: 2.4e9, asOf: '2026-07-17' }, latestPeriodEnd: '2026-06-30', fetchText: async () => { throw new Error('must not fetch'); } });
    assert.equal(fresh.from, 'companyfacts');
  });
  await test('missing count (GOOGL) is read from the latest 10-Q of the real filing index', async () => {
    const sub = { filings: { recent: { form: ['8-K', '10-Q'], accessionNumber: ['0000000000-26-000001', meta('GOOGL').accession], primaryDocument: ['a.htm', 'b.htm'], filingDate: ['2026-08-01', meta('GOOGL').filed] } } };
    let asked = null;
    const r = await CS.resolveShares({ cik: '1652044', sub, weighted: meta('GOOGL').weighted, current: null, latestPeriodEnd: '2026-06-30', fetchText: async u => { asked = u; return html('GOOGL'); } });
    assert.equal(r.from, 'filing');
    assert.match(asked, /b\.htm$/);
    assert.equal(r.shares.accn, meta('GOOGL').accession);
    assert.equal(r.shares.form, '10-Q');
  });
  await test('a cover page without the fact, or a fetch failure, gives a reason and no number', async () => {
    const sub = { filings: { recent: { form: ['10-K'], accessionNumber: ['0-0-0'], primaryDocument: ['x.htm'], filingDate: ['2026-01-01'] } } };
    const a = await CS.coverSharesFromFiling('1', sub, null, async () => '<html></html>');
    assert.equal(a.value, null); assert.match(a.why, /no inline-XBRL/);
    const b = await CS.coverSharesFromFiling('1', sub, null, async () => { throw new Error('HTTP 503'); });
    assert.equal(b.value, null); assert.match(b.why, /could not fetch/);
  });
  await test('number formats: scale, sign, comma-decimal and zero-dash are handled', () => {
    const ctx = '<xbrli:context id="c"><xbrli:entity/><xbrli:period><xbrli:instant>2026-06-30</xbrli:instant></xbrli:period></xbrli:context>';
    const fact = (txt, a = '') => `<ix:nonFraction name="dei:EntityCommonStockSharesOutstanding" contextRef="c" unitRef="shares" ${a}>${txt}</ix:nonFraction>`;
    assert.equal(CS.parseCoverShares(ctx + fact('1.5', 'scale="9"'))[0].value, 1.5e9);
    assert.equal(CS.parseCoverShares(ctx + fact('2 410,5', 'format="ixt:numcommadecimal"'))[0].value, 2410.5);
    assert.equal(CS.parseCoverShares(ctx + fact('&#8212;', 'format="ixt:zerodash"'))[0].value, 0);
  });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
