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

function buildCases({ history, shareholder_yield: sy, scorecard, moat, latest_quarter: lq, reverse_summary: rs, srcOf, entityName, priceSrc }) {
  const bull = [], bear = [];
  const add = (list, id, kind, text, figures, extra = {}) => { if (figures.length && figures.every(f => isNum(f.value))) list.push({ id, kind, text, figures, ...extra }); };
  const h0 = history && history.available && history.rows[0], h1 = history && history.available && history.rows[1];
  const src0 = ref => srcFromRef(ref, srcOf);

  // ---- revenue growth (history table)
  if (h0 && isNum(h0.growth)) {
    const rev = fig(`Revenue FY${h0.fy}`, h0.revenue / 1e6, F.usdm(h0.revenue / 1e6), h0.end, src0(h0.sources[0]), 'history.rows[0].revenue', { unit: 'USD m', scale: 1e-6 });
    const gr = fig(`Revenue growth FY${h0.fy}`, h0.growth, F.pctS(h0.growth, 1), h0.end, src0(h0.sources[0]), 'history.rows[0].growth', { unit: 'ratio' });
    (h0.growth > 0 ? bull : bear).push({ id: 'revenue_growth', kind: 'growth', text: `Revenue ${h0.growth > 0 ? 'grew' : 'fell'} ${F.pct(Math.abs(h0.growth), 1)} in FY${h0.fy} to ${rev.display}.`, figures: [rev, gr] });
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
    const ups = rows.filter(x => x.r.contribution_pp > 0).sort((a, b) => b.r.contribution_pp - a.r.contribution_pp).slice(0, 2);
    const downs = rows.filter(x => x.r.contribution_pp < 0).sort((a, b) => a.r.contribution_pp - b.r.contribution_pp).slice(0, 2);
    ups.forEach((x, k) => add(bull, `driver_up_${k}`, 'driver', `${x.r.label} added ${(x.r.contribution_pp * 100).toFixed(2)} pp of the ${(gt.total_growth * 100).toFixed(2)}% total revenue growth in ${fy} (revenue ${F.usdm(x.r.current / 1e6)}, ${F.pctS(x.r.growth, 1)}).`, mk(x)));
    downs.forEach((x, k) => add(bear, `driver_down_${k}`, 'driver', `${x.r.label} took ${Math.abs(x.r.contribution_pp * 100).toFixed(2)} pp off total revenue growth in ${fy} (revenue ${F.usdm(x.r.current / 1e6)}, ${F.pctS(x.r.growth, 1)}).`, mk(x)));
  }
  // ---- margins and cash conversion (history table)
  if (h0 && h1 && isNum(h0.op_margin) && isNum(h1.op_margin) && h0.op_margin !== h1.op_margin) {
    const a = fig(`Operating margin FY${h0.fy}`, h0.op_margin, F.pct(h0.op_margin, 1), h0.end, src0(h0.sources[1] || h0.sources[0]), 'history.rows[0].op_margin', { unit: 'ratio' }), b = fig(`Operating margin FY${h1.fy}`, h1.op_margin, F.pct(h1.op_margin, 1), h1.end, src0(h1.sources[1] || h1.sources[0]), 'history.rows[1].op_margin', { unit: 'ratio' });
    (h0.op_margin > h1.op_margin ? bull : bear).push({ id: 'margin', kind: 'margin', text: `Operating margin ${h0.op_margin > h1.op_margin ? 'widened' : 'narrowed'} to ${a.display} in FY${h0.fy} from ${b.display} in FY${h1.fy}.`, figures: [a, b] });
  }
  if (h0 && isNum(h0.fcf_conversion)) {
    const c = fig(`FCF conversion FY${h0.fy} (FCF / net income)`, h0.fcf_conversion, F.mult(h0.fcf_conversion, 2), h0.end, src0(h0.sources[2] || h0.sources[0]), 'history.rows[0].fcf_conversion', { unit: 'x' });
    (h0.fcf_conversion >= 1 ? bull : bear).push({ id: 'cash_conversion', kind: 'cash', text: `Free cash flow was ${c.display} of net income in FY${h0.fy} (${h0.fcf_conversion >= 1 ? 'at or above' : 'below'} 1.0x).`, figures: [c] });
  }
  // ---- shareholder yield and net borrowing
  const y0 = sy && sy.available && sy.rows[0];
  if (y0) {
    if (isNum(y0.debt_change) && y0.debt_change !== 0) {
      const d = fig(`Change in total debt (borrowing is negative) FY${y0.fy}`, y0.debt_change / 1e6, F.usdm(y0.debt_change / 1e6), y0.end, src0(y0.sources.find(s => /debt|Debt|Borrow/i.test(s.tag || '')) || y0.sources[0]), 'shareholder_yield.rows[0].debt_change', { unit: 'USD m', scale: 1e-6 });
      (y0.debt_change > 0 ? bull : bear).push({ id: 'debt', kind: 'balance_sheet', text: y0.debt_change > 0 ? `Total debt fell ${F.usdm(y0.debt_change / 1e6)} in FY${y0.fy}.` : `Total debt rose ${F.usdm(-y0.debt_change / 1e6)} in FY${y0.fy} (net borrowing).`, figures: [d] });
    }
  }
  // ---- dividend per share growth and payout, from the capital allocation scorecard (same terms and sources as that table)
  const s0 = scorecard && scorecard.available && scorecard.rows[0];
  if (s0 && isNum(s0.dps_growth) && isNum(s0.payout) && isNum(s0.dps) && s0.dps_growth !== 0) {
    const sd = srcFromRef(s0.cells.dps, srcOf), sf = srcFromRef(s0.cells.fcf || s0.cells.dividends, srcOf);
    const d = fig(`Dividend per share FY${s0.fy}`, s0.dps, F.px(s0.dps), s0.end, sd, 'scorecard.rows[0].dps', { unit: 'USD/share' }), g = fig(`Dividend per share growth FY${s0.fy}`, s0.dps_growth, F.pctS(s0.dps_growth, 1), s0.end, sd, 'scorecard.rows[0].dps_growth', { unit: 'ratio' }), p = fig(`Dividends as a share of free cash flow FY${s0.fy}`, s0.payout, F.pct(s0.payout, 0), s0.end, sf, 'scorecard.rows[0].payout', { unit: 'ratio' });
    (s0.dps_growth > 0 ? bull : bear).push({ id: 'dividend_growth_payout', kind: 'cash', text: `Dividend per share ${s0.dps_growth > 0 ? 'grew' : 'fell'} ${F.pct(Math.abs(s0.dps_growth), 1)} to ${d.display} in FY${s0.fy}; dividends were ${p.display} of free cash flow.`, figures: [d, g, p] });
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
    if (history.cagr3.v >= rs.impliedGrowthLow) add(bull, 'reverse_dcf_low', 'valuation', `The company's own ${history.cagr3.years}-year revenue CAGR (${c3.display}) is at or above the lowest growth the price implies (${lo.display}, at the lowest discount rate in the range). This compares history with the price; it is not a forecast.`, [c3, lo]);
    if (history.cagr3.v < rs.impliedGrowthHigh) add(bear, 'reverse_dcf_high', 'valuation', `The company's own ${history.cagr3.years}-year revenue CAGR (${c3.display}) is below the highest growth the price implies (${hi.display}, at the highest discount rate in the range). This compares history with the price; it is not a forecast.`, [c3, hi]);
  }
  return {
    bull, bear,
    basis: 'Evidence only, built by sign rules from the tables in this memo: each line is a filed or computed figure with its as-of date and source; none is a forecast, price target or recommendation. The thesis sentence is left to the analyst.',
    rules: ['revenue grew / shrank', 'a segment or area added to / subtracted from total growth (the two largest each way)', 'operating margin wider / narrower than the year before', 'free cash flow at or above / below net income', 'total debt fell / rose', 'dividend per share grew / fell (with dividends as a share of free cash flow)', 'a litigation reconciling item in the latest release', 'GAAP EPS above / below the year-ago quarter', 'a product in the 10-K\'s exclusivity passages whose revenue fell', 'company history against the growth the price implies'],
  };
}
module.exports = { buildCases };
