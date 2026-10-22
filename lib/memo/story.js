'use strict';
// Opening summary: what is going well, what is getting worse, the key debate.
//  * every number is computed by code from sourced figures (nothing is typed in);
//  * each item carries a tag: FACT (reported/derived from filings), ESTIMATE (model output on stated assumptions), OPINION (only ever from AI prose);
//  * optional AI prose is validated: each sentence needs a tag and citations that exist, and every number must match the register or a cited passage.
const N = require('./narrative');
const { parseNumbers, checkNumber } = N;
const F = require('./fmt');

const TAGS = ['FACT', 'ESTIMATE', 'OPINION'];
const pct = (x, d = 1) => (x * 100).toFixed(d) + '%';
const sgn = (x, d = 1) => (x >= 0 ? '+' : '') + (x * 100).toFixed(d) + '%';
const METRIC_LABEL = { netIncome: 'net income', pretax: 'pre-tax income', operatingIncome: 'operating income', revenue: 'revenue', ocf: 'operating cash flow', capex: 'capital expenditure', rd: 'R&D expense', dividends: 'dividends paid', buybacks: 'share repurchases' };
const bn = v => (v < 0 ? '-' : '') + (Math.abs(v) >= 1e9 ? '$' + (Math.abs(v) / 1e9).toFixed(1) + 'B' : '$' + (Math.abs(v) / 1e6).toFixed(0) + 'M');

// Latest-quarter GAAP move (diluted EPS, else net income) of 10% or more, with its cause: the largest item in the issuer's own
// "net earnings as reported -> adjusted" reconciliation. Used only when the release row agrees with the 10-Q XBRL (no MISMATCH) and the
// reconciliation adds up as printed; otherwise nothing is said (the quarter section of the memo still shows the raw table).
function quarterLine(q, num) {
  if (!q || q.suppressed || !q.source) return null;
  const rows = q.vs_prior_year || [];
  const bad = r => (r.xbrl_check && r.xbrl_check.status === 'MISMATCH') || (r.current_check && r.current_check.status === 'MISMATCH');
  const eps = rows.find(r => r.key === 'eps' && r.current != null && r.prior), ni = rows.find(r => r.key === 'net_income' && r.current != null && r.prior);
  const row = eps || ni;
  if (!row || bad(row)) return null;
  const chg = row.change_pct_computed != null ? row.change_pct_computed : (row.current - row.prior) / Math.abs(row.prior);
  if (!(Math.abs(chg) >= 0.10)) return null;
  const isEps = row === eps, label = q.quarter_label || 'latest quarter';
  const fmtRow = v => (isEps ? '$' + v.toFixed(2) : bn(v));
  const acc = (row.xbrl_check && row.xbrl_check.accn) || null;
  const numbers = [num(`GAAP ${isEps ? 'diluted EPS' : 'net income'} ${label}`, row.current, fmtRow(row.current), acc, isEps ? 'USD/shares' : 'USD'), num(`GAAP ${isEps ? 'diluted EPS' : 'net income'} prior year`, row.prior, fmtRow(row.prior), acc, isEps ? 'USD/shares' : 'USD'), num('Change', chg, sgn(chg), acc, 'ratio')];
  let cause = '';
  const rc = q.detail && q.detail.reconciliation;
  if (rc && rc.check && rc.check.ok && rc.items && rc.items.length) {
    const top = rc.items.slice().sort((a, b) => Math.abs(b.value) - Math.abs(a.value))[0];
    const total = rc.items.reduce((a, x) => a + Math.abs(x.value), 0);
    if (top && total > 0 && Math.abs(top.value) / total >= 0.25) {
      const m = Math.abs(top.value);
      cause = ` The largest reconciling item between GAAP and adjusted net earnings in the company's own table is "${top.label}", ${m >= 1000 ? '$' + (m / 1000).toFixed(1) + 'B' : '$' + Math.round(m) + 'M'}.`;
      numbers.push(num(`Reconciling item: ${top.label}`, top.value, '$' + Math.round(top.value).toLocaleString('en-US') + 'M', acc, 'USD millions'));
    }
  }
  return { dir: chg, item: { tag: 'FACT', kind: 'quarter_gaap', rule: 'latest-quarter GAAP EPS (else net income) change >= 10% vs prior year', text: `${label} GAAP ${isEps ? 'diluted EPS' : 'net income'} ${fmtRow(row.current)} vs ${fmtRow(row.prior)} a year earlier (${sgn(chg)}).${cause}`, numbers, weight: 1 } };
}

function buildStory(memo) {
  const fin = memo.data && memo.data.fin, moat = memo.data && memo.data.moat, dec = memo.decision, rk = memo.data && memo.data.rk;
  const well = [], worse = [], debate = [], checkData = [];
  const seg = moat && moat.segments;
  const sAcc = seg && seg.source ? seg.source.accn : null;
  const num = (label, value, display, accn, unit) => ({ label, value, display, accn: accn || null, unit: unit || null });

  // ---- segment / area / product movers (reported figures)
  if (seg && seg.groups && sAcc) {
    const areas = (seg.groups.area || []).concat(!seg.groups.area ? (seg.groups.segment || []) : []);
    const fy = String(seg.fy_end).slice(0, 4);
    for (const r of areas) {
      if (r.growth == null || r.share == null) continue;
      const name = (r.segment ? r.segment + ' / ' : '') + r.label;
      const n = [num(`${name} revenue FY${fy}`, r.current, bn(r.current), sAcc, 'USD'), num(`${name} revenue prior year`, r.prior, bn(r.prior), sAcc, 'USD'), num(`${name} growth`, r.growth, sgn(r.growth), sAcc, 'ratio')];
      if (r.growth >= 0.10 && r.share >= 0.05) well.push({ tag: 'FACT', kind: 'area_growth', rule: 'area growth >= 10% and share >= 5%', text: `${name}: revenue ${bn(r.current)}, ${sgn(r.growth)} vs prior year, ${pct(r.share)} of revenue${r.growth >= 0.15 ? require('./acquired').acquiredNote(moat, seg.fy_end, { kind: seg.groups.area ? 'area' : 'segment', label: r.label, segment: r.segment || null }) : ''}.`, numbers: n, weight: r.growth * r.share });
      else if (r.growth <= -0.05 && r.share >= 0.03) worse.push({ tag: 'FACT', kind: 'area_decline', rule: 'area growth <= -5% and share >= 3%', text: `${name}: revenue ${bn(r.current)}, ${sgn(r.growth)} vs prior year, ${pct(r.share)} of revenue${r.growth >= 0.15 ? require('./acquired').acquiredNote(moat, seg.fy_end, { kind: seg.groups.area ? 'area' : 'segment', label: r.label, segment: r.segment || null }) : ''}.`, numbers: n, weight: -r.growth * r.share });
    }
    for (const r of (seg.groups.product || [])) {
      if (r.growth == null || r.share == null) continue;
      const n = [num(`${r.label} revenue FY${fy}`, r.current, bn(r.current), sAcc, 'USD'), num(`${r.label} growth`, r.growth, sgn(r.growth), sAcc, 'ratio')];
      if (r.growth >= 0.20 && r.share >= 0.02) well.push({ tag: 'FACT', kind: 'product_growth', rule: 'product growth >= 20% and share >= 2%', text: `${r.label}${(r.area || r.segment) ? ' (' + (r.area || r.segment) + ')' : ''}: revenue ${bn(r.current)}, ${sgn(r.growth)}, ${pct(r.share)} of revenue.`, numbers: n, weight: r.growth * r.share });
      else if (r.growth <= -0.15 && r.share >= 0.02) worse.push({ tag: 'FACT', kind: 'product_decline', rule: 'product growth <= -15% and share >= 2%', text: `${r.label}${(r.area || r.segment) ? ' (' + (r.area || r.segment) + ')' : ''}: revenue ${bn(r.current)}, ${sgn(r.growth)}, ${pct(r.share)} of revenue.`, numbers: n, weight: -r.growth * r.share });
    }
  }

  // ---- consolidated trend and margins
  const y0 = fin && fin.years && fin.years[0], y1 = fin && fin.years && fin.years[1];
  if (y0 && y1 && y0.revenue && y1.revenue && y0.operatingIncome && y1.operatingIncome && y0.revenue.v > 0 && y1.revenue.v > 0) {
    const m0 = y0.operatingIncome.v / y0.revenue.v, m1 = y1.operatingIncome.v / y1.revenue.v, d = m0 - m1;
    const der = (y0.operatingIncome.derived || y1.operatingIncome.derived) ? ' (operating income derived from pre-tax income and non-operating lines)' : '';
    const n = [num(`Operating margin FY${y0.fy}`, m0, pct(m0), y0.operatingIncome.accn, 'ratio'), num(`Operating margin FY${y1.fy}`, m1, pct(m1), y1.operatingIncome.accn, 'ratio')];
    if (d >= 0.01) well.push({ tag: 'FACT', kind: 'margin_up', rule: 'operating margin up >= 1pp', text: `Operating margin ${pct(m0)} in FY${y0.fy} vs ${pct(m1)} in FY${y1.fy} (${(d * 100).toFixed(1)}pp wider)${der}.`, numbers: n, weight: d });
    else if (d <= -0.01) worse.push({ tag: 'FACT', kind: 'margin_down', rule: 'operating margin down >= 1pp', text: `Operating margin ${pct(m0)} in FY${y0.fy} vs ${pct(m1)} in FY${y1.fy} (${(-d * 100).toFixed(1)}pp narrower)${der}.`, numbers: n, weight: -d });
  }

  // ---- cash returns, balance sheet, share count (decision numbers)
  const r0 = dec && dec.rows && dec.rows[0];
  if (r0 && r0.fcf && r0.dividends && r0.payout_fcf) {
    const cover = r0.fcf.v / r0.dividends.v;
    const n = [num(`Free cash flow FY${r0.fy}`, r0.fcf.v, bn(r0.fcf.v), r0.fcf.accn, 'USD'), num(`Dividends paid FY${r0.fy}`, r0.dividends.v, bn(r0.dividends.v), r0.dividends.accn, 'USD')];
    if (cover >= 1.5) well.push({ tag: 'FACT', kind: 'dividend_cover', rule: 'FCF / dividends >= 1.5x', text: `Free cash flow of ${bn(r0.fcf.v)} covered dividends of ${bn(r0.dividends.v)} ${cover.toFixed(1)} times in FY${r0.fy}.`, numbers: n, weight: 0.01 });
  }
  if (r0 && r0.shareholder_return_fcf && r0.shareholder_return_fcf.v > 0.9) {
    worse.push({ tag: 'FACT', kind: 'payout_high', rule: '(dividends + buybacks) / FCF > 90%', text: `Dividends and buybacks used ${pct(r0.shareholder_return_fcf.v, 0)} of free cash flow in FY${r0.fy}${r0.shareholder_return_fcf.v > 1 ? ', more than the year\'s free cash flow' : ''}.`, numbers: [num('(Dividends + buybacks) / FCF', r0.shareholder_return_fcf.v, pct(r0.shareholder_return_fcf.v, 0), r0.dividends.accn, 'ratio')], weight: 0.02 });
  }
  const tr = dec && dec.trends;
  if (tr && tr.share_count && tr.share_count.pct <= -0.02 && !((fin && fin.basis && fin.basis.restated_years) || []).some(fy => fy >= tr.share_count.from_fy && fy <= tr.share_count.to_fy)) well.push({ tag: 'FACT', kind: 'shares_down', rule: 'diluted shares down >= 2% over the window', text: `Diluted share count ${sgn(tr.share_count.pct)} between FY${tr.share_count.from_fy} and FY${tr.share_count.to_fy}.`, numbers: [num('Diluted share count change', tr.share_count.pct, sgn(tr.share_count.pct), r0 && r0.diluted_shares && r0.diluted_shares.accn, 'ratio')], weight: 0.01 });
  if (tr && tr.net_debt && r0 && r0.net_debt && tr.net_debt.change > 0 && !(fin && fin.financial) && r0.net_debt.v > 0) worse.push({ tag: 'FACT', kind: 'net_debt_up', rule: 'net debt higher than at the start of the window', text: `Net debt rose by ${bn(tr.net_debt.change)} between FY${tr.net_debt.from_fy} and FY${tr.net_debt.to_fy} to ${bn(r0.net_debt.v)}.`, numbers: [num('Net debt change', tr.net_debt.change, bn(tr.net_debt.change), r0.net_debt.accn, 'USD'), num(`Net debt FY${r0.fy}`, r0.net_debt.v, bn(r0.net_debt.v), r0.net_debt.accn, 'USD')], weight: 0.01 });
  if (r0 && r0.roic_spread && dec.cost_of_capital && r0.roic_spread.v > 0.03) well.push({ tag: 'ESTIMATE', kind: 'roic_spread', rule: 'ROIC - cost of capital > 3pp', text: `ROIC of ${pct(r0.roic.v)} vs a ${dec.cost_of_capital.basis === 'user' ? 'cost of capital you set' : 'PLACEHOLDER cost of capital'} of ${pct(dec.cost_of_capital.value)} (spread ${(r0.roic_spread.v * 100).toFixed(1)}pp).`, numbers: [num(`ROIC FY${r0.fy}`, r0.roic.v, pct(r0.roic.v), r0.roic.accn, 'ratio'), num('Cost of capital', dec.cost_of_capital.value, pct(dec.cost_of_capital.value), null, 'ratio')], weight: 0.005 });


  // ---- latest quarter: GAAP change and its cause, read from the company's own reconciliation (release exhibit)
  const ql = quarterLine(memo.quarter, num);
  if (ql) (ql.dir < 0 ? worse : well).push(ql.item);

  // ---- data-quality cautions raised by the plausibility checks (shown with the other negatives)
  for (const f of (fin && fin.plausibility) || []) {
    if (f.severity !== 'review' || f.fy !== (y0 && y0.fy)) continue;
    checkData.push({ tag: 'FACT', kind: 'data_review', rule: 'plausibility review flag', text: `Check before relying on ${METRIC_LABEL[f.metric] || f.metric} FY${f.fy}: ${f.reason}`, numbers: [num(`${f.metric} FY${f.fy}`, f.value, String(Math.round(f.value / 1e6)) + 'M', null, 'USD')], weight: 0.0001 });
  }
  for (const f of ((rk && rk.flags) || []).filter(x => x.triggered).slice(0, 2)) worse.push({ tag: 'FACT', kind: 'risk_flag', rule: 'risk module flag', text: f.text, numbers: [num('Risk flag score', f.score, String(f.score), null, null)], weight: 0.001 });

  // ---- key debate (computed tensions)
  const rs = memo.reverse_summary;
  if (rs && rs.available && fin && fin.growth && fin.growth.revenueCagr != null && (rs.impliedGrowth != null || rs.mode === 'range')) {
    const cagrNum = num('Revenue CAGR', fin.growth.revenueCagr, pct(fin.growth.revenueCagr), (y0 && y0.revenue && y0.revenue.accn) || null, 'ratio');
    if (rs.mode === 'range') debate.push({ tag: 'ESTIMATE', kind: 'implied_vs_history', rule: 'reverse DCF growth range vs revenue CAGR', text: `The share price implies ${pct(rs.impliedGrowthLow)} to ${pct(rs.impliedGrowthHigh)} annual growth for years 1-5 depending on the discount rate (no discount rate is chosen for you), against a ${pct(fin.growth.revenueCagr)} revenue CAGR over the last ${fin.growth.revenueCagrYears} fiscal years: where in that range you think the discount rate sits decides whether the gap is large.`, numbers: [num('Implied growth, lowest in range', rs.impliedGrowthLow, pct(rs.impliedGrowthLow), null, 'ratio'), num('Implied growth, highest in range', rs.impliedGrowthHigh, pct(rs.impliedGrowthHigh), null, 'ratio'), cagrNum] });
    else debate.push({ tag: 'ESTIMATE', kind: 'implied_vs_history', rule: 'reverse DCF growth vs revenue CAGR', text: `The share price implies ${pct(rs.impliedGrowth)} annual growth for years 1-5 at your WACC and terminal growth, against a ${pct(fin.growth.revenueCagr)} revenue CAGR over the last ${fin.growth.revenueCagrYears} fiscal years.`, numbers: [num('Implied growth, years 1-5', rs.impliedGrowth, pct(rs.impliedGrowth), null, 'ratio'), cagrNum] });
  }
  // concentration of growth: how much of the total change the two largest contributors explain (computed from the contribution table)
  const cc = moat && moat.drivers && moat.drivers.contributions;
  if (cc && cc.top_contributors.length >= 2 && cc.total_change > 0) {
    const [a1, a2] = cc.top_contributors;
    const part = a1.change + a2.change;
    const gname = r => r.label;
    debate.push({ tag: 'FACT', kind: 'growth_concentration', rule: 'two largest contributors vs total change', text: `${gname(a1)} and ${gname(a2)} added ${bn(part)} of the ${bn(cc.total_change)} total revenue increase (${pct(part / cc.total_change, 0)}); the largest decliner was ${cc.top_detractors.length ? gname(cc.top_detractors[0]) + ' (' + bn(cc.top_detractors[0].change) + ')' : 'none'}.`, numbers: [num(`${gname(a1)} change`, a1.change, bn(a1.change), sAcc, 'USD'), num(`${gname(a2)} change`, a2.change, bn(a2.change), sAcc, 'USD'), num('Total revenue change', cc.total_change, bn(cc.total_change), sAcc, 'USD')] });
  }
  const up = well.filter(x => /area_growth|product_growth/.test(x.kind)).sort((a, b) => b.weight - a.weight)[0];
  const down = worse.filter(x => /area_decline|product_decline/.test(x.kind)).sort((a, b) => b.weight - a.weight)[0];
  const gOf = it => it.numbers.find(n => /growth/.test(n.label));
  if (up && down) debate.push({ tag: 'FACT', kind: 'mix_tension', rule: 'largest riser vs largest decliner', text: `Can the growth in ${up.text.split(':')[0]} keep outrunning the decline in ${down.text.split(':')[0]}? (${gOf(up).display} vs ${gOf(down).display} last year.)`, numbers: [gOf(up), gOf(down)] });
  if (r0 && r0.shareholder_return_fcf && r0.fcf) debate.push({ tag: 'FACT', kind: 'cash_return', rule: 'cash returned vs generated', text: `Shareholders received ${bn((r0.dividends ? r0.dividends.v : 0) + (r0.buybacks ? r0.buybacks.v : 0))} in FY${r0.fy} against ${bn(r0.fcf.v)} of free cash flow.`, numbers: [num('Free cash flow', r0.fcf.v, bn(r0.fcf.v), r0.fcf.accn, 'USD'), num('(Dividends + buybacks) / FCF', r0.shareholder_return_fcf.v, pct(r0.shareholder_return_fcf.v, 0), r0.fcf.accn, 'ratio')] });

  const top = (a, n) => a.sort((x, y) => (y.weight || 0) - (x.weight || 0)).slice(0, n).map(({ weight, ...r }) => r);
  return { going_well: top(well, 5), getting_worse: top(worse, 5), key_debate: debate.slice(0, 3), check_data: top(checkData, 3), basis: 'RULE-BASED: every figure is computed from sourced filing data; tags show whether a line is a reported FACT or a model ESTIMATE. No opinion is expressed.', tags: TAGS };
}

// ------------------------------- optional AI prose ---------------------------------
function buildProsePrompt(memo, story, passages, figures) {
  const ent = (memo && memo.entity) || { name: 'the company', ticker: '' };
  const pb = passages.map(p => `[${p.id}] ${p.label}: "${String(p.text).slice(0, 900)}"`).join('\n') || '(none)';
  const fb = figures.map(f => `[${f.id}] ${f.label}: ${f.display}`).join('\n') || '(none)';
  const sb = [...story.going_well.map(x => 'WELL ' + x.tag + ': ' + x.text), ...story.getting_worse.map(x => 'WORSE ' + x.tag + ': ' + x.text), ...story.key_debate.map(x => 'DEBATE ' + x.tag + ': ' + x.text)].join('\n');
  return `You are writing a short opening summary for an equity research memo on ${ent.name} (${ent.ticker}).

FILING PASSAGES (verbatim):
${pb}

FIGURES (the ONLY numbers you may use):
${fb}

COMPUTED FINDINGS (already verified by code; you may restate them):
${sb}

Rules, non-negotiable:
1. Return ONLY a JSON array of sentences: [{"text": "...", "tag": "FACT|ESTIMATE|OPINION", "cites": ["P1","N2"]}].
2. FACT = something stated in a filing or computed from reported figures. ESTIMATE = a model output or projection on stated assumptions. OPINION = your judgement; use sparingly and never as a recommendation or valuation label.
3. Every sentence must cite at least one passage [P#] or figure [N#] that supports it. Sentences without a valid citation are discarded.
4. Do NOT invent numbers. Any number must appear in the FIGURES list or in a cited passage, otherwise the sentence is discarded.
5. 4 to 8 sentences. Third person, no filler.`;
}

function validateProse(arr, { passages = [], figures = [] }) {
  const kept = [], dropped = [];
  const pids = new Set(passages.map(p => p.id)), fids = new Set(figures.map(f => f.id));
  const nums = figures.map(f => ({ key: f.id, label: f.label, display: f.display, value: f.value, unit: f.unit, status: 'SOURCED' }));
  for (const s of Array.isArray(arr) ? arr : []) {
    const text = s && typeof s.text === 'string' ? s.text.trim() : '';
    if (!text) { dropped.push({ text: '', reason: 'empty sentence' }); continue; }
    if (!TAGS.includes(s.tag)) { dropped.push({ text, reason: `missing or invalid tag "${s.tag}" (must be FACT, ESTIMATE or OPINION)` }); continue; }
    const cites = Array.isArray(s.cites) ? s.cites : [];
    if (!cites.length) { dropped.push({ text, reason: 'no citation: every sentence must cite a passage or figure' }); continue; }
    const bad = cites.filter(c => !pids.has(c) && !fids.has(c));
    if (bad.length) { dropped.push({ text, reason: `unknown citation ${bad.join(', ')}` }); continue; }
    const cited = passages.filter(p => cites.includes(p.id));
    let badNum = null;
    for (const p of parseNumbers(text)) { const c = checkNumber(p, nums, cited.length ? cited : passages); if (!c.ok) { badNum = p.raw; break; } }
    if (badNum) { dropped.push({ text, reason: `number ${badNum} is not in the figure register or the cited passages` }); continue; }
    kept.push({ text, tag: s.tag, cites });
  }
  return { kept, dropped };
}

module.exports = { buildStory, buildProsePrompt, validateProse, TAGS };
