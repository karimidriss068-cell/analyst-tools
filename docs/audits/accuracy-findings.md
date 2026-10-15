# Accuracy findings (Phase 2): what the independent check found

Source of truth: each ticker's latest 10-K statement tables, read from the filing HTML by `lib/audit/statements.js` (see `accuracy.md` for the per-figure
table). 25 tickers x 8 figures = 200 figures. Final state: **199 MATCH / EXPLAINED, 1 DOCUMENTED GAP (NEE capital expenditure), 0 unexplained mismatches.**

## Tool defects the check found (and fixed, each with a test)

| # | Ticker(s) | What was wrong | Size | Fix | Test |
|---|---|---|---|---|---|
| 1 | JNJ | Total debt counted the current portion twice (LongTermDebt total + loans & notes payable) | +$2.0B (49.9B vs 47.9B) | debt follows the balance-sheet face (`lib/memo/debt.js`, `ixstatement.faceDebt`) | `test/face-debt.js` |
| 2 | PFE, MRK | Total debt used only the current-portion tag and missed other current borrowings | -$157M, -$289M | same | `test/face-debt.js` |
| 3 | KO | Short-term debt took commercial paper only, missing "loans and notes payable" | -$56M | `NotesAndLoansPayable` in the chain | `test/registry.js` |
| 4 | CVX | Notes-level `DebtCurrent` ($10.9B, mostly reclassified to long-term) added on top of long-term debt | +$9.9B | only concepts presented on the balance sheet count | `test/face-debt.js` |
| 5 | AMZN | Balance sheet has no current-debt line (current portion sits in accrued expenses) | n/a | current portion from the debt note added and labelled | `test/face-debt.js` |
| 6 | JPM | A short-term borrowings tag ($64.8B) was reported as total debt; long-term debt ($435B) missing | -$435B | face debt, `...IncludingCurrentMaturities` concept | `test/face-debt.js` |
| 7 | TSLA | Debt excluded finance leases that the balance sheet includes | -$1.8B | face debt | `test/face-debt.js` |
| 8 | PFE | Derived operating income double counted interest (the issuer's "Other (income)/deductions-net" line already contains it) | +$2.1B (16.3B vs 14.2B) | face-of-statement derivation (`ixstatement.faceNonOperating`) | `test/face-debt.js` |
| 9 | MRK, LLY, IBM, XOM, CVX | same defect family: non-operating items taken from note-level tags instead of the lines the statement presents; pension non-service cost; extension concepts | $0.4B-1.0B each | face derivation + `OtherExpenseAndIncome`, non-service pension as non-operating | `test/face-debt.js` |
| 10 | LLY | Capex missing (tag `PaymentsToAcquireOtherPropertyPlantAndEquipment`) | FCF unavailable | tag added | `test/gaps-fixes.js` |
| 11 | PFE, MRK, LLY, ABBV | Gross profit missing (not presented) | blank | derived = revenue - cost of goods sold, labelled DERIVED | `test/gaps-fixes.js` |
| 12 | XOM | Ticker maps to a new holding-company CIK with no 10-K | whole memo | follow the old registrant's accession prefix (snapshots + pipeline) | `test/refresh.js` |
| 13 | XOM | Diluted weighted shares not tagged | blank | basic used, labelled DERIVED | coverage run |
| 14 | UNH, PLD, O | SIC 6000-6799 treated as "financial": revenue, operating income, EBITDA, EV, DCF all blank | whole valuation | managed care (6324), real estate (65xx), REIT (6798), patent owners (6794) are no longer "financial" (REIT caveat added) | `test/gaps-fixes.js`, live memos |
| 15 | PLD | Dividends per share took a tag valued 0.03 (cash paid 4.04) | 100x | choose the DPS tag consistent with dividends paid / shares + plausibility rule | `test/plausibility.js` rule `dps_vs_implied` |
| 16 | NEE | Revenue used contract revenue only (25.8B vs 27.4B presented) | -6% | revenue concept presented on the income statement goes first (`faceRevenue`) | `test/face-debt.js` |
| 17 | CAT | Net income took `ProfitLoss` (incl. NCI, 8,882) over the attributable tag (8,884) because `NetIncomeLoss` for FY2025 exists only in the proxy (DEF 14A) | -$2M | chain order | `test/registry.js` |
| 18 | IBM | Statements are in Exhibit 13; the 10-K main document has none | no cross-checks | EX-13 fetched by refresh and by the 10-K loader | `test/refresh.js` |
| 19 | PLD | DATA_LAG / NOT_TAGGED reasons mislabelled, share-repurchase row matched "repurchase of debt" | report | reason inheritance, debt rows excluded | `test/coverage.js` |

## Reader limitations found and fixed (not tool errors)
Note-reference columns (XOM), split cash-flow statements (PEP), MD&A summary tables outranking statements, quarterly tables (PLD), "(Note 7)" and
footnote suffixes, DPS only in prose or in a label amount list (JPM, KO, PEP, CAT, NEE), "Net cash from operations" (MSFT), repeated "Term debt" rows (AAPL),
parenthetical VIE rows after "Total liabilities and equity" (BAC), header sections such as "Short-term borrowings:" (CAT).

## How independent is it, honestly
* The tool side uses companyfacts XBRL (plus the 10-K's inline XBRL for the face-of-statement rules). The reader uses the statement tables' printed labels and numbers.
* The reader was developed against these same 25 filings and was corrected whenever it, rather than the tool, was wrong. Every correction is a test
  in `test/statements.js`. The risk is that reader and tool now share definitions: the non-operating-item policy (interest, other income/deductions,
  non-service pension, investment gains, FX) and the revenue definition are shared choices, documented here, not independent facts.
* "Operating income" is not a number the filing prints for JNJ, PFE, MRK, LLY, XOM, CVX, IBM, O: it is derived and verified against a build from the
  statement's own rows ("EXPLAINED"), not against a printed figure.
* Page numbers: the filings are HTML; the record gives Item 8, the statement title and the table index, not a PDF page.
* Scope: latest fiscal year only; not LTM, not quarterly, not peers' multiples.
