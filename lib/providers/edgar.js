'use strict';
// EDGAR provider: the only implemented + tested provider. SEC fair access: <= ~8 req/s (limiter in lib/sec.js), descriptive User-Agent.
const sec = require('../sec');
const { getPrices } = require('../prices');
const { buildFin } = require('../memo/fin');
const { ApiError } = require('../http');
const { weightedDilutedLatest } = require('../xbrl');
const { resolveShares } = require('../cover-shares');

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
    sec.registerSuccessor(pre, ent.cik); // from here on getFacts / getSubmissions(pre) also include the successor's newer records
    return { ...ent, cik: pre, name: psub.name || ent.name, successorOf: { ticker_cik: sec.pad10(ent.cik), ticker_name: ent.name, used_cik: pre, used_name: psub.name || null, evidence: `latest ${r.form[i]} ${r.accessionNumber[i]} carries accession prefix ${pre}; the ticker's own CIK has no 10-K in its filing index` } };
  } catch (e) { return ent; }
}

// buildFin reads the cover share count from companyfacts. If it is missing (multi-class issuers: GOOGL, META) or stale (BRK-B),
// read it from the cover page of the latest 10-K / 10-Q instead (lib/cover-shares.js); if that is not possible either, say why.
async function withCoverShares(fin, facts, sub, cik, ticker) {
  const current = fin.shares ? { value: fin.shares.v, asOf: fin.shares.asOf, ...fin.shares } : null;
  const periodEnd = (fin.ltm && (fin.ltm.revenue || fin.ltm.netIncome) && (fin.ltm.revenue || fin.ltm.netIncome).periodEnd) || (fin.balance && fin.balance.end) || (fin.years[0] && fin.years[0].end) || null;
  const r = await resolveShares({ cik, sub, weighted: weightedDilutedLatest(facts), current, latestPeriodEnd: periodEnd, ticker });
  if (r.from === 'filing') {
    const s = r.shares;
    fin.shares = { v: s.value, classes: s.classes, asOf: s.asOf, form: s.form, filed: s.filed, accn: s.accn, url: s.url, tag: 'dei:EntityCommonStockSharesOutstanding (inline XBRL cover page)', basis: s.source, fromFiling: true, check: s.check || null, assumption: !!s.assumption, classA: s.classA, classB: s.classB, conversion: s.conversion };
    delete fin.why.shares;
  } else if (r.from !== 'companyfacts') {
    fin.shares = null;
    fin.why.shares = [fin.why.shares, r.why].filter(Boolean).join(' ');
  }
  return fin;
}

module.exports = {
  id: 'edgar', name: 'SEC EDGAR (XBRL companyfacts + submissions) + free price feed', status: 'working',
  resolveEntity: async t => resolvePredecessor(await sec.resolveTicker(t)),
  getFilingIndex: ent => sec.getSubmissions(ent.cik),
  getFacts: ent => facts(ent.cik),
  async getFinancialSnapshot(ent, sub, nYears = 5, opts = {}) {
    const f = await facts(ent.cik);
    if (!f.facts || !f.facts['us-gaap']) throw new ApiError(422, 'no_us_gaap_facts', `${ent.name} has no US-GAAP XBRL facts on EDGAR (foreign private issuers filing IFRS/20-F are not supported).`);
    const index = sub || await sec.getSubmissions(ent.cik);
    return withCoverShares(buildFin(f, index, nYears, opts), f, index, ent.cik, ent.ticker);
  },
  getPrice: (ticker, range) => getPrices(ticker, range),
  getDocumentHtml: url => sec.secFetch(url, { text: true, ttlMs: 10 * 60e3 }),
  fetchText: url => sec.secFetch(url, { text: true, ttlMs: 3600e3 }),
};
