'use strict';
// Deterministic valuation maths. Pure functions, no I/O. The Excel model (render-xlsx.js) implements the SAME formulas with live cell formulas.
// Revenue-driven FCF: Rev_t = Rev_{t-1} (1+g_t); g_t = g for t<=5, then linearly fades to terminal growth by year 10.
// FCF margin moves linearly from the current LTM margin to a year-10 target. FCF_t = Rev_t x margin_t.
// TV = FCF_10 (1+tg)/(WACC - tg); EV = sum FCF_t/(1+WACC)^t + TV/(1+WACC)^10 (end-of-year discounting).
const YEARS = 10, FADE_FROM = 5;

function path({ rev0, m0, g, tg, mT }) {
  const rows = [];
  let rev = rev0;
  for (let t = 1; t <= YEARS; t++) {
    const gt = t <= FADE_FROM ? g : g + (tg - g) * (t - FADE_FROM) / (YEARS - FADE_FROM);
    rev = rev * (1 + gt);
    const m = m0 + (mT - m0) * t / YEARS;
    rows.push({ t, growth: gt, revenue: rev, margin: m, fcf: rev * m });
  }
  return rows;
}

function dcf(a) {
  const { wacc, tg } = a;
  if (!(wacc > tg)) return { ok: false, reason: 'WACC must exceed terminal growth.' };
  const rows = path(a);
  let pv = 0;
  for (const r of rows) { r.df = 1 / Math.pow(1 + wacc, r.t); r.pv = r.fcf * r.df; pv += r.pv; }
  const last = rows[rows.length - 1];
  const tv = last.fcf * (1 + tg) / (wacc - tg);
  const pvTv = tv * last.df;
  const ev = pv + pvTv;
  const eq = ev - (a.debt || 0) - (a.pref || 0) - (a.mi || 0) + (a.cash || 0);
  const ps = a.shares > 0 ? eq / a.shares : null;
  return { ok: true, rows, pvFcf: pv, tv, pvTv, ev, equity: eq, perShare: ps, tvShare: ev ? pvTv / ev : null };
}

function bisect(f, lo, hi, target, increasing = true, it = 80) {
  let flo = f(lo), fhi = f(hi);
  if (flo == null || fhi == null || !isFinite(flo) || !isFinite(fhi)) return null;
  if ((target < Math.min(flo, fhi)) || (target > Math.max(flo, fhi))) return null;
  for (let i = 0; i < it; i++) {
    const mid = (lo + hi) / 2, fm = f(mid);
    if (fm == null) return null;
    if ((fm < target) === increasing) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

// base inputs: { rev0, m0, debt, pref, mi, cash, shares }
function perShare(base, o) { const r = dcf({ ...base, ...o }); return r.ok ? r.perShare : null; }

function reverseGrowth(base, { wacc, tg, mT, price }) { return bisect(g => perShare(base, { g, wacc, tg, mT }), -0.5, 1.0, price, true); }
function reverseMargin(base, { g, wacc, tg, price }) { return bisect(m => perShare(base, { g, wacc, tg, mT: m }), -0.5, 1.0, price, true); }
function reverseWacc(base, { g, tg, mT, price }) { return bisect(w => perShare(base, { g, wacc: w, tg, mT }), tg + 0.002, 0.6, price, false); }

function sensitivity(base, { g, mT, wacc, tg }, waccSteps = [-0.02, -0.01, 0, 0.01, 0.02], tgSteps = [-0.01, -0.005, 0, 0.005, 0.01]) {
  const waccs = waccSteps.map(s => wacc + s), tgs = tgSteps.map(s => tg + s);
  return { waccs, tgs, grid: waccs.map(w => tgs.map(t => perShare(base, { g, mT, wacc: w, tg: t }))) };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Default (placeholder) assumptions, derived by stated rules from the company's own history. Everything is user-adjustable.
function defaultAssumptions({ revCagr, ltmGrowth }) {
  const hist = [revCagr, ltmGrowth].filter(x => x != null && isFinite(x));
  const baseG = hist.length ? clamp(hist.reduce((a, b) => a + b, 0) / hist.length, 0, 0.15) : null;
  const mk = (name, dg, dw, dtg, dm, prob) => ({ name, growth: baseG == null ? null : clamp(baseG + dg, -0.10, 0.30), wacc: 0.09 + dw, tg: 0.025 + dtg, marginDelta: dm, prob });
  return {
    note: 'PLACEHOLDER assumptions - not forecasts. Base growth = average of the trailing fiscal-year revenue CAGR and the LTM YoY revenue growth, capped to 0-15%; bear/bull = -/+5pp growth, +/-1pp WACC, -/+0.5pp terminal growth, -/+2pp year-10 FCF margin; probabilities 25/50/25 (placeholder).',
    scenarios: { bear: mk('Bear', -0.05, 0.01, -0.005, -0.02, 0.25), base: mk('Base', 0, 0, 0, 0, 0.5), bull: mk('Bull', 0.05, -0.01, 0.005, 0.02, 0.25) },
    callThreshold: 0.15,
  };
}

function sanitizeAssumptions(inp, defaults) {
  const out = JSON.parse(JSON.stringify(defaults));
  const errs = [];
  if (inp && inp.scenarios) {
    for (const k of ['bear', 'base', 'bull']) {
      const s = inp.scenarios[k]; if (!s) continue;
      for (const f of ['growth', 'wacc', 'tg', 'marginDelta', 'prob']) {
        if (s[f] === undefined || s[f] === null || s[f] === '') continue;
        const v = Number(s[f]);
        if (!isFinite(v)) { errs.push(`${k}.${f} is not a number`); continue; }
        out.scenarios[k][f] = v;
      }
    }
  }
  if (inp && inp.callThreshold != null && isFinite(Number(inp.callThreshold))) out.callThreshold = clamp(Number(inp.callThreshold), 0.01, 0.9);
  const sc = out.scenarios;
  for (const k of Object.keys(sc)) {
    const s = sc[k];
    if (s.wacc != null && (s.wacc < 0.02 || s.wacc > 0.30)) errs.push(`${k} WACC ${s.wacc} outside 2%-30%`);
    if (s.tg != null && (s.tg < -0.02 || s.tg > 0.06)) errs.push(`${k} terminal growth ${s.tg} outside -2%..6%`);
    if (s.growth != null && (s.growth < -0.5 || s.growth > 1)) errs.push(`${k} growth ${s.growth} outside -50%..100%`);
    if (s.prob < 0 || s.prob > 1) errs.push(`${k} probability must be 0-1`);
    if (s.wacc != null && s.tg != null && s.wacc <= s.tg) errs.push(`${k}: WACC must exceed terminal growth`);
  }
  const sum = sc.bear.prob + sc.base.prob + sc.bull.prob;
  if (Math.abs(sum - 1) > 0.002) errs.push(`probabilities sum to ${(sum * 100).toFixed(1)}%, must be 100%`);
  return { assumptions: out, errors: errs };
}

// Whole valuation block from inputs
function valuate({ inputs, assumptions, price, peers }) {
  const A = assumptions.scenarios;
  const out = { available: false, reason: null };
  const { rev0, fcf0 } = inputs;
  if (inputs.financial) { out.reason = 'Financial company: free-cash-flow DCF is not meaningful for banks/insurers (cash flow is dominated by deposits, lending and trading). Multiples and book-value metrics are shown instead.'; return out; }
  if (!(rev0 > 0)) { out.reason = 'Revenue not available, so the revenue-driven DCF is not computed.'; return out; }
  if (fcf0 == null) { out.reason = 'LTM free cash flow (operating cash flow - capex) could not be derived from XBRL, so the DCF is not computed.'; return out; }
  if (!(fcf0 > 0)) { out.reason = 'LTM free cash flow is zero or negative, so a FCF-margin DCF is not meaningful. Enter your own margin path in the Excel model.'; return out; }
  if (A.base.growth == null) { out.reason = 'Fewer than two annual revenue data points: no history-based default growth. Enter growth in the assumptions.'; return out; }
  if (!(inputs.shares > 0)) { out.reason = 'Share count not found, so per-share values are not computed.'; return out; }
  const m0 = fcf0 / rev0;
  const base = { rev0, m0, debt: inputs.debt || 0, pref: inputs.pref || 0, mi: inputs.mi || 0, cash: inputs.cash || 0, shares: inputs.shares };
  const sc = {};
  for (const k of ['bear', 'base', 'bull']) {
    const s = A[k];
    const mT = m0 + s.marginDelta;
    const r = dcf({ ...base, g: s.growth, tg: s.tg, mT, wacc: s.wacc });
    sc[k] = { ...s, mT, result: r, perShare: r.ok ? r.perShare : null, vsPrice: r.ok && price ? r.perShare / price - 1 : null };
  }
  const allOk = ['bear', 'base', 'bull'].every(k => sc[k].perShare != null);
  const weighted = allOk ? ['bear', 'base', 'bull'].reduce((s, k) => s + sc[k].prob * sc[k].perShare, 0) : null;
  const b = A.base, mTb = m0 + b.marginDelta;
  const sens = sensitivity(base, { g: b.growth, mT: mTb, wacc: b.wacc, tg: b.tg });
  let rev = null;
  if (price > 0) {
    const gi = reverseGrowth(base, { wacc: b.wacc, tg: b.tg, mT: mTb, price });
    const mi = reverseMargin(base, { g: b.growth, wacc: b.wacc, tg: b.tg, price });
    const wi = reverseWacc(base, { g: b.growth, tg: b.tg, mT: mTb, price });
    let fcf10 = null, rev10 = null;
    if (gi != null) { const p = path({ rev0, m0, g: gi, tg: b.tg, mT: mTb }); fcf10 = p[9].fcf; rev10 = p[9].revenue; }
    rev = { impliedGrowth: gi, impliedMargin: mi, impliedWacc: wi, fcf10, rev10, fcfMultiple10: fcf10 ? fcf10 / fcf0 : null, cagrFcf10: fcf10 ? Math.pow(fcf10 / fcf0, 0.1) - 1 : null, note: 'Reverse DCF holds the base WACC, terminal growth and margin path fixed and solves for the single input that makes DCF value per share equal the current price.' };
  }
  return { available: true, base, m0, scenarios: sc, weighted, weightedVsPrice: weighted != null && price ? weighted / price - 1 : null, sens, reverse: rev, formulaText: FORMULA_TEXT };
}

const FORMULA_TEXT = [
  'Revenue(t) = Revenue(t-1) x (1 + g(t)); g(t) = g for years 1-5, then fades linearly to terminal growth by year 10',
  'FCF margin(t) = m0 + (m10 - m0) x t / 10, where m0 = LTM FCF / LTM revenue',
  'FCF(t) = Revenue(t) x FCF margin(t)',
  'Terminal value = FCF(10) x (1 + tg) / (WACC - tg)',
  'EV = SUM FCF(t) / (1 + WACC)^t  +  TV / (1 + WACC)^10',
  'Equity value = EV - debt - preferred - minority interest + cash & short-term investments; value per share = equity / cover-page shares',
];

// multiples-implied per-share ranges from peer stats; target metrics in USD
function impliedRanges({ stats, tgt, bridge }) {
  const out = [];
  const toPs = ev => (bridge.shares > 0 ? (ev - bridge.debt - bridge.pref - bridge.mi + bridge.cash) / bridge.shares : null);
  const mk = (label, key, fnPs, ok, why) => {
    const s = stats && stats[key];
    if (!ok) return out.push({ label, low: null, mid: null, high: null, reason: why });
    if (!s || s.n < 2) return out.push({ label, low: null, mid: null, high: null, reason: `Needs >=2 peers with a meaningful ${label} (found ${s ? s.n : 0}).` });
    out.push({ label, low: fnPs(s.low), mid: fnPs(s.median), high: fnPs(s.high), n: s.n, multiples: { low: s.low, median: s.median, high: s.high } });
  };
  mk('EV/EBITDA (peer low-high)', 'ev_to_ebitda', m => toPs(m * tgt.ebitda), tgt.ebitda > 0 && !tgt.financial, tgt.financial ? 'Not meaningful for financial companies.' : 'Target EBITDA not available or not positive.');
  mk('P/E (peer low-high)', 'pe_ratio', m => m * tgt.eps, tgt.eps > 0, 'Target diluted EPS not available or not positive.');
  mk('EV/Revenue (peer low-high)', 'ev_to_revenue', m => toPs(m * tgt.revenue), tgt.revenue > 0 && !tgt.financial, tgt.financial ? 'Not meaningful for financial companies.' : 'Target revenue not available.');
  return out;
}

module.exports = { dcf, path, valuate, defaultAssumptions, sanitizeAssumptions, impliedRanges, reverseGrowth, reverseMargin, reverseWacc, sensitivity, FORMULA_TEXT, clamp, YEARS };
