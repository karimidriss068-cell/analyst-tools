'use strict';
const { wrap, sendJson, readBody, q, ApiError, DISCLAIMER } = require('../lib/http');
const { resolveFilerEntity, getFacts, getSubmissions, filingUrl } = require('../lib/sec');
const { latestFiling, docText } = require('../lib/filings');
const { analyseText } = require('../lib/digest');
const { keyNumbers } = require('../lib/quarterly');
const { clip } = require('../lib/text');

const MAX_CHARS = 400000;

module.exports = wrap(async (req, res) => {
  let p = q(req), transcript = null;
  if (req.method === 'POST') {
    let b = await readBody(req);
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch { throw new ApiError(400, 'bad_json', 'POST body must be JSON like {"transcript":"...","ticker":"AAPL","as_of":"2026-06-30"}'); } }
    b = b || {};
    p = { ...p, ...b };
    transcript = typeof b.transcript === 'string' ? b.transcript : null;
    if (!transcript || transcript.trim().length < 200) throw new ApiError(400, 'transcript_required', 'POST field "transcript" (the pasted call transcript text, at least ~200 characters) is required.');
  } else if (req.method !== 'GET') throw new ApiError(405, 'method_not_allowed', 'Use GET with ?ticker= or POST with a JSON transcript.');

  const out = { ok: true, mode: transcript ? 'transcript' : 'filing', source: {}, how_to_use: 'This API returns structured EVIDENCE (quotes, counts, XBRL numbers). An LLM (e.g. a Custom GPT) should write the narrative summary from these fields and cite the quotes; it must not add numbers that are not present here.' };
  let ticker = null, ent = null, asOf = p.as_of && /^\d{4}-\d{2}-\d{2}$/.test(p.as_of) ? p.as_of : null;
  if (p.as_of && !asOf) throw new ApiError(400, 'bad_as_of', 'as_of must be YYYY-MM-DD (cap for the quarter the call discussed).');
  if (p.ticker) { ent = await resolveFilerEntity(p.ticker); ticker = ent.ticker; }

  let text, isTranscript = false;
  if (transcript) {
    isTranscript = true;
    text = transcript.length > MAX_CHARS ? transcript.slice(0, MAX_CHARS) : transcript;
    out.source = { type: 'user-pasted transcript', ticker, chars: transcript.length, truncated: transcript.length > MAX_CHARS, company: p.company ? String(p.company).slice(0, 80) : undefined, provenance: 'Text supplied by the user; not verified against any official transcript.' };
  } else {
    if (!ticker) throw new ApiError(400, 'missing_ticker', 'Provide ?ticker=AAPL (latest filing mode) or POST a transcript.');
    const kind = (p.form || '8-K').toUpperCase();
    if (!['8-K', '10-Q', '10-K'].includes(kind)) throw new ApiError(400, 'bad_form', 'form must be 8-K (latest earnings release, Item 2.02), 10-Q or 10-K.');
    const sub = await getSubmissions(ent.cik);
    const f = await latestFiling(sub, ent.cik, kind);
    text = await docText(f.url, MAX_CHARS);
    const extraDocs = [];
    for (const e of (f.extra || [])) { try { const t2 = await docText(e.url, 120000); text += '\n\n[' + e.type + ']\n' + t2; extraDocs.push(e.type + ' ' + e.url); } catch (err) { /* optional exhibit */ } }
    if (!asOf && f.reportDate && kind !== '8-K') asOf = f.reportDate; // line the XBRL comparison up with the filing's period
    out.source = { type: 'SEC EDGAR filing', ticker, company: sub.name, form: f.form, filed: f.filed, report_period: f.reportDate || null, accession: f.accession, document: f.docNote, url: f.url, filing_index: filingUrl(ent.cik, f.accession), chars: text.length, items: f.items || undefined, additional_exhibits: extraDocs.length ? extraDocs : undefined };
    if (kind === '8-K') out.source.note = 'Earnings press release text; typically contains outlook/guidance but no analyst Q&A.';
    if (kind !== '8-K') out.source.note = 'Periodic report text (MD&A + notes + risk factors); guidance language in 10-Q/10-K is usually limited. Tone covers the whole document including boilerplate risk language, so it skews negative/uncertain.';
  }

  const a = analyseText(text, { isTranscript });
  out.word_count = a.words;
  out.guidance = a.guidance;
  out.management_tone = a.tone;
  out.analyst_questions = a.analyst_questions;

  if (ent) {
    try {
      const facts = await getFacts(ent.cik);
      out.key_numbers_xbrl = keyNumbers(facts, asOf);
      out.key_numbers_xbrl.source = 'SEC XBRL companyfacts (company-reported); deterministic, not LLM-derived.';
      if (transcript && !asOf) out.key_numbers_xbrl.warning = 'No as_of supplied: figures are for the most recent reported quarter, which may be later than the quarter this transcript discusses. Pass as_of=YYYY-MM-DD (the quarter-end date) to align.';
    } catch (e) { out.key_numbers_xbrl = { available: false, reason: e.message }; }
  } else out.key_numbers_xbrl = { available: false, reason: 'No ticker was given, so the key reported numbers are not shown. Add a ticker (for example AAPL) to include revenue, net income, EPS, operating income and cash with quarter-over-quarter and year-over-year changes from SEC filings.' };

  out.limitations = ['Guidance/tone/Q&A extraction is rule-based and can miss or mislabel sentences; verify quotes against the source.', 'Prior-period guidance is not fetched, so a "raise" or "cut" is inferred only from wording in the document.', 'No paid LLM API is used. (OPENAI_API_KEY is not used by this build.)'];
  out.disclaimer = DISCLAIMER;
  sendJson(res, 200, out, transcript ? 0 : 900);
});
