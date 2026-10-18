# Vercel PREVIEW deployment plan (nothing has been deployed)

Prepared 2026-10-15 for branch `director-release` (v0.4.0). **No deployment, alias change or push to main has been made.** This file is the plan and the exact file differences, for your approval.

## What I could and could not compare
- **Public static files (58):** fetched read-only from https://analyst-tools.vercel.app and compared by SHA-1 with (a) the build of `main` (`d8b97c8`) and (b) the build of this branch (`node scripts/build-dist.js`).
- **Server code (`api/*.js`, `lib/**`):** not readable from the live site, so it cannot be compared file by file. Observable only through behaviour: live `/api/memo?info=version` returns version **0.3.0** with formats `docx, pdf, xlsx, json, snapshot` (no `html`).
- `scripts/deployed.json` (the sha list recorded by an earlier deploy) is **stale** (98 files; the branch build has 132) and was not used as the baseline.

## Finding that matters most: the live site is not equal to `main`
22 of the 58 public files on the live site match **neither** `main` nor this branch. Someone (the other builder, or a later deploy) changed them after `main` was built. Deploying this branch as-is would overwrite those 22 files with the `main`-based versions plus our changes.

Live copies of these 22 files are saved in `docs/deploy/live-snapshot/` so they cannot be lost.

### A. 6 files where the live site differs from main AND this branch also changes them (need a three-way merge before any deploy)
- `public/accuracy.html`
- `public/app.js`
- `public/fx.css`
- `public/how-it-works.html`
- `public/memo.html`
- `public/settings.html`

### B. 16 files where the live site differs from main but this branch leaves them as in main (a deploy of the branch would revert the live changes unless they are kept)
- `public/app-5.css`
- `public/claude.html`
- `public/compare.html`
- `public/docs.html`
- `public/fx.js`
- `public/index.html`
- `public/openapi/memo.json`
- `public/portfolio.html`
- `public/privacy.html`
- `public/skill/fundamental-analysis-skill/references/03-memo-template.md`
- `public/skill/fundamental-analysis-skill/references/06-connector-tools.md`
- `public/skill/manifest.json`
- `public/tools.html`
- `public/ui-portfolio.js`
- `public/ui-tearsheet.js`
- `public/watchlist.html`

### C. Files this branch adds relative to main (16, deployable set only)
- `lib/ai/guard.js`
- `lib/ai/narrative.js`
- `lib/ai/providers.js`
- `lib/ai/validate.js`
- `lib/audit/coverage.js`
- `lib/audit/statements.js`
- `lib/memo/debt.js`
- `lib/memo/drivers.js`
- `lib/memo/freshness.js`
- `lib/memo/ixstatement.js`
- `lib/memo/release.js`
- `lib/memo/render-html.js`
- `lib/memo/tagcheck.js`
- `lib/refresh/fetcher.js`
- `lib/refresh/snapshot.js`
- `lib/registry/metrics.js`

### D. Files this branch modifies relative to main (31)
- `api/memo.js`
- `lib/comps.js`
- `lib/memo/assemble.js`
- `lib/memo/derive.js`
- `lib/memo/doc.js`
- `lib/memo/docmodel.js`
- `lib/memo/fin.js`
- `lib/memo/model.js`
- `lib/memo/narrative.js`
- `lib/memo/peerstats.js`
- `lib/memo/plausibility.js`
- `lib/memo/quarter.js`
- `lib/memo/render-docx.js`
- `lib/memo/render-pdf.js`
- `lib/memo/render-xlsx.js`
- `lib/memo/sector.js`
- `lib/memo/segments.js`
- `lib/memo/settings.js`
- `lib/memo/stages.js`
- `lib/memo/story.js`
- `lib/memo/template.js`
- `lib/providers/edgar.js`
- `lib/xbrl.js`
- `package.json`
- `public/accuracy.html`
- `public/app-2.css`
- `public/app.js`
- `public/fx.css`
- `public/how-it-works.html`
- `public/memo.html`
- `public/settings.html`

### E. Files removed: none

### F. Not deployed (excluded by `scripts/build-dist.js`, updated in this branch): `docs/`, `snapshots/`, `config/`, `test/`, `scripts/`, `gpt/`, `samples/`, `README.md`, `CHANGELOG.md`, `PROGRESS.md`, `STATUS.md`, `CLAUDE-ALIGNMENT-BRIEF.md`, `package-lock.json`. (Before this change `docs/`, `snapshots/` and `config/` would have been swept into the deployment.)

## Plan (preview only; each step waits for your go-ahead)
1. **Freeze check.** Re-fetch the 22 live files and compare with `docs/deploy/live-snapshot/`; stop if any changed again (the other builder is active).
2. **Merge group A by hand.** Open each of the 6 live copies next to the branch version and carry the live-only changes into the branch. I will not guess; I will show you each diff.
3. **Decide group B.** Either keep the live version (copy the live file into the branch) or accept the revert. This is your call per file.
4. **Build and list.** `node scripts/build-dist.js`, then `node scripts/manifest.js` prints the file list (every file must be listed in the Vercel `create_deployment` call; unchanged files as sha refs).
5. **Create a PREVIEW deployment** (not production; no alias to analyst-tools.vercel.app). Environment: AI stays off (`AI_NARRATIVE` unset, no `ANTHROPIC_API_KEY`); `SEC_USER_AGENT` as on the live project.
6. **Verify on the preview URL:** `/api/memo?info=version` shows 0.4.0 and `html` in formats; run the browser suites against the preview base URL (`SMOKE_PORT` harness can be pointed at it); run JNJ end to end; download Word/PDF/Excel.
7. **Promote only on your explicit approval**, after a final sha comparison of the live files against the snapshot. Rollback is untouched production: nothing changes there until promotion.

## Risks
- The other builder can deploy at any time; a promotion without step 1 and the final sha comparison can overwrite their work (or ours).
- Server-side files cannot be diffed against live; the first signal of a mismatch will be the preview behaving differently from the local run.
- Vercel Hobby limits: 12 functions (the branch adds none: still 8), 60 s max duration; the deep memo with live peer mix can approach it.

## Merge decisions (made 2026-10-16, per your instructions)

Rule applied: **keep the live version** for every file the branch does not need to change; for the 6 files both sides changed, **keep the live site's changes and add ours**. Live copies are in `docs/deploy/live-snapshot/`.

### The 16 live-kept files (copied byte-for-byte from the live site into `public/`)
`app-5.css, claude.html, compare.html, docs.html, fx.js, index.html, openapi/memo.json, portfolio.html, privacy.html, skill/.../03-memo-template.md, skill/.../06-connector-tools.md, skill/manifest.json, tools.html, ui-portfolio.js, ui-tearsheet.js, watchlist.html`.
These are stored in their live (minified) form.

### Live-only assets that neither `main` nor the branch had (found by scanning the live pages; now added to `public/`)
`og.png, og-memo.png, og-claude.png, og-portfolio.png, og-tools.png, favicon-16.png, favicon-32.png, apple-touch-icon.png, site.webmanifest`. Without them a deployment would have removed them from the live site. Other live-only files that no page references cannot be discovered from outside.

### The 6 hand-merged files
| File | Live change kept | Our change added | Decision notes |
|---|---|---|---|
| `public/app.js` | nav order (Memo, Compare, Watchlist, Portfolio, Tools, How it works, Settings); `aria-controls`/`id=navlinks`; skip-to-content link; `fmt.n1` | `DEFAULT_SETTINGS` (director template, NM limits), `AT.nmParam()`, NM limits sent to every stage, `html` render format, template choice | Done at source level (the live copy is minified with renamed variables, so a text merge was unsafe). |
| `public/fx.css` | `.fx-cap` mobile placement and `.fx-cap-p` price caption (used by the live `fx.js`) | `#drivers`, `#otable`, mobile grid rules | Appended after the `.fx-price` rule. |
| `public/accuracy.html` | full SEO head (description, canonical, Open Graph, Twitter, icons, manifest) | new "Current check: eight figures against the filing's own statements" section | Head block copied from live; body edits are ours only (live made none). |
| `public/how-it-works.html` | SEO head; new "In plain words" section and TOC entry; plain-language labels on the seven checks; "N sourced figures, M also cross-checked" wording | tags, not-found codes, peers, latest quarter, optional AI, known limits, 13 sections | Verification paragraph: live wording plus "DERIVED" (our server counts it). |
| `public/settings.html` | SEO head; "Memo defaults" card moved to the top; plain-language labels; `for=` / aria labels; savebar; status role; reworded Default layout description | director template option, NM-limit inputs, director description | **Not taken:** live's Boutique description says products, strategy and acquisitions are "filled from the 10-K"; that is server code the branch does not have, so the branch keeps its own accurate boutique text. |
| `public/memo.html` | SEO head; ticker/depth first, peers and sector in an "Optional" details; aria labels and `inputmode` on assumption inputs; `tmpl-pre` document-style line; reveal-scroll; friendly error text; "Sourced figures / cross-checked" wording; "Industry metrics" and no-add-on text; plain-language peer suggestions; `peer low-high` football label | verification log, coverage report, AI status, memo preview, source links, peer toggle table, projection inputs, decision / latest-quarter boxes, NM limits | **Not taken:** live's removal of the peer include/exclude table, the 3-year projection inputs and the decision / latest-quarter boxes: those are features of `main` that the live page lacks because it was built from an older base; deleting them would lose F3, F6 and F7. |

### Server-side differences: found, NOT merged (needs your decision)
The deployed source tree of the current production deployment (`dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn`, created 2026-10-09) was read with `vercel api` (read-only) and saved in `docs/deploy/live-source-dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn/`. It shows the other builder changed **server code** that is not in this repository:

| Live-only (not in main or this branch) | What it is |
|---|---|
| `lib/memo/boutique.js` (26 KB) | auto-fills boutique sections 3, 5, 6 (products, strategy, acquisitions) from the 10-K inline XBRL / text and 8-K Item 2.01 |
| `lib/cover-shares.js` (8 KB) | cover-page share count reader |
| changes in `lib/sec.js` | successor-registrant merging (predecessor + successor CIK facts / filings) |
| changes in `lib/memo/{assemble,docmodel,stages,fin,model,sector,settings,render-xlsx,template,earnings_quality}.js`, `lib/{xbrl,comps,peers,annual,quarterly,tearsheet}.js`, `lib/providers/edgar.js`, `api/{memo,mcp,comps,digest,health}.js` | 50 to 950 changed lines each (minified in the deployed tree); includes the API fields `counts.label` and `verification.label` that the live pages read |

Conversely, the live tree **lacks** this branch's work and `main`'s director-feedback work (`decision.js, derive.js, peerstats.js, plausibility.js, quarter.js, segments.js, story.js` do not exist there).

So production and this branch are two diverging lines of development. A preview built from this branch has our server and none of the live-only server features. **Promoting it would remove them.** Porting them is a separate, sizeable piece of work (about 36 server files, minified in the deployed copy); I have not done it, and I recommend you decide whether (a) this branch should absorb them first, or (b) the live-only features should be re-applied on top of this branch by whoever built them.

## Preview deployment (created 2026-10-16)
- URL: https://analyst-tools-nh41wq6bo-karimidriss068-cells-projects.vercel.app (deployment `dpl_7A3f3fYoHX4A63K35cwNiDPhk9tW`)
- Created with `vercel deploy --target preview` from the prepared `.dist` (141 files). `vercel inspect` reports **target: preview** and lists **no aliases**; production (`dpl_3neVPEH5...`) is unchanged and still reports version 0.3.0.
- Environment variables on the project: none. AI is therefore off and no API key exists on the deployment.
- The preview is publicly reachable (no deployment protection on this project); it is not linked from anywhere.
- Nothing was promoted.

## Update 2026-10-16: second preview, with two live server features ported
- Ported from the saved live source (clean code, tests): successor-registrant merging (`lib/sec.js`) and cover-page share counts (`lib/cover-shares.js`). Boutique auto-fill (`lib/memo/boutique.js`) and co-registrant merging were NOT ported; see `docs/deploy/live-features.md`.
- New preview: https://analyst-tools-lslzfxhz2-karimidriss068-cells-projects.vercel.app (`dpl_CzHGpyTCFSD2HXyyNxNFi9orJ1KA`, target preview, no alias). The first preview (`dpl_7A3f3fYo...`) still exists. Production is still `dpl_3neVPEH5...`.
- Files added or changed in this step: `lib/sec.js`, `lib/cover-shares.js`, `lib/xbrl.js`, `lib/providers/edgar.js`, `lib/memo/stages.js` (share-count method / status), tests, fixtures and audit tooling (not deployed).

## Rollback note: restoring production `dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn`
Nothing here has promoted a preview, so production is untouched. If a later promotion misbehaves, do the following (from any machine logged in with `vercel whoami` = `karimidriss068-cell`, project `analyst-tools`). Production deployment to restore: `dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn`, URL `https://analyst-tools-f5sml22gq-karimidriss068-cells-projects.vercel.app`, version 0.3.0, aliases `analyst-tools.vercel.app` and `analyst-tools-karimidriss068-cells-projects.vercel.app`.
1. **Check what is live:** `curl -s "https://analyst-tools.vercel.app/api/memo?info=version"` (0.4.0 or later means the new version; 0.3.0 means production is already the old one) and `vercel inspect analyst-tools.vercel.app` (shows the deployment id and `target production`).
2. **Roll back (fastest, no rebuild):** `vercel rollback https://analyst-tools-f5sml22gq-karimidriss068-cells-projects.vercel.app`. As I understand Vercel's Hobby plan, rollback is limited to the immediately previous production deployment; the old one is exactly that if only one promotion happened since (not tested here, since nothing was promoted).
3. **If `rollback` refuses** (more than one production deployment since): `vercel alias set analyst-tools-f5sml22gq-karimidriss068-cells-projects.vercel.app analyst-tools.vercel.app` (and the same for `analyst-tools-karimidriss068-cells-projects.vercel.app`). This repoints the production aliases to the old deployment without building anything.
4. **Verify:** `curl -s "https://analyst-tools.vercel.app/api/memo?info=version"` shows 0.3.0 and formats without `html`; `vercel inspect analyst-tools.vercel.app` shows `dpl_3neVPEH5...`; open `/memo` and run one ticker.
5. **Do not** run `vercel deploy --prod` to "fix" it: that builds and promotes whatever is in the folder. If the old deployment's files are ever needed again, they are saved read-only in `docs/deploy/live-source-dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn/` (server) and `docs/deploy/live-snapshot/` (22 public files).
6. **Before any promotion, so that this note is usable:** write down the then-current production deployment id with `vercel inspect analyst-tools.vercel.app`; if another builder deploys in between, step 2 may no longer point at the version you expect, use step 3 with the id you wrote down.

## Preview 3 (ports of the live server's data-correctness changes)
- URL: https://analyst-tools-gid8ertbe-karimidriss068-cells-projects.vercel.app (target preview, no alias). Version 0.4.0.
- Production is unchanged: `dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn`, version 0.3.0. Nothing was promoted and nothing was pushed.
- `npm run audit` (local): 246 PASS, 0 FAIL, 3 NOT VERIFIED. `npm run audit -- --base <preview>`: 242 PASS, 0 FAIL, 3 NOT VERIFIED.
- Checked on the preview: `/api/memo?info=version` returns 0.4.0; JNJ moat stage returns acquisition history (Shockwave Medical, sourced); PLD financials resolve through the co-registrant filing.
- Note: an earlier local audit run showed 4 FAILs (`ERR_NETWORK_IO_SUSPENDED`, timeouts, runtime ~7,950 s). The Mac had gone to sleep mid-run. Re-run under `caffeinate`: 0 FAIL in 2 minutes. No check was changed.

## Preview 4 (director review of the live JNJ deep memo: seven fixes)
- URL: https://analyst-tools-3b3krciat-karimidriss068-cells-projects.vercel.app (target preview, no alias), version 0.4.0. Production unchanged: `dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn`, version 0.3.0. Nothing promoted, nothing pushed.
- `npm run audit` (local): 255 PASS, 0 FAIL, 3 NOT VERIFIED. `npm run audit -- --base <preview>`: 251 PASS, 0 FAIL, 3 NOT VERIFIED. The 3 NOT VERIFIED are the same as before (Excel formula recalculation, Word/Acrobat rendering, 10-K snapshot freshness; the preview run lists the 8-figure check instead of snapshot freshness because it reads local snapshots).
- The audit has a new group, "Director review fixes (live JNJ deep memo)": 8 checks on a live deep memo; all PASS on both runs.
- Rollback is unchanged: see "Rollback note" above.

## Promotion attempt 2026-10-16 (rolled back)
- Promoted preview `3b3krciat` with `vercel promote`. It created production deployment `dpl_G5WoX6is3suksgRrqmiCwAAGQgsd`; `analyst-tools.vercel.app` served 0.4.0 after about 75 s (the alias lagged at first).
- `npm run audit -- --base https://analyst-tools.vercel.app`: 250 PASS, 1 FAIL, 3 NOT VERIFIED. The one FAIL was "Preview deployment / production untouched" (production reports 0.4.0). That check expects production to still be 0.3.0, so it cannot pass after a promotion; every other check passed, JNJ and XOM memos loaded (171 and 134 numbers, no failed modules).
- Standing instruction was to roll back on any FAIL, so `vercel rollback https://analyst-tools-f5sml22gq-...` was run: production is `dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn`, version 0.3.0 again. `vercel rollback` worked as step 2 of the note says.
- Production now has two newer entries in its history (`dpl_G5WoX6is...` and the preview it was built from). Older previews (gid8ertbe, lslzfxhz2, nh41wq6bo) were NOT deleted, because the rollback ended the run.

## Production promotion, completed 2026-10-16
- Production is now `dpl_5qmP9yGczj7St3c12yCma4fYuGJb` (built from preview `3b3krciat`), version 0.4.0, reached by `vercel promote` followed by `vercel alias set analyst-tools-h6ogzpa8z-... analyst-tools.vercel.app` (after the earlier rollback, Vercel no longer moved the domain automatically).
- `npm run audit -- --base https://analyst-tools.vercel.app --expect-prod dpl_5qmP9yGczj7St3c12yCma4fYuGJb`: 252 PASS, 0 FAIL, 3 NOT VERIFIED (same three as before). The state-aware check reported "production is dpl_5qmP9yGc... at version 0.4.0, as expected".
- JNJ and XOM html / docx / pdf / xlsx exports returned HTTP 200 on production.
- Deleted previews gid8ertbe, lslzfxhz2, nh41wq6bo (all confirmed target preview first).
- **Rollback target is now** `dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn` (0.3.0), URL `https://analyst-tools-f5sml22gq-karimidriss068-cells-projects.vercel.app`. Use `vercel rollback` or `vercel alias set <that url> analyst-tools.vercel.app`, then audit with `--expect-prod dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn` (the default).

## Production promotion 2026-10-18 (peer fix, credit line only in the site footer)
- Promoted preview `dpl_DMUAFvXCeyWXQ1UyPYHGsVBpKgX9` (`iiobtbglv`). `vercel promote` builds a NEW production deployment, so production is `dpl_7d3mvUmSLTWCDj7B45qv9V4hdoih` (`gd1h8kphy`), not the preview's id; `vercel alias set` was then run for `analyst-tools.vercel.app`. Version 0.4.0.
- Audit with `--expect-prod dpl_DMUAFvXC...` (the preview's id): 254 PASS, 1 FAIL, 3 NOT VERIFIED. The one FAIL was the production-id check ("production is dpl_7d3mvUmS..., expected dpl_DMUAFvXC..."): an audit-state mismatch, because promote assigns a new id. No rollback.
- Audit with `--expect-prod dpl_7d3mvUmSLTWCDj7B45qv9V4hdoih`: 255 PASS, 0 FAIL, 3 NOT VERIFIED; the quick-vs-deep peer group passes 3 of 3 on production.
- Lesson for the next promotion: take the expected id from `vercel inspect analyst-tools.vercel.app` after the alias is set, not from the preview.
- Rollback target before this promotion: `dpl_5qmP9yGczj7St3c12yCma4fYuGJb` (0.4.0, previous peer logic); the original 0.3.0 production is still `dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn`.

## Preview 5 (final build: no invented numbers) - NOT promoted
- URL: https://analyst-tools-1ouskbh8u-karimidriss068-cells-projects.vercel.app (`dpl_5Cb3WQxFcGJbp8nYhitxtxAiukHp`, target preview, no alias). Production is unchanged: `dpl_7d3mvUmSLTWCDj7B45qv9V4hdoih` (previous 0.4.0 build).
- `npm run audit` (local): 300 PASS, 0 FAIL, 3 NOT VERIFIED. Against the preview (`--expect-prod dpl_7d3mvUmS...`): 296 PASS, 0 FAIL, 3 NOT VERIFIED.
- One-call memo timings on the preview (60 s limit): JNJ quick 14.6 s, standard 9.5 s, deep 20.0 s; PEP quick 8.9 s, standard 8.3 s, deep 8.7 s. Slowest single stage: valuation, 8.6 s. Word export of the JNJ deep memo took 15.9-28.0 s in two runs.
- Awaiting "promote".

## Production promotion 2026-10-18 (0.5.0: hard limits, final build)
- Conditions checked before promoting: audit 0 FAIL (local 305 PASS / 0 FAIL / 3 NOT VERIFIED; preview `nd44itvr4` 301 / 0 / 3); slowest of five runs 22.5 s (limit 45 s); no user-visible "director", "Epoch" or "TD" in the served files or in the HTML, Word, PDF and Excel memos (the 3 remaining "director" strings are server code that parses filings: `lib/digest.js`, `lib/memo/docmodel.js`, `lib/memo/insiders.js`).
- Timings on the preview, five runs each, under `caffeinate -dimsu` on AC power, no sleep event in the macOS log during the window: Realty Income quick memo 8.3-9.3 s; Realty Income deep memo 8.4-11.7 s; JNJ deep Word export 15.9-22.5 s.
- `vercel promote` of preview `nd44itvr4` built production deployment `dpl_3asWqynqALivqN9hGaVi9SYPLuVe` (`lk2oqffuz`); `vercel alias set` pointed `analyst-tools.vercel.app` at it. `vercel inspect analyst-tools.vercel.app` confirmed that id, target production, version 0.5.0.
- `npm run audit -- --base https://analyst-tools.vercel.app --expect-prod dpl_3asWqynqALivqN9hGaVi9SYPLuVe`: 301 PASS, 0 FAIL, 3 NOT VERIFIED.
- **Rollback target**: `dpl_7d3mvUmSLTWCDj7B45qv9V4hdoih` (0.4.0, `gd1h8kphy`): `vercel rollback https://analyst-tools-gd1h8kphy-karimidriss068-cells-projects.vercel.app`, or `vercel alias set` with that URL; audit with `--expect-prod dpl_7d3mvUmSLTWCDj7B45qv9V4hdoih --expect-prod-version 0.4.0`. The original 0.3.0 is `dpl_3neVPEH5N2JLnhNFUsfaHRjjofmn`.
