'use strict';
// One consistent latest-quarter basis.
// The 10-Q-based LTM figures end at the last 10-Q. When a newer earnings release (8-K Item 2.02) exists, LTM revenue, net income and diluted EPS are
// rolled forward ONE quarter from the release:
//     LTM now = LTM at the 10-Q  +  this quarter (release)  -  the same quarter a year earlier (release's comparative)
// A metric is rolled only when (1) the release is for the quarter right after the 10-Q's, (2) the release's current and prior-year figures were read,
// and (3) the prior-year figure was checked against the 10-Q XBRL (xbrl_check MATCH, so the right row and the right units were read).
// Everything else stays on the 10-Q date and is listed with the reason. A missing quarter is never estimated.
const DAY = 864e5;
const iso = ms => new Date(ms).toISOString().slice(0, 10);
const t = s => Date.parse(String(s).slice(0, 10) + 'T00:00:00Z');

// Quarter end that follows `end`: month-end to month-end for calendar-style quarters, otherwise +91 days (52/53-week fiscal calendars such as JNJ's).
function nextQuarterEnd(end) {
  const d = new Date(t(end)), isMonthEnd = new Date(d.getTime() + DAY).getUTCDate() === 1;
  if (isMonthEnd) { const e = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 4, 0)); return iso(e.getTime()); }
  return iso(d.getTime() + 91 * DAY);
}
// "quarter ended September 27, 2026" or "three months ended ..." in the release text, when stated
function statedQuarterEnd(text) {
  const m = /(?:quarter|three months|13 weeks|period)\s+ended\s+([A-Z][a-z]+\.? \d{1,2}, ?20\d\d)/i.exec(String(text || ''));
  if (!m) return null;
  const d = Date.parse(m[1].replace(/\./, '') + ' UTC');
  return Number.isFinite(d) ? iso(d) : null;
}

const METRICS = [
  { key: 'revenue', row: 'sales', label: 'revenue' },
  { key: 'netIncome', row: 'net_income', label: 'net income' },
  { key: 'eps', row: 'eps', label: 'diluted EPS' },
];
const KEPT = [
  { key: 'ebitda', label: 'EBITDA', needs: 'operating income and depreciation & amortization', test: /depreciation/i },
  { key: 'fcf', label: 'free cash flow', needs: 'operating cash flow and capital expenditure for the quarter', test: /(net cash (flows? )?(provided by|from|used in)? ?operating activities|additions to property|purchases? of property)/i },
  { key: 'netDebt', label: 'net debt', needs: 'cash and debt on a balance sheet at the quarter end', test: /(cash and cash equivalents|long-term debt|loans and notes payable|total debt)/i },
];

// ltm: fin.ltm (cells); panel: the latest-quarter panel; labels: first-column labels of every table row in the release exhibits; text: release text
function rollForward({ ltm, panel, labels = [], text = '' }) {
  const info = { rolled: [], kept: [], status: 'NOT_NEEDED', reason: null, quarter_label: panel && panel.quarter_label || null, from: null, to: null, source: null };
  if (!ltm || !panel) { info.status = 'NO_RELEASE'; info.reason = 'no earnings release was read'; return { ltm, info }; }
  const base = ltm.revenue || ltm.netIncome;
  if (!base || !base.periodEnd) { info.status = 'NO_LTM'; info.reason = 'no LTM figure to roll'; return { ltm, info }; }
  info.from = base.periodEnd; info.source = panel.source;
  if (!panel.newer_than_data || panel.same_quarter_as_10q) { info.reason = 'the latest 10-Q already covers the quarter in the latest release'; return { ltm, info }; }
  if (panel.suppressed) { info.status = 'NOT_ROLLED'; info.reason = 'the release figures failed their cross-check with the filed XBRL and were suppressed: ' + panel.suppressed.reason; return keepAll({ ltm, info, base, labels }); }
  const stated = statedQuarterEnd(text), derived = nextQuarterEnd(base.periodEnd);
  const end = stated || derived;
  const gap = Math.round((t(end) - t(base.periodEnd)) / DAY);
  if (gap < 80 || gap > 100) { info.status = 'NOT_ROLLED'; info.reason = `the release's quarter (${panel.quarter_label || 'unlabelled'}, ending ${end}) is not the quarter right after the 10-Q's (${base.periodEnd})`; return keepAll({ ltm, info, base, labels }); }
  info.to = end; info.to_basis = stated ? 'stated in the release' : 'the quarter after the 10-Q period end (the release states no date)';
  const out = { ...ltm };
  const filed = panel.source && panel.source.filed, accn = panel.source && panel.source.accn;
  for (const m of METRICS) {
    const old = ltm[m.key], row = (panel.vs_prior_year || []).find(r => r.key === m.row);
    if (!old || old.v == null) { info.kept.push({ metric: m.label, as_of: null, why: 'no LTM figure from the 10-Q to roll' }); continue; }
    if (!row || row.current == null || row.prior == null) { info.kept.push({ metric: m.label, as_of: old.periodEnd, why: 'the release does not give both this quarter and the same quarter a year earlier' }); continue; }
    if (!row.xbrl_check || row.xbrl_check.status !== 'MATCH') { info.kept.push({ metric: m.label, as_of: old.periodEnd, why: `the release's prior-year figure was not confirmed by the 10-Q XBRL (${row.xbrl_check ? row.xbrl_check.status : 'not checked'}), so it is not used` }); continue; }
    // the year-ago quarter that was confirmed in the XBRL must be the quarter one year before the new one (a skipped quarter would fail here)
    const yago = row.xbrl_check.period_end && Math.abs((t(end) - 364 * DAY) - t(row.xbrl_check.period_end)) <= 20 * DAY;
    if (!yago) { info.kept.push({ metric: m.label, as_of: old.periodEnd, why: `the confirmed prior-year quarter (${row.xbrl_check.period_end || 'no date'}) is not the quarter one year before ${end}` }); continue; }
    const v = m.key === 'eps' ? Math.round((old.v + row.current - row.prior) * 100) / 100 : old.v + row.current - row.prior; // EPS is reported to the cent
    out[m.key] = {
      ...old, v, tag: `${old.tag}+8-K`, ltm: true, rolled: true, periodEnd: end, form: '8-K', filed, accn,
      basis: `LTM to ${old.periodEnd} (${old.basis}) + ${panel.quarter_label || 'latest quarter'} from the 8-K earnings release filed ${filed} - the same quarter a year earlier from the same release`,
      formula: `LTM to ${old.periodEnd} + ${m.label} for ${panel.quarter_label || 'the new quarter'} - ${m.label} for the same quarter a year earlier`,
      base: { v: old.v, periodEnd: old.periodEnd, accn: old.accn, form: old.form, filed: old.filed, tag: old.tag },
      parts: { quarter_now: row.current, quarter_prior_year: row.prior, prior_year_check: { status: row.xbrl_check.status, accn: row.xbrl_check.accn, form: row.xbrl_check.form, period_end: row.xbrl_check.period_end } },
      growthAsOf: old.periodEnd,
    };
    info.rolled.push({ metric: m.label, key: m.key, from: old.v, to: v, as_of: end, delta: row.current - row.prior });
  }
  if (!info.rolled.length) { info.status = 'NOT_ROLLED'; info.reason = 'none of revenue, net income or EPS could be rolled (see the reasons below)'; return { ltm, info };
  }
  info.status = 'ROLLED';
  return keepAll({ ltm: out, info, base, labels });
}

// the metrics that need statements a release does not carry stay on the 10-Q date, with the reason
function keepAll({ ltm, info, base, labels }) {
  const has = re => labels.some(l => re.test(l));
  for (const k of KEPT) {
    const present = has(k.test);
    info.kept.push({ metric: k.label, as_of: (ltm[k.key] && ltm[k.key].periodEnd) || base.periodEnd, why: present ? `the release shows related lines, but ${k.needs} could not be read reliably for the quarter (cash-flow lines are usually year-to-date), so nothing is rolled` : `the release does not contain ${k.needs}` });
  }
  return { ltm, info };
}

module.exports = { rollForward, nextQuarterEnd, statedQuarterEnd, METRICS, KEPT };
