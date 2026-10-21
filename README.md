# Nuc Run Macro

  Working on this repo (people or AI tools): read `AGENTS.md` first. Changes are logged in `CHANGELOG.md`.

  Automates a full Crystal Hollows Nucleus run. Each crystal area is its own module, and all of them run under one **Governor** module that decides what runs next.

  ## Governor

  The governor queues every task and schedules around **Bal**, specifically its respawn timer. Bal is the only task that can jump the queue.
  It ships as one folder script, `nuc_run/`, built from the module folders with `node dev/build_nuc_run.js`; how it
  orders the areas and when it warps to the nucleus is in `governor/README.md`.

  ### Bal priority rules

  | Situation | What the governor does |
  | --- | --- |
  | Bal respawn detected after a task completes | Moves Bal to the top of the queue, completes it, then resumes the other tasks |
  | A task completes with the Bal crystal still needed, within 5 seconds before Bal spawns | Moves Bal to the top of the queue, completes it, then resumes the other tasks |
  | Bal respawns mid-module | Finishes the current module, then goes to Bal immediately after |
  | Bal was missed | Moves on, finishes everything else, then comes back for Bal |

  ### Flow

  1. Queue all modules.
  2. Before starting the next module, check the Bal respawn timer.
  3. If Bal is up (or about to be), run Bal first.
  4. Otherwise run the next module in the queue.
  5. Repeat until every crystal is collected.

  ## Finding each area

  Every module (except Bal, for now) places its area from Polinex's Structure Scanner, which sees structures from
  anywhere in the lobby. The first time a module's NPC loads it measures where it sits relative to the scanner's
  point and saves that, so after one visit no lobby needs you to go near an area first. Structures move between
  lobbies, so every position is re-checked against the scanner in each lobby. Turn the Structure Scanner
  on in Polinex for every structure the run uses.

  ## While a run is going

  A status line at the top of the screen shows the module, its step and how long it's been going. A step that
  fails is retried from an earlier step (up to twice) before the run stops, and every run ends with one `SUMMARY`
  line in `latest.log` with the time each step took. To check a change before testing it in game, run
  `node dev/run_all.js` (needs Node.js; see `dev/README.md`).

  ## Modules

  | Module | Status |
  | --- | --- |
  | Jungle | ✅  Completed |
  | Precursor | ✅  Completed |
  | Mines of Divan | ✅  Completed |
  | Goblin | ✅  Completed |
  | Bal | ✅  Completed |
  | Crystal Placer | 🧪  Built, not tested in game |
  | Governor (`nuc_run/`) | 🧪  Built, not tested in game (see `governor/README.md`) |

  
󠁬󠁵󠁭󠁯󠁳󠀠󠁷󠁡󠁳󠀠󠁨󠁥󠁲󠁥󠀮󠀠󠁄󠁏󠀠󠁎󠁏󠁔󠀠󠁍󠁁󠁋󠁅󠀠󠁁󠀠󠁓󠁉󠁎󠁇󠁌󠁅󠀠󠁍󠁉󠁓󠁔󠁁󠁋󠁅󠀡󠀡󠀊

