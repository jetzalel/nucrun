# Bal module (Nucleus run)

Magma Fields: get onto Bal's barrier cage, wait for him to spawn, shoot him with a bow until he dies, then
claim the Topaz crystal from the cage roof. Grep `latest.log` for `[BAL]`.

## Files

| File | What it does |
|---|---|
| `main.js` | Cage anchor, Bal tracking, modules and the run (travel → wait → fight → claim); parts by topic in `main/` |
| `crystal.js` | Shared crystal box claim (`src/shared/`) |
| `walker.js` | Shared walking and etherwarp helpers (`src/shared/`) |
| `loadout.js` | Shared Loadout Swap wrapper (`src/shared/`) |
| `instantrot.js` | Shared: holds Polinex's Instant Rotations off at the ledge (`src/shared/`) |
| `travel.js` | Shared nuc run travel (`src/shared/`) |
| `runstat.js` | Shared run stats: step times, `SUMMARY` line, on-screen status, retry budget (`src/shared/`) |

## Modules

- **Bal Waypoints**: finds the cage.
- **Bal Starter**: the run. Settings: **Weapon Slot** (hotbar slot of your bow; if it holds no bow the first
  bow in the hotbar is used; **use a shortbow**, the run holds right click) and **Wither Cloak** (on: keep the
  creeper veil on during the fight; turn off if you don't have a Wither Cloak Sword).
  **Loadout Swap** (off) with **Fight Loadout** / **Return Loadout** (1-12): once on the ledge it swaps to the fight
  loadout through Polinex's native `helper.loadout` swap, and swaps to the return loadout after Bal dies, before
  the claim. Each swap waits for the helper's completion; a failed swap stops the run. The veil is left to expire
  before the return swap, since toggling it could switch it on again. `LOADOUT` lines.
- **The wait's look** (user 11-23): eyes stay on his spawn, off its exact middle by a random bit that moves every
  20-90s; one rotation per target, no glances at players or the cave. Down the hole it looks up at his spawn.
- **Hole trips** (user 11-23): down the hole under his spawn with no cube of his in sight, on a player within 4 of it for 4-8s,
  a shake 6-10s old, his spawn particles, or 20-45s of nothing. Stays 45-75s (longer while players are down there,
  150s at most); the next trip on nothing waits longer each time (25-40s, 50-75s, 75-110s), no cap, 10-20s between any
  two. Counted per lobby, through macro restarts, back to 0 once his cube is seen from the ledge. Never after he grew
  in the last 30s. `PIT` lines say each trip's trigger, stay, players, first sign, hp and result.
- **Tags**: only `[Lv263]` or a ❤ is him; `[Lv100] Bal` is a pet; any other level is logged (`TAG`) and not acted on.
- **State**: `STATE` lines (absent / signs, no cube / dormant / growing / present / size unknown / up / dead) with the
  source and how old each sign is. `PKT` his cube sent or removed by the server, `SIGNS` sounds and boss bar (log only).
- **Kill Yogs While Waiting** (off by default, user 11-22): while the run waits for Bal (dormant, the shake line,
  his spawn particles, and while he grows on his spawn) and nothing else is left to do, it aims at the nearest visible
  yog within 40 blocks (a magma cube with more hp than Bal can have) and holds right click with the bow. While he
  grows it stops 2s before his full size (`run.growFullAt` from the hp steps), so the bow is back on him for the
  fight; a mid-size first reading with no grow step seen yet doesn't hunt. "Nothing else to do" comes from the
  governor (`globalThis.__nucBalAlone`): every crystal other than Bal done, found or placed, or the governor chose to
  stay at his ledge over leaving for the rest (`status().balStaying`, its `BAL ... staying` line); with no governor
  signal set it's true. `YOG not hunting yogs: <why>` says why when it isn't hunting. Yog shots don't count toward Bal's fight (their own `run.yogHolding`). `YOG` lines.
- **Death from packets**: the server's teleport / position sync packets for his cube are read; one landing him on his
  spawn block from 3+ out is his death teleport (`PKT` and `BOSS ... (teleport packet)` lines), the tick reads stay as
  the fallback.
- **Instant Rotations** (Blatant Etherwarp mode only): if Polinex's **Instant Rotations** module is on, the run
  switches it off once it reaches Bal (any step past travel) and back on when the Bal run ends (only if it switched
  it off), through the shared `instantrot.js`. Outside blatant mode it's never touched. In blatant mode the
  governor keeps it on the rest of the time (and back off after the run if it was off before). A run that never finished (reload, crash) leaves store key
  `balInstantRotations`, and the next load switches the module back on. `ROT` lines.

## Geometry (verified in game 2026-10-17)

- Polinex's Bal detection drifts and tracks a barrier in the cage, **not Bal**. The run anchors on the
  barrier cage itself: a solid barrier box 11 x 11 x 13 (e.g. x687-697 y41-53 z668-678, anchor 692 41 673).
- Stand: cage roof, on the edge row closest to Bal, any block -5..5 along it, block centre (+z edge = anchor +
  `(random -5..5, 13, 5)`). Reached by shared travel. Shooting across the roof, the Topaz crystal on it blocks arrows.
  The edge comes from his remembered cube if it's loaded, else his spawn block (the +z edge). Mid-fight, once he's
  3+ blocks further past another edge than ours for 1.5 s (5 s apart at most, never while he's dying), the run
  travels to a fresh random block on that edge and goes straight back to the fight. `SHIFT` lines.
- Bal's spawn block = anchor + `(2, 0, 16)` (same in both lobbies measured).
- Claim: left click the roof block 2 in from the stand block's edge and up to 2 toward the middle along it.

## Bal's lifecycle (from logs)

- One persistent `magma_cube` per lobby, tagged `[Lv263] Bal ???❤` (the tag only loads close up; small magma
  cubes near him are Yogs). Vanilla hp = size²: 0.1 while dormant on his spawn block.
- "The ground starts to shake and the lava bubbles..." → he grows to 676-784 hp and keeps full hp all fight.
- On death he walks back to his spawn block and shrinks (676 → 576 → ... → 0.1). There is no death message to
  rely on, and the kill chat only shows to whoever lands the kill.

## The run

1. **travel**: shared `travel.js` onto the roof stand spot. From the nucleus `nav.walkTo` can't path into Magma
   Fields, so the bridge hops onto scanned standable blocks until the planner takes over.
2. **wait**: lock onto Bal (remembered cube id → cube under the "Bal" tag → magma cube on the spawn block or
   one with 400+ max hp within 40 of it). A magma cube over 900 hp is never Bal (his max is 784): a Yog near his
   spawn read 1024 and was shot for 50 s before this check, so those are ruled out for the lobby. He's up once he's size 25 or more (hp 625+, user: a
   smaller Bal is usually someone else's kill already shrinking) and he's either off his spawn block (already
   fighting) or his hp hasn't changed for 2 s (done growing), or he reaches his full size. A death teleport seen
   while waiting (below) blocks a start until he grows again. While his hp climbs on his spawn block
   the run is in a separate **grow** step. Each hp step on the spawn block is also read as his phase (growing,
   shrinking or dormant on arrival, with times) and signalled to the Nuc Run governor, which stays or comes back later.
   Tracking starts as soon as his cube loads, during travel and the loadout swap too. 0.1 hp is dormant; 1 is a size
   he passes growing and shrinking, so it waits for the next step. Already full on his spawn block: fight at once.
   No time limit while the tab list says Topaz is still needed (or doesn't show it); once Topaz is found or placed,
   it stops after 180 s with no Bal.
3. **fight**: bow in hand, aim at him and hold right click while the aim is on him (within 6°), so a shortbow fires
   on its own. Right click is let go whenever the aim is off, for each cloak use, and the moment he dies
   (**disengage**, before the veil goes off, the return loadout swap and the claim). Ends when he teleports onto his spawn block (killed
   anywhere, he snaps there: a 3+ block jump at 10+ b/s landing within 2 of it), when his hp drops to a whole size²
   below the fight max and keeps shrinking (arrow damage leaves fractions, which don't count), or when his cube and
   tag are both gone for 3 s. The claim clicks a roof barrier of the cage (the Topaz crystal's box) picked from the stand.
   A death before we fired a shot goes back to waiting (the crystal only goes to players who hit him).
   With **Wither Cloak** on and a Wither Cloak Sword in the hotbar, the run casts the creeper veil as soon as it's on
   the ledge, before Bal is up: it lets go of right click, holds the sword for ~120 ms, right clicks it, then goes
   back to the bow (a right click with the sword in hand toggles the veil; `player.useItem` never switched it on).
   The veil gets around his hit cooldown, lasts 10 s at most and has a 10 s cooldown from switching it on, so it's
   cast again every ~10.4 s through the fight. The first arrow waits for it (5 s at most once he's up). "On" is read
   from chat, the action bar or its six charged creepers around you, and whichever showed is remembered; once one is
   known, a click with no sign is clicked again (3 times). With no sign ever seen, it's taken as on. A cooldown reply
   waits out its seconds. Nothing is used after he dies, and it's left to run out at the end (`CLOAK` lines).
4. **claim**: face the roof block and left click until `CRYSTAL FOUND` (`already obtained this Crystal` = done): up to
   3 clicks, the next 2.5 s after one goes unanswered (lag swallowed a first click once).

## Untested in game

- Holding right click with `player.setKey("use", true)`: whether a held shortbow keeps firing (the dry run assumes
  one arrow per tick held). `SHOOT holding right click` lines count the holds.
- Loadout Swap: native GearSwapper completion and failure handling have dry-run coverage, but need an in-game check.
- The Wither Cloak cast (hold, right click, swap back) and which sign of the veil shows: chat lines assumed
  `Creeper Veil Activated!` / `De-activated!`, the action bar, or its charged creepers. A cooldown line is assumed
  to contain `on cooldown` (with its seconds, e.g. `3s`, if present).
- Instant Rotations off for the fight: found as a toggle module in `polinex/config.json`, switched through
  `module.get("Instant Rotations").setEnabled()`; check the `ROT` lines in game.
- The full travel from the nucleus to the roof.
- The roof claim block (taken from screenshots, assumed to be the roof block under the stand row).

## Retries, status line, summary

Retries (up to 2 per run, `RETRY` in `latest.log`): travel goes again, and losing him before a shot goes back to waiting. Stops you or the game cause (toggled off, death, world change, low health) and missing items never retry. While it runs, a status line at the top of the screen shows the step and times; each run ends with one `SUMMARY` line in `latest.log`.
