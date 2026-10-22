'use strict';
// Growth drivers from the 10-K inline XBRL and text: readable member labels, contribution of each business/product to total growth,
// segment profit / margin / capex / D&A where the filing discloses them, and verbatim passages for competition and pipeline.
// Everything is read from the filing; a figure the filing does not disclose is reported NOT AVAILABLE with a reason, never estimated.
const { parseContexts, humanize } = require('./segments');
const DAY = 864e5;
const ENT = { '&amp;': '&', '&#38;': '&', '&nbsp;': ' ', '&#160;': ' ', '&lt;': '<', '&gt;': '>', '&#8217;': '’', '&#8211;': '-', '&#8212;': '-', '&#174;': '', '&#8482;': '' };
const text = s => String(s).replace(/<[^>]+>/g, ' ').replace(/&#?\w+;/g, m => (m in ENT ? ENT[m] : ' ')).replace(/\s+/g, ' ').trim();
const attr = (tag, n) => { const m = new RegExp('\\b' + n + '="([^"]*)"', 'i').exec(tag); return m ? m[1] : null; };
const days = c => (Date.parse(c.end + 'T00:00:00Z') - Date.parse(c.start + 'T00:00:00Z')) / DAY;

// --- member -> readable label, learned from the filing's own table rows (verbatim row labels) -------------------------------------------------
const AXIS_ROLE = /(StatementBusinessSegmentsAxis|SubsegmentsAxis|ProductOrServiceAxis|StatementGeographicalAxis)$/;
function memberLabels(html, ctxs = parseContexts(html)) {
  const votes = new Map(); // member -> Map(label -> count)
  const GENERIC = /^(u\.?s\.?|united states|international|non-?u\.?s\.?|worldwide|domestic|total|year[- ]over[- ]year|% change|percent change|\$)$/i;
  const NOISE = /^[\d$,.()\s%-]+$|^\(.*\)$|dollars|millions|thousands|fiscal|year ended|years ended/i;
  const hier = ['ProductOrServiceAxis', 'SubsegmentsAxis', 'StatementBusinessSegmentsAxis'];
  const memberOf = (c, ax) => { const k = Object.keys(c.dims).find(d => d.endsWith(ax) || (ax === 'SubsegmentsAxis' && /(Portfolio|ProductLine|ProductCategor|ProductGroup|TherapeuticArea|BusinessLine|Franchise|ProductFamily)[A-Za-z]*Axis$/.test(d))); return k ? c.dims[k] : null; };
  let carry = null; // label of the product/segment the current block of rows belongs to ("U.S." / "International" / "Total" rows inherit it)
  for (const tr of String(html).match(/<tr\b[\s\S]*?<\/tr>/gi) || []) {
    const cells = tr.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi);
    if (!cells || !cells.length) continue;
    let label = text(cells[0]).replace(/\s*\(\d\)\s*$/g, '').replace(/\s*\([a-z]\)\s*$/gi, '').replace(/[•*†]+$/g, '').trim();
    const hasFacts = /<ix:nonFraction\b/i.test(tr);
    if (!hasFacts) { if (label && label.length <= 70 && !NOISE.test(label) && !GENERIC.test(label)) carry = label.replace(/^total\s+/i, ''); continue; }
    if (!label || NOISE.test(label)) continue;
    if (GENERIC.test(label)) { if (!carry) continue; label = carry; } else if (label.length <= 70 && !/^total\b/i.test(label)) carry = label; else continue;
    // subject: the most specific non-geographic member present in the row's facts (all facts that carry that axis must agree)
    let subject = null;
    const factCtx = [];
    for (const f of tr.matchAll(/<ix:nonFraction\b([^>]*)>/gi)) { const c = ctxs.get(attr(f[1], 'contextRef')); if (c) factCtx.push(c); }
    for (const ax of hier) {
      const ms = new Set(factCtx.map(c => memberOf(c, ax)).filter(Boolean));
      if (ms.size === 1) { subject = [...ms][0]; break; }
    }
    if (!subject) continue; // geography members are never named from rows
    if (!votes.has(subject)) votes.set(subject, new Map());
    votes.get(subject).set(label, (votes.get(subject).get(label) || 0) + 1);
  }
  const out = new Map();
  for (const [m, v] of votes) {
    // variants that differ only by case ("MedTech" / "MEDTECH") are one label; prefer the mixed-case spelling, then the most frequent
    const merged = new Map();
    for (const [lab, n] of v) { const k = lab.toLowerCase(); const cur = merged.get(k) || { n: 0, variants: new Map() }; cur.n += n; cur.variants.set(lab, (cur.variants.get(lab) || 0) + n); merged.set(k, cur); }
    const top = [...merged.values()].sort((a, b) => b.n - a.n)[0];
    const vs = [...top.variants.entries()].sort((a, b) => b[1] - a[1]);
    const mixed = vs.find(([lab]) => lab !== lab.toUpperCase());
    out.set(m, (mixed || vs[0])[0]);
  }
  out.set('country:US', 'U.S.'); out.set('us-gaap:NonUsMember', 'Non-U.S.');
  return out;
}
// a row label that is a generic line item ("Net sales", "Other") or that several members share does not name the member: it is dropped from the map,
// so the member's own (humanised) name is used instead (WMT: three segments all labelled "Net sales" / "Other")
const GENERIC_LBL = /^(total\s+)?(net\s+)?(sales|revenues?|operating revenues?)$|^(other|total|all other|net sales)$/i;
function cleanLabels(labels) {
  const cnt = new Map(); for (const l of labels.values()) cnt.set(l, (cnt.get(l) || 0) + 1);
  const out = new Map(); for (const [m, l] of labels) if (!GENERIC_LBL.test(String(l).trim()) && cnt.get(l) === 1) out.set(m, l);
  return out;
}
const labelOf = (labels, member) => labels.get(member) || humanize(member);

// --- segment profit / margin / capex / D&A ---------------------------------------------------------------------------------------------------
const PROFIT_CONCEPTS = ['OperatingIncomeLoss', 'SegmentReportingInformationOperatingIncomeLoss', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments', 'SegmentReportingInformationProfitLoss'];
const CAPEX_CONCEPTS = ['SegmentExpenditureAdditionToLongLivedAssets', 'PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets'];
const DA_CONCEPTS = ['DepreciationDepletionAndAmortization', 'DepreciationAndAmortization', 'DepreciationAmortizationAndAccretionNet'];
const REVENUE_CONCEPTS = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet', 'RevenueFromContractWithCustomerIncludingAssessedTax'];
const SEG_AXIS = 'us-gaap:StatementBusinessSegmentsAxis';
const NON_SEGMENT = /(Elimination|Corporate|Unallocated|Reconciling|Consolidated|Other|Total)/i;

function segmentFacts(html, fyEnd, ctxs = parseContexts(html)) {
  const near = (a, b, d) => Math.abs(Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) <= d * DAY;
  const out = [];
  for (const f of String(html).matchAll(/<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/gi)) {
    const a = f[1];
    const name = String(attr(a, 'name') || '').replace(/^[\w-]+:/, '');
    if (![...PROFIT_CONCEPTS, ...CAPEX_CONCEPTS, ...DA_CONCEPTS, ...REVENUE_CONCEPTS].includes(name)) continue;
    const c = ctxs.get(attr(a, 'contextRef'));
    if (!c || !c.start || !c.end || c.typed || days(c) < 340 || days(c) > 380 || !near(c.end, fyEnd, 3)) continue;
    const dimKeys = Object.keys(c.dims);
    if (!dimKeys.includes(SEG_AXIS)) continue;
    // only the segment axis (plus the reportable-segments consolidation member some filers add)
    if (dimKeys.some(k => k !== SEG_AXIS && !(k === 'srt:ConsolidationItemsAxis' && /OperatingSegments/.test(c.dims[k])))) continue;
    const raw = text(f[2]).replace(/[,$\s]/g, '');
    let v = /^[-–—]*$/.test(raw) ? 0 : Number(raw.replace(/[()]/g, ''));
    if (!isFinite(v)) continue;
    v = v * Math.pow(10, Number(attr(a, 'scale') || 0)) * (attr(a, 'sign') === '-' ? -1 : 1);
    out.push({ concept: name, member: c.dims[SEG_AXIS], value: v });
  }
  return out;
}

function segmentEconomics(html, fyEnd, labels) {
  const ctxs = parseContexts(html);
  const facts = segmentFacts(html, fyEnd, ctxs);
  const byMember = new Map();
  for (const f of facts) { if (!byMember.has(f.member)) byMember.set(f.member, []); byMember.get(f.member).push(f); }
  const pick = (arr, order) => { for (const c of order) { const hit = arr.find(x => x.concept === c); if (hit) return hit; } return null; };
  const segs = [];
  for (const [member, arr] of byMember) {
    if (NON_SEGMENT.test(member)) continue;
    const rev = pick(arr, REVENUE_CONCEPTS), profit = pick(arr, PROFIT_CONCEPTS), capex = pick(arr, CAPEX_CONCEPTS), da = pick(arr, DA_CONCEPTS);
    if (!rev && !profit) continue;
    segs.push({ member, label: labelOf(labels, member), revenue: rev ? rev.value : null, profit: profit ? { value: profit.value, concept: profit.concept } : null,
      margin: rev && profit && rev.value > 0 ? profit.value / rev.value : null, capex: capex ? { value: capex.value, concept: capex.concept } : null, da: da ? { value: da.value, concept: da.concept } : null });
  }
  return segs.sort((a, b) => (b.revenue || 0) - (a.revenue || 0));
}

// --- contribution to growth --------------------------------------------------------------------------------------------------------------------
// breakdown: lib/memo/segments.js revenueBreakdown() result. A row's contribution = (current - prior) / prior total revenue (percentage points of growth).
function contributions(breakdown, labels) {
  if (!breakdown || !breakdown.total || !breakdown.prior_total) return null;
  const dTotal = breakdown.total - breakdown.prior_total;
  const mk = r => {
    const d = r.current - (r.prior == null ? NaN : r.prior);
    return { key: r.key, member: r.member, label: labels.get(r.member) || r.label, segment: r.segment || null, area: r.area || null, current: r.current, prior: r.prior, growth: r.growth, share: r.share,
      change: isFinite(d) ? d : null, contribution_pp: isFinite(d) ? d / breakdown.prior_total : null, share_of_total_change: isFinite(d) && dTotal !== 0 ? d / dTotal : null };
  };
  const out = { total_growth: dTotal / breakdown.prior_total, total_change: dTotal, groups: {} };
  for (const g of ['segment', 'area', 'product', 'geography']) if (breakdown.groups[g]) out.groups[g] = breakdown.groups[g].map(mk).filter(r => r.change != null);
  // A product axis can hold two partitions of the same revenue (MSFT: "Product" + "Service and other" by type, and the offerings). If the
  // largest 1-3 members add up to the total AND the remaining members also add up to the total, the large ones are the coarser view: drop them.
  if (out.groups.product && out.groups.product.length > 5) {
    const g = out.groups.product.slice().sort((a, b) => b.current - a.current);
    const tot = breakdown.total, ok = x => Math.abs(x / tot - 1) <= 0.005;
    const n = Math.min(g.length, 40), sum = idx => idx.reduce((a, i) => a + g[i].current, 0);
    const all = g.reduce((a, r) => a + r.current, 0);
    let found = null;
    outer: for (let k = 1; k <= 3 && !found; k++) {
      const idx = [];
      const rec = (start) => { if (idx.length === k) { if (ok(sum(idx)) && ok(all - sum(idx))) { found = idx.slice(); return true; } return false; } for (let i = start; i < n; i++) { idx.push(i); if (rec(i + 1)) return true; idx.pop(); } return false; };
      if (rec(0)) break outer;
    }
    if (found) { out.coarser_view_removed = found.map(i => g[i].label); const drop = new Set(found); out.groups.product = g.filter((_, i) => !drop.has(i)); }
  }
  const src = out.groups.product && out.groups.product.length ? out.groups.product : out.groups.area || out.groups.segment || [];
  const sorted = src.slice().sort((a, b) => b.change - a.change);
  out.top_contributors = sorted.filter(r => r.change > 0).slice(0, 5);
  out.top_detractors = sorted.filter(r => r.change < 0).slice(-5).reverse();
  return out;
}

// --- "What drove growth": revenue by segment, by area and by geography, two fiscal years, YoY and contribution to total growth -------------------------------------
// Every row is a filed figure (inline XBRL, dimensional revenue facts); growth and contribution are arithmetic on them (formulas in the notes).
// A group is shown only if it has two or more members. Members that do not add up to consolidated revenue leave a difference, which is shown on its own
// row ("other / eliminations", computed as total change minus the members' changes) so the contributions always add up to total growth exactly.
function growthTable(c, breakdown) {
  if (!c || !breakdown || !breakdown.total || !breakdown.prior_total) return null;
  const out = { total_growth: c.total_growth, total_change: c.total_change, total: breakdown.total, prior_total: breakdown.prior_total, groups: [] };
  for (const [key, title] of [['segment', 'By segment'], ['area', 'By area'], ['geography', 'By geography']]) {
    const rows = (c.groups[key] || []).filter(r => r.prior != null && r.current != null);
    if (rows.length < 2) continue;
    const members = rows.slice().sort((a, b) => b.current - a.current).map(r => ({ label: r.label, current: r.current, prior: r.prior, change: r.change, growth: r.prior ? r.current / r.prior - 1 : null, contribution_pp: r.change / breakdown.prior_total }));
    const sumChange = members.reduce((a, r) => a + r.change, 0), sumCur = members.reduce((a, r) => a + r.current, 0), sumPrior = members.reduce((a, r) => a + r.prior, 0);
    const other = { label: 'Other / eliminations (total less the members above)', current: breakdown.total - sumCur, prior: breakdown.prior_total - sumPrior, change: c.total_change - sumChange, growth: null, contribution_pp: (c.total_change - sumChange) / breakdown.prior_total };
    const tiny = Math.abs(other.change) < 0.0005 * breakdown.prior_total && Math.abs(other.current) < 0.0005 * breakdown.total;
    const all = tiny ? members : [...members, other];
    out.groups.push({ key, title, rows: all, sum_contribution_pp: all.reduce((a, r) => a + r.contribution_pp, 0), reconciles: tiny });
  }
  return out.groups.length ? out : null;
}

// --- passages: competition and pipeline / R&D, verbatim from Item 1 --------------------------------------------------------------------------
function plain(s) { return String(s).replace(/[\u0001\u0002]/g, ''); }
// markedText: stripHtml(markBold(html)) - bold runs are wrapped in \u0001 ... \u0002, which is how section headings are recognised
function extractPassage(markedText, headingRe, { maxChars = 1400, minChars = 200 } = {}) {
  const re = /\u0001([^\u0002]{2,90})\u0002/g;
  const heads = [];
  for (let m; (m = re.exec(markedText));) heads.push({ text: m[1].trim(), start: m.index, end: m.index + m[0].length });
  for (let i = 0; i < heads.length; i++) {
    const h = heads[i];
    if (!headingRe.test(h.text)) continue;
    // body = text up to the next bold heading that starts a new section (long bold runs inside a paragraph are not headings)
    let stop = markedText.length;
    for (let j = i + 1; j < heads.length; j++) { if (heads[j].start - h.end >= minChars && heads[j].text.length <= 70) { stop = heads[j].start; break; } }
    const body = plain(markedText.slice(h.end, Math.min(stop, h.end + 6000))).replace(/\s+/g, ' ').trim();
    if (body.length < minChars) continue;
    const sents = body.split(/(?<=[.!?])\s+(?=[A-Z])/);
    let out = '';
    for (const s of sents) { if ((out + ' ' + s).length > maxChars) break; out += (out ? ' ' : '') + s; }
    return { heading: h.text, text: out || body.slice(0, maxChars), truncated: out.length < body.length };
  }
  return null;
}

// Item 1 (Business) slice of the marked text: from the real "Item 1. Business" heading to the real "Item 1A. Risk Factors" heading
// (each appears twice: table of contents, then the section itself). Risk-factor headings and MD&A tables are therefore never picked up.
function item1Slice(markedText) {
  // headings are bold runs; prose cross-references ("see Item 1A. Risk Factors") are not, so bold-wrapped matches are preferred
  const find = (re) => [...markedText.matchAll(re)].map(m => m.index);
  const sBold = find(/\u0001[^\u0002]{0,14}item\s*1\.?[\s.:—-]*business[^\u0002]{0,20}\u0002/gi), eBold = find(/\u0001[^\u0002]{0,14}item\s*1a\.?[\s.:—-]*risk\s*factors[^\u0002]{0,20}\u0002/gi);
  const sAny = find(/item\s*1\.?[\s\u0001\u0002.:—-]*business/gi), eAny = find(/item\s*1a\.?[\s\u0001\u0002.:—-]*risk\s*factors/gi);
  const trySet = (starts, ends) => {
    let best = null;
    for (const s of starts) { const e = ends.find(x => x > s + 3000); if (e != null && e - s < 600000 && (!best || e - s > best.e - best.s)) best = { s, e }; }
    return best;
  };
  const best = trySet(sBold, eBold) || trySet(sAny, eAny);
  return best ? markedText.slice(best.s, best.e) : null;
}
const digitShare = s => (s.match(/\d/g) || []).length / Math.max(1, s.length);
// Competition: (1) a "Competition" heading inside Item 1; (2) a heading that is exactly "Competition" (or "Our competition", "Competitive environment" ...) anywhere
// in the 10-K, when Item 1 could not be located or has no such heading; (3) otherwise up to three sentences of Item 1 (or the whole 10-K) that are about
// competition, quoted. Each result says which of the three it is ("where"), so the memo can say where the words came from.
const COMP_HEAD = /^(our\s+)?(competition|competitive\s+(products|environment|landscape|conditions|position)|competitors)(?!\s+in\s+the\s+technology)\b.{0,50}$/i;
const COMP_STRICT = /^(our\s+)?(competition|competitive\s+(environment|landscape|conditions|position)|competitors)\.?$/i;
const COMP_SENT = /\b(compet(?:e|es|ing|ition|itors?|itive(?:ly)?))\b/i;
function competitionSentences(text, max = 3) {
  const flat = plain(text).replace(/\s+/g, ' ');
  const out = [];
  for (const s of flat.split(/(?<=[.!?])\s+(?=[A-Z])/)) {
    if (out.length >= max) break;
    if (s.length < 60 || s.length > 420 || !COMP_SENT.test(s) || /[;*\u2022]/.test(s) || /forward-looking|risk factors?\b|could adversely|may adversely|Item 1A/i.test(s)) continue;
    if (digitShare(s) > 0.08 || out.includes(s)) continue;
    out.push(s);
  }
  return out;
}
function businessPassages(markedText) {
  const item = item1Slice(markedText);
  const pick = (src, re) => { const r = src ? extractPassage(src, re) : null; return r && digitShare(r.text) < 0.12 ? r : null; };
  let competition = pick(item, COMP_HEAD);
  if (competition) competition.where = 'item1';
  if (!competition) { competition = pick(markedText, COMP_STRICT); if (competition) competition.where = 'document'; }
  if (!competition) {
    const sents = competitionSentences(item || markedText);
    if (sents.length) competition = { heading: null, text: sents.join(' '), sentences: sents, truncated: false, where: item ? 'item1-sentences' : 'document-sentences' };
  }
  return {
    competition,
    pipeline: item ? pick(item, /^(research\s*(and|&)\s*development|product\s+development|pipeline|our\s+pipeline|innovation)(\s+activities)?\b.{0,40}$/i) : null,
    reason: item ? null : 'ITEM_1_NOT_LOCATED',
  };
}

// Revenue mix as [{label, share}]: therapeutic areas / business lines when disclosed, else segments, else products grouped by their portfolio.
function revenueMix(breakdown, labels) {
  if (!breakdown || !breakdown.total) return null;
  const nm = r => labels.get(r.member) || r.label;
  const g = breakdown.groups;
  let rows;
  if (g.area && g.area.length >= 2) rows = g.area.map(r => ({ label: nm(r), value: r.current }));
  else if (g.segment && g.segment.length >= 2) rows = g.segment.map(r => ({ label: nm(r), value: r.current }));
  else if (g.product && g.product.some(r => r.area)) { const m = new Map(); for (const r of g.product) { const k = r.area || nm(r); m.set(k, (m.get(k) || 0) + r.current); } rows = [...m].map(([label, value]) => ({ label, value })); }
  else rows = (g.product || []).map(r => ({ label: nm(r), value: r.current }));
  return rows.filter(r => r.value > 0).map(r => ({ label: r.label, share: r.value / breakdown.total }));
}

module.exports = { cleanLabels, competitionSentences, growthTable, revenueMix, businessPassages, item1Slice, memberLabels, labelOf, segmentEconomics, segmentFacts, contributions, extractPassage };
