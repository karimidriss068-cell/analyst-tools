'use strict';
const ExcelJS = require('exceljs');
const { DISCLAIMER } = require('./http');

async function portfolioWorkbook(r) {
  const wb = new ExcelJS.Workbook(); wb.creator = 'Analyst Tools (test build)'; wb.created = new Date();
  const hdr = (ws, row, labels) => { labels.forEach((h, i) => { const c = ws.getRow(row).getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0D2A1F' } }; c.alignment = { wrapText: true, horizontal: 'center', vertical: 'middle' }; }); ws.getRow(row).height = 30; };
  const blue = { color: { argb: 'FF0000FF' } };
  const ws = wb.addWorksheet('Holdings', { views: [{ state: 'frozen', ySplit: 5 }] });
  ws.getCell('A1').value = 'Portfolio review'; ws.getCell('A1').font = { bold: true, size: 14 };
  ws.getCell('A2').value = DISCLAIMER; ws.getCell('A2').font = { italic: true, color: { argb: 'FF7F1D1D' } };
  ws.getCell('A3').value = `Prices as of ${r.as_of} (${r.benchmark.source}). Blue = inputs/feed values, black = formulas. Input units: ${r.input.units}.`;
  const cols = ['Ticker', 'Name', 'Asset class', 'Sector', 'Shares', 'Price ($)', 'Market value ($)', 'Weight', 'Cost / share ($)', 'Unrealized gain ($)', 'Unrealized gain %', 'Expense ratio (%/yr)', 'Fee drag (weight x ER, %)'];
  hdr(ws, 5, cols); [10, 30, 13, 34, 11, 11, 16, 10, 13, 16, 13, 13, 14].forEach((w, i) => ws.getColumn(i + 1).width = w);
  const first = 6, last = 5 + r.holdings.length, byShares = r.input.units === 'shares';
  r.holdings.forEach((h, i) => {
    const k = first + i, set = (c, v, fmt, inp) => { const x = ws.getCell(c + k); x.value = v == null ? 'n/a' : v; if (fmt && v != null) x.numFmt = fmt; if (inp && v != null) x.font = blue; };
    set('A', h.ticker); set('B', h.name); set('C', h.asset_class); set('D', h.sector || 'Unclassified');
    set('E', h.shares, '#,##0.####', true); set('F', h.price, '#,##0.00', true);
    if (byShares && h.price != null) { ws.getCell('G' + k).value = { formula: `E${k}*F${k}`, result: h.market_value_usd }; ws.getCell('G' + k).numFmt = '#,##0.00'; ws.getCell('H' + k).value = { formula: `G${k}/SUM($G$${first}:$G$${last})`, result: h.weight_pct / 100 }; }
    else { ws.getCell('G' + k).value = 'n/a'; ws.getCell('H' + k).value = h.weight_pct / 100; ws.getCell('H' + k).font = blue; }
    ws.getCell('H' + k).numFmt = '0.00%';
    set('I', h.cost_basis_per_share, '#,##0.00', true);
    if (byShares && h.cost_basis_per_share != null && h.price != null) { ws.getCell('J' + k).value = { formula: `G${k}-E${k}*I${k}`, result: h.unrealized_gain_usd }; ws.getCell('J' + k).numFmt = '#,##0.00;[Red]-#,##0.00'; ws.getCell('K' + k).value = { formula: `IF(E${k}*I${k}=0,"n/a",G${k}/(E${k}*I${k})-1)`, result: h.unrealized_gain_pct == null ? 'n/a' : h.unrealized_gain_pct / 100 }; ws.getCell('K' + k).numFmt = '0.0%;[Red]-0.0%'; } else { ws.getCell('J' + k).value = 'n/a'; ws.getCell('K' + k).value = 'n/a'; }
    set('L', h.expense_ratio_pct, '0.000', true);
    if (h.expense_ratio_pct != null) { ws.getCell('M' + k).value = { formula: `H${k}*L${k}`, result: h.weight_pct / 100 * h.expense_ratio_pct }; ws.getCell('M' + k).numFmt = '0.0000'; } else ws.getCell('M' + k).value = 'n/a';
  });
  const t = last + 1;
  ws.getCell('A' + t).value = 'Total'; ws.getCell('A' + t).font = { bold: true };
  if (byShares) { ws.getCell('G' + t).value = { formula: `SUM(G${first}:G${last})`, result: r.input.total_market_value_usd }; ws.getCell('G' + t).numFmt = '#,##0.00'; }
  ws.getCell('H' + t).value = { formula: `SUM(H${first}:H${last})`, result: 1 }; ws.getCell('H' + t).numFmt = '0.00%';
  ws.getCell('L' + t).value = 'Weighted fee drag (% / yr), provided ratios only:'; ws.getCell('M' + t).value = { formula: `SUM(M${first}:M${last})`, result: r.fees.weighted_expense_ratio_pct ?? 0 }; ws.getCell('M' + t).numFmt = '0.0000';
  ws.getCell('A' + (t + 2)).value = 'Concentration'; ws.getCell('A' + (t + 2)).font = { bold: true };
  ws.getCell('A' + (t + 3)).value = 'Top holding weight'; ws.getCell('C' + (t + 3)).value = { formula: `MAX(H${first}:H${last})`, result: r.concentration.top1_pct / 100 }; ws.getCell('C' + (t + 3)).numFmt = '0.00%';
  ws.getCell('A' + (t + 4)).value = 'Top 5 weight'; ws.getCell('C' + (t + 4)).value = { formula: Array.from({ length: Math.min(5, r.holdings.length) }, (_, n) => `LARGE(H${first}:H${last},${n + 1})`).join('+'), result: r.concentration.top5_pct / 100 }; ws.getCell('C' + (t + 4)).numFmt = '0.00%';
  ws.getCell('A' + (t + 5)).value = 'HHI (0-10,000)'; ws.getCell('C' + (t + 5)).value = { formula: `SUMPRODUCT((H${first}:H${last}*100)^2)`, result: r.concentration.hhi }; ws.getCell('C' + (t + 5)).numFmt = '#,##0';
  ws.getCell('A' + (t + 7)).value = 'Summary (deterministic template)'; ws.getCell('A' + (t + 7)).font = { bold: true };
  ws.getCell('A' + (t + 8)).value = r.summary; ws.mergeCells(`A${t + 8}:M${t + 11}`); ws.getCell('A' + (t + 8)).alignment = { wrapText: true, vertical: 'top' };

  const wa = wb.addWorksheet('Allocation'); wa.columns = [{ width: 44 }, { width: 12 }, { width: 50 }];
  let row = 1;
  for (const [title, arr] of [['By asset class', r.allocation.by_asset_class], ['By sector (user mapping or SEC SIC industry)', r.allocation.by_sector], ['By SIC division', r.allocation.by_sic_division]]) {
    wa.getCell('A' + row).value = title; wa.getCell('A' + row).font = { bold: true }; row++;
    hdr(wa, row, ['Bucket', 'Weight', 'Tickers']); row++;
    for (const b of arr) { wa.getCell('A' + row).value = b.name; wa.getCell('B' + row).value = b.weight_pct / 100; wa.getCell('B' + row).numFmt = '0.00%'; wa.getCell('C' + row).value = b.tickers.join(', '); row++; }
    row++;
  }
  const wp = wb.addWorksheet('Performance'); wp.columns = [{ width: 12 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 14 }, { width: 60 }];
  wp.getCell('A1').value = `Constant-weight (today's weights) total return vs ${r.benchmark.ticker}`; wp.getCell('A1').font = { bold: true };
  hdr(wp, 3, ['Period', 'Start date', 'End date', 'Portfolio %', 'Benchmark %', 'Active (pts)', 'Notes']);
  let i = 4;
  for (const [k, v] of Object.entries(r.performance.periods)) {
    wp.getCell('A' + i).value = k.toUpperCase(); wp.getCell('B' + i).value = v.start_date || 'n/a'; wp.getCell('C' + i).value = v.end_date || 'n/a';
    wp.getCell('D' + i).value = v.portfolio_pct ?? 'n/a'; wp.getCell('E' + i).value = v.benchmark_pct ?? 'n/a';
    if (v.portfolio_pct != null) wp.getCell('F' + i).value = { formula: `D${i}-E${i}`, result: v.active_pct }; else wp.getCell('F' + i).value = 'n/a';
    wp.getCell('G' + i).value = v.reason || ''; i++;
  }
  i += 1; wp.getCell('A' + i).value = 'Per-holding total return %'; wp.getCell('A' + i).font = { bold: true }; i++;
  hdr(wp, i, ['Ticker', '1M', '3M', 'YTD', '1Y']); i++;
  for (const h of r.performance.by_holding_pct) { wp.getCell('A' + i).value = h.ticker; ['1m', '3m', 'ytd', '1y'].forEach((p, j) => { wp.getCell(String.fromCharCode(66 + j) + i).value = h[p] ?? 'n/a'; }); i++; }
  const wn = wb.addWorksheet('Notes'); wn.getColumn(1).width = 130;
  const lines = [DISCLAIMER, '', 'METHODOLOGY', r.performance.method, '', 'FEES', r.fees.note, ...(r.fees.holdings_without_expense_ratio.length ? ['No expense ratio provided for: ' + r.fees.holdings_without_expense_ratio.join(', ')] : []), '', 'ALLOCATION', r.allocation.note, '', 'CONCENTRATION', r.concentration.hhi_note, '', 'SOURCES', `Prices: ${r.benchmark.source}. Sector: SEC EDGAR submissions (SIC code) unless you provided a mapping.`, ...(r.notes.length ? ['', 'NOTES', ...r.notes] : []), ...(r.skipped_holdings.length ? ['', 'SKIPPED', ...r.skipped_holdings.map(s => `${s.ticker}: ${s.reason}`)] : [])];
  lines.forEach((l, k) => { const c = wn.getCell('A' + (k + 1)); c.value = l; c.alignment = { wrapText: true, vertical: 'top' }; if (['METHODOLOGY', 'FEES', 'ALLOCATION', 'CONCENTRATION', 'SOURCES', 'NOTES', 'SKIPPED'].includes(l)) c.font = { bold: true }; });
  return wb.xlsx.writeBuffer();
}
module.exports = { portfolioWorkbook };
