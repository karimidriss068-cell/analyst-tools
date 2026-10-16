'use strict';
const { wrap, sendJson, baseUrl, q, ApiError } = require('../lib/http');
const { buildTearsheet } = require('../lib/tearsheet');

module.exports = wrap(async (req, res) => {
  const p = q(req);
  if (!p.ticker) throw new ApiError(400, 'missing_ticker', 'Query parameter "ticker" is required, e.g. /api/tearsheet?ticker=AAPL (PDF) or &format=json (data + PDF link).');
  const format = String(p.format || 'pdf').toLowerCase();
  if (!['pdf', 'json'].includes(format)) throw new ApiError(400, 'bad_format', 'format must be "pdf" (default) or "json".');
  const d = await buildTearsheet(p.ticker);
  const pdfUrl = `${baseUrl(req)}/api/tearsheet?ticker=${encodeURIComponent(d.company.ticker)}`;
  if (format === 'json') {
    const out = { ...d, pdf_download_url: pdfUrl, how_to_use: 'Give the user pdf_download_url (opens the one-page PDF). Summarize from the fields below only; any null/n/a figure must be reported as unavailable with the reason shown.' };
    if (String(p.points) !== '1') out.price_chart_1y = { ...d.price_chart_1y, points: undefined, points_omitted: 'add &points=1 for the daily closes' };
    return sendJson(res, 200, out, 900);
  }
  const { tearsheetPdf } = require('../lib/pdf-tearsheet');
  const buf = Buffer.from(await tearsheetPdf(d));
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="tearsheet_${d.company.ticker}.pdf"`);
  res.setHeader('Content-Length', buf.length);
  res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=3600');
  res.end(buf);
});
