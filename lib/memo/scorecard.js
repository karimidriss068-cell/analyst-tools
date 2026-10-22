'use strict';
// Capital allocation scorecard: where free cash flow went, five fiscal years, from the filings. Pure functions over filed fiscal-year cells
// ({ v, accn, form, filed, end, tag }); every figure is a filed number or arithmetic on filed numbers with the formula stated. A figure the
// issuer does not tag is "not given" with the reason; a missing figure is never treated as zero.
const { DEFS } = require('./terms');
const val = c => (c && c.v != null && isFinite(c.v) ? c.v : null);

// years: hist_years, newest first (needs one older year for the net-debt and share-count changes)
// acq: management capital_allocation rows [{ fy, acquisitions }]
function buildScorecard(years, acq, n = 5) {
  const ys = (years || []).filter(y => y && y.fy != null).slice().sort((a, b) => b.fy - a.fy);
  const byFy = new Map(ys.map(y => [y.fy, y]));
  const acqBy = new Map((acq || []).map(r => [r.fy, r.acquisitions]));
  const rows = ys.slice(0, n).map(y => {
    const prev = byFy.get(y.fy - 1);
    const fcf = val(y.fcf), div = val(y.dividends), bb = val(y.buybacks), iss = val(y.stockIssued), ac = val(acqBy.get(y.fy));
    const netBb = bb != null ? bb - (iss == null ? 0 : iss) : null;
    const uses = div != null && netBb != null && ac != null ? div + netBb + ac : null;
    const debtNow = val(y.bal && y.bal.debt), debtPrev = prev ? val(prev.bal && prev.bal.debt) : null;
    const sh = val(y.dilShares), shPrev = prev ? val(prev.dilShares) : null;
    const why = {};
    if (fcf == null) why.fcf = 'operating cash flow or capital expenditure not tagged';
    if (div == null) why.dividends = 'dividends paid not tagged';
    if (bb == null) why.net_buybacks = 'share repurchases not tagged';
    if (ac == null) why.acquisitions = 'cash paid for acquisitions (net of cash acquired) not tagged for this year; not assumed to be zero';
    if (debtNow == null || debtPrev == null) why.debt_change = debtNow == null ? 'total debt not tagged at this year-end' : 'total debt not tagged at the prior year-end';
    if (val(y.bal && y.bal.cash) == null) why.cash = 'cash and securities not tagged';
    if (sh == null || shPrev == null) why.shares_change = sh == null ? 'weighted diluted shares not tagged' : 'weighted diluted shares not tagged for the prior year';
    if (val(y.dps) == null) why.dps = 'dividends per share not tagged';
    if (val(y.dps) == null || !prev || !(val(prev.dps) > 0)) why.dps_growth = val(y.dps) == null ? 'dividends per share not tagged' : 'dividends per share not tagged for the prior year';
    if (!(fcf > 0) || div == null) why.payout = fcf != null && !(fcf > 0) ? 'free cash flow is not positive' : 'free cash flow or dividends missing';
    return {
      fy: y.fy, end: y.end,
      fcf, dividends: div, net_buybacks: netBb, buybacks_gross_only: bb != null && iss == null, acquisitions: ac,
      uses, fcf_after_uses: fcf != null && uses != null ? fcf - uses : null,
      cash: val(y.bal && y.bal.cash), debt_change: debtNow != null && debtPrev != null ? debtPrev - debtNow : null,
      shares: sh, shares_change: sh != null && shPrev > 0 ? sh / shPrev - 1 : null,
      dps: val(y.dps), dps_growth: val(y.dps) != null && prev && val(prev.dps) > 0 ? val(y.dps) / val(prev.dps) - 1 : null, payout: fcf > 0 && div != null ? div / fcf : null,
      why,
      cells: { fcf: y.fcf || null, dividends: y.dividends || null, buybacks: y.buybacks || null, stockIssued: y.stockIssued || null, acquisitions: acqBy.get(y.fy) || null, cash: (y.bal && y.bal.cash) || null, debt: (y.bal && y.bal.debt) || null, debtPrior: (prev && prev.bal && prev.bal.debt) || null, cashPrior: (prev && prev.bal && prev.bal.cash) || null, shares: y.dilShares || null, sharesPrior: (prev && prev.dilShares) || null, dps: y.dps || null },
    };
  });
  return {
    available: rows.length > 0, rows,
    formulas: {
      net_buybacks: DEFS.net_repurchases,
      fcf: DEFS.fcf,
      uses: 'dividends + net buybacks + acquisitions (shown only when all three are tagged)',
      fcf_after_uses: 'free cash flow - (dividends + net buybacks + acquisitions)',
      debt_change: DEFS.debt_change,
      shares_change: 'weighted diluted shares / prior-year weighted diluted shares - 1',
      payout: 'dividends paid / free cash flow',
      dps_growth: 'dividends per share / prior-year dividends per share - 1',
    },
  };
}
module.exports = { buildScorecard };
