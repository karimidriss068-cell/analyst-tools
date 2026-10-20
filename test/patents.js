'use strict';
// Patents, loss of exclusivity and the products they touch: JNJ's FY2025 10-K (saved inline-XBRL document) and its own product table.
// Every sentence is verbatim, with the Item it sits under; a product's revenue is the filing's table; an expiry is shown only if the sentence states one.
// Run: node test/patents.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const D = require('../lib/memo/doc'), Seg = require('../lib/memo/segments'), Drv = require('../lib/memo/drivers');
const P = require('../lib/memo/patents');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const html = fs.readFileSync(path.join(__dirname, 'fixtures', 'jnj', '10k', 'main.htm'), 'utf8');
const text = D.textOf({ html, ok: true }), flat = text.replace(/\s+/g, ' ');
const bd = Seg.revenueBreakdown(html, '2025-12-28'), c = Drv.contributions(bd, Drv.memberLabels(html));
const table = (c.groups.product || []).map(r => ({ label: r.label, current: r.current, prior: r.prior, growth: r.growth, share: r.share }));
const R = P.extractPatents(text, table);

test('passages come from Item 1, Item 1A and Item 7, each a verbatim sentence of the 10-K', () => {
  assert.deepStrictEqual(R.found_sections.sort(), ['Item 1. Business', 'Item 1A. Risk Factors', "Item 7. Management's Discussion and Analysis"].sort());
  assert.ok(R.passages.length >= 15, 'found ' + R.passages.length);
  for (const x of R.passages) assert.ok(flat.includes(x.sentence), 'not verbatim: ' + x.sentence.slice(0, 80));
});
test('STELARA: named in the biosimilar passages; its revenue is the product table\'s ($6.1B FY2025, -41%); no expiry year is stated, so the memo says so', () => {
  const s = R.products.find(p => p.label === 'STELARA');
  assert.ok(s, 'STELARA listed');
  assert.equal(s.current, table.find(p => p.label === 'STELARA').current); assert.ok(s.current > 6e9 && s.current < 6.2e9);
  assert.ok(s.growth < -0.4);
  assert.ok(s.quotes.length >= 1 && s.quotes.every(q => /STELARA/.test(q.sentence) && flat.includes(q.sentence)));
  assert.equal(s.expiry_stated, false); assert.deepStrictEqual(s.expiry_years, []);
});
test('TREMFYA: the filing states an expiry (composition patent family projected to expire in the U.S. in 2031) and that sentence is the quote', () => {
  const t = R.products.find(p => p.label === 'TREMFYA');
  assert.ok(t && t.expiry_stated); assert.deepStrictEqual(t.expiry_years, ['2031']);
  assert.match(t.expiry_quote.sentence, /TREMFYA.*expire.*2031/); assert.equal(t.expiry_quote.section, 'Item 1. Business');
});
test('a product the filing names but its product table does not carry (ZYTIGA) is listed without a revenue figure, not with a guessed one', () => {
  const z = R.products.find(p => p.label === 'ZYTIGA');
  assert.ok(z && z.not_in_table === true); assert.strictEqual(z.current, null); assert.strictEqual(z.generic_name, 'abiraterone acetate');
});
test('categories and merged rows of the product table are never matched as products ("OTHER", "GENERAL", "A / B")', () => {
  assert.ok(!R.products.some(p => /^(OTHER|GENERAL|ADVANCED)$/i.test(p.label) || /\//.test(p.label)));
  const fake = P.extractPatents('Item 1. Business ' + 'x '.repeat(900) + 'The Company lost patent exclusivity for OTHER products in 2027 and generic competition followed in the market. Item 1A. Risk Factors', [{ label: 'OTHER', current: 1, prior: 1, growth: 0, share: 0 }]);
  assert.ok(!fake.products.some(p => p.label === 'OTHER'));
});
test('nothing is invented: a document with no patent language gives no passage and no product', () => {
  const none = P.extractPatents('Item 1. Business ' + 'The Company makes widgets and sells them. '.repeat(120) + ' Item 1A. Risk Factors ' + 'Weather may affect sales of widgets. '.repeat(100) + ' Item 1B. Unresolved', table);
  assert.deepStrictEqual(none.passages, []); assert.deepStrictEqual(none.products, []);
});
test('the frozen JNJ memo carries the same table and the memo prints it with "not stated in the filing" where no expiry is given', () => {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', 'jnj-deep.json'), 'utf8'));
  const pt = m.data.moat.drivers.patents;
  assert.ok(pt && pt.products.find(p => p.label === 'STELARA'));
  const { sanitizeSettings } = require('../lib/memo/settings'), DM = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), { renderHtml } = require('../lib/memo/render-html');
  const st = sanitizeSettings({}), model = sector.injectDoc(DM.build(m, st, { prior: null }), m);
  const t = renderHtml(model, m, st).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.match(t, /Patents, loss of exclusivity and the products they touch/); assert.match(t, /STELARA .*6,078 .*not stated in the filing/); assert.match(t, /TREMFYA .*2031 \(quoted below\)/);
  assert.match(t, /ZYTIGA \(abiraterone acetate\) not in the filing's product table/);
  assert.match(t, /Item 1A\. Risk Factors - the company's own words/); assert.match(t, /Replacement revenue: which products and launches offset/);
});
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
