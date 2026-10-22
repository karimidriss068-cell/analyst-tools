'use strict';
// Each peer's FILED XBRL figures (lib/xbrl.js getFundamentals), cached so that only prices are fetched live. A peer's figures change only when it files, so:
//   * a copy checked within the last 6 hours is used as is (no request);
//   * an older copy is re-checked by reading the peer's submissions (small) and comparing the latest 10-K / 10-Q accession: unchanged -> the copy stays, new filing ->
//     the full company facts are read again; (data.sec.gov sends no ETag, so the accession is the freshness test, the same one the refresh pipeline's "what's new" uses);
//   * a failed fetch is retried with backoff, and when it still fails the last good copy is used and LABELLED (saved date, error), never silently.
const { cachedLoad } = require('./persist');
const X = require('./xbrl');
const S = require('./sec');

const FRESH_MS = 6 * 3600e3;
const deps = { load: cik => X.getFundamentals(cik), latestAccession: async cik => { const li = X.latestFilingInfo(await S.getSubmissions(cik)); return li ? li.accession : null; } };

async function peerFundamentals(cik, { log = null, ticker = '', retry = {}, ttlMs = FRESH_MS, now, deadlineAt = null } = {}) {
  const key = S.pad10(cik);
  const r = await cachedLoad({
    ns: 'fundamentals', key, ttlMs, label: `${ticker || key} filed figures`, log, retry, deadlineAt, ...(now ? { now } : {}),
    loader: () => deps.load(cik),
    revalidate: async entry => {
      const have = entry.value && entry.value.latestFiling && entry.value.latestFiling.accession, latest = await deps.latestAccession(cik);
      return { same: !!(have && latest && have === latest) };
    },
  });
  const f = r.value, lf = f && f.latestFiling;
  return { f, figures: { source: r.source, saved_at: r.saved_at, checked_at: r.checked_at, latest_filing: lf ? { form: lf.form, filed: lf.filed, period_end: lf.periodEnd, accession: lf.accession } : null, attempts: r.attempts, ms: r.ms, error: r.error || null } };
}
module.exports = { peerFundamentals, FRESH_MS, _deps: deps };
