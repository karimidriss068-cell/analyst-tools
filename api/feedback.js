'use strict';
const { wrap, sendJson, readBody, ApiError, DISCLAIMER } = require('../lib/http');

// Feedback is only written to Vercel function logs (no database). Do not send sensitive information.
module.exports = wrap(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'method_not_allowed', 'POST feedback as JSON {"tool","message","contact"?} or a form submission.');
  let b = await readBody(req);
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = Object.fromEntries(new URLSearchParams(b)); } }
  b = b || {};
  const msg = String(b.message || '').trim().slice(0, 2000);
  if (!msg) throw new ApiError(400, 'empty_feedback', 'Field "message" is required.');
  if (b.website) return sendJson(res, 200, { ok: true, received: true }); // honeypot
  const entry = { tool: String(b.tool || 'general').slice(0, 40), message: msg, contact: String(b.contact || '').slice(0, 120), rating: b.rating ? String(b.rating).slice(0, 5) : undefined, at: new Date().toISOString() };
  console.log('FEEDBACK ' + JSON.stringify(entry));
  sendJson(res, 200, { ok: true, received: true, note: 'Thanks! Feedback is logged to server logs only. Please do not include sensitive or personal financial information.', disclaimer: DISCLAIMER });
});
