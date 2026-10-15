#!/usr/bin/env node
'use strict';
// Builds a compact test fixture from a 10-K snapshot: all XBRL contexts, every table that carries segment/product facts, and the Item 1 (Business)
// slice with its bold headings. Styles are dropped except font-weight so the excerpt stays small. usage: node scripts/make-excerpt.js TICKER
const fs = require('fs'), path = require('path');
const t = (process.argv[2] || '').toUpperCase();
const root = path.join(__dirname, '..');
const ptr = JSON.parse(fs.readFileSync(path.join(root, 'snapshots', t, 'LATEST.json'), 'utf8'));
const man = JSON.parse(fs.readFileSync(path.join(ptr.dir, 'manifest.json'), 'utf8'));
const file = man.files.find(f => /^10-k-[^e]*\.htm$/.test(f.name) && !f.exhibit);
const html = fs.readFileSync(path.join(ptr.dir, file.name), 'utf8');
const slim = h => h.replace(/\sstyle="([^"]*)"/gi, (m, st) => (/font-weight:\s*(700|bold)/i.test(st) ? ' style="font-weight:700"' : '')).replace(/\s(class|id|align|valign|colspan|rowspan|width|height|data-[\w-]+)="[^"]*"/gi, '');
const ctx = (html.match(/<xbrli:context\b[\s\S]*?<\/xbrli:context>/gi) || []).join('\n');
const AX = /(StatementBusinessSegmentsAxis|SubsegmentsAxis|ProductOrServiceAxis|Portfolio[A-Za-z]*Axis)/;
const ctxRoles = new Set();
for (const m of ctx.matchAll(/<xbrli:context\b[^>]*\bid="([^"]+)"[\s\S]*?<\/xbrli:context>/gi)) if (AX.test(m[0])) ctxRoles.add(m[1]);
const tables = [];
for (const m of html.matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
  const refs = [...m[0].matchAll(/contextRef="([^"]+)"/g)].map(x => x[1]);
  // segment / product tables, plus any table with a revenue fact (the income statement carries the consolidated total the breakdown reconciles to)
  if (refs.some(r => ctxRoles.has(r)) || /name="us-gaap:(Revenues|RevenueFromContractWithCustomer[A-Za-z]*|SalesRevenueNet)"/.test(m[0])) tables.push(slim(m[0]));
}
// Item 1 slice (bold headings kept): from the heading "Item 1. Business" to "Item 1A. Risk Factors"
const lo = html.search(/item(?:\s|&#160;|&nbsp;)*1\.?(?:\s|&#160;|&nbsp;|<[^>]+>)*business/i);
const idx = [...html.matchAll(/item(?:\s|&#160;|&nbsp;)*1a\.?(?:\s|&#160;|&nbsp;|<[^>]+>)*risk(?:\s|&#160;|&nbsp;)*factors/gi)].map(m => m.index);
let item1 = '';
{ const starts = [...html.matchAll(/item(?:\s|&#160;|&nbsp;)*1\.?(?:\s|&#160;|&nbsp;|<[^>]+>)*business/gi)].map(m => m.index); let best = null;
  for (const s of starts) { const e = idx.find(x => x > s + 20000); if (e && (!best || e - s > best.e - best.s) && e - s < 900000) best = { s, e }; }
  if (best) item1 = slim(html.slice(best.s, best.e + 600)); }
const out = `<html><body>\n<!-- excerpt of ${file.name} (accession ${file.accession}) for tests: contexts, segment/product tables, Item 1 -->\n<div style="display:none">${ctx}</div>\n${tables.join('\n')}\n<div>${item1}</div>\n</body></html>\n`;
const dir = path.join(root, 'test', 'fixtures', t.toLowerCase());
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'excerpt.html'), out);
fs.writeFileSync(path.join(dir, 'excerpt.meta.json'), JSON.stringify({ ticker: t, accession: file.accession, form: file.form, period: file.period, source_file: file.name, sha256: file.sha256, bytes: out.length }, null, 1));
console.log(t, 'excerpt', (out.length / 1024).toFixed(0) + ' KB', 'tables', tables.length, 'item1', (item1.length / 1024).toFixed(0) + ' KB');
