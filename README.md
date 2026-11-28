# Nuc Run Macro

  Working on this repo (people or AI tools): read `AGENTS.md` first. Changes are logged in `CHANGELOG.md`.

  Automates a full Crystal Hollows Nucleus run. Each crystal area is its own module, and all of them run under one **Governor** module that decides what runs next.

  ## Governor

  The governor queues every task and schedules around **Bal**, specifically its respawn timer. Bal is the only task that can jump the queue.
  It ships as one folder script, `nuc_run/`, built from `src/` with `node dev/build_nuc_run.js`; how it
  orders the areas and when it warps to the nucleus is in `src/governor/README.md`.

  ### Bal priority rules

  | Situation | What the governor does |
  | --- | --- |
  | Bal is up | Runs Bal next, then resumes the other tasks |
  | Bal will be fightable within the leg to him + 5 s | Goes now, so the run arrives as he can be fought |
  | Bal respawns mid-module | Finishes the current module first |
  | Others will likely have killed him before we'd arrive | Plans him in at his next likely chance |
  | Otherwise | His wait is part of the route timing, so he's fitted in where waiting costs least |

  ### Flow

  1. Queue all modules.
  2. Before starting the next module, check the Bal respawn timer.
  3. If Bal is up (or about to be), run Bal first.
  4. Otherwise run the next module in the queue.
  5. Repeat until every crystal is collected, then place them, pick up the loot and start the next run. It loops until
     you stop the macro.

  ## Install

  1. Copy `nuc_run/` into the game's `polinex/scripts/` folder.
  2. Approve it in Polinex's Scripts GUI (new or edited scripts show "awaiting review" until approved).
  3. Turn on **Nuc Run Watchers** (QOL), then start the **Nuc Run** macro (Macros, Crystal Hollows).

  Settings and more detail: `src/governor/README.md`.

  ## Finding each area

  Every crystal module (except Bal, for now) places its area from Polinex's Structure Scanner, which sees structures from
  anywhere in the lobby. The first time a module's NPC loads it measures where it sits relative to the scanner's
  point and saves that, so after one visit no lobby needs you to go near an area first. Structures move between
  lobbies, so every position is re-checked against the scanner in each lobby. Turn the Structure Scanner
  on in Polinex for every structure the run uses.

  ## While a run is going

  A status line at the top of the screen shows the module, its step and how long it's been going. A step that
  fails is retried from an earlier step (up to twice) before the run stops, and every run ends with one `SUMMARY`
  line in `latest.log` with the time each step took. Trace lines are tagged per part, so grep the tag:

  | Tag | Part |
  | --- | --- |
  | `[GOV]` | Governor |
  | `[JTS]` | Jungle |
  | `[PCR]` | Precursor |
  | `[GBH]` | Goblin |
  | `[MOD]` | Mines of Divan |
  | `[BAL]` | Bal |
  | `[NUC]` | Crystal Placer |
  | `[DBG]` | The governor's per-run Debug Log (`node dev/debuglog.js` cuts one run out) |

  The per-tick lines only appear with the **Detailed Trace** setting on.

  To check a change before testing it in game, run
  `node dev/run_all.js` (needs Node.js; see `dev/README.md`).

  ## Modules

  | Module | Status |
  | --- | --- |
  | Jungle | ✅  Completed |
  | Precursor | ✅  Completed |
  | Mines of Divan | ✅  Completed |
  | Goblin | ✅  Completed |
  | Bal | ✅  Completed |
  | Crystal Placer | ✅  Completed |
  | Governor (`nuc_run/`) | ✅  Completed |

  ## License

  GNU General Public License v3.0, see `LICENSE`.


  
󠁬󠁵󠁭󠁯󠁳󠀠󠁷󠁡󠁳󠀠󠁨󠁥󠁲󠁥󠀮󠀠󠁄󠁏󠀠󠁎󠁏󠁔󠀠󠁍󠁁󠁋󠁅󠀠󠁁󠀠󠁓󠁉󠁎󠁇󠁌󠁅󠀠󠁍󠁉󠁓󠁔󠁁󠁋󠁅󠀡󠀡󠀊

