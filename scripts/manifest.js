// Prints the Vercel create_deployment "files" array: unchanged files as sha refs, changed files listed separately.
// Usage: node scripts/manifest.js          -> prints refs JSON (to paste) and the list of files to inline
//        node scripts/manifest.js --commit -> records current shas as "deployed" (run after a verified deployment)
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const root = path.join(__dirname, '..', '.dist'); // run scripts/build-dist.js first
const stateFile = path.join(__dirname, 'deployed.json');
const state = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile)) : {};
const files = [];
(function walk(d) { for (const n of fs.readdirSync(d)) { const p = path.join(d, n), rel = path.relative(root, p); if ((d === root && ['node_modules', 'test', 'scripts', 'gpt', 'samples'].includes(n)) || ['STATUS.md', 'package-lock.json', 'README.md'].includes(n) || n.startsWith('.')) continue; fs.statSync(p).isDirectory() ? walk(p) : files.push(rel); } })(root);
files.sort();
const cur = {};
for (const f of files) { const b = fs.readFileSync(path.join(root, f)); cur[f] = { sha: crypto.createHash('sha1').update(b).digest('hex'), size: b.length }; }
if (process.argv[2] === '--commit') { fs.writeFileSync(stateFile, JSON.stringify(cur, null, 1)); console.log('committed', files.length); process.exit(); }
const refs = [], inline = [];
for (const f of files) (state[f] && state[f].sha === cur[f].sha ? refs.push({ file: f, sha: cur[f].sha, size: cur[f].size }) : inline.push(f));
console.log(JSON.stringify(refs));
console.log('INLINE:', inline.join(' '));
console.log('SHAS:', inline.map(f => cur[f].sha.slice(0, 8) + ' ' + f).join('; '));
