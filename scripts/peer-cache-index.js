#!/usr/bin/env node
'use strict';
// Writes data/peer-cache/index.json: ticker -> CIK for every company whose figures are in the shipped cache (read from the cached files themselves), so the cache can be
// checked offline (test/peer-cache.js) without asking SEC. Run by scripts/refresh-peer-cache.js at the end; can be run alone.
const fs = require('fs'), path = require('path');
const dir = process.env.PEER_CACHE_TMP_DIR || path.join(__dirname, '..', 'data', 'peer-cache');
function build() {
  const fd = path.join(dir, 'fundamentals'), index = {};
  for (const f of fs.existsSync(fd) ? fs.readdirSync(fd) : []) {
    try { const e = JSON.parse(fs.readFileSync(path.join(fd, f), 'utf8')), v = e.value || {}; for (const t of v.tickers || []) if (!index[String(t).toUpperCase()]) index[String(t).toUpperCase()] = f.replace(/\.json$/, ''); } catch (e) { /* a damaged file is simply absent from the index */ }
  }
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(index));
  return Object.keys(index).length;
}
module.exports = { build };
if (require.main === module) console.log(`index.json: ${build()} tickers`);
