'use strict';
// Peer statistics and peer selection. Pure functions, no I/O.
//  * median + interquartile range instead of mean/min/max, so one outlier cannot move the result
//  * negative or extreme multiples are NM ("not meaningful") and left out of the statistics, but counted and shown
//  * peers are ranked on business-mix proxies (margin structure, growth, size, SIC tier), not SIC alone
const NM_MAX = { ev_to_ebitda: 60, pe_ratio: 80, ev_to_revenue: 30 };
const NM_LABEL = { negative: 'NM (negative)', extreme: 'NM (extreme)' };

function quantile(values, q) {
  const s = values.filter(x => x != null && isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const pos = (s.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

// User-editable NM limits (Settings): {ev_to_ebitda, pe_ratio, ev_to_revenue}. Accepts an object, or "60,80,30" in that order. Invalid or out-of-range values
// (outside 1..1000) fall back to the defaults, so a typo cannot silently switch the screen off.
function normLimits(inp) {
  const out = { ...NM_MAX };
  if (inp == null || inp === '') return out;
  let o = inp;
  if (typeof inp === 'string') { const a = inp.split(/[,\s]+/).filter(Boolean).map(Number); o = { ev_to_ebitda: a[0], pe_ratio: a[1], ev_to_revenue: a[2] }; }
  if (typeof o !== 'object') return out;
  for (const k of Object.keys(NM_MAX)) { const v = Number(o[k]); if (isFinite(v) && v >= 1 && v <= 1000) out[k] = v; }
  return out;
}

function classify(key, v, limits) {
  const L = limits || NM_MAX;
  if (v == null || !isFinite(v)) return { value: null, nm: null };
  if (L[key] == null) return { value: v, nm: null }; // margins / growth are not multiples
  if (v <= 0) return { value: null, nm: 'negative' };
  if (v > L[key]) return { value: null, nm: 'extreme' };
  return { value: v, nm: null };
}

function robustStats(rows, key, limits) {
  let nmNeg = 0, nmExt = 0;
  const vals = [];
  for (const r of rows) {
    if (r.included === false) continue;
    const c = classify(key, r[key], limits);
    if (!c.nm && c.value == null && r._nm && r._nm[key]) c.nm = r._nm[key];
    if (c.nm === 'negative') nmNeg++; else if (c.nm === 'extreme') nmExt++;
    if (c.value != null) vals.push(c.value);
  }
  const n = vals.length;
  if (!n) return { n: 0, mean: null, median: null, q1: null, q3: null, iqr: null, low: null, high: null, min: null, max: null, nm_negative: nmNeg, nm_extreme: nmExt, thin: true, basis: 'none' };
  const mean = vals.reduce((a, b) => a + b, 0) / n;
  const min = Math.min(...vals), max = Math.max(...vals);
  const q1 = quantile(vals, 0.25), q3 = quantile(vals, 0.75);
  const thin = n < 4;
  return { n, mean, median: quantile(vals, 0.5), q1, q3, iqr: q3 - q1, low: thin ? min : q1, high: thin ? max : q3, min, max, nm_negative: nmNeg, nm_extreme: nmExt, thin, basis: thin ? 'min-max (n<4)' : 'IQR' };
}

const clamp01 = x => Math.max(0, Math.min(1, x));
const W = { sic: 0.15, size: 0.12, growth: 0.18, margin: 0.2, rd: 0.1, gross: 0.1, mix: 0.25 };
const AUTO_EXCLUDE_BELOW = 0.35;
const normLabel = l => String(l || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// overlap of revenue mixes: sum over shared business lines of the smaller share (0 = nothing in common, 1 = identical mix)
function mixSimilarity(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || !a.length || !b.length) return null;
  const mb = new Map(b.map(x => [normLabel(x.label), x.share]));
  let sum = 0; const shared = [];
  for (const x of a) { const k = normLabel(x.label); if (mb.has(k) && x.share > 0 && mb.get(k) > 0) { const m = Math.min(x.share, mb.get(k)); sum += m; shared.push({ label: x.label, target: x.share, peer: mb.get(k) }); } }
  // no shared label does not prove different businesses (product names vs categories): report "not measured", never 0%
  if (!shared.length) return { overlap: null, measured: false, shared: [] };
  return { overlap: Math.min(1, sum), measured: true, shared: shared.sort((p, q) => Math.min(q.target, q.peer) - Math.min(p.target, p.peer)) };
}

function similarity(t, p) {
  const c = {};
  const pm = r => (r.operating_margin_pct != null ? r.operating_margin_pct : r.ebitda_margin_pct);
  if (p.sic_match) c.sic = /^exact/.test(p.sic_match) ? 1 : 0.6;
  else if (t.sic && p.sic) c.sic = String(t.sic) === String(p.sic) ? 1 : String(t.sic).slice(0, 3) === String(p.sic).slice(0, 3) ? 0.6 : 0.2;
  const rs = (t.revenue_ltm_usd_m > 0 && p.revenue_ltm_usd_m > 0) ? t.revenue_ltm_usd_m / p.revenue_ltm_usd_m : (t.market_cap_usd_m > 0 && p.market_cap_usd_m > 0 ? t.market_cap_usd_m / p.market_cap_usd_m : null);
  if (rs) c.size = clamp01(1 - Math.abs(Math.log(rs)) / Math.log(100));
  if (t.revenue_growth_yoy_pct != null && p.revenue_growth_yoy_pct != null) c.growth = clamp01(1 - Math.abs(t.revenue_growth_yoy_pct - p.revenue_growth_yoy_pct) / 20);
  if (pm(t) != null && pm(p) != null) c.margin = clamp01(1 - Math.abs(pm(t) - pm(p)) / 25);
  if (t.rd_intensity_pct != null && p.rd_intensity_pct != null) c.rd = clamp01(1 - Math.abs(t.rd_intensity_pct - p.rd_intensity_pct) / 20);
  if (t.gross_margin_pct != null && p.gross_margin_pct != null) c.gross = clamp01(1 - Math.abs(t.gross_margin_pct - p.gross_margin_pct) / 35);
  const mx = mixSimilarity(t.mix, p.mix);
  if (mx && mx.overlap != null) c.mix = clamp01(mx.overlap);
  let num = 0, den = 0;
  for (const k of Object.keys(W)) if (c[k] != null) { num += W[k] * c[k]; den += W[k]; }
  return { score: den ? num / den : null, components: c, mix: mx };
}

// plain-words "why this peer": the facts behind each component, target first
function why(t, p, sim) {
  const L = [];
  const x1 = v => (v == null ? 'n/a' : v.toFixed(1));
  if (p.sic_match) L.push(/^exact/.test(p.sic_match) ? 'same SIC code' : 'neighbouring SIC code (' + p.sic_match.replace(/^sibling SIC /, '') + ')');
  if (t.revenue_ltm_usd_m > 0 && p.revenue_ltm_usd_m > 0) L.push(`revenue ${(p.revenue_ltm_usd_m / t.revenue_ltm_usd_m).toFixed(2)}x the target`);
  if (p.revenue_growth_yoy_pct != null && t.revenue_growth_yoy_pct != null) L.push(`growth ${x1(p.revenue_growth_yoy_pct)}% vs ${x1(t.revenue_growth_yoy_pct)}%`);
  const pm = r => (r.operating_margin_pct != null ? r.operating_margin_pct : r.ebitda_margin_pct);
  if (pm(p) != null && pm(t) != null) L.push(`${p.operating_margin_pct != null ? 'operating' : 'EBITDA'} margin ${x1(pm(p))}% vs ${x1(pm(t))}%`);
  if (p.rd_intensity_pct != null && t.rd_intensity_pct != null) L.push(`R&D ${x1(p.rd_intensity_pct)}% of revenue vs ${x1(t.rd_intensity_pct)}%`);
  if (p.gross_margin_pct != null && t.gross_margin_pct != null) L.push(`gross margin ${x1(p.gross_margin_pct)}% vs ${x1(t.gross_margin_pct)}%`);
  if (sim.mix && sim.mix.overlap == null) L.push('revenue mix not measured (disclosed business-line labels do not match)');
  else if (sim.mix) L.push(`revenue-mix overlap ${(sim.mix.overlap * 100).toFixed(0)}%` + (sim.mix.shared.length ? ' (' + sim.mix.shared.slice(0, 3).map(s => s.label).join(', ') + ')' : ''));
  return L;
}

function applyPeerSelection(rows, { target, exclude = [], include = [], userSupplied = false } = {}) {
  const ex = new Set(exclude.map(s => String(s).toUpperCase())), inc = new Set(include.map(s => String(s).toUpperCase()));
  return rows.map(r => {
    const sim = target ? similarity(target, r) : { score: null, components: {} };
    const o = { ...r, similarity: sim.score, similarity_components: sim.components, why: target ? why(target, r, sim) : [], included: true, excluded_reason: null, included_by: null };
    const tk = String(r.ticker).toUpperCase();
    const nmAll = ['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue'].every(k => classify(k, r[k]).value == null);
    if (ex.has(tk)) { o.included = false; o.excluded_reason = 'Excluded by you.'; return o; }
    if (inc.has(tk)) { o.included_by = 'user'; return o; }
    if (userSupplied) return o;
    if (sim.score != null && sim.score < AUTO_EXCLUDE_BELOW) {
      const why = [];
      const pm = r.operating_margin_pct != null ? r.operating_margin_pct : r.ebitda_margin_pct, tm = target.operating_margin_pct != null ? target.operating_margin_pct : target.ebitda_margin_pct;
      if (sim.components.margin != null && sim.components.margin < 0.4) why.push(`margin structure differs (operating margin ${pm != null ? pm.toFixed(0) + '%' : 'n/a'} vs ${tm != null ? tm.toFixed(0) + '%' : 'n/a'})`);
      if (sim.components.growth != null && sim.components.growth < 0.4) why.push(`growth differs (${r.revenue_growth_yoy_pct.toFixed(0)}% vs ${target.revenue_growth_yoy_pct.toFixed(0)}%)`);
      if (sim.components.size != null && sim.components.size < 0.4) why.push('size is very different');
      if (sim.components.mix != null && sim.components.mix < 0.2) why.push(`revenue mix overlaps only ${(sim.components.mix * 100).toFixed(0)}% with the target`);
      o.included = false; o.excluded_reason = `Business mix too different (similarity ${sim.score.toFixed(2)} < ${AUTO_EXCLUDE_BELOW}): ${why.join('; ') || 'combined growth/margin/size distance'}.`;
    } else if (nmAll) { o.included = false; o.excluded_reason = 'No meaningful multiple (all of EV/EBITDA, P/E and EV/Revenue are negative, extreme or unavailable).'; }
    return o;
  });
}

module.exports = { normLimits, mixSimilarity, why, quantile, classify, robustStats, similarity, applyPeerSelection, NM_MAX, NM_LABEL, AUTO_EXCLUDE_BELOW, W };
