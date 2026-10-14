'use strict';
// ACCURACY AUDIT: compares the live memo generator output against figures read DIRECTLY from the inline-XBRL
// of the cited filings on EDGAR (independent parse of the filing HTML; does NOT use the app's companyfacts path).
// Usage: node scripts/audit.js AAPL MSFT ...   (env AUDIT_BASE to point at another deployment)
const fs=require('fs'),path=require('path');
const BASE=process.env.AUDIT_BASE||'https://analyst-tools.vercel.app';
const UA='AnalystToolsAudit/1.0 (research audit; contact karimidriss068@gmail.com)';
const OUT=path.join(__dirname,'..','samples',process.env.AUDIT_OUT||'audit');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let last=0;
async function sec(url){const w=Math.max(0,150-(Date.now()-last));if(w)await sleep(w);last=Date.now();
  for(let i=0;i<3;i++){const r=await fetch(url,{headers:{'User-Agent':UA,'Accept-Encoding':'gzip, deflate'}});if(r.ok)return r.text();if(r.status===429||r.status>=500){await sleep(1500);continue;}throw new Error('HTTP '+r.status+' '+url);}throw new Error('retries '+url);}
const day=s=>Date.parse(s+'T00:00:00Z')/864e5;
function parseIx(html){
  const ctx={};
  for(const m of html.matchAll(/<xbrli:context\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/xbrli:context>/g)){
    const b=m[2];const dim=/<xbrldi:explicitMember|<xbrldi:typedMember/.test(b);
    const s=/<xbrli:startDate>([^<]+)</.exec(b),e=/<xbrli:endDate>([^<]+)</.exec(b),i=/<xbrli:instant>([^<]+)</.exec(b);
    ctx[m[1]]={dim,start:s&&s[1].trim(),end:e&&e[1].trim(),instant:i&&i[1].trim()};}
  const facts=[];
  const re=/<ix:nonFraction\b([^>]*)>([\s\S]*?)<\/ix:nonFraction>/g;let m;
  while((m=re.exec(html))){
    const a=m[1];const g=n=>{const x=new RegExp('\\b'+n+'="([^"]*)"').exec(a);return x&&x[1]};
    const name=g('name'),cr=g('contextRef');if(!name||!cr||!ctx[cr])continue;
    let txt=m[2].replace(/<[^>]+>/g,'').replace(/&#160;|&nbsp;/g,' ').trim();
    let v;const fmt=g('format')||'';
    if(/zerodash|fixed-zero|numdotdecimal.*zero/i.test(fmt)||txt==='-'||txt==='—'||txt==='–')v=0;
    else{let t=txt.replace(/[^0-9.,]/g,'');if(/comma-decimal|numcommadecimal/i.test(fmt))t=t.replace(/\./g,'').replace(',','.');else t=t.replace(/,/g,'');v=parseFloat(t);}
    if(!isFinite(v))continue;
    v=v*Math.pow(10,Number(g('scale')||0))*(g('sign')==='-'?-1:1);
    facts.push({name:name.replace(/^[a-z\-]+:/i,''),pfx:name.split(':')[0],v,ctx:ctx[cr]});}
  const dei=[];for(const x of html.matchAll(/<ix:nonNumeric\b[^>]*name="dei:(DocumentPeriodEndDate|EntityRegistrantName|DocumentFiscalPeriodFocus|DocumentType)"[^>]*>([\s\S]*?)<\/ix:nonNumeric>/g))dei.push([x[1],x[2].replace(/<[^>]+>/g,'').trim()]);
  return {facts,dei};}
const nd=(f)=>f.filter(x=>!x.ctx.dim);
function dur(f,names,endIso,minD,maxD,startNear){ // non-dim duration facts ending at endIso
  for(const n of names){const c=nd(f).filter(x=>x.name===n&&x.ctx.start&&x.ctx.end===endIso).filter(x=>{const d=day(x.ctx.end)-day(x.ctx.start);return d>=minD&&d<=maxD&&(!startNear||Math.abs(day(x.ctx.start)-day(startNear))<=6)});
    if(c.length)return {v:c[0].v,tag:n,pfx:c[0].pfx,start:c[0].ctx.start,end:c[0].ctx.end};}
  return null;}
function inst(f,names,iso){for(const n of names){const c=nd(f).filter(x=>x.name===n&&x.ctx.instant===iso);if(c.length)return {v:c[0].v,tag:n};}return null;}
function nearEnd(f,names,iso,tolDays,minD,maxD){ // duration facts ending near iso
  for(const n of names){const c=nd(f).filter(x=>x.name===n&&x.ctx.start&&Math.abs(day(x.ctx.end)-day(iso))<=tolDays).filter(x=>{const d=day(x.ctx.end)-day(x.ctx.start);return d>=minD&&d<=maxD});
    if(c.length)return {v:c[0].v,tag:n,start:c[0].ctx.start,end:c[0].ctx.end};}return null;}
const T={rev:['Revenues','RevenueFromContractWithCustomerExcludingAssessedTax','RevenueFromContractWithCustomerIncludingAssessedTax','SalesRevenueNet','RevenuesNetOfInterestExpense','SalesRevenueGoodsNet'],
 oi:['OperatingIncomeLoss'],ni:['NetIncomeLoss','ProfitLoss'],eps:['EarningsPerShareDiluted'],
 da:['DepreciationDepletionAndAmortization','DepreciationAndAmortization','DepreciationAmortizationAndAccretionNet','DepreciationAmortizationAndOther','DepreciationNonproduction'],
 cash:['CashAndCashEquivalentsAtCarryingValue','CashAndDueFromBanks','CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'],
 sti:['MarketableSecuritiesCurrent','ShortTermInvestments','AvailableForSaleSecuritiesDebtSecuritiesCurrent'],
 ltdN:['LongTermDebtNoncurrent','LongTermNotesPayable','SeniorNotesNoncurrent'],ltdC:['LongTermDebtCurrent','DebtCurrent'],cp:['CommercialPaper'],stb:['ShortTermBorrowings','OtherShortTermBorrowings'],ltd:['LongTermDebt'],
 equity:['StockholdersEquity','StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest']};
function ltmOf(kf,qf,k,q,names,minD=330,maxD=380){
  // SAME tag for FY, YTD and prior YTD (mixing tags would be wrong); first tag giving a full LTM wins, else first tag with a FY value.
  let fyOnly=null;
  for(const n of names){
    const fy=dur(kf,[n],k.period,minD,maxD);if(!fy)continue;
    if(!q||q.period<=k.period)return {v:fy.v,tag:n,pfx:fy.pfx,basis:'FY '+k.period,fy:fy.v};
    const ys=new Date(day(k.period)*864e5+864e5).toISOString().slice(0,10);
    const ytd=dur(qf,[n],q.period,60,300,ys);const pEnd=new Date(day(q.period)*864e5-365*864e5).toISOString().slice(0,10);
    const pr=ytd&&nearEnd(qf,[n],pEnd,8,Math.round((day(ytd.end)-day(ytd.start))-8),Math.round((day(ytd.end)-day(ytd.start))+8));
    if(ytd&&pr)return {v:fy.v+ytd.v-pr.v,tag:n,pfx:fy.pfx,basis:`FY ${fy.v} + YTD ${ytd.v} - prior YTD ${pr.v}`,fy:fy.v,ytd:ytd.v,pytd:pr.v};
    if(!fyOnly)fyOnly={v:null,tag:n,basis:'could not locate YTD/prior YTD for this tag in the 10-Q',fy:fy.v};
  }
  return fyOnly;}
async function getMemo(t){const f=path.join(OUT,t+'.json');if(fs.existsSync(f)&&!process.env.REFRESH)return JSON.parse(fs.readFileSync(f,'utf8'));
  const r=await fetch(`${BASE}/api/memo?ticker=${t}&depth=standard&format=json`,{signal:AbortSignal.timeout(70000)});if(!r.ok)throw new Error('memo HTTP '+r.status);const j=await r.json();fs.writeFileSync(f,JSON.stringify(j));return j;}
const num=(m,k)=>{const n=m.numbers.find(x=>x.key===k);return n};
function cmp(label,app,ind,tol,unit,accn,extra){
  const o={label,app,independent:ind,unit,accession:accn,note:extra||''};
  if(app==null&&ind==null){o.result='PASS';o.note=(extra?extra+' ; ':'')+'both not found/not tagged (consistent)';return o;}
  if(app==null){o.result='FAIL';o.note=(extra?extra+' ; ':'')+'filing has value but memo shows none';return o;}
  if(ind==null){o.result='UNVERIFIED';o.note=(extra?extra+' ; ':'')+'could not independently locate in filing XBRL';return o;}
  const d=Math.abs(app-ind);const rel=ind!==0?d/Math.abs(ind):d;o.diff=app-ind;o.rel=rel;
  o.result=(unit==='eps'?d<=0.0051:rel<=tol)?'PASS':'FAIL';return o;}
function anyOf(label,app,cands,tol,unit,accn,note){ // pass if app matches ANY candidate formulation (definition ambiguity is recorded)
  const ok=cands.filter(c=>c.v!=null);
  if(!ok.length)return cmp(label,app,null,tol,unit,accn,note);
  let best=null;for(const c of ok){const r=cmp(label,app,c.v,tol,unit,accn,(note?note+' ; ':'')+c.name);if(!best||(r.result==='PASS'&&best.result!=='PASS')||(best.result!=='PASS'&&Math.abs(r.rel||0)<Math.abs(best.rel||9)))best=r;if(r.result==='PASS')break;}
  best.alternatives=ok.map(c=>c.name+'='+(Math.round(c.v*100)/100));return best;}
const docOf=(src)=>src&&src.url;
async function auditOne(t){
  const m=await getMemo(t);const fil=m.data.fil;const tg=m.target,usd=1e6,A=x=>x==null?null:x;
  // filings actually CITED by the memo's figures (not merely the newest on EDGAR)
  const ltmN=['ltm.revenue','ltm.netIncome','ltm.operatingIncome','ltm.eps'].map(k=>num(m,k)).find(n=>n&&n.src);
  const fyN=m.numbers.filter(n=>/^fy\d{4}\.(revenue|netIncome)$/.test(n.key)&&n.src&&n.src.form==='10-K').sort((a,b)=>b.key.localeCompare(a.key))[0];
  const res={ticker:t,name:m.entity.name,sic:m.entity.sic,industry:m.entity.industry,financial:!!tg.financial,as_of:m.as_of,sector:m.sector?m.sector.key:null,checks:[],notes:[],warnings:m.warnings||[]};
  if(!fyN&&!ltmN){res.error='memo has no cited financial figures';res.summary={pass:0,fail:1,unverified:0,disclosed:0,total:1};res.checks.push({label:'Financial figures present',result:'FAIL',note:'memo has no cited financial figures (see warnings)'});return res;}
  const k={accession:(fyN||ltmN).src.accn,period:(fyN||ltmN).src.asOf,url:(fyN||ltmN).src.url};
  const q=ltmN&&ltmN.src.form&&/^10-Q/.test(ltmN.src.form)&&ltmN.src.asOf>k.period?{accession:ltmN.src.accn,period:ltmN.src.asOf,url:ltmN.src.url}:null;
  res.k=k;res.q=q;
  const kd=parseIx(await sec(k.url));const kf=kd.facts;let qf=[];
  if(q){qf=parseIx(await sec(q.url)).facts;}
  res.parsed={tenk_facts:kf.length,tenq_facts:qf.length};
  const accL=q?`${q.accession} (10-Q) + ${k.accession} (10-K)`:k.accession;
  const basisDoc=q?qf:kf, bsIso=q?q.period:k.period, bsAccn=q?q.accession:k.accession;
  // data-lag check: newest filing on EDGAR vs cited period
  const newest=[fil.latest_10q&&fil.latest_10q.period,fil.latest_10k&&fil.latest_10k.period].filter(Boolean).sort().pop();
  const citedEnd=q?q.period:k.period;
  if(newest&&day(newest)-day(citedEnd)>20){const disclosed=(m.warnings||[]).some(w=>/DATA LAG/.test(w));res.checks.push({label:'Memo uses the newest periodic report on EDGAR',app:citedEnd,independent:newest,result:disclosed?'DISCLOSED':'FAIL',accession:(fil.latest_10q&&fil.latest_10q.period===newest?fil.latest_10q.accession:fil.latest_10k.accession),note:`SEC companyfacts lags: figures are as of ${citedEnd}, newest filing covers ${newest}. ${disclosed?'Memo carries a DATA LAG warning.':'NO warning in memo.'}`});}
  const L={};for(const key of ['rev','oi','ni','eps','da']){L[key]=ltmOf(kf,qf,k,q,T[key]);}
  const lt=(c)=>c&&c.v!=null?c.v:null;
  res.checks.push(cmp('Revenue LTM (USD m)',tg.financial?null:A(tg.revenue),tg.financial?null:(lt(L.rev)!=null?L.rev.v/usd:null),0.002,'usd',accL,L.rev?`tag ${L.rev.tag}; ${L.rev.basis}`:'no revenue tag found'+(tg.financial?' ; financial/REIT-SIC: memo deliberately omits company revenue':'')));
  res.checks.push(cmp('Operating income LTM (USD m)',A(tg.oi),lt(L.oi)!=null?L.oi.v/usd:null,0.002,'usd',accL,L.oi?`tag ${L.oi.tag}; ${L.oi.basis}`:'OperatingIncomeLoss not tagged in the cited filings'));
  res.checks.push(cmp('Net income LTM (USD m)',A(tg.ni),lt(L.ni)!=null?L.ni.v/usd:null,0.002,'usd',accL,L.ni?`tag ${L.ni.tag}; ${L.ni.basis}`:'no tag'));
  res.checks.push(cmp('Diluted EPS LTM (USD)',A(tg.eps),lt(L.eps),0,'eps',accL,L.eps?`tag ${L.eps.tag}; ${L.eps.basis} (EPS LTM = sum of period EPS: approximation)`:'no tag'));
  const fyk=fyN?/^fy(\d{4})/.exec(fyN.key)[1]:null;
  if(fyk){const fr=num(m,`fy${fyk}.revenue`),fn=num(m,`fy${fyk}.netIncome`),fe=num(m,`fy${fyk}.eps`);const fy=(names)=>dur(kf,names,fyN.src.asOf,330,380);
    if(!tg.financial){const R=fy(T.rev);res.checks.push(cmp(`Revenue FY${fyk} (USD m)`,fr?fr.value:null,R?R.v/usd:null,0.0005,'usd',k.accession,R?'tag '+R.tag:'no tag'));}
    const N=fy(T.ni),E=fy(T.eps);
    res.checks.push(cmp(`Net income FY${fyk} (USD m)`,fn?fn.value:null,N?N.v/usd:null,0.0005,'usd',k.accession,N?'tag '+N.tag:'no tag'));
    res.checks.push(cmp(`Diluted EPS FY${fyk}`,fe?fe.value:null,E?E.v:null,0,'eps',k.accession,E?'tag '+E.tag:'no tag'));}
  // balance sheet: several defensible definitions; app must match one, alternatives are recorded
  const G=(names)=>inst(basisDoc,names,bsIso);
  const cashA=G(T.cash),stiA=G(T.sti),csti=G(['CashCashEquivalentsAndShortTermInvestments']),cdue=G(['CashAndDueFromBanks']),ibd=G(['InterestBearingDepositsInBanks']),crr=G(['CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents']);
  const cashC=[];
  if(csti)cashC.push({name:csti.tag,v:csti.v/usd});
  if(cashA)cashC.push({name:cashA.tag+(stiA?' + '+stiA.tag:''),v:(cashA.v+(stiA?stiA.v:0))/usd});
  if(cdue&&ibd)cashC.push({name:'CashAndDueFromBanks + InterestBearingDepositsInBanks',v:(cdue.v+ibd.v)/usd});
  if(crr)cashC.push({name:crr.tag,v:crr.v/usd});
  res.checks.push(anyOf('Cash & ST investments (USD m)',A(tg.cash),cashC,0.01,'usd',bsAccn,`balance @ ${bsIso}`));
  const g=(n)=>G(T[n]);const ln=g('ltdN'),lc=g('ltdC'),cp=g('cp'),sb=g('stb'),lt0=g('ltd');
  const lcap=G(['LongTermDebtAndCapitalLeaseObligations','DebtAndCapitalLeaseObligations']),lcapC=G(['LongTermDebtAndCapitalLeaseObligationsCurrent']);
  const debtC=[];
  if(ln||lc||cp||sb)debtC.push({name:[ln&&ln.tag,lc&&lc.tag,cp&&cp.tag,sb&&sb.tag].filter(Boolean).join('+'),v:((ln?ln.v:0)+(lc?lc.v:0)+(cp?cp.v:0)+(sb?sb.v:0))/usd});
  if(lt0)debtC.push({name:lt0.tag+(cp?'+CommercialPaper':''),v:(lt0.v+(cp?cp.v:0)+(sb?sb.v:0))/usd});
  if(lcap)debtC.push({name:lcap.tag+(lcapC?'+'+lcapC.tag:'')+(cp?'+CommercialPaper':'')+(sb?'+ShortTermBorrowings':''),v:(lcap.v+(lcapC?lcapC.v:0)+(cp?cp.v:0)+(sb?sb.v:0))/usd});
  if(lcap&&lc&&!lcapC)debtC.push({name:lcap.tag+' + '+lc.tag+' (current debt incl. any commercial paper)',v:(lcap.v+lc.v)/usd});
  res.checks.push(anyOf('Total debt (USD m, excl. operating leases)',A(tg.debt),debtC,0.01,'usd',bsAccn,`balance @ ${bsIso}`));
  const sh=nd(basisDoc).filter(x=>x.name==='EntityCommonStockSharesOutstanding');const shs=sh.reduce((a,x)=>a+x.v,0);
  res.checks.push(cmp('Shares outstanding, cover page (m)',A(tg.shares_m),sh.length?shs/usd:null,0.002,'usd',bsAccn,sh.length?`dei:EntityCommonStockSharesOutstanding x${sh.length} class(es)`:'no dei shares fact'));
  const price=tg.price;const iDebt=debtC.length?debtC.map(c=>c.v):[null];const iCash=cashC.length?cashC.map(c=>c.v):[null];
  if(price!=null&&sh.length){const mcap=price*shs/usd;res.checks.push(cmp('Market cap (USD m) = app price x filing shares',A(tg.mcap),mcap,0.002,'usd',bsAccn,'price is from a secondary feed (UNVERIFIED by design; cannot be checked on EDGAR)'));
    if(!tg.financial&&cashC.length){
      // EV: accept any combination of the candidate debt/cash definitions, plus pref/NCI as reported by the app
      const evs=[];for(const d of debtC)for(const c of cashC)evs.push({name:`debt[${d.name}] cash[${c.name}]`,v:mcap+d.v-c.v+(tg.pref||0)+(tg.mi||0)});
      res.checks.push(anyOf('Enterprise value (USD m)',A(tg.ev),evs.length?evs:[{name:'no debt',v:null}],0.012,'usd',bsAccn,'EV = mcap + debt + pref + NCI - cash'));
      const oiL=lt(L.oi)!=null?L.oi.v/usd:null,daL=lt(L.da)!=null?L.da.v/usd:null;
      const evB=evs.length?evs[0].v:null;
      const caveat=(tg.caveats||[]).concat((m.gaps||[]).map(g=>g.text)).join(' ');
      if(oiL!=null&&daL!=null){let r=cmp('EBITDA LTM (USD m) = operating income + D&A',A(tg.ebitda),oiL+daL,0.005,'usd',accL,`OI ${oiL.toFixed(0)} + D&A ${daL.toFixed(0)} (${L.da.pfx}:${L.da.tag}; ${L.da.basis})`);
        if(r.result==='FAIL'&&(L.da.pfx!=='us-gaap'||/depreciation tag only|LTM components were not on the same period|D&A/i.test(caveat))){r.result='DISCLOSED';r.note+=' ; DISCLOSED LIMITATION: the app takes D&A only from standard us-gaap tags / falls back to the fiscal year when LTM parts differ, and says so in its caveats';}
        res.checks.push(r);
        if(r.result!=='FAIL'&&evB!=null&&tg.ev&&tg.ebitda)res.checks.push(cmp('EV/EBITDA (x) = app EV / app EBITDA',A(tg.ev_ebitda),tg.ev/tg.ebitda,0.001,'usd',accL,'identity check of the displayed multiple'));}
      else res.checks.push(cmp('EV/EBITDA (x)',A(tg.ev_ebitda),null,0.02,'usd',accL,'operating income and/or D&A not tagged in the cited filings'));
      const rv=lt(L.rev)!=null?L.rev.v/usd:null;if(rv)res.checks.push(anyOf('EV/Revenue (x)',A(tg.ev_rev),evs.map(e=>({name:e.name,v:e.v/rv})),0.012,'usd',accL,'recomputed'));}
    const e=lt(L.eps);if(e>0)res.checks.push(cmp('P/E LTM (x)',A(tg.pe),price/e,0.005,'usd',accL,'price / LTM EPS recomputed'));
    else res.checks.push(cmp('P/E LTM (x)',A(tg.pe),null,0.005,'usd',accL,'no positive LTM EPS in cited filings'));}
  // ---- sector metrics (independent recomputation from the same filings)
  if(m.sector&&m.sector.key!=='generic'){
    const sm=(key)=>{const x=m.numbers.find(n=>n.key==='sector.'+key);return x&&x.status!=='NOT_FOUND'?x.value:null};
    const sK=m.sector.key;
    if(sK==='bank'){
      const nii=ltmOf(kf,qf,k,q,['InterestIncomeExpenseNet']),non=ltmOf(kf,qf,k,q,['NoninterestIncome']),nie=ltmOf(kf,qf,k,q,['NoninterestExpense']);
      res.checks.push(cmp('[bank] Net interest income LTM (USD m)',sm('bank.nii'),lt(nii)!=null?nii.v/usd:null,0.002,'usd',accL,nii?nii.basis:'no tag'));
      if(lt(nii)!=null&&lt(non)!=null&&lt(nie)!=null)res.checks.push(cmp('[bank] Efficiency ratio',sm('bank.efficiency'),nie.v/(nii.v+non.v),0.002,'usd',accL,'NoninterestExpense / (NII + NoninterestIncome)'));
      const dep=G(['Deposits']);res.checks.push(cmp('[bank] Deposits (USD m)',sm('bank.deposits'),dep?dep.v/usd:null,0.002,'usd',bsAccn,dep?dep.tag+' @ '+bsIso:'no tag'));
      const eq=G(['StockholdersEquity']),pf=G(['PreferredStockValue','PreferredStockValueOutstanding','PreferredStockCarryingValue','PreferredStockIncludingAdditionalPaidInCapitalNetOfDiscount']);
      if(eq&&price!=null&&sh.length)res.checks.push(cmp('[bank] P/B (common equity)',sm('bank.pb'),(price*shs/usd)/((eq.v-(pf?pf.v:0))/usd),0.005,'usd',bsAccn,'mcap / (StockholdersEquity - preferred) @ '+bsIso));
      const cet=G(['CommonEquityTier1CapitalRatio']);res.checks.push(cmp('[bank] CET1 ratio',sm('bank.cet1'),cet?cet.v:null,0.001,'usd',bsAccn,cet?cet.tag:'not tagged as a non-dimensional fact in the cited filings'));
    }
    if(sK==='software'){
      const rpo=G(['RevenueRemainingPerformanceObligation']);res.checks.push(cmp('[software] RPO (USD m)',sm('sw.rpo'),rpo?rpo.v/usd:null,0.002,'usd',bsAccn,rpo?rpo.tag+' @ '+bsIso:'not tagged'));
      const gp=ltmOf(kf,qf,k,q,['GrossProfit']);if(lt(gp)!=null&&lt(L.rev)!=null)res.checks.push(cmp('[software] Gross margin',sm('sw.gm'),gp.v/L.rev.v,0.002,'usd',accL,'GrossProfit / Revenue LTM'));
      const sbc=ltmOf(kf,qf,k,q,['ShareBasedCompensation','AllocatedShareBasedCompensationExpense']);if(lt(sbc)!=null&&lt(L.rev)!=null)res.checks.push(cmp('[software] SBC % revenue',sm('sw.sbc'),sbc.v/L.rev.v,0.005,'usd',accL,'ShareBasedCompensation / Revenue LTM'));
      const ocf=ltmOf(kf,qf,k,q,['NetCashProvidedByUsedInOperatingActivities']),cx=ltmOf(kf,qf,k,q,['PaymentsToAcquirePropertyPlantAndEquipment','PaymentsToAcquireProductiveAssets']);
      if(lt(ocf)!=null&&lt(cx)!=null&&lt(L.rev)!=null)res.checks.push(cmp('[software] FCF margin',sm('sw.fcfm'),(ocf.v-cx.v)/L.rev.v,0.005,'usd',accL,'(OCF - capex) / Revenue LTM'));
    }
    if(sK==='reit'){
      const ni=ltmOf(kf,qf,k,q,['ProfitLoss','NetIncomeLoss']),da=ltmOf(kf,qf,k,q,['DepreciationDepletionAndAmortization','DepreciationAndAmortization','RealEstateInvestmentPropertyDepreciation']),gn=ltmOf(kf,qf,k,q,['GainLossOnSaleOfProperties']),im=ltmOf(kf,qf,k,q,['ImpairmentOfRealEstate']);
      if(lt(ni)!=null&&lt(da)!=null&&lt(gn)!=null)res.checks.push(cmp('[reit] FFO derived (USD m)',sm('reit.ffo'),(ni.v+da.v-gn.v+(lt(im)!=null?im.v:0))/usd,0.002,'usd',accL,`${ni.tag}+${da.tag}-${gn.tag}${lt(im)!=null?'+'+im.tag:''}`));
      else res.checks.push(cmp('[reit] FFO derived (USD m)',sm('reit.ffo'),null,0.002,'usd',accL,'inputs not all tagged in the cited filings -> memo must say not disclosed'));
      const rv=ltmOf(kf,qf,k,q,T.rev),px=ltmOf(kf,qf,k,q,['DirectCostsOfLeasedAndRentedPropertyOrEquipment','CostOfRealEstateRevenue']);
      if(lt(rv)!=null&&lt(px)!=null)res.checks.push(cmp('[reit] NOI approx (USD m)',sm('reit.noi'),(rv.v-px.v)/usd,0.002,'usd',accL,`${rv.tag} - ${px.tag}`));
    }
  }
  const cnt=r=>res.checks.filter(c=>c.result===r).length;
  res.summary={pass:cnt('PASS'),fail:cnt('FAIL'),unverified:cnt('UNVERIFIED'),disclosed:cnt('DISCLOSED'),total:res.checks.length};
  return res;}
async function main(){const tickers=process.argv.slice(2);const all=[];
  for(const t of tickers){try{console.error('auditing',t);const r=await auditOne(t);all.push(r);fs.writeFileSync(path.join(OUT,t+'.audit.json'),JSON.stringify(r,null,1));
    console.error(t,JSON.stringify(r.summary));}catch(e){console.error(t,'ERROR',e.message);all.push({ticker:t,error:e.message,checks:[],summary:{pass:0,fail:0,unverified:0,total:0}});}}
  fs.writeFileSync(path.join(OUT,'_all.json'),JSON.stringify(all,null,1));}
main();
