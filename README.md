# Momo Seek

A hidden-object game for family and friends: find the one icon in a crowd of others, laid over a picture. Every game has a two-word name (HAPPY PEACH); the name gives the same board on every phone, so people on a call can race on the same board.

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

A board link looks like `#sushiro/street/kid/4821`: set, scene, level, board number. It is exact, and links from before sets and scenes were split still open the same board. New games link by name instead, `#g/happy-peach`.

## Game names and the Games list

Every game, solo or together, is one record in the Realtime Database at `/games/<name>`, named ADJECTIVE NOUN from the family-friendly word lists in `js/names.js` (a name already taken is retried). Home's Game name box takes a name in any case, with a space or a hyphen, and opens that game's exact board (or its lobby, for a together game), whatever the Find, Where and Level picks say. The record holds the board (set, scene, level, seed), mode (solo or together), status (active, completed, cancelled), created and ended times, and for together games the players and results; a solo game gets its time, misses and hints when it is found. A game counts as cancelled when its host cancels it, or when it has sat active for more than a day (read that way, `js/games.js`; nothing is deleted). Home lists active together games to join, then the latest 30 games. If the database can't be reached, solo play still opens the plain board link with no name. Old `#room/<code>` links are gone with the old rooms.

The Games list makes game names and the player names typed in together games public to anyone who opens the site; nothing else is stored.

## Adding a board

1. Make the scenes (portrait 2:3, no logos or pins in them) and save them as `scenes/<scene>.webp` (`cwebp -q 80 in.png -o out.webp`).
2. Put each icon as a square-ish PNG in `icons/<id>.png`.
3. Add a set to `catalog.json` (its target icon, its look-alikes, used more on harder levels, and its other decoys), or a scene. A scene may name `parts`, pictures in `scenes/` stacked top to bottom into one tall board (the long arcade), and an `area` (`{"top": 0.2}`) that keeps icons off part of it, such as the sky.

Icons can come from a Codex sticker sheet: 16 die-cut stickers on flat magenta, target first. `tools/cut-stickers.py` keys out the magenta and saves each sticker as a transparent PNG:

```
uv run --with pillow --with numpy --with scipy tools/cut-stickers.py sheet.png icons name1 name2 ...
```

## Playing together

Home has Play together: it makes a named game for the chosen board and shows a lobby with its link (Share). Players open it, type a name (no sign-up) and join; the first to tap Start starts a best-of-3 or best-of-5 for everyone, each phone counting down from the game's server start time. Every round has a new place and a new thing to find (a fixed shuffle seeded by the game, never repeating within a match). The host picks, until the first Start, how to play, the rounds, and a level for each round (Ramp up sets them easiest to hardest); each round's start card and scoreboard heading show that round's level.

- Compete (the default from Grown-up up): one hint each for the whole match, always the widest ring. A round's score is the time plus 2 s a miss and 5 s a hint; the fastest wins the round, more than half the rounds (or the lower total time after all of them) wins the match. The host's levels apply to everyone.
- Just for fun (the default when Home's level is Little or Kid): hints as in solo play, no ranking, no round winner, no champion. Everyone sees a cheer with the player's name when they find it; a round ends when all have found it or given up. Each player starts from the host's round levels and may change their own, so a child plays Little while a grown-up plays Kid on the same thing and place.

Solo play and all board links are unchanged, and the Firebase SDK loads when a game is made or opened or when Home shows the Games list.

The code: `js/match.js` (round plan, levels by round, scoring, pure, tested in `tests/match.test.mjs` and `tests/games.test.mjs`), `js/names.js` (words, parsing), `js/games.js` (status, the list), `js/mp.js` (Realtime Database), `js/room.js` (lobby and scoreboards), `database.rules.json` (default deny; game records validated in shape and size; a listing only as the latest 30 by created time; rounds, how to play and levels settable only before the first round starts; a game changes status only from active, once). The rules cannot tell who writes (no sign-in), so "host only" and "only your own levels" are the page's doing; the rules enforce timing, shape and one-way status. The database is its own Firebase project, `momo-seek-game`, separate from the family photo app. After changing `database.rules.json`, deploy it (`firebase deploy --only database --project momo-seek-game`): pushing the site does not. `check-multiplayer.mjs` plays matches with phones on the Firebase emulator and tries the rules directly: `firebase emulators:exec --only database --project momo-seek-game "node check-multiplayer.mjs"` (needs Java); `check-flow.mjs` runs the same way.

## Checks

`npm test` runs the board-layout tests (also on GitHub for every push). `npm run check` plays a round of each level on an emulated phone in Chrome (no database) (start, a miss, a hint, zoom, the find) and saves screenshots in `out/`; GitHub runs it too and keeps the screenshots.

The logos belong to their owners; this is a non-commercial family game, kept out of search engines.
