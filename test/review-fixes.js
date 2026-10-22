'use strict';
// Review fixes (from the review of the live JNJ deep memo PDF):
//   1 opening story: latest-quarter GAAP move and its cause; plausibility flags move to "check the data"
//   2 peers: business-mix screen, MedTech segment peers, PFE (EDGAR list paging), ADS market cap, Medline share-count regression
//   3 NM shown wherever a multiple is above the editable limit    4 reported dividend per share beats the derived one
//   5 approvals list: product + indication rows only             6 balance-sheet tags, share counts without "$", acquisitions cash consistent
//   7 verification headline
// Inputs are the frozen real JNJ memo (test/fixtures/memo/jnj-deep.json), the real BeOne 10-K cover excerpt, and figures read from EDGAR on 2026-10-16.
// Offline. Run: node test/review-fixes.js
process.env.PEER_CACHE = 'off'; // this file stubs the EDGAR / XBRL layers; the peer cache would shadow the stubs
const assert = require('assert');
const fs = require('fs'), path = require('path');
const FX = path.join(__dirname, 'fixtures');
let pass = 0, fail = 0; const queue = [];
const test = (n, fn) => queue.push([n, fn]);
const jnj = () => JSON.parse(fs.readFileSync(path.join(FX, 'memo', 'jnj-deep.json'), 'utf8'));
const { sanitizeSettings } = require('../lib/memo/settings');
const D = require('../lib/memo/docmodel');
const sector = require('../lib/memo/sector');
const { renderHtml } = require('../lib/memo/render-html');
const textOf = html => html.replace(/<\/(p|li|tr|h1|h2|div)>/g, '\n').replace(/<\/(td|th)>/g, ' | ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const render = memo => textOf(renderHtml(sector.injectDoc(D.build(memo, sanitizeSettings({}), { prior: null }), memo), memo, sanitizeSettings({})));

console.log('\n1 opening story');
const { buildStory } = require('../lib/memo/story');
const storyOf = (m, q) => buildStory({ quarter: q === undefined ? m.latest_quarter : q, data: m.data, decision: m.decision, reverse_summary: m.reverse_summary, model: m.model, target: m.target });
test('JNJ: the latest-quarter GAAP EPS fall and its largest reconciling item (litigation, $5.5B) lead "getting worse"', () => {
  const s = storyOf(jnj());
  const first = s.getting_worse[0];
  assert.equal(first.kind, 'quarter_gaap');
  assert.match(first.text, /GAAP diluted EPS \$0\.09 vs \$2\.12 a year earlier \(-95\.8%\)/);
  assert.match(first.text, /"Litigation related", \$5\.5B/);
  assert.equal(first.tag, 'FACT');
  assert.ok(first.numbers.some(n => /Litigation/.test(n.label) && n.value === 5519), 'the cause figure is in the register');
});
test('plausibility flags (net income +91%) are not in "getting worse"; they are in check_data', () => {
  const s = storyOf(jnj());
  assert.ok(!s.getting_worse.some(x => x.kind === 'data_review' || /Check before relying/.test(x.text)));
  assert.ok(s.check_data.length >= 1 && s.check_data.every(x => x.kind === 'data_review'));
  assert.ok(s.check_data.some(x => /net income FY2025.*\+91%/.test(x.text)));
});
test('no quarter line when the release row disagrees with the 10-Q XBRL, or the change is under 10%', () => {
  const m = jnj();
  const bad = JSON.parse(JSON.stringify(m.latest_quarter)); bad.vs_prior_year.find(r => r.key === 'eps').xbrl_check.status = 'MISMATCH';
  assert.ok(!storyOf(m, bad).getting_worse.some(x => x.kind === 'quarter_gaap'));
  const flat = JSON.parse(JSON.stringify(m.latest_quarter)); const e = flat.vs_prior_year.find(r => r.key === 'eps'); e.current = 2.15; e.change_pct_computed = 2.15 / 2.12 - 1;
  const s = storyOf(m, flat);
  assert.ok(![...s.getting_worse, ...s.going_well].some(x => x.kind === 'quarter_gaap'));
  assert.ok(!storyOf(m, null).getting_worse.some(x => x.kind === 'quarter_gaap'));
});
test('the rendered memo shows the quarter line under "getting worse" and a separate "Check the data" list', () => {
  const m = jnj(); m.story = storyOf(m);
  const t = render(m);
  const at = t.indexOf('At a glance'), worse = t.indexOf("What's getting worse", at), check = t.indexOf('Check the data (automatic', at); // section 1 (the executive summary before it has its own shorter lists)
  assert.ok(worse > 0 && check > worse, 'order');
  const between = t.slice(worse, check);
  assert.match(between, /GAAP diluted EPS \$0\.09/);
  assert.ok(!/Check before relying/.test(between));
  assert.match(t.slice(check, check + 700), /Check before relying on net income FY2025/);
});

console.log('\n2 peers');
const PS = require('../lib/memo/peerstats');
const big = { ticker: 'JNJ', name: 'JOHNSON & JOHNSON', sic: '2834', market_cap_usd_m: 619000, revenue_ltm_usd_m: 97929, operating_margin_pct: 26.5, revenue_growth_yoy_pct: 6 };
const peer = (ticker, o) => ({ ticker, name: ticker, sic: '2834', revenue_growth_yoy_pct: 6, operating_margin_pct: 25, ...o });
test('business-mix screen for a large issuer: animal health, tiny cap, debt-dominated and unit-mismatched peers are excluded with the reason', () => {
  assert.ok(PS.isLargeIssuer(big));
  assert.match(PS.mixScreen(big, peer('ZTS', { name: 'Zoetis Inc.', market_cap_usd_m: 32500, revenue_ltm_usd_m: 9525 })), /Animal health/);
  assert.match(PS.mixScreen(big, peer('ELAN', { name: 'Elanco Animal Health Inc', market_cap_usd_m: 11800, revenue_ltm_usd_m: 5020 })), /Animal health/);
  assert.match(PS.mixScreen(big, peer('BHC', { market_cap_usd_m: 2365, revenue_ltm_usd_m: 10853, enterprise_value_usd_m: 22000 })), /Too small to compare: market cap 0\.4%/);
  assert.match(PS.mixScreen(big, peer('MIDX', { market_cap_usd_m: 40000, revenue_ltm_usd_m: 20000, enterprise_value_usd_m: 130000 })), /debt.*3\.3x market cap/i);
  assert.match(PS.mixScreen(big, peer('XXXX', { data_flag: 'Market cap is 1,600x revenue; not used.' })), /1,600x/);
  assert.equal(PS.mixScreen(big, peer('PFE', { market_cap_usd_m: 168000, revenue_ltm_usd_m: 63696, enterprise_value_usd_m: 200000 })), null);
  assert.equal(PS.mixScreen(big, peer('LLY', { market_cap_usd_m: 1190000, revenue_ltm_usd_m: 79666, enterprise_value_usd_m: 1210000 })), null);
});
test('a mid-size target keeps small peers: the screen is for large diversified issuers only', () => {
  const mid = { ...big, market_cap_usd_m: 8000, revenue_ltm_usd_m: 3000 };
  assert.ok(!PS.isLargeIssuer(mid));
  assert.equal(PS.mixScreen(mid, peer('SMOL', { market_cap_usd_m: 300, revenue_ltm_usd_m: 100, enterprise_value_usd_m: 350 })), null);
});
test('applyPeerSelection: screened peers stay in the table, out of the statistics; user-supplied peers are never screened', () => {
  const rows = [peer('PFE', { market_cap_usd_m: 168000, revenue_ltm_usd_m: 63696, ev_to_ebitda: 9 }), peer('BHC', { market_cap_usd_m: 2365, revenue_ltm_usd_m: 10853, ev_to_ebitda: 7 })];
  const r = PS.applyPeerSelection(rows, { target: big });
  assert.equal(r.find(x => x.ticker === 'PFE').included, true);
  const b = r.find(x => x.ticker === 'BHC'); assert.equal(b.included, false); assert.match(b.excluded_reason, /Too small/);
  assert.equal(PS.robustStats(r, 'ev_to_ebitda').n, 1);
  assert.equal(PS.applyPeerSelection(rows, { target: big, userSupplied: true }).every(x => x.included), true);
});

// ---- ADS parser on the real BeOne cover; Medline regression
const CS = require('../lib/cover-shares');
test('BeOne (ONC): "American Depositary Shares, each representing 13 Ordinary Shares" is read from its real 10-K cover', () => {
  const a = CS.parseAdsRatio(fs.readFileSync(path.join(FX, 'peers', 'beone-cover-excerpt.html'), 'utf8'));
  assert.equal(a.ratio, 13);
  assert.equal(CS.parseAdsRatio('<td>Common Stock, $1 par value</td>'), null);
  assert.equal(CS.parseAdsRatio('American Depositary Shares, each representing twenty-five ordinary shares').ratio, 25);
});
test('Medline (MDLN): the Berkshire 1,500:1 conversion is not applied to another issuer (it gave a share count 1,500x too large)', () => {
  const facts = [{ value: 877351218, asOf: '2026-08-03', members: ['us-gaap:CommonClassAMember'] }, { value: 437356274, asOf: '2026-08-03', members: ['us-gaap:CommonClassBMember'] }];
  const w = { val: 842879656, end: '2026-06-27' };
  const other = CS.chooseShares(facts, w, 'MDLN 10-Q', { priceClass: 'B', cik: '2046386' });
  assert.equal(other.value, null); assert.match(other.why, /not treated as equiv|economically/);
});

// ---- peer list paging: PFE is past the 1,200th name of SIC 2834
test('EDGAR SIC list paging reaches every issuer of a large SIC code (SIC 2834 has ~1,900 names; PFE was beyond the old 12-page cap)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'peers.js'), 'utf8');
  const m = /async function cikBySic\(sic, maxPages = (\d+)[,)]/.exec(src);
  assert.ok(m && Number(m[1]) * 100 >= 1912 + 100, 'maxPages ' + (m && m[1]));
});

// ---- buildComps selection, offline, with the EDGAR / price / XBRL layers stubbed with figures read from EDGAR on 2026-10-16
const sec = require('../lib/sec'), xbrl = require('../lib/xbrl'), prices = require('../lib/prices'), peers = require('../lib/peers');
const BEONE = fs.readFileSync(path.join(FX, 'peers', 'beone-cover-excerpt.html'), 'utf8');
const T = {
  JNJ: { name: 'JOHNSON & JOHNSON', sic: '2834', rev: 97929, oi: 26000, px: 257.07, sh: 2409.9, cash: 20000, debt: 48000 },
  LLY: { name: 'ELI LILLY', sic: '2834', rev: 79666, oi: 33600, px: 1267, sh: 941.4, cash: 3000, debt: 40000 },
  MRK: { name: 'MERCK', sic: '2834', rev: 66569, oi: 7800, px: 146.7, sh: 2467.2, cash: 10000, debt: 35000 },
  PFE: { name: 'PFIZER', sic: '2834', rev: 63696, oi: 16000, px: 29.5, sh: 5699.7, cash: 15000, debt: 60000 },
  ABBV: { name: 'ABBVIE', sic: '2834', rev: 64386, oi: 16900, px: 285.6, sh: 1767.1, cash: 5000, debt: 65000 },
  BMY: { name: 'BRISTOL MYERS SQUIBB', sic: '2834', rev: 49186, oi: 12900, px: 60.8, sh: 2042.7, cash: 12000, debt: 48000 },
  BHC: { name: 'Bausch Health Companies Inc.', sic: '2834', rev: 10853, oi: 880, px: 6.33, sh: 374, cash: 800, debt: 21000 },
  ZTS: { name: 'Zoetis Inc.', sic: '2834', rev: 9525, oi: 3250, px: 78.7, sh: 413.2, cash: 2000, debt: 6000 },
  ONC: { name: 'BeOne Medicines Ltd.', sic: '2834', rev: 6129, oi: 925, px: 368.56, sh: 1478.1, cash: 3000, debt: 1000, cover: BEONE },
  ABT: { name: 'ABBOTT LABORATORIES', sic: '2834', rev: 45134, oi: 7700, px: 105, sh: 1741.8, cash: 7000, debt: 15000 },
  MDT: { name: 'Medtronic plc', sic: '3845', rev: 37542, oi: 6800, px: 95.2, sh: 1279.1, cash: 1000, debt: 25000 },
  SYK: { name: 'STRYKER CORP', sic: '3841', rev: 25837, oi: 5500, px: 296, sh: 383.6, cash: 2000, debt: 13000 },
  MMM: { name: '3M CO', sic: '3841', rev: 25180, oi: 4600, px: 167, sh: 515.7, cash: 5000, debt: 14000 },
  ISRG: { name: 'INTUITIVE SURGICAL', sic: '3842', rev: 11034, oi: 3450, px: 432, sh: 353.3, cash: 8000, debt: 0 },
};
const stubFundamentals = async cik => {
  const t = T[cik], f = { cik, name: t.name, sic: t.sic, sicDescription: 'x', fiscalYearEnd: '1231', financial: false, latestFiling: { form: '10-K', filed: '2026-02-11', periodEnd: '2025-12-31', accession: '0000000000-26-000001', url: 'https://www.sec.gov/stub/' + cik + '.htm' } };
  const cell = v => ({ value: v * 1e6, periodEnd: '2025-12-31', form: '10-K', filed: '2026-02-11', accn: '0000000000-26-000001' });
  f.revenue = { ...cell(t.rev), growth: 0.06, growthBasis: 'x' }; f.operatingIncome = cell(t.oi); f.ebitda = { ...cell(t.oi * 1.15) }; f.netIncome = cell(t.oi * 0.8); f.epsDiluted = { value: t.oi * 0.8 / t.sh, periodEnd: '2025-12-31' };
  f.balance = { cash: t.cash * 1e6, debt: t.debt * 1e6, preferred: 0, minority: 0, debtFound: true, asOf: '2025-12-31', form: '10-K', filed: '2026-02-11', accn: '0000000000-26-000001' };
  f.shares = { value: t.sh * 1e6, asOf: '2026-07-01', source: 'dei' };
  return f;
};
test('buildComps: PFE is in; BHC (tiny, indebted), ZTS (animal health) and MMM (not a device maker) are shown but excluded; ONC market cap uses the ADS ratio; MedTech peers are added', async () => {
  const orig = { rfe: sec.resolveFilerEntity, sf: sec.secFetch, gf: xbrl.getFundamentals, gp: prices.getPrices, pp: peers.pickPeers };
  sec.resolveFilerEntity = async t => ({ ticker: t, cik: t, name: T[t].name });
  sec.secFetch = async url => (/stub\/ONC/.test(url) ? BEONE : '<html></html>');
  xbrl.getFundamentals = stubFundamentals;
  prices.getPrices = async t => ({ price: T[t].px, asOf: '2026-10-15', source: 'stub' });
  const pool = { 2834: ['LLY', 'MRK', 'PFE', 'ABBV', 'BMY', 'BHC', 'ZTS', 'ONC', 'ABT'], 3845: ['MDT'], 3841: ['SYK', 'MMM'], 3842: ['ISRG'] };
  peers.pickPeers = async ({ sic, n }) => ({ peers: (pool[sic] || []).slice(0, n).map(tk => ({ ticker: tk, name: T[tk].name, cik: tk, size: T[tk].rev * 1e6, sic_match: 'exact SIC ' + sic })), sizeLabel: 'stub', candidates: 9, widened: false, targetSize: 97929e6 });
  delete require.cache[require.resolve('../lib/comps')];
  const { buildComps } = require('../lib/comps');
  try {
    const c = await buildComps({ ticker: 'JNJ', maxPeers: 6, extra: 4, extraSegments: [{ label: 'MedTech', sics: ['3841', '3842', '3845'], revenue: 33792e6, share: 0.36, max: 3 }] });
    const by = Object.fromEntries(c.peers.map(p => [p.ticker, p]));
    const inc = c.peers.filter(p => p.included).map(p => p.ticker);
    assert.ok(inc.includes('PFE'), inc.join());
    assert.deepStrictEqual(inc.filter(t => !by[t].segment_peer), ['LLY', 'MRK', 'PFE', 'ABBV', 'BMY', 'ONC'], 'six same-SIC peers in size order; ABT is beyond the limit');
    assert.ok(!by.ABT, 'ABT was beyond the peer limit');
    assert.ok(c.skipped.some(s => s.ticker === 'ABT' && /peer limit/.test(s.reason)));
    assert.equal(by.BHC.included, false); assert.match(by.BHC.excluded_reason, /Too small/);
    assert.equal(by.ZTS.included, false); assert.match(by.ZTS.excluded_reason, /Animal health/);
    assert.equal(by.MMM.included, false); assert.match(by.MMM.excluded_reason, /conglomerate/);
    assert.deepStrictEqual(inc.filter(t => by[t].segment_peer).sort(), ['ISRG', 'MDT', 'SYK']);
    // ONC: price is per ADS, the share count is of ordinary shares
    assert.equal(by.ONC.ads.ratio, 13);
    assert.ok(Math.abs(by.ONC.market_cap_usd_m - 368.56 * 1478.1 / 13) < 1, by.ONC.market_cap_usd_m);
    assert.ok(by.ONC.market_cap_usd_m < 50000, 'was $544B');
    assert.ok(by.ONC.caveats.some(x => /Depositary/.test(x)));
    assert.ok(c.notes.some(n => /MedTech is 36% of the target's revenue/.test(n)));
    // statistics only count the included peers
    assert.equal(c.stats_peers_only.ev_to_ebitda.n + c.stats_peers_only.ev_to_ebitda.nm_negative + c.stats_peers_only.ev_to_ebitda.nm_extreme, inc.length);
  } finally { sec.resolveFilerEntity = orig.rfe; sec.secFetch = orig.sf; xbrl.getFundamentals = orig.gf; prices.getPrices = orig.gp; peers.pickPeers = orig.pp; delete require.cache[require.resolve('../lib/comps')]; }
});

console.log('\n3 NM in the peer tables');
test('a multiple above the editable limit prints NM in the peer table (Word / PDF / HTML), the web editor and the Excel Comps sheet', async () => {
  const m = jnj(); const v = m.data.val;
  const p = v.peers[0];
  p.ev_ebitda = 83.4; p.nm = { ev_to_ebitda: 'extreme', pe_ratio: null, ev_to_revenue: null }; p.included = true; p.pe = 22.5;
  const t = render(m);
  const row = t.split('\n').find(l => l.startsWith(p.ticker + ' ') || l.startsWith(p.ticker + ' |'));
  assert.ok(row, 'peer row');
  assert.ok(/\| NM \|/.test(row) && !/83\.4/.test(row), row);
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'memo.html'), 'utf8');
  assert.match(html, /const nmv=\(v,k\)=>p\.nm&&p\.nm\[k\]\?'NM':v!=null/);
  const { renderXlsx } = require('../lib/memo/render-xlsx');
  const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await renderXlsx(m, sanitizeSettings({})));
  const ws = wb.getWorksheet('Comps'); let found = null;
  ws.eachRow(r => { if (String(r.getCell(1).value) === p.ticker) found = r; });
  assert.equal(found.getCell(5).value, 'NM'); assert.equal(found.getCell(6).value, 22.5);
});
test('an excluded peer shows excl. in the Excel Comps sheet, so MIN / MEDIAN / MAX skip it', async () => {
  const m = jnj(); const p = m.data.val.peers[1]; p.included = false; p.excluded_reason = 'x';
  const { renderXlsx } = require('../lib/memo/render-xlsx');
  const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(await renderXlsx(m, sanitizeSettings({})));
  let found = null; wb.getWorksheet('Comps').eachRow(r => { if (String(r.getCell(1).value) === p.ticker) found = r; });
  assert.equal(found.getCell(5).value, 'excl.'); assert.equal(found.getCell(8).value, 'excl.');
});

console.log('\n4 dividend per share');
const { buildDecision } = require('../lib/memo/decision');
test('reported dividend per share (5.14) is used; the derived 5.10 is shown only when no per-share tag exists', () => {
  const years = [
    { fy: 2025, end: '2025-12-28', dividends: { v: 12381e6, accn: 'a' }, dilShares: { v: 2429e6, accn: 'a' }, dps: { v: 5.14, tag: 'CommonStockDividendsPerShareCashPaid', accn: 'a' } },
    { fy: 2024, end: '2024-12-29', dividends: { v: 11823e6, accn: 'a' }, dilShares: { v: 2427e6, accn: 'a' }, dps: null },
  ];
  const d = buildDecision({ fin: { years }, moat: null, assumptions: null, capm: null });
  assert.equal(d.rows[0].dps.v, 5.14); assert.match(d.rows[0].dps.formula, /CommonStockDividendsPerShareCashPaid/);
  assert.ok(Math.abs(d.rows[0].dps_derived.v - 5.097) < 0.01);
  assert.equal(d.rows[1].dps, null); assert.ok(d.rows[1].dps_derived.v > 4.8);
  const m = jnj(); m.decision = d; m.data.fin.years = m.data.fin.years.slice(0, 2);
  const row = render(m).split('\n').find(l => /^Dividends per share \(reported/.test(l));
  assert.ok(row, 'row');
  assert.match(row, /\$4\.8\d \(derived\) \| \$5\.14 \|/);
  assert.ok(!/\$5\.1\d \(derived\)/.test(row), 'the derived figure is not shown where a reported one exists');
});

console.log('\n5 regulatory approvals list');
const PL = require('../lib/memo/pipeline');
test('real JNJ table text: column headers and tick marks are dropped; every row is product + indication', () => {
  // the lines the 10-K text extraction really produced for JNJ's FY2025 MD&A table (column headers and tick marks included)
  const raw = ['Product Name', '(Chemical Name) Indication US', 'Approval EU', 'Approval US', 'Filing EU', 'Filing',
    'AKEEGA (niraparib/abiraterone) Treatment of patients with M1 Metastatic Castration-Sensitive Prostate Cancer (AMPLITUDE) * *', 'CAPLYTA (lumateperone) Adjunctive treatment for Major Depressive Disorder *',
    'DARZALEX (daratumumab) Treatment for frontline multiple myeloma transplant ineligible (CEPHEUS) * *', 'DARZALEX (daratumumab) Treatment as subcutaneous monotherapy for high-risk smoldering multiple myeloma (AQUILA) * *',
    'ICOTYDE (icotrokinra) Treatment for Psoriasis (ICONIC) * *', 'INLEXZO (gemcitabine intravesical system) Treatment for non muscle invasive bladder cancer (SunRISe-1) *',
    'IMAAVY (nipocalimab) Treatment for Generalized Myasthenia Gravis (Vivacity MG3) * *', 'IMAAVY (nipocalimab) Treatment for Generalized Myasthenia Gravis Pediatrics (VIBRANCE MG) *'];
  const intro = 'During 2025, the Company advanced its pipeline with several regulatory submissions and approvals for new drugs and additional indications for existing drugs as follows:';
  const text = intro + '\n' + raw.join('\n') + '\n' + 'This is a long narrative paragraph that follows the table and goes on for quite a while so that the reader knows the table has ended; it repeats itself for length. '.repeat(3);
  const t = PL.approvalsTable(text);
  assert.equal(t.rows.length, 8);
  for (const r of t.rows) { assert.match(r, /^[A-Z][A-Z0-9-]+ \([^)]+\) \S/); assert.ok(!/\*/.test(r), r); }
  assert.ok(!t.rows.some(r => /^(Product Name|Approval|Filing|\(Chemical)/.test(r)));
  assert.ok(t.rows.some(r => /^IMAAVY \(nipocalimab\) Treatment for Generalized Myasthenia Gravis/.test(r)));
  // and the frozen memo (made after the fix) carries the same cleaned rows
  const ap = jnj().data.moat.drivers.mdna.approvals;
  assert.ok(ap.rows.every(r => /^[A-Z][A-Z0-9-]+ \([^)]+\) \S/.test(r) && !/\*/.test(r)));
});
test('a table with fewer than three product rows is not quoted (the memo then links the filing instead)', () => {
  assert.equal(PL.approvalsTable('During 2025, the Company advanced its pipeline with approvals as follows:\nProduct Name\nApproval EU\nFiling\n'), null);
});

console.log('\n6 balance sheet tag, share counts, acquisitions cash');
test('the FY balance-sheet table is tagged [F] on every row', () => {
  const t = render(jnj()).split('\n');
  const i = t.findIndex(l => /^Balance sheet \(FY\d{4}\)/.test(l));
  assert.ok(i >= 0);
  for (let k = i + 1; k <= i + 6; k++) assert.match(t[k], /\[F\]/, t[k]);
  assert.ok(!t.slice(i, i + 7).some(l => /\[E\]/.test(l)));
});
test('weighted diluted share count in the coverage table has no "$"; dividends per share keeps it', () => {
  const t = render(jnj()).split('\n');
  const sh = t.find(l => /^Diluted shares \(weighted\)/.test(l)), dps = t.find(l => /^Dividends per share \|/.test(l));
  assert.match(sh, /\| 2,429M shares \|/); assert.ok(!/\$/.test(sh));
  assert.match(dps, /\| \$5\.14 \|/);
});
test('cash paid for acquisitions is the statement figure everywhere (17,541 / 15,146), not the rounded 17.5B of the note', () => {
  const A = require('../lib/memo/acquisitions');
  const y = A.yearlyTotals(fs.readFileSync(path.join(FX, 'acquisitions', 'JNJ', 'tenk-ix.html'), 'utf8'));
  assert.deepStrictEqual(y.payments.values.slice(0, 2), [17541e6, 15146e6]);
  const m = jnj(); m.data.moat.acquisitions.yearly.payments.values = y.payments.values;
  const t = render(m);
  assert.match(t, /Cash paid for acquisitions \(PaymentsToAcquireBusinessesNetOfCashAcquired\) \| 17,541 \| 15,146 \| 0/);
  assert.match(t, /Acquisitions \(net of cash\) \| 60 \| 17,652 \| 0 \| 15,146 \| 17,541/);
});

console.log('\n7 verification headline');
test('"N figures are sourced to a filing; X% also independently cross-checked", with non-filing figures counted apart', () => {
  const { verificationHeadline } = require('../lib/memo/assemble');
  const m = jnj();
  const h = verificationHeadline(m.numbers);
  assert.equal(h.filing_sourced + h.not_filing, m.verification.total);
  assert.ok(h.not_filing >= 8, 'price / rate / beta feeds and the filing-date estimate are not filing-sourced');
  assert.match(h.headline, new RegExp('^' + h.filing_sourced + ' figures are sourced to a filing; ' + h.pct_cross_checked + '% of them also independently cross-checked\\. ' + h.not_filing + ' other figures are not from a filing'));
  // all-filing register: the plain wording
  const only = m.numbers.filter(n => n.src && n.src.kind === 'sec' && !/^ESTIMATE/i.test(n.method || ''));
  const h2 = verificationHeadline(only);
  assert.equal(h2.headline, 'All ' + h2.filing_sourced + ' figures are sourced to a filing; ' + h2.pct_cross_checked + '% also independently cross-checked.');
  // the rendered memo carries it (set by the assembler on memo.verification)
  m.verification = { ...m.verification, ...h };
  assert.ok(render(m).includes(h.headline));
});

// text of a PDF made by pdf-lib: inflate every stream and decode the hex strings shown by Tj, in drawing order
function pdfText(bytes) {
  const zlib = require('zlib'), raw = Buffer.from(bytes).toString('latin1'), out = [];
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let t; try { t = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1'); } catch (e) { continue; }
    // the letter-spaced footer line is drawn one glyph at a time, so the whole stream's glyphs are joined, in drawing order
    out.push([...t.matchAll(/<([0-9A-Fa-f]+)>\s*Tj/g)].map(h => Buffer.from(h[1], 'hex').toString('latin1')).join(''));
  }
  return out.join('\n');
}
console.log('\n8 credit line');
test('"Made by Karim Idriss" is in the site footer (every page loads it) and in NO memo format: HTML, Word, PDF, Excel', async () => {
  const CREDIT = 'Made by Karim Idriss';
  // site: the footer is built by app.js's AT.nav(), and every page calls it (test/smoke-pages.js checks the rendered footer on all 12 pages)
  assert.ok(fs.readFileSync(path.join(__dirname, '..', 'public', 'app.js'), 'utf8').includes(CREDIT));
  const pages = fs.readdirSync(path.join(__dirname, '..', 'public')).filter(f => f.endsWith('.html'));
  assert.equal(pages.length, 12);
  for (const f of pages) assert.ok(/AT\.nav\(/.test(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8')), f + ' does not build the site footer');
  // memo outputs: not in any of them (also not in the metadata / properties)
  const m = jnj(), st = sanitizeSettings({});
  const model = sector.injectDoc(D.build(m, st, { prior: null }), m);
  assert.ok(!renderHtml(model, m, st).includes(CREDIT), 'html');
  const JSZip = require('jszip');
  const allText = async buf => { const z = await JSZip.loadAsync(buf); return (await Promise.all(Object.keys(z.files).filter(n => !z.files[n].dir && /\.(xml|rels)$/.test(n)).map(n => z.file(n).async('string')))).join('\n'); };
  assert.ok(!(await allText(await require('../lib/memo/render-docx').renderDocx(model, m, st))).includes(CREDIT), 'docx');
  assert.ok(!(await allText(await require('../lib/memo/render-xlsx').renderXlsx(m, st))).includes(CREDIT), 'xlsx');
  const pdf = await require('../lib/memo/render-pdf').renderPdf(model, m, st);
  const { PDFDocument } = require('pdf-lib');
  const doc = await PDFDocument.load(pdf.bytes);
  assert.ok(!/Karim/.test(`${doc.getAuthor()} ${doc.getCreator()} ${doc.getProducer()} ${doc.getTitle()}`), 'pdf metadata');
  // PDF page text is drawn as hex-coded glyph strings ("<52> Tj") inside compressed content streams: decode them, then search the text
  assert.ok(!/karim/i.test(pdfText(pdf.bytes).replace(/\s+/g, '')), 'pdf page text');
  // the extractor can see the footer: it finds the firm name that is drawn the same way
  assert.ok(pdfText(pdf.bytes).replace(/\s+/g, '').toUpperCase().includes(sanitizeSettings({}).firm.replace(/\s+/g, '').slice(0, 12).toUpperCase()), 'extractor sees nothing');
  // the source of the renderers has no credit string at all
  for (const f of ['render-html.js', 'render-docx.js', 'render-pdf.js', 'render-xlsx.js']) assert.ok(!/Karim/.test(fs.readFileSync(path.join(__dirname, '..', 'lib', 'memo', f), 'utf8')), f);
});

console.log('\n9 one peer set at every depth');
test('revenue mix (deep only) changes the similarity text but never who is included, so statistics are identical with and without it', async () => {
  const orig = { rfe: sec.resolveFilerEntity, sf: sec.secFetch, gf: xbrl.getFundamentals, gp: prices.getPrices, pp: peers.pickPeers };
  sec.resolveFilerEntity = async t => ({ ticker: t, cik: t, name: T[t].name });
  sec.secFetch = async () => '<html></html>';
  xbrl.getFundamentals = stubFundamentals;
  prices.getPrices = async t => ({ price: T[t].px, asOf: '2026-10-15', source: 'stub' });
  const pool = { 2834: ['LLY', 'MRK', 'PFE', 'ABBV', 'BMY', 'BHC', 'ZTS', 'ONC', 'ABT'] };
  peers.pickPeers = async ({ sic, n }) => ({ peers: (pool[sic] || []).slice(0, n).map(tk => ({ ticker: tk, name: T[tk].name, cik: tk, size: T[tk].rev * 1e6, sic_match: 'exact SIC ' + sic })), sizeLabel: 'stub', candidates: 9, widened: false, targetSize: 97929e6 });
  delete require.cache[require.resolve('../lib/comps')];
  const { buildComps } = require('../lib/comps');
  try {
    const run = opts => buildComps({ ticker: 'JNJ', maxPeers: 8, extra: 6, ...opts });
    const plain = await run({});
    // a deep run whose revenue mix would, if it counted, push every peer below the similarity cut-off
    const jnjMix = [{ label: 'Oncology', share: 0.5 }, { label: 'Immunology', share: 0.5 }];
    const deep = await run({ targetMix: jnjMix, mixProvider: async () => [{ label: 'Retail banking', share: 1 }] });
    const inc = c => c.peers.filter(p => p.included).map(p => p.ticker).sort().join();
    assert.equal(inc(plain), inc(deep));
    for (const k of ['ev_to_ebitda', 'pe_ratio', 'ev_to_revenue']) for (const f of ['n', 'median', 'q1', 'q3']) assert.equal(plain.stats_peers_only[k][f], deep.stats_peers_only[k][f], k + '.' + f);
    assert.ok(deep.peers.some(p => p.why && p.why.some(w => /revenue mix not measured|revenue-mix overlap/.test(w))), 'the mix still appears as information at deep');
  } finally { sec.resolveFilerEntity = orig.rfe; sec.secFetch = orig.sf; xbrl.getFundamentals = orig.gf; prices.getPrices = orig.gp; peers.pickPeers = orig.pp; delete require.cache[require.resolve('../lib/comps')]; }
});
test('excluding a peer removes it; the next candidate is not pulled in to replace it (the page also sends screened peers as excluded, which must not hold a place)', async () => {
  const orig = { rfe: sec.resolveFilerEntity, sf: sec.secFetch, gf: xbrl.getFundamentals, gp: prices.getPrices, pp: peers.pickPeers };
  sec.resolveFilerEntity = async t => ({ ticker: t, cik: t, name: T[t].name });
  sec.secFetch = async () => '<html></html>';
  xbrl.getFundamentals = stubFundamentals;
  prices.getPrices = async t => ({ price: T[t].px, asOf: '2026-10-15', source: 'stub' });
  const pool = { 2834: ['LLY', 'MRK', 'PFE', 'ABBV', 'BMY', 'BHC', 'ZTS', 'ONC', 'ABT'] };
  peers.pickPeers = async ({ sic, n }) => ({ peers: (pool[sic] || []).slice(0, n).map(tk => ({ ticker: tk, name: T[tk].name, cik: tk, size: T[tk].rev * 1e6, sic_match: 'exact SIC ' + sic })), sizeLabel: 'stub', candidates: 9, widened: false, targetSize: 97929e6 });
  delete require.cache[require.resolve('../lib/comps')];
  const { buildComps } = require('../lib/comps');
  try {
    const inc = c => c.peers.filter(p => p.included).map(p => p.ticker);
    const full = await buildComps({ ticker: 'JNJ', maxPeers: 5, extra: 6 });
    assert.deepStrictEqual(inc(full), ['LLY', 'MRK', 'PFE', 'ABBV', 'BMY'], 'five used; ONC and ABT are beyond the limit');
    const ex = await buildComps({ ticker: 'JNJ', maxPeers: 5, extra: 6, exclude: ['LLY', 'BHC', 'ZTS'] });
    assert.deepStrictEqual(inc(ex), ['MRK', 'PFE', 'ABBV', 'BMY'], 'LLY is gone and nobody replaced it');
    assert.equal(ex.peers.find(p => p.ticker === 'LLY').included, false);
  } finally { sec.resolveFilerEntity = orig.rfe; sec.secFetch = orig.sf; xbrl.getFundamentals = orig.gf; prices.getPrices = orig.gp; peers.pickPeers = orig.pp; delete require.cache[require.resolve('../lib/comps')]; }
});
test('peer counts read "N considered, M used" per multiple, in quick and deep alike', () => {
  for (const depth of ['quick', 'deep']) {
    const m = jnj(); m.depth = depth;
    const t = render(m);
    const n = m.data.val.peers.length, ps = m.data.val.peer_stats;
    assert.ok(t.includes(`EV/EBITDA ${n} considered, ${ps.ev_to_ebitda.n} used; P/E ${n} considered, ${ps.pe_ratio.n} used; EV/Revenue ${n} considered, ${ps.ev_to_revenue.n} used`), depth);
    assert.ok(!/Peers n=/.test(t));
  }
});

(async () => {
  for (const [n, fn] of queue) {
    try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; }
  }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
