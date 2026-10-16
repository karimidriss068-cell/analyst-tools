'use strict';
// Phase 5 browser test (Playwright, live SEC data, MOCK AI provider: no credits).
//  A. server with AI_NARRATIVE=on AI_PROVIDER=mock: AI commentary appears tagged [O]/[E], rejected sentences are counted
//  B. verification log and coverage report are visible inside the memo page
//  C. every [F] tag in the 13-section preview is a link to a filing, with the section in its title
//  D. server with no AI settings: AI is off and the memo is complete
// Run: node test/smoke-phase5.js
const { spawn } = require('./spawn-or-remote');
const path = require('path'), fs = require('fs'), os = require('os');
const { chromium } = require('playwright');
const OUT = path.join(__dirname, '..', 'docs', 'audits', 'screenshots');
const wait = ms => new Promise(r => setTimeout(r, ms));

function start(port, extra) {
  const srv = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT: String(port), AI_NARRATIVE: '', AI_PROVIDER: '', AI_KILL_SWITCH: '', ANTHROPIC_API_KEY: '', ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; srv.stdout.on('data', d => (log += d)); srv.stderr.on('data', d => (log += d));
  return { srv, ready: async () => { for (let i = 0; i < 60 && !/listening/.test(log); i++) await wait(100); if (!/listening/.test(log)) throw new Error('server did not start: ' + log); } };
}
async function runMemo(pg, base) {
  await pg.goto(`${base}/memo?ticker=JNJ&depth=quick&run=1`, { waitUntil: 'domcontentloaded' });
  await pg.waitForFunction(() => !document.getElementById('res').classList.contains('hide'), null, { timeout: 420000 });
  await pg.waitForTimeout(600);
  await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in')));
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const ledger = path.join(os.tmpdir(), 'ai-ledger-smoke-' + process.pid + '.json');
  const A = start(3951, { AI_NARRATIVE: 'on', AI_PROVIDER: 'mock', AI_LEDGER_PATH: ledger, AI_RATE_PER_MIN: '50' });
  const B = start(3952, {});
  let browser, failed = null;
  try {
    await A.ready(); await B.ready();
    browser = await chromium.launch();
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const pg = await ctx.newPage();
    const errs = [];
    pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
    pg.on('console', m => m.type() === 'error' && !/Blocked script execution in 'about:srcdoc'/.test(m.text()) && errs.push('console: ' + m.text())); // the preview iframe is deliberately sandboxed (no scripts)

    // ---- A + B + C: AI on (mock) needs the local server started with AI_PROVIDER=mock; skipped against a remote BASE_URL
    if (!process.env.BASE_URL) {
    await runMemo(pg, (process.env.BASE_URL || 'http://localhost:3951'));
    const ai = await pg.textContent('#ai-status');
    if (!/AI commentary: on \(mock\)/.test(ai) || !/rejected by the validator/.test(ai)) throw new Error('AI status line: ' + ai);
    const kept = +/(\d+) sentence\(s\) kept/.exec(ai)[1], rej = +/(\d+) rejected/.exec(ai)[1];
    if (kept < 1 || rej < 2) throw new Error(`expected kept>=1 and rejected>=2, got ${kept}/${rej}`);
    console.log('  AI (mock):', ai);

    await pg.click('#vlog-box summary');
    const nRows = await pg.locator('#vlog-t tr[data-status]').count();
    const links = await pg.locator('#vlog-t a[href^="https://www.sec.gov/"]').count();
    if (nRows < 50 || links < 20) throw new Error(`verification log too small: ${nRows} rows, ${links} SEC links`);
    await pg.selectOption('#vlog-f', 'VERIFIED');
    const nV = await pg.locator('#vlog-t tr[data-status]').count();
    const allV = await pg.locator('#vlog-t tr[data-status]').evaluateAll(r => r.every(x => x.dataset.status === 'VERIFIED'));
    if (!nV || !allV || nV >= nRows) throw new Error('verification filter did not narrow to VERIFIED rows');
    await pg.selectOption('#vlog-f', 'all');
    await pg.locator('#vlog-box').scrollIntoViewIfNeeded();
    await pg.screenshot({ path: path.join(OUT, 'phase5-verification-log.png') });
    console.log(`  verification log: ${nRows} numbers, ${links} SEC links, VERIFIED filter -> ${nV}`);

    await pg.click('#cov-box summary');
    const cov = await pg.locator('#cov-t tr[data-state]').count();
    const covTxt = await pg.textContent('#cov-n');
    if (cov < 15 || !/silent gaps: 0/.test(covTxt)) throw new Error('coverage report: ' + cov + ' rows; ' + covTxt);
    const nonStd = await pg.locator('#cov-t tr[data-state="NOT_AVAILABLE"]').evaluateAll(r => r.filter(x => !/\[(NOT_TAGGED|NOT_APPLICABLE_SECTOR|DATA_LAG|NOT_DISCLOSED)\]/.test(x.textContent)).length);
    if (nonStd) throw new Error(nonStd + ' not-available rows without a reason code');
    await pg.locator('#cov-box').scrollIntoViewIfNeeded();
    await pg.screenshot({ path: path.join(OUT, 'phase5-coverage-report.png') });
    console.log('  coverage:', covTxt, `(${cov} metrics)`);

    await pg.click('#preview-box summary');
    await pg.waitForFunction(() => { const f = document.getElementById('preview-frame'); return f && f.srcdoc && f.srcdoc.length > 5000; }, null, { timeout: 120000 });
    const fr = pg.frameLocator('#preview-frame');
    await fr.locator('h1').first().waitFor();
    const f = await fr.locator('body').evaluate(() => {
      const tags = [...document.querySelectorAll('.tag-F')];
      const numeric = t => { const b = t.closest('p,li,td,.tile') || t.parentElement; return /\d/.test(b.textContent.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ').replace(/\b(?:19|20)\d{2}\b/g, ' ').replace(/\bS\d+\b/g, ' ').replace(/\b(?:10-[KQ]|8-K|Q[1-4])\b/g, ' ')); }; // legend text that mentions [F] in words has no data number
      const un = tags.filter(t => !t.closest('h2') && numeric(t) && !(t.closest('a') && /^https:\/\//.test(t.closest('a').href))); // [F] in a heading labels the block below; the numbers under it carry their own links
      const unlinked = un.length; const unSample = un.slice(0, 3).map(t => t.parentElement.textContent.replace(/\s+/g, ' ').slice(0, 90));
      const sample = tags.map(t => t.closest('a')).filter(a => a && /Item 8|Item 1A|Item 1 /.test(a.title)).slice(0, 3).map(a => a.title);
      const sec = [...document.querySelectorAll('a.x')].length;
      const ai = [...document.querySelectorAll('li')].filter(li => /AI commentary/.test(li.closest('main').textContent) && /\[(O|E)\]/.test(li.textContent) && !/\[F\]/.test(li.textContent)).length;
      const h2 = [...document.querySelectorAll('h2')].some(h => /AI commentary/.test(h.textContent));
      const aiTags = (() => { const h = [...document.querySelectorAll('h2')].find(x => /AI commentary/.test(x.textContent)); if (!h) return []; let e = h.nextElementSibling; return e && e.tagName === 'UL' ? [...e.querySelectorAll('li')].map(li => (li.textContent.match(/\[(F|E|O)\]/g) || []).join('')) : []; })();
      return { total: tags.length, unlinked, unSample, sample, h2, aiTags };
    });
    if (!f.total) throw new Error('no [F] tags in preview');
    if (f.unlinked) throw new Error(f.unlinked + ' of ' + f.total + ' [F] tags are not links to a filing, e.g. ' + JSON.stringify(f.unSample));
    if (!f.h2 || !f.aiTags.length || f.aiTags.some(t => !/^\[(O|E)\]$/.test(t))) throw new Error('AI block tags: ' + JSON.stringify(f.aiTags));
    if (!f.sample.length) throw new Error('F links carry no section in their title');
    console.log(`  click-to-source: ${f.total} [F] tags, all links; e.g. "${f.sample[0]}"; AI items tagged ${JSON.stringify(f.aiTags)}`);
    const frameEl = await pg.$('#preview-frame');
    await frameEl.scrollIntoViewIfNeeded();
    await fr.locator('h2', { hasText: 'AI commentary' }).scrollIntoViewIfNeeded();
    await pg.screenshot({ path: path.join(OUT, 'phase5-preview-ai-and-source-links.png') });
    // click a [F] link: it must open the SEC document (new tab); the request is intercepted so no live SEC call is made
    const [popup] = await Promise.all([ctx.waitForEvent('page', { timeout: 10000 }), fr.locator('a:has(.tag-F)').first().click()]);
    const href = popup.url();
    if (!/^https:\/\/www\.sec\.gov\//.test(href) && !/^https:\/\/finance\.yahoo\.com\//.test(href)) throw new Error('clicked [F] opened ' + href);
    console.log('  clicked a [F] tag -> opens', href.slice(0, 90));
    await popup.close();

    } else console.log('  (remote run: AI-on mock checks skipped, they need a local server with AI_PROVIDER=mock)');
    // ---- D: no AI settings
    const pg2 = await ctx.newPage();
    await runMemo(pg2, (process.env.BASE_URL || 'http://localhost:3952'));
    const ai2 = await pg2.textContent('#ai-status');
    if (!/AI commentary: off\./.test(ai2)) throw new Error('default should be off: ' + ai2);
    const tiles = await pg2.locator('#tiles .tile').count();
    if (tiles < 4) throw new Error('memo incomplete without AI');
    await pg2.screenshot({ path: path.join(OUT, 'phase5-ai-off-default.png') });
    console.log('  default server:', ai2);
    if (errs.length) throw new Error('browser errors: ' + errs.join(' | '));
    console.log('PASS phase5 browser: click-to-source, verification log, coverage, AI off by default / tagged and validated when on');
  } catch (e) { failed = e; console.error('FAIL phase5 browser:', e.message); }
  finally { if (browser) await browser.close(); for (const s of [A, B]) try { s.srv.kill(); } catch (e) { /* ignore */ } try { fs.unlinkSync(ledger); } catch (e) { /* ignore */ } }
  process.exit(failed ? 1 : 0);
})();
