'use strict';
// 0.6.3: (1) the bull column's shareholder-yield line is replaced by dividend-per-share growth and payout from the capital allocation scorecard, same sourcing;
// (2) the summary keeps its body text at about 7 pt or larger and drops the lowest-priority line before shrinking further. Run: node test/followup.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { PDFDocument } = require('pdf-lib');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), F = require('../lib/memo/fmt');
const { renderPdf, applyDrops } = require('../lib/memo/render-pdf'), { renderHtml } = require('../lib/memo/render-html');
const { pdfText } = require('./helpers/reviewer-words');
const { sanitizeSettings } = require('../lib/memo/settings');
const st = sanitizeSettings({ firm: 'Northwind Research' });
let pass = 0, fail = 0; const test = async (n, fn) => { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const load = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', n + '.json'), 'utf8'));
const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
const build = m => sector.injectDoc(D.build(m, st, { prior: null }), m);
const SIX = ['jnj-quick', 'jpm-quick', 'xom-quick', 'pep-quick', 'aapl-quick', 'ko-quick'];
const at = (o, p) => p.replace(/\[(\d+)\]/g, '.$1').split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
(async () => {
  console.log('\n1. dividend growth and payout replace the shareholder-yield line');
  for (const n of SIX) {
    const memo = load(n), items = [...memo.evidence.bull, ...memo.evidence.bear], s0 = memo.scorecard.available && memo.scorecard.rows[0];
    await test(`${n}: no shareholder-yield line in the evidence; the dividend line comes from the scorecard row, with the same sources`, () => {
      assert.ok(!items.some(i => i.id === 'shareholder_yield' || /shareholder yield/i.test(i.text)), 'old line left');
      const d = items.find(i => i.id === 'dividend_growth_payout');
      if (!s0 || s0.dps_growth == null || s0.payout == null || s0.dps_growth === 0) return assert.ok(!d, 'line without scorecard data');
      assert.ok(d, 'dividend line present');
      assert.deepStrictEqual(d.figures.map(f => f.path), ['scorecard.rows[0].dps', 'scorecard.rows[0].dps_growth', 'scorecard.rows[0].payout']);
      for (const f of d.figures) { assert.ok(Math.abs(at(memo, f.path) * f.scale - f.value) < 1e-12, f.path); assert.ok(f.source && /^https?:/.test(f.source.url) && f.as_of === s0.end, f.path + ' source and date'); }
      assert.equal(d.figures[0].source.accn, s0.cells.dps.accn); assert.equal(d.figures[2].source.accn, (s0.cells.fcf || s0.cells.dividends).accn);
      assert.ok(d.text.includes(F.pct(Math.abs(s0.dps_growth), 1)) && d.text.includes(F.px(s0.dps)) && d.text.includes(F.pct(s0.payout, 0)) && /share of free cash flow|of free cash flow/.test(d.text));
      assert.equal(s0.dps_growth, s0.dps / memo.scorecard.rows[1].dps - 1); assert.equal(s0.payout, s0.dividends / s0.fcf);
      assert.equal((s0.dps_growth > 0 ? memo.evidence.bull : memo.evidence.bear).includes(d), true, 'bull when dividend per share grew, bear when it fell');
    });
  }
  await test('the summary\'s bull column carries the dividend line with its source link (JNJ)', () => {
    const memo = load('jnj-quick'), doc = build(memo), sb = doc.blocks.slice(0, doc.blocks.findIndex(b => b.k === 'mark')), i = sb.findIndex(b => b.k === 'h2' && /^Evidence for and against/.test(b.t)), tb = sb.slice(i).find(b => b.k === 'table');
    const cell = tb.rows.map(r => r[0]).find(c => /Dividend per share grew/.test(txt(c))); assert.ok(cell, 'bull cell');
    assert.ok(/\[S\d+/.test(txt(cell)) && JSON.stringify(cell).includes('"l":"https'), 'cell is linked'); assert.ok(!/shareholder yield/i.test(JSON.stringify(tb.rows)));
  });

  console.log('\n2. minimum body size and the drop order');
  for (const n of SIX) {
    const memo = load(n), doc = build(memo);
    await test(`${n}: the smallest body text on both summary pages is at least 7 pt (6.95 allowing rounding), on exactly two pages`, async () => {
      const r = await renderPdf(doc, memo, st, { summaryOnly: true }); assert.equal(r.pages, 2); for (const pt of r.smallPt) assert.ok(pt >= 6.95, 'small text ' + pt.toFixed(2) + ' pt');
      const m = await renderPdf(D.part(doc, 'main'), memo, st); for (const pt of m.smallPt) assert.ok(pt >= 6.95, 'main PDF ' + pt.toFixed(2));
    });
  }
  await test('applyDrops removes the lowest priority first, later items before earlier ones, keeping rows, sources and tags aligned', () => {
    const blocks = [{ k: 'table', rows: ['a', 'b', 'c', 'd'], rowSrc: [1, 2, 3, 4], drops: { 1: { prio: 3, label: 'row b' }, 3: { prio: 3, label: 'row d' }, 2: { prio: 5, label: 'row c' } } }, { k: 'p', r: ['x'], drop: { prio: 1, label: 'line x' } }];
    const a = applyDrops(blocks, 1); assert.deepStrictEqual(a.dropped, ['line x']); assert.equal(a.blocks.length, 1);
    const b = applyDrops(blocks, 3); assert.deepStrictEqual(b.dropped, ['line x', 'row d', 'row b']); assert.deepStrictEqual(b.blocks[0].rows, ['a', 'c']); assert.deepStrictEqual(b.blocks[0].rowSrc, [1, 3]);
    assert.deepStrictEqual(applyDrops(blocks, 0).dropped, []);
  });
  await test('when a page cannot hold its text at the minimum size, lines are dropped lowest priority first, the text stays at the minimum, the page says what was left out, and the other formats keep every line', async () => {
    const memo = load('jnj-quick'), doc = build(memo);
    const r = await renderPdf(doc, memo, st, { summaryOnly: true, minPt: 7.4 });
    assert.equal(r.pages, 2); assert.ok(r.dropped.length > 0, 'something dropped'); assert.equal(r.belowMin, false); for (const pt of r.smallPt) assert.ok(pt >= 7.35, 'text ' + pt.toFixed(2));
    const order = ['LTM basis line', 'evidence rules line', 'growth bar', 'segment row', 'evidence row', 'peer count line', 'second "better"', 'second "worse"', 'guidance row', 'product row'];
    const rank = l => order.findIndex(o => l.startsWith(o)); const ranks = r.dropped.map(rank); assert.ok(ranks.every(x => x >= 0), r.dropped.join(' / '));
    const prios = { 'LTM basis line': 1, 'evidence rules line': 1, 'growth bar': 2, 'segment row': 3, 'evidence row 5': 3, 'evidence row 4': 4, 'peer count line': 4, 'second "better"': 4, 'second "worse"': 5, 'guidance row': 5, 'product row': 6 };
    const pr = r.dropped.map(l => prios[Object.keys(prios).find(k => l.startsWith(k))]); assert.deepStrictEqual(pr, pr.slice().sort((a, b) => a - b), 'non-decreasing priority: ' + r.dropped.join(' / '));
    const pages = []; const src = await PDFDocument.load(r.bytes); for (let i = 0; i < 2; i++) { const d = await PDFDocument.create(); const [p] = await d.copyPages(src, [i]); d.addPage(p); pages.push(pdfText(await d.save())); }
    assert.ok(/Left out of this page to keep the text at 7.4 pt or larger/.test(pages.join(' ')), 'the page says what was left out');
    const html = renderHtml(doc, memo, st); assert.ok(/LTM figures are to|rolled forward/.test(html) && /Evidence for \(bull case\)/.test(html), 'HTML keeps the dropped lines');
    const full = await renderPdf(doc, memo, st, { summaryOnly: true }); assert.deepStrictEqual(full.dropped, [], 'nothing dropped at 7 pt for JNJ');
  });
  await test('last resort: with nothing left to drop the text goes below the minimum rather than onto a third page, and the result says so', async () => {
    const memo = load('jnj-quick'), doc = build(memo), r = await renderPdf(doc, memo, st, { summaryOnly: true, minPt: 7.8 });
    assert.equal(r.pages, 2); assert.equal(r.belowMin, true); assert.ok(r.dropped.length >= 3);
  });
  await test('the dividend-per-share and payout figures are not lost to a drop: evidence rows 1-3 are never droppable', () => {
    const doc = build(load('jnj-quick')), sb = doc.blocks.slice(0, doc.blocks.findIndex(b => b.k === 'mark')), tb = sb.slice(sb.findIndex(b => b.k === 'h2' && /^Evidence for and against/.test(b.t))).find(b => b.k === 'table');
    assert.ok(Object.keys(tb.drops || {}).every(k => Number(k) >= 3));
  });
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
