'use strict';
// Phase 4 browser test (Playwright, live data): the settings page edits the NM limits, the memo page sends them to the server, and the
// 13-section preview renders with every number tagged. Saves screenshots to docs/audits/screenshots/phase4-*.png.
// Run: node test/smoke-phase4.js
const { spawn } = require('./spawn-or-remote');
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');
const PORT = process.env.SMOKE_PORT || '3942';
const OUT = path.join(__dirname, '..', 'docs', 'audits', 'screenshots');
const wait = ms => new Promise(r => setTimeout(r, ms));
const base = `${process.env.BASE_URL || 'http://localhost:' + PORT}`;

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => (log += d)); srv.stderr.on('data', d => (log += d));
  let browser, failed = null;
  try {
    for (let i = 0; i < 50 && !/listening/.test(log); i++) await wait(100);
    if (!/listening/.test(log)) throw new Error('server did not start: ' + log);
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
    pg.on('console', m => m.type() === 'error' && errs.push('console: ' + m.text()));

    // ---- Settings: defaults, edit, persist
    await pg.goto(base + '/settings', { waitUntil: 'domcontentloaded' });
    await pg.waitForSelector('#nm-ev');
    const d0 = await pg.evaluate(() => ({ ev: $('nm-ev').value, pe: $('nm-pe').value, rev: $('nm-rev').value, tmpl: $('tmpl').value }));
    if (d0.ev !== '60' || d0.pe !== '80' || d0.rev !== '30') throw new Error('NM defaults wrong: ' + JSON.stringify(d0));
    if (d0.tmpl !== 'full') throw new Error('default template should be full, got ' + d0.tmpl);
    await pg.fill('#nm-ev', '35');
    await pg.click('#save');
    await pg.waitForSelector('#msg .ok');
    await pg.screenshot({ path: path.join(OUT, 'phase4-settings-desktop.png'), fullPage: true });
    await pg.reload({ waitUntil: 'domcontentloaded' });
    const d1 = await pg.evaluate(() => ({ ev: $('nm-ev').value, p: AT.nmParam() }));
    if (d1.ev !== '35' || d1.p !== '35,80,30') throw new Error('NM edit did not persist: ' + JSON.stringify(d1));
    console.log('  settings: defaults 60/80/30 -> saved 35/80/30, persisted after reload');

    // ---- Memo: the limits travel to the server and the 13-section preview renders
    const sent = [];
    pg.on('request', r => { if (/stage=valuation/.test(r.url()) && r.method() === 'POST') sent.push(r.postData() || ''); });
    await pg.goto(`${base}/memo?ticker=JNJ&depth=quick&run=1`, { waitUntil: 'domcontentloaded' });
    await pg.waitForFunction(() => !document.getElementById('res').classList.contains('hide'), null, { timeout: 420000 });
    await pg.waitForTimeout(800);
    await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
    if (!sent.length || !/"nm":"35,80,30"/.test(sent[0])) throw new Error('valuation stage did not receive the NM limits: ' + (sent[0] || 'no request'));
    console.log('  memo run sent nm=35,80,30 to the valuation stage');
    await pg.screenshot({ path: path.join(OUT, 'phase4-memo-desktop.png'), fullPage: false });

    await pg.click('#preview-box summary');
    await pg.waitForFunction(() => { const f = document.getElementById('preview-frame'); return f && f.srcdoc && f.srcdoc.length > 5000; }, null, { timeout: 120000 });
    const fr = pg.frameLocator('#preview-frame');
    await fr.locator('h1').first().waitFor({ timeout: 30000 });
    const heads = await fr.locator('h1').allTextContents();
    const nums = heads.map(h => parseInt(h, 10)).filter(n => n >= 1 && n <= 13).slice(0, 13);
    if (nums.join(',') !== '1,2,3,4,5,6,7,8,9,10,11,12,13') throw new Error('preview sections: ' + heads.slice(0, 15).join(' | '));
    // every number in the rendered text carries a tag (same rule as lib/memo/tagcheck.js, applied to the DOM)
    const bad = await fr.locator('body').evaluate(() => {
      const strip = s => s.replace(/\[S\d+[^\]]*\]/g, ' ').replace(/\b\d{10}-\d{2}-\d{6}\b/g, ' ').replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ').replace(/\b(?:19|20)\d{2}\b/g, ' ').replace(/\bFY\s?\d{2,4}\b/gi, ' ').replace(/\b[QH][1-4]\b/g, ' ').replace(/\b(?:10-K|10-Q|8-K|20-F|DEF 14A|Form\s+\d+|Item\s+\d+[A-C]?|EX-\d+(?:\.\d+)?|SIC(?:\s+code)?\s+\d+|CIK\s+\d+|v\d+(?:\.\d+)+|13-section|3-year|5-year|10-year|[Ss]ection\s+\d+)\b/g, ' ').replace(/\bS\d+\b/g, ' ').replace(/\b\d+\.\s/g, ' ');
      const out = [];
      const main = document.getElementById('memo-doc');
      const stop = document.getElementById('section-status');
      for (const el of main.querySelectorAll('p, li, tr, figcaption, h2, .tile')) {
        if (stop && stop.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) continue;
        if (el.tagName === 'TR' && el.querySelector('th')) continue;
        const t = el.innerText.replace(/\s+/g, ' ');
        if (/\d/.test(strip(t)) && !/\[(F|E|O)\]/.test(t)) out.push(el.tagName + ': ' + t.slice(0, 100));
      }
      return out;
    });
    if (bad.length) throw new Error(bad.length + ' untagged numbers in the preview, e.g. ' + bad.slice(0, 3).join(' || '));
    const tagCounts = await fr.locator('.tag').evaluateAll(els => els.reduce((a, e) => { const k = e.textContent.trim(); a[k] = (a[k] || 0) + 1; return a; }, {}));
    // methodology shows the limit actually used
    // 0.7.0: the full limits table moved to Appendix D (appendices file); the peer section states the limits used in one line
    const meth = await fr.locator('p').filter({ hasText: 'Not-meaningful limits used' }).first().innerText();
    if (!/35x/.test(meth) || !/60x/.test(meth)) throw new Error('peer section does not show 35x (used) and 60x (default): ' + meth.replace(/\s+/g, ' '));
    const nfLines = await fr.locator('.nf').allTextContents();
    for (const l of nfLines) if (!/^\s*NOT FOUND \[[A-Z_]+\]/.test(l)) throw new Error('not-found line without a reason code: ' + l.slice(0, 100));
    console.log('  preview: 13 sections, tags', JSON.stringify(tagCounts), '| not-found lines:', nfLines.length, '(all coded)');
    const frameEl = await pg.$('#preview-frame');
    await frameEl.scrollIntoViewIfNeeded();
    await pg.screenshot({ path: path.join(OUT, 'phase4-preview-desktop.png') });
    // full-length render of the preview document itself (what the PDF/Word reader sees), via a second page on the same HTML
    const html = await pg.evaluate(() => document.getElementById('preview-frame').srcdoc);
    const pg2 = await ctx.newPage();
    await pg2.setContent(html, { waitUntil: 'load' });
    await pg2.screenshot({ path: path.join(OUT, 'phase4-memo-13-sections-top.jpg'), type: 'jpeg', quality: 70, clip: { x: 0, y: 0, width: 1280, height: 2600 } });
    await pg2.close();

    // ---- Mobile
    const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    const mp = await mob.newPage();
    await mp.setContent(html, { waitUntil: 'load' });
    const sw = await mp.evaluate(() => document.documentElement.scrollWidth);
    if (sw > 392) throw new Error('preview overflows at 390px: scrollWidth ' + sw);
    await mp.screenshot({ path: path.join(OUT, 'phase4-preview-mobile.png'), fullPage: false });
    await mob.close();
    console.log('  mobile preview scrollWidth:', sw);
    // settings back to defaults so the next run starts clean
    await pg.goto(base + '/settings', { waitUntil: 'domcontentloaded' });
    await pg.click('#reset');
    if (errs.length) throw new Error('browser errors: ' + errs.join(' | '));
    console.log('PASS phase4 browser: settings -> memo -> 13-section tagged preview');
  } catch (e) { failed = e; console.error('FAIL phase4 browser:', e.message); }
  finally { if (browser) await browser.close(); try { srv.kill(); } catch (e) { /* ignore */ } }
  process.exit(failed ? 1 : 0);
})();
