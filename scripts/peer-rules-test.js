#!/usr/bin/env node
'use strict';
// Peer rules, TEST ONLY (the default rules are not changed by this script). Runs the real valuation stage for one ticker under several peer rules and
// prints the peer medians side by side:
//   A  current rules                                  (same-SIC screen, business-mix screen, MedTech segment peers)
//   B  widened industry screen                         (also searches neighbouring codes 2833, 2835, 2836 - Gilead and Amgen are 2836)
//   C  custom peers MRK, BMY, GILD
//   D  custom peers MRK, BMY, GILD, AZN                (AstraZeneca is a foreign private issuer: expected to be listed as not usable, with the reason)
// Run: node scripts/peer-rules-test.js [TICKER] [out.md]
const fs = require('fs');
const { makeCtx, runStage } = require('../lib/memo/stages');
const ticker = process.argv[2] || 'JNJ', out = process.argv[3] || null;
const CASES = [
  { id: 'A', name: 'Current rules', peers: '', widen: null },
  { id: 'B', name: 'Widened screen (adds SIC 2833, 2835, 2836)', peers: '', widen: ['2833', '2835', '2836'] },
  { id: 'C', name: 'Custom peers MRK, BMY, GILD', peers: 'MRK,BMY,GILD', widen: null },
  { id: 'D', name: 'Custom peers MRK, BMY, GILD, AZN', peers: 'MRK,BMY,GILD,AZN', widen: null },
];
const KEYS = [['ev_to_ebitda', 'EV/EBITDA', 1], ['pe_ratio', 'P/E', 1], ['ev_to_revenue', 'EV/Revenue', 2]];
const f = (v, d) => (v == null ? 'n/a' : v.toFixed(d) + 'x');
(async () => {
  const res = [];
  for (const c of CASES) {
    const ctx = await makeCtx({ ticker, depth: 'deep', peers: c.peers });
    ctx.widenSics = c.widen;
    const m = await runStage('valuation', ctx);
    if (!m.ok) { res.push({ ...c, error: m.error }); continue; }
    const v = m.data;
    res.push({ ...c, codes: v.peer_codes || [], peers: v.peers, stats: v.peer_stats, skipped: (v.peers_skipped || []).filter(x => !/peer limit/.test(x.reason)), method: v.peer_method });
  }
  const L = [`# Peer rules test: ${ticker} (${new Date().toISOString().slice(0, 10)})`, '', 'Test only: the default peer rules are unchanged. Each column is the real valuation stage run under the rule named.', ''];
  L.push('## Medians side by side (median [n peers with a meaningful value], interquartile range)', '', `| Multiple | ${res.map(r => `${r.id} ${r.name}`).join(' | ')} |`, `|---|${res.map(() => '---').join('|')}|`);
  for (const [k, lab, d] of KEYS) L.push(`| ${lab} | ${res.map(r => (r.error ? 'error' : r.stats[k] && r.stats[k].n ? `${f(r.stats[k].median, d)} [n=${r.stats[k].n}] (${f(r.stats[k].q1, d)}-${f(r.stats[k].q3, d)})` : 'n/a [n=0]')).join(' | ')} |`);
  L.push('', '## Who was used, and the industry codes searched', '');
  for (const r of res) {
    L.push(`### ${r.id} - ${r.name}`, '');
    if (r.error) { L.push('Error: ' + r.error, ''); continue; }
    L.push(`- Codes searched: ${r.codes.join('; ') || 'n/a'}`);
    L.push(`- Included (${r.peers.filter(p => p.included !== false).length}): ${r.peers.filter(p => p.included !== false).map(p => p.ticker).join(', ')}`);
    const ex = r.peers.filter(p => p.included === false);
    if (ex.length) L.push(`- Shown but excluded (${ex.length}): ${ex.map(p => `${p.ticker} (${(p.excluded_reason || '').slice(0, 70)})`).join('; ')}`);
    if (r.skipped.length) L.push(`- Not used: ${r.skipped.map(x => `${x.ticker}: ${x.reason}`).join('; ')}`);
    L.push('');
  }
  const txt = L.join('\n') + '\n';
  if (out) fs.writeFileSync(out, txt); else process.stdout.write(txt);
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
