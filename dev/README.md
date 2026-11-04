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

It runs every scenario and prints `PASS` / `FAIL` per line, with what was expected when something fails. Run it
before testing a change in game, and add a scenario when a bug gets fixed so it stays fixed.

## The harnesses

| File | What it fakes |
| --- | --- |
| `travel_dry.js` | The shared travel (`travel.js` + `zones`, `pathq`, `routemem`, `terrain`) on a flat floor loaded within 96: warps in range, legs part way from the recorded terrain, no etherwarp item, the queen's den on the line, a goal in the fitted temple box or the scanner's bomb zone, refused teleports, a replayed route, walk only mid-trip, a dead end, Polinex's own planner as the last resort, nothing loaded ahead |
| `fake_travel.js` | Not a harness: adds the planner calls shared travel makes (`findPathAsync`, `followPath`, `etherwarpTo`) on top of a harness's own `nav` / `etherwarp` fakes |
| `temple_dry.js` | `jungle_temple/temple.js`: in on the entry line or a refused warp (that trip only), out on the tablist speed rising or a lobby change |
| `warp_dry.js` | Jungle run: key hand-in, the 4-block step out, then the green warp refused until you've walked N blocks toward it |
| `door_dry.js` | Jungle run: the guardian accepts the key, or says the door is already open |
| `robot_dry.js` | Precursor run: Professor Robot takes the apparatus, says it's already done, or neither |
| `goblin_dry.js` | Goblin run: starts under the king's platform, the planner fails once, "You must hurry!", den ~125 out. `GOBLIN_SILENT=12` makes the king ignore the first 12 clicks. `GOBLIN_ROUTE`: unset = `nav.followPath` throws (shared travel to the den), `follow` = the planned den route is followed, `nuc` = the route from the king detours so `/warp nucleus` wins, `nucoff` = same with Nucleus Shortcut off |
| `placer_dry.js` | Crystal placer on the real slot layout (five columns of 3 stands, text only within 15 blocks, a box of barriers at y 111-112 that takes the clicks, a pit under each slot, the Aspect of the Void in hand): Sapphire not collected, Jade already placed. `far` starts 127 blocks out |
| `bal_dry.js` | Bal: a Yog (1024 hp) near his spawn. `NOTAG=1` without his nametag, `ONLYYOG=1` with Bal not loaded |
| `storage_dry.js` | `storage.js` alone: tools spread over storages, a full inventory, nothing anywhere, a tool already carried, a storage that never opens |
| `locate_dry.js` | Structure scanner anchors for Jungle, Precursor, Goblin, Divan: learn the offset in one lobby, reuse it in the next. `STALE=1` reloads after an unseen lobby change |

Each can also be run on its own, e.g. `node dev/goblin_dry.js goblin_holdout`, which prints the run's log lines.
`run_all.js` shows the exact arguments for every scenario.

## Writing a new one

Copy the closest harness. The pattern: set the Polinex globals (`player`, `world`, `entity`, `nav`, `etherwarp`,
`rotation`, `script`, `util`, and `on` for hooks), load the module with a small `require` that reads files from its
folder, start the run, then loop: advance `Date.now()` by 50 ms, move the fake player along `nav`'s target, call
the tick, and print the `[TAG]` lines at the end. Keep the world tiny; fake only what the code under test reads.
