# Known limits

Plain-language list of what this tool cannot do or could not prove as of v0.5.0. The release audit (`npm run audit`, report in `docs/audits/release-audit.md`) produced **194 PASS, 0 FAIL, 3 NOT VERIFIED** on its final run. Every NOT VERIFIED and every limit that matters is listed here; nothing was moved from NOT VERIFIED to PASS.

## 1. Audit items that are NOT VERIFIED (and why)

| Item | In plain language |
|---|---|
| **Excel formula results** | The Excel model contains live formulas (DCF, sensitivity, reverse DCF). The audit checks the file opens, has no stored error values and tags every row, but it has no spreadsheet engine, so it did **not** recalculate the formulas and compare results. Excel recalculates them when you open the file; if you change the blue input cells and a number looks off, tell us. |
| **Word and Acrobat rendering** | There is no Microsoft Word or Adobe Acrobat on the machine that runs the audit. The Word file was unzipped and every XML part checked; the PDF was loaded and pages were turned into images and looked at. Nobody has opened the files in Word or Acrobat, so a layout oddity there would not have been seen. |
| **Freshness of the accuracy snapshots** | The "eight figures vs the filing's own statements" check reads the 10-K files saved on 2026-10-15 by `npm run refresh`. A 10-K/A filed after that day would not be seen. The check does not re-download. |

## 2. Audit items that FAILED earlier and what happened
- **F2 pipeline / upcoming opportunities (JNJ):** FAIL in the first audit run, because JNJ's 10-K Item 1 has no pipeline section. Fixed by quoting regulatory, approval and launch statements from the MD&A (a printed approvals table and event sentences) and from the newest earnings release, each linked to its filing. It now PASSES on JNJ. Caveat below.
- Four register defects found by the audit (three percent values stored 100x too large, two figures without a source, `.env` not ignored) were fixed and the audit re-run; they are not open.

## 3. Limits that are not audit items but you should know

### Pipeline and "upcoming opportunities"
The tool **quotes** what the filings say about approvals, submissions and launches. It does not build a forward pipeline calendar, probabilities of success or launch dates, and it never writes pipeline content itself. For an issuer whose MD&A and earnings release contain no such sentence, the memo says NOT FOUND with the reason. Only JNJ was checked live for this; other issuers were checked with fixtures, so coverage will vary.

### Earnings-release layouts (8-K Item 2.02)
Figures are shown only when sales and net income agree with the 10-Q XBRL for the same period. Otherwise all release figures are withheld and the memo says "earnings release layout not recognized" with the 8-K link.

| Issuer | What happens | Why |
|---|---|---|
| **BAC** | Not recognized, no figures | The headline press release is narrative text without tables; the tables sit in other exhibits that are not read as the results table. |
| **PLD** | Not recognized, no figures | The release is a "Supplemental Information" package, not a results press release; REIT measures (Core FFO, same-store NOI) are not read. |
| **WMT** | Withheld by the cross-check | The row read as sales was a segment figure that disagreed with the 10-Q total. |
| **CVX** | Withheld by the cross-check | Sales and net income rows disagreed with the 10-Q XBRL. |
| JPM, MSFT | Headline rows read, year-ago cross-check "not found" | Bank revenue concepts and fiscal Q4 are not in the 10-Q XBRL series used for the check. |

Of 14 issuers run, 8 were fully recognized, 4 partly, 2 not. Other issuers have not been tried.

### Peers
- Peer choice is a screen (SIC code plus a similarity score), not a judgement. Switch peers on or off.
- Revenue-mix similarity compares business-line **labels**. When labels do not match it says "not measured" and leaves that component out; it cannot compare product-level and category-level mixes.
- The default "not meaningful" limits (60x EV/EBITDA, 80x P/E, 30x EV/Revenue) were chosen by the authors, not validated across sectors. They are editable in Settings.

### Numbers and sources
- **[F] tags** link to the exact filing document and name the section in the link title; they do not scroll to the line.
- **Tag classification** (fact / estimate / opinion) is declared per section and heading and spot-tested; it is not inferred per number, so a mis-declared block would still pass the build gate.
- **Price** comes from a single delayed, unofficial free feed and is always UNVERIFIED.
- **Valuation inputs** are placeholders until you set them. No over- or undervalued label is produced from placeholders.
- **Free data lags:** SEC "companyfacts" can trail the newest 10-Q; the memo then carries a DATA LAG warning. The newest release is shown separately in section 4.
- Companies that incorporate statements by reference (some use an EX-13 exhibit) are handled for the cases tested; others show NOT FOUND with a reason.
- Only the latest fiscal year is hand-checked against the 10-K statements, for 25 companies; one company has one documented gap (NEE).

### AI commentary
Off by default. The real Anthropic request path has **never been run** (tests use a mock). When enabled, a validator removes any sentence with a number the code did not compute, but it cannot judge whether prose is true. The daily spend cap is stored in a file in the OS temp directory and resets on hosts with an ephemeral filesystem. Price defaults used for the estimate are placeholders. See `docs/ai.md`.

### Deployment
- The live site (analyst-tools.vercel.app) is **not** identical to `main`: it runs a different line of development (boutique auto-fill, cover-page shares, successor-registrant merging, SEO and plain-language page changes) that lacks this branch's work. A **preview** of this branch exists (not production, no alias); production was not touched. Promoting the branch would remove the live-only server features until they are ported. See `docs/deploy-preview-plan.md`.

### Other
- The Word/PDF/Excel layouts for very long memos (deep depth) are validated structurally; they have not been reviewed page by page by a person.
- `test/comps.js` needs network access and is not part of `npm test`.

## 4. Peer selection limits (added with the director-review fixes)
- **Foreign issuers that file 20-F** (Novartis, AstraZeneca, GSK, Novo Nordisk) are not in the XBRL frames used to size and list peers, so they never appear as peers. This is a coverage limit of the free data, not a judgement about comparability.
- **ADS check is gated.** The 10-K cover is read for an American Depositary Share ratio only when price x ordinary shares exceeds 25x revenue (reading every peer's cover would be slow). An ADS issuer with a small ratio can pass under that gate with a market cap that is too high by that ratio; a market cap above 300x revenue is always rejected.
- **MedTech peers come from SIC codes 3841 / 3842 / 3845.** Those codes also hold companies that are not device makers; 3M is excluded by name, and the list of such names is short (`lib/memo/peerstats.js`). A new one would appear in the table until it is added. MedTech peers are only searched at standard and deep depth.
- **Animal health** is recognised by name, a short ticker list (ZTS, ELAN, PAHC) or, at deep depth, a revenue mix that is more than half animal. An animal-health company with none of these signals would not be screened.
- **The business-mix screen applies to large targets only** (market cap >= $50B or revenue >= $30B) and never to peers you supply yourself.
- **One peer set at every depth.** Quick, standard and deep use the same candidate pool, screens and limit (8 same-SIC peers, plus up to 3 MedTech peers where the issuer has a MedTech segment), so they give the same peer medians; depth only changes how many rows are printed. The revenue-mix overlap (deep only, it needs each peer's 10-K) is shown as information and does not decide who is included. Before this change, quick used 3 peers and deep up to 8, so JNJ's EV/EBITDA median was 34.4x in a quick memo and 19.3x in a deep one. Quick memos now make more peer lookups than before and take longer on the valuation step.

## 5. What is "not set" on purpose, and the limits of the new sections
- **Forward-looking inputs start empty**: base / bear / bull growth (years 1-5), WACC, terminal growth, the year-10 FCF margin change, the three probabilities and the label threshold. Until base-case growth, WACC and terminal growth are entered there is no forward DCF, no scenario value, no weighted value, no label, no three-year projection, no cases and no outcome grid. With only the base case entered you get the base DCF and the sensitivity grid; the weighted value and the label need all three scenarios, the three probabilities (summing to 100%) and a threshold.
- **The margin** stays at the filed LTM FCF margin unless you enter a change; that is arithmetic on a filed figure, not an assumption of the tool.
- **Reverse DCF range**: WACC 7%-12% and terminal growth 1%-3% are a range to look across, fixed in `lib/memo/model.js`. They are not assumptions, but they are a presentation choice; the grid marks no cell.
- **No cost of equity**: the equity risk premium is a judgement, so no CAPM cost of equity is computed; the risk-free rate and beta are shown for reference only.
- **Segment / area growth table**: needs two fiscal years of dimensional revenue facts in the 10-K inline XBRL. Where members do not add to consolidated revenue a computed "other / eliminations" row is shown. The MD&A quotes are only sentences that name a segment or area with a movement and a cause; many have none, and the memo then says so.
- **History**: 3-year growth needs four fiscal years of tagged revenue and 5-year growth six; otherwise the cell reads "not set" with the reason. Banks and insurers get NOT_APPLICABLE_SECTOR (revenue, free cash flow and net debt are not meaningful for them).
- **Shareholder yield**: a year with no tagged dividend or repurchase line is "not set", never zero (an issuer that pays no dividend therefore shows "not set" for dividends). Net repurchases subtract share issuance only where the issuer tags it (JNJ does not, so its row says gross). Net debt paydown is the change in total debt between year-ends, so it moves with borrowing as well as repayment. Market cap is today's, for every year.


## 5. Added with 0.7.0

### Dependencies: `npm audit` (2 moderate findings, fix not applied)
`npm audit` reports **2 moderate** findings: **uuid** below 11.1.1 ("missing buffer bounds check in v3/v5/v6 when buf is provided", GHSA-w5hq-g745-h8pq), pulled in by **exceljs** (every version from 3.5.0 depends on the affected uuid). The only fix npm offers is `npm audit fix --force`, which installs **exceljs 3.4.0, a breaking downgrade** of the Excel writer; it was **not applied**. The tool calls uuid only through exceljs, which generates identifiers and never passes a caller-supplied buffer, the case the advisory is about. Re-check when exceljs releases a version on uuid 11.1.1 or later.

### Peers
- **Fewer than 4 peers can remain after widening.** The widening rule (docs/peer-widening.md) stops at the 2% size floor and never relaxes the business-mix, data or debt screens, and it does not go beyond the 3-digit SIC group. On 2026-10-22: HD has 1 peer (LOW), NKE 2 (DECK, CROX); KO has 3 meaningful P/E values, CAT and XOM 3 meaningful EV/EBITDA values. Each memo says so in the peer section with the count per multiple.
- **The SIC code decides the candidate pool.** A company that SEC files under another industry group (footwear makers outside 302x for NKE, home-improvement chains outside 521x for HD) is never a candidate unless you add it by hand.
- **Reference comps are a fixed list** (`lib/memo/reference-comps.json`; JNJ: MRK, BMY, GILD, AstraZeneca). They never enter the median. AstraZeneca files a 20-F under IFRS, so its multiples are not computed.

### Thesis points
- **XOM's bull case has 2 points, not 3.** Under the sign rules on its filed figures (year-on-year moves, against the peer median, against its own history) only dividend growth and buybacks qualify; the summary says so instead of adding an unsupported point. The goal audit records this as NOT MET with the reason.

### Latest quarter
- **The newest 10-Q can be read from its own inline XBRL.** When SEC's companyfacts API has not added a filed 10-Q (KO's Q2 2026 10-Q, filed 2026-07-29, was still missing on 2026-10-22), its non-dimensional facts are read from the filing itself and the memo says so in a warning. Only that filing's facts are added; the cross-check against a second source that companyfacts gives is not available for them.
- **One LTM date.** A line whose year-to-date figure is not in the 10-Q (R&D for XOM and PEP, share-based compensation for WMT) is left out of the LTM set with the reason instead of mixing a fiscal-year figure into LTM ratios; its fiscal-year value stays in the annual table.
- **Shareholder yield and dividend per share are fiscal-year figures**, dated as such; the cash flows they need (dividends, buybacks, change in debt) are not built on an LTM basis.

### Pipeline and competition
- **Pipeline by phase** lists only filing sentences that name a phase (10-K, latest 10-Q, latest earnings-release exhibits). JNJ's filings name almost none: on 2026-10-22 one Phase 3 sentence (the Q3 release); Phase 2 and Phase 1 say "not found in filings" with the filings searched. A company pipeline chart outside SEC filings is not read.
- **Competition**: when the 10-K has no "Competition" heading, the first sentences about competition are quoted and the memo says so. "Companies it is compared with" is the peer screen's choice, not a list the company gives; competitor names are not extracted from the text.

### Outputs
- **Word and Excel are tested with LibreOffice** (conversion of every Word file to PDF; every Excel formula recalculated, and the JNJ deep workbook with test inputs checked against the memo's DCF values). Microsoft Word and Excel themselves were not used.

### Peer relevance (0.7.0, second round)
- A peer found through a **sibling SIC code or a widening step** is excluded as a **loose match** when its SEC industry description shares no line of business with the target's (generic words such as "machinery", "equipment", "services" do not count; oil / gas / drilling count as one line, computer / software / programming as another). CAT's oil-field machinery makers (BKR, FTI, NOV; SIC 3533) are excluded this way, so CAT has 2 peers (CNH, DOV) and says so. Same-code peers and segment peers are never judged by this rule, so JNJ's peer set and medians are unchanged; no peer had to be kept as a loose match to protect them. The vocabulary is a small fixed list in `lib/memo/peerstats.js`, not a list of companies.
- A peer whose newest 10-Q is not yet in SEC's XBRL data keeps its older LTM, labelled in the peer table (ABT for JNJ on 2026-10-22); excluding it would move JNJ's medians.

### Restated history and debt
- **Restated years** are found from SEC companyfacts (the same period reported with different values by different 10-Ks). Growth across a basis break is not computed; years with restated revenue and first-filed net income or cash flow show margins as "not comparable". Restatements the companyfacts API does not show are not caught.
- **Debt** is read one way for every year. Where a company tags its balance-sheet debt only by business line (CAT) or with issuer-specific concepts (O), total debt is shown only where the balance-sheet total can be read (the 10-K date), the latest balance sheet uses it with its date, and other years say "not shown".
- **Guidance** that cannot be read reliably (O's table, XOM's and CAT's releases) says "not parsed" with the reason instead of quoting fragments.
