'use strict';
// Quarterly-update diff: compare the new run's snapshot with a previously downloaded snapshot (.json uploaded by the user).
// Covers: metric changes, filing changes, valuation call, assumption changes,
// risk-heading changes (new / modified / removed via fuzzy word-set similarity),
// going-concern state change, business description change, accounting policy change.
const F = require('./fmt');

// ---------------------------------------------------------------------------
// Word-set similarity (Jaccard) for risk heading fuzzy matching.
// Returns 0.0 (no overlap) to 1.0 (identical word sets).
// Stop words are excluded so "Our ability to retain key employees may be
// limited." and "Our ability to attract and retain key employees may be limited."
// scores high rather than being treated as entirely different headings.
// ---------------------------------------------------------------------------
const STOP = new Set('a an the and or but of in to for with on at by from is are was were be been being have has had do does did will would could should may might must our we our its their this that these those such any all as its'.split(' '));
function wordSet(s) {
  return new Set(
    String(s).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 1 && !STOP.has(w))
  );
}
function wordSimilarity(a, b) {
  const A = wordSet(a), B = wordSet(b);
  if (!A.size && !B.size) return 1;
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

// Classify risk headings into same / modified / new / removed.
// "modified" = same risk with different wording (similarity >= MODIFY_THRESHOLD).
const MODIFY_THRESHOLD = 0.45;
function classifyRiskHeadings(priorList, curList) {
  const same = [], modified = [], added = [], removed = [];
  const matchedPrior = new Set(), matchedCur = new Set();

  // First pass: find exact matches
  for (let i = 0; i < priorList.length; i++) {
    for (let j = 0; j < curList.length; j++) {
      if (!matchedCur.has(j) && priorList[i] === curList[j]) {
        same.push(curList[j]);
        matchedPrior.add(i);
        matchedCur.add(j);
        break;
      }
    }
  }

  // Second pass: fuzzy match unmatched pairs
  const unmatched_prior = priorList.filter((_, i) => !matchedPrior.has(i));
  const unmatched_cur = curList.filter((_, j) => !matchedCur.has(j));

  const usedCur = new Set();
  for (const p of unmatched_prior) {
    let bestScore = 0, bestCur = null;
    for (const c of unmatched_cur) {
      if (usedCur.has(c)) continue;
      const score = wordSimilarity(p, c);
      if (score > bestScore) { bestScore = score; bestCur = c; }
    }
    if (bestScore >= MODIFY_THRESHOLD && bestCur) {
      modified.push({ prior: p, now: bestCur, similarity: parseFloat(bestScore.toFixed(2)) });
      usedCur.add(bestCur);
    } else {
      removed.push(p);
    }
  }

  for (const c of unmatched_cur) {
    if (!usedCur.has(c)) added.push(c);
  }

  return { same_count: same.length, modified, added, removed };
}
const METRICS = [
  ['price', 'Share price', 'px'], ['market_cap_m', 'Market cap', 'usdm'], ['ev_m', 'Enterprise value', 'usdm'], ['revenue_ltm_m', 'Revenue (LTM)', 'usdm'], ['revenue_growth', 'Revenue growth YoY', 'pct'],
  ['gross_margin', 'Gross margin', 'pct'], ['op_margin', 'Operating margin', 'pct'], ['ebitda_margin', 'EBITDA margin', 'pct'], ['net_margin', 'Net margin', 'pct'], ['fcf_ltm_m', 'Free cash flow (LTM)', 'usdm'], ['fcf_margin', 'FCF margin', 'pct'],
  ['net_income_ltm_m', 'Net income (LTM)', 'usdm'], ['eps_ltm', 'Diluted EPS (LTM)', 'px'], ['ev_ebitda', 'EV / EBITDA', 'x'], ['pe', 'P/E', 'x'], ['ev_rev', 'EV / Revenue', 'x2'], ['p_fcf', 'P / FCF', 'x'], ['fcf_yield', 'FCF yield', 'pct'], ['pb', 'Price / book', 'x2'], ['roe', 'ROE', 'pct'],
  ['net_debt_m', 'Net debt', 'usdm'], ['shares_m', 'Shares outstanding (m)', 'n1'], ['peer_median_ev_ebitda', 'Peer median EV/EBITDA', 'x'], ['peer_median_pe', 'Peer median P/E', 'x'],
  ['dcf_bear', 'DCF bear / share', 'px'], ['dcf_base', 'DCF base / share', 'px'], ['dcf_bull', 'DCF bull / share', 'px'], ['dcf_weighted', 'DCF weighted / share', 'px'], ['reverse_dcf_growth', 'Reverse-DCF implied growth', 'pct'], ['form4_filings_12m', 'Form 4 filings (12m)', 'n0'],
];
const fmt = { px: F.px, usdm: F.usdm, pct: x => F.pct(x), x: x => F.mult(x), x2: x => F.mult(x, 2), n1: x => (F.isNum(x) ? F.n1(x) : F.NA), n0: x => (F.isNum(x) ? F.n0(x) : F.NA) };

function diffSnapshots(prior, cur) {
  if (!prior || prior.schema !== 'analyst-tools-snapshot/1') return { ok: false, reason: 'Uploaded file is not an Analyst Tools snapshot (schema analyst-tools-snapshot/1).' };
  if (prior.ticker !== cur.ticker) return { ok: false, reason: `Snapshot is for ${prior.ticker}, this run is ${cur.ticker}.` };
  const rows = [];
  for (const [k, label, f] of METRICS) {
    const a = prior.metrics && prior.metrics[k], b = cur.metrics[k];
    const isPct = f === 'pct';
    let delta = null, deltaTxt = 'n/a';
    if (F.isNum(a) && F.isNum(b)) {
      if (isPct) { delta = b - a; deltaTxt = (delta >= 0 ? '+' : '') + (delta * 100).toFixed(1) + 'pp'; }
      else if (a !== 0) { delta = b / a - 1; deltaTxt = F.pctS(delta); }
    }
    if (a == null && b == null) continue;
    rows.push({ key: k, label, prior: a == null ? 'n/a' : fmt[f](a), now: b == null ? 'n/a' : fmt[f](b), delta, deltaTxt, changed: F.isNum(delta) ? Math.abs(delta) > 1e-9 : (a == null) !== (b == null) });
  }
  const { same_count, modified: modified_risks, added: new_risks, removed: removed_risks } =
    classifyRiskHeadings(prior.risk_headings || [], cur.risk_headings || []);

  // Going-concern state change (null = field not present in old snapshot — don't flag)
  let going_concern_change = null;
  if (prior.going_concern_found != null && cur.going_concern_found != null &&
      prior.going_concern_found !== cur.going_concern_found) {
    going_concern_change = { prior: prior.going_concern_found, now: cur.going_concern_found };
  }

  // Business description head change
  const business_changed =
    prior.business_text_head != null && cur.business_text_head != null &&
    prior.business_text_head !== cur.business_text_head
      ? { prior: prior.business_text_head.slice(0, 120), now: cur.business_text_head.slice(0, 120) }
      : null;

  // Accounting policies head change
  const accounting_changed =
    prior.accounting_policies_head != null && cur.accounting_policies_head != null &&
    prior.accounting_policies_head !== cur.accounting_policies_head
      ? { prior: prior.accounting_policies_head.slice(0, 120), now: cur.accounting_policies_head.slice(0, 120) }
      : null;

  const filings = [];
  if (prior.latest_10k && cur.latest_10k && prior.latest_10k.accession !== cur.latest_10k.accession) filings.push(`New 10-K: ${cur.latest_10k.accession} filed ${cur.latest_10k.filed} (prior run: ${prior.latest_10k.accession} filed ${prior.latest_10k.filed})`);
  if (prior.latest_10q && cur.latest_10q && prior.latest_10q.accession !== cur.latest_10q.accession) filings.push(`New 10-Q: ${cur.latest_10q.accession} filed ${cur.latest_10q.filed} (prior run: ${prior.latest_10q.accession} filed ${prior.latest_10q.filed})`);
  if (!filings.length) filings.push('No new 10-K / 10-Q since the prior run.');
  const callChange = prior.metrics && prior.metrics.valuation_call !== cur.metrics.valuation_call ? { prior: prior.metrics.valuation_call, now: cur.metrics.valuation_call } : null;
  const assume = [];
  for (const k of ['bear', 'base', 'bull']) for (const f of ['growth', 'wacc', 'tg', 'prob']) {
    const a = prior.assumptions && prior.assumptions[k] && prior.assumptions[k][f], b = cur.assumptions[k][f];
    if (F.isNum(a) && F.isNum(b) && Math.abs(a - b) > 1e-9) assume.push(`${k} ${f}: ${F.pct(a)} -> ${F.pct(b)}`);
  }
  return {
    ok: true, prior_as_of: prior.as_of, now_as_of: cur.as_of,
    rows, changed: rows.filter(r => r.changed).length,
    risk_headings: { same_count, modified: modified_risks, added: new_risks, removed: removed_risks },
    // legacy fields kept for backward compatibility with existing docmodel rendering
    new_risks, removed_risks,
    going_concern_change, business_changed, accounting_changed,
    filings, call_change: callChange, assumption_changes: assume,
  };
}
module.exports = { diffSnapshots, METRICS, wordSimilarity, classifyRiskHeadings };
