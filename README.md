# Analyst Tools

Live: https://analyst-tools.vercel.app — one Vercel Hobby project, free public data only (SEC EDGAR XBRL + keyless price feed), no paid APIs, **no LLM**.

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
