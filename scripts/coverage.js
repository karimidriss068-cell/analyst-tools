#!/usr/bin/env node
'use strict';
// npm run coverage -- JNJ [PFE ...]   reads the latest snapshot from `npm run refresh` (snapshots/<TICKER>/LATEST.json)
const fs = require('fs'), path = require('path');
const { buildCoverage, toMarkdown } = require('../lib/audit/coverage');
const root = path.join(__dirname, '..');
const snapDir = process.env.SNAPSHOT_DIR || path.join(root, 'snapshots');
const outDir = path.join(root, 'docs', 'audits', 'coverage');
const tickers = process.argv.slice(2).filter(a => !a.startsWith('--')).map(s => s.toUpperCase());
if (!tickers.length) { console.error('usage: npm run coverage -- TICKER [TICKER...]  (run `npm run refresh -- TICKER` first)'); process.exit(2); }
fs.mkdirSync(outDir, { recursive: true });
let silent = 0;
for (const t of tickers) {
  let ptr;
  try { ptr = JSON.parse(fs.readFileSync(path.join(snapDir, t, 'LATEST.json'), 'utf8')); } catch (e) { console.error(`${t}: no snapshot - run: npm run refresh -- ${t}`); process.exitCode = 1; continue; }
  const facts = JSON.parse(fs.readFileSync(path.join(ptr.dir, 'companyfacts.json'), 'utf8'));
  const sub = JSON.parse(fs.readFileSync(path.join(ptr.dir, 'submissions.json'), 'utf8'));
  let html = null;
  try { const man = JSON.parse(fs.readFileSync(path.join(ptr.dir, 'manifest.json'), 'utf8')); const k = man.files.find(f => /^10-k-/.test(f.name)); if (k) html = fs.readFileSync(path.join(ptr.dir, k.name), 'utf8'); } catch (e) { html = null; }
  const cov = buildCoverage({ facts, sub, ticker: t, html });
  fs.writeFileSync(path.join(outDir, t + '.json'), JSON.stringify(cov, null, 2));
  fs.writeFileSync(path.join(outDir, t + '.md'), toMarkdown(cov) + '\n');
  silent += cov.silent_gaps;
  const na = cov.rows.filter(r => r.state === 'NOT_AVAILABLE');
  console.log(`${t.padEnd(5)} FOUND ${String(cov.counts.FOUND).padStart(2)}  DERIVED ${String(cov.counts.DERIVED).padStart(2)}  NOT AVAILABLE ${String(cov.counts.NOT_AVAILABLE).padStart(2)}  silent ${cov.silent_gaps}`);
  for (const r of na) console.log(`      - ${r.label}: ${r.reason} - ${r.detail}`);
}
// aggregate summary of every ticker covered so far (all JSON files in docs/audits/coverage)
const all = fs.readdirSync(outDir).filter(f => f.endsWith('.json')).sort().map(f => JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8')));
const L = ['# Coverage summary (golden set)', '', 'State per metric: FOUND (tag + accession) / DERIVED (formula) / NOT AVAILABLE (reason code). Silent gaps must be 0.', '',
  '| Ticker | SIC | FOUND | DERIVED | NOT AVAILABLE | Silent | Reason codes | Gaps |', '|---|---|---|---|---|---|---|---|'];
for (const c of all) {
  const na = c.rows.filter(r => r.state === 'NOT_AVAILABLE');
  L.push(`| ${c.ticker} | ${c.sic || ''}${c.financial ? ' (financial)' : ''} | ${c.counts.FOUND} | ${c.counts.DERIVED} | ${c.counts.NOT_AVAILABLE} | ${c.silent_gaps} | ${Object.entries(c.by_reason).map(([k, v]) => k + ' ' + v).join(', ') || '-'} | ${na.map(r => r.label + ' (' + r.reason + ')').join('; ') || '-'} |`);
}
fs.writeFileSync(path.join(outDir, 'SUMMARY.md'), L.join('\n') + '\n');
process.exit(silent ? 1 : 0);
