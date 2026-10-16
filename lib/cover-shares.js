'use strict';
// Shares outstanding from the cover page of the latest 10-K / 10-Q (inline XBRL, dei:EntityCommonStockSharesOutstanding).
//
// Why this exists: SEC "companyfacts" often has no usable cover-page share count for multi-class issuers (GOOGL, META: the per-class counts
// are dimensional and are not exposed) or carries a stale one (BRK-B: a 2011 count). Market cap = price x shares, so a wrong or missing
// count breaks market cap, EV and every multiple. The cover page of the filing itself always has the numbers; this reads them.
//
// Rules, in order. Nothing is guessed: when the classes cannot be reconciled with the weighted-average diluted share count the result is
// null with the reason, and the memo shows NOT FOUND.
//   1. use the facts dated at the latest cover date;
//   2. one undimensioned fact, or one class -> that value;
//   3. several classes -> their sum, but only if the sum is within 10% of the weighted-average diluted shares (classes economically equal);
//   4. two classes A and B with a company-disclosed conversion ratio -> Class-B equivalent count, only if it is within 10% of the
//      weighted-average diluted shares; flagged as an assumption.
const { secFetch, filingUrl } = require('./sec');

const TOLERANCE = 0.10;
// Company-disclosed conversion ratios (Class A -> Class B), by the issuer's CIK. Used only for that issuer and only when the weighted-average
// check supports them: a ratio is a fact about one company, not a pattern to try on every two-class issuer (Medline's Class A / Class B
// counts happen to satisfy the Berkshire ratio's arithmetic, and the result was a share count 1,500 times too large).
const CONVERSION_BY_CIK = { '0001067983': 1500 }; // Berkshire Hathaway: 1 Class A = 1,500 Class B

const nbsp = s => s.replace(/&#160;|&nbsp;/g, ' ');
const attr = (attrs, name) => { const m = new RegExp(`\\b${name}="([^"]*)"`).exec(attrs); return m ? m[1] : null; };
const shortMember = m => m.replace(/^[a-z-]+:/i, '').replace(/Member$/, '');
const fmtInt = v => Math.round(v).toLocaleString('en-US');

// -> [{ value, asOf, members: ['us-gaap:CommonClassAMember', ...] }] for every cover-page share fact in an inline-XBRL document
function parseCoverShares(html) {
  const contexts = {};
  for (const m of html.matchAll(/<(?:xbrli:)?context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:xbrli:)?context>/g)) {
    const body = m[2];
    const members = [...body.matchAll(/<xbrldi:explicitMember\b[^>]*>([^<]+)<\/xbrldi:explicitMember>/g)].map(x => x[1].trim());
    const instant = /<(?:xbrli:)?instant>([^<]+)</.exec(body);
    contexts[m[1]] = { members, asOf: instant ? instant[1].trim() : null };
  }
  const facts = [], seen = new Set();
  for (const m of html.matchAll(/<ix:nonFraction\b([^>]*\bname="dei:EntityCommonStockSharesOutstanding"[^>]*)>([\s\S]*?)<\/ix:nonFraction>/g)) {
    const ctx = contexts[attr(m[1], 'contextRef')];
    if (!ctx) continue;
    const text = nbsp(m[2].replace(/<[^>]+>/g, '')).trim();
    const format = attr(m[1], 'format') || '';
    const digits = text.replace(/[^0-9.,]/g, '');
    const normalised = /comma-decimal|numcommadecimal/i.test(format) ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, '');
    const isZero = /zerodash|fixed-zero/i.test(format) || /^[-–—]$/.test(text);
    let value = isZero ? 0 : parseFloat(normalised);
    if (!Number.isFinite(value)) continue;
    value *= Math.pow(10, Number(attr(m[1], 'scale') || 0)) * (attr(m[1], 'sign') === '-' ? -1 : 1);
    const key = [ctx.asOf, ctx.members.join(','), value].join('|');
    if (seen.has(key)) continue;
    seen.add(key);
    facts.push({ value, asOf: ctx.asOf, members: ctx.members });
  }
  return facts;
}

// American Depositary Shares: the traded price is per ADS, the cover-page count is of ordinary shares. Market cap = price x shares is then
// too large by the ADS ratio (BeOne Medicines: 1 ADS = 13 ordinary shares). The ratio is printed in the cover-page security table:
// "American Depositary Shares, each representing 13 Ordinary Shares". -> { ratio, text } or null (also null when no ADS is listed).
const WORD_NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, twenty: 20, twenty_five: 25, fifty: 50, hundred: 100 };
function parseAdsRatio(html) {
  const text = nbsp(String(html).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
  const m = /American Depositary (?:Shares|Receipts)[^.]{0,120}?\b(?:each\s+)?representing\s+(?:one\s+\(1\)\s+|\w+\s+\((\d+)\)\s+)?(\d+(?:,\d{3})*|[a-z]+(?:[- ]five)?)\s+(?:\(\d+\)\s+)?(?:ordinary|common|class\s+\w+)\s+shares?/i.exec(text);
  if (!m) return null;
  const raw = m[1] || m[2];
  const n = /^\d/.test(raw) ? Number(raw.replace(/,/g, '')) : WORD_NUM[raw.toLowerCase().replace(/[- ]/g, '_')];
  if (!Number.isFinite(n) || n <= 0) return null;
  return { ratio: n, text: m[0].slice(0, 160) };
}

// Decide the share count from the parsed cover facts. weighted: { val, end } weighted-average diluted shares, or null.
// Returns { value, classes, source, check?, assumption? } or { value: null, classes, why }.
function chooseShares(facts, weighted, where, opts = {}) {
  if (!facts.length) return { value: null, classes: 0, why: `${where} has no inline-XBRL dei:EntityCommonStockSharesOutstanding fact` };
  const asOf = facts.map(f => f.asOf).filter(Boolean).sort().pop();
  const current = facts.filter(f => f.asOf === asOf);
  const hasWeighted = weighted && weighted.val > 0;
  const base = { asOf };
  const undimensioned = current.filter(f => !f.members.length);
  if (undimensioned.length === 1 && current.length === 1) {
    return { ...base, value: undimensioned[0].value, classes: 1, source: `dei:EntityCommonStockSharesOutstanding read from the inline XBRL cover page of ${where}` };
  }
  const classes = current.filter(f => f.members.length);
  if (!classes.length) return { value: null, classes: 0, why: `the cover-page share facts of ${where} could not be interpreted` };
  const label = classes.map(f => `${f.members.map(shortMember).join('/')} ${fmtInt(f.value)}`).join('; ');
  const sum = classes.reduce((s, f) => s + f.value, 0);
  if (classes.length === 1) return { ...base, value: sum, classes: 1, source: `dei:EntityCommonStockSharesOutstanding (${label}) read from the inline XBRL cover page of ${where}` };

  const diff = (x, y) => (x / y - 1) * 100;
  const near = (x, y) => y > 0 && Math.abs(x / y - 1) <= TOLERANCE;
  if (!hasWeighted) {
    return { value: null, classes: classes.length, why: `the cover page of ${where} reports ${classes.length} share classes (${label}); no weighted-average diluted share count is available to confirm they are economically equivalent, so they are not summed and market cap is not computed` };
  }
  const check = x => ({ weighted_diluted: weighted.val, weighted_end: weighted.end, diff_pct: diff(x, weighted.val) });
  if (near(sum, weighted.val)) {
    return { ...base, value: sum, classes: classes.length, check: check(sum), source: `sum of ${classes.length} share classes on the inline XBRL cover page of ${where} (${label}); the sum is within ${Math.abs(diff(sum, weighted.val)).toFixed(1)}% of the weighted-average diluted share count, so the classes were treated as economically equivalent` };
  }
  const isA = f => f.members.some(m => /CommonClassAMember$/i.test(m)), isB = f => f.members.some(m => /CommonClassBMember$/i.test(m));
  const A = classes.filter(isA), B = classes.filter(isB);
  if (classes.length === 2 && A.length === 1 && B.length === 1) {
    // The weighted-average count may be stated in Class B shares or in Class A equivalents (Berkshire states it per Class A equivalent), so
    // either basis may confirm the classes. The value returned is in the unit of the ticker's own price: Class B equivalent for BRK-B,
    // Class A equivalent for BRK-A.
    const priceClass = opts.priceClass === 'A' ? 'A' : 'B';
    const ratios = CONVERSION_BY_CIK[String(opts.cik || '').padStart(10, '0')] ? [CONVERSION_BY_CIK[String(opts.cik).padStart(10, '0')]] : [];
    for (const ratio of ratios) {
      const bEquivalent = B[0].value + A[0].value * ratio, aEquivalent = A[0].value + B[0].value / ratio;
      const confirmedBy = near(bEquivalent, weighted.val) ? 'B' : near(aEquivalent, weighted.val) ? 'A' : null;
      if (!confirmedBy) continue;
      const value = priceClass === 'A' ? aEquivalent : bEquivalent;
      const against = confirmedBy === 'A' ? aEquivalent : bEquivalent;
      return {
        ...base, value, classes: 2, classA: A[0].value, classB: B[0].value, conversion: ratio, assumption: true, priceClass, check: check(against),
        source: `Class-${priceClass}-equivalent share count from the inline XBRL cover page of ${where}: Class A ${fmtInt(A[0].value)} and Class B ${fmtInt(B[0].value)} at 1 Class A = ${fmtInt(ratio)} Class B (company-disclosed conversion, not an EDGAR-reported total); the Class-${confirmedBy}-equivalent count agrees with the weighted-average diluted share count within ${Math.abs(diff(against, weighted.val)).toFixed(1)}%`,
      };
    }
  }
  return { value: null, classes: classes.length, why: `the cover page of ${where} reports ${classes.length} share classes (${label}); their sum differs from the weighted-average diluted count (${fmtInt(weighted.val)}, period ended ${weighted.end}) by ${diff(sum, weighted.val).toFixed(0)}%, so the classes are not treated as equivalent and market cap is not computed` };
}

// Latest 10-K / 10-Q of `cik` (from its submissions record `sub`). fetchText(url) is injectable for tests.
async function coverSharesFromFiling(cik, sub, weighted, fetchText, opts = {}) {
  const r = sub && sub.filings && sub.filings.recent;
  if (!r) return { value: null, why: 'no filing index' };
  const i = r.form.findIndex(f => /^10-[KQ](\/A)?$/.test(f));
  if (i < 0) return { value: null, why: 'no 10-K or 10-Q in the recent filing index' };
  const accn = r.accessionNumber[i], form = r.form[i], url = filingUrl(cik, accn) + r.primaryDocument[i];
  let html;
  try { html = await (fetchText || (u => secFetch(u, { text: true, ttlMs: 3600e3 })))(url); }
  catch (e) { return { value: null, why: `could not fetch ${form} ${accn}: ${e.message}` }; }
  const out = chooseShares(parseCoverShares(String(html)), weighted, `${form} ${accn} (filed ${r.filingDate[i]})`, { ...opts, cik });
  return { ...out, form, filed: r.filingDate[i], accn, url };
}

// A companyfacts cover count dated this many days before the latest financial period is treated as stale (BRK-B: a 2011 count).
const STALE_DAYS = 200;
const dayDiff = (a, b) => (Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000;

// Decide the share count to use.
//   current:  { value, asOf, ... } from companyfacts, or null
//   latestPeriodEnd: end date of the latest financial period (to detect a stale count)
// Returns { shares: {...}|null, why: string|null, from: 'companyfacts'|'filing'|null }.
async function resolveShares({ cik, sub, weighted, current, latestPeriodEnd, fetchText, ticker }) {
  const stale = !!(current && current.asOf && latestPeriodEnd && dayDiff(latestPeriodEnd, current.asOf) > STALE_DAYS);
  if (current && !stale) return { shares: current, why: null, from: 'companyfacts' };
  const f = await coverSharesFromFiling(cik, sub, weighted, fetchText, { priceClass: /-A$/i.test(ticker || '') ? 'A' : 'B' }).catch(e => ({ value: null, why: e.message }));
  if (f.value != null) return { shares: f, why: null, from: 'filing' };
  const staleNote = stale ? `The cover-page share count in SEC companyfacts is dated ${current.asOf}, more than ${STALE_DAYS} days before the latest financial period (${latestPeriodEnd}); it is treated as stale and not used. ` : '';
  return { shares: null, why: staleNote + 'Inline-XBRL cover page check: ' + f.why + '.', from: null };
}

module.exports = { parseAdsRatio, parseCoverShares, chooseShares, coverSharesFromFiling, resolveShares, TOLERANCE, STALE_DAYS };
