'use strict';
const { ApiError, DISCLAIMER } = require('./http');
const { resolveTicker, getSubmissions, normTicker, pmap } = require('./sec');
const { getPrices } = require('./prices');

const MAX_HOLDINGS = 30;
const r2 = (x, d = 2) => x == null || !isFinite(x) ? null : Math.round(x * 10 ** d) / 10 ** d;
const numOrNull = v => { if (v == null || v === '') return null; const n = Number(String(v).replace(/[$,%\s]/g, '')); return isFinite(n) ? n : NaN; };

const SIC_DIV = [[1, 9, 'Agriculture, Forestry & Fishing'], [10, 14, 'Mining & Energy Extraction'], [15, 17, 'Construction'], [20, 39, 'Manufacturing'], [40, 49, 'Transportation, Communications & Utilities'], [50, 51, 'Wholesale Trade'], [52, 59, 'Retail Trade'], [60, 67, 'Finance, Insurance & Real Estate'], [70, 89, 'Services'], [91, 99, 'Public Administration']];
const sicDivision = sic => { const n = Number(String(sic || '').slice(0, 2)); const d = SIC_DIV.find(([a, b]) => n >= a && n <= b); return d ? d[2] : null; };

// ---------- input parsing ----------
function splitCsvLine(line, delim) {
  const out = []; let cur = '', inq = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inq) { if (c === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inq = false; } else cur += c; }
    else if (c === '"') inq = true; else if (c === delim) { out.push(cur.trim()); cur = ''; } else cur += c;
  }
  out.push(cur.trim()); return out;
}
// CSV-paste: optional header with ticker,shares,weight,cost_basis,expense_ratio,sector. Without a header: ticker,shares.
function parseCsv(text) {
  const lines = String(text).split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  if (!lines.length) throw new ApiError(400, 'empty_csv', 'CSV text is empty. Expected lines like: ticker,shares,cost_basis,expense_ratio');
  const delim = [',', '\t', ';'].find(d => lines[0].includes(d)) || ',';
  let cols = ['ticker', 'shares', 'cost_basis', 'expense_ratio', 'sector'], start = 0;
  const first = splitCsvLine(lines[0], delim).map(s => s.toLowerCase().replace(/[\s-]+/g, '_'));
  const alias = { symbol: 'ticker', qty: 'shares', quantity: 'shares', units: 'shares', weight_pct: 'weight', allocation: 'weight', cost: 'cost_basis', avg_cost: 'cost_basis', cost_per_share: 'cost_basis', er: 'expense_ratio', fee: 'expense_ratio', expense_ratio_pct: 'expense_ratio' };
  const mapped = first.map(c => alias[c] || c);
  if (mapped.includes('ticker')) { cols = mapped; start = 1; }
  return lines.slice(start).map((l, i) => {
    const cells = splitCsvLine(l, delim), o = {};
    cols.forEach((c, k) => { if (cells[k] !== undefined && cells[k] !== '') o[c] = cells[k]; });
    o._line = start + i + 1; return o;
  });
}
// Compact GET form: TICKER:value:cost_basis:expense_ratio:sector (fields URL-encoded, blanks allowed), comma separated.
function parseCompact(s, units) {
  return String(s).split(',').map(x => x.trim()).filter(Boolean).map(tok => {
    const [t, v, c, e, sec] = tok.split(':').map(p => { try { return decodeURIComponent(p); } catch (_) { return p; } });
    const o = { ticker: t }; if (v !== undefined && v !== '') o[units === 'weights' ? 'weight' : 'shares'] = v;
    if (c) o.cost_basis = c; if (e) o.expense_ratio = e; if (sec) o.sector = sec; return o;
  });
}
function compactOf(h, units) {
  const enc = encodeURIComponent;
  return h.map(x => [x.ticker, units === 'weights' ? x.weight_input : x.shares, x.cost_basis ?? '', x.expense_ratio ?? '', x.sector ? enc(x.sector) : ''].join(':').replace(/:+$/, '')).join(',');
}

function normalizeInput(inp) {
  let raw = [];
  if (Array.isArray(inp.holdings)) raw = inp.holdings;
  else if (typeof inp.holdings === 'string' && inp.holdings.trim()) raw = parseCompact(inp.holdings, inp.units === 'weights' ? 'weights' : 'shares');
  if (inp.csv) raw = raw.concat(parseCsv(inp.csv));
  if (!raw.length) throw new ApiError(400, 'no_holdings', 'Provide holdings: JSON array [{ticker, shares|weight, cost_basis?, expense_ratio?}], or holdings=AAPL:10,MSFT:5 (add units=weights for percentages), or csv text.');
  if (raw.length > MAX_HOLDINGS) throw new ApiError(400, 'too_many_holdings', `Max ${MAX_HOLDINGS} holdings per request (got ${raw.length}).`);
  const sm = {}; if (inp.sector_map && typeof inp.sector_map === 'object') for (const [k, v] of Object.entries(inp.sector_map)) sm[normTicker(k)] = String(v);
  const seen = new Map(), notes = [];
  for (const r of raw) {
    const ticker = normTicker(r.ticker || r.symbol);
    if (!ticker) throw new ApiError(400, 'bad_holding', 'Every holding needs a ticker.');
    const shares = numOrNull(r.shares ?? r.quantity), weight = numOrNull(r.weight ?? r.weight_pct), cost = numOrNull(r.cost_basis), er = numOrNull(r.expense_ratio);
    for (const [n, v] of [['shares', shares], ['weight', weight], ['cost_basis', cost], ['expense_ratio', er]]) if (Number.isNaN(v)) throw new ApiError(400, 'bad_number', `Holding ${ticker}: ${n} is not a number.`);
    if (shares != null && weight != null) throw new ApiError(400, 'shares_and_weight', `Holding ${ticker}: give shares OR weight, not both.`);
    if (shares == null && weight == null) throw new ApiError(400, 'missing_size', `Holding ${ticker}: shares or weight is required.`);
    if ((shares != null && shares <= 0) || (weight != null && weight <= 0)) throw new ApiError(400, 'bad_number', `Holding ${ticker}: shares/weight must be > 0.`);
    if (er != null && (er < 0 || er > 10)) throw new ApiError(400, 'bad_expense_ratio', `Holding ${ticker}: expense_ratio is in percent per year (e.g. 0.09 means 0.09%); got ${er}.`);
    if (cost != null && cost < 0) throw new ApiError(400, 'bad_number', `Holding ${ticker}: cost_basis must be >= 0 (USD per share).`);
    const h = { ticker, shares, weight, cost_basis: cost, expense_ratio: er, sector: r.sector ? String(r.sector) : sm[ticker] || null };
    if (seen.has(ticker)) { const p = seen.get(ticker); if ((p.shares == null) !== (h.shares == null)) throw new ApiError(400, 'mixed_units', `Duplicate ticker ${ticker} mixes shares and weights.`); if (p.shares != null) { if (p.cost_basis != null && h.cost_basis != null) p.cost_basis = (p.cost_basis * p.shares + h.cost_basis * h.shares) / (p.shares + h.shares); else p.cost_basis = null; p.shares += h.shares; } else p.weight += h.weight; p.expense_ratio = p.expense_ratio ?? h.expense_ratio; p.sector = p.sector || h.sector; notes.push(`Duplicate lines for ${ticker} were merged${p.cost_basis != null ? ' (cost basis share-weighted)' : ''}.`); }
    else seen.set(ticker, h);
  }
  const hs = [...seen.values()];
  const nS = hs.filter(h => h.shares != null).length;
  if (nS && nS !== hs.length) throw new ApiError(400, 'mixed_units', 'Use shares for ALL holdings or weights for ALL holdings, not a mix.');
  return { holdings: hs, units: nS ? 'shares' : 'weights', notes };
}

// ---------- series helpers ----------
const idxAtOrBefore = (hist, d) => { let lo = 0, hi = hist.length - 1, ans = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (hist[m].d <= d) { ans = m; lo = m + 1; } else hi = m - 1; } return ans; };
function shiftDate(iso, { months = 0, years = 0 }) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - months - years * 12); return d.toISOString().slice(0, 10); }

function periodReturns(cal, E, hold, bench, periods) {
  // cal: benchmark trading dates. hold: [{ticker,w,hist}] with w summing to 1 (current weights). Fixed weights, daily rebalanced.
  const out = {};
  const ei = cal.indexOf(E);
  for (const [name, target] of periods) {
    const si = idxAtOrBefore(cal.map(d => ({ d })), target);
    if (si < 0 || si >= ei) { out[name] = { portfolio_pct: null, benchmark_pct: null, active_pct: null, start_date: null, reason: 'Not enough price history for this period.' }; continue; }
    const S = cal[si];
    const covered = hold.filter(h => h.hist && h.hist.length && h.hist[0].d <= S);
    const missing = hold.filter(h => !covered.includes(h)).map(h => h.ticker);
    const cw = covered.reduce((s, h) => s + h.w, 0);
    let port = null;
    if (covered.length && cw > 0) {
      let cum = 1;
      const ptr = covered.map(h => idxAtOrBefore(h.hist, cal[si]));
      for (let k = si + 1; k <= ei; k++) {
        let r = 0;
        covered.forEach((h, j) => { const a0 = h.hist[ptr[j]].a; let p = ptr[j]; while (p + 1 < h.hist.length && h.hist[p + 1].d <= cal[k]) p++; const a1 = h.hist[p].a; r += (h.w / cw) * (a1 / a0 - 1); ptr[j] = p; });
        cum *= 1 + r;
      }
      port = (cum - 1) * 100;
    }
    const bi = idxAtOrBefore(bench.history, S), be = idxAtOrBefore(bench.history, E);
    const b = (bench.history[be].a / bench.history[bi].a - 1) * 100;
    out[name] = { start_date: S, end_date: E, portfolio_pct: r2(port), benchmark_pct: r2(b), active_pct: port == null ? null : r2(port - b), coverage_weight_pct: r2(cw * 100, 1), ...(missing.length ? { excluded_for_short_history: missing, reason: `Holdings without price history back to ${S} were excluded and the remaining weights re-normalized: ${missing.join(', ')}.` } : {}) };
  }
  return out;
}
function holdingReturn(h, E, S) {
  if (!h.hist || !h.hist.length || h.hist[0].d > S) return null;
  const a = idxAtOrBefore(h.hist, S), b = idxAtOrBefore(h.hist, E);
  return r2((h.hist[b].a / h.hist[a].a - 1) * 100);
}

const bucket = (rows, keyFn) => {
  const m = new Map();
  for (const r of rows) { const k = keyFn(r) || 'Unclassified'; const o = m.get(k) || { name: k, weight_pct: 0, tickers: [] }; o.weight_pct += r.weight_pct; o.tickers.push(r.ticker); m.set(k, o); }
  return [...m.values()].map(o => ({ ...o, weight_pct: r2(o.weight_pct) })).sort((a, b) => b.weight_pct - a.weight_pct);
};

async function classify(h) {
  let sec = null, reason = null;
  try { const e = await resolveTicker(h.ticker); const s = await getSubmissions(e.cik); sec = { name: s.name || e.name, sic: s.sic || null, industry: s.sicDescription || null }; }
  catch (e) { reason = e.code === 'unknown_ticker' ? 'Not an SEC-registered operating company in EDGAR ticker list (likely an ETF/fund or non-US security).' : 'SEC lookup failed: ' + e.message; }
  return { sec, reason };
}

// ---------- main ----------
async function buildPortfolio(inp) {
  const { holdings, units, notes } = normalizeInput(inp);
  const benchSym = normTicker(inp.benchmark || 'SPY');
  const bench = await getPrices(benchSym, '2y').catch(e => { throw new ApiError(e.status || 502, 'benchmark_unavailable', `Benchmark ${benchSym}: ${e.message}`); });
  const tickers = holdings.map(h => h.ticker);
  const prices = await pmap(tickers, 5, t => getPrices(t, '2y'));
  const cls = await pmap(holdings, 4, classify);
  const skipped = [];
  const rows = holdings.map((h, i) => {
    const p = prices[i].ok ? prices[i].v : null, c = cls[i].ok ? cls[i].v : { sec: null, reason: 'classification failed' };
    if (!p) skipped.push({ ticker: h.ticker, reason: prices[i].e.message });
    const it = p && p.instrumentType;
    const assetClass = it === 'ETF' ? 'ETF' : it === 'MUTUALFUND' ? 'Mutual fund' : it === 'EQUITY' ? 'Equity' : p ? (c.sec ? 'Equity' : 'Unclassified') : 'Unclassified';
    return { ...h, name: (c.sec && c.sec.name) || (p && p.name) || null, price: p ? r2(p.price, 4) : null, price_as_of: p ? (p.asOf || null) : null, hist: p ? p.history : null, asset_class: assetClass, sic: c.sec ? c.sec.sic : null, industry: c.sec ? c.sec.industry : null, class_reason: c.reason };
  });
  let live = rows;
  if (units === 'shares') {
    live = rows.filter(r => r.price != null);
    if (!live.length) throw new ApiError(502, 'no_prices', 'No price data could be loaded for any holding: ' + skipped.map(s => `${s.ticker} (${s.reason})`).join('; '));
    const tot = live.reduce((s, r) => s + r.shares * r.price, 0);
    live.forEach(r => { r.market_value = r2(r.shares * r.price); r.weight_frac = r.shares * r.price / tot; });
    var totalValue = r2(tot);
  } else {
    const tw = rows.reduce((s, r) => s + r.weight, 0);
    rows.forEach(r => { r.weight_frac = r.weight / tw; });
    if (Math.abs(tw - 100) > 0.5 && Math.abs(tw - 1) > 0.005) notes.push(`Weights summed to ${r2(tw, 3)}, so they were normalized to 100%.`);
    var totalValue = null;
  }
  const out = live.map(r => {
    const o = { ticker: r.ticker, name: r.name, weight_pct: r2(r.weight_frac * 100), asset_class: r.asset_class, sector: r.sector || r.industry || null, sector_source: r.sector ? 'user-provided' : r.industry ? 'SEC SIC code ' + r.sic : null, sic_division: sicDivision(r.sic), price: r.price, price_as_of: r.price_as_of, shares: r.shares, market_value_usd: r.market_value ?? null, cost_basis_per_share: r.cost_basis, expense_ratio_pct: r.expense_ratio };
    if (r.cost_basis != null && r.shares != null && r.price != null) { const cost = r.cost_basis * r.shares; o.unrealized_gain_usd = r2(r.market_value - cost); o.unrealized_gain_pct = cost > 0 ? r2((r.market_value / cost - 1) * 100) : null; }
    else if (r.cost_basis != null) o.unrealized_gain_note = 'Needs shares + price to compute a gain; weights-only input has no dollar basis.';
    if (!o.sector && r.class_reason) o.unclassified_reason = r.class_reason;
    return o;
  });
  // performance
  const cal = bench.history.map(x => x.d), E = cal[cal.length - 1];
  const ytdTarget = (new Date(E + 'T00:00:00Z').getUTCFullYear() - 1) + '-12-31';
  const periods = [['1m', shiftDate(E, { months: 1 })], ['3m', shiftDate(E, { months: 3 })], ['ytd', ytdTarget], ['1y', shiftDate(E, { years: 1 })]];
  const hold = live.map(r => ({ ticker: r.ticker, w: r.weight_frac, hist: r.hist }));
  const perf = periodReturns(cal, E, hold, bench, periods);
  const perHolding = live.map(r => { const o = {}; for (const [n, t] of periods) { const S = perf[n].start_date; o[n] = S ? holdingReturn(r, E, S) : null; } return { ticker: r.ticker, ...o }; });
  // fees
  const withER = live.filter(r => r.expense_ratio != null), covW = withER.reduce((s, r) => s + r.weight_frac, 0);
  const drag = withER.length ? withER.reduce((s, r) => s + r.weight_frac * r.expense_ratio, 0) : null;
  const fees = { weighted_expense_ratio_pct: r2(drag, 4), annual_cost_usd: drag != null && totalValue != null ? r2(totalValue * drag / 100) : null, weight_with_expense_ratio_pct: r2(covW * 100, 1), holdings_without_expense_ratio: live.filter(r => r.expense_ratio == null).map(r => r.ticker), note: 'Uses ONLY expense ratios you provided (percent per year; stocks have none unless you enter one). Expense ratios are never guessed or looked up. Fee drag covers only the weight that has a provided ratio, so it is a lower bound if some ratios are missing.' };
  if (drag == null) fees.reason = 'No expense ratios were provided, so fee drag is not computed.';
  // concentration
  const ws = live.map(r => ({ t: r.ticker, w: r.weight_frac })).sort((a, b) => b.w - a.w);
  const hhi = ws.reduce((s, x) => s + (x.w * 100) ** 2, 0);
  const conc = { top1_pct: r2(ws[0].w * 100), top1_ticker: ws[0].t, top5_pct: r2(ws.slice(0, 5).reduce((s, x) => s + x.w, 0) * 100), hhi: Math.round(hhi), effective_number_of_holdings: r2(10000 / hhi, 1), hhi_label: hhi < 1500 ? 'low concentration' : hhi <= 2500 ? 'moderate concentration' : 'high concentration', hhi_note: 'HHI = sum of squared percentage weights (0-10,000). Labels use the common <1,500 / 1,500-2,500 / >2,500 convention; they are descriptive only.' };
  const allocation = {
    by_holding: out.map(o => ({ ticker: o.ticker, name: o.name, weight_pct: o.weight_pct })).sort((a, b) => b.weight_pct - a.weight_pct),
    by_asset_class: bucket(out, o => o.asset_class === 'Unclassified' ? null : o.asset_class),
    by_sector: bucket(out, o => o.sector),
    by_sic_division: bucket(out, o => o.sic_division),
    note: 'Sector = your sector_map/CSV value if given, otherwise the SEC SIC industry description of the issuer. ETFs, funds and securities without an SEC SIC code are "Unclassified" unless you provide a mapping.',
  };
  const result = {
    ok: true, as_of: E, benchmark: { ticker: benchSym, name: bench.name, source: bench.source, last_price_date: E },
    input: { units, holdings_count: holdings.length, total_market_value_usd: totalValue, benchmark: benchSym },
    holdings: out, skipped_holdings: skipped, allocation, concentration: conc,
    performance: { method: 'Total return from ADJUSTED daily closes (includes dividends/splits as adjusted by the feed). Portfolio return assumes TODAY\'S weights were held constant over each window (rebalanced daily) - it is a "what if the current mix had been held" calculation, NOT your actual realized return. Fees, taxes, trading costs and intra-period flows are not modeled. Benchmark is the same window\'s adjusted-close return.', periods: perf, by_holding_pct: perHolding },
    fees, notes: [...notes, ...(skipped.length ? [`Skipped (no price data): ${skipped.map(s => s.ticker).join(', ')}; remaining weights re-normalized.`] : [])],
    disclaimer: DISCLAIMER,
  };
  result.summary = summarize(result);
  result._h = { holdings: live.map(r => ({ ticker: r.ticker, shares: r.shares, weight_input: r.weight, cost_basis: r.cost_basis, expense_ratio: r.expense_ratio, sector: r.sector })), units };
  return result;
}

function summarize(r) {
  const s = [], c = r.concentration, p = r.performance.periods, f = r.fees;
  const n = r.input.holdings_count - r.skipped_holdings.length;
  s.push(`The portfolio has ${n} holdings${r.input.total_market_value_usd != null ? ` worth about $${Math.round(r.input.total_market_value_usd).toLocaleString('en-US')}` : ''} as of ${r.as_of}.`);
  const sec = r.allocation.by_sector.filter(x => x.name !== 'Unclassified')[0], unc = r.allocation.by_sector.find(x => x.name === 'Unclassified');
  if (sec) s.push(`The largest classified sector bucket is "${sec.name}" at ${sec.weight_pct}%${unc ? `; ${unc.weight_pct}% of the portfolio is Unclassified (ETFs/funds or securities without an SEC SIC code, unless you map them)` : ''}.`);
  else s.push('No holdings could be assigned a sector (all are Unclassified); supply a sector_map to see sector exposure.');
  s.push(`Concentration: the top holding (${c.top1_ticker}) is ${c.top1_pct}% and the top 5 are ${c.top5_pct}% of the portfolio; HHI is ${c.hhi} (${c.hhi_label}), equal to about ${c.effective_number_of_holdings} equal-weighted positions.`);
  const parts = [['1m', '1 month'], ['3m', '3 months'], ['ytd', 'YTD'], ['1y', '1 year']].filter(([k]) => p[k] && p[k].portfolio_pct != null).map(([k, l]) => `${p[k].portfolio_pct}% (${l}) vs ${r.benchmark.ticker} ${p[k].benchmark_pct}% (${p[k].active_pct >= 0 ? '+' : ''}${p[k].active_pct} pts)`);
  s.push(parts.length ? `Holding today's weights constant, the portfolio returned ${parts.join('; ')}. This is a hypothetical constant-weight calculation, not realized performance.` : 'Performance vs the benchmark could not be computed from the available price history.');
  if (f.weighted_expense_ratio_pct != null) s.push(`Based on the expense ratios you provided (covering ${f.weight_with_expense_ratio_pct}% of the portfolio), the weighted fee drag is ${f.weighted_expense_ratio_pct}% per year${f.annual_cost_usd != null ? ` (about $${Math.round(f.annual_cost_usd).toLocaleString('en-US')} a year)` : ''}.`);
  else s.push('No expense ratios were provided, so fee drag was not computed.');
  return s.join(' ');
}

const publicResult = (r, exportUrl) => { const { _h, ...rest } = r; return { ...rest, excel_download_url: exportUrl }; };
const exportQuery = (r, benchmark) => { const qs = new URLSearchParams({ holdings: compactOf(r._h.holdings, r._h.units), units: r._h.units, benchmark, format: 'xlsx' }); return qs.toString(); };

module.exports = { buildPortfolio, normalizeInput, parseCsv, parseCompact, publicResult, exportQuery, MAX_HOLDINGS };
