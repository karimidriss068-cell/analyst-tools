'use strict';
// Plausibility checks on extracted figures. Pure functions, no I/O.
// severity 'suppress': the figure is almost certainly a wrong tag, unit or period -> the memo shows "flagged" instead of the number.
// severity 'review'  : an unusual but possibly genuine change -> the number is shown with a flag and the reason.
const DAY = 86400000;
const days = c => (c && c.start && c.end ? (Date.parse(c.end) - Date.parse(c.start)) / DAY : null);
// SIC groups where R&D is a core cost: pharma/biotech/devices, semis, software/services, computers, instruments
const RD_HEAVY = s => { const n = Number(s); return [2833, 2834, 2835, 2836, 3674, 3841, 3845, 3571, 3572, 3576, 3661, 3663, 3669, 7370, 7371, 7372, 7373, 7374, 8731].includes(n); };
const JUMP_LINES = [['revenue', 'revenue', 0.40], ['operatingIncome', 'operating income', 0.60], ['netIncome', 'net income', 0.60], ['pretax', 'pre-tax income', 0.60], ['ocf', 'operating cash flow', 0.60], ['capex', 'capex', 0.75], ['rd', 'R&D', 0.60], ['dividends', 'dividends paid', 0.40], ['buybacks', 'share repurchases', 2.0]];

function checkPlausibility({ years = [], ltm = {}, sic = null, financial = false }) {
  const flags = new Map();
  const put = (key, f) => { if (!flags.has(key) || (f.severity === 'suppress' && flags.get(key).severity !== 'suppress')) flags.set(key, f); };
  const pct = x => (x * 100).toFixed(0) + '%';
  years.forEach((y, i) => {
    const P = `fy${y.fy}`;
    // 1. R&D as % of revenue
    if (y.rd && y.revenue && y.revenue.v > 0 && !financial) {
      const r = y.rd.v / y.revenue.v;
      if (r > 0.6) put(`${P}.rd`, { severity: 'suppress', rule: 'rd_pct_revenue_max', value: y.rd.v, reason: `R&D is ${pct(r)} of revenue, above the 60% ceiling: likely a wrong tag or period.` });
      else if (RD_HEAVY(sic) && r < 0.01) put(`${P}.rd`, { severity: 'suppress', rule: 'rd_pct_revenue_min', value: y.rd.v, reason: `R&D is ${(r * 100).toFixed(2)}% of revenue for an R&D-intensive industry (SIC ${sic}): likely a partial tag (e.g. only the acquired in-process R&D line), so R&D is not shown.` });
    }
    // 2. units / period: an annual cell must cover ~1 fiscal year
    for (const k of ['revenue', 'operatingIncome', 'netIncome', 'pretax', 'ocf', 'capex', 'rd', 'dividends', 'buybacks']) {
      const c = y[k]; const d = days(c);
      if (c && d != null && (d < 340 || d > 380)) put(`${P}.${k}`, { severity: 'suppress', rule: 'period_length', value: c.v, reason: `Period mismatch: the value covers ${Math.round(d)} days (${c.start} to ${c.end}), not a fiscal year.` });
    }
    // 3. units: EPS x diluted shares should be within 25% of net income
    if (y.eps && y.netIncome && y.dilShares && y.dilShares.v > 0 && y.netIncome.v > 0 && y.eps.v > 0) {
      const implied = y.eps.v * y.dilShares.v, ratio = implied / y.netIncome.v;
      if (ratio < 0.75 || ratio > 1.33) put(`${P}.eps`, { severity: 'suppress', rule: 'eps_units', value: y.eps.v, reason: `Unit mismatch: EPS x diluted shares = ${(implied / 1e6).toFixed(0)}m vs net income ${(y.netIncome.v / 1e6).toFixed(0)}m (ratio ${ratio.toFixed(2)}): EPS, share count or net income is in the wrong unit or period.` });
    }
    // 3b. dividends per share vs dividends paid / diluted shares: a unit/period/class mismatch shows up as a large gap
    if (y.dps && y.dps.implied_check > 0 && y.dps.v > 0) {
      const r = y.dps.v / y.dps.implied_check;
      if (r < 0.5 || r > 2) put(`${P}.dps`, { severity: 'suppress', rule: 'dps_vs_implied', value: y.dps.v, reason: `Dividend per share ${y.dps.v} is ${r.toFixed(2)}x the amount implied by dividends paid / diluted shares (${y.dps.implied_check.toFixed(2)}): wrong tag, class or period.` });
    }
    // 4. sudden YoY jumps
    const prev = years[i + 1];
    if (prev) for (const [k, lab, th] of JUMP_LINES) {
      const a = y[k], b = prev[k];
      if (!a || !b || !(b.v > 0) || !(a.v > 0)) continue;
      const ch = a.v / b.v - 1;
      if (Math.abs(ch) > th) put(`${P}.${k}`, { severity: 'review', rule: 'yoy_jump', value: a.v, reason: `${lab[0].toUpperCase() + lab.slice(1)} changed ${ch >= 0 ? '+' : ''}${pct(ch)} vs FY${prev.fy} (threshold ${pct(th)}): confirm in the filing that this is a real change and not a tag or one-off effect.` });
    }
  });
  // LTM block: R&D ratio and basis mismatch
  const rev = ltm.revenue, rd = ltm.rd;
  if (rd && rev && rev.v > 0 && !financial) {
    const r = rd.v / rev.v;
    if (r > 0.6 || (RD_HEAVY(sic) && r < 0.01)) put('ltm.rd', { severity: 'suppress', rule: 'rd_pct_revenue', value: rd.v, reason: `LTM R&D is ${(r * 100).toFixed(2)}% of LTM revenue: implausible for this industry (likely a partial tag).` });
  }
  if (rev && ltm.operatingIncome && ltm.operatingIncome.periodEnd !== rev.periodEnd && !ltm.operatingIncome.derived) put('ltm.operatingIncome', { severity: 'review', rule: 'ltm_basis', value: ltm.operatingIncome.v, reason: `Operating income period end ${ltm.operatingIncome.periodEnd} differs from revenue period end ${rev.periodEnd}.` });
  return flags;
}

module.exports = { checkPlausibility, RD_HEAVY };
