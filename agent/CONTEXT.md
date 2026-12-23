# SPMC — Agent Operational Briefing

> Self-contained. Read once, then use tools. No external files required to get operational.

## What SPMC Is

Social Publishing Mission Control. An MCP server that publishes content to X, Instagram, TikTok, Facebook, Threads, and Bluesky. No UI — you are the interface. All publishing goes through MCP tools; never call platform APIs directly.

## How to Connect

Transport: **stdio MCP**

```
command: node
args:    ["/absolute/path/to/spmc-server/run.js"]
```

`run.js` = MCP server only. `start.js` = MCP server + scheduler daemon (polls queue every 60s, auto-dispatches items where `scheduled_at <= now` and `status === pending`). If you need scheduled posts to fire automatically, the host must launch `start.js` instead of `run.js`. If launched via `run.js`, queue items with `scheduled_at` will not auto-dispatch — use `queue_dispatch` manually.

## Credentials

Primary location (used by `run.js`, loaded at startup):
```
%USERPROFILE%\.claude\spmc.env
```
Format: `KEY=value`, one per line. Fallback: `.env` next to `run.js`. If neither is present, server inherits from environment. Scheduler logs to `%USERPROFILE%\.claude\spmc-scheduler.log`.

## MCP Tools

<!-- gen:tools:start -->
_40 tools — generated from `lib/tools.js` + `lib/specs.js`. Do not edit between these markers; run `npm run build`._

### Publishing & status

| Tool | Required | Optional | Platform limit | Description |
|------|----------|----------|----------------|-------------|
| `x_post_tweet` | `text` (string) | `account` (string), `dry_run` (boolean), `sponsored` (boolean) | 280 chars | Post a single tweet to X (Twitter). Max 280 characters (a link counts as 23, emoji as 2). Text only. [Experimental: never verified against the live API — no credentials available. Adapter is unit/smoke-tested only.] |
| `x_post_thread` | `tweets` (array) | `account` (string), `dry_run` (boolean), `sponsored` (boolean) | — | Post a thread of tweets to X. Each array item is one tweet, chained as replies. [Experimental: never verified against the live API — no credentials available. Adapter is unit/smoke-tested only.] |
| `instagram_post` | `caption` (string) | `image_url` (string), `image_urls` (array), `alt_text` (string), `alt_texts` (array), `first_comment` (string), `account` (string), `dry_run` (boolean), `sponsored` (boolean) | 2200 chars | Post to Instagram. Provide image_url for a single image, OR image_urls (2–20 public URLs) for a carousel. Requires publicly accessible image URL(s). |
| `tiktok_post_video` | `video_url` (string), `caption` (string) | `privacy_level` (string), `account` (string), `dry_run` (boolean), `sponsored` (boolean) | 2200 chars | Post a video to TikTok (PULL_FROM_URL). Until your app passes audit, posts land as private/self-only regardless of privacy_level. [Experimental: never verified against the live API — no credentials available. Adapter is unit/smoke-tested only.] |
| `tiktok_check_publish_status` | `publish_id` (string) | `account` (string) | — | Check the async publish status of a TikTok video post. [Experimental: never verified against the live API — no credentials available. Adapter is unit/smoke-tested only.] |
| `facebook_post` | `message` (string) | `image_url` (string), `image_urls` (array), `link_url` (string), `alt_text` (string), `alt_texts` (array), `first_comment` (string), `account` (string), `dry_run` (boolean), `sponsored` (boolean) | 63206 chars | Post to a Facebook Page feed. Add one image, several images (image_urls), or a link preview (link_url). |
| `threads_post` | `text` (string) | `topic_tag` (string), `image_url` (string), `image_urls` (array), `alt_text` (string), `alt_texts` (array), `link_url` (string), `reply_to_id` (string), `reply_control` (string), `account` (string), `dry_run` (boolean), `sponsored` (boolean) | 500 chars | Post to Threads: text, one image, a 2–20 image carousel, or a link card. [Experimental: never verified against the live API — no credentials available. Adapter is unit/smoke-tested only.] |
| `linkedin_post` | `text` (string) | `image_url` (string), `image_urls` (array), `alt_text` (string), `alt_texts` (array), `link_url` (string), `link_title` (string), `first_comment` (string), `account` (string), `dry_run` (boolean), `sponsored` (boolean) | 3000 chars | Post to your personal LinkedIn profile: text, one image, 2–20 images, or a link card. LinkedIn offers no metrics for personal posts without special approval. [Experimental: never verified against the live API — no credentials available. Adapter is unit/smoke-tested only.] |
| `bluesky_post` | `text` (string) | `account` (string), `dry_run` (boolean), `sponsored` (boolean) | 300 graphemes | Post text to Bluesky via the AT Protocol. No OAuth — just an app password. [Experimental: never verified against the live API — no credentials available. Adapter is unit/smoke-tested only.] |

### Content intelligence

| Tool | Required | Optional | Platform limit | Description |
|------|----------|----------|----------------|-------------|
| `content_validate` | `platform` (string), `content` (object) | `account` (string), `sponsored` (boolean) | — | Validate a post payload against a platform's rules (length, required fields, media) AND the brand kit's content policy (required disclosures, banned-topic reminders) without publishing. Returns blocking errors, warnings, and policy notes. Use before queuing or posting. |
| `content_check` | `platform` (string), `content` (object) | `account` (string), `sponsored` (boolean), `scheduled_at` (string), `within_hours` (number) | — | One-call pre-publish report — runs every deterministic gate at once (platform rules + brand policy/disclosures, duplicate guard vs recent publishes, schedule sanity if scheduled_at is given) and returns a single pass/warn/block verdict, followed by the agent-judged checklist (structure, image-text coherence, followable sourcing, right account, brand fit, user confirmation) the server cannot verify. Use it as the final review before queue_add or publishing instead of calling content_validate + duplicate_check + schedule_check separately. A block here WILL be enforced by the dispatch gate; warnings are yours to resolve or accept deliberately. |
| `content_adapt` | `text` (string) | `platforms` (array) | — | Fit one source text to multiple platforms' hard limits: auto-splits a long post into an X thread, grapheme-truncates for Bluesky, etc. Returns ready-to-post content per platform plus warnings. This handles the deterministic length-fitting only — rewrite tone/hashtags yourself before posting. |
| `config_doctor` | — | — | — | Report which platforms and named accounts have credentials configured (by env-var presence only — never reveals values), plus media providers. Use to check setup before publishing. |
| `account_info` | `platform` (string) | `account` (string), `seed_brand_kit` (boolean) | — | Fetch the connected account profile (handle, display name, avatar URL) for a platform. Read-only — confirms which account is wired up and supplies branding assets. Also the quickest test that credentials work. Pass seed_brand_kit:true to merge the fetched handle + avatar URL into that same account's brand kit. |
| `brand_voice` | — | `action` (string), `profile` (object), `replace` (boolean), `account` (string), `to` (string), `platform` (string), `audience` (string) | — | Get or set the brand kit, and manage multiple brand accounts — a persistent profile (voice: tone, audience, hashtag sets, emoji/banned-word policy, CTA library, UTM rules; plus a visual identity block: accent/bg/surface/heading/body colors, logo, icon, handle, default template; plus per-platform voice deltas; plus named audience segments; plus a content policy: banned topics, required disclosures, auto-publish) that the content skills read so drafts match your voice, composed images match your look, and posts respect your guardrails without re-specifying it each time. Per account (omit account for the default). Content config, not secrets. Call with action:"get" first to see the current profile; if it is empty, offer guided setup (see brand_schema / the brand-setup skill). Pass a platform and/or audience with action:"get" to see the effective voice resolved for it (base merged with audience-segment, then per-platform, overrides — precedence base ▸ audience ▸ platform). Multi-brand: action:"list" enumerates accounts (brand profiles + credentialed accounts) and marks the active one; action:"use" sets the active account (reads default to it — get/brand_schema — but publishing stays explicit, so always confirm the brand before posting); action:"clone" copies a profile to a new account key (to:) as a starting point. |
| `link_tag` | `url` (string) | `params` (object), `platform` (string), `account` (string) | — | Add UTM/campaign query params to a URL for click attribution. Merges the brand kit's links.utm_defaults under your overrides; a value containing {platform} is substituted with the given platform. Returns the tagged URL. Deterministic, credential-free. |
| `duplicate_check` | `platform` (string), `content` (object) | `account` (string), `within_hours` (number) | — | Check whether identical content was already published to a platform recently — matches the content hash against the audit log of successful publishes. Returns the prior publish if found. Run before publishing to avoid an accidental repost (there is no un-publish). |
| `best_time` | `platform` (string) | `count` (number) | — | Suggest the best times to post on a platform, ranked, in audience-local time. These are general industry windows, not this account's own data. Schedule a suggestion via queue_add with an explicit timezone offset. |
| `brief_schema` | — | `account` (string) | — | Return the per-run content-brief field schema — the single source for guided-mode intake and the future web-UI form. The brief is the per-run delta on top of the persistent brand kit (voice/audience/hashtags); this lists only what a run needs (angle, goal, platforms, schedule, references, constraints) with each field's type, required-ness, options, and which fields the brand kit pre-fills. Pass an account to annotate its brand-kit pre-fills. Use it to drive an optional guided intake instead of asking for everything at once. |
| `workflow_list` | — | `name` (string) | — | List the workflow library — named, reusable workflow starters (weekly-insight, product-update, engagement-spark, content-week) that replace hand-written per-session prompts. Each entry declares its required inputs (brief_schema field keys the user supplies in guided mode, each delegable with "you pick"), the defaults it assumes when un-guided, per-platform format suggestions, and which skills/tools it activates. Pass name to see one entry in full. Use it to offer the user a pick-list at session start (guided mode) or to select an entry yourself from context (un-guided) — say which entry and which defaults you chose. Supervised vs autonomous comes from the brand policy auto_publish at call time, never from the entry. |
| `brand_schema` | — | `account` (string) | — | Return the brand-kit field schema with the current values for an account — the single source for guided brand setup (the brand-setup skill) and the future web-UI settings form. Lists the persistent fields a brand kit holds (voice tone/audience, visual identity: accent/bg/surface/heading/body colors + logo/icon/handle/default-template, hashtags, CTAs, notes) grouped, with type/options/help, which are recommended, and what is already set. Call it to drive guided setup (collect the empty recommended fields one at a time) or to show a brand-settings overview. Writes go through brand_voice(action:"set"). The companion to brief_schema (per-run) — this is the persistent layer. |
| `audit_log` | — | `platform` (string), `status` (string), `source` (string), `limit` (number) | — | Read the publish audit trail: every publish, failure, and dry-run with timestamp, platform, account, content hash, and result. Filter by platform/status/source. |
| `schedule_check` | `scheduled_at` (string) | — | — | Validate and normalize a scheduled_at timestamp to canonical UTC ISO 8601. A timestamp without an explicit timezone is interpreted as the server's local time and flagged with a warning (it becomes ambiguous under hosted/multi-user deployment). Returns the normalized value and whether it is in the past. |
| `asset_list` | — | `query` (string), `source` (string), `tag` (string), `account` (string), `template` (string), `expired` (boolean), `used` (boolean), `limit` (number) | — | List/inspect the asset registry — every media_compose / media_upload output is recorded automatically (URL, content hash, dimensions, rights/expiry, usage per post). Filter by source/tag/account/template/expired/used, or pass query (id, hash, or URL) for one asset's full record. Reuse a registered URL in drafts instead of re-uploading identical media. |
| `asset_update` | `id` (string) | `rights_note` (string), `rights_expires_at` (string), `add_tags` (array), `remove_tags` (array) | — | Set rights/expiry and tags on a registered asset (addressed by id, hash, or URL). A past rights expiry produces a deterministic WARNING in content_check and on the dispatch summary — publishing is never blocked; the judgment stays with you. |

### Observability

| Tool | Required | Optional | Platform limit | Description |
|------|----------|----------|----------------|-------------|
| `rate_limits` | — | — | — | Show rate-limit responses (HTTP 429) observed per platform, tallied from publish errors. Observational only — does not yet gate sending. |
| `analytics_fetch` | `platform` (string), `post_id` (string) | `account` (string) | — | Fetch engagement metrics for a published post and store a timestamped snapshot. Supported: instagram, facebook, threads. Requires the platform post/media ID; to refresh everything at once use analytics_sync. |
| `analytics_sync` | — | `platform` (string), `account` (string), `limit` (number) | — | Refresh everything from the platforms: follower counts, the list of recent posts (including ones not made with Honk), and current metrics for each. Read-only on the platforms. Run this before answering "how are we doing", then read analytics_performance. |
| `analytics_report` | — | `platform` (string), `post_id` (string), `limit` (number) | — | Read stored engagement snapshots, most recent first. Filter by platform or post_id. |
| `analytics_performance` | — | `platform` (string), `account` (string), `limit` (number) | — | How posts are doing: follower counts, reach per platform, each post with reach and interactions, and a template comparison only when there is enough data to support one. If it says reach is too low to compare, tell the user that instead of guessing which post or design works better. Reads stored data; run analytics_sync first for current numbers. |

### Planning

| Tool | Required | Optional | Platform limit | Description |
|------|----------|----------|----------------|-------------|
| `plan_overview` | — | `days` (number), `per_week` (number), `account` (string) | — | Everything needed before planning posts, in one read-only call: what is coming up, what is stuck, free time slots on connected platforms, open ideas, what was said recently, and older posts that could be told again. Start here for "plan my week" or "what should I post". |
| `idea` | — | `action` (string), `text` (string), `source` (string), `id` (string), `status` (string), `account` (string) | — | The user's list of things worth posting about: what they built, broke, learned or disagree with. When they mention something like that, even while talking about something else, offer to save it, in their own words. Planning draws on this list. |
| `campaign` | `action` (string) | `name` (string), `items` (array), `review` (string), `ids` (array), `days` (number), `account` (string) | — | Plan, review and approve a set of posts together. create/add: save posts as drafts, all or nothing; a post without a time gets a free slot. show: every post in full with its problems, results once published, and a review code. approve: schedule the drafts exactly as shown; needs that review code, and only after the user has seen every post and agreed. hold: turn approved posts back into drafts (the stop button). shift: move unsent posts by whole days, which needs approval again. discard: delete the drafts. list: all campaigns. |

### Queue

| Tool | Required | Optional | Platform limit | Description |
|------|----------|----------|----------------|-------------|
| `queue_add` | `platform` (string), `content` (object) | `scheduled_at` (string), `account` (string), `sponsored` (boolean), `draft` (boolean) | — | Add a post to the content queue, optionally scheduled with scheduled_at (a full ISO 8601 date and time with an explicit offset; past or partial dates are refused). A post that breaks a platform rule or the brand policy is refused unless saved with draft:true, and is checked again when it is sent. Scheduled posts go out only while the Honk scheduler is running; the reply warns if it is not. |
| `queue_list` | — | `id` (string), `status` (string), `platform` (string), `campaign` (string) | — | List queued posts, or show one in full with id. "missed" = its time passed while no scheduler was running, held for the user to decide. "unknown" = it was sent but the result was lost, so it may be live. |
| `queue_update` | `id` (string), `updates` (object) | — | — | Edit a queue item that has not been published. Content fields are merged (null removes one). Editing an approved campaign post makes it a draft again. |
| `queue_remove` | `id` (string) | — | — | Remove a post from the queue. |
| `queue_dispatch` | `id` (string) | `force` (boolean), `dry_run` (boolean) | — | Publish a queued post now, regardless of its scheduled_at time. An item is sent at most once: published or in-progress items are refused, and an interrupted X thread continues where it stopped. |

### Media

| Tool | Required | Optional | Platform limit | Description |
|------|----------|----------|----------------|-------------|
| `media_compose` | — | `template` (string), `preview` (boolean), `slides` (array), `headline` (string), `subtext` (string), `kicker` (string), `stat` (string), `label` (string), `context` (string), `items` (array), `quote` (string), `attribution` (string), `code` (string), `cta` (string), `source` (string), `bg_color` (string), `surface` (string), `accent` (string), `heading_color` (string), `body_color` (string), `bg_image_url` (string), `handle` (string), `icon_url` (string), `logo_url` (string), `provider` (string), `account` (string) | — | Render branded images from templates, locally, and return them as a picture plus public URLs ready for the posting tools. Pass slides for a whole carousel in one call. Use preview:true first: it uploads nothing and lets you and the user see the result. Colors, logo, icon and handle come from the brand kit. Text that cannot fit is refused with the reason, never cut off. Templates, 1080×1350 (best for feeds and carousels): cover (big hook, first slide), stat (one number: stat, label, context), list (headline + 2–5 items), quote (quote, attribution), code (headline + code), cta (closing slide: headline, cta), square-tall (headline + body). Others: square-dark and square-news (1080×1080), story-dark (1080×1920), banner-wide (1200×628, link image). |
| `media_upload` | `file_path` (string) | `provider` (string), `account` (string) | — | Upload a local image or video to a public CDN and get its URL for the posting tools. The file becomes public. Anything that is not an image or video is refused. Hosts: cloudinary (images and video), imgbb (images). |

<!-- gen:tools:end -->

**Operating notes:**

- Every publishing tool (and `queue_dispatch`) accepts **`dry_run` (bool)** — validates the payload and previews routing **without sending**, and records a `dry_run` audit entry. Use it to rehearse a post before going live.
- Content-intelligence tools are **credential-free** — use them to prepare and check content before publishing.
- Metrics cover Instagram and Facebook (verified live) and Threads (not yet verified). LinkedIn personal, X, TikTok and Bluesky have none. Run `analytics_sync` before `analytics_performance`.
- Queue status lifecycle: `pending` → `dispatched` → `published` | `failed` | `unknown`. `unknown` means it may be live: check the platform before resending. `missed` means its time passed with no scheduler running and it was not sent.
- Scheduled posts go out only while the scheduler runs (`npm run scheduler`, or `npm run autostart` once on Windows).
- While a non-default brand is active, publish calls and `queue_add` need an explicit `account`.
- Platform enum: `x` `instagram` `tiktok` `facebook` `threads` `linkedin` `bluesky`

See **Platform-Specific Gotchas**, **Return Values by Platform**, and **Queue Content Format by Platform** below for the per-platform detail that isn't in the tool schemas.

## Agent Integration Contract

1. **Always confirm post content with the user before calling any publishing tool.** Show the exact text/URL/caption. Wait for approval.
2. **Never call platform APIs directly.** All publishing must go through the Honk MCP tools.
3. **After publishing, report back:** platform, post URL (where returned), returned ID, timestamp, and any caveats.
4. **Update queue item status after dispatch.** If you used `queue_dispatch`, the tool handles the status transition. Publish a queued item with `queue_dispatch`, never by copying it into a direct publishing tool: the queue would not know it is live.

### Recommended pre-publish flow

1. Cross-posting one idea? `content_adapt(text, platforms)` to get per-platform drafts fitted to limits — then rewrite tone/hashtags per channel.
2. `content_validate(platform, content)` (or call the publish tool with `dry_run: true`) to confirm the payload passes before going live.
3. Unsure credentials are set? `config_doctor` first — it tells you which platforms are publish-ready without revealing secrets.
4. Publish (after user approval), then `audit_log` is the record of what was sent.

## Platform-Specific Gotchas

| Platform | Key constraints |
|----------|----------------|
| **X** | 280 chars hard limit; URLs always 23 chars; emoji above U+FFFF count as 2; threads chain as replies; no silent truncation; text only |
| **Instagram** | JPEG, 4:5 to 1.91:1, up to 20 slides; image URL must be publicly reachable (no localhost, no signed URLs); returns Media ID, not a public URL |
| **TikTok** | Post is async — `tiktok_post_video` returns `publish_id`, not a final status; call `tiktok_check_publish_status` to confirm. Until app passes TikTok audit, `privacy_level` is forced to `SELF_ONLY` regardless of what you pass |
| **Facebook** | Posts to a Page (not personal profile); requires Page access token in env |
| **Threads** | 500 chars; one `topic_tag` instead of hashtags; up to 20 images or a link card; returns ID only |
| **LinkedIn** | Personal profile; 3000 chars; images or a link card, not both; token lasts 60 days; no metrics |
| **Bluesky** | 300 graphemes (not bytes); no OAuth — uses `BLUESKY_IDENTIFIER` + `BLUESKY_APP_PASSWORD`; returns URI + constructable URL `https://bsky.app/profile/<identifier>/post/<id>` |

## Return Values by Platform

| Platform | Publish result | URL available? |
|----------|---------------|----------------|
| X (tweet) | post URL | Yes — `https://x.com/...` |
| X (thread) | first tweet URL | Yes |
| Instagram | Media ID | No direct post URL |
| TikTok | `publish_id` | No — check status separately |
| Facebook | post ID | No direct post URL |
| Threads | post ID | No direct post URL |
| LinkedIn | post URN + URL | Yes |
| Bluesky | URI + constructable URL | Yes |

## Queue Content Format by Platform

```
x tweet:     content: { text: "..." }
x thread:    content: { tweets: ["1/n ...", "2/n ..."] }
instagram:   content: { image_url: "https://...", caption: "..." }   // or image_urls: [...]
tiktok:      content: { video_url: "https://...", caption: "...", privacy_level?: "SELF_ONLY" }
facebook:    content: { message: "...", image_url?: "https://...", image_urls?: [...], link_url?: "..." }
threads:     content: { text: "...", topic_tag?: "...", image_url?: "https://...", link_url?: "..." }
linkedin:    content: { text: "...", image_url?: "https://...", link_url?: "...", link_title?: "..." }
bluesky:     content: { text: "..." }
```
