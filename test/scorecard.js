'use strict';
// Capital allocation scorecard: every figure is a filed cell or arithmetic on filed cells; an untagged item is "not given", never zero.
// Run: node test/scorecard.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { buildScorecard } = require('../lib/memo/scorecard');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector');
const { sanitizeSettings } = require('../lib/memo/settings');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const load = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', n + '.json'), 'utf8'));
const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
const cell = v => ({ v, accn: '0000000000-26-000001', form: '10-K', filed: '2026-02-01', end: '2025-12-31', tag: 'T' });
console.log('\ncapital allocation scorecard (arithmetic)');
const yrs = [2025, 2024].map((fy, i) => ({ fy, end: fy + '-12-31', fcf: cell(100 - i * 10), dividends: cell(40), buybacks: cell(30), stockIssued: i ? null : cell(5), bal: { debt: cell(500 - i * 50), cash: cell(200 - i * 20) }, dilShares: cell(1000 - i * 10), dps: cell(2) }));
const sc = buildScorecard(yrs, [{ fy: 2025, acquisitions: cell(20) }, { fy: 2024, acquisitions: null }], 5);
test('net buybacks = repurchases - issuance proceeds; uses and what is left follow', () => {
  const r = sc.rows[0]; assert.equal(r.net_buybacks, 25); assert.equal(r.uses, 40 + 25 + 20); assert.equal(r.fcf_after_uses, 100 - 85);
});
test('change in total debt (borrowing is negative) = debt a year earlier - debt now, the same definition as the yield table', () => assert.equal(sc.rows[0].debt_change, 450 - 500));
test('share change and payout', () => { assert.ok(Math.abs(sc.rows[0].shares_change - (1000 / 990 - 1)) < 1e-12); assert.equal(sc.rows[0].payout, 0.4); });
test('an untagged acquisition figure is not given and not treated as zero; no total is computed', () => {
  const r = sc.rows[1]; assert.equal(r.acquisitions, null); assert.equal(r.uses, null); assert.equal(r.fcf_after_uses, null); assert.ok(/not tagged/.test(r.why.acquisitions));
});
test('payout is not given when free cash flow is not positive', () => {
  const s2 = buildScorecard([{ ...yrs[0], fcf: cell(-5) }], [], 5); assert.equal(s2.rows[0].payout, null); assert.ok(s2.rows[0].why.payout);
});
console.log('\nscorecard in the real memos');
const st = sanitizeSettings({});
for (const n of ['jnj-quick', 'jnj-deep', 'pep-quick', 'xom-quick', 'ko-quick']) {
  const memo = load(n), s = memo.scorecard;
  test(`${n}: five fiscal years, each figure traces to a cell with an accession, and recomputes`, () => {
    assert.ok(s.available && s.rows.length === 5, 'rows ' + (s.rows || []).length);
    for (const r of s.rows) {
      if (r.fcf != null) assert.ok(r.cells.fcf && r.cells.fcf.accn && r.cells.fcf.v === r.fcf);
      if (r.dividends != null) assert.ok(r.cells.dividends.accn && r.cells.dividends.v === r.dividends);
      if (r.payout != null) assert.ok(Math.abs(r.payout - r.dividends / r.fcf) < 1e-12);
      if (r.uses != null) assert.ok(Math.abs(r.fcf_after_uses - (r.fcf - r.uses)) < 1e-3);
      if (r.debt_change != null) assert.ok(Math.abs(r.debt_change - (r.cells.debtPrior.v - r.cells.debt.v)) < 1e-3);
      if (r.shares_change != null) assert.ok(Math.abs(r.shares_change - (r.cells.shares.v / r.cells.sharesPrior.v - 1)) < 1e-12);
    }
  });
  test(`${n}: the memo shows the scorecard table and the stacked chart, within the main memo, tagged [F]`, () => {
    const model = D.part(sector.injectDoc(D.build(memo, st, { prior: null }), memo), 'main');
    const i = model.blocks.findIndex(b => b.k === 'h2' && /Capital allocation scorecard/.test(b.t)); assert.ok(i > 0);
    const tb = model.blocks.slice(i).find(b => b.k === 'table'); assert.ok(tb && tb.head.length >= 6);
    assert.ok(tb.rows.filter(r => r.length).every(r => /\[F\]|^$/.test(txt(r[r.length - 1])) || /^Source/.test(txt(r[0]))));
    // 0.7.0: the chart is printed once in the main memo, in the executive summary; section 6 refers to it (review finding 44: no repeated chart)
    assert.equal(model.blocks.filter(b => b.k === 'chart' && b.type === 'stack').length, 1); assert.ok(model.blocks.findIndex(b => b.k === 'chart' && b.type === 'stack') < i);
    assert.ok(model.blocks.slice(i, i + 10).some(b => b.k === 'p' && /chart of these uses, year by year, is in the executive summary/.test(txt(b.r))));
    const dv = tb.rows.find(r => /^Dividends paid/.test(txt(r[0])));
    memo.scorecard.rows.slice().reverse().forEach((r, k) => { if (r.dividends != null) assert.ok(txt(dv[k + 1]).replace(/,/g, '') === String(Math.round(r.dividends / 1e6)), `${r.fy}: ${txt(dv[k + 1])}`); });
  });
}
test('PEP: acquisitions are not tagged, so the table says "not given" for them, not 0', () => {
  const memo = load('pep-quick'); const model = D.part(sector.injectDoc(D.build(memo, st, { prior: null }), memo), 'main');
  const tb = model.blocks.find(b => b.k === 'table' && (b.rows || []).some(r => /^Acquisitions, net of cash/.test(txt(r[0]))));
  const row = tb.rows.find(r => /^Acquisitions, net of cash/.test(txt(r[0]))); assert.ok(row.slice(1, 6).every(c => /not given/.test(txt(c))), row.map(txt).join('|'));
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
