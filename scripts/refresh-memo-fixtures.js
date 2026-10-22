#!/usr/bin/env node
'use strict';
// Re-freezes the real memos in test/fixtures/memo/ from live SEC data (the memo structure changes when the assembler does).
// Starts test/server.js, fetches each memo as JSON with NO user assumptions (the forward DCF is empty by design), writes the files.
// Run: node scripts/refresh-memo-fixtures.js
const { spawn } = require('child_process');
const fs = require('fs'), path = require('path');
const PORT = process.env.PORT || '3961';
const SET = [['jnj-deep', 'JNJ', 'deep'], ['cvx-quick', 'CVX', 'quick'], ['jpm-quick', 'JPM', 'quick'], ['ko-quick', 'KO', 'quick'], ['o-quick', 'O', 'quick'], ['wmt-quick', 'WMT', 'quick'], ['xom-quick', 'XOM', 'quick'], ['pep-quick', 'PEP', 'quick'], ['jnj-quick', 'JNJ', 'quick'], ['jpm-deep', 'JPM', 'deep'], ['xom-deep', 'XOM', 'deep'], ['pep-deep', 'PEP', 'deep'], ['aapl-quick', 'AAPL', 'quick']];
(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, '..', 'test', 'server.js')], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => (log += d)); srv.stderr.on('data', d => (log += d));
  for (let i = 0; i < 50 && !/listening/.test(log); i++) await new Promise(r => setTimeout(r, 100));
  let bad = 0;
  try {
    for (const [name, t, d] of SET.filter(x => !process.argv[2] || process.argv.slice(2).includes(x[0]))) {
      let got = null;
      for (let attempt = 1; attempt <= 3 && !got; attempt++) {
        try {
          const r = await fetch(`http://localhost:${PORT}/api/memo?ticker=${t}&depth=${d}&format=json`, { signal: AbortSignal.timeout(120000) });
          const j = await r.json();
          if (r.ok && j.numbers) got = j; else console.error(`  ${name}: HTTP ${r.status} (attempt ${attempt})`);
        } catch (e) { console.error(`  ${name}: ${e.message} (attempt ${attempt})`); }
      }
      if (!got) { bad++; continue; }
      fs.writeFileSync(path.join(__dirname, '..', 'test', 'fixtures', 'memo', name + '.json'), JSON.stringify(got));
      console.log(`  ${name}: ${(JSON.stringify(got).length / 1024).toFixed(0)} KB, ${got.numbers.length} numbers`);
    }
  } finally { srv.kill(); }
  process.exit(bad ? 1 : 0);
})();
