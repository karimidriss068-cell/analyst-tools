'use strict';
// Shared by test/no-reviewer-words.js and scripts/release-audit.js: finds words a user must never see, in text extracted from pages and memos.
const zlib = require('zlib');
const JSZip = require('jszip');
const BANNED = [[/director/i, 'director'], [/epoch/i, 'Epoch'], [/\bTD\b/, 'TD']];
const hits = text => { const out = []; for (const [re, name] of BANNED) { const g = new RegExp(re.source, re.flags.includes('i') ? 'gi' : 'g'); for (const m of text.matchAll(g)) out.push(`${name}: …${text.slice(Math.max(0, m.index - 50), m.index + 50).replace(/\s+/g, ' ')}…`); } return out; };
const noQuotes = t => t.replace(/[\u201C"\x93][^\u201D"\x94]*[\u201D"\x94]/g, ' '); // paired quotes: curly, straight, or WinAnsi 0x93 / 0x94 (the PDF and Word writers turn curly quotes straight)
const stripMarkup = t => t.replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&');
const pdfText = bytes => {
  const raw = Buffer.from(bytes).toString('latin1'), out = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    // the delimiter regex can swallow a final 0x0D byte of the compressed data ("\r\nendstream"): retry with it restored, then as a partial stream
    const b = Buffer.from(m[1], 'latin1'); let t = null;
    for (const f of [() => zlib.inflateSync(b), () => zlib.inflateSync(Buffer.concat([b, Buffer.from([13])])), () => zlib.inflateSync(b, { finishFlush: zlib.constants.Z_SYNC_FLUSH })]) { try { t = f().toString('latin1'); break; } catch (e) { /* next */ } }
    if (t == null) continue;
    out.push([...t.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map(h => Buffer.from(h[1], 'hex').toString('latin1')).join(''));
  }
  return out.join(' ');
};
const zipText = async buf => { const z = await JSZip.loadAsync(buf); return stripMarkup((await Promise.all(Object.keys(z.files).filter(n => /\.(xml|rels)$/.test(n)).map(n => z.file(n).async('string')))).join(' ')); };

// ---- filing text is the company's own words ("Board of Directors" in a 10-K) and must never trip the check; only the tool's wording is checked.
// The memo's module outputs hold the verbatim filing passages (business text, risk headings, MD&A sentences, policies, headlines, release sentences);
// a hit is exempt only when the characters around it appear in one of those strings. Tool-authored fields (reasons, gaps, notes, methods, labels) are
// not used for the exemption, and tool wording such as "Director review" cannot occur in a filing, so it is still caught.
const SKIP_KEYS = /^(gaps?|reason|reasons|detail|method|note|notes|label|why|summary|basis|error|definition|rule|formula|text_tool|banner|headline|how_to_use|disclaimer)$/;
const norm = t => String(t).toLowerCase().replace(/&[a-z]+;/g, '').replace(/[^a-z0-9]+/g, '');
function filingText(memo) {
  const out = [];
  const walk = (o, key, depth) => {
    if (depth > 12 || o == null) return;
    if (typeof o === 'string') { if (o.length >= 40 && !SKIP_KEYS.test(key || '')) out.push(norm(o)); return; }
    if (Array.isArray(o)) { for (const x of o) walk(x, key, depth + 1); return; }
    if (typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, k, depth + 1);
  };
  if (memo) { walk(memo.data, 'data', 0); walk(memo.latest_quarter, 'latest_quarter', 0); }
  return out.join('|');
}
// text: extracted from a page or memo; memo: the memo JSON it was made from (optional). Returns only the hits that are the tool's own wording.
function toolHits(text, memo, lefts = [25, 14, 8], right = 6) {
  const ft = filingText(memo), out = [];
  for (const [re, name] of BANNED) {
    const g = new RegExp(re.source, re.flags.includes('i') ? 'gi' : 'g');
    for (const m of String(text).matchAll(g)) {
      // the words just before the hit identify the passage; shrink the left context so a tool marker next to the passage ("[F]", a heading) cannot hide it
      const inFiling = lefts.some(l => { const win = norm(text.slice(Math.max(0, m.index - l), m.index + m[0].length + right)); return win.length >= 12 && ft.includes(win); });
      if (inFiling) continue; // inside the company's own words
      out.push(`${name}: \u2026${text.slice(Math.max(0, m.index - 50), m.index + 50).replace(/\s+/g, ' ')}\u2026`);
    }
  }
  return out;
}
module.exports = { BANNED, hits, toolHits, filingText, noQuotes, stripMarkup, pdfText, zipText };
