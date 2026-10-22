'use strict';
// The company's own history, from its filings, and shareholder yield. Pure functions over the fiscal-year cells of the financials module
// ({ v, accn, form, filed, end, tag }). Every figure here is a filed number or arithmetic on filed numbers with the formula stated; nothing is
// estimated, defaulted or taken from an industry average. What cannot be computed is returned with the reason, never filled.
const { DEFS: TERMS } = require('./terms');
const pct = (x, d = 1) => (x == null ? 'n/a' : (x * 100).toFixed(d) + '%');
const val = c => (c && c.v != null && isFinite(c.v) ? c.v : null);
const refs = (...cells) => cells.filter(c => c && c.accn).map(c => ({ accn: c.accn, form: c.form || null, filed: c.filed || null, end: c.end || null, tag: c.tag || null }));

// years: fiscal years, newest first, each { fy, end, revenue, operatingIncome, netIncome, ocf, capex, fcf }
function buildHistory(years, basis = null) {
  const brk = new Set(((basis && basis.breaks) || []).map(b => b.newer)), per = (basis && basis.per_year) || {};
  const breakBetween = (newer, older) => [...brk].some(n => n <= newer && n > older);
  const ys = (years || []).filter(y => y && y.fy != null).slice().sort((a, b) => b.fy - a.fy);
  const byFy = new Map(ys.map(y => [y.fy, y]));
  const rows = ys.map(y => {
    const prev = byFy.get(y.fy - 1);
    const rev = val(y.revenue), oi = val(y.operatingIncome), fcf = val(y.fcf), ni = val(y.netIncome);
    return {
      fy: y.fy, end: y.end,
      revenue: rev, growth: rev != null && prev && val(prev.revenue) > 0 && !brk.has(y.fy) ? rev / val(prev.revenue) - 1 : null,
      growth_note: brk.has(y.fy) && prev ? `not comparable: FY${y.fy - 1} revenue is on a different basis (no 10-K reports both years with these figures; a later 10-K restated FY${y.fy})` : null,
      op_margin: rev > 0 && oi != null && !(per[y.fy] && per[y.fy].mixed) ? oi / rev : null, fcf_margin: rev > 0 && fcf != null && !(per[y.fy] && per[y.fy].mixed) ? fcf / rev : null,
      fcf_conversion: ni > 0 && fcf != null ? fcf / ni : null,
      mixed_note: per[y.fy] && per[y.fy].mixed ? `FY${y.fy} revenue is restated (later 10-K) while net income and cash flow are as first filed, so margins for this year are not comparable and are not shown` : null,
      restated: !!(per[y.fy] && per[y.fy].revenue && per[y.fy].revenue.restated),
      sources: refs(y.revenue, y.operatingIncome, y.fcf, y.netIncome),
      cells: { revenue: y.revenue || null, operatingIncome: y.operatingIncome || null, fcf: y.fcf || null, netIncome: y.netIncome || null },
    };
  });
  const cagr = n => {
    const top = ys[0];
    if (!top) return { years: n, v: null, why: 'no fiscal year with tagged revenue' };
    const from = byFy.get(top.fy - n);
    if (!from || !(val(from.revenue) > 0) || !(val(top.revenue) > 0)) return { years: n, v: null, why: `revenue is not tagged for both FY${top.fy} and FY${top.fy - n}` };
    if (breakBetween(top.fy, from.fy)) return { years: n, v: null, why: `FY${from.fy} revenue is on a different basis from FY${top.fy} (a later 10-K restated the years after it), so a ${n}-year growth rate would mix two bases` };
    const v = Math.pow(val(top.revenue) / val(from.revenue), 1 / n) - 1;
    return { years: n, v, from_fy: from.fy, to_fy: top.fy, formula: `(revenue FY${top.fy} / revenue FY${from.fy})^(1/${n}) - 1`, sources: refs(top.revenue, from.revenue), cells: { to: top.revenue, from: from.revenue } };
  };
  const latest = rows[0] || null;
  return {
    available: rows.length > 0, rows, cagr3: cagr(3), cagr5: cagr(5), basis_note: basis && basis.breaks && basis.breaks.length ? `Revenue before FY${Math.min(...basis.breaks.map(b => b.newer))} is on a different basis: no 10-K reports it together with the restated later years (${basis.note || 'restated history'}). Growth across that point and multi-year growth rates that span it are not computed.` : null,
    label: 'Historical, from the company\'s filings; not a forecast',
    notes: [
      'Revenue growth = revenue / prior-year revenue - 1. CAGR = (revenue now / revenue N years ago)^(1/N) - 1.',
      'Operating margin = operating income / revenue. FCF margin = (operating cash flow - capital expenditure) / revenue. FCF conversion = FCF / net income (shown only where net income is positive).',
    ],
    latest,
  };
}

// Shareholder yield = (dividends paid + net share repurchases + change in total debt (borrowing is negative)) / market cap. Terms are defined once in terms.js.
//   net repurchases = repurchases - cash received from issuing shares, when the issuer tags the issuance (otherwise gross repurchases, stated as such)
//   change in total debt (borrowing is negative) = total debt at the prior fiscal year-end - total debt at this year-end
//   market cap = today's price x cover-page shares (the same for every year, so the years are comparable with each other)
// years: newest first, each { fy, end, dividends, buybacks, stockIssued, fcf, netIncome, bal:{debt} }; mcapUsd in dollars.
function buildYield(years, mcapUsd) {
  const ys = (years || []).filter(y => y && y.fy != null).slice().sort((a, b) => b.fy - a.fy);
  const byFy = new Map(ys.map(y => [y.fy, y]));
  const rows = [];
  for (const y of ys.slice(0, 3)) {
    const prior = byFy.get(y.fy - 1);
    const div = val(y.dividends), bb = val(y.buybacks), iss = val(y.stockIssued);
    const debt = y.bal && y.bal.debt, debtPrior = prior && prior.bal && prior.bal.debt;
    const paydown = val(debt) != null && val(debtPrior) != null ? val(debtPrior) - val(debt) : null;
    const netBb = bb != null ? bb - (iss == null ? 0 : iss) : null;
    const missing = [];
    if (div == null) missing.push('dividends paid');
    if (netBb == null) missing.push('share repurchases');
    if (paydown == null) missing.push('total debt at both year-ends');
    // dividends or repurchases genuinely absent for an issuer that does not pay them are not "missing": the module leaves the cell null and says so
    const parts = [div, netBb, paydown];
    const complete = parts.every(p => p != null);
    const total = complete ? parts.reduce((a, b) => a + b, 0) : null;
    rows.push({
      fy: y.fy, end: y.end, dividends: div, repurchases: bb, stock_issued: iss, issuance_tagged: iss != null, net_repurchases: netBb, debt: val(debt), debt_prior: val(debtPrior), debt_change: paydown,
      total, yield: total != null && mcapUsd > 0 ? total / mcapUsd : null,
      fcf: val(y.fcf), fcf_yield: val(y.fcf) != null && mcapUsd > 0 ? val(y.fcf) / mcapUsd : null,
      fcf_conversion: val(y.netIncome) > 0 && val(y.fcf) != null ? val(y.fcf) / val(y.netIncome) : null,
      missing: missing.length ? missing : null,
      sources: refs(y.dividends, y.buybacks, y.stockIssued, debt, debtPrior, y.fcf, y.netIncome),
      cells: { dividends: y.dividends || null, buybacks: y.buybacks || null, stockIssued: y.stockIssued || null, debt: debt || null, debtPrior: debtPrior || null, fcf: y.fcf || null, netIncome: y.netIncome || null },
    });
  }
  return {
    available: rows.length > 0 && mcapUsd > 0, market_cap: mcapUsd > 0 ? mcapUsd : null, rows,
    label: 'Shareholder yield',
    formula: 'shareholder yield = (dividends paid + net share repurchases + change in total debt (borrowing is negative)) / market cap',
    notes: [
      TERMS.net_repurchases,
      TERMS.debt_change,
      'Market cap is today\'s price x cover-page shares for every year, so the years compare with each other; it is not the market cap at each year-end.',
      'FCF yield = FCF / market cap. FCF conversion = FCF / net income (net income positive only).',
    ],
  };
}

module.exports = { buildHistory, buildYield, pct };
