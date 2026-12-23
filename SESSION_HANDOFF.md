# Session Handoff

> Rolling handoff, replaced at the end of every session. History: `PROJECT_HISTORY.md`,
> `CHANGELOG.md`. Current state: `PROJECT_STATUS.md`.

**Session:** 2026-12-22 to 12-23 · **Branch:** `development` holds INIT-020 to 026. On 2026-12-23 the
user asked to push it and merge it into `main` by pull request (`gh pr list --state all` shows the result).

## This Session

The user reported that Honk "performs really badly". Two separate causes were found:

1. **Nobody sees the posts.** Median reach is 1 on both Instagram (5 followers) and Facebook
   (3 followers). That is distribution, not hooks or design, and code alone won't fix it.
2. **The software lost or doubled work.** Fixed in INIT-020 to 025: boot, SQLite core, autostart,
   Threads and LinkedIn (untested live), card composer, honest performance report.

INIT-026 answers the next gap: nothing was published after August, and there was no way to plan
and approve more than one post at a time. New: `idea`, `plan_overview`, `campaign` and the
`plan-content` skill. Details are in `CHANGELOG.md`, the reasoning in `PROJECT_ARCHITECTURE.md`.

## User Decisions

- Channels: **Threads and LinkedIn (personal profile)**. Instagram and Facebook keep working.
  Not Bluesky, not X.
- No video for now.
- SQLite through `node:sqlite`; Node 22.13 is the minimum.
- Autostart through the user's Startup folder, after overdue posts are held for review.
- 2026-12-23: Facebook posts were publicly visible when the user last checked. Threads and LinkedIn
  tokens: skipped for now; don't ask again until the user brings it up.
- 2026-12-23: work in bigger steps, not many small ones.

## Machine State

- Autostart is **installed** on the user's PC (Startup folder, `honk-scheduler.cmd`) and the
  scheduler is running on the real `~/.honk`. The old JSON files were imported into `honk.db`;
  originals are unchanged, with a copy in `backup-json-2026-12-22T19-19-43-960Z/`.
- It runs **from this checkout**. Checking out a branch without this work would break autostart
  and bring back code that writes the old JSON files. Develop in a separate `git worktree`, and
  merge there or on `development` itself. `git merge` does not accept `-F -`; use `-m`.
- In a worktree, `npm run build` writes that folder's path into `agent/mcp-config.json`. Revert it.
- The scheduler running now (started 2026-12-22 19:19 UTC) and open MCP sessions still use the code
  from before INIT-025. The new daily sync and report start after the next sign-in or restart.

## Verified / Not Verified

- Verified: unit (Node 24 and 22.13.0), smoke, `build:check` and `pack:smoke`; autostart; read-only sync against the real
  Instagram and Facebook accounts; import of a copy of the real data; 4 processes writing 400
  queue items and 400 assets with none lost.
- `analytics_sync` ran on the real accounts on 2026-12-22: 45 of 46 posts have a reading, median reach
  1 on both platforms, 50 in total. The remaining Instagram post predates the business account and
  never gets metrics; the daily sync retries it once a month.
- Whether Facebook posts are public could not be checked from here: Facebook's embed page also
  refuses a post known to be public.
- INIT-026 was tried end to end through the real server on a copy of the real data. The previous code
  still reads and writes a database that INIT-026 has extended. No campaign has gone live yet.
- The first CI run on Linux found story headlines leaving the safe area in fonts with deep descenders;
  fixed. Card tests depend on the machine's fonts, so run them on Linux too before merging.
- `pg ticket create` prints an ID but saves nothing here and converts `PROJECT_STATUS.md` to CRLF.
  Add tickets by hand.
- **Not verified:** any Threads or LinkedIn call with a real token; any live publish through the
  new code (none was made); real uploads through the rewritten Cloudinary/imgbb uploader; macOS
  and Linux.

## NEXT

1. First real campaign for `protocode` on Instagram and Facebook with the `plan-content` skill. It
   needs the user's own ideas first. It is also the first live publish through the new code, so check
   the first post on each platform, and one real image upload.
2. INIT-023 (Threads, LinkedIn) stays parked until the user provides tokens (steps in `.env.example`).
   After one approved live post on each, remove `LIVE_UNVERIFIED` from those tools.
3. Still open for the user: Instagram Settings → Account Status, eligible for recommendations?
4. BETA-011 dashboard stays a stop-line. INDIV-007 stays data-gated: reach is too low to learn from.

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
- **Git:** branch from `development`, merge `--no-ff`, `main` through PRs only. Next free ticket: INIT-027.
- Releasing: `RELEASING.md`. Descoped items live only in `PROJECT_STATUS.md`.
