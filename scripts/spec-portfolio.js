module.exports = ({ mk, R, num }) => {
  const holding = { type: 'object', required: ['ticker'], properties: {
    ticker: { type: 'string', description: 'US-listed ticker, e.g. AAPL, VOO' },
    shares: { type: 'number', description: 'Number of shares. Use shares for ALL holdings or weight for ALL holdings.' },
    weight: { type: 'number', description: 'Portfolio weight in percent (or fraction); normalized to 100%. Use instead of shares.' },
    cost_basis: { type: 'number', description: 'Optional average cost per share in USD (needs shares to compute unrealized gain).' },
    expense_ratio: { type: 'number', description: 'Optional annual expense ratio in PERCENT as provided by the user (0.09 = 0.09%). Never guess; omit if the user did not give it.' },
    sector: { type: 'string', description: 'Optional sector/asset-class label from the user; overrides the SEC SIC classification.' } } };
  const bucket = { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, weight_pct: num, tickers: { type: 'array', items: { type: 'string' } } } } };
  const per = { type: 'object', properties: { start_date: { type: ['string', 'null'] }, end_date: { type: 'string' }, portfolio_pct: num, benchmark_pct: num, active_pct: num, coverage_weight_pct: num, excluded_for_short_history: { type: 'array', items: { type: 'string' } }, reason: { type: 'string' } } };
  const result = { type: 'object', properties: {
    ok: { type: 'boolean' }, as_of: { type: 'string' }, summary: { type: 'string', description: 'Deterministic plain-English summary built from the numbers below.' },
    benchmark: { type: 'object', additionalProperties: true }, input: { type: 'object', additionalProperties: true },
    holdings: { type: 'array', items: { type: 'object', additionalProperties: true, description: 'ticker, name, weight_pct, asset_class, sector, sector_source, price, market_value_usd, unrealized gain, expense_ratio_pct' } },
    skipped_holdings: { type: 'array', items: { type: 'object', properties: { ticker: { type: 'string' }, reason: { type: 'string' } } } },
    allocation: { type: 'object', properties: { by_holding: { type: 'array', items: { type: 'object', additionalProperties: true } }, by_asset_class: bucket, by_sector: bucket, by_sic_division: bucket, note: { type: 'string' } } },
    concentration: { type: 'object', additionalProperties: true, description: 'top1_pct, top5_pct, hhi, effective_number_of_holdings, hhi_label' },
    performance: { type: 'object', properties: { method: { type: 'string', description: 'Weights assumption: state this to the user.' }, periods: { type: 'object', properties: { '1m': per, '3m': per, ytd: per, '1y': per } }, by_holding_pct: { type: 'array', items: { type: 'object', additionalProperties: true } } } },
    fees: { type: 'object', additionalProperties: true, description: 'weighted_expense_ratio_pct, annual_cost_usd, weight_with_expense_ratio_pct, holdings_without_expense_ratio (user-provided ratios only)' },
    notes: { type: 'array', items: { type: 'string' } },
    excel_download_url: { type: 'string', description: 'Give this link to the user to download the formatted .xlsx. Do not fetch it yourself.' },
    disclaimer: { type: 'string' } } };
  return mk('Portfolio Review Builder', 'Reviews a portfolio of US-listed holdings: allocation (holding, asset class, sector via SEC SIC or user mapping), performance vs a benchmark (1m/3m/YTD/1y, constant current weights), fees from user-provided expense ratios only, concentration (top-1/top-5/HHI), a deterministic summary and an Excel export link.', {
    '/api/portfolio': {
      post: {
        operationId: 'reviewPortfolio',
        summary: 'Review a portfolio from JSON holdings or pasted CSV',
        description: 'Send holdings as JSON (ticker + shares OR weight, optional cost_basis, expense_ratio, sector) or paste CSV text in "csv" (header: ticker,shares,weight,cost_basis,expense_ratio,sector; or just ticker,shares lines). Max 30 holdings. Benchmark defaults to SPY. Unknown values are null with a reason; expense ratios are never guessed.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', properties: {
          holdings: { type: 'array', items: { $ref: '#/components/schemas/Holding' }, description: 'Holdings list (use this OR csv).' },
          csv: { type: 'string', description: 'Pasted CSV/TSV text, one holding per line.' },
          benchmark: { type: 'string', default: 'SPY', description: 'Benchmark ticker (any ETF/stock on the free price feed), default SPY.' },
          sector_map: { type: 'object', additionalProperties: { type: 'string' }, description: 'Optional {"TICKER":"Sector"} mapping for ETFs/unclassified securities.' } } } } } },
        responses: R('200', 'Portfolio review', { $ref: '#/components/schemas/PortfolioReview' }),
      },
      get: {
        operationId: 'reviewPortfolioGet',
        summary: 'Review a portfolio from compact query parameters',
        description: 'Same result as the POST. holdings is a comma list of TICKER:shares[:cost_basis[:expense_ratio]] e.g. AAPL:50:150,VOO:25::0.03 (blank fields allowed). With units=weights the number after the ticker is a percentage weight. Alternatively pass csv text. Add format=xlsx to download the Excel workbook instead of JSON.',
        parameters: [
          { name: 'holdings', in: 'query', required: false, description: 'e.g. AAPL:50:150,MSFT:30,VOO:25::0.03', schema: { type: 'string' } },
          { name: 'csv', in: 'query', required: false, description: 'URL-encoded CSV text (alternative to holdings).', schema: { type: 'string' } },
          { name: 'units', in: 'query', required: false, description: '"shares" (default) or "weights" (percent).', schema: { type: 'string', enum: ['shares', 'weights'], default: 'shares' } },
          { name: 'benchmark', in: 'query', required: false, schema: { type: 'string', default: 'SPY' } },
          { name: 'sector_map', in: 'query', required: false, description: 'JSON object text {"VOO":"US large cap"}', schema: { type: 'string' } },
        ],
        responses: R('200', 'Portfolio review', { $ref: '#/components/schemas/PortfolioReview' }),
      },
    },
  }, { Holding: holding, PortfolioReview: result });
};
