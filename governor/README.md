# Nuc Run (governor)

One folder script with every crystal module in it, run by the **Nuc Run** macro. Copy `nuc_run/` into
`polinex/scripts/`, approve it, turn on **Nuc Run Watchers** (QOL, under the **Nuc Run** header; the bundle's only card, Polinex
only runs a script's hooks while its gate module is on) and start the **Nuc Run** macro (Macros, under **Crystal Hollows**), or press the key bound to **Toggle Nuc Run** in the Polinex keybinds list
(unbound at first). Grep `latest.log` for `[GOV]`.

Every setting is on the **Nuc Run** macro's page (Macros, Crystal Hollows), in tabs: **Settings** for Nuc Run's own,
and **Areas** with one tab per area (Jungle Temple, Goblin Holdout, Mines of Divan, Bal). The areas' waypoint and run modules aren't Polinex modules in the bundle (no cards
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
   to him + 5 s, so the run arrives as he can be fought instead of standing through his growth. In a contested lobby
   he isn't forced first once the timer says others will have killed him before we'd arrive (18 s past his growth);
   the plan fits him in at his next likely chance instead, and the timer shows `~Ns (likely killed)`. Otherwise his wait is
   part of the timing, so he's fitted in where the wait costs least. Already at his ledge, staying vs leaving still
   goes by his respawn (the run only leaves a dormant Bal when the rest clearly wins).
5. A failed module warps to the nucleus and runs again once; missing items or a second failure skip it (said in chat).
6. Once all five are in, it warps to the nucleus and runs the crystal placer, then starts the next run in the same
   lobby, so the Bal timer from this run's kill carries over. It always loops; stop the macro to end it.
   The next run's first leg starts straight from the loot spot, never through `/warp nucleus` (it lands 25 blocks
   away). Between runs (Settings tab) one timer, **Sell / Store Every N Runs** (3 = after runs 3, 6, 9, ...;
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
   **No Instant Rotations** (off by default) keeps it off the whole blatant run instead. Otherwise
   **Blatant Etherwarp** also keeps Polinex's **Instant Rotations** on while the macro runs (switched on if it's off,
   back off after the run if it was off before), except where Bal (at the ledge) and Jungle (in the temple's
   no-ability zone) hold it off (`instantrot.js` `keepOn`, `ROT` lines).
   A crystal skipped for a reason that isn't hopeless gets one more try after the others (`LATE`), and a stop that
   isn't yours sends a Polinex and a desktop notification.
   **Sell Sacks** (off by default, under Auto Sell): Polinex's Auto Sell sells your sacks too while Nuc Run sells (its
   own `Sell Sacks` switched to this, back to yours after).
   **Session Limit** (off by default) with **Session Hours** (0.5-12): stops the macro as the loop running at the
   limit ends (or 15 min past it), with a summary in chat, a `SESSION` line and a Polinex and desktop notification.
   **Stop On Divan's Alloy** (on by default): an `ALLOY! ... <you> just found a Divan's Alloy!` line or a
   `DIVAN_ALLOY` item gain stops the macro, says so in chat and sends a Polinex notification plus a desktop one
   (`ALLOY` lines, and an `ALLOY` line in the Debug Log). Someone else's ALLOY! line is ignored; one stop per 30 s.
   **Refill Arrows** (on by default, `governor/arrows.js`): any `QUIVER! ...` low or out line, or "Your quiver is now
   completely empty!", refills Flint Arrows with `helper.jax({ call: true })`, over `/call jax` so the Hollows are never
   left. Explosive lines refill flint too. One refill at a time; lines within 5 s of one ending are ignored, and a failed
   refill (said in chat) waits 30 s. It runs whenever Nuc Run Watchers is on, not only during Bal.
   **Debug Log** (on by default, `governor/debuglog.js`): a full record of each run in `latest.log` as `[DBG] #<run>
   <time> <KIND> ...` lines, numbered per run and kept going 10 s after it ends. A header (`START`, `WHERE`, `SETTINGS`
   with every macro setting, `HOTBAR`, `TASK`), then `CHAT<` every chat line in, `CHAT>` every command and message
   sent, `GUI` screens opened and closed, `BAR` the action bar (repeats within 2 s dropped), `RUN` every module run
   event, `TELEPORT` a move of 5+ blocks in a tick, `HELD`, `MACRO`, `ACTIVE`, `AREA`, `LOBBY`, `TASK` and `HP`
   changes, `ITEM`, `PURSE`, `DEATH`, `WORLD`, `DISCONNECT`, a `SNAP` line each second (position, look, ground, hp,
   mana, held item, screen, macro state, tps, fps), and `END` with how many lines of each kind. `/nucmark <note>`
   writes a `MARK` line to find a moment later. Polinex gives scripts no file writes, so `node dev/debuglog.js [run]`
   (from the scripts folder) cuts one run, with every module and Polinex line inside it, into
   `logs/nuc_debug_<run>.log`. Detailed Trace stays separate (per-tick module lines).

Modules still do all their own travel; the governor only picks the order and the warps.

## Safety cap

No module, and no other step (sell, store, placing), runs longer than 7 minutes (user 11-23: a run sat 28 min waiting on
a Bal that never came, and someone was banned for a stuck macro like that). A crystal module that hits it is stopped,
skipped for this loop with no late retry, and the next leg warps to the nucleus; if nothing else is left, it sends
`/warp nucleus` and stops the macro (`can't place: skipped bal (ran over 7 min (safety cap))`). Anything else that hits
it warps to the nucleus and stops the macro. It tells you in game and on the desktop. `CAP` lines. Only the Nuc Run
macro has it: an area module started on its own isn't capped.

## HUD

Polinex's **Macro HUD** has a Nuc Run section of six tiles: State (area and step, or what the governor is doing),
Crystals (found this run), Bal (the timer), Run # (plan ETA, else run clock), Runs / hr (from this session's average
run, else all time) and Profit / Run (average run profit, costs included, over this profit tracker
session), then a third row: Lifetime Earned, Lifetime Runs and Lifetime / Run (every
settled loot bundle's profit, kept in the script store across sessions and reloads). A run's profit is what its credits
added to the tracker, measured as they're made, minus the claim costs since the last bundle, which the script keeps
itself: a reload or a stop past Polinex's 30 s resume starts a new tracker session that never saw them (11-17). Nine keeps the V2 grid at three full
rows of three; a tile with no data shows `—`.
The **HUD Panel** (on by default,
in the Nuc Run macro's settings; move it in the HUD editor) shows while the macro runs:

- a header with the run number and run clock, and a bar with one segment per crystal in its colour: solid once
  done, faded if found or placed already per the tab list, pulsing while that area runs.
- each area with its crystal: a solid dot and its time when done this run, faded `found`/`placed`, `✖ skipped`, a
  hollow dot still to do. The running area is highlighted with its step and time. A `Placing` row while the placer runs.
- three cells: Bal (respawn countdown with a bar filling over the 60s, `grows` while growing, `up` and for how long, `due`, or `?`), the
  plan's ETA, and the average run.
- after a full run, a footer with best run, runs per hour and how many runs, this session's, or all time (`gov.runStats` in the
store) until this session has one. Only runs that started with all five to do count; a `RUN` log line has each time.

Polinex's **Macro HUD** profit section (Show Profit, on by default) tracks Nuc Run through `profit.js`. It credits every
line the `CRYSTAL NUCLEUS LOOT BUNDLE` chat lists, by the name chat shows (`mac.addLoot` turns names into ids), so there
is no loot table to keep up to date. Sack and inventory gains are off (`profit: { sacks: false, inventory: false }`):
full gem sacks overflow into the stash, which no sack message reports. Powder isn't counted (no price). Prehistoric Egg goes in as 1,000 coins each, its NPC sell price,
not as an item: its lowest BIN often has no listings. Your own Bal pet
(`has obtained [Lvl 1] Bal`, Legendary or Epic by colour) and shard drops count too. Each claimed Amethyst, Sapphire and
Amber crystal costs a Jungle Key, Precursor Apparatus and Goblin Egg at `skyblock.price`, subtracted only with the Macro
HUD's **Count Costs** on. `LOOT` log lines list every credit and cost.

**RNG meter** (Divan's Alloy is always assumed selected): every run adds `addShare("DIVAN_ALLOY", 1/909)`, a 909th of
an alloy valued at its lowest BIN. A bundle with `Divan's Alloy` holds that alloy back until the meter line
(`RNG METER! Reselected the Divan's Alloy ...`), which came 11 s after the bundle on 11-05, right behind our own
`ALLOY! ... just found a Divan's Alloy!`; the wait ends 3 s after that line, or 60 s after the bundle, and runs while the
macro is paused. With the meter line the alloy row is topped up to a whole alloy (the tracker drops negative shares and
loot, so shares can't be taken back out) and no share is added; lifetime drops every share since the last payout, earlier
sessions included. Without it the alloy is credited on top and the run's share is kept. The tracker names books by the
enchant alone (`Lapidary I`), which the `UNPRICED` check (a tracked item worth 0, logged once a session) allows for. A Polinex build without `addLoot` logs that once
and tracks nothing.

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

A first reading mid-size says nothing until his next step (~1 s). Every reading during travel, wait, outside or grow (never mid
loadout swap, its menu may be open) replans with his new fightable time and compares staying (Bal first from his ledge) with leaving the
way the next plan would (warp, other crystals, back for him). Bal is pushed back only when leaving is quicker and that
plan doesn't start with him anyway. Once the fight has started it never replans while he's up: a trip back to the
ledge mid-fight (pushed more than 3 off) resumes the fight. Pushed under 3 off, the fight sneaks back to its stand
while it keeps shooting (`FIGHT pushed ... walking back while shooting`). A Bal run restarted within 30 s of our last
shot (a Polinex helper like Player Notifier, or a pause) keeps that run's holds, so a death seen right after the restart
is still claimed (`BOSS dead right after the restart`) instead of waited past. While he's dormant (0.1 hp) the run
waits outside Khazad-dûm, not on the ledge (the bal README's **outside** step). With no reading at all for 15 s (his cube never loaded) it falls back to
assuming he died as we got there. His shake or growth seen after a real kill teaches the respawn delay (kill to
shake, 60 s guess; 60.4-61.7 s measured, one lobby 77 s) and his growth time (25 s guess, 23.8-24.8 s measured).
In a contested lobby the plan aims to be on his ledge 5 s before he's grown (not at his shake), since others need
a while to kill a grown Bal. How long is learned: every kill by someone else after we saw him grown (died before we
shot, seen shrinking) is a sample; the lobby's own quick (25th percentile) and typical (median) times are used from 3
kills, else the last 40 saved across lobbies (`baltimer.otherKillsAfterGrown` in the store) from 5, else 18 s and
38 s. `BAL others killed him ...` lines show each sample and the times in use; a dormant-on-arrival kill is already dated near its earliest, so that aim stays early.
**Bal Priority Window** (slider, 0-60 s, default 10, user 11-22): each plan between modules (never mid-module) puts
Bal first once he's fightable within that many seconds of us getting there, and won't make him next while he's further
off with other crystals left (`PLAN ... bal fightable in ~Ns, there in ~Ns: within / past the 10s window`). Before it,
bal went first whenever he was up (often 25 s still to grow on arrival) and the plan could send us early (16:00-22:00:
31 trips set aside again, ~13 s each). The rethink on his ledge is unchanged.
The HUD cell shows `grows` with his growth countdown between the shake and full size, `up` only once he's fightable.

## Timings it learns

Saved in the script store as `gov.model`, logged on every `LEARN` line: travel speed (blocks/s from each module's
travel step), `/warp nucleus` time, each module's work time, Bal's growth time. First guesses: 14 b/s, 3.5 s per
nucleus warp, 2 s per leg.

Travel prices an Instant Transmission route (Polinex's `transmission` planner) against walking and etherwarping and
takes the quickest, mana waits included (`skyblock.mana()`), with no head start for walks or warps. IT is only priced
within 40 of where it's headed or along an open straight line, so a longer trip etherwarps the big jumps and stops at the
first landing within 40 of the goal (`the goal (big warps)`); the rest is priced again from there, IT included, and
kept routes aren't replayed for the rest of that trip. Etherwarp routes (fresh and kept) are also broken up so no two
warps come in a row where a hop of up to 60 flat can go by IT in 5 teleports with the mana to spare (`mixing` lines), and
warps that double back or go up and down are cut to one warp or walked (`smoothing` lines). This looks more like a
player and is slower; an IT hop that won't start or gives up is etherwarped instead. When the planner finds no IT route to the goal (it can't
see unloaded chunks), the whole trip goes to `transmission.travelTo` as one `the goal (whole trip)` route, priced from
the straight line, as long as that line keeps 12 blocks clear of every zone and beats walking it; otherwise travel goes
leg by leg. An IT route that fails or won't start leaves IT out of that trip for 15 s. Planned and whole-trip pace (time
taken over time planned) are learned for the session (`LEARN instant transmission` lines). Kept routes and the Bal timer reset go by the lobby's server id (`skyblock.lobby()`), so a new lobby shows as
`LOBBY server mXX -> mYY`.

## Not yet checked in game

- Line of fire: the fight aims at a spot on Bal's near side whose path misses every player (hitbox padded 0.45 for
  arrows) and every block, and holds fire while the actual look would pass through a player. With no clear spot from
  here for 0.6 s it checks every roof stand (11 per edge) from that stand's eye height, skipping ones a player stands
  in, and walks to the nearest clear one; its own edge first, another edge only for 6+ blocks less walking, then
  4 s before it moves again. Nowhere clear: it holds fire and checks again in 4 s. Watch `FIGHT no clear shot from
  ... moving to ...`, the `line blocked` share in `FIGHTSUM`, and whether arrows still hit players (a Terminator's
  side arrows spread wider than the check).
- Profit tracking: after a placement the Macro HUD lists the bundle's items with prices, `[LOOT] +N <item>` lines match
  the bundle, and an Amethyst/Sapphire/Amber claim logs its cost. Names the NEU table doesn't know show as a made-up id
  with no price.
- Everything. First things to look for in the log: the macro shows under MACROS without `macro.export` (the gate has
  to be the watchers module), the `TAB` line (crystal widget lines: `Jade: ✖ Not Found`, `Sapphire: ✖ Not Placed` = found, seen in game 2026-10-20; the placed line is still a guess),
  the scanner names in `PLAN` (a `WARN ... quadrant` line means a name didn't match), and whether `/warp nucleus`
  counts as a world change (it would stop running modules; `LOBBY` lines say when the governor saw one).
- Bal's run going from fighting back to waiting reads as "someone else killed him". It also does that when it finds
  it locked onto a Yog, which would start the timer early; a claim resets it, so watch `BAL kill (he died before we
  shot)` lines that weren't a real kill.
