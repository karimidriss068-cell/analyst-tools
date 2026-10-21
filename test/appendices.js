'use strict';
// Main memo vs Appendices file: the verification log, the full peer appendix and the scenario model live in a separate file per format (PDF, Word, HTML);
// the Excel workbook keeps its verification sheet. Page budget for the main memo: JNJ deep <= 22, quick <= 11 (checked for JNJ, JPM, XOM and PEP).
// Run: node test/appendices.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { PDFDocument } = require('pdf-lib');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector');
const { renderPdf } = require('../lib/memo/render-pdf'), { renderHtml } = require('../lib/memo/render-html'), { renderDocx } = require('../lib/memo/render-docx'), { renderXlsx } = require('../lib/memo/render-xlsx');
const { pdfText, zipText } = require('./helpers/reviewer-words');
const { sanitizeSettings } = require('../lib/memo/settings');
const st = sanitizeSettings({ firm: 'Northwind Research' });
let pass = 0, fail = 0; const test = async (n, fn) => { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const load = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', n + '.json'), 'utf8'));
const pages = async (m, memo, o) => (await PDFDocument.load((await renderPdf(m, memo, st, o)).bytes)).getPageCount();
const LIMIT = { quick: 11, deep: 22 };
(async () => {
  console.log('\nmain memo and Appendices file');
  for (const n of ['jnj-quick', 'jnj-deep', 'jpm-quick', 'jpm-deep', 'xom-quick', 'xom-deep', 'pep-quick', 'pep-deep']) {
    const memo = load(n), full = sector.injectDoc(D.build(memo, st, { prior: null }), memo), main = D.part(full, 'main'), appx = D.part(full, 'appendices');
    await test(`${n}: main memo is at most ${LIMIT[memo.depth]} pages`, async () => { const p = await pages(main, memo); assert.ok(p <= LIMIT[memo.depth], `${p} pages`); });
    await test(`${n}: the main memo has no verification log, no peer appendix and no scenario appendix; one line says where they are`, async () => {
      const heads = main.blocks.filter(b => b.k === 'h1' || b.k === 'h2').map(b => b.t).join(' | ');
      assert.ok(!/Verification log|Every number in this memo|Appendix A - Peer comps|Appendix B - Scenario|Appendix C/.test(heads), heads.slice(0, 300));
      assert.ok(/separate Appendices file/.test(JSON.stringify(main.blocks)));
      assert.ok(!/Every number in this memo/.test(pdfText((await renderPdf(main, memo, st)).bytes)));
    });
    await test(`${n}: the Appendices file holds the verification log${memo.depth === 'deep' ? ', the full peer table and the scenario model' : ''}`, () => {
      const heads = appx.blocks.filter(b => b.k === 'h1' || b.k === 'h2').map(b => b.t).join(' | ');
      assert.ok(/Appendix C - Verification log/.test(heads) && /Every number in this memo/.test(heads));
      if (memo.depth === 'deep') assert.ok(/Appendix A - Peer comps/.test(heads));
      assert.ok(appx.blocks.length > 10);
    });
    await test(`${n}: the main memo and the Appendices file together hold every block of the full model`, () => {
      const i = full.blocks.findIndex(b => b.k === 'mark' && b.id === 'main_end'); assert.ok(i > 0);
      assert.equal(main.blocks.length + 1 + appx.blocks.length, full.blocks.length);
    });
  }
  const memo = load('jnj-deep'), full = sector.injectDoc(D.build(memo, st, { prior: null }), memo), main = D.part(full, 'main'), appx = D.part(full, 'appendices');
  await test('Word: the main file leaves out the verification log, the appendices file has it', async () => {
    const a = await zipText(await renderDocx(main, memo, st)), b = await zipText(await renderDocx(appx, memo, st));
    assert.ok(!/every number in this memo/i.test(a) && /every number in this memo/i.test(b));
  });
  await test('HTML: the main page leaves out the verification log, the appendices page has it', () => {
    assert.ok(!/Every number in this memo/.test(renderHtml(main, memo, st)) && /Every number in this memo/.test(renderHtml(appx, memo, st)));
  });
  await test('Excel keeps its Verification sheet', async () => { const x = await zipText(await renderXlsx(memo, st)); assert.ok(/Verification/.test(x)); });
  await test('the API serves appendixpdf, appendixdocx and appendixhtml; the memo page offers them', () => {
    const api = fs.readFileSync(path.join(__dirname, '..', 'api', 'memo.js'), 'utf8'), pg = fs.readFileSync(path.join(__dirname, '..', 'public', 'memo.html'), 'utf8');
    for (const f of ['appendixpdf', 'appendixdocx', 'appendixhtml']) assert.ok(api.includes(f + ':'), f);
    assert.ok(/dl-appx/.test(pg) && /appendixdocx/.test(pg));
  });
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
