// Captures the memo page mid-run (progress checklist) and after the run (results) at desktop and mobile widths.
// usage: node scripts/shots-memo.js <base> <outDir> [ticker] [depth]      (Playwright Chromium: npx playwright install chromium)
const { chromium } = require('playwright');
const fs = require('fs');
const [base = 'http://localhost:3939', out = 'shots', ticker = 'JNJ', depth = 'quick'] = process.argv.slice(2);
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  let bad = 0;
  for (const [tag, w, h, mob] of [['d', 1440, 900, false], ['m', 390, 844, true]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mob ? 2 : 1, isMobile: mob });
    const pg = await ctx.newPage(); const errs = [];
    pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await pg.goto(`${base}/memo?ticker=${ticker}&depth=${depth}&run=1`, { waitUntil: 'domcontentloaded' });
    await pg.waitForFunction(() => document.querySelectorAll('#clist li.st-ok').length >= 3, null, { timeout: 90000 }).catch(() => {});
    await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
    await pg.screenshot({ path: `${out}/memo-running-${tag}.png`, fullPage: true });
    await pg.waitForFunction(() => !document.getElementById('res').classList.contains('hide'), null, { timeout: 300000 }).catch(() => errs.push('result never shown'));
    await pg.waitForTimeout(1200);
    await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
    await pg.screenshot({ path: `${out}/memo-result-${tag}.png`, fullPage: true });
    console.log(tag, errs.length ? errs.join(' | ') : 'ok'); bad += errs.length;
    await ctx.close();
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
