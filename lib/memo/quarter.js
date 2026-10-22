'use strict';
// Latest-quarter panel from the newest earnings release (8-K Item 2.02, exhibit 99.1).
// Figures are read from the release's own table; a figure not found is null. Comparisons use the filing's numbers and the 10-Q XBRL; nothing is estimated.
const { series, days, near, addDays } = require('../xbrl');

const ENT = { '&nbsp;': ' ', '&#160;': ' ', '&amp;': '&', '&#38;': '&', '&#8211;': '-', '&#8212;': '-', '&#8217;': "'", '&#8220;': '"', '&#8221;': '"', '&#8226;': '*', '&#58;': ':', '&#59;': ';', '&#64;': '@', '&#36;': '$', '&#37;': '%', '&lt;': '<', '&gt;': '>' };
const dec = s => String(s).replace(/&#?\w+;/g, m => (m in ENT ? ENT[m] : (/^&#(\d+);$/.test(m) ? String.fromCharCode(Number(RegExp.$1)) : m)));
const strip = s => dec(String(s).replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function tableRows(html) {
  return (String(html).match(/<tr[\s\S]*?<\/tr>/gi) || []).map(tr => (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map(strip).filter(x => x && x !== '$' && x !== '%'));
}
function num(s) {
  const t = String(s).replace(/[$,\s]/g, '');
  const m = /^(\()?(-?\d+(?:\.\d+)?)\)?$/.exec(t);
  if (!m) return null;
  return (m[1] ? -1 : 1) * Number(m[2]);
}

// Label patterns for the headline rows of a release table. Footnote markers ("(1)", "1", "*") are stripped before matching.
// Lower priority number wins when a table has several candidates (attributable-to-parent beats consolidated).
const LABELS = {
  sales: [
    [0, /^(reported )?(net )?(operating )?(sales|revenues?)( to customers)?$/i],
    [0, /^total (net )?(operating )?(sales|revenues?)$/i],
    [1, /^total (net )?revenues?,? net of interest expense$/i],
    [1, /^(managed |total )?net revenues?$/i],
    [1, /^total revenues? and other income$/i],
    [2, /^rental revenues?$/i],
    [2, /^sales and other operating revenues?$/i],
  ],
  net_income: [
    [0, /^net (earnings|income)(\/\(loss\)| \(loss\))? attributable to (?!noncontrolling)[\w .,&'()\-]+$/i],
    [0, /^net (earnings|income)( \(loss\)|\/\(loss\))?$/i],
    [1, /^consolidated net (earnings|income)$/i],
    [2, /^net (earnings|income)(\/\(loss\)| \(loss\))? including noncontrolling interests$/i],
  ],
  eps: [
    [0, /^(eps \(diluted\)|diluted (eps|earnings per (common )?share|net income per (common )?share|net earnings per (common )?share)|earnings per (common )?share.*diluted|net (income|earnings) per (common )?share.*diluted|diluted net (income|earnings) per (common )?share)$/i],
    [0, /^earnings per (common )?share\s*-?\s*assuming dilution(\s*\(u\.s\. dollars\))?$/i],
    [1, /^diluted$/i], // a bare "Diluted" row: accepted only when the figures carry decimals (EPS), not share counts
  ],
};
const stripFootnote = s => String(s).replace(/\s*\(\d{1,2}\)\s*$/, '').replace(/\s+\d{1,2}$/, '').replace(/\*+$/, '').trim();

function parseRelease(html) {
  const text = strip(html);
  const rows = tableRows(html);
  const out = { headline: null, quarter_label: null, units: null, metrics: { sales: null, net_income: null, eps: null } };
  const h = /Johnson[^.]{0,80}reports[^.]*|[A-Z][\w&.,' -]{2,60} (?:reports|announces)[^.]{0,120}(?:quarter|results)[^.]{0,60}/.exec(text);
  const q = /\b(first|second|third|fourth)[- ]quarter(?: and (?:full[- ]year|year[- ]end|fiscal))?[^.]{0,20}?(20\d\d)|\bQ([1-4])[ -]?(20\d\d)|\b(20\d\d)[ -]?Q([1-4])/i.exec(text);
  if (q) out.quarter_label = q[1] ? `${q[1].toLowerCase()}-quarter ${q[2]}` : q[3] ? `Q${q[3]} ${q[4]}` : `Q${q[6]} ${q[5]}`;
  if (h) out.headline = h[0].trim().slice(0, 200);
  // the headline's own quarter wording wins over the first quarter mentioned anywhere (WMT's text names the guidance quarter before its own)
  const hq = h && /\b(first|second|third|fourth)[- ]quarter\b(?:[^.]{0,30}?(20\d\d))?/i.exec(h[0]);
  const ORD = { first: 1, second: 2, third: 3, fourth: 4 }, qNum = q ? (q[1] ? ORD[q[1].toLowerCase()] : Number(q[3] || q[6])) : null;
  if (hq && qNum !== ORD[hq[1].toLowerCase()]) out.quarter_label = `${hq[1].toLowerCase()}-quarter${hq[2] ? ' ' + hq[2] : ''}`;
  const u = /\$\s*in\s*(millions|thousands|billions)|\(\s*(?:\$\s*)?(?:amounts\s+)?in\s+(millions|thousands|billions)\b|\bin\s+(millions|thousands|billions)\s+of\s+(?:u\.?s\.?\s+)?dollars/i.exec(text);
  if (u) out.units = 'USD ' + (u[1] || u[2] || u[3]).toLowerCase();
  const best = {};
  for (const row of rows) {
    if (row.length < 3) continue;
    const label = stripFootnote(row[0]);
    for (const [k, pats] of Object.entries(LABELS)) {
      const hit = pats.find(([, re]) => re.test(label));
      if (!hit) continue;
      const cells = row.slice(1);
      const nums = cells.map(num).filter(x => x !== null);
      if (nums.length < 2) continue;
      if (k === 'eps' && /^diluted$/i.test(label) && !cells.slice(0, 2).every(c => /\./.test(c))) continue; // share counts, not EPS
      const pr = hit[0];
      if (best[k] && best[k].pr <= pr) continue; // first row at the best priority wins
      best[k] = { pr, m: { label: row[0], current: nums[0], prior_year: nums[1], pct_change: nums.length > 2 ? nums[2] : null } };
    }
  }
  for (const k of Object.keys(best)) out.metrics[k] = best[k].m;
  return out;
}

function findExhibit(indexHtml, cik, accn) {
  const rows = String(indexHtml).match(/<tr[\s\S]*?<\/tr>/gi) || [];
  for (const r of rows) {
    if (!/EX-99\.1\b/i.test(r)) continue;
    const m = /href="(\/Archives\/edgar\/data\/[^"]+\.htm)"/i.exec(r);
    if (m) return 'https://www.sec.gov' + m[1];
  }
  return null;
}

const SALES_TAGS = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet', 'RevenueFromContractWithCustomerIncludingAssessedTax'];
const NI_TAGS = ['NetIncomeLoss', 'ProfitLoss'];
const EPS_TAGS = ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted'];
function quarterObs(facts, tags, unit = 'USD') {
  const out = [];
  for (const tag of tags) for (const o of series(facts, tag, unit)) {
    if (!o.start || !/^10-Q/.test(o.form || '')) continue;
    const d = days(o);
    if (d < 80 || d > 100) continue;
    out.push({ ...o, tag });
  }
  return out;
}
function latestBy(obs) { return obs.reduce((a, b) => (!a || b.end > a.end || (b.end === a.end && b.filed > a.filed) ? b : a), null); }
const pickAt = (obs, end) => obs.filter(o => o.end === end).reduce((a, b) => (!a || b.filed > a.filed ? b : a), null);
const cellOf = o => (o ? { v: o.val, tag: o.tag, accn: o.accn, form: o.form, filed: o.filed, start: o.start, end: o.end } : null);

function lastQuarterFromFacts(facts) {
  const s = quarterObs(facts, SALES_TAGS), n = quarterObs(facts, NI_TAGS), e = quarterObs(facts, EPS_TAGS, 'USD/shares');
  const ref = latestBy(s.length ? s : n);
  if (!ref) return null;
  return { end: ref.end, revenue: cellOf(pickAt(s, ref.end)), netIncome: cellOf(pickAt(n, ref.end)), eps: cellOf(pickAt(e, ref.end)) };
}
function priorYearQuarter(facts, end) {
  const t = Date.parse(end + 'T00:00:00Z');
  const find = (tags, unit) => quarterObs(facts, tags, unit).filter(o => Math.abs(Date.parse(o.end + 'T00:00:00Z') - (t - 365 * 86400000)) <= 10 * 86400000).reduce((a, b) => (!a || b.filed > a.filed ? b : a), null);
  return { revenue: cellOf(find(SALES_TAGS)), netIncome: cellOf(find(NI_TAGS)), eps: cellOf(find(EPS_TAGS, 'USD/shares')) };
}

function prevQuarter(facts, end) {
  const t = Date.parse(end + 'T00:00:00Z') - 91 * 86400000;
  const find = (tags, unit) => quarterObs(facts, tags, unit).filter(o => Math.abs(Date.parse(o.end + 'T00:00:00Z') - t) <= 15 * 86400000).reduce((a, b) => (!a || b.filed > a.filed ? b : a), null);
  const rev = find(SALES_TAGS), ni = find(NI_TAGS), eps = find(EPS_TAGS, 'USD/shares');
  const ref = rev || ni;
  return ref ? { end: ref.end, revenue: cellOf(rev), netIncome: cellOf(ni), eps: cellOf(eps) } : null;
}

function buildPanel({ release, filing, filings, dataEnd, lastQuarter: lastQuarter0, facts, exhibitUrl }) {
  // Which quarter does the release describe? Filed within 75 days of the last 10-Q quarter end = that same quarter (the 10-Q came
  // later); then "last quarter" means the one before it. Otherwise the release is the next quarter, about 91 days on.
  const gap0 = filing && filing.filed && lastQuarter0 && lastQuarter0.end ? Math.round((Date.parse(filing.filed + 'T00:00:00Z') - Date.parse(lastQuarter0.end + 'T00:00:00Z')) / 86400000) : null;
  const sameQuarter = gap0 != null && gap0 >= 0 && gap0 <= 75;
  const lastQuarter = sameQuarter && facts ? prevQuarter(facts, lastQuarter0.end) : lastQuarter0;
  const scale = release.units === 'USD millions' ? 1e6 : release.units === 'USD thousands' ? 1e3 : release.units === 'USD billions' ? 1e9 : null;
  // Unit guard: releases mix units (a summary table in millions, statements in thousands) and some state none near the table.
  // Each headline figure is compared with the same line from the last 10-Q (XBRL, dollars). If the stated scale puts it more than 5x away
  // from that, the scale that lands within 0.4x-2.5x is used and the row says so; if none fits, the figure is dropped, never guessed.
  const unitNotes = [], scaleOf = {};
  const lqOf = { sales: lastQuarter && lastQuarter.revenue, net_income: lastQuarter && lastQuarter.netIncome };
  for (const key of ['sales', 'net_income']) {
    const m = release.metrics[key]; if (!m) continue;
    const ref = lqOf[key] && lqOf[key].v;
    const ratio = sc => (ref ? Math.abs(m.current * sc) / Math.abs(ref) : null);
    const lo = key === 'sales' ? 0.4 : 0.1, hi = key === 'sales' ? 2.5 : 10;
    if (scale && (!ref || (ratio(scale) >= 0.2 && ratio(scale) <= 5))) { scaleOf[key] = scale; continue; }
    if (!ref) { scaleOf[key] = null; continue; }
    let fit = [1e6, 1e3, 1e9].find(sc => { const r = ratio(sc); return r >= lo && r <= hi; });
    // A real collapse in earnings (JNJ Q3 2026: $210M against $5.2B a year earlier) is far from last quarter's size at ANY scale, which is not a unit error.
    // When the sales row of the same release fixed its scale and net income is no larger than sales at that scale, the same scale is used; the prior-year
    // quarter check below (against the 10-Q XBRL) then confirms the row and the unit, and a mismatch there suppresses the figures.
    if (!fit && key === 'net_income' && scaleOf.sales && scaleOf.sales !== 'drop' && release.metrics.sales && Math.abs(m.current * scaleOf.sales) <= Math.abs(release.metrics.sales.current * scaleOf.sales)) { fit = scaleOf.sales; unitNotes.push('Net income takes the scale of the sales row of the same release (it is far from last quarter, which is a change in earnings, not a unit error); the prior-year quarter check confirms it.'); }
    if (fit) { scaleOf[key] = fit; unitNotes.push(`${key === 'sales' ? 'Sales' : 'Net income'} unit ${scale ? 'corrected from the stated scale' : 'not stated near the table; set'} to ${fit === 1e9 ? 'billions' : fit === 1e6 ? 'millions' : 'thousands'} because only that scale lands within the range of the last 10-Q quarter.`); }
    else { scaleOf[key] = 'drop'; unitNotes.push(`${key === 'sales' ? 'Sales' : 'Net income'} from the release did not fit the last 10-Q quarter at any unit scale and is not shown.`); }
  }
  // newest periodic report on file: the release is "newer" only if it was filed after it
  const periodic = (filings || []).filter(f => /^10-[KQ]/.test(f.form)).sort((a, b) => (a.filed < b.filed ? 1 : -1))[0] || null;
  const newer = !!(filing && periodic && filing.filed > periodic.filed) || !!(filing && !periodic);
  const banner = newer ? `Newer results exist: the ${release.quarter_label || 'latest quarter'} earnings release was filed on ${filing.filed} (8-K ${filing.accession}), after the latest periodic report (${periodic ? periodic.form + ' filed ' + periodic.filed : 'none found'}). The financial statements, LTM figures, ratios and valuation in this memo use data only through ${dataEnd || 'n/a'} and do not include this quarter.` : null;
  const items = [['sales', 'Sales / revenue', 'revenue'], ['net_income', 'Net income', 'netIncome'], ['eps', 'Diluted EPS', 'eps']];
  const money = k => (k === 'eps' ? 1 : scaleOf[k] !== undefined ? scaleOf[k] : scale);
  const vsLast = [], vsPY = [];
  const py = lastQuarter && facts ? null : null;
  for (const [key, label, fk] of items) {
    const m = release.metrics[key];
    if (!m || (key !== 'eps' && !money(key)) || money(key) === 'drop') continue;
    const cur = m.current * money(key);
    const lq = lastQuarter && lastQuarter[fk];
    if (lq && lq.v != null) vsLast.push({ key, label, current: cur, previous: lq.v, change_pct: lq.v ? cur / lq.v - 1 : null, previous_period_end: lastQuarter.end, previous_source: { accn: lq.accn, form: lq.form, tag: lq.tag } });
    const prior = m.prior_year * money(key);
    const row = { key, label, current: cur, prior, change_pct_reported: m.pct_change, change_pct_computed: prior ? cur / prior - 1 : null, xbrl_check: null };
    vsPY.push(row);
  }
  // prior-year quarter cross-check against the 10-Q XBRL: the quarter one year before the last reported quarter + 91 days
  if (facts && lastQuarter && lastQuarter.end) {
    const approxEnd = addDays(lastQuarter.end, 91 - 365);
    const t = Date.parse(approxEnd + 'T00:00:00Z');
    const f = (tags, unit) => quarterObs(facts, tags, unit).filter(o => Math.abs(Date.parse(o.end + 'T00:00:00Z') - t) <= 20 * 86400000).reduce((a, b) => (!a || b.filed > a.filed ? b : a), null);
    const map = { sales: f(SALES_TAGS), net_income: f(NI_TAGS), eps: f(EPS_TAGS, 'USD/shares') };
    for (const r of vsPY) {
      const o = map[r.key];
      if (!o) { r.xbrl_check = { status: 'NOT_FOUND', detail: 'Prior-year quarter not found in 10-Q XBRL' }; continue; }
      const tol = r.key === 'eps' ? 0.005 : Math.abs(r.prior) * 0.0005 + 1e5;
      r.xbrl_check = { status: Math.abs(o.val - r.prior) <= tol ? 'MATCH' : 'MISMATCH', xbrl_value: o.val, period_end: o.end, accn: o.accn, form: o.form };
    }
  }
  // Some releases print the previous quarter next to the current one (Q2 | Q1 | Q2 last year). If the "prior" column fails the year-ago check
  // but equals the previous quarter in XBRL, say so instead of calling it a year-ago figure.
  if (sameQuarter && lastQuarter) {
    const fk2 = { sales: 'revenue', net_income: 'netIncome', eps: 'eps' };
    for (const r of vsPY) {
      const pq = lastQuarter[fk2[r.key]];
      if (r.xbrl_check && r.xbrl_check.status === 'MISMATCH' && pq && pq.v != null) {
        const tol = r.key === 'eps' ? 0.005 : Math.abs(r.prior) * 0.0005 + 1e5;
        if (Math.abs(pq.v - r.prior) <= tol) { r.prior_is = 'previous_quarter'; r.xbrl_check = { status: 'MATCH', note: 'the prior column is the previous quarter', xbrl_value: pq.v, period_end: lastQuarter.end, accn: pq.accn, form: pq.form }; }
      }
    }
  }
  // same quarter as the newest 10-Q: the release's current figures can be checked directly against that 10-Q's XBRL
  if (sameQuarter && lastQuarter0) {
    const fk = { sales: 'revenue', net_income: 'netIncome', eps: 'eps' };
    for (const r of vsPY) {
      const c = lastQuarter0[fk[r.key]];
      if (!c || c.v == null) { r.current_check = { status: 'NOT_FOUND', detail: 'Current quarter not found in the 10-Q XBRL' }; continue; }
      const tol = r.key === 'eps' ? 0.005 : Math.abs(r.current) * 0.0005 + 1e5;
      r.current_check = { status: Math.abs(c.v - r.current) <= tol ? 'MATCH' : 'MISMATCH', xbrl_value: c.v, period_end: lastQuarter0.end, accn: c.accn, form: c.form };
    }
  }
  // A headline row that disagrees with the 10-Q XBRL means the wrong row (a segment, a different measure) or wrong units was read.
  // Such figures are not shown at all: the panel is reported as an unrecognised layout instead.
  const failed = vsPY.filter(r => r.key !== 'eps' && ((r.xbrl_check && r.xbrl_check.status === 'MISMATCH') || (r.current_check && r.current_check.status === 'MISMATCH')));
  const suppressed = failed.length ? { reason: 'the sales / net income rows read from the release disagree with the 10-Q XBRL for the same period, so they are not shown', rows: failed.map(r => r.key) } : null;
  if (suppressed) { vsPY.length = 0; vsLast.length = 0; }
  return {
    suppressed,
    same_quarter_as_10q: sameQuarter,
    quarter_label: (() => { const pe = (vsPY.find(r => r.current_check && r.current_check.period_end) || {}).current_check; const end = pe ? pe.period_end : null; return release.quarter_label ? release.quarter_label + (end ? ` (quarter ended ${end})` : '') : end ? `quarter ended ${end}` : null; })(), headline: release.headline, newer_than_data: newer, banner, units: release.units,
    vs_last_quarter: vsLast, vs_prior_year: vsPY,
    release_metrics: release.metrics,
    note: 'Figures are read from the earnings-release table (company-reported, GAAP rows only). Not audited; the 10-Q will supersede them. Sequential change compares the release with the last 10-Q quarter from XBRL.' + (unitNotes.length ? ' ' + unitNotes.join(' ') : ''),
    unit_notes: unitNotes,
    source: { kind: 'sec', accn: filing && filing.accession, form: '8-K', filed: filing && filing.filed, url: exhibitUrl || (filing && filing.url) || null, label: 'Earnings release (8-K Item 2.02, Exhibit 99.1)' },
  };
}

module.exports = { parseRelease, findExhibit, lastQuarterFromFacts, priorYearQuarter, buildPanel, tableRows, strip };
