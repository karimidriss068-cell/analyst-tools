'use strict';
// Peer rules (test only, defaults unchanged): the memo shows which industry codes were searched, the default screen stays as it was, and the
// side-by-side JNJ test report (docs/peer-rules-test.md) holds the four runs and the AstraZeneca finding.
// Run: node test/peer-rules.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector');
const { sanitizeSettings } = require('../lib/memo/settings');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const st = sanitizeSettings({});
const load = n => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', n + '.json'), 'utf8'));
const text = m => JSON.stringify(sector.injectDoc(D.build(m, st, { prior: null }), m).blocks);
console.log('\npeer rules');
test('the default screen is unchanged: no widened codes unless asked', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'memo', 'stages.js'), 'utf8');
  assert.ok(/widenSics: ctx\.widenSics \|\| null/.test(src));
  assert.ok(/exactOnly = false/.test(fs.readFileSync(path.join(__dirname, '..', 'lib', 'peers.js'), 'utf8')));
});
for (const n of ['jnj-quick', 'jnj-deep', 'pep-quick', 'xom-quick']) {
  test(`${n}: the peer section says which industry codes were searched`, () => assert.ok(/[Ii]ndustry codes searched/.test(text(load(n)))));
}
test('JNJ default run searched the target code and the Med Tech codes only', () => {
  const t = text(load('jnj-deep'));
  assert.ok(/2834/.test(t)); assert.ok(!/neighbouring code, searched on request/.test(t));
});
const rep = fs.readFileSync(path.join(__dirname, '..', 'docs', 'peer-rules-test.md'), 'utf8');
test('report: four runs side by side, widened codes 2833 / 2835 / 2836 named', () => {
  for (const h of ['A - Current rules', 'B - Widened screen', 'C - Custom peers MRK, BMY, GILD', 'D - Custom peers MRK, BMY, GILD, AZN']) assert.ok(rep.includes(h), h);
  for (const c of ['2833', '2835', '2836']) assert.ok(rep.includes(c), c);
  assert.ok(/EV\/EBITDA/.test(rep) && /P\/E/.test(rep) && /EV\/Revenue/.test(rep));
});
test('report: AstraZeneca is not usable, with the reason (IFRS / 20-F, no US-GAAP facts)', () => assert.ok(/AZN: ASTRAZENECA PLC has no US-GAAP XBRL facts/.test(rep) && /IFRS\/20-F/.test(rep)));
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
