'use strict';
// Normalised financial snapshot from SEC XBRL companyfacts. Every value keeps provenance (accession, form, filed, tag).
// Nothing is estimated: a missing figure is null and the reason is recorded in notes/why.
const X = require('../xbrl');
const { deriveOperatingIncome, deriveLtmOperatingIncome } = require('./derive');
const { series, annualObs, instantAt, instantLatest, flowLTM, TAGS, SIC_FINANCIAL } = X;

const T2 = {
  gross: ['GrossProfit'],
  ocf: ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'],
  capex: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets', 'PaymentsForCapitalImprovements'],
  sbc: ['ShareBasedCompensation', 'AllocatedShareBasedCompensationExpense'],
  // R&D: JNJ-style issuers tag TOTAL R&D as ...ExcludingAcquiredInProcessCost and use ResearchAndDevelopmentExpense for the acquired in-process line only.
  rdTotal: ['ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost', 'ResearchAndDevelopmentExpenseSoftwareExcludingAcquiredInProcessCost'],
  rd: ['ResearchAndDevelopmentExpense'],
  dividends: ['PaymentsOfDividendsCommonStock', 'PaymentsOfOrdinaryDividends', 'PaymentsOfDividends'],
  buybacks: ['PaymentsForRepurchaseOfCommonStock', 'PaymentsForRepurchaseOfEquity'],
  intExp: ['InterestExpenseNonoperating', 'InterestExpense', 'InterestExpenseDebt'],
  intInc: ['InvestmentIncomeInterest', 'InterestIncomeOther', 'InvestmentIncomeInterestAndDividend'],
  other: ['OtherNonoperatingIncomeExpense'],
  nonop: ['NonoperatingIncomeExpense'],
  sga: ['SellingGeneralAndAdministrativeExpense'],
  restr: ['RestructuringCharges'],
  tax: ['IncomeTaxExpenseBenefit'],
  pretax: ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'],
  liabilities: ['Liabilities'],
  liabEq: ['LiabilitiesAndStockholdersEquity'],
  deposits: ['Deposits'],
  loans: ['LoansAndLeasesReceivableNetReportedAmount', 'LoansAndLeasesReceivableNetOfDeferredIncome'],
  nii: ['InterestIncomeExpenseNet'],
  provision: ['ProvisionForLoanLeaseAndOtherLosses', 'ProvisionForCreditLosses'],
  receivables: ['AccountsReceivableNetCurrent', 'ReceivablesNetCurrent'],
  inventory: ['InventoryNet', 'InventoryFinishedGoods'],
  payables: ['AccountsPayableCurrent'],
  cogs: ['CostOfRevenue', 'CostOfGoodsSoldAndServicesSold', 'CostOfGoodsAndServicesSold'],
};

const cell = (o, tag) => (o ? { v: o.val, accn: o.accn, form: o.form, filed: o.filed, end: o.end, start: o.start || null, tag: o.tag || tag || null } : null);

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

function balanceAt(facts, end, preferAnnual = false) {
  const out = { end };
  const instantAt = (f, tags, e, unit) => instAt(f, tags, e, unit, preferAnnual);
  const g = (k, tags, unit) => { const o = instantAt(facts, tags, end, unit); return o ? cell(o) : null; };
  const csti = instantAt(facts, TAGS.cashPlusSTI, end);
  if (csti) out.cash = cell(csti);
  else {
    const c = instantAt(facts, TAGS.cash, end), s = instantAt(facts, TAGS.sti, end);
    if (c || s) out.cash = { v: (c ? c.val : 0) + (s ? s.val : 0), accn: (c || s).accn, form: (c || s).form, filed: (c || s).filed, end, tag: [c && c.tag, s && s.tag].filter(Boolean).join('+') };
  }
  const ltd = instantAt(facts, TAGS.ltDebt, end), nc = instantAt(facts, TAGS.ltDebtNoncurrent, end), cur = instantAt(facts, TAGS.ltDebtCurrent, end), stb = instantAt(facts, TAGS.stBorrow, end);
  const sumNC = (nc ? nc.val : 0) + (cur ? cur.val : 0);
  let debt = 0; const comps = {};
  if (ltd && ltd.val >= sumNC) { debt = ltd.val; comps[ltd.tag] = ltd.val; }
  else { if (nc) { debt += nc.val; comps[nc.tag] = nc.val; } if (cur) { debt += cur.val; comps[cur.tag] = cur.val; } }
  if (stb && !(cur && cur.tag === 'DebtCurrent')) { debt += stb.val; comps[stb.tag] = stb.val; }
  const ref = ltd || nc || cur || stb;
  out.debt = ref ? { v: debt, accn: ref.accn, form: ref.form, filed: ref.filed, end, tag: Object.keys(comps).join('+'), components: comps } : null;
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
  const r = flowLTM(facts, tags, unit, opts);
  if (!r) return null;
  return { v: r.value, tag: r.tag, ltm: r.ltm, basis: r.basis, periodEnd: r.periodEnd, fyEnd: r.fyEnd, annual: r.annual, form: r.form, filed: r.filed, accn: r.accn, growth: r.growth, growthBasis: r.growthBasis, parts: r.parts };
}


function buildFin(facts, sub, nYears = 5) {
  const sic = sub.sic ? String(sub.sic) : null;
  const financial = SIC_FINANCIAL(sic);
  const why = {};
  const M = {
    rev: annualMap(facts, TAGS.revenue), gross: annualMap(facts, T2.gross), oi: annualMap(facts, TAGS.operatingIncome), da: annualMap(facts, TAGS.da),
    ni: annualMap(facts, TAGS.netIncome), eps: annualMap(facts, TAGS.epsDiluted, 'USD/shares'), ocf: annualMap(facts, T2.ocf), capex: annualMap(facts, T2.capex),
    sbc: annualMap(facts, T2.sbc), rd: annualMap(facts, T2.rd), rdTotal: annualMap(facts, T2.rdTotal), dividends: annualMap(facts, T2.dividends), buybacks: annualMap(facts, T2.buybacks),
    intExp: annualMap(facts, T2.intExp), intInc: annualMap(facts, T2.intInc), other: annualMap(facts, T2.other), nonop: annualMap(facts, T2.nonop), sga: annualMap(facts, T2.sga), restr: annualMap(facts, T2.restr), tax: annualMap(facts, T2.tax), pretax: annualMap(facts, T2.pretax), nii: annualMap(facts, T2.nii), prov: annualMap(facts, T2.provision),
    cogs: annualMap(facts, T2.cogs), dil: annualMap(facts, ['WeightedAverageNumberOfDilutedSharesOutstanding'], 'shares'),
  };
  const hasRdTotal = M.rdTotal.size > 0;
  const ends = [...new Set([...M.ni.keys(), ...M.rev.keys(), ...M.ocf.keys()])].sort().reverse().slice(0, nYears);
  const years = ends.map(end => {
    const c = k => cell(M[k].get(end));
    const rev = financial ? null : c('rev'), da = c('da'), ocf = c('ocf'), capex = c('capex');
    // operating income: reported tag if present for this year, else derived from pre-tax income and the non-operating lines
    let oi = c('oi');
    if (!oi && !financial) oi = deriveOperatingIncome({ pretax: c('pretax'), intExp: c('intExp'), intInc: c('intInc'), other: c('other'), nonop: c('nonop'), rev, cogs: c('cogs'), sga: c('sga'), rd: hasRdTotal ? c('rdTotal') : null, iprd: hasRdTotal ? c('rd') : null, restr: c('restr') }, end);
    // R&D: total-R&D tag when the issuer has one (the plain ResearchAndDevelopmentExpense tag is then the in-process line only)
    const rd = hasRdTotal ? c('rdTotal') : c('rd'), iprd = hasRdTotal ? c('rd') : null;
    const ebitda = !financial && oi && da ? { v: oi.v + da.v, accn: oi.accn, form: oi.form, filed: oi.filed, end, tag: `${oi.tag}+${da.tag}` } : null;
    const fcf = ocf && capex ? { v: ocf.v - capex.v, accn: ocf.accn, form: ocf.form, filed: ocf.filed, end, tag: `${ocf.tag}-${capex.tag}` } : null;
    const dilShares = cell(M.dil.get(end));
    const bal = balanceAt(facts, end, true);
    const fy = Number(end.slice(0, 4)) - (Number(end.slice(5, 7)) <= 1 && Number(end.slice(8)) < 10 ? 1 : 0);
    return { fy, end, revenue: rev, grossProfit: financial ? null : c('gross'), operatingIncome: oi, da, ebitda, netIncome: c('ni'), eps: c('eps'), ocf, capex, fcf, sbc: c('sbc'), rd, iprd, dilShares, dividends: c('dividends'), buybacks: c('buybacks'), tax: c('tax'), pretax: c('pretax'), nii: financial ? c('nii') : null, provision: financial ? c('prov') : null, cogs: financial ? null : c('cogs'), bal };
  });
  if (!years.length) why.all = 'No annual (10-K) XBRL data found.';
  if (financial) why.revenue = 'Bank/insurer/financial (SIC ' + sic + '): revenue, EBITDA, EV and FCF are not meaningful; P/E, P/B, ROE and ROA are shown instead.';

  // LTM
  const niL = ltmCell(facts, TAGS.netIncome);
  // reject stale tags (last reported >400 days before the net-income fiscal year end); see lib/xbrl.js flowCandidates
  const mo = niL && niL.fyEnd ? { minEnd: X.addDays(niL.fyEnd, -400) } : {};
  const lc = (tags, unit = 'USD') => ltmCell(facts, tags, unit, mo);
  const ltm = {
    revenue: financial ? null : lc(TAGS.revenue), grossProfit: financial ? null : lc(T2.gross), operatingIncome: lc(TAGS.operatingIncome), da: lc(TAGS.da),
    netIncome: niL, eps: lc(TAGS.epsDiluted, 'USD/shares'), ocf: lc(T2.ocf), capex: lc(T2.capex), sbc: lc(T2.sbc), rd: hasRdTotal ? lc(T2.rdTotal) : lc(T2.rd),
  };

  // derived LTM operating income when the issuer does not tag OperatingIncomeLoss (or tagged it only for old years)
  if (!financial && !ltm.operatingIncome) ltm.operatingIncome = deriveLtmOperatingIncome(lc, { pretax: T2.pretax, intExp: T2.intExp, intInc: T2.intInc, other: T2.other, nonop: T2.nonop }, years);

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

  // latest balance sheet (any 10-Q/10-K instant)
  const anchor = [instantLatest(facts, TAGS.cashPlusSTI), instantLatest(facts, TAGS.cash)].filter(Boolean).sort((a, b) => (a.end < b.end ? 1 : -1))[0];
  const balance = anchor ? balanceAt(facts, anchor.end) : null;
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
  return { sic, sicDescription: sub.sicDescription || null, financial, years, ltm, balance, shares: cover, growth, why };
}

module.exports = { buildFin, balanceAt, T2, cell };
