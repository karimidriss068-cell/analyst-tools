'use strict';
// Pipeline, regulatory and launch passages, quoted verbatim from the filings (MD&A of the 10-K and the newest earnings release).
// Nothing is written by the tool: a sentence is kept only if it appears in the document and mentions a regulatory / launch / trial event.
const { sentences, stripHtml } = require('../text');

const STRONG = /\b(approv(?:al|ed|es)|submitt?(?:ed|ing)|submission|FDA|EMA|CHMP|European Commission|Health Canada|PMDA|NMPA|launch(?:ed|es|ing)?|pipeline|Phase\s*(?:1|2|3|I{1,3})\b|clinical (?:trial|study|studies)|breakthrough|priority review|(?:sNDA|NDA|sBLA|BLA|MAA|PMA|510\(k\))|indicat(?:ion|ed for)|clearance|cleared|CE mark)\b/i;
const NOISE = /forward-looking|risks and uncertainties|safe harbor|cautionary|no assurance|incorporated (?:herein )?by reference|see (?:note|item|part)|table of contents|webcast|conference call|non-gaap/i;
// the company's own event (something happened), and not a risk statement or a third party's action
const EVENT = /\b(received|obtained|announced|submitted|submits|filed|files|launched|launches|approved|approval of|granted|completed|initiated|advanced|presented|reported|began|expanded|entered|achieved|met|demonstrated)\b/i;
const REJECT = /\b(may|could|might|would|third parties|third-party|competitors?|continues to result|exercise of broad|can result|if we|if the Company|cannot|no assurance)\b/i;
const digitShare = s => (s.match(/\d/g) || []).length / Math.max(1, s.length);

function pick(text, { max = 4, minLen = 70, maxLen = 460 } = {}) {
  const out = [], seen = new Set();
  for (const raw of sentences(text)) {
    const s = raw.replace(/\s+/g, ' ').trim();
    if (s.length < minLen || s.length > maxLen) continue;
    if (/as follows\s*:/i.test(s) || !STRONG.test(s) || !EVENT.test(s) || REJECT.test(s) || NOISE.test(s) || digitShare(s) > 0.15) continue;
    if (!/[a-z]{4}/.test(s) || !/[.!?]$/.test(s)) continue;
    const k = s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 80);
    if (seen.has(k)) continue;
    seen.add(k);
    const hits = (s.match(new RegExp(STRONG.source, 'gi')) || []).length;
    out.push({ text: s, score: hits });
  }
  // strongest first, then document order for ties
  return out.map((x, i) => ({ ...x, i })).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, max).sort((a, b) => a.i - b.i).map(x => x.text);
}

// A table of approvals / filings introduced by a sentence ending in ":" (JNJ prints "During 2025, the Company advanced its pipeline ... as follows:"),
// quoted as printed: intro sentence plus the following lines. Column positions are not preserved by text extraction; the link opens the filing.
function approvalsTable(text, maxRows = 14) {
  const re = /([^\n.]{0,200}\b(?:pipeline|regulatory submissions?|approvals?|filings?)\b[^\n]{0,240}\b(?:as follows|following)\s*:)\s*\n/i;
  const m = re.exec(text);
  if (!m) return null;
  const intro = m[1].trim();
  if (!EVENT.test(intro) || REJECT.test(intro)) return null;
  const lines = text.slice(m.index + m[0].length).split('\n').map(x => x.trim()).filter(Boolean);
  // Text extraction flattens the table: column headers ("Product Name", "Approval EU", "Filing") arrive as separate short lines, and the
  // per-market tick marks arrive as trailing asterisks. Only product + indication rows are kept ("BRAND (generic) Indication ..."), as printed
  // apart from the dropped tick marks; the link to the filing shows the full table with its columns.
  const PRODUCT_ROW = /^[A-Z][A-Z0-9][A-Z0-9-]{1,}\s*(?:®|™)?\s*\([^)]{2,60}\)\s+\S.{12,}/;
  const rows = [];
  let started = false;
  for (const l of lines) {
    if (rows.length >= maxRows) break;
    if (l.length > 260) break; // narrative paragraph: the table has ended
    if (PRODUCT_ROW.test(l)) { started = true; rows.push(l.replace(/(?:\s*\*)+\s*$/, '').trim()); }
    else if (started && !/^(?:Product|Approval|Filing|\(Chemical|US|EU)\b/i.test(l) && l.length > 60) break; // prose after the table
  }
  return rows.length >= 3 ? { intro, rows } : null;
}

// text: plain 10-K text. Returns null when the MD&A boundaries cannot be located.
function mdna(text, itemSection, spaced) {
  const sec = itemSection(text, spaced('item 7 management', 'gi'), spaced('item 7a quantitative', 'i'), 3000);
  return sec ? pick(sec, { max: 4 }) : null;
}
function release(htmls) {
  const out = [];
  for (const h of htmls) for (const s of pick(stripHtml(h), { max: 4 })) if (!out.includes(s)) out.push(s);
  return out.slice(0, 5);
}
module.exports = { pick, mdna, release, approvalsTable };
