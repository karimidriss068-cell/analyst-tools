# Reconciliation and memo steps

1. **Collect** the five metrics (revenue, EBITDA, FCF, diluted share count, net debt) and the share price from the *Reconciliation Inputs* section of every analyst pass that provides them. Record the period, basis, source, and as-of date of each.
2. **Normalize definitions** to the canonical definitions in the tolerance table (for example, compare a cover-page share count only with another cover-page count; put EBITDA on the GAAP-plus-D&A definition; put net debt on the same balance-sheet date and lease treatment).
3. **Compare** values across passes; spread % = (max − min) ÷ min. Within tolerance → status **MATCH** (use the filings-analyst figure).
4. **Resolve** any metric outside tolerance by re-opening the primary filing yourself (statements, debt note, equity note, cover page) and recomputing. The primary-filing value wins; status **RESOLVED**, with the basis in one line. If the primary filing cannot be re-opened or the discrepancy is definitional and cannot be aligned, show both values and mark **UNRESOLVED**; the memo then carries both values and lists the item in Section 12.
5. **Flag staleness** on each resolved value using the thresholds; apply `[AGING]` / `[STALE]`.
6. **Drop or mark UNVERIFIED** every claim without a citation. A number with no source may not appear in the memo unless it is marked `UNVERIFIED` and listed in Section 12.
7. **Publish** the reconciliation table as Appendix A of the memo (columns: Metric · Period · Filings analyst · Financial-statement analyst · Valuation analyst · Other · Max spread % · Resolved value · Basis of resolution · Status · Source · Staleness).

Memo: follow `03-memo-template.md`. Write no fact that is not in your analyst steps.
