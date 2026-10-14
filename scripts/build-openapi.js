// Builds public/openapi/<tool>.json and public/openapi/all.json. Run: node scripts/build-openapi.js [baseUrl]
const fs = require('fs'), path = require('path');
const URL_ = process.argv[2] || process.env.SITE_URL || 'https://analyst-tools.vercel.app';
const NOTE = 'Not investment advice; for educational/informational use; data from SEC EDGAR/public feeds may be delayed or incomplete.';
const out = path.join(__dirname, '../public/openapi');
fs.mkdirSync(out, { recursive: true });

const err = { description: 'Error', content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
const components = {
  schemas: {
    Error: { type: 'object', properties: { ok: { type: 'boolean', enum: [false] }, error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } }, disclaimer: { type: 'string' } } },
    Source: { type: 'object', description: 'Where a figure came from (SEC filing form/date/accession or price feed).', properties: { item: { type: 'string' }, period_end: { type: 'string' }, form: { type: 'string' }, filed: { type: 'string' }, accession: { type: 'string' }, basis: { type: 'string' }, as_of: { type: 'string' }, source: { type: 'string' } } },
  },
};
const mk = (title, desc, paths, extraSchemas) => ({
  openapi: '3.1.0',
  info: { title, version: '1.0.0', description: desc + ' ' + NOTE },
  servers: [{ url: URL_ }],
  paths,
  components: { schemas: { ...components.schemas, ...(extraSchemas || {}) } },
});
const R = (code, desc, schema) => ({ [code]: { description: desc, content: { 'application/json': { schema } } }, default: err });
const num = { type: ['number', 'null'] };
const specs = {};

// ---------- Tool 1: comps ----------
const company = {
  type: 'object',
  description: 'One company row. USD millions unless noted. Any metric that could not be computed from real data is null with the reason in not_available.',
  properties: {
    ticker: { type: 'string' }, name: { type: 'string' }, role: { type: 'string', enum: ['target', 'peer'] }, sic: { type: 'string' }, industry: { type: 'string' },
    price: num, price_as_of: { type: ['string', 'null'] }, shares_outstanding_m: num, market_cap_usd_m: num, cash_usd_m: num, debt_usd_m: num, preferred_usd_m: num, minority_interest_usd_m: num, enterprise_value_usd_m: num,
    revenue_ltm_usd_m: num, operating_income_ltm_usd_m: num, ebitda_ltm_usd_m: num, net_income_ltm_usd_m: num, diluted_eps_ltm: num,
    ev_to_ebitda: num, pe_ratio: num, ev_to_revenue: num, revenue_growth_yoy_pct: num, revenue_growth_basis: { type: ['string', 'null'] }, ebitda_margin_pct: num, operating_margin_pct: num, net_margin_pct: num,
    sources: { type: 'array', items: { $ref: '#/components/schemas/Source' }, description: 'Fiscal period / filing each figure came from.' },
    not_available: { type: 'object', additionalProperties: { type: 'string' }, description: 'Reason a field is null.' },
    caveats: { type: 'array', items: { type: 'string' } },
  },
};
const stat = { type: 'object', properties: { n: { type: 'integer' }, mean: num, median: num, high: num, low: num } };
specs.comps = mk('Comps Table Builder', 'Builds a comparable-company table (price, market cap, EV, EV/EBITDA, P/E, EV/Revenue, growth, margins) from SEC EDGAR XBRL and a free price feed, with peer summary stats and an Excel export link.', {
  '/api/comps': {
    get: {
      operationId: 'getCompsTable',
      summary: 'Comparable companies table for a ticker',
      description: 'Returns target + peers with valuation multiples, margins, growth, per-figure filing sources, peer mean/median/high/low, and excel_download_url. Peers auto-picked by SIC code/size if "peers" is omitted. Never invents data: unavailable values are null with a reason.',
      parameters: [
        { name: 'ticker', in: 'query', required: true, description: 'Target US ticker, e.g. AAPL', schema: { type: 'string' } },
        { name: 'peers', in: 'query', required: false, description: 'Optional comma-separated peer tickers (max 10), e.g. MSFT,GOOGL,META. Strongly recommended: choose genuinely comparable companies.', schema: { type: 'string' } },
        { name: 'max_peers', in: 'query', required: false, description: 'Number of auto-picked peers (1-8, default 6). Ignored if peers is given.', schema: { type: 'integer', minimum: 1, maximum: 8, default: 6 } },
      ],
      responses: R('200', 'Comps result', {
        type: 'object',
        properties: {
          ok: { type: 'boolean' }, as_of: { type: 'string' }, target: { $ref: '#/components/schemas/Company' }, peers: { type: 'array', items: { $ref: '#/components/schemas/Company' } },
          skipped_peers: { type: 'array', items: { type: 'object', properties: { ticker: { type: 'string' }, reason: { type: 'string' } } } },
          summary_stats_peers_only: { type: 'object', additionalProperties: { $ref: '#/components/schemas/Stat' }, description: 'Keys: ev_to_ebitda, pe_ratio, ev_to_revenue, revenue_growth_yoy_pct, ebitda_margin_pct, operating_margin_pct, net_margin_pct' },
          target_vs_peer_median: { type: 'object', additionalProperties: true },
          methodology: { type: 'object', additionalProperties: { type: 'string' } }, notes: { type: 'array', items: { type: 'string' } },
          excel_download_url: { type: 'string', description: 'Give this link to the user to download the formatted .xlsx. Do not fetch it yourself.' },
          disclaimer: { type: 'string' },
        },
      }),
    },
  },
}, { Company: company, Stat: stat });

fs.writeFileSync(path.join(out, 'comps.json'), JSON.stringify(specs.comps));

// ---------- optional later tools (loaded if present) ----------
for (const t of ['digest', 'tearsheet', 'portfolio', 'memo']) {
  const f = path.join(__dirname, 'spec-' + t + '.js');
  if (fs.existsSync(f)) { specs[t] = require(f)({ mk, R, num, err, URL_ }); fs.writeFileSync(path.join(out, t + '.json'), JSON.stringify(specs[t]) + '\n'); }
}

console.log('specs:', Object.keys(specs).join(','), '->', URL_);
