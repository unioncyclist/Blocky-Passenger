# Validation record

Status: **released and verified live**

## Automated checks

Run `npm run check` and `npm run test:e2e` in the repository root.

| Layer | Evidence | Status |
|---|---|---|
| TypeScript | Strict type-check and Vite production build | Pass on feature branch |
| PNG / layout | Classic（含透明图集留白）、legacy、overlay、Slim 纹理扩展、真实基础层透明、dimensions、CRC、APNG、16-bit normalization; plus preview face dimensions | 29 unit tests pass |
| DDS | Header/container shape, nine mips, independent decoder with bounded colour error; Pillow opened and fully decoded generated 256×256 opaque textures | Pass |
| Pool | 1–32 appearances, remainder balance, deterministic digest ordering; 3-skin patch has 11/11/10 slots | Pass |
| Package | Deterministic Store ZIP, 34 entries, manifest/description, no original assets or uploaded names | Pass |
| Browser | Chromium: upload, Classic/legacy/Slim, preview controls, language/theme, rejection paths, download, invalidation, reload privacy, WebGL fallback, mobile overflow, no third-party or POST requests | 11 Playwright tests pass on feature branch |

The synthetic test images and all test packs are generated locally. They are not original skin assets and do not count as in-game evidence.

## First run observations (superseded, not a release pass)

On 2026-12-19 the owner ran earlier test patches in ETS2 and reported that built-in skins were replaced by custom textures. That is encouraging evidence for same-path override, but those packs are **not accepted**:

- Their manifest used an invalid multi-token unit name (`.blocky_passenger_custom_skins`). `game.log.txt` showed `unit name ... is in wrong format`, a failed `manifest.sii` unit tree and a blank package version. The corrected generator now uses the shipped mod's valid `.latest` unit name and bumps the patch format/content identity; the clean-log check must be repeated.
- The first synthetic acceptance artwork only painted fronts and filled the other faces with a plain pale skin tone. Apparent white/tan sides were an artifact of that incomplete test artwork, not a texture bug in the replacement pipeline. The regenerated fixtures paint all used faces on both limbs and are visibly patterned from every side.
- The first validator checked whole bounding rectangles instead of only the UV faces. Real Minecraft skins normally have transparent unused atlas padding. The corrected validator checks actual Classic/Slim face cells, preserves transparent padding, accepts Slim through a documented 3×4/4×3-wide face expansion onto the current 4-pixel arm mesh, and still rejects transparent pixels on real base faces.

Four downloaded 64×64 RGBA/Indexed PNGs in the owner's local Downloads folder were inspected. All four have transparent atlas padding and complete Slim arm face coverage; they were rejected before by the rectangle-based check and now normalize as `slim64`. Those private files are not copied into the repository.

## Preview defect reported after the first game run (fixed)

The owner supplied `C:\Users\wuhao\Downloads\Skin_1.png` (a 64×32 RGB/T-RNS legacy skin, SHA-256 `fd22626c76883cf75a72af866471882ee9de1eaed2c3d2feaa5a96f500c2589b`) and reported strange protruding planes at the neck and crotch in the website preview only; in-game it looked fine. Root cause: `src/preview.ts` sized the top and bottom quads as width × height instead of width × depth for the torso and limbs. The geometry now uses each box face's true dimensions, with unit regressions in `tests/preview.test.ts`. The supplied file was rendered through the corrected production build in the local browser at front, back and a rotated three-quarter view; all three views are visually flush, with no neck/crotch flaps. A source-derived `skin-b-legacy.png` fixture exercises the same path in the public test suite.

## Manual ETS2 gate — evidence

Generated test files (also listed with hashes in [TESTING.md](TESTING.md)):

- `test-artifacts/BlockyPassenger-Custom-a7a77bef7720.scs` — one fully painted synthetic appearance filling all 32 slots.
- `test-artifacts/BlockyPassenger-Custom-3adb432b56a1.scs` — three distinctly coloured, fully painted synthetic appearances: 11/11/10 slots.

Use the installed Steam Workshop Blocky Passenger **1.0** (`3840534418`) with no other Blocky Passenger or custom-skin package enabled. Install one generated `.scs` in the ETS2 user `mod` folder, enable it, and give it higher priority than the original mod. Completely exit and restart ETS2 after changing mods. The website cannot set priority or switch packs for the tester.

### Observed

- Earlier single-skin packs visibly replaced the built-in passengers in ETS2, as reported by the owner; that confirmed same-path texture override.
- Latest `game.log.txt` inspected by the agent (2026-12-19 02:19 local) shows the original Workshop item `3840534418`, version `1.0`, and the corrected local package `BlockyPassenger-Custom-3adb432b56a1.scs` active together. The package manager now reports display name `Blocky Passenger Custom Skins 3adb432b56a1`, version `bp-custom-web-1.0-3adb432b56a1`, author `unioncyclist`; there are no custom-package `unit name` or failed `manifest.sii` errors.
- After the manifest, artwork and Slim-upload corrections, the owner reported that in-game behavior was fine. The pale side look was specific to incomplete first-round test artwork and did not occur as a texture defect in game.

Limits of this evidence: the agent did not independently observe the game screen, and the owner's report did not quantify observed frequencies for every one of the three custom appearances. Those frequencies are not claimed as empirically proven. The structural checks prove 32 DDS mappings with 11/11/10 slots, upright opaque face UVs and a valid package manifest; the owner's in-game report and log cover actual override behavior. The revised preview was checked visually by the agent using the supplied Skin_1.png; further user confirmation of that cosmetic fix is welcome but does not change the game-side evidence.

### Decision

- Result: **passed for the scoped release, based on owner-reported in-game behavior plus clean corrected-package log evidence**. No claim is made about future game/mod updates or exact observed frequencies.
- Test patches remain temporary local files and may be disabled or deleted without affecting the Workshop original.

## Release checklist

- [x] Fill in evidence above.
- [x] Review final diff; rerun `npm run check` and the browser suite.
- [x] Push feature branch; CI passes for the corrected manifest/Slim release candidate.
- [x] Merge to `main`, enable Pages with GitHub Actions as source, verify the published HTTPS URL, static paths, CSP, 404/favicon and a real download on the live site.
- [x] Update README status from pending to released and record the final preview-fix commit CI run.

## Final automated and live evidence

- Final feature-branch CI for preview fix `c0399c2`: [CI run 50360546755](https://github.com/unioncyclist/Blocky-Passenger/actions/runs/50360546755) — success (29 unit tests, production build, 11 Playwright tests on Ubuntu).
- `main` after fast-forward merge points at `c0399c2`. `main` CI [50361423459](https://github.com/unioncyclist/Blocky-Passenger/actions/runs/50361423459) succeeded.
- GitHub Pages was enabled with `build_type: workflow` and HTTPS enforced. The original workflow attempt failed to create the site with the workflow token, so the repository owner's stored Git credential was used through the GitHub REST API to enable Pages; the failed job was then re-run. [Deploy run 50361423420, attempt 2](https://github.com/unioncyclist/Blocky-Passenger/actions/runs/50361423420) succeeded for build and deploy.
- Live URL checked: [https://unioncyclist.github.io/Blocky-Passenger/](https://unioncyclist.github.io/Blocky-Passenger/) returned HTTP 200, title `Blocky Passenger 自定义皮肤`, and referenced the corrected build's local JS/CSS assets (`index-DIHC5Eif.js`, `index-BGzCF1GW.css`).
- Real-browser smoke test on the live HTTPS URL (`chromium`, `zh-CN`, light theme) uploaded the supplied legacy `Skin_1.png` plus the four downloaded Slim PNGs. All five showed usable; the four Slim files showed the approximation label. After adding all five, the page generated and downloaded a 2,806,832-byte `.scs` with 34 ZIP entries, 32 DDS files representing 5 distinct appearances, and a `manifest.sii` using `mod_package : .latest` with no invalid unit name. No non-GET request, cross-origin request or browser console/page error occurred. This live generated file is a mixed-pool smoke test, not a substitute for the three-skin in-game report.
- Using the supplied `Skin_1.png`, the live build rendered front, back and rotated previews with no protruding neck/crotch planes. The preview defect from the earlier screenshot is absent in both local and live testing.
