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

const LABELS = {
  sales: /^(reported )?(net )?(sales|revenues?)( to customers)?$|^total (net )?(sales|revenues?)$/i,
  net_income: /^net (earnings|income)( attributable to [\w .,&]+)?$/i,
  eps: /^(eps \(diluted\)|diluted (eps|earnings per (common )?share)|earnings per (common )?share.*diluted)$/i,
};

function parseRelease(html) {
  const text = strip(html);
  const rows = tableRows(html);
  const out = { headline: null, quarter_label: null, units: null, metrics: { sales: null, net_income: null, eps: null } };
  const h = /Johnson[^.]{0,80}reports[^.]*|[A-Z][\w&.,' -]{2,60} (?:reports|announces)[^.]{0,120}(?:quarter|results)[^.]{0,60}/.exec(text);
  const q = /\b(first|second|third|fourth)[- ]quarter(?: and (?:full[- ]year|year[- ]end|fiscal))?[^.]{0,20}?(20\d\d)|\bQ([1-4])[ -]?(20\d\d)|\b(20\d\d)[ -]?Q([1-4])/i.exec(text);
  if (q) out.quarter_label = q[1] ? `${q[1].toLowerCase()}-quarter ${q[2]}` : q[3] ? `Q${q[3]} ${q[4]}` : `Q${q[6]} ${q[5]}`;
  if (h) out.headline = h[0].trim().slice(0, 200);
  const u = /\$\s*in\s*(millions|thousands|billions)/i.exec(text);
  if (u) out.units = 'USD ' + u[1].toLowerCase();
  for (const row of rows) {
    if (row.length < 3) continue;
    const label = row[0].replace(/\*+$/, '').trim();
    for (const [k, re] of Object.entries(LABELS)) {
      if (out.metrics[k] || !re.test(label)) continue;
      const nums = row.slice(1).map(num).filter(x => x !== null);
      if (nums.length >= 2) out.metrics[k] = { label: row[0], current: nums[0], prior_year: nums[1], pct_change: nums.length > 2 ? nums[2] : null };
    }
  }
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

function buildPanel({ release, filing, filings, dataEnd, lastQuarter, facts, exhibitUrl }) {
  const scale = release.units === 'USD millions' ? 1e6 : release.units === 'USD thousands' ? 1e3 : release.units === 'USD billions' ? 1e9 : null;
  // newest periodic report on file: the release is "newer" only if it was filed after it
  const periodic = (filings || []).filter(f => /^10-[KQ]/.test(f.form)).sort((a, b) => (a.filed < b.filed ? 1 : -1))[0] || null;
  const newer = !!(filing && periodic && filing.filed > periodic.filed) || !!(filing && !periodic);
  const banner = newer ? `Newer results exist: the ${release.quarter_label || 'latest quarter'} earnings release was filed on ${filing.filed} (8-K ${filing.accession}), after the latest periodic report (${periodic ? periodic.form + ' filed ' + periodic.filed : 'none found'}). The financial statements, LTM figures, ratios and valuation in this memo use data only through ${dataEnd || 'n/a'} and do not include this quarter.` : null;
  const items = [['sales', 'Sales / revenue', 'revenue'], ['net_income', 'Net income', 'netIncome'], ['eps', 'Diluted EPS', 'eps']];
  const money = k => (k === 'eps' ? 1 : scale);
  const vsLast = [], vsPY = [];
  const py = lastQuarter && facts ? null : null;
  for (const [key, label, fk] of items) {
    const m = release.metrics[key];
    if (!m || (key !== 'eps' && !scale)) continue;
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
  return {
    quarter_label: release.quarter_label, headline: release.headline, newer_than_data: newer, banner, units: release.units,
    vs_last_quarter: vsLast, vs_prior_year: vsPY,
    release_metrics: release.metrics,
    note: 'Figures are read from the earnings-release table (company-reported, GAAP rows only). Not audited; the 10-Q will supersede them. Sequential change compares the release with the last 10-Q quarter from XBRL.',
    source: { kind: 'sec', accn: filing && filing.accession, form: '8-K', filed: filing && filing.filed, url: exhibitUrl || (filing && filing.url) || null, label: 'Earnings release (8-K Item 2.02, Exhibit 99.1)' },
  };
}

module.exports = { parseRelease, findExhibit, lastQuarterFromFacts, priorYearQuarter, buildPanel, tableRows, strip };
