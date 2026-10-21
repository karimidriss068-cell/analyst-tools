'use strict';
// "What changed since the last filing": metrics against the prior 10-K at the same fiscal-year-end basis, and the risk-factor headings added / removed,
// quoted with no interpretation; "not comparable" with the reason when the two filings cannot be matched reliably.
// Run: node test/changed.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector');
const { sanitizeSettings } = require('../lib/memo/settings');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const load = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', n + '.json'), 'utf8'));
const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
const st = sanitizeSettings({});
const sec = n => { const memo = load(n), model = D.part(sector.injectDoc(D.build(memo, st, { prior: null }), memo), 'main'); const i = model.blocks.findIndex(b => b.k === 'h2' && /What changed since the last filing/.test(b.t)); const j = model.blocks.findIndex((b, k) => k > i && (b.k === 'h1' || (b.k === 'h2' && !/What changed/.test(b.t)))); return { memo, blocks: model.blocks.slice(i, j < 0 ? undefined : j) }; };
console.log('\nwhat changed since the last filing');
for (const n of ['jnj-quick', 'jnj-deep', 'pep-quick', 'ko-quick', 'xom-quick', 'jpm-quick']) {
  test(`${n}: each metric row equals the two fiscal-year cells and the stated change`, () => {
    const { memo, blocks } = sec(n), tb = blocks.find(b => b.k === 'table'), [cur, prv] = memo.data.fin.years;
    assert.ok(tb); const k = cur.revenue ? 'revenue' : 'netIncome', rev = tb.rows.find(r => txt(r[0]) === (k === 'revenue' ? 'Revenue' : 'Net income'));
    assert.ok(rev, 'row for ' + k); const dd = cur[k].v / prv[k].v - 1;
    assert.equal(txt(rev[1]).replace(/,/g, ''), String(Math.round(prv[k].v / 1e6))); assert.equal(txt(rev[2]).replace(/,/g, ''), String(Math.round(cur[k].v / 1e6)));
    assert.equal(txt(rev[3]), (dd >= 0 ? '+' : '') + (dd * 100).toFixed(1) + '%');
    assert.ok(/FY\d{4} \(\d{4}-\d{2}-\d{2}\)/.test(tb.head[1]) && /FY\d{4} \(\d{4}-\d{2}-\d{2}\)/.test(tb.head[2]), 'both columns carry their as-of dates');
  });
  test(`${n}: risk factors are compared with quoted headings, or shown as "not comparable" with a reason`, () => {
    const { memo, blocks } = sec(n), y = memo.data.rk.filing_yoy, all = blocks.map(b => b.k === 'ul' ? b.items.map(txt).join(' ') : txt(b.r)).join(' ');
    if (!y || !y.ok) return assert.ok(/NOT_COMPARABLE\] Risk-factor comparison[^]*not comparable: /.test(all));
    const rh = y.risk_headings, nP = rh.same_count + rh.modified.length + rh.removed.length, nC = rh.same_count + rh.modified.length + rh.added.length;
    if (Math.min(nP, nC) < 5 || (rh.added.length + rh.removed.length) / Math.max(1, nP + nC) > 0.3) return assert.ok(/not comparable: /.test(all));
    assert.ok(all.includes(`${rh.same_count} unchanged, ${rh.modified.length} reworded, ${rh.added.length} added, ${rh.removed.length} removed`));
    for (const h of rh.added.slice(0, 2)) assert.ok(all.includes(h.slice(0, 80)), 'added heading quoted');
    assert.ok(!/important|significant|concerning|worse|better|improv/i.test(all.replace(/“[^”]*”/g, ' ')), 'no interpretation outside the quotes');
  });
}
test('JPM: only one 10-K in the filing list, so risk factors are "not comparable" and the reason is given', () => assert.ok(/not comparable: Only one 10-K/i.test(sec('jpm-quick').blocks.map(b => txt(b.r)).join(' '))));
test('JNJ: 19 headings unchanged, 1 reworded, quoted both ways', () => { const { blocks } = sec('jnj-quick'); const all = blocks.map(b => b.k === 'ul' ? b.items.map(txt).join(' ') : txt(b.r)).join(' '); assert.ok(/19 unchanged, 1 reworded, 0 added, 0 removed/.test(all) && /→/.test(all)); });
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
