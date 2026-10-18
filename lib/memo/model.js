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

// Value per share for a WACC x terminal-growth range at the given growth and year-10 margin. The ranges are fixed lists (GRID_WACC / GRID_TG), not
// centred on any case, so no cell stands for a base case.
function sensitivity(base, { g, mT }, waccs, tgs) {
  return { waccs, tgs, grid: waccs.map(w => tgs.map(t => perShare(base, { g, mT, wacc: w, tg: t }))) };
}

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

// Forward-looking assumptions start EMPTY. Growth, WACC, terminal growth, the year-10 margin change and the scenario probabilities are the user's
// judgement; nothing here fills them with a default, an estimate or an industry average. Until the user sets growth, WACC and terminal growth for
// the base case there is no forward DCF, only the reverse DCF (what the price implies) and the company's own history.
function defaultAssumptions() {
  const mk = name => ({ name, growth: null, wacc: null, tg: null, marginDelta: null, prob: null });
  return {
    note: 'No default assumptions: growth, WACC, terminal growth, margin change and probabilities are yours to set. Until you set base-case growth, WACC and terminal growth, no forward DCF is computed.',
    scenarios: { bear: mk('Bear'), base: mk('Base'), bull: mk('Bull') },
    callThreshold: null,
  };
}

function sanitizeAssumptions(inp, defaults) {
  const out = JSON.parse(JSON.stringify(defaults));
  const errs = [];
  out.provenance = { bear: {}, base: {}, bull: {} };
  for (const k of ['bear', 'base', 'bull']) for (const f of ['growth', 'wacc', 'tg', 'marginDelta', 'prob']) out.provenance[k][f] = out.scenarios[k][f] == null ? 'not set' : 'default';
  if (inp && inp.scenarios) {
    for (const k of ['bear', 'base', 'bull']) {
      const s = inp.scenarios[k]; if (!s) continue;
      for (const f of ['growth', 'wacc', 'tg', 'marginDelta', 'prob']) {
        if (s[f] === undefined || s[f] === null || s[f] === '') continue;
        const v = Number(s[f]);
        if (!isFinite(v)) { errs.push(`${k}.${f} is not a number`); continue; }
        out.scenarios[k][f] = v;
        out.provenance[k][f] = 'user';
      }
    }
  }
  if (inp && inp.callThreshold != null && inp.callThreshold !== '' && isFinite(Number(inp.callThreshold))) out.callThreshold = clamp(Number(inp.callThreshold), 0.01, 0.9);
  // a label is allowed only when the user set the three inputs that drive the base-case DCF (growth, WACC, terminal growth)
  out.userSet = ['growth', 'wacc', 'tg'].every(f => out.provenance.base[f] === 'user');
  const sc = out.scenarios;
  for (const k of Object.keys(sc)) {
    const s = sc[k];
    if (s.wacc != null && (s.wacc < 0.02 || s.wacc > 0.30)) errs.push(`${k} WACC ${s.wacc} outside 2%-30%`);
    if (s.tg != null && (s.tg < -0.02 || s.tg > 0.06)) errs.push(`${k} terminal growth ${s.tg} outside -2%..6%`);
    if (s.growth != null && (s.growth < -0.5 || s.growth > 1)) errs.push(`${k} growth ${s.growth} outside -50%..100%`);
    if (s.prob != null && (s.prob < 0 || s.prob > 1)) errs.push(`${k} probability must be 0-1`);
    if (s.wacc != null && s.tg != null && s.wacc <= s.tg) errs.push(`${k}: WACC must exceed terminal growth`);
  }
  // probabilities are checked only once all three are given; a partial set simply means no weighted value
  const probs = ['bear', 'base', 'bull'].map(k => sc[k].prob);
  out.probsSet = probs.every(p => p != null);
  if (out.probsSet && Math.abs(probs.reduce((a, b) => a + b, 0) - 1) > 0.002) errs.push(`probabilities sum to ${(probs.reduce((a, b) => a + b, 0) * 100).toFixed(1)}%, must be 100%`);
  return { assumptions: out, errors: errs };
}

// Fixed illustrative ranges for the grids. They are a spread to look across, not a base case and not a forecast; no cell of a grid is marked.
const GRID_WACC = [0.07, 0.08, 0.09, 0.10, 0.11, 0.12];
const GRID_TG = [0.01, 0.015, 0.02, 0.025, 0.03];

// Implied years 1-5 growth at today's price for every WACC x terminal growth in the range (margin held at the filed LTM FCF margin).
function reverseGrid(base, price) {
  if (!(price > 0)) return null;
  const grid = GRID_WACC.map(w => GRID_TG.map(t => reverseGrowth(base, { wacc: w, tg: t, mT: base.m0, price })));
  return { waccs: GRID_WACC, tgs: GRID_TG, grid, margin_note: 'FCF margin held at the filed LTM FCF margin (' + (base.m0 * 100).toFixed(1) + '%); revenue and FCF grow at the solved rate for years 1-5, then fade to terminal growth by year 10.' };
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
  if (!(inputs.shares > 0)) { out.reason = 'Share count not found, so per-share values are not computed.'; return out; }
  const m0 = fcf0 / rev0;
  const base = { rev0, m0, debt: inputs.debt || 0, pref: inputs.pref || 0, mi: inputs.mi || 0, cash: inputs.cash || 0, shares: inputs.shares };
  // The reverse DCF over a range of discount rates needs no assumption from the user: it asks what growth the price implies.
  const rgrid = reverseGrid(base, price);
  const b = A.base;
  if (!assumptions.userSet) {
    const miss = ['growth', 'wacc', 'tg'].filter(f => b[f] == null).map(f => ({ growth: 'growth (years 1-5)', wacc: 'WACC', tg: 'terminal growth' }[f]));
    return { available: false, needsInput: true, reason: `Enter your assumptions: base-case ${miss.join(', ')} ${miss.length > 1 ? 'are' : 'is'} not set, so no forward DCF is computed. Nothing is filled in for you.`, base, m0, reverseGrid: rgrid, formulaText: FORMULA_TEXT };
  }
  // the margin stays at the filed LTM FCF margin unless the user sets a year-10 change
  const mTof = s => m0 + (s.marginDelta == null ? 0 : s.marginDelta);
  const sc = {};
  for (const k of ['bear', 'base', 'bull']) {
    const s = A[k];
    const complete = s.growth != null && s.wacc != null && s.tg != null;
    const mT = mTof(s);
    const r = complete ? dcf({ ...base, g: s.growth, tg: s.tg, mT, wacc: s.wacc }) : { ok: false, reason: 'not set' };
    sc[k] = { ...s, mT, set: complete, result: r, perShare: r.ok ? r.perShare : null, vsPrice: r.ok && price ? r.perShare / price - 1 : null };
  }
  const allOk = ['bear', 'base', 'bull'].every(k => sc[k].perShare != null) && assumptions.probsSet;
  const weighted = allOk ? ['bear', 'base', 'bull'].reduce((s, k) => s + sc[k].prob * sc[k].perShare, 0) : null;
  const mTb = mTof(b);
  const sens = sensitivity(base, { g: b.growth, mT: mTb }, GRID_WACC, GRID_TG);
  let rev = null;
  if (price > 0) {
    const gi = reverseGrowth(base, { wacc: b.wacc, tg: b.tg, mT: mTb, price });
    const mi = reverseMargin(base, { g: b.growth, wacc: b.wacc, tg: b.tg, price });
    const wi = reverseWacc(base, { g: b.growth, tg: b.tg, mT: mTb, price });
    let fcf10 = null, rev10 = null;
    if (gi != null) { const p = path({ rev0, m0, g: gi, tg: b.tg, mT: mTb }); fcf10 = p[9].fcf; rev10 = p[9].revenue; }
    rev = { impliedGrowth: gi, impliedMargin: mi, impliedWacc: wi, fcf10, rev10, fcfMultiple10: fcf10 ? fcf10 / fcf0 : null, cagrFcf10: fcf10 ? Math.pow(fcf10 / fcf0, 0.1) - 1 : null, note: 'Reverse DCF holds your base WACC, terminal growth and margin path and solves for each implied input.' };
  }
  return { available: true, base, m0, scenarios: sc, weighted, weightedVsPrice: weighted != null && price ? weighted / price - 1 : null, sens, reverse: rev, reverseGrid: rgrid, formulaText: FORMULA_TEXT };
}


// Valuation label policy: a label (under/fair/over) is produced only when the user set base growth, WACC and terminal growth.
// Otherwise it is withheld and the memo shows which assumptions would lead to each outcome.
function valuationCall(vm, price, assumptions) {
  const th = assumptions.callThreshold;
  if (!vm || !vm.available) return { call: null, withheld: { reason: (vm && vm.reason) || 'DCF not available.' }, outcomes: null };
  if (!(price > 0)) return { call: null, withheld: { reason: 'Price unavailable.' }, outcomes: null };
  if (th == null) return { call: null, outcomes: null, withheld: { reason: 'No valuation label: the threshold (how far from the price still counts as fairly valued) is not set. It is your judgement; set it together with your assumptions.' } };
  const b = assumptions.scenarios.base, mT = vm.m0 + (b.marginDelta == null ? 0 : b.marginDelta);
  const pc = x => (x * 100).toFixed(1) + '%';
  const up = price * (1 + th), dn = price * (1 - th);
  const gU = reverseGrowth(vm.base, { wacc: b.wacc, tg: b.tg, mT, price: up }), gD = reverseGrowth(vm.base, { wacc: b.wacc, tg: b.tg, mT, price: dn });
  const wU = reverseWacc(vm.base, { g: b.growth, tg: b.tg, mT, price: up }), wD = reverseWacc(vm.base, { g: b.growth, tg: b.tg, mT, price: dn });
  const outcomes = {
    threshold: th, price,
    undervalued: { value: up, growthAtLeast: gU, waccAtMost: wU, text: `Undervalued (DCF value at least ${(price * (1 + th)).toFixed(2)}/share, ${pc(th)} above price) if base growth is at least ${gU != null ? pc(gU) : 'n/a'} a year (holding WACC ${pc(b.wacc)}, terminal growth ${pc(b.tg)}), or if WACC is at most ${wU != null ? pc(wU) : 'n/a'} (holding growth ${pc(b.growth)}).` },
    overvalued: { value: dn, growthAtMost: gD, waccAtLeast: wD, text: `Overvalued (DCF value at most ${(price * (1 - th)).toFixed(2)}/share, ${pc(th)} below price) if base growth is at most ${gD != null ? pc(gD) : 'n/a'} a year (holding WACC ${pc(b.wacc)}, terminal growth ${pc(b.tg)}), or if WACC is at least ${wD != null ? pc(wD) : 'n/a'} (holding growth ${pc(b.growth)}).` },
    fair: { text: `Fairly valued between those two boundaries.` },
  };
  if (vm.weighted == null) return { call: null, outcomes, withheld: { reason: 'No label: the probability-weighted value needs growth, WACC and terminal growth for bear, base and bull, and the three probabilities (summing to 100%). Not all are set.' } };
  const d = vm.weighted / price - 1;
  return { call: { key: d > th ? 'under' : d < -th ? 'over' : 'fair', delta: d, threshold: th }, outcomes, withheld: null };
}


// 3-year cash-flow projection (item 6). growth[3] and margin[3] are editable; unset years use the user's base-case growth and the filed LTM FCF margin
// (growth = base growth held flat, margin = LTM FCF margin held flat). User inputs are range-checked, never clamped silently.
function projection3({ rev0, fcf0, assumptions, user }) {
  if (!(rev0 > 0) || fcf0 == null) return { available: false, reason: !(rev0 > 0) ? 'Revenue not available, so no projection is made.' : 'LTM free cash flow not available, so no projection is made.' };
  const b = assumptions.scenarios.base;
  if (b.growth == null) return { available: false, reason: 'Enter your assumptions: base-case growth is not set, so no projection is made.' };
  const m0 = fcf0 / rev0;
  const growth = [0, 1, 2].map(i => (user && user.growth && user.growth[i] != null && user.growth[i] !== '' ? Number(user.growth[i]) : b.growth));
  const margin = [0, 1, 2].map(i => (user && user.margin && user.margin[i] != null && user.margin[i] !== '' ? Number(user.margin[i]) : m0));
  growth.forEach((g, i) => { if (!isFinite(g) || g < -0.5 || g > 1) throw new Error(`growth year ${i + 1} (${g}) must be between -50% and +100%`); });
  margin.forEach((m, i) => { if (!isFinite(m) || m < -0.5 || m > 0.8) throw new Error(`margin year ${i + 1} (${m}) must be between -50% and +80%`); });
  const usedUser = !!(user && ((user.growth || []).some(x => x != null && x !== '') || (user.margin || []).some(x => x != null && x !== '')));
  let rev = rev0;
  const rows = [0, 1, 2].map(i => { rev = rev * (1 + growth[i]); return { t: i + 1, growth: growth[i], revenue: rev, margin: margin[i], fcf: rev * margin[i], growthBasis: user && user.growth && user.growth[i] != null && user.growth[i] !== '' ? 'user' : 'base-case', marginBasis: user && user.margin && user.margin[i] != null && user.margin[i] !== '' ? 'user' : 'filed LTM' }; });
  return { available: true, rev0, fcf0, m0, rows, cumulativeFcf: rows.reduce((s, r) => s + r.fcf, 0), basis: usedUser ? 'user' : 'base-case',
    note: usedUser ? 'Growth and margin partly or fully set by you; remaining years use your base-case growth and the filed LTM FCF margin held flat.' : 'Your base-case growth and the filed LTM FCF margin held flat for three years - a mechanical extension of what you entered, not a forecast.' };
}

// Plain-words reverse DCF: what the current price implies, holding the stated placeholder/user WACC, terminal growth and margin path.
function reverseSummary(vm, price, assumptions) {
  const pc = x => (x * 100).toFixed(1) + '%';
  if (vm && vm.available && vm.reverse) {
    const r = vm.reverse, b = assumptions.scenarios.base;
    return {
      available: true, mode: 'your_inputs',
      headline: r.impliedGrowth != null ? `At $${price.toFixed(2)} the market implies ${pc(r.impliedGrowth)} annual revenue/FCF growth for years 1-5 (fading to ${pc(b.tg)} by year 10), holding your WACC of ${pc(b.wacc)} and the margin path.` : `At $${price.toFixed(2)} no growth rate between -50% and +100% reproduces the price at your WACC of ${pc(b.wacc)}.`,
      impliedGrowth: r.impliedGrowth, impliedMargin: r.impliedMargin, impliedWacc: r.impliedWacc, fcfCagr10: r.cagrFcf10,
      note: 'Solved by bisection so DCF value per share equals the price; uses your WACC and terminal growth.',
    };
  }
  // no user inputs: the whole range, no single number
  const g = vm && vm.reverseGrid;
  const vals = g ? g.grid.flat().filter(x => x != null) : [];
  if (g && vals.length && price > 0) {
    const lo = Math.min(...vals), hi = Math.max(...vals);
    return {
      available: true, mode: 'range', impliedGrowth: null, impliedGrowthLow: lo, impliedGrowthHigh: hi, impliedMargin: null, impliedWacc: null, fcfCagr10: null,
      headline: `At $${price.toFixed(2)} the market implies ${pc(lo)} to ${pc(hi)} annual revenue/FCF growth for years 1-5, depending on the discount rate (${pc(g.waccs[0])} to ${pc(g.waccs[g.waccs.length - 1])}) and terminal growth (${pc(g.tgs[0])} to ${pc(g.tgs[g.tgs.length - 1])}); the grid shows every combination.`,
      note: g.margin_note + ' No discount rate is chosen for you.',
    };
  }
  return { available: false, headline: 'Reverse DCF not available.', note: (vm && vm.reason) || '' };
}


// ---- F3: the three cases year by year (same path as the DCF), with dividend / buyback cover ---------------------------------------------------------
// cash = { dividends, buybacks } latest fiscal-year cash paid, held flat (stated, not forecast). user = { growth:[3], margin:[3] } overrides the BASE case only.
function projectionCases({ vm, assumptions, user, cash = {} }) {
  if (!vm || !vm.available) return { available: false, reason: (vm && vm.reason) || 'DCF not available, so no case projection is made.' };
  const out = { available: true, years: 3, cases: {}, basis: {}, held_flat: { dividends: cash.dividends != null ? cash.dividends : null, buybacks: cash.buybacks != null ? cash.buybacks : null } };
  const cover = (fcf, x) => (x > 0 ? fcf / x : null);
  const done = ['bear', 'base', 'bull'].filter(k => vm.scenarios[k].result && vm.scenarios[k].result.ok);
  out.done = done;
  for (const k of done) {
    let rows = vm.scenarios[k].result.rows.slice(0, 3).map(r => ({ t: r.t, growth: r.growth, revenue: r.revenue, margin: r.margin, fcf: r.fcf, growthBasis: 'assumption', marginBasis: 'assumption' }));
    let usedUser = false;
    if (k === 'base' && user) {
      const p = projection3({ rev0: vm.base.rev0, fcf0: vm.base.m0 * vm.base.rev0, assumptions, user });
      if (p.available && p.basis === 'user') { rows = p.rows.map(r => ({ t: r.t, growth: r.growth, revenue: r.revenue, margin: r.margin, fcf: r.fcf, growthBasis: r.growthBasis, marginBasis: r.marginBasis })); usedUser = true; }
    }
    rows = rows.map(r => ({ ...r, dividend_cover: cover(r.fcf, cash.dividends), shareholder_return_cover: cover(r.fcf, (cash.dividends || 0) + (cash.buybacks || 0)) }));
    out.cases[k] = { name: assumptions.scenarios[k].name, rows, cumulative_fcf: rows.reduce((a, r) => a + r.fcf, 0), min_dividend_cover: Math.min(...rows.map(r => r.dividend_cover == null ? Infinity : r.dividend_cover)), prob: assumptions.scenarios[k].prob };
    out.basis[k] = usedUser ? 'user' : 'your assumptions';
  }
  out.sustainability = done.map(k => {
    const c = out.cases[k], m = c.min_dividend_cover;
    return { case: k, min_dividend_cover: isFinite(m) ? m : null, covered: isFinite(m) ? m >= 1 : null, text: !isFinite(m) ? 'no dividend paid or not found' : m >= 1 ? `FCF covers the (flat) dividend at least ${m.toFixed(2)}x in each of the three years` : `FCF falls below the (flat) dividend in at least one year (lowest cover ${m.toFixed(2)}x)` };
  });
  return out;
}

// ---- F5: assumption-to-outcome grid and "what must happen in the business" ----------------------------------------------------------------------
// Value per share for base growth x year-10 FCF-margin change; the band compares with the PRICE (a conditional statement about assumptions,
// not a label on the stock): "above" = value at least th above price, "below" = at least th under, "near" otherwise.
function outcomeTable(vm, price, assumptions, { growthSteps = [-0.04, -0.02, 0, 0.02, 0.04], marginSteps = [-0.04, -0.02, 0, 0.02, 0.04] } = {}) {
  if (!vm || !vm.available || !(price > 0)) return { available: false, reason: 'DCF or price not available.' };
  const b = assumptions.scenarios.base, th = assumptions.callThreshold, m0 = vm.m0;
  const md0 = b.marginDelta == null ? 0 : b.marginDelta;
  const growths = growthSteps.map(d => b.growth + d), margins = marginSteps.map(d => md0 + d);
  const grid = growths.map(g => margins.map(md => {
    const r = dcf({ ...vm.base, g, tg: b.tg, mT: m0 + md, wacc: b.wacc });
    const v = r.ok ? r.perShare : null;
    return { growth: g, margin_delta: md, value: v, vs_price: v != null ? v / price - 1 : null, band: v == null || th == null ? null : v >= price * (1 + th) ? 'above' : v <= price * (1 - th) ? 'below' : 'near' };
  }));
  // for each margin outcome: the growth (years 1-5) that makes value equal the price
  const required = margins.map(md => ({ margin_delta: md, margin_year10: m0 + md, growth_for_price: reverseGrowth(vm.base, { wacc: b.wacc, tg: b.tg, mT: m0 + md, price }) }));
  return { available: true, price, threshold: th, wacc: b.wacc, terminal_growth: b.tg, base_growth: b.growth, base_margin_delta: md0, current_margin: m0, growths, margins, grid, required_growth_by_margin: required, inputs_basis: 'user' };
}

// Plain-words translation of the reverse DCF into business terms. history = { revenue_history:[{fy,revenue}], rev_cagr, rev_cagr_years }.
function businessTranslation(vm, price, assumptions, history = {}) {
  if (!vm || !vm.available || !vm.reverse || vm.reverse.impliedGrowth == null) return { available: false, reason: 'Reverse DCF has no solution in the model range.' };
  const g = vm.reverse.impliedGrowth, b = assumptions.scenarios.base, rev0 = vm.base.rev0, m0 = vm.m0;
  const p = path({ rev0, m0, g, tg: b.tg, mT: m0 + (b.marginDelta == null ? 0 : b.marginDelta) });
  const y5 = p[4], y10 = p[9];
  const hist = (history.revenue_history || []).filter(x => x.revenue > 0).sort((a, c) => c.fy - a.fy);
  let histInc = null, histYears = null;
  if (hist.length >= 2) { histYears = hist[0].fy - hist[hist.length - 1].fy; histInc = histYears > 0 ? (hist[0].revenue - hist[hist.length - 1].revenue) / histYears : null; }
  const needInc = (y5.revenue - rev0) / 5;
  const usd = v => (Math.abs(v) >= 1e9 ? '$' + (v / 1e9).toFixed(1) + 'B' : '$' + (v / 1e6).toFixed(0) + 'M');
  const pc = x => (x * 100).toFixed(1) + '%';
  const lines = [];
  lines.push(`At $${price.toFixed(2)} the price implies ${pc(g)} a year for 5 years (then fading to ${pc(b.tg)} by year 10) at your ${pc(b.wacc)} discount rate.`);
  lines.push(`In business terms: revenue from ${usd(rev0)} to about ${usd(y5.revenue)} in year 5 and ${usd(y10.revenue)} in year 10, and free cash flow from ${usd(vm.base.rev0 * m0)} to about ${usd(y5.fcf)} in year 5 (${pc(y5.margin)} FCF margin).`);
  if (histInc != null && histInc > 0) lines.push(`That means adding about ${usd(needInc)} of revenue every year for five years, ${(needInc / histInc).toFixed(1)}x the ${usd(histInc)} a year added over the last ${histYears} fiscal years` + (history.rev_cagr != null ? ` (historical revenue CAGR ${pc(history.rev_cagr)} vs ${pc(g)} implied).` : '.'));
  else if (history.rev_cagr != null) lines.push(`Historical revenue CAGR over ${history.rev_cagr_years || 'the last'} years: ${pc(history.rev_cagr)} vs ${pc(g)} implied.`);
  return { available: true, implied_growth: g, revenue_y5: y5.revenue, revenue_y10: y10.revenue, fcf_y5: y5.fcf, margin_y5: y5.margin, needed_annual_increment: needInc, historical_annual_increment: histInc, multiple_of_history: histInc > 0 ? needInc / histInc : null, lines };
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
  mk('EV/EBITDA (peer IQR)', 'ev_to_ebitda', m => toPs(m * tgt.ebitda), tgt.ebitda > 0 && !tgt.financial, tgt.financial ? 'Not meaningful for financial companies.' : 'Target EBITDA not available or not positive.');
  mk('P/E (peer IQR)', 'pe_ratio', m => m * tgt.eps, tgt.eps > 0, 'Target diluted EPS not available or not positive.');
  mk('EV/Revenue (peer IQR)', 'ev_to_revenue', m => toPs(m * tgt.revenue), tgt.revenue > 0 && !tgt.financial, tgt.financial ? 'Not meaningful for financial companies.' : 'Target revenue not available.');
  return out;
}

module.exports = { __GRID_WACC_LEN: GRID_WACC.length, GRID_WACC, GRID_TG, reverseGrid, dcf, path, valuate, valuationCall, projection3, projectionCases, outcomeTable, businessTranslation, reverseSummary, defaultAssumptions, sanitizeAssumptions, impliedRanges, reverseGrowth, reverseMargin, reverseWacc, sensitivity, FORMULA_TEXT, clamp, YEARS };
