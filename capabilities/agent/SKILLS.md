# Honk Skill Triggers — Agent

> Trigger → tool mapping. One section per platform. All tools are on the `honk` MCP server.

---

## X (Twitter)

| Trigger phrase | Tool | Required inputs |
|---------------|------|----------------|
| "post to X", "tweet this", "publish to Twitter" | `x_post_tweet` | `text` ≤{{limit:x.text.max}} {{unit:x.text}} |
| "post a thread", "tweet thread" | `x_post_thread` | `tweets: [...]` ordered array |
| "schedule a tweet", "queue for X" | `queue_add` | `platform:"x"`, `content:{text}`, `scheduled_at?` |

Pre-call: count chars (URLs = 23, emoji > U+FFFF = 2). Do not truncate silently.

---

## Instagram

| Trigger phrase | Tool | Required inputs |
|---------------|------|----------------|
| "post to Instagram", "post this photo" | `instagram_post` | `image_url` (public), `caption` |
| "schedule for Instagram", "queue Instagram" | `queue_add` | `platform:"instagram"`, `content:{image_url,caption}`, `scheduled_at?` |

Pre-call: confirm `image_url` is publicly accessible.

---

## TikTok

| Trigger phrase | Tool | Required inputs |
|---------------|------|----------------|
| "post to TikTok", "upload this video" | `tiktok_post_video` | `video_url` (public), `caption` |
| "check TikTok status" | `tiktok_check_publish_status` | `publish_id` |
| "schedule for TikTok", "queue TikTok" | `queue_add` | `platform:"tiktok"`, `content:{video_url,caption,privacy_level?}`, `scheduled_at?` |

Post-call: `tiktok_post_video` is async — always follow up with `tiktok_check_publish_status`. Unaudited apps = `SELF_ONLY` regardless of `privacy_level`.

---

## Facebook

| Trigger phrase | Tool | Required inputs |
|---------------|------|----------------|
| "post to Facebook", "publish to my page" | `facebook_post` | `message` |
| "post photo to Facebook" | `facebook_post` | `message`, `image_url` (public) |
| "schedule for Facebook", "queue Facebook" | `queue_add` | `platform:"facebook"`, `content:{message,image_url?}`, `scheduled_at?` |

---

## Threads

| Trigger phrase | Tool | Required inputs |
|---------------|------|----------------|
| "post to Threads", "publish on Threads" | `threads_post` | `text` ≤{{limit:threads.text.max}} {{unit:threads.text}} |
| "post photo to Threads" | `threads_post` | `text`, `image_url` (public) |
| "schedule for Threads", "queue Threads" | `queue_add` | `platform:"threads"`, `content:{text,topic_tag?,image_url?}`, `scheduled_at?` |

---

## LinkedIn (personal profile)

| Trigger phrase | Tool | Required inputs |
|---------------|------|----------------|
| "post to LinkedIn", "publish on LinkedIn" | `linkedin_post` | `text` ≤{{limit:linkedin.text.max}} {{unit:linkedin.text}} |
| "post photo to LinkedIn" | `linkedin_post` | `text`, `image_url` (public) or `image_urls` |
| "schedule for LinkedIn", "queue LinkedIn" | `queue_add` | `platform:"linkedin"`, `content:{text,image_url?,link_url?}`, `scheduled_at?` |

---

## Bluesky

| Trigger phrase | Tool | Required inputs |
|---------------|------|----------------|
| "post to Bluesky", "publish on Bluesky" | `bluesky_post` | `text` ≤{{limit:bluesky.text.max}} {{unit:bluesky.text}} |
| "schedule for Bluesky", "queue Bluesky" | `queue_add` | `platform:"bluesky"`, `content:{text}`, `scheduled_at?` |

---

## Content Intelligence (credential-free)

| Trigger phrase | Tool | Key inputs |
|---------------|------|------------|
| "validate this post", "will this pass", "check it fits" | `content_validate` | `platform`, `content` |
| "final check before I post this", "run the full pre-publish report" | `content_check` | `platform`, `content`, `account?`, `sponsored?`, `scheduled_at?` |
| "preview without posting", "dry run", "rehearse the post" | any publish tool **or** `queue_dispatch` with `dry_run: true` | + `dry_run: true` |
| "adapt this for all platforms", "fit this everywhere", "make X/Bluesky versions" | `content_adapt` | `text`, `platforms?` |
| "is my setup ready", "which platforms are configured", "check credentials" | `config_doctor` | — |
| "show the audit log", "what did we publish", "what failed" | `audit_log` | `platform?`, `status?`, `source?`, `limit?` |
| "check this schedule time", "normalize this timestamp" | `schedule_check` | `scheduled_at` |
| "have we posted this before", "check for a duplicate" | `duplicate_check` | `platform`, `content`, `within_hours?` |
| "when should I post this", "best time to post" | `best_time` | `platform`, `count?`, `account?` |
| "tag this link", "add UTM params" | `link_tag` | `url`, `params?`, `platform?`, `account?` |

`content_check` is the one-call final gate (folds in `content_validate` + `duplicate_check` +
`schedule_check` + policy) — prefer it over calling the granular tools separately right
before publishing. `content_adapt` returns ready-to-post `content` per platform but does
only length-fitting (thread-split, grapheme truncation). Rewrite tone/hashtags yourself,
then `content_validate`/`content_check` or `dry_run` before publishing.

---

## Brand, Visuals & Guided Setup (credential-free)

| Trigger phrase | Tool | Key inputs |
|---------------|------|------------|
| "set up my brand", "brand setup", "configure my brand kit" | `brand_schema` → `brand_voice` | walk the schema, then `action:"set"` |
| "show my brand kit", "what's my brand voice/identity" | `brand_voice` | `action:"get"` |
| "save this as my brand voice/colors" | `brand_voice` | `action:"set"`, `profile:{…}` (dotted paths) |
| "what fields does a content brief need" | `brief_schema` | `account?` |
| "what workflows are available", "pick a workflow" | `workflow_list` | `name?` |
| "who's connected", "show the account profile/handle" | `account_info` | `platform`, `account?`, `seed_brand_kit?` |
| "make a graphic", "compose an image", "branded image for this" | `media_compose` | `template`, its fields, `preview: true` first |
| "make a carousel", "turn this into slides" | `media_compose` | `slides: [{template, …}, …]`, `preview: true` first |
| "upload this image/file", "get a public URL for this" | `media_upload` | `file_path` (local absolute path), `provider?`, `account?` |

`media_compose` defaults colors/logo/icon/handle/default-template from the brand kit's `visual` block — set them once via `brand_voice`/the `brand-setup` skill instead of per call. If the kit is empty, offer guided setup first (`brand_schema`). Heading/body colors left unset derive from the background for legibility. `brief_schema` is the per-run companion to `brand_schema` (persistent) — see the `idea-input` skill.

---

## Asset Registry (credential-free)

| Trigger phrase | Tool | Key inputs |
|---------------|------|------------|
| "show my assets", "what images have we used", "find that image" | `asset_list` | `source?`, `tag?`, `account?`, `template?`, `expired?`, `used?`, `query?` |
| "update rights/tags on this asset" | `asset_update` | `id`, `rights_note?`, `rights_expires_at?`, `add_tags?`, `remove_tags?` |

Every `media_compose`/`media_upload` output is auto-registered — these tools are for querying/annotating the registry, not producing new assets.

---

## Observability

| Trigger phrase | Tool | Key inputs |
|---------------|------|------------|
| "are we rate limited", "show 429s" | `rate_limits` | — |
| "how are we doing", "refresh the numbers" | `analytics_sync` → `analytics_performance` | `platform?`, `account?` |
| "fetch analytics", "how did this post do" | `analytics_fetch` | `platform` (ig/fb/threads), `post_id` |
| "show engagement", "analytics report" | `analytics_report` | `platform?`, `post_id?`, `limit?` |
| "what's working", "performance rollup" | `analytics_performance` | `platform?`, `account?`, `limit?` |

IG and FB metrics are verified against the live API; Threads metrics are not yet. LinkedIn
(personal), X, TikTok and Bluesky have no metrics here. When the report says reach is too low
to compare posts, tell the user that; don't name a "best" post or template anyway.

---

## Planning

| Trigger phrase | Tool | Key inputs |
|---------------|------|------------|
| "plan my week", "what should I post", "fill my calendar" | `plan_overview` | `days?`, `per_week?`, `account?` |
| "remember this for a post", or the user mentions something worth telling | `idea` | `action: "add"`, `text`, `source?` |
| "save these posts as a plan" | `campaign` | `action: "create"`, `name`, `items`, `account` |
| "looks good, schedule them" | `campaign` | `action: "approve"`, `name`, `review` (from `show`) |
| "stop everything" | `campaign` | `action: "hold"`, `name` |
| "move it all by a week" | `campaign` | `action: "shift"`, `name`, `days` |

Campaign posts are always saved as drafts. Before `approve`, show the user every post in full. The
review code stands for exactly what `show` printed; when it stops matching, show the posts again
instead of fetching a new code. Ask for the user's own experience before drafting, and never invent it.

---

## Queue Management

| Trigger phrase | Tool | Key inputs |
|---------------|------|------------|
| "show my queue", "what's queued" | `queue_list` | `id?`, `status?`, `platform?` |
| "add to queue" | `queue_add` | `platform`, `content`, `scheduled_at?` |
| "dispatch this post", "publish now from queue" | `queue_dispatch` | `id`, `dry_run?`, `force?` |
| "preview a queued item" | `queue_dispatch` | `id`, `dry_run: true` |
| "update queue item", "reschedule" | `queue_update` | `id`, `updates` |
| "remove from queue", "cancel queued post" | `queue_remove` | `id` |

Queue item ID format: `q_<timestamp>_<5-char-random>`

Status lifecycle: `draft` → `pending` → `dispatched` → `published` | `failed` | `unknown`; or `pending` → `missed`

- `missed`: its time passed while no scheduler was running. It was not sent. Ask the user what to do.
- `unknown`: it was sent but the answer was lost, so it may be live. Check the platform first. Live:
  `queue_update(status:"published")`. Not live: `queue_dispatch(force: true)`. Never resend on a guess.

Scheduled items go out only while the scheduler is running. Pass on the warning when a tool shows it.

---

## Multi-Platform Campaign

Trigger: "post everywhere", "cross-post this", "publish to all platforms"

1. `content_adapt(text, platforms)` to get a per-platform draft fitted to each limit (auto X thread-split, Bluesky truncation). Rewrite tone/hashtags per channel.
2. Several posts or a scheduled set: save them with `campaign(action: "create")` and approve them together (see *Planning*). For one post now: `queue_add` for each platform.
3. Confirm all queue items with user before dispatching. Optionally `queue_dispatch(id, dry_run: true)` to preview each.
4. `queue_dispatch` each in order: x → instagram → tiktok → facebook → threads → linkedin → bluesky
5. Report results per platform (see CONTEXT.md for what each platform returns). `audit_log` is the durable record.
