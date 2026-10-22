'use strict';
// A small durable cache with retry and honest fallbacks, for the data that changes only when a company files (peer XBRL figures, industry lists, size tables).
// Layers, newest first: memory -> a temp directory that survives for the life of a warm function instance -> files shipped with the deploy (data/peer-cache).
// Never invents anything: when a live fetch fails after its retries the last good copy is returned LABELLED as cached (with the date it was saved and the
// error), and when there is no copy the error is thrown so the caller can say so. Every failure is logged as one JSON line and kept on the request's log.
const fs = require('fs'), path = require('path'), os = require('os');

const BUNDLED = process.env.PEER_CACHE_BUNDLED_DIR || path.join(__dirname, '..', 'data', 'peer-cache');
const TMPDIR = process.env.PEER_CACHE_TMP_DIR || path.join(os.tmpdir(), 'analyst-tools-peer-cache');
const mem = new Map();
const safe = s => String(s).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 120);
const fileOf = (dir, ns, key) => path.join(dir, safe(ns), safe(key) + '.json');
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };

const off = () => process.env.PEER_CACHE === 'off'; // tests that stub the fetch layer switch the cache off so a stored copy cannot shadow the stub
function get(ns, key) {
  if (off()) return null;
  const k = ns + '|' + key;
  if (mem.has(k)) return mem.get(k);
  const e = readJson(fileOf(TMPDIR, ns, key)) || readJson(fileOf(BUNDLED, ns, key));
  if (e) mem.set(k, e);
  return e;
}
function put(ns, key, entry, { toDir } = {}) {
  if (off()) return;
  mem.set(ns + '|' + key, entry);
  for (const dir of toDir ? [toDir] : [TMPDIR]) { try { const f = fileOf(dir, ns, key); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(entry)); } catch (e) { /* a read-only or full disk only loses durability, not correctness */ } }
}
const forget = () => mem.clear(); // tests

// One log line per event on stderr (Vercel runtime logs) and the same record on the caller's array.
function logEvent(log, evt) {
  const rec = { evt: evt.evt, ts: new Date().toISOString(), ...evt };
  try { console.warn('[fetch] ' + JSON.stringify(rec)); } catch (e) { /* ignore */ }
  if (Array.isArray(log)) log.push(rec);
  return rec;
}

const PERMANENT = new Set(['sec_not_found', 'no_us_gaap_facts', 'unknown_ticker', 'time_budget']);
const sleepDefault = ms => new Promise(r => setTimeout(r, ms));
// retry with exponential backoff and jitter, bounded by an overall budget; permanent errors are not retried
async function withRetry(fn, { tries = 3, baseMs = 400, budgetMs = 14000, sleep = sleepDefault, random = Math.random, now = Date.now, label = '', log = null } = {}) {
  const t0 = now(); let last;
  for (let i = 1; i <= tries; i++) {
    try { const v = await fn(i); return { value: v, attempts: i }; }
    catch (e) {
      last = e;
      const code = e && e.code ? e.code : e && e.name;
      logEvent(log, { evt: 'fetch_failed', label, attempt: i, tries, code: code || null, message: String(e && e.message || e).slice(0, 160), ms: now() - t0 });
      if (PERMANENT.has(code) || i === tries) break;
      const wait = Math.round(baseMs * Math.pow(2, i - 1) * (0.75 + random() * 0.5));
      if (now() - t0 + wait > budgetMs) break;
      await sleep(wait);
    }
  }
  const err = last instanceof Error ? last : new Error(String(last)); err.attempts = tries; throw err;
}

// cachedLoad: { ns, key, ttlMs, loader(attempt), revalidate(entry) -> {same:boolean, stamp?}, accept(value), label, log, retry }
//   fresh copy                     -> { value, source: 'cache', saved_at, checked_at }
//   stale copy, revalidate says same -> checked_at bumped, { source: 'cache' }
//   otherwise loader (with retries) -> saved, { source: 'live' }
//   loader fails + any copy          -> { source: 'cache-fallback', saved_at, error } (labelled by the caller)
//   loader fails + no copy           -> throws
async function cachedLoad({ ns, key, ttlMs = 6 * 3600e3, loader, revalidate = null, accept = null, label = '', log = null, retry = {}, now = Date.now, deadlineAt = null }) {
  // accept(value): a stored copy that cannot serve this request (a list cut off at fewer pages than asked for) is treated as absent
  let entry = get(ns, key); const t0 = now();
  if (entry && accept && !accept(entry.value)) entry = null;
  const lab = label || ns + ':' + key;
  const ago = e => now() - Date.parse(e.checked_at || e.saved_at || 0);
  if (entry && ago(entry) < ttlMs) return { value: entry.value, source: 'cache', saved_at: entry.saved_at, checked_at: entry.checked_at || entry.saved_at, ms: now() - t0, attempts: 0 };
  let attempts = 0;
  // a caller's deadline (a shared time budget): attempts stop when it passes, a request still in flight is abandoned, and the copy (if any) is used
  const bound = fn => (deadlineAt == null ? fn : async i => { const left = deadlineAt - now(); if (left <= 0) throw Object.assign(new Error('the time budget for this fetch ran out'), { code: 'time_budget' }); let timer; try { return await Promise.race([fn(i), new Promise((_, rej) => { timer = setTimeout(() => rej(Object.assign(new Error('the time budget for this fetch ran out'), { code: 'time_budget' })), left); })]); } finally { clearTimeout(timer); } });
  const rt = deadlineAt == null ? retry : { ...retry, budgetMs: Math.max(0, Math.min(retry.budgetMs || 14000, deadlineAt - now())) };
  try {
    if (entry && revalidate) {
      const r = await withRetry(bound(() => revalidate(entry)), { label: lab + ' (check)', log, ...rt });
      attempts += r.attempts;
      if (r.value && r.value.same) { const upd = { ...entry, checked_at: new Date(now()).toISOString() }; put(ns, key, upd); return { value: upd.value, source: 'cache', saved_at: upd.saved_at, checked_at: upd.checked_at, ms: now() - t0, attempts }; }
    }
    const r = await withRetry(bound(loader), { label: lab, log, ...rt });
    attempts += r.attempts;
    const saved = new Date(now()).toISOString(), upd = { value: r.value, saved_at: saved, checked_at: saved };
    put(ns, key, upd);
    return { value: upd.value, source: 'live', saved_at: saved, checked_at: saved, ms: now() - t0, attempts };
  } catch (e) {
    if (entry) {
      logEvent(log, { evt: 'fallback_to_cache', label: lab, saved_at: entry.saved_at, error: String(e && e.message || e).slice(0, 160) });
      return { value: entry.value, source: 'cache-fallback', saved_at: entry.saved_at, checked_at: entry.checked_at || entry.saved_at, error: String(e && e.message || e).slice(0, 200), ms: now() - t0, attempts: e.attempts || attempts };
    }
    logEvent(log, { evt: 'no_cache', label: lab, error: String(e && e.message || e).slice(0, 160) });
    throw e;
  }
}

let manifestMemo;
// what the shipped cache was built from and when (data/peer-cache/manifest.json, written by scripts/refresh-peer-cache.js); null when there is none
function manifest() { if (manifestMemo === undefined) manifestMemo = readJson(path.join(BUNDLED, 'manifest.json')); return manifestMemo; }

module.exports = { manifest, cachedLoad, withRetry, get, put, forget, logEvent, BUNDLED, TMPDIR };
