'use strict';
// A peer's revenue mix (segments / products from its latest 10-K inline XBRL), cached. Two keys: the pointer to the peer's latest 10-K (re-checked every 12 hours; a new
// 10-K appears once a year) and the mix itself, keyed by the 10-K's accession, which never goes stale because a filed document does not change.
const { cachedLoad } = require('./persist');
const { filingUrl, pad10 } = require('./sec');

async function peerMix({ getFilingIndex, getDocumentHtml, latest10K, mixOf }, row, { log = null } = {}) {
  const cik = pad10(row.cik);
  const ptr = await cachedLoad({
    ns: 'k10ptr', key: cik, ttlMs: 12 * 3600e3, label: `${row.ticker} latest 10-K`, log, retry: { tries: 2 },
    loader: async () => { const k = latest10K(await getFilingIndex({ cik })); return k ? { accession: k.accession, primaryDoc: k.primaryDoc, reportDate: k.reportDate } : null; },
  });
  const k = ptr.value;
  if (!k) return null;
  const r = await cachedLoad({
    ns: 'mix', key: `${cik}-${k.accession}`, ttlMs: 400 * 86400e3, label: `${row.ticker} revenue mix`, log, retry: { tries: 2 },
    loader: async () => mixOf(await getDocumentHtml(filingUrl(cik, k.accession) + k.primaryDoc), k.reportDate),
  });
  return r.value;
}
module.exports = { peerMix };
