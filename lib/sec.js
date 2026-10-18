'use strict';
const { ApiError } = require('./http');
const { T } = require('./timeouts');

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
    const t0 = Date.now(), deadline = T.secDeadlineMs();
    const timedOut = new ApiError(504, 'sec_timeout', `SEC EDGAR did not answer within ${Math.round(deadline / 1000)} s (${url.replace(/^https?:\/\//, '').slice(0, 70)}). Try again in a minute.`);
    for (let i = 0; i <= retries; i++) {
      await slot();
      const left = deadline - (Date.now() - t0);
      if (left < 500) throw lastErr && lastErr.code === 'sec_rate_limited' ? lastErr : timedOut;
      let r;
      try {
        // one attempt is limited to secAttemptMs and never past the overall deadline (headers and body both count)
        r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate' }, signal: AbortSignal.timeout(Math.min(T.secAttemptMs(), left)) });
      } catch (e) { lastErr = (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) ? timedOut : new ApiError(502, 'sec_unreachable', 'Could not reach SEC EDGAR: ' + e.message); continue; }
      if (r.status === 404) throw new ApiError(404, 'sec_not_found', 'SEC EDGAR has no data at ' + url.replace(/^https?:\/\//, '').slice(0, 80));
      if (r.status === 429 || r.status === 503 || r.status === 403) {
        lastErr = new ApiError(503, 'sec_rate_limited', `SEC EDGAR returned HTTP ${r.status} (rate limit / fair-access block). Try again in a minute.`);
        await new Promise(r2 => setTimeout(r2, 1200 * (i + 1)));
        continue;
      }
      if (!r.ok) { lastErr = new ApiError(502, 'sec_error', 'SEC EDGAR returned HTTP ' + r.status); continue; }
      let v;
      try { v = text ? await r.text() : await r.json(); } catch (e) { lastErr = (e && (e.name === 'TimeoutError' || e.name === 'AbortError')) ? timedOut : new ApiError(502, 'sec_error', 'SEC EDGAR response could not be read: ' + e.message); continue; }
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
  let facts = await fetchFacts(cik);
  const successor = successorOf.get(pad10(cik));
  if (successor) { try { facts = { ...mergeFacts(facts, await fetchFacts(successor)), mergedSuccessor: successor }; } catch (e) { /* keep the predecessor record */ } }
  try { facts = await withCoRegistrant(cik, facts); } catch (e) { /* best effort: the registrant's own facts are still valid */ }
  return facts;
}

// ---- Co-registrant filings ----------------------------------------------------------------------------------------------------------
// Some companies file ONE combined 10-K / 10-Q for two registrants (Prologis, Inc. and Prologis, L.P.). SEC's companyfacts can list the newest
// period under the co-registrant's CIK only, so the ticker's own record looks a quarter stale (PLD: 2026-03-31 while the 10-Q for 2026-06-30
// is filed). If the company's latest 10-K / 10-Q is missing from its own facts, read that filing's index for co-registrant CIKs and merge
// ONLY the facts whose accession is one of the company's OWN filings and absent from its facts; nothing else from the co-registrant is used.
const accessionsIn = facts => {
  const set = new Set();
  for (const taxonomy of Object.values(facts.facts || {})) for (const tag of Object.values(taxonomy)) for (const unit of Object.values(tag.units || {})) for (const o of unit) set.add(o.accn);
  return set;
};
async function withCoRegistrant(cik, facts) {
  if (!facts || !facts.facts || !facts.facts['us-gaap']) return facts;
  const recent = (await fetchSubmissions(cik)).filings.recent;
  const i = recent.form.findIndex(f => /^10-[KQ](\/A)?$/.test(f));
  if (i < 0) return facts;
  const accn = recent.accessionNumber[i], have = accessionsIn(facts);
  if (have.has(accn)) return facts;
  const index = await secFetch(`https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accn.replace(/-/g, '')}/${accn}-index.htm`, { text: true, ttlMs: 6 * 3600e3 });
  const others = [...new Set([...String(index).matchAll(/CIK=(\d{10})/g)].map(m => m[1]))].filter(c => c !== pad10(cik)).slice(0, 2);
  if (!others.length) return facts;
  const own = new Set(recent.accessionNumber);
  let merged = facts;
  const used = [];
  for (const other of others) {
    const theirs = await fetchFacts(other).catch(() => null);
    if (!theirs || !theirs.facts) continue;
    const keep = { ...theirs, facts: {} };
    let count = 0;
    for (const [taxonomy, tags] of Object.entries(theirs.facts)) {
      keep.facts[taxonomy] = {};
      for (const [tag, t] of Object.entries(tags)) {
        const units = {};
        for (const [unit, arr] of Object.entries(t.units || {})) {
          const wanted = arr.filter(o => own.has(o.accn) && !have.has(o.accn));
          if (wanted.length) { units[unit] = wanted; count += wanted.length; }
        }
        if (Object.keys(units).length) keep.facts[taxonomy][tag] = { ...t, units };
      }
    }
    if (count) { merged = mergeFacts(merged, keep); used.push({ cik: other, name: theirs.entityName || null, facts: count }); }
  }
  if (used.length) merged.coRegistrant = { accession: accn, form: recent.form[i], from: used, note: `The latest ${recent.form[i]} (${accn}) is a combined filing of co-registrants; SEC companyfacts lists its facts under CIK ${used.map(u => u.cik).join(', ')}. Only facts from this company's own filings were merged in; each keeps its accession number.` };
  return merged;
}

// After a holding-company reorganisation (XOM, 2026) the ticker maps to a NEW CIK that has no 10-K and no financial history, while the
// 10-Q / 10-K are still filed under an accession-number prefix of the old registrant. If the ticker's CIK has no annual report in its recent
// filings but its latest periodic report carries another filer's accession prefix whose CIK does have 10-Ks, use that CIK as the filer, register
// the pair (so newer successor records are merged in) and record the evidence in ent.successorOf so the memo can disclose it.
// Both CIKs are public EDGAR records; nothing is inferred beyond the accession prefix.
async function resolvePredecessor(ent) {
  try {
    const sub = await fetchSubmissions(ent.cik);
    const r = sub.filings && sub.filings.recent;
    if (!r || r.form.some(f => /^10-K/.test(f))) return ent;
    const i = r.form.findIndex(f => /^10-[KQ]/.test(f));
    if (i < 0) return ent;
    const predecessor = pad10(r.accessionNumber[i].split('-')[0]);
    if (predecessor === pad10(ent.cik)) return ent;
    const psub = await fetchSubmissions(predecessor);
    const pr = psub.filings && psub.filings.recent;
    if (!pr || !pr.form.some(f => /^10-K/.test(f))) return ent;
    registerSuccessor(predecessor, ent.cik);
    return { ...ent, cik: predecessor, name: psub.name || ent.name, successorOf: { ticker_cik: pad10(ent.cik), ticker_name: ent.name, used_cik: predecessor, used_name: psub.name || null, evidence: `latest ${r.form[i]} ${r.accessionNumber[i]} carries accession prefix ${predecessor}; the ticker's own CIK has no 10-K in its filing index` } };
  } catch (e) { return ent; }
}

// ticker -> the registrant whose filings and XBRL the memo, comps, digest and tear sheet should use
const resolveFilerEntity = async ticker => resolvePredecessor(await resolveTicker(ticker));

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

module.exports = { UA, secFetch, tickerMap, resolveTicker, normTicker, getSubmissions, getFacts, filingUrl, pad10, pmap, registerSuccessor, mergeFacts, mergeSubmissions, resolveFilerEntity };
