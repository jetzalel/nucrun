// shared nuc run travel (identical copy in each nuc run module that travels; edit every copy together).
// plan, check, then run it ourselves: every route comes from polinex's background planners (or a replay of a leg
// that arrived earlier this lobby), is checked against the zones (zones.js) before anything moves, and is run one
// piece at a time: walks with nav.followPath, each warp with etherwarp.etherwarpTo. nothing plans on the game thread

const zones = require("./zones");
const pathq = require("./pathq");
const routemem = require("./routemem");
const terrain = require("./terrain");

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
const MAX_WARP_CHAIN = 1;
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
// warps land in 0.35-0.6s; a walk that's not moving or a warp that hasn't landed is replanned after these
const SEG_STUCK_MS = 2000;
const WARP_TIMEOUT_MS = 2000;
// a walk that hasn't got this far from where it was SEG_STUCK_MS ago is stuck: a follower jittering back and forth
// at the nucleus (a player's log 11-03, 19:11: +-1 block for 35s, retried the same kept route) kept a 1 block test happy
const STUCK_RADIUS = 3;
// a stuck walk that didn't move this far at all is frozen (wedged), not just slow
const FROZEN = 0.3;
const NUDGES = 3;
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
const CAST_SPOT_EXACT = 0.1;
const CAST_SPOT_STILL = 0.01;
const CAST_SPOT_MAX = 8;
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

on("worldLoad", () => {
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
  const hops = opts.grapple ? opts.grapple({ log }) : null;
  let t = null;

  const userWalkOnly = () => (typeof opts.noEtherwarp === "function" ? !!opts.noEtherwarp() : !!opts.noEtherwarp);
  const castBlocked = (p) => zones.blocking(t.zones, p, "noCast");
  const walkOnlyAt = (q) => userWalkOnly() || player.etherwarpSlot() < 0 || !!castBlocked(q);
  const itAt = (q) => !userWalkOnly() && Date.now() >= t.itRetryAt && transmission.range() > 0 && !castBlocked(q);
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

  const routeCost = (route) => manaPrice(route) + route.warps * WARP_PENALTY_S;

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
    const quickWalk = walk && !walk.dips && !ledgy && walk.est <= ETHER_S + WARP_PENALTY_S;
    if (quickWalk && !itAsk) return walk;
    const warp = warpAsk && !quickWalk ? yield* warpAsk() : null;
    const best = pickWalkOrWarp(walk, warp);
    const it = itAsk ? yield* itAsk() : null;
    if (!it || (best && routeCost(best) <= routeCost(it))) return best;
    log("PLAN", `${it.label}: instant transmission ~${routeCost(it).toFixed(1)}s${best ? ` taken over ${best.warps ? "warping" : "walking"} ~${routeCost(best).toFixed(1)}s` : ", nothing else found"}`);
    return it;
  }

  function pickWalkOrWarp(walk, warp) {
    if (!warp || !walk) return warp || walk;
    if (walk.dips) {
      log("PLAN", `${warp.label}: the walk dips ${walk.dips.toFixed(0)} under both ends, warping`);
      return warp;
    }
    const a = routeCost(warp), b = routeCost(walk);
    log("PLAN", `${warp.label}: walking ~${b.toFixed(1)}s, warping ~${manaPrice(warp).toFixed(1)}s (+${(warp.warps * WARP_PENALTY_S).toFixed(1)} for ${warp.warps} warp${warp.warps === 1 ? "" : "s"}), ${b <= a ? "walking" : "warping"}`);
    return b <= a ? walk : warp;
  }

  // a warp path for a walk between two points: nodes, or null
  function* walkBetween(a, b) {
    const box = { done: false };
    pathq.submit({ owner, kind: "short", log, maxMs: WALK_QUERY_MS, priority: 1, start: () => nav.findPathAsync(supportAt(a), { x: b.x, y: b.y, z: b.z }, { allowEtherwarp: false }), onDone: (status, q) => Object.assign(box, { done: true, nodes: status === "found" && q ? Array.from(q.result() || []) : null }) });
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
      if (!steps || !steps.length || routemem.length([a, ...steps]) > 2 * d3(a, c) || estimate([a, ...steps]) > 2 * ETHER_S + WARP_PENALTY_S || zones.vet(steps, t.zones, a, false)) continue;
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
    if (route.warps <= MAX_WARP_CHAIN || !itAt(start)) return route;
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
      const pool = run.filter((k) => mixCandidate(nodes, k, route.final) && !swaps.has(k));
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
        const leg = steps.map((st) => ({ x: st.x, y: st.y, z: st.z, type: st.type === "WALK" || st.type === "JUMP" ? "WALK" : "IT" }));
        if (off > NODE_REACHED) leg.push({ x: nodes[k].x, y: nodes[k].y, z: nodes[k].z, type: "WALK" });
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

  // the route's short warps walked where a short walk does it
  const midChain = (nodes, i) => i > 0 && nodes[i - 1].type === "ETHERWARP" && !!nodes[i + 1] && nodes[i + 1].type === "ETHERWARP";

  function* walkShortWarps(route, info, from) {
    if (!route.warps) return route;
    const start = from || player.pos();
    const warpPrice = ETHER_S + WARP_PENALTY_S;
    const nodes = route.nodes;
    const hops = nodes
      .map((n, i) => ({ i, from: i ? nodes[i - 1] : start, hop: d3(i ? nodes[i - 1] : start, n) }))
      .filter((h) => nodes[h.i].type === "ETHERWARP" && h.hop < warpPrice * WALK_BPS && (h.hop < MIN_WARP_HOP || !midChain(nodes, h.i)))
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
  const avoidWalk = (p) => t.zones.some((zn) => (zn.noWalk || zn.noVia) && zones.contains(zn, p));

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

  function stuckFail(sg, p) {
    const why = `not ${STUCK_RADIUS} from (${sg.moved.p.x.toFixed(1)}, ${sg.moved.p.y.toFixed(1)}, ${sg.moved.p.z.toFixed(1)}) in ${SEG_STUCK_MS / 1000}s`;
    if (d3(p, sg.moved.p) >= FROZEN) return fail(why);
    t.frozenN = t.frozen && d3(t.frozen, p) < FROZEN ? t.frozenN + 1 : 1;
    t.frozen = { x: p.x, y: p.y, z: p.z };
    const res = fail(why);
    if (t.frozenN >= 2 && (t.nudges || 0) < NUDGES) startNudge(p);
    return res;
  }

  function startNudge(p) {
    t.nudges = (t.nudges || 0) + 1;
    const back = TRAIL.slice().reverse().find((n) => d3(n, p) >= 2 && d3(n, p) <= 12);
    const k = t.nudges * 2.1;
    const aim = back || { x: p.x + Math.cos(k) * 4, y: p.y, z: p.z + Math.sin(k) * 4 };
    rotation.generalRotateToVec(aim.x, aim.y + 1.6, aim.z);
    t.mode = "nudge";
    t.nudge = { at: Date.now(), from: { x: p.x, y: p.y, z: p.z } };
    log("ROUTE", `frozen at ${fmt(p)} for the ${t.frozenN === 2 ? "second" : `${t.frozenN}th`} walk: jumping toward ${fmt(aim)}${back ? " (where we came from)" : ""} to get loose`);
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

  function release() {
    pathq.cancel(owner);
    if (t) t.planner = null;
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
    if (cachedPath(from)) return;
    const job = terrain.search(from, opts.walk, avoidWalk, log);
    if (job) t.prefetch = { job, began: Date.now(), from };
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
    if (res.nodes.length) keepPath({ nodes: res.nodes, reached: res.reached, at: Date.now() });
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
    const a = opts.approach && opts.approach();
    if (a) {
      const ap = { x: a.x + 0.5, y: a.y + 1, z: a.z + 0.5 };
      if (!zones.blocking(t.zones, ap, "noLand") && !zones.blocking(t.zones, ap, "noCast")) {
        if (!t.approachLogged) log("TRAVEL", `goal is inside ${zn.name}, warps aim for its approach ${fmt(a)}, then walk`);
        t.approachLogged = true;
        return d3(ap, p) > EDGE_REACHED ? { ...a, label: `approach to ${zn.name}`, edge: true } : null;
      }
    }
    if (t.edge && flat(p, t.edge.from) < SAME_SPOT) return t.edge.spot && d3(t.edge.spot, p) > EDGE_REACHED ? t.edge.spot : null;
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
        if (!spot || zones.blocking(t.zones, spot, "noLand") || zones.blocking(t.zones, spot, "noCast")) continue;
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
        } else segs.push({ kind: "it", nodes: [n], target: supportOf(n), est: IT_HOP_S * IT_PACE.ratio, fallback: n.fallback ? { kind: "warp", node: n.fallback, castAt: prev } : null });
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
    const start = kind === "ether"
      ? () => etherwarp.findPathAsync(fromArg, goal, { budgetMs: PLANNER_BUDGET_MS })
      : kind === "it"
        ? () => transmission.findPathAsync(fromArg, goal, { budgetMs: PLANNER_BUDGET_MS })
        : () => nav.findPathAsync(fromArg, goal, { allowEtherwarp: false });
    if (!known) pathq.submit({ owner, kind: purpose, log, maxMs: kind === "walk" ? WALK_QUERY_MS : ETHER_QUERY_MS, priority: purpose === "main" ? 0 : 1, start, onDone: (status, q, ms) => Object.assign(box, { done: true, status, ms, nodes: status === "found" && q ? Array.from(q.result() || []) : null, error: q && status !== "found" ? q.error() : null }) });
    while (!box.done) yield;
    if (kind === "it" && box.nodes && box.nodes.length && !known) box.nodes = [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, ...box.nodes.map((st) => ({ x: st.x, y: st.y, z: st.z, type: st.type === "WALK" || st.type === "JUMP" ? "WALK" : "IT" }))];
    const what = `${kind === "ether" ? "etherwarp route" : kind === "it" ? "instant transmission route" : "walk"} to ${info.label} ${fmt(target)}`;
    if (!box.nodes || !box.nodes.length) {
      if (!from && kind === "ether" && UNSTANDABLE.test(String(box.error || ""))) t.unstandable = { x: p.x, y: p.y, z: p.z };
      markMiss(kind, target, box.status === "not_ready" ? NOT_READY_MS : MISS_MS, from);
      log("PLAN", `no ${what}${from ? " (next leg)" : ""} from ${d3(p, target).toFixed(1)} out (${box.status}${box.error ? `: ${box.error}` : ""}) after ${box.ms}ms`);
      return null;
    }
    // something leads on from here, even if it's turned down: not a pocket to back out of
    if (!from) t.foundFrom = { x: p.x, y: p.y, z: p.z };
    const route = makeRoute(box.nodes, { kind, purpose, target, ...info }, from);
    const straight = d3(p, target);
    const putBack = () => (t.soft[softKey] = { at: Date.now(), from: { x: p.x, y: p.y, z: p.z }, nodes: box.nodes });
    const ratio = !strict ? DETOUR_RATIO_RELAXED : info.final ? DETOUR_RATIO : DETOUR_RATIO_PART;
    if (kind === "walk" && route.length > Math.max(straight * ratio, straight + DETOUR_EXTRA)) {
      // the only way to the goal (jungle: the temple's maze, walk only) is taken however long it is
      const only = info.final && (walkOnlyAt(p) || !warpTarget(p));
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
    if (kind === "ether" && purpose !== "better" && !info.keepWarps) return yield* mixInIt(yield* walkShortWarps(yield* smoothDetours(route, from), info, from), from);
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
    const route = makeRoute([...conn.nodes, ...hit.nodes], { kind: "replay", label: "kept route", final: true, mem: hit.route, joinedFar: true });
    const bad = zones.vet(route.nodes, t.zones, p);
    if (bad) {
      routemem.forget(hit.route);
      log("PLAN", `kept route from here dropped: ${bad.why}`);
      return null;
    }
    log("PLAN", `replaying a kept route from its node ${hit.at} after ${conn.nodes.length} nodes onto it (${describe(route)}, arrived in ${(hit.route.ms / 1000).toFixed(1)}s when kept)`);
    return route;
  }

  function* replay(purpose, from) {
    const p = from || player.pos();
    if (t.exploring || missed("replay", opts.walk, from)) return null;
    // far off a kept route only on the trip's first round from where we stand: later rounds are mid-trip
    const far = !from && purpose === "main" && t.rounds === 0 && !t.route;
    const hit = routemem.find(opts.walk, p, landable, log, GOAL_SLACK, { far, skip: t.farSkip });
    if (!hit) return null;
    if (hit.gap > routemem.JOIN_RANGE) return yield* farJoin(purpose, p, hit);
    // a slow kept route is always replayed first, so a faster way is never found: plan afresh once instead, and the
    // faster of the two is what's kept (00:13 divan: a 19-warp 38.6s zigzag replaced the 10.4s one after a reload)
    const straight = d3(hit.nodes[0], opts.walk);
    if (!from && !hit.route.explored && hit.route.ms / 1000 > straight / EXPLORE_BPS) {
      hit.route.explored = true;
      t.exploring = true;
      log("PLAN", `kept route took ${(hit.route.ms / 1000).toFixed(1)}s for ${straight.toFixed(0)} blocks, slower than ${EXPLORE_BPS} b/s: planning afresh once to look for a faster one`);
      return null;
    }
    if (!from && purpose === "main" && t.rounds === 0 && hit.at === 0 && hit.route.uses % EXPLORE_EVERY === 0 && routemem.poolSize(hit.route) < routemem.POOL_MAX) {
      const aside = yield* stepAside(p);
      if (aside) {
        t.exploring = true;
        log("PLAN", `kept route used ${hit.route.uses}x: a few steps aside, then planning afresh for another way to keep`);
        return aside;
      }
    }
    const route = makeRoute(hit.nodes, { kind: "replay", label: "kept route", final: true, mem: hit.route }, from);
    const bad = zones.vet(route.nodes, t.zones, p);
    if (bad) {
      routemem.forget(hit.route);
      log("PLAN", `kept route from here dropped: ${bad.why}`);
      return null;
    }
    log("PLAN", `replaying a kept route from its node ${hit.at} (${describe(route)}, used ${hit.route.uses}x, arrived in ${(hit.route.ms / 1000).toFixed(1)}s when kept)`);
    return yield* walkShortWarps(route, { label: "kept route", final: true, mem: hit.route }, from);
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
  function cachedPath(p) {
    const own = t.coarse && Date.now() - t.coarse.at <= COARSE_KEEP_MS ? joinPath(t.coarse, p) : null;
    if (own) return own;
    // an earlier trip's search to the same goal under the same zones
    for (const c of coarseKept) {
      if (c.ahead || c.zonesKey !== t.zonesKey || d3(c.goal, opts.walk) > GOAL_SLACK) continue;
      const rest = joinPath(c, p);
      if (!rest) continue;
      t.coarse = { ...c, at: Date.now() };
      log("TERRAIN", `reusing a search kept this lobby (${rest.length} steps from here)`);
      return rest;
    }
    // planned ahead toward the area's scanner point: only from its start, and only for this leg
    for (const c of coarseKept) {
      if (!c.ahead || d3(c.goal, opts.walk) > AHEAD_GOAL_SLACK || flat(c.nodes[0], p) > COARSE_JOIN || Math.abs(c.nodes[0].y - p.y) > 6) continue;
      const rest = joinPath(c, p);
      if (!rest) continue;
      log("TERRAIN", `using a path planned ahead from the nucleus (${rest.length} steps, toward the scanner point ${d3(c.goal, opts.walk).toFixed(0)} from the goal)`);
      return rest;
    }
    return null;
  }

  function keepPath(c) {
    t.coarse = c;
    const kept = { ...c, goal: { x: opts.walk.x, y: opts.walk.y, z: opts.walk.z }, zonesKey: t.zonesKey };
    const same = coarseKept.findIndex((k) => !k.ahead && k.zonesKey === kept.zonesKey && d3(k.goal, kept.goal) <= 2.5 && flat(k.nodes[0], c.nodes[0]) <= COARSE_JOIN);
    if (same >= 0) coarseKept.splice(same, 1);
    coarseKept.push(kept);
    if (coarseKept.length > COARSE_KEPT_MAX) coarseKept.shift();
  }

  function forgetPaths() {
    t.coarse = null;
    for (let i = coarseKept.length - 1; i >= 0; i--) if (d3(coarseKept[i].goal, opts.walk) <= (coarseKept[i].ahead ? AHEAD_GOAL_SLACK : GOAL_SLACK)) coarseKept.splice(i, 1);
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

  function* coarse(from) {
    if (!terrain.keep(log)) return null;
    const p = from || player.pos(), s = opts.walk;
    let nodes = cachedPath(p);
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
      if (nodes.length) keepPath({ nodes, reached: res.reached, at: Date.now() });
    }
    const res = { nodes };
    let pick = null, walked = 0;
    for (let i = 1; i < res.nodes.length; i++) {
      walked += d3(res.nodes[i - 1], res.nodes[i]);
      if (walked > 2 * FRONTIER_MAX) break;
      const n = res.nodes[i];
      // a point whose straight line clips the den would only get a planner route through it
      if (d3(n, p) <= FRONTIER_MAX && !unloaded({ x: n.x, y: n.y - 1, z: n.z }) && !t.zones.some((zn) => zn.noWalk && zones.entry(p, n, zn) !== null)) pick = n;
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
        if (avoidWalk(spot) || t.zones.some((zn) => zn.noWalk && zones.entry(p, spot, zn) !== null)) {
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
        if (!(missed("ether", L, from) || (L.edge && (unloaded(L) || d3(L, p) > PLANNER_RANGE)))) {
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
      if (r) return r.kind === "replay" ? yield* mixInIt(yield* smoothDetours(r, from), from) : r;
    }
    if (purpose === "better") return warps ? yield* warpGoal() : null;
    const walkable = d <= WALK_PLAN_RANGE && !unloaded(s) && !missed("walk", s, from);
    const goalSupport = supportAt(s);
    const itOpen = itAt(p) && itCheap(p, s);
    if (itAt(p) && !itOpen && !t.itClosedLogged) {
      log("PLAN", `no instant transmission to the goal: ${d3(p, s).toFixed(0)} out (over ${IT_SHORT}) and the straight line there isn't open`);
      t.itClosedLogged = true;
    }
    const itGoal = itOpen ? function* () {
      const planned = missed("it", goalSupport, from) ? null : yield* ask(purpose, "it", goalSupport, { final: true, label: "the goal" }, from);
      return planned || blindIt(from);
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
      if (!t.zones.some((zn) => zn.noWalk && zones.entry(p, bare, zn) !== null) && !missed("bare", bare)) {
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
      // set aside, not dropped: the follower slipped off an edge, the route is fine once we're back up on it (23:25
      // divan: its kept 10.4s route was forgotten on a fall by the nucleus, the trip then took 93s)
      return fail(`fell ${under.toFixed(0)} under the walk`, true);
    }
    const off = offRoute(sg.nodes, p);
    if (off <= OFF_ROUTE) sg.offAt = 0;
    else if (!sg.offAt) sg.offAt = Date.now();
    else if (Date.now() - sg.offAt > OFF_ROUTE_MS) return fail(`${off.toFixed(1)} off the route`);
    if (d3(p, sg.moved.p) > STUCK_RADIUS) sg.moved = { p, at: Date.now() };
    else if (Date.now() - sg.moved.at > SEG_STUCK_MS) return stuckFail(sg, p);
    return "moving";
  }

  function walkOnAfterHop(sg, why) {
    const p = player.pos();
    let at = 0;
    for (let i = 1; i < sg.nodes.length; i++) if (d3(sg.nodes[i], p) < d3(sg.nodes[at], p)) at = i;
    const off = d3(sg.nodes[at], p);
    if (off > OFF_ROUTE) return fail(`${why} ${off.toFixed(1)} off the walk`, true);
    if (at < sg.nodes.length - 1 && off <= NODE_REACHED) at++;
    let ok = false;
    try {
      nav.stop();
      ok = nav.followPath(sg.nodes.slice(at));
    } catch (e) {
      log("WARN", `nav.followPath threw (${e})`);
    }
    sg.startedAt = Date.now();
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
      log("ROUTE", `warp onto ${fmt(sg.support)} ${world.blockAt(sg.support.x, sg.support.y, sg.support.z)}, ${d3(p, sg.node).toFixed(1)} away${sg.tries > 1 ? ` (try ${sg.tries})` : ""}`);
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
      landed = etherwarp.etherwarpTo(sg.support.x, sg.support.y, sg.support.z);
    } catch (e) {
      etherwarp.stop();
      return fail(`etherwarpTo threw (${e})`);
    }
    if (landed) {
      etherwarp.stop();
      t.executed.push(sg.node);
      t.warps++;
      noteWarp(sg);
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
        if (!starved && off > CAST_SPOT_EXACT && off <= CAST_SPOT_MAX) {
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
      t.usedBare = true;
      sg.moved = { p, at: Date.now() };
      log("ROUTE", `nav.walkTo ${fmt(sg.target)} (nothing loaded ahead to plan onto) started=${sg.started}`);
      if (!sg.started) return fail("nav.walkTo wouldn't start");
      return "moving";
    }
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
      log("ROUTE", `instant transmission onto (${g.x}, ${g.y}, ${g.z}) from ${fmt(p)}: ${sg.nodes ? sg.nodes.length : t.route.its} teleport(s), ~${(sg.est || t.route.est).toFixed(1)}s`);
      return "moving";
    }
    if (d3(p, sg.itFrom) > 2) t.usedIt = true;
    if (transmission.failed()) return itSegFail(sg, "instant transmission gave up");
    if (!transmission.finished()) return "moving";
    learnItPace(sg);
    return advance();
  }

  function itSegFail(sg, why) {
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
    log("TRIP", `${result} after ${secs(Date.now() - t.startedAt)}, ${a.fromD.toFixed(0)} -> ${opts.distance().toFixed(0)} out: ${parts.join(", ") || "no time"}${warps}; ${a.routes} route(s), ${a.noRoute} no-route round(s)`);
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
    if (sg.kind === "walk" && shortcutNext(p)) return "moving";
    if (sg.kind === "warp") warpTickAt = Date.now();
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
    } else if (sg.kind === "walk" && !r.manaWalk && !walkOnly() && !r.cutNote && Date.now() - lastCastAt > SHORTCUT_AFTER_CAST_MS && Date.now() - (t.shortcutAt || 0) > SHORTCUT_EVERY_MS && (t.shortcutAt = Date.now()) && shortcutCandidate(sg, player.pos())) {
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
    if (unloaded(l) || d3(l, p) > PLANNER_RANGE) return false;
    return !t.zones.some((zn) => zones.distance(zn, p) < NATIVE_CLEAR || zones.distance(zn, opts.walk) < NATIVE_CLEAR);
  }

  function toNative() {
    release();
    t.mode = "native";
    t.usedNative = true;
    t.nativeAt = Date.now();
    log("TRAVEL", `no route of our own after ${t.rounds} rounds and no zone near, handing over to etherwarp.pathfindTo ${opts.distance().toFixed(1)} out`);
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
    if (etherwarp.pathfindTo(l.x, l.y, l.z, { budgetMs: PLANNER_BUDGET_MS })) {
      release();
      log("TRAVEL", `etherwarp.pathfindTo reports arrival at ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out`);
      return "arrived";
    }
    const failed = etherwarp.failed(), pathfindFailed = etherwarp.pathfindFailed();
    if (!failed && !pathfindFailed) return "moving";
    // read before stop(), which clears both flags
    etherwarp.stop();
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
    const used = t.usedNative ? "etherwarp.pathfindTo" : t.usedBare ? "nav.walkTo" : t.usedIt ? "instant transmission" : "";
    if (used) return log("PLAN", `route not kept: part of it went by ${used}`);
    // a warp that lands on the goal ends the trip before its piece does: unrecorded, the replay walks the gap (goblin roof)
    const sg = t.route && t.route.segs[t.seg], p = player.pos();
    if (sg && sg.kind === "warp" && sg.startedAt && sg.support && d3(p, { x: sg.support.x + 0.5, y: sg.support.y + 1, z: sg.support.z + 0.5 }) <= NEAR_LANDING) {
      t.executed.push(sg.node);
      t.warps++;
    }
    t.executed.push({ ...p, type: "WALK" });
    if (routemem.record(opts.walk, t.executed, ms)) log("PLAN", `kept this route for the lobby${note || ""} (${t.executed.length} nodes, ${t.warps} warps)`);
    else log("PLAN", `route not kept: ${routemem.skipped()}`);
  }

  return {
    begin() {
      release();
      const p = player.pos();
      t = { soft: {}, itRetryAt: 0, farSkip: new Set(), zones: [], zonesAt: 0, zonesKey: null, mode: "plan", planner: null, route: null, seg: 0, rounds: 0, widen: 0, retryAt: 0, misses: {}, softRejects: 0, relaxNext: false, edge: null, betterAt: 0, executed: [{ x: p.x, y: p.y, z: p.z, type: "WALK" }], warps: 0, coarse: null, next: null, nextTries: 0, usedNative: false, usedBare: false, bareAheadAt: 0, nativeAt: 0, nativeFails: 0, handFrom: undefined, handSlot: -1, droppedLogged: droppedUses, walkOnly: false, ticks: 0, bestD: Infinity, progressAt: Date.now(), startedAt: Date.now() };
      t.acct = { at: Date.now(), pos: p, ms: {}, routes: 0, noRoute: 0, warps: 0, warpMs: 0, warpMax: 0, fromD: opts.distance(), logged: false };
      refreshZones(true);
      t.walkOnly = walkOnly();
      terrain.keep(log);
      log("TRAVEL", `trip toward ${fmt(opts.walk)} from ${fmt(p)}, ${opts.distance().toFixed(1)} blocks, etherwarpSlot=${player.etherwarpSlot()}, ${routemem.count()} kept route(s), ${terrain.chunks()} recorded chunk(s)`);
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
        if (sg && sg.kind === "it" && sg.startedAt) learnItPace(sg);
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
      if (t.ticks % 100 === 0) terrain.keep(log);
      stepPlanner();
      if (t.prefetch && !t.planner) stepPrefetch();
      let res = "moving";
      if (t.mode === "run") res = runTick();
      else if (t.mode === "native") res = nativeTick();
      else if (t.mode === "nudge") res = nudgeTick();
      else if (t.mode === "creep") res = creepTick();
      else if (t.mode === "wait" && Date.now() >= t.retryAt) t.mode = "plan";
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
