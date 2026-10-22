'use strict';
// SEC's companyfacts API can trail a new 10-Q / 10-K by days (KO's Q2 2026 10-Q was missing for months). When the newest periodic filing on the
// submissions index is not in companyfacts, its facts are read from the filing's own inline XBRL (the primary document) and merged in, so the LTM
// figures use the latest filed quarter. Only non-dimensional us-gaap / dei facts are added, each carrying that filing's accession, form and date;
// the merge is reported (`supplement`) so the memo can say where the figures came from.
const { parseContexts } = require('./memo/segments');
const attr = (a, n) => { const m = new RegExp('\\b' + n + '="([^"]*)"', 'i').exec(a); return m ? m[1] : null; };
const strip = s => String(s).replace(/<[^>]+>/g, '').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').trim();

function unitMap(html) {
  const out = new Map();
  for (const m of String(html).matchAll(/<xbrli:unit\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/xbrli:unit>/gi)) {
    const ms = [...m[2].matchAll(/<xbrli:measure>([^<]+)<\/xbrli:measure>/gi)].map(x => x[1].trim().replace(/^iso4217:/i, '').replace(/^xbrli:/i, ''));
    const div = /<xbrli:divide/i.test(m[2]);
    out.set(m[1], div && ms.length === 2 ? `${ms[0]}/${ms[1]}` : ms[0] || m[1]);
  }
  return out;
}
function nonNumeric(html, name) { const m = new RegExp(`<ix:nonNumeric\\b[^>]*name="${name}"[^>]*>([\\s\\S]*?)<\\/ix:nonNumeric>`, 'i').exec(String(html)); return m ? strip(m[1]) : null; }

// every non-dimensional numeric fact of an inline XBRL document, in companyfacts shape: { space, tag, unit, start?, end, val }
function readInline(html) {
  const ctx = parseContexts(String(html)), units = unitMap(html), out = [], seen = new Set();
  for (const m of String(html).matchAll(/<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/gi)) {
    const a = m[1], name = attr(a, 'name') || '', mm = /^(us-gaap|dei):(\w+)$/.exec(name);
    if (!mm) continue;
    const c = ctx.get(attr(a, 'contextRef'));
    if (!c || c.typed || Object.keys(c.dims).length) continue;
    const fmt = attr(a, 'format') || '', raw = strip(m[2]);
    let v;
    if (/zerodash|fixed-zero/i.test(fmt) || /^[-–—]+$/.test(raw)) v = 0;
    else { v = Number(raw.replace(/[,\s$()]/g, '')); if (!isFinite(v) || raw === '') continue; }
    v = v * Math.pow(10, Number(attr(a, 'scale') || 0)) * (attr(a, 'sign') === '-' ? -1 : 1);
    const unit = units.get(attr(a, 'unitRef')) || attr(a, 'unitRef');
    const end = c.end || c.instant, start = c.end ? c.start : null;
    const k = [mm[1], mm[2], unit, start, end].join('|');
    if (seen.has(k)) continue; seen.add(k);
    out.push({ space: mm[1], tag: mm[2], unit, start, end, val: v });
  }
  return out;
}

function accnsIn(facts) {
  const s = new Set();
  for (const sp of ['us-gaap', 'dei']) for (const t of Object.values((facts.facts || {})[sp] || {})) for (const arr of Object.values(t.units || {})) for (const o of arr) if (o.accn) s.add(o.accn);
  return s;
}
function latestPeriodic(sub) {
  const r = sub && sub.filings && sub.filings.recent; if (!r) return null;
  for (let i = 0; i < r.form.length; i++) if (r.form[i] === '10-Q' || r.form[i] === '10-K') return { form: r.form[i], accn: r.accessionNumber[i], filed: r.filingDate[i], period: r.reportDate[i], doc: r.primaryDocument[i] };
  return null;
}

// -> { facts, supplement } ; facts is a copy with the newer filing's facts added, or the original when nothing is missing / nothing could be read
async function supplementFacts(facts, sub, cik, fetchHtml) {
  const lp = latestPeriodic(sub);
  if (!lp || !lp.doc || !facts || !facts.facts) return { facts, supplement: null };
  if (accnsIn(facts).has(lp.accn)) return { facts, supplement: null };
  const url = `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${lp.accn.replace(/-/g, '')}/${lp.doc}`;
  let html;
  try { html = await fetchHtml(url); } catch (e) { return { facts, supplement: { ...lp, url, added: 0, error: e.message } }; }
  const rows = readInline(html);
  if (!rows.length) return { facts, supplement: { ...lp, url, added: 0, error: 'no inline XBRL facts in the primary document' } };
  const fy = Number(nonNumeric(html, 'dei:DocumentFiscalYearFocus')) || null, fp = nonNumeric(html, 'dei:DocumentFiscalPeriodFocus') || (lp.form === '10-K' ? 'FY' : null);
  const out = { ...facts, facts: {} };
  for (const sp of Object.keys(facts.facts)) out.facts[sp] = { ...facts.facts[sp] };
  let added = 0;
  for (const r of rows) {
    const space = out.facts[r.space] = out.facts[r.space] || {};
    const t = space[r.tag] = space[r.tag] ? { ...space[r.tag], units: { ...space[r.tag].units } } : { label: r.tag, units: {} };
    const arr = t.units[r.unit] = (t.units[r.unit] || []).slice();
    arr.push({ ...(r.start ? { start: r.start } : {}), end: r.end, val: r.val, accn: lp.accn, fy, fp, form: lp.form, filed: lp.filed, from_inline: true });
    added++;
  }
  return { facts: out, supplement: { ...lp, url, added, fy, fp } };
}
module.exports = { supplementFacts, readInline, latestPeriodic };
