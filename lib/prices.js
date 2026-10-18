'use strict';
// Price data. Order: Tiingo (if TIINGO_API_KEY set) -> Yahoo Finance public chart endpoint (keyless, UNOFFICIAL).
// NOTE: Stooq now puts its CSV download behind a JavaScript anti-bot check, so it is not used.
// Yahoo's endpoint is undocumented; its terms restrict automated/commercial use. It is used here only as a
// best-effort keyless feed for testing. Set TIINGO_API_KEY (free tier) for a sanctioned source, or YAHOO_DISABLED=1 to turn Yahoo off.
const { ApiError } = require('./http');
const { T, withDeadline } = require('./timeouts');

const cache = new Map();
const UA = 'Mozilla/5.0 (compatible; AnalystTools/0.1; educational test app)';

async function yahooChart(sym, range) {
  let lastErr;
  for (const host of ['query1', 'query2']) {
    const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d&events=div%2Csplit&includeAdjustedClose=true`;
    let r;
    try { r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(T.priceAttemptMs()) }); }
    catch (e) { lastErr = new ApiError(502, 'price_feed_unreachable', 'Price feed unreachable: ' + e.message); continue; }
    if (r.status === 404) throw new ApiError(404, 'no_price_data', `No price data found for "${sym}" on the free price feed.`);
    if (r.status === 429 || r.status === 403) { lastErr = new ApiError(503, 'price_rate_limited', `Free price feed returned HTTP ${r.status} (rate limit/blocked). Price-dependent fields are unavailable right now.`); continue; }
    if (!r.ok) { lastErr = new ApiError(502, 'price_feed_error', 'Price feed HTTP ' + r.status); continue; }
    const j = await r.json();
    const res = j.chart && j.chart.result && j.chart.result[0];
    if (!res) throw new ApiError(404, 'no_price_data', `No price data found for "${sym}" on the free price feed.`);
    const ts = res.timestamp || [];
    const q = (res.indicators.quote && res.indicators.quote[0]) || {};
    const adj = res.indicators.adjclose && res.indicators.adjclose[0] && res.indicators.adjclose[0].adjclose;
    const hist = [];
    for (let i = 0; i < ts.length; i++) {
      const c = q.close && q.close[i];
      if (c == null) continue;
      hist.push({ d: new Date(ts[i] * 1000).toISOString().slice(0, 10), c, a: adj && adj[i] != null ? adj[i] : c });
    }
    return {
      symbol: res.meta.symbol, currency: res.meta.currency, name: res.meta.longName || res.meta.shortName || null,
      price: res.meta.regularMarketPrice, instrumentType: res.meta.instrumentType || null, asOf: res.meta.regularMarketTime ? new Date(res.meta.regularMarketTime * 1000).toISOString() : null,
      source: 'Yahoo Finance public chart endpoint (unofficial, keyless; delayed/unaudited)', history: hist,
    };
  }
  throw lastErr;
}

async function tiingo(sym, range) {
  const key = process.env.TIINGO_API_KEY;
  const start = new Date(Date.now() - (range === '5d' ? 10 : range === '1y' ? 400 : 800) * 86400000).toISOString().slice(0, 10);
  const url = `https://api.tiingo.com/tiingo/daily/${encodeURIComponent(sym)}/prices?startDate=${start}&token=${key}`;
  const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(T.priceAttemptMs()) });
  if (!r.ok) throw new ApiError(r.status === 404 ? 404 : 502, 'price_feed_error', 'Tiingo HTTP ' + r.status);
  const rows = await r.json();
  if (!rows.length) throw new ApiError(404, 'no_price_data', `No Tiingo data for ${sym}`);
  const hist = rows.map(x => ({ d: x.date.slice(0, 10), c: x.close, a: x.adjClose }));
  const last = rows[rows.length - 1];
  return { symbol: sym, currency: 'USD', name: null, price: last.close, asOf: last.date, source: 'Tiingo end-of-day (free tier)', history: hist };
}

// range: '5d' | '1y' | '2y'
async function getPrices(sym, range = '5d') {
  const key = sym + '|' + range;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 15 * 60e3) return hit.v;
  let v, err;
  const fetchPrice = async () => {
  if (process.env.TIINGO_API_KEY) { try { v = await tiingo(sym, range); } catch (e) { err = e; } }
  if (!v && process.env.YAHOO_DISABLED !== '1') { try { v = await yahooChart(sym, range); } catch (e) { err = e; } }
  if (!v) throw err || new ApiError(503, 'no_price_feed', 'No price feed is enabled.');
  };
  await withDeadline(fetchPrice, T.priceDeadlineMs(), 'price_timeout', `The price feed did not answer within ${Math.round(T.priceDeadlineMs() / 1000)} s; price-dependent fields are unavailable.`);
  cache.set(key, { t: Date.now(), v });
  if (cache.size > 100) cache.delete(cache.keys().next().value);
  return v;
}

module.exports = { getPrices };
