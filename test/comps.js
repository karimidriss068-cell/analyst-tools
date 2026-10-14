const {buildComps,publicResult}=require('../lib/comps');
(async()=>{const c=await buildComps({ticker:process.argv[2],peers:process.argv[3],maxPeers:6});
const j=publicResult(c,'x');console.log(JSON.stringify(j).length);
for(const r of [j.target,...j.peers])console.log(r.ticker,r.name,'| px',r.price,'mc',r.market_cap_usd_m,'ev',r.enterprise_value_usd_m,'rev',r.revenue_ltm_usd_m,'ebitda',r.ebitda_ltm_usd_m,'EV/E',r.ev_to_ebitda,'PE',r.pe_ratio,'EV/R',r.ev_to_revenue,'g',r.revenue_growth_yoy_pct,'em',r.ebitda_margin_pct,'nm',r.net_margin_pct);
console.log(JSON.stringify(j.summary_stats_peers_only.ev_to_ebitda),JSON.stringify(j.skipped_peers),j.methodology.peer_selection)})().catch(e=>console.error(e));
