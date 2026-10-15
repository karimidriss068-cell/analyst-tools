# PROGRESS (resume point)

**Branch:** `director-release` (from `main` @ d8b97c8). Do not push to `main`, deploy, or call paid APIs without asking.

## State
- Phase 0 baseline audit written: `docs/audits/director-traceability.md` (0 DONE / 26 PARTIAL / 8 MISSING).
- Earlier work on `main` (3 phases): derived operating income, tag fallbacks, plausibility, peer median/IQR + toggles, valuation label policy, decision numbers, 3-yr projection, reverse DCF text, latest-quarter panel, segment revenue from iXBRL, computed opening story. JNJ-only evidence.

## Phase status
- Playwright setup: DONE (dev dependency, Chromium headless shell, scripts ported, `npm run test:browser`).
- Phase 1: DONE. Refresh CLI + snapshots + what's-new (`lib/refresh/*`, `scripts/refresh.js`), freshness banner + per-section as-of (`lib/memo/freshness.js`), tag registry (`lib/registry/metrics.js`, 44 metrics, 180 unit tests).
- Phase 2 (zero silent gaps), in batches of 5 from the golden set:
  - Loose ends closed: re-downloaded refresh files = submissions.json + companyfacts.json (data.sec.gov sends no ETag/Last-Modified; now reused <=24h when no new filing); `--watchlist --limit 5` tested live (and a comment-parsing bug fixed); contrast: 12 findings -> 1 real (hero links, fixed) + 11 checker false positives (checker improved, now 0).
  - Tooling: `npm run coverage -- T` (FOUND/DERIVED/NOT AVAILABLE + reason code), `npm run verify -- T` (8 figures vs the 10-K's own statement tables), `docs/audits/accuracy.md`, `docs/audits/coverage/SUMMARY.md`.
  - Batch 1 JNJ PFE MRK LLY ABBV: DONE, 8/8 verified each (see accuracy.md). Bugs found by verification and fixed: total debt double counting / missing other current debt; derived operating income double counting interest when the issuer's "other" line already contains it (face-of-statement derivation); LLY capex tag; derived gross profit.
  - Batch 2 KO PEP AAPL MSFT NVDA: DONE, 8/8 verified each. Found+fixed: KO loans & notes payable tag (NotesAndLoansPayable = commercial paper + other ST borrowings); independent-reader fixes (split PEP cash-flow statement, MD&A summary tables outranking statements, MSFT "net cash from operations", duplicate "Term debt" rows, DPS in label/prose lists). Coverage: KO R&D NOT_DISCLOSED (10-K states no amount).
  - Batch 3 AMZN JPM BAC XOM CVX: DONE, 8/8 each (banks use a financial figure set). Found+fixed: XOM holding-company successor CIK in snapshots; debt must follow the balance-sheet face (CVX notes-level DebtCurrent 10,918 vs 977 presented; AMZN current portion inside accrued expenses) -> `faceDebt` + `computeDebtFace`; face-of-statement OI now picks the latest-period fact (AMZN lists oldest first), pension non-service cost treated as non-operating (XOM, CVX); diluted shares fall back to basic (derived) when not tagged; reader fixes (note-reference column, kind-specific headings, DPS year-column rules).
  - Batch 4 PLD O HD WMT UNH: DONE, 8/8 each (REIT set replaces capex with total assets). Found+fixed: SIC_FINANCIAL wrongly covered managed care (UNH 6324) and REITs/real estate (PLD, O) -> revenue/OI/EBITDA/DCF were blanked; PLD's "declared" DPS tag (0.03) vs cash paid 4.04 -> DPS now chosen against dividends/shares + plausibility rule; face-debt concept matcher broadened (O revolver/term loans/mortgages; extension concepts valued from the 10-K face); quarterly tables excluded from statement candidates.
  - Batch 5 TSLA IBM CAT T NEE: DONE (NEE: 7/8 + capex documented gap NOT_TAGGED: capex is split over FPL / NEER / nuclear fuel custom lines). Found+fixed: EX-13 annual-report exhibits (IBM), revenue concept from the income-statement face (NEE), ProfitLoss vs attributable net income (CAT), TSLA finance leases in debt, IBM OtherExpenseAndIncome, extension concepts valued from the 10-K face.
  - **Phase 2 gate reached**: 25/25 tickers, 0 silent gaps, 199/200 figures matched/explained + 1 documented gap. See docs/audits/accuracy.md, accuracy-findings.md, coverage/SUMMARY.md. Awaiting review before Phase 3.

## Decisions
- Statuses in the memo register: VERIFIED / SOURCED / DERIVED / UNVERIFIED / FLAGGED / NOT_FOUND / MODEL / ASSUMPTION.
- Plausibility: `suppress` withholds a figure; `review` shows it with a warning.
- Valuation label only when the user sets base growth, WACC and terminal growth.
- Fixtures are SEC public data in `test/fixtures/jnj`; fetch with `scripts/fetch-fixture.js`.

## Open items
See the MISSING rows and "Program-level gaps" in the traceability file. Next: Phase 1 (refresh pipeline, snapshots, tag registry) after the Phase 0 gate.

## Defects found and fixed this phase
- Mobile result view was 883px wide at a 390px viewport (`.two{grid-template-columns:1fr}` grows to min-content); fixed with `minmax(0,1fr)`; smoke test now asserts scrollWidth <= 392.
- Duplicate "newer results" banner removed; raw metric key "netIncome" now shown as "net income".

## Environment notes
- SEC fetches from this machine are slow/intermittent (10-90 s); prefer fixtures for tests.
- No secrets in repo; `ANTHROPIC_API_KEY` is optional and must never be committed.

## Phase 3 batch C (F6/F7)
- Peer table shows "Why:" per included peer; revenue-mix similarity is deep-depth only.
- F7: `lib/memo/release.js` parses the 8-K release (reconciliation, operational growth, guidance vintages, verbatim sentences).
- Defect found by the browser test: `F.n1` was not a function, so `showResult` threw before the peer editor rendered; fixed to `F.n(x,1)`.
- Evidence: `npm test` all suites pass; `node test/smoke-browser.js` PASS incl. peer toggle (LLY excluded, median 34.26 -> 34.27).

## Phase 4 (13-section memo, tags) - see docs/audits/phase4.md
- Director template (default), tagcheck gate, reason-coded not-found, Word/PDF/Excel/HTML outputs validated, NM limits editable, release parser run on 11 more tickers with unit guard and 10-Q cross-check.
- Evidence: npm test 612/0; node test/smoke-phase4.js PASS (live JNJ).
- Open: WMT/CVX release row choice; BAC/PLD layouts; peer mix is label-overlap only.
