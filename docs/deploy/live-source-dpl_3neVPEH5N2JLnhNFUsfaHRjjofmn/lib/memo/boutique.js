'use strict';
// Boutique sections 3 (Products, Services & Technology), 5 (Strategy & Growth) and 6 (Key Acquisition History).
// Everything comes from the latest 10-K that the memo pipeline already fetched (its inline XBRL facts + its text) and from the
// EDGAR submissions index (8-K Item 2.01). Pure functions, no network: deterministic, and testable with fixtures.
// Rules: every figure keeps its accession + period; quotes are verbatim, short sentences from the filing; missing data = "not found" + reason.
const { stripHtml } = require('../text');
const { itemSection } = require('../filings');

const DAY = 86400e3;
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#160': ' ' };
const decode = s => String(s).replace(/&(#?\w+);/g, (m, k) => (ENT[k] !== undefined ? ENT[k] : /^#\d+$/.test(k) ? String.fromCharCode(+k.slice(1)) : /^#x[0-9a-f]+$/i.test(k) ? String.fromCharCode(parseInt(k.slice(2), 16)) : ' '));
const attr = (tag, name) => { const m = tag.match(new RegExp('\\s' + name + '="([^"]*)"', 'i')); return m ? m[1] : null; };

// ---------------- inline XBRL parsing ----------------
function parseContexts(html) {
  const ctx = new Map();
  const re = /<xbrli:context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/xbrli:context>/gi;
  let m;
  while ((m = re.exec(html))) {
    const body = m[2];
    const dims = [...body.matchAll(/<xbrldi:explicitMember\b[^>]*dimension="([^"]+)"[^>]*>\s*([^<\s]+)\s*<\/xbrldi:explicitMember>/gi)].map(x => ({ axis: x[1], member: x[2] }));
    if (/<xbrldi:typedMember/i.test(body)) dims.push({ axis: 'typed', member: 'typed' });
    const st = (body.match(/<xbrli:startDate>\s*([\d-]+)/i) || [])[1] || null;
    const en = (body.match(/<xbrli:endDate>\s*([\d-]+)/i) || [])[1] || null;
    const inst = (body.match(/<xbrli:instant>\s*([\d-]+)/i) || [])[1] || null;
    ctx.set(m[1], { id: m[1], dims, start: st, end: en || inst, instant: !!inst });
  }
  return ctx;
}

function numValue(raw, tag) {
  const fmt = (attr(tag, 'format') || '').toLowerCase();
  const txt = decode(raw.replace(/<[^>]+>/g, '')).trim();
  if (/zerodash|fixed-zero|numdash/.test(fmt) || /^[-\u2014\u2013]$/.test(txt)) return 0;
  let s = txt;
  if (/comma-decimal|numcommadecimal|num-comma-decimal/.test(fmt)) s = s.replace(/[.\s]/g, '').replace(',', '.');
  else s = s.replace(/[,\s]/g, '');
  const v = parseFloat(s);
  if (!isFinite(v)) return null;
  const scale = parseInt(attr(tag, 'scale') || '0', 10) || 0;
  return (attr(tag, 'sign') === '-' ? -1 : 1) * v * Math.pow(10, scale);
}

// facts: [{name, ctx, unit, v, start, end, instant, dims}]; duplicates (same name+context) collapsed.
function parseIx(html) {
  const contexts = parseContexts(html);
  const facts = [], seen = new Set(), text = [];
  const re = /<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/gi;
  let m;
  while ((m = re.exec(html))) {
    const tag = '<x ' + m[1] + '>';
    const name = attr(tag, 'name'), cref = attr(tag, 'contextRef');
    if (!name || !cref || attr(tag, 'xsi:nil') === 'true') continue;
    const key = name + '|' + cref;
    if (seen.has(key)) continue;
    const c = contexts.get(cref);
    if (!c) continue;
    const v = numValue(m[2], tag);
    if (v == null) continue;
    seen.add(key);
    facts.push({ name, ctx: cref, unit: attr(tag, 'unitRef'), v, start: c.start, end: c.end, instant: c.instant, dims: c.dims, pos: m.index });
  }
  const re2 = /<ix:nonNumeric\b([^>]*)>([\s\S]{0,800}?)<\/ix:nonNumeric>/gi;
  while ((m = re2.exec(html))) {
    const tag = '<x ' + m[1] + '>';
    const name = attr(tag, 'name'), cref = attr(tag, 'contextRef');
    if (!name || !/AcquireeName|BusinessAcquisitionAcquiree/i.test(name)) continue;
    const c = contexts.get(cref);
    text.push({ name, ctx: cref, value: decode(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(), end: c ? c.end : null, dims: c ? c.dims : [] });
  }
  return { contexts, facts, text, html };
}

// Verbatim row label of the table row a fact sits in (e.g. "iPhone", "Wearables, Home and Accessories"), or null.
function rowLabel(html, pos) {
  if (!html || pos == null) return null;
  const tr = html.lastIndexOf('<tr', pos);
  if (tr < 0 || pos - tr > 20000) return null;
  let s = decode(html.slice(tr, pos).replace(/<ix:nonFraction[\s\S]*?<\/ix:nonFraction>/gi, ' ').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  s = s.replace(/[$\s\d,.()%\u2014-]+$/, '').replace(/\s*\(\d\)\s*$/, '').trim();
  return s && /[A-Za-z]{2}/.test(s) && s.length <= 80 ? s : null;
}

const local = q => String(q).split(':').pop();
const isFY = f => !f.instant && f.start && f.end && (Date.parse(f.end) - Date.parse(f.start)) / DAY > 340 && (Date.parse(f.end) - Date.parse(f.start)) / DAY < 380;
// "aapl:WearablesHomeandAccessoriesMember" -> "Wearables Homeand Accessories" (the XBRL member name, humanised; labels are not in the HTML)
function humanize(member) {
  let s = local(member).replace(/Member$/, '').replace(/Segment$/, '');
  s = s.replace(/\.(?=[A-Z])/g, '. ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  return s || local(member);
}

function fyFacts(ix, names, { dims = 0 } = {}) {
  for (const n of names) {
    const hits = ix.facts.filter(f => local(f.name) === n && isFY(f) && f.dims.length === dims && /usd/i.test(f.unit || ''));
    if (hits.length) return { tag: hits[0].name, byEnd: new Map(hits.map(h => [h.end, h])) };
  }
  return null;
}
const fiscalEnds = (ix, k = 3) => {
  const ends = new Map();
  for (const f of ix.facts) if (isFY(f) && !f.dims.length) ends.set(f.end, (ends.get(f.end) || 0) + 1);
  return [...ends.entries()].filter(([, n]) => n >= 5).map(([e]) => e).sort().reverse().slice(0, k);
};

// member on `axis` when that is the fact's only dimension (an extra ConsolidationItemsAxis=OperatingSegmentsMember is allowed)
function memberOn(f, axis) {
  const d = f.dims.find(x => x.axis === axis);
  if (!d) return null;
  return f.dims.every(x => x === d || (/ConsolidationItemsAxis$/.test(x.axis) && /OperatingSegmentsMember$/.test(x.member))) ? d.member : null;
}

// ---------------- Section 3: segment / product revenue ----------------
const REV_TAGS = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'RevenuesNetOfInterestExpense'];
const AXES = [['srt:ProductOrServiceAxis', 'product / service'], ['us-gaap:StatementBusinessSegmentsAxis', 'reportable segment']];

function revenueBreakdown(ix, { years = 3 } = {}) {
  const ends = fiscalEnds(ix, years);
  if (!ends.length) return { ok: false, reason: 'No fiscal-year contexts found in the 10-K inline XBRL.' };
  let totalSeries = null, tag = null;
  for (const t of REV_TAGS) { const s = fyFacts(ix, [t]); if (s && ends.some(e => s.byEnd.has(e))) { totalSeries = s; tag = t; break; } }
  const tables = [], notes = [];
  for (const [axis, kind] of AXES) {
    let best = null;
    for (const t of REV_TAGS) {
      const hits = ix.facts.filter(f => local(f.name) === t && isFY(f) && memberOn(f, axis) && /usd/i.test(f.unit || '') && ends.includes(f.end)).map(f => ({ ...f, mb: memberOn(f, axis) }));
      const members = [...new Set(hits.map(h => h.mb))];
      if (members.length >= 2 && (!best || members.length > best.members.length)) best = { tag: t, hits, members };
    }
    if (!best) continue;
    const tot = fyFacts(ix, [best.tag]);
    const rows = best.members.map(mb => {
      const vals = ends.map(e => { const h = best.hits.find(x => x.mb === mb && x.end === e); return h ? h.v : null; });
      const first = best.hits.filter(x => x.mb === mb).sort((a, b) => a.pos - b.pos)[0];
      const verb = rowLabel(ix.html, first && first.pos);
      return { member: mb, label: verb || humanize(mb), label_source: verb ? 'table row label in the 10-K' : 'XBRL member name', values: vals };
    });
    const totals = ends.map(e => (tot && tot.byEnd.has(e) ? tot.byEnd.get(e).v : null));
    // detect subtotal members (e.g. "Products" = iPhone + Mac + iPad + Wearables): sum(others) - member == total
    const t0 = totals[0];
    if (t0) {
      let sum = rows.reduce((s, r) => s + (r.values[0] || 0), 0);
      for (const r of rows.slice().sort((a, b) => (b.values[0] || 0) - (a.values[0] || 0))) {
        if (sum > t0 * 1.005 && r.values[0] != null && Math.abs(sum - r.values[0] - t0) <= t0 * 0.005) { r.subtotal = true; sum -= r.values[0]; }
      }
    }
    // product-vs-service split alongside a product-line breakdown (e.g. MSFT: Product + Service and other = total, plus product lines)
    if (t0) {
      const sumNow = rows.filter(r => !r.subtotal).reduce((s, r) => s + (r.values[0] || 0), 0);
      const split = rows.filter(r => !r.subtotal && /^us-gaap:(Product|Service|ServiceOther)Member$/.test(r.member));
      const sp2 = split.reduce((s, r) => s + (r.values[0] || 0), 0);
      if (sumNow > t0 * 1.005 && split.length >= 2 && Math.abs(sp2 - t0) <= t0 * 0.005 && Math.abs(sumNow - sp2 - t0) <= t0 * 0.005) split.forEach(r => { r.subtotal = true; });
    }
    // drop members that equal the total (single-segment companies tag the one segment)
    const real = rows.filter(r => !(t0 && r.values[0] != null && Math.abs(r.values[0] - t0) <= Math.abs(t0) * 0.001));
    if (real.length < 2) continue;
    const labs = real.map(r => r.label);
    if (new Set(labs).size < labs.length) real.forEach(r => { r.label = humanize(r.member); r.label_source = 'XBRL member name'; });
    for (const r of real) {
      r.mix = r.values.map((v, i) => (v != null && totals[i] ? v / totals[i] : null));
      r.growth = r.values.map((v, i) => (v != null && r.values[i + 1] ? v / r.values[i + 1] - 1 : null));
    }
    real.sort((a, b) => (!!a.subtotal - !!b.subtotal) || (b.values[0] || 0) - (a.values[0] || 0));
    const listed = real.filter(r => !r.subtotal).reduce((s, r) => s + (r.values[0] || 0), 0);
    const coverage = t0 ? listed / t0 : null;
    if (coverage != null && Math.abs(coverage - 1) > 0.01) notes.push(`${kind} members listed sum to ${(coverage * 100).toFixed(1)}% of total ${local(best.tag)} in the latest year (other members, eliminations or overlapping categories are not shown separately).`);
    tables.push({ axis, kind, tag: best.tag, ends, totals, rows: real, coverage });
  }
  const rev = totalSeries ? ends.map(e => (totalSeries.byEnd.has(e) ? totalSeries.byEnd.get(e).v : null)) : ends.map(() => null);
  if (!tables.length) return { ok: false, ends, total: { tag, values: rev }, reason: 'The 10-K inline XBRL has no revenue facts broken down by the product/service or business-segment axis (single-segment company, or revenue tagged under a different concept, e.g. banks and REITs report interest/rental income).', notes };
  return { ok: true, ends, total: { tag, values: rev }, tables, notes };
}

function rdTrend(ix, { years = 3 } = {}) {
  const ends = fiscalEnds(ix, years);
  const rd = fyFacts(ix, ['ResearchAndDevelopmentExpense', 'ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost', 'ResearchAndDevelopmentExpenseSoftwareExcludingAcquiredInProcessCost']);
  let rev = null;
  for (const t of REV_TAGS) { const s = fyFacts(ix, [t]); if (s && ends.some(e => s.byEnd.has(e))) { rev = s; break; } }
  if (!rd) return { ok: false, ends, reason: 'No R&D expense (us-gaap:ResearchAndDevelopmentExpense or variants) tagged in this 10-K; the company may not report R&D as a separate line.' };
  const rows = ends.map(e => { const r = rd.byEnd.get(e), v = rev && rev.byEnd.get(e); return { end: e, rd: r ? r.v : null, revenue: v ? v.v : null, pct: r && v && v.v ? r.v / v.v : null }; });
  return { ok: rows.some(r => r.rd != null), ends, tag: rd.tag, revenue_tag: rev ? rev.tag : null, rows };
}

// ---------------- Section 5: capital allocation ----------------
const CAP = [
  ['ocf', 'Operating cash flow', ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations']],
  ['capex', 'Capital expenditure', ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets', 'PaymentsForCapitalImprovements', 'PaymentsToAcquireRealEstate']],
  ['mna', 'Acquisitions (net of cash acquired)', ['PaymentsToAcquireBusinessesNetOfCashAcquired', 'PaymentsToAcquireBusinessesGross', 'PaymentsToAcquireBusinessesAndInterestInAffiliates']],
  ['buybacks', 'Share repurchases', ['PaymentsForRepurchaseOfCommonStock', 'PaymentsForRepurchaseOfEquity']],
  ['dividends', 'Dividends paid', ['PaymentsOfDividendsCommonStock', 'PaymentsOfDividends', 'PaymentsOfOrdinaryDividends']],
];
function capitalAllocation(ix, { years = 3 } = {}) {
  const ends = fiscalEnds(ix, years);
  const rows = [];
  for (const [key, label, tags] of CAP) {
    let s = fyFacts(ix, tags);
    let custom = false;
    if (!s && key === 'mna') { // company-specific extension tag (e.g. msft:AcquisitionsNetOfCashAcquiredAndPurchasesOfIntangibleAndOtherAssets)
      const hit = ix.facts.find(f => !/^us-gaap:/.test(f.name) && /^Acquisitions?NetOfCash|PaymentsToAcquireBusiness/i.test(local(f.name)) && isFY(f) && !f.dims.length);
      if (hit) { s = fyFacts(ix, [local(hit.name)]); custom = true; }
    }
    rows.push({ key, label, tag: s ? s.tag : null, custom, values: ends.map(e => (s && s.byEnd.has(e) ? Math.abs(s.byEnd.get(e).v) : null)), why: s ? null : `not found: none of ${tags.join(', ')} tagged in the 10-K cash flow statement` });
  }
  return { ends, rows, ok: rows.some(r => r.values.some(v => v != null)) };
}

// ---------------- text excerpts (Item 1 / Item 7) ----------------
const sp = (phrase, flags) => new RegExp(phrase.split(' ').map(w => w.split('').join('\\s*')).join('[\\s.:\\-\u2014]*'), flags);
function sections(text) {
  const item1 = itemSection(text, sp('item 1 business', 'gi'), sp('item 1a risk factors', 'i'), 600);
  const item7 = itemSection(text, sp("item 7 management", 'gi'), /item\s*7a|item\s*8[\s.:\-\u2014]*financial statements/i, 600);
  return { item1, item7 };
}
const BAD = /^see\b|^\*|reportable segment|regulat|enforcement|consent order|employees|talent|career|workforce|human capital|compet|website|https?:|forward-looking|safe harbor|incorporated (herein )?by reference|table of contents|see (also )?(note|part|item)|refer to|risk factors|could adversely|may not|there can be no assurance|\bpage\b/i;
function paragraphs(sec) {
  return String(sec || '').split(/\n+/).map(p => p.replace(/\s+/g, ' ').trim()).filter(p => p.length >= 120 && p.length <= 4000 && (p.match(/\d/g) || []).length < p.length * 0.08);
}
function sentencesOf(p) { return p.split(/(?<=[a-z0-9)%"'][.!?])\s+(?=[A-Z"])/).map(s => s.trim()).filter(Boolean); }

// Score sentences by keyword hits; return up to max verbatim excerpts (1-2 consecutive sentences, <= maxLen chars).
function pickExcerpts(sec, keywords, { max = 4, maxLen = 320, minScore = 3, exclude = [] } = {}) {
  const out = [];
  const paras = paragraphs(sec);
  const scored = [];
  paras.forEach((p, pi) => {
    const ss = sentencesOf(p);
    ss.forEach((s, si) => {
      if (s.length < 60 || !/[.!?]["')]?$/.test(s) || BAD.test(s) || exclude.some(x => x && x.includes(s.slice(0, 80)))) return;
      const low = s.toLowerCase();
      let score = 0;
      for (const [k, w] of keywords) if (low.includes(k)) score += w;
      if (score >= minScore) scored.push({ pi, si, s, score, next: ss[si + 1] });
    });
  });
  scored.sort((a, b) => b.score - a.score || a.pi - b.pi || a.si - b.si);
  const usedP = new Set();
  for (const c of scored) {
    if (out.length >= max) break;
    if (usedP.has(c.pi)) continue;
    let q = c.s;
    if (q.length > maxLen) continue;
    if (c.next && (q + ' ' + c.next).length <= maxLen && /[.!?]["')]?$/.test(c.next) && !BAD.test(c.next)) q = q + ' ' + c.next;
    usedP.add(c.pi);
    out.push({ text: q, score: c.score, order: c.pi * 1000 + c.si });
  }
  return out.sort((a, b) => a.order - b.order).map(({ text, score }) => ({ text, score }));
}
const STRATEGY_KW = [['strategy', 3], ['strategic', 2], ['growth', 2], ['grow ', 2], ['invest', 2], ['expand', 2], ['prioritiz', 2], ['priorities', 2], ['focus', 1], ['opportunit', 1], ['long-term', 1], ['innovation', 1], ['we intend', 2], ['our goal', 2], ['we plan', 2], ['we believe', 1]];
const PRODUCT_KW = [['product', 2], ['platform', 2], ['technology', 2], ['technologies', 2], ['services', 1], ['software', 1], ['solutions', 1], ['designs', 2], ['develops', 2], ['offers', 2], ['customers', 1], ['devices', 1], ['cloud', 1], ['research and development', 2]];

// ---------------- Section 6: acquisitions ----------------
const CONSIDERATION = ['BusinessCombinationConsiderationTransferred1', 'BusinessCombinationConsiderationTransferredIncludingEquityInterestInAcquireeHeldPriorToCombination1', 'PaymentsToAcquireBusinessesGross', 'PaymentsToAcquireBusinessesNetOfCashAcquired', 'BusinessAcquisitionCostOfAcquiredEntityPurchasePrice', 'BusinessAcquisitionCostOfAcquiredEntityCashPaid'];
const BASIS = { BusinessCombinationConsiderationTransferred1: 'total consideration', BusinessCombinationConsiderationTransferredIncludingEquityInterestInAcquireeHeldPriorToCombination1: 'total consideration', PaymentsToAcquireBusinessesGross: 'cash paid (gross)', PaymentsToAcquireBusinessesNetOfCashAcquired: 'cash paid (net of cash acquired)', BusinessAcquisitionCostOfAcquiredEntityPurchasePrice: 'purchase price', BusinessAcquisitionCostOfAcquiredEntityCashPaid: 'cash paid' };
const GW = ['BusinessCombinationRecognizedIdentifiableAssetsAcquiredAndLiabilitiesAssumedGoodwill', 'Goodwill', 'GoodwillAcquiredDuringPeriod'];
const INTANG = ['BusinessCombinationRecognizedIdentifiableAssetsAcquiredAndLiabilitiesAssumedIntangibles', 'FinitelivedIntangibleAssetsAcquired1', 'BusinessCombinationRecognizedIdentifiableAssetsAcquiredAndLiabilitiesAssumedIntangibleAssetsOtherThanGoodwill'];
function acquisitionsFromIx(ix) {
  const by = new Map();
  for (const f of ix.facts) {
    if (!/usd/i.test(f.unit || '')) continue;
    const d = f.dims.find(x => /BusinessAcquisitionAxis$/.test(x.axis));
    if (!d || f.dims.some(x => x !== d && !/ConsolidatedEntitiesAxis|LegalEntityAxis/.test(x.axis))) continue;
    if (f.dims.length !== 1) continue; // keep the plain per-acquisition facts only
    const n = local(f.name);
    const a = by.get(d.member) || { member: d.member, name: humanize(d.member), consideration: null, goodwill: null, intangibles: null, date: null };
    const set = (k, list) => { const rank = list.indexOf(n); if (rank < 0) return; if (!a[k] || rank < a[k].rank || (rank === a[k].rank && f.end > a[k].end)) a[k] = { v: f.v, tag: f.name, end: f.end, start: f.start || null, rank, basis: k === 'consideration' ? BASIS[n] : null }; };
    set('consideration', CONSIDERATION); set('goodwill', GW); set('intangibles', INTANG);
    if (!a.date || f.end > a.date) a.date = f.end;
    by.set(d.member, a);
  }
  for (const t of ix.text) { const d = t.dims.find(x => /BusinessAcquisitionAxis$/.test(x.axis)); if (d && by.has(d.member) && t.value && t.value.length < 120) by.get(d.member).name = t.value; }
  for (const a of by.values()) { const f0 = a.consideration || a.intangibles || a.goodwill; a.date = f0 ? (f0.start || f0.end) : a.date; }
  return [...by.values()].filter(a => a.consideration || a.goodwill || a.intangibles).sort((a, b) => ((b.consideration && b.consideration.v) || 0) - ((a.consideration && a.consideration.v) || 0));
}
function annualAcquisitionTotals(ix, { years = 3 } = {}) {
  const ends = fiscalEnds(ix, years);
  const pay = fyFacts(ix, ['PaymentsToAcquireBusinessesNetOfCashAcquired', 'PaymentsToAcquireBusinessesGross']);
  const gw = fyFacts(ix, ['GoodwillAcquiredDuringPeriod']);
  return { ends, payments: pay ? { tag: pay.tag, values: ends.map(e => (pay.byEnd.has(e) ? Math.abs(pay.byEnd.get(e).v) : null)) } : null, goodwill: gw ? { tag: gw.tag, values: ends.map(e => (gw.byEnd.has(e) ? gw.byEnd.get(e).v : null)) } : null };
}
// 8-K filings with Item 2.01 (Completion of Acquisition or Disposition of Assets) from the submissions "recent" rows.
function eightK201(rows, today, yrs = 5) {
  const from = new Date(Date.parse(today) - yrs * 365.25 * DAY).toISOString().slice(0, 10);
  const oldest = rows.length ? rows[rows.length - 1].filed : null;
  const covered = oldest && oldest > from ? oldest : from;
  const list = rows.filter(r => /^8-K/.test(r.form) && r.filed >= from && /(^|,)\s*2\.01(\s*,|$)/.test(r.items || ''));
  return { from: covered, to: today, index_truncated: !!(oldest && oldest > from), list };
}
// First verbatim sentence of an 8-K that mentions completing an acquisition/merger/disposition (<= 300 chars).
function eightKSentence(html) {
  const text = stripHtml(html).replace(/\s+/g, ' ');
  const i = text.search(/item\s*2\.01/i);
  const body = i >= 0 ? text.slice(i, i + 6000) : text.slice(0, 8000);
  for (const s of sentencesOf(body)) {
    const c = s.replace(/^(?:item\s*2\.01\.?\s*)?completion of acquisition or disposition of assets\.?\s*/i, '').trim();
    if (c.length >= 60 && c.length <= 300 && /(complet|consummat|closed)/i.test(c) && /(acqui|merger|merge|purchase|sale|dispos)/i.test(c)) return c;
  }
  return null;
}

module.exports = { rowLabel, parseIx, parseContexts, humanize, revenueBreakdown, rdTrend, capitalAllocation, sections, pickExcerpts, STRATEGY_KW, PRODUCT_KW, acquisitionsFromIx, annualAcquisitionTotals, eightK201, eightKSentence, fiscalEnds, isFY };

// ---------------- orchestration (called from the moat stage; reuses the already-fetched 10-K) ----------------
const withTimeout = (p, ms, why) => { let tm; return Promise.race([p, new Promise((_, rej) => { tm = setTimeout(() => rej(new Error(why || 'timeout')), ms); })]).finally(() => clearTimeout(tm)); };
async function buildBoutique({ doc, text, rows, today, fetchText, docUrl, exclude = [], maxEightK = 4, budgetMs = 8000 }) {
  const gaps = [], sources = [];
  const out = { products: null, strategy: null, acquisitions: null };
  const k = doc && doc.ok ? { kind: 'sec', accn: doc.row.accession, form: doc.form, filed: doc.filed, asOf: doc.period, url: doc.links.doc } : null;
  if (k) sources.push(k);
  let ix = null, secs = { item1: null, item7: null };
  if (k) {
    try { ix = parseIx(doc.html); } catch (e) { gaps.push('Boutique sections: inline XBRL in the 10-K could not be parsed (' + e.message + ').'); }
    try { secs = sections(text); } catch (e) { /* keep nulls */ }
  }
  const noDoc = k ? null : 'the latest 10-K could not be loaded' + (doc && doc.reason ? ' (' + doc.reason + ')' : '');
  // Section 3
  const rb = ix ? revenueBreakdown(ix) : { ok: false, reason: noDoc || 'no inline XBRL facts in the 10-K' };
  const rd = ix ? rdTrend(ix) : { ok: false, reason: noDoc || 'no inline XBRL facts in the 10-K' };
  const pq = secs.item1 ? pickExcerpts(secs.item1, PRODUCT_KW, { max: 3, exclude }) : [];
  out.products = { source: k, revenue: rb, rd, excerpts: pq.map(x => ({ text: x.text, section: 'Item 1. Business', source: k })), excerpts_reason: secs.item1 ? (pq.length ? null : 'no product/technology sentences passed the filter in Item 1') : 'Item 1 (Business) was not located in the 10-K text' };
  if (!rb.ok) gaps.push('Products & services: segment/product revenue not found - ' + rb.reason);
  // Section 5
  const ca = ix ? capitalAllocation(ix) : { ok: false, ends: [], rows: [] };
  const pool = [];
  if (secs.item1) pickExcerpts(secs.item1, STRATEGY_KW, { max: 4 }).forEach(x => pool.push({ ...x, section: 'Item 1. Business' }));
  if (secs.item7) pickExcerpts(secs.item7, STRATEGY_KW, { max: 4 }).forEach(x => pool.push({ ...x, section: "Item 7. Management's Discussion and Analysis" }));
  const strat = pool.sort((a, b) => b.score - a.score).slice(0, 4).map(x => ({ text: x.text, section: x.section, source: k }));
  out.strategy = { source: k, capital: ca, excerpts: strat, excerpts_reason: strat.length ? null : (secs.item1 || secs.item7 ? 'no sentence with strategy/growth language passed the filter in Item 1 / Item 7' : 'Item 1 and Item 7 were not located in the 10-K text (e.g. MD&A incorporated by reference from an exhibit)'), item7_found: !!secs.item7 };
  if (!secs.item7 && k) gaps.push('Strategy: 10-K Item 7 (MD&A) not located in the main 10-K document (it may be incorporated by reference from the annual report exhibit); excerpts use Item 1 only.');
  // Section 6
  const deals = ix ? acquisitionsFromIx(ix) : [];
  const totals = ix ? annualAcquisitionTotals(ix) : { ends: [], payments: null, goodwill: null };
  const ek = eightK201(rows || [], today);
  const list = ek.list.slice(0, 10).map(r => ({ form: r.form, filed: r.filed, period: r.reportDate || null, items: r.items, accession: r.accession, url: docUrl(r.accession, r.primaryDoc), sentence: null }));
  if (fetchText && list.length) {
    const t0 = Date.now();
    await Promise.all(list.slice(0, maxEightK).map(async it => {
      try { const h = await withTimeout(fetchText(it.url), Math.max(500, budgetMs - (Date.now() - t0)), '8-K fetch timed out'); it.sentence = eightKSentence(h); } catch (e) { it.sentence_error = e.message; }
    }));
  }
  list.forEach(it => sources.push({ kind: 'sec', accn: it.accession, form: it.form, filed: it.filed, asOf: it.period, url: it.url }));
  const period = `${ek.from} to ${ek.to}`;
  out.acquisitions = { source: k, deals, totals, eightK: { period, from: ek.from, to: ek.to, index_truncated: ek.index_truncated, list },
    none: !deals.length && !list.length && !(totals.payments && totals.payments.values.some(v => v > 0)) ? `No material acquisitions found in the 10-K business-combinations note or 8-K Item 2.01 filings over ${period}${k ? ' (10-K ' + k.accn + ')' : ''}.` : null };
  if (ek.index_truncated) gaps.push(`Acquisitions: EDGAR's recent-filings index for this company only reaches back to ${ek.from}, so 8-K Item 2.01 filings before that date were not checked.`);
  return { out, gaps, sources };
}
module.exports.buildBoutique = buildBoutique;
