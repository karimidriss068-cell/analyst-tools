'use strict';
// AI narrative layer (Step 1 of the upgrade roadmap).
//
// Numbers stay fully deterministic: the LLM receives ONLY (a) verbatim filing
// passages that are already in the assembled memo and (b) the verified figure
// register. It writes prose; it does NOT produce numbers.
//
// Every number the LLM writes is cross-checked against the register:
//   - if it matches a verified figure (within 1 %) → ok, record the match
//   - if it appears verbatim in one of the provided passages → ok (passage citation)
//   - otherwise → flagged in the prose with ⚠ and recorded in narrative.flags
//
// Requires ANTHROPIC_API_KEY env var. If absent, returns null silently so the
// memo falls back to the existing rule-based templates without error.

const MODEL = 'claude-opus-4-6';
const MAX_TOKENS = 3000;   // generous but bounded for the 60s Hobby limit
const TIMEOUT_MS = 28000;  // leaves headroom within the 60s Vercel function limit
const TOL = 0.01;          // 1 % tolerance for numeric cross-checks

// ---------------------------------------------------------------------------
// Number parsing
// Returns [{raw, normalized, index, context, isPct, isMult}]
// Normalized values are in USD millions for dollar amounts, decimal for
// percentages (0.235 for 23.5 %), and raw value for multiples.
// ---------------------------------------------------------------------------
function parseNumbers(text) {
  const results = [];
  const seen = new Set();          // avoid double-counting at the same index

  const push = (raw, normalized, index, flags = {}) => {
    if (seen.has(index)) return;
    seen.add(index);
    results.push({ raw, normalized, index, context: text.slice(Math.max(0, index - 80), index + raw.length + 80), ...flags });
  };

  // USD with magnitude suffix: $1.2B  $383.3B  $450M  $2.30T  (optional leading -)
  const USD_SUFFIX = /(-?\$)([\d,]+(?:\.\d+)?)\s*([BMT])\b/g;
  let m;
  while ((m = USD_SUFFIX.exec(text)) !== null) {
    const sign = m[1].startsWith('-') ? -1 : 1;
    const n = parseFloat(m[2].replace(/,/g, ''));
    const mult = m[3] === 'T' ? 1e6 : m[3] === 'B' ? 1e3 : 1; // → USD millions
    push(m[0], sign * n * mult, m.index);
  }

  // USD without suffix: $1,234  $45.6  (treat as USD millions to match the register)
  const USD_PLAIN = /(-?\$)([\d,]+(?:\.\d+)?)\b(?!\s*[BMT])/g;
  while ((m = USD_PLAIN.exec(text)) !== null) {
    if (seen.has(m.index)) continue;
    const sign = m[1].startsWith('-') ? -1 : 1;
    push(m[0], sign * parseFloat(m[2].replace(/,/g, '')), m.index);
  }

  // Percentage: 23.5%  -5.4%  +12.0%
  const PCT = /([+-]?\d+(?:\.\d+)?)\s*%/g;
  while ((m = PCT.exec(text)) !== null) {
    if (seen.has(m.index)) continue;
    push(m[0], parseFloat(m[1]) / 100, m.index, { isPct: true });
  }

  // Multiples: 12.5x  3x  15x
  const MULT = /(\d+(?:\.\d+)?)\s*x\b/g;
  while ((m = MULT.exec(text)) !== null) {
    if (seen.has(m.index)) continue;
    push(m[0], parseFloat(m[1]), m.index, { isMult: true });
  }

  return results.sort((a, b) => a.index - b.index);
}

// ---------------------------------------------------------------------------
// Number cross-check
// For a single parsed number, find the best match in the verified register or
// in the provided filing passages.
// ---------------------------------------------------------------------------
function checkNumber(parsed, allNums, passages) {
  const { normalized, isPct, isMult } = parsed;
  const usable = allNums.filter(n =>
    ['VERIFIED', 'SOURCED', 'UNVERIFIED', 'DERIVED'].includes(n.status) &&
    n.value != null && isFinite(n.value) && n.value !== 0
  );

  let best = null, bestDelta = Infinity;

  for (const n of usable) {
    // Direct comparison
    let delta = Math.abs(normalized - n.value) / Math.abs(n.value);

    // Some register entries store percentages as percentage-points (e.g. CAPM
    // risk-free rate is stored as 4.50, not 0.045). Handle that case.
    if (isPct && n.unit === '%' && Math.abs(n.value) > 1) {
      const delta2 = Math.abs(normalized * 100 - n.value) / Math.abs(n.value);
      if (delta2 < delta) delta = delta2;
    }

    if (delta <= TOL) return { ok: true, num: n, delta, via: 'figures' };
    if (delta < bestDelta) { bestDelta = delta; best = n; }
  }

  // Fallback: check whether the number appears verbatim in one of the passages
  if (passages && passages.length) {
    const rawAbs = Math.abs(normalized);
    const candidates = new Set();
    // Try a few common string representations
    candidates.add(rawAbs.toString());
    if (rawAbs >= 1) candidates.add(rawAbs.toFixed(1));
    if (rawAbs >= 1) candidates.add(rawAbs.toFixed(2));
    candidates.add(Math.round(rawAbs).toLocaleString('en-US'));

    for (const p of passages) {
      for (const s of candidates) {
        if (s.length >= 2 && p.text && p.text.includes(s)) {
          return { ok: true, num: null, delta: 0, via: 'passage', passageId: p.id };
        }
      }
    }
  }

  return {
    ok: false, num: best, delta: bestDelta < Infinity ? bestDelta : null,
    reason: best
      ? `closest is "${best.label}" = ${best.display} (${(bestDelta * 100).toFixed(1)}% off)`
      : 'no matching figure in the verified register',
  };
}

// ---------------------------------------------------------------------------
// Passage collection
// Filing text excerpts that are already stored in the assembled memo.
// ---------------------------------------------------------------------------
function buildPassages(memo) {
  const passages = [];
  const moat = memo.data && memo.data.moat;
  const rk = memo.data && memo.data.rk;

  // P1: Item 1 Business (verbatim, already cleaned by doc.js item1())
  if (moat && moat.business && moat.business.text && !moat.business.fallback) {
    passages.push({
      id: 'P1',
      label: '10-K Item 1 (Business)',
      source: moat.business.source,
      text: moat.business.text.slice(0, 1500),
    });
  }

  // P2: Going-concern language (if present — important risk signal)
  if (rk && rk.going_concern && rk.going_concern.found && rk.going_concern.excerpt) {
    passages.push({
      id: 'P' + (passages.length + 1),
      label: '10-K going-concern language',
      source: rk.source,
      text: rk.going_concern.excerpt,
    });
  }

  // P3: Top risk-factor headings (the LLM can reference these for the risks section)
  if (rk && rk.headings && rk.headings.length) {
    passages.push({
      id: 'P' + (passages.length + 1),
      label: '10-K Item 1A risk-factor headings (first 5, verbatim bold headings)',
      source: rk.source,
      text: rk.headings.slice(0, 5).map(h => h.text).join('\n'),
    });
  }

  return passages;
}

// ---------------------------------------------------------------------------
// Figure list
// The top verified figures passed to the LLM. These are the ONLY numbers the
// LLM is allowed to use in its prose.
// ---------------------------------------------------------------------------
const PRIORITY_KEYS = [
  'ltm.revenue', 'ltm.grossProfit', 'ltm.operatingIncome', 'ltm.ebitda',
  'ltm.netIncome', 'ltm.eps', 'ltm.fcf', 'ltm.sbc',
  'val.mcap', 'val.ev',
  'val.ev_ebitda', 'val.pe', 'val.ev_rev', 'val.pb',
  'val.op_margin', 'val.fcf_margin', 'val.ebitda_margin', 'val.net_margin',
  'val.rev_growth', 'val.fcf_yield',
  'val.roe', 'val.roa',
  'sector.bank.nii', 'sector.bank.roe', 'sector.bank.pb', 'sector.bank.cet1',
  'sector.reit.ffo', 'sector.reit.pffo', 'sector.reit.ebitdare',
  'sector.sw.growth', 'sector.sw.gm', 'sector.sw.fcfm', 'sector.sw.r40', 'sector.sw.rpo',
];

function buildFigures(memo) {
  const out = [];
  const seen = new Set();

  const addKey = key => {
    if (seen.has(key)) return;
    const n = (memo.numbers || []).find(
      x => x.key === key && x.value != null && ['VERIFIED', 'SOURCED', 'UNVERIFIED', 'DERIVED'].includes(x.status)
    );
    if (!n) return;
    seen.add(key);
    out.push(n);
  };

  for (const key of PRIORITY_KEYS) addKey(key);

  // Supplement with remaining VERIFIED figures not already in the list
  for (const n of (memo.numbers || [])) {
    if (out.length >= 25) break;
    if (!seen.has(n.key) && n.status === 'VERIFIED' && n.value != null) {
      seen.add(n.key);
      out.push(n);
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Prompt
// ---------------------------------------------------------------------------
function buildPrompt(memo, passages, figures) {
  const ent = memo.entity;
  const sector = ent.industry ? `SIC industry: ${ent.industry}` : 'sector n/a';

  const passageBlock = passages.length
    ? passages.map(p => {
        const filed = p.source && p.source.filed ? `, filed ${p.source.filed}` : '';
        return `[${p.id}] Source: ${p.label}${filed}:\n"${p.text}"`;
      }).join('\n\n')
    : '(No filing passages available.)';

  const figureBlock = figures.length
    ? figures.map((n, i) => {
        const src = n.src && n.src.form ? `${n.src.form}${n.src.filed ? ' filed ' + n.src.filed : ''}` : 'derived';
        return `[N${i + 1}] ${n.label}: ${n.display} (${n.status}; ${src})`;
      }).join('\n')
    : '(No verified figures available.)';

  return `You are writing the narrative sections of an equity research memo for ${ent.name} (${ent.ticker}). ${sector}.

=== FILING PASSAGES (verbatim excerpts from SEC filings) ===
${passageBlock}

=== VERIFIED FIGURES (the ONLY numbers you may use) ===
${figureBlock}

=== INSTRUCTIONS ===
Write exactly three sections. Rules that are non-negotiable:

1. CITATIONS: every factual claim about the business must cite a passage [P#]. If no passage supports a claim, do not make it.
2. NUMBERS: every number you write must match one of the figures above exactly, cited as [N#]. Do NOT invent or paraphrase a number. If you cannot find a number to support a point, describe it qualitatively instead.
3. BREVITY: 2–4 sentences per section. Analyst style. Third person. No filler phrases.
4. MISSING DATA: if information for a section is genuinely unavailable, write exactly: "Insufficient filing data available."

Sections:
- "business_overview": What does this company do, who are its customers, and what is its competitive position? Base this on the filing passages only.
- "operating_highlights": Describe recent financial performance using the verified figures. Cite each figure with [N#].
- "key_risks": Summarize the 2–3 most material risks based on the filing passages. Cite each with [P#].

Return ONLY a JSON object — no markdown, no preamble, no commentary outside the JSON:
{
  "business_overview": "...",
  "operating_highlights": "...",
  "key_risks": "..."
}`;
}

// ---------------------------------------------------------------------------
// Claude API call (direct fetch — keeps package.json lean)
// ---------------------------------------------------------------------------
async function callClaude(prompt, apiKey) {
  const body = JSON.stringify({
    model: MODEL,
    max_tokens: MAX_TOKENS,
    thinking: { type: 'adaptive' },
    messages: [{ role: 'user', content: prompt }],
  });

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Claude API HTTP ${res.status}: ${txt.slice(0, 200)}`);
  }
  return res.json();
}

// ---------------------------------------------------------------------------
// Parse LLM response into { business_overview, operating_highlights, key_risks }
// ---------------------------------------------------------------------------
function parseSections(data) {
  // Skip thinking blocks; extract only text blocks
  const text = (data.content || [])
    .filter(b => b.type === 'text')
    .map(b => b.text)
    .join('');

  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < 0) throw new Error('LLM response did not contain a JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

// ---------------------------------------------------------------------------
// Validate numbers in the generated sections
// Returns { sections (possibly flagged), number_checks, flags }
// ---------------------------------------------------------------------------
function validateSections(rawSections, allNums, passages) {
  const sections = { ...rawSections };
  const number_checks = [];
  const flags = [];

  for (const [key, text] of Object.entries(sections)) {
    if (typeof text !== 'string') continue;
    const parsed = parseNumbers(text);
    let modified = text;
    let offset = 0; // track insertion offsets when we inject flag tokens

    for (const p of parsed) {
      const check = checkNumber(p, allNums, passages);
      number_checks.push({
        section: key,
        raw: p.raw,
        ok: check.ok,
        via: check.via,
        matched_label: check.num ? check.num.label : null,
        delta_pct: check.delta != null ? parseFloat((check.delta * 100).toFixed(2)) : null,
      });

      if (!check.ok) {
        flags.push({ section: key, raw: p.raw, reason: check.reason || 'not in verified register' });
        // Inject ⚠ flag inline so reviewers can see it in the rendered document
        const insertAt = p.index + p.raw.length + offset;
        const flag = '⚠';
        modified = modified.slice(0, insertAt) + flag + modified.slice(insertAt);
        offset += flag.length;
      }
    }
    sections[key] = modified;
  }

  return { sections, number_checks, flags };
}

// ---------------------------------------------------------------------------
// Main entry point
// ---------------------------------------------------------------------------
async function generateNarrative(memo, opts = {}) {
  const apiKey = opts.apiKey || process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null; // silently skip; memo falls back to rule-based templates

  const t0 = Date.now();
  try {
    const passages = buildPassages(memo);
    const figures = buildFigures(memo);

    if (!passages.length && !figures.length) {
      return { ok: false, error: 'No passages or figures available to ground the narrative', ms: 0 };
    }

    const prompt = buildPrompt(memo, passages, figures);
    const raw = await callClaude(prompt, apiKey);
    const rawSections = parseSections(raw);

    // Validate every number in the prose
    const { sections, number_checks, flags } = validateSections(
      rawSections,
      memo.numbers || [],
      passages
    );

    return {
      ok: true,
      sections,
      passages: passages.map(p => ({
        id: p.id,
        label: p.label,
        preview: p.text.slice(0, 120) + (p.text.length > 120 ? '…' : ''),
      })),
      figures_used: figures.length,
      number_checks,
      flags,
      flagged: flags.length,
      model: MODEL,
      ms: Date.now() - t0,
      input_tokens: raw.usage && raw.usage.input_tokens,
      output_tokens: raw.usage && raw.usage.output_tokens,
    };
  } catch (e) {
    return { ok: false, error: e.message, ms: Date.now() - t0 };
  }
}

module.exports = { generateNarrative, parseNumbers, checkNumber, buildPassages, buildFigures, callClaude, MODEL };
