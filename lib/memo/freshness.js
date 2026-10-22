'use strict';
// "As-of" dates for every memo section and a banner whenever a newer filing or earnings release exists than the data used.
const DAY = 864e5;
const d = s => (s ? Date.parse(String(s).slice(0, 10) + 'T00:00:00Z') : null);
const age = (a, b) => (d(a) != null && d(b) != null ? Math.round((d(b) - d(a)) / DAY) : null);

function buildFreshness({ fil, fin, val, moat, mg, nw, latest_quarter, today }) {
  const rf = fin && fin.rollforward;
  const ltm = fin && fin.ltm && (fin.ltm.revenue || fin.ltm.netIncome || fin.ltm.operatingIncome);
  const dataThrough = rf && rf.status === 'ROLLED' ? rf.to : ltm ? ltm.periodEnd : (fin && fin.years && fin.years[0] ? fin.years[0].end : null);
  const k = fil && fil.latest_10k, q = fil && fil.latest_10q;
  const periodic = [q, k].filter(Boolean).sort((a, b) => (a.filed < b.filed ? 1 : -1))[0] || null;
  const latestFiled = fil && fil.recent && fil.recent[0] ? fil.recent[0].filed : (periodic ? periodic.filed : null);
  const lq = latest_quarter;
  const sections = [
    { key: 'filings', title: 'Filings index', as_of: latestFiled, basis: 'newest filing of any form on the SEC index' },
    ...(rf && rf.status === 'ROLLED' ? [
      { key: 'financials_rolled', title: `LTM ${rf.rolled.map(x => x.metric).join(', ')}`, as_of: rf.to, basis: `rolled forward from the 10-Q (to ${rf.from}) with the ${rf.quarter_label || 'latest'} earnings release, 8-K filed ${rf.source && rf.source.filed}` },
      { key: 'financials', title: `LTM ${rf.kept.map(x => x.metric).join(', ')} and fiscal years`, as_of: rf.from, basis: `latest 10-Q (older than the release: ${rf.kept.map(x => x.metric + ': ' + x.why).join('; ')})` },
    ] : [{ key: 'financials', title: 'Financial statements (FY and LTM)', as_of: dataThrough, basis: ltm ? `last period end in SEC XBRL (${ltm.ltm ? 'LTM' : 'fiscal year'})` : 'latest fiscal year in SEC XBRL' }]),
    { key: 'valuation', title: 'Price and valuation', as_of: val && val.price ? val.price.as_of : null, basis: 'last close from the secondary price feed; balance sheet and share count as of the latest filing' },
    { key: 'moat', title: 'Business, segments and moat', as_of: k ? k.period : (fin && fin.years && fin.years[0] ? fin.years[0].end : null), basis: 'latest 10-K fiscal year end' },
    { key: 'management', title: 'Management and governance', as_of: mg && mg.proxy && mg.proxy.filed ? mg.proxy.filed : (fil && fil.latest_proxy ? fil.latest_proxy.filed : null), basis: 'latest proxy statement filing date' },
    { key: 'risks', title: 'Risks', as_of: k ? k.period : null, basis: 'latest 10-K Item 1A' },
    { key: 'latest_quarter', title: 'Latest quarter (earnings release)', as_of: lq && lq.source ? lq.source.filed : null, basis: lq ? 'filing date of the newest earnings 8-K' : 'no earnings release parsed' },
    { key: 'news', title: 'News and catalysts', as_of: today || null, basis: 'run date (headlines are fetched at run time)' },
  ];
  for (const s of sections) s.age_days = s.as_of && today ? age(s.as_of, today) : null;

  const banners = [];
  const out = { newer_available: false, newer_earnings: false, newer_periodic: false };
  if (lq && lq.newer_than_data && lq.banner) { out.newer_earnings = true; banners.push(lq.banner); }
  // a periodic report on EDGAR whose period is later than the data in the memo (XBRL API lag)
  if (periodic && dataThrough && periodic.period && d(periodic.period) - d(dataThrough) > 20 * DAY) {
    out.newer_periodic = true;
    banners.push(`The newest periodic report on EDGAR is the ${periodic.form} for the period ended ${periodic.period} (filed ${periodic.filed}), but the financial figures in this memo run only to ${dataThrough}. Re-run after SEC's XBRL feed catches up.`);
  }
  // data staleness by rule: latest period end older than 135 days at run time
  if (dataThrough && today && age(dataThrough, today) > 135) banners.push(`Financial data runs to ${dataThrough}, ${age(dataThrough, today)} days before this run: a newer 10-Q/10-K should exist (STALE by the 135-day rule).`);
  out.newer_available = banners.length > 0;
  return { data_through: dataThrough, today: today || null, sections, banners, ...out };
}

module.exports = { buildFreshness };
