---
name: manage-queue
description: >
  Use when the user says "add to queue", "schedule a post", "show my queue",
  "what's queued", "dispatch this post", "publish queued item", "did my post go
  out", or asks to manage the Honk content queue.
metadata:
  version: "0.3.0"
  mcp_server: honk
---

## Managing the Content Queue

Use the queue tools of the `honk` MCP server.

**Scheduled posts go out only while the Honk scheduler is running.** `queue_add`,
`queue_list` and `config_doctor` say so when it is not. Pass that on to the user
plainly; never tell them a post "is scheduled" and leave the warning out.

### Adding

```
queue_add(
  platform: "instagram" | "facebook" | "threads" | "linkedin" | "x" | "tiktok" | "bluesky",
  content: { /* same fields as the direct posting tool */ },
  scheduled_at: "2027-06-11T09:00:00+02:00",  // optional; full date, time and offset
  account: "brand"                             // see below
)
```

- **Account.** While a non-default brand is active you must say which account to
  publish as (`account:"brand"` or `account:"default"`). Ask the user if unsure.
- **Time.** Partial, relative or past times are refused. Work out the full
  timestamp yourself and repeat it back to the user in their local time.
- **Validation.** A post the platform or the brand policy would refuse is not
  queued. Fix it, or keep it with `draft: true`.

Content by platform:

- Instagram: `{ caption, image_url }` or `{ caption, image_urls: [...], alt_texts: [...] }`, `first_comment?`
- Facebook: `{ message, image_url? | image_urls? | link_url?, first_comment? }`
- Threads: `{ text, topic_tag?, image_url? | image_urls? | link_url? }`
- LinkedIn: `{ text, image_url? | image_urls? | link_url?, link_title?, first_comment? }`
- X: `{ text }` or `{ tweets: ["…", "…"] }` (text only)
- Bluesky: `{ text }` (text only)
- TikTok: `{ video_url, caption, privacy_level? }`

### Drafts

`queue_add(..., draft: true)` keeps a post for review; it is never sent by
itself. Promote it with `queue_update(id, updates: { status: "pending",
scheduled_at: "..." })`, or send it now with `queue_dispatch(id)`.

### Several posts at once

Use `campaign` (see the `plan-content` skill): it saves a set of drafts together, shows them
in full, and approves them in one step. A campaign post can't be promoted with
`queue_update(status: "pending")`, and editing an approved one makes it a draft again.
`queue_list(campaign: "name")` lists a campaign.

### Viewing

```
queue_list()                       // everything, with account and first words
queue_list(status: "missed")       // filter by status or platform
queue_list(id: "q_...")            // one item in full: content, error, result
```

| Status | Meaning | What to do |
|---|---|---|
| `draft` | Held for review | Promote or send |
| `pending` | Waiting for its time, or for `queue_dispatch` if it has none | Nothing |
| `dispatched` | Being sent right now | Wait |
| `published` | Live | Nothing |
| `failed` | Refused; **not** live, except the listed part of a stopped X thread | Read the error, fix, send again |
| `missed` | Its time passed while no scheduler was running; **not** sent | Ask the user: new time, send now, or drop |
| `unknown` | Sent, but the answer was lost; it **may be live** | Look at the platform before anything else |

### Resolving an `unknown` item

Never resend it on a guess; that is how a post ends up published twice.

1. Check the account (`analytics_sync` lists recent IG, FB and Threads posts), or ask the user to look.
2. It is live: `queue_update(id, updates: { status: "published" })`.
3. It is not live: `queue_dispatch(id, force: true)`.

### Changing and removing

```
queue_update(id: "q_...", updates: { content: { caption: "new text" } })  // other fields stay
queue_update(id: "q_...", updates: { scheduled_at: "2027-06-12T10:00:00+02:00" })
queue_remove(id: "q_...")
```

Published items can't be edited. Removing one does not take the post down.

### Publishing now

```
queue_dispatch(id: "q_...", dry_run: true)   // check and preview, sends nothing
queue_dispatch(id: "q_...")                  // publish now, whatever its scheduled time
```

Get the user's approval of the exact content first. Setup checks and the publish
history are in the `content-intelligence` skill (`config_doctor`, `audit_log`).
