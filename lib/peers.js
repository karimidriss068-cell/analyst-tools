'use strict';
const { secFetch, tickerMap, pad10 } = require('./sec');

const { cachedLoad } = require('./persist');
const { ApiError } = require('./http');

// Lists that change rarely are cached (memory, temp, shipped files) and re-read with retries; a failure falls back to the last good copy, labelled in `log`.
async function cikBySic(sic, maxPages = 40, log = null) {
  // a list read with a page cap is stored with the cap and a "truncated" flag: it serves any request for the same or fewer pages, and a request for more pages re-reads it
  const r = await cachedLoad({
    ns: 'sic', key: String(sic), ttlMs: 7 * 24 * 3600e3, label: `industry list SIC ${sic}`, log,
    accept: v => v && Array.isArray(v.ciks) && (!v.truncated || v.pages >= maxPages),
    loader: async () => {
      const ciks = new Set(); let truncated = false;
      for (let p = 0; p < maxPages; p++) {
        const url = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&SIC=${encodeURIComponent(sic)}&type=10-K&owner=include&count=100&start=${p * 100}&output=atom`;
        const xml = await secFetch(url, { text: true, ttlMs: 24 * 3600e3 });
        const found = [...xml.matchAll(/<cik>(\d+)<\/cik>/g)].map(m => pad10(m[1]));
        found.forEach(c => ciks.add(c));
        if (found.length < 100) break;
        if (p === maxPages - 1) truncated = true;
      }
      return { ciks: [...ciks], pages: maxPages, truncated };
    },
  });
  return new Set(r.value.ciks);
}

// an absent tag for a period is an empty frame; any other failure is a failure (it used to be swallowed, which made the candidate list silently empty)
async function frame(tag, unit, period) {
  try {
    const j = await secFetch(`https://data.sec.gov/api/xbrl/frames/us-gaap/${tag}/${unit}/${period}.json`, { ttlMs: 24 * 3600e3 });
    return j.data || [];
  } catch (e) { if (e && e.code === 'sec_not_found') return []; throw e; }
}

// size proxy by CIK: latest full calendar-year revenue (XBRL frames); total assets for financial SIC codes. Cached as a compact table.
async function sizeProxy(financial, log = null) {
  const year = new Date().getFullYear() - 1;
  const sets = financial
    ? [['Assets', 'USD', `CY${year}Q4I`]]
    : [['RevenueFromContractWithCustomerExcludingAssessedTax', 'USD', `CY${year}`], ['Revenues', 'USD', `CY${year}`], ['SalesRevenueNet', 'USD', `CY${year}`]];
  const r = await cachedLoad({
    ns: 'sizes', key: `${financial ? 'assets' : 'revenue'}-${year}`, ttlMs: 3 * 24 * 3600e3, label: `size table ${financial ? 'assets' : 'revenue'} ${year}`, log,
    loader: async () => {
      const out = new Map();
      for (const [tag, unit, per] of sets) for (const row of await frame(tag, unit, per)) { const c = pad10(row.cik); if (!out.has(c) || row.val > out.get(c)) out.set(c, row.val); }
      if (!out.size) throw new ApiError(502, 'sizes_unavailable', `The XBRL frames for ${per0(sets)} returned no companies, so peers cannot be ranked by size.`);
      return [...out.entries()];
    },
  });
  return { sizes: new Map(r.value), label: financial ? `total assets, ${year}-12-31 (XBRL frames)` : `calendar-${year} revenue (XBRL frames)`, source: r.source, saved_at: r.saved_at };
}
const per0 = sets => sets.map(x => x[0] + ' ' + x[2]).join(', ');

function scoreCandidate(row, target, sizeLabel) {
  const exact = /^exact SIC/.test(row.sic_match);
  const sicBase = exact ? 100 : 70;
  const size_distance = (target && row.size > 0) ? Math.abs(Math.log(row.size / target)) : null;
  const score = size_distance == null ? sicBase : Math.round((sicBase - size_distance * 10) * 100) / 100;
  const sizeNote = size_distance == null
    ? 'target size not available; ranked by SIC only'
    : `size distance ${size_distance.toFixed(2)} log vs target (${sizeLabel})`;
  const reason = `${row.sic_match}; ${sizeNote}`;
  return { ...row, size_distance, score, reason };
}

// Scored candidate list for editable peer UI (goal 5). Never silently swaps peers after assemble.
async function listPeerCandidates({ sic, cik, financial, targetSizeFallback, limit = 25 }) {
  const lim = Math.max(1, Math.min(50, Number(limit) || 25));
  const [cands, tm, sz] = await Promise.all([cikBySic(sic), tickerMap(), sizeProxy(financial)]);
  const self = pad10(cik);
  const target = sz.sizes.get(self) || targetSizeFallback;
  const mk = (set, match) => {
    const list = [];
    for (const c of set) {
      if (c === self) continue;
      const tk = tm.byCik.get(c); const size = sz.sizes.get(c);
      if (!tk || !size || size <= 0 || /-(P[A-Z]{0,2}|WS?|U|R|RT)$/.test(tk.ticker)) continue;
      list.push({ ticker: tk.ticker, name: tk.name, cik: c, size, sic_match: match });
    }
    return list;
  };
  const exact = mk(cands, 'exact SIC ' + sic);
  const base = String(sic).slice(0, 3);
  const sibs = [];
  for (let d = 0; d < 10; d++) { const code = base + d; if (code !== String(sic)) sibs.push(code); }
  const sets = await Promise.all(sibs.map(c => cikBySic(c, 6).catch(() => new Set())));
  const all = new Set(); sets.forEach(x => x.forEach(c => all.add(c)));
  const have = new Set(exact.map(o => o.cik));
  const sibling = mk(all, 'sibling SIC ' + base + 'x').filter(o => !have.has(o.cik));
  let pooled = exact.concat(sibling).map(r => scoreCandidate(r, target, sz.label));
  pooled.sort((a, b) => (b.score - a.score) || a.ticker.localeCompare(b.ticker));
  pooled = pooled.slice(0, lim);
  return {
    ok: true,
    candidates: pooled,
    sizeLabel: sz.label,
    targetSize: target == null ? null : target,
    exact_sic_count: exact.length,
    sibling_count: sibling.length,
    limit: lim,
    note: 'Candidates ranked by SIC match + size proximity. Selection is not automatic after assemble; pass ?peers= to pin. Not investment advice.',
  };
}

// returns peers nearest in size to the target: exact SIC first, then sibling SIC codes in the same 3-digit group if short
async function pickPeers({ sic, cik, financial, targetSizeFallback, n, exactOnly = false, log = null }) {
  const [cands, tm, sz] = await Promise.all([cikBySic(sic, 40, log), tickerMap(), sizeProxy(financial, log)]);
  const self = pad10(cik);
  const target = sz.sizes.get(self) || targetSizeFallback;
  const mk = (set, match) => {
    const list = [];
    for (const c of set) {
      if (c === self) continue;
      const tk = tm.byCik.get(c); const size = sz.sizes.get(c);
      if (!tk || !size || size <= 0 || /-(P[A-Z]{0,2}|WS?|U|R|RT)$/.test(tk.ticker)) continue;
      list.push({ ticker: tk.ticker, name: tk.name, cik: c, size, sic_match: match });
    }
    if (target) list.sort((a, b) => Math.abs(Math.log(a.size / target)) - Math.abs(Math.log(b.size / target)));
    return list;
  };
  const exact = mk(cands, 'exact SIC ' + sic);
  let out = exact.slice(0, n), widened = false;
  if (out.length < n && !exactOnly) {
    const base = String(sic).slice(0, 3);
    const sibs = [];
    for (let d = 0; d < 10; d++) { const code = base + d; if (code !== String(sic)) sibs.push(code); }
    const sets = await Promise.all(sibs.map(c => cikBySic(c, 6, log).catch(() => new Set())));
    const all = new Set(); sets.forEach(x => x.forEach(c => all.add(c)));
    const have = new Set(out.map(o => o.cik));
    const extra = mk(all, 'sibling SIC ' + base + 'x').filter(o => !have.has(o.cik));
    out = out.concat(extra); widened = true;
    if (target) out.sort((a, b) => Math.abs(Math.log(a.size / target)) - Math.abs(Math.log(b.size / target)));
    out = out.slice(0, n);
  }
  return { peers: out, sizeLabel: sz.label, candidates: exact.length, widened, targetSize: target };
}

// The wider industry group (first three digits of the SIC code, e.g. 357x) read IN FULL, nearest in size to the target first, skipping tickers already considered.
// pickPeers adds sibling codes only when the same-code list is short; this is for the case where the same-code list was long but its candidates failed the screens.
async function pickGroupPeers({ sic, cik, financial, targetSizeFallback, n, skip = new Set(), log = null }) {
  const [cands, tm, sz] = await Promise.all([cikBySic(sic, 40, log), tickerMap(), sizeProxy(financial, log)]);
  const self = pad10(cik), base = String(sic).slice(0, 3);
  const target = sz.sizes.get(self) || targetSizeFallback;
  const codes = [String(sic)], failed = [];
  for (let d = 0; d < 10; d++) { const code = base + d; if (code !== String(sic)) codes.push(code); }
  const sets = await Promise.all(codes.map(c => (c === String(sic) ? Promise.resolve(cands) : cikBySic(c, 6, log).catch(e => { failed.push(c); return new Set(); }))));
  const seen = new Set(), list = [];
  sets.forEach((set, i) => {
    for (const c of set) {
      if (c === self || seen.has(c)) continue; seen.add(c);
      const tk = tm.byCik.get(c); const size = sz.sizes.get(c);
      if (!tk || !size || size <= 0 || /-(P[A-Z]{0,2}|WS?|U|R|RT)$/.test(tk.ticker) || skip.has(tk.ticker)) continue;
      list.push({ ticker: tk.ticker, name: tk.name, cik: c, size, sic_match: (codes[i] === String(sic) ? 'exact SIC ' : 'sibling SIC ') + (codes[i] === String(sic) ? sic : base + 'x') });
    }
  });
  if (target) list.sort((a, b) => Math.abs(Math.log(a.size / target)) - Math.abs(Math.log(b.size / target)) || a.ticker.localeCompare(b.ticker));
  return { peers: list.slice(0, n), group: base + 'x', candidates: list.length, codes, failed_codes: failed, sizeLabel: sz.label, targetSize: target };
}

module.exports = { pickPeers, pickGroupPeers, listPeerCandidates, scoreCandidate, cikBySic, _sizeProxy: sizeProxy };
