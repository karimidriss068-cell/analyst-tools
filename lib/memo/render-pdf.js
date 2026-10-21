'use strict';
// PDF renderer (pdf-lib, standard fonts, vector charts; no native deps). Draws the neutral block model from docmodel.js.
const { PDFDocument, StandardFonts, rgb, PDFName, PDFString } = require('pdf-lib');
const { hexToRgb } = require('./settings');
const F = require('./fmt');

function clean(s) {
  return String(s == null ? '' : s)
    .replace(/[\u2018\u2019\u201B]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014\u2212]/g, '-').replace(/\u2026/g, '...')
    .replace(/[\u00A0\u2009\u200A\u202F]/g, ' ').replace(/\u2022/g, '\u2022').replace(/\u2265/g, '>=').replace(/\u2264/g, '<=').replace(/\u2192/g, '->')
    .replace(/[\u00AE\u2122\u00A9]/g, '').replace(/\u00D7/g, 'x')
    .replace(/[^\x20-\x7E\u00A1-\u00FF\u2022]/g, '?');
}

// opts.summaryOnly: draw only the executive summary (the blocks before the summary_end mark)
async function renderPdf(model, memo, settings, opts = {}) {
  const mi = model.blocks.findIndex(b => b.k === 'mark' && b.id === 'summary_end');
  const drawBlocks = opts.summaryOnly ? (mi >= 0 ? model.blocks.slice(0, mi) : model.blocks.slice(0, 1)) : model.blocks;
  const doc = await PDFDocument.create();
  const fonts = { r: await doc.embedFont(StandardFonts.Helvetica), b: await doc.embedFont(StandardFonts.HelveticaBold), i: await doc.embedFont(StandardFonts.HelveticaOblique), bi: await doc.embedFont(StandardFonts.HelveticaBoldOblique), s: await doc.embedFont(StandardFonts.TimesRoman), sb: await doc.embedFont(StandardFonts.TimesRomanBold), si: await doc.embedFont(StandardFonts.TimesRomanItalic) };
  const quick = memo.depth === 'quick';
  const acc = hexToRgb(settings.accent);
    const ACC = rgb(...acc), ACCD = rgb(...acc.map(c => c * 0.62)), NAVY = rgb(.051, .165, .122), IVORY = rgb(.969, .961, .933), INK = rgb(.055, .105, .082), MUTED = rgb(.33, .38, .34), LINKC = rgb(.106, .29, .208), RED = rgb(.61, .13, .15), GREEN = rgb(.12, .42, .27), LINE = rgb(.88, .87, .80), PALE = rgb(.945, .94, .905), ZEBRA = rgb(.965, .965, .94);
  const colorOf = { muted: MUTED, link: LINKC, red: RED, green: GREEN, accent: ACCD };
  const PW = 612, PH = 792, MX = quick ? 30 : 40, TOP = quick ? 30 : 36, FOOT = quick ? 40 : 46;
  const BASE = quick ? 6.9 : 9, SMALL = quick ? 6.3 : 8, TINY = 6.2, LH = 1.22;
  const MX0 = MX, CW0 = PW - 2 * MX;
  let mx = MX0, cw = CW0, colMode = false, col = 0, colTop = 0, colBottom = [0, 0], GAPC = 14;
  let logo = null;
  if (settings.logo) { try { logo = settings.logo.type === 'png' ? await doc.embedPng(settings.logo.bytes) : await doc.embedJpg(settings.logo.bytes); } catch (e) { logo = null; } }
  const pages = [];
  let page, y;

  // letter-spaced text (pdf-lib has no tracking): used for short uppercase labels only
  function spaced(pg, text, x, yy, size, font, color, track) {
    let cx = x; for (const ch of clean(text)) { pg.drawText(ch, { x: cx, y: yy, size, font, color }); cx += font.widthOfTextAtSize(ch, size) + track; } return cx - x;
  }
  const spacedW = (text, size, font, track) => [...clean(text)].reduce((w, ch) => w + font.widthOfTextAtSize(ch, size) + track, 0) - track;

  function addLink(pg, x, yy, w, h, url) {
    if (!url || !/^https?:\/\//.test(url)) return;
    const ctx = doc.context;
    const ref = ctx.register(ctx.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x, yy, x + w, yy + h], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) } }));
    const annots = pg.node.lookup(PDFName.of('Annots'));
    if (annots) annots.push(ref); else pg.node.set(PDFName.of('Annots'), ctx.obj([ref]));
  }

  function newPage(first) {
    page = doc.addPage([PW, PH]); pages.push(page);
    page.drawRectangle({ x: 0, y: 0, width: PW, height: PH, color: IVORY });
    if (first) {
      const bh = quick ? 44 : 62;
      page.drawRectangle({ x: 0, y: PH - bh, width: PW, height: bh, color: NAVY });
      page.drawRectangle({ x: 0, y: PH - bh - 1.4, width: PW, height: 1.4, color: ACC });
      page.drawRectangle({ x: MX0, y: PH - bh + 4, width: PW - 2 * MX0, height: .4, color: ACC, opacity: .55 });
      let tx = MX0;
      if (logo) { const sc = Math.min((bh - 14) / logo.height, 130 / logo.width); const w = logo.width * sc, h = logo.height * sc; page.drawRectangle({ x: MX0 - 3, y: PH - bh + (bh - h) / 2 - 3, width: w + 6, height: h + 6, color: rgb(1, 1, 1) }); page.drawImage(logo, { x: MX0, y: PH - bh + (bh - h) / 2, width: w, height: h }); tx = MX0 + w + 14; }
      const fsz = quick ? 11 : 13.5;
      spaced(page, settings.firm.toUpperCase(), tx, PH - bh / 2 - 4, fsz, fonts.sb, rgb(.98, .96, .92), quick ? 1.6 : 2.2);
      const rt = 'INVESTMENT MEMO  \u00B7  ' + memo.depth.toUpperCase(), rd = memo.as_of;
      const rw = spacedW(rt, 6.8, fonts.b, 1.4);
      spaced(page, rt, PW - MX0 - rw, PH - bh / 2 + 4, 6.8, fonts.b, ACC, 1.4);
      page.drawText(rd, { x: PW - MX0 - fonts.r.widthOfTextAtSize(rd, 8), y: PH - bh / 2 - 8, size: 8, font: fonts.r, color: rgb(.80, .87, .83) });
      y = PH - bh - (quick ? 12 : 20);
      const title = clean(`${memo.entity.name} (${memo.entity.ticker})`);
      page.drawText(title, { x: MX0, y: y - 4, size: quick ? 16 : 23, font: fonts.s, color: NAVY });
      y -= quick ? 17 : 26;
      page.drawRectangle({ x: MX0, y: y - 1, width: 34, height: 1.1, color: ACC }); y -= quick ? 3 : 5;
    } else {
      page.drawRectangle({ x: 0, y: PH - 22, width: PW, height: 22, color: NAVY });
      page.drawRectangle({ x: 0, y: PH - 23, width: PW, height: 1, color: ACC });
      spaced(page, settings.firm.toUpperCase(), MX0, PH - 15, 7.2, fonts.b, rgb(.98, .96, .92), 1.6);
      const rt = clean(`${memo.entity.ticker}  \u00B7  ${memo.entity.name}`);
      page.drawText(rt, { x: PW - MX0 - fonts.r.widthOfTextAtSize(rt, 7.4), y: PH - 15, size: 7.4, font: fonts.r, color: rgb(.80, .87, .83) });
      y = PH - 22 - 16;
    }
  }
  function breakCol() {
    if (colMode && col === 0) { colBottom[0] = y; col = 1; mx = MX0 + cw + GAPC; y = colTop; }
    else { newPage(false); if (colMode) { col = 0; mx = MX0; cw = (CW0 - GAPC) / 2; colTop = y; } }
  }
  const ensure = h => { if (y - h < FOOT + 6) breakCol(); };
  function setCols(n) {
    if (n === 2) { colMode = true; col = 0; mx = MX0; cw = (CW0 - GAPC) / 2; colTop = y; colBottom = [y, y]; }
    else { if (colMode) { const lows = col === 1 ? [colBottom[0], y] : [y]; y = Math.min(...lows); } colMode = false; col = 0; mx = MX0; cw = CW0; }
  }

  // ---- text layout with runs ----
  function tokenize(runs, size, baseBold) {
    const toks = [];
    for (const r0 of runs) {
      const r = typeof r0 === 'string' ? { t: r0 } : r0;
      if (r.t == null || r.t === '') continue;
      const key = (r.b || baseBold ? 'b' : '') + (r.i ? 'i' : '') || 'r';
      const font = fonts[key === 'bi' ? 'bi' : key === 'b' ? 'b' : key === 'i' ? 'i' : 'r'];
      const col = r.c ? colorOf[r.c] : null;
      const sz = size * (r.sz || 1);
      for (const w of clean(r.t).split(/(\s+)/)) {
        if (w === '') continue;
        toks.push({ w, font, col, link: r.l, sz, space: /^\s+$/.test(w), width: font.widthOfTextAtSize(w, sz) });
      }
    }
    return toks;
  }
  function wrapToks(toks, maxW) {
    const lines = []; let cur = [], cw = 0;
    for (const t of toks) {
      if (t.space) { if (cur.length) { cur.push(t); cw += t.width; } continue; }
      if (cw + t.width > maxW && cur.length) {
        while (cur.length && cur[cur.length - 1].space) { cw -= cur[cur.length - 1].width; cur.pop(); }
        lines.push({ toks: cur, w: cw }); cur = []; cw = 0;
      }
      if (t.width > maxW) { // hard-break very long tokens (URLs)
        let s = t.w;
        while (s.length) { let k = s.length; while (k > 1 && t.font.widthOfTextAtSize(s.slice(0, k), t.sz) > maxW - cw) k--; const part = s.slice(0, k); cur.push({ ...t, w: part, width: t.font.widthOfTextAtSize(part, t.sz) }); cw += t.font.widthOfTextAtSize(part, t.sz); s = s.slice(k); if (s.length) { lines.push({ toks: cur, w: cw }); cur = []; cw = 0; } }
        continue;
      }
      cur.push(t); cw += t.width;
    }
    while (cur.length && cur[cur.length - 1].space) cur.pop();
    if (cur.length) lines.push({ toks: cur, w: cur.reduce((s, t) => s + t.width, 0) });
    return lines;
  }
  function drawLine(line, x, by, align, maxW, defCol) {
    let cx = x;
    if (align === 'r') cx = x + maxW - line.w; else if (align === 'c') cx = x + (maxW - line.w) / 2;
    let i = 0;
    while (i < line.toks.length) {
      let j = i, text = '', w = 0; const t0 = line.toks[i];
      while (j < line.toks.length && line.toks[j].font === t0.font && line.toks[j].col === t0.col && line.toks[j].link === t0.link && line.toks[j].sz === t0.sz) { text += line.toks[j].w; w += line.toks[j].width; j++; }
      page.drawText(text, { x: cx, y: by, size: t0.sz, font: t0.font, color: t0.col || defCol || INK });
      if (t0.link) { page.drawLine({ start: { x: cx, y: by - 1 }, end: { x: cx + w, y: by - 1 }, thickness: 0.4, color: t0.col || LINKC }); addLink(page, cx, by - 2, w, t0.sz + 2, t0.link); }
      cx += w; i = j;
    }
  }
  function para(runs, { size = BASE, x = mx, w = cw, gap = 3, align = 'l', bold = false, indent = 0, color } = {}) {
    const lines = wrapToks(tokenize(runs, size, bold), w - indent);
    const lh = size * LH;
    for (const ln of lines) { ensure(lh); drawLine(ln, x + indent, y - size, align, w - indent, color); y -= lh; }
    y -= gap;
  }

  // ---- blocks ----
  function h1(text) { ensure(28); y -= quick ? 3 : 7; const sz = quick ? 10.5 : 14; page.drawText(clean(text), { x: mx, y: y - sz, size: sz, font: fonts.s, color: NAVY }); y -= sz + 3; page.drawLine({ start: { x: mx, y }, end: { x: mx + cw, y: y }, thickness: .35, color: LINE }); page.drawRectangle({ x: mx, y: y - .5, width: 30, height: 1.1, color: ACC }); y -= quick ? 4 : 6; }
  function h2(text) { ensure(20); y -= 2; const sz = quick ? 6.4 : 7.2; spaced(page, String(text).toUpperCase(), mx, y - sz, sz, fonts.b, ACCD, quick ? .9 : 1.2); y -= sz + 5; }
  function ul(items, small) { const sz = small ? SMALL : BASE; for (const it of items) { const lines = wrapToks(tokenize(it, sz), cw - 12); const lh = sz * LH; lines.forEach((ln, k) => { ensure(lh); if (k === 0) page.drawText('\u2022', { x: mx + 3, y: y - sz, size: sz, font: fonts.r, color: ACC }); drawLine(ln, mx + 12, y - sz, 'l', cw - 12); y -= lh; }); y -= 1.2; } y -= 2; }
  function prompt(runs) { const sz = quick ? SMALL : BASE - .5; const lines = wrapToks(tokenize(runs, sz), cw - 14); const lh = sz * LH; const hh = lines.length * lh + 6; ensure(hh + 3); page.drawRectangle({ x: mx, y: y - hh, width: cw, height: hh, color: rgb(.99, .965, .9), borderColor: ACC, borderWidth: .5, borderDashArray: [2, 2] }); let by = y - 3; for (const ln of lines) { drawLine(ln, mx + 7, by - sz, 'l', cw - 14); by -= lh; } y -= hh + 4; }
  function box(b) {
    const sz = quick ? 7.2 : 9;
    const rowsL = b.rows.map(r => wrapToks(tokenize(r, sz), cw - 20));
    const lh = sz * LH; const hh = rowsL.reduce((s, l) => s + l.length * lh + 3, 0) + 22;
    ensure(hh + 4);
    page.drawRectangle({ x: mx, y: y - hh, width: cw, height: hh, color: PALE, borderColor: ACC, borderWidth: .5 });
    page.drawRectangle({ x: mx, y: y - hh, width: 2.6, height: hh, color: ACC });
    spaced(page, String(b.title).toUpperCase(), mx + 12, y - 12, 6.2, fonts.b, ACCD, 1);
    let by = y - 18;
    for (const ls of rowsL) { for (const ln of ls) { drawLine(ln, mx + 12, by - sz, 'l', cw - 20); by -= lh; } by -= 3; }
    y -= hh + 6;
  }
  function tiles(tl) {
    const n = tl.length, gap = 6, w = (cw - gap * (n - 1)) / n, h = quick ? 30 : 42;
    ensure(h + 6);
    tl.forEach((t, i) => {
      const x = mx + i * (w + gap);
      page.drawRectangle({ x, y: y - h, width: w, height: h, color: PALE, borderColor: LINE, borderWidth: .5 });
      page.drawRectangle({ x, y: y - 1.1, width: w, height: 1.1, color: ACC, opacity: .8 });
      spaced(page, t.l.toUpperCase(), x + 7, y - 11, 5.3, fonts.b, MUTED, .7);
      page.drawText(clean(t.v), { x: x + 7, y: y - (quick ? 23 : 27), size: quick ? 12.5 : 16, font: fonts.s, color: NAVY });
      if (!quick) page.drawText(clean(t.sub || '').slice(0, 46), { x: x + 7, y: y - 36, size: 6, font: fonts.r, color: MUTED });
    });
    y -= h + 6;
  }
  function table(b) {
    const sz = b.tiny ? TINY : b.small ? SMALL : (quick ? SMALL + .2 : BASE - .3);
    const tot = b.cols.reduce((s, c) => s + c.w, 0);
    const widths = b.cols.map(c => c.w / tot * cw);
    const padX = 3, padY = quick ? 1.5 : 2.2;
    const cellToks = (c, bold) => { const runs = c == null ? [''] : Array.isArray(c) ? c : [typeof c === 'object' ? { ...c, t: c.t } : String(c)]; return tokenize(runs, sz, bold); };
    const rowsDraw = [];
    const calc = (cells, head, ri) => cells.map((c, i) => {
      const toks = cellToks(c, head); const lines = wrapToks(toks, widths[i] - 2 * padX); return lines;
    });
    const drawRow = (cells, head, ri) => {
      const L = calc(cells, head, ri);
      const nl = Math.max(1, ...L.map(l => l.length));
      const lh = sz * LH; const hh = nl * lh + 2 * padY;
      if (y - hh < FOOT + 6) { breakCol(); drawHead(); }
      if (head) { page.drawLine({ start: { x: mx, y: y - hh }, end: { x: mx + cw, y: y - hh }, thickness: .8, color: NAVY }); }
      else if (b.bold && b.bold.includes(ri)) page.drawRectangle({ x: mx, y: y - hh, width: cw, height: hh, color: PALE });
      else if (ri % 2 === 1) page.drawRectangle({ x: mx, y: y - hh, width: cw, height: hh, color: ZEBRA, opacity: .8 });
      let x = mx;
      cells.forEach((c, i) => {
        if (c && typeof c === 'object' && c.hl) page.drawRectangle({ x, y: y - hh, width: widths[i], height: hh, color: PALE, borderColor: ACC, borderWidth: .8 });
        let by = y - padY;
        const al = head ? (b.cols[i].a === 'r' ? 'r' : b.cols[i].a === 'c' ? 'c' : 'l') : (b.cols[i].a || 'l');
        for (const ln of L[i]) { drawLine(ln, x + padX, by - sz, al, widths[i] - 2 * padX, head ? NAVY : null); by -= lh; }
        x += widths[i];
      });
      if (!head) page.drawLine({ start: { x: mx, y: y - hh }, end: { x: mx + cw, y: y - hh }, thickness: .25, color: LINE });
      y -= hh;
    };
    const drawHead = () => drawRow(b.head.map(h => ({ t: h, b: true, c: undefined })), true, 0);
    // head cells are plain strings -> force white via defCol
    ensure(sz * LH * 2 + 8);
    drawRow(b.head.map(h => ({ t: String(h), b: true })), true, 0);
    b.rows.forEach((r, ri) => drawRow(r.map(c => (typeof c === 'string' || c == null ? c : c)), false, ri));
    y -= 4;
    if (b.note) para([{ t: b.note, c: 'muted' }], { size: SMALL - .3 });
  }

  // ---- charts ----
  const nice = v => (Math.abs(v) >= 100 ? '$' + Math.round(v) : '$' + v.toFixed(1));
  function football(b) {
    const items = b.data.items, price = b.data.price;
    if (!items.length) return;
    const rowH = b.compact ? 13 : 20, labW = b.compact ? 118 : 150, barX = mx + labW, barW = cw - labW - 8;
    const all = items.flatMap(i => [i.low, i.high]).concat(price != null ? [price] : []);
    let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * .06 || 1; lo = Math.max(0, lo - pad); hi += pad;
    const X = v => barX + (v - lo) / (hi - lo) * barW;
    const hh = items.length * rowH + 22 + (b.caption ? 0 : 0);
    ensure(hh + (b.compact ? 10 : 24));
    const top = y;
    // gridlines
    for (let k = 0; k <= 4; k++) { const v = lo + (hi - lo) * k / 4, gx = X(v); page.drawLine({ start: { x: gx, y: top - 10 }, end: { x: gx, y: top - 10 - items.length * rowH }, thickness: .25, color: LINE }); page.drawText(nice(v), { x: gx - 8, y: top - 18 - items.length * rowH, size: 5.8, font: fonts.r, color: MUTED }); }
    items.forEach((it, i) => {
      const ry = top - 10 - (i + 1) * rowH;
      page.drawText(clean(it.label + (it.kind === 'market' ? ' [F]' : ' [E]')), { x: mx, y: ry + rowH / 2 - 2, size: b.compact ? 6.2 : 7.6, font: fonts.r, color: INK });
      const colr = it.kind === 'dcf' ? NAVY : it.kind === 'market' ? rgb(.72, .68, .6) : ACC;
      page.drawRectangle({ x: X(it.low), y: ry + 3, width: Math.max(1.5, X(it.high) - X(it.low)), height: rowH - 6, color: colr, opacity: .95 });
      if (it.mid != null) page.drawLine({ start: { x: X(it.mid), y: ry + 2 }, end: { x: X(it.mid), y: ry + rowH - 2 }, thickness: 1.4, color: IVORY });
      const fs = b.compact ? 5.6 : 6.4;
      page.drawText(nice(it.low), { x: X(it.low) - fonts.r.widthOfTextAtSize(nice(it.low), fs) - 2, y: ry + rowH / 2 - 2, size: fs, font: fonts.r, color: INK });
      page.drawText(nice(it.high), { x: X(it.high) + 2, y: ry + rowH / 2 - 2, size: fs, font: fonts.r, color: INK });
    });
    if (price != null) {
      const px = X(price);
      for (let yy = top - 8; yy > top - 10 - items.length * rowH; yy -= 4) page.drawLine({ start: { x: px, y: yy }, end: { x: px, y: yy - 2 }, thickness: 1, color: RED });
      page.drawText('Price ' + F.px(price) + ' [F]', { x: px - 20, y: top - 6, size: 6.2, font: fonts.b, color: RED });
    }
    if (b.data.weighted != null) { const wx = X(b.data.weighted); page.drawRectangle({ x: wx - 2.5, y: top - 14 - items.length * rowH + 6, width: 5, height: 5, color: GREEN, rotate: undefined }); }
    y = top - hh - 2;
    if (b.caption) para([{ t: b.caption + (b.data.weighted != null ? ' Green square = probability-weighted DCF [E].' : ''), c: 'muted' }], { size: SMALL - .4, gap: 4 });
  }
  // stacked horizontal bars, one per fiscal year: the uses of free cash flow on one scale; the red tick is the year's free cash flow
  function stack(b) {
    const rows = (b.data && b.data.rows) || []; if (!rows.length) return;
    const rowH = quick ? 9 : 12, labW = quick ? 34 : 42, barX = mx + labW, barW = cw - labW - 20, cols = [NAVY, ACC, rgb(.72, .68, .6)];
    const tot = r => r.parts.reduce((a, v) => a + (v > 0 ? v : 0), 0);
    const maxV = Math.max(...rows.map(r => Math.max(tot(r), r.fcf > 0 ? r.fcf : 0))); if (!(maxV > 0)) return;
    ensure(rows.length * rowH + 22);
    const top = y;
    rows.forEach((r, i) => {
      const ry = top - (i + 1) * rowH; let x = barX;
      page.drawText(clean(r.label), { x: mx, y: ry + 2, size: quick ? 5.8 : 7, font: fonts.r, color: INK });
      r.parts.forEach((v, k) => { if (v > 0) { const w = v / maxV * barW; page.drawRectangle({ x, y: ry + 1, width: w, height: rowH - 3, color: cols[k % cols.length] }); x += w; } });
      if (r.fcf > 0) { const fx = barX + r.fcf / maxV * barW; page.drawLine({ start: { x: fx, y: ry }, end: { x: fx, y: ry + rowH - 1 }, thickness: 1.4, color: RED }); }
    });
    y = top - rows.length * rowH - 3;
    para([{ t: (b.caption || '') + ' Bars: ' + b.data.series.map((s0, k) => ['dark', 'accent', 'grey'][k] + ' = ' + s0).join(', ') + '; red tick = free cash flow. ' + (b.data.note || ''), c: 'muted' }], { size: SMALL - .4, gap: 3 });
  }
  function scenario(b) {
    const d = b.data; const items = d.items.filter(i => i.v != null); if (!items.length) return;
    const H = 90, W = cw * .6, x0 = mx + 30;
    ensure(H + 36);
    const vals = items.map(i => i.v).concat(d.price != null ? [d.price] : [], d.weighted != null ? [d.weighted] : []);
    const hi = Math.max(...vals) * 1.15, Y = v => y - 14 - (1 - Math.max(0, v) / hi) * (H - 14) + 0; // not used
    const base = y - H; // baseline y
    const Yv = v => base + (Math.max(0, v) / hi) * (H - 18);
    page.drawLine({ start: { x: x0, y: base }, end: { x: x0 + W, y: base }, thickness: .6, color: MUTED });
    const bw = W / items.length * .5;
    items.forEach((it, i) => {
      const cx = x0 + (i + .5) * W / items.length;
      page.drawRectangle({ x: cx - bw / 2, y: base, width: bw, height: Yv(it.v) - base, color: it.name === 'Base' ? NAVY : ACC });
      page.drawText(F.px(it.v), { x: cx - 16, y: Yv(it.v) + 3, size: 7.5, font: fonts.b, color: INK });
      page.drawText(`${it.name}${it.p != null ? ' (' + F.pct(it.p, 0) + ')' : ''} [E]`, { x: cx - 24, y: base - 9, size: 7, font: fonts.r, color: INK });
    });
    if (d.price != null) { page.drawLine({ start: { x: x0 - 4, y: Yv(d.price) }, end: { x: x0 + W + 4, y: Yv(d.price) }, thickness: 1, color: RED, dashArray: [3, 2] }); page.drawText('Price ' + F.px(d.price), { x: x0 + W + 8, y: Yv(d.price) - 2, size: 7, font: fonts.b, color: RED }); }
    if (d.weighted != null) { page.drawLine({ start: { x: x0 - 4, y: Yv(d.weighted) }, end: { x: x0 + W + 4, y: Yv(d.weighted) }, thickness: 1, color: GREEN, dashArray: [1, 2] }); page.drawText('Weighted ' + F.px(d.weighted), { x: x0 + W + 8, y: Yv(d.weighted) - 2, size: 7, font: fonts.b, color: GREEN }); }
    y = base - 16;
    if (b.caption) para([{ t: b.caption, c: 'muted' }], { size: SMALL - .4, gap: 4 });
  }

  newPage(true);
  for (const b of drawBlocks) {
    switch (b.k) {
      case 'tiles': tiles(b.tiles); break;
      case 'h1': h1(b.t); break;
      case 'h2': h2(b.t); break;
      case 'p': para(b.r, { size: b.small ? SMALL : BASE }); break;
      case 'ul': ul(b.items, b.small); break;
      case 'prompt': prompt(b.r); break;
      case 'box': box(b); break;
      case 'table': table(b); break;
      case 'chart': if (b.type === 'football') football(b); else if (b.type === 'stack') stack(b); else scenario(b); break;
      case 'pb': setCols(1); newPage(false); break;
      case 'cols': setCols(b.n); break;
      default: break;
    }
  }
  // footers
  const total = pages.length;
  const disc = clean(settings.disclaimer + (settings.disclaimerExtra ? ' ' + settings.disclaimerExtra : ''));
  const dsz = quick ? 5.2 : 5.8;
  pages.forEach((pg, i) => {
    pg.drawLine({ start: { x: MX0, y: FOOT - 2 }, end: { x: PW - MX0, y: FOOT - 2 }, thickness: .4, color: ACC }); pg.drawRectangle({ x: MX0, y: FOOT - 2.6, width: 22, height: 1.1, color: ACC });
    const font = fonts.r;
    // wrap disclaimer
    const words = disc.split(' '); const lines = []; let cur = '';
    for (const w of words) { const tt = cur ? cur + ' ' + w : w; if (font.widthOfTextAtSize(tt, dsz) <= CW0 - 60) cur = tt; else { lines.push(cur); cur = w; } }
    if (cur) lines.push(cur);
    lines.slice(0, 4).forEach((l, k) => pg.drawText(l, { x: MX0, y: FOOT - 9 - k * (dsz + 1.4), size: dsz, font, color: MUTED }));
    const pn = `${i + 1} / ${total}`;
    pg.drawText(pn, { x: PW - MX0 - fonts.s.widthOfTextAtSize(pn, 9), y: FOOT - 10, size: 9, font: fonts.s, color: NAVY });
    const fn = clean(settings.firm).slice(0, 40).toUpperCase(); const fw = spacedW(fn, 5.2, fonts.b, .9); spaced(pg, fn, PW - MX0 - fw, FOOT - 19, 5.2, fonts.b, MUTED, .9);
  });
  doc.setTitle(`${memo.entity.name} (${memo.entity.ticker}) ${opts.summaryOnly ? 'executive summary' : 'investment memo'} - ${memo.as_of}`);
  doc.setAuthor(settings.firm); doc.setCreator('Analyst Tools'); doc.setProducer('Analyst Tools (pdf-lib)');
  return { bytes: await doc.save(), pages: total };
}
module.exports = { renderPdf };
