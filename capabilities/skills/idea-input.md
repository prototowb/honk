---
name: idea-input
description: Capture a content idea as a structured brief to start an Honk pipeline run — the per-run delta on top of the persistent brand kit. Feeds the pipeline-orchestrator skill.
metadata:
  version: "0.3.0"
  mcp_server: honk
---

# Idea Input

For several posts at once, use `plan-content`. To keep an idea for later, save it with
`idea(action: "add")`; saved ideas are a good source for the angle here.

Turn a raw idea into a structured **brief** the pipeline can run on. The brief is
the *per-run* layer; the *persistent* layer (voice, audience, default hashtags,
banned words) already lives in the brand kit — read it with
`brand_voice(action:"get")` and only capture what's specific to this idea.

## Capture (ask only for what's missing)

- **Angle / message** — the one thing this piece says. If the user gives a vague topic, push for the specific claim or story behind it.
- **Goal** — what it's for (awareness, signups, launch, engagement). This shapes the CTA.
- **Audience delta** — only if it differs from the brand kit's default audience.
- **Platforms** — where it's going (or "decide for me").
- **References** — links, data, prior posts, source material. Note the **primary source** for any statistic (the pipeline requires it).
- **Constraints** — timing, campaign theme, must-include / must-avoid for *this piece only*.

Don't re-ask for tone, voice, or hashtags the brand kit already answers. If no
brand kit is set (first run), offer the `brand-setup` skill once — a quick guided
pass over voice **and** visual identity — so future runs and composed images
inherit it. Declining is fine; sensible defaults apply.

## Guided mode — offer it up front

**Proactively offer guided mode for anything beyond a quick one-off** — don't jump
straight to a single draft. A two-line offer ("want me to walk you through a short
brief, or do you have it?") costs nothing and produces a sharper post.

**Lead with the workflow library:** call `{{tool:workflow_list}}` and offer its
entries as the pick-list ("this looks like a *weekly-insight* / *product-update* /
*engagement-spark* / *content-week* run — pick one, or free-form?"). A picked entry pre-answers
goal/platforms/format, so guided intake shrinks to the entry's required inputs
(each delegable with "you pick"). Set `workflow` on the brief; "none" = free-form.

When the user takes it — or says "guided" — don't ask for everything at once. Call
`brief_schema` for the field list, then collect **one field at a time**, in order,
**skipping any the brand kit already pre-fills** (confirm those rather than re-asking).
Required fields first (angle → goal → platforms); offer to stop once those are set.
Show the assembled brief, get an explicit yes, then hand to `pipeline-orchestrator`.
`brief_schema` is the same field spec a future web UI renders as a form — collect
against it, don't invent fields. Declining is fine (a quick one-shot brief still
works) — but make the offer first rather than defaulting to a bare draft.

## Output

A compact brief — angle, goal, audience, platforms, references (with sources),
constraints. Confirm it with the user, then hand to the `pipeline-orchestrator`
skill. For trend-sourced ideas instead, use the `research-trends` skill; for
technique/format inspiration (not topic), use `swipe-file`.
