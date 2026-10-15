# Phase 4 evidence: 13-section memo with [F]/[E]/[O] tags

Branch `director-release`. Generated from this session's runs; nothing here is estimated.

## 1. What was built
- **Director layout** (`template: director`, now the default): 13 fixed sections: 1 Opening story, 2 Business, 3 Growth drivers, 4 Latest quarter, 5 Financial profile, 6 Cash flow and shareholder returns, 7 Peers, 8 Valuation, 9 Moat, 10 Management, 11 Risks, 12 Catalysts and what we would need to believe, 13 Gaps, methodology and sources. Classic (12-section) and boutique layouts remain selectable.
- **Tags**: `[F]` fact (filing cited in the section's "Sources for this section" line or in the unit), `[E]` estimate (model, peer or screen output; method beside it), `[O]` opinion (this tool writes none; opinion slots are `[ANALYST TO COMPLETE]` prompts). Methodology parameters are tagged `[O]`.
- **Build gate**: `lib/memo/tagcheck.js` + `test/tags.js`. Any number without a tag, any `[F]` without a source, any table row with a number but no Tag cell, any tile without a tag fails `npm test`. A mutation test proves a new untagged number is caught.
- **No silent gaps**: every section always renders. An empty or missing part prints `NOT FOUND [CODE]: what, why` with CODE one of NOT_TAGGED, NOT_APPLICABLE_SECTOR, DATA_LAG, NOT_DISCLOSED, plus two tool-side codes I added: LAYOUT_NOT_RECOGNIZED and FETCH_FAILED.
- **Outputs**: Word, PDF, Excel (new `Memo` sheet with a Tag column; Tag column on `Verification`), and a new `html` format used by the memo page's "Preview the 13-section memo" panel.

## 2. Evidence
| Check | Result |
|---|---|
| `npm test` (all suites) | 612 passed, 0 failed (includes test/tags.js 44, test/render-validate.js 21) |
| Tag check, 5 frozen memos x 3 templates | 0 violations (JNJ deep, JPM bank, KO, O REIT, XOM) |
| Same check on 14 live memos | 0 violations in all three templates |
| .docx | unzipped; 21 XML parts per file, all well-formed (own checker, plus `xmllint --noout` on JNJ deep); relationship targets exist; every number in `document.xml` carries a tag |
| .pdf | loads in pdf-lib; JNJ deep 24 pages, quick 8-10 pages; page images in `docs/audits/screenshots/phase4-jnj-deep-pdf-p*.png` |
| .xlsx | loads; sheets Cover, Memo, Inputs, DCF, ...; every numeric Memo row has a Tag (236-248 rows per memo) |
| Browser (Playwright, live JNJ) | settings edit persists; memo run sends `nm=35,80,30` to the valuation stage; preview shows sections 1-13; tags F 274 / E 87 / O 8; 0 untagged numbers in the rendered DOM; mobile scrollWidth 390 |

Screenshots: `docs/audits/screenshots/phase4-settings-desktop.png`, `phase4-memo-desktop.png`, `phase4-preview-desktop.png`, `phase4-preview-mobile.png`, `phase4-memo-13-sections-top.jpg`, PDF pages above.

Defects the end-to-end checks found and I fixed: chart rows in Word/HTML carried untagged prices; Excel Memo sheet missed leading tags; a long XBRL concept name made the mobile preview 713 px wide; a story line printed "(null)" for products with no segment.

## 3. Earnings-release parser on 11 more tickers (Phase 3 gap 1)
Run live (quick depth) on JPM, BAC, PLD, O, XOM, CVX, AAPL, NVDA, KO, WMT, HD, plus the three earlier fixtures.

| Ticker | Sector | Release parse | Pieces read | Cross-check vs 10-Q XBRL |
|---|---|---|---|---|
| JNJ | Pharmaceutical Preparations | RECOGNIZED | headline_metrics, adjusted_vs_reported, reconciliation, operational_growth, guidance | sales prior match; eps prior match |
| ABBV | Pharmaceutical Preparations | PARTIAL | guidance | - |
| MSFT | Services-Prepackaged Softwar | RECOGNIZED | headline_metrics, adjusted_vs_reported, operational_growth | sales prior not_found; net_income prior not_found; eps prior not_found |
| JPM | National Commercial Banks | PARTIAL | headline_metrics | sales prior not_found; net_income prior not_found; eps prior not_found |
| BAC | National Commercial Banks | LAYOUT_NOT_RECOGNIZED | none | - |
| PLD | Real Estate Investment Trust | LAYOUT_NOT_RECOGNIZED | none | - |
| O | Real Estate Investment Trust | RECOGNIZED | headline_metrics, guidance | sales cur match, prior match; net_income cur match, prior match; eps cur match, prior match |
| XOM | Petroleum Refining | RECOGNIZED | headline_metrics, guidance | eps cur match, prior n/a |
| CVX | Petroleum Refining | RECOGNIZED | headline_metrics, adjusted_vs_reported, guidance | sales cur mismatch, prior mismatch; net_income cur mismatch, prior mismatch; eps cur match, prior match |
| AAPL | Electronic Computers | PARTIAL | headline_metrics | sales cur match, prior match; net_income cur match, prior match; eps cur match, prior match |
| NVDA | Semiconductors & Related Dev | PARTIAL | headline_metrics | sales cur match, prior match; net_income cur match, prior match; eps cur match, prior match |
| KO | Beverages | PARTIAL | headline_metrics | sales prior match; net_income prior match; eps prior match |
| WMT | Retail-Variety Stores | RECOGNIZED | headline_metrics, guidance | sales cur mismatch, prior mismatch; net_income cur mismatch, prior mismatch |
| HD | Retail-Lumber & Other Buildi | RECOGNIZED | headline_metrics, adjusted_vs_reported, guidance | sales cur match, prior match; net_income cur match, prior match; eps cur match, prior match |

Reading: 8 of 14 are RECOGNIZED, 4 PARTIAL, 2 LAYOUT_NOT_RECOGNIZED (BAC: narrative-only release, tables in other exhibits; PLD: supplemental package, not a press release). For these the memo prints "earnings release layout not recognized" with a link to the 8-K (test: `an unrecognised earnings-release layout says so`). Gaps in coverage I did not close: banks and REITs report revenue under other labels; ABBV's 8-K here is a guidance update only.

Two changes came out of this run, both because the 10-Q cross-check exposed real errors:
- Label coverage widened (bare "Diluted", "Net Operating Revenues", "Net income/(loss) attributable to ...", footnote markers, "in millions" phrasings).
- A **unit guard** (O's revenue printed 1,547.7 against a "thousands" header): each figure is compared with the last 10-Q quarter and rescaled only if one scale lands within range, else dropped. The cross-check now identifies which quarter the release describes (same as the newest 10-Q, or the next one) and detects a prior column that is really the previous quarter (NVDA).
- Still wrong and now flagged in red in the memo: **WMT** (the row read is a segment, 125.2B vs 10-Q total) and **CVX** sales and net income. The memo says "Cross-check failed ... treat as unverified". Fixing the row choice for these is open.

## 4. NM limits (Phase 3 gap 2)
Listed in section 13 "Methodology and tags" (table: limit used, default, effect) and editable in `/settings` ("Peer multiples: not meaningful limits"). They travel as `nm=ev,pe,rev` to every stage and to Refresh valuation; invalid or out-of-range (outside 1-1000) values fall back per field. Tests: `PS.normLimits`, lowering the limit moves a multiple into NM, methodology shows the limit used vs default; browser test drives it end to end.

## 5. Peer revenue-mix similarity, live, JNJ deep (Phase 3 gap 3)
NM limits used: 60 / 80 / 30.

| Peer | Included | Similarity | Revenue-mix overlap | Why / reason |
|---|---|---|---|---|
| LLY | yes | 0.42 | 0% | revenue 0.81x the target; growth 51.2% vs 8.2%; operating margin 42.2% vs 26.5%; R&D 18.3% of revenue vs 15.4%; revenue-mix overlap 0% |
| MRK | yes | 0.66 | mix not read | revenue 0.68x the target; growth 5.0% vs 8.2%; operating margin 11.8% vs 26.5%; R&D 45.7% of revenue vs 15.4% |
| ABBV | yes | 0.80 | 36% (Immunology, Oncology, Neuroscience) | revenue 0.66x the target; growth 11.2% vs 8.2%; operating margin 26.2% vs 26.5%; R&D 15.1% of revenue vs 15.4%; revenue-mix overlap 36% (Immunology, Oncology, Neuroscience) |
| BMY | yes | 0.66 | 0% | revenue 0.50x the target; growth 4.2% vs 8.2%; operating margin 26.3% vs 26.5%; R&D 21.8% of revenue vs 15.4%; revenue-mix overlap 0% |
| ABT | yes | 0.61 | 0% | revenue 0.46x the target; growth 7.8% vs 8.2%; operating margin 17.1% vs 26.5%; revenue-mix overlap 0% |
| BHC | yes | 0.46 | 0% | revenue 0.11x the target; growth 12.3% vs 8.2%; operating margin 8.1% vs 26.5%; R&D 6.1% of revenue vs 15.4%; revenue-mix overlap 0% |
| ONC | no | 0.32 | 0% | Business mix too different (similarity 0.32 < 0.35): growth differs (32% vs 8%); size is very different; revenue mix overlaps only 0% with the target. |
| ELAN | yes | 0.51 | 0% | revenue 0.05x the target; growth 12.5% vs 8.2%; R&D 7.4% of revenue vs 15.4%; gross margin 55.4% vs 67.9%; revenue-mix overlap 0% |

Honest reading: the mix was read for 7 of 8 peers (MRK: not read). Overlap is a label match on disclosed business lines, so it is 0% whenever a peer's lines are product names (LLY's Mounjaro, Zepbound) or device categories that do not share JNJ's labels. 0% should not be read as "different business" on its own; it lowers the similarity score by at most the 0.25 mix weight. ABBV (36%: Immunology, Oncology, Neuroscience) is the only real overlap found. ELAN (animal health) stays included at 0.51; the user can untick it.

## 6. What I could not verify
- Word and PDF were not opened in Microsoft Word / Acrobat; validity is structural (zip, XML, relationships, pdf-lib load) and visual (PDF pages rasterised with macOS `sips`). Word's own rendering of the new Tag column is unchecked.
- Tag **classification** is declared per section/heading, not inferred from each number; it is checked by spot tests (statement rows [F]; DCF, reverse DCF, outcome grid, ROIC spread [E]) not exhaustively. A mis-declared block would still pass the build gate.
- `[F]` source rule is satisfied by the section's source line, so it proves a filing is cited for the section, not that each number sits on that filing.
- Release parser coverage: 8 of 14 recognised; WMT and CVX headline rows disagree with XBRL.
- Peer mix: label overlap only; only one issuer set run live.
