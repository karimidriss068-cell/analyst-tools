'use strict';
const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');
const { DISCLAIMER } = require('./http');

const NAVY = rgb(0.051, 0.165, 0.122), GOLD = rgb(0.69, 0.553, 0.341), GREY = rgb(0.33, 0.38, 0.34), LIGHT = rgb(0.945, 0.94, 0.905), INK = rgb(0.055, 0.105, 0.082), LINE = rgb(0.88, 0.87, 0.80), GREEN = rgb(0.12, 0.42, 0.27), RED = rgb(0.61, 0.13, 0.15);

// Standard PDF fonts only support WinAnsi (Latin-1-ish); map common punctuation, drop the rest.
function clean(s) {
  return String(s == null ? '' : s)
    .replace(/[\u2018\u2019\u201B]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2013\u2014\u2212]/g, '-').replace(/\u2026/g, '...')
    .replace(/[\u00A0\u2009\u200A\u202F]/g, ' ').replace(/\u2022/g, '*').replace(/[\u00AE\u2122\u00A9]/g, '').replace(/\u00D7/g, 'x')
    .replace(/[^\x20-\x7E\u00A1-\u00FF]/g, '').replace(/\s+/g, ' ').trim();
}

function wrap(text, font, size, maxW) {
  const words = clean(text).split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? cur + ' ' + w : w;
    if (font.widthOfTextAtSize(t, size) <= maxW) cur = t;
    else { if (cur) lines.push(cur); cur = w; while (font.widthOfTextAtSize(cur, size) > maxW && cur.length > 4) { let k = cur.length - 1; while (k > 1 && font.widthOfTextAtSize(cur.slice(0, k), size) > maxW) k--; lines.push(cur.slice(0, k)); cur = cur.slice(k); } }
  }
  if (cur) lines.push(cur);
  return lines;
}

const n0 = x => Number(x).toLocaleString('en-US', { maximumFractionDigits: 0 });
const fmtMoneyM = x => (x == null ? 'n/a' : Math.abs(x) >= 1e6 ? '$' + (x / 1e6).toFixed(2) + 'T' : Math.abs(x) >= 1e3 ? '$' + (x / 1e3).toFixed(1) + 'B' : '$' + n0(x) + 'M');
const fmtX = x => (x == null ? 'n/a' : x.toFixed(1) + 'x');
const fmtPct = x => (x == null ? 'n/a' : x.toFixed(1) + '%');
const fmtNum = x => (x == null ? 'n/a' : (x < 0 ? '(' + n0(-x) + ')' : n0(x)));
const fmtEps = x => (x == null ? 'n/a' : x < 0 ? '(' + (-x).toFixed(2) + ')' : x.toFixed(2));

async function tearsheetPdf(d) {
  const doc = await PDFDocument.create();
  doc.setTitle(clean(`${d.company.name} (${d.company.ticker}) - one-page tear sheet`));
  doc.setAuthor('Analyst Tools (test build)');
  doc.setSubject('Educational tear sheet from SEC EDGAR XBRL and public feeds. Not investment advice.');
  const page = doc.addPage([612, 792]);
  const F = await doc.embedFont(StandardFonts.Helvetica), B = await doc.embedFont(StandardFonts.HelveticaBold), S = await doc.embedFont(StandardFonts.TimesRoman), I = await doc.embedFont(StandardFonts.HelveticaOblique);
  const M = 36, W = 612 - 2 * M;
  const text = (s, x, y, { size = 8, font = F, color = INK, align = 'left', w } = {}) => {
    s = clean(s);
    let xx = x;
    if (align === 'right') xx = x - font.widthOfTextAtSize(s, size);
    else if (align === 'center') xx = x - font.widthOfTextAtSize(s, size) / 2;
    page.drawText(s, { x: xx, y, size, font, color });
  };
  const section = (title, x, y, w) => { text(title, x, y, { size: 8, font: B, color: NAVY }); page.drawLine({ start: { x, y: y - 3 }, end: { x: x + w, y: y - 3 }, thickness: 0.4, color: LINE }); page.drawRectangle({ x, y: y - 3.5, width: 24, height: 1, color: GOLD }); return y - 15; };

  const c = d.company, v = d.valuation;
  // ---------- header ----------
  let y = 792 - M;
  page.drawRectangle({ x: M, y: y - 54, width: W, height: 54, color: NAVY });
  page.drawRectangle({ x: M, y: y - 56, width: W, height: 1.6, color: GOLD });
  const nameLines = wrap(c.name, B, 17, 380);
  text(nameLines[0], M + 10, y - 22, { size: 19, font: S, color: rgb(0.98, 0.96, 0.92) });
  text(`${c.ticker}  |  ${c.industry || 'Industry n/a'}${c.sic ? ' (SIC ' + c.sic + ')' : ''}`, M + 10, y - 38, { size: 8.5, color: rgb(0.80, 0.87, 0.83) });
  text(`CIK ${c.cik}  |  Fiscal year end ${c.fiscal_year_end ? c.fiscal_year_end.slice(0, 2) + '/' + c.fiscal_year_end.slice(2) : 'n/a'}  |  Generated ${new Date().toISOString().slice(0, 10)}`, M + 10, y - 49, { size: 6.8, color: rgb(0.72, 0.82, 0.77) });
  text(v.price != null ? '$' + v.price.toFixed(2) : 'price n/a', M + W - 10, y - 26, { size: 20, font: S, color: rgb(0.86, 0.76, 0.55), align: 'right' });
  text(v.price_as_of ? 'as of ' + v.price_as_of.slice(0, 10) + ' close (delayed)' : '', M + W - 10, y - 40, { size: 7, color: rgb(0.80, 0.87, 0.83), align: 'right' });
  y -= 54;

  // ---------- KPI strip ----------
  const kp = [['Market cap', fmtMoneyM(v.market_cap_usd_m)], ['Enterprise value', fmtMoneyM(v.enterprise_value_usd_m)], ['EV / EBITDA (LTM)', fmtX(v.ev_to_ebitda_ltm)], ['P / E (LTM)', fmtX(v.pe_ltm)], ['EV / Revenue (LTM)', fmtX(v.ev_to_revenue_ltm)], ['Revenue growth YoY', fmtPct(v.revenue_growth_yoy_pct)]];
  const cw = W / kp.length;
  page.drawRectangle({ x: M, y: y - 30, width: W, height: 30, color: LIGHT });
  kp.forEach(([l, val], i) => { text(l, M + cw * i + cw / 2, y - 11, { size: 6.5, color: GREY, align: 'center' }); text(val, M + cw * i + cw / 2, y - 24, { size: 10.5, font: B, align: 'center', color: val === 'n/a' ? GREY : INK }); });
  y -= 44;

  // ---------- business ----------
  y = section('BUSINESS', M, y, W);
  const bl = wrap(d.business_description.text, F, 8, W).slice(0, 7);
  bl.forEach((l, i) => { text(i === bl.length - 1 && wrap(d.business_description.text, F, 8, W).length > 7 ? l.replace(/\s*\S*$/, '') + ' ...' : l, M, y - i * 10.2, { size: 8 }); });
  y -= bl.length * 10.2 + 1;
  text('Source: ' + d.business_description.source, M, y, { size: 6.3, font: I, color: GREY });
  y -= 16;

  // ---------- financials table (left) + valuation (right) ----------
  const LW = 340, RX = M + LW + 16, RW = W - LW - 16;
  let yt = section('KEY FINANCIALS - last fiscal years (USD millions except per share)', M, y, LW);
  const yrs = d.key_financials_annual.years.slice().reverse(); // oldest -> newest
  const lab = 88, colW = (LW - lab) / Math.max(yrs.length, 1);
  page.drawRectangle({ x: M, y: yt - 3, width: LW, height: 12, color: LIGHT });
  text('Fiscal year ended', M + 3, yt, { size: 7, font: B, color: GREY });
  yrs.forEach((r, i) => text(r.fiscal_year_end, M + lab + colW * (i + 1) - 4, yt, { size: 7, font: B, align: 'right' }));
  yt -= 13;
  const rows = [['Revenue', r => fmtNum(r.revenue_usd_m)], ['  growth YoY', (r, i, a) => (i > 0 && a[i - 1].revenue_usd_m > 0 && r.revenue_usd_m != null ? fmtPct((r.revenue_usd_m / a[i - 1].revenue_usd_m - 1) * 100) : 'n/a'), true], ['EBITDA', r => fmtNum(r.ebitda_usd_m)], ['  margin', r => fmtPct(r.ebitda_margin_pct), true], ['Operating income', r => fmtNum(r.operating_income_usd_m)], ['Net income', r => fmtNum(r.net_income_usd_m)], ['  margin', r => fmtPct(r.net_margin_pct), true], ['Diluted EPS ($)', r => fmtEps(r.diluted_eps)]];
  rows.forEach(([l, f, sub], ri) => {
    if (ri % 2 === 0) page.drawRectangle({ x: M, y: yt - 3, width: LW, height: 11.5, color: rgb(0.965, 0.965, 0.94) });
    text(l, M + 3, yt, { size: 7.5, color: sub ? GREY : INK, font: sub ? I : F });
    yrs.forEach((r, i, a) => { const s = f(r, i, a); text(s, M + lab + colW * (i + 1) - 4, yt, { size: 7.5, align: 'right', color: s === 'n/a' ? GREY : INK, font: sub ? I : F }); });
    yt -= 11.5;
  });
  const na = Object.values(d.key_financials_annual.not_available || {});
  const nl = wrap(na.length ? 'n/a = not available from XBRL. ' + [...new Set(na)].join(' ') : 'Source: SEC 10-K XBRL (as reported). EBITDA = operating income + D&A.', I, 6.3, LW).slice(0, 3);
  nl.forEach((l, i) => text(l, M, yt - 1 - i * 7.5, { size: 6.3, font: I, color: GREY }));
  const yLeftEnd = yt - 1 - nl.length * 7.5;

  let yr = section('VALUATION & LTM SNAPSHOT', RX, y, RW);
  const vr = [['Market cap', fmtMoneyM(v.market_cap_usd_m)], ['Enterprise value', fmtMoneyM(v.enterprise_value_usd_m)], ['LTM revenue', fmtMoneyM(v.ltm.revenue_usd_m)], ['LTM EBITDA', fmtMoneyM(v.ltm.ebitda_usd_m)], ['LTM net income', fmtMoneyM(v.ltm.net_income_usd_m)], ['LTM diluted EPS', v.ltm.diluted_eps == null ? 'n/a' : '$' + v.ltm.diluted_eps.toFixed(2)], ['EBITDA margin', fmtPct(v.ebitda_margin_pct)], ['Net margin', fmtPct(v.net_margin_pct)], ['Cash & ST inv.', fmtMoneyM(v.cash_usd_m)], ['Total debt', fmtMoneyM(v.debt_usd_m)]];
  vr.forEach(([l, s], i) => { if (i % 2 === 0) page.drawRectangle({ x: RX, y: yr - 3, width: RW, height: 11.5, color: rgb(0.965, 0.965, 0.94) }); text(l, RX + 3, yr, { size: 7.5 }); text(s, RX + RW - 3, yr, { size: 7.5, font: B, align: 'right', color: s === 'n/a' ? GREY : INK }); yr -= 11.5; });
  const lf = v.latest_filing;
  const vl = wrap(lf ? `LTM basis: latest ${lf.form} filed ${lf.filed} (period ${lf.periodEnd}); balance sheet from same filing. Market cap = price x cover-page shares.` : 'LTM basis n/a.', I, 6.3, RW).slice(0, 4);
  vl.forEach((l, i) => text(l, RX, yr - 1 - i * 7.5, { size: 6.3, font: I, color: GREY }));
  y = Math.min(yLeftEnd, yr - 1 - vl.length * 7.5) - 14;

  // ---------- price chart ----------
  const ch = d.price_chart_1y;
  y = section('PRICE - LAST 12 MONTHS (daily close, USD)', M, y, W);
  const CH = 112, cx0 = M + 34, cw2 = W - 40, top = y;
  if (ch.points && ch.points.length > 5) {
    const pts = ch.points, vals = pts.map(p => p[1]);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const pad = (hi - lo) * 0.08 || 1; lo -= pad; hi += pad;
    const X = i => (i / (pts.length - 1)) * cw2, Y = val => ((hi - val) / (hi - lo)) * CH;
    for (let g = 0; g <= 4; g++) {
      const val = lo + (hi - lo) * g / 4, yy = top - Y(val);
      page.drawLine({ start: { x: cx0, y: yy }, end: { x: cx0 + cw2, y: yy }, thickness: 0.4, color: LINE });
      text('$' + val.toFixed(val >= 100 ? 0 : 2), cx0 - 4, yy - 2.5, { size: 6.5, color: GREY, align: 'right' });
    }
    let line = '';
    pts.forEach((p, i) => { line += (i ? ' L ' : 'M ') + X(i).toFixed(1) + ' ' + Y(p[1]).toFixed(1); });
    page.drawSvgPath(line + ` L ${cw2.toFixed(1)} ${CH} L 0 ${CH} Z`, { x: cx0, y: top, color: rgb(0.86, 0.78, 0.6), opacity: 0.55, borderWidth: 0 });
    page.drawSvgPath(line, { x: cx0, y: top, borderColor: NAVY, borderWidth: 1.1 });
    // month ticks
    let lastM = '';
    pts.forEach((p, i) => { const m = p[0].slice(0, 7); if (m !== lastM) { lastM = m; if (Number(m.slice(5)) % 2 === 1 && i > 5 && i < pts.length - 8) { page.drawLine({ start: { x: cx0 + X(i), y: top - CH }, end: { x: cx0 + X(i), y: top - CH - 3 }, thickness: 0.5, color: GREY }); text(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(m.slice(5)) - 1] + " '" + m.slice(2, 4), cx0 + X(i), top - CH - 11, { size: 6.5, color: GREY, align: 'center' }); } } });
    const li = pts.length - 1;
    page.drawCircle({ x: cx0 + X(li), y: top - Y(vals[li]), size: 2.4, color: NAVY });
    const s = ch.summary;
    if (s) {
      const hiI = pts.findIndex(p => p[0] === s.high_52w.date), loI = pts.findIndex(p => p[0] === s.low_52w.date);
      if (hiI >= 0) { page.drawCircle({ x: cx0 + X(hiI), y: top - Y(vals[hiI]), size: 2, color: GREEN }); text('High $' + s.high_52w.price, cx0 + X(hiI), top - Y(vals[hiI]) + 4, { size: 6.5, color: GREEN, align: 'center' }); }
      if (loI >= 0) { page.drawCircle({ x: cx0 + X(loI), y: top - Y(vals[loI]), size: 2, color: RED }); text('Low $' + s.low_52w.price, cx0 + X(loI), top - Y(vals[loI]) - 9, { size: 6.5, color: RED, align: 'center' }); }
      const sum = `${s.start_date} to ${s.end_date}: price return ${s.return_1y_price_pct >= 0 ? '+' : ''}${s.return_1y_price_pct}% (adj-close total return ${s.return_1y_total_pct_adj_close == null ? 'n/a' : (s.return_1y_total_pct_adj_close >= 0 ? '+' : '') + s.return_1y_total_pct_adj_close + '%'}); last close $${s.last_close}, ${Math.abs(s.pct_below_high)}% below the period high. Source: ${ch.source}.`;
      wrap(sum, I, 6.3, W).slice(0, 2).forEach((l, i) => text(l, M, top - CH - 20 - i * 7.5, { size: 6.3, font: I, color: GREY }));
    }
  } else text('Price chart unavailable: ' + (ch.reason || 'no price data'), M, top - 20, { size: 8, color: GREY });
  y = top - CH - 42;

  // ---------- filings + news ----------
  const HW = (W - 16) / 2, NX = M + HW + 16;
  let yf = section('RECENT SEC FILINGS (EDGAR)', M, y, HW), yn = section('RECENT NEWS (Google News RSS headlines)', NX, y, HW);
  const floor = 98;
  for (const f of d.recent_sec_filings) {
    if (yf < floor) break;
    text(`${f.filed}  ${f.form}`, M, yf, { size: 7, font: B });
    const dl = wrap(f.description + (f.period ? ' - period ' + f.period : ''), F, 7, HW - 78)[0];
    text(dl, M + 78, yf, { size: 7 });
    yf -= 10.5;
  }
  if (!d.recent_sec_filings.length) text('No filings listed.', M, yf, { size: 7, color: GREY });
  if (d.recent_news.items.length) {
    for (const n of d.recent_news.items) {
      const lines = wrap(n.title, F, 7, HW - 2).slice(0, 2);
      if (yn - lines.length * 8.5 < floor) break;
      lines.forEach((l, i) => text(l, NX, yn - i * 8.2, { size: 7 }));
      text(`${n.source || 'source n/a'}  ${n.published || ''}`, NX, yn - lines.length * 8.2, { size: 6.2, font: I, color: GREY });
      yn -= lines.length * 8.2 + 11;
    }
  } else wrap('News unavailable: ' + (d.recent_news.reason || 'no items returned'), I, 7, HW).forEach((l, i) => text(l, NX, yn - i * 8.5, { size: 7, color: GREY }));

  // ---------- footer ----------
  page.drawLine({ start: { x: M, y: 80 }, end: { x: M + W, y: 80 }, thickness: 0.6, color: LINE });
  const foot = `${DISCLAIMER} Financials: SEC EDGAR XBRL (as reported in 10-K/10-Q); prices: ${ch.source || 'public price feed'}; business text: SEC 10-K Item 1; headlines: Google News RSS. Multiples use market cap/EV from the latest filing's balance sheet and cover-page share count; see /api/tearsheet?ticker=${c.ticker}&format=json for sources and caveats. Generated by Analyst Tools (test build) - verify against filings before relying on any figure.`;
  wrap(foot, F, 6.3, W).slice(0, 7).forEach((l, i) => text(l, M, 71 - i * 7.4, { size: 6.3, color: GREY }));
  return doc.save();
}
module.exports = { tearsheetPdf, clean };
