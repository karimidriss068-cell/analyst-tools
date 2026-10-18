// Writes selected pages of a PDF as PNG (macOS sips): node scripts/pdf-pages.js in.pdf outPrefix 1,2,9
const fs = require('fs'), { execFileSync } = require('child_process'), { PDFDocument } = require('pdf-lib'), os = require('os'), path = require('path');
(async () => {
  const [inp, prefix, pages] = process.argv.slice(2);
  const src = await PDFDocument.load(fs.readFileSync(inp));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pdfp-'));
  for (const n of pages.split(',').map(Number)) {
    if (n < 1 || n > src.getPageCount()) continue;
    const d = await PDFDocument.create(); const [p] = await d.copyPages(src, [n - 1]); d.addPage(p);
    const tmp = path.join(dir, `p${n}.pdf`); fs.writeFileSync(tmp, await d.save());
    execFileSync('sips', ['-s', 'format', 'png', '--resampleWidth', '1100', tmp, '--out', `${prefix}-p${n}.png`], { stdio: 'ignore' });
  }
  console.log('pages in pdf:', src.getPageCount());
})();
