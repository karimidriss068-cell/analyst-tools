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
    let t; try { t = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch (e) { continue; }
    out.push([...t.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map(h => Buffer.from(h[1], 'hex').toString('latin1')).join(''));
  }
  return out.join(' ');
};
const zipText = async buf => { const z = await JSZip.loadAsync(buf); return stripMarkup((await Promise.all(Object.keys(z.files).filter(n => /\.(xml|rels)$/.test(n)).map(n => z.file(n).async('string')))).join(' ')); };
module.exports = { BANNED, hits, noQuotes, stripMarkup, pdfText, zipText };
