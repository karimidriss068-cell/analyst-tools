'use strict';
// A ticker never gets two different peer medians: the valuation stage at quick and at deep must select the same peers and give the same
// statistics (quick only prints fewer rows). Live data: runs the real valuation stage through the server for JNJ, JPM, XOM and PEP (a non-healthcare company) at both depths.
// Run: node test/quick-deep-peers.js   (BASE_URL=https://... to test a deployment)
const { spawn } = require('./spawn-or-remote');
const path = require('path');
const PORT = process.env.SMOKE_PORT || '3946';
const base = process.env.BASE_URL || 'http://localhost:' + PORT;
const wait = ms => new Promise(r => setTimeout(r, ms));
const KEYS = ['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue'];
async function stage(t, depth) {
  const r = await fetch(`${base}/api/memo?stage=valuation&ticker=${t}&depth=${depth}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(120000) });
  const j = await r.json();
  if (!r.ok || !j.data) throw new Error(`${t} ${depth}: HTTP ${r.status} ${JSON.stringify(j).slice(0, 160)}`);
  return j.data;
}
(async () => {
  let srv, log = '';
  if (!process.env.BASE_URL) {
    srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
    srv.stdout.on('data', d => (log += d)); srv.stderr.on('data', d => (log += d));
    for (let i = 0; i < 50 && !/listening/.test(log); i++) await wait(100);
  }
  let fail = 0;
  try {
    for (const t of ['JNJ', 'JPM', 'XOM', 'PEP']) {
      const [q, d] = [await stage(t, 'quick'), await stage(t, 'deep')];
      const incl = x => (x.peers || []).filter(p => p.included !== false).map(p => p.ticker).sort().join(',');
      const same = [];
      if (incl(q) !== incl(d)) same.push(`included peers differ: quick [${incl(q)}] vs deep [${incl(d)}]`);
      for (const k of KEYS) {
        const a = q.peer_stats && q.peer_stats[k], b = d.peer_stats && d.peer_stats[k];
        if (!a || !b) { same.push(`${k}: missing peer_stats`); continue; }
        for (const f of ['n', 'median', 'q1', 'q3']) if (a[f] !== b[f]) same.push(`${k}.${f}: quick ${a[f]} vs deep ${b[f]}`);
      }
      if (same.length) { fail++; console.error(`  FAIL ${t}: ${same.join(' | ')}`); }
      else console.log(`  PASS ${t}: ${(q.peers || []).length} considered, included ${incl(q).split(',').length}; medians EV/EBITDA ${q.peer_stats.ev_to_ebitda.median}, P/E ${q.peer_stats.pe_ratio.median}, EV/Rev ${q.peer_stats.ev_to_revenue.median} (n ${q.peer_stats.ev_to_ebitda.n}/${q.peer_stats.pe_ratio.n}/${q.peer_stats.ev_to_revenue.n}) identical at quick and deep`);
    }
  } catch (e) { fail++; console.error('  FAIL', e.message); }
  finally { if (srv) srv.kill(); }
  console.log(fail ? `\n${fail} failed` : '\nPASS quick and deep peer medians match for JNJ, JPM, XOM, PEP');
  process.exit(fail ? 1 : 0);
})();
