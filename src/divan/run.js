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
  // storages found with no tools in them aren't opened again until nuc run is started anew (a resume keeps them)
  const emptyStorages = new Set();
  let emptySince = null;
  let handedIn = { centre: null, types: new Set(), at: 0 };
  // the governor's side of it (one script context): digOnly: dig the next run's tools and stop, no keepers; leave: why to
  // stop between treasures, keeping what's dug; carried(): tools on us
  const ASKED = globalThis.__nucDivan || (globalThis.__nucDivan = { digOnly: false, leave: null, carried: null });
  ASKED.carried = () => TYPES.filter((t) => findItem(ITEMS[t]).anywhere > 0).length;

  // steps it can stop at as they stand; the detector macro is handed back first
  const LEAVE_STEPS = ["travel", "detector", "hunt"];
  // #include run/state.js
  // #include run/stand.js
  // #include run/native.js
  // #include run/keeper.js
  // #include run/steps.js
  // #include run/moves.js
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
