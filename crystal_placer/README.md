# Crystal Placer

Places all five crystals (Amber, Amethyst, Jade, Sapphire, Topaz) in the Crystal Nucleus. Built to be started by
the Governor once all five are collected; for now it runs on its own.

## Files

| File | What it is |
| --- | --- |
| `main.js` | **Crystal Placer**: the one module, runs the placer and marks the barrier being clicked |
| `run.js` | The run: travel → find → (warp or walk → click) per slot → loot → summary |
| `trace.js` | `[NUC]` trace lines in `latest.log` |
| `travel.js` | Shared nuc run travel (identical copy in every module) |
| `runstat.js` | Shared run stats: step times, `SUMMARY` line, on-screen status, retry budget (identical copy in every module) |

## Using it

Turn on **Crystal Placer** (it turns itself off when done). Start it anywhere in the Crystal Hollows: further than 30
blocks from the nucleus it travels to where `/warp nucleus` lands (513.5, 106, 526.5) first.

## How it works

- **Slots**: SkyHanni's five crystal boxes (`NucleusBarriersBox.kt`), the barrier volumes a player clicks to place.
  They're fixed in every lobby, block corners (min to max edge), y 111 to 124:
  Amber (474, 524)-(485, 535), Amethyst (474, 492)-(485, 503), Topaz (508, 473)-(519, 484),
  Jade (542, 492)-(553, 503), Sapphire (542, 524)-(553, 535).
- **Tab list**: before travelling, the crystal widget is read; `✔ Placed` slots count as already placed and aren't
  travelled to. `✖ Not Found` isn't trusted: the widget lags, and right after Divan claimed Jade it still said not
  found, so unfound slots are left to their label.
- **Labels**: a slot's hologram stands float over its box. Up close, a crystal you haven't got reads
  `<name> Crystal / Find this Crystal in the <area> / and place it here!` and is skipped without clicking (from
  afar the label is blank, so the click's reply is what skips it then).
- **Order**: nearest box first. If your eyes are within 2.8 blocks of it, it clicks from where you are. Otherwise it
  etherwarps onto open floor beside the box (outside it, two blocks of air, eyes within 2.8 of it, or 3.8 where
  nothing closer is open), choosing the
  spot nearest the middle of the nucleus. With no etherwarp item, or if the warp fails or takes over 6 s, it walks
  there instead.
- **Hand**: before clicking it switches to an empty hotbar slot, or else anything that isn't a teleport item (the
  Aspect of the Void tried to warp on the user's clicks), and switches back at the end.
- **Placing**: aim at the point of the box nearest your eyes, 0.3 inside its face, so the crosshair lands on one of
  its barriers. Before clicking it checks the crosshair is on a barrier of that box, then sends a plain **left
  click**. Up to 3 clicks per slot until `✦ You placed the <name> Crystal!`. `already placed` counts as done;
  `You have not found this Crystal yet!` skips it. On screen, the barrier it's about to click gets a white fill.
- **Loot**: once all five are in, it walks onto (513.5, 106, 551.5), where the bundle's loot lands, and stays 1.2 s.
  Picking some up sends the rest to the inventory.
- **End**: `n/5 placed` with what was placed now, already placed, not collected yet, or skipped.

**Click Uncollected** (setting on Crystal Placer, off by default): a test switch that clicks slots whose crystal
isn't collected yet too. The game answers `You have not found this Crystal yet!`, logged as `the click worked`, so
the clicking can be checked in a lobby with nothing to place.

## Not verified in game yet

- A crystal actually being placed by the run: the recorded clicks were all on uncollected crystals ("You have not
  found this Crystal yet!", which proves the barrier takes the click), and the one collected Topaz was clicked on
  its stand, before this fix. A placeable slot's label reads `<name> Crystal / CLICK TO PLACE`.
- The "already placed" and refusal lines.
- The etherwarp landings beside the boxes (the floor heights there are guessed from one recording at y 109), and
  whether the loot spot claims everything.

## Retries, status line, summary

Retries (`RETRY` in `latest.log`): a failed trip to the nucleus goes again, and slots skipped on the first pass get one more pass. Stops you or the game cause (toggled off, death, world change, low health) and missing items never retry. While it runs, a status line at the top of the screen shows the step and times; each run ends with one `SUMMARY` line in `latest.log`.
