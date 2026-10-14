// Renders pdf/docx/xlsx locally from a saved memo JSON (GET /api/memo?...&format=json): node scripts/render-local.js memo.json outPrefix [accentHex]
const fs = require('fs'); const [file, out, accent] = process.argv.slice(2);
const memo = JSON.parse(fs.readFileSync(file));
const { sanitizeSettings } = require('../lib/memo/settings'); const sector = require('../lib/memo/sector'); const D = require('../lib/memo/docmodel');
(async () => {
  const settings = sanitizeSettings(accent ? { accent, firm: 'Northwind Research' } : {});
  const model = sector.injectDoc(D.build(memo, settings, { prior: null }), memo);
  const r = await require('../lib/memo/render-pdf').renderPdf(model, memo, settings); fs.writeFileSync(out + '.pdf', Buffer.from(r.bytes)); console.log('pdf pages', r.pages);
  fs.writeFileSync(out + '.docx', await require('../lib/memo/render-docx').renderDocx(model, memo, settings));
  fs.writeFileSync(out + '.xlsx', await require('../lib/memo/render-xlsx').renderXlsx(memo, settings)); console.log('ok');
})().catch(e => { console.error(e); process.exit(1); });
