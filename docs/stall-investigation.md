# The two stalls: Realty Income (456 s) and JNJ deep Word export (1,086 s)

## What happened
| Stall | Where | Measured | curl limit set | macOS sleep log |
|---|---|---|---|---|
| Realty Income (O) quick memo, JSON | local server, re-freezing test memos (2026-10-18) | 456 s, `HTTP 000` | `-m 300` | 10:46:27 `Clamshell Sleep ... Using Batt (Charge:24%)`, wake 10:54:00: **453 s asleep** |
| JNJ deep memo, Word export | preview, after the audit | 1,086 s, `HTTP 000` | `-m 120` | 11:45:48 `Clamshell Sleep ... Using Batt (Charge:16%)`, wake 12:03:41: **1,073 s asleep** |

Source: `pmset -g log` on the machine that ran the commands.

## Why this is the laptop, not the tool
- Both measured times exceed the time limit curl was given (456 s against 300 s; 1,086 s against 120 s). curl's limit runs on a clock that does not advance while the machine sleeps, so a request that "takes" longer than its own limit is a request that was suspended.
- The sleep durations (453 s and 1,073 s) match the stalls (456 s and 1,086 s) to within the time the request was actually awake (3 s and 13 s).
- Both sleeps were lid-closed sleeps on battery. `caffeinate -i` stops idle sleep only; it does not stop a clamshell sleep. `caffeinate -dims` plus AC power and an open lid does.
- Both calls repeated without any stall straight afterwards (O: 8.5 s; JNJ deep Word: 15.9 s and 28.0 s).

## What was still wrong, and is fixed in 0.5.0
The tool itself could not have been relied on to fail fast if SEC or the price feed ever did stall. Measured on the previous code with an upstream that accepts a connection and goes silent: `secFetch` gave up after **75.0 s** (25 s x 3 attempts), already past the 60 s Vercel limit, so Vercel would have killed the function with a generic timeout. The price feed could take up to 45 s on its own, and a stage had no limit.

Now (`lib/timeouts.js`): SEC 12 s per attempt and 15 s overall; price feed 8 s per attempt and 14 s overall; news and FRED 8 s; resolving the company 15 s; each stage 35 s (a stage that runs out of time becomes a FETCH_FAILED module with the reason, so the memo still renders with that section marked). A single-stage request is at most 15 + 35 = 50 s. `test/hung-upstream.js` proves all of it by simulating the hung upstream, and fails the build if any `fetch()` in `lib/` or `api/` has no timeout.
