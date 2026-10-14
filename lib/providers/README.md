# Data providers (`lib/providers/`)

The memo pipeline (`lib/memo/stages.js`) never talks to SEC or a price feed directly. It asks a **provider** object for normalised data, so another source can be plugged in without touching the stages, the model or the renderers.

| id | status | notes |
|----|--------|-------|
| `edgar` | **WORKING, tested** | SEC EDGAR submissions + XBRL companyfacts + filing documents; prices from the free keyless Yahoo chart endpoint (optional `TIINGO_API_KEY`). |
| `factset` | **STUB — NOT implemented, NOT tested** | Needs a paid FactSet licence/credentials. Env names documented only. |
| `capiq` | **STUB — NOT implemented, NOT tested** | Needs a paid S&P Capital IQ licence. |
| `bloomberg` | **STUB — NOT implemented, NOT tested** | Needs a Bloomberg Terminal/B-PIPE/DL licence. |

Select with env `DATA_PROVIDER` (default `edgar`) or `?provider=` on the API. A stub provider throws `NotImplementedError` (HTTP 501). **Do not assume any licensed adapter works.** This project spends no money and holds no licences, so these could not be built or verified.

## Contract (all async)

```
resolveEntity(ticker)                  -> { cik, ticker, name }
getFilingIndex(entity)                 -> EDGAR-submissions-shaped object { name, sic, sicDescription, fiscalYearEnd, exchanges, filings:{recent:{form[],accessionNumber[],filingDate[],reportDate[],primaryDocument[]}} }
getFacts(entity)                       -> XBRL companyfacts-shaped object ({ facts: { 'us-gaap': { Tag: { units: { USD: [ {end,val,accn,fy,fp,form,filed,start} ] } } } } })
getFinancialSnapshot(entity, sub, n)  -> lib/memo/fin.js buildFin() shape: years[], ltm{}, balance{}, shares{}, growth{}
getPrice(ticker, range)                -> { price, asOf, currency, source, history:[{d,c,a}] }
getDocumentHtml(url)                   -> raw filing document (HTML/text)   [licensed vendors may return null]
fetchText(url)                         -> raw text/XML for arbitrary URLs    [optional; omit if no URL transport; Form 4 parsing is skipped if absent]
```

Rules for any provider:
1. Every number must keep provenance `{accn|url, form, filed, end/asOf}`; the verification log and the clickable citations depend on it.
2. Missing data is `null` with a reason — never estimated.
3. Respect the vendor licence on redistribution: the memo bundles figures into Word/PDF/Excel files that users share.

## Adding a licensed adapter (outline, untested)
1. Copy `licensed-stubs.js` entry for your vendor into its own file implementing the methods above, mapping the vendor's fundamentals to the `buildFin` year/LTM cell shape (`{v, tag, accn?, form?, filed?, end}`; use vendor document ids where no accession exists and set `url`).
2. Register it in `index.js`, set credentials via environment variables only (names are listed in the stub `config.env`), never in code or settings.
3. Add a test that compares 5 tickers against the vendor's own terminal before enabling it.
