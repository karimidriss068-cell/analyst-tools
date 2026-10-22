'use strict';
// Which build made a memo: the commit and build time written by scripts/build-dist.js into lib/build.json (deployed copies), else the local git commit
// (development), plus the Vercel deployment id when the platform exposes it. Printed in every memo footer as "Tool version X · build Y".
let cached = null;
function buildInfo() {
  if (cached) return cached;
  let b = null;
  try { b = require('./build.json'); } catch (e) { /* not a built copy */ }
  if (!b) { try { b = { commit: require('child_process').execSync('git rev-parse --short HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() + '-local', built_at: null }; } catch (e) { b = { commit: 'unknown', built_at: null }; } }
  const dep = process.env.VERCEL_DEPLOYMENT_ID || null;
  cached = { commit: b.commit, built_at: b.built_at || null, deployment: dep, id: b.commit + (dep ? ' (' + dep + ')' : '') };
  return cached;
}
const footerLine = memo => `Tool version ${(memo && memo.version) || 'n/a'} · build ${(memo && memo.build && memo.build.id) || 'not recorded'}`;
module.exports = { buildInfo, footerLine };
