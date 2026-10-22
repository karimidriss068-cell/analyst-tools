'use strict';
// Detail of an earnings release (8-K Exhibit 99.x): GAAP vs adjusted results, the issuer's own reconciliation, growth reported vs operational (constant
// currency) by segment / region, and guidance changes. Header-aware: columns are identified from the table's own header cells. Anything that cannot
// be identified is left out (never guessed); quotes are verbatim sentences of the release.
const Q = require('./quarter');

function num(s) {
  const t = String(s).replace(/[$,%\s*~]/g, '');
  if (t === '' || /^[-–—]+$/.test(t)) return null;
  const m = /^(\()?(-?\d+(?:\.\d+)?)\)?$/.exec(t);
  return m ? (m[1] ? -1 : 1) * Number(m[2]) : null;
}
const isNum = s => num(s) !== null;
const isYear = s => /^(19|20)\d\d$/.test(String(s).trim());

// raw rows (cells, '' for empty cells kept): the quarter.tableRows helper drops empty cells, which is what we want for data rows
function blocks(rows) {
  const out = []; let cur = [];
  for (const r of rows) { if (!r.length) { if (cur.length) out.push(cur); cur = []; } else cur.push(r); }
  if (cur.length) out.push(cur);
  return out;
}
const hdrRoles = cells => cells.map(c => {
  const x = String(c).toLowerCase();
  if (/adjusted operational/.test(x)) return 'pct_adjusted_operational';
  if (/constant currency impact|currency impact|fx impact/.test(x)) return 'fx_impact';
  if (/operational|operations|constant currency|organic/.test(x)) return 'pct_operational';
  if (/^currency$|foreign (currency|exchange)/.test(x)) return 'pct_currency';
  if (/non-?gaap/.test(x) && /(%|percent|change)/.test(x)) return 'pct_adjusted';
  if (/^reported$|^gaap$|^total$|^% change$|percentage change/.test(x)) return 'pct_reported';
  if (/as adjusted|non-?gaap|adjusted/.test(x)) return 'adjusted';
  if (/as reported|gaap|reported/.test(x)) return 'reported';
  if (isYear(c)) return 'year';
  return null;
});

// ---- growth tables: reported vs operational / constant currency, by segment, product line or region ------------------------------------------------
function growthRows(rows) {
  const out = [];
  let group = 0;
  for (const b of blocks(rows)) {
    const hi = b.findIndex(r => r.some(c => /operational|operations|constant currency|organic/i.test(c)) && r.some(c => /reported|gaap|total|change/i.test(c)) && !(r.some(c => /as adjusted|non-?gaap/i.test(c)) && !r.some(c => /adjusted operational/i.test(c))));
    if (hi < 0) continue; // GAAP / non-GAAP side-by-side tables are read by adjustedRows
    const head = b[hi], roles = hdrRoles(head);
    const years = head.filter(isYear);
    group++;
    for (const r of b.slice(hi + 1)) {
      const label = r[0];
      if (!label || isNum(label)) continue;
      const cells = r.slice(1);
      const row = { group, label: label.replace(/\s+\d(,\d)*$/, '').trim(), current: null, prior: null, pct_reported: null, pct_operational: null, pct_currency: null, pct_adjusted_operational: null, pct_adjusted: null, fx_impact: null };
      // header cell k (>=1) corresponds to data cell k-1 when the header carries the label cell first
      const off = head.length === r.length ? 1 : 0;
      const valCols = []; // columns in $ terms (period values)
      for (let k = 0; k < head.length; k++) {
        const role = roles[k]; const cell = r[k + (off ? 0 : 1)];
        if (k === 0 && off) continue;
        if (cell === undefined) continue;
        if ((role === 'reported' || role === 'adjusted') && /%/.test(cell)) row[role === 'reported' ? 'pct_reported' : 'pct_adjusted'] = num(cell);
        else if (role === 'year' || role === 'reported' || role === 'adjusted') { if (!/%/.test(cell)) valCols.push({ role, v: num(cell) }); }
        else if (role) row[role] = num(cell);
      }
      if (valCols.length >= 2) { row.current = valCols[0].v; row.prior = valCols[1].v; }
      if (row.pct_reported !== null && row.pct_operational !== null) row.currency_effect_pp = Math.round((row.pct_reported - row.pct_operational) * 100) / 100; // computed: reported minus operational growth
      if (['pct_reported', 'pct_operational', 'pct_currency', 'pct_adjusted_operational'].some(k => row[k] !== null) && row.label) out.push(row);
    }
  }
  return out;
}

// ---- GAAP vs adjusted: (a) tables with "As Reported (GAAP)" and "As Adjusted (non-GAAP)" columns (MSFT), (b) rows named "Adjusted ..." (JNJ) --------------
function adjustedRows(rows) {
  const out = [];
  for (const b of blocks(rows)) {
    const hi = b.findIndex(r => r.filter(c => /as reported|gaap/i.test(c)).length >= 2 && r.some(c => /as adjusted|non-?gaap/i.test(c)));
    if (hi >= 0) {
      const head = b[hi];
      const idxRep = head.map((c, i) => (/as reported/i.test(c) ? i : -1)).filter(i => i >= 0), idxAdj = head.map((c, i) => (/as adjusted|^non-?gaap$/i.test(c) ? i : -1)).filter(i => i >= 0);
      const pctGaap = head.findIndex(c => /^gaap$/i.test(c)), pctAdj = head.findIndex(c => /^non-?gaap$/i.test(c));
      for (const r of b.slice(hi + 1)) {
        if (!r[0] || isNum(r[0]) || r.length < 4) continue;
        const g = k => (head.length === r.length ? r[k] : r[k - 1]);
        const rep = idxRep.map(i => num(g(i))).filter(v => v !== null), adj = idxAdj.map(i => num(g(i)));
        if (!rep.length) continue;
        out.push({ label: r[0], gaap_current: rep[0], gaap_prior: rep[1] != null ? rep[1] : null, adjusted_current: adj[0] != null ? adj[0] : null, adjusted_prior: adj[1] != null ? adj[1] : null,
          pct_gaap: pctGaap >= 0 ? num(g(pctGaap)) : null, pct_adjusted: pctAdj >= 0 ? num(g(pctAdj)) : null });
      }
      continue;
    }
    // "Adjusted Net Earnings | $6,339 | $6,801 | (6.8)" style
    for (const r of b) {
      if (!/^adjusted\b/i.test(r[0] || '')) continue;
      const n = r.slice(1).map(num).filter(v => v !== null);
      // 4+ numbers = quarter and year-to-date pairs (no growth column): the third number is then NOT a percentage
      if (n.length >= 2) out.push({ label: r[0].replace(/\s+\d(,\d)*$/, '').trim(), adjusted_current: n[0], adjusted_prior: n[1], pct_adjusted: n.length === 3 ? n[2] : null });
      else if (n.length === 1) out.push({ label: r[0].replace(/\s+\d(,\d)*$/, '').trim(), adjusted_current: null, pct_adjusted: n[0], note: 'growth rate only' });
    }
  }
  return out;
}

// ---- the issuer's own reconciliation: "Net earnings as reported" ... items ... "Adjusted net earnings" ----------------------------------------------------
function reconciliation(rows) {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!/^net (earnings|income)\b.*(as reported|after tax)?/i.test(r[0] || '') || !/as reported|gaap/i.test(r[0])) continue;
    const start = num(r[1]);
    if (start === null) continue;
    const items = [];
    for (let j = i + 1; j < Math.min(rows.length, i + 40); j++) {
      const rr = rows[j]; const lab = rr[0] || '';
      if (/^adjusted\s+net\s+(earnings|income)/i.test(lab) && !/per share/i.test(lab)) {
        const end = num(rr[1]);
        if (end === null) break;
        const sum = items.reduce((a, x) => a + x.value, 0);
        const diff = start + sum - end;
        return { start: { label: r[0], value: start }, items, end: { label: lab, value: end }, check: { sum_of_items: sum, difference: diff, ok: Math.abs(diff) <= Math.max(2, Math.abs(end) * 0.0005) }, unit: 'as printed (same unit as the release table)' };
      }
      const v = num(rr[1]);
      if (v !== null && lab && !/^pre-?tax adjustments?$/i.test(lab) && !/per share|margin|%/i.test(lab)) items.push({ label: lab.replace(/\s+\d(,\d)*$/, '').trim(), value: v });
    }
  }
  return null;
}

// ---- guidance: tables with two vintages in columns / rows ("previously announced" vs "including ..."), and verbatim sentences ------------------------
function parseRange(s) {
  const t = String(s).replace(/[$~]/g, '').replace(/\s+/g, ' ');
  const m = /(-?\d+(?:\.\d+)?)\s*(B|M|%)?\s*[-–—]\s*\$?(-?\d+(?:\.\d+)?)\s*(B|M|%)?/.exec(t);
  const mid = /\/\s*\$?(-?\d+(?:\.\d+)?)\s*(B|M|%)?/.exec(t);
  if (!m) return null;
  return { low: Number(m[1]), high: Number(m[3]), mid: mid ? Number(mid[1]) : (Number(m[1]) + Number(m[3])) / 2, unit: m[4] || m[2] || null };
}
const classOf = (nu, ol) => {
  const eq = (a, b) => Math.abs(a - b) < 1e-9;
  if (eq(nu.low, ol.low) && eq(nu.high, ol.high)) return 'REITERATED';
  if (nu.low >= ol.low && nu.high >= ol.high) return 'RAISED';
  if (nu.low <= ol.low && nu.high <= ol.high) return 'LOWERED';
  return 'CHANGED';
};
// which column is the new guidance and which the previous one, from the column headers: an "actuals" / year-to-date column is never a guidance vintage;
// "prior / previous / original" is the previous vintage; "revised / updated / current / new" (or the later of two dates) is the new one. A table whose
// columns cannot be told apart this way is not parsed (the reason is kept) rather than read in the wrong order.
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function headDate(h) { const m = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*(\d{1,2})?,?\s*(20\d\d)/i.exec(h); return m ? Number(m[3]) * 10000 + MONTHS[m[1].toLowerCase()] * 100 + Number(m[2] || 0) : null; }
function vintageColumns(head) {
  const cls = head.map((h, i) => (i === 0 ? null : /actual|ytd|year[- ]to[- ]date|results|reported/i.test(h) ? 'actual' : /prior|previous|original|initial|as of (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(h) ? 'prior' : /revised|updated|current|\bnew\b|raised|reaffirm|reiterat/i.test(h) ? 'new' : 'unknown'));
  const prior = cls.indexOf('prior'), nu = cls.indexOf('new');
  if (prior > 0 && nu > 0) return { nu, prior };
  const cand = cls.map((c, i) => (c === 'unknown' || c === 'prior' || c === 'new' ? i : -1)).filter(i => i > 0);
  if (prior > 0 && cand.length === 2) return { nu: cand.find(i => i !== prior), prior };
  if (nu > 0 && cand.length === 2) return { nu, prior: cand.find(i => i !== nu) };
  if (cls.includes('actual')) return { reason: `the guidance table's columns (${head.slice(1).join(' | ')}) include actual results and the new and previous guidance columns could not both be identified` };
  const d1 = headDate(head[1] || ''), d2 = headDate(head[2] || '');
  if (d1 && d2 && d1 !== d2) return d1 > d2 ? { nu: 1, prior: 2 } : { nu: 2, prior: 1 };
  return { nu: 1, prior: 2, assumed: true };
}
function guidanceTables(rows, notParsed = []) {
  const out = [];
  for (const b of blocks(rows)) {
    const hi = b.findIndex(r => r.length >= 3 && r.slice(1).filter(c => /(20\d\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|prior|previous)/i.test(c)).length >= 2 && !r.slice(1).some(isNum));
    if (hi < 0) continue;
    const head = b[hi];
    const guideHead = /guidance|outlook|forecast|prior|previous|revised|updated|original/i.test(head.slice(1).join(' '));
    const vc = vintageColumns(head);
    if (vc.reason && !guideHead) continue; // a results table (quarter / year-to-date columns), not a guidance table: not a parsing failure
    if (vc.reason) { notParsed.push(vc.reason); continue; }
    for (const r of b.slice(hi + 1)) {
      if (r.length <= Math.max(vc.nu, vc.prior)) continue;
      const a = parseRange(r[vc.nu]), c = parseRange(r[vc.prior]);
      if (!a || !c) continue;
      out.push({ metric: r[0].replace(/\s+\d(,\d)*(\s|$)/g, ' ').replace(/\s*\/\s*mid-point.*$/i, '').replace(/\s*\(\d+\)(\(\d+\))*/g, '').replace(/\s+/g, ' ').trim(), new_vintage: head[vc.nu], previous_vintage: head[vc.prior], new: a, previous: c, change: classOf(a, c), mid_change: a.mid - c.mid });
    }
  }
  return out;
}
function guidanceRowsPrevVsNew(rows) {
  const out = [];
  for (let i = 0; i < rows.length - 1; i++) {
    if (!/previously (announced|issued|provided)? ?guidance|prior guidance/i.test(rows[i][0] || '')) continue;
    for (let j = i + 1; j < Math.min(rows.length, i + 4); j++) {
      if (!/guidance (including|updated|revised|as updated)|updated guidance|revised guidance|new guidance/i.test(rows[j][0] || '')) continue;
      const p = rows[i].slice(1).map(num), n = rows[j].slice(1).map(num);
      if (p.length && p.length === n.length) out.push({ previous_label: rows[i][0], new_label: rows[j][0], previous: p, new: n, deltas: n.map((v, k) => (v !== null && p[k] !== null ? v - p[k] : null)) });
      break;
    }
  }
  return out;
}
const VERB = [[/\b(rais(?:es|ed|ing)|increas(?:es|ed|ing)|upgrad(?:es|ed|ing)|boost(?:s|ed|ing))\b/i, 'RAISED'], [/\b(lower(?:s|ed|ing)|reduc(?:es|ed|ing)|cut(?:s|ting)?|decreas(?:es|ed|ing)|trim(?:s|med))\b/i, 'LOWERED'], [/\b(reiterat(?:es|ed|ing)|reaffirm(?:s|ed|ing)|maintain(?:s|ed|ing)|confirm(?:s|ed|ing)|unchanged)\b/i, 'REITERATED'], [/\b(updat(?:es|ed|ing)|narrow(?:s|ed|ing)|revis(?:es|ed|ing))\b/i, 'UPDATED']];
// a press-release dateline ("PURCHASE, N.Y. - October 8, 2026 -", "ATLANTA, August 18, 2026 --") ends the headline: only the part before it is quoted
const DATELINE = /\s(?:[A-Z][A-Z.]+(?:\s[A-Z][A-Z.]+)*|(?:[A-Z][a-z]+\s)?[A-Z][a-z]+(?=,\s*[A-Z][a-z]{0,3}\.)),\s*(?:[A-Z][A-Za-z]{0,3}\.(?:[A-Z]\.)?,?\s*)?[-–—(]?\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{1,2},\s+20\d\d\)?\s*(?:[-–—]{1,2}|$)/;
function guidanceSentences(text, notParsed = []) {
  const out = []; let dropped = 0;
  for (const s0 of text.split(/\s\*\s|(?<=[.!?])\s+(?=[A-Z•*])/)) {
    let s = s0.replace(/^[•*\s]+/, '').trim();
    const dl = DATELINE.exec(s); if (dl) s = s.slice(0, dl.index).trim();
    s = s.replace(/(?<=[a-z]) \d(?= [A-Za-z])/g, '').replace(/(?<=[a-z]) \d$/, '').replace(/(?<=\b[a-z][a-z]+,?)\s+(Guidance|Outlook)\.?$/, '').trim(); // footnote digits, and a section heading glued to the end of a sentence
    if (s.length < 25 || s.length > 420) continue;
    if (!/guidance|outlook for|(fiscal|full[- ]year|20\d\d|its|annual) outlook|expect(s|ed)?\b.*(20\d\d|full[- ]year|fiscal)/i.test(s)) { if (/guidance|outlook/i.test(s0)) dropped++; continue; }
    if (/does not provide|unable to predict|forward-looking statements|cautionary/i.test(s)) continue;
    if (/\bwhich (describes|means|refers)|\bis defined as|\bdefined as\b/i.test(s)) continue; // a definition (a footnote), not guidance
    if (!/guidance|outlook/i.test(s)) { const ys = (s.match(/\b20\d\d\b/g) || []).map(Number); if (!ys.some(y => y >= new Date().getFullYear() - 1)) continue; } // "expects" about a past year is not guidance
    if (/\b20[3-9]\d\b/.test(s)) continue; // a long-range outlook (to 2030, 2050) is not guidance
    const hit = VERB.find(([re]) => re.test(s));
    const q = s.replace(/\s*["\u201C\u201D]$/, '').replace(/^.*\bFor immediate release\s*/i, '').replace(/^EX-99\.\d.*?Document\s+Exhibit 99\.\d\s*/i, '').trim();
    if (!hit || q.length < 25) continue;
    out.push({ class: hit[1], quote: q });
  }
  if (dropped && !out.length) notParsed.push(`${dropped} passage(s) mention guidance or an outlook but none is a complete guidance statement this reader could quote`);
  return out.slice(0, 8);
}

// headline GAAP figures from a side-by-side GAAP / non-GAAP table (MSFT), used to correct a naive first-two-numbers read of the same table
function headlineFromDetail(detail) {
  const pick = re => detail.adjusted.find(r => re.test(r.label) && r.gaap_current != null && r.gaap_prior != null);
  const a = pick(/^(total )?revenue/i), n = pick(/^net (income|earnings)/i), e = pick(/diluted/i);
  const m = {};
  if (a) m.sales = { label: a.label, current: a.gaap_current, prior_year: a.gaap_prior, pct_change: a.pct_gaap };
  if (n) m.net_income = { label: n.label, current: n.gaap_current, prior_year: n.gaap_prior, pct_change: n.pct_gaap };
  if (e) m.eps = { label: e.label, current: e.gaap_current, prior_year: e.gaap_prior, pct_change: e.pct_gaap };
  return m;
}

function parseReleaseDetail(docs) {
  const out = { adjusted: [], growth: [], reconciliation: null, guidance: { tables: [], row_changes: [], statements: [] }, sources: [] };
  for (const d of docs) {
    const rows = Q.tableRows(d.html);
    out.sources.push(d.name || d.url || 'document');
    if (!out.adjusted.length) out.adjusted.push(...adjustedRows(rows)); // the first document that has them is the results table; later schedules repeat YTD figures
    if (!out.growth.length) { const gr = growthRows(rows).filter(r => r.current != null || r.pct_reported != null); if (gr.length >= 3) out.growth.push(...gr); } // first document with the tables: later schedules repeat them for year-to-date
    out.reconciliation = out.reconciliation || reconciliation(rows);
    out.guidance.not_parsed = out.guidance.not_parsed || [];
    out.guidance.tables.push(...guidanceTables(rows, out.guidance.not_parsed));
    out.guidance.row_changes.push(...guidanceRowsPrevVsNew(rows));
    out.guidance.statements.push(...guidanceSentences(Q.strip(d.html), out.guidance.not_parsed));
  }
  // de-duplicate
  const seen = new Set();
  out.guidance.statements = out.guidance.statements.filter(x => (seen.has(x.quote) ? false : seen.add(x.quote)));
  return out;
}

// reported vs adjusted gap and the plain outlook statement, computed from the parsed figures (no judgement)
function summarizeDetail(metrics, detail) {
  const out = { reported_vs_adjusted: [], outlook: null };
  const adjByLabel = re => detail.adjusted.find(r => re.test(r.label) && r.adjusted_current != null);
  const pairs = [['Net income', metrics.net_income, /net (earnings|income)/i, false], ['Diluted EPS', metrics.eps, /eps|per share/i, true]];
  for (const [label, rep, re, isEps] of pairs) {
    const adj = detail.adjusted.find(r => re.test(r.label) && r.adjusted_current != null && (isEps ? /eps|per share/i.test(r.label) : !/per share|eps/i.test(r.label)));
    if (rep && adj && adj.adjusted_current != null) out.reported_vs_adjusted.push({ metric: label, reported: rep.current, adjusted: adj.adjusted_current, gap: Math.round((adj.adjusted_current - rep.current) * 1000) / 1000, adjusted_label: adj.label });
    else if (adj && adj.gaap_current != null) out.reported_vs_adjusted.push({ metric: label, reported: adj.gaap_current, adjusted: adj.adjusted_current, gap: Math.round((adj.adjusted_current - adj.gaap_current) * 1000) / 1000, adjusted_label: adj.label });
  }
  for (const r of detail.adjusted) if (r.gaap_current != null && r.adjusted_current != null && !out.reported_vs_adjusted.some(x => x.metric.toLowerCase().includes(r.label.toLowerCase().slice(0, 6)))) { /* extra rows already covered above */ }
  const classes = [...detail.guidance.tables.map(t => t.change), ...detail.guidance.statements.map(x => x.class)];
  const rc = detail.guidance.row_changes;
  if (classes.length || rc.length) {
    const n = k => classes.filter(c => c === k).length;
    out.outlook = { raised: n('RAISED'), lowered: n('LOWERED'), reiterated: n('REITERATED'), changed: n('CHANGED') + n('UPDATED'), table_items: detail.guidance.tables.length,
      text: detail.guidance.tables.length ? `Guidance table: ${detail.guidance.tables.filter(t => t.change === 'RAISED').length} of ${detail.guidance.tables.length} items raised, ${detail.guidance.tables.filter(t => t.change === 'LOWERED').length} lowered, ${detail.guidance.tables.filter(t => t.change === 'REITERATED').length} unchanged versus ${detail.guidance.tables[0].previous_vintage}.` : (rc.length ? 'Guidance was restated in the release (see the previous vs updated rows).' : 'Guidance language found in the release text (quoted below); no side-by-side guidance table.') };
  }
  return out;
}

module.exports = { DATELINE, summarizeDetail, headlineFromDetail, parseReleaseDetail, adjustedRows, growthRows, reconciliation, guidanceTables, guidanceRowsPrevVsNew, guidanceSentences, parseRange, blocks, num };
