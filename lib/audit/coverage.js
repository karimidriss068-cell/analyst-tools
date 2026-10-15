'use strict';
// Coverage: every metric ends in exactly one state: FOUND (tag, value, accession), DERIVED (formula + inputs), or NOT_AVAILABLE with a reason code.
//   NOT_APPLICABLE_SECTOR : the metric is not meaningful for this kind of company (banks/insurers: revenue, EBITDA, FCF ...)
//   DATA_LAG              : a newer periodic report exists on EDGAR than the XBRL data in use
//   NOT_TAGGED            : the filer tags the item in older years or tags a related line, but not this metric for the latest year
//   NOT_DISCLOSED         : no XBRL element for the item exists in any filing; the company does not appear to report it
const { buildFin } = require('../memo/fin');
const X = require('../xbrl');
const R = require('../registry/metrics');
const ST = require('./statements');
// optional items: where the filing's own statements would show them (used to tell NOT_DISCLOSED from NOT_TAGGED when the 10-K html is available)
const STATEMENT_ROW = { buybacks: ['cashflow', /^(?!.*(debt|notes?|bonds?|borrowings|securities))(.*repurchase|.*purchases? of (common|treasury)|.*treasury stock)/i], dividends: ['cashflow', /dividend/i], sbc: ['cashflow', /share-based|stock-based|stock compensation|equity compensation/i], rd: ['income', /research and development/i], grossProfit: ['income', /^gross (profit|margin)/i] };

const REASONS = ['NOT_TAGGED', 'NOT_APPLICABLE_SECTOR', 'DATA_LAG', 'NOT_DISCLOSED'];
// key, label, registry key (for history lookup), optional (a company may legitimately not report it), sector-NA for financials
const METRICS = [
  ['revenue', 'Revenue', 'revenue', false, true], ['grossProfit', 'Gross profit', 'gross', true, true], ['operatingIncome', 'Operating income', 'operatingIncome', false, true],
  ['da', 'Depreciation & amortization', 'da', false, true], ['ebitda', 'EBITDA', null, false, true], ['netIncome', 'Net income', 'netIncome', false, false],
  ['eps', 'Diluted EPS', 'epsDiluted', false, false], ['ocf', 'Operating cash flow', 'ocf', false, true], ['capex', 'Capital expenditure', 'capex', false, true],
  ['fcf', 'Free cash flow', null, false, true], ['rd', 'R&D expense', 'rdTotal', true, true], ['sbc', 'Share-based compensation', 'sbc', true, false],
  ['dividends', 'Dividends paid (cash flow)', 'dividends', true, false], ['dps', 'Dividends per share', 'dps', true, false], ['buybacks', 'Share repurchases', 'buybacks', true, false],
  ['debt', 'Total debt', null, true, true], ['cash', 'Cash & short-term investments', null, false, false], ['assets', 'Total assets', 'assets', false, false],
  ['equity', "Shareholders' equity", 'equity', false, false], ['dilShares', 'Diluted shares (weighted)', 'dilShares', false, false],
];

function everTagged(facts, regKey) {
  if (!regKey) return { any: false, latestEnd: null, tag: null };
  const m = R.metric(regKey);
  const ns = (facts.facts || {})[m.namespace || 'us-gaap'] || {};
  let latest = null, tag = null;
  const keys = regKey === 'rdTotal' ? [...m.tags, 'ResearchAndDevelopmentExpense'] : m.tags;
  for (const t of keys) {
    const u = ns[t] && ns[t].units && ns[t].units[m.unit];
    if (!u || !u.length) continue;
    const e = u.reduce((a, o) => (o.end > a ? o.end : a), '');
    if (!latest || e > latest) { latest = e; tag = t; }
  }
  let lastVal = null;
  if (latest && tag) { const u = ns[tag].units[m.unit].filter(o => o.end === latest && o.start); if (u.length) lastVal = u[u.length - 1].val; }
  return { any: !!latest, latestEnd: latest, tag, lastVal };
}

function buildCoverage({ facts, sub, ticker, html }) {
  const stmts = html ? ST.findStatements(html).statements : null;
  const fin = buildFin(facts, sub, 5);
  const y = fin.years[0] || null;
  const financial = fin.financial;
  const rows = [];
  const periodics = (sub.filings && sub.filings.recent ? sub.filings.recent.form.map((f, i) => ({ f, rd: sub.filings.recent.reportDate[i], filed: sub.filings.recent.filingDate[i] })) : []).filter(x => /^10-[KQ]/.test(x.f));
  const newestPeriod = periodics.map(x => x.rd).filter(Boolean).sort().pop() || null;
  const ltmEnd = fin.ltm && (fin.ltm.revenue || fin.ltm.netIncome) ? (fin.ltm.revenue || fin.ltm.netIncome).periodEnd : (y ? y.end : null);
  const lag = newestPeriod && ltmEnd && Date.parse(newestPeriod) - Date.parse(ltmEnd) > 20 * 864e5;

  const cellOf = key => {
    if (!y) return null;
    switch (key) {
      case 'eps': return y.eps; case 'debt': return y.bal && y.bal.debt; case 'cash': return y.bal && y.bal.cash;
      case 'assets': return y.bal && y.bal.assets; case 'equity': return y.bal && y.bal.equity; case 'dilShares': return y.dilShares;
      default: return y[key] || null;
    }
  };
  for (const [key, label, regKey, optional, sectorNA] of METRICS) {
    const row = { key, label, period: y ? `FY ended ${y.end}` : 'n/a' };
    const c = cellOf(key);
    if (financial && sectorNA && !(key === 'debt')) {
      row.state = 'NOT_AVAILABLE'; row.reason = 'NOT_APPLICABLE_SECTOR'; row.detail = `Financial company (SIC ${fin.sic}): ${label.toLowerCase()} is not meaningful; the memo shows P/E, P/B, ROE and ROA instead.`;
    } else if (c && c.v != null) {
      if (c.derived) { row.state = 'DERIVED'; row.value = c.v; row.formula = c.formula; row.components = (c.components || []).map(x => `${x.sign}${x.label} (${x.tag})`); row.accn = c.accn; }
      else if (key === 'ebitda' || key === 'fcf') { row.state = 'DERIVED'; row.value = c.v; row.formula = key === 'ebitda' ? 'operating income + depreciation & amortization' : 'operating cash flow - capital expenditure'; row.components = String(c.tag).split(/[+-]/); row.accn = c.accn; }
      else { row.state = 'FOUND'; row.value = c.v; row.tag = c.tag; row.accn = c.accn; row.form = c.form; row.filed = c.filed; }
    } else {
      const h = everTagged(facts, regKey);
      row.state = 'NOT_AVAILABLE';
      if (lag && newestPeriod && String(row.key).startsWith('ltm.')) { row.reason = 'DATA_LAG'; row.detail = `A ${periodics.find(p => p.rd === newestPeriod).f} for the period ended ${newestPeriod} exists on EDGAR but the XBRL facts in use run only to ${ltmEnd}.`; }
      else if (h.any && h.latestEnd && y && h.latestEnd < y.end) { row.reason = 'NOT_TAGGED'; row.detail = `Tagged as ${h.tag} only through ${h.latestEnd}${h.lastVal === 0 ? ' (last reported value 0)' : ''}; not tagged for the fiscal year ended ${y.end}${h.lastVal === 0 ? ' - consistent with no activity, but the filing was not read for this item' : ''}.`; }
      else if (!h.any && optional) { row.reason = 'NOT_DISCLOSED'; row.detail = `No XBRL element for ${label.toLowerCase()} exists in any filing of this company; it does not appear to report this item.`; }
      else if (['ebitda', 'fcf', 'debt', 'cash'].includes(key)) { row.reason = optional ? 'NOT_DISCLOSED' : 'NOT_TAGGED'; row.detail = `Inputs for ${label.toLowerCase()} (${key === 'ebitda' ? 'operating income and D&A' : key === 'fcf' ? 'operating cash flow and capex' : 'balance-sheet debt / cash tags'}) are not both available.`; }
      else { row.reason = 'NOT_TAGGED'; row.detail = h.any ? `Latest tagged period ${h.latestEnd} (${h.tag}) does not cover the latest fiscal year.` : `No recognised XBRL tag for ${label.toLowerCase()} in any filing (looked at ${regKey ? R.metric(regKey).tags.join(', ') : 'derived inputs'}).`; }
    }
    // 10-K html available: a NOT_TAGGED optional item whose row is absent from the statement is simply not reported (NOT_DISCLOSED)
    if (stmts && row.state === 'NOT_AVAILABLE' && ['NOT_TAGGED', 'NOT_DISCLOSED'].includes(row.reason) && STATEMENT_ROW[key]) {
      const [kind, re] = STATEMENT_ROW[key];
      const hit = stmts[kind] ? ST.readRow(stmts[kind], [re]) : null;
      // Only the PRIMARY statement is consulted: notes and equity tables contain look-alike rows ("R&D tax credits", "treasury stock, at cost")
      // that are not the metric, so a row found elsewhere is never used to claim the item is disclosed.
      if (!hit) { row.reason = 'NOT_DISCLOSED'; row.detail = row.detail.replace(/ - consistent with no activity, but the filing was not read for this item/, '') + ` The primary 10-K ${kind === 'cashflow' ? 'cash-flow' : 'income'} statement has no such row (notes were not searched), so it is treated as not disclosed.`; }
      else { row.reason = 'NOT_TAGGED'; row.detail = `${label} appears on the 10-K ${kind === 'cashflow' ? 'cash-flow' : 'income'} statement as "${String(hit.label).slice(0, 80)}" (${hit.value}) but no standard XBRL element carries it.`; }
    }
    // R&D: some filers state the amount only in prose (e.g. KO) - then it is disclosed but not tagged
    if (html && key === 'rd' && row.state === 'NOT_AVAILABLE' && row.reason === 'NOT_DISCLOSED') {
      const txt = html.replace(/<[^>]+>/g, ' ').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ');
      const m = /research and development[^.]{0,220}?\$\s*([\d.,]+)\s*(million|billion)/i.exec(txt);
      if (m) { row.reason = 'NOT_TAGGED'; row.detail = `The 10-K text states R&D of $${m[1]} ${m[2]} ("${m[0].slice(0, 130)}...") but no XBRL element tags it.`; }
    }
    rows.push(row);
  }
  // LTM block
  const L = fin.ltm || {};
  for (const [key, label] of [['revenue', 'Revenue (LTM)'], ['operatingIncome', 'Operating income (LTM)'], ['netIncome', 'Net income (LTM)'], ['fcf', 'Free cash flow (LTM)'], ['ebitda', 'EBITDA (LTM)']]) {
    const c = L[key];
    const row = { key: 'ltm.' + key, label, period: c ? c.basis : 'n/a' };
    if (financial && key !== 'netIncome') { row.state = 'NOT_AVAILABLE'; row.reason = 'NOT_APPLICABLE_SECTOR'; row.detail = 'Financial company.'; }
    else if (c) { row.state = c.derived || key === 'fcf' || key === 'ebitda' ? 'DERIVED' : 'FOUND'; row.value = c.v; row.tag = c.tag; row.formula = c.formula || (key === 'fcf' ? 'OCF - capex' : key === 'ebitda' ? 'operating income + D&A' : null); row.accn = c.accn; row.ltm = !!c.ltm; }
    else {
      row.state = 'NOT_AVAILABLE';
      const fy = rows.find(r => r.key === key);
      // the LTM figure is missing because the fiscal-year figure is (inherit that reason); only otherwise can a newer 10-Q (data lag) explain it
      row.reason = fy && fy.state === 'NOT_AVAILABLE' ? fy.reason : lag ? 'DATA_LAG' : 'NOT_TAGGED';
      row.detail = (fy && fy.state === 'NOT_AVAILABLE' ? 'Fiscal-year figure is not available: ' + fy.detail.slice(0, 160) : fin.why[key]) || 'LTM could not be built from FY + YTD facts.';
    }
    rows.push(row);
  }
  const counts = { FOUND: 0, DERIVED: 0, NOT_AVAILABLE: 0 };
  const byReason = {};
  for (const r of rows) { counts[r.state]++; if (r.reason) byReason[r.reason] = (byReason[r.reason] || 0) + 1; }
  return { ticker, name: sub.name, sic: fin.sic, financial, fy_end: y ? y.end : null, ltm_end: ltmEnd, newest_period_on_edgar: newestPeriod, rows, counts, by_reason: byReason, silent_gaps: rows.filter(r => r.state === 'NOT_AVAILABLE' && !REASONS.includes(r.reason)).length };
}

const fmtV = r => (r.value == null ? '' : Math.abs(r.value) >= 1e5 ? (r.value / 1e6).toLocaleString('en-US', { maximumFractionDigits: 0 }) + 'm' : String(r.value));
function toMarkdown(cov) {
  const L = [`### ${cov.ticker} — ${cov.name} (SIC ${cov.sic || 'n/a'}${cov.financial ? ', financial' : ''})`, `FY ended ${cov.fy_end}; LTM to ${cov.ltm_end}; newest period on EDGAR ${cov.newest_period_on_edgar}. FOUND ${cov.counts.FOUND} · DERIVED ${cov.counts.DERIVED} · NOT AVAILABLE ${cov.counts.NOT_AVAILABLE}${Object.keys(cov.by_reason).length ? ' (' + Object.entries(cov.by_reason).map(([k, v]) => k + ' ' + v).join(', ') + ')' : ''}; silent gaps ${cov.silent_gaps}.`, '', '| Metric | State | Value | Source / reason |', '|---|---|---|---|'];
  for (const r of cov.rows) L.push(`| ${r.label} | ${r.state === 'NOT_AVAILABLE' ? 'NOT AVAILABLE · ' + r.reason : r.state} | ${fmtV(r)} | ${r.state === 'FOUND' ? `${r.tag} · ${r.accn}` : r.state === 'DERIVED' ? `${r.formula} · ${r.accn || ''}` : r.detail} |`);
  return L.join('\n');
}

module.exports = { buildCoverage, toMarkdown, REASONS, METRICS };
