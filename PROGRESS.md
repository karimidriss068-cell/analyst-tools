# PROGRESS (resume point)

**Branch:** `director-release` (from `main` @ d8b97c8). Do not push to `main`, deploy, or call paid APIs without asking.

## State
- Phase 0 baseline audit written: `docs/audits/director-traceability.md` (0 DONE / 26 PARTIAL / 8 MISSING).
- Earlier work on `main` (3 phases): derived operating income, tag fallbacks, plausibility, peer median/IQR + toggles, valuation label policy, decision numbers, 3-yr projection, reverse DCF text, latest-quarter panel, segment revenue from iXBRL, computed opening story. JNJ-only evidence.

## Phase status
- Playwright setup: DONE (dev dependency, Chromium headless shell, scripts ported, `npm run test:browser`).
- Phase 1: DONE pending your review. Refresh CLI + snapshots + what's-new (`lib/refresh/*`, `scripts/refresh.js`), freshness banner + per-section as-of (`lib/memo/freshness.js`), tag registry (`lib/registry/metrics.js`, 44 metrics, 180 unit tests).
- Phase 2 (zero silent gaps), in batches of 5 from the golden set:
  - Loose ends closed: re-downloaded refresh files = submissions.json + companyfacts.json (data.sec.gov sends no ETag/Last-Modified; now reused <=24h when no new filing); `--watchlist --limit 5` tested live (and a comment-parsing bug fixed); contrast: 12 findings -> 1 real (hero links, fixed) + 11 checker false positives (checker improved, now 0).
  - Tooling: `npm run coverage -- T` (FOUND/DERIVED/NOT AVAILABLE + reason code), `npm run verify -- T` (8 figures vs the 10-K's own statement tables), `docs/audits/accuracy.md`, `docs/audits/coverage/SUMMARY.md`.
  - Batch 1 JNJ PFE MRK LLY ABBV: DONE, 8/8 verified each (see accuracy.md). Bugs found by verification and fixed: total debt double counting / missing other current debt; derived operating income double counting interest when the issuer's "other" line already contains it (face-of-statement derivation); LLY capex tag; derived gross profit.
  - Batch 2 KO PEP AAPL MSFT NVDA: DONE, 8/8 verified each. Found+fixed: KO loans & notes payable tag (NotesAndLoansPayable = commercial paper + other ST borrowings); independent-reader fixes (split PEP cash-flow statement, MD&A summary tables outranking statements, MSFT "net cash from operations", duplicate "Term debt" rows, DPS in label/prose lists). Coverage: KO R&D NOT_DISCLOSED (10-K states no amount).
  - Batch 3 AMZN JPM BAC XOM CVX: next (banks need a sector-specific figure set).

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
