'use strict';
// Deterministic synthesis of the seven module outputs into one memo object (no LLM). All narrative is rule-based/templated from computed facts.
const F = require('./fmt');
const M = require('./model');
const { buildDecision } = require('./decision');
const { buildStory } = require('./story');
const { buildFreshness } = require('./freshness');
const { ApiError } = require('../http');
const { STAGES, TITLES } = require('./stages');

const VERSION = '0.7.0';

function srcKey(s) { return s.accn || s.url || s.label; }

function buildSources(modules) {
  const map = new Map();
  const add = s => { if (!s) return; const k = srcKey(s); if (!k) return; if (!map.has(k)) map.set(k, { ...s }); else { const o = map.get(k); o.asOf = o.asOf && s.asOf && s.asOf > o.asOf ? s.asOf : (o.asOf || s.asOf); if (!o.period && s.period) o.period = s.period; } };
  for (const m of Object.values(modules)) { if (!m || !m.ok) continue; (m.sources || []).forEach(add); (m.numbers || []).forEach(n => add(n.src)); }
  const order = s => (s.peer ? 6 : s.kind === 'sec' ? (s.form === '10-K' ? 0 : s.form === '10-Q' ? 1 : /^8-K|DEF/.test(s.form || '') ? 3 : s.form === '4' ? 4 : 2) : 5);
  const arr = [...map.values()].sort((a, b) => order(a) - order(b) || String(b.filed || b.asOf || '').localeCompare(String(a.filed || a.asOf || '')));
  // collapse noisy classes: keep all periodic reports, dedupe Form 4/8-K to the sample (they are still linked from their sections)
  arr.forEach((s, i) => { s.id = 'S' + (i + 1); if (s.kind === 'sec' && s.period) s.asOf = s.period; }); // source-level as-of = period of report
  const byKey = new Map(arr.map(s => [srcKey(s), s]));
  return { list: arr, id: s => (s && byKey.get(srcKey(s)) ? byKey.get(srcKey(s)).id : null), get: s => (s ? byKey.get(srcKey(s)) : null) };
}

function approxEq(a, b, tol = 1e-6) { return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b)); }

// source object (with link) for a filing reference, taken from the sources the modules already carry, else built from the accession
function makeSrcOf(allNums, entity) {
  const srcByAccn = new Map();
  for (const n of allNums) if (n.src && n.src.accn && n.src.url && !srcByAccn.has(n.src.accn)) srcByAccn.set(n.src.accn, n.src);
  return c => { if (!c || !c.accn) return null; return srcByAccn.get(c.accn) || { kind: 'sec', accn: c.accn, form: c.form || null, filed: c.filed || null, asOf: c.end || null, url: `https://www.sec.gov/Archives/edgar/data/${Number(entity.cik)}/${String(c.accn).replace(/-/g, '')}/${c.accn}-index.htm` }; };
}

function assemble({ modules, depth = 'standard', assumptions: assumptionsIn, ticker, today }) {
  const missing = STAGES.filter(s => !modules[s]);
  if (missing.length === STAGES.length) throw new ApiError(400, 'no_modules', 'POST body must include "modules" with the stage outputs.');
  const okMods = Object.fromEntries(Object.entries(modules).filter(([, m]) => m && m.ok));
  const failed = STAGES.filter(s => !okMods[s]);
  const fil = okMods.filings && okMods.filings.data, fin = okMods.financials && okMods.financials.data, val = okMods.valuation && okMods.valuation.data, moat = okMods.moat && okMods.moat.data, mg = okMods.management && okMods.management.data, rk = okMods.risks && okMods.risks.data, nw = okMods.news && okMods.news.data;
  if (!fin) throw new ApiError(422, 'no_financials', 'The financial-statements module failed, so a memo cannot be assembled for ' + ticker + '.');
  const gaps = [];
  for (const s of failed) gaps.push({ section: TITLES[s], text: `Module "${TITLES[s]}" did not complete${modules[s] && modules[s].error ? ': ' + modules[s].error : ''}. Dependent sections are empty.` });
  for (const [k, m] of Object.entries(okMods)) for (const g of m.gaps || []) gaps.push({ section: TITLES[k] || 'Sector', text: k === 'sector' ? g : g.replace(/^[^:]+:\s*/, '') });

  // ---- data-lag warning (audit finding): SEC's XBRL companyfacts API can trail the newest 10-Q/10-K by days or weeks.
  const warnings = [];
  try {
    const latestP = [fil && fil.latest_10q && fil.latest_10q.period, fil && fil.latest_10k && fil.latest_10k.period].filter(Boolean).sort().pop();
    const lc = fin && fin.ltm && (fin.ltm.netIncome || fin.ltm.revenue);
    const dataEnd = lc ? lc.periodEnd : null;
    if (latestP && dataEnd && Date.parse(latestP) - Date.parse(dataEnd) > 20 * 86400000) {
      const nf = fil.latest_10q && fil.latest_10q.period === latestP ? fil.latest_10q : fil.latest_10k;
      warnings.push(`DATA LAG: the latest periodic report on EDGAR is the ${nf.form} for the period ended ${latestP} (accession ${nf.accession}), but SEC's XBRL API does not include it yet, so the financial figures below are as of ${dataEnd} (the periods are labelled on every figure). Re-run in a few days or check that filing directly.`);
    }
    const sp = fin && fin.supplement;
    if (sp && sp.added) warnings.push(`NEWEST FILING READ DIRECTLY: SEC's XBRL API had not added the ${sp.form} for the period ended ${sp.period} (accession ${sp.accn}, filed ${sp.filed}) when this memo was made, so its figures were read from that filing's own inline XBRL (${sp.url}). The latest-twelve-months figures therefore run to ${sp.period}.`);
  } catch (e) { /* ignore */ }
  for (const g of (okMods.sector && okMods.sector.data && okMods.sector.data.warnings) || []) warnings.push(g);
  const S = buildSources(okMods);
  const t = val && val.target ? val.target : {};
  const price = t.price;
  const entity = fil ? fil.entity : { name: ticker, ticker };

  // ---- assumptions
  const revCagr = fin.growth && fin.growth.revenueCagr;
  const defaults = M.defaultAssumptions();
  const { assumptions, errors } = M.sanitizeAssumptions(assumptionsIn, defaults);
  if (errors.length) throw new ApiError(400, 'bad_assumptions', 'Invalid assumptions: ' + errors.join('; '));

  // ---- DCF
  // the DCF's starting margin is FCF / revenue of the SAME period: free cash flow is not rolled forward, so revenue is the 10-Q LTM when it was
  const revLtm = fin.ltm && fin.ltm.revenue;
  const inputs = { financial: fin.financial, rev0: revLtm && revLtm.rolled && revLtm.base ? revLtm.base.v : (t.revenue != null ? t.revenue * 1e6 : null), fcf0: fin.ltm && fin.ltm.fcf ? fin.ltm.fcf.v : null, debt: (t.debt || 0) * 1e6, pref: (t.pref || 0) * 1e6, mi: (t.mi || 0) * 1e6, cash: (t.cash || 0) * 1e6, shares: t.shares_m != null ? t.shares_m * 1e6 : null };
  // model works in raw USD; per-share is unit-consistent
  const vm = M.valuate({ inputs, assumptions, price });
  const model = { ...vm, assumptions, defaults, inputs };
  if (!vm.available) gaps.push({ section: 'Valuation', text: 'DCF not computed - ' + vm.reason });

  // ---- decision numbers, 3-year projection (editable), reverse DCF summary
  const decision = buildDecision({ fin, moat, assumptions, capm: val && val.capm });
  let projection;
  try { projection = M.projection3({ rev0: inputs.rev0, fcf0: inputs.fcf0, assumptions, user: assumptionsIn && assumptionsIn.projection }); }
  catch (e) { throw new ApiError(400, 'bad_assumptions', 'Invalid projection input: ' + e.message); }
  const reverse_summary = M.reverseSummary(vm, price, assumptions);
  // the company's own history and shareholder yield: filed figures and arithmetic on them, never estimates
  const H = require('./history');
  const histYears = fin.hist_years || fin.years || [];
  const history = fin.financial ? { available: false, reason: 'NOT_APPLICABLE_SECTOR: for a bank or insurer revenue, free cash flow and net debt are not meaningful (cash flow is dominated by deposits, lending and trading).', rows: [] } : H.buildHistory(histYears, fin.basis || null);
  const shareholder_yield = fin.financial ? { available: false, reason: 'NOT_APPLICABLE_SECTOR: the change in total debt and free cash flow are not meaningful for a bank or insurer.', rows: [] } : H.buildYield(histYears, t.mcap != null ? t.mcap * 1e6 : null);
  const scorecard = fin.financial ? { available: false, reason: 'NOT_APPLICABLE_SECTOR: free cash flow and net debt are not meaningful for a bank or insurer.', rows: [] } : require('./scorecard').buildScorecard(histYears, mg && mg.capital_allocation);
  const y0f = fin.years && fin.years[0];
  const cases = M.projectionCases({ vm, assumptions, user: assumptionsIn && assumptionsIn.projection, cash: { dividends: y0f && y0f.dividends ? y0f.dividends.v : null, buybacks: y0f && y0f.buybacks ? y0f.buybacks.v : null } });
  const outcome_table = M.outcomeTable(vm, price, assumptions);
  const business_translation = M.businessTranslation(vm, price, assumptions, { revenue_history: (fin.years || []).map(y => ({ fy: y.fy, revenue: y.revenue ? y.revenue.v : null })), rev_cagr: fin.growth && fin.growth.revenueCagr, rev_cagr_years: fin.growth && fin.growth.revenueCagrYears });

  // ---- multiples-implied ranges
  const tgt = { ebitda: t.ebitda != null ? t.ebitda * 1e6 : null, eps: t.eps, revenue: t.revenue != null ? t.revenue * 1e6 : null, financial: fin.financial };
  const bridge = { debt: inputs.debt, pref: inputs.pref, mi: inputs.mi, cash: inputs.cash, shares: inputs.shares };
  const implied = val && val.peer_stats ? M.impliedRanges({ stats: val.peer_stats, tgt, bridge }) : [];
  for (const r of implied) if (r.reason) gaps.push({ section: 'Valuation', text: `${r.label} range not computed - ${r.reason}` });

  // ---- football field
  const ff = [];
  if (val && val.price && val.price.low52 && val.price.high52) ff.push({ label: '52-week range (closes)', low: val.price.low52.v, mid: price, high: val.price.high52.v, note: `${val.price.low52.date} to ${val.price.high52.date}; mid = current price`, kind: 'market' });
  if (vm.available && ['bear', 'base', 'bull'].every(k => vm.scenarios[k].perShare != null)) {
    const sc = vm.scenarios;
    const vals = ['bear', 'base', 'bull'].map(k => sc[k].perShare);
    ff.push({ label: 'DCF scenarios (bear-bull)', low: Math.min(...vals), mid: sc.base.perShare, high: Math.max(...vals), note: 'your assumptions; mid = base', kind: 'dcf' });
  }
  for (const r of implied) if (r.low != null && r.high != null) ff.push({ label: r.label, low: Math.min(r.low, r.high), mid: r.mid, high: Math.max(r.low, r.high), note: `${r.n} peers; mid = peer median`, kind: 'multiple' });
  const football = { price, items: ff, weighted: vm.available ? vm.weighted : null };

  // ---- valuation call
  // Label policy (model.valuationCall): withheld unless the user set base growth, WACC and terminal growth.
  const vc = M.valuationCall(vm, price, assumptions);
  const call = vc.call, callWithheld = vc.withheld, outcomes = vc.outcomes;

  // ---- computed checks on the model (recomputation)
  const mchecks = [];
  const mnums = [];
  if (vm.available) {
    // sensitivity: any cell recomputed independently must equal the grid cell (no cell stands for a base case)
    {
      const bb = assumptions.scenarios.base, g0 = vm.sens.grid[0][0];
      const chk = M.dcf({ ...vm.base, g: bb.growth, tg: vm.sens.tgs[0], mT: vm.m0 + (bb.marginDelta == null ? 0 : bb.marginDelta), wacc: vm.sens.waccs[0] }).perShare;
      mchecks.push({ key: 'model.sens_cell', label: 'Sensitivity grid: a cell recomputed independently equals the grid', status: approxEq(chk, g0) ? 'PASS' : 'FAIL', detail: `${F.px(chk)} vs ${F.px(g0)}` });
    }
    if (vm.weighted != null) {
      const w = ['bear', 'base', 'bull'].reduce((s, k) => s + vm.scenarios[k].prob * vm.scenarios[k].perShare, 0);
      mchecks.push({ key: 'model.weighted', label: 'Probability-weighted value recomputed; probabilities sum to 100%', status: approxEq(w, vm.weighted) && Math.abs(['bear', 'base', 'bull'].reduce((s, k) => s + vm.scenarios[k].prob, 0) - 1) < 0.002 ? 'PASS' : 'FAIL', detail: `${F.px(w)}` });
    }
    if (vm.reverse && vm.reverse.impliedGrowth != null) {
      const bb = assumptions.scenarios.base;
      const chk = M.dcf({ ...vm.base, g: vm.reverse.impliedGrowth, tg: bb.tg, mT: vm.m0 + (bb.marginDelta == null ? 0 : bb.marginDelta), wacc: bb.wacc }).perShare;
      mchecks.push({ key: 'model.reverse', label: 'Reverse DCF: implied growth re-inserted into the DCF reproduces the share price', status: Math.abs(chk - price) < 0.01 ? 'PASS' : 'FAIL', detail: `${F.px(chk)} vs price ${F.px(price)}` });
    }
    const mdl = (key, label, v, unit, disp, method) => mnums.push({ section: 'Model', key, label, value: v, unit, display: disp, src: null, status: 'MODEL', method, detail: null });
    const pf = k => assumptions.scenarios[k];
    for (const k of ['bear', 'base', 'bull']) if (vm.scenarios[k].perShare != null) mdl(`model.${k}`, `${vm.scenarios[k].name} DCF value per share`, vm.scenarios[k].perShare, 'USD', F.px(vm.scenarios[k].perShare), `DCF with your assumptions: growth ${F.pct(pf(k).growth)}, WACC ${F.pct(pf(k).wacc)}, terminal ${F.pct(pf(k).tg)}, year-10 FCF margin ${F.pct(vm.scenarios[k].mT)} (${pf(k).marginDelta == null ? 'held at the filed LTM FCF margin' : 'LTM margin ' + F.pctS(pf(k).marginDelta) + ' pp'}); revenue and FCF base from the filings`);
    if (vm.weighted != null) mdl('model.weighted', 'Probability-weighted DCF value per share', vm.weighted, 'USD', F.px(vm.weighted), `Sum of probability x value; probabilities ${['bear', 'base', 'bull'].map(k => F.pct(pf(k).prob, 0)).join('/')} (yours)`);
    if (vm.reverse && vm.reverse.impliedGrowth != null) mdl('model.reverse_g', 'Reverse DCF: implied FCF/revenue growth, years 1-5', vm.reverse.impliedGrowth, '%', F.pct(vm.reverse.impliedGrowth), 'Solved by bisection so that DCF value = current price (your WACC, terminal growth and margin path)');
  }
  // reverse DCF over the range of discount rates: needs no assumption from the user, so it is always there when revenue, FCF and price are
  if (vm.reverseGrid && vm.reverseGrid.grid) {
    const g = vm.reverseGrid, vals = g.grid.flat().filter(x => x != null);
    if (vals.length) {
      const how = `Solved by bisection so that DCF value per share = the current price; FCF margin held at the filed LTM FCF margin; WACC ${F.pct(g.waccs[0])}-${F.pct(g.waccs[g.waccs.length - 1])} and terminal growth ${F.pct(g.tgs[0])}-${F.pct(g.tgs[g.tgs.length - 1])} are a range to look across, not assumptions`;
      mnums.push({ section: 'Model', key: 'model.reverse_low', label: 'Reverse DCF: lowest implied growth, years 1-5 (across the WACC / terminal-growth range)', value: Math.min(...vals), unit: '%', display: F.pct(Math.min(...vals)), src: null, status: 'MODEL', method: how, detail: null });
      mnums.push({ section: 'Model', key: 'model.reverse_high', label: 'Reverse DCF: highest implied growth, years 1-5 (across the WACC / terminal-growth range)', value: Math.max(...vals), unit: '%', display: F.pct(Math.max(...vals)), src: null, status: 'MODEL', method: how, detail: null });
    }
  }
  for (const c of mchecks) if (c.status === 'FAIL') gaps.push({ section: 'Valuation', text: 'Model check FAILED: ' + c.label });

  // ---- beliefs (what we need to believe) - computed from the reverse DCF
  const beliefs = [];
  if (vm.available && vm.reverse) {
    const r = vm.reverse, b = assumptions.scenarios.base;
    const hist = revCagr;
    if (r.impliedGrowth != null) beliefs.push({ text: `Revenue (and FCF at the current ${F.pct(vm.m0)} FCF margin) must grow about ${F.pct(r.impliedGrowth)} a year for 5 years, then fade to ${F.pct(b.tg)} by year 10, at a ${F.pct(b.wacc)} WACC.`, test: `Compare with the ${revCagr != null ? F.pct(hist) + ' revenue CAGR over the last ' + fin.growth.revenueCagrYears + ' fiscal year(s)' : 'revenue history (not available)'}${fin.growth.fcfCagr != null ? ' and ' + F.pct(fin.growth.fcfCagr) + ' FCF CAGR' : ''}.`, tag: 'E' });
    else beliefs.push({ text: 'Reverse DCF could not solve for an implied growth rate within -50%..+100% (price is outside the model range).', test: 'Review inputs and assumptions.', tag: 'E' });
    if (r.impliedMargin != null) beliefs.push({ text: `Alternatively, at the base-case ${F.pct(b.growth)} growth, the year-10 FCF margin must reach about ${F.pct(r.impliedMargin)} (today: ${F.pct(vm.m0)}).`, test: 'Compare with the margin history in the financial table and with peer margins.', tag: 'E' });
    if (r.impliedWacc != null) beliefs.push({ text: `Or, at base-case growth and margins, the market discount rate is about ${F.pct(r.impliedWacc)} (your WACC: ${F.pct(b.wacc)}).`, test: 'Compare with your own view of the cost of capital.', tag: 'E' });
  } else if (price && vm.reverseGrid && reverse_summary.mode === 'range') {
    beliefs.push({ text: reverse_summary.headline, test: `Compare with the company's own history: revenue growth over 3 and 5 years is shown in the valuation section (historical, not a forecast).`, tag: 'E' });
  } else if (price && !vm.available) beliefs.push({ text: 'Reverse DCF is not available (' + (vm.reason || 'no DCF') + ').', test: 'Use the multiples-implied ranges and book-value metrics instead.', tag: 'E' });

  // ---- rule-based summary
  const name = entity.name || ticker;
  const L = fin.ltm || {};
  let thesis;
  if (fin.financial) thesis = `${name} (${entity.ticker}) is a financial company (${entity.industry || 'SIC ' + fin.sic}). Latest-twelve-month net income is ${F.usdm(t.ni)}${t.eps != null ? ' (diluted EPS ' + F.px(t.eps) + ')' : ''}${t.roe != null ? ', return on equity ' + F.pct(t.roe) : ''}${t.pb != null ? ', and the shares trade at ' + F.mult(t.pb, 2) + ' book value' : ''}${t.pe != null ? ' and ' + F.mult(t.pe) + ' earnings' : ''}.`;
  else thesis = `${name} (${entity.ticker}) is a company classified by the SEC under ${entity.industry ? 'SIC ' + fin.sic + ' (' + entity.industry + ')' : 'no SIC code'}. Over the last twelve months it generated revenue of ${F.usdm(t.revenue)}${t.rev_growth != null ? ' (' + F.pctS(t.rev_growth) + ' vs the prior-year period)' : ''}, ${t.op_margin != null ? 'an operating margin of ' + F.pct(t.op_margin) : 'operating margin not available'}, and ${t.fcf != null ? 'free cash flow of ' + F.usdm(t.fcf) + ' (' + F.pct(t.fcf_margin) + ' of revenue)' : 'free cash flow that could not be derived from XBRL'}.`;
  const ps = val && val.peer_stats;
  const med = k => (ps && ps[k] && ps[k].median != null ? ps[k].median : null);
  let callText;
  const mult = `At ${F.px(price)}, ${fin.financial ? '' : 'EV/EBITDA is ' + F.mult(t.ev_ebitda) + (med('ev_to_ebitda') != null ? ' (peer median ' + F.mult(med('ev_to_ebitda')) + ')' : '') + ' and '}P/E is ${F.mult(t.pe)}${med('pe_ratio') != null ? ' (peer median ' + F.mult(med('pe_ratio')) + ')' : ''}.`;
  if (call) {
    callText = `${mult} Using the growth, WACC and terminal-growth inputs you set, the probability-weighted DCF value is ${F.px(vm.weighted)} per share (${F.pctS(call.delta)} vs price). The framework screens the stock as {CALL} (rule: within +/-${F.pct(call.threshold, 0)} of price = fairly valued).`;
  } else if (price && outcomes) {
    callText = `${mult} No valuation label is applied. ${outcomes.undervalued.text} ${outcomes.overvalued.text}`;
  } else if (price) callText = `${mult} A DCF-based valuation call is not available: ${String((callWithheld && callWithheld.reason) || vm.reason || 'inputs missing').replace(/\.$/, '')}.`;
  else callText = 'Price was unavailable, so no valuation call is made.';
  // biggest risk (rule-based)
  let risk = null;
  const flags = (rk && rk.flags ? rk.flags : []).filter(f => f.triggered).sort((a, b) => b.score - a.score);
  if (flags.length) risk = { text: flags[0].text, basis: 'rule-based flag' };
  else if (vm.available && vm.reverse && vm.reverse.impliedGrowth != null && revCagr != null && vm.reverse.impliedGrowth > Math.max(revCagr, 0) + 0.03) risk = { text: `Expectations risk: the share price implies ${F.pct(vm.reverse.impliedGrowth)} annual growth for 5 years versus a ${F.pct(revCagr)} historical revenue CAGR.`, basis: 'rule-based (reverse DCF vs history)' };
  else if (rk && rk.headings && rk.headings.length) risk = { text: `None of this memo's rule-based risk screens fired (that is not evidence of low risk; see the evidence against and the risk section). The company's own first-listed risk factor (10-K Item 1A): "${rk.headings[0].text}"`, basis: 'first-listed 10-K risk factor, verbatim; order in the filing is not a severity ranking' };
  else risk = { text: 'None of the rule-based risk screens fired and no risk-factor headings were extracted; the analyst must identify the key risk (see the evidence against).', basis: 'none' };
  const summary = { thesis, callText, call, risk };

  // ---- numbers + verification
  const allNums = [];
  for (const [k, m] of Object.entries(okMods)) for (const n of m.numbers || []) allNums.push({ ...n, module: k });
  for (const n of mnums) allNums.push({ ...n, module: 'model' });
  for (const k of ['bear', 'base', 'bull']) for (const f of ['growth', 'wacc', 'tg', 'prob']) {
    const s = assumptions.scenarios[k];
    if (s[f] == null) continue; // not set by the user: nothing is registered, the memo prints "not set"
    allNums.push({ section: 'Assumptions', key: `assume.${k}.${f}`, label: `${s.name} ${{ growth: 'growth years 1-5', wacc: 'WACC', tg: 'terminal growth', prob: 'probability' }[f]}`, value: s[f], unit: '%', display: s[f] == null ? 'not set' : F.pct(s[f]), src: null, status: 'ASSUMPTION', method: 'Your input - not from a filing and not a forecast of this tool', detail: null, module: 'model' });
  }
  // register: history and shareholder-yield figures, each with the filing it comes from and the formula
  {
    const srcOne = makeSrcOf(allNums, entity);
    const srcOf = (...cells) => srcOne(cells.find(x => x && x.accn));
    const reg = (key, label, v, unit, disp, cells, formula, extra = '') => { if (v == null || !isFinite(v)) return; if (unit === 'USD m') v = v / 1e6; /* the register holds USD m for money */ const src = srcOf(...cells); allNums.push({ section: 'History and yield', key, label, value: v, unit, display: disp, src, status: src ? 'DERIVED' : 'UNVERIFIED', method: `Computed: ${formula}.${extra}`, detail: null, module: 'financials' }); };
    if (history.available) {
      for (const c of [history.cagr3, history.cagr5]) if (c.v != null) reg(`hist.cagr${c.years}`, `Revenue CAGR over ${c.years} fiscal years (FY${c.from_fy} to FY${c.to_fy}) - historical, not a forecast`, c.v, '%', F.pct(c.v), [c.cells.to, c.cells.from], c.formula);
      const r0 = history.rows[0];
      if (r0) {
        const c = r0.cells;
        reg(`hist.fy${r0.fy}.op_margin`, `Operating margin FY${r0.fy}`, r0.op_margin, '%', F.pct(r0.op_margin), [c.operatingIncome, c.revenue], 'operating income / revenue');
        reg(`hist.fy${r0.fy}.fcf_margin`, `FCF margin FY${r0.fy}`, r0.fcf_margin, '%', F.pct(r0.fcf_margin), [c.fcf, c.revenue], '(operating cash flow - capital expenditure) / revenue');
        reg(`hist.fy${r0.fy}.fcf_conversion`, `FCF conversion FY${r0.fy} (FCF / net income)`, r0.fcf_conversion, 'x', F.mult(r0.fcf_conversion, 2), [c.fcf, c.netIncome], 'FCF / net income');
      }
    }
    if (shareholder_yield.available) {
      for (const r of shareholder_yield.rows) {
        const c = r.cells, y = `FY${r.fy}`;
        reg(`yield.fy${r.fy}.net_repurchases`, `Net share repurchases ${y}`, r.net_repurchases, 'USD m', F.usdm(r.net_repurchases / 1e6), [c.buybacks, c.stockIssued], r.issuance_tagged ? 'share repurchases - proceeds from issuing shares' : 'share repurchases (issuance proceeds are not tagged by the issuer, so gross repurchases are used)');
        reg(`yield.fy${r.fy}.debt_paydown`, `Change in total debt (borrowing is negative) ${y}`, r.debt_change, 'USD m', F.usdm(r.debt_change / 1e6), [c.debt, c.debtPrior], `total debt FY${r.fy - 1} year-end - total debt FY${r.fy} year-end`);
        reg(`yield.fy${r.fy}.total`, `Dividends + net repurchases + change in total debt ${y}`, r.total, 'USD m', F.usdm(r.total / 1e6), [c.dividends, c.buybacks], 'dividends paid + net share repurchases + change in total debt (borrowing is negative)');
        reg(`yield.fy${r.fy}.yield`, `Shareholder yield ${y}`, r.yield, '%', F.pct(r.yield, 2), [c.dividends, c.buybacks], `(dividends paid + net share repurchases + change in total debt (borrowing is negative)) / market cap ${F.usdm(shareholder_yield.market_cap / 1e6)}`, ' Market cap = today\'s price (secondary feed) x cover-page shares.');
        reg(`yield.fy${r.fy}.fcf_yield`, `FCF yield ${y}`, r.fcf_yield, '%', F.pct(r.fcf_yield, 2), [c.fcf], `FCF / market cap ${F.usdm(shareholder_yield.market_cap / 1e6)}`, ' Market cap = today\'s price (secondary feed) x cover-page shares.');
        reg(`yield.fy${r.fy}.fcf_conversion`, `FCF conversion ${y} (FCF / net income)`, r.fcf_conversion, 'x', F.mult(r.fcf_conversion, 2), [c.fcf, c.netIncome], 'FCF / net income');
      }
    }
  }
  // bull and bear evidence from the tables above (sign rules on filed figures; no forecast, no target)
  const cases_evidence = require('./cases').buildCases({ history, shareholder_yield, scorecard, moat, latest_quarter: fil && fil.latest_quarter || null, reverse_summary, fin, decision, target: t, val, srcOf: makeSrcOf(allNums, entity), entityName: entity.name, priceSrc: (allNums.find(n => n.key === 'px.last') || {}).src || null });
  for (const n of allNums) { const sid = n.src ? S.id(n.src) : null; n.sid = sid; if (n.src && sid) n.src = { ...n.src, id: sid }; }
  const checks = [];
  for (const [k, m] of Object.entries(okMods)) for (const c of m.checks || []) checks.push({ ...c, module: k });
  for (const c of mchecks) checks.push({ ...c, module: 'model' });
  const cnt = s => allNums.filter(n => n.status === s).length;
  const verification = {
    verified: cnt('VERIFIED'), sourced: cnt('SOURCED'), unverified: cnt('UNVERIFIED'), derived: cnt('DERIVED'), flagged: cnt('FLAGGED'), notfound: cnt('NOT_FOUND'), model: cnt('MODEL'), assumptions: cnt('ASSUMPTION'),
    total: allNums.filter(n => ['VERIFIED', 'SOURCED', 'UNVERIFIED', 'DERIVED'].includes(n.status)).length,
    checks_pass: checks.filter(c => c.status === 'PASS').length, checks_fail: checks.filter(c => c.status === 'FAIL').length, checks_nf: checks.filter(c => c.status === 'NOT_FOUND').length,
    definition: 'VERIFIED = an independent cross-check passed (figure located in the filing text, accounting identity, or recomputation from displayed components). SOURCED = taken from the primary filing/feed, no independent cross-check run. UNVERIFIED = cross-check failed or single secondary source. DERIVED = computed by this tool from tagged filing figures because the issuer does not tag the line (formula and components shown; cross-checked bottom-up where possible). FLAGGED = withheld because a plausibility check failed (reason shown). MODEL = output of the stated-assumption model. ASSUMPTION = adjustable input. "Numbers verified X / Y": Y counts VERIFIED + SOURCED + UNVERIFIED data points.',
  };
  Object.assign(verification, verificationHeadline(allNums));
  for (const n of allNums) if (n.status === 'NOT_FOUND') gaps.push({ section: n.section, text: `${n.label}: not found${n.detail ? ' - ' + n.detail : ''}` });
  for (const n of allNums) if (n.status === 'UNVERIFIED' && /FAILED/.test(n.method || '')) gaps.push({ section: n.section, text: `${n.label}: UNVERIFIED - ${n.method}` });
  // dedupe gaps
  const seen = new Set(); const gapsU = [];
  for (const g of gaps) { const k = g.text; if (seen.has(k)) continue; seen.add(k); gapsU.push(g); }

  // snapshot for quarterly update diffs
  const snapshot = {
    schema: 'analyst-tools-snapshot/1', version: VERSION, ticker: entity.ticker, name: entity.name, generated: new Date().toISOString(), as_of: today || new Date().toISOString().slice(0, 10), depth,
    latest_10k: fil && fil.latest_10k ? { accession: fil.latest_10k.accession, filed: fil.latest_10k.filed } : null, latest_10q: fil && fil.latest_10q ? { accession: fil.latest_10q.accession, filed: fil.latest_10q.filed, period: fil.latest_10q.period } : null,
    metrics: {
      price: t.price, market_cap_m: t.mcap, ev_m: t.ev, revenue_ltm_m: t.revenue, revenue_growth: t.rev_growth, gross_margin: t.gross_margin, op_margin: t.op_margin, ebitda_margin: t.ebitda_margin, net_margin: t.net_margin, fcf_ltm_m: t.fcf, fcf_margin: t.fcf_margin, net_income_ltm_m: t.ni, eps_ltm: t.eps,
      ev_ebitda: t.ev_ebitda, pe: t.pe, ev_rev: t.ev_rev, p_fcf: t.p_fcf, fcf_yield: t.fcf_yield, pb: t.pb, roe: t.roe,
      shares_m: t.shares_m, net_debt_m: t.debt != null && t.cash != null ? t.debt + (t.pref || 0) + (t.mi || 0) - t.cash : null,
      peer_median_ev_ebitda: med('ev_to_ebitda'), peer_median_pe: med('pe_ratio'),
      dcf_bear: vm.available ? vm.scenarios.bear.perShare : null, dcf_base: vm.available ? vm.scenarios.base.perShare : null, dcf_bull: vm.available ? vm.scenarios.bull.perShare : null, dcf_weighted: vm.available ? vm.weighted : null,
      reverse_dcf_growth: vm.available && vm.reverse ? vm.reverse.impliedGrowth : null, valuation_call: call ? call.key : null,
      form4_filings_12m: mg && mg.insiders ? mg.insiders.form4_filings_in_window : null,
    },
    assumptions: { bear: assumptions.scenarios.bear, base: assumptions.scenarios.base, bull: assumptions.scenarios.bull },
    risk_headings: rk && rk.headings ? rk.headings.map(h => h.text) : [],
    going_concern_found: rk && rk.going_concern ? rk.going_concern.found : null,
    business_text_head: moat && moat.business && moat.business.text && !moat.business.fallback ? moat.business.text.replace(/\s+/g, ' ').toLowerCase().slice(0, 220) : null,
    accounting_policies_head: rk && rk.accounting_policies ? rk.accounting_policies.replace(/\s+/g, ' ').toLowerCase().slice(0, 220) : null,
    gaps_count: gapsU.length, verified: verification.verified, total_numbers: verification.total,
  };

  const freshness = buildFreshness({ fil, fin, val, moat, mg, nw, latest_quarter: fil && fil.latest_quarter || null, today: today || new Date().toISOString().slice(0, 10) });
  const story = buildStory({ quarter: fil && fil.latest_quarter || null, data: { fin, moat, rk }, decision, reverse_summary, assumptions_are_placeholders: !assumptions.userSet, model: { assumptions }, target: t });

  return {
    schema: 'analyst-tools-memo/1', version: VERSION, build: require('../build-info').buildInfo(), depth, ticker: entity.ticker, as_of: today || new Date().toISOString().slice(0, 10), generated_at: new Date().toISOString(),
    entity, modules: Object.fromEntries(Object.entries(okMods).map(([k, m]) => [k, { title: m.title, ms: m.ms, summary: m.summary, counts: m.counts }])), failed_modules: failed,
    data: { fil, fin, val, moat, mg, rk, nw }, target: t, model, implied, football, call, story, freshness, decision, projection, cases, outcome_table, business_translation, reverse_summary, reverse_grid: vm.reverseGrid || null, evidence: cases_evidence, history, shareholder_yield, scorecard, latest_quarter: fil && fil.latest_quarter || null, call_withheld: callWithheld, outcomes, assumptions_are_placeholders: !assumptions.userSet, summary, beliefs,
    numbers: allNums, checks, verification, gaps: gapsU, sources: S.list, sid: undefined,
    sector: okMods.sector ? okMods.sector.data : null, warnings,
    snapshot,
  };
}

const CALL_DEFAULT = { under: 'undervalued', fair: 'fairly valued', over: 'overvalued' };
function fillCall(text, call, labels) { const l = Object.assign({}, CALL_DEFAULT, labels || {}); return String(text).replace('{CALL}', call ? '"' + l[call.key] + '"' : 'n/a'); }
// headline: "all N figures sourced to a filing; X% also independently cross-checked". "Filing-sourced" means the figure carries an SEC filing as its
// source and is not an estimate; price, rate and beta figures come from secondary feeds and are counted separately, never folded into N.
function verificationHeadline(allNums) {
  const dataPts = allNums.filter(n => ['VERIFIED', 'SOURCED', 'UNVERIFIED', 'DERIVED'].includes(n.status));
  const fromFiling = n => n.src && n.src.kind === 'sec' && !/^ESTIMATE/i.test(n.method || '');
  const filing = dataPts.filter(fromFiling), verifiedF = filing.filter(n => n.status === 'VERIFIED').length;
  const other = dataPts.length - filing.length;
  const pct = filing.length ? Math.round(verifiedF / filing.length * 100) : 0;
  return {
    filing_sourced: filing.length, verified_filing: verifiedF, not_filing: other, pct_cross_checked: pct,
    headline: other === 0 ? `All ${filing.length} figures are sourced to a filing; ${pct}% also independently cross-checked.`
      : `${filing.length} figures are sourced to a filing; ${pct}% of them also independently cross-checked. ${other} other figure${other === 1 ? ' is' : 's are'} not from a filing (price, rate and beta from secondary feeds, or an estimate) and ${other === 1 ? 'is' : 'are'} not counted in that percentage.`,
  };
}

module.exports = { verificationHeadline, assemble, VERSION, fillCall, CALL_DEFAULT };
