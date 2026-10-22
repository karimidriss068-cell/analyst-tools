'use strict';
// Peers considered, used and excluded (with the reason) for a list of tickers, using the same buildComps call the memo's valuation stage makes.
// Run: node scripts/peer-report.js AAPL KO CAT [--json out.json]
const { buildComps } = require('../lib/comps');
const args = process.argv.slice(2), ji = args.indexOf('--json');
const out = ji >= 0 ? args.splice(ji, 2)[1] : null;
(async () => {
  const res = {};
  for (const tk of args) {
    try {
      const c = await buildComps({ ticker: tk, maxPeers: 8, extra: 6 });
      const used = c.peers.filter(p => p.included !== false);
      res[tk] = {
        sic: c.target.sic, industry: c.target.industry, step: c.method.peer_widening || null,
        considered: c.peers.map(p => p.ticker).concat(c.skipped.map(s => s.ticker)),
        used: used.map(p => ({ ticker: p.ticker, sic_match: p.sic_match })),
        excluded: c.peers.filter(p => p.included === false).map(p => ({ ticker: p.ticker, reason: p.excluded_reason })).concat(c.skipped.map(s => ({ ticker: s.ticker, reason: s.reason }))),
        medians: Object.fromEntries(['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue'].map(k => [k, { median: c.stats_peers_only[k].median, n: c.stats_peers_only[k].n }])),
        widening: c.widening || null,
      };
    } catch (e) { res[tk] = { error: e.message }; }
    console.error(tk, res[tk].error || `${res[tk].used.length} used / ${res[tk].considered.length} considered`);
  }
  if (out) require('fs').writeFileSync(out, JSON.stringify(res, null, 1)); else console.log(JSON.stringify(res, null, 1));
})();
