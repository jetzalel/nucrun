# Mines of Divan module (Nucleus run)

Mines of Divan, fully automated: travel in, metal-detect until the Scavenged items drop, hand each to its
Keeper, claim the Jade crystal. The run ends at the crystal (the governor will own travel between areas). Same layout as `src/precursor/` and
`src/goblin/`. Run in game: the detector solver, travel in and chest opening work; see the end for what's still open.

## Files

| File | What it does |
|---|---|
| `main.js` | Finds the mines from its Keepers, modules, buttons, event hooks, waypoints |
| `run.js` | **Mines of Divan Run**: travel → detector → hunt → keepers → claim; parts by topic in `run/` |
| `storage_check.js` | Which slots of an open `/ec` page or backpack are full or empty |
| `tracer.js` | Shared base of the trace (`src/shared/`) |
| `solver.js` | Keeper offsets, the 42 treasure spots, the detector maths |
| `travel.js` | Shared nuc run travel (`src/shared/`) |
| `runstat.js` | Shared run stats: step times, `SUMMARY` line, on-screen status, retry budget (`src/shared/`) |
| `locate.js` | Shared structure scanner anchor + locate (`src/shared/`) |
| `trace.js` | `[MOD]` debug trace in `latest.log`, the chat buffer and the latest detector reading, on top of `tracer.js` |
| `storage.js` | Shared: takes items out of `/ec` pages and `/bp` slots (Tools From Storage) (`src/shared/`) |

Dry runs: `dev/storage_dry.js` and `dev/locate_dry.js` (see `dev/run_all.js` for their scenarios).

## Modules (QOL category)

- **Mines of Divan Waypoints**: main module, its toggle gates every hook. Logs the mines once a Keeper is
  loaded and outlines the centre (white), the four Keeper spots, the treasure candidates (yellow, red once
  solved) and the claim spot the run picked. A new lobby replaces the mines on its own.
  The mines centre survives script reloads in the same lobby (same persistence as the others).
- **Mines of Divan Run**: start anywhere in the lobby once the mines have been logged. Moves a Metal
  Detector from the main inventory into the hotbar when needed, or fetches one from the Keeper of Lapis if you
  have none. An etherwarp item lets the planner warp; otherwise it walks.

- **Polinex Detector** (on by default): once in the mines with a detector in the hotbar (and the hunt loadout on), the treasure hunt
  is handed to Polinex's own `Metal Detector Macro` with `macro.takeover`. Every tick the run counts the owed Scavenged
  items carried; once all are, `until()` hands back and the keepers and Jade claim run as before. Inside Nuc Run the
  takeover stops the Nuc Run macro and starts it again on hand-back; the governor keeps its run through that
  (`HANDOFF` lines). Not handed back after 6 min ends the run; the macro stopped by hand or a failsafe ends the run
  (and Nuc Run). **With it on, our own hunt below is never used** (user 11-22): the macro switching itself off or
  standing still 15 s by a treasure is turned back on (up to 5 times a run, not within 3 s of starting, not right after
  a failsafe); anything that used to hand the hunt to us (no such macro listed, no takeover, it wouldn't start, the
  sidebar never saying Mines of Divan, a failsafe, the restarts used up) ends the Divan run with `Polinex Detector:
  <why>`. Off, or switched off mid-run: our own hunt.
- **Tools From Storage** (off by default) and **Tool Storages** (e.g. `ec 5, ec 6, bp 1`): see step 0 below.
- **Etherwarp Hunt** (off by default): a treasure more than 10 blocks away or 3+ blocks above/below is reached by a
  direct etherwarp onto a full-block stand spot beside it in sight (inside the area, `HUNT treasure ... warp to ...
  etherwarp hunt`), skipping the walk pricing. No spot in sight walks as before. Probes and repositions always walk.
- **Divan Loadout Swap** (off) with **Divan Loadout** / **Divan Return Loadout** (1-12): swaps to the Divan loadout
  through Polinex's native `helper.loadout` swap just before the first treasure hunt (e.g. one with the Mole pet: +25% Scavenged items), and to
  the return loadout after the Jade claim (the same number keeps it, e.g. the Mole for the nucleus loot bundle). No
  hunt (all four tools from storage) means no swap. The run waits for the helper's completion; a failed swap logs a
  `WARN` and the run carries on.

## Geometry (from NEU's CrystalMetalDetectorSolver, checked against SkyHanni's list)

- Centre = Keeper block + its offset: Diamond `(33, 0, 3)`, Lapis `(-33, 0, -3)`, Emerald `(-3, 0, 33)`,
  Gold `(3, 0, -33)`. Every Keeper match proposes a centre (plus y −3..+3 for nametag stand vs body) and the
  one where the most treasure spots are a gold/prismarine/wool/glass/terracotta block with air above wins.
  Below 8/42 it's kept but re-checked every second until the area loads.
- Treasure only spawns at centre + one of 42 offsets (y −19 to −22, the mines floor). SkyHanni's 39
  are all in NEU's 42 once shifted by `(5, 17, 5)`, which is also where the crystal's barrier hitbox tops out.
- `TREASURE: 12.3m` = distance from your feet to the treasure block + `(0, 1, 0)` (its corner, not middle),
  rounded to 1 decimal.

## The run

0. **fetch** (Tools From Storage on, and not all four tools already carried): opens each Tool Storage in order
   (`/ec 1-9`, `/bp 1-20`) and shift-clicks out every Scavenged tool still missing, one of each, before opening the
   next; the tools don't need to be in the hotbar. Anything no storage had is metal-detected as usual. If no
   storage held any of them, later runs skip the storages (`STORAGE skipped`) until Tool Storages changes or the
   script reloads. A full inventory stops the grab; a storage that never opens is skipped and doesn't count as
   empty. The reverse of the Divan Tool Stash script (`polinex/scripts/divan_stash`).
1. **travel**: shared `travel.js` (nav hops while far or unloaded, then the etherwarp planner) to a full block
   near the middle (keeper floors, centre, treasure floor, rotated per planner miss). Done once the sidebar says
   Mines of Divan. The centre falls back to `skyblock.chStructures()` "Mines of Divan" + the saved offset (`(4, -5, 4)` until one is
   saved) until a Keeper loads. A verified Keeper centre re-measures that offset (`[MOD] ANCHOR ...`) and saves it.
   A centre restored after a reload starts unverified and is dropped if this lobby's scanner puts the mines elsewhere.
2. **decide** (after every step): crystal done → finish; all four in → claim; carrying an owed item →
   nearest owed Keeper; no detector → Keeper of Lapis; else hunt.
3. **hunt**: hold the detector, stand still 3 ticks, take a reading that arrived 250 ms after stopping,
   keep the known spots that match it (intersected with the last reading's). One left → go to the closest
   reachable stand spot with a clear line to it. Several → walk toward the nearest and re-read after 8 blocks.
   None → re-read from somewhere new; 3+ spread readings with no known spot → solve for the block directly.
   The treasure is a visible chest: once one is within 3.5 of the eye with a clear line, aim and click it.
   Click order: left click (attack key), one right click, then left fallbacks (`legitLeftClick`, `leftClick`).
   Found = chat `You found ... with your Metal Detector!`. 90 s per treasure.
   - **Area floor**: below the treasure floor you leave the Mines of Divan (detector silent, chests ignore
     clicks). The floor starts at centre −21 and drops to any height where a detector reading arrives after
     0.7 s on the ground, or to the y of a treasure chest it sees (chests only spawn inside); standing outside
     the area marks that height bad and climbs back above it. Chests are never picked as stand spots.
   - **Stalls**: nav idle for 1.5 s short of its spot counts as arrived within 6 blocks of the treasure
     (walks the rest straight), else the spot is re-planned.
4. **toKeeper / give**: walk to him, hold the item if it's in the hotbar, face + right click
   (`entity.interact` if the crosshair misses). Lines: `Excellent! You have returned the Scavenged ...`,
   `already restored`, `You found all of the items! Behold... the Jade Crystal!`, and the
   `haven't placed / already placed the Jade Crystal` replies (= this area is already done). 3 tries.
5. **toClaim / claim**: the crystal is the 11x13x11 barrier box at the scanner point + `(-1, 0, -1)` (its max corner
   is centre + `(5, 17, 5)`). The claim spot is its roof by etherwarp when all four items were carried and you have
   an etherwarp item (wins over a ground spot up to 20 blocks closer; a planner that won't warp there falls back to
   a ground spot), otherwise the cheapest floor block in reach. Any spot with a barrier within 3.5 blocks counts as
   arrived. Then aim at the nearest visible barrier and left click with the crosshair on the box (a jump click only
   when nothing is in reach standing). Repeats until `CRYSTAL FOUND` (or `already placed this crystal`), retrying a
   refusal for 6 s. Untested in game (no dry case reaches the claim yet).

## Unverified, check these first in game

- The learned area floor and the nav-idle handoff (`detector read at feet y`, `nav idle` lines).
- Whether the single right click ever opens a chest the left click didn't (`click #N (rightClick)`).
- Whether Keepers take an item that isn't in the hotbar. The run clicks without holding it in that case
  (same as the goblin egg / precursor apparatus); move the Scavenged items to the hotbar if that fails.
- Etherwarp Hunt: that `etherwarp.canReach` landings beside a treasure aren't refused or bounced inside the mines,
  and the warp-to-dig time against walking (compare `[MOD] SUMMARY` hunt seconds with the setting on and off).
- Tools From Storage: ender chest titles (only backpack titles were seen by the stash script), and that a
  shift-click out of `/ec` and `/bp` lands in the inventory (`STORAGE took ...` lines).
- The exact `already restored` wording, and whether a Keeper you already gave an item to this cycle can
  drop again from treasure.
- The y shift between a Keeper's nametag and the offsets: watch the `x/42 treasure spots check out` line.

## Retries, status line, summary

Retries (up to 2 per run, `RETRY` in `latest.log`): travel, the walk to a keeper and the walk to the claim spot get another go. The treasure hunt and the hand-ins don't. Stops you or the game cause (toggled off, death, world change, low health) and missing items never retry. While it runs, a status line at the top of the screen shows the step and times; each run ends with one `SUMMARY` line in `latest.log`.
