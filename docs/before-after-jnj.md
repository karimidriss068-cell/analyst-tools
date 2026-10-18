# JNJ before / after: v0.3.0 vs v0.4.0

Both memos were generated live from SEC EDGAR for Johnson & Johnson, FY2025 (10-K filed 2026-02-11), on 2026-10-15. "Before" is the code at commit `1be09e9` (the v0.3.0 baseline before the director-feedback work); "after" is this branch. Files: `docs/samples/JNJ_v0.3.0_memo.docx` / `.json` and `docs/samples/JNJ_deep_memo.*`.

## The director's four complaints

| Complaint | v0.3.0 | v0.4.0 | Source (after) |
|---|---|---|---|
| Dividends missing | **absent from the memo** | $12.4B (VERIFIED) | 10-K 0000200406-26-000016 |
| Operating profit missing | **not found** | $25.3B (DERIVED) (derived: pre-tax income less non-operating lines, formula shown) | 10-K 0000200406-26-000016 |
| ROIC missing | **absent from the memo** | 19.0% (DERIVED) (formula shown; cost-of-capital comparison uses a labelled placeholder) | derived from filed figures |
| R&D too low | R&D intensity 0.1% (SOURCED) (wrong: a sub-line was read) | R&D $14.7B (VERIFIED), intensity 15.6% (SOURCED) | 10-K 0000200406-26-000016 |

## Other changes visible on the same memo

| Item | v0.3.0 | v0.4.0 |
|---|---|---|
| Valuation label | "over" (-23.3% vs price) on placeholder inputs | none: withheld until you set growth, WACC and terminal growth |
| Peer P/E median | 42.01x over n=5 (high 116.15x included) | 29.32x over n=3; 4 peers NM (negative or above the limit), median and interquartile range |
| Numbers not found | 14 | 0 |
| Numbers independently verified | 37 of 126 | 48 of 190 |
| Open gaps listed | 26 | 11 (each with a reason code) |
| Opening story (going well / getting worse / key debate) | none | 13 computed, tagged items |
| Growth drivers | none | product contribution to growth, segment profit, MD&A approvals table and launch statements, quoted |
| Latest quarter | none | reported vs adjusted, reconciliation, operational growth, guidance (RAISED vs prior vintage), cross-checked to the 10-Q |
| Cash flow and returns | none | 3-year projection, three cases with dividend cover, buybacks, share count, net debt, ROIC vs cost of capital |
| Structure and tags | 12 sections, partly tagged | 13 sections, every number tagged [F] / [E] / [O]; every [F] links to its filing |

## What did not change

- Valuation inputs remain placeholders until you set them; the DCF is a framework, not a forecast.
- Price is a single delayed secondary feed and stays UNVERIFIED.
- JNJ pipeline detail comes only from quoted filing text (MD&A table and the earnings-release sentences); nothing is written by the tool.
