---
name: pipeline-orchestrator
description: Run the full Honk content pipeline — concept → editorial review → platform-native variants → visuals → queue. Takes a brief (from idea-input or research-trends) and produces ready-to-publish content. Delegates per-platform craft to the platform skills; owns the cross-cutting flow.
metadata:
  version: "0.3.0"
  mcp_server: honk
---

# Content Pipeline Orchestrator

Drive a brief from idea to queued, platform-native content. You own the **flow**;
the **platform skills own the per-platform craft** — call them, don't restate
their rules here (they hold the current limits, hashtag counts, and hooks).

Read the brand kit once at the start — `brand_voice(action:"get")` — and carry it
through every phase. **If it's empty (first run), offer the `brand-setup` skill
once** so voice + visual identity are set before content is generated — then
proceed (decline is fine; sensible defaults apply).

## Phase 1 — Concept (Creative Generator)

If the brief names a `workflow` entry, load it first (`{{tool:workflow_list}}`
with that name) and honor its defaults and suggested formats unless the brief
explicitly overrides them — the entry is the run's contract, not a hint.

First check that the brief holds something of the author's own: a result, an opinion, a
mistake, a test (`content-craft` §1). If it doesn't, ask one question to get it before
writing. A concept that only restates news is not worth producing.

From the brief (angle, goal, audience), generate **3 distinct concepts**. Each:
title, angle, key message, hook, best-fit platforms. Explore genuinely different
perspectives; keep them on-brand and audience-relevant. Present all 3.

Shape every concept with the `content-craft` fundamentals — one sharp idea, a real
hook, and a payoff worth the stop (not 1–3 flat facts). That craft layer is
brand-agnostic and applies before any per-platform tailoring. For a brief
targeting a platform/format the brand hasn't used much, consider the
`swipe-file` skill first to ground concepts in patterns already working there.

## Phase 2 — Review (Critical Editor)

Score each concept on originality, audience fit, brand alignment, and platform
potential, against criteria fit to the brief's category (launch, educational,
thought-leadership, behind-the-scenes…). Give specific feedback; recommend which
move forward. Kill clichés and anything that reads as template.

## Phase 3 — Platform variants (Content Creator)

For each approved concept + target platform, write the variant **using that
platform's skill** — `post-to-x`, `post-to-instagram`, `post-to-tiktok`,
`post-to-facebook`, `post-to-threads`, `post-to-linkedin`, `post-to-bluesky`. Each drafts against the
shared `content-craft` fundamentals (engagement philosophy, hook→context→payoff→CTA,
accessible sourcing) **plus** its own channel craft and limits — follow both, don't
hardcode numbers here.

- For one idea across many platforms, start with `content_adapt(text, platforms)` for length-fitted drafts, then rewrite each in the platform's voice (adapt does length only, not tone).
- Validate every variant with `content_validate(platform, content)` while iterating;
  run `content_check(platform, content, account)` as the final gate before anything
  is queued — it folds in the duplicate guard and schedule sanity and renders the
  non-skippable agent checklist in one report.

## Phase 4 — Visuals

For visual platforms, hand off to the `output-manager` skill: write the visual
copy and render a branded image with `media_compose`. Identity comes from the
brand kit.

## Phase 5 — Hand off

Present all variants to the user in one block for approval. On approval, queue
them with the `manage-queue` skill (`queue_add`, optional `scheduled_at`).
**Nothing publishes without explicit approval.**

---

## Statistics & source citation (mandatory)

Any statistic, figure, or data point in the content **must** trace to its
**primary source** — the original study, survey, or report, not a blog that cited
it secondhand.

**Why:** secondary citations drift. Numbers get rounded, reframed, or
decontextualized as they travel — a "bugs" stat that's actually about "security
vulnerabilities" is a different claim. Primary sourcing protects credibility.

**How:** follow the brief's reference links back to the original and cite the
origin. If a stat can't be verified to its source, cut it or flag it to the user
— never publish an unverifiable number.

**Then make the source followable.** Verification confirms the number is *true*; the
post must also let the reader *reach* the source — via the caption, a reply,
`first_comment`, or an on-image credit, per the platform. A stat whose source only
reached this chat is **not done**. See `content-craft` §3 for the per-platform channel,
and the persona checklist, which gates this before publish.
