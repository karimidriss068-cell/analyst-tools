# Release audit: preview deployment

Run against **https://analyst-tools-me2irxf0c-karimidriss068-cells-projects.vercel.app** (a Vercel preview, not production). Unit tests, frozen-memo gates, export validation, security scan and canaries run on the local checkout of the same commit; browser suites, error cases and the F1-F7 re-check hit the preview.

Generated 2026-10-22 19:00:29 UTC by `npm run audit` (4.1 min). Branch `director-release`, commit 406d7f7.

**Result: PASS** - 377 PASS, 0 FAIL, 3 NOT VERIFIED (380 checks).

Three outcomes only. **NOT VERIFIED** means the audit could not establish the result; each carries the reason and is never counted as PASS.

| Group | PASS | FAIL | NOT VERIFIED |
|---|---|---|---|
| Tag gate (frozen memos) | 52 | 0 | 0 |
| Number register (frozen memos) | 13 | 0 | 0 |
| Unit and integration tests | 54 | 0 | 0 |
| Exports (Word, PDF, Excel, HTML) | 86 | 0 | 2 |
| Security | 12 | 0 | 0 |
| Error cases | 13 | 0 | 0 |
| Ported live-site features (real tickers) | 9 | 0 | 0 |
| Canaries (the gates must catch deliberate breakage) | 10 | 0 | 0 |
| Browser (memo.html) | 58 | 0 | 0 |
| Director traceability (F1-F7, live) | 34 | 0 | 0 |
| Review fixes (live JNJ deep memo) | 14 | 0 | 0 |
| No reviewer wording (served site and generated memos) | 15 | 0 | 0 |
| Peers: quick and deep agree (live JNJ, JPM, XOM, PEP) | 4 | 0 | 0 |
| Preview deployment | 3 | 0 | 0 |
| Accuracy (figures vs the 10-K's own statements) | 0 | 0 | 1 |

## FAIL

None.

## NOT VERIFIED

| Group | Check | Reason |
|---|---|---|
| Exports (Word, PDF, Excel, HTML) | Excel formula results | formulas are recalculated by Excel on open (fullCalcOnLoad); this audit has no spreadsheet engine, so computed formula values were not independently evaluated |
| Exports (Word, PDF, Excel, HTML) | Word / Acrobat rendering | no Microsoft Word or Acrobat in this environment; files were validated structurally (zip, XML parts, relationships, pdf-lib load) and the PDF pages were rasterised, not opened in the vendor applications |
| Accuracy (figures vs the 10-K's own statements) | 8-figure check | reads local 10-K snapshots and tool code, not the deployment; see the main release audit |

## PASS

### Tag gate (frozen memos)

| Check | Evidence |
|---|---|
| aapl-quick.json / full | 411 numeric units, all tagged, every [F] a link |
| aapl-quick.json / default | 307 numeric units, all tagged, every [F] a link |
| aapl-quick.json / boutique | 313 numeric units, all tagged, every [F] a link |
| aapl-quick.json has 13 sections | 13 sections |
| cvx-quick.json / full | 364 numeric units, all tagged, every [F] a link |
| cvx-quick.json / default | 272 numeric units, all tagged, every [F] a link |
| cvx-quick.json / boutique | 278 numeric units, all tagged, every [F] a link |
| cvx-quick.json has 13 sections | 13 sections |
| jnj-deep.json / full | 687 numeric units, all tagged, every [F] a link |
| jnj-deep.json / default | 560 numeric units, all tagged, every [F] a link |
| jnj-deep.json / boutique | 566 numeric units, all tagged, every [F] a link |
| jnj-deep.json has 13 sections | 13 sections |
| jnj-quick.json / full | 501 numeric units, all tagged, every [F] a link |
| jnj-quick.json / default | 377 numeric units, all tagged, every [F] a link |
| jnj-quick.json / boutique | 383 numeric units, all tagged, every [F] a link |
| jnj-quick.json has 13 sections | 13 sections |
| jpm-deep.json / full | 321 numeric units, all tagged, every [F] a link |
| jpm-deep.json / default | 276 numeric units, all tagged, every [F] a link |
| jpm-deep.json / boutique | 281 numeric units, all tagged, every [F] a link |
| jpm-deep.json has 13 sections | 13 sections |
| jpm-quick.json / full | 219 numeric units, all tagged, every [F] a link |
| jpm-quick.json / default | 174 numeric units, all tagged, every [F] a link |
| jpm-quick.json / boutique | 179 numeric units, all tagged, every [F] a link |
| jpm-quick.json has 13 sections | 13 sections |
| ko-quick.json / full | 395 numeric units, all tagged, every [F] a link |
| ko-quick.json / default | 292 numeric units, all tagged, every [F] a link |
| ko-quick.json / boutique | 298 numeric units, all tagged, every [F] a link |
| ko-quick.json has 13 sections | 13 sections |
| o-quick.json / full | 309 numeric units, all tagged, every [F] a link |
| o-quick.json / default | 226 numeric units, all tagged, every [F] a link |
| o-quick.json / boutique | 231 numeric units, all tagged, every [F] a link |
| o-quick.json has 13 sections | 13 sections |
| pep-deep.json / full | 570 numeric units, all tagged, every [F] a link |
| pep-deep.json / default | 466 numeric units, all tagged, every [F] a link |
| pep-deep.json / boutique | 472 numeric units, all tagged, every [F] a link |
| pep-deep.json has 13 sections | 13 sections |
| pep-quick.json / full | 419 numeric units, all tagged, every [F] a link |
| pep-quick.json / default | 318 numeric units, all tagged, every [F] a link |
| pep-quick.json / boutique | 324 numeric units, all tagged, every [F] a link |
| pep-quick.json has 13 sections | 13 sections |
| wmt-quick.json / full | 379 numeric units, all tagged, every [F] a link |
| wmt-quick.json / default | 281 numeric units, all tagged, every [F] a link |
| wmt-quick.json / boutique | 287 numeric units, all tagged, every [F] a link |
| wmt-quick.json has 13 sections | 13 sections |
| xom-deep.json / full | 464 numeric units, all tagged, every [F] a link |
| xom-deep.json / default | 374 numeric units, all tagged, every [F] a link |
| xom-deep.json / boutique | 380 numeric units, all tagged, every [F] a link |
| xom-deep.json has 13 sections | 13 sections |
| xom-quick.json / full | 329 numeric units, all tagged, every [F] a link |
| xom-quick.json / default | 240 numeric units, all tagged, every [F] a link |
| xom-quick.json / boutique | 246 numeric units, all tagged, every [F] a link |
| xom-quick.json has 13 sections | 13 sections |

### Number register (frozen memos)

| Check | Evidence |
|---|---|
| aapl-quick.json | 174 numbers: status, source, display = value, counts reconcile |
| cvx-quick.json | 166 numbers: status, source, display = value, counts reconcile |
| jnj-deep.json | 223 numbers: status, source, display = value, counts reconcile |
| jnj-quick.json | 187 numbers: status, source, display = value, counts reconcile |
| jpm-deep.json | 115 numbers: status, source, display = value, counts reconcile |
| jpm-quick.json | 99 numbers: status, source, display = value, counts reconcile |
| ko-quick.json | 163 numbers: status, source, display = value, counts reconcile |
| o-quick.json | 131 numbers: status, source, display = value, counts reconcile |
| pep-deep.json | 214 numbers: status, source, display = value, counts reconcile |
| pep-quick.json | 178 numbers: status, source, display = value, counts reconcile |
| wmt-quick.json | 162 numbers: status, source, display = value, counts reconcile |
| xom-deep.json | 181 numbers: status, source, display = value, counts reconcile |
| xom-quick.json | 147 numbers: status, source, display = value, counts reconcile |

### Unit and integration tests

| Check | Evidence |
|---|---|
| test/peer-cache.js | 23 passed |
| test/peer-coverage.js | 7 passed |
| test/peer-widening.js | 10 passed |
| test/peer-jnj-identical.js | 5 passed |
| test/goal-features.js | 17 passed |
| test/followup.js | 17 passed |
| test/review3.js | 21 passed |
| test/scorecard.js | 16 passed |
| test/guidance.js | 22 passed |
| test/changed.js | 14 passed |
| test/appendices.js | 36 passed |
| test/rollforward.js | 10 passed |
| test/patents.js | 10 passed |
| test/cases.js | 40 passed |
| test/summary.js | 52 passed |
| test/peer-rules.js | 8 passed |
| test/peers.js | 7 passed |
| test/jnj-phase1.js | 13 passed |
| test/plausibility.js | 11 passed |
| test/peerstats.js | 18 passed |
| test/valuation-labels.js | 16 passed |
| test/decision.js | 14 passed |
| test/quarter.js | 12 passed |
| test/segments.js | 13 passed |
| test/story.js | 13 passed |
| test/registry.js | 184 passed |
| test/refresh.js | 17 passed |
| test/freshness.js | 6 passed |
| test/statements.js | 18 passed |
| test/gaps-fixes.js | 5 passed |
| test/face-debt.js | 21 passed |
| test/coverage.js | 9 passed |
| test/drivers.js | 19 passed |
| test/pipeline.js | 5 passed |
| test/successor.js | 8 passed |
| test/coregistrant.js | 6 passed |
| test/acquisitions.js | 9 passed |
| test/cover-shares.js | 10 passed |
| test/review-fixes.js | 24 passed |
| test/no-reviewer-words.js | 45 passed |
| test/hung-upstream.js | 11 passed |
| test/no-defaults.js | 32 passed |
| test/growth-history-yield.js | 13 passed |
| test/da-revenue.js | 9 passed |
| test/valuation-views.js | 28 passed |
| test/release.js | 15 passed |
| test/template.js | 33 passed |
| test/tags.js | 89 passed |
| test/ai.js | 26 passed |
| test/render-validate.js | 69 passed |
| test/diff.js | 22 passed |
| test/narrative.js | 22 passed |
| test/earnings_quality.js | 25 passed |
| test/filing-diff.js | 15 passed |

### Exports (Word, PDF, Excel, HTML)

| Check | Evidence |
|---|---|
| well-formedness checker rejects unclosed, mismatched and bad-entity XML |  |
| aapl-quick.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 103 KB |
| aapl-quick.pdf: loads, has pages | 18 pages |
| aapl-quick.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 416 numeric rows tagged |
| aapl-quick.html: 13 numbered sections and every number in the rendered text is tagged | 280 KB |
| cvx-quick.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 94 KB |
| cvx-quick.pdf: loads, has pages | 16 pages |
| cvx-quick.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 366 numeric rows tagged |
| cvx-quick.html: 13 numbered sections and every number in the rendered text is tagged | 251 KB |
| jnj-deep.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 164 KB |
| jnj-deep.pdf: loads, has pages | 32 pages |
| jnj-deep.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 694 numeric rows tagged |
| jnj-deep.html: 13 numbered sections and every number in the rendered text is tagged | 451 KB |
| jnj-quick.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 123 KB |
| jnj-quick.pdf: loads, has pages | 20 pages |
| jnj-quick.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 510 numeric rows tagged |
| jnj-quick.html: 13 numbered sections and every number in the rendered text is tagged | 335 KB |
| jpm-deep.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 95 KB |
| jpm-deep.pdf: loads, has pages | 20 pages |
| jpm-deep.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Sector, Verification, Sources; 316 numeric rows tagged |
| jpm-deep.html: 13 numbered sections and every number in the rendered text is tagged | 238 KB |
| jpm-quick.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 68 KB |
| jpm-quick.pdf: loads, has pages | 13 pages |
| jpm-quick.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Sector, Verification, Sources; 216 numeric rows tagged |
| jpm-quick.html: 13 numbered sections and every number in the rendered text is tagged | 166 KB |
| ko-quick.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 102 KB |
| ko-quick.pdf: loads, has pages | 17 pages |
| ko-quick.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 400 numeric rows tagged |
| ko-quick.html: 13 numbered sections and every number in the rendered text is tagged | 271 KB |
| o-quick.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 91 KB |
| o-quick.pdf: loads, has pages | 16 pages |
| o-quick.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Sector, Verification, Sources; 311 numeric rows tagged |
| o-quick.html: 13 numbered sections and every number in the rendered text is tagged | 222 KB |
| pep-deep.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 135 KB |
| pep-deep.pdf: loads, has pages | 27 pages |
| pep-deep.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 573 numeric rows tagged |
| pep-deep.html: 13 numbered sections and every number in the rendered text is tagged | 374 KB |
| pep-quick.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 104 KB |
| pep-quick.pdf: loads, has pages | 18 pages |
| pep-quick.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 424 numeric rows tagged |
| pep-quick.html: 13 numbered sections and every number in the rendered text is tagged | 283 KB |
| wmt-quick.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 97 KB |
| wmt-quick.pdf: loads, has pages | 17 pages |
| wmt-quick.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 383 numeric rows tagged |
| wmt-quick.html: 13 numbered sections and every number in the rendered text is tagged | 259 KB |
| xom-deep.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 120 KB |
| xom-deep.pdf: loads, has pages | 25 pages |
| xom-deep.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 463 numeric rows tagged |
| xom-deep.html: 13 numbered sections and every number in the rendered text is tagged | 318 KB |
| xom-quick.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 89 KB |
| xom-quick.pdf: loads, has pages | 16 pages |
| xom-quick.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Model, Comps, Financials, Verification, Sources; 330 numeric rows tagged |
| xom-quick.html: 13 numbered sections and every number in the rendered text is tagged | 231 KB |
| jnj-deep+full-inputs.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 175 KB |
| jnj-deep+full-inputs.pdf: loads, has pages | 35 pages |
| jnj-deep+full-inputs.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Inputs, DCF, Sensitivity, ReverseDCF, Scenarios, Comps, Financials, Verification, Sources; 764 numeric rows tagged |
| jnj-deep+full-inputs.html: 13 numbered sections and every number in the rendered text is tagged | 468 KB |
| jnj-deep+base-only.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 171 KB |
| jnj-deep+base-only.pdf: loads, has pages | 35 pages |
| jnj-deep+base-only.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Inputs, DCF, Sensitivity, ReverseDCF, Scenarios, Comps, Financials, Verification, Sources; 740 numeric rows tagged |
| jnj-deep+base-only.html: 13 numbered sections and every number in the rendered text is tagged | 463 KB |
| xom-quick+full-inputs.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 93 KB |
| xom-quick+full-inputs.pdf: loads, has pages | 17 pages |
| xom-quick+full-inputs.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Inputs, DCF, Sensitivity, ReverseDCF, Scenarios, Comps, Financials, Verification, Sources; 369 numeric rows tagged |
| xom-quick+full-inputs.html: 13 numbered sections and every number in the rendered text is tagged | 239 KB |
| wmt-quick+base-only.docx: unzips, every part is well-formed XML, numbers are tagged in the body | 21 XML parts valid, 99 KB |
| wmt-quick+base-only.pdf: loads, has pages | 17 pages |
| wmt-quick+base-only.xlsx: loads; Memo sheet tags every numeric row; Verification has Tag column | sheets: Cover, Summary, Memo, Inputs, DCF, Sensitivity, ReverseDCF, Scenarios, Comps, Financials, Verification, Sources; 407 numeric rows tagged |
| wmt-quick+base-only.html: 13 numbered sections and every number in the rendered text is tagged | 264 KB |
| cvx-quick.xlsx: no error cells | 48 formulas, 0 error values stored |
| aapl-quick.xlsx: no error cells | 48 formulas, 0 error values stored |
| pep-quick.xlsx: no error cells | 48 formulas, 0 error values stored |
| wmt-quick.xlsx: no error cells | 48 formulas, 0 error values stored |
| xom-quick.xlsx: no error cells | 48 formulas, 0 error values stored |
| jnj-quick.xlsx: no error cells | 48 formulas, 0 error values stored |
| pep-deep.xlsx: no error cells | 48 formulas, 0 error values stored |
| ko-quick.xlsx: no error cells | 48 formulas, 0 error values stored |
| jpm-quick.xlsx: no error cells | 18 formulas, 0 error values stored |
| jnj-deep.xlsx: no error cells | 48 formulas, 0 error values stored |
| xom-deep.xlsx: no error cells | 48 formulas, 0 error values stored |
| jpm-deep.xlsx: no error cells | 18 formulas, 0 error values stored |
| o-quick.xlsx: no error cells | 48 formulas, 0 error values stored |
| xom-quick+full-inputs.xlsx: no error cells | 913 formulas, 0 error values stored |
| wmt-quick+base-only.xlsx: no error cells | 770 formulas, 0 error values stored |
| jnj-deep+base-only.xlsx: no error cells | 770 formulas, 0 error values stored |
| jnj-deep+full-inputs.xlsx: no error cells | 913 formulas, 0 error values stored |

### Security

| Check | Evidence |
|---|---|
| tracked file names | 4198 tracked files: no .env, key, archive or certificate files |
| tracked file contents | no key, token or private-key patterns |
| no AlphaSense material | no tracked source or test file mentions it |
| git history | 78 commits, all added lines scanned: no secret patterns |
| .gitignore | covers .env, node_modules, *.tgz |
| API key name absent from browser code | 16 files in public/ do not reference it |
| npm audit | info 0, low 0, moderate 2, high 0, critical 0; 167 dependencies |
| npm audit: moderate/low findings | listed, not failing: exceljs, uuid |
| SEC rate limit honoured | 24 concurrent requests spaced to 8.0 req/s (SEC limit 10/s); min gap 123 ms |
| SEC User-Agent with contact | "AnalystTools/0.1 (educational test app; contact karimidriss068@gmail.com)" on all 24 requests |
| SEC 429 handling | sec_rate_limited after 3 tries with back-off 7.3s |
| no SEC request bypasses the limiter | 6 other fetch call sites, none targets sec.gov |

### Error cases

| Check | Evidence |
|---|---|
| unknown ticker | HTTP 404 unknown_ticker: Ticker "ZZZZQ" was not found in SEC EDGAR's company_tickers.json (US-listed SEC  |
| bad depth | HTTP 400 bad_depth |
| missing ticker | HTTP 400 bad_ticker |
| hostile ticker string | HTTP 400 bad_ticker |
| render with a malformed memo | HTTP 400 bad_memo |
| bad NM limits via API | garbage limits fall back to 60/80/30: {"ev_to_ebitda":60,"pe_ratio":80,"ev_to_revenue":30} |
| bad NM limits (unit) | {"ev_to_ebitda":60,"pe_ratio":80,"ev_to_revenue":30} |
| settings: empty object | all four formats render; defaults applied |
| settings: null | all four formats render; defaults applied |
| settings: hostile values | all four formats render; defaults applied |
| SEC unreachable (simulated): fetch layer | 502 sec_unreachable: Could not reach SEC EDGAR: getaddrinfo ENOTFOUND www.sec.gov |
| SEC unreachable (simulated): API response | HTTP 502 sec_unreachable |
| ticker with no filings | clean refusal: HTTP 422 no_financials: The financial-statements module failed, so a memo cannot be assembled for NOFIL. |

### Ported live-site features (real tickers)

| Check | Evidence |
|---|---|
| XOM successor merge | predecessor-only facts end 2026-03-31; merged with successor 0002115436: 2026-06-30 |
| GOOGL cover shares | 12,230,000,000 shares as of 2026-07-15; 3 class(es); within 0.4% of weighted-average diluted; read from the filing cover page |
| META cover shares | 2,556,241,253 shares as of 2026-10-16; 2 class(es); within 0.5% of weighted-average diluted; read from the filing cover page |
| JNJ unchanged | 2,407,310,266 shares as of 2026-10-15; 1 class(es); from companyfacts |
| PLD co-registrant merge | latest 10-Q 0001193125-26-323746 facts merged from CIK 0001045610; facts now end 2026-06-30 |
| ABBV D&A includes amortization | LTM D&A 7,869M (Depreciation+AmortizationOfIntangibleAssets); EBITDA 24,739M |
| JNJ acquisition history | 5 acquisitions from the 10-K facts (Shockwave Medical Inc., Halda Therapeutics, Ambrx); 2 8-K Item 2.01 filing(s) in the window |
| ABBV acquisition history | 4 acquisitions from the 10-K facts (Immuno Gen, Cerevel Therapeutics, Gilgamesh Pharmaceuticals Inc.); 0 8-K Item 2.01 filing(s) in the window |
| BRK-B stale count | 2011 companyfacts count rejected as stale; no number shown, reason: The cover-page share count in SEC companyfacts is dated 2011-04-29, more than 200 days before the latest financial period (2026-06-30); it i |

### Canaries (the gates must catch deliberate breakage)

| Check | Evidence |
|---|---|
| baseline is clean | unbroken JNJ memo: 0 tag violations, 0 register findings |
| canary 1: untagged number | caught: 1 violation(s) |
| canary 2: wrong value in the register | caught: fy2025.revenue: display "$94.2B" does not equal value 100786.51000000001 |
| canary 3: SOURCED number without a source | caught: fy2025.ebitda: SOURCED number has no source |
| canary 4: [F] tag without a link | caught: 8 violation(s) |
| canary 5: AI sentence with an invented number | caught: number "17.3%" does not match any computed value |
| canary 6: a section heading removed | caught: sections now 1,2,3,4,5,6,8,9,10,11,12,13 |
| canary 7: implausible release scale | caught: rows shown 0 |
| canary 9: production check fails when production is the wrong deployment | caught: right id -> PASS; wrong id -> FAIL (production is deployment dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn, expected dp); wrong version -> FAIL; id unreadable -> NOT VERIFIED |
| canary 8: the audit command itself exits non-zero when broken | caught: --break untagged -> exit 1, --break value -> exit 1, --break source -> exit 1 |

### Browser (memo.html)

| Check | Evidence |
|---|---|
| test/smoke-browser.js | JNJ flow, drivers, release tables, peer toggle (desktop) |
| test/smoke-phase4.js | settings NM limits -> memo -> 13-section tagged preview |
| test/smoke-phase5.js | click-to-source, verification, coverage, AI off/on (mock) |
| desktop.jnj_flow | 5 tiles; JOHNSON & JOHNSON (JNJ) — quick memo, 2026-10-22 |
| desktop.no_horizontal_overflow | scrollWidth 1280 at 1280px |
| desktop.peer_toggle | excluded LLY: included 11 -> 10 |
| desktop.assumption_edit | base growth 12%, WACC 8%: "Weighted DCF / sharenot set" -> "Weighted DCF / share$244.17" |
| desktop.verification_panel | 202 numbers, 176 SEC links |
| desktop.coverage_panel | 25 metrics; 19 found, 6 derived, 0 not available; silent gaps: 0. |
| desktop.source_links | 92 [F] tags, all links; e.g. 10-K filed 2026-02-11 (accession 0000200406-26-000016) · Item 8 financial statements (income stateme |
| desktop.word_download | JNJ_quick_memo_2026-10-22.docx 85 KB, zip header ok |
| desktop.browser_errors | none |
| mobile.jnj_flow | 5 tiles; JOHNSON & JOHNSON (JNJ) — quick memo, 2026-10-22 |
| mobile.no_horizontal_overflow | scrollWidth 390 at 390px |
| mobile.peer_toggle | excluded LLY: included 11 -> 10 |
| mobile.assumption_edit | base growth 12%, WACC 8%: "Weighted DCF / sharenot set" -> "Weighted DCF / share$244.17" |
| mobile.verification_panel | 202 numbers, 176 SEC links |
| mobile.coverage_panel | 25 metrics; 19 found, 6 derived, 0 not available; silent gaps: 0. |
| mobile.source_links | 92 [F] tags, all links; e.g. 10-K filed 2026-02-11 (accession 0000200406-26-000016) · Item 8 financial statements (income stateme |
| mobile.browser_errors | none |
| desktop.page:/ | title "Analyst Tools — Turn any ticker into a c", 7 nav links, scrollWidth 1280 |
| desktop.page:/memo | title "Generate a research memo — Analyst Tools", 7 nav links, scrollWidth 1280 |
| desktop.page:/compare | title "Compare two companies — Analyst Tools", 7 nav links, scrollWidth 1280 |
| desktop.page:/watchlist | title "Watchlist & batch — Analyst Tools", 7 nav links, scrollWidth 1280 |
| desktop.page:/portfolio | title "Portfolio review — Analyst Tools", 7 nav links, scrollWidth 1280 |
| desktop.page:/tools | title "Comps, digest, tear sheet & portfolio — ", 7 nav links, scrollWidth 1280 |
| desktop.page:/how-it-works | title "How it works, data & confidentiality — A", 7 nav links, scrollWidth 1280 |
| desktop.page:/settings | title "Settings & branding — Analyst Tools", 7 nav links, scrollWidth 1280 |
| desktop.page:/accuracy | title "Accuracy audit — Analyst Tools", 7 nav links, scrollWidth 1280 |
| desktop.page:/docs | title "Docs & API — Analyst Tools", 7 nav links, scrollWidth 1280 |
| desktop.page:/claude | title "Use Analyst Tools in Claude", 7 nav links, scrollWidth 1280 |
| desktop.page:/privacy | title "Privacy Policy — Analyst Tools", 7 nav links, scrollWidth 1280 |
| mobile.page:/ | title "Analyst Tools — Turn any ticker into a c", 7 nav links, scrollWidth 390 |
| mobile.page:/memo | title "Generate a research memo — Analyst Tools", 7 nav links, scrollWidth 390 |
| mobile.page:/compare | title "Compare two companies — Analyst Tools", 7 nav links, scrollWidth 390 |
| mobile.page:/watchlist | title "Watchlist & batch — Analyst Tools", 7 nav links, scrollWidth 390 |
| mobile.page:/portfolio | title "Portfolio review — Analyst Tools", 7 nav links, scrollWidth 390 |
| mobile.page:/tools | title "Comps, digest, tear sheet & portfolio — ", 7 nav links, scrollWidth 390 |
| mobile.page:/how-it-works | title "How it works, data & confidentiality — A", 7 nav links, scrollWidth 390 |
| mobile.page:/settings | title "Settings & branding — Analyst Tools", 7 nav links, scrollWidth 390 |
| mobile.page:/accuracy | title "Accuracy audit — Analyst Tools", 7 nav links, scrollWidth 390 |
| mobile.page:/docs | title "Docs & API — Analyst Tools", 7 nav links, scrollWidth 390 |
| mobile.page:/claude | title "Use Analyst Tools in Claude", 7 nav links, scrollWidth 390 |
| mobile.page:/privacy | title "Privacy Policy — Analyst Tools", 7 nav links, scrollWidth 390 |
| asset:/favicon.svg | HTTP 200 image/svg+xml |
| asset:/favicon-32.png | HTTP 200 image/png |
| asset:/favicon-16.png | HTTP 200 image/png |
| asset:/apple-touch-icon.png | HTTP 200 image/png |
| asset:/site.webmanifest | HTTP 200 application/manifest+json; charset=utf-8 |
| asset:/og.png | HTTP 200 image/png |
| asset:/og-memo.png | HTTP 200 image/png |
| asset:/og-claude.png | HTTP 200 image/png |
| asset:/og-portfolio.png | HTTP 200 image/png |
| asset:/og-tools.png | HTTP 200 image/png |
| asset:/app.js | HTTP 200 application/javascript; charset=utf-8 |
| asset:/app.css | HTTP 200 text/css; charset=utf-8 |
| asset:/fx.js | HTTP 200 application/javascript; charset=utf-8 |
| asset:/fx.css | HTTP 200 text/css; charset=utf-8 |

### Director traceability (F1-F7, live)

| Check | Evidence |
|---|---|
| F1 What's going well | 5 items, e.g. Innovative Medicine / Oncology: revenue $25.4B, +22.1% vs prior year, 26.9% of revenue (may include acquired revenue: Shockwave Medical Inc., Halda Therapeutics, Ambrx and others). |
| F1 What's getting worse | 5 items, e.g. Q3 2026 (quarter ended 2026-09-27) GAAP diluted EPS $0.09 vs $2.12 a year earlier (-95.8%). The largest reconciling item between GAAP and adjusted net earnings in the company's own table is "Litigation related", $5.5B. |
| F1 Key debate / what drives the stock | 3 items, e.g. The share price implies 7.0% to 26.2% annual growth for years 1-5 depending on the discount rate (no discount rate is chosen for you), against a 5.6% revenue CAGR over the last 3 fiscal years: where in that range you think the discount rate sits decides whether the gap is large. |
| F2 Major drugs / device businesses with growth | 5 contributors: DARZALEX, TREMFYA, CARVYKTI |
| F2 Contribution to total growth | DARZALEX: 3.02 pp of 6.0% total growth |
| F2 Link to profit and cash flow | 2 segments with profit / capex / D&A |
| F2 Competition | 10-K passage under "Competition" (702 chars) |
| F2 Upcoming opportunities / pipeline | quoted, with filing links: MD&A approvals table (14 rows); 4 MD&A event sentences; 2 earnings-release sentences |
| F3 3-year cash-flow projection, editable | empty until you set growth (yes); with test inputs 3 projected years; editable in #ptab |
| F3 Dividend sustainability (payout on earnings and FCF, coverage) | payout 46.2% of NI, 62.9% of FCF; 3 case readings once you set assumptions |
| F3 Buybacks | FY2025 $5,953M |
| F3 Share count falling? | -9.1% FY2021-FY2025 |
| F3 Debt rising/falling | net debt change $25.7B FY2021-FY2025 |
| F3 ROIC vs cost of capital, formula shown | ROIC 19.0%; no WACC set: no spread; with a WACC of 8.5% (user) the spread is 10.5pp |
| F4 Dividends found | $12,381M, PaymentsOfOrdinaryDividends |
| F4 Operating profit | $25,287M (derived) |
| F4 ROIC present | 19.0% |
| F4 R&D not too low | $14,665M = 15.6% of revenue |
| F5 No over/undervalued label on placeholders | no inputs: call=null, forward DCF available=false; with all test inputs and a threshold a label exists: over |
| F5 Which assumptions lead to which outcome | 5x5 grid at WACC 8.5% |
| F5 Plain-words reverse DCF | no inputs: At $268.84 the market implies 7.0% to 26.2% annual revenue/FCF growth for years 1-5, depending on the discount; with inputs: At $268.84 the price implies 15.2% a year for 5 years (then fading to 2.0% by ye |
| F5 Editable assumptions kept | base growth 12%, WACC 8%: "Weighted DCF / sharenot set" -> "Weighted DCF / share$244.17" |
| F6 Extreme valuations handled | P/E: n=9, 0 negative, 2 extreme excluded; limits {"ev_to_ebitda":60,"pe_ratio":80,"ev_to_revenue":30}; median+IQR |
| F6 Outliers listed and toggleable | excluded LLY: included 11 -> 10 |
| F6 Similar business mix and growth | 17 peers scored; mix measured for 3, "not measured" for the rest |
| F6 Visible "why this peer" | 11 included peers each with 5+ reasons |
| F7 What changed in latest quarter | sales MATCH, net_income MATCH, eps MATCH |
| F7 Banner when newer results exist | no newer results |
| F7 Reported vs adjusted, GAAP-to-adjusted gap | 9 reconciling items; reported + items = adjusted: true |
| F7 Segment growth reported vs operational | 6 rows with reported and operational growth |
| F7 Guidance raised/lowered/reiterated, quoted | 5 guidance rows, 2 quoted statements |
| F7 Does it change the outlook | Guidance table: 5 of 5 items raised, 0 lowered, 0 unchanged versus July 29, 2026. |
| Keep Sources shown | 14 section source lines; 0 [F] without a link |
| Keep Honest "not found" | coverage silent gaps 0; 2 not-found lines, all coded |

### Review fixes (live JNJ deep memo)

| Check | Evidence |
|---|---|
| what drove growth table | segment: 2 rows add to 6.048 pp; area: 10 rows add to 6.048 pp; geography: 2 rows add to 6.048 pp vs total growth 6.048 pp; 7 verbatim MD&A explanation(s) |
| own history | 3-year revenue CAGR 5.60% ((revenue FY2025 / revenue FY2022)^(1/3) - 1); 5-year not set: FY2020 revenue is on a different basis from FY2025 (a later 10-K restated the years after it), so a 5-year growth rate would mix two bases; operating margin FY2025 26.8%, FCF conversion 0.73x |
| shareholder yield | FY2025: (dividends 12381M + net repurchases 5953M + net debt paydown NaNM) / market cap 647181M = 1.09%; FCF yield 3.04%; 22 register entries, 0 without filing + formula |
| valuation starts empty | all 15 forward-looking inputs null: true; forward DCF available=false; label=null; model numbers: model.reverse_low, model.reverse_high; assumption numbers: 0; equity risk premium/cost of equity: null |
| reverse DCF first | section 8 order: reverse DCF at block 1, own history 5, forward DCF 14; grid 6x5; At $268.84 the market implies 7.0% to 26.2% annual revenue/FCF growth for years 1-5, depending on the discount rate (7.0 |
| with typed inputs | base DCF 147.77/share re-computed 147.77; sensitivity cell recomputed independently; the user's WACC (8.5%) is not a grid row so no cell is a base case; weighted 156.54; label over |
| opening story | getting worse #1: "Q3 2026 (quarter ended 2026-09-27) GAAP diluted EPS $0.09 vs $2.12 a year earlier (-95.8%). The largest reconciling item between GAAP and adjusted net earnings "; plausibility flags in "check the data": 2, in "getting worse": 0 |
| peers | included LLY,MRK,PFE,ABBV,BMY,ABT,TEVA,REGN,MDT,SYK,ISRG; PFE included; MedTech segment peers MDT,SYK,ISRG; animal-health/tiny/oversized among included: 0/0/0; excluded with reason: VTRS,BHC,ZTS,OGN,MDLN,MMM |
| NM in peer tables | 2 peer multiple(s) above the NM limits (60/80/30) in this run; printed as a number: 0 |
| dividend per share | FY2025: reported $5.14, derived $5.10; newest-year cell in the table: "$5.14" |
| approvals list | 14 rows, 0 not product+indication:  |
| balance-sheet tag and share counts | balance-sheet rows tagged [F]: 5/5; share-count row: "Diluted shares (weighted) / FY ended 2025-12-28 / 2,429M shares / FOUND / WeightedAverageN" |
| acquisitions cash consistent | section 6 vs capital-allocation table, relative differences: 0.00%, 0.00%, 0.00% |
| verification headline | 211 figures are sourced to a filing; 23% of them also independently cross-checked. 8 other figures are not from a filing (price, rate and beta from secondary feeds, or an estimate) and are not counted in that percentage. |

### No reviewer wording (served site and generated memos)

| Check | Evidence |
|---|---|
| served files | 55 of 55 files under public/ fetched from https://analyst-tools-me2irxf0c-karimidriss068-cells-projects.vercel.app and searched for director / Epoch / TD: 0 hit(s) |
| API responses | /api/memo?info=version, /api/health: 0 hit(s) |
| JNJ quick html | 64687 characters of text searched: 0 hit(s) in the tool's own wording; template line absent |
| JNJ quick docx | 145897 characters of text searched: 0 hit(s) in the tool's own wording; template line absent |
| JNJ quick pdf | 60175 characters of text searched: 0 hit(s) in the tool's own wording; template line absent |
| JNJ quick xlsx | 225931 characters of text searched: 0 hit(s) in the tool's own wording; template line present |
| XOM quick html | 40422 characters of text searched: 0 hit(s) in the tool's own wording; template line absent |
| XOM quick docx | 82820 characters of text searched: 0 hit(s) in the tool's own wording; template line absent |
| XOM quick pdf | 37926 characters of text searched: 0 hit(s) in the tool's own wording; template line absent |
| XOM quick xlsx | 167254 characters of text searched: 0 hit(s) in the tool's own wording; template line present |
| PEP quick html | 44668 characters of text searched: 0 hit(s) in the tool's own wording; template line absent |
| PEP quick docx | 106107 characters of text searched: 0 hit(s) in the tool's own wording; template line absent |
| PEP quick pdf | 41258 characters of text searched: 0 hit(s) in the tool's own wording; template line absent |
| PEP quick xlsx | 191713 characters of text searched: 0 hit(s) in the tool's own wording; template line present |
| internal documents are not served | 13 paths probed (README, CHANGELOG, package.json, docs/, test/, scripts/, lib/, .git, .env): none returns file content |

### Peers: quick and deep agree (live JNJ, JPM, XOM, PEP)

| Check | Evidence |
|---|---|
| JNJ | JNJ: 17 considered, included 11; medians EV/EBITDA 18.87, P/E 31.65, EV/Rev 4.98 (n 11/9/11) identical at quick and deep |
| JPM | JPM: 14 considered, included 7; medians EV/EBITDA null, P/E 11.95, EV/Rev null (n 0/7/0) identical at quick and deep |
| XOM | XOM: 10 considered, included 4; medians EV/EBITDA 8.65, P/E 17.74, EV/Rev 1.64 (n 3/4/4) identical at quick and deep |
| PEP | PEP: 23 considered, included 7; medians EV/EBITDA 17.59, P/E 32.72, EV/Rev 3.12 (n 6/4/7) identical at quick and deep |

### Preview deployment

| Check | Evidence |
|---|---|
| /api/memo?info=version | HTTP 200, version 0.7.0, formats html,docx,pdf,summarypdf,appendixpdf,appendixdocx,appendixhtml,xlsx,json,snapshot |
| html format available | formats list includes html |
| production deployment | production is dpl_Hft53vJtvF4m8rcfG3xoFMEdpwVS at version 0.6.5, as expected |

## How this audit can fail

Canary checks run the same gate functions the real checks use on deliberately broken copies of a frozen memo (an untagged number, a wrong value, a missing source, an unlinked [F], an invented AI number, a dropped section, an implausible release scale). A canary PASSES only if the gate caught the breakage. The last canary runs this audit as a subprocess with `--break untagged|value|source` and requires exit code 1.

Run: `npm run audit` (full, needs network), `npm run audit -- --offline`, `npm run audit -- --only gates`.

## Scope notes

- Live checks use SEC EDGAR through the local server on this machine at the time of the run; they describe that run, not a guarantee for other tickers or dates.
- Browser tests are Chromium via Playwright (desktop 1280 px and mobile 390 px).
- Frozen memos: aapl-quick, cvx-quick, jnj-deep, jnj-quick, jpm-deep, jpm-quick, ko-quick, o-quick, pep-deep, pep-quick, wmt-quick, xom-deep, xom-quick.

