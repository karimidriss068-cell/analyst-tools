# Director feedback traceability (Phase 0 baseline)

Branch `director-release`, from `main` @ d8b97c8. Evidence is from the 2026-10-14 session unless stated.
Strict rule applied: **DONE** needs implementation + automated test + live/browser evidence + more than one ticker.
Everything so far was proven on **JNJ only** and **no browser test has been run**, so nothing can honestly be DONE yet.

Evidence key: **T** = offline test (`npm test`, JNJ fixtures in `test/fixtures/jnj`); **L** = live local run for JNJ (real SEC data, memo JSON + DOCX inspected);
**B** = browser-driven test of `memo.html` (none exist yet); **M** = multi-ticker (none yet).

| # | Sub-point | Implementation | Test | Live evidence | Status | Gap to DONE |
|---|---|---|---|---|---|---|
| F1 | Opening: what's going well | `lib/memo/story.js buildStory`; `docmodel.js` "At a glance"; `memo.html` | `test/story.js` (T) | L: 5 items for JNJ (Oncology +22.1%, DARZALEX, op. margin +3.4pp...) | PARTIAL | JNJ only; no B; rules are thresholds, not tuned on other sectors |
| F1 | What's getting worse | same | `test/story.js` (T) | L: Stelara -41.3%, Immunology -11.8%, 93% of FCF returned | PARTIAL | same |
| F1 | Key debate / what drives the stock | same (reverse-DCF vs history; riser vs decliner; cash return) | `test/story.js` (T) | L | PARTIAL | Debate is 3 computed tensions; no explicit "drivers of the stock" linking segments to EPS/FCF |
| F2 | Major drugs / device businesses with growth | `lib/memo/segments.js`; `stageMoat`; `secSegments` | `test/segments.js` (T, JNJ 10-K) | L: segment/area/product reconcile to $94,193M | PARTIAL | Product names are raw XBRL members ("INVEGASUSTENNAXEPLIONTRINZATREVICTA"); JNJ only; non-dimensional filers untested |
| F2 | Contribution to total growth | none | none | none | MISSING | |
| F2 | Link to profit and cash flow | none (segment operating profit not extracted) | none | none | MISSING | |
| F2 | Competition | none (only Item 1 opening sentences + risk headings) | none | none | MISSING | needs passage extraction with citations |
| F2 | Upcoming opportunities / pipeline | none | none | none | MISSING | |
| F3 | 3-year cash-flow projection, editable | `model.js projection3`; `memo.html #ptab`; `assemble` | `test/decision.js` (T) | L: placeholder 6.9% growth / 22.7% margin shown | PARTIAL | Default is a flat extrapolation (disclosed as placeholder); inputs not browser-tested; JNJ only |
| F3 | Dividend sustainability (payout on earnings and FCF, coverage) | `lib/memo/decision.js` | `test/decision.js` (T) | L: 46.2% of NI, 62.9% of FCF, FY2025 | PARTIAL | JNJ only; dividend per share is derived, not declared |
| F3 | Buybacks | `decision.js`; tag chain in `fin.js` | `test/decision.js` (T) | L: $5,953M FY2025 | PARTIAL | JNJ only |
| F3 | Share count falling? | `decision.js trends.share_count` | `test/decision.js` (T) | L: -9.1% FY2021-FY2025 | PARTIAL | weighted diluted shares, not period-end |
| F3 | Debt rising/falling | `decision.js net_debt`, `trends.net_debt` | `test/decision.js` (T) | L: net debt +$25.6B FY21-25 | PARTIAL | excludes leases (disclosed); JNJ only |
| F3 | ROIC vs cost of capital, formula shown | `stageMoat` ROIC; `decision.js roic_spread` | `test/decision.js`, `test/jnj-phase1.js` (T) | L: ROIC 18.7-19.0% vs 9.0% **placeholder** WACC | PARTIAL | Cost of capital is a placeholder unless user sets it; invested-capital definition is simple (equity+debt-cash) |
| F4 | Dividends found | `fin.js T2.dividends` | `test/jnj-phase1.js` (T) | L: $12,381M, VERIFIED in 10-K text | PARTIAL | other tickers' dividend tags untested |
| F4 | Operating profit | `lib/memo/derive.js` (DERIVED, formula, bottom-up cross-check) | `test/jnj-phase1.js` (T) | L: $25,287M FY2025, $25,926M LTM | PARTIAL | derivation needs pretax + interest lines; untested on other non-taggers |
| F4 | ROIC present | via derived OI | (T) | L | PARTIAL | same |
| F4 | R&D not too low | `rdTotal` tag chain + plausibility | `test/jnj-phase1.js`, `test/plausibility.js` (T) | L: $14,665M, 15.6%, VERIFIED in 10-K text | PARTIAL | tag semantics differ by issuer; only JNJ proven |
| F5 | No over/undervalued label on placeholders | `model.js valuationCall`; `assemble`; docmodel; xlsx formula | `test/valuation-labels.js` (T) | L: call=null, reason shown | PARTIAL | Excel "no label" formula never opened in Excel; no B |
| F5 | Which assumptions lead to each outcome | `valuationCall.outcomes` (text lines) | `test/valuation-labels.js` (T) | L: growth >= 15.7% or WACC <= 6.6% => undervalued | PARTIAL | text, not a table; no "what must happen in the business" translation |
| F5 | Plain-words reverse DCF | `model.js reverseSummary` | `test/decision.js` (T) | L: "implies 13.3% growth years 1-5" | PARTIAL | no "for Y years / business would need to..." (revenue, margin, FCF in $) |
| F5 | Editable assumptions kept | `memo.html #atab` | none automated | - | PARTIAL | no B |
| F6 | Extreme valuations handled | `peerstats.js` NM thresholds, median/IQR | `test/peerstats.js` (T) | L: JNJ P/E n=3, 2 NM extreme | PARTIAL | thresholds (60x/80x/30x) are my choice, not validated across sectors |
| F6 | Outliers listed and toggleable | `peer-toggle` table in `memo.html`; `exclude`/`include` params | `test/peerstats.js`; `test/smoke-browser.js` (unticks a peer, Refresh valuation, asserts row state and statistics) | L: JNJ LLY excluded, EV/EBITDA median 34.26 -> 34.27, included 3 -> 2 | DONE (browser-driven) | toggle path ran against live data once |
| F6 | Similar business mix and growth | `peerstats.similarity` (sic, size, growth, margin, R&D, gross margin, revenue mix) | `test/peerstats.js` (18) | L: scores shown; mix only at deep depth | PARTIAL | revenue-mix enrichment is deep-only and NOT exercised live |
| F6 | Visible "why this peer" | `peerstats.why()`; `memo.html` peer table column | `test/peerstats.js`; smoke asserts every included peer shows "Why:" | L (browser) | DONE | |
| F7 | What changed in latest quarter | `lib/memo/quarter.js`; `stageFilings` | `test/quarter.js` (T, JNJ Q3-26 8-K) | L: sales +5.9% YoY, +0.4% QoQ, NI -95.9%, MATCH vs 10-Q | PARTIAL | sales/NI/EPS only; parser keyed to one release layout |
| F7 | Banner when newer results exist | `quarter.buildPanel`; docmodel; `memo.html` | (T) | L: banner for 8-K filed 2026-10-13 | PARTIAL | Banner only; financials still lag (not updated for the new quarter) |
| F7 | Reported vs adjusted, GAAP-to-adjusted gap | `lib/memo/release.js` reconciliation, `#recon` box | `test/release.js` (15); smoke asserts recon rows | L: JNJ items sum equals reported-vs-adjusted gap | DONE | parser verified on JNJ, ABBV, MSFT layouts only |
| F7 | Segment growth reported vs operational | `release.growthRows`, `#opgrowth` | `test/release.js`; smoke asserts >=4 rows | L: JNJ 6 rows | DONE | |
| F7 | Guidance raised/lowered/reiterated, quoted | `release.guidanceTables`, `guidanceSentences`, `#guidance` | `test/release.js`; smoke asserts RAISED row | L: JNJ 5/5 RAISED vs prior vintage | DONE | |
| F7 | Does it change the outlook | `summarizeDetail.outlook` | `test/release.js` | L | PARTIAL | statement of change only; financials themselves still lag the quarter (disclosed) |
| Keep | Sources shown | numbers register, Sources list, `ctx.src` | `test/template.js` (T) | L | PARTIAL | not click-through in app/DOCX (Phase 5) |
| Keep | Honest "not found" | NOT_FOUND/FLAGGED/DERIVED statuses | (T) | L: 0 not found for JNJ | PARTIAL | no reason-code taxonomy yet (Phase 2) |

**Totals:** 0 DONE, 26 PARTIAL, 8 MISSING (of 34 sub-points).

## Program-level gaps (from the Phase 1-7 spec)

| Area | Current state | Status |
|---|---|---|
| Refresh command (`npm run refresh`), ETag/If-Modified-Since, snapshots, "what's new" | none; `secFetch` has UA, 125 ms spacing, retry; in-memory TTL cache only | MISSING |
| Tag registry with per-metric unit tests | tags live in `xbrl.js TAGS` and `fin.js T2`; tests only for JNJ-affected metrics | PARTIAL |
| Coverage report (FOUND/DERIVED/NOT AVAILABLE + reason codes) | statuses exist; no reason codes; no per-ticker report | MISSING |
| 25-ticker golden set | JNJ only (fixtures); `scripts/audit.js` exists from an earlier session against the deployed site, not re-run | MISSING |
| Hand-verified key figures per ticker | none this session beyond JNJ 10-K text cross-checks inside the app | MISSING |
| Browser tests of `memo.html` | `scripts/shots-memo.js` exists but hard-codes `/usr/bin/google-chrome`, needs `puppeteer-core` (not in package.json); not run | MISSING |
| AI provider interface, rate limit, daily cap, kill switch | `narrative.js` calls Anthropic directly if `ANTHROPIC_API_KEY` is set; hard-coded model id; no limits; story prose validator tested with synthetic input only | PARTIAL |
| Product-name labels | raw XBRL member names | MISSING |
| `npm run audit`, release audit, export formula-error check | none (`npm test` only) | MISSING |
| Docs pages (`how-it-works`, `accuracy`, README) | README updated; `how-it-works.html` and `accuracy.html` not updated for this work | PARTIAL |
| `test/comps.js` | needs network/arguments; excluded from `npm test`; fails offline | known issue |

## What I could not verify in this phase
- Anything in a browser (no browser test has been run this session).
- Any ticker other than JNJ.
- Excel/Word opening without repair prompts (DOCX was unzipped and read, not opened in Word).
- That the existing `scripts/audit.js` still runs.
