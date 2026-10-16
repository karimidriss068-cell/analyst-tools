'use strict';
// Discrete-quarter figures from XBRL companyfacts (reported quarters; Q4 derived = FY - 9M YTD where possible).
const { series, annualObs, TAGS, days, near, addDays, t, DAY } = require('./xbrl');
const isQ = f => /^10-Q/.test(f || '');
const isA = f => /^10-K/.test(f || '');

function buildQuarters(obs, allowDerive) {
  const map = new Map();
  for (const o of obs) {
    if (!o.start || !(isQ(o.form) || isA(o.form))) continue;
    const d = days(o);
    if (d < 80 || d > 100) continue;
    const cur = map.get(o.end);
    if (!cur || o.filed > cur.filed) map.set(o.end, { val: o.val, start: o.start, end: o.end, form: o.form, filed: o.filed, accn: o.accn, derived: false });
  }
  if (allowDerive) {
    for (const A of annualObs(obs)) {
      if (map.has(A.end)) continue;
      const y9 = obs.filter(o => o.start && isQ(o.form) && near(o.start, A.start, 7) && days(o) >= 250 && days(o) <= 290 && t(A.end) - t(o.end) > 60 * DAY && t(A.end) - t(o.end) < 120 * DAY)
        .sort((a, b) => (a.filed < b.filed ? 1 : -1))[0];
      if (y9) map.set(A.end, { val: A.val - y9.val, start: addDays(y9.end, 1), end: A.end, form: '10-K (derived: FY less 9M YTD)', filed: A.filed, accn: A.accn, derived: true });
    }
  }
  return [...map.values()].sort((a, b) => (a.end < b.end ? 1 : -1));
}

function quarters(facts, tags, unit = 'USD', allowDerive = true) {
  let best = null;
  for (const tag of tags) {
    const q = buildQuarters(series(facts, tag, unit), allowDerive);
    if (!q.length) continue;
    if (!best || t(q[0].end) > t(best.q[0].end) + 30 * DAY) best = { tag, q };
  }
  return best;
}

const pct = (a, b) => (a == null || b == null || b === 0 ? null : Math.round((a / Math.abs(b) - (b < 0 ? -1 : 1) * 0 - 1) * 1000) / 10);
const growth = (a, b) => (a == null || b == null || b <= 0 ? null : Math.round((a / b - 1) * 1000) / 10);
const view = o => o && ({ value: o.val, period_start: o.start || null, period_end: o.end, form: o.form, filed: o.filed, accession: o.accn, derived_from_fy_minus_9m: !!o.derived });

function flowBlock(facts, tags, unit, allowDerive, asOf) {
  const b = quarters(facts, tags, unit, allowDerive);
  if (!b) return { available: false, reason: 'No discrete-quarter XBRL data found for ' + tags[0] };
  const L = b.q.find(x => !asOf || x.end <= asOf);
  if (!L) return { available: false, reason: 'No quarter ending on/before ' + asOf };
  const prior = b.q.find(x => t(L.end) - t(x.end) > 60 * DAY && t(L.end) - t(x.end) < 125 * DAY);
  const yago = b.q.find(x => near(x.end, addDays(L.end, -365), 15));
  return { available: true, tag: b.tag, latest_quarter: view(L), prior_quarter: view(prior) || null, year_ago_quarter: view(yago) || null, qoq_pct: growth(L.val, prior && prior.val), yoy_pct: growth(L.val, yago && yago.val), _L: L, _prior: prior, _yago: yago };
}

function instantBlock(facts, tags, asOf, unit = 'USD') {
  const by = new Map();
  for (const tag of tags) for (const o of series(facts, tag, unit)) {
    if (o.start || !(isQ(o.form) || isA(o.form))) continue;
    const cur = by.get(o.end);
    if (!cur || o.filed > cur.filed) by.set(o.end, { ...o, tag });
  }
  const arr = [...by.values()].sort((a, b) => (a.end < b.end ? 1 : -1));
  const L = arr.find(x => !asOf || x.end <= asOf);
  if (!L) return { available: false, reason: 'No balance-sheet cash found in XBRL' };
  const prior = arr.find(x => t(L.end) - t(x.end) > 60 * DAY && t(L.end) - t(x.end) < 125 * DAY);
  const yago = arr.find(x => near(x.end, addDays(L.end, -365), 15));
  const v = o => o && ({ value: o.val, period_end: o.end, form: o.form, filed: o.filed, accession: o.accn });
  return { available: true, tag: L.tag, latest: v(L), prior_quarter: v(prior) || null, year_ago: v(yago) || null, qoq_pct: growth(L.val, prior && prior.val), yoy_pct: growth(L.val, yago && yago.val) };
}

function keyNumbers(facts, asOf) {
  const rev = flowBlock(facts, require('./xbrl').revenueTags(facts), 'USD', true, asOf); // the element that carries total revenue for the period (lib/xbrl.js revenueLTM)
  const oi = flowBlock(facts, TAGS.operatingIncome, 'USD', true, asOf);
  const ni = flowBlock(facts, TAGS.netIncome, 'USD', true, asOf);
  let eps = flowBlock(facts, TAGS.epsDiluted, 'USD/shares', false, asOf);
  const anchorEnd = [rev, oi, ni].filter(b => b.available).map(b => b._L.end).sort().pop();
  if (eps.available && anchorEnd && eps._L.end !== anchorEnd) {
    const { _L, _prior, _yago, ...rest } = eps;
    eps = { available: false, reason: `Diluted EPS for the quarter ended ${anchorEnd} is not reported as a discrete quarter in XBRL (Q4 appears only inside full-year EPS in the 10-K), so it is not derived.`, most_recent_discrete_quarter_eps: rest.latest_quarter };
  }
  const cash = instantBlock(facts, TAGS.cash.slice(0, 2), asOf);
  const sti = instantBlock(facts, TAGS.cashPlusSTI, asOf);
  let opm = null;
  if (rev.available && oi.available) {
    const m = (o, r) => (o && r && r.val ? Math.round(o.val / r.val * 10000) / 100 : null);
    opm = { latest_pct: m(oi._L, rev._L), prior_quarter_pct: m(oi._prior, rev._prior), year_ago_pct: m(oi._yago, rev._yago), note: 'operating income / revenue for the same discrete quarters' };
  }
  const strip = b => { if (b && b._L) { const { _L, _prior, _yago, ...r } = b; return r; } return b; };
  const notes = ['Quarterly figures are the company-reported discrete quarters in XBRL; Q4 values are derived as FY minus 9-month YTD (flagged). EPS Q4 is not derived.', 'Growth % is (latest / comparison - 1); null if the comparison is missing or non-positive.'];
  return { as_of_cap: asOf || null, revenue: strip(rev), operating_income: strip(oi), net_income: strip(ni), diluted_eps: strip(eps), operating_margin: opm, cash_and_equivalents: cash, cash_and_short_term_investments: sti.available ? sti : undefined, notes };
}
module.exports = { keyNumbers };
