'use strict';
// Which non-operating items are PRESENTED on the face of the income statement, read from the 10-K's inline XBRL (ix:nonFraction names per row).
// Needed because issuers use the same us-gaap concepts differently: Pfizer's OtherNonoperatingIncomeExpense is the whole "Other (income)/deductions-net"
// line (interest already inside it), while J&J reports interest income, interest expense and other as separate lines.
// Operating income (derived) = pre-tax income - (sum of non-operating items shown on the face of the statement).
const ENT = { '&amp;': '&', '&#38;': '&', '&nbsp;': ' ', '&#160;': ' ', '&lt;': '<', '&gt;': '>' };
const text = s => String(s).replace(/<[^>]+>/g, ' ').replace(/&#?\w+;/g, m => ENT[m] || ' ').replace(/\s+/g, ' ').trim();
const attr = (tag, n) => { const m = new RegExp('\\b' + n + '="([^"]*)"', 'i').exec(tag); return m ? m[1] : null; };

const INCOME_POSITIVE = /^(InvestmentIncomeInterest|InterestIncomeOther|InterestAndOtherIncome|InvestmentIncomeInterestAndDividend|InvestmentIncomeNet|OtherNonoperatingIncomeExpense|OtherNonoperatingIncome|NonoperatingIncomeExpense|InterestIncomeExpenseNet|InterestIncomeExpenseNonoperatingNet|InterestRevenueExpenseNet|IncomeLossFromEquityMethodInvestments|GainLoss.*|Gains?Losses.*|MarketableSecuritiesRealizedGainLoss|ForeignCurrencyTransactionGainLossBeforeTax|NonoperatingGainsLosses|InvestmentIncomeDividend)$/;
const EXPENSE_POSITIVE = /^(InterestExpense|InterestExpenseNonoperating|InterestExpenseDebt|InterestAndDebtExpense|InterestExpenseOther|InterestExpenseLongTermDebt|OtherNonoperatingExpense)$/;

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
        return { concept: String(attr(a, 'name') || '').replace(/^[\w-]+:/, ''), value: v, ctx: attr(a, 'contextRef') };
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
  const first = r => r.facts[0];
  const iPre = rows.findIndex(r => r.facts.length && /BeforeIncomeTaxes/.test(first(r).concept));
  const iRev = rows.findIndex(r => r.facts.length && /^(Revenues|RevenueFromContract|SalesRevenue|RevenuesNetOfInterest)/.test(first(r).concept));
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

module.exports = { faceNonOperating, incomeStatementRows, INCOME_POSITIVE, EXPENSE_POSITIVE };
