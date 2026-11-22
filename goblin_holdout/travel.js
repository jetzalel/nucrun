// shared nuc run travel (identical copy in each nuc run module that travels; edit every copy together).
// plan, check, then run it ourselves: every route comes from polinex's background planners (or a replay of a leg
// that arrived earlier this lobby), is checked against the zones (zones.js) before anything moves, and is run one
// piece at a time: walks with nav.followPath, each warp with etherwarp.etherwarpTo. nothing plans on the game thread

const zones = require("./zones");
const pathq = require("./pathq");
const routemem = require("./routemem");
const terrain = require("./terrain");

// the lobby's server id: polinex's skyblock.lobby().serverId, or (11-22: it read null all session, so no route was ever
// kept) the scoreboard's date line "11/22/26 m74CV". one reader for every shared file, the scoreboard read at most every 0.5s
const serverId = globalThis.__nucServerId || (globalThis.__nucServerId = (() => {
  let at = 0, id = null;
  return () => {
    try {
      const l = skyblock.lobby && skyblock.lobby();
      if (l && l.serverId) return l.serverId;
    } catch (e) { /* no lobby api */ }
    if (Date.now() - at < 500) return id;
    at = Date.now();
    id = null;
    try {
      for (const line of (skyblock.scoreboard && skyblock.scoreboard()) || []) {
        const m = /\d\d\/\d\d\/\d\d\s+([A-Za-z]+\d+[A-Za-z0-9]*)/.exec(String(line).replace(/[^\x20-\x7E]/g, ""));
        if (m) return (id = m[1]);
      }
    } catch (e) { /* no scoreboard */ }
    return id;
  };
})());

// the nucleus to bal trip alone takes ~45s, so only give up once it stops getting closer
const STALL_MS = 20000;
const PROGRESS = 5;
const STILL_PER_TICK = 0.03;
const TRIP_GAP_MS = 1000;
// a stall toward a goal that stalled within STALL_MEMO_MS before, no STUCK_GAIN closer than then: the retry from
// here found no way out, so the reason says so and the run goes back to the nucleus (11-05 goblin: 3 tries, 3m)
const STALL_MEMO_MS = 240000;
const STUCK_GAIN = 10;
const SAME_GOAL = 10;
// stalls this close are about how the end spot counts arrival (bal's ledge at 1.2), not about being trapped
const STUCK_NEAR = 5;
const PLANNER_RANGE = 90;
const EDGE_RANGE_STRETCH = 1.4;
const ALT_LANDING_TRIES = 6;
const LANDING_ASKS = 4;
const LANDING_LOOK = 16;
const OPEN_BLOCK = /(^|:)(cave_)?air$/;
// the planner's search time per query (polinex default 75ms); long climbing routes failed in ~0.15s at the default
const PLANNER_BUDGET_MS = 400;
// a walk to the goal itself is only asked for when it's loaded and this close; further out a leg heads part way
const WALK_PLAN_RANGE = 110;
// nav.findPathAsync took 9s to say no_path to the den (goblin); the queue can't wait that long for one answer
const ETHER_QUERY_MS = 3000;
const WALK_QUERY_MS = 5000;
const PRICE_QUERY_MS = 3000;
// a leg part way there ends this far out at most (the loaded area is ~96), and has to gain at least this much
const FRONTIER_MAX = 80;
const FRONTIER_MIN = 20;
// while walking with warps allowed, ask this often whether warping the rest is quicker, and switch only for this much
const BETTER_EVERY_MS = 1500;
const BETTER_SAVES_S = 1.5;
const EXPLORE_EVERY = 5;
const ASIDE_MIN = 3.5;
const ASIDE_MAX = 5.5;
const ASIDE_TRIES = 6;
const WARP_PENALTY_S = routemem.WARP_COST_S;
// with mana in hand a warp is priced near its own time (user 11-11: walk warps only when mana is tight); the jungle
// walked its 42 and 31 block warps at ~6.6 b/s against the 12 the price assumed, 3-4s slower than main's two warps
const WARP_PENALTY_FULL_S = 1;
// a walk dipping this far under both its ends goes through the caves (11-03: goblin from the nucleus y109 down to 68,
// jungle 106 down to 74 and 59, both lost there 20-30s): turned down by a strict round, never taken without a warp to
// weigh it against, and lost to that warp
const WALK_DIP = 15;
// a walk longer than this that climbs or drops more than WALK_FLAT_SPAN isn't taken without the warp route weighed
// against it: polinex's follower cuts the corners of long sparse walks off ledges (11-03: precursor x3, goblin,
// jungle fell 30-40 off climbing walks out of the nucleus); flat ones stay walked
const WALK_OUTRIGHT_MAX = 40;
const WALK_FLAT_SPAN = 4;
// this far under the walk's nearest node, we fell off it: planned again from here at once
const FALL_DY = 5;
const FALL_LAND_MS = 3000;
const FALL_BACK_MAX = 60;
const EXPLORE_BPS = 12;
// with mana in hand (11-11: bal's kept walk ran ~14 b/s, 22s, while a fresh plan with warps and IT did 227 in 9.2s)
const EXPLORE_BPS_FULL = 18;
// fresh looks past a slow kept route, per goal per lobby: the warp price flips 1s/4s with mana, and every flip used to
// look again (11-14: the jungle explored 8 times, its temple walk can never reach 18 b/s; 17:28 one wandered off, +15s)
const EXPLORE_PER_LOBBY = 2;
const EXPLORED = globalThis.__nucExplored || (globalThis.__nucExplored = new Map());
// a trip that can't be kept (part of it by IT) beating the kept route it looked past by this much forgets that route
const KEPT_BEATEN_MS = 3000;
// an exploring trip this far behind the kept route it looked past goes back onto it (11-17 23:47 precursor: the fresh
// plan followed recorded terrain into the tunnels under the robot, no way up: 63s and a failed run)
const EXPLORE_BEHIND_S = 3;
const EXPLORE_BACK_MIN = 30;
// warp shortcuts on a walk (user 11-03: walking stays the main thing, but a straight warp that cuts out a good chunk
// of it is taken): while walking, the furthest node of the walk one warp can reach (SHORTCUT_RANGE straight) whose
// walk there costs SHORTCUT_MIN more than the straight line (terrain weighted, see walkCosts) is checked with a
// one-warp plan; taken when it's exactly one warp. a node it couldn't reach isn't asked again this trip
const SHORTCUT_RANGE = 55;
const SHORTCUT_MIN = 20;
const SHORTCUT_SIGHT_CHECKS = 8;
const SHORTCUT_AFTER_CAST_MS = 3000;
const MIN_WARP_HOP = 20;
const SHORTCUT_EVERY_MS = 1000;
// skip-ahead (user 11-17: divan's kept route warps, walks back, ITs and warps past the same spot): as each piece of a
// route starts, the furthest node left on it one warp reaches from here, when going the route's way there costs
// SKIP_MIN_S more than that warp; the route goes on from that node
const SKIP_RANGE = 55;
const SKIP_MIN_HOP = 8;
const SKIP_MIN_S = 0.5;
// each piece cut out also saves its turn and settle, which estimate() leaves out (11-17 divan: IT into the hole at
// (610, 99, 398) then a warp straight back up cost 1.55s, priced 0.5s; one warp from the walk's end did it)
const SKIP_PIECE_S = 0.3;
const SKIP_SIGHT_CHECKS = 12;
const SKIP_SIGHT_APART = 2;
// hop spots a walk reaches at most this cost per block gained (straight prices ~1.3) are tried before the warps
const GOOD_HOP_COST = 1.8;
const WALK_BPS = 12;
const ETHER_S = 0.82;
const IT_WALK_BPS = 5.6;
const IT_HOP_S = 0.25;
const IT_MANA = 45;
const IT_PACE_MIN = 0.5;
const IT_PACE_MAX = 4;
const IT_RETRY_MS = 15000;
const IT_BLIND_CLEAR = 12;
const IT_BLIND_STEP = 4;
const IT_SHORT = 40;
// a hop ending level but a couple off is fine (11-11 goblin: 2.2 off, level, walked on); a block low was the pit
const IT_LAND_FLAT = 4;
const IT_LAND_LOW = 0.6;
const IT_FALL = 6;
const IT_SEG_MIN_MS = 1500;
const IT_SEG_SLACK = 3;
const MAX_WARP_CHAIN = 1;
// Blatant Etherwarp (Nuc Run's travel mode, user 11-20): etherwarp every leg a warp can reach, walking only where none
// can or for a few blocks; no instant transmission, no warp-chain limits, shortcuts asked as often as they come up.
// the governor sets globalThis.__nucBlatant to its setting's getter; standalone modules never set it (off)
const BLATANT_WALK_MAX = 10;
const BLATANT_SHORTCUT_EVERY_MS = 250;
// Blatant hands the trip to polinex's own blatant follower (etherwarp.blatantTo: its planner, holding sneak, the
// Etherwarp Engine's Rotate or 1 Tick mode) whenever no zone is near, and plans its own warps only if that gives up
// (user 11-21: our warps tapped sneak every cast, turned before each one and planned slowly)
const BLATANT_BUDGET_MS = 600;
function blatant() {
  try {
    const f = globalThis.__nucBlatant;
    return typeof f === "function" ? !!f() : !!f;
  } catch (e) {
    return false;
  }
}
const MIX_HOP_FLAT = 60;
const MIX_HOP_DY = 8;
const MIX_MAX_TELEPORTS = 5;
const MIX_LAND_FLAT = 4;
const MIX_LAND_DY = 1.5;
const MIX_BACK = 2;
const MIX_TRIES = 6;
const SMOOTH_RATIO = 1.3;
const SMOOTH_YOYO = 8;
const SMOOTH_TRIES = 4;
// running a route
const NODE_REACHED = 1.5;
// a walk that only leads to where the next warp is cast from: this close (and about level) we warp from here instead
// of walking there first (11-02: 44 of these 1-3 node walks, ~0.3-1s each); polinex finds its own way if it can't see
const WARP_FROM_NEAR = 3;
const WARP_FROM_DY = 1.5;
const END_REACHED = 1.2;
const SEG_SETTLE_MS = 250;
// polinex's walker cuts corners and jumps: only this far off the line flat counts as off it (5 in 3d dropped good walks)
const OFF_ROUTE = 8;
const OFF_ROUTE_MS = 1000;
// off a kept walk but still closing on the goal is the follower taking its own line, not a broken route (00:49
// jungle: 30.9 off a 51-node walk along z 583, arrived anyway, the route was forgotten for it)
const OFF_ROUTE_CLOSING_MS = 1500;
// a follower that falls off a ledge walks back up to the node it missed and falls again: back over the same spot
// LOOP_RETURNS times inside LOOP_WINDOW_MS, no LOOP_GAIN closer (00:46 jungle (351, 98, 534): 20s of 5-block laps
// the 3-in-2s stall check never caught, two trips failed)
const LOOP_SAMPLE_MS = 250;
const LOOP_WINDOW_MS = 8000;
const LOOP_SPAN_MS = 4000;
const LOOP_NEAR = 1.5;
const LOOP_RETURNS = 2;
const LOOP_GAIN = 3;
// a kept warp landing mined away: a standable block this close to it in sight is warped onto instead (00:42 jungle:
// (400, 111, 584) went to air and the whole 22s route was forgotten for it)
const LANDING_SWAP_XZ = 2;
const LANDING_SWAP_DOWN = 3;
const LANDING_SWAP_UP = 1;
const LANDING_SWAP_CHECKS = 12;
// warps land in 0.35-0.6s; a walk that's not moving or a warp that hasn't landed is replanned after these
const SEG_STUCK_MS = 2000;
const HOP_STALL_GRACE_MS = 4000;
const WARP_TIMEOUT_MS = 2000;
// a walk that hasn't got this far from where it was SEG_STUCK_MS ago is stuck: a follower jittering back and forth
// at the nucleus (a player's log 11-03, 19:11: +-1 block for 35s, retried the same kept route) kept a 1 block test happy
const STUCK_RADIUS = 3;
// a stuck walk that didn't move this far at all is frozen (wedged), not just slow
const FROZEN = 0.3;
const NUDGES = 3;
// a walk that froze in place: routes planned from this close keep their warps instead of walking them (11-11 bal:
// the same walk west off (440, 124, 568) froze four times, each replan walked the first warp again)
const FROZEN_KEEP_WARPS = 4;
const FROZEN_KEEP_MS = 60000;
const NUDGE_TURN_MS = 200;
// a walk that hasn't left its start this long after it began is handed to the walker again, from the nodes ahead
// (11-04: a kept route's first walk at the nucleus shuffled in place 2s, then the route was forgotten, divan 19s)
const START_KICK_MS = 1000;
const START_KICK = 0.6;
// a kept route that dropped us off the same walk this often is forgotten (goblin 11-04: 2 of 3 replays fell at
// (498, 109, 537) by the nucleus, ~4s each to warp back up)
const FALLS_TO_FORGET = 2;
const NUDGE_MS = 900;
// polinex's walker calls a walk done ~1.4 out, short of a 1.2 arrive (bal 11-06: 20s at 1.3 off the ledge spot,
// re-walking a route that ended where we stood). this close and level, sneak straight at it (no slipping off a ledge)
const CREEP_RANGE = 3;
const CREEP_DY = 0.6;
const CREEP_MS = 1500;
const CREEP_STOP = 0.3;
const CREEPS = 3;
// a warp that didn't land is cast again once before the route goes (precursor 21:28: one 51 block warp never landed
// and the kept route was forgotten); one that lands this close to its block counts (goblin 21:26: one block off)
const WARP_TRIES = 2;
const NEAR_LANDING = 2.5;
// low mana: wait before casting instead of casting into nothing (divan 21:23: 18 warps from 250 mana, 4 routes
// dropped). a warp cost ~81 and regen ~39/s on the user's setup (11-02), so a longer wait means the bar is wrong
const MANA_COST_DEFAULT = 80;
const MANA_COST_MAX = 400;
const CAST_SAMPLE_MS = 1500;
const MANA_WAIT_MAX_MS = 6000;
// a trip stopped by its module this close to the goal (jungle: the guardian came into sight) is kept like an arrival
const KEEP_STOPPED = 30;
// waiting on mana at a warp: a walk is looked for meanwhile and taken when it gains faster than warping as the mana
// comes (user 11-02). a walk taken for mana is cut short for warps again once there's mana for MANA_RESUME_WARPS and
// more than MANA_RESUME_LEFT of it left. one walk query per MANA_WALK_MOVE moved (divan's caves rarely have one)
const MANA_RESUME_WARPS = 2;
const MANA_RESUME_LEFT = 25;
const MANA_WALK_MOVE = 15;
const MANA_TIGHT_WARPS = 6;
const MANA_RESERVE_WARPS = 2;
const SHORT_WALK_TRIES = 8;
// regen when not learnt yet: 39/s on a 1,382 bar (11-02)
const MANA_REGEN_SHARE = 0.028;
// a request that came back empty isn't asked again until we've moved this far or this long has passed
const MISS_MOVE = 12;
const MISS_MS = 8000;
const NOT_READY_MS = 2000;
// nothing found at all: try again after a pause, longer each time (0.75s, 1.5s, ... up to 3s), looking wider
const RETRY_MS = 750;
const RETRY_MAX_MS = 3000;
const MAX_WIDEN = 2;
// polinex's own planner-and-follower (etherwarp.pathfindTo) is the last resort, only after this many empty rounds and
// only with no zone this close to us or the goal: it plans its own route, which nothing can check
const NATIVE_AFTER = 2;
const NATIVE_CLEAR = 40;
const NATIVE_TRIES = 4;
// the hop scan when the terrain search has nothing: open floors in a fan of columns along the way (every
// SAMPLE_STEP out to SAMPLE_MAX, SAMPLE_LATERAL to each side) plus rings around the goal, priced together
const SAMPLE_STEP = 15;
const SAMPLE_MAX = 120;
const SAMPLE_LATERAL = [0, -5, 5, -10, 10];
const WIDE_LATERAL = [-20, 20, -30, 30];
const GOAL_RINGS = [8, 16];
const WIDE_RINGS = [24, 32];
const SAMPLE_WINDOW_Y = 12;
const MAX_PRICED = 16;
const HOP_COST_CAP = 400;
// a hop costing more than this per block of real progress is a detour (straight walking prices ~1.3/block)
const MAX_COST_PER_GAIN = 3;
const HOP_TRIES = 2;
const ETHER_HOP_TRIES = 2;
const MIN_ETHER_HOP_GAIN = 25;
// a floor far under the goal led into the area below the mines with no way back up
const MAX_BELOW_GOAL = 20;
const DETOUR_MARGIN = 12;
const SAME_SPOT = 5;
// nothing loaded ahead at all: nav.walkTo a bare point this far out, which it did walk to from the nucleus
const BARE_HOP = 100;
// work per tick for the scans and the terrain search (the old column scan froze the game 150-230ms in one go)
const SLICE_MS = 6;
// the terrain search runs while we stand still waiting on it: past this it takes the best it has (it ran 8.6s, 11-02)
const TERRAIN_MAX_MS = 1500;
// a walk this much longer than the straight line is the long way round (11-02: an 81 node walk from 99 out went to
// 184 out first); a running route that takes us this much further from the goal than where it started is dropped
const DETOUR_RATIO = 1.8;
const DETOUR_EXTRA = 40;
// a leg part way gets less slack than a walk to the goal itself (precursor 11-02: a 1.79x walk went down a cave)
const DETOUR_RATIO_PART = 1.5;
// a round where every route only broke a preference is tried again straight away with them relaxed, and long walks
// allowed up to this (divan 21:13: every walk from the warps' landing wound ~1.9x and it stood 7s)
const DETOUR_RATIO_RELAXED = 2.5;
// warps to hop spots aim no further than this (the planner had no route to spots 120 out)
const ETHER_HOP_RANGE = 85;
// the warps before a bad one are taken when they end at least this much closer to the goal
const PREFIX_GAIN = 15;
// a planned route that gets this much further from the goal than its best node so far doubles back: not taken
const DOUBLE_BACK = 20;
// running, this much further from the goal than the closest we got on the route: it turned back on us, and where we
// were closest becomes a dead end for the lobby
const TURN_BACK = 15;
// a spot where a round finds nothing at all (divan 11-03: a one block drop at (707, 128, 374), no route out from it for
// any planner, 4 runs failed; bal then started there): go back to where we stood TRAIL_STEP+ blocks before, within
// RETREAT_MAX, and keep out of here. the trail spans trips (bal started where divan got stuck)
const TRAIL_STEP = 3;
const TRAIL_MAX = 80;
const RETREAT_MIN = 4;
const RETREAT_MAX = 45;
// 22:55 divan: three spent on the first dead spots, then 17s standing still on a hill with none left
const RETREAT_TRIES = 6;
const RETREAT_CLEAR = 8;
// a goal this far above where we stand doesn't take a terrain search point this far below us
const GOAL_ABOVE = 20;
const DOWN_FOR_UP = 3;
const WARP_MISS_KEEP_MS = 30000;
// empty rounds at one spot before going back anyway, though walks were found (all turned down as the long way):
// 11-03 19:02 goblin sat 15s in a cave pocket, 19:06 16s where the warp planner said the start wasn't standable
const STUCK_ROUNDS = 2;
const UNSTANDABLE = /not standable/i;
// the terrain path is reused by later legs of the trip that start within this of it, for this long
const COARSE_JOIN = 8;
const COARSE_KEEP_MS = 30000;
// the next leg is taken when we're this close to where it was planned from (walks hand over this far before the end)
const NEXT_JOIN = 4;
const NEXT_HANDOFF = 3;
const NEXT_TRIGGER = 30;
const STALE_START = 4;
// a "better" warp route planned while we walked on is cast from where we are, not walked back to, within this
// (11-03 15:54: goblin's five switches came back 4-5 behind us; a friend's 8.3, both dropped)
const STALE_WARP = 12;
// 0.1 edged out the whole 4s budget at 0.11 (11-11 bal, then landed): within 0.2 casts at once
const CAST_SPOT_EXACT = 0.2;
const CAST_SPOT_STILL = 0.01;
const CAST_SPOT_MAX = 8;
// a hop whose planned cast spot is a walk back from the landing before it is cast from the landing instead
const BACKWALK_SLACK = 3;
const BACKWALK_MAX = 16;
// 11-14 jungle from the nucleus: warped west onto (465, 115, 517), then walked ~50 back east past where it cast to the
// exit at (487, 111, 492), 48 walked straight. a warp whose walk comes back past its cast spot is walked instead when a
// node of that walk is this much nearer the cast spot than the walk after the landing makes it, within WARPBACK_MAX
const WARPBACK_SLACK = 8;
const WARPBACK_MAX = 60;
const WARPBACK_TRIES = 2;
const LANDING_LOAD_MS = 1500;
const ETHER_REACH = 57;
const CAST_SPOT_REACHED = 0.8;
const CAST_STEP_MS = 2500;
const CAST_EDGE_MS = 1500;
const WARP_GUARD_MS = 120;
const SOFT_KEEP_MS = 8000;
// bal's stand moves a few blocks between runs: kept routes and terrain paths to a goal this close are reused
const GOAL_SLACK = 10;
const NEXT_RETRY = 12;
// a goal inside a no-landing box: warps aim this far out from its edge (first floor found wins), and only when that
// still saves this much walking; within EDGE_REACHED of that spot we walk on
const EDGE_BACKOFF = [3, 6, 10, 14];
const EDGE_LATERAL = [0, -4, 4, -8, 8];
const MIN_EDGE_WARP = 15;
const EDGE_REACHED = 6;
// instant transmission (pathfinding engine setting) is switched off this close to a zone and back on past IT_RELEASE
const IT_GUARD = 20;
const IT_RELEASE = 30;
const CLIMB_AHEAD = 20;
const CLIMB_DY = 2.5;
const IT_EYE = 1.62;
const TUNNEL_OFF_WALK = 1.75;
const TUNNEL_DY = 1.5;
const TUNNEL_SINK = 0.5;
const TUNNEL_FALL = 3;
const TUNNEL_MIN_GAIN = 4;
const IT_ITEM = /ASPECT_OF_THE_(VOID|END)|aspect of the (void|end)/i;
const ZONE_REFRESH_MS = 1000;
const AREA_CHECK_TICKS = 10;
// a teleport item in hand inside a no-cast zone is swapped for this kind of slot, and every item use there is dropped
const TELEPORT = /aspect of the (void|end)|etherwarp|ether transmission|instant transmission/i;
const NO_WARP = /you cannot use this item here/i;

const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const isAir = (id) => id === "minecraft:air" || id === "minecraft:cave_air";
const isFloor = (id) => id !== "" && !/air|lava|water|fire/.test(id);

function unloaded(b) {
  const x = Math.floor(b.x), y = Math.floor(b.y), z = Math.floor(b.z);
  return world.blockState({ x, y, z }) === null || /void_air/.test(world.blockAt(x, y, z));
}

function openLine(fromFeet, toFeet) {
  const a = { x: fromFeet.x, y: fromFeet.y + 0.6, z: fromFeet.z }, b = { x: toFeet.x, y: toFeet.y + 0.6, z: toFeet.z };
  const steps = Math.ceil(d3(a, b) / 0.5);
  let last = null;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const x = Math.floor(a.x + (b.x - a.x) * k), y = Math.floor(a.y + (b.y - a.y) * k), z = Math.floor(a.z + (b.z - a.z) * k);
    const key = `${x},${y},${z}`;
    if (key === last) continue;
    last = key;
    for (const c of [{ x, y, z }, { x, y: y + 1, z }]) if (unloaded(c) || world.isSolid(c)) return false;
  }
  return true;
}

const blocked = (c) => unloaded(c) || world.isSolid(c);

function tunnelLanding(p, yaw, pitch, range) {
  const ry = (yaw * Math.PI) / 180, rp = (pitch * Math.PI) / 180;
  const d = { x: -Math.sin(ry) * Math.cos(rp), y: -Math.sin(rp), z: Math.cos(ry) * Math.cos(rp) };
  const eye = { x: p.x, y: p.y + IT_EYE, z: p.z };
  for (let k = 1; k <= range; k++) {
    const x = Math.floor(eye.x + d.x * k), y = Math.floor(eye.y + d.y * k), z = Math.floor(eye.z + d.z * k);
    if (blocked({ x, y, z }) || blocked({ x, y: y + 1, z })) return null;
  }
  return { x: eye.x + d.x * range, y: eye.y + d.y * range - IT_EYE, z: eye.z + d.z * range };
}

function floorTopUnder(f) {
  const x = Math.floor(f.x), z = Math.floor(f.z);
  for (let y = Math.floor(f.y + TUNNEL_SINK); y >= Math.floor(f.y - TUNNEL_FALL) - 1; y--) if (blocked({ x, y, z })) return blocked({ x, y: y + 1, z }) ? null : y + 1;
  return null;
}

function along(nodes, q) {
  let best = null, walked = 0;
  for (let k = 1; k < nodes.length; k++) {
    const a = nodes[k - 1], b = nodes[k];
    const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz, len = d3(a, b);
    const s = len2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / len2)) : 1;
    const at = { x: a.x + dx * s, y: a.y + (b.y - a.y) * s, z: a.z + dz * s };
    const off = flat(q, at);
    if (!best || off < best.off) best = { off, y: at.y, dist: walked + len * s };
    walked += len;
  }
  return best;
}

function tunnelOntoWalk(p, yaw, pitch, range, nodes) {
  const land = range > 0 && nodes.length > 1 ? tunnelLanding(p, yaw, pitch, range) : null;
  if (!land) return null;
  const floor = floorTopUnder(land);
  if (floor === null || land.y - floor < -TUNNEL_SINK || land.y - floor > TUNNEL_FALL) return null;
  const here = along(nodes, p), there = along(nodes, land);
  if (there.off > TUNNEL_OFF_WALK || Math.abs(floor - there.y) > TUNNEL_DY || there.dist - here.dist < TUNNEL_MIN_GAIN) return null;
  return land;
}

function heldTunnelOntoWalk(nodes) {
  const it = player.itemInfo(player.heldItemSlot());
  if (!it || player.sneaking() || !IT_ITEM.test(`${it.id || ""} ${util.stripColor(it.name || "")}`)) return null;
  return tunnelOntoWalk(player.pos(), player.yaw(), player.pitch(), transmission.range(), nodes);
}

const floorAt = (x, y, z) => isFloor(world.blockAt(x, y, z)) && isAir(world.blockAt(x, y + 1, z)) && isAir(world.blockAt(x, y + 2, z));

// open floor in the column with feet closest to y0 (searching outward, first hit wins), never below minFeet
function openFloor(x, z, y0, minFeet, windowY) {
  if (unloaded({ x, y: y0, z })) return null;
  for (let k = 0; k <= (windowY || SAMPLE_WINDOW_Y); k++) {
    for (const feet of k ? [y0 + k, y0 - k] : [y0]) {
      if (feet >= minFeet && floorAt(x, feet - 1, z)) return { x: x + 0.5, y: feet, z: z + 0.5 };
    }
  }
  return null;
}

// the block a node stands on (planner nodes carry the feet point; block may be the feet block or the floor)
function supportOf(n) {
  const b = n.block || { x: Math.floor(n.x), y: Math.floor(n.y), z: Math.floor(n.z) };
  if (!world.isSolid(b) && world.isSolid({ x: b.x, y: b.y - 1, z: b.z })) return { x: b.x, y: b.y - 1, z: b.z };
  return { x: b.x, y: b.y, z: b.z };
}

// a kept warp landing that's loaded must still be floor with room above; unloaded ones are checked when reached
function landable(n) {
  const s = supportOf(n);
  if (unloaded(s)) return true;
  return world.isSolid(s) && !world.isSolid({ x: s.x, y: s.y + 1, z: s.z }) && !world.isSolid({ x: s.x, y: s.y + 2, z: s.z });
}

// distance from p to the polyline through nodes
function offRoute(nodes, p) {
  let best = nodes.length ? flat(nodes[0], p) : Infinity;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len2 = dx * dx + dy * dy + dz * dz;
    const k = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(a.x + dx * k - p.x, a.z + dz * k - p.z));
  }
  return best;
}

function offRoute3(nodes, p) {
  let best = nodes.length ? d3(nodes[0], p) : Infinity;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len2 = dx * dx + dy * dy + dz * dz;
    const k = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y, a.z + dz * k - p.z));
  }
  return best;
}

// a walk in flat blocks at WALK_BPS, weighted for terrain. 11-03 logs (2.6k one-second samples, both players):
// walking without instant transmission goes ~5.5 b/s whatever the climb (sprint-jumping stairs keeps pace), so a
// stretch where it's held back (a climb or drop near, see climbAhead) costs WALK_BPS / 5.5 per block; drops past 3
// slow it to ~3.9 b/s; a jump node is a guess (nodes weren't logged)
const CLIMB_SLOWDOWN = WALK_BPS / 5.5;
const DROP_FREE = 3;
const DROP_W = 0.3;
const JUMP_W = 1;
function walkCosts(nodes) {
  const out = [0];
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    const held = nodes.some((n) => flat(n, a) <= CLIMB_AHEAD && Math.abs(n.y - a.y) > CLIMB_DY);
    const drop = a.y - b.y;
    out.push(out[i - 1] + flat(a, b) * (held ? CLIMB_SLOWDOWN : 1) + (drop > DROP_FREE ? (drop - DROP_FREE) * DROP_W : 0) + (b.type === "JUMP" ? JUMP_W : 0));
  }
  return out;
}
const walkCost = (nodes) => walkCosts(nodes)[nodes.length - 1] || 0;

const IT_PACE = globalThis.__nucItPace || (globalThis.__nucItPace = { ratio: 1, runs: 0 });
const IT_BLIND_PACE = globalThis.__nucItBlindPace || (globalThis.__nucItBlindPace = { ratio: 1, runs: 0 });
function itEstimate(nodes) {
  let s = 0;
  for (let i = 1; i < nodes.length; i++) s += nodes[i].type === "IT" ? IT_HOP_S : d3(nodes[i - 1], nodes[i]) / IT_WALK_BPS;
  return s;
}

function estimate(nodes) {
  let s = 0, run = [nodes[0]];
  const close = () => {
    if (run.length > 1) s += walkCost(run) / WALK_BPS;
  };
  for (let i = 1; i < nodes.length; i++) {
    if (nodes[i].type === "ETHERWARP" || nodes[i].type === "IT") {
      close();
      s += nodes[i].type === "IT" ? IT_HOP_S * IT_PACE.ratio : ETHER_S;
      run = [nodes[i]];
    } else run.push(nodes[i]);
  }
  close();
  return s;
}

// chatReceive runs on the network thread: only stamp the time, every trip reads it from its tick
let noWarpAt = 0;
on("chatReceive", (message) => {
  if (NO_WARP.test(util.stripColor(message || ""))) noWarpAt = Date.now();
});

let mana = null;
let notEnoughAt = 0;
let castCost = 0;
let castWatchAt = 0;
let lastCastAt = 0;
const bars = [];
const regenSamples = [];
function readMana() {
  const now = Date.now();
  if (mana && mana.at === now) return;
  const m = skyblock.mana();
  if (!m || !m.live || m.max < 50) {
    mana = null;
    return;
  }
  if (mana && now - castWatchAt < CAST_SAMPLE_MS && mana.now - m.current > 10) {
    castCost = Math.min(MANA_COST_MAX, mana.now - m.current);
    castWatchAt = 0;
  }
  const changed = !mana || mana.now !== m.current;
  mana = { now: m.current, max: m.max, at: now };
  if (!changed) return;
  bars.push(mana);
  while (bars.length && bars[0].at < now - 4000) bars.shift();
  const old = bars.find((b) => now - b.at >= 2000);
  if (old && m.current < m.max && m.current > old.now && lastCastAt < old.at) regenSamples.push({ v: (m.current - old.now) / ((now - old.at) / 1000), at: now });
  while (regenSamples.length && regenSamples[0].at < now - 60000) regenSamples.shift();
}
function regenRate() {
  const max = mana ? mana.max : 1382;
  const best = regenSamples.reduce((m, x) => Math.max(m, x.v), 0);
  return Math.max(max * 0.02, best || max * MANA_REGEN_SHARE);
}
on("tick", readMana);
on("actionBar", (text) => {
  if (/NOT ENOUGH MANA/.test(util.stripColor(text || ""))) notEnoughAt = Date.now();
});
const manaCost = () => castCost || MANA_COST_DEFAULT;
const manaLeft = () => (mana ? mana.now : Infinity);
const manaNote = () => (mana ? `mana ${mana.now}/${mana.max}, a warp ~${manaCost()}${castCost ? "" : " (default)"}` : "no mana reading");
let notEnoughLogged = 0;

// set from a trip's tick while it's inside a no-cast zone; the send hook only reads it
let dropUses = false;
let climbWalk = null;
let droppedUses = 0;
let tunnelUses = 0;
let warpTickAt = 0;
let uncrouchedUses = 0;
on("packetSend", (ev) => {
  if (ev.name !== packet.SERVERBOUND_USE_ITEM) return;
  const tunnel = dropUses && climbWalk && heldTunnelOntoWalk(climbWalk);
  if (dropUses && !tunnel) {
    ev.cancel();
    droppedUses++;
  } else if (Date.now() - warpTickAt < WARP_GUARD_MS && !player.sneaking()) {
    ev.cancel();
    uncrouchedUses++;
  } else if (tunnel) tunnelUses++;
});

// everything kept for a lobby goes with it (hooks only fire while the main module is on, so routemem also checks
// the scanner points it was kept with)
const TRAIL = globalThis.__nucTrail || (globalThis.__nucTrail = []);
const STALLS = globalThis.__nucStalls || (globalThis.__nucStalls = []);
// walks to a goal and where they started: a warp route ending there is priced with that walk, not the straight line
// (09:30 jungle warped back to the temple's edge every 3s, its walk in from there being 500 blocks round)
const WALKS_FROM = globalThis.__nucWalksFrom || (globalThis.__nucWalksFrom = []);
const WALKS_KEPT = 12;

// an IT hop that ended in a pit off its target: that target is warped or walked to for the rest of the lobby (11-11
// goblin: every first trip from the nucleus teleported into (502, 108, 561) beside its (502, 108, 559) target)
const IT_PITS = globalThis.__nucItPits || (globalThis.__nucItPits = []);
const IT_PIT_NEAR = 3;
const itPitNear = (q) => IT_PITS.some((pt) => d3(pt, q) <= IT_PIT_NEAR);
// a whole-trip IT that gave up: not tried again from near there to that goal this lobby (11-17 goblin: 21 of 28 blind
// ITs after an IT no_path failed, every run from the same spot under the den roof; bal's 13 all worked)
const BLIND_BAD = globalThis.__nucBlindBad || (globalThis.__nucBlindBad = []);
const BLIND_BAD_FROM = 8;
const BLIND_BAD_GOAL = 3;
const blindBadAt = (from, goal) => BLIND_BAD.find((b) => d3(b.from, from) <= BLIND_BAD_FROM && d3(b.goal, goal) <= BLIND_BAD_GOAL) || null;
const IT_WAIT_WITH_ROUTE_MS = 800;

// the quickest way out of the nucleus per start and goal, for the lobby: one warp cast straight from where the trip
// began. 11-12 divan walked 9-22 to a wall spot and cast from there every trip (3-4s) while one trip warped 52 straight
// out in 0.6s; trips that used instant transmission are never kept, so nothing remembered it
const EXITS = globalThis.__nucExits || (globalThis.__nucExits = []);
// a goal no walk reaches (the goblin king's platform: every walk to it came back no_path after ~0.85s, from 51 out and
// from 19 out, every trip): after WALK_DEAD_AFTER such answers in a lobby its walks aren't asked within WALK_DEAD_RANGE
// a way in whose walk to the goal is the long way round, for the lobby (11-12 m68CN: the low floor south of the temple,
// 150 blocks of walk for 72 straight, while the quick way in is over the top; and walking off it, the trip warped back
// onto it as a "better" route and walked off again, 8s back and forth)
const APPROACH_BAD = globalThis.__nucApproachBad || (globalThis.__nucApproachBad = []);
const WALK_DEAD = globalThis.__nucWalkDead || (globalThis.__nucWalkDead = []);
const WALK_DEAD_AFTER = 2;
const WALK_DEAD_RANGE = 60;
const WALK_DEAD_GOAL = 3;
const SHORT_WALK_QUERY_MS = 450;
const EXIT_CAST = 2;
const EXIT_MIN = 15;
const EXIT_GOAL = 10;
const EXIT_FAILS = 2;

on("worldLoad", () => {
  APPROACH_BAD.length = 0;
  EXITS.length = 0;
  WALK_DEAD.length = 0;
  IT_PITS.length = 0;
  BLIND_BAD.length = 0;
  TRAIL.length = 0;
  STALLS.length = 0;
  WALKS_FROM.length = 0;
  zones.clearLobby();
  routemem.clearLobby();
  terrain.clearLobby();
  PRE.paths.length = 0;
  PRE.tried = {};
  PRE.job = null;
});

// terrain search paths kept for the lobby, shared by every module's copy: every trip from the nucleus stood ~1.5s
// on the same search (11-02). ahead: paths searched from the nucleus while no trip moves, toward each area's scanner
// point, so the first trip there in a lobby has one waiting
const PRE = globalThis.__nucCoarse || (globalThis.__nucCoarse = { paths: [], tried: {}, job: null, tripAt: 0, driver: null, nextAt: 0 });
const TRIPS = globalThis.__nucTrips || (globalThis.__nucTrips = { trips: 0, ms: {}, warps: 0, warpMs: 0, routes: 0, noRoute: 0 });
const coarseKept = PRE.paths;
const COARSE_KEPT_MAX = 30;
// the governor's /warp nucleus spot and the loot spot trips also start from (11-02 logs); the governor's own copy of
// these and of the areas below can't be called from here (the installed governor isn't changed with travel)
// no snag is learned this near where the trip began: a stall on the spot we start from would keep every walk from it
const SNAG_START_CLEAR = 3;
const SNAG_GOAL_CLEAR = 4;
const AHEAD_STARTS = [{ x: 513.5, y: 106, z: 526.5 }, { x: 513.5, y: 106, z: 551.5 }];
const AHEAD_AREAS = [/jungle temple/i, /precursor/i, /yolkar|goblin king|^king\b/i, /^mines of divan$/i, /^bal$/i];
// a path planned ahead heads the first leg of a trip to a goal this close to its scanner point (the jungle guardian
// is ~43 from it); later legs search toward the real goal
const AHEAD_GOAL_SLACK = 60;
// one search per area and start spot per lobby, only between runs: no trip for a second and standing still by the
// nucleus. retrying the ones that ran out of recorded blocks every 30s kept 6ms of every tick busy (11-02 22:38)
const AHEAD_WORK_MS = 3000;
const AHEAD_IDLE_MS = 1000;
const AHEAD_CHECK_MS = 5000;
const AHEAD_NEAR = 30;
const AHEAD_STILL = 0.3;

// one copy runs it, between trips only, in the same small slices a trip's own search uses
const aheadToken = {};
if (!PRE.driver) PRE.driver = aheadToken;
on("tick", () => {
  if (PRE.driver !== aheadToken) return;
  try {
    planAhead();
  } catch (e) {
    PRE.job = null;
    PRE.nextAt = Date.now() + 60000;
    aheadLog(`planning ahead stopped: ${e}`);
  }
});

// terrain.js logs (kind, message); our own lines are terrain ones
function aheadLog(kind, msg) {
  if (typeof script.log === "function") script.log(`[TRAVEL] ${msg === undefined ? `TERRAIN ${kind}` : `${kind} ${msg}`}`);
}

// between runs: no trip lately, by the nucleus, and standing still for a second (a run's work is away from it)
function betweenRuns(now) {
  const p = player.pos();
  const was = PRE.stillFrom;
  if (!was || d3(was.p, p) > AHEAD_STILL) PRE.stillFrom = { p: { x: p.x, y: p.y, z: p.z }, at: now };
  if (now - PRE.tripAt < AHEAD_IDLE_MS || now - PRE.stillFrom.at < AHEAD_IDLE_MS) return false;
  if (skyblock.location() !== "CRYSTAL_HOLLOWS") return false;
  return (PRE.starts || AHEAD_STARTS).some((q) => d3(q, p) <= AHEAD_NEAR);
}

function planAhead() {
  const now = Date.now();
  // a search cut off part way waits here and carries on next time
  if (!betweenRuns(now)) return;
  const job = PRE.job;
  if (job) {
    let res = job.search.step(SLICE_MS);
    job.work += SLICE_MS;
    if (!res && job.work >= AHEAD_WORK_MS) {
      job.search.stop();
      res = job.search.step(0);
    }
    if (!res) return;
    PRE.job = null;
    PRE.tried[job.key] = { at: now, reached: res.reached };
    if (res.nodes.length) {
      coarseKept.push({ nodes: res.nodes, reached: res.reached, at: now, goal: job.goal, ahead: true });
      if (coarseKept.length > COARSE_KEPT_MAX) coarseKept.shift();
    }
    aheadLog(`planned ahead toward ${job.name} from (${job.from.x}, ${job.from.z}): ${res.nodes.length} steps, ${res.reached ? "reached it" : "as far as the recorded blocks go"}, ${res.expanded} looked at`);
    return;
  }
  if (now < PRE.nextAt) return;
  PRE.nextAt = now + AHEAD_CHECK_MS;
  const structs = Array.from(skyblock.chStructures() || []);
  for (const re of AHEAD_AREAS) {
    const st = structs.find((x) => re.test(x.name || ""));
    if (!st) continue;
    const goal = { x: st.x + 0.5, y: st.y, z: st.z + 0.5 };
    for (const from of PRE.starts || AHEAD_STARTS) {
      const key = `${Math.round(from.x)},${Math.round(from.z)}>${Math.round(goal.x)},${Math.round(goal.y)},${Math.round(goal.z)}`;
      if (PRE.tried[key]) continue;
      if (!terrain.keep(null)) return;
      const zs = zones.forTrip(goal, { log: () => {} });
      const search = terrain.search(from, goal, (p) => zs.some((zn) => (zn.noWalk || zn.noVia) && zones.contains(zn, p)), aheadLog);
      if (!search) {
        PRE.tried[key] = { at: now, reached: false };
        continue;
      }
      PRE.job = { search, key, from, goal, name: st.name, work: 0 };
      PRE.nextAt = 0;
      return;
    }
  }
}

// the pathfinding engine's instant transmission, switched off near zones (it fired mid-walk and got refused 43
// times). we only ever switch back on what we switched off; a reload after a crash restores it from the store
const IT = globalThis.__nucIT || (globalThis.__nucIT = { ref: undefined, off: false, owner: null });
const IT_KEY = "travelInstantTransmissionOff";
function itRef(log) {
  if (IT.ref !== undefined) return IT.ref;
  IT.ref = null;
  try {
    const engine = typeof module.get === "function" ? module.get("Pathfinding Engine") : null;
    IT.ref = (engine && engine.getSetting("Instant Transmission")) || null;
  } catch (e) {
    IT.ref = null;
  }
  if (!IT.ref) {
    log("WARN", "no Pathfinding Engine \"Instant Transmission\" setting to switch, item uses near zones are only dropped");
    return null;
  }
  try {
    if (script.get(IT_KEY) === "1") {
      IT.ref.setValue(true);
      script.remove(IT_KEY);
      log("TRAVEL", "instant transmission switched back on (left off by a run that didn't finish)");
    }
  } catch (e) {
    // no store in this context
  }
  return IT.ref;
}
function itOff(owner, off, log, why) {
  if (off === (IT.off && IT.owner === owner)) return;
  const ref = itRef(log);
  if (!ref) return;
  if (off) {
    if (IT.off || ref.getValue() !== true) return;
    ref.setValue(false);
    IT.off = true;
    IT.owner = owner;
    try {
      script.set(IT_KEY, "1");
    } catch (e) {
      // no store in this context
    }
    log("TRAVEL", `instant transmission off: ${why}`);
    return;
  }
  ref.setValue(true);
  IT.off = false;
  IT.owner = null;
  try {
    script.remove(IT_KEY);
  } catch (e) {
    // no store in this context
  }
  log("TRAVEL", `instant transmission back on: ${why}`);
}

// empty first, else anything but a teleport item
function harmlessSlot() {
  for (let i = 0; i < 8; i++) if (!player.itemInfo(i)) return i;
  const ether = player.etherwarpSlot();
  for (let i = 0; i < 8; i++) {
    const it = player.itemInfo(i);
    if (i === ether || !it) continue;
    const text = [it.id || "", util.stripColor(it.name || ""), ...Array.from(it.lore || []).map((l) => util.stripColor(l))].join(" | ");
    if (!TELEPORT.test(text)) return i;
  }
  return -1;
}

// opts: log(kind, msg), walk {x,y,z} feet spot to end on, walkRange, landing() -> block warps aim for, distance()
// for progress, arrived() once there, optional nextLanding() -> true if it switched landing() to another block worth
// a try, optional landings() -> other blocks to warp onto when landing() has no route, then walk on, optional
// noEtherwarp (true, or a function read every tick) to walk, optional allowQueenDen for a trip into
// the goblin queen's den, optional noWarpZone { name, x0, x1, z0, z1 }: the jungle temple's fitted box, used when
// the structure scanner has no bomb zone for it, optional approach() -> block outside a no-landing box round the goal
// for warps to aim at instead of the edge on the straight line (null: the edge). tick() returns "moving", "arrived" or a failure reason string
module.exports = function createTravel(opts) {
  const { log } = opts;
  const owner = {};
  const hops = opts.grapple ? opts.grapple({ log, aimAt: opts.aimAt, within: opts.grappleWithin, guardian: opts.grappleGuardian }) : null;
  let t = null;

  const userWalkOnly = () => (typeof opts.noEtherwarp === "function" ? !!opts.noEtherwarp() : !!opts.noEtherwarp);
  const castBlocked = (p) => zones.blocking(t.zones, p, "noCast");
  const walkOnlyAt = (q) => userWalkOnly() || player.etherwarpSlot() < 0 || !!castBlocked(q);
  const itAt = (q) => !userWalkOnly() && !blatant() && Date.now() >= t.itRetryAt && transmission.range() > 0 && !castBlocked(q);
  const itCheap = (from, feet) => d3(from, feet) <= IT_SHORT || openLine(from, feet);

  function blindBlocker(p) {
    const s = opts.walk, length = d3(p, s);
    for (let k = 0; k <= length + IT_BLIND_STEP; k += IT_BLIND_STEP) {
      const f = Math.min(1, k / Math.max(length, 1));
      const q = { x: p.x + (s.x - p.x) * f, y: p.y + (s.y - p.y) * f, z: p.z + (s.z - p.z) * f };
      const zn = t.zones.find((z) => (z.noCast || z.noLand || z.noWalk) && zones.distance(z, q) <= IT_BLIND_CLEAR);
      if (zn) return zn;
    }
    return null;
  }

  function blindIt(from) {
    const p = from || player.pos(), s = opts.walk;
    const zn = blindBlocker(p);
    if (zn) {
      if (t.blindBlockedBy !== zn.name) log("PLAN", `no instant transmission for the whole trip: the straight line passes within ${IT_BLIND_CLEAR} of ${zn.name}`);
      t.blindBlockedBy = zn.name;
      return null;
    }
    const route = makeRoute([{ x: s.x, y: s.y, z: s.z, type: "IT" }], { kind: "it", blind: true, label: "the goal (whole trip)", final: true, target: supportAt(s) }, from);
    const walking = route.length / WALK_BPS;
    if (routeCost(route) < walking) return route;
    if (!t.blindSlowLogged) log("PLAN", `instant transmission for the whole trip ~${routeCost(route).toFixed(1)}s (mana waits in) is no quicker than walking the straight line ~${walking.toFixed(1)}s, going leg by leg`);
    t.blindSlowLogged = true;
    return null;
  }

  // short of mana for a warp: walk. back to warps once there's mana for a couple, or straight away (waiting on the
  // mana at each warp) when there was no walk to be had
  const manaTight = () => manaLeft() < manaCost() * MANA_TIGHT_WARPS;

  // seconds a route takes with the wait for its warps' mana in, keeping a couple of warps in hand, plus walking
  // whatever it leaves to the goal
  function manaPrice(route) {
    const end = route.nodes[route.nodes.length - 1];
    const tail = route.final ? 0 : Math.max(d3(end, opts.walk) / WALK_BPS, walkFrom(end));
    const need = route.warps * manaCost() + (route.its || 0) * IT_MANA;
    if (!need) return route.est + tail;
    const spend = Math.max(0, manaLeft() - manaCost() * MANA_RESERVE_WARPS);
    return route.est + tail + Math.max(0, need - spend) / regenRate();
  }

  // cheap only on a live reading with mana in hand; no reading keeps the walk-first price
  const manaInHand = () => !!mana && !manaTight();
  const warpPenalty = () => (blatant() ? 0 : manaInHand() ? WARP_PENALTY_FULL_S : WARP_PENALTY_S);
  const routeCost = (route) => manaPrice(route) + route.warps * warpPenalty();

  // seconds of the walk to this goal last planned from near q, 0 when there's none
  function walkFrom(q) {
    const w = WALKS_FROM.find((x) => d3(x.goal, opts.walk) < SAME_GOAL && d3(x.at, q) <= EDGE_REACHED);
    return w ? w.est : 0;
  }
  function noteWalkFrom(route) {
    if (!route.final || route.warps || route.kind === "it" || !route.nodes.length) return;
    const at = route.nodes[0];
    for (let i = WALKS_FROM.length - 1; i >= 0; i--) if (d3(WALKS_FROM[i].goal, opts.walk) < SAME_GOAL && d3(WALKS_FROM[i].at, at) <= EDGE_REACHED) WALKS_FROM.splice(i, 1);
    WALKS_FROM.push({ goal: { x: opts.walk.x, y: opts.walk.y, z: opts.walk.z }, at: { x: at.x, y: at.y, z: at.z }, est: route.est });
    if (WALKS_FROM.length > WALKS_KEPT) WALKS_FROM.shift();
  }

  function* walkFirst(walkAsk, warpAsk, itAsk) {
    const walk = walkAsk ? yield* walkAsk() : null;
    const ys = walk ? walk.nodes.map((n) => n.y) : [];
    const ledgy = walk && walk.length > WALK_OUTRIGHT_MAX && Math.max(...ys) - Math.min(...ys) > WALK_FLAT_SPAN;
    const quickWalk = walk && !walk.dips && !ledgy && (blatant() ? walk.length <= BLATANT_WALK_MAX : walk.est <= ETHER_S + warpPenalty());
    if (quickWalk && !itAsk) return walk;
    const warp = warpAsk && !quickWalk ? yield* warpAsk() : null;
    const best = pickWalkOrWarp(walk, warp);
    const it = itAsk ? yield* itAsk(best) : null;
    if (!it || (best && routeCost(best) <= routeCost(it))) return best;
    log("PLAN", `${it.label}: instant transmission ~${routeCost(it).toFixed(1)}s${best ? ` taken over ${best.warps ? "warping" : "walking"} ~${routeCost(best).toFixed(1)}s` : ", nothing else found"}`);
    return it;
  }

  function pickWalkOrWarp(walk, warp) {
    if (!warp || !walk) return warp || walk;
    // short of mana it walks like the normal mode (user 11-20: walk until the mana is back, then warp again)
    if (blatant() && walk.length > BLATANT_WALK_MAX && !manaTight()) {
      log("PLAN", `${warp.label}: blatant etherwarp, warping (${warp.warps} warp${warp.warps === 1 ? "" : "s"} ~${manaPrice(warp).toFixed(1)}s) over walking ${walk.length.toFixed(0)} blocks ~${routeCost(walk).toFixed(1)}s`);
      return warp;
    }
    if (walk.dips) {
      log("PLAN", `${warp.label}: the walk dips ${walk.dips.toFixed(0)} under both ends, warping`);
      return warp;
    }
    const a = routeCost(warp), b = routeCost(walk);
    log("PLAN", `${warp.label}: walking ~${b.toFixed(1)}s, warping ~${manaPrice(warp).toFixed(1)}s (+${(warp.warps * warpPenalty()).toFixed(1)} for ${warp.warps} warp${warp.warps === 1 ? "" : "s"}), ${b <= a ? "walking" : "warping"}`);
    return b <= a ? walk : warp;
  }

  // a warp path for a walk between two points: nodes, or null
  // a walk for one short warp or a detour: if it takes longer to find than the warp takes, it isn't worth having
  // (goblin 11-12: 1.35s of these before a 19 block leg near the king)
  function* walkBetween(a, b) {
    const box = { done: false };
    pathq.submit({ owner, kind: "short", log, maxMs: SHORT_WALK_QUERY_MS, priority: 1, start: () => nav.findPathAsync(supportAt(a), { x: b.x, y: b.y, z: b.z }, { allowEtherwarp: false }), onDone: (status, q) => Object.assign(box, { done: true, nodes: status === "found" && q ? Array.from(q.result() || []) : null }) });
    while (!box.done) yield;
    return box.nodes && box.nodes.length ? box.nodes : null;
  }

  function* itBetween(a, landing) {
    const box = { done: false };
    pathq.submit({ owner, kind: "mix", log, maxMs: ETHER_QUERY_MS, priority: 1, start: () => transmission.findPathAsync(supportAt(a), landing, { budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q) => Object.assign(box, { done: true, steps: status === "found" && q ? Array.from(q.result() || []) : null }) });
    while (!box.done) yield;
    return box.steps && box.steps.length ? box.steps : null;
  }

  function* warpBetween(a, b) {
    const box = { done: false };
    pathq.submit({ owner, kind: "smooth", log, maxMs: ETHER_QUERY_MS, priority: 1, start: () => etherwarp.findPathAsync(supportAt(a), supportOf(b), { etherOnly: true, budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q) => Object.assign(box, { done: true, nodes: status === "found" && q ? Array.from(q.result() || []) : null }) });
    while (!box.done) yield;
    return box.nodes && box.nodes.length ? box.nodes : null;
  }

  function detourOf(a, b, c) {
    const bounce = d3(a, b) + d3(b, c) > SMOOTH_RATIO * d3(a, c);
    const up = b.y - a.y, down = b.y - c.y;
    const yoyo = (up >= SMOOTH_YOYO && down >= SMOOTH_YOYO) || (up <= -SMOOTH_YOYO && down <= -SMOOTH_YOYO);
    return bounce ? "doubles back" : yoyo ? (up > 0 ? "up and down again" : "down and up again") : null;
  }

  function* smoothDetours(route, from) {
    if (route.warps < 2) return route;
    const nodes = route.nodes.slice();
    const fixed = [];
    let tries = 0;
    for (let i = 1; i + 1 < nodes.length && tries < SMOOTH_TRIES; i++) {
      const a = nodes[i - 1], b = nodes[i], c = nodes[i + 1];
      if (b.type !== "ETHERWARP" || c.type !== "ETHERWARP") continue;
      const why = detourOf(a, b, c);
      if (!why) continue;
      tries++;
      const w = yield* warpBetween(a, c);
      const hops = w ? w.slice(1) : null;
      if (hops && hops.length === 1 && hops[0].type === "ETHERWARP" && d3(hops[0], c) <= NODE_REACHED && !zones.vet(hops, t.zones, a, false)) {
        nodes.splice(i, 2, { ...c, block: hops[0].block || c.block });
        fixed.push(`${why} (one warp)`);
        i = Math.max(0, i - 2);
        continue;
      }
      const walk = yield* walkBetween(a, c);
      const steps = walk ? walk.slice(1).map((m) => ({ ...m, type: m.type === "ETHERWARP" ? "WALK" : m.type })) : null;
      if (!steps || !steps.length || routemem.length([a, ...steps]) > 2 * d3(a, c) || estimate([a, ...steps]) > 2 * ETHER_S + warpPenalty() || zones.vet(steps, t.zones, a, false)) continue;
      nodes.splice(i, 2, ...steps);
      fixed.push(`${why} (walked)`);
      i = Math.max(0, i - 2 + steps.length);
    }
    if (!fixed.length) return route;
    const next = Object.assign({}, route, makeRoute(nodes, { kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label }, from));
    log("PLAN", `smoothing ${route.label}: ${fixed.length} warp(s) that ${fixed.join(", ")} cut to one straight warp; ${describe(next)}`);
    return next;
  }

  function mixCandidate(nodes, i, final) {
    const n = nodes[i], prev = nodes[i - 1];
    if (!prev || n.type !== "ETHERWARP") return false;
    if (final && !nodes.slice(i + 1).some((m) => m.type === "ETHERWARP")) return false;
    return flat(prev, n) <= MIX_HOP_FLAT && Math.abs(n.y - prev.y) <= MIX_HOP_DY;
  }

  function* mixInIt(route, from) {
    const start = from || player.pos();
    if (route.warps <= MAX_WARP_CHAIN || blatant() || !itAt(start)) return route;
    const nodes = route.nodes;
    const swaps = new Map();
    let spare = Math.max(0, manaLeft()) + regenRate() * route.est - (route.warps + MANA_RESERVE_WARPS) * manaCost();
    let run = [], tries = 0;
    const why = [];
    for (let i = 1; i < nodes.length && tries < MIX_TRIES; i++) {
      if (nodes[i].type !== "ETHERWARP") {
        run = [];
        continue;
      }
      run.push(i);
      if (run.length <= MAX_WARP_CHAIN) continue;
      const pool = run.filter((k) => mixCandidate(nodes, k, route.final) && !swaps.has(k) && !itPitNear(supportOf(nodes[k])));
      let done = false;
      while (pool.length && !done && tries < MIX_TRIES) {
        const k = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        tries++;
        const steps = yield* itBetween(nodes[k - 1], supportOf(nodes[k]));
        const teleports = steps ? steps.filter((st) => st.type === "TELEPORT" || st.type === "TELEPORT_AIR").length : 0;
        const end = steps && steps[steps.length - 1];
        const cost = teleports * IT_MANA - manaCost();
        const off = end ? flat(end, nodes[k]) : Infinity;
        const back = steps && steps.some((st, j) => j > 0 && flat(st, nodes[k]) > flat(steps[j - 1], nodes[k]) + MIX_BACK);
        if (!steps || !teleports || teleports > MIX_MAX_TELEPORTS || off > MIX_LAND_FLAT || Math.abs(end.y - nodes[k].y) > MIX_LAND_DY || back || cost > spare) {
          why.push(!steps ? "no IT route" : teleports > MIX_MAX_TELEPORTS ? `${teleports} teleports` : cost > spare ? "mana" : back ? "turns back" : "lands off");
          continue;
        }
        const leg = steps.map(itNode);
        if (off > NODE_REACHED) leg.push({ x: nodes[k].x, y: nodes[k].y, z: nodes[k].z, block: nodes[k].block || supportOf(nodes[k]), type: "WALK" });
        const firstIt = leg.findIndex((m) => m.type === "IT");
        leg[firstIt] = { ...leg[firstIt], fallback: nodes[k] };
        if (zones.vet(leg, t.zones, nodes[k - 1], false)) {
          why.push("zone");
          continue;
        }
        swaps.set(k, leg);
        spare -= cost;
        run = run.slice(run.indexOf(k) + 1);
        done = true;
      }
      if (!done) run = run.slice(1);
    }
    if (!swaps.size) {
      if (why.length) log("PLAN", `mixing ${route.label}: no warp swapped for instant transmission (${why.join(", ")})`);
      return route;
    }
    const out = [];
    nodes.forEach((n, i) => out.push(...(swaps.get(i) || [n])));
    const next = Object.assign({}, route, makeRoute(out, { kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label }, from));
    log("PLAN", `mixing ${route.label}: ${swaps.size} of ${route.warps} warps as instant transmission (${next.its} teleports), no more than ${MAX_WARP_CHAIN} warp(s) in a row where it could; ${describe(next)}`);
    return next;
  }

  // 11-12 divan: warped onto (612, 136, 451), walked 9 back to (603, 131, 452) and teleported on to (614, 133, 456),
  // 17 such walks in one evening (a kept route repeated one 5 times). the hop after a landing is cast from the landing
  // when the walk to its planned spot only takes us further from both it and the goal; that spot stays the fallback
  function cutBackWalks(route) {
    const nodes = route.nodes, out = [];
    let cut = 0, back = 0;
    for (let i = 0; i < nodes.length; i++) {
      const L = nodes[i];
      out.push(L);
      if (L.type !== "ETHERWARP" && L.type !== "IT") continue;
      let j = i + 1;
      while (j < nodes.length && nodes[j].type === "WALK") j++;
      if (j === i + 1 || j >= nodes.length) continue;
      const W = nodes[j - 1], H = nodes[j];
      if (H.type !== "ETHERWARP" && H.type !== "IT") continue;
      const reach = H.type === "IT" ? transmission.range() : ETHER_REACH;
      const away = d3(W, H) > d3(L, H) + BACKWALK_SLACK && d3(W, opts.walk) > d3(L, opts.walk) + BACKWALK_SLACK;
      if (!away || d3(L, W) > BACKWALK_MAX || d3(L, H) > reach) continue;
      out.push({ ...H, castAt: W, castBack: d3(L, W) });
      cut++;
      back += d3(L, W);
      i = j;
    }
    if (!cut) return route;
    const next = Object.assign({}, route, makeRoute(out, { kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label }, route.from || undefined));
    log("PLAN", `${route.label}: ${cut} hop(s) cast from the landing before them instead of ${back.toFixed(0)} blocks walked back first`);
    return next;
  }

  // a kept IT leg falls back to a warp onto the same landing when transmission won't take it this time
  const keptJumps = (nodes) => nodes.map((n) => (n.type === "IT" && !n.fallback ? { ...n, fallback: { ...n, type: "ETHERWARP" } } : n));

  function* walkPastBackWarps(route, from) {
    if (!route.warps) return route;
    const nodes = route.nodes.slice();
    const fixed = [];
    let tries = 0;
    for (let i = 1; i < nodes.length && tries < WARPBACK_TRIES; i++) {
      if (nodes[i].type !== "ETHERWARP") continue;
      const A = nodes[i - 1];
      let walked = 0, best = -1;
      for (let k = i + 1; k < nodes.length && nodes[k].type === "WALK"; k++) {
        walked += d3(nodes[k - 1], nodes[k]);
        const d = d3(A, nodes[k]);
        if (d <= WARPBACK_MAX && d + WARPBACK_SLACK < walked) best = k;
      }
      if (best < 0) continue;
      tries++;
      const target = nodes[best];
      const w = yield* walkBetween(A, target);
      const steps = w ? w.slice(1).map((m) => ({ ...m, type: m.type === "ETHERWARP" ? "WALK" : m.type })) : null;
      if (!steps || !steps.length || d3(steps[steps.length - 1], target) > NODE_REACHED || zones.vet(steps, t.zones, A, false)) continue;
      const before = estimate(nodes.slice(i - 1, best + 1)), after = estimate([A, ...steps]);
      if (after >= before) continue;
      fixed.push(`the warp onto ${fmt(nodes[i])} walked ${(before - after).toFixed(1)}s quicker`);
      nodes.splice(i, best - i + 1, ...steps);
      i += steps.length - 1;
    }
    if (!fixed.length) return route;
    const next = Object.assign({}, route, makeRoute(nodes, { kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label, mem: route.mem }, from));
    log("PLAN", `${route.label}: ${fixed.join(", ")} (its walk came back past where it was cast); ${describe(next)}`);
    return next;
  }

  // the route's short warps walked where a short walk does it
  const midChain = (nodes, i) => i > 0 && nodes[i - 1].type === "ETHERWARP" && !!nodes[i + 1] && nodes[i + 1].type === "ETHERWARP";

  function* tidyPlanned(route) {
    const info = { label: route.label, final: route.final };
    return cutBackWalks(yield* mixInIt(yield* walkPastBackWarps(yield* walkShortWarps(yield* smoothDetours(route, null), info, null), null), null));
  }

  function* walkShortWarps(route, info, from) {
    if (!route.warps) return route;
    const start = from || player.pos();
    const tight = !manaInHand(), warpPrice = ETHER_S + warpPenalty();
    const nodes = route.nodes;
    const hops = nodes
      .map((n, i) => ({ i, from: i ? nodes[i - 1] : start, hop: d3(i ? nodes[i - 1] : start, n) }))
      .filter((h) => nodes[h.i].type === "ETHERWARP" && h.hop < warpPrice * WALK_BPS && (h.hop < MIN_WARP_HOP || (tight && !midChain(nodes, h.i))))
      .sort((x, y) => x.hop - y.hop)
      .slice(0, SHORT_WALK_TRIES);
    const walks = new Map();
    for (const h of hops) {
      const w = yield* walkBetween(h.from, nodes[h.i]);
      if (w && estimate([h.from, ...w.slice(1)]) <= warpPrice && !zones.vet(w, t.zones, h.from, false)) walks.set(h.i, w);
    }
    const swapped = walks.size;
    const out = [];
    nodes.forEach((n, i) => {
      const w = walks.get(i);
      if (w) out.push(...w.slice(1).map((m) => ({ ...m, type: m.type === "ETHERWARP" ? "WALK" : m.type })));
      else out.push(n);
    });
    if (!swapped) return route;
    const next = makeRoute(out, { ...info, kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label, relaxed: route.relaxed, longWay: route.longWay }, from);
    next.relaxed = route.relaxed;
    log("PLAN", `walking ${swapped} warp(s) of ${route.label} that a walk does in under ${warpPrice.toFixed(1)}s, ${describe(next)}`);
    return next;
  }

  // blocks a second the route left gains warping as the mana comes: its warps' gain over their time at regen pace
  function warpPace(p) {
    const r = t.route;
    const left = r.segs.slice(t.seg).filter((x) => x.kind === "warp");
    if (!left.length) return Infinity;
    const end = r.nodes[r.nodes.length - 1];
    const gain = d3(p, opts.walk) - d3(end, opts.walk);
    const short = Math.max(0, left.length * manaCost() - Math.max(0, manaLeft()));
    return gain / (short / regenRate() + left.length * ETHER_S);
  }

  // waiting on mana: look for a walk in the background, from each spot once
  function lookForManaWalk(p) {
    if (t.planner || (t.manaWalkFrom && d3(t.manaWalkFrom, p) < MANA_WALK_MOVE)) return;
    t.manaWalkFrom = p;
    startPlanner("manawalk");
  }

  // on a walk taken for mana: back to warps once there's mana for a couple and enough walk left to be worth it
  function checkManaBack(sg, p) {
    // inside a no-cast zone (the temple) there's nothing to warp with anyway
    if (!t.route.manaWalk || sg.kind !== "walk" || walkOnly() || manaLeft() < manaCost() * MANA_RESUME_WARPS) return false;
    const end = t.route.nodes[t.route.nodes.length - 1];
    if (d3(p, end) <= MANA_RESUME_LEFT) return false;
    noteWalked();
    log("ROUTE", `${t.route.label} cut short at ${fmt(p)} (${d3(p, end).toFixed(0)} of it left): mana's back (~${manaLeft().toFixed(0)}), planning with warps`);
    t.route = null;
    t.next = null;
    t.mode = "plan";
    t.manaWalkFrom = null;
    stopMoving();
    return true;
  }
  const walkOnly = () => walkOnlyAt(player.pos());
  // the feet spot a plan starts from: here, or (planning the next leg early) where the current leg ends
  const supportAt = (q) => ({ x: Math.floor(q.x), y: Math.floor(q.y - 0.2), z: Math.floor(q.z) });
  // nav.followPath throws on a node without its support block (11-11: every mixed route's walk was dropped)
  const itNode = (st) => ({ x: st.x, y: st.y, z: st.z, block: supportAt(st), type: st.type === "WALK" || st.type === "JUMP" ? "WALK" : "IT" });
  // a snag we stand in is walked out of, never kept out of: from inside it every way on would start in it
  const standingIn = (zn) => zn.snag && zones.contains(zn, player.pos());
  const avoidWalk = (p) => t.zones.some((zn) => (zn.noWalk || zn.noVia) && !standingIn(zn) && zones.contains(zn, p));
  const walkCrosses = (a, b) => t.zones.some((zn) => zn.noWalk && !(zn.snag && zones.contains(zn, a)) && zones.entry(a, b, zn) !== null);

  function describeZones() {
    return t.zones.map((zn) => `${zn.name} ${zn.kind === "cyl" ? `r${zn.r} at (${Math.round(zn.x)}, ${Math.round(zn.z)})` : `x ${zn.x0}..${zn.x1}${zn.y0 !== undefined ? ` y ${zn.y0}..${zn.y1}` : ""} z ${zn.z0}..${zn.z1}`}`).join(", ") || "none";
  }

  // true when the zone list changed
  function refreshZones(force) {
    if (!force && Date.now() - t.zonesAt < ZONE_REFRESH_MS) return false;
    t.zonesAt = Date.now();
    t.zones = zones.forTrip(opts.walk, { allowQueenDen: opts.allowQueenDen, templeFallback: opts.noWarpZone, log });
    const key = describeZones();
    if (key === t.zonesKey) return false;
    t.zonesKey = key;
    log("ZONE", `keeping to: ${key}`);
    return true;
  }

  // not a hair moved, twice at one spot: wedged, and walks planned from here never get going (20:46 goblin: 60s
  // frozen at (444.30, 73.88, 670.30), 15 walks dropped). a jump toward where we came from gets it loose
  function forgetStalls() {
    for (let i = STALLS.length - 1; i >= 0; i--) if (d3(STALLS[i].goal, opts.walk) < SAME_GOAL) STALLS.splice(i, 1);
  }

  function stalled(d) {
    const now = Date.now();
    for (let i = STALLS.length - 1; i >= 0; i--) if (now - STALLS[i].at > STALL_MEMO_MS) STALLS.splice(i, 1);
    const prev = STALLS.find((s) => d3(s.goal, opts.walk) < SAME_GOAL);
    const reason = `stopped getting closer (${d.toFixed(1)} blocks away)`;
    if (!prev) {
      STALLS.push({ goal: { x: opts.walk.x, y: opts.walk.y, z: opts.walk.z }, best: t.bestD, at: now });
      return reason;
    }
    const stuck = d > STUCK_NEAR && t.bestD > prev.best - STUCK_GAIN;
    log("TRAVEL", `stalled again toward ${fmt(opts.walk)}: closest ${t.bestD.toFixed(1)} this time, ${prev.best.toFixed(1)} before${stuck ? ", no way out from here" : ""}`);
    prev.best = Math.min(prev.best, t.bestD);
    prev.at = now;
    return stuck ? `${reason}, no way out from here (no closer than ${prev.best.toFixed(0)} last time)` : reason;
  }

  const approachBad = (a) => APPROACH_BAD.some((b) => Math.abs(b.x - a.x) <= 2 && Math.abs(b.y - a.y) <= 2 && Math.abs(b.z - a.z) <= 2);
  const tripStart = () => (PRE.starts || AHEAD_STARTS).find((st) => flat(st, t.executed[0]) < EXIT_CAST && Math.abs(st.y - t.executed[0].y) < 2) || null;
  const exitFor = (st) => EXITS.find((e) => flat(e.start, st) < EXIT_CAST && d3(e.goal, opts.walk) <= EXIT_GOAL) || null;

  // a first warp cast from the start that landed well out of the nucleus: kept if it's the quickest out so far
  function noteExit(sg) {
    const st = tripStart();
    if (!st || t.warps !== 1 || !sg.castFrom || flat(sg.castFrom, t.executed[0]) > EXIT_CAST) return;
    const land = { x: sg.support.x + 0.5, y: sg.support.y + 1, z: sg.support.z + 0.5 };
    if (flat(land, st) < EXIT_MIN || d3(land, opts.walk) >= d3(st, opts.walk)) return;
    const ms = Date.now() - t.startedAt, old = exitFor(st);
    if (old && old.ms <= ms && !(old.block.x === sg.support.x && old.block.y === sg.support.y && old.block.z === sg.support.z)) return;
    if (old) EXITS.splice(EXITS.indexOf(old), 1);
    EXITS.push({ start: st, goal: { x: opts.walk.x, y: opts.walk.y, z: opts.walk.z }, block: { ...sg.support }, ms: old && old.block.x === sg.support.x && old.block.z === sg.support.z ? Math.min(ms, old.ms) : ms, fails: 0 });
    if (!old) log("PLAN", `kept a way out from ${fmt(st)}: one warp onto ${fmt(sg.support)}, out ${(ms / 1000).toFixed(1)}s into the trip`);
  }

  // the kept way out, if one warp from where we stand still gets there
  function* keptExit(purpose) {
    const st = tripStart(), p = player.pos();
    if (!st || flat(p, t.executed[0]) > EXIT_CAST) return null;
    const e = exitFor(st);
    if (!e) return null;
    const r = yield* ask(purpose, "ether", e.block, { final: false, label: "kept way out", keepWarps: true });
    const k = r ? r.nodes.findIndex((n) => n.type === "ETHERWARP") : -1;
    const one = k > 0 && r.nodes.filter((n) => n.type === "ETHERWARP").length === 1 && r.nodes.slice(0, k).every((n) => flat(n, p) <= EXIT_CAST);
    if (one) {
      t.exitUsed = e;
      log("PLAN", `kept way out: one warp onto ${fmt(e.block)} from here (out ${(e.ms / 1000).toFixed(1)}s in when kept)`);
      return r;
    }
    if (++e.fails >= EXIT_FAILS) EXITS.splice(EXITS.indexOf(e), 1);
    log("PLAN", `kept way out onto ${fmt(e.block)} isn't one warp from here now${e.fails >= EXIT_FAILS ? ", forgotten" : ""}`);
    return null;
  }

  // a fall or a stall on a walk: remembered for the lobby, and once it's a spot to keep out of, the kept routes and
  // walks through it are dropped (zones.vet) and no route through it is kept again
  function snagAt(at, why) {
    // nor at the goal: a slip off the den roof once there would bar the claim spot (11-12 goblin)
    if (flat(at, t.executed[0]) < SNAG_START_CLEAR || d3(at, opts.walk) < SNAG_GOAL_CLEAR) return;
    const k = zones.learnSnag(at, why);
    if (!k.fresh) {
      if (!k.on) log("PLAN", `walk ${why} ${fmt(at)} (${k.hits}x this lobby), kept out of if it happens again`);
      return;
    }
    log("PLAN", `walks ${why} ${fmt(at)} ${k.hits}x this lobby: keeping out of it, kept routes through it are dropped`);
    refreshZones(true);
    forgetPaths();
  }

  function walkedClean(sg) {
    const n = zones.passSnags(sg.nodes, sg.startP || sg.nodes[0]);
    if (!n) return;
    log("PLAN", `walked cleanly through ${n} spot(s) kept out of before: open again`);
    refreshZones(true);
  }

  function stuckFail(sg, p) {
    const why = `not ${STUCK_RADIUS} from (${sg.moved.p.x.toFixed(1)}, ${sg.moved.p.y.toFixed(1)}, ${sg.moved.p.z.toFixed(1)}) in ${SEG_STUCK_MS / 1000}s`;
    // a walk restarted after a grapple hop starts wherever the hop left us: a stall there is the hop's, not the spot's
    if (sg.hopAt && Date.now() - sg.hopAt < HOP_STALL_GRACE_MS) log("PLAN", `walk stalled at ${fmt(p)} right after a grapple hop: not learned as a spot to keep out of`);
    else snagAt(p, "stalled at");
    if (d3(p, sg.moved.p) >= FROZEN) return fail(why);
    t.frozenN = t.frozen && d3(t.frozen, p) < FROZEN ? t.frozenN + 1 : 1;
    t.frozen = { x: p.x, y: p.y, z: p.z };
    t.frozenWalkAt = { x: p.x, y: p.y, z: p.z, at: Date.now() };
    const res = fail(why);
    if (t.frozenN >= 2 && (t.nudges || 0) < NUDGES) startNudge(p);
    return res;
  }

  function startNudge(p, toward) {
    t.nudges = (t.nudges || 0) + 1;
    const back = toward ? null : TRAIL.slice().reverse().find((n) => d3(n, p) >= 2 && d3(n, p) <= 12);
    const k = t.nudges * 2.1;
    const aim = toward || back || { x: p.x + Math.cos(k) * 4, y: p.y, z: p.z + Math.sin(k) * 4 };
    rotation.generalRotateToVec(aim.x, aim.y + 1.6, aim.z);
    t.mode = "nudge";
    t.nudge = { at: Date.now(), from: { x: p.x, y: p.y, z: p.z } };
    if (!toward && t.frozenN >= 2) log("ROUTE", `frozen at ${fmt(p)} for the ${t.frozenN === 2 ? "second" : `${t.frozenN}th`} walk: jumping toward ${fmt(aim)}${back ? " (where we came from)" : ""} to get loose`);
    else log("ROUTE", `nudge ${t.nudges}/${NUDGES} from ${fmt(p)}: jumping toward ${fmt(aim)}${back ? " (where we came from)" : ""}`);
  }

  function nudgeTick() {
    const e = Date.now() - t.nudge.at;
    // jump only once we face it, released once airborne (polinex: a held jump is a real jump, player.jump() isn't)
    player.setKey("forward", e > NUDGE_TURN_MS);
    player.setKey("jump", e > NUDGE_TURN_MS && e < NUDGE_TURN_MS + 250 && player.onGround());
    if (e < NUDGE_MS) return "moving";
    player.setKey("forward", false);
    player.setKey("jump", false);
    rotation.generalStopRotation();
    player.resetWASD();
    log("ROUTE", `nudge done: ${d3(player.pos(), t.nudge.from).toFixed(1)} from where we were frozen`);
    t.nudge = null;
    t.mode = "plan";
    return "moving";
  }

  function startCreep() {
    const p = player.pos(), s = opts.walk;
    if ((t.creeps || 0) >= CREEPS || flat(p, s) > CREEP_RANGE || Math.abs(p.y - s.y) > CREEP_DY || !player.onGround()) return false;
    t.creeps = (t.creeps || 0) + 1;
    pathq.cancel(owner);
    t.planner = null;
    stopMoving();
    rotation.generalRotateToVec(s.x, p.y + 1.6, s.z);
    t.next = null;
    t.mode = "creep";
    t.creep = { at: Date.now(), best: flat(p, s) };
    return true;
  }

  function endCreep() {
    player.setKey("forward", false);
    player.setKey("sneak", false);
    t.creep = null;
  }

  function creepTick() {
    const c = t.creep, d = flat(player.pos(), opts.walk), e = Date.now() - c.at;
    player.setKey("sneak", true);
    player.setKey("forward", e > NUDGE_TURN_MS);
    // walking away from it means something's in the way: back to planning
    if (e < CREEP_MS && d > CREEP_STOP && d <= c.best + 0.3) {
      c.best = Math.min(c.best, d);
      return "moving";
    }
    endCreep();
    stopMoving();
    log("ROUTE", `creep ${t.creeps}/${CREEPS} over at ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out`);
    t.mode = "plan";
    return "moving";
  }

  function stopMoving() {
    if (hops) hops.stop();
    nav.stop();
    etherwarp.stop();
    transmission.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    if (t && t.castEdging) {
      player.setKey("sneak", false);
      t.castEdging = false;
    }
    player.resetWASD();
  }

  function release(keepSneak) {
    pathq.cancel(owner);
    if (t) t.planner = null;
    if (t && t.sneakHeld && !keepSneak) {
      player.setKey("sneak", false);
      t.sneakHeld = false;
    }
    dropPrefetch();
    stopMoving();
  }

  function dropPrefetch() {
    if (!t || !t.prefetch) return;
    t.prefetch.job.cancel();
    t.prefetch = null;
  }

  function startPrefetch(route) {
    dropPrefetch();
    if (route.final || route.kind === "bare" || !terrain.keep(log)) return;
    const end = route.nodes[route.nodes.length - 1];
    const from = { x: end.x, y: end.y, z: end.z };
    const goal = coarseGoal(from);
    if (cachedPath(from, goal)) return;
    const job = terrain.search(from, goal, avoidWalk, log);
    if (job) t.prefetch = { job, began: Date.now(), from, goal };
  }

  function stepPrefetch() {
    const pf = t.prefetch;
    let res = pf.job.step(SLICE_MS);
    if (!res && Date.now() - pf.began > TERRAIN_MAX_MS) {
      pf.job.stop();
      res = pf.job.step(0);
    }
    if (!res) return;
    t.prefetch = null;
    log("TERRAIN", `searched ahead from where this leg ends ${fmt(pf.from)}: ${res.reached ? "reached the goal" : "as close as the recorded blocks go"}, ${res.nodes.length} steps, ${res.expanded} looked at in ${Date.now() - pf.began}ms`);
    if (res.nodes.length) keepPath({ nodes: res.nodes, reached: res.reached, at: Date.now() }, pf.goal);
  }

  // inside a no-cast zone: drop every item use and keep teleport items out of hand. the slot we swapped from comes
  // back once we're out, unless something else changed it since
  function climbAhead() {
    const sg = t && t.mode === "run" && t.route && t.route.segs[t.seg];
    if (!sg || sg.kind !== "walk" || !sg.startedAt) return null;
    const p = player.pos();
    return sg.nodes.some((n) => flat(n, p) <= CLIMB_AHEAD && Math.abs(n.y - p.y) > CLIMB_DY) ? sg.nodes : null;
  }

  function guardZone() {
    const zn = t ? castBlocked(player.pos()) : null;
    const climb = zn ? null : climbAhead();
    if (climb && !t.climbDrop) Object.assign(t, { climbFrom: droppedUses, tunnelFrom: tunnelUses });
    if (!climb && t && t.climbDrop && (droppedUses > t.climbFrom || tunnelUses > t.tunnelFrom)) {
      log("TRAVEL", `on a climb: ${tunnelUses - t.tunnelFrom} instant transmission use(s) through a free tunnel onto the walk, ${droppedUses - t.climbFrom} dropped`);
    }
    if (t) t.climbDrop = !!climb;
    climbWalk = climb;
    dropUses = (!!zn || !!climb) && !(hops && hops.active());
    if (!zn) {
      if (t && t.handFrom !== undefined && player.heldItemSlot() === t.handSlot) player.setHeldItemSlot(t.handFrom);
      if (t) t.handFrom = undefined;
      return;
    }
    if (droppedUses > t.droppedLogged && t.ticks % 20 === 0) {
      log("TRAVEL", `dropped ${droppedUses - t.droppedLogged} item use(s) inside ${zn.name}`);
      t.droppedLogged = droppedUses;
    }
    if (t.handFrom !== undefined) return;
    const it = player.itemInfo(player.heldItemSlot());
    const text = it ? [it.id || "", util.stripColor(it.name || "")].join(" | ") : "";
    if (player.heldItemSlot() !== player.etherwarpSlot() && !TELEPORT.test(text)) return;
    const slot = harmlessSlot();
    if (slot < 0) return;
    t.handFrom = player.heldItemSlot();
    t.handSlot = slot;
    player.setHeldItemSlot(slot);
    log("TRAVEL", `holding hotbar slot ${slot + 1} instead of the teleport item inside ${zn.name}`);
  }

  function guardInstant() {
    const p = player.pos();
    const near = t.zones.reduce((m, zn) => (zn.noVia ? m : Math.min(m, zones.distance(zn, p))), Infinity);
    if (near <= IT_GUARD) itOff(owner, true, log, `${near.toFixed(0)} from a zone`);
    else if (near > IT_RELEASE) itOff(owner, false, log, `${near === Infinity ? "no zone" : `${near.toFixed(0)} from the nearest zone`}`);
  }

  // where warps aim: the goal's landing, or with the goal inside a no-landing box a floor just outside its edge on the
  // way there (marked edge); null when there's nothing worth a warp (inside it, at its edge, or the landing is barred)
  function warpTarget(from) {
    const l = opts.landing();
    const p = from || player.pos(), s = opts.walk;
    const lp = { x: l.x + 0.5, y: l.y + 1, z: l.z + 0.5 };
    const zn = t.zones.find((z) => z.noLand && z.kind === "box" && (zones.contains(z, s) || zones.contains(z, lp)));
    if (!zn) return zones.blocking(t.zones, lp, "noLand") ? null : l;
    if (zones.contains(zn, p)) return null;
    const a0 = opts.approach && opts.approach();
    // the way in reached this trip: walk on from it, as before, rather than aim warps at the zone's edge instead
    if (a0 && t.approachDone && !approachBad(a0)) return null;
    const a = a0 && !approachBad(a0) ? a0 : null;
    if (a) {
      const ap = { x: a.x + 0.5, y: a.y + 1, z: a.z + 0.5 };
      // reached once this trip: never warped back to (the walk on from it went off that way)
      if (!from && d3(ap, p) <= EDGE_REACHED) t.approachDone = true;
      if (!zones.blocking(t.zones, ap, "noLand") && !zones.blocking(t.zones, ap, "noCast")) {
        if (!t.approachLogged) log("TRAVEL", `goal is inside ${zn.name}, warps aim for its approach ${fmt(a)}, then walk`);
        t.approachLogged = true;
        return d3(ap, p) > EDGE_REACHED ? { ...a, label: `approach to ${zn.name}`, edge: true } : null;
      }
    }
    // a cached edge spot that's since become a dead end (backed out of it: 11-22 jungle warped onto the same edge spot
    // again after "keeping out of here", twice, 10s) is picked afresh
    const deadAt = (q) => !!zones.blocking(t.zones, { x: q.x + 0.5, y: q.y + 1, z: q.z + 0.5 }, "noVia");
    if (t.edge && flat(p, t.edge.from) < SAME_SPOT && !(t.edge.spot && deadAt(t.edge.spot))) return t.edge.spot && d3(t.edge.spot, p) > EDGE_REACHED ? t.edge.spot : null;
    t.edge = { from: { x: p.x, z: p.z }, spot: null };
    const k = zones.entry(p, s, { ...zn, y0: undefined, y1: undefined });
    const fl = flat(s, p);
    if (k === null || fl < 1) return null;
    const ux = (s.x - p.x) / fl, uz = (s.z - p.z) / fl, along = k * fl;
    for (const back of EDGE_BACKOFF) {
      if (along - back < MIN_EDGE_WARP) break;
      const y0 = Math.floor(p.y + (s.y - p.y) * ((along - back) / fl));
      for (const side of EDGE_LATERAL) {
        const x = Math.floor(p.x + ux * (along - back) - uz * side), z = Math.floor(p.z + uz * (along - back) + ux * side);
        const spot = openFloor(x, z, y0, y0 - SAMPLE_WINDOW_Y);
        if (!spot || zones.blocking(t.zones, spot, "noLand") || zones.blocking(t.zones, spot, "noCast") || zones.blocking(t.zones, spot, "noVia")) continue;
        t.edge.spot = { x: Math.floor(spot.x), y: spot.y - 1, z: Math.floor(spot.z), label: `edge of ${zn.name}`, edge: true };
        log("TRAVEL", `goal is inside ${zn.name}, warps aim for ${fmt(t.edge.spot)} ${back} out from its edge, then walk`);
        return d3(t.edge.spot, p) > EDGE_REACHED ? t.edge.spot : null;
      }
    }
    return null;
  }

  const missKey = (kind, q) => `${kind}:${Math.floor(q.x)},${Math.floor(q.y)},${Math.floor(q.z)}`;
  function markMiss(kind, q, ms, from) {
    const p = from || player.pos();
    t.misses[missKey(kind, q)] = { x: p.x, z: p.z, until: Date.now() + (ms || MISS_MS) };
  }
  function missed(kind, q, from) {
    if (kind === "it" && itPitNear(q)) return true;
    const m = t.misses[missKey(kind, q)];
    return !!m && Date.now() < m.until && flat(m, from || player.pos()) < MISS_MOVE;
  }

  // nodes cut to start at the one nearest to us before the first warp (we kept moving while it was planned)
  function trimToPlayer(nodes) {
    const p = player.pos();
    let firstWarp = nodes.findIndex((n) => n.type === "ETHERWARP");
    if (firstWarp < 0) firstWarp = nodes.length;
    let best = 0, bd = Infinity;
    for (let i = 0; i < firstWarp; i++) {
      const d = d3(nodes[i], p);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return nodes.slice(best);
  }

  function segments(nodes) {
    const segs = [];
    let walk = [], prev = null;
    for (const n of nodes) {
      if (n.type === "IT") {
        if (walk.length) segs.push({ kind: "walk", nodes: walk });
        walk = [];
        const last = segs[segs.length - 1];
        if (last && last.kind === "it" && last.nodes && prev && prev.type === "IT" && !n.fallback) {
          last.nodes.push(n);
          last.target = supportOf(n);
          last.est += IT_HOP_S * IT_PACE.ratio;
        } else segs.push({ kind: "it", nodes: [n], target: supportOf(n), est: IT_HOP_S * IT_PACE.ratio, fallback: n.fallback ? { kind: "warp", node: n.fallback, castAt: n.castAt || prev } : null });
        prev = n;
        continue;
      }
      if (n.type !== "ETHERWARP") {
        walk.push(n);
        prev = n;
        continue;
      }
      if (walk.length) segs.push({ kind: "walk", nodes: walk });
      walk = [];
      // where the planner cast it from: the node before it, unless the route was moved on from there
      segs.push({ kind: "warp", node: n, castAt: n.castAt || prev });
      prev = n;
    }
    if (walk.length) segs.push({ kind: "walk", nodes: walk });
    return segs;
  }

  // from: where it was planned from when that isn't here (the next leg, planned early); trimmed once it starts
  function makeRoute(nodes, info, from) {
    if (info.kind === "it" && info.blind) {
      const start = from || player.pos(), end = nodes[nodes.length - 1], length = d3(start, end);
      const its = Math.ceil(length / Math.max(1, transmission.range()));
      return { nodes: [{ x: start.x, y: start.y, z: start.z, type: "WALK" }, end], segs: [{ kind: "it", target: info.target }], length, warps: 0, its, est: its * IT_HOP_S * IT_BLIND_PACE.ratio, from: from || null, backoff: 0, ...info };
    }
    if (info.kind === "it") {
      const its = nodes.filter((n) => n.type === "IT").length;
      const est = itEstimate([from || player.pos(), ...nodes]) * IT_PACE.ratio;
      return { nodes, segs: [{ kind: "it", target: info.target }], length: routemem.length(nodes), warps: 0, its, est, from: from || null, backoff: backoff([from || player.pos(), ...nodes]), ...info };
    }
    const cut = from ? nodes : trimToPlayer(nodes);
    const length = routemem.length(cut);
    const warps = cut.filter((n) => n.type === "ETHERWARP").length;
    const its = cut.filter((n) => n.type === "IT").length;
    return { nodes: cut, segs: segments(cut), length, warps, its, est: estimate([from || player.pos(), ...cut]), from: from || null, backoff: backoff([from || player.pos(), ...cut]), ...info };
  }

  function bigWarpsFirst(route) {
    if (!route.final || !route.warps || route.kind === "it" || route.kind === "bare") return route;
    const nodes = route.nodes, near = nodes.findIndex((n) => d3(n, opts.walk) <= IT_SHORT);
    if (near < 1 || !itAt(nodes[near])) return route;
    const warpAt = (from, to) => nodes.slice(from, to).some((n) => n.type === "ETHERWARP");
    if (!warpAt(1, near + 1) || !warpAt(near + 1)) return route;
    const head = makeRoute(nodes.slice(0, near + 1), { kind: route.kind, purpose: route.purpose, target: nodes[near], final: false, label: `${route.label} (big warps)`, mem: route.mem, longWay: route.longWay });
    head.relaxed = route.relaxed;
    t.finishByIt = true;
    log("PLAN", `${route.label}: ${head.warps} warp(s) to ${fmt(nodes[near])}, ${d3(nodes[near], opts.walk).toFixed(0)} from the goal, then instant transmission priced for the rest instead of its last ${route.warps - head.warps} warp(s)`);
    return head;
  }

  // how far the route's own nodes get from the goal past their best: running, turning back that much is the plan
  // (divan 11-03: a kept 15s route that loops once was dropped as "turned back", then 20-40s of searching)
  function backoff(nodes) {
    let best = Infinity, most = 0;
    for (const n of nodes) {
      const d = d3(n, opts.walk);
      best = Math.min(best, d);
      most = Math.max(most, d - best);
    }
    return most;
  }

  // the planned nodes get DOUBLE_BACK further from the goal than the best one before: { amount, at } or null
  function doublesBack(nodes) {
    let best = Infinity, bestN = null;
    for (const n of nodes) {
      const d = d3(n, opts.walk);
      if (d < best) {
        best = d;
        bestN = n;
      } else if (d - best > DOUBLE_BACK) return { amount: d - best, at: bestN };
    }
    return null;
  }

  const describe = (r) => `${r.label}: ${r.nodes.length} nodes, ${r.warps} warp${r.warps === 1 ? "" : "s"}, ~${r.est.toFixed(1)}s`;

  // a planner query through the shared queue; null, or a checked route
  function* ask(purpose, kind, target, info, from) {
    const box = { done: false };
    const p = from || player.pos();
    const fromArg = from ? supportAt(from) : null;
    // doubling back, dead ends and walks the long way round are preferences: after a round where every route broke
    // one, they're let go (long walks only up to DETOUR_RATIO_RELAXED)
    // the next leg planned early follows what the last main round needed (divan's caves wind the whole way)
    // a walk for mana is weighed on its speed against the warps instead
    const strict = purpose === "main" ? t.rounds === 0 : purpose === "next" ? !t.relaxNext : purpose !== "manawalk";
    // a route that only broke a preference from here a moment ago isn't asked again: a strict round passes it by,
    // a relaxed one takes it as it came (bal 11-02: the same two walks asked twice, ~1.6s standing)
    const softKey = `${kind} ${Math.floor(target.x)},${Math.floor(target.y)},${Math.floor(target.z)}`;
    const soft = t.soft[softKey];
    const known = soft && Date.now() - soft.at < SOFT_KEEP_MS && d3(soft.from, p) <= STALE_START;
    if (known && strict) {
      t.softRejects++;
      return null;
    }
    if (known) Object.assign(box, { done: true, status: "found", ms: 0, nodes: soft.nodes });
    const goal = { x: target.x, y: target.y, z: target.z };
    const dead = kind === "walk" && info.final && !walkOnlyAt(p) && d3(p, target) <= WALK_DEAD_RANGE ? WALK_DEAD.find((w) => d3(w.goal, goal) <= WALK_DEAD_GOAL && w.n >= WALK_DEAD_AFTER) : null;
    if (dead && !known) {
      if (!t.walkDeadSaid) log("PLAN", `no walk asked to ${info.label} ${fmt(target)}: ${dead.n} walks to it found no path this lobby`);
      t.walkDeadSaid = true;
      return null;
    }
    const etherOnly = kind === "ether" && blatant();
    const start = kind === "ether"
      ? () => etherwarp.findPathAsync(fromArg, goal, etherOnly ? { etherOnly: true, budgetMs: PLANNER_BUDGET_MS } : { budgetMs: PLANNER_BUDGET_MS })
      : kind === "it"
        ? () => transmission.findPathAsync(fromArg, goal, { budgetMs: PLANNER_BUDGET_MS })
        : () => nav.findPathAsync(fromArg, goal, { allowEtherwarp: false });
    if (!known) pathq.submit({ owner, kind: purpose, log, maxMs: info.maxMs || (kind === "walk" ? WALK_QUERY_MS : ETHER_QUERY_MS), priority: purpose === "main" ? 0 : 1, start, onDone: (status, q, ms) => Object.assign(box, { done: true, status, ms, nodes: status === "found" && q ? Array.from(q.result() || []) : null, error: q && status !== "found" ? q.error() : null }) });
    while (!box.done) yield;
    if (etherOnly && !known && !(box.nodes && box.nodes.length)) {
      log("PLAN", `blatant etherwarp: no warps-only route to ${info.label} ${fmt(target)} (${box.status}), asking for warps and walks`);
      Object.assign(box, { done: false, nodes: null, error: null });
      pathq.submit({ owner, kind: purpose, log, maxMs: info.maxMs || ETHER_QUERY_MS, priority: purpose === "main" ? 0 : 1, start: () => etherwarp.findPathAsync(fromArg, goal, { budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q, ms) => Object.assign(box, { done: true, status, ms, nodes: status === "found" && q ? Array.from(q.result() || []) : null, error: q && status !== "found" ? q.error() : null }) });
      while (!box.done) yield;
    }
    if (kind === "it" && box.nodes && box.nodes.length && !known) box.nodes = [{ x: p.x, y: p.y, z: p.z, block: supportAt(p), type: "WALK" }, ...box.nodes.map(itNode)];
    const what = `${kind === "ether" ? "etherwarp route" : kind === "it" ? "instant transmission route" : "walk"} to ${info.label} ${fmt(target)}`;
    info.status = box.status;
    if (!box.nodes || !box.nodes.length) {
      if (!from && kind === "ether" && UNSTANDABLE.test(String(box.error || ""))) t.unstandable = { x: p.x, y: p.y, z: p.z };
      if (kind === "walk" && info.final && box.status === "no_path" && d3(p, target) <= WALK_DEAD_RANGE) {
        const w = WALK_DEAD.find((q) => d3(q.goal, goal) <= WALK_DEAD_GOAL) || (WALK_DEAD.push({ goal, n: 0 }), WALK_DEAD[WALK_DEAD.length - 1]);
        w.n++;
      }
      markMiss(kind, target, box.status === "not_ready" ? NOT_READY_MS : MISS_MS, from);
      log("PLAN", `no ${what}${from ? " (next leg)" : ""} from ${d3(p, target).toFixed(1)} out (${box.status}${box.error ? `: ${box.error}` : ""}) after ${box.ms}ms`);
      return null;
    }
    // something leads on from here, even if it's turned down: not a pocket to back out of
    if (!from) t.foundFrom = { x: p.x, y: p.y, z: p.z };
    if (kind === "walk" && info.final) for (let i = WALK_DEAD.length - 1; i >= 0; i--) if (d3(WALK_DEAD[i].goal, goal) <= WALK_DEAD_GOAL) WALK_DEAD.splice(i, 1);
    const route = makeRoute(box.nodes, { kind, purpose, target, ...info }, from);
    const straight = d3(p, target);
    const putBack = () => (t.soft[softKey] = { at: Date.now(), from: { x: p.x, y: p.y, z: p.z }, nodes: box.nodes });
    const ratio = !strict ? DETOUR_RATIO_RELAXED : info.final ? DETOUR_RATIO : DETOUR_RATIO_PART;
    if (kind === "walk" && route.length > Math.max(straight * ratio, straight + DETOUR_EXTRA)) {
      // the only way to the goal (jungle: the temple's maze, walk only) is taken however long it is
      const only = info.final && (walkOnlyAt(p) || !warpTarget(p));
      const way = only && !walkOnlyAt(p) && opts.approach && opts.approach();
      const atWay = way && d3({ x: way.x + 0.5, y: way.y + 1, z: way.z + 0.5 }, p) <= EDGE_REACHED ? way : null;
      if (atWay && !approachBad(atWay)) {
        APPROACH_BAD.push({ x: atWay.x, y: atWay.y, z: atWay.z });
        log("PLAN", `the way in at ${fmt(atWay)} walks the long way round to the goal (${route.length.toFixed(0)} for ${straight.toFixed(0)} straight): not aimed for again this lobby`);
      }
      if (!only) {
        // too long even for a relaxed round: don't ask again (goblin 21:26: an 8x walk re-asked at ~1s a round)
        const hopeless = route.length > Math.max(straight * DETOUR_RATIO_RELAXED, straight + DETOUR_EXTRA);
        if (strict && !hopeless) {
          t.softRejects++;
          putBack();
        } else markMiss(kind, target, MISS_MS, from);
        log("PLAN", `${what} found in ${box.ms}ms but it's the long way round (${route.length.toFixed(0)} blocks for ${straight.toFixed(0)} straight), not taking it`);
        return null;
      }
      route.longWay = true;
      log("PLAN", `${what} is the long way round (${route.length.toFixed(0)} blocks for ${straight.toFixed(0)} straight), but no warp can do better from there`);
    }
    route.relaxed = !strict;
    if (kind === "walk") {
      const dip = Math.min(p.y, target.y) - Math.min(...route.nodes.map((n) => n.y));
      if (dip > WALK_DIP && !walkOnlyAt(p)) {
        route.dips = dip;
        if (strict) {
          t.softRejects++;
          putBack();
          log("PLAN", `${what} found in ${box.ms}ms but it dips ${dip.toFixed(0)} under both ends (the caves), not taking it`);
          return null;
        }
      }
    }
    // going back up where we fell from is meant to go back (21:42 goblin: turned down as doubling back 28)
    const back = route.longWay || !strict || info.keepWarps ? null : doublesBack(route.nodes);
    if (back) {
      t.softRejects++;
      putBack();
      log("PLAN", `${what} found in ${box.ms}ms but it doubles back ${back.amount.toFixed(0)} blocks after ${fmt(back.at)}, not taking it`);
      return null;
    }
    let bad = zones.vet(route.nodes, t.zones, p, !info.final && strict);
    // a spot walks fell off is kept out of only while there's another way (11-14 m25R: the one walk down to the jungle
    // guardian fell 3x at (392, 110, 530), then every route was refused and the trip went back and forth 90 out):
    // a strict round counts it as a broken preference, the relaxed round after an empty one walks through it
    if (bad && bad.zone.snag) {
      if (strict) {
        t.softRejects++;
        putBack();
        log("PLAN", `${what} found in ${box.ms}ms but ${bad.why} at ${fmt(route.nodes[bad.i])}, not taking it while there may be another way`);
        return null;
      }
      const through = bad;
      bad = zones.vet(route.nodes, t.zones.filter((zn) => !zn.snag), p, !info.final && strict);
      if (!bad) log("PLAN", `${what}: ${through.why} at ${fmt(route.nodes[through.i])}, but no way round it was found, walking through it`);
    }
    // only a later warp lands somewhere it can't (jungle: the 6th warp toward the edge landed in the bomb zone): the
    // warps before it are a leg part way when they get far enough
    const hopType = kind === "it" ? "IT" : "ETHERWARP";
    if (bad && kind !== "walk" && route.nodes[bad.i].type === hopType && bad.i >= 2) {
      const head = route.nodes.slice(0, bad.i);
      const end = head[head.length - 1];
      if (d3(p, opts.walk) - d3(end, opts.walk) >= PREFIX_GAIN) {
        log("PLAN", `${what}: ${bad.why}, taking the ${head.filter((n) => n.type === hopType).length} ${kind === "it" ? "teleports" : "warps"} before it (${(d3(p, opts.walk) - d3(end, opts.walk)).toFixed(0)} closer)`);
        Object.assign(route, makeRoute(head, { kind, purpose, ...info, target: kind === "it" ? supportAt(end) : end, final: false, label: `${info.label} (first ${kind === "it" ? "teleports" : "warps"})` }, from));
        bad = null;
      }
    }
    if (bad) {
      if (bad.zone.noVia) t.softRejects++;
      else markMiss(kind, target, MISS_MS, from);
      log("PLAN", `${what} found in ${box.ms}ms but ${bad.why} at ${fmt(route.nodes[bad.i])}, not taking it`);
      return null;
    }
    log("PLAN", `${what}${from ? " (next leg)" : ""} found in ${box.ms}ms (${describe(route)})${route.relaxed && purpose !== "manawalk" ? ", dead ends, doubling back and long walks allowed after an empty round" : ""}`);
    const frozeHere = t.frozenWalkAt && d3(from || p, t.frozenWalkAt) <= FROZEN_KEEP_WARPS && Date.now() - t.frozenWalkAt.at < FROZEN_KEEP_MS;
    if (frozeHere && kind === "ether" && purpose !== "better" && !info.keepWarps) log("PLAN", `${what}: a walk froze ${d3(from || p, t.frozenWalkAt).toFixed(1)} from here, keeping its warps as planned`);
    if (kind === "ether" && purpose !== "better" && !info.keepWarps && !frozeHere) return cutBackWalks(yield* mixInIt(yield* walkPastBackWarps(yield* walkShortWarps(yield* smoothDetours(route, from), info, from), from), from));
    return route;
  }

  function* price(cands) {
    const p = player.pos();
    const from = { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) };
    const targets = cands.map((c) => ({ x: Math.floor(c.x), y: c.y - 1, z: Math.floor(c.z) }));
    if (typeof nav.distancesAsync !== "function") return null;
    const box = { done: false };
    pathq.submit({ owner, kind: "price", log, maxMs: PRICE_QUERY_MS, start: () => nav.distancesAsync(from, targets, HOP_COST_CAP), onDone: (status, q, ms) => Object.assign(box, { done: true, status, ms, costs: status === "found" && q ? Array.from(q.costs() || []) : null }) });
    while (!box.done) yield;
    log("PLAN", `priced ${cands.length} hop spot(s) in ${box.ms}ms (${box.status})`);
    return box.costs;
  }

  // a stall is the walker snagging a corner, not a way that's gone: forgetting every kept route through one made each
  // later trip plan afresh round the far side (11-17 m143BC guardian stairs, jungle 25s -> 35-47s, then 2 fails)
  function vetKept(nodes, p, mem) {
    const bad = zones.vet(nodes, t.zones, p);
    if (!bad || !bad.zone.stall) return bad;
    const rest = zones.vet(nodes, t.zones.filter((zn) => !zn.stall), p);
    if (!rest) log("PLAN", `kept route (used ${mem.uses}x) ${bad.why} at ${fmt(nodes[bad.i])}: walking through it, a stall there costs seconds`);
    return rest;
  }

  // a kept route from here (checked again: zones, landings still standing)
  // a kept route that starts (or passes) up to FAR_JOIN off: a walk or warp onto it, then the route from there
  function* farJoin(purpose, p, hit) {
    const at = hit.nodes[0], label = `the start of a kept route ${hit.gap.toFixed(0)} off`;
    log("PLAN", `kept route ${hit.gap.toFixed(0)} off (its node ${hit.at}, ~${hit.cost.toFixed(1)}s with warps priced up, ${hit.route.uses}x used): planning the way onto it`);
    const warpTo = !walkOnlyAt(p) && !zones.blocking(t.zones, at, "noLand") ? () => ask(purpose, "ether", supportOf(at), { final: false, label, keepWarps: true }) : null;
    const conn = yield* walkFirst(() => ask(purpose, "walk", at, { final: false, label }), warpTo);
    if (!conn) {
      t.farSkip.add(hit.route);
      log("PLAN", "no way onto that kept route from here, planning instead");
      return null;
    }
    const route = makeRoute([...conn.nodes, ...keptJumps(hit.nodes)], { kind: "replay", label: "kept route", final: true, mem: hit.route, joinedFar: true });
    const bad = vetKept(route.nodes, p, hit.route);
    if (bad) {
      routemem.forget(hit.route);
      log("PLAN", `kept route from here dropped: ${bad.why}`);
      return null;
    }
    log("PLAN", `replaying a kept route from its node ${hit.at} after ${conn.nodes.length} nodes onto it (${describe(route)}, arrived in ${(hit.route.ms / 1000).toFixed(1)}s when kept)`);
    // joined from off the route the same warp-then-walk-back can be in it (11-14 17:15 from the loot spot)
    return yield* walkPastBackWarps(route);
  }

  function* replay(purpose, from) {
    const p = from || player.pos();
    const lost = exploreLost();
    if (lost) {
      t.exploring = false;
      t.exploreBack = true;
      log("PLAN", `the fresh look ${lost}: back onto the kept route it looked past (${(t.explored.ms / 1000).toFixed(1)}s when kept)`);
    }
    if (t.exploring || missed("replay", opts.walk, from)) return null;
    // far off a kept route only on the trip's first round from where we stand (later rounds are mid-trip), or right
    // after a fresh look gave up
    const far = !from && purpose === "main" && ((t.rounds === 0 && !t.route) || t.exploreBack);
    if (far) t.exploreBack = false;
    routemem.setWarpCost(warpPenalty());
    const hit = routemem.find(opts.walk, p, landable, log, GOAL_SLACK, { far, skip: t.farSkip });
    if (!hit) return null;
    if (hit.gap > routemem.JOIN_RANGE) return yield* farJoin(purpose, p, hit);
    // a slow kept route is always replayed first, so a faster way is never found: plan afresh once instead, and the
    // faster of the two is what's kept (00:13 divan: a 19-warp 38.6s zigzag replaced the 10.4s one after a reload)
    const straight = d3(hit.nodes[0], opts.walk);
    // explored holds the warp price it was looked past under (true: before 11-11), so a new price looks again once
    const exploreBps = manaInHand() ? EXPLORE_BPS_FULL : EXPLORE_BPS;
    const prices = Array.isArray(hit.route.explored) ? hit.route.explored : typeof hit.route.explored === "number" ? [hit.route.explored] : [];
    const lobby = serverId();
    const exploreKey = `${lobby}|${Math.round(opts.walk.x)},${Math.round(opts.walk.y)},${Math.round(opts.walk.z)}`;
    const explores = EXPLORED.get(exploreKey) || 0;
    if (!from && opts.slowExplore !== false && !prices.includes(warpPenalty()) && explores < EXPLORE_PER_LOBBY && hit.route.ms / 1000 > straight / exploreBps) {
      hit.route.explored = prices.concat(warpPenalty());
      EXPLORED.set(exploreKey, explores + 1);
      t.lookedPast = hit.route;
      t.explored = hit.route;
      t.exploring = true;
      log("PLAN", `kept route took ${(hit.route.ms / 1000).toFixed(1)}s for ${straight.toFixed(0)} blocks, slower than ${exploreBps} b/s: planning afresh once to look for a faster one`);
      return null;
    }
    if (!from && purpose === "main" && t.rounds === 0 && hit.at === 0 && hit.route.uses % EXPLORE_EVERY === 0 && routemem.poolSize(hit.route) < routemem.POOL_MAX) {
      const aside = yield* stepAside(p);
      if (aside) {
        t.explored = hit.route;
        t.exploring = true;
        log("PLAN", `kept route used ${hit.route.uses}x: a few steps aside, then planning afresh for another way to keep`);
        return aside;
      }
    }
    const route = makeRoute(keptJumps(hit.nodes), { kind: "replay", label: "kept route", final: true, mem: hit.route }, from);
    const bad = vetKept(route.nodes, p, hit.route);
    if (bad) {
      routemem.forget(hit.route);
      log("PLAN", `kept route from here dropped: ${bad.why}`);
      return null;
    }
    log("PLAN", `replaying a kept route from its node ${hit.at} (${describe(route)}, used ${hit.route.uses}x, arrived in ${(hit.route.ms / 1000).toFixed(1)}s when kept)`);
    return yield* walkPastBackWarps(yield* walkShortWarps(route, { label: "kept route", final: true, mem: hit.route }, from), from);
  }

  function exploreLost() {
    if (!t.exploring || !t.explored || opts.distance() <= EXPLORE_BACK_MIN) return null;
    if (t.rounds > 0) return `found no route from ${fmt(player.pos())}`;
    const s = (Date.now() - t.startedAt) / 1000;
    return s > t.explored.ms / 1000 + EXPLORE_BEHIND_S ? `is ${s.toFixed(1)}s in and still ${opts.distance().toFixed(0)} out` : null;
  }

  function* stepAside(p) {
    const turn = Math.random() * Math.PI * 2;
    for (let k = 0; k < ASIDE_TRIES; k++) {
      const angle = turn + (k * Math.PI * 2) / ASIDE_TRIES, out = ASIDE_MIN + Math.random() * (ASIDE_MAX - ASIDE_MIN);
      const q = { x: p.x + Math.cos(angle) * out, y: p.y, z: p.z + Math.sin(angle) * out };
      const b = supportAt(q);
      if (!world.isSolid(b) || world.isSolid({ x: b.x, y: b.y + 1, z: b.z }) || world.isSolid({ x: b.x, y: b.y + 2, z: b.z })) continue;
      if (walkOnlyAt(q) || zones.blocking(t.zones, q, "noVia")) continue;
      return yield* ask("main", "walk", q, { final: false, label: "a few steps aside" });
    }
    return null;
  }

  // where along the way the next leg should head, from the recorded terrain: the furthest point of the search's path
  // that's loaded and within FRONTIER_MAX
  // one search per trip: later legs carry on along the same path while they start near it
  function cachedPath(p, goal = opts.walk) {
    const own = t.coarse && Date.now() - t.coarse.at <= COARSE_KEEP_MS && d3(t.coarse.goal || opts.walk, goal) <= GOAL_SLACK ? joinPath(t.coarse, p) : null;
    if (own) return own;
    // an earlier trip's search to the same goal under the same zones
    for (const c of coarseKept) {
      if (c.ahead || c.zonesKey !== t.zonesKey || d3(c.goal, goal) > GOAL_SLACK) continue;
      const rest = joinPath(c, p);
      if (!rest) continue;
      t.coarse = { ...c, at: Date.now() };
      log("TERRAIN", `reusing a search kept this lobby (${rest.length} steps from here)`);
      return rest;
    }
    // planned ahead toward the area's scanner point: only from its start, and only for this leg
    if (goal !== opts.walk) return null;
    for (const c of coarseKept) {
      if (!c.ahead || d3(c.goal, opts.walk) > AHEAD_GOAL_SLACK || flat(c.nodes[0], p) > COARSE_JOIN || Math.abs(c.nodes[0].y - p.y) > 6) continue;
      const rest = joinPath(c, p);
      if (!rest) continue;
      log("TERRAIN", `using a path planned ahead from the nucleus (${rest.length} steps, toward the scanner point ${d3(c.goal, opts.walk).toFixed(0)} from the goal)`);
      return rest;
    }
    return null;
  }

  function keepPath(c, goal = opts.walk) {
    const g = { x: goal.x, y: goal.y, z: goal.z };
    t.coarse = { ...c, goal: g };
    const kept = { ...c, goal: g, zonesKey: t.zonesKey };
    const same = coarseKept.findIndex((k) => !k.ahead && k.zonesKey === kept.zonesKey && d3(k.goal, kept.goal) <= 2.5 && flat(k.nodes[0], c.nodes[0]) <= COARSE_JOIN);
    if (same >= 0) coarseKept.splice(same, 1);
    coarseKept.push(kept);
    if (coarseKept.length > COARSE_KEPT_MAX) coarseKept.shift();
  }

  function forgetPaths() {
    t.coarse = null;
    const way = coarseGoal(player.pos());
    for (let i = coarseKept.length - 1; i >= 0; i--) if (d3(coarseKept[i].goal, opts.walk) <= (coarseKept[i].ahead ? AHEAD_GOAL_SLACK : GOAL_SLACK) || d3(coarseKept[i].goal, way) <= GOAL_SLACK) coarseKept.splice(i, 1);
  }

  function joinPath(c, p) {
    let best = -1, bd = COARSE_JOIN;
    c.nodes.forEach((n, i) => {
      const dd = flat(n, p);
      if (dd <= bd && Math.abs(n.y - p.y) <= 6) {
        bd = dd;
        best = i;
      }
    });
    if (best < 0) return null;
    // near the end of a path that never reached the goal (it ran out of time): search again from here
    const rest = c.nodes.slice(best);
    if (!c.reached && d3(rest[rest.length - 1], p) < FRONTIER_MIN) return null;
    return rest;
  }

  // with the goal inside a no-landing box that has a way in, the recorded blocks are searched toward that way in: 11-12
  // jungle searched toward the guardian, warped onto the temple's walled east side and stood 10-13s with no route
  function coarseGoal(p) {
    const s = opts.walk;
    // the way in isn't loaded from the nucleus (11-12: the first plan then warped onto the walled east side every trip)
    const a = (opts.approach && opts.approach()) || (opts.approachPoint && opts.approachPoint());
    if (!a || approachBad(a) || t.approachDone) return s;
    const lp = { x: opts.landing().x + 0.5, y: opts.landing().y + 1, z: opts.landing().z + 0.5 };
    const zn = t.zones.find((z) => z.noLand && z.kind === "box" && (zones.contains(z, s) || zones.contains(z, lp)));
    const ap = { x: a.x + 0.5, y: a.y + 1, z: a.z + 0.5 };
    if (!zn || zones.contains(zn, p) || d3(ap, p) <= EDGE_REACHED) return s;
    if (!t.coarseApproachLogged) log("TERRAIN", `searching toward the way into ${zn.name} ${fmt(a)}, not the goal inside it`);
    t.coarseApproachLogged = true;
    return ap;
  }

  function* coarse(from) {
    if (!terrain.keep(log)) return null;
    const p = from || player.pos(), s = coarseGoal(p);
    let nodes = cachedPath(p, s);
    if (!nodes) {
      const job = terrain.search(p, s, avoidWalk, log);
      if (!job) return null;
      const began = Date.now();
      let res;
      while (!(res = job.step(SLICE_MS))) {
        if (Date.now() - began > TERRAIN_MAX_MS) {
          job.stop();
          res = job.step(0);
          break;
        }
        yield;
      }
      log("TERRAIN", `search ${res.reached ? "reached the goal" : "got as close as the recorded blocks go"}: ${res.nodes.length} steps, ${res.expanded} looked at in ${Date.now() - began}ms${res.why ? ` (${res.why})` : ""}`);
      nodes = res.nodes;
      if (nodes.length) keepPath({ nodes, reached: res.reached, at: Date.now() }, s);
    }
    const res = { nodes };
    let pick = null, walked = 0;
    for (let i = 1; i < res.nodes.length; i++) {
      walked += d3(res.nodes[i - 1], res.nodes[i]);
      if (walked > 2 * FRONTIER_MAX) break;
      const n = res.nodes[i];
      // a point whose straight line clips the den would only get a planner route through it
      if (d3(n, p) <= FRONTIER_MAX && !unloaded({ x: n.x, y: n.y - 1, z: n.z }) && !walkCrosses(p, n)) pick = n;
    }
    if (!pick || d3(pick, p) < FRONTIER_MIN || flat(pick, s) >= flat(p, s)) return null;
    // the recorded blocks run through the caves: heading down there for a goal far above is the long way (22:53 goblin,
    // king y84 to the den roof y135: search points at y77, 66, 69, then a 9-warp route back out, 25s)
    if (s.y - p.y > GOAL_ABOVE && pick.y < p.y - DOWN_FOR_UP) {
      if (!t.downSkipped) log("TERRAIN", `search point ${fmt(pick)} heads down for a goal ${(s.y - p.y).toFixed(0)} above, hopping toward it instead`);
      t.downSkipped = true;
      return null;
    }
    return { x: pick.x, y: pick.y, z: pick.z, label: "terrain search point" };
  }

  // the old hop scan: open floors in a fan along the straight line plus rings around the goal and spots around a
  // den in the way, priced together off-thread. the walkable ones that make progress first
  function* fanScan() {
    const s = opts.walk, p = player.pos();
    const dx = s.x - p.x, dz = s.z - p.z, fl = Math.hypot(dx, dz);
    if (fl < 1) return { walk: [], warp: [], found: 0 };
    const ux = dx / fl, uz = dz / fl;
    const wide = t.widen > 0;
    const laterals = wide ? SAMPLE_LATERAL.concat(WIDE_LATERAL) : SAMPLE_LATERAL;
    const rings = wide ? GOAL_RINGS.concat(WIDE_RINGS) : GOAL_RINGS;
    const tasks = [];
    for (let along = SAMPLE_STEP; along <= Math.min(SAMPLE_MAX, fl - 8); along += SAMPLE_STEP) {
      // heights follow a line from ours to the goal's, so a walk that starts high works down instead of staying up top
      const y0 = p.y + (s.y - p.y) * (along / fl);
      for (const side of laterals) tasks.push({ x: p.x + ux * along - uz * side, z: p.z + uz * along + ux * side, y0, label: `${along} out${side ? ` ${side > 0 ? "+" : ""}${side}` : ""}` });
    }
    // the den or a dead end on the straight line: spots past its edge on either side
    const den = t.zones.filter((zn) => (zn.noWalk || zn.noVia) && zn.kind === "cyl" && zones.entry(p, s, zn) !== null).sort((a, b) => zones.entry(p, s, a) - zones.entry(p, s, b))[0];
    if (den) {
      const k = Math.max(0, Math.min(1, ((den.x - p.x) * ux + (den.z - p.z) * uz) / fl));
      const y0 = p.y + (s.y - p.y) * k;
      for (const side of [-1, 1]) {
        for (const extra of [0, DETOUR_MARGIN]) {
          const off = den.r + DETOUR_MARGIN + extra;
          tasks.push({ x: den.x - uz * side * off, z: den.z + ux * side * off, y0, label: `around ${den.name} ${side > 0 ? "+" : "-"}${off}`, around: true });
        }
      }
    }
    for (const r of rings) {
      if (fl <= r + 8) continue;
      for (let a = 0; a < 8; a++) tasks.push({ x: s.x + Math.cos(a * Math.PI / 4) * r, z: s.z + Math.sin(a * Math.PI / 4) * r, y0: s.y, label: `goal ring ${r}` });
    }
    const minFeet = Math.min(Math.floor(s.y), Math.floor(p.y)) - MAX_BELOW_GOAL, windowY = SAMPLE_WINDOW_Y * (1 + t.widen);
    const found = [];
    let i = 0, avoided = 0, ticks = 0;
    while (i < tasks.length) {
      const until = Date.now() + SLICE_MS;
      while (i < tasks.length && Date.now() < until) {
        const c = tasks[i++];
        const spot = openFloor(Math.floor(c.x), Math.floor(c.z), Math.floor(c.y0), minFeet, windowY);
        if (!spot || flat(spot, s) < 8 || found.some((f) => flat(f, spot) < SAME_SPOT)) continue;
        if (avoidWalk(spot) || walkCrosses(p, spot)) {
          avoided++;
          continue;
        }
        found.push({ x: spot.x, y: spot.y, z: spot.z, label: c.label, gain: fl - flat(spot, s), around: !!c.around });
      }
      ticks++;
      if (i < tasks.length) yield;
    }
    // spots around the den or a dead end gain little but are the way round: always priced
    const around = found.filter((c) => c.around && c.gain > 0);
    const sampled = around.concat(found.filter((c) => !c.around && c.gain > 0).sort((a, b) => b.gain - a.gain).slice(0, MAX_PRICED - around.length));
    log("PLAN", `hop scan from ${fmt(p)}${wide ? ` (wider #${t.widen})` : ""}: ${found.length} open spot(s) over ${ticks} tick(s)${avoided ? `, ${avoided} dropped near ${den ? den.name : "a zone"}` : ""}`);
    if (!sampled.length) return { walk: [], warp: [], found: found.length };
    const costs = yield* price(sampled);
    sampled.forEach((c, k) => (c.cost = costs ? costs[k] : undefined));
    // spots walking can't reach may still be a warp away: the furthest the planner can reach (most progress first)
    const warp = sampled.filter((c) => d3(c, p) <= ETHER_HOP_RANGE && c.gain >= MIN_ETHER_HOP_GAIN && !zones.blocking(t.zones, c, "noLand") && !zones.blocking(t.zones, c, "noVia")).slice(0, ETHER_HOP_TRIES);
    let walk;
    if (!costs) walk = sampled.filter((c) => d3(c, p) <= 60);
    else {
      walk = sampled.filter((c) => c.cost >= 0 && c.cost <= c.gain * MAX_COST_PER_GAIN);
      if (!walk.length) walk = sampled.filter((c) => c.cost >= 0).sort((a, b) => a.cost / a.gain - b.cost / b.gain);
      log("PLAN", `hop prices: ${sampled.filter((c) => c.cost >= 0).slice(0, 8).map((c) => `${c.label}: cost ${c.cost.toFixed(0)} for ${c.gain.toFixed(0)} closer`).join(", ") || "none reachable"}`);
    }
    // with the den or a dead end on the line, the spots around it go first
    walk.sort((a, b) => (b.around ? 1 : 0) - (a.around ? 1 : 0));
    return { walk: walk.slice(0, HOP_TRIES), warp, found: found.length };
  }

  // one planning round from where we are: a kept route, then straight to the goal (walking, warps if it winds), then a leg
  // part way (terrain search, then the hop scan). purpose: main (we're waiting on it), ahead (the current leg is
  // nearly done), better (we're walking: would warping the rest be quicker)
  // from: plan as if standing there (the next leg, from where the current one ends); no hop scan or bare walk then,
  // they look at what's loaded around us
  // a walk from here while we wait on mana at a warp: to the goal, or part way along the terrain search
  function* manaWalkRound() {
    const p = player.pos(), s = opts.walk;
    if (flat(p, s) <= WALK_PLAN_RANGE && !unloaded(s) && !missed("walk", s)) {
      const r = yield* ask("manawalk", "walk", s, { final: true, label: "the goal" });
      if (r) return r;
    }
    const f = yield* coarse();
    if (f && !missed("walk", f)) return yield* ask("manawalk", "walk", f, { final: false, label: f.label });
    return null;
  }

  // other blocks as good as the goal's landing, nearest first, a few a round (misses rotate the rest in). bal 11-04:
  // of the ledge row only 653 77 367 could be warped onto, and runs aiming at 654/655 wandered the roof for 77s
  function* warpAlternates(purpose, from, p) {
    if (!opts.landings) return null;
    let tries = 0;
    for (const L of opts.landings()) {
      if (tries >= ALT_LANDING_TRIES) break;
      if (unloaded(L) || OPEN_BLOCK.test(world.blockAt(L.x, L.y, L.z)) || d3(L, p) > PLANNER_RANGE || missed("ether", L, from)) continue;
      if (zones.blocking(t.zones, { x: L.x + 0.5, y: L.y + 1, z: L.z + 0.5 }, "noLand")) continue;
      // the block we stand on: a route onto it ends where it started
      if (Math.floor(p.x) === L.x && Math.floor(p.z) === L.z && Math.abs(p.y - L.y - 1) < 1) continue;
      tries++;
      const r = yield* ask(purpose, "ether", L, { final: false, label: "another landing by the goal" }, from);
      if (r) return r;
    }
    return null;
  }

  function* round(purpose, from) {
    if (purpose === "manawalk") return yield* manaWalkRound();
    if (purpose === "shortcut") return yield* shortcutRound();
    if (purpose === "main") t.softRejects = 0;
    const p = from || player.pos(), s = opts.walk, d = flat(p, s);
    const warps = !walkOnlyAt(p);
    // 20:30 goblin: a kept route's walk dropped ~30 into a cave by the nucleus, and every plan from the bottom went
    // deeper (y 74, 57, 46, 42) until it stood still at y 45 taking damage. one warp straight back up comes first
    if (purpose === "main" && !from && t.fellFrom) {
      const f = t.fellFrom;
      t.fellFrom = null;
      // 23:29 precursor fell ~41 straight down, past RETREAT_MAX, and wandered the caves 100s
      if (warps && p.y < f.y - FALL_DY && d3(p, f) <= FALL_BACK_MAX) {
        const r = yield* ask(purpose, "ether", supportOf(f), { final: false, label: "back up where we fell from", keepWarps: true });
        if (r) {
          log("PLAN", `fell to ${fmt(p)}: warping back up to ${fmt(f)} first`);
          return r;
        }
      }
    }
    const warpGoal = function* () {
      let edged = false, asked = 0;
      // a landing we can't ask about here goes on to the next, not ends the list (15:20 divan: the first keeper spot
      // was 88-112 out, past range, every round, and the 7 others in range were never asked)
      for (let k = 0; k < LANDING_LOOK && asked < LANDING_ASKS; k++) {
        const L = warpTarget(from);
        edged = !!(L && L.edge);
        if (!L) break;
        // after an empty round the way in is asked a little past the usual range (11-12: stood 18s at 91.2 out of it)
        const range = L.edge && t.rounds >= 1 ? PLANNER_RANGE * EDGE_RANGE_STRETCH : PLANNER_RANGE;
        if (!(missed("ether", L, from) || (L.edge && (unloaded(L) || d3(L, p) > range)))) {
          asked++;
          const r = yield* ask(purpose, "ether", L, { final: !L.edge, label: L.edge ? L.label : "the goal" }, from);
          if (r) return r;
          if (from) break;
        }
        if (L.edge || !(opts.nextLanding && opts.nextLanding())) break;
      }
      return purpose === "better" || edged ? null : yield* warpAlternates(purpose, from, p);
    };
    if (purpose !== "better" && !t.finishByIt && !(t.route && t.route.kind === "replay" && !from)) {
      const r = yield* replay(purpose, from);
      if (r) return r.kind === "replay" ? cutBackWalks(yield* mixInIt(yield* smoothDetours(r, from), from)) : r;
    }
    if (purpose === "better") return warps ? yield* warpGoal() : null;
    if (purpose === "main" && !from && warps && t.rounds === 0 && !t.exitTried) {
      t.exitTried = true;
      const ex = yield* keptExit(purpose);
      if (ex) return ex;
    }
    const walkable = d <= WALK_PLAN_RANGE && !unloaded(s) && !missed("walk", s, from);
    const goalSupport = supportAt(s);
    const itOpen = itAt(p) && itCheap(p, s);
    if (itAt(p) && !itOpen && !t.itClosedLogged) {
      log("PLAN", `no instant transmission to the goal: ${d3(p, s).toFixed(0)} out (over ${IT_SHORT}) and the straight line there isn't open`);
      t.itClosedLogged = true;
    }
    // with a route already in hand the IT planner gets a short wait: 96% of its routes come in under 300ms, its misses
    // ran the full 3s (goblin den roof 11-17: a 45ms warp route stood 3s behind one, then a blind IT failed 4-6s)
    const itGoal = itOpen ? function* (best) {
      const info = { final: true, label: "the goal", maxMs: best ? IT_WAIT_WITH_ROUTE_MS : 0 };
      const planned = missed("it", goalSupport, from) ? null : yield* ask(purpose, "it", goalSupport, info, from);
      if (planned) return planned;
      if (best && info.status === "timeout") {
        log("PLAN", `no instant transmission route to the goal within ${IT_WAIT_WITH_ROUTE_MS}ms, taking the ${best.warps ? "warp" : "walk"} in hand`);
        return null;
      }
      const bad = blindBadAt(from || p, goalSupport);
      if (bad) {
        if (!t.blindBadLogged) log("PLAN", `no instant transmission for the whole trip: one from ${fmt(bad.from)} to here gave up this lobby`);
        t.blindBadLogged = true;
        return null;
      }
      return blindIt(from);
    } : null;
    const toGoal = yield* walkFirst(walkable ? () => ask(purpose, "walk", s, { final: true, label: "the goal" }, from) : null, warps ? warpGoal : null, itGoal);
    if (toGoal) return toGoal;
    const f = yield* coarse(from);
    if (f) {
      // a walk that missed there doesn't rule out a warp, nor the other way round
      const fs = { x: Math.floor(f.x), y: Math.floor(f.y) - 1, z: Math.floor(f.z) };
      const walkF = () => (!missed("walk", f, from) ? ask(purpose, "walk", f, { final: false, label: f.label }, from) : (function* () { return null; })());
      const warpF = warps && !missed("ether", fs, from) && !zones.blocking(t.zones, f, "noLand") ? () => ask(purpose, "ether", fs, { final: false, label: f.label }, from) : null;
      const itF = itAt(p) && itCheap(p, f) && !missed("it", fs, from) && !zones.blocking(t.zones, f, "noLand") ? () => ask(purpose, "it", fs, { final: false, label: f.label }, from) : null;
      const r = yield* walkFirst(walkF, warpF, itF);
      if (r) return r;
    }
    if (from) return null;
    // near straight walks, then warps, then walks that wind (goblin 11-03: a 2.4/block walk dived into the caves)
    const hops = yield* fanScan();
    const good = (c) => c.cost === undefined || c.cost <= c.gain * GOOD_HOP_COST;
    const hopWalk = function* (c) {
      return missed("walk", c) ? null : yield* ask(purpose, "walk", c, { final: false, label: `${c.label} spot` });
    };
    for (const c of hops.walk.filter(good)) {
      const r = yield* hopWalk(c);
      if (r) return r;
    }
    for (const c of warps ? hops.warp : []) {
      const cs = { x: Math.floor(c.x), y: c.y - 1, z: Math.floor(c.z) };
      if (itAt(p) && itCheap(p, c) && !missed("it", cs)) {
        const r = yield* ask(purpose, "it", cs, { final: false, label: `${c.label} spot` });
        if (r) return r;
      }
      if (missed("ether", cs)) continue;
      const r = yield* ask(purpose, "ether", cs, { final: false, label: `${c.label} spot` });
      if (r) return r;
    }
    for (const c of hops.walk.filter((c) => !good(c))) {
      const r = yield* hopWalk(c);
      if (r) return r;
    }
    const stuckHere = t.rounds >= STUCK_ROUNDS || (t.unstandable && d3(t.unstandable, p) < 1);
    if (purpose === "main" && t.rounds >= 1 && (stuckHere || !(t.foundFrom && d3(t.foundFrom, p) < RETREAT_MIN))) {
      const r = yield* retreat(p);
      if (r) return r;
    }
    // nothing loaded ahead to stand on: nav.walkTo a bare point, its own planner walks into the unknown
    if (purpose === "main" && !hops.found && d > BARE_HOP) {
      const k = BARE_HOP / d;
      const bare = { x: p.x + (s.x - p.x) * k, y: p.y, z: p.z + (s.z - p.z) * k };
      if (!walkCrosses(p, bare) && !missed("bare", bare)) {
        markMiss("bare", bare);
        return { kind: "bare", label: "bare 100 hop", final: false, nodes: [p, bare], segs: [{ kind: "bare", target: bare }], length: BARE_HOP, warps: 0, est: BARE_HOP / WALK_BPS };
      }
    }
    return null;
  }

  // the walk under way: its furthest node one warp could reach that cuts out SHORTCUT_MIN of weighted walking
  function shortcutCandidate(sg, p) {
    let i0 = 0, bd = Infinity;
    sg.nodes.forEach((n, i) => {
      const d = d3(n, p);
      if (d < bd) {
        bd = d;
        i0 = i;
      }
    });
    const ahead = [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, ...sg.nodes.slice(i0 + 1)];
    const cost = walkCosts(ahead);
    t.shortcutTried = t.shortcutTried || {};
    const open = [];
    for (let k = 2; k < ahead.length; k++) {
      const n = ahead[k], straight = d3(p, n), cut = cost[k] - straight;
      if (straight > SHORTCUT_RANGE || straight < MIN_WARP_HOP || cut < SHORTCUT_MIN) continue;
      const b = supportOf(n);
      if (t.shortcutTried[`${b.x},${b.y},${b.z}`] || unloaded(b) || walkOnlyAt(n) || zones.blocking(t.zones, n, "noLand") || zones.blocking(t.zones, n, "noVia")) continue;
      open.push({ k: i0 + k, node: n, block: b, cut, straight, walked: cost[k] });
    }
    const inSight = typeof etherwarp.canReach === "function" ? open.slice(-SHORTCUT_SIGHT_CHECKS).reverse().find((c) => etherwarp.canReach(c.block.x, c.block.y, c.block.z)) : null;
    return inSight || open[open.length - 1] || null;
  }

  // a warp landing within NEAR_LANDING of a node of the walk ahead that cuts SHORTCUT_MIN: { k, node, cut, ... }
  function onWalkAhead(sg, p, w) {
    let i0 = 0, bd = Infinity;
    sg.nodes.forEach((n, i) => {
      const d = d3(n, p);
      if (d < bd) {
        bd = d;
        i0 = i;
      }
    });
    const ahead = [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, ...sg.nodes.slice(i0 + 1)];
    const cost = walkCosts(ahead);
    let best = null;
    for (let k = 2; k < ahead.length; k++) {
      if (d3(ahead[k], w) > NEAR_LANDING) continue;
      const straight = d3(p, ahead[k]), cut = cost[k] - straight;
      if (straight >= MIN_WARP_HOP && cut >= SHORTCUT_MIN) best = { k: i0 + k, node: ahead[k], block: supportOf(w), cut, straight, walked: cost[k] };
    }
    return best;
  }

  // the route left from the piece under way: its nodes in order, warp and IT landings included
  function restNodes(r) {
    const out = [];
    for (let k = t.seg; k < r.segs.length; k++) {
      const x = r.segs[k];
      if (x.kind === "warp") out.push(x.node);
      else if ((x.kind === "walk" || x.kind === "it") && x.nodes) out.push(...x.nodes);
      else return null;
    }
    return out;
  }

  function skipAhead(p) {
    const r = t.route;
    if (typeof etherwarp.canReach !== "function" || r.kind === "it" || r.kind === "bare" || r.manaWalk || walkOnly()) return false;
    if (manaLeft() < manaCost() * (1 + MANA_RESERVE_WARPS)) return false;
    const left = restNodes(r);
    if (!left || left.length < 2) return false;
    const rest = [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, ...left];
    const warp = ETHER_S + warpPenalty();
    // which piece each node belongs to: a walk's nodes share one, every warp and IT landing starts its own
    const hop = (q) => q.type === "ETHERWARP" || q.type === "IT";
    const piece = [0];
    for (let k = 1; k < rest.length; k++) piece.push(piece[k - 1] + (hop(rest[k]) || k === 1 || hop(rest[k - 1]) ? 1 : 0));
    const checked = [];
    let best = null;
    for (let k = rest.length - 1; k >= 2 && checked.length < SKIP_SIGHT_CHECKS; k--) {
      const n = rest[k], straight = d3(p, n);
      if (straight > SKIP_RANGE || straight < SKIP_MIN_HOP) continue;
      const span = rest.slice(0, k + 1);
      const save = estimate(span) + span.filter((q) => q.type === "ETHERWARP").length * warpPenalty() - warp + Math.max(0, piece[k] - 1) * SKIP_PIECE_S;
      if (save < SKIP_MIN_S) continue;
      const b = n.block || supportOf(n);
      if (unloaded(b) || walkOnlyAt(n) || zones.blocking(t.zones, n, "noLand") || zones.blocking(t.zones, n, "noVia")) continue;
      if (checked.some((q) => d3(q, n) < SKIP_SIGHT_APART)) continue;
      checked.push(n);
      if (!best || save > best) best = save;
      if (!etherwarp.canReach(b.x, b.y, b.z)) continue;
      const landing = { x: n.x, y: n.y, z: n.z, block: b, type: "ETHERWARP" };
      const route = makeRoute([rest[0], landing, ...rest.slice(k + 1)], { kind: r.kind, purpose: r.purpose, target: r.target, label: r.label, final: r.final, mem: r.mem, longWay: r.longWay, blind: r.blind });
      if (zones.vet(route.nodes, t.zones, p, !route.final)) continue;
      route.relaxed = r.relaxed;
      if (route.segs[0]) route.segs[0].skipChecked = true;
      const pieces = r.segs.length - t.seg - (route.segs.length - 1);
      const next = t.next, tries = t.nextTries;
      log("ROUTE", `skip-ahead: one warp onto ${fmt(b)} (${straight.toFixed(0)} straight) instead of ${k - 1} node(s)/${Math.max(1, pieces)} piece(s) of ${r.label}, ~${save.toFixed(1)}s quicker`);
      startRoute(route);
      t.next = next;
      t.nextTries = tries;
      t.acct.skips = (t.acct.skips || 0) + 1;
      return true;
    }
    if (checked.length) log("ROUTE", `skip-ahead from ${fmt(p)}: none of ${checked.length} node(s) worth it (up to ~${best.toFixed(1)}s) in sight`);
    return false;
  }

  // one warp onto the candidate, the rest of the route as it was after it
  function* shortcutRound() {
    const r = t.route, sg = r && r.segs[t.seg];
    if (!sg || sg.kind !== "walk") return null;
    const p = player.pos();
    const c = shortcutCandidate(sg, p);
    if (!c) return null;
    t.shortcutTried[`${c.block.x},${c.block.y},${c.block.z}`] = true;
    const box = { done: false };
    pathq.submit({ owner, kind: "shortcut", log, maxMs: ETHER_QUERY_MS, priority: 1, start: () => etherwarp.findPathAsync(null, c.block, { etherOnly: true, budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q, ms) => Object.assign(box, { done: true, status, ms, nodes: status === "found" && q ? Array.from(q.result() || []) : null }) });
    while (!box.done) yield;
    const warps = (box.nodes || []).filter((n) => n.type === "ETHERWARP");
    let what = `shortcut onto ${fmt(c.block)} (cuts ${c.cut.toFixed(0)} of ${c.walked.toFixed(0)} weighted walking for ${c.straight.toFixed(0)} straight)`;
    if (warps.length !== 1 || d3(warps[0], c.node) > NEAR_LANDING) {
      // more than one warp to get there: its first one still cuts the walk when it lands back on it further along
      // (11-03: 127 of 133 shortcuts turned down as 2-4 warps)
      const on = warps.length ? onWalkAhead(sg, p, warps[0]) : null;
      if (!on) {
        log("PLAN", `no ${what}: ${warps.length ? `${warps.length} warps, the first lands off the walk` : box.status} after ${box.ms}ms`);
        return null;
      }
      const aimed = c.block;
      Object.assign(c, on);
      what = `shortcut onto ${fmt(on.block)}, the first of ${warps.length} warps toward ${fmt(aimed)} (cuts ${on.cut.toFixed(0)} of ${on.walked.toFixed(0)} weighted walking for ${on.straight.toFixed(0)} straight)`;
    }
    const rest = [];
    for (let k = t.seg + 1; k < r.segs.length; k++) {
      const x = r.segs[k];
      if (x.kind === "warp") rest.push(x.node);
      else if (x.kind === "walk") rest.push(...x.nodes);
      else return null;
    }
    const landing = { ...warps[0], block: warps[0].block || supportOf(warps[0]), type: "ETHERWARP" };
    if (zones.vet([landing], t.zones, p)) return null;
    const nodes = [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, landing, ...sg.nodes.slice(c.k + 1), ...rest];
    const route = makeRoute(nodes, { kind: r.kind, purpose: "shortcut", target: r.target, label: r.label, final: r.final, mem: r.mem, longWay: r.longWay });
    route.relaxed = r.relaxed;
    route.cutNote = what;
    return route;
  }

  // back to a spot we stood on a little way back (a warp, else a walk), the spot here kept out of from now on
  function* retreat(p) {
    t.retreats = t.retreats || [];
    // never back to (or near) a spot we were stuck at this trip (20:15 goblin: two spots 6 apart, back and forth 14s)
    t.stuckSpots = t.stuckSpots || [];
    t.stuckSpots.push({ x: p.x, y: p.y, z: p.z });
    for (let i = TRAIL.length - 1; i >= 0 && t.retreats.length < RETREAT_TRIES; i--) {
      const n = TRAIL[i], d = d3(n, p);
      if (d < RETREAT_MIN || d > RETREAT_MAX || t.retreats.some((r) => d3(r, n) < TRAIL_STEP)) continue;
      if (t.stuckSpots.some((q) => d3(q, n) < RETREAT_CLEAR)) continue;
      t.retreats.push(n);
      const label = "back where we stood";
      const sup = supportOf(n);
      const r = (yield* ask("main", "ether", sup, { final: false, label })) || (yield* ask("main", "walk", n, { final: false, label }));
      if (!r) continue;
      // the planner not starting from where we stand says nothing about the place: no dead end for that, unless the
      // rounds here came up empty too (22:03 goblin: the same pocket entered from 10 off a dead end, three trips)
      // nor after a warp that didn't land (22:42 divan: three steps back along the tunnel to (681, 113, 503) kept it out
      // for the lobby, though the first trip there arrived by it in 24.6s)
      const missed = t.warpMiss && Date.now() - t.warpMiss.at < WARP_MISS_KEEP_MS;
      if (missed || (t.unstandable && d3(t.unstandable, p) < 1 && t.rounds < STUCK_ROUNDS)) {
        log("PLAN", `${missed ? `a warp didn't land, nothing on from ${fmt(p)}` : `the warp planner can't start from ${fmt(p)}`}: going back ${d.toFixed(0)} to ${fmt(n)}, where we stood before (no dead end kept)`);
        return r;
      }
      if (zones.learnDeadEnd(p)) {
        refreshZones(true);
        forgetPaths();
      }
      log("PLAN", `nothing on from ${fmt(p)}: going back ${d.toFixed(0)} to ${fmt(n)}, where we stood before, and keeping out of here for the lobby`);
      return r;
    }
    return null;
  }

  function noteTrail() {
    const p = player.pos(), last = TRAIL[TRAIL.length - 1];
    if (!player.onGround() || (last && d3(last, p) < TRAIL_STEP)) return;
    TRAIL.push({ x: p.x, y: p.y, z: p.z });
    if (TRAIL.length > TRAIL_MAX) TRAIL.shift();
  }

  // how far under the walk we are: the lower end of its nearest stretch (flat), so a planned drop isn't a fall
  function belowWalk(nodes, p) {
    if (nodes.length < 2) return 0;
    let low = 0, bd = Infinity;
    for (let i = 1; i < nodes.length; i++) {
      const d = offRoute([nodes[i - 1], nodes[i]], p);
      if (d < bd) {
        bd = d;
        low = Math.min(nodes[i - 1].y, nodes[i].y);
      }
    }
    return low - p.y;
  }

  function startPlanner(purpose, from) {
    t.planner = { purpose, gen: round(purpose, from), startedAt: Date.now(), for: t.route };
  }

  function stepPlanner() {
    const pl = t.planner;
    if (!pl) return;
    const st = pl.gen.next();
    if (!st.done) return;
    t.planner = null;
    deliver(st.value, pl.purpose, Date.now() - pl.startedAt, pl.for);
  }

  // a route planned from where we stood when it was asked: polinex's walker hops ahead with instant transmission
  // meanwhile, and walking back to its start is worse than planning again (jungle 11-02: walked 13 back to warp)
  function staleStart(route, purpose) {
    const d = d3(route.nodes[0], player.pos());
    if (d <= STALE_START) return false;
    log("PLAN", `${route.label} (${purpose}) starts ${d.toFixed(1)} back from where we are now, planning again from here`);
    return true;
  }

  function deliver(route, purpose, ms, forRoute) {
    if (purpose === "next") {
      // its leg ended while it was being planned: taken now if it starts where we stand, not thrown away for a fresh
      // round to plan the same thing again (goblin 11-12: 1.4s of next leg, then 0.8s planning it again)
      if (route && forRoute && !t.route && forRoute === t.endedRoute && t.mode === "plan") {
        t.next = route;
        if (takeNext()) return log("PLAN", `${route.label} (next leg) came in just after the last leg ended, taking it`);
        t.next = null;
        return;
      }
      // only for the leg it was planned after, and kept until that leg ends
      if (route && forRoute && forRoute === t.route) t.next = route;
      else if (!route && forRoute === t.route) log("PLAN", `no next leg from where this one ends yet (${ms}ms)`);
      return;
    }
    if (purpose === "main") {
      if (route && staleStart(route, purpose)) return;
      if (route) {
        t.relaxNext = !!route.relaxed;
        t.rounds = 0;
        return startRoute(route);
      }
      t.rounds++;
      const p = player.pos();
      if (t.rounds === 1 && t.softRejects > 0) {
        t.mode = "plan";
        log("PLAN", `${t.softRejects} route(s) found from ${fmt(p)} but each broke a preference (long way round, doubling back, a dead end), trying again now with those relaxed`);
        return;
      }
      if (t.rounds >= NATIVE_AFTER && nativeAllowed()) return toNative();
      // an empty round from a spot the planners call unstandable (an IT hop landing in a pit) only ends by moving
      // 11-11: inside the temple's bomb zone right after a reload every round is empty too; jumping there helps nothing
      const pitHere = t.unstandable && d3(t.unstandable, p) < 2 && !castBlocked(p);
      if (pitHere && t.rounds >= 2 && (t.nudges || 0) < NUDGES) {
        t.acct.noRoute++;
        log("WARN", `no route from ${fmt(p)} for ${t.rounds} rounds, jumping loose before looking again`);
        return startNudge(p);
      }
      const wait = Math.min(RETRY_MAX_MS, RETRY_MS * t.rounds);
      t.widen = Math.min(MAX_WIDEN, t.widen + 1);
      t.mode = "wait";
      t.retryAt = Date.now() + wait;
      t.acct.noRoute++;
      log("WARN", `no route from ${fmt(p)} (${opts.distance().toFixed(1)} away, round took ${ms}ms), looking again wider in ${wait}ms`);
      return;
    }
    if (route && purpose === "better") {
      const first = route.nodes.findIndex((n) => n.type === "ETHERWARP");
      const d = d3(route.nodes[0], player.pos());
      if (d > STALE_START && first > 0 && d <= STALE_WARP) {
        log("PLAN", `${route.label} (better) was planned ${d.toFixed(1)} back, casting its first warp from here`);
        const head = { ...player.pos(), type: "WALK" };
        if (route.nodes[first - 1]) route.nodes[first].castAt = route.nodes[first - 1];
        route = Object.assign(makeRoute([head, ...route.nodes.slice(first)], { kind: route.kind, purpose: route.purpose, target: route.target, label: route.label, final: route.final }), { relaxed: route.relaxed });
      }
    }
    if (route && purpose !== "next" && staleStart(route, purpose)) return;
    if (purpose === "manawalk") return takeManaWalk(route, ms, forRoute);
    if (purpose === "shortcut") {
      if (!route || !t.route || forRoute !== t.route || t.mode !== "run") return;
      if (manaLeft() < manaCost() * (1 + MANA_RESERVE_WARPS)) {
        log("PLAN", `${route.cutNote}: short of mana, staying on the walk`);
        return;
      }
      const next = t.next, tries = t.nextTries;
      log("PLAN", `taking a ${route.cutNote}`);
      startRoute(route);
      t.next = next;
      t.nextTries = tries;
      return;
    }
    if (!route) return;
    if (purpose === "better" && t.route) {
      const left = remainingEst();
      // with the wait for its mana in, and each warp priced up (walking first)
      const warpS = routeCost(route);
      if (warpS + BETTER_SAVES_S > left) {
        log("PLAN", `warping the rest (~${warpS.toFixed(1)}s with the mana and warps priced up) isn't worth it over walking it (~${left.toFixed(1)}s), staying on the walk`);
        return;
      }
      log("PLAN", `warping the rest (~${warpS.toFixed(1)}s with the mana and warps priced up) beats walking it (~${left.toFixed(1)}s), switching`);
    }
    startRoute(route);
  }

  function takeManaWalk(route, ms, forRoute) {
    if (!t.route || forRoute !== t.route || t.mode !== "run") return;
    if (!route) {
      log("PLAN", `no walk from ${fmt(player.pos())} while waiting on mana (${ms}ms), warping as it comes`);
      return;
    }
    const p = player.pos();
    const end = route.nodes[route.nodes.length - 1];
    const walkRate = (d3(p, opts.walk) - d3(end, opts.walk)) / Math.max(0.5, route.est);
    const warpRate = warpPace(p);
    if (walkRate <= warpRate) {
      log("PLAN", `walking gains ${walkRate.toFixed(1)}/s, warping as the mana comes ${warpRate.toFixed(1)}/s (regen ~${regenRate().toFixed(0)}/s): staying on the warps`);
      return;
    }
    log("PLAN", `walking gains ${walkRate.toFixed(1)}/s, warping as the mana comes ${warpRate.toFixed(1)}/s (regen ~${regenRate().toFixed(0)}/s): walking until the mana's back`);
    route.manaWalk = true;
    startRoute(route);
  }

  function remainingEst() {
    const r = t.route;
    if (!r) return 0;
    let rest = [];
    for (let k = t.seg; k < r.segs.length; k++) {
      const sg = r.segs[k];
      if (sg.kind === "warp") rest.push(sg.node);
      else if (sg.kind === "walk") rest = rest.concat(sg.nodes);
      else rest.push({ ...sg.target, type: "WALK" });
    }
    // a leg part way still leaves the walk from its end to the goal
    const end = rest.length ? rest[rest.length - 1] : player.pos();
    return estimate([player.pos(), ...rest]) + (r.final ? 0 : d3(end, opts.walk) / WALK_BPS);
  }

  // the next leg planned early, started once we're where it was planned from (cut to start at the node nearest us)
  // the next leg comes back past where we are (jungle 11-03: the leg into the temple's maze ran on 4s down a corridor
  // the walk to the goal then came back up, ~8s): join it here, at its furthest node near us
  function shortcutNext(p) {
    const n = t.next;
    if (!n || d3(p, n.from) <= NEXT_JOIN) return false;
    let at = -1;
    for (let i = 1; i < n.nodes.length; i++) if (d3(n.nodes[i], p) <= NEXT_JOIN) at = i;
    if (at < 0) return false;
    const nodes = n.nodes.slice(at);
    if (nodes[0].type === "ETHERWARP") nodes[0] = { ...nodes[0], type: "WALK" };
    const route = makeRoute(nodes, { kind: n.kind, purpose: "next", target: n.target, final: n.final, label: n.label, mem: n.mem, longWay: n.longWay, blind: n.blind });
    if (zones.vet(route.nodes, t.zones, p, !route.final)) return false;
    t.next = null;
    log("ROUTE", `the next leg comes back past here (its node ${at}): joining it now instead of going on to ${fmt(n.from)}`);
    startRoute(route);
    return true;
  }

  function takeNext() {
    const n = t.next;
    if (!n || d3(player.pos(), n.from) > NEXT_JOIN) return false;
    t.next = null;
    const route = makeRoute(n.nodes, { kind: n.kind, purpose: "next", target: n.target, final: n.final, label: n.label, mem: n.mem, longWay: n.longWay, blind: n.blind });
    const bad = zones.vet(route.nodes, t.zones, player.pos(), !route.final);
    if (bad) {
      log("PLAN", `next leg dropped: ${bad.why}`);
      return false;
    }
    startRoute(route);
    return true;
  }

  function startRoute(planned) {
    const route = bigWarpsFirst(planned);
    startPrefetch(route);
    if (t.creep) endCreep();
    const swapping = !!t.route;
    if (swapping) noteWalked();
    if (t.planner && t.planner.purpose === "next") {
      pathq.cancel(owner, "next");
      t.planner = null;
    }
    t.next = null;
    t.nextTries = 0;
    noteWalkFrom(route);
    t.route = route;
    t.seg = 0;
    t.mode = "run";
    t.manaWait = false;
    t.acct.routes++;
    t.betterAt = Date.now();
    t.routeBestD = opts.distance();
    t.routeBestP = player.pos();
    if (!swapping) stopMoving();
    log("ROUTE", `${swapping ? "switching to" : "taking"} ${describe(route)}${route.final ? "" : ", part way"} from ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out`);
  }

  // the part of the walk under way that's behind us, so a kept route has no gap where a leg was cut short
  function noteWalked() {
    const sg = t.route && t.route.segs[t.seg];
    if (!sg || sg.kind !== "walk" || !sg.startedAt) return;
    const p = player.pos();
    let best = -1, bd = Infinity;
    sg.nodes.forEach((n, i) => {
      if (d3(n, p) < bd) {
        bd = d3(n, p);
        best = i;
      }
    });
    t.executed.push(...sg.nodes.slice(0, best + 1));
  }

  // soft: nothing wrong with the route itself (we're out of mana), so a kept route stays and its target isn't a miss
  function fail(why, soft) {
    dropPrefetch();
    const r = t.route, p = player.pos();
    // a warp that wouldn't land says the warp is flaky, not that the walk here leads nowhere
    if (/no landing on|couldn't land on/.test(why)) t.warpMiss = { x: p.x, y: p.y, z: p.z, at: Date.now() };
    noteWalked();
    log(soft ? "ROUTE" : "WARN", `route (${r.label}) ${soft ? "set aside" : "dropped"} at ${fmt(p)} ${opts.distance().toFixed(1)} out: ${why}`);
    if (r.label === "kept way out" && t.exitUsed && ++t.exitUsed.fails >= EXIT_FAILS && EXITS.includes(t.exitUsed)) EXITS.splice(EXITS.indexOf(t.exitUsed), 1);
    // the way onto a far-off kept route broke, not the route: set it aside for this trip
    const onMem = r.mem && r.mem.nodes.some((n) => d3(n, p) <= routemem.JOIN_RANGE * 2);
    if (r.mem && !soft && r.joinedFar && !onMem) {
      t.farSkip.add(r.mem);
      log("PLAN", "kept route set aside for this trip (the way onto it broke)");
    } else if (r.mem && !soft) {
      routemem.forget(r.mem);
      log("PLAN", "kept route forgotten");
    }
    if (r.target && r.kind !== "replay" && !soft) markMiss(r.kind, r.target);
    t.route = null;
    t.next = null;
    t.mode = "plan";
    stopMoving();
    return "moving";
  }

  function advance() {
    t.seg++;
    if (t.seg < t.route.segs.length) return "moving";
    const r = t.route;
    t.route = null;
    t.endedRoute = r;
    t.mode = "plan";
    if (!opts.arrived() && startCreep()) {
      log("ROUTE", `${r.label} done at ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out: creeping the rest`);
      return "moving";
    }
    // the planner calls this the end but arrived() doesn't: the same request from here would only end here again
    if (r.final && r.target && !opts.arrived()) markMiss(r.kind, r.target);
    // a kept route that ends short of arriving would only be joined again here (divan 21:28: 10 replays in 0.9s)
    if (r.kind === "replay" && !opts.arrived()) markMiss("replay", opts.walk);
    log("ROUTE", `${r.label} done at ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out${t.next ? ", next leg ready" : ""}`);
    takeNext();
    return "moving";
  }

  function walkSeg(sg, p) {
    const last = sg.nodes[sg.nodes.length - 1];
    const more = t.seg + 1 < t.route.segs.length;
    const dl = d3(p, last);
    const toWarp = more && t.route.segs[t.seg + 1].kind === "warp" && dl <= WARP_FROM_NEAR && Math.abs(p.y - last.y) <= WARP_FROM_DY;
    if (!sg.startedAt) {
      // a one-node start right before a warp, or a leg we're already at the end of
      if (dl <= NODE_REACHED && (more || sg.nodes.length === 1)) return advance();
      if (toWarp && sg.nodes.length <= 2) {
        log("ROUTE", `warping from here, ${dl.toFixed(1)} from where the route casts it`);
        return advance();
      }
      etherwarp.stop();
      let ok = false;
      try {
        nav.stop();
        ok = nav.followPath(sg.nodes);
      } catch (e) {
        log("WARN", `nav.followPath threw (${e})`);
      }
      sg.startedAt = Date.now();
      sg.moved = { p, at: Date.now() };
      sg.startP = p;
      log("ROUTE", `walking ${sg.nodes.length} nodes to ${fmt(last)}, ${dl.toFixed(1)} away, started=${ok}`);
      if (!ok) return fail("nav.followPath wouldn't take the walk");
      return "moving";
    }
    const hop = hops ? hops.tick(sg.nodes, p) : null;
    if (hop === "busy") return "moving";
    if (hop) return walkOnAfterHop(sg, hop === "landed" ? "grapple hop landed" : "grapple hop abandoned");
    if (dl <= (more ? NODE_REACHED : END_REACHED) || toWarp) {
      t.executed.push(...sg.nodes);
      walkedClean(sg);
      return advance();
    }
    // the next leg is ready and starts where this walk ends: carry straight on into it
    if (!more && t.next && dl <= NEXT_HANDOFF && d3(last, t.next.from) <= 1.5) {
      noteWalked();
      t.route = null;
      if (takeNext()) return "moving";
      t.mode = "plan";
      return "moving";
    }
    const settled = Date.now() - sg.startedAt > SEG_SETTLE_MS;
    if (settled && nav.failed()) return fail(`nav failed ${dl.toFixed(1)} from the walk's end`);
    if (settled && nav.finished()) {
      if (dl <= 3) {
        t.executed.push(...sg.nodes);
        walkedClean(sg);
        return advance();
      }
      return fail(`the walk stopped ${dl.toFixed(1)} short of its end`);
    }
    const dNow = opts.distance();
    if (dNow < t.routeBestD) {
      t.routeBestD = dNow;
      t.routeBestP = p;
    } else if (!t.route.longWay && dNow > t.routeBestD + TURN_BACK + (t.route.backoff || 0)) {
      const bp = t.routeBestP;
      if (zones.learnDeadEnd(bp)) {
        refreshZones(true);
        forgetPaths();
        log("PLAN", `dead end at ${fmt(bp)}: legs part way keep out of it for the lobby`);
      }
      return fail(`turned back (${dNow.toFixed(1)} from the goal, was ${t.routeBestD.toFixed(1)} at ${fmt(bp)})`);
    }
    if (!sg.kicked && Date.now() - sg.startedAt > START_KICK_MS && d3(p, sg.startP) < START_KICK) {
      sg.kicked = true;
      let at = 0;
      while (at < sg.nodes.length - 1 && d3(sg.nodes[at], p) <= NODE_REACHED) at++;
      const ahead = sg.nodes.slice(at);
      let ok = false;
      try {
        nav.stop();
        ok = nav.followPath(ahead);
      } catch (e) {
        log("WARN", `nav.followPath threw (${e})`);
      }
      sg.moved = { p, at: Date.now() };
      log("ROUTE", `walk hasn't left its start after ${START_KICK_MS / 1000}s: walking it again from its node ${at} (${ahead.length} nodes), started=${ok}`);
      return "moving";
    }
    const under = belowWalk(sg.nodes, p);
    if (under > FALL_DY) {
      const mem = t.route.mem;
      if (mem && (mem.falls = (mem.falls || 0) + 1) >= FALLS_TO_FORGET) {
        routemem.forget(mem);
        log("PLAN", `kept route forgotten: dropped us off its walk ${mem.falls} times`);
      }
      // the walk node we fell from: the next round warps back up onto it first, rather than plan on from the bottom
      t.fellFrom = sg.nodes.reduce((b, n) => (flat(n, p) < flat(b, p) ? n : b));
      t.fellAt = Date.now();
      snagAt(t.fellFrom, "fell off at");
      // set aside, not dropped: the follower slipped off an edge, the route is fine once we're back up on it (23:25
      // divan: its kept 10.4s route was forgotten on a fall by the nucleus, the trip then took 93s)
      return fail(`fell ${under.toFixed(0)} under the walk`, true);
    }
    const off = offRoute(sg.nodes, p);
    if (off <= OFF_ROUTE) sg.offAt = 0;
    else if (!sg.offAt) sg.offAt = Date.now();
    else if (Date.now() - sg.offAt > OFF_ROUTE_MS) {
      const closing = Date.now() - t.progressAt < OFF_ROUTE_CLOSING_MS;
      return fail(`${off.toFixed(1)} off the route${closing && t.route.mem ? ", still getting closer" : ""}`, closing && !!t.route.mem);
    }
    const loop = loopedAt(sg, p);
    if (loop) return loopFail(loop);
    if (d3(p, sg.moved.p) > STUCK_RADIUS) sg.moved = { p, at: Date.now() };
    else if (Date.now() - sg.moved.at > SEG_STUCK_MS) return stuckFail(sg, p);
    return "moving";
  }

  // the spot the walk keeps coming back over, or null: samples every LOOP_SAMPLE_MS over the last LOOP_WINDOW_MS
  function loopedAt(sg, p) {
    const now = Date.now(), d = opts.distance();
    const trail = sg.trail || (sg.trail = []);
    if (trail.length && now - trail[trail.length - 1].at < LOOP_SAMPLE_MS) return null;
    trail.push({ x: p.x, y: p.y, z: p.z, at: now, d });
    while (trail.length && now - trail[0].at > LOOP_WINDOW_MS) trail.shift();
    if (now - trail[0].at < LOOP_SPAN_MS) return null;
    // a lap swings closer and further every time: progress is a new best in the later half of the window
    const split = (trail[0].at + now) / 2;
    const best = (pick) => Math.min(...trail.filter(pick).map((q) => q.d));
    if (best((q) => q.at < split) - best((q) => q.at >= split) > LOOP_GAIN) return null;
    let returns = 0, away = false;
    for (const q of trail) {
      const dq = d3(q, p);
      if (dq > STUCK_RADIUS) away = true;
      else if (away && dq <= LOOP_NEAR) {
        returns++;
        away = false;
      }
    }
    if (returns < LOOP_RETURNS) return null;
    const n = trail.length;
    const mid = { x: trail.reduce((a, q) => a + q.x, 0) / n, y: trail.reduce((a, q) => a + q.y, 0) / n, z: trail.reduce((a, q) => a + q.z, 0) / n };
    return { at: mid, returns, secs: (now - trail[0].at) / 1000 };
  }

  function loopFail(loop) {
    snagAt(loop.at, "looped back and forth at");
    return fail(`back over the same spot ${loop.returns + 1}x in ${loop.secs.toFixed(1)}s, no closer to the goal`);
  }

  // a standable block in sight beside a mined-away landing, nearest first
  function landingNear(old) {
    const out = [];
    for (let dx = -LANDING_SWAP_XZ; dx <= LANDING_SWAP_XZ; dx++) {
      for (let dz = -LANDING_SWAP_XZ; dz <= LANDING_SWAP_XZ; dz++) {
        for (let dy = -LANDING_SWAP_DOWN; dy <= LANDING_SWAP_UP; dy++) {
          const b = { x: old.x + dx, y: old.y + dy, z: old.z + dz };
          if (unloaded(b) || !landable({ x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5, block: b })) continue;
          if (!world.isSolid(b) || zones.blocking(t.zones, { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 }, "noLand")) continue;
          out.push({ b, d: Math.hypot(dx, dy, dz) });
        }
      }
    }
    out.sort((a, c) => a.d - c.d);
    const reach = typeof etherwarp.canReach === "function" ? etherwarp.canReach : null;
    for (const c of out.slice(0, LANDING_SWAP_CHECKS)) if (!reach || reach(c.b.x, c.b.y, c.b.z)) return c.b;
    return null;
  }

  // walked on from the stretch of the walk we came down on, not the nearest node: a kept route's nodes can sit 20
  // apart on the flat, so a hop onto the middle of one read 10 off (11-12 jungle)
  function walkOnAfterHop(sg, p0) {
    const why = p0;
    const p = player.pos();
    let at = 0, off = d3(sg.nodes[0], p);
    for (let i = 1; i < sg.nodes.length; i++) {
      const d = offRoute3([sg.nodes[i - 1], sg.nodes[i]], p);
      if (d < off - 1e-6) {
        off = d;
        at = i;
      }
    }
    if (off > OFF_ROUTE) return fail(`${why} ${off.toFixed(1)} off the walk`, true);
    if (at < sg.nodes.length - 1 && d3(sg.nodes[at], p) <= NODE_REACHED) at++;
    let ok = false;
    try {
      nav.stop();
      ok = nav.followPath(sg.nodes.slice(at));
    } catch (e) {
      log("WARN", `nav.followPath threw (${e})`);
    }
    sg.startedAt = Date.now();
    sg.hopAt = Date.now();
    sg.moved = { p, at: Date.now() };
    sg.startP = p;
    sg.offAt = 0;
    log("ROUTE", `${why}: walking on from its node ${at} (${sg.nodes.length - at} nodes), started=${ok}`);
    return ok ? "moving" : fail(`nav.followPath wouldn't take the walk after the ${why}`);
  }

  function warpSeg(sg, p) {
    if (walkOnly()) return fail("walk only here, the route's warps are dropped");
    if (sg.stepTo) {
      const off = flat(p, sg.stepTo), since = Date.now() - sg.stepAt;
      if (!t.castEdging && off > CAST_SPOT_REACHED && since < CAST_STEP_MS && !(since > 250 && nav.finished())) return "moving";
      if (!t.castEdging) {
        nav.stop();
        player.resetWASD();
        t.castEdging = true;
      }
      const level = Math.abs(p.y - sg.stepTo.y) <= CREEP_DY;
      const edging = off <= CAST_SPOT_REACHED && level && since < CAST_STEP_MS + CAST_EDGE_MS && player.onGround();
      if (edging && off > CAST_SPOT_EXACT) {
        player.setKeysTo(sg.stepTo.x, sg.stepTo.y, sg.stepTo.z, true);
        return "moving";
      }
      if (edging && Math.hypot(player.motionX(), player.motionZ()) > CAST_SPOT_STILL) {
        player.resetWASD();
        player.setKey("sneak", true);
        return "moving";
      }
      player.resetWASD();
      player.setKey("sneak", false);
      log("ROUTE", `${off <= CAST_SPOT_EXACT && level ? "at" : "stopped"} ${off.toFixed(2)} from where the warp was planned from, casting again`);
      sg.stepTo = null;
      t.castEdging = false;
    }
    if (!sg.startedAt) {
      // zones may have changed since the route was checked
      const bad = zones.vet([sg.node], t.zones, p);
      if (bad) return fail(bad.why);
      sg.support = supportOf(sg.node);
      // 11-11 divan: a kept route's landing read void_air; two casts and a step back lost ~7s before a fresh plan
      const onto = world.blockAt(sg.support.x, sg.support.y, sg.support.z);
      // void_air is a chunk not loaded yet (11-14: every divan start right after /warp nucleus dropped its kept way out
      // 40 off for this); only real air is a landing gone
      if (!sg.tries && /(^|:)void_air$/.test(String(onto))) {
        if (!sg.voidAt) sg.voidAt = Date.now();
        if (Date.now() - sg.voidAt < LANDING_LOAD_MS) return "moving";
      }
      if (!sg.tries && /(^|:)(void_|cave_)?air$/.test(String(onto))) {
        const gone = `the warp's landing ${fmt(sg.support)} is ${onto} now${sg.voidAt ? ` after ${((Date.now() - sg.voidAt) / 1000).toFixed(1)}s` : ""}`;
        const alt = /void_air/.test(String(onto)) ? null : landingNear(sg.support);
        if (!alt) return fail(gone);
        const old = sg.support;
        const mn = t.route.mem && t.route.mem.nodes.find((n) => n.type === "ETHERWARP" && d3(supportOf(n), old) < 0.5);
        sg.node = { ...sg.node, x: alt.x + 0.5, y: alt.y + 1, z: alt.z + 0.5, block: alt };
        sg.support = alt;
        if (mn) Object.assign(mn, { x: alt.x + 0.5, y: alt.y + 1, z: alt.z + 0.5, block: alt });
        log("ROUTE", `${gone}: landing on ${fmt(alt)} ${world.blockAt(alt.x, alt.y, alt.z)} beside it instead${mn ? ", the kept route moved onto it" : ""}`);
      }
      if (sg.voidAt) log("ROUTE", `the warp's landing ${fmt(sg.support)} loaded after ${((Date.now() - sg.voidAt) / 1000).toFixed(1)}s: ${onto}`);
      nav.stop();
      rotation.generalStopRotation();
      rotation.pathFindStopRotation();
      player.resetWASD();
      const left = manaLeft();
      if (left < manaCost()) {
        if (!sg.manaWaitAt) {
          sg.manaWaitAt = Date.now();
          log("ROUTE", `waiting for mana before warping onto ${fmt(sg.support)}: ~${Math.max(0, left).toFixed(0)} left, a warp takes ~${manaCost()}`);
        }
        t.manaWait = true;
        lookForManaWalk(p);
        if (Date.now() - sg.manaWaitAt > MANA_WAIT_MAX_MS) return fail(`still short of mana after ${MANA_WAIT_MAX_MS / 1000}s`);
        return "moving";
      }
      if (sg.manaWaitAt) log("ROUTE", `mana back after ${((Date.now() - sg.manaWaitAt) / 1000).toFixed(1)}s`);
      sg.manaWaitAt = 0;
      t.manaWait = false;
      sg.startedAt = Date.now();
      sg.castFrom = p;
      sg.tries = (sg.tries || 0) + 1;
      castWatchAt = lastCastAt = Date.now();
      log("ROUTE", `warp onto ${fmt(sg.support)} ${world.blockAt(sg.support.x, sg.support.y, sg.support.z)}, ${d3(p, sg.node).toFixed(1)} away${sg.tries > 1 ? ` (try ${sg.tries})` : ""}, ${manaNote()}`);
    }
    if (noWarpAt >= sg.startedAt) {
      etherwarp.stop();
      zones.learnRefusal(p, sg.support);
      refreshZones(true);
      log("WARN", `server says "You cannot use this item here!" at ${fmt(p)}: no casting near here, nor landing near ${fmt(sg.support)}, for this lobby`);
      return fail("teleport refused");
    }
    let landed = false;
    try {
      // a climb ahead of the walk before it only keeps instant transmission off; our own cast goes through
      if (!castBlocked(p)) dropUses = false;
      // blatant: polinex's blatant cast (the Etherwarp Engine's Rotate or 1 Tick mode), sneak held between warps
      if (blatant()) {
        player.setKey("sneak", true);
        t.sneakHeld = true;
      }
      landed = blatant() ? etherwarp.etherwarpTo(sg.support.x, sg.support.y, sg.support.z, { blatant: true }) : etherwarp.etherwarpTo(sg.support.x, sg.support.y, sg.support.z);
    } catch (e) {
      etherwarp.stop();
      return fail(`etherwarpTo threw (${e})`);
    }
    if (landed) {
      etherwarp.stop();
      t.executed.push(sg.node);
      t.warps++;
      noteWarp(sg);
      noteExit(sg);
      return advance();
    }
    // teleported to right next to the block (the ray hit a neighbouring face): as good as landed
    const top = { x: sg.support.x + 0.5, y: sg.support.y + 1, z: sg.support.z + 0.5 };
    const near = d3(p, top);
    if (near <= NEAR_LANDING && d3(p, sg.castFrom) > 2 && near < d3(sg.castFrom, top) - 1.5 && player.onGround()) {
      etherwarp.stop();
      log("ROUTE", `landed ${near.toFixed(1)} from ${fmt(sg.support)} at ${fmt(p)}, carrying on from there`);
      t.executed.push({ x: p.x, y: p.y, z: p.z, block: { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) }, type: "ETHERWARP" });
      t.warps++;
      noteWarp(sg);
      noteExit(sg);
      return advance();
    }
    if (etherwarp.failed()) {
      etherwarp.stop();
      return fail(`etherwarp couldn't land on ${fmt(sg.support)}`);
    }
    if (Date.now() - sg.startedAt > WARP_TIMEOUT_MS) {
      etherwarp.stop();
      const starved = notEnoughAt >= sg.startedAt || manaLeft() < manaCost();
      // out of mana isn't the route's fault: wait it out and cast again, however many times
      sg.casts = (sg.casts || 0) + 1;
      if ((starved && sg.casts < WARP_TRIES + 3) || sg.tries < WARP_TRIES) {
        sg.startedAt = 0;
        if (starved) sg.tries--;
        // the aim from where we stand is blocked, not from where the planner stood: step there first (11-03 19:06,
        // 19:11: goblin's walk stopped 2.6 short against a wall and both casts onto (388, 92, 715) went nowhere)
        const at = sg.castAt, off = at ? d3(p, at) : 0;
        if (!starved && off > CAST_SPOT_EXACT && off <= Math.max(CAST_SPOT_MAX, (sg.node.castBack || 0) + 1)) {
          sg.stepTo = { x: at.x, y: at.y, z: at.z };
          sg.stepAt = Date.now();
          t.castEdging = false;
          const started = off > CAST_SPOT_REACHED ? nav.walkTo(sg.stepTo, { arrivalRange: 0.5 }) : true;
          log("ROUTE", `no landing on ${fmt(sg.support)} after ${WARP_TIMEOUT_MS / 1000}s (no reason seen), cast from ${off.toFixed(2)} off where it was planned from: stepping to ${fmt(at)} first (started=${started})`);
          return "moving";
        }
        log("ROUTE", `no landing on ${fmt(sg.support)} after ${WARP_TIMEOUT_MS / 1000}s (${starved ? `out of mana, ~${Math.max(0, manaLeft()).toFixed(0)} left` : "no reason seen"}), casting again`);
        return "moving";
      }
      return fail(`no landing on ${fmt(sg.support)} after ${sg.tries} casts of ${WARP_TIMEOUT_MS / 1000}s`);
    }
    return "moving";
  }

  function bareSeg(sg, p) {
    if (!sg.startedAt) {
      sg.startedAt = Date.now();
      sg.started = nav.walkTo(sg.target, { arrivalRange: 2 });
      t.blatantLast = null;
      sg.moved = { p, at: Date.now() };
      log("ROUTE", `nav.walkTo ${fmt(sg.target)} (nothing loaded ahead to plan onto) started=${sg.started}`);
      if (!sg.started) return fail("nav.walkTo wouldn't start");
      return "moving";
    }
    noteBlatantMove();
    const settled = Date.now() - sg.startedAt > SEG_SETTLE_MS;
    if (settled && nav.failed()) return fail("nav failed toward the bare point");
    if (settled && nav.finished()) return advance();
    if (d3(p, sg.moved.p) > STUCK_RADIUS) sg.moved = { p, at: Date.now() };
    else if (Date.now() - sg.moved.at > SEG_STUCK_MS) return stuckFail(sg, p);
    // once something ahead is loaded, a real route beats walking blind
    if (Date.now() - sg.startedAt > 2000 && !t.planner && Date.now() - t.bareAheadAt > 3000) {
      t.bareAheadAt = Date.now();
      startPlanner("ahead");
    }
    return "moving";
  }

  function itSeg(sg, p) {
    if (!sg.startedAt) {
      sg.startedAt = Date.now();
      sg.itFrom = p;
      const g = sg.target;
      if (!transmission.travelTo(g.x, g.y, g.z)) return itSegFail(sg, "instant transmission wouldn't start");
      log("ROUTE", `instant transmission onto (${g.x}, ${g.y}, ${g.z}) from ${fmt(p)}: ${sg.nodes ? sg.nodes.length : t.route.its} teleport(s), ~${(sg.est || t.route.est).toFixed(1)}s, ${manaNote()}`);
      return "moving";
    }
    if (d3(p, sg.itFrom) > 2) t.usedIt = true;
    if (transmission.failed()) return itSegFail(sg, "instant transmission gave up");
    // 11-11 goblin: a 0.8s mixed hop ran 7.1s before polinex gave up, then its warp landed at once
    const limit = IT_SEG_MIN_MS + (sg.est || t.route.est) * IT_SEG_SLACK * 1000;
    if (!transmission.finished() && Date.now() - sg.startedAt > limit) return itSegFail(sg, `instant transmission still going after ${(limit / 1000).toFixed(1)}s`);
    if (!transmission.finished()) return "moving";
    learnItPace(sg);
    // kept like a warp: one IT node on where it really landed, replayed by asking transmission for that spot again
    // (11-14: no divan trip was ever kept for its IT legs, every one was planned afresh, 8-24s)
    if (d3(p, sg.itFrom) > 2) t.executed.push({ x: p.x, y: p.y, z: p.z, block: { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) }, type: "IT" });
    const feet = { x: sg.target.x + 0.5, y: sg.target.y + 1, z: sg.target.z + 0.5 }, off = flat(p, feet), low = feet.y - p.y;
    if (off > IT_LAND_FLAT || low > IT_LAND_LOW) {
      if (low > IT_LAND_LOW && !itPitNear(sg.target)) IT_PITS.push({ x: sg.target.x, y: sg.target.y, z: sg.target.z });
      log("ROUTE", `instant transmission ended ${off.toFixed(1)} off and ${low.toFixed(1)} below ${fmt(feet)} at ${fmt(p)}, jumping toward it${low > IT_LAND_LOW ? "; no instant transmission onto there again this lobby" : ""}`);
      startNudge(p, feet);
      return "moving";
    }
    return advance();
  }

  function itSegFail(sg, why) {
    const p = player.pos(), fell = sg.itFrom ? sg.itFrom.y - p.y : 0;
    if (sg.itFrom && d3(p, sg.itFrom) > 2) t.itLost = true;
    // 11-11 goblin: the hop toward (476, 114, 575) gave up 36 down in the caves, ~15s to warp back out
    if (fell > IT_FALL && sg.target && !itPitNear(sg.target)) {
      IT_PITS.push({ x: sg.target.x, y: sg.target.y, z: sg.target.z });
      log("ROUTE", `instant transmission fell ${fell.toFixed(0)} on its way to ${fmt(sg.target)}: no instant transmission onto there again this lobby`);
    }
    if (t.route.blind && sg.itFrom && sg.target && !blindBadAt(sg.itFrom, sg.target)) {
      BLIND_BAD.push({ from: { x: sg.itFrom.x, y: sg.itFrom.y, z: sg.itFrom.z }, goal: { x: sg.target.x, y: sg.target.y, z: sg.target.z } });
      log("ROUTE", `whole-trip instant transmission from ${fmt(sg.itFrom)} gave up: not tried from there to ${fmt(sg.target)} again this lobby`);
    }
    if (!sg.fallback) return itFail(why);
    transmission.stop();
    t.itRetryAt = Date.now() + IT_RETRY_MS;
    log("ROUTE", `${why} on a mixed hop: etherwarping onto ${fmt(supportOf(sg.fallback.node))} instead`);
    t.route.segs[t.seg] = { ...sg.fallback };
    return "moving";
  }

  function itFail(why) {
    t.itRetryAt = Date.now() + IT_RETRY_MS;
    return fail(`${why}, no instant transmission for ${IT_RETRY_MS / 1000}s`);
  }

  function learnItPace(sg) {
    const pace = t.route.blind ? IT_BLIND_PACE : IT_PACE;
    const took = (Date.now() - sg.startedAt) / 1000, planned = (sg.est || t.route.est) / pace.ratio;
    if (planned <= 0) return;
    const ratio = Math.max(IT_PACE_MIN, Math.min(IT_PACE_MAX, took / planned));
    pace.ratio = pace.runs ? pace.ratio * 0.7 + ratio * 0.3 : ratio;
    pace.runs++;
    log("LEARN", `instant transmission${t.route.blind ? " (whole trip)" : ""} took ${took.toFixed(1)}s for ~${planned.toFixed(1)}s planned, pace x${pace.ratio.toFixed(2)} over ${pace.runs} run(s)`);
  }

  function tripBucket() {
    if (t.mode === "wait") return "backoff";
    if (t.mode === "native") return "native";
    if (t.mode === "nudge") return "nudge";
    const sg = t.mode === "run" && t.route ? t.route.segs[t.seg] : null;
    if (!sg) return "plan";
    if (sg.kind === "warp") return t.manaWait ? "mana" : "warp";
    if (sg.kind === "bare") return "bare";
    if (sg.kind === "it") return "it";
    return t.route.manaWalk ? "manawalk" : "walk";
  }

  function account() {
    const a = t.acct, now = Date.now(), p = player.pos(), ms = now - a.at;
    let bucket = tripBucket();
    if (ms > TRIP_GAP_MS) bucket = "gap";
    else if ((bucket === "walk" || bucket === "manawalk") && a.pos && Math.hypot(p.x - a.pos.x, p.z - a.pos.z) < STILL_PER_TICK) bucket += "-still";
    a.ms[bucket] = (a.ms[bucket] || 0) + ms;
    a.at = now;
    a.pos = p;
  }

  function noteWarp(sg) {
    const a = t.acct, ms = Date.now() - sg.startedAt;
    a.warps++;
    a.warpMs += ms;
    a.warpMax = Math.max(a.warpMax, ms);
  }

  function tripLine(result) {
    if (!t || t.acct.logged) return;
    account();
    const a = t.acct;
    a.logged = true;
    const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
    const parts = Object.entries(a.ms).filter(([, ms]) => ms >= 50).sort((x, y) => y[1] - x[1]).map(([k, ms]) => `${k} ${secs(ms)}`);
    const warps = a.warps ? `; ${a.warps} warp(s) avg ${(a.warpMs / a.warps / 1000).toFixed(2)}s, longest ${(a.warpMax / 1000).toFixed(2)}s` : "";
    log("TRIP", `${result} after ${secs(Date.now() - t.startedAt)}, ${a.fromD.toFixed(0)} -> ${opts.distance().toFixed(0)} out: ${parts.join(", ") || "no time"}${warps}; ${a.routes} route(s), ${a.noRoute} no-route round(s)${a.skips ? `, ${a.skips} skip-ahead(s)` : ""}`);
    TRIPS.trips++;
    for (const [k, ms] of Object.entries(a.ms)) TRIPS.ms[k] = (TRIPS.ms[k] || 0) + ms;
    TRIPS.warps += a.warps;
    TRIPS.warpMs += a.warpMs;
    TRIPS.routes += a.routes;
    TRIPS.noRoute += a.noRoute;
  }

  function runTick() {
    const sg = t.route.segs[t.seg];
    const p = player.pos();
    if (checkManaBack(sg, p)) return "moving";
    if (!sg.startedAt && !sg.skipChecked) {
      sg.skipChecked = true;
      if (skipAhead(p)) return "moving";
    }
    if (sg.kind === "walk" && shortcutNext(p)) return "moving";
    if (sg.kind === "warp") warpTickAt = Date.now();
    if (notEnoughAt > notEnoughLogged) {
      notEnoughLogged = notEnoughAt;
      log("ROUTE", `action bar said NOT ENOUGH MANA ${Date.now() - notEnoughAt}ms ago while the reading was ${manaNote()}, last cast ${lastCastAt ? `${Date.now() - lastCastAt}ms` : "never"} ago`);
    }
    if (uncrouchedUses) {
      log("ROUTE", `dropped ${uncrouchedUses} uncrouched item use(s) while casting a warp: they'd have cast instant transmission`);
      uncrouchedUses = 0;
    }
    const res = sg.kind === "walk" ? walkSeg(sg, p) : sg.kind === "warp" ? warpSeg(sg, p) : sg.kind === "it" ? itSeg(sg, p) : bareSeg(sg, p);
    if (res !== "moving" || t.mode !== "run" || t.planner) return res;
    const r = t.route;
    // a leg part way: plan the one after it from where it ends, once that's close enough for what's beyond it to be
    // loaded (polinex can't plan into unloaded chunks), or on its last warp
    const end = r.nodes[r.nodes.length - 1];
    const toEnd = d3(player.pos(), end);
    const lastWarp = sg.kind === "warp" && t.seg === r.segs.length - 1;
    // a second try closer in: more of what's past the end has loaded by then
    const due = t.nextTries === 0 ? toEnd <= NEXT_TRIGGER || lastWarp : t.nextTries === 1 && toEnd <= NEXT_RETRY;
    if (!r.final && r.kind !== "bare" && !t.next && due) {
      t.nextTries++;
      startPlanner("next", { x: end.x, y: end.y, z: end.z });
    } else if (sg.kind === "walk" && !r.manaWalk && !walkOnly() && !r.cutNote && (blatant() || Date.now() - lastCastAt > SHORTCUT_AFTER_CAST_MS) && Date.now() - (t.shortcutAt || 0) > (blatant() ? BLATANT_SHORTCUT_EVERY_MS : SHORTCUT_EVERY_MS) && (t.shortcutAt = Date.now()) && shortcutCandidate(sg, player.pos())) {
      startPlanner("shortcut");
    } else if (r.kind !== "replay" && r.kind !== "it" && !r.manaWalk && r.segs.slice(t.seg).every((x) => x.kind !== "warp") && !walkOnly() && Date.now() - t.betterAt > BETTER_EVERY_MS) {
      t.betterAt = Date.now();
      startPlanner("better");
    }
    return res;
  }

  function nativeAllowed() {
    if (walkOnly()) return false;
    const l = opts.landing(), p = player.pos();
    if (unloaded(l) || (!blatant() && d3(l, p) > PLANNER_RANGE)) return false;
    return !t.zones.some((zn) => zones.distance(zn, p) < NATIVE_CLEAR || zones.distance(zn, opts.walk) < NATIVE_CLEAR);
  }

  const hasBlatantTo = () => typeof etherwarp.blatantTo === "function";
  // blatant: sneak pressed every tick while warping (polinex's follower, or our warp pieces and the warp right after a
  // landing), so the casts in a row never let it go in between (user 11-21: it tapped sneak on every warp); let go on
  // the first walk and at the trip's end
  function holdSneak() {
    const segs = t.route && t.route.segs, sg = segs && segs[t.seg], nx = segs && segs[t.seg + 1];
    const warping = blatant() && ((t.mode === "native" && t.nativeBlatant) || (t.mode === "run" && sg && (sg.kind === "warp" || (nx && nx.kind === "warp" && !sg.startedAt))));
    // planning the next leg between two warps keeps it held too: only a walk under way lets go
    const walking = !blatant() || t.mode === "creep" || t.mode === "nudge" || (t.mode === "run" && sg && sg.kind !== "warp" && !!sg.startedAt);
    if (warping || (t.sneakHeld && !walking)) {
      player.setKey("sneak", true);
      t.sneakHeld = true;
    } else if (t.sneakHeld) {
      player.setKey("sneak", false);
      t.sneakHeld = false;
    }
  }
  const castInFlight = () => {
    const sg = t.route && t.route.segs[t.seg];
    return !!(sg && sg.kind !== "walk" && sg.startedAt);
  };

  // a trip polinex moves us on (blatantTo, pathfindTo, nav.walkTo with nothing loaded ahead) as executed nodes, so it's
  // kept for the lobby like our own routes: a jump of more than BLATANT_JUMP in a tick is a warp landing, walking is
  // recorded every BLATANT_WALK_STEP blocks (user 11-22: memorize routes in every case, blatant or not)
  const BLATANT_JUMP = 3, BLATANT_WALK_STEP = 4;
  function noteBlatantMove() {
    const p = player.pos(), last = t.blatantLast || p;
    t.blatantLast = p;
    const node = (type) => ({ x: p.x, y: p.y, z: p.z, block: { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) }, type });
    if (d3(p, last) > BLATANT_JUMP) {
      t.executed.push(node("ETHERWARP"));
      t.warps++;
    } else if (player.onGround() && d3(p, t.executed[t.executed.length - 1]) >= BLATANT_WALK_STEP) t.executed.push(node("WALK"));
  }

  function toNative(asBlatant) {
    release(asBlatant);
    t.mode = "native";
    t.blatantLast = null;
    t.nativeAt = Date.now();
    t.nativeBlatant = !!asBlatant;
    if (asBlatant) log("TRAVEL", `blatant etherwarp: handing the trip to etherwarp.blatantTo ${opts.distance().toFixed(1)} out`);
    else log("TRAVEL", `no route of our own after ${t.rounds} rounds and no zone near, handing over to etherwarp.pathfindTo ${opts.distance().toFixed(1)} out`);
  }

  function nativeTick() {
    const l = opts.landing();
    if (walkOnly() || !nativeAllowed()) {
      log("TRAVEL", "leaving etherwarp.pathfindTo: walk only or a zone is near");
      release();
      t.mode = "plan";
      return "moving";
    }
    if (noWarpAt > t.nativeAt) {
      zones.learnRefusal(player.pos(), l);
      refreshZones(true);
      release();
      t.mode = "plan";
      log("WARN", `server says "You cannot use this item here!" at ${fmt(player.pos())} during etherwarp.pathfindTo`);
      return "moving";
    }
    const how = t.nativeBlatant ? "etherwarp.blatantTo" : "etherwarp.pathfindTo";
    if (t.nativeBlatant ? etherwarp.blatantTo(l.x, l.y, l.z, { budgetMs: BLATANT_BUDGET_MS }) : etherwarp.pathfindTo(l.x, l.y, l.z, { budgetMs: PLANNER_BUDGET_MS })) {
      release();
      log("TRAVEL", `${how} reports arrival at ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out after ${((Date.now() - t.nativeAt) / 1000).toFixed(2)}s`);
      noteBlatantMove();
      keepRoute(Date.now() - t.startedAt);
      return "arrived";
    }
    const failed = etherwarp.failed(), pathfindFailed = etherwarp.pathfindFailed();
    if (!failed && !pathfindFailed) return "moving";
    // read before stop(), which clears both flags
    etherwarp.stop();
    if (t.nativeBlatant) {
      // its follower gave up: our own blatant warp routes for the rest of this trip
      t.blatantOff = true;
      t.nativeBlatant = false;
      log("WARN", `etherwarp.blatantTo gave up at ${fmt(player.pos())} ${opts.distance().toFixed(1)} out (failed=${failed}, pathfindFailed=${pathfindFailed}): our own warp routes for the rest of the trip`);
      t.mode = "plan";
      t.rounds = 0;
      return "moving";
    }
    if (opts.nextLanding && opts.nextLanding()) {
      log("WARN", `etherwarp.pathfindTo gave up on that landing (failed=${failed}, pathfindFailed=${pathfindFailed}), trying ${fmt(opts.landing())}`);
      return "moving";
    }
    t.nativeFails++;
    log("WARN", `etherwarp.pathfindTo gave up at ${fmt(player.pos())} ${opts.distance().toFixed(1)} out (failed=${failed}, pathfindFailed=${pathfindFailed}), fail #${t.nativeFails}`);
    if (t.nativeFails >= NATIVE_TRIES) return "the etherwarp planner couldn't get there";
    t.mode = "plan";
    t.rounds = 0;
    return "moving";
  }

  // walk-only switched on mid-trip (jungle: the temple entry line): a route with warps left is dropped
  function checkWalkOnly() {
    const on = walkOnly();
    if (on === t.walkOnly) return;
    t.walkOnly = on;
    const zn = castBlocked(player.pos());
    log("TRAVEL", on ? `walk only from ${fmt(player.pos())}${zn ? ` (inside ${zn.name})` : ""}` : `etherwarp allowed again at ${fmt(player.pos())}`);
    if (!on) return;
    if (t.planner) {
      pathq.cancel(owner);
      t.planner = null;
    }
    if (t.mode === "native") {
      release();
      t.mode = "plan";
    }
    if (t.mode === "run" && t.route.segs.slice(t.seg).some((x) => x.kind === "warp" || (x.kind === "it" && !itAt(player.pos())))) fail("walk only now");
  }

  // the zones changed (scanner found the queen, a refusal, the sidebar): the route left is checked again
  function recheckRoute() {
    if (t.mode !== "run") return;
    const r = t.route;
    const left = [];
    for (let k = t.seg; k < r.segs.length; k++) {
      const sg = r.segs[k];
      if (sg.kind === "warp") left.push(sg.node);
      else if (sg.kind === "walk") left.push(...sg.nodes);
      else if (sg.kind === "it" && !r.blind) left.push(...r.nodes.slice(1));
      else if (sg.kind === "it") {
        const zn = blindBlocker(player.pos());
        if (zn) return fail(`the zones changed: the whole-trip instant transmission now passes within ${IT_BLIND_CLEAR} of ${zn.name}`);
      }
    }
    const bad = zones.vet(left, t.zones, player.pos(), !r.final);
    if (bad) fail(`the zones changed: ${bad.why}`);
  }

  function checkAvoided() {
    if (opts.allowQueenDen) return;
    const p = player.pos();
    // the queen's circle now stops 30 above and below her point: say so if that lets a route into her den
    if (!t.denSeen && /goblin queen'?s den/i.test(zones.sidebarArea())) {
      t.denSeen = true;
      log("WARN", `sidebar says ${zones.sidebarArea()} at ${fmt(p)} on the way to ${fmt(opts.walk)}`);
    }
    if (!zones.learnDen(p, opts.walk)) return;
    log("WARN", `in ${zones.sidebarArea()} at ${fmt(p)} on the way to ${fmt(opts.walk)}, keeping out of it from now on`);
    refreshZones(true);
    recheckRoute();
  }

  function keepRoute(ms, note) {
    if (t.kept) return;
    t.kept = true;
    noteWalked();
    const used = t.usedNative ? "etherwarp.pathfindTo" : t.usedBare ? "nav.walkTo" : t.usedIt && t.itLost ? "an instant transmission that gave up part way" : "";
    if (used) {
      const old = t.lookedPast;
      if (old && ms < old.ms - KEPT_BEATEN_MS) {
        routemem.forget(old);
        return log("PLAN", `route not kept (part of it went by ${used}), but it beat the kept one ${(ms / 1000).toFixed(1)}s to ${(old.ms / 1000).toFixed(1)}s: that one is forgotten, later trips plan afresh`);
      }
      return log("PLAN", `route not kept: part of it went by ${used}`);
    }
    // a warp that lands on the goal ends the trip before its piece does: unrecorded, the replay walks the gap (goblin roof)
    const sg = t.route && t.route.segs[t.seg], p = player.pos();
    if (sg && sg.kind === "warp" && sg.startedAt && sg.support && d3(p, { x: sg.support.x + 0.5, y: sg.support.y + 1, z: sg.support.z + 0.5 }) <= NEAR_LANDING) {
      t.executed.push(sg.node);
      t.warps++;
    }
    t.executed.push({ ...p, type: "WALK" });
    const snag = t.zones.length ? zones.vet(t.executed.slice(1), t.zones.filter((zn) => zn.snag && !zn.stall), t.executed[0]) : null;
    if (snag) return log("PLAN", `route not kept: ${snag.why}`);
    routemem.setWarpCost(warpPenalty());
    if (routemem.record(opts.walk, t.executed, ms)) log("PLAN", `kept this route for the lobby${note || ""} (${t.executed.length} nodes, ${t.warps} warps)`);
    else log("PLAN", `route not kept: ${routemem.skipped()}`);
  }

  return {
    // the goal moved a little (goblin's claim spot refined on the den): the route under way stays, its end gets there
    retarget(goal) {
      log("TRAVEL", `goal moved ${d3(goal, opts.walk).toFixed(1)} to ${fmt(goal)}: keeping the route under way`);
      Object.assign(opts.walk, { x: goal.x, y: goal.y, z: goal.z });
    },
    begin() {
      release();
      const p = player.pos();
      t = { soft: {}, itRetryAt: 0, farSkip: new Set(), zones: [], zonesAt: 0, zonesKey: null, mode: "plan", planner: null, route: null, seg: 0, rounds: 0, widen: 0, retryAt: 0, misses: {}, softRejects: 0, relaxNext: false, edge: null, betterAt: 0, executed: [{ x: p.x, y: p.y, z: p.z, type: "WALK" }], warps: 0, coarse: null, next: null, nextTries: 0, usedNative: false, usedBare: false, bareAheadAt: 0, nativeAt: 0, nativeFails: 0, handFrom: undefined, handSlot: -1, droppedLogged: droppedUses, walkOnly: false, ticks: 0, bestD: Infinity, progressAt: Date.now(), startedAt: Date.now() };
      t.acct = { at: Date.now(), pos: p, ms: {}, routes: 0, noRoute: 0, warps: 0, warpMs: 0, warpMax: 0, fromD: opts.distance(), logged: false };
      refreshZones(true);
      t.walkOnly = walkOnly();
      terrain.keep(log);
      log("TRAVEL", `trip toward ${fmt(opts.walk)} from ${fmt(p)}, ${opts.distance().toFixed(1)} blocks, etherwarpSlot=${player.etherwarpSlot()}, ${routemem.count()} kept route(s), ${terrain.chunks()} recorded chunk(s)`);
      // a route the caller planned ahead (goblin's den route from the king): run here, warps and all, not by nav.followPath
      // alone, which can't cast them (11-17: 3 of 3 stood still and failed)
      const planned = opts.planned && Array.from(opts.planned).map((n) => (n.block ? n : { ...n, block: supportOf(n) }));
      if (planned && planned.length > 1 && !t.walkOnly) {
        const end = planned[planned.length - 1];
        const route = makeRoute(planned, { kind: "ether", purpose: "main", target: end.block || supportOf(end), label: "the route planned ahead", final: true });
        const bad = zones.vet(route.nodes, t.zones, p, false);
        if (bad) log("PLAN", `the route planned ahead: ${bad.why}, planning afresh`);
        // through the same tidying as a fresh plan: 11-17 its first warp was 6 over the king, who ate both casts (4.4s)
        else t.planner = { purpose: "main", gen: tidyPlanned(route), startedAt: Date.now(), for: null };
      }
    },

    tick() {
      if (!t) return "moving";
      PRE.tripAt = Date.now();
      t.ticks++;
      readMana();
      account();
      pathq.pump();
      if (refreshZones(false)) recheckRoute();
      guardZone();
      guardInstant();
      if (opts.arrived()) {
        const ms = Date.now() - t.startedAt;
        const sg = t.mode === "run" && t.route && t.route.segs[t.seg];
        if (sg && sg.kind === "it" && sg.startedAt) {
          learnItPace(sg);
          const q = player.pos();
          if (sg.itFrom && d3(q, sg.itFrom) > 2) t.executed.push({ x: q.x, y: q.y, z: q.z, block: { x: Math.floor(q.x), y: Math.floor(q.y - 0.2), z: Math.floor(q.z) }, type: "IT" });
        }
        if (t.creep) endCreep();
        release();
        dropUses = false;
        itOff(owner, false, log, "arrived");
        keepRoute(ms);
        forgetStalls();
        log("TRAVEL", `arrived at ${fmt(player.pos())} after ${(ms / 1000).toFixed(2)}s`);
        tripLine("arrived");
        return "arrived";
      }
      noteTrail();
      if (t.ticks % AREA_CHECK_TICKS === 0) checkAvoided();
      if (t.mode !== "native") checkWalkOnly();
    // blatant: polinex's follower takes over once the goal's landing is loaded (from the start, or the moment our own
    // warps toward it bring it in), never in the middle of one of our casts
    // a route kept for this lobby is replayed instead (its warps memorized, nothing to plan); the follower's own trips
    // are recorded and kept like ours, so the next trip has one
    if (blatant() && !t.blatantOff && hasBlatantTo() && t.ticks % 2 === 0 && (t.mode === "plan" ? !t.planner && !routemem.near(opts.walk, player.pos(), GOAL_SLACK) : t.mode === "run" && t.route && t.route.kind !== "replay" && !castInFlight()) && nativeAllowed()) toNative(true);
    if (t.mode === "native") noteBlatantMove();
    holdSneak();
      if (t.ticks % 100 === 0) terrain.keep(log);
      stepPlanner();
      if (t.prefetch && !t.planner) stepPrefetch();
      let res = "moving";
      if (t.mode === "run") res = runTick();
      else if (t.mode === "native") res = nativeTick();
      else if (t.mode === "nudge") res = nudgeTick();
      else if (t.mode === "creep") res = creepTick();
      else if (t.mode === "wait" && Date.now() >= t.retryAt) t.mode = "plan";
      // again after the piece ran: a cast or polinex's follower may have let sneak go inside it this tick
      if (res === "moving") holdSneak();
      // planned mid-fall, a round starts from where we were, not where we land (20:30: 19 back, dropped)
      const falling = t.fellAt && Date.now() - t.fellAt < FALL_LAND_MS && !player.onGround();
      if (t.mode === "plan" && !t.planner && !falling) startPlanner("main");
      if (res !== "moving") {
        tripLine(res === "arrived" ? "arrived (native)" : `failed (${res})`);
        return res;
      }
      const d = opts.distance();
      if (d < t.bestD - PROGRESS) {
        t.bestD = d;
        t.progressAt = Date.now();
        t.widen = 0;
      }
      if (t.ticks % 20 === 0) log("NAV", `at ${fmt(player.pos())} ${d.toFixed(1)} out, mode ${t.mode}${t.route ? ` (${t.route.label}, piece ${t.seg + 1}/${t.route.segs.length})` : ""}${t.mode === "run" && t.manaWait ? ", waiting for mana" : t.route && t.route.manaWalk ? ", walking for mana" : ""}${t.planner ? `, planning (${t.planner.purpose})` : ""}`);
      if (Date.now() - t.progressAt > STALL_MS) {
        const why = stalled(d);
        tripLine(`failed (${why})`);
        return why;
      }
      return "moving";
    },

    stop() {
      if (t) {
        tripLine("stopped");
        if (t.creep) endCreep();
        if (!t.kept && opts.distance() <= KEEP_STOPPED) keepRoute(Date.now() - t.startedAt, " (stopped short)");
        release();
        itOff(owner, false, log, "trip over");
      }
      dropUses = false;
      t = null;
    },
  };
};

// for a module picking its own warp spots: is (x, y, z) a floor block with room to stand on it, is b not loaded yet
module.exports.floorAt = floorAt;
module.exports.unloaded = unloaded;
module.exports.tunnelOntoWalk = tunnelOntoWalk;
module.exports.offRoute3 = offRoute3;
