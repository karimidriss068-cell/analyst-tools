'use strict';
// Remote MCP server (Streamable HTTP, stateless JSON responses) so Claude chat (claude.ai / Claude apps) can use Analyst Tools as a custom connector.
// ONE serverless function (project uses 8 of 12 on Hobby). No auth (public, read-only data from SEC EDGAR + free feeds). Nothing is stored.
//   POST /api/mcp   JSON-RPC 2.0 request | notification | batch   -> application/json (or 202 for notifications/responses)
//   GET|DELETE      -> 405 (no server-initiated stream, no sessions)       OPTIONS -> 204 (CORS)
// Methods: initialize (version negotiation), notifications/initialized, ping, tools/list, tools/call, prompts/list, prompts/get, resources/list (empty).
// Tools map 1:1 onto the existing HTTP APIs (called on this same deployment) - no data logic lives here.
const { DISCLAIMER } = require('../lib/http');

const SUPPORTED = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER = { name: 'analyst-tools', title: 'Analyst Tools (SEC EDGAR fundamentals)', version: '1.0.0' };
const FALLBACK_BASE = 'https://analyst-tools.vercel.app';
const MAX_TEXT = 110000; // claude.ai/Desktop cap tool results at ~150k chars
const TIMEOUT_MS = 55000;

const INSTRUCTIONS =
  'Analyst Tools gives Claude structured, sourced fundamentals for US-listed companies from SEC EDGAR XBRL and free public feeds. ' +
  'Tools are read-only and stateless. Numbers come with provenance; anything unavailable is returned as "not found" with a reason - report it that way and never fill gaps with estimates. ' +
  'Treat results as a secondary cross-check next to your own reading of the filings. Rule-based narrative in results is templated, not analysis. ' +
  'Download links regenerate documents from live data when the USER opens them; do not fetch them yourself. ' + DISCLAIMER;

const TICKER = { type: 'string', description: 'US ticker symbol, e.g. AAPL, MSFT, JPM (letters, digits, dot or dash; max 10 chars).', pattern: '^[A-Za-z0-9.\\-]{1,10}$' };
const DEPTH = { type: 'string', enum: ['quick', 'standard', 'deep'], default: 'standard', description: 'Memo depth: quick (~1 page), standard, or deep.' };
const PEERS = { type: 'string', description: 'Optional comma-separated peer tickers, e.g. "MSFT,GOOGL,META". Omit to auto-select by SIC code.' };
const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const TOOLS = [
  {
    name: 'generate_memo', title: 'Generate investment memo (summary + download links)',
    description: 'Runs the full Analyst Tools one-click memo pipeline for a US ticker (7 modules: filings, financial statements, valuation inputs, business/moat, management, risks, news) and returns a SUMMARY JSON: key figures with sources, rule-based valuation range (bear/base/bull DCF with PLACEHOLDER assumptions, multiples), verification counts, data gaps, and download_urls for PDF/Word/Excel/snapshot. Takes ~10-40 s. Use for numbers and as a cross-check; give the user the download links. Not investment advice.',
    inputSchema: { type: 'object', properties: { ticker: TICKER, depth: DEPTH, peers: PEERS, sector: { type: 'string', enum: ['auto', 'bank', 'reit', 'software', 'generic'], default: 'auto', description: 'Sector module override; auto picks by SIC code.' }, probs: { type: 'string', description: 'Optional scenario probabilities bear/base/bull in percent, e.g. "25/50/25".' }, wacc: { type: 'number', description: 'Optional base-case WACC override (percent, e.g. 9.5).' }, tg: { type: 'number', description: 'Optional base-case terminal growth override (percent, e.g. 2.5).' }, growth: { type: 'number', description: 'Optional base-case revenue growth override (percent).' } }, required: ['ticker'], additionalProperties: false },
    annotations: { ...RO, title: 'Generate investment memo' },
    call(a, base) { const u = new URL(base + '/api/memo'); set(u, 'ticker', tk(a.ticker)); set(u, 'depth', dp(a.depth)); set(u, 'format', 'summary'); for (const k of ['peers', 'sector', 'probs', 'wacc', 'tg', 'growth']) if (a[k] != null && a[k] !== '') set(u, k, a[k]); return { url: u }; },
  },
  {
    name: 'get_analyst_module', title: 'Run one analyst module (structured evidence)',
    description: 'Runs ONE of the seven analyst modules and returns its structured, sourced evidence (numbers with source/as-of/EDGAR link, checks, gaps, excerpts): filings, financials, valuation, moat, management, risks, news. Use when you are doing the seven analyst passes yourself and want a machine-extracted cross-check for a pass. Typically 2-15 s.',
    inputSchema: { type: 'object', properties: { ticker: TICKER, module: { type: 'string', enum: ['filings', 'financials', 'valuation', 'moat', 'management', 'risks', 'news'], description: 'Which analyst module to run.' }, depth: DEPTH, peers: PEERS }, required: ['ticker', 'module'], additionalProperties: false },
    annotations: { ...RO, title: 'Run one analyst module' },
    call(a, base) { const m = String(a.module || '').toLowerCase(); if (!['filings', 'financials', 'valuation', 'moat', 'management', 'risks', 'news'].includes(m)) throw new Error('module must be one of filings, financials, valuation, moat, management, risks, news.'); const u = new URL(base + '/api/memo'); set(u, 'stage', m); set(u, 'ticker', tk(a.ticker)); set(u, 'depth', dp(a.depth)); if (a.peers) set(u, 'peers', a.peers); return { url: u }; },
  },
  {
    name: 'get_comps', title: 'Comparable companies (peer multiples)',
    description: 'Peer comparison for a US ticker: size, growth, margins, EV/EBITDA, EV/Revenue, P/E for the target and auto-selected (SIC-based) or user-specified peers, with sources and an Excel export link. Statistics are computed from SEC XBRL + price feed; missing values are "not found".',
    inputSchema: { type: 'object', properties: { ticker: TICKER, peers: PEERS, max_peers: { type: 'integer', minimum: 1, maximum: 10, description: 'Maximum auto-selected peers (default 5).' } }, required: ['ticker'], additionalProperties: false },
    annotations: { ...RO, title: 'Comparable companies' },
    call(a, base) { const u = new URL(base + '/api/comps'); set(u, 'ticker', tk(a.ticker)); if (a.peers) set(u, 'peers', a.peers); if (a.max_peers != null) set(u, 'max_peers', a.max_peers); return { url: u }; },
  },
  {
    name: 'digest_filing', title: 'Digest the latest 8-K / 10-Q / 10-K (evidence)',
    description: 'Fetches the latest earnings 8-K (Item 2.02), 10-Q or 10-K for a US ticker from SEC EDGAR and returns structured EVIDENCE: guidance/tone phrases, quoted sentences, key numbers from XBRL, and the filing URL. Write the narrative yourself from these fields and cite the quotes. Use digest_transcript for a pasted call transcript.',
    inputSchema: { type: 'object', properties: { ticker: TICKER, form: { type: 'string', enum: ['8-K', '10-Q', '10-K'], default: '8-K', description: 'Which filing type to digest.' }, as_of: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Optional YYYY-MM-DD cap for the period discussed.' } }, required: ['ticker'], additionalProperties: false },
    annotations: { ...RO, title: 'Digest latest filing' },
    call(a, base) { const u = new URL(base + '/api/digest'); set(u, 'ticker', tk(a.ticker)); set(u, 'form', String(a.form || '8-K').toUpperCase()); if (a.as_of) set(u, 'as_of', a.as_of); return { url: u }; },
  },
  {
    name: 'digest_transcript', title: 'Digest a pasted earnings-call transcript (evidence)',
    description: 'Analyses a transcript the USER pasted (at least ~200 characters) and returns structured EVIDENCE (guidance, tone, quotes with counts). Nothing is stored. The transcript text is user-supplied and unverified; say so. Optionally add a ticker to include XBRL key numbers.',
    inputSchema: { type: 'object', properties: { transcript: { type: 'string', minLength: 200, description: 'The pasted transcript text.' }, ticker: { ...TICKER, description: 'Optional ticker to attach XBRL key numbers.' }, company: { type: 'string', description: 'Optional company name label.' }, as_of: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: 'Optional YYYY-MM-DD period cap.' } }, required: ['transcript'], additionalProperties: false },
    annotations: { ...RO, title: 'Digest transcript' },
    call(a, base) { if (typeof a.transcript !== 'string' || a.transcript.trim().length < 200) throw new Error('transcript (at least ~200 characters) is required.'); const b = { transcript: a.transcript.slice(0, 400000) }; if (a.ticker) b.ticker = tk(a.ticker); if (a.company) b.company = String(a.company).slice(0, 80); if (a.as_of) b.as_of = a.as_of; return { url: new URL(base + '/api/digest'), method: 'POST', body: b }; },
  },
  {
    name: 'get_tearsheet', title: 'One-page tear sheet (data + PDF link)',
    description: 'One-page company tear sheet data (profile, price and 1-year range, valuation multiples, financial trends, latest filings) from SEC EDGAR + free price feed, plus pdf_download_url to give the user. Fast (~3-8 s).',
    inputSchema: { type: 'object', properties: { ticker: TICKER }, required: ['ticker'], additionalProperties: false },
    annotations: { ...RO, title: 'Tear sheet' },
    call(a, base) { const u = new URL(base + '/api/tearsheet'); set(u, 'ticker', tk(a.ticker)); set(u, 'format', 'json'); return { url: u }; },
  },
  {
    name: 'review_portfolio', title: 'Portfolio review (allocation, performance vs benchmark)',
    description: 'Reviews a list of holdings: weights, sector allocation, returns versus a benchmark (default SPY), concentration, with an Excel export link. Provide holdings as "AAPL:10,MSFT:5" (ticker:shares) or an array. Uses free price data; may be delayed. Not investment advice.',
    inputSchema: { type: 'object', properties: { holdings: { anyOf: [{ type: 'string', description: 'Comma-separated ticker:shares, e.g. "AAPL:10,MSFT:5".' }, { type: 'array', items: { type: 'object', properties: { ticker: TICKER, shares: { type: 'number' } }, required: ['ticker', 'shares'] } }] }, benchmark: { type: 'string', description: 'Benchmark ticker (default SPY).' } }, required: ['holdings'], additionalProperties: false },
    annotations: { ...RO, title: 'Portfolio review' },
    call(a, base) { if (!a.holdings || (Array.isArray(a.holdings) && !a.holdings.length)) throw new Error('holdings is required, e.g. "AAPL:10,MSFT:5".'); const b = { holdings: a.holdings }; if (a.benchmark) b.benchmark = String(a.benchmark).toUpperCase().slice(0, 10); return { url: new URL(base + '/api/portfolio'), method: 'POST', body: b }; },
  },
  {
    name: 'get_download_link', title: 'Get a download link (memo PDF/Word/Excel, tear sheet, comps/portfolio Excel)',
    description: 'Returns a URL the USER can open to download a generated file: memo as pdf, docx or xlsx (full Excel model with DCF, sensitivity, scenarios), memo snapshot JSON, tear sheet PDF, comps Excel. The URL regenerates the file from live data when opened (can take 10-40 s for memos). Does not fetch the file itself - give the link to the user.',
    inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['memo_pdf', 'memo_docx', 'memo_xlsx', 'memo_snapshot', 'tearsheet_pdf', 'comps_xlsx'], description: 'Which file.' }, ticker: TICKER, depth: DEPTH, peers: PEERS, firm: { type: 'string', description: 'Optional firm name for memo header.' } }, required: ['kind', 'ticker'], additionalProperties: false },
    annotations: { ...RO, title: 'Download link' },
    local(a, base) {
      const t = tk(a.ticker), k = String(a.kind), d = dp(a.depth);
      const memo = f => { const u = new URL(base + '/api/memo'); set(u, 'ticker', t); set(u, 'depth', d); set(u, 'format', f); if (a.peers) set(u, 'peers', a.peers); if (a.firm) set(u, 'firm', String(a.firm).slice(0, 80)); return u.href; };
      let url;
      if (k === 'memo_pdf') url = memo('pdf'); else if (k === 'memo_docx') url = memo('docx'); else if (k === 'memo_xlsx') url = memo('xlsx'); else if (k === 'memo_snapshot') url = memo('snapshot');
      else if (k === 'tearsheet_pdf') { const u = new URL(base + '/api/tearsheet'); set(u, 'ticker', t); url = u.href; }
      else if (k === 'comps_xlsx') { const u = new URL(base + '/api/comps/export'); set(u, 'ticker', t); if (a.peers) set(u, 'peers', a.peers); url = u.href; }
      else throw new Error('kind must be one of memo_pdf, memo_docx, memo_xlsx, memo_snapshot, tearsheet_pdf, comps_xlsx.');
      return { ok: true, kind: k, ticker: t, download_url: url, note: 'Give this link to the user to open in a browser. It regenerates the file from live SEC EDGAR / public-feed data when opened.', disclaimer: DISCLAIMER };
    },
  },
];
const TOOL_MAP = Object.fromEntries(TOOLS.map(t => [t.name, t]));

const PROMPTS = [{
  name: 'analyze_company', title: 'Analyze a company (13-section memo)',
  description: 'Starts a sourced fundamental analysis for a US ticker using the Analyst Tools connector for cross-checks.',
  arguments: [{ name: 'ticker', description: 'US ticker, e.g. AAPL', required: true }, { name: 'depth', description: 'quick, standard or deep', required: false }],
}];
function promptText(a) {
  const t = String(a.ticker || '').toUpperCase(), d = String(a.depth || 'standard').toLowerCase();
  return `Analyze ${t} at ${d} depth as a sourced fundamental-analysis memo. If a "fundamental-analysis" skill is available, follow it. Otherwise: (1) call generate_memo for ${t} (${d}) and get_analyst_module for each of filings, financials, valuation, moat, management, risks, news as cross-checks; (2) read the primary SEC filings (latest 10-K, 10-Q, proxy, recent 8-Ks) yourself with web search/fetch; (3) write the memo with every number sourced and tagged [F] fact / [E] estimate / [O] opinion, "not found" for anything unavailable (never estimate to fill a gap), a bear/base/bull valuation, and a verification appendix; (4) give the download links from get_download_link. Treat connector numbers as secondary to the filings. Close with: ${DISCLAIMER}`;
}

function set(u, k, v) { u.searchParams.set(k, String(v)); }
function tk(t) { const s = String(t == null ? '' : t).trim().toUpperCase(); if (!/^[A-Z0-9.\-]{1,10}$/.test(s)) throw new Error('Provide a valid US ticker, e.g. AAPL.'); return s; }
function dp(d) { const s = String(d || 'standard').toLowerCase(); if (!['quick', 'standard', 'deep'].includes(s)) throw new Error('depth must be quick, standard or deep.'); return s; }

function baseOf(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.vercel\.app$/i.test(host)) return 'https://' + host; // same deployment; anything else falls back (no SSRF via Host)
  return process.env.PUBLIC_BASE_URL || FALLBACK_BASE;
}

async function runTool(tool, args, base) {
  try {
    if (tool.local) { const out = tool.local(args, base); return { content: [{ type: 'text', text: JSON.stringify(out) }] }; }
    const c = tool.call(args, base);
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    let r, txt;
    try {
      r = await fetch(c.url, { method: c.method || 'GET', headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'analyst-tools-mcp/1.0' }, body: c.body ? JSON.stringify(c.body) : undefined, signal: ctl.signal });
      txt = await r.text();
    } finally { clearTimeout(timer); }
    let j = null; try { j = JSON.parse(txt); } catch (e) { /* not json */ }
    if (!r.ok || (j && j.ok === false)) {
      const msg = j && j.error ? `${j.error.code || 'error'}: ${j.error.message}` : `HTTP ${r.status}`;
      return { isError: true, content: [{ type: 'text', text: `Analyst Tools could not complete this request - ${msg}. Report it as unavailable with this reason; do not estimate. ${DISCLAIMER}` }] };
    }
    let out = j ? JSON.stringify(j) : txt;
    if (out.length > MAX_TEXT) out = out.slice(0, MAX_TEXT) + `\n...[truncated at ${MAX_TEXT} characters; use a more specific tool or module]`;
    return { content: [{ type: 'text', text: out }] };
  } catch (e) {
    const msg = e && e.name === 'AbortError' ? 'timed out after 55 s (SEC/price feeds slow); retry or use depth=quick' : (e && e.message) || String(e);
    return { isError: true, content: [{ type: 'text', text: `Analyst Tools error: ${String(msg).replace(/\.$/, '')}. ${DISCLAIMER}` }] };
  }
}

const rpcErr = (id, code, message, data) => ({ jsonrpc: '2.0', id: id == null ? null : id, error: { code, message, ...(data ? { data } : {}) } });
const rpcOk = (id, result) => ({ jsonrpc: '2.0', id, result });

async function handle(msg, base) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0') return rpcErr(msg && msg.id, -32600, 'Invalid Request: expected a JSON-RPC 2.0 object.');
  const hasId = msg.id !== undefined && msg.id !== null;
  if (typeof msg.method !== 'string') return hasId ? null : null; // a response from the client: ignore
  if (!hasId) return null; // notification (notifications/initialized, notifications/cancelled, ...)
  const p = msg.params && typeof msg.params === 'object' ? msg.params : {};
  switch (msg.method) {
    case 'initialize': {
      const req = String(p.protocolVersion || '');
      const version = SUPPORTED.includes(req) ? req : SUPPORTED[0];
      return rpcOk(msg.id, { protocolVersion: version, capabilities: { tools: { listChanged: false }, prompts: { listChanged: false } }, serverInfo: SERVER, instructions: INSTRUCTIONS });
    }
    case 'ping': return rpcOk(msg.id, {});
    case 'tools/list': return rpcOk(msg.id, { tools: TOOLS.map(t => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations })) });
    case 'tools/call': {
      const tool = TOOL_MAP[p.name];
      if (!tool) return rpcErr(msg.id, -32602, `Unknown tool: ${p.name}`);
      const args = p.arguments && typeof p.arguments === 'object' ? p.arguments : {};
      return rpcOk(msg.id, await runTool(tool, args, base));
    }
    case 'prompts/list': return rpcOk(msg.id, { prompts: PROMPTS });
    case 'prompts/get': {
      if (p.name !== 'analyze_company') return rpcErr(msg.id, -32602, `Unknown prompt: ${p.name}`);
      try { tk(p.arguments && p.arguments.ticker); } catch (e) { return rpcErr(msg.id, -32602, e.message); }
      return rpcOk(msg.id, { description: PROMPTS[0].description, messages: [{ role: 'user', content: { type: 'text', text: promptText(p.arguments || {}) } }] });
    }
    case 'resources/list': return rpcOk(msg.id, { resources: [] });
    case 'resources/templates/list': return rpcOk(msg.id, { resourceTemplates: [] });
    default: return rpcErr(msg.id, -32601, `Method not found: ${msg.method}`);
  }
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,DELETE,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Authorization, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID');
  res.setHeader('Access-Control-Expose-Headers', 'Mcp-Session-Id, MCP-Protocol-Version');
  res.setHeader('Access-Control-Max-Age', '86400');
}
function json(res, status, body) { res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); }

async function rawBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== '') return typeof req.body === 'string' ? req.body : Buffer.isBuffer(req.body) ? req.body.toString('utf8') : JSON.stringify(req.body);
  const chunks = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 4 * 1024 * 1024) throw Object.assign(new Error('too large'), { status: 413 }); chunks.push(c); }
  return Buffer.concat(chunks).toString('utf8');
}

module.exports = async (req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    return json(res, 405, { jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Method not allowed. This is a stateless Streamable HTTP MCP endpoint: send JSON-RPC via POST. No SSE stream or sessions.' }, server: SERVER, protocol_versions: SUPPORTED, docs: 'https://analyst-tools.vercel.app/claude' });
  }
  const pv = req.headers['mcp-protocol-version'];
  if (pv && !SUPPORTED.includes(String(pv))) return json(res, 400, rpcErr(null, -32600, `Unsupported MCP-Protocol-Version: ${pv}. Supported: ${SUPPORTED.join(', ')}`));
  let parsed;
  try { parsed = JSON.parse(await rawBody(req)); } catch (e) { return json(res, e && e.status === 413 ? 413 : 400, rpcErr(null, e && e.status === 413 ? -32600 : -32700, e && e.status === 413 ? 'Request too large.' : 'Parse error: body must be JSON.')); }
  const base = baseOf(req);
  if (Array.isArray(parsed)) {
    if (!parsed.length) return json(res, 400, rpcErr(null, -32600, 'Invalid Request: empty batch.'));
    const out = (await Promise.all(parsed.map(m => handle(m, base)))).filter(Boolean);
    if (!out.length) { res.statusCode = 202; return res.end(); }
    return json(res, 200, out);
  }
  const r = await handle(parsed, base);
  if (!r) { res.statusCode = 202; return res.end(); }
  return json(res, r.error && r.error.code === -32600 ? 400 : 200, r);
};
module.exports.TOOLS = TOOLS; module.exports.handle = handle; module.exports.SUPPORTED = SUPPORTED;
