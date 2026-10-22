#!/usr/bin/env node
'use strict';
// Rewrites config/sp500.json from the public Wikipedia table "List of S&P 500 companies" (no official free constituent feed exists). The file records the source
// and the date it was read; the list is a convenience for pre-filling the peer cache, not an authoritative index membership record.
// Usage: node scripts/update-sp500-list.js
const fs = require('fs'), path = require('path');
const URL = 'https://en.wikipedia.org/wiki/List_of_S%26P_500_companies';
(async () => {
  const r = await fetch(URL, { headers: { 'User-Agent': 'AnalystTools/0.6 (educational; contact karimidriss068@gmail.com)' }, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const h = await r.text(), i = h.indexOf('id="constituents"'), t = h.slice(i, h.indexOf('</table>', i));
  const strip = s => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#\d+;/g, '').replace(/\s+/g, ' ').trim();
  const rows = [...t.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].slice(1).map(m => [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(c => strip(c[1]))).filter(c => c.length >= 3);
  if (rows.length < 450 || rows.length > 520) throw new Error('unexpected number of rows: ' + rows.length);
  const constituents = rows.map(c => ({ ticker: c[0].toUpperCase().replace(/\./g, '-'), name: c[1], sector: c[2] }));
  const out = { source: URL, retrieved: new Date().toISOString().slice(0, 10), note: 'Public Wikipedia table; not an official index membership record. Used to pre-fill the peer cache (scripts/refresh-peer-cache.js --sp500).', count: constituents.length, constituents };
  fs.writeFileSync(path.join(__dirname, '..', 'config', 'sp500.json'), JSON.stringify(out, null, 1) + '\n');
  console.log(`config/sp500.json: ${constituents.length} constituents, retrieved ${out.retrieved}`);
})().catch(e => { console.error('FAILED: ' + e.message); process.exit(1); });
