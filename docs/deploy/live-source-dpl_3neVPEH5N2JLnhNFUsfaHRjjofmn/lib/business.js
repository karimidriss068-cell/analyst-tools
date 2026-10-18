'use strict';
// Business description: excerpt of Item 1 (Business) from the latest 10-K; falls back to the SIC description.
const { latestFiling, docText, itemSection, filingRows } = require('./filings');
const { clip } = require('./text');

// 'item 1 business' -> regex tolerant of small-caps spacing ("B USINESS") and punctuation between words
function spaced(phrase, flags) {
  const words = phrase.split(' ').map(w => w.split('').join('\\s*'));
  return new RegExp(words.join('[\\s.:\\-\u2014]*'), flags);
}

function cleanExcerpt(sec, maxChars) {
  let s = sec.replace(/^\s*item\s*1\s*[.:\-\u2014]*\s*b\s*usiness\.?/i, '').replace(/\s+/g, ' ').trim();
  // drop leading boilerplate such as "Forward-looking statements" paragraph or "Note about ... " if present near the start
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
  return out || clip(s, maxChars);
}

async function businessDescription(sub, cik, sicDescription, maxChars = 800) {
  try {
    const rows = filingRows(sub);
    if (!rows.some(r => r.form === '10-K')) throw new Error('no 10-K in recent filings');
    const f = await latestFiling(sub, cik, '10-K');
    const text = await docText(f.url, 700000);
    const sec = itemSection(text, spaced('item 1 business', 'gi'), spaced('item 1a risk factors', 'i'), 600);
    if (!sec) throw new Error('Item 1 not located in document text');
    const excerpt = cleanExcerpt(sec, maxChars);
    if (excerpt.length < 150) throw new Error('Item 1 excerpt too short after cleanup');
    return { text: excerpt, source: `Form 10-K filed ${f.filed} (fiscal period ${f.reportDate || 'n/a'}), Item 1. Business - first sentences, verbatim`, url: f.url, accession: f.accession, fallback: false };
  } catch (e) {
    return { text: sicDescription ? `SEC SIC classification: ${sicDescription}. (Item 1 excerpt unavailable: ${e.message}.)` : `Business description unavailable: ${e.message}.`, source: 'SEC EDGAR SIC classification', fallback: true, reason: e.message };
  }
}
module.exports = { businessDescription };
