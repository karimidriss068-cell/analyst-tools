(function () {
  const sec = document.getElementById('tearsheet');
  if (!sec) return;
  sec.innerHTML = `<h2>3. One-Pager / Tear Sheet (PDF) <span class="badge live">LIVE</span></h2>
<div class="note">Ticker in, one-page PDF out: business description (10-K Item 1 excerpt), 3-4 fiscal years of financials, valuation multiples, 12-month price chart, recent SEC filings and Google News headlines. Every figure is from SEC XBRL or a public price feed; unavailable values are shown as n/a.</div>
<div class="row"><div><label>Ticker</label><input id="t-t" value="AAPL"></div></div>
<button id="t-pdf">Preview PDF below</button><a class="btn sec" id="t-open" href="/api/tearsheet?ticker=AAPL" target="_blank">Open PDF in new tab</a><button class="sec" id="t-json">Show data (JSON summary)</button>
<div id="t-out"></div>
<h3>API</h3><pre>GET /api/tearsheet?ticker=AAPL               -> application/pdf (one page)
GET /api/tearsheet?ticker=AAPL&amp;format=json    -> data + pdf_download_url (used by the Custom GPT Action)</pre>
<div class="links"><a href="/openapi/tearsheet.json">OpenAPI spec</a><a href="/gpt/tearsheet-instructions.md">Custom GPT instructions</a></div>`;
  const T = () => encodeURIComponent(document.getElementById('t-t').value.trim());
  const out = document.getElementById('t-out');
  document.getElementById('t-t').addEventListener('input', () => { document.getElementById('t-open').href = '/api/tearsheet?ticker=' + T(); });
  document.getElementById('t-pdf').onclick = () => {
    out.innerHTML = '<p class="note">Building PDF (5-15s)...</p><iframe id="t-frame" style="width:100%;height:820px;border:1px solid var(--line);border-radius:2px" title="Tear sheet PDF preview"></iframe>';
    document.getElementById('t-frame').src = '/api/tearsheet?ticker=' + T();
  };
  document.getElementById('t-json').onclick = async () => {
    out.innerHTML = '<p class="note">Fetching...</p>';
    try {
      const j = await getJson('/api/tearsheet?format=json&ticker=' + T());
      const y = j.key_financials_annual.years.slice().reverse();
      const row = (n, k, d) => `<tr><td>${n}</td>${y.map(r => `<td>${r[k] == null ? 'n/a' : (d ? Number(r[k]).toFixed(d) : Number(r[k]).toLocaleString())}</td>`).join('')}</tr>`;
      const v = j.valuation;
      out.innerHTML = `<p><b>${esc(j.company.name)}</b> (${esc(j.company.ticker)}) &mdash; ${esc(j.company.industry || '')}. <a href="${esc(j.pdf_download_url)}" target="_blank">Open PDF</a></p>
<p class="note">${esc(j.business_description.text)}<br><i>${esc(j.business_description.source)}</i></p>
<div class="tw"><table><tr><th>USD m</th>${y.map(r => `<th>${esc(r.fiscal_year_end)}</th>`).join('')}</tr>${row('Revenue', 'revenue_usd_m')}${row('EBITDA', 'ebitda_usd_m')}${row('Net income', 'net_income_usd_m')}${row('Diluted EPS', 'diluted_eps', 2)}${row('Net margin %', 'net_margin_pct', 1)}</table></div>
<p class="note">Price ${v.price == null ? 'n/a' : '$' + v.price} (${esc(v.price_as_of || '')}); mkt cap $M ${v.market_cap_usd_m == null ? 'n/a' : v.market_cap_usd_m.toLocaleString()}; EV/EBITDA ${v.ev_to_ebitda_ltm == null ? 'n/a' : v.ev_to_ebitda_ltm + 'x'}; P/E ${v.pe_ltm == null ? 'n/a' : v.pe_ltm + 'x'}; EV/Rev ${v.ev_to_revenue_ltm == null ? 'n/a' : v.ev_to_revenue_ltm + 'x'}.</p>
<p class="note">${Object.values(v.not_available || {}).map(esc).join(' | ')}</p><p class="note">${esc(j.disclaimer)}</p>`;
    } catch (e) { out.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
  };
})();
