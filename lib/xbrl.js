'use strict';
// Deterministic extraction of financial statement figures from SEC XBRL "companyfacts" JSON.
// Nothing here estimates or invents data: if a figure can't be found, it is null with a reason.
const { getFacts, getSubmissions, filingUrl, pad10 } = require('./sec');
const { ApiError } = require('./http');
const { computeDebt } = require('./memo/debt');

const DAY = 86400000;
const t = s => Date.parse(s + 'T00:00:00Z');
const days = o => (t(o.end) - t(o.start)) / DAY;
const addDays = (s, n) => new Date(t(s) + n * DAY).toISOString().slice(0, 10);
const near = (a, b, tol) => Math.abs(t(a) - t(b)) <= tol * DAY;

// Ordered fallback tags per metric live in lib/registry/metrics.js (single source of truth).
const REG = require('./registry/metrics');
const TAGS = REG.tagsOf('xbrl');
// NOTE: us-gaap LongTermDebtAndCapitalLeaseObligations is defined EXCLUDING current maturities (audit: HD, KO dropped ~$4-5B of current debt when it was treated as a total)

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
// Two LTM results describe the same period (same fiscal year end, same LTM / fiscal-year basis).
const samePeriod = (x, y) => x.periodEnd === y.periodEnd && x.ltm === y.ltm && x.fyEnd === y.fyEnd;
const fmtM = v => Math.round(v / 1e6).toLocaleString('en-US') + 'M';

// Revenue: issuers sometimes tag a partial figure (one revenue stream, or product-only) under a higher-priority element. Among the candidate
// elements that cover the SAME period, the largest is total revenue; the choice is stated in the basis text.
function revenueLTM(facts, opts = {}) {
  const best = flowLTM(facts, TAGS.revenue, 'USD', opts);
  if (!best) return null;
  const same = flowCandidates(facts, TAGS.revenue, 'USD', opts.minEnd).map(flowOne).filter(c => samePeriod(c, best));
  const largest = same.reduce((a, c) => (c.value > a.value ? c : a), best);
  if (largest !== best && largest.tag !== best.tag) largest.basis += ` [tag ${largest.tag} (${fmtM(largest.value)}) used instead of ${best.tag} (${fmtM(best.value)}): same period, larger total revenue]`;
  return largest;
}
// the tag chain for revenue, with the tag actually chosen first (so statement-row lookups use the right element)
const revenueTags = (facts, opts) => { const r = revenueLTM(facts, opts); return r ? [r.tag, ...TAGS.revenue.filter(t => t !== r.tag)] : TAGS.revenue; };

// Depreciation & amortization. Issuers split it differently: one combined element, "other D&A" plus a separate amortization-of-intangibles
// element, or depreciation only. Candidates are built for every layout and the most complete (largest) one for the latest fiscal year wins.
const AMORT_TAGS = ['AmortizationOfIntangibleAssets'];
const DEPRECIATION_ONLY = ['Depreciation', 'DepreciationOfPropertyPlantAndEquipment'];
const addAmort = (d, am, why) => ({ ...d, value: d.value + am.value, annual: d.annual + am.annual, prevAnnual: d.prevAnnual != null && am.prevAnnual != null ? d.prevAnnual + am.prevAnnual : null, tag: d.tag + '+' + am.tag, basis: d.basis + why, parts: [...(d.parts || []), ...(am.parts || []).map(p => ({ ...p, label: 'Amort ' + p.label }))], components: [d.tag, am.tag] });
function daLTM(facts, opts = {}) {
  const cands = flowCandidates(facts, TAGS.da, 'USD', opts.minEnd).map(flowOne);
  const other = flowLTM(facts, ['OtherDepreciationAndAmortization'], 'USD', opts);
  const amort = flowLTM(facts, AMORT_TAGS, 'USD', opts);
  if (other && amort && samePeriod(other, amort)) cands.push(addAmort(other, amort, ' (other D&A + separately reported amortization of intangibles, both XBRL)'));
  if (!cands.length) return null;
  const pool = cands.some(c => c.ltm) ? cands.filter(c => c.ltm) : cands;
  const latestFy = pool.reduce((a, c) => (c.fyEnd > a.fyEnd ? c : a));
  const sameFy = pool.filter(c => c.fyEnd === latestFy.fyEnd);
  let chosen = sameFy.reduce((a, c) => (Math.abs(c.annual) > Math.abs(a.annual) ? c : a));
  const first = cands[0];
  if (chosen.tag !== first.tag && chosen.annual !== first.annual) chosen = { ...chosen, basis: chosen.basis + ` [tag ${chosen.tag} chosen over ${first.tag} (${fmtM(first.annual)}) because it is the larger, more complete D&A figure for FY ${chosen.fyEnd}]` };
  if (DEPRECIATION_ONLY.includes(chosen.tag)) {
    if (amort && samePeriod(amort, chosen)) chosen = addAmort(chosen, amort, ' (depreciation + amortization of intangibles, both XBRL)');
    else chosen = { ...chosen, depOnly: true };
  }
  return chosen;
}
const daCaveat = d => (d && d.depOnly ? `D&A taken from the depreciation-only element (${d.tag}); amortization is not included, so EBITDA may be understated.` : null);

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

const DERIVE_TAGS = (() => { const t = REG.tagsOf('fin'); return { pretax: t.pretax, intExp: t.intExp, intInc: t.intInc, other: t.other, nonop: t.nonop }; })();
// Companies whose statements are not revenue/EBITDA based (banks, brokers, insurers ...). Within SIC 6000-6799 these have meaningful revenue and
// operating cash flow and are NOT treated as financials: managed care / health plans (6324: UNH, ELV, CI), real estate operators (65xx),
// patent owners (6794) and REITs (6798; their sector module adds FFO-based metrics, and the DCF carries a REIT caveat).
const SIC_FINANCIAL = s => { const n = Number(s); return n >= 6000 && n <= 6799 && n !== 6324 && n !== 6794 && n !== 6798 && !(n >= 6500 && n <= 6599); };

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

// Replace a missing, stale or weighted-average-fallback share count with the one printed on the filing's cover page.
async function improveShares(v, facts, sub, ticker) {
  const fromCover = v.shares && /cover page/.test(v.shares.source || '') && !/weighted average/.test(v.shares.source || '');
  const periodEnd = v.latestFiling && v.latestFiling.periodEnd;
  const { resolveShares } = require('./cover-shares');
  const r = await resolveShares({ cik: v.cik, sub, weighted: weightedDilutedLatest(facts), current: fromCover ? v.shares : null, latestPeriodEnd: periodEnd, ticker });
  if (r.from === 'filing') {
    const s = r.shares;
    v.shares = { value: s.value, asOf: s.asOf, source: s.source, form: s.form, filed: s.filed, accn: s.accn, classes: s.classes, fromFiling: true, check: s.check || null, assumption: !!s.assumption };
  } else if (!r.shares && r.why && fromCover) {
    // stale and not replaceable: do not keep an old count that would silently misprice the company
    v.shares = null; (v.notes = v.notes || []).push(r.why);
  } else if (!v.shares && r.why) (v.notes = v.notes || []).push(r.why);
}

async function getFundamentals(cik) {
  const key = pad10(cik);
  const hit = fCache.get(key);
  if (hit && Date.now() - hit.t < 3 * 3600e3) return hit.v;
  const [facts, sub] = await Promise.all([getFacts(key), getSubmissions(key)]);
  if (!facts.facts || !facts.facts['us-gaap']) throw new ApiError(422, 'no_us_gaap_facts', `${facts.entityName || key} has no US-GAAP XBRL facts on EDGAR (foreign private issuers filing IFRS/20-F are not supported).`);
  const v = extract(facts, sub);
  await improveShares(v, facts, sub, (sub.tickers && sub.tickers[0]) || '');
  fCache.set(key, { t: Date.now(), v });
  if (fCache.size > 200) fCache.delete(fCache.keys().next().value);
  return v;
}

function extract(facts, sub) {
  const notes = [];
  const sic = sub.sic ? String(sub.sic) : null;
  const financial = SIC_FINANCIAL(sic);
  const ni = flowLTM(facts, TAGS.netIncome);
  const rev0 = revenueLTM(facts);
  const ref = (ni && ni.fyEnd) || (rev0 && rev0.fyEnd) || null;
  const mo = ref ? { minEnd: addDays(ref, -400) } : {};
  const rev = ref ? revenueLTM(facts, mo) : rev0;
  const oi = flowLTM(facts, TAGS.operatingIncome, 'USD', mo);
  const da = daLTM(facts, mo);
  if (daCaveat(da)) notes.push(daCaveat(da));
  const eps = flowLTM(facts, TAGS.epsDiluted, 'USD/shares', mo);
  const T3 = REG.tagsOf('fin');
  const gross = flowLTM(facts, T3.gross, 'USD', mo);
  const rdTotal = flowLTM(facts, T3.rdTotal, 'USD', mo) || (T3.rdTotal.some(t => series(facts, t, 'USD').length) ? null : flowLTM(facts, T3.rd, 'USD', mo));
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
    // debt (as presented on the balance sheet; see lib/memo/debt.js)
    const dr = computeDebt(tags => instantAt(facts, tags, end), TAGS);
    const debt = dr.debt, comps = dr.comps, debtFound = dr.found;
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
    revenue: rev, grossProfit: gross, rd: rdTotal, operatingIncome: oiEff, operatingIncomeStale: oiStale ? oiStale.fyEnd : null, da, ebitda, ebitdaWhy, netIncome: ni, epsDiluted: eps,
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

// Latest weighted-average diluted share count from a 10-Q / 10-K (used to check cover-page share classes).
const weightedDilutedLatest = facts => instantLatestDur(facts, ['WeightedAverageNumberOfDilutedSharesOutstanding'], 'shares');

module.exports = { AMORT_TAGS, DEPRECIATION_ONLY, revenueLTM, revenueTags, daLTM, weightedDilutedLatest, getFundamentals, flowLTM, flowCandidates, instantLatest, instantAt, series, annualObs, TAGS, extract, SIC_FINANCIAL, DAY, t, days, near, addDays, latestFilingInfo };
