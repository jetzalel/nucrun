// travel to the mines -> metal detector until a scavenged item drops -> hand it to its keeper -> repeat for all four
// -> into reach of the Jade crystal's barrier box (its roof by etherwarp when the planner can) -> claim
const solver = require("./solver");
// the module's own walks and planner warps, planned off the game thread (see walker.js)
const walker = require("./walker");
const pathq = require("./pathq");
const crystal = require("./crystal");
const createTravel = require("./travel");
const createRunStats = require("./runstat");
const { createStorageGrab, parseStorages } = require("./storage");
const { createLoadoutSwap } = require("./loadout");

// keeper type -> the scavenged item it takes (name or skyblock id, colour codes stripped)
const ITEMS = {
  lapis: { name: /scavenged lapis sword/i, id: /^dwarven_lapis_sword$/i, label: "Lapis Sword" },
  gold: { name: /scavenged golden hammer/i, id: /^dwarven_gold_hammer$/i, label: "Golden Hammer" },
  diamond: { name: /scavenged diamond axe/i, id: /^dwarven_diamond_axe$/i, label: "Diamond Axe" },
  emerald: { name: /scavenged emerald hammer/i, id: /^dwarven_emerald_hammer$/i, label: "Emerald Hammer" },
};
const TYPES = Object.keys(ITEMS);
const DETECTOR = { name: /metal detector/i, id: /^dwarven_metal_detector$/i };

// keeper lines (wiki): "Excellent! You have returned the Scavenged Lapis Sword to it's rightful place!",
// "You found all of the items! Behold... the Jade Crystal!", and the already-done replies
const RETURNED = /returned the scavenged (lapis sword|golden hammer|diamond axe|emerald hammer)/i;
const RETURNED_TYPE = { "lapis sword": "lapis", "golden hammer": "gold", "diamond axe": "diamond", "emerald hammer": "emerald" };
const ALREADY_RESTORED = /already restored/i;
const ALL_FOUND = /found all of the items|behold.{0,6}jade crystal/i;
// all four already in and the crystal out, waiting to be punched (11-12 19:32: three runs clicked the Keeper of diamond
// with these replies and gave up "never took the Diamond Axe")
const CRYSTAL_WAITING = /punch the crystal in front of me|haven'?t collected the jade crystal/i;
const CRYSTAL_NOT_PLACED = /haven'?t placed the jade crystal/i;
const CRYSTAL_PLACED_ALREADY = /already placed the jade crystal/i;
const DETECTOR_GIVEN = /take this metal detector/i;
// "You found Scavenged Diamond Axe with your Metal Detector!" (also gemstones / powder)
const TREASURE_FOUND = /you found .+ with your metal detector/i;
const CRYSTAL_CLAIMED = /crystal found/i;
const CRYSTAL_ALREADY = /already (obtained|placed) this crystal/i;
const CRYSTAL_REFUSED = /haven'?t earned this crystal/i;

// travel to the mines, same planner/bridge/walk split as the precursor and goblin runs
// treasure spots reach ~61 blocks out diagonally and 22 below the keepers; generous margins so a run started
// anywhere near the mines hunts instead of travelling
const MINES_RADIUS = 80;
const MINES_BELOW = 35;
// treasure offsets sit 19-22 below the centre, so the floor you walk on is about here
const FLOOR_DY = -21;
const STAND_SEARCH = 6;
// the trip in ends once the sidebar says Mines of Divan (or this close to the centre when it can't be read)
const ARRIVE_FLAT = 30;
// real arrivals 11-04 were 8-44 out
const ARRIVE_SIDEBAR_FLAT = 50;
const LANDING_REFRESH_TICKS = 20;
// the landings seen are for the mines this close to where they were seen: further off is another lobby's
const LANDINGS_SAME = 15;
// only a list seen this close to the mines is kept: one seen from a trip stuck further off is that trip's
const LANDINGS_KEEP_NEAR = 40;
const LANDINGS_SEEN = { lobby: null, center: null, list: [] };
const lobbyNow = () => (globalThis.__nucServerId ? globalThis.__nucServerId() : skyblock.lobby && skyblock.lobby() ? skyblock.lobby().serverId : null);
// etherwarp only lands on a full block with room above; the mines' middle at keeper level is carpet, which the planner
// refused every time, so the trip in tries a list of full blocks: keeper floors, the centre, then the treasure floor
const NOT_FULL_BLOCK = /air|carpet|slab|stairs|pane|fence|wall|trapdoor|door|button|pressure_plate|torch|sign|banner|bed|chest|snow|vine|ladder|rail|flower|lantern|chain|bars|head|skull|pot|candle|scaffold|leaves|grass|fern|bush|cobweb|lever|repeater|comparator|campfire|anvil|cauldron|hopper|bell|rod|cluster|bud|dripstone|sapling|mushroom|coral|kelp|water|lava|fire/;
const LANDING_SEARCH = 3;
const MAX_LANDINGS = 8;

const KEEPER_SEARCH = 96;
const KEEPER_REACH = 2.8;
// any part of him counts for the hand-in, his head too: off his floor but this close to his body (eye to the nearest
// point of his 0.6 x 1.95 box) with some of him in sight, hand in from here (11-04: a player walled the emerald keeper
// into a pit with only his head showing; the warp landed on the rim 2 above, we walked down into the pit and got stuck)
const BODY_REACH = 3;
const BODY_HALF = 0.3;
const BODY_HEIGHT = 1.95;
const KEEPER_WALK_TIMEOUT_MS = 25000;
const KEEPER_FLOOR_SLACK = 0.5;
const KEEPER_ABOVE_SLACK = 1.5;
const KEEPER_CLIMB_RANGE = 1.2;
const KEEPER_CLIMB_WALK_MS = 4000;
const GIVE_TRIES = 3;
// aims that end off the keeper before entity.interact is used anyway
const GIVE_MISSES = 4;
const KEEPER_BODY_NEAR = 0.8;
// a fake player's name, same as the king's body in goblin
const NPC_NAME = /^[a-z0-9]{10}$/;
const GIVE_CONFIRM_MS = 1500;
// how close the last owed keeper has to be for a click to ask him before a hunt for his item
const ASK_RANGE = 8;
const CROSSHAIR_WAIT_MS = [350, 900];
const AFTER_GIVE_MS = [200, 350];

// hunting: stand still, take a reading that arrived after the stop, intersect the candidates
const SETTLED_SPEED = 0.01;
const SETTLED_TICKS = 3;
const READ_DELAY_MS = 250;
const READ_TIMEOUT_MS = 4000;
const READ_TIMEOUTS = 3;
// the Mines of Divan area ends just under the treasure floor: below it (feet y 68 here) the detector goes quiet and
// the chests ignore clicks, so stand spots need feet at the floor or higher and a drop below gets climbed back out of
const DIVAN_AREA = /mines of divan/i;
const MIN_FEET_DY = -21;
const FLOOR_READ_FRESH_MS = 300;
const FLOOR_SETTLE_MS = 700;
const CLIMB_REACH = 6;
const CLIMB_TRIES = 6;
const CLIMB_WIDEN = 4;
// with several candidates left, walking toward one prunes the rest; re-read after this many blocks
const PROBE_STEP = 8;
const DIG_WAIT_MS = 2500;
// polinex's metal detector macro won't start until the sidebar says Mines of Divan (11-03 14:49: handed over 0.1s
// after the trip arrived on the area's edge, "start failed" twice and divan was skipped): wait this long for it
const SIDEBAR_WAIT_MS = 5000;
const DIG_CLICK_GAP_MS = [250, 350];
const DIG_TRIES = 2;
const TREASURE_TIMEOUT_MS = 90000;
// Polinex Detector: its own metal detector macro digs the Scavenged items; given back this long without all of them
const NATIVE_TIMEOUT_MS = 360000;
// a dig stands still a few seconds; 11-20 run 2 stood 11s at 1.6m then dug it, run 3 stood 45s and never did
const NATIVE_STALL_MS = 15000;
const NATIVE_STILL_MOVE = 1;
const NATIVE_RESUME_MAX = 3;
// polinex's metal detector macro sometimes switches itself off part way (user 11-21: no drill in the hotbar), and
// turning it back on carries on fine: started again this many times a run, unless a failsafe just went off or it
// stopped within NATIVE_RESTART_MIN_MS of starting
// with Polinex Detector on our own hunt is never used (user 11-22: it fell back to it after one self-off), so a stall
// by a treasure is a restart too, and the budget is bigger
const NATIVE_RESTARTS = 5;
const NATIVE_RESTART_MIN_MS = 3000;
// the client's own lines, not a player saying the word or cerberus naming one
const FAILSAFE_LINE = /^(?!.*mentioned a ).*(\[(cerberus|polinex)\].*(failsafe|detected|incorrect|unable)|disabling current macro)/i;
// 11-25 00:55: turned back on 20s after an etherwarp failsafe
const FAILSAFE_RECENT_MS = 30000;
// a warp it can't make from a spot is planned again from there every time (11-25 00:55, two runs of it): off the spot
// first, and a second stall there ends the run for the governor's retry from the nucleus
const MOVE_OFF_MIN = 4;
const MOVE_OFF_MAX = 9;
const SAME_SPOT = 3;
const NATIVE_MACRO = "Metal Detector Macro";
const AFTER_FIND_MS = [300, 500];
const EMPTY_READS = 6;
const MISSES_KEPT = 2;
const HUNT_WARP_MIN = 10;
const HUNT_WARP_DY = 3;
// a dropped spot that a later reading still points at gets this many more goes per search
const REVIVE_MAX = 2;
// goes spent this far from where the reading now comes from don't count: three nav fails 75 out used them up, then
// readings from right beside the chest matched nothing and the hunt wandered (10-21 19:26)
const REVIVE_FRESH_DIST = 10;
// a spot missing from the list still gets found: with this many readings from spread-out spots, solve for the block directly
const FREE_SOLVE_MIN_READS = 3;
const FREE_SOLVE_SPREAD = 3;
const FREE_SOLVE_TOLERANCE = 0.2;
const FREE_SOLVE_RADIUS = 55;
const FREE_SOLVE_DY = [-30, 5];
const FREE_SOLVE_CLUSTER = 2.5;
const FREE_SOLVE_KEEP = 12;
const VANISH_LIMIT = 3;
// no chest anywhere near the spot means the guess was wrong, so re-read quickly instead of waiting out DIG_WAIT_MS
const NO_CHEST_WAIT_MS = 700;
const WARP_MIN_DIST = 8;
// Nuc Run's Blatant Etherwarp (user 11-21): keeper legs warp from this close, go by polinex's blatant follower
// (etherwarp.blatantTo, the Etherwarp Engine's Rotate or 1 Tick mode, sneak held) and skip instant transmission;
// if the follower gives up, the usual etherwarp planner leg
const BLATANT_WARP_MIN_DIST = 4;
const BLATANT_BUDGET_MS = 600;
const blatant = () => {
  try {
    const f = globalThis.__nucBlatant;
    return typeof f === "function" ? !!f() : !!f;
  } catch (e) {
    return false;
  }
};
const WARP_LEG_TIMEOUT_MS = 20000;
// an IT leg off the keepers' floor that drops this far under it is falling into the mines: polinex lost its aim onto a
// covered landing (11-18 gold -> lapis: arced to y102, fell to y69, climbed back, 7.6s; it gives up itself only after
// ~6.2s). stopped there, or when it stops closing in, and the etherwarp planner takes it on
const IT_LEG_DIP = 3;
const IT_LEG_PROGRESS = 1;
const IT_LEG_STALL_MS = 1200;
// a climb from the treasure floor falls back between casts on its way up (21 of 22 on 11-18), so it gets longer
const IT_LEG_STALL_CLIMB_MS = 1800;
const IT_LEG_FIRST_MS = 1500;
// this far below the landing is the climb from the treasure floor (y70 to the keepers' y90)
const CLIMB_ETHER_DY = 8;
// a landing that needed rescuing or took this long is not aimed for again this lobby
const IT_LEG_SLOW_MS = 3500;
// a keeper's floor block with something solid this far above it is under his alcove's roof, hard to aim onto from afar
const COVER_UP = 8;
// the keeper whose floor an IT leg's landing is on
const IT_DROP_KEEPER = 6;
const COVERED_COST = 6;
const WARP_QUICK_FAIL_MS = 1500;
const REPOSITION = 5;
// a mined-out mines leaves fixed spots unreachable on foot, so every hunt move picks the closest stand spot
// near its goal that nav can walk to (nav.distances, one call), else one in direct etherwarp sight, else the planner
const TREASURE_REACH = 6;
const PROBE_REACH = 3;
const REACH_DY = 4;
const REACH_CANDIDATES = 48;
const REACH_COST_CAP = 1500;
const REACH_PRICE_MS = 3000;
const REACH_COST_WEIGHT = 0.05;
const STAND_ARRIVAL = 0.7;
const GO_TIMEOUT_MS = 15000;
const GO_STALL_TICKS = 30;
// then face the treasure from there and walk straight onto it, jumping up a block if it sits higher
// standing anywhere on the block's top counts; sneak keeps the walk from stepping off a mined-out pillar
const ON_TREASURE = 0.8;
// the treasure shows up as a chest; once one is in reach with a clear line from the eye, stop and open it
const CHEST_REACH = 4.3;
// unanswered clicks: shrink the reach and walk in closer, at most this many times before re-reading
const CHEST_NO_REPLY_MS = 1200;
const CHEST_STEP_IN = 0.5;
const CHEST_MIN_REACH = 1.3;
const CHEST_STEP_INS = 2;
const CHEST_MAX_CLICKS = 9;
// the real attack key first; one right click if that goes unanswered (user: more than one bugs out), then the left fallbacks
const CLICK_ORDER = ["attackKey", "rightClick", "attackKey", "legitLeft", "legitLeft", "leftClick", "leftClick"];
const CLICK_REPEAT_FROM = 3;
// lives on the run, not the search: a find starts a new search on the same tick and must still release the key
const KEY_TAP_TICKS = 2;
// a treasure chest is 0.875 tall, so standing on one puts the feet at floor - 0.125
const FLOOR_SLACK = 0.2;
// "out of the area" only counts as having fallen below the floor this close to (or under) the estimated floor
const BELOW_FLOOR_SLACK = 2;
const DROP_WALKS = 2;
// the sidebar takes about a second to switch areas: out of the mines only counts once it has said so this long
// (00:35, a climb back to y 69 read "outside" on 5 ticks in a row and the run gave up with 6 climbs in 0.5s)
const OUT_CONFIRM_MS = 1200;
// a detector reading this fresh, taken where you stand, proves you're inside (it only reads in the mines)
const INSIDE_READ_MS = 1500;
// a chest that vanishes before answering may come back: step this far off and read again instead of dropping the spot
const VANISH_STEP_BACK = 4;
const CHEST_CLICKS = 3;
const CHEST_CLICK_FALLBACK_MS = 400;
// 770 answered chest clicks all had the crosshair on it, 44 without got none; from right above a floor chest the
// look never lands (13:34), so an eye this close (flat) to the chest steps off to the side, never clicks blind
const CHEST_MIN_FLAT = 1.0;
const SIDE_STAND_FLAT = 2;
const CHEST_OFF_AIMS = 2;
// a chest is 0.875 tall
const CHEST_TOP_AIM = 0.8;
const AIM_MARGIN = 0.12;
const CHEST_SIDE_STEPS = 2;
const LOS_STEP = 0.05;
const EYE_HEIGHT = 1.62;
const NO_SIGHT_PENALTY = 8;
// blocked from the chest this many times: plan a new stand spot, and past REAPPROACH_DROP give up on the spot
const REAPPROACH_REPLAN = 2;
const REAPPROACH_DROP = 4;
const APPROACH_PITCH = 25;
const APPROACH_RELEASE = 0.3;
const APPROACH_JUMP_DIST = 1.9;
const APPROACH_MAX_DIST = 7;
const APPROACH_MAX_TICKS = 100;
const APPROACH_STALL_TICKS = 15;
const STALL_MOVE = 0.01;
const MINES_ABOVE = 15;

const CLAIM_ARRIVAL = 0.4;
const CLAIM_WALK_TIMEOUT_MS = 20000;
const CLAIM_CLICKS = 5;
const CLAIM_PATIENCE_MS = 6000;
// the box's roof (an etherwarp landing) wins over a ground spot up to this many blocks closer
const ROOF_PREFERENCE = 20;
// the box loads with the mines, but give a late chunk a moment
const BOX_WAIT_MS = 3000;
// the middle of the jade box from the mines centre (its max corner is SkyHanni's centre + CRYSTAL_MAX_CORNER)
const BOX_HINT_DY = 11;

const MIN_HEALTH = 10;

const skewed = (a, b) => a + (b - a) * [Math.random(), Math.random(), Math.random(), Math.random()].sort((x, y) => x - y)[1];
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const fmtB = (p) => `(${p.x}, ${p.y}, ${p.z})`;
// player.yaw() comes back unwound (-190 for 170)
const normYaw = (a) => ((a % 360) + 360) % 360;
const yawDelta = (to, from) => ((to - from) % 360 + 540) % 360 - 180;

// see walk() / walkFailed()
const WALK_SETTLE_MS = 250;
const WALK_RETRIES = 1;
// keepers handed their item stay handed in until the crystal is claimed: a retried run that forgot them sent the
// detector macro after three items that no longer exist (11-04 01:59, 360s, then divan skipped)
const HANDED_KEEP_MS = 15 * 60 * 1000;
const HANDED_SAME_CENTRE = 6;
// a keeper's spot the planners can't start from (11-04: emerald's at (755.5, 91, 423.5), warp and walk both failed in
// under 0.3s, three times): step this long toward the mines' middle, then plan again
const STEP_OFF_MS = 700;
// a keeper walled into a 1x1 pit with only his head showing (a player's build, 11-04 emerald): his floor is a hole we
// can't walk out of, so one direct cast onto a rim block gets us out (the cast aims at the block, not its top)
const BOX_OUT_RADIUS = 3;
const BOX_OUT_MS = 2500;
// still no way on after the step-off (11-04 lapis, a wider player build round the keepers): cast straight at the
// next keeper's landing, then at the nearest higher floors around, one try each
const ESCAPE_RADIUS = 6;
const ESCAPE_TRIES = 4;
const ESCAPE_CAST_MS = 1500;
// spots neither planner left from are kept for the lobby: a leg from there casts straight out at once (11-04: all
// four keepers built in by a player, each leg ~3s of failed planning and a step-off before the cast)
const TRAP_RANGE = 2.5;
const TRAP_KEEP_MS = 60 * 60 * 1000;

module.exports = function createRunner(tracer, getCenter, onEnd, options) {
  const stats = createRunStats({ tag: "[MOD]", title: "Mines of Divan" });
  const loadout = createLoadoutSwap({ log: tracer.log, say: (m) => script.chat(`§aMines Run: ${m}`) });
  let run = null;
  // storages found with no tools in them aren't opened again until nuc run is started anew (a resume keeps them);
  // standalone there's no macro, so they're kept while the script is loaded
  const emptyStorages = new Set();
  let emptySince = null;
  let handedIn = { centre: null, types: new Set(), at: 0 };
  // the governor's side of it (one script context): digOnly: dig the next run's tools and stop, no keepers; leave: why to
  // stop between treasures, keeping what's dug; carried(): tools on us
  const ASKED = globalThis.__nucDivan || (globalThis.__nucDivan = { digOnly: false, leave: null, carried: null });
  ASKED.carried = () => TYPES.filter((t) => findItem(ITEMS[t]).anywhere > 0).length;

  // steps it can stop at as they stand; the detector macro is handed back first
  const LEAVE_STEPS = ["travel", "detector", "hunt"];
  function askedToLeave() {
    if (!ASKED.leave) return false;
    if (run.native) {
      if (!run.native.handBack && !nativePaused()) Object.assign(run.native, { handBack: true, left: true, why: ASKED.leave });
      return false;
    }
    if (!LEAVE_STEPS.includes(run.step) || run.nativeAgain) return false;
    leaveNow();
    return true;
  }
  function leaveNow() {
    const why = ASKED.leave || "asked to leave", have = carried().length;
    ASKED.leave = null;
    run.noRetry = true;
    finish(ASKED.digOnly, `${why} (${have} tool(s) carried)`);
  }
  let traps = { centre: null, spots: [] };
  let itBad = { centre: null, keys: new Set() };

  function lobbyItBad() {
    if (!itBad.centre || flatDist(itBad.centre, run.center) > HANDED_SAME_CENTRE) itBad = { centre: run.center, keys: new Set() };
    return itBad.keys;
  }
  const blockKey = (b) => `${b.x},${b.y},${b.z}`;
  const covered = (x, y, z) => { for (let dy = 3; dy <= COVER_UP; dy++) if (world.isSolid({ x, y: y + dy, z })) return true; return false; };

  function lobbyTraps() {
    if (!traps.centre || flatDist(traps.centre, run.center) > HANDED_SAME_CENTRE) traps = { centre: run.center, spots: [] };
    traps.spots = traps.spots.filter((t) => Date.now() - t.at < TRAP_KEEP_MS);
    return traps.spots;
  }

  const trappedHere = (p) => lobbyTraps().some((t) => Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) <= TRAP_RANGE);

  function forgetHanded() {
    handedIn = { centre: null, types: new Set(), at: 0 };
  }

  function markDone(type) {
    run.done[type] = true;
    run.remembered.delete(type);
    if (tracer.jadeUsedAt() > handedIn.at) forgetHanded();
    if (!handedIn.centre || flatDist(handedIn.centre, run.center) > HANDED_SAME_CENTRE) handedIn = { centre: run.center, types: new Set(), at: 0 };
    handedIn.types.add(type);
    handedIn.at = Date.now();
  }

  // 11-06: an etherwarp cast with the crosshair on the Keeper of diamond handed his axe in mid-flight; unseen, the
  // detector macro dug 287s for an item already returned
  function noticeReturns() {
    let ms = run.returnScanMs;
    for (let m = tracer.chatSince(ms, RETURNED); m; m = tracer.chatSince(ms, RETURNED)) {
      ms = m.ms + 1;
      const t = RETURNED_TYPE[RETURNED.exec(m.text)[1].toLowerCase()];
      if (run.done[t]) continue;
      markDone(t);
      tracer.log("GIVE", `${t} returned outside a give (step ${run.step}): "${m.text}"`);
    }
    run.returnScanMs = ms;
  }

  function crystalClaimed() {
    run.crystalDone = true;
    forgetHanded();
  }

  // refused with keepers only remembered as done (11-22 bug report: claimed by hand, so the next runs never dug)
  function huntAgain(why) {
    if (!run.remembered.size) return false;
    say(`§e"${why}": forgetting the earlier hand-ins (${[...run.remembered].join(", ")}), getting the tools`);
    for (const t of run.remembered) run.done[t] = false;
    run.remembered.clear();
    forgetHanded();
    stopWarps();
    releaseControls();
    Object.assign(run, { allDone: false, allCarried: false, keeper: null, keeperMode: null, claimMode: null, claimSpot: null, claimPlan: null, clicker: null, roofFailed: false, warp: null, walk: null });
    if (options && options.fromStorage() && TYPES.some((t) => !run.done[t] && !findItem(ITEMS[t]).anywhere)) enter("fetch");
    else decide();
    return true;
  }

  function say(msg) {
    script.chat(`§aMines Run: §f${msg}`);
    tracer.log("RUN", msg);
  }

  // walker.failed() can still hold the previous walk's result for a tick or two after a new walkTo (precursor stopped
  // 0.4s into a slab walk that worked fine the next run), and a real miss often works on a second ask: a failure only
  // counts once the walk has settled, and the same walk is asked for again once before the run gives up
  function walk(target, options) {
    run.walk = { target, options, at: Date.now(), retries: 0 };
    return walker.walkTo(target, options);
  }

  const walkSettled = () => !run.walk || Date.now() - run.walk.at >= WALK_SETTLE_MS;
  // walker.finished() has the same stale tick or two as failed()
  const walkDone = () => !!run.walk && walkSettled() && walker.finished();

  function walkFailed() {
    const w = run && run.walk;
    if (!w || Date.now() - w.at < WALK_SETTLE_MS || !walker.failed()) return false;
    if (w.retries >= WALK_RETRIES) return true;
    w.retries++;
    w.at = Date.now();
    walker.stop();
    const ok = walker.walkTo(w.target, w.options);
    tracer.log("WARN", `nav failed toward ${fmt(w.target)} from ${fmt(player.pos())}, asking again (retry ${w.retries}) started=${ok}`);
    return !ok;
  }

  // a failed step goes back to an earlier one (RECOVER) instead of ending the run, within runstat.js's budget;
  // stops the player or the game caused, and missing items, never retry
  const RECOVER = {
    // the treasure hunt and the hand-ins are left alone: their own retries already cover what's safe to redo
    travel: { to: "travel", reset: () => ({ warp: null }) },
    toKeeper: { to: "toKeeper", reset: () => ({ warp: null, walk: null }) },
    toClaim: { to: "toClaim", reset: () => ({ warp: null, walk: null }) },
    // nothing in reach or the crosshair never on the box: plan the spot again
    claim: { to: "toClaim", reset: () => ({ warp: null, walk: null }) },
  };

  function recover(reason) {
    const r = RECOVER[run.step];
    if (!r || run.noRetry || !stats.canRecover(reason)) return false;
    const from = run.step;
    stats.recover(from, r.to, reason);
    say(`§e${reason}; retrying from ${r.to} (${stats.recoveries()}/${stats.max})`);
    if (run.travel) run.travel.stop();
    run.travel = null;
    walker.stop();
    stopWarps();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
    Object.assign(run, r.reset());
    enter(r.to);
    return true;
  }

  function finish(ok, reason) {
    if (!run) return;
    if (!ok && recover(reason)) return;
    // handing back mid-hunt (death, world change, toggled off) starts nuc run again, which drops or retries us
    if (run.native && run.native.t && run.native.t.running()) {
      tracer.log("NATIVE", `handing back from ${run.native.name}: ${reason}`);
      run.native.t.stop();
    }
    if (run.fetch) run.fetch.stop();
    if (run.ld) {
      loadout.reset();
      if (inventory.isOpen() && !(globalThis.__nucHelper && globalThis.__nucHelper())) inventory.close();
    }
    if (run.travel) run.travel.stop();
    releaseControls();
    stopWarps();
    player.setKey("sprint", false);
    player.setKey("sneak", false);
    player.setKey("jump", false);
    player.setKey("attack", false);
    say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
    tracer.stop(reason);
    stats.end(ok, reason);
    run = null;
    onEnd(ok);
  }

  function finishEarly(reason) {
    script.chat(`§aMines Run: §c${reason}`);
    tracer.stop(reason);
    if (!stats.active()) stats.begin();
    stats.end(false, reason);
    onEnd(false);
  }

  function enter(step) {
    // per-step counters start clean
    if (step === "toKeeper") {
      run.tries = 0;
      run.clickedAt = 0;
      run.aimedAt = 0;
      run.walkAt = 0;
      run.walkingToEntity = false;
      run.keeperMode = null;
      run.climb = null;
      run.walkPending = true;
    }
    if (step === "toClaim") {
      run.claimMode = null;
      run.walkPending = false;
      run.claimedAt = 0;
      run.clicks = 0;
      run.nextClick = 0;
      run.claimSpot = null;
      run.clicker = null;
    }
    if (step === "travel") run.travel = null;
    if (step === "hunt") run.walkAt = 0;
    stats.step(step);
    run.step = step;
    run.stepAt = Date.now();
    run.stepTicks = 0;
    say(`step ${step}`);
  }

  const elapsed = () => Date.now() - run.stepAt;

  // the etherwarp follower aims on its own; a leftover general or nav rotation fights it and no warp ever fires
  function releaseControls() {
    walker.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
  }

  function stopWarps() {
    walker.ether.stop();
    transmission.stop();
    if (run && run.warp && run.warp.blatant && run.warp.started) {
      etherwarp.stop();
      player.setKey("sneak", false);
    }
  }

  function findItem(match) {
    const found = [];
    for (let slot = 0; slot < 36; slot++) {
      const it = player.itemInfo(slot);
      if (it && (match.name.test(util.stripColor(it.name || "")) || match.id.test(it.id || ""))) found.push(slot);
    }
    return { hotbar: found.find((s) => s < 9) ?? -1, inventory: found.find((s) => s >= 9) ?? -1, anywhere: found.length };
  }

  const detector = () => findItem(DETECTOR);
  // keepers whose item is in the inventory and still owed
  const carried = () => TYPES.filter((t) => !run.done[t] && findItem(ITEMS[t]).anywhere > 0);

  function floorPoint() {
    return { x: run.center.x, y: run.center.y + FLOOR_DY, z: run.center.z };
  }

  // not a chest: 04:27 picked the treasure chest's top as a stand spot and four etherwarps onto it never went
  function standable(x, y, z) {
    return world.isSolid({ x, y, z }) && !/chest/.test(world.blockAt(x, y, z)) && !world.isSolid({ x, y: y + 1, z }) && !world.isSolid({ x, y: y + 2, z });
  }

  // a floor block near `point` with room to stand, closest to you; null if none is loaded
  // (nearly) every side at feet height is solid: a pit no walk leaves
  function boxedIn(p) {
    const x = Math.floor(p.x), y = Math.floor(p.y + 0.01), z = Math.floor(p.z);
    // 3 of 4: one side of the 11-04 emerald pit didn't read solid and the 4-side check never fired
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => world.isSolid({ x: x + dx, y, z: z + dz })).length >= 3;
  }

  // the nearest floor above the pit's floor to cast out onto, toward the mines' middle on a tie
  function rimOut(p) {
    const fx = Math.floor(p.x), fy = Math.floor(p.y + 0.01), fz = Math.floor(p.z);
    let best = null;
    for (let dx = -BOX_OUT_RADIUS; dx <= BOX_OUT_RADIUS; dx++) {
      for (let dz = -BOX_OUT_RADIUS; dz <= BOX_OUT_RADIUS; dz++) {
        if (!dx && !dz) continue;
        for (let dy = 0; dy <= 3; dy++) {
          const x = fx + dx, y = fy + dy, z = fz + dz;
          if (!standable(x, y, z) || boxedIn({ x: x + 0.5, y: y + 1, z: z + 0.5 })) continue;
          const cost = Math.hypot(dx, dz) + Math.hypot(x + 0.5 - run.center.x, z + 0.5 - run.center.z) * 0.01;
          if (!best || cost < best.cost) best = { x, y, z, cost };
          break;
        }
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  // one tick of a step-off (keys forward toward the middle) or of casts out (run.stepOff.rim / .casts): true while
  // under way, false once done (keys and etherwarp let go)
  function stepOffTick() {
    const casts = run.stepOff.casts;
    if (casts) {
      const c = casts[run.stepOff.i];
      if (c && Date.now() < run.stepOff.until && !etherwarp.etherwarpTo(c.x, c.y, c.z)) return true;
      etherwarp.stop();
      const from = run.stepOff.from;
      if (c && Math.hypot(player.x() - from.x, player.y() - from.y, player.z() - from.z) < 1.5 && run.stepOff.i + 1 < casts.length) {
        run.stepOff.i++;
        run.stepOff.until = Date.now() + ESCAPE_CAST_MS;
        tracer.log("KEEPER", `cast onto ${fmtB(c)} didn't move us, trying ${fmtB(casts[run.stepOff.i])}`);
        return true;
      }
    }
    const out = run.stepOff.rim;
    if (out && Date.now() < run.stepOff.until && !etherwarp.etherwarpTo(out.x, out.y, out.z)) return true;
    if (out) etherwarp.stop();
    if (!out && !casts && Date.now() < run.stepOff.until) {
      player.setKey("forward", true);
      return true;
    }
    player.resetWASD();
    run.stepOff = null;
    return false;
  }

  // casts straight out toward `target` (a support block) if none tried for `key` yet: true when started
  function castOut(key, target, why) {
    if (run.escaped === key || player.etherwarpSlot() < 0) return false;
    const casts = escapeCasts(target);
    if (!casts.length) return false;
    run.escaped = key;
    walker.stop();
    stopWarps();
    releaseControls();
    run.stepOff = { casts, i: 0, until: Date.now() + ESCAPE_CAST_MS, from: player.pos() };
    tracer.log("KEEPER", `${why}: casting straight out, onto ${casts.map(fmtB).join(", then ")}`);
    return true;
  }

  // straight casts to get out of somewhere neither planner starts from: the leg's own landing first (it may be in
  // sight), then floors up to 4 above us within ESCAPE_RADIUS, nearest first
  function escapeCasts(target) {
    const p = player.pos(), fx = Math.floor(p.x), fy = Math.floor(p.y + 0.01), fz = Math.floor(p.z);
    const out = [];
    if (target && Math.hypot(target.x + 0.5 - p.x, target.y + 1 - p.y, target.z + 0.5 - p.z) <= 55) out.push({ x: target.x, y: target.y, z: target.z, d: -1 });
    for (let dx = -ESCAPE_RADIUS; dx <= ESCAPE_RADIUS; dx++) {
      for (let dz = -ESCAPE_RADIUS; dz <= ESCAPE_RADIUS; dz++) {
        if (Math.abs(dx) + Math.abs(dz) < 2) continue;
        for (let dy = 4; dy >= 0; dy--) {
          const x = fx + dx, y = fy + dy, z = fz + dz;
          if (!standable(x, y, z) || NOT_FULL_BLOCK.test(world.blockAt(x, y, z))) continue;
          out.push({ x, y, z, d: Math.hypot(dx, dz) - dy * 0.3 });
          break;
        }
      }
    }
    // down a pit the far landing is out of sight (03:25: each far cast failed 1.5s, the rim one worked): rim first
    const pit = boxedIn(p);
    return out.sort((a, b) => (pit ? (a.d < 0) - (b.d < 0) : 0) || a.d - b.d).slice(0, ESCAPE_TRIES);
  }

  function pickStand(point, radius) {
    const p = player.pos();
    let best = null;
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (const dy of [0, -1, 1, -2, 2, -3, 3]) {
          const x = point.x + dx, y = point.y + dy, z = point.z + dz;
          if (!standable(x, y, z)) continue;
          const cost = Math.hypot(dx, dz) * 2 + Math.abs(dy) + Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) * 0.1;
          if (!best || cost < best.cost) best = { x, y, z, cost };
          break;
        }
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  function inMines() {
    const f = floorPoint();
    const y = player.y();
    return flatDist(player.pos(), f) <= MINES_RADIUS && y >= run.center.y - MINES_BELOW && y <= run.center.y + MINES_ABOVE;
  }

  // the hollows sub-zone shows on the sidebar (⏣ Mines of Divan), the tab "Area:" may only say Crystal Hollows;
  // nothing readable counts as inside so a missing sidebar never blocks the run
  function areaLine() {
    const side = Array.from(skyblock.scoreboard() || []).find((l) => /⏣|ф/.test(l));
    return (side || skyblock.area() || "").trim();
  }
  const divanOnSidebar = () => Array.from(skyblock.scoreboard() || []).some((l) => DIVAN_AREA.test(l));
  // the sidebar's area runs well past the building: 15:40 it read Mines of Divan 70 out on the north-west slope. a
  // scanner estimate can be off by more than that, so only a keeper-measured centre caps it
  const atMines = (c) => {
    const d = flatDist(player.pos(), c);
    const capped = (c.from === "keepers" || c.from === "restored") && d > ARRIVE_SIDEBAR_FLAT;
    // 11-06: a kept route ending in the cave at y 62 under the floor counted as here, so the sidebar never said divan
    const underFloor = player.y() < minFeetY() - BELOW_FLOOR_SLACK;
    return player.onGround() && inMines() && !capped && !underFloor && (divanOnSidebar() || d <= ARRIVE_FLAT);
  };

  function inDivanArea() {
    const side = Array.from(skyblock.scoreboard() || []);
    if (!side.length && !skyblock.area()) return true;
    return side.some((l) => DIVAN_AREA.test(l)) || DIVAN_AREA.test(skyblock.area() || "");
  }
  const minFeetY = () => Math.min(run.center.y + MIN_FEET_DY, run.readFloorY);
  // the detector is reading right here, on the ground: this height is inside the mines whatever the floor estimate says
  // (the estimate was 68 and the chest at 67 went unclicked)
  function readsHere() {
    const r = tracer.reading();
    return !!r && player.onGround() && Date.now() - r.ms <= INSIDE_READ_MS && (!r.pos || Math.abs(r.pos.y - player.y()) < 0.5);
  }

  // a treasure chest only spawns inside the mines, so feet level with it are in too. 04:26: floor 70 from the centre,
  // chest at 69, every spot with sight of it was dropped and it stood on a ledge 4.5 off, out of reach, five times
  function learnChestFloor(chest) {
    if (!chest || chest.y <= run.badFloorY || chest.y >= minFeetY()) return false;
    run.readFloorY = chest.y;
    tracer.log("HUNT", `chest at ${fmtB(chest)}, floor now ${minFeetY()} (centre offset gave ${run.center.y + MIN_FEET_DY})`);
    return true;
  }

  // the detector only reads inside the area, so a fresh reading on the ground proves that floor is in.
  // the fixed centre offset was 2 too high once (feet 66 read fine, the chest was clickable from under it)
  // a reading right after a drop can still be from the height above (read at feet 65 on landing, 65 was outside)
  function learnFloor() {
    const y = Math.floor(player.y() + 0.01);
    if (!player.onGround()) run.groundY = null;
    else if (run.groundY !== y) {
      run.groundY = y;
      run.groundSince = Date.now();
    }
    const r = tracer.reading();
    if (!r || r === run.floorReading || run.groundY === null || Date.now() - r.ms > FLOOR_READ_FRESH_MS) return;
    run.floorReading = r;
    if (r.ms - run.groundSince < FLOOR_SETTLE_MS || y <= run.badFloorY || y >= minFeetY()) return;
    run.readFloorY = y;
    tracer.log("HUNT", `detector read at feet y ${y}, floor now ${minFeetY()} (centre offset gave ${run.center.y + MIN_FEET_DY})`);
  }

  // the block under your feet; nav.distances and etherwarp.canReach both work in support-block coordinates
  function supportBlock() {
    const p = player.pos();
    return { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) };
  }

  // closest stand spot to `b` that you can get to: walkable first, then direct etherwarp sight, then the full planner
  // with `wantSight`, spots whose eye can reach `b` over a clear line rank first (the treasure chest gets clicked from there)
  // the candidates are cheap block checks; their walk prices come off the game thread (see moveTo / HUNT.price)
  function reachCands(b, radius, wantSight, minFlat, avoid) {
    const cands = [];
    for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) for (let dy = -REACH_DY; dy <= REACH_DY; dy++) {
      const x = b.x + dx, y = b.y + dy, z = b.z + dz;
      if (y + 1 < minFeetY() || !standable(x, y, z) || Math.hypot(dx, dz) < (minFlat || 0) || (avoid && avoid.has(`${x},${y},${z}`))) continue;
      let score = Math.hypot(dx, dz) + Math.abs(dy) * 0.5;
      if (wantSight) {
        const eye = { x: x + 0.5, y: y + 1 + EYE_HEIGHT, z: z + 0.5 };
        const sight = chestAims(b, eye).some((a) => Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z) <= CHEST_REACH - 0.3 && !blockedBy(eye, a, b));
        if (!sight) score += NO_SIGHT_PENALTY;
      }
      cands.push({ x, y, z, score });
    }
    if (!cands.length) return null;
    cands.sort((a, c) => a.score - c.score);
    return cands.slice(0, REACH_CANDIDATES);
  }

  // a direct etherwarp onto a warpable spot in sight, when warps are preferred; null otherwise
  function warpReach(top, t0) {
    if (player.etherwarpSlot() < 0) return null;
    const warp = top.find((c) => warpable(c.x, c.y, c.z) && etherwarp.canReach(c.x, c.y, c.z));
    return warp ? { stand: warp, how: "warp", note: `etherwarp hunt, ${warp.score.toFixed(1)} from the goal, ${top.length} spots checked in ${Date.now() - t0}ms` } : null;
  }

  // the stand spot from the walk prices (null: unpriced, nothing counts as walkable)
  function pickReach(top, costs, noWalk, t0) {
    let best = null;
    if (costs) top.forEach((c, i) => {
      const cost = costs[i];
      if (cost < 0) return;
      const total = c.score * 4 + cost * REACH_COST_WEIGHT;
      if (!best || total < best.total) best = { ...c, total, cost };
    });
    if (best && !noWalk) return { stand: best, how: "walk", note: `walk cost ${best.cost}, ${best.score.toFixed(1)} from the goal, ${top.length} spots checked in ${Date.now() - t0}ms` };
    if (player.etherwarpSlot() < 0) {
      // no prices and no warps: the closest one is walked to and nav finds out
      if (!costs && !noWalk) return { stand: top[0], how: "walk", note: `walk prices unavailable, closest of ${top.length}` };
      return null;
    }
    const warp = top.find((c) => etherwarp.canReach(c.x, c.y, c.z));
    if (warp) return { stand: warp, how: "warp", note: `${costs ? `none walkable of ${top.length}` : "walk prices unavailable"}, ${warp.score.toFixed(1)} from the goal in etherwarp sight` };
    return { stand: top[0], how: "planner", note: `${costs ? "none walkable" : "walk prices unavailable"} or in etherwarp sight of ${top.length}` };
  }

  // polinex's failsafe state, if this build has one to read
  function failsafeActive() {
    try {
      return typeof failsafe !== "undefined" && failsafe && typeof failsafe.active === "function" && !!failsafe.active();
    } catch (e) {
      return false;
    }
  }

  // a key press or a failsafe pauses it for 30s; what's paused isn't stalled, and one that ends paused was meant to
  function nativePaused() {
    try {
      const ref = macro.get(NATIVE_MACRO);
      return !!ref && !!ref.isPaused && ref.isPaused();
    } catch (e) {
      return false;
    }
  }

  function moveOffCasts() {
    const p = player.pos(), fx = Math.floor(p.x), fy = Math.floor(p.y + 0.01), fz = Math.floor(p.z), out = [];
    for (let dx = -MOVE_OFF_MAX; dx <= MOVE_OFF_MAX; dx++) for (let dz = -MOVE_OFF_MAX; dz <= MOVE_OFF_MAX; dz++) {
      const d = Math.hypot(dx, dz);
      if (d < MOVE_OFF_MIN || d > MOVE_OFF_MAX) continue;
      for (const dy of [0, -1, 1, -2, 2]) {
        const x = fx + dx, y = fy + dy, z = fz + dz;
        if (!warpable(x, y - 1, z)) continue;
        if (etherwarp.canReach && !etherwarp.canReach(x, y - 1, z)) continue;
        out.push({ x, y: y - 1, z, d: d + Math.abs(dy) + Math.random() * 2 });
        break;
      }
    }
    return out.sort((a, b) => a.d - b.d).slice(0, ESCAPE_TRIES);
  }

  // true while stepping off the spot it stalled on
  function moveOffTick() {
    const m = run.moveOff;
    if (!m) return false;
    if (globalThis.__nucMenu && globalThis.__nucMenu()) return true;
    if (!m.started) {
      m.started = true;
      const casts = player.etherwarpSlot() < 0 ? [] : moveOffCasts();
      m.from = player.pos();
      if (casts.length) {
        releaseControls();
        stopWarps();
        run.stepOff = { casts, i: 0, until: Date.now() + ESCAPE_CAST_MS, from: m.from };
        tracer.log("NATIVE", `off ${fmt(m.from)} first, onto ${casts.map(fmtB).join(", then ")}`);
      }
    }
    if (run.stepOff && stepOffTick()) return true;
    run.moveOff = null;
    if (d3(player.pos(), m.from) >= SAME_SPOT) {
      tracer.log("NATIVE", `now at ${fmt(player.pos())}`);
      return false;
    }
    noHunt(`${NATIVE_MACRO} ${m.why}, and there was no getting off that spot`);
    return true;
  }

  function nativeMacro() {
    if (typeof macro === "undefined" || !macro.takeover) return { why: "this Polinex build has no macro.takeover" };
    if (macro.get(NATIVE_MACRO)) return { name: NATIVE_MACRO };
    const names = Array.from(macro.list() || []);
    return { why: `no ${NATIVE_MACRO} (macros: ${names.join(", ") || "none"})` };
  }

  function yawTo(t) {
    const p = player.pos();
    return normYaw(Math.atan2(-(t.x - p.x), t.z - p.z) * 180 / Math.PI);
  }

  // ---------------------------------------------------------------------------------------------------------
  // what to do next, from the inventory and what the keepers have said so far
  function decide() {
    if (!run) return;
    releaseControls();
    // a keeper loading mid-run replaces the structure scanner's estimate
    const exact = getCenter();
    if (exact && exact.from === "keepers" && run.center.from !== "keepers") {
      tracer.log("RUN", `centre refined from ${fmtB(run.center)} to ${fmtB(exact)} by the keepers`);
      run.center = exact;
    }
    if (run.crystalDone && run.loadoutOn) return enter("returnLoadout");
    if (run.crystalDone) return finish(true, `Jade crystal done in ${((Date.now() - run.startedAt) / 1000).toFixed(1)}s (${run.treasures} treasure(s) dug)`);
    if (run.allDone || TYPES.every((t) => run.done[t])) {
      run.allDone = true;
      // the hunt is over (a retry after the last hand-in carries nothing): the claim leg may warp
      run.allCarried = true;
      return enter("toClaim");
    }
    const have = carried();
    const owed = TYPES.filter((t) => !run.done[t]);
    // keepers only once every owed item is carried, then one etherwarp round of hand-ins
    if (ASKED.digOnly && have.length === owed.length) return finish(true, `${have.length} tool(s) dug ahead for the next run`);
    if (have.length && have.length === owed.length) {
      run.allCarried = true;
      // nearest owed keeper first
      const p = player.pos();
      have.sort((a, b) => flatDist(p, solver.keeperSpot(run.center, a)) - flatDist(p, solver.keeperSpot(run.center, b)));
      run.keeper = have[0];
      run.purpose = "item";
      return enter("toKeeper");
    }
    // one keeper left, his item not on us and him close by: he may have it already (11-14: handed in by hand while Nuc
    // Run was off, so its reply was never read, and the run went hunting a Diamond Axe he had)
    if (!ASKED.digOnly && !have.length && owed.length === 1 && !run.asked) {
      const spot = solver.keeperSpot(run.center, owed[0]);
      if (spot && flatDist(player.pos(), spot) <= ASK_RANGE) {
        run.asked = true;
        run.keeper = owed[0];
        run.purpose = "ask";
        tracer.log("KEEPER", `asking the Keeper of ${owed[0]} ${flatDist(player.pos(), spot).toFixed(1)} away whether he has his item before hunting it`);
        return enter("toKeeper");
      }
    }
    const det = detector();
    if (det.anywhere === 0) {
      // the first keeper you talk to hands out the detector
      run.keeper = "lapis";
      run.purpose = "detector";
      return enter("toKeeper");
    }
    if (det.hotbar < 0) {
      run.detectorMoveNext = "decide";
      return enter("moveDetector");
    }
    run.detectorSlot = det.hotbar;
    if (!run.loadoutTried && options.loadoutSwap && options.loadoutSwap()) return enter("huntLoadout");
    return enter(options.nativeDetector && options.nativeDetector() && !run.nativeOff ? "detector" : "hunt");
  }

  function loadoutStep(target, onDone) {
    if (!run.ld) {
      loadout.reset();
      releaseControls();
      run.ld = true;
    }
    const res = loadout.tick(target);
    if (!res) return;
    run.ld = null;
    tracer.log(res.ok ? "LOADOUT" : "WARN", res.ok ? res.why : `${res.why}, carrying on without it`);
    onDone(res.ok);
    decide();
  }

  function warpable(x, y, z) {
    return !NOT_FULL_BLOCK.test(world.blockAt(x, y, z)) && world.isSolid({ x, y, z }) && !world.isSolid({ x, y: y + 1, z }) && !world.isSolid({ x, y: y + 2, z });
  }

  // nearest warpable block to `p` within LANDING_SEARCH, at the same height first
  function warpableNear(p) {
    for (let r = 0; r <= LANDING_SEARCH; r++) for (const dy of [0, -1, 1, -2, 2]) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      if (warpable(p.x + dx, p.y + dy, p.z + dz)) return { x: p.x + dx, y: p.y + dy, z: p.z + dz };
    }
    return null;
  }

  // full blocks inside the mines for the planner, best first; empty until the mines load
  function divanLandings() {
    const c = run.center, out = [], keys = new Set();
    const add = (b) => {
      if (!b || b.y + 1 < minFeetY() || keys.has(solver.key(b))) return;
      keys.add(solver.key(b));
      out.push(b);
    };
    const p = player.pos();
    const nearest = (a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z);
    // nearest first: 15:20 the far side's keeper led the list from the west roof, out of the planner's range
    const floor = TYPES.map((type) => solver.keeperSpot(c, type)).map((k) => warpableNear({ x: k.x, y: k.y - 1, z: k.z }));
    floor.push(warpableNear({ x: c.x, y: c.y - 1, z: c.z }));
    floor.filter(Boolean).sort(nearest).forEach(add);
    solver.treasureBlocks(c)
      .filter((b) => warpable(b.x, b.y, b.z))
      .sort(nearest)
      .forEach(add);
    return out.slice(0, MAX_LANDINGS);
  }

  // ---------------------------------------------------------------------------------------------------------
  function findKeeper(type) {
    const re = new RegExp(`keeper of ${type}`, "i");
    const expect = solver.keeperSpot(run.center, type);
    let best = null;
    for (const e of entity.near(KEEPER_SEARCH)) {
      if (e.player || !re.test(util.stripColor(e.name || ""))) continue;
      if (flatDist(e, expect) > 6) continue;
      // nametag stand floats above the body, so the lowest match is where to walk and click
      if (!best || e.y < best.y) best = e;
    }
    return best;
  }

  // the roof behind emerald and gold is ~7 up and within flat reach (10-22 16:59, 19:03, 19:20; 10-21 05:55)
  const offKeeperFloor = (below) => below > KEEPER_FLOOR_SLACK || -below > KEEPER_ABOVE_SLACK;
  const offFloorWhere = (below) => `${Math.abs(below).toFixed(1)} ${below > 0 ? "below" : "above"}`;

  // walk up onto the keeper's floor (or down off the roof above him), then etherwarp onto a block beside him if the
  // walk ends still off it
  function climbToKeeper(type, spot, below) {
    const c = run.climb;
    if (!offKeeperFloor(below) && player.onGround()) {
      tracer.log("KEEPER", `back on the Keeper of ${type}'s floor at ${fmt(player.pos())} (${c.mode})`);
      walker.stop();
      stopWarps();
      run.climb = null;
      return;
    }
    if (elapsed() > KEEPER_WALK_TIMEOUT_MS || c.mode === "stuck" || c.mode === "warped") return finish(false, `stuck ${offFloorWhere(below)} the Keeper of ${type}'s floor`);
    if (c.mode === "walk") {
      if (!c.at) {
        c.at = Date.now();
        // his own column ends on the roof again when you're above it, so the way down aims beside him
        const stand = below < 0 && keeperFloorStand(spot);
        const target = stand ? { x: stand.x + 0.5, y: stand.y + 1, z: stand.z + 0.5 } : { x: spot.x, y: spot.y, z: spot.z };
        const started = walk(target, { arrivalRange: KEEPER_CLIMB_RANGE, endLook: { x: spot.x, y: spot.y + 1.5, z: spot.z } });
        tracer.log("KEEPER", `walking ${below > 0 ? "up to" : "down off the roof to"} the Keeper of ${type}'s floor at ${fmt(target)}, started=${started}`);
        if (started) return;
      } else if (!walkFailed() && !walkDone() && Date.now() - c.at < KEEPER_CLIMB_WALK_MS) {
        return;
      }
      walker.stop();
      const stand = keeperFloorStand(spot);
      if (!stand || player.etherwarpSlot() < 0) return finish(false, `stuck ${offFloorWhere(below)} the Keeper of ${type}'s floor, ${stand ? "no etherwarp item" : "no block beside him to warp onto"}`);
      c.mode = "warp";
      run.warpTarget = stand;
      // a via leg through another keeper's floor is a 70 block detour for a 2 block climb
      run.warp = { started: 0, viaTried: true };
    }
    const res = warpLeg(() => false);
    if (res === false) return;
    // landed still off the floor, or the planner gave up: the next tick ends it unless he's on the floor by then
    c.mode = res ? "warped" : "stuck";
  }

  // a full block on the keeper's floor next to him, so the warp doesn't land in his own column
  function keeperFloorStand(spot) {
    const p = player.pos(), fx = Math.floor(spot.x), fy = Math.floor(spot.y) - 1, fz = Math.floor(spot.z);
    let best = null;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const x = fx + dx, z = fz + dz;
        if ((!dx && !dz) || !standable(x, fy, z) || NOT_FULL_BLOCK.test(world.blockAt(x, fy, z))) continue;
        // open sky over it first (an IT or warp from afar aims onto it), and never one an IT leg lost this lobby
        const cost = Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) + (covered(x, fy, z) ? COVERED_COST : 0) + (lobbyItBad().has(blockKey({ x, y: fy, z })) ? 100 : 0);
        if (!best || cost < best.cost) best = { x, y: fy, z, cost };
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  // a block above his floor within 2 flat of him (not his own column) whose stand puts the eye in reach of his body
  function keeperRimStand(spot) {
    const p = player.pos(), fx = Math.floor(spot.x), fy = Math.floor(spot.y) - 1, fz = Math.floor(spot.z);
    const body = { x: fx + 0.5, y: fy + 1, z: fz + 0.5 };
    let best = null;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        if (!dx && !dz) continue;
        for (let dy = 1; dy <= 3; dy++) {
          const x = fx + dx, y = fy + dy, z = fz + dz;
          if (!standable(x, y, z) || NOT_FULL_BLOCK.test(world.blockAt(x, y, z))) continue;
          const eye = { x: x + 0.5, y: y + 1 + 1.62, z: z + 0.5 };
          const c = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
          const n = { x: c(eye.x, body.x - BODY_HALF, body.x + BODY_HALF), y: c(eye.y, body.y, body.y + BODY_HEIGHT), z: c(eye.z, body.z - BODY_HALF, body.z + BODY_HALF) };
          if (Math.hypot(n.x - eye.x, n.y - eye.y, n.z - eye.z) > BODY_REACH - 0.3) continue;
          const cost = Math.hypot(dx, dz) + dy * 0.5 + Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) * 0.01;
          if (!best || cost < best.cost) best = { x, y, z, cost };
        }
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  // 10-25 20:22: no block under the crosshair with the chest in plain sight; the ray may have stopped on an entity
  function entityUnderCrosshair() {
    const e = entity.mouseOver();
    if (!e) return " (no entity either)";
    return ` (entity ${e.type} "${util.stripColor(e.name || "")}"${e.player ? " player" : ""} at ${e.x.toFixed(2)} ${e.y.toFixed(2)} ${e.z.toFixed(2)})`;
  }

  function nearestOnBody(k) {
    const e = world.eyePos();
    const c = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    return { x: c(e.x, k.x - BODY_HALF, k.x + BODY_HALF), y: c(e.y, k.y, k.y + BODY_HEIGHT), z: c(e.z, k.z - BODY_HALF, k.z + BODY_HALF) };
  }

  function bodyGap(k) {
    const e = world.eyePos(), n = nearestOnBody(k);
    return Math.hypot(n.x - e.x, n.y - e.y, n.z - e.z);
  }

  function crosshairOnKeeper(k) {
    const e = entity.mouseOver();
    if (!e) return false;
    const name = util.stripColor(e.name || "");
    if (e.id === k.id || /keeper of/i.test(name)) return true;
    // 11-14: another player stood at his spot and took three right clicks
    if (e.player && !NPC_NAME.test(name)) return false;
    // what's under the crosshair is never his nametag's id or name (0 of 1216 hand-ins 11-20..22): his body is its own entity
    return Math.hypot(e.x - k.x, e.z - k.z) < KEEPER_BODY_NEAR;
  }

  // the first look is polinex's own point; after a miss, a different point on his body each time
  function keeperAim(k) {
    const seen = run.giveMisses ? null : entity.visiblePointOn(k.id);
    if (seen) return seen;
    if (!run.giveMisses) return nearestOnBody(k);
    return { x: k.x + (Math.random() - 0.5) * 0.4, y: k.y + 0.5 + Math.random() * 1.2, z: k.z + (Math.random() - 0.5) * 0.4 };
  }

  function resetHunt(why) {
    // exclusions and readings only hold for one search: the next treasure can respawn on a spot just dug
    run.h = { phase: "settle", candidates: [], excluded: new Set(), revived: {}, revivedFrom: {}, history: [], startedAt: Date.now(), reads: 0, emptyReads: 0, digTries: 0, settled: 0 };
    if (why) tracer.log("HUNT", `new search (${why})`);
  }

  // ---------------------------------------------------------------------------------------------------------
  // in the mines already: straight to deciding, else the trip in
  function setOff() {
    if (atMines(run.center)) decide();
    else enter("travel");
  }

  // with Polinex Detector on, our own detector hunt is never a fallback (user 11-22): what used to hand the hunt to us
  // ends the divan run instead, saying why. off (or switched off mid-run): our hunt as before
  const nativeOnly = () => !!(options.nativeDetector && options.nativeDetector());
  function noHunt(why) {
    if (nativeOnly()) {
      tracer.log("WARN", `Polinex Detector: ${why}; not hunting with our own detector (Polinex Detector is on), ending the run`);
      return finish(false, `Polinex Detector: ${why}`);
    }
    tracer.log("WARN", `${why}: hunting with our own detector`);
    run.nativeOff = true;
    return enter("hunt");
  }

  const STEPS = {
    moveDetector() {
      if (!run.detectorMove) {
        const det = detector();
        let slot = -1;
        for (let i = 0; i < 8; i++) if (!player.itemInfo(i)) { slot = i; break; }
        if (slot < 0) {
          const needed = [player.etherwarpSlot(), ...TYPES.map((t) => findItem(ITEMS[t]).hotbar)];
          for (let i = 7; i >= 0; i--) if (!needed.includes(i)) { slot = i; break; }
        }
        if (det.inventory < 0 || slot < 0) return finish(false, "move the Metal Detector into your hotbar");
        tracer.log("SETUP", `moving Metal Detector from inventory ${det.inventory} to hotbar ${slot}`);
        const move = { ok: null, from: det.inventory, slot, at: Date.now(), closedAt: 0, sentAt: 0 };
        run.detectorMove = move;
      }
      const move = run.detectorMove;
      if (!move.sentAt) {
        if (Date.now() - move.at >= 2000) return finish(false, "move the Metal Detector into your hotbar (screen stayed open)");
        if (player.isGuiOpen()) {
          inventory.close();
          move.closedAt = Date.now();
          return;
        }
        if (move.closedAt && Date.now() - move.closedAt < 100) return;
        move.sentAt = Date.now();
        inventory.moveToHotbar(move.from, move.slot, (ok) => { move.ok = ok; });
        return;
      }
      if (move.ok === null && Date.now() - move.sentAt >= 2000) move.ok = false;
      if (run.detectorMove.ok === null) return;
      if (Date.now() - move.sentAt < 4000 && globalThis.__nucMenu && globalThis.__nucMenu()) return;
      if (!run.detectorMove.ok || detector().hotbar < 0) return finish(false, "move the Metal Detector into your hotbar");
      run.detectorMove = null;
      if (run.detectorMoveNext === "setOff") setOff();
      else decide();
    },

    // Polinex's own metal detector macro digs the Scavenged items; once every owed one is carried it hands back and
    // the keepers go as before. a takeover stops whatever macro runs (nuc run) and starts it again afterwards
    detector() {
      const owed = TYPES.filter((t) => !run.done[t]);
      const have = carried();
      if (!run.native) {
        if (run.nativeAgain && options.detectorGate) {
          const gate = options.detectorGate();
          if (gate === "wait") return;
          run.nativeAgain = false;
          // "no" with Nuc Run started again (the hand-back missed our ask): with Polinex Detector on, on again anyway; a
          // panic key or failsafe stops the whole macro, which ends this run before we get here
          if (gate !== "go" && !nativeOnly()) {
            tracer.log("NATIVE", "not turning the detector macro back on (the hand-back said no): hunting the rest with our own detector");
            run.nativeOff = true;
            return enter("hunt");
          }
          if (gate !== "go") tracer.log("NATIVE", "the hand-back said no, but Polinex Detector is on: turning the detector macro back on");
        }
        if (moveOffTick()) return;
        if (!run) return;
        if (!inDivanArea()) {
          if (!run.sidebarWaitAt) {
            run.sidebarWaitAt = Date.now();
            tracer.log("NATIVE", `waiting for the sidebar to say Mines of Divan before the handoff (it says "${areaLine() || "nothing"}")`);
          }
          if (Date.now() - run.sidebarWaitAt < SIDEBAR_WAIT_MS) return;
          run.sidebarWaitAt = 0;
          run.sidebarOff = true;
          return noHunt(`the sidebar still says "${areaLine() || "nothing"}" after ${SIDEBAR_WAIT_MS / 1000}s, and Polinex's macro won't start outside Mines of Divan`);
        }
        if (run.sidebarWaitAt) tracer.log("NATIVE", `sidebar says Mines of Divan after ${((Date.now() - run.sidebarWaitAt) / 1000).toFixed(1)}s`);
        run.sidebarWaitAt = 0;
        const m = nativeMacro();
        if (!m.name) {
          say(`§ePolinex Detector: ${m.why}`);
          return noHunt(m.why);
        }
        releaseControls();
        walker.stop();
        player.setKey("attack", false);
        const n = { name: m.name, t: null, startedAt: Date.now(), handBack: false, why: "", have: have.length };
        run.native = n;
        tracer.log("NATIVE", `handing the hunt to ${m.name}: ${have.length}/${owed.length} owed items carried (${have.join(",") || "none"})`);
        if (options.handoff) options.handoff(true);
        try {
          n.t = macro.takeover(m.name, { until: () => n.handBack });
        } catch (e) {
          n.t = null;
          tracer.log("WARN", `${m.name} didn't take over: ${e}`);
        }
        if (options.handoff) options.handoff(n.t);
        if (!n.t) {
          run.native = null;
          return noHunt(`${m.name} didn't take over`);
        }
        return;
      }
      const n = run.native;
      if (have.length !== n.have) {
        tracer.log("NATIVE", `${have.length}/${owed.length} owed items carried (${have.join(",") || "none"}) after ${((Date.now() - n.startedAt) / 1000).toFixed(1)}s`);
        n.have = have.length;
        n.still = null;
      }
      if (!n.handBack && have.length && have.length === owed.length) {
        n.handBack = true;
        n.why = "all owed items carried";
      }
      const paused = n.t.running() && !n.handBack && nativePaused();
      if (paused) {
        if (!n.pausedAt) tracer.log("NATIVE", `${n.name} is paused (you, or a failsafe): waiting for it`);
        n.pausedAt = Date.now();
        n.still = null;
        return;
      }
      if (n.t.running() && n.pausedAt) {
        tracer.log("NATIVE", `${n.name} resumed`);
        n.pausedAt = 0;
      }
      if (!n.handBack && Date.now() - n.startedAt > NATIVE_TIMEOUT_MS) {
        n.handBack = true;
        n.why = `not done after ${NATIVE_TIMEOUT_MS / 1000}s`;
      }
      // it can stand by a treasure and never dig it (11-20 02:33: 45s at (757.5, 73, 377.5) reading 3.5m): taken back
      const r = tracer.reading(), p = player.pos(), d = r ? r.d : null;
      if (!n.still || d3(p, n.still.p) > NATIVE_STILL_MOVE || d !== n.still.d) n.still = { p, d, at: Date.now() };
      else if (!n.handBack && Date.now() - n.still.at > NATIVE_STALL_MS) {
        n.handBack = true;
        n.stalled = true;
        n.why = `stood at ${fmt(p)} reading ${d === null ? "nothing" : `${d}m`} for ${NATIVE_STALL_MS / 1000}s`;
        tracer.log("WARN", `${n.name} ${n.why}: taking the hunt back`);
      }
      if (n.t.running()) return;
      const result = n.t.result();
      run.native = null;
      releaseControls();
      tracer.log("NATIVE", `${n.name} ended: ${result || "?"}${n.why ? ` (${n.why})` : ""}, ${have.length}/${owed.length} owed items carried`);
      if (have.length && have.length === owed.length) {
        // only the keepers left: not worth leaving for
        ASKED.leave = null;
        return decide();
      }
      if (n.pausedAt && result !== "resumed") {
        if (options.detectorStop) options.detectorStop("the detector macro was paused and not resumed", false);
        run.noRetry = true;
        return finish(false, `${n.name} was paused and not resumed`);
      }
      if (n.left) return leaveNow();
      // it switched itself off part way: on again from here, up to NATIVE_RESTARTS times
      const ran = Date.now() - n.startedAt;
      const failsafe = tracer.chatSince(Date.now() - FAILSAFE_RECENT_MS, FAILSAFE_LINE) || failsafeActive();
      // with Polinex Detector on a stall by a treasure is turned back on too (our hunt would have dug it)
      const again = !n.handBack || (n.stalled && nativeOnly());
      if (again && result !== "start failed" && !failsafe && ran >= NATIVE_RESTART_MIN_MS && (run.nativeRestarts || 0) < NATIVE_RESTARTS) {
        if (n.stalled) {
          run.stuckSpots = run.stuckSpots || [];
          if (run.stuckSpots.some((q) => d3(q, p) < SAME_SPOT)) return noHunt(`${n.name} ${n.why}, again`);
          run.stuckSpots.push({ x: p.x, y: p.y, z: p.z });
          run.moveOff = { why: n.why };
        }
        run.nativeRestarts = (run.nativeRestarts || 0) + 1;
        const how = n.stalled ? "stood still by a treasure" : "switched itself off";
        tracer.log("NATIVE", `${n.name} ${how} (${result || "?"}) after ${(ran / 1000).toFixed(1)}s with ${have.length}/${owed.length} items: turning it back on (${run.nativeRestarts}/${NATIVE_RESTARTS})`);
        say(`§e${n.name} ${how} with ${have.length}/${owed.length} items, turning it back on`);
        // a self-off, your stop and a failsafe all read "interrupted": the governor's hand-back wait (panic key, claim
        // probe) says whether it may go on again
        if (options.detectorAgain) {
          options.detectorAgain();
          run.nativeAgain = true;
        }
        return;
      }
      if (failsafe && !n.handBack) tracer.log("NATIVE", `${n.name} stopped (${result || "?"}) right after a failsafe: not turning it back on`);
      if (failsafe && options.detectorStop && again) options.detectorStop("the detector macro stopped after a failsafe", true);
      if (failsafe && nativeOnly()) return noHunt(`${n.name} stopped (${result || "?"}) right after a failsafe`);
      // it never got going: our own hunt rather than a failed run (and a skipped divan after the retry)
      if (result === "start failed") return noHunt(`${n.name} wouldn't start (sidebar "${areaLine() || "nothing"}")`);
      // it gave up on its own ("no IT route, giving up", "no progress for 5 s"; 11-19 17:53, 18:09, 22:46 each ended the
      // whole run): we take the hunt back with what it dug, and Nuc Run is started again by the governor (a PANIC stops it)
      // only the stuck treasure is ours: it digs about twice as fast as our hunt (11-20 03:52: we kept the hunt and
      // took 32 treasures, 238s, ~7s each against its ~3.6s)
      if (n.stalled && nativeOnly()) return noHunt(`${n.name} ${n.why}, and it was turned back on ${run.nativeRestarts || 0} time(s) already`);
      if (n.stalled) {
        run.nativeStalls = (run.nativeStalls || 0) + 1;
        run.nativeResume = run.nativeStalls <= NATIVE_RESUME_MAX;
        say(`§e${n.name} stood still by a treasure with ${have.length}/${owed.length} items, ${run.nativeResume ? "digging that one ourselves, then handing back" : "hunting the rest ourselves"}`);
        run.nativeOff = true;
        return enter("hunt");
      }
      if (!n.handBack) {
        say(`§e${n.name} gave up with ${have.length}/${owed.length} items${nativeOnly() ? "" : ", hunting the rest ourselves"}`);
        return noHunt(`${n.name} ended (${result || "?"}) with ${have.length}/${owed.length} items before handing back${ran < NATIVE_RESTART_MIN_MS ? `, ${(ran / 1000).toFixed(1)}s after starting` : `, turned back on ${run.nativeRestarts || 0} time(s) already`}`);
      }
      return finish(false, n.why && n.handBack ? `${n.name} ${n.why} (${have.length}/${owed.length} items)` : `${n.name} stopped (${result || "?"}) with ${have.length}/${owed.length} items`);
    },

    huntLoadout() {
      loadoutStep(options.huntLoadout(), (ok) => {
        run.loadoutTried = true;
        run.loadoutOn = ok;
      });
    },

    returnLoadout() {
      loadoutStep(options.returnLoadout(), () => {
        run.loadoutOn = false;
      });
    },

    // tools from storage instead of the hunt: whatever no storage has is still hunted for afterwards
    fetch() {
      if (!run.fetch) {
        const listed = parseStorages(options.storages(), (m) => say(`§e${m}`));
        if (!listed.length) {
          say("§eTools From Storage is on but no Tool Storages are set, hunting instead");
          return setOff();
        }
        const storages = listed.filter((st) => !emptyStorages.has(st));
        if (storages.length < listed.length) tracer.log("STORAGE", `skipping ${listed.filter((st) => emptyStorages.has(st)).map((st) => `/${st}`).join(", ")}: empty earlier this macro run`);
        if (!storages.length) {
          tracer.log("STORAGE", "skipped: every tool storage was empty earlier this macro run");
          return setOff();
        }
        releaseControls();
        run.fetch = createStorageGrab({ log: tracer.log, storages, items: TYPES.filter((t) => !run.done[t]).map((t) => ({ label: ITEMS[t].label, match: ITEMS[t] })) });
        run.fetch.begin();
      }
      const res = run.fetch.tick();
      if (!res) return;
      run.fetch.stop();
      run.fetch = null;
      res.emptied.forEach((st) => emptyStorages.add(st));
      if (res.emptied.length) say(`§e${res.emptied.map((st) => `/${st}`).join(", ")} ${res.emptied.length === 1 ? "has" : "have"} no Scavenged tools left, not opening ${res.emptied.length === 1 ? "it" : "them"} again until ${script.macroStartedAt ? "Nuc Run is restarted" : "the script reloads"}`);
      if (res.missing.length) say(`§e${res.missing.join(", ")} not taken (${res.why}), hunting for ${res.missing.length === 1 ? "it" : "them"}`);
      setOff();
    },

    // shared nuc run travel (nav hops while far or unloaded, then the etherwarp planner) to a stand spot at keeper
    // level in the middle of the mines; the centre may still be the structure scanner's estimate at this point
    travel() {
      const c = run.center;
      const middle = { x: c.x, y: c.y - 1, z: c.z };
      if (!run.travel) {
        const stand = pickStand(middle, STAND_SEARCH) || middle;
        run.landings = divanLandings();
        // the middle is never standable to the planners (11-20 m40AR: 8x "not standable", every trip in pieces from
        // 240 out): the landings seen loaded on an earlier trip this lobby are aimed at until these load
        const lobby = lobbyNow();
        if (!run.landings.length && LANDINGS_SEEN.lobby === lobby && LANDINGS_SEEN.list.length && flatDist(LANDINGS_SEEN.center, c) < LANDINGS_SAME) {
          // nearest from here, like divanLandings(): the list kept was sorted from wherever it was seen (11-20 06:45 a
          // west-first list kept while stuck west of the mines sent the retry round the temple, and the run ended)
          const p = player.pos();
          run.landings = LANDINGS_SEEN.list.slice().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
          tracer.log("TRAVEL", `landings from an earlier trip this lobby: ${run.landings.map((b) => fmtB(b)).join(" ")}`);
        }
        run.landingIdx = 0;
        run.travel = createTravel({
          log: tracer.log,
          walk: { x: stand.x + 0.5, y: stand.y + 1, z: stand.z + 0.5 },
          walkRange: 2,
          landing: () => run.landings[run.landingIdx] || middle,
          // after the last one, back to the top of the list for the next (closer) planner try
          nextLanding: () => {
            if (++run.landingIdx < run.landings.length) return true;
            run.landingIdx = 0;
            return false;
          },
          distance: () => flatDist(player.pos(), c),
          arrived: () => atMines(c),
        });
        run.travel.begin();
      }
      // landings only show up once the mines load; refill the list while none has been tried yet
      if (run.stepTicks % LANDING_REFRESH_TICKS === 0 && run.landingIdx === 0) {
        const fresh = divanLandings();
        if (fresh.length && fresh.length !== run.landings.length) tracer.log("TRAVEL", `landings: ${fresh.map((b) => `${fmtB(b)} ${world.blockAt(b.x, b.y, b.z).replace("minecraft:", "")}`).join(" ")}`);
        if (fresh.length) {
          run.landings = fresh;
          if (flatDist(player.pos(), c) <= LANDINGS_KEEP_NEAR) Object.assign(LANDINGS_SEEN, { lobby: lobbyNow(), center: { x: c.x, z: c.z }, list: fresh.map((b) => ({ x: b.x, y: b.y, z: b.z })) });
        }
      }
      const res = run.travel.tick();
      if (res === "moving") return;
      run.travel.stop();
      run.travel = null;
      if (res !== "arrived") return finish(false, `couldn't get to the Mines of Divan: ${res}`);
      // keepers in sight by now usually pin the exact centre
      const exact = getCenter();
      if (exact && (exact.x !== c.x || exact.y !== c.y || exact.z !== c.z)) {
        tracer.log("TRAVEL", `centre refined from ${fmtB(c)} to ${fmtB(exact)} (${exact.from || "keepers"})`);
        run.center = exact;
      }
      decide();
    },

    // walk up to the keeper; it may only load once you're close
    toKeeper() {
      const type = run.keeper;
      const k = findKeeper(type);
      const spot = k || { ...solver.keeperSpot(run.center, type) };
      const d = flatDist(player.pos(), spot);
      // gold's ledge has a pit beside it (10-22 18:44): from 2 below, a wall ate every click and interact
      const below = spot.y - player.pos().y;
      if (run.climb) return climbToKeeper(type, spot, below);
      // stepping off or casting out of somewhere no planner leaves from, before anything plans the leg
      if (run.stepOff) {
        if (stepOffTick()) return;
        run.keeperMode = null;
        run.warp = null;
        run.walk = null;
        // a walk from here has to be asked for again: the one that failed still counts as under way otherwise
        run.walkPending = true;
        run.walkingToEntity = false;
        tracer.log("KEEPER", `stepped off to ${fmt(player.pos())}, planning the leg to the Keeper of ${type} again`);
        return;
      }
      if (k && d <= KEEPER_REACH && player.onGround()) {
        // only from above: from the pit beside gold, 2 below, a wall ate every click (10-22 18:44)
        const gap = offKeeperFloor(below) && below < 0 ? bodyGap(k) : Infinity;
        if (gap <= BODY_REACH && entity.visiblePointOn(k.id)) {
          tracer.log("KEEPER", `${offFloorWhere(below)} the Keeper of ${type}'s floor at ${fmt(player.pos())}, but his body is ${gap.toFixed(1)} away and in sight: handing in from here`);
        } else if (offKeeperFloor(below)) {
          tracer.log("KEEPER", `in reach of the Keeper of ${type} but ${offFloorWhere(below)} his floor at ${fmt(player.pos())}, ${below > 0 ? "climbing back up" : "walking off the roof"}`);
          walker.stop();
          stopWarps();
          run.climb = { mode: "walk", at: 0 };
          return climbToKeeper(type, spot, below);
        }
        walker.stop();
        stopWarps();
        player.resetWASD();
        run.keeperEntity = k;
        run.giveMisses = 0;
        return enter("give");
      }
      // his own floor block lands you on the roof behind him now and then; a block beside him on your side doesn't
      if (run.keeperMode === null && !run.stepOff && run.escaped !== type && player.etherwarpSlot() >= 0 && trappedHere(player.pos())) {
        const casts = escapeCasts(keeperFloorStand(spot) || keeperRimStand(spot));
        if (casts.length) {
          run.escaped = type;
          run.steppedOff = type;
          releaseControls();
          run.stepOff = { casts, i: 0, until: Date.now() + ESCAPE_CAST_MS, from: player.pos() };
          tracer.log("KEEPER", `no planner left from here earlier this lobby: casting straight out toward the Keeper of ${type}, onto ${casts.map(fmtB).join(", then ")}`);
          return;
        }
      }
      if (run.keeperMode === null) {
        // walled in on his floor (11-04 emerald pit): no block beside him there, so the rim above him, in reach of his head
        const floor = keeperFloorStand(spot);
        const rim = !floor && keeperRimStand(spot);
        if (rim) tracer.log("KEEPER", `no open block beside the Keeper of ${type} on his floor: warping onto the rim at ${fmtB(rim)}, in reach of him`);
        run.keeperMode = planWarp(spot, d, floor || rim, true) ? "warp" : "walk";
      }
      if (run.keeperMode === "warp") {
        if (warpLeg(() => d <= KEEPER_REACH + 1.5 && (!offKeeperFloor(below) || (below < 0 && k && bodyGap(k) <= BODY_REACH)) && player.onGround()) === false) return;
        run.keeperMode = "walk";
        run.walkPending = true;
        run.stepAt = Date.now();
      }
      if (run.walkPending || (k && !run.walkingToEntity)) {
        run.walkPending = false;
        run.walkingToEntity = !!k;
        const target = { x: spot.x, y: spot.y, z: spot.z };
        const started = walk(target, { arrivalRange: KEEPER_REACH - 0.6, endLook: { x: target.x, y: target.y + 1.5, z: target.z } });
        tracer.log("KEEPER", `walking to the Keeper of ${type} (${run.purpose}) at ${fmt(target)} ${k ? `entity ${k.id}` : "(not loaded, its usual spot)"}, ${d.toFixed(1)} blocks, started=${started}`);
        if (!started) return finish(false, `no path to the Keeper of ${type}`);
        return;
      }
      if (walkFailed()) {
        if (run.steppedOff !== type) {
          run.steppedOff = type;
          const here = player.pos();
          if (!trappedHere(here)) lobbyTraps().push({ x: here.x, y: here.y, z: here.z, at: Date.now() });
          walker.stop();
          stopWarps();
          const rim = boxedIn(player.pos()) && player.etherwarpSlot() >= 0 ? rimOut(player.pos()) : null;
          if (rim) {
            releaseControls();
            run.stepOff = { until: Date.now() + BOX_OUT_MS, rim };
            tracer.log("KEEPER", `no way to the Keeper of ${type} from ${fmt(player.pos())}, walled in on every side: warping out onto ${fmtB(rim)} first`);
            return;
          }
          rotation.generalRotateToYawPitch(yawTo(run.center), 0);
          run.stepOff = { until: Date.now() + STEP_OFF_MS };
          tracer.log("KEEPER", `no way to the Keeper of ${type} from ${fmt(player.pos())}: stepping toward the middle first`);
          return;
        }
        const casts = run.escaped !== type && player.etherwarpSlot() >= 0 ? escapeCasts(run.warpTarget || keeperFloorStand(spot)) : [];
        if (casts.length) {
          run.escaped = type;
          walker.stop();
          stopWarps();
          releaseControls();
          run.stepOff = { casts, i: 0, until: Date.now() + ESCAPE_CAST_MS, from: player.pos() };
          tracer.log("KEEPER", `still no way to the Keeper of ${type} from ${fmt(player.pos())}: casting straight out, onto ${casts.map(fmtB).join(", then ")}`);
          return;
        }
        return finish(false, `path to the Keeper of ${type} failed ${d.toFixed(1)} blocks away`);
      }
      if (walkDone() && d > KEEPER_REACH + 1) {
        if (!k) return finish(false, `at the Keeper of ${type}'s spot but he isn't there`);
        run.walkingToEntity = false;
      }
      if (elapsed() > KEEPER_WALK_TIMEOUT_MS) finish(false, `never reached the Keeper of ${type} (${d.toFixed(1)} blocks away)`);
    },

    // hold the item, face him, right click; entity.interact if the crosshair won't land
    give() {
      const type = run.keeper;
      // outcome already read, just waiting out the short pause before moving on
      if (run.walkAt) {
        if (Date.now() < run.walkAt) return;
        run.walkAt = 0;
        return decide();
      }
      if (run.clickedAt) {
        const since = run.clickedAt;
        const returned = tracer.chatSince(since, RETURNED);
        if (returned) {
          const t = RETURNED_TYPE[RETURNED.exec(returned.text)[1].toLowerCase()];
          markDone(t);
          tracer.log("GIVE", `${t} returned: "${returned.text}"`);
        }
        const all = tracer.chatSince(since, ALL_FOUND) || tracer.chatSince(since, CRYSTAL_WAITING);
        if (all) {
          run.allDone = true;
          // the last keeper says this instead of his "returned" line: a retry must know he has his item too
          TYPES.forEach((t) => markDone(t));
          tracer.log("GIVE", `all four in: "${all.text}"`);
        }
        const already = tracer.chatSince(since, ALREADY_RESTORED);
        if (already) {
          markDone(type);
          tracer.log("GIVE", `Keeper of ${type} already has his item: "${already.text}"`);
        }
        const placed = tracer.chatSince(since, CRYSTAL_PLACED_ALREADY) || tracer.chatSince(since, CRYSTAL_NOT_PLACED);
        if (placed) {
          // either it's placed in the nucleus already or it's in your inventory waiting to be; this area is done
          crystalClaimed();
          tracer.log("GIVE", `Jade crystal already claimed: "${placed.text}"`);
        }
        const gotDetector = run.purpose === "detector" && (tracer.chatSince(since, DETECTOR_GIVEN) || detector().anywhere > 0);
        if (returned || all || already || placed || gotDetector) {
          if (gotDetector) tracer.log("GIVE", "got the Metal Detector");
          run.walkAt = Date.now() + skewed(AFTER_GIVE_MS[0], AFTER_GIVE_MS[1]);
          return;
        }
        if (Date.now() - run.clickedAt < GIVE_CONFIRM_MS) return;
        if (run.purpose === "ask") {
          tracer.log("GIVE", `the Keeper of ${type} still wants his item: hunting it`);
          return decide();
        }
        if (run.purpose === "item" && findItem(ITEMS[type]).anywhere === 0) {
          tracer.log("GIVE", `${ITEMS[type].label} left the inventory with no keeper line, taking it as returned`);
          markDone(type);
          return decide();
        }
      }
      if (run.tries >= GIVE_TRIES) {
        if (run.purpose === "ask") return decide();
        return finish(false, run.purpose === "detector" ? "the Keeper never handed out a Metal Detector" : `the Keeper of ${type} never took the ${ITEMS[type].label}`);
      }
      const slot = run.purpose === "item" ? findItem(ITEMS[type]).hotbar : -1;
      if (slot >= 0 && player.heldItemSlot() !== slot) {
        player.setHeldItemSlot(slot);
        return;
      }
      // walked to while he wasn't loaded: his spot stands in for him until he is
      if (!run.keeperEntity.id) run.keeperEntity = findKeeper(type) || run.keeperEntity;
      const k = entity.byId(run.keeperEntity.id) || run.keeperEntity;
      if (!run.aimedAt && !(crosshairOnKeeper(k) && rotation.generalIsDone())) {
        const pt = keeperAim(k);
        rotation.generalRotateToVec(pt.x, pt.y, pt.z);
        run.aimedAt = Date.now();
        run.giveWait = skewed(CROSSHAIR_WAIT_MS[0], CROSSHAIR_WAIT_MS[1]);
        tracer.log("GIVE", `facing the Keeper of ${type} at ${fmt(pt)}`);
        return;
      }
      if (!rotation.generalIsDone() && Date.now() - run.aimedAt < 2000) return;
      const onIt = crosshairOnKeeper(k);
      if (!onIt && Date.now() - run.aimedAt < run.giveWait) return;
      if (!onIt && k.id && (run.giveMisses || 0) < GIVE_MISSES) {
        run.giveMisses = (run.giveMisses || 0) + 1;
        run.aimedAt = 0;
        tracer.log("GIVE", `crosshair not on the keeper${entityUnderCrosshair()}, aiming again (#${run.giveMisses})`);
        return;
      }
      if (onIt && !player.rightClick()) return;
      run.giveMisses = 0;
      run.tries++;
      run.clickedAt = Date.now();
      run.aimedAt = 0;
      if (onIt) {
        tracer.log("GIVE", `right click #${run.tries} on the Keeper of ${type} held="${player.heldItemName()}"`);
      } else if (!k.id) {
        tracer.log("GIVE", `the Keeper of ${type} isn't loaded at his spot ${fmt(k)}, try #${run.tries} skipped`);
      } else {
        const ok = entity.interact(k.id);
        tracer.log("GIVE", `crosshair not on the keeper${entityUnderCrosshair()}, entity.interact #${run.tries} ok=${ok}`);
      }
    },

    // metal detector: stand still, read, narrow the 42 known spots down to one, walk onto it
    hunt() {
      if (run.stepTicks === 1) resetHunt("start");
      const h = run.h;
      // 11-06: our hunt ran 60-157s and failed where polinex's macro, started from the same spot, took 15s
      if (run.sidebarOff && h.phase !== "dig" && run.stepTicks % 20 === 0 && inDivanArea()) {
        tracer.log("NATIVE", `sidebar says Mines of Divan now, handing the hunt back to Polinex's macro`);
        run.sidebarOff = false;
        run.nativeOff = false;
        walker.stop();
        stopWarps();
        releaseControls();
        return enter("detector");
      }
      const found = tracer.chatSince(h.startedAt, TREASURE_FOUND);
      if (found) {
        if (!run.walkAt) {
          run.treasures++;
          run.keyTicks = 0;
          player.setKey("attack", false);
          tracer.log("HUNT", `treasure #${run.treasures}${h.lastMethod ? ` (answered ${h.lastMethod} after ${h.totalClicks} click(s))` : ""} after ${((Date.now() - h.startedAt) / 1000).toFixed(1)}s: "${found.text}"`);
          walker.stop();
          player.resetWASD();
          run.walkAt = Date.now() + skewed(AFTER_FIND_MS[0], AFTER_FIND_MS[1]);
        }
        if (Date.now() < run.walkAt) return;
        run.walkAt = 0;
        // the item (if any) is in the inventory by now; the keepers wait until every owed item is carried
        const owed = TYPES.filter((t) => !run.done[t]), have = carried();
        if (have.length && have.length === owed.length) return decide();
        if (run.nativeResume && inDivanArea()) {
          tracer.log("NATIVE", `dug the treasure it stood by, handing the hunt back (${have.length}/${owed.length} owed items carried)`);
          run.nativeResume = false;
          run.nativeOff = false;
          walker.stop();
          stopWarps();
          releaseControls();
          return enter("detector");
        }
        return resetHunt(`${have.length}/${owed.length} owed items carried (${have.join(",") || "none"})`);
      }
      if (Date.now() - h.startedAt > TREASURE_TIMEOUT_MS) return finish(false, `no treasure after ${TREASURE_TIMEOUT_MS / 1000}s (${h.reads} readings, ${h.candidates.length} candidates)`);
      // fell below the floor into the next area: climb back before anything else. only at or below the floor: arriving
      // at y 91 (02:14), above the mines, the sidebar hadn't switched yet, and taking that for "fell below" marked 91 as
      // outside, which blocked learning the real floor (67), so the chest there was never clicked
      // a walk can route under the floor too (00:34, nav took a tunnel at y 64 through magma fields toward a
      // treasure for 50 blocks): that one is stopped, and the rest of this hunt goes by warp
      const walkingUnder = h.phase === "go" && h.how === "walk" && h.kind !== "climb" && player.y() < minFeetY() - 1;
      const out = (h.phase !== "go" || walkingUnder) && player.onGround() && player.y() < minFeetY() + BELOW_FLOOR_SLACK && !inDivanArea();
      if (!out) h.outSince = 0;
      else if (!h.outSince) h.outSince = Date.now();
      if (out && Date.now() - h.outSince >= OUT_CONFIRM_MS) {
        h.outSince = 0;
        const p = player.pos();
        if (walkingUnder) {
          walker.stop();
          h.noWalk = true;
          tracer.log("WARN", `the walk to ${fmtB(h.stand)} went under the mines floor at ${fmt(p)}, warping for the rest of this hunt`);
        }
        h.climbs = (h.climbs || 0) + 1;
        if (h.climbs > CLIMB_TRIES) return finish(false, `stuck outside the Mines of Divan ("${areaLine()}") at ${fmt(p)}`);
        // standing here proves this height is outside, so the climb has to aim above it
        const outY = Math.floor(p.y + 0.01);
        run.badFloorY = Math.max(run.badFloorY, outY);
        if (run.readFloorY <= outY) run.readFloorY = outY + 1;
        tracer.log("WARN", `out of the Mines of Divan ("${areaLine()}") at ${fmt(p)}, climbing back to feet y >= ${minFeetY()} (#${h.climbs})`);
        player.setKey("attack", false);
        // each failed climb looks further out for a floor back inside
        return moveTo(h, { x: Math.floor(p.x), y: minFeetY() - 1, z: Math.floor(p.z) }, "climb", CLIMB_REACH + (h.climbs - 1) * CLIMB_WIDEN);
      }
      // etherwarp swaps to its own item while warping
      const warping = h.phase === "go" && h.how !== "walk";
      if (!warping && player.heldItemSlot() !== run.detectorSlot) player.setHeldItemSlot(run.detectorSlot);
      HUNT[h.phase](h);
    },

    toClaim() {
      if (run.stepOff) {
        if (stepOffTick()) return;
        run.claimSpot = null;
        run.claimPlan = null;
        run.warp = null;
        run.walk = null;
        run.walkPending = false;
        tracer.log("CLAIM", `out at ${fmt(player.pos())}, planning the claim spot again`);
        return;
      }
      if (!run.claimSpot && trappedHere(player.pos()) && castOut("claim", null, `no planner left from here earlier this lobby, on the way to the crystal from ${fmt(player.pos())}`)) return;
      if (!run.claimSpot) {
        const res = crystal.findBox("Jade", { hint: { x: run.center.x, y: run.center.y + BOX_HINT_DY, z: run.center.z } });
        if (!res.box || res.box.from !== "barriers") {
          if (elapsed() > BOX_WAIT_MS) return finish(false, `crystal box not found: ${res.why}`);
          return;
        }
        // a roof warp the planner wouldn't do leaves the ground spots
        const roof = !run.roofFailed && run.allCarried && player.etherwarpSlot() >= 0;
        // walk prices off the game thread (sync ones waited behind background searches, 11-02)
        if (!run.claimPlan) run.claimPlan = crystal.planSpotsLater(res.box, { from: player.pos(), roof, preferRoof: ROOF_PREFERENCE }, { owner: run, log: tracer.log });
        if (!run.claimPlan.done) return;
        const plan = run.claimPlan.plan;
        run.claimPlan = null;
        const spot = plan.spots[0];
        if (!spot) return finish(false, `nowhere to stand in reach of the ${crystal.describeBox(res.box)}`);
        run.box = res.box;
        run.claimSpot = spot;
        run.claim = { ...spot.feet };
        tracer.log("CLAIM", `${crystal.describeBox(res.box)} (${res.why}), crystal ${crystal.shown(res.box) ? "showing" : "hidden"}, ${plan.spots.length} spots in ${plan.ms}ms, `
          + `claim spot ${crystal.describeSpot(spot)}`);
        if (spot.roof) {
          run.warpTarget = { ...spot.support };
          run.warp = { started: 0 };
          run.claimMode = "warp";
        } else run.claimMode = planWarp(run.claim, flatDist(player.pos(), run.claim)) ? "warp" : "walk";
        run.walkPending = run.claimMode === "walk";
      }
      if (run.claimMode === "warp") {
        const res = warpLeg(() => (flatDist(player.pos(), run.claim) <= (run.claimSpot.roof ? 1.5 : 3) || inReachHere()) && player.onGround());
        if (res === false) return;
        if (res === null && run.claimSpot.roof) {
          run.roofFailed = true;
          tracer.log("CLAIM", "no etherwarp onto the box's roof, planning a ground spot");
          run.claimSpot = null;
          return;
        }
        run.claimMode = "walk";
        run.walkPending = !inReachHere();
        run.stepAt = Date.now();
      }
      if (run.walkPending) {
        run.walkPending = false;
        const t = run.claim;
        const endLook = run.claimSpot.aim ? run.claimSpot.aim.aim : run.box.centre;
        const started = walk(t, { arrivalRange: CLAIM_ARRIVAL, endLook });
        tracer.log("CLAIM", `nav.walkTo ${fmt(t)} started=${started}`);
        if (!started) return finish(false, "no path to the claim spot");
        return;
      }
      const d = flatDist(player.pos(), run.claim);
      const here = inReachHere();
      if (!here && walkFailed()) {
        const p = player.pos();
        if (!trappedHere(p)) lobbyTraps().push({ x: p.x, y: p.y, z: p.z, at: Date.now() });
        if (castOut("claim", run.claimSpot && run.claimSpot.support ? run.claimSpot.support : null, `no way to the claim spot from ${fmt(p)}`)) return;
        return finish(false, `path to the claim spot failed at ${fmt(player.pos())}`);
      }
      if ((walkDone() || d < CLAIM_ARRIVAL || here) && player.onGround() && Math.hypot(player.motionX(), player.motionZ()) < SETTLED_SPEED) {
        walker.stop();
        player.resetWASD();
        if (!crystal.reachNow(run.box)) return finish(false, `walk to the claim spot ended ${d.toFixed(2)} away with no barrier of the box in reach`);
        tracer.log("CLAIM", `in reach of the box at ${fmt(player.pos())}, ${d.toFixed(2)} from the claim spot`);
        run.clicker = crystal.createClaimClick({ log: tracer.log, box: run.box });
        return enter("claim");
      }
      if (here) {
        walker.stop();
        player.resetWASD();
        return;
      }
      if (elapsed() > CLAIM_WALK_TIMEOUT_MS) finish(false, `never reached the claim spot (${d.toFixed(2)} away)`);
    },

    claim() {
      if (run.claimedAt) {
        const got = tracer.chatSince(run.claimedAt, CRYSTAL_CLAIMED) || tracer.chatSince(run.claimedAt, CRYSTAL_ALREADY);
        if (got) {
          tracer.log("CLAIM", `"${got.text}" after ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
          crystalClaimed();
          return decide();
        }
      }
      if (Date.now() < run.nextClick) return;
      const refused = run.claimedAt && tracer.chatSince(run.claimedAt, CRYSTAL_REFUSED);
      if (refused && Date.now() - run.claimedAt > CLAIM_PATIENCE_MS) {
        if (huntAgain(refused.text)) return;
        return finish(false, `crystal not earned ("${refused.text}"), a keeper hand-in didn't count`);
      }
      // a refusal has its own limit, the patience above: the last hand-in can take seconds to count
      if (!refused && run.clicks >= CLAIM_CLICKS) return finish(false, `clicked the crystal ${run.clicks}x, no claim message (check chat)`);
      const res = run.clicker.tick();
      if (!res) return;
      run.clicker.reset();
      if (!res.clicked) return finish(false, res.why);
      run.clicks++;
      if (!run.claimedAt) run.claimedAt = Date.now();
      const b = res.block;
      tracer.log("CLAIM", `${res.jump ? `jump click (rise ${res.rise.toFixed(2)})` : "click"} #${run.clicks} on ${fmtB(b)} from ${fmt(player.pos())} look=${normYaw(player.yaw()).toFixed(1)}/${player.pitch().toFixed(1)}${refused ? " (after a refusal)" : ""}`);
      run.nextClick = Date.now() + (refused ? skewed(900, 1200) : skewed(400, 550));
    },
  };

  // hunt phases ------------------------------------------------------------------------------------------------
  const HUNT = {
    // waiting on moveTo's walk prices; the spot is picked and the move started once they're in
    price(h) {
      const pr = h.pricing;
      if (!pr || !pr.done) return;
      h.pricing = null;
      if (!pr.costs) tracer.log("WARN", `walk prices for ${fmtB(pr.b)} unavailable (${pr.status})`);
      startMove(h, pr.b, pr.kind, pr.radius, pickReach(pr.top, pr.costs, false, pr.t0));
    },

    settle(h) {
      player.resetWASD();
      const still = player.onGround() && Math.hypot(player.motionX(), player.motionZ()) < SETTLED_SPEED;
      h.settled = still ? h.settled + 1 : 0;
      if (h.settled < SETTLED_TICKS) return;
      h.settledAt = Date.now();
      h.phase = "read";
    },

    read(h) {
      const r = tracer.reading();
      if (!r || r.ms < h.settledAt + READ_DELAY_MS) {
        if (Date.now() - h.settledAt > READ_TIMEOUT_MS) {
          h.readTimeouts = (h.readTimeouts || 0) + 1;
          tracer.log("WARN", `no TREASURE reading for ${READ_TIMEOUT_MS / 1000}s at ${fmt(player.pos())}, area "${areaLine()}" (#${h.readTimeouts})`);
          if (h.readTimeouts >= READ_TIMEOUTS) return finish(false, "no TREASURE reading on the action bar (is the Metal Detector held, and are you in the Mines of Divan?)");
          return moveTo(h, reposition(), "reposition", 2);
        }
        return;
      }
      h.reads++;
      const feet = player.pos();
      h.history.push({ feet, d: r.d });
      let cands = solver.matching(run.center, feet, r.d, h.excluded, 0);
      if (!cands.length) cands = solver.matching(run.center, feet, r.d, h.excluded, 1);
      if (!cands.length && h.excluded.size) cands = reviveDropped(h, feet, r.d);
      const before = h.candidates.length;
      const keptOld = before > 0 && !cands.length && (h.misses || 0) < MISSES_KEPT;
      if (keptOld) {
        h.misses = (h.misses || 0) + 1;
      } else if (before) {
        h.misses = 0;
        const keep = new Set(cands.map(solver.key));
        const both = h.candidates.filter((b) => keep.has(solver.key(b)));
        // nothing in common means the treasure moved (or the old set was wrong): start over from this reading
        h.candidates = both.length ? both : cands;
      } else {
        h.misses = 0;
        h.candidates = cands;
      }
      tracer.log("HUNT", `reading ${r.d}m at ${fmt(feet)}: ${cands.length} match, ${before} -> ${h.candidates.length} candidate(s)`
        + (keptOld ? ` (matched no spot, kept the old set, ${h.misses} in a row)` : "")
        + (h.candidates.length <= 4 ? ` ${h.candidates.map(fmtB).join(" ")}` : ""));
      if (!h.candidates.length) {
        const solved = freeSolve(h);
        // a tight cluster is one treasure (the chest search covers its neighbours), so go straight for the best fit
        h.candidates = solved.length && solved.every((b) => Math.hypot(b.x - solved[0].x, b.y - solved[0].y, b.z - solved[0].z) <= FREE_SOLVE_CLUSTER) ? [solved[0]] : solved;
      }
      if (!h.candidates.length) {
        if (++h.emptyReads >= EMPTY_READS) return finish(false, `${h.emptyReads} readings matched none of the known treasure spots (is the mines centre right? centre ${fmtB(run.center)})`);
        return moveTo(h, reposition(), "reposition", 2);
      }
      h.emptyReads = 0;
      const p = player.pos();
      const target = h.candidates.slice().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (h.candidates.length === 1) moveTo(h, target, "treasure", TREASURE_REACH);
      else moveTo(h, target, "probe", PROBE_REACH);
    },

    go(h) {
      const s = h.stand;
      const feet = { x: s.x + 0.5, y: s.y + 1, z: s.z + 0.5 };
      const p = player.pos();
      // a side step must actually leave the chest's column: the loose arrival let it count from on top
      const offChest = !h.minFlat || flatDist(p, { x: h.goal.x + 0.5, z: h.goal.z + 0.5 }) >= h.minFlat - STAND_ARRIVAL - 0.1;
      // and leave the block it stepped off: the crosshair missed from 2 flat while sight said clear, so the shortcut
      // re-dug from the same spot six times (10-25 20:22)
      const sb = supportBlock();
      const moved = !h.minFlat || !h.sideTried || !h.sideTried.has(`${sb.x},${sb.y},${sb.z}`);
      // on top of the chest it's always "in reach", so this shortcut re-dug before the side step took a single step
      if (h.kind === "treasure" && offChest && moved && openableChest(h.goal, h.reach)) {
        releaseControls();
        stopWarps();
        return startDig(h, "chest in reach and sight on the way");
      }
      // several candidates: stop partway and re-read, the next reading usually leaves one
      if (h.how === "walk" && h.kind === "probe" && flatDist(p, h.goalFrom) >= PROBE_STEP) {
        walker.stop();
        h.phase = "settle";
        return;
      }
      const close = player.onGround() && flatDist(p, feet) <= STAND_ARRIVAL + 0.5 && Math.abs(p.y - feet.y) < 1.2 && offChest;
      let arrived = false, failed = null;
      if (h.how === "walk") {
        // failed()/finished() can still hold the previous walk's result for a tick or two after a new walkTo
        const settled = Date.now() - h.goAt > 200;
        if (settled && walker.failed()) failed = "nav failed";
        else if (close || (settled && walker.finished())) arrived = close || null;
        if (arrived === null) failed = `nav finished ${flatDist(p, feet).toFixed(1)} short`;
        // nav can stop short without finishing or failing (stood 8s 2.9 from a treasure once): near the goal, carry on from here
        h.goStill = player.onGround() && Math.hypot(p.x - h.goLastPos.x, p.y - h.goLastPos.y, p.z - h.goLastPos.z) < STALL_MOVE ? h.goStill + 1 : 0;
        h.goLastPos = p;
        if (!arrived && !failed && h.goStill >= GO_STALL_TICKS) {
          const toGoal = flatDist(p, { x: h.goal.x + 0.5, z: h.goal.z + 0.5 });
          tracer.log("WARN", `nav idle ${h.goStill} ticks at ${fmt(p)}, ${flatDist(p, feet).toFixed(1)} from ${fmtB(s)} and ${toGoal.toFixed(1)} from ${fmtB(h.goal)} (chest nearby ${nearbyChest(h.goal) ? fmtB(nearbyChest(h.goal)) : "none"})`);
          if (h.kind !== "treasure" || toGoal <= TREASURE_REACH) arrived = true;
          else failed = "nav idle";
        }
      } else {
        const ok = h.how === "warp" ? etherwarp.etherwarpTo(s.x, s.y, s.z) : walker.ether.pathfindTo(s.x, s.y, s.z);
        // read before stop(), which clears both flags
        const ef = walker.ether.failed(), pf = walker.ether.pathfindFailed();
        if (ok || (close && h.goneAt && Date.now() - h.goneAt > 300)) arrived = true;
        else if (ef || pf) failed = `${h.how} failed (failed=${ef}, pathfindFailed=${pf})`;
        if (!h.goneAt) h.goneAt = Date.now();
      }
      if (!arrived && !failed && Date.now() - h.goAt > GO_TIMEOUT_MS) failed = "timed out";
      if (failed) {
        releaseControls();
        stopWarps();
        tracer.log("WARN", `${h.kind} move to ${fmtB(s)} for ${fmtB(h.goal)} ${failed} at ${fmt(p)}`);
        // a long walk nav never set off on (75 out, three tries, 10-21 19:26): the planner's warps get there instead
        const k = solver.key(h.goal);
        if (failed === "nav idle" && h.how === "walk" && flatDist(p, h.goalFrom) < 1 && h.walkless !== k) {
          h.walkless = k;
          tracer.log("HUNT", `walk to ${fmtB(h.goal)} never moved, warping instead`);
          return moveTo(h, h.goal, h.kind, h.kind === "treasure" ? TREASURE_REACH : h.kind === "probe" ? PROBE_REACH : 2, h.minFlat);
        }
        return dropGoal(h);
      }
      if (!arrived) return;
      releaseControls();
      stopWarps();
      const at = player.pos();
      tracer.log("HUNT", `reached ${fmtB(s)} (${h.how}) at ${fmt(at)}, ${flatDist(at, { x: h.goal.x + 0.5, z: h.goal.z + 0.5 }).toFixed(2)} from ${fmtB(h.goal)}`);
      if (h.kind !== "treasure") {
        h.phase = "settle";
        return;
      }
      h.phase = "approach";
      h.approachTicks = 0;
      h.stall = 0;
      h.lastPos = at;
      // the chest loaded on the way in and sits under the floor guess: the spot was picked without the ones beside it
      if (learnChestFloor(nearbyChest(h.goal))) return moveTo(h, h.goal, "treasure", TREASURE_REACH);
      tracer.log("HUNT", `approaching ${fmtB(h.goal)}: block ${world.blockAt(h.goal.x, h.goal.y, h.goal.z)}, chest nearby ${nearbyChest(h.goal) ? fmtB(nearbyChest(h.goal)) : "none"}`);
    },

    // treasure is found by standing on it: face it from the reached spot and walk straight on
    approach(h) {
      const t = h.goal;
      const c = { x: t.x + 0.5, z: t.z + 0.5 };
      const p = player.pos();
      const d = flatDist(p, c);
      const rise = t.y + 1 - p.y;
      const stopWalking = () => {
        player.resetWASD();
        player.setKey("jump", false);
        player.setKey("sneak", false);
      };
      if (openableChest(t, h.reach)) {
        stopWalking();
        return startDig(h, "chest in reach and sight");
      }
      // stepping down below the floor leaves the area and the chest vanishes, so back off and re-plan instead
      if (p.y < minFeetY() - FLOOR_SLACK) {
        stopWalking();
        tracer.log("WARN", `approach dropped to feet y ${p.y.toFixed(2)} (floor ${minFeetY()}), re-planning from inside`);
        // 11-06: the same spot was re-picked 78 times in 48s, each "reached" without moving
        if (h.dropKey !== solver.key(t)) {
          h.dropKey = solver.key(t);
          h.dropped = new Set();
        }
        if (h.stand) h.dropped.add(`${h.stand.x},${h.stand.y},${h.stand.z}`);
        if (h.dropped.size >= DROP_WALKS) h.walkless = solver.key(t);
        return moveTo(h, t, "treasure", TREASURE_REACH);
      }
      const canStandOn = t.y + 1 >= minFeetY();
      const onTop = Math.abs(p.x - c.x) < ON_TREASURE && Math.abs(p.z - c.z) < ON_TREASURE;
      if (canStandOn && onTop && Math.abs(rise) < 0.6 && player.onGround()) {
        stopWalking();
        return startDig(h, "standing on it");
      }
      h.approachTicks++;
      h.stall = flatDist(p, h.lastPos) < STALL_MOVE ? h.stall + 1 : 0;
      h.lastPos = p;
      if (h.approachTicks % 20 === 0) tracer.log("HUNT", `approach ${d.toFixed(2)} from ${fmtB(t)}, rise ${rise.toFixed(2)}, stall ${h.stall}`);
      if (h.approachTicks > APPROACH_MAX_TICKS || h.stall > APPROACH_STALL_TICKS || d > APPROACH_MAX_DIST) {
        stopWalking();
        tracer.log("WARN", `couldn't step onto ${fmtB(t)}: ${d.toFixed(2)} away, rise ${rise.toFixed(2)}, ${h.approachTicks} ticks, stall ${h.stall}`);
        return startDig(h, "next to it");
      }
      const yaw = yawTo(c);
      if (h.approachTicks % 3 === 1 && Math.abs(yawDelta(yaw, normYaw(player.yaw()))) > 4) rotation.generalRotateToYawPitch(yaw, APPROACH_PITCH);
      player.setKey("sneak", true);
      // a treasure below the floor is clicked from the edge, never stood on
      player.setKey("forward", d > (canStandOn ? APPROACH_RELEASE : 1.0));
      // pressed against a block in front of a treasure two out leaves you exactly 1.8 away
      player.setKey("jump", rise > 0.5 && rise < 1.3 && d < APPROACH_JUMP_DIST && player.onGround());
    },

    // standing on it normally finds it; if a chest shows up instead, click it
    // aim at the chest and click it only once the crosshair is on it
    dig(h) {
      player.resetWASD();
      const t = h.goal;
      const chest = openableChest(t, h.reach);
      const seen = nearbyChest(t);
      if (chest && h.clicks >= CHEST_CLICKS && (h.stepIns || 0) < CHEST_STEP_INS && Date.now() - h.digAt > CHEST_NO_REPLY_MS) {
        h.stepIns = (h.stepIns || 0) + 1;
        h.reach = Math.max(CHEST_MIN_REACH, chest.dist - CHEST_STEP_IN);
        tracer.log("HUNT", `${h.clicks} clicks from ${chest.dist.toFixed(2)} got no reply, walking in to ${h.reach.toFixed(2)} (#${h.stepIns})`);
        h.clicks = 0;
        h.phase = "approach";
        h.approachTicks = 0;
        h.stall = 0;
        h.lastPos = player.pos();
        return;
      }
      if (!chest && seen && h.clicks < CHEST_CLICKS) {
        // went out of reach or behind a block while aiming: walk in again
        const eye = world.eyePos();
        const wall = blockedBy(eye, { x: seen.x + 0.5, y: seen.y + CHEST_TOP_AIM, z: seen.z + 0.5 }, seen) || blockedBy(eye, { x: seen.x + 0.5, y: seen.y + 0.4, z: seen.z + 0.5 }, seen);
        h.reapproaches = (h.reapproaches || 0) + 1;
        tracer.log("HUNT", `chest at ${fmtB(seen)} not openable from ${fmt(player.pos())}: ${wall ? `blocked by ${fmtB(wall)} ${world.blockAt(wall.x, wall.y, wall.z)}` : "out of reach"} (#${h.reapproaches})`);
        if (h.reapproaches > REAPPROACH_DROP) return dropGoal(h);
        if (h.reapproaches > REAPPROACH_REPLAN) return moveTo(h, t, "treasure", TREASURE_REACH);
        h.phase = "approach";
        h.approachTicks = 0;
        h.stall = 0;
        h.lastPos = player.pos();
        return;
      }
      if (chest && (h.totalClicks || 0) >= CHEST_MAX_CLICKS && Date.now() - h.digAt > CHEST_NO_REPLY_MS) {
        tracer.log("WARN", `${h.totalClicks} clicks on the chest at ${fmtB(chest)} got no reply, dropping the spot for this search`);
        h.excluded.add(solver.key(t));
        h.candidates = [];
        h.phase = "settle";
        return;
      }
      if (chest && inDivanArea() && (player.y() >= minFeetY() - FLOOR_SLACK || readsHere()) && Date.now() >= h.nextClick && h.clicks < CHEST_CLICKS && (h.totalClicks || 0) < CHEST_MAX_CLICKS) {
        const eyeFlat = flatDist(world.eyePos(), { x: chest.x + 0.5, z: chest.z + 0.5 });
        if (eyeFlat < CHEST_MIN_FLAT) return sideStep(h, chest, `eye ${eyeFlat.toFixed(2)} flat from the chest (over it)`);
        if (!h.chestAimedAt) {
          // each off aim moves on to the chest's next clear point before a side step
          const aim = chest.aims[(h.offAims || 0) % chest.aims.length];
          rotation.generalRotateToVec(aim.x, aim.y, aim.z);
          h.chestAimedAt = Date.now();
          return;
        }
        const mo = player.mouseOverBlock();
        const onChest = mo && mo.x === chest.x && mo.y === chest.y && mo.z === chest.z;
        const settled = rotation.generalIsDone() && Date.now() - h.chestAimedAt > CHEST_CLICK_FALLBACK_MS;
        if (!onChest && settled) {
          h.offAims = (h.offAims || 0) + 1;
          h.chestAimedAt = 0;
          const why = `crosshair on ${mo ? `${fmtB(mo)} ${world.blockAt(mo.x, mo.y, mo.z)}` : `nothing${entityUnderCrosshair()}`} after aiming at the chest at ${fmtB(chest)} (look ${normYaw(player.yaw()).toFixed(1)}/${player.pitch().toFixed(1)}, eye ${chest.dist.toFixed(2)} away, ${eyeFlat.toFixed(2)} flat)`;
          if (h.offAims >= Math.max(CHEST_OFF_AIMS, chest.aims.length)) return sideStep(h, chest, why);
          tracer.log("WARN", `${why}, aiming again (#${h.offAims})`);
          return;
        }
        if (onChest) {
          const n = h.totalClicks || 0;
          const method = n < CLICK_ORDER.length ? CLICK_ORDER[n]
            : CLICK_ORDER[CLICK_REPEAT_FROM + (n - CLICK_REPEAT_FROM) % (CLICK_ORDER.length - CLICK_REPEAT_FROM)];
          let ok = true;
          if (method === "attackKey") {
            player.setKey("attack", true);
            run.keyTicks = KEY_TAP_TICKS;
          } else if (method === "rightClick") {
            ok = player.rightClick();
          } else if (method === "legitLeft") {
            player.legitLeftClick();
          } else {
            ok = player.leftClick();
          }
          if (!ok) return;
          h.lastMethod = method;
          h.totalClicks = (h.totalClicks || 0) + 1;
          h.clicks++;
          h.chestAimedAt = 0;
          h.digAt = Date.now();
          h.nextClick = Date.now() + skewed(DIG_CLICK_GAP_MS[0], DIG_CLICK_GAP_MS[1]);
          const rd = tracer.reading();
          tracer.log("HUNT", `click #${h.totalClicks} (${method}) on the chest at ${fmtB(chest)} ok=${ok} area "${areaLine()}" feet y ${player.y().toFixed(2)} detector ${rd ? rd.d : "?"}m crosshair ${mo ? `${fmtB(mo)} ${world.blockAt(mo.x, mo.y, mo.z)}` : "none"}, eye ${chest.dist.toFixed(2)} away`);
        }
      }
      if (!seen && h.chestSeenAt) {
        h.chestSeenAt = 0;
        h.vanishes = (h.vanishes || 0) + 1;
        if (h.vanishes >= VANISH_LIMIT) {
          tracer.log("WARN", `chest at ${fmtB(t)} vanished ${h.vanishes} times, dropping the spot for this search`);
          h.excluded.add(solver.key(t));
          h.candidates = [];
          h.phase = "settle";
          return;
        }
        tracer.log("WARN", `chest at ${fmtB(t)} vanished after ${h.totalClicks || 0} clicks (now ${world.blockAt(t.x, t.y, t.z)}), stepping back to read again`);
        const p = player.pos(), a = Math.atan2(p.z - (t.z + 0.5), p.x - (t.x + 0.5));
        return moveTo(h, { x: Math.floor(t.x + 0.5 + Math.cos(a) * VANISH_STEP_BACK), y: t.y, z: Math.floor(t.z + 0.5 + Math.sin(a) * VANISH_STEP_BACK) }, "reposition", 2);
      }
      if (seen) h.chestSeenAt = Date.now();
      const waitMs = seen ? DIG_WAIT_MS : NO_CHEST_WAIT_MS;
      if (Date.now() - h.digAt < waitMs) return;
      h.digTries++;
      tracer.log("WARN", `no treasure message ${waitMs}ms after reaching ${fmtB(t)} (try ${h.digTries}, ${seen ? `chest at ${fmtB(seen)}` : "no chest near"}, ${world.blockAt(t.x, t.y, t.z)}), re-reading`);
      if (h.digTries >= DIG_TRIES || !seen) {
        h.excluded.add(solver.key(t));
        h.candidates = [];
        h.digTries = 0;
      }
      h.phase = "settle";
    },
  };

  function startDig(h, why) {
    const t = h.goal;
    h.chestAimedAt = 0;
    h.phase = "dig";
    h.digAt = Date.now();
    h.nextClick = 0;
    h.clicks = 0;
    tracer.log("HUNT", `at the treasure spot ${fmtB(t)} (${why}) at ${fmt(player.pos())}, block ${world.blockAt(t.x, t.y, t.z)}`);
  }

  // every block in the mines consistent with all of this search's readings; only used once the 42 known spots give nothing
  function freeSolve(h) {
    const pts = h.history.slice(-FREE_SOLVE_KEEP);
    if (pts.length < FREE_SOLVE_MIN_READS) return [];
    const spread = pts.some((a) => pts.some((b) => Math.hypot(a.feet.x - b.feet.x, a.feet.z - b.feet.z) >= FREE_SOLVE_SPREAD));
    if (!spread) return [];
    const c = run.center, found = [], seen = new Set(), t0 = Date.now();
    // the answer sits on the closest reading's sphere, so only walk that shell column by column; scanning the whole
    // mines box froze the game ~1.3s per reading
    const r0 = pts.reduce((a, b) => (b.d < a.d ? b : a));
    const R = r0.d + FREE_SOLVE_TOLERANCE + 1;
    for (let x = Math.floor(r0.feet.x - R); x <= Math.ceil(r0.feet.x + R); x++) for (let z = Math.floor(r0.feet.z - R); z <= Math.ceil(r0.feet.z + R); z++) {
      if (Math.hypot(x - c.x, z - c.z) > FREE_SOLVE_RADIUS) continue;
      const flat2 = (r0.feet.x - x) ** 2 + (r0.feet.z - z) ** 2;
      if (flat2 > R * R) continue;
      const dy = Math.sqrt(Math.max(0, r0.d * r0.d - flat2));
      for (const mid of [r0.feet.y - 1 - dy, r0.feet.y - 1 + dy]) {
        for (let y = Math.floor(mid) - 1; y <= Math.ceil(mid) + 1; y++) {
          if (y < c.y + FREE_SOLVE_DY[0] || y > c.y + FREE_SOLVE_DY[1]) continue;
          const k = solver.key({ x, y, z });
          if (seen.has(k) || h.excluded.has(k)) continue;
          seen.add(k);
          let worst = 0;
          for (const r of pts) {
            worst = Math.max(worst, Math.abs(Math.hypot(r.feet.x - x, r.feet.y - (y + 1), r.feet.z - z) - r.d));
            if (worst > FREE_SOLVE_TOLERANCE) break;
          }
          if (worst > FREE_SOLVE_TOLERANCE) continue;
          // a visible chest is the treasure itself; a solid block beats air
          const id = world.blockAt(x, y, z);
          found.push({ x, y, z, worst: worst + (/chest/.test(id) ? -0.2 : world.isSolid({ x, y, z }) ? 0 : 0.1) });
        }
      }
    }
    found.sort((a, b) => a.worst - b.worst);
    const out = found.slice(0, 3).map(({ x, y, z }) => ({ x, y, z }));
    tracer.log("HUNT", `free solve over ${pts.length} readings in ${Date.now() - t0}ms: ${found.length} block(s)${out.length ? ` best ${out.map(fmtB).join(" ")} (offset ${out[0].x - c.x},${out[0].y - c.y},${out[0].z - c.z})` : ""}`);
    return out;
  }

  // etherwarp planner leg toward `support` (the block to stand on): true once there or close enough to walk the rest,
  // false while underway, null when the planner gave up (the caller walks instead)
  function warpLeg(closeEnough) {
    const w = run.warp;
    const t = w.via || run.warpTarget;
    if (closeEnough()) {
      stopWarps();
      return true;
    }
    if (w.it) return itLeg(w, t);
    if (w.blatant) return blatantLeg(w, t);
    if (!w.started) {
      releaseControls();
      w.started = Date.now();
      tracer.log("WARP", `etherwarp planner to ${fmtB(t)} ${world.blockAt(t.x, t.y, t.z)}${w.via ? ` (via the Keeper of ${w.via.type}'s floor, on the way to ${fmtB(run.warpTarget)})` : ""} from ${fmt(player.pos())}`);
    }
    if (walker.ether.pathfindTo(t.x, t.y, t.z)) {
      stopWarps();
      tracer.log("WARP", `arrived at ${fmt(player.pos())} after ${((Date.now() - w.started) / 1000).toFixed(2)}s`);
      if (!w.via) return true;
      w.via = null;
      w.started = 0;
      return false;
    }
    // read before stop(), which clears both flags
    const ef = walker.ether.failed(), pf = walker.ether.pathfindFailed();
    if (ef || pf || Date.now() - w.started > WARP_LEG_TIMEOUT_MS) {
      stopWarps();
      const took = Date.now() - w.started;
      const why = `(failed=${ef}, pathfindFailed=${pf}) after ${took}ms`;
      // "route keeps stalling" can end a fresh route on its first tick; gold -> diamond walked 47 blocks out of the mines that way
      if (took < WARP_QUICK_FAIL_MS && !w.retried) {
        w.retried = true;
        w.started = 0;
        tracer.log("WARN", `etherwarp planner gave up at ${fmt(player.pos())} ${why}, asking once more`);
        return false;
      }
      const via = !w.viaTried && !w.via && viaLanding(run.warpTarget);
      if (via) {
        w.viaTried = true;
        w.via = via;
        w.started = 0;
        tracer.log("WARN", `etherwarp planner gave up at ${fmt(player.pos())} ${why}, going via the Keeper of ${via.type}'s floor`);
        return false;
      }
      tracer.log("WARN", `etherwarp planner gave up at ${fmt(player.pos())} ${why}, walking instead`);
      return null;
    }
    return false;
  }

  function blatantLeg(w, t) {
    if (!w.started) {
      releaseControls();
      w.started = Date.now();
      tracer.log("WARP", `blatant etherwarp onto ${fmtB(t)} ${world.blockAt(t.x, t.y, t.z)} from ${fmt(player.pos())}`);
    }
    if (etherwarp.blatantTo(t.x, t.y, t.z, { budgetMs: BLATANT_BUDGET_MS })) {
      etherwarp.stop();
      player.setKey("sneak", false);
      tracer.log("WARP", `blatant etherwarp arrived at ${fmt(player.pos())} after ${((Date.now() - w.started) / 1000).toFixed(2)}s`);
      return true;
    }
    player.setKey("sneak", true);
    const ef = etherwarp.failed(), pf = etherwarp.pathfindFailed();
    if (!ef && !pf && Date.now() - w.started <= WARP_LEG_TIMEOUT_MS) return false;
    etherwarp.stop();
    player.setKey("sneak", false);
    tracer.log("WARN", `blatant etherwarp gave up at ${fmt(player.pos())} (failed=${ef}, pathfindFailed=${pf}) after ${Date.now() - w.started}ms, etherwarp planner instead`);
    w.blatant = false;
    w.started = 0;
    return false;
  }

  function itLeg(w, t) {
    if (!w.started) {
      releaseControls();
      w.started = Date.now();
      w.from = player.pos();
      w.best = undefined;
      if (!transmission.travelTo(t.x, t.y, t.z)) return itLegFailed(w, "wouldn't start");
      tracer.log("WARP", `instant transmission onto ${fmtB(t)} ${world.blockAt(t.x, t.y, t.z)}${covered(t.x, t.y, t.z) ? " (covered)" : ""} from ${fmt(player.pos())}`);
      return false;
    }
    if (transmission.failed()) return itLegFailed(w, "gave up", t);
    const took = Date.now() - w.started;
    if (!transmission.finished()) {
      if (took > WARP_LEG_TIMEOUT_MS) return itLegFailed(w, "timed out", t);
      const p = player.pos(), feetY = t.y + 1, d = d3(p, { x: t.x + 0.5, y: feetY, z: t.z + 0.5 });
      if (w.best === undefined || d < w.best - IT_LEG_PROGRESS) Object.assign(w, { best: d, bestAt: Date.now() });
      const fromFloor = w.from.y >= feetY - 1;
      if (fromFloor && p.y < feetY - IT_LEG_DIP) return itLegFailed(w, `dropped ${(feetY - p.y).toFixed(0)} under the keepers' floor`, t);
      // its first cast can take ~1.2s to line up (11-18: median 0.5s), so closing in is judged after that
      if (took > IT_LEG_FIRST_MS && Date.now() - w.bestAt > (fromFloor ? IT_LEG_STALL_MS : IT_LEG_STALL_CLIMB_MS)) return itLegFailed(w, `stopped getting closer (${d.toFixed(1)} out)`, t);
      return false;
    }
    if (took > IT_LEG_SLOW_MS) lobbyItBad().add(blockKey(t));
    tracer.log("WARP", `instant transmission arrived at ${fmt(player.pos())} after ${(took / 1000).toFixed(2)}s${took > IT_LEG_SLOW_MS ? `, slow: ${fmtB(t)} not aimed for again this lobby` : ""}`);
    return true;
  }

  function itLegFailed(w, why, t) {
    transmission.stop();
    if (t) lobbyItBad().add(blockKey(t));
    // another block of the same keeper's floor drops us too (11-24: lapis (798, 87, 481), then (798, 87, 480))
    if (t && /^dropped/.test(why)) {
      const type = TYPES.find((k) => flatDist(solver.keeperSpot(run.center, k), { x: t.x + 0.5, z: t.z + 0.5 }) <= IT_DROP_KEEPER);
      if (type) lobbyItBad().add(`keeper ${type}`);
    }
    tracer.log("WARN", `instant transmission ${why} at ${fmt(player.pos())} after ${Date.now() - w.started}ms, etherwarp planner instead${t ? `; ${fmtB(t)} not aimed for again this lobby` : ""}`);
    w.it = false;
    w.started = 0;
    return false;
  }

  // another keeper's floor (a landing every keeper leg already warps onto) that splits the leg, for a planner that
  // won't route the direct one
  function viaLanding(target) {
    const p = player.pos();
    let best = null;
    for (const type of TYPES) {
      const k = solver.keeperSpot(run.center, type);
      const toHere = flatDist(p, k), toTarget = flatDist(k, target);
      if (toHere < WARP_MIN_DIST || toTarget < WARP_MIN_DIST) continue;
      const cost = toHere + toTarget;
      if (!best || cost < best.cost) best = { type, k, cost };
    }
    if (!best) return null;
    const stand = pickStand({ x: Math.floor(best.k.x), y: Math.floor(best.k.y) - 1, z: Math.floor(best.k.z) }, 2);
    return stand && { ...stand, type: best.type };
  }

  // start a warp leg if all four items are carried, there's an etherwarp item and it's far enough to be worth it
  function planWarp(point, dist, preferred, keeperLeg = false) {
    if (!run.allCarried || player.etherwarpSlot() < 0 || dist < (blatant() ? BLATANT_WARP_MIN_DIST : WARP_MIN_DIST)) return false;
    const support = preferred || pickStand({ x: Math.floor(point.x), y: Math.floor(point.y) - 1, z: Math.floor(point.z) }, 2);
    if (!support) return false;
    run.warpTarget = support;
    // the climb off the treasure floor goes by etherwarp (user 11-19): IT fell back between casts on 21 of 22 (2.8s),
    // the planner's few took 1.6s and never fell. keeper to keeper stays IT
    const climb = keeperLeg && support.y + 1 - player.pos().y >= CLIMB_ETHER_DY;
    // a leg kept for the lobby is replayed (walker.ether) only where the planner would run anyway: a keeper to keeper
    // leg that once fell back to the planner stays IT (user 11-22)
    const viaPlanner = !keeperLeg || climb;
    const kept = viaPlanner && walker.ether.remembered && walker.ether.remembered(support.x, support.y, support.z);
    const dropper = keeperLeg && TYPES.find((k) => lobbyItBad().has(`keeper ${k}`) && flatDist(solver.keeperSpot(run.center, k), { x: support.x + 0.5, z: support.z + 0.5 }) <= IT_DROP_KEEPER);
    if (dropper && !climb) tracer.log("WARP", `the Keeper of ${dropper}'s floor dropped an instant transmission this lobby: etherwarp`);
    run.warp = { started: 0, it: !climb && !dropper && !kept && !blatant() && transmission.range() > 0, blatant: !kept && blatant() && typeof etherwarp.blatantTo === "function" };
    if (climb && transmission.range() > 0 && !blatant()) tracer.log("WARP", `${(support.y + 1 - player.pos().y).toFixed(0)} up to ${fmtB(support)}: etherwarp for the climb, not instant transmission`);
    return true;
  }

  // re-plan the stand spot off the chest's column with a clear look at it; past CHEST_SIDE_STEPS give up on the spot
  function sideStep(h, chest, why) {
    h.sideSteps = (h.sideSteps || 0) + 1;
    if (h.sideSteps > CHEST_SIDE_STEPS) {
      tracer.log("WARN", `${why}; ${CHEST_SIDE_STEPS} side steps didn't help, dropping the spot for this search`);
      return dropGoal(h);
    }
    tracer.log("HUNT", `${why}, stepping off to the side (#${h.sideSteps})`);
    // the last side step re-picked the spot it was already on (10-21 19:23); never the same one twice per chest
    const sb = supportBlock();
    h.sideTried = h.sideTried || new Set();
    h.sideTried.add(`${sb.x},${sb.y},${sb.z}`);
    if (h.stand) h.sideTried.add(`${h.stand.x},${h.stand.y},${h.stand.z}`);
    Object.assign(h, { reach: undefined, clicks: 0, offAims: 0, chestAimedAt: 0, reapproaches: 0 });
    moveTo(h, h.goal, "treasure", TREASURE_REACH, SIDE_STAND_FLAT);
  }

  // a treasure we can't get to is dropped for this search; a probe or reposition just re-reads from here
  function dropGoal(h) {
    const b = h.goal;
    if (h.kind === "treasure") h.excluded.add(solver.key(b));
    if (h.kind !== "reposition" && h.kind !== "climb") h.candidates = h.candidates.filter((c) => solver.key(c) !== solver.key(b));
    // re-reading from the same spot can't narrow anything down, so a failed probe reads from somewhere new
    if (h.kind === "probe") return moveTo(h, reposition(), "reposition", 2);
    h.phase = "settle";
  }

  function moveTo(h, b, kind, radius, minFlat) {
    h.goal = b;
    h.kind = kind;
    h.minFlat = minFlat || 0;
    // side steps are per chest; only sideStep() itself passes a minFlat
    if (!h.minFlat) {
      h.sideSteps = 0;
      h.sideTried = new Set();
    }
    h.goalFrom = player.pos();
    h.goAt = Date.now();
    h.goneAt = 0;
    h.goStill = 0;
    h.goLastPos = player.pos();
    releaseControls();
    if (kind === "treasure") learnChestFloor(nearbyChest(b));
    // a walk this hunt already went under the floor: warp / planner only, except the short climbs back
    const p = player.pos();
    const far = flatDist(p, { x: b.x + 0.5, z: b.z + 0.5 }) > HUNT_WARP_MIN || Math.abs(p.y - (b.y + 1)) >= HUNT_WARP_DY;
    const preferWarp = kind === "treasure" && far && !!options.etherwarpHunt && options.etherwarpHunt();
    const noWalk = (h.noWalk && kind !== "climb") || h.walkless === solver.key(b);
    const t0 = Date.now();
    const dropped = h.dropKey === solver.key(b) ? h.dropped : null;
    const top = reachCands(b, radius, kind === "treasure", minFlat, h.minFlat ? h.sideTried : dropped);
    if (!top) return noStand(h, b, kind, radius);
    const warp = preferWarp ? warpReach(top, t0) : null;
    if (warp || noWalk) return startMove(h, b, kind, radius, warp || pickReach(top, null, true, t0));
    // walk prices off the game thread: sync nav.distances waited behind background searches (11-02 freezes)
    const pr = { top, t0, b, kind, radius, done: false, costs: null, status: null };
    h.pricing = pr;
    h.phase = "price";
    pathq.cancel(h, "reach-price");
    pathq.submit({ owner: h, kind: "reach-price", log: tracer.log, maxMs: REACH_PRICE_MS, priority: 1,
      start: () => nav.distancesAsync(supportBlock(), top, REACH_COST_CAP),
      onDone: (status, q) => Object.assign(pr, { done: true, status, costs: status === "found" && q ? Array.from(q.costs() || []) : null }) });
  }

  function noStand(h, b, kind, radius) {
    tracer.log("WARN", `no stand spot within ${radius} of ${fmtB(b)} (${kind})`);
    return dropGoal(h);
  }

  function startMove(h, b, kind, radius, plan) {
    if (!plan) return noStand(h, b, kind, radius);
    const s = plan.stand;
    h.stand = s;
    h.how = plan.how;
    tracer.log("HUNT", `${kind} ${fmtB(b)}: ${plan.how} to ${fmtB(s)}, ${plan.note}, ${flatDist(player.pos(), { x: s.x + 0.5, z: s.z + 0.5 }).toFixed(1)} blocks away`);
    if (plan.how === "walk") {
      const started = walker.walkTo({ x: s.x + 0.5, y: s.y + 1, z: s.z + 0.5 }, { arrivalRange: STAND_ARRIVAL });
      if (!started) {
        tracer.log("WARN", `nav.walkTo ${fmtB(s)} didn't start`);
        return dropGoal(h);
      }
    }
    h.phase = "go";
  }

  // readings still pointing at a spot this search dropped (missed clicks, idle nav): reposition from there wandered
  // off at random until the run gave up, so the spot gets another go with fresh chest counters
  function revivesLeft(h, k, feet) {
    const from = h.revivedFrom[k];
    if (from && Math.hypot(feet.x - from.x, feet.z - from.z) > REVIVE_FRESH_DIST) h.revived[k] = 0;
    return (h.revived[k] || 0) < REVIVE_MAX;
  }

  function reviveDropped(h, feet, d) {
    for (const tol of [0, 1]) {
      const back = solver.matching(run.center, feet, d, new Set(), tol)
        .filter((b) => h.excluded.has(solver.key(b)) && revivesLeft(h, solver.key(b), feet));
      if (!back.length) continue;
      for (const b of back) {
        const k = solver.key(b);
        h.excluded.delete(k);
        h.revived[k] = (h.revived[k] || 0) + 1;
        h.revivedFrom[k] = feet;
      }
      Object.assign(h, { reach: undefined, clicks: 0, totalClicks: 0, stepIns: 0, reapproaches: 0, vanishes: 0, digTries: 0, chestSeenAt: 0, sideSteps: 0 });
      tracer.log("WARN", `reading ${d}m still points at dropped spot(s) ${back.map(fmtB).join(" ")}, trying again (#${h.revived[solver.key(back[0])]})`);
      return back;
    }
    return [];
  }

  // a standable floor block a few blocks off, for a reading from a fresh angle
  function reposition() {
    const p = player.blockPos();
    const a = Math.random() * Math.PI * 2;
    const pt = { x: Math.floor(p.x + Math.cos(a) * REPOSITION), y: Math.floor(p.y) - 1, z: Math.floor(p.z + Math.sin(a) * REPOSITION) };
    return pickStand(pt, 3) || pt;
  }

  // a chest near the treasure that's within click reach of the eye with nothing else in the way
  function openableChest(t, reach) {
    const c = nearbyChest(t);
    if (!c) return null;
    const eye = world.eyePos();
    const aims = chestAims(c, eye).filter((a) => Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z) <= (reach || CHEST_REACH) && clearTo(eye, a, c));
    if (!aims.length) return null;
    const aim = aims[0];
    return { x: c.x, y: c.y, z: c.z, aim, aims, dist: Math.hypot(aim.x - eye.x, aim.y - eye.y, aim.z - eye.z) };
  }

  // its middle, then its top: a gold block beside it hides the middle but not the top (10-21 19:21). the far half of
  // the top clears the block's edge by more than the near half
  function chestAims(c, eye) {
    const flat = Math.max(0.01, Math.hypot(eye.x - c.x - 0.5, eye.z - c.z - 0.5));
    const ux = (eye.x - c.x - 0.5) / flat, uz = (eye.z - c.z - 0.5) / flat;
    return [
      { x: c.x + 0.5, y: c.y + 0.4, z: c.z + 0.5 },
      { x: c.x + 0.5, y: c.y + CHEST_TOP_AIM, z: c.z + 0.5 },
      { x: c.x + 0.5 - ux * 0.3, y: c.y + CHEST_TOP_AIM, z: c.z + 0.5 - uz * 0.3 },
    ];
  }

  // the line and one either side of it: a single line passed a gold block's corner the crosshair then hit (10-21 19:23)
  function clearTo(eye, aim, c) {
    const flat = Math.max(0.01, Math.hypot(aim.x - eye.x, aim.z - eye.z));
    const px = -(aim.z - eye.z) / flat * AIM_MARGIN, pz = (aim.x - eye.x) / flat * AIM_MARGIN;
    return [0, 1, -1].every((k) => !blockedBy(eye, { x: aim.x + px * k, y: aim.y, z: aim.z + pz * k }, c));
  }

  // first solid block on the line before reaching `target`'s block, or null if clear.
  // world.raytraceFrom called a line through a gold block clear, so this samples the line itself
  function blockedBy(from, to, target) {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / LOS_STEP);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      const x = Math.floor(from.x + (to.x - from.x) * k), y = Math.floor(from.y + (to.y - from.y) * k), z = Math.floor(from.z + (to.z - from.z) * k);
      if (x === target.x && y === target.y && z === target.z) return null;
      if (world.isSolid({ x, y, z })) return { x, y, z };
    }
    return null;
  }

  function nearbyChest(t) {
    for (let dx = -2; dx <= 2; dx++) for (let dy = -1; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) {
      if (/chest/.test(world.blockAt(t.x + dx, t.y + dy, t.z + dz))) return { x: t.x + dx, y: t.y + dy, z: t.z + dz };
    }
    return null;
  }

  // close enough to click the box from here, well inside reach (standing, or by jump when the spot is a jump one)
  function inReachHere() {
    if (!run.box || !player.onGround()) return false;
    const r = crystal.reachNow(run.box, { reach: crystal.STOP_REACH, coasting: true });
    return !!r && (!r.jump || run.claimSpot.jump);
  }

  return {
    draw: () => stats.draw(),
    running: () => run !== null,
    hunt: () => (run && run.step === "hunt" && run.h ? run.h : null),
    claimSpot: () => (run && run.claim) || null,

    start() {
      if (run) return;
      tracer.start("mines of divan run");
      const center = getCenter();
      if (!center) return finishEarly("Mines of Divan not found yet: turn on Polinex's structure scanner for it, or get one of its Keepers loaded");
      const det = detector();
      const items = TYPES.filter((t) => findItem(ITEMS[t]).anywhere > 0);
      tracer.log("SETUP", `centre=${JSON.stringify(center)} detectorSlot=${det.hotbar} detectorAnywhere=${det.anywhere} carrying=[${items.join(",")}] `
        + `from ${fmt(player.pos())}`);
      run = {
        step: null, center, travel: null, landings: [], landingIdx: 0, done: {}, remembered: new Set(), allDone: false, allCarried: false, crystalDone: false, treasures: 0, keeperMode: null, claimMode: null, warp: null, warpTarget: null,
        keeper: null, keeperEntity: null, purpose: null, walkingToEntity: false, climb: null, tries: 0, clickedAt: 0, aimedAt: 0, walkAt: 0,
        detectorSlot: det.hotbar, h: null, fetch: null, box: null, claimSpot: null, clicker: null, roofFailed: false, claim: null, lookAt: 0,
        claimedAt: 0, clicks: 0, nextClick: 0, startedAt: Date.now(), returnScanMs: Date.now(), sidebarOff: false,
        floorReading: null, readFloorY: Infinity, badFloorY: -Infinity, groundY: null, groundSince: 0,
      };
      if (handedIn.centre && tracer.jadeUsedAt() > handedIn.at) {
        tracer.log("SETUP", `the jade crystal was claimed or placed since: forgetting the hand-ins (${[...handedIn.types].join(", ")})`);
        forgetHanded();
      }
      if (!ASKED.digOnly && handedIn.centre && flatDist(handedIn.centre, center) <= HANDED_SAME_CENTRE && Date.now() - handedIn.at < HANDED_KEEP_MS && handedIn.types.size) {
        for (const t of handedIn.types) run.done[t] = true;
        run.remembered = new Set(handedIn.types);
        tracer.log("SETUP", `already handed in this lobby: ${[...handedIn.types].join(", ")}`);
      }
      stats.begin();
      const since = script.macroStartedAt ? script.macroStartedAt() : null;
      if (since !== emptySince) {
        emptyStorages.clear();
        emptySince = since;
      }
      if (det.inventory >= 0 && det.hotbar < 0 && !(options && options.fromStorage())) {
        run.detectorMoveNext = "setOff";
        return enter("moveDetector");
      }
      if (options && options.fromStorage() && TYPES.some((t) => !run.done[t] && !items.includes(t))) enter("fetch");
      else setOff();
    },

    abort(reason) {
      if (run) run.noRetry = true;
      finish(false, reason);
    },

    tick() {
      if (!run) return;
      run.stepTicks++;
      if (run.keyTicks > 0 && --run.keyTicks === 0) player.setKey("attack", false);
      if (player.health() < MIN_HEALTH) return finish(false, `health down to ${player.health().toFixed(1)}`);
      learnFloor();
      noticeReturns();
      if (askedToLeave()) return;
      STEPS[run.step]();
    },
  };
};
