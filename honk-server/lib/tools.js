import { PLATFORMS } from './specs.js';
const DRY_RUN_PROP = { type: 'boolean', description: 'If true, validate and preview the post without publishing. Records a dry_run audit entry.' };
// Channels without a verified live publish say so in the tool description.
const LIVE_UNVERIFIED = ' [Experimental: never verified against the live API — no credentials available. Adapter is unit/smoke-tested only.]';
const ACCOUNT_PROP = { type: 'string', description: 'Brand account to publish as; sets both the credentials and the brand policy. Required while a non-default brand is active. Use "default" for the default account.' };
const READ_ACCOUNT_PROP = { type: 'string', description: 'Brand account. Omit for the active brand; "default" for the default account.' };
const SPONSORED_PROP = { type: 'boolean', description: 'Mark this as a sponsored/paid post. Enforces the brand kit\'s required sponsored disclosures (policy.disclosures.sponsored) — a missing one blocks publishing.' };
export const TOOLS = [
    // ── X (Twitter) ──────────────────────────────────────────────────────────
    {
        name: 'x_post_tweet',
        description: 'Post a single tweet to X (Twitter). Max 280 characters (a link counts as 23, emoji as 2). Text only.' + LIVE_UNVERIFIED,
        inputSchema: {
            type: 'object',
            properties: {
                text: { type: 'string', description: 'Tweet text (max 280 chars)' },
                account: ACCOUNT_PROP,
                dry_run: DRY_RUN_PROP,
                sponsored: SPONSORED_PROP,
            },
            required: ['text'],
        },
    },
    {
        name: 'x_post_thread',
        description: 'Post a thread of tweets to X. Each array item is one tweet, chained as replies.' + LIVE_UNVERIFIED,
        inputSchema: {
            type: 'object',
            properties: {
                tweets: { type: 'array', items: { type: 'string' }, description: 'Ordered array of tweet texts' },
                account: ACCOUNT_PROP,
                dry_run: DRY_RUN_PROP,
                sponsored: SPONSORED_PROP,
            },
            required: ['tweets'],
        },
    },
    // ── Instagram ─────────────────────────────────────────────────────────────
    {
        name: 'instagram_post',
        description: 'Post to Instagram. Provide image_url for a single image, OR image_urls (2–20 public URLs) for a carousel. Requires publicly accessible image URL(s).',
        inputSchema: {
            type: 'object',
            properties: {
                image_url: { type: 'string', description: 'Public image URL (single-image post)' },
                image_urls: { type: 'array', items: { type: 'string' }, description: 'Ordered 2–20 public image URLs (carousel post). Use instead of image_url.' },
                caption: { type: 'string', description: 'Caption text including hashtags' },
                alt_text: { type: 'string', description: 'Accessibility alt text for a single-image post (describe the image for screen readers).' },
                alt_texts: { type: 'array', items: { type: 'string' }, description: 'Per-slide alt text for a carousel — one entry per image_urls item, in order.' },
                first_comment: { type: 'string', description: 'Text posted as the first comment right after publishing (e.g. hashtags or a link kept out of the caption). Best-effort — if it fails, the post stays live.' },
                account: ACCOUNT_PROP,
                dry_run: DRY_RUN_PROP,
                sponsored: SPONSORED_PROP,
            },
            required: ['caption'],
        },
    },
    // ── TikTok ────────────────────────────────────────────────────────────────
    {
        name: 'tiktok_post_video',
        description: 'Post a video to TikTok (PULL_FROM_URL). Until your app passes audit, posts land as private/self-only regardless of privacy_level.' + LIVE_UNVERIFIED,
        inputSchema: {
            type: 'object',
            properties: {
                video_url: { type: 'string', description: 'Public video URL (mp4/mov/webm, 3–600s, max 4GB)' },
                caption: { type: 'string', description: 'Caption/title including hashtags' },
                privacy_level: {
                    type: 'string',
                    description: 'Visibility. Defaults to SELF_ONLY (required for unaudited apps).',
                    enum: ['PUBLIC_TO_EVERYONE', 'MUTUAL_FOLLOW_FRIENDS', 'FOLLOWER_OF_CREATOR', 'SELF_ONLY'],
                },
                account: ACCOUNT_PROP,
                dry_run: DRY_RUN_PROP,
                sponsored: SPONSORED_PROP,
            },
            required: ['video_url', 'caption'],
        },
    },
    {
        name: 'tiktok_check_publish_status',
        description: 'Check the async publish status of a TikTok video post.' + LIVE_UNVERIFIED,
        inputSchema: {
            type: 'object',
            properties: {
                publish_id: { type: 'string', description: 'publish_id from tiktok_post_video' },
                account: { type: 'string', description: "Named account (e.g. 'brand'). Must match the account used when posting." },
            },
            required: ['publish_id'],
        },
    },
    // ── Facebook ──────────────────────────────────────────────────────────────
    {
        name: 'facebook_post',
        description: 'Post to a Facebook Page feed. Add one image, several images (image_urls), or a link preview (link_url).',
        inputSchema: {
            type: 'object',
            properties: {
                message: { type: 'string', description: 'Post text / photo caption' },
                image_url: { type: 'string', description: 'Optional public image URL' },
                image_urls: { type: 'array', items: { type: 'string' }, description: '2–10 public image URLs for a multi-photo post. Use instead of image_url.' },
                link_url: { type: 'string', description: 'Link to show as a preview card. Not together with images.' },
                alt_text: { type: 'string', description: 'Alt text for image_url.' },
                alt_texts: { type: 'array', items: { type: 'string' }, description: 'One alt text per image_urls item, in order.' },
                first_comment: { type: 'string', description: 'Text posted as the first comment right after publishing. Best-effort — if it fails, the post stays live.' },
                account: ACCOUNT_PROP,
                dry_run: DRY_RUN_PROP,
                sponsored: SPONSORED_PROP,
            },
            required: ['message'],
        },
    },
    // ── Threads ───────────────────────────────────────────────────────────────
    {
        name: 'threads_post',
        description: 'Post to Threads: text, one image, a 2–20 image carousel, or a link card.' + LIVE_UNVERIFIED,
        inputSchema: {
            type: 'object',
            properties: {
                text: { type: 'string', description: 'Post text (max 500 characters; emoji count as several)' },
                topic_tag: { type: 'string', description: 'One topic (1–50 characters, no "." or "&"). Threads shows the post to people following that topic.' },
                image_url: { type: 'string', description: 'Optional public image URL (JPEG or PNG)' },
                image_urls: { type: 'array', items: { type: 'string' }, description: '2–20 public image URLs for a carousel. Use instead of image_url.' },
                alt_text: { type: 'string', description: 'Alt text for image_url.' },
                alt_texts: { type: 'array', items: { type: 'string' }, description: 'One alt text per image_urls item, in order.' },
                link_url: { type: 'string', description: 'Link to show as a preview card. Text posts only.' },
                reply_to_id: { type: 'string', description: 'Threads post ID to reply to, e.g. to continue your own thread.' },
                reply_control: { type: 'string', description: 'Who can reply. Default everyone.', enum: ['everyone', 'accounts_you_follow', 'mentioned_only', 'parent_post_author_only', 'followers_only'] },
                account: ACCOUNT_PROP,
                dry_run: DRY_RUN_PROP,
                sponsored: SPONSORED_PROP,
            },
            required: ['text'],
        },
    },
    // ── LinkedIn ──────────────────────────────────────────────────────────────
    {
        name: 'linkedin_post',
        description: 'Post to your personal LinkedIn profile: text, one image, 2–20 images, or a link card. LinkedIn offers no metrics for personal posts without special approval.' + LIVE_UNVERIFIED,
        inputSchema: {
            type: 'object',
            properties: {
                text: { type: 'string', description: 'Post text (max 3000 characters). Hashtags work; formatting characters are escaped for you.' },
                image_url: { type: 'string', description: 'Optional public image URL (JPEG, PNG or GIF)' },
                image_urls: { type: 'array', items: { type: 'string' }, description: '2–20 public image URLs. Use instead of image_url.' },
                alt_text: { type: 'string', description: 'Alt text for image_url.' },
                alt_texts: { type: 'array', items: { type: 'string' }, description: 'One alt text per image_urls item, in order.' },
                link_url: { type: 'string', description: 'Link to show as a card. Not together with images.' },
                link_title: { type: 'string', description: 'Card title. LinkedIn does not read it from the page.' },
                first_comment: { type: 'string', description: 'Posted as the first comment right after publishing. Best-effort.' },
                account: ACCOUNT_PROP,
                dry_run: DRY_RUN_PROP,
                sponsored: SPONSORED_PROP,
            },
            required: ['text'],
        },
    },
    // ── Bluesky ───────────────────────────────────────────────────────────────
    {
        name: 'bluesky_post',
        description: 'Post text to Bluesky via the AT Protocol. No OAuth — just an app password.' + LIVE_UNVERIFIED,
        inputSchema: {
            type: 'object',
            properties: {
                text: { type: 'string', description: 'Post text (max 300 graphemes)' },
                account: ACCOUNT_PROP,
                dry_run: DRY_RUN_PROP,
                sponsored: SPONSORED_PROP,
            },
            required: ['text'],
        },
    },
    // ── Content intelligence ───────────────────────────────────────────────────
    {
        name: 'content_validate',
        description: 'Validate a post payload against a platform\'s rules (length, required fields, media) AND the brand kit\'s content policy (required disclosures, banned-topic reminders) without publishing. Returns blocking errors, warnings, and policy notes. Use before queuing or posting.',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Target platform', enum: PLATFORMS },
                content: { type: 'object', description: 'Platform-specific content fields (same shape as the posting tools)' },
                account: READ_ACCOUNT_PROP,
                sponsored: SPONSORED_PROP,
            },
            required: ['platform', 'content'],
        },
    },
    {
        name: 'content_check',
        description: 'One-call pre-publish report — runs every deterministic gate at once (platform rules + brand policy/disclosures, duplicate guard vs recent publishes, schedule sanity if scheduled_at is given) and returns a single pass/warn/block verdict, followed by the agent-judged checklist (structure, image-text coherence, followable sourcing, right account, brand fit, user confirmation) the server cannot verify. Use it as the final review before queue_add or publishing instead of calling content_validate + duplicate_check + schedule_check separately. A block here WILL be enforced by the dispatch gate; warnings are yours to resolve or accept deliberately.',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Target platform', enum: PLATFORMS },
                content: { type: 'object', description: 'Platform-specific content fields (same shape as the posting tools)' },
                account: READ_ACCOUNT_PROP,
                sponsored: SPONSORED_PROP,
                scheduled_at: { type: 'string', description: 'Optional intended publish time (ISO 8601) — adds timezone/past-time sanity warnings.' },
                within_hours: { type: 'number', description: 'Duplicate-guard window in hours (default 168 = 7 days).' },
            },
            required: ['platform', 'content'],
        },
    },
    {
        name: 'content_adapt',
        description: 'Fit one source text to multiple platforms\' hard limits: auto-splits a long post into an X thread, grapheme-truncates for Bluesky, etc. Returns ready-to-post content per platform plus warnings. This handles the deterministic length-fitting only — rewrite tone/hashtags yourself before posting.',
        inputSchema: {
            type: 'object',
            properties: {
                text: { type: 'string', description: 'Source text to adapt' },
                platforms: { type: 'array', items: { type: 'string', enum: PLATFORMS }, description: 'Target platforms. Omit for all.' },
            },
            required: ['text'],
        },
    },
    {
        name: 'config_doctor',
        description: 'Report which platforms and named accounts have credentials configured (by env-var presence only — never reveals values), plus media providers. Use to check setup before publishing.',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'account_info',
        description: "Fetch the connected account profile (handle, display name, avatar URL) for a platform. Read-only — confirms which account is wired up and supplies branding assets. Also the quickest test that credentials work. Pass seed_brand_kit:true to merge the fetched handle + avatar URL into that same account's brand kit.",
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Platform to query', enum: ['instagram', 'facebook', 'threads', 'linkedin'] },
                account: READ_ACCOUNT_PROP,
                seed_brand_kit: { type: 'boolean', description: "If true, fetch the profile picture, re-upload it to your configured image provider (imgbb/Cloudinary) for a permanent URL, then merge handle + icon_url into that account's visual block. Falls back to the raw API URL if no provider is configured. logo_url is not touched — set it explicitly via brand_voice." },
            },
            required: ['platform'],
        },
    },
    {
        name: 'brand_voice',
        description: 'Get or set the brand kit, and manage multiple brand accounts — a persistent profile (voice: tone, audience, hashtag sets, emoji/banned-word policy, CTA library, UTM rules; plus a visual identity block: accent/bg/surface/heading/body colors, logo, icon, handle, default template; plus per-platform voice deltas; plus named audience segments; plus a content policy: banned topics, required disclosures, auto-publish) that the content skills read so drafts match your voice, composed images match your look, and posts respect your guardrails without re-specifying it each time. Per account (omit account for the default). Content config, not secrets. Call with action:"get" first to see the current profile; if it is empty, offer guided setup (see brand_schema / the brand-setup skill). Pass a platform and/or audience with action:"get" to see the effective voice resolved for it (base merged with audience-segment, then per-platform, overrides — precedence base ▸ audience ▸ platform). Multi-brand: action:"list" enumerates accounts (brand profiles + credentialed accounts) and marks the active one; action:"use" sets the active account (reads default to it — get/brand_schema — but publishing stays explicit, so always confirm the brand before posting); action:"clone" copies a profile to a new account key (to:) as a starting point.',
        inputSchema: {
            type: 'object',
            properties: {
                action: { type: 'string', description: 'get (default) reads the profile; set writes one; clear removes it; list enumerates accounts (marking the active one); use sets the active account; clone copies a profile to a new account (to:).', enum: ['get', 'set', 'clear', 'list', 'use', 'clone'] },
                profile: { type: 'object', description: 'For action:set — the fields to write, deep-merged into the stored profile (nested objects merge; arrays/scalars replace). Shape: { voice:{tone,audience,register,emoji_policy,banned_words[],do[],dont[]}, hashtags:{default[],sets{}}, cta[], visual:{accent,bg_color,surface,heading_color,body_color,logo_url,icon_url,handle,default_template}, links:{utm_defaults{},shortener}, platforms:{ <platform>:{tone,register,emoji_policy,audience,hashtags[],cta[]} }, audiences:{ <name>:{tone,register,emoji_policy,hashtags[],cta[]} }, policy:{banned_topics[],disclosures:{always[],sponsored[]},auto_publish}, notes }. The visual block is the brand identity media_compose defaults from; platforms holds per-platform voice deltas and audiences holds named audience segments (a set value replaces the base; a segment can NOT set audience — selecting it IS the audience); policy holds content guardrails — disclosures.always tokens warn when missing, disclosures.sponsored tokens error on a sponsored post, banned_topics are agent-judged reminders, auto_publish:false keeps the always-confirm rule.' },
                replace: { type: 'boolean', description: 'For action:set — overwrite the whole profile instead of deep-merging.' },
                account: { type: 'string', description: "Named account (e.g. 'brand'). For set/clear/clone it is the explicit target (omit = default). For use it is the account to activate (omit = reset to default). For get/brand_schema, omit to use the ACTIVE account (set via action:\"use\"), else the default." },
                to: { type: 'string', description: 'For action:clone — the new account key to copy the profile into (must not already have a profile). The source is `account` (omit = default).' },
                platform: { type: 'string', description: 'For action:get — resolve the effective voice for this platform (base merged with profile.platforms overrides), marking which fields each layer changed. Combine with audience. Omit to get the raw full profile.', enum: PLATFORMS },
                audience: { type: 'string', description: 'For action:get — resolve a named audience segment (from profile.audiences) over the base voice; combine with platform (precedence base ▸ audience ▸ platform). A name with no matching segment falls back to the base and is flagged. Omit for no audience layer.' },
            },
        },
    },
    {
        name: 'link_tag',
        description: 'Add UTM/campaign query params to a URL for click attribution. Merges the brand kit\'s links.utm_defaults under your overrides; a value containing {platform} is substituted with the given platform. Returns the tagged URL. Deterministic, credential-free.',
        inputSchema: {
            type: 'object',
            properties: {
                url: { type: 'string', description: 'The URL to tag.' },
                params: { type: 'object', description: 'Query params to add/override, e.g. { utm_campaign: "launch", utm_medium: "social" }. Merged over the brand kit defaults.' },
                platform: { type: 'string', description: 'Optional — substituted wherever a param value contains the literal {platform} (e.g. a utm_source default of "{platform}").' },
                account: READ_ACCOUNT_PROP,
            },
            required: ['url'],
        },
    },
    {
        name: 'duplicate_check',
        description: 'Check whether identical content was already published to a platform recently — matches the content hash against the audit log of successful publishes. Returns the prior publish if found. Run before publishing to avoid an accidental repost (there is no un-publish).',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Target platform', enum: PLATFORMS },
                content: { type: 'object', description: 'Platform-specific content fields (same shape as the posting tool)' },
                account: READ_ACCOUNT_PROP,
                within_hours: { type: 'number', description: 'Lookback window in hours. Default 168 (7 days).' },
            },
            required: ['platform', 'content'],
        },
    },
    {
        name: 'best_time',
        description: 'Suggest the best times to post on a platform, ranked, in audience-local time. These are general industry windows, not this account\'s own data. Schedule a suggestion via queue_add with an explicit timezone offset.',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Target platform', enum: PLATFORMS },
                count: { type: 'number', description: 'How many ranked windows to return. Default 3.' },
            },
            required: ['platform'],
        },
    },
    {
        name: 'brief_schema',
        description: 'Return the per-run content-brief field schema — the single source for guided-mode intake and the future web-UI form. The brief is the per-run delta on top of the persistent brand kit (voice/audience/hashtags); this lists only what a run needs (angle, goal, platforms, schedule, references, constraints) with each field\'s type, required-ness, options, and which fields the brand kit pre-fills. Pass an account to annotate its brand-kit pre-fills. Use it to drive an optional guided intake instead of asking for everything at once.',
        inputSchema: {
            type: 'object',
            properties: {
                account: { type: 'string', description: 'Brand-kit account to resolve pre-filled defaults from (optional; omit for the default account).' },
            },
        },
    },
    {
        name: 'workflow_list',
        description: 'List the workflow library — named, reusable workflow starters (weekly-insight, product-update, engagement-spark, content-week) that replace hand-written per-session prompts. Each entry declares its required inputs (brief_schema field keys the user supplies in guided mode, each delegable with "you pick"), the defaults it assumes when un-guided, per-platform format suggestions, and which skills/tools it activates. Pass name to see one entry in full. Use it to offer the user a pick-list at session start (guided mode) or to select an entry yourself from context (un-guided) — say which entry and which defaults you chose. Supervised vs autonomous comes from the brand policy auto_publish at call time, never from the entry.',
        inputSchema: {
            type: 'object',
            properties: {
                name: { type: 'string', description: 'Show a single workflow entry in full (e.g. "weekly-insight"). Omit to list all.' },
            },
        },
    },
    {
        name: 'brand_schema',
        description: 'Return the brand-kit field schema with the current values for an account — the single source for guided brand setup (the brand-setup skill) and the future web-UI settings form. Lists the persistent fields a brand kit holds (voice tone/audience, visual identity: accent/bg/surface/heading/body colors + logo/icon/handle/default-template, hashtags, CTAs, notes) grouped, with type/options/help, which are recommended, and what is already set. Call it to drive guided setup (collect the empty recommended fields one at a time) or to show a brand-settings overview. Writes go through brand_voice(action:"set"). The companion to brief_schema (per-run) — this is the persistent layer.',
        inputSchema: {
            type: 'object',
            properties: {
                account: { type: 'string', description: 'Brand-kit account to read current values from (optional; omit for the default account).' },
            },
        },
    },
    {
        name: 'audit_log',
        description: 'Read the publish audit trail: every publish, failure, and dry-run with timestamp, platform, account, content hash, and result. Filter by platform/status/source.',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Filter by platform' },
                status: { type: 'string', description: 'Filter by status', enum: ['published', 'failed', 'unknown', 'dry_run'] },
                source: { type: 'string', description: 'Filter by source', enum: ['direct', 'queue', 'scheduler'] },
                limit: { type: 'number', description: 'Max entries to return (most recent first). Default 50.' },
            },
        },
    },
    {
        name: 'schedule_check',
        description: 'Validate and normalize a scheduled_at timestamp to canonical UTC ISO 8601. A timestamp without an explicit timezone is interpreted as the server\'s local time and flagged with a warning (it becomes ambiguous under hosted/multi-user deployment). Returns the normalized value and whether it is in the past.',
        inputSchema: {
            type: 'object',
            properties: {
                scheduled_at: { type: 'string', description: 'ISO 8601 datetime with explicit timezone, e.g. 2026-06-15T09:00:00-04:00 or 2026-06-15T13:00:00Z' },
            },
            required: ['scheduled_at'],
        },
    },
    // ── Observability ──────────────────────────────────────────────────────────
    {
        name: 'rate_limits',
        description: 'Show rate-limit responses (HTTP 429) observed per platform, tallied from publish errors. Observational only — does not yet gate sending.',
        inputSchema: { type: 'object', properties: {} },
    },
    {
        name: 'analytics_fetch',
        description: 'Fetch engagement metrics for a published post and store a timestamped snapshot. Supported: instagram, facebook, threads. Requires the platform post/media ID; to refresh everything at once use analytics_sync.',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Platform the post was published to', enum: ['instagram', 'facebook', 'threads'] },
                post_id: { type: 'string', description: 'Platform post/media ID returned at publish time' },
                account: READ_ACCOUNT_PROP,
            },
            required: ['platform', 'post_id'],
        },
    },
    {
        name: 'analytics_sync',
        description: 'Refresh everything from the platforms: follower counts, the list of recent posts (including ones not made with Honk), and current metrics for each. Read-only on the platforms. Run this before answering "how are we doing", then read analytics_performance.',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Only this platform. Omit for all connected ones.', enum: ['instagram', 'facebook', 'threads'] },
                account: { type: 'string', description: 'Only this account ("default" for the default one). Omit for all.' },
                limit: { type: 'number', description: 'Recent posts per account. Default 25, max 50.' },
            },
        },
    },
    {
        name: 'analytics_report',
        description: 'Read stored engagement snapshots, most recent first. Filter by platform or post_id.',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Filter by platform' },
                post_id: { type: 'string', description: 'Filter by post/media ID' },
                limit: { type: 'number', description: 'Max snapshots to return. Default 50.' },
            },
        },
    },
    {
        name: 'analytics_performance',
        description: 'How posts are doing: follower counts, reach per platform, each post with reach and interactions, and a template comparison only when there is enough data to support one. If it says reach is too low to compare, tell the user that instead of guessing which post or design works better. Reads stored data; run analytics_sync first for current numbers.',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Filter by platform' },
                account: { type: 'string', description: "Named account. Omit for all." },
                limit: { type: 'number', description: 'Max posts to list in the by-post ranking. Default 20.' },
            },
        },
    },
    // ── Queue ─────────────────────────────────────────────────────────────────
    {
        name: 'queue_add',
        description: 'Add a post to the content queue, optionally scheduled with scheduled_at (a full ISO 8601 date and time with an explicit offset; past or partial dates are refused). A post that breaks a platform rule or the brand policy is refused unless saved with draft:true, and is checked again when it is sent. Scheduled posts go out only while the Honk scheduler is running; the reply warns if it is not.',
        inputSchema: {
            type: 'object',
            properties: {
                platform: { type: 'string', description: 'Target platform', enum: PLATFORMS },
                content: { type: 'object', description: 'Platform-specific content fields (same as the direct posting tools)' },
                scheduled_at: { type: 'string', description: 'Optional ISO 8601 datetime to schedule publishing. Include the offset, e.g. 2027-06-15T09:00:00-04:00; without one it is read as this computer\'s local time.' },
                account: ACCOUNT_PROP,
                sponsored: SPONSORED_PROP,
                draft: { type: 'boolean', description: 'Save as a draft (status "draft") — held for review and never auto-dispatched by the scheduler. Promote later with queue_update(status:"pending") or publish directly with queue_dispatch.' },
            },
            required: ['platform', 'content'],
        },
    },
    {
        name: 'queue_list',
        description: 'List queued posts, or show one in full with id. "missed" = its time passed while no scheduler was running, held for the user to decide. "unknown" = it was sent but the result was lost, so it may be live.',
        inputSchema: {
            type: 'object',
            properties: {
                id: { type: 'string', description: 'Show this item in full (content, account, error, result).' },
                status: { type: 'string', description: 'Filter by status', enum: ['draft', 'pending', 'dispatched', 'published', 'failed', 'missed', 'unknown'] },
                platform: { type: 'string', description: 'Filter by platform', enum: PLATFORMS },
                campaign: { type: 'string', description: 'Filter by campaign name' },
            },
        },
    },
    {
        name: 'queue_update',
        description: 'Edit a queue item that has not been published. Content fields are merged (null removes one). Editing an approved campaign post makes it a draft again.',
        inputSchema: {
            type: 'object',
            properties: {
                id: { type: 'string', description: 'Queue item ID' },
                updates: { type: 'object', description: 'Any of: content (fields to change), scheduled_at (null to unschedule), account, sponsored, status. Status moves: draft↔pending; failed or missed → pending or draft; unknown → published (you checked it is live) or draft.' },
            },
            required: ['id', 'updates'],
        },
    },
    {
        name: 'queue_remove',
        description: 'Remove a post from the queue.',
        inputSchema: {
            type: 'object',
            properties: { id: { type: 'string', description: 'Queue item ID' } },
            required: ['id'],
        },
    },
    {
        name: 'queue_dispatch',
        description: 'Publish a queued post now, regardless of its scheduled_at time. An item is sent at most once: published or in-progress items are refused, and an interrupted X thread continues where it stopped.',
        inputSchema: {
            type: 'object',
            properties: {
                id: { type: 'string', description: 'Queue item ID' },
                force: { type: 'boolean', description: 'Resend an item whose status is unknown. Only after checking on the platform that it is not live.' },
                dry_run: DRY_RUN_PROP,
            },
            required: ['id'],
        },
    },
    // ── Planning (INIT-026) ───────────────────────────────────────────────────
    {
        name: 'plan_overview',
        description: 'Everything needed before planning posts, in one read-only call: what is coming up, what is stuck, free time slots on connected platforms, open ideas, what was said recently, and older posts that could be told again. Start here for "plan my week" or "what should I post".',
        inputSchema: {
            type: 'object',
            properties: {
                days: { type: 'number', description: 'How far ahead to look, 1 to 60. Default 14.' },
                per_week: { type: 'number', description: 'Most posts per platform and week when proposing slots, 1 to 7. Default 3.' },
                account: READ_ACCOUNT_PROP,
            },
        },
    },
    {
        name: 'idea',
        description: 'The user\'s list of things worth posting about: what they built, broke, learned or disagree with. When they mention something like that, even while talking about something else, offer to save it, in their own words. Planning draws on this list.',
        inputSchema: {
            type: 'object',
            properties: {
                action: { type: 'string', description: 'Default list.', enum: ['add', 'list', 'update'] },
                text: { type: 'string', description: 'add/update: what happened or what they think, with the concrete details and numbers.' },
                source: { type: 'string', description: 'add/update: link or reference that backs it up.' },
                id: { type: 'string', description: 'update: idea ID.' },
                status: { type: 'string', description: 'update: new status. list: filter (default open).', enum: ['open', 'used', 'dropped'] },
                account: READ_ACCOUNT_PROP,
            },
        },
    },
    {
        name: 'campaign',
        description: 'Plan, review and approve a set of posts together. create/add: save posts as drafts, all or nothing; a post without a time gets a free slot. show: every post in full with its problems, results once published, and a review code. approve: schedule the drafts exactly as shown; needs that review code, and only after the user has seen every post and agreed. hold: turn approved posts back into drafts (the stop button). shift: move unsent posts by whole days, which needs approval again. discard: delete the drafts. list: all campaigns.',
        inputSchema: {
            type: 'object',
            properties: {
                action: { type: 'string', enum: ['create', 'add', 'show', 'approve', 'hold', 'shift', 'discard', 'list'] },
                name: { type: 'string', description: 'Campaign name, e.g. "january-week-1". Needed for everything except list.' },
                items: { type: 'array', items: { type: 'object' }, description: 'create/add: 1 to 50 posts, each { platform, content (same fields as the posting tool), scheduled_at? (ISO 8601 with offset), sponsored?, idea_id? (marks that idea as used), recycled_from? (post_id this one reworks) }.' },
                review: { type: 'string', description: 'approve: the code from the latest show.' },
                ids: { type: 'array', items: { type: 'string' }, description: 'show/approve/hold/shift/discard: only these queue items. Use the same ids for show and approve.' },
                days: { type: 'number', description: 'shift: days to move by; negative moves earlier.' },
                account: ACCOUNT_PROP,
            },
            required: ['action'],
        },
    },
    // ── Media ─────────────────────────────────────────────────────────────────
    {
        name: 'media_compose',
        description: 'Render branded images from templates, locally, and return them as a picture plus public URLs ready for the posting tools. Pass slides for a whole carousel in one call. Use preview:true first: it uploads nothing and lets you and the user see the result. Colors, logo, icon and handle come from the brand kit. Text that cannot fit is refused with the reason, never cut off.\n'
            + 'Templates, 1080×1350 (best for feeds and carousels): cover (big hook, first slide), stat (one number: stat, label, context), list (headline + 2–5 items), quote (quote, attribution), code (headline + code), cta (closing slide: headline, cta), square-tall (headline + body). Others: square-dark and square-news (1080×1080), story-dark (1080×1920), banner-wide (1200×628, link image).',
        inputSchema: {
            type: 'object',
            properties: {
                template: { type: 'string', description: 'Template ID. Omit to use the brand kit default. Slides may each name their own.', enum: ['cover', 'stat', 'list', 'quote', 'code', 'cta', 'square-tall', 'square-dark', 'square-news', 'story-dark', 'banner-wide'] },
                preview: { type: 'boolean', description: 'Render and show the image without uploading it.' },
                slides: { type: 'array', items: { type: 'object' }, description: 'Carousel: 2–20 objects, each { template, ...fields }, all the same size. Fields given at the top level apply to every slide. Page numbers are added. Returns image_urls in order.' },
                headline: { type: 'string', description: 'Main line.' },
                subtext: { type: 'string', description: 'Supporting line.' },
                kicker: { type: 'string', description: 'Small label above the headline.' },
                stat: { type: 'string', description: 'stat: the number, e.g. "-20%".' },
                label: { type: 'string', description: 'stat: what the number means.' },
                context: { type: 'string', description: 'stat: one line of context.' },
                items: { type: 'array', items: { type: 'string' }, description: 'list: 2–5 short items.' },
                quote: { type: 'string', description: 'quote: the text.' },
                attribution: { type: 'string', description: 'quote: who said it.' },
                code: { type: 'string', description: 'code: kept exactly as written, lines are not wrapped.' },
                cta: { type: 'string', description: 'cta: the one action.' },
                source: { type: 'string', description: 'Small source line. Use it whenever the card states a fact.' },
                bg_color: { type: 'string', description: 'Background hex. Overrides the kit, like the four below.' },
                surface: { type: 'string', description: 'Panel hex.' },
                accent: { type: 'string', description: 'Accent hex.' },
                heading_color: { type: 'string', description: 'Headline hex. Derived from the background if unset.' },
                body_color: { type: 'string', description: 'Body hex. Derived from the background if unset.' },
                bg_image_url: { type: 'string', description: 'Public URL of a backdrop image.' },
                handle: { type: 'string', description: 'Account handle. From the kit if unset.' },
                icon_url: { type: 'string', description: 'Round account icon. From the kit if unset.' },
                logo_url: { type: 'string', description: 'Logo, bottom right. From the kit if unset.' },
                provider: { type: 'string', description: 'Image host. Chosen automatically if omitted.', enum: ['cloudinary', 'imgbb'] },
                account: READ_ACCOUNT_PROP,
            },
        },
    },
    {
        name: 'media_upload',
        description: 'Upload a local image or video to a public CDN and get its URL for the posting tools. The file becomes public. Anything that is not an image or video is refused. Hosts: cloudinary (images and video), imgbb (images).',
        inputSchema: {
            type: 'object',
            properties: {
                file_path: { type: 'string', description: 'Absolute local path to the image or video file' },
                provider: { type: 'string', description: 'CDN provider to use. Omit to auto-select from configured credentials.', enum: ['cloudinary', 'imgbb'] },
                account: READ_ACCOUNT_PROP,
            },
            required: ['file_path'],
        },
    },
    // ── Asset registry (DAM seed, INIT-013) ───────────────────────────────────
    {
        name: 'asset_list',
        description: 'List/inspect the asset registry — every media_compose / media_upload output is recorded automatically (URL, content hash, dimensions, rights/expiry, usage per post). Filter by source/tag/account/template/expired/used, or pass query (id, hash, or URL) for one asset\'s full record. Reuse a registered URL in drafts instead of re-uploading identical media.',
        inputSchema: {
            type: 'object',
            properties: {
                query: { type: 'string', description: 'Exact id (ast_…), content hash, or URL — returns the single matching asset.' },
                source: { type: 'string', description: 'Only assets from this origin', enum: ['upload', 'compose', 'brand-kit', 'manual'] },
                tag: { type: 'string', description: 'Only assets carrying this tag' },
                account: { type: 'string', description: 'Only assets registered under this brand account' },
                template: { type: 'string', description: 'Only media_compose outputs of this template' },
                expired: { type: 'boolean', description: 'true → only assets past their rights expiry; false → only unexpired' },
                used: { type: 'boolean', description: 'true → only assets with recorded publishes; false → never-published' },
                limit: { type: 'number', description: 'Max entries returned (newest first). Default: all' },
            },
        },
    },
    {
        name: 'asset_update',
        description: 'Set rights/expiry and tags on a registered asset (addressed by id, hash, or URL). A past rights expiry produces a deterministic WARNING in content_check and on the dispatch summary — publishing is never blocked; the judgment stays with you.',
        inputSchema: {
            type: 'object',
            properties: {
                id: { type: 'string', description: 'Asset id (ast_…), content hash, or any of its URLs' },
                rights_note: { type: 'string', description: 'Human note on usage rights / license terms' },
                rights_expires_at: { type: 'string', description: 'ISO date/timestamp after which publishing this asset warns' },
                add_tags: { type: 'array', items: { type: 'string' }, description: 'Tags to add' },
                remove_tags: { type: 'array', items: { type: 'string' }, description: 'Tags to remove' },
            },
            required: ['id'],
        },
    },
];
