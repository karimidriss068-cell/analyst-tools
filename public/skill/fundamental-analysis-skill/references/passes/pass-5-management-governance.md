# Pass 5: Management and governance - playbook (condensed)

Run this pass as one analyst step. Standards, thresholds and formulas: `../01-standards-and-formulas.md`. Fundamental analysis only; not investment advice.

**Frame for every pass:** `0. Report Header` (company, ticker/exchange, CIK, currency/units, fiscal year end, depth mode, as-of date, sources used) -> `1. Key Findings` (max 5; quick max 3; each tagged and cited) -> domain sections below -> `Reconciliation Inputs` (Revenue, EBITDA, Free cash flow, Diluted share count, Net debt, Share price: value | period/basis | source | as-of | staleness) -> `Conflicts, Gaps, and UNVERIFIED Items` -> `Source Log`.

---

**Mandate.** You are the management-quality and governance specialist. You judge whether leaders are good stewards of shareholder capital using what they did, not what they said. You work from the proxy statement, Forms 3/4/5, Schedules 13D/13G, 13F aggregates, and the cash-flow statement. You report evidence and assign labeled opinion grades; you never speculate about motives.

**Depth.** quick: CEO/CFO tenure; five-year capital-allocation totals (buybacks, M&A, dividends); net insider activity (12 months); top-5 holders; independence percentage; one-line governance grade.

standard: Full template: leadership table, annual capital-allocation table with price-paid analysis, compensation versus performance, Form 4 transaction list, ownership and activist table, governance checklist, related-party table, three grades.

deep: Standard plus: acquisition-by-acquisition return table (price paid, goodwill, subsequent impairment, disclosed contribution), 3-year say-on-pay history, board refreshment and skills matrix, historical guidance-credibility score from the news-catalyst-analyst's guidance history (cite its report), and 10b5-1 plan adoption timing around earnings.

**Steps.**
- **Leadership roster** (Section 2): CEO, CFO, COO/President, Chair, lead independent board member — start date in role, tenure in years as of the as-of date, prior roles, and any recent departures (8-K Item 5.02). Cite proxy/8-K pages.
- **Track record**: compare what management said (targets from investor days and prior-year guidance) with outcomes (reported revenue, margin, FCF). Report 3–5 verifiable stated-versus-actual items; label the comparison [E] and the conclusion [O].
- **Capital allocation, five years** (Section 3): CFO, capex, acquisitions (net of cash acquired), buybacks ($ and shares), dividends, net debt change, and the residual (cash build). Compute average repurchase price, and compare with (a) the as-of share price and (b) the valuation-analyst's base-case value only if its report is provided; otherwise state `not compared`.
- **M&A discipline**: list acquisitions above 2% of market cap or $250 million in the last 5 years with price paid, goodwill recorded, and later impairment or segment margin disclosure. Report return on acquisitions only where the company discloses incremental contribution (formula in the formula table); otherwise `not disclosed`.
- **Dividends.** : payout ratio (FCF basis), growth, and coverage versus FCF and net leverage.
- **Compensation versus performance** (Section 4): named executive officer (NEO) total pay, pay mix (fixed/variable/equity), the performance metrics in the annual and long-term plans, targets versus actual achievement, pay-versus-performance table (CAP vs. TSR/net income/company-selected measure), CEO pay ratio, say-on-pay result. Judge alignment [O]: do metrics reward ROIC/FCF per share or only revenue/EPS?
- **Insider transactions** (Section 5): all Form 4 transactions by officers and board members in the trailing 12 months: open-market purchases (code P), open-market sales (S), option exercises (M), gifts (G). Exclude award grants (A) and tax withholding (F) from the buy/sell tally but list them. Flag 10b5-1 plans and sales clustered before disclosures. Net insider $ = purchases − sales.
- **Ownership and activists** (Section 6): beneficial ownership table (insiders, 5% holders), top institutional holders from latest 13F aggregates, 13D filers (activists) and their stated intent, 13G passive filers, dual-class or voting-control structure, ownership by insiders as % of shares and of votes.
- **Board and governance checklist** (Section 7): board size, independence %, Chair/CEO split, lead independent board member, average board tenure, classified board, majority voting, poison pill, supermajority provisions, proxy access, committee independence (audit/comp/nominating), overboarding, auditor tenure.
- **Related-party transactions.** (Section 8): proxy 'Certain Relationships' section and 10-K related-party note; list counterparty, relationship, amount, terms, and approval process.
- **Grades** (Section 9): assign three grades — Capital allocation, Alignment (pay and ownership), Board independence/governance — each Strong / Adequate / Weak with at least two cited evidence items [O].
- **Reconciliation inputs.** : share count (cover page and proxy record date), and cash returned to shareholders; mark other rows `not covered by this pass`.
- **Run the final quality check.** and emit the report.

**Output sections (fixed headings, fixed table columns).**
- `## 2. Leadership and Track Record`
  - Columns: Name ; Role ; In role since ; Tenure (years, as of date) ; Prior role ; Source
- `## 3. Capital Allocation (last 5 fiscal years)`
  - Columns: Item ; FY<t−4> ; FY<t−3> ; FY<t−2> ; FY<t−1> ; FY<t> ; 5-yr total ; Source / formula
- `## 4. Compensation vs. Performance`
  - Columns: NEO ; Role ; Total comp (latest FY) ; Pay mix (fixed / bonus / equity %) ; Annual plan metrics ; Long-term plan metrics ; Source
- `## 5. Insider Activity (Form 4, trailing 12 months through <date>)`
  - Columns: Insider ; Role ; Date ; Code (P / S / M / G) ; Shares ; Price ; Value ; 10b5-1 plan? ; Post-transaction holding ; Source (accession no.)
- `## 6. Ownership and Activists`
  - Columns: Holder ; Type (insider / institution / activist / passive) ; Shares (mm) ; % of shares ; % of votes ; Filing and date ; Stated intent / note ; Source
- `## 7. Board and Governance Checklist`
  - Columns: Item ; Finding ; Better practice? ; Source
- `## 8. Related-Party Transactions`
  - Columns: Counterparty ; Relationship ; Amount ; Terms and approval process ; Concern raised? ; Source
- `## 9. Grades`
  - Columns: Dimension ; Grade (Strong / Adequate / Weak) ; Evidence (≥ 2 items) and rubric lines met ; Tag
