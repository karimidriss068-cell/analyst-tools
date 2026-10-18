'use strict';
// Phase 4: the generated files themselves are checked, not just the document model.
//   .docx  unzipped; every part is well-formed XML; every number in the body text carries [F]/[E]/[O]
//   .pdf   loads, has pages, starts with %PDF
//   .xlsx  loads; the Memo sheet has a Tag for every row that holds a number; Verification has a Tag column
//   .html  every number in the rendered DOM text carries a tag; 13 numbered sections
// Run: node test/render-validate.js [--keep DIR]   (--keep writes the generated files so they can be inspected)
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');
const ExcelJS = require('exceljs');
const { PDFDocument } = require('pdf-lib');
const { sanitizeSettings } = require('../lib/memo/settings');
const D = require('../lib/memo/docmodel');
const sector = require('../lib/memo/sector');
const TC = require('../lib/memo/tagcheck');
const { renderDocx } = require('../lib/memo/render-docx');
const { renderPdf } = require('../lib/memo/render-pdf');
const { renderXlsx } = require('../lib/memo/render-xlsx');
const { renderHtml } = require('../lib/memo/render-html');

const keepIdx = process.argv.indexOf('--keep');
const keep = keepIdx > 0 ? process.argv[keepIdx + 1] : null;
if (keep) fs.mkdirSync(keep, { recursive: true });

// Minimal well-formedness check: tags nest and close, attributes are quoted, entities are known, no stray '<' or '&'.
function wellFormed(xml, name) {
  const s = String(xml).replace(/^﻿/, '');
  const stack = [];
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([A-Za-z_][\w:.-]*)\s*>|<([A-Za-z_][\w:.-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g;
  let last = 0, m, depth0 = 0;
  const textBetween = t => {
    if (/</.test(t)) throw new Error(`${name}: stray '<' in text near "${t.slice(0, 60)}"`);
    const bad = t.match(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/);
    if (bad) throw new Error(`${name}: bad entity near "${t.slice(Math.max(0, bad.index - 20), bad.index + 20)}"`);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(t)) throw new Error(`${name}: control character in text`);
  };
  while ((m = re.exec(s))) {
    const between = s.slice(last, m.index);
    if (stack.length === 0 && between.trim()) throw new Error(`${name}: text outside the root element`);
    textBetween(between);
    last = re.lastIndex;
    if (m[1]) { const top = stack.pop(); if (top !== m[1]) throw new Error(`${name}: </${m[1]}> closes <${top}>`); if (!stack.length) depth0++; }
    else if (m[2] && !m[4]) stack.push(m[2]);
    else if (m[2] && m[4] && !stack.length) depth0++;
  }
  textBetween(s.slice(last));
  if (stack.length) throw new Error(`${name}: unclosed <${stack[stack.length - 1]}>`);
  if (depth0 !== 1) throw new Error(`${name}: expected one root element, found ${depth0}`);
}

const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d)).replace(/&amp;/g, '&');
const wText = frag => unesc((frag.match(/<w:t(?:\s[^>]*)?>[\s\S]*?<\/w:t>/g) || []).map(x => x.replace(/<[^>]+>/g, '')).join(''));

let pass = 0, fail = 0;
const results = [];
async function test(name, fn) {
  try { const info = await fn(); console.log('  PASS', name, info ? '- ' + info : ''); pass++; results.push({ name, ok: true, info }); }
  catch (e) { console.error('  FAIL', name, '-', e.message); fail++; results.push({ name, ok: false, info: e.message }); }
}

(async () => {
  const FX = path.join(__dirname, 'fixtures', 'memo');
  const files = fs.readdirSync(FX).filter(f => f.endsWith('.json')).sort();
  // the XML checker must itself reject broken XML
  await test('well-formedness checker rejects unclosed, mismatched and bad-entity XML', () => {
    for (const bad of ['<a><b></a>', '<a>', '<a>x & y</a>', '<a b=1/>', '<a/><b/>']) assert.throws(() => wellFormed(bad, 'bad'), undefined, bad);
    wellFormed('<?xml version="1.0"?><a x="1"><b/>text &amp; more</a>', 'good');
  });
  const settings = sanitizeSettings({ firm: 'Northwind Research' });
  // the frozen memos (no user input: empty forward DCF) and the same memos after the user typed assumptions (all three scenarios / base case only)
  const { withUser, FULL, BASE_ONLY } = require('./helpers/with-user');
  const entries = files.map(f => [f.replace(/\.json$/, ''), JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'))]);
  for (const [nm, user, tag] of [['jnj-deep', FULL, 'full-inputs'], ['jnj-deep', BASE_ONLY, 'base-only'], ['xom-quick', FULL, 'full-inputs'], ['wmt-quick', BASE_ONLY, 'base-only']]) {
    const e = entries.find(x => x[0] === nm); if (e) entries.push([`${nm}+${tag}`, withUser(e[1], user)]);
  }
  for (const [base, memo] of entries) {
    const model = sector.injectDoc(D.build(memo, settings, { prior: null }), memo);

    await test(`${base}.docx: unzips, every part is well-formed XML, numbers are tagged in the body`, async () => {
      const buf = await renderDocx(model, memo, settings);
      if (keep) fs.writeFileSync(path.join(keep, base + '.docx'), buf);
      assert.equal(buf.slice(0, 2).toString(), 'PK', 'not a zip');
      const zip = await JSZip.loadAsync(buf);
      const names = Object.keys(zip.files).filter(n => !zip.files[n].dir);
      for (const need of ['[Content_Types].xml', '_rels/.rels', 'word/document.xml', 'word/styles.xml']) assert.ok(names.includes(need), 'missing part ' + need);
      let parts = 0;
      for (const n of names) {
        if (!/\.(xml|rels)$/.test(n)) continue;
        wellFormed(await zip.file(n).async('string'), n); parts++;
      }
      // rels targets exist
      const rels = await zip.file('word/_rels/document.xml.rels').async('string');
      for (const t of rels.match(/Target="[^"#]+"/g) || []) { const tg = t.slice(8, -1); if (!/^https?:/.test(tg)) assert.ok(names.includes('word/' + tg) || names.includes(tg), 'dangling relationship ' + tg); }
      const doc = await zip.file('word/document.xml').async('string');
      // body paragraphs outside tables, and table rows (header rows are marked w:tblHeader)
      const noTbl = doc.replace(/<w:tbl>[\s\S]*?<\/w:tbl>/g, ' ');
      const bad = [];
      for (const p of noTbl.match(/<w:p[ >][\s\S]*?<\/w:p>/g) || []) { const t = wText(p); if (TC.hasNumber(t) && !/\[(F|E|O)\]/.test(t)) bad.push(t.slice(0, 90)); }
      for (const tr of doc.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) || []) {
        if (/<w:tblHeader/.test(tr)) continue;
        const t = (tr.match(/<w:tc>[\s\S]*?<\/w:tc>/g) || []).map(wText).join(' | ');
        if (TC.hasNumber(t) && !/\[(F|E|O)\]/.test(t)) bad.push('row: ' + t.slice(0, 90));
      }
      // allowed untagged: the footer/legal lines and the page chrome are in header/footer parts, not document.xml
      assert.equal(bad.length, 0, `${bad.length} untagged number(s) in document.xml, e.g. ` + bad.slice(0, 3).join(' || '));
      return `${parts} XML parts valid, ${(buf.length / 1024).toFixed(0)} KB`;
    });

    await test(`${base}.pdf: loads, has pages`, async () => {
      const r = await renderPdf(model, memo, settings);
      const bytes = Buffer.from(r.bytes);
      if (keep) fs.writeFileSync(path.join(keep, base + '.pdf'), bytes);
      assert.equal(bytes.slice(0, 5).toString(), '%PDF-');
      const doc = await PDFDocument.load(bytes);
      assert.ok(doc.getPageCount() >= 5, 'too few pages: ' + doc.getPageCount());
      assert.equal(doc.getPageCount(), r.pages);
      return `${doc.getPageCount()} pages`;
    });

    await test(`${base}.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column`, async () => {
      const buf = await renderXlsx(memo, settings);
      if (keep) fs.writeFileSync(path.join(keep, base + '.xlsx'), buf);
      const zip = await JSZip.loadAsync(buf);
      for (const n of Object.keys(zip.files)) if (/\.(xml|rels)$/.test(n)) wellFormed(await zip.file(n).async('string'), n);
      const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
      const names = wb.worksheets.map(w => w.name);
      assert.ok(names.includes('Memo') && names.includes('Verification') && names.includes('Cover'), 'sheets: ' + names.join(','));
      const ms = wb.getWorksheet('Memo');
      let numeric = 0, untagged = [];
      ms.eachRow((row, i) => {
        if (i < 5) return;
        const kind = String(row.getCell(2).value || ''), content = String(row.getCell(3).value && row.getCell(3).value.text || row.getCell(3).value || ''), tag = String(row.getCell(4).value || '');
        if (['Section', 'Heading', 'Table header', 'Sources', 'Not found', 'Analyst prompt', 'CONTENT', 'PARTIAL', 'NOT_FOUND', ''].includes(kind)) return; // last three: the section-status list
        if (!TC.hasNumber(content)) return;
        if (/^(Section status)/.test(String(row.getCell(1).value))) return;
        numeric++;
        if (!/^[FEO]$/.test(tag)) untagged.push(kind + ': ' + content.slice(0, 80));
      });
      assert.ok(numeric > 40, 'Memo sheet looks empty: ' + numeric);
      assert.equal(untagged.length, 0, untagged.length + ' untagged rows, e.g. ' + untagged.slice(0, 3).join(' || '));
      const vs = wb.getWorksheet('Verification');
      assert.equal(String(vs.getRow(6).getCell(8).value), 'Tag');
      return `sheets: ${names.join(', ')}; ${numeric} numeric rows tagged`;
    });

    await test(`${base}.html: 13 numbered sections and every number in the rendered text is tagged`, () => {
      const html = renderHtml(model, memo, settings);
      if (keep) fs.writeFileSync(path.join(keep, base + '.html'), html);
      assert.ok(!/<script/i.test(html), 'no script');
      const h1 = (html.match(/<h1>(\d+)\. /g) || []).map(x => parseInt(x.slice(4), 10)).slice(0, 13);
      assert.deepStrictEqual(h1, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
      const main = html.split('<h1 id="section-status">')[0];
      const bad = [];
      const strip = s => unesc(s.replace(/<\/(td|th|li|p|span)>/g, ' ').replace(/<[^>]+>/g, ''));
      for (const m of main.matchAll(/<(p|li|tr|figcaption|h2|div class="tile")[^>]*>([\s\S]*?)<\/\1>/g)) {
        const t = strip(m[2]);
        if (m[1] === 'tr' && /<th/.test(m[2])) continue;
        if (TC.hasNumber(t) && !/\[(F|E|O)\]/.test(t)) bad.push(m[1] + ': ' + t.slice(0, 90));
      }
      assert.equal(bad.length, 0, bad.length + ' untagged, e.g. ' + bad.slice(0, 3).join(' || '));
      return `${(html.length / 1024).toFixed(0)} KB`;
    });
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  if (keep) fs.writeFileSync(path.join(keep, 'render-validate-results.json'), JSON.stringify(results, null, 1));
  process.exit(fail ? 1 : 0);
})();
