// Captures the memo page mid-run (progress checklist) and after the run (results). node scripts/shots-memo.js <base> <outDir>
const puppeteer = require('puppeteer-core'); const [base, out] = process.argv.slice(2);
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  for (const [tag, w, h, mob] of [['d', 1440, 900, false], ['m', 390, 844, true]]) {
    const pg = await b.newPage(); const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('console', m => m.type() === 'error' && errs.push(m.text()));
    await pg.setViewport({ width: w, height: h, deviceScaleFactor: mob ? 2 : 1, isMobile: mob });
    await pg.goto(base + '/memo?ticker=AAPL&depth=quick&run=1', { waitUntil: 'domcontentloaded' });
    await pg.waitForFunction(() => document.querySelectorAll('#clist li.st-ok').length >= 3, { timeout: 60000 }).catch(() => {});
    await new Promise(r => setTimeout(r, 400));
    await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
    await pg.screenshot({ path: `${out}/memo-running-${tag}.png`, fullPage: true });
    await pg.waitForFunction(() => !document.getElementById('res').classList.contains('hide'), { timeout: 90000 }).catch(() => errs.push('result never shown'));
    await new Promise(r => setTimeout(r, 1200));
    await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
    await pg.screenshot({ path: `${out}/memo-result-${tag}.png`, fullPage: true });
    console.log(tag, errs.length ? errs.join(' | ') : 'ok'); await pg.close();
  }
  await b.close();
})();
