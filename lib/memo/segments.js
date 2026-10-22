'use strict';
// Segment / product / geography revenue from a filing's inline XBRL (10-K main document). Dimensional facts are not in the
// companyfacts API, so this reads the iXBRL contexts + ix:nonFraction facts. Values are exactly as tagged (scale and sign applied); no estimates.
const DAY = 86400000;
const REVENUE_TAGS = ['us-gaap:RevenueFromContractWithCustomerExcludingAssessedTax', 'us-gaap:Revenues', 'us-gaap:SalesRevenueNet', 'us-gaap:RevenueFromContractWithCustomerIncludingAssessedTax'];
const AXES = { 'us-gaap:SubsegmentsAxis': 'subsegment', 'us-gaap:StatementBusinessSegmentsAxis': 'segment', 'srt:ProductOrServiceAxis': 'product', 'us-gaap:ProductOrServiceAxis': 'product', 'srt:StatementGeographicalAxis': 'geography', 'us-gaap:StatementGeographicalAxis': 'geography' };
// issuer-specific axes that group products (ABBV KeyProductPortfolioAxis, ...) play the role of a sub-segment (therapeutic area / product line)
const SUBSEGMENT_AXIS = /(Portfolio|ProductLine|ProductCategor|ProductGroup|TherapeuticArea|BusinessLine|Franchise|ProductFamily)[A-Za-z]*Axis$/;
const roleOfAxis = a => AXES[a] || (SUBSEGMENT_AXIS.test(a) ? 'subsegment' : null);
const ENT = { '&amp;': '&', '&#38;': '&', '&nbsp;': ' ', '&#160;': ' ', '&lt;': '<', '&gt;': '>' };
const strip = s => String(s).replace(/<[^>]+>/g, '').replace(/&#?\w+;/g, m => ENT[m] || '').trim();
const attr = (tag, name) => { const m = new RegExp('\\b' + name + '="([^"]*)"', 'i').exec(tag); return m ? m[1] : null; };

function parseContexts(html) {
  const out = new Map();
  for (const m of html.matchAll(/<xbrli:context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/xbrli:context>/gi)) {
    const body = m[2];
    const start = (/<xbrli:startDate>([^<]+)</i.exec(body) || [])[1] || null, end = (/<xbrli:endDate>([^<]+)</i.exec(body) || [])[1] || null, inst = (/<xbrli:instant>([^<]+)</i.exec(body) || [])[1] || null;
    const dims = {};
    for (const d of body.matchAll(/<xbrldi:explicitMember[^>]*dimension="([^"]+)"[^>]*>([^<]+)</gi)) dims[d[1]] = d[2].trim();
    const typed = /<xbrldi:typedMember/i.test(body);
    out.set(m[1], { start, end, instant: inst, dims, typed });
  }
  return out;
}

function parseFacts(html, names) {
  const want = new Set(names);
  const out = [];
  for (const m of html.matchAll(/<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/gi)) {
    const a = m[1];
    const name = attr(a, 'name');
    if (!want.has(name)) continue;
    const raw = strip(m[2]);
    const fmt = attr(a, 'format') || '';
    let v;
    if (/zerodash|fixed-zero/i.test(fmt) || /^[-–—]+$/.test(raw)) v = 0;
    else { const n = Number(raw.replace(/[,\s$]/g, '')); if (!isFinite(n) || raw === '') continue; v = n; }
    const scale = Number(attr(a, 'scale') || 0);
    v = v * Math.pow(10, scale);
    if (attr(a, 'sign') === '-') v = -v;
    const dec = attr(a, 'decimals');
    out.push({ name, contextRef: attr(a, 'contextRef'), unitRef: attr(a, 'unitRef'), value: v, id: attr(a, 'id'), decimals: dec == null ? null : /^inf/i.test(dec) ? Infinity : Number(dec) });
  }
  return out;
}

const humanize = mem => {
  const s = String(mem).replace(/^[\w-]+:/, '').replace(/Member$/, '');
  return s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').replace(/\bU S\b/g, 'U.S.').replace(/^Non Us$/, 'Non-U.S.').replace(/^Us$/, 'U.S.').replace(/^US$/, 'U.S.').trim();
};
const days = c => (Date.parse(c.end + 'T00:00:00Z') - Date.parse(c.start + 'T00:00:00Z')) / DAY;

// fyEnd: YYYY-MM-DD of the fiscal year to break down. Returns groups keyed by axis kind with member rows (current + prior year).
function revenueBreakdown(html, fyEnd) {
  const ctx = parseContexts(html);
  const facts = parseFacts(html, REVENUE_TAGS);
  const priorEnd = new Date(Date.parse(fyEnd + 'T00:00:00Z') - 364 * DAY).toISOString().slice(0, 10);
  const near = (a, b, d) => Math.abs(Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) <= d * DAY;
  const rows = [];
  for (const f of facts) {
    const c = ctx.get(f.contextRef);
    if (!c || !c.start || !c.end || c.typed) continue;
    const d = days(c);
    if (d < 340 || d > 380) continue;
    const period = near(c.end, fyEnd, 3) ? 'cur' : near(c.end, priorEnd, 8) ? 'prior' : null;
    if (!period) continue;
    // a fact tagged "operating segments" (ConsolidationItemsAxis = OperatingSegmentsMember) AND a segment member is the segment's own figure (PepsiCo
    // tags its segments this way); the consolidation qualifier is not a second breakdown. Eliminations and other consolidation members stay excluded.
    const all = Object.entries(c.dims), dims = all.filter(([a, m]) => !(/ConsolidationItemsAxis$/.test(a) && /OperatingSegmentsMember$/.test(m)));
    rows.push({ name: f.name, value: f.value, period, dims: Object.fromEntries(dims), nd: dims.length, id: f.id, qual: dims.length !== all.length });
  }
  // consolidated total: no dimensions, preferred tag order
  let total = null;
  for (const tag of REVENUE_TAGS) { const r = rows.find(x => x.nd === 0 && x.name === tag && x.period === 'cur'); if (r) { total = r; break; } }
  const priorTotal = total ? rows.find(x => x.nd === 0 && x.name === total.name && x.period === 'prior') : null;
  const kinds = { segment: new Map(), area: new Map(), product: new Map(), geography: new Map() };
  const put = (map, key, label, r, extra = {}) => {
    const e = map.get(key) || { key, label, member: key.split('|').pop(), current: null, prior: null, ...extra };
    if (r.period === 'cur') e.current = e.current == null ? r.value : e.current; else e.prior = e.prior == null ? r.value : e.prior;
    map.set(key, e);
  };
  const byRole = (r, role) => { const k = Object.keys(r.dims).find(x => roleOfAxis(x) === role); return k ? r.dims[k] : null; };
  for (const r of rows) {
    if (total && r.name !== total.name) continue; // one revenue tag, no mixing
    const ks = Object.keys(r.dims);
    if (!ks.length || !ks.every(x => roleOfAxis(x))) continue; // other axes (consolidation, etc.) are not breakdowns
    const roles = ks.map(x => roleOfAxis(x)).sort().join('+');
    if (r.qual && roles !== 'segment') continue; // the relaxation is for a plain segment axis only
    // subtotal members ("Reportable Segment Aggregation Before Other Operating Segment", segment totals) are sums of other members, not a business line
    if (Object.values(r.dims).some(m => /ReportableSegmentAggregation|AggregationBeforeOther|SegmentsTotalMember$|TotalSegments?Member$/i.test(m))) continue;
    const seg = byRole(r, 'segment'), sub = byRole(r, 'subsegment'), prod = byRole(r, 'product'), geo = byRole(r, 'geography');
    if (roles === 'segment') put(kinds.segment, seg, humanize(seg), r);
    else if (roles === 'geography') put(kinds.geography, geo, humanize(geo), r);
    else if (roles === 'segment+subsegment') put(kinds.area, seg + '|' + sub, humanize(sub), r, { segment: humanize(seg) });
    else if (roles === 'product+segment+subsegment') put(kinds.product, seg + '|' + sub + '|' + prod, humanize(prod), r, { segment: humanize(seg), area: humanize(sub) });
    else if (roles === 'product+segment') put(kinds.product, seg + '||' + prod, humanize(prod), r, { segment: humanize(seg), area: null });
    else if (roles === 'product+subsegment') put(kinds.product, '||' + sub + '|' + prod, humanize(prod), r, { segment: null, area: humanize(sub) });
    else if (roles === 'subsegment') put(kinds.area, '|' + sub, humanize(sub), r, { segment: null });
    else if (roles === 'product') put(kinds.product, '||' + prod, humanize(prod), r, { segment: null, area: null }); // single-segment issuers (ABBV): products only
  }
  const finish = (map) => [...map.values()].filter(e => e.current != null).map(e => ({ ...e, growth: e.prior ? e.current / e.prior - 1 : null, share: total && total.value ? e.current / total.value : null })).sort((a, b) => b.current - a.current);
  const out = { fy_end: fyEnd, total: total ? total.value : null, prior_total: priorTotal ? priorTotal.value : null, tag: total ? total.name : null, groups: {}, checks: [] };
  for (const k of Object.keys(kinds)) { const g = finish(kinds[k]); if (g.length) out.groups[k] = g; }
  if (total) {
    for (const k of ['segment', 'geography', 'area']) {
      const g = out.groups[k]; if (!g) continue;
      const sum = g.reduce((x, y) => x + y.current, 0), diff = sum / total.value - 1, ok = Math.abs(diff) < 0.005;
      out.checks.push({ group: k, sum, total: total.value, diff_pct: diff, status: ok ? 'RECONCILES' : 'DOES_NOT_ADD_UP', detail: ok ? 'Members add to the consolidated total.' : `Members sum to ${(sum / 1e6).toFixed(0)}m vs consolidated ${(total.value / 1e6).toFixed(0)}m (${(diff * 100).toFixed(1)}%): members may overlap, exclude other revenue or be a partial disclosure.` });
    }
    if (out.groups.product) { const sum = out.groups.product.reduce((x, y) => x + y.current, 0); out.checks.push({ group: 'product', sum, total: total.value, diff_pct: sum / total.value - 1, status: 'COVERAGE', detail: `Individually disclosed products add to ${(sum / 1e6).toFixed(0)}m = ${(sum / total.value * 100).toFixed(1)}% of consolidated revenue; the remainder is not broken out by the company.` }); }
  }
  return out;
}

module.exports = { parseContexts, parseFacts, revenueBreakdown, humanize };
