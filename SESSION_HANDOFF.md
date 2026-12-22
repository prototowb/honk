# Session Handoff

> Rolling handoff, replaced at the end of every session. History: `PROJECT_HISTORY.md`,
> `CHANGELOG.md`. Current state: `PROJECT_STATUS.md`.

**Session:** 2026-12-22 · **Branch:** `feature/INIT-025-honest-metrics-coverage` (from `feature/INIT-020-boot-fix`, which is from `development`) ·
**Committed:** yes; neither branch is pushed or merged. Merging the INIT-025 branch brings in both.

## This Session

The user reported that Honk "performs really badly". Two separate causes were found:

1. **Nobody sees the posts.** Median reach is 1 on both Instagram (5 followers) and Facebook
   (3 followers). That is distribution, not hooks or design, and code alone won't fix it.
2. **The software lost or doubled work.** It didn't start in Claude Code, no scheduler ran,
   concurrent saves dropped queue items, one item could be sent twice, live posts were logged as
   failed, and the performance report counted Honk's own comments.

Shipped: INIT-020 (boot), INIT-021 (SQLite core, safe sending, honest metrics), INIT-022
(autostart), INIT-023 (Threads and LinkedIn, untested live), INIT-024 (card composer).
INIT-025 (same day): the performance report now says which posts have no reading, no longer shows
unknown reach as 0 or drops readings when filtered by account, and the daily sync measures posts.

Details are in `CHANGELOG.md` → *Unreleased*, the reasoning in `PROJECT_ARCHITECTURE.md`.

## User Decisions (2026-12-22)

- Channels: **Threads and LinkedIn (personal profile)**. Instagram and Facebook keep working.
  Not Bluesky, not X.
- No video for now.
- SQLite through `node:sqlite`; Node 22.13 is the minimum.
- Autostart through the user's Startup folder, after overdue posts are held for review.

## Machine State

- Autostart is **installed** on the user's PC (Startup folder, `honk-scheduler.cmd`) and the
  scheduler is running on the real `~/.honk`. The old JSON files were imported into `honk.db`;
  originals are unchanged, with a copy in `backup-json-2026-12-22T19-19-43-960Z/`.
- It runs **from this checkout**. Checking out a branch without this work would break autostart
  and bring back code that writes the old JSON files. Merge before switching branches.

- The scheduler running now (started 2026-12-22 19:19 UTC) and open MCP sessions still use the code
  from before INIT-025. The new daily sync and report start after the next sign-in or restart.

## Verified / Not Verified

- Verified: unit (Node 24 and 22.13.0), smoke, `build:check` and `pack:smoke`; autostart; read-only sync against the real
  Instagram and Facebook accounts; import of a copy of the real data; 4 processes writing 400
  queue items and 400 assets with none lost.
- `analytics_sync` ran on the real accounts on 2026-12-22: 45 of 46 posts have a reading, median reach
  1 on both platforms, 50 in total. The remaining Instagram post predates the business account and
  never gets metrics, so the daily sync logs one error for it.
- Whether Facebook posts are public could not be checked from here: Facebook's embed page also
  refuses a post known to be public.
- `pg ticket create` prints an ID but saves nothing here and converts `PROJECT_STATUS.md` to CRLF.
  Add tickets by hand.
- **Not verified:** any Threads or LinkedIn call with a real token; any live publish through the
  new code (none was made); real uploads through the rewritten Cloudinary/imgbb uploader; macOS
  and Linux.

## NEXT

1. User checks: Meta app in Live mode? Does a Facebook post open while logged out? Instagram
   Settings → Account Status: eligible for recommendations?
2. User creates Threads and LinkedIn tokens (steps in `.env.example`), then one approved live
   post on each. After that, remove `LIVE_UNVERIFIED` from those tools and close INIT-023.
3. BETA-011 dashboard stays a stop-line. INDIV-007 stays data-gated: reach is too low to learn from.

## Conventions In Force

- **TypeScript only in `honk-server/src/`.** Compiled JS, `skills/`, `agent/SKILLS.md`, `TOOLS.md`
  and tables between `gen:tools` markers are generated: `npm run build:ts` in `honk-server`, then
  `npm run build` in the root. Check `git diff agent/mcp-config.json` afterwards.
- **State goes through `lib/db.ts`.** Read-modify-write belongs inside `tx()`. `brand.json` stays a
  flat file the user owns (INDIV-006).
- **The request that makes a post live uses `commitFetch()`**; everything else uses
  `fetchWithTimeout`. An `unknown` item is never resent automatically.
- **Account:** publishing uses `publishAccount()`, reading uses `readAccount()`.
- **Registry hooks are best-effort** and never fail a publish.
- **Tests use a temporary `HONK_DATA_DIR`.** Never start the scheduler on real data in a test.
- **Credentials** live in `~/.claude/honk.env` (`ACCOUNT__KEY` prefix). New keys go in both
  `.env.example` and `honk-server/env.example`. Test live through `run.js`, not `index.js`.
- **Always confirm post content with the user before publishing.**
- **Gates:** `npm test`, `test:smoke`, `pack:smoke` (honk-server) and `build:check` (root).
- **Git:** branch from `development`, merge `--no-ff`, `main` through PRs only. Next free ticket: INIT-026.
- Releasing: `RELEASING.md`. Descoped items live only in `PROJECT_STATUS.md`.
