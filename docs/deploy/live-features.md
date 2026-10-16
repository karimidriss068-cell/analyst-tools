# What the live site's server code does that this branch did not (from the saved live source only)

Source: `docs/deploy/live-source-dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn/` (production deployment of 2026-10-09, read with `vercel api`). Nothing below was taken from the other builder; it was read from that saved tree.

## 1. Real changes vs noise
Compared with this branch's starting point (commit `1be09e9`) after normalising minification and formatting (both sides minified with the same esbuild settings, short identifiers collapsed, whitespace removed). `api/` and `lib/` JavaScript files: 50 in the live tree.

| Class | Files |
|---|---|
| Identical | 14 |
| **Noise only** (same code once minification is normalised) | **7**: `lib/excel-portfolio.js, lib/memo/doc.js, lib/memo/fmt.js, lib/memo/insiders.js, lib/memo/render-docx.js, lib/providers/index.js, lib/providers/licensed-stubs.js` |
| **Functional differences** | **27** (9 of them are 2 to 8 changed lines: `api/comps, api/digest, api/health, api/mcp, lib/annual, lib/memo/diff, lib/memo/settings, lib/memo/template, lib/quarterly, lib/tearsheet`) |
| **New files** | **2**: `lib/cover-shares.js`, `lib/memo/boutique.js` |

So of the 36 files that differ, 7 are noise and 29 carry real content (27 changed, 2 new). The biggest are `lib/memo/stages.js` (116 changed lines), `lib/xbrl.js` (125), `lib/memo/docmodel.js` (119), `lib/sec.js` (109), `lib/memo/render-pdf.js` (50), `lib/memo/assemble.js`, `lib/memo/fin.js`, `lib/comps.js` (44 to 46 each).

## 2. The three features, in plain English

### Successor-registrant merging (`lib/sec.js`) - PORTED
When a company reorganises under a new holding company (ExxonMobil in 2026) the ticker moves to a new SEC registrant number (CIK) while the old registrant keeps the history. SEC then lists the newest financial data and some newer filings (such as earnings-release 8-Ks) under the new CIK only. The old code used only the old CIK, so the memo was a quarter behind. The feature registers the pair and returns the union of both records for facts and filings, newest first, every fact keeping its own accession number, and makes links to filings that exist only under the new CIK point to the new CIK's EDGAR folder. If the new record cannot be fetched, the old record is used. **Real ticker: XOM** (facts to 2026-03-31 before; to 2026-06-30 after; the memo's latest quarter changes from first-quarter to second-quarter 2026).

### Cover-page share count (`lib/cover-shares.js`) - PORTED
Market cap is price times shares. SEC's summary data often has no usable cover-page share count for companies with several share classes, or carries a very old one. This reads the count printed on the cover page of the latest 10-K or 10-Q (inline XBRL). One class: used as is. Several classes: summed only if the sum is within 10% of the weighted-average diluted share count (so classes that are not economically equal are never added blindly). Two classes with a company-disclosed 1:1,500 conversion (Berkshire): a class-equivalent count, flagged as an assumption, only if the weighted-average count confirms it. A count more than 200 days older than the latest financial period is treated as stale. **Real tickers: GOOGL** (three classes, 12.23 billion, 0.4% from the weighted count; none before), **META** (two classes, 2.55 billion; none before), **BRK-B** (a 2011 count of 941,481 was used silently before; it is now rejected as stale and the memo says why, because SEC has no diluted weighted count for Berkshire to confirm the 1:1,500 conversion).
Differences from the live code, on purpose: the live code also guessed the conversion when no weighted count existed (`a x 100 < b`); this branch does not.

### Boutique auto-fill (`lib/memo/boutique.js`) - NOT PORTED, described only
Fills three sections of the boutique template that used to be "[ANALYST TO COMPLETE]" prompts:
- **3 Products, Services & Technology:** revenue by product / segment from the 10-K inline XBRL, the R&D trend, and quoted Item 1 passages.
- **5 Strategy & Growth Initiatives:** capital-allocation figures (buybacks, dividends, acquisitions, capex) and quoted strategy sentences picked from the 10-K text and the latest release.
- **6 Key Acquisition History:** acquisitions found in the 10-K's inline XBRL business-combination facts, yearly acquisition totals, and 8-K Item 2.01 (completion of an acquisition) filings, each cited.
Analyst commentary stays an optional prompt. **A real ticker that should show it: JNJ** (an acquirer that files 8-K Item 2.01 and reports business-combination facts); I have not run this feature, so what it would print is not verified.

## 3. Does the Director template already cover boutique sections 3, 5 and 6?
| Boutique section | Director template | Verdict |
|---|---|---|
| 3 Products, Services & Technology | Section 2 (revenue by segment, area, product) and section 3 (product contribution to growth, segment profit / capex / D&A, quoted competition and pipeline / approvals) | **Mostly covered**; no "technology platform" narrative and no R&D trend table beyond the financial profile. |
| 5 Strategy & Growth Initiatives | Section 3 (quoted launch and approval statements), section 6 (buybacks, dividends, 3-year projection and cases), section 12 (what we would need to believe) | **Partly covered**; no extracted statement of strategy or capital-allocation priorities. |
| 6 Key Acquisition History | Only the yearly "acquisitions" cash figure in the management capital-allocation table, and 8-Ks in the catalyst list | **Not covered**: no acquisition-by-acquisition history, no Item 2.01 reading. |
Boutique auto-fill would therefore add real content mainly for section 6, and some for 3 and 5. I have not ported it.

## 4. Not ported (found, outside this request)
Co-registrant merging in the same live `lib/sec.js` (Prologis, Inc. and Prologis, L.P. file one combined 10-Q; SEC lists its facts under the L.P. only, so PLD looked two months stale). It is a separate behaviour and not in this port; say if you want it.
