#!/usr/bin/env node
'use strict';
// One-shot memo requests with the Server-Timing header recorded. Usage: node scripts/oneshot-timing.js BASE TICKER DEPTH RUNS [CONCURRENCY]
const [base, ticker = 'JNJ', depth = 'deep', runs = '10', conc = '1'] = process.argv.slice(2);
const parse = h => Object.fromEntries(String(h || '').split(',').map(x => x.trim().split(';dur=')).filter(a => a[1]).map(a => [a[0], Number(a[1])]));
const med = a => { const s = a.slice().sort((x, y) => x - y); return s[Math.floor((s.length - 1) / 2)]; };
(async () => {
  const rows = []; let next = 0;
  const one = async i => { const t0 = Date.now(); let status = 0, st = {}, bytes = 0; try { const r = await fetch(`${base}/api/memo?ticker=${ticker}&depth=${depth}&format=pdf`, { signal: AbortSignal.timeout(120000) }); status = r.status; st = parse(r.headers.get('server-timing')); bytes = (await r.arrayBuffer()).byteLength; } catch (e) { status = e.name; } rows.push({ i, ms: Date.now() - t0, status, st, bytes }); console.log(`req ${String(i).padStart(2)} ${((Date.now() - t0) / 1000).toFixed(1)}s status ${status} ` + Object.entries(st).map(([k, v]) => `${k}:${(v / 1000).toFixed(1)}`).join(' ')); };
  await Promise.all(Array.from({ length: Number(conc) }, async () => { while (next < Number(runs)) { const i = ++next; await one(i); } }));
  const t = rows.map(r => r.ms / 1000).sort((a, b) => a - b); console.log(`\n${base.replace('https://', '')} ${ticker} ${depth} x${runs} concurrency ${conc}: typical (median) ${med(t).toFixed(1)}s, slowest ${t[t.length - 1].toFixed(1)}s, fastest ${t[0].toFixed(1)}s, non-200: ${rows.filter(r => r.status !== 200).length}`);
  const keys = [...new Set(rows.flatMap(r => Object.keys(r.st)))]; for (const k of keys) { const a = rows.map(r => r.st[k]).filter(x => x != null).map(x => x / 1000); console.log('  ' + k.padEnd(18), 'median', med(a).toFixed(1), 'max', Math.max(...a).toFixed(1)); }
})();
