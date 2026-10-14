# Analyst Tools × Claude Code — alignment brief (paste into Claude)

**Ground truth repo (Mac):** `~/Projects/Fundemental Analysis Tool/analyst-tools`  
**Live app:** https://analyst-tools.vercel.app (Hobby; no LLM in the serverless memo engine)  
**Hard rules (do not break):** never invent numbers; missing = `not found` / `not disclosed`; every figure needs source + as-of; keep verification log; no TA; no buy/sell ratings as advice; end with “Not investment advice.” Free data by default (SEC EDGAR + unofficial Yahoo); secrets only as env vars.

## What already exists (extend; don’t rebuild)

| Area | Where | Status |
|------|--------|--------|
| 7 memo stages | `lib/memo/stages.js` | filings, financials, valuation, moat, management, risks, news |
| Provider interface | `lib/providers/` | `edgar` working; factset/capiq/bloomberg **stubs only** (501) |
| Filing text + number-in-text check | `lib/memo/doc.js` | Item 1 clip, Item 1A bold headings, XBRL value ↔ filing text (`inText`) |
| Snapshot / quarterly metric diff | `lib/memo/diff.js` | Prior memo JSON vs current metrics + risk **heading** set |
| Peer pick | `lib/peers.js` + `?peers=` | SIC + size; user override via comma list |
| Forward + reverse DCF | `lib/memo/model.js` | `reverseGrowth` / `reverseMargin` / `reverseWacc`; Excel ReverseDCF sheet |
| Verification statuses | assemble + stages | VERIFIED / SOURCED / UNVERIFIED / NOT_FOUND / MODEL / ASSUMPTION |
| House branding | `lib/memo/settings.js` | disclaimer, rating labels, colors — **not** full section-order templates |

## Claude’s 7 goals → gap map

| # | Goal | Status | Gap (build this) |
|---|------|--------|------------------|
| 1 | Parsed filing text + cite passages + verify prose numbers | **PARTIAL** | Add passage objects `{accn, item, quote, start, end, url}` on citations; add **prose→XBRL** checker (numbers in narrative must match tagged facts or be flagged UNVERIFIED). Keep existing `inText` as XBRL→text. |
| 2 | Filing diff: YoY risk factors + accounting policies | **PARTIAL** | Today’s `diff.js` compares memo snapshots, not two 10-Ks. Add `lib/memo/filing-diff.js`: fetch prior FY 10-K vs current; diff Item 1A headings; extract critical accounting / significant estimates sections and highlight adds/removes. Never invent “severity” labels. |
| 3 | Earnings-quality flags with math | **MISSING** | New stage or financials submodule: e.g. CFO−NI, accruals/assets, D&A/rev, WC delta — each row shows **formula + inputs + result**. If a input is missing → `not found`, no estimate. |
| 4 | House template (section order/labels) | **PARTIAL** | Parameterize `docmodel.js` with a template JSON (13-section firm outline). Default = current memo; alternate = boutique 13-section. Skill/plugin narrative maps to same IDs. |
| 5 | Smarter, editable peer selection | **PARTIAL** | API: return candidate list + scores (SIC match, size distance, reason). UI: add/remove peers, persist in settings/localStorage, re-run valuation only. Never silently swap peers after assemble. |
| 6 | Reverse DCF | **EXISTS** | Polish: expose reverse margin/WACC in API + memo prose the same way growth is; keep PLACEHOLDER assumption labels. |
| 7 | Data-source adapter | **EXISTS (stubs)** | Don’t fake FactSet/CIQ/BBG. Optionally add `getFacts` to contract if missing; document env vars only. |

## Split of responsibility

- **analyst-tools (this repo / Vercel):** deterministic numbers, providers, stages, verification, PDF/DOCX/XLSX, MCP tools. **Source of truth for figures.**
- **fundamental-analysis skill/plugin (`~/fundamental-analysis`):** analyst workflow, prompts, 13-section narrative framing, modules (Primer, Moat, Thesis Validator, Guidance, Meeting Prep, Channel Check). Calls MCP / APIs; **must not invent numbers** when the API says `not found`.

## Recommended build order (PRs)

1. **Tests first** for number handling: never invent; round-trip VERIFIED labels; AAPL smoke for memo assemble.
2. **Passage citation type** + wire through sources / PDF footnotes (goal 1 foundation).
3. **Earnings-quality flags** with shown math (goal 3) — high demo value, pure compute.
4. **Filing YoY diff** Item 1A + accounting policy sections (goal 2).
5. **Peer candidate API + editable UI** (goal 5).
6. **House template JSON** driving `docmodel` section order (goal 4) — align IDs with the 13-section skill upgrade.
7. **Reverse DCF** surface margin/WACC in memo + MCP (goal 6 polish).
8. Leave licensed providers as stubs until real credentials exist (goal 7).

## Do not

- Rebuild the memo pipeline from scratch.
- Call an LLM inside Vercel functions for numbers.
- Estimate missing XBRL / filing fields.
- Change live production without sha1-checking every file in the Vercel deployment list.
- Commit `.env` or API keys.

## Suggested first Claude Code task

Implement `lib/memo/earnings-quality.js` + hook into `stageFinancials`, with unit tests using fixture numbers (no network). Each flag: `{ id, label, formula, inputs:[{name,value,src}], value, status }`. Then add one Verification sheet row per flag.

## 13-section house outline (target template IDs)

1 Key Takeaways · 2 Company Overview · 3 Products/Services/Tech · 4 Market/Competitive · 5 Strategy/Growth · 6 Key Acquisition History · 7 Mgmt/Governance · 8 Historical Financial Performance · 9 Operating Performance & Benchmarking · 10 Capital Structure & Liquidity · 11 Investment Thesis/Debates · 12 Valuation · 13 Recent Developments  
(Appendices: sources, reconciliation, verification — keep existing appendices.)

Map current docmodel blocks into these IDs; leave empty sections as `[ANALYST TO COMPLETE]` or `not found` gaps — never filler prose.
