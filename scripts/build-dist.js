// Builds .dist/ = the exact files that get deployed. Files listed in scripts/minified.json are minified (esbuild / html-minifier-terser)
// to keep create_deployment payloads small; everything else is copied verbatim. Sources in git stay readable.
// Usage: node scripts/build-dist.js   (needs esbuild + html-minifier-terser: NODE_PATH=/tmp/val/node_modules or npm i -D)
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), dist = path.join(root, '.dist');
const listFile = path.join(__dirname, 'minified.json');
const MIN = new Set(fs.existsSync(listFile) ? JSON.parse(fs.readFileSync(listFile)) : []);
const esbuild = require('esbuild');
const { minify: hmin } = require('html-minifier-terser');
fs.rmSync(dist, { recursive: true, force: true });
const files = [];
(function walk(d) { for (const n of fs.readdirSync(d)) { const p = path.join(d, n), rel = path.relative(root, p); if ((d === root && ['node_modules', 'test', 'scripts', 'gpt', 'samples', 'docs', 'snapshots', 'config'].includes(n)) || ['STATUS.md', 'package-lock.json', 'README.md', 'CHANGELOG.md', 'PROGRESS.md', 'CLAUDE-ALIGNMENT-BRIEF.md', 'GOAL.md'].includes(n) || n.startsWith('.')) continue; fs.statSync(p).isDirectory() ? walk(p) : files.push(rel); } })(root);
(async () => {
  for (const f of files.sort()) {
    const src = path.join(root, f), out = path.join(dist, f); fs.mkdirSync(path.dirname(out), { recursive: true });
    if (!MIN.has(f)) { fs.copyFileSync(src, out); continue; }
    const txt = fs.readFileSync(src, 'utf8'); let res = txt;
    if (f.endsWith('.js')) res = esbuild.transformSync(txt, { minify: true, target: f.startsWith('public/') ? 'es2019' : 'node20', legalComments: 'none', format: f.startsWith('public/') ? undefined : 'cjs' }).code;
    else if (f.endsWith('.css')) res = esbuild.transformSync(txt, { loader: 'css', minify: true }).code;
    else if (f.endsWith('.html')) res = await hmin(txt, { collapseWhitespace: true, conservativeCollapse: true, removeComments: true, minifyCSS: true, minifyJS: { compress: true, mangle: true }, keepClosingSlash: false });
    fs.writeFileSync(out, res);
  }
  // the build stamp printed in every memo footer (lib/build-info.js): the commit the build was made from and when
  let commit = 'unknown'; try { commit = require('child_process').execSync('git rev-parse --short HEAD', { cwd: root }).toString().trim(); const dirty = require('child_process').execSync('git status --porcelain -- lib api public', { cwd: root }).toString().trim(); if (dirty) commit += '-dirty'; } catch (e) { /* no git */ }
  fs.writeFileSync(path.join(dist, 'lib', 'build.json'), JSON.stringify({ commit, built_at: new Date().toISOString() }) + '\n');
  console.log('dist files', files.length, 'minified', files.filter(f => MIN.has(f)).length);
})().catch(e => { console.error(e); process.exit(1); });
