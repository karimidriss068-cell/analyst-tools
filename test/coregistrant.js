'use strict';
// Co-registrant merging (lib/sec.js) on real SEC records: Prologis (PLD) files one combined 10-Q for Prologis, Inc. and Prologis, L.P.;
// SEC lists the newest period under the co-registrant's CIK only. Realty Income (O) is the negative case. Fixtures: scripts/make-coreg-fixture.js.
// Run: node test/coregistrant.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const FX = path.join(__dirname, 'fixtures', 'coregistrant');
const read = n => fs.readFileSync(path.join(FX, n), 'utf8');
const json = n => JSON.parse(read(n));
const meta = json('meta.json');
const DOCS = {};
for (const t of ['PLD', 'O']) {
  DOCS[`https://data.sec.gov/api/xbrl/companyfacts/CIK${meta[t].cik}.json`] = json(`${t}-facts.json`);
  DOCS[`https://data.sec.gov/submissions/CIK${meta[t].cik}.json`] = json(`${t}-submissions.json`);
  DOCS[`https://www.sec.gov/Archives/edgar/data/${Number(meta[t].cik)}/${meta[t].accession.replace(/-/g, '')}/${meta[t].accession}-index.htm`] = read(`${t}-index.html`);
  for (const c of meta[t].co_registrants) DOCS[`https://data.sec.gov/api/xbrl/companyfacts/CIK${c}.json`] = json(`${t}-co-${c}-facts.json`);
}
let requests = [];
global.fetch = async url => {
  requests.push(url);
  const d = DOCS[url];
  if (d === undefined) return { ok: false, status: 404, json: async () => ({}), text: async () => '' };
  return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(d)), text: async () => (typeof d === 'string' ? d : JSON.stringify(d)) };
};
const fresh = () => { for (const k of Object.keys(require.cache)) if (/\/lib\/sec\.js$/.test(k)) delete require.cache[k]; requests = []; return require('../lib/sec'); };
const lastEnd = f => { let m = ''; for (const t of Object.values((f.facts || {})['us-gaap'] || {})) for (const u of Object.values(t.units || {})) for (const o of u) if (o.end > m) m = o.end; return m; };
const accns = f => { const s = new Set(); for (const t of Object.values(f.facts['us-gaap'])) for (const u of Object.values(t.units)) for (const o of u) s.add(o.accn); return s; };

let pass = 0, fail = 0;
const test = async (name, fn) => { try { await fn(); console.log('  PASS', name); pass++; } catch (e) { console.error('  FAIL', name, '-', e.message); fail++; } };
(async () => {
  const pld = meta.PLD;
  await test('PLD: the ticker\'s own facts stop a quarter early (the latest 10-Q is missing from them)', () => {
    const own = json('PLD-facts.json');
    assert.ok(!accns(own).has(pld.accession));
    assert.ok(lastEnd(own) < pld.period, lastEnd(own));
  });
  await test('PLD: getFacts adds the latest 10-Q\'s facts from the co-registrant, so the newest period is present', async () => {
    const sec = fresh();
    const f = await sec.getFacts(pld.cik);
    assert.equal(lastEnd(f), pld.period);
    assert.ok(accns(f).has(pld.accession), 'latest accession now present');
    assert.equal(f.coRegistrant.accession, pld.accession);
    assert.equal(f.coRegistrant.from[0].cik, pld.co_registrants[0]);
    assert.match(f.coRegistrant.note, /combined filing/);
  });
  await test('PLD: only facts from the company\'s OWN filings are taken; everything else of the co-registrant is ignored', async () => {
    const sec = fresh();
    const f = await sec.getFacts(pld.cik);
    const own = new Set(json('PLD-submissions.json').filings.recent.accessionNumber);
    const before = accns(json('PLD-facts.json'));
    for (const a of accns(f)) assert.ok(before.has(a) || own.has(a), 'foreign accession merged: ' + a);
    assert.ok(f.coRegistrant.from[0].facts > 0);
  });
  await test('PLD: no duplicated facts after the merge; each fact keeps its accession number', async () => {
    const sec = fresh();
    const f = await sec.getFacts(pld.cik);
    for (const [tag, t] of Object.entries(f.facts['us-gaap'])) for (const [u, arr] of Object.entries(t.units)) {
      const keys = arr.map(o => [o.accn, o.start || '', o.end, o.fp, o.form, o.frame || ''].join('|'));
      assert.equal(new Set(keys).size, keys.length, `${tag}/${u} has duplicates`);
      assert.ok(arr.every(o => o.accn));
    }
  });
  await test('O: a normal filer whose own facts already contain the latest 10-Q is left alone (no co-registrant lookup)', async () => {
    const sec = fresh();
    const f = await sec.getFacts(meta.O.cik);
    assert.equal(f.coRegistrant, undefined);
    assert.equal(lastEnd(f), meta.O.period);
    assert.ok(!requests.some(u => /-index\.htm$/.test(u)), 'must not fetch the filing index');
  });
  await test('if the co-registrant\'s facts cannot be fetched, the company\'s own facts are returned unchanged', async () => {
    const sec = fresh();
    const saved = DOCS[`https://data.sec.gov/api/xbrl/companyfacts/CIK${pld.co_registrants[0]}.json`];
    delete DOCS[`https://data.sec.gov/api/xbrl/companyfacts/CIK${pld.co_registrants[0]}.json`];
    try {
      const f = await sec.getFacts(pld.cik);
      assert.equal(f.coRegistrant, undefined);
      assert.equal(lastEnd(f), lastEnd(json('PLD-facts.json')));
    } finally { DOCS[`https://data.sec.gov/api/xbrl/companyfacts/CIK${pld.co_registrants[0]}.json`] = saved; }
  });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
