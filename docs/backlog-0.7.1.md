# Backlog for 0.7.1

Recorded when 0.7.0 was promoted (2026-10-22). Nothing here has been started. Details and the reviewer's wording are in docs/review-findings.md.

## Named items

1. **PEP's peers are beverages only.** About 60% of PEP's revenue is food (PFNA, LatAm Foods, APAC Foods), and its 10-K names food competitors (Mondelez, Kraft Heinz, Campbell's, Conagra, Hormel, Utz). The SIC screen (2080 group) cannot reach them. Needs a rule-based way to bring in a second business line's industry codes (as the MedTech segment does for JNJ), with no hand-picked list in the median logic and JNJ's medians unchanged.
2. **CAT's peer set is thin.** After the relevance check removed the oil-field machinery names, CAT has 2 peers (CNH, DOV); EV/EBITDA rests on 1 value. Obvious comparables (Deere, SIC 3523) sit in another 3-digit SIC group the widening rule does not reach. The summary and the evidence still quote premiums against a 1-2 peer median (R2-8).
3. **One-time charges filed earlier inside the LTM window are missed.** lib/memo/onetime.js reads only the filing the LTM figures end with (the latest 10-Q / 10-K). A charge booked in an earlier quarter of the LTM window, or one tagged only in an 8-K, is not found.

## Open review findings

### First review (54 findings)
- 49 Truncated text in header tiles and some labels (cosmetic).
- 53 Jargon left unexplained, such as the filing's own segment abbreviations (cosmetic).

### Second review (JNJ, CAT, PEP; 40 findings)
- R2-1 JNJ: the litigation charge also distorts LTM EBITDA and operating margin in the peer comparison and the bull/bear lines (the 0.7.0 one-time line shows both figures, but the peer premium and the evidence use the figure as computed).
- R2-2 JNJ: the $5.5B litigation charge is not explained in the risk section.
- R2-3 JNJ: the approvals list loses the US/EU status marks; one garbled approvals row; pipeline by phase stays thin (the filings name few phases).
- R2-4 JNJ: DARZALEX loss-of-exclusivity not searched in the 10-Q; summary "products at risk" omits SIMPONI / ZYTIGA; MedTech category labels listed as products.
- R2-7 CAT: Cat Financial (financial-services) debt inside total debt inflates EV/EBITDA, with no caveat.
- R2-10 CAT: overlapping geography rows (North America with U.S. / Non-U.S.).
- R2-11 CAT: two segment revenue figures (with and without intersegment sales) unexplained.
- R2-12 CAT: LTM revenue +23.2% unexplained and used against peers.
- R2-13 Reverse-DCF bear point ignores other growth measures (5-year CAGR, LTM growth).
- R2-14 CAT: latest-quarter reason codes inconsistent; section 4 cites the wrong 8-K.
- R2-15 CAT: MD&A quotes are outlook statements that contradict each other.
- R2-16 PEP: story lists only "worse"; the LTM operating-income jump is unexplained.
- R2-17 PEP: 100% payout inside a bull line; a 1.2% share-count fall over four years used as evidence.
- R2-18 PEP: acquisitions omitted from the uses-of-FCF chart though listed elsewhere.
- R2-19 PEP: guidance headline without figures; FY2025 cash-return guidance "not given" though actuals are shown.
- R2-20 PEP: next 10-Q estimated for a fiscal Q4 (52/53-week year).
- R2-21 PEP: PBNA margin decline not flagged.
- R2-22 JNJ: acquired-revenue caveat attached broadly; missing on CAPLYTA.
- R2-23 JNJ: section 9 computes margins for restated years.
- R2-24 JNJ: derived operating-margin rise not tested for one-offs.
- R2-26 Peer periods differ; "newer 10-Q not yet in SEC data" not re-checked for each peer.
- R2-27 Shareholder yield definition (debt change in the numerator) is non-standard.
- R2-29 JNJ: competitor list vs MedTech peers; ZTS / MMM exclusion reasons.
- R2-30 JNJ: identical diluted shares FY2024 / FY2025.
- R2-31 JNJ: guidance "previous" date vs the 8-K date.
- R2-32 JNJ: ambiguous "Cardiovascular" labels (cosmetic).
- R2-33 Verification totals off by the model outputs.
- R2-34 Garbled fragments remaining (doubled quotes, "Mondel?z", embedded "Table of Contents", "the largest decliner was none"). The doubled-tag label was fixed in 0.7.0.
- R2-35 Pharma wording in non-pharma memos (CAT, PEP).
- R2-36 "Thesis:" line is a SIC sentence; price tagged [F].
- R2-37 Short last pages; long lists in the body (cosmetic).
- R2-38 FY2021 growth n/a in section 5 vs a value in section 8.
- R2-39 PEP: receivables not tagged; a debt line cites the 10-Q.
- R2-40 Insider data partial (40 of 65 / 114 Form 4s read); news not reflected in the analysis.

## Known NOT MET (not backlog unless the rules change)
- R5: XOM has 2 bull points under the sign rules on its filed figures.
