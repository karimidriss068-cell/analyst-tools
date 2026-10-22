'use strict';
// The seven "analyst modules" of the memo pipeline. Each stage is independent (ticker + options in, JSON out) so the browser can call
// them one at a time and every call fits in a Hobby-plan function. All numbers keep provenance; nothing is estimated or invented.
const { getProvider } = require('../providers');
const { filingRows, latestFiling } = require('../filings');
const Q = require('./quarter');
const RD = require('./release');
const RF = require('./rollforward');
const Seg = require('./segments');
const PS = require('./peerstats');
const Drv = require('./drivers');
const { faceNonOperating } = require('./ixstatement');
const { filingUrl, pmap, secFetch } = require('../sec');
const { googleNews } = require('../news');
const { ApiError } = require('../http');
const F = require('./fmt');
const D = require('./doc');
const { insiderActivity } = require('./insiders');
const { buildComps, buildRow } = require('../comps');
const { cachedLoad } = require('../persist');
const { series, annualObs } = require('../xbrl');
const { computeEarningsQuality } = require('./earnings_quality');
const { compare10Ks } = require('./filing-diff');
const { checkPlausibility } = require('./plausibility');

const DEPTH = {
  quick: { peers: 3, risks: 3, news: 3, form4: 0, years: 3, item1: 450 },
  standard: { peers: 5, risks: 6, news: 6, form4: 20, years: 5, item1: 900 },
  deep: { peers: 8, risks: 12, news: 10, form4: 40, years: 5, item1: 1500 },
};
const STAGES = ['filings', 'financials', 'valuation', 'moat', 'management', 'risks', 'news'];
const TITLES = { filings: 'Filings', financials: 'Financial statements', valuation: 'Valuation inputs', moat: 'Business & moat', management: 'Management & governance', risks: 'Risks', news: 'News & catalysts' };
const todayISO = () => new Date().toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400e3);

async function makeCtx({ ticker, depth = 'standard', peers = '', provider, exclude = '', include = '', nm = null }) {
  if (!DEPTH[depth]) throw new ApiError(400, 'bad_depth', 'depth must be quick, standard or deep.');
  const prov = getProvider(provider);
  const ent = await prov.resolveEntity(ticker);
  const sub = await prov.getFilingIndex(ent);
  const rows = filingRows(sub);
  const byAccn = new Map(rows.map(r => [r.accession, r]));
  const cfg = DEPTH[depth];
  const ctx = {
    prov, ent, sub, depth, cfg, rows, peersParam: peers, nmParam: nm, today: todayISO(),
    excludeParam: String(exclude || '').split(/[,\s]+/).filter(Boolean), includeParam: String(include || '').split(/[,\s]+/).filter(Boolean),
    link(accn) { const r = byAccn.get(accn); const base = filingUrl(ent.cik, accn); return r && r.primaryDoc ? base + r.primaryDoc : `${base}${accn}-index.htm`; },
    indexLink(accn) { return `${filingUrl(ent.cik, accn)}${accn}-index.htm`; },
    formOf(accn) { const r = byAccn.get(accn); return r ? r.form : null; },
    src(c, extra = {}) { return c && c.accn ? { kind: 'sec', accn: c.accn, form: c.form || ctx.formOf(c.accn), filed: c.filed || null, asOf: c.end || c.periodEnd || null, period: (byAccn.get(c.accn) || {}).reportDate || null, url: ctx.link(c.accn), ...extra } : null; },
    _fin: null, _tenK: null,
    // Snapshot from companyfacts; when operating income has to be derived, it is re-built using the non-operating items the issuer presents on the face
    // of its income statement (10-K inline XBRL), because issuers use the same us-gaap concepts differently (PFE vs JNJ).
    finRaw() {
      return (ctx._finRaw = ctx._finRaw || (async () => {
        let f = await prov.getFinancialSnapshot(ent, sub, 5);
        const y0 = f.years && f.years[0];
        if (y0) {
          try {
            const doc = await ctx.tenK();
            if (doc.ok && doc.html) {
              const IX = require('./ixstatement');
              const opts = {};
              if (!f.financial && y0.operatingIncome && y0.operatingIncome.derived) {
                const face = faceNonOperating(doc.html);
                const tp = y0.pretax && y0.pretax.v;
                if (face && tp != null && Math.abs(face.pretax.value - tp) <= 0.51e6) opts.face = face;
              }
              if (!f.financial) {
                const fr = IX.faceRevenue(doc.html);
                if (fr && fr.concept && y0.revenue && fr.concept !== String(y0.revenue.tag || '').replace(/^us-gaap:/, '')) {
                  const probe = await prov.getFinancialSnapshot(ent, sub, 1, { faceRevenueConcept: fr.concept });
                  const pr = probe.years[0] && probe.years[0].revenue;
                  if (pr && pr.tag === fr.concept && Math.abs(pr.v - fr.value) <= 0.51e6) opts.faceRevenueConcept = fr.concept;
                }
              }
              const fd = IX.faceDebt(doc.html); // debt exactly as presented on the balance sheet (see lib/memo/debt.js)
              if (fd) opts.faceDebt = fd;
              if (Object.keys(opts).length) {
                const f2 = await prov.getFinancialSnapshot(ent, sub, 5, opts);
                const d2 = f2.years[0] && f2.years[0].bal.debt;
                // accept the face-based debt only if it reproduces the balance sheet total of the latest fiscal year (+ the labelled note-level current portion, if any)
                if (opts.faceDebt && !(d2 && Math.abs(d2.v - fd.total - ((d2.components && d2.components.LongTermDebtCurrent && !fd.has_current_line) ? d2.components.LongTermDebtCurrent : 0)) <= 0.51e6)) { delete opts.faceDebt; f = opts.face ? await prov.getFinancialSnapshot(ent, sub, 5, { face: opts.face }) : f; }
                else f = f2;
              }
            }
          } catch (e) { /* keep the facts-only snapshot */ }
        }
        return f;
      })()); },
    // the newest earnings release, read once per request (used by the filings stage and by the roll-forward below)
    quarterData() { return (ctx._qd = ctx._qd || loadQuarter(ctx).catch(e => ({ error: e }))); },
    // the snapshot every stage uses: LTM revenue, net income and EPS are rolled forward from a newer earnings release when one exists (lib/memo/rollforward.js)
    fin() {
      return (ctx._fin = ctx._fin || (async () => {
        const raw = await ctx.finRaw();
        const f = { ...raw, ltm: { ...raw.ltm } };
        try {
          const qd = await ctx.quarterData();
          if (qd && qd.panel) { const r = RF.rollForward({ ltm: f.ltm, panel: qd.panel, labels: qd.labels, text: qd.text }); f.ltm = r.ltm; f.rollforward = r.info; }
          else f.rollforward = { status: 'NO_RELEASE', reason: qd && qd.error ? qd.error.message : 'no earnings release was read', rolled: [], kept: [] };
        } catch (e) { f.rollforward = { status: 'ERROR', reason: e.message, rolled: [], kept: [] }; }
        return applyPlausibility(f);
      })()); },
    tenK() { return (ctx._tenK = ctx._tenK || D.load10K(prov, ent, sub)); },
  };
  return ctx;
}

// Plausibility gate: figures that fail a 'suppress' rule are removed from the snapshot (every stage then reports them as flagged / not found);
// 'review' flags stay in place and are attached so the memo can show the value with a warning.
function applyPlausibility(fin) {
  const flags = checkPlausibility({ years: fin.years, ltm: fin.ltm, sic: fin.sic, financial: fin.financial });
  fin.flags = [];
  for (const y of fin.years) {
    y.flagged = {};
    for (const k of Object.keys(y)) {
      const f = flags.get(`fy${y.fy}.${k}`);
      if (!f) continue;
      fin.flags.push({ key: `fy${y.fy}.${k}`, fy: y.fy, metric: k, ...f });
      if (f.severity === 'suppress') { y.flagged[k] = { ...f, original: y[k] }; y[k] = null; }
      else y.flagged[k] = f;
    }
  }
  for (const k of Object.keys(fin.ltm)) {
    const f = flags.get(`ltm.${k}`);
    if (!f) continue;
    fin.flags.push({ key: `ltm.${k}`, metric: k, ...f });
    if (f.severity === 'suppress') { fin.ltm[k] = null; fin.why[k] = f.reason; }
  }
  return fin;
}

// ---- number register helpers ----
function mkNum(section, key, label, value, unit, display, src, status, method, detail) {
  return { section, key, label, value: F.isNum(value) ? value : null, unit, display, src: src || null, status, method: method || null, detail: detail || null };
}
const sourcesOf = nums => nums.map(n => n.src).filter(Boolean);

// How much of the earnings release the parsers recognised. Never silent: an unrecognised layout is reported with the 8-K link.
//   RECOGNIZED = headline metrics plus at least one of reconciliation / operational growth / guidance
//   PARTIAL = something was read, something was not (the missing pieces are listed)
//   LAYOUT_NOT_RECOGNIZED = a release was found but none of the parsers could read a table or guidance from it
function releaseParseStatus(panel, detail, lf, ctx) {
  const found = {
    headline_metrics: (panel.vs_prior_year || []).length > 0,
    adjusted_vs_reported: !!(panel.reported_vs_adjusted && panel.reported_vs_adjusted.length),
    reconciliation: !!detail.reconciliation,
    operational_growth: (detail.growth || []).some(x => x.current != null && x.pct_reported != null),
    guidance: !!(detail.guidance && (detail.guidance.tables.length || detail.guidance.row_changes.length || detail.guidance.statements.length)),
  };
  const n = Object.values(found).filter(Boolean).length;
  const status = n === 0 ? 'LAYOUT_NOT_RECOGNIZED' : found.headline_metrics && (found.reconciliation || found.operational_growth || found.guidance) ? 'RECOGNIZED' : 'PARTIAL';
  const missing = Object.keys(found).filter(k => !found[k]);
  return {
    status, found, missing, filed: lf.filed, accession: lf.accession, url: lf.url, index_url: ctx.indexLink(lf.accession),
    message: status === 'LAYOUT_NOT_RECOGNIZED' ? 'earnings release layout not recognized' : status === 'PARTIAL' ? 'earnings release partly recognized' : 'earnings release recognized',
  };
}

// -------------------------------------------------------------------------------------------------
// The newest earnings release (8-K Item 2.02), read and parsed. Shared by the filings stage and by the roll-forward; throws when there is no release.
async function loadQuarter(ctx) {
  const { ent, sub, rows } = ctx, gaps = [];
  const lf = await latestFiling(sub, ent.cik, '8-K');
  const html = await secFetch(lf.url, { text: true, ttlMs: 3600e3 });
  const release = Q.parseRelease(html);
  // all exhibits of the release (EX-99.1 results, EX-99.2 schedules / presentation): GAAP vs adjusted, reconciliation, growth tables, guidance
  const docs = [{ html, name: lf.url.split('/').pop() }];
  for (const x of (lf.extra || []).slice(0, 2)) { try { docs.push({ html: await secFetch(x.url, { text: true, ttlMs: 3600e3 }), name: x.url.split('/').pop() }); } catch (e) { gaps.push(`Latest quarter: exhibit ${x.type} not read - ${e.message}`); } }
  const detail = RD.parseReleaseDetail(docs);
  const hl = RD.headlineFromDetail(detail);
  for (const k of ['sales', 'net_income', 'eps']) if (hl[k]) release.metrics[k] = hl[k]; // header-aware figures win over the generic first-two-numbers read
  if (hl.sales || hl.net_income) release.units = release.units || 'USD millions';
  const facts = await ctx.prov.getFacts(ent);
  const fin = await ctx.finRaw(); // the 10-Q-dated snapshot: the panel says what is newer than it
  const dataEnd = fin && fin.ltm && (fin.ltm.revenue || fin.ltm.netIncome) ? (fin.ltm.revenue || fin.ltm.netIncome).periodEnd : null;
  const panel = Q.buildPanel({ release, filing: { form: '8-K', filed: lf.filed, accession: lf.accession, url: lf.url }, filings: rows, dataEnd, lastQuarter: Q.lastQuarterFromFacts(facts), facts, exhibitUrl: lf.url });
  Object.assign(panel, RD.summarizeDetail(release.metrics, detail));
  panel.detail = { adjusted: detail.adjusted, growth: detail.growth, reconciliation: detail.reconciliation, guidance: detail.guidance, sources: detail.sources.map((n, i) => ({ name: n, url: i === 0 ? lf.url : (lf.extra || [])[i - 1] && lf.extra[i - 1].url })) };
  if (!detail.guidance.tables.length && !detail.guidance.row_changes.length && !detail.guidance.statements.length) gaps.push('Latest quarter: no guidance language or guidance table found in the release exhibits (NOT_DISCLOSED in the release).');
  // a revenue line that cannot be cross-checked against the 10-Q and leaves net income above 60% of it is not the company's revenue (a bank release's
  // "net interest income" or a segment line): the release figures are not shown rather than shown under the wrong label
  if (!panel.suppressed) {
    const vs = panel.vs_prior_year || [], sr = vs.find(r => r.key === 'sales'), nr = vs.find(r => r.key === 'net_income');
    if (sr && nr && sr.current > 0 && nr.current != null && !(sr.xbrl_check && sr.xbrl_check.status === 'MATCH') && Math.abs(nr.current) > 0.6 * sr.current)
      panel.suppressed = { reason: `the release's revenue line (${(sr.current / 1e9).toFixed(1)}B) could not be checked against the 10-Q and net income would be ${Math.round(nr.current / sr.current * 100)}% of it, so it is probably not total revenue` }, panel.vs_prior_year = [], panel.vs_last_quarter = [];
  }
  if (panel.suppressed) { panel.reported_vs_adjusted = []; panel.release_metrics = {}; }
  try {
    const PL = require('./pipeline'), src8k = { url: lf.url, form: '8-K', accn: lf.accession, filed: lf.filed };
    panel.pipeline = { sentences: PL.release(docs.map(d => d.html)), source: src8k, phases: PL.phases(docs.map((d, i) => ({ text: Q.strip(d.html).slice(0, 300000), src: { ...src8k, url: i === 0 ? lf.url : ((lf.extra || [])[i - 1] || {}).url || lf.url, doc: d.name } }))) };
  } catch (e) { panel.pipeline = { sentences: [], error: e.message }; }
  panel.release_parse = releaseParseStatus(panel, detail, lf, ctx);
  if (panel.suppressed) { panel.release_parse.status = 'LAYOUT_NOT_RECOGNIZED'; panel.release_parse.message = 'earnings release layout not recognized'; panel.release_parse.suppressed_reason = panel.suppressed.reason; gaps.push('Latest quarter: release figures suppressed - ' + panel.suppressed.reason + '.'); }
  const labels = docs.flatMap(d => Q.tableRows(d.html).map(r => r[0]).filter(Boolean));
  const text = docs.map(d => Q.strip(d.html).slice(0, 300000)).join(' ');
  return { lf, release, detail, panel, gaps, labels, text };
}

// Guidance versus actual: the guidance the company gave for the fiscal year just reported (its last earnings release filed before the year closed),
// quoted, beside the 10-K's figure where the guided measure is plain GAAP revenue or diluted EPS (lib/memo/guidance.js). Never blocks the module.
async function guidanceVsActual(ctx) {
  const G = require('./guidance');
  const fin = await ctx.finRaw(), y = fin && fin.years && fin.years[0];
  if (!y || y.fy == null || !y.end) return { available: false, reason: 'no fiscal year with tagged statements, so there is no completed year to compare with' };
  let lf;
  try { lf = await latestFiling(ctx.sub, ctx.ent.cik, '8-K', { before: y.end }); } catch (e) { return { available: false, reason: `no earnings release (8-K Item 2.02) filed before FY${y.fy} closed (${y.end}) was found in the recent filings list` }; }
  const texts = [];
  for (const u of [lf.url, ...(lf.extra || []).slice(0, 2).map(x => x.url)]) { try { texts.push(Q.strip(await secFetch(u, { text: true, ttlMs: 3600e3 })).slice(0, 300000)); } catch (e) { /* an exhibit that cannot be read is skipped */ } }
  if (!texts.length) return { available: false, reason: `the release filed ${lf.filed} (8-K ${lf.accession}) could not be read` };
  const items = G.compare(G.extractGuidance(texts.join(' '), y.fy), { revenue: y.revenue || null, eps: y.eps || null });
  const after = ctx.rows.filter(r => r.form === '8-K' && /(^|,)2\.02(,|$)/.test(r.items || '') && r.filed > y.end).pop() || null;
  return {
    available: true, fy: y.fy, fy_end: y.end,
    guidance_release: { form: '8-K', filed: lf.filed, accn: lf.accession, url: lf.url },
    results_release: after ? { form: '8-K', filed: after.filed, accn: after.accession, url: ctx.indexLink(after.accession) } : null,
    actual_source: y.revenue && y.revenue.accn ? { form: y.revenue.form, filed: y.revenue.filed, accn: y.revenue.accn } : null,
    items,
    reason: items.length ? null : `the release filed ${lf.filed} has no sentence giving numeric guidance for FY${y.fy}`,
  };
}

async function stageFilings(ctx) {
  const { ent, sub, rows } = ctx;
  const out = { entity: { name: sub.name || ent.name, ticker: ent.ticker, cik: ent.cik, sic: sub.sic || null, industry: sub.sicDescription || null, exchanges: sub.exchanges || [], fiscal_year_end: sub.fiscalYearEnd || null, state: sub.stateOfIncorporation || null } };
  const k = rows.find(r => r.form === '10-K'), q = rows.find(r => r.form === '10-Q');
  const mk = r => r && { form: r.form, filed: r.filed, period: r.reportDate || null, accession: r.accession, url: ctx.link(r.accession), index_url: ctx.indexLink(r.accession) };
  out.latest_10k = mk(k); out.latest_10q = mk(q);
  const keep = new Set(['10-K', '10-Q', '8-K', 'DEF 14A', '10-K/A', '10-Q/A']);
  out.recent = rows.filter(r => keep.has(r.form)).slice(0, 12).map(r => ({ form: r.form, filed: r.filed, period: r.reportDate || null, items: r.items || '', accession: r.accession, url: ctx.link(r.accession) }));
  const proxy = rows.find(r => r.form === 'DEF 14A');
  out.latest_proxy = mk(proxy);
  const gaps = [], nums = [], checks = [];
  if (!k) gaps.push('Filings: no 10-K found in the recent filings list (foreign private issuer, new registrant, or older than the index window).');
  if (!q) gaps.push('Filings: no 10-Q found in the recent filings list.');
  if (!proxy) gaps.push('Filings: no DEF 14A (proxy statement) found in the recent filings list - compensation/board data not available.');
  // staleness per the investment-memo skill (latest quarter period end age)
  const latest = [q, k].filter(Boolean).sort((a, b) => (a.reportDate < b.reportDate ? 1 : -1))[0];
  if (latest && latest.reportDate) {
    const age = daysBetween(latest.reportDate, ctx.today);
    out.staleness = { latest_period_end: latest.reportDate, age_days: age, label: age <= 100 ? 'FRESH' : age <= 135 ? 'AGING' : 'STALE', rule: 'Skill thresholds: <=100 days fresh, 101-135 aging, >135 stale (a newer 10-Q/10-K should exist).' };
    if (age > 135) gaps.push(`Filings: latest periodic report period end ${latest.reportDate} is ${age} days old [STALE] per the memo skill thresholds.`);
    nums.push(mkNum('Filings', 'filings.latest_period', 'Latest periodic report period end', null, 'date', latest.reportDate, { kind: 'sec', accn: latest.accession, form: latest.form, filed: latest.filed, asOf: latest.reportDate, url: ctx.link(latest.accession) }, 'VERIFIED', 'EDGAR submissions index lists this filing; accession and dates read directly from the index', null));
  }
  // latest-quarter panel from the newest earnings release (8-K Item 2.02); never blocks the module
  try {
    const qd = await ctx.quarterData();
    if (qd.error) throw qd.error;
    const { lf, release, panel } = qd;
    gaps.push(...qd.gaps);
    const finRolled = await ctx.fin(), rf = finRolled.rollforward || null;
    out.rollforward = rf;
    if (rf && rf.status === 'ROLLED') {
      const keptNames = rf.kept.map(x => x.metric).join(', ');
      panel.rolled_forward = true;
      panel.banner = `The ${panel.quarter_label || 'latest quarter'} earnings release (8-K ${lf.accession}, filed ${lf.filed}) is newer than the latest 10-Q (period ended ${rf.from}; no 10-Q for the new quarter is on file yet). LTM ${rf.rolled.map(x => x.metric).join(', ')} are rolled forward to ${rf.to} from that release; ${keptNames} stay at ${rf.from} because the release does not carry the statements they need.`;
    }
    out.latest_quarter = panel;
    const psrc = { kind: 'sec', accn: lf.accession, form: '8-K', filed: lf.filed, asOf: lf.filed, url: lf.url };
    const scale = release.units === 'USD millions' ? 1 : release.units === 'USD thousands' ? 1e-3 : release.units === 'USD billions' ? 1e3 : null;
    for (const [k, lab] of [['sales', 'Sales / revenue'], ['net_income', 'Net income']]) {
      const r = (panel.vs_prior_year || []).find(x => x.key === k); // unit-guarded value (dollars), see quarter.buildPanel
      if (r && r.current != null) nums.push(mkNum('Latest quarter', `lq.${k}`, `${lab}, ${release.quarter_label || 'latest quarter'} (earnings release)`, r.current / 1e6, 'USD m', F.usdm(r.current / 1e6), psrc, 'SOURCED', 'Read from the earnings-release table in 8-K Exhibit 99.1 (company-reported, unaudited; superseded by the 10-Q)', null));
    }
    if (!panel.suppressed && release.metrics.eps) nums.push(mkNum('Latest quarter', 'lq.eps', `Diluted EPS, ${release.quarter_label || 'latest quarter'} (earnings release)`, release.metrics.eps.current, 'USD/share', F.px(release.metrics.eps.current), psrc, 'SOURCED', 'Read from the earnings-release table in 8-K Exhibit 99.1 (unaudited)', null));
    if (!panel.suppressed && !release.metrics.sales && !release.metrics.net_income) gaps.push('Latest quarter: the earnings release was found but its results table could not be parsed; no figures are shown.');
    if (panel.banner) gaps.push('Latest quarter: ' + panel.banner);
  } catch (e) {
    gaps.push('Latest quarter: not available - ' + e.message);
    out.latest_quarter_error = { code: e && e.code === 'no_filing' ? 'NO_RELEASE' : 'FETCH_FAILED', reason: e.message };
  }
  try { out.guidance_vs_actual = await guidanceVsActual(ctx); } catch (e) { out.guidance_vs_actual = { available: false, reason: 'could not be read: ' + e.message }; }
  checks.push({ key: 'filings.ticker_cik', label: 'Ticker resolves to CIK in SEC company_tickers.json', status: 'PASS', detail: `${ent.ticker} -> CIK ${ent.cik}, name on EDGAR "${sub.name || ent.name}"` });
  out.provider = ctx.prov.id;
  return { out, nums, checks, gaps, sources: [out.latest_10k && { kind: 'sec', accn: out.latest_10k.accession, form: '10-K', filed: k.filed, asOf: k.reportDate, url: out.latest_10k.url }, out.latest_10q && { kind: 'sec', accn: out.latest_10q.accession, form: '10-Q', filed: q.filed, asOf: q.reportDate, url: out.latest_10q.url }].filter(Boolean), summary: k ? `10-K filed ${k.filed}` + (q ? `; 10-Q filed ${q.filed}` : '') : 'no 10-K found' };
}

// -------------------------------------------------------------------------------------------------
const LABELS = {
  revenue: /(net sales|revenues?|sales)/i, operatingIncome: /(operating income|income from operations|operating profit|profit from operations)/i, netIncome: /(net income|net earnings|profit)/i,
  ocf: /operating activities/i, capex: /(property|equipment|capital expenditure|purchases? of|additions to)/i, da: /(depreciation|amortization)/i, assets: /total assets/i, cash: /cash/i, equity: /(shareholders|stockholders)['\u2019]?\s*equity|total equity/i,
  grossProfit: /gross (margin|profit)/i,
};

async function stageFinancials(ctx) {
  const fin = await ctx.fin();
  const doc = await ctx.tenK();
  let text = doc.ok ? D.textOf(doc) : null;
  const k10 = doc.ok ? doc.row.accession : null;
  const nums = [], checks = [], gaps = [];
  let noStatements = false;
  if (text && !(/total assets/i.test(text) && /operating activities/i.test(text))) { noStatements = true; text = null; gaps.push('Financials: the 10-K main document does not contain the financial statements (incorporated by reference, e.g. an annual-report exhibit), so XBRL figures could not be text-checked and are marked SOURCED only.'); }
  const years = fin.years;
  const val = (c, usd = true) => (c ? (usd ? c.v / 1e6 : c.v) : null);
  const add = (section, key, label, c, opts = {}) => {
    const usd = opts.usd !== false;
    // a figure derived from the 10-K balance-sheet face has no accession of its own: it comes from the 10-K of that fiscal year-end
    if (c && !c.accn && c.end) { const r = ctx.rows.find(x => x.form === '10-K' && x.reportDate === c.end); if (r) c = { ...c, accn: r.accession, form: c.form || '10-K', filed: c.filed || r.filed }; }
    const fl = opts.flag;
    if (fl && fl.severity === 'suppress') { const o = fl.original; nums.push(mkNum(section, key, label, null, usd ? 'USD m' : opts.unit || '', 'flagged - not shown', o ? ctx.src(o, { asOf: o.end }) : null, 'FLAGGED', `Withheld by plausibility check (${fl.rule})`, fl.reason + (o ? ` Raw XBRL value ${usd ? F.usdm(o.v / 1e6) : o.v} (${o.tag}).` : ''))); return; }
    if (!c) { nums.push(mkNum(section, key, label, null, usd ? 'USD m' : opts.unit || '', 'not found', null, 'NOT_FOUND', null, opts.why || null)); return; }
    let status = 'SOURCED', method = 'XBRL company facts (' + c.tag + '), as reported in ' + (c.form || ctx.formOf(c.accn) || 'filing'), detail = null;
    if (c.derived) {
      status = 'DERIVED';
      method = `DERIVED (not presented by the issuer as a line item): ${c.formula}` + (c.crossCheck ? `. Cross-check ${c.crossCheck.ok ? 'agrees' : 'DISAGREES'} with bottom-up ${c.crossCheck.formula} (diff ${(c.crossCheck.diffPct * 100).toFixed(2)}%)` : '. No independent bottom-up cross-check possible') + (c.caveat ? '. ' + c.caveat : '');
      detail = c.components ? c.components.map(x => `${x.sign}${x.label} ${F.usdm(x.v / 1e6)} [${x.tag}, ${x.accn}]`).join('; ') : null;
    } else if (text && c.accn === k10 && opts.check !== false && !String(c.tag).includes('+') && !String(c.tag).includes('-')) {
      const hit = opts.eps ? D.epsInText(text, c.v) : D.inText(text, Math.abs(c.v), { label: LABELS[opts.label || ''] || null });
      if (hit) { status = 'VERIFIED'; method = `Cross-check: "${hit}" found in the 10-K document text (${doc.form} ${doc.filed}) near a matching row label; XBRL tag ${c.tag}`; }
      else { status = 'UNVERIFIED'; method = 'Cross-check FAILED: XBRL value not located in the 10-K text near a matching label (may be presented net/with different rounding)'; detail = 'XBRL tag ' + c.tag; }
    } else if (text && c.accn !== k10) method += '; older filing, not text-checked in this run';
    const v = val(c, usd);
    const nm = mkNum(section, key, label, v, usd ? 'USD m' : opts.unit || '', opts.display || (usd ? F.usdm(v) : String(v)), ctx.src(c, { asOf: c.end }), status, method, detail);
    if (fl) nm.flag = { severity: fl.severity, rule: fl.rule, reason: fl.reason };
    nums.push(nm);
  };
  const rows = [['revenue', 'Revenue'], ['grossProfit', 'Gross profit'], ['operatingIncome', 'Operating income'], ['rd', 'R&D expense'], ['dividends', 'Dividends paid'], ['buybacks', 'Share repurchases'], ['netIncome', 'Net income'], ['ocf', 'Operating cash flow'], ['capex', 'Capital expenditure'], ['da', 'D&A']];
  for (const y of years.slice(0, ctx.cfg.years)) {
    const P = `fy${y.fy}`;
    if (!fin.financial || true) for (const [k, lab] of rows) {
      if (fin.financial && ['revenue', 'grossProfit', 'ocf', 'capex', 'da', 'operatingIncome'].includes(k)) continue;
      if (!y[k] && !(y.flagged && y.flagged[k] && y.flagged[k].severity === 'suppress') && ['grossProfit', 'rd', 'dividends', 'buybacks'].includes(k)) continue; // many companies do not report gross profit; not a gap
      add('Financials', `${P}.${k}`, `${lab} FY${y.fy}`, y[k], { label: k, flag: y.flagged && y.flagged[k] });
    }
    add('Financials', `${P}.eps`, `Diluted EPS FY${y.fy}`, y.eps, { usd: false, unit: 'USD/share', eps: true, display: y.eps ? F.px(y.eps.v) : 'n/a' });
    // derived
    for (const [k, lab, comp] of [['ebitda', 'EBITDA', ['operatingIncome', 'da']], ['fcf', 'Free cash flow', ['ocf', 'capex']]]) {
      if (fin.financial) continue;
      const c = y[k];
      if (!c) { nums.push(mkNum('Financials', `${P}.${k}`, `${lab} FY${y.fy}`, null, 'USD m', 'not found', null, 'NOT_FOUND', null, `${comp.join(' or ')} not found in XBRL`)); continue; }
      const a = y[comp[0]], b = y[comp[1]];
      const rec = k === 'ebitda' ? a.v + b.v : a.v - b.v;
      const okc = Math.abs(rec - c.v) < 1;
      const compStatus = [`${P}.${comp[0]}`, `${P}.${comp[1]}`].map(kk => (nums.find(n => n.key === kk) || {}).status);
      const allVer = compStatus.every(s => s === 'VERIFIED');
      nums.push(mkNum('Financials', `${P}.${k}`, `${lab} FY${y.fy}`, c.v / 1e6, 'USD m', F.usdm(c.v / 1e6), ctx.src(c, { asOf: c.end }), okc && allVer ? 'VERIFIED' : okc && !compStatus.includes('UNVERIFIED') ? 'SOURCED' : 'UNVERIFIED', `Recomputed ${k === 'ebitda' ? 'operating income + D&A' : 'operating cash flow - capex'} from the displayed components = ${F.usdm(rec / 1e6)} (${okc ? 'matches' : 'MISMATCH'}); components ${allVer ? 'were text-verified' : 'are XBRL-sourced'}`, null));
    }
    if (y.bal.assets) add('Financials', `${P}.assets`, `Total assets FY${y.fy}`, y.bal.assets, { label: 'assets' });
    if (y.bal.cash) add('Financials', `${P}.cash`, `Cash & short-term investments FY${y.fy}`, y.bal.cash, { label: 'cash' });
    if (y.bal.equity) add('Financials', `${P}.equity`, `Shareholders' equity FY${y.fy}`, y.bal.equity, { label: 'equity' });
    if (y.bal.debt && !fin.financial) add('Financials', `${P}.debt`, `Total debt FY${y.fy}`, y.bal.debt, { check: false });
  }
  // balance-sheet identity
  const y0 = years[0];
  if (y0 && y0.bal.assets && y0.bal.liabAndEquity) {
    const d = y0.bal.assets.v - y0.bal.liabAndEquity.v;
    checks.push({ key: 'fin.identity', label: `Balance-sheet identity FY${y0.fy}: total assets = liabilities + equity`, status: Math.abs(d) < 1 ? 'PASS' : 'FAIL', detail: `Assets ${F.usdm(y0.bal.assets.v / 1e6)} vs liabilities + equity ${F.usdm(y0.bal.liabAndEquity.v / 1e6)}` });
  } else checks.push({ key: 'fin.identity', label: 'Balance-sheet identity', status: 'NOT_FOUND', detail: 'Assets or LiabilitiesAndStockholdersEquity not found for latest FY' });

  // LTM block
  const L = fin.ltm;
  const nf = v => (usd0 => v)(1) && (Math.abs(v) < 1000 ? F.n2(v) : F.n0(v / 1e6));
  const addL = (key, label, c, usd = true, eps = false) => {
    if (fin.financial && ['revenue', 'operatingIncome', 'ebitda', 'fcf'].includes(key)) return;
    if (!c) { nums.push(mkNum('LTM', `ltm.${key}`, label, null, usd ? 'USD m' : 'USD/share', 'not found', null, 'NOT_FOUND', null, fin.why[key] || null)); return; }
    let status = 'SOURCED', method = c.basis;
    if (c.derived) { status = 'DERIVED'; method = `DERIVED (not tagged by the issuer): ${c.formula}. ${c.basis}` + (c.caveat ? '. ' + c.caveat : ''); }
    else if (c.ltm && c.parts && c.parts.length === 3) {
      const rec = c.parts[0].value + c.parts[1].value - c.parts[2].value;
      const ok = Math.abs(rec - c.v) < 1e-6 * Math.max(1, Math.abs(c.v));
      status = ok ? 'VERIFIED' : 'UNVERIFIED';
      method = `Recomputed LTM = FY (${nf(c.parts[0].value)}) + YTD (${nf(c.parts[1].value)}) - prior YTD (${nf(c.parts[2].value)}) ${ok ? 'matches' : 'MISMATCH'}; components themselves are XBRL-sourced (10-K / 10-Q), not text-checked`;
    } else if (c.tag === 'OperatingIncomeLoss + D&A' || c.tag === 'OCF - capex') {
      const [a, b] = c.parts; const rec = c.tag.startsWith('Op') ? (c.ltm ? a.v : a.annual) + (c.ltm ? b.v : b.annual) : (c.ltm ? a.v : a.annual) - (c.ltm ? b.v : b.annual);
      status = Math.abs(rec - c.v) < 1 ? 'VERIFIED' : 'UNVERIFIED'; method = `Recomputed from displayed components (${c.basis})`;
      if (a && a.derived && status === 'VERIFIED') { status = 'DERIVED'; method = `DERIVED: operating income (itself derived: ${a.formula || 'pretax + interest expense - interest income - other'}) + D&A; ${method}`; }
    } else method = (c.basis || '') + ' (single XBRL value)';
    const v = usd ? c.v / 1e6 : c.v;
    nums.push(mkNum('LTM', `ltm.${key}`, label, v, usd ? 'USD m' : 'USD/share', usd ? F.usdm(v) : F.px(v), { kind: 'sec', accn: c.accn, form: c.form, filed: c.filed, asOf: c.periodEnd, url: c.accn ? ctx.link(c.accn) : null }, status, method, null));
  };
  addL('revenue', 'Revenue LTM', L.revenue); addL('operatingIncome', 'Operating income LTM', L.operatingIncome); addL('ebitda', 'EBITDA LTM', L.ebitda);
  addL('netIncome', 'Net income LTM', L.netIncome); addL('fcf', 'Free cash flow LTM', L.fcf); addL('eps', 'Diluted EPS LTM', L.eps, false);
  if (L.sbc) addL('sbc', 'Share-based compensation LTM', L.sbc);

  // Earnings quality flags
  const eqFlags = computeEarningsQuality(fin, ctx);
  nums.push(...eqFlags.nums);

  // share count cross-check: cover page vs balance sheet
  const sh = fin.shares;
  const bsSh = y0 && y0.bal.sharesBS;
  let shareStatus = 'SOURCED', shareMethod = sh && sh.basis ? sh.basis : 'dei:EntityCommonStockSharesOutstanding from the cover page XBRL';
  if (sh && sh.assumption) {
    // class-equivalent count built with a conversion ratio: not comparable with the balance-sheet share count, labelled as an assumption
    shareStatus = 'UNVERIFIED';
    checks.push({ key: 'fin.shares', label: 'Share count: cover-page classes reconciled with weighted-average diluted shares', status: sh.check && Math.abs(sh.check.diff_pct) <= 10 ? 'PASS' : 'FAIL', detail: sh.check ? `class-equivalent count vs weighted-average diluted shares (${sh.check.weighted_end}): ${F.pctS(sh.check.diff_pct / 100)}` : 'no weighted-average count' });
  } else if (sh && sh.fromFiling && sh.check) {
    shareStatus = 'VERIFIED';
    checks.push({ key: 'fin.shares', label: `Share count: cover-page classes (${sh.asOf}) vs weighted-average diluted shares`, status: 'PASS', detail: `sum of ${sh.classes} classes vs weighted-average diluted shares (${sh.check.weighted_end}): ${F.pctS(sh.check.diff_pct / 100)} (tolerance +/-10%)` });
  } else if (sh && bsSh) {
    const diff = sh.v / bsSh.v - 1;
    const ok = Math.abs(diff) <= 0.05;
    checks.push({ key: 'fin.shares', label: `Share count: cover page (${sh.asOf}) vs balance sheet (${bsSh.end})`, status: ok ? 'PASS' : 'FAIL', detail: `Cover ${F.n0(sh.v / 1e6)}M vs balance sheet ${F.n0(bsSh.v / 1e6)}M (${F.pctS(diff)}; tolerance +/-5% because the dates differ)` });
    if (ok) { shareStatus = 'VERIFIED'; shareMethod = `Cover-page count ${F.n0(sh.v / 1e6)}M is within ${F.pct(Math.abs(diff))} of the FY balance-sheet count ${F.n0(bsSh.v / 1e6)}M (tolerance 5%)`; } else { shareStatus = 'UNVERIFIED'; shareMethod = `Cover-page count differs from the balance-sheet count by ${F.pctS(diff)}`; }
  } else if (sh) checks.push({ key: 'fin.shares', label: 'Share count cover vs balance sheet', status: 'NOT_FOUND', detail: 'Balance-sheet CommonStockSharesOutstanding not found; cover-page count is a single source' });
  if (sh) nums.push(mkNum('Financials', 'shares.cover', 'Shares outstanding (cover page)', sh.v / 1e6, 'millions', F.n1(sh.v / 1e6) + 'M', { kind: 'sec', accn: sh.accn, form: sh.form, filed: sh.filed, asOf: sh.asOf, url: sh.url || ctx.link(sh.accn) }, shareStatus, shareMethod, sh.classes > 1 ? `sum of ${sh.classes} share classes` : null));
  else { nums.push(mkNum('Financials', 'shares.cover', 'Shares outstanding (cover page)', null, 'millions', 'not found', null, 'NOT_FOUND', null, fin.why.shares)); gaps.push('Financials: shares outstanding not found in XBRL.'); }

  // growth / margins (computed from displayed numbers)
  // gaps
  for (const [k, v] of Object.entries(fin.why)) gaps.push(`Financials: ${v}`);
  for (const f of fin.flags || []) gaps.push(`Financials (${f.severity === 'suppress' ? 'withheld' : 'review'}): ${f.key} - ${f.reason}`);
  if (!doc.ok) gaps.push(`Financials: 10-K text cross-checks skipped - ${doc.reason}`);
  checks.push({ key: 'fin.text', label: '10-K document text cross-check', status: doc.ok && !noStatements ? 'PASS' : 'NOT_FOUND', detail: noStatements ? 'Statements not in the main 10-K document; not checked' : doc.ok ? `Fetched ${doc.form} filed ${doc.filed}; ${nums.filter(n => n.status === 'VERIFIED' && /10-K document text/.test(n.method || '')).length} figures located in text, ${nums.filter(n => n.status === 'UNVERIFIED' && /text near/.test(n.method || '')).length} not located` : doc.reason });
  const unv = nums.filter(n => n.status === 'UNVERIFIED' && /Cross-check FAILED/.test(n.method || ''));
  if (unv.length) gaps.push(`Financials: ${unv.length} XBRL figure(s) could not be located in the 10-K text (${unv.slice(0, 4).map(n => n.label).join('; ')}${unv.length > 4 ? '; ...' : ''}) - marked UNVERIFIED.`);

  // missing-EBITDA note
  if (!fin.financial && !L.ebitda) gaps.push('Financials: EV/EBITDA is not computed because EBITDA is unavailable.');

  const slim = c => (c ? { v: c.v, tag: c.tag, accn: c.accn, form: c.form, filed: c.filed, end: c.end || c.periodEnd, basis: c.basis, ...(c.derived ? { derived: true, formula: c.formula, components: c.components, crossCheck: c.crossCheck || null, caveat: c.caveat || null } : {}) } : null);
  const out = {
    financial: fin.financial, sic: fin.sic, years: years.map(y => ({ fy: y.fy, end: y.end, revenue: slim(y.revenue), grossProfit: slim(y.grossProfit), operatingIncome: slim(y.operatingIncome), da: slim(y.da), ebitda: slim(y.ebitda), netIncome: slim(y.netIncome), eps: slim(y.eps), ocf: slim(y.ocf), capex: slim(y.capex), fcf: slim(y.fcf), sbc: slim(y.sbc), rd: slim(y.rd), iprd: slim(y.iprd), dilShares: slim(y.dilShares), stockIssued: slim(y.stockIssued), dps: slim(y.dps), dividends: slim(y.dividends), buybacks: slim(y.buybacks), tax: slim(y.tax), pretax: slim(y.pretax), nii: slim(y.nii), provision: slim(y.provision), cogs: slim(y.cogs),
      bal: { cash: slim(y.bal.cash), debt: slim(y.bal.debt), assets: slim(y.bal.assets), equity: slim(y.bal.equity), liabilities: slim(y.bal.liabilities), deposits: slim(y.bal.deposits), loans: slim(y.bal.loans), sharesBS: slim(y.bal.sharesBS), receivables: slim(y.bal.receivables), inventory: slim(y.bal.inventory), payables: slim(y.bal.payables) } })),
    ltm: Object.fromEntries(Object.entries(fin.ltm).map(([k, c]) => [k, c && { v: c.v, tag: c.tag, ltm: c.ltm, basis: c.basis, periodEnd: c.periodEnd, accn: c.accn, form: c.form, filed: c.filed, growth: c.growth, growthBasis: c.growthBasis, ...(c.rolled ? { rolled: true, formula: c.formula, base: c.base, parts: c.parts, growthAsOf: c.growthAsOf } : {}), ...(c.derived ? { derived: true, formula: c.formula } : {}) }])),
    rollforward: fin.rollforward || null,
    balance: fin.balance && { end: fin.balance.end, cash: slim(fin.balance.cash), debt: fin.balance.debt && { ...slim(fin.balance.debt), components: fin.balance.debt.components }, preferred: slim(fin.balance.preferred), minority: slim(fin.balance.minority), assets: slim(fin.balance.assets), equity: slim(fin.balance.equity) },
    shares: sh, growth: fin.growth, why: fin.why, supplement: fin.supplement || null, ltm_date: fin.ltm_date || null, ltm_excluded: fin.ltm_excluded || {}, basis: fin.basis || null, debt_note: fin.debt_note || null,
    plausibility: fin.flags || [],
    earnings_quality: eqFlags.out,
    doc_checked: doc.ok ? { form: doc.form, filed: doc.filed, accession: k10 } : null,
  };
  // fiscal years for the company's own history (3- and 5-year growth need six years of revenue): the years above, plus older ones only where the
  // shorter snapshot stops. Overlapping years are the very same cells as in the tables.
  try {
    const long = fin.financial ? null : await ctx.prov.getFinancialSnapshot(ctx.ent, ctx.sub, 6);
    const have = new Set(fin.years.map(y => y.fy));
    const older = long ? long.years.filter(y => !have.has(y.fy)) : [];
    out.basis = (long && long.basis) || fin.basis || null; // restated years and basis breaks over the longest history read
    out.hist_years = [...fin.years, ...older].map(y => ({ fy: y.fy, end: y.end, revenue: slim(y.revenue), operatingIncome: slim(y.operatingIncome), netIncome: slim(y.netIncome), ocf: slim(y.ocf), capex: slim(y.capex), fcf: slim(y.fcf), dividends: slim(y.dividends), buybacks: slim(y.buybacks), stockIssued: slim(y.stockIssued), bal: { debt: y.bal && slim(y.bal.debt), cash: y.bal && slim(y.bal.cash) }, dps: slim(y.dps), dilShares: slim(y.dilShares) }));
  } catch (e) { out.hist_years = fin.years.map(y => ({ fy: y.fy, end: y.end, revenue: slim(y.revenue), operatingIncome: slim(y.operatingIncome), netIncome: slim(y.netIncome), ocf: slim(y.ocf), capex: slim(y.capex), fcf: slim(y.fcf), dividends: slim(y.dividends), buybacks: slim(y.buybacks), stockIssued: slim(y.stockIssued), bal: { debt: y.bal && slim(y.bal.debt), cash: y.bal && slim(y.bal.cash) }, dps: slim(y.dps), dilShares: slim(y.dilShares) })); gaps.push('History: older fiscal years could not be read (' + e.message + '); 5-year growth may be unavailable.'); }
  const srcs = sourcesOf(nums);
  // coverage: every metric is FOUND, DERIVED or NOT_AVAILABLE with a reason code (same logic as scripts/coverage.js)
  try {
    const { buildCoverage } = require('../audit/coverage');
    out.coverage = buildCoverage({ facts: await ctx.prov.getFacts(ctx.ent), sub: ctx.sub, ticker: ctx.ent.ticker, html: doc.ok ? doc.html : null });
  } catch (e) { out.coverage = { error: e.message }; }
  return { out, nums, checks, gaps, sources: srcs, summary: `${years.length} fiscal years` + (L.revenue ? `, LTM to ${L.revenue.periodEnd}` : '') };
}

// -------------------------------------------------------------------------------------------------
// FRED is optional input (a CAPM reference), so it must never hold the stage up. startFred() begins the request at once, in parallel with everything else; settle(ms)
// takes the result if it is ready within ms of the other work finishing (the stage uses 0), otherwise the last good copy (labelled with its saved date, never used
// after 14 days) or nothing, with the reason. A fresh copy (under 12 hours) is used without any request. The CSV is validated (FRED once answered with a
// "Site Maintenance" page that was read as data); a late answer is still saved for the next request.
function startFred() {
  const P = require('../persist'), saved = P.get('fred', 'DGS10');
  const age = e => Date.now() - Date.parse(e.checked_at || e.saved_at || 0), SRC = 'FRED series DGS10 (10-year Treasury constant maturity), public CSV';
  if (saved && age(saved) < 12 * 3600e3) return { settle: async () => ({ rate: saved.value.rate, date: saved.value.date, source: SRC + `; copy checked ${String(saved.checked_at || saved.saved_at).slice(0, 10)}` }) };
  const live = (async () => {
    const res = await fetch('https://fred.stlouisfed.org/graph/fredgraph.csv?id=DGS10', { headers: { 'User-Agent': 'AnalystTools/0.2 (educational)' }, signal: AbortSignal.timeout(Math.min(5000, require('../timeouts').T.fredMs())) });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const text = (await res.text()).trim();
    if (!/^(observation_)?date,\s*DGS10/i.test(text.split('\n')[0])) throw new Error('FRED did not return the DGS10 CSV (it returned another page)');
    const rows = text.split('\n').slice(1).map(l => l.split(',')).filter(a => a[1] && a[1] !== '.' && /^\d{4}-\d{2}-\d{2}$/.test(a[0]) && isFinite(Number(a[1])));
    const last = rows[rows.length - 1];
    if (!last || !(Number(last[1]) > 0 && Number(last[1]) < 25)) throw new Error('FRED returned no usable DGS10 value');
    const at = new Date().toISOString(); P.put('fred', 'DGS10', { value: { rate: Number(last[1]) / 100, date: last[0] }, saved_at: at, checked_at: at });
    return { rate: Number(last[1]) / 100, date: last[0], source: SRC };
  })();
  live.catch(() => {}); // settled below; a rejection must not escape if nobody is waiting any more
  return {
    async settle(ms) {
      let timer;
      try { return await Promise.race([live, new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(ms > 0 ? `FRED did not answer within ${ms} ms` : 'FRED had not answered when the other inputs were ready')), ms); })]); }
      catch (e) {
        P.logEvent(null, { evt: 'fetch_failed', label: 'FRED DGS10', message: String(e.message).slice(0, 160) });
        if (saved && age(saved) <= 14 * 86400e3) return { rate: saved.value.rate, date: saved.value.date, source: SRC + `; FRED did not answer, so the copy saved ${String(saved.saved_at).slice(0, 10)} is used (${e.message})` };
        return { rate: null, reason: 'FRED DGS10 unavailable: ' + e.message };
      } finally { clearTimeout(timer); }
    },
  };
}
const fredRate = () => startFred().settle(4000);
function betaVs(a, b) {
  const mb = new Map(b.map(x => [x.d, x.c]));
  const ra = [], rb = [];
  let pa = null, pb = null;
  for (const x of a) { const cb = mb.get(x.d); if (cb == null) continue; if (pa != null) { ra.push(x.c / pa - 1); rb.push(cb / pb - 1); } pa = x.c; pb = cb; }
  if (ra.length < 120) return null;
  const mean = v => v.reduce((s, z) => s + z, 0) / v.length;
  const ma = mean(ra), mb2 = mean(rb);
  let cov = 0, va = 0;
  for (let i = 0; i < ra.length; i++) { cov += (ra[i] - ma) * (rb[i] - mb2); va += (rb[i] - mb2) ** 2; }
  return { beta: cov / va, n: ra.length };
}

// The peer set and its statistics are the same at every depth: the same candidate pool, the same screens and the same limit, so a ticker never gets
// two different peer medians. Depth only changes how many rows the memo prints. Revenue-mix overlap needs each peer's 10-K inline XBRL (several MB
// each), so it is read at 'deep' only and is shown as information; it does not decide who is included.
const PEER_LIMIT = 8, PEER_EXTRA = 6;
const MEDTECH_SICS = ['3841', '3842', '3845'];
async function mixOptions(ctx) {
  try {
    const doc = await ctx.tenK();
    if (!doc.ok || !doc.html) return {};
    const bd = Seg.revenueBreakdown(doc.html, doc.period);
    const out = {};
    const segs = (bd && bd.groups && bd.groups.segment) || [];
    const med = segs.find(r => PS.MEDTECH_RE.test(r.label || '') && r.current > 0);
    if (med) out.extraSegments = [{ label: med.label, sics: MEDTECH_SICS, revenue: med.current, share: med.share, max: 3 }];
    if (ctx.depth !== 'deep') return out;
    const mixOf = (html, period) => { const b = Seg.revenueBreakdown(html, period); return Drv.revenueMix(b, Drv.memberLabels(html)); };
    const targetMix = Drv.revenueMix(bd, Drv.memberLabels(doc.html));
    if (!targetMix || !targetMix.length) return out;
    const { latest10K } = D;
    const { peerMix } = require('../mixcache');
    const mixProvider = row => peerMix({ getFilingIndex: e => ctx.prov.getFilingIndex(e), getDocumentHtml: u => ctx.prov.getDocumentHtml(u), latest10K, mixOf }, row);
    return { ...out, mixProvider, targetMix };
  } catch (e) { return {}; }
}

// Reference comps: a fixed list per target (lib/memo/reference-comps.json), shown in their own table and NEVER used in the peer median. Each row has its
// own multiples from the same row builder as the peers; a company with no US-GAAP XBRL (a 20-F filer) is shown with that reason, checked on its filing list.
const REF_COMPS = (() => { try { return require('./reference-comps.json'); } catch (e) { return {}; } })();
async function referenceComps(ticker) {
  const list = REF_COMPS[String(ticker).toUpperCase()];
  if (!Array.isArray(list) || !list.length) return null;
  const S = require('../sec');
  const rows = await Promise.all(list.map(async t => {
    try {
      const r = await buildRow(t, 'peer');
      const src = (r.sources || []).find(x => x.item === 'revenue') || (r.sources || []).find(x => x.item === 'net_income') || {};
      return { ticker: r.ticker, name: r.name, cik: r.cik, revenue_m: r.revenue_ltm_usd_m, op_margin: r.operating_margin_pct, ebitda_margin: r.ebitda_margin_pct, ev_ebitda: r.ev_to_ebitda, pe: r.pe_ratio, ev_rev: r.ev_to_revenue, nm: r._nm, ltm_period_end: src.period_end || null, accn: src.accession || null, form: src.form || null, url: src.accession ? filingUrl(r.cik, src.accession) + `${src.accession}-index.htm` : null, price_as_of: r.price_as_of, error: null };
    } catch (e) {
      let reason = e.message, form20f = null;
      try { const tm = await S.tickerMap(), row = tm.byTicker.get(String(t).toUpperCase()); if (row) { const sub = await S.getSubmissions(row.cik); const f = (sub.filings && sub.filings.recent && sub.filings.recent.form) || []; const i = f.findIndex(x => x === '20-F'); if (i >= 0) form20f = { filed: sub.filings.recent.filingDate[i], accn: sub.filings.recent.accessionNumber[i], url: filingUrl(row.cik, sub.filings.recent.accessionNumber[i]) + `${sub.filings.recent.accessionNumber[i]}-index.htm`, name: sub.name }; } } catch (e2) { /* the plain error stays the reason */ }
      if (form20f) reason = `Files a 20-F (foreign private issuer, latest 20-F filed ${form20f.filed}); its statements are under IFRS with no US-GAAP XBRL on EDGAR, so its multiples cannot be computed on the same basis here.`;
      return { ticker: String(t).toUpperCase(), name: form20f ? form20f.name : null, error: reason, filing: form20f };
    }
  }));
  return { tickers: list, rows, note: 'Reference comps are a fixed list for this company, shown for comparison. This table adds nobody to the peer median: the median uses only the peers chosen by the screen. A row marked "in the median (chosen by the screen)" is a company the screen also selected; the others are not included in the median.' };
}

async function stageValuation(ctx) {
  const stageDeadlineAt = Date.now() + require('../timeouts').T.stageDeadlineMs() - 5000; // peers and the revenue mix share what is left of the stage's 35 s
  const fin = await ctx.fin();
  const nums = [], checks = [], gaps = [];
  const L = fin.ltm, bal = fin.balance, sh = fin.shares;
  const ticker = ctx.ent.ticker;
  const pxP = ctx.prov.getPrice(ticker, '1y').catch(e => ({ error: e }));
  const spyP = ctx.prov.getPrice('SPY', '2y').catch(() => null);
  const tkr2P = ctx.prov.getPrice(ticker, '2y').catch(() => null);
  const fred = startFred(); // in parallel with the peer reads and the prices; it is collected after them and never adds to the wait
  const userPeers = String(ctx.peersParam || '').split(/[,\s]+/).filter(Boolean);
  const compsP = buildComps({ ticker, peers: userPeers.join(','), maxPeers: PEER_LIMIT, extra: PEER_EXTRA, widenSics: ctx.widenSics || null, exclude: ctx.excludeParam || [], include: ctx.includeParam || [], nm: ctx.nmParam, deadlineAt: stageDeadlineAt, ...(await mixOptions(ctx)) }).catch(e => ({ error: e }));
  const refP = referenceComps(ticker);
  const [px, comps, spy, tk2] = await Promise.all([pxP, compsP, spyP, tkr2P]);
  const rf = await fred.settle(0);
  const out = { price: null, peers: [], peer_stats: null };
  const secondary = { kind: 'secondary' };
  if (px.error) { gaps.push('Valuation: price unavailable - ' + px.error.message + ' (market cap, EV, multiples, DCF-vs-price comparisons not computed).'); nums.push(mkNum('Valuation', 'px.last', 'Share price', null, 'USD', 'not found', null, 'NOT_FOUND', null, px.error.message)); }
  const price = px.error ? null : px.price;
  let hi = null, lo = null;
  if (!px.error) {
    const h = px.history || [];
    for (const x of h) { if (!hi || x.c > hi.c) hi = x; if (!lo || x.c < lo.c) lo = x; }
    const asOf = px.asOf ? String(px.asOf).slice(0, 10) : (h.length ? h[h.length - 1].d : null);
    out.price = { value: price, as_of: asOf, as_of_ts: px.asOf, source: px.source, currency: px.currency, high52: hi && { v: hi.c, date: hi.d }, low52: lo && { v: lo.c, date: lo.d }, days: h.length };
    const psrc = { kind: 'secondary', url: 'https://finance.yahoo.com/quote/' + encodeURIComponent(ticker), label: px.source, asOf, form: 'PRICE FEED' };
    nums.push(mkNum('Valuation', 'px.last', 'Share price', price, 'USD', F.px(price), psrc, 'UNVERIFIED', 'Single secondary source (unofficial free feed, delayed, no independent second source available without a paid API). Not verified against an exchange feed.', null));
    if (hi) nums.push(mkNum('Valuation', 'px.hi', '52-week high (closing basis)', hi.c, 'USD', F.px(hi.c), { ...psrc, asOf: hi.d }, 'UNVERIFIED', 'Max close in the 1y daily history of the same feed', null));
    if (lo) nums.push(mkNum('Valuation', 'px.lo', '52-week low (closing basis)', lo.c, 'USD', F.px(lo.c), { ...psrc, asOf: lo.d }, 'UNVERIFIED', 'Min close in the 1y daily history of the same feed', null));
    const age = asOf ? daysBetween(asOf, ctx.today) : null;
    out.price.age_days = age;
    if (age != null && age > 4) gaps.push(`Valuation: price as-of ${asOf} is ${age} days old [STALE] per skill thresholds.`);
  }
  const shares = sh ? sh.v : null;
  const mcap = price != null && shares != null ? price * shares / 1e6 : null;
  const cash = bal && bal.cash ? bal.cash.v / 1e6 : null, debt = bal && bal.debt ? bal.debt.v / 1e6 : (bal ? 0 : null), pref = bal && bal.preferred ? bal.preferred.v / 1e6 : 0, mi = bal && bal.minority ? bal.minority.v / 1e6 : 0;
  const caveats = [];
  if (bal && !bal.debt && !fin.financial) caveats.push('No debt tags found in XBRL; debt treated as 0.');
  if (fin.debt_note && !fin.financial) caveats.push(fin.debt_note);
  if (bal && !fin.financial) caveats.push('Operating/finance lease liabilities are excluded from debt; short-term investments are included in cash.');
  if (!fin.financial && Number(fin.sic) === 6798) caveats.push('REIT: the free-cash-flow DCF ignores property acquisitions and dispositions, and depreciation distorts earnings; use the FFO-based metrics in the sector section (P/FFO, EBITDAre) as the primary valuation lens.');
  let ev = null, evWhy = null;
  if (fin.financial) evWhy = 'Financial company: enterprise value is not meaningful.';
  else if (mcap == null) evWhy = 'Needs price and share count.';
  else if (!bal || cash == null) evWhy = 'No balance sheet cash in XBRL.';
  else ev = mcap + debt + pref + mi - cash;
  const rev = L.revenue ? L.revenue.v / 1e6 : null, ebitda = L.ebitda ? L.ebitda.v / 1e6 : null, ni = L.netIncome ? L.netIncome.v / 1e6 : null, eps = L.eps ? L.eps.v : null, fcf = L.fcf ? L.fcf.v / 1e6 : null, oi = L.operatingIncome ? L.operatingIncome.v / 1e6 : null;
  const pos = x => x != null && x > 0;
  const equity = bal && bal.equity ? bal.equity.v / 1e6 : null;
  // a margin divides by the revenue of the SAME period as its numerator: after a roll-forward revenue is on the newer quarter, the rest is not
  const revFor = k => (L.revenue && L.revenue.rolled && L[k] && L[k].periodEnd !== L.revenue.periodEnd ? L.revenue.base.v / 1e6 : rev);
  const t = {
    price, shares_m: shares != null ? shares / 1e6 : null, mcap, cash, debt, pref, mi, ev,
    revenue: rev, ebitda, oi, ni, eps, fcf, equity,
    ev_ebitda: ev != null && pos(ebitda) ? ev / ebitda : null, pe: price != null && pos(eps) ? price / eps : null, ev_rev: ev != null && pos(rev) ? ev / rev : null,
    p_fcf: mcap != null && pos(fcf) ? mcap / fcf : null, fcf_yield: mcap != null && pos(fcf) ? fcf / mcap : null, pb: mcap != null && pos(equity) ? mcap / equity : null,
    rev_growth: L.revenue && !fin.financial ? L.revenue.growth : null, rev_growth_basis: L.revenue ? L.revenue.growthBasis : null,
    gross_margin: L.grossProfit && pos(revFor('grossProfit')) ? L.grossProfit.v / 1e6 / revFor('grossProfit') : null, op_margin: oi != null && pos(revFor('operatingIncome')) ? oi / revFor('operatingIncome') : null, ebitda_margin: ebitda != null && pos(revFor('ebitda')) ? ebitda / revFor('ebitda') : null, net_margin: ni != null && pos(revFor('netIncome')) ? ni / revFor('netIncome') : null, fcf_margin: fcf != null && pos(revFor('fcf')) ? fcf / revFor('fcf') : null,
    roe: ni != null && pos(equity) ? ni / equity : null, roa: ni != null && bal && bal.assets ? ni / (bal.assets.v / 1e6) : null,
    financial: fin.financial, caveats,
  };
  out.target = t;
  const bsSrc = bal && bal.cash ? { kind: 'sec', accn: bal.cash.accn, form: bal.cash.form, filed: bal.cash.filed, asOf: bal.end, url: ctx.link(bal.cash.accn) } : null;
  const shSrc = sh ? { kind: 'sec', accn: sh.accn, form: sh.form, filed: sh.filed, asOf: sh.asOf, url: ctx.link(sh.accn) } : null;
  const comp = (key, label, v, unit, display, src, formula, recomputed, secondaryInput, whyNull) => {
    if (v == null) { nums.push(mkNum('Valuation', key, label, null, unit, 'not found', null, 'NOT_FOUND', null, whyNull || 'inputs unavailable')); return; }
    nums.push(mkNum('Valuation', key, label, v, unit, display, src, recomputed ? (secondaryInput ? 'SOURCED' : 'VERIFIED') : 'UNVERIFIED', `Computed: ${formula}. Recomputed from the displayed inputs: ${recomputed ? 'matches' : 'MISMATCH'}.${secondaryInput ? ' Depends on the single-source (secondary) share price, so not counted as independently verified.' : ''}`, null));
  };
  const near = (a, b) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  const prSrc = out.price ? { kind: 'secondary', label: px.source, asOf: out.price.as_of, url: 'https://finance.yahoo.com/quote/' + encodeURIComponent(ticker) } : null;
  comp('val.mcap', 'Market capitalization', mcap, 'USD m', F.usdm(mcap), prSrc, 'price x cover-page shares', mcap != null && near(mcap, price * (shares / 1e6)), true, evWhy);
  if (!fin.financial) comp('val.ev', 'Enterprise value', ev, 'USD m', F.usdm(ev), bsSrc, 'market cap + debt + preferred + minority interest - cash & short-term investments', ev != null && near(ev, mcap + debt + pref + mi - cash), true, evWhy);
  if (bal && bal.debt && !fin.financial) nums.push(mkNum('Valuation', 'val.debt', 'Total debt', debt, 'USD m', F.usdm(debt), { kind: 'sec', accn: bal.debt.accn, form: bal.debt.form, filed: bal.debt.filed, asOf: bal.end, url: ctx.link(bal.debt.accn) }, 'SOURCED', 'XBRL ' + bal.debt.tag + ' at ' + bal.end, null));
  if (cash != null) nums.push(mkNum('Valuation', 'val.cash', 'Cash & short-term investments', cash, 'USD m', F.usdm(cash), bsSrc, 'SOURCED', 'XBRL ' + (bal.cash.tag) + ' at ' + bal.end, null));
  if (!fin.financial) comp('val.ev_ebitda', 'EV / EBITDA (LTM)', t.ev_ebitda, 'x', F.mult(t.ev_ebitda), bsSrc, 'EV / LTM EBITDA', t.ev_ebitda != null && near(t.ev_ebitda, ev / ebitda), true, fin.financial ? 'Not meaningful for financial companies.' : (fin.why.operatingIncome || fin.why.ebitda || 'EBITDA missing, zero or negative'));
  comp('val.pe', 'P/E (LTM)', t.pe, 'x', F.mult(t.pe), prSrc, 'price / LTM diluted EPS', t.pe != null && near(t.pe, price / eps), true, 'LTM diluted EPS missing or not positive');
  if (!fin.financial) comp('val.ev_rev', 'EV / Revenue (LTM)', t.ev_rev, 'x', F.mult(t.ev_rev, 2), bsSrc, 'EV / LTM revenue', t.ev_rev != null && near(t.ev_rev, ev / rev), true, 'Revenue or EV missing');
  if (!fin.financial) comp('val.fcf_yield', 'FCF yield (LTM FCF / market cap)', t.fcf_yield, '%', F.pct(t.fcf_yield), prSrc, 'LTM FCF / market cap', t.fcf_yield != null && near(t.fcf_yield, fcf / mcap), true, 'LTM FCF not derivable or not positive');
  if (fin.financial) comp('val.pb', 'Price / book', t.pb, 'x', F.mult(t.pb, 2), prSrc, 'market cap / shareholders equity', t.pb != null && near(t.pb, mcap / equity), true, 'Equity or market cap missing');
  const cm = (key, label, v, f) => comp(key, label, v, '%', F.pct(v), bsSrc && { ...bsSrc }, f, v != null, false, 'inputs missing');
  if (!fin.financial) { cm('val.op_margin', 'Operating margin (LTM)', t.op_margin, 'LTM operating income / LTM revenue'); cm('val.fcf_margin', 'FCF margin (LTM)', t.fcf_margin, 'LTM FCF / LTM revenue'); if (t.ebitda_margin != null) cm('val.ebitda_margin', 'EBITDA margin (LTM)', t.ebitda_margin, 'LTM EBITDA / LTM revenue'); if (t.net_margin != null) cm('val.net_margin', 'Net margin (LTM)', t.net_margin, 'LTM net income / LTM revenue'); if (t.rev_growth != null) cm('val.rev_growth', 'Revenue growth YoY', t.rev_growth, t.rev_growth_basis || 'YTD vs prior-year YTD'); }
  else { if (t.roe != null) cm('val.roe', 'Return on equity (LTM NI / equity)', t.roe, 'LTM net income / latest shareholders equity'); if (t.roa != null) cm('val.roa', 'Return on assets (LTM)', t.roa, 'LTM net income / total assets'); }

  // peers
  if (comps.error) {
    gaps.push('Valuation: peer comparison unavailable - ' + comps.error.message);
    out.peer_error = comps.error.message;
  } else {
    out.peer_method = comps.method.peer_selection;
    out.peer_codes = comps.method.codes_searched || [];
    out.peer_widening = comps.widening || null;
    out.reference_comps = await refP;
    // one-time item above 3% of LTM EBITDA, from the inline XBRL of the filing the LTM figures end with (lib/memo/onetime.js)
    try {
      const lf = fin.ltm && (fin.ltm.netIncome || fin.ltm.revenue);
      if (lf && lf.accn && !fin.financial) {
        const url = ctx.link(lf.accn), html = await secFetch(url, { text: true, ttlMs: 6 * 3600e3 });
        out.one_time = require('./onetime').oneTimeItems(html, fin, out.target || null, { kind: 'sec', accn: lf.accn, form: lf.form, filed: lf.filed, url });
      }
    } catch (e) { out.one_time = null; gaps.push('Valuation: one-time items could not be read from the latest filing - ' + e.message); }
    // a reference company that the screen also chose is IN the median: say so on its row (the table never adds anyone to the median), and apply the same NM limits
    if (out.reference_comps) for (const r of out.reference_comps.rows) {
      const pr = (comps.peers || []).find(p => p.ticker === r.ticker && p.included !== false);
      r.in_median = !!pr;
      if (!r.error) r.nm = Object.fromEntries(['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue'].map(k => [k, (r.nm && r.nm[k]) || PS.classify(k, { ev_to_ebitda: r.ev_ebitda, pe_ratio: r.pe, ev_to_revenue: r.ev_rev }[k], comps.nm_limits).nm]));
    }
    out.peers = comps.peers.map(p => ({ ticker: p.ticker, name: p.name, figures_source: p.figures_source || null, mcap: p.market_cap_usd_m, ev: p.enterprise_value_usd_m, ev_ebitda: p.ev_to_ebitda, pe: p.pe_ratio, ev_rev: p.ev_to_revenue, why: p.why || [], mix_note: p.mix_note || null, has_mix: !!(p.mix && p.mix.length), nm: Object.fromEntries(['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue'].map(k => [k, (p._nm && p._nm[k]) || PS.classify(k, { ev_to_ebitda: p.ev_to_ebitda, pe_ratio: p.pe_ratio, ev_to_revenue: p.ev_to_revenue }[k], comps.nm_limits).nm])), segment_peer: p.segment_peer || null, ads: p.ads || null, caveats: p.caveats || [], included: p.included !== false, excluded_reason: p.excluded_reason || null, included_by: p.included_by || null, similarity: p.similarity, similarity_components: p.similarity_components || {}, op_margin: p.operating_margin_pct, rev_growth: p.revenue_growth_yoy_pct, revenue_m: p.revenue_ltm_usd_m, sic_match: p.sic_match || null, widen_step: p.widen_step || null, ltm_period_end: ((p.sources || []).find(s => s.item === 'revenue') || (p.sources || []).find(s => s.item === 'net_income') || {}).period_end || null, ebitda_margin: p.ebitda_margin_pct, net_margin: p.net_margin_pct, latest_filing: p.latest_filing, price_as_of: p.price_as_of, sources: p.sources.filter(s => s.accession).slice(0, 2).map(s => ({ kind: 'sec', peer: p.ticker, accn: s.accession, form: s.form, filed: s.filed, asOf: s.period_end, url: filingUrl(p.cik, s.accession) + `${s.accession}-index.htm` })), cik: p.cik }));
    out.peer_stats = comps.stats_peers_only;
    out.nm_limits = comps.nm_limits;
    out.peers_skipped = comps.skipped;
    out.peer_fetch = comps.fetch;
    // figures read from the cache because the live fetch failed are labelled where they are shown and listed here; an empty peer table is always explained
    const fb = comps.peers.filter(p => p.figures_source && p.figures_source.source === 'cache-fallback');
    if (fb.length) gaps.push(`Valuation: ${fb.length} peer(s) use the last good cached figures because the live fetch failed (${fb.map(p => `${p.ticker} as of filing ${p.figures_source.filed || 'n/a'}, saved ${String(p.figures_source.saved_at || '').slice(0, 10)}`).join('; ')}).`);
    const fails = comps.skipped.filter(x => x.fetch_failed);
    if (fails.length) gaps.push(`Valuation: ${fails.length} peer(s) could not be read and are not in the table (${fails.map(x => x.ticker).join(', ')}); see the peer fetch log.`);
    if (!out.peers.length) {
      out.peer_error = fails.length ? `no peer could be used: ${fails.length} of ${comps.fetch.requested} peer fetches failed (${fails.slice(0, 4).map(x => `${x.ticker}: ${x.reason}`).join('; ')}) and no cached figures exist for them` : (comps.fetch.requested ? `none of the ${comps.fetch.requested} candidate peers had usable revenue, earnings and market cap` : 'no same-industry candidate with a ticker and size data was found');
      gaps.push('Valuation: no usable peers found - multiples-implied ranges not computed (' + out.peer_error + '). Supply peers explicitly.');
    }
    for (const k of (fin.financial ? ['pe_ratio'] : ['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue'])) {
      const s = comps.stats_peers_only[k];
      const lab = { ev_to_ebitda: 'Peer median EV/EBITDA', pe_ratio: 'Peer median P/E', ev_to_revenue: 'Peer median EV/Revenue' }[k];
      if (s && s.median != null) nums.push(mkNum('Valuation', `peer.${k}`, lab, s.median, 'x', F.mult(s.median, k === 'ev_to_revenue' ? 2 : 1), out.peers[0] && out.peers[0].sources[0] || null, s.n >= 3 ? 'SOURCED' : 'UNVERIFIED', `Median of ${s.n} included peers (IQR ${s.q1 != null ? F.mult(s.q1) + '-' + F.mult(s.q3) : 'n/a'}); ${s.nm_negative + s.nm_extreme} NM (negative/extreme) left out; price from secondary feed; financials from each peer's latest XBRL filings${s.n < 3 ? ' - thin sample (<3 peers)' : ''}`, null));
      else gaps.push(`Valuation: ${lab.toLowerCase()} not available (fewer than 1 peer with a meaningful value).`);
    }
    if (out.peers.length < 3) gaps.push(`Valuation: only ${out.peers.length} usable peer(s) - peer statistics are thin.`);
  }
  // CAPM reference (not used in the default WACC)
  const beta = spy && tk2 && !spy.error && !tk2.error ? betaVs(tk2.history, spy.history) : null;
  out.capm = { rf: rf.rate, rf_date: rf.date || null, rf_source: rf.source || rf.reason, beta: beta && beta.beta, beta_n: beta && beta.n, erp: null, ke: null, note: 'Reference inputs only. The equity risk premium is a judgement and is not set, so no cost of equity is computed; WACC is yours to enter.' };
  if (rf.rate != null) nums.push(mkNum('Valuation', 'capm.rf', '10-year Treasury yield (risk-free reference)', rf.rate, '%', (rf.rate * 100).toFixed(2) + '%', { kind: 'secondary', label: 'FRED DGS10', url: 'https://fred.stlouisfed.org/series/DGS10', asOf: rf.date, form: 'FRED' }, 'UNVERIFIED', 'Single secondary source (FRED public CSV)', null));
  else gaps.push('Valuation: risk-free rate not retrieved (' + rf.reason + ') - CAPM cost-of-equity reference omitted.');
  if (!beta) gaps.push('Valuation: beta vs SPY (2y daily) not computed - price history unavailable.');
  else nums.push(mkNum('Valuation', 'capm.beta', 'Beta vs SPY (2y daily returns)', beta.beta, 'x', beta.beta.toFixed(2), { kind: 'secondary', label: 'Yahoo public chart feed', url: 'https://finance.yahoo.com/quote/' + ticker, asOf: ctx.today, form: 'PRICE FEED' }, 'UNVERIFIED', `OLS slope of ${beta.n} daily returns vs SPY from the same single feed`, null));
  // MKT cap in the doc header relies on price; make sure statuses flagged
  checks.push({ key: 'val.ev_recompute', label: 'EV recomputation', status: ev != null ? 'PASS' : 'NOT_FOUND', detail: ev != null ? `${F.usdm(mcap)} + debt ${F.usdm(debt)} + pref ${F.usdm(pref)} + minority ${F.usdm(mi)} - cash ${F.usdm(cash)} = ${F.usdm(ev)}` : evWhy });
  checks.push({ key: 'val.price', label: 'Price second-source check', status: 'NOT_FOUND', detail: 'Only one free price source is available; price and everything derived from it is labelled secondary / not independently verified.' });
  const bridge = { debt: debt || 0, pref, mi, cash: cash || 0, shares: shares };
  out.bridge = bridge;
  for (const c of t.caveats) gaps.push('Valuation (caveat): ' + c);
  return { out, nums, checks, gaps, sources: [...sourcesOf(nums), ...out.peers.flatMap(p => p.sources)], summary: `${out.peers.length} peers, price ${price != null ? F.px(price) : 'n/a'}` };
}

// -------------------------------------------------------------------------------------------------
async function stageMoat(ctx) {
  const fin = await ctx.fin();
  const doc = await ctx.tenK();
  const nums = [], gaps = [], checks = [];
  const out = { business: null, indicators: [] };
  if (doc.ok) {
    const txt = D.item1(doc, ctx.cfg.item1);
    if (txt) out.business = { text: txt, source: { kind: 'sec', accn: doc.row.accession, form: doc.form, filed: doc.filed, asOf: doc.period, url: doc.links.doc }, fallback: false };
  }
  if (!out.business) {
    const why = doc.ok ? 'Item 1 could not be located reliably in the 10-K text' : doc.reason;
    out.business = { text: ctx.sub.sicDescription ? `SEC SIC classification: ${ctx.sub.sicDescription}.` : null, source: { kind: 'sec', url: `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${ctx.ent.cik}`, label: 'EDGAR company page (SIC)' }, fallback: true, reason: why };
    gaps.push(`Business overview: 10-K Item 1 excerpt not available (${why}); SIC description shown instead.`);
  }
  const ys = fin.years.slice(0, 5);
  const pct = (a, b) => (a && b && b.v > 0 ? a.v / b.v : null);
  const rowsOf = (fn) => ys.map(y => ({ fy: y.fy, v: fn(y) }));
  const mean = a => a.reduce((s, x) => s + x, 0) / a.length;
  const std = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
  const addInd = (key, label, formula, series, fmt, src, comment) => {
    const vals = series.filter(x => x.v != null);
    out.indicators.push({ key, label, formula, series, comment: comment || null });
    if (!vals.length) { gaps.push(`Moat indicators: ${label} not computed (inputs not found in XBRL).`); return; }
    for (const s of vals) {
      const yy = ys.find(z => z.fy === s.fy);
      const der = ['om', 'roic'].includes(key) && yy && yy.operatingIncome && yy.operatingIncome.derived;
      nums.push(mkNum('Moat', `${key}.fy${s.fy}`, `${label} FY${s.fy}`, s.v, s.unit || '%', fmt(s.v), src(s.fy), der ? 'DERIVED' : 'SOURCED', `Computed: ${formula}, from XBRL figures cited in the financial table` + (der ? `. Uses DERIVED operating income: ${yy.operatingIncome.formula}` : ''), null));
    }
  };
  const srcFy = fy => { const y = ys.find(z => z.fy === fy); const c = y && (y.revenue || y.netIncome); return c ? ctx.src(c, { asOf: c.end }) : null; };
  if (!fin.financial) {
    addInd('gm', 'Gross margin', 'gross profit / revenue', rowsOf(y => pct(y.grossProfit, y.revenue)), F.pct, srcFy);
    addInd('om', 'Operating margin', 'operating income / revenue', rowsOf(y => pct(y.operatingIncome, y.revenue)), F.pct, srcFy);
    addInd('fcfm', 'FCF margin', '(operating cash flow - capex) / revenue', rowsOf(y => pct(y.fcf, y.revenue)), F.pct, srcFy);
    addInd('rd', 'R&D intensity', 'R&D expense / revenue', rowsOf(y => pct(y.rd, y.revenue)), F.pct, srcFy);
    addInd('capex', 'Capex intensity', 'capex / revenue', rowsOf(y => pct(y.capex, y.revenue)), F.pct, srcFy);
    // ROIC = OI x (1 - effective tax) / (equity + debt - cash)
    addInd('roic', 'ROIC', 'operating income x (1 - effective tax rate) / (equity + debt - cash); tax rate = tax expense / pre-tax income, clamped 0-35%', rowsOf(y => {
      if (!y.operatingIncome || !y.bal.equity) return null;
      if (!y.bal.debt && y.bal.debt_why) return null; // debt not readable for that year: invested capital would leave it out and overstate ROIC
      let t = y.tax && y.pretax && y.pretax.v > 0 ? y.tax.v / y.pretax.v : 0.21;
      t = Math.min(0.35, Math.max(0, t));
      const ic = y.bal.equity.v + (y.bal.debt ? y.bal.debt.v : 0) - (y.bal.cash ? y.bal.cash.v : 0);
      return ic > 0 ? y.operatingIncome.v * (1 - t) / ic : null;
    }), F.pct, srcFy, 'If the tax rate cannot be derived, 21% is used (stated US federal statutory rate). Invested capital can be small/negative for buyback-heavy companies, which inflates ROIC.');
    const gm = out.indicators.find(i => i.key === 'gm').series.map(s => s.v).filter(x => x != null);
    const om = out.indicators.find(i => i.key === 'om').series.map(s => s.v).filter(x => x != null);
    out.stability = { gross_margin_stdev_pp: gm.length >= 3 ? std(gm) * 100 : null, operating_margin_stdev_pp: om.length >= 3 ? std(om) * 100 : null, note: 'Standard deviation of annual margins over the fiscal years shown (percentage points).' };
  } else {
    addInd('roe', 'ROE', 'net income / shareholders equity (FY)', rowsOf(y => (y.netIncome && y.bal.equity && y.bal.equity.v > 0 ? y.netIncome.v / y.bal.equity.v : null)), F.pct, srcFy);
    addInd('roa', 'ROA', 'net income / total assets (FY)', rowsOf(y => (y.netIncome && y.bal.assets ? y.netIncome.v / y.bal.assets.v : null)), F.pct, srcFy);
    addInd('eqa', 'Equity / assets', 'shareholders equity / total assets', rowsOf(y => (y.bal.equity && y.bal.assets ? y.bal.equity.v / y.bal.assets.v : null)), F.pct, srcFy);
  }
  // segment / area / product / geography revenue from the 10-K inline XBRL (dimensional facts are not in the companyfacts API)
  if (doc.ok && doc.html && !fin.financial) {
    try {
      const bd = Seg.revenueBreakdown(doc.html, doc.period || (fin.years[0] && fin.years[0].end));
      if (bd.total && Object.keys(bd.groups).length) {
        const src = { kind: 'sec', accn: doc.row.accession, form: doc.form, filed: doc.filed, asOf: doc.period, url: doc.links.doc };
        out.segments = { ...bd, source: src };
        const mk = (kind, label, r) => nums.push(mkNum('Segments', `seg.${kind}.${r.member}`, `${label}: ${(r.segment && kind !== 'segment' ? r.segment + ' / ' : '') + (r.area ? r.area + ' / ' : '') + r.label} FY${(bd.fy_end || '').slice(0, 4)}`, r.current / 1e6, 'USD m', F.usdm(r.current / 1e6), src, 'SOURCED', `Inline XBRL fact ${bd.tag} with ${kind} dimension member ${r.member} in the ${doc.form}; scale applied as tagged`, r.growth != null ? `prior year ${F.usdm(r.prior / 1e6)} (${F.pctS(r.growth)})` : null));
        for (const r of (bd.groups.segment || [])) mk('segment', 'Segment revenue', r);
        for (const r of (bd.groups.area || [])) mk('area', 'Area revenue', r);
        for (const r of (bd.groups.geography || [])) mk('geography', 'Geographic revenue', r);
        for (const c of bd.checks) checks.push({ key: `seg.${c.group}`, label: `Segment data: ${c.group} revenue vs consolidated`, status: c.status === 'DOES_NOT_ADD_UP' ? 'FAIL' : 'PASS', detail: c.detail });
      } else gaps.push('Segments: no dimensional revenue facts found in the 10-K inline XBRL (single-segment company or no tagged breakdown).');
    } catch (e) { gaps.push('Segments: could not be read from the 10-K inline XBRL - ' + e.message); }
  }
  // growth drivers: readable member labels (from the filing's own table rows), contribution to growth, segment economics, competition / pipeline passages
  // (banks and insurers too: their revenue lines are not tagged by product, but the competition and business passages still apply)
  if (doc.ok && doc.html) {
    try {
      const labels = Drv.cleanLabels(Drv.memberLabels(doc.html));
      const dr = { source: { kind: 'sec', accn: doc.row.accession, form: doc.form, filed: doc.filed, asOf: doc.period, url: doc.links.doc }, gaps: [] };
      if (out.segments) {
        // readable names everywhere: replace the humanised member ids by the filing's own row labels
        for (const g of Object.values(out.segments.groups)) for (const r of g) { const l = labels.get(r.member); if (l) { r.label_raw = r.label; r.label = l; } }
        dr.contributions = Drv.contributions(out.segments, labels);
        dr.growth_table = Drv.growthTable(dr.contributions, out.segments);
        dr.economics = Drv.segmentEconomics(doc.html, out.segments.fy_end, labels);
        for (const sgm of dr.economics) {
          const sy = String(out.segments.fy_end).slice(0, 4);
          if (sgm.profit) nums.push(mkNum('Segments', `segprofit.${sgm.member}`, `${sgm.label}: segment profit FY${sy} (${sgm.profit.concept})`, sgm.profit.value / 1e6, 'USD m', F.usdm(sgm.profit.value / 1e6), dr.source, 'SOURCED', `Inline XBRL fact ${sgm.profit.concept} with segment member ${sgm.member} in the ${doc.form}`, sgm.margin != null ? `margin ${F.pct(sgm.margin)} of segment revenue` : null));
        }
        if (!dr.economics.length) dr.gaps.push({ item: 'segment profit, capex and D&A', reason: 'NOT_DISCLOSED', detail: 'No segment-level profit facts found in the 10-K inline XBRL (single-segment issuer or segment measures not tagged by segment).' });
      } else dr.gaps.push({ item: 'segment / product revenue', reason: 'NOT_TAGGED', detail: 'No dimensional revenue facts in the 10-K inline XBRL.' });
      const bp = Drv.businessPassages(Drv.markedFor ? Drv.markedFor(doc) : D.markedOf(doc));
      dr.passages = bp;
      // patents, loss of exclusivity and the products named in those passages (10-K only; revenue from the filing's product table)
      try {
        const prods = ((dr.contributions && dr.contributions.groups && dr.contributions.groups.product) || []).map(r => ({ label: r.label, current: r.current, prior: r.prior, growth: r.growth, share: r.share }));
        dr.patents = { ...require('./patents').extractPatents(D.textOf(doc), prods), fy_end: out.segments ? out.segments.fy_end : null, source: dr.source };
        // the largest products by revenue that no exclusivity / patent sentence names: listed too, so the table never leaves out a top product silently
        { const named = new Set((dr.patents.products || []).map(p => String(p.label).toUpperCase())); dr.patents.top_unnamed = prods.filter(p => p.current > 0 && !named.has(String(p.label).toUpperCase())).sort((a, b) => b.current - a.current).slice(0, 5); }
        if (!dr.patents.passages.length) dr.gaps.push({ item: 'patent / loss-of-exclusivity passages', reason: 'NOT_DISCLOSED', detail: 'No sentence in Item 1, Item 1A or Item 7 combines patents or exclusivity with an expiry, challenge, competition or loss.' });
      } catch (e) { dr.patents = null; dr.gaps.push({ item: 'patent / loss-of-exclusivity passages', reason: 'FETCH_FAILED', detail: e.message }); }
      // pipeline / regulatory / launch events, quoted from the MD&A of this 10-K (the Item 1 heading search above often finds nothing)
      try {
        const PL = require('./pipeline'), { itemSection } = require('../filings');
        const ptext = D.textOf(doc);
        dr.mdna = { sentences: PL.mdna(ptext, itemSection, D.spaced) || [], approvals: PL.approvalsTable(ptext), source: dr.source };
        // the filing's own explanation of each segment / area move, verbatim from the MD&A (none where the filing gives none)
        const msec = PL.mdnaSection(ptext, itemSection, D.spaced);
        dr.mdna.driver_quotes = msec && dr.growth_table ? PL.driverQuotes(msec, dr.growth_table.groups.flatMap(g => g.rows.map(r => r.label)).filter(l => !/^Other \/ eliminations/.test(l))) : [];
        // pharma / biotech (SIC 283x): pipeline by phase, from every sentence of the 10-K and the latest 10-Q that names a clinical phase (the earnings release is
        // read in the latest-quarter panel); verbatim, with the filing each comes from
        if (/^283/.test(String(ctx.ent.sic || (ctx.sub && ctx.sub.sic) || ''))) {
          const pdocs = [{ text: ptext, src: { kind: 'sec', form: doc.form, accn: doc.row.accession, filed: doc.filed, url: doc.links.doc } }];
          const q10 = (ctx.rows || []).find(r => r.form === '10-Q' && r.filed > doc.filed);
          if (q10 && q10.primaryDoc) { try { pdocs.push({ text: require('../text').stripHtml(await secFetch(ctx.link(q10.accession), { text: true, ttlMs: 6 * 3600e3 })), src: { kind: 'sec', form: '10-Q', accn: q10.accession, filed: q10.filed, url: ctx.link(q10.accession) } }); } catch (e) { dr.gaps.push({ item: 'latest 10-Q text (pipeline by phase)', reason: 'FETCH_FAILED', detail: e.message }); } }
          dr.phases = { by_phase: PL.phases(pdocs), searched: pdocs.map(d => d.src) };
        }
      } catch (e) { dr.mdna = { sentences: [], approvals: null, error: e.message, source: dr.source }; }
      if (!bp.competition) dr.gaps.push({ item: 'competition passage', reason: 'NOT_DISCLOSED', detail: 'No "Competition" heading in the 10-K and no sentence about competitors or competition in Item 1 that this reader could quote.' });
      if (!bp.pipeline) dr.gaps.push({ item: 'pipeline / R&D passage', reason: bp.reason || 'SECTION_NOT_FOUND', detail: bp.reason ? 'Item 1 (Business) boundaries could not be located in the document text.' : 'No "Research and development" / "Pipeline" heading found in Item 1 (Business).' });
      dr.not_in_free_data = ['Competitor-level financials and market shares', 'Clinical-trial probabilities of success and launch timing', 'Broker consensus and estimate revisions', 'Management commentary beyond the filed documents (earnings-call transcripts)'];
      out.drivers = dr;
      for (const g of dr.gaps) gaps.push(`Growth drivers: ${g.item} - ${g.detail}`); // the detail is the plain reason; internal codes are not shown to readers
    } catch (e) { gaps.push('Growth drivers: could not be built - ' + e.message); }
  }
  // acquisition history (section 6): 10-K inline XBRL facts and 8-K Item 2.01 filings, quoted / sourced only
  const extraSources = [];
  if (doc.ok) {
    try {
      const { buildAcquisitions } = require('./acquisitions');
      const k10 = { kind: 'sec', accn: doc.row.accession, form: doc.form, filed: doc.filed, asOf: doc.period, url: ctx.link(doc.row.accession) };
      const acq = await buildAcquisitions({ html: doc.html, rows: ctx.rows, today: ctx.today, fetchText: ctx.prov.fetchText ? u => ctx.prov.fetchText(u) : null, docUrl: (accn, d) => filingUrl(ctx.ent.cik, accn) + (d || '') });
      acq.source = k10;
      // which segment (and area) each deal belongs to, by rules on the 10-K (lib/memo/acquired.js): used to name a deal only beside its own business line
      try { acq.deals = require('./acquired').placeDeals(acq.deals, { contexts: require('./segments').parseContexts(doc.html), text: D.textOf(doc), segments: out.segments || null }); } catch (e) { /* unplaced deals are named on total revenue only */ }
      for (const d of acq.deals.slice(0, 8)) {
        if (d.consideration) nums.push(mkNum('Acquisitions', `acq.${d.member}.consideration`, `${d.name}: ${d.consideration.basis || 'consideration'}`, d.consideration.value / 1e6, 'USD m', F.usdm(d.consideration.value / 1e6), k10, 'SOURCED', `Inline XBRL fact ${d.consideration.tag} on the BusinessAcquisitionAxis member ${d.member} in the ${doc.form}`, null));
      }
      acq.yearly.ends.forEach((end, i) => { const v = acq.yearly.payments && acq.yearly.payments.values[i]; if (v != null) nums.push(mkNum('Acquisitions', `acq.paid.${end}`, `Cash paid for acquisitions, year ended ${end}`, v / 1e6, 'USD m', F.usdm(v / 1e6), k10, 'SOURCED', `Inline XBRL ${acq.yearly.payments.tag}, as reported in the ${doc.form}`, null)); });
      for (const it of acq.eightk.list) extraSources.push({ kind: 'sec', accn: it.accession, form: it.form, filed: it.filed, asOf: it.period || it.filed, url: it.url });
      for (const g of acq.gaps) gaps.push('Acquisition history: ' + g);
      out.acquisitions = acq;
    } catch (e) { gaps.push('Acquisition history: could not be built - ' + e.message); }
  }
  checks.push({ key: 'moat.item1', label: '10-K Item 1 excerpt is verbatim from the filing', status: out.business.fallback ? 'NOT_FOUND' : 'PASS', detail: out.business.fallback ? out.business.reason : `First sentences of Item 1 from the ${doc.form} filed ${doc.filed}` });
  return { out, nums, checks, gaps, sources: [out.business.source, ...sourcesOf(nums), ...extraSources], summary: out.business.fallback ? 'Item 1 not found; SIC shown' : `Item 1 excerpt + ${out.indicators.length} indicators` };
}

// -------------------------------------------------------------------------------------------------
async function stageManagement(ctx) {
  const fin = await ctx.fin();
  const nums = [], gaps = [], checks = [];
  const out = { insiders: null, capital_allocation: [], proxy: null };
  const facts = await ctx.prov.getFacts(ctx.ent);
  const am = (tags, unit = 'USD') => { const m = new Map(); for (const tag of tags) for (const o of annualObs(series(facts, tag, unit))) if (!m.has(o.end)) m.set(o.end, { ...o, tag }); return m; };
  const bb = am(['PaymentsForRepurchaseOfCommonStock', 'PaymentsForRepurchaseOfEquity']), dv = am(['PaymentsOfDividendsCommonStock', 'PaymentsOfOrdinaryDividends', 'PaymentsOfDividends']), acq = am(['PaymentsToAcquireBusinessesNetOfCashAcquired']), sbc = am(['ShareBasedCompensation', 'AllocatedShareBasedCompensationExpense']);
  const dil = am(['WeightedAverageNumberOfDilutedSharesOutstanding'], 'shares');
  for (const y of fin.years.slice(0, 5)) {
    const g = m => m.get(y.end);
    const nz = c => (c ? { v: c.val != null ? c.val : c.v, accn: c.accn, tag: c.tag, form: c.form, filed: c.filed, end: c.end } : null);
    const row = { buybacks: nz(g(bb)), dividends: nz(g(dv)), acquisitions: nz(g(acq)), capex: nz(y.capex), sbc: nz(g(sbc) || y.sbc), diluted_shares: nz(g(dil)) };
    out.capital_allocation.push({ fy: y.fy, end: y.end, ...row });
    for (const [k, lab, c] of [['buybacks', 'Share repurchases', row.buybacks], ['dividends', 'Dividends paid', row.dividends], ['acquisitions', 'Acquisitions (net of cash)', row.acquisitions]]) {
      if (c) nums.push(mkNum('Management', `cap.fy${y.fy}.${k}`, `${lab} FY${y.fy}`, c.v / 1e6, 'USD m', F.usdm(c.v / 1e6), ctx.src(c, { asOf: c.end }), 'SOURCED', `XBRL ${c.tag} (cash-flow statement)`, null));
    }
  }
  if (!out.capital_allocation.some(r => r.buybacks || r.dividends || r.acquisitions)) gaps.push('Management: no buyback / dividend / acquisition cash-flow tags found in XBRL.');
  // shares change
  const d0 = out.capital_allocation[0] && out.capital_allocation[0].diluted_shares, dN = out.capital_allocation.length > 1 && out.capital_allocation[out.capital_allocation.length - 1].diluted_shares;
  if (d0 && dN && dN.v > 0) {
    const yrs = out.capital_allocation.length - 1;
    out.share_count_change = { from_fy: out.capital_allocation[out.capital_allocation.length - 1].fy, to_fy: out.capital_allocation[0].fy, pct: d0.v / dN.v - 1, cagr: Math.pow(d0.v / dN.v, 1 / yrs) - 1 };
    nums.push(mkNum('Management', 'mgmt.share_change', `Diluted share count change FY${out.share_count_change.from_fy}-FY${out.share_count_change.to_fy}`, out.share_count_change.pct, '%', F.pctS(out.share_count_change.pct), ctx.src(d0, { asOf: d0.end }), 'SOURCED', 'Computed from XBRL weighted-average diluted shares', null));
  } else gaps.push('Management: diluted share-count history not found in XBRL.');
  // insiders
  try {
    const ia = await insiderActivity(ctx.prov, ctx.ent, ctx.sub, { parseN: ctx.cfg.form4 });
    out.insiders = ia;
    const lat = ctx.rows.find(r => r.form === '4');
    const isrc = lat ? { kind: 'sec', accn: lat.accession, form: '4', filed: lat.filed, asOf: lat.filed, url: ctx.indexLink(lat.accession) } : null;
    nums.push(mkNum('Management', 'ins.count', `Form 4 filings, last ${ia.window_days} days`, ia.form4_filings_in_window, 'count', String(ia.form4_filings_in_window), isrc, ia.index_covers_window ? 'SOURCED' : 'UNVERIFIED', 'Count of Form 4 / 4/A entries in the EDGAR submissions index' + (ia.index_covers_window ? '' : ' (index window may not reach back the full period)'), null));
    if (ia.parsed) {
      nums.push(mkNum('Management', 'ins.sells', 'Open-market sells (code S) in parsed sample', ia.parsed.open_market_sells.n, 'count', `${ia.parsed.open_market_sells.n} txns / ${F.n0(ia.parsed.open_market_sells.shares)} sh`, isrc, 'SOURCED', ia.parsed.sample_note, null));
      nums.push(mkNum('Management', 'ins.buys', 'Open-market buys (code P) in parsed sample', ia.parsed.open_market_buys.n, 'count', `${ia.parsed.open_market_buys.n} txns / ${F.n0(ia.parsed.open_market_buys.shares)} sh`, isrc, 'SOURCED', ia.parsed.sample_note, null));
    }
    if (!ia.form4_filings_in_window) gaps.push('Management: no Form 4 filings found in the last 12 months in the EDGAR index.');
    if (ctx.depth === 'quick') gaps.push('Management: Form 4 direction/size not parsed in quick mode (counts only). Use standard or deep.');
  } catch (e) { gaps.push('Management: Form 4 activity not retrieved - ' + e.message); out.insiders = null; }
  const proxy = ctx.rows.find(r => r.form === 'DEF 14A');
  if (proxy) out.proxy = { filed: proxy.filed, url: ctx.link(proxy.accession), accession: proxy.accession, form: 'DEF 14A' };
  gaps.push('Management: CEO/CFO tenure, compensation and board composition are NOT extracted (they sit in the proxy statement as free text/tables); ' + (proxy ? 'see the linked DEF 14A.' : 'no DEF 14A found.'));
  checks.push({ key: 'mgmt.form4', label: 'Form 4 transactions parsed from EDGAR XML', status: out.insiders && out.insiders.parsed ? 'PASS' : 'NOT_FOUND', detail: out.insiders && out.insiders.parsed ? out.insiders.parsed.sample_note : 'not parsed' });
  const srcs = [...sourcesOf(nums), proxy && { kind: 'sec', accn: proxy.accession, form: 'DEF 14A', filed: proxy.filed, asOf: proxy.reportDate || proxy.filed, url: ctx.link(proxy.accession) }].filter(Boolean);
  return { out, nums, checks, gaps, sources: srcs, summary: out.insiders ? `${out.insiders.form4_filings_in_window} Form 4s (12m)` : 'insiders not retrieved' };
}

// -------------------------------------------------------------------------------------------------
async function stageRisks(ctx) {
  const fin = await ctx.fin();
  const doc = await ctx.tenK();
  const nums = [], gaps = [], checks = [];
  const out = { headings: [], flags: [], going_concern: null, accounting_policies: null };
  if (doc.ok) {
    const r = D.riskHeadings(doc, ctx.cfg.risks);
    out.headings = r.items.map(h => ({ text: h }));
    out.headings_total = r.total_found || 0;
    out.source = { kind: 'sec', accn: doc.row.accession, form: doc.form, filed: doc.filed, asOf: doc.period, url: doc.links.doc };
    if (!r.items.length) gaps.push('Risks: ' + (r.reason || 'no risk-factor headings found') + (doc.ok ? ' (some filers incorporate Item 1A by reference to another exhibit).' : ''));
    const gc = /substantial doubt[^.]{0,200}going concern|going concern[^.]{0,120}substantial doubt/i.exec(D.textOf(doc));
    out.going_concern = gc ? { found: true, excerpt: gc[0].replace(/\s+/g, ' ').slice(0, 240) } : { found: false };
    out.accounting_policies = D.accountingPolicies(doc);
    checks.push({ key: 'risk.headings', label: 'Risk factor headings are verbatim bold headings from 10-K Item 1A', status: r.items.length ? 'PASS' : 'NOT_FOUND', detail: r.items.length ? `${r.total_found} headings identified; first ${r.items.length} shown` : r.reason });
  } else { gaps.push('Risks: ' + doc.reason); checks.push({ key: 'risk.headings', label: '10-K risk factors', status: 'NOT_FOUND', detail: doc.reason }); }
  // YoY 10-K filing diff (Item 1A + critical accounting): all depths, the memo's "What changed since the last filing" section
  out.filing_yoy = null;
  {
    try {
      const yoy = await compare10Ks(ctx.prov, ctx.ent, ctx.sub, { maxRisks: 60, currentDoc: doc && doc.ok ? doc : null });
      out.filing_yoy = yoy;
      if (!yoy.ok) {
        gaps.push('Risks: YoY filing diff not available - ' + yoy.reason);
        checks.push({ key: 'risk.filing_yoy', label: 'YoY 10-K Item 1A / critical-accounting diff', status: 'NOT_FOUND', detail: yoy.reason });
      } else {
        const rh = yoy.risk_headings;
        checks.push({
          key: 'risk.filing_yoy',
          label: 'YoY 10-K Item 1A / critical-accounting diff',
          status: 'PASS',
          detail: `Prior ${yoy.prior.period || yoy.prior.filed} vs current ${yoy.current.period || yoy.current.filed}: ${rh.same_count} unchanged, ${rh.modified.length} reworded, ${rh.added.length} new, ${rh.removed.length} removed risk headings (order is not a severity ranking)`,
        });
      }
    } catch (e) {
      gaps.push('Risks: YoY filing diff failed - ' + e.message);
      out.filing_yoy = { ok: false, reason: e.message };
      checks.push({ key: 'risk.filing_yoy', label: 'YoY 10-K Item 1A / critical-accounting diff', status: 'NOT_FOUND', detail: e.message });
    }
  }
  // rule-based quantitative flags
  const L = fin.ltm, y = fin.years;
  const bal = fin.balance;
  const flags = [];
  if (!fin.financial) {
    if (L.ebitda && L.ebitda.v > 0 && bal && bal.debt && bal.cash) {
      const nd = (bal.debt.v - bal.cash.v) / L.ebitda.v;
      const f = { key: 'leverage', label: 'Net debt / LTM EBITDA', value: nd, display: F.mult(nd, 1), triggered: nd > 3, rule: 'flag when > 3.0x', score: nd > 3 ? 3 : 0, text: `Net debt / EBITDA is ${F.mult(nd, 1)} (rule: > 3.0x is flagged).` };
      flags.push(f);
      nums.push(mkNum('Risks', 'risk.leverage', 'Net debt / LTM EBITDA', nd, 'x', F.mult(nd, 1), { kind: 'sec', accn: bal.debt.accn, form: bal.debt.form, filed: bal.debt.filed, asOf: bal.end, url: ctx.link(bal.debt.accn) }, 'SOURCED', 'Computed: (debt - cash) / LTM EBITDA from XBRL', null));
    } else if (!L.ebitda) gaps.push('Risks: leverage flag (net debt / EBITDA) not computed - EBITDA not available.');
    if (y.length >= 2 && y[0].revenue && y[1].revenue && y[1].revenue.v > 0) {
      const g = y[0].revenue.v / y[1].revenue.v - 1;
      flags.push({ key: 'revdecline', label: 'Latest fiscal-year revenue growth', value: g, display: F.pctS(g), triggered: g < 0, rule: 'flag when < 0', score: g < 0 ? 2 : 0, text: `Revenue changed ${F.pctS(g)} in FY${y[0].fy} vs FY${y[1].fy} (rule: decline is flagged).` });
    }
    if (y.length >= 3 && y[0].operatingIncome && y[0].revenue && y[2].operatingIncome && y[2].revenue) {
      const m0 = y[0].operatingIncome.v / y[0].revenue.v, m2 = y[2].operatingIncome.v / y[2].revenue.v;
      flags.push({ key: 'margin', label: 'Operating margin change over 2 years', value: m0 - m2, display: ((m0 - m2) * 100).toFixed(1) + 'pp', triggered: m0 - m2 < -0.03, rule: 'flag when down > 3pp', score: m0 - m2 < -0.03 ? 2 : 0, text: `Operating margin moved ${((m0 - m2) * 100).toFixed(1)}pp from FY${y[2].fy} to FY${y[0].fy} (rule: > 3pp compression is flagged).` });
    }
    if (L.fcf) flags.push({ key: 'fcf', label: 'LTM free cash flow', value: L.fcf.v, display: F.usdm(L.fcf.v / 1e6), triggered: L.fcf.v <= 0, rule: 'flag when <= 0', score: L.fcf.v <= 0 ? 3 : 0, text: `LTM free cash flow is ${F.usdm(L.fcf.v / 1e6)} (rule: zero/negative is flagged).` });
    const sbcPct = L.sbc && L.fcf && L.fcf.v > 0 ? L.sbc.v / L.fcf.v : null;
    if (sbcPct != null) flags.push({ key: 'sbc', label: 'Share-based compensation / FCF', value: sbcPct, display: F.pct(sbcPct), triggered: sbcPct > 0.25, rule: 'flag when > 25% of FCF', score: sbcPct > 0.25 ? 1 : 0, text: `Share-based compensation is ${F.pct(sbcPct)} of FCF; DCF on reported FCF does not deduct it (rule: > 25% flagged).` });
  } else {
    const e = y[0] && y[0].bal.equity && y[0].bal.assets ? y[0].bal.equity.v / y[0].bal.assets.v : null;
    if (e != null) flags.push({ key: 'eqa', label: 'Equity / assets', value: e, display: F.pct(e), triggered: e < 0.06, rule: 'flag when < 6% (simple leverage screen, not a regulatory ratio)', score: e < 0.06 ? 1 : 0, text: `Equity / total assets is ${F.pct(e)} (simple screen; regulatory capital ratios are not extracted).` });
  }
  if (out.going_concern && out.going_concern.found) flags.push({ key: 'going', label: 'Going-concern language in 10-K', value: 1, display: 'found', triggered: true, rule: 'flag if the 10-K text contains "substantial doubt ... going concern"', score: 5, text: 'The 10-K text contains going-concern language: "' + out.going_concern.excerpt + '"' });
  out.flags = flags;
  const srcs = [out.source, ...sourcesOf(nums)].filter(Boolean);
  return { out, nums, checks, gaps, sources: srcs, summary: `${out.headings.length} risk headings, ${flags.filter(f => f.triggered).length} flags` };
}

// -------------------------------------------------------------------------------------------------
function addMonths(d, n) { const x = new Date(d + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); }
const ITEM_LABEL = { '1.01': 'entry into a material agreement', '2.02': 'results of operations (earnings release)', '2.03': 'direct financial obligation', '5.02': 'officer or board-member change', '5.07': 'shareholder vote', '7.01': 'Reg FD disclosure', '8.01': 'other events', '1.02': 'termination of an agreement', '2.01': 'acquisition/disposition completed', '3.02': 'unregistered equity sale', '5.03': 'bylaw amendment', '1.05': 'cybersecurity incident' };

async function stageNews(ctx) {
  const nums = [], gaps = [], checks = [];
  const out = { filings_events: [], expected: [], news: [] };
  const eightK = ctx.rows.filter(r => r.form === '8-K').slice(0, ctx.depth === 'quick' ? 4 : 8);
  out.filings_events = eightK.map(r => {
    const items = (r.items || '').split(',').map(s => s.trim()).filter(s => s && s !== '9.01');
    return { filed: r.filed, items, desc: items.map(i => ITEM_LABEL[i] ? `Item ${i} (${ITEM_LABEL[i]})` : 'Item ' + i).join('; ') || '8-K', accession: r.accession, url: ctx.link(r.accession), src: { kind: 'sec', accn: r.accession, form: '8-K', filed: r.filed, asOf: r.filed, url: ctx.link(r.accession) } };
  });
  const earn = ctx.rows.filter(r => r.form === '8-K' && /(^|,)2\.02(,|$)/.test(r.items || '')).slice(0, 4);
  out.earnings_8k_dates = earn.map(r => ({ filed: r.filed, url: ctx.link(r.accession), accession: r.accession }));
  // expected next periodic report (ESTIMATE)
  const k = ctx.rows.find(r => r.form === '10-K'), q = ctx.rows.find(r => r.form === '10-Q');
  const latest = [k, q].filter(Boolean).sort((a, b) => (a.reportDate < b.reportDate ? 1 : -1))[0];
  const fye = ctx.sub.fiscalYearEnd;
  if (latest && latest.reportDate) {
    const nextEnd = addMonths(latest.reportDate, 3);
    const mmdd = nextEnd.slice(5, 7) + nextEnd.slice(8, 10);
    // the next period is the fiscal year-end (reported in the 10-K) when it falls within 10 days of the fiscal-year-end date, across the year boundary
    // (JNJ's fiscal year ends near 3 January: a period ending about 27 December is its year-end)
    const isK = !!(fye && /^\d{4}$/.test(String(fye)) && [-1, 0, 1].some(dy => { const y = Number(nextEnd.slice(0, 4)) + dy; return Math.abs(Date.parse(nextEnd) - Date.UTC(y, Number(String(fye).slice(0, 2)) - 1, Number(String(fye).slice(2)))) <= 10 * 86400e3; }));
    const ref = isK ? k : q;
    const lag = ref && ref.reportDate ? Math.round((Date.parse(ref.filed) - Date.parse(ref.reportDate)) / 86400e3) : null;
    if (lag != null) {
      const exp = new Date(Date.parse(nextEnd) + lag * 86400e3).toISOString().slice(0, 10);
      out.expected.push({ date: exp, label: `Next ${isK ? '10-K' : '10-Q'} (period ending about ${nextEnd})`, basis: `latest period end ${latest.reportDate} + 3 months, plus the ${lag}-day filing lag of the last ${isK ? '10-K' : '10-Q'}. Not a company-confirmed date.`, estimate: true });
      nums.push(mkNum('News & catalysts', 'cat.next', `Expected next ${isK ? '10-K' : '10-Q'} filing (estimate)`, null, 'date', exp, { kind: 'sec', accn: ref.accession, form: ref.form, filed: ref.filed, asOf: ref.reportDate, url: ctx.link(ref.accession) }, 'UNVERIFIED', 'ESTIMATE from the prior filing lag; no confirmed calendar is available from free primary sources', null));
    }
  }
  if (!out.expected.length) gaps.push('Catalysts: next filing date could not be estimated (no periodic filing lag available).');
  gaps.push('Catalysts: company-confirmed earnings dates, product events and guidance changes are NOT available from free primary data and are not listed. Add them from the IR calendar.');
  const name = (ctx.sub.name || ctx.ent.name).replace(/\b(inc|corp|corporation|co|ltd|plc|holdings)\b\.?/gi, '').replace(/[,.]/g, ' ').trim();
  const nw = await googleNews(`${name} ${ctx.ent.ticker} stock`, ctx.cfg.news);
  out.news = nw.items.map(i => ({ ...i, src: { kind: 'secondary', label: i.source || 'Google News RSS', url: i.url, asOf: i.published, form: 'NEWS' } }));
  out.news_source = nw.source; out.news_reason = nw.reason || null;
  if (!nw.items.length) gaps.push('News: headlines not retrieved' + (nw.reason ? ' - ' + nw.reason : '') + '.');
  checks.push({ key: 'news.rss', label: 'News headlines from Google News RSS (headline only, not verified content)', status: nw.items.length ? 'PASS' : 'NOT_FOUND', detail: nw.items.length ? `${nw.items.length} headlines retrieved; links go to publishers` : (nw.reason || 'none') });
  const srcs = [...out.filings_events.map(e => e.src), ...out.news.map(n => n.src)].filter(Boolean);
  return { out, nums, checks, gaps, sources: srcs, summary: `${out.filings_events.length} 8-Ks, ${out.news.length} headlines` };
}

const RUN = { filings: stageFilings, financials: stageFinancials, valuation: stageValuation, moat: stageMoat, management: stageManagement, risks: stageRisks, news: stageNews };

async function runStage(name, ctx) {
  if (!RUN[name]) throw new ApiError(400, 'bad_stage', `stage must be one of ${STAGES.join(', ')}, assemble`);
  const t0 = Date.now();
  // a stage that has not finished by its deadline (an upstream that hangs, or is simply too slow) ends as a clean FETCH_FAILED module, not a hang
  const { T, withDeadline } = require('../timeouts');
  const limit = T.stageDeadlineMs();
  let r;
  try { r = await withDeadline(() => RUN[name](ctx), limit, 'stage_timeout', `${TITLES[name] || name} did not finish within ${Math.round(limit / 1000)} s`); }
  catch (e) {
    if (!e || e.code !== 'stage_timeout') throw e;
    const reason = `FETCH_FAILED: ${e.message}. The data source (SEC EDGAR, the price feed or a news feed) answered too slowly; nothing was guessed. Run it again in a minute.`;
    return { module: name, title: TITLES[name], ok: false, ms: Date.now() - t0, error: reason, reason_code: 'FETCH_FAILED', summary: 'timed out', counts: { verified: 0, total: 0, notfound: 0 }, data: null, numbers: [], checks: [], gaps: [reason], sources: [] };
  }
  const verified = r.nums.filter(n => n.status === 'VERIFIED').length;
  const total = r.nums.filter(n => n.status !== 'NOT_FOUND' && n.status !== 'ASSUMPTION').length;
  const notfound = r.nums.filter(n => n.status === 'NOT_FOUND').length;
  return { module: name, title: TITLES[name], ok: true, ms: Date.now() - t0, summary: r.summary, counts: { verified, total, notfound }, data: r.out, numbers: r.nums, checks: r.checks, gaps: r.gaps, sources: (r.sources || []).filter(Boolean) };
}

module.exports = { applyPlausibility, stageFinancials, stageMoat, makeCtx, runStage, STAGES, TITLES, DEPTH, _fredRate: fredRate, startFred };
