'use strict';
// Rebuilds a companyfacts-shaped object from the per-tag SEC companyconcept files in test/fixtures/jnj/concepts.
// Offline and deterministic: the golden JNJ numbers in the tests come from these files (SEC EDGAR, accession numbers inside).
const fs = require('fs'), path = require('path');
const dir = path.join(__dirname, 'jnj', 'concepts');
function jnjFacts() {
  const gaap = {};
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.json')) continue;
    const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    gaap[j.tag] = { label: j.label, units: j.units };
  }
  return { cik: 200406, entityName: 'Johnson & Johnson', facts: { 'us-gaap': gaap, dei: {} } };
}
const jnjSub = { cik: '200406', name: 'JOHNSON & JOHNSON', sic: '2834', sicDescription: 'Pharmaceutical Preparations', tickers: ['JNJ'] };
module.exports = { jnjFacts, jnjSub };
