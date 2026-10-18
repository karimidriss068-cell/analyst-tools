'use strict';
// Policy for the optional AI narrative. OFF by default. Every limit is read from the environment on every call, so the kill switch
// takes effect immediately without a restart. No limit is stored in the repository; ANTHROPIC_API_KEY is only ever read from the environment.
//   AI_NARRATIVE=on            explicit opt-in (a key alone never switches AI on)
//   AI_KILL_SWITCH=1|on|true   overrides everything: no AI call is made
//   AI_MAX_INPUT_TOKENS        prompt budget (default 6000); the prompt is trimmed to fit, never sent over
//   AI_MAX_OUTPUT_TOKENS       per-request output cap (default 800, hard max 2000)
//   AI_DAILY_USD_CAP           daily spend cap in USD (default 1.00); worst case of a call is reserved before it is made
//   AI_RATE_PER_MIN            calls per minute across this process (default 5)
//   AI_PRICE_IN_PER_MTOK / AI_PRICE_OUT_PER_MTOK   USD per million tokens used for the spend estimate (defaults are placeholders: set your model's list price)
const fs = require('fs');
const os = require('os');
const path = require('path');

const int = (v, d) => { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; };
const num = (v, d) => { const n = Number(v); return v !== undefined && v !== '' && Number.isFinite(n) ? n : d; };
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

function config(env = process.env) {
  return {
    on: String(env.AI_NARRATIVE || '').toLowerCase() === 'on',
    kill: /^(1|on|true|yes)$/i.test(String(env.AI_KILL_SWITCH || '')),
    provider: String(env.AI_PROVIDER || 'anthropic').toLowerCase(),
    key: env.ANTHROPIC_API_KEY || '',
    model: env.AI_MODEL || 'claude-sonnet-5-5',
    maxInputTokens: clamp(int(env.AI_MAX_INPUT_TOKENS, 6000), 500, 20000),
    maxOutputTokens: clamp(int(env.AI_MAX_OUTPUT_TOKENS, 800), 50, 2000),
    dailyUsd: Math.max(0, num(env.AI_DAILY_USD_CAP, 1)),
    ratePerMin: Math.max(1, int(env.AI_RATE_PER_MIN, 5)),
    priceIn: Math.max(0, num(env.AI_PRICE_IN_PER_MTOK, 3)),
    priceOut: Math.max(0, num(env.AI_PRICE_OUT_PER_MTOK, 15)),
    ledgerPath: env.AI_LEDGER_PATH || path.join(os.tmpdir(), 'analyst-tools-ai-ledger.json'),
  };
}

// state: off | killed | no_key | ready
function status(env = process.env) {
  const c = config(env);
  if (c.kill) return { state: 'killed', reason: 'The AI kill switch (AI_KILL_SWITCH) is set; no AI call is made.' };
  if (!c.on) return { state: 'off', reason: 'AI narrative is off (default). The memo is complete without it. To enable on a server: AI_NARRATIVE=on plus ANTHROPIC_API_KEY.' };
  if (c.provider === 'anthropic' && !c.key) return { state: 'no_key', reason: 'AI_NARRATIVE=on but ANTHROPIC_API_KEY is not set; no AI call is made.' };
  return { state: 'ready', reason: 'AI narrative is enabled.' };
}

const today = () => new Date().toISOString().slice(0, 10);
function readLedger(p) {
  try { const j = JSON.parse(fs.readFileSync(p, 'utf8')); if (j && j.date === today()) return j; } catch (e) { /* new day or no file */ }
  return { date: today(), usd: 0, calls: 0 };
}
function writeLedger(p, l) { try { fs.writeFileSync(p, JSON.stringify(l)); } catch (e) { /* read-only filesystem: the in-process rate limit still applies */ } }

const stamps = [];
const estTokens = s => Math.ceil(String(s).length / 3.5); // conservative: ~3.5 characters per token

// Reserve the worst case of one call. Returns {ok, reason, reserved}. Must be followed by settle() with the real usage.
function reserve(promptText, env = process.env, now = Date.now()) {
  const st = status(env);
  if (st.state !== 'ready') return { ok: false, reason: st.reason, code: st.state };
  const c = config(env);
  const inTok = estTokens(promptText);
  if (inTok > c.maxInputTokens) return { ok: false, code: 'input_cap', reason: `Prompt would be about ${inTok} tokens, over the ${c.maxInputTokens} per-request cap.` };
  while (stamps.length && now - stamps[0] > 60000) stamps.shift();
  if (stamps.length >= c.ratePerMin) return { ok: false, code: 'rate_limit', reason: `Rate limit: ${c.ratePerMin} AI calls per minute.` };
  const worst = (inTok * c.priceIn + c.maxOutputTokens * c.priceOut) / 1e6;
  const led = readLedger(c.ledgerPath);
  if (led.usd + worst > c.dailyUsd) return { ok: false, code: 'daily_cap', reason: `Daily spend cap: ${led.usd.toFixed(4)} USD used of ${c.dailyUsd.toFixed(2)}; this call could cost up to ${worst.toFixed(4)}.` };
  stamps.push(now);
  return { ok: true, worst, inTok, maxOut: c.maxOutputTokens };
}
// Charge the real usage (or the reserved worst case when the provider returned no usage).
function settle(reservation, usage, env = process.env) {
  const c = config(env);
  const cost = usage && (usage.input_tokens != null || usage.output_tokens != null)
    ? ((usage.input_tokens || 0) * c.priceIn + (usage.output_tokens || 0) * c.priceOut) / 1e6 : reservation.worst;
  const led = readLedger(c.ledgerPath);
  led.usd = Math.round((led.usd + cost) * 1e6) / 1e6; led.calls += 1;
  writeLedger(c.ledgerPath, led);
  return { cost, day_total: led.usd, day_calls: led.calls };
}
const resetRate = () => { stamps.length = 0; };

module.exports = { config, status, reserve, settle, estTokens, resetRate, readLedger };
