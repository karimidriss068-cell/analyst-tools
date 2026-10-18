'use strict';
// Page sweep (Playwright): every public page loads with no console errors, no failed requests, no horizontal overflow at 390 px,
// and the live-site assets (favicons, og images, manifest) respond. Works against BASE_URL or a local server.
// Prints "::check:: id | PASS|FAIL | detail".
const { spawn } = require('./spawn-or-remote');
const path = require('path');
const { chromium } = require('playwright');
const PORT = process.env.SMOKE_PORT || '3944';
const BASE = process.env.BASE_URL || `http://localhost:${PORT}`;
const wait = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (id, ok, d) => { results.push(ok); console.log(`::check:: ${id} | ${ok ? 'PASS' : 'FAIL'} | ${String(d).replace(/\s+/g, ' ').slice(0, 260)}`); };
const PAGES = ['/', '/memo', '/compare', '/watchlist', '/portfolio', '/tools', '/how-it-works', '/settings', '/accuracy', '/docs', '/claude', '/privacy'];
const ASSETS = ['/favicon.svg', '/favicon-32.png', '/favicon-16.png', '/apple-touch-icon.png', '/site.webmanifest', '/og.png', '/og-memo.png', '/og-claude.png', '/og-portfolio.png', '/og-tools.png', '/app.js', '/app.css', '/fx.js', '/fx.css'];
(async () => {
  const srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => (log += d)); srv.stderr.on('data', d => (log += d));
  let browser;
  try {
    for (let i = 0; i < 60 && !/listening/.test(log); i++) await wait(100);
    browser = await chromium.launch();
    for (const [name, vp] of [['desktop', { width: 1280, height: 900 }], ['mobile', { width: 390, height: 844 }]]) {
      const ctx = await browser.newContext({ viewport: vp });
      for (const p of PAGES) {
        const pg = await ctx.newPage();
        const errs = [], failed = [];
        pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
        pg.on('console', m => m.type() === 'error' && errs.push('console: ' + m.text()));
        pg.on('requestfailed', r => failed.push(r.url().replace(BASE, '') + ' ' + (r.failure() || {}).errorText));
        pg.on('response', r => { if (r.status() >= 400 && r.url().startsWith(BASE)) failed.push(r.url().replace(BASE, '') + ' HTTP ' + r.status()); });
        try {
          const r = await pg.goto(BASE + p, { waitUntil: 'networkidle', timeout: 60000 });
          const sw = await pg.evaluate(() => document.documentElement.scrollWidth);
          const title = await pg.title();
          const nav = await pg.$$eval('#nav .links a', as => as.map(a => a.getAttribute('href')));
          const credit = await pg.$$eval('footer .fine', fs => fs.some(f => /Made by Karim Idriss/.test(f.textContent))); // site footer credit on every page
          const ok = r.status() === 200 && !errs.length && !failed.length && sw <= vp.width + 2 && nav.length >= 6 && /Analyst Tools/.test(title) && credit;
          check(`${name}.page:${p}`, ok, ok ? `title "${title.slice(0, 40)}", ${nav.length} nav links, scrollWidth ${sw}` : `HTTP ${r.status()} errors=${JSON.stringify(errs.slice(0, 2))} failed=${JSON.stringify(failed.slice(0, 2))} scrollWidth=${sw} title="${title}" nav=${nav.length} footerCredit=${credit}`);
        } catch (e) { check(`${name}.page:${p}`, false, e.message); }
        await pg.close();
      }
      await ctx.close();
    }
    for (const a of ASSETS) { const r = await fetch(BASE + a); check('asset:' + a, r.ok, 'HTTP ' + r.status + ' ' + (r.headers.get('content-type') || '')); }
  } catch (e) { check('harness', false, e.message); }
  finally { if (browser) await browser.close(); try { srv.kill(); } catch (e) { /* ignore */ } }
  process.exit(results.length && results.every(Boolean) ? 0 : 1);
})();
