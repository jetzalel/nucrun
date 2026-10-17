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
- **Order**: nearest slot first. It walks to where a player stands for that slot: 6.5 blocks in from it toward the
  middle, on the floor around y 109 (the stands float over a pit).
- **Hand**: before walking up to the first slot it switches to an empty hotbar slot, or else anything that isn't a
  teleport item (the Aspect of the Void tried to warp on the user's clicks; a Terminator is fine), and switches back
  at the end.
- **Placing** (recorded 2026-10-18 from manual placements): aim the way a player does, at the slot's column just
  above its floating labels. From the standing spot that crosshair ray meets the slot's **barrier** box (barriers at
  y 111-112 reaching ~4.5 blocks out from the slot) first, the block Minecraft outlines and every manual click hit.
  Only if that line is blocked or out of reach does it aim at the nearest barrier instead. A plain **left click**
  once the crosshair is on that slot's barrier (the user's call). Clicking the floating stands does
  nothing. It checks the crosshair is on that slot's barrier before clicking, and goes 2 blocks closer if no barrier
  is in reach. On screen, the barrier it's about to click gets a white fill (nothing else is drawn). Up to 3 clicks per slot until `✦ You placed the <name> Crystal!`; `already placed` counts as done,
  `You have not found this Crystal yet!` skips it. The held slot is switched back at the end.
- **End**: `n/5 placed` with what was placed now, already placed, not collected yet, or skipped.

**Click Uncollected** (setting on Crystal Placer Run, off by default): a test switch that clicks slots whose crystal
isn't collected yet too. The game answers `You have not found this Crystal yet!`, logged as `the click worked`, so
the clicking can be checked in a lobby with nothing to place.

## Crystal Placer Recorder

Turn on **Crystal Placer Recorder**, click slots by hand, and turn it off. Each right click logs a `[NUC] REC` line
with the block and entity under your crosshair, where you stood and what you held, and the chat that came back.
That's how the barrier blocks were found (every manual click hit one) and is the way to check anything new.

## Not verified in game yet

- A crystal actually being placed by the run: the recorded clicks were all on uncollected crystals ("You have not
  found this Crystal yet!", which proves the barrier takes the click), and the one collected Topaz was clicked on
  its stand, before this fix. A placeable slot's label reads `<name> Crystal / CLICK TO PLACE`.
- The "already placed" and refusal lines.

## Retries, status line, summary

Retries (`RETRY` in `latest.log`): a failed trip to the nucleus goes again, and slots skipped on the first pass get one more pass. Stops you or the game cause (toggled off, death, world change, low health) and missing items never retry. While it runs, a status line at the top of the screen shows the step and times; each run ends with one `SUMMARY` line in `latest.log`.
