'use strict';
const { resolveFilerEntity, filingUrl, pmap, normTicker, secFetch } = require('./sec');
const { parseAdsRatio } = require('./cover-shares');
const { getFundamentals } = require('./xbrl');
const { getPrices } = require('./prices');
const { pickPeers, pickGroupPeers } = require('./peers');
const { peerFundamentals } = require('./peerfig');
const { logEvent } = require('./persist');
// the collaborators, replaceable by tests (a failed or empty peer fetch is simulated through these)
const deps = { getFundamentals, getPrices, pickPeers, pickGroupPeers, peerFundamentals, resolveFilerEntity };
const { ApiError, DISCLAIMER } = require('./http');
const PS = require('./memo/peerstats');

// market cap above this many times revenue triggers a look at the 10-K cover for an ADS ratio
const ADS_GATE_MCAP_TO_REVENUE = 25;
// market cap above this many times revenue cannot be a real valuation: the price and the share count are in different units; the peer is not used
const IMPLAUSIBLE_MCAP_TO_REVENUE = 300;
const r1 = x => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
const r2 = x => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);
const m = x => (x == null ? null : x / 1e6);

function srcOf(label, o) {
  if (!o) return null;
  return { item: label, period_end: o.periodEnd || o.asOf || o.end, form: o.form, filed: o.filed, accession: o.accn || o.accession, basis: o.basis || undefined };
}

// role 'target': figures read live. role 'peer': the peer's FILED figures come from the cache layer (lib/peerfig.js: fresh copy, re-check by latest accession,
// retry with backoff, labelled fallback to the last good copy); only the price is fetched live.
async function buildRow(ticker, role, cikOverride, opts = {}) {
  const base = cikOverride ? { cik: cikOverride, ticker } : await deps.resolveFilerEntity(ticker);
  let figures = null;
  const figP = role === 'peer' ? deps.peerFundamentals(base.cik, { log: opts.log, ticker: base.ticker || ticker, deadlineAt: opts.deadlineAt || null }).then(r => { figures = r.figures; return r.f; }) : deps.getFundamentals(base.cik);
  const [f, px] = await Promise.all([figP, deps.getPrices(base.ticker || ticker, '5d').catch(e => ({ error: e }))]);
  const why = {};
  const price = px && !px.error ? px.price : null;
  if (price == null) why.price = px && px.error ? px.error.message : 'price unavailable';
  const shares = f.shares ? f.shares.value : null;
  if (shares == null) why.market_cap = 'No share count in XBRL.';
  // price is per traded unit and the cover-page count is of ordinary shares: for an ADS issuer market cap would be too large by the ADS ratio.
  // Only checked when price x shares is implausibly large against revenue (a fetch of the 10-K cover for every peer would be slow).
  let ads = null;
  const revForGate = f.revenue && !f.financial ? f.revenue.value : null;
  if (price != null && shares != null && revForGate > 0 && price * shares / revForGate > ADS_GATE_MCAP_TO_REVENUE && f.latestFiling && f.latestFiling.url) {
    try { const a = parseAdsRatio(await secFetch(f.latestFiling.url, { text: true, ttlMs: 3600e3 })); if (a && a.ratio > 1) ads = { ...a, url: f.latestFiling.url }; } catch (e) { /* cover not readable: no adjustment, the caveat below says so */ }
  }
  const mcap = price != null && shares != null ? price * shares / (ads ? ads.ratio : 1) : null;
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
  if (ads) caveats.push(`Traded as American Depositary Shares (${ads.text}); the share count is of ordinary shares, so market cap = price x shares / ${ads.ratio}.`);
  else if (price != null && shares != null && revForGate > 0 && price * shares / revForGate > ADS_GATE_MCAP_TO_REVENUE) caveats.push(`Market cap is ${(price * shares / revForGate).toFixed(0)}x revenue; no ADS ratio was found on the filing cover, so the price/share-count units could not be reconciled.`);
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
    figures_source: figures ? { source: figures.source, saved_at: figures.saved_at, checked_at: figures.checked_at, filed: figures.latest_filing && figures.latest_filing.filed, period_end: figures.latest_filing && figures.latest_filing.period_end, error: figures.error } : null,
    data_flag: mcap != null && revForGate > 0 && mcap / revForGate > IMPLAUSIBLE_MCAP_TO_REVENUE ? `Market cap is ${Math.round(mcap / revForGate).toLocaleString('en-US')}x revenue, which is not a real valuation (price and share count are probably in different units); not used.` : null,
    ads: ads ? { ratio: ads.ratio, text: ads.text, url: ads.url } : null,
    debt_components: bs ? bs.debtComponents : null,
    not_available: why,
    _nm: { ev_to_ebitda: eb != null && eb <= 0 ? 'negative' : null, pe_ratio: eps != null && eps <= 0 ? 'negative' : null, ev_to_revenue: rev != null && rev <= 0 ? 'negative' : null },
    caveats,
    _raw: { price, shares, mcap, ev, rev, oi, eb, ni, eps, bs, ebitda: f.ebitda },
  };
  return row;
}

// Peer-count rule (see docs/peer-widening.md): fewer than MIN_PEERS through the screens -> widen in labelled steps. GROUP_CANDIDATES: how many more companies of the
// wider industry group are read (nearest in size first). SIZE_STEPS: the size band (default 5%) relaxed modestly; the last value is the quality floor.
const WIDEN = { MIN_PEERS: 4, GROUP_CANDIDATES: 14, SIZE_STEPS: [0.03, 0.02] };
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

async function buildComps({ ticker, peers, maxPeers = 6, extra = 4, exclude = [], include = [], mixProvider = null, targetMix = null, mixBudgetMs = 25000, nm = null, extraSegments = null, widenSics = null, deadlineAt = null, widen = true }) {
  const log = [], T0 = Date.now(), timing = {};
  const target = await deps.resolveFilerEntity(ticker);
  maxPeers = Math.max(1, Math.min(8, Number(maxPeers) || 6));
  const tRow = await buildRow(target.ticker, 'target', target.cik);
  timing.target_ms = Date.now() - T0;
  let peerList, peerMethod, codesSearched = [];
  const userPeers = (peers || '').split(/[,\s]+/).map(normTicker).filter(Boolean).filter(x => x !== target.ticker).slice(0, 10);
  const notes = [];
  if (userPeers.length) { peerList = userPeers.map(t => ({ ticker: t })); peerMethod = 'user-supplied peers'; }
  else {
    if (!tRow.sic) throw new ApiError(422, 'no_sic', 'Target has no SIC code on EDGAR; supply peers explicitly.');
    const tp = Date.now();
    const pk = await deps.pickPeers({ sic: tRow.sic, cik: target.cik, financial: /^(6)/.test(tRow.sic) && Number(tRow.sic) <= 6799, targetSizeFallback: tRow._raw.rev, n: maxPeers + extra, log });
    timing.pick_ms = Date.now() - tp;
    peerList = pk.peers;
    codesSearched = [`${tRow.sic} (same code as the target)`];
    if (pk.widened) codesSearched.push(`the other codes of the ${String(tRow.sic).slice(0, 3)}x group (added because the list was short)`);
    // TEST OPTION, off by default: also search neighbouring codes (for pharma: 2833, 2835, 2836 - Gilead and Amgen are 2836), merged by closeness of size
    if (widenSics && widenSics.length) {
      const have = new Set(peerList.map(p => p.ticker));
      const merged = peerList.slice();
      for (const code of widenSics.map(String).filter(c => c !== String(tRow.sic))) {
        const w = await deps.pickPeers({ sic: code, cik: target.cik, financial: false, targetSizeFallback: tRow._raw.rev, n: maxPeers + extra, exactOnly: true, log }).catch(() => ({ peers: [] }));
        codesSearched.push(`${code} (neighbouring code, searched on request)`);
        for (const p of w.peers) if (p.ticker !== target.ticker && !have.has(p.ticker)) { have.add(p.ticker); merged.push({ ...p, sic_match: `neighbouring SIC ${code} (searched on request)` }); }
      }
      const tgt = pk.targetSize || tRow._raw.rev;
      merged.sort((a, b) => (tgt ? Math.abs(Math.log(a.size / tgt)) - Math.abs(Math.log(b.size / tgt)) : 0));
      peerList = merged.slice(0, maxPeers + extra + widenSics.length * 2);
    }
    peerMethod = `Same SIC code ${tRow.sic} (${tRow.industry}) on EDGAR, ranked by closeness of size proxy = ${pk.sizeLabel}; ${pk.candidates} sized same-SIC candidates with tickers${pk.widened ? '; list was short so sibling SIC codes in the same 3-digit group were added' : ''}. Peers with no usable revenue/market cap were dropped. Market cap is shown for each peer but was not used for ranking.`;
    if (!peerList.length) notes.push('No same-SIC peers with a ticker and size data were found; supply peers explicitly.');
  }
  // business lines of the target that need their own peers (e.g. MedTech for a diversified health-care issuer): the largest companies of the
  // matching device SIC codes, nearest in size to that business line. Chosen on purpose, so they are not dropped for margin or growth differences.
  if (!userPeers.length && extraSegments && extraSegments.length) {
    const have = new Set(peerList.map(p => p.ticker));
    for (const seg of extraSegments) {
      const found = [];
      for (const sic of seg.sics) {
        const pk = await deps.pickPeers({ sic, cik: '0', financial: false, targetSizeFallback: seg.revenue, n: 3, log }).catch(() => ({ peers: [] }));
        for (const p of pk.peers) if (p.ticker !== target.ticker && !have.has(p.ticker)) found.push({ ...p, sic_match: `${seg.label} segment, SIC ${sic}`, segment_peer: seg.label });
      }
      found.sort((x, y) => Math.abs(Math.log(x.size / seg.revenue)) - Math.abs(Math.log(y.size / seg.revenue)));
      for (const p of found.slice(0, (seg.max || 3) + 2)) { peerList.push(p); have.add(p.ticker); } // two spares: a candidate can fail the size / data screens
      if (found.length) notes.push(`${seg.label} is ${seg.share != null ? (seg.share * 100).toFixed(0) + '% of the target\'s revenue' : 'a reported segment of the target'}: up to ${seg.max || 3} peer(s) (of ${Math.min(found.length, (seg.max || 3) + 2)} candidates) added from device SIC codes ${seg.sics.join('/')} (nearest in size to the segment's revenue).`);
    }
  }
  // time budget: the whole valuation stage must end inside its hard limit, so peers get what is left minus a reserve for the revenue mix; a peer not read in time
  // uses its cached figures (labelled) or is listed as not read, instead of the whole stage failing
  const hardEnd = deadlineAt || (T0 + 30000), peerEnd = Math.min(hardEnd - (mixProvider && targetMix ? 6000 : 1500), Date.now() + 22000);
  const tPeers = Date.now();
  const res = await pmap(peerList, 4, p => buildRow(p.ticker, 'peer', p.cik, { log, deadlineAt: peerEnd }));
  timing.peers_ms = Date.now() - tPeers;
  const peerRows = [], skipped = [], records = [], sizeOf = new Map(peerList.map(p => [p.ticker, p.size]));
  const ingest = (list, results) => results.forEach((r, i) => {
    const tk = list[i].ticker;
    if (r.ok) { peerRows.push({ ...r.v, sic_match: list[i].sic_match, segment_peer: list[i].segment_peer || null }); const fs = r.v.figures_source; records.push({ ticker: tk, source: fs ? fs.source : 'live', saved_at: fs ? fs.saved_at : null, checked_at: fs ? fs.checked_at : null, filed: fs ? fs.filed : null, period_end: fs ? fs.period_end : null, error: fs ? fs.error : null }); }
    else { skipped.push({ ticker: tk, reason: (r.e && r.e.code === 'time_budget') ? 'Not read: the time budget for peer figures ran out and no cached figures exist for this peer.' : `Could not be read${r.e && r.e.attempts ? ` after ${r.e.attempts} attempts` : ''}: ${r.e.message}`, fetch_failed: true }); records.push({ ticker: tk, source: 'failed', error: r.e.message }); logEvent(log, { evt: 'peer_skipped', ticker: tk, message: String(r.e.message).slice(0, 160) }); }
  });
  ingest(peerList, res);
  let requested = peerList.length, pool = peerRows;
  const isUsable = r => r.market_cap_usd_m != null && (r.revenue_ltm_usd_m != null || r.net_income_ltm_usd_m != null);
  const screenUsable = rows => { rows.filter(r => !isUsable(r)).forEach(r => skipped.push({ ticker: r.ticker, reason: 'Insufficient XBRL/price data (no revenue/net income or market cap).' })); return rows.filter(isUsable); };
  if (!userPeers.length) pool = screenUsable(peerRows);
  const sel0 = { target: tRow, exclude, include, userSupplied: userPeers.length > 0, tinyRatio: null };
  // pass 1 (no revenue mix yet): which peers survive the business-mix screen; MedTech-type segment peers are reserved first, the rest in size order
  // up to 3 segment peers (extra to the limit), then up to maxPeers same-SIC peers in size order
  const SEG_MAX = 3;
  const choose = rows => { const seg = rows.filter(r => r.segment_peer).slice(0, SEG_MAX), rest = rows.filter(r => !r.segment_peer).slice(0, maxPeers); return [...seg, ...rest].map(r => r.ticker); };
  // ---- peer-count rule: fewer than WIDEN.MIN_PEERS peers through the screens -> widen in labelled steps, stop at the minimum or at the quality floor ----
  // Inclusion never uses the revenue mix, so the decision to widen (and every step) is identical at quick and deep depth. Not run for user-supplied peers.
  // the count that matters is per multiple: the fewest peers with a meaningful (positive, below the NM limit) value for any one multiple the target uses
  const nmL = PS.normLimits(nm), KEYS = /Financial company/.test((tRow.not_available || {}).ev || '') ? ['pe_ratio'] : ['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue'];
  const includedAt = (rows, tiny) => {
    const sel = PS.applyPeerSelection(rows.map(r => ({ ...r, mix: null })), { ...sel0, tinyRatio: tiny }), take = choose(sel.filter(r => r.included)), inc = sel.filter(r => take.includes(r.ticker));
    const per = Object.fromEntries(KEYS.map(k => [k, inc.filter(r => PS.classify(k, r[k], nmL).value != null).length]));
    return Object.assign(take, { per, min: Math.min(...Object.values(per)) });
  };
  const fmtPer = per => Object.entries(per).map(([k, v]) => `${{ ev_to_ebitda: 'EV/EBITDA', pe_ratio: 'P/E', ev_to_revenue: 'EV/Revenue' }[k]} ${v}`).join(', ');
  let widening = null;
  if (widen && !userPeers.length) {
    const first = includedAt(pool, null);
    if (first.min < WIDEN.MIN_PEERS) {
      const base3 = String(tRow.sic).slice(0, 3), steps = [], firstStep = new Map(first.map(t => [t, 0]));
      let cur = first.min, last = first, tiny = null, groupErr = null, groupRead = 0;
      const note = (ids) => ids.forEach(t => { if (!firstStep.has(t)) firstStep.set(t, steps.length); });
      // step 1: the whole industry group (first three digits of the SIC code), not only the same code and not only the nearest 14
      if (Date.now() < peerEnd - 1500) {
        let g = { peers: [], codes: [], failed_codes: [], targetSize: null };
        try { g = await deps.pickGroupPeers({ sic: tRow.sic, cik: target.cik, financial: /^(6)/.test(tRow.sic) && Number(tRow.sic) <= 6799, targetSizeFallback: tRow._raw.rev, n: WIDEN.GROUP_CANDIDATES, skip: new Set(peerList.map(p => p.ticker)), log }); } catch (e) { groupErr = e.message; logEvent(log, { evt: 'widen_failed', message: String(e.message).slice(0, 160) }); }
        const add = g.peers.filter(p => p.ticker !== target.ticker);
        groupRead = add.length;
        if (add.length) {
          add.forEach(p => sizeOf.set(p.ticker, p.size));
          const before = peerRows.length;
          ingest(add, await pmap(add, 4, p => buildRow(p.ticker, 'peer', p.cik, { log, deadlineAt: peerEnd })));
          requested += add.length;
          const fresh = screenUsable(peerRows.slice(before));
          pool = pool.concat(fresh);
          const tg = g.targetSize || tRow._raw.rev;
          if (tg) { const seg = pool.filter(r => r.segment_peer), rest = pool.filter(r => !r.segment_peer).sort((a, b) => Math.abs(Math.log((sizeOf.get(a.ticker) || tg) / tg)) - Math.abs(Math.log((sizeOf.get(b.ticker) || tg) / tg))); pool = seg.concat(rest); }
        }
        const now = includedAt(pool, null);
        steps.push({ step: 1, key: 'industry_group', label: `Wider industry group: all SIC codes ${base3}0-${base3}9 (the target's code is ${tRow.sic})`, candidates_read: groupRead, codes_failed: g.failed_codes || [], error: groupErr, included_before: cur, included_after: now.min, peers_after: now.length, per_multiple_after: now.per });
        note(now); cur = now.min; last = now;
        if (g.failed_codes && g.failed_codes.length) codesSearched.push(`${base3}x group: code(s) ${g.failed_codes.join(', ')} could not be read`);
      } else steps.push({ step: 1, key: 'industry_group', label: `Wider industry group: all SIC codes ${base3}0-${base3}9`, candidates_read: 0, error: 'time budget', included_before: cur, included_after: cur, peers_after: first.length, per_multiple_after: first.per });
      codesSearched.push(`the whole ${base3}x group (added because fewer than ${WIDEN.MIN_PEERS} peers had a meaningful value for at least one multiple)`);
      // steps 2-3: relax the size band modestly (only applies when the target is a large issuer, which is when a size band is used), down to a floor
      if (cur < WIDEN.MIN_PEERS && PS.isLargeIssuer(tRow)) {
        for (const ratio of WIDEN.SIZE_STEPS) {
          if (cur >= WIDEN.MIN_PEERS) break;
          const now = includedAt(pool, ratio);
          steps.push({ step: steps.length + 1, key: 'size_band', label: `Size band relaxed from ${PS.TINY.market_cap_ratio * 100}% to ${ratio * 100}% of the target's market cap or revenue`, size_band_pct: ratio * 100, included_before: cur, included_after: now.min, peers_after: now.length, per_multiple_after: now.per });
          tiny = ratio; note(now); cur = now.min; last = now;
        }
      }
      const final = cur, short = Object.entries(last.per).filter(([, v]) => v < WIDEN.MIN_PEERS);
      const stepTxt = steps.map(x => `Step ${x.step}, ${x.label}${x.key === 'industry_group' ? ` (${x.candidates_read} more candidate(s) read, nearest in size first)` : ''}: ${x.peers_after} peers through the screens; meaningful values ${fmtPer(x.per_multiple_after)}.`).join(' ');
      widening = {
        triggered: true, min_peers: WIDEN.MIN_PEERS, size_floor_pct: WIDEN.SIZE_STEPS[WIDEN.SIZE_STEPS.length - 1] * 100, size_band_pct: (tiny != null ? tiny : PS.TINY.market_cap_ratio) * 100,
        before: first.min, after: final, peers_before: first.length, peers_after: last.length, per_multiple_before: first.per, per_multiple_after: last.per, reached: final >= WIDEN.MIN_PEERS, steps, size_band_applies: PS.isLargeIssuer(tRow),
        message: `Before widening, ${first.length} peer(s) passed the screens and the meaningful values per multiple were ${fmtPer(first.per)}: fewer than ${WIDEN.MIN_PEERS} for at least one multiple, so the search was widened in labelled steps. ${stepTxt} ` + (final >= WIDEN.MIN_PEERS
          ? `Stopped after step ${steps.length}: every multiple now has at least ${WIDEN.MIN_PEERS} meaningful values.`
          : `Fewer than ${WIDEN.MIN_PEERS} could be found for ${short.map(([k, v]) => `${{ ev_to_ebitda: 'EV/EBITDA', pe_ratio: 'P/E', ev_to_revenue: 'EV/Revenue' }[k]} (${v})`).join(', ')}: ${PS.isLargeIssuer(tRow) ? `the size band is not relaxed below ${WIDEN.SIZE_STEPS[WIDEN.SIZE_STEPS.length - 1] * 100}% (the quality floor)` : 'no size band applies to a target of this size, so there is nothing to relax'}, the business-mix, data and debt screens are not relaxed, and a peer whose multiple is negative or above the not-meaningful limit is not counted. Those medians rest on fewer values; the range shown for them is minimum to maximum, not the interquartile range.`) + (groupErr ? ` The industry-group search failed: ${groupErr}.` : ''),
      };
      sel0.tinyRatio = tiny;
      pool.forEach(r => { const st = firstStep.get(r.ticker); if (st) r.widen_step = st; });
    }
  }
  const fetchSummary = { requested, live: records.filter(x => x.source === 'live').length, cache: records.filter(x => x.source === 'cache').length, cache_fallback: records.filter(x => x.source === 'cache-fallback').length, failed: records.filter(x => x.source === 'failed').length, records, log: log.slice(-40), timing, cache_manifest: (() => { const m = require('./persist').manifest(); return m ? { built_at: m.built_at, sp500_retrieved: m.sp500 && m.sp500.retrieved, sp500_constituents: m.sp500 && m.sp500.constituents, files: m.files } : null; })() };
  const keepSet = new Set(userPeers.length ? PS.applyPeerSelection(pool, sel0).filter(r => r.included).map(r => r.ticker) : choose(PS.applyPeerSelection(pool, sel0).filter(r => r.included)));
  // optional revenue-mix enrichment (segment / product shares from each peer's 10-K inline XBRL); bounded by a time budget, never blocks the comps
  if (mixProvider && targetMix) {
    tRow.mix = targetMix;
    const t0 = Date.now(), mixBudget = Math.max(0, Math.min(mixBudgetMs, hardEnd - t0));
    // three at a time; a peer's revenue mix comes from the cache (keyed by its 10-K accession, so it never goes stale) or from its 10-K; failures are logged
    await pmap(pool.filter(r => keepSet.has(r.ticker)), 3, async r => {
      if (Date.now() - t0 > mixBudget) { r.mix_note = 'not read (time budget)'; return; }
      try { const left = Math.max(500, hardEnd - Date.now()); let timer; r.mix = await Promise.race([mixProvider(r), new Promise((_, rej) => { timer = setTimeout(() => rej(new Error('time budget')), left); })]).finally(() => clearTimeout(timer)); } catch (e) { r.mix_note = 'not read: ' + e.message; logEvent(log, { evt: 'mix_failed', ticker: r.ticker, message: String(e.message).slice(0, 160) }); }
    });
    timing.mix_ms = Date.now() - t0;
  }
  // inclusion is decided WITHOUT the revenue mix, so it is identical at every depth; where the mix was read it only refines the similarity score and the "why" text
  let kept = PS.applyPeerSelection(pool.map(r => ({ ...r, mix: null })), sel0);
  if (mixProvider && targetMix) {
    const withMix = PS.applyPeerSelection(pool, sel0);
    for (const r of kept) { const m = withMix.find(x => x.ticker === r.ticker); if (m) { r.similarity = m.similarity; r.similarity_components = m.similarity_components; r.why = m.why; r.mix = m.mix; } }
  }
  if (!userPeers.length) {
    // a peer you exclude keeps its place in the ranking: the next candidate is never pulled in silently to replace it
    // (the page sends every unticked row as excluded, including peers the screens had already dropped: those never held a place)
    const wouldBeIn = new Set(PS.applyPeerSelection(pool.map(r => ({ ...r, mix: null })), { ...sel0, exclude: [], include: [] }).filter(r => r.included).map(r => r.ticker));
    const byYou = r => r.excluded_reason === 'Excluded by you.' && wouldBeIn.has(r.ticker);
    const inc = kept.filter(r => r.included), ranked = kept.filter(r => r.included || byYou(r));
    const take = new Set(choose(ranked));
    inc.filter(r => !take.has(r.ticker)).forEach(r => skipped.push({ ticker: r.ticker, reason: 'Beyond the peer limit; computed but not used.' }));
    kept = kept.filter(r => !r.included || take.has(r.ticker));
  }
  const nmLimits = PS.normLimits(nm);
  const st = stats(kept, nmLimits);
  timing.total_ms = Date.now() - T0;
  return { target: tRow, peers: kept, skipped, fetch: fetchSummary, widening, stats_peers_only: st, nm_limits: nmLimits, method: { peer_selection: peerMethod, peer_widening: widening ? widening.message : null, codes_searched: userPeers.length ? ['none: the peers were supplied by you'] : [...codesSearched, ...((extraSegments || []).map(sg => `${sg.sics.join(' / ')} (${sg.label} segment peers)`))], ev_definition: 'EV = market cap + total debt + preferred + minority interest - (cash & equivalents + short-term investments), from the latest XBRL balance sheet. Market cap = latest price x cover-page shares outstanding.', ltm: 'LTM = latest fiscal year + current-year YTD - prior-year YTD (from 10-K/10-Q XBRL); if the prior-year YTD is missing, the latest fiscal year is used and labelled.', ebitda: 'EBITDA = operating income + depreciation & amortization (XBRL cash-flow D&A). Not computed for banks/insurers.', stats: 'Median and interquartile range (25th-75th percentile; min-max when fewer than 4 peers) across INCLUDED peers only (target excluded). Negative multiples and extremes (EV/EBITDA > 60x, P/E > 80x, EV/Revenue > 30x) are shown as NM and left out. Peers excluded automatically (business mix too different) or by the user are listed with the reason.' }, notes };
}

function slim(row) { const { _raw, ...rest } = row; return rest; }
function publicResult(c, exportUrl) {
  return {
    ok: true, as_of: new Date().toISOString(), target: slim(c.target), peers: c.peers.map(slim), skipped_peers: c.skipped, summary_stats_peers_only: c.stats_peers_only,
    target_vs_peer_median: Object.fromEntries(FIELDS.map(k => [k, c.target[k] != null && c.stats_peers_only[k].median != null ? { target: c.target[k], peer_median: c.stats_peers_only[k].median } : null])),
    methodology: c.method, notes: c.notes, excel_download_url: exportUrl, disclaimer: DISCLAIMER,
  };
}

module.exports = { buildComps, buildRow, publicResult, FIELDS, stats, _deps: deps };
