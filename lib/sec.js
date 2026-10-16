'use strict';
const { ApiError } = require('./http');

// SEC requires a descriptive User-Agent that includes a contact email (requests without one are rejected on www.sec.gov).
// Override with the SEC_USER_AGENT env var in Vercel project settings.
const UA = process.env.SEC_USER_AGENT || 'AnalystTools/0.1 (educational test app; contact karimidriss068@gmail.com)';

// --- simple global limiter: starts at most one SEC request every ~125ms (<= 8 req/s) per instance ---
let nextSlot = 0;
async function slot() {
  const now = Date.now();
  const at = Math.max(now, nextSlot);
  nextSlot = at + 125;
  if (at > now) await new Promise(r => setTimeout(r, at - now));
}

const cache = new Map(); // url -> {t, v}
const inflight = new Map();

async function secFetch(url, { text = false, ttlMs = 6 * 3600e3, retries = 2 } = {}) {
  const hit = ttlMs ? cache.get(url) : null;
  if (hit && Date.now() - hit.t < ttlMs) return hit.v;
  if (inflight.has(url)) return inflight.get(url);
  const p = (async () => {
    let lastErr;
    for (let i = 0; i <= retries; i++) {
      await slot();
      let r;
      try {
        r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate' }, signal: AbortSignal.timeout(25000) });
      } catch (e) { lastErr = new ApiError(502, 'sec_unreachable', 'Could not reach SEC EDGAR: ' + e.message); continue; }
      if (r.status === 404) throw new ApiError(404, 'sec_not_found', 'SEC EDGAR has no data at ' + url.replace(/^https?:\/\//, '').slice(0, 80));
      if (r.status === 429 || r.status === 503 || r.status === 403) {
        lastErr = new ApiError(503, 'sec_rate_limited', `SEC EDGAR returned HTTP ${r.status} (rate limit / fair-access block). Try again in a minute.`);
        await new Promise(r2 => setTimeout(r2, 1200 * (i + 1)));
        continue;
      }
      if (!r.ok) { lastErr = new ApiError(502, 'sec_error', 'SEC EDGAR returned HTTP ' + r.status); continue; }
      const v = text ? await r.text() : await r.json();
      if (ttlMs) { cache.set(url, { t: Date.now(), v }); if (cache.size > 40) cache.delete(cache.keys().next().value); }
      return v;
    }
    throw lastErr || new ApiError(502, 'sec_error', 'SEC request failed');
  })();
  inflight.set(url, p);
  try { return await p; } finally { inflight.delete(url); }
}

const pad10 = c => String(c).padStart(10, '0');

let tickerMapP;
async function tickerMap() {
  if (!tickerMapP) tickerMapP = secFetch('https://www.sec.gov/files/company_tickers.json', { ttlMs: 24 * 3600e3 }).then(j => {
    const byTicker = new Map(), byCik = new Map();
    for (const k of Object.keys(j)) {
      const { cik_str, ticker, title } = j[k];
      const t = String(ticker).toUpperCase();
      byTicker.set(t, { cik: pad10(cik_str), ticker: t, name: title });
      if (!byCik.has(pad10(cik_str))) byCik.set(pad10(cik_str), { cik: pad10(cik_str), ticker: t, name: title });
    }
    return { byTicker, byCik };
  }).catch(e => { tickerMapP = null; throw e; });
  return tickerMapP;
}

function normTicker(t) {
  return String(t || '').trim().toUpperCase().replace(/\./g, '-').replace(/[^A-Z0-9-]/g, '');
}

async function resolveTicker(t) {
  const n = normTicker(t);
  if (!n) throw new ApiError(400, 'missing_ticker', 'A ticker is required (e.g. ticker=AAPL).');
  const m = await tickerMap();
  const hit = m.byTicker.get(n);
  if (!hit) throw new ApiError(404, 'unknown_ticker', `Ticker "${n}" was not found in SEC EDGAR's company_tickers.json (US-listed SEC registrants only).`);
  return hit;
}

const fetchSubmissions = cik => secFetch(`https://data.sec.gov/submissions/CIK${pad10(cik)}.json`, { ttlMs: 3 * 3600e3 });
const fetchFacts = cik => secFetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad10(cik)}.json`, { ttlMs: 0 });

// ---- Successor registrants ------------------------------------------------------------------------------------------------------------
// After a holding-company reorganisation (XOM 2026) the ticker maps to a NEW CIK. Older history stays under the predecessor's CIK, while
// the newest XBRL facts and some newer filings (8-Ks, earnings releases) are listed under the successor's CIK. When a pair is registered,
// getFacts / getSubmissions return the union of both records. Every merged fact keeps its own accession number, so sourcing stays exact.
const successorOf = new Map(); // predecessor CIK -> successor CIK
const filedUnder = new Map();  // accession -> CIK whose EDGAR folder holds the filing (only for filings that exist under the successor only)

function registerSuccessor(predecessorCik, successorCik) {
  successorOf.set(pad10(predecessorCik), pad10(successorCik));
}

// XBRL fact identity: the same fact can be listed under both CIKs.
const factKey = o => [o.accn, o.start || '', o.end, o.fp, o.form, o.frame || ''].join('|');

// Union of two companyfacts documents; where both list a fact, the first (predecessor) copy is kept.
function mergeFacts(primary, secondary) {
  const merged = { ...primary, facts: {} };
  const taxonomies = new Set([...Object.keys(primary.facts || {}), ...Object.keys(secondary.facts || {})]);
  for (const taxonomy of taxonomies) {
    const A = (primary.facts || {})[taxonomy] || {}, B = (secondary.facts || {})[taxonomy] || {};
    merged.facts[taxonomy] = {};
    for (const tag of new Set([...Object.keys(A), ...Object.keys(B)])) {
      const unitsA = (A[tag] || {}).units || {}, unitsB = (B[tag] || {}).units || {};
      const units = {};
      for (const unit of new Set([...Object.keys(unitsA), ...Object.keys(unitsB)])) {
        const seen = new Set();
        units[unit] = [...(unitsA[unit] || []), ...(unitsB[unit] || [])].filter(o => { const k = factKey(o); if (seen.has(k)) return false; seen.add(k); return true; });
      }
      merged.facts[taxonomy][tag] = { ...(A[tag] || B[tag]), units };
    }
  }
  return merged;
}

// The submissions "recent" block is column-oriented; merge it row by row, newest filing first.
function mergeSubmissions(primary, secondary, secondaryCik) {
  const a = primary.filings && primary.filings.recent, b = secondary.filings && secondary.filings.recent;
  if (!a || !b) return primary;
  const columns = Object.keys(a).filter(k => Array.isArray(a[k]));
  const rowsOf = (recent, i) => Object.fromEntries(columns.map(k => [k, (recent[k] || [])[i] ?? '']));
  const rows = a.accessionNumber.map((_, i) => rowsOf(a, i));
  const have = new Set(a.accessionNumber);
  b.accessionNumber.forEach((accn, i) => {
    if (have.has(accn)) return;
    rows.push(rowsOf(b, i));
    filedUnder.set(accn, pad10(secondaryCik));
  });
  rows.sort((x, y) => String(y.filingDate).localeCompare(String(x.filingDate))); // stable: ties keep predecessor order
  const recent = Object.fromEntries(columns.map(k => [k, rows.map(r => r[k])]));
  return { ...primary, filings: { ...primary.filings, recent }, mergedSuccessor: pad10(secondaryCik) };
}

async function getSubmissions(cik) {
  const own = await fetchSubmissions(cik);
  const successor = successorOf.get(pad10(cik));
  if (!successor) return own;
  try { return mergeSubmissions(own, await fetchSubmissions(successor), successor); } catch (e) { return own; } // best effort: the predecessor record alone is still valid
}

async function getFacts(cik) {
  const own = await fetchFacts(cik);
  const successor = successorOf.get(pad10(cik));
  if (!successor) return own;
  try { return { ...mergeFacts(own, await fetchFacts(successor)), mergedSuccessor: successor }; } catch (e) { return own; }
}

// EDGAR serves a filing under the folder of a registrant on that filing; a filing that exists only under the successor must use its CIK.
function filingUrl(cik, accn) {
  const folder = filedUnder.get(String(accn)) || cik;
  return `https://www.sec.gov/Archives/edgar/data/${Number(folder)}/${String(accn).replace(/-/g, '')}/`;
}

async function pmap(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = { ok: true, v: await fn(items[k], k) }; } catch (e) { out[k] = { ok: false, e }; } }
  }));
  return out;
}

module.exports = { UA, secFetch, tickerMap, resolveTicker, normTicker, getSubmissions, getFacts, filingUrl, pad10, pmap, registerSuccessor, mergeFacts, mergeSubmissions };
