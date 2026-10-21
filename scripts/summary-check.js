#!/usr/bin/env node
'use strict';
// Summary-only PDF per fixture: pages, scales, fill of each page. Usage: node scripts/summary-check.js [name ...] [--png dir]
const fs = require('fs'), path = require('path');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector');
const { renderPdf } = require('../lib/memo/render-pdf');
const { sanitizeSettings } = require('../lib/memo/settings');
const st = sanitizeSettings({ firm: 'Northwind Research' });
(async () => {
  const names = process.argv.slice(2).filter(a => !a.startsWith('--')).length ? process.argv.slice(2).filter(a => !a.startsWith('--')) : ['jnj-quick', 'jpm-quick', 'xom-quick', 'pep-quick', 'aapl-quick', 'ko-quick'];
  for (const n of names) {
    const memo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'test', 'fixtures', 'memo', n + '.json'), 'utf8'));
    const model = sector.injectDoc(D.build(memo, st, { prior: null }), memo);
    const r = await renderPdf(model, memo, st, { summaryOnly: true });
    console.log(n.padEnd(11), 'pages', r.pages, 'scales', r.scales.map(x => x.toFixed(2)).join('/'), 'fill', r.fills.map(x => (x * 100).toFixed(0) + '%').join('/'));
    fs.writeFileSync('/tmp/out/sum-' + n + '.pdf', r.bytes);
  }
})();
