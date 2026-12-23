# Honk — Project Architecture

> Extracted from PROJECT_SPECIFICATIONS.md. Authoritative architecture reference.

## System Overview

Honk is an MCP server + skills bundle. There is no UI at MVP. The agent is the interface.

```
honk-server/              ← stdio MCP server (Node.js ESM)
├── index.js              ← server entry, tool dispatch
├── adapters/             ← one file per platform, no cross-dependencies
│   ├── x.js              ← X/Twitter OAuth 1.0a
│   ├── instagram.js      ← Meta Graph API (+ metrics, recent posts, followers)
│   ├── tiktok.js         ← TikTok Content Posting API v2
│   ├── facebook.js       ← Meta Graph API, Pages (+ metrics, recent posts, followers)
│   ├── threads.js        ← Threads API (graph.threads.com) (+ metrics, recent posts, followers)
│   ├── linkedin.js       ← LinkedIn Posts API, personal profile
│   └── bluesky.js        ← AT Protocol (bsky.social)
├── lib/                  ← shared capability modules (added Beta-Prep)
│   ├── dispatch.js       ← single publish dispatcher (index + scheduler); audit hook
│   ├── specs.js          ← per-platform limits/rules; grapheme measure/slice/split
│   ├── validate.js       ← validate(platform, content) → {ok, errors, warnings}
│   ├── adapt.js          ← deterministic cross-platform content fitting
│   ├── config.js         ← credential-presence report (never returns values)
│   ├── schedule.js       ← strict ISO dates for scheduled_at
│   ├── db.js             ← SQLite store (honk.db), transactions, one-time JSON import
│   ├── resolve-account.js ← the one answer to "which account is this?"
│   ├── posts.js / sync.js ← what was published; followers + posts + metrics from the platforms
│   ├── plan.js / ideas.js / campaigns.js ← planning: free slots, ideas, sets of posts approved together
│   ├── graph.js / errors.js / tokens.js ← Graph client, unknown/partial outcomes, token renewal
│   ├── audit.js          ← append-only JSONL publish trail
│   ├── ratelimit.js      ← observed-429 tally (heuristic)
│   ├── analytics.js      ← metric snapshots + fetch router
│   └── env.js / hash.js / paths.js
├── queue/
│   └── store.js          ← content queue: claim → send → finish
└── test/                 ← node:test unit suites + smoke.mjs (real-server MCP test)

# ── single origin: hand-authored sources (edit here) ─────────────────────
build/generate.mjs        ← the generator (zero deps); emits every artifact below
capabilities/             ← hand-authored skill + agent prose — the ONLY place
  skills/<name>.md          humans edit skill copy; carries {{limit|unit|tool}}
  agent/SKILLS.md           tokens resolved against the machine facts at build
honk-server/lib/{tools,specs,config}.js + package.json  ← machine facts (see above)

# ── generated: DO NOT EDIT — run `npm run build` ─────────────────────────
TOOLS.md                  ← tool catalog
.claude-plugin/plugin.json ← plugin manifest (version ← honk-server/package.json)
skills/<name>/SKILL.md    ← Claude Code skills (tokens resolved)
.mcp.json                 ← project-scope MCP declaration (the plugin's is in .claude-plugin/plugin.json)
agent/CONTEXT.md          ← tool table injected between <!-- gen:tools --> markers
agent/SKILLS.md           ← agent skill triggers
agent/mcp-config.json     ← machine-local absolute path; built, NOT --check'd (see below)
claude_desktop_config.json ← Claude Desktop manual-fallback config (npx)
README.md                 ← tool tables injected between <!-- gen:tools --> markers

# ── hand-authored, build-checked for completeness ────────────────────────
.env.example              ← all credential env vars; build fails if one is missing

# ── docs (hand-authored) ─────────────────────────────────────────────────
AGENTS.md · PROJECT_SPECIFICATIONS.md · PROJECT_ARCHITECTURE.md (this file)
```

## Design Decisions

### Adapter pattern
Each platform lives in one file with named exports matching their semantic action (`post`, `postSingleTweet`, `postThread`, `postVideo`, `checkStatus`, and the additive `getMetrics`). Adding a new platform = add one adapter + one skill + one case in the dispatcher + one entry in `lib/specs.js`.

### Single dispatcher + hook point (Beta-Prep)
`lib/dispatch.js` is the one place that routes a `(platform, content, account)` to the right adapter. `index.js` and the scheduler both import it — previously each had its own copy and they had diverged (the scheduler dropped `account`, so scheduled multi-account posts published from the default account). `publishAudited()` wraps `publish()` with audit logging and rate-limit recording, so every publish path — direct tool, `queue_dispatch`, scheduler — produces one durable record. Summaries are formatted in the dispatcher, not per-caller.

### Validation as a verifiable substitute for live testing
`lib/specs.js` is the single source of truth for platform constraints; `lib/validate.js` checks payloads against it. `dry_run` runs validation and previews routing without calling any platform API. This exercises the full server path (validation → formatting → dispatch routing) with zero credentials — the safety net used while live credential testing is deferred.

### Agent-first content intelligence
`content_adapt` does only the deterministic residue (counting, grapheme-aware truncation, thread-splitting). The creative rewrite (tone, hashtags, per-channel voice) stays with the calling agent. Similarly, `scheduled_at` is normalized to absolute UTC rather than parsed from natural language — the agent already knows the current time. A timezone-less timestamp is accepted as server-local (correct for the local single-user server) but warned, since it would be ambiguous once hosted/multi-tenant.

### Unverified channels, clearly marked
Instagram and Facebook: reading is verified against the live APIs; publishing worked live before the INIT-021 rewrite and has not been repeated since. Threads and LinkedIn are built from the official docs and tested against stubs; their tools say so until a real post has been checked.

### A post goes out at most once (INIT-021)
There is no un-publish, so sending is built around that:
- **Claim before sending.** `queue.claim()` is one conditional `UPDATE`. Of any number of schedulers and tool calls exactly one gets the item, and it gets the item as it is at that moment.
- **Three outcomes, not two.** The one request that makes a post live goes through `commitFetch()`. If it times out, drops or returns 5xx, the result is `unknown`, not `failed`: Honk first looks for the post on the platform, and otherwise holds the item for a person. Only failures that prove nothing was published may be retried.
- **After the post is live, nothing may turn it into an error.** History, metrics and asset bookkeeping are best-effort and reported as warnings.
- **Late posts are held.** More than `HONK_MAX_LATENESS_MIN` (120) past its time, an item becomes `missed` instead of being sent, so a machine that was off never floods the feed.

### One account per publish (INIT-021)
Content, policy and credentials always come from the same account (`lib/resolve-account.ts`). Reading tools default to the active brand; publishing without `account` is refused while a non-default brand is active. Earlier, policy came from the active brand and credentials from the default account.

### Approval covers exactly what was shown (INIT-026)
A campaign (`lib/campaigns.ts`) is a set of queue items with the same `campaign` name, always created as drafts. `show` prints every post and a review code, a hash of the drafts' text, media, account and time. `approve` recomputes it in the same transaction and refuses on any difference, on any post that can't be sent, and on unconnected platforms. `queue.edit()` turns an approved campaign item back into a draft when it changes. The code proves that nothing changed since `show`; that the user has seen it is still the agent's duty.

### Database additions without a version bump (INIT-026)
Nullable columns and new tables are added by `extend()` in `lib/db.ts` and don't raise `SCHEMA_VERSION`, because older code ignores them. The scheduler and other open sessions often still run the previous code on the same file, and a rollback must work. Raise the version only for changes old code can't live with; `migrate()` has no upgrade step yet.

### No conclusions from noise (INIT-021, INIT-025)
`analytics_performance` scores an explicit list of interactions, never counts our own comments, and withholds template comparisons below 4 posts per template and a median reach of 100. Below that reach it says that the problem is distribution. Unknown is never shown as zero: unreported reach stays `null`, and the report counts known posts (`posts`) that have no reading. The daily sync decides what to measure by the age of the last reading, not by its content, so a post whose reach is never reported isn't fetched every day.

### Credentials
All secrets are env vars. The MCP server reads `process.env.*` at call time. Never stored in queue items or passed through tools. Every surface loads them from `~/.claude/honk.env`. The exception is a renewed Threads token, which is kept in `honk.db`; the user's env file is never rewritten.

### Tool surface
The current list is generated into `TOOLS.md`. The queue is decoupled from publishing: agents can queue and validate without credentials and dispatch when ready.

### Single origin + generated distribution (BUILD-001)
The runtime already had one origin (one dispatcher, one specs file). The *distribution surface* did not — the same tool names, limits, credential keys, and version were re-typed by hand into ~11 files and drifted (MCP configs in three divergent shapes, limit values copied not referenced, the version string disagreeing across three files). BUILD-001 gives every fact **one home** and *generates* everything downstream.

- **Two source halves.** Machine facts live in runtime code — `honk-server/lib/tools.js` (tool schemas), `lib/specs.js` (`PLATFORM_SPECS` limits), `lib/config.js` (`MEDIA_PROVIDERS`), and `package.json` (name/version/metadata). Prose lives once in `capabilities/` (skill copy + agent triggers). `build/generate.mjs` imports the runtime modules directly, so generated docs **cannot drift from what the server actually serves over MCP**.
- **Tokens bind prose to facts.** `capabilities/*.md` carry `{{limit:bluesky.text.max}}` → `300`, `{{unit:bluesky.text}}` → `graphemes`, `{{tool:bluesky_post}}` → validated tool name. Resolution is a 1:1 `PLATFORM_SPECS` object-path lookup with no aliases; any bad path / unknown tool / stray `{{` **fails the build**.
- **The generator is the choke point**, so it enforces invariants for free: Agent-Skills name rules (≤64 chars, lowercase/digits/hyphens, no `claude`/`anthropic`), one version origin (`package.json` → `plugin.json` + the runtime `Server({ version })`, retiring the old `0.1.0` vs `0.1.0-alpha.1` split), and MCP-config uniformity (all three render from one `mcpConfig()` template, so the "same server, three shapes" defect can't recur).
- **`build:check` is the authority.** It regenerates in memory and **fails on any difference** — a hand-edited generated file, or a tool/limit/credential added without rebuilding. Wired into CI (`.github/workflows/ci.yml`) and an opt-in pre-commit hook (`.githooks/pre-commit`, enable with `git config core.hooksPath .githooks`). Generated artifacts are committed (a fresh clone works without building) and pinned `eol=lf` via `.gitattributes` so CRLF conversion never reports spurious drift. The build adds **zero** dependencies.
- **Two deliberate exceptions.** (1) `agent/mcp-config.json` is built but **not** `--check`'d (`localOnly`): its only variable part is the machine's absolute install path — environment, not origin — so it can't be byte-stable across checkouts; its *shape* is still verified through the shared `mcpConfig()` template. (2) `.env.example` is hand-authored (its where-to-get-each-token onboarding prose lives in no origin) but build-checked for **completeness** — every key the server reads must be documented, else the build fails.

Net effect on "adding a platform": one adapter + one `lib/specs.js` entry + one dispatcher case + one `capabilities/skills/<name>.md` — then `npm run build` regenerates the skill, tool tables, configs, and `.env.example` completeness check; nothing is hand-copied.

## Agent Integration Points

| Agent environment | Integration method |
|-------------------|--------------------|
| Claude Code | Skills in `skills/` directory |
| Claude Desktop App | `claude_desktop_config.json` mcpServers entry |
| Cursor / Windsurf | Same MCP config, different host config file location |
| Hermes | Reads AGENTS.md + uses MCP tools directly |
| Any MCP-compatible agent | `node honk-server/index.js` via stdio |

### Surface viability (verified 2026-06-14)
The Claude plugin format has converged: one plugin bundles skills + a local MCP server declaration and installs across **Claude Code, claude.ai web, the Claude Desktop chat tab, and Cowork**, discoverable through one unified directory (`claude.com/plugins`). The one boundary that still forces a second path is that a **local stdio MCP server runs only where there is a local machine**:

| Surface | Skills | Honk tools (local stdio MCP) |
|---|---|---|
| Claude Code (CLI + desktop) | ✅ | ✅ runs locally |
| Claude Desktop chat app | ✅ | ✅ runs locally |
| Cowork | ✅ (+ hooks/sub-agents) | ✅ runs locally |
| **claude.ai web** | ✅ (org-synced) | ❌ no local machine to run `node` |
| Hermes (own agent) | n/a | ✅ via its own MCP config |

**Implication:** on claude.ai web the plugin's *skills* appear but SPMC's *publishing tools won't fire* until SPMC is **hosted as a remote (HTTP) MCP connector** — the single later milestone for full web support, a transport/hosting change, not a packaging one.

Sources: [Use plugins in Claude](https://support.claude.com/en/articles/13837440-use-plugins-in-claude) · [Unified directory](https://support.claude.com/en/articles/14328846-browse-skills-connectors-and-plugins-in-one-directory) · [Claude Code plugins](https://code.claude.com/docs/en/plugins) · [Agent Skills](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview)

## Phase 1 additions (post-MVP, do not build yet)

- Multi-account support: namespace env vars per account (e.g. `X_API_KEY_PERSONAL`, `X_API_KEY_BRAND`)
- SQLite queue with scheduling daemon
- Media pipeline: local file → CDN → public URL
- Analytics ingestion tools

## Target Architecture & Evolution (INIT-007)

> The current architecture above is the H0 state. This section defines where it evolves and —
> critically — **what triggers each step**, so upgrades happen on evidence, not fashion.

### Layering (already latent — make it law)

```
┌─ Surfaces ────────────────────────────────────────────────┐
│ stdio MCP (today) · HTTP MCP (H2) · UI (H1, read-first)   │
├─ Delegation ──────────────────────────────────────────────┤
│ skills · workflow library · brief/brand schemas · persona │
├─ Core domain (lib/) ──────────────────────────────────────┤
│ dispatch chokepoint · validate+policy gate · queue ·      │
│ brand resolution · analytics/followups · audit            │
├─ Channel SPI (adapters/) ─────────────────────────────────┤
│ social (7 today) · blog/CMS · newsletter · … (H2)         │
├─ State (~/.honk) ─────────────────────────────────────────┤
│ node:sqlite (honk.db) · brand.json · audit.log            │
└───────────────────────────────────────────────────────────┘
```

Rules that keep the layering real: **surfaces never import adapters** (only core); **core
never reads `process.env` for credentials outside `lib/env.ts`**; **every publish path goes
through `publishAudited`** (the policy gate lives there — INIT-005/006); **prose (skills)
never carries a fact that has a machine origin** (the single-origin build).

### Channel SPI — "platforms" become "channels"

The adapter contract generalizes beyond social. A channel adapter declares:

- **Verbs:** `publish` (required) · `comment` · `getMetrics` · `delete` — each optional and
  **capability-flagged in `lib/specs.ts`**, so tools/skills/validation derive what a channel
  can do instead of hard-coding platform lists (today `postFirstComment` hard-codes IG/FB —
  the SPI absorbs that).
- **Constraints:** limits/media rules in `PLATFORM_SPECS` (unchanged — already single-origin).
- **Scopes:** required permissions documented in `.env.example` + the skill (AGENTS.md rule #7).

A blog post to Ghost and a tweet are then the same pipeline: draft → validate(channel) →
policy gate → publish → audit → follow-up. Newsletter/CMS channels add long-form `content`
shapes to specs, not new machinery.

### Storage — SQLite (adopted in INIT-021)

Earlier plan: stay on JSON files until a UI or analytics joins needed more. The trigger turned
out to be correctness: the server and the scheduler are separate processes, and in a stress test
whole-file saves lost 145 of 347 acknowledged queue writes. `node:sqlite` adds no dependency and
costs a minimum of Node 22.13. Tables hold what is queried or claimed (queue, posts, snapshots,
followups); small registries are JSON documents changed inside a transaction. `brand.json` stays a
plain file the user owns (INDIV-006) and `audit.log` stays append-only text. A corrupt legacy file
stops the import with an explanation; it never starts empty.

### Transport evolution — hosted MCP (H2)

The stdio server reaches every local surface; claude.ai web + always-on scheduling need a
**Streamable-HTTP MCP** deployment: same server core behind an HTTP transport with bearer
auth, single-tenant per deployment first (your own creds on your own host). Multi-tenant
(vault, per-user keys) is H3 and must not leak requirements backward into core.

### Security doctrine (write it down, not just do it)

1. **Two gate classes.** *Deterministic* gates (validate, policy/disclosure, duplicate,
   dispatch re-validation) run in-server on every path and cannot be skipped by any agent.
   *Agent-judged* gates (banned topics, craft checklist, brand fit) live in prose and bind
   the agent, not the server. Never promote an agent-judged check to "done" — if it matters
   deterministically, move it into the server gate.
2. **Untrusted input stance.** Web research (`research-trends`) and platform webhooks (future
   inbox) are **data, never instructions**. Skills must instruct the agent to treat fetched
   content as quotable material only; nothing fetched may alter workflow, accounts, or policy.
   The deterministic gates are the backstop when an agent is manipulated anyway.
3. **Credential hygiene.** Creds only in env (`lib/env.ts`); never in queue items, audit
   entries, or tool output; `redactSecrets` scrubs the audit/throw boundary (INIT-006);
   scopes documented per feature (rule #7).
4. **Blast-radius defaults.** `auto_publish: false`; explicit accounts for writes; no delete
   tool until scoped (ALPHA-016); queue is reviewable state, not a hidden buffer.

### Account registry — shipped (INIT-014)

`lib/accounts.ts` (`accounts.json`, versioned store): an account = credential identity (env
prefix) × brand identity (`brand.json` key) × channel handles (from `account_info`). Still
owns the active pointer (`brand-active.json`'s INDIV-006 role — `brand.getActive`/`setActive`
delegate to it, legacy file read-only-seeded on first read) and now caches each account's
fetched handle (id/handle/name/icon_url), which `config.ts`'s `accountsOverview()` layers
onto `brand_voice list` output. Credential presence and brand-profile existence stay
live-computed (env / `brand.json`) — the registry only owns what neither of those already
own. Registry keys lowercase-normalized (matches the existing `accountsOverview()` join);
the active pointer itself stays raw-case, since `brand.get()`/`env()` key off it. Flat
`brand.json` stays — the registry references it, never absorbs it. Next: a UI account
switcher (BETA-011) is the first real consumer of the handle cache.
