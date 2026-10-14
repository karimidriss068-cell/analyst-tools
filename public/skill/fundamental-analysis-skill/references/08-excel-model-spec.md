# Excel model specification (deep mode, or when the user asks for a spreadsheet)

Build with Claude's file creation (Python `openpyxl`, or Claude's built-in spreadsheet skill). The workbook must use **live formulas** (no pasted results) so changing an input recalculates everything. It contains only values you sourced - blank input = `not found`, never a guess. Not investment advice.

## Conventions
- Inputs: blue font, pale-yellow fill, with a Source cell next to each (`[Source: <doc> <period>, p.<x> / <accession or URL>, as of <date>]`). Formulas: black font. Key outputs: green fill.
- Units: reporting currency, millions; per-share in currency units; percentages as decimals. Capex and interest entered as positive magnitudes.
- Five fiscal-year columns, oldest -> latest; projections Y1..Y5. Wrap formulas in `IFERROR(...,"n/a")` so missing data shows `n/a`, not `#DIV/0!`.
- After saving: recompute (LibreOffice headless if available) or at least scan for formula errors and report the count. If you could not recalculate, say "formulas not recalculated in the sandbox".

## Sheets
1. **Cover** - company, ticker, as-of date, probability-weighted value, price, valuation call, check status, legend, disclaimer.
2. **Inputs** - identity, dates (as-of, price date, balance-sheet date, share-count date), price, basic shares, option/RSU/convertible dilution (treasury-stock method), EV bridge (debt, cash & ST investments, preferred, NCI, pension deficit after tax, equity investments), WACC inputs (risk-free, beta, ERP, size premium, pre-tax cost of debt, tax rate), terminal growth, exit multiple.
   Calculated: DilShares = basic + options + RSUs + convertibles; MktCap = Price x DilShares; NetDebt = Debt - Cash; EV = MktCap + NetDebt + Pref + NCI + Pension - EquityInvestments.
3. **Historical** - 5 years of reported lines (revenue, COGS, operating income, D&A, SBC, interest, pre-tax income, tax, net income, CFO, capex, AR, inventory, AP, cash, debt, assets, equity, diluted shares) with derived metrics as formulas: growth, gross/operating/EBITDA/FCF margins (EBITDA = op income + D&A; SBC not added back; FCF = CFO - capex), SBC % revenue, NOPAT, invested capital (debt + equity - cash), ROIC = NOPAT / average invested capital, ROE, net debt / EBITDA, interest coverage, DSO/DIO/DPO, CFO/NI, dilution, and flags: accrual ratio (NI - CFO)/avg assets (RED > 10%), receivables growth minus revenue growth (RED > 10 pp), non-GAAP gap (RED > 30%).
4. **Drivers** - bear / base / bull blocks: probability (sum to 100%, [O]), revenue growth, EBIT margin, D&A %, capex %, tax rate on EBIT by year Y1-Y5; NWC % of incremental revenue; terminal growth; WACC adjustment.
5. **WACC_Build** - Ke = rf + beta x ERP (+ size premium); Kd after tax = Kd x (1 - t); weights from market cap and debt; WACC = E/V x Ke + D/V x Kd(1-t).
6. **DCF** - per scenario: UFCF = EBIT(1-t) + D&A - capex - change in NWC; discount at WACC; terminal value = UFCF x (1+g)/(WACC - g) with a hard check WACC > g; exit-multiple cross-check (deep); EV -> equity bridge -> value per share.
7. **Sensitivity** - 5x5 value per share for WACC (+/-1%, +/-2%) x terminal growth, each cell a real formula.
8. **ReverseDCF** - constant FCF growth over 10 years that equals the market EV (solve with formulas or a goal-seek table; state the method).
9. **Scenarios** - probabilities x values -> probability-weighted value vs price; valuation call rule: >= +15% Screens undervalued; -15..+15% fairly valued; <= -15% overvalued.
10. **Comps** - target + 8-10 peers (deep): price, market cap, EV, EV/EBITDA, P/E, EV/Sales, growth, margins, mean/median/high/low, selection criteria text.
11. **Checks** - sum of probabilities = 100%, WACC > g, balance-sheet/EV bridge tie-out, staleness of price and share count, count of blank inputs.
12. **Sources** - numbered source log (document, period, page, accession/URL, as-of date) matching the memo's Source List.
