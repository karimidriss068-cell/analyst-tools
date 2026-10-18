'use strict';
// Total debt as PRESENTED on the balance sheet = non-current debt + total current debt.
// Found by checking filings against the 10-K balance sheets (JNJ, PFE, MRK): the old rule (LongTermDebt total + ShortTermBorrowings) double counted
// the current portion for JNJ (+$2.0B) and missed other current borrowings for PFE (-$157M) and MRK (-$289M).
//   current debt : DebtCurrent when tagged (it is the balance-sheet total of current borrowings, current portion of long-term debt included);
//                  if ShortTermBorrowings is within 1% of DebtCurrent it is the balance-sheet row itself and is used (JNJ tags DebtCurrent rounded);
//                  if ShortTermBorrowings exceeds DebtCurrent, DebtCurrent is only a component and the two are added.
//                  without DebtCurrent: current portion of long-term debt + short-term borrowings / commercial paper.
//   non-current  : the non-current long-term-debt tag; else LongTermDebt (which includes the current portion) minus the current portion.
// pick(tags) -> {val, tag, ...} | null for the balance-sheet date in question.
function computeDebt(pick, TAGS) {
  const nc = pick(TAGS.ltDebtNoncurrent), dc = pick(['DebtCurrent']), cur = pick(TAGS.ltDebtCurrent.filter(t => t !== 'DebtCurrent')), stb = pick(TAGS.stBorrow), total = pick(TAGS.ltDebt);
  const comps = {};
  let current = 0, ref = null;
  const add = (c, v) => { comps[c.tag] = v == null ? c.val : v; ref = ref || c; };
  if (dc) {
    if (stb && stb.val >= dc.val * 0.99 && stb.val <= dc.val * 1.001) { current = stb.val; add(stb); }
    else if (stb && stb.val > dc.val * 1.001) { current = dc.val + stb.val; add(dc); add(stb); }
    else { current = dc.val; add(dc); }
  } else {
    if (cur) { current += cur.val; add(cur); }
    if (stb) { current += stb.val; add(stb); }
  }
  let noncurrent = 0;
  if (nc) { noncurrent = nc.val; add(nc); }
  else if (total) { noncurrent = total.val - (dc ? Math.min(dc.val, total.val) : cur ? cur.val : 0); add(total, noncurrent); }
  const found = !!(ref);
  return { debt: current + noncurrent, found, comps, ref, current, noncurrent };
}

// Debt exactly as the balance sheet presents it: the sum of the debt concepts on the face of the 10-K balance sheet (lib/memo/ixstatement.js faceDebt),
// valued at any balance-sheet date. If the balance sheet shows NO current-debt line but the debt note tags a current portion (AMZN: current portion is
// inside "accrued expenses"), that current portion is added and labelled. Notes-level subtotals (CVX DebtCurrent 10,918, mostly reclassified to
// long-term) are NOT added because they are not presented as current debt.
function computeDebtFace(pick, face, end = null) {
  const comps = {}; let debt = 0, ref = null, missing = [];
  // several face rows can carry the same concept (CAT: "Machinery, Power & Energy" and "Financial Products" under one heading, both
  // LongTermDebtCurrent with different dimensions). Facts hold the consolidated value once; without it the row values are summed.
  const byConcept = new Map();
  for (const it of face.items) { if (!byConcept.has(it.concept)) byConcept.set(it.concept, []); byConcept.get(it.concept).push(it); }
  for (const [concept, its] of byConcept) {
    const c = pick([concept]);
    if (c) { if (comps[c.tag] === undefined) { comps[c.tag] = c.val; debt += c.val; ref = ref || c; } continue; }
    // issuer-specific or dimension-only concepts are not in the us-gaap companyfacts: at the 10-K balance-sheet date the face values are the figure
    if (end && face.end === end) { const v = its.reduce((a, b) => a + b.value, 0); comps[concept + ' (10-K balance sheet)'] = v; debt += v; ref = ref || { tag: concept, val: v, accn: null, form: '10-K' }; }
    else missing.push(concept);
  }
  let note = null;
  if (!face.has_current_line && !face.items.some(i => i.includes_current)) {
    const cur = pick(['LongTermDebtCurrent']);
    if (cur && comps.LongTermDebtCurrent === undefined) { comps[cur.tag] = cur.val; debt += cur.val; ref = ref || cur; note = 'current portion of long-term debt taken from the debt note: the balance sheet shows no current-debt line (it sits inside other current liabilities)'; }
  }
  return { debt, found: !!ref, comps, ref, missing, note, face: true };
}

module.exports = { computeDebt, computeDebtFace };
