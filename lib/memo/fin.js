'use strict';
// Normalised financial snapshot from SEC XBRL companyfacts. Every value keeps provenance (accession, form, filed, tag).
// Nothing is estimated: a missing figure is null and the reason is recorded in notes/why.
const X = require('../xbrl');
const { deriveOperatingIncome, deriveLtmOperatingIncome, deriveFromFace, deriveLtmFromFace } = require('./derive');
const { computeDebt, computeDebtFace } = require('./debt');
const { series, annualObs, instantAt, instantLatest, flowLTM, TAGS, SIC_FINANCIAL } = X;

// Ordered fallback tags per metric live in lib/registry/metrics.js (single source of truth).
const T2 = require('../registry/metrics').tagsOf('fin');

const cell = (o, tag) => (o ? { v: o.val, accn: o.accn, form: o.form, filed: o.filed, end: o.end, start: o.start || null, tag: o.tag || tag || null, ...(o.derived ? { derived: true, formula: o.formula } : {}) } : null);

// Depreciation & amortization per fiscal year. Issuers split it differently (one combined element; "other D&A" plus a separate amortization-
// of-intangibles element; depreciation only). Build every layout and take the most complete (largest) one, so that EBITDA is not understated
// when only depreciation is tagged (ABBV: 777M depreciation vs 7,869M with amortization of intangibles).
function daAnnualMap(facts) {
  const perTag = TAGS.da.map(t => annualMap(facts, [t]));
  const other = annualMap(facts, ['OtherDepreciationAndAmortization']), amort = annualMap(facts, X.AMORT_TAGS);
  const plus = (a, b, how) => ({ ...a, val: a.val + b.val, tag: a.tag + '+' + b.tag, derived: true, formula: how });
  const out = new Map();
  for (const end of new Set([...perTag.flatMap(m => [...m.keys()]), ...other.keys()])) {
    const cands = perTag.filter(m => m.has(end)).map(m => m.get(end));
    const am = amort.get(end);
    if (am) {
      if (other.has(end)) cands.push(plus(other.get(end), am, 'other D&A + amortization of intangibles (both XBRL)'));
      for (const c of cands.slice()) if (X.DEPRECIATION_ONLY.includes(c.tag)) cands.push(plus(c, am, 'depreciation + amortization of intangibles (both XBRL)'));
    }
    if (cands.length) out.set(end, cands.reduce((a, c) => (Math.abs(c.val) > Math.abs(a.val) ? c : a)));
  }
  return out;
}

function annualMap(facts, tags, unit = 'USD') {
  const m = new Map();
  for (const tag of tags) for (const o of annualObs(series(facts, tag, unit))) if (!m.has(o.end)) m.set(o.end, { ...o, tag });
  return m;
}

// instant value at `end`; for fiscal-year ends prefer the observation filed in the 10-K itself (not a later 10-Q comparative)
function instAt(facts, tags, end, unit, preferAnnual) {
  if (preferAnnual) {
    for (const tag of tags) {
      const c = series(facts, tag, unit || 'USD').filter(o => !o.start && o.end === end && /^10-K/.test(o.form || ''));
      const o = c.reduce((a, b) => (!a || b.filed > a.filed ? b : a), null);
      if (o) return { ...o, tag };
    }
  }
  return instantAt(facts, tags, end, unit || 'USD');
}

function balanceAt(facts, end, preferAnnual = false, faceDebt = null) {
  const out = { end };
  const instantAt = (f, tags, e, unit) => instAt(f, tags, e, unit, preferAnnual);
  const g = (k, tags, unit) => { const o = instantAt(facts, tags, end, unit); return o ? cell(o) : null; };
  const csti = instantAt(facts, TAGS.cashPlusSTI, end);
  if (csti) out.cash = cell(csti);
  else {
    const c = instantAt(facts, TAGS.cash, end), s = instantAt(facts, TAGS.sti, end);
    if (c || s) out.cash = { v: (c ? c.val : 0) + (s ? s.val : 0), accn: (c || s).accn, form: (c || s).form, filed: (c || s).filed, end, tag: [c && c.tag, s && s.tag].filter(Boolean).join('+') };
  }
  // total debt as presented on the balance sheet (lib/memo/debt.js)
  const pickI = tags => { const o = instantAt(facts, tags, end); return o ? { ...o, val: o.val } : null; };
  const dr = faceDebt ? computeDebtFace(pickI, faceDebt, end) : computeDebt(pickI, TAGS);
  if (faceDebt && dr.missing && dr.missing.length) out.debt_face_incomplete = dr.missing; // buildFin then reads every date the generic way (one method for all years)
  const ref = dr.ref;
  out.debt = dr.found ? { v: dr.debt, accn: ref.accn || (out.assets && out.assets.accn) || null, form: ref.form, filed: ref.filed, end, tag: Object.keys(dr.comps).join('+'), components: dr.comps, ...(dr.face ? { face: true, note: dr.note, missing_concepts: dr.missing } : {}) } : null;
  const pref = instantAt(facts, TAGS.preferred, end), mi = instantAt(facts, TAGS.minority, end);
  out.preferred = pref ? cell(pref) : null; out.minority = mi ? cell(mi) : null;
  out.assets = g('assets', TAGS.assets); out.equity = g('equity', TAGS.equity);
  out.liabilities = g('liab', T2.liabilities); out.liabAndEquity = g('le', T2.liabEq);
  out.deposits = g('dep', T2.deposits); out.loans = g('loans', T2.loans);
  out.receivables = g('recv', T2.receivables); out.inventory = g('inv', T2.inventory); out.payables = g('pay', T2.payables);
  out.sharesBS = g('sh', ['CommonStockSharesOutstanding'], 'shares');
  return out;
}

// LTM for a flow; returns a compact object with provenance
function ltmCell(facts, tags, unit = 'USD', opts = {}) {
  return toLtmCell(flowLTM(facts, tags, unit, opts));
}
function toLtmCell(r) {
  if (!r) return null;
  return { v: r.value, tag: r.tag, ltm: r.ltm, basis: r.basis, periodEnd: r.periodEnd, fyEnd: r.fyEnd, annual: r.annual, form: r.form, filed: r.filed, accn: r.accn, growth: r.growth, growthBasis: r.growthBasis, parts: r.parts };
}


// Restated history (a separation such as JNJ / Kenvue, or a discontinued business): the same fiscal year is reported with different values in different
// 10-Ks. For each year and line, the value used is compared with the value first filed for that period under the same tag; a difference above 2% means the
// year was restated. Two consecutive years are on different bases when one has restated revenue and the other does not; a year whose revenue is
// restated while its net income or operating cash flow is as first filed has mixed lines (its margins are not comparable).
const RESTATE_TOL = 0.02;
function firstFiled(facts, cell) {
  if (!cell || cell.v == null || !cell.tag || !cell.end || /[+\-]|derived/.test(cell.tag)) return null;
  const obs = X.series(facts, cell.tag, cell.tag === 'EarningsPerShareDiluted' ? 'USD/shares' : 'USD').filter(o => o.end === cell.end && (o.start || null) === (cell.start || null) && /^10-K/.test(o.form || ''));
  if (!obs.length) return null;
  return obs.slice().sort((a, b) => (a.filed < b.filed ? -1 : a.filed > b.filed ? 1 : 0))[0];
}
function restatementBasis(facts, years) {
  const per = {}, breaks = [];
  for (const y of years) {
    const o = {};
    for (const k of ['revenue', 'netIncome', 'ocf']) {
      const c = y[k], f0 = firstFiled(facts, c);
      o[k] = f0 && f0.val ? { restated: Math.abs(c.v / f0.val - 1) > RESTATE_TOL, first_value: f0.val, first_accn: f0.accn, first_filed: f0.filed, used_accn: c.accn } : null;
    }
    o.mixed = !!(o.revenue && o.revenue.restated && ((o.netIncome && !o.netIncome.restated) || (o.ocf && !o.ocf.restated)));
    per[y.fy] = o;
  }
  const fys = years.map(y => y.fy).sort((a, b) => b - a);
  // two consecutive years are comparable when one 10-K reports both of the values used (its comparative column puts them on one basis)
  const byFy = new Map(years.map(y => [y.fy, y]));
  const near = (a, b) => a != null && b != null && Math.abs(a / b - 1) <= 0.001;
  for (let i = 0; i < fys.length - 1; i++) {
    const yn = byFy.get(fys[i]), yo = byFy.get(fys[i + 1]), cn = yn.revenue, co = yo.revenue;
    if (!cn || !co || !cn.tag || !co.tag || cn.tag !== co.tag || /[+\-]|derived/.test(cn.tag)) continue;
    const obs = X.series(facts, cn.tag, 'USD').filter(o => /^10-K/.test(o.form || ''));
    const accN = new Set(obs.filter(o => o.end === cn.end && near(o.val, cn.v)).map(o => o.accn)), accO = new Set(obs.filter(o => o.end === co.end && near(o.val, co.v)).map(o => o.accn));
    if (![...accN].some(a => accO.has(a))) breaks.push({ newer: fys[i], older: fys[i + 1] });
  }
  const restatedYears = fys.filter(fy => per[fy].revenue && per[fy].revenue.restated);
  return { per_year: per, breaks, restated_years: restatedYears, note: restatedYears.length ? `Revenue for FY${restatedYears.slice().sort().join(', FY')} is the restated figure from a later 10-K (the first-filed figure differs by more than ${RESTATE_TOL * 100}%), e.g. after a separation or a discontinued business.` : null };
}

function buildFin(facts, sub, nYears = 5, opts = {}) {
  // revenue concept presented on the face of the income statement goes first in the fallback chain (NEE: total operating revenues, not only contract revenue)
  const revChain = opts.faceRevenueConcept ? [opts.faceRevenueConcept, ...TAGS.revenue.filter(t => t !== opts.faceRevenueConcept)] : TAGS.revenue;
  const sic = sub.sic ? String(sub.sic) : null;
  const financial = SIC_FINANCIAL(sic);
  const why = {};
  const M = {
    rev: annualMap(facts, revChain), gross: annualMap(facts, T2.gross), oi: annualMap(facts, TAGS.operatingIncome), da: daAnnualMap(facts),
    ni: annualMap(facts, TAGS.netIncome), eps: annualMap(facts, TAGS.epsDiluted, 'USD/shares'), ocf: annualMap(facts, T2.ocf), capex: annualMap(facts, T2.capex),
    issued: annualMap(facts, ['ProceedsFromIssuanceOfCommonStock']), optEx: annualMap(facts, ['ProceedsFromStockOptionsExercised']), sbc: annualMap(facts, T2.sbc), rd: annualMap(facts, T2.rd), rdTotal: annualMap(facts, T2.rdTotal), dividends: annualMap(facts, T2.dividends), buybacks: annualMap(facts, T2.buybacks),
    intExp: annualMap(facts, T2.intExp), intInc: annualMap(facts, T2.intInc), other: annualMap(facts, T2.other), nonop: annualMap(facts, T2.nonop), sga: annualMap(facts, T2.sga), restr: annualMap(facts, T2.restr), tax: annualMap(facts, T2.tax), pretax: annualMap(facts, T2.pretax), nii: annualMap(facts, T2.nii), prov: annualMap(facts, T2.provision),
    cogs: annualMap(facts, T2.cogs), dil: annualMap(facts, ['WeightedAverageNumberOfDilutedSharesOutstanding', 'WeightedAverageNumberOfSharesOutstandingBasicAndDiluted'], 'shares'), basicSh: annualMap(facts, ['WeightedAverageNumberOfSharesOutstandingBasic'], 'shares'), dps: annualMap(facts, T2.dps, 'USD/shares'), dpsDeclared: annualMap(facts, ['CommonStockDividendsPerShareDeclared'], 'USD/shares'), dpsPaid: annualMap(facts, ['CommonStockDividendsPerShareCashPaid'], 'USD/shares'),
  };
  const hasRdTotal = M.rdTotal.size > 0;
  // non-operating items presented on the income statement (from the 10-K inline XBRL), when the caller supplies them
  const faceItems = opts.face && opts.face.items && opts.face.items.length ? opts.face.items.map(i => ({ tag: i.concept, kind: i.kind, label: i.label, value: i.value })) : null;
  const faceEnd = opts.face && opts.face.pretax ? opts.face.pretax.end : null;
  const faceMaps = faceItems ? faceItems.map(i => annualMap(facts, [i.tag])) : null;
  const ends = [...new Set([...M.ni.keys(), ...M.rev.keys(), ...M.ocf.keys()])].sort().reverse().slice(0, nYears);
  const years = ends.map(end => {
    const c = k => cell(M[k].get(end));
    const rev = financial ? null : c('rev'), da = c('da'), ocf = c('ocf'), capex = c('capex');
    // operating income: reported tag if present for this year, else derived from pre-tax income and the non-operating lines
    let oi = c('oi');
    if (!oi && !financial && faceItems) {
      // issuer-specific (extension) concepts are not in the us-gaap companyfacts: at the 10-K year the value printed on the statement itself is used
      oi = deriveFromFace({ pretax: c('pretax'), items: faceItems.map((i, k) => { let ce = cell(faceMaps[k].get(end)); if (!ce && faceEnd === end && c('pretax')) ce = { v: i.value, tag: i.tag + ' (10-K income statement)', accn: c('pretax').accn, form: c('pretax').form, filed: c('pretax').filed, end }; return { cell: ce, kind: i.kind, label: i.label }; }) }, end);
      if (oi) oi.face = true;
    }
    if (!oi && !financial) oi = deriveOperatingIncome({ pretax: c('pretax'), intExp: c('intExp'), intInc: c('intInc'), other: c('other'), nonop: c('nonop'), rev, cogs: c('cogs'), sga: c('sga'), rd: hasRdTotal ? c('rdTotal') : null, iprd: hasRdTotal ? c('rd') : null, restr: c('restr') }, end);
    // R&D: total-R&D tag when the issuer has one (the plain ResearchAndDevelopmentExpense tag is then the in-process line only)
    const rd = hasRdTotal ? c('rdTotal') : c('rd'), iprd = hasRdTotal ? c('rd') : null;
    const ebitda = !financial && oi && da ? { v: oi.v + da.v, accn: oi.accn, form: oi.form, filed: oi.filed, end, tag: `${oi.tag}+${da.tag}` } : null;
    const fcf = ocf && capex ? { v: ocf.v - capex.v, accn: ocf.accn, form: ocf.form, filed: ocf.filed, end, tag: `${ocf.tag}-${capex.tag}` } : null;
    // dividends per share: declared and cash-paid tags can differ or be wrong (PLD tags 0.03 as "declared"); pick the one consistent with dividends paid / shares
    let dps = c('dps');
    { const dd = cell(M.dpsDeclared.get(end)), dp = cell(M.dpsPaid.get(end)), dv = c('dividends'), sh = cell(M.dil.get(end)) || cell(M.basicSh.get(end));
      const implied = dv && sh && sh.v > 0 ? dv.v / sh.v : null;
      const opts2 = [dd, dp].filter(Boolean);
      if (opts2.length && implied) { opts2.sort((a, b) => Math.abs(a.v - implied) - Math.abs(b.v - implied)); if (!dps || Math.abs(opts2[0].v - implied) < Math.abs(dps.v - implied)) dps = opts2[0]; }
      if (dps && implied) dps = { ...dps, implied_check: implied }; }
    let dilShares = cell(M.dil.get(end));
    if (!dilShares && M.basicSh.get(end)) { const b = cell(M.basicSh.get(end)); dilShares = { ...b, derived: true, tag: b.tag, formula: 'Diluted weighted shares not tagged by the issuer: basic weighted-average shares used (issuers whose diluted EPS equals basic EPS often omit the diluted count)' }; }
    const bal = balanceAt(facts, end, true, opts.faceDebt || null);
    const fy = Number(end.slice(0, 4)) - (Number(end.slice(5, 7)) <= 1 && Number(end.slice(8)) < 10 ? 1 : 0);
    let gross = financial ? null : c('gross');
    if (!gross && !financial && rev && c('cogs')) gross = { v: rev.v - c('cogs').v, tag: 'derived', derived: true, end, accn: rev.accn, form: rev.form, filed: rev.filed, formula: `Gross profit (derived) = revenue - cost of goods sold = ${(rev.v / 1e6).toLocaleString('en-US', { maximumFractionDigits: 0 })} - ${(c('cogs').v / 1e6).toLocaleString('en-US', { maximumFractionDigits: 0 })} USD m (cost of goods sold tag ${c('cogs').tag}; any separately presented amortization is not included)`, components: [{ label: 'Revenue', v: rev.v, tag: rev.tag, accn: rev.accn, sign: '+' }, { label: 'Cost of goods sold', v: c('cogs').v, tag: c('cogs').tag, accn: c('cogs').accn, sign: '-' }] };
    // cash received from issuing shares (new issues and option exercises), when the issuer tags either: used to net share repurchases
    const iss = cell(M.issued.get(end)), opt = cell(M.optEx.get(end));
    const stockIssued = iss && opt ? { ...iss, v: iss.v + opt.v, tag: iss.tag + '+' + opt.tag, derived: true, formula: 'proceeds from issuance of common stock + proceeds from stock options exercised (both XBRL)' } : (iss || opt);
    return { fy, end, stockIssued, revenue: rev, grossProfit: gross, operatingIncome: oi, da, ebitda, netIncome: c('ni'), eps: c('eps'), ocf, capex, fcf, sbc: c('sbc'), rd, iprd, dilShares, dps, dividends: c('dividends'), buybacks: c('buybacks'), tax: c('tax'), pretax: c('pretax'), nii: financial ? c('nii') : null, provision: financial ? c('prov') : null, cogs: financial ? null : c('cogs'), bal };
  });
  if (!years.length) why.all = 'No annual (10-K) XBRL data found.';
  if (financial) why.revenue = 'Bank/insurer/financial (SIC ' + sic + '): revenue, EBITDA, EV and FCF are not meaningful; P/E, P/B, ROE and ROA are shown instead.';

  // LTM
  const niL = ltmCell(facts, TAGS.netIncome);
  // reject stale tags (last reported >400 days before the net-income fiscal year end); see lib/xbrl.js flowCandidates
  const mo = niL && niL.fyEnd ? { minEnd: X.addDays(niL.fyEnd, -400) } : {};
  const lc = (tags, unit = 'USD') => ltmCell(facts, tags, unit, mo);
  const ltm = {
    revenue: financial ? null : lc(revChain), grossProfit: financial ? null : lc(T2.gross), operatingIncome: lc(TAGS.operatingIncome), da: toLtmCell(X.daLTM(facts, mo)),
    netIncome: niL, eps: lc(TAGS.epsDiluted, 'USD/shares'), ocf: lc(T2.ocf), capex: lc(T2.capex), sbc: lc(T2.sbc), rd: hasRdTotal ? lc(T2.rdTotal) : lc(T2.rd),
  };

  // derived LTM operating income when the issuer does not tag OperatingIncomeLoss (or tagged it only for old years)
  if (!financial && !ltm.operatingIncome && faceItems) {
    ltm.operatingIncome = deriveLtmFromFace(lc, T2.pretax, faceItems, years);
    // the statement presents these items but they cannot be rolled forward from XBRL facts (extension concepts): the LATEST FISCAL YEAR figure is used and
    // labelled as such (same convention as every other metric whose year-to-date comparatives are missing) rather than an inconsistent LTM
    const y0 = years[0];
    if (!ltm.operatingIncome && y0 && y0.operatingIncome) {
      const o = y0.operatingIncome;
      ltm.operatingIncome = { ...o, v: o.v, ltm: false, periodEnd: y0.end, fyEnd: y0.end, annual: o.v, basis: `Latest fiscal year ended ${y0.end} (LTM not built: a non-operating item on the income statement is an issuer-specific concept without quarterly facts); ${o.formula || ''}`, growth: null, growthBasis: null, parts: [] };
    }
  }
  if (!financial && !ltm.operatingIncome && !faceItems) ltm.operatingIncome = deriveLtmOperatingIncome(lc, { pretax: T2.pretax, intExp: T2.intExp, intInc: T2.intInc, other: T2.other, nonop: T2.nonop }, years);

  // EBITDA & FCF only when both parts are on the same period basis (else fall back to the latest fiscal year for both)
  const pair = (a, b, op, tagName) => {
    if (!a || !b) return null;
    let x = a.v, y = b.v, basis = a.basis, pe = a.periodEnd, isLtm = a.ltm;
    if (a.periodEnd !== b.periodEnd || a.ltm !== b.ltm) {
      if (a.fyEnd === b.fyEnd) { x = a.annual; y = b.annual; basis = `Latest fiscal year ended ${a.fyEnd} (LTM parts were not on the same period)`; pe = a.fyEnd; isLtm = false; }
      else return null;
    }
    return { v: op(x, y), basis, periodEnd: pe, ltm: isLtm, form: a.form, filed: a.filed, accn: a.accn, tag: tagName, parts: [a, b] };
  };
  ltm.ebitda = financial ? null : pair(ltm.operatingIncome, ltm.da, (x, y) => x + y, 'OperatingIncomeLoss + D&A');
  ltm.fcf = financial ? null : pair(ltm.ocf, ltm.capex, (x, y) => x - y, 'OCF - capex');
  if (!financial && !ltm.operatingIncome) why.operatingIncome = 'OperatingIncomeLoss is not tagged in XBRL for this company, so operating income, EBITDA and operating margin are not computed.';
  else if (!financial && !ltm.ebitda) why.ebitda = !ltm.da ? 'No depreciation & amortization tag found in XBRL cash-flow data, so EBITDA is not computed.' : 'Operating income and D&A periods do not line up in XBRL.';
  if (!financial && !ltm.fcf) why.fcf = !ltm.ocf ? 'Operating cash flow not found in XBRL.' : !ltm.capex ? 'Capital expenditure tag not found in XBRL, so FCF is not computed.' : 'OCF and capex periods do not line up in XBRL.';
  if (!financial && !ltm.revenue) why.revenue = 'No revenue tag found in XBRL.';
  // one LTM date for every figure: the net-income (else revenue) period end. A line whose latest-twelve-months value cannot be built to that date (the 10-Q
  // has no year-to-date figure for it) is left out of the LTM set with the reason, instead of mixing a fiscal-year figure into the LTM ratios; its fiscal-year
  // value stays in the annual table
  const ltmEnd = (ltm.netIncome || ltm.revenue || {}).periodEnd || null, ltmOff = {};
  const LBL = { revenue: 'Revenue', grossProfit: 'Gross profit', operatingIncome: 'Operating income', da: 'D&A', eps: 'Diluted EPS', ocf: 'Operating cash flow', capex: 'Capital expenditure', sbc: 'Share-based compensation', rd: 'R&D', ebitda: 'EBITDA', fcf: 'Free cash flow' };
  if (ltmEnd) for (const k of Object.keys(ltm)) {
    const c = ltm[k];
    if (!c || !c.periodEnd || c.periodEnd === ltmEnd || k === 'netIncome') continue;
    ltmOff[k] = { period_end: c.periodEnd, value: c.v, reason: `${LBL[k] || k}: the latest filing has no year-to-date figure, so its last twelve months cannot be built to ${ltmEnd}; the figure for the period ended ${c.periodEnd} is in the annual table, not mixed into the LTM ratios.` };
    why[k] = [why[k], ltmOff[k].reason].filter(Boolean).join(' ');
    ltm[k] = null;
  }

  // latest balance sheet (any 10-Q/10-K instant)
  const anchor = [instantLatest(facts, TAGS.cashPlusSTI), instantLatest(facts, TAGS.cash)].filter(Boolean).sort((a, b) => (a.end < b.end ? 1 : -1))[0];
  let balance = anchor ? balanceAt(facts, anchor.end, false, opts.faceDebt || null) : null;
  // one debt method for every date: when the 10-K balance-sheet concepts are not all tagged at some date (dimension-only concepts such as CAT's
  // current portion of long-term debt, or concepts renamed in older years such as KO's), every year and the latest balance sheet are read the generic
  // way, and the memo says which balance-sheet concept that leaves out; a partial sum is never mixed with complete ones
  let debtNote = null;
  if (opts.faceDebt) {
    const miss = [...new Set([balance, ...years.map(y => y.bal)].filter(b => b && b.debt_face_incomplete).flatMap(b => b.debt_face_incomplete))];
    if (miss.length) {
      // the generic reading is used for every date only if it agrees with the balance-sheet total at the 10-K date (within 5%): KO, PEP. Otherwise (CAT,
      // O: debt concepts are dimension-only or issuer-specific) the face reading is kept, and a date where it is incomplete has no debt figure at all
      const genAtFace = balanceAt(facts, opts.faceDebt.end, true, null).debt;
      if (genAtFace && opts.faceDebt.total > 0 && Math.abs(genAtFace.v / opts.faceDebt.total - 1) <= 0.05) {
        for (const y of years) y.bal = balanceAt(facts, y.end, true, null);
        if (anchor) balance = balanceAt(facts, anchor.end, false, null);
        debtNote = `Total debt is read with the generic debt concepts for every year: the 10-K balance-sheet concept(s) ${miss.join(', ')} are not tagged for every date, and the generic reading equals the balance-sheet total at the 10-K date.`;
      } else {
        const bad = [];
        for (const b of [balance, ...years.map(y => y.bal)]) if (b && b.debt_face_incomplete) { b.debt = null; b.debt_why = `the balance-sheet debt concept(s) ${b.debt_face_incomplete.join(', ')} are not tagged for ${b.end}`; bad.push(b.end); }
        const ys = years.filter(y => y.bal && y.bal.debt_why).map(y => 'FY' + y.fy);
        debtNote = ys.length ? `Total debt is not shown for ${ys.join(', ')}: the 10-K balance-sheet debt concept(s) ${miss.join(', ')} are not tagged without a dimension for those dates, and the generic debt concepts do not add up to the balance-sheet total, so no partial figure is used.` : null;
      }
    }
  }
  if (!balance) why.balance = 'No cash balance found in the XBRL balance sheet.';

  // shares
  let cover = null;
  const sh = series(facts, 'EntityCommonStockSharesOutstanding', 'shares');
  if (sh.length) {
    const latest = sh.reduce((a, b) => (!a || b.end > a.end || (b.end === a.end && b.filed > a.filed) ? b : a), null);
    const same = sh.filter(o => o.end === latest.end && o.filed === latest.filed);
    cover = { v: same.reduce((s, o) => s + o.val, 0), classes: same.length, asOf: latest.end, form: latest.form, filed: latest.filed, accn: latest.accn, tag: 'dei:EntityCommonStockSharesOutstanding' };
  } else why.shares = 'No cover-page share count (dei:EntityCommonStockSharesOutstanding) in XBRL.';

  // helpers
  const cagr = (k, n) => {
    const a = years[0] && years[0][k], b = years[n] && years[n][k];
    return a && b && a.v > 0 && b.v > 0 ? Math.pow(a.v / b.v, 1 / n) - 1 : null;
  };
  const n = Math.min(3, years.length - 1);
  const growth = {
    revenueCagr: n >= 1 ? cagr('revenue', n) : null, revenueCagrYears: n,
    netIncomeCagr: n >= 1 ? cagr('netIncome', n) : null, fcfCagr: n >= 1 ? cagr('fcf', n) : null,
  };
  const basis = restatementBasis(facts, years);
  // debt not tagged at the latest balance-sheet date (CAT's 10-Qs tag debt only by business line): the most recent year-end debt is used, dated, and
  // said so; it is never taken as zero (that understated EV below market cap)
  if (balance && !balance.debt && !financial) {
    const yd = years.find(y => y.bal && y.bal.debt);
    if (yd) { balance.debt = { ...yd.bal.debt, older_date: yd.bal.debt.end || yd.end }; debtNote = [debtNote, `The latest balance sheet (${balance.end}) tags no consolidated debt, so total debt is from ${yd.end} (the latest date with complete debt) and enterprise value uses that figure.`].filter(Boolean).join(' '); }
    else why.debt = `No consolidated debt is tagged at ${balance.end} or at any fiscal year-end read.`;
  }
  return { sic, sicDescription: sub.sicDescription || null, financial, years, ltm, ltm_date: ltmEnd, ltm_excluded: ltmOff, balance, shares: cover, growth, why, basis, debt_note: debtNote };
}

// buildFin, then (only when operating income had to be derived) re-built using the non-operating items presented on the income statement of the 10-K html.
function buildFinWithFace(facts, sub, nYears, html) {
  const f = buildFin(facts, sub, nYears);
  const y0 = f.years && f.years[0];
  if (f.financial && !html) return f;
  if (!y0 || !html) return f;
  const IX = require('./ixstatement');
  const opts = {};
  if (!f.financial && y0.operatingIncome && y0.operatingIncome.derived) {
    const face = IX.faceNonOperating(html);
    const tp = y0.pretax && y0.pretax.v;
    if (face && tp != null && Math.abs(face.pretax.value - tp) <= 0.51e6) opts.face = face;
  }
  if (!f.financial) {
    const fr = IX.faceRevenue(html);
    // accepted only when the concept exists in companyfacts and reproduces the face value for the latest fiscal year
    if (fr && fr.concept && y0.revenue && fr.concept !== (y0.revenue.tag || '').replace(/^us-gaap:/, '')) {
      const probe = buildFin(facts, sub, 1, { faceRevenueConcept: fr.concept });
      const pr = probe.years[0] && probe.years[0].revenue;
      if (pr && pr.tag === fr.concept && Math.abs(pr.v - fr.value) <= 0.51e6) opts.faceRevenueConcept = fr.concept;
    }
  }
  // debt as presented on the balance sheet face; accepted only when it reproduces the balance sheet of the latest fiscal year
  const fd = IX.faceDebt(html);
  if (fd) {
    const probe = buildFin(facts, sub, 1, { faceDebt: fd });
    const pd = probe.years[0] && probe.years[0].bal.debt;
    if (pd && Math.abs(pd.v - fd.total) <= 0.51e6 + (fd.items.length > 0 && !fd.has_current_line ? 1e12 : 0)) opts.faceDebt = fd;
  }
  return Object.keys(opts).length ? buildFin(facts, sub, nYears, opts) : f;
}

module.exports = { restatementBasis, buildFinWithFace, buildFin, balanceAt, T2, cell };
