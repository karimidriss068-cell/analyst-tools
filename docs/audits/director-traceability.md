# Director feedback traceability (re-checked by `npm run audit`)

Branch `director-release`. Re-checked 2026-10-18 by `npm run audit` against live JNJ deep memo.

Evidence key: **T** = offline test (`npm test`, JNJ fixtures in `test/fixtures/jnj`); **L** = live local run for JNJ (real SEC data, memo JSON + DOCX inspected);
**B** = browser-driven test of `memo.html` (none exist yet); **M** = multi-ticker (none yet).

| # | Sub-point | Implementation | Test | Live evidence | Status | Gap to DONE |
|---|---|---|---|---|---|---|
| F1 | Opening: what's going well | `lib/memo/story.js buildStory`; `docmodel.js` "At a glance"; `memo.html` | `test/story.js` (T) | L: 5 items for JNJ (Oncology +22.1%, DARZALEX, op. margin +3.4pp...) | PARTIAL | JNJ only; no B; rules are thresholds, not tuned on other sectors |
| F1 | What's getting worse | same | `test/story.js` (T) | 5 items, e.g. Q3 2026 GAAP diluted EPS $0.09 vs $2.12 a year earlier (-95.8%). The largest reconciling item between GAAP and adjusted net earnings in the company's own table is "Litigation related", $5.5B. | **PASS** |  |
| F1 | Key debate / what drives the stock | same (reverse-DCF vs history; riser vs decliner; cash return) | `test/story.js` (T) | 3 items, e.g. The share price implies 4.9% to 23.7% annual growth for years 1-5 depending on the discount rate (no discount rate is chosen for you), against a 5.6% revenue CAGR over the last 3 fiscal years: where in that | **PASS** |  |
| F2 | Major drugs / device businesses with growth | `lib/memo/segments.js`; `stageMoat`; `secSegments` | `test/segments.js` (T, JNJ 10-K) | 5 contributors: DARZALEX, TREMFYA, CARVYKTI | **PASS** |  |
| F2 | Contribution to total growth | none | none | DARZALEX: 3.02 pp of 6.0% total growth | **PASS** |  |
| F2 | Link to profit and cash flow | none (segment operating profit not extracted) | none | 2 segments with profit / capex / D&A | **PASS** |  |
| F2 | Competition | none (only Item 1 opening sentences + risk headings) | none | 10-K passage under "Competition" (702 chars) | **PASS** |  |
| F2 | Upcoming opportunities / pipeline | none | none | quoted, with filing links: MD&A approvals table (14 rows); 4 MD&A event sentences; 2 earnings-release sentences | **PASS** |  |
| F3 | 3-year cash-flow projection, editable | `model.js projection3`; `memo.html #ptab`; `assemble` | `test/decision.js` (T) | empty until you set growth (yes); with test inputs 3 projected years; editable in #ptab | **PASS** |  |
| F3 | Dividend sustainability (payout on earnings and FCF, coverage) | `lib/memo/decision.js` | `test/decision.js` (T) | payout 46.2% of NI, 62.9% of FCF; 3 case readings once you set assumptions | **PASS** |  |
| F3 | Buybacks | `decision.js`; tag chain in `fin.js` | `test/decision.js` (T) | FY2025 $5,953M | **PASS** |  |
| F3 | Share count falling? | `decision.js trends.share_count` | `test/decision.js` (T) | -9.1% FY2021-FY2025 | **PASS** |  |
| F3 | Debt rising/falling | `decision.js net_debt`, `trends.net_debt` | `test/decision.js` (T) | net debt change $25.7B FY2021-FY2025 | **PASS** |  |
| F3 | ROIC vs cost of capital, formula shown | `stageMoat` ROIC; `decision.js roic_spread` | `test/decision.js`, `test/jnj-phase1.js` (T) | ROIC 19.0%; no WACC set: no spread; with a WACC of 8.5% (user) the spread is 10.5pp | **PASS** |  |
| F4 | Dividends found | `fin.js T2.dividends` | `test/jnj-phase1.js` (T) | $12,381M, PaymentsOfOrdinaryDividends | **PASS** |  |
| F4 | Operating profit | `lib/memo/derive.js` (DERIVED, formula, bottom-up cross-check) | `test/jnj-phase1.js` (T) | $25,287M (derived) | **PASS** |  |
| F4 | ROIC present | via derived OI | (T) | 19.0% | **PASS** |  |
| F4 | R&D not too low | `rdTotal` tag chain + plausibility | `test/jnj-phase1.js`, `test/plausibility.js` (T) | $14,665M = 15.6% of revenue | **PASS** |  |
| F5 | No over/undervalued label on placeholders | `model.js valuationCall`; `assemble`; docmodel; xlsx formula | `test/valuation-labels.js` (T) | no inputs: call=null, forward DCF available=false; with all test inputs and a threshold a label exists: over | **PASS** |  |
| F5 | Which assumptions lead to each outcome | `valuationCall.outcomes` (text lines) | `test/valuation-labels.js` (T) | L: growth >= 15.7% or WACC <= 6.6% => undervalued | PARTIAL | text, not a table; no "what must happen in the business" translation |
| F5 | Plain-words reverse DCF | `model.js reverseSummary` | `test/decision.js` (T) | no inputs: At $255.56 the market implies 4.9% to 23.7% annual revenue/FCF growth for years 1-5, depending on the discount; with inputs: At $255.56 the price implies 12.9% a year for 5 years (then fading to 2.0% by ye | **PASS** |  |
| F5 | Editable assumptions kept | `memo.html #atab` | none automated | base growth 12%, WACC 8%: "Weighted DCF / sharenot set" -> "Weighted DCF / share$264.06" | **PASS** |  |
| F6 | Extreme valuations handled | `peerstats.js` NM thresholds, median/IQR | `test/peerstats.js` (T) | P/E: n=9, 0 negative, 2 extreme excluded; limits {"ev_to_ebitda":60,"pe_ratio":80,"ev_to_revenue":30}; median+IQR | **PASS** |  |
| F6 | Outliers listed and toggleable | `peer-toggle` table in `memo.html`; `exclude`/`include` params | `test/peerstats.js`; `test/smoke-browser.js` (unticks a peer, Refresh valuation, asserts row state and statistics) | excluded LLY: included 11 -> 10 | **PASS** |  |
| F6 | Similar business mix and growth | `peerstats.similarity` (sic, size, growth, margin, R&D, gross margin, revenue mix) | `test/peerstats.js` (18) | 17 peers scored; mix measured for 1, "not measured" for the rest | **PASS** |  |
| F6 | Visible "why this peer" | `peerstats.why()`; `memo.html` peer table column | `test/peerstats.js`; smoke asserts every included peer shows "Why:" | 11 included peers each with 5+ reasons | **PASS** |  |
| F7 | What changed in latest quarter | `lib/memo/quarter.js`; `stageFilings` | `test/quarter.js` (T, JNJ Q3-26 8-K) | sales MATCH, eps MATCH | **PASS** |  |
| F7 | Banner when newer results exist | `quarter.buildPanel`; docmodel; `memo.html` | (T) | Newer results exist: the Q3 2026 earnings release was filed on 2026-10-13 (8-K 0000200406-26-000189), after th | **PASS** |  |
| F7 | Reported vs adjusted, GAAP-to-adjusted gap | `lib/memo/release.js` reconciliation, `#recon` box | `test/release.js` (15); smoke asserts recon rows | 9 reconciling items; reported + items = adjusted: true | **PASS** |  |
| F7 | Segment growth reported vs operational | `release.growthRows`, `#opgrowth` | `test/release.js`; smoke asserts >=4 rows | 6 rows with reported and operational growth | **PASS** |  |
| F7 | Guidance raised/lowered/reiterated, quoted | `release.guidanceTables`, `guidanceSentences`, `#guidance` | `test/release.js`; smoke asserts RAISED row | 5 guidance rows, 2 quoted statements | **PASS** |  |
| F7 | Does it change the outlook | `summarizeDetail.outlook` | `test/release.js` | Guidance table: 5 of 5 items raised, 0 lowered, 0 unchanged versus July 29, 2026. | **PASS** |  |
| Keep | Sources shown | numbers register, Sources list, `ctx.src` | `test/template.js` (T) | 14 section source lines; 0 [F] without a link | **PASS** |  |
| Keep | Honest "not found" | NOT_FOUND/FLAGGED/DERIVED statuses | (T) | coverage silent gaps 0; 2 not-found lines, all coded | **PASS** |  |

**Totals (34 sub-points, live JNJ deep memo):** 33 PASS, 1 FAIL, 0 NOT VERIFIED. Statuses are produced by `scripts/release-audit.js` from the live memo and the browser run, not edited by hand. A row is PASS only if its automated check passed on the live JNJ deep memo; a feature absent for this issuer is FAIL, with the reason in the detail.

## Program-level items (state at Phase 6)

| Area | State | Evidence |
|---|---|---|
| Refresh command, snapshots, tag registry | built (Phase 1) | `npm run refresh`, `test/refresh.js`, `test/registry.js` |
| Coverage report (FOUND / DERIVED / NOT AVAILABLE + reason codes) | built; shown in the memo page and section 13 | `lib/audit/coverage.js`, release audit "Browser" group |
| Golden-set accuracy (8 figures vs the 10-K's own statements) | 25 tickers in `docs/audits/accuracy.md`; 7 re-run by the release audit | `docs/audits/release-audit.md` "Accuracy" |
| Browser tests of `memo.html` | desktop 1280 and mobile 390 | `test/smoke-*.js`, release audit "Browser" group |
| Optional AI behind a provider interface with caps and kill switch | built, off by default, never called live in tests | `lib/ai/`, `test/ai.js`, `docs/ai.md` |
| `npm run audit` and release report | built | `scripts/release-audit.js`, `docs/audits/release-audit.md` |
| Docs pages | `how-it-works.html`, `accuracy.html` updated in Phase 6; README and docs/known-limits.md | |
| `test/comps.js` | needs network/arguments; excluded from `npm test` | known issue |

## What the audit could not verify
- Microsoft Word / Acrobat opening of the generated files (no such application here); structural validation and rasterised PDF pages only.
- Excel formula results (no spreadsheet engine); the workbook is recalculated by Excel on open.
- Any ticker other than JNJ for the F1-F7 rows above (the live traceability run is JNJ; ABBV, MSFT and other tickers are covered by fixtures and the tag/register gates, not by these row checks).
- The real Anthropic call path (never run; see docs/ai.md).
