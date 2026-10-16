'use strict';
const { resolveFilerEntity, filingUrl, pmap, normTicker } = require('./sec');
const { getFundamentals } = require('./xbrl');
const { getPrices } = require('./prices');
const { pickPeers } = require('./peers');
const { ApiError, DISCLAIMER } = require('./http');
const PS = require('./memo/peerstats');

const r1 = x => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
const r2 = x => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);
const m = x => (x == null ? null : x / 1e6);

function srcOf(label, o) {
  if (!o) return null;
  return { item: label, period_end: o.periodEnd || o.asOf || o.end, form: o.form, filed: o.filed, accession: o.accn || o.accession, basis: o.basis || undefined };
}

async function buildRow(ticker, role, cikOverride) {
  const base = cikOverride ? { cik: cikOverride, ticker } : await resolveFilerEntity(ticker);
  const [f, px] = await Promise.all([getFundamentals(base.cik), getPrices(base.ticker || ticker, '5d').catch(e => ({ error: e }))]);
  const why = {};
  const price = px && !px.error ? px.price : null;
  if (price == null) why.price = px && px.error ? px.error.message : 'price unavailable';
  const shares = f.shares ? f.shares.value : null;
  if (shares == null) why.market_cap = 'No share count in XBRL.';
  const mcap = price != null && shares != null ? price * shares : null;
  if (mcap == null && !why.market_cap) why.market_cap = 'Needs price and share count; price unavailable.';
  const bs = f.balance;
  let ev = null;
  if (f.financial) why.ev = 'Financial company: enterprise value is not meaningful (debt and cash are operating items).';
  else if (mcap == null) why.ev = 'Market cap unavailable.';
  else if (!bs) why.ev = 'No balance sheet cash in XBRL.';
  else ev = mcap + bs.debt + bs.preferred + bs.minority - bs.cash;
  const rev = f.revenue && !f.financial ? f.revenue.value : null;
  const oi = f.operatingIncome ? f.operatingIncome.value : null;
  const ni = f.netIncome ? f.netIncome.value : null;
  const eb = f.ebitda ? f.ebitda.value : null;
  const eps = f.epsDiluted ? f.epsDiluted.value : null;
  const pos = x => x != null && x > 0;
  const ev_ebitda = ev != null && pos(eb) ? ev / eb : null;
  if (ev_ebitda == null) why.ev_ebitda = f.ebitdaWhy || (ev == null ? why.ev : 'EBITDA is zero or negative: multiple not meaningful.');
  const pe = price != null && pos(eps) ? price / eps : null;
  if (pe == null) why.pe = price == null ? 'Price unavailable.' : eps == null ? 'Diluted EPS not found in XBRL.' : 'Negative or zero LTM EPS: P/E not meaningful.';
  const ev_rev = ev != null && pos(rev) ? ev / rev : null;
  if (ev_rev == null && !why.ev) why.ev_revenue = 'Revenue not found in XBRL.';
  else if (ev_rev == null) why.ev_revenue = why.ev;
  if (rev == null) why.revenue = f.financial ? 'Revenue definitions (gross vs net of interest expense) vary across banks/insurers in XBRL, so revenue-based metrics are not computed for financial companies.' : 'No revenue tag found in XBRL.';
  const caveats = [];
  if (f.ebitda && f.ebitda.caveat) caveats.push(f.ebitda.caveat);
  if (bs && !bs.debtFound && !f.financial) caveats.push('No debt tags found in XBRL; debt treated as 0.');
  if (f.shares && /fallback/.test(f.shares.source)) caveats.push('Share count is a weighted-average fallback.');
  if (bs && !f.financial) caveats.push('Operating/finance lease liabilities are excluded from debt. Short-term investments are included in cash.');
  const row = {
    ticker: base.ticker || ticker, name: f.name, role, cik: f.cik, sic: f.sic, industry: f.sicDescription, fiscal_year_end: f.fiscalYearEnd,
    price: r2(price), price_as_of: px && !px.error ? px.asOf : null,
    shares_outstanding_m: r1(m(shares)), market_cap_usd_m: r1(m(mcap)),
    cash_usd_m: bs ? r1(m(bs.cash)) : null, debt_usd_m: bs ? r1(m(bs.debt)) : null, preferred_usd_m: bs ? r1(m(bs.preferred)) : null, minority_interest_usd_m: bs ? r1(m(bs.minority)) : null,
    enterprise_value_usd_m: r1(m(ev)),
    revenue_ltm_usd_m: r1(m(rev)), operating_income_ltm_usd_m: r1(m(oi)), ebitda_ltm_usd_m: r1(m(eb)), net_income_ltm_usd_m: r1(m(ni)), diluted_eps_ltm: r2(eps),
    ev_to_ebitda: r2(ev_ebitda), pe_ratio: r2(pe), ev_to_revenue: r2(ev_rev),
    revenue_growth_yoy_pct: f.revenue && !f.financial && f.revenue.growth != null ? r1(f.revenue.growth * 100) : null,
    revenue_growth_basis: f.revenue ? f.revenue.growthBasis : null,
    ebitda_margin_pct: eb != null && pos(rev) ? r1(eb / rev * 100) : null,
    operating_margin_pct: oi != null && pos(rev) ? r1(oi / rev * 100) : null,
    net_margin_pct: ni != null && pos(rev) ? r1(ni / rev * 100) : null,
    gross_margin_pct: f.grossProfit && pos(rev) ? r1(f.grossProfit.value / rev * 100) : null,
    rd_intensity_pct: f.rd && pos(rev) ? r1(f.rd.value / rev * 100) : null,
    sources: [
      srcOf('revenue', f.revenue), srcOf('operating_income', f.operatingIncome), srcOf('ebitda', f.ebitda ? { ...f.ebitda, form: f.operatingIncome.form, filed: f.operatingIncome.filed, accn: f.operatingIncome.accn } : null),
      srcOf('net_income', f.netIncome), srcOf('diluted_eps', f.epsDiluted),
      bs ? { item: 'balance_sheet (cash, debt, preferred, minority)', period_end: bs.asOf, form: bs.form, filed: bs.filed, accession: bs.accn } : null,
      f.shares ? { item: 'shares_outstanding', period_end: f.shares.asOf, form: f.shares.form, filed: f.shares.filed, accession: f.shares.accn, basis: f.shares.source } : null,
      px && !px.error ? { item: 'price', as_of: px.asOf, source: px.source } : null,
    ].filter(Boolean),
    latest_filing: f.latestFiling,
    debt_components: bs ? bs.debtComponents : null,
    not_available: why,
    _nm: { ev_to_ebitda: eb != null && eb <= 0 ? 'negative' : null, pe_ratio: eps != null && eps <= 0 ? 'negative' : null, ev_to_revenue: rev != null && rev <= 0 ? 'negative' : null },
    caveats,
    _raw: { price, shares, mcap, ev, rev, oi, eb, ni, eps, bs, ebitda: f.ebitda },
  };
  return row;
}

const FIELDS = ['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue', 'revenue_growth_yoy_pct', 'ebitda_margin_pct', 'operating_margin_pct', 'net_margin_pct'];

// median / interquartile range over INCLUDED peers; negative and extreme multiples are NM and counted, not averaged (see lib/memo/peerstats.js)
function stats(rows, limits) {
  const out = {};
  for (const k of FIELDS) {
    const s = PS.robustStats(rows, k, limits);
    out[k] = { n: s.n, mean: r2(s.mean), median: r2(s.median), q1: r2(s.q1), q3: r2(s.q3), iqr: r2(s.iqr), low: r2(s.low), high: r2(s.high), min: r2(s.min), max: r2(s.max), nm_negative: s.nm_negative, nm_extreme: s.nm_extreme, thin: s.thin, basis: s.basis };
  }
  return out;
}

async function buildComps({ ticker, peers, maxPeers = 6, extra = 4, exclude = [], include = [], mixProvider = null, targetMix = null, mixBudgetMs = 25000, nm = null }) {
  const target = await resolveFilerEntity(ticker);
  maxPeers = Math.max(1, Math.min(8, Number(maxPeers) || 6));
  const tRow = await buildRow(target.ticker, 'target', target.cik);
  let peerList, peerMethod;
  const userPeers = (peers || '').split(/[,\s]+/).map(normTicker).filter(Boolean).filter(x => x !== target.ticker).slice(0, 10);
  const notes = [];
  if (userPeers.length) { peerList = userPeers.map(t => ({ ticker: t })); peerMethod = 'user-supplied peers'; }
  else {
    if (!tRow.sic) throw new ApiError(422, 'no_sic', 'Target has no SIC code on EDGAR; supply peers explicitly.');
    const pk = await pickPeers({ sic: tRow.sic, cik: target.cik, financial: /^(6)/.test(tRow.sic) && Number(tRow.sic) <= 6799, targetSizeFallback: tRow._raw.rev, n: maxPeers + extra });
    peerList = pk.peers;
    peerMethod = `Same SIC code ${tRow.sic} (${tRow.industry}) on EDGAR, ranked by closeness of size proxy = ${pk.sizeLabel}; ${pk.candidates} sized same-SIC candidates with tickers${pk.widened ? '; list was short so sibling SIC codes in the same 3-digit group were added' : ''}. Peers with no usable revenue/market cap were dropped. Market cap is shown for each peer but was not used for ranking.`;
    if (!peerList.length) notes.push('No same-SIC peers with a ticker and size data were found; supply peers explicitly.');
  }
  const res = await pmap(peerList, 4, p => buildRow(p.ticker, 'peer', p.cik));
  const peerRows = [], skipped = [];
  res.forEach((r, i) => { if (r.ok) peerRows.push(r.v); else skipped.push({ ticker: peerList[i].ticker, reason: r.e.message }); });
  let kept = peerRows;
  if (!userPeers.length) {
    const usable = peerRows.filter(r => r.market_cap_usd_m != null && (r.revenue_ltm_usd_m != null || r.net_income_ltm_usd_m != null));
    peerRows.filter(r => !usable.includes(r)).forEach(r => skipped.push({ ticker: r.ticker, reason: 'Insufficient XBRL/price data (no revenue/net income or market cap).' }));
    kept = usable.slice(0, maxPeers);
    usable.slice(maxPeers).forEach(r => skipped.push({ ticker: r.ticker, reason: 'Beyond max_peers; computed but dropped.' }));
  }
  // business-mix selection + user toggles; excluded peers stay in the table with a reason and never enter the statistics
  // optional revenue-mix enrichment (segment / product shares from each peer's 10-K inline XBRL); bounded by a time budget, never blocks the comps
  if (mixProvider && targetMix) {
    tRow.mix = targetMix;
    const t0 = Date.now();
    for (const r of kept) { if (Date.now() - t0 > mixBudgetMs) { r.mix_note = 'not read (time budget)'; continue; } try { r.mix = await mixProvider(r); } catch (e) { r.mix_note = 'not read: ' + e.message; } }
  }
  kept = PS.applyPeerSelection(kept.map(r => ({ ...r, sic_match: r.sic_match })), { target: tRow, exclude, include, userSupplied: userPeers.length > 0 });
  const nmLimits = PS.normLimits(nm);
  const st = stats(kept, nmLimits);
  return { target: tRow, peers: kept, skipped, stats_peers_only: st, nm_limits: nmLimits, method: { peer_selection: peerMethod, ev_definition: 'EV = market cap + total debt + preferred + minority interest - (cash & equivalents + short-term investments), from the latest XBRL balance sheet. Market cap = latest price x cover-page shares outstanding.', ltm: 'LTM = latest fiscal year + current-year YTD - prior-year YTD (from 10-K/10-Q XBRL); if the prior-year YTD is missing, the latest fiscal year is used and labelled.', ebitda: 'EBITDA = operating income + depreciation & amortization (XBRL cash-flow D&A). Not computed for banks/insurers.', stats: 'Median and interquartile range (25th-75th percentile; min-max when fewer than 4 peers) across INCLUDED peers only (target excluded). Negative multiples and extremes (EV/EBITDA > 60x, P/E > 80x, EV/Revenue > 30x) are shown as NM and left out. Peers excluded automatically (business mix too different) or by the user are listed with the reason.' }, notes };
}

function slim(row) { const { _raw, ...rest } = row; return rest; }
function publicResult(c, exportUrl) {
  return {
    ok: true, as_of: new Date().toISOString(), target: slim(c.target), peers: c.peers.map(slim), skipped_peers: c.skipped, summary_stats_peers_only: c.stats_peers_only,
    target_vs_peer_median: Object.fromEntries(FIELDS.map(k => [k, c.target[k] != null && c.stats_peers_only[k].median != null ? { target: c.target[k], peer_median: c.stats_peers_only[k].median } : null])),
    methodology: c.method, notes: c.notes, excel_download_url: exportUrl, disclaimer: DISCLAIMER,
  };
}

module.exports = { buildComps, buildRow, publicResult, FIELDS, stats };
