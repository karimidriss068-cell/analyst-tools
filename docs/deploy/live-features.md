# What the live site's server code does that this branch did not (from the saved live source only)

Source: `docs/deploy/live-source-dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn/` (production deployment of 2026-10-09, read with `vercel api`). Nothing below was taken from the other builder; it was read from that saved tree.

## 1. Real changes vs noise
Compared with this branch's starting point (commit `1be09e9`) after normalising minification and formatting (both sides minified with the same esbuild settings, short identifiers collapsed, whitespace removed). `api/` and `lib/` JavaScript files: 50 in the live tree.

**Corrected count (second pass, stricter normalisation).** My first pass (7 noise / 27 functional) over-counted: four files differed only in how minified code writes shorthand properties and identifiers.

| Class | Files |
|---|---|
| Identical | 14 |
| **Noise only** (same code once minification is normalised) | **11**: `lib/excel-comps.js, lib/excel-portfolio.js, lib/memo/diff.js, lib/memo/doc.js, lib/memo/fmt.js, lib/memo/insiders.js, lib/memo/render-docx.js, lib/memo/render-pdf.js, lib/pdf-tearsheet.js, lib/providers/index.js, lib/providers/licensed-stubs.js` |
| **Functional differences** | **23** |
| **New files** | **2**: `lib/cover-shares.js`, `lib/memo/boutique.js` |

So of the 36 files that differ, **11 are noise and 25 carry real content** (23 changed, 2 new).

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

## 4. Co-registrant merging - PORTED (second step)
Prologis, Inc. and Prologis, L.P. file one combined 10-Q. SEC lists the newest facts under the other registrant's CIK, so PLD looked a quarter stale (facts to 2026-03-31 while the 10-Q for 2026-06-30 is filed). The port merges only facts from the company's own filings that are missing from its record. **Real ticker: PLD** (facts now end 2026-06-30; 286 facts merged from CIK 0001045610); **O** (Realty Income) is the negative case: nothing merged, no lookup.

## 5. Acquisition history (Director section 6) - ADDED, not a port
New code (`lib/memo/acquisitions.js`), not taken from boutique.js. Quoted / sourced only: per-acquisition facts from the 10-K inline XBRL (consideration, goodwill, intangibles on the business-acquisition axis), yearly cash paid for acquisitions, and 8-K Item 2.01 filings with the filing's own completion sentence quoted verbatim. It sits inside section 6 ("Cash flow, shareholder returns and balance sheet"), so the Director template keeps its 13 sections. Tested on **JNJ** (Shockwave 12.6B, Halda 3.1B, Ambrx 1.8B; cash paid for acquisitions 17.5B in FY2025, 15.1B in FY2024; 8-K Item 2.01 for the Abiomed tender offer, 2022, and the Kenvue split-off, 2023) and **ABBV** (ImmunoGen 9.8B, Cerevel 8.7B; its only Item 2.01 filings are from 2020, outside the five-year window, so the list says none and why). The other boutique auto-fill sections (3 and 5) were not ported.

## 6. The other changed live server files, classified by function
Legend: **(a)** fixes data correctness; **(b)** cosmetic, label, or boutique-only change; **(c)** already covered by this branch; **noise** = identical code. Bold = ported in this branch.

| File | Class | What it does |
|---|---|---|
| `lib/sec.js` | **(a) ported** | successor-registrant merging; co-registrant merging; `resolveFilerEntity` |
| `lib/cover-shares.js` (new) | **(a) ported** | cover-page share counts (stale or missing companyfacts counts) |
| `lib/providers/edgar.js` | **(a) ported** | uses cover shares and the successor-aware entity resolver |
| `lib/xbrl.js` | **(a) ported (part)** | **D&A completeness** (depreciation-only tags understate EBITDA: ABBV 777M vs 7,869M), **largest-revenue element for the same period** (WMT 735.8B total revenues vs 728.5B net sales), cover shares. **Not ported:** "debt not assumed zero" rules (see below) |
| `lib/memo/fin.js` | **(a) ported (part)** | **D&A completeness in the memo path** (same fix, fiscal-year and LTM), cover shares through the provider. Not ported: `debtMissing` |
| `api/comps.js`, `api/digest.js`, `lib/tearsheet.js`, `lib/comps.js` | **(a) ported** | resolve the ticker with `resolveFilerEntity` so XOM-type successors work in comps, digest and tear sheet (they used the plain ticker CIK) |
| `lib/annual.js`, `lib/quarterly.js` | **(a) ported** | use the revenue element that carries total revenue |
| `lib/memo/sector.js` | **(a) ported (part)** | REIT revenue uses the largest-element rule. Labels ("SEC industry code ...") are (b) |
| `lib/comps.js` (rest) | (a) **not ported** | guards that drop a peer whose LTM revenue is implausible against market cap or inconsistent with SEC calendar-year revenue (scale errors), and a margin period-mismatch guard. I did not find a real ticker that shows these guards firing (I did not search for one beyond the revenue and D&A scans), so I could not test them on real data; porting needs a real example |
| debt handling in `lib/xbrl.js`, `lib/comps.js`, `lib/memo/fin.js`, `lib/memo/model.js`, `lib/memo/assemble.js`, `lib/memo/stages.js` | (a) **not ported** | "total debt NOT FOUND, not assumed to be zero" and an EV-to-equity bridge that refuses to compute without debt and cash. On real issuers this rule would suppress the valuation of debt-free companies: ISRG and MPWR never tag debt, CPRT and VRTX last tagged it in 2023 and 2011. Needs a recency rule (a debt element reported within about a year of the balance-sheet date) and a real example where debt was genuinely dropped |
| `lib/memo/earnings_quality.js` | (b)/(c) | skips banks and insurers (c: this branch already does); computes accruals on fiscal-year rather than LTM figures (b: method variant) |
| `api/memo.js` | (b)/(c) | boutique template validation and `format=summary` (b); assumption validation (c: `sanitizeAssumptions` is in `assemble.js`); filing-diff stage (c) |
| `api/digest.js` (rest) | (b) | limitations wording and an optional extra-exhibit parameter |
| `api/health.js` | (b) | reports whether an API key is set (diagnostic) |
| `api/mcp.js` | (b) | peers default 5 to 6 in a tool description |
| `lib/peers.js` | (b)/(c) | candidate score wording and a size-based 0-100 score; this branch ranks with `peerstats` similarity |
| `lib/memo/assemble.js` (rest) | (b) | wording ("SEC industry code", "DATA SOURCE NOTE"), verification label |
| `lib/memo/docmodel.js` | (b) | boutique sections (products, R&D rows, strategy, acquisitions) and label wording |
| `lib/memo/stages.js` (rest) | (b) | runs boutique build; label wording; weighted-diluted share cross-check (covered by cover-shares) |
| `lib/memo/render-xlsx.js` | (b) | boutique sheets and an IFERROR wrapper on formulas |
| `lib/memo/template.js`, `lib/memo/settings.js` | (b) | boutique `auto` flags; template list |
| `lib/memo/model.js` | (a, not ported) | the bridge guard above |
| noise (11) | noise | `excel-comps, excel-portfolio, memo/diff, memo/doc, memo/fmt, memo/insiders, memo/render-docx, memo/render-pdf, pdf-tearsheet, providers/index, providers/licensed-stubs` |
