'use strict';
const { secFetch, filingUrl } = require('./sec');
const { stripHtml } = require('./text');
const { ApiError } = require('./http');

function filingRows(sub) {
  const r = sub.filings && sub.filings.recent;
  if (!r) return [];
  return r.form.map((f, i) => ({ form: f, filed: r.filingDate[i], reportDate: r.reportDate[i], accession: r.accessionNumber[i], primaryDoc: r.primaryDocument[i], items: r.items ? r.items[i] : '', desc: r.primaryDocDescription ? r.primaryDocDescription[i] : '' }));
}

async function docText(url, maxChars = 900000) {
  const raw = await secFetch(url, { text: true, ttlMs: 0 });
  const txt = /<html|<body|<div|<p[ >]/i.test(raw.slice(0, 5000)) ? stripHtml(raw) : raw;
  return txt.length > maxChars ? txt.slice(0, maxChars) : txt;
}

// Latest filing of the requested kind. kind: '10-Q' | '10-K' | '8-K' (earnings release = 8-K with Item 2.02)
async function latestFiling(sub, cik, kind, opts = {}) {
  const rows = filingRows(sub);
  let pick;
  if (kind === '8-K') pick = rows.find(r => r.form === '8-K' && /(^|,)2\.02(,|$)/.test(r.items || '') && (!opts.before || r.filed <= opts.before));
  else pick = rows.find(r => r.form === kind || r.form === kind + '/A');
  if (!pick) throw new ApiError(404, 'no_filing', `No recent ${kind}${kind === '8-K' ? ' with Item 2.02 (earnings release)' : ''} found for this company in EDGAR submissions.`);
  const base = filingUrl(cik, pick.accession);
  let url = base + pick.primaryDoc, docNote = 'primary document';
  let extra = [];
  if (kind === '8-K') {
    try {
      const html = await secFetch(`${base}${pick.accession}-index.htm`, { text: true, ttlMs: 3600e3 });
      const exh = [];
      for (const row of html.split(/<tr/i).slice(1)) {
        const href = (row.match(/href="([^"]+\.(?:htm|html|txt))"/i) || [])[1];
        const type = (row.match(/<td[^>]*>\s*(EX-99[.\d]*)\s*<\/td>/i) || [])[1];
        if (href && type) exh.push({ type: type.toUpperCase(), url: 'https://www.sec.gov' + href.replace(/^\/ix\?doc=/, '') });
      }
      exh.sort((a, b) => a.type.localeCompare(b.type));
      if (exh.length) { url = exh[0].url; docNote = `Exhibit ${exh[0].type.slice(3)} (earnings press release)`; extra = exh.slice(1, 3); }
    } catch (e) { docNote = 'primary document (exhibit lookup failed: ' + e.message + ')'; }
  }
  return { ...pick, url, docNote, extra };
}

// Extract an Item section (e.g. Item 1 Business) from 10-K text; returns null if not confidently found.
// Tries each heading match in document order (table-of-contents hits are too short and are skipped) and
// requires the following Item heading to be found, so cross-references inside later sections are not used.
function itemSection(text, startRe, endRe, minLen = 800) {
  const starts = [...text.matchAll(startRe)];
  for (const s of starts) {
    const rest = text.slice(s.index);
    const off = s[0].length;
    const e = rest.slice(off).search(endRe);
    if (e >= 0 && e + off >= minLen) return rest.slice(0, e + off);
  }
  return null;
}
module.exports = { filingRows, docText, latestFiling, itemSection };
