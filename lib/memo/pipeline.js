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

// The filing's own explanation of a revenue driver: for each segment / area label, the first MD&A sentences that name it, describe a movement and give
// a cause ("due to", "driven by", "primarily", ...). Verbatim substrings of the document; nothing is paraphrased or written by the tool.
const MOVE = /\b(up|down|increas\w*|decreas\w*|declin\w*|grew|growth|higher|lower|rose|fell|reduc\w*)\b/i;
const CAUSE = /\b(due to|driven by|primarily|attributable to|reflect\w*|result of|resulting from|because|partially offset|offset by|as a result|favorabl\w*|unfavorabl\w*|reflecting)\b/i;
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function driverQuotes(text, labels, { perLabel = 2, minLen = 50, maxLen = 460 } = {}) {
  // only sentences that are a verbatim substring of the document: the sentence splitter can add a closing full stop to a list item that has none
  const flat = String(text).replace(/\s+/g, ' ');
  const all = sentences(text).map(x => x.replace(/\s+/g, ' ').trim()).filter(x => x.length >= minLen && x.length <= maxLen && /[.!?]$/.test(x) && flat.includes(x));
  const out = [];
  for (const label of labels) {
    const name = String(label || '').trim();
    if (name.length < 3) continue;
    const re = new RegExp('(^|[^A-Za-z])' + esc(name) + '([^A-Za-z]|$)', 'i');
    const hits = [];
    for (const s of all) {
      if (!re.test(s) || !MOVE.test(s) || !CAUSE.test(s) || REJECT.test(s) || NOISE.test(s) || digitShare(s) > 0.2) continue;
      if (hits.some(h => h === s)) continue;
      hits.push(s);
      if (hits.length >= perLabel) break;
    }
    for (const h of hits) if (!out.some(o => o.sentence === h)) out.push({ label: name, sentence: h });
  }
  return out;
}

// text: plain 10-K text. Returns null when the MD&A boundaries cannot be located.
function mdnaSection(text, itemSection, spaced) { return itemSection(text, spaced('item 7 management', 'gi'), spaced('item 7a quantitative', 'i'), 3000); }
function mdna(text, itemSection, spaced) {
  const sec = mdnaSection(text, itemSection, spaced);
  return sec ? pick(sec, { max: 4 }) : null;
}
function release(htmls) {
  const out = [];
  // a press-release dateline glued to the end of a sentence ("... head and neck cancer New Brunswick, N.J. (October 13, 2026) -") is cut off
  const { DATELINE } = require('./release');
  const CITY_END = /\s+(?:[A-Z][a-z]+\s)?[A-Z][a-z]+,\s*[A-Z]\.\s?[A-Z]\.?$/; // "... cancer New Brunswick, N.J.": a dateline city glued to the sentence
  const cut = x => { const m = DATELINE.exec(x); const y = m ? x.slice(0, m.index) : x; return y.replace(CITY_END, '').trim(); };
  for (const h of htmls) for (const s0 of pick(stripHtml(h), { max: 4 })) { const s = cut(s0); if (s.length >= 40 && !out.includes(s)) out.push(s); }
  return out.slice(0, 5);
}
// Pipeline by phase: every sentence of a filing that names a clinical phase (Phase 1 / 2 / 3, also "Phase III", "Phase 2b", "Phase 1/2"), verbatim, grouped
// by the highest phase it names, with the product names it contains (upper-case brand names, as printed). Nothing is inferred: a phase no sentence
// names is reported as not found. docs: [{ text, src }] (src = the filing the text comes from).
const PHASE = /\bPhase\s*(1|2|3|I{1,3})(?:[ab])?(?:\s*\/\s*(?:1|2|3|I{1,3})[ab]?)?\b/gi;
const BRAND_STOP = new Set(['FDA', 'EMA', 'CHMP', 'NMPA', 'PMDA', 'MHRA', 'U.S.', 'USA', 'THE', 'AND', 'PHASE', 'JOHNSON', 'COMPANY', 'NYSE', 'GAAP', 'EPS', 'ASCO', 'ASH', 'EHA', 'ESMO', 'AACR', 'EULAR', 'ACR', 'AAD', 'BLA', 'NDA', 'SBLA', 'SNDA', 'MAA', 'CEO', 'CFO', 'Q1', 'Q2', 'Q3', 'Q4', 'ITEM', 'PART', 'FORM', 'SEC', 'INC', 'LLC', 'PLC', 'MEDTECH', 'ROI']);
const phaseNum = x => ({ I: 1, II: 2, III: 3 }[String(x).toUpperCase()] || Number(x));
function phases(docs, { perPhase = 6, maxLen = 520 } = {}) {
  const out = { 3: [], 2: [], 1: [] }, seen = new Set();
  for (const d of docs || []) {
    if (!d || !d.text) continue;
    for (const raw of sentences(d.text)) {
      const s = raw.replace(/\s+/g, ' ').trim();
      if (s.length < 40 || s.length > maxLen || NOISE.test(s)) continue;
      const found = [...s.matchAll(PHASE)].flatMap(m => (m[0].replace(/^Phase\s*/i, '').match(/III|II|I|1|2|3/gi) || []).map(phaseNum));
      if (!found.length) continue;
      const k = s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').slice(0, 90);
      if (seen.has(k)) continue; seen.add(k);
      const ph = Math.max(...found);
      const products = [...new Set((s.match(/\b[A-Z][A-Z0-9-]{3,}\b/g) || []).filter(w => !BRAND_STOP.has(w) && !/^\d/.test(w)))].slice(0, 4);
      if (out[ph].length < perPhase) out[ph].push({ sentence: s, products, src: d.src || null });
    }
  }
  return out;
}
module.exports = { pick, mdna, release, approvalsTable, driverQuotes, mdnaSection, phases };
