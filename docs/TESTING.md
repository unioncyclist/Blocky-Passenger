# Manual ETS2 acceptance notes

The browser suite writes two ready-to-test local patches to `test-artifacts/` every time it runs:

| File | Content | SHA-256 |
|---|---|---|
| `BlockyPassenger-Custom-705032cf64a2.scs` | One synthetic appearance, all 32 slots | `6A4CEBC3139F2D13FC3823C5FFA266E5503CBFC3108843C660F7594BB2074422` |
| `BlockyPassenger-Custom-da0c42e8b180.scs` | Three synthetic appearances, 11/11/10 slots | `62457B9022ECED7872A227D9D4C29097650F2D2EA7B7D554987FCBAC58C65BCE` |

These hashes describe the current generated test artifacts, not a fixed product API. A rebuilt patch for different images gets its own content ID and name.

## Test in order

1. Confirm the Steam Workshop original is Blocky Passenger **1.0**, item `3840534418`. The page cannot verify this for you.
2. Copy **only** `BlockyPassenger-Custom-705032cf64a2.scs` into `Documents\Euro Truck Simulator 2\mod` (or the equivalent ETS2 user document directory).
3. Start ETS2. In the Mod Manager, enable original Blocky Passenger and this patch. Make the local patch's priority higher than the original. Disable any other generated custom-skin patches and any other Blocky Passenger variants.
4. Completely exit ETS2 and start it again. Enter a route with coach passengers. Confirm the orange/blue synthetic character appears instead of every built-in look. Note anything that looks wrong: blank/missing texture, upside-down texture, no effect at all, or a crash.
5. Back in the Mod Manager, disable the one-skin patch. Confirm the built-in skins return after a restart. Stop the game before changing files again.
6. Remove/disable the single-skin patch, copy `BlockyPassenger-Custom-da0c42e8b180.scs` into `mod`, enable it above the original, restart and check that the three synthetic appearances all appear and no built-in appearance does. Their pool share is 34.375% / 34.375% / 31.25% by design.
7. Note the relevant `game.log.txt` lines, the exact game version, and screenshots. Keep the game stopped before removing or swapping test packs.

Do not enable both test packs at once. Both intentionally own the same `material/blocky/skin_01.dds` ... `skin_32.dds` paths, so only one may override the original at a time.

If the custom appearance does not appear, do not repeatedly reload. Check version, original enabled, patch priority, only one custom patch active, and full restart. If it still fails, keep `game.log.txt`; that is evidence that the lightweight overlay approach needs reassessment, not something the page can fix.

