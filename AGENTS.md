# Notes for AI assistants and new contributors

Read this before changing anything. It explains how the repo is laid out, the rules the modules follow, and the
Polinex API quirks that cost real debugging time. `CHANGELOG.md` says what changed and when.

## What this is

Polinex (a Fabric client mod for Hypixel SkyBlock) JavaScript that automates a Crystal Hollows Nucleus run. It ships
as one **folder script**, `nuc_run/` (and `nuc_run_alpha/`, the test copy), built from `src/`. Copy it into the
game's `polinex/scripts/` and approve it in Polinex's Scripts GUI (new or edited scripts show "awaiting review, not
loaded" until approved; a reload alone is not enough).

| `src/` folder | Crystal | Trace tag in `latest.log` | README |
| --- | --- | --- | --- |
| `jungle/` | Amethyst (Jungle Temple) | `[JTS]` | yes |
| `precursor/` | Sapphire (Precursor Remnants) | `[PCR]` | yes |
| `goblin/` | Amber (Goblin Holdout) | `[GBH]` | yes |
| `divan/` | Jade (Mines of Divan) | `[MOD]` | yes |
| `bal/` | Topaz (Bal, Magma Fields) | `[BAL]` | yes |
| `placer/` | Places all five in the Crystal Nucleus | `[NUC]` | yes |
| `shared/` | travel, zones, routes, crystal boxes, run stats, ... used by every area | | |
| `governor/` | Nuc Run itself: order, `/warp nucleus` legs, Bal's respawn, selling/storing | `[GOV]` | yes |

The **Governor** (details in `src/governor/README.md`) queues the areas, picks the order and the `/warp nucleus`
legs, and schedules around Bal's respawn. Each area still ends at its crystal and travels on its own.

## The build (`nuc_run/`)

`require()` only reads inside a script's own folder, so `nuc_run/` is **generated** by `node dev/build_nuc_run.js`
(`--alpha` writes `nuc_run_alpha/`: the same files with "Nuc Run (alpha)" names, from the `NAME` / `PANEL_ID` lines
of `src/governor/main.js`, so both copies can be loaded at once). **Never edit `nuc_run/` by hand**: edit `src/`,
rebuild, commit both (`nuc_run_alpha/` isn't committed).

- Area files become `<prefix>_<file>.js` (jungle, precursor, goblin, divan, bal, placer) and `src/shared/*` becomes
  `shared_<file>.js`, each wrapped in a function so `governor/main.js`'s mount shim hands each area its own `require`
  and its own script store keys (`<prefix>.<key>`). An area's `require("./travel")` gets the shared file; the build
  fails if an area file has a shared file's name, or if `SHARED` in `governor/main.js` doesn't list `src/shared/`.
  The shared files are loaded once **per area**, so state every area must see lives on `globalThis.__nucLobby`
  (`LOBBY.<name>` in the shared files), not in module variables.
- `src/governor/*` is copied as is.
- Polinex uploads take at most 40 files. Every area/shared file of 300 lines or less goes into one `packed.js`
  (keyed `<prefix>_<file>` / `shared_<file>`, which the mount shim reads before `require`), so splitting a source
  file never costs a slot; the build fails past 40 (it's at 25).
- **Includes.** A `// #include <dir>/<part>.js` line is replaced by that file, byte for byte, by the build and by
  the dry runs (`dev/includes.js`). The four longest files are kept that way: `shared/travel.js` (parts in
  `shared/travel/`), `bal/main.js` (`bal/main/`), `divan/run.js` (`divan/run/`), `jungle/grapple.js`
  (`jungle/grapple/`). The entry file keeps the requires, the state and the closure's skeleton; the parts hold the
  functions by topic, in their original order. A part is a slice of that scope, not a module: it sees the entry's
  variables and the other parts' functions. Function declarations can move between parts freely (they're
  hoisted); a `const` / `let` stays where it is in the order. A stack trace points at the built file
  (`nuc_run/shared_travel.js` etc.), two header lines below the expanded source.

- The governor hears each run through `runstat.js`'s `listen()` (begin / step / end events, plus `signal` events for
  readings that aren't steps: Bal's phase from his hp); an area needs nothing else to be driven. A run that ends ok with the title in `governor/main.js`'s `modules` table finishes its task
  (Jungle: `Jungle Skip`, its run hands over to the skip). Any failed end fails the task.
- The governor starts and stops areas through their run module toggles, never by calling into them. The mount shim
  turns each area's `module.create` into an internal toggle (`internalModule` in `governor/main.js`), so Scripts
  only lists Nuc Run Watchers; each area's `settings` go on the macro page. A setting that should only show while
  another is on is listed in the area's `module.create({ shownWith: [[setting, controller]] })`; the mount shim folds
  it into the section `visibleWhen` as one predicate.
- The governor's signals to the areas are plain globals it sets: `__nucBlatant`, `__nucMenu`, `__nucHelper`,
  `__nucServerId`, `__nucAreasLeft`, `__nucBalAlone`, `__nucDivan`, `__nucPlacer` (dry runs leave them unset).
- `governor.js` reads the game only through its `env`, so `dev/governor_dry.js` runs it with fake modules.

## Layout of an area

- `main.js`: entry point. Registers the area's modules (`module.create`), buttons, event hooks, waypoints.
- `run.js` (Bal keeps it all in `main.js`): the run as a **step state machine**. `STEPS[run.step]()` is called
  every client tick; `enter(step)` switches; `finish(ok, reason)` ends the run and releases every key.
- Trace: per-tick trace and event log written to `latest.log` with the area's tag (Goblin, Precursor and Placer use
  `src/shared/tracer.js`, Divan builds its `trace.js` on it, Jungle has its own `trace.js`, Bal logs from `main.js`). Logs are how every
  area was tuned: run it in game, grep the tag, read what happened tick by tick.
  The per-tick lines only run with the Nuc Run page's **Detailed Trace** setting on (`script.detailedTrace()`
  from the store shim); turn it on before recording a run to tune from.
- `src/shared/` (one copy, used by every area that requires it):
  - `travel.js` with `zones.js`, `pathq.js`, `routemem.js`, `terrain.js`, `walker.js`: travel (see below).
  - `locate.js`: structure scanner anchor + locate (Jungle, Precursor, Goblin, Divan). It `require`s `./travel`.
  - `storage.js`: takes items out of `/ec` pages and `/bp` slots (`createStorageGrab`, `parseStorages`), and reports
    which ones it left with none of the items (`emptied`). Divan's Tools From Storage step uses it.
  - `runstat.js`: run stats (see below). `crystal.js`: crystal boxes (see below). `grab.js`: item pickups.
  - `loadout.js`: native `helper.loadout(n)` wrapper (`createLoadoutSwap({ log }).tick(n)` → null while working,
    then `{ ok, why }`); stops the native handle on reset. Bal and Divan use it.
  - `instantrot.js`: Polinex's Instant Rotations held off while an area needs smooth aim (blatant mode only).
  - `tracer.js`: the tracer (see above). `runkit.js`: the walk, stall and release helpers of the run files.
  - `serverid.js`: the lobby id reader (see Lobby id below).
- `solver.js` (Divan only): treasure spots and metal detector maths.

## Crystal claims (`crystal.js`)

Every crystal sits in an 11x13x11 box of barriers (Bal's cage is the Topaz one; each nucleus slot has one too), and
a left click on **any** of its barriers claims it. Claims are planned from the box, never from a recorded spot:

```js
const { box, why } = crystal.findBox("Jade", { hint, anchors }); // box.from: "barriers" (checked) | "estimate" (unloaded)
const { spots } = crystal.planSpots(box, { from, roof, preferRoof }); // cheapest first: { feet, support, jump, roof, aim }
crystal.reachNow(box, { reach });   // a barrier clickable from here (standing, or at a jump's peak), or null
const click = crystal.createClaimClick({ log, box }); // tick(): null | { clicked: true, block, jump } | { clicked: false, why }
```

`BOXES` holds each box's min corner from the structure scanner point (measured 2026-10-22: Jungle Temple (50, -42,
15), Precursor City (-21, 4, 16), Goblin Queen (-2, 4, -2), Mines of Divan (-1, 0, -1), Bal (-5, 0, -5) but Bal's
point drifts, so `bal_starter` uses its cage). A box reads solid barrier while the crystal is hidden; once it shows,
its middle fills with the crystal model as blocks (`shown()`). Walks stop once `reachNow` finds a barrier within
`STOP_REACH`; the click picks the barrier again from where you stopped and only goes out with the crosshair on the
box. A spot is a jump one only when nothing is in reach standing; the jump's look is set for the peak's eye before
jumping, because a claim never turns mid-air. Roof spots (an etherwarp landing on the box) are offered when a module
passes `roof: true` (Goblin, Divan); Jungle and Precursor only walk.

## Run stats and retries (`runstat.js`)

Every run (and the Jungle skip) creates `createRunStats({ tag, title })`, calls `stats.begin()` when its run object
is made, `stats.step(name)` from `enter()`, and `stats.end(ok, reason)` in `finish()`. That gives:

- a **SUMMARY** line per run in `latest.log`, e.g. `[GBH] SUMMARY Goblin: ok in 31.2s: travel 14.6s, give 1.9s,
  toDen 7.3s, toSpot 0.4s, look 0.3s, claim 1.2s, 1 retry (give->approach)`. Compare these across changes.
- an **on-screen status line** (top centre, `on("render2d", () => runner.draw())` in each `main.js`): module, step,
  time in the step, total, retries. The result stays up for 6 s after the run ends.
- the **retry budget**: `finish(false, reason)` first calls `recover(reason)`, which looks the failed step up in the
  run's `RECOVER` table (`step: { to, reset }`) and, if `stats.canRecover(reason)`, logs `RETRY n/2`, releases every
  key, applies `reset()` to the run object and re-enters `to`. At most 2 per run. Never retried (`NO_RETRY` in
  runstat.js): toggled off, died, world changed, low health, not in the Hollows, missing items, `abort()` (sets
  `run.noRetry`). The Jungle skip has no retries (redoing a clip from inside a wall isn't safe); Divan only
  retries travel, walking to a keeper and walking to the claim spot, not the hunt or the hand-ins. A new step that
  can fail needs a `RECOVER` entry (or none, on purpose) and a `reset` for whatever state its first tick builds.

`require("./x")` works inside a folder script. There is no `Java`, `Packages` or `Polyglot` in the sandbox.
`polinex.d.ts` in the game's scripts folder is regenerated each launch and is the authoritative API reference
(more current than the web docs).

## Shared travel (`travel.js`, `zones.js`, `pathq.js`, `routemem.js`, `terrain.js`)

All five live once in `src/shared/`; `travel.js` is split into `src/shared/travel/` parts (see Includes above).

```js
const trip = createTravel({ log, walk, walkRange, landing, distance, arrived, nextLanding?, noEtherwarp?, noWarpZone?, allowQueenDen? });
trip.begin();
// each tick:
const res = trip.tick(); // "moving" | "arrived" | a failure reason string
trip.stop();
```

**Plan, check, then run it ourselves.** Nothing plans on the game thread any more (no `nav.walkTo`, no
`etherwarp.pathfindTo`, no `nav.distances` in normal travel):

1. A round of planning asks, in order: a **kept route** (`routemem.js`) that passes within 4 blocks of us; an
   `etherwarp.findPathAsync` route to the landing when it's loaded and within 90; an `nav.findPathAsync` walk
   (`allowEtherwarp: false`) to the goal within 110; a leg **part way**, toward the furthest point (loaded, within 80)
   of a walk search over the recorded terrain (`terrain.js`); the old hop scan (fan of columns plus goal rings,
   priced with `nav.distancesAsync`). Each answer is cut to start at the node nearest to us.
2. Every route is **checked** (`zones.vet`) against the trip's zones before anything moves. A route that fails is
   not taken, and that request isn't asked again until we've moved 12 blocks or 8 s have passed.
3. The route **runs** one piece at a time: walking stretches with `nav.followPath`, each warp with
   `etherwarp.etherwarpTo` on its landing (re-checked first). A walk that fails, stops short, goes 5 off the route or
   stops moving drops the route and plans again from where we are.

While a leg part way runs, the **next leg is planned from where it ends** (Polinex's planners take a `from` support
block) once we're within 30 of that end or on its last warp, again at 12 if the first try found nothing, and taken as
the leg ends (walks hand over 3 before their end). The terrain search runs once per trip: later legs carry on along
the same path while they start within 8 of it. A walk more than 1.8x the straight line (or 40 longer) is refused
unless it's the only way to the goal from there (no warp can do better, e.g. the temple's maze), and a running route
that takes us 15 further from the goal than the closest it got is dropped (except one taken as the only way), and
where it was closest becomes a **dead end** for the lobby (zones.js `noVia`, 10 around, 8 up or down): legs part way
don't route through it, the terrain search treats it as blocked, and the hop scan prices spots around it first (as
it does for the den). A planned route that gets 20 further from the goal than its best node doubles back and isn't
taken, and legs part way may be at most 1.5x the straight line. Dead ends and doubling back are let go for a round
after one that found nothing, so they can't strand a trip. While walking with warps allowed, an etherwarp route for the rest is asked every 1.5 s and taken when it
saves 1.5 s. Polinex's own `etherwarp.pathfindTo` is only the last resort: after two empty rounds, with the landing
loaded and in range, and no zone within 40 of us or the goal (it plans its own route, which nothing can check).
Nothing loaded ahead to plan onto: `nav.walkTo` a bare point 100 out. Only the 20 s stall timer ends a trip.

- **One query at a time** (`pathq.js`) for the whole script: queued native queries hold Polinex's planner mutex,
  and the game thread waited behind them. Etherwarp queries get 3 s, walks 5 s, then they're cancelled.
- **Zones** (`zones.js`): the Goblin Queen's crystal (30 around the scanner's queen point, plus 15 around spots
  where the sidebar said "Goblin Queen's Den" while the scanner had no queen) is no walk and no landing, dropped for
  Goblin's own trip (`allowQueenDen`) or a goal inside it. The **Jungle Temple's bomb zone** (the scanner's
  `bounds`, logged once per lobby as `ZONE ... bomb zone`) is no landing and no casting. Its far z side (green and
  orange's) is pulled in by `TEMPLE_FAR_Z_INSET` (8: the scanner's edge overshoots, this puts it on green's z;
  logged as `warps allowed past z ...`), and a trip only passing the temple keeps to the box shrunk 20 on each side
  (`TEMPLE_PASS_INSET`, no walk either). With no bounds, the module's
  `noWarpZone` box (Jungle's fitted `TEMPLE_BOX`) stands in. A goal inside it gets warps onto a floor 3-14 out from
  its edge, then a plain walk. A refused teleport ("You cannot use this item here!") adds no casting within 8 of
  where it happened and no landing within 3 of its target, for the lobby.
- Inside a no-cast zone the trip walks only, drops every item use it sends and keeps teleport items out of hand.
  Within 20 of any zone it switches the **Pathfinding Engine's Instant Transmission** off (`module.get(...)`
  `.getSetting(...)`) and back on past 30 or when the trip ends; a run that dies with it off gets it switched back
  on by the next load (store key `travelInstantTransmissionOff`). `module.get` only finds toggle modules, so the switch
  never finds the Pathfinding Engine and the zone guard falls back to dropping item uses.
- **Instant transmission first.** Routes are still planned with etherwarp (it sees the whole Hollows), but each warp
  is looked at again as it's about to be cast: 6-45 out, at most 3 up or 6 down, an open straight line with ground
  within 4 under it the whole way (`openHop`) and it goes as instant transmission instead, the warp kept as its
  fallback (`itInstead`). Hops that test fails go as Polinex's own IT planner route when it was asked in time
  (`prefetchIt`, while the piece before runs; at most 5 teleports, lands within 4 flat / 1.5 in y, 14 up or down at
  most). Warps stay for big climbs, long hops, no IT route, and the last landing onto the goal; each logs why. Walk
  stretches of 12+ get the same planner check (`prefetchWalkIt` / `walkIt`): IT onto the walk's last node outside
  no-landing/no-cast zones and 10+ from the goal when it beats walking by 0.5s, the rest walked into place. A
  walk of 10 or less to the goal is taken without asking IT. IT that finishes without moving is a failure.
- Polinex's walker casts its own instant transmission along a walk. With a climb or drop of 2.5 within 20 ahead, a cast
  goes through only on a **free tunnel onto the walk** (`tunnelOntoWalk`): no block in the full range, feet at most
  0.5 into a slope or 3 above the floor, that floor within 1.5 of the walk's level and 1.75 of it flat, 4 on along it.
  Anything else on a climb is dropped (a hop onto a ledge above the walk walks into the cliff).
- Jungle's trip passes `grapple` (`src/jungle/grapple.js`): hops run on every walk stretch of the trip and the
  guardian walk, wherever a hop saves 1 s or more. A refused hook stops hops within 5 of that spot for the lobby.
- **Lobby id**: one reader, `serverid.js`, used by `routemem.js`, `walker.js` and `travel.js` and set as
  `globalThis.__nucServerId` for the governor: Polinex's `serverId`, else the scoreboard's date line. `serverId` read null for whole
  sessions in 11-21/11-22, which silently turned off route memory; never read `skyblock.lobby()` directly. The cause:
  Polinex's **Streamer Mode** with **Hide Server** on (it also writes the nick over the scoreboard's server id); the
  governor says so in chat 10 s into a run with no id. With no server id at all the reader names the lobby from the
  structure scanner (`scan:<first structure>@x,z`; two names moving is a new lobby, Bal's point left out).
- **Kept routes** (`routemem.js`): a trip that arrives keeps the nodes it ran, with the scanner points at the
  time. A later trip to the same goal joins it at its nearest node, if the scanner points haven't moved (same
  lobby) and every loaded warp landing is still floor. A replay that fails is forgotten. Cleared on `worldLoad`.
  Up to three are kept per start and goal, each within 10% of the cheapest; a replay picks one at random (not the
  last one used), a trip along the same warp landings updates that route's time, and every 5th replay steps a few
  blocks aside and plans afresh while the pool isn't full.
- **Recorded terrain** (`terrain.js`): `world.blank(...).record(6, 0)` keeps the Hollows we pass in memory (one
  byte per block, y 30-190), and a weighted A* over it (6 ms per tick, at most 1.5 s, 24 around start and goal
  flat and 12 above and below) picks where a leg part way should head. Chunk columns copied out with `window()` are
  kept for the lobby (up to 400, re-read after 5 s if they had unrecorded blocks). The order of `window()`'s y and z is checked against
  the live world once (`TERRAIN saved world window order`). Without it, legs part way use the hop scan.

`noEtherwarp` is `true` or a function read every tick; when it turns on mid-trip, a route with warps left is
dropped and the trip walks from there (Jungle's locate trip passes `temple.inside`). `distance()` decides
progress, so give it the height too when the target is above or below (Goblin's king). `nextLanding()` is asked
when the planner has no route onto the landing.

## Structure scanner anchors (`locate.js`)

`skyblock.chStructures()` (Polinex's Structure Scanner, exposed to scripts) reports Crystal Hollows structures by
name from anywhere in the lobby once their chunks have loaded. Its points are **fixed relative to each structure**
(every structure except Bal, whose point drifts; leave Bal's cage workaround alone, Polinex fixes it next patch).
So each module's anchor is the scanner's point plus a fixed offset:

```js
const anchor = createAnchor({ log, match: /jungle temple/i, what: "the Door Guardian origin", key: "structureOffset" });
anchor.estimate(); // scanner point + saved offset (+ saved `extra`), or null before the first measurement
anchor.learn(a);   // the module's own finder logged its anchor: measure / re-check the offset, save it for good
const l = createLocate({ log, match, what, ready, noEtherwarp? }); // no offset yet: travel to the structure
l.begin();         // false if the scanner has nothing matching (logs every name it does have)
const res = l.tick(); // "moving" | "ready" | a failure reason string
```

**Structures move between lobbies; only the offsets are fixed.** Nothing per-lobby can be trusted from the script
store or from before a lobby change: every module runs `checkLobby()` once a second and whenever its run asks for its
anchor, and `anchor.stale(held)` compares whatever it holds with this lobby's scanner estimate (3 blocks flat / 6 up;
120 blocks before any offset is measured). A mismatch replaces it with the estimate (or clears it). Origins restored
after a script reload are marked `from: "restored"`: a guess the scanner or the npc replaces, never final.

How each module uses it: its finder (npc, keepers, block scan) stays the source of truth. A scanner estimate is
marked `from: "structure"` and replaced as soon as the finder logs the real thing, which also calls `learn()`.
`createAnchor({ ..., slack })` widens both checks for a scanner point that isn't exact (Goblin's queen point
alternated between two spots 6 blocks apart; the den uses `slack: 8`). Offsets live in the script store (`structureOffset`; Goblin: `kingStructureOffset`, `denStructureOffset` with the
throne rotation in `extra`) and are never cleared by a lobby change. A run started with nothing logged and no offset
yet uses `createLocate` to travel to the structure until the finder logs it, then restarts its own `start()`.

Scanner names matched (from Polinex's feature list; the exact strings are unverified in game except Divan and
Bal): `/jungle temple/i`, `/precursor/i`, `/yolkar|goblin king|^king\b/i`, `/queen/i`, `/^mines of divan$/i`.
`locate.js` logs every name the scanner reports when it finds no match; fix the regex from that line.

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
- `player.predictStop()` gives a simulated rest position after releasing movement input, or null when it cannot
  settle within 40 ticks. Use it on the client thread and handle null without ending a distant walk early.
- `player.vehicle()`, `player.fishingHook()` and `skyblock.pet()` expose the current ride, hook and active pet on
  the client thread. The hook and pet can be null when unavailable.
- `inventory.moveToHotbar(from, slot, onDone)` opens the player inventory and makes one paced swap. An open screen,
  empty source, held cursor item or concurrent swap fails through `onDone(false)`; `inventory.open()` is also available.
- Divan's Polinex Detector uses `macro.takeover(name, { until })`: it stops the running macro (Nuc Run) and starts it
  again on hand-back. `src/governor/main.js` gets the handle through the module store's `handoff()` and skips its
  `onDisable` stop / `onEnable` restart while it runs; keep that path if the Nuc Run macro lifecycle changes. With
  Polinex Detector on, Divan never falls back to our own hunt (user rule): restart the macro or end the run (`noHunt`).
- `helper.loadout(n)` uses GearSwapper and shares the script's menu-operation slot with bazaar, deposit and jax.
  Another macro owning the gear menus fails the swap. A module toggle-off stops its handle.
- `module.create({ restoreEnabled: false })` starts disabled after load/reload; only a real toggle enables it.
- `module.get(name)` only finds **toggle modules**, and the API has no module list. To find a module's exact name,
  read `polinex/config.json` in the game folder (`modules.boolean[].name` are the toggle modules, each with its
  `settings`). Some things that look like settings are modules of their own: **Instant Rotations** is a toggle module
  (shared `instantrot.js` switches it with `setEnabled`, blatant mode only: on for the whole run via the governor's
  `keepOn`, held off by Bal at the ledge and Jungle in the temple; holders always win), while the engines (Pathfinding Engine, ...) are `blank` entries `module.get`
  doesn't return.
- Scripts can't write files: `script.log` (into `latest.log`) and the script store are the only outputs. The governor's
  **Debug Log** (`src/governor/debuglog.js`, `[DBG] #<run>` lines) is the per-run record; `node dev/debuglog.js [run]` cuts
  one run out of `latest.log`. A new event or reading worth having in it goes through `dbg.event(kind, msg)` (any
  thread) or a `read` getter in `governor/main.js`.
- `etherwarp.stop()` clears `failed()` and `pathfindFailed()`. Read both **before** calling stop.
- Before any planner phase, release everything (`nav.stop`, `rotation.generalStopRotation`,
  `rotation.pathFindStopRotation`, `player.resetWASD`). A leftover rotation fought the planner and no warp was cast.
- `nav.followPath` threw ("is not an enum class") even with its own nodes in older builds. The docs now say it
  runs 1-16384 planned nodes. Goblin's den route uses it inside try/catch with shared travel as the fallback;
  check its `ROUTE`/`WARN` lines before relying on it elsewhere.
- Planning without moving: `nav.findPathAsync(from|null, target, { allowEtherwarp })` returns a `PathQuery`
  (`status()`: pending/found/no_path/unavailable/error/cancelled/stale, `result()`, `cancel()`). It plans off the
  client thread, gives one route of `WALK`/`JUMP`/`ETHERWARP` nodes (`allowEtherwarp` defaults to true), up to 8
  queries per script, and a world change makes them stale. There's no time estimate: estimate from the nodes (Goblin
  uses its measured walking speed plus 0.6 s per warp). Poll `status()` from the tick; cancel what you no longer need.
- `world.canWalkBetween` ignores height (a "straight" walk slid off a step and fell 8 blocks).
- `world.raytraceFrom` called a line through a gold block clear. Sample the line with `world.isSolid` instead.
- `nav.walkTo` on a long route it can't find freezes the game ~1.5 s per try; `etherwarp.scan` froze it ~7 s.
  Never run either on the client thread for long routes.
- `chatReceive` runs on the network thread: only record there, act from the tick. `packetReceive` too: Bal queues
  `DAMAGE_EVENT` and `TELEPORT_ENTITY`/`ENTITY_POSITION_SYNC` for his cube there (naming `packet.X` opts a script into the
  auto-detected ones); `SET_ENTITY_DATA` (sizes, hp) never reaches scripts, and hooks only reach `net.minecraft.client`.
- Never trust a hotbar slot read at a run's start for a hand-in: the grab can still be moving the item (11-22: 9
  robot clicks holding a Divan Fragment). Find the item again before each click and check `player.heldItemName()`.
- `player.leftClick()`/`rightClick()` and `player.setHeldItemSlot()` return false when nothing was sent, which happens
  right after a hotbar swap or another click. Check the return value and retry next tick; never count it as a try.
- `player.sendCommand()` is not client rate limited; the server can still drop a command. Confirm it by the
  game's reply (`Warping...`, the menu opening) and send it again if the reply never comes.
- Several handlers for the same event are allowed (per `polinex.d.ts`), so a shared file like `travel.js` can
  register its own hook at load without the module wiring it up.
- `nav.failed()` can still hold the **previous** walk's result for a tick or two after a new `nav.walkTo`. Never stop
  a run on it right after starting a walk: each `run.js` walks through `walk(target, options)` and checks
  `walkFailed()`, which ignores the first 250 ms and asks for the same walk once more before reporting a failure.
  `nav.finished()` has the same stale tick: use `walkDone()` (settled and finished). A Goblin walk "finished" on
  its first tick 169 blocks from its goal and the run clicked at nothing.
- Particles never reach scripts: `CLIENTBOUND_LEVEL_PARTICLES` is hard-dropped and there is no particle event or
  API, so anything read from particles (the Wishing Compass trail) can't be done as a script.
- Hooks (including `worldLoad`) only fire while a script's main module is on, and a script loaded or approved after
  a warp never saw the warp. So `worldLoad` alone can't clear per-lobby state: check it against the live scanner.
- The structure scanner can hold several structures under one name in a lobby (two fairy grottos 531 apart; "Pete"
  near King Yolkar 153 apart). Never key scanner points by name alone: keep every point per name. The governor's
  lobby check needs two names moved (or a `worldLoad` in the Hollows) before it calls a new lobby.
- `skyblock.chStructures()` must be called on the client thread (tick, timers), never from a packet or chat hook.
- Polinex's own `[Polinex] » ...` chat lines are client-side and never reach `chatReceive`. Its `[Ether]` planner
  lines do land in `latest.log` ("routed to ... N warps", "route failed, replanning").

## Game facts the code relies on

- `You cannot use this item here!`: the server refuses teleport items (Aspect of the Void etherwarp) in some zones,
  including the whole Jungle Temple and the Door Guardian's spot. Polinex's planner just keeps casting and then says
  "route keeps stalling". Walk out and warp again; Jungle's green and orange waypoints sit just outside the zone.

- Jungle guardian: `The door is open, go in!` means the key was already handed in this lobby; treat it as accepted.
  Chat mods can append a stack counter like ` (x3)` to repeated lines, so never anchor chat regexes at the end.
- King Yolkar: `You must hurry! Get to the Goblin Queen before my stench escapes you!` means the stench from an
  earlier hand-in is still on; treat it as accepted. He stands on a platform: "in reach" must check height too.
  The hand-in line is `This egg will help me stomach my pain.`; the effect shows as `King's Scent I` under Active
  Effects in the tab list, lasts 20 min and ends on claiming Amber (or `foul stench has dissipated!`), so one egg
  per claim, and none is needed while it is still on.
- Professor Robot: `You've already completed the task! Go claim your crystal!` means the apparatus was already
  handed in this lobby; treat it as taken. Pattern for both: a run with nothing to hand over clicks the npc once to
  ask, and only stops if he doesn't say it's done. The apparatus hand-in is the cut-off `That's not one of the
  compon-` then `Wait a minute. This will work just fine.`; a refusal is `That's not one of the components I need!
  Bring me one of the missing components:` (same opening, so never match the bare prefix).
- Crystal claim success chat: `✦ CRYSTAL FOUND (n/5)`. Already claimed: `You have already placed/obtained this Crystal`.
- Crystal hitbox: an 11x13x11 barrier box around each crystal; any barrier of it takes the claim click (see
  `crystal.js`). Claims seen working from 0.3 to 1.9 blocks out, from the side, the roof and below it.
- Placing one in the nucleus: `✦ You placed the Sapphire Crystal!`; all five placed gives `CRYSTAL NUCLEUS LOOT
  BUNDLE` and `Pick it up near the Nucleus Vault!`. `/warp nucleus` lands at (513.5, 106, 526.5).
- Nucleus slots: five columns of 3 hologram stands at y 110.15 / 110.52 / 110.89, at (547.5, 529.5), (547.5, 497.5),
  (513.5, 478.5), (479.5, 497.5), (479.5, 529.5) (another 3-stand column at (475.5, ~106, 513.5) isn't a slot).
  Their text only loads within ~15 blocks; further out they're blank "Armor Stand"s, so find slots by shape and read
  the text up close. An uncollected crystal's slot reads `Sapphire Crystal / Find this Crystal in the Precursor
  Remnants / and place it here!`; a collected one reads `Topaz Crystal / CLICK TO PLACE`. Placing is a right click on
  the slot's **barrier blocks** (a box at y 111-112 reaching ~4.5 blocks out from the slot), not on the stands, which
  ignore clicks. A player stands ~7 blocks in from the slot toward the middle at y 109 (the slot sits over a pit).
  Uncollected reply: `You have not found this Crystal yet! Place it here when you have found it!`. Clicking with the
  Aspect of the Void in hand also tries a warp (`There are blocks in the way!`), so click with an empty slot or any
  non-teleport item. The run uses a left click (the user's call).
- Mines of Divan: dropping below the treasure floor leaves the area. The metal detector goes silent and chests ignore
  clicks. The floor height differs by lobby relative to the estimated centre, so the run learns it from where
  detector readings arrive.
  The sidebar also reads "outside" for a moment when you arrive above the mines, so being out of the area only means
  "fell below" at or under the floor estimate. A fresh reading where you stand proves you're inside (a chest one
  block under the estimate went unclicked before that check).
- `/warp nucleus` from anywhere in the Hollows is a possible shortcut; Goblin measures how long it takes
  (command to landing) and only takes it when the route from the nucleus wins by 1.5 s. Whether the king's stench
  survives the warp is unverified (the Nucleus Shortcut setting is there to switch it off).
- Wither Cloak Sword (wiki): a right click with the sword **in hand** toggles the creeper veil. It lasts 10 s at most,
  switching it on is free with a 10 s cooldown from switching it on (5 s after switching it off yourself), swapping
  away keeps it on, and it spawns six invisible charged creepers around you. `player.useItem(slot)` (swap, use, swap
  back in one tick) never switched it on (2026-10-21, three uses, no sign), so Bal holds the sword ~120 ms, right
  clicks, then swaps back, and recasts every ~10.4 s. Its chat lines (`Creeper Veil Activated!`) are still unverified:
  Bal reads chat, the action bar or the creepers, saves which one worked (`veilSign`), and without any sign takes it
  as on. The veil gets around Bal's hit cooldown, so Bal's fight keeps it on.
- Bal: one persistent magma cube per lobby, hp = size². Dormant 0.1, grows after "The ground starts to shake...",
  full hp all fight (a hit can still knock him one size down while alive: 529 -> 484 in 0.26 s, so one step is never a
  death; a death shrinks him one size every ~1 s), shrinks back on his spawn block when he dies (no death message to rely on; the kill chat only
  shows to whoever lands it). Polinex's Bal detection tracks a barrier in the cage, not Bal. Bal's hp tops out at 784
  (size 28), even with his nametag up (read 200 and 576 in a fight). Yogs are magma cubes too: one near his spawn
  read 1024/1024 (size 32), then 34949 once its tag loaded, and got locked and shot. Any cube over 900 hp is ruled out
  for the lobby (`couldBeBal`), including a remembered id.
  Killed anywhere, he teleports onto his spawn block and shrinks there (the run reads that jump as the death). The fight
  only starts at size 25+ (user): a smaller Bal is usually someone else's kill already shrinking.

## Testing

`node dev/run_all.js` (Node.js needed) runs the dry-run harnesses in `dev/`: fake Polinex globals and a tiny world,
the real module files, tick by tick, with PASS/FAIL per scenario (see `dev/README.md`). Run it before every in-game
test, and add a scenario when a bug is fixed. The harnesses only catch logic mistakes; modules are still tuned from
in-game `latest.log` traces, and each module README lists what is verified in game and what still needs checking.
- Safety cap (`MODULE_MAX_MS`, 7 min, user 11-23 after a ban): the governor stops any module or step that runs longer
  and warps to the nucleus. Never raise or remove it without the user asking.
- `globalThis.__nucBalAlone` (set in `src/governor/main.js`): true while every crystal other than Bal is done, found or
  placed, or while the governor has chosen to stay at Bal (`status().balStaying`). Bal's Kill Yogs While Waiting reads it; with no governor running it's treated as true.
- Blatant Etherwarp travel mode: `src/governor/main.js` sets `globalThis.__nucBlatant` to its setting's getter and shared
  `travel.js` reads it through `blatant()`.
