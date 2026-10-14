'use strict';
// Offline JNJ snapshot of the figures the director flagged, from the frozen SEC fixture in test/fixtures/jnj.
// usage: node scripts/jnj-report.js [repoRoot]   (repoRoot lets you run the same report against an older checkout for before/after)
const path = require('path');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const fixtures = path.join(__dirname, '..', 'test', 'fixtures', 'load-jnj.js');
const { jnjFacts, jnjSub } = require(fixtures);
const { buildFin } = require(path.join(root, 'lib/memo/fin'));
const stages = require(path.join(root, 'lib/memo/stages'));
(async () => {
  const facts = jnjFacts();
  let fin = buildFin(facts, jnjSub, 5);
  if (stages.applyPlausibility) fin = stages.applyPlausibility(fin);
  const ctx = { cfg: stages.DEPTH.standard, ent: { ticker: 'JNJ', cik: '0000200406', name: 'Johnson & Johnson' }, sub: jnjSub, rows: [], fin: async () => fin, tenK: async () => ({ ok: false, reason: 'offline fixture' }),
    prov: { getFacts: async () => facts }, src: c => ({ kind: 'sec', accn: c.accn }), formOf: () => '10-K', link: () => null, indexLink: () => null, today: '2026-10-14' };
  const fmt = n => (n.unit === '%' ? n.display : n.value == null ? n.display : Math.abs(n.value) >= 1000 ? Math.round(n.value).toLocaleString('en-US') : String(n.value));
  const pick = (nums, re) => nums.filter(n => re.test(n.key));
  const fn = await stages.runStage('financials', ctx), mo = await stages.runStage('moat', ctx), mg = await stages.runStage('management', ctx);
  const nums = [...(fn.numbers || fn.nums || []), ...(mo.numbers || mo.nums || []), ...(mg.numbers || mg.nums || [])];
  const rows = [];
  for (const [label, re] of [['Operating income FY2025', /^fy2025\.operatingIncome$/], ['Operating income LTM', /^ltm\.operatingIncome$/], ['EBITDA LTM', /^ltm\.ebitda$/], ['R&D expense FY2025', /^fy2025\.rd$/], ['R&D intensity FY2025 (moat)', /^rd\.fy2025$/], ['ROIC FY2025 (moat)', /^roic\.fy2025$/], ['ROIC FY2024 (moat)', /^roic\.fy2024$/], ['Dividends paid FY2025', /^(cap\.fy2025\.dividends|fy2025\.dividends)$/], ['Share repurchases FY2025', /^(cap\.fy2025\.buybacks|fy2025\.buybacks)$/]]) {
    const hit = pick(nums, re);
    if (!hit.length) { rows.push([label, 'NOT SHOWN (no row in memo)', '', '']); continue; }
    for (const n of hit.slice(0, 1)) rows.push([label, n.status === 'NOT_FOUND' ? 'not found' : n.status === 'FLAGGED' ? 'FLAGGED' : fmt(n), n.status, ((n.method || '') + (n.detail ? ' | ' + n.detail : '')).slice(0, 140)]);
  }
  const w = [32, 22, 11];
  console.log('JNJ golden fixture (SEC EDGAR XBRL; USD millions unless %), repo: ' + root);
  for (const r of rows) console.log(r[0].padEnd(w[0]) + String(r[1]).padEnd(w[1]) + String(r[2]).padEnd(w[2]) + r[3]);
})().catch(e => { console.error(e); process.exit(1); });
