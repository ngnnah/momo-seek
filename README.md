# Momo Seek

A hidden-object game for family and friends: find the one icon in a crowd of others, laid over a picture. Every board has a number; the same number gives the same board on every phone, so people on a call can race on the same board.

Play: https://ngnnah.github.io/momo-seek/

## How a board is made

Any thing to find goes on any place (`catalog.json`). Things: Momo's sock, Dad's glasses, Our bike, Momo's tent, Clownfish, Egg sandwich, Doctor Yellow, Sushiro. Places: Osaka Castle Park, Osaka aquarium, Long arcade and Long reef (each three pictures joined), Momo's play corner, Fuji field, Lake Motosu, Konbini shelf, Street, Satellite, Transit. Home has Surprise me for a random pair.

A board is a background scene plus a set of icons. The scene has no icons of its own: the page scatters them on top from the board number (`js/layout.js`), so the game always knows where the target is, and one scene makes endless boards. The scenes are drawn with Codex in the private image-gen repo, concept `seek-scenes`, and copied here as WebP.

Levels (`LEVELS` in `js/layout.js`):

| Level | Icons | Look-alikes |
| --- | --- | --- |
| Little, 3 to 5 | 10, big | none |
| Kid, 6 to 9 | 40 | a few |
| Grown-up | 150, small | many |
| Expert | 400, mixed sizes, tilted, no badges | most, plus 30 changed copies of the target (mirrored, upside down, recoloured) |

The target always stands clear of the other icons; Hint rings an area around it, tighter each time, and brings it into view. The board pinches, drags and double-taps to zoom inside its own box; a tap that would be the first half of a double tap only counts as a miss after a third of a second. Scenes are upscaled 3× (Upscayl, `high-fidelity-4x` for photos, `digital-art-4x` for flat maps, then shrunk to 3072 px wide) so they stay sharp up close.

A link looks like `#sushiro/street/kid/4821`: set, scene, level, board number. Links from before sets and scenes were split still open the same board.

## Adding a board

1. Make the scenes (portrait 2:3, no logos or pins in them) and save them as `scenes/<scene>.webp` (`cwebp -q 80 in.png -o out.webp`).
2. Put each icon as a square-ish PNG in `icons/<id>.png`.
3. Add a set to `catalog.json` (its target icon, its look-alikes, used more on harder levels, and its other decoys), or a scene. A scene may name `parts`, pictures in `scenes/` stacked top to bottom into one tall board (the long arcade), and an `area` (`{"top": 0.2}`) that keeps icons off part of it, such as the sky.

Icons can come from a Codex sticker sheet: 16 die-cut stickers on flat magenta, target first. `tools/cut-stickers.py` keys out the magenta and saves each sticker as a transparent PNG:

```
uv run --with pillow --with numpy --with scipy tools/cut-stickers.py sheet.png icons name1 name2 ...
```

## Checks

`npm test` runs the board-layout tests (also on GitHub for every push). `npm run check` plays a round of each level on an emulated phone in Chrome (start, a miss, a hint, zoom, the find) and saves screenshots in `out/`; GitHub runs it too and keeps the screenshots.

The logos belong to their owners; this is a non-commercial family game, kept out of search engines.
