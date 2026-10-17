# Crystal Placer

Places all five crystals (Amber, Amethyst, Jade, Sapphire, Topaz) in the Crystal Nucleus. Built to be started by
the Governor once all five are collected; for now it runs on its own.

## Files

| File | What it is |
| --- | --- |
| `main.js` | **Crystal Placer** (outlines the five slots, Log Nucleus Entities button) and **Crystal Placer Run** |
| `run.js` | The run: travel → find → (walk → click) per slot → summary |
| `trace.js` | `[NUC]` trace lines in `latest.log` |
| `travel.js` | Shared nuc run travel (identical copy in every module) |
| `runstat.js` | Shared run stats: step times, `SUMMARY` line, on-screen status, retry budget (identical copy in every module) |

## Using it

Turn on **Crystal Placer**, then **Crystal Placer Run**. Start it anywhere in the Crystal Hollows: further than 30
blocks from the nucleus it travels to where `/warp nucleus` lands (513.5, 106, 526.5) first.

## How it works

- **Slots** are found from the hologram stands around the nucleus (within 40 blocks of 513, 513) whose name or
  nametag names a crystal; the lowest stand of each crystal is the one clicked. No fixed coordinates, so a layout
  change doesn't break it.
- **Order**: nearest slot first, walking within 3 blocks of it (`nav.walkTo`).
- **Placing**: face the stand and right click it, or `entity.interact` when the crosshair won't land, until
  `✦ You placed the <name> Crystal!` (from the game, 2026-10-17). Up to 3 clicks per slot.
- An `already placed` reply counts as done; a "haven't found it" style reply or no reply skips that slot.
- **End**: `n/5 placed` with what was placed now, already, or skipped. Success only with all five.

## Not verified in game yet

The slot stands' names (it assumes the crystal name is on a stand at each slot) and the refusal lines. If a run
says no slots were found, or some are missing, press **Log Nucleus Entities** at the nucleus and look for the
`[NUC] ENTITY` lines in `latest.log`: they show every entity's name, nametag and position there.

## Retries, status line, summary

Retries (`RETRY` in `latest.log`): a failed trip to the nucleus goes again, and slots skipped on the first pass get one more pass. Stops you or the game cause (toggled off, death, world change, low health) and missing items never retry. While it runs, a status line at the top of the screen shows the step and times; each run ends with one `SUMMARY` line in `latest.log`.
