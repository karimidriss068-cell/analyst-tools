'use strict';
// Which non-operating items are PRESENTED on the face of the income statement, read from the 10-K's inline XBRL (ix:nonFraction names per row).
// Needed because issuers use the same us-gaap concepts differently: Pfizer's OtherNonoperatingIncomeExpense is the whole "Other (income)/deductions-net"
// line (interest already inside it), while J&J reports interest income, interest expense and other as separate lines.
// Operating income (derived) = pre-tax income - (sum of non-operating items shown on the face of the statement).
const { parseContexts } = require('./segments');
const ENT = { '&amp;': '&', '&#38;': '&', '&nbsp;': ' ', '&#160;': ' ', '&lt;': '<', '&gt;': '>' };
const text = s => String(s).replace(/<[^>]+>/g, ' ').replace(/&#?\w+;/g, m => ENT[m] || ' ').replace(/\s+/g, ' ').trim();
const attr = (tag, n) => { const m = new RegExp('\\b' + n + '="([^"]*)"', 'i').exec(tag); return m ? m[1] : null; };

const INCOME_POSITIVE = /^(InvestmentIncomeInterest|InterestIncomeOther|InterestAndOtherIncome|InvestmentIncomeInterestAndDividend|InvestmentIncomeNet|OtherNonoperatingIncomeExpense|OtherNonoperatingIncome|NonoperatingIncomeExpense|InterestIncomeExpenseNet|InterestIncomeExpenseNonoperatingNet|InterestRevenueExpenseNet|IncomeLossFromEquityMethodInvestments|GainLoss.*|Gains?Losses.*|MarketableSecuritiesRealizedGainLoss|ForeignCurrencyTransactionGainLossBeforeTax|NonoperatingGainsLosses|InvestmentIncomeDividend)$/;
const EXPENSE_POSITIVE = /^(InterestExpense|InterestExpenseNonoperating|InterestExpenseDebt|InterestAndDebtExpense|InterestExpenseOther|InterestExpenseLongTermDebt|OtherNonoperatingExpense|NetPeriodicDefinedBenefitsExpenseReversalOfExpenseExcludingServiceCostComponent|DefinedBenefitPlanNetPeriodicBenefitCostCreditExcludingServiceCostComponent)$/;

// the fact of a row that belongs to the latest period (statements list columns newest-first or oldest-first); label-embedded notes come first in the row
function latestFact(row, ctxs) {
  const fs = row.facts.filter(f => f.cell !== 0);
  const withEnd = fs.map(f => { const c = ctxs.get(f.ctx); return { f, end: c ? (c.end || c.instant) : null }; }).filter(x => x.end);
  if (!withEnd.length) return fs[fs.length ? 0 : 0] || null;
  const max = withEnd.reduce((m, x) => (x.end > m ? x.end : m), '');
  const cands = withEnd.filter(x => x.end === max);
  // several facts can share the latest end (label-embedded + value cell): prefer the one in the last cell group
  return cands[cands.length - 1].f;
}

function incomeStatementRows(html) {
  let best = null;
  for (const m of String(html).matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const rows = (m[0].match(/<tr\b[\s\S]*?<\/tr>/gi) || []).map(tr => {
      const label = text((/<t[dh]\b[\s\S]*?<\/t[dh]>/i.exec(tr) || [''])[0]);
      const facts = [...tr.matchAll(/<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/gi)].map(f => {
        const a = f[1]; const raw = text(f[2]).replace(/[,$\s]/g, '');
        let v = /^[-–—]*$/.test(raw) ? 0 : Number(raw.replace(/[()]/g, ''));
        if (!isFinite(v)) return null;
        v = v * Math.pow(10, Number(attr(a, 'scale') || 0)) * (attr(a, 'sign') === '-' ? -1 : 1);
        return { concept: String(attr(a, 'name') || '').replace(/^[\w-]+:/, ''), value: v, ctx: attr(a, 'contextRef'), cell: tr.indexOf(f[0]) < tr.search(/<\/t[dh]>/i) ? 0 : 1 };
      }).filter(Boolean);
      return { label, facts };
    }).filter(r => r.label || r.facts.length);
    const flat = rows.map(r => r.label).join('|');
    const isIncome = /net (income|earnings|\(loss\)|profit)/i.test(flat) && /diluted|dilution/i.test(flat) && /revenue|sales/i.test(flat) && rows.some(r => r.facts.some(f => /BeforeIncomeTaxes/.test(f.concept)));
    if (isIncome && (!best || rows.length > best.length)) best = rows;
  }
  return best;
}

// -> { pretax: {value, concept}, items: [{label, concept, kind:'income'|'expense', value}], operating_income, formula } | null
function faceNonOperating(html) {
  const rows = incomeStatementRows(html);
  if (!rows) return null;
  const ctxs = parseContexts(html);
  const first = r => latestFact(r, ctxs);
  const iPre = rows.findIndex(r => r.facts.length && first(r) && /BeforeIncomeTaxes/.test(first(r).concept));
  const iRev = rows.findIndex(r => r.facts.length && first(r) && /^(Revenues|RevenueFromContract|SalesRevenue|RevenuesNetOfInterest)/.test(first(r).concept));
  if (iPre < 0 || iRev < 0 || iRev >= iPre) return null;
  const items = [];
  for (const r of rows.slice(iRev + 1, iPre)) {
    const f = first(r);
    if (!f) continue;
    if (EXPENSE_POSITIVE.test(f.concept)) items.push({ label: r.label, concept: f.concept, kind: 'expense', value: f.value });
    else if (INCOME_POSITIVE.test(f.concept)) items.push({ label: r.label, concept: f.concept, kind: 'income', value: f.value });
  }
  const pretax = { value: first(rows[iPre]).value, concept: first(rows[iPre]).concept };
  const net = items.reduce((s, x) => s + (x.kind === 'income' ? x.value : -x.value), 0);
  const oi = pretax.value - net;
  return { pretax, items, operating_income: oi, formula: `pretax income - (non-operating items presented on the income statement: ${items.map(x => x.label || x.concept).join('; ') || 'none'})` };
}

// ---- balance sheet: which debt concepts are presented on its face -------------------------------------------------------------------------
// Tags alone cannot tell "debt as presented" from note-level subtotals (CVX tags DebtCurrent 10,918 in its debt note although the balance sheet shows
// short-term debt of 977 because the rest was reclassified to long-term). The balance sheet's own rows decide which concepts count.
const DEBT_CONCEPT = /^(ShortTermBorrowings|ShortTermDebt|DebtCurrent|LongTermDebtCurrent|LongTermDebtNoncurrent|LongTermDebt|LongTermDebtAndCapitalLeaseObligations|LongTermDebtAndCapitalLeaseObligationsCurrent|DebtAndCapitalLeaseObligations|CommercialPaper|NotesAndLoansPayable|NotesPayable|NotesPayableCurrent|NotesPayableNoncurrent|OtherShortTermBorrowings|LoansPayableCurrent|LoansPayable|LongTermLoansPayable|LongTermNotesPayable|ConvertibleNotesPayable|ConvertibleNotesPayableNoncurrent|ConvertibleDebtNoncurrent|SeniorNotesNoncurrent|SeniorNotes|ShortTermBankLoansAndNotesPayable|LineOfCredit|DebtLongtermAndShorttermCombinedAmount|LongTermNotesAndLoans|SecuredDebt|UnsecuredDebt|OtherLongTermDebt|OtherLongTermDebtNoncurrent|LongTermDebtAndCapitalLeaseObligationsIncludingCurrentMaturities|LongTermDebtIncludingCurrentMaturities)$/;
function balanceSheetRows(html) {
  let best = null;
  for (const m of String(html).matchAll(/<table\b[\s\S]*?<\/table>/gi)) {
    const rows = (m[0].match(/<tr\b[\s\S]*?<\/tr>/gi) || []).map(tr => {
      const label = text((/<t[dh]\b[\s\S]*?<\/t[dh]>/i.exec(tr) || [''])[0]);
      const facts = [...tr.matchAll(/<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/gi)].map(f => {
        const a = f[1]; const raw = text(f[2]).replace(/[,$\s]/g, '');
        let v = /^[-\u2013\u2014]*$/.test(raw) ? 0 : Number(raw.replace(/[()]/g, ''));
        if (!isFinite(v)) return null;
        v = v * Math.pow(10, Number(attr(a, 'scale') || 0)) * (attr(a, 'sign') === '-' ? -1 : 1);
        return { concept: String(attr(a, 'name') || '').replace(/^[\w-]+:/, ''), value: v, ctx: attr(a, 'contextRef'), cell: tr.indexOf(f[0]) < tr.search(/<\/t[dh]>/i) ? 0 : 1 };
      }).filter(Boolean);
      return { label, facts };
    }).filter(r => r.label || r.facts.length);
    const flat = rows.map(r => r.label).join('|');
    const isBs = (/total assets/i.test(flat) || /total current liabilities/i.test(flat)) && /(liabilities|equity)/i.test(flat) && rows.filter(r => r.facts.length).length >= 12 && rows.some(r => r.facts.some(f => /^Assets$|^LiabilitiesAndStockholdersEquity$|^LiabilitiesCurrent$/.test(f.concept)));
    if (isBs && rows.some(r => r.facts.some(f => f.concept === 'Assets')) && rows.some(r => r.facts.some(f => /^LiabilitiesAndStockholdersEquity$|^LiabilitiesAndStockholdersEquity/.test(f.concept)))) return rows; // first = the primary statement
  }
  return best;
}

// -> { items: [{label, concept, value, current: bool}], total, has_current_line } | null   (latest-period column)
function faceDebt(html) {
  const rows = balanceSheetRows(html);
  if (!rows) return null;
  const ctxs = parseContexts(html);
  const items = [];
  const seen = new Set();
  for (const r of rows) {
    if (r.facts.some(x => /^LiabilitiesAndStockholdersEquity/.test(x.concept))) break; // parenthetical VIE tables follow the statement
    const f = latestFact({ facts: r.facts.filter(x => x.cell !== 0 || r.facts.every(y => y.cell === 0)) }, ctxs);
    if (!f || !DEBT_CONCEPT.test(f.concept) || /lease/i.test(r.label) && !/debt|borrowing/i.test(r.label)) continue;
    const key = f.concept + '|' + r.label;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ label: r.label, concept: f.concept, value: f.value, includes_current: /IncludingCurrentMaturities$/.test(f.concept), current: /Current$|IncludingCurrentMaturities$|^ShortTerm|^CommercialPaper$|^NotesAndLoansPayable$|^NotesPayableCurrent$|^LoansPayableCurrent$|^OtherShortTermBorrowings$|^LineOfCredit$/.test(f.concept) });
  }
  if (!items.length) return null;
  return { items, total: items.reduce((s, x) => s + x.value, 0), has_current_line: items.some(x => x.current) };
}

module.exports = { faceNonOperating, faceDebt, incomeStatementRows, balanceSheetRows, INCOME_POSITIVE, EXPENSE_POSITIVE, DEBT_CONCEPT };
