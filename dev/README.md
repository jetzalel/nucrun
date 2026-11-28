# Dry-run harnesses

Small Node.js programs that pretend to be Polinex and the game, load a module's real files, and run them tick by
tick in a fake world. They catch logic mistakes (a wrong step, a stale flag, a chat line that isn't recognised)
before a change reaches the game. They can't catch terrain or lag problems, so in-game testing still decides.

## Running them

Needs [Node.js](https://nodejs.org) (any recent version). From the repo root:

```
node dev/run_all.js
```

`node dev/run_all.js travel` runs only the scenarios whose label contains `travel`.

The harnesses read `src/` through `dev/.view/` (`dev/view.js`, rebuilt by every `run_all`): one folder per area under
its old standalone name (`jungle_temple/`, `precursor_city/`, `goblin_holdout/`, `mines_of_divan/`, `bal_starter/`,
`crystal_placer/`, `governor/`), holding the area's files and every shared one with `// #include` lines expanded. To
run one harness by hand, build the view first: `node dev/view.js`, then e.g. `node dev/goblin_dry.js dev/.view/goblin_holdout`.

For a refactor, compare whole outputs, not only the checks: `dev/golden.sh <dir>` saves every scenario's output with
`Math.random` seeded (`dev/seed_random.js`) and wall-clock readings masked; `dev/golden.sh <dir> <baseline dir>` also
diffs it against an earlier run (`<dir>.diff`). Two runs of the same code match exactly.

It runs every scenario and prints `PASS` / `FAIL` per line, with what was expected when something fails. Run it
before testing a change in game, and add a scenario when a bug gets fixed so it stays fixed.

## The harnesses

| File | What it fakes |
| --- | --- |
| `travel_dry.js` | The shared travel (`travel.js` + `zones`, `pathq`, `routemem`, `terrain`) on a flat floor loaded within 96: warps in range, legs part way from the recorded terrain, no etherwarp item, the queen's den on the line, a goal in the fitted temple box or the scanner's bomb zone, refused teleports, a replayed route, walk only mid-trip, a dead end, Polinex's own planner as the last resort, nothing loaded ahead, mana read from `skyblock.mana()` (`MANA_LAG=1` reads it half a second late), instant transmission (`itgoal` planned, `itblind` whole trip, `itfail` gives up, `itzone` by the temple box, `itmix` swapped in for warps), warps that swing out and back (`bounce`) |
| `fake_travel.js` | Not a harness: adds the planner calls shared travel makes (`findPathAsync`, `followPath`, `etherwarpTo`) on top of a harness's own `nav` / `etherwarp` fakes. `etherRange` hands warp queries past it to the harness's own planner |
| `fake_polinex.js` | Not a harness: required first by every harness, fills in Polinex APIs the harness doesn't fake (`skyblock.mana` / `lobby`, `transmission` with no item, `scan`, `entity.players`, `setting.tab`, ...) with defaults that keep the old behaviour. `fakePolinex.lobby("mini2B")` changes server |
| `grapple_dry.js` | `src/jungle/grapple.js` on a straight walk over flat ground, played by the module's own hook and flight physics: a hop that lands, a refused hook, reels with no pull, hops not allowed, no hook |
| `profit_dry.js` | The governor's profit tracking (`src/governor/profit.js`): the nucleus loot bundle, claim costs kept through a reload or a new tracker session, the Bal pet, the Divan's Alloy RNG meter share and payout, profit per run and lifetime |
| `ahead_dry.js` | Shared travel's planning ahead at the nucleus: the settle after a warp or world load, only the areas still to do, none with the macro off |
| `baltimer_dry.js` | `src/governor/baltimer.js`: contested lobbies, and learning how fast others kill Bal |
| `box_dry.js` | `crystal.js` on a voxel world: finding the barrier box and choosing where to claim from |
| `claim_crowd_dry.js` | A crystal claim with another player standing in us |
| `crystal_dry.js` | Precursor run: the walk to the crystal's box parks short |
| `deposit_dry.js` | `src/governor/deposit.js` and the storage menu (`deposit_editor.js`) |
| `governor_dry.js` | The real governor, planner and Bal timer with fake modules and a fake clock; `mount` loads the built `nuc_run/` |
| `grab_dry.js` | A module's `grab.js`: sacks, then bazaar, then the hotbar swap |
| `grapple_grid_dry.js` | The grapple look grid on captured walks to the Jungle guardian (`fixtures/`) |
| `grapple_selection_dry.js` | Which grapple angle is picked when the highest gain isn't safe |
| `handback_dry.js` | What happens after a detector-macro takeover ends without handing back |
| `jungle_trace_dry.js` | Event timing for the Jungle skip's pet and rod decisions |
| `menugate_dry.js` | `src/governor/menugate.js`: a module is dropped while a menu is up |
| `planner_dry.js` | The governor planner's per-area leg times |
| `routemem_dry.js` | `routemem.js`'s trims on recorded routes |
| `routemem_reload_dry.js` | Kept routes across a script reload and a lobby change |
| `skip_floor_dry.js` | Where the Jungle skip stands and wedges for different floor heights |
| `strides_dry.js` | `src/jungle/strides.js` against vanilla sprint-jump physics |
| `terrain_deep_dry.js` | `terrain.search` from the nucleus down through a cave |
| `terrain_reader_dry.js` | The terrain bulk reader copies each chunk once |
| `tunnel_dry.js` | When the walker's instant transmission on a climb goes through |
| `walker_dry.js` | The shared walker against a fake async planner |
| `zones_dry.js` | `zones.js` on its own: the temple's box as trips see it |
| `temple_dry.js` | `src/jungle/temple.js`: in on the entry line or a refused warp (that trip only), out on the tablist speed rising or a lobby change |
| `warp_dry.js` | Jungle run: key hand-in, the 4-block step out, then the green warp refused until you've walked N blocks toward it |
| `door_dry.js` | Jungle run: the guardian accepts the key, or says the door is already open |
| `robot_dry.js` | Precursor run: Professor Robot takes the apparatus, says it's already done, or neither |
| `goblin_dry.js` | Goblin run: starts under the king's platform, the planner fails once, "You must hurry!", den ~125 out. `GOBLIN_SILENT=12` makes the king ignore the first 12 clicks. `GOBLIN_ROUTE`: unset = `nav.followPath` throws (shared travel to the den), `follow` = the planned den route is followed, `nuc` = the route from the king detours so `/warp nucleus` wins, `nucoff` = same with Nucleus Shortcut off |
| `placer_dry.js` | Crystal placer on the real slot layout (five columns of 3 stands, text only within 15 blocks, a box of barriers at y 111-112 that takes the clicks, a pit under each slot, the Aspect of the Void in hand): Sapphire not collected, Jade already placed. `far` starts 127 blocks out |
| `bal_dry.js` | Bal: a Yog (1024 hp) near his spawn. `NOTAG=1` without his nametag, `ONLYYOG=1` with Bal not loaded, `NOTEARNED=1` every claim click not earned (`late`: only the first) |
| `debuglog_dry.js` | `src/governor/debuglog.js` with a fake clock and player through one run and its tail (header, chat, screens, action bar repeats, teleports, held item, hp, snapshots, a read that throws, marks), a second run, switching it off; then `dev/debuglog.js` cutting runs out of a fake `latest.log` |
| `instantrot_dry.js` | Shared `instantrot.js` alone: not blatant (left alone), two modules holding it off, already off before (left off), a reload putting it back on from the store key, no such module |
| `serverid_dry.js` | The shared server id reader (`serverid.js`, which sets `globalThis.__nucServerId`): Polinex's `serverId`, else the scoreboard's date line, read at most every 0.5 s |
| `storage_dry.js` | `storage.js` alone: tools spread over storages, a full inventory, nothing anywhere, a tool already carried, a storage that never opens |
| `waysin_dry.js` | `src/jungle/waysin.js` alone: the quickest way in per guardian origin, kept across a reload, a gone floor skipped |
| `handback_race_dry.js` | `src/governor/handback.js` alone: Divan's ask to turn the detector macro back on before or after the governor sees the takeover end, a cancelled ask, the panic key |
| `locate_dry.js` | Structure scanner anchors for Jungle, Precursor, Goblin, Divan: learn the offset in one lobby, reuse it in the next. `STALE=1` reloads after an unseen lobby change |

Each prints the run's log lines when run on its own (see above for the view folder to give it).
`run_all.js` shows the exact arguments for every scenario.

## Writing a new one

Copy the closest harness. Start it with `const fakePolinex = require("./fake_polinex");` so APIs added to Polinex
later don't crash it. The pattern: set the Polinex globals (`player`, `world`, `entity`, `nav`, `etherwarp`,
`rotation`, `script`, `util`, and `on` for hooks), load the area with a small `require` that reads files from its
view folder (the path `run_all` passes in), start the run, then loop: advance `Date.now()` by 50 ms, move the fake player along `nav`'s target, call
the tick, and print the `[TAG]` lines at the end. Keep the world tiny; fake only what the code under test reads.
