// Screenshot helper: node scripts/shots.js <baseUrl> <outDir> [pages,comma] [--full]
// Uses puppeteer-core + system Chrome. Captures desktop 1440 and mobile 390 for each page.
const puppeteer = require('puppeteer-core');
const [base, out, only] = process.argv.slice(2);
const pages = ['', 'memo', 'tools', 'watchlist', 'compare', 'settings', 'docs', 'how-it-works', 'privacy', 'accuracy'];
const sel = only && only !== '-' ? only.split(',') : pages.map(p => p || 'index');
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'], headless: 'new' });
  for (const name of sel) {
    for (const [tag, w, h, mob] of [['d', 1440, 900, false], ['m', 390, 844, true]]) {
      const pg = await b.newPage(); const errs = [];
      pg.on('pageerror', e => errs.push('pageerror ' + e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push('console ' + m.text()); });
      await pg.setViewport({ width: w, height: h, deviceScaleFactor: mob ? 2 : 1, isMobile: mob });
      await pg.goto(base + '/' + (name === 'index' ? '' : name), { waitUntil: 'networkidle0', timeout: 45000 }).catch(e => errs.push('goto ' + e.message));
      await pg.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } document.querySelectorAll('.rv').forEach(e => e.classList.add('in')); window.scrollTo(0, 0); });
      await new Promise(r => setTimeout(r, 1400));
      const overflow = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await pg.screenshot({ path: `${out}/${name}-${tag}.png`, fullPage: true });
      console.log(name, tag, 'overflowX', overflow, errs.length ? errs.join(' | ').slice(0, 300) : 'ok');
      await pg.close();
    }
  }
  await b.close();
})();
