# Phase 5 evidence: click-to-source, in-page verification and coverage, optional AI

Branch `director-release`. **No live AI call was made**: tests use a mock provider and a `fetch` that fails if called. No API credits were spent.

## Phase 4 loose ends
| # | Fix | Evidence |
|---|---|---|
| 1 | WMT / CVX: a release whose sales or net income disagree with the 10-Q XBRL (current or year-ago period) is **suppressed entirely**: no headline rows, no adjusted rows, no register entries; the memo shows "earnings release layout not recognized: <reason>" with the 8-K link | `test/tags.js` (wmt/cvx fixtures: status LAYOUT_NOT_RECOGNIZED, 0 rows, no `lq.*` numbers, link present) |
| 2 | Peer revenue mix: "not measured" when no label matches (never 0%); the component is left out of the score and the others are re-weighted | `test/peerstats.js`, `test/tags.js` (JNJ deep: at least one peer "not measured", none "overlap 0%") |
| 3 | BAC and PLD layouts documented | [docs/known-limits.md](../known-limits.md) |

## Phase 5
- **Click-to-source.** Every `[F]` tag is a hyperlink to the exact filing document; the link title names the filing, accession and section (e.g. "10-K filed 2026-02-11 (accession ...) - Item 8 financial statements"). Tables link per row (verification register rows link to their own source); tiles link to the price feed. Enforced by `lib/memo/tagcheck.js`: an `[F]` that is not a link fails the build. Limit: it opens the document and names the section; it does not scroll to the line.
- **Verification log and coverage inside the memo page.** Collapsible panels (filter by status; every row has its source filing link), the cross-check list, and the coverage report (metric -> FOUND / DERIVED / NOT AVAILABLE with a reason code; silent gaps counted). Coverage is also in section 13 of the document.
- **AI commentary**, off by default, behind a provider interface (`lib/ai/`): see [docs/ai.md](../ai.md). Needs `AI_NARRATIVE=on` and `ANTHROPIC_API_KEY`; per-request input and output token caps, daily USD cap (reserved before the call, settled after), per-minute rate limit, `AI_KILL_SWITCH` re-read on every request. The key is only read from the environment.
- **Validator** (`lib/ai/validate.js`): a sentence survives only if every number equals a value of a figure it cites; no spelled-out numbers, rating or advice wording, URLs or tags. Survivors are `[O]` or `[E]`, never `[F]`. The old narrative / story-prose paths that ran whenever a key was present are no longer wired into the API.

## Results
| Check | Result |
|---|---|
| `npm test` | 659 passed, 0 failed (new: `test/ai.js` 26, `test/tags.js` 57) |
| Invented number | rejected ("17.3%" and "61.7%" do not match any computed value); real value attached to a figure the sentence does not cite is rejected too |
| Caps | output cap passed to provider and clamped to 2000; input cap trims or blocks; daily cap blocks before the call (provider not invoked); second call within a minute blocked; spend ledger accumulates; kill switch flips without restart |
| Without a key | `AI.generate` returns state `off`, no network, memo builds with 13 sections and 0 tag violations |
| Browser (Playwright, live JNJ, mock AI) | AI status "on (mock); 3 kept, 2 rejected"; verification log 165 numbers with 140 SEC links, VERIFIED filter narrows to 48; coverage 25 metrics, silent gaps 0, every not-available row coded; 301 `[F]` tags in the preview all links with the section in the title; AI items tagged `[O]`; a click on an `[F]` tag opens the source; default server shows "AI commentary: off" and a complete memo |

Screenshots: `docs/audits/screenshots/phase5-verification-log.png`, `phase5-coverage-report.png`, `phase5-preview-ai-and-source-links.png`, `phase5-ai-off-default.png`.

## What I could not verify
- **A real model call.** The Anthropic provider code path (request shape, usage parsing) has never run; it needs your explicit go-ahead and a key. The mock exercises everything around it.
- **The spend estimate**: price defaults are placeholders, not your model's list price. The daily cap file lives in the OS temp directory and resets on ephemeral hosts.
- **Validator limits**: it cannot judge whether prose is *true* beyond numbers; it checks numbers, wording and tags. A sentence like "Margins are strong" passes as [O]. It only matches numbers to the figures the sentence cites, so it depends on the model citing honestly (an uncited number is rejected, a wrongly cited one is checked against the wrong figure and rejected unless it coincides).
- **Click-to-source precision**: document-level plus a named section, not line-level. The coarse section label is chosen per block, not per number.
- Verification-log panel is not yet in the Word/PDF page flow beyond the existing appendix.
