# Precursor module (Nucleus run)

Lost Precursor City: hand Professor Robot the Precursor Apparatus, walk into reach of the Sapphire crystal's
barrier box and click one of its barriers. Sits beside `jungle_temple/` and will run under the nuc run governor,
which is responsible for having the apparatus in the inventory. First in-game run 2026-10-14 16:17: crystal claimed in 20.3 s from the nucleus (before the bridge change).

## Files

| File | What it does |
|---|---|
| `main.js` | Logs Professor Robot's spot, finds the crystal's barrier box, modules, event hooks, waypoints |
| `run.js` | **Precursor Run**: robot → apparatus → into reach of the crystal box → claim |
| `crystal.js` | Shared crystal box: find it, plan where to stand, aim and click (identical copy in every module that claims) |
| `trace.js` | `[PCR]` debug trace in `latest.log` and the chat buffer the run reads |
| `travel.js` | Shared nuc run travel (identical copy in every module) |
| `runstat.js` | Shared run stats: step times, `SUMMARY` line, on-screen status, retry budget (identical copy in every module) |
| `locate.js` | Shared structure scanner anchor + locate (identical copy in every module that uses it) |
| `grab.js` | **Precursor Grabber**: `/gfs`, else a bazaar insta-buy, then the swap into its hotbar slot (this module's own copy) |

Dry run: `polinex/script-dev/precursor_city/dry_run.js <script dir> [hidden|noslab|nucleus|noether|plannerfail]`.

## Modules (QOL category)

- **Precursor Waypoints**: main module, its toggle gates every hook. Logs the robot once he's loaded
  (cyan outline) and outlines the top middle of the crystal's box (blue). Both follow the robot into each new lobby on their own.
  The robot spot survives script reloads in the same lobby (same persistence as the jungle).
- **Precursor Run**: start anywhere in the lobby, the nucleus included, once the robot has been logged. Needs a Precursor Apparatus anywhere in the inventory, unless it was already handed in this lobby
- **Precursor Grabber** (off by default), **Apparatus Amount** (1-10) and **Apparatus Slot** (1-9, default 9): first thing the run
  does, before it moves. Carrying a Precursor Apparatus already: no fetch. Otherwise `/gfs precursor_apparatus <amount>`, and only if
  nothing comes out of the sacks an insta-buy of the amount (max 1.5x the bazaar price). The item is then swapped
  into the chosen hotbar slot with `inventory.moveToHotbar`. A failed grab still starts the run, whose own item
  check says what's missing.
  (it's held for the click only when it's in the hotbar).

## Finding the robot

Polinex's structure scanner point for the city ("Precursor City") is fixed relative to it, so the robot's spot =
scanner point + an offset, measured the first time he loads (`[PCR] ANCHOR ...`) and saved for good
(`script.set("structureOffset")`). Every later lobby places him from the scanner alone; the real robot replaces
the estimate when he loads. A spot restored after a script reload (or held across a lobby change) is checked against
this lobby's scanner once a second and replaced if it's from another lobby. Before the first measurement, starting the run with no robot logged travels
(`locate.js`) to the scanner's city until he loads.

## Geometry

- Robot spot = feet block of Professor Robot. His nameplate is usually a hologram stand above an unnamed body,
  so the lowest entity within 1.2 blocks under the nameplate is taken as his feet.
- Crystal box = the 11x13x11 barrier box at the structure scanner point (= the robot's feet block) + (-21, 4, 16),
  checked against the barriers (2026-10-22: 629..639 119..131 637..647 with the robot at 650 115 621). Assumes the
  city is never rotated between lobbies, same as the jungle temple. A saved `crystalOffset` is no longer read.

## The run

1. **travel**: shared `travel.js` to a free floor block beside him. From the nucleus his area isn't loaded
   (`void_air`), so nav hops onto scanned standable blocks until it loads, then Polinex's full planner
   (`etherwarp.pathfindTo`: walk + etherwarp + Instant Transmission) takes over. The landing is re-picked every
   second while the area loads. A landing within 6 blocks on his level with a straight walk counts as arrived,
   instead of letting the planner recalculate a last hop around hard stone.
2. **approach**: walks the last bit if the planner landed more than 2.8 blocks out, and waits for his entity
   (entities only load nearby).
3. **give**: face him and left click (user); a crosshair that misses him re-aims (counts as a try). Confirmed by
   `[NPC] Professor Robot: That's not one of the compon-` (Mado's hand-in line, cut off) or `This will work just
   fine`, or by the apparatus leaving the inventory. `...not one of the components I need!` is his refusal and never
   counts. A click that didn't go out (`leftClick()` false) is retried next tick, not counted. "Thanks for bringing" means a part was taken instead, which gets logged. 3 tries.
   `You've already completed the task! Go claim your crystal!` (apparatus handed in earlier this lobby) counts as
   taken too. With no apparatus at all the run clicks him once to check, and stops only if he doesn't say that.
4. **toCrystal**: finds the box (waits up to 3 s for it to load, up to 20 s after a hand-in while its barriers are gone, logging what
   the box reads every 5 s) and plans the cheapest floor block in reach of it
   from where you are, then the straight W walk with yaw re-aim and coast release, the same as the jungle crystal
   walk. Uses nav from the start if it's over 25 blocks or there's no straight line, and falls back to nav after
   a 0.5 s stall or 6 s. Stops as soon as a barrier of the box is within 3.5 blocks, wherever that is.
5. **claim**: aims at the nearest barrier visible from where it stopped (a jump click only if nothing is in reach
   standing), clicks with the crosshair on the box, success on `CRYSTAL FOUND`. A `haven't earned this Crystal`
   reply is retried for 6 s (the robot is still talking after the hand-in), with up to 5 clicks. Nothing in reach
   plans again from there (retry).

Verified 16:17: hand-in line `That's not one of the compon-` with the apparatus held, then "Wait a minute. This
will work just fine."; left click on the barrier at (647, 116, 765) claims (`✦ CRYSTAL FOUND (2/5)`, Sapphire).
The box is only checked when the crystal walk starts, since it reads `void_air` from the nucleus. Claims logged by
the crystal_scan probe 2026-10-22: the box's corner barrier 639 119 637 from 1.6-1.9 out, first click every time.

## Retries, status line, summary

Retries (up to 2 per run, `RETRY` in `latest.log`): travel or the approach goes back to travel, the robot not taking the apparatus goes back to the approach, the crystal walk or look tries the crystal walk again. Stops you or the game cause (toggled off, death, world change, low health) and missing items never retry. While it runs, a status line at the top of the screen shows the step and times; each run ends with one `SUMMARY` line in `latest.log`.
