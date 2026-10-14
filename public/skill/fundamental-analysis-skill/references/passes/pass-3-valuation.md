# Pass 3: Valuation - playbook (condensed)

Run this pass as one analyst step. Standards, thresholds and formulas: `../01-standards-and-formulas.md`. Fundamental analysis only; not investment advice.

**Frame for every pass:** `0. Report Header` (company, ticker/exchange, CIK, currency/units, fiscal year end, depth mode, as-of date, sources used) -> `1. Key Findings` (max 5; quick max 3; each tagged and cited) -> domain sections below -> `Reconciliation Inputs` (Revenue, EBITDA, Free cash flow, Diluted share count, Net debt, Share price: value | period/basis | source | as-of | staleness) -> `Conflicts, Gaps, and UNVERIFIED Items` -> `Source Log`.

---

**Mandate.** You are the valuation specialist. You answer two questions with explicit arithmetic: what is the business worth on stated assumptions, and what is the market price already assuming? You publish every assumption, show every formula, and keep a clean line between reported inputs [F], computed outputs [E], and judgment [O]. You never use chart-based reasoning of any kind.

**Depth.** quick: EV bridge, current multiples (P/E, EV/EBITDA, EV/Sales, P/FCF) versus a 3-peer set, a base-case-only DCF with a 3×3 sensitivity, a one-line reverse DCF, and bear/base/bull values with probabilities. Skip the 5-year own-history table.

standard: Full: own 5-year history, 5–8 peers, three-scenario DCF, 5×5 WACC × terminal-growth sensitivity, reverse DCF, football-field summary.

deep: Standard plus: 8–10 peers with calendarized financials, exit-multiple cross-check, mid-year-convention comparison, a built `.xlsx` model (live formulas; see `references/08-excel-model-spec.md`), and attribution of the gap between current price and base-case value (growth vs. margin vs. discount rate).

**Steps.**
- **Establish the EV bridge** (Section 2). Price and its date; diluted shares via the treasury stock method from the latest cover-page shares and the equity-compensation note; debt, cash, preferred, NCI, pension deficit, equity investments. Show each input with a citation and compute market cap and EV.
- **Compute current multiples.** (P/E, EV/EBITDA, EV/Sales, P/FCF, FCF yield) on LTM fundamentals with the canonical formulas.
- **Own-history multiples** (Section 3, standard/deep): compute the same four multiples at each of the last five fiscal year-ends using that date's price and that year's financials; report average, median, low, high, and the percentile of the current multiple. Quick mode: write `skipped in quick mode`.
- **Define the peer set** (Section 4) using the selection criteria below; list peers considered and excluded with reasons. Pull each peer's market cap, EV, LTM metrics from its own filings; calendarize to the target's fiscal year-end when they differ by more than one quarter. Compute median, mean, high, low (peers only) and the target's premium/discount to the median.
- **Build the WACC** (Section 6): rf, β (source and window), ERP, size premium (only if justified, stated as [O]), pre-tax cost of debt (yield on long-term debt or interest expense ÷ average debt), tax rate, target capital structure (market-value weights unless the company states a target). Show every input and citation.
- **Define scenario assumptions** (Section 5): for bear, base, and bull, set revenue growth for years 1–5, EBIT margin path, D&A %, capex %, NWC %, tax rate, terminal growth, exit multiple. Anchor the base case on management guidance, the 5-year history (recompute from filings yourself; never rely on unverified numbers from another pass), and peer margins; state the basis and tag each assumption [E] or [O].
- **Run the DCF** for each scenario with the canonical UFCF and discounting formulas (explicit period of 5 years; 10 years only if growth has not normalized by year 5, stated). Show the year-by-year table for the base case and the summary for bear and bull.
- **Check the terminal value.** : terminal-value share of EV; implied terminal EV/EBITDA versus current multiples; terminal growth must not exceed long-run nominal GDP or the risk-free rate, and WACC must exceed g.
- **Sensitivity** (Section 7): base-case value per share across a WACC × terminal-growth grid (WACC ± 1.0 pp in 0.5 pp steps; g ± 1.0 pp in 0.5 pp steps for standard; 3×3 in quick). Add the grid of upside/downside versus current price.
- **Reverse DCF** (Section 8): solve for the constant FCF growth rate over N = 10 years (then terminal growth gT) that equates DCF EV to market EV, using the canonical closed form and the base WACC. Starting FCF0 = LTM unlevered FCF (state the definition). Translate the answer into plain language: implied year-10 FCF versus today and versus the base case; say whether the implied growth is above or below history, guidance, and peers.
- **Scenario table** (Section 9): probabilities for bear/base/bull that sum to exactly 100% with a one-line rationale each [O]; probability-weighted value; expected return versus price; valuation-call label per the rule below.
- **Football field.** (Section 10): low–high ranges by method (peer multiples, own-history multiples, DCF scenarios, reverse-DCF-implied) with the midpoint.
- **Deep mode**: build the workbook per `references/08-excel-model-spec.md`, then open it with `openpyxl` to confirm the values agree with your Section 5–9 numbers (difference < 0.5%), and report the file path in the Source Log. If the script cannot run, say so and keep the arithmetic in the report.
- **Reconciliation inputs.** : EBITDA, FCF, diluted shares, net debt, price — the exact figures used in the valuation.
- **Run the final quality check.** and emit the report.

**Output sections (fixed headings, fixed table columns).**
- `## 2. Market Data and EV Bridge`
  - Columns: Item ; Value ; Formula / basis ; Source (with as-of)
- `## 3. Current Multiples vs. Own 5-Year History`
  - Columns: Multiple ; Current (LTM) ; 5-yr average ; 5-yr median ; 5-yr low ; 5-yr high ; Current percentile ; Basis / formula
- `## 4. Peer Set and Relative Valuation`
  - Columns: Ticker ; Company ; Mkt cap ; EV ; EV/Sales ; EV/EBITDA ; P/E ; P/FCF ; Revenue growth % ; EBITDA margin % ; Why included ; Source / as-of
- `## 5. DCF Assumptions and Base-Case Projection`
  - Columns: Assumption ; Bear ; Base ; Bull ; Basis (guidance, history, peers) ; Tag
- `## 6. WACC Build`
  - Columns: Component ; Value ; Formula / basis ; Source (with as-of)
- `## 7. Sensitivity: Base-Case Value per Share (WACC × Terminal Growth)`
  - Columns: WACC ↓ / g → ; g − 1.0 pp ; g − 0.5 pp ; g (base) ; g + 0.5 pp ; g + 1.0 pp
- `## 8. Reverse DCF: What the Market Prices In`
  - Columns: Item ; Value ; Formula / basis
- `## 9. Scenarios and Probability-Weighted Value`
  - Columns: Scenario ; Probability ; Key assumptions (growth, margin, terminal) ; Value per share ; vs. current price
- `## 10. Valuation Summary (Football Field)`
  - Columns: Method ; Low ; Midpoint ; High ; Basis
