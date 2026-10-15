# Known limits

What this tool cannot do today, stated so nobody has to discover it. Each limit has a visible behaviour in the memo, not a silent gap.

## Earnings-release layouts (8-K Item 2.02)
The memo reads the newest earnings release for the latest quarter: headline sales / net income / EPS, GAAP-to-adjusted reconciliation, operational growth, guidance. Figures are only shown when they pass a cross-check against the 10-Q XBRL for the same period. Otherwise the memo says **"earnings release layout not recognized"** with a link to the 8-K and shows no release figures.

| Issuer | Release | What happens | Why |
|---|---|---|---|
| **BAC** (Bank of America) | 8-K filed 2026-10-14, Exhibit 99.1 | Layout not recognized; no figures shown | Exhibit 99.1 is a narrative press release with no HTML tables ("Net income of $3.5 billion", "Revenue of $11.6 billion, up 4%" appear only in running text). The tables are in other exhibits (99.2, 99.3) that this reader does not interpret as the headline table. |
| **PLD** (Prologis) | 8-K filed 2026-10-15, Exhibit 99.1 | Layout not recognized; no figures shown | Exhibit 99.1 is a "Supplemental Information" package (company profile, leasing and capital-deployment schedules), not a results press release; there is no income-statement summary with sales, net income and EPS rows. REIT measures (Core FFO, same-store NOI) are not read. |
| **WMT** (Walmart) | 8-K filed 2026-08-20 | Layout not recognized; figures suppressed | The row read as "sales" was a segment (U.S.) figure, which disagreed with the 10-Q total for the same quarter; the cross-check suppresses it rather than showing a wrong number. |
| **CVX** (Chevron) | 8-K filed 2026-07-31 | Layout not recognized; figures suppressed | Sales and net income rows disagreed with the 10-Q XBRL (period or measure mismatch); suppressed. EPS matched but is not shown alone. |
| JPM, MSFT | | Partial | Headline rows are read; the year-ago cross-check is NOT_FOUND because bank revenue concepts and fiscal Q4 are not in the 10-Q XBRL series used. |

Rule: a release is never partially trusted. If sales or net income disagree with the 10-Q XBRL (current period or year-ago period), all headline figures for that release are withheld.

## Peer revenue mix
Mix similarity is a **label** overlap between disclosed business lines. When no label matches, the memo says "revenue mix not measured", not 0%, and the mix component is left out of the score (the other components are re-weighted). A product-level mix (e.g. branded drug names) can therefore not be compared with a category-level mix.

## AI commentary
Off by default. See [docs/ai.md](ai.md). It cannot introduce numbers; it can only restate figures the code computed, and any sentence that does not is deleted.

## Other
- **Tag classification** is declared per section and heading and spot-tested; it is not inferred per number.
- **Click-to-source** opens the exact filing document and names the section in the link title (for example "Item 8 financial statements"); it does not scroll to the line inside the filing.
- **Daily AI spend cap** is stored in a file in the OS temp directory. On serverless hosts with an ephemeral filesystem the cap resets when the instance recycles; the per-minute rate limit is in-process.
- Word and PDF were validated structurally and visually (rasterised pages), not in Microsoft Word / Acrobat.
