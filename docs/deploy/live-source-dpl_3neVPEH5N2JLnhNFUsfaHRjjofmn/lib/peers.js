'use strict';
const { secFetch, tickerMap, pad10 } = require('./sec');

async function cikBySic(sic, maxPages = 12) {
  const ciks = new Set();
  for (let p = 0; p < maxPages; p++) {
    const url = `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&SIC=${encodeURIComponent(sic)}&type=10-K&owner=include&count=100&start=${p * 100}&output=atom`;
    const xml = await secFetch(url, { text: true, ttlMs: 24 * 3600e3 });
    const found = [...xml.matchAll(/<cik>(\d+)<\/cik>/g)].map(m => pad10(m[1]));
    found.forEach(c => ciks.add(c));
    if (found.length < 100) break;
  }
  return ciks;
}

async function frame(tag, unit, period) {
  try {
    const j = await secFetch(`https://data.sec.gov/api/xbrl/frames/us-gaap/${tag}/${unit}/${period}.json`, { ttlMs: 24 * 3600e3 });
    return j.data || [];
  } catch (e) { return []; }
}

// size proxy by CIK: latest full calendar-year revenue (XBRL frames); total assets for financial SIC codes.
async function sizeProxy(financial) {
  const out = new Map();
  const year = new Date().getFullYear() - 1;
  const sets = financial
    ? [['Assets', 'USD', `CY${year}Q4I`]]
    : [['RevenueFromContractWithCustomerExcludingAssessedTax', 'USD', `CY${year}`], ['Revenues', 'USD', `CY${year}`], ['SalesRevenueNet', 'USD', `CY${year}`]];
  for (const [tag, unit, per] of sets) {
    const rows = await frame(tag, unit, per);
    for (const r of rows) { const c = pad10(r.cik); if (!out.has(c) || r.val > out.get(c)) out.set(c, r.val); }
  }
  return { sizes: out, label: financial ? `total assets at ${year}-12-31 as reported to the SEC` : `calendar-${year} revenue as reported to the SEC` };
}

function scoreCandidate(row, target, sizeLabel) {
  const exact = /^exact SIC/.test(row.sic_match);
  const sicBase = exact ? 100 : 70;
  const size_distance = (target && row.size > 0) ? Math.abs(Math.log(row.size / target)) : null;
  // 0-100 scale (audit 2026-10-06: very different sizes gave negative scores); ties at 0 are ordered by size_distance
  const score = size_distance == null ? sicBase : Math.max(0, Math.round((sicBase - size_distance * 10) * 100) / 100);
  const ratio = size_distance == null ? null : row.size / target;
  const sizeNote = size_distance == null
    ? 'target size not available; ranked by industry code only'
    : Math.abs(ratio - 1) < 0.05 ? `about the same size as the target (${sizeLabel})`
      : `${(ratio >= 1 ? ratio : 1 / ratio).toFixed(1)}x ${ratio >= 1 ? 'larger' : 'smaller'} than the target (${sizeLabel})`;
  const code = String(row.sic_match || '').replace(/^(exact|sibling) SIC /, '');
  const reason = `${exact ? 'same SEC industry code ' + code : 'related SEC industry code (' + code + ')'}; ${sizeNote}`;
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
  pooled.sort((a, b) => (b.score - a.score) || ((a.size_distance == null ? 1e9 : a.size_distance) - (b.size_distance == null ? 1e9 : b.size_distance)) || a.ticker.localeCompare(b.ticker));
  pooled = pooled.slice(0, lim);
  return {
    ok: true,
    candidates: pooled,
    sizeLabel: sz.label,
    targetSize: target == null ? null : target,
    exact_sic_count: exact.length,
    sibling_count: sibling.length,
    limit: lim,
    note: 'Candidates ranked by SEC industry-code match and closeness in size. Score 0-100: 100 = same industry code and same size; each ~2.7x size gap costs 10 points; a related (same 3-digit group) industry code starts at 70. Nothing is applied automatically: choose peers to pin them. Not investment advice.',
  };
}

// returns peers nearest in size to the target: exact SIC first, then sibling SIC codes in the same 3-digit group if short
async function pickPeers({ sic, cik, financial, targetSizeFallback, n }) {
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
    if (target) list.sort((a, b) => Math.abs(Math.log(a.size / target)) - Math.abs(Math.log(b.size / target)));
    return list;
  };
  const exact = mk(cands, 'exact SIC ' + sic);
  let out = exact.slice(0, n), widened = false;
  if (out.length < n) {
    const base = String(sic).slice(0, 3);
    const sibs = [];
    for (let d = 0; d < 10; d++) { const code = base + d; if (code !== String(sic)) sibs.push(code); }
    const sets = await Promise.all(sibs.map(c => cikBySic(c, 6).catch(() => new Set())));
    const all = new Set(); sets.forEach(x => x.forEach(c => all.add(c)));
    const have = new Set(out.map(o => o.cik));
    const extra = mk(all, 'sibling SIC ' + base + 'x').filter(o => !have.has(o.cik));
    // union ranked by size closeness, with a 1.0 log-unit (~2.7x size) penalty for sibling-SIC candidates so close exact matches win
    // but a tiny exact-SIC micro-cap does not beat a similarly sized sibling (audit 2026-10-06: AAPL)
    out = out.concat(extra); widened = true;
    if (target) { const d = o => Math.abs(Math.log(o.size / target)) + (/^exact/.test(o.sic_match || '') ? 0 : 1); out.sort((a, b) => d(a) - d(b)); }
    out = out.slice(0, n);
  }
  return { peers: out, sizeLabel: sz.label, candidates: exact.length, widened, targetSize: target };
}

module.exports = { pickPeers, listPeerCandidates, scoreCandidate, cikBySic };
