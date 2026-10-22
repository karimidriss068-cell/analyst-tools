# The peer cache shipped with the deploy (`data/peer-cache`)

A memo's peer table needs each peer's FILED XBRL figures (revenue, EBITDA, EPS, balance sheet, share count). Those change only when the peer files a 10-K or 10-Q, so they are cached; only prices are fetched live. Layers, newest first: memory, the function instance's temp directory, and the files shipped with the deploy (this directory). Code: `lib/persist.js` (cache, retry with backoff, labelled fallback, logging) and `lib/peerfig.js` (the freshness rule).

## What is in it

| directory | content | freshness |
|---|---|---|
| `fundamentals/<CIK>.json` | the peer's extracted filed figures (about 7 KB) | used as is for 6 h after its last check; then re-checked by the peer's latest 10-K / 10-Q accession in EDGAR submissions and re-read only if it differs (data.sec.gov sends no ETag, so the accession is the test, the same one `npm run refresh` uses for "what's new") |
| `sic/<SIC>.json` | the registrants of an industry (SIC) code | 7 days |
| `sizes/*.json` | revenue / total-assets table used to rank peers by size | 3 days |
| `mix/`, `k10ptr/` | revenue mix of the deep-memo peers, keyed by the 10-K accession (never stale), and the pointer to a peer's latest 10-K | mix: for good; pointer: 12 h. Built for the test-fixture peers only (large 10-K downloads), everything else is read live at deep depth within the time budget |
| `index.json` | ticker -> CIK of every cached company (lets the cache be checked offline) | rebuilt with every refresh |
| `manifest.json` | when the cache was built, from which S&P 500 list (source and date), and the counts | rebuilt with every refresh |

Coverage (see `manifest.json`): every company in `config/sp500.json` (503 on 2026-10-22, read from the public Wikipedia table by `scripts/update-sp500-list.js`; not an official index record) and the 14 candidates the selection rules draw for each (`lib/peers.js` pickPeers with n = 14: the 8 peers used plus 6 spares), plus the next 14 candidates of each company's whole 3-digit SIC group (`pickGroupPeers`), which the widening rule reads when fewer than 4 peers have a meaningful multiple (docs/peer-widening.md). On 2026-10-22: 2,181 companies' figures, 1,310 industry lists, 2,105 candidate peers. Any S&P 500 memo finds its peers' figures here. `test/peer-coverage.js` checks this offline by running the selection rule and the widening rule's group search for every company with the network switched off. Not covered: peers added by hand that are outside the S&P 500 and its candidate sets, and the MedTech segment peers of a diversified company (those are read live and then kept in the instance's temp cache); they still get retries, the labelled fallback and the time budget.

## Refreshing it

```
node scripts/update-sp500-list.js                 # re-read the S&P 500 list (rewrites config/sp500.json with its source and date)
node scripts/refresh-peer-cache.js --from-fixtures --sp500       # about an hour the first time
node scripts/refresh-peer-cache.js --from-fixtures --sp500 --mix # also the deep-memo revenue mixes of the fixture peers
node scripts/refresh-peer-cache.js MRK PFE        # just these tickers
git add data/peer-cache config/sp500.json && git commit
```

* The script re-reads a company only when its latest periodic filing accession changed (an unchanged company costs one small request); the first run, or a company that has just filed, costs the full company-facts file.
* `SEC_USER_AGENT` should carry a contact address (SEC fair-access rule); the script keeps to about 8 requests a second.
* After a refresh run `npm test`: `test/peer-coverage.js` fails if more than 2% of the S&P 500 or 1% of the rule-selected candidates are missing, or if the manifest and the list disagree.
* Without a refresh the shipped copies stay correct as of their saved dates: they are re-checked at runtime when older than six hours, and a failed re-check uses the shipped copy labelled with its dates. The memo's peer section prints those dates ("Peer figures as of: ...") so a reader can see how old the figures are.
