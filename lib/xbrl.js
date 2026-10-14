'use strict';
// Deterministic extraction of financial statement figures from SEC XBRL "companyfacts" JSON.
// Nothing here estimates or invents data: if a figure can't be found, it is null with a reason.
const { getFacts, getSubmissions, filingUrl, pad10 } = require('./sec');
const { ApiError } = require('./http');

const DAY = 86400000;
const t = s => Date.parse(s + 'T00:00:00Z');
const days = o => (t(o.end) - t(o.start)) / DAY;
const addDays = (s, n) => new Date(t(s) + n * DAY).toISOString().slice(0, 10);
const near = (a, b, tol) => Math.abs(t(a) - t(b)) <= tol * DAY;

const TAGS = {
  revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueGoodsNet', 'RevenuesNetOfInterestExpense', 'SalesRevenueServicesNet'],
  operatingIncome: ['OperatingIncomeLoss'],
  da: ['DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'DepreciationAmortizationAndAccretionNet', 'DepreciationAmortizationAndOther', 'DepreciationOfPropertyPlantAndEquipment', 'Depreciation'],
  netIncome: ['NetIncomeLoss', 'ProfitLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic'],
  epsDiluted: ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted', 'EarningsPerShareBasic'],
  cash: ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'Cash'],
  cashPlusSTI: ['CashCashEquivalentsAndShortTermInvestments'],
  sti: ['MarketableSecuritiesCurrent', 'ShortTermInvestments', 'AvailableForSaleSecuritiesDebtSecuritiesCurrent', 'AvailableForSaleSecuritiesCurrent'],
  // NOTE: us-gaap LongTermDebtAndCapitalLeaseObligations is defined EXCLUDING current maturities (audit: HD, KO dropped ~$4-5B of current debt when it was treated as a total)
  ltDebt: ['LongTermDebt', 'DebtAndCapitalLeaseObligations'],
  ltDebtNoncurrent: ['LongTermDebtNoncurrent', 'LongTermDebtAndCapitalLeaseObligations', 'LongTermNotesAndLoans', 'LongTermNotesPayable', 'LongTermDebtAndCapitalLeaseObligationsNoncurrent', 'ConvertibleNotesPayableNoncurrent', 'SeniorNotesNoncurrent', 'NotesPayableNoncurrent'],
  ltDebtCurrent: ['LongTermDebtCurrent', 'LongTermDebtAndCapitalLeaseObligationsCurrent', 'DebtCurrent', 'NotesPayableCurrent'],
  stBorrow: ['ShortTermBorrowings', 'CommercialPaper', 'LineOfCredit'],
  preferred: ['PreferredStockValue', 'PreferredStockValueOutstanding', 'TemporaryEquityCarryingAmountAttributableToParent'],
  minority: ['MinorityInterest', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest_NOT_USED'],
  assets: ['Assets'],
  equity: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
};

function series(facts, tag, unit) {
  const ns = facts.facts || {};
  for (const space of ['us-gaap', 'dei']) {
    const c = ns[space] && ns[space][tag];
    if (c && c.units && c.units[unit]) return c.units[unit];
  }
  return [];
}
const isAnnualForm = f => /^10-K/.test(f || '');
const isQForm = f => /^10-Q/.test(f || '');

function latestFiled(arr) { return arr.reduce((a, b) => (!a || b.filed > a.filed ? b : a), null); }

function annualObs(obs) {
  const by = new Map();
  for (const o of obs) {
    if (!o.start || !isAnnualForm(o.form)) continue;
    const d = days(o);
    if (d < 340 || d > 380) continue;
    const cur = by.get(o.end);
    if (!cur || o.filed > cur.filed) by.set(o.end, o);
  }
  return [...by.values()].sort((a, b) => (a.end < b.end ? 1 : -1));
}

const part = (label, o) => o && ({ label, value: o.val, start: o.start || null, end: o.end, form: o.form, filed: o.filed, accn: o.accn });

// Candidate tags, in priority order, whose latest fiscal-year end is within 30 days of the most recent one found.
// minEnd (YYYY-MM-DD) rejects STALE tags: a tag last reported for a fiscal year ending before minEnd is ignored
// (audit finding: JNJ's OperatingIncomeLoss was last tagged for FY2014 and was previously shown as "LTM").
function flowCandidates(facts, tags, unit, minEnd) {
  const c = [];
  for (const tag of tags) {
    const obs = series(facts, tag, unit);
    if (!obs.length) continue;
    const ann = annualObs(obs);
    if (!ann.length) continue;
    if (minEnd && ann[0].end < minEnd) continue;
    c.push({ tag, obs, ann });
  }
  if (!c.length) return [];
  const top = c.reduce((m, x) => (t(x.ann[0].end) > t(m.ann[0].end) ? x : m));
  return c.filter(x => t(x.ann[0].end) >= t(top.ann[0].end) - 30 * DAY);
}

// LTM = latest FY + current YTD - prior-year YTD (all from XBRL as reported in 10-K/10-Q).
function flowLTM(facts, tags, unit = 'USD', opts = {}) {
  const cands = flowCandidates(facts, tags, unit, opts.minEnd);
  if (!cands.length) return null;
  let first = null;
  for (const b of cands) {
    const r = flowOne(b);
    if (!first) first = r;
    // prefer a tag that yields a full LTM (FY + YTD - prior YTD) over a higher-priority tag that stops at the fiscal year
    if (r.ltm) { if (r !== first) r.basis += ` [tag ${r.tag} used because preferred tag ${first.tag} has no current-year YTD in XBRL]`; return r; }
  }
  return first;
}
function flowOne(b) {
  const A = b.ann[0];
  const prevA = b.ann.find(o => near(o.end, addDays(A.end, -365), 12));
  let Y = null;
  for (const o of b.obs) {
    if (!o.start || !isQForm(o.form)) continue;
    const d = days(o);
    if (d < 80 || d > 290) continue;
    if (!near(o.start, addDays(A.end, 1), 7) || t(o.end) <= t(A.end)) continue;
    if (!Y || o.end > Y.end || (o.end === Y.end && o.filed > Y.filed)) Y = o;
  }
  let Y0 = null;
  if (Y) {
    const c = b.obs.filter(o => o.start && days(o) > 70 && near(o.start, addDays(Y.start, -365), 10) && near(o.end, addDays(Y.end, -365), 10));
    // same duration as Y
    const same = c.filter(o => Math.abs(days(o) - days(Y)) < 12);
    Y0 = latestFiled(same);
  }
  const out = { tag: b.tag, fyEnd: A.end, annual: A.val, prevAnnual: prevA ? prevA.val : null };
  if (Y && Y0) {
    out.value = A.val + Y.val - Y0.val;
    out.basis = `LTM = FY(${A.end}) + YTD(${Y.start}..${Y.end}) - prior YTD`;
    out.periodEnd = Y.end;
    out.ltm = true;
    out.form = Y.form; out.filed = Y.filed; out.accn = Y.accn;
    out.growth = Y0.val ? Y.val / Y0.val - 1 : null;
    out.growthBasis = `YTD ${Y.end} vs same period prior year`;
    out.parts = [part('FY', A), part('YTD', Y), part('PriorYTD', Y0)];
  } else {
    out.value = A.val;
    out.basis = `Latest fiscal year (10-K), FY ended ${A.end}` + (Y ? ' (prior-year YTD comparative not found, so LTM not computed)' : '');
    out.periodEnd = A.end;
    out.ltm = false;
    out.form = A.form; out.filed = A.filed; out.accn = A.accn;
    out.growth = prevA && prevA.val ? A.val / prevA.val - 1 : null;
    out.growthBasis = prevA ? `FY ${A.end} vs FY ${prevA.end}` : null;
    out.parts = [part('FY', A), part('PriorFY', prevA)].filter(Boolean);
  }
  return out;
}

function instantLatest(facts, tags, unit = 'USD') {
  let best = null;
  for (const tag of tags) {
    for (const o of series(facts, tag, unit)) {
      if (o.start) continue; // instants only
      if (!isQForm(o.form) && !isAnnualForm(o.form)) continue;
      if (!best || o.end > best.end || (o.end === best.end && o.filed > best.filed && tags.indexOf(tag) <= tags.indexOf(best.tag))) best = { ...o, tag };
    }
  }
  return best;
}
function instantAt(facts, tags, end, unit = 'USD') {
  for (const tag of tags) {
    const c = series(facts, tag, unit).filter(o => !o.start && o.end === end && (isQForm(o.form) || isAnnualForm(o.form)));
    const o = latestFiled(c);
    if (o) return { ...o, tag };
  }
  return null;
}

const DERIVE_TAGS = { pretax: ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments'], intExp: ['InterestExpenseNonoperating', 'InterestExpense', 'InterestExpenseDebt'], intInc: ['InvestmentIncomeInterest', 'InterestIncomeOther', 'InvestmentIncomeInterestAndDividend'], other: ['OtherNonoperatingIncomeExpense'], nonop: ['NonoperatingIncomeExpense'] };
const SIC_FINANCIAL = s => { const n = Number(s); return n >= 6000 && n <= 6799; };

function latestFilingInfo(sub) {
  const r = sub.filings && sub.filings.recent;
  if (!r) return null;
  for (let i = 0; i < r.form.length; i++) {
    if (['10-K', '10-Q', '10-K/A', '10-Q/A'].includes(r.form[i])) {
      return { form: r.form[i], filed: r.filingDate[i], periodEnd: r.reportDate[i], accession: r.accessionNumber[i], url: filingUrl(sub.cik, r.accessionNumber[i]) + r.primaryDocument[i] };
    }
  }
  return null;
}

const fCache = new Map();

async function getFundamentals(cik) {
  const key = pad10(cik);
  const hit = fCache.get(key);
  if (hit && Date.now() - hit.t < 3 * 3600e3) return hit.v;
  const [facts, sub] = await Promise.all([getFacts(key), getSubmissions(key)]);
  if (!facts.facts || !facts.facts['us-gaap']) throw new ApiError(422, 'no_us_gaap_facts', `${facts.entityName || key} has no US-GAAP XBRL facts on EDGAR (foreign private issuers filing IFRS/20-F are not supported).`);
  const v = extract(facts, sub);
  fCache.set(key, { t: Date.now(), v });
  if (fCache.size > 200) fCache.delete(fCache.keys().next().value);
  return v;
}

function extract(facts, sub) {
  const notes = [];
  const sic = sub.sic ? String(sub.sic) : null;
  const financial = SIC_FINANCIAL(sic);
  const ni = flowLTM(facts, TAGS.netIncome);
  const rev0 = flowLTM(facts, TAGS.revenue);
  const ref = (ni && ni.fyEnd) || (rev0 && rev0.fyEnd) || null;
  const mo = ref ? { minEnd: addDays(ref, -400) } : {};
  const rev = ref ? flowLTM(facts, TAGS.revenue, 'USD', mo) : rev0;
  const oi = flowLTM(facts, TAGS.operatingIncome, 'USD', mo);
  const da = flowLTM(facts, TAGS.da, 'USD', mo);
  const eps = flowLTM(facts, TAGS.epsDiluted, 'USD/shares', mo);
  const oiStale = !oi ? flowLTM(facts, TAGS.operatingIncome) : null;
  // issuers that stopped tagging OperatingIncomeLoss (e.g. JNJ after FY2014): derive from pre-tax income and non-operating lines
  let oiDerived = null;
  if (!oi && !financial) {
    const get = tags => { const r = flowLTM(facts, tags, 'USD', mo); return r && { v: r.value, annual: r.annual, periodEnd: r.periodEnd, fyEnd: r.fyEnd, ltm: r.ltm, tag: r.tag, accn: r.accn, form: r.form, filed: r.filed }; };
    const d = require('./memo/derive').deriveLtmOperatingIncome(get, DERIVE_TAGS, []);
    if (d) oiDerived = { value: d.v, tag: 'derived', basis: d.basis, periodEnd: d.periodEnd, fyEnd: d.fyEnd, ltm: d.ltm, annual: d.annual, form: d.form, filed: d.filed, accn: d.accn, derived: true, formula: d.formula, components: d.components };
  }
  const oiEff = oi || oiDerived;

  // EBITDA = operating income + D&A, only when both are on the same period basis
  let ebitda = null, ebitdaWhy = null;
  if (financial) ebitdaWhy = 'Financial company (SIC ' + sic + '): EBITDA/EV multiples are not meaningful for banks, insurers and similar.';
  else if (!oiEff) ebitdaWhy = oiStale ? `OperatingIncomeLoss is not reported for recent fiscal years in XBRL (last tagged for the fiscal year ended ${oiStale.fyEnd}); not used.` : 'OperatingIncomeLoss not reported in XBRL.';
  else if (!da) ebitdaWhy = 'No depreciation & amortization tag found in XBRL cash-flow data.';
  else {
    let o = oiEff, d = da, basis = oiEff.basis;
    if (o.periodEnd !== d.periodEnd || o.ltm !== d.ltm) {
      // fall back to the latest fiscal year for both if FY ends match
      if (o.fyEnd === d.fyEnd && o.annual != null) { o = { ...oiEff, value: oiEff.annual, periodEnd: oiEff.fyEnd, ltm: false }; d = { ...da, value: da.annual, periodEnd: da.fyEnd, ltm: false }; basis = `Latest fiscal year ended ${oiEff.fyEnd} (LTM components were not on the same period)`; }
      else ebitdaWhy = 'Operating income and D&A periods do not line up in XBRL.';
    }
    if (!ebitdaWhy) ebitda = { value: o.value + d.value, operatingIncome: o.value, da: d.value, basis, periodEnd: o.periodEnd, ltm: o.ltm, daTag: da.tag, oiTag: oiEff.tag, operatingIncomeDerived: !!oiEff.derived, operatingIncomeFormula: oiEff.formula || null, caveat: ['Depreciation', 'DepreciationOfPropertyPlantAndEquipment'].includes(da.tag) ? 'D&A taken from the depreciation tag only (' + da.tag + '); amortization may be excluded so EBITDA could be understated.' : null };
  }

  // Balance sheet (latest instant)
  const cashObs = instantLatest(facts, TAGS.cashPlusSTI) || null;
  const cashOnly = instantLatest(facts, TAGS.cash);
  let bs = null;
  const anchor = [cashObs, cashOnly].filter(Boolean).sort((a, b) => (a.end < b.end ? 1 : -1))[0];
  if (anchor) {
    const end = anchor.end;
    let cashTotal = null, cashDetail = {};
    const csti = instantAt(facts, TAGS.cashPlusSTI, end);
    if (csti) { cashTotal = csti.val; cashDetail = { cash_and_short_term_investments: csti.val, tag: csti.tag }; }
    else {
      const c = instantAt(facts, TAGS.cash, end);
      const s = instantAt(facts, TAGS.sti, end);
      cashTotal = (c ? c.val : 0) + (s ? s.val : 0);
      cashDetail = { cash_and_equivalents: c ? c.val : null, short_term_investments: s ? s.val : null, tags: [c && c.tag, s && s.tag].filter(Boolean) };
    }
    // debt
    const ltd = instantAt(facts, TAGS.ltDebt, end);
    const ltdNc = instantAt(facts, TAGS.ltDebtNoncurrent, end);
    const ltdC = instantAt(facts, TAGS.ltDebtCurrent, end);
    const stb = instantAt(facts, TAGS.stBorrow, end);
    let debt = 0, comps = {};
    // total = the larger of (LongTermDebt as tagged) and (noncurrent + current portions); guards against partial tags
    const sumNC = (ltdNc ? ltdNc.val : 0) + (ltdC ? ltdC.val : 0);
    if (ltd && ltd.val >= sumNC) { debt = ltd.val; comps[ltd.tag] = ltd.val; }
    else {
      if (ltdNc) { debt += ltdNc.val; comps[ltdNc.tag] = ltdNc.val; }
      if (ltdC) { debt += ltdC.val; comps[ltdC.tag] = ltdC.val; }
    }
    if (stb && !(ltdC && ltdC.tag === 'DebtCurrent')) { debt += stb.val; comps[stb.tag] = stb.val; }
    const debtFound = Object.keys(comps).length > 0;
    const pref = instantAt(facts, TAGS.preferred, end);
    const mi = instantAt(facts, TAGS.minority, end);
    bs = {
      asOf: end, form: anchor.form, filed: anchor.filed, accn: anchor.accn,
      cash: cashTotal, cashDetail,
      debt, debtFound, debtComponents: comps,
      preferred: pref ? pref.val : 0, preferredFound: !!pref,
      minority: mi ? mi.val : 0, minorityFound: !!mi,
    };
  } else notes.push('No cash balance found in XBRL balance sheet.');

  // Shares outstanding: cover page first, then diluted weighted average
  let shares = null;
  const sh = series(facts, 'EntityCommonStockSharesOutstanding', 'shares');
  if (sh.length) {
    const latest = sh.reduce((a, b) => (!a || b.end > a.end || (b.end === a.end && b.filed > a.filed) ? b : a), null);
    // sum multiple share classes reported for the same date, if present
    const same = sh.filter(o => o.end === latest.end && o.filed === latest.filed);
    shares = { value: same.reduce((s, o) => s + o.val, 0), asOf: latest.end, source: 'dei:EntityCommonStockSharesOutstanding (cover page)' + (same.length > 1 ? ` (sum of ${same.length} classes)` : ''), form: latest.form, filed: latest.filed, accn: latest.accn };
  } else {
    const w = instantLatestDur(facts, ['WeightedAverageNumberOfDilutedSharesOutstanding', 'WeightedAverageNumberOfSharesOutstandingBasic'], 'shares');
    if (w) shares = { value: w.val, asOf: w.end, source: `us-gaap:${w.tag} (weighted average, fallback - cover-page share count unavailable)`, form: w.form, filed: w.filed, accn: w.accn };
  }

  const latest = latestFilingInfo(sub);
  return {
    cik: pad10(sub.cik), name: sub.name || facts.entityName, tickers: sub.tickers || [], sic, sicDescription: sub.sicDescription || null,
    fiscalYearEnd: sub.fiscalYearEnd || null, exchanges: sub.exchanges || [], financial,
    latestFiling: latest,
    revenue: rev, operatingIncome: oiEff, operatingIncomeStale: oiStale ? oiStale.fyEnd : null, da, ebitda, ebitdaWhy, netIncome: ni, epsDiluted: eps,
    balance: bs, shares, notes,
  };
}

function instantLatestDur(facts, tags, unit) {
  let best = null;
  for (const tag of tags) for (const o of series(facts, tag, unit)) {
    if (!o.start || !(isQForm(o.form) || isAnnualForm(o.form))) continue;
    if (days(o) < 80) continue;
    if (!best || o.end > best.end) best = { ...o, tag };
  }
  return best;
}

module.exports = { getFundamentals, flowLTM, flowCandidates, instantLatest, instantAt, series, annualObs, TAGS, extract, SIC_FINANCIAL, DAY, t, days, near, addDays, latestFilingInfo };
