# Optional AI commentary

**Off by default. The tool works fully without it, without a key, and without network access to any AI service.**

## Turning it on (server side only)
| Variable | Meaning | Default |
|---|---|---|
| `AI_NARRATIVE` | must be `on`; a key alone never enables AI | off |
| `ANTHROPIC_API_KEY` | read from the environment only; never committed, never sent to the browser | none |
| `AI_KILL_SWITCH` | `1`/`on`/`true` disables all AI immediately, re-read on every request | unset |
| `AI_MAX_INPUT_TOKENS` | prompt budget; the prompt is trimmed to fit, or the call is blocked | 6000 |
| `AI_MAX_OUTPUT_TOKENS` | per-request output cap (hard max 2000) | 800 |
| `AI_DAILY_USD_CAP` | the worst case of each call is reserved against this before the call | 1.00 |
| `AI_RATE_PER_MIN` | calls per minute per process | 5 |
| `AI_PRICE_IN_PER_MTOK` / `AI_PRICE_OUT_PER_MTOK` | USD per million tokens used for the spend estimate (placeholders, set your model's list price) | 3 / 15 |
| `AI_MODEL` | model id | `claude-sonnet-5-5` |
| `AI_PROVIDER` | `anthropic` or `mock` (tests and demos, no network) | anthropic |

## What it may do
The model receives the memo's computed figures (id, label, value) and verbatim filing passages. It returns sentences with the ids of the figures each sentence uses.
A program then checks **every sentence** (`lib/ai/validate.js`) and deletes it unless:
1. every number in it equals a value of a figure the sentence cites (compared in the same unit class, within display rounding or 0.5%);
2. it contains no spelled-out numbers ("two", "billion", "percent"), no rating or advice words (buy, sell, hold, undervalued, overvalued), no URL and no source/basis tag.

Survivors are tagged **[E]** when they restate a model output or assumption (or use estimate wording) and **[O]** otherwise. They are never tagged [F]. Rejected sentences are listed with the reason in the memo JSON (`memo.ai.rejected`) and counted on the memo page.

## Provider interface
`lib/ai/providers.js`: `{ id, complete({ prompt, maxTokens, figures }) -> { text, usage } }`. Add a provider by implementing that and returning it from `get()`. All calls go through `guard.reserve()` / `guard.settle()`.

## Cost control
No live call is made in tests (`test/ai.js` replaces `fetch` with a function that fails if called). Before enabling it on a server, check the caps above; the first live run should be done by you, on purpose.
