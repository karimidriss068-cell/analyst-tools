'use strict';
const ExcelJS = require('exceljs');
const { DISCLAIMER } = require('./http');
const { FIELDS } = require('./comps');

const NA = 'n/a';
async function compsWorkbook(c) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Analyst Tools (test build)'; wb.created = new Date();
  const ws = wb.addWorksheet('Comps', { views: [{ state: 'frozen', xSplit: 2, ySplit: 6 }] });
  const rows = [c.target, ...c.peers];
  const cols = [
    ['Company', 28], ['Ticker', 8], ['Role', 8], ['Price ($)', 10], ['Shares out (M)', 12], ['Market cap ($M)', 14], ['Cash + ST inv ($M)', 14], ['Debt ($M)', 12], ['Preferred ($M)', 12], ['Minority int ($M)', 12],
    ['EV ($M)', 14], ['Revenue LTM ($M)', 14], ['Operating income LTM ($M)', 14], ['EBITDA LTM ($M)', 14], ['Net income LTM ($M)', 14], ['Diluted EPS LTM ($)', 12],
    ['EV/EBITDA (x)', 11], ['P/E (x)', 9], ['EV/Revenue (x)', 11], ['Revenue growth YoY', 11], ['EBITDA margin', 10], ['Operating margin', 10], ['Net margin', 10],
    ['LTM period end', 13], ['Balance sheet date', 13], ['Growth basis', 34], ['Latest filing', 12], ['Notes / n/a reasons', 60],
  ];
  ws.columns = cols.map(([h, w]) => ({ width: w }));
  ws.getCell('A1').value = `Comparable company analysis - ${c.target.name} (${c.target.ticker})`;
  ws.getCell('A1').font = { bold: true, size: 14 };
  ws.getCell('A2').value = DISCLAIMER; ws.getCell('A2').font = { italic: true, color: { argb: 'FF7F1D1D' } };
  ws.getCell('A3').value = `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. USD millions unless noted. Blue = values pulled from SEC XBRL / price feed; black = formulas. See "Notes & Sources" sheet.`;
  ws.getCell('A4').value = 'Green rows = target company; peers below. Summary stats cover peers only.';
  const H = 6;
  const hr = ws.getRow(H);
  cols.forEach(([h], i) => { const cell = hr.getCell(i + 1); cell.value = h; cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D2A1F' } }; cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' }; });
  hr.height = 32;
  const blue = { color: { argb: 'FF0000FF' } };
  let r = H + 1;
  const first = r;
  const put = (cell, v, fmt, input) => { const x = ws.getCell(cell); x.value = v == null ? NA : v; if (fmt && v != null) x.numFmt = fmt; if (input && v != null) x.font = blue; if (v == null) x.alignment = { horizontal: 'right' }; };
  for (const row of rows) {
    const k = r;
    ws.getCell(`A${k}`).value = row.name; ws.getCell(`B${k}`).value = row.ticker; ws.getCell(`C${k}`).value = row.role;
    put(`D${k}`, row.price, '#,##0.00', true); put(`E${k}`, row.shares_outstanding_m, '#,##0.0', true);
    const mc = row.price != null && row.shares_outstanding_m != null;
    if (mc) { ws.getCell(`F${k}`).value = { formula: `D${k}*E${k}`, result: row.price * row.shares_outstanding_m }; ws.getCell(`F${k}`).numFmt = '#,##0.0'; } else put(`F${k}`, null);
    put(`G${k}`, row.cash_usd_m, '#,##0.0', true); put(`H${k}`, row.debt_usd_m, '#,##0.0', true); put(`I${k}`, row.preferred_usd_m, '#,##0.0', true); put(`J${k}`, row.minority_interest_usd_m, '#,##0.0', true);
    if (row.enterprise_value_usd_m != null && mc) { ws.getCell(`K${k}`).value = { formula: `F${k}+H${k}+I${k}+J${k}-G${k}`, result: row.enterprise_value_usd_m }; ws.getCell(`K${k}`).numFmt = '#,##0.0'; } else put(`K${k}`, null);
    put(`L${k}`, row.revenue_ltm_usd_m, '#,##0.0', true); put(`M${k}`, row.operating_income_ltm_usd_m, '#,##0.0', true); put(`N${k}`, row.ebitda_ltm_usd_m, '#,##0.0', true); put(`O${k}`, row.net_income_ltm_usd_m, '#,##0.0', true); put(`P${k}`, row.diluted_eps_ltm, '#,##0.00', true);
    const f = (cell, formula, val, fmt) => { if (val == null) put(cell, null); else { ws.getCell(cell).value = { formula, result: val }; ws.getCell(cell).numFmt = fmt; } };
    f(`Q${k}`, `IF(AND(ISNUMBER(K${k}),ISNUMBER(N${k}),N${k}>0),K${k}/N${k},"n/a")`, row.ev_to_ebitda, '0.0"x"');
    f(`R${k}`, `IF(AND(ISNUMBER(D${k}),ISNUMBER(P${k}),P${k}>0),D${k}/P${k},"n/a")`, row.pe_ratio, '0.0"x"');
    f(`S${k}`, `IF(AND(ISNUMBER(K${k}),ISNUMBER(L${k}),L${k}>0),K${k}/L${k},"n/a")`, row.ev_to_revenue, '0.00"x"');
    put(`T${k}`, row.revenue_growth_yoy_pct == null ? null : row.revenue_growth_yoy_pct / 100, '0.0%', true);
    f(`U${k}`, `IF(AND(ISNUMBER(N${k}),ISNUMBER(L${k}),L${k}>0),N${k}/L${k},"n/a")`, row.ebitda_margin_pct == null ? null : row.ebitda_margin_pct / 100, '0.0%');
    f(`V${k}`, `IF(AND(ISNUMBER(M${k}),ISNUMBER(L${k}),L${k}>0),M${k}/L${k},"n/a")`, row.operating_margin_pct == null ? null : row.operating_margin_pct / 100, '0.0%');
    f(`W${k}`, `IF(AND(ISNUMBER(O${k}),ISNUMBER(L${k}),L${k}>0),O${k}/L${k},"n/a")`, row.net_margin_pct == null ? null : row.net_margin_pct / 100, '0.0%');
    const src = n => (row.sources.find(s => s.item.startsWith(n)) || {});
    ws.getCell(`X${k}`).value = src('revenue').period_end || src('net_income').period_end || NA;
    ws.getCell(`Y${k}`).value = src('balance_sheet').period_end || NA;
    ws.getCell(`Z${k}`).value = row.revenue_growth_basis || NA;
    ws.getCell(`AA${k}`).value = row.latest_filing ? `${row.latest_filing.form} ${row.latest_filing.filed}` : NA;
    ws.getCell(`AB${k}`).value = [...Object.values(row.not_available), ...row.caveats.slice(0, 1)].join(' | ');
    if (row.role === 'target') for (let i = 1; i <= cols.length; i++) ws.getCell(k, i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2F0D9' } };
    r++;
  }
  const last = r - 1;
  const p1 = first + 1; // peers start
  r += 1;
  ws.getCell(`A${r}`).value = 'Peer summary statistics (target excluded)'; ws.getCell(`A${r}`).font = { bold: true }; r++;
  const statCols = { Q: ['ev_to_ebitda', '0.0"x"', 1], R: ['pe_ratio', '0.0"x"', 1], S: ['ev_to_revenue', '0.00"x"', 1], T: ['revenue_growth_yoy_pct', '0.0%', 100], U: ['ebitda_margin_pct', '0.0%', 100], V: ['operating_margin_pct', '0.0%', 100], W: ['net_margin_pct', '0.0%', 100] };
  for (const [label, fn, key] of [['Mean', 'AVERAGE', 'mean'], ['Median', 'MEDIAN', 'median'], ['High', 'MAX', 'high'], ['Low', 'MIN', 'low']]) {
    ws.getCell(`A${r}`).value = label; ws.getCell(`A${r}`).font = { bold: true };
    for (const [col, [fk, fmt, div]] of Object.entries(statCols)) {
      const v = c.stats_peers_only[fk][key];
      const cell = ws.getCell(`${col}${r}`);
      if (v == null || last < p1) { cell.value = NA; cell.alignment = { horizontal: 'right' }; }
      else {
        // multiples: only positive numeric cells count (negative/zero multiples are excluded to match the JSON stats)
        const rng = `${col}${p1}:${col}${last}`;
        const cond = ['Q', 'R', 'S'].includes(col);
        const ff = cond ? `IFERROR(${fn}(IF(ISNUMBER(${rng}),IF(${rng}>0,${rng}))),"n/a")` : `IFERROR(${fn}(${rng}),"n/a")`;
        cell.value = cond ? { formula: ff, result: v / div, shareType: 'array', ref: `${col}${r}` } : { formula: ff, result: v / div };
        cell.numFmt = fmt;
      }
      cell.font = { bold: true };
    }
    r++;
  }
  r++;
  ws.getCell(`A${r}`).value = 'SAMPLE-FREE: every number above comes from SEC XBRL filings or the price feed; "n/a" means it could not be computed from real data (see column AB).'; ws.getCell(`A${r}`).font = { italic: true };

  // Notes sheet
  const ns = wb.addWorksheet('Notes & Sources');
  ns.columns = [{ width: 26 }, { width: 120 }];
  const add = (a, b, bold) => { const x = ns.addRow([a, b]); x.getCell(1).font = { bold: true }; x.getCell(2).alignment = { wrapText: true, vertical: 'top' }; if (bold) x.font = { bold: true, size: 13 }; return x; };
  add('Disclaimer', DISCLAIMER);
  add('Peer selection', c.method.peer_selection);
  add('Enterprise value', c.method.ev_definition);
  add('LTM', c.method.ltm);
  add('EBITDA', c.method.ebitda);
  add('Statistics', c.method.stats);
  add('Price source', (rows.find(x => x.sources.find(s => s.item === 'price')) || { sources: [] }).sources.find(s => s.item === 'price')?.source || 'n/a');
  add('Data sources', 'SEC EDGAR XBRL companyfacts / submissions APIs (data.sec.gov), SEC company_tickers.json, SEC XBRL frames (size proxy for peer ranking). Prices: free public feed (may be delayed; unofficial).');
  ns.addRow([]);
  add('Per-company sources', '');
  ns.addRow(['Ticker', 'Item | period end | form | filed | accession | basis']).font = { bold: true };
  for (const row of rows) {
    for (const s of row.sources) ns.addRow([row.ticker, [s.item, s.period_end || s.as_of, s.form, s.filed, s.accession, s.basis || s.source].filter(Boolean).join(' | ')]);
    for (const cv of row.caveats) ns.addRow([row.ticker, 'Caveat: ' + cv]);
  }
  if (c.skipped.length) { ns.addRow([]); add('Skipped peers', c.skipped.map(s => `${s.ticker}: ${s.reason}`).join('\n')); }
  ns.eachRow(x => { x.getCell(2).alignment = { wrapText: true, vertical: 'top' }; });
  return wb.xlsx.writeBuffer();
}
module.exports = { compsWorkbook };
