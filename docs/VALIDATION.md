# Validation record

Status: **in progress — static and browser checks passed; ETS2 acceptance pending**

## Automated checks

Run `npm run check` and `npm run test:e2e` in the repository root.

| Layer | Evidence | Status |
|---|---|---|
| TypeScript | Strict type-check and Vite production build | Pass on feature branch |
| PNG / layout | Classic, legacy, overlay, Slim, transparency, dimensions, CRC, APNG, 16-bit normalization; 20 unit tests | Pass |
| DDS | Header/container shape, nine mips, independent decoder with bounded colour error; Pillow opened and fully decoded generated 256×256 opaque textures | Pass |
| Pool | 1–32 appearances, remainder balance, deterministic digest ordering; 3-skin patch has 11/11/10 slots | Pass |
| Package | Deterministic Store ZIP, 34 entries, manifest/description, no original assets or uploaded names | Pass |
| Browser | Chromium: upload, preview controls, language/theme, rejection paths, download, invalidation, reload privacy, WebGL fallback, mobile overflow, no third-party or POST requests | 10 Playwright tests pass on feature branch |

The synthetic test images and all test packs are generated locally. They are not original skin assets and do not count as in-game evidence.

## Manual ETS2 gate (to be completed)

Generated test files (also listed with hashes in [TESTING.md](TESTING.md)):

- `test-artifacts/BlockyPassenger-Custom-705032cf64a2.scs` — one synthetic appearance filling all 32 slots.
- `test-artifacts/BlockyPassenger-Custom-da0c42e8b180.scs` — three distinctly coloured synthetic appearances: 11/11/10 slots.

Use the installed Steam Workshop Blocky Passenger **1.0** (`3840534418`) with no other Blocky Passenger or custom-skin package enabled. Install one generated `.scs` in the ETS2 user `mod` folder, enable it, and give it higher priority than the original mod. Completely exit and restart ETS2 after changing mods. The website cannot set priority or switch packs for the tester.

### Test A — one-skin override

- [ ] Original plus single-skin patch enabled, patch priority higher, all other custom patches disabled.
- [ ] Fully exit and restart ETS2.
- [ ] In a coach passenger scene, the custom orange/blue synthetic appearance actually appears on passengers.
- [ ] No built-in Blocky Passenger appearance is observed while the patch is enabled.
- [ ] The custom texture is upright and opaque; no missing faces, black/transparent holes or washed-out materials beyond the original baseline.
- [ ] No blocking `mover_desc`, material, texture, model or duplicate-unit errors in `game.log.txt`. Record relevant log lines.
- [ ] Disable the local patch and restart; original skins return.

Record tester/date, game version, screenshots, relevant log excerpts, and the tested file SHA-256 here after observing the game.

### Test B — three-skin pool

- [ ] Disable/remove the single-skin test patch. Enable only the three-skin patch together with original 1.0.
- [ ] Fully exit and restart ETS2.
- [ ] Observe all three custom appearances across passengers over enough rides; built-in skins do not appear.
- [ ] The three-skin archive maps 32 textures as 11/11/10 (static proof), not 32 fresh random draws per passenger.
- [ ] No blocking errors; custom textures remain upright.
- [ ] Disable the patch and restart; original skins return.

Finite observation cannot prove the engine's exact long-run frequencies. Acceptance covers whether the override and multiple custom appearances work; slot-count probability is verified structurally.

### Decision

- Result: **pending**
- If either test fails because the overlay/container is not honored: stop. Do not enable Pages or present the lightweight-patch approach as working. Revisit requirements before building a larger fallback that would require redistributing original assets.

## Release checklist

- [ ] Fill in manual evidence above.
- [ ] Review final diff and rerun `npm ci`, `npm run check`, Playwright.
- [ ] Push feature branch; wait for CI success.
- [ ] Only after approval: merge to `main`, enable Pages with GitHub Actions as source, verify the published HTTPS URL, static paths, CSP, 404/favicon and a real download on the live site.
- [ ] Update README status from pending to released.
