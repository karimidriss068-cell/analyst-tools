'use strict';
// HTML renderer for the document model (same blocks the Word and PDF renderers draw). Used by the memo page's "Preview the 13-section
// memo" panel and by the browser tests. Output is a standalone, script-free document; every string is escaped, links are http(s) only.
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const TAG_RE = /\[(F|E|O)\]/g;
const safeUrl = u => (/^https?:\/\//i.test(String(u || '')) ? String(u) : null);

const run = r => {
  if (r == null) return '';
  if (typeof r === 'string') return tagged(esc(r));
  if (Array.isArray(r)) return r.map(run).join('');
  const txt = tagged(esc(r.t));
  const cls = [r.b ? 'b' : '', r.i ? 'i' : '', r.c || ''].filter(Boolean).join(' ');
  const inner = cls ? `<span class="${cls}">${txt}</span>` : txt;
  const u = safeUrl(r.l);
  return u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer"${r.title ? ` title="${esc(r.title)}"` : ''}>${inner}</a>` : inner;
};
// [F] / [E] / [O] become visible badges while keeping the literal text, so copy-paste and text search still see the tag
const tagged = s => s.replace(TAG_RE, (m, k) => `<span class="tag tag-${k}">[${k}]</span>`);

function renderHtml(model, memo, settings) {
  const out = [];
  const a = settings && settings.accent ? settings.accent : '#b08d57';
  const sections = model.sections || [];
  out.push(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(memo.entity.name)} (${esc(memo.entity.ticker)}) memo</title><style>
:root{--ink:#0d2a1f;--mut:#566057;--acc:${/^#[0-9a-fA-F]{6}$/.test(a) ? a : '#b08d57'};--bg:#fbfaf5;--card:#fff;--line:#e0dcc9;--red:#9b2226;--green:#1f6b45}
@media (prefers-color-scheme:dark){:root{--ink:#ece8da;--mut:#a9b3aa;--bg:#0f1a15;--card:#15231c;--line:#2a3b32;--red:#ff8a8f;--green:#7fd1a2}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 Georgia,serif}
main{max-width:980px;margin:0 auto;padding:20px 16px 60px;overflow-wrap:anywhere}
h1{font-size:20px;margin:34px 0 8px;padding-top:14px;border-top:3px solid var(--acc)}h2{font-size:16px;margin:20px 0 6px}
p{margin:6px 0}.mut,.muted{color:var(--mut)}.red{color:var(--red)}.green{color:var(--green)}.b{font-weight:700}.i{font-style:italic}.link,a{color:var(--acc)}
.nf{border-left:4px solid var(--red);padding:4px 10px;background:color-mix(in srgb,var(--red) 8%,transparent)}
.srcline{font-size:12px;color:var(--mut)}
.tag{font:600 11px/1 ui-monospace,Menlo,monospace;padding:1px 4px;border-radius:3px;border:1px solid var(--line);color:var(--mut);white-space:nowrap}
.tag-F{color:var(--green)}.tag-E{color:var(--acc)}.tag-O{color:var(--red)}
.tw{overflow-x:auto;margin:8px 0}table{border-collapse:collapse;width:100%;font-size:13px}th,td{padding:4px 8px;border-bottom:1px solid var(--line);text-align:right;vertical-align:top}
th:first-child,td:first-child{text-align:left}th{border-bottom:2px solid var(--ink)}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:10px 0}.tile{background:var(--card);border:1px solid var(--line);border-top:3px solid var(--acc);padding:8px 10px}
.tile .l{font-size:11px;letter-spacing:.06em;text-transform:uppercase;color:var(--mut)}.tile .v{font-size:22px}
.box{background:color-mix(in srgb,var(--acc) 9%,var(--card));border:1px solid var(--acc);border-left-width:6px;padding:8px 12px;margin:10px 0}
.prompt{border:1px dashed var(--line);padding:4px 10px;color:var(--mut)}
ul{margin:6px 0;padding-left:22px}li{margin:3px 0}
.status td,.status th{font-size:12px}
.bars .brow{display:flex;align-items:center;gap:6px;margin:2px 0}.bl{width:34%;font-size:12px}.bneg,.bpos{flex:1;display:flex;height:14px}.bneg{justify-content:flex-end}.bn,.bp{display:block;height:100%}.bn{background:var(--red)}.bp{background:var(--acc)}.bv{width:80px;font-size:12px}.bgrp{font-size:11px;font-style:italic;color:var(--mut);margin-top:4px}
.stkrow{display:flex;align-items:center;gap:8px;margin:2px 0}.stkl{width:56px;font-size:12px}.stkbar{position:relative;flex:1;display:flex;height:14px}.stkbar i{display:block;height:100%}.stk0{background:var(--ink)}.stk1{background:var(--acc)}.stk2{background:#b8ae98}.stkf{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--red)}
</style></head><body><main id="memo-doc">`);
  for (const b of model.blocks) {
    if (b.k === 'h1') out.push(`<h1>${esc(b.t)}</h1>`);
    else if (b.k === 'h2') out.push(`<h2>${tagged(esc(b.t))}</h2>`);
    else if (b.k === 'p') out.push(`<p class="${b.nf ? 'nf' : b.secsrc ? 'srcline' : ''}">${run(b.r)}</p>`);
    else if (b.k === 'prompt') out.push(`<p class="prompt">${run(b.r)}</p>`);
    else if (b.k === 'ul') out.push(`<ul>${(b.items || []).map(it => `<li>${run(it)}</li>`).join('')}</ul>`);
    else if (b.k === 'box') out.push(`<div class="box"><b>${esc(b.title || '')}</b>${(b.rows || []).map(r => `<p>${run(r)}</p>`).join('')}</div>`);
    else if (b.k === 'tiles') out.push(`<div class="tiles">${b.tiles.map(x => `<div class="tile"><div class="l">${x.src && safeUrl(x.src.url) ? `<a href="${esc(x.src.url)}" target="_blank" rel="noopener noreferrer" title="${esc(x.src.title || '')}">${tagged(esc(x.l))}</a>` : tagged(esc(x.l))}</div><div class="v">${x.src && safeUrl(x.src.url) ? `<a href="${esc(x.src.url)}" target="_blank" rel="noopener noreferrer" title="${esc(x.src.title || '')}">${esc(x.v)}</a>` : esc(x.v)}</div><div class="mut" style="font-size:12px">${esc(x.sub || '')}</div></div>`).join('')}</div>`);
    else if (b.k === 'chart' && b.type === 'stack') {
      const rows = (b.data && b.data.rows) || [], tot = r => r.parts.reduce((a, v) => a + (v > 0 ? v : 0), 0), maxV = Math.max(1, ...rows.map(r => Math.max(tot(r), r.fcf > 0 ? r.fcf : 0))), cl = ['stk0', 'stk1', 'stk2'];
      out.push(`<figure style="margin:8px 0"><div class="stk">${rows.map(r => `<div class="stkrow"><span class="stkl">${esc(r.label)}</span><span class="stkbar">${r.parts.map((v, k) => (v > 0 ? `<i class="${cl[k % 3]}" style="width:${(v / maxV * 100).toFixed(2)}%"></i>` : '')).join('')}${r.fcf > 0 ? `<b class="stkf" style="left:${(r.fcf / maxV * 100).toFixed(2)}%"></b>` : ''}</span></div>`).join('')}</div><figcaption class="mut">${tagged(esc((b.caption || '') + ' Bars: ' + b.data.series.map((s0, k) => ['dark', 'accent', 'grey'][k] + ' = ' + s0).join(', ') + '; red tick = free cash flow. ' + (b.data.note || '')))}</figcaption></figure>`);
    }
    else if (b.k === 'chart' && b.type === 'bars') {
      const rows = (b.data && b.data.rows) || [], maxA = Math.max(1e-9, ...rows.map(r => Math.abs(r.v))), hasNeg = rows.some(r => r.v < 0);
      let grp = null, h = '';
      for (const r of rows) {
        if (r.group !== grp) { grp = r.group; h += `<div class="bgrp">${esc(grp)}</div>`; }
        const w = (Math.abs(r.v) / maxA * 100).toFixed(1);
        h += `<div class="brow"><span class="bl">${esc(r.label)}</span><span class="bneg">${r.v < 0 ? `<i class="bn" style="width:${w}%"></i>` : ''}</span><span class="bpos"${hasNeg ? '' : ' style="margin-left:0"'}>${r.v >= 0 ? `<i class="bp" style="width:${w}%"></i>` : ''}</span><b class="bv">${r.v >= 0 ? '+' : ''}${r.v.toFixed(2)} pp</b></div>`;
      }
      out.push(`<figure style="margin:8px 0"><div class="bars">${h}</div><figcaption class="mut">${tagged(esc(b.caption || ''))}</figcaption></figure>`);
    }
    else if (b.k === 'chart') {
      const items = b.data && b.data.items ? b.data.items : [];
      out.push(`<figure style="margin:8px 0"><figcaption class="mut">${tagged(esc(b.caption || ''))}</figcaption>${items.length ? `<div class="tw"><table><tr><th>Range</th><th>Low</th><th>Mid</th><th>High</th><th>Tag</th></tr>${items.map(i => `<tr><td>${esc(i.label || i.name || '')}</td><td>${esc(i.low != null ? '$' + Number(i.low).toFixed(2) : 'n/a')}</td><td>${esc(i.mid != null ? '$' + Number(i.mid).toFixed(2) : 'n/a')}</td><td>${esc(i.high != null ? '$' + Number(i.high).toFixed(2) : 'n/a')}</td><td>${tagged(i.kind === 'market' ? '[F]' : '[E]')}</td></tr>`).join('')}</table></div>` : ''}</figure>`);
    } else if (b.k === 'table') {
      out.push(`<div class="tw"><table><thead><tr>${(b.head || []).map(h => `<th>${esc(typeof h === 'string' ? h : h && h.t)}</th>`).join('')}</tr></thead><tbody>${(b.rows || []).map(r => `<tr>${r.map(c => `<td>${run(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      if (b.note) out.push(`<p class="mut" style="font-size:12px">${tagged(esc(b.note))}</p>`);
    }
  }
  if (sections.length) {
    out.push(`<h1 id="section-status">Section status</h1><div class="tw"><table class="status"><tr><th>Section</th><th>Status</th><th>Content blocks</th><th>Not-found notes</th></tr>${sections.map(s => `<tr><td>${esc(s.num + '. ' + s.label)}</td><td>${esc(s.status)}</td><td>${s.blocks}</td><td>${s.not_found_notes}</td></tr>`).join('')}</table></div>`);
  }
  out.push(`<footer class="buildline" style="max-width:980px;margin:0 auto;padding:8px 16px 24px;font-size:12px;color:var(--mut)">${esc(require('../build-info').footerLine(memo))}</footer>`);
  out.push('</main></body></html>');
  return out.join('\n');
}

module.exports = { renderHtml };
