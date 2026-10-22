'use strict';
// Bull and bear EVIDENCE lists, built only from tables already in the memo (growth drivers, margins, cash conversion, dividend per share growth and payout, litigation,
// net borrowing, products losing sales, the reverse DCF against the company's own history). No price target, no forecast, no opinion:
//   * a line is included by a sign rule on a filed figure (grew / shrank, wider / narrower, above / below 1.0x, positive / negative), never by a size threshold;
//   * every figure carries its value, display, as-of date, filing source and `path`: where the same number sits in the memo, so a test can check it;
//   * the thesis sentence is left to the analyst.
const F = require('./fmt');
const isNum = F.isNum;

// value = (the number at `path` in the memo) x scale; scale is 1e-6 where the memo holds dollars and the line shows USD millions
const fig = (label, value, display, as_of, source, path, extra = {}) => ({ label, value, display, as_of, source: source || null, path, scale: 1, ...extra });
const srcFromRef = (ref, srcOf) => (ref && ref.accn ? srcOf({ accn: ref.accn, form: ref.form, filed: ref.filed, end: ref.end }) : null);

function buildCases({ history, shareholder_yield: sy, scorecard, moat, latest_quarter: lq, reverse_summary: rs, srcOf, entityName, priceSrc, fin = null, decision = null, target = null, val = null }) {
  const bull = [], bear = [];
  const add = (list, id, kind, text, figures, extra = {}) => { if (figures.length && figures.every(f => isNum(f.value))) list.push({ id, kind, text, figures, ...extra }); };
  const h0 = history && history.available && history.rows[0], h1 = history && history.available && history.rows[1];
  const src0 = ref => srcFromRef(ref, srcOf);

  // ---- revenue growth (history table)
  if (h0 && isNum(h0.growth)) {
    const rev = fig(`Revenue FY${h0.fy}`, h0.revenue / 1e6, F.usdm(h0.revenue / 1e6), h0.end, src0(h0.sources[0]), 'history.rows[0].revenue', { unit: 'USD m', scale: 1e-6 });
    const gr = fig(`Revenue growth FY${h0.fy}`, h0.growth, F.pctS(h0.growth, 1), h0.end, src0(h0.sources[0]), 'history.rows[0].growth', { unit: 'ratio' });
    (h0.growth > 0 ? bull : bear).push({ id: 'revenue_growth', kind: 'growth', text: `Revenue ${h0.growth > 0 ? 'grew' : 'fell'} ${F.pct(Math.abs(h0.growth), 1)} in FY${h0.fy} to ${rev.display}${h0.growth > 0 ? require('./acquired').acquiredNote(moat, h0.end) : ''}.`, figures: [rev, gr] });
  }
  // ---- growth drivers: the largest risers and decliners of the area (else segment) table, with their contribution to total growth
  const gt = moat && moat.drivers && moat.drivers.growth_table;
  if (gt) {
    const gi = Math.max(0, gt.groups.findIndex(g => g.key === 'area')), g = gt.groups[gi >= 0 ? gi : 0], dsrc = moat.drivers.source;
    const fy = moat.segments ? 'FY' + String(moat.segments.fy_end).slice(0, 4) : 'the fiscal year';
    const rows = g.rows.map((r, i) => ({ r, i })).filter(x => !/^Other \/ eliminations/.test(x.r.label));
    const mk = x => [
      fig(`${x.r.label} revenue ${fy}`, x.r.current / 1e6, F.usdm(x.r.current / 1e6), moat.segments.fy_end, dsrc, `data.moat.drivers.growth_table.groups[${gi}].rows[${x.i}].current`, { unit: 'USD m', scale: 1e-6 }),
      fig(`${x.r.label} growth`, x.r.growth, F.pctS(x.r.growth, 1), moat.segments.fy_end, dsrc, `data.moat.drivers.growth_table.groups[${gi}].rows[${x.i}].growth`, { unit: 'ratio' }),
      fig(`${x.r.label} contribution to total growth`, x.r.contribution_pp, (x.r.contribution_pp >= 0 ? '+' : '') + (x.r.contribution_pp * 100).toFixed(2) + ' pp', moat.segments.fy_end, dsrc, `data.moat.drivers.growth_table.groups[${gi}].rows[${x.i}].contribution_pp`, { unit: 'ratio' }),
    ];
    // a line that moved total growth by less than a quarter of a percentage point is not evidence either way (materiality floor, stated in the rules)
    const ups = rows.filter(x => x.r.contribution_pp >= 0.0025).sort((a, b) => b.r.contribution_pp - a.r.contribution_pp).slice(0, 2);
    const downs = rows.filter(x => x.r.contribution_pp <= -0.0025).sort((a, b) => a.r.contribution_pp - b.r.contribution_pp).slice(0, 2);
    ups.forEach((x, k) => add(bull, `driver_up_${k}`, 'driver', `${x.r.label} added ${(x.r.contribution_pp * 100).toFixed(2)} pp of the ${(gt.total_growth * 100).toFixed(2)}% total revenue growth in ${fy} (revenue ${F.usdm(x.r.current / 1e6)}, ${F.pctS(x.r.growth, 1)})${x.r.growth >= 0.15 || !(x.r.prior > 0) ? require('./acquired').acquiredNote(moat, moat.segments.fy_end, { kind: g.key, label: x.r.label }) : ''}.`, mk(x)));
    downs.forEach((x, k) => add(bear, `driver_down_${k}`, 'driver', `${x.r.label} took ${Math.abs(x.r.contribution_pp * 100).toFixed(2)} pp off total revenue growth in ${fy} (revenue ${F.usdm(x.r.current / 1e6)}, ${F.pctS(x.r.growth, 1)}).`, mk(x)));
  }
  // ---- margins and cash conversion (history table)
  if (h0 && h1 && isNum(h0.op_margin) && isNum(h1.op_margin) && h0.op_margin !== h1.op_margin) {
    const a = fig(`Operating margin FY${h0.fy}`, h0.op_margin, F.pct(h0.op_margin, 1), h0.end, src0(h0.sources[1] || h0.sources[0]), 'history.rows[0].op_margin', { unit: 'ratio' }), b = fig(`Operating margin FY${h1.fy}`, h1.op_margin, F.pct(h1.op_margin, 1), h1.end, src0(h1.sources[1] || h1.sources[0]), 'history.rows[1].op_margin', { unit: 'ratio' });
    (h0.op_margin > h1.op_margin ? bull : bear).push({ id: 'margin', kind: 'margin', text: `Operating margin ${h0.op_margin > h1.op_margin ? 'widened' : 'narrowed'} to ${a.display} in FY${h0.fy} from ${b.display} in FY${h1.fy}.`, figures: [a, b] });
  }
  if (h0 && isNum(h0.fcf_conversion) && !(fin && Number(fin.sic) === 6798)) { // REIT: depreciation makes FCF / net income meaningless
    const c = fig(`FCF conversion FY${h0.fy} (FCF / net income)`, h0.fcf_conversion, F.mult(h0.fcf_conversion, 2), h0.end, src0(h0.sources[2] || h0.sources[0]), 'history.rows[0].fcf_conversion', { unit: 'x' });
    (h0.fcf_conversion >= 1 ? bull : bear).push({ id: 'cash_conversion', kind: 'cash', text: `Free cash flow was ${c.display} of net income in FY${h0.fy} (${h0.fcf_conversion >= 1 ? 'at or above' : 'below'} 1.0x).`, figures: [c] });
  }
  // ---- shareholder yield and net borrowing
  const y0 = sy && sy.available && sy.rows[0];
  if (y0) {
    if (isNum(y0.debt_change) && y0.debt_change !== 0 && !(isNum(y0.debt_prior) && y0.debt_prior > 0 && Math.abs(y0.debt_change) < 0.02 * y0.debt_prior)) { // under 2% of total debt is not evidence
      const d = fig(`Change in total debt (borrowing is negative) FY${y0.fy}`, y0.debt_change / 1e6, F.usdm(y0.debt_change / 1e6), y0.end, src0(y0.sources.find(s => /debt|Debt|Borrow/i.test(s.tag || '')) || y0.sources[0]), 'shareholder_yield.rows[0].debt_change', { unit: 'USD m', scale: 1e-6 });
      (y0.debt_change > 0 ? bull : bear).push({ id: 'debt', kind: 'balance_sheet', text: y0.debt_change > 0 ? `Total debt fell ${F.usdm(y0.debt_change / 1e6)} in FY${y0.fy}.` : `Total debt rose ${F.usdm(-y0.debt_change / 1e6)} in FY${y0.fy} (net borrowing).`, figures: [d] });
    }
  }
  // ---- dividend per share growth and payout, from the capital allocation scorecard (same terms and sources as that table)
  const s0 = scorecard && scorecard.available && scorecard.rows[0];
  if (s0 && isNum(s0.dps_growth) && isNum(s0.payout) && isNum(s0.dps) && s0.dps_growth !== 0) {
    const sd = srcFromRef(s0.cells.dps, srcOf), sf = srcFromRef(s0.cells.fcf || s0.cells.dividends, srcOf);
    const d = fig(`Dividend per share FY${s0.fy}`, s0.dps, F.px(s0.dps), s0.end, sd, 'scorecard.rows[0].dps', { unit: 'USD/share' }), g = fig(`Dividend per share growth FY${s0.fy}`, s0.dps_growth, F.pctS(s0.dps_growth, 1), s0.end, sd, 'scorecard.rows[0].dps_growth', { unit: 'ratio' }), p = fig(`Dividends as a share of free cash flow FY${s0.fy}`, s0.payout, F.pct(s0.payout, 0), s0.end, sf, 'scorecard.rows[0].payout', { unit: 'ratio' });
    (s0.dps_growth > 0 ? bull : bear).push({ id: 'dividend_growth_payout', kind: 'cash', text: `Dividend per share ${s0.dps_growth > 0 ? 'grew' : 'fell'} ${F.pct(Math.abs(s0.dps_growth), 1)} to ${d.display} in FY${s0.fy}; dividends were ${p.display} of free cash flow${s0.payout > 1 ? ' (more than the year\'s free cash flow, see the evidence against)' : ''}.`, figures: [d, g, p] });
  }
  // ---- litigation and the quarter's GAAP result (earnings release)
  const rc = lq && lq.detail && lq.detail.reconciliation;
  if (lq && lq.source && rc && rc.items) {
    const lit = rc.items.map((x, i) => ({ x, i })).filter(o => /litigation|legal|settlement/i.test(o.x.label) && o.x.value > 0).sort((a, b) => b.x.value - a.x.value)[0];
    if (lit) {
      const unit = lq.units === 'USD millions' || !lq.units ? 1 : null;
      if (unit) {
        const v = fig(`${lit.x.label}, reconciling item ${lq.quarter_label || 'latest quarter'}`, lit.x.value, F.usdm(lit.x.value), lq.quarter_label || lq.source.filed, lq.source, `latest_quarter.detail.reconciliation.items[${lit.i}].value`, { unit: 'USD m' });
        const ni = fig(`GAAP net earnings ${lq.quarter_label || 'latest quarter'}`, rc.start.value, F.usdm(rc.start.value), lq.quarter_label || lq.source.filed, lq.source, 'latest_quarter.detail.reconciliation.start.value', { unit: 'USD m' });
        add(bear, 'litigation', 'litigation', `The company's own reconciliation for ${lq.quarter_label || 'the latest quarter'} adds back ${v.display} of "${lit.x.label}" to GAAP net earnings of ${ni.display}.`, [v, ni]);
      }
    }
    const eps = (lq.vs_prior_year || []).findIndex(r => r.key === 'eps');
    const er = lq.vs_prior_year && lq.vs_prior_year[eps];
    if (er && isNum(er.current) && isNum(er.prior) && er.xbrl_check && er.xbrl_check.status === 'MATCH' && er.current !== er.prior) {
      const a = fig(`GAAP diluted EPS ${lq.quarter_label}`, er.current, F.px(er.current), lq.quarter_label, lq.source, `latest_quarter.vs_prior_year[${eps}].current`, { unit: 'USD/share' }), b = fig('GAAP diluted EPS, same quarter a year earlier', er.prior, F.px(er.prior), lq.quarter_label, lq.source, `latest_quarter.vs_prior_year[${eps}].prior`, { unit: 'USD/share' });
      (er.current > er.prior ? bull : bear).push({ id: 'quarter_eps', kind: 'quarter', text: `GAAP diluted EPS was ${a.display} in ${lq.quarter_label} against ${b.display} a year earlier.`, figures: [a, b] });
    }
  }
  // ---- products losing sales and the filing's own exclusivity language
  const pt = moat && moat.drivers && moat.drivers.patents;
  if (pt) {
    const fy = pt.fy_end ? 'FY' + String(pt.fy_end).slice(0, 4) : 'the fiscal year';
    pt.products.forEach((p, i) => {
      if (isNum(p.current) && isNum(p.growth) && p.growth < 0) {
        const r = fig(`${p.label} revenue ${fy}`, p.current / 1e6, F.usdm(p.current / 1e6), pt.fy_end, pt.source, `data.moat.drivers.patents.products[${i}].current`, { unit: 'USD m', scale: 1e-6 }), g = fig(`${p.label} growth`, p.growth, F.pctS(p.growth, 1), pt.fy_end, pt.source, `data.moat.drivers.patents.products[${i}].growth`, { unit: 'ratio' });
        add(bear, `product_${p.label}`, 'product', `${p.label} revenue fell ${F.pct(Math.abs(p.growth), 1)} to ${r.display} in ${fy}; the 10-K discusses its exclusivity, patents or biosimilar / generic competition (quoted in the risk section).`, [r, g]);
      }
    });
  }
  // ---- the reverse DCF against the company's own history
  if (rs && rs.available && rs.mode === 'range' && history && history.available && history.cagr3 && isNum(history.cagr3.v)) {
    const lo = fig('Lowest growth the price implies (years 1-5, lowest discount rate in the range)', rs.impliedGrowthLow, F.pct(rs.impliedGrowthLow, 1), priceSrc && priceSrc.asOf, priceSrc, 'reverse_summary.impliedGrowthLow', { unit: 'ratio', note: 'price from the secondary feed' });
    const hi = fig('Highest growth the price implies (years 1-5, highest discount rate in the range)', rs.impliedGrowthHigh, F.pct(rs.impliedGrowthHigh, 1), priceSrc && priceSrc.asOf, priceSrc, 'reverse_summary.impliedGrowthHigh', { unit: 'ratio', note: 'price from the secondary feed' });
    const c3 = fig(`Company's own ${history.cagr3.years}-year revenue CAGR`, history.cagr3.v, F.pct(history.cagr3.v, 1), history.rows[0].end, src0(history.cagr3.sources && history.cagr3.sources[0]), 'history.cagr3.v', { unit: 'ratio' });
    // only a result that holds across the whole discount-rate range is evidence: history above even the highest implied growth (for), or below even the lowest (against)
    if (history.cagr3.v >= rs.impliedGrowthHigh) add(bull, 'reverse_dcf_high', 'valuation', `The company's own ${history.cagr3.years}-year revenue CAGR (${c3.display}) is at or above the highest growth the price implies (${hi.display}, at the highest discount rate in the range): the price asks for less than the company has delivered at every discount rate shown. This compares history with the price; it is not a forecast.`, [c3, hi]);
    if (history.cagr3.v < rs.impliedGrowthLow) add(bear, 'reverse_dcf_low', 'valuation', `The company's own ${history.cagr3.years}-year revenue CAGR (${c3.display}) is below even the lowest growth the price implies (${lo.display}, at the lowest discount rate in the range): the price asks for more than the company has delivered at every discount rate shown. This compares history with the price; it is not a forecast.`, [c3, lo]);
  }
  // ---- added rules (appended, so the lines above keep their order): earnings, per-share earnings, the quarter's sales, returns, share count, the
  // dividend for issuers without a scorecard (banks), and the price against the peer median. Same sign rules: up / down, above / below; no size threshold.
  const fy0 = fin && fin.years && fin.years[0], fy1 = fin && fin.years && fin.years[1];
  const fv = (y, k) => y && y[k] && isNum(y[k].v) ? y[k].v : null;
  // a year the plausibility screen asks to confirm (a jump that may be a tag or a one-off) is not used as evidence for or against
  const flaggedNI = fy0 && ((fin && fin.plausibility) || []).some(f => f.fy === fy0.fy && /netIncome|pretax|eps/.test(f.metric || ''));
  if (!flaggedNI && fv(fy0, 'netIncome') != null && fv(fy1, 'netIncome') != null && fv(fy0, 'netIncome') !== fv(fy1, 'netIncome') && fv(fy1, 'netIncome') > 0) {
    const a = fig(`Net income FY${fy0.fy}`, fy0.netIncome.v / 1e6, F.usdm(fy0.netIncome.v / 1e6), fy0.netIncome.end || fy0.end, src0(fy0.netIncome), 'data.fin.years[0].netIncome.v', { unit: 'USD m', scale: 1e-6 }), b = fig(`Net income FY${fy1.fy}`, fy1.netIncome.v / 1e6, F.usdm(fy1.netIncome.v / 1e6), fy1.netIncome.end || fy1.end, src0(fy1.netIncome), 'data.fin.years[1].netIncome.v', { unit: 'USD m', scale: 1e-6 });
    const g = fy0.netIncome.v / fy1.netIncome.v - 1;
    add(g > 0 ? bull : bear, 'net_income', 'earnings', `Net income ${g > 0 ? 'rose' : 'fell'} ${F.pct(Math.abs(g), 1)} to ${a.display} in FY${fy0.fy} from ${b.display}.`, [a, b]);
  }
  if (!flaggedNI && fv(fy0, 'eps') != null && fv(fy1, 'eps') != null && fv(fy0, 'eps') !== fv(fy1, 'eps')) {
    const a = fig(`Diluted EPS FY${fy0.fy}`, fy0.eps.v, F.px(fy0.eps.v), fy0.eps.end || fy0.end, src0(fy0.eps), 'data.fin.years[0].eps.v', { unit: 'USD/share' }), b = fig(`Diluted EPS FY${fy1.fy}`, fy1.eps.v, F.px(fy1.eps.v), fy1.eps.end || fy1.end, src0(fy1.eps), 'data.fin.years[1].eps.v', { unit: 'USD/share' });
    add(fy0.eps.v > fy1.eps.v ? bull : bear, 'eps', 'earnings', `Diluted EPS was ${a.display} in FY${fy0.fy} against ${b.display} the year before.`, [a, b]);
  }
  {
    const si = (lq && lq.vs_prior_year || []).findIndex(r => r.key === 'sales'), sr = si >= 0 ? lq.vs_prior_year[si] : null;
    if (sr && isNum(sr.current) && isNum(sr.prior) && sr.current !== sr.prior && sr.xbrl_check && sr.xbrl_check.status === 'MATCH' && sr.current_check && sr.current_check.status === 'MATCH') {
      const a = fig(`Sales ${lq.quarter_label}`, sr.current / 1e6, F.usdm(sr.current / 1e6), sr.current_check.period_end, { ...(lq.source || {}), accn: sr.current_check.accn, form: sr.current_check.form }, `latest_quarter.vs_prior_year[${si}].current`, { unit: 'USD m', scale: 1e-6 }), b = fig('Sales, same quarter a year earlier', sr.prior / 1e6, F.usdm(sr.prior / 1e6), sr.xbrl_check.period_end, { ...(lq.source || {}), accn: sr.xbrl_check.accn, form: sr.xbrl_check.form }, `latest_quarter.vs_prior_year[${si}].prior`, { unit: 'USD m', scale: 1e-6 });
      add(sr.current > sr.prior ? bull : bear, 'quarter_sales', 'quarter', `Sales were ${a.display} in ${lq.quarter_label}, ${sr.current > sr.prior ? 'up' : 'down'} ${F.pct(Math.abs(sr.current / sr.prior - 1), 1)} from ${b.display} a year earlier (both checked against the 10-Q XBRL).`, [a, b]);
    }
  }
  const d0 = decision && decision.rows && decision.rows[0], d1 = decision && decision.rows && decision.rows[1];
  if (d0 && d1 && d0.roic && d1.roic && isNum(d0.roic.v) && isNum(d1.roic.v) && d0.roic.v !== d1.roic.v) {
    const a = fig(`ROIC FY${d0.fy}`, d0.roic.v, F.pct(d0.roic.v, 1), d0.end, src0({ accn: d0.roic.accn }), 'decision.rows[0].roic.v', { unit: 'ratio' }), b = fig(`ROIC FY${d1.fy}`, d1.roic.v, F.pct(d1.roic.v, 1), d1.end, src0({ accn: d1.roic.accn }), 'decision.rows[1].roic.v', { unit: 'ratio' });
    add(d0.roic.v > d1.roic.v ? bull : bear, 'roic', 'returns', `Return on invested capital ${d0.roic.v > d1.roic.v ? 'rose' : 'fell'} to ${a.display} in FY${d0.fy} from ${b.display} (formula in the cash-flow section).`, [a, b]);
  }
  {
    const ind = moat && moat.indicators, ri = ind ? ind.findIndex(i => i.key === 'roe') : -1, se = ri >= 0 ? ind[ri].series : null;
    if (se && se[0] && se[1] && isNum(se[0].v) && isNum(se[1].v) && se[0].v !== se[1].v && !(d0 && d0.roic && isNum(d0.roic.v))) {
      const a = fig(`ROE FY${se[0].fy}`, se[0].v, F.pct(se[0].v, 1), fy0 && fy0.end, src0(fy0 && fy0.netIncome), `data.moat.indicators[${ri}].series[0].v`, { unit: 'ratio' }), b = fig(`ROE FY${se[1].fy}`, se[1].v, F.pct(se[1].v, 1), fy1 && fy1.end, src0(fy1 && fy1.netIncome), `data.moat.indicators[${ri}].series[1].v`, { unit: 'ratio' });
      add(se[0].v > se[1].v ? bull : bear, 'roe', 'returns', `Return on equity ${se[0].v > se[1].v ? 'rose' : 'fell'} to ${a.display} in FY${se[0].fy} from ${b.display} (net income / shareholders' equity).`, [a, b]);
    }
  }
  const sc = decision && decision.trends && decision.trends.share_count;
  if (sc && isNum(sc.pct) && sc.pct !== 0 && d0 && d0.diluted_shares) {
    const a = fig(`Change in weighted diluted shares FY${sc.from_fy}-FY${sc.to_fy}`, sc.pct, F.pctS(sc.pct, 1), d0.end, src0({ accn: d0.diluted_shares.accn }), 'decision.trends.share_count.pct', { unit: 'ratio' });
    const restatedIn = ((fin && fin.basis && fin.basis.restated_years) || []).some(fy => fy >= sc.from_fy && fy <= sc.to_fy);
    // across a separation (restated years in the window) a share-count change can come from an exchange offer, not buybacks: it is not used as evidence
    if (!restatedIn) add(sc.pct < 0 ? bull : bear, 'share_count', 'shares', `The weighted diluted share count ${sc.pct < 0 ? 'fell' : 'rose'} ${F.pct(Math.abs(sc.pct), 1)} from FY${sc.from_fy} to FY${sc.to_fy}${sc.pct < 0 ? ' (each share owns more of the company)' : ' (dilution)'}.`, [a]);
  }
  if (![...bull, ...bear].some(x => x.id === 'dividend_growth_payout') && d0 && d1 && d0.dps && d1.dps && isNum(d0.dps.v) && isNum(d1.dps.v) && d1.dps.v > 0 && d0.dps.v !== d1.dps.v) {
    const a = fig(`Dividend per share FY${d0.fy}`, d0.dps.v, F.px(d0.dps.v), d0.end, src0({ accn: d0.dps.accn }), 'decision.rows[0].dps.v', { unit: 'USD/share' }), b = fig(`Dividend per share FY${d1.fy}`, d1.dps.v, F.px(d1.dps.v), d1.end, src0({ accn: d1.dps.accn }), 'decision.rows[1].dps.v', { unit: 'USD/share' });
    add(d0.dps.v > d1.dps.v ? bull : bear, 'dps', 'cash', `Dividend per share ${d0.dps.v > d1.dps.v ? 'rose' : 'fell'} to ${a.display} in FY${d0.fy} from ${b.display}.`, [a, b]);
  }
  if (h0 && h1 && isNum(h0.fcf_margin) && isNum(h1.fcf_margin) && h0.fcf_margin !== h1.fcf_margin) {
    const a = fig(`FCF margin FY${h0.fy}`, h0.fcf_margin, F.pct(h0.fcf_margin, 1), h0.end, src0(h0.sources[2] || h0.sources[0]), 'history.rows[0].fcf_margin', { unit: 'ratio' }), b = fig(`FCF margin FY${h1.fy}`, h1.fcf_margin, F.pct(h1.fcf_margin, 1), h1.end, src0(h1.sources[2] || h1.sources[0]), 'history.rows[1].fcf_margin', { unit: 'ratio' });
    add(h0.fcf_margin > h1.fcf_margin ? bull : bear, 'fcf_margin', 'cash', `Free-cash-flow margin ${h0.fcf_margin > h1.fcf_margin ? 'widened' : 'narrowed'} to ${a.display} in FY${h0.fy} from ${b.display}.`, [a, b]);
  }
  if (d0 && d0.buybacks && isNum(d0.buybacks.v) && d0.buybacks.v > 0) {
    const a = fig(`Share repurchases FY${d0.fy}`, d0.buybacks.v / 1e6, F.usdm(d0.buybacks.v / 1e6), d0.end, src0({ accn: d0.buybacks.accn }), 'decision.rows[0].buybacks.v', { unit: 'USD m', scale: 1e-6 });
    add(bull, 'buybacks', 'cash', `The company repurchased ${a.display} of its shares in FY${d0.fy} (cash-flow statement).`, [a]);
  }
  {
    const ni = (lq && lq.vs_prior_year || []).findIndex(r => r.key === 'net_income'), nr = ni >= 0 ? lq.vs_prior_year[ni] : null;
    if (nr && isNum(nr.current) && isNum(nr.prior) && nr.current !== nr.prior && nr.xbrl_check && nr.xbrl_check.status === 'MATCH' && nr.current_check && nr.current_check.status === 'MATCH') {
      const a = fig(`Net income ${lq.quarter_label}`, nr.current / 1e6, F.usdm(nr.current / 1e6), nr.current_check.period_end, { ...(lq.source || {}), accn: nr.current_check.accn, form: nr.current_check.form }, `latest_quarter.vs_prior_year[${ni}].current`, { unit: 'USD m', scale: 1e-6 }), b = fig('Net income, same quarter a year earlier', nr.prior / 1e6, F.usdm(nr.prior / 1e6), nr.xbrl_check.period_end, { ...(lq.source || {}), accn: nr.xbrl_check.accn, form: nr.xbrl_check.form }, `latest_quarter.vs_prior_year[${ni}].prior`, { unit: 'USD m', scale: 1e-6 });
      add(nr.current > nr.prior ? bull : bear, 'quarter_net_income', 'quarter', `Net income was ${a.display} in ${lq.quarter_label} against ${b.display} a year earlier (both checked against the 10-Q XBRL).`, [a, b]);
    }
  }
  if (d0 && d0.shareholder_return_fcf && isNum(d0.shareholder_return_fcf.v) && d0.shareholder_return_fcf.v > 1) { // only the bear side: paying out most of the year's cash is not evidence for
    const a = fig(`Dividends + buybacks as a share of free cash flow FY${d0.fy}`, d0.shareholder_return_fcf.v, F.pct(d0.shareholder_return_fcf.v, 0), d0.end, src0({ accn: d0.shareholder_return_fcf.accn }), 'decision.rows[0].shareholder_return_fcf.v', { unit: 'ratio' });
    add(bear, 'returns_vs_fcf', 'cash', d0.shareholder_return_fcf.v < 1 ? `Dividends and buybacks together were ${a.display} of free cash flow in FY${d0.fy}: paid out of the year's cash generation.` : `Dividends and buybacks together were ${a.display} of free cash flow in FY${d0.fy}: more than the year's cash generation.`, [a]);
  }
  {
    const gm = y => (y && y.grossProfit && y.revenue && isNum(y.grossProfit.v) && isNum(y.revenue.v) && y.revenue.v > 0 ? y.grossProfit.v / y.revenue.v : null), g0 = gm(fy0), g1 = gm(fy1);
    if (g0 != null && g1 != null && g0 !== g1) {
      const a = fig(`Gross profit FY${fy0.fy}`, fy0.grossProfit.v / 1e6, F.usdm(fy0.grossProfit.v / 1e6), fy0.end, src0(fy0.grossProfit), 'data.fin.years[0].grossProfit.v', { unit: 'USD m', scale: 1e-6 }), b = fig(`Revenue FY${fy0.fy}`, fy0.revenue.v / 1e6, F.usdm(fy0.revenue.v / 1e6), fy0.end, src0(fy0.revenue), 'data.fin.years[0].revenue.v', { unit: 'USD m', scale: 1e-6 }), c = fig(`Gross profit FY${fy1.fy}`, fy1.grossProfit.v / 1e6, F.usdm(fy1.grossProfit.v / 1e6), fy1.end, src0(fy1.grossProfit), 'data.fin.years[1].grossProfit.v', { unit: 'USD m', scale: 1e-6 }), e = fig(`Revenue FY${fy1.fy}`, fy1.revenue.v / 1e6, F.usdm(fy1.revenue.v / 1e6), fy1.end, src0(fy1.revenue), 'data.fin.years[1].revenue.v', { unit: 'USD m', scale: 1e-6 });
      add(g0 > g1 ? bull : bear, 'gross_margin', 'margin', `Gross margin ${g0 > g1 ? 'widened' : 'narrowed'} to ${F.pct(g0, 1)} in FY${fy0.fy} from ${F.pct(g1, 1)} (gross profit / revenue, both filed).`, [a, b, c, e]);
    }
  }
  // valuation against the peer median: an [E] line (the median is a screen output); cheaper than the median is evidence for, dearer is evidence against
  const ps = val && val.peer_stats, reit = fin && Number(fin.sic) === 6798;
  for (const [k, tk, lab] of [['pe_ratio', 'pe', 'P/E'], ['ev_to_ebitda', 'ev_ebitda', 'EV/EBITDA'], ['ev_to_revenue', 'ev_rev', 'EV/Revenue']]) {
    const st = ps && ps[k];
    if (!target || !isNum(target[tk]) || target[tk] <= 0 || !st || !isNum(st.median) || !st.n || target[tk] === st.median || (reit && k === 'pe_ratio')) continue; // P/E is not the lens for a REIT (depreciation)
    const a = fig(`${lab} (LTM), target`, target[tk], F.mult(target[tk]), priceSrc && priceSrc.asOf, priceSrc, `target.${tk}`, { unit: 'x', note: 'price from the secondary feed' }), b = fig(`${lab} peer median (${st.n} peers)`, st.median, F.mult(st.median), priceSrc && priceSrc.asOf, priceSrc, `data.val.peer_stats.${k}.median`, { unit: 'x' });
    add(target[tk] < st.median ? bull : bear, `vs_peers_${k}`, 'valuation_peers', `${lab} of ${a.display} is ${target[tk] < st.median ? 'below' : 'above'} the peer median of ${b.display} (${st.n} peers; a screen output, not a fair value).`, [a, b], { tag: 'E' });
  }
  // operating margin and revenue growth against the peer median (same peers and medians as the peer section): above is evidence for, below against
  for (const [k, tk, lab] of [['operating_margin_pct', 'op_margin', 'Operating margin (LTM)'], ['revenue_growth_yoy_pct', 'rev_growth', 'Revenue growth (latest year-on-year)']]) {
    const st = ps && ps[k];
    if (!target || !isNum(target[tk]) || !st || !isNum(st.median) || !st.n || target[tk] * 100 === st.median) continue;
    const a = fig(`${lab}, target`, target[tk], F.pct(target[tk], 1), priceSrc && priceSrc.asOf, priceSrc, `target.${tk}`, { unit: 'ratio' }), b = fig(`${lab}, peer median (${st.n} peers)`, st.median, st.median.toFixed(1) + '%', priceSrc && priceSrc.asOf, priceSrc, `data.val.peer_stats.${k}.median`, { unit: 'percent' });
    const above = target[tk] * 100 > st.median;
    add(above ? bull : bear, `vs_peers_${k}`, 'valuation_peers', `${lab} of ${a.display} is ${above ? 'above' : 'below'} the peer median of ${b.display} (${st.n} peers).`, [a, b], { tag: 'E' });
  }
  // the fail check: a point with no linked number, no source or no path to the number in the memo is rejected, never shown
  const okPoint = it => Array.isArray(it.figures) && it.figures.length > 0 && it.figures.every(f => isNum(f.value) && f.path && (f.source || f.as_of)) && /\d/.test(it.text);
  for (const list of [bull, bear]) for (let i = list.length - 1; i >= 0; i--) { if (!list[i].tag) list[i].tag = list[i].kind === 'valuation' || list[i].kind === 'valuation_peers' ? 'E' : 'F'; if (!okPoint(list[i])) list.splice(i, 1); }
  return {
    bull, bear,
    basis: 'Evidence only, built by sign rules from the tables in this memo: each line is a filed or computed figure with its as-of date and source; none is a forecast, price target or recommendation. The thesis sentence is left to the analyst.',
    rules: ['revenue grew / shrank', 'a segment or area added to / subtracted from total growth (the two largest each way)', 'operating margin wider / narrower than the year before', 'free cash flow at or above / below net income', 'total debt fell / rose', 'dividend per share grew / fell (with dividends as a share of free cash flow)', 'a litigation reconciling item in the latest release', 'GAAP EPS above / below the year-ago quarter', 'a product in the 10-K\'s exclusivity passages whose revenue fell', 'company history against the growth the price implies (only outside the whole discount-rate range)', 'materiality floors: a line under 0.25 pp of total growth, or a debt change under 2% of total debt, is not evidence', 'REITs: P/E and FCF-to-net-income lines are not used (depreciation distorts both)', 'net income and diluted EPS up / down', 'sales in the latest quarter up / down on the year-ago quarter (checked against the 10-Q)', 'ROIC (ROE for banks) up / down', 'diluted share count down / up', 'dividend per share up / down', 'P/E, EV/EBITDA and EV/Revenue below / above the peer median', 'free-cash-flow margin wider / narrower', 'share repurchases made', 'quarterly net income up / down on the year-ago quarter (checked against the 10-Q)', 'dividends + buybacks above free cash flow (evidence against only)', 'gross margin wider / narrower', 'operating margin and revenue growth above / below the peer median'],
  };
}
// R5 fail check, used by tests and the goal audit: a thesis point must carry at least one number with its path in the memo and a source
function pointProblems(it) { const p = []; if (!it || !Array.isArray(it.figures) || !it.figures.length) p.push('no linked number'); else for (const f of it.figures) { if (!isNum(f.value)) p.push('figure without a value: ' + f.label); if (!f.path) p.push('figure without a memo path: ' + f.label); if (!f.source && !f.as_of) p.push('figure without a source or date: ' + f.label); } if (!it || !/\d/.test(it.text || '')) p.push('text shows no number'); if (!it || !['F', 'E', 'O'].includes(it.tag)) p.push('no [F]/[E]/[O] tag'); return p; }
module.exports = { buildCases, pointProblems };
