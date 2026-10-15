'use strict';
// Tag audit for the memo document model. Every unit of text that contains a number must carry exactly one basis tag:
//   [F] fact: reported in, or arithmetic on, filed figures (a source must be cited in the same unit or table)
//   [E] estimate: model output, projection or peer-derived value; the method/assumption is shown
//   [O] opinion: a judgement; never a number the reader could mistake for a fact
// check(blocks) returns {violations, units, tagged} and is used by test/tags.js, which fails the build on any violation.

const TAG_RE = /\[(F|E|O)\]/;
const SRC_RE = /\[S\d+|\bS\d+\b|\b\d{10}-\d{2}-\d{6}\b|\b(?:10-K|10-Q|8-K|20-F|DEF 14A|EX-\d+|Form 4|XBRL|EDGAR)\b|\bsource\b|\bfiling\b/i;

const runsText = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(runsText).join('') : r.t != null ? String(r.t) : '');
// click-to-source: the [F] tag is itself a link to the filing document (the title names the section)
const linkedF = r => (Array.isArray(r) ? r.some(linkedF) : !!(r && typeof r === 'object' && /^\s*\[F\]\s*$/.test(String(r.t || '')) && /^https?:\/\//.test(String(r.l || ''))));
const hasSrc = r => (Array.isArray(r) ? r.some(hasSrc) : r && typeof r === 'object' ? !!(r.l || SRC_RE.test(String(r.t || ''))) : SRC_RE.test(String(r || '')));

// Text with everything that is not a data number removed: citations, tags, dates, years, fiscal labels, form names, identifiers.
function stripNonData(s) {
  return String(s)
    .replace(/\[(?:F|E|O)\]/g, ' ')
    .replace(/\[S\d+[^\]]*\]/g, ' ')
    .replace(/\b\d{10}-\d{2}-\d{6}\b/g, ' ')
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ')
    .replace(/\b(?:19|20)\d{2}\b/g, ' ')
    .replace(/\bFY\s?\d{2,4}\b/gi, ' ')
    .replace(/\b[QH][1-4]\b/g, ' ')
    .replace(/\b(?:10-K|10-Q|8-K|20-F|40-F|S-1|DEF 14A|Form\s+\d+|Item\s+\d+[A-C]?|EX-\d+(?:\.\d+)?|SIC(?:\s+code)?\s+\d+|CIK\s+\d+|v\d+(?:\.\d+)+|13-section|3-year|5-year|10-year|2-column|12-month|[Tt]op[- ]\d+|[Ss]ection\s+\d+|\d+-K)\b/g, ' ')
    .replace(/\bS\d+\b/g, ' ')
    .replace(/\b\d+\.\s/g, ' '); // list numbering
}
const hasNumber = s => /\d/.test(stripNonData(s));

function check(blocks) {
  const violations = [];
  let section = '(front matter)', units = 0, tagged = 0, sectionSrc = false;
  const bad = (kind, text, why) => violations.push({ section, kind, why, text: String(text).replace(/\s+/g, ' ').slice(0, 140) });
  const unit = (kind, runs) => {
    const s = runsText(runs);
    if (!hasNumber(s)) return;
    units++;
    if (!TAG_RE.test(s)) return bad(kind, s, 'number without [F]/[E]/[O] tag');
    tagged++;
    if (/\[F\]/.test(s) && !sectionSrc && !hasSrc(runs)) bad(kind, s, '[F] without a cited filing source');
    if (/\[F\]/.test(s) && !linkedF(runs)) bad(kind, s, '[F] tag is not a click-to-source link');
  };
  for (const b of blocks) {
    if (b.secsrc) { sectionSrc = sectionSrc || hasSrc(b.r); continue; }
    if (b.k === 'h1') { sectionSrc = false; section = b.t; if (/\d/.test(stripNonData(String(b.t).replace(/^\d+\.\s*/, '')))) bad('heading', b.t, 'number in heading'); continue; }
    if (b.k === 'p' || b.k === 'prompt') unit('p', b.r);
    else if (b.k === 'ul') for (const it of b.items || []) unit('ul', it);
    else if (b.k === 'box') { for (const row of b.rows || []) unit('box', row); }
    else if (b.k === 'tiles') for (const x of b.tiles || []) { if (hasNumber(x.v)) { units++; if (x.tag && /^[FEO]$/.test(x.tag)) { tagged++; if (x.tag === 'F' && !(x.src && /^https?:\/\//.test(x.src.url || ''))) bad('tile', x.l + ': ' + x.v, '[F] tile without a source link'); } else bad('tile', x.l + ': ' + x.v, 'tile without tag'); } }
    else if (b.k === 'chart') { if (b.caption) unit('chart', b.caption); }
    else if (b.k === 'table') {
      const hasTagCol = (b.head || []).some(h => /^tag$/i.test(String(runsText(h))));
      const srcOnTable = !!b.src || (b.rows || []).some(r => r.some(c => hasSrc(c) && !/^\s*$/.test(runsText(c))));
      for (const r of b.rows || []) {
        const txt = r.map(runsText).join(' ');
        if (!hasNumber(txt)) continue;
        units++;
        const tag = hasTagCol ? runsText(r[r.length - 1]).trim() : '';
        if (!/^\[(F|E|O)\]$/.test(tag)) { bad('table', (r.map(runsText).slice(0, 3).join(' | ')), 'table row with numbers has no Tag cell'); continue; }
        tagged++;
        if (tag === '[F]' && !(r[r.length - 1] && typeof r[r.length - 1] === 'object' && /^https?:\/\//.test(r[r.length - 1].l || ''))) bad('table', r.map(runsText).slice(0, 3).join(' | '), '[F] row tag is not a click-to-source link');
        if (tag === '[F]' && !srcOnTable && !sectionSrc) bad('table', r.map(runsText).slice(0, 3).join(' | '), '[F] row in a table that cites no filing source');
      }
      if (b.note) unit('table-note', b.note);
    }
  }
  return { violations, units, tagged };
}

module.exports = { check, hasNumber, stripNonData, TAG_RE };
