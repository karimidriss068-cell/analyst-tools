#!/usr/bin/env node
'use strict';
// Per-stage timings for one ticker against a deployment: each run asks for the seven stages at once (the way the one-shot memo runs them) and times each.
// Also records, for the valuation stage, how many peers were used and why any were skipped (the cause of an empty or thin peer table).
// Usage: node scripts/stage-timing.js BASE_URL TICKER DEPTH RUNS [out.jsonl]
const fs = require('fs');
const [base, ticker = 'JNJ', depth = 'deep', runs = '10', out] = process.argv.slice(2);
const STAGES = ['filings', 'financials', 'valuation', 'moat', 'management', 'risks', 'news'];
const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const pct = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : null; };
(async () => {
  const rows = [];
  for (let i = 1; i <= Number(runs); i++) {
    const t0 = Date.now();
    const res = await Promise.all(STAGES.map(async st => {
      const s0 = Date.now(); let status = 0, j = null, err = null;
      try { const r = await fetch(`${base}/api/memo?stage=${st}&ticker=${ticker}&depth=${depth}`, { signal: AbortSignal.timeout(90000) }); status = r.status; j = await r.json().catch(() => null); } catch (e) { err = e.message; }
      const d = j && j.data ? j.data : null, o = { stage: st, ms: Date.now() - s0, status, ok: !!(j && j.ok !== false && !j.error), error: err || (j && j.error && (j.error.code || j.error.message)) || null };
      if (st === 'valuation' && d) { o.peers_used = (d.peers || []).filter(p => p.included !== false).length; o.peers_listed = (d.peers || []).length; o.skipped = (d.peers_skipped || []).map(x => `${x.ticker}: ${String(x.reason).slice(0, 60)}`); if (d.peer_fetch) o.peer_fetch = d.peer_fetch; }
      return o;
    }));
    const row = { run: i, total_ms: Date.now() - t0, stages: res };
    rows.push(row);
    if (out) fs.appendFileSync(out, JSON.stringify(row) + '\n');
    console.log(`run ${String(i).padStart(2)} total ${(row.total_ms / 1000).toFixed(1)}s  ` + res.map(x => `${x.stage}:${(x.ms / 1000).toFixed(1)}${x.ok ? '' : '!'}`).join(' ') + (res.find(x => x.stage === 'valuation') && res.find(x => x.stage === 'valuation').peers_used != null ? `  peers ${res.find(x => x.stage === 'valuation').peers_used}` : ''));
  }
  console.log(`\n${base} ${ticker} ${depth} x${runs}   median / p90 / max seconds per stage`);
  for (const st of STAGES) { const a = rows.map(r => r.stages.find(x => x.stage === st).ms / 1000); console.log(st.padEnd(11), med(a).toFixed(1).padStart(5), pct(a, .9).toFixed(1).padStart(6), Math.max(...a).toFixed(1).padStart(6), ' failures', rows.filter(r => !r.stages.find(x => x.stage === st).ok).length); }
  const tot = rows.map(r => r.total_ms / 1000); console.log('wall (all 7)'.padEnd(11), med(tot).toFixed(1).padStart(5), pct(tot, .9).toFixed(1).padStart(6), Math.max(...tot).toFixed(1).padStart(6));
  const pu = rows.map(r => r.stages.find(x => x.stage === 'valuation').peers_used).filter(x => x != null); if (pu.length) console.log('peers used per run:', pu.join(','));
})();
