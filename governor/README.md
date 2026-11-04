# Nuc Run (governor)

One folder script with every crystal module in it, run by the **Nuc Run** macro. Copy `nuc_run/` into
`polinex/scripts/`, approve it, turn on **Nuc Run Watchers** (QOL, under the **Nuc Run** header; the bundle's only card, Polinex
only runs a script's hooks while its gate module is on) and start the **Nuc Run** macro (Macros, under **Crystal Hollows**), or press the key bound to **Toggle Nuc Run** in the Polinex keybinds list
(unbound at first). Grep `latest.log` for `[GOV]`.

Every setting is on the **Nuc Run** macro's page (Macros, Crystal Hollows): pick a **Section** (Nuc Run, Jungle Temple,
Goblin Holdout, Mines of Divan, Bal) to show that area's settings. The areas' waypoint and run modules aren't Polinex modules in the bundle (no cards
under Scripts): they're internal toggles the governor flips.

Turn the standalone module scripts (`jungle_temple/`, `bal_starter/`, ...) off while this one is on: both copies
would watch and click at once. Their learned structure offsets don't carry over (each script has its own store), so
the first lobby re-learns them like the first run did.

## What it does

1. Reads the tab list's crystal widget and skips crystals already found or placed (logs a `TAB` line).
2. Times every order of the crystals left (`PLAN` line) and runs the fastest. Each leg is either straight from where
   the last crystal was claimed, or `/warp nucleus` first. The nucleus has to win by 1.5 s, like Goblin's den route.
3. **After every module it warps to the nucleus** for now (`ALWAYS_NUC`, #16): straight-line pricing sent Goblin
   walking out of Precursor City's maze. Only the first leg, from wherever you start, can still be walked. After Jungle
   it would warp anyway: the temple blocks every teleport item. Starting the macro inside the temple warps first too.
4. Bal goes first when he's up, or when he'll be fightable (respawn + ~25 s growth, `fightableAt()`) within the leg
   to him + 5 s, so the run arrives as he can be fought instead of standing through his growth. Otherwise his wait is
   part of the timing, so he's fitted in where the wait costs least. Already at his ledge, staying vs leaving still
   goes by his respawn (the run only leaves a dormant Bal when the rest clearly wins).
5. A failed module warps to the nucleus and runs again once; missing items or a second failure skip it (said in chat).
6. Once all five are in, it warps to the nucleus and runs the crystal placer, then starts the next run in the same
   lobby, so the Bal timer from this run's kill carries over. It always loops; stop the macro to end it.
   The next run's first leg starts straight from the loot spot, never through `/warp nucleus` (it lands 25 blocks
   away). Between runs (Nuc Run section) one timer, **Sell / Store Every N Runs** (3 = after runs 3, 6, 9, ...;
   counted from the macro start), drives two switches. **Store Items** goes first: junk and save items go into their
   storages through Polinex's own deposit (`helper.deposit`, one call per storage list, by skyblock id, hotbar
   included; `governor/deposit.js`). With fewer than 4 free inventory slots after a loot pickup, storing runs right
   away instead of waiting for the timer (the sell keeps its own count); with Store Items off it says so once.
   **Auto Sell** then hands over to Polinex's built-in Auto
   Sell helper: the macro sits in its HELPER state until it finishes (set up what it sells in Polinex's own Auto Sell
   settings; a helper that hasn't started 5 s after the request is given up on). Runs in between, or with both off, go
   straight to the next module.
   Any other Polinex helper (Auto Soulflow buying soulflow) pauses the run like a failsafe: the current module is
   dropped so it stops driving menus and movement, and the same task starts again once the helper ends. Before
   2026-11-01 the run kept going under it, closed the bazaar mid-buy, and Polinex disabled the macro.
   The storage menu (`deposit_editor.js`) opens from the **Storage Items** button or `/nucstorage`. It holds a
   Junk Storages and a Save Storages list (`/ec` pages and `/bp` slots, filled in order: the next one takes over once
   one is full), then every item marked Junk, Save or Ignore: a prefilled Nucleus Loot section (flawless jasper, ruby
   and treasurite left out) and a Custom Items section for typed names or skyblock ids. Backpacks go up to `/bp 18`,
   the most Polinex's deposit takes. Whatever doesn't fit anywhere in its list stays in the inventory and is said in chat. (Not "stash": that's SkyBlock's own item stash.)
   **Refill Arrows** (on by default, `governor/arrows.js`): any `QUIVER! ...` low or out line, or "Your quiver is now
   completely empty!", refills Flint Arrows with `helper.jax({ call: true })`, over `/call jax` so the Hollows are never
   left. Explosive lines refill flint too. One refill at a time; lines within 5 s of one ending are ignored, and a failed
   refill (said in chat) waits 30 s. It runs whenever Nuc Run Watchers is on, not only during Bal.

Modules still do all their own travel; the governor only picks the order and the warps.

## HUD

The macro card shows one line: task, step, crystals left, Bal, run number. The **HUD Panel** (on by default,
in the Nuc Run macro's settings; move it in the HUD editor) shows while the macro runs:

- a header with the run number and run clock, and a bar with one segment per crystal in its colour: solid once
  done, faded if found or placed already per the tab list, pulsing while that area runs.
- each area with its crystal: a solid dot and its time when done this run, faded `found`/`placed`, `✖ skipped`, a
  hollow dot still to do. The running area is highlighted with its step and time. A `Placing` row while the placer runs.
- three cells: Bal (respawn countdown with a bar filling over the 60s, `up` and for how long, `due`, or `?`), the
  plan's ETA, and the average run.
- after a full run, a footer with best run, runs per hour and how many runs, this session's, or all time (`gov.runStats` in the
store) until this session has one. Only runs that started with all five to do count; a `RUN` log line has each time.

## Bal timer

From Mado's Nucleus Utilities (`BalTimer`, `ChatLines`): 60 s from `looks weak and tired` / `retreats into the lava`
(player chat ignored, repeats within 5 s ignored), and a `topaz crystal` line that isn't `you placed` as a fallback.
Ours on top: our Bal run reaching its claim step is a kill, a fight that goes back to waiting means someone else killed
him, `The ground starts to shake` means he's up. A fresh lobby shows `Bal ???` until the first kill we see (nothing
shows Bal from afar: scripts get no boss bar names or particles, and the sidebar has no Bal line).

From the moment his cube loads (on the way in too) the Bal run reads his hp (size², one size step about every second;
0.1 is dormant, 1 is a step he passes both ways) and signals the governor:
- **growing**: he's up, grown at `fullAt` (size left × step time). The governor stays; the run fights the moment he
  reaches full size.
- **shrinking**: someone killed him, `killAt` = now − sizes already lost × step time.
- **dormant on arrival**: shrinking from full takes ~25 s, so he died between a respawn delay ago and `killBy`. A kill
  we already know of that fits wins; otherwise the middle of that window (the latest would leave a Bal about to grow).

A first reading mid-size says nothing until his next step (~1 s). Every reading during travel, wait or grow (never mid
loadout swap, its menu may be open) replans with his new fightable time and compares staying (Bal first from his ledge) with leaving the
way the next plan would (warp, other crystals, back for him). Bal is pushed back only when leaving is quicker and that
plan doesn't start with him anyway. With no reading at all for 15 s (his cube never loaded) it falls back to
assuming he died as we got there. Growth seen after a real kill teaches the respawn delay (kill to growth start,
60 s guess; one lobby measured 77 s) and his growth time (25 s guess).

## Timings it learns

Saved in the script store as `gov.model`, logged on every `LEARN` line: travel speed (blocks/s from each module's
travel step), `/warp nucleus` time, each module's work time, Bal's growth time. First guesses: 14 b/s, 3.5 s per
nucleus warp, 2 s per leg.

## Not yet checked in game

- Everything. First things to look for in the log: the macro shows under MACROS without `macro.export` (the gate has
  to be the watchers module), the `TAB` line (crystal widget lines: `Jade: ✖ Not Found`, `Sapphire: ✖ Not Placed` = found, seen in game 2026-10-20; the placed line is still a guess),
  the scanner names in `PLAN` (a `WARN ... quadrant` line means a name didn't match), and whether `/warp nucleus`
  counts as a world change (it would stop running modules; `LOBBY` lines say when the governor saw one).
- Bal's run going from fighting back to waiting reads as "someone else killed him". It also does that when it finds
  it locked onto a Yog, which would start the timer early; a claim resets it, so watch `BAL kill (he died before we
  shot)` lines that weren't a real kill.
