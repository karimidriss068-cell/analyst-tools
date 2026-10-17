# Analyst Tools

<!-- AUDIT-RESULT -->
> ## Final audit result (v0.4.0, `npm run audit`, 2026-10-16, branch `director-release`)
> **Local checkout: 256 PASS, 0 FAIL, 3 NOT VERIFIED** (259 checks), report [docs/audits/release-audit.md](docs/audits/release-audit.md).
> **Production (`npm run audit -- --base https://analyst-tools.vercel.app --expect-prod dpl_5qmP9yGczj7St3c12yCma4fYuGJb`): 252 PASS, 0 FAIL, 3 NOT VERIFIED** (255 checks), report [docs/audits/release-audit-preview.md](docs/audits/release-audit-preview.md).
> The 3 NOT VERIFIED are not counted as passes: (1) Excel formula results were not recalculated (no spreadsheet engine here); (2) the Word and PDF files were validated structurally and as images, not opened in Word or Acrobat; (3) the eight-figure accuracy check reads 10-K snapshots taken on 2026-10-15 and does not re-download.
> **Deployed.** Production is `dpl_5qmP9yGczj7St3c12yCma4fYuGJb` (v0.4.0), promoted from a preview that passed this audit; the previous production `dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn` (v0.3.0) is the rollback target. Two features of the other builder's server (successor-registrant merging, cover-page share counts) plus co-registrant merging and acquisition history are ported; boutique auto-fill is not. See [docs/deploy-preview-plan.md](docs/deploy-preview-plan.md) and [docs/deploy/live-features.md](docs/deploy/live-features.md).
<!-- /AUDIT-RESULT -->

## What changed in v0.4.0 (branch `director-release`, not deployed)

A Wall Street director's review of the JNJ memo drove seven changes (F1-F7). The memo now has **13 sections**; **every number is tagged** `[F]` fact (a link to its filing), `[E]` estimate or `[O]` opinion; anything missing says `NOT FOUND [reason code]`. It adds growth drivers with contribution to growth and quoted pipeline statements, cash flow and shareholder returns, valuation with an assumption-to-outcome grid, peers with a visible "why", and a latest-quarter section (reported vs adjusted, guidance) cross-checked to the 10-Q. A verification log and a coverage report are in the memo page. Optional AI commentary exists but is **off by default** and can only restate numbers the code computed.

* Before / after for JNJ (dividends, operating profit, ROIC, R&D): [docs/before-after-jnj.md](docs/before-after-jnj.md)
* Sample memos (JNJ, JPM, XOM in Word, PDF, Excel): `docs/samples/`
* Everything that is not proven: [docs/known-limits.md](docs/known-limits.md)
* Changelog: [CHANGELOG.md](CHANGELOG.md) · AI settings: [docs/ai.md](docs/ai.md) · Preview deployment plan: [docs/deploy-preview-plan.md](docs/deploy-preview-plan.md)

### Run the audit
```bash
npm install
npm test                    # unit + integration tests, offline
npm run audit               # everything below; needs network (SEC EDGAR) and Chromium
npm run audit -- --offline  # no live calls; live checks are reported NOT VERIFIED
npm run audit -- --only gates   # tag gate + number-register checks on the frozen memos
npm run audit -- --base https://<deployment>.vercel.app   # audit a deployed copy (browser suites, error cases, F1-F7 against it)
npx playwright install chromium # once, for the browser tests
```
`npm run audit` writes `docs/audits/release-audit.md` (PASS / FAIL / NOT VERIFIED, each NOT VERIFIED with its reason), re-checks every F1-F7 row in `docs/audits/director-traceability.md` against a live JNJ memo, re-runs the eight-figure check against the 10-K statements, runs deliberate-breakage canaries, and exits 1 if anything fails.

---

Live (v0.3.0, last deployed): https://analyst-tools.vercel.app — one Vercel Hobby project, free public data only (SEC EDGAR XBRL + keyless price feed), no paid APIs. No LLM is called unless a server owner turns the optional commentary on (`docs/ai.md`).

* `/memo` one-click investment memo (Word + PDF + Excel + JSON snapshot), staged API with live module checklist, verification log
* `/watchlist` batch + quarterly update, `/compare`, `/settings` (branding, localStorage only), `/docs`, `/how-it-works`
* `/tools` original four tools (comps, digest, tear sheet, portfolio)
* `/claude` use it in regular Claude chat (claude.ai / desktop / mobile): downloadable Skill, Project kit, and the remote MCP connector

Serverless functions (8 of 12 on Hobby): `api/comps, digest, feedback, health, portfolio, tearsheet, memo, mcp`.

```
api/memo.js          single entry for the memo product (stages, assemble, diff, render)
api/mcp.js           remote MCP server for Claude chat (stateless Streamable HTTP JSON-RPC, 8 read-only tools, maps to the other APIs)
lib/memo/            stages (7 analyst modules), assemble, model (DCF), docmodel + render-pdf/docx/xlsx
lib/providers/       data-provider interface (edgar working; factset/capiq/bloomberg stubs NOT implemented)
public/skill/, claude-kit/  Claude Skill files (zip is built in the browser from manifest.json) and project-instruction text
public/              static site (app.js/app.css shared; memo, watchlist, compare, settings, docs, how-it-works)
scripts/             OpenAPI builders, deployment manifest (sha1) — see STATUS.md
test/server.js       local harness mimicking Vercel routing:  PORT=3939 node test/server.js
```

Deployment: Vercel connector `create_deployment` (the CLI is not authenticated). Every deployment must list EVERY file; verify by sha1 afterwards (`scripts/manifest.js`).

## Claude chat (no Claude Code needed)
Connector URL (no sign-in, public test deployment): `https://analyst-tools.vercel.app/api/mcp` (alias `/mcp`). Methods: `initialize` (2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05), `ping`, `tools/list`, `tools/call`, `prompts/list|get`. Tools: `generate_memo`, `get_analyst_module`, `get_comps`, `digest_filing`, `digest_transcript`, `get_tearsheet`, `review_portfolio`, `get_download_link`. Test with the official SDK: `node client.mjs https://analyst-tools.vercel.app/api/mcp full` (see STATUS.md). Setup for end users: https://analyst-tools.vercel.app/claude and `/workspace/claude-ai-kit/SETUP.md`. Tested with `@modelcontextprotocol/sdk`; NOT tested inside claude.ai itself.

Not investment advice; for educational/informational use only.

## Tests and the JNJ golden case
```bash
npm test                 # all offline tests (JNJ fixtures in test/fixtures/jnj: SEC concept JSON, FY2025 10-K inline XBRL, Q3-2026 earnings 8-K)
npm run report:jnj       # prints the director-flagged JNJ figures from the fixtures (pass an older checkout path to compare before/after)
node scripts/fetch-fixture.js <cik10> <outdir> <Tag> ...   # rebuild a fixture from SEC companyconcept
```
Derived figures (e.g. operating income for issuers that do not tag it) are labelled `DERIVED` with their formula; implausible figures are `FLAGGED` and withheld; no over/undervalued label is shown unless you set growth, WACC and terminal growth. `ANTHROPIC_API_KEY` (optional, never commit) enables AI prose that is dropped sentence-by-sentence unless it cites a filing passage or verified figure.

## Run locally

```bash
npm install
PORT=3939 node test/server.js
```

Then open http://localhost:3939 (memo at /memo, tools at /tools). Optional env vars (never commit these): `SEC_USER_AGENT`, `TIINGO_API_KEY`, `YAHOO_DISABLED`.

Deploy: Vercel Hobby project; keep secrets only in the project Environment Variables.

Not investment advice.
