# Analyst Tools — STATUS (updated 2026-10-04 ~12:25 ET)

**Live URL (public, no Vercel auth):** https://analyst-tools.vercel.app
Vercel project: `analyst-tools` (id prj_OTHGLPqVycF7w9D4GgsjweQP7JWI), Hobby plan, deployed via the Vercel connector.

| # | Tool | Status |
|---|------|--------|
| 1 | Comps table builder | **LIVE + verified** (2026-10-04) |
| 2 | Earnings call & filing digest | **LIVE + verified** (2026-10-04) |
| 3 | One-pager / tear sheet PDF | **LIVE + verified** (2026-10-04) |
| 4 | Portfolio review builder | **LIVE + verified** (2026-10-04) |

## Tool 1 — Comps (live)
- UI: https://analyst-tools.vercel.app/#comps
- JSON: `GET /api/comps?ticker=AAPL&peers=MSFT,GOOGL,META,AMZN` (omit `peers` to auto-pick by SIC/size)
- Excel: `GET /api/comps/export?ticker=MSFT&peers=GOOGL,ORCL,CRM`
- OpenAPI 3.1: https://analyst-tools.vercel.app/openapi/comps.json
- GPT instructions: https://analyst-tools.vercel.app/gpt/comps-instructions.md
- Privacy: https://analyst-tools.vercel.app/privacy
- Tested live: AAPL (+custom peers, + auto peers), JPM (auto bank peers), MSFT xlsx export, unknown ticker (404 JSON), missing ticker (400 JSON).
- AAPL LTM revenue/net income/EPS/cash/debt cross-checked to the 10-Q (accn 0000320193-26-000020): exact match.
- Known limits: banks/insurers get P/E only (no EV/EBITDA, revenue metrics); EBITDA null when a company doesn't tag OperatingIncomeLoss (e.g. IBM); some companies tag only "Depreciation" (EBITDA flagged as possibly understated); auto peers by SIC are crude — GPT instructions tell the model to pass explicit peers.
- Price feed: Yahoo public chart endpoint (unofficial, keyless). Stooq now has a JS anti-bot wall so isn't used. Optional TIINGO_API_KEY env supported (untested, no key).

## Tool 2 — Digest (live)
- UI: https://analyst-tools.vercel.app/#digest (has a "Load SAMPLE transcript" button - fictional SAMPLE DATA)
- API: `GET /api/digest?ticker=NVDA&form=8-K|10-Q|10-K[&as_of=YYYY-MM-DD]`; `POST /api/digest {"transcript":"...","ticker":"MSFT","as_of":"2026-03-31"}`
- OpenAPI 3.1: https://analyst-tools.vercel.app/openapi/digest.json (operationIds digestLatestFiling, digestTranscript)
- GPT instructions: https://analyst-tools.vercel.app/gpt/digest-instructions.md
- Returns structured evidence (guidance quotes + raise/lower/reiterate wording cues, lexicon tone counts, analyst questions + topic tags, XBRL key numbers QoQ/YoY); the GPT writes the summary. No LLM/paid API used (rule-based).
- Tested live: NVDA/AAPL/MSFT/JPM filings, sample-transcript POST, 4 error cases, UI via headless Chrome. XBRL numbers cross-checked: AAPL 10-Q revenue 109,417M (matches 10-Q), NVDA Q2 FY27 revenue 96,221M matches the press-release table.
- Limits: cues are wording-based, prior guidance not fetched; tone is a home-made LM-style word list (10-K/10-Q boilerplate skews negative); Q&A only from pasted transcripts (no free transcript source is used); Q4 EPS not derivable from XBRL (returned unavailable with reason); banks lack OperatingIncomeLoss.

## Tool 3 — Tear sheet PDF (live)
- UI: https://analyst-tools.vercel.app/#tearsheet (PDF preview + JSON summary)
- PDF: `GET /api/tearsheet?ticker=AAPL` (1 page, ~9KB, ~1-2s) ; data+link: `GET /api/tearsheet?ticker=MSFT&format=json` (~12KB)
- OpenAPI 3.1: https://analyst-tools.vercel.app/openapi/tearsheet.json (operationId getTearsheet)
- GPT instructions: https://analyst-tools.vercel.app/gpt/tearsheet-instructions.md
- Tested live: PDFs for AAPL, MSFT, JPM, KO, TSLA, XOM (all 1 page, application/pdf); AAPL visually inspected; MSFT FY2026 revenue 331,839M / net income 133,749M / EPS 17.95 cross-checked to the 10-K text; unknown ticker 404 JSON, missing ticker 400, bad format 400; UI via headless Chrome.
- Limits: Item 1 excerpt falls back to the SIC description when Item 1 can't be located (TSLA, XOM seen); news = Google News RSS relevance search (headlines only); price chart uses the unofficial Yahoo feed; banks show n/a for revenue/EBITDA with reason; links in the PDF are text only.

## Tool 4 — Portfolio review (live)
- UI: https://analyst-tools.vercel.app/#portfolio (prefilled with a SAMPLE PORTFOLIO - SAMPLE DATA; CSV paste box)
- API: `POST /api/portfolio` {holdings:[{ticker,shares|weight,cost_basis?,expense_ratio?,sector?}], csv?, benchmark?, sector_map?}; `GET /api/portfolio?holdings=AAPL:50:150,VOO:25::0.03&benchmark=SPY` (units=weights for % weights; csv= for pasted CSV); add `format=xlsx` for the Excel workbook (JSON responses include `excel_download_url`).
- OpenAPI 3.1: https://analyst-tools.vercel.app/openapi/portfolio.json (operationIds reviewPortfolio, reviewPortfolioGet)
- GPT instructions: https://analyst-tools.vercel.app/gpt/portfolio-instructions.md
- Tested live: JSON POST (5-holding sample), weights GET vs QQQ, CSV GET with sector mapping, xlsx download (recalculated in LibreOffice: formulas OK), unknown ticker / mixed units / bad benchmark / empty body errors (clean JSON), UI via headless Chrome. AAPL 1y adjusted-close return 30.25% re-computed independently from raw Yahoo data. Position values/weights/HHI/fee drag re-derived by hand.
- Limits: performance = TODAY'S weights held constant (daily rebalanced), adjusted-close total return, NOT realized return; sectors are SEC SIC descriptions (ETFs/funds => Unclassified unless mapped); expense ratios only if user-provided; Excel only (no PDF); max 30 holdings; prices from unofficial Yahoo feed (delayed).

## Whole-site checks (2026-10-04)
- Landing page lists all 4 tools (LIVE), 4 OpenAPI links, privacy link; /privacy 200; feedback form POST -> 200 (headless Chrome); function-log delivery could not be checked via the connector (403 on runtime logs) - check Vercel dashboard > Logs.
- All four OpenAPI specs validate (@readme/openapi-parser).

## 2026-10-04 progress log (memo platform)
- Step 0: all memo-platform code committed locally (api/memo.js, lib/memo/*, lib/providers/*, public pages). Deploy in progress: files inlined in batches via create_deployment (preview), final production deployment lists every file as sha refs; per-batch verification = list_deployment_files uid == local sha1 (.dist).

### Step 1 (2026-10-04 ~16:10 ET): FIRST PRODUCTION DEPLOY of /memo — dpl_JBu9cyXckjKtFEzwWWFaKzxoe9bb
- Production deployment listed all 61 files (sha refs; lib/comps.js inline). list_deployment_files uids == local sha1 for all 61 files; 7 lambdas (comps, digest, feedback, health, memo, portfolio, tearsheet).
- LIVE: /memo, /api/memo (v0.2.0). NOT YET deployed (blobs pending): new index/tools/watchlist/compare/settings/docs/how-it-works/privacy pages, openapi/memo.json, gpt/memo-instructions.md. Production index.html is still the OLD one (existing 4 tools UI).
- Next: live test of /memo + API; then upload remaining pages; then regression; then plugin; then accuracy audit + sector modules.

### Step 2: live smoke test of /memo (passed)
- One-shot GET /api/memo?ticker=&depth=&format=pdf|docx|xlsx|json works live for AAPL quick/standard, JPM quick/standard, IBM quick, MSFT quick (each ~8-10 s, http 200). PDFs: AAPL std 12 pp, quick 7, JPM 4, IBM 5, MSFT 6. LibreOffice recalculated XLSX: 0 error cells (AAPL quick/std, JPM std). Samples saved in samples/live_*.

### Step 3 (local, committed, NOT yet deployed): accuracy audit round 1 + fixes + sector modules
- scripts/audit.js: independent check of memo figures vs the cited filings' inline XBRL (EDGAR HTML). Round 1 results on the LIVE v0.2.0 build saved in samples/audit/before-fixes/.
- Bugs found & fixed locally: (1) STALE TAG: JNJ OperatingIncomeLoss last tagged FY2014 was shown as "LTM" -> flowCandidates(minEnd) rejects tags >400d older than the net-income FY end; (2) TAG FALLBACK: O's NetIncomeLoss stops in 2026 (ProfitLoss continues) so LTM fell back to FY only -> prefer a tag that yields a full LTM; (3) SUCCESSOR REGISTRANT: XOM ticker maps to new CIK 2115436 with no financials -> lib/providers/edgar.js resolvePredecessor uses CIK 34088 (accession prefix of the latest 10-Q) and discloses it; (4) DATA LAG: SEC companyfacts trails newest 10-Q (KO, PLD, XOM) -> memo.warnings "DATA LAG ..." + gap entry.
- New: lib/memo/sector.js (bank / reit / software / generic by SIC, `sector=` override), flows into memo.numbers (verification), memo.sector, PDF/DOCX section ("Sector Metrics"), XLSX "Sector" sheet. Version 0.3.0.

### Step 4 (deploy v0.3.0 in progress, 16:37 ET)
- Blobs uploaded+verified so far (preview deployments, uid==sha1): lib/memo/sector.js, lib/providers/edgar.js, package.json, lib/xbrl.js, lib/memo/fin.js, api/memo.js, lib/memo/assemble.js, lib/memo/render-xlsx.js. NOTE create_deployment must be called WITHOUT teamId (403 otherwise).
- Remaining blobs: public/{app.js,index.html,privacy.html,memo.html,accuracy.html,docs.html,how-it-works.html,compare.html,settings.html,watchlist.html,tools.html}, public/openapi/memo.json, public/gpt/memo-instructions.md.
- uploaded+verified: render-xlsx.js, public/app.js, index.html, privacy.html, memo.html (16:40)
- batch7/8 uploaded; expect docs e399f189 compare 8cf69d85 how-it-works 9eb0fc2b (retry)
- blobs verified: gpt memo-instr, openapi memo.json, docs, compare, settings, watchlist, tools, how-it-works. Remaining: accuracy.html
- all v0.3.0 blobs uploaded+verified incl. accuracy.html (compact JS-rendered tables, NaN/URL fixes); next: production deploy w/ refs

## Step 1 (deploy v0.3.0) — DONE 16:49 EDT
- Production deployment dpl_FVrsqTyqY6rYmSukyh9235uKBA8L (target production), all 71 .dist files listed; list_deployment_files uids == local sha1 for all 71 (new/changed: api/memo.js, lib/memo/{assemble,fin,render-xlsx,sector}.js, lib/providers/edgar.js, lib/xbrl.js, package.json, public/{accuracy,app.js,compare,docs,how-it-works,index,memo,privacy,settings,tools,watchlist}.html/js, openapi/memo.json, gpt/memo-instructions.md).
- Also: accuracy.html now renders per-company tables from embedded compact data (JS) with noscript pointer; fixed NaN cells and broken 'first cited filing' URLs in generator.

## Step 1b (live smoke tests on v0.3.0) — PASSED 16:53 EDT
- /api/memo?info=version -> 0.3.0 (7 lambdas). Pages 200 with 0 console errors: / /memo /tools /watchlist /compare /settings /docs /how-it-works /privacy /accuracy (190 detail rows render, no NaN).
- API memo quick summary+pdf+docx+xlsx for AAPL(generic), JPM(bank, 15 sector metrics), O(reit, 8), MSFT(software, 8): all 200 in ~9-10 s; xlsx LibreOffice-recalc 0 error cells, Sector sheet present for JPM/O/MSFT; docx converts; PDFs 5-7 pages with Sector Metrics section. Files: samples/live3_*.
- Errors: bad ticker 404, bad sector 400 (validated only after ~9 s pipeline run - minor), provider=factset 501, ?info=providers 200.
- Old tools: comps JSON + export xlsx, digest, tearsheet PDF (1 page), portfolio, health, feedback all 200. All 5 OpenAPI specs fetched live and validate (@readme/openapi-parser).
- UI (puppeteer on live): O/JPM/MSFT auto sector tables + AAPL sector=bank override show NOT FOUND rows; share links include sector.

## Step 2 (accuracy audit rerun on deployed build) — DONE 16:57 EDT
- Live rerun against https://analyst-tools.vercel.app: 172 pass / 0 fail / 4 disclosed / 3 unverified of 179 (identical to local run on same code: 0/179 checks differ). samples/accuracy-report.md finalized (live note added); public/accuracy.html unchanged (identical data; no redeploy needed).
- Round 1 (v0.2.0): 105 pass / 23 fail / 4 unverified of 132, XOM crashed. Fixed: stale XBRL tag (JNJ), tag fallback FY vs LTM (O), successor registrant (XOM), current debt omitted (HD, KO); disclosed: data lag (KO, PLD, XOM), custom D&A (MSFT); unverified: O EPS (3).
- plugin: house_style.py + templates/house-style.json consumed by make_docx.py/build_model.py; tests pass

## Step 3 — plugin v1.1.0 (done)
- /workspace/fundamental-analysis: house style (templates/house-style.json, scripts/house_style.py, --style in make_docx.py and build_model.py), Appendix D verification log + clickable citations (skill §3A, memo-synthesizer checks 11-12, agent rule 12), sector playbooks (skill §9A, valuation-analyst, financial-statement-analyst), README web-app link + changelog, ChatGPT knowledge/actions updated, version 1.1.0.
- Re-zipped /workspace/fundamental-analysis.zip (31 files, no pycache); extracted copy: scripts/tests/test_build_model.py ALL PASSED. Logo embedding checked manually with a generated PNG (not in automated tests).

## Design v1 "Private Bank" — web (done locally, not yet deployed)
- New design system in public/app.css (ink navy + warm ivory + champagne-gold accent; Cormorant Garamond display + Inter via Google Fonts link, system serif/sans fallbacks, hairlines, grain/gradient hero, small-caps labels, tabular numerals, hover/focus/fade-in, reduced-motion respected). Accent is configurable: Settings → accent colour recolours the site gold (contrast-safe variants computed in app.js: AT.applyAccent) and the documents. Legacy default #1f3a5f maps to the new default #b08d57.
- All 10 pages restyled (page headers, icons, pillars, dark/ivory bands, premium footer); data logic untouched. Scripts: scripts/shots.js, scripts/shots-memo.js, scripts/devserver.js, scripts/contrast.js (rough AA check: no real failures). scripts/audit-report.js now emits the new accuracy page (body text identical to deployed).
- Screenshots: samples/design/before (live v0.3.0) and samples/design/after (desktop 1440 + mobile 390, all pages; memo running/result states; custom accent). No horizontal overflow on any page at 390px; 0 console errors.

### Design v1 — production deploy & live verification (2026-10-04, ~6:00 PM ET)
- Production deployment `dpl_Cq465zGYrMoQMvYUUUgKCDszEWLm` (READY, aliased https://analyst-tools.vercel.app): all 71 files by sha; `list_deployment_files` uids == local `.dist` sha1 (0 drift); all 26 public files fetched live are byte-identical (sha1) to `.dist`. Not a mixed deploy; previous prod was dpl_FVrsqTy… (v0.3.0 pre-design). API VERSION still 0.3.0; no data logic changed.
- Live regression: /api/memo AAPL quick pdf (7 pp) / docx (5 pp via LibreOffice) / xlsx (10 sheets, 0 error cells after recalc) 200; JPM quick pdf/docx/xlsx 200; comps, comps xlsx + /export, digest NVDA 8-K, tearsheet PDF, portfolio (holdings=AAPL:10,MSFT:5) + xlsx, health 200; 5 OpenAPI specs valid (memo 1.1.0).
- Live pages (10 × 1440/390): 0 console/page errors, 0 failed requests, 0 horizontal overflow, ivory body bg, Cormorant Garamond + Inter loaded, footer disclaimer present on all.
- Screenshots + sample docs: samples/design/live/ (before: samples/design/before, earlier after: samples/design/after).

## Design v2 "Forest" — dark green re-theme (done, LIVE 2026-10-04 ~7:00 PM ET)
- Palette: navy/ink → deep forest/emerald. Ink #07140f; forest #0d2a1f / #123524 / #1b4a35; warm ivory #f7f5ee (surfaces #fdfcf7 / #efece0, lines #e0dcc9 / #cdc7ae, muted text #566057, body #15231c); champagne gold #b08d57 (dark #7a5c2a for text on ivory, light #dcc18c on dark) kept as the secondary accent and still the default Settings accent (legacy #1f3a5f still maps to default). CSS vars renamed --navy* → --forest*. Hero/phead/sec-dark gradients, nav/footer, buttons (hover = forest3 + gold border), focus rings (gold-d 2px outline + 3px glow), table/zebra, favicon.svg (forest tile + gold hairline), theme-color #07140f on all 10 pages, web football-field chart colors (DCF #123524, market #95a89d, multiples #b08d57, price line red #9b2226).
- Footer: added tagline "Fundamental research, rigorously sourced." under the brand (the old line "Real stability that handles." was not present anywhere in repo or live site). docs.html changelog entry "Forest re-theme (2026-10-04)".
- Documents: PDF (render-pdf.js) forest header band/gold rule/green charts; DOCX (render-docx.js) 0D2A1F header fill, 1B4A35 links, ivory zebra; XLSX header fill FF0D2A1F + ivory text, borders/notes in green-greys; tear sheet (pdf-tearsheet.js, incl. header sub-text fix), comps and portfolio XLSX exports recolored. Football-field/scenario charts in PDF/DOCX recolored (dark green DCF bars, gold multiples, taupe market).
- Plugin /workspace/fundamental-analysis: default accent 1F3864 → 1B4A35 in templates/house-style.json, scripts/house_style.py DEFAULT, scripts/build_model.py (header fill/font, sub-fill E3ECE5), tests updated + README note; all plugin tests pass; /workspace/fundamental-analysis.zip re-built (31 files, no pycache; tests pass from the unzipped copy). Plugin version unchanged (1.1.0).
- Contrast: scripts/contrast.js base updated; remaining flags are known false positives (gradient buttons, specimen, translucent dark cards). Body text on ivory ≥ 12:1; gold-d (#7a5c2a) on ivory ≥ 5.6:1; gold-l on ink ≥ 10:1.
- Deploy: production `dpl_GAunEodyPEKvch8GhQG7TaiozknB` via Vercel connector, all 71 files by sha (19 changed files uploaded individually first and each verified uid == local sha1; final list_deployment_files uids == .dist sha1; 26/26 public files fetched live are byte-identical). Previous prod: dpl_Cq465zGY… (navy). API version still 0.3.0, no data logic changed.
- Live regression: all 10 pages + assets 200; /api/memo?info=version 0.3.0; AAPL quick pdf (7 pp) / docx (converts, 5 pp) / xlsx (10 sheets, 0 error cells after LibreOffice recalc); JPM quick pdf (5 pp) / xlsx (7 sheets, 0 errors); comps (+ xlsx export, 0 errors), digest NVDA 8-K, tearsheet PDF (1 p), portfolio (+ xlsx, 0 errors), health all 200; 5 OpenAPI specs valid (memo 1.1.0, others 1.0.0). XLSX header fill live = FF0D2A1F; DOCX fills 0D2A1F/B08D57/F5F3EA; PDF page-1 header pixel #0d2a1f, body #f7f5ee.
- Live pages ×(1440, 390): 0 console/page errors, 0 failed requests, 0 horizontal overflow, body bg rgb(247,245,238), Cormorant Garamond + Inter loaded, footer disclaimer + new tagline present. 0.00% bluish pixels on every screenshot.
- Screenshots + sample docs: samples/design/green/ (index-d/m, memo-d/m, memo-result-d/m, memo-running, tools, watchlist, compare, settings, docs, how-it-works, accuracy, privacy; pdf-AAPL-p1-1.png, pdf-JPM-p1-1.png, pdf-tearsheet-p1-1.png; live_AAPL_quick.{pdf,docx,xlsx}, live_JPM_quick.{pdf,xlsx}, live_tearsheet_AAPL.pdf, live_comps_AAPL.xlsx, live_portfolio.xlsx). Older sets: samples/design/{before,after,live} (navy).

## Design v3 "Futuristic" 3D layer (Oct 4, 2026) — LIVE
- Web pages only; PDFs/DOCX/XLSX, data logic and APIs unchanged. Identity kept: dark forest green + champagne gold (+ a restrained neon-mint `#5dffb0` used only for glows/focus on dark surfaces).
- Decision: NO three.js. A minified three.js (~700 KB) cannot be pushed through the Vercel connector's inline-file parameters (file text must be typed into the call), so a lean custom raw-WebGL module was written instead — no third-party code, no CDN, no new license obligations. Added JS: `public/fx.js` 17.9 KB raw / 7.4 KB gzip; CSS: `public/fx.css` 6.7 KB / 2.1 KB gzip; `public/app.js` +~0.15 KB (injects `/fx.css` + `/fx.js` async into `<head>`; no HTML edits). Total ≈ 9.6 KB gzip (budget was 600 KB).
- (1) Landing hero: WebGL1 canvas behind the hero — rotating gold↔green wireframe icosphere + counter-rotating inner icosahedron, 3 orbit rings with 15 (9 on mobile) orbiting trail nodes, glowing vertices, particle field (720 desktop / 280 mobile / 260 on software GL), mouse parallax, centered on the specimen card. IntersectionObserver + visibilitychange pause; DPR cap 1.5 (1 on mobile/software GL); software-GL throttled to ~15 fps; `prefers-reduced-motion` → single static frame (reacts to preference changes); no WebGL / shader failure → canvas never added, existing CSS gradient hero remains. Context-loss handled. `?fxq=high` forces full quality (used for screenshots).
- (2) CSS 3D: perspective grid floor in hero/page headers, glowing animated hairline under nav, glass panels (tickbar, specimen, dark feature cards with blur), tilt + glare on `.feat` cards (fine-pointer hover devices only, rAF-throttled, reduced-motion off), depth scroll-reveal (perspective translateZ/rotateX), neon focus glow on dark areas / soft green focus glow on light, `@media print` hides decorative layers.
- (3) /memo: when results arrive a 3D bar panel (bear / base / bull / probability-weighted, red target-price plane) is inserted above the unchanged 2D football field; bars grow in (staggered, starts when panel scrolls into view), slow yaw + mouse parallax; labels are HTML (real text, values + probabilities); panel is `role=group` with aria-label listing every value and pointing to the 2D chart; hidden when model unavailable (e.g. banks) or no WebGL. Progress checklist: glowing running/ok/warn/bad icons, sweep on running row, shimmer on the meter (no height change).
- Verification (local + live, headless Chrome swiftshader): 10 pages × 1440/390: 0 console/page errors, 0 failed requests, 0 horizontal overflow; layout-shift test (element rects with vs without fx.css/js blocked, 10 pages × 2 widths) = 0 elements moved; no-WebGL launch (`--disable-gpu --disable-3d-apis`) → no canvas, no errors, 2D chart intact; reduced-motion → static frame, no tilt/animations; 0.00% bluish pixels. Perf (software GL, so far worse than real GPUs): hero JS ≈ 0.16 ms/frame, ~13 fps rendered by SwiftShader at 1440×900 (high quality), 3D bars JS ≈ 0.16 ms/frame; JS heap 2.1 MB; script time 0.40 s over load+10 s.
- Deploy: previews of the 3 changed files (fx.css `64172ad4`, app.js `d5de6433`, fx.js `2b77206e`) each verified uid == local sha1; production `dpl_AVeY8cVZ1BxbmNkKun2i8YxKoURe` via Vercel connector with all 73 files by sha (list_deployment_files uids == local sha1; 7 lambdas); 28 public files fetched live are byte-identical to `.dist`. `scripts/deployed.json` committed (73 files).
- Live regression: AAPL quick memo pdf (7 pp) / docx / xlsx (10 sheets, 0 error cells after LibreOffice recalc) 200; JPM quick pdf (5 pp); tearsheet PDF (1 p); comps (+ `/api/comps/export` xlsx), digest NVDA 8-K, portfolio (+ xlsx), health 200; 5 OpenAPI specs valid (memo 1.1.0, others 1.0.0); `/api/memo?info=version` unchanged.
- Screenshots: samples/design/futuristic/ (hero-1440, hero-390, hero-seq-0..5 + hero-sequence-contact-sheet, hero-1440-default-softwareGL, memo-3d-{1440,390}-{0..3,final}, memo-checklist-glow-*, memo-progress*, memo-result-*-full, tilt-glare-1440, and full-page shots of all 10 pages at 1440 and 390).
- Limitations: image review done via descriptions + pixel checks; software-GL fps is not representative of real GPUs; canvases are decorative (aria-hidden) — all meaning is in HTML text labels and the existing 2D chart.

## Claude chat kit (Oct 4, 2026) — in progress
- Research (support.claude.com / claude.com/docs / modelcontextprotocol.io, read Oct 4 2026): Skills = ZIP with ONE skill folder at the zip root (folder name == `name`), SKILL.md with frontmatter name (lowercase/digits/hyphens, ≤64) + description (≤200 chars on claude.ai; spec allows 1024); needs "Code execution and file creation" on; upload at Customize > Skills > + > Create skill > Upload a skill; Free/Pro/Max/Team/Enterprise; Team/Ent can share (Share button, toggles in Organization settings). Custom connectors (remote MCP): Free (max 1) / Pro / Max / Team / Enterprise; Pro/Max add at Customize > Connectors > + Add > Add custom connector; Team/Ent: Owner adds in Organization settings > Connectors (Add > Custom > Web), members then click Connect; Streamable HTTP (HTTP+SSE legacy/deprecated); auth options include "No sign in" (authless); server is called from Anthropic's cloud (must be public); tool-result cap ≈150,000 chars, 300 s timeout. Projects: all plans (Free max 5 projects); project knowledge uses RAG automatically on paid plans; sharing (Can view/Can edit) Team/Enterprise only unless admin disables. MCP: latest final spec 2025-11-25 (2026-07-28 is a release candidate).
- Built api/mcp.js (stateless Streamable HTTP, protocol versions 2025-11-25/2025-06-18/2025-03-26/2024-11-05, 8 tools + 1 prompt); functions now 8/12. Local test with @modelcontextprotocol/sdk 1.32.0 client OK (initialize, ping, tools/list, prompts, tools/call incl. error cases).

### Claude kit step 1 - Skill built (Oct 4, 2026)
- `/workspace/claude-ai-kit/fundamental-analysis-skill/` (generated by `/workspace/claude-ai-kit/build-skill.py` from `skill-src/` + plugin sources) -> `/workspace/claude-ai-kit/fundamental-analysis-skill.zip` (~81 KB, 23 files, single root folder `fundamental-analysis-skill/` == frontmatter `name`).
- SKILL.md: 78 lines, description 191 chars (<=200), name lowercase-hyphen 26 chars, no XML tags; refs: 7 pass playbooks, standards/formulas, reconciliation, 13-section template, sample skeletons, connector-tools (+EDGAR access), output-files; scripts check_memo.py (lint tested on fixtures: PASS/FAIL logic ok), make_docx.py (tested from unzipped layout -> docx 16 tables), build_model.py (776 formulas, 0 problems).
- NOT tested: inside claude.ai (cannot).

### Claude kit step 2 - Project kit (Oct 4, 2026)
`/workspace/claude-ai-kit/project-kit/`: PROJECT-INSTRUCTIONS.md (6.2k chars), PROJECT-INSTRUCTIONS-SHORT.md (1.5k), knowledge-files/ (4 files ~70 KB), PROJECT-SETUP.md (setup, Team sharing, 7 test prompts, uncertainties on Free-plan instructions and size limits).

### Claude kit - deploy, live tests, docs (Oct 4, 2026) - DONE
- Production `dpl_3PHTqFy5PKMoqyuN6Jj6GbjF4HtR` via Vercel connector: all 98 files referenced by sha1 (the API rejects the deployment with `missing_files` if any sha was not uploaded identically; it did so once for `03-memo-template.md` - an inline copy error of mine, `<link>` typed as `<…>` in one cell - re-uploaded, then accepted). Lambdas: 8 of 12 (`comps digest feedback health mcp memo portfolio tearsheet`). `scripts/deployed.json` updated.
- Live: 52/52 public files fetched from analyst-tools.vercel.app are byte-identical to `.dist`. All 11 pages 200; `/api/memo?info=version` 0.3.0 unchanged; AAPL quick pdf (7 pp) / docx (69 paragraphs, 9 tables) / xlsx (10 sheets); tearsheet PDF (1 p); comps xlsx; comps, digest NVDA 8-K, portfolio, openapi 200.
- MCP live test (`/tmp/mcptest/client.mjs`, `@modelcontextprotocol/sdk` 1.32.0, Streamable HTTP, negotiated 2025-11-25): initialize, ping, tools/list (8), prompts, get_prompt, get_download_link, invalid-ticker error (isError true), unknown tool (-32602), get_tearsheet 1.0 s, get_comps 4.7 s, digest_filing 1.0 s, review_portfolio 0.9 s, get_analyst_module(valuation) 8.7 s, generate_memo 8.2 s (verification 49 verified / 57 sourced / 5 unverified), digest_transcript. Raw HTTP: GET 405, OPTIONS 204 + CORS, notification 202, batch, unsupported version falls back to latest, bad MCP-Protocol-Version header 400, bad JSON -32700, unknown method -32601.
- /claude page live in headless Chrome: zip button builds `fundamental-analysis-skill.zip` (117 KB uncompressed, 20 files) identical file-for-file to `/workspace/claude-ai-kit/fundamental-analysis-skill.zip`; playbooks download works; 0 console errors.
- Docs: README.md, docs.html (MCP section + changelog), plugin README (`/workspace/fundamental-analysis/README.md`, plugin zip rebuilt), `/workspace/claude-ai-kit/SETUP.md`.
- NOT tested: anything inside claude.ai (skill upload/trigger, project, adding the connector, memo quality in chat).
