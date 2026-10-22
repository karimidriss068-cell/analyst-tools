'use strict';
// Guidance versus actual, from the company's own earnings releases (8-K Item 2.02). Nothing is inferred:
//   * the guidance is the company's sentence, quoted verbatim, from the last release filed before the fiscal year closed;
//   * an actual is shown beside it only where the guided measure is plain GAAP revenue or GAAP diluted EPS with a stated dollar figure, and the actual is the
//     10-K's XBRL figure for that fiscal year; every other measure (adjusted, core, organic, operational, percentages) is shown as "not given" with the reason,
//     and the results release is linked so the reader can see the company's own figure;
//   * a release without numeric guidance for that year is "not given".
const NON_GAAP = /\b(adjusted|core|organic|operational|constant[- ]currency|comparable|non-gaap|excluding|before special)\b/i;
const num = s => Number(String(s).replace(/,/g, ''));

// segments of the release text: sentences, and bullets that follow a lead-in ending with ":"
const DATELINE = /\s+[A-Z][A-Za-z.]+(?:\s[A-Z][A-Za-z.]+)*,\s(?:[A-Z]\.?){2,}\s\([A-Z][a-z]+\.? \d{1,2},\s20\d\d\)[\s\S]*$/;
const cleanText = t => String(t).replace(/^[\s\S]*?\bFor immediate release\b/i, ' ').replace(/\bEX-99\.\d+\s+\d+\s+\S+\.htm\s+EX-99\.\d+\s+Document\s+Exhibit\s+99\.\d+/gi, ' ');
function segments(text) {
  const flat = cleanText(text).replace(/\s+/g, ' ').replace(/\s[*\u2022]\s/g, ' \u0001');
  const parts = flat.split(/(?<=[.!?])\s+(?=[A-Z"\u201C\u0001])|(?=\u0001)/).map(s => s.trim()).filter(Boolean);
  const out = []; let lead = null;
  for (const s0 of parts) {
    const bullet = s0.startsWith('\u0001'), s = s0.replace(/^\u0001/, '').trim();
    if (!bullet) lead = null;
    if (!bullet && /:$/.test(s) && /expect|guidance|outlook|anticipate/i.test(s)) { lead = s; continue; }
    for (const c of (bullet && lead ? lead + ' ' + s : s).split(/;\s+(?=[A-Za-z])/)) out.push(c.replace(DATELINE, '').trim());
  }
  return out;
}

// footnote numerals ("estimated reported sales 5 guidance") and superscript digits are not the company's words; a quote that starts mid-headline is cut to its own sentence
const FOOT_AFTER = /(?<=\b(?:currency|sales|revenues?|EPS|guidance|outlook|growth|earnings|income|margin|midpoint|results|range|estimate[ds]?))\s[1-9]\d?(?=\s+(?!(?:percent|billion|million|trillion|basis|points?|to|and|or|x|per|of|in|for|at|on|by|year|years|quarter|quarters)\b)[A-Za-z])/g;
const tidy = q => {
  let x = q.replace(/[¹²³⁰-⁹]/g, '').replace(FOOT_AFTER, '');
  if (/^[a-z]/.test(x)) { const m = /\s(?=[A-Z][a-z]+\s+(?:increases|raises|reaffirms|lowers|updates|expects|reiterates|narrows|maintains)\b)/.exec(x); if (m) x = x.slice(m.index + 1); }
  return x.replace(/\s+/g, ' ').trim();
};
function money(v, unit) { const u = String(unit || '').toLowerCase(); return u.startsWith('b') ? v * 1e9 : u.startsWith('m') ? v * 1e6 : v; }
const RANGE = /\$\s?(\d[\d,]*(?:\.\d+)?)\s*(billion|million|bn|B|M)?\s*(?:to|-|–|—|and)\s*\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(billion|million|bn|B|M)?/;

function extractGuidance(text, fyYear) {
  const out = [];
  const y = String(fyYear);
  for (const q of segments(text)) {
    if (q.length < 30 || q.length > 600) continue;
    if (!/(guidance|outlook|expects?\b|expected|anticipates?)/i.test(q)) continue;
    if (/does not provide|unable to (predict|forecast)|forward-looking statements|cautionary|safe harbor/i.test(q)) continue;
    if (!(new RegExp(`\\b${y}\\b|full[- ]year|fiscal year`, 'i').test(q))) continue;
    if (/\b(first|second|third|fourth) quarter\b|\bQ[1-4]\b/i.test(q) && !/full[- ]year|\b20\d\d\b/i.test(q)) continue;
    if (!(/\$\s?\d|\d\s?%|\d\s+percent|(single|double)[- ]digit/i.test(q))) continue;
    const gaap = !NON_GAAP.test(q);
    const rev = /\b(net )?(sales|revenues?)\b/i.test(q) && gaap;
    const eps = /\b(diluted )?(EPS|earnings per share)\b/i.test(q) && gaap;
    const m = RANGE.exec(q);
    let measure = null, low = null, high = null, why = null;
    const pt = !m && (rev || eps) ? /(?:guidance|outlook|expect\w*|to|of|at)\s+(?:approximately\s+|about\s+)?\$\s?(\d[\d,]*(?:\.\d+)?)\s*(billion|million|bn|B|M)?\b/i.exec(q) : null;
    if ((rev || eps) && pt) {
      measure = rev && !eps ? 'revenue' : eps && !rev ? 'eps' : null;
      if (measure) { low = high = measure === 'revenue' ? money(num(pt[1]), pt[2]) : num(pt[1]); }
    }
    if ((rev || eps) && m) {
      measure = rev && !eps ? 'revenue' : eps && !rev ? 'eps' : null;
      if (measure) {
        const a = num(m[1]), b = num(m[3]);
        low = measure === 'revenue' ? money(a, m[2] || m[4]) : a; high = measure === 'revenue' ? money(b, m[4] || m[2]) : b;
        if (!(low <= high)) { measure = null; low = high = null; }
      }
    }
    if (!measure) why = !gaap ? 'the guided measure is adjusted, core, organic or operational (non-GAAP) or a percentage; its actual is not an XBRL figure' : !m && !pt ? 'the guidance is not a stated dollar figure for GAAP revenue or GAAP diluted EPS' : 'the measure could not be matched to GAAP revenue or GAAP diluted EPS reliably';
    out.push({ quote: tidy(q), measure, low, high, point: measure != null && low === high, not_compared_reason: why });
    if (out.length >= 5) break;
  }
  return out;
}

// items: from extractGuidance; actuals: { revenue: cell, eps: cell } (10-K fiscal-year cells { v, accn, ... })
function compare(items, actuals) {
  return items.map(it => {
    if (!it.measure) return { ...it, actual: null, relation: null };
    const a = actuals[it.measure];
    if (!a || a.v == null) return { ...it, actual: null, relation: null, not_compared_reason: `the 10-K does not tag ${it.measure === 'revenue' ? 'revenue' : 'diluted EPS'} for this fiscal year` };
    const rel = it.point ? (a.v > it.low ? 'above' : a.v < it.low ? 'below' : 'equal') : a.v < it.low ? 'below' : a.v > it.high ? 'above' : 'within';
    return { ...it, actual: a, relation: rel };
  });
}
module.exports = { extractGuidance, compare, segments, tidy };
