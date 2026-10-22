'use strict';
// Phase 4: the 13-section full memo. Every number carries [F] fact / [E] estimate / [O] opinion; no section is silently
// empty; every gap carries a reason code; the NM limits are editable. Runs offline on frozen memo JSON (test/fixtures/memo).
// Run: node test/tags.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { sanitizeSettings } = require('../lib/memo/settings');
const D = require('../lib/memo/docmodel');
const sector = require('../lib/memo/sector');
const TC = require('../lib/memo/tagcheck');
const PS = require('../lib/memo/peerstats');

let pass = 0, fail = 0;
const test = (name, fn) => { try { fn(); console.log('  PASS', name); pass++; } catch (e) { console.error('  FAIL', name, '-', e.message); fail++; } };

const FX = path.join(__dirname, 'fixtures', 'memo');
const load = f => JSON.parse(fs.readFileSync(path.join(FX, f), 'utf8'));
const build = (memo, template = 'full') => sector.injectDoc(D.build(memo, sanitizeSettings({ template }), { prior: null }), memo);
const fixtures = fs.readdirSync(FX).filter(f => f.endsWith('.json')).sort();
const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
const CODES = ['NOT_TAGGED', 'NOT_APPLICABLE_SECTOR', 'DATA_LAG', 'NOT_DISCLOSED', 'LAYOUT_NOT_RECOGNIZED', 'FETCH_FAILED', 'NOT_COMPARABLE', 'NOT_SET', 'NOT_PARSED']; // NOT_SET and NOT_PARSED added in 0.7.0

console.log('\ntagcheck rules');
test('a number without a tag is a violation', () => {
  const r = TC.check([{ k: 'h1', t: '1. X' }, { k: 'p', r: [{ t: 'Revenue grew 12.5% last year.' }] }]);
  assert.equal(r.violations.length, 1);
});
test('a tagged number with a cited source passes', () => {
  const r = TC.check([{ k: 'h1', t: '1. X' }, { k: 'p', r: [{ t: 'Revenue grew 12.5%' }, { t: ' [F]', l: 'https://www.sec.gov/x', title: '10-K' }, { t: ' [S1]', l: 'https://www.sec.gov/x' }] }]);
  assert.equal(r.violations.length, 0);
});
test('[F] with no filing source anywhere in the section is a violation', () => {
  const r = TC.check([{ k: 'h1', t: '1. X' }, { k: 'p', r: [{ t: 'Revenue grew 12.5% [F]' }] }]);
  assert.ok(r.violations.some(v => /source/.test(v.why)), 'must name the missing source');
});
test('[E] needs no filing source', () => {
  assert.equal(TC.check([{ k: 'h1', t: '1. X' }, { k: 'p', r: [{ t: 'Implied growth 8% [E]' }] }]).violations.length, 0);
});
test('years, dates, accession numbers, form names and source ids are not data numbers', () => {
  const s = 'Filed 2026-02-11 (accession 0000200406-26-000016, 10-K, FY2025, Q3, S12), Item 1A, CIK 200406.';
  assert.equal(TC.hasNumber(s), false);
  assert.equal(TC.hasNumber('Margin 26.8%'), true);
});
test('a table row with numbers but no Tag cell is a violation; with a Tag cell it passes', () => {
  const head = ['Item', 'Value'];
  assert.equal(TC.check([{ k: 'h1', t: '1. X' }, { k: 'table', head, cols: [], rows: [['Revenue', '100']] }]).violations.length, 1);
  const ok = TC.check([{ k: 'h1', t: '1. X' }, { k: 'table', head: [...head, 'Tag'], cols: [], rows: [['Revenue', '100', '[E]']] }]);
  assert.equal(ok.violations.length, 0);
});
test('a tile with a number and no tag is a violation', () => {
  assert.equal(TC.check([{ k: 'tiles', tiles: [{ l: 'Price', v: '$10.00' }] }]).violations.length, 1);
});
test('blocks created with no basis stay untagged, so a new untagged number fails the build', () => {
  const m = load(fixtures[0]);
  const model = build(m);
  model.blocks.splice(5, 0, { k: 'p', r: [{ t: 'A new paragraph with 42.7% in it.' }] });
  const r = TC.check(model.blocks);
  assert.ok(r.violations.some(v => /42\.7/.test(v.text)), 'the injected number must be reported');
});

console.log('\nfixtures: ' + fixtures.join(', '));
for (const f of fixtures) {
  const memo = load(f);
  for (const tmpl of ['full', 'default', 'boutique']) {
    test(`${f} / ${tmpl}: every number is tagged and every [F] has a source`, () => {
      const r = TC.check(build(memo, tmpl).blocks);
      assert.ok(r.units > 50, 'expected a real memo, got ' + r.units + ' numeric units');
      assert.equal(r.violations.length, 0, r.violations.slice(0, 3).map(v => `${v.section}: ${v.why}: ${v.text}`).join(' || '));
      assert.equal(r.tagged, r.units);
    });
  }
  test(`${f}: full layout has exactly 13 numbered sections, in order, none empty`, () => {
    const model = build(memo);
    const h1 = model.blocks.filter(b => b.k === 'h1' && /^\d+\. /.test(b.t)).slice(0, 13);
    assert.deepStrictEqual(h1.map(b => parseInt(b.t, 10)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    assert.equal(model.sections.length, 13);
    const idx = model.blocks.map((b, i) => (b.k === 'h1' && /^\d+\. /.test(b.t) ? i : -1)).filter(i => i >= 0).slice(0, 13);
    idx.forEach((start, i) => {
      const end = i + 1 < idx.length ? idx[i + 1] : model.blocks.length;
      const body = model.blocks.slice(start + 1, end).filter(b => !b.secsrc && b.k !== 'prompt' && b.k !== 'h2' && b.k !== 'pb' && b.k !== 'cols');
      assert.ok(body.length > 0, `section ${i + 1} has no content and no not-found note`);
    });
  });
  test(`${f}: every NOT FOUND line carries a reason code`, () => {
    const model = build(memo);
    const nfs = model.blocks.filter(b => b.nf);
    for (const b of nfs) {
      const s = txt(b.r);
      const m = /^NOT FOUND \[([A-Z_]+)\]/.exec(s);
      assert.ok(m && CODES.includes(m[1]), 'bad or missing reason code: ' + s.slice(0, 120));
    }
  });
}

console.log('\nclassification (what is a fact, what is an estimate)');
const jnj = load(fixtures.find(f => /jnj/.test(f) && /deep/.test(f)) || fixtures[0]);
const { withUser, FULL, BASE_ONLY } = require('./helpers/with-user');
const tagOfRowIn = (b, re) => { const r = b.rows.find(x => re.test(x.map(txt).join(' '))); return txt(r[r.length - 1]); };
const tableWith = (model, first) => model.blocks.find(b => b.k === 'table' && b.rows.some(r => txt(r[0]) === first));
test('no user assumptions: statement, history and yield rows are [F]; the reverse DCF range is [E]; there is no forward DCF', () => {
  const model = build(jnj);
  assert.equal(tagOfRowIn(tableWith(model, 'Revenue'), /^Revenue/), '[F]');
  const hist = model.blocks.find(b => b.k === 'table' && b.rows.some(r => txt(r[0]) === 'FCF conversion (FCF / net income)') && b.rows.some(r => txt(r[0]) === 'Operating margin'));
  assert.ok(hist && hist.rows.every(r => txt(r[r.length - 1]) === '[F]'), 'history table rows are [F]');
  const y = model.blocks.find(b => b.k === 'table' && b.rows.some(r => txt(r[0]) === 'Shareholder yield'));
  assert.ok(y && y.rows.every(r => txt(r[r.length - 1]) === '[F]'), 'shareholder yield rows are [F]');
  const grid = model.blocks.find(b => b.k === 'table' && (b.head || []).some(h => /terminal growth/.test(txt(h))) && b.rows.some(r => /^WACC/.test(txt(r[0]))));
  assert.ok(grid && grid.rows.every(r => txt(r[r.length - 1]) === '[E]'), 'reverse DCF grid rows are [E]');
  assert.ok(model.blocks.every(b => !(b.k === 'p' && /Base case: PV of years/.test(txt(b.r)))), 'no DCF base case without assumptions');
  assert.ok(model.blocks.some(b => b.k === 'p' && /enter your assumptions/i.test(txt(b.r))));
  const seg = model.blocks.find(b => b.k === 'table' && b.rows.some(r => /DARZALEX/.test(txt(r[0]))));
  assert.ok(seg && txt(seg.rows[0][seg.rows[0].length - 1]) === '[F]', 'product revenue is a fact');
});
test('with user assumptions: the DCF base case, the sensitivity grid, the outcome grid and the reverse DCF at your inputs are [E]', () => {
  const m = withUser(jnj, FULL);
  const model = build(m);
  const base = model.blocks.find(b => b.k === 'p' && /Base case: PV of years/.test(txt(b.r)));
  assert.ok(base && /\[E\]\s*$/.test(txt(base.r)), 'DCF base case paragraph must be [E]');
  const rev = model.blocks.find(b => b.k === 'p' && /At your inputs \(WACC/.test(txt(b.r)));
  assert.ok(rev && /\[E\]\s*$/.test(txt(rev.r)), 'reverse DCF at your inputs must be [E]');
  const sens = model.blocks.find(b => b.k === 'table' && b.rows.length === 6 && b.rows.every(r => /^WACC/.test(txt(r[0]))) && b.note && /no cell is a base case/.test(b.note));
  assert.ok(sens && sens.rows.every(r => txt(r[r.length - 1]) === '[E]'));
  const og = model.blocks.find(b => b.k === 'table' && (b.head || []).some(h => /year-10 FCF margin/.test(txt(h))));
  assert.ok(og && og.rows.every(r => txt(r[r.length - 1]) === '[E]'), 'outcome grid rows must be [E]');
  const r = TC.check(model.blocks);
  assert.equal(r.violations.length, 0, r.violations.slice(0, 2).map(v => v.why + ': ' + v.text).join(' || '));
});
test('base case only (no bear / bull / probabilities): every number is still tagged and the missing cases say "not set"', () => {
  const model = build(withUser(jnj, BASE_ONLY));
  const r = TC.check(model.blocks);
  assert.equal(r.violations.length, 0, r.violations.slice(0, 2).map(v => v.why + ': ' + v.text).join(' || '));
  const t = model.blocks.find(b => b.k === 'table' && (b.head || []).some(h => /DCF assumptions/.test(txt(h && h.t != null ? h.t : h))));
  assert.ok(t && t.rows.some(r2 => /not set/.test(r2.map(c => txt(c)).join(' '))), 'weighted row says not set');
});
test('the ROIC spread row is [E] (it uses the WACC you set); ROIC itself is [F]; without a WACC the spread reads "not set"', () => {
  for (const [m, want] of [[jnj, /not set/], [withUser(jnj, FULL), /\d/]]) {
    const model = build(m);
    const t = model.blocks.find(b => b.k === 'table' && b.rows.some(r => txt(r[0]) === 'ROIC - cost of capital'));
    assert.ok(t, 'decision table');
    const row = n => t.rows.find(r => txt(r[0]) === n);
    assert.equal(txt(row('ROIC - cost of capital').slice(-1)[0]), /\d/.test(row('ROIC - cost of capital').slice(1, -1).map(txt).join(' ')) ? '[E]' : '', 'a row with a number is [E]; "not set" carries no number and no tag');
    assert.equal(txt(row('ROIC').slice(-1)[0]), '[F]');
    assert.equal(txt(row('Dividends paid').slice(-1)[0]), '[F]');
    assert.match(row('ROIC - cost of capital').slice(1, -1).map(txt).join(' '), want);
  }
});

console.log('\nsections never silently empty');
test('with every analyst module missing, all 13 sections still render and say why', () => {
  const m = JSON.parse(JSON.stringify(load(fixtures.find(f => /quick/.test(f)) || fixtures[0])));
  m.data = { fil: m.data.fil, fin: { ...m.data.fin, years: [], ltm: {}, earnings_quality: null }, val: null, moat: null, mg: null, rk: null, nw: null };
  m.latest_quarter = null; m.decision = null; m.projection = null; m.cases = null; m.outcome_table = null; m.business_translation = null; m.reverse_summary = null;
  m.failed_modules = ['moat', 'management', 'risks', 'news', 'valuation'];
  m.sources = m.sources.filter(s => s.kind === 'sec');
  const model = build(m);
  const r = TC.check(model.blocks);
  assert.equal(r.violations.length, 0, r.violations.slice(0, 2).map(v => v.why + ': ' + v.text).join(' || '));
  assert.equal(model.sections.length, 13);
  const nf = model.blocks.filter(b => b.nf);
  assert.ok(nf.length >= 6, 'expected many explicit not-found lines, got ' + nf.length);
  for (const b of nf) assert.match(txt(b.r), /^NOT FOUND \[[A-Z_]+\]/);
  for (const s of model.sections) assert.ok(s.blocks + s.not_found_notes > 0, `section ${s.num} empty`);
});
test('an unrecognised earnings-release layout says so, with the 8-K link, never blank', () => {
  const m = JSON.parse(JSON.stringify(load(fixtures.find(f => /quick/.test(f)) || fixtures[0])));
  const url = 'https://www.sec.gov/Archives/edgar/data/1/000000000026000001/ex991.htm';
  m.latest_quarter = { quarter_label: null, vs_prior_year: [], vs_last_quarter: [], banner: null, source: { url, accn: '0000000000-26-000001', filed: '2026-10-01' }, release_parse: { status: 'LAYOUT_NOT_RECOGNIZED', url, missing: ['headline_metrics'], found: {}, message: 'earnings release layout not recognized' } };
  const model = build(m);
  const b = model.blocks.find(x => x.nf && /earnings release layout not recognized/.test(txt(x.r)));
  assert.ok(b, 'expected the layout message');
  assert.match(txt(b.r), /\[LAYOUT_NOT_RECOGNIZED\]/);
  assert.ok(b.r.some(r => r.l === url), 'must link to the 8-K release');
});
test('a company with no earnings release (no 8-K Item 2.02) shows NOT_DISCLOSED, not a blank section', () => {
  const m = JSON.parse(JSON.stringify(load(fixtures.find(f => /quick/.test(f)) || fixtures[0])));
  m.latest_quarter = null; m.data.fil.latest_quarter = null; m.data.fil.latest_quarter_error = { code: 'NO_RELEASE', reason: 'none' };
  const b = build(m).blocks.find(x => x.nf && /Latest earnings release/.test(txt(x.r)));
  assert.ok(b && /\[NOT_DISCLOSED\]/.test(txt(b.r)));
});
test('a bank gets NOT_APPLICABLE_SECTOR for measures that do not apply', () => {
  const bank = fixtures.find(f => /jpm|bank/i.test(f));
  if (!bank) return;
  const model = build(load(bank));
  const hit = model.blocks.some(x => x.nf && /NOT_APPLICABLE_SECTOR/.test(txt(x.r)));
  assert.ok(hit, 'expected at least one NOT_APPLICABLE_SECTOR note for a bank');
});

console.log('\nPhase 5 loose ends');
for (const f of ['wmt-quick.json', 'cvx-quick.json']) {
  test(`${f}: a release that fails the 10-Q cross-check shows "layout not recognized" and no release figures`, () => {
    const m = load(f);
    assert.equal(m.latest_quarter.release_parse.status, 'LAYOUT_NOT_RECOGNIZED');
    assert.equal(m.latest_quarter.vs_prior_year.length, 0);
    assert.ok(!(m.numbers || []).some(n => /^lq\.(sales|net_income|eps)$/.test(n.key)), 'no release figures in the number register');
    const model = build(m);
    const b = model.blocks.find(x => x.nf && /earnings release layout not recognized/.test(txt(x.r)));
    assert.ok(b, 'layout message'); assert.ok(b.r.some(r => /^https:\/\/www\.sec\.gov\//.test(r.l || '')), '8-K link');
  });
}
test('peer revenue mix is "not measured" when labels do not match, never 0%', () => {
  const jnj = load('jnj-deep.json');
  const peers = jnj.data.val.peers.filter(p => p.why && p.why.some(x => /revenue mix/.test(x)));
  assert.ok(peers.length, 'peers with a mix line');
  for (const p of peers) {
    const line = p.why.find(x => /revenue.mix/.test(x));
    assert.ok(/not measured/.test(line) || /overlap [1-9]\d?%|overlap 100%/.test(line), line);
    assert.ok(!/overlap 0%/.test(line), line);
  }
  assert.ok(peers.some(p => p.why.some(x => /not measured/.test(x))), 'at least one peer is not measured');
});

console.log('\nNM limits (editable)');
test('defaults are 60x / 80x / 30x', () => {
  assert.deepStrictEqual(PS.normLimits(null), { ev_to_ebitda: 60, pe_ratio: 80, ev_to_revenue: 30 });
});
test('"40,50,10" and an object override; garbage and out-of-range fall back per field', () => {
  assert.deepStrictEqual(PS.normLimits('40,50,10'), { ev_to_ebitda: 40, pe_ratio: 50, ev_to_revenue: 10 });
  assert.deepStrictEqual(PS.normLimits({ ev_to_ebitda: 25 }), { ev_to_ebitda: 25, pe_ratio: 80, ev_to_revenue: 30 });
  assert.deepStrictEqual(PS.normLimits('abc,0,99999'), { ev_to_ebitda: 60, pe_ratio: 80, ev_to_revenue: 30 });
});
test('lowering the limit moves a multiple from the statistics into NM', () => {
  const rows = [{ ev_to_ebitda: 10 }, { ev_to_ebitda: 20 }, { ev_to_ebitda: 45 }, { ev_to_ebitda: 14 }];
  const a = PS.robustStats(rows, 'ev_to_ebitda');
  const b = PS.robustStats(rows, 'ev_to_ebitda', PS.normLimits('30,80,30'));
  assert.equal(a.n, 4); assert.equal(a.nm_extreme, 0);
  assert.equal(b.n, 3); assert.equal(b.nm_extreme, 1);
  assert.ok(a.median !== b.median);
});
test('the methodology section lists the limits actually used', () => {
  const m = JSON.parse(JSON.stringify(jnj));
  m.data.val.nm_limits = { ev_to_ebitda: 35, pe_ratio: 80, ev_to_revenue: 30 };
  const model = build(m);
  const t = model.blocks.find(b => b.k === 'table' && (b.head || []).some(h => /NM above/.test(txt(h))));
  assert.ok(t, 'methodology table');
  assert.equal(txt(t.rows[0][1]), '35x');
  assert.equal(txt(t.rows[0][2]), '60x');
});
test('settings default to the full template', () => {
  assert.equal(sanitizeSettings({}).template, 'full');
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
