# 03 - Memo Template (standard and quick)

Use the standard template for `standard` and `deep` depth (deep adds Appendix B peer comps and Appendix C scenario model). Use the quick template for `quick`. Replace every <...> with a sourced value or `not found` / `not disclosed`.

## Standard template
````markdown
# Investment Memo — <Company legal name> (<TICKER>)

> Guidance: Output the 13 numbered sections below in this exact order with these exact headings. Replace every <…> value. Use `not found` / `not disclosed` for missing data. Cite every figure in the short form `[S<n>, p.<x>, as of <YYYY-MM-DD>]` where S<n> is an entry in Section 13 (agent reports use the long form). Tag analytical statements [F] / [E] / [O].

## 1. Header

| Field | Value |
|---|---|
| Company (legal name) | <…> |
| Ticker / Exchange | <…> |
| Sector / Industry | <…> |
| Share price (close, date) | <value> (<YYYY-MM-DD>) <cite> |
| Diluted shares (mm) [E] | <…> <cite> |
| Market capitalization [E] | <…> (Price × Diluted shares) |
| Enterprise value [E] | <…> (Market cap + debt + preferred + NCI + pension − cash − investments) |
| Net debt [E] | <…> |
| Fiscal year end / Reporting currency and units | <…> / <e.g., USD millions except per-share> |
| Memo date (as-of) | <YYYY-MM-DD> |
| Depth mode | <quick / standard / deep> |
| Analyst | Claude with the fundamental-analysis skill (automated draft); reviewing analyst: <name to be assigned> |
| Data freshness | <n> Fresh · <n> Aging · <n> Stale (see Appendix A) |

## 2. Thesis in Three Sentences
1. **Setup:** <what the business is and why it deserves attention> [F]/[O] <cite>
2. **Value:** <what the numbers say: probability-weighted value vs. price, and what the market price implies> [E] <cite>
3. **What must go right / key risk:** <the condition that makes the thesis work and the main way it fails> [O] <cite>

## 3. Recommendation Framework (Not Investment Advice)
This is a valuation framework to support the team's discussion. It is not a rating or a recommendation.

| Scenario | Probability | Value per share | vs. current price | What has to happen |
|---|---|---|---|---|
| Bear | <…>% | <…> | <…>% | <…> |
| Base | <…>% | <…> | <…>% | <…> |
| Bull | <…>% | <…> | <…>% | <…> |
| **Probability-weighted** [E] | **100%** | <…> | <…>% | Σ p_i × Value_i = <show the arithmetic> |

- Valuation call (framework): **<Screens undervalued | Screens fairly valued | Screens overvalued>** — rule: ≥ +15% / between −15% and +15% / ≤ −15% vs. price [O].
- Probability rationale: <one line per scenario> [O].
- Most sensitive assumptions: <top 2–3 from the valuation analyst's sensitivity> [E] <cite>

## 4. Business Overview
<4–6 sentences: what it sells, to whom, how it is paid, scale, geography, employees> [F] <cite>

| Revenue mix | FY<t> revenue | % of total | 3-yr CAGR % | Source |
|---|---|---|---|---|
| <segment or product> | <…> | <…> | <…> | <cite> |

Key facts: HQ <…> · Employees <…> · Top-customer concentration <…> · Fiscal year end <…> [F] <cite>

## 5. Financial Profile (5-Year)
Units: <currency, millions except per-share>. FY<t> ended <YYYY-MM-DD>. LTM through <YYYY-MM-DD>.

| Line item | FY<t−4> | FY<t−3> | FY<t−2> | FY<t−1> | FY<t> | LTM | Source |
|---|---|---|---|---|---|---|---|
| Revenue | <…> | <…> | <…> | <…> | <…> | <…> | <cite> |
| Revenue growth % | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| Gross margin % | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| Operating margin % | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| EBITDA | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| Diluted EPS (GAAP) | <…> | <…> | <…> | <…> | <…> | <…> | <cite> |
| Free cash flow | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| FCF margin % | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| SBC % revenue | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| Diluted shares (mm) | <…> | <…> | <…> | <…> | <…> | <…> | <cite> |
| ROIC % | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| ROE % | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| Net debt | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| Net debt ÷ EBITDA (x) | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| Interest coverage (x) | <…> | <…> | <…> | <…> | <…> | <…> | [E] |
| Cash conversion (CFO ÷ NI, x) | <…> | <…> | <…> | <…> | <…> | <…> | [E] |

- Growth and margin read: <2 sentences> [E]/[O]
- Balance sheet and liquidity: <debt maturities, covenants> [F] <cite>
- Earnings-quality flags: <OK / WATCH / RED items with the test result> [E] <cite>
- Filings flags (going concern, auditor, restatements, policy changes): <result> [F] <cite>

## 6. Moat and Competitive Position

| Item | Verdict | Evidence |
|---|---|---|
| Moat rating | **<none / narrow / wide>** | <ROIC − WACC years positive: x of 5; sources scored ≥ 2> <cite> |
| Trend | **<widening / stable / eroding>** | <≥ 2 evidence items> <cite> |

| Moat source | Score (0–3) | Key evidence | Source |
|---|---|---|---|
| <top 3–4 sources> | <…> | <…> | <cite> |

- Five forces summary: <one line each, intensity Low/Med/High> [O]
- Main competitors and share: <…> [F] <cite>

## 7. Valuation
### 7.1 Multiples vs. Own History and Peers

| Multiple | Current (LTM) | Own 5-yr median | Peer median | Premium / (discount) to peers | Source |
|---|---|---|---|---|---|
| P/E (x) | <…> | <…> | <…> | <…>% | <cite> |
| EV/EBITDA (x) | <…> | <…> | <…> | <…>% | <cite> |
| EV/Sales (x) | <…> | <…> | <…> | <…>% | <cite> |
| P/FCF (x) | <…> | <…> | <…> | <…>% | <cite> |

Peer-selection criteria and peers used: <…> [F] <cite>
### 7.2 DCF
Key assumptions (base): revenue growth <…>, EBIT margin <…>, tax <…>, WACC <…>, terminal growth <…> [E]/[O].

| Item | Bear | Base | Bull |
|---|---|---|---|
| Enterprise value | <…> | <…> | <…> |
| Equity value | <…> | <…> | <…> |
| Value per share [E] | <…> | <…> | <…> |
| TV share of EV | <…> | <…> | <…> |
| Implied terminal EV/EBITDA | <…> | <…> | <…> |

Formula: UFCF = EBIT × (1 − t) + D&A − Capex − ΔNWC; EV = Σ UFCF_t × DF_t + TV × DF_N; TV = UFCF_N × (1 + g) ÷ (WACC − g) [E].
### 7.3 Reverse DCF
Market EV <…> implies FCF growth of <…>% per year for 10 years (then <…>% terminal) versus base-case <…>% and 5-yr historical <…>% [E]. Interpretation: <…> [O].
### 7.4 Sensitivity (Base-case value per share)

| WACC ↓ / g → | g − 1.0 pp | g − 0.5 pp | g (base) | g + 0.5 pp | g + 1.0 pp |
|---|---|---|---|---|---|
| WACC − 1.0 pp | <…> | <…> | <…> | <…> | <…> |
| WACC − 0.5 pp | <…> | <…> | <…> | <…> | <…> |
| **WACC (base)** | <…> | <…> | **<…>** | <…> | <…> |
| WACC + 0.5 pp | <…> | <…> | <…> | <…> | <…> |
| WACC + 1.0 pp | <…> | <…> | <…> | <…> | <…> |

## 8. Management and Governance

| Dimension | Finding | Grade (Strong / Adequate / Weak) | Source |
|---|---|---|---|
| CEO / CFO tenure and record | <…> | <…> | <cite> |
| Capital allocation (5-yr buybacks, M&A, dividends) | <…> | <…> | <cite> |
| Compensation vs. performance | <…> | <…> | <cite> |
| Insider activity (12 months, Form 4) | <…> | n/a | <cite> |
| Ownership and activists | <…> | n/a | <cite> |
| Board independence and governance | <…> | <…> | <cite> |
| Related-party transactions | <…> | n/a | <cite> |

## 9. Risks (Ranked) and the Short Thesis

| Rank | Category | Risk | P | I | Score | Band | Source |
|---|---|---|---|---|---|---|---|
| 1 | <…> | <…> | <…> | <…> | <…> | <H/M/L> | <cite> |

Scoring: Score = P × I (each 1–5); High 15–25, Medium 8–14, Low 1–7 [O].
**Steelman of the short thesis:** <headline>. Pillars: <3–4 bullets with facts and citations>. Downside value if right: <…> [E] (method <…>). Strongest rebuttal: <…> [O].

## 10. Catalysts Timeline

| Date | Event | Type | Direction (+ / − / ±) | Scenario affected | Confirmed / Estimated | Source |
|---|---|---|---|---|---|---|
| <YYYY-MM-DD> | <…> | <…> | <…> | <…> | <…> | <cite> |

Guidance status and track record: <…> [F]/[E] <cite>. Estimate revisions: <…> (SECONDARY) <cite>. Short interest (positioning datum only): <…> <cite>.

## 11. What We Would Need to Believe

| # | Belief required for the base case | Linked metric and threshold | Evidence so far | Status (Supported / Unproven / Contradicted) | Source |
|---|---|---|---|---|---|
| 1 | <…> | <…> | <…> | <…> | <cite> |

## 12. Open Questions and Data Gaps

| # | Question or gap | Type (not found / not disclosed / UNVERIFIED / STALE / UNRESOLVED conflict) | Why it matters | Who or what could resolve it |
|---|---|---|---|---|
| 1 | <…> | <…> | <…> | <…> |

## 13. Source List with Dates

| ID | Document (form, period) | Publisher | Accession no. / URL | Document date | Data as-of | Retrieved | Primary / Secondary | Used in sections |
|---|---|---|---|---|---|---|---|---|
| S1 | <…> | <…> | <…> | <YYYY-MM-DD> | <YYYY-MM-DD> | <YYYY-MM-DD> | <…> | <…> |

## Appendix A — Reconciliation Table

| Metric | Period | Filings analyst | Financial-statement analyst | Valuation analyst | Other | Max spread % | Resolved value | Basis of resolution | Status (MATCH / RESOLVED / UNRESOLVED) | Source | Staleness |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Revenue | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <cite> | <…> |
| EBITDA | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <cite> | <…> |
| Free cash flow | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <cite> | <…> |
| Diluted share count | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <cite> | <…> |
| Net debt | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <…> | <cite> | <…> |

> Guidance (deep mode only): append Appendix B — Peer Comps Table (all peers, all multiples, medians, exclusions) and Appendix C — Scenario Model (assumptions and outputs per scenario, with the spreadsheet path).

---
***Disclaimer.** This material is produced by an automated research workflow for informational and educational purposes only. It is not investment advice, a recommendation, or an offer to buy or sell any security. Figures may be incomplete, delayed, or wrong; verify every number against the cited primary source before relying on it. Valuation outputs are model-dependent estimates, not predictions. Nothing here considers any person's objectives, financial situation, or needs.*

````

## Appendix D — Verification Log (required, all depths)

| Item | Value (units, period) | Status (VERIFIED / SOURCED / UNVERIFIED / NOT FOUND / MODEL) | Check performed | Source (link) |
|---|---|---|---|---|
| Share price | <…> | UNVERIFIED | Single price feed; no second source | <link> |
| <one row per headline figure and each sector metric> | <…> | <…> | <…> | <link> |

N sourced figures, M also cross-checked (N = VERIFIED + SOURCED + UNVERIFIED; M = VERIFIED); NOT FOUND n; MODEL n. Never mark a figure VERIFIED without an independent check. Citations are clickable links where a URL was actually seen; never invent a URL. Sector playbooks (bank SIC 6021/6022/6029/6035/6036, REIT 6798, software 7370-7374): report a sector metric only if derivable, else `not found`; derived approximations (FFO, NIM proxy) are [E] and UNVERIFIED.

## Quick template (one page)
````markdown
# Investment Memo (Quick, one page) — <Company legal name> (<TICKER>)

> Guidance: ≈ 450–550 words including tables. Keep all 13 headings in order. Use short-form citations `[S<n>, p.<x>, as of <YYYY-MM-DD>]`.

## 1. Header
<Company> · <TICKER>/<Exchange> · Price <…> (<date>) · Market cap <…> · EV <…> · As-of <YYYY-MM-DD> · Analyst: Claude skill draft; reviewer <…> · Units <…>
## 2. Thesis in Three Sentences
<Setup.> <Value.> <What must go right / key risk.> [tags + cites]
## 3. Recommendation Framework (Not Investment Advice)

| Scenario | Prob. | Value/share | vs. price |
|---|---|---|---|
| Bear | <…>% | <…> | <…>% |
| Base | <…>% | <…> | <…>% |
| Bull | <…>% | <…> | <…>% |
| Weighted [E] | 100% | <…> | <…>% |

Valuation call (framework): <Screens undervalued | fairly valued | overvalued> [O].
## 4. Business Overview
<2 sentences + top 2 revenue lines with %> <cite>
## 5. Financial Profile (5-Year)

| Metric | FY<t−2> | FY<t−1> | FY<t> | LTM |
|---|---|---|---|---|
| Revenue | <…> | <…> | <…> | <…> |
| Operating margin % | <…> | <…> | <…> | <…> |
| FCF | <…> | <…> | <…> | <…> |
| Net debt ÷ EBITDA (x) | <…> | <…> | <…> | <…> |

One-line earnings-quality and filings-flag verdict <cite>. (Full five-year table: standard mode.)
## 6. Moat and Competitive Position
Rating <none|narrow|wide>, trend <widening|stable|eroding>; one evidence line <cite> [O].
## 7. Valuation
P/E <…>x, EV/EBITDA <…>x vs. peer median <…>x/<…>x; base DCF <…>/share (WACC <…>%, g <…>%); reverse DCF: market implies <…>% FCF growth for 10 yrs [E] <cite>. (Sensitivity grid: standard mode.)
## 8. Management and Governance
CEO/CFO tenure <…>; 5-yr buybacks/M&A summary <…>; net insider activity (12m) <…> <cite>.
## 9. Risks (Ranked) and the Short Thesis
Top 3 by Score: <risk (P×I=Score)> ×3. Short thesis in one sentence <…> [O].
## 10. Catalysts Timeline
Next 3 dated events: <date — event> ×3 <cite>.
## 11. What We Would Need to Believe
<3 beliefs with the metric that tests each>.
## 12. Open Questions and Data Gaps
<Top 3 gaps; count of not found / UNVERIFIED / STALE items>.
## 13. Source List with Dates
<Up to 8 key sources: ID, document, accession/URL, date; total sources used: n.>

*Not investment advice. Fundamental analysis only.*

````
