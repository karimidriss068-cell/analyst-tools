#!/usr/bin/env node
'use strict';
// npm run audit : runs everything and writes docs/audits/release-audit.md. Exit code 1 if any check FAILS.
// Three outcomes only: PASS, FAIL, NOT VERIFIED (with a reason). A NOT VERIFIED is never promoted to PASS.
//   --offline        do not start a server or call SEC / price feeds (live checks become NOT VERIFIED with that reason)
//   --skip-browser   skip the Playwright suites (NOT VERIFIED)
//   --only gates     run only the frozen-memo tag gate and number-register checks (fast; used by the self-test canary)
//   --break untagged|value|source   mutate the frozen memos before the gates, to prove the audit fails (used by the self-test)
//   --no-write       do not write the report / traceability file
//   --expect-prod ID which production deployment must be live (default dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn, version 0.3.0). After a promotion pass the
//                    promoted deployment's id: it must be live at this checkout's version. Any other id or version FAILS.
//   --expect-prod-version V  the version that production must report (default: 0.3.0 for dpl_3neVPEH5, else this checkout's version)
//   --base URL       audit a deployed copy (e.g. a Vercel preview): browser suites, error cases and the F1-F7 re-check run against URL;
//                    unit tests and frozen-memo gates still run on the local checkout. Report goes to docs/audits/release-audit-preview.md
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const flag = n => args.includes('--' + n);
const opt = n => { const i = args.indexOf('--' + n); return i >= 0 ? args[i + 1] : null; };
const BASE = opt('base');
const OLD_PROD = { id: 'dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn', version: '0.3.0' };
const EXPECT_PROD = opt('expect-prod') || OLD_PROD.id;
const EXPECT_PROD_VERSION = opt('expect-prod-version'); // default: 0.3.0 for the original production, otherwise this checkout's version
if (BASE) process.env.BASE_URL = BASE;
const OFFLINE = flag('offline'), SKIP_BROWSER = flag('skip-browser') || OFFLINE, ONLY = opt('only'), BREAK = opt('break'), NOWRITE = flag('no-write');

const R = []; // {group, id, status, detail, reason}
const rec = (group, id, status, detail, reason) => { R.push({ group, id, status, detail: String(detail == null ? '' : detail).replace(/\s+/g, ' ').slice(0, 400), reason: reason || null }); };
const pass = (g, id, d) => rec(g, id, 'PASS', d);
const fail = (g, id, d) => rec(g, id, 'FAIL', d);
const nv = (g, id, reason, d) => rec(g, id, 'NOT VERIFIED', d || '', reason);
const t0 = Date.now();
const BASE_VERSION = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const log = m => process.stderr.write(`[audit ${((Date.now() - t0) / 1000).toFixed(0)}s] ${m}\n`);

const { sanitizeSettings } = require('../lib/memo/settings');
const D = require('../lib/memo/docmodel');
const sector = require('../lib/memo/sector');
const TC = require('../lib/memo/tagcheck');
const V = require('../lib/ai/validate');
const PS = require('../lib/memo/peerstats');
const FX = path.join(root, 'test', 'fixtures', 'memo');
const clone = o => JSON.parse(JSON.stringify(o));
const loadFixtures = () => fs.readdirSync(FX).filter(f => f.endsWith('.json')).sort().map(f => ({ name: f, memo: JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8')) }));
const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
const buildModel = (memo, template = 'full') => sector.injectDoc(D.build(memo, sanitizeSettings({ template }), { prior: null }), memo);

// ---------------------------------------------------------------- number-register invariants
const STATUSES = new Set(['VERIFIED', 'SOURCED', 'DERIVED', 'UNVERIFIED', 'FLAGGED', 'NOT_FOUND', 'MODEL', 'ASSUMPTION']);
function checkRegister(memo) {
  const bad = [];
  const nums = memo.numbers || [];
  const ids = new Set();
  for (const n of nums) {
    const where = `${n.key || n.label}`;
    if (!STATUSES.has(n.status)) bad.push(`${where}: unknown status ${n.status}`);
    if (!n.label) bad.push(`${where}: no label`);
    if (n.status === 'NOT_FOUND') continue;
    if (!n.display || /NaN|undefined|Infinity/.test(String(n.display))) bad.push(`${where}: bad display "${n.display}"`);
    if (['VERIFIED', 'SOURCED', 'DERIVED', 'UNVERIFIED'].includes(n.status)) {
      const s = n.src;
      if (!s || !(s.url || s.accn)) bad.push(`${where}: ${n.status} number has no source`);
      else if (s.url && !/^https:\/\//.test(s.url)) bad.push(`${where}: source url not https`);
    }
    if (n.status === 'VERIFIED' && !n.method) bad.push(`${where}: VERIFIED without a method`);
    // display must equal the value it claims to show (same rounding)
    if (typeof n.value === 'number' && Number.isFinite(n.value) && n.display) {
      const e = V.extract(String(n.display));
      const one = e.find(x => ['money', 'pct', 'mult', 'plain$', 'plain'].includes(x.cls));
      if (one) {
        let want = null;
        if (n.unit === 'USD m' && one.cls === 'money') want = n.value;
        else if (['%', 'pct', 'ratio'].includes(n.unit) && one.cls === 'pct') want = n.value * 100;
        else if (n.unit === 'x' && one.cls === 'mult') want = n.value;
        else if (['USD', 'USD/share'].includes(n.unit) && one.cls === 'plain$') want = n.value;
        if (want != null && Math.abs(one.value - want) > Math.max(Math.abs(want) * 0.006, 0.5 * Math.pow(10, -one.dec) + 1e-9)) bad.push(`${where}: display "${n.display}" does not equal value ${want}`);
      }
    }
  }
  const ver = memo.verification || {};
  const cnt = s => nums.filter(n => n.status === s).length;
  if (ver.verified !== cnt('VERIFIED')) bad.push(`verification.verified ${ver.verified} != register ${cnt('VERIFIED')}`);
  if (ver.notfound !== cnt('NOT_FOUND')) bad.push(`verification.notfound ${ver.notfound} != register ${cnt('NOT_FOUND')}`);
  const countable = nums.filter(n => ['VERIFIED', 'SOURCED', 'UNVERIFIED', 'DERIVED'].includes(n.status)).length; // what assemble.js counts as "total"
  if (ver.total !== countable) bad.push(`verification.total ${ver.total} != register ${countable}`);
  const sid = new Set();
  for (const s of memo.sources || []) { if (sid.has(s.id)) bad.push('duplicate source id ' + s.id); sid.add(s.id); }
  return bad;
}

// the same gate the real checks and the canaries use
function gate(memo, template = 'full') {
  const model = buildModel(memo, template);
  const tag = TC.check(model.blocks);
  return { tag, register: checkRegister(memo), sections: model.sections ? model.sections.length : 0, model };
}

function breakMemo(memo, how) {
  const m = clone(memo);
  if (how === 'value') { const n = m.numbers.find(x => x.unit === 'USD m' && typeof x.value === 'number' && x.status !== 'NOT_FOUND'); if (n) n.value = n.value * 1.07; }
  if (how === 'source') { const n = m.numbers.find(x => x.status === 'SOURCED' && x.src); if (n) delete n.src; }
  return m;
}

// ---------------------------------------------------------------- A. unit and integration tests
function runNode(file, extra = []) {
  const r = spawnSync(process.execPath, [file, ...extra], { cwd: root, encoding: 'utf8', timeout: 25 * 60e3, maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
}
function testSuites() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const list = (/for f in (.*?); do/.exec(pkg.scripts.test) || [])[1].split(/\s+/);
  let p = 0, f = 0;
  for (const file of list) {
    const r = runNode(file);
    const m = [...r.out.matchAll(/(\d+) passed, (\d+) failed/g)].pop();
    const pp = m ? +m[1] : 0, ff = m ? +m[2] : 1;
    p += pp; f += ff;
    if (r.code === 0 && m && ff === 0) pass('Unit and integration tests', file, `${pp} passed`);
    else fail('Unit and integration tests', file, m ? `${pp} passed, ${ff} failed` : 'no summary line; exit ' + r.code + ': ' + r.out.slice(-200));
  }
  log(`unit/integration: ${p} passed, ${f} failed in ${list.length} files`);
}

// ---------------------------------------------------------------- B. browser
function browserSuites() {
  const suites = [
    ['test/smoke-browser.js', 'JNJ flow, drivers, release tables, peer toggle (desktop)'],
    ['test/smoke-phase4.js', 'settings NM limits -> memo -> 13-section tagged preview'],
    ['test/smoke-phase5.js', 'click-to-source, verification, coverage, AI off/on (mock)'],
    ['test/smoke-audit.js', 'JNJ flow desktop + mobile 390px: peers, assumptions, source links, panels, Word download'],
    ['test/smoke-pages.js', 'every public page: loads, no console errors, no failed requests, 390 px overflow, favicons / og images / manifest'],
  ];
  for (const [file, what] of suites) {
    if (SKIP_BROWSER) { nv('Browser (memo.html)', file, OFFLINE ? 'offline mode: browser suites use live SEC data' : '--skip-browser given', what); continue; }
    log('browser: ' + file);
    const r = runNode(file);
    const checks = [...r.out.matchAll(/::check:: (\S+) \| (PASS|FAIL) \| (.*)/g)];
    if (checks.length) {
      for (const c of checks) (c[2] === 'PASS' ? pass : fail)('Browser (memo.html)', c[1], c[3]);
      if (r.code !== 0 && !checks.some(c => c[2] === 'FAIL')) fail('Browser (memo.html)', file, 'exit ' + r.code + ': ' + r.out.slice(-200));
    } else if (r.code === 0) pass('Browser (memo.html)', file, what);
    else fail('Browser (memo.html)', file, (/FAIL[^\n]*/.exec(r.out) || [r.out.slice(-200)])[0]);
  }
}

// ---------------------------------------------------------------- C. frozen-memo gates
function gates() {
  const fx = loadFixtures();
  for (const { name, memo: m0 } of fx) {
    const memo = BREAK ? breakMemo(m0, BREAK) : m0;
    for (const tmpl of ['full', 'default', 'boutique']) {
      const g = gate(memo, tmpl);
      if (BREAK === 'untagged' && tmpl === 'full') g.tag.violations.push(...TC.check([{ k: 'h1', t: '1. X' }, { k: 'p', r: [{ t: 'Injected number 42.7% with no tag.' }] }]).violations);
      const ok = g.tag.violations.length === 0;
      (ok ? pass : fail)('Tag gate (frozen memos)', `${name} / ${tmpl}`, ok ? `${g.tag.units} numeric units, all tagged, every [F] a link` : g.tag.violations.slice(0, 2).map(v => v.why + ': ' + v.text.slice(0, 60)).join(' || '));
    }
    const reg = checkRegister(memo);
    (reg.length ? fail : pass)('Number register (frozen memos)', name, reg.length ? reg.slice(0, 3).join(' || ') : `${memo.numbers.length} numbers: status, source, display = value, counts reconcile`);
    const m13 = gate(memo).sections === 13;
    (m13 ? pass : fail)('Tag gate (frozen memos)', `${name} has 13 sections`, m13 ? '13 sections' : 'section count wrong');
  }
}

// ---------------------------------------------------------------- D. exports
function exportsCheck() {
  const keep = fs.mkdtempSync(path.join(require('os').tmpdir(), 'audit-exports-'));
  const r = runNode('test/render-validate.js', ['--keep', keep]);
  let results = [];
  try { results = JSON.parse(fs.readFileSync(path.join(keep, 'render-validate-results.json'), 'utf8')); } catch (e) { /* ignore */ }
  if (!results.length) { fail('Exports (Word, PDF, Excel, HTML)', 'render-validate', 'no results: ' + r.out.slice(-200)); return keep; }
  for (const x of results) (x.ok ? pass : fail)('Exports (Word, PDF, Excel, HTML)', x.name, x.info);
  // xlsx: no cell holds an Excel error value
  try {
    const ExcelJS = require('exceljs');
    return Promise.all(fs.readdirSync(keep).filter(f => f.endsWith('.xlsx')).map(async f => {
      const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path.join(keep, f));
      let errors = 0, formulas = 0;
      wb.eachSheet(ws => ws.eachRow(row => row.eachCell(c => { const v = c.value; if (v && typeof v === 'object') { if (v.error) errors++; if (v.formula || v.sharedFormula) { formulas++; if (v.result && v.result.error) errors++; } } })));
      (errors ? fail : pass)('Exports (Word, PDF, Excel, HTML)', `${f}: no error cells`, errors ? errors + ' error values' : `${formulas} formulas, 0 error values stored`);
    })).then(() => {
      nv('Exports (Word, PDF, Excel, HTML)', 'Excel formula results', 'formulas are recalculated by Excel on open (fullCalcOnLoad); this audit has no spreadsheet engine, so computed formula values were not independently evaluated');
      nv('Exports (Word, PDF, Excel, HTML)', 'Word / Acrobat rendering', 'no Microsoft Word or Acrobat in this environment; files were validated structurally (zip, XML parts, relationships, pdf-lib load) and the PDF pages were rasterised, not opened in the vendor applications');
      return keep;
    });
  } catch (e) { fail('Exports (Word, PDF, Excel, HTML)', 'xlsx error-cell scan', e.message); return keep; }
}

// ---------------------------------------------------------------- E. security
function security() {
  const G = 'Security';
  const sh = (c, a, o = {}) => spawnSync(c, a, { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, ...o });
  const SECRET = [
    ['Anthropic key', /sk-ant-[A-Za-z0-9_-]{20,}/], ['OpenAI-style key', /sk-[A-Za-z0-9]{40,}/], ['GitHub token', /gh[pousr]_[A-Za-z0-9]{30,}/], ['AWS access key', /AKIA[0-9A-Z]{16}/],
    ['private key block', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/], ['Slack token', /xox[baprs]-[A-Za-z0-9-]{10,}/],
    ['hard-coded key assignment', /(?:api[_-]?key|secret|token|password)["']?\s*[:=]\s*["'][A-Za-z0-9_\-]{24,}["']/i],
  ];
  const files = sh('git', ['ls-files', '-z']).stdout.split('\0').filter(Boolean);
  const badName = files.filter(f => /(^|\/)\.env(\.|$)|\.pem$|\.p12$|\.key$|id_rsa|\.tgz$|\.tar(\.gz)?$|\.zip$/i.test(f));
  (badName.length ? fail : pass)(G, 'tracked file names', badName.length ? badName.join(', ') : `${files.length} tracked files: no .env, key, archive or certificate files`);
  const hits = [];
  for (const f of files) {
    if (/\.(png|jpg|jpeg|gif|ico|woff2?|pdf|docx|xlsx)$/i.test(f)) continue;
    let s; try { s = fs.readFileSync(path.join(root, f), 'utf8'); } catch (e) { continue; }
    if (s.length > 4e6) continue;
    for (const [name, re] of SECRET) { const m = re.exec(s); if (m) hits.push(`${f}: ${name}`); }
  }
  (hits.length ? fail : pass)(G, 'tracked file contents', hits.length ? hits.slice(0, 5).join('; ') : 'no key, token or private-key patterns');
  const alpha = files.filter(f => !/^(scripts\/release-audit\.js|docs\/)/.test(f)).filter(f => { try { return /alphasense/i.test(fs.readFileSync(path.join(root, f), 'utf8')); } catch (e) { return false; } });
  (alpha.length ? fail : pass)(G, 'no AlphaSense material', alpha.length ? alpha.join(', ') : 'no tracked source or test file mentions it');
  // history
  const h = sh('git', ['log', '--all', '-p', '--no-color', '--pretty=format:@@%h']);
  const hh = new Set();
  if (h.status === 0) for (const line of h.stdout.split('\n')) { if (!/^[+]/.test(line) || /^\+\+\+/.test(line)) continue; for (const [name, re] of SECRET) if (re.test(line)) hh.add(name); }
  const nCommits = (sh('git', ['rev-list', '--all', '--count']).stdout || '').trim();
  if (h.status !== 0) nv(G, 'git history', 'git log failed: ' + (h.stderr || '').slice(0, 100));
  else (hh.size ? fail : pass)(G, 'git history', hh.size ? [...hh].join(', ') : `${nCommits} commits, all added lines scanned: no secret patterns`);
  const ign = (fs.existsSync(path.join(root, '.gitignore')) ? fs.readFileSync(path.join(root, '.gitignore'), 'utf8') : '');
  const need = ['.env', 'node_modules', '*.tgz'];
  const missing = need.filter(n => !ign.split('\n').some(l => l.trim() === n || l.trim() === n + '/' || l.trim() === '/' + n || (n === '.env' && /^\.env/.test(l.trim()))));
  (missing.length ? fail : pass)(G, '.gitignore', missing.length ? 'missing ' + missing.join(', ') : 'covers .env, node_modules, *.tgz');
  // browser never receives the key: the key name appears only in server files
  const clientFiles = fs.readdirSync(path.join(root, 'public')).filter(f => /\.(js|html)$/.test(f));
  const leak = clientFiles.filter(f => /ANTHROPIC_API_KEY/.test(fs.readFileSync(path.join(root, 'public', f), 'utf8')));
  (leak.length ? fail : pass)(G, 'API key name absent from browser code', leak.length ? leak.join(', ') : `${clientFiles.length} files in public/ do not reference it`);
  // npm audit
  if (OFFLINE) nv(G, 'npm audit', 'offline mode');
  else {
    const a = sh('npm', ['audit', '--json'], { timeout: 120000 });
    try {
      const j = JSON.parse(a.stdout);
      if (j.error) nv(G, 'npm audit', 'registry unreachable or audit endpoint error: ' + (j.error.summary || j.error.code || '').slice(0, 120));
      else {
        const v = (j.metadata && j.metadata.vulnerabilities) || {};
        const sev = ['info', 'low', 'moderate', 'high', 'critical'].map(k => `${k} ${v[k] || 0}`).join(', ');
        const serious = (v.high || 0) + (v.critical || 0);
        (serious ? fail : pass)(G, 'npm audit', `${sev}; ${(j.metadata && j.metadata.dependencies && j.metadata.dependencies.total) || '?'} dependencies`);
        if ((v.moderate || 0) + (v.low || 0)) rec(G, 'npm audit: moderate/low findings', 'PASS', 'listed, not failing: ' + Object.keys(j.vulnerabilities || {}).slice(0, 6).join(', '));
      }
    } catch (e) { nv(G, 'npm audit', 'could not parse npm audit output (offline or registry blocked): ' + (a.stderr || a.stdout || '').slice(0, 120)); }
  }
}

async function secRateLimits() {
  const G = 'Security';
  const stamps = [], uas = [];
  const realFetch = global.fetch;
  global.fetch = async (url, o) => { stamps.push(Date.now()); uas.push((o && o.headers && o.headers['User-Agent']) || ''); return { ok: true, status: 200, json: async () => ({}), text: async () => '' }; };
  try {
    delete require.cache[require.resolve('../lib/sec')];
    const { secFetch } = require('../lib/sec');
    await Promise.all(Array.from({ length: 24 }, (_, i) => secFetch('https://data.sec.gov/test/' + i, { ttlMs: 0 })));
    stamps.sort((a, b) => a - b);
    const gaps = stamps.slice(1).map((t, i) => t - stamps[i]);
    const minGap = Math.min(...gaps), span = (stamps[stamps.length - 1] - stamps[0]) / 1000;
    const rate = (stamps.length - 1) / span;
    (rate <= 8.5 && minGap >= 100 ? pass : fail)(G, 'SEC rate limit honoured', `${stamps.length} concurrent requests spaced to ${rate.toFixed(1)} req/s (SEC limit 10/s); min gap ${minGap} ms`);
    const ua = uas[0] || '';
    (/@/.test(ua) && uas.every(u => u === ua) ? pass : fail)(G, 'SEC User-Agent with contact', ua ? `"${ua.slice(0, 80)}" on all ${uas.length} requests` : 'none sent');
    // 429 -> retry with back-off, then a clear error, never a crash
    let n429 = 0;
    global.fetch = async () => { n429++; return { ok: false, status: 429, json: async () => ({}), text: async () => '' }; };
    const t = Date.now();
    let err = null; try { await secFetch('https://data.sec.gov/test/429', { ttlMs: 0 }); } catch (e) { err = e; }
    (err && err.code === 'sec_rate_limited' && n429 === 3 && Date.now() - t >= 3000 ? pass : fail)(G, 'SEC 429 handling', err ? `${err.code} after ${n429} tries with back-off ${((Date.now() - t) / 1000).toFixed(1)}s` : 'no error raised');
  } catch (e) { fail(G, 'SEC rate-limit test', e.message); }
  finally { global.fetch = realFetch; delete require.cache[require.resolve('../lib/sec')]; }
  // every other outbound fetch is a non-SEC host
  const grep = spawnSync('grep', ['-rn', '--include=*.js', 'fetch(', 'lib', 'api'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(l => l && !/^lib\/sec\.js/.test(l) && !/^\s*\/\//.test(l.split(':').slice(2).join(':')));
  const sec = grep.filter(l => /sec\.gov/.test(l));
  (sec.length ? fail : pass)(G, 'no SEC request bypasses the limiter', sec.length ? sec.slice(0, 2).join(' | ') : `${grep.length} other fetch call sites, none targets sec.gov`);
}

// ---------------------------------------------------------------- F. error cases
async function startServer(port) {
  const srv = spawn(process.execPath, [path.join(root, 'test', 'server.js')], { env: { ...process.env, PORT: String(port), AI_NARRATIVE: '', ANTHROPIC_API_KEY: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let l = ''; srv.stdout.on('data', d => (l += d)); srv.stderr.on('data', d => (l += d));
  for (let i = 0; i < 60 && !/listening/.test(l); i++) await new Promise(r => setTimeout(r, 100));
  if (!/listening/.test(l)) { srv.kill(); throw new Error('server did not start: ' + l.slice(0, 200)); }
  return srv;
}
// A pooled keep-alive connection that the server closed while the audit was busy elsewhere fails with EPIPE / ECONNRESET on first reuse: retry once or twice.
const get = async (url, o = {}) => {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(o.timeout || 120000), ...o });
      let j = null; const t = await r.text(); try { j = JSON.parse(t); } catch (e) { /* not json */ }
      return { status: r.status, json: j, text: t };
    } catch (e) {
      const code = e.cause && e.cause.code;
      if (attempt >= 2 || !/EPIPE|ECONNRESET|UND_ERR_SOCKET/.test(String(code))) throw e;
    }
  }
};

async function errorCases(base) {
  const G = 'Error cases';
  const structured = (r, codes) => r.json && r.json.ok === false && r.json.error && r.json.error.code && r.json.error.message && (!codes || codes.includes(r.status));
  if (base) {
    let r = await get(`${base}/api/memo?stage=filings&ticker=ZZZZQ&depth=quick`);
    (structured(r, [404]) ? pass : fail)(G, 'unknown ticker', `HTTP ${r.status} ${r.json && r.json.error ? r.json.error.code + ': ' + r.json.error.message.slice(0, 80) : r.text.slice(0, 80)}`);
    r = await get(`${base}/api/memo?stage=filings&ticker=JNJ&depth=bogus`);
    (structured(r, [400]) ? pass : fail)(G, 'bad depth', `HTTP ${r.status} ${r.json && r.json.error ? r.json.error.code : r.text.slice(0, 60)}`);
    r = await get(`${base}/api/memo?stage=filings&depth=quick`);
    (structured(r, [400]) ? pass : fail)(G, 'missing ticker', `HTTP ${r.status} ${r.json && r.json.error ? r.json.error.code : r.text.slice(0, 60)}`);
    r = await get(`${base}/api/memo?stage=filings&ticker=${encodeURIComponent('../../etc/passwd')}&depth=quick`);
    (structured(r, [400, 404]) ? pass : fail)(G, 'hostile ticker string', `HTTP ${r.status} ${r.json && r.json.error ? r.json.error.code : r.text.slice(0, 60)}`);
    r = await get(`${base}/api/memo?format=docx`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"memo":{"x":1}}' });
    (structured(r, [400]) ? pass : fail)(G, 'render with a malformed memo', `HTTP ${r.status} ${r.json && r.json.error ? r.json.error.code : r.text.slice(0, 60)}`);
    // bad NM limits through the real valuation stage
    r = await get(`${base}/api/memo?stage=valuation`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ticker: 'JNJ', depth: 'quick', nm: 'abc,-5,99999' }) });
    const nm = r.json && ((r.json.data && r.json.data.nm_limits) || r.json.nm_limits);
    (r.status === 200 && nm && nm.ev_to_ebitda === 60 && nm.pe_ratio === 80 && nm.ev_to_revenue === 30 ? pass : fail)(G, 'bad NM limits via API', r.status === 200 ? 'garbage limits fall back to 60/80/30: ' + JSON.stringify(nm) : `HTTP ${r.status}`);
  } else {
    for (const id of ['unknown ticker', 'bad depth', 'missing ticker', 'hostile ticker string', 'render with a malformed memo', 'bad NM limits via API']) nv(G, id, 'offline mode: needs the local server');
  }
  // bad NM limits, unit level
  const L = PS.normLimits({ ev_to_ebitda: -3, pe_ratio: 'x', ev_to_revenue: 1e9 });
  (L.ev_to_ebitda === 60 && L.pe_ratio === 80 && L.ev_to_revenue === 30 ? pass : fail)(G, 'bad NM limits (unit)', JSON.stringify(L));
  // empty / hostile settings still render every format
  try {
    const memo = loadFixtures()[0].memo;
    const { renderDocx } = require('../lib/memo/render-docx'), { renderPdf } = require('../lib/memo/render-pdf'), { renderXlsx } = require('../lib/memo/render-xlsx'), { renderHtml } = require('../lib/memo/render-html');
    for (const [name, inp] of [['empty object', {}], ['null', null], ['hostile values', { template: '<script>', accent: 'red;}', logo: 'data:text/html;base64,AAAA', firm: 'x'.repeat(500), ratings: 5 }]]) {
      const s = sanitizeSettings(inp);
      const model = sector.injectDoc(D.build(memo, s, {}), memo);
      const d = await renderDocx(model, memo, s), p = await renderPdf(model, memo, s), x = await renderXlsx(memo, s), h = renderHtml(model, memo, s);
      const ok = d.slice(0, 2).toString() === 'PK' && Buffer.from(p.bytes).slice(0, 4).toString() === '%PDF' && x.slice(0, 2).toString() === 'PK' && /<main/.test(h) && !/<script/i.test(h) && s.template === 'full' && /^#[0-9a-fA-F]{6}$/.test(s.accent);
      (ok ? pass : fail)(G, `settings: ${name}`, ok ? 'all four formats render; defaults applied' : 'render or sanitising failed');
    }
  } catch (e) { fail(G, 'settings rendering', e.message); }
  // SEC unreachable (simulated): secFetch raises a clear error; the API returns JSON, not a crash
  const realFetch = global.fetch;
  try {
    global.fetch = async () => { throw new Error('getaddrinfo ENOTFOUND www.sec.gov'); };
    delete require.cache[require.resolve('../lib/sec')];
    const sec = require('../lib/sec');
    let err = null; try { await sec.secFetch('https://data.sec.gov/x', { ttlMs: 0, retries: 0 }); } catch (e) { err = e; }
    (err && err.code === 'sec_unreachable' && err.status === 502 ? pass : fail)(G, 'SEC unreachable (simulated): fetch layer', err ? `${err.status} ${err.code}: ${err.message.slice(0, 70)}` : 'no error');
    const memoApi = require('../api/memo');
    const out = await new Promise(resolve => {
      const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, getHeader(k) { return this.headers[k]; }, end(b) { resolve({ status: this.statusCode, body: String(b || '') }); }, write() {} };
      Promise.resolve(memoApi({ method: 'GET', url: '/api/memo?stage=filings&ticker=JNJ&depth=quick', query: { stage: 'filings', ticker: 'JNJ', depth: 'quick' }, headers: {} }, res)).catch(e => resolve({ status: 'THROWN', body: e.message }));
      setTimeout(() => resolve({ status: 'TIMEOUT', body: '' }), 60000);
    });
    let j = null; try { j = JSON.parse(out.body); } catch (e) { /* ignore */ }
    ((out.status === 502 || out.status === 503 || out.status === 404) && j && j.ok === false && j.error && j.error.code ? pass : fail)(G, 'SEC unreachable (simulated): API response', `HTTP ${out.status} ${j && j.error ? j.error.code : out.body.slice(0, 80)}`);
  } catch (e) { fail(G, 'SEC unreachable (simulated)', e.message); }
  finally { global.fetch = realFetch; delete require.cache[require.resolve('../lib/sec')]; }
  // a ticker with no filings: patch the provider to return an empty filing index and no facts
  try {
    const edgar = require('../lib/providers/edgar');
    const keep = { resolveEntity: edgar.resolveEntity, getFilingIndex: edgar.getFilingIndex, getFacts: edgar.getFacts };
    edgar.resolveEntity = async t => ({ cik: '0000000001', ticker: t, name: 'NOFILINGS HOLDINGS INC' });
    edgar.getFilingIndex = async () => ({ name: 'NOFILINGS HOLDINGS INC', sic: '6770', sicDescription: 'Blank Checks', filings: { recent: { form: [], accessionNumber: [], filingDate: [], reportDate: [], primaryDocument: [], items: [] } } });
    edgar.getFacts = async () => ({ facts: {} });
    const memoApi = require('../api/memo');
    const out = await new Promise(resolve => {
      const res = { statusCode: 200, headers: {}, setHeader(k, v) { this.headers[k] = v; }, getHeader(k) { return this.headers[k]; }, end(b) { resolve({ status: this.statusCode, body: String(b || '') }); }, write() {} };
      const q = { ticker: 'NOFIL', depth: 'quick', format: 'json' };
      Promise.resolve(memoApi({ method: 'GET', url: '/api/memo?' + new URLSearchParams(q), query: q, headers: {} }, res)).catch(e => resolve({ status: 'THROWN', body: e.message }));
      setTimeout(() => resolve({ status: 'TIMEOUT', body: '' }), 90000);
    });
    Object.assign(edgar, keep);
    let j = null; try { j = JSON.parse(out.body); } catch (e) { /* ignore */ }
    if (j && j.numbers && j.entity) {
      const model = buildModel(j);
      const g = TC.check(model.blocks);
      const nfs = model.blocks.filter(b => b.nf).length;
      (model.sections.length === 13 && g.violations.length === 0 && nfs >= 5 ? pass : fail)(G, 'ticker with no filings', `memo built with ${j.failed_modules ? j.failed_modules.length : 0} failed modules; 13 sections, ${nfs} not-found lines, 0 tag violations`);
    } else if (j && j.ok === false && j.error && j.error.code && [404, 422, 502].includes(out.status)) pass(G, 'ticker with no filings', `clean refusal: HTTP ${out.status} ${j.error.code}: ${j.error.message.slice(0, 80)}`);
    else fail(G, 'ticker with no filings', `HTTP ${out.status} ${out.body.slice(0, 120)}`);
  } catch (e) { fail(G, 'ticker with no filings', e.message); }
}

// ---------------------------------------------------------------- G. canaries
function canaries() {
  const G = 'Canaries (the gates must catch deliberate breakage)';
  const base = loadFixtures().find(f => /jnj/.test(f.name)) || loadFixtures()[0];
  const caught = (id, ok, d) => (ok ? pass : fail)(G, id, ok ? 'caught: ' + d : 'NOT CAUGHT: the gate stayed green on a deliberately broken input');
  const healthy = gate(base.memo);
  if (healthy.tag.violations.length || healthy.register.length) { fail(G, 'baseline is clean', 'the unbroken memo already fails: ' + (healthy.tag.violations[0] || {}).why); return; }
  pass(G, 'baseline is clean', 'unbroken JNJ memo: 0 tag violations, 0 register findings');
  // 1 untagged number
  { const model = buildModel(base.memo); model.blocks.splice(6, 0, { k: 'p', r: [{ t: 'Operating margin reached 31.4% in the quarter.' }] }); const v = TC.check(model.blocks).violations; caught('canary 1: untagged number', v.some(x => /31\.4/.test(x.text)), v.length + ' violation(s)'); }
  // 2 wrong value (display no longer equals value)
  { const m = breakMemo(base.memo, 'value'); const r = checkRegister(m); caught('canary 2: wrong value in the register', r.some(x => /does not equal value/.test(x)), r[0] || ''); }
  // 3 missing source
  { const m = breakMemo(base.memo, 'source'); const r = checkRegister(m); caught('canary 3: SOURCED number without a source', r.some(x => /no source/.test(x)), r[0] || ''); }
  // 4 [F] that is not a click-to-source link
  { const model = buildModel(base.memo); let hit = false; for (const b of model.blocks) { if (hit) break; if (b.k === 'ul') for (const it of b.items) for (const r of it) if (r && r.l && /\[F\]/.test(r.t || '')) { delete r.l; hit = true; break; } } const v = TC.check(model.blocks).violations; caught('canary 4: [F] tag without a link', hit && v.some(x => /click-to-source/.test(x.why)), v.length + ' violation(s)'); }
  // 5 AI invents a number
  { const al = V.allowedFrom(base.memo.numbers); const r = V.validateSentence('Revenue grew 17.3% year over year.', al); caught('canary 5: AI sentence with an invented number', r.ok === false, r.reason); }
  // 6 section silently dropped
  { const model = buildModel(base.memo); const i = model.blocks.findIndex(b => b.k === 'h1' && /^7\. /.test(b.t)); model.blocks.splice(i, 1); const nums = model.blocks.filter(b => b.k === 'h1' && /^\d+\. /.test(b.t)).map(b => parseInt(b.t, 10)).slice(0, 13); caught('canary 6: a section heading removed', nums.join(',') !== '1,2,3,4,5,6,7,8,9,10,11,12,13', 'sections now ' + nums.join(',')); }
  // 7 release row that disagrees with the 10-Q is suppressed
  { const Q = require('../lib/memo/quarter'); const rel = { metrics: { sales: { current: 125200, prior_year: 120000, pct_change: 4 }, net_income: { current: 6529, prior_year: 6000 }, eps: null }, units: 'USD millions', quarter_label: 'Q2 2026', headline: 'x' };
    const facts = null; const lastQ = { end: '2026-07-31', revenue: { v: 177.4e9 }, netIncome: { v: 7.0e9 }, eps: null };
    const p = Q.buildPanel({ release: rel, filing: { filed: '2026-08-20', accession: '0-0-0', url: 'https://www.sec.gov/x' }, filings: [{ form: '10-Q', filed: '2026-09-05' }], lastQuarter: lastQ, facts, exhibitUrl: 'https://www.sec.gov/x' });
    const shown = (p.vs_prior_year || []).length;
    // with no XBRL facts the year-ago check cannot run, so assert the unit guard instead: 125.2B sales vs 177.4B last quarter is dropped or rescaled, never shown at the wrong scale
    caught('canary 7: implausible release scale', shown === 0 || (p.vs_prior_year[0].current >= 0.4 * 177.4e9 && p.vs_prior_year[0].current <= 2.5 * 177.4e9), `rows shown ${shown}`); }
  // 8 the audit itself exits non-zero on a broken memo (self-test)
  // 9 production check: right deployment passes; wrong deployment, wrong version and a missing id are not green
  {
    const exp = { expectId: 'dpl_AAAA', expectVersion: '0.4.0' };
    const okc = evalProduction({ ...exp, gotId: 'dpl_AAAA', gotVersion: '0.4.0' }), wrongId = evalProduction({ ...exp, gotId: 'dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn', gotVersion: '0.4.0' }), wrongVer = evalProduction({ ...exp, gotId: 'dpl_AAAA', gotVersion: '0.3.0' }), noId = evalProduction({ ...exp, gotId: null, gotVersion: '0.4.0' });
    caught('canary 9: production check fails when production is the wrong deployment', okc.ok === true && wrongId.ok === false && wrongVer.ok === false && noId.ok === null, `right id -> PASS; wrong id -> FAIL (${wrongId.detail.slice(0, 70)}); wrong version -> FAIL; id unreadable -> NOT VERIFIED`);
  }
  const self = [];
  for (const how of ['untagged', 'value', 'source']) {
    const r = spawnSync(process.execPath, [__filename, '--only', 'gates', '--break', how, '--no-write'], { cwd: root, encoding: 'utf8', timeout: 300000 });
    self.push([how, r.status]);
  }
  caught('canary 8: the audit command itself exits non-zero when broken', self.every(([, c]) => c === 1), self.map(([h, c]) => `--break ${h} -> exit ${c}`).join(', '));
}

// ---------------------------------------------------------------- H. accuracy hand check
function accuracy() {
  const G = 'Accuracy (figures vs the 10-K\'s own statements)';
  const tickers = ['JNJ', 'AAPL', 'KO', 'JPM', 'HD', 'CVX', 'WMT'];
  const r = spawnSync(process.execPath, ['scripts/verify-accuracy.js', ...tickers], { cwd: root, encoding: 'utf8', timeout: 600000 });
  const lines = r.stdout.split('\n');
  for (const t of tickers) {
    const l = lines.find(x => x.startsWith(t + ' '));
    if (!l) { nv(G, t, 'verifier produced no line (no snapshot or no 10-K in snapshot): ' + (r.stderr || '').split('\n').find(x => x.startsWith(t)) || '', ''); continue; }
    const m = /(\d+)\/(\d+) match\/explained(?: \+ (\d+) documented gap)?/.exec(l);
    const good = m ? +m[1] + (+m[3] || 0) : 0, total = m ? +m[2] : 8;
    (good === total ? pass : fail)(G, t, l.trim());
  }
  nv(G, 'snapshot freshness', 'figures are read from the 10-K snapshot taken by `npm run refresh` on 2026-10-15 (not re-downloaded by this audit); the 10-K itself is static, but a 10-K/A filed later would not be seen');
}

// ---------------------------------------------------------------- I. director traceability (live)
const ROWS = [];
const row = (n, point, fn) => ROWS.push({ n, point, fn });
function defineTraceability() {
  const num = (q, k) => q && q[k];
  row('F1', "What's going well", ({ m }) => ({ ok: m.story.going_well.length > 0 && m.story.going_well.every(x => x.tag && /\d/.test(x.text)), d: `${m.story.going_well.length} items, e.g. ${(m.story.going_well[0] || {}).text}` }));
  row('F1', "What's getting worse", ({ m }) => ({ ok: m.story.getting_worse.length > 0, d: `${m.story.getting_worse.length} items, e.g. ${(m.story.getting_worse[0] || {}).text}` }));
  row('F1', 'Key debate / what drives the stock', ({ m }) => ({ ok: m.story.key_debate.length > 0, d: `${m.story.key_debate.length} items, e.g. ${(m.story.key_debate[0] || {}).text}` }));
  row('F2', 'Major drugs / device businesses with growth', ({ m }) => { const c = ((m.data.moat || {}).drivers || {}).contributions; const top = (c && c.top_contributors) || []; return { ok: top.length >= 2 && !top.some(x => /Member\b/.test(x.label)), d: `${top.length} contributors: ${top.slice(0, 3).map(x => x.label).join(', ')}` }; });
  row('F2', 'Contribution to total growth', ({ m }) => { const c = ((m.data.moat || {}).drivers || {}).contributions; const t = c && c.top_contributors && c.top_contributors[0]; return { ok: !!(t && typeof t.contribution_pp === 'number'), d: t ? `${t.label}: ${(t.contribution_pp * 100).toFixed(2)} pp of ${(c.total_growth * 100).toFixed(1)}% total growth` : 'none' }; });
  row('F2', 'Link to profit and cash flow', ({ m }) => { const e = ((m.data.moat || {}).drivers || {}).economics || []; return { ok: e.length > 0 && e.some(x => x.profit), d: `${e.length} segments with profit / capex / D&A` }; });
  row('F2', 'Competition', ({ m }) => { const p = (((m.data.moat || {}).drivers || {}).passages || {}).competition; return { ok: !!(p && p.text), d: p ? `10-K passage under "${p.heading}" (${p.text.length} chars)` : 'not extracted for this issuer' }; });
  row('F2', 'Upcoming opportunities / pipeline', ({ m, model }) => {
    const dr = (m.data.moat || {}).drivers || {}, p = (dr.passages || {}).pipeline, md = dr.mdna || {}, rel = (m.latest_quarter || {}).pipeline || {};
    const parts = [];
    if (p && p.text) parts.push(`Item 1 "${p.heading}"`);
    if (md.approvals) parts.push(`MD&A approvals table (${md.approvals.rows.length} rows)`);
    if ((md.sentences || []).length) parts.push(`${md.sentences.length} MD&A event sentences`);
    if ((rel.sentences || []).length) parts.push(`${rel.sentences.length} earnings-release sentences`);
    const shown = model.blocks.some(b => b.k === 'h2' && /Pipeline, regulatory|Regulatory submissions/.test(b.t));
    const nf = model.blocks.some(b => b.nf && /Pipeline, regulatory and launch passages/.test(txt(b.r)));
    return { ok: parts.length > 0 && shown, d: parts.length ? 'quoted, with filing links: ' + parts.join('; ') : 'no pipeline, approval or launch passage found in Item 1, MD&A or the earnings release' + (nf ? '; memo says NOT FOUND with the reason' : '') };
  });
  row('F3', '3-year cash-flow projection, editable', ({ m, mu, haveU }) => ({ ok: haveU && !!(mu.projection && mu.projection.available && mu.projection.rows.length === 3) && m.projection.available === false, d: `empty until you set growth (${m.projection.available === false ? 'yes' : 'NO'}); with test inputs ${mu.projection && mu.projection.rows ? mu.projection.rows.length : 0} projected years; editable in #ptab` }));
  row('F3', 'Dividend sustainability (payout on earnings and FCF, coverage)', ({ m, mu, haveU }) => { const r = m.decision.rows[0]; const sus = (mu.cases && mu.cases.sustainability) || []; return { ok: haveU && !!(r.payout_earnings && r.payout_fcf) && sus.length > 0, d: `payout ${(r.payout_earnings.v * 100).toFixed(1)}% of NI, ${(r.payout_fcf.v * 100).toFixed(1)}% of FCF; ${sus.length} case readings once you set assumptions` }; });
  row('F3', 'Buybacks', ({ m }) => { const r = m.decision.rows[0]; return { ok: !!(r.buybacks && r.buybacks.v != null), d: r.buybacks ? `FY${r.fy} $${Math.round(r.buybacks.v / 1e6).toLocaleString()}M` : 'none' }; });
  row('F3', 'Share count falling?', ({ m }) => { const t = m.decision.trends.share_count; return { ok: !!t, d: t ? `${(t.pct * 100).toFixed(1)}% FY${t.from_fy}-FY${t.to_fy}` : 'none' }; });
  row('F3', 'Debt rising/falling', ({ m }) => { const t = m.decision.trends.net_debt; return { ok: !!t, d: t ? `net debt change $${(t.change / 1e9).toFixed(1)}B FY${t.from_fy}-FY${t.to_fy}` : 'none' }; });
  row('F3', 'ROIC vs cost of capital, formula shown', ({ m, mu, haveU, text }) => { const r = m.decision.rows[0], ru = mu.decision.rows[0]; return { ok: haveU && !!(r.roic && ru.roic_spread) && m.decision.cost_of_capital === null && r.roic_spread == null && /ROIC = operating income/.test(text), d: `ROIC ${(r.roic.v * 100).toFixed(1)}%; no WACC set: no spread; with a WACC of ${(mu.decision.cost_of_capital.value * 100).toFixed(1)}% (${mu.decision.cost_of_capital.basis}) the spread is ${(ru.roic_spread.v * 100).toFixed(1)}pp` }; });
  row('F4', 'Dividends found', ({ m }) => ({ ok: !!(m.data.fin.years[0].dividends), d: m.data.fin.years[0].dividends ? `$${Math.round(m.data.fin.years[0].dividends.v / 1e6).toLocaleString()}M, ${m.data.fin.years[0].dividends.tag}` : 'missing' }));
  row('F4', 'Operating profit', ({ m }) => ({ ok: !!(m.data.fin.years[0].operatingIncome), d: m.data.fin.years[0].operatingIncome ? `$${Math.round(m.data.fin.years[0].operatingIncome.v / 1e6).toLocaleString()}M${m.data.fin.years[0].operatingIncome.derived ? ' (derived)' : ''}` : 'missing' }));
  row('F4', 'ROIC present', ({ m }) => ({ ok: !!(m.decision.rows[0].roic), d: m.decision.rows[0].roic ? `${(m.decision.rows[0].roic.v * 100).toFixed(1)}%` : 'missing' }));
  row('F4', 'R&D not too low', ({ m }) => { const y = m.data.fin.years[0]; return { ok: !!(y.rd && y.revenue && y.rd.v / y.revenue.v > 0.05), d: y.rd ? `$${Math.round(y.rd.v / 1e6).toLocaleString()}M = ${(y.rd.v / y.revenue.v * 100).toFixed(1)}% of revenue` : 'missing' }; });
  row('F5', 'No over/undervalued label on placeholders', ({ m, mu, haveU, text }) => ({ ok: m.call === null && m.model.available === false && !/\b(is|looks|appears)\s+(under|over)valued\b/i.test(text) && haveU && !!mu.call, d: `no inputs: call=${JSON.stringify(m.call)}, forward DCF available=${m.model.available}; with all test inputs and a threshold a label exists: ${mu.call ? mu.call.key : 'none'}` }));
  row('F5', 'Which assumptions lead to which outcome', ({ mu, haveU }) => { const o = mu.outcome_table; return { ok: haveU && !!(o && o.available && o.grid.length === 5 && o.grid[0].length === 5), d: o ? `${o.grid.length}x${o.grid[0].length} grid at WACC ${(o.wacc * 100).toFixed(1)}%` : 'none' }; });
  row('F5', 'Plain-words reverse DCF', ({ m, mu, haveU }) => { const b = mu.business_translation, r = m.reverse_summary; return { ok: haveU && !!(b && b.available && b.lines.length >= 2) && r.available && r.mode === 'range' && /implies/.test(r.headline), d: `no inputs: ${r.headline.slice(0, 110)}; with inputs: ${b ? b.lines[0].slice(0, 80) : 'none'}` }; });
  row('F5', 'Editable assumptions kept', ({ b }) => b['desktop.assumption_edit'] ? { ok: b['desktop.assumption_edit'].ok, d: b['desktop.assumption_edit'].d } : { ok: null, why: 'browser suite did not run' });
  row('F6', 'Extreme valuations handled', ({ m }) => { const s = m.data.val.peer_stats.pe_ratio, L = m.data.val.nm_limits; return { ok: !!(s && typeof s.nm_extreme === 'number' && L), d: `P/E: n=${s.n}, ${s.nm_negative} negative, ${s.nm_extreme} extreme excluded; limits ${JSON.stringify(L)}; median+IQR` }; });
  row('F6', 'Outliers listed and toggleable', ({ b }) => b['desktop.peer_toggle'] ? { ok: b['desktop.peer_toggle'].ok, d: b['desktop.peer_toggle'].d } : { ok: null, why: 'browser suite did not run' });
  row('F6', 'Similar business mix and growth', ({ m }) => { const p = m.data.val.peers; const withComp = p.filter(x => x.similarity != null && x.similarity_components); return { ok: withComp.length === p.length && p.length >= 3, d: `${p.length} peers scored; mix measured for ${p.filter(x => x.similarity_components && x.similarity_components.mix != null).length}, "not measured" for the rest` }; });
  row('F6', 'Visible "why this peer"', ({ m }) => { const inc = m.data.val.peers.filter(x => x.included); return { ok: inc.length > 0 && inc.every(x => x.why && x.why.length >= 2), d: `${inc.length} included peers each with ${Math.min(...inc.map(x => x.why.length))}+ reasons` }; });
  row('F7', 'What changed in latest quarter', ({ m }) => { const q = m.latest_quarter; return { ok: !!(q && q.vs_prior_year.length >= 2 && q.vs_prior_year.every(r => !r.xbrl_check || r.xbrl_check.status !== 'MISMATCH')), d: q ? q.vs_prior_year.map(r => `${r.key} ${r.xbrl_check ? r.xbrl_check.status : '-'}`).join(', ') : 'none' }; });
  row('F7', 'Banner when newer results exist', ({ m }) => { const q = m.latest_quarter; return { ok: !!(q && (q.banner || q.newer_than_data === false)), d: q && q.banner ? q.banner.slice(0, 110) : 'no newer results' }; });
  row('F7', 'Reported vs adjusted, GAAP-to-adjusted gap', ({ m }) => { const q = m.latest_quarter; const rc = q && q.detail && q.detail.reconciliation; return { ok: !!(q && q.reported_vs_adjusted && q.reported_vs_adjusted.length && rc && rc.check && rc.check.ok), d: rc ? `${rc.items.length} reconciling items; reported + items = adjusted: ${rc.check.ok}` : 'no reconciliation' }; });
  row('F7', 'Segment growth reported vs operational', ({ m }) => { const g = ((m.latest_quarter || {}).detail || {}).growth || []; const n = g.filter(x => x.current != null && x.pct_reported != null).length; return { ok: n >= 4, d: `${n} rows with reported and operational growth` }; });
  row('F7', 'Guidance raised/lowered/reiterated, quoted', ({ m }) => { const g = ((m.latest_quarter || {}).detail || {}).guidance; return { ok: !!(g && (g.tables.length || g.statements.length) && g.tables.some(t => /RAISED|LOWERED|REITERATED|NEW/i.test(t.change || t.class || '')) || (g && g.statements.length)), d: g ? `${g.tables.length} guidance rows, ${g.statements.length} quoted statements` : 'none' }; });
  row('F7', 'Does it change the outlook', ({ m }) => { const o = (m.latest_quarter || {}).outlook; return { ok: !!(o && o.text), d: o ? o.text.slice(0, 120) : 'none' }; });
  row('Keep', 'Sources shown', ({ model }) => { const f = model.blocks.filter(b => b.k === 'p' && b.secsrc).length; const v = TC.check(model.blocks).violations.filter(x => /click-to-source|without a cited/.test(x.why)); return { ok: v.length === 0 && f >= 13, d: `${f} section source lines; ${v.length} [F] without a link` }; });
  row('Keep', 'Honest "not found"', ({ m, model }) => { const cov = m.data.fin.coverage; const nf = model.blocks.filter(b => b.nf); const coded = nf.every(b => /^NOT FOUND \[[A-Z_]+\]/.test(txt(b.r))); return { ok: !!(cov && (cov.silent_gaps || []).length === 0) && coded, d: `coverage silent gaps ${(cov.silent_gaps || []).length}; ${nf.length} not-found lines, all coded` }; });
}

// Features ported from the live site's server code (successor merging, cover-page shares), shown on real tickers (live SEC data).
async function portedFeatures(base) {
  const G = 'Ported live-site features (real tickers)';
  if (OFFLINE) { for (const id of ['XOM successor merge', 'GOOGL cover shares', 'META cover shares', 'BRK-B stale count', 'JNJ unchanged']) nv(G, id, 'offline mode: reads live SEC data'); return; }
  const sec = require('../lib/sec');
  const edgar = require('../lib/providers/edgar');
  const lastEnd = f => { let m = ''; for (const t of Object.values((f.facts || {})['us-gaap'] || {})) for (const u of Object.values(t.units || {})) for (const o of u) if (o.end > m) m = o.end; return m; };
  try {
    const ent = await edgar.resolveEntity('XOM');
    const merged = await edgar.getFacts(ent);
    const mergedEnd = lastEnd(merged);
    // the provider path registers the pair; compare the merged record with the raw predecessor record
    const raw = await (await fetch('https://data.sec.gov/api/xbrl/companyfacts/CIK0000034088.json', { headers: { 'User-Agent': sec.UA } })).json();
    (merged.mergedSuccessor && mergedEnd > lastEnd(raw) ? pass : fail)(G, 'XOM successor merge', `predecessor-only facts end ${lastEnd(raw)}; merged with successor ${merged.mergedSuccessor}: ${mergedEnd}`);
  } catch (e) { fail(G, 'XOM successor merge', e.message); }
  for (const [t, min, max, id] of [['GOOGL', 11e9, 13.5e9, 'GOOGL cover shares'], ['META', 2.3e9, 2.8e9, 'META cover shares'], ['JNJ', 2.3e9, 2.5e9, 'JNJ unchanged']]) {
    try {
      const ent = await edgar.resolveEntity(t), sub = await edgar.getFilingIndex(ent);
      const f = await edgar.getFinancialSnapshot(ent, sub, 2, {});
      const ok = f.shares && f.shares.v >= min && f.shares.v <= max;
      (ok ? pass : fail)(G, id, f.shares ? `${Math.round(f.shares.v).toLocaleString('en-US')} shares as of ${f.shares.asOf}; ${f.shares.classes} class(es)${f.shares.check ? `; within ${Math.abs(f.shares.check.diff_pct).toFixed(1)}% of weighted-average diluted` : ''}${f.shares.fromFiling ? '; read from the filing cover page' : '; from companyfacts'}` : 'no share count: ' + f.why.shares);
    } catch (e) { fail(G, id, e.message); }
  }
  try {
    const ent = await edgar.resolveEntity('PLD'), facts = await edgar.getFacts(ent);
    (facts.coRegistrant && lastEnd(facts) >= '2026-06-30' ? pass : fail)(G, 'PLD co-registrant merge', facts.coRegistrant ? `latest 10-Q ${facts.coRegistrant.accession} facts merged from CIK ${facts.coRegistrant.from.map(x => x.cik).join(',')}; facts now end ${lastEnd(facts)}` : `no merge; facts end ${lastEnd(facts)}`);
  } catch (e) { fail(G, 'PLD co-registrant merge', e.message); }
  try {
    const ent = await edgar.resolveEntity('ABBV'), sub = await edgar.getFilingIndex(ent), f = await edgar.getFinancialSnapshot(ent, sub, 2, {});
    (f.ltm.da && f.ltm.da.v > 7e9 ? pass : fail)(G, 'ABBV D&A includes amortization', `LTM D&A ${Math.round(f.ltm.da.v / 1e6).toLocaleString('en-US')}M (${f.ltm.da.tag}); EBITDA ${Math.round(f.ltm.ebitda.v / 1e6).toLocaleString('en-US')}M`);
  } catch (e) { fail(G, 'ABBV D&A includes amortization', e.message); }
  if (base) {
    for (const [t, must] of [['JNJ', /Shockwave/i], ['ABBV', /Cerevel|Immuno/i]]) {
      try {
        const r = await get(`${base}/api/memo?stage=moat&ticker=${t}&depth=quick`);
        const aq = r.json && r.json.data && r.json.data.acquisitions;
        (aq && aq.deals.some(d => must.test(d.name)) ? pass : fail)(G, `${t} acquisition history`, aq ? `${aq.deals.length} acquisitions from the 10-K facts (${aq.deals.slice(0, 3).map(d => d.name).join(', ')}); ${aq.eightk.list.length} 8-K Item 2.01 filing(s) in the window` : 'no acquisitions block in the moat module');
      } catch (e) { fail(G, `${t} acquisition history`, e.message); }
    }
  } else for (const t of ['JNJ', 'ABBV']) nv(G, `${t} acquisition history`, 'needs the server or a deployment (stage output)');
  try {
    const ent = await edgar.resolveEntity('BRK-B'), sub = await edgar.getFilingIndex(ent);
    const f = await edgar.getFinancialSnapshot(ent, sub, 2, {});
    (f.shares == null && /stale/.test(f.why.shares || '') ? pass : fail)(G, 'BRK-B stale count', f.shares == null ? '2011 companyfacts count rejected as stale; no number shown, reason: ' + f.why.shares.slice(0, 140) : 'a share count was returned: ' + f.shares.v);
  } catch (e) { fail(G, 'BRK-B stale count', e.message); }
}

// Pure comparison used by the production check and by canary 9. gotId may be null when the CLI is unavailable: the version is then still
// compared (a mismatch is a FAIL), but a match cannot be called PASS because the deployment id was not confirmed (NOT VERIFIED).
function evalProduction({ expectId, expectVersion, gotId, gotVersion }) {
  if (gotVersion !== expectVersion) return { ok: false, detail: `production reports version ${gotVersion}, expected ${expectVersion}` + (gotId ? ` (deployment ${gotId}, expected ${expectId})` : '') };
  if (gotId == null) return { ok: null, detail: `version ${gotVersion} matches; deployment id not confirmed (expected ${expectId})` };
  if (gotId !== expectId) return { ok: false, detail: `production is deployment ${gotId}, expected ${expectId} (version ${gotVersion})` };
  return { ok: true, detail: `production is ${gotId} at version ${gotVersion}, as expected` };
}

async function previewChecks(base) {
  const G = 'Preview deployment';
  try {
    const v = await get(base + '/api/memo?info=version');
    const ver = v.json && v.json.version;
    (v.status === 200 && ver === JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version ? pass : fail)(G, '/api/memo?info=version', `HTTP ${v.status}, version ${ver}, formats ${v.json && v.json.formats ? v.json.formats.join(',') : 'n/a'}`);
    (v.json && v.json.formats && v.json.formats.includes('html') ? pass : fail)(G, 'html format available', 'formats list includes html');
  } catch (e) { fail(G, '/api/memo?info=version', e.message); }
  // State-aware production check: the expected production deployment is an input, so the same check is valid before and after a promotion.
  // Before: OLD_PROD (dpl_3neVPEH5..., 0.3.0). After: the promoted id, at this checkout's version. Any other id or version is a FAIL.
  const wantVersion = EXPECT_PROD_VERSION || (EXPECT_PROD === OLD_PROD.id ? OLD_PROD.version : BASE_VERSION);
  let prodVersion = null, prodId = null, idWhy = null;
  try { const prod = await get('https://analyst-tools.vercel.app/api/memo?info=version'); prodVersion = prod.json && prod.json.version; } catch (e) { nv(G, 'production deployment', 'could not read production: ' + e.message); return; }
  try {
    const out = spawnSync('vercel', ['inspect', 'analyst-tools.vercel.app'], { cwd: root, encoding: 'utf8', timeout: 60000 });
    const m = /\bid\s+(dpl_\w+)/.exec((out.stdout || '') + (out.stderr || ''));
    if (m) prodId = m[1]; else idWhy = 'the Vercel CLI gave no deployment id (not installed or not logged in)';
  } catch (e) { idWhy = e.message; }
  const r = evalProduction({ expectId: EXPECT_PROD, expectVersion: wantVersion, gotId: prodId, gotVersion: prodVersion });
  if (r.ok === null) nv(G, 'production deployment', r.detail + '; ' + idWhy); else (r.ok ? pass : fail)(G, 'production deployment', r.detail);
}

async function traceability(memo, browserRes, memoU) {
  const G = 'Director traceability (F1-F7, live)';
  const model = buildModel(memo);
  const text = JSON.stringify(model.blocks.map(b => (b.r ? txt(b.r) : b.items ? b.items.map(txt).join(' ') : b.rows ? b.rows.map(r => r.map(txt).join(' ')).join(' ') : '')));
  const out = [];
  for (const rw of ROWS) {
    let r;
    try { r = rw.fn({ m: memo, mu: memoU || memo, haveU: !!memoU, model, text, b: browserRes }); } catch (e) { r = { ok: false, d: 'check threw: ' + e.message }; }
    const id = `${rw.n} ${rw.point}`;
    if (/haveU/.test(rw.fn.toString()) && !memoU) { const why = 'needs the second live memo (the same ticker with test assumptions typed in), which was not available in this run'; nv(G, id, why); out.push({ ...rw, status: 'NOT VERIFIED', d: why }); continue; }
    if (r.ok === null) { nv(G, id, r.why); out.push({ ...rw, status: 'NOT VERIFIED', d: r.why }); }
    else { (r.ok ? pass : fail)(G, id, r.d); out.push({ ...rw, status: r.ok ? 'PASS' : 'FAIL', d: r.d }); }
  }
  return out;
}

function writeTraceability(rows, src) {
  const p = path.join(root, 'docs', 'audits', 'director-traceability.md');
  let old = fs.readFileSync(p, 'utf8');
  const lines = old.split('\n');
  const out = [];
  const byKey = new Map(rows.map(r => [r.n + '|' + r.point, r]));
  for (const l of lines) {
    const c = l.split('|').map(s => s.trim());
    if (/^\| (F\d|Keep) \|/.test(l) && c.length >= 8) {
      const r = byKey.get(c[1] + '|' + c[2]);
      if (r) { out.push(`| ${c[1]} | ${c[2]} | ${c[3]} | ${c[4]} | ${r.d.replace(/\|/g, '/').slice(0, 220)} | **${r.status}** | ${r.status === 'PASS' ? '' : r.status === 'FAIL' ? 'see detail' : r.d} |`); continue; }
    }
    out.push(l);
  }
  let txtOut = out.join('\n');
  const tot = rows.reduce((a, r) => { a[r.status] = (a[r.status] || 0) + 1; return a; }, {});
  txtOut = txtOut.replace(/^# Director feedback traceability.*$/m, '# Director feedback traceability (re-checked by `npm run audit`)');
  txtOut = txtOut.replace(/\*\*Totals:\*\*[^\n]*/, `**Totals (${rows.length} sub-points, ${src}):** ${tot.PASS || 0} PASS, ${tot.FAIL || 0} FAIL, ${tot['NOT VERIFIED'] || 0} NOT VERIFIED. Statuses are produced by \`scripts/release-audit.js\` from the live memo and the browser run, not edited by hand. A row is PASS only if its automated check passed on the ${src}; a feature absent for this issuer is FAIL, with the reason in the detail.`);
  txtOut = txtOut.replace(/^Branch `director-release`[\s\S]*?(?=\nEvidence key)/m, 'Branch `director-release`. Re-checked ' + new Date().toISOString().slice(0, 10) + ' by `npm run audit` against ' + src + '.\n');
  fs.writeFileSync(p, txtOut);
}

// ---------------------------------------------------------------- J. director review fixes, checked on the live JNJ deep memo
function reviewFixes(memo, live, memoU) {
  const G = 'Review fixes (live JNJ deep memo)';
  if (!live) { for (const id of ['what drove growth table', 'own history', 'shareholder yield', 'valuation starts empty', 'reverse DCF first', 'with typed inputs', 'opening story', 'peers', 'NM in peer tables', 'dividend per share', 'approvals list', 'balance-sheet tag and share counts', 'acquisitions cash consistent', 'verification headline']) nv(G, id, 'no live memo in this run; the frozen fixture was produced before these fixes and is not evidence for them'); return; }
  const model = buildModel(memo);
  const flat = b => (b.r ? txt(b.r) : b.items ? b.items.map(txt).join(' ') : b.rows ? [(b.head || []).map(h => txt(h && h.t != null ? h.t : h)).join(' | '), ...b.rows.map(r => r.map(txt).join(' | '))].join('\n') : b.t || '');
  const text = model.blocks.map(flat).join('\n');
  const chk = (id, fn) => { try { const r = fn(); if (r.ok === null) nv(G, id, 'needs the second live memo (the same ticker with test assumptions typed in), which was not available in this run'); else (r.ok ? pass : fail)(G, id, r.d); } catch (e) { fail(G, id, 'check threw: ' + e.message); } };
  chk('what drove growth table', () => {
    const gt = memo.data.moat.drivers && memo.data.moat.drivers.growth_table;
    if (!gt) return { ok: false, d: 'no growth table (segment / area revenue not tagged for two years?)' };
    const sums = gt.groups.map(g => ({ key: g.key, rows: g.rows.length, sum: g.rows.reduce((a, r) => a + r.contribution_pp, 0) }));
    const q = (memo.data.moat.drivers.mdna && memo.data.moat.drivers.mdna.driver_quotes) || [];
    const verbatim = q.every(x => /\w/.test(x.sentence) && x.sentence.length >= 50);
    return { ok: sums.every(x => Math.abs(x.sum - gt.total_growth) < 1e-9) && gt.groups.length >= 1 && verbatim, d: `${sums.map(x => `${x.key}: ${x.rows} rows add to ${(x.sum * 100).toFixed(3)} pp`).join('; ')} vs total growth ${(gt.total_growth * 100).toFixed(3)} pp; ${q.length} verbatim MD&A explanation(s)` };
  });
  chk('own history', () => {
    const h = memo.history; if (!h || !h.available) return { ok: false, d: 'history missing' };
    const r = h.rows, c3 = h.cagr3, ok3 = c3.v != null && Math.abs(c3.v - (Math.pow(r[0].revenue / r[3].revenue, 1 / 3) - 1)) < 1e-9;
    return { ok: ok3 && /not a forecast/.test(h.label) && h.cagr5 && (h.cagr5.v != null || !!h.cagr5.why), d: `3-year revenue CAGR ${(c3.v * 100).toFixed(2)}% (${c3.formula}); 5-year ${h.cagr5.v != null ? (h.cagr5.v * 100).toFixed(2) + '%' : 'not set: ' + h.cagr5.why}; operating margin FY${r[0].fy} ${(r[0].op_margin * 100).toFixed(1)}%, FCF conversion ${r[0].fcf_conversion != null ? r[0].fcf_conversion.toFixed(2) + 'x' : 'n/a'}` };
  });
  chk('shareholder yield', () => {
    const y = memo.shareholder_yield; if (!y || !y.available) return { ok: false, d: 'yield missing: ' + (y && y.reason) };
    const r0 = y.rows[0], recomputed = r0.total / y.market_cap, reg = memo.numbers.filter(n => n.section === 'History and yield');
    const unsourced = reg.filter(n => !(n.src && n.src.accn && n.src.url) || !/^Computed: /.test(n.method));
    return { ok: Math.abs(r0.yield - recomputed) < 1e-12 && r0.sources.length >= 3 && unsourced.length === 0 && reg.length >= 10, d: `FY${r0.fy}: (dividends ${Math.round(r0.dividends / 1e6)}M + net repurchases ${Math.round(r0.net_repurchases / 1e6)}M + net debt paydown ${Math.round(r0.net_debt_paydown / 1e6)}M) / market cap ${Math.round(y.market_cap / 1e6)}M = ${(r0.yield * 100).toFixed(2)}%; FCF yield ${(r0.fcf_yield * 100).toFixed(2)}%; ${reg.length} register entries, ${unsourced.length} without filing + formula` };
  });
  chk('valuation starts empty', () => {
    const A = memo.model.assumptions.scenarios, nulls = ['bear', 'base', 'bull'].every(k => ['growth', 'wacc', 'tg', 'marginDelta', 'prob'].every(f => A[k][f] === null));
    const modelNums = memo.numbers.filter(n => n.status === 'MODEL').map(n => n.key), assump = memo.numbers.filter(n => n.status === 'ASSUMPTION');
    const ok = nulls && memo.model.available === false && memo.model.needsInput === true && memo.call === null && memo.projection.available === false && memo.decision.cost_of_capital === null && modelNums.every(k => /^model\.reverse_(low|high)$/.test(k)) && assump.length === 0 && memo.data.val.capm.ke === null;
    return { ok, d: `all 15 forward-looking inputs null: ${nulls}; forward DCF available=${memo.model.available}; label=${memo.call}; model numbers: ${modelNums.join(', ') || 'none'}; assumption numbers: ${assump.length}; equity risk premium/cost of equity: ${memo.data.val.capm.ke}` };
  });
  chk('reverse DCF first', () => {
    const i = model.blocks.findIndex(b => b.k === 'h1' && /^8\. /.test(b.t)), rest = model.blocks.slice(i + 1);
    const idx = re => rest.findIndex(b => (b.k === 'h2' && re.test(b.t)));
    const rev = idx(/What the price implies: reverse DCF/), hist = idx(/own history/), fwd = idx(/Forward DCF/), scen = rest.findIndex(b => b.k === 'p' && /Your assumptions/.test(txt(b.r || '')));
    const g = memo.reverse_grid;
    return { ok: rev >= 0 && rev <= 1 && hist > rev && fwd > hist && g && g.grid.length === 6 && g.grid[0].length === 5, d: `section 8 order: reverse DCF at block ${rev}, own history ${hist}, forward DCF ${fwd}; grid ${g ? g.grid.length + 'x' + g.grid[0].length : 'missing'}; ${memo.reverse_summary.headline.slice(0, 120)}` };
  });
  chk('with typed inputs', () => {
    if (!memoU) return { ok: null };
    const M = require('../lib/memo/model'), m = memoU.model, b = m.scenarios.base, A = m.assumptions.scenarios.base;
    const again = M.dcf({ ...m.base, g: A.growth, tg: A.tg, mT: m.m0, wacc: A.wacc }).perShare;
    const grid = m.sens, cellOk = Math.abs(M.dcf({ ...m.base, g: A.growth, tg: grid.tgs[1], mT: m.m0, wacc: grid.waccs[2] }).perShare - grid.grid[2][1]) < 1e-9;
    const marked = grid.waccs.includes(A.wacc) && grid.tgs.includes(A.tg);
    return { ok: Math.abs(again - b.perShare) < 1e-9 && cellOk && !marked && m.weighted != null && !!memoU.call && memoU.numbers.filter(n => n.status === 'ASSUMPTION').every(n => /Your input/.test(n.method)), d: `base DCF ${b.perShare.toFixed(2)}/share re-computed ${again.toFixed(2)}; sensitivity cell recomputed independently; the user's WACC (8.5%) is not a grid row so no cell is a base case; weighted ${m.weighted.toFixed(2)}; label ${memoU.call.key}` };
  });
  chk('opening story', () => { const w = memo.story.getting_worse, f = w[0]; const okQ = !!f && f.kind === 'quarter_gaap' && /GAAP/.test(f.text); const noFlags = !w.some(x => x.kind === 'data_review'); return { ok: okQ && noFlags && Array.isArray(memo.story.check_data), d: `getting worse #1: "${f ? f.text.slice(0, 160) : 'none'}"; plausibility flags in "check the data": ${(memo.story.check_data || []).length}, in "getting worse": ${w.filter(x => x.kind === 'data_review').length}` }; });
  chk('peers', () => {
    const v = memo.data.val, ps = v.peers || [], inc = ps.filter(p => p.included !== false), by = Object.fromEntries(ps.map(p => [p.ticker, p]));
    const animal = inc.filter(p => /animal|veterin/i.test(p.name || '') || ['ZTS', 'ELAN', 'PAHC'].includes(p.ticker));
    const tiny = inc.filter(p => p.mcap != null && memo.target && memo.target.mcap && p.mcap < 0.05 * memo.target.mcap);
    const med = inc.filter(p => p.segment_peer);
    const wild = inc.filter(p => p.mcap != null && p.mcap > 5 * (memo.target.mcap || Infinity));
    const ok = !animal.length && !tiny.length && !wild.length && inc.length >= 4;
    return { ok: ok && (by.PFE ? by.PFE.included !== false : false), d: `included ${inc.map(p => p.ticker).join(',')}; PFE ${by.PFE ? (by.PFE.included !== false ? 'included' : 'excluded: ' + by.PFE.excluded_reason) : 'MISSING'}; MedTech segment peers ${med.map(p => p.ticker).join(',') || 'none'}; animal-health/tiny/oversized among included: ${animal.length}/${tiny.length}/${wild.length}; excluded with reason: ${ps.filter(p => p.included === false).map(p => p.ticker).join(',') || 'none'}` };
  });
  chk('NM in peer tables', () => {
    const v = memo.data.val, L = v.nm_limits || { ev_to_ebitda: 60, pe_ratio: 80, ev_to_revenue: 30 };
    const over = (v.peers || []).flatMap(p => [['ev_to_ebitda', p.ev_ebitda], ['pe_ratio', p.pe], ['ev_to_revenue', p.ev_rev]].filter(([k, x]) => x != null && x > L[k]).map(([k, x]) => ({ t: p.ticker, k, x })));
    const shown = over.filter(o => { const row = text.split('\n').find(l => l.startsWith(o.t + ' ') || l.startsWith(o.t + ' |')); return row && new RegExp('\\b' + o.x.toFixed(o.k === 'ev_to_revenue' ? 2 : 1).replace('.', '\\.') + 'x\\b').test(row); });
    return { ok: shown.length === 0, d: `${over.length} peer multiple(s) above the NM limits (${L.ev_to_ebitda}/${L.pe_ratio}/${L.ev_to_revenue}) in this run; printed as a number: ${shown.length}` };
  });
  chk('dividend per share', () => { const r = (memo.decision.rows || [])[0]; const line = text.split('\n').find(l => /^Dividends per share \(reported/.test(l)) || ''; const cells = line.split('|').map(c => c.trim()).filter(Boolean); const newest = cells[cells.length - 2] || ''; return { ok: !!(r && r.dps && r.dps.v > 0) && !/derived/.test(newest), d: `FY${r && r.fy}: reported ${r && r.dps ? '$' + r.dps.v.toFixed(2) : 'none (tag absent)'}, derived ${r && r.dps_derived ? '$' + r.dps_derived.v.toFixed(2) : 'none'}; newest-year cell in the table: "${newest}"` }; });
  chk('approvals list', () => { const a = memo.data.moat.drivers && memo.data.moat.drivers.mdna && memo.data.moat.drivers.mdna.approvals; if (!a) return { ok: true, d: 'no approvals table in this MD&A (the memo links the filing / quotes sentences instead)' }; const bad = a.rows.filter(r => !/^[A-Z][A-Z0-9-]+\s*(?:®|™)?\s*\([^)]+\)\s+\S/.test(r) || /\*/.test(r)); return { ok: bad.length === 0 && a.rows.length >= 3, d: `${a.rows.length} rows, ${bad.length} not product+indication: ${bad.slice(0, 2).join(' / ')}` }; });
  chk('balance-sheet tag and share counts', () => { const i = text.split('\n').findIndex(l => /^Balance sheet \(FY\d{4}\)/.test(l)); const t = text.split('\n'); const rows = t.slice(i + 1, i + 6); const sh = t.find(l => /^Diluted shares \(weighted\)/.test(l)) || ''; return { ok: i >= 0 && rows.every(r => /\[F\]/.test(r)) && !/\$/.test(sh), d: `balance-sheet rows tagged [F]: ${rows.filter(r => /\[F\]/.test(r)).length}/${rows.length}; share-count row: "${sh.slice(0, 90)}"` }; });
  chk('acquisitions cash consistent', () => { const aq = memo.data.moat.acquisitions, ca = ((memo.data.mg || {}).capital_allocation || []); const y = aq && aq.yearly && aq.yearly.payments; if (!y) return { ok: true, d: 'no acquisitions cash-flow data in this memo' }; const diffs = y.values.map((v, i) => { const end = aq.yearly.ends[i]; const row = ca.find(r => r.end === end || r.fy === Number(String(end).slice(0, 4))); const o = row && row.acquisitions; return o && v != null ? Math.abs(Math.abs(o.v != null ? o.v : o) - v) / Math.max(1, v) : null; }).filter(x => x != null); return { ok: diffs.every(x => x < 0.002), d: `section 6 vs capital-allocation table, relative differences: ${diffs.map(x => (x * 100).toFixed(2) + '%').join(', ') || 'no overlap to compare'}` }; });
  chk('verification headline', () => { const h = (memo.verification && memo.verification.headline) || ''; return { ok: /^All \d+ figures are sourced to a filing; \d+% also independently cross-checked\.$/.test(h) || /^\d+ figures are sourced to a filing; \d+% of them also independently cross-checked\./.test(h), d: h || 'missing' }; });
}

// ---------------------------------------------------------------- K. quick and deep use one peer set (live)
function quickDeepPeers() {
  const G = 'Peers: quick and deep agree (live JNJ, JPM, XOM, PEP)';
  const r = spawnSync(process.execPath, ['test/quick-deep-peers.js'], { cwd: root, encoding: 'utf8', timeout: 1500000, env: { ...process.env, SMOKE_PORT: '3947' } });
  const lines = (r.stdout + r.stderr).split('\n');
  for (const t of ['JNJ', 'JPM', 'XOM', 'PEP']) {
    const l = lines.find(x => new RegExp('(PASS|FAIL) ' + t + ':').test(x));
    if (!l) { fail(G, t, 'test produced no line: ' + (r.stderr || r.stdout).slice(0, 200)); continue; }
    (/PASS/.test(l) ? pass : fail)(G, t, l.replace(/^\s*(PASS|FAIL) /, '').slice(0, 300));
  }
}

// ---------------------------------------------------------------- L. nothing a user can see mentions the review that shaped the tool
async function reviewerWords(base) {
  const G = 'No reviewer wording (served site and generated memos)';
  if (!base) { nv(G, 'served files and memos', 'offline mode: needs a running server'); return; }
  const RW = require('../test/helpers/reviewer-words');
  const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const pub = path.join(root, 'public');
  const files = walk(pub).map(f => path.relative(pub, f).split(path.sep).join('/')).filter(f => /\.(html|js|css|json|md|txt|xml|svg|ya?ml)$/i.test(f));
  const bad = [], skipped = [];
  let n = 0;
  for (let i = 0; i < files.length; i += 6) {
    await Promise.all(files.slice(i, i + 6).map(async f => {
      try { const r = await fetch(`${base}/${f}`, { redirect: 'follow', signal: AbortSignal.timeout(60000) }); if (r.status !== 200) { skipped.push(`${f} HTTP ${r.status}`); return; } n++; for (const h of RW.hits(await r.text())) bad.push(`/${f} ${h}`); } catch (e) { skipped.push(`${f} ${e.message}`); }
    }));
  }
  (bad.length || n < files.length * 0.9 ? fail : pass)(G, 'served files', `${n} of ${files.length} files under public/ fetched from ${base} and searched for director / Epoch / TD: ${bad.length} hit(s)${bad.length ? ' - ' + bad.slice(0, 3).join(' | ') : ''}${skipped.length ? `; not fetched: ${skipped.slice(0, 3).join(', ')}` : ''}`);
  // API responses
  const apis = ['/api/memo?info=version', '/api/health'];
  const ab = [];
  for (const a of apis) { try { const r = await fetch(base + a, { signal: AbortSignal.timeout(60000) }); for (const h of RW.hits(await r.text())) ab.push(a + ' ' + h); } catch (e) { ab.push(a + ' ' + e.message); } }
  (ab.length ? fail : pass)(G, 'API responses', `${apis.join(', ')}: ${ab.length} hit(s)${ab.length ? ' - ' + ab[0] : ''}`);
  // generated memos, all four formats
  for (const [t, d] of [['JNJ', 'quick'], ['XOM', 'quick'], ['PEP', 'quick']]) {
    // the memo's own data tells which text is the company's (verbatim filing passages): only the tool's wording is checked
    let mj = null; try { const r0 = await fetch(`${base}/api/memo?ticker=${t}&depth=${d}&format=json`, { signal: AbortSignal.timeout(120000) }); mj = await r0.json(); } catch (e) { /* the formats below then fail on their own */ }
    for (const fmt of ['html', 'docx', 'pdf', 'xlsx']) {
      const id = `${t} ${d} ${fmt}`;
      try {
        const r = await fetch(`${base}/api/memo?ticker=${t}&depth=${d}&format=${fmt}`, { signal: AbortSignal.timeout(120000) });
        if (r.status !== 200) { fail(G, id, `HTTP ${r.status}`); continue; }
        const buf = Buffer.from(await r.arrayBuffer());
        const text = fmt === 'html' ? RW.stripMarkup(buf.toString('utf8')) : fmt === 'pdf' ? RW.pdfText(buf) : await RW.zipText(buf);
        const raw = RW.hits(text).length, h = RW.toolHits(text, mj && mj.numbers ? mj : null);
        (h.length || text.length < 2000 ? fail : pass)(G, id, `${text.length} characters of text searched: ${h.length} hit(s) in the tool's own wording${raw > h.length ? ` (${raw - h.length} more are the company's own words in quoted filing text and are not checked)` : ''}${h.length ? ' - ' + h[0] : ''}; template line ${/Template: Full research memo \(13 sections\)/.test(text.replace(/\s+/g, ' ')) ? 'present' : 'absent'}`);
      } catch (e) { fail(G, id, e.message); }
    }
  }
  // internal documents are not served
  const internal = ['/README.md', '/CHANGELOG.md', '/package.json', '/STATUS.md', '/docs/deploy-preview-plan.md', '/docs/audits/release-audit.md', '/docs/known-limits.md', '/docs/audits/director-traceability.md', '/test/review-fixes.js', '/scripts/release-audit.js', '/lib/memo/template.js', '/.git/config', '/.env'];
  const served = [];
  for (const p of internal) { try { const r = await fetch(base + p, { redirect: 'manual', signal: AbortSignal.timeout(30000) }); const t = r.status === 200 ? await r.text() : ''; if (r.status === 200 && !/<html|<!doctype/i.test(t.slice(0, 200))) served.push(`${p} (HTTP 200, ${t.length} bytes)`); } catch (e) { /* unreachable = not served */ } }
  (served.length ? fail : pass)(G, 'internal documents are not served', `${internal.length} paths probed (README, CHANGELOG, package.json, docs/, test/, scripts/, lib/, .git, .env): ${served.length ? 'SERVED: ' + served.join(', ') : 'none returns file content'}`);
}

// ---------------------------------------------------------------- report
function report(meta) {
  const S = ['PASS', 'FAIL', 'NOT VERIFIED'];
  const c = s => R.filter(r => r.status === s).length;
  const groups = [...new Set(R.map(r => r.group))];
  const L = [];
  L.push(BASE ? '# Release audit: preview deployment' : '# Release audit', '');
  if (BASE) L.push(`Run against **${BASE}** (a Vercel preview, not production). Unit tests, frozen-memo gates, export validation, security scan and canaries run on the local checkout of the same commit; browser suites, error cases and the F1-F7 re-check hit the preview.`, '');
  L.push(`Generated ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC by \`npm run audit\` (${((Date.now() - t0) / 60000).toFixed(1)} min). Branch \`director-release\`${meta.commit ? ', commit ' + meta.commit : ''}.`);
  L.push('', `**Result: ${c('FAIL') ? 'FAIL' : 'PASS'}** - ${c('PASS')} PASS, ${c('FAIL')} FAIL, ${c('NOT VERIFIED')} NOT VERIFIED (${R.length} checks).`, '');
  L.push('Three outcomes only. **NOT VERIFIED** means the audit could not establish the result; each carries the reason and is never counted as PASS.', '');
  L.push('| Group | PASS | FAIL | NOT VERIFIED |', '|---|---|---|---|');
  for (const g of groups) L.push(`| ${g} | ${R.filter(r => r.group === g && r.status === 'PASS').length} | ${R.filter(r => r.group === g && r.status === 'FAIL').length} | ${R.filter(r => r.group === g && r.status === 'NOT VERIFIED').length} |`);
  L.push('');
  const f = R.filter(r => r.status === 'FAIL');
  L.push('## FAIL', '');
  if (!f.length) L.push('None.', ''); else { L.push('| Group | Check | Detail |', '|---|---|---|'); for (const r of f) L.push(`| ${r.group} | ${r.id} | ${r.detail.replace(/\|/g, '/')} |`); L.push(''); }
  const n = R.filter(r => r.status === 'NOT VERIFIED');
  L.push('## NOT VERIFIED', '');
  if (!n.length) L.push('None.', ''); else { L.push('| Group | Check | Reason |', '|---|---|---|'); for (const r of n) L.push(`| ${r.group} | ${r.id} | ${String(r.reason).replace(/\|/g, '/')} |`); L.push(''); }
  L.push('## PASS', '');
  for (const g of groups) {
    const p = R.filter(r => r.group === g && r.status === 'PASS');
    if (!p.length) continue;
    L.push(`### ${g}`, '', '| Check | Evidence |', '|---|---|');
    for (const r of p) L.push(`| ${r.id.replace(/\|/g, '/')} | ${r.detail.replace(/\|/g, '/')} |`);
    L.push('');
  }
  L.push('## How this audit can fail', '',
    'Canary checks run the same gate functions the real checks use on deliberately broken copies of a frozen memo (an untagged number, a wrong value, a missing source, an unlinked [F], an invented AI number, a dropped section, an implausible release scale). A canary PASSES only if the gate caught the breakage. The last canary runs this audit as a subprocess with `--break untagged|value|source` and requires exit code 1.', '',
    'Run: `npm run audit` (full, needs network), `npm run audit -- --offline`, `npm run audit -- --only gates`.', '');
  L.push('## Scope notes', '',
    '- Live checks use SEC EDGAR through the local server on this machine at the time of the run; they describe that run, not a guarantee for other tickers or dates.',
    '- Browser tests are Chromium via Playwright (desktop 1280 px and mobile 390 px).',
    '- Frozen memos: ' + loadFixtures().map(x => x.name.replace('.json', '')).join(', ') + '.', '');
  return L.join('\n');
}

(async () => {
  const wantLive = !OFFLINE && !ONLY;
  const meta = {};
  try { meta.commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim(); } catch (e) { /* ignore */ }
  if (ONLY === 'gates') { gates(); canaryLite(); }
  else {
    log('gates'); gates();
    log('unit/integration'); testSuites();
    log('exports'); const k = exportsCheck(); if (k && k.then) await k;
    log('security'); security(); await secRateLimits();
    let srv = null, base = null;
    if (BASE) { base = BASE.replace(/\/$/, ''); }
    else if (wantLive) { try { srv = await startServer(3944); base = 'http://localhost:3944'; } catch (e) { nv('Error cases', 'server', 'could not start the local server: ' + e.message); } }
    log('error cases'); await errorCases(base);
    // after the error cases: those simulate a dead network and need cold module caches
    log('ported features'); await portedFeatures(base);
    log('canaries'); canaries();
    // browser first (traceability needs two of its results)
    browserSuites();
    const browserRes = {};
    for (const r of R) if (r.group === 'Browser (memo.html)') browserRes[r.id] = { ok: r.status === 'PASS', d: r.detail };
    defineTraceability();
    let memo = null, src = 'live JNJ deep memo';
    let memoWhy = 'offline or no server';
    if (wantLive && base) { try { const j = await get(`${base}/api/memo?ticker=JNJ&depth=deep&format=json`, { timeout: 600000 }); if (j.json && j.json.numbers) memo = j.json; else memoWhy = `HTTP ${j.status}: ${(j.text || '').slice(0, 160)}`; } catch (e) { memoWhy = e.message + (e.cause ? ' - ' + (e.cause.code || e.cause.message) : ''); } }
    if (!memo) { memo = loadFixtures().find(f => /jnj/.test(f.name)).memo; src = 'frozen JNJ deep memo (live run unavailable)'; }
    // the same memo with test assumptions typed in (the tool never supplies them): what exists only after the user has set growth, WACC, terminal growth, probabilities and a threshold
    let memoU = null;
    if (wantLive && base && src.startsWith('live')) { try { const j = await get(`${base}/api/memo?ticker=JNJ&depth=deep&format=json&growth=5&wacc=8.5&tg=2&bear_growth=2&bear_wacc=9.5&bear_tg=1.5&bull_growth=8&bull_wacc=7.5&bull_tg=2.5&probs=25/50/25&threshold=15`, { timeout: 600000 }); if (j.json && j.json.numbers) memoU = j.json; } catch (e) { /* the rows that need it report NOT VERIFIED */ } }
    const rows = await traceability(memo, browserRes, memoU);
    reviewFixes(memo, src.startsWith('live'), memoU);
    await reviewerWords(wantLive ? base : null);
    if (wantLive) quickDeepPeers(); else for (const t of ['JNJ', 'JPM', 'XOM', 'PEP']) nv('Peers: quick and deep agree (live JNJ, JPM, XOM, PEP)', t, 'offline mode: reads live SEC and price data');
    if (!NOWRITE && src.startsWith('live') && !BASE) writeTraceability(rows, src);
    else if (!src.startsWith('live')) nv('Director traceability (F1-F7, live)', 'live output', 'no live memo could be produced in this run (' + memoWhy + '); rows above were checked against the frozen fixture and the traceability file was not updated');
    if (BASE) await previewChecks(base);
    log('accuracy'); if (wantLive && !BASE) accuracy(); else if (BASE) nv('Accuracy (figures vs the 10-K\'s own statements)', '8-figure check', 'reads local 10-K snapshots and tool code, not the deployment; see the main release audit'); else nv('Accuracy (figures vs the 10-K\'s own statements)', '8-figure check', 'offline mode: the verifier reads the local 10-K snapshots; run without --offline to re-run');
    if (srv) srv.kill();
  }
  const md = report(meta);
  if (!NOWRITE) fs.writeFileSync(path.join(root, 'docs', 'audits', BASE ? 'release-audit-preview.md' : 'release-audit.md'), md + '\n');
  const failN = R.filter(r => r.status === 'FAIL').length;
  console.log(`audit: ${R.filter(r => r.status === 'PASS').length} PASS, ${failN} FAIL, ${R.filter(r => r.status === 'NOT VERIFIED').length} NOT VERIFIED${NOWRITE ? '' : BASE ? ' -> docs/audits/release-audit-preview.md' : ' -> docs/audits/release-audit.md'}`);
  process.exit(failN ? 1 : 0);
})().catch(e => { console.error('audit crashed:', e); process.exit(2); });

// canaries are skipped in --only gates (the self-test would recurse)
function canaryLite() { /* intentionally empty */ }
