---
name: plan-content
description: >
  Use when the user wants to plan several posts at once — "plan my week", "what
  should I post", "fill my calendar", "plan the next two weeks", "content plan",
  "campaign for X", "get me posting again" — or wants to review, approve, stop or
  move a planned set. Also when they mention something worth posting about later
  ("remember this for a post"). For a single post, use the pipeline or the
  platform skills.
metadata:
  version: "0.1.0"
  mcp_server: honk
---

# Plan Content

One sitting, one approval, one or two weeks of posts. You draft; the user supplies
what only they know and decides what goes out.

## 1. Look first

```
plan_overview(days: 14)
```

It shows what is coming up, what is stuck, free slots, open ideas, what was said
recently, and older posts that could be told again. **Settle anything under "Needs a
decision first" before planning on top of it.** Plan only for connected platforms.

## 2. Get the user's own material

This decides whether the plan is worth posting. News that everyone has already read
gives nobody a reason to follow this account. If there are fewer open ideas than
stories to tell, ask, in one message:

- What did you build, fix or break lately? What surprised you?
- What do people in your field say that you think is wrong?
- What did you measure? Before and after?

Save each answer in the user's own words, with its numbers: `idea(action: "add",
text, source?)`. If the project's own files or history are open in this session, offer
what you find there as candidates, and let the user pick.

**Never invent an experience, a number or an opinion for the user.** With too little
material, plan fewer posts. Two real ones beat six fillers.

Do this outside planning too: when the user mentions something worth telling, offer to
save it as an idea.

## 3. Propose the plan, then draft

Show one line per story: the idea, the platforms, the format, the day. Agree on that
before writing. Aim for:

- **At least half from the user's own ideas.** News only with their take on it.
- **Mixed formats:** a carousel, a single card, a text post.
- **No repeats** of "Said recently".
- **At most one reworked older post a week.** Read it with `analytics_report(post_id)`,
  check that it is still true, write it new, and pass `recycled_from`. These are offered
  by age. At a reach of one or two, old results don't show which posts were good.

Then write every post with `content-craft` and the platform's own skill. One story on two
platforms is two texts. Make images with `output-manager` before the next step: the user
approves finished posts.

## 4. Save as a campaign

```
campaign(action: "create", name: "january-week-1", account: "...", items: [
  { platform: "instagram", content: { caption, image_urls }, scheduled_at: "2027-01-05T11:00:00+01:00", idea_id: "i_..." },
  { platform: "facebook",  content: { message, image_url }, idea_id: "i_..." }   // no time: gets the next free slot
])
```

All or nothing, and always drafts. The reply shows every post in full with its problems.
Fix each ✘ with `queue_update`, and rewrite what is flagged as a repeat.

## 5. Approval

Show the user **every post in full**: text, images, first comment, day and local time.
Not a summary. Then, once they agree:

```
campaign(action: "show", name)                      // gives the review code
campaign(action: "approve", name, review: "<code>")
```

The code stands for exactly these texts and times. If it no longer matches, something
changed since the user looked: show it again, don't just fetch a new code. To approve only
some posts, pass the same `ids` to `show` and `approve`.

Pass on the scheduler warning if there is one: approved posts go out only while it runs.

## 6. Afterwards

| The user says | Do |
|---|---|
| "stop", "wait", "something happened" | `campaign(action: "hold", name)` right away, then ask |
| "move it by a week" | `campaign(action: "shift", name, days: 7)`, then approve again |
| "change the second one" | `queue_update(id, …)`; an approved post becomes a draft and needs approval |
| "forget the rest" | `campaign(action: "discard", name)` deletes only the drafts |
| "how did it go?" | `analytics_sync`, then `campaign(action: "show", name)` |

Regular posting is necessary, but it does not bring an audience by itself. While reach is
close to zero, say so, and suggest spending as much time replying to others as writing.
