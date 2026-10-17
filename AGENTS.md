# Notes for AI assistants and new contributors

Read this before changing anything. It explains how the repo is laid out, the rules the modules follow, and the
Polinex API quirks that cost real debugging time. `CHANGELOG.md` says what changed and when.

## What this is

Polinex (a Fabric client mod for Hypixel SkyBlock) JavaScript scripts that automate a Crystal Hollows Nucleus run.
Each crystal area is a self-contained **folder script**. Copy the folder into the game's `polinex/scripts/` and
approve it in Polinex's Scripts GUI (new or edited scripts show "awaiting review, not loaded" until approved;
a reload alone is not enough).

| Folder | Crystal | Trace tag in `latest.log` | README |
| --- | --- | --- | --- |
| `jungle_temple/` | Amethyst (Jungle Temple) | `[JTS]` | yes |
| `precursor_city/` | Sapphire (Precursor Remnants) | `[PCR]` | yes |
| `goblin_holdout/` | Amber (Goblin Holdout) | `[GBH]` | yes |
| `mines_of_divan/` | Jade (Mines of Divan) | `[MOD]` | yes |
| `bal_starter/` | Topaz (Bal, Magma Fields) | `[BAL]` | yes |

The **Governor** in the root `README.md` (one script that queues the modules and schedules around Bal's respawn)
is a plan, not code yet. Each module currently ends at its crystal; the governor will own travel between areas.

## Layout of a module

- `main.js`: entry point. Registers the Polinex modules (`module.create`), buttons, event hooks, waypoints.
- `run.js` (Bal keeps it all in `main.js`): the run as a **step state machine**. `STEPS[run.step]()` is called
  every client tick; `enter(step)` switches; `finish(ok, reason)` ends the run and releases every key.
- `trace.js`: per-tick trace and event log written to `latest.log` with the module's tag. Logs are how every
  module was tuned: run it in game, grep the tag, read what happened tick by tick.
- `travel.js`: **shared travel, identical in every module** (see below).
- `solver.js` (Divan only): treasure spots and metal detector maths.

`require("./x")` works inside a folder script. There is no `Java`, `Packages` or `Polyglot` in the sandbox.
`polinex.d.ts` in the game's scripts folder is regenerated each launch and is the authoritative API reference
(more current than the web docs).

## Shared travel (`travel.js`)

Every module that travels has a byte-identical copy. **Edit one, copy it to all, and check the md5s match.**

```js
const trip = createTravel({ log, walk, walkRange, landing, distance, arrived, nextLanding?, noEtherwarp? });
trip.begin();
// each tick:
const res = trip.tick(); // "moving" | "arrived" | a failure reason string
trip.stop();
```

How it moves: while the target is far or its chunks are unloaded, `nav.walkTo` hops onto scanned standable blocks
toward it (a fan of columns plus rings around the goal, priced together with `nav.distances`). Once the landing is
loaded and within range, Polinex's full planner (`etherwarp.pathfindTo`: walk + etherwarp + Instant Transmission)
takes over. Long whole-way routes are only checked off-thread (`nav.findPathAsync`, `etherwarp.findPathAsync`).

## Rules the modules follow (from the user, keep them)

- Prefer Polinex's pathfinder and etherwarp planner over hand-rolled movement.
- Never chase a target by turning; fixed yaw, pitch-only adjustments where a module says so (Jungle skip).
- Rapid clicks where a module needs them (Jungle rod clicks ~150-260 ms apart).
- Jump with `player.setKey("jump", true)` and release once airborne, never `player.jump()` (see quirks).
- When a mechanic is unclear, record a manual run and compare its trace against the automated one.
- Comments say *why*, short, lowercase. Keep the existing style.

## Polinex API quirks (all hit in practice)

- `player.jump()` is not a real jump: it moves the feet +1.02 for one tick and back, and the server sets you back.
- `player.yaw()` is not normalised (can return -190 for 170). Wrap before comparing.
- `etherwarp.stop()` clears `failed()` and `pathfindFailed()`. Read both **before** calling stop.
- Before any planner phase, release everything (`nav.stop`, `rotation.generalStopRotation`,
  `rotation.pathFindStopRotation`, `player.resetWASD`). A leftover rotation fought the planner and no warp was cast.
- `nav.followPath` throws ("is not an enum class") even with its own nodes. Use `nav.walkTo`.
- `world.canWalkBetween` ignores height (a "straight" walk slid off a step and fell 8 blocks).
- `world.raytraceFrom` called a line through a gold block clear. Sample the line with `world.isSolid` instead.
- `nav.walkTo` on a long route it can't find freezes the game ~1.5 s per try; `etherwarp.scan` froze it ~7 s.
  Never run either on the client thread for long routes.
- `chatReceive` runs on the network thread: only record there, act from the tick.
- Polinex's own `[Polinex] » ...` chat lines are client-side and never reach `chatReceive`. Its `[Ether]` planner
  lines do land in `latest.log` ("routed to ... N warps", "route failed, replanning").

## Game facts the code relies on

- Crystal claim success chat: `✦ CRYSTAL FOUND (n/5)`. Already claimed: `You have already placed/obtained this Crystal`.
- Mines of Divan: dropping below the treasure floor leaves the area. The metal detector goes silent and chests ignore
  clicks. The floor height differs by lobby relative to the estimated centre, so the run learns it from where
  detector readings arrive.
- Bal: one persistent magma cube per lobby, hp = size². Dormant 0.1, grows after "The ground starts to shake...",
  full hp all fight, shrinks back on his spawn block when he dies (no death message to rely on; the kill chat only
  shows to whoever lands it). Polinex's Bal detection tracks a barrier in the cage, not Bal.

## Testing

There is no automated test suite. Modules were dry-run against fake Polinex globals during development (harnesses
live outside this repo) and then tuned from in-game `latest.log` traces. Each module README lists what is verified
in game and what still needs checking.
