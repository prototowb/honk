# Changelog

All notable changes to Honk are recorded here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the
project uses [Semantic Versioning](https://semver.org/) (minor = features, patch =
fixes, major = breaking changes). The version lives once in
`honk-server/package.json` and flows into every generated artifact via
`npm run build` — see [RELEASING.md](RELEASING.md).

## [Unreleased]

### Added — planning (INIT-026, tools 37→40, skills 17→18)
- **`campaign`:** save a set of posts as drafts in one step, read them all in full, approve them
  once. The approval counts only for the exact texts and times shown. `hold` stops what has
  not been sent, `shift` moves it by days and keeps the time of day across clock changes.
- **`plan_overview`:** what is coming up or stuck, free slots on connected platforms, open
  ideas, what was said recently, and older posts that could be told again.
- **`idea`:** keep things worth posting about until a plan needs them.
- **Repeat warnings** compare wording with the real post history, not just identical text.
- **`plan-content` skill** and `content-week` workflow. `analytics_report(post_id)` also shows
  the post's text; `queue_list` filters by campaign.

### Changed — workflows
- `product-update` suggests LinkedIn and Threads instead of X and Bluesky.

### Changed — behaviour you will notice
- **Node 22.13 or newer is required** (INIT-021). State moves from JSON files to
  `~/.honk/honk.db` (built-in SQLite). The first start imports the old files once,
  keeps the originals, and copies them to `backup-json-…`.
- **Publishing never guesses the account.** While a non-default brand is active,
  publish tools and `queue_add` need `account`. Before, the active brand's policy
  was combined with the default account's credentials.
- **Overdue posts are held.** More than 2 hours late means `missed`, not sent.
- **`queue_add` refuses** past, partial or impossible dates, and posts that would be
  refused when sent (unless `draft: true`). "Friday 9" used to become the year 2001
  and was published within a minute.
- **Fields a platform can't use are errors.** Images on X and Bluesky used to be
  dropped while Honk reported success.
- **Cards are JPEG and never cut text off.** Text that can't fit is refused.

### Added
- **LinkedIn** (personal profile): `linkedin_post` and the `post-to-linkedin` skill.
  Built from the official docs; not yet tried with a real account.
- **Threads:** `topic_tag`, carousels, link cards, replies, and automatic token renewal.
- **Facebook:** several photos per post, and link cards. **Instagram:** up to 20 slides.
- **`analytics_sync`:** followers, recent posts and fresh metrics in one call,
  including posts not made with Honk.
- **Post history:** the text of every published post is kept (before, only a hash).
- **Metrics at 24 h, 3, 7 and 28 days**, and daily follower counts, while the scheduler runs.
- **Card templates** `cover`, `stat`, `list`, `quote`, `code`, `cta`; whole carousels in
  one call (`slides`); `preview: true` shows the result without uploading.
- **Autostart** on Windows without admin rights: `npm run autostart`.
- Queue items can be viewed in full (`queue_list id`), and tools warn when no scheduler runs.

### Fixed
- **The performance report hid what it didn't know** (INIT-025). It left out posts that were
  never measured without saying so, showed unknown reach as 0, and with `account` set it
  dropped every reading taken with the default credentials. It now states how many known
  posts are covered and how old the readings are. `account: "default"` no longer
  means "all"; it equals the named account when both are the same page.
- **Posts not made through Honk were never measured** unless someone ran `analytics_sync`. The
  daily sync now reads new posts daily and older ones monthly (INIT-025).
- **Honk did not start in Claude Code** when the repo was opened as a project: the launch
  config relied on `CLAUDE_PLUGIN_ROOT`, which only exists for installed plugins (INIT-020).
- **Double posts:** two schedulers, a slow tick, or a second `queue_dispatch` could each
  send the same item. Items are now claimed atomically.
- **Live posts recorded as failed:** timeouts after sending are now `unknown`, looked up
  on the platform, and never resent on their own. An X thread that stops midway continues
  where it stopped.
- **Lost writes** when the server and the scheduler saved at the same time.
- **Performance report counted Honk's own first comment as engagement** and named a "best"
  template from posts nobody had seen.
- Facebook views were never requested; Instagram's intermittent image error (9004) is retried.
- A brand's required disclosure was skipped when its name was typed in different case.
- Error messages could show Meta tokens, while harmless text was cut out of the audit log.
- `media_upload` checks a file's content and refuses anything that isn't an image or video.
- `start.js` left scheduler processes behind when the client closed.

### Added
- **Output performance rollup** (INIT-016, tools 34→35) — `analytics_performance`
  joins stored analytics snapshots to the asset registry's template usage
  (shared platform+post_id key) so you can see which post — and which
  `media_compose` template — actually converts, ranked by an engagement score
  (numeric non-exposure metrics only; reach/views/impressions excluded).
  Grouped by platform+template, never averaged across platforms (their metric
  sets aren't the same shape). A carousel whose images disagree on template is
  flagged ambiguous rather than guessed at. Pure read-only join — no new store.
- **CTA-presence note on `content_check`** — a deterministic heuristic
  (CTA-shaped phrasing or a URL in the text) surfaced as an informational note,
  never a warning: it can't judge CTA quality, only flag likely absence, so it
  never changes the pass/warn/block verdict.

- **`swipe-file` skill** (skills 15→16) — technique research from other
  accounts/channels: extracts reusable craft patterns (hook mechanism,
  structure, format) for a brief or draft, explicitly pattern-only, never
  content. The technique-research counterpart to `research-trends`'s topic
  research. Cross-referenced from `research-trends`, `idea-input`,
  `pipeline-orchestrator`, and `content-craft`.
- **"What the algorithm rewards" sections** in all 6 `post-to-*` platform
  skills — platform-marketing mechanics (what drives reach/distribution)
  distinct from the existing copywriting-craft guidance, each carrying its own
  dated hedge since these files are read standalone at draft time.
- **Image-text coherence guidance** — new `content-craft` §6 plus an
  `output-manager` Step-1 coherence bullet and example, and a matching
  agent-judged gate in `content_check`'s checklist. Text-card copy coherence
  only for now — matching generated/curated imagery to the concept is
  explicitly deferred to a later phase (user's scope call).

### Fixed
- **`content-intelligence` skill doc corrected** — the observability section
  was still labeled "UNVERIFIED — pending live credential testing" for all of
  `analytics_*`, even though IG/FB were live-verified back in INIT-010/011.
  Only Threads remains genuinely unresolved, and it's descoped indefinitely
  (no credentials), not "pending."
- **Docs audit** — `PROJECT_SPECIFICATIONS.md`'s H0 section was still marked
  "(current)" and closed with a "decision for the user to make" sentence
  written before the 1.0 cut and never updated afterward; H1 is now marked
  current instead. Feature Inventory header counts (30→35 tools, 15→16
  skills) and category listing brought current; `workflow_list`/account
  registry/store versioning moved from "Proposed" to annotated-shipped.
  Competitive Positioning's Analytics and Asset-management rows corrected
  (read "scaffold"/"H2–H3" despite real shipped capability). INDIV-007's gate
  description fixed — analytics credentials are verified; the actual gate is
  thin history, not "unverified pending creds." `capabilities/agent/SKILLS.md`
  (the tool-trigger index) gained 11 missing tool rows — every one of the 35
  tools now appears — plus the same stale-"UNVERIFIED" fix applied to its
  Observability section.
- **`config_doctor` media providers ignored account-scoped credentials**
  (INIT-019) — the platform section of `config_doctor` has always resolved
  credentials per named account (`ACCOUNT__KEY` prefix); the media-provider
  section (Cloudinary/imgbb) never did, so a media host configured only under
  a named account was reported "missing" even though `media_upload` itself
  already resolved it correctly. `config.ts`'s media check is now
  account-aware, and reuses `media/upload.ts`'s own `CLOUDINARY_URL`
  fallback logic instead of re-deriving it, so the two can't drift apart
  again. 2 new regression tests (201 unit total).

## [1.0.0] — 2026-07-28

### Security
- **`npm audit` clean** — 5 vulnerabilities (1 high, 3 moderate, 1 low) in transitive
  deps (`fast-uri` via `ajv`, `hono` via `@modelcontextprotocol/sdk`) resolved via
  `npm audit fix` (lockfile-only bump; `@modelcontextprotocol/sdk` stays within its
  existing `^1.12.0` range in `package.json`).

### Fixed
- **Account registry cached handles rendered with a double `@`** (`instagram=@@handle`,
  INIT-015) — found via a live `account_info` call, the first live exercise of the
  registry's `recordHandle` path added in INIT-014. The adapters already prefix `@`
  onto the handle before it reaches the registry; `formatAccounts()` was prepending a
  second one. Renders verbatim now. Reconfirmed against a real live publish. 3 new
  unit tests.

### Changed
- **npm publish descoped indefinitely** (user decision) — no plan to distribute `honk`
  via the npm registry. The 1.0 release definition's "npm package public" criterion is
  rewritten: the install bar is git-clone → `npm install` → `npm install -g .` (or
  wired directly into an agent surface) + a correct README, ≤ 10 minutes cold.
- **`README.md` corrected for the SPMC→Honk rename**, which had never actually been
  swept despite prior claims otherwise — title, every path, bin names, credential
  file, skill list/count, and test counts were all still pre-rename. Only the
  generator-injected tool table was current.

### Added
- **Account registry v1** (INIT-014) — `brand-active.json`'s active-account
  pointer grows into a versioned `accounts.json` registry (own comment called
  it "the seed of a future account registry"; this is that registry). Still
  owns the active pointer (`brand.getActive`/`setActive` now delegate to it,
  with an automatic read-only seed from the legacy `brand-active.json` file so
  existing active selections carry over with no migration step), and now also
  caches each account's channel handle (id/handle/name/icon_url) fetched via
  `account_info`, so `brand_voice list` shows it without a live API round trip.
  Scope stays exactly what H1 called for — credential identity (env) × brand
  identity (`brand.json`) × channel handles — nothing else is duplicated into
  the registry. Registry keys are lowercase-normalized (matches the existing
  `accountsOverview()` join) while the active pointer preserves the exact case
  the user set, since `brand.json` and `env()` key off raw case. Tools stay 34
  (no new tool surface — `brand_voice list` and `account_info` are unchanged
  call shapes, richer output). 8 unit tests.

- **Asset registry v1 — the DAM seed** (INIT-013, tools 32→34). Every
  `media_compose` / `media_upload` output is recorded automatically in a
  versioned `assets.json` store: provider URL(s), content hash (identical bytes
  re-uploaded under a new URL dedupe onto one asset), dimensions, tags,
  rights/expiry note, and **usage per post** captured at the dispatch
  chokepoint. New tools: `asset_list` (filter by source/tag/account/template/
  expired/used, or query one asset by id/hash/URL) and `asset_update` (rights +
  tags). A rights-expired asset produces a deterministic **warning** in
  `content_check` and on the publish summary — never a block. The brand kit's
  logo/icon are registered as `brand-kit` assets when composing. All hooks are
  best-effort: the registry can never fail an upload or a live post.

### Changed
- **Descoped indefinitely (INIT-012, user decision):** Threads / TikTok / Bluesky
  live credentials and X publish verification (API tier 402). Adapters stay
  shipped and tested; the affected publish tools now carry an explicit
  **[Experimental: never verified against the live API]** flag in their
  descriptions (the 1.0 definition's "honestly flagged" arm). The items moved
  to a *Descoped* table in PROJECT_STATUS.md and no longer appear in handoffs.
- **SDLC streamline (INIT-012):** AGENTS.md's unfilled proto-gear scaffolding
  (fictional "4 Core + 2 Flex agents", placeholder git-flow/sprint blocks)
  replaced with the real **Session Model** (one Lead AI per session, the
  orient→contract→branch→build→gate→record→merge→hand-off loop, backlog-hygiene
  rule); root ARCHITECTURE.md (never-filled template) reduced to a pointer at
  PROJECT_ARCHITECTURE.md, the BUILD_CONCEPT.md convention.

### Fixed
- **Queued posts without an explicit `account:` bypassed brand policy** (INIT-006,
  closing the boundary flagged in INIT-005). The dispatch policy gate now falls
  back to the **active brand account** for the policy lookup — the same precedent
  `media_compose` set: brand identity follows the active pointer, publish
  credentials stay explicit. The fallback is surfaced as a provenance note in
  previews/dry-runs.
- **A corrupt store file could silently wipe user data.** A torn `queue.json`
  parsed as an empty queue and the next save destroyed every draft. Store writes
  are now atomic (write-tmp + rename), and corrupt user-authored stores (queue,
  brand kit) are backed up beside the store (`.corrupt-<ts>`) before falling back.
- **env.example drift healed** — the repo-root `.env.example` still documented the
  pre-flip `KEY__ACCOUNT` suffix convention and the SPMC-era header while the
  shipped `honk-server/env.example` had stale scope/provider prose. One canonical
  content in both places now.

### Added
- **`content_check` — one-call pre-publish report** (INIT-009). Runs every
  deterministic gate at once (platform rules, brand policy/disclosures, duplicate
  guard, schedule sanity) and returns a single pass/warn/block verdict plus the
  agent-judged checklist the server cannot verify. The final review step before
  queueing or publishing; the dispatch gate still enforces blocks independently.
- **Workflow library v1** (INIT-008) — named, reusable workflow starters
  (`weekly-insight`, `product-update`, `engagement-spark`) via the new
  `workflow_list` tool; each declares required inputs (brief-schema field keys),
  un-guided defaults, format suggestions, and activated capabilities. The brief
  gains a `workflow` field; guided mode leads with the pick-list. Replaces
  hand-written per-session prompts.
- **Store schema versioning** (INIT-008) — tracking stores (queue, followups,
  analytics, rate-limits) persist as `{schema_version, items}`; legacy files are
  read transparently and upgraded on next save; files from a newer version are
  read best-effort and never destroyed.
- **Outbound HTTP timeouts** (INIT-006) — every platform/API call goes through
  `fetchWithTimeout` (default 30s, `HONK_HTTP_TIMEOUT_MS` override), so a hung
  Graph call can no longer hang an MCP tool response or a scheduler tick.
- **Credential redaction at the audit boundary** — `redactSecrets` scrubs
  token-shaped material (query-string tokens, bearer/OAuth headers, JSON-embedded
  credentials) from error text before it is persisted to the audit log or surfaced
  to the agent.
- **LICENSE (MIT) + publish metadata** — `repository` / `bugs` / `homepage` in
  `package.json`; the tarball now ships a license file (previously declared MIT
  with no file — a publish blocker).
- **`PROJECT_HISTORY.md`** — narrative session history moved out of
  `PROJECT_STATUS.md`, which returns to being a lean current-state snapshot.
- **Published package was dead on arrival.** `lib/` was missing from the npm
  `files` allowlist, but `index.js` imports 13 modules from it — the tarball
  crashed at load with `ERR_MODULE_NOT_FOUND`. Latent (the name was unpublished)
  but it broke every npm/`npx` surface on first publish. Now shipped and guarded.

### Added
- **Image alt text** (ALPHA-014) on posts that carry an image — `alt_text` on
  `instagram_post` / `facebook_post` / `threads_post`, and `alt_texts[]` (one per
  slide) on Instagram carousels. Validated, previewed in `dry_run`, and flows
  through the queue. **IG verified live** (`/media` `alt_text`). **FB
  (`alt_text_custom`) and Threads (container `alt_text`) are UNVERIFIED** — FB did
  not read back off the photo in live testing; Threads has no credentials yet.
- **First comment** (ALPHA-015) on Instagram and Facebook — `first_comment` posts a
  comment (e.g. hashtags or a link kept out of the caption) right after publishing.
  **Best-effort by design** — and **verified live:** it runs *after* the publish is
  confirmed and audited, so a comment failure never marks the live post failed or
  blinds `duplicate_check` (the outcome is folded into the summary). IG verified
  end-to-end; the FB path is correct but needs the **`pages_manage_engagement`**
  scope (IG needs **`instagram_manage_comments`**). See `.env.example` for scopes.
- **Optional guided pipeline intake.** A `brief_schema` tool exposes the per-run
  content-brief field spec (angle, goal, platforms, schedule, references,
  constraints) — the single source for chat-guided intake and a future web-UI form
  — annotating which fields the brand kit pre-fills. `idea-input` / `research-trends`
  gain an opt-in "guided mode" that walks it one field at a time instead of asking
  for everything in one command; the default one-shot flow is unchanged. Tools 28 → 29.
- **`spmc-start` bin** — launches the MCP server **and** the scheduler daemon, so
  npm-installed users get scheduled-post auto-dispatch and the ~24h auto-analytics
  follow-up. The `spmc` bin stays MCP-only.
- **Package-smoke gate** (`honk-server/test/pack-smoke.mjs`, `npm run pack:smoke`)
  — packs, installs, and boots the tarball; a `files`-array omission now fails CI
  and `prepublishOnly` instead of reaching a user's install.
- **`prepublishOnly` publish guard** — `test` + `build:check` + `pack:smoke` must
  pass before `npm publish`.
- **CHANGELOG + `npm version` flow** — bumping the version regenerates and stages
  every version-stamped artifact.

### Changed
- **`hermes/` → `agent/`.** The bring-your-own-agent integration pack is now a
  generic surface (Hermes is the reference instance); OpenClaw/generic clients are
  pointed at the same briefing. **Action:** update any external agent config that
  references `hermes/*` to `agent/*`.
- **CI gates `development` + `feature/**`** (was `main`-only), so integration-branch
  merges — which land by direct push, no PR — run the full gate.
- **Dev environment.** Repo is a real npm workspace (root `npm install` bootstraps
  the server); test discovery is shell-independent (Node globs the pattern);
  runtime floor set honestly to Node ≥20.9 (`sharp`), with Node ≥21 required only
  for the test toolchain.

## [0.3.0-alpha] — 2026-06-19

### Added
- Content-intelligence foundations (Sprint Alpha-2): `brand_voice` profiles,
  `link_tag` UTM tagging, drafts (`queue_add(draft:true)`), `duplicate_check`
  repost guard, `best_time` posting windows, and auto-fetch analytics ~24h after
  publish.
- Media: `square-tall` (4:5) template + `logo_url` corner stamp; IG carousel
  publishing; `account_info`; `square-news` template.
- Foundational prompt overhaul across the 6 platform skills + pipeline skills.

### Changed
- FB analytics metric set corrected to live-valid; imgbb-primary/Cloudinary-fallback
  media selection with `CLOUDINARY_URL` one-liner parsing.
- First live end-to-end publish verified (IG carousel + FB page post).

## [0.2.0-alpha] — 2026-06-16

### Added
- **Single-origin build system** (`build/generate.mjs`): every distribution
  artifact (skills, MCP configs, tool tables, plugin manifest) is generated from
  one origin and verified by `build:check` in CI + an opt-in pre-commit hook.

## [0.1.0-alpha] — 2026-06-14

### Added
- MVP MCP server: 6 platform adapters (X, Instagram, TikTok, Facebook, Threads,
  Bluesky), file-backed content queue, scheduling daemon, media pipeline.
- Packaging across surfaces: npm package, Claude Code plugin, Claude Desktop
  config, and the agent (then "Hermes") briefing pack.

[Unreleased]: https://github.com/prototowb/honk/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/prototowb/honk/releases/tag/v1.0.0

<!-- 0.1.0-alpha/0.2.0-alpha/0.3.0-alpha were never actually tagged (hand-edited
     version bumps, not the npm-version release flow) -- v1.0.0 is this project's
     first real git tag, so there are no working release links before it. -->
