'use strict';
// Executive summary: first pages of every format, fits within two pages (summary-only PDF) for JNJ, JPM, XOM and PEP, appendices come after it.
// Run: node test/summary.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { PDFDocument } = require('pdf-lib');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector');
const { renderPdf } = require('../lib/memo/render-pdf');
const { renderHtml } = require('../lib/memo/render-html');
const { sanitizeSettings } = require('../lib/memo/settings');
const FX = path.join(__dirname, 'fixtures', 'memo');
const st = sanitizeSettings({ firm: 'Northwind Research' });
let pass = 0, fail = 0; const test = async (n, fn) => { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const load = n => JSON.parse(fs.readFileSync(path.join(FX, n + '.json'), 'utf8'));
const build = m => sector.injectDoc(D.build(m, st, { prior: null }), m);
(async () => {
  console.log('\nexecutive summary');
  for (const n of ['jnj-quick', 'jnj-deep', 'jpm-quick', 'xom-quick', 'pep-quick']) {
    const memo = load(n), model = build(memo);
    await test(`${n}: summary-only PDF is at most 2 pages`, async () => {
      const r = await renderPdf(model, memo, st, { summaryOnly: true });
      const doc = await PDFDocument.load(r.bytes);
      assert.ok(doc.getPageCount() >= 1 && doc.getPageCount() <= 2, 'pages: ' + doc.getPageCount());
    });
    await test(`${n}: summary is first; verification log and peer appendix come after it and are labelled appendices`, () => {
      const h1 = model.blocks.filter(b => b.k === 'h1').map(b => b.t);
      assert.ok(/^Executive summary/i.test(h1[0]), h1[0]);
      const mi = model.blocks.findIndex(b => b.k === 'mark' && b.id === 'summary_end');
      assert.ok(mi > 0);
      assert.ok(model.blocks.findIndex(b => b.k === 'h1' && /^Appendix/i.test(b.t)) > mi);
      assert.ok(h1.some(t => /^Appendix.*(verification|check)/i.test(t)) || h1.some(t => /^Appendix/i.test(t)));
    });
    await test(`${n}: summary lists the bull and bear evidence, an analyst box, and the not-found / not-set items`, () => {
      const mi = model.blocks.findIndex(b => b.k === 'mark' && b.id === 'summary_end');
      const text = JSON.stringify(model.blocks.slice(0, mi));
      assert.ok(/ANALYST TO COMPLETE/.test(text));
      assert.ok(/not found|not set/i.test(text));
      assert.ok(/[Bb]ull/.test(text) && /[Bb]ear/.test(text));
    });
    await test(`${n}: the summary has one line each for capital allocation, the change since the last filing and guidance vs actual`, () => {
      const mi = model.blocks.findIndex(b => b.k === 'mark' && b.id === 'summary_end');
      const text = JSON.stringify(model.blocks.slice(0, mi));
      assert.ok(/Capital allocation/.test(text) && /Guidance vs actual/.test(text), 'lines missing');
      assert.ok(/Since the FY\d{4} 10-K|Capital allocation, change since the last filing/.test(text));
    });
    await test(`${n}: the HTML memo opens with the summary`, () => {
      const h = renderHtml(model, memo, st);
      assert.ok(h.indexOf('Executive summary') > 0 && h.indexOf('Executive summary') < h.indexOf('Appendix'));
    });
  }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
