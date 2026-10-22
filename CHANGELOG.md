# Changelog

## 0.6.5 - the peer cache covers the S&P 500; FRED never waits; the cache dates are shown (preview only)

- **Shipped peer cache extended** to every S&P 500 company (`config/sp500.json`, read from the public Wikipedia table by `scripts/update-sp500-list.js`) and the 14 peer candidates the selection rules draw for each, so any S&P 500 memo finds its peers' filed figures in the deploy. `scripts/refresh-peer-cache.js --sp500` rebuilds it (re-reading a company only when it has filed), writes `data/peer-cache/manifest.json` and `index.json`, and is documented in docs/peer-cache.md. `test/peer-coverage.js` checks coverage offline by running the selection rule for every company with the network switched off.
- **FRED runs in parallel and never adds to the valuation stage's wait**: it starts first, the stage collects it after the peer reads and prices with no grace; if it is not ready the labelled last good copy (never older than 14 days) or "not found" with the reason is used, and a late answer is saved for the next request.
- **The peer section shows the as-of dates**: the filing dates of the peer figures, when the cached copies were saved and last checked, how many were read live or from the cache after a failed fetch, the date the shipped cache was built and the S&P 500 list it came from.

## 0.6.4 - reliability of the peer data (preview only)

- **Why JNJ deep went from 16-18 s to 30-35 s and why peers sometimes came back empty** (measured, see docs/reliability.md): the valuation stage reads about 17 peers' full company-facts files (and, at deep, each peer's 10-K for the revenue mix) from SEC on every cold function instance. A cold instance took 22-36 s; a warm one 8 s (quick) / 14-17 s (deep). When the stage reached its 35 s limit the whole valuation failed, which the browser showed as 0 peers; when one peer timed out the medians moved (the quick-vs-deep peer test failed once). The industry lists and size tables were fetched with errors swallowed, so a failed fetch silently gave an empty candidate list.
- **Peers' filed figures are cached** (`lib/peerfig.js`, `lib/persist.js`): memory, then the instance's temp directory, then files shipped with the deploy (`data/peer-cache`, built by `scripts/refresh-peer-cache.js`). A copy checked in the last six hours is used with no request; an older one is re-checked by the peer's latest 10-K / 10-Q accession and re-read only when a new filing appears (data.sec.gov sends no ETag, so the accession is the freshness test). Only prices are fetched live. Revenue mixes are cached by 10-K accession; industry lists and size tables are cached too.
- **Retry with backoff** on every peer fetch (three tries, growing waits, bounded budget); **a fetch that still fails falls back to the last good copy, labelled** with the filing it is from and the date it was saved, in the peer section, the summary and the memo page; with no copy the peer is listed as not read, with the reason and the number of attempts. **An empty peer table is never silent**: a labelled message gives the reason at every depth (the quick memo used to say nothing).
- **Logging**: every failed fetch, fallback and skipped peer is one JSON line in the function log and is kept on the result (`peer_fetch`); a failed browser peer check now prints what the page said.
- **A shared time budget**: peers and the revenue mix share what is left of the stage's 35 s, so a slow upstream gives a table with cached or "not read" peers instead of a failed stage.
- **FRED**: its "Site Maintenance" HTML page was being read as data; the CSV is validated, the request is short, and the last good value is kept (labelled) for when FRED is down. This was also the fixed 8 s floor in every warm valuation run.
- **Server-Timing** header on one-shot and stage requests (context, each stage, peer selection, peer figures, revenue mix, assembly).

## 0.6.3 - summary follow-up (preview only)

- The summary's bull column no longer has the shareholder-yield line; it has **dividend per share growth and dividends as a share of free cash flow**, both from the capital allocation scorecard (same cells, same sources). Falling dividends per share would go in the bear column. Shareholder yield stays in the key statistics table and in the yield table.
- **Minimum body size in the summary: 7 pt.** Each summary page is laid out at the largest scale at which it fits, never below 7 pt for the smallest body text; if a page does not fit at 7 pt, the lowest-priority line is dropped first (LTM basis line, evidence rules line, extra growth bars, extra segment rows, evidence rows 5 and 4, second story lines, extra guidance rows, extra product rows), the page says what was left out, and the Word, HTML and Excel summaries keep every line. Only when nothing is left to drop does the text go below the minimum rather than onto a third page.

## 0.6.2 - review fixes and a two-page executive summary (preview only)

- **One set of defined terms** (`lib/memo/terms.js`): the shareholder yield table and the capital allocation table both use "Change in total debt (borrowing is negative)" (total debt at the prior year-end less total debt at this year-end), the same dividends and net-repurchase wording and the same formula notes; "Net debt paydown" and "Net debt change" are gone, and so is the old "Cash returned plus debt paydown" label. The summary and the evidence lines use the same words.
- **Patents section**: only sentences about loss of exclusivity, patent expiry, biosimilar or generic competition and challenges to patents are quoted (IT systems, price controls, product-liability and other lawsuits are out). Each quote shows the product it concerns, or "Company-wide"; a sentence that names no subject ("The two patent families both expire in 2029") is shown with the sentence before it when that names a product, and dropped otherwise. Test: no quoted passage lacks a keyword.
- **P/E note**: where the 8-K's own reconciliation shows an item above 10% of reported net income and that quarter is inside the LTM earnings, a plain note beside the headline P/E (opening section, summary, section 7) quotes the company's adjusted EPS and says the LTM GAAP P/E is affected. No adjusted P/E is computed; the peer calculation is unchanged.
- **Quoted guidance** has footnote numerals stripped. **Section 4** says the 10-Q has superseded the release when the 10-Q for that quarter is filed.
- **Executive summary redesigned to exactly two pages** (page 1: header, story in five lines, business snapshot with segment shares and growth and U.S. against non-U.S., growth-contribution chart, key statistics with as-of dates; page 2: valuation against peers with the P/E note and the reverse-DCF line, bull and bear side by side, five-year uses of free cash flow, risks and catalysts from the patents, guidance and latest-quarter tables, the two analyst boxes, a not-found line). A block with no data says "not found" and why. The PDF lays each summary page out at the largest scale at which it fits, so the pages are full; Word, HTML, Excel and the summary-only PDF carry the same blocks.

## 0.6.1 - shorter memo, three new sections (preview only)

- **Shorter main memo**: the verification log, the full peer appendix and the scenario model moved out of the main PDF, Word and HTML memo into a separate Appendices file per format (`appendixpdf`, `appendixdocx`, `appendixhtml`); the Excel workbook keeps its Verification sheet. The main memo says in one line how many figures were checked and where the log is. JNJ main memo: quick 10 pages (was 17), deep 21 (was 31). `test/appendices.js` checks the page budget (quick <= 11, deep <= 22) for JNJ, JPM, XOM and PEP.
- **Capital allocation scorecard** (five fiscal years): free cash flow and where it went (dividends, net buybacks, acquisitions, what is left, net debt change, year-end cash), share-count change, dividends per share, dividends as a share of free cash flow, and a compact stacked chart. An untagged item is "not given", never zero. `test/scorecard.js`.
- **What changed since the last filing**: key metrics against the prior 10-K at the same fiscal-year-end basis; this 10-K's Item 1A headings against last year's (added, removed, reworded, quoted, no interpretation) or "not comparable" with the reason. The comparison now runs in quick memos too. `test/changed.js`.
- **Guidance versus actual**: the company's own numeric guidance sentences from its last earnings release before the year closed, beside the 10-K figure only for GAAP revenue and GAAP diluted EPS; everything else is quoted and left "not given" with the reason. `test/guidance.js`.
- One line for each new section in the executive summary.

## 0.6.0 - JNJ memo review (preview only)

- **Executive summary first (1-2 pages) in every format** (HTML, Word, PDF, Excel "Summary" sheet): opening story (going well / getting worse / what the price implies), headline figures each with its as-of date, valuation snapshot (reverse DCF and the company's own history), the bull and bear evidence, the thesis box left for the analyst, and the short list of what is not found or not set. A "Summary only (PDF)" export. The verification log and peer appendix now follow as labelled appendices. `test/summary.js` checks the summary fits within two pages for JNJ, JPM, XOM and PEP.
- **Bull and bear evidence** built only from tables already in the memo; each line carries figure, as-of date and filing link; no price target, no forecast. `test/cases.js` checks every figure against the number in its table.
- **One latest-quarter basis**: if the 8-K Item 2.02 release is newer than the last 10-Q, LTM revenue, net income and EPS roll forward (LTM = LTM(10-Q) + release quarter - same quarter a year earlier), tied to the prior-year quarter in XBRL; EBITDA, FCF and net debt stay on the 10-Q date and are flagged with the reason. Never estimates a missing quarter. `test/rollforward.js`.
- **Patents and products at risk**: verbatim 10-K passages on expiry / loss of exclusivity with the named product's fiscal-year revenue from the filing table, or "not stated in the filing". `test/patents.js`.
- **Peer rules (test only; defaults unchanged)**: the memo lists the industry codes searched; `scripts/peer-rules-test.js` runs JNJ under current rules, a screen widened to SIC 2833 / 2835 / 2836, and custom peers (MRK, BMY, GILD, AZN); result in docs/peer-rules-test.md. AstraZeneca cannot be used (IFRS 20-F, no US-GAAP facts).

## 0.5.0 - final build (preview first, then production)

Everything below the "Final build" and "One peer set" headings of 0.4.0 plus:
- **Nothing can hang.** Every outbound request and every stage has a hard limit under the 60 s Vercel limit and ends as a clean failure with a reason: SEC 12 s per attempt and 15 s overall (it was 25 s x 3 attempts = 75 s; measured), price feed 8 s per attempt and 14 s overall (it could take 45 s), news and FRED 8 s, looking up the company 15 s, each stage 35 s (a timed-out stage is a FETCH_FAILED module; the memo says which section and why). Limits live in `lib/timeouts.js` and can be lowered by environment variable. `test/hung-upstream.js` simulates an upstream that accepts and goes silent: SEC, prices, news, FRED, a stage, and the whole API in every format all fail in about a second with a reason; a second test fails the build if any `fetch()` lacks a timeout.
- **The two stalls were the laptop sleeping, not the tool**: macOS logged clamshell sleeps of 453 s and 1,073 s on battery at exactly those moments (Realty Income 456 s, JNJ deep Word 1,086 s), and both exceeded their own curl time limits, which only happens when the whole machine is suspended. See docs/stall-investigation.md.
- **The "reviewer wording" test checks only the tool's own words**: text that is the company's (verbatim filing passages, e.g. "Board of Directors") is recognised from the memo's own data and exempt; the tool's wording is still caught even next to such text.
- The audit takes `--expect-prod-version`.

## 0.4.0 - director-release (deployed to production 2026-10-16/18)

Built in response to a Wall Street director's review of the JNJ memo. Seven review points (F1-F7) are implemented and re-checked by `npm run audit`.

### Added
- **13-section memo** (default template `director`): opening story, business, growth drivers, latest quarter, financial profile, cash flow and returns, peers, valuation, moat, management, risks, catalysts, gaps / methodology / sources. Classic (12) and boutique (13) layouts remain selectable.
- **Tags on every number**: `[F]` fact, `[E]` estimate, `[O]` opinion. A test fails the build for any untagged number; every `[F]` is a link to its filing, with the section named in the link title.
- **Not found is never blank**: `NOT FOUND [CODE]` with NOT_TAGGED, NOT_APPLICABLE_SECTOR, DATA_LAG, NOT_DISCLOSED, LAYOUT_NOT_RECOGNIZED or FETCH_FAILED.
- **Growth drivers (F2)**: readable product names, contribution to total growth, segment profit / capex / D&A, verbatim competition passage, and pipeline / regulatory / launch statements quoted from the MD&A (including the printed approvals table) and the latest earnings release.
- **Cash flow and returns (F3)**: free cash flow, dividends and buybacks with payout ratios, share count and net debt trends, ROIC vs a labelled cost of capital, editable 3-year projection, three cases with dividend cover.
- **Valuation (F5)**: no over- or undervalued label unless you set growth, WACC and terminal growth; assumption-to-outcome grid; plain-words reverse DCF.
- **Peers (F6)**: similarity score with a visible "why this peer", automatic exclusion below 0.35, include / exclude toggles, median and interquartile range, "not meaningful" limits (editable in Settings), revenue mix "not measured" when labels do not match.
- **Latest quarter (F7)**: reported vs adjusted with the company's own reconciliation, reported vs operational growth, guidance changes quoted, cross-checked against the 10-Q XBRL; figures that disagree are withheld.
- **Verification log and coverage report** inside the memo page; coverage also in section 13.
- **Optional AI commentary** behind a provider interface (`lib/ai/`): off by default; needs `AI_NARRATIVE=on` and `ANTHROPIC_API_KEY`; input / output token caps, daily spend cap, rate limit, kill switch; every sentence validated against computed numbers and tagged `[O]` or `[E]`.
- **HTML export** (`format=html`) and an in-page "Preview the 13-section memo".
- **Excel**: `Memo` sheet (every row tagged) and a Tag column on `Verification`.
- **Refresh pipeline**: `npm run refresh` (snapshots, conditional fetches), tag registry, coverage report (`npm run coverage`), independent accuracy check (`npm run verify`).
- **`npm run audit`**: tests, browser tests (desktop and 390 px), tag gate and register checks, export validation, security scan, error cases, canaries, F1-F7 re-check. Writes `docs/audits/release-audit.md`.

### Director review of the live JNJ deep memo (seven fixes, `test/director-fixes.js`)
- **Opening story**: the latest-quarter GAAP EPS (else net income) move of 10% or more leads "getting worse", with its cause taken from the company's own reconciliation (JNJ: GAAP EPS $0.09 vs $2.12, largest reconciling item "Litigation related", $5.5B). Used only when the release row agrees with the 10-Q XBRL and the reconciliation adds up. Plausibility flags (net income +91%) moved to a separate "Check the data" list.
- **Peers**: (a) business-mix screen for a large issuer (market cap >= $50B or revenue >= $30B): animal health, peers below 5% of the target's market cap or revenue, and debt-dominated peers (EV >= 3x market cap) are shown in the table but excluded, with the reason; (b) MedTech peers (up to 3, from SIC 3841 / 3842 / 3845, nearest in size to the segment) when the 10-K segments include MedTech; 3M is named as not a device business; (c) PFE was missing because the EDGAR SIC 2834 list stopped at 1,200 names (the SIC has about 1,900): paging raised; (d) ADS issuers: BeOne's market cap was $546B because the price is per ADS and the share count is of ordinary shares; the ratio is now read from the 10-K cover ("each representing 13 Ordinary Shares") and market cap is $41.9B; a market cap above 300x revenue is not used; (e) regression found while testing: the Berkshire 1,500:1 Class A/B conversion was being tried on every two-class issuer and gave Medline a share count 1,500x too large; it is now restricted to Berkshire's CIK.
- **NM**: a multiple above the editable limit prints NM in the peer tables (Word, PDF, HTML, web editor) and in the Excel Comps sheet; excluded peers show "excl." there so MIN / MEDIAN / MAX skip them.
- **Dividend per share**: the reported per-share tag (JNJ $5.14) is shown; the derived figure ($5.10) only for years where the issuer has no such tag.
- **Regulatory approvals**: header fragments and per-market tick marks dropped; product + indication rows only, with the filing link for the full table.
- **Smaller**: FY balance-sheet table tagged [F]; share counts printed without "$"; acquisitions cash was $17.5B (a rounded note figure) in one place and $17,541M in another: the finest-precision fact now wins everywhere.
- **Verification headline**: "N figures are sourced to a filing; X% of them also independently cross-checked", with price / rate / beta figures and estimates counted apart instead of folded into N.

### One peer set at every depth
- Quick, standard and deep now select the same peers and report the same medians (they used to use 3, 5 and 8 peers, so one ticker had several medians). Revenue-mix overlap no longer decides inclusion. Peer counts read "17 considered, 8 used" per multiple. Test: `test/quick-deep-peers.js` (live JNJ, JPM, XOM; also run by the audit).

### Final build: no invented numbers (growth drivers, empty valuation, history, shareholder yield)
- **Rule**: every number is in a filing, or computed from filed figures with the formula shown, or typed in by the user; each carries [F]/[E]/[O] and a source. Anything that needs judgment is blank and says "not set". Tests: `test/no-defaults.js` (no numeric default for growth, WACC, terminal growth, margin change, probabilities or the label threshold anywhere in the source; a memo made with no input has no forward-looking output; every register entry has a source or a formula), `test/growth-history-yield.js`.
- **Wording**: no "director" (any case), "Epoch" or "TD" anywhere a user can see: site, template names, settings, API, skill documents, and all four memo formats. Template renamed "Full research memo (13 sections)"; the old id is accepted and mapped. `test/no-reviewer-words.js`, plus an audit group that searches the served files and live memos.
- **What drove growth**: revenue by segment and by area for two fiscal years from the inline XBRL, YoY growth and each line's contribution to total growth in percentage points (the lines add up to total growth exactly; a computed "other / eliminations" row covers revenue the members do not), and the filing's own MD&A explanation of each move, quoted verbatim where it exists. The "why" stays an [ANALYST TO COMPLETE] box.
- **Valuation**: the reverse DCF comes first and needs no assumption of yours (implied years 1-5 growth over a range of WACC and terminal growth, no cell marked). The company's own 3- and 5-year revenue growth, operating and FCF margins and FCF conversion follow, labelled historical, not a forecast. The forward DCF is empty: base-case growth, WACC and terminal growth are yours to enter (bear / bull, margin change, probabilities and the label threshold are optional and also blank). Removed: the default 9% WACC, 2.5% terminal growth, bear / base / bull spreads, 25/50/25 weights, the 15% label threshold, the history-derived default growth, and the CAPM cost of equity (it needed an assumed 5% equity risk premium). The sensitivity grid is a fixed range with no base-case cell.
- **Shareholder yield**: (dividends paid + net share repurchases + net debt paydown) / market cap, with components, years, filings and tags; beside FCF yield and FCF conversion (FCF / net income).
- **API**: `bear_growth`, `bear_wacc`, `bear_tg`, `bull_growth`, `bull_wacc`, `bull_tg`, `margin` and `threshold` join `growth`, `wacc`, `tg` and `probs` as the user's own inputs.
- **Audit**: the F3 / F5 rows now check both modes (empty by default; features appear once test inputs are typed in); new group checks for the growth table, history, yield, empty valuation, order of section 8, and the typed-inputs path; the quick-vs-deep peer test now includes PEP.
- **Tools**: `scripts/refresh-memo-fixtures.js` re-freezes the real test memos from live data.

### Fixed
- Operating profit, dividends, ROIC and R&D for JNJ (the director's four complaints): see `docs/before-after-jnj.md`.
- R&D intensity read from a sub-line (0.1%) instead of total R&D.
- Percent values stored 100x too large in three register entries; two figures without a source; `.env` not ignored.
- Debt, revenue and operating-income readers for issuers that present them differently on the statement face (HD, KO, XOM, CAT, IBM and others; see `docs/audits/accuracy.md`).
- Peer table showed extreme multiples in statistics; mobile result view was 883 px wide.

### Changed
- Default memo template is now `director`.
- The legacy live narrative paths (`generateNarrative`, story prose) were removed; the only AI path is `lib/ai/`.
- `scripts/build-dist.js` no longer sweeps `docs/`, `snapshots/` or `config/` into a deployment.
- Version 0.3.0 -> 0.4.0.

### Known limits
See `docs/known-limits.md`. Not deployed; see `docs/deploy-preview-plan.md`.
