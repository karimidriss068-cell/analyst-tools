'use strict';
// Interactive Excel model (exceljs). Inputs sheet drives live formulas: 3-scenario DCF, WACC x terminal-growth sensitivity, reverse-DCF scan with
// interpolation (+ goal-seek row), probability weighting, comps-implied values. Same maths as lib/memo/model.js.
const ExcelJS = require('exceljs');
const F = require('./fmt');
const M = require('./model');
const { fillCall } = require('./assemble');

const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const c = (i) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = COLS[m] + s; i = Math.floor((i - 1) / 26); } return s; }; // 0-based -> letters

async function renderXlsx(memo, settings) {
  const wb = new ExcelJS.Workbook();
  wb.creator = settings.firm; wb.created = new Date();
  wb.calcProperties = { fullCalcOnLoad: true };
  const acc = 'FF' + settings.accent.replace('#', '').toUpperCase();
  const T = memo.target, m = memo.model, val = memo.data.val, fin = memo.data.fin;
  const FONT = { name: 'Calibri', size: 10 };
  const NAVY = 'FF0D2A1F', IVORY = 'FFF7F5EE';
  const accD = 'FF' + [1, 3, 5].map(i => Math.round(parseInt(settings.accent.slice(i, i + 2), 16) * 0.62).toString(16).padStart(2, '0')).join('').toUpperCase();
  const HFILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  const INFILL = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFBF3DC' } };
  const hdr = (row, from, to) => { for (let i = from; i <= to; i++) { const cell = row.getCell(i); cell.fill = HFILL; cell.font = { ...FONT, bold: true, color: { argb: IVORY } }; cell.border = { bottom: { style: 'medium', color: { argb: acc } } }; cell.alignment = { vertical: 'middle', wrapText: true }; } };
  const title = (ws, text, sub) => { ws.getCell('A1').value = text; ws.getCell('A1').font = { name: 'Georgia', size: 16, color: { argb: NAVY } }; if (sub) { ws.getCell('A2').value = sub; ws.getCell('A2').font = { ...FONT, italic: true, color: { argb: 'FF5A675F' } }; } };
  const input = (cell, v, fmt) => { cell.value = v; cell.font = { ...FONT, color: { argb: 'FF0000FF' } }; cell.fill = INFILL; if (fmt) cell.numFmt = fmt; cell.border = { top: { style: 'thin', color: { argb: 'FFB8C2BA' } }, bottom: { style: 'thin', color: { argb: 'FFB8C2BA' } }, left: { style: 'thin', color: { argb: 'FFB8C2BA' } }, right: { style: 'thin', color: { argb: 'FFB8C2BA' } } }; };
  const calc = (cell, f, fmt, result) => { cell.value = result !== undefined && result !== null && isFinite(result) ? { formula: f, result } : { formula: f }; cell.font = { ...FONT }; if (fmt) cell.numFmt = fmt; };
  const lbl = (cell, t, o = {}) => { cell.value = t; cell.font = { ...FONT, ...o }; };
  const USD = '#,##0;(#,##0)', PCT = '0.0%', PCT2 = '0.00%', X1 = '0.0"x"', X2 = '0.00"x"', PX = '$#,##0.00', N1 = '#,##0.0';
  const A = m.assumptions.scenarios;

  // ================= Cover =================
  const cv = wb.addWorksheet('Cover', { views: [{ showGridLines: false }] });
  cv.columns = [{ width: 3 }, { width: 28 }, { width: 90 }];
  cv.mergeCells('B2:C2'); cv.getCell('B2').value = settings.firm; cv.getCell('B2').font = { name: 'Georgia', size: 22, color: { argb: NAVY } }; cv.getCell('B2').border = { bottom: { style: 'thin', color: { argb: acc } } }; cv.getCell('C2').border = { bottom: { style: 'thin', color: { argb: acc } } };
  cv.getCell('B3').value = `${memo.entity.name} (${memo.entity.ticker}) - interactive valuation model`; cv.getCell('B3').font = { name: 'Georgia', size: 13, italic: true, color: { argb: accD } };
  const cvRows = [
    ['Date', memo.as_of], ['Depth', memo.depth], ['Units', 'USD millions except per-share data; fiscal years as reported'],
    ['How to use', 'Change the BLUE cells on the Inputs sheet (WACC, growth, margins, terminal growth, probabilities, balance-sheet bridge). Every other sheet recalculates with live formulas.'],
    ['Sheets', 'Inputs - assumptions | DCF - bear/base/bull 10-year DCF | Sensitivity - WACC x terminal growth | ReverseDCF - what growth the price implies (+ goal-seek row) | Scenarios - probability weighting + call | Comps - peer multiples + implied values | Financials | Verification | Sources'],
    ['Colour legend', 'Blue text on cream = input you can change. Black = formula. Scenario assumptions are yours: none is filled in by default, and the sheets that need them stay empty until you set them in the memo page.'],
    ['Data', 'SEC EDGAR XBRL (as reported), free price feed (secondary, delayed), peers from the memo run. Every figure on the Verification sheet carries source, as-of and status.'],
    ['Disclaimer', settings.disclaimer + (settings.disclaimerExtra ? ' ' + settings.disclaimerExtra : '')],
  ];
  cvRows.forEach((r, i) => { const row = cv.getRow(5 + i); row.getCell(2).value = r[0]; row.getCell(2).font = { ...FONT, bold: true }; row.getCell(3).value = r[1]; row.getCell(3).font = FONT; row.getCell(3).alignment = { wrapText: true, vertical: 'top' }; row.alignment = { vertical: 'top' }; });
  cv.getRow(9).height = 45; cv.getRow(10).height = 32; cv.getRow(11).height = 32; cv.getRow(12).height = 60;
  if (settings.logo) { try { const id = wb.addImage({ buffer: settings.logo.bytes, extension: settings.logo.type === 'png' ? 'png' : 'jpeg' }); cv.addImage(id, { tl: { col: 2.2, row: 0.1 }, ext: { width: 120, height: 40 } }); } catch (e) { /* logo optional */ } }

  // ================= Memo (the 13 sections as rows, one Tag per number) =================
  const memoSheet = (() => {
   const D = require('./docmodel'), sector = require('./sector');
   const model = sector.injectDoc(D.build(memo, settings, { prior: null }), memo);
   const mi = model.blocks.findIndex(b => b.k === 'mark' && b.id === 'summary_end');
   const mk = (name, blocks, withStatus) => {
    const sh = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
    sh.columns = [{ width: 34 }, { width: 12 }, { width: 120 }, { width: 8 }, { width: 46 }];
    title(sh, 'Memo as rows: every number carries a tag', 'Tag: F = fact (filing cited), E = estimate (method shown), O = opinion. NOT FOUND rows carry a reason code. Same content as the Word / PDF memo.');
    const head = sh.getRow(4); ['Section', 'Kind', 'Content', 'Tag', 'Source / note'].forEach((h, i) => (head.getCell(1 + i).value = h)); hdr(head, 1, 5);
    const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
    const linkTitle = r => (r == null || typeof r === 'string' ? null : Array.isArray(r) ? r.map(linkTitle).find(Boolean) || null : r.l && r.title ? r.title : null);
    const link = r => (r == null || typeof r === 'string' ? null : Array.isArray(r) ? r.map(link).find(Boolean) || null : r.l || null);
    let sec = '', row = 5;
    const put = (kind, content, tag, note, url) => {
      sh.getCell(`A${row}`).value = sec; sh.getCell(`B${row}`).value = kind; sh.getCell(`C${row}`).value = content;
      sh.getCell(`D${row}`).value = tag || ''; sh.getCell(`E${row}`).value = url ? { text: note || 'link', hyperlink: url } : note || '';
      sh.getCell(`C${row}`).alignment = { wrapText: true, vertical: 'top' };
      for (const k of ['A', 'B', 'C', 'D', 'E']) sh.getCell(`${k}${row}`).font = { ...FONT, size: 9 };
      if (/^NOT FOUND/.test(content)) sh.getCell(`C${row}`).font = { ...FONT, size: 9, color: { argb: 'FF9B2226' } };
      row++;
    };
    const tagOf = r => { const m2 = /\[(F|E|O)\]/.exec(txt(r)); return m2 ? m2[1] : ''; };
    const strip = r => txt(r).replace(/\s*\[(F|E|O)\]\s*/, ' ').trim();
    for (const b of blocks) {
      if (b.k === 'h1') { sec = b.t; put('Section', b.t, '', '', null); sh.getCell(`C${row - 1}`).font = { ...FONT, bold: true }; }
      else if (b.k === 'h2') put('Heading', b.t, '', '', null);
      else if (b.k === 'p' || b.k === 'prompt') put(b.secsrc ? 'Sources' : b.nf ? 'Not found' : b.k === 'prompt' ? 'Analyst prompt' : 'Text', strip(b.r), tagOf(b.r), b.secsrc ? 'section sources' : linkTitle(b.r) || '', link(b.r));
      else if (b.k === 'ul') b.items.forEach(it => put('Item', strip(it), tagOf(it), linkTitle(it) || '', link(it)));
      else if (b.k === 'box') b.rows.forEach(r => put('Box', strip(r), tagOf(r), b.title || '', link(r)));
      else if (b.k === 'tiles') b.tiles.forEach(x => put('Tile', `${x.l}: ${x.v} (${String(x.sub || '').replace(/\s*\[(F|E|O)\]\s*$/, '')})`, x.tag || '', x.src ? x.src.title : '', x.src ? x.src.url : null));
      else if (b.k === 'chart') {
        put('Chart', strip(b.caption || ''), tagOf(b.caption || ''), '', null);
        const cd = b.data && b.data.rows;
        if (b.type === 'bars' && cd) for (const r of cd) put('Chart data', `${r.label} (${r.group}): ${r.v >= 0 ? '+' : ''}${r.v.toFixed(2)} pp`, 'F', 'contribution to total revenue growth', null);
        else if (b.type === 'stack' && cd) for (const r of cd) put('Chart data', `${r.label}: ${b.data.series.map((n, k) => n + ' ' + Math.round(r.parts[k]).toLocaleString('en-US')).join('; ')}; free cash flow ${Math.round(r.fcf).toLocaleString('en-US')} (USD m)`, 'F', 'uses of free cash flow', null);
      }
      else if (b.k === 'table') {
        const hasTag = (b.head || []).some(h => /^tag$/i.test(txt(h)));
        put('Table header', (b.head || []).map(txt).filter((h, i, a) => !(hasTag && i === a.length - 1)).join(' | '), '', '', null);
        for (const r of b.rows) { const cells = hasTag ? r.slice(0, -1) : r; put('Row', cells.map(txt).join(' | '), hasTag ? txt(r[r.length - 1]).replace(/[\[\]]/g, '') : '', r.map(linkTitle).find(Boolean) || '', r.map(link).find(Boolean) || null); }
      }
    }
    // section status table below the rows (what is content, what is NOT FOUND)
    if (withStatus) { row += 1; sh.getCell(`A${row}`).value = 'Section status'; sh.getCell(`A${row}`).font = { ...FONT, bold: true }; row++;
    for (const x of model.sections || []) { sh.getCell(`A${row}`).value = `${x.num}. ${x.label}`; sh.getCell(`B${row}`).value = x.status; sh.getCell(`C${row}`).value = `${x.blocks} content block(s), ${x.not_found_notes} not-found note(s)`; for (const k of ['A', 'B', 'C']) sh.getCell(`${k}${row}`).font = { ...FONT, size: 9 }; row++; }
    }
    return sh;
   };
   if (mi >= 0) mk('Summary', model.blocks.slice(0, mi), false);
   return mk('Memo', model.blocks.filter(b2 => b2.k !== 'mark'), true);
  })();

  // ================= Inputs =================
  let ws = null; const blockRows = {}; const modelSheets = [];
  if (!m.available) {
    const nm = wb.addWorksheet('Model', { views: [{ showGridLines: false }] });
    nm.columns = [{ width: 110 }]; title(nm, 'DCF model not available for this company', 'Reason (no figures are invented):');
    nm.getCell('A4').value = m.reason || 'Insufficient data.'; nm.getCell('A4').alignment = { wrapText: true, vertical: 'top' }; nm.getCell('A4').font = FONT; nm.getRow(4).height = 60;
    nm.getCell('A6').value = 'Peer multiples, financial summary, verification log and sources are still provided on the other sheets.'; nm.getCell('A6').font = FONT;
    // what the price implies needs no assumption of yours: implied years 1-5 growth over a range of WACC and terminal growth (values, no cell is a base case)
    const rg = memo.reverse_grid;
    if (rg && rg.grid) {
      nm.columns = [{ width: 110 }, ...rg.tgs.map(() => ({ width: 12 }))];
      lbl(nm.getCell('A8'), 'Reverse DCF: annual growth for years 1-5 that makes DCF value per share equal today\'s price', { bold: true });
      lbl(nm.getCell('A9'), 'WACC \\ terminal growth');
      rg.tgs.forEach((g, j) => { const cc = nm.getCell(9, 2 + j); cc.value = g; cc.numFmt = PCT; cc.font = { ...FONT, bold: true }; });
      rg.waccs.forEach((w, i) => { const lc = nm.getCell(10 + i, 1); lc.value = w; lc.numFmt = PCT; lc.font = { ...FONT, bold: true }; lc.alignment = { horizontal: 'left' }; rg.grid[i].forEach((v, j) => { const cc = nm.getCell(10 + i, 2 + j); cc.value = v == null ? 'n/a' : v; cc.numFmt = PCT; cc.font = FONT; }); });
      lbl(nm.getCell(`A${10 + rg.waccs.length + 1}`), rg.margin_note + ' A range to look across, not assumptions; no cell is a base case. Price: single secondary source.');
    }
    modelSheets.push(nm);
  } else {
  ws = wb.addWorksheet('Inputs', { views: [{ state: 'frozen', ySplit: 2, showGridLines: false }] });
  ws.columns = [{ width: 46 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 70 }];
  title(ws, 'Inputs', 'Blue cells are inputs. USD millions unless stated. Scenario assumptions are your own inputs (nothing is defaulted); market data and the operating base come from the filings.');
  const sect = (r, t) => { const row = ws.getRow(r); row.getCell(1).value = t; hdr(row, 1, 5); };
  const note = (r, t) => { ws.getCell(`E${r}`).value = t; ws.getCell(`E${r}`).font = { ...FONT, italic: true, color: { argb: 'FF5A675F' } }; ws.getCell(`E${r}`).alignment = { wrapText: true }; };
  sect(3, 'Market data and EV bridge');
  const rowsIn = [
    [4, 'Share price ($)', T.price, PX, 'Secondary feed (Yahoo public chart), delayed. ' + (memo.data.val && memo.data.val.price ? 'As of ' + memo.data.val.price.as_of : '')],
    [5, 'Shares outstanding (millions)', T.shares_m, N1, 'Cover page XBRL (dei:EntityCommonStockSharesOutstanding)'],
    [6, 'Total debt', T.debt, USD, 'XBRL; leases excluded'], [7, 'Preferred stock', T.pref, USD, 'XBRL'], [8, 'Minority interest', T.mi, USD, 'XBRL'], [9, 'Cash and short-term investments', T.cash, USD, 'XBRL, latest balance sheet'],
  ];
  for (const [r, l, v, f, n] of rowsIn) { lbl(ws.getCell(`A${r}`), l); input(ws.getCell(`B${r}`), v == null ? null : v, f); note(r, v == null ? 'NOT FOUND - enter your own value' : n); }
  lbl(ws.getCell('A10'), 'Market capitalisation'); calc(ws.getCell('B10'), 'B4*B5', USD, T.mcap);
  lbl(ws.getCell('A11'), 'Enterprise value'); calc(ws.getCell('B11'), 'B10+B6+B7+B8-B9', USD, T.ev);
  sect(13, 'Operating base (last twelve months)');
  const rowsOp = [[14, 'Revenue (LTM)', T.revenue, USD, 'XBRL: FY + YTD - prior YTD'], [15, 'Free cash flow (LTM) = operating cash flow - capex', T.fcf, USD, 'XBRL; stock-based compensation NOT deducted'], [17, 'EBITDA (LTM)', T.ebitda, USD, 'Operating income + D&A; blank if OperatingIncomeLoss not tagged'], [18, 'Net income (LTM)', T.ni, USD, 'XBRL'], [19, 'Diluted EPS (LTM, $)', T.eps, PX, 'XBRL']];
  for (const [r, l, v, f, n] of rowsOp) { lbl(ws.getCell(`A${r}`), l); input(ws.getCell(`B${r}`), v == null ? null : v, f); note(r, v == null ? 'NOT FOUND - enter your own value' : n); }
  lbl(ws.getCell('A16'), 'FCF margin (LTM)'); calc(ws.getCell('B16'), 'IF(B14>0,B15/B14,0)', PCT, T.fcf != null && T.revenue ? T.fcf / T.revenue : null);
  sect(21, 'Scenario assumptions (yours; blank = not set)');
  ['Bear', 'Base', 'Bull'].forEach((n, i) => { const cell = ws.getRow(22).getCell(2 + i); cell.value = n; cell.font = { ...FONT, bold: true }; cell.alignment = { horizontal: 'center' }; });
  const sc = ['bear', 'base', 'bull'];
  const arows = [[23, 'Revenue (and FCF) growth, years 1-5', 'growth', PCT, 'Years 6-10 fade linearly to terminal growth. Your input.'], [24, 'Terminal growth', 'tg', PCT, 'Your input.'], [25, 'WACC', 'wacc', PCT, 'Your input. Risk-free rate and beta are shown in the memo for reference; the equity risk premium is not set.'], [26, 'Year-10 FCF margin change vs today (pp)', 'marginDelta', PCT, 'Your input; blank = the margin stays at the filed LTM FCF margin. Margin moves linearly from the LTM margin to LTM margin + this.'], [27, 'Probability', 'prob', PCT, 'Your input - must sum to 100% when all three are set']];
  for (const [r, l, k, f, n] of arows) { lbl(ws.getCell(`A${r}`), l); sc.forEach((s, i) => input(ws.getCell(`${c(1 + i)}${r}`), A[s][k], f)); note(r, n); }
  lbl(ws.getCell('A28'), 'Probability check'); calc(ws.getCell('B28'), 'IF(COUNT(B27:D27)<3,"not set - needs all three",IF(ABS(SUM(B27:D27)-1)<0.0005,"OK - sums to 100%","ERROR - probabilities must sum to 100%"))');
  lbl(ws.getCell('A29'), 'Year-10 FCF margin'); sc.forEach((s, i) => calc(ws.getCell(`${c(1 + i)}29`), `$B$16+${c(1 + i)}26`, PCT));
  sect(31, 'Peer multiples (formulas linked to the Comps sheet; overwrite to use your own)');
  ['Low', 'Median', 'High'].forEach((n, i) => { const cell = ws.getRow(32).getCell(2 + i); cell.value = n; cell.font = { ...FONT, bold: true }; cell.alignment = { horizontal: 'center' }; });
  [[33, 'EV / EBITDA'], [34, 'P / E'], [35, 'EV / Revenue']].forEach(([r, l]) => lbl(ws.getCell(`A${r}`), l));
  sect(37, 'Valuation call');
  lbl(ws.getCell('A38'), 'Call threshold (+/- vs price)'); input(ws.getCell('B38'), m.assumptions.callThreshold, PCT); note(38, 'Your input (blank = not set, so no label): weighted value more than this above/below price = under/overvalued; otherwise fairly valued.');
  lbl(ws.getCell('A39'), 'Rating labels (under / fair / over)'); input(ws.getCell('B39'), settings.ratings.under); input(ws.getCell('C39'), settings.ratings.fair); input(ws.getCell('D39'), settings.ratings.over); note(39, 'Set in the web app Settings. Framework output only - not a recommendation.');

  // ================= DCF =================
  const dcf = wb.addWorksheet('DCF', { views: [{ showGridLines: false }] });
  dcf.columns = [{ width: 30 }, ...Array(10).fill({ width: 12 }), { width: 14 }];
  title(dcf, 'Discounted cash flow - three scenarios', 'Revenue(t)=Revenue(t-1)x(1+g(t)); FCF=Revenue x margin; TV=FCF10x(1+tg)/(WACC-tg); EV=sum PV(FCF)+PV(TV); equity=EV-debt-pref-minority+cash');
  sc.forEach((s, k) => {
    const r0 = 4 + k * 17, col = c(1 + k); // Inputs column letter for scenario
    if (!m.scenarios[s].set) { const t0 = dcf.getRow(r0); t0.getCell(1).value = `${A[s].name || s} case - not set`; hdr(t0, 1, 12); lbl(dcf.getCell(`A${r0 + 1}`), 'Growth, WACC and terminal growth for this scenario are not set, so it has no DCF. Nothing is filled in for you.'); blockRows[s] = r0; blockRows[s + 'Val'] = null; return; }
    const IN = a => `Inputs!$${col}$${a}`;
    blockRows[s] = r0;
    const t = dcf.getRow(r0); t.getCell(1).value = `${A[s].name || s[0].toUpperCase() + s.slice(1)} case`; hdr(t, 1, 12);
    lbl(dcf.getCell(`A${r0 + 1}`), 'Year', { bold: true });
    for (let y = 1; y <= 10; y++) { const cc = dcf.getCell(`${c(y)}${r0 + 1}`); cc.value = y; cc.font = { ...FONT, bold: true }; cc.alignment = { horizontal: 'right' }; }
    dcf.getCell(`L${r0 + 1}`).value = 'Terminal'; dcf.getCell(`L${r0 + 1}`).font = { ...FONT, bold: true };
    const labels = ['Growth', 'Revenue', 'FCF margin', 'FCF', 'Discount factor', 'PV of FCF'];
    labels.forEach((l, i) => lbl(dcf.getCell(`A${r0 + 2 + i}`), l));
    const res = m.available ? m.scenarios[s].result : null;
    for (let y = 1; y <= 10; y++) {
      const cl = c(y), prev = c(y - 1), yr = `${cl}$${r0 + 1}`;
      const rr = res && res.rows[y - 1];
      calc(dcf.getCell(`${cl}${r0 + 2}`), `IF(${yr}<=5,${IN(23)},${IN(23)}+(${IN(24)}-${IN(23)})*(${yr}-5)/5)`, PCT, rr && rr.growth);
      calc(dcf.getCell(`${cl}${r0 + 3}`), y === 1 ? `Inputs!$B$14*(1+${cl}${r0 + 2})` : `${prev}${r0 + 3}*(1+${cl}${r0 + 2})`, USD, rr && rr.revenue / 1e6);
      calc(dcf.getCell(`${cl}${r0 + 4}`), `Inputs!$B$16+(${IN(29)}-Inputs!$B$16)*${yr}/10`, PCT, rr && rr.margin);
      calc(dcf.getCell(`${cl}${r0 + 5}`), `${cl}${r0 + 3}*${cl}${r0 + 4}`, USD, rr && rr.fcf / 1e6);
      calc(dcf.getCell(`${cl}${r0 + 6}`), `1/(1+${IN(25)})^${yr}`, '0.0000', rr && rr.df);
      calc(dcf.getCell(`${cl}${r0 + 7}`), `${cl}${r0 + 5}*${cl}${r0 + 6}`, USD, rr && rr.pv / 1e6);
    }
    const out = [['Sum of PV of FCF', `SUM(B${r0 + 7}:K${r0 + 7})`, USD, res && res.pvFcf / 1e6], ['Terminal value (year 10)', `K${r0 + 5}*(1+${IN(24)})/(${IN(25)}-${IN(24)})`, USD, res && res.tv / 1e6], ['PV of terminal value', `B${r0 + 10}*K${r0 + 6}`, USD, res && res.pvTv / 1e6], ['Enterprise value', `B${r0 + 9}+B${r0 + 11}`, USD, res && res.ev / 1e6], ['Equity value', `B${r0 + 12}-Inputs!$B$6-Inputs!$B$7-Inputs!$B$8+Inputs!$B$9`, USD, res && res.equity / 1e6], ['Value per share ($)', `B${r0 + 13}/Inputs!$B$5`, PX, res && res.perShare], ['vs current price', `B${r0 + 14}/Inputs!$B$4-1`, PCT, m.available && m.scenarios[s].vsPrice]];
    out.forEach(([l, f, fmt, rv], i) => { lbl(dcf.getCell(`A${r0 + 9 + i}`), l, i === 5 ? { bold: true } : {}); calc(dcf.getCell(`B${r0 + 9 + i}`), f, fmt, rv); if (i === 5) dcf.getCell(`B${r0 + 9 + i}`).font = { ...FONT, bold: true }; });
    blockRows[s + 'Val'] = `DCF!$B$${r0 + 14}`;
  });

  // ================= Sensitivity =================
  const se = wb.addWorksheet('Sensitivity', { views: [{ showGridLines: false }] });
  se.columns = [{ width: 24 }, ...Array(11).fill({ width: 13 })];
  title(se, 'Sensitivity - value per share ($) at your base-case growth', 'Rows: WACC; columns: terminal growth; fixed ranges, no cell is a base case. Each cell recomputes the full 10-year DCF (helper FCF paths below).');
  const wOff = m.sens.waccs, gOff = m.sens.tgs; // fixed ranges, not centred on any case
  lbl(se.getCell('A4'), 'WACC \\ terminal growth', { bold: true });
  gOff.forEach((o, j) => { const hc = se.getCell(`${c(1 + j)}4`); hc.value = o; hc.numFmt = PCT; hc.font = { ...FONT, bold: true }; });
  wOff.forEach((o, i) => { const hc = se.getCell(`A${5 + i}`); hc.value = o; hc.numFmt = PCT; hc.font = { ...FONT, bold: true }; });
  // helper paths
  lbl(se.getCell('A13'), 'Helper: base-case revenue and FCF paths for each terminal growth', { bold: true });
  for (let y = 1; y <= 10; y++) { se.getCell(`${c(y)}14`).value = y; se.getCell(`${c(y)}14`).font = { ...FONT, bold: true }; }
  lbl(se.getCell('A14'), 'Year', { bold: true });
  gOff.forEach((o, j) => {
    const rRev = 15 + j * 2, rF = 16 + j * 2, tg = `${c(1 + j)}$4`;
    lbl(se.getCell(`A${rRev}`), `Revenue, tg col ${j + 1}`); lbl(se.getCell(`A${rF}`), `FCF, tg col ${j + 1}`);
    for (let y = 1; y <= 10; y++) {
      const cl = c(y), prev = c(y - 1), yr = `${cl}$14`;
      const g = `IF(${yr}<=5,Inputs!$C$23,Inputs!$C$23+(${tg}-Inputs!$C$23)*(${yr}-5)/5)`;
      calc(se.getCell(`${cl}${rRev}`), y === 1 ? `Inputs!$B$14*(1+${g})` : `${prev}${rRev}*(1+${g})`, USD);
      calc(se.getCell(`${cl}${rF}`), `${cl}${rRev}*(Inputs!$B$16+(Inputs!$C$29-Inputs!$B$16)*${yr}/10)`, USD);
    }
  });
  wOff.forEach((o, i) => gOff.forEach((g, j) => {
    const rF = 16 + j * 2, w = `$A${5 + i}`, tg = `${c(1 + j)}$4`;
    const f = `(SUMPRODUCT($B${rF}:$K${rF}/(1+${w})^$B$14:$K$14)+$K${rF}*(1+${tg})/(${w}-${tg})/(1+${w})^10-Inputs!$B$6-Inputs!$B$7-Inputs!$B$8+Inputs!$B$9)/Inputs!$B$5`;
    const cell = se.getCell(`${c(1 + j)}${5 + i}`);
    calc(cell, f, PX, m.available ? m.sens.grid[i][j] : null);
  }));

  // ================= ReverseDCF =================
  const rv = wb.addWorksheet('ReverseDCF', { views: [{ showGridLines: false }] });
  rv.columns = [{ width: 36 }, ...Array(22).fill({ width: 11 })];
  title(rv, 'Reverse DCF - what growth does the share price imply?', 'Scans growth (years 1-5, fading to terminal growth) at the BASE WACC / terminal growth / margin path, then interpolates the growth at which DCF value = price. Approximation (2.5pp grid + linear interpolation).');
  lbl(rv.getCell('A4'), 'Share price'); calc(rv.getCell('B4'), 'Inputs!B4', PX);
  lbl(rv.getCell('A5'), 'Base WACC / terminal g / yr-10 margin'); calc(rv.getCell('B5'), 'Inputs!C25', PCT); calc(rv.getCell('C5'), 'Inputs!C24', PCT); calc(rv.getCell('D5'), 'Inputs!C29', PCT);
  const g0 = -0.10, step = 0.025, nScan = 21, r1 = 12;
  lbl(rv.getCell('A10'), 'Scan table', { bold: true });
  const head = rv.getRow(11); head.getCell(1).value = 'Growth y1-5'; for (let y = 1; y <= 10; y++) head.getCell(1 + y).value = 'Rev y' + y; for (let y = 1; y <= 10; y++) head.getCell(11 + y).value = 'FCF y' + y; head.getCell(22).value = 'Value/share'; hdr(head, 1, 22);
  const pathRow = (r, gRef) => {
    for (let y = 1; y <= 10; y++) {
      const g = `IF(${y}<=5,${gRef},${gRef}+($C$5-${gRef})*(${y}-5)/5)`;
      calc(rv.getCell(r, 1 + y), y === 1 ? `Inputs!$B$14*(1+${g})` : `${c(y - 1)}${r}*(1+${g})`, USD);
      calc(rv.getCell(r, 11 + y), `${c(y)}${r}*(Inputs!$B$16+($D$5-Inputs!$B$16)*${y}/10)`, USD);
    }
    const f = `(SUMPRODUCT(L${r}:U${r}/(1+$B$5)^{1,2,3,4,5,6,7,8,9,10})+U${r}*(1+$C$5)/($B$5-$C$5)/(1+$B$5)^10-Inputs!$B$6-Inputs!$B$7-Inputs!$B$8+Inputs!$B$9)/Inputs!$B$5`;
    calc(rv.getCell(r, 22), f, PX);
  };
  for (let k = 0; k < nScan; k++) { const r = r1 + k; const gc = rv.getCell(r, 1); gc.value = Math.round((g0 + k * step) * 1000) / 1000; gc.numFmt = PCT; gc.font = FONT; pathRow(r, `$A${r}`); }
  const rEnd = r1 + nScan - 1;
  lbl(rv.getCell('A7'), 'Implied growth y1-5 (interpolated)', { bold: true });
  calc(rv.getCell('B7'), `IFERROR(INDEX(A${r1}:A${rEnd},MATCH(B4,V${r1}:V${rEnd},1))+(B4-INDEX(V${r1}:V${rEnd},MATCH(B4,V${r1}:V${rEnd},1)))/(INDEX(V${r1}:V${rEnd},MATCH(B4,V${r1}:V${rEnd},1)+1)-INDEX(V${r1}:V${rEnd},MATCH(B4,V${r1}:V${rEnd},1)))*${step},"price outside -10%..+40% scan")`, PCT2, m.available && m.reverse ? m.reverse.impliedGrowth : null);
  rv.getCell('B7').font = { ...FONT, bold: true };
  const rUser = rEnd + 3;
  lbl(rv.getCell(`A${rUser - 1}`), 'Check at the implied growth (value should be close to price) and a manual goal-seek row', { bold: true });
  lbl(rv.getCell(`A${rUser}`), 'DCF at implied growth (growth in col W)'); calc(rv.getCell(`W${rUser}`), 'IFERROR(B7,0)', PCT2); pathRow(rUser, `$W${rUser}`);
  lbl(rv.getCell(`A${rUser + 1}`), 'Your growth (input, col W)'); input(rv.getCell(`W${rUser + 1}`), m.available && m.reverse && m.reverse.impliedGrowth != null ? Math.round(m.reverse.impliedGrowth * 1000) / 1000 : 0.05, PCT2); pathRow(rUser + 1, `$W${rUser + 1}`);
  lbl(rv.getCell(`A${rUser + 3}`), 'Goal Seek (exact solve): Data > What-If Analysis > Goal Seek. Set cell V' + (rUser + 1) + ' to the share price (Inputs!B4) by changing cell W' + (rUser + 1) + '. LibreOffice: Tools > Goal Seek.');
  lbl(rv.getCell('A8'), 'Value at implied growth'); calc(rv.getCell('B8'), `V${rUser}`, PX);
  lbl(rv.getCell('C8'), 'difference to price'); calc(rv.getCell('D8'), 'B8-B4', PX);

  // ================= Scenarios =================
  const sw = wb.addWorksheet('Scenarios', { views: [{ showGridLines: false }] });
  sw.columns = [{ width: 28 }, { width: 14 }, { width: 16 }, { width: 14 }, { width: 14 }, { width: 50 }];
  title(sw, 'Scenario weighting and valuation call', 'Probability-weighted DCF value per share vs price. Output of the assumptions you entered - not a recommendation. A scenario or probability you have not set stays "not set".');
  const sh = sw.getRow(4); ['Scenario', 'Probability', 'Value per share', 'vs price', 'Contribution'].forEach((h, i) => { sh.getCell(1 + i).value = h; }); hdr(sh, 1, 5);
  sc.forEach((s, k) => { const r = 5 + k; sw.getCell(`A${r}`).value = ['Bear', 'Base', 'Bull'][k]; sw.getCell(`A${r}`).font = FONT; calc(sw.getCell(`B${r}`), `Inputs!${c(1 + k)}27`, PCT); if (blockRows[s + 'Val']) { calc(sw.getCell(`C${r}`), blockRows[s + 'Val'], PX, m.available && m.scenarios[s].perShare); calc(sw.getCell(`D${r}`), `C${r}/Inputs!$B$4-1`, PCT); calc(sw.getCell(`E${r}`), `IF(ISNUMBER(B${r}),B${r}*C${r},"")`, PX); } else { sw.getCell(`C${r}`).value = 'not set'; sw.getCell(`C${r}`).font = FONT; } });
  lbl(sw.getCell('A8'), 'Probability-weighted value', { bold: true }); calc(sw.getCell('B8'), 'SUM(B5:B7)', PCT); if (m.weighted != null) { calc(sw.getCell('C8'), 'SUM(E5:E7)', PX, m.weighted); calc(sw.getCell('D8'), 'C8/Inputs!$B$4-1', PCT); } else sw.getCell('C8').value = 'not set (needs all three scenarios and probabilities)'; sw.getCell('C8').font = { ...FONT, bold: true };
  lbl(sw.getCell('A9'), 'Current price'); calc(sw.getCell('C9'), 'Inputs!B4', PX);
  lbl(sw.getCell('A10'), 'Valuation call (framework)', { bold: true }); const callF = 'IF(D8>Inputs!B38,Inputs!B39,IF(D8<-Inputs!B38,Inputs!D39,Inputs!C39))', bA = m.assumptions.scenarios.base;
  // a label only when the weighted value exists and you set the threshold
  if (m.weighted != null && m.assumptions.callThreshold != null) calc(sw.getCell('C10'), callF); else sw.getCell('C10').value = 'No label - ' + (m.weighted == null ? 'the weighted value needs all three scenarios and probabilities' : 'the threshold is not set');
  sw.getCell('C10').font = { ...FONT, bold: true };
  lbl(sw.getCell('A11'), 'Probability check'); calc(sw.getCell('C11'), 'Inputs!B28');

  modelSheets.push(ws, dcf, se, rv, sw);
  } // end if m.available

  // ================= Comps =================
  const cp = wb.addWorksheet('Comps', { views: [{ state: 'frozen', ySplit: 4, showGridLines: false }] });
  cp.columns = [{ width: 10 }, { width: 34 }, { width: 14 }, { width: 14 }, { width: 12 }, { width: 10 }, { width: 10 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 50 }];
  title(cp, 'Peer comps', 'Peer rows are static values from the memo run (EDGAR XBRL + secondary price feed). Edit or add peers; statistics recalculate and feed Inputs.');
  const ph = cp.getRow(4); ['Ticker', 'Company', 'Mkt cap $m', 'EV $m', 'EV/EBITDA', 'P/E', 'EV/Rev', 'Rev gr. %', 'EBITDA mgn %', 'Net mgn %', 'Latest filing'].forEach((h, i) => { ph.getCell(1 + i).value = h; }); hdr(ph, 1, 11);
  const peers = val && val.peers ? val.peers : [];
  // target row
  const putRow = (r, p, bold) => {
    cp.getCell(`A${r}`).value = p.ticker; cp.getCell(`B${r}`).value = p.name; cp.getCell(`C${r}`).value = p.mcap; cp.getCell(`D${r}`).value = p.ev; // text cells are ignored by MIN / MEDIAN / MAX: a multiple above the editable NM limit shows NM, and an excluded peer shows excl., so neither enters the statistics
    const out = p.included === false, cellV = (k, v) => (out ? 'excl.' : p.nm && p.nm[k] ? 'NM' : v);
    cp.getCell(`E${r}`).value = cellV('ev_to_ebitda', p.ev_ebitda); cp.getCell(`F${r}`).value = cellV('pe_ratio', p.pe); cp.getCell(`G${r}`).value = cellV('ev_to_revenue', p.ev_rev); cp.getCell(`H${r}`).value = out ? 'excl.' : p.rev_growth; cp.getCell(`I${r}`).value = out ? 'excl.' : p.ebitda_margin; cp.getCell(`J${r}`).value = out ? 'excl.' : p.net_margin;
    ['C', 'D'].forEach(k => (cp.getCell(`${k}${r}`).numFmt = USD)); ['E', 'F'].forEach(k => (cp.getCell(`${k}${r}`).numFmt = X1)); cp.getCell(`G${r}`).numFmt = X2; ['H', 'I', 'J'].forEach(k => (cp.getCell(`${k}${r}`).numFmt = '0.0'));
    for (let i = 1; i <= 10; i++) cp.getCell(r, i).font = { ...FONT, bold: !!bold };
    const s = p.sources && p.sources[0]; if (s && s.url) { cp.getCell(`K${r}`).value = { text: `${s.form} filed ${s.filed} (${s.accn})`, hyperlink: s.url }; cp.getCell(`K${r}`).font = { ...FONT, color: { argb: 'FF1B4A35' }, underline: true }; }
  };
  putRow(5, { ticker: memo.entity.ticker + ' (target)', name: memo.entity.name, mcap: T.mcap, ev: T.ev, ev_ebitda: T.ev_ebitda, pe: T.pe, ev_rev: T.ev_rev, rev_growth: T.rev_growth != null ? T.rev_growth * 100 : null, ebitda_margin: T.ebitda_margin != null ? T.ebitda_margin * 100 : null, net_margin: T.net_margin != null ? T.net_margin * 100 : null }, true);
  const pStart = 6; peers.forEach((p, i) => putRow(pStart + i, p));
  const pEnd = Math.max(pStart + peers.length - 1, pStart + 7);
  const sr = pEnd + 2;
  [['Low', 'MIN'], ['Median', 'MEDIAN'], ['High', 'MAX']].forEach(([n, fn], i) => { cp.getCell(`B${sr + i}`).value = 'Peer ' + n.toLowerCase(); cp.getCell(`B${sr + i}`).font = { ...FONT, bold: true }; ['E', 'F', 'G', 'H', 'I', 'J'].forEach(k => { calc(cp.getCell(`${k}${sr + i}`), `IFERROR(${fn}(${k}${pStart}:${k}${pEnd}),"")`, k === 'G' ? X2 : k <= 'F' ? X1 : '0.0'); }); });
  // Inputs peer multiples now that rows are known
  if (ws) [[33, 'E', X1], [34, 'F', X1], [35, 'G', X2]].forEach(([r, k, f]) => ['Low', 'Median', 'High'].forEach((_, i) => calc(ws.getCell(`${c(1 + i)}${r}`), `IFERROR(Comps!${k}${sr + i}*1,"")`, f)));
  // implied values
  const ir = sr + 6;
  if (ws) {
    lbl(cp.getCell(`B${ir - 2}`), 'Multiples-implied value per share ($): peer low / median / high x target metric (Inputs)', { bold: true });
    ['Low', 'Median', 'High'].forEach((n, i) => { const cell = cp.getCell(`${c(2 + i)}${ir - 1}`); cell.value = n; cell.font = { ...FONT, bold: true }; cell.alignment = { horizontal: 'right' }; });
    [['EV/EBITDA', 'E', `IF(N(Inputs!$B$17)>0,(Inputs!$B$17*@-Inputs!$B$6-Inputs!$B$7-Inputs!$B$8+Inputs!$B$9)/Inputs!$B$5,"n/a: no EBITDA")`], ['P/E', 'F', `IF(N(Inputs!$B$19)>0,Inputs!$B$19*@,"n/a: no positive EPS")`], ['EV/Revenue', 'G', `IF(N(Inputs!$B$14)>0,(Inputs!$B$14*@-Inputs!$B$6-Inputs!$B$7-Inputs!$B$8+Inputs!$B$9)/Inputs!$B$5,"n/a: no revenue")`]].forEach(([n, k, f], r) => {
      cp.getCell(`A${ir + r}`).value = n; cp.getCell(`A${ir + r}`).font = FONT;
      ['Low', 'Median', 'High'].forEach((_, i) => calc(cp.getCell(`${c(2 + i)}${ir + r}`), `IFERROR(${f.replace(/@/g, `${k}${sr + i}`)},"")`, PX));
    });
  }

  // ================= Financials =================
  const fs = wb.addWorksheet('Financials', { views: [{ state: 'frozen', xSplit: 1, showGridLines: false }] });
  title(fs, 'Financial summary (USD millions, as reported in XBRL)', 'Values are static from the memo run. Margins are formulas. Source column links to the filing.');
  const ys = fin.years.slice().reverse();
  fs.columns = [{ width: 30 }, ...ys.map(() => ({ width: 13 })), { width: 13 }, { width: 18 }];
  const fh = fs.getRow(4); fh.getCell(1).value = 'USD m'; ys.forEach((y, i) => (fh.getCell(2 + i).value = 'FY' + y.fy)); fh.getCell(2 + ys.length).value = 'LTM'; fh.getCell(3 + ys.length).value = 'Source (FY latest)'; hdr(fh, 1, 3 + ys.length);
  const L = fin.ltm;
  const lines = fin.financial ? [['Net income', 'netIncome'], ['Diluted EPS ($)', 'eps', 1], ['Total assets', 'assets', 0, 'bal'], ["Shareholders' equity", 'equity', 0, 'bal'], ['Deposits', 'deposits', 0, 'bal'], ['Loans (net)', 'loans', 0, 'bal']] : [['Revenue', 'revenue'], ['Gross profit', 'grossProfit'], ['Operating income', 'operatingIncome'], ['D&A', 'da'], ['EBITDA', 'ebitda'], ['Net income', 'netIncome'], ['Diluted EPS ($)', 'eps', 1], ['Operating cash flow', 'ocf'], ['Capex', 'capex'], ['Free cash flow', 'fcf'], ['Cash & ST investments', 'cash', 0, 'bal'], ['Total debt', 'debt', 0, 'bal']];
  const rowOf = {};
  lines.forEach(([l, k, eps, bal], i) => {
    const r = 5 + i; rowOf[k] = r; lbl(fs.getCell(`A${r}`), l);
    ys.forEach((y, j) => { const cc = bal ? y.bal[k] : y[k]; const cell = fs.getCell(r, 2 + j); cell.value = cc ? (eps ? cc.v : cc.v / 1e6) : null; cell.numFmt = eps ? PX : USD; cell.font = FONT; });
    const lt = L[k]; const lc = fs.getCell(r, 2 + ys.length); lc.value = lt ? (eps ? lt.v : lt.v / 1e6) : (k === 'cash' ? T.cash : k === 'debt' ? T.debt : null); lc.numFmt = eps ? PX : USD; lc.font = FONT;
    const last = ys[ys.length - 1]; const src = last && (bal ? last.bal[k] : last[k]); if (src && src.accn) { const s = memo.sources.find(z => z.accn === src.accn); if (s) { fs.getCell(r, 3 + ys.length).value = { text: `${s.id} ${s.accn}`, hyperlink: s.url }; fs.getCell(r, 3 + ys.length).font = { ...FONT, color: { argb: 'FF1B4A35' }, underline: true }; } }
  });
  if (!fin.financial && rowOf.revenue) {
    let r = 5 + lines.length + 1;
    [['Gross margin', 'grossProfit'], ['Operating margin', 'operatingIncome'], ['EBITDA margin', 'ebitda'], ['Net margin', 'netIncome'], ['FCF margin', 'fcf']].forEach(([l, k]) => { lbl(fs.getCell(`A${r}`), l); for (let j = 0; j <= ys.length; j++) { const cl = c(1 + j); calc(fs.getCell(`${cl}${r}`), `IFERROR(${cl}${rowOf[k]}/${cl}${rowOf.revenue},"")`, PCT); } r++; });
  }
  lbl(fs.getCell(`A${5 + lines.length + 8}`), 'Blank cell = not found in XBRL (see Verification and the memo "Open Questions").', { italic: true });

  // ================= Sector (banks / REITs / software) =================
  if (memo.sector && memo.sector.key !== 'generic' && memo.sector.metrics && memo.sector.metrics.length) {
    const ss = wb.addWorksheet('Sector', { views: [{ state: 'frozen', ySplit: 5, showGridLines: false }] });
    ss.columns = [{ width: 58 }, { width: 16 }, { width: 14 }, { width: 110 }];
    title(ss, 'Sector metrics: ' + memo.sector.label, `Selected by ${memo.sector.selected_by}. Derived from SEC XBRL; "not found" means it could not be derived (reason in column D). Derived approximations are UNVERIFIED and can differ from company-reported non-GAAP figures.`);
    const sh = ss.getRow(5); ['Metric', 'Value', 'Status', 'Basis / reason'].forEach((h, i) => { sh.getCell(1 + i).value = h; }); hdr(sh, 1, 4);
    let sr = 6;
    for (const mt of memo.sector.metrics) {
      ss.getCell(`A${sr}`).value = mt.label;
      const c = ss.getCell(`B${sr}`);
      if (mt.value != null && isFinite(mt.value) && mt.status !== 'NOT_FOUND') { c.value = mt.value; c.numFmt = mt.unit === '%' ? PCT2 : mt.unit === 'x' ? X2 : USD; } else c.value = mt.display;
      c.alignment = { horizontal: 'right' };
      ss.getCell(`C${sr}`).value = mt.status === 'NOT_FOUND' ? 'NOT FOUND' : mt.status;
      ss.getCell(`D${sr}`).value = (mt.method || '') + (mt.detail ? ' ' + mt.detail : '');
      for (const k of ['A', 'B', 'C', 'D']) ss.getCell(`${k}${sr}`).font = { ...FONT, size: 9 };
      sr++;
    }
  }

  // ================= Verification =================
  const vs = wb.addWorksheet('Verification', { views: [{ state: 'frozen', ySplit: 6, showGridLines: false }] });
  vs.columns = [{ width: 44 }, { width: 16 }, { width: 8 }, { width: 28 }, { width: 12 }, { width: 13 }, { width: 100 }, { width: 6 }];
  const v = memo.verification;
  title(vs, 'Verification log', `${v.headline ? v.headline + ' ' : ''}Numbers verified: ${v.verified} / ${v.total}. Sourced only ${v.sourced}; unverified ${v.unverified}; not found ${v.notfound}; model outputs ${v.model}; assumptions ${v.assumptions}.`);
  vs.getCell('A3').value = v.definition; vs.getCell('A3').font = { ...FONT, size: 9, color: { argb: 'FF5A675F' } }; vs.mergeCells('A3:G4'); vs.getCell('A3').alignment = { wrapText: true, vertical: 'top' };
  const vh = vs.getRow(6); ['Item', 'Value', 'Src', 'Accession / reference', 'As of', 'Status', 'Cross-check / method', 'Tag'].forEach((h, i) => { vh.getCell(1 + i).value = h; }); hdr(vh, 1, 8);
  let vr = 7;
  const stFill = { VERIFIED: 'FFD9F2E3', UNVERIFIED: 'FFFBE0E0', NOT_FOUND: 'FFFBE0E0', SOURCED: 'FFFFFFFF', DERIVED: 'FFFFF3CD', FLAGGED: 'FFFBE0E0', MODEL: 'FFEEF1F7', ASSUMPTION: 'FFFFF3CD' };
  for (const n of memo.numbers) {
    const s = n.src || null;
    vs.getCell(`A${vr}`).value = n.label; vs.getCell(`B${vr}`).value = n.display; vs.getCell(`B${vr}`).alignment = { horizontal: 'right' };
    if (s) { vs.getCell(`C${vr}`).value = { text: s.id, hyperlink: s.url }; vs.getCell(`C${vr}`).font = { ...FONT, color: { argb: 'FF1B4A35' }, underline: true }; vs.getCell(`D${vr}`).value = s.accn || s.label || s.kind || ''; }
    vs.getCell(`E${vr}`).value = (n.src && n.src.asOf) || ''; vs.getCell(`F${vr}`).value = n.status === 'NOT_FOUND' ? 'NOT FOUND' : n.status;
    vs.getCell(`F${vr}`).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: stFill[n.status] || 'FFFFFFFF' } };
    vs.getCell(`G${vr}`).value = (n.method || '') + (n.detail ? ' (' + n.detail + ')' : '');
    vs.getCell(`H${vr}`).value = n.status === 'MODEL' || n.status === 'ASSUMPTION' ? 'E' : n.status === 'NOT_FOUND' ? '' : 'F'; vs.getCell(`H${vr}`).font = { ...FONT, size: 9 };
    for (const k of ['A', 'B', 'D', 'E', 'F', 'G']) vs.getCell(`${k}${vr}`).font = { ...FONT, size: 9 };
    vr++;
  }
  vr += 2; lbl(vs.getCell(`A${vr}`), 'Cross-checks', { bold: true }); vr++;
  for (const ch of memo.checks) { vs.getCell(`A${vr}`).value = ch.label; vs.getCell(`F${vr}`).value = ch.status === 'NOT_FOUND' ? 'NOT FOUND' : ch.status; vs.getCell(`G${vr}`).value = ch.detail || ''; for (const k of ['A', 'F', 'G']) vs.getCell(`${k}${vr}`).font = { ...FONT, size: 9 }; vr++; }
  vr += 1; lbl(vs.getCell(`A${vr}`), 'Open questions / data gaps', { bold: true }); vr++;
  for (const g of memo.gaps) { vs.getCell(`A${vr}`).value = g.section; vs.getCell(`G${vr}`).value = g.text; vs.getCell(`A${vr}`).font = { ...FONT, size: 9 }; vs.getCell(`G${vr}`).font = { ...FONT, size: 9 }; vr++; }

  // ================= Sources =================
  const so = wb.addWorksheet('Sources');
  so.columns = [{ width: 7 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 26 }, { width: 100 }];
  const sh2 = so.getRow(1); ['ID', 'Document', 'As of', 'Filed', 'Accession / ref', 'Link'].forEach((h, i) => (sh2.getCell(1 + i).value = h)); hdr(sh2, 1, 6);
  memo.sources.forEach((s, i) => { const r = 2 + i; so.getCell(`A${r}`).value = s.id; so.getCell(`B${r}`).value = (s.form || s.kind) + (s.peer ? ' (peer ' + s.peer + ')' : ''); so.getCell(`C${r}`).value = s.asOf || ''; so.getCell(`D${r}`).value = s.filed || ''; so.getCell(`E${r}`).value = s.accn || s.label || ''; if (s.url) { so.getCell(`F${r}`).value = { text: s.url.length > 250 ? s.url.slice(0, 250) : s.url, hyperlink: s.url }; so.getCell(`F${r}`).font = { ...FONT, color: { argb: 'FF1B4A35' }, underline: true }; } });
  [cv, memoSheet, ...modelSheets, cp, fs, vs, so].forEach(sheet => { sheet.eachRow(r => r.eachCell(cell => { if (!cell.font || !cell.font.name) cell.font = { ...FONT, ...(cell.font || {}) }; })); });
  wb.eachSheet(sheet => { sheet.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 }; sheet.headerFooter = { oddFooter: `&L${settings.firm} - ${memo.entity.ticker}&CNot investment advice · ${require('../build-info').footerLine(memo).replace(/&/g, '&&')}&RPage &P of &N` }; });
  wb.worksheets.forEach(w => { w.properties.tabColor = { argb: acc }; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
module.exports = { renderXlsx };
