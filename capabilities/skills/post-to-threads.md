---
name: post-to-threads
description: >
  Use when the user says "post to Threads", "publish on Threads", or asks to share
  content on Threads. Uses the Threads API (graph.threads.com) with its own token.
metadata:
  version: "0.4.0"
  mcp_server: honk
---

## Posting to Threads

Use `{{tool:threads_post}}` from the `honk` MCP server.

### Craft a strong post (Threads-native)

- **Say something you think.** An opinion, an observation from your own work, or a
  specific question. A restated headline gives people nothing to answer.
- **Front-load the hook.** {{limit:threads.text.max}} characters reward tightness.
- **Conversational register**, not a brand feed.
- **One topic, not hashtags.** A post carries a single topic: set `topic_tag`
  (e.g. `"Web development"`). It is how people who don't follow you can find it.
- **Answer replies.** A small account grows here through conversation. After
  posting, remind the user to reply, and to join other people's threads.

> Weak: "New episode is out now, go listen!" → Strong: "Most 'productivity' advice is procrastination with extra steps. What actually moved the needle for you?"

Draft against the `content-craft` fundamentals first — engagement philosophy, the hook→context→payoff→CTA structure, and accessible sourcing apply to every post (on Threads, drop any source link inline or in a reply). Then pull the brand kit with `brand_voice(action:"get", platform:"threads")` — the voice resolved for Threads, with any per-platform deltas already applied — and match its tone, audience, emoji policy, and banned words. Honor its `policy` too — never write about banned topics, include required disclosures, and publish a paid post with `sponsored: true`. See the `content-intelligence` skill.

### Requirements

`THREADS_USER_ID` and `THREADS_ACCESS_TOKEN`, with the permissions
`threads_basic`, `threads_content_publish` and (for metrics)
`threads_manage_insights`. For the user's own account no app review is needed;
the steps are in `.env.example`. Tokens last 60 days and are renewed while the
scheduler runs.

This channel has not been verified against the live API yet. After the first real
post, open it on Threads with the user and check text, image and topic.

### Posting

```
threads_post(text, topic_tag: "Web development")
threads_post(text, image_url, alt_text: "<description>")
threads_post(text, image_urls: ["…", "…"], alt_texts: ["…", "…"])   // 2–20 images
threads_post(text, link_url: "https://…")                            // link card, no image
threads_post(text, reply_to_id: "<post id>")                         // continue your own thread
```

Put a source link in `link_url` or in a reply to your own post. Add `dry_run: true`
to check without sending.

### After posting

Confirm: platform, post ID. Update queue status if applicable.

### Common errors

- `190`: the token expired. Generate a new one and put it in `honk.env`.
- "could not process the post": usually the image. It must be a public JPEG or PNG under 8 MB.
