# PROGRESS (resume point)

**Branch:** `director-release` (from `main` @ d8b97c8). Do not push to `main`, deploy, or call paid APIs without asking.

## State
- Phase 0 baseline audit written: `docs/audits/director-traceability.md` (0 DONE / 26 PARTIAL / 8 MISSING).
- Earlier work on `main` (3 phases): derived operating income, tag fallbacks, plausibility, peer median/IQR + toggles, valuation label policy, decision numbers, 3-yr projection, reverse DCF text, latest-quarter panel, segment revenue from iXBRL, computed opening story. JNJ-only evidence.

## Decisions
- Statuses in the memo register: VERIFIED / SOURCED / DERIVED / UNVERIFIED / FLAGGED / NOT_FOUND / MODEL / ASSUMPTION.
- Plausibility: `suppress` withholds a figure; `review` shows it with a warning.
- Valuation label only when the user sets base growth, WACC and terminal growth.
- Fixtures are SEC public data in `test/fixtures/jnj`; fetch with `scripts/fetch-fixture.js`.

## Open items
See the MISSING rows and "Program-level gaps" in the traceability file. Next: Phase 1 (refresh pipeline, snapshots, tag registry) after the Phase 0 gate.

## Environment notes
- SEC fetches from this machine are slow/intermittent (10-90 s); prefer fixtures for tests.
- No secrets in repo; `ANTHROPIC_API_KEY` is optional and must never be committed.
