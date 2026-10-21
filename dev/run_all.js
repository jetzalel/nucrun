// runs every dry-run harness against the scripts in this repo and checks what each one printed.
// usage (from the repo root): node dev/run_all.js
// each harness fakes the polinex globals (player, world, nav, etherwarp, entities, chat) with a tiny flat world,
// loads the real module files and runs them tick by tick. they catch logic mistakes (wrong step, stale flag, missed
// chat line), not terrain or lag ones, so in-game testing still decides
const { spawnSync } = require("child_process");
const path = require("path");

const repo = path.resolve(__dirname, "..");
const dev = (f) => path.join(__dirname, f);
const mod = (d) => path.join(repo, d);

// [label, harness, args, env, checks (regexes that must match), forbidden (regexes that must not)]
const CASES = [
  ["travel: nothing walkable, warps across", "travel_dry.js", [mod("jungle_temple/travel.js"), "unreachable"], {}, [/==> unreachable: arrived/]],
  ["travel: dead end stops on the stall timer only", "travel_dry.js", [mod("jungle_temple/travel.js"), "deadend"], {}, [/==> deadend: stopped getting closer/, /rescanning wider in 6000ms/]],
  ["travel: goes around the Goblin Queen's Den", "travel_dry.js", [mod("jungle_temple/travel.js"), "queen"], {}, [/dropped for going near the Goblin Queen's crystal/, /walking route the whole way \(\d+ nodes\) goes through the Goblin Queen's crystal/, /handoff to .*around the Goblin Queen's crystal/, /==> queen: arrived/, /closest to the queen: (2[5-9]|[3-9]\d|\d{3})\./]],
  ["travel: refused warps walk on", "travel_dry.js", [mod("jungle_temple/travel.js"), "nowarp"], {}, [/You cannot use this item here/, /==> nowarp: arrived/]],
  ["travel: walk only from the temple entry line, mid-planner", "travel_dry.js", [mod("jungle_temple/travel.js"), "temple"], {}, [/switching to the planner/, /walk only from .*, leaving the planner/, /==> temple: arrived/, /warp calls inside: 0\b/]],
  ["temple: entry line in (far from the scanner point), tablist speed rising after its drop out", "temple_dry.js", [mod("jungle_temple/temple.js"), "walk"], {}, [/line, before a tick: inside=true/, /tablist dropped, 10s inside: inside=true/, /tablist back: inside=false/], [/before the line: inside=true/]],
  ["temple: no speed line in the tablist, only a lobby change lets us out", "temple_dry.js", [mod("jungle_temple/temple.js"), "nospeed"], {}, [/20s later: inside=true/, /lobby change: inside=false/]],
  ["temple: a refused warp keeps that trip walking, not the next one", "temple_dry.js", [mod("jungle_temple/temple.js"), "refused"], {}, [/trip, before a refusal: inside=false/, /trip after a refusal: inside=true/, /trip, later: inside=true/, /a trip started after the refusal: inside=false/]],
  ["temple: a lobby change clears it", "temple_dry.js", [mod("jungle_temple/temple.js"), "warp"], {}, [/lobby change: inside=false/]],
  ["travel: a whole-way route found in the background skips hop pricing", "travel_dry.js", [mod("jungle_temple/travel.js"), "whole"], {}, [/walking route the whole way found/, /hop pricings: 0\b/, /==> whole: arrived/]],
  ["travel: a slow whole-way check still prices hops after the wait", "travel_dry.js", [mod("jungle_temple/travel.js"), "slowwhole"], {}, [/hop prices/, /==> slowwhole: arrived/], [/hop pricings: 0\b/]],
  ["travel: a near goal walks straight there without pricing", "travel_dry.js", [mod("jungle_temple/travel.js"), "near"], {}, [/nav.walkTo bridge toward .*whole way/, /hop pricings: 0\b/, /==> near: arrived/]],
  ["travel: a near goal prices hops once the straight walk fails", "travel_dry.js", [mod("jungle_temple/travel.js"), "nearfail"], {}, [/nav failed toward/, /hop prices/, /==> nearfail: arrived/]],
  ["travel: a goal inside a no-warp range warps onto its edge, then walks plain with item uses dropped", "travel_dry.js", [mod("jungle_temple/travel.js"), "zone"], {}, [/warps aim for .* out from its edge/, /warped onto the edge of the test temple spot/, /walk only from .*inside the test temple's no-warp range/, /nav.followPath plain walk to/, /==> zone: arrived/, /warps inside: 0, plain follows: [1-9]/, /uses dropped inside (\d+)\/\1 outside 0\//, /teleport item held inside: 0\b/]],
  ["travel: unpriced hops never walk past 60 blindly", "travel_dry.js", [mod("jungle_temple/travel.js"), "noprice"], {}, [/hop prices unavailable, walking only/, /==> noprice: arrived/, /farthest hop walked: ([0-5]?\d|60)\./]],
  ["jungle: green steps out 4 blocks, then warps first try", "warp_dry.js", [mod("jungle_temple"), "0"], {}, [/green: stepping out first[\s\S]*green: try 1, etherwarp/, /green: arrived .*\(pathfindTo\)/, /=> ended=true/], [/orange: stepping out first/]],
  ["jungle: green warp after the first step and one more", "warp_dry.js", [mod("jungle_temple"), "16"], {}, [/stepping out first/, /warp 1 failed/, /green: arrived .*\(pathfindTo\)/, /=> ended=true/], [/warp 2 failed/]],
  ["jungle: green warp never allowed, walks", "warp_dry.js", [mod("jungle_temple"), "999"], {}, [/walking the rest of the way/, /=> ended=true/]],
  ["jungle: key accepted", "door_dry.js", [mod("jungle_temple"), "key"], {}, [/reached warpGreen/]],
  ["jungle: door already open, no key", "door_dry.js", [mod("jungle_temple")], {}, [/reached warpGreen/]],
  ["precursor: already completed", "robot_dry.js", [mod("precursor_city"), "done"], {}, [/reached toCrystal/, /left click #1 on the robot/], [/right click|entity\.interact/]],
  ["precursor: apparatus handed in", "robot_dry.js", [mod("precursor_city"), "give"], {}, [/reached toCrystal/, /left click #1 on the robot/], [/right click|entity\.interact/]],
  ["precursor: nothing to hand in stops", "robot_dry.js", [mod("precursor_city"), "none"], {}, [/did NOT reach toCrystal \(ended=false\)/]],
  ["precursor: claimed but unplaced crystal ends as done", "robot_dry.js", [mod("precursor_city"), "unplaced"], {}, [/did NOT reach toCrystal \(ended=true\)/, /already claimed, waiting to be placed/]],
  ["goblin: under the platform, stench already on, den by travel", "goblin_dry.js", [mod("goblin_holdout")], {}, [/RUN step give/, /accepted after/, /DEN arrived/, /=> ended=null at \(509\.5, 123\.0, 616\.5\)/]],
  ["goblin: silent king retries the approach", "goblin_dry.js", [mod("goblin_holdout")], { GOBLIN_SILENT: "12" }, [/RETRY 1\/2: give failed/, /accepted after/, /=> ended=null at \(509\.5, 123\.0, 616\.5\)/]],
  ["goblin: den route planned in the background and followed", "goblin_dry.js", [mod("goblin_holdout")], { GOBLIN_ROUTE: "follow" }, [/ROUTE from (here|the king): found/, /following the planned route from here/, /DEN [\d.]+ from the claim spot on the planned route, etherwarping the rest/, /DEN arrived at/, /RUN step look/], [/warp nucleus from/]],
  ["goblin: /warp nucleus when it's faster", "goblin_dry.js", [mod("goblin_holdout")], { GOBLIN_ROUTE: "nuc" }, [/ROUTE from the nucleus: found/, /RUN step warpNucleus/, /FAKE \/warp nucleus/, /following the planned route from the nucleus/, /DEN [\d.]+ from the claim spot on the planned route, etherwarping the rest/, /DEN arrived at/, /RUN step look/]],
  ["goblin: Nucleus Shortcut off, never warps", "goblin_dry.js", [mod("goblin_holdout")], { GOBLIN_ROUTE: "nucoff" }, [/via \/warp nucleus none/, /following the planned route/, /RUN step look/], [/FAKE \/warp/]],
  ["placer: skyhanni boxes, etherwarps beside each, one uncollected, one already placed", "placer_dry.js", [mod("crystal_placer")], {}, [/SLOT Sapphire box \(542, 111, 524\)-\(553, 124, 535\)/, /WARP to Jade: landing/, /WARP landed at/, /AIM Amber: aiming at .* on its box/, /CLICK Amber #1 left click ok=true on barrier/, /held slot 2/, /4\/5 placed/, /already: Jade/, /not collected yet: Sapphire/, /warps: 4/], [/CLICK Sapphire/, /WARP to Sapphire/, /blocks in the way/, /right click/, /step loot/]],
  ["placer: tab list placed slot isn't travelled to, a stale not found still gets placed", "placer_dry.js", [mod("crystal_placer")], { TAB: "1" }, [/Jade: tab list says placed, skipping/, /CLICK Amber #1/, /now: [^;]*Amber/, /4\/5 placed/, /already: Jade/, /not collected yet: Sapphire/], [/WARP to Jade/, /CLICK Jade/, /tab list says not found/]],
  ["placer: travels to the nucleus first", "placer_dry.js", [mod("crystal_placer"), "far"], {}, [/step travel/, /4\/5 placed/]],
  ["placer: all five in, walks onto the loot spot", "placer_dry.js", [mod("crystal_placer")], { ALL: "1" }, [/5\/5 placed/, /LOOT walking to the loot spot \(513\.50, 106\.00, 551\.50\)/, /LOOT on the loot spot/, /loot picked up/, /SUMMARY Crystal Placer: ok/]],
  ["placer: saved as on at load, switches off instead of running", "placer_dry.js", [mod("crystal_placer")], { RESTORED: "1" }, [/saved as on, switched off/, /module on: false/, /warps: 0/], [/crystal placer started/]],
  ["placer: no etherwarp item, walks to each box instead", "placer_dry.js", [mod("crystal_placer")], { NO_ETHER: "1" }, [/WALK to Jade/, /4\/5 placed/, /warps: 0/], [/WARP to/]],
  ["bal: tag up, yog ruled out", "bal_dry.js", [mod("bal_starter")], {}, [/ruled out for this lobby/, /SUMMARY Bal: ok/], [/locked cube 179792/]],
  ["bal: holds right click to shoot, lets go before the claim", "bal_dry.js", [mod("bal_starter")], {}, [/holding right click \(#1\)/, /STEP disengage[\s\S]*STEP claim/, /heldTicks=[1-9]\d* useDown=false/, /SUMMARY Bal: ok/], [/VIOLATION/]],
  ["bal: lets go of right click for every cloak use", "bal_dry.js", [mod("bal_starter")], { CLOAK: "1" }, [/creeper veil on/, /SUMMARY Bal: ok/, /useDown=false/], [/VIOLATION/]],
  ["bal: lets go of right click for the loadout swaps", "bal_dry.js", [mod("bal_starter")], { LOADOUT: "1", CLOAK: "1" }, [/STEP returnLoadout/, /SUMMARY Bal: ok/, /useDown=false/], [/VIOLATION/]],
  ["bal: no tag, found by size", "bal_dry.js", [mod("bal_starter")], { NOTAG: "1" }, [/by size near spawn/, /SUMMARY Bal: ok/], [/locked cube 179792/]],
  ["bal: lag eats the first claim click, the second lands", "bal_dry.js", [mod("bal_starter")], { LAG: "1" }, [/left click #1/, /left click #2/, /crystal claimed .*after 2 click/]],
  ["bal: no claim line after 3 clicks and the Topaz still needed: another round, then fails (never marked done)", "bal_dry.js", [mod("bal_starter")], { LAG: "99" }, [/left click #3/, /another round \(1\/1\)/, /crystal never claimed/], [/SUMMARY Bal: ok/]],
  ["bal: no claim line but the tab list has the Topaz: done", "bal_dry.js", [mod("bal_starter")], { LAG: "99", TOPAZ: "done" }, [/left click #3/, /SUMMARY Bal: ok/], [/another round/, /never claimed/]],
  ["bal: claim clicks only with the crosshair on the claim block", "bal_dry.js", [mod("bal_starter")], {}, [/left click #1 ok=true on \(700,63,469\)/, /SUMMARY Bal: ok/], [/on nothing/]],
  ["bal: wither cloak on from the ledge before the first arrow, off after the claim", "bal_dry.js", [mod("bal_starter")], { CLOAK: "1" }, [/on the ledge: switching the creeper veil on[\s\S]*right clicked the Wither Cloak in slot 4 \(#1, during wait\)[\s\S]*creeper veil on \(chat "Creeper Veil Activated!"\)[\s\S]*STEP fight[\s\S]*holding right click \(#1\)/, /uses=3 /, /shotsBare=0$/m, /SUMMARY Bal: ok/], [/VIOLATION/]],
  ["bal: wither cloak used again when the first use goes unanswered", "bal_dry.js", [mod("bal_starter")], { CLOAK: "lag", VEILSIGN: "chat" }, [/right clicked the Wither Cloak in slot 4 \(#2, during wait\)/, /creeper veil on \(chat/, /shotsBare=0$/m], [/taking it as on/]],
  ["bal: veil that never shows: taken as on, cast again every 10s", "bal_dry.js", [mod("bal_starter")], { CLOAK: "silent", KILLSHOTS: "400" }, [/taking it as on/, /right clicked the Wither Cloak in slot 4 \(#2, during fight\)/, /SUMMARY Bal: ok/], [/VIOLATION/]],
  ["bal: veil seen by its charged creepers", "bal_dry.js", [mod("bal_starter")], { CLOAK: "creepers" }, [/creeper veil on \(6 creepers around you\)/, /shotsBare=0$/m, /SUMMARY Bal: ok/], [/VIOLATION/, /taking it as on/]],
  ["bal: wither cloak on cooldown waits it out, then comes on before the fight", "bal_dry.js", [mod("bal_starter")], { CLOAK: "cd" }, [/next use in 3\.\ds/, /right clicked the Wither Cloak in slot 4 \(#1, during grow\)/, /creeper veil on \(chat/, /shotsBare=0$/m], [/taking it as on/]],
  ["bal: veil runs out mid-fight, switched back on during the fight", "bal_dry.js", [mod("bal_starter")], { CLOAK: "drop", KILLSHOTS: "400" }, [/creeper veil off[\s\S]*right clicked the Wither Cloak in slot 4 \(#\d+, during fight\)[\s\S]*creeper veil on[\s\S]*BOSS dead/, /SUMMARY Bal: ok/], [/VIOLATION/]],
  ["bal: wither cloak option off, never used", "bal_dry.js", [mod("bal_starter")], { CLOAK: "1", NOCLOAKOPT: "1" }, [/uses= /, /SUMMARY Bal: ok/], [/CLOAK/]],
  ["bal: loadout swap off, no /loadout", "bal_dry.js", [mod("bal_starter")], {}, [/loadouts= /, /SUMMARY Bal: ok/], [/LOADOUT/, /CMD \/loadout/]],
  ["bal: fight loadout on the ledge, return loadout before the claim", "bal_dry.js", [mod("bal_starter")], { LOADOUT: "1" }, [/STEP fightLoadout[\s\S]*equipped loadout 3[\s\S]*STEP wait[\s\S]*STEP fight[\s\S]*STEP returnLoadout[\s\S]*equipped loadout 1[\s\S]*STEP claim/, /loadouts=3,1 menuOpen=false/, /SUMMARY Bal: ok/]],
  ["bal: loadout click unanswered once, clicked again", "bal_dry.js", [mod("bal_starter")], { LOADOUT: "lag" }, [/clicked loadout 3 \(menu slot 16\) #2/, /loadouts=3,3,1 /, /SUMMARY Bal: ok/]],
  ["bal: loadout never confirmed, carries on", "bal_dry.js", [mod("bal_starter")], { LOADOUT: "silent" }, [/no "equipped" line after 3 clicks on loadout 3/, /STEP fight/, /SUMMARY Bal: ok/]],
  ["bal: cloak left to run out before the return swap (a toggle could switch it back on)", "bal_dry.js", [mod("bal_starter")], { LOADOUT: "1", CLOAK: "1" }, [/STEP disengage[\s\S]*STEP returnLoadout/, /uses=3 /, /SUMMARY Bal: ok/], [/VIOLATION/]],
  ["bal: no Bal past 180s, Topaz still needed, keeps waiting", "bal_dry.js", [mod("bal_starter")], { NOBAL: "1" }, [/WAIT past 180s with no Bal, still waiting: Topaz is still needed/, /running=true/], [/never showed/]],
  ["bal: no Bal, Topaz already done, stops at 180s", "bal_dry.js", [mod("bal_starter")], { NOBAL: "1", TOPAZ: "done" }, [/stopped: Bal's nametag never showed \(Topaz already done\)/, /running=false/]],
  ["bal: growing on his spawn block is its own step, fought once grown", "bal_dry.js", [mod("bal_starter")], { GROW: "1" }, [/STEP wait\n[\s\S]*STEP grow\n[\s\S]*up: hp 576, steady[\s\S]*STEP fight/, /SUMMARY Bal: ok/], [/STEP grow[\s\S]*STEP wait/]],
  ["bal: tells the governor he's dormant on arrival, then growing with his full-size time", "bal_dry.js", [mod("bal_starter")], { GROW: "1" }, [/SIGNAL dormant size - killBy -25\.0s/, /PHASE growing: size 1\/26, full in 25\.0s/, /SIGNAL grow size 2 fullAt 24\.\ds/, /PHASE growing[\s\S]*STEP grow\n/]],
  ["bal: size 1 on arrival is a step he passes both ways, not called dormant", "bal_dry.js", [mod("bal_starter")], { ARRIVE: "one" }, [/PHASE growing: size 2\/26, full in 24\.0s/, /up: hp 676, full size 26/, /SUMMARY Bal: ok/], [/dormant on arrival/]],
  ["bal: already full on his spawn when we get there, fights at once", "bal_dry.js", [mod("bal_starter")], { ARRIVE: "full" }, [/^0\.\d\ds BOSS up: hp 676, full size 26/m, /SUMMARY Bal: ok/], [/steady for/, /PHASE/]],
  ["bal: fights the moment he reaches full size, no steady wait", "bal_dry.js", [mod("bal_starter")], { GROW: "26" }, [/up: hp 676, full size 26/, /SUMMARY Bal: ok/], [/steady for/]],
  ["bal: one size down from someone's hit isn't a death, he's fought", "bal_dry.js", [mod("bal_starter")], { HIT: "1" }, [/PHASE down a size \(hp 529 -> 484/, /STEP fight/, /SUMMARY Bal: ok/], [/PHASE shrinking/, /SIGNAL dead/]],
  ["bal: knocked into the lava mid-fight, back to the ledge, fight carries on", "bal_dry.js", [mod("bal_starter")], { LAVA: "1" }, [/WARN in lava at .* during fight: going back to the ledge first \(1\/4\)/, /STEP travel[\s\S]*STEP wait[\s\S]*STEP fight[\s\S]*SUMMARY Bal: ok/], []],
  ["bal: shrinking on arrival is read as a kill with its time", "bal_dry.js", [mod("bal_starter")], { SHRINK: "1" }, [/PHASE shrinking: size 22, died ~4\.0s ago/, /SIGNAL dead size 16 killAt -10\.0s/], [/STEP fight/, /STEP grow/]],
  ["bal: only the yog loaded, never locked", "bal_dry.js", [mod("bal_starter")], { ONLYYOG: "1" }, [/ruled out for this lobby/], [/locked cube 179792/, /STEP fight/]],
  ["locate: jungle offset learned, used next lobby", "locate_dry.js", [repo, "jungle"], {}, [/reached step toGuardian[\s\S]*reached step toGuardian/]],
  ["locate: precursor offset learned", "locate_dry.js", [repo, "precursor"], {}, [/structureOffset=\{"x":9,"y":-4,"z":-12\}/]],
  ["locate: goblin king offset learned, used next lobby", "locate_dry.js", [repo, "goblin"], {}, [/reached step approach[\s\S]*reached step approach/]],
  ["locate: divan centre from the scanner", "locate_dry.js", [repo, "divan"], {}, [/reached step hunt/]],
  ["divan: a dropped treasure spot the detector still points at is tried again, no wandering", "locate_dry.js", [repo, "divan"], { HUNT: "idle" }, [/nav idle/, /still points at dropped spot\(s\)/, /-> hunt found the treasure, 0 reposition\(s\)/]],
  ["divan: tools from storage, then straight to the keepers", "locate_dry.js", [repo, "divan"], { DIVAN_STORAGE: "tools" }, [/RUN step fetch/, /took Emerald Hammer from \/ec 6/, /reached step toKeeper/], [/RUN step hunt/]],
  ["divan: storages empty, hunts and skips them next run", "locate_dry.js", [repo, "divan"], { DIVAN_STORAGE: "empty" }, [/not in any storage/, /won't be checked again/, /reached step hunt[\s\S]*skipped: the tool storages were empty last time[\s\S]*reached step hunt/], [/FAKE \/ec 6[\s\S]*FAKE \/ec 6/]],
  ["storage: tools spread over storages, extra copies left behind", "storage_dry.js", [mod("mines_of_divan/storage.js"), "spread"], {}, [/parse: \["ec 5","bp 1"\] warns=2/, /took Golden Hammer from \/ec 5/, /took Emerald Hammer from \/bp 1/, /left in bp 1: Scavenged Lapis Sword$/m, /gui open at end: false/, /"missing":\[\],/]],
  ["storage: inventory full stops the grab", "storage_dry.js", [mod("mines_of_divan/storage.js"), "full"], {}, [/took Lapis Sword/, /inventory full, Golden Hammer stayed in \/ec 5/, /"empty":false/], [/opened "Greater Backpack/]],
  ["storage: nothing anywhere reads as empty", "storage_dry.js", [mod("mines_of_divan/storage.js"), "none"], {}, [/not in any storage/, /"empty":true/]],
  ["storage: a tool already carried isn't taken again", "storage_dry.js", [mod("mines_of_divan/storage.js"), "have"], {}, [/looking for Lapis Sword, Golden Hammer, Emerald Hammer$/m, /left in bp 1: Scavenged Diamond Axe, Scavenged Lapis Sword/]],
  ["storage: an unreadable storage isn't called empty", "storage_dry.js", [mod("mines_of_divan/storage.js"), "unread"], {}, [/\/bp 7: never opened/, /couldn't be read/, /"empty":false/]],
  ["grab: sacks have it, no bazaar buy", "grab_dry.js", [mod("goblin_holdout/grab.js"), "sacks"], {}, [/ready \(sacks\)/, /CLICK menu 54 \(inv 9\) SWAP 7/, /eggs at: 7:2$/m, /gui open at end: false/], [/BUY/]],
  ["grab: empty sacks insta-buy, then the swap in /av", "grab_dry.js", [mod("goblin_holdout/grab.js"), "buy"], {}, [/commands: gfs goblin_egg 2 \| av$/m, /BUY Goblin Egg x2 max 3000/, /ready \(bazaar\)/, /eggs at: 7:2$/m]],
  ["grab: a carried egg isn't fetched again", "grab_dry.js", [mod("goblin_holdout/grab.js"), "carried"], {}, [/commands: av$/m, /ready \(carried\)/], [/BUY/, /gfs/]],
  ["grab: a coloured goblin egg doesn't count", "grab_dry.js", [mod("goblin_holdout/grab.js"), "coloured"], {}, [/BUY Goblin Egg x2/, /ready \(bazaar\)/], [/ready \(carried\)/]],
  ["grab: the etherwarp slot is never swapped out", "grab_dry.js", [mod("goblin_holdout/grab.js"), "ether"], {}, [/holds your etherwarp item/, /slot 0: ASPECT_OF_THE_VOID/], [/CLICK/]],
  ["grab: no menu leaves the item where it is", "grab_dry.js", [mod("goblin_holdout/grab.js"), "nomenu"], {}, [/\/av didn't open a menu/], [/CLICK/]],
  ["grab: a buy outlives a dropped run, no second buy", "grab_dry.js", [mod("goblin_holdout/grab.js"), "resume"], {}, [/ready \(bazaar\)/, /eggs at: 7:2$/m], [/BUY[^\n]*\n[\s\S]*BUY/]],
  ["locate: stale anchors replaced after an unseen lobby change", "locate_dry.js", [repo, "goblin"], { STALE: "1" }, [/another lobby/]],
  ["governor: full run, warps after jungle, places at the end", "governor_dry.js", ["flow"], {}, [/PLAN next jungle/, /PLAN next \w+ via \/warp nucleus \(.*warp forced\)/, /START placer/, /LOOP placed/], [/PLAN next \w+ direct[\s\S]*PLAN next \w+ direct/]],
  ["governor: starting inside the jungle temple warps out first", "governor_dry.js", ["startjungle"], {}, [/PLAN next jungle via \/warp nucleus \(.*warp forced\)/]],
  ["governor: bal timer from the kill line, bal goes when his respawn beats the trip", "governor_dry.js", ["baldead"], {}, [/BAL kill \("Bal looks weak/, /PLAN next bal .*bal wait ~\d+s.*Bal 6s/, /LOOP placed/]],
  ["governor: bal up after a shake jumps the queue", "governor_dry.js", ["balup"], {}, [/BAL up \(ground shake\)/, /^0\.1s \[GOV\] PLAN next bal/m]],
  ["governor: player chat never starts the bal timer", "governor_dry.js", ["playerchat"], {}, [/PLAN next jungle .*Bal \?\?\?/], [/BAL kill \("/]],
  ["governor: tab list \"Not Placed\" counts as found, commissions ignored", "governor_dry.js", ["tabnotplaced"], {}, [/TAB crystals: jungle missing, precursor found, goblin missing, divan missing, bal missing/], [/START precursor/]],
  ["governor: tab list crystals already found or placed are skipped", "governor_dry.js", ["tab"], {}, [/TAB crystals: jungle found, precursor missing, goblin missing, divan placed, bal missing/, /done precursor, goblin, bal/], [/START jungle/, /START divan/]],
  ["governor: a failed module warps to the nucleus and retries", "governor_dry.js", ["fail"], {}, [/RETRY precursor failed/, /PLAN next precursor via \/warp nucleus/, /LOOP placed/]],
  ["governor: dormant bal is left for later and come back to", "governor_dry.js", ["baldormant"], {}, [/doing the rest first/, /PLAN next precursor/, /PLAN next bal .*bal wait/, /done jungle, precursor, goblin, divan, bal/]],
  ["governor: bal growing past the dormant cutoff is fought, not left", "governor_dry.js", ["balgrow"], {}, [/BAL up \(growing, full in 2\ds\)/, /BAL fightable in ~2\ds, staying/, /done bal/, /LOOP placed/], [/doing the rest first/, /BAL kill \(dormant/]],
  ["governor: bal seen shrinking on arrival is pushed back at once, not after 15s", "governor_dry.js", ["balshrink"], {}, [/BAL kill \(seen shrinking\), respawn due in 50s/, /^\d+\.\ds \[GOV\] BAL fightable in ~7\ds .*doing the rest first/m, /PLAN next jungle[\s\S]*PLAN next bal/, /LOOP placed/], [/BAL kill \(dormant at his spawn/]],
  ["governor: bal dormant on arrival guessed from the middle of his kill window, stays when leaving costs as much", "governor_dry.js", ["baldormantsig"], {}, [/BAL kill \(dormant on arrival, middle of when he can have died\), respawn due in 18s/, /BAL fightable in ~43s, staying/, /DONE bal/, /LOOP placed/], [/doing the rest first/, /BAL kill \(dormant at his spawn/]],
  ["governor: bal seen dead on the way in turns around before the ledge", "governor_dry.js", ["baltravel"], {}, [/BAL kill \(seen shrinking\)/, /BAL fightable in ~\d+s .*doing the rest first/, /LOOP placed/], [/DONE bal[\s\S]*BAL kill \(seen shrinking\)/]],
  ["governor: bal's loadout swap still counts as one kill", "governor_dry.js", ["balloadout"], {}, [/BAL kill \(our bal run saw him die\)/, /LOOP placed/], [/BAL kill[^\n]*\n[\s\S]*BAL kill/]],
  ["governor: divan's storage fetch counts as work, not as the leg", "governor_dry.js", ["divanfetch"], {}, [/LEARN divan: leg (19|2[0-3])\.\ds over \d+ blocks, work 66\.0s/]],
  ["governor: a second structure under one name (pete near the king) isn't a new lobby; two moving or a world load is", "governor_dry.js", ["lobby"], {}, [/-- second pete\n\[GOV\] LOBBY Pete moved \d+ blocks, but no other structure moved: same lobby/, /-- lobby B\n\[GOV\] LOBBY [^\n]*moved[^\n]*moved[^\n]*new lobby/, /-- after a world load\n\[GOV\] LOBBY the world reloaded in the hollows: new lobby/], [/-- both petes\n\[GOV\]/]],
  ["governor: sub-settings only show in their own section", "governor_dry.js", ["mount"], {}, [/VISIBLE toggles=false \[Mines of Divan\]: Tools From Storage\n/, /VISIBLE toggles=true \[Mines of Divan\]: Tools From Storage, Tool Storages\n/, /VISIBLE toggles=false \[Bal\]: Weapon Slot, Wither Cloak, Loadout Swap\n/, /VISIBLE toggles=true \[Bal\]: Weapon Slot, Wither Cloak, Loadout Swap, Fight Loadout, Return Loadout\n/, /dependsOn calls: 0/], [/VISIBLE toggles=true \[(Nuc Run|Jungle Temple|Goblin Holdout|Bal)\]:.*Tool Storages/, /VISIBLE toggles=true \[(Nuc Run|Jungle Temple|Goblin Holdout|Mines of Divan)\]:.*Loadout\b(?! Swap)/]],
  ["governor: nuc_run/ shows one card (the gate), every setting on the macro", "governor_dry.js", ["mount"], {}, [/^module Nuc Run Watchers\n/, /exported gate: Nuc Run Watchers/, /macro Nuc Run \[Crystal Hollows\] settings: Section \(Nuc Run\/Jungle Temple\/Precursor City\/Goblin Holdout\/Mines of Divan\/Bal\), HUD Panel, Grab Menu Command, Detailed Trace, Show Anchor, High Ping Retry, Jungle Grabber, Key Amount, Key Slot, Precursor Grabber, Apparatus Amount, Apparatus Slot, Nucleus Shortcut, Goblin Grabber, Egg Amount, Egg Slot, Tools From Storage, Tool Storages, Weapon Slot, Wither Cloak, Loadout Swap, Fight Loadout, Return Loadout\n/, /keybind Toggle Nuc Run \(key 0\)/], [/^module (?!Nuc Run Watchers$)/m, /not under Nuc Run/, /settings left on module/, /Start \/ Stop/]],
  ["governor: panel status mid-run and run averages over two loops", "governor_dry.js", ["loopstats"], {}, [/MID jungle=done\(\d+s\) precursor=done\(\d+s\) goblin=current divan=left bal=left eta [1-9]\d*s/, /RUN run took 28\d\.\ds; session avg/, /STATUS run 3, session 2 runs avg 28\d\.\ds best 28\d\.\ds, all time 2/, /runStats \{"count":2,/]],
  ["governor: hud panel draws once the macro starts", "governor_dry.js", ["mount"], {}, [/hud nuc_run_panel/, /panel: NUC RUN \| #1 \| 0:00 \|[^\n]*Precursor \| Sapphire[^\n]*BAL \| \? \| ETA \| - \| AVG \| - \| averages after the first full run/]],
  ["reload: saved jungle, den and bal cage come back", "governor_dry.js", ["mount"], { SEED: '{"jungle.origin":"{\\"x\\":307,\\"y\\":110,\\"z\\":443,\\"from\\":\\"guardian\\"}","goblin.den":"{\\"anchor\\":{\\"x\\":397,\\"y\\":125,\\"z\\":734},\\"t\\":2,\\"from\\":\\"scan\\"}","bal.cage":"{\\"x\\":700,\\"y\\":40,\\"z\\":320}"}' }, [/Jungle Temple: waypoints restored from before the reload \(307, 110, 443\)/, /Goblin Holdout: den restored from before the reload \(397, 125, 734, rot 180\)/, /Bal: cage restored from before the reload \(700 40 320\)/]],
];

let failed = 0;
for (const [label, file, args, env, checks, forbidden = []] of CASES) {
  const r = spawnSync(process.execPath, [dev(file), ...args], { env: { ...process.env, ...env }, encoding: "utf8", timeout: 60000 });
  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const missing = checks.filter((re) => !re.test(out));
  const bad = forbidden.filter((re) => re.test(out));
  const ok = r.status === 0 && !missing.length && !bad.length;
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) {
    if (r.status !== 0) console.log(`      exit ${r.status}: ${(r.stderr || "").split("\n").find((l) => /Error/.test(l)) || ""}`);
    for (const re of missing) console.log(`      expected ${re}`);
    for (const re of bad) console.log(`      should not have ${re}`);
  }
}
console.log(`\n${CASES.length - failed}/${CASES.length} passed`);
process.exit(failed ? 1 : 0);
