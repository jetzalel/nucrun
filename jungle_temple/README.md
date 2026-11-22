# Jungle module (Nucleus run)

Crystal Hollows Jungle Temple, fully automated: hand the Jungle Key to the door guardian,
etherwarp to the skip start, armadillo clip through the temple wall, claim the Amethyst crystal.
First full hands-off loop: 2026-10-14, about 19 s from inside the temple to "✦ CRYSTAL FOUND".

## Files

| File | What it does |
|---|---|
| `main.js` | Temple waypoints (from Mado's Nucleus Utilities), module toggles, event hooks |
| `run.js` | **Jungle Temple Run**: guardian → key → etherwarp green → orange → hands off to the skip |
| `skip.js` | Armadillo wall clip and the crystal claim |
| `trace.js` | `[JTS]` debug trace in `latest.log` |
| `travel.js` | Shared nuc run travel (identical copy in every module) |
| `runstat.js` | Shared run stats: step times, `SUMMARY` line, on-screen status, retry budget (identical copy in every module) |
| `locate.js` | Shared structure scanner anchor + locate (identical copy in every module that uses it) |
| `temple.js` | Are we inside the temple: the trips there use the planner until then and only walk inside |
| `waysin.js` | The temple's quickest way in, kept per guardian origin and in the store: where the trip last stood outside the no-cast zone and how long the walk in took; the next trip aims for the quickest (`WAYIN` lines) |
| `instantrot.js` | Shared (identical in Bal): Polinex's **Instant Rotations** held off in blatant mode. Jungle holds it off once a run or skip is inside the temple's no-ability zone (`temple.inside()`) and lets go when neither is running (`ROT` lines) |
| `grab.js` | **Jungle Grabber**: `/gfs`, else a bazaar insta-buy, then the swap into its hotbar slot (this module's own copy) |
| `skip.js` | the skip, run by Jungle Temple Run: orange → armadillo clip → fall → crystal claim |
| `trace.js` | `[JTS]` debug trace in `latest.log`, riding detection, pet/rod state, chat buffer |

Stub tests (fake Polinex globals) live outside the scripts folder so Polinex doesn't scan them:
`polinex/script-dev/jungle_temple/` — `node dry2.js <script dir>` (skip), `node dry_run.js <script dir> [hidden]`
(full run, `hidden` = guardian not loaded at start), `python3 summarize.py <extracted log>` (timeline).
They're crude (no walls, instant clips); in-game logs are the real test.

## Modules (QOL category)

- **Jungle Temple Waypoints** — main module; must be on, its toggle gates every hook in the script.
  Auto-places once both Kalhuiki Door Guardians are loaded, or straight from Polinex's structure scanner
  ("Jungle Temple") once the offset has been measured (see Finding the temple), and re-places itself in a new lobby.
  Setting: Show Anchor.
  Waypoints persist across script reloads (`script.set("origin")`).
  A restored origin is checked against this lobby's structure scanner and replaced if it's from another lobby.
- **Jungle Temple Run** — start anywhere in/near the temple. Moves a Jungle Key from the main inventory into the
  hotbar when needed, and needs an etherwarp item.
- **Jungle Grabber** (off by default), **Key Amount** (1-10) and **Key Slot** (1-9, default 7): first thing the run
  does, before it moves. Carrying a Jungle Key already: no fetch. Otherwise `/gfs jungle_key <amount>`, and only if
  nothing comes out of the sacks an insta-buy of the amount (max 1.5x the bazaar price). The item is then swapped
  into the chosen hotbar slot with `inventory.moveToHotbar`. A failed grab still starts the run, whose own item
  check says what's missing.
  It hands over to the skip (`skip.js`) at the orange block and stays on until the skip ends; turning it off stops
  either. The High Ping Retry setting was removed (2026-11-04, user).
  The separate Skip and Skip Recorder toggles are gone (2026-10-20, user).

## Finding the temple

Polinex's structure scanner point for the temple is fixed relative to the temple, so the origin = scanner point +
an offset. The offset is measured the first time the guardians load (`[JTS] ANCHOR ...` in `latest.log`) and saved
for good (`script.set("structureOffset")`); every later lobby places the waypoints from the scanner alone, and the
guardians replace that estimate when they load. Before the first measurement, starting the run with no waypoints
travels (`locate.js`) to the scanner's temple until the guardians load.

## Geometry

Temples face the same way in every lobby (verified in 3 lobbies), so everything is stored relative to a reference:

- Waypoints are offsets from the **origin** = feet block of the higher-X Kalhuiki Door Guardian
  (the mob, not its nametag stand): green `(3, 8, 63)`, orange `(29, -32, 65)`, red `(29, -32, 48)`.
- Red is a solid floor block; standing on it is `red.y + 1`. "rel" positions in logs are offsets from red.
- Crystal: an 11x13x11 barrier box at the structure scanner point + `(50, -42, 15)` (`crystal.js`); red +
  `(-10.648, -9, -0.639)` is only where the run looks while falling in and searches for the box if the scanner has none.

## The skip, step by step

1. **walk** — `nav.walkTo` to the stand point rel `(0.42, 1.685)`. Released early so momentum coasts onto it
   (`player.predictStop()` simulates the rest position after releasing movement input; when it returns null the walk
   continues). The mount look and rod switch start while coasting.
   Do NOT walk a straight line here: a step ~1.2 blocks past
   orange made a straight walk slide west and fall 8 blocks; nav's "curve" routes around it.
2. **mount** — rod cast swaps Mole → Armadillo (Autopet rule on cast; reel does nothing), click the pet to ride.
   Yaw 170.6 / pitch 55.8. The pet spawns as an unnamed Zombie (hitbox) + Armor Stand; either under the
   crosshair works. Waits 0.26 s for it to drift under the crosshair, then tilts pitch only (≤ 25°) toward it.
3. **corner** — W + jump spam, steer at rel `(0.139, 0.58)` on the west wall, turns only ever go west (never
   below yaw 92). Done when against the west wall (x frac ≤ 0.16) with z frac ≤ **0.6**, at riding height.
   Clips worked from z 0.31–0.705; a wedge at 0.87 slipped into the wrong wall block, so 0.6 is the safe cutoff.
   Armadillo movement is server-paced (moves on ~3 s resyncs), which is most of the variance.
4. **face** — yaw 90, pitch 48–54. **swapMole** — cast → Mole, the server sets you back, you slip into the wall
   block west of red (checked: wrong block = stop). Rod is reeled while slipping.
5. **ride** — cast + click to remount inside the wall. **push** — reel, then hold W + spam space (never tap W)
   until x ≤ red.x − 0.76 (pins at −0.765 or −0.861). Swapping before that snaps you back into the wall.
6. **mole2** — cast → Mole drops you into the temple. **land** — turn toward the crystal spot mid-fall.
7. **toCrystal** — finds the crystal box, plans the cheapest floor block in reach of it from where you landed, then
   a straight W walk (the 3-block drop is fine), coast release, nav fallback after a 0.5 s stall or 6 s. Stops as
   soon as a barrier is within 3.5 blocks. **claim** — aim at the nearest barrier visible from there (jump click only
   if nothing is in reach standing), left click with the crosshair on the box; success chat `✦ CRYSTAL FOUND (n/5)`,
   refusal `You haven't earned this Crystal!` (key not handed in). The manual-style claim logged 2026-10-22 clicked
   337 75 329 on the box's +z face from 1.4 out.

Clicks must be rapid (150–260 ms gaps). Never turn to chase the pet; yaw stays fixed, pitch may vary.

## The run (run.js)

Key search matches name or SkyBlock id `jungle key` in all 36 slots. A key in the main inventory is moved into the
hotbar before travel. No key at all is
fine if the door is already open (key handed in earlier this lobby): the run clicks the guardian once to check.
The guardian is the NPC player standing on the origin, picked by position (its nametag stand only loads within ~24 and
any name can be on it): unless it is within 24 at the start, shared travel (`travel.js`) goes all the way to its spot first.
The trip to the guardian uses the full planner (walk + etherwarp + IT) up to a range around the temple, and only a
plain walk inside it (`noWarpZone`, `TEMPLE_BOX` + `NO_WARP_RANGE` in `run.js`). The server refuses teleports *into*
the temple, not out of it: warps from inside out to the east went through, every one aiming inside was refused. So
warps aim for a floor just outside the range, and inside it the walk is planned without warps and followed with
`nav.followPath`. `nav.walkTo` there fired Instant Transmission (Pathfinding Engine setting) and threw the run back out
east, ~80 s of ping-pong at the door. Item uses inside are dropped and the AOTE is swapped out of hand.
The box is measured from the guardian origin over 10 lobbies' entry lines and refusals (x -8..74, z -48..62).
The trip to the temple before the guardians are logged (no origin yet) still goes by `temple.js`: planner until the
temple says we're inside, then walk only (`[JTS] TEMPLE` lines). In: `You are entering the jungle temple, ...` (instant). A
`You cannot use this item here!` during a trip also keeps that trip walking to its end: the no-teleport zone starts a
little before the entry line, and it covers a trip that starts inside. Out: the tablist `Speed:` rising above its
lowest reading since the line (it lags the real speed by a second or so), or a world change. Never by distance: the
scanner's temple point sits at its edge (entered 102 blocks from it, orange is 78 out). The guardian → green →
orange warps and the orange → red walk don't use it.
Key handoff: face + right click; if the crosshair misses the NPC, `entity.interact(id)` (used in the first loop).
Accept chat: `[NPC] Kalhuiki Door Guardian: A Jungle Key! I will open the door for you.`
Already open: `[NPC] Kalhuiki Door Guardian: The door is open, go in!` counts as accepted (no key used).
Etherwarp: `etherwarp.pathfindTo(block)` every tick until it returns true (~0.6 s per hop), then `skip.start()`.
The guardian stands inside the temple's no-teleport zone (`You cannot use this item here!`); green is just outside it.
Green always walks 4 blocks toward the waypoint before its first warp (out of the zone). A failed warp walks 4 more
blocks and tries again, twice, then walks the rest of the way (`WARP` lines). Orange starts from green, so it warps
first (green sits on a ledge above it).

## Polinex API gotchas found here

- `player.yaw()` is not normalised (−190 for 170); wrap before comparing.
- `nav.followPath` throws `... is not an enum class` even with nodes from `nav.findPath` — unusable.
- `world.canWalkBetween` ignores height (misses steps/drops).
- `rotation.general*IsDone()` can report done on the tick a target is set; wait a couple of ticks.
- `player.rightClick()` sends its packets a tick later; read packet counters before clicking.
- `player.vehicle()` supplies the ride state. Rod use packets classify cast/reel until a steady `player.fishingHook()`
  disagrees; Autopet chat supplies the pet immediately, with `skyblock.pet()` as the fallback.
- Pausing Polinex doesn't stop a script; toggle the module off. Safety stops: health < 10, > 4 blocks from red
  during the clip steps, step timeouts, wrong wall block.
- Chat from the network thread: only set flags there, act in tick.

## Safety stops worth knowing

Run refuses if it cannot move the key into the hotbar or has no etherwarp item. Skip refuses > 5 blocks from orange. Any step timing out,
the push not reaching deep into the wall (stays mounted rather than swapping you into the wall to suffocate),
or a clip landing in the wrong block ends the run with the reason in chat and `latest.log` (`[JTS]` lines).

## Retries, status line, summary

Retries (up to 2 per run, `RETRY` in `latest.log`): a failed trip or walk to the guardian finds him again, a key he didn't take walks back to him, a failed green/orange warp tries that warp again. The skip itself never retries. Stops you or the game cause (toggled off, death, world change, low health) and missing items never retry. While it runs, a status line at the top of the screen shows the step and times; each run ends with one `SUMMARY` line in `latest.log`.
