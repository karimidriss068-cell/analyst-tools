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

const getSubmissions = cik => secFetch(`https://data.sec.gov/submissions/CIK${pad10(cik)}.json`, { ttlMs: 3 * 3600e3 });
const getFacts = cik => secFetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad10(cik)}.json`, { ttlMs: 0 });

function filingUrl(cik, accn) {
  return `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${String(accn).replace(/-/g, '')}/`;
}

async function pmap(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; try { out[k] = { ok: true, v: await fn(items[k], k) }; } catch (e) { out[k] = { ok: false, e }; } }
  }));
  return out;
}

module.exports = { UA, secFetch, tickerMap, resolveTicker, normTicker, getSubmissions, getFacts, filingUrl, pad10, pmap };
