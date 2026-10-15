'use strict';
// Primary-document helpers: fetch the latest 10-K, extract Item 1 / Item 1A headings, and check that XBRL figures appear in the filing text.
const { stripHtml, clip } = require('../text');
const { itemSection, filingRows } = require('../filings');
const { filingUrl } = require('../sec');
const { exhibitsFromIndex } = require('../refresh/snapshot');

function spaced(phrase, flags, marks) {
  const sp = marks ? '[\\s\u0001\u0002]*' : '\\s*';
  const words = phrase.split(' ').map(w => w.split('').join(sp));
  return new RegExp(words.join(marks ? '[\\s.:\\-\u2014\u0001\u0002]*' : '[\\s.:\\-\u2014]*'), flags);
}

function latest10K(sub) {
  const rows = filingRows(sub);
  const r = rows.find(x => x.form === '10-K') || rows.find(x => x.form === '10-K/A') || null;
  return r;
}
function filingLinks(cik, accession, primaryDoc) {
  const base = filingUrl(cik, accession);
  const acc = accession;
  return { index: `${base}${acc}-index.htm`, doc: primaryDoc ? base + primaryDoc : null };
}

const BOLD_SPAN = /<span\b[^>]*font-weight:\s*(?:700|bold)[^>]*>([^<]*)<\/span>/gi;
function markBold(html) {
  return html.replace(/<(b|strong)\b[^>]*>([\s\S]{0,600}?)<\/\1>/gi, (m, t, inner) => '\u0001' + inner.replace(/<[^>]+>/g, '') + '\u0002').replace(BOLD_SPAN, (m, inner) => '\u0001' + inner + '\u0002');
}

// docs: {html, text (plain), marked (plain text with bold markers)}
async function load10K(prov, ent, sub) {
  const row = latest10K(sub);
  if (!row) return { ok: false, reason: 'No 10-K found in the recent filings list on EDGAR.' };
  const links = filingLinks(ent.cik, row.accession, row.primaryDoc);
  let html;
  try { html = await prov.getDocumentHtml(links.doc); } catch (e) { return { ok: false, reason: 'Could not fetch the 10-K document: ' + e.message, row, links }; }
  // Some filers (IBM) incorporate the financial statements by reference to an Annual Report exhibit (EX-13): append it so statements, face-of-statement
  // derivations and text cross-checks see them. Only attempted when the main document has no statements.
  let exhibits = [];
  if (!(/total\s+assets/i.test(html) && /operating\s+activities/i.test(html)) && prov.fetchText) {
    try {
      const idx = await prov.fetchText(links.index);
      for (const x of exhibitsFromIndex(idx, /EX-13(?:\.\d+)?/i).slice(0, 2)) { const h = await prov.getDocumentHtml(x.url); html += '\n' + h; exhibits.push(x.url); }
    } catch (e) { /* statements stay unavailable; reported as a gap by the financials stage */ }
  }
  return { ok: true, row, links, html, form: row.form, filed: row.filed, period: row.reportDate, exhibits };
}
const textOf = d => (d._text || (d._text = stripHtml(d.html)));
const markedOf = d => (d._marked || (d._marked = stripHtml(markBold(d.html))));

function item1(d, maxChars) {
  const text = textOf(d);
  const sec = itemSection(text, spaced('item 1 business', 'gi'), spaced('item 1a risk factors', 'i'), 600);
  if (!sec) return null;
  let s = sec.replace(/^\s*item\s*1\s*[.:\-\u2014]*\s*b\s*usiness\.?/i, '').replace(/\s+/g, ' ').trim();
  s = s.replace(/^(?:general|overview|company background|business overview)\s*[:.\-]?\s*/i, '');
  const sents = s.split(/(?<=[.!?])\s+(?=[A-Z])/);
  let out = '';
  for (const x of sents) {
    if (/^(see|refer to)\b|^(as used herein|in this (report|form|annual report))/i.test(x)) continue;
    if (/forward-looking|safe harbor|incorporated by reference|table of contents|^\s*part i\b/i.test(x)) continue;
    if (x.length < 25) continue;
    if ((out + ' ' + x).length > maxChars) break;
    out += (out ? ' ' : '') + x;
  }
  out = out || clip(s, maxChars);
  return out.length >= 150 ? out : null;
}

function riskHeadings(d, max = 12) {
  const marked = markedOf(d);
  const sec = itemSection(marked, spaced('item 1a risk factors', 'gi', true), /item[\s\u0001\u0002]*1b|item[\s\u0001\u0002]*1c|item[\s\u0001\u0002]*2[\s.:\-\u2014\u0001\u0002]*p[\s\u0001\u0002]*roperties/i, 3000);
  if (!sec) return { items: [], reason: 'Item 1A (Risk Factors) was not located in the 10-K text.' };
  const items = [];
  const seen = new Set();
  for (const line of sec.split('\n')) {
    const ln = line.trim();
    if (!ln.includes('\u0001')) continue;
    const plain = ln.replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ').trim();
    const boldChars = [...ln.matchAll(/\u0001([^\u0002]*)\u0002/g)].reduce((s, m) => s + m[1].length, 0);
    let head = plain;
    if (boldChars < 0.8 * plain.length) {
      const m = ln.replace(/^[*\u2022\s]+/, '').match(/^\u0001([^\u0002]*)\u0002/); // bold lead-in sentence followed by regular text
      if (!m) continue;
      head = m[1].replace(/\s+/g, ' ').trim();
    }
    const plain2 = head;
    if (plain2.length < 40 || plain2.length > 400) continue;
    if (/^(item|part)\s/i.test(plain2) || plain2 === plain2.toUpperCase()) continue;
    if (!/[.?]$/.test(plain2)) continue;
    const key = plain2.toLowerCase().slice(0, 60);
    if (seen.has(key)) continue;
    seen.add(key); items.push(plain2);
  }
  if (items.length < 3) return { items: [], reason: `Only ${items.length} bold risk-factor headings could be identified reliably in Item 1A; not shown rather than guessing.` };
  return { items: items.slice(0, max), total_found: items.length };
}

// ---- accounting policies: find Note 1 / Significant Accounting Policies excerpt ----
function accountingPolicies(d, maxChars = 400) {
  const text = textOf(d);
  // Search for the Note 1 section header in various formats
  const NOTE1 = /(?:note\s*1[\s.:\-\u2014]*(?:summary of significant accounting policies|significant accounting policies|basis of presentation|organization and summary)|(?:summary of significant|significant)\s+accounting\s+policies)/i;
  const m = NOTE1.exec(text);
  if (!m) return null;
  // Skip the heading line itself, grab the next paragraph-worth of text
  let body = text.slice(m.index + m[0].length, m.index + m[0].length + maxChars + 300);
  body = body.replace(/\s+/g, ' ').trim();
  // Trim to maxChars at a sentence boundary where possible
  if (body.length > maxChars) {
    const cut = body.lastIndexOf('. ', maxChars);
    body = cut > maxChars * 0.5 ? body.slice(0, cut + 1) : body.slice(0, maxChars);
  }
  return body.length >= 60 ? body : null;
}

// ---- numeric cross-check: does the XBRL value appear in the filing text? ----
const fmt = n => Math.abs(Math.round(n)).toLocaleString('en-US');
function candidates(usd) {
  const a = Math.abs(usd);
  const c = new Set();
  if (a >= 1e6) { c.add(fmt(a / 1e6)); c.add((a / 1e6).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })); }
  if (a >= 1e3) c.add(fmt(a / 1e3));
  c.add(fmt(a));
  if (a >= 1e9) c.add((a / 1e9).toFixed(1));
  return [...c].filter(s => s.replace(/\D/g, '').length >= 3);
}
function inText(text, usd, { label } = {}) {
  for (const s of candidates(usd)) {
    const re = new RegExp('(?<![\\d,.])' + s.replace(/[.,]/g, m => '\\' + m) + '(?![\\d,]|\\.\\d)', 'g');
    let m;
    while ((m = re.exec(text))) {
      if (!label) return s;
      const ctx = text.slice(Math.max(0, m.index - 600), m.index);
      if (label.test(ctx)) return s;
    }
  }
  return null;
}
function epsInText(text, eps) {
  const s = Math.abs(eps).toFixed(2);
  const re = new RegExp('(?<![\\d,.])' + s.replace('.', '\\.') + '(?![\\d,]|\\.\\d)', 'g');
  let m;
  while ((m = re.exec(text))) { if (/diluted/i.test(text.slice(Math.max(0, m.index - 500), m.index))) return s; }
  return null;
}
function sharesInText(text, shares) {
  const s = fmt(shares);
  const re = new RegExp('(?<![\\d,.])' + s + '(?![\\d,])');
  if (re.test(text.slice(0, 40000))) return s;
  const m = fmt(shares / 1e6);
  return null && m;
}
module.exports = { load10K, item1, riskHeadings, accountingPolicies, inText, epsInText, sharesInText, textOf, markedOf, filingLinks, latest10K, spaced };
