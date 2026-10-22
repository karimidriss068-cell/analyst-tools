'use strict';
// EDGAR provider: the only implemented + tested provider. SEC fair access: <= ~8 req/s (limiter in lib/sec.js), descriptive User-Agent.
const sec = require('../sec');
const { getPrices } = require('../prices');
const { buildFin } = require('../memo/fin');
const { ApiError } = require('../http');
const { weightedDilutedLatest } = require('../xbrl');
const { resolveShares } = require('../cover-shares');
const { supplementFacts } = require('../ixfacts');

const factsCache = new Map(); // cik -> {t,v}; tiny cache so the staged API doesn't refetch multi-MB JSON for every stage
async function facts(cik) {
  const k = sec.pad10(cik);
  const hit = factsCache.get(k);
  if (hit && Date.now() - hit.t < 10 * 60e3) return hit.v;
  let v = await sec.getFacts(k);
  // companyfacts can trail the newest 10-Q / 10-K: that filing's own inline XBRL is merged in (lib/ixfacts.js) and the merge is recorded on the object
  try {
    const r = await supplementFacts(v, await sec.getSubmissions(k), k, u => sec.secFetch(u, { text: true, ttlMs: 6 * 3600e3 }));
    if (r.supplement) { v = r.facts; Object.defineProperty(v, '_supplement', { value: r.supplement, enumerable: false }); }
  } catch (e) { /* the DATA LAG warning in the memo still reports the gap */ }
  factsCache.set(k, { t: Date.now(), v });
  while (factsCache.size > 3) factsCache.delete(factsCache.keys().next().value);
  return v;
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
  resolveEntity: t => sec.resolveFilerEntity(t),
  getFilingIndex: ent => sec.getSubmissions(ent.cik),
  getFacts: ent => facts(ent.cik),
  async getFinancialSnapshot(ent, sub, nYears = 5, opts = {}) {
    const f = await facts(ent.cik);
    if (!f.facts || !f.facts['us-gaap']) throw new ApiError(422, 'no_us_gaap_facts', `${ent.name} has no US-GAAP XBRL facts on EDGAR (foreign private issuers filing IFRS/20-F are not supported).`);
    const index = sub || await sec.getSubmissions(ent.cik);
    const fin = await withCoverShares(buildFin(f, index, nYears, opts), f, index, ent.cik, ent.ticker);
    fin.supplement = f._supplement || null;
    return fin;
  },
  getPrice: (ticker, range) => getPrices(ticker, range),
  getDocumentHtml: url => sec.secFetch(url, { text: true, ttlMs: 10 * 60e3 }),
  fetchText: url => sec.secFetch(url, { text: true, ttlMs: 3600e3 }),
};
