#!/usr/bin/env node
'use strict';
// npm run verify -- JNJ [PFE ...]
// Independent accuracy check: compares what the tool reports (companyfacts-based pipeline) with the figures printed in the 10-K's own financial
// statement tables (HTML), read by lib/audit/statements.js without using XBRL facts. Writes docs/audits/accuracy-data/<T>.json and regenerates docs/audits/accuracy.md.
const fs = require('fs'), path = require('path');
const { buildFinWithFace } = require('../lib/memo/fin');
const S = require('../lib/audit/statements');
const root = path.join(__dirname, '..');
const snapDir = process.env.SNAPSHOT_DIR || path.join(root, 'snapshots');
const dataDir = path.join(root, 'docs', 'audits', 'accuracy-data');
fs.mkdirSync(dataDir, { recursive: true });

const RX = {
  revenue: [/^(total )?(net )?(sales|revenues?)(, net)?$/i, /^sales to customers$/i, /^total (net )?(sales|revenues?)$/i, /^net (sales|revenues?)( and other.*)?$/i, /^revenues?,? net$/i, /^(product )?revenues?$/i, /^total revenues?( and other income)?$/i],
  operatingIncome: [/^(total )?operating (income|profit|earnings)( \(loss\))?$/i, /^income from operations$/i, /^operating income \(loss\)$/i],
  pretax: [/before .*(income )?tax/i],
  netIncome: [/^net (income|earnings|profit)( \(loss\))? attributable to (?!non)/i, /^net (income|earnings|profit)( \(loss\))?$/i, /^net (income|earnings) attributable to .*(common|shareholders|stockholders)/i],
  eps: [/diluted/i],
  ocf: [/net cash (provided by|from|flows? from|\(used (in|for)\)|used (in|for)).*operating activities/i, /cash (provided by|from|flows? from).*operating activities/i, /operating activities/i],
  capex: [/^acquisitions? of property/i, /purchases? of property,? plant/i, /purchases? of property and equipment/i, /additions to property/i, /capital expenditures?/i, /payments? (for|to acquire) (property|plant)/i, /expenditures for property/i, /purchases? of (plant|equipment)/i, /property, plant and equipment.*(additions|purchases)/i],
  dps: [/dividends?( declared| paid)?( per| \/)( common)? share/i, /cash dividends.*per (common )?share/i, /per share.*dividends?/i, /dividends? per (common )?share/i],
  debtCurrent: [/^loans payable/i, /^(short-term|current) (debt|borrowings|portion of long-term debt|maturities of long-term debt|notes payable|portion of debt)/i, /^loans and notes payable$/i, /^short-term borrowings/i, /^current portion of (long-term )?debt/i, /^current maturities of long-term debt/i, /^debt maturing within one year/i, /^notes payable$/i, /^commercial paper$/i, /^current debt/i],
  debtLong: [/^long-term debt/i, /^long term debt/i, /^debt, (net of current|noncurrent)/i, /^senior (unsecured )?notes/i, /^notes payable, (net of current|non-?current)/i, /^long-term borrowings/i],
};

function readFiling(html, toolFin) {
  const rowBuild = require('../lib/audit/statements').operatingIncomeRowBuild;
  const { statements: st, tables } = S.findStatements(html);
  const y0 = toolFin.years[0];
  const scale = k => (st[k] && st[k].scale) || (st.income && st.income.scale) || null; // same filing, same presentation unit
  const out = [];
  const add = (key, label, tool, read, cmp, extra = {}) => out.push({ key, label, tool, ...read, ...cmp, ...extra });
  const money = (tool, val, sc) => {
    if (tool == null) return { status: 'TOOL_MISSING' };
    if (val == null) return { status: 'NOT_PRESENTED_IN_FILING' };
    if (!sc) return { status: 'UNREADABLE', note: 'statement scale (millions/thousands) not found' };
    const f = val * sc;
    const ok = Math.abs(Math.abs(tool) - Math.abs(f)) <= sc * 0.51;
    return { status: ok ? 'MATCH' : 'MISMATCH', filing_value: f, delta: tool - Math.abs(f) };
  };
  const stmtRead = (kind, rxKey, opts) => {
    const r = S.readRow(st[kind], RX[rxKey], opts);
    const d = S.describe(st[kind]);
    return { r, where: r ? `Item 8, ${d.heading || kind + ' statement'} (table #${d.table_index}), row "${r.label}"` : null, sc: scale(kind) };
  };
  // revenue
  let x = stmtRead('income', 'revenue');
  add('revenue', 'Revenue', y0.revenue && y0.revenue.v, { filing_row: x.r && x.r.label, where: x.where }, money(y0.revenue && y0.revenue.v, x.r && x.r.value, x.sc));
  // operating income (may not be presented)
  x = stmtRead('income', 'operatingIncome');
  const oi = y0.operatingIncome;
  if (x.r) add('operatingIncome', 'Operating income', oi && oi.v, { filing_row: x.r.label, where: x.where }, money(oi && oi.v, x.r.value, x.sc));
  else {
    const p = stmtRead('income', 'pretax');
    const pm = money(y0.pretax && y0.pretax.v, p.r && p.r.value, p.sc);
    const rb = S.operatingIncomeRowBuild(st.income, RX.revenue, RX.pretax);
    const sc = scale('income');
    let status = 'NOT_PRESENTED_IN_FILING', note = 'Filing does not present operating income and the tool has no value.', fv = null;
    if (oi && rb && sc) {
      fv = rb.value * sc;
      const ok = Math.abs(Math.abs(oi.v) - Math.abs(fv)) <= sc * 0.51;
      status = ok ? 'EXPLAINED' : 'MISMATCH';
      note = `Filing does not present operating income. Independent build from the statement's own rows: ${rb.explain} = ${rb.value.toLocaleString('en-US')} (millions). Tool value is DERIVED (${oi.formula}). Pre-tax income row "${p.r && p.r.label}" ${p.r && p.r.value} vs tool ${y0.pretax && (y0.pretax.v / 1e6).toFixed(0)} -> ${pm.status}.`;
    } else if (oi) note = `Filing does not present operating income; tool value is DERIVED (${oi.formula}) but the statement rows could not be read to rebuild it.`;
    add('operatingIncome', 'Operating income', oi && oi.v, { filing_row: rb ? rb.explain : null, where: 'Item 8, income statement: no operating-income line is presented' }, { status, note, filing_value: fv });
  }
  // net income
  x = stmtRead('income', 'netIncome', { skip: /per share|noncontrolling/i });
  add('netIncome', 'Net income', y0.netIncome && y0.netIncome.v, { filing_row: x.r && x.r.label, where: x.where }, money(y0.netIncome && y0.netIncome.v, x.r && x.r.value, x.sc));
  // diluted EPS (row label or header section)
  const epsRead = S.readDilutedEps(st.income);
  const eps = y0.eps && y0.eps.v;
  const dI = S.describe(st.income);
  add('eps', 'Diluted EPS', eps, { filing_row: epsRead && epsRead.label, where: epsRead && dI ? `Item 8, ${dI.heading || 'income statement'} (table #${dI.table_index}), ${epsRead.how}` : null },
    eps == null ? { status: 'TOOL_MISSING' } : !epsRead ? { status: 'NOT_PRESENTED_IN_FILING' } : { status: Math.abs(eps - epsRead.value) <= 0.005 ? 'MATCH' : 'MISMATCH', filing_value: epsRead.value, delta: eps - epsRead.value });
  // operating cash flow
  x = stmtRead('cashflow', 'ocf');
  add('ocf', 'Operating cash flow', y0.ocf && y0.ocf.v, { filing_row: x.r && x.r.label, where: x.where }, money(y0.ocf && y0.ocf.v, x.r && x.r.value, x.sc));
  // capex
  x = stmtRead('cashflow', 'capex');
  add('capex', 'Capital expenditure', y0.capex && y0.capex.v, { filing_row: x.r && x.r.label, where: x.where }, money(y0.capex && y0.capex.v, x.r && x.r.value, x.sc));
  // dividends per share: equity statement labels, table rows, or MD&A prose
  const textAll = html.replace(/<[^>]+>/g, ' ').replace(/&#?\w+;/g, ' ').replace(/\s+/g, ' ');
  const latestYear = st.income && st.income.years ? Math.max(...st.income.years) : null;
  const dpsRead = S.readDividendPerShare(tables, textAll, latestYear);
  const tdps = y0.dps && y0.dps.v;
  add('dps', 'Dividends per share', tdps == null ? null : tdps, { filing_row: dpsRead && dpsRead.label, where: dpsRead ? `Item 8, ${dpsRead.table != null ? 'table #' + dpsRead.table : 'MD&A text'} (${dpsRead.how})` : null },
    tdps == null ? { status: dpsRead ? 'TOOL_MISSING' : 'NOT_PAID_OR_NOT_PRESENTED', filing_value: dpsRead ? dpsRead.value : null } : !dpsRead ? { status: 'NOT_PRESENTED_IN_FILING' } : { status: Math.abs(tdps - dpsRead.value) <= 0.005 ? 'MATCH' : 'MISMATCH', filing_value: dpsRead.value, delta: tdps - dpsRead.value });
  // total debt = sum of current + long-term debt rows on the balance sheet
  const bs = st.balance; let sum = 0; const used = [];
  if (bs) {
    const seen = new Set();
    for (const key of ['debtCurrent', 'debtLong']) for (const re of RX[key]) for (const row of bs.table.rows) {
      const lab = S.normLabel(row[0]);
      if (!re.test(lab) || /operating lease/i.test(lab) || seen.has(row[0])) continue;
      const nums = row.slice(1).map(S.parseNum).filter(v => v !== null);
      if (!nums.length) continue;
      const idx = bs.years ? bs.years.indexOf(Math.max(...bs.years)) : 0;
      seen.add(row[0]); const v = nums[Math.min(idx, nums.length - 1)]; sum += v; used.push(`${row[0]} = ${v}`);
    }
  }
  const tdebt = y0.bal && y0.bal.debt && y0.bal.debt.v;
  const dm = bs && used.length ? money(tdebt, sum, scale('balance')) : { status: used.length ? 'UNREADABLE' : 'NOT_PRESENTED_IN_FILING' };
  add('debt', 'Total debt', tdebt, { filing_row: used.join(' + ') || null, where: bs ? `Item 8, ${S.describe(bs).heading || 'balance sheet'} (table #${S.describe(bs).table_index}), debt rows summed` : null }, dm);
  return { figures: out, statements: Object.fromEntries(Object.entries(st).map(([k, v]) => [k, S.describe(v)])) };
}

function render() {
  const files = fs.readdirSync(dataDir).filter(f => f.endsWith('.json')).sort();
  const L = ['# Accuracy audit (independent verification)', '',
    'Method: the tool\'s figure (companyfacts-based pipeline, latest fiscal year) is compared with the number printed in the **10-K\'s own financial-statement tables**, read from the filing HTML by `lib/audit/statements.js` (no XBRL facts used).',
    'USD figures MATCH when equal after the statement\'s own rounding (+/- 0.51 of the presentation unit); per-share figures when equal to the cent. `EXPLAINED` = the filing does not present the line and the tool value is DERIVED with an independently checked input. A ticker is reported **VERIFIED** only if all 8 figures are MATCH or EXPLAINED.', ''];
  const sum = [];
  const body = [];
  for (const f of files) {
    const d = JSON.parse(fs.readFileSync(path.join(dataDir, f), 'utf8'));
    const n = d.figures.length;
    const good = d.figures.filter(x => x.status === 'MATCH' || x.status === 'EXPLAINED').length;
    const bad = d.figures.filter(x => !['MATCH', 'EXPLAINED'].includes(x.status));
    sum.push(`| ${d.ticker} | ${d.filing.form} ${d.filing.accession} | ${d.filing.period} | ${good}/${n} | ${bad.length ? 'NOT VERIFIED: ' + bad.map(b => `${b.label} (${b.status})`).join(', ') : 'VERIFIED'} |`);
    body.push(`## ${d.ticker} — ${d.filing.form} for the year ended ${d.filing.period} (accession ${d.filing.accession})`, '',
      '| Figure | Tool value | Filing value | Where in the filing | Result |', '|---|---|---|---|---|');
    for (const x of d.figures) {
      const isEps = x.key === 'eps' || x.key === 'dps';
      const fmt = v => (v == null ? '—' : isEps ? v.toFixed(2) : Math.abs(v) >= 1e5 ? (v / 1e6).toLocaleString('en-US', { maximumFractionDigits: 0 }) + 'm' : String(v));
      body.push(`| ${x.label} | ${fmt(x.tool)} | ${fmt(x.filing_value)} | ${(x.where || 'not found').replace(/\|/g, '/')}${x.filing_row ? '; ' + String(x.filing_row).replace(/\|/g, '/').slice(0, 120) : ''} | ${x.status}${x.note ? ' — ' + x.note.replace(/\|/g, '/') : ''} |`);
    }
    body.push('');
    if (d.notes && d.notes.length) body.push(...d.notes.map(n => '> ' + n), '');
  }
  L.push('## Summary', '', '| Ticker | Filing | Period | Matched | Status |', '|---|---|---|---|---|', ...sum, '', ...body);
  fs.writeFileSync(path.join(root, 'docs', 'audits', 'accuracy.md'), L.join('\n') + '\n');
}

if (require.main === module) {
  const tickers = process.argv.slice(2).filter(a => !a.startsWith('--')).map(s => s.toUpperCase());
  if (!tickers.length && !process.argv.includes('--render')) { console.error('usage: npm run verify -- TICKER [...]  (needs a snapshot from `npm run refresh`)'); process.exit(2); }
  let bad = 0;
  for (const t of tickers) {
    let ptr; try { ptr = JSON.parse(fs.readFileSync(path.join(snapDir, t, 'LATEST.json'), 'utf8')); } catch (e) { console.error(`${t}: no snapshot`); bad++; continue; }
    const man = JSON.parse(fs.readFileSync(path.join(ptr.dir, 'manifest.json'), 'utf8'));
    const k = man.files.find(f => /^10-k-/.test(f.name));
    if (!k) { console.error(`${t}: no 10-K in snapshot`); bad++; continue; }
    const facts = JSON.parse(fs.readFileSync(path.join(ptr.dir, 'companyfacts.json'), 'utf8'));
    const sub = JSON.parse(fs.readFileSync(path.join(ptr.dir, 'submissions.json'), 'utf8'));
    const html = fs.readFileSync(path.join(ptr.dir, k.name), 'utf8');
    const fin = buildFinWithFace(facts, sub, 5, html); // same function the memo pipeline uses
    const res = readFiling(html, fin);
    const rec = { ticker: t, filing: { form: k.form, accession: k.accession, period: k.period, filed: k.filed, file: k.name, sha256: k.sha256 }, tool_period_end: fin.years[0].end, ...res, notes: [] };
    if (fin.years[0].end !== k.period) rec.notes.push(`Tool latest fiscal year end ${fin.years[0].end} differs from the 10-K period ${k.period}.`);
    fs.writeFileSync(path.join(dataDir, t + '.json'), JSON.stringify(rec, null, 2));
    const g = rec.figures.filter(x => x.status === 'MATCH' || x.status === 'EXPLAINED').length;
    console.log(`${t.padEnd(5)} ${g}/${rec.figures.length} match/explained` + rec.figures.filter(x => !['MATCH', 'EXPLAINED'].includes(x.status)).map(x => `\n      ${x.label}: ${x.status} tool=${x.tool} filing=${x.filing_value} (${x.where || 'not found'})`).join(''));
    if (g < rec.figures.length) bad++;
  }
  render();
  process.exit(bad ? 1 : 0);
}
module.exports = { readFiling };
