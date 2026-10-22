/* Analyst Tools - shared client helpers. No server-side storage: settings, peer sets and notes live in this browser's localStorage. */
(function () {
  const AT = (window.AT = {});
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  AT.$ = $; AT.esc = esc;
  // futuristic layer (decorative): CSS + self-hosted WebGL module, loaded without blocking render
  (function () { const h = document.head, l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/fx.css'; h.appendChild(l); const s = document.createElement('script'); s.src = '/fx.js'; s.async = true; h.appendChild(s); })();
  AT.STAGES = [
    ['filings', 'Pulling filings', 'Finding the latest annual and quarterly reports on SEC EDGAR'],
    ['financials', 'Reading the numbers', 'Revenue, profit, cash flow and balance sheet from SEC data'],
    ['valuation', 'Checking valuation', 'Share price, peer multiples and a simple model reference'],
    ['moat', 'Business overview', 'What the company does (from the annual report)'],
    ['management', 'Insiders & board', 'Recent insider trades and the proxy filing link'],
    ['risks', 'Key risks', 'Risk headings listed in the annual report'],
    ['news', 'News & catalysts', 'Recent SEC notices and public headlines'],
  ];
  const LS = { settings: 'at.settings.v1', peers: 'at.peersets.v1', notes: 'at.notes.v1' };
  const jget = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } };

  /* ---------- settings (firm branding) ---------- */
  AT.DEFAULT_SETTINGS = { firm: '', analyst: '', accent: '#b08d57', logo: '', ratings: { under: 'Undervalued', fair: 'Fairly valued', over: 'Overvalued' }, disclaimer: '', depth: 'standard', template: 'full', nm: { ev_ebitda: 60, pe: 80, ev_rev: 30 } };
  // user-editable "not meaningful" limits for peer multiples (Settings); sent to the server as EV/EBITDA,P/E,EV/Revenue
  AT.nmParam = () => { const n = AT.settings.get().nm || {}; const d = AT.DEFAULT_SETTINGS.nm; const v = (x, k) => (isFinite(Number(x)) && Number(x) >= 1 && Number(x) <= 1000 ? Number(x) : d[k]); return [v(n.ev_ebitda, 'ev_ebitda'), v(n.pe, 'pe'), v(n.ev_rev, 'ev_rev')].join(','); };
  AT.settings = {
    get() { const s = jget(LS.settings, {}); const o = { ...AT.DEFAULT_SETTINGS, ...s, ratings: { ...AT.DEFAULT_SETTINGS.ratings, ...(s.ratings || {}) } }; if (!['full', 'default', 'boutique'].includes(o.template)) o.template = 'full'; /* settings saved under an older template name */ if (!/^#[0-9a-f]{6}$/i.test(o.accent) || o.accent.toLowerCase() === '#1f3a5f') o.accent = AT.DEFAULT_SETTINGS.accent; /* #1f3a5f was the pre-redesign default */ return o; },
    set(s) { return jset(LS.settings, s); },
    clear() { localStorage.removeItem(LS.settings); },
    // what is actually sent to the server with a render request (logo is a data URL, <=200 KB, sent per request, never stored)
    forRequest(withLogo = true) { const s = AT.settings.get(); const o = { firm: s.firm, analyst: s.analyst, accent: s.accent, ratings: s.ratings, disclaimer: s.disclaimer, template: ['default', 'boutique'].includes(s.template) ? s.template : 'full' }; if (withLogo && s.logo) o.logo = s.logo; return o; },
  };
  AT.peerSets = {
    get() { return jget(LS.peers, {}); },
    set(o) { return jset(LS.peers, o); },
    // upsert a named list (Settings + Memo peer editor). Tickers uppercased, max 12.
    save(name, tickers) {
      const n = String(name || '').trim().slice(0, 40);
      const t = (tickers || []).map((x) => String(x).toUpperCase()).filter((x) => /^[A-Z0-9.\-]{1,10}$/.test(x)).slice(0, 12);
      if (!n || !t.length) return false;
      const all = jget(LS.peers, {}); all[n] = t; return jset(LS.peers, all);
    },
  };
  // Goal 5: scored peer candidates from GET /api/comps?candidates=1 (SIC + size). Never auto-applies.
  AT._peerCandCache = Object.create(null);
  AT.fetchPeerCandidates = async function (ticker, limit = 25) {
    const tk = String(ticker || '').trim().toUpperCase();
    if (!tk) throw new Error('Enter a ticker first.');
    const lim = Math.max(1, Math.min(50, Number(limit) || 25));
    const key = tk + ':' + lim;
    if (AT._peerCandCache[key]) return AT._peerCandCache[key];
    const j = await AT.api('/api/comps?ticker=' + encodeURIComponent(tk) + '&candidates=1&limit=' + lim);
    AT._peerCandCache[key] = j;
    return j;
  };
  AT.fmtSizeUsd = function (v) {
    if (v == null || !isFinite(v)) return 'n/a';
    const a = Math.abs(v);
    if (a >= 1e12) return '$' + (v / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (v / 1e9).toFixed(1) + 'B';
    if (a >= 1e6) return '$' + (v / 1e6).toFixed(0) + 'M';
    return '$' + Number(v).toFixed(0);
  };
  AT.notes = { get(key) { const all = jget(LS.notes, {}); return all[key] || []; }, set(key, arr) { const all = jget(LS.notes, {}); all[key] = arr; return jset(LS.notes, all); } };

  /* ---------- accent (configurable gold) ---------- */
  const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const cr = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const mix = (c, t, k) => c.map((v, i) => Math.round(v + (t[i] - v) * k));
  const toHex = (c) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
  // returns { gold, dark, light } where dark is >= 4.5:1 on ivory (text on light) and light is >= 4.5:1 on ink (text on dark)
  AT.accentVariants = function (hex) {
    if (hex.toLowerCase() === '#b08d57') return { gold: hex, dark: '#7a5c2a', light: '#dcc18c', rgb: '176,141,87' };
    const c = hex2rgb(hex), ivory = [247, 245, 238], ink = [7, 20, 15];
    let d = c, k = 0; while (cr(d, ivory) < 4.8 && k < 1) { k += 0.04; d = mix(c, [0, 0, 0], k); }
    let l = c; k = 0; while (cr(l, ink) < 9 && k < 1) { k += 0.04; l = mix(c, [255, 255, 255], k); }
    return { gold: hex, dark: toHex(d), light: toHex(l), rgb: c.join(',') };
  };
  AT.applyAccent = function (accent) {
    const hex = /^#[0-9a-f]{6}$/i.test(accent) && accent.toLowerCase() !== '#1f3a5f' ? accent : AT.DEFAULT_SETTINGS.accent;
    const v = AT.accentVariants(hex), st = document.documentElement.style;
    st.setProperty('--gold', v.gold); st.setProperty('--gold-d', v.dark); st.setProperty('--gold-l', v.light); st.setProperty('--gold-a', v.rgb); st.setProperty('--acc', v.gold);
    return v;
  };

  /* ---------- nav / footer ---------- */
  const MARK = '<svg viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><circle cx="17" cy="17" r="16"/><circle cx="17" cy="17" r="12.5" stroke-opacity=".45"/><path d="M10.5 24 17 9l6.5 15M13 19.2h8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  AT.nav = function (active) {
    const links = [['/memo', 'Memo'], ['/compare', 'Compare'], ['/watchlist', 'Watchlist'], ['/portfolio', 'Portfolio'], ['/tools', 'Tools'], ['/how-it-works', 'How it works'], ['/settings', 'Settings']];
    const s = AT.settings.get();
    AT.applyAccent(s.accent);
    const el = document.createElement('div'); el.className = 'nav'; el.id = 'nav';
    el.innerHTML = '<div class="w"><a class="brand" href="/"><i>' + MARK + '</i><span>' + esc(s.firm || 'Analyst Tools') + '</span></a><button class="burger" aria-label="Menu" aria-controls="navlinks" aria-expanded="false">Menu</button><div class="links" id="navlinks">' + links.map(([h, t]) => '<a href="' + h + '"' + (h === active ? ' class="on" aria-current="page"' : '') + '>' + t + '</a>').join('') + '</div></div>';
    document.body.insertBefore(el, document.body.firstChild);
    // skip link to the main landmark (merged from the live site)
    document.querySelectorAll('a.skip').forEach(a => a.remove());
    const mainEl = document.querySelector('main');
    if (mainEl) { if (!mainEl.id) mainEl.id = 'main'; mainEl.setAttribute('tabindex', '-1'); const sk = document.createElement('a'); sk.className = 'skip'; sk.href = '#' + mainEl.id; sk.textContent = 'Skip to content'; document.body.insertBefore(sk, el); }
    el.querySelector('.burger').onclick = () => { el.classList.toggle('open'); el.querySelector('.burger').setAttribute('aria-expanded', el.classList.contains('open')); };
    const f = document.createElement('footer');
    const fl = [['/memo', 'Generate memo'], ['/compare', 'Compare companies'], ['/watchlist', 'Watchlist'], ['/portfolio', 'Portfolio review'], ['/tools', 'More tools'], ['/how-it-works', 'How it works'], ['/accuracy', 'Accuracy audit'], ['/settings', 'Settings'], ['/docs', 'Docs'], ['/claude', 'Claude chat'], ['/privacy', 'Privacy']];
    f.innerHTML = '<div class="w"><div class="fgrid"><div><div class="fbrand">' + MARK + '<span>' + esc(s.firm || 'Analyst Tools') + '</span></div><p class="tag">Turn a ticker into a cited research memo.</p><p><b style="color:var(--gold-l);font-weight:600">Not investment advice.</b> For educational/informational use only. Data from SEC EDGAR and free public feeds may be delayed, incomplete or wrong; verify every figure against the cited filing.</p><p>Narrative is rule-based and labeled; nothing is invented — what cannot be found is shown as “not found”, with the reason.</p></div><nav class="flinks" aria-label="Footer">' + fl.map(([h, t]) => '<a href="' + h + '">' + t + '</a>').join('') + '</nav></div><div class="fine"><span>© 2026 Analyst Tools · Made by Karim Idriss</span><span>Sources: <b>SEC EDGAR</b> · free public feeds · no AI model calls</span></div></div>';
    document.body.appendChild(f);
    AT.reveal();
  };
  // fade-in on scroll (CSS only hides when html.js is set; respects prefers-reduced-motion)
  AT.reveal = function () {
    const els = document.querySelectorAll('main .card, main .feat, main .sec-head, main .pillars > div, main .quote, main .prose h2, .sec .specimen-note');
    if (!('IntersectionObserver' in window) || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const io = new IntersectionObserver((en) => en.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -6% 0px', threshold: 0.04 });
    els.forEach((e, i) => { e.classList.add('rv'); if (e.classList.contains('feat') || e.parentElement.classList.contains('pillars')) e.style.setProperty('--d', (i % 4) * 0.07 + 's'); io.observe(e); });
    setTimeout(() => document.querySelectorAll('.rv:not(.in)').forEach((e) => { const r = e.getBoundingClientRect(); if (r.top < innerHeight * 1.2) e.classList.add('in'); }), 1800);
  };

  /* ---------- API ---------- */
  AT.api = async function (path, opts = {}) {
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), opts.timeout || 70000);
    try {
      const r = await fetch(path, { method: opts.method || 'GET', headers: opts.body ? { 'Content-Type': 'application/json' } : undefined, body: opts.body ? JSON.stringify(opts.body) : undefined, signal: ctl.signal });
      if (opts.raw) return r;
      const j = await r.json().catch(() => ({ ok: false, error: { message: 'Non-JSON response (HTTP ' + r.status + ')' } }));
      if (!r.ok || j.ok === false) { const e = new Error((j.error && j.error.message) || 'HTTP ' + r.status); e.status = r.status; throw e; }
      return j;
    } catch (e) { if (e.name === 'AbortError') { const x = new Error('Timed out waiting for the server (70 s).'); x.status = 504; throw x; } throw e; } finally { clearTimeout(timer); }
  };

  /* ---------- pipeline: seven staged calls, then assemble ---------- */
  AT.runPipeline = async function ({ ticker, depth, peers, assumptions, onStage, onVerified, signal }) {
    const modules = {}; let v = 0, t = 0;
    for (const [key, title] of AT.STAGES) {
      if (signal && signal.aborted) throw new Error('Cancelled');
      onStage && onStage(key, 'run');
      const t0 = Date.now(); let res = null, lastErr = null;
      for (let attempt = 0; attempt < 2 && !res; attempt++) {
        try { res = await AT.api('/api/memo?stage=' + key, { method: 'POST', body: { ticker, depth, peers: peers || '', nm: AT.nmParam() } }); } catch (e) { lastErr = e; if (e.status && e.status < 500 && e.status !== 429) break; }
      }
      if (!res) { modules[key] = { module: key, ok: false, error: lastErr ? lastErr.message : 'failed' }; onStage && onStage(key, 'bad', { error: lastErr && lastErr.message, ms: Date.now() - t0 }); if (key === 'filings' && lastErr && lastErr.status === 404) throw lastErr; if (key === 'filings' && lastErr && lastErr.status === 400) throw lastErr; continue; }
      modules[key] = res; v += res.counts.verified; t += res.counts.total;
      onVerified && onVerified(v, t);
      onStage && onStage(key, res.ok === false ? 'bad' : (res.counts.notfound || (res.gaps && res.gaps.length) ? 'warn' : 'ok'), res);
    }
    return modules;
  };
  AT.assemble = async function ({ ticker, depth, modules, assumptions, sector }) { const j = await AT.api('/api/memo?stage=assemble', { method: 'POST', body: { ticker, depth, modules, assumptions, sector: sector || 'auto' } }); return j.memo; };

  /* ---------- downloads ---------- */
  const EXT = { docx: 'docx', pdf: 'pdf', summarypdf: 'summary.pdf', appendixpdf: 'appendices.pdf', appendixdocx: 'appendices.docx', appendixhtml: 'appendices.html', xlsx: 'xlsx', json: 'json', snapshot: 'snapshot.json', html: 'html' };
  AT.render = async function (format, memo, { prior, settings } = {}) {
    const r = await AT.api('/api/memo?format=' + format, { method: 'POST', body: { memo, settings: settings || AT.settings.forRequest(), prior: prior || undefined }, raw: true, timeout: 70000 });
    if (!r.ok) { const j = await r.json().catch(() => null); throw new Error((j && j.error && j.error.message) || 'Render failed (HTTP ' + r.status + ')'); }
    const cd = r.headers.get('Content-Disposition') || ''; const m = /filename="([^"]+)"/.exec(cd);
    return { blob: await r.blob(), name: m ? m[1] : memo.ticker + '_memo.' + EXT[format] };
  };
  AT.save = function (blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500); };

  /* ---------- minimal ZIP writer (store, no compression; docx/xlsx/pdf are already compressed) ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  AT.zip = async function (files) {
    const enc = new TextEncoder(); const parts = []; const central = []; let off = 0;
    const d = new Date(); const dt = ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff; const dd = (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
    for (const f of files) {
      const data = f.data instanceof Blob ? new Uint8Array(await f.data.arrayBuffer()) : typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const name = enc.encode(f.name); const crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30)); h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true); h.setUint16(10, dt, true); h.setUint16(12, dd, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(h.buffer, name, data);
      const c = new DataView(new ArrayBuffer(46)); c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true); c.setUint16(12, dt, true); c.setUint16(14, dd, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(c.buffer, name); off += 30 + name.length + data.length;
    }
    const csize = central.reduce((s, b) => s + (b.byteLength || b.length), 0);
    const e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
    return new Blob([...parts, ...central, e.buffer], { type: 'application/zip' });
  };

  /* ---------- formatting ---------- */
  AT.fmt = {
    n: (v, d = 1) => (v == null || !isFinite(v) ? 'n/a' : Number(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })),
    usdm: (v) => (v == null || !isFinite(v) ? 'n/a' : Math.abs(v) >= 1e6 ? '$' + (v / 1e6).toFixed(2) + 'T' : Math.abs(v) >= 1e3 ? '$' + (v / 1e3).toFixed(1) + 'B' : '$' + Number(v).toFixed(0) + 'M'),
    px: (v) => (v == null || !isFinite(v) ? 'n/a' : '$' + Number(v).toFixed(2)),
    pct: (v, d = 1) => (v == null || !isFinite(v) ? 'n/a' : (v * 100).toFixed(d) + '%'),
    x: (v, d = 1) => (v == null || !isFinite(v) ? 'n/a' : Number(v).toFixed(d) + 'x'),
    n1: (v) => (v == null || !isFinite(v) ? 'n/a' : Number(v).toFixed(1)),
  };

  /* ---------- URL (share link) helpers ---------- */
  AT.params = () => Object.fromEntries(new URLSearchParams(location.search));
  AT.assumptionsFromInputs = function (get) {
    const sc = {}; let any = false;
    for (const k of ['bear', 'base', 'bull']) {
      sc[k] = {};
      for (const f of ['growth', 'wacc', 'tg', 'marginDelta', 'prob']) { const v = get(k, f); if (v !== '' && v != null && isFinite(Number(v))) { sc[k][f] = Number(v) / 100; any = true; } }
    }
    return any ? { scenarios: sc } : undefined;
  };
  AT.downloadText = (text, name, type = 'text/plain') => AT.save(new Blob([text], { type }), name);
  AT.readFileText = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsText(file); });
  AT.readFileDataUrl = (file) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(file); });
})();
