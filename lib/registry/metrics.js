'use strict';
// ONE registry of every XBRL metric the memo uses: ordered fallback tags (first match wins), unit, period type, and derivation rules.
// lib/xbrl.js (TAGS) and lib/memo/fin.js (T2) are built from this file; test/registry.js has a unit test per metric.
// dimension: 'none' = consolidated (non-dimensional) facts only, as in the companyfacts API; segment data is read from inline XBRL (lib/memo/segments.js).
const METRICS = [
  { key: "revenue", group: "xbrl", label: "Revenue", unit: "USD", period: "duration", dimension: 'none',
    tags: ["RevenueFromContractWithCustomerExcludingAssessedTax","Revenues","SalesRevenueNet","RevenueFromContractWithCustomerIncludingAssessedTax","SalesRevenueGoodsNet","RevenuesNetOfInterestExpense","SalesRevenueServicesNet"] },
  { key: "operatingIncome", group: "xbrl", label: "Operating income", unit: "USD", period: "duration", dimension: 'none',
    tags: ["OperatingIncomeLoss"] },
  { key: "da", group: "xbrl", label: "Depreciation & amortization", unit: "USD", period: "duration", dimension: 'none',
    tags: ["DepreciationDepletionAndAmortization","DepreciationAndAmortization","DepreciationAmortizationAndAccretionNet","DepreciationAmortizationAndOther","DepreciationOfPropertyPlantAndEquipment","Depreciation"] },
  { key: "netIncome", group: "xbrl", label: "Net income", unit: "USD", period: "duration", dimension: 'none',
    tags: ["NetIncomeLoss","NetIncomeLossAvailableToCommonStockholdersBasic","ProfitLoss"] },
  { key: "epsDiluted", group: "xbrl", label: "Diluted EPS", unit: "USD/shares", period: "duration", dimension: 'none',
    tags: ["EarningsPerShareDiluted","EarningsPerShareBasicAndDiluted","EarningsPerShareBasic"] },
  { key: "cash", group: "xbrl", label: "Cash & equivalents", unit: "USD", period: "instant", dimension: 'none',
    tags: ["CashAndCashEquivalentsAtCarryingValue","CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents","Cash"] },
  { key: "cashPlusSTI", group: "xbrl", label: "Cash + short-term investments", unit: "USD", period: "instant", dimension: 'none',
    tags: ["CashCashEquivalentsAndShortTermInvestments"] },
  { key: "sti", group: "xbrl", label: "Short-term investments", unit: "USD", period: "instant", dimension: 'none',
    tags: ["MarketableSecuritiesCurrent","ShortTermInvestments","AvailableForSaleSecuritiesDebtSecuritiesCurrent","AvailableForSaleSecuritiesCurrent"] },
  { key: "ltDebt", group: "xbrl", label: "Long-term debt (total, as tagged)", unit: "USD", period: "instant", dimension: 'none',
    tags: ["LongTermDebt","DebtAndCapitalLeaseObligations","LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities"] },
  { key: "ltDebtNoncurrent", group: "xbrl", label: "Long-term debt, non-current", unit: "USD", period: "instant", dimension: 'none',
    tags: ["LongTermDebtNoncurrent","LongTermDebtAndCapitalLeaseObligations","LongTermNotesAndLoans","LongTermNotesPayable","LongTermDebtAndCapitalLeaseObligationsNoncurrent","ConvertibleNotesPayableNoncurrent","SeniorNotesNoncurrent","NotesPayableNoncurrent"] },
  { key: "ltDebtCurrent", group: "xbrl", label: "Long-term debt, current portion", unit: "USD", period: "instant", dimension: 'none',
    tags: ["LongTermDebtCurrent","LongTermDebtAndCapitalLeaseObligationsCurrent","DebtCurrent","NotesPayableCurrent"] },
  { key: "stBorrow", group: "xbrl", label: "Short-term borrowings", unit: "USD", period: "instant", dimension: 'none',
    tags: ["ShortTermBorrowings","NotesAndLoansPayable","CommercialPaper","LineOfCredit"] },
  { key: "preferred", group: "xbrl", label: "Preferred stock", unit: "USD", period: "instant", dimension: 'none',
    tags: ["PreferredStockValue","PreferredStockValueOutstanding","TemporaryEquityCarryingAmountAttributableToParent"] },
  { key: "minority", group: "xbrl", label: "Minority interest", unit: "USD", period: "instant", dimension: 'none',
    tags: ["MinorityInterest"] },
  { key: "assets", group: "xbrl", label: "Total assets", unit: "USD", period: "instant", dimension: 'none',
    tags: ["Assets"] },
  { key: "equity", group: "xbrl", label: "Shareholders equity", unit: "USD", period: "instant", dimension: 'none',
    tags: ["StockholdersEquity","StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"] },
  { key: "gross", group: "fin", label: "Gross profit", unit: "USD", period: "duration", dimension: 'none',
    tags: ["GrossProfit"] },
  { key: "ocf", group: "fin", label: "Operating cash flow", unit: "USD", period: "duration", dimension: 'none',
    tags: ["NetCashProvidedByUsedInOperatingActivities","NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"] },
  { key: "capex", group: "fin", label: "Capital expenditure", unit: "USD", period: "duration", dimension: 'none',
    tags: ["PaymentsToAcquirePropertyPlantAndEquipment","PaymentsToAcquireProductiveAssets","PaymentsForCapitalImprovements","PaymentsToAcquireOtherPropertyPlantAndEquipment"] },
  { key: "sbc", group: "fin", label: "Share-based compensation", unit: "USD", period: "duration", dimension: 'none',
    tags: ["ShareBasedCompensation","AllocatedShareBasedCompensationExpense"] },
  { key: "rdTotal", group: "fin", label: "R&D expense (total)", unit: "USD", period: "duration", dimension: 'none',
    tags: ["ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost","ResearchAndDevelopmentExpenseSoftwareExcludingAcquiredInProcessCost"] },
  { key: "rd", group: "fin", label: "R&D / acquired in-process R&D (tag semantics vary)", unit: "USD", period: "duration", dimension: 'none',
    tags: ["ResearchAndDevelopmentExpense"] },
  { key: "dividends", group: "fin", label: "Dividends paid", unit: "USD", period: "duration", dimension: 'none',
    tags: ["PaymentsOfDividendsCommonStock","PaymentsOfOrdinaryDividends","PaymentsOfDividends"] },
  { key: "buybacks", group: "fin", label: "Share repurchases", unit: "USD", period: "duration", dimension: 'none',
    tags: ["PaymentsForRepurchaseOfCommonStock","PaymentsForRepurchaseOfEquity"] },
  { key: "intExp", group: "fin", label: "Interest expense", unit: "USD", period: "duration", dimension: 'none',
    tags: ["InterestExpenseNonoperating","InterestExpense","InterestExpenseDebt"] },
  { key: "intInc", group: "fin", label: "Interest income", unit: "USD", period: "duration", dimension: 'none',
    tags: ["InvestmentIncomeInterest","InterestIncomeOther","InvestmentIncomeInterestAndDividend"] },
  { key: "other", group: "fin", label: "Other non-operating income (expense)", unit: "USD", period: "duration", dimension: 'none',
    tags: ["OtherNonoperatingIncomeExpense"] },
  { key: "nonop", group: "fin", label: "Total non-operating income (expense)", unit: "USD", period: "duration", dimension: 'none',
    tags: ["NonoperatingIncomeExpense"] },
  { key: "sga", group: "fin", label: "SG&A", unit: "USD", period: "duration", dimension: 'none',
    tags: ["SellingGeneralAndAdministrativeExpense"] },
  { key: "restr", group: "fin", label: "Restructuring charges", unit: "USD", period: "duration", dimension: 'none',
    tags: ["RestructuringCharges"] },
  { key: "tax", group: "fin", label: "Income tax expense", unit: "USD", period: "duration", dimension: 'none',
    tags: ["IncomeTaxExpenseBenefit"] },
  { key: "pretax", group: "fin", label: "Pre-tax income", unit: "USD", period: "duration", dimension: 'none',
    tags: ["IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest","IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments"] },
  { key: "liabilities", group: "fin", label: "Total liabilities", unit: "USD", period: "instant", dimension: 'none',
    tags: ["Liabilities"] },
  { key: "liabEq", group: "fin", label: "Liabilities and equity", unit: "USD", period: "instant", dimension: 'none',
    tags: ["LiabilitiesAndStockholdersEquity"] },
  { key: "deposits", group: "fin", label: "Deposits", unit: "USD", period: "instant", dimension: 'none',
    tags: ["Deposits"] },
  { key: "loans", group: "fin", label: "Loans", unit: "USD", period: "instant", dimension: 'none',
    tags: ["LoansAndLeasesReceivableNetReportedAmount","LoansAndLeasesReceivableNetOfDeferredIncome"] },
  { key: "nii", group: "fin", label: "Net interest income", unit: "USD", period: "duration", dimension: 'none',
    tags: ["InterestIncomeExpenseNet"] },
  { key: "provision", group: "fin", label: "Credit-loss provision", unit: "USD", period: "duration", dimension: 'none',
    tags: ["ProvisionForLoanLeaseAndOtherLosses","ProvisionForCreditLosses"] },
  { key: "receivables", group: "fin", label: "Receivables", unit: "USD", period: "instant", dimension: 'none',
    tags: ["AccountsReceivableNetCurrent","ReceivablesNetCurrent"] },
  { key: "inventory", group: "fin", label: "Inventory", unit: "USD", period: "instant", dimension: 'none',
    tags: ["InventoryNet","InventoryFinishedGoods"] },
  { key: "payables", group: "fin", label: "Accounts payable", unit: "USD", period: "instant", dimension: 'none',
    tags: ["AccountsPayableCurrent"] },
  { key: "cogs", group: "fin", label: "Cost of revenue", unit: "USD", period: "duration", dimension: 'none',
    tags: ["CostOfRevenue","CostOfGoodsSoldAndServicesSold","CostOfGoodsAndServicesSold"] },
  { key: "dps", group: "fin", label: "Dividends per share (declared, else cash paid)", unit: "USD/shares", period: "duration", dimension: 'none',
    tags: ["CommonStockDividendsPerShareDeclared", "CommonStockDividendsPerShareCashPaid"] },
  { key: "dilShares", group: "fin", label: "Weighted-average diluted shares", unit: "shares", period: "duration", dimension: 'none',
    tags: ["WeightedAverageNumberOfDilutedSharesOutstanding"] },
  { key: "sharesCover", group: "dei", label: "Shares outstanding (cover page)", unit: "shares", period: "instant", dimension: 'none', namespace: "dei",
    tags: ["EntityCommonStockSharesOutstanding"] },
];

// Derived metrics: computed by code from registry metrics when the tagged line is missing. Each result is labelled DERIVED with its formula.
const DERIVED = [
  { key: "operatingIncome", via: "lib/memo/derive.js", requires: ["pretax", "intExp"], optional: ["intInc", "other"], alternative: { requires: ["pretax", "nonop"] },
    formula: "pretax income + interest expense - interest income - other non-operating income (expense), net; alt: pretax income - total non-operating income (expense)",
    crossCheck: "revenue - COGS - SG&A - R&D - in-process R&D - restructuring (within 1%)" },
  { key: "ebitda", via: "lib/memo/fin.js", requires: ["operatingIncome", "da"], formula: "operating income + depreciation & amortization (same period basis)" },
  { key: "fcf", via: "lib/memo/fin.js", requires: ["ocf", "capex"], formula: "operating cash flow - capital expenditure" },
  { key: "netDebt", via: "lib/memo/decision.js", requires: ["ltDebt|ltDebtNoncurrent+ltDebtCurrent", "cashPlusSTI|cash+sti"], formula: "total debt - cash & short-term investments" },
];

const byKey = new Map(METRICS.map(m => [m.key, m]));
const tagsOf = group => Object.fromEntries(METRICS.filter(m => m.group === group).map(m => [m.key, m.tags.slice()]));
const metric = key => { const m = byKey.get(key); if (!m) throw new Error('unknown metric ' + key); return m; };

// Resolve a metric against a companyfacts object: first tag (in registry order) that has an observation of the right unit.
// period 'duration' -> annual (10-K, 340-380 days) observation for `end` (or the latest); 'instant' -> balance-sheet instant at `end` (or latest).
function pickTag(facts, key, { end = null } = {}) {
  const m = metric(key);
  const ns = (facts.facts || {})[m.namespace || 'us-gaap'] || {};
  const DAY = 864e5;
  for (const tag of m.tags) {
    const c = ns[tag];
    const obs = c && c.units && c.units[m.unit];
    if (!obs || !obs.length) continue;
    let rows = obs.filter(o => (m.period === 'instant' ? !o.start : o.start && /^10-K/.test(o.form || '') && (Date.parse(o.end) - Date.parse(o.start)) / DAY >= 340 && (Date.parse(o.end) - Date.parse(o.start)) / DAY <= 380));
    if (m.period === 'instant') rows = rows.filter(o => /^10-[KQ]/.test(o.form || '') || m.namespace === 'dei');
    if (end) rows = rows.filter(o => o.end === end);
    if (!rows.length) continue;
    const o = rows.reduce((a, b) => (b.end > a.end || (b.end === a.end && b.filed > a.filed) ? b : a));
    return { key, tag, value: o.val, end: o.end, unit: m.unit, accn: o.accn, form: o.form, filed: o.filed, rank: m.tags.indexOf(tag) };
  }
  return null;
}

module.exports = { METRICS, DERIVED, byKey, metric, tagsOf, pickTag };
