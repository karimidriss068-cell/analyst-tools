'use strict';
// Nothing a user of the tool can see may mention the review that shaped it: no "director" (any case), no "Epoch", no "TD" (as a word).
//   1. every file the site serves (public/ and the API entry points)
//   2. every memo layout rendered in all four formats (HTML preview, Word, PDF, Excel) from each frozen memo
// Quoted filing passages (inside curly quotes) are exempt: they are the company's own words and must not be altered (a 10-K says "Board of Directors").
// Run: node test/no-reviewer-words.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const { sanitizeSettings } = require('../lib/memo/settings');
const D = require('../lib/memo/docmodel');
const sector = require('../lib/memo/sector');
const { renderHtml } = require('../lib/memo/render-html');
const { renderDocx } = require('../lib/memo/render-docx');
const { renderXlsx } = require('../lib/memo/render-xlsx');
const { renderPdf } = require('../lib/memo/render-pdf');

const { hits, noQuotes, stripMarkup, pdfText, zipText } = require('./helpers/reviewer-words');

let pass = 0, fail = 0; const queue = [];
const test = (n, fn) => queue.push([n, fn]);
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

test('the checker itself catches each banned word (and ignores quoted filing text)', () => {
  assert.equal(hits('Template: Director review').length, 1);
  assert.equal(hits('see the Epoch memo').length, 1);
  assert.equal(hits('the TD team').length, 1);
  assert.equal(hits('<td>cell</td> and tdata').length, 0);
  assert.equal(hits(noQuotes('He said “the Board of Directors approved” and left')).length, 0);
});
test('served files: no banned word anywhere under public/ or in api/', () => {
  const files = [...walk(path.join(root, 'public')), ...walk(path.join(root, 'api'))].filter(f => /\.(html|js|css|json|md|txt|xml|svg|yaml|yml)$/i.test(f));
  assert.ok(files.length > 20, 'looked at ' + files.length + ' files');
  const bad = files.flatMap(f => hits(fs.readFileSync(f, 'utf8')).map(h => path.relative(root, f) + ' ' + h));
  assert.deepStrictEqual(bad, []);
});
test('template names shown to the user (picker, settings, memo footer line) are neutral', () => {
  const { TEMPLATES } = require('../lib/memo/template');
  for (const [k, t] of Object.entries(TEMPLATES)) assert.deepStrictEqual(hits(k + ' ' + t.name), [], k);
  assert.equal(TEMPLATES.full.name, 'Full research memo (13 sections)');
  assert.equal(sanitizeSettings({}).template, 'full');
  assert.equal(sanitizeSettings({ template: 'director' }).template, 'full'); // an old saved name lands on the full layout, silently
});
const FX = path.join(__dirname, 'fixtures', 'memo');
for (const f of fs.readdirSync(FX).filter(x => x.endsWith('.json')).sort()) {
  for (const template of ['full', 'default', 'boutique']) {
    test(`${f.replace('.json', '')} / ${template}: HTML, Word, PDF and Excel contain no banned word`, async () => {
      const memo = JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8')), st = sanitizeSettings({ template });
      const model = sector.injectDoc(D.build(memo, st, { prior: null }), memo);
      const out = {
        html: stripMarkup(renderHtml(model, memo, st)),
        docx: await zipText(await renderDocx(model, memo, st)),
        xlsx: await zipText(await renderXlsx(memo, st)),
        pdf: pdfText((await renderPdf(model, memo, st)).bytes),
      };
      for (const [fmt, t] of Object.entries(out)) { assert.ok(t.length > 2000, fmt + ' text looks empty: ' + t.length); assert.deepStrictEqual(hits(noQuotes(t)), [], fmt); }
      if (template === 'full') for (const [fmt, t] of Object.entries(out)) assert.ok(/Template: Full research memo \(13 sections\)/.test(t.replace(/\s+/g, ' ')), fmt + ' lacks the template line');
    });
  }
}
(async () => {
  for (const [n, fn] of queue) { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message.slice(0, 600)); fail++; } }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
