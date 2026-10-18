'use strict';
// Release-audit browser test: the JNJ flow on desktop (1280) and mobile (390): run, peer toggle + refresh, assumption edit, source links,
// verification and coverage panels, export download. Live SEC data. Prints one "::check:: id | PASS|FAIL | detail" line per check.
// Run: node test/smoke-audit.js
const { spawn } = require('./spawn-or-remote');
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const PORT = process.env.SMOKE_PORT || '3943';
const OUT = path.join(__dirname, '..', 'docs', 'audits', 'screenshots');
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (id, ok, detail) => { results.push({ id, ok }); console.log(`::check:: ${id} | ${ok ? 'PASS' : 'FAIL'} | ${String(detail).replace(/\s+/g, ' ').slice(0, 300)}`); };
const guard = async (id, fn) => { try { const d = await fn(); check(id, true, d || 'ok'); } catch (e) { check(id, false, e.message); } };

async function flow(browser, name, vp, base, shots) {
  const ctx = await browser.newContext({ viewport: vp, acceptDownloads: true, deviceScaleFactor: vp.width < 500 ? 2 : 1 });
  const pg = await ctx.newPage();
  const errs = [];
  pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
  pg.on('console', m => m.type() === 'error' && !/Blocked script execution in 'about:srcdoc'/.test(m.text()) && errs.push('console: ' + m.text()));
  const P = `${name}.`;
  let ran = false;
  await guard(P + 'jnj_flow', async () => {
    await pg.goto(`${base}/memo?ticker=JNJ&depth=quick&run=1`, { waitUntil: 'domcontentloaded' });
    await pg.waitForFunction(() => !document.getElementById('res').classList.contains('hide'), null, { timeout: 420000 });
    await pg.waitForTimeout(800);
    await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
    const tiles = await pg.locator('#tiles .tile').count();
    const title = await pg.textContent('#rtitle');
    if (tiles < 4 || !/JNJ|Johnson/i.test(title)) throw new Error(`tiles ${tiles}, title ${title}`);
    ran = true;
    return `${tiles} tiles; ${title.trim().slice(0, 60)}`;
  });
  if (!ran) { await ctx.close(); return; }
  await guard(P + 'no_horizontal_overflow', async () => {
    const sw = await pg.evaluate(() => document.documentElement.scrollWidth);
    if (sw > vp.width + 2) throw new Error(`scrollWidth ${sw} > viewport ${vp.width}`);
    await pg.screenshot({ path: path.join(OUT, `audit-${name}-result.png`), fullPage: false });
    return `scrollWidth ${sw} at ${vp.width}px`;
  });
  await guard(P + 'peer_toggle', async () => {
    const rows = await pg.$$eval('#peer-toggle tr[data-tk]', rs => rs.map(r => ({ tk: r.dataset.tk, on: r.querySelector('.peer-use').checked })));
    if (rows.filter(r => r.on).length < 3) throw new Error('fewer than 3 included peers: ' + JSON.stringify(rows));
    const before = await pg.evaluate(() => S.memo.data.val.peers.filter(p => p.included !== false).length);
    const victim = rows.find(r => r.on).tk;
    await pg.locator(`#peer-toggle tr[data-tk="${victim}"] .peer-use`).scrollIntoViewIfNeeded();
    await pg.click(`#peer-toggle tr[data-tk="${victim}"] .peer-use`);
    await pg.click('#peer-refresh');
    await pg.waitForFunction(v => { const r = document.querySelector(`#peer-toggle tr[data-tk="${v}"]`); return r && !r.querySelector('.peer-use').checked && /Excluded by you/.test(r.textContent); }, victim, { timeout: 240000 });
    const after = await pg.evaluate(() => S.memo.data.val.peers.filter(p => p.included !== false).length);
    if (after !== before - 1) throw new Error(`included peers ${before} -> ${after}`);
    return `excluded ${victim}: included ${before} -> ${after}`;
  });
  await guard(P + 'assumption_edit', async () => {
    const tile = () => pg.evaluate(() => [...document.querySelectorAll('#tiles .tile')].map(t => t.textContent.replace(/\s+/g, ' ')).find(t => /Weighted DCF/.test(t)) || '');
    const t0 = await tile();
    await pg.evaluate(() => { document.getElementById('adv').open = true; });
    await pg.locator('#atab').scrollIntoViewIfNeeded();
    if (!/not set/.test(t0)) throw new Error('weighted DCF tile should read "not set" before any input: ' + t0);
    for (const [k, g, w, t, pr] of [['bear', 6, 9, 1.5, 25], ['base', 12, 8, 2, 50], ['bull', 15, 7.5, 2.5, 25]]) for (const [f, v] of [['growth', g], ['wacc', w], ['tg', t], ['prob', pr]]) await pg.fill(`#atab input[data-k="${k}"][data-f="${f}"]`, String(v));
    await pg.fill('#a-th', '15');
    await pg.click('#apply');
    await pg.waitForFunction(() => S.memo && S.memo.model && S.memo.model.assumptions && Math.abs(S.memo.model.assumptions.scenarios.base.growth - 0.12) < 1e-6, null, { timeout: 60000 });
    const t1 = await tile();
    const g = await pg.evaluate(() => ({ g: S.memo.model.assumptions.scenarios.base.growth, w: S.memo.model.assumptions.scenarios.base.wacc, call: S.memo.call && S.memo.call.key }));
    if (t0 === t1) throw new Error('weighted DCF tile did not change: ' + t0);
    if (Math.abs(g.w - 0.08) > 1e-6) throw new Error('wacc not applied: ' + JSON.stringify(g));
    if (!g.call) throw new Error('a label is expected once all inputs and the threshold are set');
    return `base growth 12%, WACC 8%: "${t0.slice(0, 40)}" -> "${t1.slice(0, 40)}"`;
  });
  await guard(P + 'verification_panel', async () => {
    await pg.click('#vlog-box summary');
    const n = await pg.locator('#vlog-t tr[data-status]').count();
    const links = await pg.locator('#vlog-t a[href^="https://www.sec.gov/"]').count();
    if (n < 50 || links < 20) throw new Error(`rows ${n}, SEC links ${links}`);
    return `${n} numbers, ${links} SEC links`;
  });
  await guard(P + 'coverage_panel', async () => {
    await pg.click('#cov-box summary');
    const n = await pg.locator('#cov-t tr[data-state]').count();
    const t = await pg.textContent('#cov-n');
    if (n < 15 || !/silent gaps: 0/.test(t)) throw new Error(`${n} rows; ${t}`);
    await pg.locator('#cov-box').scrollIntoViewIfNeeded();
    if (shots) await pg.screenshot({ path: path.join(OUT, `audit-${name}-panels.png`) });
    return `${n} metrics; ${t}`;
  });
  await guard(P + 'source_links', async () => {
    await pg.click('#preview-box summary');
    await pg.waitForFunction(() => { const f = document.getElementById('preview-frame'); return f && f.srcdoc && f.srcdoc.length > 5000; }, null, { timeout: 120000 });
    const fr = pg.frameLocator('#preview-frame');
    await fr.locator('h1').first().waitFor();
    const r = await fr.locator('body').evaluate(() => {
      const tags = [...document.querySelectorAll('.tag-F')].filter(t => !t.closest('h2'));
      const data = tags.filter(t => { const b = t.closest('p,li,td,.tile') || t.parentElement; return /\d/.test(b.textContent.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ').replace(/\b(?:19|20)\d{2}\b/g, ' ').replace(/\bS\d+\b/g, ' ').replace(/\b(?:10-[KQ]|8-K|Q[1-4])\b/g, ' ')); });
      const bad = data.filter(t => !(t.closest('a') && /^https:\/\//.test(t.closest('a').href)));
      return { n: data.length, bad: bad.length, title: (data.map(t => t.closest('a')).find(a => a && /Item/.test(a.title)) || {}).title || '' };
    });
    if (r.n < 30 || r.bad) throw new Error(`${r.bad} of ${r.n} [F] tags unlinked`);
    return `${r.n} [F] tags, all links; e.g. ${r.title.slice(0, 100)}`;
  });
  if (vp.width > 500) {
    await guard(P + 'word_download', async () => {
      const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: 120000 }), pg.click('#dl-docx')]);
      const f = await dl.path();
      const b = fs.readFileSync(f);
      if (b.length < 10000 || b.slice(0, 2).toString() !== 'PK') throw new Error('bad docx: ' + b.length);
      return `${dl.suggestedFilename()} ${(b.length / 1024).toFixed(0)} KB, zip header ok`;
    });
  }
  await guard(P + 'browser_errors', async () => { if (errs.length) throw new Error(errs.slice(0, 3).join(' | ')); return 'none'; });
  await ctx.close();
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT, AI_NARRATIVE: '', ANTHROPIC_API_KEY: '' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => (log += d)); srv.stderr.on('data', d => (log += d));
  let browser;
  try {
    for (let i = 0; i < 60 && !/listening/.test(log); i++) await wait(100);
    if (!/listening/.test(log)) throw new Error('server did not start: ' + log);
    browser = await chromium.launch();
    const base = `${process.env.BASE_URL || 'http://localhost:' + PORT}`;
    await flow(browser, 'desktop', { width: 1280, height: 900 }, base, true);
    await flow(browser, 'mobile', { width: 390, height: 844 }, base, true);
  } catch (e) { check('harness', false, e.message); }
  finally { if (browser) await browser.close(); try { srv.kill(); } catch (e) { /* ignore */ } }
  process.exit(results.length && results.every(r => r.ok) ? 0 : 1);
})();
