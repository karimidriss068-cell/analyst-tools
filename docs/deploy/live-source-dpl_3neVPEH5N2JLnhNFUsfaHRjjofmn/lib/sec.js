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

const rawSubmissions = cik => secFetch(`https://data.sec.gov/submissions/CIK${pad10(cik)}.json`, { ttlMs: 3 * 3600e3 });
const rawFacts = cik => secFetch(`https://data.sec.gov/api/xbrl/companyfacts/CIK${pad10(cik)}.json`, { ttlMs: 0 });

// Successor registrants (holding-company reorganisations, e.g. XOM 2026): predecessor CIK -> successor (ticker) CIK. Populated by
// resolvePredecessor. When set, the predecessor's companyfacts / filing index are MERGED with the successor's so that the newest periodic
// report (filed under the successor CIK) is not lost. Every merged fact keeps its own accession number, so sourcing stays exact.
const SUCC = new Map();
function mergeFacts(a, b) {
  const out = { ...a, facts: {} };
  for (const tax of new Set([...Object.keys(a.facts || {}), ...Object.keys(b.facts || {})])) {
    const A = (a.facts || {})[tax] || {}, B = (b.facts || {})[tax] || {}, T = out.facts[tax] = {};
    for (const tag of new Set([...Object.keys(A), ...Object.keys(B)])) {
      const ua = (A[tag] || {}).units || {}, ub = (B[tag] || {}).units || {}, units = {};
      for (const u of new Set([...Object.keys(ua), ...Object.keys(ub)])) {
        const seen = new Set(), arr = [];
        for (const o of [...(ua[u] || []), ...(ub[u] || [])]) { const k = `${o.accn}|${o.start || ''}|${o.end}|${o.fp}|${o.form}|${o.frame || ''}`; if (!seen.has(k)) { seen.add(k); arr.push(o); } }
        units[u] = arr;
      }
      T[tag] = { ...(A[tag] || B[tag]), units };
    }
  }
  return out;
}
function mergeSubs(a, b) {
  const ra = a.filings && a.filings.recent, rb = b.filings && b.filings.recent;
  if (!ra || !rb) return a;
  const have = new Set(ra.accessionNumber), keys = Object.keys(ra).filter(k => Array.isArray(ra[k]));
  const idx = rb.accessionNumber.map((x, i) => i).filter(i => !have.has(rb.accessionNumber[i]));
  const n = ra.accessionNumber.length, rows = [];
  for (let i = 0; i < n; i++) rows.push(keys.map(k => ra[k][i]));
  for (const i of idx) rows.push(keys.map(k => (rb[k] || [])[i] ?? ''));
  const fd = keys.indexOf('filingDate');
  rows.sort((x, y) => String(y[fd]).localeCompare(String(x[fd])));
  const recent = {}; keys.forEach((k, j) => { recent[k] = rows.map(r => r[j]); });
  return { ...a, filings: { ...a.filings, recent }, mergedSuccessor: pad10(b.cik || '') };
}
async function getSubmissions(cik) {
  const s = SUCC.get(pad10(cik));
  const a = await rawSubmissions(cik);
  if (!s) return a;
  try { return mergeSubs(a, { ...(await rawSubmissions(s)), cik: s }); } catch (e) { return a; }
}
async function getFacts(cik) {
  const s = SUCC.get(pad10(cik));
  let a = await rawFacts(cik);
  if (s) { try { a = { ...mergeFacts(a, await rawFacts(s)), mergedSuccessor: s }; } catch (e) { /* keep predecessor facts */ } }
  try { a = await withCoRegistrant(cik, a); } catch (e) { /* best effort */ }
  return a;
}

// Co-registrant filings (audit 2026-10-06: Prologis, Inc. and Prologis, L.P. file ONE combined 10-Q; SEC's companyfacts put the
// Q2-2026 facts - which are Prologis, Inc.'s non-dimensional figures - under the L.P.'s CIK only, so PLD looked two months stale).
// If the company's latest 10-K/10-Q accession is missing from its own companyfacts, read the filing index for co-registrant CIKs and
// merge ONLY facts whose accession is one of the company's OWN filings (in its submissions index) and absent from its facts.
const accnSet = f => { const set = new Set(); for (const tax of Object.values(f.facts || {})) for (const t of Object.values(tax)) for (const u of Object.values(t.units || {})) for (const o of u) set.add(o.accn); return set; };
async function withCoRegistrant(cik, a) {
  if (!a || !a.facts || !a.facts['us-gaap']) return a;
  const sub = await rawSubmissions(cik);
  const r = sub.filings && sub.filings.recent;
  const i = r ? r.form.findIndex(f => /^10-[KQ](\/A)?$/.test(f)) : -1;
  if (i < 0) return a;
  const have = accnSet(a), accn = r.accessionNumber[i];
  if (have.has(accn)) return a;
  const idx = await secFetch(`https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accn.replace(/-/g, '')}/${accn}-index.htm`, { text: true, ttlMs: 6 * 3600e3 });
  const others = [...new Set([...String(idx).matchAll(/CIK=(\d{10})/g)].map(m => m[1]))].filter(c => c !== pad10(cik)).slice(0, 2);
  if (!others.length) return a;
  const own = new Set(r.accessionNumber);
  let out = a; const used = [];
  for (const oc of others) {
    const b = await rawFacts(oc).catch(() => null);
    if (!b || !b.facts) continue;
    const keep = { ...b, cik: oc, facts: {} };
    let n = 0;
    for (const [tax, tags] of Object.entries(b.facts)) {
      keep.facts[tax] = {};
      for (const [tag, t] of Object.entries(tags)) {
        const units = {};
        for (const [u, arr] of Object.entries(t.units || {})) { const f = arr.filter(o => own.has(o.accn) && !have.has(o.accn)); if (f.length) { units[u] = f; n += f.length; } }
        if (Object.keys(units).length) keep.facts[tax][tag] = { ...t, units };
      }
    }
    if (n) { out = mergeFacts(out, keep); used.push({ cik: oc, name: b.entityName || null, facts: n }); }
  }
  if (used.length) out.coRegistrant = { accession: accn, form: r.form[i], from: used, note: `The latest ${r.form[i]} (${accn}) is a combined filing; SEC companyfacts lists its facts under co-registrant CIK ${used.map(u => u.cik).join(', ')}. Only facts from this company's own filings were merged (each keeps its accession).` };
  return out;
}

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

// Audit finding (XOM, 2026): after a holding-company reorganisation the ticker maps to a NEW CIK with no 10-K and no financial history,
// while the 10-Q/10-K are still filed under an accession-number prefix of the old registrant. If the ticker's CIK has no annual report in
// its recent filings but its latest periodic report carries another filer's accession prefix whose CIK does have 10-Ks, use that CIK for
// filings + XBRL and record it in ent.successorOf so the memo can disclose it. Nothing is invented: both CIKs are public EDGAR records.
async function resolvePredecessor(ent) {
  try {
    const sub = await rawSubmissions(ent.cik);
    const r = sub.filings && sub.filings.recent;
    if (!r || r.form.some(f => /^10-K/.test(f))) return ent;
    const i = r.form.findIndex(f => /^10-[KQ]/.test(f));
    if (i < 0) return ent;
    const pre = pad10(r.accessionNumber[i].split('-')[0]);
    if (pre === pad10(ent.cik)) return ent;
    const psub = await rawSubmissions(pre);
    const pr = psub.filings && psub.filings.recent;
    if (!pr || !pr.form.some(f => /^10-K/.test(f))) return ent;
    SUCC.set(pre, pad10(ent.cik));
    return { ...ent, cik: pre, name: psub.name || ent.name, successorOf: { ticker_cik: pad10(ent.cik), ticker_name: ent.name, used_cik: pre, used_name: psub.name || null, evidence: `latest ${r.form[i]} ${r.accessionNumber[i]} carries accession prefix ${pre}; the ticker's own CIK has no 10-K in its filing index; XBRL facts and the filing index of both CIKs are merged (each fact keeps its own accession)` } };
  } catch (e) { return ent; }
}

const resolveFilerEntity = async t => resolvePredecessor(await resolveTicker(t));

module.exports = { withCoRegistrant, mergeFacts, mergeSubs, SUCC, UA, resolvePredecessor, resolveFilerEntity, secFetch, tickerMap, resolveTicker, normTicker, getSubmissions, getFacts, filingUrl, pad10, pmap };
