module.exports = ({ mk, R, num }) => {
  const memoSummary = {
    type: 'object',
    properties: {
      ok: { type: 'boolean' }, ticker: { type: 'string' }, depth: { type: 'string' }, as_of: { type: 'string' },
      company: { type: 'object', additionalProperties: true },
      key_figures: { type: 'object', additionalProperties: true, description: 'price, market cap, EV, LTM revenue, EV/EBITDA, P/E, weighted DCF per share (null with reason when unavailable, e.g. banks)' },
      valuation_call: { type: 'object', additionalProperties: true, description: 'Rule-based framework outcome (under/fair/over) vs the weighted DCF using PLACEHOLDER assumptions. Not a recommendation.' },
      summary: { type: 'object', additionalProperties: true, description: 'Rule-based thesis, call text ({CALL} placeholder) and biggest-risk sentence. Templated, not analyst judgement.' },
      verification: { type: 'object', additionalProperties: true, description: 'verified/sourced/unverified/notfound counts and definitions' },
      data_gaps: { type: 'array', items: { type: 'object', properties: { section: { type: 'string' }, text: { type: 'string' } } } },
      download_urls: { type: 'object', properties: { pdf: { type: 'string' }, docx: { type: 'string' }, xlsx: { type: 'string' }, snapshot_json: { type: 'string' } }, description: 'Give these links to the user. Do not fetch them.' },
      how_to_use: { type: 'string' }, disclaimer: { type: 'string' },
    },
  };
  // (the staged module API is documented on /docs, not in the Action spec)
  const _stageOut = { type: 'object', additionalProperties: true, description: 'One analyst module: {module,title,ok,ms,summary,counts{verified,total,notfound},data,numbers[],checks[],gaps[],sources[]}. Each number has source, as-of and status VERIFIED|SOURCED|UNVERIFIED|NOT_FOUND|MODEL|ASSUMPTION.' };
  const ticker = { name: 'ticker', in: 'query', required: true, description: 'US ticker, e.g. AAPL', schema: { type: 'string' } };
  const depth = { name: 'depth', in: 'query', required: false, schema: { type: 'string', enum: ['quick', 'standard', 'deep'], default: 'quick' }, description: 'quick = 1-page memo; standard ~12 pages; deep adds peers/risks/Form 4 detail.' };
  return mk('Investment Memo Builder', 'Deterministic (no LLM) investment-memo pipeline over SEC EDGAR XBRL: staged analyst modules, a rule-based summary with a verification log, and Word/PDF/Excel downloads. Narrative is templated; opinion sections are analyst-to-complete. Valuation uses PLACEHOLDER assumptions. Licensed-data providers are NOT implemented.', {
    '/api/memo': {
      get: {
        operationId: 'getMemoSummary',
        summary: 'Run the full memo pipeline and return a JSON summary + download links',
        description: 'Always call with format=summary. Takes about 10-40 seconds. Returns key figures, the rule-based summary, verification counts, every data gap, and download_urls for PDF/Word/Excel. Optional probs/wacc/tg/growth override the placeholder assumptions (percent numbers, probs as "25/50/25").',
        parameters: [ticker, depth,
          { name: 'format', in: 'query', required: true, schema: { type: 'string', enum: ['summary'], default: 'summary' }, description: 'Must be "summary" for this Action (files are delivered via download_urls).' },
          { name: 'peers', in: 'query', required: false, schema: { type: 'string' }, description: 'Comma-separated peer tickers for the multiples (recommended; auto-selection by SIC code is crude).' },
          { name: 'probs', in: 'query', required: false, schema: { type: 'string' }, description: 'Bear/base/bull probabilities in percent, e.g. 25/50/25 (must total 100).' },
          { name: 'wacc', in: 'query', required: false, schema: { type: 'number' }, description: 'Base-case WACC in percent (placeholder default 9).' },
          { name: 'tg', in: 'query', required: false, schema: { type: 'number' }, description: 'Base-case terminal growth in percent (placeholder default 2.5).' },
          { name: 'growth', in: 'query', required: false, schema: { type: 'number' }, description: 'Base-case growth for years 1-5 in percent.' }],
        responses: R('200', 'Memo summary', { $ref: '#/components/schemas/MemoSummary' }),
      },
    },
  }, { MemoSummary: memoSummary });
};
