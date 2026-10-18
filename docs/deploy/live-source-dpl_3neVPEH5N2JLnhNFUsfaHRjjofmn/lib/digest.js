'use strict';
const { sentences, tokens, clip } = require('./text');
const { scoreTokens, toneLabel, LEXICON_SIZES } = require('./lexicon');

const ANCHOR = /\b(guidance|outlook|expect(?:s|ed|ing|ation|ations)?|anticipat\w*|forecast\w*|project(?:s|ed|ing|ion|ions)?|targets?|targeting|on track|we plan|we intend|we see)\b/i;
const FORWARD = /\b(next quarter|next year|full[- ]year|fiscal (?:year )?(?:20)?\d\d|fy\s?'?\d{2,4}|20\d\d|q[1-4]\b|first quarter|second quarter|third quarter|fourth quarter|first half|second half|coming quarter|remainder of|rest of the year|current quarter|(?:december|march|june|september) quarter|long[- ]term|medium[- ]term|going forward|year[- ]over[- ]year|sequential)/i;
const EXCLUDE = /forward-looking|safe harbor|private securities litigation|actual results (?:may|could|might) differ|risk factors|undue reliance/i;
const NUM = /\$\s?\d[\d,]*(?:\.\d+)?\s?(?:billion|million|thousand|bn|mm|b|m|k)?\b|\b\d+(?:\.\d+)?\s?%|\b\d+(?:\.\d+)?\s?(?:to|-|\u2013|and)\s?\d+(?:\.\d+)?\s?(?:%|billion|million)/gi;
const CUES = [
  ['withdraw', /withdr[ae]w\w*|suspend\w*|no longer (?:provid|giv|updat)\w*|(?:not|won't|will not) (?:be )?(?:provid|giv|updat)\w* (?:full[- ]year )?(?:guidance|outlook)/i],
  ['lower', /\b(lower(?:ed|ing|s)?|reduc(?:e|ed|es|ing)|cut(?:s|ting)?|trim(?:med|ming)?|decreas\w+|downgrad\w+|below (?:our |the )?(?:prior|previous|low end)|worse than)\b/i],
  ['raise', /\b(rais(?:e|ed|es|ing)|increas(?:e|ed|es|ing)|hik(?:e|ed|ing)|boost(?:ed|ing)?|upgrad\w+|higher than (?:our )?(?:prior|previous|earlier)|above (?:our |the )?(?:prior|previous|high end)|better than (?:previously )?expected)\b/i],
  ['narrow', /\bnarrow\w*/i],
  ['reiterate', /\b(reiterat\w+|reaffirm\w+|re-affirm\w+|maintain(?:ed|ing|s)?|unchanged|no change|confirm\w+|stand by|in line with (?:our )?(?:prior|previous|earlier)|consistent with (?:our )?(?:prior|previous|earlier|last)|continue to expect|still expect)\b/i],
  ['initiate', /\b(initial(?:ly)? (?:guidance|outlook)|initiat\w+ (?:guidance|outlook)|(?:first|initial) (?:guidance|outlook))\b/i],
];
const METRICS = [
  ['revenue', /\b(revenue|net sales|sales|top[- ]line)\b/i], ['eps', /\b(eps|earnings per share)\b/i], ['gross margin', /gross margin/i], ['operating margin', /operating (?:margin|income)/i],
  ['opex', /\b(opex|operating expenses?|expenses)\b/i], ['capex', /\b(capex|capital expenditures?|capital spending)\b/i], ['free cash flow', /free cash flow|\bfcf\b/i], ['tax rate', /tax rate/i],
  ['EBITDA', /ebitda/i], ['bookings/backlog', /\b(bookings|backlog|rpo|remaining performance)\b/i], ['buybacks/dividends', /\b(buyback|repurchase|dividend)/i], ['headcount', /headcount|employees/i], ['FX', /\b(fx|foreign (?:exchange|currency)|currency)\b/i],
];

const TOPICS = [
  ['guidance/outlook', /guidance|outlook|forecast|next quarter|full[- ]year|second half|expect(?:ing|ed|ation)/i],
  ['gross margin/profitability', /gross margin|operating margin|margin|profitab|leverage|mix/i],
  ['pricing/demand', /pricing|price increase|demand|elasticity|volume|order(?:s)?\b|bookings|pipeline|backlog|churn/i],
  ['supply chain/inventory', /supply|inventory|component|capacity|lead time|constraint|sourcing|shortage/i],
  ['capex/capital allocation', /capex|capital expenditure|capital allocation|invest(?:ment|ing)|data cent(?:er|re)/i],
  ['buybacks/dividends', /buyback|repurchase|dividend|return(?:ing)? capital|shareholder return/i],
  ['M&A/portfolio', /acquisition|acquire|merger|m&a|divest|spin|portfolio|integration/i],
  ['AI/technology', /\bai\b|artificial intelligence|generative|machine learning|gpu|llm|copilot|cloud/i],
  ['international/FX/tariffs', /china|europe|international|emerging|\bfx\b|currency|foreign exchange|tariff|trade|geopolit|export/i],
  ['competition/market share', /competi|market share|share gain|rival|disrupt/i],
  ['costs/opex/headcount', /opex|operating expense|headcount|cost (?:savings|reduction|discipline)|restructur|efficien|layoff|productivity/i],
  ['cash flow/balance sheet/debt', /cash flow|free cash|balance sheet|debt|leverage ratio|liquidity|working capital|refinanc|interest expense/i],
  ['segments/products', /segment|product|services|subscription|iphone|azure|ads|advertising|enterprise|consumer|launch/i],
  ['macro/consumer', /macro|consumer|recession|inflation|interest rates?|economy|economic|labor|employment/i],
  ['regulation/legal', /regulat|legal|litigation|antitrust|\bdoj\b|\bftc\b|compliance|investigation|lawsuit/i],
  ['management/strategy', /strategy|priorit|long[- ]term|leadership|succession|transformation/i],
];

function guidance(text) {
  const out = [];
  const sents = sentences(text);
  sents.forEach((s, idx) => {
    if (s.length < 40 || s.length > 900 || EXCLUDE.test(s) || /\?\s*$/.test(s)) return;
    if (!ANCHOR.test(s)) return;
    const nums = [...s.matchAll(NUM)].map(m => m[0].trim());
    const fwd = FORWARD.test(s);
    if (!fwd && !nums.length) return;
    const cues = CUES.filter(([, re]) => re.test(s)).map(([k]) => k);
    let cue = 'unspecified';
    if (cues.includes('withdraw')) cue = 'withdraw/suspend';
    else if (cues.includes('lower') && cues.includes('raise')) cue = 'mixed wording (raise & lower words)';
    else if (cues.includes('lower')) cue = 'lower cue';
    else if (cues.includes('raise')) cue = 'raise cue';
    else if (cues.includes('narrow')) cue = 'narrow range';
    else if (cues.includes('reiterate')) cue = 'reiterate/maintain';
    else if (cues.includes('initiate')) cue = 'initiate';
    const strong = /guidance|outlook/i.test(s);
    const score = (strong ? 3 : 0) + (nums.length ? 2 : 0) + (cue !== 'unspecified' ? 2 : 0) + (fwd ? 1 : 0) + (/we expect|we anticipate|expect us to/i.test(s) ? 1 : 0);
    out.push({ idx, score, cue, cue_words: cues, quote: clip(s, 450), numbers: [...new Set(nums)].slice(0, 8), metrics: METRICS.filter(([, re]) => re.test(s)).map(([k]) => k) });
  });
  out.sort((a, b) => b.score - a.score || a.idx - b.idx);
  const top = out.slice(0, 14).sort((a, b) => a.idx - b.idx).map(({ idx, score, ...r }) => r);
  const counts = {};
  out.forEach(o => { counts[o.cue] = (counts[o.cue] || 0) + 1; });
  return { items: top, candidate_sentences_found: out.length, cue_counts: counts };
}

function toneBlock(text, sections) {
  const all = scoreTokens(tokens(text));
  const res = { method: 'Home-made Loughran-McDonald-style word lists (see lexicon_sizes); positives preceded by a negator within 3 words are counted as negative. net_tone = (positive - negative) / (positive + negative).', lexicon_sizes: LEXICON_SIZES, overall: { ...all, label: toneLabel(all.net_tone) } };
  if (sections) {
    res.by_section = {};
    for (const [name, t] of Object.entries(sections)) if (t && t.trim().length > 300) { const sc = scoreTokens(tokens(t)); res.by_section[name] = { total_words: sc.total_words, counts: sc.counts, per_1000_words: sc.per_1000_words, net_tone: sc.net_tone, label: toneLabel(sc.net_tone) }; }
  }
  // example sentences (highest density of negative / positive words)
  const ex = { most_negative: [], most_positive: [], most_uncertain: [] };
  const rated = sentences(text).filter(s => s.length > 50 && s.length < 600).map(s => ({ s, c: scoreTokens(tokens(s)).counts }));
  const top = (key, f) => rated.filter(r => f(r.c) > 0).sort((a, b) => f(b.c) - f(a.c)).slice(0, 4).map(r => clip(r.s, 360));
  ex.most_negative = top('n', c => c.negative + c.negated_positive - c.positive);
  ex.most_positive = top('p', c => c.positive - c.negative - c.negated_positive);
  ex.most_uncertain = top('u', c => c.uncertainty);
  res.example_sentences = ex;
  res.caveat = 'Earnings calls skew positive by convention; compare against the same company\'s prior calls rather than reading the absolute score. Lexicon scoring ignores context and sarcasm.';
  return res;
}

// ---------------- transcript structure & Q&A ----------------
const QA_MARK = /(question[- ]and[- ]answer|questions?\s*(?:&|and)\s*answers?|\bq\s*&\s*a\b|open (?:up )?(?:the )?(?:line|call|floor|lines)[^.]{0,40}question|first question|take (?:our )?first question|begin the question|start the question|we(?:'ll| will) now (?:take|begin|open)[^.]{0,40}question|time for questions)/i;
const ANALYST_FIRM = /analyst|research|securities|capital|partners|bank|barclays|goldman|morgan|jpmorgan|j\.p\.|citi|ubs|wells|bernstein|evercore|jefferies|piper|cowen|oppenheimer|raymond james|baird|mizuho|rbc|bmo|wolfe|needham|stifel|truist|keybanc|macquarie|deutsche|credit suisse|nomura|bofa|merrill|wedbush|loop|susquehanna|guggenheim|canaccord|cantor|rosenblatt|monness|melius|redburn|exane|hsbc|kbw|btig|d\.a\. davidson|william blair|argus|morningstar|moffett|tigress|northland|craig-hallum|lake street|roth|b\. riley|truist|scotiabank|td cowen|nbf|desjardins/i;
const MGMT = /\b(ceo|cfo|coo|cto|cio|chief|president|chair(?:man|woman)?|vice president|\bvp\b|head of|director|treasurer|controller|investor relations|\bir\b|executive|founder|general counsel|officer)\b/i;

function splitTurns(text) {
  const lines = text.split(/\n/);
  const turns = [];
  let cur = null;
  const label = /^\s*((?:Operator)|(?:[A-Z][A-Za-z.'\u2019\-]+(?:\s+[A-Z][A-Za-z.'\u2019\-]+){0,3}))\s*(?:\(([^)]{2,70})\))?\s*(?:(--|\u2014|\u2013|:)\s*(.*))?$/;
  for (const line of lines) {
    const l = line.trim();
    if (!l) { if (cur) cur.text += '\n'; continue; }
    let m = null;
    if (l.length < 220) {
      m = l.match(label);
      if (m) {
        const nm = m[1];
        const hasSep = !!m[3];
        const rest = (m[4] || '').trim();
        const stop = /^(Thanks|Thank|Thanks,|Yes|No|Okay|Ok|Well|So|And|But|Great|Good|Sure|Right|Absolutely|The|This|That|We|Our|Hi|Hello|Next|Our|Please|Note|Question|Answer)$/i;
        if (nm !== 'Operator' && (stop.test(nm.split(' ')[0]) && !/^(Q|A|Question|Answer)$/i.test(nm))) m = null;
        else if (nm !== 'Operator' && !hasSep && !m[2]) m = null; // bare capitalised line, not a label
        else if (m && hasSep && m[3] === ':' && rest.length === 0 && nm.split(' ').length === 1 && nm.length < 3) m = null;
      }
    }
    if (m) {
      const nm = m[1];
      let desc = m[2] || '';
      let rest = (m[4] || '').trim();
      // "Name -- Title" on its own line: treat the remainder as title when short and title-like
      if (m[3] && /^(--|\u2014|\u2013)$/.test(m[3]) && rest && rest.length < 90 && (MGMT.test(rest) || ANALYST_FIRM.test(rest) || /analyst/i.test(rest)) && !/[.!?]$/.test(rest)) { desc = desc || rest; rest = ''; }
      cur = { speaker: nm, descriptor: desc, text: rest };
      turns.push(cur);
    } else if (cur) cur.text += (cur.text ? ' ' : '') + l;
    else cur = null;
  }
  return turns.map(t => ({ ...t, text: t.text.replace(/\s+/g, ' ').trim() })).filter(t => t.text);
}

function findQaStart(text) {
  const minPos = Math.floor(text.length * 0.12);
  const re = new RegExp(QA_MARK.source, 'ig');
  let m;
  while ((m = re.exec(text))) { if (m.index >= minPos) return m.index; }
  return -1;
}

function qaBlock(text) {
  const qaAt = findQaStart(text);
  if (qaAt < 0) return { prepared: text, qa: null, qa_detected: false };
  return { prepared: text.slice(0, qaAt), qa: text.slice(qaAt), qa_detected: true };
}

function topicsFor(q) { return TOPICS.filter(([, re]) => re.test(q)).map(([k]) => k); }

function analyseQa(prepared, qa) {
  if (!qa) return { available: false, reason: 'No Q&A section marker found in the text (looked for phrases like "question-and-answer session", "first question", "Q&A").' };
  const prepTurns = splitTurns(prepared);
  const mgmtNames = new Set(prepTurns.filter(t => t.speaker !== 'Operator').map(t => t.speaker));
  const turns = splitTurns(qa);
  const questions = [];
  let structured = false;
  for (const t of turns) {
    const isOp = t.speaker === 'Operator';
    const isQ = /^(Q|Question)$/i.test(t.speaker);
    const isA = /^(A|Answer)$/i.test(t.speaker);
    const d = t.descriptor || '';
    let role = isOp ? 'operator' : isQ ? 'analyst' : isA ? 'management' : mgmtNames.has(t.speaker) || (MGMT.test(d) && !ANALYST_FIRM.test(d)) ? 'management' : ANALYST_FIRM.test(d) || /analyst/i.test(d) ? 'analyst' : 'unknown';
    if (role === 'unknown' && !mgmtNames.has(t.speaker) && prepTurns.length) role = 'analyst';
    t.role = role;
    if (role === 'analyst') {
      structured = true;
      const sents = sentences(t.text);
      const qs = sents.filter(s => /\?\s*$/.test(s) || /\?/.test(s));
      if (!qs.length && t.text.length < 60) continue; // pleasantries
      questions.push({ analyst: t.speaker, firm_or_descriptor: d || null, topics: topicsFor(t.text), question_sentences: qs.slice(0, 4).map(s => clip(s, 330)), excerpt: clip(t.text, 520), words: t.text.split(/\s+/).length });
    }
  }
  if (!structured || !questions.length) {
    // fallback: unlabeled text - treat each '?' sentence as a question
    const qs = sentences(qa).filter(s => /\?/.test(s) && s.length > 25);
    return {
      available: qs.length > 0, structure_detected: false, note: 'No speaker labels could be parsed; listing question sentences only.',
      questions: qs.slice(0, 30).map(s => ({ analyst: null, firm_or_descriptor: null, topics: topicsFor(s), question_sentences: [clip(s, 330)], excerpt: clip(s, 330) })),
      topic_counts: countTopics(qs.map(s => topicsFor(s))),
    };
  }
  return { available: true, structure_detected: true, question_count: questions.length, questions: questions.slice(0, 30), topic_counts: countTopics(questions.map(q => q.topics)), truncated: questions.length > 30, method: 'Rule-based: analysts = speakers not heard in prepared remarks and/or with analyst-firm descriptors; topics from keyword rules.' };
}
function countTopics(arrs) {
  const c = {}; arrs.flat().forEach(t => { c[t] = (c[t] || 0) + 1; });
  return Object.entries(c).sort((a, b) => b[1] - a[1]).map(([topic, questions]) => ({ topic, questions }));
}

function analyseText(text, { isTranscript }) {
  const clean = String(text).replace(/\r/g, '');
  const { prepared, qa, qa_detected } = isTranscript ? qaBlock(clean) : { prepared: clean, qa: null, qa_detected: false };
  let g = guidance(isTranscript && qa_detected ? prepared : clean);
  g.items.forEach(i => { i.section = isTranscript && qa_detected ? 'prepared_remarks' : 'document'; });
  if (isTranscript && qa_detected) {
    const gq = guidance(qa);
    gq.items.slice(0, 5).forEach(i => { i.section = 'question_and_answer'; g.items.push(i); });
    g.candidate_sentences_found += gq.candidate_sentences_found;
    Object.entries(gq.cue_counts).forEach(([k, v]) => { g.cue_counts[k] = (g.cue_counts[k] || 0) + v; });
  }
  g.note = 'Cue labels reflect the WORDING of the sentence (e.g. "raise cue" = raise/increase wording near guidance language), not whether the news is good. A cue on an expense or capex line means that line moves, not that the outlook improved. Compare against the prior quarter\'s guidance to confirm a true raise/cut.';
  const tone = toneBlock(clean, isTranscript && qa_detected ? { prepared_remarks: prepared, question_and_answer: qa } : null);
  const qaRes = isTranscript ? analyseQa(prepared, qa) : { available: false, reason: 'Q&A is only available for call transcripts; SEC filings and press releases do not contain analyst Q&A.' };
  return { words: tokens(clean).length, guidance: g, tone, analyst_questions: qaRes };
}
module.exports = { analyseText, guidance, toneBlock, splitTurns };
