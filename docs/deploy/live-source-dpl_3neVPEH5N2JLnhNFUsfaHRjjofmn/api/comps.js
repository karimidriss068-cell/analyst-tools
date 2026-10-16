'use strict';
const { wrap, sendJson, sendFile, baseUrl, q, ApiError, DISCLAIMER } = require('../lib/http');
const { buildComps, publicResult } = require('../lib/comps');
const { listPeerCandidates } = require('../lib/peers');
const { resolveFilerEntity } = require('../lib/sec');
const { getFundamentals, SIC_FINANCIAL } = require('../lib/xbrl');

module.exports = wrap(async (req, res) => {
  const p = q(req);
  const ticker = p.ticker;
  if (!ticker) throw new ApiError(400, 'missing_ticker', 'Query parameter "ticker" is required, e.g. /api/comps?ticker=AAPL');
  // Goal 5 starter: scored peer candidate list (editable UI can pin via ?peers=)
  if (p.candidates === '1' || p.candidates === 'true') {
    const ent = await resolveFilerEntity(ticker);
    const f = await getFundamentals(ent.cik);
    if (!f.sic) throw new ApiError(422, 'no_sic', 'Target has no SIC code on EDGAR, so SIC-based peer candidates cannot be listed; supply peers explicitly.');
    const financial = SIC_FINANCIAL(f.sic);
    const listed = await listPeerCandidates({
      sic: f.sic, cik: ent.cik, financial,
      targetSizeFallback: f.revenue && f.revenue.value != null ? f.revenue.value : null,
      limit: p.limit || 25,
    });
    return sendJson(res, 200, {
      ok: true, ticker: (ent.ticker || ticker).toUpperCase(), cik: ent.cik, sic: f.sic,
      industry: f.sicDescription || null, ...listed, disclaimer: DISCLAIMER,
    }, 900);
  }
  const c = await buildComps({ ticker, peers: p.peers, maxPeers: p.max_peers });
  const qs = new URLSearchParams({ ticker: c.target.ticker });
  if (p.peers) qs.set('peers', p.peers);
  if (p.max_peers) qs.set('max_peers', p.max_peers);
  const exportUrl = `${baseUrl(req)}/api/comps/export?${qs}`;
  if (p.format === 'xlsx') {
    const { compsWorkbook } = require('../lib/excel-comps');
    const buf = Buffer.from(await compsWorkbook(c));
    return sendFile(res, buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `comps_${c.target.ticker}.xlsx`, 900);
  }
  sendJson(res, 200, publicResult(c, exportUrl), 900);
});
