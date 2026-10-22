'use strict';
// Acquisitions that can be inside a line's growth. A deal is named next to a growth figure only when it can be placed in that line's business:
//   * total revenue: every deal dated from the start of the prior fiscal year up to this fiscal year-end;
//   * a segment or area line: only deals placed in that segment (and, when the deal's area is known, that area);
//   * a product line: never (a deal is not attributed to a single product).
// A deal is placed by rules on the filing, in this order: a 10-K XBRL context that pairs the acquisition member with a segment member; a product named
// in brackets right after the deal ("Intra-Cellular (CAPLYTA)"), whose segment and area come from the filing's product table; a 10-K sentence that
// names the deal and says "in the <segment> business / segment". A deal that cannot be placed is named only on total revenue.
const esc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const shortName = n => String(n || '').replace(/,?\s+(Inc\.?|Ltd\.?|Corp\.?|Corporation|Company|Co\.?|plc|LLC|N\.V\.|S\.A\.|AG|Holdings?)\b.*$/i, '').replace(/\s+(Therapeutics|Medical|Pharmaceuticals?|Biosciences?)$/i, '').trim() || String(n || '');

function placeDeals(deals, { contexts = null, text = '', segments = null } = {}) {
  const segRows = (segments && segments.groups && segments.groups.segment) || [], areaRows = (segments && segments.groups && segments.groups.area) || [], prodRows = (segments && segments.groups && segments.groups.product) || [];
  const segByMember = new Map(segRows.map(r => [r.member, r.label]));
  const flat = String(text || '').replace(/\s+/g, ' ');
  return (deals || []).map(d => {
    const out = { ...d, segment: null, area: null, placed_by: null };
    // 1. XBRL: a context with this acquisition member and a segment member
    if (contexts && d.member) for (const c of contexts.values()) {
      const dims = c.dims || {}, acq = Object.entries(dims).find(([a]) => /BusinessAcquisitionAxis$/.test(a)), seg = Object.entries(dims).find(([a]) => /StatementBusinessSegmentsAxis$/.test(a));
      if (acq && seg && acq[1] === d.member && segByMember.has(seg[1])) { out.segment = segByMember.get(seg[1]); out.placed_by = 'XBRL context pairing the acquisition with a segment'; break; }
    }
    const sn = shortName(d.name).split(/\s+/)[0];
    if (!out.segment && sn.length >= 4) {
      // 2. "<deal> (PRODUCT)": the product's segment and area from the product table (most specific, so it is tried first)
      const m = new RegExp(`\\b${esc(sn)}[\\w\\s.-]{0,30}\\(([A-Z][A-Z0-9-]{2,})\\)`).exec(flat);
      const p = m && prodRows.find(r => norm(r.label) === norm(m[1]) || norm(r.label).startsWith(norm(m[1])));
      if (p) { out.segment = p.segment || null; out.area = p.area || null; out.product = p.label; out.placed_by = `10-K names ${p.label} as the acquired product`; }
      // 3. "<deal> ... in the <segment> business / segment" within one sentence
      if (!out.segment) for (const s of flat.match(new RegExp(`[^.]*\\b${esc(sn)}[^.]*\\.`, 'gi')) || []) {
        const hit = segRows.find(r => new RegExp(`\\bin (the )?${esc(r.label).replace(/ /g, '\\s?')}\\s+(business|segment)\\b`, 'i').test(s));
        if (hit) { out.segment = hit.label; out.placed_by = `10-K sentence: "...${s.trim().slice(0, 120)}..."`; break; }
      }
    }
    return out;
  });
}
function acquiredIn(moat, fyEnd, line = null) {
  const deals = (moat && moat.acquisitions && moat.acquisitions.deals) || [];
  if (!fyEnd) return [];
  const end = Date.parse(fyEnd), from = end - 2 * 365.25 * 86400e3;
  const inWindow = deals.filter(d => d && d.date && Date.parse(d.date) > from && Date.parse(d.date) <= end);
  if (!line) return inWindow.map(d => d.name).filter(Boolean);
  if (line.kind === 'product') return [];
  const areaRows = (moat && moat.segments && moat.segments.groups && moat.segments.groups.area) || [];
  const segOf = label => { const a = areaRows.find(r => norm(r.label) === norm(label)); return a ? a.segment : null; };
  const lineSeg = line.kind === 'segment' ? line.label : (line.segment || segOf(line.label)), lineArea = line.kind === 'area' ? line.label : null;
  return inWindow.filter(d => d.segment && norm(d.segment) === norm(lineSeg) && (!d.area || !lineArea || norm(d.area) === norm(lineArea))).map(d => d.name);
}
const acquiredNote = (moat, fyEnd, line = null) => { const n = acquiredIn(moat, fyEnd, line); return n.length ? ` (may include acquired revenue: ${n.slice(0, 3).join(', ')}${n.length > 3 ? ' and others' : ''})` : ''; };
module.exports = { acquiredIn, acquiredNote, placeDeals, shortName };
