'use strict';
const { wrap, sendJson, sendFile, baseUrl, q, readBody, ApiError } = require('../lib/http');
const { buildPortfolio, publicResult, exportQuery } = require('../lib/portfolio');

module.exports = wrap(async (req, res) => {
  const p = q(req);
  let inp;
  if (req.method === 'POST') {
    let b;
    try { b = await readBody(req); } catch (_) { b = ''; }
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch (_) { throw new ApiError(400, 'bad_json', 'Request body must be JSON: {"holdings":[{"ticker":"AAPL","shares":10}],"benchmark":"SPY"} or {"csv":"ticker,shares\\nAAPL,10"}.'); } }
    if (!b || typeof b !== 'object') throw new ApiError(400, 'bad_json', 'Request body must be a JSON object.');
    inp = { holdings: b.holdings, csv: b.csv, benchmark: b.benchmark, sector_map: b.sector_map, units: b.units };
  } else if (req.method === 'GET') {
    inp = { holdings: p.holdings, csv: p.csv, benchmark: p.benchmark, units: p.units };
    if (p.sector_map) { try { inp.sector_map = JSON.parse(p.sector_map); } catch (_) { throw new ApiError(400, 'bad_sector_map', 'sector_map must be JSON like {"AAPL":"Technology"}.'); } }
  } else throw new ApiError(405, 'method_not_allowed', 'Use GET or POST.');
  const r = await buildPortfolio(inp);
  const url = `${baseUrl(req)}/api/portfolio?${exportQuery(r, r.benchmark.ticker)}`;
  if (String(p.format).toLowerCase() === 'xlsx') {
    const { portfolioWorkbook } = require('../lib/excel-portfolio');
    const buf = Buffer.from(await portfolioWorkbook(r));
    return sendFile(res, buf, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'portfolio_review.xlsx', 0);
  }
  sendJson(res, 200, publicResult(r, url));
});
