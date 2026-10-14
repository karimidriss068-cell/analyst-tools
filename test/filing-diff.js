'use strict';
// Unit tests for lib/memo/filing-diff.js — fixture HTML only (no network).
// Run: node test/filing-diff.js
const assert = require('assert');
const {
  extractFromDoc,
  extractCriticalAccounting,
  diffExtracts,
  classifyParagraphs,
  pickCurrentAndPrior10K,
  tenKRows,
} = require('../lib/memo/filing-diff');

let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); console.log('  PASS', name); pass++; }
  catch (e) { console.error('  FAIL', name, '-', e.message); fail++; }
}

// ---------------------------------------------------------------------------
// Fixture HTML builders
// ---------------------------------------------------------------------------
function wrap(body) {
  return `<html><body>${body}</body></html>`;
}

function bold(s) { return `<b>${s}</b>`; }

const R1 = 'Our revenue may be adversely affected by global economic conditions and market demand.';
const R1b = 'Our revenue may be adversely affected by global economic conditions, market demand and geopolitical risks.';
const R2 = 'Cybersecurity breaches may expose our systems and data to unauthorized access or attack.';
const R3 = 'We depend on key personnel whose loss could materially harm our business operations.';
const R4 = 'We operate in a highly competitive market which may reduce our operating margins over time.';
const R5 = 'Compliance with changing environmental regulations may increase our operating costs significantly.';

function riskBlock(headings) {
  // Pad body so itemSection minLen (3000) is satisfied — mirrors real 10-K Item 1A length.
  const pad = ('The company faces numerous risks and uncertainties that could affect its business results of operations and financial condition. ').repeat(40);
  return [
    bold('ITEM 1A. RISK FACTORS'),
    '<p>' + pad + '</p>',
    ...headings.map(h => `<p>${bold(h)}</p><p>Supporting discussion of this risk factor for the reporting period, including historical context and forward-looking considerations that management believes are material to investors reviewing this annual report on Form 10-K.</p>`),
    bold('ITEM 1B. UNRESOLVED STAFF COMMENTS'),
    '<p>None.</p>',
  ].join('\n');
}

function caBlock(title, heads, paras) {
  const lines = [`<p>${bold(title)}</p>`];
  for (let i = 0; i < heads.length; i++) {
    lines.push(`<p>${bold(heads[i] + '.')}</p>`);
    lines.push(`<p>${paras[i] || ('Detailed accounting estimate discussion for ' + heads[i] + ' covering assumptions and methodology used by management.')}</p>`);
  }
  lines.push('<p>ITEM 8. FINANCIAL STATEMENTS</p>');
  return lines.join('\n');
}

function makeDoc(html) {
  return { ok: true, html, row: { accession: '0000000000-24-000001', form: '10-K', filed: '2024-02-01', reportDate: '2023-12-31', primaryDoc: 'd10k.htm' }, links: { doc: 'https://example.com/d10k.htm' }, form: '10-K', filed: '2024-02-01', period: '2023-12-31' };
}

const PRIOR_HTML = wrap([
  '<p>ITEM 1. BUSINESS</p><p>We make industrial widgets for global customers.</p>',
  riskBlock([R1, R2, R3]),
  '<p>' + bold('Note 1. Summary of Significant Accounting Policies') + '</p>',
  '<p>Basis of presentation: the consolidated financial statements have been prepared in accordance with US GAAP for the periods presented.</p>',
  caBlock('Critical Accounting Estimates',
    ['Revenue Recognition', 'Goodwill Impairment', 'Inventory Valuation'],
    [
      'Revenue is recognized when control of goods transfers to the customer under contractual terms and collectibility is reasonably assured by management.',
      'Goodwill is tested annually for impairment using discounted cash flow models and market multiples that reflect management assumptions.',
      'Inventory is stated at the lower of cost or net realizable value with reserves based on aging and expected sell-through rates.',
    ]),
].join('\n'));

const CUR_HTML = wrap([
  '<p>ITEM 1. BUSINESS</p><p>We make industrial widgets and related services for global customers.</p>',
  riskBlock([R1b, R2, R4]), // R1 reworded, R3 removed, R4 added; R2 same
  '<p>' + bold('Note 1. Summary of Significant Accounting Policies') + '</p>',
  '<p>Basis of presentation: the consolidated financial statements have been prepared in accordance with US GAAP including recently adopted standards.</p>',
  caBlock('Critical Accounting Estimates',
    ['Revenue Recognition', 'Goodwill Impairment', 'Income Taxes'],
    [
      'Revenue is recognized when control of goods transfers to the customer under contractual terms and collectibility is reasonably assured by management.',
      'Goodwill is tested annually for impairment using discounted cash flow models reflecting updated management assumptions about growth.',
      'Income tax positions are evaluated under ASC 740 with reserves for uncertain tax positions based on technical merits of each position.',
    ]),
].join('\n'));

// ---------------------------------------------------------------------------
// tenKRows / pickCurrentAndPrior10K
// ---------------------------------------------------------------------------
console.log('\ntenKRows / pickCurrentAndPrior10K');

test('tenKRows dedupes by reportDate preferring 10-K over 10-K/A', () => {
  const sub = {
    filings: {
      recent: {
        form: ['10-K', '10-K/A', '10-Q', '10-K'],
        filingDate: ['2024-02-01', '2023-03-15', '2023-11-01', '2023-02-01'],
        reportDate: ['2023-12-31', '2022-12-31', '2023-09-30', '2022-12-31'],
        accessionNumber: ['a', 'b', 'c', 'd'],
        primaryDocument: ['1.htm', '2.htm', '3.htm', '4.htm'],
      },
    },
  };
  const rows = tenKRows(sub);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].accession, 'a'); // newest period
  assert.equal(rows[1].form, '10-K'); // preferred over 10-K/A for 2022
  assert.equal(rows[1].accession, 'd');
});

test('pickCurrentAndPrior10K needs two periods', () => {
  const sub = {
    filings: {
      recent: {
        form: ['10-K', '10-Q'],
        filingDate: ['2024-02-01', '2023-11-01'],
        reportDate: ['2023-12-31', '2023-09-30'],
        accessionNumber: ['a', 'c'],
        primaryDocument: ['1.htm', '3.htm'],
      },
    },
  };
  const r = pickCurrentAndPrior10K(sub);
  assert.equal(r.ok, false);
  assert.ok(/prior-year|Only one/i.test(r.reason));
  assert.ok(r.current);
});

test('pickCurrentAndPrior10K returns current + prior', () => {
  const sub = {
    filings: {
      recent: {
        form: ['10-K', '10-K'],
        filingDate: ['2024-02-01', '2023-02-01'],
        reportDate: ['2023-12-31', '2022-12-31'],
        accessionNumber: ['cur', 'pri'],
        primaryDocument: ['c.htm', 'p.htm'],
      },
    },
  };
  const r = pickCurrentAndPrior10K(sub);
  assert.equal(r.ok, true);
  assert.equal(r.current.accession, 'cur');
  assert.equal(r.prior.accession, 'pri');
});

// ---------------------------------------------------------------------------
// extractFromDoc / extractCriticalAccounting
// ---------------------------------------------------------------------------
console.log('\nextractFromDoc');

test('extracts risk headings from fixture', () => {
  const ex = extractFromDoc(makeDoc(PRIOR_HTML), { maxRisks: 12 });
  assert.equal(ex.ok, true);
  assert.ok(ex.risk_headings.items.length >= 3, 'got ' + ex.risk_headings.items.length);
  assert.ok(ex.risk_headings.items.some(h => /global economic/i.test(h)));
});

test('extracts critical accounting sub-headings', () => {
  const ca = extractCriticalAccounting(makeDoc(PRIOR_HTML));
  assert.equal(ca.found, true);
  assert.ok(/Critical Accounting/i.test(ca.heading));
  assert.ok(ca.headings.some(h => /Revenue Recognition/i.test(h)));
  assert.ok(ca.headings.some(h => /Goodwill/i.test(h)));
  assert.ok(ca.paragraphs.length >= 2);
});

test('extracts accounting policies excerpt', () => {
  const ex = extractFromDoc(makeDoc(PRIOR_HTML));
  assert.ok(ex.accounting_policies);
  assert.ok(/GAAP/i.test(ex.accounting_policies));
});

test('missing CAE section → found:false with reason', () => {
  const html = wrap([
    '<p>ITEM 1. BUSINESS</p><p>Widgets.</p>',
    riskBlock([R1, R2, R3]),
  ].join('\n'));
  const ca = extractCriticalAccounting(makeDoc(html));
  assert.equal(ca.found, false);
  assert.ok(ca.reason && /not located/i.test(ca.reason));
});

test('failed doc → ok:false with reason (no invented content)', () => {
  const ex = extractFromDoc({ ok: false, reason: 'No 10-K found in the recent filings list on EDGAR.' });
  assert.equal(ex.ok, false);
  assert.ok(ex.reason);
  assert.equal(ex.risk_headings.items.length, 0);
  assert.equal(ex.critical_accounting.found, false);
});

// ---------------------------------------------------------------------------
// classifyParagraphs
// ---------------------------------------------------------------------------
console.log('\nclassifyParagraphs');

test('identical paragraphs → same_count', () => {
  const a = ['Revenue is recognized when control transfers to the customer under contract terms.'];
  const r = classifyParagraphs(a, a);
  assert.equal(r.same_count, 1);
  assert.equal(r.added.length, 0);
  assert.equal(r.removed.length, 0);
});

test('new paragraph → added', () => {
  const r = classifyParagraphs(
    ['Revenue is recognized when control transfers to the customer under contract terms.'],
    [
      'Revenue is recognized when control transfers to the customer under contract terms.',
      'Income tax positions are evaluated under ASC 740 with reserves for uncertain tax positions.',
    ]
  );
  assert.equal(r.same_count, 1);
  assert.equal(r.added.length, 1);
});

// ---------------------------------------------------------------------------
// diffExtracts
// ---------------------------------------------------------------------------
console.log('\ndiffExtracts');

test('risk headings: modified + added + removed (no severity labels)', () => {
  const prior = extractFromDoc(makeDoc(PRIOR_HTML));
  const cur = extractFromDoc(makeDoc(CUR_HTML));
  const d = diffExtracts(prior, cur);
  assert.equal(d.ok, true);
  assert.ok(d.risk_headings.same_count >= 1, 'same: ' + d.risk_headings.same_count);
  assert.ok(d.risk_headings.modified.length >= 1, 'modified: ' + d.risk_headings.modified.length);
  assert.ok(d.risk_headings.added.length >= 1, 'added: ' + JSON.stringify(d.risk_headings.added));
  assert.ok(d.risk_headings.removed.length >= 1, 'removed: ' + JSON.stringify(d.risk_headings.removed));
  // Never invent severity
  const blob = JSON.stringify(d);
  assert.ok(!/"severity"/i.test(blob));
  assert.ok(!/high.?risk|critical.?risk|severity.?rank/i.test(blob));
});

test('critical accounting headings: Inventory removed, Income Taxes added', () => {
  const prior = extractFromDoc(makeDoc(PRIOR_HTML));
  const cur = extractFromDoc(makeDoc(CUR_HTML));
  const d = diffExtracts(prior, cur);
  assert.equal(d.critical_accounting.prior_found, true);
  assert.equal(d.critical_accounting.current_found, true);
  const heads = d.critical_accounting.headings;
  assert.ok(heads.removed.some(h => /Inventory/i.test(h)), 'removed: ' + JSON.stringify(heads.removed));
  assert.ok(heads.added.some(h => /Income Taxes/i.test(h)), 'added: ' + JSON.stringify(heads.added));
  assert.ok(heads.same_count >= 1);
});

test('accounting policies changed between fixtures', () => {
  const prior = extractFromDoc(makeDoc(PRIOR_HTML));
  const cur = extractFromDoc(makeDoc(CUR_HTML));
  const d = diffExtracts(prior, cur);
  assert.equal(d.accounting_policies.changed, true);
  assert.ok(d.accounting_policies.prior);
  assert.ok(d.accounting_policies.now);
});

test('CAE missing in both → reason, no invented headings', () => {
  const bare = wrap(riskBlock([R1, R2, R3]));
  const prior = extractFromDoc(makeDoc(bare));
  const cur = extractFromDoc(makeDoc(bare));
  const d = diffExtracts(prior, cur);
  assert.ok(d.critical_accounting.reason);
  assert.equal(d.critical_accounting.headings.added.length, 0);
  assert.equal(d.critical_accounting.headings.removed.length, 0);
});

test('diff does not invent numbers', () => {
  const prior = extractFromDoc(makeDoc(PRIOR_HTML));
  const cur = extractFromDoc(makeDoc(CUR_HTML));
  const d = diffExtracts(prior, cur);
  // Structure should only contain counts derived from arrays, never estimated financials
  assert.equal(typeof d.risk_headings.prior_count, 'number');
  assert.equal(d.risk_headings.prior_count, prior.risk_headings.items.length);
  assert.equal(d.risk_headings.current_count, cur.risk_headings.items.length);
});

// ---------------------------------------------------------------------------
console.log(`\n${pass} passed, ${fail} failed\n`);
if (fail > 0) process.exit(1);
