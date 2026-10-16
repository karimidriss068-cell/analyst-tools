'use strict';
// Last N fiscal years of key figures from XBRL 10-K data (as reported). Missing figures are null with a reason.
const { series, annualObs, TAGS, SIC_FINANCIAL } = require('./xbrl');

function byEnd(facts, tags, unit = 'USD') {
  const m = new Map();
  for (const tag of tags) {
    for (const o of annualObs(series(facts, tag, unit))) if (!m.has(o.end)) m.set(o.end, { ...o, tag });
  }
  return m;
}
const r1 = x => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
const mm = x => (x == null ? null : Math.round(x / 1e5) / 10); // USD -> USD millions, 1 decimal

function annualTable(facts, sic, n = 4) {
  const financial = SIC_FINANCIAL(sic);
  const ni = byEnd(facts, TAGS.netIncome);
  const rev = byEnd(facts, require('./xbrl').revenueTags(facts)); // the element that carries total revenue (lib/xbrl.js revenueLTM)
  const oi = byEnd(facts, TAGS.operatingIncome);
  const da = byEnd(facts, TAGS.da);
  const eps = byEnd(facts, TAGS.epsDiluted, 'USD/shares');
  const ends = [...new Set([...ni.keys(), ...rev.keys()])].sort().reverse().slice(0, n);
  const why = {};
  const years = ends.map(end => {
    const R = financial ? null : rev.get(end), O = oi.get(end), D = da.get(end), N = ni.get(end), E = eps.get(end);
    const revV = R ? R.val : null;
    const ebitda = !financial && O && D ? O.val + D.val : null;
    const pm = x => (x != null && revV > 0 ? r1(x / revV * 100) : null);
    return {
      fiscal_year_end: end, fiscal_year: Number(end.slice(0, 4)) - (Number(end.slice(5, 7)) <= 1 && Number(end.slice(8)) < 10 ? 1 : 0),
      revenue_usd_m: mm(revV), operating_income_usd_m: mm(O && O.val), da_usd_m: mm(D && D.val), ebitda_usd_m: mm(ebitda), net_income_usd_m: mm(N && N.val), diluted_eps: E ? Math.round(E.val * 100) / 100 : null,
      operating_margin_pct: pm(O && O.val), ebitda_margin_pct: pm(ebitda), net_margin_pct: pm(N && N.val),
      source: N || R || O ? { form: (N || R || O).form, filed: (N || R || O).filed, accession: (N || R || O).accn, tags: { revenue: R && R.tag, operating_income: O && O.tag, da: D && D.tag, net_income: N && N.tag, eps: E && E.tag } } : null,
    };
  });
  if (!years.length) why.all = 'No annual (10-K) XBRL data found.';
  if (financial) { why.revenue = 'Banks/insurers: revenue definitions vary in XBRL, so revenue, EBITDA and margins are not computed.'; why.ebitda = why.revenue; }
  else {
    if (years.length && years.every(y => y.operating_income_usd_m == null)) why.operating_income = 'OperatingIncomeLoss is not reported in XBRL for this company.';
    if (years.length && years.some(y => y.ebitda_usd_m == null) && !why.operating_income) why.ebitda = 'EBITDA = operating income + D&A; null for years where either tag is missing in XBRL.';
    if (years.length && years.every(y => y.revenue_usd_m == null)) why.revenue = 'No revenue tag found in XBRL.';
  }
  const cagr = (a, b, yrs) => (a != null && b != null && a > 0 && b > 0 && yrs > 0 ? r1((Math.pow(a / b, 1 / yrs) - 1) * 100) : null);
  const first = years[0], last = years[years.length - 1];
  const rc = first && last && years.length > 1 ? cagr(first.revenue_usd_m, last.revenue_usd_m, years.length - 1) : null;
  return { years, financial_company: financial, revenue_cagr_pct: rc, not_available: why, units: 'USD millions except EPS (USD per diluted share); fiscal years as reported in 10-K XBRL' };
}
module.exports = { annualTable };
