(function () {
  const sec = document.getElementById('portfolio');
  if (!sec) return;
  const SAMPLE = 'ticker,shares,cost_basis,expense_ratio\nAAPL,50,150,\nMSFT,30,300,\nJPM,40,,\nKO,60,,0\nVOO,25,,0.03';
  sec.innerHTML = `<h2>4. Portfolio review <span class="badge live">LIVE</span></h2>
<p class="field-help">Paste your holdings to see how they are spread across sectors, how concentrated they are, how they did vs a benchmark (1 month to 1 year, using today’s weights) and what fees cost you per year (only from expense ratios you enter — never guessed). Download the result as Excel. For a bigger view, use the <a href="/portfolio">Portfolio review page</a>.</p>
<p class="note">Format: a header row, then one holding per line — <code>ticker,shares,cost_basis,expense_ratio</code> (only ticker and shares are required), or <code>ticker,weight</code>. The box starts with a <span class="badge sample" style="margin-left:0">SAMPLE PORTFOLIO</span> of made-up holdings.</p>
<div class="row"><div style="grid-column:span 2"><label for="p-csv">Holdings (CSV)</label><textarea id="p-csv" rows="7" style="width:100%;font-family:ui-monospace,Menlo,Consolas,monospace" spellcheck="false">${SAMPLE}</textarea></div><div><label for="p-b">Benchmark</label><input id="p-b" value="SPY" maxlength="10" style="text-transform:uppercase"><p class="field-help">SPY = S&amp;P 500 fund. Any US ticker works.</p></div></div>
<div class="go-row"><button id="p-run">Review portfolio</button><button class="sec" id="p-sample">Reset to SAMPLE portfolio</button><a class="btn sec" id="p-x" href="#" style="display:none">Download Excel</a></div>
<div id="p-out" aria-live="polite"></div>
<details class="dev"><summary>For developers: API</summary><h3>API</h3><pre>POST /api/portfolio  {"holdings":[{"ticker":"AAPL","shares":50,"cost_basis":150},{"ticker":"VOO","shares":25,"expense_ratio":0.03}],"benchmark":"SPY"}
POST /api/portfolio  {"csv":"ticker,shares\\nAAPL,50\\nMSFT,30"}
GET  /api/portfolio?holdings=AAPL:50:150,VOO:25::0.03&amp;benchmark=SPY          (JSON)
GET  /api/portfolio?holdings=AAPL:40,MSFT:60&amp;units=weights&amp;format=xlsx       (Excel)</pre>
<div class="links"><a href="/openapi/portfolio.json">OpenAPI spec</a><a href="/gpt/portfolio-instructions.md">Custom GPT instructions</a></div></details>`;
  const out = document.getElementById('p-out');
  const pct = v => v == null ? 'n/a' : v + '%';
  const tbl = (head, rows) => `<div class="tw"><table><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c == null ? 'n/a' : c)}</td>`).join('')}</tr>`).join('')}</table></div>`;
  document.getElementById('p-sample').onclick = () => { document.getElementById('p-csv').value = SAMPLE; document.getElementById('p-b').value = 'SPY'; };
  document.getElementById('p-run').onclick = async () => {
    if (!document.getElementById('p-csv').value.trim()) { out.innerHTML = '<p class="err">Paste at least one holding first.</p>'; return; }
    const btn = document.getElementById('p-run'); btn.disabled = true; btn.textContent = 'Working…';
    out.innerHTML = '<p class="note">Fetching prices and industry data… (usually 5–20 seconds)</p>';
    try {
      const r = await fetch('/api/portfolio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ csv: document.getElementById('p-csv').value, benchmark: document.getElementById('p-b').value.trim() || 'SPY' }) });
      const j = await r.json();
      if (!j.ok) throw new Error((j.error && j.error.message) || 'Request failed');
      const x = document.getElementById('p-x'); x.href = j.excel_download_url; x.style.display = '';
      const P = j.performance.periods;
      out.innerHTML = `<p><b>Summary:</b> ${esc(j.summary)}</p>
<h3>Holdings</h3>${tbl(['Ticker', 'Name', 'Weight', 'Asset class', 'Sector', 'Price', 'Value $', 'Gain %', 'Exp. ratio %'], j.holdings.map(h => [h.ticker, h.name, pct(h.weight_pct), h.asset_class, h.sector || 'Unclassified', h.price, h.market_value_usd == null ? null : Math.round(h.market_value_usd).toLocaleString(), h.unrealized_gain_pct, h.expense_ratio_pct]))}
<h3>Performance vs ${esc(j.benchmark.ticker)}</h3>${tbl(['Period', 'Start', 'Portfolio %', 'Benchmark %', 'Active pts'], ['1m', '3m', 'ytd', '1y'].map(k => [k.toUpperCase(), P[k].start_date, P[k].portfolio_pct, P[k].benchmark_pct, P[k].active_pct]))}
<p class="note">${esc(j.performance.method)}</p>
<h3>Allocation by sector</h3>${tbl(['Sector', 'Weight', 'Tickers'], j.allocation.by_sector.map(b => [b.name, pct(b.weight_pct), b.tickers.join(', ')]))}
<h3>Concentration &amp; fees</h3><p class="note">Largest holding: ${esc(j.concentration.top1_ticker)} ${j.concentration.top1_pct}% | Top 5: ${j.concentration.top5_pct}% | Concentration score (HHI) ${j.concentration.hhi} (${esc(j.concentration.hhi_label)}) | Weighted expense ratio: ${j.fees.weighted_expense_ratio_pct == null ? 'n/a (none provided)' : j.fees.weighted_expense_ratio_pct + '%/yr on ' + j.fees.weight_with_expense_ratio_pct + '% of weight'}</p>
<p class="note">${esc(j.fees.note)}</p><p class="note">${(j.notes || []).map(esc).join(' | ')}</p><p class="note">${esc(j.disclaimer)}</p>`;
    } catch (e) { out.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; }
    btn.disabled = false; btn.textContent = 'Review portfolio';
  };
})();
