'use strict';
// Assembles the data behind a one-page tear sheet. Every figure is from SEC XBRL / a public price feed; nothing is estimated.
const { resolveFilerEntity, getFacts, getSubmissions, filingUrl } = require('./sec');
const { filingRows } = require('./filings');
const { buildRow } = require('./comps');
const { annualTable } = require('./annual');
const { businessDescription } = require('./business');
const { googleNews } = require('./news');
const { getPrices } = require('./prices');
const { DISCLAIMER } = require('./http');

const r1 = x => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
const r2 = x => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);

const FORM_LABEL = { '10-K': 'Annual report', '10-Q': 'Quarterly report', '8-K': 'Current report', 'DEF 14A': 'Proxy statement', '4': 'Insider transaction', 'S-3': 'Registration', '424B2': 'Prospectus supplement', '424B5': 'Prospectus supplement', 'SC 13G': 'Ownership report', 'SC 13G/A': 'Ownership report' };
const ITEM_LABEL = { '1.01': 'material agreement', '2.02': 'earnings results', '2.03': 'debt obligation', '5.02': 'officer or board-member change', '5.07': 'shareholder vote', '7.01': 'Reg FD disclosure', '8.01': 'other events', '9.01': 'exhibits', '1.02': 'agreement terminated', '2.01': 'acquisition/disposition', '3.02': 'unregistered equity sale', '5.03': 'bylaws amendment' };

function recentFilings(sub, cik, n = 8) {
  const keep = new Set(['10-K', '10-K/A', '10-Q', '10-Q/A', '8-K', 'DEF 14A', 'S-3', 'S-3ASR', 'S-1', '20-F', '6-K']);
  return filingRows(sub).filter(r => keep.has(r.form)).slice(0, n).map(r => {
    const items = (r.items || '').split(',').map(x => x.trim()).filter(Boolean).filter(x => x !== '9.01');
    const desc = items.length ? items.map(x => ITEM_LABEL[x] ? `Item ${x} (${ITEM_LABEL[x]})` : 'Item ' + x).slice(0, 3).join(', ') : (FORM_LABEL[r.form] || r.form);
    return { form: r.form, filed: r.filed, period: r.reportDate || null, description: desc, url: filingUrl(cik, r.accession) + r.primaryDoc, accession: r.accession };
  });
}

function priceSummary(px) {
  const h = px.history || [];
  if (h.length < 20) return null;
  const closes = h.map(x => x.c);
  const last = h[h.length - 1], first = h[0];
  let hi = h[0], lo = h[0];
  for (const x of h) { if (x.c > hi.c) hi = x; if (x.c < lo.c) lo = x; }
  const adjRet = h[0].a ? (last.a / h[0].a - 1) * 100 : null;
  return {
    start_date: first.d, end_date: last.d, trading_days: h.length, last_close: r2(last.c), high_52w: { price: r2(hi.c), date: hi.d }, low_52w: { price: r2(lo.c), date: lo.d },
    return_1y_price_pct: r1((last.c / first.c - 1) * 100), return_1y_total_pct_adj_close: r1(adjRet), pct_below_high: r1((last.c / hi.c - 1) * 100),
    note: 'Closing prices from a free public feed; "total return" uses the feed\'s dividend/split-adjusted close. Delayed/unaudited.',
  };
}

async function buildTearsheet(ticker, { withPrices = true } = {}) {
  const ent = await resolveFilerEntity(ticker);
  const [facts, sub] = await Promise.all([getFacts(ent.cik), getSubmissions(ent.cik)]);
  if (!facts.facts || !facts.facts['us-gaap']) throw new (require('./http').ApiError)(422, 'no_us_gaap_facts', `${ent.name} has no US-GAAP XBRL facts on EDGAR (foreign private issuers are not supported).`);
  const sic = sub.sic ? String(sub.sic) : null;
  const q = encodeURIComponent;
  const [row, px, biz, news] = await Promise.all([
    buildRow(ent.ticker, 'target', ent.cik),
    withPrices ? getPrices(ent.ticker, '1y').catch(e => ({ error: e })) : Promise.resolve(null),
    businessDescription(sub, ent.cik, sub.sicDescription),
    googleNews(`${(sub.name || ent.name).replace(/\b(inc|corp|corporation|co|ltd|plc|holdings)\b\.?/gi, '').replace(/[,.]/g, ' ').trim()} ${ent.ticker} stock`, 6),
  ]);
  const annual = annualTable(facts, sic, 4);
  const { _raw, ...val } = row;
  const chart = px && !px.error ? { points: px.history.map(h => [h.d, r2(h.c)]), source: px.source, summary: priceSummary(px) } : { points: [], reason: px && px.error ? px.error.message : 'prices skipped' };
  const filings = recentFilings(sub, ent.cik, 8);
  return {
    ok: true,
    company: { name: sub.name || ent.name, ticker: ent.ticker, cik: ent.cik, sic, industry: sub.sicDescription || null, exchanges: sub.exchanges || null, fiscal_year_end: sub.fiscalYearEnd || null, state_of_incorporation: sub.stateOfIncorporation || null },
    business_description: biz,
    key_financials_annual: annual,
    valuation: {
      price: val.price, price_as_of: val.price_as_of, market_cap_usd_m: val.market_cap_usd_m, enterprise_value_usd_m: val.enterprise_value_usd_m,
      ev_to_ebitda_ltm: val.ev_to_ebitda, pe_ltm: val.pe_ratio, ev_to_revenue_ltm: val.ev_to_revenue,
      ltm: { revenue_usd_m: val.revenue_ltm_usd_m, ebitda_usd_m: val.ebitda_ltm_usd_m, net_income_usd_m: val.net_income_ltm_usd_m, diluted_eps: val.diluted_eps_ltm },
      revenue_growth_yoy_pct: val.revenue_growth_yoy_pct, revenue_growth_basis: val.revenue_growth_basis,
      ebitda_margin_pct: val.ebitda_margin_pct, operating_margin_pct: val.operating_margin_pct, net_margin_pct: val.net_margin_pct,
      cash_usd_m: val.cash_usd_m, debt_usd_m: val.debt_usd_m, latest_filing: val.latest_filing, not_available: val.not_available, caveats: val.caveats, sources: val.sources,
    },
    price_chart_1y: chart,
    recent_sec_filings: filings,
    recent_news: { items: news.items, source: news.source, reason: news.reason || undefined },
    disclaimer: DISCLAIMER,
  };
}
module.exports = { buildTearsheet };
