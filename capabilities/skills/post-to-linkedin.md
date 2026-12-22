---
name: post-to-linkedin
description: >
  Use when the user says "post to LinkedIn", "publish on LinkedIn", "share this on
  LinkedIn", or asks to write a LinkedIn post. Publishes to the user's personal
  profile through LinkedIn's API.
metadata:
  version: "0.1.0"
  mcp_server: honk
---

## Posting to LinkedIn (personal profile)

Use `{{tool:linkedin_post}}` from the `honk` MCP server.

### Craft a strong post (LinkedIn-native)

- **Write as a person with experience.** It goes out under the user's own name.
  What did they build, get wrong, measure or change their mind about? Ask them for
  that detail when the brief lacks it, and never invent an experience for them.
- **The first two lines carry it**; the rest hides behind "see more".
- **Short paragraphs, plain words.** Line breaks are kept. Bold and italics don't exist.
- **One idea and one honest question.** No "Agree?", no engagement bait.
- **0–3 specific hashtags** at the end.

> Weak: "Excited to share some thoughts on the future of frontend!" → Strong: "I deleted 1,200 lines of state management last week. Nothing broke. Here is what replaced it."

Draft against the `content-craft` fundamentals first. Then read the brand kit with
`brand_voice(action:"get", platform:"linkedin")` and honor its `policy`. A brand
voice written for a company page usually needs a more personal register here.

### Requirements

`LINKEDIN_ACCESS_TOKEN` with `openid`, `profile` and `w_member_social`. The steps
are in `.env.example`. The token lasts 60 days and can't be renewed automatically.
`account_info(platform:"linkedin")` confirms whose profile it posts to.

This channel has not been verified against the live API yet. After the first real
post, open it with the user and check it.

### Posting

```
linkedin_post(text)
linkedin_post(text, image_url, alt_text: "<description>")
linkedin_post(text, image_urls: ["…", "…"], alt_texts: ["…", "…"])   // 2–20 images
linkedin_post(text, link_url: "https://…", link_title: "<page title>")
linkedin_post(text, first_comment: "Source: https://…")              // best-effort
```

Max {{limit:linkedin.text.max}} characters. Add `dry_run: true` to check without sending.

### After posting

Report the post URL. LinkedIn gives apps no metrics for personal posts without
special approval, so Honk can't measure these. Ask the user to read impressions
in the LinkedIn app if they want to compare.

### Common errors

- `401`: the token expired; generate a new one.
- `403`: a permission is missing. Tick all three together when generating the token.
- `422` mentioning a duplicate: LinkedIn refuses the same text twice.
- `426`: the API version was retired; set `HONK_LINKEDIN_VERSION`.
