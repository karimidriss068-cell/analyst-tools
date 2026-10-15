'use strict';
// Unit tests for lib/memo/template.js and settings.js template field
// Run: node test/template.js
const assert = require('assert');
const { TEMPLATES, resolveTemplate } = require('../lib/memo/template');
const { sanitizeSettings } = require('../lib/memo/settings');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  PASS', name); pass++; }
  catch (e) { console.error('  FAIL', name, '-', e.message); fail++; }
}

// ---------------------------------------------------------------------------
// 1. template.js — TEMPLATES object
// ---------------------------------------------------------------------------
console.log('\nTEMPLATES object');

test('default template exists and is not boutique', () => {
  assert.ok(TEMPLATES.default);
  assert.equal(TEMPLATES.default.boutique, false);
});

test('director template has exactly 13 sections numbered 1-13', () => {
  const d = TEMPLATES.director;
  assert.ok(d && d.director === true);
  const nums = Object.values(d.sections).map(x => x.num).sort((a, b) => a - b);
  assert.deepStrictEqual(nums, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
});

test('boutique template exists and is boutique', () => {
  assert.ok(TEMPLATES.boutique);
  assert.equal(TEMPLATES.boutique.boutique, true);
});

test('default template has exactly 12 sections', () => {
  assert.equal(Object.keys(TEMPLATES.default.sections).length, 12);
});

test('boutique template has exactly 13 sections', () => {
  assert.equal(Object.keys(TEMPLATES.boutique.sections).length, 13);
});

test('default section numbers are 2-13', () => {
  const nums = Object.values(TEMPLATES.default.sections).map(s => s.num).sort((a, b) => a - b);
  assert.deepStrictEqual(nums, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
});

test('boutique section numbers are 1-13', () => {
  const nums = Object.values(TEMPLATES.boutique.sections).map(s => s.num).sort((a, b) => a - b);
  assert.deepStrictEqual(nums, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
});

test('boutique empty sections are products_tech, strategy_growth, acquisition_history', () => {
  const s = TEMPLATES.boutique.sections;
  assert.equal(s.products_tech.empty, true);
  assert.equal(s.strategy_growth.empty, true);
  assert.equal(s.acquisition_history.empty, true);
});

test('boutique non-empty sections do not have empty:true', () => {
  const s = TEMPLATES.boutique.sections;
  assert.ok(!s.key_takeaways.empty);
  assert.ok(!s.company_overview.empty);
  assert.ok(!s.valuation.empty);
  assert.ok(!s.recent_developments.empty);
});

test('all sections have num and label', () => {
  for (const [key, tmpl] of Object.entries(TEMPLATES)) {
    for (const [id, sec] of Object.entries(tmpl.sections)) {
      assert.ok(typeof sec.num === 'number', `${key}.${id} missing num`);
      assert.ok(typeof sec.label === 'string' && sec.label.length > 0, `${key}.${id} missing label`);
    }
  }
});

// ---------------------------------------------------------------------------
// 2. resolveTemplate
// ---------------------------------------------------------------------------
console.log('\nresolveTemplate');

test('resolveTemplate("default") returns default template', () => {
  assert.equal(resolveTemplate('default'), TEMPLATES.default);
});

test('resolveTemplate("boutique") returns boutique template', () => {
  assert.equal(resolveTemplate('boutique'), TEMPLATES.boutique);
});

test('resolveTemplate(undefined) falls back to default', () => {
  assert.equal(resolveTemplate(undefined), TEMPLATES.default);
});

test('resolveTemplate(null) falls back to default', () => {
  assert.equal(resolveTemplate(null), TEMPLATES.default);
});

test('resolveTemplate("unknown") falls back to default', () => {
  assert.equal(resolveTemplate('unknown'), TEMPLATES.default);
});

// ---------------------------------------------------------------------------
// 3. settings.js — template field
// ---------------------------------------------------------------------------
console.log('\nsettings.js template field');

test('sanitizeSettings passes through "default"', () => {
  const s = sanitizeSettings({ template: 'default' });
  assert.equal(s.template, 'default');
});

test('sanitizeSettings passes through "boutique"', () => {
  const s = sanitizeSettings({ template: 'boutique' });
  assert.equal(s.template, 'boutique');
});

test('sanitizeSettings defaults to "director" when missing', () => {
  const s = sanitizeSettings({});
  assert.equal(s.template, 'director');
});

test('sanitizeSettings rejects unknown template values', () => {
  const s = sanitizeSettings({ template: 'custom' });
  assert.equal(s.template, 'director');
});

test('sanitizeSettings rejects injection attempt', () => {
  const s = sanitizeSettings({ template: '<script>alert(1)</script>' });
  assert.equal(s.template, 'director');
});

// ---------------------------------------------------------------------------
// 4. Section label content checks
// ---------------------------------------------------------------------------
console.log('\nSection label checks');

test('boutique key_takeaways label is "Key Takeaways"', () => {
  assert.equal(TEMPLATES.boutique.sections.key_takeaways.label, 'Key Takeaways');
});

test('boutique valuation is section 12', () => {
  assert.equal(TEMPLATES.boutique.sections.valuation.num, 12);
});

test('default valuation is section 7', () => {
  assert.equal(TEMPLATES.default.sections.valuation.num, 7);
});

test('boutique recent_developments is section 13', () => {
  assert.equal(TEMPLATES.boutique.sections.recent_developments.num, 13);
});

test('each template has a name string', () => {
  for (const tmpl of Object.values(TEMPLATES)) {
    assert.ok(typeof tmpl.name === 'string' && tmpl.name.length > 0);
  }
});

// ---------------------------------------------------------------------------
// 5. docmodel.build — boutique vs default section order (fixture, no network)
// ---------------------------------------------------------------------------
console.log('\ndocmodel.build template wiring');

const { build } = require('../lib/memo/docmodel');

function fixtureMemo(depth) {
  const bal = {
    cash: { v: 1e9, accn: 'A', end: '2025-12-31' },
    debt: { v: 2e9, accn: 'A', end: '2025-12-31' },
    equity: { v: 5e9, accn: 'A', end: '2025-12-31' },
    assets: { v: 10e9, accn: 'A', end: '2025-12-31' },
    receivables: null, inventory: null, payables: null, deposits: null, loans: null,
  };
  const yr = (fy) => ({
    fy, end: fy + '-12-31',
    revenue: { v: 1e10, accn: 'A', end: fy + '-12-31' },
    ebitda: { v: 3e9, accn: 'A', end: fy + '-12-31' },
    operatingIncome: { v: 2.5e9, accn: 'A', end: fy + '-12-31' },
    netIncome: { v: 2e9, accn: 'A', end: fy + '-12-31' },
    grossProfit: { v: 6e9, accn: 'A', end: fy + '-12-31' },
    ocf: { v: 2.5e9, accn: 'A', end: fy + '-12-31' },
    capex: { v: -0.5e9, accn: 'A', end: fy + '-12-31' },
    fcf: { v: 2e9, accn: 'A', end: fy + '-12-31' },
    eps: { v: 5, accn: 'A', end: fy + '-12-31' },
    bal, cogs: null,
  });
  return {
    schema: 'analyst-tools-memo/1', version: '0.3.0', depth: depth || 'standard',
    as_of: '2026-10-05', generated_at: '2026-10-05T12:00:00Z',
    entity: { ticker: 'TEST', name: 'Test Co', cik: '0000000001', industry: 'Misc', exchanges: ['NYSE'] },
    target: {
      price: 100, mcap: 100e9, ev: 102e9, revenue: 1e10, op_margin: 0.2, fcf_margin: 0.15,
      pe: 20, ev_ebitda: 10, pb: 3, roe: 0.2, roa: 0.1, ev_rev: 10, p_fcf: 50, fcf_yield: 0.02,
      cash: 1e9, debt: 2e9, ebitda: 3e9,
    },
    sources: [], failed_modules: [], beliefs: [], gaps: [], numbers: [], checks: [],
    summary: {
      thesis: 'Test thesis.', callText: 'At $100 {CALL}.',
      call: { key: 'fair', delta: 0, threshold: 0.15 },
      risk: { text: 'Sample risk', basis: 'fixture' },
    },
    call: { key: 'fair', delta: 0, threshold: 0.15 },
    football: { items: [] },
    model: {
      available: false, reason: 'fixture', reverse: null, scenarios: {},
      assumptions: { scenarios: {} }, defaults: { scenarios: {}, note: '' },
      weighted: null, weightedVsPrice: null,
    },
    verification: {
      verified: 0, sourced: 0, unverified: 0, notfound: 0, model: 0, assumptions: 0,
      total: 0, checks_pass: 0, checks_fail: 0, checks_nf: 0, definition: 'test',
    },
    data: {
      fin: {
        financial: false, years: [yr(2025), yr(2024)],
        growth: { revenueCagr: 0.1, revenueCagrYears: 2 },
        ltm: {
          revenue: { v: 1e10, periodEnd: '2025-12-31' },
          netIncome: { v: 2e9, periodEnd: '2025-12-31' },
          ocf: { v: 2.5e9 }, operatingIncome: { v: 2.5e9 }, grossProfit: { v: 6e9 },
          ebitda: { v: 3e9 }, capex: { v: -0.5e9 }, fcf: { v: 2e9 }, eps: { v: 5 }, sbc: null,
        },
        earnings_quality: null,
      },
      val: { peers: [], peer_stats: {}, peer_method: 'fixture', price: { as_of: '2026-10-05' } },
      moat: {
        business: { text: 'Test Co makes widgets for enterprises worldwide. It sells hardware and software.', fallback: false, source: null },
        indicators: [], stability: null,
      },
      mg: {
        insiders: { window_days: 365, form4_filings_in_window: 0, latest_filed: null, parsed: null, officers: [], links: {} },
        proxy: null, capital_allocation: [],
      },
      rk: { headings: [], headings_total: 0, source: null, flags: [] },
      nw: { expected: [], filings_events: [], news: [], news_reason: 'fixture' },
      fil: { provider: 'edgar', latest_10k: null, latest_10q: null },
    },
    narrative: null,
  };
}

function sectionH1s(blocks) {
  return blocks.filter(b => b.k === 'h1' && !/^Verification/.test(b.t)).map(b => b.t);
}

test('boutique build produces 13 numbered body sections in order', () => {
  const r = build(fixtureMemo(), sanitizeSettings({ template: 'boutique' }));
  const h1 = sectionH1s(r.blocks);
  assert.equal(h1.length, 13);
  assert.ok(h1[0].startsWith('1. Key Takeaways'));
  assert.ok(h1[2].startsWith('3. Products, Services'));
  assert.ok(h1[5].startsWith('6. Key Acquisition History'));
  assert.ok(h1[9].startsWith('10. Capital Structure'));
  assert.ok(h1[11].startsWith('12. Valuation'));
  assert.ok(h1[12].startsWith('13. Recent Developments'));
});

test('default build keeps legacy section numbers 2-13 (no Key Takeaways)', () => {
  const r = build(fixtureMemo(), sanitizeSettings({ template: 'default' }));
  const h1 = sectionH1s(r.blocks);
  assert.equal(h1.length, 12);
  assert.ok(h1[0].startsWith('2. Thesis'));
  assert.ok(h1[5].startsWith('7. Valuation'));
  assert.ok(!h1.some(t => /Key Takeaways|Capital Structure/.test(t)));
});

test('boutique empty sections render [ANALYST TO COMPLETE] prompts', () => {
  const r = build(fixtureMemo(), sanitizeSettings({ template: 'boutique' }));
  const prompts = r.blocks.filter(b => b.k === 'prompt');
  assert.ok(prompts.length >= 3);
  const joined = prompts.map(b => b.r.map(x => x.t).join('')).join('\n');
  assert.ok(joined.includes('[ANALYST TO COMPLETE]'));
  assert.ok(/Revenue breakdown|product/i.test(joined));
  assert.ok(/acquisition/i.test(joined));
  assert.ok(/Capital allocation|growth/i.test(joined));
});

test('boutique memo-date tile sub mentions boutique', () => {
  const r = build(fixtureMemo(), sanitizeSettings({ template: 'boutique' }));
  const tiles = r.blocks.find(b => b.k === 'tiles').tiles;
  const date = tiles.find(x => x.l === 'Memo date');
  assert.ok(date.sub.includes('boutique'));
});

test('default memo-date tile sub does not say boutique', () => {
  const r = build(fixtureMemo(), sanitizeSettings({ template: 'default' }));
  const tiles = r.blocks.find(b => b.k === 'tiles').tiles;
  const date = tiles.find(x => x.l === 'Memo date');
  assert.ok(!/boutique/i.test(date.sub));
});

test('how-produced footer names the active template', () => {
  const rb = build(fixtureMemo(), sanitizeSettings({ template: 'boutique' }));
  const rd = build(fixtureMemo(), sanitizeSettings({ template: 'default' }));
  const textOf = (r) => r.blocks.filter(b => b.k === 'p').map(b => b.r.map(x => x.t).join('')).join('\n');
  assert.ok(/Template: Boutique/.test(textOf(rb)));
  assert.ok(/Template: Default/.test(textOf(rd)));
});

test('boutique appendices keep risks/gaps as H2 (not renumbered body)', () => {
  const r = build(fixtureMemo(), sanitizeSettings({ template: 'boutique' }));
  const h2 = r.blocks.filter(b => b.k === 'h2').map(b => b.t);
  assert.ok(h2.some(t => /Appendix A.*Risks/i.test(t)));
  assert.ok(h2.some(t => /Appendix B.*Gaps|Open Questions/i.test(t)));
});

test('unknown template settings fall back to the director layout', () => {
  const r = build(fixtureMemo(), sanitizeSettings({ template: 'nope' }));
  const h1 = sectionH1s(r.blocks);
  assert.ok(h1[0].startsWith('1. Opening story'));
});

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------
console.log(`\n${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
