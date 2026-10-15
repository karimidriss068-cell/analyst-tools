'use strict';
// SEC-polite HTTP client: declared User-Agent (with a contact), <= ~7 requests/second, retries with exponential backoff + jitter
// (honours Retry-After), conditional GETs (ETag / If-Modified-Since) backed by an on-disk cache so unchanged files are not re-downloaded.
const fs = require('fs'), path = require('path'), crypto = require('crypto');

class SecHttpError extends Error { constructor(status, url, msg) { super(msg); this.status = status; this.url = url; } }
const sha1 = s => crypto.createHash('sha1').update(s).digest('hex');
const sleepDefault = ms => new Promise(r => setTimeout(r, ms));

function createFetcher({ userAgent, cacheDir, minIntervalMs = 150, retries = 4, baseDelayMs = 1000, timeoutMs = 120000, fetchImpl = fetch, sleep = sleepDefault, now = Date.now, random = Math.random } = {}) {
  if (!userAgent || !/@/.test(userAgent)) throw new Error('SEC requires a descriptive User-Agent that includes a contact email (set SEC_USER_AGENT="Name contact@example.com").');
  if (cacheDir) fs.mkdirSync(cacheDir, { recursive: true });
  let nextSlot = 0;
  const stats = { requests: 0, cache_hits_304: 0, retries: 0, bytes: 0 };
  const slot = async () => { const t = now(); const at = Math.max(t, nextSlot); nextSlot = at + minIntervalMs; if (at > t) await sleep(at - t); };
  const paths = url => { const k = sha1(url); return cacheDir ? { body: path.join(cacheDir, k + '.body'), meta: path.join(cacheDir, k + '.meta.json') } : null; };

  async function get(url, { conditional = true, maxAgeMs = 0 } = {}) {
    const p = paths(url);
    let meta = null;
    if (p && conditional && fs.existsSync(p.meta) && fs.existsSync(p.body)) { try { meta = JSON.parse(fs.readFileSync(p.meta, 'utf8')); } catch (e) { meta = null; } }
    // data.sec.gov API responses carry no ETag / Last-Modified, so conditional GETs cannot work there; callers may allow a bounded-age cache reuse instead
    if (maxAgeMs > 0 && meta && meta.fetchedAt && now() - Date.parse(meta.fetchedAt) < maxAgeMs) { stats.cache_reused_by_age = (stats.cache_reused_by_age || 0) + 1; return { url, status: 200, fromCache: true, reusedByAge: true, body: fs.readFileSync(p.body), etag: meta.etag, lastModified: meta.lastModified, fetchedAt: meta.fetchedAt }; }
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      await slot();
      const headers = { 'User-Agent': userAgent, 'Accept-Encoding': 'gzip, deflate' };
      if (meta && meta.etag) headers['If-None-Match'] = meta.etag;
      if (meta && meta.lastModified) headers['If-Modified-Since'] = meta.lastModified;
      let res;
      try { stats.requests++; res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) }); }
      catch (e) { lastErr = new SecHttpError(0, url, 'network error: ' + e.message); await backoff(attempt, null); continue; }
      if (res.status === 304 && meta) { stats.cache_hits_304++; return { url, status: 304, fromCache: true, body: fs.readFileSync(p.body), etag: meta.etag, lastModified: meta.lastModified, fetchedAt: meta.fetchedAt }; }
      if (res.status === 404) throw new SecHttpError(404, url, 'not found: ' + url);
      if (res.status === 429 || res.status >= 500) { lastErr = new SecHttpError(res.status, url, `HTTP ${res.status}`); await backoff(attempt, res.headers && res.headers.get && res.headers.get('retry-after')); continue; }
      if (res.status === 403) { lastErr = new SecHttpError(403, url, 'HTTP 403 from SEC: fair-access block or missing/invalid User-Agent'); await backoff(attempt, null); continue; }
      if (!res.ok) throw new SecHttpError(res.status, url, 'HTTP ' + res.status);
      const body = Buffer.from(await res.arrayBuffer());
      stats.bytes += body.length;
      const out = { url, status: res.status, fromCache: false, body, etag: res.headers.get('etag'), lastModified: res.headers.get('last-modified'), fetchedAt: new Date(now()).toISOString() };
      if (p) { fs.writeFileSync(p.body, body); fs.writeFileSync(p.meta, JSON.stringify({ url, etag: out.etag, lastModified: out.lastModified, fetchedAt: out.fetchedAt, bytes: body.length })); }
      return out;
    }
    throw lastErr || new SecHttpError(0, url, 'request failed');
  }
  async function backoff(attempt, retryAfter) {
    if (attempt >= retries) return;
    stats.retries++;
    const ra = retryAfter && Number(retryAfter) > 0 ? Number(retryAfter) * 1000 : 0;
    await sleep(Math.max(ra, baseDelayMs * Math.pow(2, attempt) * (0.75 + random() * 0.5)));
  }
  const json = async (url, o) => { const r = await get(url, o); return { ...r, json: JSON.parse(r.body.toString('utf8')) }; };
  const text = async (url, o) => { const r = await get(url, o); return { ...r, text: r.body.toString('utf8') }; };
  return { get, json, text, stats };
}

module.exports = { createFetcher, SecHttpError };
