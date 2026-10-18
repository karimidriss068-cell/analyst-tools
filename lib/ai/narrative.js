'use strict';
// Optional AI commentary. Off by default; the memo is complete without it. The model may only restate numbers the code computed:
// every sentence goes through validate.validateSentence() and is dropped if any number is not in the memo's register.
const guard = require('./guard');
const providers = require('./providers');
const V = require('./validate');
const { buildPassages } = require('../memo/narrative');

const MAX_SENTENCES = 8;

function figuresOf(memo, limit = 60) {
  const keep = (memo.numbers || []).filter(n => n.status !== 'NOT_FOUND' && n.display && /\d/.test(n.display) && n.unit !== 'date');
  // spread over sections so the prompt is not 60 lines of one statement
  const bySec = new Map();
  for (const n of keep) { if (!bySec.has(n.section)) bySec.set(n.section, []); bySec.get(n.section).push(n); }
  const out = [];
  for (let i = 0; out.length < limit; i++) { let added = false; for (const arr of bySec.values()) if (arr[i] && out.length < limit) { out.push(arr[i]); added = true; } if (!added) break; }
  return out.map((n, i) => ({ id: 'F' + (i + 1), label: n.label, display: n.display, status: n.status, _n: n }));
}

function buildPrompt(memo, figures, passages, maxInputTokens) {
  const head = `You write a short commentary for an equity research memo on ${memo.entity.name} (${memo.entity.ticker}).
RULES (a program checks every sentence and deletes violations):
- Write at most ${MAX_SENTENCES} sentences, each at most 40 words, plain English, no jargon.
- You may use a number only by copying it exactly as written in the FIGURES list. Do not compute, round, convert or combine numbers. Do not write any number that is not in the list.
- Do not write number words (no "two", "billion", "percent"). Do not give ratings or advice (no buy, sell, hold, undervalued, overvalued).
- Do not write source tags or URLs.
Every sentence that contains a number must list in "uses" the ids of the figures it copies from; a number not belonging to a listed figure is rejected.
Return ONLY JSON: {"sentences":[{"text":"...","uses":["F1","F2"]}]}.
FIGURES (id | label | value):
`;
  const figs = figures.map(f => `${f.id} | ${f.label} | ${f.display}`).join('\n');
  let pass = '';
  const room = Math.max(0, maxInputTokens * 3.5 - head.length - figs.length - 400);
  if (room > 400) for (const p of passages) { const add = `\nFILING PASSAGE (${p.label}):\n${String(p.text).slice(0, Math.min(1500, room - pass.length))}\n`; if (pass.length + add.length > room) break; pass += add; }
  return head + figs + (pass ? '\n' + pass : '');
}

async function generate(memo, opts = {}) {
  const env = opts.env || process.env;
  const st = guard.status(env);
  const base = { state: st.state, reason: st.reason, provider: null, sentences: [], rejected: [], usage: null, validator: 'every number must equal a computed value in the memo register; tags are [O] or [E], never [F]' };
  if (st.state !== 'ready') return base;
  const c = guard.config(env);
  const figures = figuresOf(memo);
  if (!figures.length) return { ...base, state: 'skipped', reason: 'No computed figures to anchor a commentary.' };
  const passages = (() => { try { return buildPassages(memo); } catch (e) { return []; } })();
  const prompt = buildPrompt(memo, figures, passages, c.maxInputTokens);
  const rsv = guard.reserve(prompt, env);
  if (!rsv.ok) return { ...base, state: 'blocked', code: rsv.code, reason: rsv.reason };
  let provider;
  try { provider = opts.provider || providers.get(env); } catch (e) { return { ...base, state: 'error', reason: e.message }; }
  let resp;
  try { resp = await provider.complete({ prompt, maxTokens: rsv.maxOut, figures: figures.map(({ _n, ...f }) => f) }); }
  catch (e) { const u = guard.settle(rsv, null, env); return { ...base, state: 'error', provider: provider.id, reason: 'AI call failed: ' + e.message, usage: { ...u, charged: 'worst case reserved' } }; }
  const usage = guard.settle(rsv, resp.usage, env);
  const out = { ...base, state: 'done', reason: 'ok', provider: provider.id, usage: { input_tokens: resp.usage && resp.usage.input_tokens, output_tokens: resp.usage && resp.usage.output_tokens, cost_usd: usage.cost, day_total_usd: usage.day_total, caps: { max_input_tokens: c.maxInputTokens, max_output_tokens: c.maxOutputTokens, daily_usd: c.dailyUsd, per_minute: c.ratePerMin } } };
  let raw;
  try { const t = String(resp.text || ''); raw = JSON.parse(t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)); } catch (e) { return { ...out, state: 'error', reason: 'AI reply was not valid JSON; nothing is shown.' }; }
  const items = Array.isArray(raw.sentences) ? raw.sentences : [];
  const byId = new Map(figures.map(f => [f.id, f._n]));
  for (const it of items.slice(0, 20)) {
    const text = it && typeof it === 'object' ? it.text : it;
    // a sentence may only use numbers of the figures it cites: a real value attached to the wrong label is rejected too
    const cited = it && Array.isArray(it.uses) ? it.uses.map(id => byId.get(id)).filter(Boolean) : [];
    const allowed = V.allowedFrom(cited);
    for (const sent of V.splitSentences(text)) {
      const r = V.validateSentence(sent, allowed);
      if (r.ok && out.sentences.length < MAX_SENTENCES) out.sentences.push({ text: sent, tag: r.tag, matched: r.matched });
      else out.rejected.push({ text: String(sent).slice(0, 200), reason: r.ok ? 'over the sentence limit' : r.reason });
    }
  }
  return out;
}

module.exports = { generate, figuresOf, buildPrompt, MAX_SENTENCES };
