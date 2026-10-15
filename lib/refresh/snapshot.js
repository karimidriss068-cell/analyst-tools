'use strict';
// Timestamped snapshots of everything the memo is built from, each file tied to its SEC accession number, plus "what's new" detection.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');
const pad10 = c => String(c).padStart(10, '0');
const accPath = a => String(a).replace(/-/g, '');
const stamp = d => d.toISOString().replace(/[:.]/g, '-');

function filingRows(sub) {
  const r = sub.filings && sub.filings.recent;
  if (!r) return [];
  return r.form.map((f, i) => ({ form: f, filed: r.filingDate[i], reportDate: r.reportDate[i], accession: r.accessionNumber[i], primaryDoc: r.primaryDocument[i], items: r.items ? r.items[i] : '' }));
}
const archiveUrl = (cik, accn, doc) => `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accPath(accn)}/${doc || ''}`;

// Exhibits of an earnings 8-K from the filing index page (EX-99.1 press release, EX-99.2 usually the presentation).
function exhibitsFromIndex(html, typeRe = /EX-99(?:\.\d+)?/i) {
  const out = [];
  for (const tr of String(html).match(/<tr[\s\S]*?<\/tr>/gi) || []) {
    const type = (new RegExp('>\\s*(' + typeRe.source + ')\\s*<', 'i').exec(tr) || [])[1];
    const href = (/href="(?:\/ix\?doc=)?(\/Archives\/edgar\/data\/[^"]+\.(?:htm|html|pdf|txt))"/i.exec(tr) || [])[1];
    if (type && href) out.push({ type: type.toUpperCase(), url: 'https://www.sec.gov' + href });
  }
  return out;
}

// What's new = filings in the current submissions list that the previous snapshot had not seen (+ whether companyfacts changed).
function whatsNew(prev, rows, factsSha) {
  const known = new Set((prev && prev.known_accessions) || []);
  const fresh = prev ? rows.filter(r => !known.has(r.accession)).filter(r => ['10-K', '10-Q', '8-K', '10-K/A', '10-Q/A', 'DEF 14A', '20-F', '6-K'].includes(r.form)) : [];
  return { first_snapshot: !prev, previous: prev ? prev.taken_at : null, new_filings: fresh.map(r => ({ form: r.form, filed: r.filed, items: r.items || null, accession: r.accession })), companyfacts_changed: prev ? (prev.companyfacts_sha256 !== factsSha) : null };
}

async function takeSnapshot({ ticker, fetcher, outDir, now = () => new Date(), maxExhibits = 4 }) {
  const t0 = now();
  const tick = String(ticker).toUpperCase().replace(/[^A-Z0-9.-]/g, '').replace(/\./g, '-');
  const tm = (await fetcher.json('https://www.sec.gov/files/company_tickers.json')).json;
  const hit = Object.values(tm).find(x => String(x.ticker).toUpperCase() === tick);
  if (!hit) throw new Error(`ticker ${tick} not found in SEC company_tickers.json`);
  let cik = pad10(hit.cik_str);
  const dir = path.join(outDir, tick, stamp(t0));
  fs.mkdirSync(dir, { recursive: true });
  const files = [];
  const save = (name, res, extra = {}) => {
    fs.writeFileSync(path.join(dir, name), res.body);
    files.push({ name, url: res.url, bytes: res.body.length, sha256: sha256(res.body), etag: res.etag || null, from_cache_304: !!res.fromCache, fetched_at: res.fetchedAt || null, ...extra });
  };
  let subR = await fetcher.json(`https://data.sec.gov/submissions/CIK${cik}.json`);
  let rows = filingRows(subR.json);
  // Holding-company reorganisations (XOM 2026): the ticker maps to a new CIK with no 10-K while the periodic reports are still filed under the
  // old registrant's accession prefix. Follow that prefix when its CIK has 10-Ks, and say so in the manifest (same rule as providers/edgar.js).
  let successorOf = null;
  if (!rows.some(r => /^10-K/.test(r.form))) {
    const q = rows.find(r => /^10-[KQ]/.test(r.form));
    const pre = q ? pad10(q.accession.split('-')[0]) : null;
    if (pre && pre !== cik) {
      try {
        const pr = await fetcher.json(`https://data.sec.gov/submissions/CIK${pre}.json`);
        if (filingRows(pr.json).some(r => /^10-K/.test(r.form))) { successorOf = { ticker_cik: cik, ticker_name: subR.json.name, used_cik: pre, used_name: pr.json.name, evidence: `latest ${q.form} ${q.accession} carries the accession prefix of CIK ${pre}` }; cik = pre; subR = pr; rows = filingRows(pr.json); }
      } catch (err) { /* keep the ticker's own CIK */ }
    }
  }
  save('submissions.json', subR);
  // companyfacts (4 MB) has no ETag: reuse the cached copy (<= 24 h old) only when the newest accession is unchanged since the last snapshot
  let prevPtr = null;
  try { prevPtr = JSON.parse(fs.readFileSync(path.join(outDir, tick, 'LATEST.json'), 'utf8')); } catch (err) { prevPtr = null; }
  const unchanged = !!(prevPtr && prevPtr.known_accessions && rows.length && prevPtr.known_accessions[0] === rows[0].accession);
  const factsR = await fetcher.get(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`, { maxAgeMs: unchanged ? 24 * 3600e3 : 0 });
  save('companyfacts.json', factsR, { reused_no_new_filings: !!factsR.reusedByAge });
  const k = rows.find(r => r.form === '10-K'), q = rows.find(r => r.form === '10-Q'), e = rows.find(r => r.form === '8-K' && /(^|,)2\.02(,|$)/.test(r.items || ''));
  const accessions = { latest_10k: k && k.accession, latest_10q: q && q.accession, latest_earnings_8k: e && e.accession };
  const notes = [];
  for (const [label, r] of [['10-K', k], ['10-Q', q]]) {
    if (!r) { notes.push(`no ${label} in the recent filings list`); continue; }
    try { save(`${label.toLowerCase()}-${r.accession}.htm`, await fetcher.get(archiveUrl(cik, r.accession, r.primaryDoc)), { accession: r.accession, form: r.form, filed: r.filed, period: r.reportDate }); }
    catch (err) { notes.push(`${label} ${r.accession} not downloaded: ${err.message}`); continue; }
    // 10-K filers that incorporate the financial statements by reference (IBM): the statements live in Exhibit 13
    if (label === '10-K') {
      try {
        const idx = await fetcher.text(archiveUrl(cik, r.accession, `${r.accession}-index.htm`));
        for (const x of exhibitsFromIndex(idx.text, /EX-13(?:\.\d+)?/i).slice(0, 2)) {
          save(`10-k-${r.accession}-${x.type.toLowerCase().replace('.', '')}${path.extname(x.url) || '.htm'}`, await fetcher.get(x.url), { accession: r.accession, form: '10-K', filed: r.filed, period: r.reportDate, exhibit: x.type, role: 'annual report exhibit (financial statements incorporated by reference)' });
        }
      } catch (err) { notes.push(`10-K exhibit 13 not downloaded: ${err.message}`); }
    }
  }
  if (e) {
    try {
      const idx = await fetcher.text(archiveUrl(cik, e.accession, `${e.accession}-index.htm`));
      const ex = exhibitsFromIndex(idx.text).slice(0, maxExhibits);
      if (!ex.length) notes.push(`8-K ${e.accession}: no EX-99 exhibits found on the filing index`);
      for (const x of ex) {
        try { save(`8k-${e.accession}-${x.type.toLowerCase().replace('.', '')}${path.extname(x.url) || '.htm'}`, await fetcher.get(x.url), { accession: e.accession, form: '8-K', filed: e.filed, exhibit: x.type, role: x.type === 'EX-99.1' ? 'earnings press release' : x.type === 'EX-99.2' ? 'presentation / supplementary' : 'exhibit' }); }
        catch (err) { notes.push(`8-K exhibit ${x.type} not downloaded: ${err.message}`); }
      }
    } catch (err) { notes.push(`8-K ${e.accession} index not read: ${err.message}`); }
  } else notes.push('no 8-K with Item 2.02 in the recent filings list');

  const latestFile = path.join(outDir, tick, 'LATEST.json');
  let prev = null;
  try { prev = JSON.parse(fs.readFileSync(latestFile, 'utf8')); } catch (err) { prev = null; }
  const periods = [q && q.reportDate, k && k.reportDate].filter(Boolean).sort();
  const manifest = {
    schema: 'analyst-tools-snapshot/1', ticker: tick, cik, name: subR.json.name, successor_of: successorOf, taken_at: t0.toISOString(), dir, accessions,
    data_through: periods.length ? periods[periods.length - 1] : null,
    companyfacts_sha256: sha256(factsR.body), known_accessions: rows.map(r => r.accession), files, notes,
  };
  manifest.whats_new = whatsNew(prev, rows, manifest.companyfacts_sha256);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  fs.writeFileSync(latestFile, JSON.stringify({ taken_at: manifest.taken_at, dir, known_accessions: manifest.known_accessions, companyfacts_sha256: manifest.companyfacts_sha256, accessions }, null, 2));
  return manifest;
}

// watchlist file: one or many tickers per line, '#' starts a comment (whole line or trailing)
function parseWatchlist(text) {
  return String(text).split(/\r?\n/).map(l => l.replace(/#.*/, '')).join(' ').split(/[\s,]+/).map(x => x.trim().toUpperCase()).filter(x => /^[A-Z][A-Z0-9.-]{0,9}$/.test(x));
}

module.exports = { parseWatchlist, takeSnapshot, whatsNew, exhibitsFromIndex, filingRows, sha256 };
