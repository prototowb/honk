---
name: output-manager
description: >
  Generate platform-native visuals for finished content before publishing — write
  conversion-grade visual copy, then render a branded image with the honk
  media_compose templates (identity pulled from the brand kit). Use after content
  is drafted and before handing it to the queue. For queue/scheduling/dispatch
  mechanics, use the manage-queue skill.
metadata:
  version: "0.4.0"
  mcp_server: honk
---

## Output Manager — visuals before publish

Turn finished copy into a platform-native visual: write tight visual copy, then
render it with `{{tool:media_compose}}` (branded, local — no external design
tool) and hand the returned URL to the posting tool. Runs after content is
approved, before the queue. For queueing/scheduling/dispatch, use the
`manage-queue` skill.

Generate a visual before publishing to a visual platform (Instagram, Facebook,
TikTok; optionally Threads) — unless the user supplies an image URL or says to skip.

### Step 1 — Write the visual copy (conversion-grade)

Visuals have zero tolerance for filler. Think conversion copywriter + creative director.
The `content-craft` fundamentals apply on-image too — one idea, a real hook, a payoff —
compressed to what fits a single frame.

- **Headline ≤ 6 words, one idea.** The eye gets one focal line — make it the payoff.
  Write it for the card. Never paste the caption's first sentence: text that doesn't
  fit is refused, and a shortened sentence makes a weak headline anyway.
- **No clichés.** Never "Unlock", "Revolutionize", "Elevate", "Delve", "Discover", "Transform", "Tapestry", "Game-changer", or anything template-shaped — they signal low effort and kill engagement.
- **Concrete beats vague.** A specific number, claim, or outcome out-pulls a mood.
- **Body (optional) is one supporting line**, not a paragraph — let the caption carry detail.
- **Match the caption's specific claim — don't restate it, don't drift from it.**
  The headline is the visual anchor; pull it from the *same* specific claim the
  caption's hook uses, compressed to fewer words — not a generic rewording, and
  not an unrelated angle. Two ideas fighting each other (or one idea said twice)
  wastes the card's one focal point. See `content-craft` §6.

> Weak: "Transforming the way you build software" → Strong: "Ship 3× faster. Here's the data."
> Weak (mismatched): caption hook "We deleted 40% of our standups and output went
> up" + card headline "Boosting Productivity" (generic — could sit next to any
> caption) → Strong (coherent): card headline "40% fewer meetings" (the same
> specific claim, compressed).

Pull tone, banned words, and visual identity from the brand kit first —
`brand_voice(action:"get")`. **If the kit has no visual identity**, offer the
`brand-setup` skill once (2 min) so colors/logo/handle come out consistent — or
proceed on tasteful template defaults.

### Step 2 — Pick the template by what the card says

| The card is… | Template | Fields |
|---|---|---|
| A hook, first slide of a carousel | `cover` | `headline`, `subtext?` |
| One number | `stat` | `stat`, `label`, `context?`, `source` |
| Steps, reasons, a checklist | `list` | `headline`, `items` (2–5) |
| An opinion or a quote | `quote` | `quote`, `attribution?` |
| Code or terminal output | `code` | `headline`, `code` |
| The last slide | `cta` | `headline`, `cta` |
| A headline with a paragraph | `square-tall` | `headline`, `subtext` |

These are 1080×1350 (4:5), the size to use for Instagram, Facebook and Threads
feeds. For other places: `square-dark` / `square-news` (1080×1080), `story-dark`
(1080×1920), `banner-wide` (1200×628, link image).

All of them take `kicker`, `source` and `bg_image_url`. **Colors, logo, icon and
handle come from the brand kit**; override them only for a one-off.

### Step 3 — Preview, look, then upload

```
media_compose(template: "stat", stat: "-20%", label: "entry-level developer jobs",
              context: "since late 2022, ages 22–25", source: "<study, year>", preview: true)
```

`preview: true` uploads nothing and returns the picture. **Look at it** before
showing the user: does it read at phone size, is one thing clearly the biggest, does
it say the same as the caption? If text is refused because it doesn't fit, write
fewer words.

When the user is happy, make the same call without `preview`. It returns the public URL.

### Step 4 — Hand off

Use the URL as the posting tool's image (`instagram_post(image_url, caption)`,
`facebook_post(message, image_url)`, …), with alt text that says what the card says.
For a local source image instead of a rendered template, use the `upload-media`
skill. Then queue or publish via `manage-queue`.

Every compose/upload output is auto-recorded in the **asset registry**
(`asset_list`) with its URL, content hash, dimensions, and — once published —
usage per post. Before rendering or uploading again, check `asset_list` for an
existing asset you can reuse (same URL, no re-upload); identical bytes dedupe
onto one asset automatically. Rights-noted assets past their expiry
(`asset_update`) surface a warning in `content_check` and on dispatch.

### Design principles (platform graphic design)

- **One focal point.** The headline is the hero; everything else supports it.
- **Legibility first.** High contrast between headline and background; use the brand accent for emphasis, not decoration. If `bg_image_url` is busy, the text panel must stay readable.
- **Respect safe zones.** On 9:16 (story), keep text clear of the top ~250px and bottom ~250px where platform UI overlays sit.
- **Brand consistency.** Reuse the same bg/accent/handle/icon across a series — all from the brand kit.
- **Credit sources on-image.** For a stat-driven graphic, add a small source line (`source`) so the claim and its origin travel together — the `content-craft` §3 accessible-sourcing rule applies to visuals too.
- **Less is more.** No more than the headline + one line. Whitespace is a feature.

### Carousels — structure the arc

A carousel is a narrative, not a photo dump (the `content-craft` carousel structure, rendered):

- **Slide 1 — the promise.** Earns the swipe: a hook + a clear promise of the payoff. If slide 1 doesn't promise something worth the swipe, no one swipes.
- **Middle slides — one beat each.** One idea per slide, in sequence; each advances the payoff. Crowding two points on a slide? Add a slide.
- **Final slide — CTA + source.** The one next step (save, follow, read the source) plus any source credit.

Render the whole set in one call. Top-level fields apply to every slide, and page
numbers are added for you:

```
media_compose(preview: true, source: "<study, year>", slides: [
  { template: "cover", headline: "The junior job market split in two" },
  { template: "stat",  stat: "-20%", label: "entry-level developer jobs", context: "ages 22–25" },
  { template: "list",  headline: "What still gets hired", items: ["…", "…", "…"] },
  { template: "cta",   headline: "Which side are you on?", cta: "Tell me below" }
])
```

The preview shows all slides side by side. Run it again without `preview` and pass
the returned `image_urls` to `instagram_post`, `facebook_post`, `threads_post` or
`linkedin_post`. Mix templates: a carousel of identical headline cards is one card
repeated. Use at least three slides, and only as many as the idea needs.
