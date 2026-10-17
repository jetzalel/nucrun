# Changelog

## 2026-10-17: shared travel, Divan fixes, Bal module (PR #4)

### Added
- `travel.js`, one shared travel used by every module (identical copies; edit all together). nav hops onto
  scanned standable blocks while the target is far or unloaded, then Polinex's etherwarp planner. Replaces the
  per-module travel to each area's NPC, which froze the game on long failed routes.
- `bal_starter/`: Bal module. Anchors on the barrier cage (Polinex's Bal detection drifts), travels onto the
  roof, waits for Bal to grow, shoots him with a bow, claims from the roof once his hp shrinks.
- `AGENTS.md` (repo guide and Polinex API quirks), READMEs for Goblin and Bal.

### Changed
- Jungle, Precursor, Goblin: travel to the guardian / robot / king goes through `travel.js`.
- Mines of Divan:
  - Trip in uses `travel.js`; the centre falls back to `skyblock.chStructures()` until a Keeper loads.
  - The run ends at the crystal (no return to the nucleus; the governor will own that).
  - Treasure is a visible chest that gets clicked: left click, then **one** right click, then left fallbacks.
  - Stand spots are ranked by a clear line of sight to the chest, so it can click from under or beside it.
  - The area floor is learned: it drops to any height where a detector reading arrives after 0.7 s on the
    ground (it was 2 blocks too high in one lobby, so chests reachable from below were skipped). Standing
    outside the area marks that height bad and climbs back above it.
  - nav stopping short of a stand spot without finishing (stood 8 s next to a treasure) now hands off to the
    straight approach within 6 blocks, else re-plans.
  - Direct solve when readings match none of the 42 known treasure spots.
- Root README: Mines of Divan and Bal marked completed.

### Not yet tested in game
- Divan: learned floor, nav-idle handoff, the single right click.
- Bal: travel from the nucleus to the roof, the roof claim block.
