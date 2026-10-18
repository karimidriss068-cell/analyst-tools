// Rough WCAG AA contrast check of rendered text (solid backgrounds only; gradient/image backgrounds approximated by their base colour).
const { chromium } = require('playwright'); const base = process.argv[2];
const pages = ['', 'memo', 'tools', 'watchlist', 'compare', 'settings', 'docs', 'how-it-works', 'privacy', 'accuracy'];
(async () => {
  const b = await chromium.launch();
  let bad = 0;
  for (const p of pages) {
    const pg = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
    await pg.goto(base + '/' + p, { waitUntil: 'networkidle' });
    await pg.evaluate(() => document.querySelectorAll('.rv').forEach(e => e.classList.add('in'))); await new Promise(r => setTimeout(r, 1200));
    const res = await pg.evaluate(() => {
      const parse = c => { const m = c.match(/[\d.]+/g).map(Number); return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 }; };
      const lum = ({ r, g, b }) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b); };
      const over = (fg, bg) => ({ r: fg.r * fg.a + bg.r * (1 - fg.a), g: fg.g * fg.a + bg.g * (1 - fg.a), b: fg.b * fg.a + bg.b * (1 - fg.a), a: 1 });
      const bgOf = el => { let stack = []; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e); const c = parse(s.backgroundColor);
        if (!stack.length && /^linear-gradient/.test(s.backgroundImage)) { const ms = [...s.backgroundImage.matchAll(/rgba?\(([^)]+)\)/g)].map(m => m[1].split(',').map(Number)).filter(a => (a.length < 4 ? 1 : a[3]) > 0.9); if (ms.length) return { r: ms.reduce((t, a) => t + a[0], 0) / ms.length, g: ms.reduce((t, a) => t + a[1], 0) / ms.length, b: ms.reduce((t, a) => t + a[2], 0) / ms.length, a: 1 }; }
        if (e.classList && e.classList.contains('specimen')) return { r: 247, g: 245, b: 238, a: 1 };
        if (e.classList && e.classList.contains('sec-dark') && c.a < 1) return { r: 13, g: 42, b: 31, a: 1 }; // dark band uses a gradient/image background
        if (c.a > 0) stack.push(c); if (c.a >= 1) break; if (s.backgroundImage !== 'none' && !stack.length) { const dark = e.closest('.hero,.phead,.sec-dark,.nav,footer,.specimen'); if (dark && !dark.classList.contains('specimen')) return { r: 13, g: 42, b: 31, a: 1 }; } }
        let c = { r: 250, g: 247, b: 240, a: 1 }; for (const s of stack.reverse()) c = over(s, c); return c; };
      const out = []; const seen = new Set();
      for (const el of document.querySelectorAll('body *')) {
        if (!el.childNodes.length || ![...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
        const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.display === 'none' || +s.opacity === 0) continue; const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
        if (el.closest('.hide')) continue;
        let fg = parse(s.color); const bg = bgOf(el); fg = over(fg, bg);
        const L1 = lum(fg), L2 = lum(bg); const cr = (Math.max(L1, L2) + .05) / (Math.min(L1, L2) + .05);
        const size = parseFloat(s.fontSize), bold = +s.fontWeight >= 700; const large = size >= 24 || (size >= 18.66 && bold);
        if (cr < (large ? 3 : 4.5)) { const k = el.tagName + '.' + el.className + ' ' + s.color + ' on ' + `rgb(${bg.r|0},${bg.g|0},${bg.b|0})` + ' ' + cr.toFixed(2); if (!seen.has(k)) { seen.add(k); out.push(k + ' "' + el.textContent.trim().slice(0, 30) + '"'); } }
      }
      return out;
    });
    console.log('/' + p, res.length ? '\n  ' + res.join('\n  ') : 'ok'); bad += res.length; await pg.close();
  }
  await b.close(); console.log('total flagged', bad);
})();
