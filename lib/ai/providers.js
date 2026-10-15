'use strict';
// Provider interface: { id, complete({ prompt, maxTokens, figures }) -> Promise<{ text, usage:{input_tokens, output_tokens} }> }
// "anthropic" calls the Messages API (needs ANTHROPIC_API_KEY, only reached through guard.reserve()). "mock" is for tests and demos and never
// touches the network; it is selected only by AI_PROVIDER=mock or by passing a provider object explicitly.
const { config } = require('./guard');

function anthropic(env = process.env) {
  const c = config(env);
  return {
    id: 'anthropic:' + c.model,
    async complete({ prompt, maxTokens }) {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': c.key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: c.model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
        signal: AbortSignal.timeout(28000),
      });
      if (!res.ok) throw new Error('Anthropic API HTTP ' + res.status);
      const j = await res.json();
      return { text: (j.content || []).filter(b => b.type === 'text').map(b => b.text).join(''), usage: j.usage || null };
    },
  };
}

// Deterministic stand-in: restates one real figure, one invented figure, one estimate and one rating-like sentence, so the validator is exercised.
function mock() {
  return {
    id: 'mock',
    async complete({ figures }) {
      const f = (figures || []).filter(x => x.display && /\d/.test(x.display));
      const a = f[0], b = f[1];
      const sentences = [];
      if (a) sentences.push({ text: `${a.label} is ${a.display}.`, uses: [a.id] });
      if (b) sentences.push({ text: `${b.label} of ${b.display} is the second anchor in this memo.`, uses: [b.id] });
      sentences.push({ text: 'Operating margin of 99.9% suggests exceptional pricing power.', uses: [] });
      sentences.push({ text: 'The shares look undervalued and investors should buy.', uses: [] });
      sentences.push({ text: 'Mix and pricing are the main swing factors to watch.', uses: [] });
      return { text: JSON.stringify({ sentences }), usage: { input_tokens: 900, output_tokens: 120 } };
    },
  };
}

function get(env = process.env) {
  const c = config(env);
  if (c.provider === 'mock') return mock();
  if (c.provider === 'anthropic') return anthropic(env);
  throw new Error('Unknown AI provider "' + c.provider + '" (use anthropic or mock)');
}
module.exports = { get, anthropic, mock };
