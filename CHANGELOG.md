# Changelog

## 2026-11-28 shared helpers (no behaviour change)

- New shared files: `serverid.js` (the lobby-id reader that routemem, walker and travel each had a copy of),
  `tracer.js` (the tracer behind Goblin, Precursor, Placer and Divan) and `runkit.js` (the walk, stall and release
  helpers the run files repeated). The bundle is still 25 files.
- `dev/run_all.js` runs cases in parallel (`JOBS`, default one per core): 46s to about 10s.

## 2026-11-27 04:30: jungle no-warp edge on green's z

- The Jungle Temple's bomb zone ends one block further out: its far z side is the scanner's edge minus 8 (was 7), so
  travel may land and cast up to green's own z. m20AE: scanner edge z 450, green at (438, 124, 442), edge was 443,
  now 442. The `ZONE ... warps allowed past z` line shows it per lobby.

## 2026-11-27 refactor: one source tree (no behaviour change)

- Sources live in `src/` (`jungle`, `precursor`, `goblin`, `divan`, `bal`, `placer`, `shared`, `governor`): every shared
  file once instead of six copies (-42k lines). The standalone module scripts are gone; only `nuc_run` exists.
- `node dev/build_nuc_run.js --alpha` writes `nuc_run_alpha/` with the alpha names (no more names patch).
- Files of 300 lines or less are packed into `packed.js` automatically: the bundle is 25 files (was 40).
- `travel.js`, Bal's `main.js`, Divan's `run.js` and Jungle's `grapple.js` are split into topic files spliced back by
  `// #include` at build time; the built files are byte-identical to before the split.
- Lobby-wide memory is one `globalThis.__nucLobby` object instead of 30 globals.
- Removed: the Etherwarp "Blatant Mode" auto-switch (never found the setting; set 1 Tick yourself), Bal's no-hit aim
  fallback (damage events never arrive), zero-valued constants and the code they kept alive, unused names and exports.
- Tests: `dev/golden.sh` compares every dry run's full output against a baseline; all 604 scenarios pass and match.

## 2026-11-27 01:55: failed landings and chains polinex won't carry

- A warp etherwarp says it couldn't land is banned for the rest of the trip, with the blocks next to it (1.5 across,
  1.5 up or down), while we cast from within 4 of where it failed. From elsewhere it may still land. 11-27 01:35
  Bal: fell from the hole spot to y 31 and cast 20 warps onto the same 4 blocks over the hole floor, none landed.
- 2 chains in one trip that polinex wouldn't start, gave up on or never landed: no more chains and no handing the trip
  to polinex's blatant follower for the rest of it, our own warps one at a time instead. The same pit tried 10 chains
  (~600ms of nothing each), each onto a new end so the per-end off never caught it.
## 2026-11-26 20:42: warps from a slab's top

- Before a warp cast from standing on a bottom slab, the landing is checked from there (`etherwarp.canReach`). Out
  of sight (the eye is half a block under the full-block height the route was planned from), the trip steps onto a
  full block beside the slab by keys, casts from there, and the kept route's landing moves onto that block, so later
  trips land on it. 11-26 user log: a kept jungle route landed on a jungle slab at (480, 112, 450); from its top
  polinex re-routed the next warp as a 2-block hop and stalled ("no position change for 300 ms"), 1-1.5s stood on the
  slab on 5 of 7 trips.
- No full block beside it: cast from the slab as before.

## 2026-11-26 20:31: loot retry when the crystal widget stays on Placed

- 3s after a 5/5 placement, if the tab list's crystal widget still shows any crystal Placed, the placer goes back for
  the loot: it steps one block off where it stands by keys (forward, then left, then right on the next tries), waits on
  the spot, and the check runs again. Up to 3 retries, then the next run starts as before. A retry that fails never
  stops the loop. 11-26 20:14: an item of the bundle stayed on the floor, the widget kept Placed for 100s, and goblin,
  jungle and precursor were all refused until it reset.
- No wait when the widget has reset by then (it usually does within 0.5s).

## 2026-11-26: Blatant Etherwarp sends kept warps as 1 Tick chains

- Two or more warps in a row on a route (kept-route replays included) go to polinex's `etherwarp.blatantTo` as one
  trip onto the run's last landing, so its 1 Tick follower sends them a tick apart without waiting on each teleport.
  Cast one by one, each warp paid polinex re-routing it (~0.3s) plus a round trip (11-26 jungle replay: 8 warps
  0.38s each). Runs stop at unloaded landings and within 12 of a zone; those warps still go one at a time.
- A chain polinex gives up on carries on one warp at a time from the furthest of its landings we stand on, no replan,
  and that run isn't chained again in the lobby.
- A single blatant warp that lands is seen in the landing tick (the setback put us there), and the next warp goes out
  in that tick.
- Blatant mode puts polinex's Etherwarp "Blatant Mode" to 1 Tick when it's on Rotate or 2 Tick (0 Tick is left).
- No fresh looks past a kept route with blatant on (seeded look, slow-route explore, step-aside, way-in try): it
  replays what's kept. The looks ran native plans beside the replay and its casts waited on them (11-26: 588ms).
- 17:48: a chain that stalls is dropped sooner (no warp sent in 0.6s, nothing landed 0.6s after the first, or 0.45s
  still after a landing), and carries on forward from where polinex left us, never from a warp behind us (17:34
  goblin warped back 4 warps). Use counts are one per packet (every module's hook saw each one: 6 a warp). Blatant
  routes don't walk their short warps (their walk queries held jungle's first cast 0.6s). A route of our own where
  polinex can take the whole trip is handed over at its first warp, not chained.
- 18:57: a chain's stall is timed from standing still on the ground (0.7s), not from the teleport: polinex waits out
  the fall onto its landing, ~5 ticks at 14-22 fps, and 15 of 45 chains were dropped mid-fall (18:35-18:47). A stall
  only turns that run's chain off for the lobby on its second time (18:41: one stall left jungle casting 4-5 singles
  every trip after); polinex refusing or never sending still turns it off at once.
- 19:30: a chain onto the trip's goal that arrives before its landing is seen keeps its warps; it was kept as one
  126 block warp (19:01 bal -> goblin king), the replay couldn't land it and the route was forgotten. Routes with a
  warp past etherwarp's reach (+15) are never kept or replayed.
- 19:30: blatant trips with no kept route to replay hand over to polinex's blatantTo even while a kept route is near
  and our planner is running (bal's pit -> goblin: planned 3.5s to no_path every run after 19:09, polinex routed it
  in 1.3s at 19:01).
- 19:30: a landing polinex couldn't chain onto (no warp sent, nothing landed) is off for chains from any warp in the
  lobby (19:20 goblin: (361, 137, 598) tried from 4 warps in one trip, ~0.65s each).
- 19:30: a fall off the walk within 4s of a grapple hop isn't blamed on the route or the spot (19:04 jungle: twice
  at (360, 103, 311), every kept route in was dropped, later trips planned afresh 17-21s).
- 19:44: blatant routes are warps only (user 11-26): a walk from a warp's landing to the next warp's cast spot goes
  as a warp onto where it ended, on replay and when kept. Routes kept before 17:48 carried walks the short-warp walker
  made (divan 13.8 blocks ~1s, precursor 16 blocks ~1.2s), each splitting a chain. Walks at a trip's start or end,
  under 2 blocks, past a warp's reach or in a walk-only zone stay; a converted warp that misses is walked again for
  the lobby.
- 19:30 governor: a direct leg that stood still and was warped round goes by the nucleus for 10 min (bal -> goblin
  priced ~2.9s went straight and stood 3.5s on 5 runs).
- Logs: `1t chain landed on ... N use(s) sent, the first Xms after the call, then a/b/c ms apart` per chain, and the
  TRIP line adds chain counts, the widest gap, and single casts' call-to-send and send-to-land times.

## 2026-11-26: Blatant Etherwarp keeps its own routes

- With Blatant Etherwarp on, routes kept with it off are never replayed (their instant transmission hops were cast as IT
  in blatant mode: 15:51 divan, bal, jungle and precursor all IT'd). Blatant trips are planned warps-only and kept
  apart, and its replays only take those. Turned off again, the old routes are all still there.
- Each mode keeps up to 60 routes (15 saved per area across a reload); one mode's trips don't push the other's out.
- A trip that used instant transmission isn't kept as a blatant route (blatant turned on part way through).

## 2026-11-26: Bal not spawned as we come in: down the hole, not onto the ledge

- On the way in (within 40 of his spawn), his dormant cube (hp 0.1) or nothing of him for 1s (no cube, no tag, none
  seen in 30s) sends the run on down the hole under his spawn instead of landing, settling and waiting on the ledge
  first. Spawned (hp 1 is his first growth step, always growing a second later) still lands on the ledge and fights.
  Landed before his cube loaded: the same call from the ledge in its first 4s. Only on the way in, never on the way
  back up for him. Waiting down there and coming back up when he grows is the hole trip as before (user 11-26).

## 2026-11-26: Contested Bal spotted after one kill, no long walk after a teleport leg gives up

- One kill by other players within ~10s of when he was due grown (or 5s before) marks the lobby contested on its own,
  not only two in 20 min (00:18 he died 4s after he was due; contested was only set at 00:22, after a second one, and
  the 00:21 plan put him last behind jungle).
- A long teleport leg that gives up mid-air far short of the rest of its route plans again from where we are, instead of
  walking on toward the next node (00:18 bal: 215 away, into a dead end).

## 2026-11-25: A quick kept route gets looked past too

- Only slow kept routes were ever planned past, so a quicker way beside a quick one was never found (m10DR: the king trip
  replayed a ledge route at ~7.5s; a dug tunnel beside it does ~6s). On a kept route's 2nd use, then every 4th, up to
  twice a lobby per goal, one trip plans afresh with the terrain search kept off the kept route's points (at their
  height, so a floor under a ledge stays open). It goes back onto the kept route 8s behind it.
- What a look finds is kept at its planned share of the kept route's time, not its own trip's (planning makes a fresh
  trip slow: the den's tunnel route took 18.2s fresh, 14.2s replayed). Replays time it from there.
- Not on a kept route of one long IT chain (under 3 landings between its ends): nothing to plan around, and its price is
  far under its time (23:48 bal: a look cost ~3s).

## 2026-11-25: Bal found with a flat hp isn't left as a dud

- The bal run tells Nuc Run when it reads his cube, not only when his hp moves. A flat 200 sent nothing, so on getting
  back from a long hole trip (45s+) the "nothing of him" rule called a kill and left him (22:45, 22:48).

## 2026-11-25: Bal: no digging on a guess, back to him after a pause, no route loop, no slide off the roof

- Tools are dug ahead only when his next spawn is timed. "Likely killed" is a guess: 15:54 and 15:58 he was alive while we
  dug, and each took ~90s more. We go and look; dead on arrival still goes digging.
- Dropped by a helper or a pause while he's up and we're by his ledge: back to him first (15:21: jungle went first).
- Near its goal a trip no longer takes another landing further from it (428 routes between two, 15:35 and 16:01), and the
  last 2.5 on the roof (3 at the hole) go on the keys after 1s (`warpAlternates`, `BY_STAND`).
- A key move on the roof holds sneak till we've stopped, as the settle does (16:01: slid over the corner).

## 2026-11-25: The placer dropped after its fifth crystal only gets its loot

- 15:25: your inventory open in the loot step dropped it, it started over, found 0/5 to place and ended Nuc Run with the
  run uncounted. From the fifth crystal on it's started for the loot alone, and the run counts even if that fails.

## 2026-11-25: One bad instant transmission hop doesn't throw a route away

- A trip where an IT gave up part way was never kept (m112AF: 7 in 20 min, goblin planned from scratch again). Up to two
  that stayed within 6 of their level are kept as an IT to where they left us; a fall still isn't (`keepLostIt`).

## 2026-11-25: /nucforget forgets saved routes

- `/nucforget` forgets every saved route (and the lobby's dead ends and refused spots, as before); `/nucforget divan`,
  `jungle`, `precursor`, `goblin`, `bal` or `placer` only that area's routes. A trip under way then isn't kept.

## 2026-11-25: Kept routes: dead ends cut, mid-air stalls waited out, stalling routes go second

- A kept walk that goes into a dead end and back out is cut straight across where the floor between is level, loaded and
  open (jungle's saved route went in 16 blocks and back on every replay, `cutSpur`).
- A long IT hop in the air gets 1.5s, not 0.9s, and is asked again before it's given up: polinex mends its path there.
- A kept route whose IT stalls at the same spot two trips running goes after any other kept one (`routemem.stalled`), and
  a new way is looked for after the trip. A kept route doing 15+ blocks a second isn't looked past any more (was 20+).

## 2026-11-25: Jungle tries a quicker way into the temple over its kept route

- A kept route that walks in by a slow way was replayed for good (14-21s inside from the east, 9-10s from the south). When
  a way in walked before would save 3s+, one trip is planned to it, even unloaded; the quicker whole trip is what's kept.
- Two tries per way and lobby at most; given up once its walk in can't make the time up (`tryFrom`, `wayTry`).

## 2026-11-25: Jungle's routes are kept again, and a dead-end ledge is left out

- The temple's steep steps read as a jump, so every kept route had a warp cast inside the bomb zone and was dropped on
  the next trip (133 times on 11-24). Moves in the zone are kept as walks (`jumped`).
- A terrain search from a leg's end that runs out of ground there (the ledge at (465, 115, 509), 5 trips of 5) makes it a
  dead end once the trip is over, up to 3 per goal and lobby; that trip's route isn't kept (`notePocket`, `learnPocket`).

## 2026-11-25: Divan's detector macro: off a spot it's stuck on, and never over a pause

- Report 11-25 00:55: the same failing warp from (758, 66, 403) planned for minutes, turned back on there each time. After
  a stall it's turned back on from 4-9 blocks away; a second stall there, or no way off, is retried from the nucleus.
- Paused (your key or a failsafe) isn't a stall, and one that ends paused stops Nuc Run instead of being turned back on.

## 2026-11-25: Nothing moves under an open menu

- A menu or your inventory (not chat or esc) drops a moving module on the first tick and starts it again 0.3-0.7s after
  it closes (`governor/menugate.js`); one left open 60s is closed. The fetches and swaps wait for their own menu to close.
- Bal holds still in place instead, so an arrow refill's menus stop the bow only while they're open. A fall during a
  loadout swap lets the swap finish before travelling back (`LD_FINISH_MS`).

## 2026-11-25: A fetch never closes another helper's menu

- 00:27: Auto Soulflow started during Goblin's fetch; dropping Goblin closed its bazaar menu, its buy failed and Polinex
  stopped the macro. The fetches now only close menus of their own, and hold still from a helper's first tick
  (`__nucHelper`). The run itself still pauses at 5 ticks: Player Notifier shows as a helper for under that.

## 2026-11-25: Bal's hole is always crossed, dormant too

- With his dormant cube in sight the crossings waited 37-44s; they now start 0.8-1.8s in, as with no cube (user).

## 2026-11-25: Divan's remembered hand-ins are dropped once the jade crystal is used

- Bug report (11-22): the crystal was claimed outside the run, so the next runs took all four keepers as done and went
  straight to the claim without tools. Its find or placing in chat now drops the memory, and a claim refused for 6s on
  remembered hand-ins gets the tools in the same run (`huntAgain`).
- A refused claim runs out its 6s instead of 5 clicks; "already obtained this Crystal" counts as claimed.

## 2026-11-24: An instant transmission that never moved us isn't asked again from there

- Divan 21:57 stood at (573, 121, 458) for 5s: the same IT asked three times, through three kept routes, none casting.
  One that never moved us is off from that spot (2 blocks) to that target for a minute: kept routes starting with it are
  passed over (not forgotten for it), a hop with a warp in hand warps at once, anything else plans on (`IT_STUCK`).

## 2026-11-24: Bal's ledge is settled on only once stopped

- Settling ended within 0.25 of the stand at any speed and let go of sneak: the slide (0.5-0.9) went over the edge three
  times in one trip (21:40-21:41). Now it keeps sneaking, off the walk keys, till under 0.03 a tick (`SETTLE_STILL`).

## 2026-11-24: Bal's wait goes into the next run's tools

- Only Bal left and a while off (24 of 103 runs, ~27s each): Divan's tools are dug for the next run meanwhile, also right
  after Divan's own claim and from his ledge when he's just been killed, and back for him 6s before he's grown. No
  keepers. `PREDIG` lines (`digOnly` in mines_of_divan/run.js, through `globalThis.__nucDivan`).
- Never left for a Bal grown over 5s ago with nothing heard since (14:26: 0 tools, he was dormant).
- Digs too when others have likely killed him by the time we'd be there, up to his next time round (13:53 and 14:06
  waited 53s and 61s). On the way to a Bal seen growing, under 10s from grown, he's no longer left as likely killed.
- Divan's tool hunt is left for him when he'd otherwise stand grown while 20s+ of it are to go, once a run; what's dug
  stays carried. Goblin between the King and the den too: the stench lasts 10 min (user), and with it on a run goes
  straight to the den, no King.

## 2026-11-24: Off other players by a step, look unchanged

- Bal's claim 12:45: someone in the crosshair, 3s of waiting, a click on nothing, then again (5.9s). A player in the way
  of a claim or a placer click now gets a 0.15-0.6s beat, then a sneaked step to the nearest spot where the same yaw and
  pitch still meets the box with nobody in the line (`stepOff` in the shared walker.js); clicked as soon as it does.
- All the moves off a player (Bal's ledge, clear shots, hole, placer, the shared claim) are on the walk keys alone. A
  turn (travel, a warp, a new aim) only when no such spot is in reach or the step gets stuck.
- Bal mid-fight: the move to another edge when he roams (13:19, 13:27: 1.5s of travel, looking away, not firing) and the
  one with no hits landing go on the keys too, the aim and the fire stay on him.
- Placer: roof spots 2 clear of everyone first, players seen from where the warp starts. The loot spot is any free block
  of the 3x3 around it, not one block for everyone.

## 2026-11-24: Bal's hole crosses the Khazad-dûm line over and over

- Down the hole under his spawn we stood 30-50s in the Magma Fields until he came (11-23/24 log). He only comes up on a
  crossing back and forth (user): now a jump up over the line and down again, repeated until a sign of him, then up to
  fight as before.
- A hole too deep (3 jumps and the sidebar never said Khazad-dûm): instant transmission straight up and the fall back,
  repeated, kept for that block this lobby. Not under 25 health; a fall that misses the hole goes back to it, twice.
  `BOB` lines.

## 2026-11-24: Goblin King and Divan paths, skip picked up through the wall

- From the m119BR runs 12:04-12:25 (king trips 10.8/16.3/13.0s, divan 23.6/11.9/12.1s):
  - travel: a route's own hop down after a correcting jump is no longer taken for a fall off it (warped back up, 4-7s x2).
  - routemem: side walks are cut on replay only; a landing that missed is walked to again, or moved to where it landed.
    Off a kept landing with another IT next, that hop goes from there instead of a jump (~1s).
  - routemem: a replay over 1.15x its route's time re-times it, so a faster way can replace it.
  - travel: a kept route's last warp stays (divan bounced off the roof).
  - divan: a keeper's floor that dropped an IT leg goes by etherwarp for the lobby (it was banned block by block).
  - From the 12:31-12:42 runs: the pocket rule (hops before a dead-end search point) is out again, it sent the 12:40 king
    trip into a pit (48s). A kept instant transmission study keeps only its landings: its mid-air steps made both kept
    ones forgotten on their first replay. A kept route's long IT leg that gave up is forgotten on the 2nd in a row.
- travel: instant transmission that stops casting in the air (look still 8 ticks, falling, over 12 out flat) is asked again
  from there, twice at most (12:33, 12:37: 2s of nothing, 40 down; 3 of 3,747 normal gaps are that still).
- Jungle skip: dropped once through the wall (a helper, 12:23), the retry goes on to the crystal, not back to orange (44s).

## 2026-11-24: Sprint jumps in the jungle temple

- The walk to the guardian sprint jumps along its straights (`jungle_temple/strides.js`): the temple pins us to 5.6 b/s,
  jumps in a row do ~6.9. Over 6 captured temples (8 walks) 3-11 jumps fit, 0.4-1.3s a walk (traces alone said 1.6-1.8).
- Polinex's follower keeps steering, only jump is pressed (the plain key works, 12:04 m119BR). None with a grapple hop
  lined up, within 6 of the walk's end, or bending over 0.8 before the landing. `STRIDE` lines.
- First live trip (12:04 m119BR): 6 jumps in 20s, the check only took whole, even floors and the way in is mostly slabs
  and stairs down, walked at 4.9 b/s. The jump is now flown tick by tick through the blocks' real heights, landing up to
  0.5 higher or 2.5 lower on the walk. On that trip's blocks 12 jumps fit against 4. `ticks not jumped` says why not.
- Tried and out again (13:52-14:05): jumping on while the grapple search checks candidates, bends up to 1.2. Hops went
  from 17 in 26 trips to 1 in 5, two falls off the ledge at (365, 109, 473), temple walks 21.0s against ~19s. The short
  hops under a low roof stay. The falls were older: a jump that landed up to 0.8 off the walk had the follower cut the
  next corner over a hole (also 12:16, 12:36, 12:54). Now none that lands over 0.4 off it. Later: 0.4 to 0.7 off
  is allowed where the floor holds 2.5 blocks straight on.
- Temple grapples: searches take 2-6s live, so they now plan for where the walk will be by then (up to 22 ahead), stop at
  the second safe hop, and allow for 2 degrees of aim instead of 3. Replay of 6 trips at live search cost: 1 hop to 6.
- Jungle skip corner: after a back-off the armadillo is steered west again, and flush on the wall counts while sliding.
- 15:33 review (12 trips, 12 hops tried first, 9 landed): an air reel may give up the same share of its walk the plan was
  checked for; after a hop the walk rejoins its line first (3 falls of 10); predig isn't ended by a stale bal; a missed
  green/orange warp is tried again after 4 min; the corner isn't turned west while flush short of red.
- The Bal Priority Window slider is gone: fixed at 10s (user).
- Bal dormant: waited out down the hole when there is one, not ~65 away (user); his cube going there no longer ends it.

## 2026-11-24: Jungle skip wedges at the north end

- Flush with the west wall at z under 0.4 (the north end of red) it slides back south before the mole swap: 7 of 8 swaps
  from there slipped a block too far north in m101DT, none of 68 from 0.44-0.6.

## 2026-11-23: less game thread work at the nucleus

- Terrain search looks at the clock every 16 nodes, not 200 (a 6ms slice took ~13ms: polinex runs scripts interpreted).
  Searches nobody waits on get 3ms a tick (the prefetch up to 4.5s), one a trip stands waiting on 8ms.
- Planning ahead waits 8s after a warp or lobby join, counts the time it really took, only for areas still to do, and not
  at all with the macro off. Terrain recording pauses after 60s unused with no run going.
- Modules' once a second scans start on different ticks.

## 2026-11-23: Bal's hole trips, tags and wait look; Divan keepers clicked again

- Bal: hole trips on players down there, a shake or nothing seen, longer stays, growing gaps instead of 2 a run, kept
  over macro restarts. `[Lv100] Bal` pets no longer read as his tag (`PET_TAG` expected `[Lvl 100]`).
- Bal: no glances, never the exact same angle, no rotation sent again while idle; looks up at his spawn from the hole.
- Bal: `STATE`, `PIT`, `SIGNS` lines, cube sent / removed and attribute packets.
- Placer: aims at a random point of the roof area needing the least turn instead of the same block middles, from the
  landing tick, clicks as soon as the crosshair is on the box; steps run on in one tick, short waits. Goblin: long
  tailed waits, and a beat with the
  crosshair on the crystal before the claim click (`react` in the shared claim clicker, Goblin only).
- Claims (all five): the point needing the least turn, clicked as soon as the crosshair is on the box.
- Governor: a straight leg from nowhere known is a guess (detour price, 150 blocks at most), not a timed leg; an undone
  area we stand in (60 blocks) goes next unless another order is 10s better. Never over Bal first.
- Claims reach 3.6 out at most while something nearer works, and aim nearest after a click with no reply (a 4.19 one was
  refused 3 times). Placer waits up to 2s for a box to load before skipping it.
- Governor: a bal with no reading at all gets one hole trip (90s at most) before he's left; one seen growing and 10s or less
  from his fight is never left. Bal: a fight loadout hypixel said is on isn't swapped again. In the hole we only move
  for someone stood in us 3.5-7s, then not for 20-40s, and not back to a spot we left.
- Jungle: started inside the skip's wall (a helper dropped it mid push), still mounted it pushes on, otherwise the run
  ends at once and the governor warps out. Governor: hurt while a warp hasn't moved us, it's sent again after 2s.
- Grapple (461 hops studied): a refused spot blocks 2.5 around it and 4 up or down, kept ones run out after 3 days; the
  early reel is judged 0.45 ticks further on; a look the turn loses is aimed again from a stop, at another safe spot by it
  if need be; landings 9+ up, hops saving under 16 and one dead take-off are passed over, weak hops wait 2s for a better one.
- Grapple hops are looked for in the temple box or wherever the game says we're in the temple. Bal: a spot in the hole
  that reads Khazad-dûm no longer drops the whole hole. Governor: a straight leg stood still 3.5s goes by the nucleus.
  Placer: `NOREPLY` lines on clicks the server didn't answer.
- Divan: keepers are right clicked again: since be8bf97 the crosshair check never matched his body, so every hand-in
  went through `entity.interact`.

## 2026-11-23: Look Around While Waiting toggle

- The random glances while waiting for Bal (at nearby players or around the cave every 4-12 s) are now a Bal setting,
  **Look Around While Waiting**, off by default (user 11-23): off, the wait keeps looking at his spawn.
- Dry: bal_dry `LOOK=1` and the default with no glances.

## 2026-11-23: 7-minute safety cap

- No module, and no other step (sell, store, placing), runs longer than 7 minutes (user 11-23: a video showed a run
  sitting 28 min in `Bal - Wait` with Bal "due (+1692s)", and someone was banned for a stuck macro). A crystal module
  that hits it is stopped and skipped for this loop (no late retry) and the next leg warps to the nucleus; with nothing
  else left it sends `/warp nucleus` and stops the macro. Anything else warps and stops. Desktop + in-game notice,
  `CAP` lines.
- Dry: governor_dry `stuckbal` (only Bal left, he never comes) and `stuckgoblin` (the rest carry on).

## 2026-11-22: Bal Priority Window

- New governor slider **Bal Priority Window** (0-60 s, default 10, user 11-22): between modules, Bal goes next once
  he's fightable within that long of us getting there, and isn't made next while he's further off and other crystals
  are left. A running module is never cut short for him (the plan only runs between modules). Before: Bal went first
  whenever he was up (often ~25 s still to grow when we got there) and the timed order could send us early; 16:00-22:00
  had 31 Bal trips set aside again (~13 s each) and ~25 s of waiting per arrival. The plan line says why
  (`bal fightable in ~31s, there in ~22s: within the 10s window, bal first`).
- Dry: governor_dry `baldead` checks both sides of the window; settings lists updated.

## 2026-11-22: Kill Yogs While Waiting hunts whenever the governor waits at Bal

- Your 21:34-21:38 runs all said `YOG not hunting yogs: other crystals are still to do`: the governor times Bal mid
  route (`order bal > goblin > divan`), so other crystals are nearly always left when he's waited on. Now it also
  hunts once the governor has chosen to stay at his ledge (`BAL fightable in ~24s, staying`), since nothing else gets
  done until he's fought. If the governor leaves instead, the Bal run stops and so does the hunt.
- Dry: governor_dry `balgrow` checks `status().balStaying` is set while staying and cleared after.

## 2026-11-22: Kill Yogs While Waiting says why it isn't hunting

- Your 21:23 log showed no `YOG` lines at all: the setting was on, but the PC still had the first version (dormant
  only), and Bal was already growing when the run got there; the two runs before were set aside with crystals left.
  Now a `YOG not hunting yogs: <why>` line is written each time the reason changes (other crystals still to do, Bal up
  with no grow seen yet, 2s or less from full), `YOG hunting yogs while Bal isn't up` when it starts, and `YOG no yog
  in sight within 40: <magma cubes near>` when there's nothing to shoot. A grow seen during travel counts.
- Dry: bal_dry `YOGS=1 ARRIVE=one` (arriving mid-grow), one reason line per change.

## 2026-11-22: Kill Yogs While Waiting also while Bal spawns

- The yog hunt now keeps going through the shake line, his spawn particles and his grow on the spawn block, and stops
  2s before his full size (from the grow's hp steps, `YOG stopped hunting yogs (Bal full in 2.0s)`), user 11-22.
  Wait <-> grow step changes no longer stop it.
- Dry: bal_dry `YOGS=again` (yogs turning up mid-grow and under 2s before full), the shake case now expects no stop.

## 2026-11-22: Kill Yogs While Waiting

- New Bal setting **Kill Yogs While Waiting** (off by default, user 11-22): while Bal is dormant and the run is
  waiting for him, with no other crystal left to do, it shoots the nearest visible yog (within 40) with the bow. It
  stops as soon as the shake line, his spawn particles or a grown cube show up, or the wait step ends. The governor
  says whether anything else is left through `globalThis.__nucBalAlone`. `YOG` lines.
- Dry: bal_dry `YOGS=1` / `YOGS=busy` (with `GROW=1`) and the shake-line stop.

## 2026-11-22: two bug reports: the alloy stop undone, a lobby change that wasn't

- Stop On Divan's Alloy (bug report, 01:02-01:03): the alloy came in the loot bundle at 01:02:11, but the stop only
  fired at 01:03:51 on the `ALLOY!` line, a run and a half on, during divan's detector takeover; the takeover then
  handed back, which turned Nuc Run straight back on, and it went to Bal. Now the profit tracker reports an alloy the
  moment the bundle lists it (`createProfit(..., { onAlloy })`), and any stop of ours that isn't you (alloy, session
  limit, a failure) undoes an automatic restart in the next 15s (`holdStop`, `STOP ... stopping it again`).
- False lobby change (bug report, 13:22-16:04): Polinex's `serverId` dropped out for seconds at a time (`m1BJ ->
  none -> m1BJ`, 22 times in an hour). With the scanner fallback each dropout read as `scan:...`, which the governor's
  lobby check would count as a new lobby. The shared reader now keeps the last real server id through dropouts (2 min,
  unless the scanner saw the structures move since), and the governor never compares a server id with a scanner id.
- Dry: serverid_dry flicker cases, governor_dry mount `ALLOY=bundle`.

## 2026-11-22: Sell Sacks

- New governor setting **Sell Sacks** (off by default, shown with Auto Sell, user 11-22): Polinex's Auto Sell module
  has its own `Sell Sacks` setting; while Nuc Run's sell runs it's switched to ours (`module.get("Auto Sell")
  .getSetting("Sell Sacks")`), then put back to yours when the helper ends, the sell is cancelled or the macro stops.
  A sell cut off by a crash leaves `gov.autoSellSacksWas`, and the next load puts yours back.
- Dry: governor_dry `mount` with a seeded `autoSellSacksWas`.

## 2026-11-22: No Instant Rotations

- New governor setting **No Instant Rotations** (off by default, shown with Blatant Etherwarp, user 11-22): in blatant
  mode Polinex's Instant Rotations is kept off the whole run instead of on (switched off if it's on, every tick), and
  back on once the macro stops or blatant mode ends, only if it was on before. Bal's and Jungle's holds letting go don't
  turn it on mid-run. A crash while kept off puts it back on at the next load (`instantRotationsKeptOff`).
  `instantrot.js`'s `keepOff`, called from the governor's tick beside `keepOn`.
- Dry: `instantrot_dry.js` keep-off cases.

## 2026-11-22: hand-ins read the item's slot again before each click

- 18:00 (user): the grab bought apparatus and moved them into hotbar slot 8 as the Precursor run started; the run kept
  the slot it had read first (6, by then a Divan Fragment) and clicked Professor Robot 9 times holding the fragment,
  then was set aside. Precursor, Jungle (key) and Goblin (egg) now find the item again before each click, switch to
  its slot when it moved (`... is in hotbar N now, not M`), never click while holding anything else, and stop with a
  reason if it left the hotbar.
- Dry: robot_dry `moved`.

## 2026-11-22: Precursor waits for the box after the hand-in; a skipped crystal gets a late try; a desktop note when the run stops

- 17:12 (user afk): right after the apparatus hand-in Precursor's crystal box read no barriers (loaded, 20 blocks
  off), on all three tries of the run and the governor's second run, so precursor was skipped and the loop stopped with
  "can't place: skipped precursor". Every earlier run that session found the box within 2s of the hand-in.
- Precursor: after a hand-in (this run's, or the one before it for the governor's retry) the box gets up to 20s to
  show its barriers before the step fails; while it waits, a `CRYSTAL the box at ... reads ...` line every 5s says
  which blocks are there, so the next time shows what the box turns into.
- Governor: a crystal skipped for a reason that isn't hopeless gets one more try after the others are done, before
  placing gives up (`LATE` line, once per loop).
- A stop that isn't yours (can't place, a lobby change, a failed placing...) sends a Polinex and a desktop
  notification, since you may be afk. Session Limit and the alloy stop keep their own.
- Dry: robot_dry `nobox`, governor_dry `boxlate`.

## 2026-11-22: lobby id from the structure scanner, Jungle learns its way in, Bal's death from packets, Session Limit

- **Lobby id without the server id** (user 11-22): with Polinex's Streamer Mode hiding the server, the shared reader
  (`globalThis.__nucServerId`, in `routemem.js`, `walker.js`, `travel.js`) falls back to the structure scanner: the
  lobby is named after the first structure seen there (`scan:Jungle Temple@322,423`), and two names moving (or one,
  with nothing else matching) is a new lobby. Bal's drifting point is left out. Route memory, leg memory and the
  governor's lobby check work again with Hide Server on.
- **Jungle learns its way in** (`jungle_temple/waysin.js`, packed): each trip to the guardian keeps where it last
  stood outside the no-cast zone before walking in and how long the walk took, per guardian origin (so per lobby) and
  in the store (`jungleWaysIn`). The next trip aims its warps at the quickest one (`GUARDIAN the way in: warps aim
  for ..., walked in from there in Ns before`, `WAYIN` lines); a proven way in is never banned as the long way round
  (`approach()` returning `proven: true`, shared travel).
- **Bal's death from packets**: the server's `TELEPORT_ENTITY` / `ENTITY_POSITION_SYNC` packets for his cube are read
  (no mixin needed: Polinex's packet API delivers them; his size comes in `SET_ENTITY_DATA`, which scripts never get,
  and mixins only reach `net.minecraft.client` classes). A packet landing him on his spawn block from 3+ blocks away is
  his death teleport (`BOSS snapped onto his spawn block (teleport packet)`), whatever the tick reads show; every
  packet for his cube is logged (`PKT`). The tick check stays as the fallback.
- **Session Limit** (governor Settings, off by default) with **Session Hours** (0.5-12, default 2): once the time is
  up the macro stops as the current loop ends (all five placed, loot picked up), or where it is 15 min past the limit,
  with a summary (time, loops and loops/h, coins and coins/h and per run) in chat, the log (`SESSION`) and a Polinex
  and desktop notification.
- Dry: `serverid_dry.js` scanner cases, `routemem_reload_dry.js` scanner case, `waysin_dry.js`, travel_dry
  `badapproach` with `PROVEN=1`, bal_dry `SNAP=packet`, governor_dry `session`.

## 2026-11-22: with Polinex Detector on, Divan never falls back to our own hunt

- 16:19 (user): the Metal Detector Macro switched itself off ("no position change for 300 ms, giving up"), Divan
  asked to turn it back on, but the governor's hand-back hadn't seen the takeover end yet and dropped the ask; a tick
  later it started Nuc Run again instead, the detector gate said "no" and Divan hunted with our own detector.
  `handback.js` now keeps an ask made before the end is seen (cleared by `cancel()`).
- With **Polinex Detector** on our own hunt is never a fallback: a self-off or a 15 s stall by a treasure turns the
  macro back on (up to 5 times a run, was 3, and a stall counts), the gate saying "no" after Nuc Run was started again
  turns it back on too, and everything that used to hand the hunt to us (no such macro, no takeover, start failed, the
  sidebar never saying Mines of Divan, a failsafe, the restarts used up, stopped inside 3 s) ends the Divan run with
  `Polinex Detector: <why>` (`noHunt()` in run.js). Off, or switched off mid-run: as before.
- Dry: the six divan fallback cases now expect the run to end (or the macro turned back on for a stall);
  `handback_race_dry.js`.
## 2026-11-22: jungle's trip is timed as a leg

- The governor took the first step that isn't travel as the arrival; jungle's trip to the guardian is its
  findGuardian step, so every jungle leg was 0.0s (269 of 269, 11-20..22) and its ~23s trip went into its work.
  Straight vs warp to jungle was two straight-line guesses at the ~35 b/s learned on teleport legs (06:54: direct
  ~6.9s against nucleus ~8.2s, warped by 0.2s; it took 23.0s). findGuardian now counts as travel, so `jungle@nuc`,
  `jungle@bal`, `jungle@goblin` ... get timed.

## 2026-11-22: a failed bazaar buy is tried again, and a module with nothing to hand in doesn't travel

- 06:04 m82S: polinex's Bazaar Buyer backed out of "Confirm Instant Buy" ("Bazaar confirmation does not match 10 x
  Precursor Apparatus") at 1-2 fps; the precursor run went to the robot with none, was skipped as hopeless, the
  session ended "can't place". 6 other buys that day went through on the same polinex.
- grab.js (precursor, jungle, goblin): any failure but "cannot afford" is bought again up to 2 more times, 1.5-2.5s
  apart; what the confirm screen showed is logged when the buyer backs out. Still failing, the module stops before
  travelling ("bazaar buy failed ... after 3 tries", not a hopeless reason), so the governor retries it from the
  nucleus. Short of coins keeps the old way (buy one, else check whether it's handed in already).
- Dry: grab_dry mismatch / mismatchall.

## 2026-11-22: setting Bal aside prices straight legs from his ledge, not only the warp

- Leaving Bal for later ("doing the rest first") was weighed and then run with the first leg a forced /warp nucleus:
  all 6 set-asides 11-22 m82S warped, the King ~60 from his ledge never priced straight. The leave is now weighed
  like any plan from his ledge (straight legs with his learned `x@bal` times, or from where we stand mid-trip), and
  the plan after it is made the same way (bal by his respawn), so the warp only goes when it wins.
- Dry: baldormant / baldormantsig re-expected (a near precursor now goes straight from his ledge, 12.0s against
  25.7s warping, and leaving pays there).

## 2026-11-22: leaving the goblin den straight costs the guards' 3s kick, and waits for it

- Still by the den 3.0-3.2s after the goblin claim, the guards teleport you out ("Whew! That was a close one", to
  (417, 121, 619) or (446, 109, 668)): 34 of 36 straight exits 11-20..22 (bal 5/5 today, 12.8-15.0s against the
  8.6-10.3s planned), never after /warp nucleus (warped 0-1s after the claim).
- The planner adds the wait left until the kick (3.2s from the claim) to every straight leg out of goblin, so the
  warp wins when it should; a warp still goes at once. Every order is timed with it, so goblin moves to the end of a
  chain of near areas (or just before a near jungle, which warps after anyway).
- Going straight anyway: the governor waits (state kickWait) for the kick (the chat line, or 12+ moved), at most 4s
  after the claim, then starts the next task from where the guards put us. Its leg is timed from then, from the den.
- Dry: planner_dry kick cases. Not covered: the kickWait state in a governor flow.

## 2026-11-22: the Goblin Queen's den floor is no-landing on every trip, dud-spawn waits spread out

- A user's m82S log: warps onto the den floor at (427, 115, 630), (426, 123, 631), (428, 116, 663) on trips into
  the den and an IT through (403, 117, 644) off its roof, 16.7-18.6 from the queen at y 115-124. Den trips and trips
  off the roof dropped the den zone. Now a no-landing cylinder r25, the queen's y +-12, stays on for trips off the
  roof and trips past the den; goblin's own trip in (under the stench) may still land on the floor (user).
- polinex's trips: a warp onto lower ground was read as a fall ("fell 11" at 20:44, a user); the drop now counts
  from each landing, and from the start of each follower stretch.
- Bal: every user waiting out a dud spawn stood on the one same block (the hole's nearest column, the nearest spot
  seen outside Khazad-dûm). Each now takes a random free block within 3 (never nearer his spawn than the spot,
  inside the hole for a hole), off its middle, and steps to another after a random 0.6-2.4s if a player stands on
  it, like the ledge and the crystal claims.
- Dry: zones_dry den floor cases. Not covered: the bal crowd step while waiting, live roof exits.

## 2026-11-22: blatant trips kept like ours (falls, landings, the finishing jump), blatant warps priced, refusals

From a user's m82S log (normal build, Blatant Etherwarp on most of the time).
- Recording polinex's trips: a fast straight drop is a fall, not a warp landing (8 warps kept for 4 casts); a landing
  is kept only on floor; a drop of 8+ on polinex's trip is learned like one of our walks falling there.
- The jump that ends a trip (an IT, polinex's arrival tick) is kept as a warp onto the goal, and any kept walk step
  no walk covers (24+ apart, or a climb over 4 steeper than 1 in 2) is kept, and replayed, as a warp. The user's
  den trip had kept a walk 43 out and 18 up onto the roof: walked into the hole under it, warped back, walked it
  again (30.3s against 17.7s); his precursor walked off a treetop 5 of 8 trips.
- A kept walk that climbs is forgotten on its first fall, not its second.
- Blatant warps cost 0.4s over their flight (was 0); a walk over 10 blocks becomes warps only when warping is priced
  quicker.
- A warps-only plan that found nothing isn't asked again from the same 4-block cell to the same goal this lobby
  (15 in a row at our bal pit, 36 in one of his sessions).
- polinex's blatant follower keeps a warp's reach (61, not 40) off the den and the temple boxes.
- A server refusal ("You cannot use this item here!") keeps its landing out for the lobby; casting near the spot
  is kept out of only after a second refusal there. One refusal at the temple's south edge (377, 125, 555) had left
  no cast within 8 and no walk out: 40s stood, two trip fails.
- Dry: zones_dry refusal cases; travel refused case re-expected. Not covered: the recording and gap changes.

## 2026-11-22: jungle's north routes stop breaking at the bomb zone, a door someone else opened gets our key

- m82S 03:32-03:49: every jungle trip in from the north dropped its route at the bomb zone's north-east corner
  ("walk only now"), walked the last ~82 blocks, then kept that trip and broke the same way next time (findGuardian
  19.5-35.3s; the south route from 03:51 takes 14.6-18.8s). Two causes:
  - polinex's IT plan was 7 teleports then a 70-block walk into the zone. Once an IT piece's teleports are all
    behind us its walk carries on; only later pieces with warps or teleports drop the route.
  - a kept warp 123 out onto (416, 115, 441) went in hops and the 4th landed inside at (442, 117, 450).
    zones.vet now refuses a warp past one cast's reach whose straight line crosses a no-cast zone.
- A trip that had a route dropped by "walk only now" isn't kept; later trips plan afresh.
- Jungle no longer skips the key because the door looks open from afar (no emerald in its face): that was another
  player's key and the crystal said "You haven't earned this Crystal!" 2/2 here, 6 of 24 such skips since 11-10,
  ~40s each. The key is skipped only after our own key or the guardian's "door is open" this lobby.
- Dry: zones_dry long-warp cases. Not covered: the IT walk tail carrying on, the door scan change.

## 2026-11-22: an item priced after it was credited counts in the run profit (Quick Claw)

- Polinex's tracker adds an item it has no price for yet at 0 and prices it a moment later. The run profit took
  the tracker's change right at the credit, so the item counted 0 there and in the lifetime: 11-18 03:22 and
  11-20 15:23 a Quick Claw (~72M each, SkyHanni 78.6M / 81M for those runs against our 6.5M / 8.0M), and a user's
  11-22 22:11 run (67.7M against 6.60M). A credit that added nothing is read again every second for 2 minutes;
  once its row has a price it goes into its run if that's still open (an alloy waiting on the meter line), else
  into the last run's profit and the lifetime, logged as "late price". Never priced: dropped after the wait, the
  UNPRICED line as before. Dry: profit_dry late price cases.

## 2026-11-22: yar's blatant mode merged with the 11-18..11-21 local work

- The detector macro switching itself off is turned back on (yar, up to 3 a run) only after the governor's hand-back
  wait: 1.5s with the panic key and the claim probe checked, like starting Nuc Run again. A self-off, a stop by hand
  and a failsafe all end the takeover "interrupted", and Polinex's own chat never reaches the script, so the chat
  line alone can't tell them apart. A new takeover cancels a pending Nuc Run start; yar's 2s grace is gone.
- Divan legs replay a kept leg only where the planner runs anyway (climbs and non-keeper legs): keeper to keeper
  stays instant transmission (user 11-22). Climbs still go by etherwarp; blatant mode skips IT everywhere.
- routemem `near` only counts this lobby's routes (the pool keeps other lobbies' across reloads), so blatant mode
  hands a new lobby's trip to Polinex's follower.
- The route study key and divan's seen-landings lobby read the shared server id (scoreboard fallback).
- Blatant: the NATIVE_BACK_MAX stop also ends Polinex's blatant follower for the trip.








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

## 2026-11-18: instant transmission first, etherwarp for the shortcuts, walks into place

- profit, from the 11-21 review against SkyHanni's Crystal Nucleus tracker (its item counts over the same 733 runs
  match ours exactly except these two). alpha 20:02, 434/434, not seen live:
  - our Bal pet is credited again: hypixel added the rarity word ("[Lvl 1] §5§lEPIC §5Bal") and the pattern missed
    every pet since 11-17 (SkyHanni: 6 in that window).
  - Bal shards ("You caught x2 Bal Shards!", 60 in 733 runs) are credited as "Bal Shard"; polinex's own shard
    counting is off (profit shards: false) so they aren't counted twice. the tick after logs UNPRICED if the name fails.
  - nuc_history.json in the script folder (owner's install only, not in the build) adds runs from before the lifetime
    once: 1205 runs from SkyHanni (1163 to 11-16 + 42 on 11-17 before 17:41:38), items priced like the tracker at
    import time, a key, apparatus and egg per run, no meter shares (the 11-20 payout's +0.56B over alpha's own
    shares already holds them). waits 3 min for prices, then refuses naming the unpriced ids; a "value" per item
    overrides. kept as lifetime.imported in the store.

- jungle skip, from the 11-20 review (11-19..20: ~600 skips, 97% ok; today 181/190, m181AC 13/17 with other players
  doing the skip in the same corner). alpha 16:09, 434/434, not seen live:
  - the skip's floor is found up to 2 over or under red's usual one (user: "dynamic across 2 higher and 2 under red,
    usually just on red"): red's usual top first, then +1, -1, +2, -2, where red and the block before red are both
    open; a floor under red needs the block before red open too (a skip set high has air under it). skip_floor_dry low.
  - a wall mount whose armadillo puts us back in red (rel x 0.2+ for 2 ticks) wedges again from there, twice at most,
    instead of holding W for the 12s push timeout: 5 of 5 push fails (rel x 0.26-0.6; good pushes never past 0.11),
    each followed by a /warp nucleus and the whole jungle again, 2 of them -> jungle skipped that run.
  - the corner only counts as wedged on the floor (riding height within 0.03): both "slipped into the wrong wall
    block" wedged mid-jump (1.453, 1.484 over red); all 411 wedges at 1.390 got through.
  - a flush wedge counts up to 0.25 off the west wall, not 0.2: 3 runs gave up at 0.205-0.246 after ~15s.
  - the "through the wall" check is from the floor in use, not red. no dry run covers the push or the wedge (steps).
- travel: an IT that ends 1+ below its landing (a warp swapped to IT at cast time, the warp kept) warps onto the
  landing from where it ended instead of jumping toward it, and the kept route keeps the warp: 11-20 12:47 m5DU bal
  from the nucleus ended 2 off and 1 below (473, 100, 521), the jump fell 16 to y 84, ~7s back up (22.7-39s trips
  against ~11s in m112DC; 11-19 22:03 bal the same). alpha 13:1x, 433/433, not seen live.
- zones: a trip past the Jungle Temple (goal outside its box) keeps to the box shrunk by 20 each side; the jungle's own
  trips keep the whole box. 07:02-07:03 m40AR divan: the north hole every trip had used ((580-585, 97, 345-358)) was
  walled up again, and every route in from the west landed 7-16 inside the box's east edge (x 521): refused, both
  tries failed, the run ended again. a refused teleport there is learned. alpha 07:1x, 432/432, not seen live.
- from the 11-20 06:43-06:45 m40AR divan failures (run ended: divan skipped after 2 tries, both stuck 55-80 out by
  the north entry), alpha 06:5x, 432/432 (no dry run covers these), not seen live. divan's wall regenerates and is
  mined out now and then:
  - travel: etherwarp.pathfindTo is stopped once it has us 15 further out than where it took over (it went 57 -> 103
    out aiming at a far landing; the trip never recovered).
  - routemem: a kept route's warp landing that isn't floor any more is moved onto floor within 2 (1 up or down),
    logged with the block that was there; forgotten only when there's none ((583, 97, 350), (592, 112, 350)).
- from the m40AR precursor -> goblin and divan trips, alpha 06:3x, 432/432 (no dry run covers these three), not seen
  live:
  - goblin: the den plans are asked within 30 of the king, not at the trip's start: the nucleus one took 0.7-1.4s on
    the native planner the trip to the king waited on (no_path 4 of 4 there).
  - travel: a warp cast from where it was planned that lands nowhere (no reason seen, not out of mana) isn't cast
    again: the route plans on. 06:04 the slab (535, 129, 740) took 2 casts of 2s and the kept route went anyway.
  - divan: the landings seen loaded this lobby are aimed at from the next trip's start; the mines' middle (what it
    aimed at until they loaded) was "not standable" 8x, every trip planned in pieces from 240 out (11-18s).
    fixed 06:5x: the list is sorted nearest from where it's used and only kept when seen within 40 of the mines.
    06:45 a west-first list kept while stuck west of the mines sent the retry round the Jungle Temple box (beside
    the mines in m40AR), both tries failed and the run ended.
- from the 05:48-06:06 m40AR review (4 runs; jungle 22-32s with ~18s walking, bal from the nucleus 15-20s), alpha
  06:2x, 432/432, not seen live:
  - grapple: a hop held for the feet to come down keeps its planned look while that still lands on the walk from
    where we are: the walk carried us 0.5 on and both chosen hops (1.7s, 19 blocks) were dropped, 0 hops in 4 trips.
  - grapple: a hop has to save 1s, not 1.5s (it only hops inside the temple, where the other way is the walk).
  - travel: a kept route slower than the explore pace is replayed and its start studied after the trip (at that
    pace), not planned afresh first: bal's fresh look cost ~5s and went back onto the 15.3s route (20.3s trip).
    removed the two fresh-look dry runs; landmiss no longer reaches its 3-miss rule (the replay avoids the landing).
- from the 05:00-05:11 runs (3, 212/185/192s; goblin warped 3 of 3 once both den trips were timed, 4.8-9.2s against
  9.8s): alpha 05:3x, 434/434, not seen live:
  - governor: an untimed straight leg from an area has to beat the warp by the margin (the warp had to): goblin ->
    bal was priced 9.2s against 8.0s warping, went straight, took 16.2s (the speed is learned on legs that teleport).
  - travel: a trip starting in the Goblin Queen's den drops the den's zones until 5 past its edge: bal from the den
    roof refused the first warp (it landed by the crystal) and both hop scans (17, then 55 spots dropped), 3.3s on 2
    empty rounds. not covered by a dry run.
- governor: no /warp nucleus between modules when the next area is near (150 or less, straight line): an untimed leg
  is priced at 1.6x the straight line (#16's precursor maze), a timed one (`<area>@<area it left>`, from and to both
  within 15) at what it took. after jungle it always warps (the temple can't be walked out of), so a near jungle is
  planned after the area it's near; a bal set aside, a skip and a retry far off still warp. alpha 04:58, 434/434,
  not seen live.
- goblin: the Nucleus Shortcut setting is gone, the route from the nucleus is always priced. both sides take the
  den trip timed from there last time (same king and claim spot within 15), else the plan, else the straight line at
  the den speed learned from those trips: a failed plan was priced at infinity, so the warp won whenever the king's
  plan failed (11-20: no_path 3 of 4) and lost whenever the nucleus one did (161 of 249, 11-04..11).
- from the 11-20 03:29-04:05 review (10 runs, median ~172s; 501.9s once), alpha 04:24, 434/434, not seen live:
  - divan: a detector macro taken back for standing still is handed the hunt again once our hunt digs that one
    treasure (3 times a run at most): 03:52 we kept the hunt after its stall and dug 32 treasures for the 4 tools in
    238s, ~7s each against its ~3.6s. the hand-back after our dig isn't covered by a dry run (locate_dry stops at hunt).
  - governor: bal's timer is saved when it changes (per lobby) and restored on a reload into the same lobby within
    20 min: every reload left him unknown, 57-88s at his ledge (03:06, 03:29, 03:51). baltimer snapshot()/restore().
  - storage: a page seen full while polinex's deposit has it open (no empty slot, no part stack of 2-63 of an item
    being stored) isn't listed again until the script reloads or Nuc Run restarts, like divan's empty tool storages;
    a list with every page full leaves the items and says so. /ec 7 and 8 were full, each store 6-14s for 1-3 items.
  - not done: waiting out contested bal (11-19..20: 95 of 108 contested arrivals found him, 41 of 46 even 40s+ late;
    a set-aside trip costs ~8s).
- travel: every kept IT landing is checked for floor when it's recorded, else the floor under where it stood is kept:
  an IT that landed on its target kept the target block, and precursor's goal guessed before his area loaded,
  (661, 109, 782), was kept for a landing at y 111; both replays of the new route forgot it 40 out (17.7s, 16.7s
  against 12.9s). 03:06-03:21 (4 runs) on the 03:05 set: no dive, IT onto the ledge at 1.5s (lands 2.2 off, 1s
  nudge), the detector stall hand-back fired once (03:08:53, 1.6m for 15s, last tool in 17.8s). alpha 03:26,
  432/432. seen live 03:29-03:45 (5 runs): precursor travel 7.4-8.4s after the first (11.8s), no route forgotten,
  IT stalls 2/190; runs 152-173s after the reload one.
- from the 11-20 02:11-02:34 review (m75BV, 3 runs), precursor trips 16-17s with ~4s of it routing. alpha 03:05,
  432/432, not seen live:
  - travel: an IT chain handed off at a cramped spot keeps the floor under the player, not the mid-air spot (y
    120.31): the next trip forgot every such route ("isn't floor any more", 26 precursor + 3 bal since 11-18) and
    fell back to an older one.
  - routemem: a hop-to-hop detour coming back within 30 of where it left (path 2x the straight way, 15+ saved, under
    8 up) is cut to one IT from there, warp as fallback: precursor's kept route dived to (578, 111, 705) and came back
    onto (572, 116, 681), 24 from (573, 126, 659), every replay (~1.7s).
  - routemem: an IT landing, then a walk of 16 or less that gets under half of it closer to the next hop, then that
    hop: IT onto the walk's end (precursor: the chain stopped at (568, 117, 564), then climbed 8 steps onto the ledge,
    ~2s). a kept IT hop by the Goblin Queen's den replays as its warp. on the saved routes: 5 of 20 change (both
    precursor, one divan mid-air IT then a drop, two jungle walks between IT hops).
  - divan: Polinex's detector macro standing still (same spot, same reading) for 15s since its last owed item is
    taken back and the rest hunted with our own detector (02:33: 45s at (757.5, 73, 377.5) reading 3.5m; it dug the
    item only once turned off). locate_dry NATIVE=stall.
- pathq: an ask that's long by design (the whole-trip IT chain ask, 1.5s; route studies) running to its own limit no
  longer starts a slow spell. with no cast waiting to probe, its timeout stopped all planning for the full 5s
  (11-20 m75BV: goblin and bal stood 5s each; 14x, ~70s since 11-19 00:00). travel_dry itchainslow 9.9s (14.2s
  before). alpha 02:10, 431/431, not seen live.
- from the 11-20 00:16 review (m197J), travel, alpha 00:3x, 430/430, not seen live:
  - a route planned in the background is tidied for 0.7s at most (also inside the short-warp walk asks), and short
    warps inside the Goblin Queen's den aren't asked as walks: goblin's den route stood 2-5s on 7-8 short walk asks.
  - an IT piece that drops us 5+ warps back up to where it began first (00:03 precursor fell 11 into a cave at
    (544, 82, 553), ~20s of planning from there). a fall remembered for 10s at most.
  - the every-5-uses look past a kept route is off where opts.slowExplore is false (jungle: two looks, 27-30s trips).
- goblin den (user 11-19: "IT most of the way, just inside den switch to ew + mini walks"): inside the Goblin Queen's
  den (scanner queen point r30, or the learned den) no IT is asked, swapped in, chained or cast blind; walks onto the
  goal inside it only up to 10; IT legs run to the den's edge. 11-17..19: 34 of 106 IT pieces by the queen stalled,
  23 IT asks for the goal failed (19s), 22 walk asks no_path (7s); 2 of 109 warps missed. zones.dens().
- route studies wait for 6s of no trip, not 1.5s: one started in goblin's ~2s king hand-in held the den trip's
  planning 6.8s (23:06; a study's native IT query ran 3.0s on a 1s budget). alpha 23:21, 429/429.
- divan: the detector macro giving up no longer ends the run (11-19 17:53, 18:09, 22:46: "no IT route, giving up",
  "no progress for 5 s"; each ended the whole run with 0-2 of 4 tools). the divan step takes the hunt back with what it
  dug (our own detector), and the governor starts Nuc Run again 1.5s after the takeover ended without handing back.
  Polinex's panic key (its "Macro Panic" keybind, P by default, read from its config; its chat lines never reach
  chatReceive) or a failsafe reacting in that window (a claim refused) still stops it (22:38 was a PANIC). governor/
  handback.js, dev/handback_dry.js; locate_dry NATIVE=stopped now hunts on. alpha 22:56, 428/428, not seen live.
- from the 11-19 21:52-22:24 log (m197J), travel (shared travel.js, zones.js), alpha 22:41, not seen live:
  - a fresh look past a slow kept route is judged on the way covered too (kept time x share of the way + 3s), and
    also while it plans: 22:00 bal's stood 8.7s at 142 of 183 out and ran on to 22.3s against 18.9s.
  - a jump toward an IT landing that drops us 5+ under where it began drops the next route and warps back up first
    (22:03 bal fell 16 into a pocket at (503, 108, 563), 19s of no route twice, ~41s).
  - a warp landing missed 3 times in a lobby is a refused landing there (no cast-spot ban): m197J divan's kept
    (712, 108, 431) set us back ~30 on 4 of 4 misses. barrier landings in general land fine (78 of 82).
  - near the goal (40) the IT ask waits 300ms with a route in hand, not 800ms (goblin stood 0.8s 34 out of the king).
  - a trip that ends in a walk-only zone is studied up to where the zone began, the walk inside priced as walked
    (every jungle study planned into the bomb zone and was refused).
  - IT first teleport: busy native time not counted (IT_BUSY_MAX_MS 3000); chain-ahead only from pieces 1.2s+
    (113 asks, 6 taken, 12.4s of cast waits). unloaded goals aren't learned as not standable.
  travel_dry itbusy, landmiss, explorestall, nudgefall; entry study. 427/427.
- from the 11-19 16:50-20:14 log (49 runs, m193A then m197J), travel (shared travel.js), alpha 20:54, not seen live:
  - instant transmission gets 1.5s to its first teleport (IT_FIRST_MS; a jump of 2.5+ in a tick is one), and nothing
    of ours starts on the native side until then. 58 of 73 'stopped getting closer' fails had never moved: cut at 0.9s
    while polinex was still planning or turning (first teleport median 0.53s, p95 0.84s), 14 of them with our
    chainahead/next query running, and each banned that IT target for the lobby (313 warps kept as warps).
  - a walk pressed still on a block's corner for 0.4s steps round it: our block's middle, then the open block beside it
    nearest the next node (no diagonal past a solid side), then the walk on; 2 a walk. m193A jungle pinned at
    (399.3, 117, 417.8) on (398, 117, 418) in 13 trips, up to 10s (passes only got by at z < 417.7).
  - a goal landing the etherwarp planner calls not standable from 2 starts 5+ apart is landed beside for the lobby
    (nearest landable blocks within 2, 3 a round). divan (756, 86, 332) 23x, m197J precursor (656, 117, 770) 13x.
  - kept routes doing 20+ b/s aren't looked past every 5 uses (EXPLORE_POOL_BPS): 35 such looks in m193A, none beat the
    kept route (goblin king 7.8s vs 15-28s, bal 10s vs 20-25s), ~4s a run.
  travel_dry itlatestart, corner, badgoal (itslow now 1.5s). 422/422.
- jungle grapple aim, flatter (user 11-19 "grappling has been aiming TOO high"): every hop since 14:14 was an air reel at
  tick 6 thrown up at pitch -36..-60 (the shortest reel the aim search offered, for a ~5 block hook); at -50 a degree
  of aim moves the landing ~0.5, and 4 hops were dropped after 6 re-aims at the cast. now settled hooks onto a floor at
  the anchor's column are offered too (looks solved onto it), reel 5 is allowed, the looks go flattest first and are
  scored gain - |pitch|/60 (a second per 60 degrees), and a spot keeps its runner-up looks for the safety checks and the
  recheck to fall back on. at the cast the look held is taken if it lands on the walk worth the trip, not only within 3
  of the spot. the live stairs hop (379, 114, 404) now reels at 5 at pitch ~-36 (was 6 at -46); walks unchanged
  (m193A 4.8s, m34DP 4.3s, m105BP 9.8s / 11.8s, m105AS 3.9s).
- travel route studies actually run: walker.js pumped pathq every tick as a trip, so idle never came (6 queued 16:32-16:48,
  none ran); now only a walk or warp of ours under way counts, goblin's den planning pumps as idle, and a study's result
  goes straight to the script log as [STUDY] (the module's own log is shut by then). alpha 16:47.
- travel, goblin's way to the king (user 11-19 "the route itself looks bad"): every trip off /warp nucleus replayed one
  kept route, ~300 blocks of path for 196 straight: a warp 33 out onto (502, 106, 557), 8 back to the next warp's cast
  spot, 50 west to x 462, then five 17-22 block swings east and west; 9.3s at best, 16-19s most trips. right after the
  warp every 400ms query timed out in the native slow spell, so nothing straighter was ever found to keep.
  - studied later: a trip that arrived under 12 b/s (60+ straight) has its start asked of the instant transmission and
    etherwarp planners again with a 1s budget, as idle-only pathq jobs (they start once no trip has ticked for 1.5s,
    pumped by pathq's own tick hook). a plan priced x1.2 and still 15% under the kept way's cost is kept beside it
    (replayed and failed, it's forgotten like any kept route). once per start and goal per 10 min.
  - no overshoot: skip-ahead won't land where the route then walks back toward us, and routemem rewrites a kept warp past
    the next warp's cast spot plus the walk back as a warp onto that spot.
  - a fresh look behind the kept route turned off for the trip when it gives up mid-route: left on, every route after
    it was dropped 0.5s apart for ~5s (15:26, 16:14).
  419/419. alpha, not seen live.
- claims and placing: another player standing in us (11-19 16:05 goblin: a script user on our exact claim spot, the
  crosshair on them, 12s of re-aims and no click; divan before). shared crystal.js (goblin, divan, precursor, jungle
  claims): spots someone stands on aren't planned, and at the claim a player within 1.0 of us with the crosshair off
  the box gets a random 0.6-2.4s to move (as bal's ledge, 11-17), then we walk to the nearest free claim spot 1.5+
  from them within 5 and aim again; after 2 moves the click gives up with why for the module's own retry. the nucleus
  placer does the same on the roofs (no taken roof or floor spot picked; warp to a free one). claim_crowd_dry (stays /
  leaves / follows), placer_dry CROWD=1. 418/418. alpha 16:11 (shared_crystal, placer_run), not seen live.
- bal: the wait spot outside Khazad-dûm (11-19 15:35: a trip to (304.5, 85, 400.5) failed after 26.6s, "stopped getting
  closer (4.2 blocks away)"; the native planner calls it not standable, by a red glass pane, and it was noted as the best
  spot 10 times today). spots on panes, fences, walls or bars aren't noted any more, and the outside trip counts as
  there within 5 flat / 3 up of the spot on the ground and out of Khazad-dûm. alpha, not seen live.
- travel: casts wait out a slow native side instead of freezing the game (user 11-19: the goblin freeze). every goblin
  run froze 2-5s on its first warp 4-6s after /warp nucleus (502,106,557 / 480,114,548; 507,140,725 by the king):
  etherwarpTo held the game thread ~2s with nothing of ours running, then the next tick's call 3.0s behind a
  chainahead query started in between. just before, a 400ms-budget query had taken 1.5s: the native side is busy on its
  own after a long teleport. pathq now marks it slow when a query runs 900ms+ or times out, or a cast call holds the
  game thread 600ms+, and probes it with a 5ms-budget query (async, doesn't block the game) until one comes back within
  150ms. while slow a cast waits up to 6s (CAST_SLOW_MAX_MS) and nothing of ours starts during a cast. travel_dry
  slownative: the cast waited 3.85s, no freeze. 414/414. alpha 15:27 (shared_pathq, shared_travel), not seen live.
  15:28-15:36 live: no freeze at all (was 2-5s every goblin run), but the first goblin trip's casts waited 8.1s: chain
  queries cut at their own 1s limit while instant transmission ran counted as slow. now slow is a query 1400ms+ (back
  or still running), any query back within 500ms clears it, and a cast waits 4s at most. alpha 15:38.
  15:53 live: froze again (1.3s, then 2.8s): the probe (our own block to itself) got an instant "not standable" and
  cleared the spell, and a chain query started in the same tick as the slow call. now only a route found within
  300ms clears it (the probe aims at the block the waiting cast warps onto), no query of ours starts while it's slow,
  a frozen cast call holds new queries at once, and a spell ends by itself after 5s. alpha.
- jungle grapple: one look grid scored by the walk, in place of the landing areas, the shipped hop table and the fan
  (user 11-19: "we're overcomplicating the grapple hook"). m193A (13:00, guardian 370, 117, 370) walked both trips
  16.8s with no cast: no table there, the area fan never tried the hop, and the stairs the walk climbs weren't a
  landing area. on its capture an air reel from (390.5, 119, 416.8) onto the stairs saves ~6s and holds at yaw/pitch
  +-3 and reel +-1. now the guardian walk tries every direction within 60 of the guardian's and the walk's heading
  (3 deg, pitch -45..60), one hook flight each with reels 6-14 read off it; a landing counts by the walk it skips
  (on the walk's line within 3, or the guardian's floor), and a hop is kept only if yaw +-3, pitch +-3, reel +-1 and
  pull 0.9/1.1 all still land on the walk losing at most 5 blocks. the best safe hops are rechecked from where we
  really are, 1.5s+ gain to cast. 6ms a tick, likeliest directions first, cut at 2.5s; the first search logs
  "grid search cost" (directions, ms, us a direction) since the live engine's pace is unknown (node ~20us a direction).
  the gap rule (user 11-12) is not applied on the guardian walk; the gain is. grid tests (dev/grapple_grid_dry.js,
  m193A fixture from jungle_m193A_130115.pnw): m193A 6.3s at the capture's spot both walks, m34DP 3 hops 10.2s,
  m105BP south 14.2s, east 5.7s, m29AE 5.6s, m105AS basin climb kept; grapple_dry grid mode runs the whole loop.
  removed: jungle_temple/hoptable.js, dev/jungle_hop_table.js and the area/table/lobby/climb/walk/m34dp tests (kept in
  .alpha-backups/grapple-grid-removed-20261119 with the old grapple.js). 410/410. alpha 13:33, not seen live.
- jungle grapple grid, after its first live trips (13:36-13:47 m193A, 4 walks, 2 casts both abandoned at the cast, user:
  "it seems kind of laggy when doing grapple calcs"): open ground ran 135-161us a direction, but on the stairs the
  safety checks ran inside 4-direction batches, ~35ms a tick. now the search runs in phases each held to 6ms a tick:
  the 6 deg coarse grid, then only the 3 deg directions next to a coarse hop (best first, ~1/4 the work); then safety
  checks on the 24 best landings, those whose grid neighbours the scan saw miss the walk last; then rechecks from
  where we are, each also nudged 3 deg. walk progress is arc length along the walk's line from where we stand (from
  the nearest node, one 10 behind gave "skips 18 blocks" to a 3.7 block hop). an air reel from the grid may lose
  GRID_SAFE_LOSS at the reel, as its safety check allowed (was EARLY_GIVE 2: the grid loop test never reeled). sim
  at 200us a direction: m193A 5.7s hop, worst tick 7ms; at 2ms the 2.5s cap cuts it (worst tick 20ms). m29AE grid
  case dropped (its fixture walk jumps 32 blocks to the guardian, the hop landed on that line). 410/410. alpha 13:58.
- jungle grapple: aimed from the landing back, in place of the look grid (14:00-14:03 live, m193A: 2 walks, no hop;
  on the stairs a direction cost ~7ms live, ~400x node, so the 2.5s cap covered 77-95 of ~430 and its hops failed the
  recheck 6 blocks on). most of that is the landing flight (~1.5ms: 3 body sweeps a tick). now: landing spots every 2
  along the walk ahead (8-64 out) and the guardian's floor; the pull that comes down on each is solved directly (its
  pull up is always 1.0, so the drop sets the ticks and the ticks the pull across); the yaw and pitch putting the hook
  at that anchor at reel 6-14 are solved too (hook flat travel 1.5 cos(pitch) (1-0.92^k)/0.08, thrown up or down,
  a capped axis also stretched x1.3/1.7), nudged once for the hook leaving beside the eye; up to 3 of those per spot
  get the real flight. safety checks and the recheck (aiming at the same spot again from where we are) run one flight a
  step, 6ms a tick. sim at live cost (200us a hook flight, 1.6ms a landing): m193A 2.9s, worst tick 8ms (node: m193A
  4.8s at (388.6, 119, 416.1), m34DP 4.2s, m105BP south 7.5s / east 11.7s, m105AS 3.9s; the grid had found more but
  can't run live). first search logs "aim search cost" (us a spot). alpha 14:12, not seen live.
- jungle grapple aim, the cast and the reel (14:14-14:20 live, m193A: 1 of 3 hops landed, 0.5 off). 14:17 and 14:20: the
  walk carried us 3 blocks while the look swung round, so the held look's hook went 4.9 from the planned one; the
  nudge re-aim found nothing (14:17), and at 14:20 every early reel lead was unsafe, the hook never settled, abandoned.
  now a grid hop keeps its landing spot: at the cast the held look has to land within 3 of it from where we are, else
  the spot is aimed at again from here (solved, up to 6 times) and the walk is held for that turn, as chasing the walk
  with the look never caught up on a slow turn. and within 1.5 ticks of a grid air reel's planned tick only the middle
  lead has to land (the plan proved reel +-1), not all three. griddrift test modes (TURN_TICKS 4 / 14). 412/412.
  alpha after 14:30, not seen live.
- jungle grapple aim: the walk stops for a grid hop's turn (user 11-19 "yes stop the walk for the turn"). 14:40-14:52
  live: the re-aim kept 14:40:22's hop (held look still 2.5 from the spot, landed 2.1 off), but 14:40:43, 14:48 and
  14:52 were lost the same way: planned at y113/112 at pitch -54..-60, the 0.7-0.9s turn walked us 2.5 on and 2 down
  the stairs, and no look reached the spot 3-4 above from there. now begin() stops the walk for any hop with a landing
  spot, and the cast waits up to 600ms for the slide to stop (under 0.03 b/t) before it's judged from where we are.
  griddrift harness: SLIDE_TICKS. 413/413.
- jungle grapple table: outer hops may land on keeper-side ground short of the floor (user 11-19: "if that same grapple
  was aimed more to the right, it would land much closer, potentially on the stairs"). on m101DQ's capture an air reel
  at yaw 132 (tick 8) from the 01:44 spot lands 9.7 from the guardian on keeper-side ground; tonight's look landed 26.4
  out. the builder only took landings on the floor (r7) or a shared start. now an outer landing the live areas call
  keeper-side ground counts, priced by that lobby's own walk from the landing cell to the guardian; outer ground also
  gets air reels on a coarser grid (6 deg, reel 6/8/10/12). live, a table look carries its own recorded landing
  (shipLand): that hop alone counts a landing within 1.5 of it (3 for its early/late reels) as a landing area, before
  and after the scan. 2038 hops (1799 outer, 1372 of them air), better at 452 spots (+0.45s), none worse, 642 new; the
  walk past (563.5, 120, 403.5) now has yaw 131 onto keeper ground 11.1 out (8.8s) beside the 107 chain (8.6s).
  ~24 min to build. alpha 03:05, not seen live.
- jungle grapple table: loose agreement and hook points (user 11-19: "find common grapple hook points from all loosely
  and where to aim"). a shared hop is kept when it lands safely on the floor in 3 of the 4 shared lobbies (a lobby: half
  its captures or more, the search base's own lobby required), not the same way within 1.0 in every capture
  (STRICT=1 for the old rule; live rechecks each on real blocks anyway). every entry carries its hook point
  (settled or at the reel tick, relative to the guardian, values 12-14), and live first aims straight at that point
  from where we really stand (pitch tried -6..6 round the table's, within 1.5) before the table's own look and nudges.
  m101DQ (2 captures) added as outer ground; duplicate outer hops from overlapping captures kept once. 1032 hops (was
  945; 239 shared, 206 air reels, 793 outer), better at 281 spots (+1.05s), 131 new, 9 a little worse (<=0.3s), 4
  gone. in the table test the hook-point aim got within reach 406 of 442 times (median 0.28 off) and won 14 rechecks.
  from m101DQ's (560, 120, 401) every hop still aims ~107 onto the shared start at (521, 112, 386): outer hops may only
  land on the floor or a shipped start, and none aimed further right does. ~15.5 min to build. alpha 02:18.
- jungle grapple: air stall reels (user 11-19 01:44, "aimed a little too far to the left"). m101DQ's outer hop from
  (560, 120, 401) aims onto a shared hop's start; its hook paused 2 samples in the air (0.04 b/t), was reeled there as
  stopped, then moved on 0.9: the pull capped at -3.9 x (planned -3.46) and landed 6 left of the plan on a y115 ledge,
  15.7 off the walk, no second hop from there (15.1s trip). now a stall needs 3 samples (AIR_STALL_TICKS) and its pull
  has to land safely from a tick further along its last flying motion too (AIR_RESUME_TICKS), else it waits ("stalled,
  unsafe if it moves on"). the 03:19 wall-slide test now reels later while still flying, both hops landing as before.
  alpha 01:48, not seen live.
- jungle grapple review (11-19): landed share by day 18% (11-14), 30% (11-17), 57% (11-18), 61% (11-19, 38 hops).
  tonight six hops off the ledge at (386, 111, 334) had the hook settle at (384, 109, 327), 5-7 short, each dropped and
  put down to a stale floor read. a catch on a plant (short grass etc.), or a second catch within 1.2 of an earlier
  one, is now kept solid for the hook like an unfloored one, so the search aims over it. no air reel went live after
  the 01:09 reload: the shipped one at that ledge (pitch -3, tick 7) passes on the m249S capture, kept blockers and all,
  so the hop line now says why shipped air reels lost ("shipped air reel(s) here passed over: ..."). measured
  early-reel leads since 11-14: median 0.9 ticks (expected 1.25), p10 -0.4, p90 2.4: wider than REEL_JIT 1. alpha
  01:37, not seen live.
- divan keepers: IT legs (kept, user 11-19) rescued sooner and aimed at open floor. 11-10..19 logs: ~40% of keeper legs
  fell 3+ blocks; the bad ones lost the aim onto a floor block under the keeper's alcove roof, arced high, fell to the
  lower floor (y69) and climbed back (11-18 gold -> lapis 7.6s), polinex itself giving up only after ~6.2s. same
  landing blocks either always worked (max ~2.4s) or kept failing (max 8-14s). now an IT leg that started on the floor
  and drops 3 under it, or stops closing in for 1.2s (1.8s on a climb from the treasure floor, judged after 1.5s), hands
  to the etherwarp planner; that landing, or one that took 3.5s+, is not aimed for again this lobby; keeperFloorStand
  prefers a block with nothing solid 3-8 above it. log: "dropped N under the keepers' floor", "(covered)", "not aimed
  for again this lobby". no divan harness: syntax-checked only. alpha 01:22 11-19, not seen live. 01:30: the keeper leg climbing 8+ off the
  treasure floor goes by etherwarp (user: yes), not IT (IT fell back on 21 of 22, 2.8s; the planner's 1.6s, no falls);
  log "N up to (x, y, z): etherwarp for the climb". keeper to keeper and the claim warp unchanged.
- jungle grapple: air reels (user 11-18: "aiming higher would result in better results"). a reel pulls toward the
  bobber wherever it is (0.5 a block, each axis capped at 3.9, always 1.0 up), so a hook thrown high and reeled k
  ticks after the cast pulls hard without waiting for it to land on the ground 5-8 ahead (11-18: 116 hops, hook median
  7.7 out; ones at the axis cap landed 68% vs 53%, 0.8 vs 1.3 off). a look may carry `reel`: the hook's flight at k,
  checked reeled 1 tick early and late too (REEL_JIT) into the same landing area. the table builder searches air reels
  for shared hops (pitch -45..48, ticks 3..18, gated by the base capture's live landing areas: r7 round the guardian
  let edge landings through); 945 hops (was 800), 199 air reels, better at 483 start spots (+0.46s), 158 new. the
  live search adds air looks (pitch -12/-22/-32 at ticks 6/9/12) on its first two aims; table air reels are nudged
  finer (1 yaw, 1.5 pitch, reel +-1) and keep the nudge landing nearest the plan; a planned air reel fires through
  the early reel once its landing is predicted safe, else the settled checks let go. PITCH_UP stays -10 for the
  sweeps (a -45 start took a steep 3s hop over a 4.2s one). log: "reeled in the air at tick N", "planned air reel at
  tick N, jumping at ~X". alpha 01:02 11-19, not seen live.
- travel: IT hand-offs a tick sooner. an IT piece standing within 1.5 flat of its target ends there (transmission.stop)
  instead of waiting for polinex's finished() a tick later, and a next IT piece starts in that same tick (TRIP: "N IT
  hand-off(s) in the landing tick"). the 11-18 log had each piece wait ~0.5s for its first cast, about a tick of it
  ours. harness ITLATE=1. alpha 23:02, not seen live.
- travel/pathq: game freezes on casts. the 11-18 log had 30 warp casts (all goblin) where the first etherwarpTo call
  held the game thread 0.6-4.8s, 53.6s in all: polinex plans that call behind its native mutex, and a query of ours
  (or one cancelled or timed out, which keeps running natively) still had it. the freeze also ate the 2s landing
  timeout, so the warp was cast again ("no landing ... casting again" right after each). now pathq starts nothing for
  600ms after cancelling a running query, a cast (warp or IT) waits up to 1.5s for the planner to come free with
  nothing new started meanwhile, a cast call over 150ms is logged ("held the game thread") and the landing timeout
  counts from when it returns. TRIP lines add native query counts by kind, holds and frozen time. skip-ahead's one
  warp is no longer swapped for a multi-teleport IT (22:40 goblin: a 55-block skip became 5 teleports, stalled, and
  the warp after froze 1.9s). harness modes frozencast/busycast. alpha 22:56, not seen live.
- jungle skip, corner: 4 of ~57 skips today ran the 25s out "never wedged into the corner". 21:11 sat flush at x 0.171
  (just over CORNER_FRAC 0.16) with z 0.148 for 8s: a stall of 20 ticks at x <= 0.2 now counts as wedged. 15:57,
  20:05, 20:06 hit the west wall at red's south end (z 0.93-0.96), leaned north to the +15 cap and sat 23s: still for
  30 ticks there backs off north-east (yaw 215) for 6 ticks and steers at the corner again, up to twice, then gives up
  at 3s still instead of 25s. not seen live.
- travel: chain pricing honest (22:28-22:35 live): a hand-off taught the chain pace on the whole chain's length, so
  instant hand-offs set it to 0.5 and chains looked half price (bal 21.5s, den 12-13s, precursor 8.3s). it now learns
  only from 30%+ covered, by the part covered, and never goes under 1.4 (seeded 1.8; finished chains ran 1.7-2.1x). a
  walk run within 10 of the chain's start isn't "cramped". nodes handed to nav.followPath are WALK/JUMP/ETHERWARP with a
  block (22:30 jungle's near-miss walk began on an IT node: "No enum constant", kept route dropped, 6.8s replanning). a
  far join onto a kept route starts where we stand (precursor planned the same join 7 times, staleStart 4 back).
- travel: more IT. planned climbs up to 24 (IT_UP_MAX, was 14: 16 of 35 warps 22:19-22:25 stayed warps for 14-28 up,
  planned climbs failed 0 of 5), hops asked of the IT planner out to 80 flat (was 60: goblin's den kept a 61-flat hop
  a warp that never landed in two casts, 4.4s), and no edge for chains (precursor took a ~3.2s chain over ~2.8s of
  warps and it ran cramped). 22:19-22:25: IT 58 of 93 casts (62%), 4 of 41 tracked hops failed.
- travel: a jump onto an IT hop's landing that gets within 3 of it carries the route on instead of planning afresh
  (22:08 precursor, 22:00 bal, 22:12 jungle: each landed a block low and off, jumped, then replanned, 1.5-3s each).
  22:06-22:13 live: bal's shaft drop as IT 1.4-1.5s again (was 3.8s replayed), bal 7.1-8.1s, jungle 16.7s.
- travel: an IT hop that lands on its target is kept as its target block, not where it stood (bal's shaft drop onto
  (471,61,545) planned took 1.1-1.2s x3; replayed onto where it had landed, (473,61,544), 3.8s, 3.8s, 1.6s). a chain
  lost from a spot isn't asked again for a goal within 10 (bal's stand moves 319-326 x; at 3 the same three chains
  were asked every trip). 21:58-22:01 live: jungle's zig-zag gone (zone edge in 6.7s), goblin den chain handed off
  "cramped" at 43 out, 8.2s.
- routemem: hops out and back are cut on replay: a warp or IT landing within 8 of an earlier node, after 15+ more
  blocks of hops than the straight way, is cast from that node instead (11-18 jungle, every replay: IT onto (410,114,
  422), on to (396,114,433), then a warp back onto (413,116,417)). walked-out-and-warped-back stays cutBacktracks'.
- travel: an IT ask for the goal with nothing else in hand stops at 1s, not 3s (21:49 goblin's den roof stood 3s on one
  at 33 out, then fell back anyway).
- travel: an IT chain is handed off where it gets cramped (user 11-18: bal's chain was good through the open tunnel,
  then crawled and fell 10 at (348, 96, 682) on all 3 tries): within 4 of where its plan starts a run of 8+ walk
  steps, or once it closes under 6 b/s over 1.5s. the leg so far is kept, no chain is asked from there again this
  lobby, IT stays on, and the trip plans on from there. a chain ask that times out isn't repeated from that spot (21:45
  goblin's den stood 1.5s on one every trip).
- jungle skip, corner: the back-off now fires on any 1.5s stand-still in the corner step (21:45 sat 9s south of red at
  (0.77, 1.48, 1.13), turned fully west).
- travel: chains only on a trip planned from scratch (21:35 bal's background look switched a running trip onto a 13s
  chain found with "nothing else", which gave up 12.5s later: a 20.1s trip), and a kept route is weighed by what it
  really took when that's under its price (21:39 precursor's kept route priced ~7.7s arrives in 2.5s; an 8.0s chain
  was taken). 21:35-21:41 on the length-priced build: goblin king 3.5s, chain pace learned 1.97 -> 1.82.
- travel: chain pricing fixed again (21:27 live). routemem.length counts only walking, so bal's chains priced ~2.0s
  and were taken from the nucleus and from (502,107,545): the first closed 217 blocks in 7.3s (~30 b/s, against
  ~48 b/s stitched) and stalled at 87.7 out replanning mid-fall; the second stalled 0.9s while polinex replanned it
  (361ms). chains are now priced on their full length at the hop rate times a chain pace (1.6 to start, learned from
  chains that finish), and get 2.5s before counting as stalled.
- travel: an IT hop closing in over the ground isn't stalled (21:24 bal's shaft drop rose 14 on its first hop, was cut
  at 0.9s, and the warp onto the hidden landing took 2.5s: an 11.2s trip). chains are priced by length (0.26 +
  0.022s/block, the hop-measured rate), not 0.25s per polinex teleport times the per-hop pace, which put bal's
  22-25 teleport chains at 20-30s against ~8-10s.
- travel: IT chains part way. while a piece runs, the rest of the trip is asked as one chain from where that piece
  ends (up to 3 asks a trip, one at a time), and taken on arrival there when it beats the rest of the route by the
  0.5s edge. 21:20 bal: from the nucleus polinex's chain was 25 teleports and ~58 walk steps (~40.6s against ~8.1s),
  while the tunnel past the shaft is open. a chain that loses or finds nothing isn't asked from that spot again this
  lobby; timeouts don't count.
- travel: long IT chains. past 40 out (IT_SHORT, which now only gates blind IT) the whole trip, up to 400 out, is asked
  of polinex's IT planner (1.5s) and run as one transmission.travelTo, like divan's keeper legs (user 11-18: bal's open
  tunnel). it's weighed against the route in hand, and on a trip with a kept route against that, taken unless priced
  0.5s slower (one call skips each hop's hand-off). a chain that loses, finds nothing or gives up isn't asked from that
  start to that goal again this lobby, and a kept one that gives up is forgotten. a kept IT leg over 60 replays with no
  warp fallback. goals in the jungle's bomb zone never get one; a chain into it keeps the teleports before it.
- travel: planned IT drops down to 50 (IT_PLAN_DROP, was 30): bal's 45-down drop into the shaft at (471, 61, 545) was
  the trip's slowest piece, a warp polinex couldn't see and routed as 3 warps, 1.7s every trip. 20:57-21:03: IT 67 of
  85 casts (79%), 0 failures in 51 hops; bal 6.6-7.2s.
- travel: an IT plan ending up to 3 below its warp's landing is taken when the next piece is a warp or IT (the next
  warp cast, and its IT asked, from where it ends); before a walk it still stays a warp. 20:35-20:51: IT 152 of 224
  casts (68%), 6 failures in 107 hops; 21 of the 64 kept warps were plans ending 2 below, the same 4 spots every trip
  (jungle 413,116,417, precursor 583,121,641, divan 608,134,457), each followed by a hop on down.
- bal/governor: a loadout swap or storage deposit asked while another polinex helper op of ours runs waits for it (up
  to 20s) instead of failing. 20:40 bal's kill set off the quiver-low /call jax refill; returnLoadout hit polinex's
  one-op-at-a-time lock, bal failed, the governor's swap back failed the same way and the run went on in bal's fight
  loadout; the store after the placer failed every storage list for the same reason. shared loadout.js (bal, divan).
- travel: a near-miss IT plan (walk after it) that lands on its warp's own spot is arrived there and its walk dropped.
  20:24 goblin's king trip landed on the warp's block, was judged 2 off the plan's end, jumped toward it and fell 21
  into a pit with no route out (21.8s, a retry). 20:23-20:30 on the 20:07 build: IT 73 of 105 casts (70%, was 55%),
  3 failures in 49 hops (was ~15%).
- travel (19:50 lobby, red 407,81,343: 78 IT hops, 82 warps, 75 kept as warps): kept-route IT legs onto a landing IT
  already failed onto this lobby now go as their warp (one jungle leg onto (376,110,366) failed on 4 trips running,
  the replay never checked the ban). planned IT drops down to 30 (IT_PLAN_DROP, was 14: 24 of 25 drops worked, 22
  warps stayed warps for being 15-23 down; the label said "climb"). the rest after a mixed-hop IT failure is 1s (3s
  kept 17 warps as warps; the target is banned anyway). IT plans ending up to 3 above the landing are taken and
  dropped in the walk. open-ground IT climbs at most 1 (a 7-out hop 3 up ended 2 below and fell 9 off goblin's stairs).
- grapple (user 11-18: "we aim way too low"): a hook more than 6 under the feet on a hop that lands as high or higher
  is a pit hook. 11-18 on the fitted physics, hooks 0-6 under landed 14/14 and pit hooks 12/20, all 8 failures the
  hook settling where the model didn't put it (the stair foot, 303-310,114-117,283-287 in m67BF). its saving counts at
  60% less 1.5s, live and in the table builder (grapple.js deepSave), so a higher aim wins where there is one. a hop
  down off a platform isn't a pit hook. hop table rebuilt from the same 10 captures: 800 hops (957), 581 the same, 100
  aimed higher, 22 lower, 105 dropped; the stair foot's hops average pitch 11.5 down (39.2). grapple_table_dry's
  stair foot moved a cell over (its own cell kept only the 36-down hook).
- travel: an IT plan ending up to 8 flat / 1.5 up or down off its warp's landing is taken: IT to where it ends, then
  walk the rest (17:17 goblin's king trip kept 3 of 5 warps for "lands off"; rejected plans now log how far off).
  travel_dry itnear. a fresh look at a kept route gives up when 3s behind it while moving, not only when it next
  plans (17:24 goblin: the look ran 22.7s against 9.3s kept).
- travel (user 11-18: fix the hand-offs instead of keeping climbs off IT): IT hops are judged on getting closer, not on
  the planned teleport count. one that hasn't closed 1 block in 0.9s has stalled (16:34 goblin's +10 hop never
  teleported and walked off sideways, dropped at 2.4s); one that keeps closing runs on, up to 60ms a block (16:36
  divan's +7 hop teleported every ~0.25s and was cut off at 2.4s still closing). the hand-off goes on from where the
  IT left us: past its landing by 3, no fallback warp; otherwise the warp is cast from there, not walked back to its
  old cast spot. climbs go back to IT up to 14 (planner-checked; successful climbs median 0.5-0.7s like a warp),
  climbing IT routes priced 0.2s up. travel_dry itcreep, itslow now 0.9s, itclimb as IT.
- travel (user 11-18: "ends an IT phase with a warp, then IT again, then a warp on the last point", confirmed 16:33-16:36
  goblin and divan): each switch was an IT hop failing to its warp. 2,423 logged hops: level 2% failed (0.55s each),
  down 4+ 4%, up 2-4 12%, up 4-8 12%, up 8+ 13% (1.29s each), a failure ~3.0s to the fallback warp landing. no IT hop
  now climbs more than 2: warp swaps, walk swaps, mixing and kept IT nodes (replayed as their warp, 16:34/16:36 the
  kept +10 IT onto the king's platform stalled 2.4s and 3.1s); IT routes to the goal that climb are priced 0.6s up.
  travel_dry itclimb.
- travel: background IT asks are dropped after 1s and when the route changes; a mixing ask only gets what's left of
  mixing's 700ms (16:28-16:36 goblin's den trips stood 3.5-4.0s before moving, 1.6-1.9s before). the IT line counts
  teleports, not the walk steps between them ("27 teleport(s), ~12.6s" for a 1.8s hop), and swapped hops are priced
  in the pace learner's units.
- precursor (a player's log 11-18): in reach of Professor Robot now needs to be under 4 off his height too. 16:12 travel
  called the roof 9 over his spot arrived (flat distance only), then 38 aims never landed on him through it over 3
  tries x3; now that's travelled again (2 at most), as goblin does for the king. hand-ins from 3 over still count.
  robot_dry roof.
- precursor: "You have already placed the Sapphire Crystal!" / "Come back when you need to collect it again!" ends
  the run at the first click, left for later (16:26: 9 clicks over 14s, ~110s after his last hand-in, the tab list
  saying Sapphire missing). robot_dry placed.
- travel (user 11-18: IT mainly, etherwarp on major shortcuts, walking to get into place): a planned warp about to be
  cast goes as instant transmission when the hop is 6-45 out, at most 3 up or 6 down, the straight line is open and
  there's ground within 4 under it all the way. the warp stays its fallback if IT gives up. warps are kept for climbs,
  longer hops, closed lines, gaps, and the last landing onto the goal. 11-16..18 logs: IT 13 blocks 0.55s, 26 0.81s,
  43 1.23s against a warp's ~0.6s, so the long open hops cost up to ~0.6s more each. travel_dry itopen.
- travel (16:03-16:09 live: 1 swap in ~60 warps, IT 23% of casts as before; 40 of the warps were 3-12 up or down and
  the straight-line test is strict for the Hollows): the next warp is also asked of polinex's own IT planner while
  the piece before it runs (a route's first warp waits up to 300ms for it). a planned route of at most 5 teleports
  that lands within 4 flat / 1.5 up or down of the warp's landing, never turning back, takes it, up to 14 up or down.
  each warp left as a warp logs why ("staying a warp, (x, y, z): ..."). travel_dry itbent.
- travel: an IT hop with its warp in hand that gives up bans IT onto that spot for the lobby and rests IT 3s, not 15s
  (16:15 goblin: one 12-block hop by the den gave up and the next 7 warps stayed warps). 16:15-16:20 in m67BF with
  the planner swap: IT 27 of 46 casts (was 23-25%), swapped 30-55 block hops 0.3-0.8s; travel times flat or a little
  lower (goblin to the king 18.9s -> 16.4/15.6s, bal 8.2 -> 6.6/5.4s), small samples.
- travel (user 11-18: a lot of the Hollows is bob-ombed out, IT most of the way): a walk stretch of 12 or more is asked
  of polinex's IT planner while the piece before it runs (a route's first one waits up to 300ms). taken when the
  logs' IT time (0.26s + 0.022s a block) beats the walk by 0.5s: IT onto the walk's last node outside any no-landing
  or no-cast zone and, on the walk onto the goal, still 10 out; the rest is walked into place. the walk is the
  fallback if IT gives up. jungle's bomb zone stays walk only. 16:21 jungle walked 17.1s of a 23.1s trip, ~2.6s of
  it open ground before the temple. travel_dry itwalk: a 69-block walk (~6.7s) arrives in 2.8s.
- travel: instant transmission that finishes without moving is a failure (blind: not tried from there again this
  lobby, 15s without IT), no longer a landing within 4 (11-18 15:37 bal: 3 short of the stand, 23 casts in 3.3s
  until paused, and the learnt whole-trip IT pace dragged to its floor). a walk of 10 or less to the goal is taken
  without asking IT, and no whole-trip IT under 6. travel_dry itstill (old code: 17 casts, stalled 20s), itshort.
- travel: mixing IT into a warp route stops asking after 700ms (11-18 goblin stood 2.2s and 3.3s there with the warp
  route in hand).
- travel: a kept route under way isn't dropped for walking through a dead end when the zones change (11-18 goblin: run
  1's route replayed, cut to its big warps, dropped 3s in when the queen's point moved, ~10s lost finding a way).
- goblin: with the king's area unloaded the travel landing is his own floor block, not the one under it (11-18: every
  etherwarp ask from 174 out said "not standable" until his area loaded at 72).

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
