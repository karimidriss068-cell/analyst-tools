'use strict';
// Builds an offline fixture (SEC companyconcept JSON per tag) so tests are deterministic and need no network.
// usage: node scripts/fetch-fixture.js <cik10> <outdir> <Tag> [Tag ...]
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const [cik, out, ...tags] = process.argv.slice(2);
const UA = process.env.SEC_USER_AGENT || 'AnalystTools/0.1 (educational test app; contact karimidriss068@gmail.com)';
fs.mkdirSync(out, { recursive: true });
for (const tag of tags) {
  const f = path.join(out, tag + '.json');
  if (fs.existsSync(f) && fs.statSync(f).size > 100) continue;
  for (let i = 0; i < 5; i++) {
    try {
      const body = execFileSync('curl', ['-s', '-m', '90', '-A', UA, '--compressed', `https://data.sec.gov/api/xbrl/companyconcept/CIK${cik}/us-gaap/${tag}.json`], { maxBuffer: 1 << 28 }).toString();
      if (body.startsWith('{')) { fs.writeFileSync(f, body); console.log('ok', tag, body.length); break; }
      if (body.includes('NoSuchKey') || body.includes('<Code>')) { console.log('absent', tag); fs.writeFileSync(f + '.absent', ''); break; }
    } catch (e) { /* retry */ }
  }
}
