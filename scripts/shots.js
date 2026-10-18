// Screenshot helper: node scripts/shots.js <baseUrl> <outDir> [pages,comma] [--full]
// Uses Playwright Chromium (npx playwright install chromium). Captures desktop 1440 and mobile 390 for each page.
const { chromium } = require('playwright');
const [base, out, only] = process.argv.slice(2);
const pages = ['', 'memo', 'tools', 'watchlist', 'compare', 'settings', 'docs', 'how-it-works', 'privacy', 'accuracy'];
const sel = only && only !== '-' ? only.split(',') : pages.map(p => p || 'index');
(async () => {
  const b = await chromium.launch();
  for (const name of sel) {
    for (const [tag, w, h, mob] of [['d', 1440, 900, false], ['m', 390, 844, true]]) {
      const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mob ? 2 : 1, isMobile: mob }); const pg = await ctx.newPage(); const errs = [];
      pg.on('pageerror', e => errs.push('pageerror ' + e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
      await pg.goto(base + '/' + (name === 'index' ? '' : name), { waitUntil: 'networkidle', timeout: 45000 }).catch(e => errs.push('goto ' + e.message));
      await pg.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } document.querySelectorAll('.rv').forEach(e => e.classList.add('in')); window.scrollTo(0, 0); });
      await new Promise(r => setTimeout(r, 1400));
      const overflow = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await pg.screenshot({ path: `${out}/${name}-${tag}.png`, fullPage: true });
      console.log(name, tag, 'overflowX', overflow, errs.length ? errs.join(' | ').slice(0, 300) : 'ok');
      await ctx.close();
    }
  }
  await b.close();
})();
