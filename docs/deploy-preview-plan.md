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
