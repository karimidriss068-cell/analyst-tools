'use strict';
const DISCLAIMER = 'Not investment advice; for educational/informational use; data from SEC EDGAR/public feeds may be delayed or incomplete.';

class ApiError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, status, body, cacheSeconds) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (cacheSeconds) res.setHeader('Cache-Control', `public, s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds * 4}`);
  else res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function sendFile(res, buf, contentType, filename, cacheSeconds) {
  res.statusCode = 200;
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Cache-Control', cacheSeconds ? `public, s-maxage=${cacheSeconds}, stale-while-revalidate=${cacheSeconds * 4}` : 'no-store');
  res.end(buf);
}

// wraps a handler: CORS, OPTIONS, clean JSON errors
function wrap(fn) {
  return async (req, res) => {
    cors(res);
    if (req.method === 'OPTIONS') { res.statusCode = 204; return res.end(); }
    try {
      await fn(req, res);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 500;
      const body = {
        ok: false,
        error: { code: e.code || 'internal_error', message: e instanceof ApiError ? e.message : 'Unexpected server error: ' + (e && e.message ? e.message : String(e)), ...(e.extra || {}) },
        disclaimer: DISCLAIMER,
      };
      if (status >= 500) console.error('ERR', req.url, e && e.stack || e);
      sendJson(res, status, body);
    }
  };
}

function baseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost';
  const proto = req.headers['x-forwarded-proto'] || (String(host).startsWith('localhost') ? 'http' : 'https');
  return `${proto}://${host}`;
}

function q(req) {
  if (req.query && typeof req.query === 'object') return req.query;
  return Object.fromEntries(new URL(req.url, 'http://x').searchParams);
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null && req.body !== '') return req.body;
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw;
}

module.exports = { DISCLAIMER, ApiError, wrap, sendJson, sendFile, baseUrl, q, readBody };
