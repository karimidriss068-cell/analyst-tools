'use strict';
// Acquisitions that can be inside a year's growth: deals (lib/memo/acquisitions.js, from the 10-K and 8-K Item 2.01) dated from the start of the prior
// fiscal year up to this fiscal year-end. Growth in those years may include acquired revenue; the memo says so next to the growth figure, by name.
function acquiredIn(moat, fyEnd) {
  const deals = (moat && moat.acquisitions && moat.acquisitions.deals) || [];
  if (!fyEnd) return [];
  const end = Date.parse(fyEnd), from = end - 2 * 365.25 * 86400e3;
  return deals.filter(d => d && d.date && Date.parse(d.date) > from && Date.parse(d.date) <= end).map(d => d.name).filter(Boolean);
}
const acquiredNote = (moat, fyEnd) => { const n = acquiredIn(moat, fyEnd); return n.length ? ` (may include acquired revenue: ${n.slice(0, 3).join(', ')}${n.length > 3 ? ' and others' : ''})` : ''; };
module.exports = { acquiredIn, acquiredNote };
