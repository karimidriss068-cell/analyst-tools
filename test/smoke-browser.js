'use strict';
// Browser smoke test: starts the local server, runs JNJ on /memo in Chromium (Playwright), asserts the result renders, saves a screenshot.
// Live: uses real SEC/price feeds, so it can take a few minutes on a slow link.   Run: node test/smoke-browser.js
const { spawn } = require('child_process');
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const PORT = process.env.SMOKE_PORT || '3941';
const OUT = path.join(__dirname, '..', 'docs', 'audits', 'screenshots');
const wait = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => (log += d)); srv.stderr.on('data', d => (log += d));
  const stop = () => { try { srv.kill(); } catch (e) { /* ignore */ } };
  let browser, failed = null;
  try {
    for (let i = 0; i < 50 && !/listening/.test(log); i++) await wait(100);
    if (!/listening/.test(log)) throw new Error('server did not start: ' + log);
    browser = await chromium.launch();
    const pg = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    const errs = [];
    pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
    pg.on('console', m => m.type() === 'error' && errs.push('console: ' + m.text()));
    const r = await pg.goto(`http://localhost:${PORT}/memo?ticker=JNJ&depth=quick&run=1`, { waitUntil: 'domcontentloaded' });
    if (r.status() !== 200) throw new Error('memo page HTTP ' + r.status());
    await pg.waitForFunction(() => !document.getElementById('res').classList.contains('hide'), null, { timeout: 420000 });
    await pg.waitForTimeout(800);
    await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
    const title = await pg.textContent('#rtitle');
    if (!/Johnson|JNJ/i.test(title)) throw new Error('result title does not mention JNJ: ' + title);
    const tiles = await pg.$$eval('#tiles .tile', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    if (tiles.length < 4) throw new Error('expected result tiles, got ' + tiles.length);
    const body = await pg.textContent('body');
    for (const must of ['Valuation call', 'At a glance']) if (!body.includes(must)) throw new Error('missing section text: ' + must);
    await pg.screenshot({ path: path.join(OUT, 'smoke-jnj-desktop.png'), fullPage: true });
    if (errs.length) throw new Error('browser errors: ' + errs.join(' | '));
    console.log('PASS smoke: JNJ memo rendered');
    console.log('  title :', title.trim());
    console.log('  tiles :', tiles.join(' | '));
    console.log('  shot  :', path.relative(process.cwd(), path.join(OUT, 'smoke-jnj-desktop.png')));
  } catch (e) { failed = e; console.error('FAIL smoke:', e.message); }
  finally { if (browser) await browser.close(); stop(); }
  process.exit(failed ? 1 : 0);
})();
