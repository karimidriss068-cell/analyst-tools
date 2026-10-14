const {getFundamentals}=require('../lib/xbrl');const {resolveTicker}=require('../lib/sec');
(async()=>{for(const tk of process.argv.slice(2)){const r=await resolveTicker(tk);const f=await getFundamentals(r.cik);
const s=x=>x?{v:x.value,b:x.basis,pe:x.periodEnd,tag:x.tag,g:x.growth&&+x.growth.toFixed(4)}:null;
console.log(tk,f.name,f.sic,f.latestFiling&&f.latestFiling.form,f.latestFiling&&f.latestFiling.periodEnd);
console.log(' rev',JSON.stringify(s(f.revenue)));console.log(' oi',JSON.stringify(s(f.operatingIncome)));console.log(' da',JSON.stringify(s(f.da)));
console.log(' ebitda',JSON.stringify(f.ebitda),f.ebitdaWhy);console.log(' ni',JSON.stringify(s(f.netIncome)));console.log(' eps',JSON.stringify(s(f.epsDiluted)));
console.log(' bs',JSON.stringify(f.balance));console.log(' sh',JSON.stringify(f.shares));}})().catch(e=>console.error(e));
