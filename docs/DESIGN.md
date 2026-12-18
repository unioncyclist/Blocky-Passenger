# Visual design baseline

The visual language comes from the owner's [personal site](https://unioncyclist.github.io/) at `D:\Github\unioncyclist.github.io`, especially its `styles.css` token block and header/hero/card/button patterns. This converter does not copy the CV layout; it applies the same system to one focused tool.

## Shared with the personal site

- Fluent 2 semantic tokens: `surface / foreground / stroke / brand / tint / glow`, one light and one dark palette.
- Segoe UI Variable Text and Display, with the same Chinese fallback stack. No remote webfont request.
- 4 px controls, 8 px cards/accents and 12 px larger accents; Fluent shadow tokens.
- Light canvas `#f3f3f3`, dark canvas `#141414`; light brand `#0f6cbd`, dark accent `#479ef5`.
- Mica radial background, sticky acrylic app bar with blur and saturation.
- Filled primary blue button and subtle bordered button; icon strokes from a local Fluent-like inline sprite.
- Same moon/sun theme switch treatment. `wu-theme` localStorage key is intentionally shared with the personal site so the theme carries across pages on the same origin.
- Same blue brand-mark tile and compact single-line app bar.

## Tool-specific additions

- A long single-purpose page with a wider work column and a sticky compatibility/privacy rail.
- Cards for upload and review, a soft blue-grey preview stage, state-coloured file statuses and a green completion panel. Error/warning/success colours are semantic tokens with dark-theme counterparts.
- A 3D preview is intentionally an illustration. It uses a locally built standard 64×64 box character, never the game mod's PMD assets. If WebGL fails it shows the expanded base atlas, not a broken blank panel.
- Language toggle appears beside the theme control, and all generated status copy comes from the same bilingual strings as the static page.

## Privacy and accessibility

- No remote assets, analytics, cookies, accounts or upload endpoints. CSP limits scripts, workers and images to self or local browser URLs.
- Raw PNG samples and normalized atlases exist only in memory. No images are written to localStorage. Only `wu-theme` and `bp-lang` preferences persist.
- Native buttons/labels, visible focus rings, live regions for validation/build status, keyboard preview orbit, reduced-motion fallback, and responsive single-column layout at 390 px.

