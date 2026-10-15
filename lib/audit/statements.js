'use strict';
// INDEPENDENT reader of a 10-K's primary financial statements straight from the filing HTML tables (not from XBRL facts or companyfacts).
// Used only by the accuracy audit: it locates the income statement, balance sheet and cash-flow statement, reads row labels and the
// latest-year column, and records which table/heading each figure came from.
const ENT = { '&amp;': '&', '&#38;': '&', '&nbsp;': ' ', '&#160;': ' ', '&lt;': '<', '&gt;': '>', '&#8212;': '-', '&#8211;': '-', '&#8217;': "'", '&#8220;': '"', '&#8221;': '"', '&#58;': ':', '&#36;': '$' };
const dec = s => String(s).replace(/&#?\w+;/g, m => (m in ENT ? ENT[m] : (/^&#(\d+);$/.test(m) ? String.fromCharCode(Number(RegExp.$1)) : ' ')));
const cellText = s => dec(String(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function parseNum(s) {
  let t = String(s).replace(/[$\s,]/g, '');
  if (/^[-–—]+$/.test(t)) return 0;
  const neg = /^\(/.test(t) || /^-/.test(t);
  t = t.replace(/[()\-]/g, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return (neg ? -1 : 1) * Number(t);
}

function tables(html) {
  const out = [];
  const re = /<table\b[\s\S]*?<\/table>/gi;
  let m;
  while ((m = re.exec(html))) {
    const rows = (m[0].match(/<tr\b[\s\S]*?<\/tr>/gi) || []).map(tr => (tr.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || []).map(cellText).filter(x => x !== '' && x !== '$' && x !== '%' && x !== ')'));
    const before = dec(html.slice(Math.max(0, m.index - 3500), m.index).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
    out.push({ index: out.length, rows: rows.filter(r => r.length), before, pos: m.index });
  }
  return out;
}

const normLabel = l => String(l).replace(/\s*\((notes?|note)\s[^)]*\)/gi, '').replace(/\s*\(\d\)/g, '').replace(/\s+\d$/, '').replace(/\s*\([a-z]\)(,\s*\([a-z]\))*/gi, '').replace(/\s+/g, ' ').trim();
const hasRow = (t, re) => t.rows.some(r => re.test(normLabel(r[0])));
const KINDS = {
  income: t => hasRow(t, /^net (income|earnings|profit)|^net \(loss\)|^net income \(loss\)|^profit\b/i) && hasRow(t, /diluted|per (common )?share/i) && hasRow(t, /revenue|sales/i),
  balance: t => (hasRow(t, /^total assets/i) && hasRow(t, /^total liabilities|liabilities and (share|stock)holders|total (share|stock)holders/i)) || (hasRow(t, /^cash and cash equivalents/i) && hasRow(t, /^total current liabilities/i) && hasRow(t, /total equity|(share|stock)holders'? equity/i)),
  cashflow: t => hasRow(t, /operating activities|from operations\b|operations$/i) && hasRow(t, /investing/i), // financing may continue on the next page/table
};

function yearsOf(t) {
  let best = null;
  for (const r of t.rows.slice(0, 10)) {
    const ys = r.map(c => (/\b(19|20)\d\d\b/.exec(c) || [])[0]).filter(Boolean).map(Number);
    if (ys.length >= 2 && (!best || ys.length > best.length)) best = ys;
  }
  return best;
}
function scaleOf(t) {
  const hay = (t.rows.slice(0, 4).map(r => r.join(' ')).join(' ') + ' ' + String(t.before || '').slice(-1200)).toLowerCase();
  const m = /in (millions|thousands|billions)/.exec(hay) || /\((millions|thousands)\b/.exec(hay) || /(millions|thousands|billions) of (u\.s\. )?dollars/.exec(hay) || /\$ ?(millions|thousands)/.exec(hay);
  return m ? { millions: 1e6, thousands: 1e3, billions: 1e9 }[m[1]] : null;
}
function headingOf(t) {
  const m = [...String(t.before || '').matchAll(/(consolidated[^.]{0,80}?(statements?|balance sheets?)[^.]{0,40})/gi)].pop();
  return m ? m[1].trim() : null;
}

// choose, per statement kind, the matching table with the most rows (statements are longer than MD&A summaries)
function findStatements(html) {
  const ts = tables(html);
  const quarterly = t => /three months ended|quarterly financial|quarter ended/i.test(t.rows.slice(0, 4).map(r => r.join(' ')).join(' ') + ' ' + String(t.before || '').slice(-300));
  const out = {};
  for (const [k, test] of Object.entries(KINDS)) {
    const HEAD = { income: /consolidated (statements? of (operations|income|earnings))|consolidated income statements?|consolidated statements? of (net )?(income|earnings)/i, balance: /consolidated (balance sheets?|statements? of (financial position|condition))/i, cashflow: /consolidated statements? of cash flows?/i };
    const head = t => HEAD[k].test(t.before.slice(-700) + ' ' + t.rows.slice(0, 3).map(r => r.join(' ')).join(' '));
    const full = t => (t.rows.length >= 12 ? 1 : 0); // MD&A summaries have a handful of rows; primary statements have a dozen or more
    const c = ts.filter(t => test(t) && !quarterly(t)).sort((a, b) => (full(b) - full(a)) || (head(b) - head(a)) || (b.rows.length - a.rows.length))[0];
    if (c && k === 'cashflow' && !hasRow(c, /financing/i)) {
      // statement split across a page break (e.g. PepsiCo): append the next table when it carries the financing section
      const nxt = ts[c.index + 1];
      if (nxt && hasRow(nxt, /financing/i)) out[k] = { table: { ...c, rows: c.rows.concat(nxt.rows.filter(r => !/^(19|20)\d\d$/.test(r[0]))) }, years: yearsOf(c), scale: scaleOf(c), heading: headingOf(c), merged_with_next_table: true };
      else out[k] = { table: c, years: yearsOf(c), scale: scaleOf(c), heading: headingOf(c) };
    } else if (c) out[k] = { table: c, years: yearsOf(c), scale: scaleOf(c), heading: headingOf(c) };
  }
  return { statements: out, tables: ts };
}

// value of the latest-year column for the first row whose label matches one of `labels`
function readRow(stmt, labels, { skip } = {}) {
  if (!stmt) return null;
  const { table, years } = stmt;
  const latestIdx = years ? years.indexOf(Math.max(...years)) : 0;
  for (const re of labels) {
    for (const r of table.rows) {
      const lab = normLabel(r[0]);
      if (!re.test(lab) || (skip && skip.test(lab))) continue;
      const nums = valuesOf(r, years);
      if (!nums.length) continue;
      const v = nums[Math.min(latestIdx, nums.length - 1)];
      return { label: r[0], value: v, all: nums, matched: String(re) };
    }
  }
  return null;
}

// numbers of a row for the statement's year columns; drops leading note-reference integers (e.g. XOM's "Note Reference Number" column)
function valuesOf(r, years) {
  let nums = r.slice(1).map(parseNum).filter(x => x !== null);
  if (years && nums.length > years.length) {
    const extra = nums.length - years.length;
    if (nums.slice(0, extra).every(x => Number.isInteger(x) && x >= 0 && x < 100)) nums = nums.slice(extra);
  }
  return nums;
}

function describe(stmt) { return stmt ? { table_index: stmt.table.index, heading: stmt.heading, years: stmt.years, scale: stmt.scale, rows: stmt.table.rows.length } : null; }

const tableStmt = t => ({ table: t, years: yearsOf(t), scale: scaleOf(t), heading: headingOf(t) });
// Diluted EPS: rows are often "Net income ..." under a header such as "Earnings per common share--diluted:" (no numbers on the header row)
function readDilutedEps(stmt) {
  if (!stmt) return null;
  const { table, years } = stmt;
  const latestIdx = years ? years.indexOf(Math.max(...years)) : 0;
  const numsOf = r => valuesOf(r, years);
  const val = r => { const n = numsOf(r); return n.length ? n[Math.min(latestIdx, n.length - 1)] : null; };
  const perShare = r => { const v = val(r); return v !== null && Math.abs(v) < 1000; }; // share counts are not per-share amounts
  // 1) a numeric row whose own label says diluted / dilution
  for (const r of table.rows) { const l = normLabel(r[0]); if (/dilut/i.test(l) && !/shares|weighted|average number/i.test(l) && numsOf(r).length && perShare(r)) return { label: r[0], value: val(r), how: 'row label' }; }
  // 2) header row (no numbers) mentioning diluted, then the section's "Total" / "Net income" row (else the first numeric row)
  for (let i = 0; i < table.rows.length; i++) {
    const r = table.rows[i];
    if (numsOf(r).length === 0 && /dilut/i.test(r[0])) {
      const sec = [];
      for (let j = i + 1; j < table.rows.length; j++) { const rr = table.rows[j]; if (numsOf(rr).length === 0 && sec.length) break; if (numsOf(rr).length && perShare(rr) && !/shares|weighted/i.test(rr[0])) sec.push(rr); }
      const pick = sec.find(x => /^total$|^net (income|earnings)/i.test(normLabel(x[0]))) || sec[0];
      if (pick) return { label: pick[0] + ' (under "' + r[0] + '")', value: val(pick), how: 'header section' };
    }
  }
  return null;
}

// Dividends per share, in order of reliability:
//  1. a numeric row "dividends ... per share" in a table with year columns (value of the latest-year column)
//  2. an amount list newest-first in a label or prose: "($5.80, $4.80 and $4.10 per share for 2025, 2024 and 2023)"
//  3. equity-statement rows with the amount in the label "Cash dividends paid ($5.14 per share)" (oldest..latest; last row = latest)
//  4. prose "dividends declared per common share totaled $6.65 in 2025"
function readDividendPerShare(tables, htmlText, latestYear) {
  // 1
  for (const t of tables) {
    const stm = tableStmt(t);
    if (!stm.years) continue;
    const idx = stm.years.indexOf(Math.max(...stm.years));
    for (const r of t.rows) {
      const l = normLabel(r[0]);
      if (/dividend/i.test(l) && /per (common )?share/i.test(l) && !/growth|rate|yield|payout|ratio|increase|percent/i.test(l) && !/\$\s*\d/.test(l.replace(/\$\s+/g, '$'))) {
        const nums = valuesOf(r, stm.years);
        if (nums.length === stm.years.length && nums[Math.min(idx, nums.length - 1)] > 0 && nums[Math.min(idx, nums.length - 1)] < 1000) return { table: t.index, label: r[0], value: nums[Math.min(idx, nums.length - 1)], how: 'table row with year columns' };
      }
    }
  }
  // 2
  const listRe = /dividends?[^.$]{0,120}?(?:per (?:common )?share|\(per share)[^$]{0,40}?((?:\$\s*\d+\.\d{2,4}\s*,?\s*(?:and\s*)?){1,3})\s*(?:in|for)\s+(20\d\d)/i;
  const cands = [];
  for (const t of tables) for (const r of t.rows) if (/dividend/i.test(r[0])) cands.push({ src: 'label', table: t.index, t: r[0] });
  cands.push({ src: 'prose', table: null, t: htmlText || '' });
  for (const c of cands) {
    const m = listRe.exec(c.t.replace(/\$\s+/g, '$'));
    if (m && (!latestYear || Number(m[2]) === latestYear)) { const first = /\$(\d+\.\d{2,4})/.exec(m[1].replace(/\$\s+/g, '$')); if (first) return { table: c.table, label: (c.src === 'prose' ? 'MD&A/notes text: "' : 'label: "') + m[0].replace(/\s+/g, ' ').slice(0, 140) + '"', value: Number(first[1]), how: c.src === 'prose' ? 'prose (newest-first list)' : 'amount list in label' }; }
  }
  // 2c "Dividends per share of common stock of $5.94, $5.53 and $5.10 were declared in the years ended December 31, 2025, 2024 and 2023" /
  //    "Dividends per share were $2.27, $2.06 and $1.87 for the years ended December 31, 2025, 2024 and 2023"
  { const t2 = String(htmlText || '').replace(/\$\s+/g, '$');
    const m2 = /dividends? per (?:common )?share[^$]{0,40}\$(\d+\.\d{2,4})\s*,\s*\$\d+\.\d{2,4}(?:\s*,)?\s*and\s*\$\d+\.\d{2,4}[^.]{0,120}?(20\d\d)/i.exec(t2);
    if (m2 && (!latestYear || Number(m2[2]) === latestYear)) return { table: null, label: 'text: "' + m2[0].replace(/\s+/g, ' ').slice(0, 150) + '"', value: Number(m2[1]), how: 'prose (newest-first list)' }; }
  // 3
  const amt = /\(?\$\s*(\d+\.\d{2})\s*per\s*(?:common\s*)?share\)?/i;
  const hits = [];
  for (const t of tables) for (const r of t.rows) {
    const l = normLabel(r[0]);
    if (/dividend/i.test(l)) { const ll = l.replace(/\$\s+/g, '$'); const m = amt.exec(ll) || /per\s*(?:common\s*)?share\s*:?\s*\$(\d+\.\d{2})/i.exec(ll); if (m) hits.push({ table: t.index, label: r[0], value: Number(m[1]), how: 'amount in equity-statement label' }); }
  }
  if (hits.length) { const last = hits[hits.length - 1]; return { ...last, candidates: hits.map(h => h.value), note: 'equity statement lists oldest..latest; the last "per share" dividend row is the latest year' }; }
  // 4a "The dividends paid per share during the year ended December 31, 2025 totaled $3.2170"
  const m0 = /dividends?[^.$]{0,60}?per (?:common )?share[^.$]{0,80}?(?:year ended|fiscal year|during)[^.$]{0,40}?(20\d\d)[^$]{0,30}?(?:totaled|was|were|of)\s*\$\s*(\d+\.\d{2,4})/i.exec(htmlText || '');
  if (m0 && (!latestYear || Number(m0[1]) === latestYear)) return { table: null, label: 'MD&A text: "' + m0[0].replace(/\s+/g, ' ').slice(0, 140) + '"', value: Number(m0[2]), how: 'prose' };
  // 4
  const m = /dividends?[^.$]{0,160}?per (?:common )?share[^.$]{0,60}?\$\s*(\d+\.\d{2})\s*in\s*(20\d\d)/i.exec(htmlText || '');
  if (m && (!latestYear || Number(m[2]) === latestYear)) return { table: null, label: 'MD&A text: "' + m[0].replace(/\s+/g, ' ').slice(0, 140) + '"', value: Number(m[1]), how: 'prose' };
  return null;
}

// Independent operating-income build from the statement's own rows: total revenue minus every cost/expense row between the revenue total and the
// pre-tax line, skipping rows that are non-operating by their label (interest, other income/deductions, investment gains, equity income, FX).
const NONOP_LABEL = /net periodic benefit|other \(income\) and expense|postretirement|interest|other \(income\)|other income|other deductions|other expense|other[- ]net|non-?operating|equity (method|in)|investment (income|gain)|gain|foreign (currency|exchange)|loss on|pension/i;
function operatingIncomeRowBuild(stmt, revRegexes, pretaxRegexes) {
  if (!stmt) return null;
  const { table, years } = stmt;
  const idx = years ? years.indexOf(Math.max(...years)) : 0;
  const numsOf = r => valuesOf(r, years);
  const val = r => { const n = numsOf(r); return n.length ? n[Math.min(idx, n.length - 1)] : null; };
  let iRev = -1, iPre = -1;
  for (let i = 0; i < table.rows.length; i++) { const l = normLabel(table.rows[i][0]); if (iRev < 0 && numsOf(table.rows[i]).length && revRegexes.some(re => re.test(l))) iRev = i; }
  for (let i = 0; i < table.rows.length; i++) { const l = normLabel(table.rows[i][0]); if (numsOf(table.rows[i]).length && pretaxRegexes.some(re => re.test(l))) { iPre = i; break; } }
  if (iRev < 0 || iPre < 0 || iPre <= iRev) return null;
  // for statements that list revenue lines and then "Total revenues", start from the last revenue-total row before the first cost row
  let revRow = iRev;
  for (let i = iRev; i < iPre; i++) { const l = normLabel(table.rows[i][0]); if (/^total (net )?(revenues?|sales)/i.test(l) && numsOf(table.rows[i]).length) { revRow = i; break; } }
  let v = val(table.rows[revRow]);
  const used = [];
  for (let i = revRow + 1; i < iPre; i++) {
    const r = table.rows[i], l = normLabel(r[0]), x = val(r);
    if (x === null || /^[\d,.()\s-]+$/.test(l) || /^total (costs|operating|expenses)|^total costs and expenses|^gross (profit|margin)|^operating (income|profit|earnings)|subtotal|^total\b/i.test(l)) continue; // subtotals of rows already counted
    if (NONOP_LABEL.test(l)) continue;
    v -= x; used.push(`${l} ${x}`);
  }
  return { value: Math.round(v * 100) / 100, explain: `${normLabel(table.rows[revRow][0])} ${val(table.rows[revRow])} less ${used.join(', ')}` };
}

module.exports = { valuesOf, operatingIncomeRowBuild, findStatements, readRow, tables, parseNum, describe, cellText, tableStmt, readDilutedEps, readDividendPerShare, normLabel };
