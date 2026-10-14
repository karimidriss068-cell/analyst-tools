const fs=require('fs');const {buildTearsheet}=require('../lib/tearsheet');const {tearsheetPdf}=require('../lib/pdf-tearsheet');
(async()=>{for(const t of process.argv.slice(2)){const t0=Date.now();const d=await buildTearsheet(t);const b=await tearsheetPdf(d);fs.writeFileSync('/tmp/ts_'+t+'.pdf',b);console.log(t,b.length,Date.now()-t0,'ms')}})().catch(e=>console.log('ERR',e))
