# GOAL.md: build once, audit against the goal, stop at preview

GOAL.md is the standing spec. `npm run goal-audit` (scripts/goal-audit.js) checks every criterion in section 2 and writes docs/goal-audit.md with PASS / FAIL / NOT VERIFIED and the evidence.

## 1. Goal

A tool that produces a sourced, honest, professional research memo on any large US-listed company in seconds, which a senior buy-side analyst would trust. Quick and deep memos tell the same story. Nothing is guessed. The tool is judged on reliability, honesty, usefulness and speed.

## 2. Acceptance criteria

Test set: JNJ, JPM, XOM, PEP, AAPL, KO, CAT, MSFT, HD, WMT, NKE, O. Quick and deep memos in PDF, Word, HTML and Excel.

Reviewer requests (the senior reviewer's latest feedback; these outrank everything else):

- **R1. Drivers, competition, pipeline, patent expirations.** Every memo has a section on what drives the business and who it competes with. For pharma/biotech (JNJ test): the pipeline by phase, and loss-of-exclusivity / patent expiry dates for the top products, with the revenue each represents, taken from 10-K/10-Q/8-K text. Each item has a source and page or filing reference. Where the filings don't say, write "not found in filings" with the reason. Judgment (who is winning, whether a drug will succeed) stays in clearly labelled "Analyst input" boxes. Never invent.
- **R2. Peer comparison, refined.** Each peer table shows ticker, name, revenue, margin, EV/EBITDA, P/E, EV/Revenue, the period used, and why that peer was chosen. At least 4 peers used for each multiple, or a labelled widening step or a plain reason why fewer were possible. Quick and deep give identical medians. JNJ's current medians do not change. The reviewer named MRK, BMY, GILD and AstraZeneca: show these as a separate "Reference comps" table with their own multiples, labelled "not included in the median" so the median doesn't shift. AstraZeneca files a 20-F, so state that as the reason it can't be computed. No hand-picked lists inside the median logic.
- **R3. Latest quarter, consistently.** Ratios and valuation use the latest filed quarter (LTM). Every ratio shows its as-of date, and all LTM figures share one date. If a newer 10-Q is filed than the one used, the audit fails.
- **R4. Length.** The first thing in every memo is a 1-2 page executive summary (exactly 2 pages, each at least 85% filled where data exists, body at least 7 pt). The main memo's deep version is at most 22 pages and the quick version at most 11. Appendices are a separate file. The reviewer found 27 pages too long, so check that nothing sits in the main body that could go in an appendix.
- **R5. Bull/bear thesis.** The executive summary has a bull case and a bear case, each with 3-5 points. Every point is backed by a number from the memo with its [F]/[E]/[O] tag and source. No point is made up of opinion alone. Add a fail check that rejects a thesis point with no linked number.
- **R6. Regression.** The reviewer's original 7 points from the first review stay satisfied. List them from the repo docs and history into docs/reviewer-points.md, each with the test that proves it. If you cannot find a point, say so.

General:

- **A. Honesty.** Every number has an [F]/[E]/[O] tag and a source or formula. No default forward assumptions. Missing items say "not found"/"not set" with a reason. Zero banned words in any output. The credit line appears only in the site footer.
- **B. Reliability.** Every memo succeeds with no failed module. The slowest memo is under 30 s. 5 concurrent deep requests finish under 30 s. A simulated upstream failure falls back to labelled cache.
- **C. Sanity.** Flag absurd values (P/E over 200, negative market cap, EV below zero, margins over 100%, figures 100x off) and fail on any unexplained one.
- **D. Outputs.** PDF, Word and Excel open without error (Word structure and LibreOffice conversion as the test); Excel formulas evaluate.
- **E. Independent review.** After the build, spawn a fresh review agent that has not seen the work. Give it only the 12 test summary PDFs, the JNJ deep PDF, and the R1-R5 list. Ask it to act as a skeptical senior analyst and list anything wrong, missing or misleading. Include its findings verbatim. Every valid finding is a FAIL to fix.

## 3. Work loop

1. Run goal-audit for a baseline.
2. For each FAIL, fix the root cause, add a test, re-run.
3. Repeat until nothing fails, at most 4 loops.
4. If a criterion can't be met, don't force it: mark it NOT MET with the evidence and the reason.
5. All existing tests must keep passing; never loosen a test without saying which and why.

Also do: peer quality outside healthcare (widen in labelled steps when fewer than 4 pass), extend the shipped peer cache to cover new candidates, add the npm audit findings (uuid, exceljs, moderate, breaking fix not applied) to docs/known-limits.md.

## 4. Release rules

Bump the version to 0.7.0, push to the release branch, build a preview, run the full audit and goal-audit against it. Stop there. Do not promote, set the alias, or merge. Wait for the word "promote".

On "promote": promote, set the alias, get the real id from `vercel inspect analyst-tools.vercel.app`, run the audit and 5 concurrent JNJ deep requests against production, then quick memos for AAPL, KO and CAT. If production fails on a rerun, roll back to the previous id and report it. Merge to main only after production passes.

Never turn on the AI layer, never delete data, never change any production setting other than the alias.

## 5. Final report (one message, under 50 lines)

A table of every criterion (R1-R6, A-E) with PASS / FAIL / NOT VERIFIED and one line of evidence; what changed; the review agent's findings; the preview URL; the peer table for the 12 test companies (peers used, any widening step); the JNJ reference comps table (MRK, BMY, GILD, AZ); anything NOT MET and why. No step-by-step narration.
