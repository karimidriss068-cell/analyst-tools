'use strict';
// Derived figures for issuers that do not tag a standard line item (e.g. JNJ stopped tagging OperatingIncomeLoss after FY2014).
// Every derived value carries `derived: true`, a plain-text `formula`, the components with their tags/accessions, and a cross-check
// against an independent bottom-up build when the inputs exist. Nothing is estimated: if a required component is missing, the result is null.
const M = x => (x / 1e6).toLocaleString('en-US', { maximumFractionDigits: 0 });

// parts: { pretax, intExp, intInc, other, nonop, rev, cogs, sga, rd, iprd, restr } -> cell|null (cell: {v, tag, accn, form, filed, end})
function deriveOperatingIncome(p, end) {
  const mk = (v, formula, comps) => {
    const ref = p.pretax;
    return { v, tag: 'derived', derived: true, end, accn: ref.accn, form: ref.form, filed: ref.filed, formula, components: comps.filter(Boolean).map(c => ({ label: c.label, v: c.cell.v, tag: c.cell.tag, accn: c.cell.accn, sign: c.sign })) };
  };
  if (!p.pretax) return null;
  let r = null;
  // Preferred: pre-tax income less the issuer's own TOTAL non-operating line (it already nets interest, other items, equity income ...).
  if (p.nonop) {
    const v = p.pretax.v - p.nonop.v;
    r = mk(v, `Operating income (derived) = pretax income - total non-operating income (expense), net = ${M(p.pretax.v)} - (${M(p.nonop.v)}) = ${M(v)} USD m`, [{ label: 'Pre-tax income', cell: p.pretax, sign: '+' }, { label: 'Non-operating income (expense), net', cell: p.nonop, sign: '-' }]);
  } else if (p.intExp) {
    const comps = [{ label: 'Pre-tax income', cell: p.pretax, sign: '+' }, { label: 'Interest expense', cell: p.intExp, sign: '+' }];
    let v = p.pretax.v + p.intExp.v;
    if (p.intInc) { v -= p.intInc.v; comps.push({ label: 'Interest income', cell: p.intInc, sign: '-' }); }
    if (p.other) { v -= p.other.v; comps.push({ label: 'Other non-operating income (expense), net', cell: p.other, sign: '-' }); }
    const parts = ['pretax income', '+ interest expense'];
    if (p.intInc) parts.push('- interest income');
    if (p.other) parts.push('- other non-operating income (expense), net');
    r = mk(v, `Operating income (derived) = ${parts.join(' ')} = ${M(p.pretax.v)} + ${M(p.intExp.v)}${p.intInc ? ' - ' + M(p.intInc.v) : ''}${p.other ? ' - (' + M(p.other.v) + ')' : ''} = ${M(v)} USD m`, comps);
    if (!p.intInc || !p.other) r.caveat = 'Not every non-operating line was found in XBRL' + (!p.intInc ? ' (interest income)' : '') + (!p.other ? ' (other income/expense)' : '') + '; treat as approximate.';
  }
  if (!r) return null;
  // independent bottom-up check: revenue - COGS - SG&A - R&D (+ in-process R&D, restructuring when tagged)
  if (p.rev && p.cogs && p.sga && p.rd) {
    const bu = p.rev.v - p.cogs.v - p.sga.v - p.rd.v - (p.iprd ? p.iprd.v : 0) - (p.restr ? p.restr.v : 0);
    const diff = Math.abs(bu - r.v) / Math.max(1, Math.abs(r.v));
    r.crossCheck = { bottomUp: bu, diffPct: diff, ok: diff <= 0.01, formula: `revenue - COGS - SG&A - R&D${p.iprd ? ' - in-process R&D' : ''}${p.restr ? ' - restructuring' : ''} = ${M(bu)} USD m` };
  } else r.crossCheck = null;
  return r;
}


// LTM derived operating income: every component must be on the same period basis as pre-tax income, else the latest fiscal year is used.
// get(tags) -> {v, annual, periodEnd, fyEnd, ltm, tag, accn, form, filed} | null ; tagSets = { pretax, intExp, intInc, other, nonop }
function deriveLtmOperatingIncome(get, tagSets, years) {
  const raw = { pretax: get(tagSets.pretax), intExp: get(tagSets.intExp), intInc: get(tagSets.intInc), other: get(tagSets.other), nonop: get(tagSets.nonop) };
  const pt = raw.pretax;
  if (!pt) return null;
  // when the issuer's total non-operating line exists it is the only component needed (matches deriveOperatingIncome's preference)
  if (raw.nonop) { raw.intExp = null; raw.intInc = null; raw.other = null; }
  const sameBasis = Object.values(raw).every(c => !c || (c.periodEnd === pt.periodEnd && c.ltm === pt.ltm));
  const useLtm = sameBasis && pt.ltm;
  const sameFy = Object.values(raw).every(c => !c || c.fyEnd === pt.fyEnd);
  if (!useLtm && !sameFy) return null;
  const cellOf = c => (c ? { v: useLtm ? c.v : c.annual, tag: c.tag, accn: c.accn, form: c.form, filed: c.filed, end: useLtm ? c.periodEnd : c.fyEnd } : null);
  const end = useLtm ? pt.periodEnd : pt.fyEnd;
  const d = deriveOperatingIncome({ pretax: cellOf(raw.pretax), intExp: cellOf(raw.intExp), intInc: cellOf(raw.intInc), other: cellOf(raw.other), nonop: cellOf(raw.nonop) }, end);
  if (!d) return null;
  const y0 = (years || []).find(y => y.end === pt.fyEnd);
  return { v: d.v, tag: 'derived', derived: true, formula: d.formula, components: d.components, caveat: d.caveat || null, ltm: useLtm, periodEnd: end, fyEnd: pt.fyEnd, annual: y0 && y0.operatingIncome ? y0.operatingIncome.v : d.v,
    basis: (useLtm ? `LTM to ${end}` : `Latest fiscal year ended ${pt.fyEnd}`) + ' (derived from pre-tax income and non-operating lines)', form: pt.form, filed: pt.filed, accn: pt.accn, growth: null, growthBasis: null, parts: [] };
}

// Face-of-statement derivation: pre-tax income less the non-operating items the issuer PRESENTS on its income statement (see ixstatement.js).
// p = { pretax: cell, items: [{ cell, kind: 'income'|'expense', label }] } ; every item must have a value for the period (else null -> caller falls back).
function deriveFromFace(p, end) {
  if (!p.pretax || !p.items.length || p.items.some(i => !i.cell)) return null;
  const net = p.items.reduce((sum, i) => sum + (i.kind === 'income' ? i.cell.v : -i.cell.v), 0);
  const v = p.pretax.v - net;
  const lbl = p.items.map(i => i.label || i.cell.tag).join('; ');
  return { v, tag: 'derived', derived: true, face: true, end, accn: p.pretax.accn, form: p.pretax.form, filed: p.pretax.filed,
    formula: `Operating income (derived) = pretax income - non-operating items presented on the income statement (${lbl}) = ${M(p.pretax.v)} - (${M(net)}) = ${M(v)} USD m`,
    components: [{ label: 'Pre-tax income', v: p.pretax.v, tag: p.pretax.tag, accn: p.pretax.accn, sign: '+' }, ...p.items.map(i => ({ label: i.label || i.cell.tag, v: i.cell.v, tag: i.cell.tag, accn: i.cell.accn, sign: i.kind === 'income' ? '-' : '+' }))],
    crossCheck: null };
}

// get(tags) as in deriveLtmOperatingIncome; items: [{ tag, kind, label }]; pretaxTags: registry pretax chain
function deriveLtmFromFace(get, pretaxTags, items, years) {
  const pt = get(pretaxTags);
  if (!pt) return null;
  const its = items.map(i => ({ ...i, raw: get([i.tag]) }));
  if (its.some(i => !i.raw)) return null;
  const all = [pt, ...its.map(i => i.raw)];
  const sameBasis = all.every(c => c.periodEnd === pt.periodEnd && c.ltm === pt.ltm);
  const sameFy = all.every(c => c.fyEnd === pt.fyEnd);
  const useLtm = sameBasis && pt.ltm;
  if (!useLtm && !sameFy) return null;
  const cellOf = c => ({ v: useLtm ? c.v : c.annual, tag: c.tag, accn: c.accn, form: c.form, filed: c.filed });
  const end = useLtm ? pt.periodEnd : pt.fyEnd;
  const d = deriveFromFace({ pretax: cellOf(pt), items: its.map(i => ({ cell: cellOf(i.raw), kind: i.kind, label: i.label })) }, end);
  if (!d) return null;
  const y0 = (years || []).find(y => y.end === pt.fyEnd);
  return { v: d.v, tag: 'derived', derived: true, face: true, formula: d.formula, components: d.components, caveat: null, ltm: useLtm, periodEnd: end, fyEnd: pt.fyEnd, annual: y0 && y0.operatingIncome ? y0.operatingIncome.v : d.v,
    basis: (useLtm ? `LTM to ${end}` : `Latest fiscal year ended ${pt.fyEnd}`) + ' (derived from pre-tax income and the non-operating items on the income statement)', form: pt.form, filed: pt.filed, accn: pt.accn, growth: null, growthBasis: null, parts: [] };
}

module.exports = { deriveOperatingIncome, deriveLtmOperatingIncome, deriveFromFace, deriveLtmFromFace };
