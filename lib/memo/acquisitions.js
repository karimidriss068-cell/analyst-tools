'use strict';
// Acquisition history as quoted / sourced facts only. Three sources, none interpreted:
//   1. the 10-K inline XBRL: per-acquisition facts (consideration, goodwill, intangibles) on the BusinessAcquisitionAxis;
//   2. the 10-K inline XBRL: yearly totals (cash paid for acquisitions, goodwill acquired) for the last fiscal years;
//   3. 8-K Item 2.01 ("Completion of Acquisition or Disposition of Assets") filings, with the filing's own completion sentence quoted verbatim.
// A figure or sentence that is not in the filing is simply absent; the memo then says NOT FOUND with the reason.
const { parseContexts, parseFacts, humanize } = require('./segments');
const { stripHtml, sentences } = require('../text');

const CONSIDERATION = [
  ['BusinessCombinationConsiderationTransferred1', 'total consideration'],
  ['BusinessCombinationConsiderationTransferredIncludingEquityInterestInAcquireeHeldPriorToCombination1', 'total consideration'],
  ['PaymentsToAcquireBusinessesGross', 'cash paid (gross)'],
  ['PaymentsToAcquireBusinessesNetOfCashAcquired', 'cash paid (net of cash acquired)'],
  ['BusinessAcquisitionCostOfAcquiredEntityPurchasePrice', 'purchase price'],
  ['BusinessAcquisitionCostOfAcquiredEntityCashPaid', 'cash paid'],
];
const GOODWILL = ['BusinessCombinationRecognizedIdentifiableAssetsAcquiredAndLiabilitiesAssumedGoodwill', 'Goodwill', 'GoodwillAcquiredDuringPeriod'];
const INTANGIBLES = ['BusinessCombinationRecognizedIdentifiableAssetsAcquiredAndLiabilitiesAssumedIntangibles', 'FinitelivedIntangibleAssetsAcquired1', 'BusinessCombinationRecognizedIdentifiableAssetsAcquiredAndLiabilitiesAssumedIntangibleAssetsOtherThanGoodwill'];
const YEARLY_PAYMENTS = ['PaymentsToAcquireBusinessesNetOfCashAcquired', 'PaymentsToAcquireBusinessesGross'];
const YEARLY_GOODWILL = ['GoodwillAcquiredDuringPeriod'];
const DAY = 86400000;
const local = n => String(n).replace(/^[^:]+:/, '');
const dayDiff = (a, b) => (Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY;

// -> facts [{ name, value, start, end, dims: {axis: member} }] for the named elements (USD only)
function usdFacts(html, names) {
  const contexts = parseContexts(html);
  return parseFacts(html, names).filter(f => /usd/i.test(f.unitRef || '')).map(f => {
    const c = contexts.get(f.contextRef);
    return c && !c.typed ? { name: f.name, value: f.value, decimals: f.decimals, start: c.start, end: c.end || c.instant, dims: c.dims } : null;
  }).filter(Boolean);
}

// One row per acquired business named in the filing's own acquisition note.
function dealsFromFacts(html) {
  const names = [...CONSIDERATION.map(c => c[0]), ...GOODWILL, ...INTANGIBLES];
  const byMember = new Map();
  for (const f of usdFacts(html, names.flatMap(n => [n, 'us-gaap:' + n]))) {
    const axes = Object.entries(f.dims);
    const acq = axes.find(([axis]) => /BusinessAcquisitionAxis$/.test(axis));
    if (!acq || axes.length !== 1) continue;
    const member = acq[1], n = local(f.name);
    const deal = byMember.get(member) || { member, name: humanize(member), consideration: null, goodwill: null, intangibles: null };
    const pick = (field, list, basisOf) => {
      const rank = list.indexOf(n);
      if (rank < 0) return;
      const cur = deal[field];
      if (!cur || rank < cur.rank || (rank === cur.rank && (f.end > cur.end || (f.end === cur.end && (f.decimals || -Infinity) > (cur.decimals || -Infinity))))) deal[field] = { decimals: f.decimals, value: f.value, tag: f.name, start: f.start, end: f.end, rank, basis: basisOf ? basisOf(n) : null };
    };
    pick('consideration', CONSIDERATION.map(c => c[0]), x => (CONSIDERATION.find(c => c[0] === x) || [])[1]);
    pick('goodwill', GOODWILL);
    pick('intangibles', INTANGIBLES);
    byMember.set(member, deal);
  }
  return [...byMember.values()]
    .filter(d => d.consideration || d.goodwill || d.intangibles)
    .map(d => { const f = d.consideration || d.intangibles || d.goodwill; return { ...d, date: f.start || f.end }; })
    .sort((a, b) => ((b.consideration && b.consideration.value) || 0) - ((a.consideration && a.consideration.value) || 0));
}

// Yearly totals of the consolidated (non-dimensional) cash-flow / goodwill elements for the latest fiscal years.
function yearlyTotals(html, years = 3) {
  const all = usdFacts(html, [...YEARLY_PAYMENTS, ...YEARLY_GOODWILL].flatMap(n => [n, 'us-gaap:' + n]))
    .filter(f => !Object.keys(f.dims).length && f.start && dayDiff(f.start, f.end) >= 340 && dayDiff(f.start, f.end) <= 380);
  const series = names => {
    for (const name of names) {
      const hits = all.filter(f => local(f.name) === name);
      if (hits.length) {
        // the same year can be tagged twice (cash-flow statement in millions, and a rounded figure in the acquisitions note, e.g. $17.5 billion):
        // the finest-precision fact is the statement figure, so the memo agrees with the cash-flow table everywhere
        const byEnd = new Map(), prec = new Map();
        for (const h of hits) {
          const d = h.decimals == null || isNaN(h.decimals) ? -Infinity : h.decimals;
          if (!byEnd.has(h.end) || d > prec.get(h.end)) { byEnd.set(h.end, Math.abs(h.value)); prec.set(h.end, d); }
        }
        return { tag: hits[0].name, byEnd };
      }
    }
    return null;
  };
  const payments = series(YEARLY_PAYMENTS), goodwill = series(YEARLY_GOODWILL);
  const ends = [...new Set([...(payments ? payments.byEnd.keys() : []), ...(goodwill ? goodwill.byEnd.keys() : [])])].sort().reverse().slice(0, years);
  return {
    ends,
    payments: payments ? { tag: payments.tag, values: ends.map(e => (payments.byEnd.has(e) ? payments.byEnd.get(e) : null)) } : null,
    goodwill: goodwill ? { tag: goodwill.tag, values: ends.map(e => (goodwill.byEnd.has(e) ? goodwill.byEnd.get(e) : null)) } : null,
  };
}

// 8-K filings whose Item list contains 2.01, within `years` years. rows: lib/filings filingRows(). The recent-filings index can be shorter
// than the window; index_truncated says so.
function list8K201(rows, today, years = 5) {
  const from = new Date(Date.parse(today) - years * 365.25 * DAY).toISOString().slice(0, 10);
  const oldest = rows.length ? rows[rows.length - 1].filed : null;
  const list = rows.filter(r => /^8-K/.test(r.form) && r.filed >= from && /(^|,)\s*2\.01\s*(,|$)/.test(r.items || ''));
  return { from: oldest && oldest > from ? oldest : from, to: today, index_truncated: !!(oldest && oldest > from), list };
}

// The filing's own completion sentence, verbatim (60-600 characters), from the text under "Item 2.01".
function completionSentence(html) {
  const text = stripHtml(html).replace(/\s+/g, ' ');
  const at = text.search(/item\s*2\.01/i);
  const body = at >= 0 ? text.slice(at, at + 12000) : text.slice(0, 12000);
  for (const s of sentences(body)) {
    const c = s.replace(/^(?:item\s*2\.01\.?\s*)?completion of acquisition or disposition of assets\.?\s*/i, '').trim();
    if (c.length >= 60 && c.length <= 600 && /(complet|consummat|closed|effective|accepted for payment)/i.test(c) && /(acqui|merger|merge|purchase|sale|dispos|split-off|exchange offer|shares validly tendered)/i.test(c)) return c;
  }
  return null;
}

const withTimeout = (p, ms, why) => { let t; return Promise.race([p, new Promise((_, rej) => { t = setTimeout(() => rej(new Error(why)), ms); })]).finally(() => clearTimeout(t)); };

async function buildAcquisitions({ html, rows, today, fetchText, docUrl, maxEightK = 4, budgetMs = 8000 }) {
  const gaps = [];
  const deals = html ? dealsFromFacts(html) : [];
  const yearly = html ? yearlyTotals(html) : { ends: [], payments: null, goodwill: null };
  const eightk = list8K201(rows || [], today);
  const list = eightk.list.slice(0, 10).map(r => ({ form: r.form, filed: r.filed, period: r.reportDate || null, items: r.items, accession: r.accession, url: docUrl(r.accession, r.primaryDoc), sentence: null }));
  if (fetchText && list.length) {
    const t0 = Date.now();
    await Promise.all(list.slice(0, maxEightK).map(async it => {
      try { it.sentence = completionSentence(await withTimeout(fetchText(it.url), Math.max(500, budgetMs - (Date.now() - t0)), '8-K fetch timed out')); }
      catch (e) { it.sentence_error = e.message; }
    }));
  }
  if (!deals.length) gaps.push('no per-acquisition facts (BusinessAcquisitionAxis) in the 10-K inline XBRL');
  if (!yearly.payments) gaps.push('no payments-for-acquisitions element in the 10-K cash-flow data');
  if (!list.length) gaps.push(`no 8-K with Item 2.01 in the filing index between ${eightk.from} and ${eightk.to}${eightk.index_truncated ? ' (the recent-filings index does not reach back that far)' : ''}`);
  return { deals, yearly, eightk: { ...eightk, list }, gaps };
}

module.exports = { buildAcquisitions, dealsFromFacts, yearlyTotals, list8K201, completionSentence };
