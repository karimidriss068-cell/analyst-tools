'use strict';
// a verbatim quote wrapped in curly quotes once: quote marks already at the ends of the filing text (a release sentence that starts with \") are removed
// first, so the reader never sees a doubled opening or closing mark
const QT = s => '\u201C' + String(s == null ? '' : s).trim().replace(/^["\u201C\u201D'\u2018\u2019]+\s*/, '').replace(/\s*["\u201C\u201D]+$/, '') + '\u201D';
// Neutral document model: turns the assembled memo into blocks that the PDF, DOCX (and web preview) renderers draw.
// All narrative is templated from computed facts; opinion sections are analyst-to-complete prompts. Nothing is invented.
const F = require('./fmt');
const { fillCall } = require('./assemble');
const { diffSnapshots } = require('./diff');
const { resolveTemplate } = require('./template');
const PS = require('./peerstats');

const t = (text, o = {}) => ({ t: String(text), ...o });
const B = text => t(text, { b: true });
const I = text => t(text, { i: true });
const MUT = text => t(text, { c: 'muted' });
const LK = (text, l, o = {}) => (l ? t(text, { l, c: 'link', ...o }) : t(text, o));
const FACT = t(' [F]', { c: 'muted' }), EST = t(' [E]', { c: 'muted' }), OPN = t(' [O]', { c: 'muted' });

const nonEmpty = a => Array.isArray(a) && a.length > 0;
const TAGS = { FACT: 'F', ESTIMATE: 'E', OPINION: 'O' };

// ---- Basis tags ([F] fact, [E] estimate, [O] opinion) -------------------------------------------------------------
// Each section declares a default basis; an H2 ending in [F]/[E]/[O] switches the basis for what follows; a block may carry
// its own `tags` array (one tag per table row / list item / box row). finalizeTags() stamps the tag next to every number.
// Blocks created with no basis in force are left untagged on purpose: lib/memo/tagcheck.js (test/tags.js) then fails the build.
const NOTAG = new Set(['h1', 'h2', 'pb', 'cols']);
function finalizeTags(blocks) {
  const { hasNumber, TAG_RE } = require('./tagcheck');
  const txt = r => (r == null ? '' : typeof r === 'string' ? r : Array.isArray(r) ? r.map(txt).join('') : r.t != null ? String(r.t) : '');
  const linkable = src => !!(src && /^https?:\/\//.test(src.url || ''));
  const tagRun = (tg, src) => (tg === 'F' && linkable(src) ? { t: ' [F]', c: 'muted', l: src.url, title: src.title } : { t: ' [' + tg + ']', c: 'muted' });
  // click-to-source: the [F] tag itself is the link to the exact filing document; its title names the section
  const addTo = (runs, tg, src) => {
    const s0 = txt(runs);
    if (!hasNumber(s0)) return runs;
    const arr = Array.isArray(runs) ? runs : [runs];
    if (TAG_RE.test(s0)) return /\[F\]/.test(s0) && linkable(src) ? arr.map(r => (r && typeof r === 'object' && !r.l && /^\s*\[F\]\s*$/.test(r.t || '') ? { ...r, l: src.url, title: src.title } : r)) : runs;
    return [...arr, tagRun(tg, src)];
  };
  for (const b of blocks) {
    if (!b || b.tagged || !b.basis || NOTAG.has(b.k)) continue;
    const tg = b.basis;
    const src = b.src || null;
    if (b.k === 'p' || b.k === 'prompt') b.r = addTo(b.r, tg, src);
    else if (b.k === 'ul') b.items = b.items.map((it, i) => addTo(it, (b.tags && b.tags[i]) || tg, (b.srcs && b.srcs[i]) || src));
    else if (b.k === 'box') b.rows = b.rows.map((row, i) => addTo(row, (b.tags && b.tags[i]) || tg, src));
    else if (b.k === 'tiles') for (const x of b.tiles) { x.src = x.src || src; x.tag = x.tag || tg; if (hasNumber(x.v) && !TAG_RE.test(String(x.l))) x.l = x.l + ' [' + x.tag + ']'; }
    else if (b.k === 'chart') { if (b.caption && hasNumber(b.caption) && !TAG_RE.test(b.caption)) b.caption += ' [' + tg + ']'; }
    else if (b.k === 'table') {
      if (b.note && hasNumber(b.note) && !TAG_RE.test(String(b.note))) b.note = String(b.note) + ' [' + tg + ']';
      const numeric = r => hasNumber(r.map(txt).join(' '));
      if (b.rows.some(numeric) && !(b.head || []).some(h => /^tag$/i.test(txt(h)))) {
        b.head = [...(b.head || []), 'Tag'];
        b.cols = [...b.cols, { w: 0.7, a: 'c' }];
        b.rows = b.rows.map((r, i) => { const t2 = (b.tags && b.tags[i]) || tg, sr = (b.rowSrc && b.rowSrc[i]) || src; return [...r, numeric(r) ? (t2 === 'F' && linkable(sr) ? { t: '[F]', c: 'muted', l: sr.url, title: sr.title } : { t: '[' + t2 + ']', c: 'muted' }) : '']; });
      }
    }
    b.tagged = true;
  }
  return blocks;
}

const { TERMS } = require('./terms');
function build(memo, settings, opts = {}) {
  const depth = memo.depth;
  const quick = depth === 'quick', deep = depth === 'deep';
  const { fin, val, moat, mg, rk, nw, fil } = memo.data;
  const T = memo.target;
  const ent = memo.entity;
  const labels = settings.ratings;
  const tmpl = resolveTemplate(settings && settings.template);
  const boutique = tmpl.boutique;
  const s = tmpl.sections;
  const srcMap = new Map(memo.sources.map(s => [s.accn || s.url || s.label, s]));
  const sOf = s => (s ? srcMap.get(s.accn || s.url || s.label) : null);
  const cite = (s, asOf) => { const x = sOf(s); return x ? t(`[${x.id}${asOf || s.asOf ? ', as of ' + (asOf || s.asOf) : ''}]`, { l: x.url, c: 'link', sz: 0.85 }) : t(''); };
  const citeCell = c => (c && c.accn ? sOf({ accn: c.accn }) : null);
  const finC = (c) => (c ? { accn: c.accn, asOf: c.end } : null);
  const blocks = [];
  let basis = null; // tag stamped on every block created while it is set
  let curSrc = null; // click-to-source target stamped alongside it
  const rawPush = blocks.push.bind(blocks);
  blocks.push = (...bs) => { for (const b of bs) if (b && basis && b.basis == null && !NOTAG.has(b.k)) { b.basis = basis; if (curSrc && !b.src) b.src = curSrc; } return rawPush(...bs); };
  // Named source targets: the latest filing of a form plus the section of it the figures come from.
  const firstSrc = (form, kind = 'sec') => memo.sources.find(x => x.kind === kind && x.form === form && !x.peer);
  const cikPad = String((ent && ent.cik) || '').padStart(10, '0');
  const edgarList = { url: 'https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=' + cikPad + '&type=&dateb=&owner=include&count=40', title: 'EDGAR filing list for ' + (ent && ent.ticker) };
  const srcOfForm = (form, where) => { const x = firstSrc(form); return x && x.url ? { url: x.url, title: `${form} filed ${x.filed || 'n/a'} (accession ${x.accn || 'n/a'}) \u00b7 ${where}` } : { ...edgarList, title: edgarList.title + ' (' + form + ' not found; ' + where + ')' }; };
  const SRCKEY = {
    k10_fin: () => srcOfForm('10-K', 'Item 8 financial statements (income statement, balance sheet, cash-flow statement)'),
    k10_biz: () => srcOfForm('10-K', 'Item 1 Business and the segment note'),
    k10_seg: () => (moat && moat.segments && moat.segments.source && moat.segments.source.url ? { url: moat.segments.source.url, title: `${moat.segments.source.form} (accession ${moat.segments.source.accn}) \u00b7 inline XBRL revenue by segment, area and product` } : srcOfForm('10-K', 'segment note: revenue by segment and product')),
    k10_mdna: () => srcOfForm('10-K', 'Item 7 Management\'s Discussion and Analysis'),
    k10_risk: () => srcOfForm('10-K', 'Item 1A Risk Factors'),
    k10_cash: () => srcOfForm('10-K', 'Item 8 cash-flow statement and balance sheet'),
    q8k: () => { const q = memo.latest_quarter; return q && q.source && q.source.url ? { url: q.source.url, title: `8-K Item 2.02 earnings release filed ${q.source.filed || 'n/a'} (accession ${q.source.accn || 'n/a'}) \u00b7 Exhibit 99.1` } : srcOfForm('8-K', 'Item 2.02 earnings release'); },
    mgmt: () => { const x = firstSrc('4') || firstSrc('DEF 14A'); return x && x.url ? { url: x.url, title: `${x.form === '4' ? 'Form 4' : x.form} filed ${x.filed || 'n/a'} (accession ${x.accn || 'n/a'})` } : srcOfForm('10-K', 'Item 10 and proxy cross-references'); },
    price: () => { const x = memo.sources.find(y => y.kind === 'secondary' && /PRICE/i.test(y.form || '')); return x && x.url ? { url: x.url, title: 'Price feed (secondary source, delayed) \u00b7 shares from the latest 10-Q cover page' } : { url: 'https://finance.yahoo.com/quote/' + (ent && ent.ticker), title: 'Price feed (secondary source)' }; },
  };
  const FN_SRC = { secFront: 'k10_fin', secThesis: 'k10_fin', secBusiness: 'k10_biz', secFinancial: 'k10_fin', secManagement: 'mgmt', secRisks: 'k10_risk', secCatalysts: 'q8k', secGaps: 'k10_fin', secSources: 'k10_fin', secCapitalStructure: 'k10_cash', secLatestQuarter: 'q8k', secDrivers: 'k10_seg', secMoat: 'k10_fin', secValuation: 'price', secRecFramework: 'price', secWNTB: 'price', secEarningsQuality: 'k10_fin' };
  const setSrc = k => { curSrc = SRCKEY[k](); };
  const as = (tag, fn, srcKey) => { const prev = basis, prevS = curSrc; basis = tag; const key = srcKey || FN_SRC[fn && fn.name]; if (key) curSrc = typeof key === 'string' ? SRCKEY[key]() : key; try { return fn(); } finally { basis = prev; curSrc = prevS; } };
  const P = (...r) => blocks.push({ k: 'p', r: r.flat() });
  // A gap is never blank: what is missing, why, and a reason code (NOT_TAGGED | NOT_APPLICABLE_SECTOR | DATA_LAG | NOT_DISCLOSED,
  // plus the tool-side codes LAYOUT_NOT_RECOGNIZED and FETCH_FAILED). nf blocks carry no number, so they need no basis tag.
  const nf = (code, what, why, override, link) => blocks.push({ k: 'p', nf: true, r: [t('NOT FOUND ', { b: true, c: 'red' }), t(`[${override || code}] ${what}: ${why}${/[.!?]$/.test(String(why)) ? '' : '.'}`, { c: 'red' }), ...(link ? [t(' '), LK(link.text, link.url)] : [])] });
  // classic layouts cite the main filings under every section heading; the full layout cites per section (see sect())
  const H1 = (n, text) => { blocks.push({ k: 'h1', t: n + '. ' + text }); if (!tmpl.full && n !== 'U') srcLine(['10-K', '10-Q', '8-K', 'price']); };
  const H2 = text => { const m = /\[(F|E|O)\]\s*$/.exec(text); if (m) basis = m[1]; return blocks.push({ k: 'h2', t: text }); };
  const prompts = [];
  const prompt = text => (quick ? prompts.push(text.split(' (')[0].split(' - ')[0]) : blocks.push({ k: 'prompt', r: [B('[ANALYST INPUT] '), t(text)] }));
  const price = T.price;
  const unitsNote = 'USD millions except per-share data and ratios; fiscal years as reported.';

  // ---------- 1. Header tiles
  const tiles = [
    { l: 'Price', v: F.px(price), sub: val && val.price ? 'as of ' + val.price.as_of + ' [secondary]' : 'not found' },
    { l: 'Market cap', v: F.usdm(T.mcap), sub: 'price x cover-page shares' },
    { l: 'Enterprise value', v: memo.data.fin.financial ? 'n/m' : F.usdm(T.ev), sub: memo.data.fin.financial ? 'financial company' : 'incl. debt, pref., NCI, less cash' },
    { l: 'Memo date', v: memo.as_of, sub: `${depth} mode${boutique ? ' · boutique' : ''}` },
  ];
  function secFront() {
  if (!tmpl.full) srcLine(['10-K', '10-Q', '8-K', 'price']);
  setSrc('price');
  blocks.push({ k: 'tiles', tiles });
  setSrc('k10_fin');
  const l10k = fil && fil.latest_10k, l10q = fil && fil.latest_10q;
  P(MUT(`${ent.name} · ${ent.ticker}${ent.exchanges && ent.exchanges.length ? ' (' + ent.exchanges.join('/') + ')' : ''} · CIK ${ent.cik} · ${ent.industry || 'SIC n/a'} · Units: ${unitsNote} · Latest filings: `), l10k ? LK('10-K filed ' + l10k.filed, l10k.url) : t('10-K not found'), t(' · '), l10q ? LK('10-Q filed ' + l10q.filed, l10q.url) : t('10-Q not found'));

  // ---------- Opening story: going well / getting worse / key debate (computed; every line tagged)
  if (memo.story && (memo.story.going_well.length || memo.story.getting_worse.length || memo.story.key_debate.length || (memo.story.check_data || []).length)) {
    const li = x => [B(`[${TAGS[x.tag] || x.tag}] `), t(x.text)];
    blocks.push({ k: 'h2', t: 'At a glance' });
    if (nonEmpty(memo.story.going_well)) { P(B("What's going well")); blocks.push({ k: 'ul', small: true, items: memo.story.going_well.map(li) }); }
    if (nonEmpty(memo.story.getting_worse)) { P(B("What's getting worse")); blocks.push({ k: 'ul', small: true, items: memo.story.getting_worse.map(li) }); }
    if (nonEmpty(memo.story.key_debate)) { P(B('The key debate')); blocks.push({ k: 'ul', small: true, items: memo.story.key_debate.map(li) }); }
    if (nonEmpty(memo.story.check_data)) { P(B('Check the data (automatic plausibility flags, not findings about the business)')); blocks.push({ k: 'ul', small: true, items: memo.story.check_data.map(li) }); }
    if (memo.ai && memo.ai.state === 'done' && memo.ai.sentences.length) {
      as('O', () => {
        H2('AI commentary (optional; each sentence only restates a computed figure) [O]');
        blocks.push({ k: 'ul', small: true, items: memo.ai.sentences.map(x => [t(x.text), t(' [' + x.tag + ']', { c: 'muted' })]), tags: memo.ai.sentences.map(x => x.tag) }); // every AI sentence shows its tag, number or not
        P(MUT(`Provider ${memo.ai.provider}. ${memo.ai.rejected.length} AI sentence(s) were removed by the validator (an unmatched number, advice or rating wording, a spelled-out number, or a tag/URL). AI sentences are tagged [O] or [E] and are never presented as facts.`));
      });
    }
    P(MUT(memo.story.basis + ' FACT = reported or derived from filing figures; ESTIMATE = model output on assumptions you set (there are no default assumptions).'));
  }

  // ---------- Summary box (rule-based)
  const risk = memo.summary.risk;
  blocks.push({
    k: 'box', title: 'SUMMARY (rule-based, generated from the numbers in this memo - not analyst judgement)',
    rows: [
      [B('Thesis: '), t(memo.summary.thesis)],
      [B('Valuation call: '), t(fillCall(memo.summary.callText, memo.call, labels))],
      [B('Biggest risk: '), t(risk.text), MUT(' (' + risk.basis + ')')],
    ],
  });
  if (memo.failed_modules.length) P(t('Some modules did not complete: ' + memo.failed_modules.join(', ') + '. Related sections are incomplete (see Open Questions).', { c: 'red' }));

  if (memo.freshness) {
    const fr = memo.freshness;
    for (const b of fr.banners) blocks.push({ k: 'box', title: 'DATA FRESHNESS', rows: [[t(b)]] });
    if (!quick) blocks.push({ k: 'table', small: true, cols: [{ w: 2.6 }, { w: 1.2, a: 'r' }, { w: .8, a: 'r' }, { w: 3 }], head: ['Section', 'As of', 'Age (days)', 'Basis'], rows: fr.sections.map(x => [x.title, x.as_of || 'n/a', x.age_days != null ? String(x.age_days) : 'n/a', x.basis]) });
  }
  }

  // ---------- Section content functions (no H1 inside; caller provides H1) ----------

  function secThesis() {
    const fy0 = fin.years[0];
    const bullets = [];
    if (moat && moat.business && moat.business.text && !moat.business.fallback) bullets.push([B('Setup: '), t(firstSentence(moat.business.text)), FACT, cite(moat.business.source)]);
    if (!fin.financial) {
      const rc = fin.growth.revenueCagr;
      bullets.push([B('Growth and returns: '), t(`revenue CAGR ${rc != null ? F.pct(rc) : 'n/a'} over the last ${fin.growth.revenueCagrYears || 'n/a'} fiscal year(s); LTM operating margin ${F.pct(T.op_margin)}, FCF margin ${F.pct(T.fcf_margin)}`), EST, cite(fy0 && fy0.revenue ? finC(fy0.revenue) : null)]);
    } else bullets.push([B('Returns: '), t(`LTM return on equity ${F.pct(T.roe)}, ROA ${F.pct(T.roa)}; P/B ${F.mult(T.pb, 2)}`), EST]);
    const ps = val && val.peer_stats;
    const pm = k => (ps && ps[k] && ps[k].median != null ? ps[k].median : null);
    const rel = (a, b) => (a != null && b != null && b > 0 ? F.pctS(a / b - 1, 0) : null);
    bullets.push([B('Relative valuation: '), t(`P/E ${F.mult(T.pe)} vs peer median ${F.mult(pm('pe_ratio'))}${rel(T.pe, pm('pe_ratio')) ? ' (' + rel(T.pe, pm('pe_ratio')) + ')' : ''}` + (fin.financial ? '' : `; EV/EBITDA ${F.mult(T.ev_ebitda)} vs ${F.mult(pm('ev_to_ebitda'))}${rel(T.ev_ebitda, pm('ev_to_ebitda')) ? ' (' + rel(T.ev_ebitda, pm('ev_to_ebitda')) + ')' : ''}`) + `; ${peerCounts(val, fin)}`), EST]);
    const rv = memo.model.reverse, rs0 = memo.reverse_summary;
    if (rv && rv.impliedGrowth != null) bullets.push([B('What the price implies: '), t(`about ${F.pct(rv.impliedGrowth)} annual growth for 5 years (reverse DCF at your WACC and terminal growth)`), EST]);
    else if (rs0 && rs0.mode === 'range') bullets.push([B('What the price implies: '), t(`about ${F.pct(rs0.impliedGrowthLow)} to ${F.pct(rs0.impliedGrowthHigh)} annual growth for 5 years, depending on the discount rate (reverse DCF over a range; no discount rate is chosen for you)`), EST]);
    blocks.push({ k: 'ul', items: quick ? bullets.slice(1) : bullets });
    if (!tmpl.full) pushPeNote(); // the full layout prints the P/E note in the summary and in section 7 only
    prompt('Variant view - what do we believe that the market does not, and why? Add the 2-3 facts that support it. This memo generator deliberately writes no opinion.');
  }

  // Your assumptions, exactly as set: every field is either your number or "not set". Nothing is defaulted.
  function assumptionsTable() {
    const A = memo.model.assumptions, sc = A.scenarios;
    const cell = (v, d = 1) => (v == null ? { t: 'not set', c: 'muted' } : F.pct(v, d));
    const rows = ['bear', 'base', 'bull'].map(k => [sc[k].name, cell(sc[k].growth), cell(sc[k].wacc), cell(sc[k].tg), sc[k].marginDelta == null ? { t: 'not set (margin held at the filed LTM FCF margin)', c: 'muted' } : F.pctS(sc[k].marginDelta), cell(sc[k].prob, 0)]);
    blocks.push({ k: 'table', small: true, cols: [{ w: 1 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 2.2, a: 'r' }, { w: 1, a: 'r' }], head: ['Your assumptions', 'Growth yrs 1-5', 'WACC', 'Terminal growth', 'Year-10 FCF margin change', 'Probability'], rows, note: `Label threshold (how far from the price still counts as fairly valued): ${A.callThreshold == null ? 'not set' : F.pct(A.callThreshold, 0)}. These are inputs from you, not from a filing and not forecasts by this tool.` });
  }

  function secRecFramework() {
    const m = memo.model;
    const cellTxt = (v, f) => (v == null ? { t: 'not set', c: 'muted' } : f(v));
    if (m.available) {
      const sc = m.scenarios;
      const rows = ['bear', 'base', 'bull'].filter(k => sc[k].perShare != null).map(k => [sc[k].name, cellTxt(sc[k].prob, v => F.pct(v, 0)), F.px(sc[k].perShare), price ? F.pctS(sc[k].vsPrice) : 'n/a', `g ${F.pct(sc[k].growth)} · WACC ${F.pct(sc[k].wacc)} · tg ${F.pct(sc[k].tg)} · margin ${F.pct(sc[k].mT)}`]);
      if (m.weighted != null) rows.push([{ t: 'Weighted [E]', b: true }, '100%', { t: F.px(m.weighted), b: true }, price ? F.pctS(m.weightedVsPrice) : 'n/a', 'sum of probability x value']);
      else rows.push([{ t: 'Weighted', b: true }, { t: 'not set', c: 'muted' }, { t: 'not set', c: 'muted' }, { t: 'not set', c: 'muted' }, 'needs growth, WACC and terminal growth for bear, base and bull, and the three probabilities (summing to 100%)']);
      const wi = m.weighted != null ? [rows.length - 1] : [];
      if (quick) blocks.push({ k: 'table', cols: [{ w: 1.3 }, { w: .8, a: 'r' }, { w: 1.1, a: 'r' }, { w: 1, a: 'r' }], head: ['Scenario', 'Prob.', 'Value/sh', 'vs price'], rows: rows.map(r => r.slice(0, 4)), bold: wi });
      else blocks.push({ k: 'table', cols: [{ w: 1.1 }, { w: .8, a: 'r' }, { w: 1.1, a: 'r' }, { w: 1, a: 'r' }, { w: 4 }], head: ['Scenario', 'Prob.', 'Value/share', 'vs price', 'DCF assumptions (yours)'], rows, bold: wi });
      P(t(`Valuation call (framework): `), B(memo.call ? labels[memo.call.key] : 'none'), OPN, t(memo.call ? ` - weighted value is ${F.pctS(memo.call.delta)} vs price; rule: more than +/-${F.pct(memo.call.threshold, 0)} from price is undervalued/overvalued, otherwise fairly valued. Mechanical output of the inputs you set; not a rating or recommendation.` : ` - ${memo.call_withheld ? memo.call_withheld.reason : 'no label is produced.'}`));
      if (!memo.call && memo.outcomes) { P(t(memo.outcomes.undervalued.text)); P(t(memo.outcomes.overvalued.text)); }
      assumptionsTable();
    } else if (m.needsInput) {
      P(t('Your assumptions (all start empty):'));
      assumptionsTable();
      if (memo.football.items.length) P(t('Until then the football field below shows the market range and the multiples-implied ranges only.'));
    } else {
      P(t('Scenario DCF not available: ' + m.reason, { c: 'red' }));
      if (memo.football.items.length) P(t('Use the multiples-implied ranges in the football field (Valuation) as the framework instead.'));
    }
    if (!quick && memo.football.items.length) blocks.push({ k: 'chart', type: 'football', data: memo.football, caption: 'Football field: value per share. Bars span low-high; marker = mid; dashed line = current price (secondary feed).' });
    if (!quick && m.available) blocks.push({ k: 'chart', type: 'scenario', data: { price, weighted: m.weighted, items: ['bear', 'base', 'bull'].filter(k => m.scenarios[k].perShare != null).map(k => ({ name: m.scenarios[k].name, v: m.scenarios[k].perShare, p: m.scenarios[k].prob })) }, caption: 'Scenario values per share vs current price (the scenarios you set); a label shows the probability where you set one.' });
    if (quick && memo.football.items.length) blocks.push({ k: 'chart', type: 'football', data: memo.football, compact: true, caption: 'Football field (value per share; dashed = price).' });
  }

  function secBusiness(withDrivers = true) {
    if (moat && moat.business && moat.business.text) {
      P(t(moat.business.text), moat.business.fallback ? t(' [SIC description only: ' + moat.business.reason + ']', { c: 'red' }) : FACT, cite(moat.business.source));
      if (!moat.business.fallback) P(MUT('Verbatim opening sentences of 10-K Item 1 (Business); not a summary.' + (moat.segments && moat.segments.groups && Object.keys(moat.segments.groups).length ? ' Revenue by segment, area, product and geography follows from the 10-K inline XBRL.' : ' Revenue by segment could not be extracted from the filing.')), moat.segments && moat.segments.groups && Object.keys(moat.segments.groups).length ? t('') : I(' Analyst to add top revenue lines.'));
    } else P(t('Business description not found.', { c: 'red' }));
    secSegments();
    if (withDrivers) secDrivers();
  }


  function secSegments() {
    setSrc('k10_seg');
    const sg = moat && moat.segments;
    if (!sg || !sg.groups) { nf('NOT_TAGGED', 'Revenue by segment, area, product and geography', (sg && sg.reason) || 'the 10-K inline XBRL has no revenue broken down on a segment, product or geography axis'); return; }
    const fyl = 'FY' + String(sg.fy_end).slice(0, 4);
    const tab = (g, title, withParent) => {
      if (!g || !g.length) return;
      H2(title);
      const rows = g.slice(0, quick ? 6 : 14).map(r => [(withParent && r.segment ? r.segment + ' / ' + (r.area ? r.area + ' / ' : '') : '') + r.label, F.m0(r.current / 1e6), r.prior != null ? F.m0(r.prior / 1e6) : 'n/a', r.growth != null ? F.pctS(r.growth, 1) : 'n/a', r.share != null ? F.pct(r.share, 1) : 'n/a']);
      blocks.push({ k: 'table', small: true, cols: [{ w: 3.2 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: .8, a: 'r' }, { w: .8, a: 'r' }], head: ['USD m', fyl, 'Prior year', 'Growth', '% of total'], rows });
    };
    tab(sg.groups.segment, `Revenue by segment ${fyl} [F]`);
    tab(sg.groups.area, `Revenue by area / sub-segment ${fyl} [F]`, true);
    if (!quick) tab(sg.groups.product, `Revenue by product ${fyl} [F]`, true);
    tab(sg.groups.geography, `Revenue by geography ${fyl} [F]`);
    const notes = (sg.checks || []).map(c => `${c.group}: ${c.status === 'RECONCILES' ? 'adds to consolidated revenue' : c.detail}`);
    P(MUT(`Read from the ${sg.source && sg.source.form} inline XBRL (accession ${sg.source && sg.source.accn}); consolidated revenue ${F.usdm(sg.total / 1e6)}. ${notes.join('; ')}.`));
  }

  // ---------- Growth drivers: contribution to growth, segment economics, competition and pipeline passages
  function secDrivers() {
    const dr = moat && moat.drivers;
    if (!dr) { nf('NOT_TAGGED', 'Growth drivers (product contribution, segment economics, competition, pipeline)', 'the business module did not produce driver data' + (memo.failed_modules.includes('moat') ? ' because it failed to run' : ': no product or segment revenue was tagged in the 10-K inline XBRL')); return; }
    const sg = moat.segments;
    const fyl = sg ? 'FY' + String(sg.fy_end).slice(0, 4) : '';
    setSrc('k10_seg');
    const c = dr.contributions;
    if (c && (c.top_contributors.length || c.top_detractors.length)) {
      H2(`What drove growth ${fyl}, by product [F]`);
      const row = r => [r.label + (r.area && r.area !== r.label ? ' (' + r.area + ')' : ''), F.m0(r.current / 1e6), F.m0(r.prior / 1e6), r.growth != null ? F.pctS(r.growth, 1) : (r.prior === 0 ? 'new' : 'n/a'), (r.contribution_pp >= 0 ? '+' : '') + (r.contribution_pp * 100).toFixed(2) + ' pp', r.share_of_total_change != null ? F.pct(Math.abs(r.share_of_total_change), 0) : 'n/a'];
      blocks.push({ k: 'table', small: true, cols: [{ w: 3 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: .8, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }], head: ['Product / business', fyl + ' USD m', 'Prior year', 'Growth', 'Adds (pp)', 'Share of change'], rows: [...c.top_contributors.map(row), ...c.top_detractors.map(row)] });
      P(MUT(`Total revenue changed ${F.pctS(c.total_growth, 1)} (${F.usdm(c.total_change / 1e6)}). "Share of change" = this line's change / the total change, as a size: risers and decliners offset, so the column does not add to 100%. "Adds to total growth" = (this line's change) / (prior-year total revenue), in percentage points; the lines above are the largest risers and decliners of the disclosed product list.${c.coarser_view_removed ? ' Coarser groupings in the same disclosure (' + c.coarser_view_removed.join(', ') + ') were left out to avoid double counting.' : ''} Names are the filing's own table labels.`));
    }
    else nf('NOT_TAGGED', 'Product / segment contribution to growth', 'the 10-K does not tag prior and current revenue by product or segment in a form that can be compared');
    // revenue by segment and by area, two fiscal years, with each line's contribution to total growth (the contributions add to total growth exactly)
    {
      const gt = dr.growth_table;
      if (gt && sg) {
        const prior = 'FY' + (Number(String(sg.fy_end).slice(0, 4)) - 1);
        H2(`What drove growth ${fyl}, by segment, area and geography [F]`);
        for (const g of gt.groups) {
          const rows = g.rows.map(r => [r.label, F.m0(r.current / 1e6), F.m0(r.prior / 1e6), r.growth != null ? F.pctS(r.growth, 1) : 'n/a', (r.contribution_pp >= 0 ? '+' : '') + (r.contribution_pp * 100).toFixed(2)]);
          rows.push([{ t: 'Total revenue', b: true }, { t: F.m0(gt.total / 1e6), b: true }, { t: F.m0(gt.prior_total / 1e6), b: true }, { t: F.pctS(gt.total_growth, 1), b: true }, { t: (gt.total_growth >= 0 ? '+' : '') + (gt.total_growth * 100).toFixed(2), b: true }]);
          blocks.push({ k: 'table', small: true, cols: [{ w: 3 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: .8, a: 'r' }, { w: 1.2, a: 'r' }], head: [g.title, fyl + ' USD m', prior + ' USD m', 'Growth', 'Adds to total growth (pp)'], rows, bold: [rows.length - 1] });
        }
        P(MUT(`Revenue by segment and by area comes from the 10-K's dimensional revenue facts (inline XBRL). Growth = ${fyl} / ${prior} - 1. Adds to total growth = (this line's change) / (${prior} total revenue), in percentage points; in each table the lines add up to the total's ${(gt.total_growth * 100).toFixed(2)} pp${gt.groups.some(g => !g.reconciles) ? ', including a computed "other / eliminations" line for revenue the members do not cover' : ''}.`));
        const q = (dr.mdna && dr.mdna.driver_quotes) || [];
        setSrc('k10_mdna');
        if (q.length) { H2("The filing's own explanation of these moves (10-K MD&A, verbatim) [F]"); blocks.push({ k: 'ul', small: true, items: q.map(x => [B(x.label + ': '), t(QT(x.sentence))]), srcs: q.map(() => SRCKEY.k10_mdna()) }); }
        else nf('NOT_DISCLOSED', "The filing's explanation of the segment and area moves", 'no sentence in the 10-K MD&A names a segment or area together with a movement and its cause');
        prompt('Why did these segments and areas move, and will it persist? The quotes above are the filing\'s words; the judgement is yours.');
        setSrc('k10_seg');
      }
    }
    if (!(dr.economics && dr.economics.length)) nf(fin.financial ? 'NOT_APPLICABLE_SECTOR' : 'NOT_TAGGED', 'Segment profit, capex and D&A', 'no segment profit measure is tagged by segment in the 10-K inline XBRL');
    if (dr.economics && dr.economics.length) {
      H2(`Segment profit and cash intensity ${fyl} [F]`);
      const na = 'not disclosed';
      blocks.push({ k: 'table', small: true, cols: [{ w: 2.2 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: .9, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }], head: ['Segment', 'Revenue', 'Segment profit', 'Margin', 'Capex / additions', 'D&A'], rows: dr.economics.map(x => [x.label, x.revenue != null ? F.m0(x.revenue / 1e6) : na, x.profit ? F.m0(x.profit.value / 1e6) : na, x.margin != null ? F.pct(x.margin, 1) : na, x.capex ? F.m0(x.capex.value / 1e6) : na, x.da ? F.m0(x.da.value / 1e6) : na]) });
      P(MUT('Segment profit is the measure the issuer tags by segment (' + [...new Set(dr.economics.filter(x => x.profit).map(x => x.profit.concept))].join(', ') + '); it is not comparable across companies. Segment-level operating cash flow is not disclosed by issuers; capex and D&A are shown where tagged.'));
    }
    setSrc('k10_biz');
    const bp = dr.passages || {};
    // competition: always a heading, so every memo answers "who does it compete with" (with the filing's words, or "not found in filings" and why)
    {
      const cp = bp.competition, inc = (val && val.peers ? val.peers.filter(p => p.included !== false && !p.segment_peer) : []);
      H2('Competition: the 10-K\'s words and the companies it is compared with [F]');
      if (cp) {
        P(t(QT(cp.text)), cite(dr.source));
        const where = cp.where === 'item1' ? `Passage under the heading "${cp.heading}" in Item 1` : cp.where === 'document' ? `Passage under the heading "${cp.heading}" (Item 1 could not be located in the document text, so the heading was found elsewhere in the 10-K)` : `The 10-K has no "Competition" heading; these are the first sentences about competition in ${cp.where === 'item1-sentences' ? 'Item 1 (Business)' : 'the 10-K'}, quoted in order`;
        P(MUT(`${where}${cp.truncated ? ' (shortened to whole sentences)' : ''}; source: ${dr.source.form} ${dr.source.accn}.`));
      } else nf('NOT_DISCLOSED', 'Competition passage', 'not found in filings: the 10-K has no "Competition" heading and no sentence about competitors or competition in Item 1 that this reader could quote');
      if (inc.length) P(MUT('Companies it is compared with in this memo (chosen by industry code, size and business mix, see the peer section; this is the screen\'s choice, not a list the company gives): ' + inc.map(p => `${p.ticker} (${p.name})`).join(', ') + '.'));
      else P(MUT('Companies it is compared with: none passed the peer screens (see the peer section for the reason).'));
    }
    for (const [k, title] of [['pipeline', 'Pipeline and R&D (10-K Item 1, verbatim)']]) {
      if (bp[k]) { H2(title + ' [F]'); P(t(QT(bp[k].text)), cite(dr.source)); P(MUT(`Passage under the heading "${bp[k].heading}"${bp[k].truncated ? ' (shortened to whole sentences)' : ''}; source: ${dr.source.form} ${dr.source.accn}, Item 1.`)); }
    }
    // pipeline / regulatory / launch events: verbatim quotes from the MD&A and the newest earnings release (the tool writes none of this text)
    {
      const md = dr.mdna || {}, rel = (memo.latest_quarter && memo.latest_quarter.pipeline) || {};
      const items = [], srcs = [];
      const sMd = SRCKEY.k10_mdna(), sRel = SRCKEY.q8k();
      if (md.approvals) {
        H2('Regulatory submissions and approvals, as printed in the 10-K MD&A [F]');
        P(t(QT(md.approvals.intro)));
        blocks.push({ k: 'ul', small: true, items: md.approvals.rows.map(r => [t(r)]), srcs: md.approvals.rows.map(() => sMd) });
        P(MUT('Product and indication rows as printed in the filing\'s table. The table\'s column headings and its US / EU approval and filing marks are not reproduced because text extraction does not keep column positions; open the 10-K link for the full table.'));
      }
      for (const x of md.sentences || []) { items.push([t(QT(x))]); srcs.push(sMd); }
      for (const x of rel.sentences || []) { items.push([t(QT(x))]); srcs.push(sRel); }
      if (items.length) {
        H2('Pipeline, regulatory and launch statements, quoted from the MD&A and the latest earnings release [F]');
        blocks.push({ k: 'ul', small: true, items, srcs });
      }
      // pharma / biotech: pipeline by phase - every filing sentence that names a clinical phase, verbatim; a phase no sentence names says "not found in filings"
      if (dr.phases) {
        const relPh = (rel.phases) || { 3: [], 2: [], 1: [] }, srcTxt = x => x ? `${x.form}${x.doc && x.form === '8-K' ? ' ' + x.doc : ''} filed ${x.filed}, ${x.accn}` : 'n/a';
        const searched = [...dr.phases.searched, ...(rel.source ? [rel.source] : [])];
        H2('Pipeline by phase, as stated in the filings [F]');
        // a word counts as a product only if the filing's product table or its approvals list carries it (a device or programme name in a quote is not guessed at)
        const known = new Set([...(((dr.contributions && dr.contributions.groups && dr.contributions.groups.product) || []).map(r => String(r.label).split(/[\s(]/)[0].toUpperCase())), ...((md.approvals && md.approvals.rows) || []).map(r => String(r).split(/[\s(]/)[0].toUpperCase())]);
        const prodOf = x => x.products.filter(w => known.has(w.toUpperCase()));
        const rows = [], rowSrc = [];
        if (md.approvals) { rows.push(['Approved or filed', { t: `${md.approvals.rows.length} product / indication rows of the 10-K MD&A approvals and filings table (listed above)` }, 'see the list above', srcTxt(dr.source)]); rowSrc.push(sMd); }
        for (const ph of [3, 2, 1]) {
          const list = [...(dr.phases.by_phase[ph] || []), ...(relPh[ph] || [])];
          if (!list.length) { rows.push([`Phase ${ph}`, { t: `not found in filings: no sentence in ${searched.map(x => x.form).join(', ')} names a Phase ${ph} programme`, c: 'muted' }, 'n/a', searched.map(srcTxt).join('; ')]); rowSrc.push(null); continue; }
          for (const x of list) { rows.push([`Phase ${ph}`, QT(x.sentence), prodOf(x).length ? prodOf(x).join(', ') : 'none of the filing\'s products named', srcTxt(x.src)]); rowSrc.push(x.src && x.src.url ? { url: x.src.url, title: srcTxt(x.src) } : sMd); }
        }
        blocks.push({ k: 'table', small: true, cols: [{ w: 1 }, { w: 4.2 }, { w: 1.3 }, { w: 1.8 }], head: ['Stage', 'What the filing says (verbatim)', 'Products named', 'Filing'], rows, rowSrc });
        P(MUT(`Searched: ${searched.map(srcTxt).join('; ')}. A sentence is listed under the highest phase it names; "Products named" lists only names that appear in the filing\'s product table or approvals list. The tool does not judge a programme's chance of success or its timing; that is the analyst's call.`));
        prompt('Which pipeline programmes matter for the thesis, their likelihood of success and timing (judgement; the filings above give no probabilities).');
      }
      if (!bp.pipeline && !md.approvals && !items.length) nf('NOT_DISCLOSED', 'Pipeline, regulatory and launch passages', 'no R&D / pipeline heading in Item 1 and no regulatory, approval or launch event sentence in the MD&A or the latest earnings release exhibit that this reader could quote');
    }
    const miss = (dr.gaps || []).filter(g => /passage/.test(g.item));
    // plain reasons only (no internal codes); the pipeline / R&D passage is not listed when the pipeline is already shown from other parts of the filings
    const pipeShown = !!((dr.mdna && (dr.mdna.approvals || (dr.mdna.sentences || []).length)) || ((memo.latest_quarter && memo.latest_quarter.pipeline && memo.latest_quarter.pipeline.sentences) || []).length || dr.phases);
    const PLAIN = { SECTION_NOT_FOUND: 'Item 1 (Business) has no heading for it', ITEM_1_NOT_LOCATED: 'Item 1 (Business) could not be located in the document', NOT_DISCLOSED: 'the 10-K does not discuss it in a form this reader can quote' };
    const missShown = miss.filter(g => !(pipeShown && /pipeline/i.test(g.item)));
    if (missShown.length) P(MUT('Not extracted from the 10-K: ' + missShown.map(g => `${g.item} (${PLAIN[g.reason] || g.detail || 'not found'})`).join('; ') + '.'));
    P(MUT('Not available in free data: ' + (dr.not_in_free_data || []).join('; ') + '.'));
  }

  function secFinancial() {
    blocks.push(...financialTable(fin, memo, quick, citeCell));
    oneTimeLine();
  }

  function secEarningsQuality() {
    const eq = fin.earnings_quality;
    if (!eq) { nf(fin.financial ? 'NOT_APPLICABLE_SECTOR' : 'NOT_TAGGED', 'Earnings-quality screens', fin.financial ? 'accrual, working-capital and cash-conversion screens are not meaningful for a bank or insurer' : 'receivables, inventory, payables or cash-flow items needed for the screens were not tagged'); return; }
    const fmtEq = (field, fmtFn) => (field ? fmtFn(field.v) : 'n/a');
    const flagEq = field => (field && field.flag ? '\u26A0' : '');
    if (quick) {
      const flags = [
        eq.accruals && eq.accruals.flag ? 'accruals ' + (eq.accruals.v >= 0 ? '+' : '') + (eq.accruals.v * 100).toFixed(1) + '%' : null,
        eq.cash_conv && eq.cash_conv.flag ? 'cash conv ' + F.n2(eq.cash_conv.v) + 'x' : null,
        eq.sbc_rev && eq.sbc_rev.flag ? 'SBC ' + F.pct(eq.sbc_rev.v) : null,
      ].filter(Boolean);
      if (flags.length) P(MUT('Earnings quality flags [E]: ' + flags.join(' · ')));
    } else {
      H2('Earnings Quality Screens [E]');
      const eqRows = [
        ['Accruals ratio (Sloan)', fmtEq(eq.accruals, v => (v >= 0 ? '+' : '') + (v * 100).toFixed(1) + '%'), '|ratio| \u2264 10%', flagEq(eq.accruals)],
        ['Cash conversion (OCF / NI)', fmtEq(eq.cash_conv, v => F.n2(v) + 'x'), '\u2265 0.80x', flagEq(eq.cash_conv)],
        ['Days sales outstanding (DSO)', fmtEq(eq.dso, v => Math.round(v) + ' days'), 'trend', ''],
        ['Days inventory outstanding (DIO)', fmtEq(eq.dio, v => Math.round(v) + ' days'), 'trend', ''],
        ['Days payable outstanding (DPO)', fmtEq(eq.dpo, v => Math.round(v) + ' days'), 'trend', ''],
        ['SBC as % of revenue', fmtEq(eq.sbc_rev, v => F.pct(v)), '\u2264 5%', flagEq(eq.sbc_rev)],
      ];
      blocks.push({ k: 'table', cols: [{ w: 2.4 }, { w: 1.1, a: 'r' }, { w: 1.1 }, { w: 0.4, a: 'c' }], head: ['Earnings quality metric [E]', 'Value', 'Rule', 'Flag'], rows: eqRows });
      P(MUT('Accruals = (NI LTM \u2212 OCF LTM) / avg(total assets FY0, FY1). Cash conv = OCF LTM / NI LTM. DSO/DIO/DPO use most recent fiscal year balance sheet items. SBC flag = >5% of LTM revenue. \u26A0 = flagged.'));
    }
  }

  function secMoat() {
    if (moat && moat.indicators.length && quick) {
      const lastV = ind => { const x = ind.series.find(z => z.v != null); return x ? `${ind.label} ${F.pct(x.v)} (FY${x.fy})` : null; };
      P(t('Computed indicators [E]: ' + moat.indicators.slice(0, 4).map(lastV).filter(Boolean).join(' · ')), MUT(' Formulas in the full memo.'));
    } else if (moat && moat.indicators.length) {
      const yrs = fin.years.slice(0, quick ? 3 : 5).map(y => y.fy).reverse();
      const rows = moat.indicators.map(ind => [ind.label, ...yrs.map(fy => { const ss = ind.series.find(x => x.fy === fy); return ss && ss.v != null ? F.pct(ss.v) : 'n/a'; })]);
      blocks.push({ k: 'table', cols: [{ w: 2.2 }, ...yrs.map(() => ({ w: 1, a: 'r' }))], head: ['Indicator (computed) [E]', ...yrs.map(y => 'FY' + y)], rows });
      if (!quick) P(MUT('Formulas: ' + moat.indicators.map(i => `${i.label} = ${i.formula}`).join('; ') + '. ' + (moat.indicators.find(i => i.comment) ? moat.indicators.find(i => i.comment).comment : '')));
      if (moat.stability && moat.stability.gross_margin_stdev_pp != null) P(MUT(`Margin stability: gross-margin st.dev ${moat.stability.gross_margin_stdev_pp.toFixed(1)}pp, operating-margin st.dev ${moat.stability.operating_margin_stdev_pp != null ? moat.stability.operating_margin_stdev_pp.toFixed(1) : 'n/a'}pp over the years shown.`));
    } else P(t('Moat indicators could not be computed from XBRL.', { c: 'red' }));
    prompt('Moat rating (none / narrow / wide), trend (widening / stable / eroding) and one evidence line. The indicators above are inputs, not a rating.');
  }

  // one-time item above 3% of LTM EBITDA (lib/memo/onetime.js): one line with EV/EBITDA and operating margin with and without it, [E], linked to the filing's XBRL
  function oneTimeLine() {
    const o = val && val.one_time;
    if (!o || !o.source || !o.source.url) return;
    const lab = o.concept.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(), dim = Object.values(o.dims || {}).map(v => String(v).replace(/^[\w-]+:/, '').replace(/Member$/, '')).join(', ');
    as('E', () => P(B('One-time item: '), t(`the ${o.source.form} filed ${o.source.filed} tags a ${lab}${dim ? ' (' + dim + ')' : ''} of ${F.usdm(o.value / 1e6)} for ${o.start} to ${o.end} (XBRL us-gaap:${o.concept}), ${F.pct(o.share_of_ebitda, 1)} of LTM EBITDA. The EBITDA in this memo ${o.placement === 'outside' ? 'excludes' : 'includes'} it: ${o.placement_basis}. Including the charge: EV/EBITDA ${F.mult(o.ev_ebitda_with)}, operating margin ${F.pct(o.op_margin_with, 1)}; excluding it: EV/EBITDA ${F.mult(o.ev_ebitda_without)}, operating margin ${F.pct(o.op_margin_without, 1)} (LTM to ${o.ltm_end}). `), { t: '[E]', c: 'muted' }), { url: o.source.url, title: `${o.source.form} filed ${o.source.filed} (accession ${o.source.accn}) · us-gaap:${o.concept}` });
  }

  // reference comps: a fixed list for this company, in their own table; never in the median (the note says so on the table itself)
  function referenceCompsTable() {
    const rc = val && val.reference_comps;
    if (!rc || !rc.rows || !rc.rows.length) return;
    H2('Reference comps - shown for comparison; this table adds nothing to the median [E]');
    const mult = (r, k, v, d) => (r.nm && r.nm[k] ? 'NM' : v != null ? F.mult(v, d) : 'n/a');
    const mg = r => (r.op_margin != null ? r.op_margin.toFixed(1) + '% op.' : r.ebitda_margin != null ? r.ebitda_margin.toFixed(1) + '% EBITDA' : 'n/a');
    const rows = rc.rows.map(r => r.error
      ? [{ t: r.ticker, l: r.filing && r.filing.url, c: r.filing ? 'link' : 'muted' }, r.name || 'n/a', { t: 'cannot be computed', c: 'muted' }, 'n/a', 'n/a', 'n/a', 'n/a', 'n/a', { t: r.error, c: 'muted' }]
      : [{ t: r.ticker, l: r.url, c: r.url ? 'link' : undefined }, r.name, r.revenue_m != null ? F.m0(r.revenue_m) : 'n/a', mg(r), mult(r, 'ev_to_ebitda', r.ev_ebitda), mult(r, 'pe_ratio', r.pe), mult(r, 'ev_to_revenue', r.ev_rev, 2), r.ltm_period_end ? `LTM to ${r.ltm_period_end}` : 'n/a', r.in_median ? 'in the median (chosen by the screen, see the peer table)' : 'not included in the median']);
    blocks.push({ k: 'table', small: true, cols: [{ w: .8 }, { w: 2.1 }, { w: 1, a: 'r' }, { w: 1.1, a: 'r' }, { w: .9, a: 'r' }, { w: .8, a: 'r' }, { w: .8, a: 'r' }, { w: 1.3, a: 'r' }, { w: 2.4 }], head: ['Ticker', 'Company', 'Revenue LTM $m', 'Margin', 'EV/EBITDA', 'P/E', 'EV/Rev', 'Period used', 'Status'], rows, note: rc.note + ' Same definitions as the peer table (EV, LTM, NM limits).' });
  }

  // the peer-count rule: at least 4 meaningful values per multiple, or the labelled widening steps, or a plain reason why fewer were possible
  function peerCountLine() {
    if (!val || !val.peers || !val.peers.length) return;
    { const Lm = val.nm_limits || PS.NM_MAX, chg = Object.keys(PS.NM_MAX).some(k => Lm[k] !== PS.NM_MAX[k]); P(MUT(`Not-meaningful limits used: EV/EBITDA above ${F.n0(Lm.ev_to_ebitda)}x (default ${F.n0(PS.NM_MAX.ev_to_ebitda)}x), P/E above ${F.n0(Lm.pe_ratio)}x (default ${F.n0(PS.NM_MAX.pe_ratio)}x), EV/Revenue above ${F.n0(Lm.ev_to_revenue)}x (default ${F.n0(PS.NM_MAX.ev_to_revenue)}x)${chg ? ', changed by you in Settings' : ''}; zero or negative is NM too. Full table: Appendix D.`)); }
    const wd = val.peer_widening, st = val.peer_stats || {};
    const names = { ev_to_ebitda: 'EV/EBITDA', pe_ratio: 'P/E', ev_to_revenue: 'EV/Revenue' };
    const keys = fin.financial ? ['pe_ratio'] : Object.keys(names);
    if (wd) { P(B(wd.reached ? 'Peer search widened (fewer than 4 peers passed the screens): ' : 'Fewer than 4 peers could be found for some multiples: '), t(wd.message)); return; }
    const short = keys.filter(k => st[k] && st[k].n < 4);
    if (!short.length) { P(MUT(`Peer count: ${keys.map(k => `${names[k]} ${st[k] ? st[k].n : 0}`).join(', ')} meaningful values, at least 4 for each multiple, so the search was not widened.`)); return; }
    const userSupplied = (val.peer_codes || []).some(c => /supplied by you/.test(c));
    P(B('Fewer than 4 peers for some multiples: '), t(`${short.map(k => `${names[k]} has ${st[k].n} meaningful value(s)`).join('; ')}. ${userSupplied ? 'The peers were supplied by you, and the widening rule never changes a list you chose.' : 'The widening rule did not run in this memo (it was produced before the rule existed or the rule was switched off).'} The range shown for these is minimum to maximum, not the interquartile range.`));
  }

  // part: 'peers' = multiples vs peers and the peer set (F6); 'dcf' = DCF, sensitivity, reverse DCF, outcome grid (F5); none = both (classic layouts)
  function secValuation(part) {
    const m = memo.model;
    const doPeers = !part || part === 'peers', doDcf = !part || part === 'dcf';
    if (doPeers) {
    H2('Multiples vs peers [E]');
    blocks.push(...multiplesTable(memo, val, T, fin));
    oneTimeLine();
    peerCacheLine();
    pushPeNote();
    if (quick && val && val.peers && val.peers.length) P(MUT('Industry codes searched: ' + (val.peer_codes && val.peer_codes.length ? val.peer_codes.join('; ') : 'not recorded') + '.'));
    if (quick) { peerCountLine(); referenceCompsTable(); }
    if (!quick && val && val.peers && val.peers.length) {
      H2('Peer set');
      P(MUT((val.peer_method || '') + ' Peer multiples use the same EV definition; prices are from the secondary feed.'));
      P(B('Industry codes searched: '), t((val.peer_codes && val.peer_codes.length ? val.peer_codes.join('; ') : 'not recorded') + '. Neighbouring codes are searched only when the same-code list is short or when fewer than 4 peers have a meaningful value for a multiple (the widening rule below), so a company that SEC files under a neighbouring code (for pharma and biotech: 2833, 2835, 2836) is not considered.'));
      peerCountLine();
      P(MUT('Foreign private issuers that file a 20-F under IFRS (for example AstraZeneca, Novartis, GSK, Novo Nordisk) have no US-GAAP XBRL on EDGAR, so this tool cannot read them and they cannot be peers; if you add one it is listed below as not used, with this reason.'));
      { const fx = (val.peers_skipped || []).filter(x => /US-GAAP|foreign/i.test(x.reason || '')); if (fx.length) P(MUT('Not used: ' + fx.map(x => `${x.ticker} (${x.reason})`).join('; '))); }
      blocks.push(peerTable(val, deep));
      referenceCompsTable();
    } else if (val && val.peer_error) nf('FETCH_FAILED', 'Peer table (no peers are shown, so no peer median is computed)', val.peer_error);
    else nf('NOT_DISCLOSED', 'Peer table (no peers are shown, so no peer median is computed)', 'no same-industry peers with usable revenue and market cap were found on EDGAR for this company');
    cachedPeersNote();
    }
    if (doDcf) {
    if (!part) { secReverseFirst(); secHistorical(); }
    if (m.available) {
      if (!quick) H2('Forward DCF - your assumptions and the formulas [E]');
      if (!quick) { blocks.push({ k: 'ul', small: true, items: m.formulaText.map(x => [t(x)]) }); }
      if (!quick) {
        const b = m.scenarios.base.result;
        P(t(`Base case: PV of years 1-10 FCF ${F.usdm(b.pvFcf / 1e6)} + PV of terminal value ${F.usdm(b.pvTv / 1e6)} (${F.pct(b.tvShare, 0)} of EV) = EV ${F.usdm(b.ev / 1e6)}; less debt ${F.usdm(T.debt)}, preferred ${F.usdm(T.pref)}, minority ${F.usdm(T.mi)}; plus cash ${F.usdm(T.cash)} = equity ${F.usdm(b.equity / 1e6)}; / ${F.n1(T.shares_m)}M shares = ${F.px(b.perShare)}.`));
        P(MUT(`Inputs: LTM revenue ${F.usdm(T.revenue)} and LTM FCF ${F.usdm(T.fcf)} (margin ${F.pct(m.m0)}) from XBRL; SBC is not deducted from FCF${memo.data.rk && memo.data.rk.flags.find(f => f.key === 'sbc') ? ' (SBC = ' + memo.data.rk.flags.find(f => f.key === 'sbc').display + ' of FCF)' : ''}; leases excluded from debt.`));
        H2('Sensitivity: value per share across a range of WACC and terminal growth [E]');
        blocks.push(sensTable(m, price));
        if (deep) { H2('Appendix-style: base-case projection'); blocks.push(projectionTable(m)); }
      }
    } else if (m.needsInput) {
      H2('Forward DCF - enter your assumptions [E]');
      P(t(m.reason));
      if (!quick) P(MUT('The forward DCF starts empty. Growth (years 1-5), WACC and terminal growth for the base case are yours to set; the margin stays at the filed LTM FCF margin unless you set a change. With them set, this section shows the DCF, a sensitivity grid across a range (no cell marked as a base case) and what must happen in the business.'));
    } else { H2('DCF'); nf(fin.financial ? 'NOT_APPLICABLE_SECTOR' : 'NOT_TAGGED', 'DCF', m.reason); }
    secDecision(part ? 'val' : undefined);
    if (!quick && val && val.capm && val.capm.rf != null && val.capm.beta != null) P(MUT(`Reference inputs for your WACC (not used in any calculation here): risk-free rate ${F.pct(val.capm.rf, 2)} (FRED DGS10, ${val.capm.rf_date}); beta ${val.capm.beta.toFixed(2)} (${val.capm.beta_n} daily returns vs SPY, secondary feed). The equity risk premium is not set, so no cost of equity is computed.`));
    }
  }

  // ---------- Bull and bear EVIDENCE lists (built in lib/memo/cases.js from the tables of this memo; no forecast, no price target)
  function evidenceItems(list, max) {
    return list.slice(0, max).map(it => {
      const f0 = it.figures[0], where = [...new Set(it.figures.map(f => f.as_of).filter(Boolean))].join(', ');
      const tg = it.tag || 'F', u = f0.source && f0.source.url && /^https?:/.test(f0.source.url) ? f0.source.url : null;
      return [t(it.text + ' '), tg === 'F' && u ? { t: '[F]', l: u, c: 'link', title: (f0.source.form || 'filing') + ' ' + (f0.source.accn || '') } : t('[' + tg + ']'), t(' '), f0.source ? cite(f0.source, where || f0.as_of) : t(`(as of ${where || 'n/a'})`, { c: 'muted' })];
    });
  }
  function secEvidence(max, withThesis) {
    const ev = memo.evidence;
    if (!ev || (!ev.bull.length && !ev.bear.length)) { nf('NOT_TAGGED', 'Bull and bear evidence', 'none of the tables this evidence is built from (growth drivers, margins, cash conversion, shareholder yield, litigation, net borrowing, products, reverse DCF) had the figures needed'); if (withThesis) prompt('One-sentence thesis (judgement).'); return; }
    as('F', () => {
      P(B('Evidence for (bull case)'));
      if (ev.bull.length) blocks.push({ k: 'ul', small: true, items: evidenceItems(ev.bull, max) }); else P(MUT('No line qualified under the sign rules.'));
      P(B('Evidence against (bear case)'));
      if (ev.bear.length) blocks.push({ k: 'ul', small: true, items: evidenceItems(ev.bear, max) }); else P(MUT('No line qualified under the sign rules.'));
      if (withThesis) P(MUT(ev.basis + ' Rules: ' + ev.rules.join('; ') + '.'));
    });
    if (withThesis) prompt('One-sentence thesis: which of the evidence above matters most, and why (judgement; no price target or forecast is made here).');
  }

  // ---------- Executive summary: exactly two pages in every format (page 1: header, story, business, growth chart, key stats; page 2: valuation, evidence,
  // uses of cash, risks and catalysts, analyst boxes). A block whose data is missing says "not found" and why; nothing is padded.
  function execSummary() {
    const story = memo.story || {}, rs = memo.reverse_summary, ev = memo.evidence, h = memo.history, sy = memo.shareholder_yield, sc = memo.scorecard;
    const L = fin.ltm || {}, rf = fin.rollforward, lq = memo.latest_quarter;
    const priceDate = val && val.price ? val.price.as_of : 'n/a';
    const gaps = []; // blocks that said "not found", for the closing line
    const miss = (code, what, why, label) => { nf(code, what, why); gaps.push(label || what); };
    const PS = (...r) => blocks.push({ k: 'p', small: true, r: r.flat() });
    blocks.push({ k: 'h1', t: 'Executive summary', id: 'exec' });
    setSrc('k10_fin');

    // ---- page 1 ----
    // header: company, ticker, price, market cap, EV, date
    as('F', () => {
      setSrc('price');
      blocks.push({ k: 'tiles', showSub: true, tiles: [
        { l: 'Company', v: ent.ticker, sub: String(ent.name || '').slice(0, 30) },
        { l: 'Price', v: F.px(price), sub: 'as of ' + priceDate + ' [secondary]' },
        { l: 'Market cap', v: F.usdm(T.mcap), sub: 'price x cover-page shares' },
        { l: 'EV', v: fin.financial ? 'n/m' : F.usdm(T.ev), sub: fin.financial ? 'financial company' : (fin.balance && fin.balance.debt && fin.balance.debt.end && fin.balance.debt.end !== fin.balance.end ? `cash ${fin.balance.end}; debt ${fin.balance.debt.end}` : 'balance sheet ' + ((fin.balance && fin.balance.end) || 'n/a')) },
        { l: 'Memo date', v: memo.as_of, sub: memo.depth + ' memo' },
      ] });
    });
    // the story in five lines
    as('F', () => {
      blocks.push({ k: 'h2', t: 'The story in brief (up to five lines)' });
      const items = [], tags = [], tg = x => (['F', 'E', 'O'].includes(TAGS[x.tag] || x.tag) ? (TAGS[x.tag] || x.tag) : 'F');
      for (const x of (story.going_well || []).slice(0, 2)) { items.push([B('Better: '), t(x.text)]); tags.push(tg(x)); }
      for (const x of (story.getting_worse || []).slice(0, 2)) { items.push([B('Worse: '), t(x.text)]); tags.push(tg(x)); }
      if (rs && rs.available && rs.headline) { items.push([B('What the price implies: '), t(rs.headline)]); tags.push('E'); }
      if (!items.length) miss('NOT_TAGGED', 'The story', 'nothing met the story rules and the reverse DCF is not available' + (memo.model && memo.model.reason ? ' (' + memo.model.reason + ')' : ''), 'story');
      else {
        // drop order when a page cannot hold the text at the minimum size: the second 'Worse' line goes before the second 'Better' line
        const drops = {}, nb = (story.going_well || []).slice(0, 2).length, nw = (story.getting_worse || []).slice(0, 2).length;
        if (nb > 1) drops[1] = { prio: 4, label: 'second "better" story line' };
        if (nw > 1) drops[nb + 1] = { prio: 5, label: 'second "worse" story line' };
        blocks.push({ k: 'ul', small: true, items: items.slice(0, 5), tags: tags.slice(0, 5), drops });
      }
    });
    // business snapshot: revenue by segment with share and growth, U.S. against non-U.S.
    const gt = moat && moat.drivers && moat.drivers.growth_table, dsrc = moat && moat.drivers && moat.drivers.source;
    const fyTxt = moat && moat.segments && moat.segments.fy_end ? 'FY' + String(moat.segments.fy_end).slice(0, 4) : 'the fiscal year';
    const dsrcRef = dsrc && dsrc.url ? { url: dsrc.url, title: `${dsrc.form} filed ${dsrc.filed || 'n/a'} (accession ${dsrc.accn || 'n/a'}) · revenue by segment and geography (inline XBRL)` } : null;
    as('F', () => {
      blocks.push({ k: 'h2', t: 'Business snapshot [F]' });
      const seg = gt && gt.groups.find(g => g.key === 'segment'), geo = gt && gt.groups.find(g => g.key === 'geography');
      const mrow = (label, cur, pri) => [label, F.m0(cur / 1e6), gt.total > 0 ? F.pct(cur / gt.total, 1) : 'n/a', pri > 0 ? F.pctS(cur / pri - 1, 1) : 'n/a', moat.segments.fy_end];
      const rows = [], notes = [];
      if (seg) for (const r of seg.rows.filter(r => !/^Other \/ eliminations/.test(r.label)).slice(0, 6)) rows.push(mrow(r.label, r.current, r.prior));
      if (geo) {
        const us = geo.rows.find(r => /^(U\.?S\.?|United States)$/i.test(r.label.trim())), non = geo.rows.find(r => /^non[- ]?U\.?S\.?/i.test(r.label.trim()));
        if (us) {
          rows.push(mrow('U.S.', us.current, us.prior));
          if (non) rows.push(mrow('Non-U.S.', non.current, non.prior));
          else { rows.push(mrow('Non-U.S. (total less U.S.)', gt.total - us.current, gt.prior_total != null ? gt.prior_total - us.prior : null)); notes.push('Non-U.S. = total revenue - U.S. revenue, both as filed.'); }
        }
      }
      if (!rows.length || !dsrcRef) { miss('NOT_TAGGED', 'Revenue by segment and U.S. against non-U.S.', 'the 10-K revenue members by segment and by geography could not be read for this company', 'business snapshot'); return; }
      if (seg && gt.total > 0) { const sum = seg.rows.filter(r => !/^Other \/ eliminations/.test(r.label)).reduce((a, r) => a + (r.current || 0), 0) / gt.total; if (sum > 1.005) notes.push('Segment revenue includes sales between segments, so the segment shares add to more than all of reported revenue; the difference is intersegment eliminations.'); }
      if (seg && !geo) notes.push('U.S. against non-U.S.: not found - the 10-K tags no geographic revenue split that could be read.');
      if (geo && !rows.some(r => /U\.S\./.test(r[0]))) notes.push('U.S. against non-U.S.: not found - no U.S. member among the geographic revenue members.');
      if (!seg) notes.push('Revenue by segment: not found - the 10-K segment members could not be read.');
      blocks.push({ k: 'table', small: true, cols: [{ w: 3 }, { w: 1.2, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1.5 }], head: [`Revenue, ${fyTxt}`, 'USD m', 'Share', 'Growth', 'As of'], rows, rowSrc: rows.map(() => dsrcRef), note: notes.join(' ') || undefined, drops: Object.fromEntries(rows.map((r, i) => [i, !/U\.S\./.test(r[0]) && i >= 4 ? { prio: 3, label: 'segment row: ' + r[0] } : null]).filter(x => x[1])) });
    });
    // growth contribution by segment and by area
    as('F', () => {
      blocks.push({ k: 'h2', t: 'What drove growth [F]' });
      const pick = key => (gt && gt.groups.find(g => g.key === key)) || null, seg = pick('segment'), area = pick('area');
      const bars = [];
      if (seg) for (const r of seg.rows.filter(r => !/^Other \/ eliminations/.test(r.label)).slice(0, 4)) bars.push({ label: r.label, v: r.contribution_pp * 100, group: 'by segment' });
      if (area) for (const r of area.rows.filter(r => !/^Other \/ eliminations/.test(r.label)).sort((a, b) => Math.abs(b.contribution_pp) - Math.abs(a.contribution_pp)).slice(0, 5)) bars.push({ label: r.label, v: r.contribution_pp * 100, group: 'by area' });
      if (!bars.length || !dsrcRef) { miss('NOT_TAGGED', 'Growth contribution by segment and area', 'the 10-K revenue members needed for the contribution to growth could not be read', 'growth chart'); return; }
      const nSeg = bars.filter(r => r.group === 'by segment').length, barDrops = {};
      bars.forEach((r, i) => { if (r.group === 'by area' && i - nSeg >= 3) barDrops[i] = { prio: 2, label: 'growth bar: ' + r.label }; });
      blocks.push({ k: 'chart', type: 'bars', caption: `Contribution to ${fyTxt} total revenue growth, percentage points = (revenue now - revenue a year earlier) / total revenue a year earlier.`, data: { unit: 'pp', rows: bars, drops: barDrops } });
      PS(MUT(`Total ${fyTxt} revenue growth ${F.pctS(gt.total_growth, 2)}; the largest members are shown, the rest are in the growth-drivers section. Source: `), t(`${dsrc.form} filed ${dsrc.filed} (as of ${dsrc.asOf})`, { l: dsrc.url, c: 'link' }));
    }, dsrcRef || undefined);
    // key stats, two columns, each with its as-of date
    as('F', () => {
      blocks.push({ k: 'h2', t: 'Key statistics and the date of each [F]' });
      const dv = c => (c && c.accn ? { url: cellUrl(c), title: `${c.form || '10-K'} filed ${c.filed || 'n/a'} (accession ${c.accn})` } : null);
      const stat = (label, value, asof, src, why) => ({ label, value, asof, src, why });
      const st = [];
      const r0 = h && h.available && h.rows[0], y0 = sy && sy.available && sy.rows[0], d0 = memo.decision && memo.decision.rows && memo.decision.rows[0], s0 = sc && sc.available && sc.rows[0], s1 = sc && sc.available && sc.rows[1];
      const ltmD = (L.netIncome || L.revenue || {}).periodEnd || null, balD = (fin.balance && fin.balance.end) || null;
      if (fin.financial) {
        // banks and insurers: the measures that apply to them, each on the latest filed quarter (LTM net income, latest balance sheet, today's price)
        st.push(L.netIncome ? stat('Net income, LTM', F.usdm(L.netIncome.v / 1e6), L.netIncome.periodEnd, dv(L.netIncome)) : stat('Net income, LTM', null, null, null, 'not tagged'));
        st.push(T.roe != null ? stat('Return on equity, LTM', F.pct(T.roe, 1), `LTM to ${ltmD}; equity ${balD}`, dv(L.netIncome)) : stat('Return on equity, LTM', null, null, null, 'net income or equity not tagged'));
        st.push(T.roa != null ? stat('Return on assets, LTM', F.pct(T.roa, 2), `LTM to ${ltmD}; assets ${balD}`, dv(L.netIncome)) : stat('Return on assets, LTM', null, null, null, 'net income or total assets not tagged'));
        st.push(T.pe != null ? stat('P/E, LTM', F.mult(T.pe), `price ${priceDate}; EPS LTM to ${(L.eps && L.eps.periodEnd) || ltmD}`, dv(L.eps)) : stat('P/E, LTM', null, null, null, 'price or LTM EPS not available'));
        st.push(T.pb != null ? stat('Price / book', F.mult(T.pb, 2), `price ${priceDate}; equity ${balD}`, fin.balance && fin.balance.equity ? dv(fin.balance.equity) : null) : stat('Price / book', null, null, null, 'equity not tagged'));
        const bq = fin.balance && fin.balance.equity && fin.balance.assets && fin.balance.assets.v > 0 ? fin.balance.equity.v / fin.balance.assets.v : null;
        st.push(bq != null ? stat('Equity / assets', F.pct(bq, 1), balD, dv(fin.balance.equity)) : stat('Equity / assets', null, null, null, 'equity or assets not tagged'));
        const dd = memo.decision && memo.decision.rows && memo.decision.rows[0], dd1 = memo.decision && memo.decision.rows && memo.decision.rows[1];
        if (dd && dd.dps && dd.dps.v != null) { const g = dd1 && dd1.dps && dd1.dps.v > 0 ? F.pctS(dd.dps.v / dd1.dps.v - 1, 1) : null; st.push(stat(`Dividend per share, FY${dd.fy}`, F.px(dd.dps.v) + (g ? ` (${g})` : ''), dd.end, dv({ accn: dd.dps.accn, form: '10-K' }))); }
        else st.push(stat('Dividend per share and growth', null, null, null, 'dividends per share not tagged'));
        st.push(L.eps ? stat('Diluted EPS, LTM', F.px(L.eps.v), L.eps.periodEnd, dv(L.eps)) : stat('Diluted EPS, LTM', null, null, null, 'not tagged'));
      } else {
      st.push(L.revenue ? stat('Revenue, LTM', F.usdm(L.revenue.v / 1e6), L.revenue.periodEnd, dv(L.revenue)) : stat('Revenue, LTM', null, null, null, 'not tagged'));
      // operating margin on the LTM figures when they exist (the same date as every other LTM figure); the fiscal year only when no LTM operating income exists
      if (T.op_margin != null && L.operatingIncome) st.push(stat('Operating margin, LTM', F.pct(T.op_margin, 1), L.operatingIncome.periodEnd, dv(L.operatingIncome)));
      else st.push(r0 && r0.op_margin != null ? stat(`Operating margin, FY${r0.fy}`, F.pct(r0.op_margin, 1), r0.end, dv(r0.cells.operatingIncome)) : stat('Operating margin', null, null, null, L.revenue && !L.operatingIncome ? 'operating income is not tagged (revenue is), so no margin is computed' : 'revenue is not tagged'));
      st.push(L.fcf ? stat('Free cash flow, LTM', F.usdm(L.fcf.v / 1e6), L.fcf.periodEnd, dv(L.fcf)) : stat('Free cash flow, LTM', null, null, null, 'not tagged'));
      // ROIC on the LTM operating income and the latest balance sheet (same formula as the annual ROIC: tax at the latest fiscal year's effective rate, 0-35%)
      const fy0 = fin.years && fin.years[0], trate = fy0 && fy0.tax && fy0.pretax && fy0.pretax.v > 0 ? Math.min(0.35, Math.max(0, fy0.tax.v / fy0.pretax.v)) : 0.21;
      const icap = T.equity != null && T.debt != null && T.cash != null ? T.equity + T.debt - T.cash : null, roicL = L.operatingIncome && icap > 0 ? (L.operatingIncome.v / 1e6) * (1 - trate) / icap : null;
      if (roicL != null) st.push(stat('ROIC, LTM', F.pct(roicL, 1), `LTM to ${L.operatingIncome.periodEnd}; balance sheet ${balD}`, dv(L.operatingIncome)));
      else st.push(d0 && d0.roic && d0.roic.v != null ? stat(`ROIC, FY${d0.fy}`, F.pct(d0.roic.v, 1), d0.end, dv(d0.roic)) : stat('ROIC', null, null, null, 'not computable from the tagged figures'));
      const nd = T.debt != null && T.cash != null && T.ebitda > 0 ? (T.debt - T.cash) / T.ebitda : null;
      st.push(nd != null ? stat('Net debt / EBITDA', F.n1(nd) + 'x', `${fin.balance && fin.balance.debt && fin.balance.debt.end && fin.balance.debt.end !== balD ? `debt ${fin.balance.debt.end}, cash ${balD}` : balD || 'n/a'} (EBITDA LTM ${ltmDate(fin, 'ebitda') || 'n/a'})`, fin.balance && fin.balance.debt ? dv(fin.balance.debt) : null) : stat('Net debt / EBITDA', null, null, null, !(T.ebitda > 0) ? (T.ebitda == null ? 'EBITDA is not computed (operating income or D&A is not tagged); debt and cash are in the valuation section' : 'EBITDA is zero or negative') : 'debt or cash is not tagged'));
      st.push(y0 && y0.yield != null ? stat(`Shareholder yield, FY${y0.fy} flows`, F.pct(y0.yield, 2), `${y0.end}; market cap ${priceDate}`, y0.sources[0] ? dv(y0.sources[0]) : null) : stat('Shareholder yield', null, null, null, (sy && sy.reason) || 'an input is not tagged'));
      st.push(T.fcf_yield != null && L.fcf ? stat('FCF yield, LTM', F.pct(T.fcf_yield, 2), `LTM to ${L.fcf.periodEnd}; market cap ${priceDate}`, dv(L.fcf)) : y0 && y0.fcf_yield != null ? stat(`FCF yield, FY${y0.fy}`, F.pct(y0.fcf_yield, 2), `${y0.end}; market cap ${priceDate}`, y0.cells.fcf ? dv(y0.cells.fcf) : null) : stat('FCF yield', null, null, null, (sy && sy.reason) || 'free cash flow not tagged'));
      if (s0 && s0.dps != null) { const g = s1 && s1.dps > 0 ? F.pctS(s0.dps / s1.dps - 1, 1) : null; st.push(stat(`Dividend per share, FY${s0.fy}`, F.px(s0.dps) + (g ? ` (${g})` : ''), s0.end, dv(s0.cells.dps))); }
      else st.push(stat('Dividend per share and growth', null, null, null, 'dividends per share not tagged'));
      }
      const cellsOf = x => (x.value == null ? [x.label, { t: 'not found', c: 'muted' }, { t: x.why || 'n/a', c: 'muted' }] : [x.label, x.src ? { t: x.value, l: x.src.url, c: 'link' } : x.value, x.asof || 'n/a']);
      const rows = [], rsrc = [];
      for (let i = 0; i < st.length; i += 2) { rows.push([...cellsOf(st[i]), ...(st[i + 1] ? cellsOf(st[i + 1]) : ['', '', ''])]); rsrc.push(st[i].src || (st[i + 1] && st[i + 1].src) || null); }
      st.filter(x => x.value == null).forEach(x => gaps.push(x.label));
      blocks.push({ k: 'table', small: true, cols: [{ w: 2.2 }, { w: 1.3, a: 'r' }, { w: 1.7 }, { w: 2.2 }, { w: 1.3, a: 'r' }, { w: 1.7 }], head: ['Figure', 'Value', 'As of', 'Figure', 'Value', 'As of'], rows, rowSrc: rsrc, note: fin.financial ? 'Free cash flow, ROIC, net debt / EBITDA and EV multiples are not shown: not meaningful for a bank or insurer (cash flow is dominated by deposits, lending and trading).' : 'Shareholder yield = (dividends + net share repurchases + change in total debt, borrowing counted as negative) / market cap.' });
      if (rf && rf.status === 'ROLLED') PS(MUT(`LTM revenue, net income and EPS are to ${rf.to}: the 10-Q to ${rf.from} rolled forward with the ${rf.quarter_label} earnings release (8-K filed ${rf.source.filed}); ${rf.kept.map(x => x.metric).join(', ')} stay on ${rf.from}.`)); // never dropped: it says which date the LTM figures are on
      else if (L.revenue && L.revenue.periodEnd) { PS(MUT(`LTM figures are to ${L.revenue.periodEnd} (latest 10-Q).`)); blocks[blocks.length - 1].drop = { prio: 1, label: 'LTM basis line (each statistic already carries its own date)' }; }
    });
    blocks.push({ k: 'pb' });

    // ---- page 2 ----
    // valuation against peers
    as('E', () => {
      blocks.push({ k: 'h2', t: 'Valuation against peers [E]' });
      const ps = val && val.peer_stats, considered = val && val.peers ? val.peers.length : 0;
      const keys = fin.financial ? [['P/E', 'pe_ratio', T.pe, 'eps', 1]] : [['EV/EBITDA', 'ev_to_ebitda', T.ev_ebitda, 'ebitda', 1], ['P/E', 'pe_ratio', T.pe, 'eps', 1], ['EV/Revenue', 'ev_to_revenue', T.ev_rev, 'revenue', 2]];
      if (!ps || !considered) { miss(val && val.peer_error ? 'FETCH_FAILED' : 'NOT_TAGGED', 'Valuation against peers (no peer median is computed)', val && val.peer_error ? val.peer_error : 'no peer multiples could be computed for this company', 'peer valuation'); }
      else {
        const rows = keys.map(([lab, k, v, lk, d]) => { const s0 = ps[k]; return [`${lab} (price ${priceDate}; LTM to ${ltmDate(fin, lk) || 'n/a'})`, F.mult(v, d), s0 && s0.median != null ? F.mult(s0.median, d) : { t: 'not found', c: 'muted' }, s0 && s0.low != null ? `${F.mult(s0.low, d)} to ${F.mult(s0.high, d)} (${s0.basis || 'range'})` : { t: 'not found', c: 'muted' }, s0 ? `${s0.n || 0} of ${considered} considered` : 'n/a']; });
        blocks.push({ k: 'table', small: true, cols: [{ w: 3.4 }, { w: 1, a: 'r' }, { w: 1.1, a: 'r' }, { w: 2.5, a: 'r' }, { w: 1.6, a: 'r' }], head: ['Multiple', 'Company', 'Peer median', 'Peer range', 'Peers used'], rows });
        // who the peers are, and the peer-count rule in one line (the full table, periods and reasons are in section 7 and Appendix A)
        const incP = val.peers.filter(p => p.included !== false), shortK = keys.filter(([, k]) => ps[k] && ps[k].n < 4), wd = val.peer_widening;
        if (shortK.length || wd) { PS(B('Peers: '), t(incP.map(p => p.ticker).join(', ') + '. ' + (shortK.length ? `Fewer than 4 meaningful values for ${shortK.map(([lab, k]) => `${lab} (${ps[k].n})`).join(', ')}${wd ? `: widened in ${wd.steps.length} labelled step(s) to the ${wd.size_floor_pct}% size floor; no further peer qualified` : ''}; range shown is min to max.` : `Reached 4 per multiple after ${wd.steps.length} labelled widening step(s).`) + ' Details: section 7.')); blocks[blocks.length - 1].drop = { prio: 4, label: 'peer count line (section 7 has it)' }; }
      }
      cachedPeersNote();
    });
    pushPeNote();
    as('E', () => { if (rs && rs.available && rs.headline) PS(B('Reverse DCF: '), t(rs.headline)); else { PS(B('Reverse DCF: '), MUT('not found – ' + ((memo.model && memo.model.reason) || 'inputs missing') + '.')); gaps.push('reverse DCF'); } });
    // bull and bear side by side
    as('F', () => {
      blocks.push({ k: 'h2', t: 'Evidence for and against, from the tables in this memo [F]' });
      if (!ev || (!ev.bull.length && !ev.bear.length)) { miss('NOT_TAGGED', 'Bull and bear evidence', 'none of the tables this evidence is built from has a line that qualifies under the sign rules', 'bull and bear'); return; }
      const bu = evidenceItems(ev.bull, 5), be = evidenceItems(ev.bear, 5), n = Math.max(bu.length, be.length), rows = [], rsrc = [];
      const srcOf = it => { const f0 = it && it.figures[0], s0 = f0 && f0.source; return s0 && s0.url ? { url: s0.url, title: `${s0.form} filed ${s0.filed || 'n/a'}` } : null; };
      for (let i = 0; i < n; i++) { rows.push([bu[i] || '', be[i] || '']); rsrc.push(srcOf(ev.bull[i]) || srcOf(ev.bear[i])); }
      const etags = rows.map((r, i) => ([ev.bull[i], ev.bear[i]].some(x => x && x.tag === 'E') ? 'E' : 'F')); // a row with an estimate line is tagged [E]; each line also carries its own tag
      blocks.push({ k: 'table', small: true, cols: [{ w: 1 }, { w: 1 }], head: ['Evidence for (bull case)', 'Evidence against (bear case)'], rows, rowSrc: rsrc, tags: etags, drops: Object.fromEntries(rows.map((r, i) => [i, i >= 3 ? { prio: i === 4 ? 3 : 4, label: `evidence row ${i + 1}` } : null]).filter(x => x[1])) });
      PS(MUT('Up to five lines each; included by sign rules on filed figures, no price target and no forecast.')); blocks[blocks.length - 1].drop = { prio: 1, label: 'evidence rules line' };
      // fewer than three lines on a side: said plainly, never padded
      for (const [side, list] of [['bull', ev.bull], ['bear', ev.bear]]) if (list.length < 3) PS(B(`Only ${list.length} line${list.length === 1 ? '' : 's'} qualified for the ${side} case under the sign rules; `), t('no point is added to reach three. The rules and the figures they read are listed in section 12.'));
    });
    // five-year uses of free cash flow
    as('F', () => {
      setSrc('k10_cash');
      blocks.push({ k: 'h2', t: 'Uses of free cash flow, last five fiscal years [F]' });
      const ch = sc && sc.available ? fcfStackBlock(sc.rows.slice().reverse()) : null;
      if (!ch) { miss('NOT_TAGGED', 'Uses of free cash flow', (sc && sc.reason) || ((sc && sc.rows || []).every(r => r.dividends == null) ? 'dividends paid are not tagged for the years needed' : 'share repurchases are tagged for some years but not for the years needed'), 'uses of free cash flow'); return; }
      blocks.push(ch);
      const c0 = sc.rows[0] && (sc.rows[0].cells.fcf || sc.rows[0].cells.dividends);
      PS(MUT('Source and definitions: capital allocation scorecard in section 6; '), t(`10-K filed ${(c0 && c0.filed) || 'n/a'}`, { l: cellUrl(c0) || undefined, c: 'link' }), MUT(` (FY${sc.rows[sc.rows.length - 1].fy} to FY${sc.rows[0].fy}).`));
    });
    // risks and catalysts: products at risk, guidance changes, latest quarter
    as('F', () => {
      blocks.push({ k: 'h2', t: 'Risks and catalysts [F]' });
      const pt = moat && moat.drivers && moat.drivers.patents, pr = pt ? pt.products.filter(p => p.current != null).slice(0, 3) : [];
      PS(B('Products at risk (10-K passages on loss of exclusivity, patent expiry, biosimilar or generic competition): '));
      if (!pr.length) { miss('NOT_DISCLOSED', 'Products at risk', pt ? 'no product from the filing’s product table is named in a loss-of-exclusivity, patent-expiry, biosimilar or generic passage' : 'the 10-K text or product table could not be read', 'products at risk'); }
      else blocks.push({ k: 'table', small: true, cols: [{ w: 2.6 }, { w: 1.4, a: 'r' }, { w: 1, a: 'r' }, { w: 2.4, a: 'r' }], head: ['Product', `${pt.fy_end ? 'FY' + String(pt.fy_end).slice(0, 4) : 'Fiscal-year'} revenue, USD m`, 'Growth', 'Expiry year stated in the 10-K'], rows: pr.map(p => [p.label, F.m0(p.current / 1e6), p.growth != null ? F.pctS(p.growth, 1) : 'n/a', p.expiry_stated ? p.expiry_years.join(', ') : { t: 'not found in filings', c: 'muted' }]), rowSrc: pr.map(() => dsrcRef), drops: Object.fromEntries(pr.map((p, i) => [i, i >= 2 ? { prio: 6, label: 'product row: ' + p.label } : null]).filter(x => x[1])) });
      // guidance changes (the latest release's own table, or its own sentences)
      const g = lq && lq.detail && lq.detail.guidance, gsrc = lq && lq.source && lq.source.url ? { url: lq.source.url, title: `8-K Item 2.02 earnings release filed ${lq.source.filed} · guidance` } : null;
      PS(B('Guidance changes in the latest release: '));
      const rng = x => (x && x.low != null ? `${x.low === x.high ? x.low : x.low + '–' + x.high}${x.unit === '%' ? '%' : x.unit === 'B' ? 'B' : x.unit ? x.unit : ''}` : 'n/a');
      if (g && g.tables && g.tables.length) blocks.push({ k: 'table', small: true, cols: [{ w: 3.2 }, { w: 1.6, a: 'r' }, { w: 1.6, a: 'r' }, { w: 1, a: 'c' }], head: ['Metric', `Previous (${g.tables[0].previous_vintage})`, `New (${g.tables[0].new_vintage})`, 'Change'], rows: g.tables.slice(0, 4).map(x => [shorten(x.metric, 54), rng(x.previous), rng(x.new), x.change]), rowSrc: g.tables.slice(0, 4).map(() => gsrc), drops: Object.fromEntries(g.tables.slice(0, 4).map((x, i) => [i, i >= 2 ? { prio: 5, label: 'guidance row: ' + shorten(x.metric, 30) } : null]).filter(x => x[1])) });
      else if (g && g.statements && g.statements.length) blocks.push({ k: 'ul', small: true, items: g.statements.slice(0, 2).map(x => [t(QT(shorten(require('./guidance').tidy(x.quote), 220)) + ' '), t(`[${x.class}]`, { c: 'muted' })]), srcs: g.statements.slice(0, 2).map(() => gsrc) });
      else if (g && g.not_parsed && g.not_parsed.length) miss('NOT_PARSED', 'Guidance changes', 'not parsed: ' + g.not_parsed[0], 'guidance changes');
      else miss('NOT_DISCLOSED', 'Guidance changes', lq ? 'the latest earnings release has no guidance table or numeric guidance sentence' : 'no earnings release (8-K Item 2.02) was found', 'guidance changes');
      // latest quarter
      PS(B(`Latest quarter${lq && lq.quarter_label ? ' (' + lq.quarter_label + ')' : ''} against the same quarter a year earlier: `));
      const qr = lq && !lq.suppressed ? (lq.vs_prior_year || []).filter(r => r.current != null && r.prior != null) : [];
      if (!qr.length || !gsrc) miss('NOT_DISCLOSED', 'Latest quarter', lq ? 'the release’s results table could not be read reliably' : 'no earnings release was found', 'latest quarter');
      else blocks.push({ k: 'table', small: true, cols: [{ w: 2.4 }, { w: 1.4, a: 'r' }, { w: 1.4, a: 'r' }, { w: 1, a: 'r' }], head: ['GAAP', lq.quarter_label || 'Latest quarter', 'Year earlier', 'Change'], rows: qr.map(r => { const eps = r.key === 'eps', f = v => (eps ? F.px(v) : F.usdm(v / 1e6)); return [r.label, f(r.current), f(r.prior), r.prior !== 0 ? F.pctS((r.current - r.prior) / Math.abs(r.prior), 1) : 'n/a']; }), rowSrc: qr.map(() => gsrc) });
    });
    // the two analyst boxes
    blocks.push({ k: 'box', title: '[ANALYST INPUT] Thesis', rows: [[t('One sentence: which of the evidence above matters most, and why (judgement; this memo makes no price target or forecast).', { c: 'muted' })]] });
    blocks.push({ k: 'box', title: '[ANALYST INPUT] What would change my mind', rows: [[t('The observable facts that would make the thesis wrong (judgement).', { c: 'muted' })]] });
    // what is not found or not set
    as('F', () => {
      const it = [];
      if (!(memo.model && memo.model.available)) it.push('forward DCF and scenarios: not set (your assumptions)');
      else if (memo.model.weighted == null) it.push('weighted value and valuation label: not set');
      if (rf && rf.status === 'ROLLED') for (const k of rf.kept) it.push(`${k.metric} on ${k.as_of} (${k.why})`);
      for (const x of [...new Set(gaps)].slice(0, 8)) it.push(x + ': not found');
      PS(B('Not found or not set: '), t((it.length ? it.join('; ') : 'nothing beyond the empty valuation inputs') + '.'));
    });
    blocks.push({ k: 'mark', id: 'summary_end' });
    blocks.push({ k: 'pb' });
  }


  // ---------- Reverse DCF first: what the price implies, over a range of discount rates (no assumption of yours is needed)
  function secReverseFirst() {
    const r = memo.reverse_summary, g = memo.reverse_grid, m = memo.model;
    as('E', () => {
      H2('What the price implies: reverse DCF [E]');
      if (!(r && r.available)) { nf(fin.financial ? 'NOT_APPLICABLE_SECTOR' : 'NOT_TAGGED', 'Reverse DCF', (m && m.reason) || (r && r.note) || 'revenue, free cash flow, share count or price is not available'); return; }
      P(B(r.headline));
      // a thin free-cash-flow margin makes the implied growth very sensitive to the margin held flat (review finding 25: WMT)
      if (T.fcf_margin != null && T.fcf_margin < 0.05) P(B('Caveat: '), t(`the reverse DCF holds the LTM free-cash-flow margin of ${F.pct(T.fcf_margin, 1)} flat; at a margin this thin, a small change in margin moves the implied growth by much more than the range above shows, so treat the range as indicative only.`));
      if (g && g.grid) {
        const cell = v => (v == null ? { t: 'n/a', c: 'muted' } : F.pct(v, 1));
        blocks.push({ k: 'table', small: true, cols: [{ w: 1.4 }, ...g.tgs.map(() => ({ w: 1, a: 'r' }))], head: ['WACC \\ terminal growth', ...g.tgs.map(x => F.pct(x, 1))], rows: g.waccs.map((w, i) => [{ t: 'WACC ' + F.pct(w, 1), b: true }, ...g.grid[i].map(cell)]), note: 'Each cell: the annual revenue/FCF growth for years 1-5 that makes the DCF value per share equal today\'s price. n/a = outside -50% to +100%. A range to look across, not a base case.' });
        P(MUT(g.margin_note + ' The discount rates and terminal growth rates are a range, not assumptions; no cell is highlighted. Price: single secondary source.'));
      }
      if (m && m.available && m.reverse && m.reverse.impliedGrowth != null) {
        P(t(`At your inputs (WACC ${F.pct(m.scenarios.base.wacc)}, terminal growth ${F.pct(m.scenarios.base.tg)}): ${F.pct(m.reverse.impliedGrowth)} annual growth for years 1-5, implying year-10 FCF of ${F.usdm(m.reverse.fcf10 / 1e6)} (${F.n1(m.reverse.fcfMultiple10)}x today; ${F.pct(m.reverse.cagrFcf10)} CAGR).${m.reverse.impliedMargin != null ? ` Alternatively, at your growth, a year-10 FCF margin of ${F.pct(m.reverse.impliedMargin)}` : ''}${m.reverse.impliedWacc != null ? `${m.reverse.impliedMargin != null ? ', or' : ' Alternatively,'} a discount rate of ${F.pct(m.reverse.impliedWacc)}` : ''}${m.reverse.impliedMargin != null || m.reverse.impliedWacc != null ? '.' : ''}`));
      }
    });
  }

  // ---------- The company's own history (filings only): 3- and 5-year revenue growth, margins, FCF conversion
  function secHistorical() {
    const h = memo.history;
    as('F', () => {
      setSrc('k10_fin');
      H2("The company's own history, from its filings (historical, not a forecast) [F]");
      if (!h || !h.available) { nf(fin.financial ? 'NOT_APPLICABLE_SECTOR' : 'NOT_TAGGED', 'Historical growth, margins and FCF conversion', (h && h.reason) || 'revenue, operating income or cash-flow items could not be read from the filings'); return; }
      const rows5 = h.rows.slice(0, 5).slice().reverse();
      const c = (v, f) => (v == null ? { t: 'n/a', c: 'muted' } : f(v));
      blocks.push({ k: 'table', small: true, cols: [{ w: 2.4 }, ...rows5.map(() => ({ w: 1, a: 'r' }))], head: ['USD m unless stated', ...rows5.map(r => 'FY' + r.fy)], rows: [
        ['Revenue', ...rows5.map(r => c(r.revenue, v => F.m0(v / 1e6) + (r.restated ? ' (restated)' : '')))],
        ['Revenue growth (YoY)', ...rows5.map(r => (r.growth_note ? { t: 'different basis', c: 'muted' } : c(r.growth, v => F.pctS(v, 1))))],
        ['Operating margin', ...rows5.map(r => (r.mixed_note ? { t: 'not comparable', c: 'muted' } : c(r.op_margin, v => F.pct(v, 1))))],
        ['FCF margin', ...rows5.map(r => (r.mixed_note ? { t: 'not comparable', c: 'muted' } : c(r.fcf_margin, v => F.pct(v, 1))))],
        ['FCF conversion (FCF / net income)', ...rows5.map(r => c(r.fcf_conversion, v => F.mult(v, 2)))],
      ] });
      const cg = x => (x.v != null ? `${F.pct(x.v, 1)} (${x.formula})` : `not set - ${x.why}`);
      P(B('Revenue CAGR: '), t(`${h.cagr3.years} years ${cg(h.cagr3)}; ${h.cagr5.years} years ${cg(h.cagr5)}.`));
      if (h.basis_note || h.rows.some(r => r.mixed_note)) P(B('Basis: '), t([h.basis_note, ...h.rows.filter(r => r.mixed_note).slice(0, 1).map(r => 'Restated years (marked "(restated)") have revenue from a later 10-K while net income and cash flow are as first filed, so their margins read "not comparable".')].filter(Boolean).join(' ')));
      P(MUT(h.notes.join(' ') + ' Nothing in this table is an estimate; a cell reads n/a when the filing does not tag the item for that year.'));
    });
  }

  // ---------- Shareholder yield, FCF yield and FCF conversion

  // ---------- Capital allocation scorecard, what changed since the last filing, guidance versus actual (the three review additions)
  const cikNum = String(Number((ent && ent.cik) || 0));
  const accnUrl = a => `https://www.sec.gov/Archives/edgar/data/${cikNum}/${String(a).replace(/-/g, '')}/${a}-index.htm`;
  const cellUrl = c => (c && c.accn ? ((citeCell(c) || {}).url || accnUrl(c.accn)) : null);
  const cellLink = c => { const u = cellUrl(c); return u ? { t: `${c.form || '10-K'} ${String(c.filed || '').slice(0, 4)}`.trim(), l: u, c: 'link' } : t('n/a', { c: 'muted' }); };
  const NG = { t: 'not given', c: 'muted' };
  const srcFor = (c, where) => { const u = cellUrl(c); return u ? { url: u, title: `${c.form || '10-K'} filed ${c.filed || 'n/a'} (accession ${c.accn}) · ${where}` } : null; };

  // Plain note beside the headline P/E: when the latest quarter's reconciliation in the 8-K shows a reconciling item above 10% of reported net income and that
  // quarter is inside the LTM figure, quote the company's adjusted EPS and say the LTM GAAP P/E is affected. No adjusted P/E is computed; peers are untouched.
  function peNote() {
    const lq = memo.latest_quarter, rc = lq && lq.detail && lq.detail.reconciliation;
    if (!lq || !lq.source || !rc || !rc.start || !Array.isArray(rc.items) || rc.start.value == null) return null;
    const rf0 = fin.rollforward;
    if (!(lq.same_quarter_as_10q || (rf0 && rf0.status === 'ROLLED'))) return null; // the quarter is not inside the LTM earnings behind the P/E
    const base = Math.abs(rc.start.value), big = rc.items.filter(x => x.value != null && Math.abs(x.value) > 0.1 * base).sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    if (!big.length) return null;
    const usd = lq.units === 'USD millions' || !lq.units, m = v => (usd ? F.usdm(v) : String(v) + ' (as printed)');
    const eps = ((lq.detail.adjusted || []).find(r => /eps|per share/i.test(r.label) && r.adjusted_current != null) || null);
    const q = lq.quarter_label || 'latest quarter';
    const items = big.slice(0, 3).map(x => `${x.label} ${m(x.value)}${base > 0 ? ` (${F.n0(Math.abs(x.value) / base * 100)}% of reported net income)` : ''}`).join('; ');
    return [B('Note on P/E: '), t(`the ${q} reported net income of ${m(rc.start.value)} in the 8-K includes reconciling items that the release's own table shows as larger than 10% of it: ${items}${big.length > 3 ? `; ${big.length - 3} more` : ''}. ` + (eps ? `The company's adjusted diluted EPS for the quarter was ${F.px(eps.adjusted_current)}${eps.adjusted_prior != null ? ` (${F.px(eps.adjusted_prior)} a year earlier)` : ''}. ` : 'The release gives no adjusted EPS figure that could be read. ') + 'The LTM GAAP P/E is therefore affected. No adjusted P/E is computed here and the peer calculation is unchanged. Source: '), t(`8-K filed ${lq.source.filed}`, { l: lq.source.url, c: 'link' })];
  }
  // the as-of dates of the peer figures: which filings they come from, when the cached copies were saved and last checked, how many were read live, and what the
  // cache shipped with this version was built from; prices are live
  function peerCacheLine() {
    const pf = val && val.peer_fetch, rec = pf && pf.records ? pf.records.filter(r => r.source !== 'failed') : [];
    if (!rec.length) return;
    const d = (k, rs = rec) => rs.map(r => r[k]).filter(Boolean).map(x => String(x).slice(0, 10)).sort(), fromCache = rec.filter(r => r.source === 'cache'), filed = d('filed'), saved = d('saved_at', fromCache), checked = d('checked_at', fromCache);
    const n = k => rec.filter(r => r.source === k).length, man = pf.cache_manifest, range = a => (a.length ? (a[0] === a[a.length - 1] ? a[0] : `${a[0]} to ${a[a.length - 1]}`) : 'n/a');
    P(B('Peer figures as of: '), t(`the peers' latest 10-K / 10-Q filed ${range(filed)}; ${n('cache')} of ${rec.length} read from the cache${saved.length ? ` (saved ${range(saved)}` : ''}${saved.length && checked.length ? `, last checked against each peer's latest filing ${checked[checked.length - 1]}` : ''}${saved.length ? ')' : ''}, ${n('live')} read live${n('cache-fallback') ? `, ${n('cache-fallback')} from the cache after a failed fetch (listed below)` : ''}. ` + (man ? `The cache shipped with this version was built ${String(man.built_at).slice(0, 10)}${man.sp500_retrieved ? ` (S&P 500 list of ${man.sp500_retrieved})` : ''}; a copy older than six hours is re-checked and re-read only if the peer has filed since. ` : '') + `Prices are live (${val && val.price ? val.price.as_of : 'n/a'}).`));
    blocks[blocks.length - 1].small = true;
  }
  // peers whose filed figures came from the cache because the live fetch failed are listed, each with the filing the figures are from and the date it was saved
  function cachedPeersNote() {
    const fb = ((val && val.peers) || []).filter(p => p.figures_source && p.figures_source.source === 'cache-fallback');
    if (!fb.length) return;
    P(B('Cached peer figures: '), t(`the live fetch failed for ${fb.length} peer(s), so their last good filed figures are used instead (price is still live): ${fb.map(p => `${p.ticker} (filing of ${p.figures_source.filed || 'n/a'}, period ${p.figures_source.period_end || 'n/a'}, saved ${String(p.figures_source.saved_at || '').slice(0, 10)})`).join('; ')}.`, { c: 'red' }));
    blocks[blocks.length - 1].small = true;
  }
  const pushPeNote = () => { const r = peNote(); if (r) as('F', () => blocks.push({ k: 'p', r, small: true }), { url: memo.latest_quarter.source.url, title: `8-K Item 2.02 earnings release filed ${memo.latest_quarter.source.filed} · reconciliation table` }); };

  // stacked bars of the uses of free cash flow, one row per fiscal year (rows oldest to newest); null when no year has dividends and net repurchases
  function fcfStackBlock(rows) {
    // a company that tags no share repurchases in any year (O, a REIT that issues shares) is drawn with dividends only, and the note says so
    const noBb = rows.every(r => r.net_buybacks == null && r.buybacks == null);
    const cr = rows.filter(r => r.dividends != null && (r.net_buybacks != null || noBb)).map(r => (r.net_buybacks == null ? { ...r, net_buybacks: 0 } : r));
    if (!cr.length) return null;
    const nAcq = cr.filter(r => r.acquisitions == null).map(r => 'FY' + r.fy);
    return { k: 'chart', type: 'stack', caption: 'Uses of free cash flow, USD m [F].', data: { series: ['dividends', 'net buybacks', 'acquisitions'], rows: cr.map(r => ({ label: 'FY' + r.fy, parts: [r.dividends / 1e6, r.net_buybacks / 1e6, r.acquisitions == null ? 0 : r.acquisitions / 1e6], fcf: r.fcf == null ? 0 : r.fcf / 1e6 })), note: [nAcq.length ? `Acquisitions not given for ${nAcq.join(', ')}, so those bars omit them.` : '', noBb ? 'No share repurchases are tagged in any of these years: the bars show dividends (and acquisitions where given) only.' : ''].filter(Boolean).join(' ') } };
  }

  function secScorecard() {
    const sc = memo.scorecard;
    as('F', () => {
      setSrc('k10_cash');
      H2('Capital allocation scorecard: where free cash flow went, last five fiscal years [F]');
      if (!sc || !sc.available) { nf(fin.financial ? 'NOT_APPLICABLE_SECTOR' : 'NOT_TAGGED', 'Capital allocation scorecard', (sc && sc.reason) || 'the cash-flow items needed could not be read from the filings'); return; }
      const rows = sc.rows.slice().reverse();
      const mm = v => F.m0(v / 1e6), c = (v, f) => (v == null ? NG : f(v));
      blocks.push({ k: 'table', small: true, cols: [{ w: 3.1 }, ...rows.map(() => ({ w: 1, a: 'r' }))], head: ['USD m unless stated', ...rows.map(r => 'FY' + r.fy)], rows: [
        [TERMS.fcf, ...rows.map(r => c(r.fcf, mm))],
        [TERMS.dividends, ...rows.map(r => c(r.dividends, mm))],
        [TERMS.net_repurchases + (rows.some(r => r.buybacks_gross_only) ? ' (gross where issuance is not tagged)' : ''), ...rows.map(r => c(r.net_buybacks, mm))],
        [TERMS.acquisitions, ...rows.map(r => c(r.acquisitions, mm))],
        [{ t: 'Free cash flow left after those three', b: true }, ...rows.map(r => c(r.fcf_after_uses, v => ({ t: mm(v), b: true })))],
        [TERMS.debt_change, ...rows.map(r => c(r.debt_change, mm))],
        ['Cash and securities, year-end', ...rows.map(r => c(r.cash, mm))],
        ['Change in weighted diluted shares', ...rows.map(r => c(r.shares_change, v => F.pctS(v, 1)))],
        ['Dividends per share ($)', ...rows.map(r => c(r.dps, v => F.n2(v)))],
        ['Dividends as a share of free cash flow', ...rows.map(r => c(r.payout, v => F.pct(v, 0)))],
        ['Source', ...rows.map(r => cellLink(r.cells.fcf || r.cells.dividends))],
      ] });
      const miss = [];
      for (const [k, lab] of [['acquisitions', 'Acquisitions'], ['net_buybacks', 'Share repurchases'], ['dividends', 'Dividends'], ['dps', 'Dividends per share'], ['debt_change', 'Change in total debt'], ['shares_change', 'Share count change'], ['fcf', 'Free cash flow']]) {
        const ys = rows.filter(r => r.why[k]).map(r => 'FY' + r.fy);
        if (ys.length) miss.push(`${lab}: not given for ${ys.length === rows.length ? 'any year' : ys.join(', ')} (${rows.find(r => r.why[k]).why[k]})`);
      }
      P(MUT('Defined terms (the same as in the shareholder yield table): ' + [sc.formulas.fcf, sc.formulas.net_buybacks, sc.formulas.debt_change].join(' ') + ' Free cash flow left after those three = free cash flow - (dividends + net repurchases + acquisitions). Share-count change = ' + sc.formulas.shares_change + '. Dividends as a share of free cash flow = ' + sc.formulas.payout + '.' + (miss.length ? ' ' + miss.join('; ') + '.' : '')));
      const ch = fcfStackBlock(rows); if (ch && !tmpl.full) blocks.push(ch); else if (ch) P(MUT('The chart of these uses, year by year, is in the executive summary.'));
    });
  }

  function secChanged() {
    const y = rk && rk.filing_yoy, cur = fin.years && fin.years[0], prv = fin.years && fin.years[1];
    as('F', () => {
      H2('What changed since the last filing [F]');
      if (!cur || !prv) { nf('NOT_TAGGED', 'Metrics against the prior filing', 'two fiscal years of tagged statements are needed and were not found'); }
      else {
        P(MUT(`Current 10-K: FY${cur.fy}, period ended ${cur.end}. Prior 10-K: FY${prv.fy}, period ended ${prv.end}. Same fiscal-year-end basis, figures as filed.`));
        const ch = (a, b) => (a && b && b.v > 0 ? F.pctS(a.v / b.v - 1, 1) : 'n/a');
        const m = (c, fn) => (c ? fn(c.v) : NG), usd = v => F.m0(v / 1e6);
        const bal = (yr, k) => (yr.bal && yr.bal[k]) || null;
        const R = [['Revenue', 'revenue', usd], ['Operating income', 'operatingIncome', usd], ['Net income', 'netIncome', usd], ['Diluted EPS ($)', 'eps', v => F.n2(v)], ['Free cash flow', 'fcf', usd]].filter(x => cur[x[1]] || prv[x[1]]).map(([lab, k, fn]) => [lab, m(prv[k], fn), m(cur[k], fn), ch(cur[k], prv[k])]);
        for (const [lab, k] of [['Total debt', 'debt'], ['Cash and securities', 'cash']]) if (bal(cur, k) || bal(prv, k)) R.push([lab, m(bal(prv, k), usd), m(bal(cur, k), usd), ch(bal(cur, k), bal(prv, k))]);
        blocks.push({ k: 'table', small: true, cols: [{ w: 2.6 }, { w: 1.3, a: 'r' }, { w: 1.3, a: 'r' }, { w: 1, a: 'r' }, { w: 1 }], head: ['USD m unless stated', `FY${prv.fy} (${prv.end})`, `FY${cur.fy} (${cur.end})`, 'Change', 'Source'], rows: R.map(r => [...r, cellLink(cur.revenue || cur.netIncome)]) });
      }
      // risk factors, this 10-K against last year's: headings added or removed, quoted, no interpretation
      if (!y || !y.ok) { nf('NOT_TAGGED', 'Risk-factor comparison (Item 1A, this 10-K against last year’s)', 'not comparable: ' + ((y && y.reason) || 'the prior 10-K could not be matched'), 'NOT_COMPARABLE'); return; }
      const rh = y.risk_headings, nPrior = rh.same_count + rh.modified.length + rh.removed.length, nCur = rh.same_count + rh.modified.length + rh.added.length;
      const jump = (rh.added.length + rh.removed.length) / Math.max(1, nPrior + nCur);
      const lk = (c) => ({ t: `${c.form} filed ${c.filed}`, l: c.url, c: 'link' });
      if (Math.min(nPrior, nCur) < 5 || jump > 0.3) {
        nf('NOT_TAGGED', 'Risk-factor comparison (Item 1A, this 10-K against last year’s)', `not comparable: ${Math.min(nPrior, nCur) < 5 ? `only ${Math.min(nPrior, nCur)} headings could be identified in one of the two filings` : `${rh.added.length} added and ${rh.removed.length} removed of about ${Math.max(nPrior, nCur)} headings, which points to a change of layout rather than of content`}`, 'NOT_COMPARABLE');
        return;
      }
      P(B('Risk-factor headings, Item 1A: '), t(`${rh.same_count} unchanged, ${rh.modified.length} reworded, ${rh.added.length} added, ${rh.removed.length} removed (${nPrior} headings in `), LKr(y.prior), t(`, ${nCur} in `), LKr(y.current), t('). Order is not compared; no judgement is made on any change.'));
      const cap = quick ? 2 : 5, q = x => QT(shorten(x, quick ? 170 : 260));
      const more = (a) => (a.length > cap ? [t(` (+${a.length - cap} more in the filing)`, { c: 'muted' })] : []);
      if (rh.added.length) { P(B('Added: ')); blocks.push({ k: 'ul', small: true, items: [...rh.added.slice(0, cap).map(x => [t(q(x))]), ...(rh.added.length > cap ? [more(rh.added)] : [])] }); }
      if (rh.removed.length) { P(B('Removed: ')); blocks.push({ k: 'ul', small: true, items: [...rh.removed.slice(0, cap).map(x => [t(q(x))]), ...(rh.removed.length > cap ? [more(rh.removed)] : [])] }); }
      if (rh.modified.length) { P(B('Reworded (prior, then current): ')); blocks.push({ k: 'ul', small: true, items: [...rh.modified.slice(0, quick ? 1 : 2).map(m2 => [t(q(m2.prior) + ' → ' + q(m2.now))]), ...(rh.modified.length > (quick ? 1 : 2) ? [[t(`(+${rh.modified.length - (quick ? 1 : 2)} more reworded headings in the filing)`, { c: 'muted' })]] : [])] }); }
    }, { url: (rk && rk.filing_yoy && rk.filing_yoy.current && rk.filing_yoy.current.url) || (srcOfForm('10-K', 'Item 1A and Item 8').url), title: 'Current 10-K (and the prior 10-K) · Item 1A Risk Factors, Item 8' });
  }
  const LKr = c => t(`${c.form} filed ${c.filed}`, { l: c.url, c: 'link' });

  function secGuidance() {
    const g = fil && fil.guidance_vs_actual;
    as('F', () => {
      H2('Guidance versus actual [F]');
      if (!g || !g.available) { nf('NOT_DISCLOSED', 'Guidance versus actual (not given)', (g && g.reason) || 'no earnings release before the last fiscal year-end could be read', 'NOT_DISCLOSED'); return; }
      if (!g.items.length) { nf('NOT_DISCLOSED', 'Guidance versus actual (not given)', g.reason, 'NOT_DISCLOSED'); return; }
      const cap = quick ? 3 : 5, items = g.items.slice(0, cap);
      P(MUT(`Guidance: the company’s own sentences from its last earnings release before FY${g.fy} closed (${g.fy_end}), `), t(`8-K filed ${g.guidance_release.filed}`, { l: g.guidance_release.url, c: 'link' }), MUT('. Actuals: only for GAAP revenue and GAAP diluted EPS, from the '), t('FY' + g.fy + ' 10-K', { l: cellUrl(fin.years[0] && (fin.years[0].revenue || fin.years[0].eps)) || accnUrl(g.actual_source ? g.actual_source.accn : ''), c: 'link' }), MUT('. Anything else is left as not given; nothing is inferred.'));
      const rel = (it) => {
        if (!it.measure) return { t: 'not given: ' + (g.results_release ? 'the company’s own figure is in its results release' : it.not_compared_reason), c: 'muted' };
        if (!it.actual) return { t: 'not given: ' + it.not_compared_reason, c: 'muted' };
        const a = it.actual.v, fmt = it.measure === 'revenue' ? v => F.usdm(v / 1e6) : v => F.px(v), d = a - (it.point ? it.low : a < it.low ? it.low : it.high);
        return [t(`${fmt(a)} – ${it.relation}${it.relation === 'within' || it.relation === 'equal' ? '' : (it.point ? ' the figure by ' : ' the range by ') + fmt(Math.abs(d))}`)];
      };
      const sr = { url: g.guidance_release.url, title: `8-K filed ${g.guidance_release.filed} (accession ${g.guidance_release.accn}) · earnings release, guidance` };
      blocks.push({ k: 'table', small: true, cols: [{ w: 5 }, { w: 3 }], head: ['Guidance, quoted', `Actual FY${g.fy} and result`], rows: items.map(it => [[t(QT(shorten(it.quote, quick ? 220 : 340)))], rel(it)]), rowSrc: items.map(() => sr) });
      if (g.results_release) P(MUT('Results release for the year: '), t(`8-K filed ${g.results_release.filed}`, { l: g.results_release.url, c: 'link' }), MUT('. Result = actual less the guided figure or range limit, arithmetic only.'));
    }, { url: g && g.available ? g.guidance_release.url : (srcOfForm('8-K', 'earnings release').url), title: 'Earnings release (8-K Item 2.02) before the last fiscal year-end' });
  }

  function secShareholderYield() {
    const y = memo.shareholder_yield;
    as('F', () => {
      setSrc('k10_cash');
      H2('Shareholder yield, FCF yield and FCF conversion [F]');
      if (!y || !y.available) { nf(fin.financial ? 'NOT_APPLICABLE_SECTOR' : 'NOT_TAGGED', 'Shareholder yield', (y && y.reason) || 'market cap or the cash-flow items needed are not available'); return; }
      const rows = y.rows.slice().reverse();
      const mm = v => F.m0(v / 1e6), c = (v, f) => (v == null ? { t: 'not set', c: 'muted' } : f(v));
      blocks.push({ k: 'table', small: true, cols: [{ w: 3 }, ...rows.map(() => ({ w: 1, a: 'r' }))], head: ['USD m unless stated', ...rows.map(r => 'FY' + r.fy)], rows: [
        [TERMS.dividends, ...rows.map(r => c(r.dividends, mm))],
        [TERMS.net_repurchases + (rows.some(r => r.repurchases != null && !r.issuance_tagged) ? ' (gross where the issuer does not tag share issuance)' : ''), ...rows.map(r => c(r.net_repurchases, mm))],
        [TERMS.debt_change, ...rows.map(r => c(r.debt_change, mm))],
        [{ t: 'Dividends + net repurchases + change in total debt', b: true }, ...rows.map(r => c(r.total, mm))],
        [{ t: 'Shareholder yield', b: true }, ...rows.map(r => (r.yield != null ? { t: F.pct(r.yield, 2), b: true } : { t: 'not set: ' + ((r.missing || ['an input']).join(', ')) + ' not tagged', c: 'muted' }))],
        ['FCF yield (FCF / market cap)', ...rows.map(r => c(r.fcf_yield, v => F.pct(v, 2)))],
        ['FCF conversion (FCF / net income)', ...rows.map(r => c(r.fcf_conversion, v => F.mult(v, 2)))],
      ] });
      P(MUT(`${y.formula}; market cap ${F.usdm(y.market_cap / 1e6)} (today's price from the secondary feed x cover-page shares) for every year. ` + y.notes.join(' ')));
    });
  }

  // ---------- Decision numbers (FCF, payouts, dividends, buybacks, shares, net debt, ROIC vs cost of capital)
  // part: 'cash' = decision numbers, trends, three-year projection and cases (F3); 'val' = business translation, outcome grid, reverse DCF (F5); none = all (classic layouts)
  function secDecision(part) {
    const d = memo.decision;
    const wantCash = !part || part === 'cash', wantVal = !part || part === 'val';
    if (wantCash && d && d.rows.length) decisionNumbers(d);
    else if (wantCash && part) nf('NOT_TAGGED', 'Free cash flow, dividends, buybacks and ROIC table', 'the cash-flow statement items needed (operating cash flow, capital expenditure, dividends, repurchases) could not be read from the filings' + (fin.financial ? '; for a financial company these measures do not apply the same way' : ''), fin.financial ? 'NOT_APPLICABLE_SECTOR' : null);
    if (wantCash) projectionAndCases();
    if (wantVal) outcomesAndTranslation();
  }

  function decisionNumbers(d) {
    setSrc('k10_cash');
    const rows = d.rows.slice(0, quick ? 3 : 5).slice().reverse();
    const f = (r, k, fmt) => (r[k] ? fmt(r[k].v) : { t: 'n/a', c: 'muted' });
    const m0 = v => F.m0(v / 1e6), pc = v => F.pct(v, 1);
    H2('Decision numbers (reported items [F]; the ROIC spread uses the WACC you set, if any [E])');
    basis = 'F';
    const cols = [{ w: 2.4 }, ...rows.map(() => ({ w: 1, a: 'r' }))];
    blocks.push({ k: 'table', small: true, cols, tags: ['F', 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'F', 'E'], head: ['USD m unless stated', ...rows.map(r => 'FY' + r.fy)], rows: [
      ['Free cash flow (OCF - capex)', ...rows.map(r => f(r, 'fcf', m0))],
      ['Dividends paid', ...rows.map(r => f(r, 'dividends', m0))],
      ['Share repurchases', ...rows.map(r => f(r, 'buybacks', m0))],
      ['Payout ratio - earnings', ...rows.map(r => f(r, 'payout_earnings', pc))],
      ['Payout ratio - free cash flow', ...rows.map(r => f(r, 'payout_fcf', pc))],
      ['(Dividends + buybacks) / FCF', ...rows.map(r => f(r, 'shareholder_return_fcf', pc))],
      ['Dividends per share (reported; "derived" only where the issuer does not tag it)', ...rows.map(r => (r.dps ? F.px(r.dps.v) : r.dps_derived ? F.px(r.dps_derived.v) + ' (derived)' : { t: 'n/a', c: 'muted' }))],
      ['Diluted shares (m)', ...rows.map(r => f(r, 'diluted_shares', v => F.n1(v / 1e6)))],
      ['Net debt (debt - cash & ST inv.)', ...rows.map(r => f(r, 'net_debt', m0))],
      ['ROIC', ...rows.map(r => f(r, 'roic', pc))],
      ['ROIC - cost of capital', ...rows.map(r => (r.roic_spread ? F.pctS(r.roic_spread.v, 1) : { t: 'not set', c: 'muted' }))],
    ] });
    const tr = d.trends, bits = [];
    if (tr.share_count) bits.push(`diluted share count ${F.pctS(tr.share_count.pct)} FY${tr.share_count.from_fy}-FY${tr.share_count.to_fy}`);
    if (tr.net_debt) bits.push(`net debt changed ${F.usdm(tr.net_debt.change / 1e6)} FY${tr.net_debt.from_fy}-FY${tr.net_debt.to_fy}`);
    if (tr.dividend_growth) bits.push(`total dividends paid grew ${F.pct(tr.dividend_growth.cagr)} a year FY${tr.dividend_growth.from_fy}-FY${tr.dividend_growth.to_fy}`);
    if (bits.length) P(t('Trends: ' + bits.join('; ') + '.'));
    const c = d.cost_of_capital;
    P(MUT('Formulas: free cash flow = operating cash flow - capital expenditure; payout = dividends paid / net income (or / FCF); ROIC = operating income x (1 - tax rate) / (shareholders\' equity + debt - cash), tax rate = tax expense / pre-tax income clamped to 0-35%; ROIC spread = ROIC - cost of capital; net debt = total debt - cash and short-term investments.'));
    P(MUT(`Cost of capital used for the ROIC spread: ${c ? F.pct(c.value) + ' (' + c.basis.toUpperCase() + ')' : 'not set - enter a WACC in the assumptions and the spread appears'}. ${c ? c.note : ''} ${d.note}`));
  }

  function projectionAndCases() {
    const p = memo.projection;
    if (p && p.available) {
      H2('Three-year cash-flow projection (your base-case growth; the filed LTM FCF margin unless you set one) [E]');
      blocks.push({ k: 'table', small: true, cols: [{ w: 2 }, ...p.rows.map(() => ({ w: 1, a: 'r' }))], head: ['USD m', ...p.rows.map(r => 'Year ' + r.t)], rows: [
        ['Growth' , ...p.rows.map(r => F.pct(r.growth) + (r.growthBasis === 'user' ? ' (you)' : ' (your base case)'))],
        ['Revenue', ...p.rows.map(r => F.m0(r.revenue / 1e6))],
        ['FCF margin', ...p.rows.map(r => F.pct(r.margin) + (r.marginBasis === 'user' ? ' (you)' : ' (filed LTM)'))],
        ['Free cash flow', ...p.rows.map(r => F.m0(r.fcf / 1e6))],
      ] });
      P(MUT(p.note + ` Cumulative 3-year FCF ${F.usdm(p.cumulativeFcf / 1e6)}. Edit growth/margin per year in the web app or pass assumptions.projection.`));
    } else if (p) nf(/not set|you set|your |input/i.test(p.reason || '') ? 'NOT_SET' : 'DATA_LAG', 'Three-year cash-flow projection', p.reason);
    const cs = memo.cases;
    if (cs && cs.available) {
      H2('Three cases, years 1-3, and dividend cover [E]');
      const yrs = [1, 2, 3];
      const rows = [];
      for (const k of (cs.done || ['bear', 'base', 'bull'])) {
        const c = cs.cases[k];
        rows.push([{ t: `${c.name}${c.prob != null ? ' (' + F.pct(c.prob, 0) + ')' : ''} - your inputs`, b: true }, ...yrs.map(() => '')]);
        rows.push(['  Revenue', ...c.rows.map(r => F.m0(r.revenue / 1e6))]);
        rows.push(['  Free cash flow', ...c.rows.map(r => F.m0(r.fcf / 1e6))]);
        rows.push(['  FCF / dividends', ...c.rows.map(r => (r.dividend_cover != null ? r.dividend_cover.toFixed(2) + 'x' : 'n/a'))]);
      }
      blocks.push({ k: 'table', small: true, cols: [{ w: 2.4 }, ...yrs.map(() => ({ w: 1, a: 'r' }))], head: ['USD m', ...yrs.map(y => 'Year ' + y)], rows });
      P(MUT(`Dividends and buybacks are held flat at the latest fiscal year (${cs.held_flat.dividends != null ? F.usdm(cs.held_flat.dividends / 1e6) : 'n/a'} dividends, ${cs.held_flat.buybacks != null ? F.usdm(cs.held_flat.buybacks / 1e6) : 'n/a'} buybacks): a stated assumption, not a forecast of what the board will do. Case inputs are the valuation assumptions (placeholders unless you set them).`));
      P(t('Dividend sustainability: ' + cs.sustainability.map(x => `${x.case} - ${x.text}`).join('; ') + '.'));
    }
    else if (cs) nf('NOT_TAGGED', 'Three cases and dividend cover', cs.reason || 'the revenue or free-cash-flow base needed for the cases is not available');
  }

  function outcomesAndTranslation() {
    const r = memo.reverse_summary;
    const bt = memo.business_translation;
    if (bt && bt.available) { H2('What would have to happen in the business [E]'); for (const ln of bt.lines) P(t(ln)); }
    const ot = memo.outcome_table;
    if (ot && ot.available) {
      H2('Which assumptions lead to which outcome [E]');
      const head = ['Base growth yrs 1-5 \\ year-10 FCF margin', ...ot.margins.map(m => F.pct(ot.current_margin + (m - ot.base_margin_delta), 1))];
      const rows2 = ot.grid.map((row, i) => [{ t: F.pct(ot.growths[i], 1), b: true }, ...row.map(c => ({ t: `${F.px(c.value)} (${F.pctS(c.vs_price, 0)})`, c: c.band === 'above' ? 'green' : c.band === 'below' ? 'red' : undefined }))]);
      blocks.push({ k: 'table', small: true, cols: [{ w: 2 }, ...ot.margins.map(() => ({ w: 1.2, a: 'r' }))], head, rows: rows2 });
      P(MUT(`Cells show DCF value per share and its difference from the ${F.px(ot.price)} price at WACC ${F.pct(ot.wacc)} and terminal growth ${F.pct(ot.terminal_growth)} (your inputs).${ot.threshold != null ? ` Green: at least ${F.pct(ot.threshold, 0)} above the price; red: at least ${F.pct(ot.threshold, 0)} below; no colour: within the band.` : ' No colour bands: the label threshold is not set.'} These describe assumptions, not a rating of the stock.`));
      P(t('Growth needed to justify the price, by year-10 FCF margin: ' + ot.required_growth_by_margin.map(x => `${F.pct(x.margin_year10, 1)} margin -> ${x.growth_for_price != null ? F.pct(x.growth_for_price, 1) : 'outside -50%..+100%'}`).join('; ') + '.'));
    }
    if (!(bt && bt.available) && !(ot && ot.available) && !(r && r.available)) nf(/financial company|not meaningful/i.test((memo.model && memo.model.reason) || '') ? 'NOT_APPLICABLE_SECTOR' : 'NOT_SET', 'Assumption-to-outcome grid and what must happen in the business', (memo.model && memo.model.reason) || (ot && ot.reason) || 'the DCF base inputs (revenue, free cash flow, shares) are not available');
  }

  // ---------- Latest quarter (newest earnings release)
  function secLatestQuarter() {
    const q = memo.latest_quarter;
    if (!q) {
      const er = fil && fil.latest_quarter_error;
      if (er && er.code === 'FETCH_FAILED') nf('FETCH_FAILED', 'Latest earnings release', er.reason);
      else nf('NOT_DISCLOSED', 'Latest earnings release', 'no 8-K with Item 2.02 (results of operations) appears in the recent EDGAR filings list, so there is no release to read; the latest 10-Q is the newest quarter shown');
      return;
    }
    const rp = q.release_parse || {};
    const relLink = { text: 'Open the 8-K release', url: (rp.url || (q.source && q.source.url)) };
    if (q.banner) blocks.push({ k: 'box', title: 'NEWER RESULTS AVAILABLE', rows: [[t(q.banner)]] });
    else if (q.same_quarter_as_10q && fil && fil.latest_10q) {
      const k10q = fil.latest_10q;
      blocks.push({ k: 'box', title: 'THE 10-Q HAS SUPERSEDED THIS RELEASE', rows: [[t(`The 10-Q for the quarter ended ${k10q.period} was filed on ${k10q.filed} and supersedes the earnings release (8-K filed ${q.source && q.source.filed}). Figures in this memo's tables come from the 10-Q; the release is quoted for what the company said on the day (GAAP against adjusted figures, guidance). `), t('10-Q', { l: k10q.url, c: 'link' })]] });
    }
    const hasRows = (q.vs_prior_year || []).length || (q.vs_last_quarter || []).length;
    if (!hasRows) {
      nf('LAYOUT_NOT_RECOGNIZED', 'Latest quarter results', 'earnings release layout not recognized: ' + (rp.suppressed_reason ? rp.suppressed_reason : 'the sales, net income and EPS rows could not be read from the release tables') + '; no quarter figures are shown rather than guessed', null, relLink);
      return;
    }
    H2(`Latest quarter: ${q.quarter_label || 'newest earnings release'} [F]`);
    const fmtV = (r, v) => (r.key === 'eps' ? F.px(v) : F.usdm(v / 1e6));
    const lq = new Map((q.vs_last_quarter || []).map(r => [r.key, r]));
    const rows = (q.vs_prior_year || []).map(r => { const l = lq.get(r.key); return [r.label, fmtV(r, r.current), fmtV(r, r.prior), r.change_pct_reported != null ? F.pctS(r.change_pct_reported / 100, 1) : F.pctS(r.change_pct_computed, 1), l ? fmtV(r, l.previous) : 'n/a', l ? F.pctS(l.change_pct, 1) : 'n/a', r.xbrl_check ? r.xbrl_check.status : 'n/a']; });
    blocks.push({ k: 'table', small: true, cols: [{ w: 1.8 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: .9, a: 'r' }, { w: 1, a: 'r' }, { w: .9, a: 'r' }, { w: .9, a: 'r' }], head: ['', 'This quarter', (q.vs_prior_year || []).some(r => r.prior_is) ? 'Prior column (previous qtr)' : 'Year-ago qtr', (q.vs_prior_year || []).some(r => r.prior_is) ? 'Change' : 'YoY', 'Last quarter (10-Q)', 'vs last qtr', 'Prior-column check'], rows });
    // once the 10-Q for the same quarter is filed, this table is the release as filed (each row was checked against that 10-Q, column "XBRL check"); the
    // memo's other tables, LTM figures and ratios use the 10-Q. Before the 10-Q, the release figures are company-reported and not yet audited.
    const superseded = q.same_quarter_as_10q && fil && fil.latest_10q;
    P(MUT((superseded ? `This table is the earnings release as filed, each row checked against the 10-Q filed ${fil.latest_10q.filed}; the memo's other tables, LTM figures and ratios use that 10-Q. Sequential change compares the release with the 10-Q quarter before it.` : q.note.replace(/ Net income unit corrected from the stated scale to (millions|billions|thousands)[^.]*\./, ' The release states no unit next to the net income row; its unit was set from the sales row and confirmed against the 10-Q XBRL for the year-ago quarter.')) + (q.source && q.source.accn ? ` Source: 8-K ${q.source.accn} filed ${q.source.filed}.` : '')));
    const cur = (q.vs_prior_year || []).filter(r => r.current_check);
    if (q.same_quarter_as_10q && cur.length && cur.every(r => r.current_check.status === 'MATCH')) P(MUT('The release figures for the quarter agree with the 10-Q XBRL for the same quarter (' + cur.map(r => r.label.toLowerCase()).join(', ') + ').'));
    const mism = (q.vs_prior_year || []).filter(r => (r.xbrl_check && r.xbrl_check.status === 'MISMATCH') || (r.current_check && r.current_check.status === 'MISMATCH'));
    if (mism.length) P(t('Cross-check failed: ' + mism.map(r => r.label.toLowerCase()).join(' and ') + ' in the release does not match the 10-Q XBRL. Treat the figures above as unverified: the release row read may be a segment or a different measure.', { c: 'red' }));
    const dt = q.detail;
    if (!dt) return;
    const isEps = r => /EPS/.test(r.metric);
    const fm = (r, v) => (v == null ? 'n/a' : isEps(r) ? F.px(v) : '$' + Math.round(v).toLocaleString('en-US') + 'M');
    if (q.reported_vs_adjusted && q.reported_vs_adjusted.length) {
      H2('Reported vs adjusted, and why [F]');
      blocks.push({ k: 'table', small: true, cols: [{ w: 1.6 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }], head: ['', 'Reported (GAAP)', 'Adjusted (company non-GAAP)', 'Gap'], rows: q.reported_vs_adjusted.map(r => [r.metric, fm(r, r.reported), fm(r, r.adjusted), fm(r, r.gap)]) });
      const rc = dt.reconciliation;
      if (rc) {
        blocks.push({ k: 'table', small: true, cols: [{ w: 3 }, { w: 1, a: 'r' }], head: ['Company reconciliation of net earnings (as printed)', 'This quarter'], rows: [[rc.start.label, F.n0(rc.start.value)], ...rc.items.map(i => ['  ' + i.label, F.n0(i.value)]), [{ t: rc.end.label, b: true }, { t: F.n0(rc.end.value), b: true }]] });
        P(MUT(`Items add to ${F.n0(rc.check.sum_of_items)}; ${rc.check.ok ? 'reported + items = adjusted, as printed' : 'DOES NOT reconcile (difference ' + rc.check.difference + ') - check the release'}. Adjusted measures are the company's own non-GAAP definitions.`));
      } else nf('NOT_DISCLOSED', 'GAAP-to-adjusted reconciliation', 'the release exhibits read here do not contain the company\'s reconciliation table', null, relLink);
    } else nf('NOT_DISCLOSED', 'Reported vs adjusted figures', 'no adjusted (non-GAAP) figures could be read from the release exhibits; the company may report GAAP only, or this table layout is not recognized', null, relLink);
    const gr = (dt.growth || []).filter(x => x.current != null && x.pct_reported != null);
    if (!gr.length) nf('NOT_DISCLOSED', 'Reported vs operational (constant-currency) growth', 'no table with reported and operational growth columns was found in the release exhibits', null, relLink);
    if (gr.length) {
      H2('Growth: reported vs operational (constant currency) [F]');
      blocks.push({ k: 'table', small: true, cols: [{ w: 2.4 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }], head: ['', 'This quarter', 'Reported', 'Operational', 'Currency effect'], rows: gr.slice(0, 14).map(x => [x.label + (x.group ? ' [table ' + x.group + ']' : ''), F.m0(x.current), (x.pct_reported >= 0 ? '+' : '') + x.pct_reported + '%', x.pct_operational != null ? (x.pct_operational >= 0 ? '+' : '') + x.pct_operational + '%' : 'n/a', x.currency_effect_pp != null ? (x.currency_effect_pp >= 0 ? '+' : '') + x.currency_effect_pp + ' pp' : 'n/a']) });
    }
    const g = dt.guidance;
    if (g && (g.tables.length || g.row_changes.length || g.statements.length)) {
      H2('Guidance changes (quoted from the release) [F]');
      if (g.tables.length) { const rg = x => `${x.low === x.high ? x.low : x.low + '–' + x.high}${x.unit === '%' ? '%' : x.unit || ''}`; blocks.push({ k: 'table', small: true, cols: [{ w: 2.6 }, { w: 1.4, a: 'r' }, { w: 1.4, a: 'r' }, { w: .9, a: 'r' }], head: ['Metric', `Previous (${g.tables[0].previous_vintage})`, `New (${g.tables[0].new_vintage})`, 'Change'], rows: g.tables.map(x => [x.metric, rg(x.previous), rg(x.new), { t: x.change, b: true }]) }); }
      for (const rc2 of g.row_changes) P(t(`${rc2.previous_label} -> ${rc2.new_label}: ${rc2.deltas.map((d, i) => (d != null ? (d >= 0 ? '+' : '') + Math.round(d * 100) / 100 : null)).filter(x => x != null).join(', ')}`));
      for (const st of g.statements) P(t(QT(require('./guidance').tidy(st.quote))), MUT(` [${st.class}]`));
      for (const why of (g.not_parsed || [])) P(MUT('Guidance not parsed: ' + why + '; the release link has the original.'));
      if (q.outlook) P(B('Does it change the outlook? '), t(q.outlook.text), MUT(' Rule-based reading of the release\'s own guidance wording and tables; it is not a view on the stock.'));
    } else if (g && g.not_parsed && g.not_parsed.length) nf('NOT_PARSED', 'Guidance', 'not parsed: ' + g.not_parsed.join('; ') + '. The release link has the original wording', null, relLink);
    else nf('NOT_DISCLOSED', 'Guidance', 'no guidance table or guidance wording was found in the release exhibits read', null, relLink);
  }

  function secManagement() {
    if (quick && mg && mg.insiders) {
      P(t(`Form 4 filings in the last ${mg.insiders.window_days} days: ${mg.insiders.form4_filings_in_window}`), FACT, MUT(' (counts only in quick mode). CEO/CFO tenure, pay and board: not extracted; '), mg.proxy ? LK('DEF 14A', mg.proxy.url) : t('no DEF 14A found'), t('.'));
    } else if (mg && mg.insiders) {
      const ia = mg.insiders;
      const rows = [['Form 4 filings, last ' + ia.window_days + ' days', String(ia.form4_filings_in_window), ia.latest_filed ? 'latest filed ' + ia.latest_filed : '']];
      if (ia.parsed) {
        const p = ia.parsed;
        const of = p.filings_parsed != null && p.filings_parsed < ia.form4_filings_in_window ? ` (in the ${p.filings_parsed} most recent of the ${ia.form4_filings_in_window} filings; the rest not read)` : '';
        rows.push(['Open-market buys (code P)' + of, `${p.open_market_buys.n} txns`, `${F.n0(p.open_market_buys.shares)} shares${p.open_market_buys.usd ? ', ~' + F.usdm(p.open_market_buys.usd / 1e6) : ''}`]);
        rows.push(['Open-market sells (code S)' + of, `${p.open_market_sells.n} txns`, `${F.n0(p.open_market_sells.shares)} shares${p.open_market_sells.usd ? ', ~' + F.usdm(p.open_market_sells.usd / 1e6) : ''}`]);
        rows.push(['Tax withholding (F) / awards (A)', `${p.tax_withholding_F.n} / ${p.awards_A.n}`, 'non-discretionary; excluded from buy/sell view']);
      }
      blocks.push({ k: 'table', cols: [{ w: 2.5 }, { w: 1.2, a: 'r' }, { w: 3 }], head: ['Insider activity (Form 4) [F]', 'Count', 'Detail'], rows });
      if (ia.parsed) P(MUT(ia.parsed.sample_note + ' Source: EDGAR Form 4 XML. '), LK('Latest Form 4 index', ia.links.latest));
      else P(MUT('Counts only (quick mode); direction and size not parsed.'));
      if (!quick && ia.officers && ia.officers.length) P(B('Officers and board members seen in the sample: '), t(ia.officers.map(o => `${o.name} (${o.title === 'Director' ? 'Board member' : o.title})`).join('; ')), FACT);
    } else P(t('Insider (Form 4) data: not found.', { c: 'red' }));
    if (!quick && mg && mg.capital_allocation && mg.capital_allocation.some(r => r.buybacks || r.dividends || r.acquisitions)) {
      const ca = mg.capital_allocation.slice(0, 5).reverse();
      const g = (r, k) => (r[k] ? F.m0(r[k].v / 1e6) : 'n/a');
      blocks.push({ k: 'table', cols: [{ w: 2.4 }, ...ca.map(() => ({ w: 1, a: 'r' }))], head: ['Capital allocation (USD m) [F]', ...ca.map(r => 'FY' + r.fy)], rows: [['Share repurchases', ...ca.map(r => g(r, 'buybacks'))], ['Dividends paid', ...ca.map(r => g(r, 'dividends'))], ['Acquisitions (net of cash)', ...ca.map(r => g(r, 'acquisitions'))], ['Capex', ...ca.map(r => g(r, 'capex'))], ['Share-based comp.', ...ca.map(r => g(r, 'sbc'))]] });
      if (mg.share_count_change) P(MUT(`Diluted weighted-average share count changed ${F.pctS(mg.share_count_change.pct)} from FY${mg.share_count_change.from_fy} to FY${mg.share_count_change.to_fy}.`));
    }
    if (!quick) P(t('CEO/CFO tenure, compensation, board composition and related-party items: ', { b: true }), t('not extracted from EDGAR in this version. '), mg && mg.proxy ? LK('Latest proxy statement (DEF 14A, filed ' + mg.proxy.filed + ')', mg.proxy.url) : t('No DEF 14A found.'));
    prompt('Management quality, incentives alignment and governance concerns (opinion).');
  }

  // ---------- Patents, loss of exclusivity and the products they touch (10-K sentences, verbatim; revenue from the filing's product table)
  function secPatents() {
    const pt = moat && moat.drivers && moat.drivers.patents;
    H2('Patents, loss of exclusivity and the products they touch (10-K, verbatim) [F]');
    if (!pt) { nf(fin.financial ? 'NOT_APPLICABLE_SECTOR' : 'NOT_TAGGED', 'Patent and loss-of-exclusivity passages', 'the 10-K text or the product table could not be read for this company'); prompt('Replacement revenue for any product that loses exclusivity, and the company\'s competitive position (judgement).'); return; }
    if (!pt.passages.length) { nf('NOT_DISCLOSED', 'Patent and loss-of-exclusivity passages', 'no sentence in Item 1, Item 1A or Item 7 of the 10-K combines patents or exclusivity with an expiry, challenge, competition or loss'); prompt('Replacement revenue for any product that loses exclusivity, and the company\'s competitive position (judgement).'); return; }
    const fy = pt.fy_end ? 'FY' + String(pt.fy_end).slice(0, 4) : 'Fiscal-year';
    if (pt.products.length) {
      const rows = pt.products.map(p => [p.label + (p.generic_name ? ` (${p.generic_name})` : ''), p.current != null ? F.m0(p.current / 1e6) : { t: 'not listed separately in the product table', c: 'muted' }, p.prior != null ? F.m0(p.prior / 1e6) : { t: 'n/a', c: 'muted' }, p.growth != null ? F.pctS(p.growth, 1) : { t: 'n/a', c: 'muted' }, p.expiry_stated ? { t: p.expiry_years.join(' / ') + ' (quoted below)' } : { t: 'not found in filings: the 10-K sentences naming it give no date', c: 'muted' }]);
      for (const p of (pt.top_unnamed || []).slice(0, quick ? 3 : 5)) rows.push([p.label, F.m0(p.current / 1e6), p.prior != null ? F.m0(p.prior / 1e6) : { t: 'n/a', c: 'muted' }, p.growth != null ? F.pctS(p.growth, 1) : { t: 'n/a', c: 'muted' }, { t: 'not found in filings: no 10-K sentence on exclusivity, patents or biosimilars names it', c: 'muted' }]);
      blocks.push({ k: 'table', small: true, cols: [{ w: 2.6 }, { w: 1.3, a: 'r' }, { w: 1.3, a: 'r' }, { w: .9, a: 'r' }, { w: 2, a: 'r' }], head: ['Product named in the passages', `${fy} revenue, USD m`, 'Prior year', 'Growth', 'Expiry year stated'], rows });
      P(MUT('Only sentences about loss of exclusivity, patent expiry, biosimilar or generic competition and challenges to patents are quoted; each shows the product it concerns, or "Company-wide" when it names none. A sentence that does not name its subject is shown with the sentence before it, or left out. Products are listed when the 10-K names them in such a passage, plus the largest products by revenue that no such passage names (so a top product is never left out). "Not listed separately" = the product is named in the text but has no line of its own in the filing\'s product table (it sits in an "other" line). Revenue is the filing\'s own product table (inline XBRL). An expiry year is shown only when the same sentence states one; "not found in filings" means no 10-K sentence that names the product gives a date.'));
    } else P(MUT('No product from the filing\'s product table is named in the patent and exclusivity passages below.'));
    for (const sec of pt.searched) {
      const q = pt.passages.filter(x => x.section === sec).slice(0, quick ? 3 : 6);
      if (!q.length) continue;
      P(B(sec + ' - the company\'s own words:'));
      blocks.push({ k: 'ul', small: true, items: q.map(x => [...(x.products_named && x.products_named.length ? [B(x.products_named.slice(0, 3).join(', ') + ': ')] : [B('Company-wide: ')]), ...(x.context ? [t(QT(x.context) + ' ', { c: 'muted' })] : []), t(QT(x.sentence))]), srcs: q.map(() => (sec.startsWith('Item 1A') ? SRCKEY.k10_risk : sec.startsWith('Item 1.') ? SRCKEY.k10_biz : SRCKEY.k10_mdna)()) });
    }
    const missing = pt.searched.filter(sec => !pt.passages.some(x => x.section === sec));
    if (missing.length) P(MUT('No such sentence found in: ' + missing.join('; ') + '.'));
    P(MUT('Competition and pipeline passages are quoted verbatim, with the Item and heading they sit under, in the growth-drivers section.'));
    prompt('Replacement revenue: which products and launches offset the loss of exclusivity quoted above, and how large and how soon (judgement; the filing\'s product table gives the starting revenue).');
    prompt('Competitive position of the products at risk (judgement).');
  }

  function secRisks() {
    if (rk && rk.headings.length) {
      blocks.push({ k: 'ul', items: rk.headings.map(h => [t(quick ? shorten(h.text, 105) : h.text)]), small: quick });
      if (!quick) P(MUT(`Verbatim bold risk-factor headings from Item 1A in the order the company lists them: the first ${rk.headings.length}${rk.headings_total > rk.headings.length ? ` of the ${rk.headings_total} identified (the rest are in the 10-K)` : ''}; order is not a severity ranking. `), cite(rk.source));
    } else P(t('Risk factor headings: not found' + (memo.gaps.find(g => /Risks:|risk-factor|Item 1A/i.test(g.text)) ? ' (see gaps)' : '') + '.', { c: 'red' }));
    const trig = rk ? rk.flags.filter(f => f.triggered) : [];
    if (quick && trig.length) P(B('Flags [E]: '), t(trig.map(f => f.text).join(' ')));
    if (!quick && rk && rk.flags.length) {
      blocks.push({ k: 'table', cols: [{ w: 2.4 }, { w: 1, a: 'r' }, { w: 2.5 }, { w: 1.2, a: 'c' }], head: ['Quantitative screen [E]', 'Value', 'Rule', 'Flag'], tags: rk.flags.map(() => 'E'), rows: rk.flags.map(f => [f.label, f.display, f.rule, f.triggered ? { t: 'FLAG', b: true, c: 'red' } : 'ok']) });
    }
    // YoY filing diff summary (deterministic; not a severity ranking)
    if (!quick && rk && rk.filing_yoy && rk.filing_yoy.ok) {
      const y = rk.filing_yoy, rh = y.risk_headings, ca = y.critical_accounting;
      P(B('YoY 10-K changes (prior FY vs current): '), MUT(`prior ${y.prior.period || y.prior.filed} → current ${y.current.period || y.current.filed}.`));
      P(MUT(`Item 1A headings: ${rh.same_count} unchanged, ${rh.modified.length} reworded, ${rh.added.length} new, ${rh.removed.length} removed (company order; not a severity ranking).`));
      if (rh.added.length) { P(B('New Item 1A headings vs prior 10-K:')); blocks.push({ k: 'ul', small: true, items: rh.added.slice(0, 6).map(x => [t(x)]) }); }
      if (rh.removed.length) { P(B('Removed Item 1A headings vs prior 10-K:')); blocks.push({ k: 'ul', small: true, items: rh.removed.slice(0, 6).map(x => [t(x)]) }); }
      if (ca && (ca.prior_found || ca.current_found)) {
        const ch = ca.headings;
        P(MUT(`Critical accounting / estimates sub-headings: ${ch.same_count} unchanged, ${ch.modified.length} reworded, ${ch.added.length} new, ${ch.removed.length} removed.`));
        if (ch.added.length) { P(B('New critical-accounting headings:')); blocks.push({ k: 'ul', small: true, items: ch.added.slice(0, 6).map(x => [t(x)]) }); }
        if (ch.removed.length) { P(B('Removed critical-accounting headings:')); blocks.push({ k: 'ul', small: true, items: ch.removed.slice(0, 6).map(x => [t(x)]) }); }
      } else if (ca && ca.reason) P(MUT('Critical accounting section: ' + ca.reason));
    } else if (!quick && rk && rk.filing_yoy && !rk.filing_yoy.ok) {
      P(MUT('YoY 10-K filing diff: not found — ' + (rk.filing_yoy.reason || 'unavailable') + '.'));
    }
    prompt('Risk register (probability x impact) and the one-sentence short thesis (opinion). The screens above are mechanical.');
  }

  function secCatalysts() {
    if (nw) {
      const rows = [];
      for (const e of nw.expected) rows.push([e.date, e.label, { t: 'Estimate: ' + String(e.basis || '').replace(/^\s*\[E\]\s*ESTIMATE:\s*/i, ''), c: 'muted' }]); // the tag column carries [E]; older memos carry the tag in the basis text too, stripped here
      for (const e of nw.filings_events.slice(0, quick ? 3 : 6)) rows.push([e.filed, { t: '8-K: ' + e.desc, l: e.url, c: 'link' }, 'filed event']); // the tag column carries [F]
      const tg = rows.map((r, i) => (i < nw.expected.length ? 'E' : 'F')); // an expected filing date is an estimate; a filed 8-K is a fact
      if (quick) blocks.push({ k: 'table', cols: [{ w: 1.2 }, { w: 3.6 }], head: ['Date', 'Event'], rows: rows.slice(0, 3).map(r => [r[0], r[1]]), tags: tg.slice(0, 3), small: true });
      else blocks.push({ k: 'table', cols: [{ w: 1.1 }, { w: 3.5 }, { w: 3 }], head: ['Date', 'Event', 'Basis'], rows, tags: tg, small: true });
      if (quick) { if (nw.expected.length) P(MUT('Next filing date is an ESTIMATE [E]; 8-K rows are filed events [F]. ' + (nw.news.length ? '' : 'News: not found.'))); }
      else if (nw.news.length) {
        P(B('News headlines '), MUT('(Google News RSS - headline only, not verified, not endorsed; open the link for the publisher article):'));
        blocks.push({ k: 'ul', small: true, items: nw.news.map(n => [LK(n.title, n.url), MUT(` - ${n.source || 'n/a'}, ${n.published || 'n/a'}`)]) });
      } else P(t('News headlines: not found' + (nw.news_reason ? ' (' + nw.news_reason + ')' : '') + '.', { c: 'red' }));
    } else P(t('Catalyst data: not found.', { c: 'red' }));
    prompt('Dated company events (earnings call, investor day, product launches, regulatory decisions) from the IR calendar.');
  }

  function secWNTB() {
    // the reverse-DCF sentence is printed in the summary, the story and section 8; here it is referred to, not repeated
    const bel = memo.beliefs.map(b => (/market implies|price implies/i.test(b.text) && tmpl.full ? { ...b, text: 'Growth at least in the range the share price implies (the reverse DCF in section 8 gives the range and the discount rates).' } : b));
    if (bel.length) blocks.push({ k: 'ul', items: bel.slice(0, quick ? 2 : 5).map(b => quick ? [t(b.text), EST] : [t(b.text), EST, MUT(' Test: ' + b.test)]) });
    else P(t('Not available.', { c: 'red' }));
  }

  function secGaps() {
    const v = memo.verification;
    P(B(`${memo.gaps.length} gap(s) / caveat(s) found; ${v.notfound} figure(s) not found; ${v.unverified} UNVERIFIED. `), MUT('Every null / not-found item is listed below and again on the verification page.'));
    const gapsShow = quick ? memo.gaps.slice(0, 2).map(g => ({ section: g.section, text: shorten(g.text, 110) })) : memo.gaps;
    const bySec = {};
    const plainGap = x => String(x).replace(/\s*-\s*SECTION_NOT_FOUND:\s*/g, ' - ').replace(/\s*-\s*ITEM_1_NOT_LOCATED:\s*/g, ' - ').replace(/\bSECTION_NOT_FOUND\b/g, 'no heading for it in Item 1').replace(/\bITEM_1_NOT_LOCATED\b/g, 'Item 1 not located'); // memos made before 0.7.0 carry the internal codes
    for (const g of gapsShow) (bySec[g.section] = bySec[g.section] || []).push(plainGap(g.text));
    blocks.push({ k: 'ul', small: true, items: Object.entries(bySec).map(([sec, a]) => [B(sec + ': '), t(a.join(' · '))]) });
    if (quick && memo.gaps.length > 2) P(MUT(`(${memo.gaps.length - 2} more in the verification appendix and in standard mode.)`));
    if (!quick) prompt('Questions for management / the company that the data above raises (e.g. margin changes, reverse-DCF gap vs history, peers choice).');
  }

  function secSources() {
    if (quick) {
      const q = memo.sources.filter(src => src.kind === 'sec' && ['10-K', '10-Q'].includes(src.form) && !src.peer).slice(0, 6);
      P(...q.flatMap(src => [LK(src.id, src.url), t(` ${src.form} ${src.asOf || ''} (filed ${src.filed || 'n/a'}, ${src.accn || ''}); `, { sz: .95 })]), MUT(`+${memo.sources.length - q.length} more (price feed, news, Form 4/8-K) in the verification appendix.`));
      if (!boutique) blocks.push({ k: 'cols', n: 1 }); // end 2-column layout (default only)
    }
    const srcRows = quick ? [] : memo.sources.filter(src => src.kind === 'sec' ? !['4'].includes(src.form) : true).slice(0, 60);
    if (!quick) blocks.push({ k: 'table', small: true, cols: [{ w: .5 }, { w: 1.3 }, { w: 1.1 }, { w: 1.1 }, { w: 2.2 }, { w: 3 }], head: ['ID', 'Document', 'Period / as-of', 'Filed', 'Accession / ref', 'Link'], rows: srcRows.map(src => [src.id, src.kind === 'sec' ? src.form : (src.form || 'feed'), src.asOf || '', src.filed || '', src.accn || (src.label || ''), { t: shorten(src.url, 70), l: src.url, c: 'link' }]) });
    if (!quick && memo.sources.length > srcRows.length) P(MUT(`${memo.sources.length - srcRows.length} further sources (Form 4 filings and 8-Ks are cited inline and on the verification page).`));
  }

  // ---------- Acquisition history (section 6): quoted / sourced facts only
  function secAcquisitions() {
    H2('Acquisition history, from the 10-K and 8-K Item 2.01 filings [F]');
    const aq = moat && moat.acquisitions;
    if (!aq) { nf((memo.failed_modules || []).includes('moat') ? 'FETCH_FAILED' : 'NOT_DISCLOSED', 'Acquisition history', 'the business module did not produce acquisition data for this memo'); return; }
    const hasAny = aq.deals.length || (aq.yearly && aq.yearly.payments) || aq.eightk.list.length;
    if (!hasAny) { nf('NOT_DISCLOSED', 'Acquisition history', 'none of the three sources has an entry: ' + aq.gaps.join('; ')); return; }
    const k10 = aq.source && aq.source.url ? { url: aq.source.url, title: `${aq.source.form} filed ${aq.source.filed} (accession ${aq.source.accn}) \u00b7 acquisitions note and cash-flow statement (inline XBRL)` } : null;
    const money = v => (v == null ? 'not reported' : F.usdm(v / 1e6));
    as('F', () => {
      if (aq.deals.length) {
        P(B('Acquisitions named in the 10-K\'s own business-combination facts'), MUT(' (amounts as reported for each acquired business; the basis column is the filing\'s element, and bases differ by deal (gross cash paid, net of cash acquired, total consideration), so the rows are not added together. "Not tagged" = the 10-K gives no consideration fact for that deal; total cash paid for acquisitions each year is in the cash-flow table below)'));
        blocks.push({ k: 'table', small: true, cols: [{ w: 2.6 }, { w: 1.1, a: 'r' }, { w: 1.7 }, { w: 1.1, a: 'r' }, { w: 1.1, a: 'r' }, { w: 1 }], head: ['Acquired business', 'Consideration', 'Basis', 'Goodwill', 'Intangibles', 'Date'],
          rows: aq.deals.slice(0, quick ? 4 : 8).map(d => [d.name, d.consideration && d.consideration.value != null ? money(d.consideration.value) : 'not tagged', (d.consideration && d.consideration.basis) || 'n/a', money(d.goodwill && d.goodwill.value), money(d.intangibles && d.intangibles.value), d.date || 'n/a']) });
      } else nf('NOT_TAGGED', 'Per-acquisition amounts', 'the 10-K inline XBRL has no facts on the business-acquisition axis');
      if (aq.yearly && aq.yearly.payments) {
        const y = aq.yearly;
        blocks.push({ k: 'table', small: true, cols: [{ w: 3 }, ...y.ends.map(() => ({ w: 1, a: 'r' }))], head: ['Cash flow, USD m', ...y.ends.map(e => 'Year to ' + e)],
          rows: [['Cash paid for acquisitions (' + y.payments.tag.replace(/^us-gaap:/, '') + ')', ...y.payments.values.map(v => (v == null ? 'n/a' : F.m0(v / 1e6)))], ...(y.goodwill ? [['Goodwill acquired (' + y.goodwill.tag.replace(/^us-gaap:/, '') + ')', ...y.goodwill.values.map(v => (v == null ? 'n/a' : F.m0(v / 1e6)))]] : [])] });
      } else nf('NOT_TAGGED', 'Yearly cash paid for acquisitions', 'no payments-for-acquisitions element in the 10-K cash-flow data');
    }, k10 || undefined);
    if (aq.eightk.list.length) {
      P(B('8-K Item 2.01 filings (completion of an acquisition or disposition), filing\'s own sentence quoted'), MUT(` window ${aq.eightk.from} to ${aq.eightk.to}${aq.eightk.index_truncated ? '; the recent-filings index does not reach further back' : ''}`));
      blocks.push({ k: 'ul', small: true, items: aq.eightk.list.map(it => [B(it.filed + ': '), t(it.sentence ? QT(it.sentence) : '(the completion wording was not found in the 8-K text read; open the filing)')]), srcs: aq.eightk.list.map(it => ({ url: it.url, title: `8-K filed ${it.filed} (accession ${it.accession}) \u00b7 Item 2.01` })), tags: aq.eightk.list.map(() => 'F') });
    } else nf('NOT_DISCLOSED', '8-K Item 2.01 filings', (aq.gaps.find(g => /8-K/.test(g)) || 'none in the filing index window'));
  }

  // Boutique-only: capital structure snapshot from balance sheet
  function secCapitalStructure() {
    const y0 = fin.years[0];
    if (!y0) { nf(fin.financial ? 'NOT_APPLICABLE_SECTOR' : 'NOT_TAGGED', 'Balance sheet', 'no balance-sheet items could be read from the filings'); return; }
    const b = y0.bal;
    const fmt = c => (c ? F.m0(c.v / 1e6) : 'n/a');
    const rows = [
      ['Cash & short-term investments', fmt(b.cash)],
      ['Total debt', fmt(b.debt)],
      ['Net debt (debt \u2212 cash)', (b.debt && b.cash) ? F.m0((b.debt.v - b.cash.v) / 1e6) : 'n/a'],
      ["Shareholders' equity", fmt(b.equity)],
      ['Total assets', fmt(b.assets)],
    ];
    const nd = (b.debt && b.cash) ? (b.debt.v - b.cash.v) / 1e6 : null;
    const ebitdaV = y0.ebitda ? y0.ebitda.v / 1e6 : null;
    if (nd != null && ebitdaV && ebitdaV > 0) rows.push(['Net debt / EBITDA (x)', F.n1(nd / ebitdaV)]);
    // reported XBRL balance-sheet items, and arithmetic on them (net debt, leverage): facts, not estimates
    blocks.push({ k: 'table', cols: [{ w: 2.8 }, { w: 1.2, a: 'r' }], tags: rows.map(() => 'F'), head: ['Balance sheet (FY' + y0.fy + ')', 'USD m'], rows });
    P(MUT('XBRL as reported. Debt = long-term + current portion; excludes operating leases. Net debt and the leverage ratio are arithmetic on the filed figures.'));
    prompt('Debt covenants, maturity schedule and key dates, revolver availability, off-balance-sheet obligations, credit rating.');
  }

  // ---------- Full layout: 13 fixed sections, each with its sources, tags and an explicit not-found state ----------
  const SRC = {
    '10-K': x => x.kind === 'sec' && x.form === '10-K' && !x.peer, '10-Q': x => x.kind === 'sec' && x.form === '10-Q' && !x.peer,
    '8-K': x => x.kind === 'sec' && x.form === '8-K' && !x.peer, 'DEF 14A': x => x.kind === 'sec' && x.form === 'DEF 14A',
    'Form 4': x => x.kind === 'sec' && x.form === '4', price: x => x.kind === 'secondary' && /PRICE/i.test(x.form || ''),
    FRED: x => x.kind === 'secondary' && /FRED/i.test(x.form || ''), news: x => x.kind === 'secondary' && /NEWS/i.test(x.form || ''),
    'peer 10-Q': x => x.kind === 'sec' && x.peer,
  };
  const srcLine = kinds => {
    const runs = [];
    for (const k of kinds) {
      const x = memo.sources.find(SRC[k]);
      if (x) runs.push(LK(`${x.id} ${k === 'peer 10-Q' ? 'peer 10-Q filings (see verification log)' : (x.form || k) + (x.filed ? ' filed ' + x.filed : '')}`, x.url), t('; '));
      else runs.push(t(`${k}: none found; `, { c: 'muted' }));
    }
    blocks.push({ k: 'p', secsrc: true, r: [t('Sources for this section: ', { c: 'muted', sz: 0.9 }), ...runs] });
  };
  const MODULE_OF = { opening: 'filings', business: 'moat', drivers: 'moat', quarter: 'filings', financial: 'financials', cash: 'financials', peers: 'valuation', valuation: 'valuation', moat: 'moat', management: 'management', risks: 'risks', catalysts: 'news', gaps: 'filings' };
  const sectionStatus = [];

  function secCoverage() {
    const cov = fin && fin.coverage;
    if (!cov || cov.error || !Array.isArray(cov.rows)) { nf('FETCH_FAILED', 'Coverage report', (cov && cov.error) || 'the coverage check did not run for this memo'); return; }
    H2('Coverage: every metric is found, derived, or not available with a reason [F]');
    // per-share amounts get a $ sign, share counts get none (they are numbers of shares, not money)
    const val = r => (r.value == null ? '-' : r.key.endsWith('eps') || r.key === 'dps' ? F.px(r.value) : r.key === 'dilShares' ? F.n0(r.value / 1e6) + 'M shares' : Math.abs(r.value) >= 1e5 ? F.usdm(r.value / 1e6) : String(r.value));
    const rows = cov.rows.map(r => [r.label, r.period || '', val(r), r.state === 'NOT_AVAILABLE' ? 'NOT AVAILABLE [' + r.reason + ']' : r.state, r.state === 'NOT_AVAILABLE' ? String(r.detail || '').slice(0, 140) : (r.state === 'DERIVED' ? (r.formula || '') : (r.tag || ''))]);
    blocks.push({ k: 'table', small: true, tiny: true, cols: [{ w: 2.4 }, { w: 1.1 }, { w: 1.1, a: 'r' }, { w: 1.8 }, { w: 3.6 }], head: ['Metric', 'Period', 'Value', 'State', 'XBRL tag / formula / reason'], rows });
    P(MUT(`Counts: ${cov.counts.FOUND} found, ${cov.counts.DERIVED} derived, ${cov.counts.NOT_AVAILABLE} not available (${Object.entries(cov.by_reason || {}).map(([k, v]) => k + ' ' + v).join(', ') || 'none'}); silent gaps: ${(cov.silent_gaps || []).length}.`));
  }

  function secMethodology() {
    const L = (val && val.nm_limits) || PS.NM_MAX;
    const dflt = Object.keys(PS.NM_MAX).every(k => L[k] === PS.NM_MAX[k]);
    P(B('How to read the tags. '), t('[F] fact: reported in a filing or arithmetic on filed figures, with the filing cited. [E] estimate: a model, peer or screen output; the method and assumptions are shown beside it. [O] opinion: an analyst judgement; this tool writes none, so every opinion slot is an [ANALYST INPUT] prompt.'));
    P(B('Not-found codes. '), t('NOT_SET: an input only you can set (growth, discount rate, probabilities) has not been set. NOT_PARSED: the filing text was found but could not be read reliably, so it is not shown. NOT_TAGGED: the item is not tagged in the filing XBRL. NOT_APPLICABLE_SECTOR: the measure does not apply to this kind of company. DATA_LAG: the figure exists but is older than the period it should describe. NOT_DISCLOSED: not found in the filing text or tables read. LAYOUT_NOT_RECOGNIZED: a document was found but its layout is not one the reader understands. FETCH_FAILED: the source could not be fetched. NOT_COMPARABLE: two filings could not be matched reliably enough to compare.'));
    H2('Peer multiple limits (editable in Settings) [O]');
    blocks.push({ k: 'table', small: true, cols: [{ w: 2.6 }, { w: 1.2, a: 'r' }, { w: 1.2, a: 'r' }, { w: 3.4 }], head: ['Multiple', 'NM above', 'Default', 'Effect'], rows: [
      ['EV / EBITDA', F.n0(L.ev_to_ebitda) + 'x', F.n0(PS.NM_MAX.ev_to_ebitda) + 'x', 'above the limit, zero or negative: shown as NM, left out of the median and interquartile range'],
      ['P / E', F.n0(L.pe_ratio) + 'x', F.n0(PS.NM_MAX.pe_ratio) + 'x', 'same rule'],
      ['EV / Revenue', F.n0(L.ev_to_revenue) + 'x', F.n0(PS.NM_MAX.ev_to_revenue) + 'x', 'same rule'],
    ] });
    P(MUT(dflt ? 'These are the built-in defaults, chosen by the tool authors, not validated across sectors. Change them in Settings (Peer multiples: not meaningful limits); the next run applies them.' : 'These limits were changed by you in Settings for this run; the built-in defaults are shown for comparison.'));
    const w = PS.W;
    P(B('Peer selection. '), t(`Candidates are ranked by a similarity score from 0 to 1: industry code ${F.n0(w.sic * 100)}%, size ${F.n0(w.size * 100)}%, revenue growth ${F.n0(w.growth * 100)}%, operating margin ${F.n0(w.margin * 100)}%, R&D intensity ${F.n0(w.rd * 100)}%, gross margin ${F.n0(w.gross * 100)}%, revenue-mix overlap ${F.n0(w.mix * 100)}% (weights are renormalised over the components that exist). A peer scoring below ${F.n2(PS.AUTO_EXCLUDE_BELOW)} is excluded automatically and shown with the reason; you can include or exclude any peer. Statistics are the median and interquartile range; with fewer than 4 usable peers the range falls back to minimum and maximum.`));
    if (memo.ai) P(B('AI commentary. '), t(`${memo.ai.state === 'done' ? 'On for this run' : 'Off'}: ${memo.ai.reason} Validator: ${memo.ai.validator}.`));
    P(B('Valuation inputs. '), t('Growth, WACC, terminal growth, the margin change, the scenario probabilities and the label threshold are not set by default: they are yours to enter. Until you set base-case growth, WACC and terminal growth there is no forward DCF and no label; the reverse DCF (what the price implies) and the company\'s own history are shown instead.'));
  }

  function fullLayout() {
    const D = tmpl.sections;
    const sect = (key, tag, kinds, fn, srcKey) => {
      H1(D[key].num, D[key].label + (key === 'financial' ? (quick ? ' (3-year)' : ' (5-year)') : ''));
      const start = blocks.length;
      as(tag, () => { srcLine(kinds); fn(); }, srcKey);
      const made = blocks.slice(start).filter(b => !b.secsrc && b.k !== 'prompt');
      const nfs = made.filter(b => b.nf);
      if (!made.length) {
        const failed = (memo.failed_modules || []).includes(MODULE_OF[key]);
        as(tag, () => nf(failed ? 'FETCH_FAILED' : 'NOT_TAGGED', D[key].label, failed ? 'the module that supplies this section failed to run; see the open questions' : 'the filings and feeds read for this company returned nothing for this section'));
        sectionStatus.push({ key, num: D[key].num, label: D[key].label, status: 'NOT_FOUND', blocks: 0, not_found_notes: 1 });
      } else sectionStatus.push({ key, num: D[key].num, label: D[key].label, status: nfs.length === made.length ? 'NOT_FOUND' : nfs.length ? 'PARTIAL' : 'CONTENT', blocks: made.length - nfs.length, not_found_notes: nfs.length });
    };
    sect('opening', 'F', ['10-K', '10-Q', '8-K', 'price'], () => { secFront(); secThesis(); }, 'k10_fin');
    sect('business', 'F', ['10-K'], () => secBusiness(false), 'k10_biz');
    sect('drivers', 'F', ['10-K'], () => { secDrivers(); P(MUT('Where these drivers show up in profit and cash: segment profit above, consolidated cash flow and returns in the next sections, and what has to happen for the share price in the valuation section.')); }, 'k10_seg');
    sect('quarter', 'F', ['8-K', '10-Q'], () => { secLatestQuarter(); secChanged(); secGuidance(); }, 'q8k');
    sect('financial', 'F', ['10-K', '10-Q'], () => { if (!fin.years.length) nf('NOT_TAGGED', 'Financial statements', 'no annual statements could be read from the XBRL filings'); else { secFinancial(); secEarningsQuality(); } }, 'k10_fin');
    sect('cash', 'F', ['10-K', '10-Q', '8-K'], () => { secDecision('cash'); secScorecard(); secShareholderYield(); secCapitalStructure(); secAcquisitions(); }, 'k10_cash');
    sect('peers', 'E', ['price', 'peer 10-Q'], () => secValuation('peers'), 'price');
    sect('valuation', 'E', ['price', 'FRED', '10-K', '10-Q'], () => { secReverseFirst(); secHistorical(); secRecFramework(); secValuation('dcf'); }, 'price');
    sect('moat', 'E', ['10-K'], secMoat, 'k10_fin');
    sect('management', 'F', ['DEF 14A', 'Form 4', '10-K'], secManagement, 'mgmt');
    sect('risks', 'F', ['10-K'], () => { secRisks(); secPatents(); }, 'k10_risk');
    sect('catalysts', 'F', ['8-K', '10-Q', 'news'], () => { secCatalysts(); H2('Evidence for and against, from the tables in this memo [F]'); secEvidence(20, true); H2('What we would need to believe [E]'); secWNTB(); }, 'q8k');
    // reference material (coverage table, methodology, NM limits, source list) is in Appendix D of the Appendices file, so the main memo stays within its page limit
    sect('gaps', 'F', ['10-K', '10-Q', '8-K', 'price'], () => { secGaps(); P(MUT('The coverage table (every metric found, derived or not available, with the reason), the methodology and tags, the peer multiple limits and the numbered source list are in Appendix D of the separate Appendices file. Every [F] tag and every [S] reference in this memo is also a direct link to its filing.')); }, 'k10_fin');
  }

  // ---------- Section ordering ----------
  if (!tmpl.full) { as('F', secFront); as('F', secLatestQuarter); }

  if (tmpl.full) { execSummary(); fullLayout(); }
  else if (!boutique) {
    if (quick) blocks.push({ k: 'cols', n: 2 });
    H1(s.thesis.num, s.thesis.label); as('F', secThesis);
    H1(s.rec_framework.num, s.rec_framework.label); as('E', secRecFramework);
    H1(s.business.num, s.business.label); as('F', secBusiness);
    H1(s.financial.num, s.financial.label + (quick ? ' (3-year)' : ' (5-year)')); as('F', secFinancial); as('E', secEarningsQuality);
    H1(s.moat.num, s.moat.label); as('E', secMoat);
    H1(s.valuation.num, s.valuation.label); as('E', secValuation);
    H1(s.management.num, s.management.label); as('F', secManagement);
    H1(s.risks.num, s.risks.label); as('F', secRisks);
    H1(s.catalysts.num, s.catalysts.label); as('F', secCatalysts);
    H1(s.wntb.num, s.wntb.label); as('E', secWNTB);
    H1(s.gaps.num, s.gaps.label); as('F', secGaps);
    if (quick && prompts.length) blocks.push({ k: 'prompt', r: [B('[ANALYST INPUT] '), t(prompts.join(' · '))] });
    H1(s.sources.num, s.sources.label); as('F', secSources);
  } else {
    // Boutique 13-section ordering
    H1(s.key_takeaways.num, s.key_takeaways.label);
    as('F', secThesis); as('E', secRecFramework);
    H1(s.company_overview.num, s.company_overview.label); as('F', secBusiness);
    H1(s.products_tech.num, s.products_tech.label);
    prompt('Revenue breakdown by segment or product line; technology platform; R&D pipeline and product roadmap');
    H1(s.market_competitive.num, s.market_competitive.label); as('E', secMoat);
    H1(s.strategy_growth.num, s.strategy_growth.label);
    prompt('Capital allocation priorities; announced organic growth initiatives; TAM expansion strategy');
    H1(s.acquisition_history.num, s.acquisition_history.label);
    prompt('Material acquisitions by year: target name, price paid, stated rationale, integration status');
    H1(s.mgmt_governance.num, s.mgmt_governance.label); as('F', secManagement);
    H1(s.hist_financial.num, s.hist_financial.label + (quick ? ' (3-year)' : ' (5-year)')); as('F', secFinancial);
    H1(s.operating_perf.num, s.operating_perf.label); as('E', secEarningsQuality);
    H1(s.capital_structure.num, s.capital_structure.label); as('F', secCapitalStructure);
    H1(s.investment_thesis.num, s.investment_thesis.label); as('E', secWNTB);
    H1(s.valuation.num, s.valuation.label); as('E', secValuation);
    H1(s.recent_developments.num, s.recent_developments.label); as('F', secCatalysts);
    if (quick && prompts.length) blocks.push({ k: 'prompt', r: [B('[ANALYST INPUT] '), t(prompts.join(' · '))] });
    H2('Appendix A \u2014 Risks (10-K Item 1A headings)'); as('F', secRisks);
    H2('Appendix B \u2014 Open Questions and Data Gaps'); as('F', secGaps);
    H2('Source List'); as('F', secSources);
  }

  // ---------- Deep appendices (the H2 tag sets the basis); in the full layout they follow the main-memo mark and go to the Appendices file
  const deepAppendices = () => {
  basis = 'F'; setSrc('k10_fin');
  // Appendix A at every depth: the full peer table (quick memos show only the medians in the main body)
  blocks.push({ k: 'pb' });
  H2('Appendix A - Peer comps (all peers, all multiples) [E]');
  if (val && val.peers && val.peers.length) { blocks.push(peerTable(val, true)); if (val.peers_skipped && val.peers_skipped.length) P(MUT('Considered but excluded: ' + val.peers_skipped.map(ps => `${ps.ticker} (${ps.reason})`).join('; '))); }
  else P(MUT('No peer table: no peers passed the screens (see section 7 for the reason).'));
  if (deep) {
    if (memo.model.available) {
      H2('Appendix B - Scenario model (year-by-year) [E]');
      for (const k of ['bear', 'base', 'bull'].filter(x => memo.model.scenarios[x].result && memo.model.scenarios[x].result.ok)) { P(B(memo.model.scenarios[k].name + ' ')); blocks.push(projectionTable(memo.model, k)); }
    }
  }

  };
  if (!tmpl.full) deepAppendices();

  // ---------- Prior-run diff
  if (opts.prior) {
    const d = diffSnapshots(opts.prior, memo.snapshot);
    blocks.push({ k: 'pb' });
    H1('U', 'What changed since the prior run (' + (opts.prior.as_of || 'earlier') + ')');
    if (!d.ok) P(t(d.reason, { c: 'red' }));
    else {
      P(t(`${d.changed} of ${d.rows.length} tracked metrics changed. Prior snapshot as of ${d.prior_as_of}; this run as of ${d.now_as_of}.`));
      d.filings.forEach(x => P(t('• ' + x)));
      blocks.push({ k: 'table', small: true, tags: d.rows.map(r => (/DCF|weighted|implied|scenario|value per share|WACC|assumption|upside|fair/i.test(r.label) ? 'E' : 'F')), cols: [{ w: 2.6 }, { w: 1.3, a: 'r' }, { w: 1.3, a: 'r' }, { w: 1.1, a: 'r' }], head: ['Metric', 'Prior', 'Now', 'Change'], rows: d.rows.map(r => [r.label, r.prior, r.now, r.changed ? { t: r.deltaTxt, b: true } : r.deltaTxt]) });
      if (d.call_change) P(B('Valuation call changed: '), t(`${labels[d.call_change.prior] || d.call_change.prior || 'n/a'} -> ${labels[d.call_change.now] || d.call_change.now || 'n/a'}`));
      if (d.assumption_changes.length) P(B('Assumption changes: '), t(d.assumption_changes.join('; ')));
      const rh = d.risk_headings;
      if (rh) {
        P(MUT(`Risk headings: ${rh.same_count} unchanged, ${rh.modified.length} reworded, ${rh.added.length} new, ${rh.removed.length} removed.`));
        if (rh.modified.length) {
          P(B('Reworded risk-factor headings (same risk, new wording):'));
          blocks.push({ k: 'table', small: true, cols: [{ w: 4.5 }, { w: 4.5 }], head: ['Prior wording', 'New wording'], rows: rh.modified.map(m => [t(m.prior, { c: 'muted' }), t(m.now)]) });
        }
        if (rh.added.length) { P(B('New risk-factor headings:')); blocks.push({ k: 'ul', small: true, items: rh.added.map(x => [t(x)]) }); }
        if (rh.removed.length) { P(B('Removed risk-factor headings:')); blocks.push({ k: 'ul', small: true, items: rh.removed.map(x => [t(x)]) }); }
      } else {
        if (d.new_risks && d.new_risks.length) { P(B('New risk-factor headings:')); blocks.push({ k: 'ul', small: true, items: d.new_risks.map(x => [t(x)]) }); }
        if (d.removed_risks && d.removed_risks.length) { P(B('Removed risk-factor headings:')); blocks.push({ k: 'ul', small: true, items: d.removed_risks.map(x => [t(x)]) }); }
      }
      if (d.going_concern_change) {
        const gc = d.going_concern_change;
        P(B('Going-concern language: ', { c: gc.now ? 'red' : 'green' }), t(gc.prior ? 'present in prior 10-K → ' : 'absent in prior 10-K → '), t(gc.now ? 'NOW PRESENT ⚠' : 'now absent', { c: gc.now ? 'red' : 'green', b: true }));
      }
      if (d.business_changed) {
        P(B('Business description (Item 1) changed:'));
        P(MUT('Prior: '), t(d.business_changed.prior + '…'));
        P(MUT('Now:   '), t(d.business_changed.now + '…'));
      }
      if (d.accounting_changed) {
        P(B('Accounting policies (Note 1) changed:'));
        P(MUT('Prior: '), t(d.accounting_changed.prior + '…'));
        P(MUT('Now:   '), t(d.accounting_changed.now + '…'));
      }
    }
  } else if (!tmpl.full && rk && rk.filing_yoy && rk.filing_yoy.ok) {
    // No uploaded prior memo snapshot — fall back to deterministic YoY 10-K diff
    const y = rk.filing_yoy, rh = y.risk_headings, ca = y.critical_accounting;
    blocks.push({ k: 'pb' });
    H1('U', 'What changed YoY in filings (prior 10-K vs current)');
    P(t(`Comparing ${y.prior.form} period ${y.prior.period || y.prior.filed} (accn ${y.prior.accession}) with ${y.current.form} period ${y.current.period || y.current.filed} (accn ${y.current.accession}). No prior memo snapshot was provided.`));
    P(MUT(`Item 1A risk headings: ${rh.same_count} unchanged, ${rh.modified.length} reworded, ${rh.added.length} new, ${rh.removed.length} removed. Order in the filing is not a severity ranking.`));
    if (rh.modified.length) {
      P(B('Reworded risk-factor headings:'));
      blocks.push({ k: 'table', small: true, cols: [{ w: 4.5 }, { w: 4.5 }], head: ['Prior wording', 'New wording'], rows: rh.modified.slice(0, 8).map(m => [t(m.prior, { c: 'muted' }), t(m.now)]) });
    }
    if (rh.added.length) { P(B('New risk-factor headings:')); blocks.push({ k: 'ul', small: true, items: rh.added.map(x => [t(x)]) }); }
    if (rh.removed.length) { P(B('Removed risk-factor headings:')); blocks.push({ k: 'ul', small: true, items: rh.removed.map(x => [t(x)]) }); }
    if (ca && (ca.prior_found || ca.current_found)) {
      const ch = ca.headings;
      P(MUT(`Critical accounting / significant estimates: ${ch.same_count} unchanged, ${ch.modified.length} reworded, ${ch.added.length} new, ${ch.removed.length} removed sub-headings.`));
      if (ch.added.length) { P(B('New critical-accounting headings:')); blocks.push({ k: 'ul', small: true, items: ch.added.map(x => [t(x)]) }); }
      if (ch.removed.length) { P(B('Removed critical-accounting headings:')); blocks.push({ k: 'ul', small: true, items: ch.removed.map(x => [t(x)]) }); }
      if (ca.paragraphs && (ca.paragraphs.added.length || ca.paragraphs.removed.length)) {
        P(MUT(`Estimate prose paragraphs: ${ca.paragraphs.same_count} unchanged, ${ca.paragraphs.modified_count} reworded, ${ca.paragraphs.added.length} new, ${ca.paragraphs.removed.length} removed.`));
      }
    } else if (ca && ca.reason) P(t('Critical accounting section: ' + ca.reason, { c: 'muted' }));
    if (y.accounting_policies && y.accounting_policies.changed) {
      P(B('Accounting policies (Note 1) head text changed:'));
      if (y.accounting_policies.prior) P(MUT('Prior: '), t(y.accounting_policies.prior));
      if (y.accounting_policies.now) P(MUT('Now:   '), t(y.accounting_policies.now));
    }
    P(MUT(y.note || 'Not investment advice.'));
  }

  // ---------- Main memo ends here in the full layout; the Appendices file (PDF / Word / HTML) holds everything below
  if (tmpl.full) {
    const vv = memo.verification;
    as('E', () => P(MUT(`Verification of the ${vv.total} figures in this memo: ${vv.verified} checked against a second source, ${vv.sourced} sourced to a filing, ${vv.derived} derived from tagged filing figures (formula shown), ${vv.unverified} unverified (a single secondary source such as the price, or a failed check; each listed in Appendix C)${vv.flagged ? `, ${vv.flagged} withheld by the plausibility check` : ''}${vv.model ? `, ${vv.model} model outputs` : ''}; the full log, the peer appendix and the year-by-year scenario model are in the separate Appendices file (same download panel; the Excel workbook keeps its verification sheet).`)));
    blocks.push({ k: 'mark', id: 'main_end' });
    blocks.push({ k: 'h1', t: 'Appendices' });
    P(MUT('Appendix A is the full peer table, Appendix B the scenario model (deep memos), Appendix C the verification log, Appendix D the coverage table, methodology and source list. The main memo is the separate file.'));
    deepAppendices();
  }
  // ---------- Verification appendix (last pages)
  blocks.push({ k: 'pb' });
  blocks.push({ k: 'h1', t: tmpl.full ? 'Appendix C - Verification log' : 'Verification Log' });
  blocks.push({ k: 'p', secsrc: true, r: [MUT('Every figure below links to its source filing in the Source column; model outputs and assumptions are tagged [E].')] });
  const v = memo.verification;
  if (v.headline) P(B(v.headline));
  P(B(`Numbers verified: ${v.verified} / ${v.total}`), t(` (${v.total ? Math.round(v.verified / v.total * 100) : 0}%). Sourced only: ${v.sourced}. Derived from tagged figures: ${v.derived}. Unverified: ${v.unverified}. Withheld (flagged): ${v.flagged}. Figures registered as not found: ${v.notfound} (items the filings do not give are the NOT FOUND lines in the sections, not figures). Model outputs: ${v.model}. Assumptions: ${v.assumptions}. Cross-checks: ${v.checks_pass} passed, ${v.checks_fail} failed, ${v.checks_nf} not run / not found.`));
  P(MUT(v.definition));
  blocks.push({ k: 'h2', t: 'Cross-checks' });
  blocks.push({ k: 'table', small: true, cols: [{ w: 4 }, { w: .9, a: 'c' }, { w: 4 }], head: ['Check', 'Result', 'Detail'], rows: memo.checks.map(c => [c.label, { t: c.status === 'NOT_FOUND' ? 'NOT FOUND' : c.status, b: true, c: c.status === 'PASS' ? 'green' : c.status === 'FAIL' ? 'red' : 'muted' }, c.detail || '']) });
  blocks.push({ k: 'h2', t: 'Every number in this memo' });
  const stColor = { VERIFIED: 'green', SOURCED: 'muted', DERIVED: 'muted', FLAGGED: 'red', UNVERIFIED: 'red', NOT_FOUND: 'red', MODEL: 'muted', ASSUMPTION: 'muted' };
  const numRows = memo.numbers.map(n => {
    const src = n.src ? sOf(n.src) : null;
    return [n.label, n.display, src ? { t: `${src.id} ${src.accn || (src.form || '')}`.trim(), l: src.url, c: 'link' } : '-', (n.src && n.src.asOf) || '', { t: n.status === 'NOT_FOUND' ? 'NOT FOUND' : n.status, b: true, c: stColor[n.status] }, n.method ? shorten(n.method + (n.detail ? ' (' + n.detail + ')' : ''), 150) : (n.detail || '')];
  });
  blocks.push({ k: 'table', small: true, tiny: true, tags: memo.numbers.map(n => (n.status === 'MODEL' || n.status === 'ASSUMPTION' ? 'E' : 'F')), rowSrc: memo.numbers.map(n => { const x = n.src ? sOf(n.src) : null; return x && x.url ? { url: x.url, title: `${x.form || x.kind}${x.filed ? ' filed ' + x.filed : ''} (${x.accn || x.label || x.kind}) \u00b7 ${n.label}` } : null; }), cols: [{ w: 2.3 }, { w: 1, a: 'r' }, { w: 1.6 }, { w: .9 }, { w: 1, a: 'c' }, { w: 4.2 }], head: ['Item', 'Value', 'Source / accession', 'As of', 'Status', 'Cross-check / method'], rows: numRows });
  const bad = memo.numbers.filter(n => n.status === 'UNVERIFIED' || n.status === 'NOT_FOUND' || n.status === 'FLAGGED');
  blocks.push({ k: 'h2', t: 'UNVERIFIED, flagged and not found' });
  if (bad.length) blocks.push({ k: 'ul', small: true, items: bad.map(n => [B(n.label + ': '), t(`${n.status === 'NOT_FOUND' ? 'NOT FOUND' : n.status === 'FLAGGED' ? 'FLAGGED' : 'UNVERIFIED'} - ${shorten((n.detail || n.method || ''), 220)}`)]) });
  else P(t('None.'));
  blocks.push({ k: 'h2', t: 'How this memo was produced' });
  const aiNote = memo.ai && memo.ai.state === 'done' ? ` Optional AI commentary (provider ${memo.ai.provider}) restated only computed figures; ${memo.ai.rejected.length} sentence(s) were removed by the validator.` : ' No LLM was used; narrative is templated.';
  P(t(`Generated ${memo.generated_at.slice(0, 16).replace('T', ' ')} UTC by Analyst Tools v${memo.version}: deterministic rules over SEC EDGAR XBRL, filing text, Form 4 XML, a free price feed and a news RSS.${aiNote} Data provider: ${(fil && fil.provider) || 'edgar'}. SEC fair access: descriptive User-Agent, <= 8 requests/second. Template: ${tmpl.name}.`));
  // ---------- Appendix D (full layout): coverage table, methodology, NM limits and the numbered source list
  if (tmpl.full) {
    blocks.push({ k: 'pb' });
    blocks.push({ k: 'h1', t: 'Appendix D - Coverage, methodology and sources' });
    basis = 'F'; setSrc('k10_fin');
    secCoverage(); as('O', () => { H2('Methodology and tags [O]'); secMethodology(); }); H2('Source list [F]'); secSources();
  }
  finalizeTags(blocks);
  return { blocks, tiles, sections: sectionStatus, full: !!tmpl.full };
}

// part(model, 'main'|'appendices'|'all'): the blocks before / after the main_end mark (full layout); other layouts have no appendices file
function part(model, which) {
  const i = model.blocks.findIndex(b => b.k === 'mark' && b.id === 'main_end');
  if (i < 0 || !which || which === 'all') return model;
  return { ...model, blocks: which === 'main' ? model.blocks.slice(0, i) : model.blocks.slice(i + 1) };
}
const shorten = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const firstSentence = s => { const m = /^.*?[.!?](?=\s|$)/.exec(String(s)); return m ? m[0] : s; };

function financialTable(fin, memo, quick, citeCell) {
  const out = [];
  const nY = quick ? 3 : 5;
  const ys = fin.years.slice(0, nY).slice().reverse();
  const L = fin.ltm;
  const head = ['USD m', ...ys.map(y => 'FY' + y.fy), 'LTM*'];
  const g = (y, k) => (y[k] ? y[k].v / 1e6 : null);
  const cell = x => F.m0(x);
  const pctOf = (a, b) => (a != null && b ? F.pct(a / b) : 'n/a');
  const rows = [];
  const lt = k => (L[k] ? L[k].v / 1e6 : null);
  const srcRow = ['Source (filing)', ...ys.map(y => { const c = y.revenue || y.netIncome; const s = c ? citeCell(c) : null; return s ? { t: s.id, l: s.url, c: 'link' } : 'n/a'; }), (() => { const c = L.revenue || L.netIncome; const s = c ? citeCell(c) : null; return s ? { t: s.id, l: s.url, c: 'link' } : 'n/a'; })()];
  const bs = memo.data.val ? memo.target : {};
  const netDebt = y => (y.bal.debt && y.bal.cash ? (y.bal.debt.v - y.bal.cash.v) / 1e6 : null);
  if (!fin.financial) {
    const bz = fin.basis || {}, brkSet = new Set((bz.breaks || []).map(b => b.newer)), mixed = y => !!(bz.per_year && bz.per_year[y.fy] && bz.per_year[y.fy].mixed);
    const growth = (i) => { const a = ys[i], b = ys[i - 1]; if (a && brkSet.has(a.fy)) return 'different basis'; return a && b && a.revenue && b.revenue && b.revenue.v ? F.pctS(a.revenue.v / b.revenue.v - 1) : 'n/a'; };
    const pctOfY = (y, k) => (mixed(y) ? 'not comparable' : pctOf(g(y, k), g(y, 'revenue')));
    rows.push(['Revenue', ...ys.map(y => cell(g(y, 'revenue'))), cell(lt('revenue'))]);
    if (!quick) { rows.push(['  growth YoY', ...ys.map((y, i) => (i ? growth(i) : 'n/a')), bs.rev_growth != null ? F.pctS(bs.rev_growth) : 'n/a']); rows.push(['Gross margin', ...ys.map(y => pctOfY(y, 'grossProfit')), pctOf(lt('grossProfit'), lt('revenue'))]); rows.push(['Operating income', ...ys.map(y => cell(g(y, 'operatingIncome'))), cell(lt('operatingIncome'))]); }
    rows.push(['Operating margin', ...ys.map(y => pctOfY(y, 'operatingIncome')), pctOf(lt('operatingIncome'), lt('revenue'))]);
    if (!quick) { rows.push(['EBITDA', ...ys.map(y => cell(g(y, 'ebitda'))), cell(lt('ebitda'))]); rows.push(['Net income', ...ys.map(y => cell(g(y, 'netIncome'))), cell(lt('netIncome'))]); rows.push(['Diluted EPS ($)', ...ys.map(y => (y.eps ? F.n2(y.eps.v) : 'n/a')), L.eps ? F.n2(L.eps.v) : 'n/a']); rows.push(['Operating cash flow', ...ys.map(y => cell(g(y, 'ocf'))), cell(lt('ocf'))]); rows.push(['Capex', ...ys.map(y => cell(g(y, 'capex'))), cell(lt('capex'))]); }
    rows.push(['Free cash flow', ...ys.map(y => cell(g(y, 'fcf'))), cell(lt('fcf'))]);
    if (!quick) { rows.push(['Cash & ST investments', ...ys.map(y => cell(y.bal.cash ? y.bal.cash.v / 1e6 : null)), cell(bs.cash)]); rows.push(['Total debt', ...ys.map(y => cell(y.bal.debt ? y.bal.debt.v / 1e6 : null)), cell(bs.debt)]); }
    rows.push(['Net debt / EBITDA (x)', ...ys.map(y => { const nd = netDebt(y), e = g(y, 'ebitda'); return nd != null && e > 0 ? F.n1(nd / e) : 'n/a'; }), bs.ev != null && bs.ebitda > 0 && bs.debt != null ? F.n1((bs.debt - bs.cash) / bs.ebitda) : 'n/a']);
  } else {
    rows.push(['Net income', ...ys.map(y => cell(g(y, 'netIncome'))), cell(lt('netIncome'))]);
    rows.push(['Diluted EPS ($)', ...ys.map(y => (y.eps ? F.n2(y.eps.v) : 'n/a')), L.eps ? F.n2(L.eps.v) : 'n/a']);
    rows.push(['Total assets', ...ys.map(y => cell(y.bal.assets ? y.bal.assets.v / 1e6 : null)), 'n/a']);
    rows.push(["Shareholders' equity", ...ys.map(y => cell(y.bal.equity ? y.bal.equity.v / 1e6 : null)), 'n/a']);
    rows.push(['ROE (NI / equity)', ...ys.map(y => (y.netIncome && y.bal.equity ? F.pct(y.netIncome.v / y.bal.equity.v) : 'n/a')), F.pct(bs.roe)]);
    if (!quick) { rows.push(['Deposits', ...ys.map(y => cell(y.bal.deposits ? y.bal.deposits.v / 1e6 : null)), 'n/a']); rows.push(['Loans (net)', ...ys.map(y => cell(y.bal.loans ? y.bal.loans.v / 1e6 : null)), 'n/a']); rows.push(['Net interest income', ...ys.map(y => cell(g(y, 'nii'))), 'n/a']); rows.push(['Provision for credit losses', ...ys.map(y => cell(g(y, 'provision'))), 'n/a']); }
  }
  rows.push(srcRow);
  const bzz = fin.basis || {};
  out.push({ k: 'table', cols: [{ w: 2.4 }, ...ys.map(() => ({ w: 1, a: 'r' })), { w: 1.1, a: 'r' }], head, rows, italicLast: true, note: (bzz.breaks && bzz.breaks.length) || Object.values(bzz.per_year || {}).some(x => x.mixed) ? `"Different basis": no 10-K reports this year together with the year before with these figures (a later 10-K restated the history, e.g. after a separation). "Not comparable": revenue for that year is restated while net income and cash flow are as first filed. ${bzz.note || ''}${fin.debt_note ? ' ' + fin.debt_note : ''}` : (fin.debt_note || undefined) });
  const lb = L.revenue || L.netIncome;
  if (quick) { out.push({ k: 'p', r: [MUT(`USD m; * ${ltmBasisText(fin)} XBRL as reported; each source ID links to the filing.`)] }); return out; }
  out.push({ k: 'p', r: [MUT(`Fiscal years end ${fin.years[0] ? fin.years[0].end.slice(5) : 'n/a'}. * ${ltmBasisText(fin)} 10-Q LTM = latest FY + current YTD - prior-year YTD. ` + (fin.financial ? 'Bank/financial: revenue, EBITDA and FCF are not meaningful and are omitted. ' : '') + 'Figures are XBRL as reported; "n/a" = not found in XBRL (see Open Questions). Each source ID links to the filing.')] });
  return out;
}

// "17 considered, 8 used" per multiple: considered = every peer row evaluated (included or excluded); used = peers whose value entered the median
// (included, and neither negative nor above the NM limit for that multiple).
function peerCounts(val, fin) {
  const considered = val && val.peers ? val.peers.length : 0;
  const ps = (val && val.peer_stats) || {};
  const keys = fin && fin.financial ? [['P/E', 'pe_ratio']] : [['EV/EBITDA', 'ev_to_ebitda'], ['P/E', 'pe_ratio'], ['EV/Revenue', 'ev_to_revenue']];
  return keys.map(([l, k]) => `${l} ${considered} considered, ${ps[k] && ps[k].n != null ? ps[k].n : 0} used`).join('; ');
}

// Which date each LTM figure is on. After a roll-forward (lib/memo/rollforward.js) revenue, net income and EPS are on the release's quarter and the rest
// stay on the 10-Q: every ratio and table says so, and the ones that mix the two are marked.
const ltmDate = (fin, k) => (fin && fin.ltm && fin.ltm[k] && fin.ltm[k].periodEnd) || null;
function ltmBasisText(fin) {
  const rf = fin && fin.rollforward;
  const d = ltmDate(fin, 'revenue') || ltmDate(fin, 'netIncome');
  if (rf && rf.status === 'ROLLED') {
    const keptWhy = rf.kept.map(x => `${x.metric}: ${x.why}`).join('; ');
    return `LTM basis: ${rf.rolled.map(x => x.metric).join(', ')} are LTM to ${rf.to} (the 10-Q LTM to ${rf.from} + ${rf.quarter_label || 'the new quarter'} - the same quarter a year earlier, both from the 8-K earnings release filed ${rf.source.filed}, accession ${rf.source.accn}; the 10-Q for that quarter is not on file yet). ${rf.kept.map(x => x.metric).join(', ')} stay LTM to ${rf.from} (10-Q) - ${keptWhy}. A ratio that uses both is marked.`;
  }
  const lf = (fin.ltm && (fin.ltm.revenue || fin.ltm.netIncome)) || {}, src = lf.ltm === false || /^10-K/.test(lf.form || '') ? 'latest 10-K: the fiscal year is the latest twelve months' : 'latest 10-Q';
  return d ? `LTM to ${d} (${src}); all LTM figures share this date.` : 'LTM date not available.';
}

function multiplesTable(memo, val, T, fin) {
  const ps = val && val.peer_stats;
  const st = (k, f) => (ps && ps[k] && ps[k][f] != null ? ps[k][f] : null);
  const prem = (a, b) => (a != null && b ? F.pctS(a / b - 1, 0) : 'n/a');
  const row = (label, tv, key, d = 1) => [label, F.mult(tv, d), F.mult(st(key, 'median'), d), F.mult(st(key, 'low'), d), F.mult(st(key, 'high'), d), prem(tv, st(key, 'median'))];
  const rows = [];
  if (!fin.financial) rows.push(row(`EV / EBITDA (LTM to ${ltmDate(fin, 'ebitda') || 'n/a'})`, T.ev_ebitda, 'ev_to_ebitda'));
  rows.push(row(`P / E (LTM EPS to ${ltmDate(fin, 'eps') || 'n/a'})`, T.pe, 'pe_ratio'));
  if (!fin.financial && memo.depth === 'quick') rows.push(row(`EV / Revenue (revenue to ${ltmDate(fin, 'revenue') || 'n/a'}${fin.rollforward && fin.rollforward.status === 'ROLLED' ? '; net debt to ' + fin.rollforward.from + ' - mixed dates' : ''})`, T.ev_rev, 'ev_to_revenue', 2));
  else if (!fin.financial) { rows.push(row(`EV / Revenue (revenue to ${ltmDate(fin, 'revenue') || 'n/a'}${fin.rollforward && fin.rollforward.status === 'ROLLED' ? '; net debt to ' + fin.rollforward.from + ' - mixed dates' : ''})`, T.ev_rev, 'ev_to_revenue', 2)); rows.push([`P / FCF (FCF to ${ltmDate(fin, 'fcf') || 'n/a'})`, F.mult(T.p_fcf), 'n/a', 'n/a', 'n/a', 'n/a']); rows.push([`FCF yield (FCF to ${ltmDate(fin, 'fcf') || 'n/a'})`, F.pct(T.fcf_yield), 'n/a', 'n/a', 'n/a', 'n/a']); }
  else rows.push(['Price / book', F.mult(T.pb, 2), 'n/a', 'n/a', 'n/a', 'n/a']);
  if (memo.depth === 'quick') return [{ k: 'table', cols: [{ w: 1.7 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }], head: ['Multiple', 'Target', 'Peer med.', 'Low', 'High'], rows: rows.map(r => r.slice(0, 5)) }, { k: 'p', r: [MUT(`Peers: ${peerCounts(val, fin)}; same peer set and statistics as the standard and deep memos; price = single secondary source.`)] }];
  return [{ k: 'table', cols: [{ w: 2.2 }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1, a: 'r' }, { w: 1.2, a: 'r' }], head: ['Multiple', 'Target', 'Peer median', 'Peer 25th pct', 'Peer 75th pct', 'Premium / (discount)'], rows }, { k: 'p', r: [MUT(`Peers: ${peerCounts(val, fin)}${val && val.peers && val.peers.filter(p => p.included !== false).length < 3 ? ' (thin sample)' : ''}. Statistics are median and interquartile range of included peers; negative or extreme multiples are NM and excluded (min-max when fewer than 4 peers). Price is a single secondary source. Target multiples are computed from LTM XBRL figures and the cover-page share count.`)] }];
}

// why this peer is in the table, in a few words: how it was found (same SIC code, the wider SIC group, a widening step, a segment peer), its size against the
// target and the similarity score; the full "why" list and any exclusion reason are in the note and the appendix
function whyChosen(p) {
  const parts = [];
  if (p.segment_peer) parts.push(`${p.segment_peer} segment peer`);
  else if (p.sic_match) parts.push(/^exact/.test(p.sic_match) ? 'same SIC code' : /^sibling/.test(p.sic_match) ? p.sic_match.replace(/^sibling SIC /, 'SIC group ') : p.sic_match.replace(/\s*\(searched on request\)/, ''));
  else parts.push('chosen by you');
  if (p.widen_step) parts.push(`widening step ${p.widen_step}`);
  const rr = (p.why || []).find(w => /^revenue [\d.]+x the target/.test(w));
  if (rr) parts.push(rr.replace(/^revenue /, 'revenue '));
  if (p.similarity != null) parts.push(`similarity ${p.similarity.toFixed(2)}`);
  return parts.join('; ');
}
function peerTable(val, all) {
  // NM wins over the number: a multiple above the editable limit (or zero / negative) is never printed as a value
  const nm = (p, k, v, d) => (p.nm && p.nm[k] ? 'NM' : v != null ? F.mult(v, d) : 'n/a');
  const mgn = p => (p.op_margin != null ? p.op_margin.toFixed(1) + '% op.' : p.ebitda_margin != null ? p.ebitda_margin.toFixed(1) + '% EBITDA' : p.net_margin != null ? p.net_margin.toFixed(1) + '% net' : 'n/a');
  const rows = val.peers.map(p => {
    const s = p.sources && p.sources[0];
    const inc = p.included !== false;
    const per = p.ltm_period_end || (p.latest_filing && p.latest_filing.periodEnd) || null, lagged = per && p.latest_filing && p.latest_filing.periodEnd && p.latest_filing.periodEnd > per;
    return [{ t: p.ticker + (inc ? '' : ' (excl.)'), l: s && s.url, c: inc ? (s ? 'link' : undefined) : 'muted' }, p.name, p.revenue_m != null ? F.m0(p.revenue_m) : 'n/a', mgn(p), nm(p, 'ev_to_ebitda', p.ev_ebitda), nm(p, 'pe_ratio', p.pe), nm(p, 'ev_to_revenue', p.ev_rev, 2), per ? `LTM to ${per}` + (lagged ? ` (its ${p.latest_filing.form} to ${p.latest_filing.periodEnd} is not yet in SEC's XBRL data)` : '') : 'n/a', { t: inc ? whyChosen(p) : 'excluded (see note)', c: inc ? undefined : 'muted' }];
  });
  const excl = val.peers.filter(p => p.included === false);
  return { k: 'table', small: true, cols: [{ w: .8 }, { w: 2.1 }, { w: 1, a: 'r' }, { w: 1.1, a: 'r' }, { w: .9, a: 'r' }, { w: .8, a: 'r' }, { w: .8, a: 'r' }, { w: 1.3, a: 'r' }, { w: 2.4 }], head: ['Ticker', 'Company', 'Revenue LTM $m', 'Margin', 'EV/EBITDA', 'P/E', 'EV/Rev', 'Period used', 'Why chosen'], rows, note: 'Margin = operating margin (EBITDA or net margin where operating income is not tagged), LTM. Similarity = a 0-1 score from industry code, size, growth, margins, R&D, gross margin and revenue mix (weights in Appendix D); below 0.35 a peer is excluded. NM = negative or extreme multiple, left out of the statistics. (excl.) = excluded from the statistics' + (excl.length ? ': ' + excl.map(p => `${p.ticker} - ${p.excluded_reason}`).join(' ') : '.') };
}

function sensTable(m, price) {
  const s = m.sens;
  const rows = s.waccs.map((w, i) => [{ t: 'WACC ' + F.pct(w), b: true }, ...s.grid[i].map(v => ({ t: F.px(v), c: v != null && price && v >= price ? 'green' : undefined }))]);
  return { k: 'table', cols: [{ w: 1.3 }, ...s.tgs.map(() => ({ w: 1, a: 'r' }))], head: ['', ...s.tgs.map(g => 'g = ' + F.pct(g))], rows, note: 'A range to look across at your growth input; no cell is a base case. Green = at or above the current price.' };
}

function projectionTable(m, key = 'base') {
  const r = m.scenarios[key].result;
  const rows = [['Revenue ($m)', ...r.rows.map(x => F.m0(x.revenue / 1e6))], ['Growth', ...r.rows.map(x => F.pct(x.growth))], ['FCF margin', ...r.rows.map(x => F.pct(x.margin))], ['FCF ($m)', ...r.rows.map(x => F.m0(x.fcf / 1e6))], ['PV of FCF ($m)', ...r.rows.map(x => F.m0(x.pv / 1e6))]];
  return { k: 'table', small: true, tiny: true, cols: [{ w: 1.6 }, ...r.rows.map(() => ({ w: 1, a: 'r' }))], head: ['Year', ...r.rows.map(x => 'Y' + x.t)], rows };
}

module.exports = {
  part, build, finalizeTags, QT };
