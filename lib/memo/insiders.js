'use strict';
// Insider (Form 4) activity from EDGAR. Counts come from the filing index; direction/size from parsing the Form 4 XML of the N most recent filings.
const { filingRows } = require('../filings');
const { filingUrl, pmap } = require('../sec');

const tag = (x, n) => { const m = x.match(new RegExp('<' + n + '>\\s*([\\s\\S]*?)\\s*</' + n + '>', 'i')); return m ? m[1].trim() : ''; };
const val = (x, n) => { const b = tag(x, n); const v = tag(b, 'value'); return v || b; };

function parseForm4(xml) {
  const owner = tag(xml, 'rptOwnerName');
  const rel = tag(xml, 'reportingOwnerRelationship');
  const title = tag(rel, 'officerTitle');
  const isDirector = /<isDirector>\s*(1|true)/i.test(rel), isOfficer = /<isOfficer>\s*(1|true)/i.test(rel), tenPct = /<isTenPercentOwner>\s*(1|true)/i.test(rel);
  const txns = [...xml.matchAll(/<nonDerivativeTransaction>([\s\S]*?)<\/nonDerivativeTransaction>/gi)].map(m => {
    const b = m[1];
    const shares = Number(val(b, 'transactionShares')), price = Number(val(b, 'transactionPricePerShare'));
    return { date: val(b, 'transactionDate'), code: tag(tag(b, 'transactionCoding'), 'transactionCode'), shares: isFinite(shares) ? shares : null, price: isFinite(price) && price > 0 ? price : null, ad: val(b, 'transactionAcquiredDisposedCode') };
  });
  return { owner, title: title || (isDirector ? 'Board member' : tenPct ? '10% owner' : ''), isOfficer, isDirector, txns };
}

async function insiderActivity(prov, ent, sub, { parseN = 20, days = 365, today = new Date() } = {}) {
  const rows = filingRows(sub).filter(r => r.form === '4' || r.form === '4/A');
  const cutoff = new Date(today.getTime() - days * 86400e3).toISOString().slice(0, 10);
  const inWin = rows.filter(r => r.filed >= cutoff);
  const recentList = sub.filings && sub.filings.recent ? sub.filings.recent.form.length : 0;
  const oldestIndexed = filingRows(sub).slice(-1)[0];
  const covers = !oldestIndexed || oldestIndexed.filed <= cutoff; // does the recent index reach back the whole window?
  const out = { window_days: days, form4_filings_in_window: inWin.length, index_covers_window: covers, latest_filed: inWin[0] ? inWin[0].filed : null, parsed: null, officers: [], links: { latest: inWin[0] ? filingUrl(ent.cik, inWin[0].accession) : null } };
  if (!parseN || !inWin.length || typeof prov.fetchText !== 'function') return out;
  const sample = inWin.slice(0, parseN);
  const res = await pmap(sample, 5, async r => {
    const doc = r.primaryDoc.replace(/^xsl[^/]+\//, '');
    const xml = await prov.fetchText(filingUrl(ent.cik, r.accession) + doc);
    return { r, p: parseForm4(xml) };
  });
  const agg = { filings_parsed: 0, open_market_buys: { n: 0, shares: 0, usd: 0 }, open_market_sells: { n: 0, shares: 0, usd: 0 }, tax_withholding_F: { n: 0, shares: 0 }, awards_A: { n: 0, shares: 0 }, other: { n: 0, shares: 0 }, failed: 0 };
  const officers = new Map();
  for (const x of res) {
    if (!x.ok) { agg.failed++; continue; }
    agg.filings_parsed++;
    const { r, p } = x.v;
    if (p.owner && (p.title || p.isOfficer) && !officers.has(p.owner)) officers.set(p.owner, { name: p.owner, title: p.title || 'Officer', example_filing: filingUrl(ent.cik, r.accession) + `${r.accession}-index.htm`.replace(/^/, ''), filed: r.filed });
    for (const t of p.txns) {
      const sh = t.shares || 0, usd = t.price ? sh * t.price : 0;
      if (t.code === 'P') { agg.open_market_buys.n++; agg.open_market_buys.shares += sh; agg.open_market_buys.usd += usd; }
      else if (t.code === 'S') { agg.open_market_sells.n++; agg.open_market_sells.shares += sh; agg.open_market_sells.usd += usd; }
      else if (t.code === 'F') { agg.tax_withholding_F.n++; agg.tax_withholding_F.shares += sh; }
      else if (t.code === 'A') { agg.awards_A.n++; agg.awards_A.shares += sh; }
      else { agg.other.n++; agg.other.shares += sh; }
    }
  }
  agg.sample_note = `Parsed the ${agg.filings_parsed} most recent of ${inWin.length} Form 4 filings in the last ${days} days (P = open-market purchase, S = open-market sale, F = tax withholding on vesting, A = award/grant).`;
  out.parsed = agg;
  out.officers = [...officers.values()].slice(0, 8).map(o => ({ ...o, example_filing: o.example_filing }));
  return out;
}
module.exports = { insiderActivity, parseForm4 };
