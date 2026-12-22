---
name: content-craft
description: >
  Use when drafting or improving post copy — "make this post stronger", "improve
  this copy", "rewrite the hook", "why isn't this engaging", "make it less basic",
  "what's the copy structure", "structure this carousel" — or any time you're
  writing a caption, tweet, thread, or slide. The brand-agnostic craft layer:
  engagement principles, layered copy structure, accessible sourcing, and hashtag
  intent that apply to every post on top of the brand voice.
metadata:
  version: "0.2.0"
  mcp_server: honk
---

## Content Craft — how a post earns engagement

The craft baseline **every draft starts from**, independent of brand. The brand kit
(`brand_voice`) carries *who* the brand is — tone, audience, banned words, a few niche
hashtags. This skill carries *how a post earns attention* — the same craft regardless of
brand. Read the brand kit first, then draft against these fundamentals; the platform
skills add the channel specifics (limits, native format) on top.

Don't wing each post. Work from the principles below, give it a real structure, and
make any fact followable. The bar: a reader scrolling past should have a reason to
stop, a payoff for stopping, and — if it's fact-bearing — a way to reach the source.

### 1. Engagement philosophy

Apply these to every post, across post types:

- **Bring something of your own.** The most important rule here. Restating a news item
  or a public statistic gives nobody a reason to follow this account rather than the
  source, and platforms say they favor original content over repeated content. Every post needs at least one
  thing only this author has: a result from their own work, an opinion they will
  defend, a mistake, a test they ran, or a specific disagreement. If the brief has
  none, **ask the user for it**. Don't fill the gap with a statistic, and never invent
  an experience.
- **One idea per post.** A post that says one thing sharply beats one that says three
  things vaguely. A second idea is a second post.
- **Specific beats vague — always.** A number, a named outcome, a concrete detail
  out-pulls a mood. "Faster builds" → vague; "deploys went from 40 min to 90 sec" →
  concrete. Reach for the specific.
- **Open a gap early.** Curiosity, tension, or a stakes-y claim in the first line gives
  a reason to keep reading. A post that resolves itself in its first sentence has no pull.
- **Every line earns its place.** No throat-clearing ("We're excited to announce…"), no
  filler. If a line can be cut without losing meaning, cut it.
- **Design for saves and shares, not just likes.** The post that gets *saved* ("I'll
  need this later") or *sent to someone* ("this is so us") compounds over time. Utility,
  a sharp truth, or a reusable framework drives that — ask "would anyone save this?"
- **Native over link-dump.** Each platform rewards different shapes (links cost reach on
  X; IG captions aren't clickable). Format for the channel — the platform skill says how.
- **A CTA that invites action, not a reflex.** "Link in bio" is a reflex. A real CTA asks
  a question, invites a reply, or names the one next step. End on something a reader can *do*.

The brand kit decides the *voice* these are written in; the principles hold regardless of brand.

### 2. Layered copy structure

Build the post in layers — don't drop 1–3 facts and stop:

- **Hook** — the first line. Earns the stop: a specific claim, a tension, a surprising
  number, or a question that matters. (X: ~first 7 words; IG: first 125 chars before
  "…more"; FB: the opening sentence stands alone.)
- **Context / tension** — why it matters, what's at stake. The gap the hook opened, widened.
- **Payoff / insight** — the actual value: the lesson, the data, "here's what we found."
  This is what they came for — don't bury it or skip it.
- **CTA** — the one next step: reply with X, save this, read the source, try it.

Not every post spells out all four lines, but every post needs a **hook and a payoff** —
those two are non-negotiable. "Fact, fact, fact, #hashtag" is not a structure.

> **Flat (too basic):** "Anthropic released a new model. It's their newest. It's good at
> coding and reasoning."
> **Layered:** "The new model codes for a full workday without losing the thread. *(hook)*
> Most models drift after a few thousand tokens; this one holds context across long tasks.
> *(context)* On SWE-bench it lands [verified %], up from [prior %]. *(payoff)* Full
> benchmarks in the first comment — which task would you throw at it first? *(CTA + source
> + reply-invite)*"

(Fill `[verified %]` with a real, source-traced number — never an invented one. See §3.)

**By format:**
- **LinkedIn:** a first-person hook in two lines, short paragraphs, one honest question.
- **Single text post (X / Threads / Bluesky):** hook, one-line payoff, CTA. The limit forces tightness.
- **Caption (IG / FB):** hook in the visible preview, payoff in the body, CTA at the end; source via `first_comment`.
- **Carousel (IG):** the structure spreads across slides — see §5.
- **X thread:** tweet 1 = hook + the promise of what follows; each reply = one beat of the payoff; last tweet = CTA + link.

### 3. Accessible source attribution (every fact-bearing post)

If a post states a statistic, study, claim, or quote, the source must be **followable
from the post itself** — not just mentioned in chat.

This is distinct from primary-source *verification* (the `pipeline-orchestrator`'s rule:
confirm the number is *true* by tracing it to the original study). This is *attribution*:
making sure the reader can *reach* that source. Both are required — verify it's true, then
make it followable.

Reuse the channel each platform actually supports (no new plumbing):

- **X / Threads / Bluesky** — an inline link, or a link in a reply / last tweet (keeps the
  hook clean). Tag it with `link_tag` for attribution.
- **Instagram** — captions aren't clickable; put the source in `first_comment` ("Source:
  <name> — link in profile") or credit it on the image. A bare URL in the caption won't click.
- **LinkedIn** — `link_url` for a card, or the source in `first_comment`.
- **Facebook** — a link in the caption with a line of context, or in `first_comment`.
- **On-image** — for a stat-driven graphic, put a small source line on the image itself
  (`media_compose` `source`) so the claim and its origin travel together.

Rule of thumb: **if the post makes a factual claim and a reader couldn't find where it came
from without asking you, it's not done.**

### 4. Hashtags & CTA — generated per post, not pasted from a list

Hashtags and CTAs are *discovery and action*, not decoration — and they're **written to
match the specific post**, not pulled wholesale from a stored rotation.

- **The brand kit holds identity, not a content library.** `brand_voice` carries only a
  *few* stable niche/identity hashtags (`hashtags.default`) — the tags that say *whose* post
  this is. Treat those as anchors, not the finished set.
- **Generate the rest on the fly.** Most of a post's hashtags should come from *its* topic:
  read the content, prefer niche/topic tags the right audience follows over broad
  high-volume tags (which bury you), and combine them with the kit's anchors. Two posts
  about different things should not carry an identical tag wall.
- **CTAs are written per post too.** A real CTA names the one next step *this* post earns
  (reply to this question, save this framework, read this source) — don't paste a generic
  line from a list. A fixed CTA in the kit (a legal or brand sign-off) is the exception,
  not the default.
- **Counts live in the platform skills** (X: 0–2; IG: 3–5; Threads: one topic; …) — pull the count from there;
  don't invent one here.
- Keep tags out of a clean caption with `first_comment` (IG/FB) when the post reads better without them inline.

### 5. Carousels & multi-slide (Instagram)

A carousel is a narrative, not a photo dump. Structure the arc:

- **Slide 1 — the promise.** Earns the swipe: a hook plus a clear promise of the payoff
  ("5 mistakes that nearly killed our launch — #3 cost us a month"). No promise, no swipe.
- **Middle slides — one beat each.** One idea per slide, in sequence; each advances the
  payoff. Don't crowd two points on a slide — add a slide.
- **Final slide — CTA + source.** The one next step (save this, follow for more, read the
  source) plus any source credit.

Carousels are strong **save/share** drivers — make slide 1 promise something worth saving.
Render them with the `output-manager` skill: one `media_compose` call with `slides`, a
different template for each kind of slide, one brand look throughout.

### 6. Image-text coherence (when a visual is attached)

A composed card (or any attached image) and the caption are read together, not
separately — they should reinforce one idea, not compete or duplicate:

- **Same claim, not a generic label.** The card's headline should be the same
  specific hook/claim the caption opens with, compressed — not a vague label
  that could sit next to any caption ("Big Update", "New Milestone").
- **Don't just repeat the caption verbatim on the card.** The card compresses
  to the *one* idea; the caption carries the full payoff. Redundant duplication
  wastes the visual's one focal point.
- **Don't let the image argue a different point than the copy.** A stat-driven
  caption paired with an unrelated decorative graphic reads as disconnected —
  the visual should be evidence of the same claim, not decoration.

See the `output-manager` skill for how this plays out when writing card copy.
(Scoped to text-card copy for now — matching generated or curated imagery to
the concept is a separate, larger capability, not covered here.)

### Where this fits

Read the brand kit (`brand_voice`) for *who* the brand is, then draft against these
fundamentals for *how the post earns attention*. The platform skills add channel specifics
— including, per platform, a **"what the algorithm rewards" section**: durable, widely-observed
mechanics as of 2026-07, not live-verified against any platform's current ranking system, so
hold them as strong priors and revisit if a platform publicly changes course. For technique/format
inspiration from other accounts (not topic research — that's `research-trends`), see the
`swipe-file` skill. The **persona checklist enforces the non-negotiables** (real structure +
followable sourcing) before publish. For anything beyond a quick one-off, **offer the guided
brief** (`brief_schema`, via the `idea-input` / `research-trends` skills) up front rather than
jumping straight to a single draft.
