'use strict';
// 0.7.0 features, offline: competition passage fallbacks (R1), pipeline by phase (R1), newest 10-Q read from its own inline XBRL when companyfacts lags (R3),
// one LTM date for every figure (R3), the thesis-point fail check (R5) and the reference comps table (R2). Run: node test/goal-features.js
const assert = require('assert'), fs = require('fs'), path = require('path');
const Drv = require('../lib/memo/drivers'), PL = require('../lib/memo/pipeline'), IX = require('../lib/ixfacts'), { pointProblems, buildCases } = require('../lib/memo/cases');
let pass = 0, fail = 0; const queue = []; const test = (n, fn) => queue.push([n, fn]);
const B = s => '\u0001' + s + '\u0002';

test('competition: a "Competition" heading inside Item 1 is quoted, with where it came from', () => {
  const body = 'The beverage industry is highly competitive. We compete with many companies of all sizes in every market where we operate, on price, brand and distribution. '.repeat(3);
  const t = B('Item 1. Business') + ' intro '.repeat(600) + B('Our Competition') + ' ' + body + B('Employees') + ' x '.repeat(200) + B('Item 1A. Risk Factors') + ' risks';
  const r = Drv.businessPassages(t);
  assert.ok(r.competition && r.competition.where === 'item1' && r.competition.heading === 'Our Competition', JSON.stringify(r.competition));
});
test('competition: with no heading, the first sentences about competition are quoted (never a forward-looking list)', () => {
  const t = 'Forward-looking statements: competition; interest rates; inflation. The Company faces competition from other REITs, businesses and other entities in the acquisition and operation of freestanding properties. We expect competition from businesses, individuals and other entities engaged in real estate investment.';
  const r = Drv.businessPassages(t);
  assert.equal(r.competition.where, 'document-sentences');
  assert.equal(r.competition.sentences.length, 2); assert.ok(!/Forward-looking/.test(r.competition.text));
});
test('competition: nothing about competition -> null (the memo then says "not found in filings" with the reason)', () => {
  assert.equal(Drv.businessPassages('We sell products. Revenue grew in every region during the year.').competition, null);
});
test('pipeline by phase: each sentence goes under the highest phase it names, verbatim, with the brand names it contains', () => {
  const r = PL.phases([{ text: 'We reported positive Phase 3 results for TALVEY in multiple myeloma. A Phase 2b study of ICOTYDE began in ulcerative colitis this quarter. Forward-looking statements about Phase 1 programmes are not facts.', src: { form: '8-K' } }]);
  assert.equal(r[3][0].sentence, 'We reported positive Phase 3 results for TALVEY in multiple myeloma.'); assert.deepEqual(r[3][0].products, ['TALVEY']);
  assert.equal(r[2][0].products[0], 'ICOTYDE'); assert.equal(r[1].length, 0, 'forward-looking sentence is noise');
  assert.equal(PL.phases([{ text: 'In a Phase 2/3 study of NIPOCALIMAB the primary endpoint was met.' }])[3].length, 1);
});
test('newest 10-Q read from its own inline XBRL when companyfacts does not have it yet; facts carry that filing\'s accession', async () => {
  const html = '<xbrli:context id="c1"><xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-07-03</xbrli:endDate></xbrli:period></xbrli:context>'
    + '<xbrli:context id="c2"><xbrli:period><xbrli:startDate>2026-01-01</xbrli:startDate><xbrli:endDate>2026-07-03</xbrli:endDate></xbrli:period><xbrli:segment><xbrldi:explicitMember dimension="us-gaap:StatementBusinessSegmentsAxis">x:AMember</xbrldi:explicitMember></xbrli:segment></xbrli:context>'
    + '<xbrli:unit id="usd"><xbrli:measure>iso4217:USD</xbrli:measure></xbrli:unit><ix:nonNumeric name="dei:DocumentFiscalPeriodFocus">Q2</ix:nonNumeric><ix:nonNumeric name="dei:DocumentFiscalYearFocus">2026</ix:nonNumeric>'
    + '<ix:nonFraction name="us-gaap:Revenues" contextRef="c1" unitRef="usd" scale="6" decimals="-6">25,852</ix:nonFraction><ix:nonFraction name="us-gaap:Revenues" contextRef="c2" unitRef="usd" scale="6">9,999</ix:nonFraction><ix:nonFraction name="us-gaap:NetIncomeLoss" contextRef="c1" unitRef="usd" scale="6" sign="-">(10)</ix:nonFraction>';
  const facts = { facts: { 'us-gaap': { Revenues: { units: { USD: [{ start: '2025-01-01', end: '2025-12-31', val: 1, accn: 'OLD', form: '10-K', filed: '2026-02-20' }] } } } } };
  const sub = { filings: { recent: { form: ['8-K', '10-Q'], accessionNumber: ['X', 'NEW-1'], filingDate: ['2026-07-30', '2026-07-29'], reportDate: ['', '2026-07-03'], primaryDocument: ['a.htm', 'ko-20260703.htm'] } } };
  const r = await IX.supplementFacts(facts, sub, '21344', async () => html);
  const rev = r.facts.facts['us-gaap'].Revenues.units.USD.filter(o => o.accn === 'NEW-1');
  assert.equal(rev.length, 1, 'the dimensional (segment) fact is not added'); assert.equal(rev[0].val, 25852e6); assert.equal(rev[0].fp, 'Q2'); assert.equal(rev[0].form, '10-Q');
  assert.equal(r.facts.facts['us-gaap'].NetIncomeLoss.units.USD[0].val, -10e6);
  assert.equal(r.supplement.accn, 'NEW-1'); assert.equal(facts.facts['us-gaap'].Revenues.units.USD.length, 1, 'the original object is not changed');
  const same = await IX.supplementFacts(r.facts, sub, '21344', async () => { throw new Error('should not fetch'); });
  assert.equal(same.supplement, null, 'nothing is read when companyfacts already has the newest filing');
});
test('one LTM date: a figure the 10-Q gives no year-to-date value for is left out of the LTM set with the reason (frozen PEP-like input)', () => {
  const { buildFin } = require('../lib/memo/fin');
  const f = (start, end, val, form, accn) => ({ start, end, val, form, accn, filed: form === '10-K' ? '2026-02-01' : '2026-10-01', fy: 2026, fp: form === '10-K' ? 'FY' : 'Q3' });
  const units = rows => ({ units: { USD: rows } });
  const flows = (fy, ytdPrior, ytd) => [f('2025-01-01', '2025-12-31', fy, '10-K', 'K'), f('2024-01-01', '2024-12-31', fy * 0.9, '10-K', 'K'), f('2023-01-01', '2023-12-31', fy * 0.8, '10-K', 'K'), ...(ytd ? [f('2026-01-01', '2026-09-30', ytd, '10-Q', 'Q'), f('2025-01-01', '2025-09-30', ytdPrior, '10-Q', 'Q')] : [])];
  const facts = { facts: { 'us-gaap': { Revenues: units(flows(1000, 700, 760)), NetIncomeLoss: units(flows(100, 70, 80)), ResearchAndDevelopmentExpense: units(flows(50, 0, 0)) } } };
  const sub = { sic: '2080', sicDescription: 'Beverages', filings: { recent: { form: [], accessionNumber: [], filingDate: [], reportDate: [], primaryDocument: [] } } };
  const fin = buildFin(facts, sub, 3, {});
  assert.equal(fin.ltm_date, '2026-09-30');
  for (const [k, c] of Object.entries(fin.ltm)) if (c) assert.equal(c.periodEnd, fin.ltm_date, k + ' is on another date');
  assert.ok(fin.ltm_excluded.rd && fin.ltm_excluded.rd.period_end === '2025-12-31' && /no year-to-date figure/.test(fin.why.rd), JSON.stringify(fin.ltm_excluded));
});
test('R5 fail check: a thesis point with no linked number, no path or no tag is rejected', () => {
  assert.deepEqual(pointProblems({ text: 'Margins look strong.', figures: [], tag: 'F' }).slice(0, 2), ['no linked number', 'text shows no number']);
  assert.ok(pointProblems({ text: 'Revenue grew 5%.', figures: [{ label: 'g', value: 0.05, as_of: '2026', source: {} }], tag: 'F' }).some(p => /memo path/.test(p)));
  assert.ok(pointProblems({ text: 'Revenue grew 5%.', figures: [{ label: 'g', value: 0.05, path: 'x', source: {} }] }).some(p => /tag/.test(p)));
  assert.deepEqual(pointProblems({ text: 'Revenue grew 5%.', figures: [{ label: 'g', value: 0.05, path: 'x', source: {} }], tag: 'F' }), []);
});
test('R5: every bull and bear point in every frozen memo passes the fail check once rebuilt, and the builder never emits a failing point', () => {
  const FX = path.join(__dirname, 'fixtures', 'memo');
  for (const f of fs.readdirSync(FX).filter(x => x.endsWith('.json'))) {
    const m = JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
    const ev = buildCases({ history: m.history, shareholder_yield: m.shareholder_yield, scorecard: m.scorecard, moat: m.data.moat, latest_quarter: m.latest_quarter, reverse_summary: m.reverse_summary, srcOf: x => ({ ...x, url: 'https://www.sec.gov/x' }), entityName: m.entity.name, priceSrc: null, fin: m.data.fin, decision: m.decision, target: m.target, val: m.data.val });
    for (const it of [...ev.bull, ...ev.bear]) assert.deepEqual(pointProblems(it), [], f + ' ' + it.id);
    assert.ok(ev.bull.length + ev.bear.length >= 6, f + ': only ' + (ev.bull.length + ev.bear.length) + ' points');
  }
});
test('reference comps: rendered in their own table, labelled "not included in the median", and a 20-F filer gives that reason', () => {
  const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), { sanitizeSettings } = require('../lib/memo/settings');
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', 'jnj-deep.json'), 'utf8'));
  const before = JSON.stringify(m.data.val.peer_stats);
  m.data.val.reference_comps = { tickers: ['MRK', 'AZN'], note: 'Reference comps are a fixed list for this company, shown for comparison. This table adds nobody to the peer median.', rows: [{ ticker: 'MRK', name: 'Merck & Co', revenue_m: 64000, op_margin: 30, ev_ebitda: 9.1, pe: 12.5, ev_rev: 4.1, nm: {}, ltm_period_end: '2026-09-30', url: 'https://www.sec.gov/x' }, { ticker: 'AZN', name: 'AstraZeneca PLC', error: 'Files a 20-F (foreign private issuer, latest 20-F filed 2026-02-10); its statements are under IFRS with no US-GAAP XBRL on EDGAR, so its multiples cannot be computed on the same basis here.' }] };
  const model = sector.injectDoc(D.build(m, sanitizeSettings({}), { prior: null }), m);
  const i = model.blocks.findIndex(b => b.k === 'h2' && /Reference comps - /.test(b.t));
  assert.ok(i > 0, 'heading'); const tb = model.blocks.slice(i).find(b => b.k === 'table');
  const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : String(r.t || ''));
  assert.match(txt(tb.rows[0]), /MRK.*9\.1x.*not included in the median/); assert.match(txt(tb.rows[1]), /AZN.*20-F/); assert.match(tb.note, /adds nobody to the peer median/);
  assert.equal(JSON.stringify(m.data.val.peer_stats), before, 'the median is untouched');
});
test('review fixes: paying out more than free cash flow is never bull evidence; the story states the payout without opinion', () => {
  const FX = path.join(__dirname, 'fixtures', 'memo');
  for (const f of fs.readdirSync(FX).filter(x => x.endsWith('.json'))) {
    const m = JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
    const ev = buildCases({ history: m.history, shareholder_yield: m.shareholder_yield, scorecard: m.scorecard, moat: m.data.moat, latest_quarter: m.latest_quarter, reverse_summary: m.reverse_summary, srcOf: x => ({ ...x, url: 'https://www.sec.gov/x' }), entityName: m.entity.name, priceSrc: null, fin: m.data.fin, decision: m.decision, target: m.target, val: m.data.val });
    assert.ok(!ev.bull.some(x => x.id === 'returns_vs_fcf'), f);
    const story = require('../lib/memo/story').buildStory(m);
    assert.ok(![...story.going_well, ...story.getting_worse].some(x => /leaving little room/.test(x.text)), f + ': opinion wording');
    if (m.data.fin.financial) assert.ok(!story.getting_worse.some(x => x.kind === 'net_debt_up'), f + ': no net-debt line for a bank');
  }
});
test('review fixes: the patent table lists the largest products no exclusivity sentence names, each with the specific reason', () => {
  const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), { sanitizeSettings } = require('../lib/memo/settings');
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'memo', 'jnj-deep.json'), 'utf8'));
  m.data.moat.drivers.patents.top_unnamed = [{ label: 'DARZALEX', current: 14351e6, prior: 11670e6, growth: 0.2297 }];
  const model = sector.injectDoc(D.build(m, sanitizeSettings({}), { prior: null }), m);
  const i = model.blocks.findIndex(b => b.k === 'h2' && /^Patents, loss of exclusivity/.test(b.t)), tb = model.blocks.slice(i).find(b => b.k === 'table');
  const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : String(r.t || ''));
  const row = tb.rows.find(r => txt(r[0]) === 'DARZALEX'); assert.ok(row, 'DARZALEX row'); assert.match(txt(row[4]), /no 10-K sentence on exclusivity, patents or biosimilars names it/);
});
test('restated history (a separation): the break is found from the filings, growth and multi-year growth across it are not computed, mixed years have no margins', () => {
  const { restatementBasis } = require('../lib/memo/fin'), H = require('../lib/memo/history');
  const o = (start, end, val, accn, filed) => ({ start, end, val, accn, filed, form: '10-K' });
  // FY2020 and FY2021 first filed with the consumer business; the FY2023 10-K restates FY2021-22 without it
  const rev = [o('2020-01-01', '2020-12-31', 82584, 'K20', '2021-02-20'), o('2021-01-01', '2021-12-31', 93775, 'K21', '2022-02-20'), o('2020-01-01', '2020-12-31', 82584, 'K21', '2022-02-20'), o('2022-01-01', '2022-12-31', 94943, 'K22', '2023-02-20'), o('2021-01-01', '2021-12-31', 93775, 'K22', '2023-02-20'),
    o('2023-01-01', '2023-12-31', 85159, 'K23', '2024-02-20'), o('2022-01-01', '2022-12-31', 79990, 'K23', '2024-02-20'), o('2021-01-01', '2021-12-31', 78740, 'K23', '2024-02-20')];
  const ni = [o('2021-01-01', '2021-12-31', 20878, 'K21', '2022-02-20'), o('2021-01-01', '2021-12-31', 20878, 'K23', '2024-02-20'), o('2022-01-01', '2022-12-31', 17941, 'K22', '2023-02-20'), o('2022-01-01', '2022-12-31', 17941, 'K23', '2024-02-20'), o('2023-01-01', '2023-12-31', 35153, 'K23', '2024-02-20'), o('2020-01-01', '2020-12-31', 14714, 'K20', '2021-02-20')];
  const facts = { facts: { 'us-gaap': { Revenues: { units: { USD: rev } }, NetIncomeLoss: { units: { USD: ni } } } } };
  const cell = (v, accn, start, end, tag) => ({ v, accn, start, end, tag });
  const years = [{ fy: 2023, end: '2023-12-31', revenue: cell(85159, 'K23', '2023-01-01', '2023-12-31', 'Revenues'), netIncome: cell(35153, 'K23', '2023-01-01', '2023-12-31', 'NetIncomeLoss') },
    { fy: 2022, end: '2022-12-31', revenue: cell(79990, 'K23', '2022-01-01', '2022-12-31', 'Revenues'), netIncome: cell(17941, 'K23', '2022-01-01', '2022-12-31', 'NetIncomeLoss'), fcf: { v: 17000 } },
    { fy: 2021, end: '2021-12-31', revenue: cell(78740, 'K23', '2021-01-01', '2021-12-31', 'Revenues'), netIncome: cell(20878, 'K23', '2021-01-01', '2021-12-31', 'NetIncomeLoss'), fcf: { v: 19000 } },
    { fy: 2020, end: '2020-12-31', revenue: cell(82584, 'K20', '2020-01-01', '2020-12-31', 'Revenues'), netIncome: cell(14714, 'K20', '2020-01-01', '2020-12-31', 'NetIncomeLoss') }];
  const b = restatementBasis(facts, years);
  assert.deepEqual(b.breaks, [{ newer: 2021, older: 2020 }]); assert.deepEqual(b.restated_years.sort(), [2021, 2022]);
  assert.ok(b.per_year[2021].mixed && b.per_year[2022].mixed && !b.per_year[2023].mixed);
  const h = H.buildHistory(years, b), r21 = h.rows.find(r => r.fy === 2021), r22 = h.rows.find(r => r.fy === 2022);
  assert.equal(r21.growth, null); assert.match(r21.growth_note, /different basis/); assert.ok(Math.abs(r22.growth - (79990 / 78740 - 1)) < 1e-12);
  assert.equal(r21.fcf_margin, null); assert.match(r21.mixed_note, /not comparable/); assert.equal(h.cagr3.v, null); assert.match(h.cagr3.why, /different basis/);
});
test('debt: one method for every year; a partial reading is never shown as total debt (CAT, KO)', () => {
  const { buildFin } = require('../lib/memo/fin');
  const inst = (end, val, form, accn) => ({ end, val, form, accn, filed: end.slice(0, 4) + '-11-01' });
  const flow = (y, v) => ({ start: y + '-01-01', end: y + '-12-31', val: v, form: '10-K', accn: 'K' + y, filed: (y + 1) + '-02-01', fy: y, fp: 'FY' });
  const facts = { facts: { 'us-gaap': {
    Revenues: { units: { USD: [flow(2023, 1000), flow(2024, 1100), flow(2025, 1200)] } }, NetIncomeLoss: { units: { USD: [flow(2023, 100), flow(2024, 110), flow(2025, 120)] } },
    CashAndCashEquivalentsAtCarryingValue: { units: { USD: ['2023', '2024', '2025'].map(y => inst(y + '-12-31', 50, '10-K', 'K' + y)) } },
    ShortTermBorrowings: { units: { USD: ['2023', '2024', '2025'].map(y => inst(y + '-12-31', 40, '10-K', 'K' + y)) } },
    LongTermDebtNoncurrent: { units: { USD: ['2023', '2024', '2025'].map(y => inst(y + '-12-31', 300, '10-K', 'K' + y)) } },
  } } };
  const sub = { sic: '3531', filings: { recent: { form: [], accessionNumber: [], filingDate: [], reportDate: [], primaryDocument: [] } } };
  // the 10-K face presents a concept that only the latest year tags (dimension-only elsewhere)
  const face = { end: '2025-12-31', total: 400, has_current_line: true, items: [{ concept: 'ShortTermBorrowings', value: 40 }, { concept: 'LongTermDebtNoncurrent', value: 300 }, { concept: 'LongTermDebtCurrentDimOnly', value: 60 }] };
  // CAT-like: the generic reading (340) does not add up to the balance-sheet total (400) -> the face reading is kept, incomplete years show no debt
  const fin = buildFin(facts, sub, 3, { faceDebt: face });
  const debts = fin.years.map(y => (y.bal.debt ? y.bal.debt.v : null));
  assert.deepEqual(debts, [400, null, null], JSON.stringify(debts)); assert.match(fin.debt_note, /not shown for FY2024, FY2023/);
  // KO-like: the generic reading equals the balance-sheet total -> used for every year
  const face2 = { end: '2025-12-31', total: 340, has_current_line: true, items: [{ concept: 'ShortTermBorrowings', value: 40 }, { concept: 'LongTermDebtNoncurrentRenamed', value: 300 }] };
  const fin2 = buildFin(facts, sub, 3, { faceDebt: face2 });
  assert.deepEqual(fin2.years.map(y => y.bal.debt && y.bal.debt.v), [340, 340, 340]); assert.match(fin2.debt_note, /generic debt concepts for every year/);
});
test('guidance: actual-results columns are never a guidance vintage; datelines and glued headings are cut; long-range outlooks are not guidance', () => {
  const R = require('../lib/memo/release');
  const np = [];
  const tb = R.guidanceTables([['', 'YTD Actuals at June 30, 2026', 'Prior 2026 Guidance (1)', 'Revised 2026 Guidance'], ['AFFO per share', '$2.20', '$4.41 - $4.44', '$4.44 - $4.45']], np);
  assert.equal(tb.length, 1); assert.equal(tb[0].previous_vintage, 'Prior 2026 Guidance (1)'); assert.equal(tb[0].new_vintage, 'Revised 2026 Guidance'); assert.equal(tb[0].change, 'RAISED');
  const np2 = []; assert.equal(R.guidanceTables([['', 'YTD Actuals at June 30, 2026', 'Full year 2026 Guidance'], ['AFFO', '1.0 - 1.1', '4.4 - 4.5']], np2).length, 0); assert.match(np2[0], /actual results/);
  const st = R.guidanceSentences('Core constant currency 2 EPS increased 1.5% and 2%, respectively Guidance. Company updates fiscal 2026 financial guidance 2 PURCHASE, N.Y. - October 8, 2026 - PepsiCo today reported results. The Outlook is reflective of policy and technology improvement to 2050.');
  assert.deepEqual(st.map(x => x.quote), ['Company updates fiscal 2026 financial guidance']);
  assert.deepEqual(R.guidanceSentences('The Home Depot Announces Second Quarter Fiscal 2026 Results; Reaffirms Fiscal 2026 Guidance ATLANTA, August 18, 2026 -- The Home Depot reported sales.').map(x => x.class), ['REITERATED']);
});
test('peer relevance: a sibling-code peer whose SEC industry shares no line of business with the target is a loose match and excluded; same-code and segment peers are never judged this way', () => {
  const PS = require('../lib/memo/peerstats'), T = { sic: '3531', industry: 'Construction Machinery & Equip' };
  assert.match(PS.relevance(T, { sic: '3533', industry: 'Oil & Gas Field Machinery & Equipment', sic_match: 'sibling SIC 353x' }), /Loose match/);
  assert.equal(PS.relevance(T, { sic: '3530', industry: 'Construction, Mining & Materials Handling Machinery & Equip', sic_match: 'sibling SIC 353x' }), null);
  assert.equal(PS.relevance(T, { sic: '3533', industry: 'Oil & Gas Field Machinery & Equipment', sic_match: 'exact SIC 3531' }), null);
  assert.equal(PS.relevance(T, { sic: '3533', industry: 'Oil & Gas Field Machinery & Equipment', sic_match: 'sibling SIC 353x', segment_peer: 'X' }), null);
  assert.equal(PS.relevance({ industry: 'Services-Prepackaged Software' }, { industry: 'Services-Computer Programming, Data Processing, Etc.', sic_match: 'sibling SIC 737x' }), null);
});
test('segment labels: a generic line-item label ("Net sales", "Other") or one shared by several members is not used as the member name', () => {
  const D = require('../lib/memo/drivers');
  const m = D.cleanLabels(new Map([['a:WalmartUSMember', 'Net sales'], ['a:IntlMember', 'Net sales'], ['a:SamsMember', 'Other'], ['a:XMember', 'Sam’s Club U.S.']]));
  assert.deepEqual([...m.keys()], ['a:XMember']);
});
test('quarter label: the headline\'s own quarter wins over a quarter named later in the text (guidance)', () => {
  const Q = require('../lib/memo/quarter');
  const r = Q.parseRelease('<p>Walmart Inc. announces second-quarter results with strong growth.</p><p>The Company issues guidance for the third quarter 2027 of fiscal 2027.</p>');
  assert.match(r.quarter_label, /^second-quarter/);
});
// a tag or label printed twice ("ESTIMATE [E]: [E] ESTIMATE:", "[F] [F]") is a rendering defect: fails here for every frozen memo, every layout, model and HTML
const DOUBLED = /(\[[FEO]\])[\s:.,;\-]*\1|ESTIMATE\W{0,4}\[E\]\W{0,4}\[E\]|\[E\]\W{0,4}ESTIMATE\W{0,4}\[E\]|ESTIMATE\W{0,8}(\[E\]\W{0,4})?ESTIMATE/;
test('no doubled tag or label anywhere in a memo (model text and rendered HTML, every frozen memo and layout)', () => {
  const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), { sanitizeSettings } = require('../lib/memo/settings'), { renderHtml } = require('../lib/memo/render-html');
  const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join(' ') : r.t != null ? String(r.t) : '');
  const FX = path.join(__dirname, 'fixtures', 'memo'), bad = [];
  assert.ok(DOUBLED.test('ESTIMATE [E]: [E] ESTIMATE: latest period end') && DOUBLED.test('Revenue [F] [F]') && !DOUBLED.test('Revenue [F] [S1] and margin [E]'), 'the checker itself');
  for (const f of fs.readdirSync(FX).filter(x => x.endsWith('.json'))) for (const template of ['full', 'default']) {
    const m = JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8')), model = sector.injectDoc(D.build(m, sanitizeSettings({ template }), { prior: null }), m);
    for (const b of model.blocks) { const parts = [b.t, b.title, b.caption, b.note, txt(b.r), ...(b.items || []).map(txt), ...(b.rows || []).map(r => (Array.isArray(r) ? r.map(txt) : [txt(r)])).flat()]; for (const t of parts) if (t && DOUBLED.test(String(t))) bad.push(`${f}/${template}: ${String(t).match(DOUBLED)[0]} in "${String(t).slice(0, 80)}"`); }
    const html = renderHtml(model, m, sanitizeSettings({ template })).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const hm = html.match(DOUBLED); if (hm) bad.push(`${f}/${template} HTML: ${hm[0]}`);
  }
  assert.deepEqual(bad.slice(0, 5), []);
});
test('one-time item: a litigation charge above 3% of LTM EBITDA in the latest 10-Q gives EV/EBITDA and margin with and without it; smaller or older items do not', () => {
  const OT = require('../lib/memo/onetime');
  const ctx = (id, s, e, dims = '') => `<xbrli:context id="${id}"><xbrli:period><xbrli:startDate>${s}</xbrli:startDate><xbrli:endDate>${e}</xbrli:endDate></xbrli:period>${dims}</xbrli:context>`;
  const html = ctx('q3', '2026-06-29', '2026-09-27', '<xbrli:segment><xbrldi:explicitMember dimension="srt:LitigationCaseAxis">jnj:TalcMember</xbrldi:explicitMember></xbrli:segment>') + ctx('old', '2024-12-30', '2025-03-30')
    + '<ix:nonFraction name="us-gaap:LitigationSettlementExpense" contextRef="q3" unitRef="usd" scale="9">5.5</ix:nonFraction><ix:nonFraction name="us-gaap:LitigationSettlementExpense" contextRef="old" unitRef="usd" scale="9">7.0</ix:nonFraction>';
  const fin = { ltm: { ebitda: { v: 32.829e9 }, revenue: { v: 99.3e9, periodEnd: '2026-09-27' }, netIncome: { periodEnd: '2026-09-27' }, operatingIncome: { v: 24.738e9, derived: true, components: [{ label: 'Other non-operating income (expense), net', v: -6.9e9 }] } } };
  const o = OT.oneTimeItems(html, fin, { ev: 674857 }, { accn: 'A', form: '10-Q', filed: '2026-10-21', url: 'https://www.sec.gov/x' });
  assert.equal(o.value, 5.5e9, 'the 2025 fact is outside the LTM window'); assert.equal(o.placement, 'outside');
  assert.ok(Math.abs(o.ev_ebitda_without - 674857e6 / 32.829e9) < 1e-9 && Math.abs(o.ev_ebitda_with - 674857e6 / 27.329e9) < 1e-9);
  assert.ok(Math.abs(o.op_margin_with - 19.238e9 / 99.3e9) < 1e-12);
  const tagged = OT.oneTimeItems(html, { ltm: { ...fin.ltm, operatingIncome: { v: 24.738e9 } } }, { ev: 674857 }, {}); assert.equal(tagged.placement, 'inside'); assert.ok(Math.abs(tagged.ebitda_without - (32.829e9 + 5.5e9)) < 1);
  assert.equal(OT.oneTimeItems(html, { ltm: { ...fin.ltm, ebitda: { v: 400e9 } } }, { ev: 1 }, {}), null, 'below 3% of EBITDA: no line');
});
test('acquired revenue: a deal is named only beside its own segment / area line and total revenue, never beside a product line', () => {
  const A = require('../lib/memo/acquired');
  const segments = { fy_end: '2025-12-28', groups: { segment: [{ member: 'x:MedTechMember', label: 'Med Tech' }, { member: 'x:IMMember', label: 'Innovative Medicine' }], area: [{ label: 'Oncology', segment: 'Innovative Medicine' }, { label: 'Neuroscience', segment: 'Innovative Medicine' }, { label: 'Cardiovascular', segment: 'Med Tech' }], product: [{ label: 'CAPLYTA', segment: 'Innovative Medicine', area: 'Neuroscience' }, { label: 'DARZALEX', segment: 'Innovative Medicine', area: 'Oncology' }] } };
  const text = 'Amortization of $1.4 billion related to the Shockwave acquisition in the MedTech business. Increased investment related to the acquisition of Intra-Cellular (CAPLYTA) in 2025.';
  const deals = A.placeDeals([{ name: 'Shockwave Medical Inc.', member: 'x:ShockwaveMember', date: '2024-05-31' }, { name: 'Intra Cellular Therapies Inc.', member: 'x:ICMember', date: '2025-04-02' }, { name: 'Halda Therapeutics', member: 'x:HaldaMember', date: '2025-12-26' }], { text, segments });
  assert.equal(deals[0].segment, 'Med Tech'); assert.equal(deals[1].area, 'Neuroscience'); assert.equal(deals[2].segment, null);
  const moat = { segments, acquisitions: { deals } }, fy = segments.fy_end;
  assert.equal(A.acquiredNote(moat, fy, { kind: 'area', label: 'Oncology' }), '', 'no Shockwave (MedTech) on Oncology');
  assert.match(A.acquiredNote(moat, fy, { kind: 'area', label: 'Cardiovascular' }), /Shockwave/); assert.doesNotMatch(A.acquiredNote(moat, fy, { kind: 'area', label: 'Cardiovascular' }), /Intra/);
  assert.match(A.acquiredNote(moat, fy, { kind: 'area', label: 'Neuroscience' }), /Intra Cellular/);
  assert.equal(A.acquiredNote(moat, fy, { kind: 'product', label: 'DARZALEX' }), '', 'never on a product line');
  assert.match(A.acquiredNote(moat, fy), /Shockwave.*Intra Cellular.*Halda|Shockwave/, 'total revenue names every deal in the window');
});
test('reader-facing text: no doubled quote marks around verbatim quotes, no internal reason codes, and the tool version and build in every format', async () => {
  const D = require('../lib/memo/docmodel'), sector = require('../lib/memo/sector'), { sanitizeSettings } = require('../lib/memo/settings'), { renderHtml } = require('../lib/memo/render-html'), { renderPdf } = require('../lib/memo/render-pdf'), { renderDocx } = require('../lib/memo/render-docx'), { renderXlsx } = require('../lib/memo/render-xlsx'), RW = require('./helpers/reviewer-words');
  assert.equal(D.QT('"In the third quarter, we advanced."'), '“In the third quarter, we advanced.”'); assert.equal(D.QT('“Quoted”'), '“Quoted”');
  const FX = path.join(__dirname, 'fixtures', 'memo'), bad = [];
  for (const f of fs.readdirSync(FX).filter(x => x.endsWith('.json'))) {
    const m = JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8')), st = sanitizeSettings({}), model = sector.injectDoc(D.build(m, st, { prior: null }), m), h = renderHtml(model, m, st).replace(/<[^>]+>/g, ' ');
    if (/“\s*["“]|["”]\s*”/.test(h)) bad.push(f + ': doubled quote mark ' + h.match(/.{30}(“\s*["“]|["”]\s*”).{30}/)[0]);
    if (/SECTION_NOT_FOUND|ITEM_1_NOT_LOCATED/.test(h)) bad.push(f + ': internal reason code shown');
    if (!/Tool version [\d.]+ · build \S+/.test(h)) bad.push(f + ': no tool version / build in the HTML footer');
  }
  assert.deepEqual(bad, []);
  const m = JSON.parse(fs.readFileSync(path.join(FX, 'jnj-quick.json'), 'utf8')), st = sanitizeSettings({}), model = sector.injectDoc(D.build(m, st, { prior: null }), m), re = /Tool version [\d.]+ . build \S+/;
  const pdf = await renderPdf(D.part(model, 'main'), m, st), pt = RW.pdfText(pdf.bytes);
  assert.equal((pt.match(new RegExp(re.source, 'g')) || []).length, pdf.pages, 'every PDF page carries the build line');
  assert.match(await RW.zipText(await renderDocx(D.part(model, 'main'), m, st)), re); assert.match(await RW.zipText(await renderXlsx(m, st)), /Tool version [\d.]+/);
  assert.doesNotMatch(pt, /Karim Idriss/, 'the credit line stays on the site footer only');
});
(async () => {
  console.log('\n0.7.0 goal features');
  for (const [n, fn] of queue) { try { await fn(); console.log('  PASS', n); pass++; } catch (e) { console.error('  FAIL', n, '-', e.message); fail++; } }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
