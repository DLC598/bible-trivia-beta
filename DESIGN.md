# Bible Trivia — Design System Reference

## Typography (all versions)

| Role | Font | Weights |
|---|---|---|
| Display (titles, category names, section headers/kickers) | **Cinzel** | 600, 700 |
| Body (questions, answers, buttons, everything else) | **EB Garamond** | 400, 500, italic 400 |

Loaded via Google Fonts. This pairing is confirmed final — no change planned.

---

## Public App — V2 (currently live)

| Token | Value | Used for |
|---|---|---|
| Background | `#FEECC7` | Page background (sampled from the parchment art itself) |
| Indigo (primary) | `#33415C` | Primary buttons, links, category name labels |
| Indigo dark | `#22304A` | Text on light-indigo buttons |
| Indigo tint | `#EAF0F7` | Secondary/outline button background |
| Indigo tint (strong) | `#DCE4EE` | Secondary button border/hover |
| Kicker brown | `#5c3d14` | Section headers ("QUESTION", "ANSWER", "SCRIPTURE") |
| Row-label brown | `#3a2c1a` | Sub-labels ("HOW DID YOU DO?", "RATE THIS QUESTION") |
| Panel gradient | `linear-gradient(180deg, rgba(255,255,255,.55), rgba(254,236,199,.55))` | Question/Answer/Scripture boxes |
| Panel border | `rgba(111,70,30,.68)` | Same boxes |

**Button system:** primary = solid indigo bg / white text. Secondary = light indigo tint bg / indigo text. All buttons genuinely flex-centered (text + icon together), not just `text-align`.

---

## Public App — V3 (designed direction; live on the "Get the App" page, not yet built into the main app)

| Token | Value | Used for |
|---|---|---|
| Background | `#FAFBFC` | Page background — white/off-white |
| Ink (text + accent) | `#33415C` | Headings, primary text, accent — same blue as V2's indigo |
| Muted | `#5A6B85` | Secondary text (tagline, footnotes) |
| Border | `#E2E6EC` | Card borders — light cool gray, not warm tan |
| Shadow | `rgba(51,65,92,.08)` | Soft indigo-tinted card shadow |

**Philosophy:** "clean and modern" chrome (whites, blues, elevation via shadow) around hand-drawn/etched illustration art. Graphics now follow the same cleaner style: whites and charcoal, plus the six category colors on borders and outlines.

**Class Night (optional):** same public-app chrome. Category color stays on outlines only. The printable host sheet is US Letter, black and grey, Georgia, with the answer key on its own page.

---

## Category Colors (used everywhere — shields, banners, tiles)

| Category | Hex |
|---|---|
| Geography | `#1B6FB0` (blue) |
| Doctrine | `#16A34A` (green) |
| Gospels | `#E5197F` (pink) |
| History | `#C9A400` (yellow/gold) |
| People | `#F26522` (orange) |
| Writings | `#6B3F1D` (brown) |

These were chosen to match classic Trivial Pursuit wedge colors.

**Shield/banner border rule:** artwork is white-and-charcoal — etched grayscale illustration on a white field. The category color is the dominant border and outline treatment: the shield rim, banner frame, and matching flourishes use that category's hex. Interior illustration stays muted/desaturated, full-bleed, with minimal empty space. Shields keep a transparent background outside the shape. Category cards (`* Banner.png`) use the same white field, charcoal line art, and category-colored shield rim.

---

## Studio ("admin.html") — separate palette, unchanged by any of the above

| Token | Value |
|---|---|
| Ink | `#241F2E` |
| Muted | `#5B5568` |
| Indigo | `#33415C` |
| Indigo deep | `#242E42` |
| Wine (negative/warning accent) | `#6B2A3A` |
| Brass (highlight accent) | `#A98548` |
| Paper (background) | `#F8F5EF` — near-white ivory, intentionally distinct from the public app's warmer cream |
| Card | `#FFFFFF` |
| Card edge | `#E9E2D1` |
| Line | `#E4DDCB` |

---

## App Icon / Favicon

Shield containing a cedar tree (flat, straight-edged wedge tiers, flared trunk base) growing out of an open book — single color, `#33415C`, transparent background. Files: `favicon-16x16.png`, `favicon-32x32.png`, `apple-touch-icon.png`, `icons/icon-192.png`, `icons/icon-512.png`, `icons/maskable-icon-192.png`, `icons/maskable-icon-512.png`.

---

## Open Items (not yet finalized)

- App name: considering "[Word] Bible Trivia" — word not yet chosen
- Whether the app icon's tree/book concept ties into that future name
- Full V3 rollout into the main app (currently only built on the "Get the App" landing page)
