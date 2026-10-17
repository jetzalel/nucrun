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

- **Slots** (seen in game 2026-10-18): five columns of 3 hologram stands, around y 110-111, 35-38 blocks out from
  the middle of the nucleus, at (547.5, 529.5), (547.5, 497.5), (513.5, 478.5), (479.5, 497.5), (479.5, 529.5).
  They're found by that shape, not by name, because a slot's text only loads within ~15 blocks: from further away
  they all read as a blank "Armor Stand".
- **Labels**: up close, a crystal you haven't got reads `<name> Crystal / Find this Crystal in the <area> / and place
  it here!`. Those slots are skipped without clicking.
- **Order**: nearest slot first, walking to the floor under its stands, within 3 blocks.
- **Placing**: face the slot's lowest stand and right click it, or `entity.interact` when the crosshair won't land,
  until `✦ You placed the <name> Crystal!` (any crystal name; the chat line names which slot it was). Up to 3
  clicks per slot; an `already placed` reply counts as done.
- **End**: `n/5 placed` with what was placed now, already placed, not collected yet, or skipped.

## Crystal Placer Recorder

What to click to place a crystal isn't verified yet: the first in-game run only met an uncollected Sapphire. Turn
on **Crystal Placer Recorder**, place one crystal by hand, and turn it off. Each right click logs a
`[NUC] REC` line with the block and entity under your crosshair, where you stood and what you held, and the chat
that came back. That shows exactly what the run should click.

## Not verified in game yet

- What a placeable slot's label says, and whether clicking its lowest stand places the crystal (the recorder will
  show it).
- The "already placed" and refusal lines.

## Retries, status line, summary

Retries (`RETRY` in `latest.log`): a failed trip to the nucleus goes again, and slots skipped on the first pass get one more pass. Stops you or the game cause (toggled off, death, world change, low health) and missing items never retry. While it runs, a status line at the top of the screen shows the step and times; each run ends with one `SUMMARY` line in `latest.log`.
