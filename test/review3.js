'use strict';
// 0.6.2 review items: (1) one set of defined terms for the shareholder yield table and the capital allocation table, (3) the P/E note, (4) no footnote
// numerals in quoted guidance and the section 4 "10-Q has superseded the release" note. (2) the patents keyword gate is in test/patents.js.
// Run: node test/review3.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), F = require('../lib/memo/fmt');
const { TERMS, DEFS } = require('../lib/memo/terms');
const G = require('../lib/memo/guidance');
const { renderHtml } = require('../lib/memo/render-html');
const { sanitizeSettings } = require('../lib/memo/settings');
const st = sanitizeSettings({});
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const load = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', n + '.json'), 'utf8'));
const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
const model = (m, mutate) => { const memo = JSON.parse(JSON.stringify(m)); if (mutate) mutate(memo); return { memo, doc: sector.injectDoc(D.build(memo, st, { prior: null }), memo) }; };
const alltext = blocks => blocks.map(b => b.k === 'table' ? b.rows.map(r => r.map(txt).join(' | ')).join('\n') + ' ' + txt(b.note) : b.k === 'ul' ? b.items.map(txt).join(' ') : b.k === 'box' ? b.title + ' ' + b.rows.map(txt).join(' ') : txt(b.r) + ' ' + (b.t || '')).join('\n');

console.log('\n1. one set of defined terms');
for (const n of ['jnj-quick', 'jnj-deep', 'pep-quick', 'xom-quick', 'ko-quick']) {
  test(`${n}: "Net debt paydown" is gone; both tables use the same debt row label, sign and values`, () => {
    const { memo, doc } = model(load(n)), all = alltext(doc.blocks);
    assert.ok(!/net debt paydown|Net debt change \(/i.test(all), 'old wording left');
    const tabs = doc.blocks.filter(b => b.k === 'table' && b.rows.some(r => txt(r[0]) === TERMS.debt_change));
    assert.ok(tabs.length >= 2, 'both tables carry "' + TERMS.debt_change + '"');
    const ys = memo.shareholder_yield.rows, sc = memo.scorecard.rows;
    for (const y of ys) { const s = sc.find(r => r.fy === y.fy); if (y.debt_change != null && s) assert.equal(s.debt_change, y.debt_change, 'FY' + y.fy + ' same figure in both tables'); }
    for (const tb of tabs) for (const lab of [TERMS.dividends]) assert.ok(tb.rows.some(r => txt(r[0]) === lab), lab + ' in both');
  });
}
test('the formula notes of both tables and the yield formula use the defined terms; the sign convention is stated once, the same way', () => {
  const { memo, doc } = model(load('jnj-quick')), all = alltext(doc.blocks);
  assert.ok(all.includes(DEFS.debt_change) && all.includes(DEFS.net_repurchases) && all.includes(DEFS.fcf));
  assert.ok(memo.shareholder_yield.formula.includes('change in total debt (borrowing is negative)'));
  assert.ok(/Defined terms \(the same as in the shareholder yield table\)/.test(all));
});
test('the summary and the evidence lines use the same wording', () => {
  const { memo, doc } = model(load('jnj-quick')), sb = doc.blocks.slice(0, doc.blocks.findIndex(b => b.k === 'mark')), all = alltext(sb);
  assert.ok(!/debt paydown|net debt/i.test(all.replace(/Net debt \/ EBITDA/g, '')), all.match(/.{20}(debt paydown|net debt).{20}/i));
  assert.ok(memo.evidence.bull.concat(memo.evidence.bear).every(i => !/net debt paydown/i.test(i.text + i.figures.map(f => f.label).join(' '))));
});
test('the debt-change figure is arithmetic on two filed year-end totals: prior - current', () => {
  const y = load('jnj-quick').shareholder_yield.rows[0]; assert.equal(y.debt_change, y.cells.debtPrior.v - y.cells.debt.v);
});

console.log('\n3. the P/E note');
const jnj = load('jnj-quick');
const peNotes = blocks => blocks.filter(b => b.k === 'p' && /^Note on P\/E/.test(txt(b.r)));
// 0.7.0: printed in the summary and section 7 only (review finding 44: the note was repeated three times)
test('JNJ: a reconciling item above 10% of reported net income -> the note appears in the summary and section 7 (peers), quoting the adjusted EPS', () => {
  const { memo, doc } = model(jnj), notes = peNotes(doc.blocks);
  assert.equal(notes.length, 2, 'notes: ' + notes.length);
  const rc = memo.latest_quarter.detail.reconciliation, big = rc.items.filter(x => Math.abs(x.value) > 0.1 * Math.abs(rc.start.value));
  assert.ok(big.length > 0);
  const eps = memo.latest_quarter.detail.adjusted.find(r => /EPS/i.test(r.label)).adjusted_current;
  for (const nn of notes) { const t = txt(nn.r); assert.ok(t.includes(F.px(eps)), 'adjusted EPS ' + F.px(eps)); assert.ok(/LTM GAAP P\/E is therefore affected/.test(t)); assert.ok(/No adjusted P\/E is computed/.test(t)); assert.ok(t.includes(big[0].label)); assert.ok(/\[F\]|8-K filed/.test(t)); }
  const sum = doc.blocks.slice(0, doc.blocks.findIndex(b => b.k === 'mark')); assert.ok(peNotes(sum).length === 1, 'once in the summary');
  const i7 = doc.blocks.findIndex(b => b.k === 'h1' && /^7\./.test(b.t)), j7 = doc.blocks.findIndex((b, k) => k > i7 && b.k === 'h1'); assert.ok(peNotes(doc.blocks.slice(i7, j7)).length === 1, 'once in section 7');
});
test('the percentage in the note is the release table\'s own: item / reported net income', () => {
  const { memo, doc } = model(jnj), rc = memo.latest_quarter.detail.reconciliation, top = rc.items.slice().sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0];
  const t = txt(peNotes(doc.blocks)[0].r); assert.ok(t.includes(`${top.label} ${F.usdm(top.value)} (${F.n0(Math.abs(top.value) / Math.abs(rc.start.value) * 100)}% of reported net income)`), t.slice(0, 300));
});
test('no note when every reconciling item is at most 10% of reported net income', () => {
  const { doc } = model(jnj, m => { const rc = m.latest_quarter.detail.reconciliation; rc.start.value = 1e6; });
  assert.equal(peNotes(doc.blocks).length, 0);
});
test('no note when the quarter is not inside the LTM earnings behind the P/E (a newer release that was not rolled forward)', () => {
  const { doc } = model(jnj, m => { m.latest_quarter.same_quarter_as_10q = false; m.data.fin.rollforward = { status: 'KEPT' }; });
  assert.equal(peNotes(doc.blocks).length, 0);
});
test('no adjusted P/E is computed: the note and the tables hold no "adjusted P/E" figure and the peer statistics are the stored ones', () => {
  const { memo, doc } = model(jnj); const all = alltext(doc.blocks);
  assert.ok(!/adjusted P\/E (of|is|=)\s*\d/i.test(all)); assert.deepStrictEqual(memo.data.val.peer_stats, jnj.data.val.peer_stats); assert.equal(memo.target.pe, jnj.target.pe);
});
test('a release without an adjusted EPS line says so instead of inventing one', () => {
  const { doc } = model(jnj, m => { m.latest_quarter.detail.adjusted = []; }); const t = txt(peNotes(doc.blocks)[0].r); assert.ok(/gives no adjusted EPS figure that could be read/.test(t));
});

console.log('\n4. guidance footnotes and the 10-Q note');
test('footnote numerals are removed from quoted guidance; real numbers are kept', () => {
  assert.equal(G.tidy('Company increases full year estimated reported sales 5 guidance to $93.7B or 5.7% at the midpoint'), 'Company increases full year estimated reported sales guidance to $93.7B or 5.7% at the midpoint');
  assert.equal(G.tidy('Core constant currency 2 EPS increased 1.5% and 2%, respectively'), 'Core constant currency EPS increased 1.5% and 2%, respectively');
  assert.equal(G.tidy('We expect net sales of 2 billion to 3 billion and growth 3 percent'), 'We expect net sales of 2 billion to 3 billion and growth 3 percent');
});
test('no quoted guidance sentence in any memo carries a footnote numeral, in the guidance section, the summary or section 4', () => {
  const dir = path.join(__dirname, 'fixtures', 'memo');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
    const memo = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')), g = memo.data.fil.guidance_vs_actual;
    for (const it of (g && g.items) || []) assert.ok(!/(sales|EPS|revenue|guidance|outlook|currency) [1-9] (guidance|EPS|outlook|growth)/i.test(it.quote), f + ': ' + it.quote.slice(0, 80));
    const { doc } = model(memo), all = alltext(doc.blocks).replace(/“[^”]*”/g, m2 => m2);
    assert.ok(!/(?:sales|currency|EPS) [1-9] (?:guidance|EPS|outlook)/.test(all), f + ' memo text');
  }
});
for (const n of ['xom-quick', 'jnj-quick', 'pep-quick', 'ko-quick']) {
  test(`${n}: section 4 says the 10-Q has superseded the release exactly when the 10-Q for that quarter is filed`, () => {
    const { memo, doc } = model(load(n)), boxes = doc.blocks.filter(b => b.k === 'box' && /SUPERSEDED/.test(b.title)), lq = memo.latest_quarter;
    if (lq && lq.same_quarter_as_10q && !lq.banner) { assert.equal(boxes.length, 1); const t = boxes[0].rows.map(txt).join(' '); assert.ok(t.includes(memo.data.fil.latest_10q.filed) && t.includes(memo.data.fil.latest_10q.period) && /supersedes the earnings release/.test(t)); }
    else assert.equal(boxes.length, 0);
  });
}
test('when only the release exists (the 10-Q is not filed) the section says the release is newer, and does not claim a 10-Q', () => {
  const { doc } = model(jnj, m => { m.latest_quarter.same_quarter_as_10q = false; m.latest_quarter.banner = 'The Q3 release is newer than the latest 10-Q; no 10-Q for the new quarter is on file yet.'; });
  assert.ok(doc.blocks.some(b => b.k === 'box' && /NEWER RESULTS/.test(b.title))); assert.ok(!doc.blocks.some(b => b.k === 'box' && /SUPERSEDED/.test(b.title)));
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
