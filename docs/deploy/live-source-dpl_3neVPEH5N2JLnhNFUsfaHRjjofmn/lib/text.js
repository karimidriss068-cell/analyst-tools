'use strict';
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: '-', mdash: '-', hellip: '...', '#8217': "'", '#8220': '"', '#8221': '"', '#160': ' ', '#8211': '-', '#8212': '-', '#8226': '*' };

function stripHtml(html) {
  let s = String(html);
  s = s.replace(/<ix:header>[\s\S]*?<\/ix:header>/gi, ' ').replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<\/(p|div|tr|li|h[1-6]|table|br)\s*>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ' ');
  s = s.replace(/&(#?\w+);/g, (m, k) => (ENT[k] !== undefined ? ENT[k] : /^#\d+$/.test(k) ? String.fromCharCode(+k.slice(1)) : ' '));
  return s.replace(/[ \t\u00a0\u200b]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const ABBR = /\b(?:Mr|Ms|Mrs|Dr|Inc|Corp|Co|Ltd|vs|U\.S|No|approx|etc|e\.g|i\.e|Jr|Sr|St)\.$/;
function sentences(text) {
  const out = [];
  const parts = String(text).replace(/\s+[*\u2022]\s+/g, '. ').replace(/\s*\n\s*/g, ' \n ').split(/(?<=[.!?]["')\]]?)\s+(?=[A-Z"(\[$0-9])/);
  let buf = '';
  for (const p0 of parts) {
    const p = p0.replace(/\s*\n\s*/g, ' ').trim();
    if (!p) continue;
    buf = buf ? buf + ' ' + p : p;
    if (ABBR.test(buf)) continue;
    out.push(buf); buf = '';
  }
  if (buf) out.push(buf);
  return out;
}

const tokens = text => String(text).toLowerCase().match(/[a-z][a-z'-]*/g) || [];
const clip = (s, n = 420) => { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; };

module.exports = { stripHtml, sentences, tokens, clip };
