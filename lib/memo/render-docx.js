'use strict';
// DOCX renderer (docx npm package, pure JS). Charts are drawn as shaded table grids (editable, no images/native deps).
const D = require('docx');
const F = require('./fmt');
const { Document, Packer, Paragraph, TextRun, ExternalHyperlink, Table, TableRow, TableCell, WidthType, ShadingType, AlignmentType, Header, Footer, PageNumber, ImageRun, BorderStyle, SectionType, TableLayoutType, VerticalAlign, HeightRule, PageBreak } = D;

const COL = { link: '1B4A35', muted: '566057', red: '9B2226', green: '1F6B45', accent: '7A5C2A', navy: '0D2A1F' };
const NAVY = '0D2A1F', IVORYTXT = 'F7F5EE', DISP = 'Georgia';
const clean = s => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

function imgSize(buf, type) {
  try {
    if (type === 'png') return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
    let i = 2;
    while (i < buf.length) { if (buf[i] !== 0xff) { i++; continue; } const m = buf[i + 1]; if (m >= 0xc0 && m <= 0xc3) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }; i += 2 + buf.readUInt16BE(i + 2); }
  } catch (e) { /* ignore */ }
  return { w: 200, h: 60 };
}

async function renderDocx(model, memo, settings) {
  const quick = memo.depth === 'quick';
  const acc = settings.accent.replace('#', '').toUpperCase();
  const pale = (() => { const c = [0, 2, 4].map(i => parseInt(acc.slice(i, i + 2), 16)); return c.map(x => Math.round(255 - (255 - x) * 0.1).toString(16).padStart(2, '0')).join('').toUpperCase(); })();
  const FONT = 'Calibri';
  const accD = (() => { const c = [0, 2, 4].map(i => parseInt(acc.slice(i, i + 2), 16)); return c.map(x => Math.round(x * 0.62).toString(16).padStart(2, '0')).join('').toUpperCase(); })();
  const BASE = quick ? 14 : 18, SMALL = quick ? 12 : 16, TINY = 11; // half-points
  const PAGEW = 12240, MARG = quick ? 560 : 800, CWD = PAGEW - 2 * MARG;
  const noB = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const NOBORD = { top: noB, bottom: noB, left: noB, right: noB };
  const hair = { style: BorderStyle.SINGLE, size: 2, color: 'E0DCC9' };

  const mkRun = (r, size, bold) => {
    const o = typeof r === 'string' ? { t: r } : r;
    const common = { text: clean(o.t), font: o.f || FONT, size: Math.round(size * (o.sz || 1)), bold: !!(o.b || bold), italics: !!o.i, color: o.c ? COL[o.c] : undefined };
    if (o.l && /^https?:\/\//.test(o.l)) return new ExternalHyperlink({ link: o.l, children: [new TextRun({ ...common, color: COL.link, underline: {} })] });
    return new TextRun(common);
  };
  const par = (runs, { size = BASE, align, after = 60, before = 0, bold = false, shade, indent, keepNext } = {}) => new Paragraph({
    children: (Array.isArray(runs) ? runs : [runs]).map(r => mkRun(r, size, bold)), alignment: align, spacing: { after, before, line: quick ? 214 : 252 },
    shading: shade ? { type: ShadingType.CLEAR, fill: shade, color: 'auto' } : undefined, indent, keepNext,
  });
  let colsOn = false;
  const body = [];
  const AW = () => (quick && colsOn ? Math.floor((CWD - 300) / 2) : CWD); // available width (half in two-column mode)
  const sectionsOut = [];
  let cur = body;
  const push = x => cur.push(x);

  const cellContent = (c, size, bold, align) => {
    const runs = c == null ? [''] : Array.isArray(c) ? c : [typeof c === 'object' ? c : String(c)];
    return par(runs, { size, bold, align, after: 0 });
  };
  const alignOf = a => (a === 'r' ? AlignmentType.RIGHT : a === 'c' ? AlignmentType.CENTER : AlignmentType.LEFT);

  function table(b) {
    const size = b.tiny ? TINY : b.small ? SMALL : quick ? SMALL : BASE - 1;
    const tot = b.cols.reduce((s, c) => s + c.w, 0);
    const wcur = AW();
    const widths = b.cols.map(c => Math.floor(c.w / tot * wcur));
    const mk = (cells, head, ri) => new TableRow({
      tableHeader: head, cantSplit: true,
      children: cells.map((c, i) => {
        const hl = c && typeof c === 'object' && !Array.isArray(c) && c.hl;
        const runs = head ? [{ t: String(c), b: true, c: undefined }] : null;
        const para = head ? new Paragraph({ children: [new TextRun({ text: clean(String(c)), font: FONT, size, bold: true, color: NAVY, characterSpacing: 8 })], alignment: alignOf(b.cols[i].a), spacing: { after: 0 } }) : cellContent(c, size, b.bold && b.bold.includes(ri), alignOf(b.cols[i].a));
        return new TableCell({ width: { size: widths[i], type: WidthType.DXA }, children: [para], margins: { top: 25, bottom: 25, left: 60, right: 60 }, verticalAlign: VerticalAlign.CENTER,
          shading: head ? undefined : (b.bold && b.bold.includes(ri)) || hl ? { type: ShadingType.CLEAR, fill: pale, color: 'auto' } : ri % 2 ? { type: ShadingType.CLEAR, fill: 'F5F3EA', color: 'auto' } : undefined,
          borders: { top: noB, left: noB, right: noB, bottom: head ? { style: BorderStyle.SINGLE, size: 8, color: NAVY } : hair } });
      }),
    });
    push(new Table({ width: { size: wcur, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, rows: [mk(b.head, true, 0), ...b.rows.map((r, i) => mk(r, false, i))] }));
    push(par('', { size: quick ? 4 : 8, after: b.note ? 0 : quick ? 10 : 40 }));
    if (b.note) push(par([{ t: b.note, c: 'muted' }], { size: SMALL - 1, after: 60 }));
  }

  function tiles(tl) {
    const w = Math.floor(CWD / tl.length);
    push(new Table({ width: { size: CWD, type: WidthType.DXA }, columnWidths: tl.map(() => w), layout: TableLayoutType.FIXED, rows: [new TableRow({ children: tl.map(t => new TableCell({
      width: { size: w, type: WidthType.DXA }, margins: { top: 50, bottom: 50, left: 100, right: 60 },
      shading: { type: ShadingType.CLEAR, fill: 'EFECE0', color: 'auto' }, borders: { top: { style: BorderStyle.SINGLE, size: 8, color: acc }, bottom: hair, left: hair, right: hair },
      children: [par([{ t: t.l.toUpperCase(), b: true, c: 'muted', sz: .7 }], { size: BASE - 2, after: 0 }), par([{ t: t.v, b: false, f: DISP }], { size: quick ? 22 : 30, after: 0 }), ...(quick ? [] : [par([{ t: t.sub || '', c: 'muted' }], { size: 13, after: 0 })])],
    })) })] }));
    push(par('', { size: 6, after: 40 }));
  }

  function box(b) {
    push(new Table({ width: { size: CWD, type: WidthType.DXA }, columnWidths: [CWD], layout: TableLayoutType.FIXED, rows: [new TableRow({ children: [new TableCell({
      width: { size: CWD, type: WidthType.DXA }, margins: { top: 80, bottom: 80, left: 160, right: 120 }, shading: { type: ShadingType.CLEAR, fill: pale, color: 'auto' },
      borders: { top: { style: BorderStyle.SINGLE, size: 6, color: acc }, bottom: { style: BorderStyle.SINGLE, size: 6, color: acc }, right: { style: BorderStyle.SINGLE, size: 6, color: acc }, left: { style: BorderStyle.SINGLE, size: 36, color: acc } },
      children: [par([{ t: b.title, b: true, c: undefined }], { size: 13, after: 40, bold: true }), ...b.rows.map(r => par(r, { size: quick ? 15 : 18, after: 50 }))],
    })] })] }));
    push(par('', { size: 6, after: 60 }));
  }

  function footballTable(b) {
    const items = b.data.items, price = b.data.price; if (!items.length) return;
    const all = items.flatMap(i => [i.low, i.high]).concat(price != null ? [price] : []);
    let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * .06 || 1; lo = Math.max(0, lo - pad); hi += pad;
    const N = 48, labW = Math.floor(AW() * (quick ? .38 : .34)), cellW = Math.floor((AW() - labW) / N);
    const idx = v => Math.max(0, Math.min(N - 1, Math.floor((v - lo) / (hi - lo) * N)));
    const pI = price != null ? idx(price) : -1;
    const rows = items.map(it => {
      const a = idx(it.low), z = idx(it.high), m = it.mid != null ? idx(it.mid) : -1;
      const fill = it.kind === 'dcf' ? NAVY : it.kind === 'market' ? 'B8AE98' : acc;
      const cells = [new TableCell({ width: { size: labW, type: WidthType.DXA }, borders: NOBORD, margins: { top: 0, bottom: 0, left: 40, right: 40 }, verticalAlign: VerticalAlign.CENTER, children: [par([{ t: it.label + '  ', b: true }, { t: `${F.px(it.low)} - ${F.px(it.high)} ${it.kind === 'market' ? '[F]' : '[E]'}`, c: 'muted' }], { size: 13, after: 0 })] })];
      for (let i = 0; i < N; i++) {
        const inB = i >= a && i <= z;
        cells.push(new TableCell({ width: { size: cellW, type: WidthType.DXA }, borders: { top: noB, bottom: noB, right: noB, left: i === pI ? { style: BorderStyle.DASHED, size: 12, color: '9B2226' } : noB }, margins: { top: 0, bottom: 0, left: 0, right: 0 },
          shading: inB ? { type: ShadingType.CLEAR, fill: i === m ? 'FFFFFF' : fill, color: 'auto' } : undefined, children: [new Paragraph({ children: [new TextRun({ text: '', size: 4 })], spacing: { after: 0, line: 200 } })] }));
      }
      return new TableRow({ height: { value: 300, rule: HeightRule.EXACT }, children: cells });
    });
    const axis = new TableRow({ children: [new TableCell({ width: { size: labW, type: WidthType.DXA }, borders: NOBORD, children: [par([{ t: `Dashed red = current price ${F.px(price)} [F]`, c: 'muted' }], { size: 12, after: 0 })] }), new TableCell({ width: { size: cellW * N, type: WidthType.DXA }, columnSpan: N, borders: NOBORD, children: [par([{ t: `$${lo.toFixed(0)}`, c: 'muted' }, { t: ' '.repeat(10) }, { t: `$${((lo + hi) / 2).toFixed(0)}`, c: 'muted' }, { t: ' '.repeat(10) }, { t: `$${hi.toFixed(0)}`, c: 'muted' }], { size: 12, after: 0, align: AlignmentType.CENTER })] })] });
    push(new Table({ width: { size: labW + cellW * N, type: WidthType.DXA }, columnWidths: [labW, ...Array(N).fill(cellW)], layout: TableLayoutType.FIXED, rows: [...rows, axis] }));
    if (b.caption) push(par([{ t: b.caption + (b.data.weighted != null ? ` Probability-weighted DCF: ${F.px(b.data.weighted)} [E].` : ''), c: 'muted' }], { size: SMALL - 1, after: 80 }));
  }
  // stacked bars as shaded cells, one row per fiscal year on one scale; a red cell marks the free cash flow level
  function stackTable(b) {
    const rows = (b.data && b.data.rows) || []; if (!rows.length) return;
    const tot = r => r.parts.reduce((a, v) => a + (v > 0 ? v : 0), 0);
    const maxV = Math.max(...rows.map(r => Math.max(tot(r), r.fcf > 0 ? r.fcf : 0))); if (!(maxV > 0)) return;
    const N = 48, labW = Math.floor(AW() * .12), cellW = Math.floor((AW() - labW) / N), fills = ['0D2A1F', acc, 'B8AE98'];
    const trs = rows.map(r => {
      const fill = Array(N).fill(null); let pos = 0;
      r.parts.forEach((v, k) => { if (v > 0) { const n = Math.max(1, Math.round(v / maxV * N)); for (let i = 0; i < n && pos < N; i++) fill[pos++] = fills[k % 3]; } });
      if (r.fcf > 0) fill[Math.min(N - 1, Math.max(0, Math.round(r.fcf / maxV * N) - 1))] = 'C0392B';
      const cells = [new TableCell({ width: { size: labW, type: WidthType.DXA }, borders: NOBORD, verticalAlign: VerticalAlign.CENTER, children: [par([{ t: r.label, b: true }], { size: SMALL, after: 0 })] })];
      for (let i = 0; i < N; i++) cells.push(new TableCell({ width: { size: cellW, type: WidthType.DXA }, borders: NOBORD, margins: { top: 0, bottom: 0, left: 0, right: 0 }, shading: fill[i] ? { type: ShadingType.CLEAR, fill: fill[i], color: 'auto' } : undefined, children: [new Paragraph({ children: [new TextRun({ text: '', size: 4 })], spacing: { before: 0, after: 0 } })] }));
      return new TableRow({ height: { value: 220, rule: HeightRule.EXACT }, children: cells });
    });
    push(new Table({ width: { size: labW + cellW * N, type: WidthType.DXA }, columnWidths: [labW, ...Array(N).fill(cellW)], layout: TableLayoutType.FIXED, rows: trs }));
    push(par([{ t: (b.caption || '') + ' Bars: ' + b.data.series.map((s0, k) => ['dark', 'accent', 'grey'][k] + ' = ' + s0).join(', ') + '; red cell = free cash flow. ' + (b.data.note || ''), c: 'muted' }], { size: SMALL - 1, after: 80 }));
  }
  // diverging bars as shaded cells: the zero line sits at a fixed cell, positive to its right, negative to its left
  function barsTable(b) {
    const rows = (b.data && b.data.rows) || []; if (!rows.length) return;
    const maxA = Math.max(...rows.map(r => Math.abs(r.v))); if (!(maxA > 0)) return;
    const N = 48, Z = rows.some(r => r.v < 0) ? 18 : 0, labW = Math.floor(AW() * .3), valW = Math.floor(AW() * .1), cellW = Math.floor((AW() - labW - valW) / N);
    const trs = []; let grp = null;
    for (const r of rows) {
      if (r.group !== grp) { grp = r.group; trs.push(new TableRow({ children: [new TableCell({ width: { size: labW + valW + cellW * N, type: WidthType.DXA }, columnSpan: N + 2, borders: NOBORD, children: [par([{ t: grp, i: true, c: 'muted' }], { size: SMALL - 1, after: 0 })] })] })); }
      const n = Math.max(1, Math.round(Math.abs(r.v) / maxA * (r.v >= 0 ? N - Z : Z || 1))), cells = [new TableCell({ width: { size: labW, type: WidthType.DXA }, borders: NOBORD, verticalAlign: VerticalAlign.CENTER, children: [par([{ t: r.label }], { size: SMALL, after: 0 })] })];
      for (let i = 0; i < N; i++) { const on = r.v >= 0 ? i >= Z && i < Z + n : i >= Z - n && i < Z; cells.push(new TableCell({ width: { size: cellW, type: WidthType.DXA }, borders: NOBORD, margins: { top: 0, bottom: 0, left: 0, right: 0 }, shading: on ? { type: ShadingType.CLEAR, fill: r.v >= 0 ? acc : 'C0392B', color: 'auto' } : undefined, children: [new Paragraph({ children: [new TextRun({ text: '', size: 4 })], spacing: { before: 0, after: 0 } })] })); }
      cells.push(new TableCell({ width: { size: valW, type: WidthType.DXA }, borders: NOBORD, verticalAlign: VerticalAlign.CENTER, children: [par([{ t: (r.v >= 0 ? '+' : '') + r.v.toFixed(2) + ' pp [F]', b: true }], { size: SMALL, after: 0 })] }));
      trs.push(new TableRow({ height: { value: 220, rule: HeightRule.EXACT }, children: cells }));
    }
    push(new Table({ width: { size: labW + valW + cellW * N, type: WidthType.DXA }, columnWidths: [labW, ...Array(N).fill(cellW), valW], layout: TableLayoutType.FIXED, rows: trs }));
    if (b.caption) push(par([{ t: b.caption, c: 'muted' }], { size: SMALL - 1, after: 80 }));
  }
  function scenarioTable(b) {
    const d = b.data; const items = d.items.filter(i => i.v != null); if (!items.length) return;
    const vals = items.map(i => i.v).concat(d.price != null ? [d.price] : [], d.weighted != null ? [d.weighted] : []);
    const hi = Math.max(...vals) * 1.1, N = 48, labW = Math.floor(AW() * .3), cellW = Math.floor((AW() - labW) / N);
    const mkRow = (label, v, fill) => {
      const n = Math.max(1, Math.round(v / hi * N));
      const cells = [new TableCell({ width: { size: labW, type: WidthType.DXA }, borders: NOBORD, verticalAlign: VerticalAlign.CENTER, children: [par([{ t: label + '  ', b: true }, { t: F.px(v) + (label === 'Current price' ? ' [F]' : ' [E]'), c: 'muted' }], { size: 14, after: 0 })] })];
      for (let i = 0; i < N; i++) cells.push(new TableCell({ width: { size: cellW, type: WidthType.DXA }, borders: NOBORD, margins: { top: 0, bottom: 0, left: 0, right: 0 }, shading: i < n ? { type: ShadingType.CLEAR, fill, color: 'auto' } : undefined, children: [new Paragraph({ children: [new TextRun({ text: '', size: 4 })], spacing: { after: 0, line: 200 } })] }));
      return new TableRow({ height: { value: 320, rule: HeightRule.EXACT }, children: cells });
    };
    const rows = items.map((it, i) => mkRow(`${it.name}${it.p != null ? ' (' + F.pct(it.p, 0) + ')' : ''}`, it.v, it.name === 'Base' ? NAVY : acc));
    if (d.weighted != null) rows.push(mkRow('Probability-weighted', d.weighted, '2E9E5B'));
    if (d.price != null) rows.push(mkRow('Current price', d.price, 'C0392B'));
    push(new Table({ width: { size: labW + cellW * N, type: WidthType.DXA }, columnWidths: [labW, ...Array(N).fill(cellW)], layout: TableLayoutType.FIXED, rows }));
    if (b.caption) push(par([{ t: b.caption, c: 'muted' }], { size: SMALL - 1, after: 80 }));
  }

  // ---- header / footer ----
  const lg = settings.logo ? imgSize(settings.logo.bytes, settings.logo.type) : null;
  const logoRun = lg ? new ImageRun({ type: settings.logo.type, data: settings.logo.bytes, transformation: (() => { const sc = Math.min(36 / lg.h, 130 / lg.w); return { width: Math.round(lg.w * sc), height: Math.round(lg.h * sc) }; })() }) : null;
  const hdrCell = (children, w, align) => new TableCell({ width: { size: w, type: WidthType.DXA }, borders: { ...NOBORD, bottom: { style: BorderStyle.SINGLE, size: 14, color: acc } }, shading: { type: ShadingType.CLEAR, fill: NAVY, color: 'auto' }, verticalAlign: VerticalAlign.CENTER, margins: { top: 100, bottom: 100, left: 160, right: 160 }, children });
  const header = new Header({ children: [new Table({ width: { size: CWD, type: WidthType.DXA }, columnWidths: [Math.floor(CWD * .6), Math.floor(CWD * .4)], layout: TableLayoutType.FIXED, rows: [new TableRow({ children: [
    hdrCell([new Paragraph({ children: [...(logoRun ? [logoRun, new TextRun({ text: '   ', size: 20 })] : []), new TextRun({ text: clean(settings.firm).toUpperCase(), font: DISP, bold: true, size: quick ? 24 : 28, color: IVORYTXT, characterSpacing: 40 })], spacing: { after: 0 } })], Math.floor(CWD * .6)),
    hdrCell([new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `INVESTMENT MEMO · ${memo.depth.toUpperCase()}`, font: FONT, bold: true, size: 15, color: acc, characterSpacing: 30 })], spacing: { after: 0 } }), new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: `${memo.entity.ticker} · ${memo.as_of}`, font: FONT, size: 16, color: 'DBE3DE' })], spacing: { after: 0 } })], Math.floor(CWD * .4)),
  ] })] })] });
  const disc = clean(settings.disclaimer + (settings.disclaimerExtra ? ' ' + settings.disclaimerExtra : ''));
  const footer = new Footer({ children: [
    new Paragraph({ border: { top: { style: BorderStyle.SINGLE, size: 6, color: acc, space: 4 } }, children: [new TextRun({ text: disc, font: FONT, size: 11, color: COL.muted })], spacing: { after: 20 } }),
    new Paragraph({ children: [new TextRun({ text: clean(require('../build-info').footerLine(memo)), font: FONT, size: 11, color: COL.muted })], spacing: { after: 20 } }),
    new Paragraph({ alignment: AlignmentType.RIGHT, children: [new TextRun({ text: clean(settings.firm) + '   ·   Page ', font: FONT, size: 14, color: COL.muted }), new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 14, bold: true }), new TextRun({ text: ' of ', font: FONT, size: 14, color: COL.muted }), new TextRun({ children: [PageNumber.TOTAL_PAGES], font: FONT, size: 14, bold: true })], spacing: { after: 0 } }),
  ] });

  // ---- title ----
  push(par([{ t: `${memo.entity.name} (${memo.entity.ticker})`, f: DISP, c: 'navy' }], { size: quick ? 34 : 44, after: 80, before: 60 }));

  // ---- blocks ----
  const sections = [];
  let pageBreakPending = false;
  const flush = (columns) => { sections.push({ children: cur.slice(), columns }); cur.length = 0; };
  for (const b of model.blocks) {
    switch (b.k) {
      case 'tiles': tiles(b.tiles); break;
      case 'h1': push(new Paragraph({ children: [new TextRun({ text: clean(b.t), font: DISP, bold: false, size: quick ? 22 : 28, color: NAVY })], spacing: { before: quick ? 70 : 220, after: 50 }, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: acc, space: 2 } }, keepNext: true, pageBreakBefore: pageBreakPending })); pageBreakPending = false; break;
      case 'h2': push(new Paragraph({ children: [new TextRun({ text: clean(b.t).toUpperCase(), font: FONT, bold: true, size: quick ? 13 : 15, color: accD, characterSpacing: 24 })], spacing: { before: 100, after: 40 }, keepNext: true, pageBreakBefore: pageBreakPending })); pageBreakPending = false; break;
      case 'p': push(par(b.r, { size: b.small ? SMALL : BASE, pageBreakBefore: undefined })); break;
      case 'ul': for (const it of b.items) push(new Paragraph({ children: [new TextRun({ text: '\u2022  ', font: FONT, size: b.small ? SMALL : BASE, color: acc }), ...it.map(r => mkRun(r, b.small ? SMALL : BASE))], spacing: { after: 30, line: quick ? 214 : 252 }, indent: { left: 260, hanging: 200 } })); push(par('', { size: quick ? 2 : 6, after: quick ? 0 : 30 })); break;
      case 'prompt': push(par([{ t: '', }, ...b.r], { size: quick ? SMALL : BASE - 1, shade: 'FFF6DD', after: 70 })); break;
      case 'box': box(b); break;
      case 'table': table(b); break;
      case 'chart': if (b.type === 'football') footballTable(b); else if (b.type === 'stack') stackTable(b); else if (b.type === 'bars') barsTable(b); else scenarioTable(b); break;
      case 'pb': pageBreakPending = true; break;
      case 'cols':
        if (b.n === 2) { flush(1); colsOn = true; } else if (colsOn) { flush(2); colsOn = false; }
        break;
      default: break;
    }
  }
  if (cur.length) flush(colsOn ? 2 : 1);

  const mkSection = (s, i) => ({
    properties: { type: i === 0 ? undefined : SectionType.CONTINUOUS, page: { size: { width: PAGEW, height: 15840 }, margin: { top: quick ? 760 : 900, bottom: quick ? 880 : 1000, left: MARG, right: MARG, header: 300, footer: 300 } }, column: s.columns === 2 ? { count: 2, space: 300, equalWidth: true } : undefined },
    headers: i === 0 ? { default: header } : undefined, footers: i === 0 ? { default: footer } : undefined,
    children: s.children.length ? s.children : [new Paragraph({ children: [] })],
  });
  const doc = new Document({
    creator: settings.firm, title: `${memo.entity.name} (${memo.entity.ticker}) investment memo - ${memo.as_of}`, description: 'Generated by Analyst Tools (deterministic, no LLM)',
    styles: { default: { document: { run: { font: FONT, size: BASE } } } },
    sections: sections.map(mkSection),
  });
  return Buffer.from(await Packer.toBuffer(doc));
}
module.exports = { renderDocx };
