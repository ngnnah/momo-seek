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

## Playing together

Home has Play together: it makes a room for the chosen board and shows a lobby with the room's link (Share). Players open it, type a name (no sign-up) and join; the first to tap Start starts a best-of-3 or best-of-5 for everyone, each phone counting down from the room's server start time. Every round has a new place and a new thing to find (a fixed shuffle seeded by the room, never repeating within a match; the level stays the host's). Each player gets one hint for the whole match, always the widest ring. A round's score is the time plus 2 s a miss and 5 s a hint; the fastest wins the round, more than half the rounds (or the lower total time after all of them) wins the match. Solo play and all board links are unchanged, and the Firebase SDK is only loaded when a room opens.

The code: `js/match.js` (round plan, scoring, hint allowance; pure, tested in `tests/match.test.mjs`), `js/mp.js` (Realtime Database), `js/room.js` (lobby and scoreboards), `database.rules.json` (rooms only under `/rooms/<code>`, validated shapes, ignored after a day). The database is its own Firebase project, `momo-seek-game`, separate from the family photo app. `check-multiplayer.mjs` plays a match with two phones on the Firebase emulator and tries the rules directly: `firebase emulators:exec --only database --project momo-seek-game "node check-multiplayer.mjs"` (needs Java).

## Checks

`npm test` runs the board-layout tests (also on GitHub for every push). `npm run check` plays a round of each level on an emulated phone in Chrome (start, a miss, a hint, zoom, the find) and saves screenshots in `out/`; GitHub runs it too and keeps the screenshots.

The logos belong to their owners; this is a non-commercial family game, kept out of search engines.
