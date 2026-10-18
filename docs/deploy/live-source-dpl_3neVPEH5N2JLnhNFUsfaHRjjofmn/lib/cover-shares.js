'use strict';
// Cover-page share count read directly from the inline XBRL of the latest 10-Q/10-K (dei:EntityCommonStockSharesOutstanding).
// Used when SEC companyfacts has no usable (non-dimensional, current) cover count - typical for multi-class issuers (Alphabet, Meta,
// CoreWeave, Circle), whose per-class counts are dimensional facts that companyfacts omits. Nothing is estimated:
//  - one non-dimensional fact          -> used as is
//  - several class-dimensional facts   -> summed ONLY if the sum is within 10% of the company's latest weighted-average diluted share
//    count in XBRL (i.e. the classes are economically equivalent, as for Alphabet A/B/C); otherwise not used and the reason is returned
//    (e.g. Berkshire Class A vs Class B, which are not 1:1).
const { secFetch, filingUrl } = require('./sec');

function parseCoverShares(html) {
  const ctx = {};
  for (const m of html.matchAll(/<(?:xbrli:)?context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/(?:xbrli:)?context>/g)) {
    const b = m[2];
    const members = [...b.matchAll(/<xbrldi:explicitMember\b[^>]*>([^<]+)<\/xbrldi:explicitMember>/g)].map(x => x[1].trim());
    const inst = /<(?:xbrli:)?instant>([^<]+)</.exec(b);
    ctx[m[1]] = { members, instant: inst ? inst[1].trim() : null };
  }
  const out = [];
  for (const m of html.matchAll(/<ix:nonFraction\b([^>]*\bname="dei:EntityCommonStockSharesOutstanding"[^>]*)>([\s\S]*?)<\/ix:nonFraction>/g)) {
    const a = m[1], g = n => { const x = new RegExp('\\b' + n + '="([^"]*)"').exec(a); return x ? x[1] : null; };
    const c = ctx[g('contextRef')];
    if (!c) continue;
    const txt = m[2].replace(/<[^>]+>/g, '').replace(/&#160;|&nbsp;/g, ' ').trim();
    const fmt = g('format') || '';
    let num = txt.replace(/[^0-9.,]/g, '');
    num = /comma-decimal|numcommadecimal/i.test(fmt) ? num.replace(/\./g, '').replace(',', '.') : num.replace(/,/g, '');
    let v = /zerodash|fixed-zero/i.test(fmt) || /^[-\u2014\u2013]$/.test(txt) ? 0 : parseFloat(num);
    if (!isFinite(v)) continue;
    v = v * Math.pow(10, Number(g('scale') || 0)) * (g('sign') === '-' ? -1 : 1);
    out.push({ v, asOf: c.instant, members: c.members });
  }
  // de-duplicate (the same fact can appear twice in the document)
  const seen = new Set();
  return out.filter(f => { const k = f.asOf + '|' + f.members.join(',') + '|' + f.v; if (seen.has(k)) return false; seen.add(k); return true; });
}

// sub: EDGAR submissions JSON; weighted: latest weighted-average diluted shares observation (or null)
async function coverSharesFromFiling(cik, sub, weighted, fetchText) {
  const r = sub && sub.filings && sub.filings.recent;
  if (!r) return { value: null, why: 'no filing index' };
  const i = r.form.findIndex(f => /^10-[KQ](\/A)?$/.test(f));
  if (i < 0) return { value: null, why: 'no 10-K/10-Q in the recent filing index' };
  const accn = r.accessionNumber[i], url = filingUrl(cik, accn) + r.primaryDocument[i];
  let html;
  try { html = await (fetchText || (u => secFetch(u, { text: true, ttlMs: 3600e3 })))(url); } catch (e) { return { value: null, why: `could not fetch ${r.form[i]} ${accn}: ${e.message}` }; }
  const facts = parseCoverShares(String(html));
  if (!facts.length) return { value: null, why: `the ${r.form[i]} filed ${r.filingDate[i]} (${accn}) has no inline-XBRL dei:EntityCommonStockSharesOutstanding fact` };
  const asOf = facts.map(f => f.asOf).filter(Boolean).sort().pop();
  const cur = facts.filter(f => f.asOf === asOf);
  const base = { asOf, form: r.form[i], filed: r.filingDate[i], accn, url };
  const nondim = cur.filter(f => !f.members.length);
  if (nondim.length === 1 && cur.length === 1) return { ...base, value: nondim[0].v, classes: 1, source: `dei:EntityCommonStockSharesOutstanding read from the inline XBRL cover page of ${r.form[i]} ${accn}` };
  const cls = cur.filter(f => f.members.length);
  if (!cls.length) return { value: null, why: 'cover-page share facts could not be interpreted' };
  const sum = cls.reduce((s, f) => s + f.v, 0);
  const short = m => m.replace(/^[a-z-]+:/i, '').replace(/Member$/, '');
  const label = cls.map(f => `${f.members.map(short).join('/')} ${Math.round(f.v).toLocaleString('en-US')}`).join('; ');
  if (cls.length === 1) return { ...base, value: sum, classes: 1, source: `dei:EntityCommonStockSharesOutstanding (${label}) read from the inline XBRL cover page of ${r.form[i]} ${accn}` };

  // Dual-class A + B: either economically 1:1 (e.g. Meta — sum ≈ weighted diluted) or convertible at 1,500:1 (e.g. Berkshire —
  // Class-B-equivalent = B + A×1,500). The conversion path is ALWAYS labelled as an assumption, never as a plain EDGAR fact.
  // Audit 2026-10-06: without it BRK.B market cap was NOT FOUND (or earlier a bogus $476M from a stale 2011 count).
  const AB_RATIO = 1500;
  const isA = f => f.members.some(m => /CommonClassAMember$/i.test(m));
  const isB = f => f.members.some(m => /CommonClassBMember$/i.test(m));
  const aFacts = cls.filter(isA), bFacts = cls.filter(isB);
  const other = cls.filter(f => !isA(f) && !isB(f));
  const within = (x, y) => y > 0 && Math.abs(x / y - 1) <= 0.10;
  if (aFacts.length === 1 && bFacts.length === 1 && !other.length) {
    const a = aFacts[0].v, b = bFacts[0].v;
    const beq = b + a * AB_RATIO;
    // Prefer a verified 1:1 sum when the weighted diluted count agrees (Meta).
    if (weighted && weighted.val > 0 && within(sum, weighted.val)) {
      return { ...base, value: sum, classes: 2, check: { weighted_diluted: weighted.val, weighted_end: weighted.end, diff_pct: (sum / weighted.val - 1) * 100 }, source: `sum of Class A + Class B on the inline XBRL cover page of ${r.form[i]} ${accn} (${label}); sum is within ${Math.abs((sum / weighted.val - 1) * 100).toFixed(1)}% of the weighted-average diluted share count, so the classes were treated as economically equivalent` };
    }
    // Conversion path: weighted agrees with B-equivalent, OR no weighted and Class A is a tiny float vs Class B (Berkshire pattern).
    const looksConvertible = (weighted && weighted.val > 0 && within(beq, weighted.val)) || ((!weighted || !(weighted.val > 0)) && a * 100 < b);
    if (looksConvertible) {
      const assumption = `assumes 1 Class A = ${AB_RATIO.toLocaleString('en-US')} Class B (company-disclosed conversion; not an EDGAR-reported total)`;
      return {
        ...base, value: beq, classes: 2, classA: a, classB: b, conversion: AB_RATIO, assumption: true,
        check: weighted && weighted.val > 0 ? { weighted_diluted: weighted.val, weighted_end: weighted.end, diff_pct: (beq / weighted.val - 1) * 100 } : null,
        source: `Class-B-equivalent share count from the inline XBRL cover page of ${r.form[i]} ${accn}: Class A ${Math.round(a).toLocaleString('en-US')} + Class B ${Math.round(b).toLocaleString('en-US')}; ${assumption}`,
      };
    }
  }

  if (!weighted || !(weighted.val > 0)) return { value: null, classes: cls.length, why: `the cover page of ${r.form[i]} ${accn} reports ${cls.length} share classes (${label}); no weighted-average diluted share count is available to confirm the classes are economically equivalent, so they are not summed and market cap is not computed` };
  const ratio = sum / weighted.val;
  if (Math.abs(ratio - 1) > 0.10) return { value: null, classes: cls.length, why: `the cover page of ${r.form[i]} ${accn} reports ${cls.length} share classes (${label}); their sum differs from the weighted-average diluted count (${Math.round(weighted.val).toLocaleString('en-US')}, period ended ${weighted.end}) by ${((ratio - 1) * 100).toFixed(0)}%, so the classes are not treated as 1:1 equivalent and market cap is not computed` };
  return { ...base, value: sum, classes: cls.length, check: { weighted_diluted: weighted.val, weighted_end: weighted.end, diff_pct: (ratio - 1) * 100 }, source: `sum of ${cls.length} share classes on the inline XBRL cover page of ${r.form[i]} ${accn} (${label}); sum is within ${Math.abs((ratio - 1) * 100).toFixed(1)}% of the weighted-average diluted share count, so the classes were treated as economically equivalent` };
}
module.exports = { coverSharesFromFiling, parseCoverShares };
