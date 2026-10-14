module.exports = ({ mk, R, num }) => {
  const yr = { type: 'object', properties: { fiscal_year_end: { type: 'string' }, fiscal_year: { type: 'integer' }, revenue_usd_m: num, operating_income_usd_m: num, da_usd_m: num, ebitda_usd_m: num, net_income_usd_m: num, diluted_eps: num, operating_margin_pct: num, ebitda_margin_pct: num, net_margin_pct: num, source: { type: ['object', 'null'], additionalProperties: true, description: '10-K form/filed/accession and XBRL tags used' } } };
  const td = {
    type: 'object',
    properties: {
      ok: { type: 'boolean' },
      pdf_download_url: { type: 'string', description: 'Give this link to the user: it opens the one-page PDF tear sheet. Do not try to fetch the PDF yourself.' },
      how_to_use: { type: 'string' },
      company: { type: 'object', additionalProperties: true, description: 'name, ticker, cik, sic, industry, fiscal_year_end' },
      business_description: { type: 'object', properties: { text: { type: 'string' }, source: { type: 'string' }, url: { type: 'string' }, fallback: { type: 'boolean', description: 'true = Item 1 excerpt unavailable, only the SIC description is given' } } },
      key_financials_annual: { type: 'object', properties: { years: { type: 'array', items: yr }, revenue_cagr_pct: num, not_available: { type: 'object', additionalProperties: { type: 'string' } }, units: { type: 'string' } } },
      valuation: { type: 'object', additionalProperties: true, description: 'price, market cap, EV, EV/EBITDA, P/E, EV/Revenue (LTM), LTM figures, margins, growth, cash, debt, sources, not_available reasons' },
      price_chart_1y: { type: 'object', additionalProperties: true, description: 'summary of the 1y price series (return, 52w high/low); daily points omitted unless points=1' },
      recent_sec_filings: { type: 'array', items: { type: 'object', properties: { form: { type: 'string' }, filed: { type: 'string' }, period: { type: ['string', 'null'] }, description: { type: 'string' }, url: { type: 'string' } } } },
      recent_news: { type: 'object', properties: { items: { type: 'array', items: { type: 'object', properties: { title: { type: 'string' }, source: { type: ['string', 'null'] }, published: { type: ['string', 'null'] }, url: { type: 'string' } } } }, source: { type: 'string' }, reason: { type: 'string' } } },
      disclaimer: { type: 'string' },
    },
  };
  return mk('One-Pager Tear Sheet', 'Returns the data behind a one-page company tear sheet (business description, multi-year financials, valuation multiples, 1-year price summary, recent SEC filings and news headlines) from SEC EDGAR XBRL and free public feeds, plus a link to the PDF.', {
    '/api/tearsheet': {
      get: {
        operationId: 'getTearsheet',
        summary: 'Tear sheet data and PDF link for a US-listed ticker',
        description: 'Always call with format=json. Returns structured data and pdf_download_url (a link to the one-page PDF for the user). Values that cannot be computed from real data are null/n/a with a reason.',
        parameters: [
          { name: 'ticker', in: 'query', required: true, description: 'US ticker, e.g. AAPL', schema: { type: 'string' } },
          { name: 'format', in: 'query', required: true, description: 'Must be "json" for this Action (the PDF is delivered via pdf_download_url).', schema: { type: 'string', enum: ['json'], default: 'json' } },
        ],
        responses: R('200', 'Tear sheet data', { $ref: '#/components/schemas/TearsheetData' }),
      },
    },
  }, { TearsheetData: td });
};
