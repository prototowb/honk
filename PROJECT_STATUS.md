# PROJECT STATUS — Honk

> Single source of truth for project state.

## Current State

```yaml
project_phase: "Post-1.0 (H1 entry criteria met — see PROJECT_SPECIFICATIONS Horizon Roadmap)"
project_name: "Honk"
framework: "MCP server + Claude skills"
project_type: "AI-native social publishing plugin"
initialization_date: "2026-06-10"
current_sprint: "None active"
version: "1.0.0"
```

## Sprint Beta-Prep — Complete (non-UI capabilities)

Goal: Expand capabilities toward a versatile, near-beta state — content
intelligence, safety/observability, and a real test suite — without starting
any UI work. Branch: `feature/BETA-001-capability-expansion`.

Outcome: tool surface 15 → 23, all new tools credential-free and verified by
37 unit tests + a 12-check MCP smoke test. Live credential testing remains
deferred by decision; live-path adapters (publishing, analytics) are unchanged
or only additively extended.

## Sprint Alpha-2 — Content Foundations (in progress)

Goal: close out the remaining Phase-1/Alpha capability work and add the
content-intelligence foundations a versatile, pre-Beta tool needs — **before**
any UI/Beta work. Research-driven (competitor scan: Buffer / Hootsuite / Publer /
Jasper, June 2026): **brand-voice profiles** are the top AI differentiator, with
**first-comment**, **best-time-to-post**, **alt-text**, and **link/UTM**
attribution as table-stakes pro features. A parallel pass **strengthens the
agent prompts** (skills + persona), which are still PoC-thin.
Branch: `feature/ALPHA-009-content-foundations`.

## Active Tickets

**INIT-023** (Threads + LinkedIn) waits for the user's tokens. Everything else from the
2026-12-22 rework (INIT-020 to INIT-025) is done and in *Completed*.

**Why the rework (2026-12-22).** The user reported that Honk "performs really badly". Live
numbers: the median post reaches 1 account (21 Instagram and 24 Facebook posts, 50 reach in
total), and the two accounts have 5 and 3 followers. All 7 "comments" Honk had counted were
its own.
Nothing was published after August, and no scheduler was running. So the problem is
distribution first, then content without a point of view of its own; hooks, templates and
posting times can't be judged on such numbers. User decisions that day: Threads and LinkedIn,
no video for now, SQLite, autostart after the safety fixes.

<details><summary>Earlier sessions</summary>

**2026-07-29 session:** researched what closes the H1 gap between "v1.0.0 is
cut" and "output actually converts" — found the bottleneck wasn't accrued
analytics history (the documented data-gate on INDIV-007/A-B-variants/content
recycling), it was that no code joined the stores that already existed. Shipped
**INIT-016** (see *Completed*) to close that: a real analytics performance
rollup, template↔post attribution via the asset registry, and a CTA-presence
note on `content_check`. Also manually drained the 11-job analytics follow-up
backlog (stalled since 2026-07-06 — the scheduler wasn't running continuously)
and started the scheduler for this machine session; a permanent Windows
Scheduled Task hit `Access is denied` on this account/session — a launcher
script + the exact command are left for the user to register it themselves.
User then reframed "conversion efficiency and output UX" with a second angle —
known platform-marketing technique, copy/image quality, and learning technique
from other channels — scoping imagery-generation to a later phase, text-card
coherence now. Shipped **INIT-017** (see *Completed*). Closing it surfaced two
stale docs (`agent/SKILLS.md` missing tool rows, `PROJECT_SPECIFICATIONS.md`'s
stale counts) — user asked for a full audit rather than a quick patch, which
found more than those two (stale pre-1.0-cut framing, two wrong Competitive
Positioning rows, an outdated INDIV-007 gate description). Shipped **INIT-018**
(see *Completed*). H1 (delegation + first UI) remains open past all three —
see `SESSION_HANDOFF.md` → NEXT.

</details>

## Completed Tickets

| ID | Title | Status |
|----|-------|--------|
| INIT-001 | ProtoGear Agent Framework integrated | ✅ Done |
| MVP-001 | MCP server (`honk-server`) with all 6 platforms + queue tools | ✅ Done |
| MVP-002 | Platform adapters: X, Instagram, TikTok, Facebook, Threads, Bluesky | ✅ Done |
| MVP-003 | File-backed content queue (queue_add/list/update/remove/dispatch) | ✅ Done |
| MVP-004 | Claude Code skills for all platforms + queue management | ✅ Done |
| MVP-005 | `.env.example` with all credentials documented | ✅ Done |
| MVP-006 | `claude_desktop_config.json` — drop-in Claude Desktop App config | ✅ Done |
| MVP-007 | `PROJECT_ARCHITECTURE.md` extracted from specifications | ✅ Done |
| MVP-008 | Server smoke test: 15 tools listed, queue add/list verified | ✅ Done |
| ALPHA-001 | Multi-account support (`__ACCOUNTNAME` credential suffix) | ✅ Done |
| ALPHA-002 | Scheduling daemon (`scheduler/`) — polls queue every 60s | ✅ Done |
| ALPHA-002b | `start.js` — combined launcher: MCP server + scheduler child | ✅ Done |
| ALPHA-003 | Media pipeline: `media_compose` + `media_upload`, 3 templates, Cloudinary + imgbb | ✅ Done |
| ALPHA-004 | Hermes skill pack (`hermes/CONTEXT.md`, `SKILLS.md`, `persona.md`, `mcp-config.json`) | ✅ Done |
| ALPHA-005b | npm packaging: `bin: spmc`, shebang, `files` array, version `0.1.0-alpha.1` | ✅ Done |
| ALPHA-005c | Claude Code plugin: `.mcp.json` with `${CLAUDE_PLUGIN_ROOT}`, `.claude-plugin/plugin.json` updated | ✅ Done |
| ALPHA-005d | `claude_desktop_config.json` updated: `npx spmc`, removed broken `${VAR}` env block | ✅ Done |
| ALPHA-005e | `README.md` — full setup guide for all agent surfaces | ✅ Done |
| ALPHA-005f | `.gitignore` finalized | ✅ Done |
| BETA-001 | Unify publish dispatcher (`lib/dispatch.js`); fix scheduler dropping `account` on scheduled multi-account posts | ✅ Done |
| BETA-002 | `lib/specs.js` + `content_validate`: platform rules engine (limits, required fields, media, grapheme-aware) | ✅ Done |
| BETA-003 | `dry_run` on all publish tools + `queue_dispatch` — validate & preview without sending | ✅ Done |
| BETA-004 | Audit log (`lib/audit.js`) + `audit_log` tool — append-only record of every publish/failure/dry-run | ✅ Done |
| BETA-005 | `content_adapt` — deterministic cross-platform fitting (auto X thread-split, grapheme truncation) | ✅ Done |
| BETA-006 | `config_doctor` — report configured platforms/accounts by env presence (no secret values) | ✅ Done |
| BETA-007 | `scheduled_at` ISO normalization + `schedule_check` — naive timestamp accepted as server-local but warned (avoids wrong-instant bug under hosting) | ✅ Done |
| BETA-008 | Rate-limit tracking (`rate_limits`) + analytics ingestion scaffold (`analytics_fetch`/`analytics_report`, IG/FB/Threads) — **unverified pending live creds** | ✅ Done |
| BETA-009 | Test suite: 37 `node:test` unit tests + MCP smoke test; `npm test` / `npm run test:smoke` | ✅ Done |
| BUILD-001 | Single-origin build system: `build/generate.mjs` emits 21 artifacts from one origin (`lib/{tools,specs,config}.js` + `capabilities/` prose) via a `{{limit\|unit\|tool}}` resolver; `build:check` enforced by CI + pre-commit hook; merged to `main`, `v0.2.0-alpha` | ✅ Done |
| BETA-010 | Live credential testing (Meta): published a real 6-slide Instagram carousel + a Facebook Page post end-to-end through the spine. Verified live: IG publish, FB publish, IG analytics, audit log, rate-limit tracking, `account_info` read. Surfaced + resolved: expired FB token, invalid imgbb key, unparsed Cloudinary one-liner. Bluesky/Threads/TikTok creds still empty; X is credit-blocked (402) | ✅ Done |
| BETA-012 | IG carousel publishing (`image_urls[]`, multi-container Graph flow) · `account_info` read tool (IG/FB profile) · `square-news` branded template (handle + circular-icon footer, body word-wrap) · `compose` empty-value→default fix · FB analytics metric set corrected to live-valid (`post_impressions*` deprecated) · imgbb-primary/Cloudinary-fallback selection + `CLOUDINARY_URL` one-liner parsing | ✅ Done |
| ALPHA-008 | Auto-fetch analytics ~24h after publish — `lib/followups.js` store + `publishAudited` chokepoint schedules a deferred metrics job (captures `result.raw` id; covers direct/queue/scheduler uniformly; survives the short-lived `run.js` process), drained by the scheduler tick with back-off/drop on failure. 5 unit tests | ✅ Done |
| ALPHA-009 | Brand voice profile + `brand_voice` get/set/clear tool — `lib/brand.js` per-account store (deep-merge); persistent brand kit (tone, audience, hashtag sets, emoji/banned-words policy, CTA library, UTM defaults). Credential-free. Tools 24→25. 6 unit + 3 smoke checks | ✅ Done |
| ALPHA-010 | Foundational prompt revision — all 6 platform skills deepened (platform-native "Craft" + weak→strong example + error→action + brand-voice ref); `content-intelligence` documents `brand_voice` + auto-analytics; Hermes `persona.md` consults the brand kit; `output-manager` **rebuilt** generic + on-architecture (drops the protocode Pillow logo / Canva refs → `media_compose` templates + graphic-design principles); `idea-input`/`research-trends`/`pipeline-orchestrator` rewritten generic + delegating (orchestrator points to platform skills instead of restating specs; alt-text refs dropped, primary-source citation kept). Identity deferred to the brand kit | ✅ Done |
| ALPHA-013 | Link/UTM tagging — `lib/links.js` `tagUrl` (URL-based, preserves query+fragment) + `link_tag` tool; merges brand-kit `links.utm_defaults` under overrides, substitutes `{platform}`. Tools 25→26. 4 unit + 1 smoke check | ✅ Done |
| ALPHA-011 | Drafts — `queue_add(draft:true)` saves status `draft` (held for review, never auto-dispatched); `queue_list status:draft`; promote via `queue_update`→pending or `queue_dispatch`. `manage-queue` skill documents the flow. 2 smoke checks | ✅ Done |
| ALPHA-012 | Duplicate/repost guard — `lib/audit.js recentDuplicate` + `duplicate_check` tool (content hash vs successful publishes, default 7d window); wired into the Hermes pre-publish checklist + content-intelligence skill. Tools 26→27. 1 unit + 1 smoke | ✅ Done |
| ALPHA-020 | `media_compose` **`square-tall`** template (1080×1350) — Instagram's highest-reach 4:5 feed ratio. Templates 4→5. 1 unit | ✅ Done |
| ALPHA-021 | `media_compose` **`logo_url`** corner-stamp on any template (~12% width, bottom-right). `compose.js` split into `render()` (offline-testable PNG buffer) + `compose()` (render+upload). 2 unit (incl. data-URL logo composite) | ✅ Done |
| ALPHA-019 | **Best-time-to-post** — `lib/besttime.js` + `best_time` tool (ranked posting windows per platform, audience-local, with rationale). Research-backed baseline now, with an `observedWindows` seam for own-history refinement once analytics accrue; dispatcher captures `post_id` on the `published` audit entry so the future join needs no summary-parsing. Credential-free, touches no adapter. Tools 27→28. 5 unit + 2 smoke | ✅ Done |
| INDIV-001 | **Visual identity in the brand kit + media-design overhaul** — all 5 `media_compose` templates rebuilt on one editorial design system (layered surface, hero headline, accent chrome) driven by per-template `layout` metrics + luminance-derived legibility; protocode palette restored as defaults; story safe-zones. `visual` block on `emptyProfile()`; `media_compose` defaults every visual field from the kit (`resolveVisualVars` arg▸kit▸default; pure `resolvePalette` with the default-bg regression fixed). Tools required `template` → optional (kit `default_template`). 93 unit (+visual/palette) + smoke | ✅ Done |
| INDIV-002 | **`brand_schema` + guided `brand-setup`** — `lib/brand-schema.js` field spec (mirrors `brief_schema`) + `brand_schema` tool; `brand-setup` skill walks voice + visual identity one field at a time, skipping what's set; first-run offer wired into orchestrator/idea-input/output-manager. Kit is user-owned + portable (folder-copy). Tools 29→30, skills 13→14 | ✅ Done |
| INDIV-003 | **Per-platform voice tailoring** — `brand.resolveVoice(profile, platform)` + `PLATFORM_OVERRIDE_FIELDS` (single source) merge the kit's `platforms` deltas over the base voice (tone/register/emoji_policy/audience/hashtags/cta); **replace** semantics matching the deep-merge contract; null-safe + provenance (`overridden[]`). `brand_voice(action:"get", platform:…)` returns the effective voice; the 6 platform skills consult it when drafting; `content-intelligence`/`brand-setup` document the deltas. Tools stay 30 (overloaded `get`). 100 unit + 28-check smoke | ✅ Done |
| INDIV-004 | **Content policies / guardrails** — `policy` block (banned_topics, disclosures.always/sponsored, auto_publish) + pure `checkPolicy()` merged into the validate path (`validateWithPolicy` loads it via `brand.getOrEmpty`, validate stays disk-free). always→warn, sponsored→error (per-call `sponsored` flag on the 7 publish tools + `content_validate`), banned_topics→drafting note; disclosures matched on **word boundaries** (not substrings); echoed in dry-run/validate. auto_publish agent-guided (no dispatch gate). Direct publish hard-blocks; queue advisory (dispatch doesn't re-validate — deferred). Tools stay 30. 110 unit + 33-check smoke | ✅ Done |
| INDIV-005 | **Audience segments** — `audiences{}` second tailoring axis; override list generalized to `OVERRIDE_FIELDS` (`PLATFORM_OVERRIDE_FIELDS` alias + `SEGMENT_OVERRIDE_FIELDS` = minus `audience`). `resolveVoice(profile,{platform,audience})` layers **base ▸ audience ▸ platform** (platform wins; replace semantics; per-field `sources` provenance); selecting a segment sets the effective audience to its name; **unknown name flagged, not silently applied**. `brand_voice(get, platform?, audience?)`; `brief.js` `audience_delta`→single `audience` field. Tools stay 30. 117 unit + 36-check smoke | ✅ Done |
| INDIV-006 | **Multi-brand management** — `brand_voice` `action:"list"` (unions brand profiles + credentialed accounts via `config.accountsOverview()`, lowercase-normalized, active marked) / `"use"` (active pointer) / `"clone"` (+`to`, deep-copy, refuses clobber). **Active pointer** chosen over agent-carried (UI groundwork), stored in its own `brand-active.json` (registry seed, brand.json stays flat). Reads (get/brand_schema) default to active + echo; **writes/publishing/compose stay explicit** (pointer never redirects a post). Tools stay 30. 121 unit + 41-check smoke | ✅ Done |
| INIT-003 | **Content quality fundamentals** — new brand-agnostic `content-craft` skill (engagement philosophy, hook→context→payoff→CTA layered copy, accessible source attribution — distinct from primary-source *verification*, hashtag intent, carousel arc); auto-discovered + **explicitly invoked** by the 6 platform skills + `pipeline-orchestrator` + `output-manager` so it loads (not an orphan). Persona checklist gains two **non-skippable** gates (real structure + followable sourcing). Guided mode reframed buried-opt-in → **offered up front** (idea-input/research-trends). Prose-only; tools stay 30, skills **14→15**. 121 unit + 41-check smoke + build:check + pack:smoke green | ✅ Done |
| INIT-005 | **Dispatch-time policy gate** — closes the INDIV-004 deferral: `queue_dispatch` + the scheduler called `publishAudited` directly, so a sponsored post could dispatch without its required disclosure (hard block existed only on the direct path; the unattended scheduler has no agent to catch it). `validateWithPolicy` extracted to shared `lib/policy-gate.ts` and enforced **inside `publishAudited`** — the single chokepoint every publish path uses; a failure throws **before** `publish()` (no network call), the existing catch records a `failed` audit entry, and the caller marks the queue item failed (no silent publish, no silent drop). `sponsored` now **persisted on the queue item** (optional `QueueItem.sponsored`, threaded through `queue.add` + `queue_add` tool; pre-existing items = not sponsored, no migration). Tools stay 30. 127 unit (+6) + 43-check smoke (+2) + build:check + pack:smoke green. ⚠️ Known boundary (backlog): the gate loads policy via `brand.getOrEmpty(account)` with **no active-account fallback** — a post queued without an explicit `account:` gets no policy enforcement (consistent with the direct path + "publishing is always explicit about account", so not a regression) | ✅ Done |
| INIT-006 | **Production-release hardening** — (1) policy-gate active-account fallback closes the INIT-005 boundary: a post queued without `account:` now gets the ACTIVE brand account’s policy (INIT-004 media_compose precedent — brand identity follows the pointer, credentials stay explicit), surfaced as a provenance note; (2) `lib/http.ts` `fetchWithTimeout` aliased as `fetch` in all 6 adapters + media upload — no outbound call can hang a tool/scheduler tick (default 30s, `HONK_HTTP_TIMEOUT_MS`); (3) `redactSecrets` scrubs token-shaped material at the audit/throw boundary (Graph URLs carry `access_token=` in the query string; the audit log is durable); (4) `lib/jsonstore.ts` atomic writes (tmp+rename) for queue/brand/followups/ratelimit/analytics + corrupt-file backup for user-authored stores (a corrupt queue.json used to parse as empty and the next save wiped every draft); (5) LICENSE (MIT) + `repository`/`bugs`/`homepage` publish metadata; (6) env.example drift healed (root still documented the pre-flip suffix convention) + `HONK_HTTP_TIMEOUT_MS`/`HONK_DATA_DIR` documented; (7) `PROJECT_HISTORY.md` split. Tools stay 30. 143 unit (+15) + 43-check smoke + build:check + pack:smoke green | ✅ Done |
| INIT-007 | **Steering-layer hardening** — vision/concept/architecture/roadmap revision toward the platform ambition (publishing automation + assets & digital brand management). `PROJECT_SPECIFICATIONS.md` restructured: north star, **4 product pillars** (Publish · Brand OS · Intelligence & Engage · Delegation), non-goals, an explicit **1.0 production-release definition**, and a **horizon roadmap H0–H3 with entry criteria** folding existing + planned + newly proposed features (workflow library v1, account registry, store versioning, asset registry/DAM seed, blog/newsletter channels, campaigns, content recycling, remote MCP hosting, brand-portal export, `content_check` report). `PROJECT_ARCHITECTURE.md` gains **Target Architecture & Evolution**: layering rules, channel SPI (platforms→channels, capability flags), storage trigger (JSON→`node:sqlite`, engines≥22 decision recorded), transport milestone (hosted Streamable-HTTP MCP), **security doctrine** (deterministic vs agent-judged gates; untrusted-input stance), account-registry design. `ROADMAP_NOTES.md` +Research Round 2 (DAM patterns, Ghost/WordPress/Buttondown/Sanity channel shapes, evergreen recycling, CI-for-content guardian). Docs-only; no code, no tool changes | ✅ Done |
| INIT-008 | **Store versioning + workflow library v1** — (1) H0 data-compatibility promise: tracking stores (queue/followups/analytics/ratelimit) persist as `{schema_version, items}` via `jsonstore.readVersioned`/`writeVersionedAtomic`; legacy bare shapes read transparently + upgraded on next save; newer-version files read best-effort with a warning (never destroyed); brand.json/brand-active.json deliberately stay flat (INDIV-006 portability contract). (2) Delegation spine: `lib/workflows.ts` machine spec (3 seed entries: weekly-insight / product-update / engagement-spark) + **`workflow_list` tool (tools 30→31)**; `brief.workflow` enum field closes the PRINCIPLES §4 planned row; idea-input leads guided mode with the workflow pick-list; pipeline-orchestrator honors a brief’s entry as the run’s contract; PRINCIPLES §3 location amended (machine spec in code for schema symmetry — required_inputs/defaults are validated brief-field keys, pinned by tests). 154 unit (+11) + 45-check smoke (+2) + build:check + pack:smoke green | ✅ Done |
| INIT-009 | **`content_check` aggregated pre-publish report** — the "CI for content" surface from the guardian research (ROADMAP_NOTES R2), pulled forward now the workflow library exists. One call runs every **deterministic** gate (platform rules + brand policy via the policy gate with the INIT-006 active-account fallback, duplicate guard vs recent publishes, schedule timezone/past sanity when `scheduled_at` given) → single **pass/warn/block** verdict, followed by the **agent-judged** checklist (structure, followable sourcing, right account, brand fit, confirmation) rendered as ☐ items the server explicitly does NOT auto-pass (security doctrine: deterministic vs agent-judged). `lib/report.ts` pure + formatter; **tools 31→32**; content-intelligence + pipeline-orchestrator adopt it as the final pre-queue gate; granular tools remain for drafting. A block here is the same block `publishAudited` enforces at dispatch — the report makes the gate legible, it does not replace it. 160 unit (+6) + 47-check smoke (+2) + build:check + pack:smoke green | ✅ Done |
| INIT-010 | **Live read-scope verification (Part A)** — creds staged from `~/.claude/honk.env` via the desktop bridge (sandbox egress is allowlisted, so the runbook script ran ON the host through File Explorer, output read back through the mount). Verified live 2026-07-05: **IG profile + insights** ✅ (media `17874248277652862`, default + `PROTOCODE__` creds), **FB profile** ✅ (page `protocode`), **FB insights** ✅ (call succeeds on `…_1411992160954659`; empty object = the documented Graph zero-omission case, no invalid-metric error → names current, `read_insights` scoped). Threads/TikTok/Bluesky tokens **still empty** (BETA-013); X keys set, 402 status untestable without a write. **Part B (auto-follow-up loop) still needs a user-confirmed live publish.** Docs-only commit; creds copy removed after the run | ✅ Done |
| INIT-011 | **Live E2E proof — the full pipeline, for real** — user-approved AI-security post (prompt injection / OWASP LLM01, source verified live) published to IG (`18123902104674983`) + FB (`105275157663337_1420845453402663`) through the complete agent flow: brand voice → `workflow_list` entry (weekly-insight, un-guided angle pick, supervised authority) → content-craft layered copy → `media_compose` (kit identity, square-tall) → **`content_check` PASS** (both) → explicit user approval → `publishAudited` (`SPMC_ANALYTICS_DELAY_MS=0`) → **`followups.runDue()` drained 8/8** → snapshots in `analytics_report`. **Closes:** ANALYTICS_VERIFICATION **Part B** ✅; **FB first-comment** ✅ live (`pages_manage_engagement` on the new non-expiring PAGE token); IG first-comment re-confirmed ✅; FB metrics fetch returns keyed values ✅; **INIT-003 live-prove** ✅ (hook→payoff structure + followable source, live). FB alt-text read-back remains unchecked (accepted without error). Also this arc: Desktop config fix (stale pre-rename server path) | ✅ Done |
| INIT-012 | **SDLC streamline + descope** — (1) BETA-013 (Threads/TikTok/Bluesky creds, X 402) **descoped indefinitely** by user decision → new *Descoped* table (this file), pruned from specs/verification docs, dropped from handoff NEXT lists (backlog-hygiene rule in AGENTS.md); the six affected publish tools carry an explicit **live-unverified/experimental** note in their descriptions (the 1.0 definition's "honestly flagged" arm). (2) AGENTS.md template fiction (4+2 agent system, `{{placeholder}}` sprint/git-flow blocks) replaced with the real **Session Model** loop; root ARCHITECTURE.md (never-filled `pg` template) reduced to a pointer at PROJECT_ARCHITECTURE.md. Net −780 lines. Gates green | ✅ Done |
| INIT-013 | **Asset registry v1 — the DAM seed** (H2 item pulled forward; first Brand OS platform brick). `lib/assets.ts` versioned store (`assets.json`, INIT-008 contract): id, content **hash** (dedupe at register — identical bytes under a new URL extend one asset), provider URL(s), dimensions, **rights/expiry**, tags, **usage per post from day one** (R2 takeaway). Auto-registration: `media_upload` (external calls) + `media_compose` (template+dims; kit logo/icon registered as `brand-kit` assets). `publishAudited` chokepoint records usage (post_id join) + appends a deterministic **expiry WARN** to the summary; `content_check` folds the same warn into the report (never a block — judgment stays with the user). Tools **32→34**: `asset_list` (filters: source/tag/account/template/expired/used; query by id/hash/URL), `asset_update` (rights_note, rights_expires_at, tags). All registry hooks best-effort — a registry failure can never fail an upload or a live post. 171 unit (+11) + 49-check smoke (+2) + build:check + pack:smoke green | ✅ Done |
| INIT-014 | **Account registry v1** (H1 — `brand-active.json` "grows into `accounts.json`", credential × brand × handles). New `lib/accounts.ts`: versioned store (INIT-008 contract) still owning the active pointer (`brand.getActive`/`setActive` now delegate to it; legacy `brand-active.json` read-only-seeded on first read, no migration step) and now caching each account's channel handle from `account_info` (id/handle/name/icon_url) so `brand_voice list` shows it without a live API call. Scope held to exactly the H1 line — credential presence (env) and brand-profile existence (`brand.json`) stay live-computed in `config.ts`, not duplicated. Registry keys lowercase-normalized (matches `accountsOverview()`'s existing join); the active pointer itself stays raw-case (brand.json/env() key off it). Tools stay 34 — no new tool, richer `brand_voice list` + `account_info` output on unchanged call shapes. 180 unit (+9) + 49-check smoke (unchanged, regression-verified) + build:check + pack:smoke green | ✅ Done |
| INIT-015 | **Live re-verification + a live-caught bug** — prep for a real publish surfaced that `config_doctor`/credentials were genuinely live-valid (not just present) via a real `account_info` call against IG+FB (`protocode`), which was also the **first live exercise of INIT-014's `account_info`→registry cache path** — and it immediately found a real bug: `formatAccounts` rendered `instagram=@@protocode_` (double `@`) because the adapters (`instagram.ts`/`facebook.ts` `getProfile`) already prefix `@` onto the handle before it reaches the registry. Fixed + 3 new unit tests (183 unit total) + reconfirmed live. Then a full build-in-public post (about exactly this: live-testing catching what mocks can't) went through content-craft → `media_compose` (square-tall) → `content_check` **PASS** (both platforms) → explicit user approval → published live: **IG** `17891013474664651`, **FB** `105275157663337_1439990154821526`. Confirms the `@modelcontextprotocol/sdk` 1.30.0 bump (INIT-audit-fix, same session) didn't break the publish path. Tools stay 34; 183 unit + 49-check smoke + build:check + pack:smoke green | ✅ Done |
| INIT-016 | **Output performance foundations** — closes the gap found researching "what would improve conversion efficiency and output UX": the plumbing to ever answer "which post/template converts" didn't exist, independent of the analytics-history data-gate blocking INDIV-007/A-B-variants/content-recycling. (1) `lib/performance.ts` — read-only join of `analytics.ts` snapshots to `assets.ts` template usage (shared platform+post_id key, INIT-013); `postPerformance`/`templatePerformance` rank by an engagement score (numeric non-exposure metrics only — reach/views/impressions excluded); **grouped by platform+template, never averaged across platforms** (different metric shapes); a carousel whose images disagree on template is flagged ambiguous rather than guessed. New tool `analytics_performance` (**tools 34→35**), diagnostic "not enough data yet" messaging verified against the real `~/.honk` store (near-zero overlap today — the asset registry postdates most stored analytics; expected, not a bug). (2) `lib/cta-check.ts` — deterministic CTA/link-presence heuristic folded into `content_check` as a **note, informational only** (never flips the pass/warn/block verdict — a regex is a proxy, not ground truth, same reasoning as the existing banned_topics note). content-intelligence skill doc corrected: IG/FB analytics were stale-labeled "unverified" despite INIT-010/011 live-verifying them; only Threads is genuinely unresolved (descoped, not pending). 199 unit (+16) + 51-check smoke (+2) + build:check + pack:smoke green | ✅ Done |
| INIT-017 | **Craft-technique skills** — the second half of the conversion/output-UX research: known platform-marketing mechanics, copy/image coherence, and a way to learn technique from other channels, distinct from INIT-016's analytics plumbing. (1) New **`swipe-file` skill** (skills 15→16, **2 craft** now) — technique research from other accounts/channels (hook mechanism, structure, format), explicitly **pattern-only, never content**; cross-referenced from `research-trends` (topic research, its sibling), `idea-input`, `pipeline-orchestrator`, `content-craft`. (2) All 6 `post-to-*` skills gained a **"What the algorithm rewards"** subsection — platform mechanics distinct from the existing copywriting-craft bullets; trimmed during review to drop unverifiable specifics (no invented reach percentages or timing windows) and to route timing/cadence to `best_time` rather than asserting numbers in prose that would drift from it; every subsection carries its own dated hedge (a repo-wide convention — `best_time`, the six descoped/experimental publish tools — not just a single central disclaimer, since each platform file is read standalone at draft time). (3) **Image-text coherence** — new content-craft §6 + an output-manager Step-1 coherence bullet+example (text-card copy only; matching generated/curated imagery to the concept explicitly deferred, per user's scope call). Wired into `content_check`'s `AGENT_GATES` (one line, agent-judged — a coherence check isn't machine-verifiable) plus the matching tools.ts/content-intelligence.md description text. Tools stay 35. 199 unit + 51-check smoke (unchanged, regression-verified — prose + one static-array line) + build:check + pack:smoke green | ✅ Done |
| INIT-018 | **Docs audit** — user asked for a full audit of the two staleness issues flagged closing INIT-017 (`capabilities/agent/SKILLS.md`, `PROJECT_SPECIFICATIONS.md`), which surfaced more than those two: `PROJECT_SPECIFICATIONS.md`'s H0 section header still read **"(current)"** and closed with "whether/when to cut v1.0.0 is a decision for the user to make" — both written pre-cut, never updated after the actual 2026-07-28 cut; **H1 now marked current** instead. Feature Inventory header counts (30→35 tools, 15→16 skills) and category paragraph updated; `workflow_list`/account-registry/store-versioning correctly moved from "Proposed" to annotated-shipped (matching the asset-registry line's existing pattern); Competitive Positioning's Analytics/Asset-management rows corrected (were "scaffold"/"H2–H3" despite INIT-010/011/013/016 shipping real capability); INDIV-007's gate description fixed (said "unverified pending creds" — analytics creds are verified, the actual gate is thin history, 3 template groups). **Deliberately left alone:** INDIV-004/005/006's frozen backlog-plan bodies (still written forward-looking despite "✅ shipped" headers) — confirmed this is the doc's own consistent convention (header carries status, body stays a historical record) across three sections, not drift. `capabilities/agent/SKILLS.md` (tool-trigger index) gained 11 missing rows (`content_check`, `account_info`, `link_tag`, `duplicate_check`, `best_time`, `brief_schema`, `workflow_list`, `analytics_performance`, `media_upload`, `asset_list`, `asset_update` — every one of the 35 tools now appears) plus a new "Asset Registry" section and the same stale-"UNVERIFIED"-Observability-header fix INIT-016 already made in `content-intelligence.md`. Docs-only; tools/skills counts unchanged from INIT-017. 199 unit + 51-check smoke + build:check + pack:smoke green (unaffected — no code touched) | ✅ Done |
| INIT-019 | **`config_doctor` media providers ignored account-scoped credentials** — user-reported discrepancy: a separate agent session's `config_doctor` call said Cloudinary/imgbb were both missing, blocking an IG carousel; user pushed back that both were set in `honk.env`. Root cause: `config.ts`'s platform section has always resolved credentials per named account (`env(key, account)` / `discoverAccounts`, the `ACCOUNT__KEY` prefix scheme), but the media-provider section next to it never did — it only ever checked the bare/default keys, so `PROTOCODE__CLOUDINARY_*`/`PROTOCODE__IMGBB_API_KEY` were real and already usable by `media_upload` (which is correctly account-aware) but invisible to the report. Made the media block account-aware to match the platform section; reused `media/upload.ts`'s own `cloudinaryCreds()` for the `CLOUDINARY_URL`-one-liner fallback instead of re-deriving it in `config.ts`, so the two logic paths can't drift apart again. Verified live against the real `honk.env` — both providers now correctly show `✓ account "protocode"`. 2 new regression tests (201 unit total, +2) + build:check + 51-check smoke (unchanged) + pack:smoke green | ✅ Done |
| INIT-020 | **Honk did not start in Claude Code** when the repo was opened as a project: `.mcp.json` relied on `CLAUDE_PLUGIN_ROOT`, which exists only for installed plugins. Separate launch configs for project and plugin, no `env` placeholders, and `surfaces.test.mjs` boots every config. | ✅ Done 2026-12-22 |
| INIT-021 | **Reliable core.** SQLite store with one-time JSON import; queue items claimed atomically; `unknown` and `missed` states; X thread resume; one account per publish; strict dates; fixed redaction; one Graph client with retries and followers/posts/metrics; post history; honest performance report; `analytics_sync`. | ✅ Done 2026-12-22 |
| INIT-022 | **Windows autostart** without admin rights (`npm run autostart`). Replaces the `schtasks` attempt that ended in Access Denied. | ✅ Done 2026-12-22 |
| INIT-023 | **Channels.** LinkedIn personal profile (was ALPHA-018) and Threads with topics, carousels, link cards and token renewal. User decision 2026-12-22: invest in these two. | 🟡 Built; needs the user's tokens and one checked live post each |
| INIT-024 | **Card composer rebuilt**: text sized to fill the card and never cut, JPEG, six new templates, whole carousels in one call, preview without upload, guarded image loading. | ✅ Done 2026-12-22 |
| INIT-025 | **Honest metrics coverage.** The performance report hid 17 of 46 known posts, dropped 19 of 29 readings when filtered by account, and showed unknown reach as 0; the daily sync never measured anything. Report now states coverage and age; daily sync measures new posts daily, older ones monthly. | ✅ Done 2026-12-22 |
| INIT-026 | **Planning.** Ideas list, planning overview (free slots, repeats, older posts to rework) and campaigns: sets of posts drafted, reviewed and approved together, with approval tied to exactly what was shown. H2 *Campaigns* and a first version of *Content recycling*, pulled forward because nothing was published after August. | ✅ Done 2026-12-23 |

## Next Up

> Roadmap is now organized as **horizons H0–H3 with entry criteria** in
> `PROJECT_SPECIFICATIONS.md`. Tickets below map to H0 (production floor) / H1 (delegation + UI).


### Individualization backlog — planned (next session)
Full plans (shape · logic · surface · tests · open decisions) in
`PROJECT_SPECIFICATIONS.md` → *Individualization → Backlog — planned*.
**INDIV-004 + INDIV-005 + INDIV-006 shipped — see Completed.** Only INDIV-007 remains:
| ID | Title | Notes |
|----|-------|-------|
| INDIV-007 | **Learned / adaptive** — voice few-shot examples + observed best-times (`best_time` `observedWindows`) | **Data-gated** — needs accrued analytics history (still unverified). Likely defer until live analytics accrue |

### Needs your input before I build (scoped, paused)
| ID | Title | Why it needs your call |
|----|-------|------------------------|
| ALPHA-016 | **Delete / unpublish** a published post | Destructive — confirm scope + which platforms |
| INBOX-001 | **Comment-keyword → DM file/link** (ManyChat-style automation) | Plan drafted (`INBOX_FEATURE_PLAN.md`); gated on DM-API app-review + comment-ingestion decision |
| ALPHA-017 | **Mastodon** adapter (new platform — easy AT-style API) | Needs your instance + app token |

**ALPHA-014 alt-text + ALPHA-015 first-comment — fully live-verified.** IG alt-text + first-comment ✅; **FB first-comment ✅ (2026-07-05, INIT-011** — the non-expiring PAGE token carries `pages_manage_engagement`); FB alt-text accepted without error, read-back still unchecked. Scope: X/Bluesky alt-text deferred (text-only adapters). New convention: features document permission scopes (AGENTS.md rule #7 + `.env.example`).

### Deferred stop-lines

| ID | Title | Priority |
|----|-------|----------|
| BETA-011 | UI implementation **planning** — analytics dashboard + content calendar (Phase 2/3). NOT started | ⚪ Next phase (stop line) |

### Descoped — indefinite (user decisions; see per-row date)

> These items are **off the backlog**. They do NOT appear in handoff `NEXT` lists and are
> not carried forward. Revisit only on explicit user request. Adapters/code stay shipped;
> the affected tools are honestly flagged as live-unverified in their descriptions
> (1.0 definition §1, PROJECT_SPECIFICATIONS.md).

| ID | Item | State at descope |
|----|------|------------------|
| BETA-013 | TikTok / Bluesky live credentials (Threads was taken up again by the user on 2026-12-22, see INIT-023) | Tokens never provided; adapters + unit/smoke coverage shipped; Threads analytics metric names verified current against docs (2026-07-06, INIT-012) |
| BETA-013 | X publish verification | Keys set; API tier credit-blocked (402) — no write possible without paid credits (2026-07-06, INIT-012) |
| — | **npm publish** (the `honk` name-check → RELEASING.md flow) | No plan to distribute via the npm registry. `package.json` metadata (LICENSE, repository, bugs, homepage) and `RELEASING.md` stay as-is — harmless, not actively maintained toward a publish. `prepublishOnly`/`pack:smoke` keep running since they validate the tarball is installable, independent of whether it's ever pushed to the registry (2026-07-27) |

---

## Rename: SPMC → Honk — COMPLETE

All phases done (2026-06-28 → 2026-07-02): data dir `~/.honk/` + `HONK_DATA_DIR`, MCP
server key `honk`, npm package `honk`, bins `honk`/`honk-start`, server dir
`honk-server/`, docs swept. Existing `SPMC_*` env var names inside `honk.env` stay
(platform creds, not product naming); `~/.claude/spmc.env` remains a read fallback.
Full phase tables in `PROJECT_HISTORY.md`.

## Project Metrics

| Metric | Value |
|--------|-------|
| Platforms supported | 7 (Instagram, Facebook, Threads, LinkedIn, X, TikTok, Bluesky) |
| MCP tools | 40 (list: `TOOLS.md`) |
| Claude Code skills | 18 |
| Tests | 331 unit (`node:test`) + MCP smoke test + packaging test |
| npm package | `honk` v1.0.0 (registry publish descoped indefinitely — install via git clone) |
| Dependencies | 2 (`@modelcontextprotocol/sdk`, `sharp`) — unchanged |
| Agent surfaces | 5 (Claude Code, Claude Desktop, Hermes, OpenClaw/generic, CLI/npm) |

## Recent Updates

Narrative session history lives in **`PROJECT_HISTORY.md`** (newest first) — this
file stays a lean current-state snapshot. Add new entries there, not here.
