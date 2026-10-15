'use strict';
// EDGAR provider: the only implemented + tested provider. SEC fair access: <= ~8 req/s (limiter in lib/sec.js), descriptive User-Agent.
const sec = require('../sec');
const { getPrices } = require('../prices');
const { buildFin } = require('../memo/fin');
const { ApiError } = require('../http');

const factsCache = new Map(); // cik -> {t,v}; tiny cache so the staged API doesn't refetch multi-MB JSON for every stage
async function facts(cik) {
  const k = sec.pad10(cik);
  const hit = factsCache.get(k);
  if (hit && Date.now() - hit.t < 10 * 60e3) return hit.v;
  const v = await sec.getFacts(k);
  factsCache.set(k, { t: Date.now(), v });
  while (factsCache.size > 3) factsCache.delete(factsCache.keys().next().value);
  return v;
}

// Audit finding (XOM, 2026): after a holding-company reorganisation the ticker maps to a NEW CIK with no 10-K and no financial history,
// while the 10-Q/10-K are still filed under an accession-number prefix of the old registrant. If the ticker's CIK has no annual report in
// its recent filings but its latest periodic report carries another filer's accession prefix whose CIK does have 10-Ks, use that CIK for
// filings + XBRL and record it in ent.successorOf so the memo can disclose it. Nothing is invented: both CIKs are public EDGAR records.
async function resolvePredecessor(ent) {
  try {
    const sub = await sec.getSubmissions(ent.cik);
    const r = sub.filings && sub.filings.recent;
    if (!r || r.form.some(f => /^10-K/.test(f))) return ent;
    const i = r.form.findIndex(f => /^10-[KQ]/.test(f));
    if (i < 0) return ent;
    const pre = sec.pad10(r.accessionNumber[i].split('-')[0]);
    if (pre === sec.pad10(ent.cik)) return ent;
    const psub = await sec.getSubmissions(pre);
    const pr = psub.filings && psub.filings.recent;
    if (!pr || !pr.form.some(f => /^10-K/.test(f))) return ent;
    return { ...ent, cik: pre, name: psub.name || ent.name, successorOf: { ticker_cik: sec.pad10(ent.cik), ticker_name: ent.name, used_cik: pre, used_name: psub.name || null, evidence: `latest ${r.form[i]} ${r.accessionNumber[i]} carries accession prefix ${pre}; the ticker's own CIK has no 10-K in its filing index` } };
  } catch (e) { return ent; }
}

module.exports = {
  id: 'edgar', name: 'SEC EDGAR (XBRL companyfacts + submissions) + free price feed', status: 'working',
  resolveEntity: async t => resolvePredecessor(await sec.resolveTicker(t)),
  getFilingIndex: ent => sec.getSubmissions(ent.cik),
  getFacts: ent => facts(ent.cik),
  async getFinancialSnapshot(ent, sub, nYears = 5, opts = {}) {
    const f = await facts(ent.cik);
    if (!f.facts || !f.facts['us-gaap']) throw new ApiError(422, 'no_us_gaap_facts', `${ent.name} has no US-GAAP XBRL facts on EDGAR (foreign private issuers filing IFRS/20-F are not supported).`);
    return buildFin(f, sub || await sec.getSubmissions(ent.cik), nYears, opts);
  },
  getPrice: (ticker, range) => getPrices(ticker, range),
  getDocumentHtml: url => sec.secFetch(url, { text: true, ttlMs: 10 * 60e3 }),
  fetchText: url => sec.secFetch(url, { text: true, ttlMs: 3600e3 }),
};
