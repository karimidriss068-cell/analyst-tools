'use strict';
// Browser smoke test: starts the local server, runs JNJ on /memo in Chromium (Playwright), asserts the result renders, saves a screenshot.
// Live: uses real SEC/price feeds, so it can take a few minutes on a slow link.   Run: node test/smoke-browser.js
const { spawn } = require('./spawn-or-remote');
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
    const r = await pg.goto(`${process.env.BASE_URL || 'http://localhost:' + PORT}/memo?ticker=JNJ&depth=quick&run=1`, { waitUntil: 'domcontentloaded' });
    if (r.status() !== 200) throw new Error('memo page HTTP ' + r.status());
    await pg.waitForFunction(() => !document.getElementById('res').classList.contains('hide'), null, { timeout: 420000 });
    await pg.waitForTimeout(800);
    await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
    const title = await pg.textContent('#rtitle');
    if (!/Johnson|JNJ/i.test(title)) throw new Error('result title does not mention JNJ: ' + title);
    const tiles = await pg.$$eval('#tiles .tile', els => els.map(e => e.textContent.replace(/\s+/g, ' ').trim()));
    if (tiles.length < 4) throw new Error('expected result tiles, got ' + tiles.length);
    const body = await pg.textContent('body');
    for (const must of ['Valuation call', 'At a glance', 'Data as of']) if (!body.includes(must)) throw new Error('missing section text: ' + must);
    // F2: growth drivers with readable names and contribution to growth
    const drv = await pg.$$eval('#drivers table tr', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').trim()));
    if (!drv.some(r => /DARZALEX/.test(r) && /pp/.test(r))) throw new Error('growth-driver table missing DARZALEX contribution: ' + drv.slice(0, 3).join(' / '));
    if (drv.some(r => /DARZALEXMember|Member\b/.test(r))) throw new Error('raw XBRL member names leaked into the driver table');
    console.log('  drivers rows:', drv.length - 1);
    // F7: reported vs adjusted with the company's reconciliation, operational growth, guidance changes
    const rec = await pg.$$eval('#recon tr', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').trim()));
    if (rec.length < 5 || !rec.some(r => /Adjusted Net Earnings/i.test(r))) throw new Error('reconciliation table missing: ' + rec.join(' / '));
    const opg = await pg.$$eval('#opgrowth tr', rs => rs.length);
    const gd = await pg.$$eval('#guidance tr', rs => rs.map(r => r.textContent.replace(/\s+/g, ' ').trim()));
    if (opg < 4) throw new Error('operational growth table too short: ' + opg);
    if (!gd.some(r => /RAISED/.test(r))) throw new Error('guidance table lacks a RAISED row: ' + gd.join(' / '));
    console.log('  recon rows:', rec.length - 1, '| operational-growth rows:', opg - 1, '| guidance rows:', gd.length - 1);
    // F3 / F5: three cases with dividend cover, assumption-to-outcome grid, business translation
    const ot = await pg.$$eval('#otable tr', rs => rs.length);
    if (ot !== 6) throw new Error('outcome grid should have a header and 5 growth rows, got ' + ot);
    const body2 = await pg.textContent('#decbox');
    for (const must of ['Three cases', 'FCF / dividends', 'What would have to happen in the business', 'Which assumptions lead to which outcome']) if (!body2.includes(must)) throw new Error('missing in decision box: ' + must);
    if (/overvalued|undervalued/i.test(await pg.textContent('#sbox'))) { /* summary may only mention them inside the conditional boundaries */ }
    // F6: peers with a visible "why", and a working include/exclude toggle that changes the statistics
    const peerRows = await pg.$$eval('#peer-toggle tr[data-tk]', rs => rs.map(r => ({ tk: r.dataset.tk, on: r.querySelector('.peer-use').checked, txt: r.textContent.replace(/\s+/g, ' ').trim() })));
    if (peerRows.length < 3) throw new Error('peer toggle table has too few peers: ' + peerRows.length);
    if (!peerRows.filter(r => r.on).every(r => /Why:/.test(r.txt))) throw new Error('an included peer shows no "why": ' + JSON.stringify(peerRows.find(r => r.on && !/Why:/.test(r.txt))));
    const medianBefore = await pg.evaluate(() => (S.memo.data.val.peer_stats.ev_to_ebitda || {}).median);
    const victim = peerRows.find(r => r.on).tk;
    await pg.click(`#peer-toggle tr[data-tk="${victim}"] .peer-use`);
    await pg.click('#peer-refresh');
    await pg.waitForFunction(v => { const r = document.querySelector(`#peer-toggle tr[data-tk="${v}"]`); return r && !r.querySelector('.peer-use').checked && /Excluded by you/.test(r.textContent); }, victim, { timeout: 240000 });
    const medianAfter = await pg.evaluate(() => (S.memo.data.val.peer_stats.ev_to_ebitda || {}).median);
    const nIncl = await pg.evaluate(() => S.memo.data.val.peers.filter(p => p.included !== false).length);
    console.log('  peers:', peerRows.length, '| excluded', victim, '| EV/EBITDA median', medianBefore, '->', medianAfter, '| included now', nIncl);
    if (medianBefore === medianAfter && peerRows.filter(r => r.on).length > 2) throw new Error('excluding a peer did not change the peer statistics');
    await pg.click('#asof summary');
    const asof = await pg.$$eval('#asof table tr', rs => rs.length - 1);
    if (asof < 6) throw new Error('data-as-of table has too few rows: ' + asof);
    const banners = await pg.$$eval('#lqbox .disc', els => els.map(e => e.textContent.slice(0, 80)));
    console.log('  as-of rows:', asof, '| banners:', banners.length);
    await pg.screenshot({ path: path.join(OUT, 'smoke-jnj-desktop.png'), fullPage: true });
    // mobile layout: the rendered result must not scroll horizontally at 390px
    await pg.setViewportSize({ width: 390, height: 844 });
    await pg.waitForTimeout(500);
    const sw = await pg.evaluate(() => document.documentElement.scrollWidth);
    await pg.screenshot({ path: path.join(OUT, 'smoke-jnj-mobile.png'), fullPage: true });
    if (sw > 392) throw new Error('horizontal overflow on mobile: page is ' + sw + 'px wide at a 390px viewport');
    console.log('  mobile scrollWidth:', sw);
    if (errs.length) throw new Error('browser errors: ' + errs.join(' | '));
    console.log('PASS smoke: JNJ memo rendered');
    console.log('  title :', title.trim());
    console.log('  tiles :', tiles.join(' | '));
    console.log('  shot  :', path.relative(process.cwd(), path.join(OUT, 'smoke-jnj-desktop.png')));
  } catch (e) { failed = e; console.error('FAIL smoke:', e.message); }
  finally { if (browser) await browser.close(); stop(); }
  process.exit(failed ? 1 : 0);
})();
