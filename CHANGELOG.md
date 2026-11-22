# Changelog








## 2026-11-22: Jungle no longer warps back onto an edge it backed out of; a warning when there's no server id

- Travel's edge spot for a goal inside a no-warp box (the temple's bomb zone) skips dead ends, and a cached edge
  spot that's become one is picked afresh. 11-22 jungle (temple moved, the way in south of it banned as the long way
  round): warped onto the east edge (399, 447), found nothing on, backed 30 out "keeping out of here", then warped onto
  the same edge spot again, twice, about 10s of the 48s trip.
- No server id 10s into a run (both Polinex's `serverId` and the scoreboard blank): one chat line and a `WARN`.
  11-22's cause: Polinex's **Streamer Mode** with **Hide Server** on, which also writes the nick over the scoreboard's
  server id, so route memory, leg memory and the lobby check never had a lobby.
- Dry: travel_dry `zone` with `DEADEDGE=1`.

## 2026-11-22: Blatant mode keeps Instant Rotations on

- While Nuc Run runs with Blatant Etherwarp on and no module holds it off, Polinex's **Instant Rotations** is switched
  on if it's off (user 11-22), every tick, so turning it off by hand mid-run doesn't stick. Bal at the ledge and Jungle
  in the temple zone still hold it off and win; letting go turns it back on. Once the macro stops or blatant mode
  ends it goes back off, only if we were the ones who turned it on (`instantRotationsForced` in the governor's store;
  a crash while forced puts it back off at the next load). `instantrot.js`'s `keepOn`, called from the governor's tick.
- Dry: `instantrot_dry.js` keep-on cases.

## 2026-11-22: Instant Rotations in blatant mode only, also for the Jungle Temple; Stop On Divan's Alloy

- Instant Rotations is now switched only in **Blatant Etherwarp** mode (user 11-22), by a shared
  `instantrot.js` (Bal and Jungle, identical; packed into `packed.js` as `shared_instantrot`). One state for the
  whole script: each module holds it off, it goes back on once none does, and only if we switched it off. Standalone
  modules never touch it.
- Jungle holds it off once its run or skip is inside the temple's no-ability zone (`temple.inside()`: the entry line
  or a refused warp) and lets go when the jungle module is done or switched off. Bal still at the ledge, until its
  run ends. Store keys `balInstantRotations` / `jungleInstantRotations` put it back on at the next load.
- Build: a shared file also listed in `PACKED` goes into `packed.js` once as `shared_<name>` (the mount shim already
  asked `PACKED` first), so the bundle stays at 39 files.
- **Stop On Divan's Alloy** (governor Settings, on by default): our `ALLOY!` line or a `DIVAN_ALLOY` item gain stops
  the macro, says so in chat and sends a Polinex and a desktop notification. Someone else's line is ignored.
- Dry: `instantrot_dry.js`; bal_dry `INSTANTROT=noblatant`; governor mount checks the alloy stop.


- Polinex's `skyblock.lobby().serverId` read null for whole sessions (11-21 and 11-22 logs: 521 and 337 `route not
  kept: no lobby id yet`, not one route kept), so route memory, the walker's leg memory and the governor's lobby
  check never had a lobby. One reader shared by `routemem.js`, `walker.js` and `travel.js`
  (`globalThis.__nucServerId`) takes the serverId when there is one, else the server id from the scoreboard's date
  line (`11/22/26 m74CV`, other characters stripped), read at most every 0.5 s. The governor's lobby check uses it too.
- Debug Log: `BOARD` line (top scoreboard lines) in the header; `TASK` lines only when the task changes, not each
  second Bal's countdown ticks.
- Dry: `serverid_dry.js`.

## 2026-11-22: Debug Log: a full record of each run in latest.log

- New **Debug Log** setting on the Nuc Run Settings tab (on by default, user 11-22), `governor/debuglog.js`: every run
  gets numbered `[DBG] #<run>` lines in `latest.log`, from a header (settings, hotbar, where, task) through every chat
  line in and out, screens, action bar, module run events, teleports, held item / macro state / area / lobby / task /
  hp changes, items, purse, death, world loads and disconnects, plus a snapshot each second, to an `END` line with
  counts, and 10 s after it. Hooks on the network thread only queue; lines are written from the tick, and every game
  read is guarded so a failing one shows as `?`.
- `/nucmark <note>` writes a `MARK` line into the current run.
- The stats bar Hypixel also sends as chat (hp, defense, mana; no letters in it) is logged as `BAR` with the action
  bar's repeat filter, and Polinex's untitled screen opens are dropped (both were most of run #1's lines in game).
- `node dev/debuglog.js [run] [latest.log]` cuts one run (the last by default), with every module and Polinex line
  inside it, into `logs/nuc_debug_<run>.log`. Polinex has no file writes for scripts, so this is how a run gets its
  own file.
- Dry: `debuglog_dry.js`; the governor's settings lists now include Debug Log.

## 2026-11-22: Bal switches Polinex's Instant Rotations off for the fight

- Bal turns Polinex's **Instant Rotations** off once its run reaches Bal (the first step past travel: settle, or
  the wait when it starts on the ledge) and back on when the Bal run ends, only if it was on (user 11-22). The travel
  there keeps them. Instant Rotations is a toggle module of its own (`polinex/config.json` lists it under the boolean
  modules, no settings), not a setting of a rotation engine: the first try searched Rotation Engine, Combat and the
  rest for an "instant" setting, and the 11-22 log showed none of those modules exist to `module.get`. Now it's
  `module.get("Instant Rotations")` with `isEnabled()` / `setEnabled()`.
- A run that ends without switching it back (reload, crash) leaves store key `balInstantRotations`; the next load
  switches the module back on.
- Dry: three bal_dry cases (`INSTANTROT=1`: off at the ledge, on after; `INSTANTROT=far`: still on through the
  travel; `INSTANTROT=left`: put back on at load).

## 2026-11-22: Route memory everywhere

- Travel now keeps every trip that gets there, not only our own planned routes (user 11-22): trips polinex moves us on
  (`etherwarp.pathfindTo` handovers, `etherwarp.blatantTo`, `nav.walkTo` with nothing loaded ahead) are recorded (warp
  landings from position jumps, walks every 4 blocks) and kept for the lobby like the rest. An instant transmission
  that gave up part way still isn't kept.
- The walker's planner warp legs (every module's own legs: Divan's keepers and hunt warps, the grabbers' and the
  areas' own warps) get their own per-lobby memory (`globalThis.__nucLegMem`): a leg that got there is kept by target
  block and start, up to 3 per target and start; a leg to the same block from within 6 blocks of a kept start runs
  from memory with nothing planned, a different one from last time when there's a choice. A kept leg that fails or
  runs out short of the block is forgotten. Cleared on a new lobby.
- Divan's keeper legs use a kept leg when there is one, even with Blatant on, instead of handing to blatantTo.
- Dry: walker_dry's leg memory scenarios; travel_dry's native and bare trips now log `kept this route`.

## 2026-11-21: Polinex's metal detector macro turned back on when it switches itself off

- Polinex's Metal Detector Macro sometimes switches itself off part way (user 11-21: no drill in the hotbar), and
  turning it back on carries on fine. Divan now turns it back on (a new takeover) up to 3 times a run, unless it ran
  under 3s or a failsafe line ("DISABLING CURRENT MACRO", Cerberus, "INCORRECT ETHERWARP") came in the last 5s; then it
  ends the run as before.
- The governor waits 2s after a takeover ends without handing back before ending Nuc Run, so that restart can take
  over; a takeover started while Nuc Run was already off hands back with nothing to resume, so the governor starts the
  Nuc Run macro again itself.
- Dry: `NATIVE=selfoff|selfoffsafe` in `locate_dry.js`.

## 2026-11-21: Blatant Etherwarp holds sneak; Divan's keeper legs go blatant

- Blatant still tapped sneak on every warp (user 11-21). Sneak is now pressed every tick while warping, before and after
  the piece runs (our warps in a row, the warp after a landing, planning the next leg between warps, and the whole of a
  blatantTo trip, including the handover), and let go once: on the first walk, a creep, or the trip's end. Dry: `sneak
  releases: 1` for an 8-warp trip (was 4-5).
- The walker's planner warps (`walker.ether`, every module's own warp legs) cast blatant with sneak held the same way.
- Divan keeper legs with Blatant on: polinex's `etherwarp.blatantTo` (600ms budget, sneak held), no instant
  transmission, warped from 4 blocks instead of 8; the etherwarp planner leg if it gives up. Dry: `BLATANT=1` in
  `locate_dry.js`.

## 2026-11-21: Blatant Etherwarp on polinex's blatant follower, memorized per lobby; Key and Apparatus Amount up to 64

- Blatant Etherwarp tapped sneak every cast, turned before each warp and planned slowly (user 11-21). Now:
  - once the goal's landing is loaded (from the start, or as soon as our warps bring it in) and no zone is near, the
    trip goes to `etherwarp.blatantTo` (polinex's blatant follower: its own planner, budget 600ms, and the Etherwarp
    Engine's **Rotate** or **1 Tick** mode; 1 Tick warps without turning). If it gives up, our own blatant routes finish
    the trip.
  - our own warps are cast with `etherwarpTo(..., { blatant: true })`, with sneak held through warps in a row and let go
    on the first walk.
  - a blatantTo trip is recorded (landings from the position jumps, walks every 4 blocks) and kept for the lobby like
    our own routes, so the next trip from there replays its memorized warps with nothing to plan; with a kept route
    near, it's replayed instead of handing over. The pool keeps up to 3 per start and goal and picks a different one
    each time, as before.
- **Key Amount** and **Apparatus Amount** go up to 64 like Egg Amount.
- Bal: a missing "You equipped Loadout N!" no longer sends a real swap through the return loadout when no loadout line
  has reached us since the script loaded and the swap took 0.2s or more (only polinex's instant skip is re-swapped).
  Dry case: `LOADOUT_LATE=999999`.

## 2026-11-21: Bal waits for Hypixel's loadout line before swapping again

- The fight loadout went on, then the return (mining) loadout, then the fight loadout again (user 11-21). The check for
  Polinex skipping a swap it thinks is already on looked for Hypixel's "You equipped Loadout N!" the instant the swap
  reported done; when that line came a moment later, the swap counted as skipped and went through the return loadout.
- It now waits up to 1.5s for the line (`fightConfirm` step, still tracking Bal) and only goes through the return
  loadout if none comes. Dry cases: `LOADOUT_LATE=600|2500` in `bal_dry.js`.

## 2026-11-21: Goblin Egg Amount up to 64

- **Egg Amount** (Goblin Grabber) now goes up to 64, a full stack, instead of 10: eggs are cheap, so the grabber can
  take or insta-buy a stack at a time when you carry none (user 11-21). Default still 1; Key and Apparatus Amount stay
  at 10.

## 2026-11-20: Blatant Etherwarp travel mode

- **Blatant Etherwarp** (Nuc Run's Settings tab, off by default; user 11-20): every leg a warp can reach is
  etherwarped. Warps carry no price over their own time, the planner is asked for a warps-only route first (warps and
  walks if there's none), a walk is only taken over a warp when it's 10 blocks or less, warp chains are never swapped
  for instant transmission and IT is not used, and warp shortcuts on a walk are asked every 0.25s with no 3s wait
  after a cast. Short of mana it walks like the normal mode and warps again once the mana is back.
- Shared `travel.js` reads it through `globalThis.__nucBlatant`, which only the governor sets; the standalone modules
  stay in the normal mode.
- Not yet: snapping the aim for each warp. The cast is Polinex's own `etherwarp.etherwarpTo`, which turns at the
  Pathfinding Engine's speed; which setting or option makes it instant needs checking in `polinex.d.ts`.
- Dry cases: `BLATANT=1` in `travel_dry.js` (base: 8 warps in 2.9s against walking 23.5s; mana: still walks).

## 2026-11-18: grapple reels a flying hook

- grapple (user 11-18: a reel pulls toward the bobber wherever it is, flying or not): while the hook flies, its path is
  run on 1.75/3/4.5 ticks (the jump plus the server's lead; manual reels pulled 1.2-2 ticks past the client's sample);
  when every one of those pulls lands safely and saves within 2 blocks of the planned settled hook, it jumps and reels
  then, checked again at the click (0.75/1.5/2.5 ticks). a failed recheck waits for the settle as before. ~0.5-0.8s a
  hop in grapple_dry inflight vs inflightlate; the log says how many ticks ahead the server's hook really was.
- grapple early reel is judged against where this hook will stop, not the plan (03:03: a hook stopping 1 short was
  never reeled early, then reeled settled anyway); "reeling settled ... no early reel: <why per tick>" says why not.
- grapple physics fitted on 250 logged casts: the bobber keeps none of our running speed (95 casts on the move: 0.26
  median off without it, 0.71 with), each step is the last x0.92 less 0.03 (vanilla's), and a pull is 0.50 a block of
  offset (135 settled reels), was 0.48. hop table rebuilt on it (957 hops, 6 lobbies, m34DP_023923 added as outer).
  "cast: the model has the hook stopping at ..." logged at each cast for the next fit.
- grapple shipped hops: the search plans for the first table spot the walk passes 2-6 blocks on, not a point ~5 ahead
  where the walk passes none, and a table candidate's nudged looks are tried again from where the walk really brought
  us; a point ahead takes its floor from the walk's own height there (02:39 down the stairs: planned 2 over the floor).
  m34DP's live 02:39 walk (user's screenshot spot) now hops at 19.5s, 3.6s quicker. grapple_m34dp_dry.
- grapple early reel (03:19 live: the first hop's hook passed three good pull spots, stopped 3 ticks in the air on
  something the blocks don't show, then slid down a wall and was abandoned; a second hop was needed):
  - lead band narrowed to 1.5/2.25/3 ticks at the decision and 0.5/1.25/2 at the click (the live early reel measured
    0.8; under the pull cap a tick of lead moves the landing ~2 blocks, so the old 1.75-4.5 band never agreed).
  - a hook stopped 2+ ticks in the air is reeled there if its pull lands as a settled hook's would.
  - an early reel dropped at the click is tried again from the ground (2 a hop), not given up for the hop.
  - an abandoned hop logs why no early reel went. grapple_dry inflightstall.

## 2026-11-17: jungle stall spots from grapple aims no longer ruin the lobby

- bal: with Bal up, the fight loadout waits for our first arrow (an arrow entity spawning at our eyes, 0.15s more),
  not 0.5s of right click; with none seen in 2.5s it goes on anyway. bal_dry NOARROW.
- travel (jungle 11-18 00:42-00:49, two ways into the temple swapped every trip):
  - a mined-away warp landing is swapped for a standable block in sight beside it and the kept route moved onto it,
    not the whole route forgotten. travel_dry landinggone.
  - a walk back over the same spot 3x in 8s with no new best is a loop (a follower falling off a ledge and walking
    back up to the missed node): kept out of at the first one. travel_dry ledgeloop.
  - 8+ off a kept walk while still closing on the goal sets the route aside instead of forgetting it. travel_dry offclosing.
  - opts.slowExplore false (the jungle guardian trip): no fresh look past a slow kept route; jungle can't make 12-18 b/s.

- travel: a fresh look past a kept route (every 5th use, or a slow kept route) now goes back onto that kept route when it
  finds no route, or runs 3s past the kept route's time while still 30+ out. 23:47 precursor: the fresh look followed
  recorded terrain into the tunnels under the robot, 63s and a failed run. travel_dry explorelost.
- governor: a skipped task forces /warp nucleus before the next one, as a claim does. 23:29: the jungle skip gave up inside
  the temple and goblin started "direct" from there, no way out of the temple zone, 40s and a failed goblin. governor_dry skipjungle.

- **Helper Item Slot** (one slider, shown on both the Jungle Temple and Bal tabs; 0 is off): before Jungle starts the
  governor swaps the Grappling Hook into that hotbar slot from the inventory, before Bal the Wither Cloak. Nothing is
  moved when the item is already somewhere in the hotbar. Harness `governor_dry.js helperslot`.
- **Bal shoots first, then the fight loadout and the cloak.** On arrival the fight loadout is owed: it goes on while
  he's dormant, growing or just killed, or else 0.5s after the first shot. The cloak goes up after the first shot.
  User 11-17: swapping on arrival let others kill a fightable Bal before we'd hit him. Harness `bal_dry.js`
  ARRIVE=full LOADOUT=1 CLOAK=1.
- **A running grapple aim holds the walk when the hook look is over 25 degrees off the walk's heading.** Nav kept
  forward held while the look swung onto the hook, so the body walked along the hook's yaw. 11-17 m143BC: 40 degrees
  off on the guardian stairs, into the z 310 corner at y109; 5 of 7 stall marks there came 2s after a hop abandoned in
  its aim (49 of 107 hops that session abandoned that way).
- **A stall within 4s of a walk restarted after a grapple hop is not learned as a spot to keep out of.**
- **Kept routes walk through a stall spot away from the nucleus instead of being forgotten**, and a trip that
  arrived through one can be kept. Falls and nucleus stalls still drop them. 11-17: the second hop-caused stall at
  (508, 109, 311) dropped every kept jungle route (the guardian stairs are the only way down). From then on each trip
  planned afresh round the west basin, so trips went from 21-28s to 35-47s, two failed, and a 36.6s detour got kept.
  Harness `travel_dry.js stallkept` (SNAG=fall control).

## 2026-11-12: walks keep out of spots they keep failing at, jungle searches toward the way in, grapple plans from the floor

- **A walk that falls off or stalls at the same spot twice in a lobby keeps out of it** (a 2.5 wide snag in
  `zones.js`, `learnSnag`); a stall within 40 of the nucleus counts from the first one. Kept routes through it are
  dropped, and no route through it is kept again. 11-11 m76BG: one goblin kept route fell at (520, 120, 580) 31
  times, each fall re-kept. A warp may still land on it, and a walk that later gets through it cleanly from outside
  opens it again (a tunnel mined out since). Harness `travel_dry.js fallrepeat` / `wallrepeat`, `zones_dry.js`.
- **The terrain search for a goal inside a no-landing box with a way in heads for the way in**, not the goal. 11-12
  m68CN: searched toward the guardian, warped onto the temple's walled east side and stood 10-13s with no route.
- **A grapple search planned from a point ahead on the walk takes its height from the floor there**, not from the
  walk's nodes. 11-12: on a descending walk the plan's pull landed 12 from the settled hook's, the hop was abandoned
  after 3s standing. Harness `grapple_dry.js highnodes`.
- **Jungle grapple hops land only on keeper-side ground or an island the walk crosses**, picked from the loaded
  terrain (`createLandingAreas` in grapple.js), keeper-side first. The terrain is read in bulk from the recorded
  world (`terrain.reader`), not block by block: block-by-block, the scan finished 13-24s into the trip (11-12 m87AN,
  m105BP), when the guardian was under 10 away, and no hop was ever cast.
- **The landing scan is a disc of 34 round the guardian, and an island counts once the walk ahead crosses it**,
  instead of a strip toward where the scan started plus the one patch nearest the guardian. 11-12 m105BP (temple 56
  west of m68CN's): coming in from the east the island every walk crosses fell outside the strip; from the south a
  patch off the walk won by 0.7 blocks. Every hop worth taking there lands on that island. Harness
  `grapple_lobby_dry.js`, from that lobby's capture and both real walks: ~6s off the y138 south ledge, ~6s up the
  east ramp.
- **The landing scan reads each column once, keys by number, and rescans only the columns still unloaded.** 11-12
  19:12 m105BP: it still took ~9s live (Polinex runs it ~20x slower than node), ready 8s after the y138 ledge was
  passed. Block reads per scan 316k string-keyed -> 116k; `terrain.reader` keeps the last chunk to hand. The log line
  now says how long the scan took.
- **A lobby's landing scan is kept for its later jungle trips.** 11-12 19:24 m105BP: even read once per column the
  scan took 9.8s (15.5s to fill the unloaded columns), and the 3-6s hop before the swim at 16s had nothing to pick
  from. The temple doesn't change within a lobby, so only the first trip waits.

- **Jungle grapple hops inside the temple come from a shipped table** (`jungle_temple/hoptable.js`, 223 hops), made
  offline by `dev/jungle_hop_table.js` from three lobbies' captures (m68CN, m87AN, m105BP): within ~30 of the Door
  Guardian the temple is the same block for block in every lobby, so a cast spot, look and landing relative to him
  holds everywhere. A hop is kept only if the hook physics lands it on his floor the same way in all three. Standing
  near a table hop, the search tries its look (nudged 2 deg / 3 deg) before the ~200-look fan, which took seconds live.
- **Two hops chain: a landing where a shipped hop starts counts as the guardian's floor**, priced with what that
  second hop saves. m105BP offline: off the y138 ledge onto the stair foot, then onto the guardian, ~8.7s quicker
  than the walk; from the east entry ~9.6s. Harness `grapple_table_dry.js`.
- **A Keeper saying "Punch the crystal in front of me" or "You haven't collected the Jade Crystal yet" counts as all
  four in**, and the run goes to claim the crystal. 11-12 19:30-19:32: three runs clicked the Keeper of diamond, got
  those replies and stopped with "never took the Diamond Axe" (a spare axe was still carried).

## 2026-11-11: instant transmission through free tunnels on climbs, grapple hops on the whole jungle trip, the guardian by its NPC

- **Walker instant transmission on a climb goes through when its tunnel is free and lands on the walk**
  (`tunnelOntoWalk` in travel.js), instead of every use being dropped while a climb or drop is within 20. Jungle 21:07:
  the 182-block walk from the nucleus dropped all 10 casts; replayed against that lobby's capture, 8 now go through.
  A hop onto a ledge above the walk (11-03) is still dropped. Harness `tunnel_dry.js`.
- **The Door Guardian is the NPC player standing on the origin**, not the "Kalhuiki Door Guardian" nametag stand: the
  trip to its spot runs to the end instead of stopping and replanning a walk when the stand loads (21:07 and 21:12 both
  stopped ~23 blocks out, then walked 6.6 s), and the key click lands on the NPC itself instead of falling back to
  `entity.interact` on the stand. Harness `door_dry.js trip`.
- **Jungle grapple hops run on the whole trip and the guardian walk**, not only within the temple box: the 21:07 trip
  walked 22 s with the hook in the hotbar and never hopped.

## 2026-11-11: shortcuts by line of sight, a pool of kept routes

- **A walk's warp shortcut is picked by what can be cast from where we stand** (`etherwarp.canReach` on the 8 furthest
  candidates), not just the furthest node in range. 11-07: 84 shortcuts asked, none taken, 77 of them because a node
  30-55 out needed 2-6 warps. Without one in sight the furthest is still asked as before.
- **One shortcut per route, and none within 3 s of a cast**, so a shortcut never turns a walk into a warp chain.
- **Up to three kept routes per start and goal** (`routemem.js`), each within 10% of the cheapest (time plus each warp's
  4 s price). A replay picks among them at random, never the one used last. A cheaper new way still drops the dear ones.
- **A trip along the same warp landings as a kept route updates that route's time** (70% old, 30% new) instead of being
  compared and thrown away; the kept time used to be the best ever seen and never went up.
- **Kept routes from another lobby with the same start and goal are dropped when a new one is recorded.** They used to
  block the new route as "cheaper" and were then forgotten at the next replay, so nothing was kept.
- **A replay starts at once.** The fresh etherwarp plan it was compared with first (taken 5 times in 37, 0.7 s each)
  is gone; the pool is where another way comes from now.
- **Every 5th replay from a route's start, while its pool isn't full, walks 3.5-5.5 blocks aside and plans afresh**
  (`PLAN kept route used Nx: a few steps aside ...`), since the planner gives the same route from the same block.
  Unverified in game: whether a few blocks is enough to change the plan.

## 2026-11-11: less clockwork between steps

- **`/warp nucleus` goes out 100-250 ms after a claim**, not on the same tick (68 of 75 warps on 11-07 were sent in
  the second of `CRYSTAL FOUND`).
- **A hand-in or claim click no longer aims a second time when the crosshair is already on the npc or the box and the
  turn has finished** (Professor Robot, King Yolkar, the Door Guardian, the Keepers, `crystal.js`'s claim click). The
  walk's end look usually leaves it there; the second aim made every click land 0.14-0.55 s after "facing".
- **Hand-in, claim, dig and place gaps are skewed toward the short end of their ranges** (`skewed` in each `run.js`:
  the second lowest of four draws, mean 0.40 of the range against 0.50). The ranges are unchanged; the Jungle skip's
  timings are untouched.
- **Bal's wait looks around.** While he is dormant or more than 4 sizes from full, every 4-12 s the run looks at
  another player or a spot in the cave for 0.5-1.4 s, then back at him (`WAIT glancing at ...`). Never once he is near
  full size or in the fight.

## 2026-11-06: Bal found while roaming with no tag, the last block of a walk finished

- **Bal roaming at his flat 200 hp with his tag out of range is now locked.** We reached the ledge while he was 26
  out, and with no tag and a flat hp his cube matched nothing. The run waited 75s with "no Bal yet" until someone
  else killed him. The only flat-hp cube within 40 of his spawn is now taken as him.
- **A walk that Polinex's walker calls done 1.3-1.4 short of a 1.2 arrive is finished by sneaking straight at the
  goal** (within 3, level, up to 3 times a trip). Moving along the ledge mid-fight, the run sat 1.3 from the new stand
  for 20s, re-planning a walk onto the block it stood on, until it gave up as "stopped getting closer". This is shared
  travel, so every module gets it.
- **The block we stand on is no longer tried as "another landing by the goal"**, since that route ends where it starts.

## 2026-11-06: Divan hand-ins seen anywhere, no arriving under the floor

- **A keeper's "returned" line counts whenever it's heard, not only in the give step.** An etherwarp cast with the
  crosshair on the Keeper of Diamond handed his axe in mid-flight; the run still owed it, so it never went to the gold
  keeper and Polinex's detector macro dug 287s for an axe already returned. This is the "never hands one in" report.
- **A trip ending more than 2 under the mines floor isn't an arrival.** A kept route ended in the cave at y 62 under
  the floor (68), where the sidebar says Crystal Hollows, so every replay hunted with our own detector (61-157s,
  failed) instead of Polinex's macro (15-45s from the same lobby).
- **Our own hunt hands back to Polinex's macro once the sidebar says Mines of Divan** (checked every second) when the
  sidebar was the only reason it started.
- **A stand spot that dropped us under the floor isn't picked again for that chest**; after two, it warps. The same
  spot was re-picked 78 times in 48s, each "reached" without moving.

## 2026-11-04: Kept routes joined from further off, fewer warps preferred

- **A kept route up to 30 off is joined at a trip's start** (user). Goblin's 5-warp route to the king was kept from
  25 past the nucleus drop and never joined again; the next trips planned afresh, one stood 18.7s in a pocket, and a
  10-warp route through precursor was kept and replayed from then on. The first round now plans a walk (or warp)
  onto the route's cheapest node in reach, then replays the route from there. A way onto it that can't be planned,
  or breaks, sets that route aside for the trip only. The node joined is never more than 5 further from the goal
  than we are.
- **Kept routes are weighed with each warp priced at 4s** (user, travel's `WARP_PENALTY_S`): their time from the join,
  plus the warps ahead, plus getting onto a far one at 8 b/s + 1s. That picks between routes to the same goal, and a
  route kept again from the same start replaces the old one only when cheaper that way (was: faster only).

## 2026-11-04: Temple box pulled in on green's side, green lands high

- **The scanner's bomb zone ends 7 blocks short on its far z side** (the green/orange side, user). Its edge sits 67-71
  past the guardian, but warps land on green and orange 63-65 past it, so trips kept off ground the server allows
  (the guardian trip warped to z 338 and walked from there). The ZONE line now says where warps are allowed past.
- **Green's stand-in landing prefers its own height or above.** In the 11-04 lobby green's block was gone and the
  stand-in 2 down hid orange: every first orange cast failed, and most runs took 11-14s to orange (a chain north
  to z 383 and back). The spot 2 up cast straight onto orange every time it was reached (2.6s runs).

## 2026-11-04: Other Polinex helpers pause the run (brought in from the installed copy)

- Any Polinex helper other than the auto sell the governor asked for (Auto Soulflow buying soulflow) pauses the run
  like a failsafe: the module is dropped so it stops driving menus and movement, and the task starts again once the
  helper ends. This lived only in the installed nuc_run/main.js (since before 11-03) and never reached the repo; the
  alpha copy now has it too.

## 2026-11-04: Bal probe, contested lobbies, no-hits check, TPS log

- **Probe:** every damage event on Bal's cube (CLIENTBOUND_DAMAGE_EVENT) and his tag's lines are logged while
  we're at him, a PROBE line every 5s with hits, holding, hp and tps.
- **Contested lobbies:** 2 kills by other players in 20 min (seen shrinking, dormant on arrival, died before we
  shot, "haven't earned") make the timer aim for being on his ledge by his shake (kill + 60s) instead of when he's
  grown (+86s); others finish a grown Bal in a median 38s. Dormant on arrival there dates the kill near the earliest
  it can have been. Resets with the lobby.
- **No hits landing:** once damage events on his cube are known to arrive, 8s of firing with none aims at a
  raytraced visible point on him; 8s more with him out of sight (entity.canSee) moves 4 along the ledge.
- **TPS:** the governor logs tps every 5s during a run (avg and min, Bal's timer state, what we're doing), and the
  timer's kill and up lines carry it, to check whether the server slows while Bal is fought.

## 2026-11-04: Lobby memory for built-in keepers and a covered orange

- **Divan: spots no planner left from are kept for the lobby.** All four keepers in one lobby were built in by a
  player; each leg spent ~3s on failed planner tries and a step-off before casting out (keeper legs 20.6s). A leg
  starting within 2.5 of such a spot now casts straight out at once. The step-off handling also runs before
  anything plans the leg.
- **Jungle: a waypoint every warp missed but the walk reached is walked to straight away** for the rest of the
  lobby (orange built over at (575, 81, 440): 3 failed warps, ~4s every run, then the same walk). Server refusals
  (the temple's zone) don't count.
- **Divan: the last hand-in is remembered too.** The fourth keeper answers "You found all of the items!" instead of
  his "returned" line, so a retry thought his tool was still owed and sent the detector macro after it (257s, 03:08).
  That line now marks all four handed in; a retry goes straight to the crystal, and may warp there.
- **Divan: the claim leg casts out of a trapped spot** like the keeper legs (03:07: the walk to the crystal from
  inside the diamond keeper's pit failed twice and the run stopped).
- **Divan: walled in, the rim cast goes first.** From a pit the far keeper landing is out of sight; each far cast
  failed 1.5s before the rim cast worked (03:25).
- **Jungle: the walk memory matches orange on x and z only.** A retry after a failed skip read orange a block higher
  and warped 3 times again (03:29, 8.4s).

## 2026-11-04: Divan remembers its hand-ins, steps off a keeper spot it can't plan from

- **Keepers already handed their item stay handed in for the lobby** until the crystal is claimed. At 01:59 the
  diamond leg failed and the retried run forgot that gold, lapis and emerald were already in. It looked for them in
  storage, then sent the detector macro after them for 360s (they no longer exist), and Divan was skipped. A retry
  now skips the storages and the hunt for items already handed in and goes straight to the keeper still owed.
- **A keeper spot neither the warp planner nor the walk can start from is stepped off** (0.7s toward the mines'
  middle), then the leg is planned again before the run gives up (emerald's spot at (755.5, 91, 423.5): both failed
  in under 0.3s, three times).
- **Walled into a keeper's pit, it warps out.** A player had built the Keeper of Emerald into a 1x1 hole with only
  his head showing, and the warp onto his floor landed in it. When every side at feet height is solid, one direct
  etherwarp cast onto the nearest rim block (it aims at the block, so its side face is enough) gets out before the
  leg is planned again.
- **Hands in from above when his body is in reach.** In that lobby the warp landed on the rim 2 above the emerald
  keeper, and the floor rule walked us down into the pit. Now, above his floor with any part of his body (his head
  too) within 3 and in sight, it hands in from where it stands, aimed at a visible point on him (or the point of his
  body nearest the eye). Below his floor (gold's pit) and the roofs ~7 up still go back to his floor as before.
- **A walled-in keeper's warp aims at the rim above him.** With no open block beside him on his floor, the warp fell
  back to his own column, the bottom of the pit (02:39). It now picks a rim block within 2 of him whose stand puts
  him in body reach, and hands in from there. The pit warp-out also fires with 3 solid sides, not only 4.
- **Straight casts out when the step-off doesn't help.** 02:52, after the lapis hand-in: the warp planner and the
  walk both failed in under 0.3s from his floor and after the step-off. Now it casts straight at the next keeper's
  landing, then at up to 3 higher floors within 6, and plans the leg again. A leg that turned into a short walk after
  a step-off waited out the 25s keeper timeout; the walk is asked for again now.

## 2026-11-04: No shuffling at the nucleus, Bal not left while he's up

- **Saved routes no longer start with a pile of points on one spot.** Every re-save added another start point at
  the mid-air spot where `/warp nucleus` drops you, and the walker shuffled on them for 2s, then dropped the route
  (Bal 01:18, Divan 01:22: Divan's trip went 5.6s to 19.4s). Back-to-back walk points within 0.75 of each other keep
  only the later one.
- **A walk that hasn't left its start after 1s is handed to the walker again** from the points ahead, instead of
  waiting out the 2s stuck timer and forgetting the route.
- **A saved route that drops you off its walk twice is forgotten.** Goblin's route fell into the hole at
  (498, 109, 537) by the nucleus on 2 of 3 replays, about 4s each to warp back up.
- **Bal: the target switching to a new cube isn't his death.** At 01:30 the lock went from his roaming cube to a new
  flat-200 cube on his spawn and called it "snapped onto his spawn: killed". He then taunted, but the 30s "dying"
  hold kept the fight off, and after 15s he was set aside while up. A snap now needs the same cube id, and a taunt
  after the snap (other than "You cannot best me!", which also comes with his death) clears it.

## 2026-11-03: Crystal Placer lands on the box roofs, random direction round the ring

- **Etherwarps onto each crystal box's roof**, Bal style: the top barrier row's edge nearest where you are, a random
  block along it (-5 to +5), then the claim click on the roof block 2 in from there (up to 2 toward the middle).
  A landing that isn't barrier with two blocks of air over it tries the next block along. A failed roof warp warps
  onto the floor beside the box, and that failing walks, as before.
- **Clockwise or counterclockwise, 50/50 per run** (user). Still nearest box first, then on round the ring in that
  direction; skipped slots and the second pass carry on the same way.

## 2026-11-03: Kept routes that replay cleanly, Goblin warps to the den

From the 09:20-10:42 logs (14 loops):

- **A warp that lands on the goal is recorded.** The trip ended before that warp's piece did, so the kept route
  ended with a walk up to the goal instead (Goblin's den roof, Bal's ledge, both on barriers). Every replay
  then failed at "nav failed ~24 from the walk's end" and planned again.
- **A route may turn back as far as its own nodes do.** The runtime "turned back" check (15 past the best) now
  adds how far the route's planned nodes back off. Divan's 15s kept route loops once and was dropped every
  time (then 20-40s of searching, one run 79s). A relaxed route that was allowed to double back was dropped
  the same way 1.5s later and its start marked a dead end.
- **Kept routes lose their loops.** When a trip comes back within 2 blocks of a spot it already stood on, the
  detour between is cut before the route is kept (routemem `cutLoops`).
- **Goblin warps to the den when that's faster than walking the planned route first.** The planned walk winds
  (~630 blocks, 14-35s to get within 60 of the claim spot). It's now priced to the warp hand-off plus travel at
  8 b/s against warping the whole way, and only followed when it still wins by 2s.

- **Walking first, warps where they earn it** (user: "walking with etherwarp", not the other way round). Every
  round asks for the walk first and takes it outright when it's within 1.3x of straight. Otherwise the warp
  route is asked too and priced with 2.5s on top of each warp (`WARP_PENALTY_S`), so it only wins on climbs,
  gaps and winding walks. Hop scans try walk spots before warp spots, the "warping the rest is quicker" switch
  mid-walk uses the same price, and short warps (<12) are walked whenever a short walk does it, not only when
  mana is tight.

- **Backing out of a pocket.** A spot where a whole round of planning finds nothing at all (every planner says
  no_path, Polinex's pathfindTo too) makes the trip go back to where it stood 4-45 blocks before, by a lobby-wide
  trail of spots (Bal started where Divan got stuck), and marks the spot as a dead end. 10:55-11:04: Divan failed
  4 runs in a one-block drop at (707, 128, 374) and Bal twice after it. Harness mode `trap`.

- **Walks that dive through the caves lose to warps.** A walk dipping more than 15 under both its ends
  (`WALK_DIP`) is turned down by a strict round, and never taken outright without a warp route to weigh it
  against. Hop scans try near straight walks (<=1.8 per block gained) first, then warps, then walks that wind.
  11:18-11:3x, first runs of a new lobby: Goblin walked from the nucleus y109 down to 68 (50s trip), Jungle 106
  down to 74 (53s, one retry) and later to 59. Harness mode `dive`.

- **No instant transmission on climbs.** Polinex's walker casts instant transmission along a walk, and it lands
  ~12 out wherever the player looks, not on the path. Jungle 11:45: three hops off a climb from the nucleus
  left it at y109 under the y116 ledge it was walking to; it walked into the cliff and fell to 75 (a cave hole
  it took 25s+ to leave). The setting can't be reached (`module.get("Pathfinding Engine")` is null: it's a
  settings page, not a module), so while a walk has a node within 20 (flat) more than 2.5 above or below us
  its item uses are dropped like inside the temple's no-cast zone. Our own warp casts clear the flag first.
  Harness mode `climb`.

- **Jungle skip stands where it should again.** The off-thread pass moved the skip's walk to the stand point onto
  the shared walker, whose planned path ends on a block centre: every skip since stopped ~1.2 short ("settled
  1.1-1.3 from the stand point, going with it", was 0.06-0.26 "in place" before) and the coasting release never
  ran. The old lobby got away with it; a new one (12:18) also landed half a block sideways and the first mount
  missed all 12 clicks. That walk is Polinex's nav.walkTo again (the walker released first).

- **Long climbing walks are weighed against warps, and a fall off a walk is caught at once.** New lobby 12:18:
  all three Precursor trips (and Goblin and Jungle earlier) took an 80 block, 10 node walk out of the nucleus
  outright and fell 30-40 off it (Polinex's follower cutting a ledge corner between sparse nodes), then spent
  15-25s climbing back. A walk over 40 blocks that rises or drops more than 4 is no longer taken without the
  warp route priced against it (flat long walks still are), and a walk is dropped the moment we're 5 under the
  lower end of its nearest stretch ("fell N under the walk"). Harness mode `fall`; `climb` now uses a 4 high
  hump.

- **A next leg that comes back past us is joined where we are.** Jungle 12:3x: the leg into the temple's maze ran
  on 4s down a corridor, then the walk to the guardian (planned early, from that leg's end) came back up past
  where we'd been, ~8s lost. While walking, a ready next leg with a node within 4 of us is taken from its
  furthest such node. Harness mode `overshoot`.
- **The bundle is capped at 40 files** (Polinex's upload limit; it was 42). `grab.js`, identical in Jungle, Goblin
  and Precursor, is shared (`shared_grab.js`, in both SHARED lists), and the build fails past 40.

- **A walk that only shuffles in place is given up after 2s.** A player's log (19:11): a kept route's first walk
  out of the nucleus never got going, the follower jittered +-1 block for 35s; the 1 block "not moving" test kept
  resetting, so only the 20s trip stall caught it, and the retry replayed the same kept route. A walk now has to
  get 3 blocks (`STUCK_RADIUS`) from where it was 2s before, else it's dropped (the kept route with it) and
  planned again. Harness mode `jitter`.

- **Warp shortcuts on walks, and walks priced by terrain.** 2.6k one-second walk samples from two players' logs:
  walking without instant transmission runs ~5.5 b/s whatever the climb (12 b/s was the estimate, which only
  holds where its hops fire), drops past 3 slow it to ~3.9. A walk's cost is now weighted that way
  (`walkCosts`: stretches where instant transmission is held back x2.2, big drops, jump nodes as a guess) for
  every walk-or-warp choice. While walking, the furthest node of the walk one warp can reach (55 straight)
  whose weighted walk there is 20+ more than the straight line is checked with a one-warp plan and taken when
  it's exactly one warp, then the walk goes on from there (user: walking first, warps where they cut a good
  chunk). Harness mode `zigzag`; `climb` now only offers one-warp shortcuts.

- **A warp is priced 4s over its own time (was 2.5).** With walks priced by terrain, 2.5 let warps win 10 of 47
  walk-or-warp leg choices (11-03 12:37 on, 7 of them Goblin: one trip from the nucleus took 13 warps); 5 would
  have let none. 4 keeps the climbs where each warp saves ~4-5s. Two harness expectations follow the walkier
  routes (the maze is entered by a relaxed walk; a replay may take up to the first trip's time).

- **Divan waits for the sidebar to say Mines of Divan before handing the hunt to the detector macro.** 14:49: the
  trip "arrived" on the area's edge (inside the mines' floor area, sidebar not updated yet), the handoff went 0.1s
  later, Polinex's macro answered "start failed", and the retry did the same: divan skipped. The handoff now waits
  up to 5s for the sidebar; past that, or if the macro still won't start, it hunts with our own detector instead
  of failing the run. Harness modes NATIVE=lag and NATIVE=startfail.

- **Bal: a kill that isn't ours stops the claim clicks.** 15:17: another player did most of the damage, the first
  claim click got "You haven't earned this Crystal! Come back when you have!", and the run clicked 8 more times,
  travelled back from a warp to the nucleus and clicked again until paused. That reply now sends it back to the
  fight loadout to wait for his next spawn (counted as a recovery, so it can't loop). Bal harness NOTEARNED=1.
- **Jungle green/orange: a try that warped part way and missed steps closer.** 15:21: orange was planned as two
  warps, the first landed, the second missed from there, and three landing blocks were tried from that spot ~4s
  each (15s); the 4 block step closer landed at once. Now one alternative landing per spot, none after a try
  that moved us, and the step is taken from where the try left us (it walked back toward the old spot before).
  warp_dry landing `midmiss`.

- **Shortcuts take the first warp of a longer answer, and a late "better" warp route is cast from here.** By
  15:58 only 6 of 133 shortcut checks were one warp (127 came back as 2-4 warps), and Goblin's mid-walk switches
  to warping came back 4-5 behind us and were dropped as stale, so a 211 block trip walked 25s. A shortcut answer of
  several warps now uses its first one when it lands back on the walk further along (within 2.5 of a node, still
  cutting 20); a "better" route planned up to 8 behind us casts its first warp from where we are. Harness modes
  `zigzag2` and `slowplan`.

From a friend's log (11-03 00:05-00:52, one lobby, the build before the first-warp shortcuts):

- **Jungle orange: no hop into the temple.** In that lobby orange is out of green's sight, so the planner gives a
  2-3 hop chain. 3 of 13 chains hopped inside the temple box first and the server answered "You cannot use this
  item here!" each time (one run walked the long way into the temple and was paused). The walker now takes a
  `noLand(block)` check: a plan that opens with such a hop fails without casting (the run steps 4 and asks again),
  and a later bad hop runs the hops before it and plans again from there. A refused hop's landing is remembered
  for that waypoint (within 2), and every hop that never lands is logged with its block.
- `walker_dry`: a plan opening with a forbidden hop, and one with a forbidden later hop.
- **A late "better" warp route is cast from here up to 12 back (was 8).** Their Goblin trip dropped one planned
  8.3 back and walked on 1.5s more before the next one came.

From the 19:00 log (two Goblin trips paused after ~40s standing still):

- **Going back after two empty rounds at one spot.** Going back to where we stood was skipped whenever any walk
  had been found from here, even one turned down as the long way round. 19:02: a cave pocket at y46, 126 out,
  every walk on 263-329 blocks for 23-27 straight, 15s of the same round. Now two empty rounds at a spot go back
  anyway.
- **The warp planner can't start here: step back, no dead end.** 19:06: after a kept route's warp didn't land
  twice, every warp plan from (407, 104, 682) said "Start or goal is not standable", and the walks were 314-331
  for 67-77 straight; 16s still, then the retry stood there again. A planner that can't start from where we stand
  now walks back along the trail and plans from there, without keeping the spot out as a dead end.
- `travel_dry` pocketwalks and unstandable.
- **A warp that didn't land is cast again from where it was planned.** 19:06, 19:11 and 19:12 all stalled the same
  way: goblin's walk stopped 2.6 short against a wall at x 407.30, and both casts onto (388-391, 92-100, 715) went
  nowhere ("no reason seen"). The second cast now steps back to the planner's cast spot first, when that's 1.5-8
  off (a late "better" route keeps its original spot for this).
- `travel_dry` castspot; the miss test also accepts the step back.
- **Going back never returns to a spot it was stuck at.** 20:15 goblin, beside the Goblin Queen's area (every warp
  route's first hop landed inside it): stuck at (455, 666), went back 6 to (457, 661), stuck there, went "back" 6
  to (455, 666) again, then once more; 14s before a walk out was found. A retreat now skips trail spots within 8 of
  anywhere the trip got stuck, so the first one goes 8+ back.
- `travel_dry` widetrap (the old code went back to its first stuck spot and never got out).
- **After a fall, warp back up first.** 20:30 goblin: the kept route's first walk dropped ~30 into a cave hole by the
  nucleus. The round planned mid-fall (its warp route then started 19 back and was dropped), and every plan from the
  bottom went deeper (y 74, 57, 46, 42) until it stood still at y 45 and the health check stopped it at 9.4. Now no
  round starts until we've landed (3s at most), and the first one asks one warp straight back onto the walk node we
  fell from (kept as a warp, never swapped for a walk).
- `travel_dry`: a plan's first node is where we stand (the fall test never really arrived: every route from the
  bottom read as starting 30 back); the fall test now needs the warp back up and the arrival.
- **Frozen in place: jump loose.** 20:46 goblin: the kept route's walk came down to (444.30, 73.88, 670.30) and the
  player didn't move a hair for 60s over three tries: 15 walks started and were dropped as "not 3 from here in 2s",
  every warp route on hopped into the Goblin Queen's area. A walk that didn't move 0.3 at all, twice at one spot, now
  turns toward the last trail spot 2-12 back (else a direction that changes each time), holds forward and jumps for
  0.9s, then plans again; up to 3 times a trip.
- `travel_dry` frozen.
- **Can't afford the stock of ten: buy one.** 20:44 precursor: sacks empty, the insta-buy of 10 apparatus (~13.5M)
  got "[Bazaar] You cannot afford this!" and the run stopped. The shared grab (jungle keys, goblin eggs, precursor
  apparatus) now buys just one for this run when the bazaar says that, and says "not enough coins in your purse"
  when even one is too much.
- `grab_dry` poor and broke.
- **The warp back up after a fall isn't turned down as doubling back.** 21:42 goblin fell off the same nucleus edge
  as 20:30 (498, 100, 537); the warp back up was found and then refused ("doubles back 28 blocks"), so it planned
  on from the cave floor again.
- **The Goblin Queen's circle stops 30 above and below her point (user).** Her r30 circle had no height limit, so a
  landing 25-45 under the den (y 75-94, her point y 120) was refused, and from the pocket west of her (419, 97, 663)
  every warp route on had one. Now it's y 90-150 there; walk lines wholly above or below that band never enter it.
  Dead-end zones (which already had a height) now get the same treatment for walk lines. A trip that sees "Goblin
  Queen's Den" on the sidebar logs it once, so a route the new limit lets under her shows up.
- **A spot the warp planner can't start from is still a dead end once its rounds came up empty.** 21:58 and 22:03
  goblin both lost ~20s in the pocket west of the queen (423-441, 95, 668-672): the step back skipped the dead end,
  and each trip walked in again 10 off the last one. Only a first-round "can't start" skips it now.
- **A warp that didn't land doesn't turn the walk behind it into dead ends.** 22:42 divan (new lobby): the kept
  route's tunnel walk to (681, 113, 503) cast onto (704, 112, 502) twice with no landing, then three steps back
  along the tunnel each kept a dead end, so the tunnel the first trip arrived by (24.6s) was out for the lobby and
  the next trips walked round (26.5s walks). For 30s after a warp miss, going back keeps no dead end. And the step
  to the planned cast spot before the second cast now starts at 0.8 off (that cast was 1.4 off; the first trip's,
  which landed, was cast from the planned spot).
- **No terrain search point down into the caves for a goal far above.** 22:53 goblin's den leg (new lobby, king y84 at
  (414, 586), den roof y135 188 off): the recorded blocks led to search points at y77, 66, 69, then a 9-warp route
  doubled back to near the king to get out; 25s. A goal 20+ above now skips a search point 3+ below us and takes
  the hop fan toward it instead.
- **Six steps back a trip, not three.** 22:55 divan, just after a reload wiped the lobby's kept routes and most
  recorded blocks: three went on the first dead spots, then 17s standing still on a hill with none left.
- **A fall sets the route aside instead of dropping it, and the warp back up reaches 60.** 23:25 divan fell off its
  kept 11-warp route (10.4s when kept) at (534, 101, 507) by the nucleus: the warp back up worked, but the route had
  been forgotten, and the trip took 93s planning afresh. A fall now keeps the kept route (the follower slipped, the
  route is fine), so the next round joins it again from the spot we warped back onto. 23:29 precursor fell ~41 down
  at (528, 100, 538), past the 45 the warp back up allowed, and wandered the caves for 100s; it now allows 60.
- **Kept routes don't walk past a warp's landing and warp back onto it.** 11-04 divan's kept route walked 8 nodes
  to (664.5, 96, 506.5), then warped back onto (651, 94, 507), 3.5 off a spot it had just walked through, then on
  south from there, every replay. `routemem.cutBacktracks`: a warp landing within 4 (and 2 up or down) of an earlier
  node of the route, when that saves 6+ blocks of walking, turns into: walk to that node, step onto the landing, go
  on. Applied when a route is kept and when one is replayed. Loops coming back within 2 were the only ones cut.
- `routemem_dry` (new).
- **A slow kept route gets one fresh plan.** A kept route is always replayed first, so a slow one is never beaten:
  after the 00:12 reload wiped the lobby's routes, divan kept a 19-warp zigzag (38.6s, then 21.0s) where the old one
  took 10.4s. A kept route slower than 12 b/s over its straight distance is skipped once (for that whole trip) and
  the trip plans afresh; routemem keeps whichever of the two was faster.
- `travel_dry` slowkept.

## 2026-11-02 (later): Travel: mana, warps that miss, kept routes

From the 21:20-21:29 loops: Divan took 37.7s instead of ~11s because a kept 18-warp route was cast from 250 mana
(each warp ~81, regen ~39/s). Warps cast short of mana never landed, and 4 routes plus the kept one were dropped.

### Changed
- Travel reads mana off the action bar and doesn't cast a warp it can't pay for. While it waits on mana at a warp,
  a walk is looked for in the background (once per 15 blocks moved). It's taken only when it gains faster than
  warping at regen pace (regen learnt off the bar). Once there's mana for two warps, a walk with 25+ blocks left
  is cut short and planned with warps again.
- Mana tight (under 6 warps' worth): a warp route is weighed against a walk to the same place on time, with the
  wait for its warps' mana priced in and two warps kept in hand; the quicker one is taken. Warps gaining under 12
  blocks are walked where a walk at most 2x as long (or +8) does it. "Warping the rest beats walking" prices mana too.
- A route that starts more than 4 blocks back from where we are when it comes in (the walker hopped ahead with
  Instant Transmission meanwhile) is planned again from here instead of walked back to.
- A route that only broke a preference (long way round, doubling back) is remembered for 8s from where it was
  asked: a strict round doesn't ask for it again, and a relaxed one takes it without a new query.
- Kept routes and terrain paths are reused for a goal up to 10 blocks off (Bal's stand moves between runs), and the
  rest is planned from where the replay ends.
- Planning ahead: between runs only (no trip for a second, standing still within 30 of the nucleus or loot spot), the
  shared travel searches the recorded terrain from the nucleus and the loot spot toward each area's scanner point,
  once per area and spot per lobby, in the same 6ms slices a trip uses. A search cut off part way carries on next
  time. The first trip there in a lobby heads its first leg along that path instead of standing ~1.5s on a search.
- A walk that only leads to where the next warp is cast from is skipped within 3 blocks (and about level): the
  warp goes from here. If the landing can't be seen from here, Polinex finds its own way.
- Goblin no longer blocks the game thread on Polinex's planner: its claim spots are priced with
  `nav.distancesAsync` through the shared query queue (`crystal.planSpots(..., { walkPrice: "async" })` +
  `crystal.priceAsync`; the straight line's best spot until the prices come back), and its three den-route queries
  go through the same queue. The synchronous `nav.distances` waited behind background searches and froze the game
  up to 1.2s as the den loaded in. Other modules keep the synchronous pricing.
- Off the game thread: new shared `walker.js` (in SHARED) with nav's / etherwarp's method names. Every module's own
  walks (`nav.walkTo`) and planner warps (`etherwarp.pathfindTo`) now plan through the shared query queue
  (`nav.findPathAsync` / `etherwarp.findPathAsync`) and run with `nav.followPath` / `etherwarp.etherwarpTo`; a short
  walk the async planner turns down still gets `nav.walkTo`'s own try. Divan's hunt prices its stand spots with
  `nav.distancesAsync` in a new `price` phase (no more sync `nav.distances` / `nav.canReach`), and Divan, Precursor and
  the Jungle skip price claim spots with `crystal.planSpotsLater`. `dev/walker_dry.js` tests the walker; the module
  harnesses keep modelling Polinex's own walkTo / pathfindTo through `__nucWalkerLegacy`.
- A warp that doesn't land in 2s is cast once more before the route is dropped. One that lands within 2.5 of its
  block (the ray hit a neighbouring face) counts as landed.
- Kept routes: joining at a warp's landing no longer warps onto our own feet, and a join with nothing left is
  skipped (Divan replayed a 2-node leftover 10 times). A replay that ends short isn't joined again from there.
  The lobby check takes a majority of the scanner's points, and every forgotten route is logged with its reason.
- A trip its module stops within 30 of the goal (Jungle: the guardian in sight) is kept like an arrival.
- Terrain search paths are kept for the lobby: trips from the nucleus no longer stand ~1.5s on the same search.
- Walks too long even for a relaxed round aren't asked again for a while (Goblin re-asked an 8x walk, ~1s a round).

## 2026-11-02: New travel engine: plan, check, then run it ourselves

From the 10-17 to 11-02 logs (2,792 trips): ~600 "You cannot use this item here!" (mostly Jungle) and the rare den
kicks all came from routes Polinex planned and ran on its own, ~1,400 s of client freezes came from planning on the
game thread behind our own background queries, and 58 failures were hops that found nothing walkable far out.

### Changed
- `travel.js` is rebuilt around Polinex's background planners: every route comes from `etherwarp.findPathAsync` /
  `nav.findPathAsync` (or a kept route), is checked against the zones, then run piece by piece with
  `nav.followPath` and `etherwarp.etherwarpTo`. `nav.walkTo` and `etherwarp.pathfindTo` are only last resorts. Same
  `createTravel` options, so no module changed. Details in AGENTS.md, "Shared travel".
- Four new shared files, identical in every module that travels and listed in the build and `governor/main.js`:
  `zones.js` (the den, the Jungle Temple's bomb zone, refused teleport spots), `pathq.js` (one native query at a
  time for the whole script), `routemem.js` (legs that arrived, replayed for the rest of the lobby),
  `terrain.js` (the Hollows recorded as we move, searched for where a leg part way should head).
- The Jungle Temple's no-warp area is the structure scanner's bomb zone (`bounds`) when it has one, logged once per
  lobby next to the fitted box, which stays as the fallback. No warp lands in it or is cast from inside it.
- Instant Transmission (Pathfinding Engine setting) is switched off within 20 of a zone and back on after.

### Fixed after the first in-game runs (same day)
- Walks the long way round were taken (an 81 node walk from 99 out went to 184 out): refused unless no warp can do
  better from there, so the Jungle Temple's maze walk is still taken (refusing it stranded the jungle trip at the bomb
  zone's edge). A route that takes us 20 further from the goal is dropped.
- Standing still while planning: the terrain search ran up to 8.6 s per leg. Now one search per trip, capped at
  1.5 s, a lobby-wide cache of copied chunk columns, a 12 block band up and down, and the next leg planned from the
  current leg's end before we get there.
- Off the route is 8 blocks flat (5 in 3d dropped good walks).
- Backtracking (precursor 20:59: a 1.79x walk went from 190 out back to 217, down a cave): planned routes that double
  back 20 aren't taken, legs part way are held to 1.5x, a route that turns back 15 from the closest it got is
  dropped, and that spot becomes a dead end for the lobby that later legs, the terrain search and the hop scan go
  around. Both rules give way after a round that found nothing.
- Standing after warps (divan 21:13, 7 s): every walk from the landing wound ~1.9x and was refused, then the round
  waited 1.5 s and 3 s. A round where routes only broke preferences now retries at once with them relaxed (walks up to
  2.5x), and later next legs of the trip use the relaxed rules too. The hop scan tries warps first, to spots within
  85 (it asked for spots 120 out, beyond the planner). A terrain path that ran out of time is searched again near its
  end instead of giving nothing.
- Shorter waits: a round that found nothing retries after 0.75 s rising to 3 s (was 1.5 to 6), a warp that hasn't
  landed and a walk that's stopped moving are replanned after 2 s (were 4 and 3). An etherwarp route whose later warp
  lands in a zone runs the warps before it when they get 15 closer (jungle 21:08 threw away 5 good warps for 1 bad).

### Unverified in game
- `nav.followPath` with jump nodes, `etherwarp.etherwarpTo` on the planner's warp nodes, the Pathfinding Engine
  setting name, `world.blank().record()` and the `window()` order (checked against the live world at first use).
- Jungle bomb-zone bounds have never been logged; compare the `ZONE` lines with past refusal spots.

### Dev
- `dev/travel_dry.js` rewritten for the new engine (12 scenarios); `dev/fake_travel.js` adds the new planner calls
  to the goblin, placer, warp and locate harnesses. `node dev/run_all.js <text>` runs only matching scenarios.

## 2026-10-31: Divan hands the treasure hunt to Polinex's metal detector macro

### Changed
- **Polinex Detector** (Mines of Divan section, on by default): after travel, the detector setup and the hunt loadout,
  the run starts Polinex's own metal detector macro with `macro.takeover` and waits until every owed Scavenged item is
  carried, then hands back and runs the keeper hand-ins and the Jade claim as before. **Detector Macro** names the
  macro; blank picks the first listed one with "metal detector" (or "divan") in its name. Tools From Storage is
  unchanged and still runs first. Off, or no such macro: our own detector hunt.
- Nuc Run survives the takeover stopping and restarting its macro (`HANDOFF` in the log). The detector macro stopped
  by hand or a failsafe without handing back ends the run.
- Dry cases: `NATIVE=1|stopped|none` in `locate_dry.js`.

## 2026-10-30: Polinex helpers for storing and arrows, fixes from in-game runs

### Added
- **Refill Arrows** (Nuc Run section, on by default, `governor/arrows.js`): any `QUIVER!` low or out line, or "Your
  quiver is now completely empty!", refills Flint Arrows with `helper.jax({ call: true })`, so the Hollows are never
  left. Runs whenever Nuc Run Watchers is on.

### Changed
- **Store Items** uses Polinex's own deposit (`helper.deposit`, one call per storage list, by skyblock id, hotbar
  included). `governor/storage_check.js` is gone, and backpacks go up to `/bp 18`, the most the deposit takes.
  The Storage Items setting is a button again.
- With fewer than 4 free inventory slots after a loot pickup, storing runs right away instead of waiting for the
  Sell / Store timer.
- Module sub-settings are handed to the bundle as `shownWith` and folded into the section check as one predicate.

### Fixed
- Bal: about 1 in 4 "ground starts to shake" lines bring no Bal. A shake with no growing cube within 10s is a dud,
  and the Bal timer moves to the next shake so the governor does the other crystals first.
- Bal: your own Bal pet's tag ("[Lvl 100] Bal") was read as his. Pet tags are filtered out and a tag only counts
  within 6 blocks of a magma cube. Right click is held again after a menu (a Jax call) released it.
- Bal: a respawn ends with the same hop onto the spawn block as a death, but at full size. A hop within 3s of
  growing that hasn't shrunk him is a respawn, not a kill (it held fire for 30s).
- Bal: a cage restored from another lobby passed the distance check (37 flat, 14 up). It is now dropped when it is
  more than `CAGE_BELOW` off in height or its loaded anchor isn't a barrier.
- Goblin: a stray armor stand under the nameplate was taken as King Yolkar's feet, logging him 2 blocks low. He is
  logged from the solid block under the nameplate, and the trip replans when his logged spot changes.
- Divan: the roof behind the emerald and gold keepers is in flat reach. Standing on it now counts as off his floor;
  the run walks down beside him, and keeper warp legs land on a block beside him instead of his own column.
- Divan: a treasure respawned on the chest just dug re-dug it before each side step moved. The on-the-way shortcut
  waits until the support block is outside the tried sides; a crosshair miss logs what's under it.
- Divan: taking tools out of storage stops as soon as the inventory has no free slot, instead of after clicks that
  moved nothing.
- Travel: hop spots far above the goal were dropped (`minFeet` used the goal's height). Now it is the lower of the
  goal and you, minus 20.
- Grabbers: Hypixel drops a `/gfs` sent on the heels of `/warp nucleus` with no reply. A silent `/gfs` is sent up to
  3 times before buying, and a failed buy still uses the item if it turned up in the inventory.
- Dry-run cases cover `helper.deposit` storing; the shift-click storing cases were dropped with it.

## 2026-10-27: Hop pricing off the game thread

### Fixed
- Travel stuttered on every hop between crystals. `nav.distances` ran on the game thread and waited for any walk
  search in flight (the whole-way check, nav's own replans), up to ~1s per pricing. Hops are now priced with
  `nav.distancesAsync` while still walking; older Polinex builds without it keep the old blocking call.
- Dry-run cases cover async pricing and an unavailable async answer.

## 2026-10-24: Adopt native Polinex script APIs

### Changed
- Bal and Divan loadout swaps use `helper.loadout` completion instead of manual `/loadout` menus and chat matching.
  Bal stops on a failed swap; Divan logs the failure and carries on.
- Grabbers and the Jungle Key / Divan Metal Detector setup use `inventory.moveToHotbar`, removing the `/av`
  workaround and its governor setting.
- Crystal walks and the Jungle skip use `player.predictStop`; Jungle reads the native ride, fishing hook and pet
  state. Run toggles use `restoreEnabled: false`, and setting dependencies combine with section visibility.
- Dry-run cases cover native swaps, loadout completion and failure, and a null stop prediction.

## 2026-10-22: Divan keepers are only handed to from their own floor

### Fixed
- The leg to the Keeper of Gold ended in the pit beside his ledge, 2 below his floor and 2.2 flat from him (18:44).
  Reach only counted flat distance, so the hand-in started from there: a wall took the crosshair and the server ignored
  all three `entity.interact` fallbacks, failing Divan twice. Reach now also needs your feet within 0.5 of his. From
  below, the run walks back up to him, and if the walk ends still below it etherwarps onto a full block beside him.
  A keeper warp leg also only counts as close enough once you're on his floor.
- Dry cases: `KEEPLEG=pit|pitwarp` in `locate_dry.js`.

## 2026-10-22: Bal is only fought from size 25, and his death teleport ends the fight

### Changed
- The fight only starts once Bal is size 25 or more (hp 625+, capped at his measured full size). A run that arrived
  as another player's kill shrank him 676 -> 625 -> 576, started shooting at 576, saw the next step as our kill and
  clicked the crystal three times for "You haven't earned this Crystal!" (18:03, 2026-10-22).
- Killed anywhere, he teleports onto his spawn block and shrinks there. A jump of 3+ blocks at 10+ b/s onto the spawn
  (within 2 blocks) is now read as his death: mid-fight it ends the fight at once (claim if we shot him, wait for the
  respawn if we didn't), before the fight it blocks a start until he grows again.
- Precursor: ground spots are priced by nav's real walk (`nav.distances`), not a straight line plus height, which
  picked the lower floor beside the slab; the early stop judges reach from where the coast would end.
- A box whose sample points read no barrier at all (far off, the client can read plain air) is an estimate, not a
  barrier search every second.
- Dry cases: `SNAP=fight|arrive` in `bal_dry.js` (default Bal now grows to 676), `ledge` and `farair` in `box_dry.js`.

## 2026-10-22: crystals are claimed from their barrier box, wherever you stand in reach of it

### Changed
- Every crystal sits in an 11x13x11 barrier box (Bal's cage is the Topaz one), and a left click on any of its
  barriers claims it (crystal_scan probe, 2026-10-22: Jungle, Precursor, Goblin and Divan all claimed that way). New
  shared `crystal.js` finds the box (structure scanner point + a measured offset, checked against the barriers,
  searched for when the check fails), plans where to stand from the blocks around it, and aims at the nearest
  barrier it can see from wherever the run actually stopped. The click only goes out with the crosshair on the box.
- Hard-coded claim spots and looks are gone: Precursor's robot + (-10, 2, 15) slab with yaw 44-47 / pitch -16..-7,
  Jungle's red + (-10.648, -9, -0.639) spot with yaw 164.1 / pitch -4, Goblin's seat offset with yaw 269.8 / pitch
  -26.8, Divan's 6-block ring with pitch -45..-35. Bal keeps its fight edge on the roof but picks the roof barrier.
- Walks to the crystal stop as soon as a barrier is within 3.5 blocks (no parking on an exact block).
- Jump claims only when the jump's peak is the only thing in reach (the look is set for the peak's eye, no turning
  mid-air); Goblin and Divan used to jump every time.
- Goblin and Divan etherwarp onto the box's roof when you carry an etherwarp item (a roof spot wins over a ground spot
  up to 20 blocks closer). Goblin plans an estimated roof spot while the den is unloaded and plans again once it
  loads, keeping a followed route when the new spot is within 12 blocks. Divan falls back to a ground spot when the
  planner won't warp onto the roof. Jungle and Precursor only walk.
- Divan's old crystal finder walked at most 6 barriers from the box's max corner, so its centre was ~2 blocks off.
- Dry cases: new `dev/box_dry.js` (box finding, spot planning, jumps, roof, walls, unloaded); `crystal_dry.js`,
  `goblin_dry.js` and `bal_dry.js` now have real barrier boxes.

## 2026-10-22: a planner that gives up on its first tick is asked again before walking

### Fixed
- Polinex's etherwarp planner can route a leg and drop it the same tick ("route keeps stalling, giving up on
  routing"). Divan's gold -> diamond keeper leg did that 4 of 5 times from 16:27, then walked 47 blocks out of the
  mines (24s, IT casts into walls, a failsafe pause once). Divan keeper and claim legs now ask once more, then warp
  via another keeper's floor, and only walk after that fails too.
- Crystal Placer slot warps and the loot-spot warp ask once more on a give-up under 1.5s (Amber, 16:22).
- Dry cases: `KEEPLEG=retry|via|walk` in `locate_dry.js`, `QUICKFAIL` / `LOOTFAIL` in `placer_dry.js`.

## 2026-10-22: Precursor crystal walk no longer waits out nav's 15s stall

### Fixed
- 4 of 136 Precursor runs spent ~15s on the 17-block slab walk (normally ~1.5s): nav parked ~0.5 from the slab and
  kept reporting "awaiting a path", which skipped the parked check. Standing still within 0.6 for 10 ticks now
  stops nav and claims even while it's awaiting a path, and logs nav's state when it does.
- The 15s slab-walk timeout now also fires while nav is awaiting a path (it never could before).
- New dry harness `dev/crystal_dry.js` (normal / stuck / far).

## 2026-10-22: item grabs stop waiting on nothing (user)

### Changed
- 16:02 Jungle Key grab sat 3s after `/gfs` with no reply before buying. Hypixel answers `/gfs` within ~0.25s
  ("Moved N ..." or "You have no ... in your Sacks!"), so a silent one now gives up after 1.2s.
- After `/gfs` or a buy the item is moved after 100-200ms (was 300-600), the swap fires 150-300ms after `/av`
  opens (was 400-700) and the menu closes 100-200ms after it (was 150-350). An item already carried keeps the
  300-600ms pause before the first `/av`, since that one follows `/warp nucleus` straight away.
- Polinex's own Bazaar Buyer still takes ~4.5s per buy; it has no delay setting scripts can reach.

## 2026-10-21: Bal stands on the cage edge closest to him (user)

### Changed
- The stand spot was always the +z edge row of the cage roof. Bal roams mid-fight (one 18:55 lobby: most fight
  ticks he was 13-20 blocks off the -x side), so arrows crossed the roof and the Topaz crystal on it ate some.
  The run now picks the roof edge closest to him (same random -5..5 along it), and moves to the edge he's gone off to
  once he's 3+ blocks further past it than ours for 1.5 s, then resumes the fight. The claim block follows the edge.
- The Wither Cloak doesn't start a cast while travelling (the slot swap would take the etherwarp item out of hand).
- Dry tests `ROAM=1` (shift to -x, claim from there) and `ROAM=diag` (no flip on the corner diagonal).

## 2026-10-21: the loop no longer ends on a tab list that still says Placed (user)

### Fixed
- 20:09:33 the 5/5 placement worked, but the crystal widget kept all five at "Placed" past the 15s loop wait (the
  store + sell took 14s), so at 20:09:48 the run ended "the tab list still shows every crystal placed, nothing left
  to run". By 20:11:14 it read "Not Found" again; at 20:05 it had reset at once.
- After our own placement the governor now reads "Placed" as missing until the widget shows it reset (logged as
  `TAB crystal widget reset Ns after placing`), so the next run starts straight away and no task is confirmed
  done off a stale "Placed".
- Dry test `staletab`.

### Known gaps
- Modules that read the tab list themselves (Bal's Topaz check, precursor, goblin) still see a stale "Placed".

## 2026-10-21: one storage checker for /ec pages and backpacks (user)

### Fixed
- Every `/ec` page and backpack has a navigation row on top: slots 0-8 are buttons with gaps, storage starts at 9.
  Store Items counted those gaps as free storage (every full `/ec` page read "free 2-4", 21:06-21:11), so each full page
  cost a failed shift-click and ~2s before it was called full. Now a full page is read as full the moment it opens.
- Sizes come from the title for every tier (Ender Chest 54, Small 18, Medium 27, Large 36, Greater 45, Jumbo 54),
  never from which slots hold items: a Greater Backpack logged as size 9 when empty and 45 when not (20:28).

### Added
- `storage_check.js` (identical in `governor/` and `mines_of_divan/`, the build refuses to run if they differ): reads the open storage
  as size, capacity, items, free slots, full and empty. Store Items and Divan's Tools From Storage both use it; the
  open log lines say `44/45 used, free 53`.
- Dry harness menus now have the navigation row; new test for a full page whose gaps aren't storage.

## 2026-10-21: Store Items skips full storages instead of clicking into them every run (user)

### Fixed
- 19:15-19:48 logs: every pass reopened full `/ec 2` and `/ec 3` and spent ~2s each shift-clicking stacks that
  never went in, then had to get through those before reaching `/ec 4`, the first one with room. The pages read as
  having free slots (free-looking slots that take nothing), so they were never remembered as full.
  Now the first stack sent at an "empty" slot that stays put marks the storage full: the rest of its items only try
  part stacks, and it's skipped for the rest of the macro run, like the Divan tool grabber's empty storages.
- A lone Helix Fossil (or any item that doesn't stack) in a full storage counted as a part stack to top up, so it was
  clicked twice and waited out. Only items seen stacked (count over 1) can be topped up now.
- Storage size comes from the title first: openItems skips empty slots, so an `/ec` page filled to slot 44 read as
  size 45 (19:48) and every shift-click went 9 slots off.
- The open log line lists the free slots (`free 45-53`), to see where the slots that take nothing are.
- Dry tests `fakefree` and `lonefossil`.

## 2026-10-21: item grabs send /av again, goblin run won't click the king without the egg in hand (user)

### Fixed
- 21:02:18 the Goblin Egg swap failed: `/av` went out ~0.1s after `/warp nucleus`, no menu opened and nothing came
  back in chat, and the grabber only ever sent it once (4s wait). The run then went to the king with the egg still in
  the inventory and right clicked him 17 times holding the Warped AOTE ("That is certainly not the meal I am
  looking for!") until the pause at 21:02:56.
- Goblin, Jungle and Precursor grabbers (identical copies): wait a beat before the first `/av` when the item is already
  carried, and send `/av` again after 2s with no menu, up to 3 sends.
- Goblin run: no egg in the hotbar (and no King's Scent) stops before the trip with "Goblin Egg isn't in the hotbar"
  instead of clicking the king with whatever is held; the governor's retry runs the grab again.
- Dry tests `lateav` (all three copies), `nomenu` now expects 3 sends, `GOBLIN_EGGINV`.

## 2026-10-21: Divan side step actually walks off the chest (user)

### Fixed
- 14:06: the run stood on the treasure chest at (600, 66, 537) and never clicked it. Each side step set `go`, and
  `go()`'s "chest in reach and sight" shortcut fired the next tick from on top, so it was back in `dig` before moving;
  2 "side steps" in ~80ms dropped the spot. The shortcut now waits until a side step is off the chest's column.
- `sideSteps` was never reset, so both revives of the dropped spot gave up instantly and the readings still pointing
  at it ran out the empty-read limit ("is the mines centre right?", the centre was fine). Reset per chest and on revive.
- Dry test `HUNT=overchest`: chest flush with the floor, run starts on top of it.

### Not yet tested in game
- Side step off a chest it lands on.

## 2026-10-21: Divan remembers each empty tool storage until Nuc Run restarts (user)

### Changed
- Tools From Storage used to skip storages only when the whole Tool Storages list came up empty, and kept that
  until the script reloaded. Now each storage that has no Scavenged tool left when it's closed (none there, or the
  last one just taken) is skipped for the rest of the macro run. Starting Nuc Run again checks them all again; a
  resume after a pause or failsafe doesn't. Standalone Mines of Divan keeps them until the script reloads.

## 2026-10-21: Store items between runs, one timer with auto sell (user)

### Added
- **Store Items** and **Storage Items** (Nuc Run section). Junk and save items are shift-clicked into their
  ender chest pages and backpacks between runs, before the sell. Called storage, not stash: Stash is SkyBlock's own.
- The storage menu (the **Storage Items** "Edit" chip or `/nucstorage`) is a table, not a text field. **Junk Storages** and **Save Storages** are ordered lists of `/ec` pages and `/bp` slots (Ender Chest /
  Backpack picker plus a stepper, scroll over it to step; a new one starts one past the last). The first takes items
  until it's full, then the next. Every item is marked **Junk**, **Save** or **Ignore**: a collapsible **Nucleus
  Loot** section with every loot item no sack takes (flawless jasper and ruby left out, and Treasurite, which the
  mining sack takes; all Ignore to start) and **Custom Items** for typed names or skyblock ids. "Enchanted Book"
  matches every book. The header warns when items are marked for a list with no storage.
- What doesn't fit anywhere in its list stays in the inventory and the full storages are said in chat; a page or
  backpack that never opens is skipped.

### Fixed (first in-game runs)
- Flawless gemstones were never stored: their names start with the gem's symbol (`⸕ Flawless Amber Gemstone`) and
  the id is `FLAWLESS_AMBER_GEM`, so neither matched. Leading symbols are ignored when matching now.
- Full storages took ~1.5 s per item (two shift-clicks, 0.7 s each to see nothing moved; 16 s for a pass over two full
  ender chests). The menu is read first: with no empty slot and no part stack of that item, nothing is clicked.
  A storage left with no empty slot isn't opened again until the macro starts over.

### Changed
- **Sell Every N Runs** is now **Sell / Store Every N Runs** (1-20) with an **Auto Sell** switch next to Store Items:
  one count for both. The old slider value isn't carried over: switch Auto Sell on and set the slider again.

### Not yet tested in game
- Storing itself: storage menus while the macro runs, the backpack size from its title.
- How the menu opens. A `ButtonSetting` never opened it and every section's settings showed at once; without
  visibleWhen it opened but showed in every section, and late (it waited 50 ms). A toggle opened it but looked off
  (user). Now one MultiBool chip ("Edit") with the section's visibleWhen: any click opens the menu at once, clears the
  chip, and tries once more 50 ms later only if the menu didn't come up. Unverified in game.

## 2026-10-21: Auto sell every N runs instead of every run (user)

### Changed
- **Sell After Each Run** is now **Sell Every N Runs** (slider 0-20, 0 = never). After every Nth run's loot pickup
  the governor hands over to Polinex's Auto Sell, the runs in between go straight to the next module. The count
  starts over when the macro starts. The old on/off value isn't carried over: set the slider again.

## 2026-10-21: Sell after each run, etherwarp to the loot, next run straight from the loot spot (user)

### Added
- **Sell After Each Run** (Nuc Run section, off by default): after the loot pickup the governor raises the trigger of
  Polinex's built-in `autoSell` helper (`mac.addHelper`), waits while the macro is in its HELPER state, then starts
  the next run. The helper isn't treated as a failsafe pause, and leaving the hollows while it runs doesn't end the
  run. A helper that doesn't start within 5 s is given up on.

### Changed
- The placer etherwarps onto the loot spot instead of walking (walks without an etherwarp item or when the warp
  fails or times out).
- The first leg of the next run always starts from the loot spot, never through `/warp nucleus` (it only moved you
  25 blocks). Only while you're still within 40 of the nucleus: if auto sell took you elsewhere, it plans as usual.

### Not yet tested in game
- That `mac.currentState()` reads HELPER while Auto Sell runs, and that `onHelperEnd` fires for a native helper.
- The etherwarp landing on the loot spot's floor (513, 105, 551).

## 2026-10-21: Goblin back to right clicking the king (user)

### Fixed
- The left click from the last change got no answer in game (user). Worse, the "never a player" check skipped the
  king himself: his clickable body is a fake player with a random name ("29m0luqk43", 14:01, 12 misses in a row).
  Both are reverted: right click, `entity.interact` when the crosshair won't land, any entity at his feet counts.
- Every give click and every miss now logs what the crosshair was on (id, name, player or not), so a real player
  standing on him shows up in the trace next time.

## 2026-10-21: Goblin hands the egg over with a left click, never through a player (user)

### Fixed
- 08:37: 36 clicks on King Yolkar got no reply at all (not even "Bring me a Goblin Egg"); a player was standing on
  him. `crosshairOnKing` counted any entity within 1.5 of his feet as him, so every click went into that player.
  Nearby entities still count (his body is often unnamed under the nameplate), players never do.
- The give is a left click now (user), like the Precursor robot. `entity.interact` was a right click, so a
  crosshair that won't land on him re-aims instead and logs what it was on.

### Not yet tested in game
- Left click on the king.

## 2026-10-21: Divan never clicks a chest blind, steps off a chest it stands over (user)

### Fixed
- "6 readings matched none of the known treasure spots" with the chest right there (13:34 and 08:08): the walk
  ended on top of a floor-level chest (feet y 70 over a chest at y 69, eye 2.26 above it). Every click went out on
  the 400 ms "rotation settled" fallback with the crosshair on nothing and got no reply; the step-in then shrank the
  reach below the 2.2 vertical gap, so the chest read "out of reach" until the spot was dropped twice and the run
  stopped. In the logs all 770 answered chest clicks had the crosshair on the chest and none of the 44 without did.
- Clicks now only go out with the crosshair on the chest. Settled twice with it elsewhere, or with the eye within
  1 block (flat) of the chest, the run re-plans a stand spot at least 2 blocks out (flat) with a clear look and
  walks there; the arrival check no longer counts you as there while still over the chest. After 2 side steps the
  spot is dropped as before. Off-target aims log the look and what the crosshair was on.

### Not yet tested in game
- The side step itself (no Divan hunt harness yet).


## 2026-10-21: Divan loadout swap, Bal timed by when he can be fought

### Added
- **Divan Loadout Swap** / **Divan Loadout** / **Divan Return Loadout** (Mines of Divan section, off): swap to a
  loadout (e.g. Mole pet: +25% Scavenged items) before the first treasure hunt and back after the Jade claim. Loadouts
  include the pet (SkyHanni's loadout menu reads a pet slot). A failed swap warns and carries on.

### Changed
- Bal's `/loadout` swap moved into a shared `loadout.js` (identical in `bal_starter/` and `mines_of_divan/`, in the
  build's shared list). Same clicks, waits and log lines; Bal's loadout scenarios pass unchanged.
- Bal goes first when he'll be **fightable** (respawn + growth) by the time we get there (leg + 5 s), not when his
  respawn shake is: the old rule arrived at the shake and stood through his ~25 s growth. Still first whenever he's up.
  At his ledge, staying vs leaving keeps the respawn rule. Harness: `baldormant` 457.9 s → 420.8 s, the other bal
  scenarios unchanged; `baldead` now fits Precursor in before him.

### Not yet tested in game
- Both changes.

## 2026-10-21: Divan Etherwarp Hunt setting

### Added
- **Etherwarp Hunt** (Mines of Divan section, off by default): a treasure more than 10 blocks away or 3+ blocks
  up/down goes by one direct etherwarp onto a full-block stand spot beside it that `etherwarp.canReach` says is in
  sight, instead of walking there. It is checked before the walk pricing, so a warp also skips that `nav.distances`
  freeze. No such spot walks as before; probes, repositions and climbs always walk. Stand spots keep to the area's
  floor (`minFeetY`) like walked ones. Harness: `locate_dry.js divan` with `HUNT=plain EWHUNT=1` (hunt 4.2 s walking,
  0.6 s with the fake warp).

### Not yet tested in game
- The whole setting.

## 2026-10-21: Claims are confirmed, refused clicks are retried, and failures stop ending the session

### Fixed
- A module that clicked the crystal with no claim line (`no claim message seen`) ended ok and the governor counted the
  crystal, so the placer stopped at 4/5. The governor now confirms every claim that doesn't prove itself: the
  `✦ CRYSTAL FOUND` box naming the crystal, or the tab widget showing it found/placed, within 8 s (`CONFIRM` lines).
  Otherwise it is a retryable failure. With no crystal widget in the tab list it is counted, as before.
- Precursor: `That's not one of the components I need!` (the robot refusing what you hold) matched the hand-in regex
  and the run walked off to a crystal it hadn't earned. Only the cut-off `compon-` line, `This will work just fine` or
  `opened its storage compartment` count now.
- `player.leftClick()`/`rightClick()` return false when no click went out (right after a hotbar swap or another
  click), and that was ignored: the try was counted and its 1.5-2.5 s reply wait started on a click that never happened. Every click site (jungle key + skip + claim, precursor, goblin, divan keepers,
  chests and claim, bal claim, placer) now retries next tick instead. The skip no longer logs a refused click as
  "nothing sent" (that switched ride clicks to `legitRightClick()` for no reason).
- `HOPELESS` matched every reason with "structure scanner" in it, so a travel stall (`couldn't get to the structure
  scanner's King Yolkar: stopped getting closer`) skipped the crystal on its first try. Only "hasn't found" / "turn on"
  are hopeless now. Early stops (`finishEarly`, Bal's `stopEarly`) report their reason to the governor instead of
  "stopped without a result"; divan's never ended its stats at all.
- The forced warp after the last crystal leaked into the next loop's first leg (placer branch returned before it was
  cleared). Cleared in `placed()`.
- One tick of the area reading something other than the Hollows (tab rebuild) ended the run: 3 s grace now.
- A task that keeps killing you was retried forever: 3 deaths in one task skip it.
- Goblin: a run with no egg but King's Scent still on (tab footer's Active Effects, or the Active Effects tab widget;
  e.g. a retry after the hand-in) refused to start and the crystal was skipped. `This egg will help me stomach my pain.` counts as the stench line too.
- Goblin: a den placed from the scanner estimate kept its claim spot after the cauldron scan replaced it (queen point
  flipping 6 blocks); the den trip re-reads it once a second and follows the scanned spot.
- Jungle: `You have already obtained/placed this Crystal` ends the claim as done (bal already did this).
- Divan: one reading that matches no known spot no longer wipes the candidates (kept for up to 2 in a row).
- Shared travel: `etherwarp.findPathAsync` returns `unavailable` both when there's no async planner and when the
  route's data isn't ready yet or the script has too many queries running (its `error()` text says which). Every `unavailable` used to switch straight to the planner on data that wasn't there, and each planner
  give-up counted toward the 4 that end a trip. "Not ready" / the query cap now retries in 2 s while walking on.
- Precursor and Goblin only take the straight W walk to the claim spot when there's floor under the whole line
  (`world.canWalkBetween` ignores height: a straight walk once slid off a step and fell 8 blocks).

### Changed
- Retries only `/warp nucleus` when the failure was more than 60 blocks from the area; a failure at the area retries
  from there. A warp started within 6 blocks of the nucleus is skipped (and no longer teaches a 1 s warp time).
- `/warp nucleus`: `You haven't unlocked this fast travel destination!` switches every leg to walking for the session;
  a refused warp (`Couldn't warp you`, combat) waits 2 s and retries; no `Warping...` within 3 s resends it (a command sent
  right after another can be dropped silently).
- Grabbers buy as soon as `You have no X in your Sacks!` arrives instead of waiting out the 3 s `/gfs` window.
- Bal: the kill line (`looks weak and tired` / `retreats into the lava`, player chat ignored) ends the fight once we
  have shot; his shrink comes only after he walks back to his spawn.
- Divan: chest reach 4.3 (was 3.5), chest click gap 250-350 ms (was 600-800).
- The governor's per-tick tab reads use the 1 s cache.

### Not yet tested in game
- The whole change. Harness: 119/119.
## 2026-10-21: Bal goes back to the ledge when knocked off it (user)

### Fixed
- Knocked off the ledge into the lava mid-fight, the run kept aiming and shooting from there. Every tick of the steps
  that need the ledge (fightLoadout, wait, grow, fight, claim) now checks for lava at your feet, more than 1.5 below
  the ledge, or more than 3 blocks off it; any of those lets go of right click, travels back to the ledge and picks
  up where it was (a fight starts over from wait, a claim carries on). More than 4 falls in one run fails it.
  Harness: `LAVA=1 node dev/bal_dry.js bal_starter`.

### Not yet tested in game
- Getting out of the lava (shared travel, etherwarp from where you landed).

## 2026-10-21: Bal claim only counts when it lands, travel retries the planner when stuck (user)

### Fixed
- Bal "claimed" with no claim: three clicks at 19:51 all went out with the crosshair on nothing (still turning
  onto the roof block), got no reply, and the run ended ok ("no claim message seen"), so the governor marked Bal done.
  Every claim in the log that had a reply was a click on the block. The run now waits (up to 3 s, re-aiming) for the
  crosshair to be on the claim block before clicking. With no reply after the clicks it asks the tab list: Topaz
  found or placed is done; still not found gets another round of 3 clicks, then the run fails (claim retry, then the
  governor's).
- Precursor, Goblin and the Jungle skip ended ok the same way after unanswered clicks; they now check the tab list
  too (`crystalStillNeeded`) and fail when it still says Not Found.
- Bal's own Topaz check read "Topaz: ✖ Not Placed" as missing (the ✖) and matched commission lines; it goes by the
  words and the crystal's own entry now.
- Travel sat 30.6 blocks from Bal's ledge for 20 s: the etherwarp planner had failed at 43 out, which holds the next
  try until 20 blocks closer, and with no walkable hop it could never get closer. With no hop and a rescan already
  empty, the planner now gets another try from where you are (it reached the ledge in 3 s on the retry). All six
  `travel.js` copies.

### Not yet tested in game
- All of it.

## 2026-10-21: Bal isn't called dead on one size step, fires as soon as he's up, governor stops say why (user)

### Fixed
- Bal was read as dead while alive and fightable: on the way in his hp went 529 -> 484 in 0.26 s (a hit from
  someone else), the run called that a shrink, told the governor he'd died, and the governor left him for later. A
  death shrinks him one size every ~1 s, so it now takes two size drops in a row at that pace (`PHASE down a size
  ... not called dead` for a lone one). In the fight, a whole size down is only a death after a second, lower step
  (0.4 s+ later) or the same size held 2.5 s; a rise or a fractional hp (he's taking damage) calls it off.
- 1.5-4 s with no arrows once he was up: the first shot waited up to 5 s for the creeper veil. It no longer waits;
  right click is only let go for the cast itself.
- When the governor switches a module off on purpose (Bal left for later, a pause, the run ending), the module's
  "stopped: toggled off" in chat and the log now reads "set aside by Nuc Run: <why>" in yellow.

### Not yet tested in game
- All three. Harness: `HIT=1 node dev/bal_dry.js bal_starter` (alive, knocked down a size on the way in).

## 2026-10-21: Bal casts the Wither Cloak the way the item works (user)

### Fixed
- The creeper veil never came on: `player.useItem` swaps to the sword, uses it and swaps back in one tick, and three
  uses got no sign of the veil (the run gave up and fought without it). The run now holds the sword for ~120 ms,
  right clicks, and swaps back to the bow (fire is let go and `holdBow` leaves the slot alone meanwhile).
- The veil lasts 10 s at most with a 10 s cooldown from switching it on, so it's cast again every ~10.4 s for the
  whole fight instead of only when an "off" line shows.
- "On" is read from chat, the action bar, or the veil's six charged creepers around you; whichever shows is saved
  (`veilSign`). Once a sign is known, a silent click counts as failed and is clicked again (3 times); with no sign
  ever seen it's taken as on and recast on the same cycle.
- Not switched off at the end anymore: it runs out within 10 s, and a toggle when it's already out would switch it
  back on.

### Not yet tested in game
- All of it. Check the `CLOAK` lines: which sign showed, and that hits on Bal land faster with it on.

## 2026-10-21: Pete near King Yolkar no longer reads as a lobby change (user)

### Fixed
- Going to King Yolkar kept ending runs with "lobby changed": the scanner has more than one structure named "Pete" in a
  lobby, and `lobbyChanged()` compared them as one, so it logged "Pete moved 153 blocks" (7 times in one session, same
  lobby). Every point seen under a name is now kept; a name only counts as moved when none of its points is near any
  it had before, and it takes **two** names moving to call a new lobby (a lone one logs "same lobby" once). A
  `worldLoad` while in the Hollows also counts as a new lobby (`/warp nucleus` doesn't reload the world). The grotto
  skip is folded into this. Harness: `governor_dry.js lobby`.

### Not yet tested in game
- The whole change.

## 2026-10-21: A second fairy grotto no longer reads as a lobby change

### Fixed
- `lobbyChanged()` keys structures by name one at a time, so a lobby holding two fairy grottos (the second 531 blocks
  from the first) looked like the same structure turning up far away: the run stopped with "lobby changed" mid-run.
  Grottos are skipped like Bal (his point drifts with him).

## 2026-10-21: Jungle walks a range around the temple, no teleports in it (user)

### Fixed
- Inside the temple the "walk only" trip kept teleporting: `nav.walkTo` plans with Polinex's Pathfinding Engine, which
  blends in Instant Transmission. Each AOTE click threw the run ~11 blocks back east out of the temple, the tablist
  said "out", the planner came back, its warp was refused, and the run walked in again: ~80 s of that in one run.
- Refused warps are about where they land: warps out of the temple went through, every warp aiming inside was
  refused. The planner routed all the way to the guardian, so its last warps always landed inside; the first refusal
  then left the whole trip walking (89 blocks at 06:09, the very first warp refused).

### Changed
- The trip to the guardian has a no-warp range: the temple's box from the guardian origin (fitted to 10 lobbies' entry
  lines and refusals) plus 6 blocks. Outside it, the normal blend; warps toward the guardian aim for a floor 3-14
  blocks outside the range edge (or none if that saves under 15 blocks of walking), then it walks on.
- Inside the range: a route planned with `allowEtherwarp: false` followed with `nav.followPath`, every item use the
  trip sends dropped (`[JTS] TRAVEL dropped N item use(s)`), and a teleport item in hand swapped for an empty or
  harmless slot (switched back if we leave the range).
- The trip to the temple before the guardians are logged keeps the entry-line switch (no origin to measure from).
- Shared travel (`noWarpZone`, every copy): with the hop-pricing change, inside the range the plain whole-way check
  goes first and pricing waits for it as before; a blended miss outside doesn't stop that wait.

## 2026-10-21: Travel only prices hops when it needs them (user)

### Changed
- Hop pricing (`nav.distances`) blocks the game: 119 pricings in one session froze it 21 s in total (median 143 ms,
  up to 971 ms), including the 0.3-0.9 s hitch at the start of every trip from the nucleus. It's only done now when
  the hops will actually be used:
  - beyond 60 blocks the whole-way check (`nav.findPathAsync`) is asked first and pricing waits up to 1 s for it; a
    route found means no pricing at all. Once a check of the trip comes back empty, pricing stops waiting.
  - within 60 blocks the straight walk is tried first (it already was) and hops are only scanned and priced if it fails.
- Hop choices and the cost cap are unchanged. A whole walk nav won't start now counts as failed from that spot, so it
  isn't asked again every tick.

## 2026-10-21: Per-tick trace off by default in the bundle (user)

### Changed
- New **Detailed Trace** setting on the Nuc Run page (off by default). With it off, the tracers skip their per-tick
  `T`, `BLOCKS` and `ENTITIES` lines and Jungle's `SEND`/`RECV` packet lines: those were most of `latest.log` (9.7 MB
  in 6 h) and garbage the game had to collect. Run events (`TRAVEL`, `WARN`, `CHAT`, `SETBACK`, `DETECTOR`,
  `SUMMARY`, ...) are always logged. Standalone module folders keep the full trace.

## 2026-10-21: Bal wither cloak before the first arrow (friend's report)

### Fixed
- The cloak was only used after Bal died. Any retry (no reply to the first use, a cooldown line, or the veil
  running out) needs right click up for 150 ms, but the fight held it again every tick, so the retry waited until the
  kill released it. It then switched the veil on during the claim.
- The fight now keeps right click up while a cloak use is due. Nothing is used after he dies.

### Changed
- The veil goes on from the ledge (wait/grow), before Bal is up. Switching it on is free (10 s cooldown). The first
  arrow waits for it, 5 s at most once he's up.
- A veil that drops mid-fight is used again once 10 s have passed since it came on. A cooldown reply waits out its
  seconds and doesn't count toward the 3 tries.
- Dry tests 96/96: cloak on before the first arrow, cooldown reply, veil dropping mid-fight and coming back during
  the fight, no use after the kill.

### Not yet tested in game
-  The cooldown line's wording. Neither the user nor the friend has logged one. `CLOAK on cooldown` lines show it.


## 2026-10-21: Bal timing read off his hp (friend's log, user)

### Fixed
- The governor's 15 s dormant cutoff left a Bal that was growing in: two runs (a friend's and the user's) reached the
  ledge as he respawned, watched his hp climb 1 -> 256/289 for 15 s, logged a fake kill and warped off ~10 s before
  he was fightable. The fake kill also pushed the respawn timer late, so later passes missed him too.

### Changed
- Bal's run reads his phase off his hp on the spawn block and signals it (`runstat.js` `signal()`, new in every copy):
  growing (full at size left × step time; the run is in a new `grow` step), shrinking (someone killed him: kill time
  from sizes lost) or dormant on arrival (died between a respawn ago and ~25 s ago; the middle is used unless a known kill fits). Step time and full size are measured.
- The governor replans on every reading instead of waiting 15 s, comparing staying with leaving the way its next plan
  would (the first version left and then planned Bal first again from the nucleus): growing stays, a dead or dormant
  Bal is pushed back by his fightable time when leaving is quicker. The 15 s rule only remains for no reading at all.
- The Bal timer takes these readings, learns the respawn delay (kill to growth start) and growth time, and shows
  `Bal grown in Ns` while he grows. The shake line sets his grown time too.
- The fight starts the moment he reaches his full size (676 unless a fight showed otherwise) instead of 2 s after,
  including when he's already full on his spawn block as we arrive.
- Checkers to skip waiting (user, 05:04 log: arrived at hp 25, he shrank to dormant in 3 s, the run sat 68 s): his
  cube is tracked from travel and the loadout swap, not just the ledge, and the governor acts on readings during
  travel (turning around before the ledge). 0.1 is dormant, hp 1 is a step he passes both ways (not called dormant),
  0.1 -> 1 is the growth start. Step time is only learned between two observed steps.
- Dry tests 94/94: bal dormant/grow/full-size/shrink/size-1/full-on-arrival readings, governor growing stays,
  shrinking pushed back at once (also from travel), dormant stays when leaving costs as much.

## 2026-10-21: Precursor hands the apparatus over with a left click (user)

### Changed
- The give step left clicks Professor Robot instead of right clicking. The `entity.interact` fallback is gone (it's a
  right click): a crosshair that won't land on him re-aims and counts as a try.

## 2026-10-21: Jungle trips warp until the temple, walk inside (user)

### Changed
- The trips to the temple and to the Door Guardian walked the whole way, even from the nucleus. They now use the
  full planner (walk + etherwarp + IT) until the `You are entering the jungle temple` line, then walk only. A
  refused warp (`You cannot use this item here!`) keeps that trip walking too, which covers starting inside. The
  tablist speed rising again after its temple drop, or a lobby change, lets them warp again. No distance checks: the
  first in-game try counted "60+ from the scanner point" as out the moment it entered (that point is at the temple's
  edge) and kept warping inside. Green, orange and the skip are unchanged.
- Shared travel takes `noEtherwarp` as a function too; turning on mid-trip drops the planner and walks from there.
## 2026-10-21: Precursor works on a fresh install (user)

### Fixed
- The crystal slab offset from the robot (-10, 2, 15) is built in. It used to be measured only in one lobby
  (648 114 764) or set with the removed Crystal Spot At My Feet button, so anyone without the saved value got
  "crystal spot not measured" on every run.

## 2026-10-21: Divan wandered off after a missed chest (user)

### Fixed
- A treasure spot dropped mid-search (clicks with no reply, nav idle on the way, chest out of reach) stayed dropped,
  so every later reading near the real chest matched nothing and the hunt repositioned at random until it gave up
  ("6 readings matched none"). A reading that still points at a dropped spot now brings it back with fresh chest
  counters, up to 2 more goes per search.

## 2026-10-21: travel freeze sent to limbo (user)

### Fixed
- Hop pricing (`nav.distances`) sometimes gives nothing mid-walk. All scanned spots then went out unpriced, and the
  first was a goal ring spot 115 blocks out with no walking route: the synchronous `walkTo` froze the game ~17s and
  Hypixel sent the player to limbo ("Out of sync"). Unpriced, only spots within 60 blocks are walked; further ones
  go to the off-thread warp check.

## 2026-10-21: Precursor stuck on the slab, unplaced Sapphire (user)

### Fixed
- The walk to the crystal slab counts as arrived once nav has parked within 0.6 of the stand point. Nav can go idle
  there without reporting finished; the run stood 13s at 0.41 and timed out.
- "You haven't placed the Sapphire Crystal yet!" / "Go to the Crystal Nucleus to place it!" after a click on the
  robot ends the run as done (crystal already claimed), instead of three refused clicks and a retry. The tab list
  can still say the crystal is missing right after a claim, so the governor may send the run back to the robot.

## 2026-10-21: item grabbers for Precursor, Goblin and Jungle (user)

### Added
- **Precursor / Goblin / Jungle Grabber** (off by default), each in its own section with an Amount (1-10) and a
  hotbar Slot (1-9). Before the run moves, at the nucleus: `/gfs <id> <amount>`; only when nothing comes out of the
  sacks does it insta-buy the amount from the bazaar (capped at 1.5x the bazaar price). Nothing is fetched while one
  is already carried. Items match by exact id, so a coloured Goblin Egg never counts as a Goblin Egg. The time is
  logged as the `fetch` step, kept out of the travel speed like Divan's tools.
- **Grab Menu Command** (main section, default `av`): the scripting API can't open the player inventory, so the
  grabbed item is swapped into its hotbar slot inside this menu (anything that shows your inventory, e.g. `et`).
  The etherwarp item's slot is never swapped out.
- A run that stops before it starts (no item, structure not found) now ends its stats with the reason, instead of
  the governor reporting it stopped without a result.

## 2026-10-20: Nuc Run always loops, no Show in main GUI attempt (user)

### Removed
- The load-time attempt to turn on the macro's **Show in main GUI**: Polinex refused it on every load, and Nuc Run
  is in the macro list without it (the switch only adds a second card under Scripts).
- **Loop**, the Nuc Run macro's setting to stop after one run. After placing all five it always starts the next run
  in the same lobby; stop the macro to end it. The `[GOV] LOOP` line now lists what the run did.

## 2026-10-20: sub-settings only show in their own section (user)

### Fixed
- Tool Storages showed in every section of the Nuc Run macro page while Tools From Storage was on (Fight / Return
  Loadout the same with Loadout Swap): a setting's `dependsOn` overrides the section's `visibleWhen`. Modules now
  pass `shownWith: [[setting, controller]]` in `module.create`; the governor folds it into the section check, and
  a standalone module (not `handle.internal`) still calls `dependsOn` itself.

## 2026-10-20: Nuc Run shows one card under Scripts (user)

### Changed
- The areas' modules (Jungle Temple Waypoints/Run, Precursor, Goblin Holdout, Mines of Divan, Bal Starter and
  Watcher, Crystal Placer) are no longer Polinex modules in the bundle: the mount shim gives each an internal toggle
  that the governor flips, so Scripts only lists **Nuc Run Watchers** (the gate, which Polinex needs to run the
  script's hooks). Their settings were already on the macro page. Standalone module folders are unchanged.
- Nuc Run Watchers lost its Start / Stop button; start from the macro or the Toggle Nuc Run keybind.

## 2026-10-20: Crystal Placer has no settings (user)

### Removed
- **Click Uncollected**, the placer's only setting (a test switch that also clicked crystals not collected yet), and
  the code behind it. The Section dropdown no longer lists Crystal Placer.

## 2026-10-20: Divan takes the Scavenged tools out of storage instead of hunting them (user)

### Added
- Mines of Divan: **Tools From Storage** (off by default) and **Tool Storages** (`ec 5, ec 6, bp 1`), in the Mines
  of Divan section of the Nuc Run macro. With it on, the run's first step (`fetch`) opens each storage in order and
  shift-clicks out every tool still missing before moving on, the Divan Tool Stash in reverse. Whatever no storage
  had is metal-detected as before. Storages that held none of them aren't opened again on later runs until the
  setting changes or the script reloads.
- `storage.js`, a shared file (in `SHARED` for the nuc_run build) so the jungle key and apparatus can reuse it.
- Governor: a `fetch` step is kept out of the leg's travel time (it's added to the module's work time), so it
  doesn't drag the learned travel speed down.
- Dry runs: `storage_dry.js` (5 scenarios), Divan fetch/empty runs in `locate_dry.js`, a governor `divanfetch` case.

## 2026-10-20: Nuc Run macro under Crystal Hollows, every setting on the macro page (user)

### Changed
- The Nuc Run macro moved from its own "Nuc Run" subcategory to "Crystal Hollows" (the macros tab). The Islands view
  still lists it under Anywhere: Polinex has no island setting for script macros. A probe macro with each of island,
  islands, location, locations, area, world, requiredLocation and category set to Crystal Hollows was accepted
  silently and still listed under Anywhere (2026-10-20). Foldable toggle headers were tried in place of the
  dropdown and dropped; the dropdown read cleaner.
- Every setting moved onto the macro's own settings page (it only had "Show in main GUI"), with a **Section** dropdown:
  Nuc Run (Loop, HUD Panel), Jungle Temple, Goblin Holdout, Bal, Crystal Placer. The bundled module cards have no
  settings now; values reset to their defaults once. Start / Stop stays on Nuc Run Watchers.
- Bal Starter reads its settings from the setting handles instead of `mod.setting(name)`, so they work wherever
  they're attached.

## 2026-10-20: travel only keeps 25 blocks clear of the Goblin Queen's crystal, not the whole den (user)

### Changed
- Shared travel (every module): the keep-out circle is now 25 blocks around the scanner's "Goblin Queen" point (her
  throne, ~3 blocks from the crystal), down from 40. The rest of the den can be walked and warped through.
- The sidebar saying "Goblin Queen's Den" no longer stops the walk and replans while the scanner has the queen point;
  it's only the fallback (remember the spot, replan) when the scanner hasn't found her yet.
- travel dry run (queen): passes the queen at 26.1 blocks, inside the den's sidebar range, without a replan.

## 2026-10-20: Nuc Run HUD panel redesigned (user)

### Changed
- The panel sized itself to a fixed 230 wide, so at the HUD's scale "found already" was cut to "found alr..." and the
  average row's two halves drew over each other. Every column is now measured each frame and the panel grows to fit.
- New layout: run number and clock in the header, a per-crystal progress bar, crystal dots in their colours, the
  running area highlighted with its step, and Bal / ETA / AVG as three cells (Bal's respawn as a filling bar), with
  best, runs per hour and run count on a footer line. The background is near opaque so HUDs under it don't show through.

## 2026-10-20: Divan stands beside chests below the floor guess, never on them (user)

### Fixed
- 04:26: the floor guess (centre - 21 = 70) was above the treasure chest at y 69, so every spot level with it, the
  only ones with a clear line to it, was thrown out. It stood on a ledge 4.5 blocks off, couldn't reach the chest,
  stepped down to 69.8, took that for "below the floor" and went back to the same ledge, five times. A treasure chest
  only spawns inside the mines, so a seen chest now lowers the floor to its y (unless that y was proven outside), and
  if that happens while approaching, the stand spot is picked again.
- Chests aren't stand spots any more: after a climb back in, the run picked the top of the treasure chest and four
  etherwarps onto it timed out without moving.

## 2026-10-20: Crystal Placer no longer trusts the tab list's "Not Found" (user)

### Fixed
- 03:54: the placer skipped Jade as not collected and the run stopped at 4/5. Divan had claimed Jade in the same tick
  the placer started, and the tab widget still said `Jade: ✖ Not Found`. Only `✔ Placed` skips a slot now; unfound
  slots are caught by their label up close, as before.

## 2026-10-20: Nuc Run HUD panel (user)

### Added
- **HUD Panel** (Nuc Run Watchers, on by default): a draggable panel while the macro runs with every area's state
  and time, the current step, Bal's timer, the plan's ETA, and after a full run the average, best and runs per hour
  (session, or all time from `gov.runStats`). It replaces the orange status line at the top of the screen.
- `RUN` log line with each run's time. Runs that started with crystals already found aren't counted in the averages.

### Changed
- The macro card's line is shorter: task, step, how many left, Bal, run number.

## 2026-10-20: Crystal Placer reads the tab list (user)

### Changed
- Before travelling, the placer reads the tab list's crystal widget: `Sapphire: ✔ Placed` counts as already placed
  and `✖ Not Found` as not collected yet (Click Uncollected still clicks those), so neither gets an etherwarp or a
  click. Before, it only found out up close from the slot's label or the click's reply.

## 2026-10-20: tab list "Not Placed" counts as found (user)

### Fixed
- The crystal widget says `Sapphire: ✖ Not Placed` for a crystal you found but haven't placed. The ✖ made the
  governor read it as missing, so it would have run that area again. "Not Placed" is now found (skipped), and only
  `<Crystal>:` lines count, so a commission naming a gemstone can't change a crystal's state.

## 2026-10-20: every leg after a module goes through /warp nucleus (user)

### Changed
- The governor warps to the nucleus after every module (`ALWAYS_NUC` in governor/governor.js), and when it leaves
  a dormant Bal. Only the first leg, from where you start the macro, still picks direct or nucleus. In the 03:31 run
  it priced Goblin direct from Precursor at ~13.3 s (straight line); Precursor City isn't fully enclosed but walking
  out is a maze, and 60 s later it was still 326 blocks from the king. Issue #16 tracks bringing direct legs back
  once the mining pathfinder is in.

## 2026-10-20: Nuc Run keybind and tidier settings (user)

### Added
- **Toggle Nuc Run** keybind (Polinex keybinds list, unbound until you set it) starts or stops the Nuc Run macro, like
  the Start / Stop button. Ignored while a menu or chat is open.

### Changed
- Every module nuc_run/ makes (the gate, the waypoints and the runs) sits under one **Nuc Run** header in QOL instead
  of 13 loose cards; the macro is under a Nuc Run subcategory too.
- Shorter setting descriptions on Nuc Run Watchers, Bal Starter, Jungle Temple Run and Crystal Placer; the button is
  just **Start / Stop**. Setting names are unchanged, so saved values carry over.
- Bal Starter: Fight Loadout and Return Loadout only show while Loadout Swap is on.

## 2026-10-20: Bal waits as long as it takes while Topaz is needed (user)

### Changed
- Bal: the 180 s "Bal's nametag never showed" limit on waiting only applies once the tab list says Topaz is found or
  placed. While it's still needed (or the tab list doesn't show it) the wait has no limit, and logs once when it
  passes 180 s. The 03:12 run had stopped on that limit.

## 2026-10-20: travel keeps out of the Goblin Queen's Den; Goblin etherwarps the end of the den trip (user)

### Changed
- Shared travel (every module): trips not going there keep out of the Goblin Queen's Den, a 40-block circle around
  the scanner's "Goblin Queen" point (her throne; the sidebar showed the den from 35 blocks off it). Hop spots inside
  it, or whose line crosses it, are dropped; spots past its edge on either side are added; a whole-way walking route
  with a node in it is turned down. If the sidebar still says "Goblin Queen's Den" mid-trip, the walk stops and
  replans, and the spot is remembered for the rest of the script run. The 02:21 and 02:37 king trips walked through it
  and one stalled at (400, 124, 571).
- Goblin's trip to the crystal is the one allowed in (it's in the den).
- Goblin: the planned den route is only walked until 60 blocks from the claim spot; the shared travel etherwarps the
  rest, like the other scripts' endings.

## 2026-10-20: every saved spot survives a script reload (user)

### Changed
- Reload persistence is permanent now (it was marked TEMPORARY): Jungle's origin, Precursor's robot spot, Goblin's
  king and Divan's centre were already saved; Goblin's den and Bal's cage and spawn block are saved too. Each comes
  back unverified and is replaced only by an update (this lobby's scanner, the den block scan, or Bal's detection
  more than 40 blocks from the saved cage). A world change still clears them as before.

## 2026-10-20: Crystal Placer etherwarps to SkyHanni's boxes, then takes the loot (user)

### Changed
- Crystal Placer: the five slots are SkyHanni's crystal boxes (`NucleusBarriersBox.kt`), fixed in every lobby, in place
  of hologram stands found by shape. Each slot gets an etherwarp onto open floor beside its box (eyes within 3.8 of
  it), then the aim goes at the box's near face. With no etherwarp item, or a warp that fails, it walks there instead.
- After all five are in, it walks onto the loot spot (513.5, 106, 551.5): picking some up claims the rest (user).
- Removed the stand-column search, the standing spot 6.5 blocks in, and the label-column aim.
- Crystal Placer and Crystal Placer Run are one module now, **Crystal Placer**, which runs the placer. The 02:38 test
  never placed anything because only the old marker module (with a keybind) was turned on; it did nothing alone.
- Crystal Placer lands a block closer: eyes within 2.8 of the box, 3.8 only where nothing closer is open (user).
- Nuc Run: script macros get a "Show in main GUI" setting that starts off, which kept it out of the macro list. The
  script turns it on once; after that it's left to you.
- Nuc Run's settings are on **Nuc Run Watchers** in the script's own settings: Loop, and a Start / Stop Nuc Run
  button (the macro's settings only showed under Macros).

## 2026-10-20: Divan fixes from the 00:34 run, governor lobby check

### Fixed
- Divan stopped "stuck outside the Mines of Divan" at y 69: after a climb the sidebar still said Magma Fields for a
  moment, and each tick of that counted as another failed climb (6 in 0.5 s). Out of the area now has to hold for
  1.2 s before it counts.
- Divan's walk to a treasure took a tunnel under the mines floor (y 64, Magma Fields) for 50 blocks, unchecked since
  the area check skipped walks. A walk more than a block under the floor that stays out of the area is now stopped,
  climbed back from, and the rest of that hunt warps instead of walking.
- Divan's scanner point jumped 7 blocks back and forth in one lobby, which threw the mines centre away as "another
  lobby" twice; the anchor now has 8 blocks of slack (like Goblin's den).
- Governor: "new lobby" fired every few seconds because the scanner keeps adding structures as you explore. It now
  needs a structure it saw before to turn up more than 40 blocks away.

## 2026-10-20: Bal holds right click, fewer buttons (user)

### Changed
- Bal: shoots by **holding right click** while the aim is on him (use a shortbow), instead of a click every Shot
  Delay (the setting is gone). Right click is let go for every cloak use, whenever the aim is off, and the moment he
  dies (new **disengage** step, before the veil goes off, the return loadout swap and the claim).
- Jungle: the **Jungle Temple Skip** and **Jungle Skip Recorder** toggles are gone; Jungle Temple Run stays on through
  the skip it hands over to, and turning it off stops either. **High Ping Retry** moved to Jungle Temple Run.

### Removed
- Buttons that new lobbies made pointless: Jungle's Place At My Feet and Reset, Goblin's Find Throne Again and Reset,
  Divan's Reset, Precursor's Crystal Spot At My Feet and Reset (the slab follows the robot). Debug tools: Bal's Mark Spot, the placer's Log Nucleus Entities and Crystal Placer Recorder.
- The governor's Bal timer takes the disengage step as our kill.

### Not yet tested in game
- Holding right click with a shortbow (`player.setKey("use", true)`).

## 2026-10-19: the governor (`nuc_run/`)

### Added
- `governor/` and the built `nuc_run/` folder script (`node dev/build_nuc_run.js`): every module in one script, run by
  the **Nuc Run** macro. It times every order of the crystals left and runs the fastest, choosing per leg between
  going straight on and `/warp nucleus` first (the nucleus must win by 1.5 s). After Jungle it always warps to the
  nucleus (no teleports in the temple). Bal goes first when he's up or his respawn beats the trip there, otherwise
  his wait is part of the timing. Failed modules retry once from the nucleus. Ends with the crystal placer, and
  loops in the same lobby with **Loop** on.
- Bal timer from Mado's Nucleus Utilities (60 s from the kill lines, player chat filtered, topaz fallback), plus our
  Bal run's own kill/fight steps and the ground shake line. Unknown (`Bal ???`) until the first kill we see.
- `runstat.js`: `listen()` for begin / step / end events (all six copies; nothing changes standalone).
- `dev/governor_dry.js`: 9 scenarios (order, forced warp after Jungle, Bal timer, tab list, retry, dormant Bal,
  mounting the built folder). `dev/run_all.js`: 47/47.

### Not yet tested in game
- All of it. `governor/README.md` lists what to check first.

## 2026-10-19: Bal loadout swap

### Added
- Bal: **Loadout Swap** setting on Bal Starter (off by default), with **Fight Loadout** and **Return Loadout** (1-12).
  Once on the ledge, the run opens `/loadout`, clicks the fight loadout (menu slot 14 + row*9 + column, like the
  commission claimer) and waits for `Equipped Loadout N`, clicking again after 0.6 s up to 3 times. Then it finds the
  bow and the Wither Cloak in the new hotbar and fights as before. After Bal dies it switches the creeper veil off,
  swaps to the return loadout the same way, and claims. A loadout already confirmed on is not swapped to again.

### Not yet tested in game
- The swap. If the menu title doesn't contain "loadout" or the chat line differs, the log's `LOADOUT` lines say so.

## 2026-10-19: Bal wither cloak, Jungle high ping retry, Goblin den route planning (PR #14)

### Added
- Bal: **Wither Cloak** setting on Bal Starter (on by default). Once Bal is up, the run uses the Wither Cloak Sword
  in your hotbar to switch the creeper veil on (it gets around Bal's hit cooldown) and keeps it on for the fight,
  using it again if the veil drops. It reads `Creeper Veil Activated/De-activated` from chat, tries 3 times if no
  reply comes, and switches the veil off when the run ends. Turn it off if you don't have the cloak (with no cloak
  in the hotbar it's skipped anyway).
- Jungle: **High Ping Retry** setting on Jungle Temple Skip (off by default). While on the armadillo (cornering or
  pushing), if you haven't moved at all for 1.2 s, it holds sneak to get off and mounts again, up to 2 times.
- Goblin: the route to the den is planned in the background with Polinex's blended planner (`nav.findPathAsync`
  with `allowEtherwarp`: walking and etherwarps in one route, no movement) as soon as the den is known, while
  the run is still going to the king and handing in the egg. Two plans: from the king, and from where
  `/warp nucleus` lands. After the stench, the faster one is taken and followed with `nav.followPath`. Shared travel
  is the fallback if there's no plan or the follow fails.
- Goblin: **Nucleus Shortcut** setting on Goblin Holdout Run (on by default). With it on, the run may `/warp nucleus`
  to the den when that route is at least 1.5 s faster. Turn it off if the warp turns out to drop the stench.
- Goblin: route times are estimates. Walking legs use your walking speed, measured on every run and saved as
  `walkBps`; each etherwarp counts as 0.6 s; the `/warp nucleus` time is measured too (`nucWarpMs`). `ROUTE`
  lines in the log show both plans and the choice.

### Not yet tested in game
- All three. The cloak chat lines are assumed (`Creeper Veil Activated!` / `De-activated!`); if the log shows
  `CLOAK ... no reply`, send the real lines. `nav.followPath` used to throw ("is not an enum class"); the docs now say
  it runs planned nodes. If it still throws, the log says so and shared travel takes over as before.

## 2026-10-18: Bal claim retries (PR #13)

### Fixed
- Bal's crystal claim gave up after one click: once, SkyBlock lag swallowed it and no claim line came. It now clicks
  up to 3 times, re-aiming and clicking again 2.5 s after an unanswered click; a late reply to an earlier click still
  counts, and "already obtained this Crystal" counts as done.

## 2026-10-18: Divan clicks chests under the estimated floor (PR #10)

### Fixed
- Arriving at y 91 (above the mines) before the sidebar switched to "Mines of Divan" counted as having fallen below
  the floor: y 91 was marked as outside, which blocked learning the real floor, so the floor stayed at the centre's
  estimate (68). The first chest (624, 67, 516) was found right, but with feet at 67 the run never clicked it,
  gave up on it after two waits and went re-solving from bad readings (02:14). "Out of the area" now only counts as
  falling below at or under the estimated floor, and a fresh detector reading where you stand (it only reads inside
  the mines) lets a chest below the estimate be clicked.

### Not yet tested in game
- The run after this fix. The 02:15 run (no bad arrival) found 9 chests in 57 s, one click each.

## 2026-10-18: Jungle green warp steps out first (PR #10)

### Changed
- The warp to green walks 4 blocks toward it before the first etherwarp, not only after a failed one (user): the
  guardian stands inside the temple's no-teleport zone, so the first warp from there was always refused. The
  retries after a failure are unchanged. Orange still warps first: it starts from green, a ledge above it.

## 2026-10-18: crystal placer left clicks, Click Uncollected test switch (PR #10)

### Changed
- It places with a plain left click on the barrier (the user's call) instead of a right click.
- The hand: an empty hotbar slot, or else anything but a teleport item (Aspect of the Void / End). The 01:54 run
  had no empty slot and took a Precise Terminator, which the user says is fine.

### Added
- **Click Uncollected** setting: a test switch that clicks slots whose crystal isn't collected yet, so the clicking
  can be checked in a lobby with nothing to place (the 01:54 run hovered every slot and clicked none, correctly:
  all five labels said "Find this Crystal in...").

## 2026-10-18: crystal placer aims like a player (PR #10)

### Changed
- It aims at the slot's label column, just above the floating text, like the user does (screenshot 01:45), so the
  crosshair meets the same barrier Minecraft outlines for a manual click. The nearest barrier is only a fallback.
  `AIM` lines in `latest.log` say which it used. The slot outlines are gone; only the barrier about to be clicked
  is filled.

## 2026-10-18: crystal placer hand and highlight (PR #10)

### Fixed
- The Aspect of the Void stayed in hand while walking up to the slots: the switch to an empty slot only happened
  right before a click, and with every crystal uncollected it never got that far. It now switches before walking
  to the first slot.
- It looked like it was clicking empty air: the orange fill sat on the column where a slot's labels float, and the
  walk ended looking at it. Slots now get a thin outline, the barrier about to be clicked gets the fill, and the
  walk ends looking at the barrier wall. (It made no clicks in those runs: all five crystals were uncollected.)

## 2026-10-18: crystal placer clicks the barriers, from a recorded manual placement (PR #10)

### Fixed
- The placer clicked the slot's floating stands, which ignore clicks: a collected Topaz ("CLICK TO PLACE") took 6
  clicks with no reply. The recorder showed every manual click lands on a barrier block (y 111-112, ~4-5 blocks in
  from the slot). It now faces the slot's nearest barrier, checks the crosshair is on it, and right clicks.
- It clicks with an empty hotbar slot (or a harmless item), switched back at the end; the Aspect of the Void in
  hand tried to warp on every manual click ("There are blocks in the way!").
- It walked to the floor under the stands (y 103, down in the pit under the slot) and the walk failed for 4 of 5
  slots. It now stands where a player does: 6.5 blocks in from the slot toward the middle, around y 109, and goes
  2 blocks closer if no barrier is in reach.
- "You have not found this Crystal yet!" counts as not collected (skipped, no second pass).



### Fixed
- The placer found only one slot: it matched slots by the crystal name on their holograms, but that text only
  loads within ~15 blocks, so four of the five were blank "Armor Stand"s. It waited 5 s for the rest, then walked to
  the Sapphire slot and clicked its hologram 6 times, though the label said "Find this Crystal in the Precursor
  Remnants and place it here!" (not collected). Slots are now found by their shape (five columns of 3 stands
  around y 110, 35-38 blocks out), named once their text loads up close, and skipped without clicking when the
  label says the crystal isn't collected. The walk goes to the floor under the stands, not the air they float in.
  A placed line for any crystal counts, and names the slot.

### Added
- Crystal Placer Recorder: logs what you right click while placing a crystal by hand (`[NUC] REC`: crosshair
  block and entity, position, held item, nearest slot, then the chat), to pin down what the run should click.
  Log Nucleus Entities also logs the blocks under each slot.

### Not yet tested in game
- Placing a collected crystal (what to click is still unverified; the recorder will show it).

## 2026-10-18: retries, status line, run summaries, dev harnesses, Bal's Yog check (PR #10)

### Added
- `runstat.js`, shared by every module (identical copies, like `travel.js`): times each step, writes one
  `SUMMARY` line per run to `latest.log` (step times, retries, why it stopped), and draws a status line at the top
  of the screen (module, step, time in the step, total, retries; the result stays for 6 s).
- Retries instead of stopping: a failed step goes back to an earlier one, up to 2 times per run (`RETRY n/2` in
  `latest.log`). Jungle: guardian trip/walk → find the guardian again, key not taken → walk back to him, a failed
  green/orange warp → that warp again. Precursor: travel/approach → travel, robot didn't take it → approach,
  crystal walk/look → the crystal walk. Goblin: travel/approach → travel, no stench → approach, den steps → the
  den trip, "haven't earned this Crystal" → back to the king for a fresh stench. Divan: travel, the walk to a keeper,
  the walk to the claim spot. Bal: travel, losing him before a shot → wait. Crystal placer: the trip to the nucleus,
  and one more pass at any skipped slot. Never retried: toggled off, died, world changed, low health, missing
  items. The Jungle skip itself has no retries (redoing a clip from inside a wall isn't safe).
- `dev/`: the dry-run harnesses (fake Polinex, real module files) and `run_all.js`, 23 scenarios with PASS/FAIL.

### Fixed
- Bal locked onto a Yog near his spawn (1024/1024 hp, then 34949) and shot it for 50 s, and the remembered id
  re-locked it on the next run (23:46). Bal's hp never goes past 784, so any magma cube over 900 hp is ruled out
  for the lobby, including a remembered one, and a locked cube that turns out bigger drops back to waiting.

### Not yet tested in game
- All of the above. The retries and the Yog check are dry-run only (`node dev/run_all.js`).

## 2026-10-18: crystal placer (PR #9)

### Added
- `crystal_placer/`: places all five crystals in the Crystal Nucleus. Finds the slots from the hologram stands
  naming each crystal around the nucleus, walks to the nearest, right clicks it until `✦ You placed the <name>
  Crystal!`, and ends with `n/5 placed` (placed now, already placed, skipped). Travels to the `/warp nucleus` spot
  first when started further than 30 blocks out. Log Nucleus Entities writes every entity there to `latest.log`.
  Meant to be started by the Governor once all five are collected; runs on its own for now.

### Not yet tested in game
- Everything: the slot stands' names are assumed (crystal name on a stand at each slot), as are the refusal lines.
  Only the placed line is from the game.

## 2026-10-18: fixes from the first in-game test of the travel retries (PR #8)

### Fixed
- Shared travel lagged: every `nav.walkTo` blocks the game ~150 ms while it plans, and with nothing walkable the
  1.5 s rescans asked for a walk each time (a bare point 100 blocks out, or the whole way) that nav then failed.
  The bare point is now only used when nothing ahead has loaded at all, a whole-way walk that failed isn't asked for
  again from the same spot, and empty rescans back off 1.5 s, 3 s, 4.5 s, up to 6 s (reset by progress).
- Shared travel warped onto a spot 15 blocks out from 229 away: a warp onto a spot walking can't reach now has to
  gain at least 25 blocks.
- Shared travel couldn't retry the planner close to the goal: a miss waited until 20 blocks closer, which never
  comes 8 blocks out. Within twice that distance the planner gets another go after 2 s instead.
- Goblin: the planner gave up 3.2 blocks from the king but 8 below his platform (23:28), travel called that
  arrived (flat distance only), and the run clicked the egg into the floor 12 times. In reach now needs to be level
  with him; travel measures the height too, and landing off his height travels again (twice at most). The give
  step goes back to the approach instead of clicking from out of reach.
- Goblin: "You must hurry! Get to the Goblin Queen before my stench escapes you!" (stench still on from an earlier
  hand-in) wasn't accepted, so the run clicked 12 times and stopped (23:24).
- Goblin: the den is ~170 blocks from the king, past the planner's range; `toDen` gave up at once and the long nav
  walk after it never arrived (23:23). It now uses shared travel.
- Goblin: a claim-spot walk "finished" on its first tick (nav's stale result) 169 blocks away, and the run went on
  to click the crystal from there (23:26). `nav.finished()` after a walk now only counts once the walk has settled
  (all modules, `walkDone()`); a walk that ends far off travels again, and no module clicks from far away.
- Goblin: the queen's scanner point alternated between two spots 6 blocks apart, so the den was called stale every
  second, re-scanned (cauldron scan) and its offset re-learned, over and over. `createAnchor` takes a `slack`; the
  den uses 8 blocks.

### Not yet tested in game
- All of the above (dry runs against fake Polinex globals only).
- Bal: in one lobby it locked onto a magma cube that wasn't Bal (stationary ~34 blocks from his spawn, hp not
  size²). Not changed here; Bal's own logic is the friend's.

## 2026-10-17: travel and warps keep trying instead of stopping (PR #8)

### Fixed
- Shared travel (`travel.js`) quit the moment it ran out of walkable hops (`nav has no path for any hop`; the Goblin
  run stopped 0.27 s in, five times in one lobby, because none of the scanned spots near (450, 123, 570) were
  walkable). It now tries, in order: the etherwarp planner on the goal itself when it's in range and loaded, an
  etherwarp route to the scanned spots walking couldn't reach (up to 3), then a wider rescan after 1.5 s (more columns
  to the sides, more rings around the goal, taller column search). Only the 20 s stall timer ends the trip.
- Shared travel kept clicking the Aspect of the Void into "You cannot use this item here!" (the server blocks
  teleports inside the Jungle Temple zone, about 15 times on one trip). That chat line now sends it back to walking,
  8 blocks closer before the planner gets another go.
- Jungle run: the etherwarp to green stopped on the first failure. From the guardian every warp was refused with
  "You cannot use this item here!" (the guardian is inside the temple's no-teleport zone; green is just outside it).
  A failed warp (that line, the planner giving up, or 8 s without arriving) now walks 4 blocks toward the waypoint and
  warps again; after a third failure it walks the rest of the way. Same for orange. The planner gets 400 ms per
  attempt instead of the 75 ms default.
- Every run step that walks with `nav.walkTo` (Jungle guardian, Precursor robot and crystal slab, Goblin king and
  claim spot, Divan keepers and claim spot) stopped on `nav.failed()` straight after starting a walk, which can still
  hold the previous walk's result (Precursor stopped 0.4 s into a slab walk at 21:13 that worked at 22:19). A failure
  now only counts 250 ms after the walk started, and the same walk is asked for once more before the run stops.

### Changed
- `bal_starter/travel.js` gets the same travel changes (all five copies identical again). Nothing else in Bal changed.

### Not yet tested in game
- The wider rescan and etherwarp-to-unwalkable-spot paths (`rescan #`, `no walkable hop, checking an etherwarp route`
  in `latest.log`).
- Jungle's step-forward retries (`WARP green: warp 1 failed ... walking 4 blocks toward it`).
- The walk retry (`nav failed toward ... asking again (retry 1)`).

## 2026-10-17: check every structure against this lobby's scanner (PR #7)

### Fixed
- Jungle, Precursor, Goblin and Divan kept the previous lobby's positions: a script reloaded (or approved) after a
  warp restored its saved guardian origin / robot spot / king / mines centre from the script store and treated it as
  final, so the run travelled to the old lobby's coordinates (seen 21:01 in a lobby after warping).

### Changed
- `locate.js`: `anchor.stale(held)` compares a held anchor with this lobby's structure scanner estimate; `fallback`
  offset option (Divan's `(4, -5, 4)`).
- Every module checks what it holds against this lobby's scanner once a second and whenever its run asks for it, and
  replaces anything from another lobby with the scanner's position. Restored positions are only a guess until the
  scanner or the npc confirms them; Goblin's den is re-found the same way. Jungle's Place At My Feet is left alone.

### Not yet tested in game
- The stale check after a real reload in a new lobby (`ANCHOR held ... is from another lobby` in `latest.log`).

## 2026-10-17: skip hand-ins already done (PR #6)

### Changed
- Jungle run: `The door is open, go in!` from the Door Guardian counts as the key being accepted, so a lobby where the
  key was already handed in carries on to the warps instead of retrying the hand-in.
- Jungle run: no Jungle Key in the inventory no longer stops the run before it starts; it clicks the guardian once
  to check whether the door is open, and only stops if it isn't. A key outside the hotbar still asks to move it.
- Precursor run: `You've already completed the task! Go claim your crystal!` from Professor Robot counts as the
  apparatus being taken and goes straight to the crystal slab. No apparatus no longer stops the run before it starts
  (or before the trip to the structure); it clicks the robot once to check, and only stops if he doesn't say it.
  "Apparatus left the inventory" only counts as a hand-in if the run started with one.

### Not yet tested in game
- The door-open and already-completed paths end to end (both chat lines are from the game).

## 2026-10-17: structure scanner anchors (PR #5)

### Added
- `locate.js`, shared by Jungle, Precursor, Goblin and Divan (identical copies; edit all together).
  `createAnchor` turns Polinex's structure scanner point into a module's anchor with a fixed offset, measured the
  first time the module's own finder logs it and saved for good. `createLocate` travels (`travel.js`) to the
  scanner's structure when a run starts with nothing logged and no offset yet.

### Changed
- Jungle, Precursor, Goblin: the guardian origin, Professor Robot and King Yolkar (plus Goblin's den and its rotation)
  are placed from the structure scanner as soon as the offset is known, so no lobby needs you to go near them first.
  The real npc / block scan still replaces the estimate when it loads.
- Runs that used to stop with "not logged yet" now travel to the scanner's structure instead (first lobby only).
  They check the key / apparatus / egg before leaving.
- Divan: the scanner offset is learned from a verified Keeper centre instead of only the hard-coded `(4, -5, 4)`
  (still the default). A Keeper centre that matches the scanner estimate now marks it verified (it used to return
  early and keep re-checking every second).
- Bal untouched (its point drifts; temporary workaround stays until Polinex's fix).

### Not done
- Wishing Compass solver: impossible as a script, particles never reach scripts (see `AGENTS.md`).

### Not yet tested in game
- The scanner's exact names for Jungle Temple, Precursor City and the goblin king / queen (regexes guessed from
  Polinex's feature list; `locate.js` logs every name it sees when nothing matches).
- The first-lobby offset measurement and the scanner-only placement in a second lobby, for all four modules.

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
