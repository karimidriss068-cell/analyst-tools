'use strict';
// Bull / bear evidence: every figure equals the number at its `path` in the memo (x scale), carries an as-of date and a filing source;
// no price target, no forecast wording. Run: node test/cases.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const FX = path.join(__dirname, 'fixtures', 'memo');
let pass = 0, fail = 0; const test = (n, fn) => { try { fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const at = (o, p) => p.replace(/\[(\d+)\]/g, '.$1').split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
const sets = fs.readdirSync(FX).filter(f => /\.json$/.test(f)).map(f => [f.replace('.json', ''), JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'))]).filter(([, m]) => m.evidence);
console.log('\nbull and bear evidence');
test('fixtures carry evidence', () => assert.ok(sets.length >= 5, 'only ' + sets.length));
for (const [n, m] of sets) {
  const items = [...m.evidence.bull, ...m.evidence.bear];
  test(`${n}: every figure matches its table (path x scale)`, () => {
    for (const it of items) for (const f of it.figures) {
      const v = at(m, f.path);
      assert.ok(typeof v === 'number', `${it.id}: no number at ${f.path}`);
      const want = v * (f.scale == null ? 1 : f.scale);
      assert.ok(Math.abs(want - f.value) <= 1e-9 * Math.max(1, Math.abs(want)), `${it.id} ${f.path}: ${want} vs ${f.value}`);
    }
  });
  test(`${n}: every figure has an as-of date, and a filing source unless it is the quoted price`, () => {
    for (const it of items) for (const f of it.figures) {
      assert.ok(f.as_of, `${it.id}/${f.label}: no as-of`);
      assert.ok(f.source && /^https?:/.test(f.source.url || ''), `${it.id}/${f.label}: no source link`);
    }
  });
  test(`${n}: no price target or forecast wording`, () => {
    const t = items.map(i => i.text).join(' ');
    assert.ok(!/price target|target price|will (grow|rise|fall)|we expect|we forecast|forecasts? (revenue|growth)/i.test(t), t.slice(0, 120));
  });
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
