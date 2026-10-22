'use strict';
// Generates the goal-audit test set: every ticker at quick and deep, as JSON (one-shot, timed) and rendered to PDF (main, summary, appendices), Word, Excel and HTML.
// Files go to .goal-out/<TICKER>-<depth>.<ext>; timings and failures to .goal-out/gen.json.
const fs = require('fs'), path = require('path');
const OUT = path.join(__dirname, '..', '..', '.goal-out');
const RENDER = { pdf: 'pdf', summarypdf: 'summary.pdf', appendixpdf: 'appendices.pdf', docx: 'docx', appendixdocx: 'appendices.docx', xlsx: 'xlsx', html: 'html' };
async function getJson(url, ms) {
  const t0 = Date.now(), r = await fetch(url, { signal: AbortSignal.timeout(ms) }), txt = await r.text();
  let j = null; try { j = JSON.parse(txt); } catch (e) { /* not json */ }
  return { status: r.status, ms: Date.now() - t0, json: j, text: txt.slice(0, 300), timing: r.headers.get('server-timing') };
}
async function render(base, fmt, memo) {
  const r = await fetch(`${base}/api/memo?format=${fmt}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ memo, settings: {} }), signal: AbortSignal.timeout(180000) });
  const buf = Buffer.from(await r.arrayBuffer());
  return { status: r.status, bytes: buf, pages: r.headers.get('x-page-count') ? Number(r.headers.get('x-page-count')) : null };
}
async function generate(base, tickers, depths, log = () => {}) {
  fs.mkdirSync(OUT, { recursive: true });
  const res = { base, at: new Date().toISOString(), runs: {} };
  for (const t of tickers) for (const d of depths) {
    const k = `${t}-${d}`, rec = res.runs[k] = { ticker: t, depth: d };
    try {
      const g = await getJson(`${base}/api/memo?ticker=${t}&depth=${d}&format=json`, 240000);
      rec.ms = g.ms; rec.status = g.status; rec.server_timing = g.timing;
      if (!g.json || !g.json.entity) { rec.error = `HTTP ${g.status}: ${g.text}`; log(`${k} FAILED ${rec.error}`); continue; }
      fs.writeFileSync(path.join(OUT, k + '.json'), JSON.stringify(g.json));
      rec.failed_modules = g.json.failed_modules || [];
      rec.files = {};
      for (const [fmt, ext] of Object.entries(RENDER)) {
        const r = await render(base, fmt, g.json);
        if (r.status !== 200) { rec.files[fmt] = { error: `HTTP ${r.status} ${r.bytes.toString('utf8', 0, 200)}` }; continue; }
        const f = `${k}.${ext}`; fs.writeFileSync(path.join(OUT, f), r.bytes); rec.files[fmt] = { file: f, pages: r.pages, size: r.bytes.length };
      }
      log(`${k} ${(rec.ms / 1000).toFixed(1)} s, failed modules: ${rec.failed_modules.length ? rec.failed_modules.join(',') : 'none'}`);
    } catch (e) { rec.error = e.message; log(`${k} FAILED ${e.message}`); }
  }
  fs.writeFileSync(path.join(OUT, 'gen.json'), JSON.stringify(res, null, 1));
  return res;
}
module.exports = { generate, OUT, getJson };
