'use strict';
// "Decision numbers": free cash flow, payouts, dividend and buyback history, share count and net debt trends, ROIC vs cost of capital.
// Inputs are the already-sourced financials/moat module outputs; every figure keeps its formula and filing accession. Nothing is estimated.
const val = c => (c && c.v != null ? c.v : null);
const mk = (v, formula, ...refs) => (v == null || !isFinite(v) ? null : { v, formula, accn: (refs.find(r => r && r.accn) || {}).accn || null });
const ratio = (a, b) => (a != null && b != null && b > 0 ? a / b : null);

function buildDecision({ fin, moat, assumptions, capm }) {
  const years = (fin && fin.years) || [];
  const roicSeries = new Map();
  const ind = moat && (moat.indicators || []).find(i => i.key === 'roic');
  if (ind) for (const s of ind.series) if (s.v != null) roicSeries.set(s.fy, s.v);
  const base = assumptions && assumptions.scenarios && assumptions.scenarios.base;
  const prov = assumptions && assumptions.provenance && assumptions.provenance.base;
  const coc = base && base.wacc != null ? { value: base.wacc, basis: prov && prov.wacc === 'user' ? 'user' : 'placeholder', note: prov && prov.wacc === 'user' ? 'WACC you set in the assumptions.' : 'PLACEHOLDER WACC (9.0% default) - not an estimate of this company\'s cost of capital; set your own.', capm_cost_of_equity: capm && capm.ke != null ? capm.ke : null } : null;

  const rows = years.map(y => {
    const miss = [];
    const ni = val(y.netIncome), fcf = val(y.fcf), div = val(y.dividends), bb = val(y.buybacks), sh = val(y.dilShares), debt = y.bal && val(y.bal.debt), cash = y.bal && val(y.bal.cash);
    const r = { fy: y.fy, end: y.end };
    r.ni = mk(ni, 'Net income (XBRL)', y.netIncome);
    r.ocf = mk(val(y.ocf), 'Operating cash flow (XBRL)', y.ocf);
    r.capex = mk(val(y.capex), 'Capital expenditure (XBRL)', y.capex);
    r.fcf = fcf != null ? mk(fcf, 'Free cash flow = operating cash flow - capital expenditure', y.fcf || y.ocf) : null;
    r.dividends = mk(div, 'Dividends paid (cash-flow statement)', y.dividends);
    r.buybacks = mk(bb, 'Share repurchases (cash-flow statement)', y.buybacks);
    r.payout_earnings = mk(ratio(div, ni), 'Dividends paid / net income', y.dividends, y.netIncome);
    r.payout_fcf = mk(ratio(div, fcf), 'Dividends paid / free cash flow', y.dividends, y.fcf);
    r.shareholder_return_fcf = div != null && bb != null ? mk(ratio(div + bb, fcf), '(Dividends + buybacks) / free cash flow', y.dividends, y.buybacks) : null;
    // dividend per share: the issuer's own reported figure (declared / cash-paid per-share tag) wins; the derived figure is shown only when no such tag exists
    r.dps = y.dps && y.dps.v > 0 ? mk(y.dps.v, `Dividend per share as reported by the issuer (${y.dps.tag || 'XBRL per-share dividend tag'})`, y.dps) : null;
    r.dps_derived = mk(div != null && sh > 0 ? div / sh : null, 'Dividends paid / weighted diluted shares (DERIVED; not the declared per-share dividend)', y.dividends, y.dilShares);
    r.diluted_shares = mk(sh, 'Weighted-average diluted shares (XBRL)', y.dilShares);
    r.debt = mk(debt, 'Total debt (XBRL)', y.bal && y.bal.debt);
    r.cash = mk(cash, 'Cash & short-term investments (XBRL)', y.bal && y.bal.cash);
    r.net_debt = debt != null && cash != null ? mk(debt - cash, 'Net debt = total debt - cash & short-term investments', y.bal.debt) : null;
    const roic = roicSeries.get(y.fy);
    r.roic = roic != null ? { v: roic, formula: 'ROIC = operating income x (1 - tax rate) / (equity + debt - cash)', accn: (y.netIncome || {}).accn || null } : null;
    r.roic_spread = roic != null && coc ? { v: roic - coc.value, formula: `ROIC - cost of capital (${coc.basis} ${(coc.value * 100).toFixed(1)}%)`, accn: null } : null;
    for (const k of ['fcf', 'payout_earnings', 'payout_fcf', 'net_debt', 'roic']) if (!r[k]) miss.push(k);
    r.missing = miss;
    return r;
  });

  const trends = {};
  const withSh = rows.filter(r => r.diluted_shares);
  if (withSh.length >= 2) {
    const a = withSh[0], b = withSh[withSh.length - 1];
    trends.share_count = { from_fy: b.fy, to_fy: a.fy, pct: a.diluted_shares.v / b.diluted_shares.v - 1, formula: 'Latest / earliest weighted diluted shares - 1' };
  }
  const withND = rows.filter(r => r.net_debt);
  if (withND.length >= 2) {
    const a = withND[0], b = withND[withND.length - 1];
    trends.net_debt = { from_fy: b.fy, to_fy: a.fy, change: a.net_debt.v - b.net_debt.v, formula: 'Latest net debt - earliest net debt' };
  }
  const divRows = rows.filter(r => r.dividends && r.dividends.v > 0).sort((x, y) => x.fy - y.fy);
  if (divRows.length >= 2) {
    const n = divRows.length - 1;
    trends.dividend_growth = { from_fy: divRows[0].fy, to_fy: divRows[n].fy, cagr: Math.pow(divRows[n].dividends.v / divRows[0].dividends.v, 1 / (divRows[n].fy - divRows[0].fy)) - 1, formula: 'CAGR of total cash dividends paid (not per share)' };
  }
  return { rows, trends, cost_of_capital: coc, note: 'Computed from the financial-statement module; each figure lists its formula. Dividend per share is derived from cash paid / weighted diluted shares, not the declared rate.' };
}

module.exports = { buildDecision };
