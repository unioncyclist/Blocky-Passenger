# Compatibility baseline

## Target

| Field | Value |
|---|---|
| Game | Euro Truck Simulator 2 1.62.3.3s (rev. 7173c707daa0), as recorded by the local test installation |
| Platform | Steam Workshop |
| Workshop item | `3840534418` |
| Display name | `blocky passenger` |
| Author | `unioncyclist` |
| Package version | `1.0` |
| Inspected content | `universal/` payload downloaded into the local Steam Workshop cache |
| Inspection date | 2026-12-19 |

The site is allowed to target this one verified baseline only. It cannot inspect a player's installed files. Updating the site to another release requires repeating the wrapper audit and the in-game acceptance checks.

## Recorded payload

- 410 files, 8,762,190 bytes.
- 151 `.pmd` files (the pose models).
- 32 skin colour maps at `material/blocky/skin_01.dds` through `material/blocky/skin_32.dds`.
- Each released colour map is 87,536 bytes: 256×256, BC3/DXT5, nine mip levels. Example `skin_01.dds` SHA-256: `0fad42262e569ddb659cb423e1634f091243b63a4cf7a3f54ee330a619f01631`.
- Canonical sorted-path tree SHA-256 of the inspected payload: `ad325b5410418e0b5b679db7015a87651d480e5cf071b0b2743ca5a4d74243ff`.
  The tree hash is SHA-256 over sorted lines of the form `relative/path\0<file SHA-256>\n`.
- The texture chain was followed through the material and TOBJ files: all 32 TOBJ files point at the matching colour map names, and materials select those textures. The full detailed analysis lives in the adjacent ETS2 project; this repository only records the facts needed by the web tool.

## Patch contract

The generated local `.scs` contains only:

- `manifest.sii`
- `description.txt`
- 32 files at the same paths as the released colour maps above

It contains no TOBJ, MAT, definition, model, animation, icon or built-in skin. Consequently, the original mod's brightness settings (`diffuse 0.70`, `specular 0.02`) are not changed by this patch.

The archive is a standard Store (uncompressed) ZIP with the `.scs` extension and a root-level layout, not a Workshop upload wrapper under `universal/`. The in-game gate must confirm that this container and load order are accepted by ETS2.

The manifest uses `mod_package : .latest`, matching the shipped package's unit name. SCS unit-name tokens are limited to 12 characters, so a long multi-token identifier is invalid even if the ZIP is still mounted; the generator test explicitly guards this regression. The manifest's package version is content-derived, while `description.txt` states the required original version.

## Re-auditing after a Workshop update

1. Record the new Workshop item/package version and dated payload tree hash.
2. Enumerate the skin colour maps referenced by the original mod's materials/TOBJs.
3. Confirm there are still exactly 32 owned look/shader slots and that replacing only the colour map paths affects all relevant models.
4. Build the one-skin and three-skin packs with the web converter.
5. Repeat the controlled test on the clean original + one local patch configuration and document it in [VALIDATION.md](VALIDATION.md).
6. Update the on-page compatibility badge, the immutable baseline constants in `src/types.ts`, tests, and this document only after evidence is complete.

Do not broaden the badge to "1.0+" or imply automatic compatibility detection.
