# Reliability of the peer data (0.6.4)

Measured 2026-10-21/22 with `scripts/stage-timing.js` (the seven stages asked for at once, each timed) and `scripts/oneshot-timing.js` (whole memo as PDF, with the new Server-Timing header). JNJ, 10 runs each.

## 1. Why JNJ deep went from 16-18 s to 30-35 s

| deployment | depth | valuation stage, median | slowest | failed (hit the 35 s limit) | first four runs (cold instances) | last six runs (warm) |
|---|---|---|---|---|---|---|
| production 0.6.2 | quick | 8.2 s | 36.1 s | 1 of 10 | 36 / 23 / 26 / 34 s | 8 s every time |
| production 0.6.2 | deep | 16.0 s | 35.1 s | 1 of 10 | 27 / 16 / 27 / 19 s | 26 / 12 / 14 / 16 / 14 / 35 s |
| preview 0.6.3 | quick | 8.2 s | 25.7 s | 0 of 10 | 26 / 9 / 8 / 8 s | 8 s every time |
| preview 0.6.3 | deep | 17.5 s | 35.1 s | 1 of 10 | 30 / 10 / 18 / 8 s | 22 / 35 / 11 / 17 / 28 / 14 s |

Every other stage is fast (filings, financials, moat, risks, news under 3 s; management 5-7 s at deep). The wall time of a memo is the valuation stage. Findings:

* **A cold function instance has no cached SEC data.** The valuation stage reads the company-facts file of about 17 peers (multi-megabyte JSON each), the industry list and two size tables (XBRL frames), and, at deep, each peer's 10-K for the revenue mix. A cold instance needed 22-36 s for that; a warm one 8 s (quick) or 14-17 s (deep). Which instance served a request, and how loaded SEC was, decided whether JNJ deep took 16 s or 35 s. The 30-35 s the review saw were cold or contended requests, not a slower program.
* **At 35 s the stage is cut off**, the whole valuation fails, and the browser shows 0 peers. Both transient failures were this: the browser test with 0 peers and the quick-vs-deep peer test that failed once (a peer read timed out in one run, so the two runs had different peer sets).
* **A fixed 8.2 s floor in every warm valuation run was FRED**, the optional 10-year Treasury rate for a CAPM reference. From the function FRED did not answer within its 8 s limit; on this machine it returned a "Site Maintenance" HTML page, which the old code read as data (a junk rate). Fixed in 0.6.4.
* **Silent emptiness**: the industry list and size tables were fetched with errors swallowed (`frame()` returned an empty list on any failure), so a failed fetch gave an empty candidate list and no message; the quick memo said nothing at all about an empty peer table.
* Concurrent requests: 5 JNJ deep requests at once took a typical 29.0 s (slowest 30.6 s) on production 0.6.2 and 27.7 s (slowest 37.7 s) on preview 0.6.3.

## 2. What 0.6.4 changes

| | before | after |
|---|---|---|
| peers' filed XBRL figures | full company facts re-read on every cold instance | cached (memory, instance temp dir, files shipped in `data/peer-cache`); fresh for 6 h; then re-checked by the latest 10-K / 10-Q accession and re-read only when a new filing appears; prices stay live |
| industry lists, size tables, 10-K revenue mixes | refetched, errors swallowed | cached (lists 7 days, size tables 3 days, mix by 10-K accession for good); errors retried, logged, labelled |
| a failed peer fetch | peer dropped, medians moved | three tries with backoff, then the last good copy, labelled with the filing and the date saved; no copy -> listed as not read with the reason and the attempt count |
| the stage deadline | the stage failed as a whole at 35 s | peers and the revenue mix share what is left of it (peers up to 22 s, mix the rest); a late peer uses its copy or is listed as not read |
| an empty peer table | silent in quick, one line in deep | a labelled message at every depth (opening section, peer section, summary, memo page) with the reason |
| FRED | HTML read as data; 8 s wait | CSV validated; one 3 s attempt; last good value kept and labelled (not used after 14 days) |
| logging | none | one JSON line per failed attempt, fallback and skipped peer (`[fetch] {...}` in the function log) and `peer_fetch` on the valuation result; the browser peer check prints what the page said when it fails |
| timing | none | `Server-Timing` header: context, each stage, peer selection, peer figures, revenue mix, assembly |

## 3. Results on the 0.6.4 preview

| measurement | 0.6.2 production | 0.6.3 preview | 0.6.4 preview |
|---|---|---|---|
| JNJ deep, 5 at once on a fresh deployment (cold instances) | typical 29.0 s, slowest 30.6 s | typical 27.7 s, slowest 37.7 s | typical 10.7 s, slowest 11.3 s |
| JNJ deep, 10 in a row, valuation stage | median 16.0 s, slowest 35.1 s, 1 failure | median 17.5 s, slowest 35.1 s, 1 failure, 1 run with 0 peers | median 3.5 s, slowest 3.8 s, 0 failures, 11 peers every run |
| JNJ deep, 10 in a row, whole memo as PDF | not measured the same way (stages: median 16.0 s, slowest 35.1 s) | not measured the same way | median 7.9 s, slowest 8.4 s |
| JNJ quick, 10 in a row, valuation stage | median 8.2 s, slowest 36.1 s, 1 failure | median 8.2 s, slowest 25.7 s | median 3.2 s, slowest 3.9 s, 0 failures |
| JNJ quick, 10 in a row, whole memo as PDF | - | - | median 4.0 s, slowest 5.1 s |

With the caches in place the slowest part of a JNJ deep memo is the management stage (Form 4 filings, 6.7-7.9 s) and the filings stage (4-5 s); the valuation stage is about 3.5 s, most of it the 3 s allowed to FRED, which does not answer from the function.

## 4. Keeping the shipped cache current

`node scripts/refresh-peer-cache.js --from-fixtures --mix` re-checks every cached peer by its latest filing accession (unchanged peers cost one small request; a peer is re-read only when it has filed). data.sec.gov sends no ETag, so the accession is the freshness test, the same one `npm run refresh` uses for "what's new". Commit `data/peer-cache` after running it. Without a refresh the shipped copies are still correct as of their saved dates and are re-checked live at runtime.
