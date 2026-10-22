'use strict';
// ONE serverless function for the whole memo product (Hobby plan allows 12 functions; the project uses 7).
//   GET|POST /api/memo?stage=<filings|financials|valuation|moat|management|risks|news>&ticker=&depth=&peers=[&exclude=TICK,TICK&include=TICK]   -> one analyst module (JSON); exclude/include toggle peers in the valuation statistics
//   POST     /api/memo?stage=assemble       body {ticker, depth, modules, assumptions, sector}                  -> memo object (JSON)
//   POST     /api/memo?stage=diff           body {memo|snapshot, prior}                                         -> quarterly-update diff (JSON)
//   GET|POST /api/memo?stage=filing-diff&ticker=  -> YoY 10-K Item 1A + critical-accounting diff (JSON)
//   POST     /api/memo?format=docx|pdf|xlsx|html|json|snapshot  body {memo, settings, prior?}                        -> download
//   GET      /api/memo?ticker=&depth=&format=docx|pdf|xlsx|json|snapshot[&firm=&accent=&template=full|default|boutique&probs=25/50/25&wacc=&tg=&growth=&bear_growth=&bear_wacc=&bear_tg=&bull_growth=&bull_wacc=&bull_tg=&margin=&threshold=&peers=&sector=auto|bank|reit|software|generic]  -> one-shot (runs every stage server-side)
//   GET      /api/memo?info=providers       -> data-provider registry (EDGAR working; licensed stubs NOT implemented)
// Nothing is stored. Settings (firm name, logo, labels) arrive with each request and are used only to render that response.
const { wrap, sendJson, sendFile, q, readBody, ApiError, DISCLAIMER, baseUrl } = require('../lib/http');
const { makeCtx, runStage, STAGES, DEPTH } = require('../lib/memo/stages');
const { T, withDeadline } = require('../lib/timeouts');
// resolving the ticker and reading the filing index must not hang the request either
const ctxWithin = work => withDeadline(work, T.ctxDeadlineMs(), 'context_timeout', `SEC EDGAR did not answer within ${Math.round(T.ctxDeadlineMs() / 1000)} s while looking up the company; nothing was guessed. Try again in a minute.`);
const { assemble, VERSION } = require('../lib/memo/assemble');
const { sanitizeSettings } = require('../lib/memo/settings');
const { diffSnapshots } = require('../lib/memo/diff');
const { compare10Ks } = require('../lib/memo/filing-diff');
const { listProviders } = require('../lib/providers');
const sector = require('../lib/memo/sector');
const aiNarrative = require('../lib/ai/narrative');

const FORMATS = { html: ['text/html; charset=utf-8', 'html'], docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'], pdf: ['application/pdf', 'pdf'], summarypdf: ['application/pdf', 'summary.pdf'], appendixpdf: ['application/pdf', 'appendices.pdf'], appendixdocx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'appendices.docx'], appendixhtml: ['text/html; charset=utf-8', 'appendices.html'], xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'], json: ['application/json', 'json'], snapshot: ['application/json', 'snapshot.json'] };
const MAX_BODY = 3.8 * 1024 * 1024;

async function body(req) {
  let b = await readBody(req);
  if (b == null || b === '') return {};
  if (Buffer.isBuffer(b)) b = b.toString('utf8');
  if (typeof b === 'string') {
    if (b.length > MAX_BODY) throw new ApiError(413, 'body_too_large', 'Request body too large.');
    try { return JSON.parse(b); } catch (e) { throw new ApiError(400, 'bad_json', 'Request body must be JSON.'); }
  }
  return b;
}
const tickerOf = t => { const s = String(t || '').trim().toUpperCase(); if (!/^[A-Z0-9.\-]{1,10}$/.test(s)) throw new ApiError(400, 'bad_ticker', 'Provide a valid US ticker, e.g. ?ticker=AAPL.'); return s; };
const depthOf = d => { const s = String(d || 'standard').toLowerCase(); if (!DEPTH[s]) throw new ApiError(400, 'bad_depth', 'depth must be quick, standard or deep.'); return s; };
const peersOf = p => String(p || '').toUpperCase().replace(/[^A-Z0-9.,\- ]/g, '').slice(0, 120);
const sectorOf = v => { const s = String(v || 'auto').toLowerCase(); if (!['auto', 'bank', 'reit', 'software', 'generic'].includes(s)) throw new ApiError(400, 'bad_sector', 'sector must be auto, bank, reit, software or generic.'); return s; };
// Sector module (banks / REITs / software / generic): fetched at assemble time because it needs the full XBRL facts. Never fatal.
async function addSector(modules, ticker, override) {
  try { modules.sector = await sector.run({ modules, ticker, override }); } catch (e) { modules.sector = { module: 'sector', ok: false, error: e.message }; }
}
const pctOrFrac = v => { const n = Number(v); return !isFinite(n) ? null : (Math.abs(n) > 1 ? n / 100 : n); };

function assumptionsFromQuery(p) {
  const sc = {};
  if (p.probs) { const a = String(p.probs).split(/[\/,]/).map(Number); if (a.length === 3 && a.every(isFinite)) { sc.bear = { prob: a[0] / 100 }; sc.base = { prob: a[1] / 100 }; sc.bull = { prob: a[2] / 100 }; } }
  const base = {};
  if (p.wacc != null) base.wacc = pctOrFrac(p.wacc);
  if (p.tg != null) base.tg = pctOrFrac(p.tg);
  if (p.growth != null) base.growth = pctOrFrac(p.growth);
  if (Object.keys(base).length) sc.base = { ...(sc.base || {}), ...base };
  // optional bear / bull inputs and the label threshold: all the user's own numbers, none defaulted
  for (const k of ['bear', 'bull']) {
    const o = {};
    for (const f of ['growth', 'wacc', 'tg']) if (p[`${k}_${f}`] != null && p[`${k}_${f}`] !== '') o[f] = pctOrFrac(p[`${k}_${f}`]);
    if (Object.keys(o).length) sc[k] = { ...(sc[k] || {}), ...o };
  }
  if (p.margin != null && p.margin !== '') sc.base = { ...(sc.base || {}), marginDelta: pctOrFrac(p.margin) };
  const out = Object.keys(sc).length ? { scenarios: sc } : undefined;
  if (p.threshold != null && p.threshold !== '' && isFinite(Number(p.threshold))) return { ...(out || {}), callThreshold: pctOrFrac(p.threshold) };
  return out;
}

// Server-Timing: the standard header (visible in browser tools and to curl -D), one entry per phase in milliseconds
function serverTiming(t) { return Object.entries(t).filter(([, v]) => Number.isFinite(v)).map(([k, v]) => `${String(k).replace(/[^a-z0-9_]/gi, '_')};dur=${Math.round(v)}`).join(', '); }

async function runAllStages(ticker, depth, peers, provider, exclude = '', include = '', nm = null, timing = null) {
  let ctx;
  const tc = Date.now();
  try { ctx = await ctxWithin(() => makeCtx({ ticker, depth, peers, provider, exclude, include, nm })); } catch (e) { if (e && e.code === 'provider_not_implemented') throw new ApiError(501, e.code, e.message); throw e; }
  if (timing) timing.ctx = Date.now() - tc;
  const modules = {};
  await Promise.all(STAGES.map(async st => { const s0 = Date.now(); try { modules[st] = await runStage(st, ctx); } catch (e) { modules[st] = { module: st, ok: false, error: e.message }; } if (timing) timing[st] = Date.now() - s0; }));
  // the valuation stage's own phases (choosing peers, reading each peer's figures) are reported separately
  const pf = modules.valuation && modules.valuation.data && modules.valuation.data.peer_fetch;
  if (timing && pf && pf.timing) { timing.val_target = pf.timing.target_ms; timing.val_pick_peers = pf.timing.pick_ms; timing.val_peer_figures = pf.timing.peers_ms; timing.val_peer_mix = pf.timing.mix_ms; }
  return modules;
}

function validMemo(m) { return m && typeof m === 'object' && m.schema && /^analyst-tools-memo\//.test(m.schema) && m.entity && m.target && m.model && Array.isArray(m.numbers); }

async function render(res, format, memo, settingsIn, prior) {
  if (!FORMATS[format]) throw new ApiError(400, 'bad_format', 'format must be one of ' + Object.keys(FORMATS).join(', '));
  if (!validMemo(memo)) throw new ApiError(400, 'bad_memo', 'Body must contain "memo" (the object returned by stage=assemble).');
  const [ctype, ext] = FORMATS[format];
  const name = `${memo.entity.ticker}_${memo.depth}_memo_${memo.as_of}`;
  if (format === 'json') return sendFile(res, Buffer.from(JSON.stringify(memo)), ctype, `${name}.json`);
  if (format === 'snapshot') return sendFile(res, Buffer.from(JSON.stringify(memo.snapshot, null, 1)), ctype, `${memo.entity.ticker}_${memo.as_of}.snapshot.json`);
  const settings = sanitizeSettings(settingsIn);
  if (prior && prior.snapshot) prior = prior.snapshot;
  if (format === 'xlsx') { const { renderXlsx } = require('../lib/memo/render-xlsx'); return sendFile(res, await renderXlsx(memo, settings), ctype, `${name}.${ext}`); }
  const D = require('../lib/memo/docmodel');
  const full = sector.injectDoc(D.build(memo, settings, { prior: prior || null }), memo);
  const appx = /^appendix/.test(format), fmtBase = appx ? format.slice(8) : format;
  const model = D.part(full, appx ? 'appendices' : 'main'); // main memo = everything before the main_end mark; the verification log and peer appendix are the Appendices file
  if (format === 'summarypdf') { const { renderPdf } = require('../lib/memo/render-pdf'); const r = await renderPdf(model, memo, settings, { summaryOnly: true }); res.setHeader('X-Page-Count', String(r.pages)); return sendFile(res, Buffer.from(r.bytes), ctype, `${name}.${ext}`); }
  if (fmtBase === 'pdf') { const { renderPdf } = require('../lib/memo/render-pdf'); const r = await renderPdf(model, memo, settings); res.setHeader('X-Page-Count', String(r.pages)); return sendFile(res, Buffer.from(r.bytes), ctype, `${name}.${ext}`); }
  if (fmtBase === 'html') { const { renderHtml } = require('../lib/memo/render-html'); return sendFile(res, Buffer.from(renderHtml(model, memo, settings)), ctype, `${name}.${ext}`); }
  const { renderDocx } = require('../lib/memo/render-docx');
  return sendFile(res, await renderDocx(model, memo, settings), ctype, `${name}.${ext}`);
}

module.exports = wrap(async (req, res) => {
  const p = q(req);
  if (p.info === 'providers') return sendJson(res, 200, { ok: true, default: process.env.DATA_PROVIDER || 'edgar', providers: listProviders(), note: 'Only "edgar" is implemented and tested. factset, capiq and bloomberg are documented stubs: NOT implemented, NOT tested.', disclaimer: DISCLAIMER }, 300);
  if (p.info === 'version') return sendJson(res, 200, { ok: true, version: VERSION, stages: STAGES, depths: Object.keys(DEPTH), formats: Object.keys(FORMATS), sectors: ['auto', 'bank', 'reit', 'software', 'generic'], disclaimer: DISCLAIMER }, 300);
  const stage = p.stage ? String(p.stage).toLowerCase() : null;
  const format = p.format ? String(p.format).toLowerCase() : null;
  const post = req.method === 'POST';

  if (stage && STAGES.includes(stage)) {
    const b = post ? await body(req) : {};
    const ticker = tickerOf(b.ticker || p.ticker), depth = depthOf(b.depth || p.depth);
    let ctx;
    try { ctx = await ctxWithin(() => makeCtx({ ticker, depth, peers: peersOf(b.peers || p.peers), exclude: peersOf(b.exclude || p.exclude), include: peersOf(b.include || p.include), nm: b.nm || p.nm || null, provider: p.provider })); } catch (e) { if (e && e.code === 'provider_not_implemented') throw new ApiError(501, e.code, e.message); throw e; }
    let out;
    const s0 = Date.now();
    try { out = await runStage(stage, ctx); } catch (e) { if (e instanceof ApiError) throw e; out = { module: stage, ok: false, error: e.message, counts: { verified: 0, total: 0, notfound: 0 }, numbers: [], checks: [], gaps: [], sources: [] }; }
    const pf = out && out.data && out.data.peer_fetch, st = { [stage]: Date.now() - s0 };
    if (pf && pf.timing) Object.assign(st, { val_target: pf.timing.target_ms, val_pick_peers: pf.timing.pick_ms, val_peer_figures: pf.timing.peers_ms, val_peer_mix: pf.timing.mix_ms });
    res.setHeader('Server-Timing', serverTiming(st));
    return sendJson(res, 200, { ...out, ticker, depth, disclaimer: DISCLAIMER });
  }
  if (stage === 'assemble') {
    if (!post) throw new ApiError(405, 'post_required', 'stage=assemble requires POST with {ticker, depth, modules, assumptions}.');
    const b = await body(req);
    if (!b.modules || typeof b.modules !== 'object') throw new ApiError(400, 'no_modules', 'Body must include "modules".');
    const tk = tickerOf(b.ticker), sc = sectorOf(b.sector || p.sector);
    delete b.modules.sector;
    await addSector(b.modules, tk, sc);
    const memo = assemble({ modules: b.modules, depth: depthOf(b.depth), assumptions: b.assumptions, ticker: tk });
    memo.ai = await aiNarrative.generate(memo);
    return sendJson(res, 200, { ok: true, memo, disclaimer: DISCLAIMER });
  }
  if (stage === 'diff') {
    if (!post) throw new ApiError(405, 'post_required', 'stage=diff requires POST with {memo, prior}.');
    const b = await body(req);
    const cur = b.memo && b.memo.snapshot ? b.memo.snapshot : b.snapshot;
    const prior = b.prior && b.prior.snapshot ? b.prior.snapshot : b.prior;
    if (!cur) throw new ApiError(400, 'no_memo', 'Body must include "memo" (or "snapshot") and "prior".');
    return sendJson(res, 200, { ok: true, diff: diffSnapshots(prior, cur), disclaimer: DISCLAIMER });
  }
  if (stage) throw new ApiError(400, 'bad_stage', `stage must be one of ${STAGES.join(', ')}, assemble, diff`);

  if (format && post) {
    const b = await body(req);
    return render(res, format, b.memo, b.settings, b.prior);
  }
  if (p.ticker) {
    // one-shot: run every stage server-side (use for share links / curl / API clients)
    const ticker = tickerOf(p.ticker), depth = depthOf(p.depth), fmt = (format || 'json').toLowerCase();
    const timing = {}, ta = Date.now();
    const modules = await runAllStages(ticker, depth, peersOf(p.peers), p.provider, peersOf(p.exclude), peersOf(p.include), p.nm || null, timing);
    await addSector(modules, ticker, sectorOf(p.sector));
    const memo = assemble({ modules, depth, assumptions: assumptionsFromQuery(p), ticker });
    timing.assemble = Date.now() - ta - Math.max(...STAGES.map(k => timing[k] || 0)) - (timing.ctx || 0);
    memo.ai = await aiNarrative.generate(memo);
    timing.total_before_render = Date.now() - ta;
    res.setHeader('Server-Timing', serverTiming(timing));
    if (fmt === 'summary') {
      const qs = new URLSearchParams({ ticker, depth }); if (p.peers) qs.set('peers', peersOf(p.peers)); for (const k of ['probs', 'wacc', 'tg', 'growth', 'bear_growth', 'bear_wacc', 'bear_tg', 'bull_growth', 'bull_wacc', 'bull_tg', 'margin', 'threshold', 'sector', 'firm', 'accent', 'template', 'analyst']) if (p[k] != null && p[k] !== '') qs.set(k, p[k]);
      const dl = f => `${baseUrl(req)}/api/memo?${qs}&format=${f}`;
      const t = memo.target, E = memo.entity;
      return sendJson(res, 200, {
        ok: true, ticker, depth, as_of: memo.as_of, company: { name: E.name, cik: E.cik, industry: E.industry },
        key_figures: { price: t.price, market_cap_usd_m: t.mcap, enterprise_value_usd_m: t.ev, revenue_ltm_usd_m: t.revenue, ev_to_ebitda: t.ev_ebitda, pe: t.pe, weighted_dcf_per_share: memo.model.available ? memo.model.weighted : null, dcf_unavailable_reason: memo.model.available ? null : memo.model.reason },
        valuation_call: memo.call, summary: memo.summary, verification: memo.verification, data_gaps: memo.gaps, sector: memo.sector, warnings: memo.warnings,
        download_urls: { pdf: dl('pdf'), docx: dl('docx'), xlsx: dl('xlsx'), snapshot_json: dl('snapshot') },
        how_to_use: 'Give the user the download_urls (each regenerates the memo from live data when opened; do not fetch them yourself). Report data_gaps and verification honestly. Summary text is rule-based/templated, not analyst judgement.',
        disclaimer: DISCLAIMER });
    }
    const settings = { firm: p.firm, accent: p.accent ? '#' + String(p.accent).replace('#', '') : undefined, analyst: p.analyst, template: p.template };
    return render(res, fmt, memo, settings, null);
  }
  throw new ApiError(400, 'missing_params', 'Use ?stage=<module>&ticker=AAPL&depth=quick|standard|deep, or POST ?format=docx|pdf|xlsx, or GET ?ticker=AAPL&format=pdf. See /docs.');
});
module.exports.serverTiming = serverTiming;
