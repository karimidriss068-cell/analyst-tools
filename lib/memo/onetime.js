'use strict';
// One-time items inside the LTM figures, read from the inline XBRL of the filing the LTM figures end with (the latest 10-Q / 10-K): litigation,
// loss-contingency and impairment charges dated inside the LTM window. An item above 3% of LTM EBITDA is reported with EV/EBITDA and operating margin
// with and without it, tagged [E]. Whether the charge sits inside the operating income used here is read from how operating income was built:
//   * derived from pre-tax income by removing the non-operating lines on the income statement, one of them an "other" line at least as large as the
//     charge -> the charge is taken to sit in that line, i.e. OUTSIDE the EBITDA shown (inferred, and said so);
//   * otherwise (operating income tagged by the company) -> taken to sit INSIDE operating income, as US GAAP presents litigation and impairments.
const { parseContexts } = require('./segments');
const CONCEPTS = ['LitigationSettlementExpense', 'LossContingencyLossInPeriod', 'GoodwillImpairmentLoss', 'ImpairmentOfIntangibleAssetsExcludingGoodwill', 'ImpairmentOfIntangibleAssetsIndefinitelivedExcludingGoodwill', 'ImpairmentOfIntangibleAssetsFinitelived'];
const THRESHOLD = 0.03;
const attr = (a, n) => { const m = new RegExp('\\b' + n + '="([^"]*)"', 'i').exec(a); return m ? m[1] : null; };
const DAY = 86400e3;

// -> [{ concept, value, start, end, dims }] : per concept the largest single fact whose period lies inside (ltmEnd - 1 year, ltmEnd]
function itemsIn(html, ltmEnd) {
  const ctx = parseContexts(String(html)), lo = Date.parse(ltmEnd) - 366 * DAY, hi = Date.parse(ltmEnd) + DAY, best = new Map();
  for (const m of String(html).matchAll(/<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/gi)) {
    const name = String(attr(m[1], 'name') || ''), concept = name.replace(/^[\w-]+:/, '');
    if (!/^us-gaap:/.test(name) || !CONCEPTS.includes(concept)) continue;
    const c = ctx.get(attr(m[1], 'contextRef'));
    if (!c || !c.start || !c.end || Date.parse(c.start) < lo || Date.parse(c.end) > hi) continue;
    const raw = m[2].replace(/<[^>]+>/g, '').replace(/[,$\s]/g, '');
    let v = Number(raw.replace(/[()]/g, '')); if (!isFinite(v) || raw === '') continue;
    v = v * Math.pow(10, Number(attr(m[1], 'scale') || 0)) * (attr(m[1], 'sign') === '-' ? -1 : 1);
    const cur = best.get(concept);
    if (!cur || Math.abs(v) > Math.abs(cur.value)) best.set(concept, { concept, value: v, start: c.start, end: c.end, dims: c.dims });
  }
  return [...best.values()];
}

// fin: the full financial snapshot (ltm with components); target: { ev, mcap } in USD m; src: { accn, form, filed, url } of the filing read
function oneTimeItems(html, fin, target, src) {
  const L = fin && fin.ltm, eb = L && L.ebitda, oi = L && L.operatingIncome, rev = L && L.revenue, ltmEnd = (L && (L.netIncome || L.revenue || {}).periodEnd) || null;
  if (!html || !eb || !(eb.v > 0) || !oi || !rev || !(rev.v > 0) || !ltmEnd) return null;
  const big = itemsIn(html, ltmEnd).filter(x => x.value > THRESHOLD * eb.v).sort((a, b) => b.value - a.value);
  if (!big.length) return null;
  const it = big[0];
  const other = oi.derived && Array.isArray(oi.components) ? oi.components.find(c => /other/i.test(c.label || '') && Math.abs(c.v || 0) >= it.value) : null;
  const outside = !!other;
  const ebIn = outside ? eb.v - it.value : eb.v, ebEx = outside ? eb.v : eb.v + it.value, oiIn = outside ? oi.v - it.value : oi.v, oiEx = outside ? oi.v : oi.v + it.value;
  const ev = target && target.ev != null ? target.ev * 1e6 : null;
  return {
    concept: it.concept, value: it.value, start: it.start, end: it.end, dims: it.dims, share_of_ebitda: it.value / eb.v, ltm_end: ltmEnd,
    placement: outside ? 'outside' : 'inside', placement_basis: outside ? `operating income here is derived by removing the non-operating lines, including "${other.label}", which is at least as large as the charge; the charge is taken to sit in that line (inferred: the filing tags the charge in a note, not on an income-statement line)` : 'operating income is the company\'s own tagged figure; the charge is taken to be inside it, as US GAAP presents litigation and impairment charges in operating results',
    ebitda_with: ebIn, ebitda_without: ebEx, ev_ebitda_with: ev != null && ebIn > 0 ? ev / ebIn : null, ev_ebitda_without: ev != null && ebEx > 0 ? ev / ebEx : null,
    op_margin_with: oiIn / rev.v, op_margin_without: oiEx / rev.v, source: src,
  };
}
module.exports = { oneTimeItems, itemsIn, CONCEPTS, THRESHOLD };
