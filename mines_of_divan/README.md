# Mines of Divan module (Nucleus run)

Mines of Divan, fully automated: travel in, metal-detect until the Scavenged items drop, hand each to its
Keeper, claim the Jade crystal, travel back to the Crystal Nucleus. Same layout as `precursor_city/` and
`goblin_holdout/`. Not run in game yet: everything below is from NEU/SkyHanni's solvers, the wiki and a dry run.

## Files

| File | What it does |
|---|---|
| `main.js` | Finds the mines from its Keepers, modules, buttons, event hooks, waypoints |
| `run.js` | **Mines of Divan Run**: travel → detector → hunt → keepers → claim → nucleus |
| `solver.js` | Keeper offsets, the 42 treasure spots, the detector maths |
| `trace.js` | `[MOD]` debug trace in `latest.log`, the chat buffer and the latest detector reading |

Dry run (fake Polinex globals, kept outside the scripts folder): `node dry_run.js <script dir> [noDetector|haveTwo|noNucleus|savedClaim] [seed]`.

## Modules (QOL category)

- **Mines of Divan Waypoints**: main module, its toggle gates every hook. Logs the mines once a Keeper is
  loaded and outlines the centre (white), the four Keeper spots, the treasure candidates (yellow, red once
  solved) and the claim spot. Buttons:
  - **Claim Spot At My Feet**: stand where you claim the crystal, look at it, press. Saved relative to the
    mines, so it carries over to every lobby. Without it the run picks a spot in reach by itself.
  - **Nucleus Spot At My Feet**: stand where the run should end in the nucleus, press. The nucleus doesn't
    move between lobbies, so this is saved once. Without it the run stops at the crystal.
  - **Reset**: forget the mines in this lobby.
  The mines centre survives script reloads in the same lobby (same TEMPORARY persistence as the others).
- **Mines of Divan Run**: start anywhere in the lobby once the mines have been logged. Needs the Metal
  Detector in the **hotbar** (it fetches one from the Keeper of Lapis if you have none) and an etherwarp
  item for the planner (falls back to walking).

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

1. **travel**: `etherwarp.pathfindTo` a floor block near the centre, nav bridging while it's unloaded, walking
   after two planner failures. 60 s.
2. **decide** (after every step): crystal done → nucleus; all four in → claim; carrying an owed item →
   nearest owed Keeper; no detector → Keeper of Lapis; else hunt.
3. **hunt**: hold the detector, stand still 3 ticks, take a reading that arrived 250 ms after stopping,
   keep the known spots that match it (intersected with the last reading's). One left → walk onto it. Several →
   walk toward the nearest and re-read after 8 blocks. None → re-read from 5 blocks away (3 strikes).
   Found = chat `You found ... with your Metal Detector!`. If nothing in 2.5 s on the spot it re-reads,
   and right-clicks a chest if one shows up next to it; two misses drop that spot. 90 s per treasure.
4. **toKeeper / give**: walk to him, hold the item if it's in the hotbar, face + right click
   (`entity.interact` if the crosshair misses). Lines: `Excellent! You have returned the Scavenged ...`,
   `already restored`, `You found all of the items! Behold... the Jade Crystal!`, and the
   `haven't placed / already placed the Jade Crystal` replies (= this area is already done). 3 tries.
5. **toClaim / look / claim**: the barrier cluster below centre + `(5, 17, 5)` is the crystal; walk to the
   saved spot (or the nearest standable spot with the crystal within 4.2 blocks of your eye), face it, left
   click until `CRYSTAL FOUND` (or `already placed this crystal`), retrying a refusal for 6 s.
6. **toNucleus**: same travel as step 1, to the saved nucleus spot.

## Unverified, check these first in game

- How a treasure is actually collected. The run assumes standing on the spot with the detector held does it
  (falls back to clicking a chest if one appears). The `HUNT on the treasure spot` and `WARN no treasure
  message` lines show what happened.
- Whether Keepers take an item that isn't in the hotbar. The run clicks without holding it in that case
  (same as the goblin egg / precursor apparatus); move the Scavenged items to the hotbar if that fails.
- The exact `already restored` wording, and whether a Keeper you already gave an item to this cycle can
  drop again from treasure.
- The y shift between a Keeper's nametag and the offsets: watch the `x/42 treasure spots check out` line.
