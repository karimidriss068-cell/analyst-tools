'use strict';
// Builds samples/accuracy-report.md and public/accuracy.html from audit JSON (round 1 = before fixes; final = AFTER dir).
// Usage: node scripts/audit-report.js [finalDir=audit] [label]
const fs=require('fs'),path=require('path');
const S=path.join(__dirname,'..','samples');
const FINAL=process.argv[2]||'audit', LABEL=process.argv[3]||'live production (v0.3.0)';
const T=['AAPL','MSFT','NVDA','KO','XOM','JNJ','HD','JPM','O','PLD','CRM'];
const rd=(d,t,x)=>{try{return JSON.parse(fs.readFileSync(path.join(S,d,t+x+'.json'),'utf8'))}catch(e){return null}};
const esc=s=>String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const fmt=(v,u)=>(v==null||typeof v!=='number'||!isFinite(v))?'—':(u==='eps'?Number(v).toFixed(2):(Math.abs(v)>=1000?Math.round(v).toLocaleString('en-US'):String(Math.round(v*1000)/1000)));
const cnt=r=>r?r.summary:null;
const rows=[];let tot={pass:0,fail:0,unverified:0,disclosed:0,total:0},tot1={pass:0,fail:0,unverified:0,disclosed:0,total:0};
for(const t of T){const a=rd(FINAL,t,'.audit'),b=rd('audit/before-fixes',t,'.audit'),m=rd(FINAL,t,'');
  rows.push({t,a,b,cik:m&&m.entity&&m.entity.cik,name:a&&a.name});
  if(a)for(const k in tot)tot[k]+=a.summary[k]||0; if(b)for(const k in tot1)tot1[k]+=b.summary[k]||0;}
const ACC=(cik,acc)=>(acc&&/\d{10}-\d{2}-\d{6}/.test(acc))?`https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${acc.match(/\d{10}-\d{2}-\d{6}/)[0].replace(/-/g,'')}/`:null;
const fmtS=s=>s?`${s.pass} pass · ${s.fail} fail · ${s.disclosed||0} disclosed · ${s.unverified} unverified (of ${s.total})`:'no run (error)';
const FIXES=[
['Stale XBRL tag shown as current (JNJ)','JNJ OperatingIncomeLoss was last tagged for FY2014 but was displayed as LTM operating income ($21.8B, wrong). Tags whose latest period is >400 days older than the net-income fiscal year are now rejected; EBITDA / EV-EBITDA are then "not found" with the reason.','FIXED (lib/xbrl.js flowCandidates, lib/memo/fin.js)'],
['Tag fallback gave FY instead of LTM (O)','O NetIncomeLoss stops being tagged in 2026 while ProfitLoss continues; LTM fell back to the last fiscal year. The LTM builder now prefers any tag that yields a full LTM and states the tag swap in the basis text.','FIXED'],
['Successor registrant (XOM)','The ticker now maps to a new CIK (ExxonMobil Holdings, 0002115436) that has no 10-K; the memo failed. The provider now resolves the predecessor registrant (0000034088) whose filings carry the financial statements, and the memo shows a REGISTRANT NOTE.','FIXED'],
['Data lag (KO, PLD, XOM)','Most KO and PLD round-1 failures (revenue, income, EPS, cash, EV, multiples) were this: SEC companyfacts can trail the newest 10-Q by a quarter (KO newest 10-Q covers 2026-07-03, memo data as of 2026-04-03), so the memo did not match the newest filing. NOT fixed in the numbers: the final audit compares against the filing the memo cites (the older quarter) and records one DISCLOSED row per lagging company. A DATA LAG warning now appears in the memo (summary page, gaps list, JSON) whenever the newest filing is newer than the facts used.','DISCLOSED (not removable without parsing filings; warning added)'],
['Debt excluded current maturities (HD, KO)','LongTermDebtAndCapitalLeaseObligations is defined as the non-current portion; using it as total debt dropped $4.5–4.7B of current debt, understating debt and EV. It is now treated as non-current and current maturities are added.','FIXED'],
['Audit-script definition errors (not app bugs)','Two false FAILs in the auditor itself were corrected and are recorded for transparency: JPM cash (the bank cash definition CashAndDueFromBanks + InterestBearingDepositsInBanks was missing) and XOM total debt (current DebtCurrent was not added to LongTermDebtAndCapitalLeaseObligations).','FIXED in scripts/audit.js'],
['EBITDA uses only us-gaap D&A tags (MSFT, CRM)','MSFT reports D&A in a custom element (msft:DepreciationAmortizationAndOther, $38.5B) while the app uses the us-gaap "Depreciation" element ($34.3B), so EBITDA / EV/EBITDA differ by ~2%. Not changed: the memo labels the EBITDA basis and the audit records it as DISCLOSED.','KNOWN LIMITATION'],
['Price (all)','Price comes from a single unofficial free feed and cannot be verified against a filing; always flagged UNVERIFIED. Market cap / EV / P-E / multiples inherit that uncertainty.','KNOWN LIMITATION'],
['Diluted EPS LTM (all)','LTM EPS is built as FY + YTD − prior YTD EPS (an approximation; EPS is not strictly additive). Audited with the same approximation; flagged in the basis text.','KNOWN LIMITATION'],
['REIT per-share / FFO (O, PLD)','No independent EPS tag for O could be matched (UNVERIFIED). FFO is a NAREIT-style approximation from XBRL, not the company\'s reported FFO; AFFO and occupancy are not in XBRL ("not disclosed" / "not found").','KNOWN LIMITATION'],
];
// ---------- markdown
let md=`# Accuracy audit — Analyst Tools investment-memo generator

*Not investment advice. Generated ${new Date().toISOString().slice(0,10)} (America/New_York date 2026-10-04). Final results: ${LABEL}.*

## What was tested

For each of 11 companies (AAPL, MSFT, NVDA, KO, XOM, JNJ, HD, JPM, O, PLD, CRM) the memo generator's JSON output was compared with figures read **directly from the inline XBRL (iXBRL) of the SEC filings cited by the memo** — an independent parse of the EDGAR filing HTML (contexts, \`ix:nonFraction\` facts), not the \`companyfacts\` API path the app uses. Checked per company: revenue (LTM and last fiscal year), operating income, net income, diluted EPS, cash, total debt, diluted share count, market cap, enterprise value, EV/revenue, EV/EBITDA (EBITDA rebuilt as operating income + D&A), P/E, P/B-type multiples and sector metrics (banks: NII, efficiency ratio, P/B, ROE, loans, deposits; software: growth, gross margin, FCF margin, Rule of 40, SBC %, RPO; REITs: FFO, NOI, P/FFO). LTM = FY + YTD − prior-year YTD using the same tag.

Result codes: **PASS** within tolerance (0.5% for reported figures); **FAIL** discrepancy; **DISCLOSED** a difference/limit the app already states in the memo (e.g. data lag, custom D&A tag); **UNVERIFIED** no independent figure could be found (never counted as a pass). Price is a single unofficial feed and is UNVERIFIED by design.

Reproduce: \`node scripts/audit.js AAPL MSFT …\` (env \`AUDIT_BASE\`), then \`node scripts/audit-report.js\`. Raw per-company JSON: \`samples/audit/*.audit.json\` (final) and \`samples/audit/before-fixes/\` (round 1).

## Headline

| | Pass | Fail | Disclosed | Unverified | Total checks |
|---|---|---|---|---|---|
| Round 1 (v0.2.0 live, auditor v1, before fixes; XOM crashed — no checks) | ${tot1.pass} | ${tot1.fail} | ${tot1.disclosed} | ${tot1.unverified} | ${tot1.total} |
| **Final (${LABEL})** | **${tot.pass}** | **${tot.fail}** | ${tot.disclosed} | ${tot.unverified} | ${tot.total} |

The first round found real bugs (below); they were fixed and re-audited. **Passing does not mean the memo is a recommendation** — it means the extracted XBRL figures match the filing. Remaining failures and limits are listed honestly.

## Per company

| Ticker | Round 1 (before fixes) | Final |
|---|---|---|
${rows.map(r=>`| ${r.t} | ${fmtS(cnt(r.b))} | ${fmtS(cnt(r.a))} |`).join('\n')}

## Bugs found and what happened to them

| Issue | Detail | Status |
|---|---|---|
${FIXES.map(f=>`| ${f[0]} | ${f[1]} | ${f[2]} |`).join('\n')}

## Detailed checks (final run)
`;
for(const r of rows){const a=r.a;md+=`\n### ${r.t}${r.name?' — '+r.name:''}\n`;
  if(!a){md+='No audit result.\n';continue}
  md+=`SIC ${a.sic} (${a.industry}); sector module: ${a.sector}; memo as-of ${a.as_of}. ${fmtS(a.summary)}\n\n| Check | Memo | Filing (iXBRL) | Diff % | Accession | Result |\n|---|---|---|---|---|---|\n`;
  for(const c of a.checks)md+=`| ${c.label} | ${fmt(c.app,c.unit)} | ${fmt(c.independent,c.unit)} | ${c.rel==null?'—':(c.rel*100).toFixed(2)} | ${c.accession||'—'} | ${c.result} |\n`;
  const nonpass=a.checks.filter(c=>c.result!=='PASS');
  if(nonpass.length){md+='\nNon-pass notes:\n';for(const c of nonpass)md+=`- **${c.label}** — ${c.result}: ${(c.note||'').replace(/\|/g,'/')}\n`}
  if((a.warnings||[]).length){md+='\nMemo warnings shown to the user:\n';for(const w of a.warnings)md+=`- ${w}\n`}
}
md+=`\n## Remaining limitations (honest list)

- Only 11 companies / one reporting period each; passing here does not prove correctness for every filer. Companies with custom taxonomy elements, restatements, foreign private issuers (no US-GAAP XBRL) or non-calendar oddities may fail in ways not seen here.
- The audit is deterministic but shares assumptions with the app for derived metrics (LTM construction, EBITDA definition, bank/REIT formulas); those are approximations flagged UNVERIFIED/"derived" in the memo, not reported company figures (e.g. company-reported FFO, adjusted EBITDA, NIM, CET1).
- Price is a single unofficial feed (UNVERIFIED); EV, market cap, P/E, P/B, P/FFO are only as good as that price and the cited share count.
- SEC companyfacts can lag the newest filing; the memo warns (DATA LAG) but does not re-parse the newest 10-Q.
`;
fs.writeFileSync(path.join(S,'accuracy-report.md'),md);
// ---------- html
const cls=r=>({PASS:'ok',FAIL:'bad',DISCLOSED:'warn',UNVERIFIED:'warn'}[r]||'');
let h=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Accuracy audit — Analyst Tools</title><meta name="description" content="Independent audit of the memo generator's key figures against SEC filing XBRL, with failures listed.">
<link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,500;0,600;1,400;1,500&amp;family=Inter:wght@400;500;600&amp;display=swap"><meta name="theme-color" content="#07140f"><script>document.documentElement.className+=" js"</script><link rel="stylesheet" href="/app.css"></head><body>
<header class="phead"><div class="w"><p class="eyebrow">Independent audit</p><h1>Accuracy, <em>published</em> with its failures.</h1>
<p class="lede">We re-derived the memo's key figures for 11 companies from the <b>inline XBRL of the filings the memo cites</b> (an independent parse of the EDGAR filing HTML, not the API path the app uses) and compared them. Failures are listed, not hidden. Results below are for ${esc(LABEL)}. <b>Not investment advice.</b> Full report: <code>samples/accuracy-report.md</code> in the repository; method and reproduction commands in <a href="/docs#accuracy">Docs</a>.</p>
</div></header>
<main><div class="w">
<div class="pillars"><div><b>${tot.total}</b><span>Checks, 11 companies</span></div><div><b>${tot.pass}</b><span>Pass</span></div><div><b>${tot.fail}</b><span>Fail after fixes</span></div><div><b>${tot1.fail}</b><span>Fail in round 1</span></div></div>
<div style="height:34px"></div>
<div class="grid g2"><div class="card"><h3>Round 1 (v0.2.0, before fixes)</h3><p>${tot1.pass} pass · <span class="bad">${tot1.fail} fail</span> · ${tot1.disclosed} disclosed · ${tot1.unverified} unverified (of ${tot1.total}). XOM crashed (successor registrant).</p></div>
<div class="card"><h3>Final (${esc(LABEL)})</h3><p><span class="ok">${tot.pass} pass</span> · <span class="${tot.fail?'bad':'ok'}">${tot.fail} fail</span> · ${tot.disclosed} disclosed · ${tot.unverified} unverified (of ${tot.total}).</p></div></div>
<h2>Per company</h2><div class="tw"><table><tr><th class="l">Ticker</th><th class="l">Round 1</th><th class="l">Final</th></tr>
${rows.map(r=>`<tr><td class="l"><b>${r.t}</b></td><td class="l">${esc(fmtS(cnt(r.b)))}</td><td class="l">${esc(fmtS(cnt(r.a)))}</td></tr>`).join('\n')}</table></div>
<h2>Bugs found and what happened</h2><div class="tw"><table><tr><th class="l">Issue</th><th class="l">Detail</th><th class="l">Status</th></tr>
${FIXES.map(f=>`<tr><td class="l"><b>${esc(f[0])}</b></td><td class="l" style="white-space:normal">${esc(f[1])}</td><td class="l" style="white-space:normal">${esc(f[2])}</td></tr>`).join('\n')}</table></div>
<h2>Detailed checks</h2><p class="note">PASS = within 0.5%. DISCLOSED = a limit the memo itself states (data lag, custom D&amp;A tag). UNVERIFIED = no independent figure found. Accession numbers identify the cited filing (10-K/10-Q); each section links to EDGAR.</p>
`;
const L=[],A=[],D=[];const ix=(arr,v)=>{let k=arr.indexOf(v);if(k<0){k=arr.length;arr.push(v)}return k};
for(const r of rows){const a=r.a;
  if(!a){D.push({t:r.t,n:'',s:'no audit result',c:[],x:[]});continue}
  const u0=ACC(r.cik,(a.checks.find(c=>c.accession)||{}).accession);
  D.push({t:r.t,n:r.name||'',s:fmtS(a.summary),i:`SIC ${a.sic} (${a.industry}); sector module: ${a.sector}.`,k:r.cik,u:u0,
    c:a.checks.map(c=>[ix(L,c.label),fmt(c.app,c.unit),fmt(c.independent,c.unit),c.rel==null?'—':(c.rel*100).toFixed(2),c.accession?ix(A,c.accession.replace(/ \(10-[KQ]\)/g,'')):-1,c.result[0]]),
    x:a.checks.filter(c=>c.result!=='PASS').map(c=>[c.label,c.result,c.note||''])});}
h+=`<noscript><p class="note">The per-company check tables are rendered by JavaScript from embedded data. The same tables are in <code>samples/accuracy-report.md</code> in the repository.</p></noscript><div id="det"></div>
<script>const L=${JSON.stringify(L)},A=${JSON.stringify(A)},D=${JSON.stringify(D)},R={P:["PASS","ok"],F:["FAIL","bad"],D:["DISCLOSED","warn"],U:["UNVERIFIED","warn"]},e=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");document.getElementById("det").innerHTML=D.map(d=>"<details><summary>"+d.t+(d.n?" — "+e(d.n):"")+' <span class="note">'+e(d.s)+"</span></summary>"+(d.i?'<p class="note">'+e(d.i)+' Filing folders: <a href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&amp;CIK='+d.k+'&amp;type=10-&amp;dateb=&amp;owner=include&amp;count=10" rel="noopener">EDGAR filings list</a>'+(d.u?' · <a href="'+d.u+'" rel="noopener">first cited filing</a>':"")+'.</p><div class="tw"><table><tr><th>Check</th><th>Memo</th><th>Filing</th><th>Diff %</th><th>Accession</th><th>Result</th></tr>'+d.c.map(c=>"<tr><td>"+e(L[c[0]])+"</td><td>"+c[1]+"</td><td>"+c[2]+"</td><td>"+c[3]+"</td><td>"+(c[4]<0?"—":A[c[4]])+'</td><td class="'+R[c[5]][1]+'">'+R[c[5]][0]+"</td></tr>").join("")+"</table></div>"+(d.x.length?"<ul>"+d.x.map(x=>"<li><b>"+e(x[0])+"</b> — "+x[1]+": "+e(x[2])+"</li>").join("")+"</ul>":""):"")+"</details>").join("")</script>
`;
h+=`<h2>Remaining limitations</h2><ul><li>Only 11 companies and one reporting period each; passing here does not prove correctness for every filer (custom taxonomy elements, restatements, foreign filers are not covered).</li><li>Derived metrics (LTM, EBITDA, bank and REIT formulas) are approximations flagged as such; they are not company-reported figures (adjusted EBITDA, FFO/AFFO, NIM, CET1).</li><li>Price is a single unofficial free feed and is UNVERIFIED; market cap, EV and multiples inherit that.</li><li>SEC companyfacts can lag the newest filing; the memo shows a DATA LAG warning.</li></ul>
</div></main><script src="/app.js"></script><script>AT.nav('/accuracy')</script></body></html>`;
fs.writeFileSync(path.join(__dirname,'..','public','accuracy.html'),h);
console.log('written; final',tot,'round1',tot1);
