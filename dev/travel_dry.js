// dry run of the shared travel (travel.js + zones, pathq, routemem, terrain) with fake globals on a flat floor that's
// loaded within 96 of the player. usage: node travel_dry.js <module dir> <mode>
// ether: goal 80 out, warped there; far: goal 300 out, legs part way then warps; walkonly: no etherwarp item
// queen: the goblin queen's den on the straight line, the fake planners walk straight through it
// zone: the goal 50 inside a fitted no-warp box; bounds: same with the scanner's bomb zone (bigger) for it
// itgoal: instant transmission (12 a teleport), goal 80 out over open ground, its planner routes it; itblind: the
// planner finds nothing, so one straight IT for the whole trip
// itfail: like itblind but the first IT gives up at once: warped there instead; itzone: zone with IT, never cast inside
// itslowmiss: the IT planner answers no_path only after 3s (goblin den roof 11-17), the walk or warp in hand is taken
// itblindbad: like itblind but every IT gives up; a second trip from the same start (kept routes forgotten) tries none
// bounce: goal 60 out, the warp planner swings out to the side and back (smoothed to one warp)
// itmix: goal 300 out, IT but no walk planner: warp routes with some warps swapped for a few teleports
// slowkept: the first trip walks at a quarter speed (its kept route reads slow); the second plans afresh instead of
// replaying it, and the third replays whichever was faster
// ledgeloop: every walk past x 65 is thrown back to x 57 (a follower falling off a ledge and walking back up to the
// node it missed, 00:46 jungle) until a loop spot is learned there
// offclosing: like replay, but on the second trip the walk drifts out to z 14 while still closing on the goal (the
// follower taking its own line, 00:49 jungle): the kept route is set aside, not forgotten
// landinggone: like fullmana, twice; before the second trip the kept route's first warp landing past x 100 is mined
// to air (00:42 jungle): it lands beside it and keeps the route
// explorelost: like slowkept, but on the second trip no planner finds anything once it looks afresh (precursor 11-17
// 23:47: the fresh look got lost under the robot): it goes back onto the kept route and arrives
// refused: warps cast from x < 40 are refused; replay: the same trip twice in one lobby; replaynear: the second 5 off
// farjoin: like replay, but the second trip starts 20 to the side of the kept route (goblin's nucleus drop, 11-04)
// steepzone: like bounds, the walk inside steps up 6 at once (11-25 temple: kept as a warp cast in the zone)
// pocket: like far, the ground searched from the first leg's end goes nowhere; then the same trip again
// tryway: like bounds, then the same trip told to try a way in at (300, 66) over the kept route, not loaded at first
// entry: walk only switches on halfway (jungle's temple entry line); deadend: no planner finds anything
// maze: like bounds, but every walk into the bomb zone winds 60 to the side first (the temple's maze), the only way in
// doubleback: no etherwarp item; from x < 60, walks to points 60+ out go 40 out, back to 19, then on (a planned route that doubles back)
// turnback: no etherwarp item; the first time we pass x 50 the walker backs off 25 (a pocket that turns us round)
// prefix: like bounds, but every etherwarp route ends with one more warp 12 further in x (into the bomb zone near it)
// winding: no etherwarp route anywhere; every walk 30+ out bends out sideways to ~1.9x the straight line (divan's caves)
// detour: no etherwarp route anywhere; the walk planner sends every walk to the goal round a loop 150 back first
// native: our planners find nothing but polinex's own pathfindTo gets there; bare: nothing loaded ahead to stand on
// mana: goal 300 out from 100 of a 500 bar, a warp costs 80 and regen is 20/s (walking beats warping as it comes); a cast short of mana never lands, the bar lags 0.5s
// tight: goal 80 out from 100 of a 500 bar, regen 20/s: a walk beats warping once the mana's priced in
// short: goal 120 out, mana as in mana but regen 40/s, the etherwarp planner hops 8 blocks at a time
// ahead: bal's scanner point 20 off the goal; between trips the shared copy plans a path there from the start first
// manawait: like mana with regen 40/s, but the walk planner finds nothing
// trap: goal 300 out; the first walk past x 63 drops into a pocket there: no planner finds anything onward from it (only
// back the way we came), polinex's pathfindTo neither, until we've been back out past x 55
// pocketwalks: like trap, but walks onward are found, all 5x the long way round (19:02 goblin's cave pocket)
// castspot: goal 120 out; warp plans walk 5 first, the walk stops 2.6 short of that (against a wall), and the first
// warp only lands cast from within 1 of where it was planned from (19:06/19:11 goblin at x 407.30)
// frozen: past x 40 the player is wedged: no walk moves it at all until a jump is held (19:46 goblin at y 73.88)
// widetrap: like pocketwalks, but the pocket runs 10 back from where it traps us (x 53-71), out once past x 50
// unstandable: like pocketwalks, and every warp plan from the pocket says the start isn't standable (19:06 goblin)
// dive: every walk 30+ out goes down 18 through the caves on the way (the walk planner's route under the nucleus)
// climb: every walk 30+ out goes over a 4 high hump; item uses are counted while walking it. warps only come as
// one-warp shortcuts (like zigzag), so the walks are the climbs and a shortcut cast mid-climb has to get through
// fall: the first walk past x 40 drops the player 30 (polinex's follower cutting a ledge); the floor down there is
// the same flat floor, so planning from the bottom works
// overshoot: no etherwarp item; a walk planned from x 70-90 (the next leg, from where the one before ends) goes 15
// back first, then on to its target (the temple maze: the way on starts back past where we came from)
// jitter: the first walk followed never gets going, the player only shuffles +-1 block where it started (a player's
// log 11-03: a kept route's first walk at the nucleus, 35s)
// deadendagain / deadendmoved: deadend, then a retry trip (see the end)
// shuffle: the same, +-0.2 (11-04 bal and divan at the nucleus); following the walk again gets going
// zigzag: every walk 30+ out zigzags 3 to each side every 6 blocks (~1.4x the straight line); the etherwarp planner
// only answers one-warp questions (etherOnly) within 50, so warps only come from shortcuts on the walks
// zigzag2: walks go up and down 4 every other node (bumpy ground, weighted as a climb the whole way), and a one-warp question always comes back as two warps, the first
// landing on the walk's node nearest two thirds of the way (a shortcut is only that first warp)
// slowplan: like far, but the etherwarp planner answers in 400ms, so we've walked on ~5 by the time a "better" warp
// route planned mid-walk comes back
// offby1: every warp lands one block over and one up from the block it aimed at; miss: the first cast never lands
// ledge: goal 80 out, no walk over 10, and within 12 of the goal only its landing row's z+4 can be warped onto (bal 11-04)
// stallkept: like replay, but a stall spot (2 hits, far from the nucleus) is on the kept route before trip 2: the kept
// route walks through it (11-17 m143BC guardian stairs); SNAG=fall: a fall spot there still drops the kept route
// fallrepeat: four trips in one lobby; every walk that crosses x 40 drops the player 30 there (an edge by the nucleus
// the follower cuts, 11-11 m76BG 31 times): the second fall keeps walks out of it, so later trips go round or warp
// itbusy: goal 80 out by IT; a 1.8s query of ours holds the native side as the first IT starts
// looktime: then again on the kept route's 5th use, kept at KEPT ms, every planner 1s slower
// itlost: goal 80 out by IT, which stops for good after 2 teleports (FELL=1: and falls 20), then again
// spur: like walkonly, then again with a 15 block dead end put into the kept walk (WALL=1: a wall across the short cut)
// itmend: goal 80 out by IT, kept; replayed, after 2 teleports it hangs in the air 1.2s (MEND ticks), still turning, then
// goes on by itself
// itquiet: goal 80 out by IT; after 2 teleports it goes quiet in the air
// nudgefall: like itpit; after the jump toward the landing we drop 20 into a pocket
// nudgedown: like nudgefall, but the drop is the route's next hop going down
// landmiss: three trips to 120 out; warps onto x 75..85 never land
// landfail: one trip to 120 out; etherwarp says it can't land on x 75..85 (11-27 bal pit: 20 casts onto 4 blocks)
// itchainslow: goal 300 out by IT; the whole-trip chain ask takes 3s (cut at 1.5s), nothing else is slow
// badgoal: goal 80 out whose landing the etherwarp planner calls not standable; walks only within 10
// corner: walk only to 80 out; a block at (40, -1) catches the walker's corner at z ~0.1 (11-19 jungle (398, 117, 418))
// wallrepeat: three trips in one lobby; a wall 3 wide at x 40 stops every walk into it (the walk stalls there): the
// second stall keeps walks out of it, so trip 2 and 3 go round
// lateapproach: like approach, but the way in only loads 3s into the trip; its nominal point is known from the start
// exitkept: two trips from a start point with mana in hand and no kept route between them: the first one's first warp,
// cast from where it began, is kept as the way out and the second casts it first
// backwalk: mana in hand; every 50-90 block etherwarp route lands 40 on, walks 9 back, then warps on from there
// nowalkgoal: three trips; no walk ever reaches the goal itself (800ms to say no_path): once two have failed in the
// lobby, the second trip doesn't ask
// badapproach: like approach, but the walk from the way in to the goal is the long way round (m68CN 11-12)
// skipahead: mana in hand; every 50-90 etherwarp route zig-zags like divan's kept route (11-17): warp 20 on and 10 to
// the side, walk 6 on, warp back across, then on; etherwarp.canReach sees 55. SKIP=0: no canReach (the old way)
// SKIP=hole: walk 10, IT down 12 into a hole off to the side, warp back up 10 on; canReach sees 25 (11-17 divan)
// plannedshort: mana in hand; the trip is handed a route planned ahead whose first warp is 6 over (goblin 11-17: off the
// king, who ate both casts); casts onto it are counted
// itbelow: a warp then the warp onto the goal; the IT planner ends 2 below and 2 off the first warp's landing
// itnearown: like itnear, but the IT lands on the warp's own spot, 6 past where the plan ended
// itnear: like itbent, but the IT planner's route stops 6 short of the warp's landing: IT there, then walk the rest
// itclimb: like itopen, but the first warp lands on a platform 5 up, which the IT planner routes: it goes as IT
// itcreep: goal 80 out, the IT planner plans one teleport but transmission moves 6 blocks a step (~24 b/s, 11-18 16:36
// divan): it runs to the goal while it keeps closing instead of being cut off on the planned time
// itwalk: IT, no etherwarp route, goal 80 out with a pillar on the straight line and no IT route onto the goal itself:
// the walk goes as IT to its last node 10 or more from the goal, the rest walked into place
// itopen: IT with no IT planner route, no walk; a pillar closes the straight line, the warp route bends round it: the
// first warp (open, level) goes as instant transmission, the last one onto the goal stays a warp
// itopenmiss: like itopen, but the first IT (the warp kept for it) ends 2 off and 1 below its landing
// itbent: like itopen, but a walk comes first and a pillar closes the warp's own line: the IT planner, asked while
// the walk runs, routes that warp as teleports
// itstill: goal 20 out, no walk, no IT route; transmission finishes at once without moving (bal 11-18 3 short of the
// stand, 23 casts in 3.3s): taken as a failure once, then warped
// itshort: goal 3 out with a walk to it and IT that never moves: walked into place, IT not asked
// farlanding: like ledge, but landings come from nextLanding(): the first 100 out (past range), the second z+4 (divan 11-04)
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const path = require("path");
const dir = process.argv[2], mode = process.argv[3];
let now = 1e6; Date.now = () => now;
const startNow = now;
const FLOOR = 60;
let shortCasts = 0;
const P = { x: 0, y: FLOOR, z: 0 };
const LOADED = 96;
const handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
const emit = (e, ...a) => (handlers[e] || []).forEach((h) => h(...a));
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.script = { store: {}, get(k) { return this.store[k] === undefined ? null : this.store[k]; }, set(k, v) { this.store[k] = v; }, remove(k) { delete this.store[k]; }, log: (m) => logs.push(m) };

const QUEEN = { name: "Goblin Queen", x: 150, y: FLOOR, z: 0 };
const TEMPLE = { name: "Jungle Temple", x: 320, y: FLOOR, z: 0, bounds: [240, 30, -60, 420, 120, 60] };
const FITTED = { name: "the test temple", x0: 250, x1: 400, z0: -50, z1: 50 };
const structs = [{ name: "Mines of Divan", x: -40, y: 70, z: 30 }];
if (mode === "queen") structs.push(QUEEN);
// itden: like itgoal, the goal 6 from a Goblin Queen point on goblin's own trip into the den (11-19: 32% of IT pieces there stalled)
if (mode === "itden") structs.push({ name: "Goblin Queen", x: 86, y: FLOOR, z: 0 });
if (mode === "exitkept") (globalThis.__nucLobby || (globalThis.__nucLobby = {})).coarse = { paths: [], tried: {}, job: null, tripAt: 0, driver: null, nextAt: 0, starts: [{ x: 0, y: FLOOR, z: 0 }] };
if (mode === "ahead") { structs.push({ name: "Bal", x: 300, y: FLOOR, z: 20 }); (globalThis.__nucLobby || (globalThis.__nucLobby = {})).coarse = { paths: [], tried: {}, job: null, tripAt: 0, driver: null, nextAt: 0, starts: [{ x: 0, y: FLOOR, z: 0 }] }; }
if (["bounds", "maze", "prefix", "steepzone", "tryway"].includes(mode)) structs.push(TEMPLE);
// skyblock.mana() is taken as live (polinex counts casts itself); MANA_LAG=1 reads it half a second behind like the bar
if (process.env.BLATANT) globalThis.__nucBlatant = () => true;
global.skyblock = { mana: () => (MANA_MODES.includes(mode) ? { current: process.env.MANA_LAG ? (manaShown.length ? manaShown[Math.max(0, manaShown.length - 10)] : manaNow) : manaNow, max: mode === "tight" || mode === "mana" ? 500 : 1382, overflow: 0, live: true } : null), location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => structs.map((s) => ({ ...s, pos: { x: s.x, y: s.y, z: s.z }, bounds: s.bounds || null })), tablist: () => [],
  scoreboard: () => [mode === "queen" && Math.hypot(P.x - QUEEN.x, P.z - QUEEN.z) <= 35 ? "⏣ Goblin Queen's Den" : "⏣ Goblin Holdout"] };

const bare = mode === "bare";
const loaded = (x, z) => Math.hypot(x - P.x, z - P.z) <= (bare ? 10 : LOADED);
const GONE = new Set();
let spurWall = false;
const solidAt = (x, y, z) => (spurWall && y >= FLOOR && y < FLOOR + 3 && z === 2 && x >= 20 && x < 80) || !GONE.has(`${x},${y},${z}`) && ((mode === "corner" && x === 40 && z === -1 && y >= FLOOR && y < FLOOR + 2) || mode.startsWith("deadend") ? y < FLOOR || (y < FLOOR + 3 && Math.hypot(x - P.x, z - P.z) > 4) : y < FLOOR || (((mode === "itopen" || mode === "itopenmiss") || mode === "itclimb") && x >= 38 && x <= 42 && z >= -3 && z <= 3 && y < FLOOR + 3) || (mode === "itclimb" && x >= 38 && x <= 42 && z >= 13 && z <= 17 && y < FLOOR + 5) || (mode === "itwalk" && x >= 59 && x <= 61 && z >= -2 && z <= 2 && y < FLOOR + 3) || ((mode === "itbent" || mode === "itbelow" || (mode === "itnear" || mode === "itnearown")) && ((x >= 24 && x <= 26 && z >= 6 && z <= 9) || (x >= 59 && x <= 61 && z >= -2 && z <= 2)) && y < FLOOR + 3));
global.world = {
  // slab: the route's second landing (79, 59, 0) is a bottom slab, its top at y 59.5
  blockAt: (x, y, z) => (!loaded(x, z) || (mode === "airland" && x === 39 && y === 59 && z === 0) ? "minecraft:void_air" : mode === "slab" && x === 79 && y === 59 && z === 0 ? "minecraft:jungle_slab" : solidAt(x, y, z) ? "minecraft:stone" : "minecraft:air"),
  blockState: (p) => (!loaded(p.x, p.z) ? null : {}),
  isSolid: (p) => loaded(p.x, p.z) && solidAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)),
  code: (p) => (!loaded(p.x, p.z) ? -1 : solidAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) ? 1 : 0),
  // the recorded world: everything the trip has been near (here: all of it, flat), in memory
  blank: () => ({ rec: false, recording() { return this.rec; }, record() { this.rec = true; }, stopRecording() { this.rec = false; }, clear() {}, chunkCount: () => 49,
    contains: (x, y, z) => y >= 30 && y <= 190,
    window: (x0, y0, z0, sx, sy, sz) => { windows++; const out = new Array(sx * sy * sz); let i = 0; for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) out[i++] = (bare || Math.hypot(x0 + x - P.x, z0 + z - P.z) <= 400) ? (solidAt(x0 + x, y0 + y, z0 + z) ? 1 : 0) : -1; return out; } }),
};
let loopLaps = 0, drifting = false;
let fell = false, shortcutAsks = 0, falls = 0, prevX = 0, wallTicks = 0, backSteps = 0, walkGoalAsks = 0, approachWarps = 0, downTicks = 0;
const lastWalk = [];
let windows = 0, pocket = 0, pocketDone = false, trapped = false, trapDone = false;
const keys = {};
let slowWalk = mode === "slowkept" || mode === "explorelost" || mode === "explorestall", noFresh = false, slowFresh = false;
let frozenNow = false, frozenDone = false, nudged = 0;
let castSpot = null, castLanded = false, stoppedShort = false;
const castSpots = [];
let keysTo = null, motion = { x: 0, z: 0 }, lowestY = Infinity;
const TRAPS = ["trap", "pocketwalks", "unstandable", "widetrap"];
const inTrap = (S) => TRAPS.includes(mode) && trapped && !trapDone && (mode === "widetrap" ? S.x >= 53 && S.x <= 71 : Math.abs(S.x - 65) <= 6);
global.scan = { codes: () => ({ air: 0, solid: 1, unknown: -1 }), isPassable: (c) => c === 0, isSolid: (c) => c === 1 };
const IT_MODES = ["itchaincramp", "itchainmid", "itchain", "itchainfail", "itbelow", "itnear", "itnearown", "itcreep", "itclimb", "itwalk", "itbent", "itopen", "itopenmiss", "itstill", "itshort", "itgoal", "itblind", "itslowmiss", "itblindbad", "itfail", "itzone", "itmix", "itpit", "itfall", "itslow", "itlatestart", "itbusy", "itquiet", "itmend", "itlost", "nudgefall", "nudgedown", "itden", "itchainslow"];
const IT_RANGE = 12;
let itLateAt = 0, itEarlyStops = 0, itStartWait = 0, badGoalAsks = 0, busyQ = null, landMissCasts = 0, chainAsks = 0, landFails = [];
// STUCK=1 (with AGAIN): asked on the replay, IT casts nothing at all
let itStuck = false;
let yawNow = 0, itMend = 0, mendFrom = 0, mendAt = 0;
let itTarget = null, itFailed = false, itCalls = 0, itTeleports = 0, itInZone = 0, itTick = 0, itPlans = 0;
global.transmission = {
  range: () => (IT_MODES.includes(mode) ? IT_RANGE : 0),
  travelTo(x, y, z) { itCalls++; if (mode === "itbusy" && itCalls === 1) { busyQ = query([], 1800); req("./pathq").submit({ owner: "bg", kind: "chainahead", maxMs: 5000, start: () => busyQ, onDone: () => {} }); } if (mode === "itstill" || mode === "itshort") { itTarget = null; return true; } itFailed = ((mode === "itfail" || mode === "itfall" || mode === "itchainfail") && itCalls === 1) || mode === "itblindbad"; if (mode === "itfall" && itCalls === 1) P.y -= 30; itTarget = itFailed ? null : mode === "itnearown" && itCalls === 1 ? { x: x + 6.5, y: y + 1, z: z + 0.5 } : (mode === "itpit" || (mode === "nudgefall" || mode === "nudgedown") || mode === "itopenmiss") && itCalls === 1 ? { x: x + 0.5, y, z: z + 2.5 } : { x: x + 0.5, y: y + 1, z: z + 0.5 }; return true; },
  finished: () => !itTarget,
  failed: () => itFailed,
  stop() { if (itTarget && Math.hypot(itTarget.x - P.x, itTarget.z - P.z) < 0.5) itEarlyStops++; itTarget = null; itLateAt = 0; },
  findPath: () => null,
  findPathAsync(from, target) {
    itPlans++;
    if (mode === "itcreep") return query([{ x: target.x + 0.5, y: FLOOR, z: target.z + 0.5, type: "TELEPORT", yaw: 0, pitch: 0 }], 100, undefined, undefined, true);
    if (mode === "itblind" || mode === "itblindbad" || (mode === "itopen" || mode === "itopenmiss") || mode === "itstill" || mode === "itshort") return query(null, 100);
    if (mode === "itslowmiss") return query(null, 3000);
    // itchainslow: the whole-trip IT chain ask runs past its own 1.5s limit (11-20 m75BV new lobby); the rest is quick
    if (mode === "itchainslow" && target.x >= 299) { chainAsks++; return query(null, 3000); }
    if ((mode === "itbent" || (mode === "itnear" || mode === "itnearown") || mode === "itwalk" || mode === "itclimb") && target.x >= 79) return query(null, 100);
    // itmix/itpit predate whole-trip IT chains (11-18): no chain to the far goal, so they still test the per-hop swaps.
    // itchain/itchainfail are itmix with the chain offered (and its first travelTo giving up)
    if ((mode === "itmix" || mode === "itpit" || (mode === "nudgefall" || mode === "nudgedown")) && target.x >= 299) return query(null, 100);
    // itchainmid: three warps to a goal 120 out; no chain from the start, one from the first landing on
    if (mode === "itchainmid" && target.x >= 119 && (!from || from.x < 5)) return query(null, 100);
    // itchaincramp: the chain to the far goal teleports to x 200, then walks 10 steps (the cramped part), then on
    if (mode === "itchaincramp" && target.x >= 299 && (!from || from.x < 5)) {
      const tp = (x) => ({ x, y: FLOOR, z: 0.5, type: "TELEPORT", yaw: 0, pitch: 0 });
      return query([...[40, 80, 120, 160, 200].map(tp), ...Array.from({ length: 10 }, (_, i) => ({ x: 201 + i, y: FLOOR, z: 0.5, type: "WALK" })), ...[250, 300].map(tp)], 100, undefined, undefined, true);
    }
    if (mode === "itbelow") { if (target.x >= 79) return query(null, 100); const S2 = from || P; return query([{ x: (S2.x + target.x) / 2, y: FLOOR, z: (S2.z + target.z) / 2, type: "TELEPORT", yaw: 0, pitch: 0 }, { x: target.x + 0.5, y: target.y - 1, z: target.z + 2.5, type: "TELEPORT", yaw: 0, pitch: 0 }], 100, undefined, undefined, true); }
    // itnear: the planner's route stops 6 short of the landing in x
    if ((mode === "itnear" || mode === "itnearown")) { const S2 = from || P; return query([{ x: (S2.x + target.x - 6) / 2, y: FLOOR, z: (S2.z + target.z) / 2, type: "TELEPORT", yaw: 0, pitch: 0 }, { x: target.x - 5.5, y: FLOOR, z: target.z + 0.5, type: "TELEPORT", yaw: 0, pitch: 0 }], 100, undefined, undefined, true); }
    const S = from || P, d = Math.hypot(target.x - S.x, target.z - S.z), n = Math.max(1, Math.ceil(d / IT_RANGE));
    const steps = Array.from({ length: n }, (_, i) => ({ x: S.x + (target.x - S.x) * (i + 1) / n, y: i === n - 1 ? target.y + 1 : FLOOR, z: S.z + (target.z - S.z) * (i + 1) / n, type: "TELEPORT", yaw: 0, pitch: 0 }));
    // a walked step between teleports, as polinex plans one where a hop can't reach
    if (steps.length > 1) steps.splice(1, 0, { x: (steps[0].x + steps[1].x) / 2, y: FLOOR, z: (steps[0].z + steps[1].z) / 2, type: "WALK" });
    return query(steps, 100, undefined, undefined, true);
  },
};
let held = 0;
const HOTBAR = [{ id: "ASPECT_OF_THE_END", name: "§9Warped Aspect of the End" }, { id: "DIAMOND_PICKAXE", name: "§aPickaxe" }];
global.packet = { SERVERBOUND_USE_ITEM: "SERVERBOUND_USE_ITEM" };
let sneakReleases = 0;
global.player = { yaw: () => yawNow, pitch: () => 0, pos: () => ({ ...P }), x: () => P.x, y: () => P.y, z: () => P.z, onGround: () => !((mode === "itquiet" || mode === "itmend") && P.y !== FLOOR), etherwarpSlot: () => (["walkonly", "spur", "doubleback", "turnback", "overshoot", "shortnav"].includes(mode) ? -1 : 0), resetWASD() { keysTo = null; }, setKey(k, v) { if (k === "sneak" && keys.sneak && !v) { sneakReleases++; if (process.env.DBG_SNEAK) console.log("SNEAKOFF", now, new Error().stack.split("\n").slice(2,5).join(" | ")); } keys[k] = v; }, setKeysTo(x, y, z, sneak) { keysTo = { x, z, speed: sneak ? 0.065 : 0.22 }; }, motionX: () => motion.x, motionZ: () => motion.z,
  heldItemSlot: () => held, setHeldItemSlot(i) { held = i; return true; }, itemInfo: (i) => HOTBAR[i] || null };
// the warp guard drops item uses sent while not crouched: sneak is what setKey last pressed
player.sneaking = () => !!keys.sneak;
global.rotation = { generalStopRotation() {}, pathFindStopRotation() {}, generalRotateToVec() {} };
let itOn = true, itSwitches = 0;
const IT_SETTING = { getValue: () => itOn, setValue(v) { itOn = v; itSwitches++; } };

// fake planners: straight lines (they ignore every zone, like polinex's), answering 100ms later; one count of how
// many ran at once
let inflight = 0, maxInflight = 0, queries = 0, frozeOnce = false, castBusy = null, bgAsked = false;
// slownative: from when the route is taken the native side is busy with something of its own for SLOW_NATIVE_MS
// (11-19 after /warp nucleus): every query takes 1.6s, and an etherwarpTo cast in that window holds the game thread 2s
const SLOW_NATIVE_MS = 3000;
let slowFreezes = 0, slowFrom = 0;
const nativeSlow = () => mode === "slownative" && slowFrom > 0 && now - slowFrom < SLOW_NATIVE_MS;
let extraMs = 0;
function query(result, delay, costs, err, raw) {
  delay += extraMs;
  // an answer like "not standable" comes back at once however busy it is (15:53 live)
  if (nativeSlow()) delay = result ? Math.max(delay, 1600) : 0;
  // the real walk and etherwarp planners hand every node its support block; transmission steps come without one
  if (Array.isArray(result) && !raw) result = result.map((n) => (n && !n.block ? { ...n, block: { x: Math.floor(n.x), y: Math.floor(n.y - 0.2), z: Math.floor(n.z) } } : n));
  queries++;
  inflight++;
  maxInflight = Math.max(maxInflight, inflight);
  const askedAt = now;
  let state = "pending";
  const settle = () => { if (state === "pending" && now - askedAt >= delay) { state = result ? "found" : "no_path"; inflight--; } };
  return { status() { settle(); return state; }, result: () => result, costs: () => costs || null, error: () => err || null, cancel() { if (state === "pending") inflight--; state = "cancelled"; } };
}
const LEDGE_OK = 4;
// NEARGOAL=1 (ledge): we start 3.5 from the goal and no walk reaches it
const LEDGE_MODES = ["ledge", "farlanding"];
if (process.env.NEARGOAL) P.x = 76.8;
const ledgeMiss = (to) => LEDGE_MODES.includes(mode) && Math.hypot(to.x + 0.5 - goal.x, to.z + 0.5 - goal.z) < 12 && !(Math.floor(to.x) === Math.floor(goal.x) && Math.floor(to.z) === Math.floor(goal.z) + LEDGE_OK);
const walkable = !mode.startsWith("deadend") && !["native", "manawait", "itmix", "itclimb", "itopen", "itopenmiss", "itstill", "itbent", "itnear", "itnearown", "itbelow", "itchain", "itchainfail", "itchainmid", "itchaincramp"].includes(mode);
const start = (from) => (from ? { x: from.x + 0.5, y: from.y + 1, z: from.z + 0.5 } : P);
function line(from, to, step, type) {
  const d = Math.hypot(to.x - from.x, to.z - from.z), n = Math.max(1, Math.ceil(d / step));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: from.x + (to.x - from.x) * i / n, y: i || from.y === undefined ? FLOOR : from.y, z: from.z + (to.z - from.z) * i / n, type: i ? type : "WALK" }));
}
let navPath = null, navIdx = 0, walkCalls = 0, follows = 0, creepTicks = 0;
global.nav = {
  // from: a support block (the next leg, planned from where the current one ends), null = where we stand
  findPathAsync: (from, to) => {
    const S = start(from);
    if (noFresh) return query(null, 100);
    if (slowFresh) return query(null, 2500);
    if (inTrap(S) && to.x > S.x + 1 && mode !== "trap") { const L = Math.hypot(to.x - S.x, to.z - S.z), mid = { x: (S.x + to.x) / 2, z: S.z + L * 2.5 }; return query([...line(S, mid, 3, "WALK"), ...line(mid, to, 3, "WALK").slice(1)], 100); }
    if (inTrap(S) && to.x > S.x + 1) return query(null, 100);
    if (mode === "badgoal" && Math.hypot(to.x - S.x, to.z - S.z) > 10) return query(null, 100);
    // landfail: no walk out from short of the bad landings (the pit under bal's ledge: warps only)
    if (mode === "landfail" && S.x < 75) return query(null, 100);
    if (process.env.NEARGOAL || !walkable || !loaded(to.x, to.z) || Math.hypot(to.x - S.x, to.z - S.z) > (LEDGE_MODES.includes(mode) ? 10 : 110)) return query(null, 100);
    if (mode === "maze" && to.x >= 240 && S.x < 245) { const side = { x: S.x + 10, z: S.z + 60 }; return query([...line(S, side, 3, "WALK"), ...line(side, to, 3, "WALK").slice(1)], 100); }
    if (mode === "steepzone" && to.x >= 250 && S.x < 290) return query(line(S, to, 3, "WALK").map((n, i) => (i && n.x > 262 && n.x < 289 ? { ...n, y: FLOOR + 6 * (289 - n.x) / 27 } : n)), 100);
    if (mode === "doubleback" && to.x - S.x > 60 && S.x < 60) { const past = { x: S.x + 40, z: S.z }, back = { x: S.x + 19, z: S.z + 1 }; return query([...line(S, past, 3, "WALK"), ...line(past, back, 3, "WALK").slice(1), ...line(back, to, 3, "WALK").slice(1)], 100); }
    if (mode === "winding" && Math.hypot(to.x - S.x, to.z - S.z) > 30) { const L = Math.hypot(to.x - S.x, to.z - S.z), mid = { x: (S.x + to.x) / 2, z: (S.z + to.z) / 2 + L * 0.8 }; return query([...line(S, mid, 3, "WALK"), ...line(mid, to, 3, "WALK").slice(1)], 100); }
    if (mode === "dive" && Math.hypot(to.x - S.x, to.z - S.z) > 30) { const pts = line(S, to, 3, "WALK"); return query(pts.map((n, i) => (i && i < pts.length - 1 ? { ...n, y: FLOOR - 18 } : n)), 100); }
    if (mode === "zigzag2" && Math.hypot(to.x - S.x, to.z - S.z) > 30) { const pts = line(S, to, 3, "WALK"); const w = pts.map((n, i) => (i > 2 && i < pts.length - 3 && i % 2 ? { ...n, y: FLOOR + 4 } : n)); lastWalk.push(...w); return query(w, 100); }
    if (mode === "zigzag" && Math.hypot(to.x - S.x, to.z - S.z) > 30) { const pts = line(S, to, 6, "WALK"); return query(pts.map((n, i) => (i && i < pts.length - 1 ? { ...n, z: n.z + (i % 2 ? 3 : -3) } : n)), 100); }
    if (mode === "climb" && Math.hypot(to.x - S.x, to.z - S.z) > 30) { const pts = line(S, to, 3, "WALK"); return query(pts.map((n, i) => (i > 2 && i < pts.length - 3 ? { ...n, y: FLOOR + 4 } : n)), 100); }
    if (mode === "overshoot" && from && S.x > 70 && S.x < 90) { const back = { x: S.x - 15, z: S.z }; return query([...line(S, back, 3, "WALK"), ...line(back, to, 3, "WALK").slice(1)], 100); }
    if (mode === "detour" && to.x > 290) { const back = { x: S.x - 150, z: S.z }; return query([...line(S, back, 3, "WALK"), ...line(back, to, 3, "WALK").slice(1)], 100); }
    // badapproach: from the way in, the only walk to the goal swings 60 out east and back (the long way round)
    if (mode === "badapproach" && Math.hypot(S.x - 300.5, S.z - 62.5) < 10 && Math.hypot(to.x - goal.x, to.z - goal.z) < 2) { const side = { x: S.x + 60, z: S.z }; return query([...line(S, side, 3, "WALK"), ...line(side, to, 3, "WALK").slice(1)], 100); }
    // nowalkgoal: no walk reaches the goal itself (the goblin king's platform), taking 800ms to say so
    if (mode === "nowalkgoal" && Math.hypot(to.x - goal.x, to.z - goal.z) < 2) { walkGoalAsks++; return query(null, 800); }
    // TIDYSLOW (plannedshort): five short warps first, and every walk ask takes 400ms, as the den route's short-warp walks did (11-19 goblin)
    return query(line(S, to, 3, "WALK"), process.env.TIDYSLOW && mode === "plannedshort" ? 400 : 100);
  },
  distancesAsync: (from, ts) => query(walkable ? [] : null, 100, ts.map((t) => (walkable ? Math.hypot(t.x - from.x, t.z - from.z) * 1.3 : -1))),
  followPath(nodes) {
    // polinex: IllegalArgumentException "path node needs its support block"
    if (Array.from(nodes).some((n) => !n.block)) throw new Error("java.lang.IllegalArgumentException: path node needs its support block");
    follows++; navPath = nodes.map((n) => ({ x: n.x, y: n.y, z: n.z })); navIdx = 0; return true; },
  walkTo(t) { walkCalls++; navPath = [{ ...t }]; navIdx = 0; return true; },
  finished: () => !navPath || navIdx >= navPath.length, failed: () => false, stop() { navPath = null; }, awaitingPath: () => false, remainingNodes: () => 0,
};
const MANA_MODES = ["slab", "mana", "manawait", "tight", "short", "fullmana", "landinggone", "airland", "exitkept", "backwalk", "warpback", "skipahead", "plannedshort"];
let manaNow = mode === "slab" || mode === "fullmana" || mode === "landinggone" || mode === "airland" || mode === "exitkept" || mode === "backwalk" || mode === "warpback" || mode === "skipahead" || mode === "plannedshort" ? 1382 : 100, manaBarAt = 0, manaShown = [], starvedCasts = 0, missed = 0;
let warpReq = null, warpCalls = 0, warpsInZone = 0, castInZone = 0, landedFirst = null, warpsAfterEntry = 0, refusals = 0, nativeCalls = 0;
let walkOnlyNow = false;
const inFitted = (p) => p.x >= FITTED.x0 && p.x <= FITTED.x1 && Math.abs(p.z) <= 50;
const inBounds = (p) => p.x >= TEMPLE.bounds[0] && p.x <= TEMPLE.bounds[3] && Math.abs(p.z) <= 60;
const inTempleZone = (p) => (mode === "zone" || mode === "approach" || mode === "lateapproach" || mode === "badapproach" || mode === "itzone" ? inFitted(p) : ["bounds", "maze", "prefix", "steepzone", "tryway"].includes(mode) ? inBounds(p) : false);
let blatantCalls = 0, blatantFail = false, blatantReq = null, blatantReqs = 0;
global.etherwarp = {
  findPathAsync: (from, to, opts) => {
    const S = start(from);
    if (noFresh) return query(null, 100);
    if (slowFresh) return query(null, 2500);
    const d = Math.hypot(to.x + 0.5 - S.x, to.z + 0.5 - S.z);
    if (mode === "zigzag2") { shortcutAsks++; if (!(opts && opts.etherOnly) || d > 50 || !lastWalk.length) return query(null, 100); const g = { x: S.x + (to.x + 0.5 - S.x) * 2 / 3, z: S.z + (to.z + 0.5 - S.z) * 2 / 3 }; const m = lastWalk.reduce((b, n) => (Math.hypot(n.x - g.x, n.z - g.z) < Math.hypot(b.x - g.x, b.z - g.z) ? n : b)); return query([{ ...S, type: "WALK" }, { x: m.x, y: m.y, z: m.z, block: { x: Math.floor(m.x), y: m.y - 1, z: Math.floor(m.z) }, type: "ETHERWARP" }, { x: to.x + 0.5, y: FLOOR, z: to.z + 0.5, block: { x: to.x, y: FLOOR - 1, z: to.z }, type: "ETHERWARP" }], 100); }
    if (mode === "zigzag" || mode === "climb") { shortcutAsks++; return query(opts && opts.etherOnly && d <= 50 ? [{ ...S, type: "WALK" }, { x: to.x + 0.5, y: FLOOR, z: to.z + 0.5, block: { x: to.x, y: FLOOR - 1, z: to.z }, type: "ETHERWARP" }] : null, 100); }
    if (mode === "unstandable" && inTrap(S)) return query(null, 100, null, "Start or goal is not standable in the native grid");
    // badgoal: the goal's own landing is not standable to the planner from anywhere (11-19 divan (756, 86, 332))
    if (mode === "badgoal" && to.x === Math.floor(goal.x) && to.z === Math.floor(goal.z)) { badGoalAsks++; return query(null, 100, null, "Start or goal is not standable in the native grid"); }
    // bounce: the planner's warps swing 30 out to the side and back; asked for warps only it lands one straight
    if (mode === "bounce" && d <= 61) {
      const end = { x: to.x + 0.5, y: FLOOR, z: to.z + 0.5, block: { x: to.x, y: FLOOR - 1, z: to.z }, type: "ETHERWARP" };
      if (opts && opts.etherOnly) return query([{ ...S, type: "WALK" }, end], 100);
      const mid = { x: (S.x + end.x) / 2, y: FLOOR, z: S.z + 30, block: { x: Math.floor((S.x + end.x) / 2), y: FLOOR - 1, z: Math.floor(S.z + 30) }, type: "ETHERWARP" };
      return query([{ ...S, type: "WALK" }, mid, end], 100);
    }
    if (inTrap(S) && to.x > S.x + 1) return query(null, 100);
    // backwalk: every route warps 40 on, walks 9 back, then warps on from there (divan 11-12 at (612, 136, 451))
    if (mode === "backwalk" && !(opts && opts.etherOnly) && d > 50 && d <= 90) {
      const b = (x) => ({ x: Math.floor(x), y: FLOOR - 1, z: 0 });
      const A = S.x + 40, end = { x: to.x + 0.5, z: to.z + 0.5 };
      return query([{ ...S, type: "WALK" }, { x: A + 0.5, y: FLOOR, z: 0.5, block: b(A), type: "ETHERWARP" }, { x: A - 4.5, y: FLOOR, z: 0.5, block: b(A - 5), type: "WALK" }, { x: A - 8.5, y: FLOOR, z: 0.5, block: b(A - 9), type: "WALK" }, { x: end.x, y: FLOOR, z: end.z, block: { x: to.x, y: FLOOR - 1, z: to.z }, type: "ETHERWARP" }], 100);
    }
    // warpback (jungle from the nucleus 11-14): the route warps 35 off to the side, then walks back past where it cast
    // and on to the goal; a straight walk from the cast spot is the quicker way
    if (mode === "warpback" && !(opts && opts.etherOnly) && d > 50 && d <= 90) {
      const L = { x: S.x + 0.5, y: FLOOR, z: S.z + 35.5, block: { x: Math.floor(S.x), y: FLOOR - 1, z: Math.floor(S.z + 35) }, type: "ETHERWARP" };
      const back = { x: S.x + 20, z: S.z };
      const walkBack = line(L, back, 3, "WALK").slice(1), walkOn = line(back, { x: to.x + 0.5, z: to.z + 0.5 }, 3, "WALK").slice(1);
      return query([{ ...S, type: "WALK" }, L, ...walkBack, ...walkOn], 100);
    }
    if (mode === "skipahead" && process.env.SKIP === "hole" && !(opts && opts.etherOnly) && d > 50 && d <= 90) {
      const w = (x, z, y = FLOOR) => ({ x: Math.floor(x) + 0.5, y, z: Math.floor(z) + 0.5, block: { x: Math.floor(x), y: y - 1, z: Math.floor(z) }, type: "ETHERWARP" });
      const walkTo = line(S, { x: S.x + 10, z: S.z }, 2, "WALK"), hole = { ...w(S.x + 15, S.z - 8, FLOOR - 12), type: "IT" };
      return query([...walkTo, hole, w(S.x + 22, S.z), w(S.x + 45, S.z), w(to.x, to.z)], 100);
    }
    if (mode === "skipahead" && !(opts && opts.etherOnly) && d > 50 && d <= 90) {
      const w = (x, z) => ({ x: Math.floor(x) + 0.5, y: FLOOR, z: Math.floor(z) + 0.5, block: { x: Math.floor(x), y: FLOOR - 1, z: Math.floor(z) }, type: "ETHERWARP" });
      const A = w(S.x + 20, S.z + 10), walkOn = line(A, { x: A.x + 6, z: A.z }, 2, "WALK").slice(1), B = w(S.x + 18, S.z - 8), C = w(S.x + 45, S.z);
      return query([{ ...S, type: "WALK" }, A, ...walkOn, B, C, w(to.x, to.z)], 100);
    }
    // itopen: the straight line to the goal is closed by a pillar, the warp route bends round it over open ground
    if (mode === "itclimb" && !(opts && opts.etherOnly) && d <= 90) return query([{ ...S, type: "WALK" }, { x: 40.5, y: FLOOR + 5, z: 15.5, block: { x: 40, y: FLOOR + 4, z: 15 }, type: "ETHERWARP" }, { x: to.x + 0.5, y: FLOOR, z: to.z + 0.5, block: { x: to.x, y: FLOOR - 1, z: to.z }, type: "ETHERWARP" }], 100);
    if ((mode === "itopen" || mode === "itopenmiss") && !(opts && opts.etherOnly) && d <= 90) return query([{ ...S, type: "WALK" }, { x: 40.5, y: FLOOR, z: 15.5, block: { x: 40, y: FLOOR - 1, z: 15 }, type: "ETHERWARP" }, { x: to.x + 0.5, y: FLOOR, z: to.z + 0.5, block: { x: to.x, y: FLOOR - 1, z: to.z }, type: "ETHERWARP" }], 100);
    // itbent: walk 10, then a warp whose straight line a pillar closes (polinex's IT planner routes round it), walk, warp
    if (mode === "itchainmid" && !(opts && opts.etherOnly)) return query([{ ...S, type: "WALK" }, ...[40, 80, 120].map((x) => ({ x: x + 0.5, y: FLOOR, z: 0.5, block: { x, y: FLOOR - 1, z: 0 }, type: "ETHERWARP" }))], 100);
    if (mode === "itbelow" && !(opts && opts.etherOnly) && d <= 90) return query([{ ...S, type: "WALK" }, { x: S.x + 10, y: FLOOR, z: S.z, type: "WALK" }, { x: 40.5, y: FLOOR, z: 15.5, block: { x: 40, y: FLOOR - 1, z: 15 }, type: "ETHERWARP" }, { x: to.x + 0.5, y: FLOOR, z: to.z + 0.5, block: { x: to.x, y: FLOOR - 1, z: to.z }, type: "ETHERWARP" }], 100);
    if ((mode === "itbent" || (mode === "itnear" || mode === "itnearown")) && !(opts && opts.etherOnly) && d <= 90) return query([{ ...S, type: "WALK" }, { x: S.x + 10, y: FLOOR, z: S.z, type: "WALK" }, { x: 40.5, y: FLOOR, z: 15.5, block: { x: 40, y: FLOOR - 1, z: 15 }, type: "ETHERWARP" }, { x: 45.5, y: FLOOR, z: 15.5, type: "WALK" }, { x: to.x + 0.5, y: FLOOR, z: to.z + 0.5, block: { x: to.x, y: FLOOR - 1, z: to.z }, type: "ETHERWARP" }], 100);
    if (ledgeMiss(to)) return query(null, 100);
    if (mode.startsWith("deadend") || mode === "itwalk" || mode === "native" || mode === "detour" || mode === "winding" || d > 90 || !loaded(to.x, to.z)) return query(null, 100);
    const pts = line(S, { x: to.x + 0.5, z: to.z + 0.5 }, mode === "short" ? 8 : 45, "ETHERWARP");
    const nodes = pts.map((n, i) => (i ? { ...n, block: { x: Math.floor(n.x), y: FLOOR - 1, z: Math.floor(n.z) } } : n));
    if (mode === "slowplan") return query(nodes, 400);
    if (mode === "castspot" && !castLanded) {
      const c = { x: S.x + 5, y: FLOOR, z: S.z };
      castSpot = castSpot || c;
      castSpots.push(c);
      const on = line(c, { x: to.x + 0.5, z: to.z + 0.5 }, 45, "ETHERWARP").slice(1).map((n) => ({ ...n, block: { x: Math.floor(n.x), y: FLOOR - 1, z: Math.floor(n.z) } }));
      return query([{ ...S, type: "WALK" }, { ...c, type: "WALK" }, ...on], 100);
    }
    if (mode === "prefix") { const l = nodes[nodes.length - 1]; nodes.push({ x: l.x + 12, y: FLOOR, z: l.z, type: "ETHERWARP", block: { x: Math.floor(l.x + 12), y: FLOOR - 1, z: Math.floor(l.z) } }); }
    return query(nodes, 100);
  },
  etherwarpTo(x, y, z) {
    if (mode === "frozencast" && !frozeOnce) { frozeOnce = true; now += 2100; }
    if (nativeSlow()) { slowFreezes++; now += 2000; }
    if (mode === "busycast" && castBusy === null) castBusy = req("./pathq").busy();
    if (mode === "plannedshort" && x === 6 && z === 0) shortCasts++;
    if (walkOnlyNow) warpsAfterEntry++;
    if (!warpReq || warpReq.k !== `${x},${y},${z}`) {
      warpCalls++;
      warpReq = { k: `${x},${y},${z}`, n: 0 };
      if (inTempleZone(P)) castInZone++;
      if (mode === "refused" && P.x < 40) { refusals++; emit("chatReceive", "§cYou cannot use this item here!"); }
    }
    if (mode === "refused" && P.x < 40) return false;
    if (MANA_MODES.includes(mode) && warpReq.n === 0) { if (manaNow < 80) { starvedCasts++; warpReq.dud = true; } else manaNow -= 80; }
    if (mode === "miss" && warpCalls === 1 && warpReq.n === 0) { missed++; warpReq.dud = true; }
    // landmiss: every warp onto x 75..85 never lands (11-19 m197J divan (712, 108, 431): set back, 4 of 4)
    if (mode === "landmiss" && x >= 75 && x <= 85 && warpReq.n === 0) { landMissCasts++; warpReq.dud = true; }
    if (mode === "landfail" && x >= 75 && x <= 85 && warpReq.n === 0) { landFails.push(`${x},${y},${z}`); warpReq.fail = true; return false; }
    if (warpReq.dud) { warpReq.n++; return false; }
    if (mode === "castspot" && !castLanded) { if (!castSpots.some((c) => Math.hypot(P.x - c.x, P.z - c.z) <= 1)) { warpReq.n++; return false; } castLanded = true; }
    if (++warpReq.n < 4) return false;
    if (mode === "badapproach" && x === 300 && z === 62) approachWarps++;
    if (Math.hypot(x + 0.5 - P.x, z + 0.5 - P.z) > 61) { warpReq.fail = true; return false; }
    if (mode === "offby1") { P.x = x + 1.5; P.y = y + 2; P.z = z + 0.5; warpReq = null; return false; }
    if (mode === "slab" && Math.abs(P.y - Math.floor(P.y) - 0.5) < 0.06) slabCasts++;
    P.x = x + 0.5; P.y = mode === "slab" && x === 79 && z === 0 ? y + 0.5 : y + 1; P.z = z + 0.5; warpReq = null;
    if (inTempleZone(P)) warpsInZone++;
    if (landedFirst === null) landedFirst = P.x;
    return true;
  },
  pathfindTo(x, y, z) { nativeCalls++; if (nativeCalls < 10 || inTrap(P) || LEDGE_MODES.includes(mode)) return false; P.x = x + 0.5; P.y = y + 1; P.z = z + 0.5; return true; },
  // BLATANT_NATIVE=1: polinex's blatant follower gets there in 20 ticks; =fail: it gives up after 10
  // a request routes for 3 calls, then sends a warp (a use packet) every call, up to 40 blocks each, till it's there
  blatantTo(x, y, z, o) {
    blatantCalls++;
    if (process.env.BLATANT_NATIVE === "fail") { if (blatantCalls >= 10) blatantFail = true; return false; }
    // =nosend: polinex never sends a warp for any of it (11-27 bal pit: "sent no warp in ~600ms", 10 chains)
    if (process.env.BLATANT_NATIVE === "nosend") return false;
    const k = `${x},${y},${z}`;
    if (!blatantReq || blatantReq.k !== k) { blatantReq = { k, n: 0 }; blatantReqs++; }
    if (++blatantReq.n <= 3) return false;
    // BLATANT_NATIVE=stall: the first request lands one 50-block warp (past our first landing, onto none of ours),
    // then sits there
    if (process.env.BLATANT_NATIVE === "stall" && blatantReqs === 1) {
      if (blatantReq.n > 4) return false;
      emit("packetSend", { name: packet.SERVERBOUND_USE_ITEM, cancel() {} });
      P.x += 50; P.y = y + 1;
      return false;
    }
    emit("packetSend", { name: packet.SERVERBOUND_USE_ITEM, cancel() {} });
    const tx = x + 0.5, tz = z + 0.5, d = Math.hypot(tx - P.x, tz - P.z);
    P.y = y + 1;
    if (d <= 40) { P.x = tx; P.z = tz; blatantReq = null; return true; }
    P.x += (tx - P.x) / d * 40; P.z += (tz - P.z) / d * 40;
    return false;
  },
  stop() { warpReq = null; blatantFail = false; blatantReq = null; }, failed: () => !!(warpReq && warpReq.fail) || blatantFail, pathfindFailed: () => false, range: () => 57,
};
if (!process.env.BLATANT_NATIVE) delete etherwarp.blatantTo;
let slabCasts = 0;
// slab: from the slab's top nothing is in sight (the eye half a block low), from a full block everything is
if (mode === "slab") etherwarp.canReach = () => Math.abs(P.y - Math.floor(P.y) - 0.5) >= 0.06;
if (mode === "skipahead" && process.env.SKIP !== "0") etherwarp.canReach = (x, y, z) => Math.hypot(x + 0.5 - P.x, z + 0.5 - P.z) <= (process.env.SKIP === "hole" ? 25 : 55);

const cache = {};
function req(p) {
  const name = p.replace(/^\.\//, "").replace(/\.js$/, "");
  if (cache[name]) return cache[name].exports;
  const m = { exports: {}, get: (n) => (n === "Pathfinding Engine" ? { getSetting: (s) => (s === "Instant Transmission" ? IT_SETTING : null) } : null) };
  cache[name] = m;
  new Function("module", "exports", "require", fs.readFileSync(path.join(dir, `${name}.js`), "utf8"))(m, m.exports, req);
  return m.exports;
}
if (mode === "pocket") {
  const terrain = req("./terrain"), real = terrain.search;
  terrain.search = (from, g, avoid, log) => {
    const ledge = { x: 79.5, y: FLOOR, z: 0.5 };
    const cut = from.x < 5 && !avoid(ledge) ? { nodes: Array.from({ length: 28 }, (_, i) => ({ x: i * 79.5 / 27, y: FLOOR, z: 0.5 })), reached: false, expanded: 1800, why: "out of time" } : null;
    if (cut) return { step: () => cut, stop() {}, cancel() {} };
    if (avoid(from) || Math.abs(from.x - 79.5) > 3 || Math.abs(from.z) > 3) return real(from, g, avoid, log);
    const res = { nodes: [{ ...from }, { ...from, x: from.x + 1 }], reached: false, expanded: 257 };
    return { step: () => res, stop() {}, cancel() {} };
  };
}
const createTravel = req("./travel");
if (mode === "hopheight") {
  const route = [{ x: 0, y: FLOOR, z: 0 }, { x: 10, y: FLOOR, z: 0 }];
  console.log(`elevated grapple landing is ${createTravel.offRoute3(route, { x: 5, y: FLOOR + 12, z: 0 }).toFixed(1)} off the old walk`);
  process.exit(0);
}
let goal = mode === "corner" || mode === "badgoal" ? { x: 80.5, y: FLOOR, z: 0.5 } : mode === "itchainmid" ? { x: 120.5, y: FLOOR, z: 0.5 } : mode === "itshort" ? { x: 3.5, y: FLOOR, z: 0.5 } : mode === "itstill" ? { x: 20.5, y: FLOOR, z: 0.5 } : (mode === "itopen" || mode === "itopenmiss") || mode === "itclimb" || mode === "itbelow" || mode === "itbent" || (mode === "itnear" || mode === "itnearown") || mode === "itwalk" ? { x: 80.5, y: FLOOR, z: 0.5 } : mode === "bounce" ? { x: 60.5, y: FLOOR, z: 0.5 } : mode === "tight" || mode === "itgoal" || mode === "itblind" || mode === "itslowmiss" || mode === "itblindbad" || mode === "itfail" || mode === "itfall" || mode === "itslow" || mode === "itlatestart" || mode === "itbusy" || mode === "itquiet" || mode === "itmend" || mode === "itlost" || mode === "itden" || mode === "itcreep" ? { x: 80.5, y: FLOOR, z: 0.5 } : mode === "offby1" || mode === "miss" || mode === "landmiss" || mode === "landfail" || mode === "frozencast" || mode === "busycast" || mode === "slownative" || mode === "castspot" || mode === "short" ? { x: 120.5, y: FLOOR, z: 0.5 } : mode === "ether" || mode === "native" || mode === "shortnav" || LEDGE_MODES.includes(mode) ? { x: 80.5, y: FLOOR, z: 0.5 } : mode === "refused" ? { x: 120.5, y: FLOOR, z: 0.5 } : { x: 300.5, y: FLOOR, z: 0.5 };
const logs = [];
let closestToQueen = Infinity, usesIn = 0, droppedIn = 0, usesOut = 0, droppedOut = 0, heldTeleportInside = 0, itOffNearZone = 0;
let landingIdx = 0;
const FAR_LANDINGS = [{ x: 80, y: FLOOR - 1, z: 60 }, { x: 80, y: FLOOR - 1, z: 4 }];
let tripAt = now;
let tryingWay = false;
const WAY = { x: 300, y: FLOOR - 1, z: 66 };
function trip(label) {
  tripAt = now;
  // DEADEDGE: a dead end (backed out of before) sits on the edge spot the zone trip would aim for
  if (process.env.DEADEDGE && !globalThis.__deadEdgeSeeded) {
    globalThis.__deadEdgeSeeded = true;
    globalThis.__nucLobby.zones.dead.push({ x: 247.5, y: 60, z: 0.5 });
  }
  const t = createTravel({
    log: (k, m) => logs.push(`${((now - 1e6) / 1000).toFixed(2)}s ${k} ${m}`),
    walk: goal, walkRange: 3,
    allowQueenDen: mode === "itden" ? true : undefined,
    slowExplore: process.env.SLOWEXPLORE === "0" ? false : undefined,
    planned: mode === "plannedshort" ? [{ x: P.x, y: FLOOR, z: P.z, type: "WALK" }, ...(process.env.TIDYSLOW ? [6, 12, 18, 24, 30, 75, 120, 165, 210, 255, 300] : [6, 50, 95, 140, 185, 230, 275, 300]).map((x) => ({ x: x + 0.5, y: FLOOR, z: 0.5, block: { x, y: FLOOR - 1, z: 0 }, type: "ETHERWARP" }))] : null,
    landing: () => (mode === "farlanding" ? FAR_LANDINGS[landingIdx] : { x: Math.floor(goal.x), y: FLOOR - 1, z: Math.floor(goal.z) }),
    nextLanding: mode === "farlanding" ? () => { if (++landingIdx < FAR_LANDINGS.length) return true; landingIdx = 0; return false; } : undefined,
    landings: mode === "ledge" || mode === "shortnav" ? () => [1, -1, 2, -2, 3, -3, 4, -4, 5, -5].map((o) => ({ x: Math.floor(goal.x), y: FLOOR - 1, z: Math.floor(goal.z) + o })) : undefined,
    distance: () => Math.hypot(P.x - goal.x, P.z - goal.z),
    arrived: () => Math.hypot(P.x - goal.x, P.z - goal.z) <= (mode === "shortnav" ? 1.2 : 3),
    noEtherwarp: mode === "entry" ? () => walkOnlyNow : mode === "corner" || mode === "cornerold" ? () => true : undefined,
    noWarpZone: ["zone", "approach", "lateapproach", "badapproach", "bounds", "maze", "prefix", "steepzone", "tryway", "itzone"].includes(mode) ? FITTED : undefined,
    // PROVEN=1: the module has walked in from this way quickly before (jungle's kept ways in): never banned
    approach: mode === "tryway" ? () => (tryingWay && loaded(WAY.x, WAY.z) ? { ...WAY, proven: true } : null) : mode === "approach" || mode === "badapproach" ? () => ({ x: Math.floor(goal.x), y: FLOOR - 1, z: 62, proven: !!process.env.PROVEN }) : mode === "lateapproach" ? () => (now - tripAt > 3000 ? { x: Math.floor(goal.x), y: FLOOR - 1, z: 62 } : null) : undefined,
    tryWay: mode === "tryway" ? () => (label === "tryway" ? null : (tryingWay = { ms: Number(process.env.WAYMS || 2000) })) : undefined,
    approachPoint: mode === "tryway" ? () => (tryingWay ? WAY : null) : mode === "lateapproach" ? () => ({ x: Math.floor(goal.x), y: FLOOR - 1, z: 62 }) : undefined,
  });
  t.begin();
  let res = "moving";
  for (let i = 0; i < 20 * 90 && res === "moving"; i++) {
    now += 50;
    if (mode === "turnback" && !pocketDone && P.x >= 50) pocket = pocket || 42;
    if (mode === "slownative" && !slowFrom && logs.some((l) => / ROUTE switching to the goal/.test(l))) { slowFrom = now; req("./pathq").submit({ owner: "bg", kind: "den", maxMs: 5000, start: () => query([], 100), onDone: () => {} }); }
    if (mode === "busycast" && !bgAsked && logs.some((l) => / ROUTE switching to the goal/.test(l))) { bgAsked = true; req("./pathq").submit({ owner: "bg", kind: "den", maxMs: 5000, start: () => query([], 700), onDone: () => {} }); }
    const jit = (mode === "jitter" || mode === "shuffle") && follows === 1 && navPath;
    if (jit) P.x = (i % 16 < 8 ? 1 : -1) * (mode === "shuffle" ? 0.2 : 0.9);
    if (mode === "fall" && !fell && navPath && P.x >= 40) { fell = true; P.y = FLOOR - 30; }
    // nudgefall: like itpit, and the jump toward the landing drops us 20 into a pocket (11-19 22:03 bal)
    if (mode === "nudgefall" && !fell && logs.some((l) => / nudge done/.test(l))) { fell = true; P.y = FLOOR - 20; }
    // nudgedown: the hop cast after the jump takes us 20 down on purpose (11-24 m119BR goblin)
    if (mode === "nudgedown" && !fell) { const n = logs.findIndex((l) => / nudge done/.test(l)); if (n >= 0 && logs.slice(n).some((l) => / ROUTE (instant transmission (onto|instead)|warp onto)/.test(l)) && ++downTicks > 6) { fell = true; P.y = FLOOR - 20; } }
    if (mode === "fallrepeat" && navPath && P.y === FLOOR && prevX < 39.5 && P.x >= 39.5 && Math.abs(P.z) < 1.5) { falls++; P.y = FLOOR - 30; }
    if (mode === "backwalk" && navPath && P.x < prevX - 0.3) backSteps++;
    if (mode === "wallrepeat" && P.y === FLOOR && prevX <= 39.5 && P.x > 39.5 && Math.abs(P.z) < 1.5) { P.x = 39.5; wallTicks++; }
    // corner: the walk line runs 0.07-0.2 off a block at (40, -1): the 0.6-wide player catches its corner and stands pinned
    if (mode === "corner" && P.y === FLOOR && prevX <= 39.7 && P.x > 39.7 && P.x < 41.3 && P.z < 0.3) { P.x = 39.7; wallTicks++; }
    if (drifting && navPath && P.x > 60 && P.x < 140) { P.z = 14; P.x += 0.3; }
    if (mode === "ledgeloop" && navPath && P.x >= 65 && P.x < 70 && !globalThis.__nucLobby.zones.snags.some((k) => k.on && /loop/.test(k.why))) { P.x = 57; loopLaps++; }
    prevX = P.x;
    if (mode === "castspot" && castSpot && !stoppedShort && navPath && Math.hypot(P.x - castSpot.x, P.z - castSpot.z) <= 2.6 && navPath[navPath.length - 1].x === castSpot.x) { stoppedShort = true; navPath = null; }
    if (mode === "frozen" && !frozenDone && !frozenNow && P.x >= 40) frozenNow = true;
    if (frozenNow && keys.jump) { frozenNow = false; frozenDone = true; nudged++; P.x -= 1; }
    if (TRAPS.includes(mode) && !trapped && P.x >= 63) { trapped = true; navPath = null; }
    if (trapped && !trapDone && P.x < (mode === "widetrap" ? 50 : 55)) trapDone = true;
    if (pocket > 0) { P.x -= 0.6; if (--pocket === 0) pocketDone = true; }
    else if (!jit && !frozenNow && navPath && navIdx < navPath.length) {
      let step = slowWalk ? 0.15 : 0.6;
      while (step > 0 && navIdx < navPath.length) {
        const n = navPath[navIdx], d = Math.hypot(n.x - P.x, n.z - P.z);
        // polinex's walker calls the last node reached ~1.4 out (bal 11-06)
        if (mode === "shortnav" && navIdx === navPath.length - 1 && d <= 1.4) { navIdx++; break; }
        if (d <= step) { P.x = n.x; P.z = n.z; P.y = n.y; step -= d; navIdx++; } else { P.x += (n.x - P.x) / d * step; P.z += (n.z - P.z) / d * step; step = 0; }
      }
    }
    lowestY = Math.min(lowestY, P.y);
    // itlatestart: polinex's first piece teleports only after 1.2s (planning + turning, 11-19 p95 0.84s, tail past 1s)
    // itbusy: a query of ours (1.8s) holds the native side as the first IT starts; polinex routes it once that's done
    const itStartHeld = (mode === "itlatestart" && itCalls === 1 && ++itStartWait < 24) || (mode === "itbusy" && itCalls === 1 && !!busyQ && busyQ.status() === "pending");
    // itquiet: polinex stops casting in the air after the second teleport of the first ask, and we fall
    const quiet = mode === "itquiet" && itCalls === 1 && itTeleports >= 2;
    const mending = mode === "itmend" && mendFrom && itCalls === mendFrom && itTeleports === mendAt && ++itMend < Number(process.env.MEND || 24);
    if (mending) yawNow += 2;
    if (quiet || mending) P.y -= 0.6;
    const lostIt = mode === "itlost" && itCalls === 1 && itTeleports >= 2;
    if (lostIt && process.env.FELL && P.y > FLOOR - 20) P.y -= 1;
    if (itTarget && !itStuck && !quiet && !mending && !lostIt && !itStartHeld && !(mode === "itslow" && itCalls === 1) && ++itTick % 5 === 0) {
      const d = Math.hypot(itTarget.x - P.x, itTarget.z - P.z), st = Math.min(d, mode === "itcreep" ? 6 : IT_RANGE);
      if (d > 1e-6) { P.x += (itTarget.x - P.x) / d * st; P.z += (itTarget.z - P.z) / d * st; P.y = itTarget.y; itTeleports++; if (inTempleZone(P)) itInZone++; }
      // ITLATE: polinex calls it finished 10 ticks after landing
      if (Math.hypot(itTarget.x - P.x, itTarget.z - P.z) < 0.5) {
        if (!process.env.ITLATE) itTarget = null;
        else if (!itLateAt) itLateAt = itTick;
        else if (itTick - itLateAt >= 10) { itTarget = null; itLateAt = 0; }
      }
    }
    if (mode === "entry" && P.x >= 150) walkOnlyNow = true;
    // setKeysTo walks straight at the point (sneaking or not); motion is the last tick's step
    motion = { x: 0, z: 0 };
    if (keysTo) { const d = Math.hypot(keysTo.x - P.x, keysTo.z - P.z), st = Math.min(d, keysTo.speed); if (d > 1e-6) { motion = { x: (keysTo.x - P.x) / d * st, z: (keysTo.z - P.z) / d * st }; P.x += motion.x; P.z += motion.z; } }
    if (mode === "slab" && P.y >= FLOOR - 0.5 && P.y <= FLOOR) P.y = Math.floor(P.x) === 79 && Math.floor(P.z) === 0 ? FLOOR - 0.5 : FLOOR;
    if (mode === "shortnav" && keys.forward && keys.sneak) { creepTicks++; const d = Math.hypot(goal.x - P.x, goal.z - P.z); if (d > 0.07) { P.x += (goal.x - P.x) / d * 0.065; P.z += (goal.z - P.z) / d * 0.065; } }
    if (MANA_MODES.includes(mode)) {
      if (i % 20 === 0) manaNow = Math.min(1382, manaNow + (mode === "mana" || mode === "tight" ? 20 : 40));
      // the bar shows what mana was half a second ago
      manaShown.push(manaNow);
      if (now - manaBarAt >= 500) { manaBarAt = now; emit("actionBar", `§c2,784/2,784     §a787     §b${manaShown[Math.max(0, manaShown.length - 10)]}/${mode === "tight" || mode === "mana" ? "500" : "1,382"} 18     118/118`); }
    }
    res = t.tick();
    if (i % 10 === 0) {
      let dropped = false;
      emit("packetSend", { name: packet.SERVERBOUND_USE_ITEM, cancel() { dropped = true; } });
      if (inTempleZone(P)) { usesIn++; droppedIn += dropped; if (held === 0) heldTeleportInside++; if (itOn) itOffNearZone++; } else { usesOut++; droppedOut += dropped; }
    }
    closestToQueen = Math.min(closestToQueen, Math.hypot(P.x - QUEEN.x, P.z - QUEEN.z));
  }
  t.stop();
  // the game ticks on with no trip running: pathq's idle hook pumps the queued studies (on() is a no-op here)
  for (let k = 0; k < 200 && process.env.IDLE_AFTER; k++) { now += 50; req("./pathq").pump(false); }
  console.log(logs.filter((l) => !/ NAV /.test(l)).map((l) => l.slice(0, 220)).join("\n"));
  logs.length = 0;
  console.log(`==> ${label}: ${res} at x=${P.x.toFixed(1)} after ${((now - 1e6) / 1000).toFixed(1)}s, queries ${queries}, most at once ${maxInflight}, warps ${warpCalls}, follows ${follows}`);
  return res;
}
const startAt = now;
if (mode === "badapproach") {
  trip("badapproach");
  P.x = 0; P.y = FLOOR; P.z = 0;
  globalThis.__nucLobby.routes.routes.length = 0;
  approachWarps = 0;
  now += 5000;
  trip("badapproach again");
  console.log(`warps onto the way in, second trip: ${approachWarps}`);
  process.exit(0);
}
if (mode === "nowalkgoal") {
  for (const name of ["king 1", "king 2", "king 3"]) {
    P.x = 0; P.y = FLOOR; P.z = 0;
    const before = walkGoalAsks;
    globalThis.__nucLobby.routes.routes.length = 0;
    now += 5000;
    trip(name);
    console.log(`${name}: ${walkGoalAsks - before} walk(s) asked to the goal`);
  }
  process.exit(0);
}
if (mode === "exitkept") {
  for (const name of ["exit 1", "exit 2"]) {
    P.x = 0; P.y = FLOOR; P.z = 0;
    // no kept route to replay, as after a trip that used instant transmission
    globalThis.__nucLobby.routes.routes.length = 0;
    now += 5000;
    trip(name);
  }
  process.exit(0);
}
if (mode === "landfail") {
  P.x = 0; P.y = FLOOR; P.z = 0;
  trip("landfail");
  const twice = landFails.filter((k, i) => landFails.indexOf(k) !== i).length;
  console.log(`landfail: ${landFails.length} cast(s) etherwarp couldn't land, ${twice} onto a block it already couldn't`);
  process.exit(0);
}
if (mode === "landmiss") {
  for (const name of ["landmiss 1", "landmiss 2", "landmiss 3"]) {
    P.x = 0; P.y = FLOOR; P.z = 0;
    const before = landMissCasts;
    now += 5000;
    trip(name);
    console.log(`${name}: ${landMissCasts - before} cast(s) onto the landing that never lands`);
  }
  process.exit(0);
}
if (mode === "badgoal") {
  for (const [name, z] of [["badgoal 1", 0], ["badgoal 2", 20], ["badgoal 3", -20]]) {
    P.x = 0; P.y = FLOOR; P.z = z;
    globalThis.__nucLobby.routes.routes.length = 0;
    now += 5000;
    trip(name);
  }
  console.log(`goal landing asked ${badGoalAsks}x`);
  process.exit(0);
}
if (mode === "wallrepeat") {
  for (const name of ["wall 1", "wall 2", "wall 3"]) {
    P.x = 0; P.y = FLOOR; P.z = 0; prevX = 0;
    const before = wallTicks;
    now += 5000;
    trip(name);
    console.log(`${name}: ${((wallTicks - before) / 20).toFixed(1)}s against the wall`);
  }
  process.exit(0);
}
if (mode === "fallrepeat") {
  for (const name of ["fall 1", "fall 2", "fall 3", "fall 4"]) {
    P.x = 0; P.y = FLOOR; P.z = 0; prevX = 0;
    const before = falls;
    now += 5000;
    trip(name);
    console.log(`${name}: fell ${falls - before}x`);
  }
  console.log(`falls over four trips: ${falls}`);
  process.exit(0);
}
if (mode === "ahead") {
  global.script.log = (m) => logs.push(`ahead ${m}`);
  for (let i = 0; i < 4000 && !globalThis.__nucLobby.coarse.paths.some((c) => c.goal.x > 200); i++) { now += 50; emit("tick"); }
  console.log(logs.join("\n"));
  logs.length = 0;
  now = startAt;
}
trip(mode);
if (mode === "ledgeloop") console.log(`laps thrown back: ${loopLaps}`);
if (mode === "landinggone") {
  const r = globalThis.__nucLobby.routes.routes[0];
  const n = r && r.nodes.find((q) => q.type === "ETHERWARP" && q.x > 100);
  if (n) { const b = n.block || { x: Math.floor(n.x), y: Math.floor(n.y) - 1, z: Math.floor(n.z) }; const sb = solidAt(b.x, b.y, b.z) ? b : { x: b.x, y: b.y - 1, z: b.z }; GONE.add(`${sb.x},${sb.y},${sb.z}`); GONE.add(`${sb.x},${sb.y - 1},${sb.z}`); console.log(`mined the landing at (${sb.x}, ${sb.y}, ${sb.z})`); }
  P.x = 0; P.y = FLOOR; P.z = 0;
  now += 5000;
  trip("landinggone again");
}
// explorestall: like explorelost, but the fresh look's planners each take 2.5s to say nothing (11-19 22:00 bal stood
// planning 10s at 142 of 183 out): the look is given up while it plans, not once a round ends
if (mode === "explorestall") {
  slowWalk = false; slowFresh = true;
  P.x = 0; P.y = FLOOR; P.z = 0;
  now += 5000;
  const before = now;
  trip("explorestall again");
  console.log(`second trip took ${((now - before) / 1000).toFixed(1)}s`);
}
if (mode === "explorelost") {
  slowWalk = false; noFresh = true;
  P.x = 0; P.y = FLOOR; P.z = 0;
  now += 5000;
  const before = now;
  trip("explorelost again");
  console.log(`second trip took ${((now - before) / 1000).toFixed(1)}s`);
}
if (mode === "slowkept") {
  slowWalk = false;
  for (const name of ["slowkept again", "slowkept third"]) {
    P.x = 0; P.y = FLOOR; P.z = 0;
    now += 5000;
    trip(name);
  }
}
// deadendagain: stalled, then a retry from the same spot (no way out); deadendmoved: the retry starts 30 closer
if (mode === "deadendagain" || mode === "deadendmoved") {
  if (mode === "deadendmoved") P.x += 30;
  now += 5000;
  trip("retry");
  P.x = 0;
  goal = { ...goal, z: goal.z + 40 };
  now += 5000;
  trip("other goal");
}
// itblind with AGAIN=1: the trip kept with its IT leg is replayed by asking transmission for that landing again
if (mode === "itblind" && process.env.AGAIN) {
  P.x = 0; P.y = FLOOR; P.z = 0;
  queries = 0; warpCalls = 0; follows = 0;
  now += 5000;
  itStuck = !!process.env.STUCK;
  const asked = itCalls;
  trip("itblind again");
  if (itStuck) console.log(`stuck IT asked ${itCalls - asked}x`);
}
if (mode === "itblindbad") {
  P.x = 0; P.y = FLOOR; P.z = 0;
  req("./routemem").clearLobby();
  now += 20000;
  trip("itblindbad again");
}
// seedlook: a quick kept route on its 2nd use is looked past once with the search kept off its landings (11-25)
if (mode === "seedlook") {
  globalThis.__nucLobby.routes.routes[0].uses = Number(process.env.USES || 1);
  globalThis.__nucLobby.routes.routes[0].ms = Number(process.env.KEPT || 15800);
  // CHAIN: the kept way is one long IT chain, a single landing between its ends (23:48 bal)
  if (process.env.CHAIN) {
    const n = (x, type) => ({ x: x + 0.5, y: FLOOR, z: 0.5, block: { x, y: FLOOR - 1, z: 0 }, type });
    globalThis.__nucLobby.routes.routes[0].nodes = [n(0, "WALK"), n(150, "IT"), n(298, "IT")];
  }
  // ZIG: the kept way swings 30 either side of the straight line, ~1.6x its length
  if (process.env.ZIG) {
    const w = (x, z) => ({ x: x + 0.5, y: FLOOR, z: z + 0.5, block: { x, y: FLOOR - 1, z }, type: "WALK" });
    globalThis.__nucLobby.routes.routes[0].nodes = [0, 25, 50, 75, 100, 125, 150, 175, 200, 225, 250, 275, 300].map((x, i) => w(x, i % 2 ? (i % 4 === 1 ? 30 : -30) : 0));
  }
  P.x = 0; P.y = FLOOR; P.z = 0;
  now += 5000;
  trip("seedlook again");
}
if (mode === "looktime") {
  globalThis.__nucLobby.routes.routes[0].uses = 4;
  globalThis.__nucLobby.routes.routes[0].ms = Number(process.env.KEPT || 26000);
  P.x = 0; P.y = FLOOR; P.z = 0;
  now += 5000;
  extraMs = 1000;
  trip("looktime again");
}
if (mode === "itlost") {
  P.x = 0; P.y = FLOOR; P.z = 0;
  now += 20000;
  trip("itlost again");
}
if (mode === "itmend") {
  P.x = 0; P.y = FLOOR; P.z = 0;
  now += 5000;
  mendFrom = itCalls + 1; mendAt = itTeleports + 2;
  trip("itmend again");
}
if (mode === "spur") {
  const r = globalThis.__nucLobby.routes.routes[0], w = (x, z) => ({ x: x + 0.5, y: FLOOR, z: z + 0.5, block: { x, y: FLOOR - 1, z }, type: "WALK" });
  r.nodes = [w(0, 0), w(20, 0), w(40, 0), w(60, 0), w(44, 4), w(44, 10), ...[64, 84, 104, 124, 144, 164, 184, 204, 224, 244, 264, 284, 297].map((x) => w(x, 4))];
  r.ms = 1000;
  P.x = 0; P.y = FLOOR; P.z = 0;
  now += 5000;
  spurWall = !!process.env.WALL;
  trip("spur again");
}
if (mode === "slab" || mode === "pocket" || mode === "steepzone" || mode === "tryway" || mode === "replay" || mode === "midwalk" || mode === "replaynear" || mode === "farjoin" || mode === "stallkept" || mode === "offclosing") {
  // back to the start, same lobby (replaynear: bal's stand moved 5)
  P.x = 0; P.y = FLOOR; P.z = mode === "farjoin" ? -20 : 0;
  if (mode === "replaynear") goal = { ...goal, z: goal.z + 5 };
  // midwalk: the kept route walks 20 between two warps (kept before blatant routes were warps only, 11-26 divan)
  if (mode === "midwalk") {
    const n = (x, type) => ({ x: x + 0.5, y: FLOOR, z: 0.5, block: { x, y: FLOOR - 1, z: 0 }, type });
    globalThis.__nucLobby.routes.routes[0].nodes = [n(0, "WALK"), n(40, "ETHERWARP"), n(80, "ETHERWARP"), n(90, "WALK"), n(100, "WALK"), n(150, "ETHERWARP"), n(200, "ETHERWARP"), n(250, "ETHERWARP"), n(300, "ETHERWARP")];
  }
  // slab: the kept route as it was before the fix, its landing on the slab's top
  if (mode === "slab") {
    console.log(`slab: first trip kept landings ${globalThis.__nucLobby.routes.routes[0].nodes.filter((n) => n.type === "ETHERWARP").map((n) => n.block.x).join(" ")}`);
    for (const n of globalThis.__nucLobby.routes.routes[0].nodes) if (n.type === "ETHERWARP" && n.block.x === 80) Object.assign(n, { x: 79.5, y: FLOOR - 0.5, z: 0.5, block: { x: 79, y: FLOOR - 1, z: 0 } });
  }
  // stallkept: a spot walks stalled at twice now sits on the kept route (SNAG=fall: fell off there instead)
  if (mode === "stallkept") globalThis.__nucLobby.zones.snags.push({ x: 150.5, y: FLOOR, z: 0.5, hits: 2, on: true, why: process.env.SNAG === "fall" ? "fell off at" : "stalled at" });
  queries = 0; warpCalls = 0; follows = 0;
  now += 5000;
  const before = now;
  drifting = mode === "offclosing";
  trip("replay again");
  console.log(`second trip took ${((now - before) / 1000).toFixed(1)}s`);
}
if (["zone", "approach", "bounds", "maze", "prefix", "steepzone", "tryway", "itzone"].includes(mode)) console.log(`first warp landed at x=${landedFirst}, landings inside: ${warpsInZone}, casts inside: ${castInZone}, uses dropped inside ${droppedIn}/${usesIn} outside ${droppedOut}/${usesOut}, teleport item held inside: ${heldTeleportInside}, instant transmission on inside: ${itOffNearZone}, on at the end: ${itOn}, switches: ${itSwitches}`);
if (mode === "zigzag") console.log(`etherwarp questions: ${shortcutAsks}`);
if (IT_MODES.includes(mode)) console.log(`instant transmission: ${itPlans} planned, ${itCalls} travelTo, ${itTeleports} teleports, ${itInZone} landed in the zone; etherwarp casts ${warpCalls}`);
if (mode === "badgoal") console.log(`goal landing asked ${badGoalAsks}x`);
if (mode === "badapproach") console.log(`warps onto the way in: ${approachWarps}`);
if (mode === "backwalk") console.log(`ticks walking back west: ${backSteps}`);
if (mode === "plannedshort") console.log(`casts onto the 6 over warp: ${shortCasts}`);
if (mode === "dive") console.log(`lowest feet y: ${lowestY}`);
if (mode === "climb") console.log(`item uses dropped while walking: ${droppedOut}/${usesOut}`);
if (mode === "queen") console.log(`closest to the queen: ${closestToQueen.toFixed(1)}`);
if (mode === "entry") console.log(`warp calls after the entry line: ${warpsAfterEntry}`);
if (mode === "refused") console.log(`refusals: ${refusals}`);
if (MANA_MODES.includes(mode)) console.log(`casts short of mana: ${starvedCasts}`);
if (mode === "miss") console.log(`casts that never landed: ${missed}`);
if (process.env.ITLATE) console.log(`IT pieces stopped on their target before polinex finished: ${itEarlyStops}`);
if (mode === "slownative") console.log(`slow native: ${slowFreezes} cast(s) inside the slow spell`);
if (mode === "busycast") console.log(`planner at the first cast: ${castBusy || "free"}, background asked: ${bgAsked}`);
if (mode === "native") console.log(`pathfindTo calls: ${nativeCalls}`);
if (mode === "slab") { const R = ((globalThis.__nucLobby || {}).routes || { routes: [] }).routes || []; const nodes = R.flatMap((r) => r.nodes || []); console.log(`slab: ${slabCasts} cast(s) from the slab's top; kept landings ${nodes.filter((n) => n.type === "ETHERWARP" && n.block).map((n) => n.block.x).join(" ")}`); }
console.log(`sneak releases: ${sneakReleases}`);
if (mode === "bare") console.log(`nav.walkTo calls: ${walkCalls}`);
console.log(`terrain windows read: ${windows}, total ${((now - startAt) / 1000).toFixed(1)}s`);
