'use strict';
// SECTOR MODULES (banks, REITs, software/SaaS, generic). Selected by SIC code, overridable with sector=bank|reit|software|generic.
// Everything is derived deterministically from SEC XBRL companyfacts + figures already in the memo. A metric that cannot be derived is
// reported as "not found" / "not disclosed" with the reason - nothing is estimated. Non-GAAP company metrics (AFFO, reported NIM, ...) are never invented.
const sec = require('../sec');
const X = require('../xbrl');
const F = require('./fmt');
const { series, flowLTM, instantLatest, instantAt, addDays, t: tms, DAY } = X;

const PREF = ['PreferredStockValue', 'PreferredStockValueOutstanding', 'PreferredStockCarryingValue', 'PreferredStockIncludingAdditionalPaidInCapitalNetOfDiscount'];
const SECTORS = {
  bank: { label: 'Bank', sics: [6021, 6022, 6029, 6035, 6036] },
  reit: { label: 'REIT', sics: [6798] },
  software: { label: 'Software / SaaS', sics: [7370, 7371, 7372, 7373, 7374] },
  generic: { label: 'Generic (no sector module)', sics: [] },
};
function detect(sic, override) {
  const o = String(override || 'auto').toLowerCase();
  if (SECTORS[o]) return { key: o, by: 'override (sector=' + o + ')', override: true };
  const n = Number(sic);
  for (const k of ['bank', 'reit', 'software']) if (SECTORS[k].sics.includes(n)) return { key: k, by: 'SIC ' + sic, override: false };
  return { key: 'generic', by: sic ? 'SIC ' + sic + ' (no sector module for this SIC)' : 'no SIC code', override: false };
}

const pctD = (x, d = 1) => F.pct(x, d);
function mkSrcs(cik, sub) {
  const r = (sub && sub.filings && sub.filings.recent) || { accessionNumber: [], primaryDocument: [], form: [], filingDate: [] };
  return c => {
    if (!c || !c.accn) return null;
    const i = r.accessionNumber.indexOf(c.accn);
    const base = sec.filingUrl(cik, c.accn);
    return { kind: 'sec', accn: c.accn, form: c.form || (i >= 0 ? r.form[i] : null), filed: c.filed || (i >= 0 ? r.filingDate[i] : null), asOf: c.end || c.periodEnd || c.asOf || null, period: c.end || c.periodEnd || null, url: i >= 0 && r.primaryDocument[i] ? base + r.primaryDocument[i] : `${base}${c.accn}-index.htm` };
  };
}

async function run({ modules, ticker, override }) {
  const fil = modules.filings && modules.filings.ok ? modules.filings.data : null;
  const fin = modules.financials && modules.financials.ok ? modules.financials.data : null;
  const val = modules.valuation && modules.valuation.ok ? modules.valuation.data : null;
  const ent = fil ? fil.entity : { ticker };
  const T = (val && val.target) || {};
  const det = detect(ent.sic, override);
  const out = { key: det.key, label: SECTORS[det.key].label, selected_by: det.by, override: det.override, sic: ent.sic || null, industry: ent.industry || null, metrics: [], notes: [], warnings: [] };
  const numbers = [], sources = [];
  const NF = (key, label, why, display) => numbers.push({ section: 'Sector', key: 'sector.' + key, label, value: null, unit: null, display: display || 'not found', src: null, status: 'NOT_FOUND', method: 'not derivable', detail: why });
  const OK = (key, label, value, unit, display, src, method, status = 'SOURCED', detail = null) => numbers.push({ section: 'Sector', key: 'sector.' + key, label, value, unit, display, src, status, method, detail });
  // ---- successor / predecessor registrant disclosure (audit finding: XOM)
  try {
    const tm = await sec.tickerMap();
    const th = tm.byTicker.get(String(ticker).toUpperCase());
    if (th && ent.cik && sec.pad10(th.cik) !== sec.pad10(ent.cik)) out.warnings.push(`REGISTRANT NOTE: ticker ${ticker} maps to CIK ${th.cik} (${th.name}), but the filings and XBRL financials used here come from CIK ${ent.cik} (${ent.name}), the registrant whose accession-number prefix appears on the latest 10-Q/10-K. This usually follows a holding-company reorganisation; verify on EDGAR.`);
  } catch (e) { /* ignore */ }
  if (det.key === 'generic') { out.notes.push('No sector-specific module applies; the general memo metrics are used. Set sector=bank|reit|software to force one.'); return finish(); }
  let facts = null, sub = null;
  try {
    const { getProvider } = require('../providers');
    const prov = getProvider((fil && fil.provider) || 'edgar');
    [facts, sub] = await Promise.all([prov.getFacts(ent), sec.getSubmissions(ent.cik)]);
  } catch (e) { out.warnings.push('Sector data could not be fetched: ' + e.message); }
  const srcOf = mkSrcs(ent.cik, sub);
  const have = facts && facts.facts && facts.facts['us-gaap'];
  // ---- helpers over companyfacts
  const niAnchor = have ? flowLTM(facts, X.TAGS.netIncome) : null;
  const mo = niAnchor && niAnchor.fyEnd ? { minEnd: addDays(niAnchor.fyEnd, -400) } : {};
  const flow = (tags, unit = 'USD') => (have ? flowLTM(facts, tags, unit, mo) : null);
  const instAgo = (tags, end, unit = 'USD') => {
    for (const tag of tags) {
      const c = series(facts, tag, unit).filter(o => !o.start && Math.abs(tms(o.end) - (tms(end) - 365 * DAY)) <= 12 * DAY && /^10-[KQ]/.test(o.form || ''));
      if (c.length) return c.reduce((a, b) => (b.filed > a.filed ? b : a));
    }
    return null;
  };
  const refEnd = niAnchor ? niAnchor.periodEnd : null;
  // reject stale instants (tag last reported >100 days before the latest net-income period end)
  const instNow = (tags, unit = 'USD') => { const x = have ? instantLatest(facts, tags, unit) : null; return x && refEnd && x.end < addDays(refEnd, -100) ? null : x; };
  const cellSrc = c => srcOf(c && { accn: c.accn, form: c.form, filed: c.filed, end: c.periodEnd || c.end });
  const sameBasis = (...cs) => cs.every(c => c && c.periodEnd === cs[0].periodEnd && c.ltm === cs[0].ltm);
  const basisTxt = c => (c ? (c.ltm ? `LTM to ${c.periodEnd}` : `fiscal year ended ${c.periodEnd}`) : '');
  const usdm = v => (v == null ? null : v / 1e6);
  const mcap = T.mcap, price = T.price;

  if (det.key === 'bank') {
    const nii = flow(['InterestIncomeExpenseNet']), nonII = flow(['NoninterestIncome']), nonIE = flow(['NoninterestExpense']);
    const prov = flow(['ProvisionForLoanLeaseAndOtherLosses', 'ProvisionForCreditLosses', 'ProvisionForLoanAndLeaseLosses']);
    if (nii) OK('bank.nii', 'Net interest income (LTM)', usdm(nii.value), 'USD m', F.usdm(usdm(nii.value)), cellSrc(nii), `XBRL ${nii.tag}; ${basisTxt(nii)}`); else NF('bank.nii', 'Net interest income (LTM)', 'InterestIncomeExpenseNet not tagged / not current in XBRL.');
    if (nonII) OK('bank.nonii', 'Noninterest income (LTM)', usdm(nonII.value), 'USD m', F.usdm(usdm(nonII.value)), cellSrc(nonII), `XBRL ${nonII.tag}; ${basisTxt(nonII)}`); else NF('bank.nonii', 'Noninterest income (LTM)', 'NoninterestIncome not tagged in XBRL.');
    if (nii && nonII && nonIE && sameBasis(nii, nonII, nonIE) && nii.value + nonII.value > 0) {
      const eff = nonIE.value / (nii.value + nonII.value);
      OK('bank.efficiency', 'Efficiency ratio (noninterest expense / (NII + noninterest income))', eff, '%', pctD(eff), cellSrc(nii), `Computed from XBRL ${nonIE.tag} / (${nii.tag} + ${nonII.tag}); ${basisTxt(nii)}. Not tax-equivalent; the bank's own reported (managed/FTE) ratio can differ.`, 'SOURCED');
    } else NF('bank.efficiency', 'Efficiency ratio', 'Needs NoninterestExpense, InterestIncomeExpenseNet and NoninterestIncome on the same period basis in XBRL.');
    if (prov) OK('bank.provision', 'Provision for credit losses (LTM)', usdm(prov.value), 'USD m', F.usdm(usdm(prov.value)), cellSrc(prov), `XBRL ${prov.tag}; ${basisTxt(prov)}`); else NF('bank.provision', 'Provision for credit losses (LTM)', 'No provision tag found in XBRL.');
    // equity base
    const eqNow = instNow(['StockholdersEquity']);
    const end = eqNow && eqNow.end;
    const pref = end ? instantAt(facts, PREF, end) : null;
    const gw = end ? instantAt(facts, ['Goodwill'], end) : null;
    const intang = end ? instantAt(facts, ['IntangibleAssetsNetExcludingGoodwill', 'FiniteLivedIntangibleAssetsNet'], end) : null;
    const eqAgo = end ? instAgo(['StockholdersEquity'], end) : null;
    const prefAgo = end && eqAgo ? instAgo(PREF, end) : null;
    const gwAgo = end && eqAgo ? instAgo(['Goodwill'], end) : null;
    const inAgo = end && eqAgo ? instAgo(['IntangibleAssetsNetExcludingGoodwill', 'FiniteLivedIntangibleAssetsNet'], end) : null;
    const niC = flow(['NetIncomeLossAvailableToCommonStockholdersBasic']) || niAnchor;
    const prefNote = pref ? '' : ' Preferred stock not tagged: treated as none.';
    if (eqNow) {
      const common = eqNow.val - (pref ? pref.val : 0);
      const commonAgo = eqAgo ? eqAgo.val - (prefAgo ? prefAgo.val : 0) : null;
      if (mcap != null && common > 0) OK('bank.pb', 'Price / book value (common equity)', mcap / (common / 1e6), 'x', F.mult(mcap / (common / 1e6), 2), cellSrc(eqNow), `Market cap (price x cover shares) / (StockholdersEquity - preferred) at ${eqNow.end}.${prefNote}`, pref ? 'SOURCED' : 'UNVERIFIED'); else NF('bank.pb', 'Price / book value', 'Needs market cap and StockholdersEquity.');
      if (niC && sameBasisOk(niC)) {
        const avg = commonAgo != null ? (common + commonAgo) / 2 : common;
        OK('bank.roe', 'Return on common equity (ROE)', niC.value / avg, '%', pctD(niC.value / avg), cellSrc(niC), `${niC.tag} ${basisTxt(niC)} / ${commonAgo != null ? 'average of common equity at ' + eqNow.end + ' and ' + eqAgo.end : 'common equity at ' + eqNow.end + ' only (no balance a year earlier found)'}.${prefNote}`, pref ? 'SOURCED' : 'UNVERIFIED');
      } else NF('bank.roe', 'Return on common equity (ROE)', 'Net income LTM not found.');
      if (gw) {
        const tce = common - gw.val - (intang ? intang.val : 0);
        const tceAgo = commonAgo != null && gwAgo ? commonAgo - gwAgo.val - (inAgo ? inAgo.val : 0) : null;
        const intNote = intang ? '' : ' Other intangibles not tagged: excluded from the deduction.';
        if (tce > 0) {
          if (mcap != null) OK('bank.ptbv', 'Price / tangible book value', mcap / (tce / 1e6), 'x', F.mult(mcap / (tce / 1e6), 2), cellSrc(eqNow), `Market cap / (common equity - Goodwill${intang ? ' - ' + intang.tag : ''}) at ${eqNow.end}.${prefNote}${intNote} Mortgage-servicing rights etc. are not deducted, so the bank's own TBV can differ.`, 'UNVERIFIED');
          if (niC && sameBasisOk(niC)) { const avg = tceAgo != null && tceAgo > 0 ? (tce + tceAgo) / 2 : tce; OK('bank.rotce', 'Return on tangible common equity (ROTCE, approx.)', niC.value / avg, '%', pctD(niC.value / avg), cellSrc(niC), `${niC.tag} ${basisTxt(niC)} / ${tceAgo != null && tceAgo > 0 ? 'average' : 'period-end'} tangible common equity (common equity - Goodwill${intang ? ' - ' + intang.tag : ''}).${prefNote}${intNote} Approximation: the bank's reported ROTCE uses its own definitions.`, 'UNVERIFIED'); }
        } else NF('bank.ptbv', 'Price / tangible book value', 'Tangible common equity is not positive on these XBRL tags.');
      } else { NF('bank.ptbv', 'Price / tangible book value', 'Goodwill not tagged in XBRL, so tangible equity cannot be derived.'); NF('bank.rotce', 'ROTCE', 'Goodwill not tagged in XBRL.'); }
    } else { NF('bank.pb', 'Price / book value', 'StockholdersEquity not found.'); NF('bank.roe', 'ROE', 'StockholdersEquity not found.'); NF('bank.ptbv', 'P/TBV', 'StockholdersEquity not found.'); NF('bank.rotce', 'ROTCE', 'StockholdersEquity not found.'); }
    function sameBasisOk(c) { return c && c.value != null; }
    // NIM: no standard XBRL element; show a clearly-labelled proxy only
    NF('bank.nim', 'Net interest margin (reported NIM)', 'The reported NIM (NII / average interest-earning assets) is in the 10-K/10-Q MD&A tables and has no standard US-GAAP XBRL element, so it is not derived here. See the proxy below.');
    const aNow = end ? instantAt(facts, ['Assets'], end) : null, aAgo = end ? instAgo(['Assets'], end) : null;
    if (nii && nii.ltm !== undefined && aNow && aAgo) OK('bank.nii_assets', 'NII / average total assets (proxy, NOT the reported NIM)', nii.value / ((aNow.val + aAgo.val) / 2), '%', pctD(nii.value / ((aNow.val + aAgo.val) / 2), 2), cellSrc(nii), `${nii.tag} ${basisTxt(nii)} / average of Assets at ${aNow.end} and ${aAgo.end}. Lower than NIM because assets include non-earning assets.`, 'UNVERIFIED');
    // CET1
    const cet = instNow(['CommonEquityTier1CapitalRatio', 'CommonEquityTier1CapitalRatioActual'], 'pure');
    if (cet) OK('bank.cet1', 'CET1 capital ratio', cet.val, '%', pctD(cet.val, 2), cellSrc(cet), `XBRL ${cet.tag} at ${cet.end} (regulatory-capital note; basis per the filing, e.g. Standardized vs Advanced)`); else NF('bank.cet1', 'CET1 capital ratio', 'Not tagged in the XBRL facts found (it appears in the filing\'s regulatory-capital disclosures).');
    // loans & deposits growth
    for (const [k, label, tags] of [['loans', 'Loans', ['LoansAndLeasesReceivableNetReportedAmount', 'FinancingReceivableExcludingAccruedInterestAfterAllowanceForCreditLoss', 'LoansAndLeasesReceivableNetOfDeferredIncome', 'LoansReceivableNet']], ['deposits', 'Deposits', ['Deposits']]]) {
      const now = instNow(tags);
      const ago = now ? instAgo(tags, now.end) : null;
      if (now) {
        OK('bank.' + k, label + (k === 'loans' ? ' (net)' : '') + ' (latest)', usdm(now.val), 'USD m', F.usdm(usdm(now.val)), cellSrc(now), `XBRL ${now.tag} at ${now.end}`);
        if (ago && ago.val) OK('bank.' + k + '_growth', label + ' growth YoY', now.val / ago.val - 1, '%', F.pctS(now.val / ago.val - 1), cellSrc(now), `${now.tag}: ${now.end} vs ${ago.end} (as reported in ${ago.form} ${ago.accn})`); else NF('bank.' + k + '_growth', label + ' growth YoY', 'No balance a year earlier found in XBRL.');
      } else { NF('bank.' + k, label, tags[0] + ' not tagged.'); NF('bank.' + k + '_growth', label + ' growth YoY', 'No balance found.'); }
    }
    if (nii && nonII) { /* revenue memo */ }
  }

  if (det.key === 'reit') {
    const NIc = flow(['NetIncomeLoss', 'ProfitLoss']);
    const NIall = flow(['ProfitLoss']) || NIc;
    const rev = (have ? X.revenueLTM(facts, mo) : null) || flow(['LeaseIncome', 'OperatingLeasesIncomeStatementLeaseRevenue']);
    const da = flow(['RealEstateInvestmentPropertyDepreciation', 'DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'DepreciationAmortizationAndAccretionNet']);
    const gain = flow(['GainLossOnSaleOfProperties', 'GainLossOnSaleOfPropertiesNetOfApplicableIncomeTaxes', 'GainLossOnDispositionOfRealEstate', 'GainLossOnSaleOfPropertyPlantEquipment']);
    const imp = flow(['ImpairmentOfRealEstate']);
    const intr = flow(['InterestExpense', 'InterestExpenseNonoperating', 'InterestExpenseDebt', 'InterestAndDebtExpense']);
    const tax = flow(['IncomeTaxExpenseBenefit']);
    const propx = flow(['DirectCostsOfLeasedAndRentedPropertyOrEquipment', 'CostOfRealEstateRevenue']);
    const missingOf = (o, base) => Object.entries(o).filter(([, c]) => !c || (base && c.periodEnd !== base.periodEnd) || (base && c.ltm !== base.ltm)).map(([k]) => k).join(', ');
    // FFO (NAREIT-style approximation) only when NI, D&A and gains share a period basis
    if (NIall && da && gain && sameBasis(NIall, da, gain)) {
      const impOk = imp && sameBasis(NIall, imp);
      const ffo = NIall.value + da.value - gain.value + (impOk ? imp.value : 0);
      OK('reit.ffo', 'FFO, NAREIT-style approximation (LTM)', usdm(ffo), 'USD m', F.usdm(usdm(ffo)), cellSrc(NIall), `${NIall.tag} + ${da.tag}${impOk ? ' + ' + imp.tag : ''} - ${gain.tag}; ${basisTxt(NIall)}. DERIVED from XBRL, not the company's reported FFO (which has its own adjustments${impOk ? '' : '; impairments were not tagged for these periods, so none were added'}).`, 'UNVERIFIED');
      if (mcap != null && ffo > 0) OK('reit.pffo', 'P / FFO (market cap / derived FFO)', mcap / usdm(ffo), 'x', F.mult(mcap / usdm(ffo)), cellSrc(NIall), `Market cap ${F.usdm(mcap)} / derived FFO; inherits the FFO approximation caveat.`, 'UNVERIFIED'); else NF('reit.pffo', 'P / FFO', 'Needs market cap and positive FFO.');
    } else { NF('reit.ffo', 'FFO (NAREIT)', 'FFO is a company-reported non-GAAP measure; it could not be derived because these inputs are missing, stale or on a different period basis in XBRL: ' + missingOf({ 'net income': NIall, 'depreciation & amortization': da, 'gains on property sales': gain }, NIall) + '.', 'not disclosed'); NF('reit.pffo', 'P / FFO', 'FFO not available (see above).', 'not disclosed'); }
    NF('reit.affo', 'AFFO', 'AFFO is a company-specific non-GAAP measure with no standard XBRL element; it is not derived here.', 'not disclosed');
    if (rev && propx && sameBasis(rev, propx)) OK('reit.noi', 'NOI, approximate (revenue - property operating expenses, LTM)', usdm(rev.value - propx.value), 'USD m', F.usdm(usdm(rev.value - propx.value)), cellSrc(rev), `${rev.tag} - ${propx.tag}; ${basisTxt(rev)}. DERIVED approximation: the company's reported NOI uses its own definition (may exclude lease termination fees, straight-line rent, etc.).`, 'UNVERIFIED'); else NF('reit.noi', 'NOI', 'Needs revenue and a property-expense tag on the same period basis; company-reported NOI has no standard XBRL element.');
    NF('reit.occupancy', 'Occupancy / leased %', 'Occupancy is disclosed in MD&A/Item 2 text, not in XBRL; this tool does not parse it.');
    // EBITDAre & leverage
    const debt = T.debt, cash = T.cash;
    if (NIall && intr && tax && da && gain && sameBasis(NIall, intr, tax, da, gain)) {
      const impOk = imp && sameBasis(NIall, imp);
      const e = NIall.value + intr.value + tax.value + da.value - gain.value + (impOk ? imp.value : 0);
      OK('reit.ebitdare', 'EBITDAre, NAREIT-style approximation (LTM)', usdm(e), 'USD m', F.usdm(usdm(e)), cellSrc(NIall), `${NIall.tag} + ${intr.tag} + ${tax.tag} + ${da.tag}${impOk ? ' + ' + imp.tag : ''} - ${gain.tag}; ${basisTxt(NIall)}. DERIVED from XBRL.`, 'UNVERIFIED');
      if (debt != null && e > 0) OK('reit.debt_ebitdare', 'Debt / EBITDAre', debt / usdm(e), 'x', F.mult(debt / usdm(e)), cellSrc(NIall), `Total debt ${F.usdm(debt)} (balance sheet, excl. leases) / derived EBITDAre. ${out.label} balance-sheet debt is the memo's figure.`, 'UNVERIFIED'); else NF('reit.debt_ebitdare', 'Debt / EBITDAre', 'Needs total debt and positive EBITDAre.');
    } else { NF('reit.ebitdare', 'EBITDAre', 'Needs net income, interest expense, income taxes, D&A and gains on sales on the same current period basis in XBRL; missing, stale or on a different basis: ' + missingOf({ 'net income': NIall, 'interest expense': intr, 'income taxes': tax, 'depreciation & amortization': da, 'gains on property sales': gain }, NIall) + '.'); NF('reit.debt_ebitdare', 'Debt / EBITDAre', 'EBITDAre not available.'); }
    if (mcap != null && debt != null) { const ev = mcap + debt + (T.pref || 0) + (T.mi || 0) - (cash || 0); OK('reit.ev', 'Enterprise value (REIT basis: market cap + debt + preferred + NCI - cash)', ev, 'USD m', F.usdm(ev), cellSrc(NIall || NIc) || srcOf({ accn: T.ev_accn }) || null, 'Computed from the memo\'s market cap (secondary price feed x cover-page shares) and balance-sheet items from the filing cited; the general memo marks EV as not meaningful for SIC 6xxx financials.', 'DERIVED'); }
  }

  if (det.key === 'software') {
    const rg = T.rev_growth, gm = T.gross_margin, fm = T.fcf_margin;
    const ltmRev = fin && fin.ltm && fin.ltm.revenue;
    const rs = ltmRev ? srcOf({ accn: ltmRev.accn, form: ltmRev.form, filed: ltmRev.filed, end: ltmRev.periodEnd }) : null;
    if (rg != null) OK('sw.growth', 'Revenue growth', rg, '%', F.pctS(rg), rs, `Basis: ${T.rev_growth_basis || 'as in financial profile'}`); else NF('sw.growth', 'Revenue growth', 'Revenue growth not available.');
    if (gm != null) OK('sw.gm', 'Gross margin (LTM)', gm, '%', pctD(gm), rs, 'GrossProfit / revenue, XBRL LTM'); else NF('sw.gm', 'Gross margin (LTM)', 'GrossProfit not tagged in XBRL.');
    if (fm != null) OK('sw.fcfm', 'FCF margin (LTM)', fm, '%', pctD(fm), rs, '(Operating cash flow - capex) / revenue, XBRL LTM'); else NF('sw.fcfm', 'FCF margin (LTM)', 'FCF could not be derived from XBRL.');
    if (rg != null && fm != null) OK('sw.r40', 'Rule of 40 (revenue growth + FCF margin)', rg + fm, '%', pctD(rg + fm), rs, 'Revenue growth (YTD vs prior YTD or fiscal year, see basis above) + LTM FCF margin. Mixed period bases: indicative only.', 'SOURCED'); else NF('sw.r40', 'Rule of 40', 'Needs both revenue growth and FCF margin.');
    const sbc = fin && fin.ltm && fin.ltm.sbc;
    if (sbc && T.revenue) OK('sw.sbc', 'Share-based compensation % of revenue (LTM)', sbc.v / (T.revenue * 1e6), '%', pctD(sbc.v / (T.revenue * 1e6)), srcOf({ accn: sbc.accn, form: sbc.form, filed: sbc.filed, end: sbc.periodEnd }), `XBRL ${sbc.tag} / revenue; ${sbc.ltm ? 'LTM to ' + sbc.periodEnd : 'fiscal year ' + sbc.periodEnd}`); else NF('sw.sbc', 'SBC % of revenue', 'Share-based compensation not tagged in XBRL cash-flow data.');
    const rpo = instNow(['RevenueRemainingPerformanceObligation']);
    if (rpo) {
      OK('sw.rpo', 'Remaining performance obligations (RPO)', usdm(rpo.val), 'USD m', F.usdm(usdm(rpo.val)), cellSrc(rpo), `XBRL ${rpo.tag} at ${rpo.end}`);
      const ago = instAgo(['RevenueRemainingPerformanceObligation'], rpo.end);
      if (ago && ago.val) OK('sw.rpo_growth', 'RPO growth YoY', rpo.val / ago.val - 1, '%', F.pctS(rpo.val / ago.val - 1), cellSrc(rpo), `${rpo.end} vs ${ago.end}`); else NF('sw.rpo_growth', 'RPO growth YoY', 'No RPO a year earlier found.');
      if (T.revenue) OK('sw.rpo_rev', 'RPO / LTM revenue', rpo.val / (T.revenue * 1e6), 'x', F.mult(rpo.val / (T.revenue * 1e6), 2), cellSrc(rpo), 'RPO / LTM revenue');
    } else { NF('sw.rpo', 'Remaining performance obligations (RPO)', 'RevenueRemainingPerformanceObligation is not tagged for this company.'); }
  }
  return finish();

  function finish() {
    // sources for the numbers
    for (const n of numbers) if (n.src) sources.push(n.src);
    out.metrics = numbers.map(n => ({ key: n.key, label: n.label, display: n.display, status: n.status, value: n.value, unit: n.unit, method: n.method, detail: n.detail, accn: n.src ? n.src.accn : null }));
    const counts = { verified: numbers.filter(n => n.status === 'VERIFIED').length, total: numbers.filter(n => ['VERIFIED', 'SOURCED', 'UNVERIFIED'].includes(n.status)).length, notfound: numbers.filter(n => n.status === 'NOT_FOUND').length };
    return { module: 'sector', ok: true, title: 'Sector: ' + out.label, ms: 0, summary: `${out.label} module (${out.selected_by}): ${numbers.length - counts.notfound} metrics derived, ${counts.notfound} not found.`, data: out, numbers, checks: [], gaps: out.warnings.slice(), sources, counts };
  }
}

// Insert the sector section (and data notes) into the neutral document model used by the PDF/DOCX renderers.
function injectDoc(model, memo) {
  const bl = model.blocks, quick = memo.depth === 'quick';
  const sh = x => { x = String(x || ''); return x.length > 230 ? x.slice(0, 229) + '\u2026' : x; };
  const w = memo.warnings || [];
  if (w.length) { const i = bl.findIndex(b => b.k === 'box'); if (i >= 0) bl.splice(i + 1, 0, { k: 'p', basis: 'F', src: { url: 'https://data.sec.gov/api/xbrl/companyfacts/CIK' + String((memo.entity && memo.entity.cik) || '').padStart(10, '0') + '.json', title: 'SEC EDGAR XBRL company facts' }, r: [{ t: 'DATA NOTES: ', b: true, c: 'red' }, { t: w.join(' '), c: 'red' }] }); }
  const done = m => { require('./docmodel').finalizeTags(bl); return m; };
  const sc = memo.sector;
  if (!sc || sc.key === 'generic' || !sc.metrics || !sc.metrics.length) return done(model);
  // director layout keeps its 13 numbered sections: sector metrics become a sub-heading inside section 5 (Financial profile)
  let i = model.director ? bl.findIndex(b => b.k === 'h1' && /^6\. /.test(b.t || '')) : bl.findIndex(b => b.k === 'h1' && /^\d+\. Valuation/.test(b.t || ''));
  if (i < 0) i = bl.findIndex(b => b.k === 'pb');
  if (i < 0) i = bl.length;
  const col = st => (st === 'NOT_FOUND' ? 'red' : st === 'VERIFIED' ? 'green' : 'muted');
  const rows = sc.metrics.map(m => (quick ? [m.label, m.display, { t: m.status === 'NOT_FOUND' ? 'NOT FOUND' : m.status, b: true, c: col(m.status) }] : [m.label, m.display, { t: m.status === 'NOT_FOUND' ? 'NOT FOUND' : m.status, b: true, c: col(m.status) }, sh((m.method || '') + (m.detail ? ' ' + m.detail : ''))]));
  const add = [
    model.director ? { k: 'h2', t: 'Sector metrics: ' + sc.label + ' [F]' } : { k: 'h1', t: 'Sector Metrics: ' + sc.label },
    { k: 'p', secsrc: true, r: [{ t: 'Source: SEC EDGAR XBRL company facts', l: 'https://data.sec.gov/api/xbrl/companyfacts/CIK' + String((memo.entity && memo.entity.cik) || '').padStart(10, '0') + '.json', c: 'link' }] },
    { k: 'p', basis: 'F', r: [{ t: `Selected by ${sc.selected_by}. Every metric is derived from SEC XBRL; anything that cannot be derived is shown as "not found" / "not disclosed" with the reason. Derived approximations are marked UNVERIFIED (no independent cross-check) and can differ from company-reported non-GAAP figures.`, c: 'muted' }] },
    { k: 'table', small: true, cols: quick ? [{ w: 3 }, { w: 1.1, a: 'r' }, { w: 1.2, a: 'c' }] : [{ w: 2.8 }, { w: 1.1, a: 'r' }, { w: 1.2, a: 'c' }, { w: 4.4 }], head: quick ? ['Metric', 'Value', 'Status'] : ['Metric', 'Value', 'Status', 'Basis / reason'], rows, basis: 'F', src: { url: 'https://data.sec.gov/api/xbrl/companyfacts/CIK' + String((memo.entity && memo.entity.cik) || '').padStart(10, '0') + '.json', title: 'SEC EDGAR XBRL company facts \u00b7 ' + sc.label + ' sector metrics (derived from tagged facts)' } },
  ];
  bl.splice(i, 0, ...add);
  return done(model);
}

module.exports = { run, detect, SECTORS, injectDoc };
