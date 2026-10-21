#!/usr/bin/env node
'use strict';
// Page counts from the frozen memos: main memo, appendices, summary. Usage: node scripts/pages.js [name ...]
const fs = require('fs'), path = require('path');
const { PDFDocument } = require('pdf-lib');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector');
const { renderPdf } = require('../lib/memo/render-pdf');
const { sanitizeSettings } = require('../lib/memo/settings');
const st = sanitizeSettings({ firm: 'Northwind Research' });
(async () => {
  const names = process.argv.slice(2).length ? process.argv.slice(2) : ['jnj-quick', 'jnj-deep', 'pep-quick', 'jpm-quick', 'xom-quick'];
  for (const n of names) {
    const memo = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'test', 'fixtures', 'memo', n + '.json'), 'utf8'));
    const full = sector.injectDoc(D.build(memo, st, { prior: null }), memo);
    const pc = async (m, o) => (await PDFDocument.load((await renderPdf(m, memo, st, o)).bytes)).getPageCount();
    console.log(n.padEnd(10), 'main', await pc(D.part(full, 'main')), 'appendices', await pc(D.part(full, 'appendices')), 'summary', await pc(full, { summaryOnly: true }), 'all', await pc(full));
  }
})();
