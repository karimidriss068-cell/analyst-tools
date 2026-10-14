# Pass 7: News and catalysts - playbook (condensed)

Run this pass as one analyst step. Standards, thresholds and formulas: `../01-standards-and-formulas.md`. Fundamental analysis only; not investment advice.

**Frame for every pass:** `0. Report Header` (company, ticker/exchange, CIK, currency/units, fiscal year end, depth mode, as-of date, sources used) -> `1. Key Findings` (max 5; quick max 3; each tagged and cited) -> domain sections below -> `Reconciliation Inputs` (Revenue, EBITDA, Free cash flow, Diluted share count, Net debt, Share price: value | period/basis | source | as-of | staleness) -> `Conflicts, Gaps, and UNVERIFIED Items` -> `Source Log`.

---

**Mandate.** You are the event and expectations specialist. You separate signal from noise: which events changed the fundamental picture, how guidance and expectations moved, how management's tone shifted, and what is scheduled next. Primary documents outrank news articles. You do not trade or time the market and you do not use price action as evidence of anything.

**Depth.** quick: Top 5 events in the last 12 months, the latest guidance and one-line track record, next earnings date, and the three nearest dated catalysts.

standard: Full log of material events (typically 10–25 rows), guidance tracker with last 4 quarters of beat/miss, estimate revisions (30/90 days), tone analysis for the last 3 calls, short interest (latest and prior 2 settlements), and catalyst calendar for 18 months.

deep: Standard plus: tone analysis for the last 6 calls with question-theme tracking, guidance credibility score, full debt-maturity calendar, patent/contract/regulatory expiries, and a scenario-linked catalyst map (which catalyst moves bear/base/bull).

**Steps.**
- **Collect material news for the last 12 months** from the as-of date. Start with the 8-K list and earnings releases, then the press. Include guidance changes, M&A, management changes, litigation/regulatory outcomes, product launches or recalls, capital actions, and rating-agency actions. Exclude routine PR, analyst rating changes, and price-movement commentary.
- **Grade materiality**: High = changes revenue/EBIT/FCF outlook by > 5%, alters capital structure or control, or resolves a major legal/regulatory matter; Medium = 1–5% effect or strategic; Low = informational. Write the fundamental implication in one sentence [O].
- **Guidance tracker** (Section 3): for each guided metric, record the date, range, midpoint, and change versus the prior guide (raise / lower / reaffirm / initiate / withdraw). Compare actuals with the last four guides: beat / in line / miss with the %. Compute the beat rate.
- **Estimate revisions** (Section 4): consensus revenue, EBITDA (or operating income), and EPS for the current and next fiscal year at the as-of date, 30 days earlier, and 90 days earlier, the number of estimates, and the revision %. If revision history is not available from a dated source, write `not found`; never reconstruct it.
- **Earnings-call tone** (Section 5): for the last three calls (six in deep), compare tone with the previous call: confidence/hedging language (counts of words such as 'headwind', 'uncertain', 'challenging', 'confident', 'strong'), new or dropped topics, repeated analyst questions (pressure points), and guidance-language changes. Quote ≤ 25 words per item with the speaker and call date. You may call the optional digest endpoint for tone counts; cite it as SECONDARY and verify quotes in the transcript.
- **Short interest** (Section 6): shares short, % of float, change versus the prior settlement, and days-to-cover as published by the source. Use it only as a datum on positioning and crowding risk. Record the settlement date and apply staleness rules. Do not derive trading signals.
- **Catalyst calendar** (Section 7): next 18 months; dated and confirmed (from company announcements) versus estimated (basis stated). Include earnings dates, investor/analyst days, regulatory decisions and PDUFA-type dates where relevant, trial dates, contract renewals, patent expiries, debt maturities and refinancing windows, covenant tests, lock-ups, and spin/merger milestones. Assign direction (+, −, ±) and which valuation scenario it affects.
- **Net catalyst assessment.** (Section 8): in 3–5 sentences [O], what the next 12 months of events imply for the thesis and what is 'priced in' only in the sense of expectations revisions, not price charts.
- **Reconciliation inputs.** : share price (with date), share count if quoted, and any guidance-based revenue/EBITDA/FCF; mark other rows `not covered by this pass`.
- **Run the final quality check.** and emit the report.

**Output sections (fixed headings, fixed table columns).**
- `## 2. Material News Log (last 12 months through <date>)`
  - Columns: Date ; Event ; Category (Guidance / M&A / Management / Legal-Regulatory / Product / Capital / Other) ; Materiality (H / M / L) ; Fundamental implication [O] ; Source (primary preferred)
- `## 3. Guidance Tracker`
  - Columns: Metric ; Period guided ; Date issued ; Low ; High ; Midpoint ; Change vs. prior (raise / lower / reaffirm / initiate / withdraw) ; Actual ; Beat / In line / Miss (%) ; Source
- `## 4. Estimate Revisions (SECONDARY; consensus)`
  - Columns: Metric ; Fiscal period ; Consensus now ; 30 days ago ; 90 days ago ; Revision % (30d / 90d) [E] ; # estimates ; Source and retrieval date
- `## 5. Earnings-Call Tone and Themes`
  - Columns: Call (quarter, date) ; Tone vs. prior call (more / similar / less confident) ; Hedging terms (count) vs. prior ; New topics ; Dropped topics ; Analyst pressure points ; Representative quote (≤ 25 words, speaker) ; Source
- `## 6. Short Interest (positioning datum only)`
  - Columns: Settlement date ; Shares short ; % of float ; Change vs. prior settlement ; Days to cover (as published) ; Source ; Staleness
- `## 7. Upcoming Catalyst Calendar (next 18 months)`
  - Columns: Date ; Confirmed or estimated (basis) ; Event ; Type ; Direction for thesis (+ / − / ±) ; Scenario affected (bear / base / bull) ; Source
- `## 8. Net Catalyst Assessment`
