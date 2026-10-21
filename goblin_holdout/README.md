# Goblin Holdout module (Nucleus run)

Goblin Holdout: give King Yolkar a Goblin Egg until he covers you in his foul stench, travel to the Goblin
Queen's den and claim the Amber crystal. Verified in game 2026-10-14 (throne finder matched in 4 lobbies).

## Files

| File | What it does |
|---|---|
| `main.js` | Logs King Yolkar, finds the throne by block scan, modules, buttons, event hooks |
| `run.js` | **Goblin Holdout Run**: travel → approach → give → findDen → toDen → toSpot → look → claim |
| `trace.js` | `[GBH]` debug trace in `latest.log` and the chat buffer the run reads |
| `travel.js` | Shared nuc run travel (identical copy in every module) |
| `runstat.js` | Shared run stats: step times, `SUMMARY` line, on-screen status, retry budget (identical copy in every module) |
| `locate.js` | Shared structure scanner anchor + locate (identical copy in every module that uses it) |
| `grab.js` | **Goblin Grabber**: `/gfs`, else a bazaar insta-buy, then the swap into its hotbar slot (this module's own copy) |

## Modules (QOL category)

- **Goblin Holdout Waypoints**: logs the king and the throne, and re-finds both in a new lobby.
- **Goblin Holdout Run**: needs a plain **Goblin Egg** (coloured eggs are skipped so they aren't wasted).
- **Goblin Grabber** (off by default), **Egg Amount** (1-10) and **Egg Slot** (1-9, default 8): first thing the run
  does, before it moves. Carrying a Goblin Egg already: no fetch. Otherwise `/gfs goblin_egg <amount>`, and only if
  nothing comes out of the sacks an insta-buy of the amount (max 1.5x the bazaar price). The item is then swapped
  into the slot inside the main section's **Grab Menu Command** menu (`/av` by default), since scripts can't
  open the inventory. A failed grab still starts the run, whose own item check says what's missing.
  Setting **Nucleus Shortcut** (on): allow `/warp nucleus` to the den when that route is faster.

## Finding the king and the den

Polinex's structure scanner points are fixed relative to their structures (feature list: "Goblin Queen/King"; the
queen is the den). King Yolkar's feet = king point + offset, the throne anchor and its rotation = queen point +
offset; both are measured the first time each loads (`[GBH] ANCHOR ...`) and saved for good (`kingStructureOffset`,
`denStructureOffset`). Later lobbies place both from the scanner alone; the real king and the block scan replace the
estimates when they load. A king or den held from another lobby (restored after a reload, or a missed lobby change)
is checked against this lobby's scanner once a second and replaced. The queen's scanner point isn't exact (it
alternated between two spots 6 blocks apart in one lobby), so the den is only called stale beyond 8 blocks. Before the king's first measurement, starting the run with no king logged travels
(`locate.js`) to the scanner's king until he loads.

## How the crystal is found

The crystal doesn't always render, so the throne is found from the blocks under it instead: fire-topped
cauldron braziers either side, a cyan terracotta seat between them and clay behind. Only cauldrons are scanned
(about 42 per lobby, one match); the pattern is tried in 4 rotations, mirrored too.

## The run

1. **travel / approach**: shared `travel.js` to the king. In reach means within 2.8 flat **and** level with him
   (under 2 blocks of height); landing under or over his platform travels again (twice at most).
2. **give**: left click him with the egg (a player standing on him is never taken for him), up to 12 clicks, until `/yolkar.*(well done|covering you in my foul stench)/`.
   Lines seen: click 1 "Bring me a Goblin Egg of any type!", click 2 "I'm covering you in my foul stench as we
   speak..." (the real success). With stench already on: "You must hurry! ...before my stench escapes you!",
   which counts as accepted too. Out of reach before a click goes back to the approach instead of clicking.
3. **chooseRoute**: from the moment the den is known (often during travel), the den route is planned in the
   background with `nav.findPathAsync(from, den, { allowEtherwarp })` (blended walk + etherwarp, no movement): from
   the king, from where `/warp nucleus` lands, and from where you actually stand at the give. Each plan's time is
   estimated: walking legs at your walking speed (measured every run, script store `walkBps`), 0.6 s per etherwarp,
   plus the measured `/warp` time (`nucWarpMs`) for the nucleus one, which has to win by 1.5 s. **warpNucleus**
   sends `/warp nucleus` and waits to land (10 s). **followDen** follows the chosen plan with `nav.followPath`. A
   missing plan, a follow that won't start or stops short, or a warp that never lands falls back to toDen.
   `ROUTE` lines in the log show the plans and the choice. Untested in game.
4. **toDen / toSpot**: shared `travel.js` to the claim spot (the den is ~170 blocks out, past the planner's range),
   then a straight walk onto it. A walk that ends more than 1.5 blocks off travels again, and the run never clicks
   the crystal from further than that.
5. **claim**: stand at seat centre + `(-2.8, -2, -0.354)` (rotated with the throne), look `269.8 / -26.8` with a
   small one-off jitter, jump with the real jump key and left click on the first tick the jump stops rising.
   Never rotates during the claim. Success: `CRYSTAL FOUND`; `already placed this Crystal` counts as done;
   `haven't earned this Crystal` = no stench.

## Notes

- Plain clicks from the floor hit a barrier and get no reply; the jump click is what works.
- Losing the stench (water, timeout) means going back to the king.

## Retries, status line, summary

Retries (up to 2 per run, `RETRY` in `latest.log`): travel or the approach goes back to travel, no stench goes back to the approach, the den steps go back to the den trip, and "haven't earned this Crystal" (stench wore off) goes back to the king. Stops you or the game cause (toggled off, death, world change, low health) and missing items never retry. While it runs, a status line at the top of the screen shows the step and times; each run ends with one `SUMMARY` line in `latest.log`.
