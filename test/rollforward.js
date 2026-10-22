'use strict';
// One consistent latest-quarter basis. Real inputs: JNJ's Q3 2026 earnings release (8-K 0000200406-26-000189, saved exhibits 99.1 and 99.2) and the
// LTM figures the 10-Q for the quarter ended 2026-06-28 gave (accession 0000200406-26-000153). The Q3 10-Q was not on EDGAR on 2026-10-20.
// Run: node test/rollforward.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const Q = require('../lib/memo/quarter'), RD = require('../lib/memo/release');
const RF = require('../lib/memo/rollforward');
const FX = path.join(__dirname, 'fixtures', 'rollforward');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };

const ex1 = fs.readFileSync(path.join(FX, 'jnj-8k-0000200406-26-000189-exhibit991.htm'), 'utf8'), ex2 = fs.readFileSync(path.join(FX, 'jnj-8k-0000200406-26-000189-exhibit992.htm'), 'utf8');
const release = Q.parseRelease(ex1);
const detail = RD.parseReleaseDetail([{ html: ex1, name: 'ex991' }, { html: ex2, name: 'ex992' }]);
const hl = RD.headlineFromDetail(detail);
for (const k of ['sales', 'net_income', 'eps']) if (hl[k]) release.metrics[k] = hl[k];
const labels = [ex1, ex2].flatMap(h => Q.tableRows(h).map(r => r[0]).filter(Boolean));
const text = [ex1, ex2].map(h => Q.strip(h).slice(0, 300000)).join(' ');
const OLD = { // LTM to 2026-06-28 from the 10-Q XBRL: FY2025 + YTD 2026 - YTD 2025
  revenue: { v: 97929e6, tag: 'RevenueFromContractWithCustomerExcludingAssessedTax', ltm: true, basis: 'LTM = FY(2025-12-28) + YTD(2025-12-29..2026-06-28) - prior YTD', periodEnd: '2026-06-28', accn: '0000200406-26-000153', form: '10-Q', filed: '2026-07-23', growth: 0.07 },
  netIncome: { v: 21037e6, tag: 'NetIncomeLoss', ltm: true, basis: 'LTM = FY + YTD - prior YTD', periodEnd: '2026-06-28', accn: '0000200406-26-000153', form: '10-Q', filed: '2026-07-23' },
  eps: { v: 8.62, tag: 'EarningsPerShareDiluted', ltm: true, basis: 'LTM = FY + YTD - prior YTD', periodEnd: '2026-06-28', accn: '0000200406-26-000153', form: '10-Q', filed: '2026-07-23' },
  ebitda: { v: 33677e6, tag: 'x', periodEnd: '2026-06-28', accn: '0000200406-26-000153', form: '10-Q' }, fcf: { v: 22244e6, tag: 'x', periodEnd: '2026-06-28', accn: '0000200406-26-000153', form: '10-Q' },
};
const source = { kind: 'sec', accn: '0000200406-26-000189', form: '8-K', filed: '2026-10-13', url: 'https://www.sec.gov/Archives/edgar/data/200406/000020040626000189/a2026q3exhibit991.htm' };
const row = (key, current, prior, status = 'MATCH') => ({ key, current, prior, xbrl_check: { status, accn: '0000200406-25-000209', form: '10-Q', period_end: '2025-09-28' } });
const panel = (over = {}) => ({ quarter_label: 'Q3 2026', newer_than_data: true, same_quarter_as_10q: false, suppressed: null, source, vs_prior_year: [row('sales', 25399e6, 23993e6), row('net_income', 210e6, 5152e6), row('eps', 0.09, 2.12)], ...over });
const roll = (p = panel(), ltm = OLD) => RF.rollForward({ ltm, panel: p, labels, text });

console.log('\nthe release, as printed');
test('the saved 8-K parses to the figures printed in it: sales 25,399 / 23,993, net earnings 210 / 5,152, diluted EPS 0.09 / 2.12 ($ millions)', () => {
  const m = release.metrics;
  assert.deepStrictEqual([m.sales.current, m.sales.prior_year], [25399, 23993]);
  assert.deepStrictEqual([m.net_income.current, m.net_income.prior_year], [210, 5152]);
  assert.deepStrictEqual([m.eps.current, m.eps.prior_year], [0.09, 2.12]);
  for (const c of ['25,399', '23,993', '5,152', '2.12']) assert.ok(ex2.includes(c), c + ' is printed in the exhibit');
});
test('a net income that collapses 96% is not mistaken for a unit error: it takes the sales row\'s scale and the prior-year XBRL check confirms it', () => {
  const facts = { facts: { 'us-gaap': {} } };
  const p = Q.buildPanel({ release, filing: { form: '8-K', filed: '2026-10-13', accession: '0000200406-26-000189', url: source.url }, filings: [{ form: '10-Q', filed: '2026-07-23' }], dataEnd: '2026-06-28', lastQuarter: { end: '2026-06-28', revenue: { v: 24.1e9 }, netIncome: { v: 5.5e9 }, eps: { v: 2.3 } }, facts, exhibitUrl: source.url });
  const ni = p.vs_prior_year.find(r => r.key === 'net_income');
  assert.ok(ni, 'net income row kept'); assert.equal(ni.current, 210e6); assert.equal(ni.prior, 5152e6);
  assert.ok(p.unit_notes.some(n => /scale of the sales row/.test(n)));
});

console.log('\nthe roll-forward');
test('LTM revenue, net income and EPS = the 10-Q LTM + this quarter - the same quarter a year earlier, exactly as printed in the 8-K', () => {
  const { ltm, info } = roll();
  assert.equal(info.status, 'ROLLED');
  assert.equal(ltm.revenue.v, 97929e6 + 25399e6 - 23993e6); assert.equal(ltm.revenue.v, 99335e6);
  assert.equal(ltm.netIncome.v, 21037e6 + 210e6 - 5152e6); assert.equal(ltm.netIncome.v, 16095e6);
  assert.equal(ltm.eps.v, 6.59);
  for (const k of ['revenue', 'netIncome', 'eps']) {
    const c = ltm[k];
    assert.equal(c.form, '8-K'); assert.equal(c.accn, '0000200406-26-000189'); assert.equal(c.filed, '2026-10-13'); assert.equal(c.periodEnd, '2026-09-27');
    assert.equal(c.rolled, true); assert.match(c.formula, /^LTM to 2026-06-28 \+ .* for Q3 2026 - .* for the same quarter a year earlier$/);
    assert.equal(c.base.periodEnd, '2026-06-28'); assert.equal(c.base.accn, '0000200406-26-000153');
    assert.ok(Math.abs((c.v - c.base.v) - (c.parts.quarter_now - c.parts.quarter_prior_year)) < 1e-6, k + ': the change in LTM is the change in the quarter');
    assert.equal(c.parts.prior_year_check.status, 'MATCH');
  }
  // the parsed release figures are the ones used
  const m = release.metrics;
  assert.equal(ltm.revenue.parts.quarter_now, m.sales.current * 1e6); assert.equal(ltm.netIncome.parts.quarter_prior_year, m.net_income.prior_year * 1e6); assert.equal(ltm.eps.parts.quarter_now, m.eps.current);
});
test('everything the release cannot give stays on the 10-Q, with its date and the reason (EBITDA, free cash flow, net debt)', () => {
  const { ltm, info } = roll();
  assert.equal(ltm.ebitda.periodEnd, '2026-06-28'); assert.equal(ltm.ebitda.v, 33677e6); assert.equal(ltm.fcf.v, 22244e6);
  assert.deepStrictEqual(info.kept.map(k => k.metric), ['EBITDA', 'free cash flow', 'net debt']);
  assert.ok(info.kept.every(k => k.as_of === '2026-06-28' && /does not contain|could not be read/.test(k.why)));
  assert.equal(info.to, '2026-09-27'); assert.equal(info.from, '2026-06-28');
});
test('a metric whose prior-year figure was NOT confirmed by the 10-Q XBRL is not rolled; the others still are', () => {
  const p = panel({ vs_prior_year: [row('sales', 25399e6, 23993e6), row('net_income', 210e6, 5152e6, 'MISMATCH'), row('eps', 0.09, 2.12)] });
  const { ltm, info } = roll(p);
  assert.equal(ltm.netIncome.v, 21037e6); assert.equal(ltm.netIncome.periodEnd, '2026-06-28');
  assert.deepStrictEqual(info.rolled.map(r => r.key), ['revenue', 'eps']);
  assert.ok(info.kept.some(k => k.metric === 'net income' && /not confirmed/.test(k.why)));
});
test('no release row, or a missing prior-year column: nothing is estimated', () => {
  const { ltm, info } = roll(panel({ vs_prior_year: [row('sales', 25399e6, null)] }));
  assert.equal(ltm.revenue.v, 97929e6); assert.equal(info.status, 'NOT_ROLLED');
  assert.ok(info.kept.some(k => /does not give both/.test(k.why)));
});
test('not rolled when the 10-Q already covers the release\'s quarter, when the release is not the next quarter, or when its figures were suppressed', () => {
  assert.equal(roll(panel({ same_quarter_as_10q: true })).ltm.revenue.v, 97929e6);
  assert.equal(roll(panel({ newer_than_data: false })).info.status, 'NOT_NEEDED');
  const far = roll(panel(), { ...OLD, revenue: { ...OLD.revenue, periodEnd: '2026-03-29' }, netIncome: { ...OLD.netIncome, periodEnd: '2026-03-29' } });
  assert.equal(far.info.status, 'NOT_ROLLED'); assert.ok(far.info.kept.some(k => /not the quarter one year before/.test(k.why)), 'a skipped quarter is caught by the prior-year check'); assert.equal(far.ltm.revenue.v, 97929e6);
  const sup = roll(panel({ suppressed: { reason: 'rows disagree', rows: ['sales'] } }));
  assert.equal(sup.info.status, 'NOT_ROLLED'); assert.equal(sup.ltm.revenue.v, 97929e6);
});
test('quarter ends: month-end calendars step by month (Jun 30 -> Sep 30), 52/53-week calendars by 91 days; a stated date wins', () => {
  assert.equal(RF.nextQuarterEnd('2026-06-30'), '2026-09-30'); assert.equal(RF.nextQuarterEnd('2026-12-31'), '2027-03-31'); assert.equal(RF.nextQuarterEnd('2026-06-28'), '2026-09-27');
  assert.equal(RF.statedQuarterEnd('for the quarter ended September 27, 2026 compared with'), '2026-09-27');
  assert.equal(RF.statedQuarterEnd('no date here'), null);
});

console.log('\nthe memo shows it');
const jnj = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'rollforward', 'jnj-deep-rolled.json'), 'utf8')); // the memo as it stood while the Q3 10-Q was not yet filed (the live memo later switched to the 10-Q)
test('frozen JNJ memo: LTM revenue / net income / EPS are on 2026-09-27 from the 8-K, EBITDA / FCF on 2026-06-28 from the 10-Q', () => {
  const rf = jnj.data.fin.rollforward, L = jnj.data.fin.ltm;
  assert.equal(rf.status, 'ROLLED');
  assert.deepStrictEqual([L.revenue.periodEnd, L.netIncome.periodEnd, L.eps.periodEnd, L.ebitda.periodEnd, L.fcf.periodEnd], ['2026-09-27', '2026-09-27', '2026-09-27', '2026-06-28', '2026-06-28']);
  assert.equal(L.revenue.v, L.revenue.base.v + L.revenue.parts.quarter_now - L.revenue.parts.quarter_prior_year);
  const vp = jnj.latest_quarter.vs_prior_year;
  assert.equal(L.revenue.parts.quarter_now, vp.find(r => r.key === 'sales').current); assert.equal(L.netIncome.parts.quarter_prior_year, vp.find(r => r.key === 'net_income').prior);
  assert.match(jnj.latest_quarter.banner, /rolled forward to 2026-09-27/);
});
test('every memo format says which date each ratio is on, and flags the figures still on the older date', () => {
  const { sanitizeSettings } = require('../lib/memo/settings'), D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), { renderHtml } = require('../lib/memo/render-html');
  const st = sanitizeSettings({}), model = sector.injectDoc(D.build(jnj, st, { prior: null }), jnj);
  const t = renderHtml(model, jnj, st).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(t, /EV \/ EBITDA \(LTM to 2026-06-28\)/); assert.match(t, /P \/ E \(LTM EPS to 2026-09-27\)/); assert.match(t, /EV \/ Revenue \(revenue to 2026-09-27; net debt to 2026-06-28 - mixed dates\)/);
  assert.match(t, /LTM basis: revenue, net income, diluted EPS are LTM to 2026-09-27/); assert.match(t, /EBITDA, free cash flow, net debt stay LTM to 2026-06-28/);
  assert.match(t, /Period used/); assert.match(t, /LTM to \d{4}-\d{2}-\d{2}/); // peers carry their own period (column renamed from "Latest filed period" in 0.7.0; now also checks the date itself)
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
