#!/usr/bin/env node
'use strict';
// npm run refresh -- JNJ [MRK ...]        re-pull SEC data for tickers
// npm run refresh -- --watchlist          every ticker in config/watchlist.txt
// env: SEC_USER_AGENT="Your Name you@example.com" (required, SEC rule), SNAPSHOT_DIR (default ./snapshots), SEC_CACHE_DIR (default ./.cache/sec)
const fs = require('fs'), path = require('path');
const { createFetcher } = require('../lib/refresh/fetcher');
const { takeSnapshot, parseWatchlist } = require('../lib/refresh/snapshot');
(async () => {
  const args = process.argv.slice(2);
  let tickers = args.filter(a => !a.startsWith('--'));
  if (args.includes('--watchlist')) {
    const f = path.join(__dirname, '..', 'config', 'watchlist.txt');
    tickers = tickers.concat(parseWatchlist(fs.readFileSync(process.env.WATCHLIST_FILE || f, 'utf8')));
  }
  const li = args.indexOf('--limit'); if (li >= 0 && args[li + 1]) { const n = Number(args[li + 1]); tickers = tickers.filter(x => x !== args[li + 1]).slice(0, n); }
  if (!tickers.length) { console.error('usage: npm run refresh -- TICKER [TICKER...] | --watchlist'); process.exit(2); }
  const ua = process.env.SEC_USER_AGENT || 'AnalystTools/0.4 (educational test app; contact karimidriss068@gmail.com)';
  const root = path.join(__dirname, '..');
  const fetcher = createFetcher({ userAgent: ua, cacheDir: process.env.SEC_CACHE_DIR || path.join(root, '.cache', 'sec') });
  const outDir = process.env.SNAPSHOT_DIR || path.join(root, 'snapshots');
  let failed = 0;
  for (const t of [...new Set(tickers.map(x => x.toUpperCase()))]) {
    try {
      const m = await takeSnapshot({ ticker: t, fetcher, outDir });
      const w = m.whats_new;
      console.log(`${t}  data through ${m.data_through || 'n/a'}  10-K ${m.accessions.latest_10k || '-'}  10-Q ${m.accessions.latest_10q || '-'}  8-K(2.02) ${m.accessions.latest_earnings_8k || '-'}  files ${m.files.length}  (${m.files.filter(f => f.from_cache_304).length} unchanged via 304)`);
      if (w.first_snapshot) console.log('   first snapshot for this ticker (nothing to compare with)');
      else if (w.new_filings.length) for (const f of w.new_filings) console.log(`   NEW since ${w.previous}: ${f.form} filed ${f.filed} ${f.items ? '(items ' + f.items + ') ' : ''}${f.accession}`);
      else console.log(`   nothing new since ${w.previous}${w.companyfacts_changed ? ' (companyfacts content changed)' : ''}`);
      for (const n of m.notes) console.log('   note: ' + n);
    } catch (e) { failed++; console.error(`${t}  FAILED: ${e.message}`); }
  }
  console.log(`done: ${tickers.length - failed} ok, ${failed} failed; requests ${fetcher.stats.requests}, 304s ${fetcher.stats.cache_hits_304}, retries ${fetcher.stats.retries}`);
  process.exit(failed ? 1 : 0);
})();
