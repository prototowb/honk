---
name: post-to-instagram
description: >
  Use when the user says "post to Instagram", "publish this to IG", "share this on
  Instagram", or asks to publish image content to Instagram. Requires a public image URL.
metadata:
  version: "0.3.0"
  mcp_server: honk
---

## Posting to Instagram

Use `{{tool:instagram_post}}` from the `honk` MCP server.

### Craft a strong post (Instagram-native)

- **The first 125 chars are the visible preview** (before "...more") — put the hook there.
- **Hashtags: 3–5 specific tags** (Instagram now limits posts to 5) — either at the end of the caption or kept out of it via `first_comment` (see below). Mix reach + niche; avoid banned/overused tags.
- **Caption voice carries it** — a story, POV, or specific claim beats a flat description.
- **Carousels: structure the arc.** Slide 1 = the promise (a hook + a clear promise of the payoff — it earns the swipe); middle slides = one beat each, in sequence; final slide = CTA + source credit. One idea per slide — add a slide rather than crowd one. Strong save/share driver. Pass `image_urls` (2–20) for a carousel, `image_url` for a single image; see `content-craft` §5 and the `output-manager` skill for the slide-by-slide render.

> Weak: "Excited to share our journey and what we've learned along the way!" → Strong: "We almost shut down in month 3. Swipe for the email that saved us →"

Draft against the `content-craft` fundamentals first — engagement philosophy, the hook→context→payoff→CTA structure, and accessible sourcing apply to every post (IG captions aren't clickable — put any source link in `first_comment` or credit it on the image). Then pull the brand kit with `brand_voice(action:"get", platform:"instagram")` — the voice resolved for Instagram, with any per-platform deltas already applied — and match its tone, audience, emoji policy, and banned words; draw hashtags from its sets. Honor its `policy` too — never write about banned topics, include required disclosures, and publish a paid post with `sponsored: true`. See the `content-intelligence` skill.

### What the algorithm rewards

*(Platform mechanics as of 2026-07, not copy — durable, widely-observed
patterns, not live-verified against Instagram's current ranking system. Treat
as a strong prior, not a guarantee; revisit if Instagram publicly changes course.)*

- **Saves and shares outweigh likes** in Instagram's ranking signals — a save
  means "I'll need this again," a share means "this represents me." Design for
  one of those, not just a reaction.
- **Carousels tend to earn more reach than a single image** — swipe-through and
  time-on-post read as strong signals. When an idea supports 3+ beats, prefer a
  carousel over a single image (see the carousel guidance above).
- **Timing affects initial distribution** — use `best_time` rather than
  guessing a posting window.
- **Genuine engagement invites outperform bait phrasing.** "Comment 'ME'
  below" reads as bait; a real question tied to the post's specific content
  reads as genuine and earns real replies.
- **Consistency compounds** — steady posting in a clear niche builds
  algorithmic trust faster than sporadic high-effort posts.

### Requirements

1. A **publicly accessible image URL** — not a local file, not a private URL.
2. A **caption** (text + hashtags, max {{limit:instagram.text.max}} {{unit:instagram.text}}).

If the user provides a local file or no image, tell them:
> "Instagram requires a public image URL. Upload to Imgur, Cloudinary, or your CDN and share the direct URL."

### Posting

```
instagram_post(image_url: "<public URL>", caption: "<caption>")
```

### Accessibility & first comment

- **`alt_text`** — describe the image for screen readers (and reach). One sentence on what's in the image and any text it contains. For a **carousel**, pass `alt_texts` instead: one entry per `image_urls` slide, in order. Offer alt text by default; it's an accessibility win and costs nothing.
- **`first_comment`** — text auto-posted as the first comment right after publishing, to keep hashtags or a link out of a clean caption. **Needs the `instagram_manage_comments` scope** on the token. It's **best-effort**: if the scope is missing (or it otherwise fails), the post stays live and you'll see a `⚠ First comment failed` note — never repost because of it.

```
instagram_post(image_url, caption, alt_text: "<description>", first_comment: "#tag1 #tag2")
```

### Preview before posting (optional)

- `instagram_post(image_url, caption, dry_run: true)` — validate and preview without sending.
- `content_validate(platform: "instagram", content: { image_url, caption })` — confirms the image URL and caption length before posting. See the `content-intelligence` skill.

### After posting

Confirm: platform, media ID, note it'll appear in the feed. Update queue status if applicable.

### Common errors

- `190` — Invalid/expired token. User must refresh their Instagram access token.
- `368` — Account temporarily blocked. Wait and retry.
- `9004` — Instagram couldn't download the image. Honk already retried; check that the URL is public and the file is a JPEG.
- `9007` — The media wasn't processed in time. Nothing was published; send it again.
