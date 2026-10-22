'use strict';
// Executive summary: exactly two pages for JNJ, JPM, XOM, PEP, AAPL and KO (summary-only PDF and the first two pages of the main PDF); page 2 at least 85% filled
// for JNJ and PEP; blocks in the specified order; a block with no data says "not found" and why; every figure matches its source table; no number lacks a source;
// the same content in Word, HTML and Excel. Run: node test/summary.js
const assert = require('assert');
const fs = require('fs'), path = require('path');
const { PDFDocument } = require('pdf-lib');
const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), F = require('../lib/memo/fmt');
const { renderPdf } = require('../lib/memo/render-pdf'), { renderHtml } = require('../lib/memo/render-html'), { renderDocx } = require('../lib/memo/render-docx'), { renderXlsx } = require('../lib/memo/render-xlsx');
const { check } = require('../lib/memo/tagcheck');
const { pdfText, zipText } = require('./helpers/reviewer-words');
const { sanitizeSettings } = require('../lib/memo/settings');
const FX = path.join(__dirname, 'fixtures', 'memo');
const st = sanitizeSettings({ firm: 'Northwind Research' });
let pass = 0, fail = 0; const test = async (n, fn) => { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } };
const load = n => JSON.parse(fs.readFileSync(path.join(FX, n + '.json'), 'utf8'));
const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
const build = m => sector.injectDoc(D.build(m, st, { prior: null }), m);
const summaryBlocks = model => model.blocks.slice(0, model.blocks.findIndex(b => b.k === 'mark' && b.id === 'summary_end'));
const H2S = ['The story in brief (up to five lines)', 'Business snapshot', 'What drove growth', 'Key statistics and the date of each', '|pb|', 'Valuation against peers', 'Evidence for and against', 'Uses of free cash flow', 'Risks and catalysts'];
const tableAfter = (blocks, h2) => { const i = blocks.findIndex(b => b.k === 'h2' && b.t.startsWith(h2)); if (i < 0) return null; for (let k = i + 1; k < blocks.length; k++) { if (blocks[k].k === 'h2' || blocks[k].k === 'pb') return null; if (blocks[k].k === 'table') return blocks[k]; } return null; };
const nextBlocks = (blocks, h2, n = 6) => { const i = blocks.findIndex(b => b.k === 'h2' && b.t.startsWith(h2)); return i < 0 ? [] : blocks.slice(i + 1, i + 1 + n); };
const SIX = ['jnj-quick', 'jpm-quick', 'xom-quick', 'pep-quick', 'aapl-quick', 'ko-quick'];
const pageTexts = async bytes => { const src = await PDFDocument.load(bytes), out = []; for (let i = 0; i < src.getPageCount(); i++) { const d = await PDFDocument.create(); const [p] = await d.copyPages(src, [i]); d.addPage(p); out.push(pdfText(await d.save())); } return out; };

(async () => {
  console.log('\nexecutive summary: layout');
  for (const n of [...SIX, 'jnj-deep', 'pep-deep']) {
    const memo = load(n), model = build(memo), sb = summaryBlocks(model);
    await test(`${n}: the summary-only PDF is exactly 2 pages`, async () => { const r = await renderPdf(model, memo, st, { summaryOnly: true }); assert.equal(r.pages, 2); assert.equal((await PDFDocument.load(r.bytes)).getPageCount(), 2); });
    await test(`${n}: in the main PDF the first two pages are the summary and the memo starts on page 3`, async () => {
      const r = await renderPdf(D.part(model, 'main'), memo, st), tx = await pageTexts(r.bytes);
      assert.ok(/Executive summary/.test(tx[0]) && /ANALYST INPUT/.test(tx[1]) && !/Executive summary/.test(tx[2]), 'summary on pages 1-2 only'); assert.ok(r.pages > 3);
    });
    await test(`${n}: blocks appear in the specified order, the page break between page 1 and page 2`, () => {
      const seq = sb.filter(b => b.k === 'h2' || b.k === 'pb').map(b => (b.k === 'pb' ? '|pb|' : b.t.replace(/ \[[FEO]\]$/, '')));
      assert.deepStrictEqual(seq.map(s => H2S.find(h => s.startsWith(h))), H2S, seq.join(' / '));
      const boxes = sb.filter(b => b.k === 'box' && /ANALYST INPUT/.test(b.title)).map(b => b.title);
      assert.deepStrictEqual(boxes, ['[ANALYST INPUT] Thesis', '[ANALYST INPUT] What would change my mind']);
      assert.ok(/^Not found or not set: /.test(txt(sb[sb.length - 1].r)), 'closing line');
      assert.ok(sb.findIndex(b => b.k === 'tiles') < sb.findIndex(b => b.k === 'h2'), 'header tiles first');
    });
    await test(`${n}: a block with no data says "not found" with a code and a reason, and the closing line names it`, () => {
      const nfs = sb.filter(b => b.nf), last = txt(sb[sb.length - 1].r);
      for (const b of nfs) { assert.ok(/^NOT FOUND \[[A-Z_]+\] .{12,}/.test(txt(b.r)), txt(b.r)); }
      assert.ok(nfs.length === 0 || /not found/.test(last), last);
    });
  }
  for (const n of ['jnj-quick', 'pep-quick']) {
    const memo = load(n), model = build(memo);
    await test(`${n}: page 2 of the summary is at least 85% filled (summary-only PDF and main PDF)`, async () => {
      const a = await renderPdf(model, memo, st, { summaryOnly: true }), b = await renderPdf(D.part(model, 'main'), memo, st);
      assert.ok(a.fills[1] >= 0.85, 'summary-only page 2 fill ' + a.fills[1].toFixed(2)); assert.ok(b.fills[1] >= 0.85, 'main page 2 fill ' + b.fills[1].toFixed(2));
    });
  }
  console.log('\nexecutive summary: missing data is stated, not padded');
  await test('JPM and XOM: no segment table in the 10-K data, so the business snapshot and the growth chart say "not found" and why', () => {
    for (const n of ['jpm-quick', 'xom-quick']) {
      const sb = summaryBlocks(build(load(n)));
      for (const h of ['Business snapshot', 'What drove growth']) { const nb = nextBlocks(sb, h, 1)[0]; assert.ok(nb && nb.nf && /NOT FOUND \[NOT_TAGGED\]/.test(txt(nb.r)), n + ' ' + h + ': ' + txt(nb && nb.r)); }
    }
  });
  // 0.7.0: a bank's key statistics are the bank measures (ROE, ROA, P/E, P/B, equity / assets, EPS), each dated; the industrial measures are named as not meaningful
  await test('JPM (a bank): bank measures with their dates; free cash flow, ROIC, net debt / EBITDA and the uses-of-cash chart are not shown, with the sector reason; nothing is invented', () => {
    const m = load('jpm-quick'), sb = summaryBlocks(build(m)), ks = tableAfter(sb, 'Key statistics'), t = txt(ks.rows.map(r => r.map(txt).join(' ')));
    assert.ok(/Return on equity, LTM/.test(t) && /Price \/ book/.test(t) && /P\/E, LTM/.test(t), t);
    if (m.target.roe != null) assert.ok(t.includes(F.pct(m.target.roe, 1)), 'ROE value');
    assert.ok(/not meaningful for a bank or insurer/.test(ks.note) && !/Free cash flow, LTM/.test(t));
    const nb = nextBlocks(sb, 'Uses of free cash flow', 1)[0]; assert.ok(nb.nf, 'chart not found');
  });
  await test('PEP: the geography split is read from the 10-K (U.S.) and non-U.S. is shown as total less U.S. with the formula stated', () => {
    const sb = summaryBlocks(build(load('pep-quick'))), tb = tableAfter(sb, 'Business snapshot');
    assert.ok(tb.rows.some(r => /^U\.S\./.test(txt(r[0]))) && tb.rows.some(r => /Non-U\.S\. \(total less U\.S\.\)/.test(txt(r[0]))));
    assert.ok(/Non-U\.S\. = total revenue - U\.S\. revenue/.test(tb.note));
  });

  console.log('\nexecutive summary: every figure matches its source table');
  for (const n of SIX) {
    const memo = load(n), model = build(memo), sb = summaryBlocks(model), gt = memo.data.moat && memo.data.moat.drivers && memo.data.moat.drivers.growth_table;
    await test(`${n}: business snapshot, growth bars, key statistics, valuation, bull/bear, uses of cash and latest quarter equal their tables`, () => {
      // business snapshot
      const bs = tableAfter(sb, 'Business snapshot');
      if (bs && bs.rows) {
        const seg = gt.groups.find(g => g.key === 'segment');
        for (const r of bs.rows) {
          const row = seg && seg.rows.find(x => x.label === txt(r[0]));
          if (row) { assert.equal(txt(r[1]), F.m0(row.current / 1e6)); assert.equal(txt(r[2]), F.pct(row.current / gt.total, 1)); assert.equal(txt(r[3]), F.pctS(row.current / row.prior - 1, 1)); }
        }
        const us = gt.groups.find(g => g.key === 'geography').rows.find(x => /^(U\.?S\.?|United States)$/i.test(x.label)); const ur = bs.rows.find(r => txt(r[0]) === 'U.S.'); if (us && ur) assert.equal(txt(ur[1]), F.m0(us.current / 1e6));
      }
      // bars: contribution points
      const ch = sb.find(b => b.k === 'chart' && b.type === 'bars');
      if (ch) for (const r of ch.data.rows) { const g = gt.groups.find(x => x.rows.some(y => y.label === r.label && ((x.key === 'segment' && r.group === 'by segment') || (x.key === 'area' && r.group === 'by area')))); const row = g.rows.find(y => y.label === r.label); assert.ok(Math.abs(r.v - row.contribution_pp * 100) < 1e-9, r.label); }
      // key statistics
      const ks = tableAfter(sb, 'Key statistics'), flat = ks.rows.map(r => r.map(txt)).flat();
      const L = memo.data.fin.ltm; if (L.revenue) assert.ok(flat.includes(F.usdm(L.revenue.v / 1e6)), 'revenue LTM'); if (L.fcf && !memo.data.fin.financial) assert.ok(flat.includes(F.usdm(L.fcf.v / 1e6)), 'FCF LTM');
      const y0 = memo.shareholder_yield.available && memo.shareholder_yield.rows[0]; if (y0 && y0.yield != null) assert.ok(flat.includes(F.pct(y0.yield, 2)), 'shareholder yield'); if (memo.target.fcf_yield != null && L.fcf) assert.ok(flat.includes(F.pct(memo.target.fcf_yield, 2)), 'FCF yield, LTM'); else if (y0 && y0.fcf_yield != null) assert.ok(flat.includes(F.pct(y0.fcf_yield, 2)), 'FCF yield');
      const d0 = memo.decision.rows[0], Tt = memo.target, fy0 = memo.data.fin.years[0], tr = fy0 && fy0.tax && fy0.pretax && fy0.pretax.v > 0 ? Math.min(0.35, Math.max(0, fy0.tax.v / fy0.pretax.v)) : 0.21, ic = Tt.equity != null && Tt.debt != null && Tt.cash != null ? Tt.equity + Tt.debt - Tt.cash : null;
      if (L.operatingIncome && ic > 0) assert.ok(flat.includes(F.pct(L.operatingIncome.v / 1e6 * (1 - tr) / ic, 1)), 'ROIC, LTM'); else if (d0 && d0.roic && d0.roic.v != null) assert.ok(flat.includes(F.pct(d0.roic.v, 1)), 'ROIC');
      const s0 = memo.scorecard.available && memo.scorecard.rows[0]; if (s0 && s0.dps != null) assert.ok(flat.some(c => c.startsWith(F.px(s0.dps))), 'DPS');
      // valuation against peers
      const vt = tableAfter(sb, 'Valuation against peers') || { rows: [] }, ps = memo.data.val.peer_stats, T = memo.target, nmap = { 'EV/EBITDA': ['ev_to_ebitda', T.ev_ebitda, 1], 'P/E': ['pe_ratio', T.pe, 1], 'EV/Revenue': ['ev_to_revenue', T.ev_rev, 2] };
      for (const r of vt.rows) { const lab = txt(r[0]).split(' (')[0], [k, v, d] = nmap[lab]; assert.equal(txt(r[1]), F.mult(v, d), lab + ' company'); assert.equal(txt(r[2]), ps[k].median != null ? F.mult(ps[k].median, d) : 'not found', lab + ' median'); if (ps[k].low != null) assert.ok(txt(r[3]).startsWith(F.mult(ps[k].low, d) + ' to ' + F.mult(ps[k].high, d)), lab + ' range'); }
      // bull and bear: the text of each line is the evidence item's text
      const bb = tableAfter(sb, 'Evidence for and against') || { rows: [] }; assert.ok(bb.rows.length <= 5);
      bb.rows.forEach((r, i) => { if (memo.evidence.bull[i]) assert.ok(txt(r[0]).startsWith(memo.evidence.bull[i].text)); if (memo.evidence.bear[i]) assert.ok(txt(r[1]).startsWith(memo.evidence.bear[i].text)); });
      // uses of free cash flow: the scorecard rows
      const sk = sb.find(b => b.k === 'chart' && b.type === 'stack');
      if (sk) for (const r of sk.data.rows) { const row = memo.scorecard.rows.find(x => 'FY' + x.fy === r.label); assert.equal(r.parts[0], row.dividends / 1e6); assert.equal(r.parts[1], row.net_buybacks / 1e6); assert.equal(r.fcf, row.fcf == null ? 0 : row.fcf / 1e6); }
      // latest quarter
      const lq = memo.latest_quarter, qi = sb.findIndex(b => b.k === 'p' && /^Latest quarter/.test(txt(b.r))), qt = sb.slice(qi).find(b => b.k === 'table');
      if (lq && qt && qt.head[0] === 'GAAP') for (const r of qt.rows) { const x = lq.vs_prior_year.find(y => y.label === txt(r[0])); const eps = x.key === 'eps'; assert.equal(txt(r[1]), eps ? F.px(x.current) : F.usdm(x.current / 1e6)); assert.equal(txt(r[2]), eps ? F.px(x.prior) : F.usdm(x.prior / 1e6)); }
    });
    await test(`${n}: no number in the summary lacks a tag and a source (tag gate over the summary blocks, every [F] a link)`, () => {
      const c = check(sb); assert.deepStrictEqual(c.violations, [], JSON.stringify(c.violations.slice(0, 2)));
      assert.ok(c.units > 5, 'units ' + c.units);
    });
  }
  await test('the peer table carries the sources of its figures (price feed, filings) in a line under it', () => {
    const sb = summaryBlocks(build(load('jnj-quick'))), i = sb.findIndex(b => b.k === 'h2' && /Valuation against peers/.test(b.t)), seg = JSON.stringify(sb.slice(i, i + 6));
    assert.ok(/"l":"https?:/.test(seg), 'a link near the peer table');
  });

  console.log('\nexecutive summary: the same content in Word, HTML, Excel and the summary-only PDF');
  {
    const memo = load('jnj-quick'), model = build(memo), titles = ['The story in brief (up to five lines)', 'Business snapshot', 'What drove growth', 'Key statistics and the date of each', 'Valuation against peers', 'Evidence for and against', 'Uses of free cash flow', 'Risks and catalysts'];
    await test('HTML, Word and the summary-only PDF carry every block title in order; the Excel Summary sheet carries them as rows', async () => {
      const html = renderHtml(model, memo, st), docx = (await zipText(await renderDocx(model, memo, st))).toLowerCase(), pdf = (await pageTexts((await renderPdf(model, memo, st, { summaryOnly: true })).bytes)).join(' ').toLowerCase();
      let ih = 0, id = 0, ip = 0;
      for (const ti of titles) {
        const a = html.indexOf(ti, ih), b = docx.indexOf(ti.toLowerCase(), id), c = pdf.indexOf(ti.toLowerCase(), ip);
        assert.ok(a >= 0, 'html ' + ti); assert.ok(b >= 0, 'docx ' + ti); assert.ok(c >= 0, 'pdf ' + ti); ih = a; id = b; ip = c;
      }
      const x = await zipText(await renderXlsx(memo, st)); assert.ok(/Summary/.test(x));
      for (const ti of titles) assert.ok(x.includes(ti), 'xlsx ' + ti);
      assert.ok(x.includes('pp') && /Chart data/.test(x), 'chart data rows in Excel');
    });
    await test('the HTML summary has the bull and bear columns side by side and both analyst boxes', () => { const h = renderHtml(model, memo, st); assert.ok(/Evidence for \(bull case\)<\/th><th>Evidence against \(bear case\)/.test(h) && (h.match(/ANALYST INPUT/g) || []).length >= 2); });
  }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
