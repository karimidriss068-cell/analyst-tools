'use strict';
// Patents, loss of exclusivity and the products they touch, quoted from the 10-K only.
//   * every passage is a verbatim sentence of the filing, with the Item it sits under;
//   * a product is listed only if the filing names it in such a passage AND it is in the filing's own product table (fiscal-year revenue from there);
//   * an expiry year is shown only when the same sentence states one; otherwise "not stated in the filing".
// Judgement (replacement revenue, competitive position) is left to the analyst. Nothing here is estimated.
const { sentences } = require('../text');
const { itemSection } = require('../filings');

const SUBJECT = /\b(patents?|exclusivity|biosimilars?|generics?|loss of exclusivity|LOE|intellectual property|patent term)\b/i;
const EVENT = /\b(expir\w*|loss of|lose|losing|erosion|eroded|erode|challeng\w*|infring\w*|invalid\w*|entry of|entered the market|launch(?:ed|es)? of (?:a |an )?(?:biosimilar|generic)|competition|competing|decline|declin\w*|protect\w*|settle\w*)\b/i;
const BOILER = /forward-looking|safe harbor|cautionary|incorporated (?:herein )?by reference|table of contents/i;
const YEAR = /\b(20[2-4]\d)\b/;
const EXPIRY_NEAR = /(expir\w*|exclusivity|LOE|patent term|biosimilar|generic)[^.]{0,90}\b(20[2-4]\d)\b|\b(20[2-4]\d)\b[^.]{0,70}(expir\w*|exclusivity|LOE)/i;

const SECTIONS = [
  ['Item 1. Business', /item\s*1\.?\s*business/gi, /item\s*1a\.?\s*risk\s*factors/i],
  ['Item 1A. Risk Factors', /item\s*1a\.?\s*risk\s*factors/gi, /item\s*1b|item\s*1c\.?\s*cybersecurity|item\s*2\.?\s*properties/i],
  ['Item 7. Management\'s Discussion and Analysis', /item\s*7\.?\s*management/gi, /item\s*7a\.?\s*quantitative/i],
];

// text: plain 10-K text. products: [{ label, current, prior, growth, share }] from the filing's product table.
function extractPatents(text, products = [], { perSection = 8, minLen = 70, maxLen = 520 } = {}) {
  const flat = String(text || '').replace(/\s+/g, ' ');
  const passages = [];
  const seen = new Set();
  for (const [name, startRe, endRe] of SECTIONS) {
    const sec = itemSection(String(text || ''), startRe, endRe, 1500);
    if (!sec) continue;
    let n = 0;
    for (const raw of sentences(sec)) {
      const s = raw.replace(/\s+/g, ' ').trim();
      if (s.length < minLen || s.length > maxLen || !/[.!?]$/.test(s) || BOILER.test(s)) continue;
      if (!SUBJECT.test(s) || !EVENT.test(s)) continue;
      if (!flat.includes(s)) continue; // verbatim only (the splitter can add a closing full stop to a list item)
      const k = s.toLowerCase().slice(0, 90);
      if (seen.has(k)) continue;
      seen.add(k);
      passages.push({ section: name, sentence: s, years: [...new Set((s.match(new RegExp(YEAR.source, 'g')) || []))], states_expiry: EXPIRY_NEAR.test(s) });
      if (++n >= perSection) break;
    }
  }
  // rank inside the memo: sentences that state a year or name a product first, then document order within the section
  // table rows that are categories, not products ("OTHER", "GENERAL", merged groups) cannot be matched by name
  const STOP = /^(other|others|general|advanced|total|all other|surgery|vision|oncology|immunology|neuroscience|cardiovascular)$/i;
  const usable = products.filter(p => p.label && !STOP.test(String(p.label).trim()) && !/[\/]/.test(p.label) && String(p.label).length <= 30);
  const names = usable.filter(p => p.label && String(p.label).length >= 4).map(p => ({ p, re: new RegExp('(^|[^A-Za-z0-9])' + String(p.label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '([^A-Za-z0-9]|$)', 'i') }));
  const rows = [];
  for (const { p, re } of names) {
    const q = passages.filter(x => re.test(x.sentence));
    if (!q.length) continue;
    const stated = q.filter(x => x.states_expiry && x.years.length);
    rows.push({ label: p.label, current: p.current, prior: p.prior, growth: p.growth, share: p.share, quotes: q.slice(0, 3), expiry_stated: stated.length > 0, expiry_quote: stated[0] || null, expiry_years: stated.length ? stated[0].years : [] });
  }
  // brands the filing names in these passages (BRAND (generic name)) that are not in the product table: listed without a revenue figure
  const inTable = new Set(rows.map(r => r.label.toUpperCase()));
  const stopBrand = /^(COVID|FDA|U\.S|EU|IRS|SEC|NDA|BLA|PTAB)$/;
  for (const x of passages) for (const m of x.sentence.matchAll(/\b([A-Z][A-Z0-9-]{3,})\s*\(([a-z][a-z\- ]{3,40})\)/g)) {
    const b = m[1];
    if (inTable.has(b) || stopBrand.test(b) || usable.some(p => String(p.label).toUpperCase() === b)) continue;
    inTable.add(b);
    const q = passages.filter(y => new RegExp('(^|[^A-Za-z0-9])' + b + '([^A-Za-z0-9]|$)').test(y.sentence));
    const stated = q.filter(y => y.states_expiry && y.years.length);
    rows.push({ label: b, generic_name: m[2], current: null, prior: null, growth: null, share: null, not_in_table: true, quotes: q.slice(0, 3), expiry_stated: stated.length > 0, expiry_quote: stated[0] || null, expiry_years: stated.length ? stated[0].years : [] });
  }
  rows.sort((a, b) => (b.current || 0) - (a.current || 0));
  return { passages, products: rows, searched: SECTIONS.map(s => s[0]), found_sections: [...new Set(passages.map(x => x.section))] };
}
module.exports = { extractPatents, SUBJECT, EVENT };
