'use strict';
// YoY 10-K filing diff: prior FY vs current for the same CIK.
// Diffs Item 1A risk-factor headings and critical accounting / significant estimates sections.
// Never invents severity labels or numbers; missing sections return not-found with a reason.
const { filingRows, itemSection } = require('../filings');
const D = require('./doc');
const { classifyRiskHeadings, wordSimilarity } = require('./diff');
const { clip } = require('../text');

const PARA_MODIFY_THRESHOLD = 0.70;
const MAX_PARA = 40;
const MAX_CA_HEADINGS = 30;

// ---------------------------------------------------------------------------
// 10-K pair selection (newest two distinct report periods)
// ---------------------------------------------------------------------------
function tenKRows(sub) {
  const rows = filingRows(sub);
  const byPeriod = new Map();
  for (const r of rows) {
    if (r.form !== '10-K' && r.form !== '10-K/A') continue;
    const key = r.reportDate || r.filed || r.accession;
    const prev = byPeriod.get(key);
    // Prefer original 10-K over amendment for the same period
    if (!prev) byPeriod.set(key, r);
    else if (prev.form === '10-K/A' && r.form === '10-K') byPeriod.set(key, r);
  }
  return [...byPeriod.values()].sort((a, b) =>
    String(b.reportDate || b.filed || '').localeCompare(String(a.reportDate || a.filed || ''))
  );
}

function pickCurrentAndPrior10K(sub) {
  const list = tenKRows(sub);
  if (!list.length) return { ok: false, reason: 'No 10-K found in the recent filings list on EDGAR.' };
  if (list.length < 2) {
    return {
      ok: false,
      reason: 'Only one 10-K period found in the recent filings list; prior-year 10-K not available for YoY diff.',
      current: list[0],
      prior: null,
      list,
    };
  }
  return { ok: true, current: list[0], prior: list[1], list };
}

async function load10KRow(prov, ent, row) {
  if (!row) return { ok: false, reason: 'No filing row provided.' };
  const links = D.filingLinks(ent.cik, row.accession, row.primaryDoc);
  if (!links.doc) return { ok: false, reason: 'Primary document URL not available for accession ' + row.accession, row, links };
  let html;
  try { html = await prov.getDocumentHtml(links.doc); }
  catch (e) { return { ok: false, reason: 'Could not fetch the 10-K document: ' + e.message, row, links }; }
  return { ok: true, row, links, html, form: row.form, filed: row.filed, period: row.reportDate };
}

function metaOf(doc) {
  if (!doc || !doc.ok) return null;
  return {
    accession: doc.row.accession,
    form: doc.form,
    filed: doc.filed,
    period: doc.period,
    url: doc.links && doc.links.doc ? doc.links.doc : null,
  };
}

// ---------------------------------------------------------------------------
// Critical accounting / significant estimates extraction
// ---------------------------------------------------------------------------
const CA_START = D.spaced('critical accounting estimates', 'gi', true);
const CA_START2 = D.spaced('critical accounting policies and estimates', 'gi', true);
const CA_START3 = D.spaced('critical accounting policies', 'gi', true);
const CA_START4 = D.spaced('significant accounting estimates', 'gi', true);
const CA_START5 = /significant\s+estimates/gi;

// End markers: next Item / Note / major MD&A section (keep lenient)
const CA_END = /item[\s\u0001\u0002]*\d|[nN]ote[\s\u0001\u0002]*\d|quantitative\s+and\s+qualitative\s+disclosures|controls\s+and\s+procedures|financial\s+statements|recently\s+issued\s+accounting|new\s+accounting\s+pronouncements/i;

function findCriticalSection(marked) {
  const tries = [
    { re: CA_START2, label: 'Critical Accounting Policies and Estimates' },
    { re: CA_START, label: 'Critical Accounting Estimates' },
    { re: CA_START3, label: 'Critical Accounting Policies' },
    { re: CA_START4, label: 'Significant Accounting Estimates' },
    { re: CA_START5, label: 'Significant Estimates' },
  ];
  for (const t of tries) {
    const sec = itemSection(marked, t.re, CA_END, 200);
    if (sec && sec.length >= 200) return { label: t.label, sec };
  }
  return null;
}

function boldLines(sec) {
  const items = [];
  const seen = new Set();
  for (const line of sec.split('\n')) {
    const ln = line.trim();
    if (!ln.includes('\u0001')) continue;
    const plain = ln.replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ').trim();
    const boldChars = [...ln.matchAll(/\u0001([^\u0002]*)\u0002/g)].reduce((s, m) => s + m[1].length, 0);
    let head = plain;
    if (boldChars < 0.6 * plain.length) {
      const m = ln.replace(/^[*\u2022\s]+/, '').match(/^\u0001([^\u0002]*)\u0002/);
      if (!m) continue;
      head = m[1].replace(/\s+/g, ' ').trim();
    }
    // Sub-headings in CAE are often short titles (not full risk sentences)
    if (head.length < 8 || head.length > 200) continue;
    if (/^(item|part|note)\s/i.test(head)) continue;
    if (/critical accounting|significant (accounting )?estimates/i.test(head) && head.length < 60) continue;
    const key = head.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(head.replace(/\.$/, ''));
  }
  return items;
}

function paragraphsOf(sec, max = MAX_PARA) {
  const plain = sec.replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ').trim();
  // Split on sentence-ish / paragraph breaks already collapsed to spaces — use period boundaries
  const parts = plain.split(/(?<=[.!?])\s+(?=[A-Z])/).map(p => p.trim()).filter(p => p.length >= 40);
  const out = [], seen = new Set();
  for (const p of parts) {
    const key = p.toLowerCase().slice(0, 80);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
    if (out.length >= max) break;
  }
  return out;
}

function extractCriticalAccounting(doc) {
  if (!doc || !doc.html) {
    return { found: false, heading: null, headings: [], paragraphs: [], reason: 'No 10-K document HTML available.' };
  }
  const marked = D.markedOf(doc);
  const hit = findCriticalSection(marked);
  if (!hit) {
    return {
      found: false, heading: null, headings: [], paragraphs: [],
      reason: 'Critical accounting / significant estimates section was not located in the 10-K text.',
    };
  }
  const headings = boldLines(hit.sec).slice(0, MAX_CA_HEADINGS);
  const paragraphs = paragraphsOf(hit.sec);
  return {
    found: true,
    heading: hit.label,
    headings,
    paragraphs,
    excerpt: clip(hit.sec.replace(/[\u0001\u0002]/g, '').replace(/\s+/g, ' ').trim(), 400),
    reason: headings.length ? null : 'Section found but no bold sub-headings identified reliably.',
  };
}

// ---------------------------------------------------------------------------
// Full extract from one filing document
// ---------------------------------------------------------------------------
function extractFromDoc(doc, { maxRisks = 12 } = {}) {
  if (!doc || !doc.ok) {
    return {
      ok: false,
      reason: (doc && doc.reason) || '10-K document not available.',
      meta: null,
      risk_headings: { items: [], reason: (doc && doc.reason) || 'not found' },
      accounting_policies: null,
      critical_accounting: { found: false, heading: null, headings: [], paragraphs: [], reason: (doc && doc.reason) || 'not found' },
    };
  }
  const risks = D.riskHeadings(doc, maxRisks);
  const policies = D.accountingPolicies(doc, 400);
  const ca = extractCriticalAccounting(doc);
  return {
    ok: true,
    reason: null,
    meta: metaOf(doc),
    risk_headings: risks,
    accounting_policies: policies,
    critical_accounting: ca,
  };
}

// ---------------------------------------------------------------------------
// Diff two extracts (pure; no network)
// ---------------------------------------------------------------------------
function classifyParagraphs(priorList, curList) {
  const same = [], modified = [], added = [], removed = [];
  const matchedPrior = new Set(), matchedCur = new Set();

  for (let i = 0; i < priorList.length; i++) {
    for (let j = 0; j < curList.length; j++) {
      if (matchedCur.has(j)) continue;
      if (priorList[i].toLowerCase() === curList[j].toLowerCase()) {
        same.push(curList[j]);
        matchedPrior.add(i);
        matchedCur.add(j);
        break;
      }
    }
  }

  const unmatchedPrior = priorList.filter((_, i) => !matchedPrior.has(i));
  const unmatchedCur = curList.filter((_, j) => !matchedCur.has(j));
  const usedCur = new Set();

  for (const p of unmatchedPrior) {
    let bestScore = 0, bestCur = null;
    for (const c of unmatchedCur) {
      if (usedCur.has(c)) continue;
      const score = wordSimilarity(p, c);
      if (score > bestScore) { bestScore = score; bestCur = c; }
    }
    if (bestScore >= PARA_MODIFY_THRESHOLD && bestCur) {
      modified.push({ prior: p, now: bestCur, similarity: parseFloat(bestScore.toFixed(2)) });
      usedCur.add(bestCur);
    } else {
      removed.push(p);
    }
  }
  for (const c of unmatchedCur) {
    if (!usedCur.has(c)) added.push(c);
  }
  return { same_count: same.length, modified, added, removed };
}

function diffExtracts(priorEx, curEx) {
  const riskPrior = (priorEx && priorEx.risk_headings && priorEx.risk_headings.items) || [];
  const riskCur = (curEx && curEx.risk_headings && curEx.risk_headings.items) || [];
  const riskDiff = classifyRiskHeadings(riskPrior, riskCur);

  const caPrior = (priorEx && priorEx.critical_accounting) || { found: false, headings: [], paragraphs: [] };
  const caCur = (curEx && curEx.critical_accounting) || { found: false, headings: [], paragraphs: [] };

  let caHeadings = { same_count: 0, modified: [], added: [], removed: [] };
  let caParas = { same_count: 0, modified: [], added: [], removed: [] };
  let caReason = null;

  if (!caPrior.found && !caCur.found) {
    caReason = 'Critical accounting / significant estimates section could not be located by this reader in either 10-K (an extraction limit, not a statement that the 10-K lacks one).';
  } else if (!caPrior.found) {
    caReason = 'Critical accounting section not found in the prior 10-K' + (caPrior.reason ? ' (' + caPrior.reason + ')' : '') + '.';
    caHeadings = classifyRiskHeadings([], caCur.headings || []);
    caParas = classifyParagraphs([], caCur.paragraphs || []);
  } else if (!caCur.found) {
    caReason = 'Critical accounting section not found in the current 10-K' + (caCur.reason ? ' (' + caCur.reason + ')' : '') + '.';
    caHeadings = classifyRiskHeadings(caPrior.headings || [], []);
    caParas = classifyParagraphs(caPrior.paragraphs || [], []);
  } else {
    caHeadings = classifyRiskHeadings(caPrior.headings || [], caCur.headings || []);
    caParas = classifyParagraphs(caPrior.paragraphs || [], caCur.paragraphs || []);
  }

  const polPrior = priorEx && priorEx.accounting_policies;
  const polCur = curEx && curEx.accounting_policies;
  let accounting_policies = { changed: false, prior: null, now: null, reason: null };
  if (!polPrior && !polCur) {
    accounting_policies.reason = 'Accounting policies (Note 1 / significant accounting policies) could not be located by this reader in either 10-K (an extraction limit, not a statement that the 10-K lacks them).';
  } else if (!polPrior) {
    accounting_policies = { changed: true, prior: null, now: clip(polCur, 120), reason: 'Accounting policies excerpt not found in the prior 10-K.' };
  } else if (!polCur) {
    accounting_policies = { changed: true, prior: clip(polPrior, 120), now: null, reason: 'Accounting policies excerpt not found in the current 10-K.' };
  } else {
    const changed = polPrior.replace(/\s+/g, ' ').toLowerCase() !== polCur.replace(/\s+/g, ' ').toLowerCase();
    accounting_policies = {
      changed,
      prior: clip(polPrior, 120),
      now: clip(polCur, 120),
      reason: changed ? null : 'Accounting policies head text unchanged between the two filings.',
    };
  }

  const riskReason =
    (!riskPrior.length && priorEx && priorEx.risk_headings && priorEx.risk_headings.reason)
      ? priorEx.risk_headings.reason
      : (!riskCur.length && curEx && curEx.risk_headings && curEx.risk_headings.reason)
        ? curEx.risk_headings.reason
        : null;

  return {
    ok: true,
    // Note: no severity ranking — order and add/remove only
    risk_headings: {
      ...riskDiff,
      prior_count: riskPrior.length,
      current_count: riskCur.length,
      reason: riskReason,
    },
    critical_accounting: {
      prior_found: !!caPrior.found,
      current_found: !!caCur.found,
      prior_heading: caPrior.heading || null,
      current_heading: caCur.heading || null,
      headings: caHeadings,
      paragraphs: {
        same_count: caParas.same_count,
        modified_count: caParas.modified.length,
        added: caParas.added.map(p => clip(p, 160)),
        removed: caParas.removed.map(p => clip(p, 160)),
        // Keep a few modified samples for display; full text can be long
        modified: caParas.modified.slice(0, 8).map(m => ({
          prior: clip(m.prior, 160),
          now: clip(m.now, 160),
          similarity: m.similarity,
        })),
      },
      reason: caReason,
    },
    accounting_policies,
  };
}

// ---------------------------------------------------------------------------
// End-to-end: fetch prior + current 10-K and diff
// ---------------------------------------------------------------------------
async function compare10Ks(prov, ent, sub, opts = {}) {
  const maxRisks = opts.maxRisks != null ? opts.maxRisks : 12;
  const pick = pickCurrentAndPrior10K(sub);
  if (!pick.ok) {
    return {
      ok: false,
      reason: pick.reason,
      current: pick.current ? { accession: pick.current.accession, form: pick.current.form, filed: pick.current.filed, period: pick.current.reportDate } : null,
      prior: null,
      risk_headings: null,
      critical_accounting: null,
      accounting_policies: null,
    };
  }

  // Reuse a already-fetched current 10-K when the caller has one (e.g. risks stage).
  const curDocP = (opts.currentDoc && opts.currentDoc.ok
    && opts.currentDoc.row && opts.currentDoc.row.accession === pick.current.accession)
    ? Promise.resolve(opts.currentDoc)
    : load10KRow(prov, ent, pick.current);
  const [curDoc, priorDoc] = await Promise.all([
    curDocP,
    load10KRow(prov, ent, pick.prior),
  ]);

  if (!curDoc.ok && !priorDoc.ok) {
    return {
      ok: false,
      reason: 'Could not fetch current or prior 10-K: current=' + curDoc.reason + '; prior=' + priorDoc.reason,
      current: null,
      prior: null,
      risk_headings: null,
      critical_accounting: null,
      accounting_policies: null,
    };
  }
  if (!curDoc.ok) {
    return {
      ok: false,
      reason: 'Could not fetch current 10-K: ' + curDoc.reason,
      current: null,
      prior: metaOf(priorDoc),
      risk_headings: null,
      critical_accounting: null,
      accounting_policies: null,
    };
  }
  if (!priorDoc.ok) {
    return {
      ok: false,
      reason: 'Could not fetch prior 10-K: ' + priorDoc.reason,
      current: metaOf(curDoc),
      prior: null,
      risk_headings: null,
      critical_accounting: null,
      accounting_policies: null,
    };
  }

  const priorEx = extractFromDoc(priorDoc, { maxRisks });
  const curEx = extractFromDoc(curDoc, { maxRisks });
  const diff = diffExtracts(priorEx, curEx);

  return {
    ok: true,
    reason: null,
    current: metaOf(curDoc),
    prior: metaOf(priorDoc),
    extracts: { prior: priorEx, current: curEx },
    ...diff,
    note: 'YoY Item 1A / critical-accounting diff from two 10-K primary documents. Heading order is the company\'s; it is not a severity ranking. Not investment advice.',
  };
}

module.exports = {
  tenKRows,
  pickCurrentAndPrior10K,
  load10KRow,
  extractFromDoc,
  extractCriticalAccounting,
  diffExtracts,
  classifyParagraphs,
  compare10Ks,
};
