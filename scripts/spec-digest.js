module.exports = ({ mk, R, num }) => {
  const ev = {
    type: 'object',
    properties: {
      ok: { type: 'boolean' }, mode: { type: 'string', enum: ['filing', 'transcript'] }, how_to_use: { type: 'string' },
      source: { type: 'object', description: 'What text was analysed (filing form/date/url or user transcript).', additionalProperties: true },
      word_count: { type: 'integer' },
      guidance: { type: 'object', description: 'Guidance-language sentences with cue (raise/lower/reiterate/narrow/withdraw/initiate/unspecified), numbers and metric tags. Cue = wording only.', properties: { items: { type: 'array', items: { type: 'object', properties: { cue: { type: 'string' }, quote: { type: 'string' }, numbers: { type: 'array', items: { type: 'string' } }, metrics: { type: 'array', items: { type: 'string' } }, section: { type: 'string' } } } }, candidate_sentences_found: { type: 'integer' }, cue_counts: { type: 'object', additionalProperties: { type: 'integer' } }, note: { type: 'string' } } },
      management_tone: { type: 'object', description: 'Lexicon-based tone: counts of positive/negative/uncertainty/litigious/constraining words, net_tone (-1..1), label, per-section scores, top words and example sentences.', additionalProperties: true },
      analyst_questions: { type: 'object', description: 'Transcript only: parsed analyst questions with topic tags and topic counts.', properties: { available: { type: 'boolean' }, reason: { type: 'string' }, question_count: { type: 'integer' }, questions: { type: 'array', items: { type: 'object', properties: { analyst: { type: ['string', 'null'] }, firm_or_descriptor: { type: ['string', 'null'] }, topics: { type: 'array', items: { type: 'string' } }, question_sentences: { type: 'array', items: { type: 'string' } }, excerpt: { type: 'string' } } } }, topic_counts: { type: 'array', items: { type: 'object', properties: { topic: { type: 'string' }, questions: { type: 'integer' } } } } } },
      key_numbers_xbrl: { type: 'object', description: 'Revenue, operating income, net income, diluted EPS, cash: latest quarter vs prior quarter and year-ago quarter from SEC XBRL, with QoQ/YoY %.', additionalProperties: true },
      limitations: { type: 'array', items: { type: 'string' } }, disclaimer: { type: 'string' },
    },
  };
  return mk('Earnings Call & Filing Digest', 'Returns structured evidence (guidance quotes, tone counts, analyst questions, XBRL key numbers) from a pasted call transcript or the latest SEC filing, for an LLM to summarize.', {
    '/api/digest': {
      get: {
        operationId: 'digestLatestFiling',
        summary: 'Digest the latest 8-K earnings release, 10-Q or 10-K for a ticker',
        description: 'Fetches the latest filing text from SEC EDGAR and returns guidance quotes, tone counts and XBRL quarter-over-quarter / year-over-year key numbers. No analyst Q&A in filings.',
        parameters: [
          { name: 'ticker', in: 'query', required: true, description: 'US ticker, e.g. MSFT', schema: { type: 'string' } },
          { name: 'form', in: 'query', required: false, description: '8-K = latest earnings press release (Item 2.02, default); 10-Q; or 10-K', schema: { type: 'string', enum: ['8-K', '10-Q', '10-K'], default: '8-K' } },
          { name: 'as_of', in: 'query', required: false, description: 'Optional quarter-end date YYYY-MM-DD to cap which quarter the XBRL numbers use', schema: { type: 'string' } },
        ],
        responses: R('200', 'Evidence digest', { $ref: '#/components/schemas/DigestEvidence' }),
      },
      post: {
        operationId: 'digestTranscript',
        summary: 'Digest a pasted earnings call transcript',
        description: 'Send the transcript text. Returns guidance quotes with raise/lower/reiterate cues, tone counts (prepared remarks vs Q&A), the analyst questions with topic tags, and XBRL key numbers if a ticker is given. Max ~400k characters.',
        requestBody: { required: true, content: { 'application/json': { schema: { type: 'object', required: ['transcript'], properties: { transcript: { type: 'string', description: 'Full pasted transcript text, speaker labels preserved (e.g. "Name -- Title").' }, ticker: { type: 'string', description: 'Optional US ticker to attach XBRL key numbers' }, as_of: { type: 'string', description: 'Quarter-end date the call covered, YYYY-MM-DD (aligns XBRL numbers)' }, company: { type: 'string' } } } } } },
        responses: R('200', 'Evidence digest', { $ref: '#/components/schemas/DigestEvidence' }),
      },
    },
  }, { DigestEvidence: ev });
};
