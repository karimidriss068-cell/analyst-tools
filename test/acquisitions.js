'use strict';
// Acquisition history (lib/memo/acquisitions.js) on real JNJ and ABBV inputs: the 10-K inline XBRL acquisition facts, yearly totals and
// 8-K Item 2.01 filings with the filing's own completion sentence. Fixtures: scripts/make-acq-fixture.js.
// Run: node test/acquisitions.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const A = require('../lib/memo/acquisitions');
const { stripHtml } = require('../lib/text');
const FX = path.join(__dirname, 'fixtures', 'acquisitions');
const dir = t => path.join(FX, t);
const ix = t => fs.readFileSync(path.join(dir(t), 'tenk-ix.html'), 'utf8');
const rowsOf = t => JSON.parse(fs.readFileSync(path.join(dir(t), 'rows.json'), 'utf8'));
const TODAY = '2026-10-15';
let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); console.log('  PASS', name); pass++; } catch (e) { console.error('  FAIL', name, '-', e.message); fail++; } };
const bn = v => Math.round(v / 1e8) / 10; // USD -> billions, one decimal

(async () => {
  await test('JNJ 10-K: per-acquisition facts name the acquired businesses with consideration, basis, tag and date', () => {
    const d = A.dealsFromFacts(ix('JNJ'));
    const shock = d.find(x => /Shockwave/i.test(x.name));
    assert.ok(shock, d.map(x => x.name).join(', '));
    assert.equal(bn(shock.consideration.value), 12.6);
    assert.ok(shock.consideration.basis && /BusinessCombination|Payments|BusinessAcquisition/.test(shock.consideration.tag));
    assert.match(shock.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(d.length >= 3 && d.every(x => x.consideration || x.goodwill || x.intangibles), 'every row has at least one filed figure');
    assert.deepStrictEqual(d.map(x => (x.consideration ? x.consideration.value : 0)), d.map(x => (x.consideration ? x.consideration.value : 0)).sort((a, b) => b - a), 'largest first');
  });
  await test('ABBV 10-K: a second acquirer (ImmunoGen, Cerevel) read the same way', () => {
    const d = A.dealsFromFacts(ix('ABBV'));
    assert.ok(d.some(x => /Immuno\s?Gen/i.test(x.name) && bn(x.consideration.value) === 9.8), d.map(x => x.name).join(', '));
    assert.ok(d.some(x => /Cerevel/i.test(x.name) && bn(x.consideration.value) === 8.7));
  });
  await test('yearly totals: JNJ cash paid for acquisitions is 17.5B (FY2025) and 15.1B (FY2024) with the element named', () => {
    const y = A.yearlyTotals(ix('JNJ'));
    assert.deepStrictEqual(y.ends.slice(0, 2), ['2025-12-28', '2024-12-29']);
    assert.equal(bn(y.payments.values[0]), 17.5);
    assert.equal(bn(y.payments.values[1]), 15.1);
    // the cash-flow statement figure (in millions) wins over the rounded "$17.5 billion" of the acquisitions note, so every section agrees
    assert.deepStrictEqual(y.payments.values.slice(0, 2), [17541e6, 15146e6]);
    assert.match(y.payments.tag, /PaymentsToAcquireBusinesses/);
  });
  await test('8-K Item 2.01 list: JNJ has two completions in the five-year window; each row carries its accession and date', () => {
    const r = rowsOf('JNJ'), l = A.list8K201(r.rows, TODAY, 5);
    assert.deepStrictEqual(l.list.map(x => x.filed), ['2023-08-25', '2022-12-22']);
    assert.ok(l.list.every(x => /^\d{10}-\d{2}-\d{6}$/.test(x.accession) && /(^|,)2\.01(,|$)/.test(x.items)));
  });
  await test('8-K Item 2.01 list: ABBV\'s only 2.01 filings are from 2020, outside the window, so the list is empty and says why', async () => {
    const r = rowsOf('ABBV');
    const out = await A.buildAcquisitions({ html: ix('ABBV'), rows: r.rows, today: TODAY, docUrl: () => 'x', fetchText: null });
    assert.equal(out.eightk.list.length, 0);
    assert.ok(out.gaps.some(g => /no 8-K with Item 2\.01/.test(g)), out.gaps.join(' | '));
    assert.ok(out.deals.length >= 3, 'still has the 10-K deals');
  });
  await test('the completion sentence is quoted verbatim from the real 8-K (JNJ / Abiomed tender offer, 2022-12-22)', () => {
    const f = fs.readdirSync(dir('JNJ')).find(n => /0001193125-22-311072/.test(n));
    const html = fs.readFileSync(path.join(dir('JNJ'), f), 'utf8');
    const s = A.completionSentence(html);
    assert.ok(s && /(accepted for payment|complet)/i.test(s) && /Shares|Abiomed/i.test(s), String(s));
    assert.ok(stripHtml(html).replace(/\s+/g, ' ').includes(s), 'must be a verbatim substring of the filing text');
    assert.ok(s.length >= 60 && s.length <= 600);
  });
  await test('ABBV real 8-K (Allergan, 2020): sentence is verbatim too', () => {
    const f = fs.readdirSync(dir('ABBV')).filter(n => /^8k-/.test(n));
    const found = f.map(n => A.completionSentence(fs.readFileSync(path.join(dir('ABBV'), n), 'utf8'))).filter(Boolean);
    assert.ok(found.length >= 1 && found.some(s => /Allergan/i.test(s)), JSON.stringify(found));
  });
  await test('buildAcquisitions fetches each Item 2.01 8-K (stubbed from the real documents) and attaches the sentence; a failed fetch is recorded, not fatal', async () => {
    const r = rowsOf('JNJ');
    const out = await A.buildAcquisitions({
      html: ix('JNJ'), rows: r.rows, today: TODAY, docUrl: (a, d) => `https://www.sec.gov/Archives/edgar/data/200406/${a.replace(/-/g, '')}/${d}`,
      fetchText: async url => {
        const accn = (/\/(\d{18})\//.exec(url) || [])[1];
        const file = fs.readdirSync(dir('JNJ')).find(n => accn && n.includes(accn.slice(0, 10) + '-' + accn.slice(10, 12) + '-' + accn.slice(12)));
        if (!file) throw new Error('HTTP 404');
        return fs.readFileSync(path.join(dir('JNJ'), file), 'utf8');
      },
    });
    assert.equal(out.eightk.list.length, 2);
    const withSentence = out.eightk.list.filter(x => x.sentence);
    assert.ok(withSentence.length >= 1, 'at least one sentence quoted');
    for (const it of out.eightk.list) assert.ok(it.sentence || it.sentence_error || it.sentence === null);
  });
  await test('nothing is invented: a document with no acquisition facts and no 2.01 filings yields empty lists and three reasons', async () => {
    const out = await A.buildAcquisitions({ html: '<html></html>', rows: [], today: TODAY, docUrl: () => 'x' });
    assert.deepStrictEqual([out.deals.length, out.eightk.list.length, out.yearly.payments], [0, 0, null]);
    assert.equal(out.gaps.length, 3);
  });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
