'use strict';
// Every outbound request and every stage has a hard time limit shorter than the Vercel function limit (60 s, vercel.json), so nothing can hang:
//   a request gets a per-attempt limit and an overall deadline across its retries; a stage gets a deadline; building the request context gets one.
// Worst case for a single-stage request: context (15 s) + stage (35 s) = 50 s, leaving 10 s for assembling and sending. Values can be lowered with
// environment variables (the tests do), never raised past these defaults without also raising maxDuration.
const { ApiError } = require('./http');
const num = (k, d) => { const v = Number(process.env[k]); return Number.isFinite(v) && v > 0 ? v : d; };
const T = {
  secAttemptMs: () => num('SEC_ATTEMPT_MS', 12000),   // one SEC request (headers and body)
  secDeadlineMs: () => num('SEC_DEADLINE_MS', 15000), // all attempts, rate-limit waits included
  priceAttemptMs: () => num('PRICE_ATTEMPT_MS', 8000),
  priceDeadlineMs: () => num('PRICE_DEADLINE_MS', 14000),
  newsMs: () => num('NEWS_MS', 8000),
  fredMs: () => num('FRED_MS', 8000),
  ctxDeadlineMs: () => num('CTX_DEADLINE_MS', 15000), // resolving the ticker and the filing index before a stage starts
  stageDeadlineMs: () => num('STAGE_DEADLINE_MS', 35000),
  vercelLimitMs: 60000,
};

// Rejects with ApiError(504, code) when `work` has not settled in `ms`. The work itself cannot be cancelled from here; its own request timeouts end it.
function withDeadline(work, ms, code, message) {
  let timer;
  const limit = new Promise((_, rej) => { timer = setTimeout(() => rej(new ApiError(504, code, message)), ms); });
  return Promise.race([Promise.resolve().then(typeof work === 'function' ? work : () => work), limit]).finally(() => clearTimeout(timer));
}
module.exports = { T, withDeadline };
