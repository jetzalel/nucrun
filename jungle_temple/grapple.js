const terrainMemory = require("./terrain");
const HOOK_ID = "GRAPPLING_HOOK";
const COOLDOWN_MS = 2100;
const CONSIDER_MS = 500;
const REACH_MIN = 8;
const REACH_MAX = 45;
const MIN_SAVE = 12;
const WALK_BPS = 5;
const MIN_GAIN_S = 1;
// a hook this far under the feet on a hop that lands as high or higher is a pit hook (the pull out of the pit is all
// the model's guess): 11-18 hooks 0-6 under landed 14/14, these 12/20, the 8 failures settling where the model didn't
// put them. its saving counts at the landing rate, less a failed try. a hop down off a platform isn't one
const HOOK_DEEP = 6;
const DEEP_KEEP = 0.6;
const DEEP_FAIL_S = 1.5;
const deepHook = (p, anchor, land) => p.y - anchor.y > HOOK_DEEP && (!land || land.y >= p.y - 1);
const AIM_S = 0.4;
const HOOK_TICK_S = 0.075;
const PULL_S = 0.35;
const FLIGHT_TICK_S = 0.05;
const WATER_TOP = 0.9;
const EDGE_MARGIN = 0.6;
const EDGE_DROP = 0.6;
const REAIM_YAWS = [0, -4, 4, -8, 8];
const REAIM_PITCHES = [0, -2, 2, -4, 4, -6, 6, -12, -18, -24];
const CANDIDATES = 5;
const SUMMARY_MS = 3000;
const LAND_FLAT = 5;
const FLOOR_R = 7;
const FLOOR_DY_LO = 0.6;
const FLOOR_DY_HI = 1.1;
// travel walks on from the nearest *node* and gives up past OFF_ROUTE=8 from it, so a landing that is close to the
// route's line but far from any node is one travel sets the route aside on (11-11 18:46: 0.2 off its own prediction,
// 9.2 from a node, 47 "saved" blocks thrown away). 2 blocks of that budget are left for flight error
const LAND_NODE = 5;
const LAND_DY = 1.5;
// 135 settled reels 11-14..18 pulled 0.501 a block of offset (p10-p90 0.493-0.508)
const PULL_PER_BLOCK = 0.5;
const PULL_CAP = 3.9;
const PULL_UP = 1.0;
const JUMP_LIFT = 1.0;
const LIFT_SLACK = [0.75, 1.25];
const BODY_STEP = 0.9;
const GRID_XZ = 64;
const GRID_DOWN = 32;
const GRID_UP = 24;
// the sweeps start this far up (a -45 start took the first steep 3s hop over a 4.2s one); air reels look higher
const PITCH_UP = -10;
// an air reel: the hook reeled `reel` ticks after the cast wherever it flies. it has to land the same way reeled this
// many ticks early or late (live early reels hit 0.8-2 ticks on from our last sample)
const REEL_JIT = 1;
const REEL_TICK_S = 0.05;
const PITCH_DOWN = 12;
// standing high over the walk ahead (11-12: the top of the temple stairs, ~23 over the island) the hook has to go
// 35-40 down, past PITCH_DOWN: a search looks as far down as its lowest target node asks, plus a little
const PITCH_DOWN_MAX = 50;
const PITCH_DOWN_EXTRA = 8;
// a hop this good that passes the safety checks is taken without finishing the sweep: with the steep looks a full
// search took 3.4-5.2s while we walked on 6-18 (11-12), and the hops it found were stale by then
const EARLY_GAIN_S = 3;
// a safety variant may land at the lip of a drop this deep or less (user 11-12): a short step down, not a fall
const SMALL_DROP = 3;
// a landing this near the walk's end (the guardian, top of the temple stairs) skips the rest of it (user 11-12)
const GOAL_LAND = 7;
const GOAL_LAND_DY = 3;
// hops that landed, kept relative to the aim target (the temples all face the same way) and cast again from the same
// spot in any lobby without a search (user 11-12: the stair-top search took 3-4s and went stale)
const KEPT_HOPS_KEY = "hookHops";
const KEPT_HOPS_MAX = 8;
const KEPT_HOP_NEAR = 1.5;
const KEPT_HOP_DY = 1;
const KEPT_LANDED_OFF = 2;
// a search's length is predicted from how many looks it will make, at the measured cost of one (11-12: one 3-4s search
// inflated the guess for the next, a 0.3s one, which then planned 8 ahead and missed)
const MS_PER_LOOK_GUESS = 8;
const MS_PER_LOOK_BLEND = 0.3;
const MOVE_BPS_BLEND = 0.2;
const PITCH_STEP = 2;
// live pulls have read within ~3% of the model since the velocity read (11-11/12); 1.15 threw away the 5.6s hops off
// the top of the temple stairs (11-12, "pull 1.15: over 5 off the walk")
const PULL_SLACK = [0.9, 1.1];
// a cast on the run settles its hook ~1 block off the model (11-14 m25R: anchors 3.9 out settled at 2.9, nine hops onto
// the y114 floor all abandoned as landing short): a hop has to land safely with the anchor this much short or long too,
// which only short ground hooks fail
const ANCHOR_ERR = 1;
const ANCHOR_ERR_UNDER = 6;
const YAW_OFFSETS = [0, -8, 8, -16, 16, -24, 24];
const YAW_SAME = 3;
const SEARCH_TICK_MS = 6;
// a steep search (high over the walk) took 4-8.4s at 2 degree steps and 6ms a tick (11-12, top of the temple stairs)
const SEARCH_TICK_MS_STEEP = 10;
const PITCH_STEP_STEEP = 3;
// a safe landing off the walk still counts when it's this near the walk's end (the guardian), by the walk it saves
// against walking on from there at GOAL_WALK_FACTOR x the straight line (travel plans again from where we land)
const GOAL_PROGRESS_MAX = 30;
const GOAL_WALK_FACTOR = 1.6;
// and only from high above the walk's end (the stair top): lower down an off-walk landing near the guardian was the
// one beside the gate that walked back round (11-12 14:41)
const GOAL_PROGRESS_ABOVE = 10;
const SHORT_HOOK = 3;
// what the hook catches on that the block codes call open, and how near a second catch counts as the same spot
const PLANT = /short_grass|tall_grass|fern|flower|bush|sapling|vine|dandelion|poppy|tulip|orchid|allium|azure|daisy|lily|seagrass|kelp|roots|sprouts|moss_carpet/;
const CATCH_SAME = 1.2;
const CATCHES_MAX = 20;
const CATCHES = [];
const SETTLE_SAVE_MIN = 8;
const SETTLE_SAVE_SHARE = 0.4;
const SEARCH_DRIFT = 4;
const PREDICT_MAX = 16;
const PREDICT_SAME = 0.75;
const AIMED_SAY_MS = 3000;
// a bobber hanging off a line held by a running player never reads dead still (11-11 19:33: 0.4 from where the model
// put it, yet "never settled"), so a hop cast on the run settles on a looser reading
const HOOK_STILL = 0.02;
const HOOK_STILL_RUN = 0.2;
const HOOK_AIR_STILL_MS = 250;
// what a hop really costs, measured from the plan to the landing. the analytic guess came to ~1.3s while live hops
// took 2.8s (11-11 19:37), which let hops that lose a second pass the "1s quicker" test
const HOP_MS_BLEND = 0.3;
const HOP_SAMPLES_MIN = 2;
// travel gives the route up when we are OFF_ROUTE=8 from its nearest node, and it checks that the moment a hop ends:
// starting one from further off than this throws the route away on any abandon, however well the hook flew
const START_ON_WALK = 6;
// closing on the target eats an aimed hop's gain while we line the shot up, so one is only started with enough margin
// to still pay when the cast goes (11-11 19:45: started at 2.7s, refused a moment later for gaining under a second)
const AIM_GAIN_MARGIN = 0.6;
// a plan found mid sprint-jump is held for the feet to come down rather than thrown away (11-11 20:17 dropped a 6.8s
// hop that way); past this it has aged too much to trust
const HOLD_MS = 600;
// an aimed hop is judged by the ground it covers toward the target, not by the walk it leaves: the hook may bite the
// wall on the way in, and landing by the entrance is the point
const AIM_FAN_YAW = [0, -5, 5, -10, 10, -16, 16];
const AIM_FAN_PITCH = [0, -5, 5, -10, 10, 18, 26];
// the guardian walk's search (user 11-19 "we're overcomplicating the grapple hook"): every look in a grid round the
// walk's heading, scored by the walk it skips, kept only if aim, reel and pull errors still land on the walk
// landing spots aimed for along the walk ahead, and how far out
const AIM_SPOT_STEP = 2;
const AIM_SPOT_FROM = 8;
const AIM_SPOT_REACH = 64;
// looks tried onto one spot that land somewhere (each a full flight, ~1.5ms live)
const AIM_SPOT_TRIES = 4;
const AIM_REELS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const AIM_SETTLE_UP = 4;
const AIM_SETTLE_DOWN = 8;
const AIM_SETTLE_PASSES = 4;
const AIM_SETTLE_NEAR = 0.5;
const AIM_SETTLE_DEG_PER_BLOCK = 2.5;
const AIM_PITCH_DEG_PER_S = 60;
const AIM_CAP_STRETCH = [1.3, 1.7];
// how far up the walk a search plans for: what searches have been taking (11-24: 2-6s live, the 45 block hops they found
// were 10 blocks behind us by then)
const AIM_AHEAD_S = 2;
const AIM_AHEAD_MIN_S = 0.8;
const AIM_AHEAD_MAX_S = 4;
const AIM_AHEAD_BLOCKS = 22;
const AIM_AHEAD_BLEND = 0.5;
// the walk stands behind the planned point: aimed again from where we are, quickly, or it's behind us too
const GRID_RECHECK_MS = 8;
// jumps go on until this near the planned point (a jump lands ~3.4 on)
const ARRIVE_GROUND = 5;
const GRID_TICK_MS = 6;
// the grapple only hops inside the temple, where the other way is walking (11-20 m40AR: 0 hops in 4 trips)
const GRID_MIN_GAIN_S = 1.0;
// 461 hops 11-19..23: landing this much higher 0 of 5, under this much walk saved 7 of 25
const LOSER_UP = 9;
const LOSER_SAVES = 16;
// take-offs from the guardian that never worked (0 of 7)
const LOSER_FROM = [{ dx: -4, dy: -6, dz: 24 }];
const LOSER_FROM_R = 2;
const LOSER_FROM_DY = 1.5;
// about break-even (0.04-0.11s a try): its cooldown can cost a better one ahead, so only after this long with nothing better
const WEAK_GAIN_S = 1.4;
const WEAK_FLAT = 12;
const WEAK_STEEP_PITCH = -55;
const WEAK_STEEP_GAIN_S = 1.8;
const WEAK_WAIT_MS = 2000;
const WEAK_STALE_MS = 4000;
const GRID_KEEP = 2;
const GRID_LAND_NODE = 3;
// a misaimed variant may lose this much of the walk the hop skips (~1s)
const GRID_SAFE_LOSS = 5;
// 302 casts 11-19..24 went -0.7..+1.8 off the model (p5-p95); 3 refused every hop from (379, 117, 487)
const GRID_SAFE_AIM = 2;
// a long hop may lose more of its walk and still be worth it
const GRID_SAFE_LOSS_SHARE = 0.3;
// a plan made for a point ahead waits this long at most for us to get there before it's rechecked from wherever we are
const GRID_ARRIVE_MS = 1500;
const AIM_ANCHOR_MIN = 3;
const AIM_MIN_PROGRESS = 6;
// 11-12: from the top of the temple stairs the entrance is ~64 flat out and the drop gives the pull its full flight,
// but nothing was tried past 45, so the one hop came 7s later at the bottom
const AIM_REACH_MAX = 70;
// an aimed landing has to be on the walk itself: 11-12 one landed 9.8 off it beside the gate, wrong side of the wall,
// and the walk went back round through the gate (~5s)
const AIM_LAND_NODE = 3.5;
const AIM_SETTLE_NODE = 4.5;
// user 11-12: hop only inside the temple, and only where a clear hop crosses a large gap the walk goes round: 20+
// blocks of walk skipped, and either 1.3x the flight in walk or 4+ blocks of flight with no floor under it
const GAP_SAVE = 20;
const GAP_RATIO = 1.3;
const GAP_AIR = 4;
const GAP_DROP = 3;
// user 11-14 (m105AS, out of the low basin at y104 below the y114 floor): a hop that also climbs this much is worth it
// without a gap, since the walk up is the slow part
const GAP_CLIMB = 3;
// walk nodes ahead the area fan also aims at: patch centres alone missed the one look onto the y107 patch (11-14)
const WALK_AIM_TARGETS = 6;
const WALK_AIM_FROM = 15;
const WALK_AIM_SPACING = 6;
const GAP_STEP = 0.5;
// a hop already chosen only has to still land on the walk and still save MIN_GAIN_S; MIN_SAVE is the search's own
// prefilter, and re-demanding it from 5-11 blocks on threw away 20 of 39 refreshed hops (11-11)
const VERIFY_SAVE = 0;
const HOOK_STEP = 0.4;
// a hook dropped from the top of the temple stairs is still falling at 40 ticks ("hooked nothing" x24, 11-12)
const HOOK_TICKS_MAX = 70;
const STILL = 0.01;
// 4 refusals ever seen, the last 11-12; kept for good at 5 (any height) that one blocked 160 of 346 long trips' searches
const REFUSED_RADIUS = 2.5;
const REFUSED_DY = 4;
const REFUSED_KEEP_MS = 3 * 24 * 3600 * 1000;
const AIM_MS = 1500;
const AIM_TRIES = 3;
// ticks either side of a grid air reel's planned tick in which its middle lead alone decides
const PLANNED_REEL_WINDOW = 1.5;
// re-aims at a grid hop's landing spot while the walk carries us on before it's given up
const AIM_SPOT_REAIMS = 6;
const RESPOT_R = 10;
const RESPOT_TRIES = 8;
const RESPOT_MS = 40;
// a grid hop waits this long at most after its turn for the walk's slide to stop (below STOP_SLIDE b/t)
const STOP_WAIT_MS = 600;
const STOP_SLIDE = 0.03;
const AIM_WALK_YAW = 25;
// a reel pulls toward the bobber wherever it is, flying or settled (user 11-18). the first live early reel pulled 0.8
// ticks on from the client's last sample (manual reels 11-14..17: 1.2-2), and the jump adds 1 tick before the click.
// the band is kept narrow: under the pull cap a tick of lead moves the landing ~2 blocks, and 03:19 a 1.75-4.5 band
// over patchy temple ground never agreed while the hook passed three good spots
// 0.45 on from the first guess: 345 reels 11-19..23 pulled 1.7 ticks on from the last sample (median, every day), not 1.25
const EARLY_LEADS_JUMP = [1.95, 2.7, 3.45];
const EARLY_LEADS_REEL = [0.95, 1.7, 2.45];
// walk an early reel may give up against the planned settled hook, for not waiting out the flight and the settle
const EARLY_GIVE = 2;
const EARLY_WHY_KEEP = 14;
// an early reel given up at the click is tried again once back on the ground, this many times a hop
const EARLY_DROPS_MAX = 2;
const EARLY_MIN_MS = 100;
// a hook stopped in the air this many samples is reeled where it is; its pull has to land safely too had it moved
// on this many ticks at its last flying speed (11-19 01:44: a 2 tick pause, then 0.9 on, the pull capped and landed 6
// left of the plan on a ledge the chain never left)
const AIR_STALL_TICKS = 3;
const AIR_RESUME_TICKS = 1;
const TICK_MS = 50;
const HOOK_SPAWN_MS = 700;
const HOOK_SETTLE_MS = 600;
const HOOK_MS_PER_TICK = 80;
const JUMP_MS = 400;
const PULL_MS = 800;
const VEL_PULL_SLACK = 0.05;
const LIFTOFF_MS = 150;
const FLIGHT_MS = 4000;
const RETRY_MS = 1000;
const NO_PULLS_TO_STOP = 2;
const EYE = 1.62;
const SIDE = 0.16;
const MOTION = "CLIENTBOUND_SET_ENTITY_MOTION";
const REFUSED = /^(A magical force surrounding this area prevents you from using your grappling hook!|You cannot use this item here!)/;
const TOO_SOON = /^Whoa! Slow down there!/;

const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const rad = (deg) => (deg * Math.PI) / 180;
const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;
const clamp = (v, cap) => Math.max(-cap, Math.min(cap, v));

let refusedAt = 0;
let tooSoonAt = 0;
let motion = null;
let lobbyOff = null;
let useAt = 0;
let hopPhase = null;
let refusedSpots = [];
let keptRefusals = null;
const motions = [];
const REFUSED_KEY = "hookRefusals";
const REFUSED_KEPT_MAX = 12;
const store = typeof script !== "undefined" && script && script.get && script.set ? script : null;

function keptRefusalOffsets() {
  if (keptRefusals) return keptRefusals;
  keptRefusals = [];
  if (!store) return keptRefusals;
  try {
    const saved = JSON.parse(store.get(REFUSED_KEY) || "null");
    if (Array.isArray(saved)) keptRefusals = saved.filter((o) => o && typeof o.dx === "number" && typeof o.dz === "number" && o.at && Date.now() - o.at < REFUSED_KEEP_MS);
  } catch (e) {}
  return keptRefusals;
}

const nearRefusal = (o, p) => flat(o, p) <= REFUSED_RADIUS && Math.abs(o.y - p.y) <= REFUSED_DY;

function keepRefusal(p, t) {
  if (!store || !t) return;
  const off = { dx: +(p.x - t.x).toFixed(2), dy: +(p.y - t.y).toFixed(2), dz: +(p.z - t.z).toFixed(2), at: Date.now() };
  const kept = keptRefusalOffsets();
  if (kept.some((o) => Math.hypot(o.dx - off.dx, o.dz - off.dz) <= REFUSED_RADIUS / 2 && Math.abs((o.dy || 0) - off.dy) <= 4)) return;
  kept.push(off);
  while (kept.length > REFUSED_KEPT_MAX) kept.shift();
  try {
    store.set(REFUSED_KEY, JSON.stringify(kept));
  } catch (e) {}
}

const BLOCKERS_KEY = "hookBlockers";
const BLOCKERS_MAX = 40;
let keptBlockers = null;
function keptBlockerList() {
  if (keptBlockers) return keptBlockers;
  keptBlockers = [];
  if (!store) return keptBlockers;
  try {
    const saved = JSON.parse(store.get(BLOCKERS_KEY) || "null");
    if (Array.isArray(saved)) keptBlockers = saved.filter((o) => o && typeof o.dx === "number");
  } catch (e) {}
  return keptBlockers;
}
let blockersFor = null;
// the kept blockers placed in this lobby's temple (by its aim target), once per target
function placeBlockers(t) {
  if (!t) return;
  const key = blockerKey(t.x, t.y, t.z);
  if (blockersFor === key) return;
  blockersFor = key;
  hookBlockers.clear();
  for (const o of keptBlockerList()) hookBlockers.add(blockerKey(Math.floor(t.x) + o.dx, Math.floor(t.y) + o.dy, Math.floor(t.z) + o.dz));
}
function keepBlocker(b, t) {
  hookBlockers.add(blockerKey(b.x, b.y, b.z));
  if (!store || !t) return;
  const o = { dx: b.x - Math.floor(t.x), dy: b.y - Math.floor(t.y), dz: b.z - Math.floor(t.z) };
  const list = keptBlockerList();
  if (list.some((q) => q.dx === o.dx && q.dy === o.dy && q.dz === o.dz)) return;
  list.push(o);
  while (list.length > BLOCKERS_MAX) list.shift();
  try {
    store.set(BLOCKERS_KEY, JSON.stringify(list));
  } catch (e) {}
}

let keptHops = null;
function keptHopList() {
  if (keptHops) return keptHops;
  keptHops = [];
  if (!store) return keptHops;
  try {
    const saved = JSON.parse(store.get(KEPT_HOPS_KEY) || "null");
    if (Array.isArray(saved)) keptHops = saved.filter((h) => h && typeof h.dx === "number" && typeof h.yaw === "number");
  } catch (e) {}
  return keptHops;
}

// a hop that landed where it was meant to, kept by where it was cast from relative to the aim target
function keepHop(from, cast, t, gain) {
  if (!store || !t) return false;
  const h = { dx: +(from.x - t.x).toFixed(2), dy: +(from.y - t.y).toFixed(2), dz: +(from.z - t.z).toFixed(2), yaw: +cast.yaw.toFixed(1), pitch: +cast.pitch.toFixed(1), gain: +gain.toFixed(1), ...(cast.reel ? { reel: cast.reel } : {}) };
  const list = keptHopList();
  const same = list.findIndex((o) => Math.hypot(o.dx - h.dx, o.dz - h.dz) <= KEPT_HOP_NEAR && Math.abs(o.dy - h.dy) <= KEPT_HOP_DY);
  if (same >= 0 && list[same].gain >= h.gain) return false;
  if (same >= 0) list.splice(same, 1);
  list.push(h);
  while (list.length > KEPT_HOPS_MAX) list.shift();
  try {
    store.set(KEPT_HOPS_KEY, JSON.stringify(list));
  } catch (e) {}
  return true;
}

on("chatReceive", (message) => {
  const text = util.stripColor(message || "").trim();
  if (REFUSED.test(text)) refusedAt = Date.now();
  else if (TOO_SOON.test(text)) tooSoonAt = Date.now();
});
on("packetReceive", (ev) => {
  if (ev.name !== MOTION) return;
  const d = ev.data();
  motion = { at: Date.now(), v: { x: d.x, y: d.y, z: d.z } };
  motions.push(motion);
  if (motions.length > 20) motions.shift();
});
on("packetSend", (ev) => {
  if (ev.name === packet.SERVERBOUND_USE_ITEM && !ev.isCanceled()) useAt = Date.now();
});
on("worldLoad", () => {
  lobbyOff = null;
  blockersFor = null;
  hookBlockers.clear();
  refusedSpots = [];
  blocksAround = blockGrid();
});

const CODES = scan.codes();
const CODE_SLOTS = 64;
const tops = new Float64Array(CODE_SLOTS).fill(-1);
const FENCE_POST = [0.375, 0.625, 0.375, 0.625];
const quadrantBox = (q) => [q & 1 ? 0.5 : 0, q & 1 ? 1 : 0.5, q & 2 ? 0.5 : 0, q & 2 ? 1 : 0.5];
const touches = (r, x0, x1, z0, z1) => x1 > r[0] && x0 < r[1] && z1 > r[2] && z0 < r[3];
const PLAIN = 0, HIGH_PART = 1, LOW_PART = 2;
const shapeKind = new Int8Array(CODE_SLOTS);
const shapeBox = new Array(CODE_SLOTS).fill(null);
[[CODES.stairPX, [0.5, 1, 0, 1]], [CODES.stairNX, [0, 0.5, 0, 1]], [CODES.stairPZ, [0, 1, 0.5, 1]], [CODES.stairNZ, [0, 1, 0, 0.5]]].forEach(([c, box]) => {
  shapeKind[c + 1] = HIGH_PART;
  shapeBox[c + 1] = box;
});
[CODES.stairOuterNXNZ, CODES.stairOuterPXNZ, CODES.stairOuterNXPZ, CODES.stairOuterPXPZ].forEach((c, q) => {
  shapeKind[c + 1] = HIGH_PART;
  shapeBox[c + 1] = quadrantBox(q);
});
[CODES.stairInnerNXNZ, CODES.stairInnerPXNZ, CODES.stairInnerNXPZ, CODES.stairInnerPXPZ].forEach((c, q) => {
  shapeKind[c + 1] = LOW_PART;
  shapeBox[c + 1] = quadrantBox(q);
});
let thinFences = false;

function bodyTop(code) {
  let top = tops[code + 1];
  if (top < 0) {
    const h = scan.blockHeight(code);
    top = tops[code + 1] = scan.isPassable(code) ? 0 : h > 0 ? h : 1;
  }
  return top;
}

function topIn(code, x0, x1, z0, z1) {
  if (thinFences && code === CODES.fence) return touches(FENCE_POST, x0, x1, z0, z1) ? bodyTop(code) : 0;
  const kind = shapeKind[code + 1];
  if (kind === PLAIN) return bodyTop(code);
  const box = shapeBox[code + 1];
  if (kind === HIGH_PART) return touches(box, x0, x1, z0, z1) ? 1 : 0.5;
  return x0 >= box[0] && x1 <= box[1] && z0 >= box[2] && z1 <= box[3] ? 0.5 : 1;
}

const hookTop = (code, fx, fz) => (code === CODES.water ? WATER_TOP : topIn(code, fx, fx, fz, fz));

function blockGrid() {
  const SX = 2 * GRID_XZ + 1, SY = GRID_DOWN + GRID_UP + 1;
  let o = null, cells = null;
  return (p) => {
    const bx = Math.floor(p.x), by = Math.floor(p.y), bz = Math.floor(p.z);
    if (!o || Math.abs(bx - o.x) > GRID_XZ / 2 || Math.abs(bz - o.z) > GRID_XZ / 2 || Math.abs(by - o.y) > GRID_DOWN / 2) {
      o = { x: bx, y: by, z: bz };
      cells = new Int8Array(SX * SY * SX);
    }
    const mine = cells, x0 = o.x - GRID_XZ, y0 = o.y - GRID_DOWN, z0 = o.z - GRID_XZ;
    return (x, y, z) => {
      const ix = x - x0, iy = y - y0, iz = z - z0;
      if (ix < 0 || ix >= SX || iy < 0 || iy >= SY || iz < 0 || iz >= SX) return world.code({ x, y, z });
      const i = (ix * SY + iy) * SX + iz;
      let c = mine[i];
      if (c === 0) {
        // an unloaded block isn't kept: read once while the chunk was out, it stayed open for the grid's life (11-12:
        // the hook model flew 20 through the stair floor that the real hook landed on 4.7 out)
        const v = world.code({ x, y, z });
        if (v < 0) return v;
        mine[i] = c = v + 2;
      }
      return c - 2;
    };
  };
}

let blocksAround = blockGrid();

// blocks a real hook stopped on that the model reads as open (11-12: on the temple stairs a hook planned 20 out stopped
// 4.7 out on something there): solid for the hook from then on, kept relative to the aim target like refusals
const hookBlockers = new Set();
const blockerKey = (x, y, z) => `${x},${y},${z}`;

// fitted on 250 logged casts (11-18): each tick's step is the last one x0.92 less 0.03 down (vanilla's bobber), and it
// keeps none of our running speed (95 casts on the move: 0.26 median off without it, 0.71 with); was 0.04 inside the drag
const HOOK_SPEED = 1.5;
const HOOK_DRAG = 0.92;
const HOOK_GRAVITY = 0.03;
const hookCodes = (codeAt0) => (hookBlockers.size ? (x, y, z) => (hookBlockers.has(blockerKey(x, y, z)) ? CODES.solid : codeAt0(x, y, z)) : codeAt0);
function hookStops(codeAt, qx, qy, qz) {
  const bx = Math.floor(qx), by = Math.floor(qy), bz = Math.floor(qz), up = qy - by;
  return hookTop(codeAt(bx, by, bz), qx - bx, qz - bz) > up || bodyTop(codeAt(bx, by - 1, bz)) > 1 + up;
}

function hookFlight(eye, yaw, pitch, codeAt0, maxTicks = 60, vel = null) {
  const codeAt = hookCodes(codeAt0);
  const yr = rad(yaw), pr = rad(pitch);
  let px = eye.x - Math.cos(yr) * SIDE, py = eye.y - 0.1, pz = eye.z - Math.sin(yr) * SIDE;
  let mx = -Math.sin(yr) * Math.cos(pr) * HOOK_SPEED + (vel ? vel.x : 0), my = -Math.sin(pr) * HOOK_SPEED - HOOK_GRAVITY, mz = Math.cos(yr) * Math.cos(pr) * HOOK_SPEED + (vel ? vel.z : 0);
  for (let tick = 0; tick < maxTicks; tick++) {
    const steps = Math.max(1, Math.ceil(Math.hypot(mx, my, mz) / HOOK_STEP));
    for (let i = 1; i <= steps; i++) {
      const qx = px + (mx * i) / steps, qy = py + (my * i) / steps, qz = pz + (mz * i) / steps;
      if (hookStops(codeAt, qx, qy, qz)) return { point: { x: qx, y: qy, z: qz }, ticks: tick + i / steps };
    }
    px += mx;
    py += my;
    pz += mz;
    mx *= HOOK_DRAG;
    my = my * HOOK_DRAG - HOOK_GRAVITY;
    mz *= HOOK_DRAG;
  }
  return null;
}

// the hook's flight tick by tick (as hookFlight), held where it stops; path.stop is the tick it stopped at, if it did
function hookPath(eye, yaw, pitch, codeAt0, maxTicks, vel = null) {
  const codeAt = hookCodes(codeAt0);
  const yr = rad(yaw), pr = rad(pitch);
  let px = eye.x - Math.cos(yr) * SIDE, py = eye.y - 0.1, pz = eye.z - Math.sin(yr) * SIDE;
  let mx = -Math.sin(yr) * Math.cos(pr) * HOOK_SPEED + (vel ? vel.x : 0), my = -Math.sin(pr) * HOOK_SPEED - HOOK_GRAVITY, mz = Math.cos(yr) * Math.cos(pr) * HOOK_SPEED + (vel ? vel.z : 0);
  const path = [{ x: px, y: py, z: pz }];
  for (let tick = 0; tick < maxTicks; tick++) {
    const steps = Math.max(1, Math.ceil(Math.hypot(mx, my, mz) / HOOK_STEP));
    for (let i = 1; i <= steps; i++) {
      const qx = px + (mx * i) / steps, qy = py + (my * i) / steps, qz = pz + (mz * i) / steps;
      if (hookStops(codeAt, qx, qy, qz)) {
        path.stop = tick + i / steps;
        while (path.length <= maxTicks) path.push({ x: qx, y: qy, z: qz });
        return path;
      }
    }
    px += mx;
    py += my;
    pz += mz;
    path.push({ x: px, y: py, z: pz });
    mx *= HOOK_DRAG;
    my = my * HOOK_DRAG - HOOK_GRAVITY;
    mz *= HOOK_DRAG;
  }
  return path;
}
function hookAt(path, k) {
  const i = Math.max(0, Math.min(path.length - 1, Math.floor(k))), j = Math.min(path.length - 1, i + 1), f = Math.max(0, k - i);
  const a = path[i], b = path[j];
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
}

// a flying hook `ticks` on from `at`, `move` being its last tick's step; where it stops if it hits something first
function hookAhead(at, move, ticks, codeAt0) {
  const codeAt = hookCodes(codeAt0);
  let px = at.x, py = at.y, pz = at.z, mx = move.x, my = move.y, mz = move.z;
  for (let t = 0; t < ticks; t++) {
    mx *= HOOK_DRAG;
    my = my * HOOK_DRAG - HOOK_GRAVITY;
    mz *= HOOK_DRAG;
    const f = Math.min(1, ticks - t), steps = Math.max(1, Math.ceil((Math.hypot(mx, my, mz) * f) / HOOK_STEP));
    for (let i = 1; i <= steps; i++) {
      const qx = px + (mx * f * i) / steps, qy = py + (my * f * i) / steps, qz = pz + (mz * f * i) / steps;
      if (hookStops(codeAt, qx, qy, qz)) return { x: qx, y: qy, z: qz, stopped: true };
    }
    px += mx * f;
    py += my * f;
    pz += mz * f;
  }
  return { x: px, y: py, z: pz, stopped: false };
}

function bodyHits(x, y, z, codeAt) {
  const x1 = Math.floor(x + 0.3), y1 = Math.floor(y + 1.8 - 1e-6), z1 = Math.floor(z + 0.3);
  for (let bx = Math.floor(x - 0.3); bx <= x1; bx++) {
    for (let bz = Math.floor(z - 0.3); bz <= z1; bz++) {
      const fx0 = Math.max(0, x - 0.3 - bx), fx1 = Math.min(1, x + 0.3 - bx), fz0 = Math.max(0, z - 0.3 - bz), fz1 = Math.min(1, z + 0.3 - bz);
      for (let by = Math.floor(y) - 1; by <= y1; by++) {
        const top = topIn(codeAt(bx, by, bz), fx0, fx1, fz0, fz1);
        if (top > 0 && by + top > y + 1e-6) return true;
      }
    }
  }
  return false;
}

function groundUnder(x, y, z, codeAt) {
  let best = -Infinity;
  for (let bx = Math.floor(x - 0.3); bx <= Math.floor(x + 0.3); bx++) {
    for (let bz = Math.floor(z - 0.3); bz <= Math.floor(z + 0.3); bz++) {
      const fx0 = Math.max(0, x - 0.3 - bx), fx1 = Math.min(1, x + 0.3 - bx), fz0 = Math.max(0, z - 0.3 - bz), fz1 = Math.min(1, z + 0.3 - bz);
      for (let by = Math.floor(y) - 2; by <= Math.floor(y); by++) {
        const top = by + topIn(codeAt(bx, by, bz), fx0, fx1, fz0, fz1);
        if (top > by && top <= y + 1e-6) best = Math.max(best, top);
      }
    }
  }
  return best;
}

// the floor a step up or two down from y, else y itself
function feetAt(at, y, codeAt) {
  const g = groundUnder(at.x, y + 0.6, at.z, codeAt);
  return g > -Infinity ? g : y;
}

// the longest stretch of the straight line from p to land with no floor within GAP_DROP under the lower end
function airRun(p, land, codeAt) {
  const d = flat(p, land), n = Math.max(1, Math.ceil(d / GAP_STEP));
  const top = Math.floor(Math.max(p.y, land.y)), low = Math.floor(Math.min(p.y, land.y)) - GAP_DROP;
  let run = 0, best = 0;
  for (let i = 1; i < n; i++) {
    const x = Math.floor(p.x + ((land.x - p.x) * i) / n), z = Math.floor(p.z + ((land.z - p.z) * i) / n);
    let floor = false;
    for (let y = top; y >= low && !floor; y--) floor = !scan.isPassable(codeAt(x, y, z));
    run = floor ? 0 : run + d / n;
    best = Math.max(best, run);
  }
  return best;
}

// 3d distance from p to the stretch a-b
function lineOff(a, b, p) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len2 = dx * dx + dy * dy + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len2)) : 0;
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y, a.z + dz * t - p.z);
}

// how far the ground drops just past the landing, the way we're still moving (0 when it doesn't)
function edgeDrop(land, v, codeAt) {
  const speed = Math.hypot(v.x, v.z);
  if (speed < 1e-6) return 0;
  const x = land.x + (v.x / speed) * EDGE_MARGIN, z = land.z + (v.z / speed) * EDGE_MARGIN;
  let ahead = groundUnder(x, land.y + 0.01, z, codeAt);
  // groundUnder looks 2 down: past that, look on down to SMALL_DROP + 1
  for (let y = Math.floor(land.y) - 3; ahead === -Infinity && y >= Math.floor(land.y) - SMALL_DROP - 1; y--) ahead = groundUnder(x, y + 1, z, codeAt);
  return ahead === -Infinity ? Infinity : Math.max(0, land.y - ahead);
}

function onEdge(land, v, codeAt) {
  return edgeDrop(land, v, codeAt) > EDGE_DROP;
}

// a safety variant at the lip of a short drop still ends up somewhere to stand
const badEdge = (land, v, codeAt) => edgeDrop(land, v, codeAt) > SMALL_DROP;

function sweep(from, delta, hits) {
  const n = Math.max(1, Math.ceil(Math.abs(delta) / BODY_STEP));
  let at = from;
  for (let i = 1; i <= n; i++) {
    const next = from + (delta * i) / n;
    if (hits(next)) return { at, blocked: true, next };
    at = next;
  }
  return { at, blocked: false, next: at };
}

// a flight that comes down into water ends there: the fall stops in it, and a swim out is slow but safe (user 11-12)
const inWater = (x, y, z, codeAt) => CODES.water !== undefined && codeAt(Math.floor(x), Math.floor(y), Math.floor(z)) === CODES.water;

function fly(feet, v0, codeAt, lift = JUMP_LIFT) {
  let px = feet.x, pz = feet.z;
  let py = sweep(feet.y, lift, (ny) => bodyHits(px, ny, pz, codeAt)).at;
  let vx = v0.x, vy = v0.y, vz = v0.z;
  for (let tick = 0; tick < 60; tick++) {
    if (tick && vy < 0 && inWater(px, py, pz, codeAt)) return { x: px, y: py, z: pz, ticks: tick, water: true };
    const y = sweep(py, vy, (ny) => bodyHits(px, ny, pz, codeAt));
    if (y.blocked && vy < 0) {
      const ground = groundUnder(px, y.at, pz, codeAt);
      return { x: px, y: ground > -Infinity ? ground : Math.floor(y.next) + 1, z: pz, ticks: tick + 1 };
    }
    py = y.at;
    if (y.blocked) vy = 0;
    const zFirst = Math.abs(vx) < Math.abs(vz);
    for (let a = 0; a < 2; a++) {
      if ((a === 0) === zFirst) {
        const m = sweep(pz, vz, (nz) => bodyHits(px, py, nz, codeAt));
        pz = m.at;
        if (m.blocked) vz = 0;
      } else {
        const m = sweep(px, vx, (nx) => bodyHits(nx, py, pz, codeAt));
        px = m.at;
        if (m.blocked) vx = 0;
      }
    }
    vx *= 0.91;
    vy = (vy - 0.08) * 0.98;
    vz *= 0.91;
  }
  return null;
}

const pullFor = (d) => ({ x: clamp(PULL_PER_BLOCK * d.x, PULL_CAP), y: PULL_UP, z: clamp(PULL_PER_BLOCK * d.z, PULL_CAP) });

function hookSlot() {
  const slot = player.itemBySkyblockId([HOOK_ID]);
  return slot >= 0 && slot <= 8 ? slot : -1;
}

module.exports = function createGrapple(opts) {
  const aimTarget = typeof opts.aimAt === "function" ? opts.aimAt : null;
  const within = typeof opts.within === "function" ? opts.within : null;
  let outsideSaid = false;
  const { log } = opts;
  const goalOf = typeof opts.guardian === "function" ? opts.guardian : null;
  let gridSearch = null;
  let weakSince = 0, weakSeenAt = 0;
  let gridSaidCost = false;
  let hop = null;
  let nextAt = 0;
  let consideredAt = 0;
  let noPulls = 0;
  let tried = new Set();
  let announced = false;
  let noHookSaid = false;
  let flown = new Map();
  let msPerLook = MS_PER_LOOK_GUESS;
  let moveBps = WALK_BPS;
  let aimAheadS = AIM_AHEAD_S;
  let lastTickP = null;
  let lastTickAt = 0;
  let aimedSaidAt = 0;
  // why no hop is being looked for, said when it changes and every few seconds (11-14: 17s of silence past a good hop)
  let idleWhy = null, idleSaidAt = 0;
  const idle = (why, now) => {
    if (why !== idleWhy || now - idleSaidAt >= AIMED_SAY_MS) log("GRAPPLE", `not searching: ${why}`);
    if (why !== idleWhy || now - idleSaidAt >= AIMED_SAY_MS) idleSaidAt = now;
    idleWhy = why;
    return null;
  };
  let offWalkSaidAt = 0;
  let held = null;
  let hopMs = 0;
  let hopSamples = 0;
  let search = null;

  function cumulative(nodes, p, i0) {
    const cum = new Array(nodes.length).fill(0);
    cum[i0] = d3(p, nodes[i0]);
    for (let i = i0 + 1; i < nodes.length; i++) cum[i] = cum[i - 1] + d3(nodes[i - 1], nodes[i]);
    return cum;
  }

  function walkAimTargets(nodes, p) {
    const i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0), out = [];
    let last = -Infinity;
    for (let j = i0 + 1; j < nodes.length && out.length < WALK_AIM_TARGETS; j++) {
      if (cum[j] < WALK_AIM_FROM || cum[j] - last < WALK_AIM_SPACING || flat(p, nodes[j]) > REACH_MAX) continue;
      last = cum[j];
      out.push(nodes[j]);
    }
    return out;
  }

  function nearestIndex(nodes, p) {
    let best = 0;
    for (let i = 1; i < nodes.length; i++) if (d3(nodes[i], p) < d3(nodes[best], p)) best = i;
    return best;
  }

  // judged against the walk's line, not its nodes: travel walks on from the stretch we land on (11-12: a kept route's
  // sparse nodes made every landing "over 6 from a walk node", 92 refused in one trip)
  function landsOnWalk(nodes, i0, cum, land, nodeMax = LAND_NODE, fromY = -Infinity) {
    let best = -1;
    const within = Math.min(LAND_FLAT, nodeMax);
    const end = nodes[nodes.length - 1];
    if (nodes.length > i0 + 1 && d3(land, end) <= GOAL_LAND && Math.abs(land.y - end.y) <= GOAL_LAND_DY) best = cum[nodes.length - 1];
    for (let k = i0 + 1; k < nodes.length; k++) {
      const a = nodes[k - 1], b = nodes[k];
      const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((land.x - a.x) * dx + (land.z - a.z) * dz) / len2)) : 1;
      const q = { x: a.x + dx * t, y: a.y + (b.y - a.y) * t, z: a.z + dz * t };
      const level = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), land.y));
      const off = flat(land, q);
      if (off <= within && Math.abs(land.y - level) <= LAND_DY) best = Math.max(best, cum[k - 1] + d3(a, q) - off);
    }
    if (best < 0 && nodes.length > i0 + 1 && fromY - end.y >= GOAL_PROGRESS_ABOVE) {
      const dEnd = d3(land, end);
      if (dEnd <= GOAL_PROGRESS_MAX) best = Math.max(best, cum[nodes.length - 1] - GOAL_WALK_FACTOR * dEnd);
      if (best <= 0) best = -1;
    }
    return best;
  }

  function landingResult(p, d, scale, nodes, i0, cum, solid, lift = JUMP_LIFT, thin = false, minSave = MIN_SAVE, safeOnly = false) {
    const v = pullFor({ x: d.x * scale, z: d.z * scale });
    const key = `${p.x},${p.y},${p.z},${v.x.toFixed(3)},${v.z.toFixed(3)},${lift},${thin}`;
    let land = flown.get(key);
    if (land === undefined) {
      thinFences = thin;
      try {
        land = fly(p, v, solid, lift);
      } finally {
        thinFences = false;
      }
      flown.set(key, land);
    }
    if (!land) return { reason: "no landing" };
    // a safety variant that ends in the water is a slow swim, not a fall: safe (user 11-12, the temple island)
    if (land.water) return safeOnly ? { there: { land, saves: 0 } } : { reason: "lands in water" };
    if (safeOnly ? badEdge(land, v, solid) : onEdge(land, v, solid)) return { reason: "on an edge" };
    if (!safeOnly && flat(land, p) < REACH_MIN) return { reason: `under ${REACH_MIN} flat` };
    const along = landsOnWalk(nodes, i0, cum, land, LAND_NODE, p.y);
    if (along < 0) return { reason: `over ${LAND_NODE} off the walk` };
    if (safeOnly) return { there: { land, saves: Math.max(0, along) } };
    if (along < minSave) return { reason: `under ${minSave} saved` };
    return { there: { land, saves: along } };
  }

  function landing(p, d, scale, nodes, i0, cum, solid, lift = JUMP_LIFT, thin = false, minSave = MIN_SAVE, safeOnly = false) {
    return landingResult(p, d, scale, nodes, i0, cum, solid, lift, thin, minSave, safeOnly).there || null;
  }

  function secondsSaved(hop, p) {
    const guess = AIM_S + (hop.reel ? REEL_TICK_S : HOOK_TICK_S) * hop.ticks + PULL_S + FLIGHT_TICK_S * hop.land.ticks;
    const cost = hopSamples >= HOP_SAMPLES_MIN ? Math.max(guess, hopMs / 1000) : guess;
    const gain = hop.saves / WALK_BPS - cost;
    if (!p || !deepHook(p, hop.anchor, hop.land)) return gain;
    hop.deep = true;
    return gain * DEEP_KEEP - DEEP_FAIL_S;
  }

  // a hop worth taking crosses a gap: the walk goes the long way round it, or the flight is over open air
  function gapReason(p, land, saves, solid) {
    if (saves < GAP_SAVE) return `under ${GAP_SAVE} saved`;
    if (saves >= GAP_RATIO * flat(p, land) || airRun(p, land, solid) >= GAP_AIR || land.y - p.y >= GAP_CLIMB) return null;
    return "no gap crossed";
  }

  function hopFrom(p, look, nodes, i0, cum, solid, st, minSave = MIN_SAVE) {
    const count = (k) => st && (st[k] = (st[k] || 0) + 1);
    const hit = hookFlight({ x: p.x, y: p.y + EYE, z: p.z }, look.yaw, look.pitch, solid, HOOK_TICKS_MAX);
    if (!hit || hit.ticks > HOOK_TICKS_MAX) return count("noHit"), null;
    const got = landingResult(p, { x: hit.point.x - p.x, z: hit.point.z - p.z }, 1, nodes, i0, cum, solid, JUMP_LIFT, false, minSave);
    const there = got.there;
    if (!there) return count(got.reason), null;
    const gap = minSave > 0 ? gapReason(p, there.land, there.saves, solid) : null;
    if (gap) return count(gap), null;
    const hop = { anchor: hit.point, ticks: hit.ticks, ...there };
    hop.gain = secondsSaved(hop, p);
    if (st) st.bestGain = Math.max(st.bestGain || 0, hop.gain);
    if (hop.gain < MIN_GAIN_S) return count("lowGain"), null;
    return hop;
  }

  function liftProof(p, d, nodes, i0, cum, solid) {
    return LIFT_SLACK.every((lift) => landing(p, d, 1, nodes, i0, cum, solid, lift, false, 0, true)) && !!landing(p, d, 1, nodes, i0, cum, solid, JUMP_LIFT, true, 0, true);
  }

  function forgiving(p, anchor, nodes, i0, cum, solid, st) {
    const d = { x: anchor.x - p.x, z: anchor.z - p.z };
    const checks = [
      [`pull ${PULL_SLACK[0]}`, landingResult(p, d, PULL_SLACK[0], nodes, i0, cum, solid, JUMP_LIFT, false, 0, true)],
      [`pull ${PULL_SLACK[1]}`, landingResult(p, d, PULL_SLACK[1], nodes, i0, cum, solid, JUMP_LIFT, false, 0, true)],
      [`lift ${LIFT_SLACK[0]}`, landingResult(p, d, 1, nodes, i0, cum, solid, LIFT_SLACK[0], false, 0, true)],
      [`lift ${LIFT_SLACK[1]}`, landingResult(p, d, 1, nodes, i0, cum, solid, LIFT_SLACK[1], false, 0, true)],
      ["thin fences", landingResult(p, d, 1, nodes, i0, cum, solid, JUMP_LIFT, true, 0, true)],
    ];
    let ok = true;
    for (const [name, result] of checks) {
      if (result.there) continue;
      ok = false;
      if (st) {
        st.tolerance = st.tolerance || {};
        const failure = `${name}: ${result.reason}`;
        st.tolerance[failure] = (st.tolerance[failure] || 0) + 1;
      }
    }
    return ok;
  }

  function reaim(p, cast, nodes, solid, st, running = false) {
    const i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const candidates = [];
    for (const dy of REAIM_YAWS) {
      for (const dp of REAIM_PITCHES) {
        const look = { yaw: wrap(cast.yaw + dy), pitch: Math.max(PITCH_UP, Math.min(PITCH_DOWN_MAX, cast.pitch + dp)) };
        const hop = running ? runHop(p, look, nodes, solid) : hopFrom(p, look, nodes, i0, cum, solid, st, VERIFY_SAVE);
        if (hop && hop.gain >= MIN_GAIN_S) candidates.push({ key: `${Math.round(look.yaw)},${look.pitch}`, cast: look, ...hop });
      }
    }
    candidates.sort((a, b) => b.gain - a.gain || Math.abs(a.cast.pitch) - Math.abs(b.cast.pitch));
    for (const candidate of candidates) {
      if (forgiving(p, candidate.anchor, nodes, i0, cum, solid, st)) return candidate;
      if (st) st.forgiving = (st.forgiving || 0) + 1;
    }
    return null;
  }

  function whyNot(st) {
    const parts = [];
    for (const [k, n] of Object.entries(st)) {
      if (k === "bestGain") parts.push(`best ${n.toFixed(1)}s`);
      else if (k === "tolerance") for (const [name, c] of Object.entries(n)) parts.push(`${name} x${c}`);
      else parts.push(`${k} x${n}`);
    }
    return parts.join(", ") || "nothing tried";
  }

  // the point `dist` further along the walk, or null when the walk ends before it
  function aheadOnWalk(nodes, p, dist) {
    const i0 = nearestIndex(nodes, p);
    let left = dist, a = { x: p.x, y: p.y, z: p.z };
    for (let i = i0; i < nodes.length - 1; i++) {
      const b = nodes[i + 1];
      const seg = d3(a, b);
      if (seg > 0) {
        if (seg >= left) {
          const k = left / seg;
          return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
        }
        left -= seg;
      }
      a = b;
    }
    return null;
  }

  // the floor under a point ahead on the walk, found from the walk's own height there: from ours instead, a walk down
  // the temple stairs planned 2 over the floor (11-18 02:39, y 119 for 117) and every shipped hop's height missed it
  function walkFeet(at, here, solid) {
    const g = groundUnder(at.x, at.y + 0.6, at.z, solid);
    return g > -Infinity ? g : feetAt(at, Math.max(here.y, at.y), solid);
  }

  // how much closer to the target this pull would put us, and is the landing somewhere to stand
  const runVel = () => null;

  // how far along the walk a landing puts us, judged as tight as a gate: -1 when it's off the walk
  function alongWalk(nodes, p, land, nodeMax) {
    const i0 = nearestIndex(nodes, p);
    return landsOnWalk(nodes, i0, cumulative(nodes, p, i0), land, nodeMax, p.y);
  }

  // where the reel pulls toward: the settled hook, or with look.reel the hook still flying that many ticks on (and at
  // the early and late ends of the reel's timing, in leads)
  function anchorOf(p, look, solid) {
    const eye = { x: p.x, y: p.y + EYE, z: p.z };
    if (!look.reel) {
      const hit = hookFlight(eye, look.yaw, look.pitch, solid, HOOK_TICKS_MAX, runVel());
      return !hit || hit.ticks > HOOK_TICKS_MAX ? { reason: "hooked nothing" } : { point: hit.point, ticks: hit.ticks };
    }
    const path = hookPath(eye, look.yaw, look.pitch, solid, Math.ceil(look.reel + REEL_JIT) + 1, runVel());
    if (path.stop !== undefined && path.stop <= look.reel + REEL_JIT) return { reason: "hook stops before the reel" };
    return { point: hookAt(path, look.reel), ticks: look.reel, reel: look.reel, leads: [hookAt(path, look.reel - REEL_JIT), hookAt(path, look.reel + REEL_JIT)] };
  }

  function aimedHop(p, look, t, solid, lift = JUMP_LIFT, thin = false, margin = false, walk = null) {
    const hit = anchorOf(p, look, solid);
    if (hit.reason) return { reason: hit.reason };
    const anchor = hit.point;
    if (flat(p, anchor) < AIM_ANCHOR_MIN) return { reason: `hook under ${AIM_ANCHOR_MIN} flat` };
    const d = { x: anchor.x - p.x, z: anchor.z - p.z };
    const v = pullFor(d);
    thinFences = thin;
    let land;
    try {
      land = fly(p, v, solid, lift);
    } finally {
      thinFences = false;
    }
    if (!land) return { reason: "no landing" };
    // the safety variants (no walk given) may end in water; the hop itself has to land on the walk
    if (land.water) return walk ? { reason: "lands in water" } : { hop: { anchor, ticks: hit.ticks, land, saves: 0, gain: 0 } };
    if (walk ? onEdge(land, v, solid) : badEdge(land, v, solid)) return { reason: "on an edge" };
    const closer = flat(p, t) - flat(land, t);
    if (closer < AIM_MIN_PROGRESS) return { reason: `only ${closer.toFixed(0)} closer` };
    const along = walk ? alongWalk(walk, p, land, AIM_LAND_NODE) : closer;
    if (along < AIM_MIN_PROGRESS) return { reason: along < 0 ? `lands over ${AIM_LAND_NODE} off the walk` : `only ${along.toFixed(0)} along the walk` };
    const gap = walk && margin ? gapReason(p, land, along, solid) : null;
    if (gap) return { reason: gap };
    const hop = { anchor, ticks: hit.ticks, land, saves: along };
    if (hit.reel) {
      const leads = leadLands(p, hit, solid, lift, walk);
      if (leads.reason) return leads;
      Object.assign(hop, { reel: hit.reel, leadLands: leads.lands });
    }
    hop.gain = secondsSaved(hop, p);
    const need = MIN_GAIN_S + (margin ? AIM_GAIN_MARGIN : 0);
    return hop.gain < need ? { reason: `under ${need.toFixed(1)}s gain` } : { hop };
  }

  // an air reel reeled REEL_JIT early or late lands somewhere safe too, in the same landing area or a better one
  function leadLands(p, hit, solid, lift, walk) {
    const lands = [];
    for (const [i, a] of hit.leads.entries()) {
      const v = pullFor({ x: a.x - p.x, z: a.z - p.z });
      const land = fly(p, v, solid, lift);
      const when = i ? "late" : "early";
      if (!land) return { reason: `reel ${REEL_JIT} ${when}: no landing` };
      if (walk && land.water) return { reason: `reel ${REEL_JIT} ${when}: lands in water` };
      if (walk && onEdge(land, v, solid)) return { reason: `reel ${REEL_JIT} ${when}: on an edge` };
      lands.push(land);
    }
    return { lands };
  }

  // the same pull and lift slack the searched hops prove, but asking only that the variant still lands safely and
  // still gets us closer
  function aimedForgiving(p, look, t, solid, st, area = null) {
    const checks = [
      [`pull ${PULL_SLACK[0]}`, { scale: PULL_SLACK[0] }],
      [`pull ${PULL_SLACK[1]}`, { scale: PULL_SLACK[1] }],
      [`anchor ${ANCHOR_ERR} short`, { shift: -ANCHOR_ERR }],
      [`anchor ${ANCHOR_ERR} long`, { shift: ANCHOR_ERR }],
      [`lift ${LIFT_SLACK[0]}`, { lift: LIFT_SLACK[0] }],
      [`lift ${LIFT_SLACK[1]}`, { lift: LIFT_SLACK[1] }],
      ["thin fences", { thin: true }],
    ];
    let ok = true;
    for (const [name, o] of checks) {
      // lift and thin too: through aimedHop they were held to the gain, which misses a chained landing's second hop
      const got = aimedScaled(p, look, t, solid, o.scale || 1, o.shift || 0, o.shift ? area : null, o.lift || JUMP_LIFT, !!o.thin);
      if (got.hop) continue;
      ok = false;
      if (st) {
        st.tolerance = st.tolerance || {};
        const k = `${name}: ${got.reason}`;
        st.tolerance[k] = (st.tolerance[k] || 0) + 1;
      }
    }
    return ok;
  }

  // area: { nodes, rank } of an area hop, whose settled hook the hop abandons if its pull leaves that landing area
  function aimedScaled(p, look, t, solid, scale, shift = 0, area = null, lift = JUMP_LIFT, thin = false) {
    const hit = anchorOf(p, look, solid);
    if (hit.reason) return { reason: hit.reason };
    const len = Math.hypot(hit.point.x - p.x, hit.point.z - p.z);
    // long hooks were fine live (11-14 m105AS: a 12 out anchor landed 0.7 off), so only short ones are held to it; an
    // air reel's anchor error is its timing, which its early and late reels already cover
    if (shift && (len >= ANCHOR_ERR_UNDER || hit.reel)) return { hop: { land: null } };
    const k = scale * (len > 0 ? Math.max(0, len + shift) / len : 1);
    const d = { x: (hit.point.x - p.x) * k, z: (hit.point.z - p.z) * k };
    const v = pullFor(d);
    thinFences = thin;
    let land;
    try {
      land = fly(p, v, solid, lift);
    } finally {
      thinFences = false;
    }
    if (!land) return { reason: "no landing" };
    if (land.water) return { hop: { land } };
    if (badEdge(land, v, solid)) return { reason: "on an edge" };
    return flat(p, t) - flat(land, t) < 0 ? { reason: "no closer" } : { hop: { land } };
  }

  // the hook is where it is now: all that is left is whether its pull lands somewhere safe and no further off
  function aimedSettled(p, at, t, solid, nodes) {
    const v = pullFor({ x: at.x - p.x, z: at.z - p.z });
    const land = fly(p, v, solid);
    if (!land) return { reason: "its pull lands nowhere" };
    if (onEdge(land, v, solid)) return { reason: "its pull lands on an edge" };
    const closer = flat(p, t) - flat(land, t);
    if (closer < 0) return { reason: `its pull lands ${(-closer).toFixed(0)} further from ${fmt(t)}` };
    if (goalOf && nodes) {
      const saves = walkSaved(p, land, nodes, AIM_SETTLE_NODE);
      return saves < 0 ? { reason: `its pull lands over ${AIM_SETTLE_NODE} off the walk` } : { there: { land, saves } };
    }
    if (nodes && alongWalk(nodes, p, land, AIM_SETTLE_NODE) < 0) return { reason: `its pull lands over ${AIM_SETTLE_NODE} off the walk` };
    return { there: { land, saves: closer } };
  }

  // where a point sits along the walk: arc length to the nearest point of the walk's line (a level apart counts as off).
  // from the nearest node instead, a node 10 behind added 10 (11-19 13:36: "skips 18 blocks" for a 3.7 block hop)
  function walkAt(nodes, p) {
    let run = 0, best = Infinity, at = 0;
    for (let k = 1; k < nodes.length; k++) {
      const a = nodes[k - 1], b = nodes[k];
      const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2)) : 0;
      const q = { x: a.x + dx * t, y: a.y + (b.y - a.y) * t, z: a.z + dz * t };
      const d = flat(p, q) + Math.abs(p.y - q.y);
      if (d < best) { best = d; at = run + d3(a, q); }
      run += d3(a, b);
    }
    return at;
  }

  // blocks of walk a landing skips: onto the guardian's floor, or onto the walk's own line further on; -1 off both
  let walkAtFor = null;
  function walkSaved(p, land, nodes, nodeMax = GRID_LAND_NODE) {
    if (!walkAtFor || walkAtFor.nodes !== nodes || walkAtFor.p !== p) walkAtFor = { nodes, p, at: walkAt(nodes, p) };
    const from = walkAtFor.at, last = nodes.length - 1, end = nodes[last];
    let best = -1, run = 0;
    for (let k = 1; k <= last; k++) {
      const a = nodes[k - 1], b = nodes[k];
      const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((land.x - a.x) * dx + (land.z - a.z) * dz) / len2)) : 1;
      const q = { x: a.x + dx * t, y: a.y + (b.y - a.y) * t, z: a.z + dz * t };
      const level = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), land.y));
      const off = flat(land, q);
      if (off <= nodeMax && Math.abs(land.y - level) <= LAND_DY) best = Math.max(best, run + d3(a, q) - off - from);
      run += d3(a, b);
    }
    const dy = land.y - end.y;
    if (flat(land, end) <= FLOOR_R && dy >= -FLOOR_DY_LO && dy <= FLOOR_DY_HI) best = Math.max(best, run - flat(land, end) - from);
    return best;
  }

  const countWhy = (st, k) => st && (st[k] = (st[k] || 0) + 1);

  function gridHop(p, look, nodes, solid) {
    const hit = anchorOf(p, look, solid);
    return hit.reason ? { reason: hit.reason } : gridLand(p, hit.point, hit.ticks, hit.reel, nodes, solid);
  }

  // flown: a search's landings by pull, since every hook past ~8 out on an axis pulls the same
  function gridLand(p, anchor, ticks, reel, nodes, solid, flown = null) {
    if (flat(p, anchor) < AIM_ANCHOR_MIN) return { reason: `hook under ${AIM_ANCHOR_MIN} flat` };
    const v = pullFor({ x: anchor.x - p.x, z: anchor.z - p.z });
    const key = flown ? `${v.x.toFixed(2)},${v.z.toFixed(2)}` : null;
    let land = key ? flown.get(key) : undefined;
    if (land === undefined) {
      land = fly(p, v, solid);
      if (key) flown.set(key, land);
    }
    if (!land) return { reason: "no landing" };
    if (land.water) return { reason: "lands in water" };
    if (onEdge(land, v, solid)) return { reason: "on an edge" };
    const saves = walkSaved(p, land, nodes);
    if (saves < 0) return { reason: "lands off the walk" };
    if (saves < AIM_MIN_PROGRESS) return { reason: `under ${AIM_MIN_PROGRESS} along the walk` };
    if (land.y - p.y >= LOSER_UP) return { reason: `lands ${LOSER_UP}+ up` };
    const hop = { anchor, ticks, land, saves, ...(reel ? { reel } : {}) };
    hop.gain = secondsSaved(hop, p);
    return hop.gain < GRID_MIN_GAIN_S ? { reason: `under ${GRID_MIN_GAIN_S}s gain` } : { hop };
  }

  // the hop still lands on the walk, losing at most GRID_SAFE_LOSS of it, aimed 3 off either way, reeled a tick early
  // or late, or pulled 10% short or long
  // as steps, one flight each, so a search can spread a check over ticks (one check is ~8 flights, ~14ms live)
  function gridSafeSteps(p, look, hop, nodes, solid, st) {
    const need = Math.min(hop.saves - GRID_SAFE_LOSS, hop.saves * (1 - GRID_SAFE_LOSS_SHARE));
    const lands = (name, anchor) => {
      const v = pullFor({ x: anchor.x - p.x, z: anchor.z - p.z });
      const land = fly(p, v, solid);
      const why = !land ? "no landing" : land.water ? "water" : badEdge(land, v, solid) ? "edge" : walkSaved(p, land, nodes, AIM_SETTLE_NODE) < need ? "loses the walk" : null;
      if (why) countWhy(st, `${name}: ${why}`);
      return !why;
    };
    const looks = [["yaw +3", { yaw: look.yaw + GRID_SAFE_AIM }], ["yaw -3", { yaw: look.yaw - GRID_SAFE_AIM }], ["pitch +3", { pitch: look.pitch + GRID_SAFE_AIM }], ["pitch -3", { pitch: look.pitch - GRID_SAFE_AIM }]];
    if (look.reel) looks.push(["reel early", { reel: look.reel - REEL_JIT }], ["reel late", { reel: look.reel + REEL_JIT }]);
    const steps = looks.map(([name, change]) => () => {
      const hit = anchorOf(p, { ...look, ...change }, solid);
      if (hit.reason) return countWhy(st, `${name}: ${hit.reason}`), false;
      return lands(name, hit.point);
    });
    for (const k of PULL_SLACK) steps.push(() => lands(`pull ${k}`, { x: p.x + (hop.anchor.x - p.x) * k, y: hop.anchor.y, z: p.z + (hop.anchor.z - p.z) * k }));
    return steps;
  }

  const gridSafe = (p, look, hop, nodes, solid, st) => gridSafeSteps(p, look, hop, nodes, solid, st).every((f) => f());

  // landing spots to aim for: the walk's line every AIM_SPOT_STEP from AIM_SPOT_FROM ahead of us, and the guardian's
  // floor, furthest along first
  function aimSpots(nodes, p) {
    const from = walkAt(nodes, p), out = [];
    let run = 0;
    for (let k = 1; k < nodes.length; k++) {
      const a = nodes[k - 1], b = nodes[k], len = d3(a, b);
      for (let s = Math.ceil((run - from) / AIM_SPOT_STEP) * AIM_SPOT_STEP; s <= run + len - from; s += AIM_SPOT_STEP) {
        if (s < AIM_SPOT_FROM) continue;
        const t = len > 0 ? (s + from - run) / len : 0;
        const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
        if (flat(p, q) <= AIM_SPOT_REACH) out.push(q);
      }
      run += len;
    }
    const end = nodes[nodes.length - 1];
    if (flat(p, end) <= AIM_SPOT_REACH) out.push({ x: end.x, y: end.y, z: end.z });
    return out.reverse();
  }

  // the pull whose flight comes down at t: the pull up is always PULL_UP, so the height to fall sets the ticks and
  // the ticks set the pull across; null when that is past the cap or t is over the flight's top
  function pullTo(p, t) {
    let y = p.y + JUMP_LIFT, vy = PULL_UP, carry = 0, drag = 1;
    for (let tick = 0; tick < 60; tick++) {
      if (vy < 0 && y + vy <= t.y) {
        if (!carry) return null;
        const v = { x: (t.x - p.x) / carry, y: PULL_UP, z: (t.z - p.z) / carry };
        return Math.abs(v.x) <= PULL_CAP && Math.abs(v.z) <= PULL_CAP ? v : null;
      }
      y += vy;
      vy = (vy - 0.08) * 0.98;
      carry += drag;
      drag *= 0.91;
    }
    return null;
  }

  // the looks whose hook is at the anchor for pull v when reeled at tick k: the yaw points along it, the pitch gives
  // the flat distance (hook flat travel is HOOK_SPEED cos(pitch) (1 - drag^k) / (1 - drag)); thrown up or down. an
  // axis pulled at the cap takes any anchor further out along it too, which the walk's trees may let through
  function looksFor(p, v) {
    const base = { x: v.x / PULL_PER_BLOCK, z: v.z / PULL_PER_BLOCK };
    const capX = Math.abs(v.x) >= PULL_CAP - 0.05, capZ = Math.abs(v.z) >= PULL_CAP - 0.05;
    const ds = [base];
    for (const k of AIM_CAP_STRETCH) if (capX || capZ) ds.push({ x: base.x * (capX ? k : 1), z: base.z * (capZ ? k : 1) });
    const out = [];
    for (const reel of AIM_REELS) {
      for (const d of ds) {
        const r = Math.hypot(d.x, d.z), yaw = wrap((Math.atan2(-d.x, d.z) * 180) / Math.PI);
        const c = (r * (1 - HOOK_DRAG)) / (HOOK_SPEED * (1 - Math.pow(HOOK_DRAG, reel)));
        if (c > 1) continue;
        const pitch = (Math.acos(c) * 180) / Math.PI;
        out.push({ yaw, pitch: -pitch, reel, d }, { yaw, pitch, reel, d });
      }
    }
    // flattest first: a steep throw moves its landing ~0.5 a degree of aim (11-19: every hop reeled at tick 6 at pitch
    // -36..-60, and 4 lost to a look that never held within 3 of the spot)
    return out.sort((a, b) => Math.abs(a.pitch) - Math.abs(b.pitch));
  }

  // hooks that settle on a floor at the anchor's column, any height from AIM_SETTLE_DOWN under our feet to
  // AIM_SETTLE_UP over them: no reel timing to get wrong, the look solved onto it in aimLook
  function settledLooks(p, v, solid) {
    const d = { x: v.x / PULL_PER_BLOCK, z: v.z / PULL_PER_BLOCK };
    const ax = p.x + d.x, az = p.z + d.z, bx = Math.floor(ax), bz = Math.floor(az), out = [];
    for (let y = Math.floor(p.y) + AIM_SETTLE_UP; y >= Math.floor(p.y) - AIM_SETTLE_DOWN; y--) {
      if (!scan.isSolid(solid(bx, y, bz)) || scan.isSolid(solid(bx, y + 1, bz))) continue;
      out.push({ settle: { x: ax, y: y + 1, z: az }, d });
    }
    return out;
  }

  // a settled hook's look: aimed straight at the floor point, then the pitch walked until the hook stops at its column
  function settleLook(p, want, solid) {
    const eye = { x: p.x, y: p.y + EYE, z: p.z }, tg = want.settle;
    const rw = Math.hypot(tg.x - p.x, tg.z - p.z);
    let look = { yaw: wrap((Math.atan2(-(tg.x - p.x), tg.z - p.z) * 180) / Math.PI), pitch: (-Math.atan2(tg.y - eye.y, rw) * 180) / Math.PI };
    for (let pass = 0; pass < AIM_SETTLE_PASSES; pass++) {
      const hit = anchorOf(p, look, solid);
      if (hit.reason) return { reason: hit.reason };
      const got = { x: hit.point.x - p.x, z: hit.point.z - p.z }, rg = Math.hypot(got.x, got.z);
      if (Math.hypot(hit.point.x - tg.x, hit.point.z - tg.z) <= AIM_SETTLE_NEAR) return { look, hit };
      const turn = wrap(((Math.atan2(-want.d.x, want.d.z) - Math.atan2(-got.x, got.z)) * 180) / Math.PI);
      look = { yaw: wrap(look.yaw + turn), pitch: Math.max(-89, Math.min(89, look.pitch + (rg - rw) * AIM_SETTLE_DEG_PER_BLOCK)) };
    }
    return { reason: "settled hook never stopped at its column" };
  }

  // a look's real hook (its path through the blocks), nudged once so its anchor lands on the one wanted: the hook
  // leaves from beside the eye, not from it
  function aimLook(p, want, solid) {
    if (want.settle) return settleLook(p, want, solid);
    let look = { yaw: want.yaw, pitch: want.pitch, reel: want.reel };
    for (let pass = 0; pass < 2; pass++) {
      const hit = anchorOf(p, look, solid);
      if (hit.reason) return { reason: hit.reason };
      const got = { x: hit.point.x - p.x, z: hit.point.z - p.z };
      if (pass) return { look, hit };
      const turn = wrap(((Math.atan2(-want.d.x, want.d.z) - Math.atan2(-got.x, got.z)) * 180) / Math.PI);
      const rw = Math.hypot(want.d.x, want.d.z), rg = Math.hypot(got.x, got.z);
      const c = Math.cos((look.pitch * Math.PI) / 180) * (rg > 0 ? rw / rg : 1);
      if (c > 1) return { look, hit };
      look = { ...look, yaw: wrap(look.yaw + turn), pitch: (Math.sign(look.pitch) || 1) * (Math.acos(c) * 180) / Math.PI };
    }
    return null;
  }

  // the best hop from p onto spot t, one look a step: step() is undefined while working, then { look, hop, spot } or
  // { reason } (counted in st)
  function spotAimer(p, t, nodes, solid, st) {
    const v = pullTo(p, t), looks = v ? settledLooks(p, v, solid).concat(looksFor(p, v)) : [];
    let i = 0, tries = 0, best = null, why = v ? "no look reaches its hook point" : "out of reach";
    const all = [];
    // flatter beats a little quicker: AIM_PITCH_DEG_PER_S of pitch costs a second
    const score = (c) => c.hop.gain - Math.abs(c.look.pitch) / AIM_PITCH_DEG_PER_S;
    return () => {
      if (i < looks.length && tries < AIM_SPOT_TRIES) {
        const a = aimLook(p, looks[i++], solid);
        if (!a || a.reason) { if (a) why = a.reason; return undefined; }
        tries++;
        const got = gridLand(p, a.hit.point, a.hit.ticks, a.hit.reel, nodes, solid);
        if (!got.hop) why = got.reason;
        else all.push({ look: a.look, hop: got.hop, spot: t });
        return undefined;
      }
      if (!all.length) return countWhy(st, why), { reason: why };
      // the rest in order, for the safety check to fall back on (a flatter reel 5 that fails it lost the whole spot)
      all.sort((a, b) => score(b) - score(a));
      best = { ...all[0], alts: all.slice(1) };
      return best;
    };
  }

  // aimed at landing spots on the walk from where the walk will have us when it's done, the best few checked for
  // safety, then aimed again from where we really are; each phase held to GRID_TICK_MS a tick. a brute-force look grid
  // was ~7ms a direction live on the stairs (11-19 14:03), so the search starts from the landing instead
  // null for a clear loser, and for a weak hop until nothing better has come for a while
  function worthTaking(plan, p, t, now) {
    if (!plan) return plan;
    const loser = plan.saves < LOSER_SAVES ? `saves ${plan.saves.toFixed(0)} blocks` : t && LOSER_FROM.some((o) => Math.hypot(p.x - t.x - o.dx, p.z - t.z - o.dz) <= LOSER_FROM_R && Math.abs(p.y - t.y - o.dy) <= LOSER_FROM_DY) ? "a take-off that never works" : null;
    if (loser) {
      log("GRAPPLE", `hop passed over from ${fmt(p)}: ${loser} (${plan.gain.toFixed(1)}s)`);
      return null;
    }
    const weak = plan.gain < WEAK_GAIN_S || flat(p, plan.land) < WEAK_FLAT || (plan.cast.pitch < WEAK_STEEP_PITCH && plan.gain < WEAK_STEEP_GAIN_S);
    if (!weak) {
      weakSince = 0;
      return plan;
    }
    if (!weakSince || now - weakSeenAt > WEAK_STALE_MS) weakSince = now;
    weakSeenAt = now;
    if (now - weakSince >= WEAK_WAIT_MS) {
      weakSince = 0;
      log("GRAPPLE", `weak hop (${plan.gain.toFixed(1)}s) taken: nothing better for ${WEAK_WAIT_MS / 1000}s`);
      return plan;
    }
    log("GRAPPLE", `weak hop (${plan.gain.toFixed(1)}s) from ${fmt(p)} kept back for a better one`);
    return null;
  }

  function gridPlan(nodes, here, solid, now) {
    if (!gridSearch || gridSearch.nodes !== nodes) {
      if (now - consideredAt < CONSIDER_MS) return null;
      consideredAt = now;
      const moving = Math.hypot(player.motionX(), player.motionZ()) > 0.05;
      const guess = moving ? aheadOnWalk(nodes, here, Math.min(AIM_AHEAD_BLOCKS, moveBps * aimAheadS)) : null;
      if (guess) guess.y = walkFeet(guess, here, solid);
      const p = guess || here;
      gridSearch = { phase: "aim", nodes, p: { ...p }, from: { ...here }, ahead: flat(here, p), solid, spots: aimSpots(nodes, p), next: 0, cands: [], ci: 0, safe: [], ri: 0, why: {}, tol: {}, recheck: {}, ms: 0, aimMs: 0, startedAt: Date.now(), ticks: 0 };
    }
    const s = gridSearch;
    s.ticks++;
    const t0 = Date.now(), until = t0 + GRID_TICK_MS;
    const byGain = (a, b) => b.hop.gain - a.hop.gain;
    if (s.phase === "aim") {
      while (s.next < s.spots.length && Date.now() < until) {
        if (!s.aimer) s.aimer = spotAimer(s.p, s.spots[s.next], nodes, s.solid, s.why);
        const got = s.aimer();
        if (got === undefined) continue;
        s.aimer = null;
        s.next++;
        if (got.hop) s.cands.push(got);
      }
      s.aimMs += Date.now() - t0;
      if (s.next >= s.spots.length) {
        s.phase = "safe";
        s.cands.sort(byGain);
        if (!gridSaidCost) {
          gridSaidCost = true;
          log("GRAPPLE", `aim search cost: ${s.spots.length} landing spots in ${s.aimMs}ms over ${s.ticks} ticks, ${s.spots.length ? Math.round((s.aimMs * 1000) / s.spots.length) : 0}us a spot, ${s.cands.length} hop(s) onto the walk`);
        }
      }
    }
    if (s.phase === "safe") {
      while (s.ci < s.cands.length && s.safe.length < GRID_KEEP && Date.now() < until) {
        const c = s.cands[s.ci];
        if (!c.steps) { c.steps = gridSafeSteps(s.p, c.look, c.hop, nodes, s.solid, s.tol); c.si = 0; }
        if (!c.steps[c.si++]()) {
          const alt = c.alts && c.alts.shift();
          if (alt) Object.assign(c, { look: alt.look, hop: alt.hop, steps: null });
          else s.ci++;
        } else if (c.si === c.steps.length) { s.safe.push(c); s.ci++; }
      }
      if (s.ci >= s.cands.length || s.safe.length >= GRID_KEEP) {
        aimAheadS = Math.max(AIM_AHEAD_MIN_S, Math.min(AIM_AHEAD_MAX_S, aimAheadS + (s.ticks * 0.05 - aimAheadS) * AIM_AHEAD_BLEND));
        s.phase = "arrive";
        s.checkingAt = Date.now();
      }
    }
    // planned for a point ahead: let the walk bring us there (closest approach) before aiming again from where we are
    if (s.phase === "arrive" && s.safe.length && s.ahead > PREDICT_SAME) {
      const d = flat(here, s.p);
      s.toGo = d;
      if (d > PREDICT_SAME && Date.now() - s.checkingAt < GRID_ARRIVE_MS + (s.ahead / WALK_BPS) * 1000 && !(s.closest !== undefined && d > s.closest + 0.3)) {
        s.closest = Math.min(s.closest === undefined ? d : s.closest, d);
        s.ms += Date.now() - t0;
        return undefined;
      }
    }
    if (s.phase === "arrive") s.phase = "recheck";
    // each safe hop's spot aimed at again from wherever the walk has us by then, one at least a tick
    let did = 0;
    while (s.phase === "recheck" && s.ri < s.safe.length && (!did || Date.now() < t0 + GRID_RECHECK_MS)) {
      did++;
      const c = s.safe[s.ri];
      if (!s.re) s.re = { aim: spotAimer(here, c.spot, nodes, solid, s.recheck), got: null, steps: null, si: 0 };
      const r = s.re;
      if (!r.got) {
        const got = r.aim();
        if (got === undefined) continue;
        if (!got.hop) { s.re = null; s.ri++; continue; }
        r.got = got;
        r.steps = gridSafeSteps(here, got.look, got.hop, nodes, solid, s.recheck);
        continue;
      }
      if (!r.steps[r.si++]()) {
        const alt = r.got.alts && r.got.alts.shift();
        if (alt) Object.assign(r, { got: { ...alt, alts: r.got.alts }, steps: gridSafeSteps(here, alt.look, alt.hop, nodes, solid, s.recheck), si: 0 });
        else { s.re = null; s.ri++; }
        continue;
      }
      if (r.si < r.steps.length) continue;
      gridSearch = null;
      return { key: "grid", cast: r.got.look, running: true, at: goalOf(), spot: c.spot, area: `aimed at ${fmt(c.spot)} on the walk`, ...r.got.hop };
    }
    s.ms += Date.now() - t0;
    if (s.phase !== "recheck" || s.ri < s.safe.length) return undefined;
    gridSearch = null;
    // nothing on the move: the next search starts straight away from further on
    if (s.ahead > 0) consideredAt = 0;
    if (now - aimedSaidAt >= AIMED_SAY_MS) {
      aimedSaidAt = now;
      const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} x${v}`).join(", ");
      const lost = s.safe.length ? `; ${s.safe.length} safe from ${fmt(s.p)} failed again from ${fmt(here)} (${top(s.recheck, 3)})` : "";
      log("GRAPPLE", `no safe hop worth ${GRID_MIN_GAIN_S}s+ on the walk; walking on (${s.spots.length} landing spots from ${fmt(s.p)}, ${s.aimMs}ms of ${s.ms}ms over ${s.ticks} ticks, ${s.cands.length} hop(s) onto the walk${s.ci ? `, ${s.ci} safety-checked, unsafe: ${top(s.tol, 3) || "none"}` : ""}; ${top(s.why, 4)}${lost})`);
    }
    return null;
  }

  // a grid hop the walk carried us off while aiming: looks around the planned one from here, safe as the grid's
  function gridReaim(p, plan, nodes, solid) {
    let best = null;
    for (const dy of REAIM_YAWS) {
      for (const dp of REAIM_PITCHES) {
        const look = { yaw: wrap(plan.cast.yaw + dy), pitch: plan.cast.pitch + dp, ...(plan.cast.reel ? { reel: plan.cast.reel } : {}) };
        const got = gridHop(p, look, nodes, solid);
        if (!got.hop || (best && got.hop.gain <= best.gain) || !gridSafe(p, look, got.hop, nodes, solid, null)) continue;
        best = { ...plan, ...got.hop, cast: look };
      }
    }
    return best;
  }

  function aimedPlan(nodes, p, solid, now) {
    const t = aimTarget ? aimTarget() : null;
    if (!t) return null;
    const eye = { x: p.x, y: p.y + EYE, z: p.z };
    const dx = t.x - eye.x, dy = t.y - eye.y, dz = t.z - eye.z;
    const out = Math.hypot(dx, dz);
    const say = (why) => {
      if (now - aimedSaidAt < AIMED_SAY_MS) return null;
      aimedSaidAt = now;
      log("GRAPPLE", `no aimed hop at ${fmt(t)} from ${fmt(p)}, ${out.toFixed(1)} away: ${why}`);
      return null;
    };
    if (out > AIM_REACH_MAX || out < AIM_MIN_PROGRESS) return null;
    // the walk has to still be running toward the target: at or past its end, aiming back there hops backwards
    if (flat(p, nodes[nodes.length - 1]) <= AIM_MIN_PROGRESS) return null;
    const ahead = nodes[Math.min(nearestIndex(nodes, p) + 1, nodes.length - 1)];
    if (flat(ahead, t) >= out) return null;
    const at = wrap((Math.atan2(dz, dx) * 180) / Math.PI - 90);
    const atPitch = (-Math.atan2(dy, out) * 180) / Math.PI;
    const st = {};
    const candidates = [];
    for (const dyaw of AIM_FAN_YAW) {
      for (const dpitch of AIM_FAN_PITCH) {
        const look = { yaw: wrap(at + dyaw), pitch: Math.max(PITCH_UP, Math.min(PITCH_DOWN_MAX, atPitch + dpitch)) };
        const got = aimedHop(p, look, t, solid, JUMP_LIFT, false, true, nodes);
        if (!got.hop) {
          st[got.reason] = (st[got.reason] || 0) + 1;
          continue;
        }
        candidates.push({ look, hop: got.hop });
      }
    }
    candidates.sort((a, b) => b.hop.gain - a.hop.gain || Math.abs(a.look.pitch) - Math.abs(b.look.pitch));
    if (!candidates.length) return say(`nothing in the fan around (${at.toFixed(1)}, ${atPitch.toFixed(1)}) works: ${whyNot(st)}`);
    for (const candidate of candidates) {
      if (aimedForgiving(p, candidate.look, t, solid, st)) return { key: "aimed", cast: candidate.look, running: true, at: t, ...candidate.hop };
    }
    const best = candidates[0];
    return say(`its hook onto ${fmt(best.hop.anchor)} would get ${best.hop.saves.toFixed(0)} closer (${best.hop.gain.toFixed(1)}s) but ${whyNot(st)}`);
  }

  // which walk nodes a search from p aims at, the yaws and how far down it looks
  function layout(nodes, p) {
    const i0 = nearestIndex(nodes, p);
    const cum = cumulative(nodes, p, i0);
    const order = [];
    for (let j = i0 + 1; j < nodes.length; j++) {
      const r = flat(p, nodes[j]);
      if (r >= REACH_MIN && r <= REACH_MAX && cum[j] >= MIN_SAVE) order.push(j);
    }
    order.sort((x, y) => cum[y] - cum[x]);
    const yaws = [];
    for (const j of order.slice(0, CANDIDATES)) {
      const toward = wrap((Math.atan2(nodes[j].z - p.z, nodes[j].x - p.x) * 180) / Math.PI - 90);
      for (const off of YAW_OFFSETS) {
        const yaw = wrap(toward + off);
        if (!yaws.some((y) => Math.abs(wrap(y - yaw)) < YAW_SAME)) yaws.push(yaw);
      }
    }
    let steep = 0;
    for (const j of order.slice(0, CANDIDATES)) steep = Math.max(steep, (Math.atan2(p.y + EYE - nodes[j].y, flat(p, nodes[j])) * 180) / Math.PI);
    const pitchDown = Math.max(PITCH_DOWN, Math.min(PITCH_DOWN_MAX, Math.ceil(steep + PITCH_DOWN_EXTRA)));
    const step = pitchDown > PITCH_DOWN ? PITCH_STEP_STEEP : PITCH_STEP;
    return { i0, cum, order, yaws, pitchDown, step, looks: yaws.length * (Math.floor((pitchDown - PITCH_UP) / step) + 1) };
  }

  let keptTriedAt = new Map();
  function keptFrom(nodes, p, now) {
    const t0 = aimTarget ? aimTarget() : null;
    if (!t0) return null;
    for (const h of keptHopList()) {
      const from = { x: t0.x + h.dx, y: t0.y + h.dy, z: t0.z + h.dz };
      if (flat(from, p) > KEPT_HOP_NEAR || Math.abs(from.y - p.y) > KEPT_HOP_DY) continue;
      const key = `${h.dx},${h.dz}`;
      if (now - (keptTriedAt.get(key) || 0) < CONSIDER_MS) continue;
      keptTriedAt.set(key, now);
      const i0 = nearestIndex(nodes, p), solid = blocksAround(p), st = {};
      const got = hopFrom(p, { yaw: h.yaw, pitch: h.pitch }, nodes, i0, cumulative(nodes, p, i0), solid, st, MIN_SAVE);
      if (!got) {
        log("GRAPPLE", `kept hop from ${fmt(from)} doesn't land on this walk from ${fmt(p)} (${whyNot(st)})`);
        continue;
      }
      log("GRAPPLE", `kept hop from ${fmt(from)}, ${flat(from, p).toFixed(1)} off: casting it, no search`);
      return { key: `kept ${key}`, cast: { yaw: h.yaw, pitch: h.pitch }, ...got };
    }
    return null;
  }

  function startSearch(nodes, here, moving) {
    // how long this search will take, from its looks, and how far we'll have walked by then at the pace we're walking
    const expectMs = layout(nodes, here).looks * msPerLook;
    const guess = moving ? aheadOnWalk(nodes, here, Math.min(PREDICT_MAX, (moveBps * expectMs) / 1000)) : null;
    // the nodes' height between two of them is not where our feet will be: 11-12 a descending walk put the plan under
    // the floor, its pull landed 12 from where the settled hook's did and the hop was abandoned after 3s standing
    if (guess) guess.y = walkFeet(guess, here, blocksAround(here));
    const p = guess || here;
    const { i0, cum, order, yaws, pitchDown, step } = layout(nodes, p);
    flown = new Map();
    return { nodes, p, from: here, ahead: guess ? flat(here, p) : 0, i0, cum, solid: blocksAround(p), yaws, next: 0, pitch: pitchDown > PITCH_DOWN ? pitchDown : PITCH_UP, pitchDown, step, hops: [], checked: 0, looks: 0, targets: order.length, st: {}, startedAt: Date.now() };
  }

  function stepSearch(s) {
    const started = Date.now();
    const budget = s.pitchDown > PITCH_DOWN ? SEARCH_TICK_MS_STEEP : SEARCH_TICK_MS;
    const busy = (n) => n > 0 && Date.now() - started >= budget;
    let n = 0;
    // high over the walk the useful looks are the steep ones: those go first
    const steepFirst = s.pitchDown > PITCH_DOWN;
    const first = steepFirst ? s.pitchDown : PITCH_UP;
    while (s.next < s.yaws.length) {
      if (busy(n++)) return undefined;
      const yaw = s.yaws[s.next], pitch = s.pitch;
      s.looks++;
      const key = `${Math.round(yaw)},${pitch}`;
      if (!tried.has(key)) {
        const hop = hopFrom(s.p, { yaw, pitch }, s.nodes, s.i0, s.cum, s.solid, s.st);
        if (hop) {
          const h = { key, cast: { yaw, pitch }, ...hop };
          if (hop.gain >= EARLY_GAIN_S) {
            h.checked = true;
            if (forgiving(s.p, h.anchor, s.nodes, s.i0, s.cum, s.solid, s.st)) return h;
          }
          s.hops.push(h);
        }
      }
      s.pitch += steepFirst ? -s.step : s.step;
      if (steepFirst ? s.pitch < PITCH_UP : s.pitch > s.pitchDown) {
        s.pitch = first;
        s.next++;
        if (s.next === s.yaws.length) s.hops.sort((a, b) => b.gain - a.gain || Math.abs(a.cast.pitch) - Math.abs(b.cast.pitch));
      }
    }
    while (s.checked < s.hops.length) {
      if (busy(n++)) return undefined;
      const h = s.hops[s.checked++];
      if (!h.checked && forgiving(s.p, h.anchor, s.nodes, s.i0, s.cum, s.solid, s.st)) return h;
    }
    searchSummary(s);
    return null;
  }

  // one line per few seconds of empty searches, so a walk that never hops says why
  let summaryAt = 0;
  function searchSummary(s) {
    if (Date.now() - summaryAt < SUMMARY_MS) return;
    summaryAt = Date.now();
    const st = s.st, left = s.nodes.length - 1 - s.i0;
    const why = !s.targets ? `no walk node ${REACH_MIN}-${REACH_MAX} flat away that saves ${MIN_SAVE}+ blocks (${left} nodes left)`
      : `${s.targets} target node(s), ${s.yaws.length} yaws: ${whyNot(st)}, ${s.hops.length} not forgiving enough`;
    log("GRAPPLE", `no hop from ${fmt(s.p)}: ${why}; searched ${Date.now() - s.startedAt}ms while moving ${flat(s.p, player.pos()).toFixed(1)}`);
  }

  function holdHook(slot) {
    if (player.heldItemSlot() !== slot) player.setHeldItemSlot(slot);
  }

  function letGo() {
    if (!hop) return;
    player.setKey("jump", false);
    rotation.generalStopRotation();
    if (player.heldItemSlot() !== hop.slot) return;
    if (hop.prevSlot !== hop.slot) player.setHeldItemSlot(hop.prevSlot);
    else if (player.fishingHook()) player.setHeldItemSlot(player.etherwarpSlot() >= 0 && player.etherwarpSlot() !== hop.slot ? player.etherwarpSlot() : (hop.slot + 1) % 9);
  }

  function abandon(why, retryMs = RETRY_MS) {
    log("GRAPPLE", `hop abandoned: ${why}${hop.earlyWhy && hop.earlyWhy.length ? `; no early reel: ${hop.earlyWhy.join(", ")}` : ""}`);
    tried.add(hop.plan.key);
    letGo();
    hop = null;
    nextAt = Math.max(nextAt, Date.now() + retryMs);
    if (!retryMs) consideredAt = 0;
    return "abandoned";
  }

  function heardBack(now) {
    if (refusedAt >= hop.castAt) {
      const where = hop.from || player.pos();
      refusedSpots.push(where);
      const t = aimTarget ? aimTarget() : null;
      keepRefusal(where, t);
      return abandon(`the server refused the hook at ${fmt(where)}, no hop starts within ${REFUSED_RADIUS} of here again${t ? " (kept for later lobbies too)" : " this lobby"}`);
    }
    if (tooSoonAt >= hop.castAt) {
      nextAt = now + COOLDOWN_MS;
      return abandon("the hook was still on cooldown");
    }
    return null;
  }

  function begin(plan0, p, slot, nodes, now) {
    // every hop is cast on the run (user 11-12: searched and kept hops stopped the walk to cast); the hook is
    // re-modelled with our motion at the cast against the same target the aimed hops use
    const t0 = !plan0.running && aimTarget ? aimTarget() : null;
    const plan = t0 ? { ...plan0, running: true, at: t0, was: plan0.key } : plan0;
    hop = { phase: "aim", plan, nodes, slot, prevSlot: player.heldItemSlot(), at: now, startedAt: now, aims: 0 };
    // an aimed hop keeps the walk running (user 11-11): only the look is taken over. a grid hop stops it for the turn
    // (user 11-19): the 0.7-0.9s turn walked us 2.5 on and 2 down the stairs, and no look reached the spot from there
    if (!plan.running || plan.spot) {
      nav.stop();
      player.resetWASD();
      if (plan.spot) hop.walkHeld = true;
    }
    rotation.pathFindStopRotation();
    holdHook(slot);
    rotation.generalRotateToYawPitch(plan.cast.yaw, plan.cast.pitch);
    const how = plan.area ? `${plan.area}, chosen from loaded terrain` : plan.was ? `${/^kept/.test(plan.was) ? "kept" : "searched"}, cast on the run` : plan.running ? `aimed at ${fmt(plan.at)} on the run` : "searched";
    log("GRAPPLE", `hop from ${fmt(p)} (${how}): hook onto ${fmt(plan.anchor)} (yaw ${plan.cast.yaw.toFixed(1)}, pitch ${plan.cast.pitch.toFixed(1)}${plan.reel ? `, reeled in the air at tick ${plan.reel}` : ""}), landing ~${fmt(plan.land)} skips ${plan.saves.toFixed(0)} blocks of walk, ${plan.gain.toFixed(1)}s quicker`);
    return "busy";
  }

  // the hop from where we are now, with our motion carried by the hook, judged by the walk
  function runHop(p, look, nodes, solid) {
    const hit = hookFlight({ x: p.x, y: p.y + EYE, z: p.z }, look.yaw, look.pitch, solid, HOOK_TICKS_MAX, runVel());
    if (!hit || hit.ticks > HOOK_TICKS_MAX) return null;
    const i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const got = landingResult(p, { x: hit.point.x - p.x, z: hit.point.z - p.z }, 1, nodes, i0, cum, solid, JUMP_LIFT, false, VERIFY_SAVE);
    if (!got.there) return null;
    const hop = { anchor: hit.point, ticks: hit.ticks, ...got.there };
    hop.gain = secondsSaved(hop, p);
    return hop;
  }

  // another safe landing within RESPOT_R of the one planned, nearest first
  function respot(p, spot, nodes, solid) {
    const seen = new Set();
    const spots = aimSpots(nodes, p).filter((q) => d3(q, spot) <= RESPOT_R && !seen.has(fmt(q)) && seen.add(fmt(q)) && pullTo(p, q)).sort((a, b) => d3(a, spot) - d3(b, spot)).slice(0, RESPOT_TRIES);
    const until = Date.now() + RESPOT_MS;
    for (const q of spots) {
      const aim = spotAimer(p, q, nodes, solid, null);
      let got;
      while ((got = aim()) === undefined);
      for (const c of got.hop ? [got, ...(got.alts || [])] : []) {
        if (c.hop.gain >= GRID_MIN_GAIN_S && c.hop.saves >= LOSER_SAVES && gridSafe(p, c.look, c.hop, nodes, solid, {})) return c;
        if (Date.now() > until) return null;
      }
    }
    return null;
  }

  function aimStep(now) {
    if (now - hop.at > AIM_MS) return abandon(`never lined up in ${AIM_MS}ms`);
    holdHook(hop.slot);
    // nav keeps forward held while the look swings onto the hook, so a hook far off the walk's heading walks us off
    // the walk (11-17 m143BC: 40 off on the guardian stairs, into a corner the walk then stalled in, 5x)
    if (hop.plan.running && !hop.walkHeld) {
      const vx = player.motionX(), vz = player.motionZ();
      const off = Math.hypot(vx, vz) > 0.05 ? Math.abs(wrap(hop.plan.cast.yaw - wrap((Math.atan2(vz, vx) * 180) / Math.PI - 90))) : 0;
      if (off > AIM_WALK_YAW) {
        nav.stop();
        player.resetWASD();
        hop.walkHeld = true;
        log("GRAPPLE", `hook look ${off.toFixed(0)} off the walk's heading: walk held while aiming`);
      }
    }
    if (player.heldItemSlot() !== hop.slot || now - hop.at < 100 || !rotation.generalIsDone()) return "busy";
    // mid sprint-jump the hook keeps our fall as well, which the flight model does not carry: wait for the ground
    if (hop.plan.running && !player.onGround()) return "busy";
    // a grid hop is cast once we've stopped: still sliding, the look is judged from somewhere we won't be
    if (hop.plan.spot && Math.hypot(player.motionX(), player.motionZ()) > STOP_SLIDE && now - hop.at < STOP_WAIT_MS) return "busy";
    if (hop.respotAt && !player.onGround()) return "busy";
    const p = player.pos();
    const nodes = hop.nodes, i0 = nearestIndex(nodes, p), solid = blocksAround(p);
    const live = { yaw: wrap(player.yaw()), pitch: player.pitch(), ...(hop.plan.cast.reel ? { reel: hop.plan.cast.reel } : {}) };
    // nav steers the look again every tick it drives the walk, so the aim has to be held, not set once
    if (hop.plan.running) {
      rotation.pathFindStopRotation();
      rotation.generalRotateToYawPitch(hop.plan.cast.yaw, hop.plan.cast.pitch);
    }
    // a hop aimed at a landing spot: the walk carries us on while the look swings round (11-19 14:17/14:20: 3 blocks,
    // the hook 4.9 off the planned one), so the look held has to land on that spot from here, else it's aimed again
    if (goalOf && hop.plan.spot) {
      const spot = hop.plan.spot, held = gridHop(p, live, nodes, solid).hop;
      // the look held is cast if it lands on the walk worth the trip, wherever along it: held to its spot, a few degrees
      // off at a steep throw sent it round 6 re-aims and the hop was dropped (11-19 15:02, 16:12, 16:21, 16:33)
      if (!held || held.gain < GRID_MIN_GAIN_S || (flat(held.land, spot) > GRID_LAND_NODE && held.saves < hop.plan.saves - GRID_SAFE_LOSS)) {
        if (++hop.aims > AIM_SPOT_REAIMS) return abandon(`aimed at ${fmt(spot)} ${AIM_SPOT_REAIMS} times and the walk keeps taking the look off it`, 0);
        // chasing the walk with the look never catches up on a slow turn: the walk waits for this one
        if (!hop.walkHeld) {
          nav.stop();
          player.resetWASD();
          hop.walkHeld = true;
        }
        // the walk carried us on while the hop was held for the feet (11-20: 0.5 off, both 1.7s hops dropped): the
        // look planned is kept while it still lands on the walk from here
        const kept = gridHop(p, hop.plan.cast, nodes, solid).hop;
        if (kept && kept.gain >= GRID_MIN_GAIN_S && flat(kept.land, spot) <= GRID_LAND_NODE) {
          rotation.generalRotateToYawPitch(hop.plan.cast.yaw, hop.plan.cast.pitch);
          return "busy";
        }
        const aim = spotAimer(p, spot, nodes, solid, null);
        let got;
        while ((got = aim()) === undefined);
        if (!got.hop || got.hop.gain < GRID_MIN_GAIN_S) {
          // the turn carried us off the one look: stood still, the spot once more, then others on the walk by it, once
          if (!hop.respotAt) {
            hop.respotAt = hop.at = now;
            log("GRAPPLE", `no look lands on ${fmt(spot)} from ${fmt(p)} any more, stopping to aim again`);
            return "busy";
          }
          const near = respot(p, spot, nodes, solid);
          if (!near) return abandon(`from ${fmt(p)} no look lands on ${fmt(spot)} any more, looking again`, 0);
          got = near;
          hop.plan = { ...hop.plan, spot: near.spot };
        }
        log("GRAPPLE", `re-aimed at ${fmt(spot)} from ${fmt(p)}, walk held: (${got.look.yaw.toFixed(1)}, ${got.look.pitch.toFixed(1)}${got.look.reel ? `, reel ${got.look.reel}` : ""}), landing ~${fmt(got.hop.land)}, ${got.hop.gain.toFixed(1)}s quicker than walking`);
        hop.plan = { ...hop.plan, ...got.hop, cast: got.look };
        rotation.generalRotateToYawPitch(got.look.yaw, got.look.pitch);
        hop.at = now - 100;
        return "busy";
      }
      if (d3(held.anchor, hop.plan.anchor) > 0.5) log("GRAPPLE", `hook onto ${fmt(held.anchor)} re-taken at the cast, ${d3(held.anchor, hop.plan.anchor).toFixed(1)} from the planned anchor, still landing ${flat(held.land, spot).toFixed(1)} from ${fmt(spot)}, ${held.saves.toFixed(0)} of the ${hop.plan.saves.toFixed(0)} planned`);
      hop.plan = { ...hop.plan, cast: live, ...held };
    } else {
      // the hook keeps whatever motion we have when it leaves, which is not what we had when the hop was planned:
      // re-model it from here and keep that, or the settle check measures against a stale anchor
      // a searched or kept hop cast on the run is judged by the walk, as it was planned; an aimed one by its target
      const byWalk = hop.plan.running && !!hop.plan.was;
      const fresh = !hop.plan.running ? null : byWalk ? runHop(p, live, nodes, solid) : goalOf ? gridHop(p, live, nodes, solid).hop : aimedHop(p, live, hop.plan.at, solid, JUMP_LIFT, false, false, nodes).hop;
      if (fresh && byWalk && live.pitch > 0 && flat(p, fresh.anchor) < AIM_ANCHOR_MIN * 2) {
        const forward = reaim(p, live, nodes, solid, {}, true);
        if (forward && forward.cast.pitch < live.pitch && forward.gain > fresh.gain + 0.5) {
          hop.plan = { ...hop.plan, ...forward };
          rotation.generalRotateToYawPitch(forward.cast.yaw, forward.cast.pitch);
          log("GRAPPLE", `short downward hook replaced by forward aim (${forward.cast.yaw.toFixed(1)}, ${forward.cast.pitch.toFixed(1)}), ${forward.gain.toFixed(1)}s quicker than walking`);
          return "busy";
        }
      }
      if (fresh) {
        const moved = d3(fresh.anchor, hop.plan.anchor);
        if (moved > 0.5) {
          log("GRAPPLE", `hook onto ${fmt(fresh.anchor)} re-taken at the cast, ${moved.toFixed(1)} from the planned anchor`);
        }
        hop.plan = { ...hop.plan, cast: live, ...fresh };
      }
      const stillOn = hop.plan.running
        ? !!fresh
        : !!hopFrom(p, live, nodes, i0, cumulative(nodes, p, i0), solid, null, VERIFY_SAVE);
      if (!stillOn) {
        const aimSt = {};
        const aimedOnly = hop.plan.running && !byWalk;
        let better = ++hop.aims > AIM_TRIES ? null
          : aimedOnly ? goalOf ? gridReaim(p, hop.plan, nodes, solid) : aimedPlan(nodes, p, solid, now)
          : reaim(p, hop.plan.cast, nodes, solid, aimSt, hop.plan.running);
        if (better && byWalk) better = { ...better, running: true, at: hop.plan.at, was: hop.plan.was };
        if (!better) {
          const why = aimedOnly ? "" : ` (${whyNot(aimSt)})`;
          return abandon(`from ${fmt(p)} no look near (${hop.plan.cast.yaw.toFixed(1)}, ${hop.plan.cast.pitch.toFixed(1)}) still ${aimedOnly ? "gets closer" : "hops onto the walk"}, looking again${why}`, 0);
        }
        log("GRAPPLE", `re-aimed from ${fmt(p)}: (${better.cast.yaw.toFixed(1)}, ${better.cast.pitch.toFixed(1)}), landing ~${fmt(better.land)}, ${better.gain.toFixed(1)}s quicker than walking`);
        hop.plan = better;
        rotation.generalRotateToYawPitch(better.cast.yaw, better.cast.pitch);
        hop.at = now - 100;
        return "busy";
      }
    }
    if (!player.rightClick()) return "busy";
    if (hop.plan.running) {
      nav.stop();
      player.resetWASD();
    }
    // what the samples that follow get measured against when the flight model is fitted again
    log("GRAPPLE", hop.plan.reel ? `cast: an air reel, the model has the hook at ${fmt(hop.plan.anchor)} ${hop.plan.reel} ticks on` : `cast: the model has the hook stopping at ${fmt(hop.plan.anchor)} after ${hop.plan.ticks.toFixed(1)} ticks`);
    hop.phase = "cast";
    hop.castAt = now;
    hop.castFrom = player.pos();
    hop.castLook = { yaw: wrap(player.yaw()), pitch: player.pitch() };
    hop.last = null;
    hop.still = 0;
    hop.steady = null;
    return "busy";
  }

  // what a reel with the hook at `at` does, judged as the settled hook is
  function judgeAt(p, at, nodes, solid) {
    const d = { x: at.x - p.x, z: at.z - p.z };
    if (hop.plan.running && !hop.plan.was) {
      const s = aimedSettled(p, at, hop.plan.at, solid, nodes);
      return s.there ? { ...s.there, v: pullFor(d) } : null;
    }
    const i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const s = landingResult(p, d, 1, nodes, i0, cum, solid, JUMP_LIFT, false, VERIFY_SAVE);
    if (!s.there || !liftProof(p, d, nodes, i0, cum, solid)) return null;
    return { ...s.there, v: pullFor(d) };
  }

  // a reel while the hook still flies: every lead the server's hook may be at has to land safely and save about what
  // waiting for this hook to stop would (11-18 03:03: held to the plan, a hook stopping 1 short was never reeled
  // early, then reeled settled anyway); the middle lead is what we expect. { why } when not
  function earlyPlan(now, at, p, leads) {
    if (!hop.last || now - hop.castAt < EARLY_MIN_MS) return { why: "too soon" };
    const dt = Math.max(1, Math.round((now - hop.lastAt) / TICK_MS));
    const move = { x: (at.x - hop.last.x) / dt, y: (at.y - hop.last.y) / dt, z: (at.z - hop.last.z) / dt };
    const flying = Math.hypot(move.x, move.y, move.z) >= HOOK_STILL_RUN;
    // at the click a hook that has just stopped is judged where it is
    if (!flying && leads === EARLY_LEADS_JUMP) return { why: "hook stopped" };
    if (flying && leads === EARLY_LEADS_REEL && hop.phase === "cast") return { why: "stall moving again" };
    const solid = blocksAround(p);
    const rest = flying ? judgeAt(p, hookAhead(at, move, HOOK_TICKS_MAX, solid), hop.nodes, solid) : null;
    // an air reel's planned landing is the whole point: its hook settling later lands past it. a grid hop was proved
    // safe losing up to GRID_SAFE_LOSS, so its reel may lose that much too
    const need = Math.max(SETTLE_SAVE_MIN, SETTLE_SAVE_SHARE * hop.plan.saves, rest ? rest.saves - EARLY_GIVE : 0, hop.plan.reel ? hop.plan.saves - (hop.plan.key === "grid" ? Math.max(GRID_SAFE_LOSS, hop.plan.saves * GRID_SAFE_LOSS_SHARE) : EARLY_GIVE) : 0);
    // a hook paused in the air may move on: its pull from a tick further on has to land as well
    if (!flying && hop.flyMove && !solidAt(at)) {
      const m = hop.flyMove, on = { x: at.x + m.x * AIR_RESUME_TICKS, y: at.y + m.y * AIR_RESUME_TICKS, z: at.z + m.z * AIR_RESUME_TICKS };
      const j = judgeAt(p, on, hop.nodes, solid);
      if (!j) return { why: `stalled, unsafe if it moves on` };
      if (j.saves < need) return { why: `stalled, saves ${j.saves.toFixed(0)} < ${need.toFixed(0)} if it moves on` };
    }
    // a grid air reel at its planned tick only needs the middle lead to land: its plan proved reel +-1 safe, and asking
    // all three let the hook fly past the window (11-19 14:20: never reeled, never settled, abandoned)
    const planned = flying && hop.plan.key === "grid" && hop.plan.reel && Math.abs((now - hop.castAt) / TICK_MS + leads[1] - hop.plan.reel) <= PLANNED_REEL_WINDOW;
    const use = !flying ? [0] : planned ? [leads[1]] : leads, midAt = planned ? 0 : 1;
    let mid = null;
    for (const [i, lead] of use.entries()) {
      const a = flying ? hookAhead(at, move, lead, solid) : at;
      const j = judgeAt(p, a, hop.nodes, solid);
      if (!j) return { why: `${lead} on: unsafe` };
      if (j.saves < need) return { why: `${lead} on: saves ${j.saves.toFixed(0)} < ${need.toFixed(0)}` };
      if (i === midAt || !flying) mid = { ...j, anchor: a, hook: at, move, lead: flying ? lead : 0, planned };
    }
    return mid;
  }

  function solidAt(at) {
    const here = world.code({ x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) });
    const under = world.code({ x: Math.floor(at.x), y: Math.floor(at.y - 0.05), z: Math.floor(at.z) });
    return scan.isSolid(here) || scan.isSolid(under);
  }

  function trackHook(now, at) {
    if (hop.last) {
      const dt = Math.max(1, Math.round((now - hop.lastAt) / TICK_MS));
      const move = { x: (at.x - hop.last.x) / dt, y: (at.y - hop.last.y) / dt, z: (at.z - hop.last.z) / dt };
      if (Math.hypot(move.x, move.y, move.z) >= HOOK_STILL_RUN) hop.flyMove = move;
    }
    hop.last = at;
    hop.lastAt = now;
  }

  // how many ticks on from our last sample the server's hook was, from the pull it sent (capped axes say nothing)
  function earlyLeadSeen(v) {
    const e = hop.early, m = e.move;
    let num = 0, den = 0;
    for (const k of ["x", "z"]) {
      if (Math.abs(v[k]) >= PULL_CAP - 0.01) continue;
      num += (v[k] / PULL_PER_BLOCK - (e.hook[k] - hop.from[k])) * m[k];
      den += m[k] * m[k];
    }
    return den < 1e-4 ? `pull capped, its lead unseen (expected ${e.lead} ticks)` : `the pull points ${(num / den).toFixed(1)} ticks on from the hook's last sample (expected ${e.lead})`;
  }

  function castStep(now) {
    const heard = heardBack(now);
    if (heard) return heard;
    const hook = player.fishingHook();
    if (!hook) return now - hop.castAt > HOOK_SPAWN_MS ? abandon("no hook came out") : "busy";
    const at = { x: hook.x, y: hook.y, z: hook.z };
    const settleWithin = hop.plan.running ? HOOK_STILL_RUN : HOOK_STILL;
    if (!hop.steady || d3(at, hop.steady.p) >= settleWithin) hop.steady = { p: at, at: now };
    hop.still = hop.last && d3(at, hop.last) < settleWithin ? hop.still + 1 : 0;
    // a hook stopped in the air on something the blocks don't show (03:19: 3 ticks at (311.6, 115.7) over air, then on
    // and down a wall, never settled) is reeled while it's there if its pull from there lands well
    const airStall = hop.still >= AIR_STALL_TICKS && !solidAt(at);
    let early = (hop.earlyDrops || 0) >= EARLY_DROPS_MAX ? null : !player.onGround() ? { why: "in the air" } : earlyPlan(now, at, player.pos(), airStall ? EARLY_LEADS_REEL : EARLY_LEADS_JUMP);
    if (early && !early.why) early.stall = airStall;
    if (early && early.why) {
      (hop.earlyWhy = hop.earlyWhy || []).push(`${now - hop.castAt}ms ${early.why}`);
      if (hop.earlyWhy.length > EARLY_WHY_KEEP) hop.earlyWhy.shift();
      early = null;
    }
    trackHook(now, at);
    if (early) {
      player.setKey("jump", true);
      hop.phase = "jump";
      hop.jumpAt = now;
      hop.from = player.pos();
      hop.expect = { v: early.v, land: early.land };
      hop.early = early;
      log("GRAPPLE", `early reel: hook ${early.stall ? "stopped in the air" : "still flying"} at ${fmt(at)} (${Math.hypot(early.move.x, early.move.z).toFixed(2)} b/t), ${now - hop.castAt}ms after the cast; ${early.lead} ticks on its pull lands ~${fmt(early.land)}, saves ${early.saves.toFixed(0)} of the ${hop.plan.saves.toFixed(0)} planned${hop.plan.reel ? `; planned air reel at tick ${hop.plan.reel}, jumping at ~${((now - hop.castAt) / TICK_MS).toFixed(1)}` : ""}`);
      return "busy";
    }
    const late = now - hop.castAt > HOOK_SETTLE_MS + HOOK_MS_PER_TICK * hop.plan.ticks;
    if (hop.still < 2) return late ? abandon(`hook never settled, last at ${fmt(at)}`, 0) : "busy";
    // an early reel given up on at the click leaves us in the air: the settled reel jumps from the ground again
    if (hop.earlyDrops && !player.onGround()) return late ? abandon(`still in the air from a dropped early reel`, 0) : "busy";
    const hereCode = world.code({ x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) });
    const underCode = world.code({ x: Math.floor(at.x), y: Math.floor(at.y - 0.05), z: Math.floor(at.z) });
    if (!scan.isSolid(hereCode) && !scan.isSolid(underCode) && now - hop.steady.at < HOOK_AIR_STILL_MS) return "busy";
    if (!hop.plan.running && Math.hypot(player.motionX(), player.motionZ()) > STILL) return late ? abandon(`still sliding ${fmt(player.pos())} when the hook settled`, 0) : "busy";
    const p = player.pos();
    const v = pullFor({ x: at.x - p.x, z: at.z - p.z });
    const solid = blocksAround(p);
    const land = fly(p, v, solid);
    const nodes = hop.nodes, i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const aimed = hop.plan.running && !hop.plan.was;
    const settled = aimed
      ? aimedSettled(p, at, hop.plan.at, solid, nodes)
      : landingResult(p, { x: at.x - p.x, z: at.z - p.z }, 1, nodes, i0, cum, solid, JUMP_LIFT, false, VERIFY_SAVE);
    const lifts = aimed || liftProof(p, { x: at.x - p.x, z: at.z - p.z }, nodes, i0, cum, solid);
    // the hook stopped well short of where the model sent it: something it reads as open caught it. let go (the
    // walk is still on), and keep that block solid for the hook from now on
    const from = hop.castFrom || p;
    if (flat(from, at) < flat(from, hop.plan.anchor) - SHORT_HOOK) {
      const t0 = aimTarget ? aimTarget() : null;
      const under = { x: Math.floor(at.x), y: Math.floor(at.y - 0.05), z: Math.floor(at.z) }, here = { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) };
      const name = (b) => `${typeof world.blockAt === "function" ? world.blockAt(b.x, b.y, b.z) : "?"} (code ${world.code(b)})`;
      // a hook sitting on a solid floor stopped on what's there (a stale read, now dropped); only one held up by nothing
      // the model knows of marks a blocker
      blocksAround = blockGrid();
      const floored = scan.isSolid(world.code(under));
      // a plant, or a second catch on the same spot, is real however solid the floor reads: 11-19 six hops off the
      // ledge at (386, 111, 334) caught at (384, 109, 327) and each was put down to a stale read
      const plant = typeof world.blockAt === "function" && PLANT.test(String(world.blockAt(here.x, here.y, here.z)));
      const again = CATCHES.some((c) => Math.hypot(c.x - at.x, c.y - at.y, c.z - at.z) <= CATCH_SAME);
      CATCHES.push({ x: at.x, y: at.y, z: at.z });
      if (CATCHES.length > CATCHES_MAX) CATCHES.shift();
      const keep = !floored || plant || again;
      if (keep) keepBlocker(here, t0);
      log("GRAPPLE", `hook caught short at ${fmt(at)}, ${flat(from, at).toFixed(1)} out of ${flat(from, hop.plan.anchor).toFixed(1)} planned: ${name(here)} at it, ${name(under)} under it; ${keep ? `kept solid for the hook${floored ? (plant ? " (a plant the hook catches on)" : " (caught here before)") : ""}` : "on a floor the model misread, block reads refreshed"}`);
    }
    const there = settled.there;
    // a pull that only gets us a little way now isn't worth the reel (11-12: 3.5 blocks for 2.8s)
    if (there && there.saves < Math.max(SETTLE_SAVE_MIN, SETTLE_SAVE_SHARE * hop.plan.saves)) return abandon(`hook settled at ${fmt(at)}: its pull now saves ${there.saves.toFixed(0)} of the ${hop.plan.saves.toFixed(0)} planned, letting go`, 0);
    if (!there || !lifts) return abandon(`hook settled at ${fmt(at)}, ${d3(at, hop.plan.anchor).toFixed(1)} from ${fmt(hop.plan.anchor)}: its pull lands ${land ? fmt(land) : "nowhere"}, ${there ? "its lift or fence tolerance isn't safe" : settled.reason} (planned ${hop.plan.saves.toFixed(0)} saved, ${hop.plan.gain.toFixed(1)}s)`, 0);
    if (hop.earlyWhy && hop.earlyWhy.length) log("GRAPPLE", `reeling settled, ${now - hop.castAt}ms after the cast; no early reel: ${hop.earlyWhy.join(", ")}`);
    player.setKey("jump", true);
    hop.phase = "jump";
    hop.jumpAt = now;
    hop.from = p;
    hop.expect = { v, land };
    return "busy";
  }

  function jumpStep(now) {
    const heard = heardBack(now);
    if (heard) return heard;
    if (hop.early) {
      const hook = player.fishingHook();
      const at = hook ? { x: hook.x, y: hook.y, z: hook.z } : null;
      // checked again at the click from where the jump left, with the shorter lead the click alone adds
      let again = at && !player.onGround() ? earlyPlan(now, at, hop.from, EARLY_LEADS_REEL) : null;
      const why = again && again.why;
      if (why) again = null;
      if (at) trackHook(now, at);
      if (!player.onGround() && !again) {
        player.setKey("jump", false);
        log("GRAPPLE", `early reel dropped at the click: ${at ? `hook at ${fmt(at)}, ${why}` : "no hook"}, waiting for it to settle`);
        if (!at) return abandon("hook gone before the early reel");
        Object.assign(hop, { phase: "cast", early: null, earlyDrops: (hop.earlyDrops || 0) + 1, still: 0, steady: null });
        return "busy";
      }
      if (again) Object.assign(hop, { expect: { v: again.v, land: again.land }, early: again });
    }
    if (player.onGround()) return now - hop.jumpAt > JUMP_MS ? abandon(`never left the ground in ${JUMP_MS}ms`) : "busy";
    player.setKey("jump", false);
    if (!player.rightClick()) return "busy";
    hop.phase = "pull";
    hop.reelAt = now;
    nextAt = now + COOLDOWN_MS;
    return "busy";
  }

  function pullStep(now) {
    const heard = heardBack(now);
    if (heard) return heard;
    const packetPull = motion && motion.at >= hop.reelAt && motion.v.y >= PULL_UP - 0.01;
    // 11-11 manual cast: the pull showed in the player's velocity (y 1.00) but no motion packet reached the script
    const vy = player.motionY(), velPull = !packetPull && vy >= PULL_UP - VEL_PULL_SLACK && (hop.lastVy === undefined || hop.lastVy < PULL_UP / 2);
    hop.lastVy = vy;
    if (packetPull || velPull) {
      noPulls = 0;
      const v = packetPull ? motion.v : { x: player.motionX(), y: vy, z: player.motionZ() }, e = hop.expect.v;
      if (velPull) log("GRAPPLE", "pull seen in the player's velocity, no motion packet");
      hop.actual = fly(hop.from, v, blocksAround(hop.from));
      log("GRAPPLE", `pulled ${fmt(v)} b/t ${now - hop.reelAt}ms after the reel, planned ${fmt(e)}`);
      if (hop.early) log("GRAPPLE", `early reel: ${earlyLeadSeen(v)}`);
      letGo();
      hop.phase = "flight";
      hop.flightAt = now;
      return "busy";
    }
    if (now - hop.reelAt <= PULL_MS) return "busy";
    if (++noPulls >= NO_PULLS_TO_STOP) {
      lobbyOff = `${noPulls} reels in a row without a pull`;
      log("GRAPPLE", `${lobbyOff}: off for this lobby`);
    }
    return abandon(`no pull ${PULL_MS}ms after the reel (hook at ${fmt(hop.plan.anchor)})`);
  }

  function flightStep(now) {
    if (now - hop.flightAt < LIFTOFF_MS || (!player.onGround() && now - hop.flightAt < FLIGHT_MS)) return "busy";
    const p = player.pos();
    const ms = now - hop.startedAt;
    hopMs = hopSamples ? Math.round(hopMs * (1 - HOP_MS_BLEND) + ms * HOP_MS_BLEND) : ms;
    hopSamples++;
    const t0 = aimTarget ? aimTarget() : null;
    if (!goalOf && t0 && hop.expect && d3(p, hop.expect.land) <= KEPT_LANDED_OFF && hop.castFrom && keepHop(hop.castFrom, hop.castLook || hop.plan.cast, t0, hop.plan.gain)) {
      log("GRAPPLE", `kept this hop for later trips and lobbies: from ${fmt(hop.castFrom)} (${hop.plan.gain.toFixed(1)}s)`);
    }
    log("GRAPPLE", `landed at ${fmt(p)} after ${ms}ms (hops cost ~${(hopMs / 1000).toFixed(1)}s over ${hopSamples}), ${flat(hop.from, p).toFixed(1)} flat from the jump, planned ${fmt(hop.expect.land)} (${d3(p, hop.expect.land).toFixed(1)} off), from the measured pull ${hop.actual ? `${fmt(hop.actual)} (${d3(p, hop.actual).toFixed(1)} off)` : "no landing"}`);
    hop = null;
    return "landed";
  }

  const STEPS = { aim: aimStep, cast: castStep, jump: jumpStep, pull: pullStep, flight: flightStep };

  return {
    worthTaking,
    active: () => hop !== null,
    // a hop under way or lined up: it's cast from the ground, so no jump is started (strides.js). jumping on while
    // candidates are checked took hops from 17 in 26 trips to 1 in 5, with two falls (11-24 13:52-14:05)
    wantsGround: () => !!(hop || held || search || (gridSearch && gridSearch.phase !== "aim" && !(gridSearch.phase === "arrive" && gridSearch.toGo > ARRIVE_GROUND) && (gridSearch.safe.length || gridSearch.ci < gridSearch.cands.length))),

    tick(nodes, p) {
      const now = Date.now();
      if (aimTarget) placeBlockers(aimTarget());
      const wasAt = lastTickP, wasAtMs = lastTickAt;
      lastTickP = { x: p.x, y: p.y, z: p.z };
      lastTickAt = now;
      // the pace we really walk at (the temple slows us to 144-194): what a search's prediction runs ahead at
      if (!hop && wasAt && now > wasAtMs && player.onGround()) {
        const bps = flat(p, wasAt) / ((now - wasAtMs) / 1000);
        if (bps > 1 && bps < 15) moveBps = moveBps * (1 - MOVE_BPS_BLEND) + bps * MOVE_BPS_BLEND;
      }
      if (!hop && within && !within(p)) {
        search = null;
        held = null;
        if (!outsideSaid) log("GRAPPLE", `outside the temple at ${fmt(p)}: no hops until inside it`);
        outsideSaid = true;
        return null;
      }
      if (hop) {
        if (nodes) hop.nodes = nodes;
        const res = STEPS[hop.phase](now);
        hopPhase = hop ? hop.phase : null;
        return res;
      }
      if (lobbyOff || now < nextAt || !nodes || nodes.length < 2) {
        search = null;
        if (goalOf) idle(lobbyOff ? `off for this lobby (${lobbyOff})` : now < nextAt ? `cooling down ${((nextAt - now) / 1000).toFixed(1)}s` : "no walk", now);
        return null;
      }
      if (search && search.nodes !== nodes) search = null;
      if (gridSearch && gridSearch.nodes !== nodes) gridSearch = null;
      const slot = hookSlot();
      if (held && (now - held.at > HOLD_MS || held.nodes !== nodes || player.fishingHook())) {
        log("GRAPPLE", `hop worth ${held.plan.gain.toFixed(1)}s dropped: ${now - held.at > HOLD_MS ? `still off the ground ${now - held.at}ms on` : "the walk or the hook changed"}`);
        held = null;
      }
      if (held && slot >= 0 && player.onGround()) {
        const take = held.plan;
        const waited = now - held.at;
        held = null;
        log("GRAPPLE", `hop worth ${take.gain.toFixed(1)}s held ${waited}ms for the feet to come down`);
        return begin(take, p, slot, nodes, now);
      }
      if (goalOf) {
        if (slot < 0) return idle("no Grappling Hook in the hotbar", now);
        if (player.fishingHook()) return null;
        // the basin's walk is half jumps (11-14: a 31-look search took 2.1s live): the search runs on in the air, and a
        // hop it finds there is held for the feet to come down like any other
        const airborne = !player.onGround();
        const t0 = aimTarget ? aimTarget() : goalOf();
        const known = keptRefusalOffsets().map(o => ({ x: t0.x + o.dx, y: t0.y + (o.dy || 0), z: t0.z + o.dz }));
        if (refusedSpots.concat(known).some((o) => nearRefusal(o, p))) { gridSearch = null; return idle(`within ${REFUSED_RADIUS} of a spot the server refused the hook`, now); }
        idleWhy = null;
        const plan = worthTaking(gridPlan(nodes, p, blocksAround(p), now), p, t0, now);
        if (plan && airborne) {
          held = { plan, at: now, nodes };
          return null;
        }
        return plan ? begin(plan, p, slot, nodes, now) : null;
      }
      // a hop kept from an earlier trip, cast from (near) the same spot: checked once more here, no search
      if (!search && slot >= 0 && player.onGround() && !player.fishingHook()) {
        const kept = keptFrom(nodes, p, now);
        if (kept) return begin(kept, p, slot, nodes, now);
      }
      if (!search) {
        if (now - consideredAt < CONSIDER_MS) return null;
        consideredAt = now;
        if (slot < 0 && !noHookSaid) {
          noHookSaid = true;
          log("GRAPPLE", "no Grappling Hook in hotbar slots 1-9, no grapple hops this trip");
        }
        if (slot < 0 || !player.onGround() || player.fishingHook()) return null;
        const t0 = aimTarget ? aimTarget() : null;
        const known = t0 ? keptRefusalOffsets().map((o) => ({ x: t0.x + o.dx, y: t0.y + (o.dy || 0), z: t0.z + o.dz })) : [];
        if (refusedSpots.concat(known).some((o) => nearRefusal(o, p))) return null;
        const offWalk = nodes.reduce((m, n, i) => Math.min(m, i ? lineOff(nodes[i - 1], n, p) : d3(n, p)), Infinity);
        if (offWalk > START_ON_WALK) {
          if (now - offWalkSaidAt > AIMED_SAY_MS) {
            offWalkSaidAt = now;
            log("GRAPPLE", `no hop from ${fmt(p)}: ${offWalk.toFixed(1)} off the walk already, an abandon here would cost the route`);
          }
          return null;
        }
        const aimed = aimedPlan(nodes, p, blocksAround(p), now);
        if (aimed) return begin(aimed, p, slot, nodes, now);
        if (!announced) {
          announced = true;
          log("GRAPPLE", `grappling hook in hotbar slot ${slot + 1}: hopping the walk, pull ${PULL_PER_BLOCK} x the hook's flat offset (max ${PULL_CAP} an axis), ${PULL_UP} up, jump then reel`);
        }
        search = startSearch(nodes, p, !!wasAt && flat(wasAt, p) > 0.01);
      }
      let plan = stepSearch(search);
      if (plan === undefined) return null;
      const planned = search.p, startedFrom = search.from, ahead = search.ahead, searchStartedAt = search.startedAt, looks = search.looks;
      search = null;
      const took = Date.now() - searchStartedAt;
      if (looks > 0) msPerLook = msPerLook * (1 - MS_PER_LOOK_BLEND) + (took / looks) * MS_PER_LOOK_BLEND;
      if (plan) {
        const off = flat(planned, p);
        const aim = ahead > 0
          ? `planned ${ahead.toFixed(1)} up the walk from ${fmt(startedFrom)} to ${fmt(planned)}, ${off.toFixed(1)} from where that put us`
          : `planned from ${fmt(planned)}, the walk moved ${off.toFixed(1)}`;
        if (off > PREDICT_SAME) {
          const reaimSt = {};
          const refreshed = reaim(p, plan.cast, nodes, blocksAround(p), reaimSt);
          if (refreshed) {
            log("GRAPPLE", `hop search took ${took}ms, ${aim}: re-aimed from ${fmt(p)}, still ${refreshed.gain.toFixed(1)}s quicker`);
            plan = refreshed;
          } else {
            log("GRAPPLE", `hop search found ${plan.gain.toFixed(1)}s, took ${took}ms, ${aim}: no hop from here now (${whyNot(reaimSt)})`);
            plan = null;
          }
        } else {
          log("GRAPPLE", `hop search took ${took}ms, ${aim}: casting it as planned`);
        }
      }
      if (!plan) return null;
      // a plan that survived the search and the refresh still got dropped here without a word (11-11: trips with two
      // refreshed hops and no cast at all)
      const blocked = slot < 0 ? "no hook in the hotbar" : !player.onGround() ? "not on the ground" : player.fishingHook() ? "a hook is already out" : null;
      if (blocked === "not on the ground") {
        held = { plan, at: now, nodes };
        return null;
      }
      if (blocked) {
        log("GRAPPLE", `hop from ${fmt(p)} worth ${plan.gain.toFixed(1)}s dropped: ${blocked}`);
        return null;
      }
      return begin(plan, p, slot, nodes, now);
    },

    stop() {
      if (hop) abandon("trip stopped");
      gridSearch = null;
      hopPhase = null;
      search = null;
      held = null;
      tried = new Set();
    },
  };
};

const SAMPLE_PULL_MS = 4000;
const SAMPLE_MAX_MS = 15000;
const SAMPLE_NO_REEL_MS = 500;
const f3 = (p) => `(${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)})`;

// the offline hop table judges pit hooks the same way (dev/jungle_hop_table.js)
module.exports.deepSave = (feet, anchor, land, save) => (deepHook(feet, anchor, land) ? save * DEEP_KEEP - DEEP_FAIL_S : save);

module.exports.createSampler = function createSampler(log) {
  let s = null;
  let seenUse = 0;
  let hookWasOut = false;

  function end(why) {
    const p = player.pos();
    log(`END ${why} after ${((Date.now() - s.t0) / 1000).toFixed(2)}s at ${f3(p)}: cast from ${f3(s.castFrom)}${s.reelAt ? `, reeled ${((s.reelAt - s.t0) / 1000).toFixed(2)}s from ${f3(s.reelFrom)} with the hook at ${s.hookAtReel ? f3(s.hookAtReel) : "-"}${s.pull ? `, pull ${f3(s.pull)} b/t${s.pullBy ? ` (${s.pullBy})` : ""}` : ", no pull seen"}` : ", never reeled"}`);
    s = null;
  }

  return {
    tick() {
      const now = Date.now();
      const p = player.pos();
      const held = player.itemId(player.heldItemSlot()) === HOOK_ID;
      const hook = player.fishingHook();
      const used = useAt > seenUse;
      seenUse = useAt;
      if (used && held && !hookWasOut) {
        if (s) end("cast again");
        s = { t0: now, tick: 0, castFrom: p, lastHook: null, motionAt: now };
        log(`CAST from ${f3(p)} look (${player.yaw().toFixed(2)}, ${player.pitch().toFixed(2)})${hopPhase ? ` hop=${hopPhase}` : ""}`);
      } else if (used && held && s && !s.reelAt) {
        s.reelAt = now;
        s.reelFrom = p;
        s.hookAtReel = s.lastHook;
        log(`REEL from ${f3(p)} hook ${s.lastHook ? f3(s.lastHook) : "-"} offset ${s.lastHook ? f3({ x: s.lastHook.x - p.x, y: s.lastHook.y - p.y, z: s.lastHook.z - p.z }) : "-"}`);
      }
      hookWasOut = !!hook;
      if (!s) return;
      for (const m of motions) {
        if (m.at <= s.motionAt) continue;
        s.motionAt = m.at;
        if (s.reelAt && !s.pull && m.at >= s.reelAt) s.pull = m.v;
        log(`MOTION ${f3(m.v)} b/t, ${s.reelAt ? `${m.at - s.reelAt}ms after the reel` : "before any reel"}`);
      }
      if (s.reelAt && !s.pull && player.motionY() >= PULL_UP - VEL_PULL_SLACK) {
        s.pull = { x: player.motionX(), y: player.motionY(), z: player.motionZ() };
        s.pullBy = "velocity";
        log(`PULL ${f3(s.pull)} b/t in the player's velocity ${now - s.reelAt}ms after the reel, no motion packet`);
      }
      const at = hook ? { x: hook.x, y: hook.y, z: hook.z } : null;
      const step = at && s.lastHook ? d3(at, s.lastHook) : null;
      if (at) s.lastHook = at;
      log(`S +${((now - s.t0) / 1000).toFixed(2)}s #${s.tick++} player=${f3(p)} v=${f3({ x: player.motionX(), y: player.motionY(), z: player.motionZ() })} ground=${player.onGround() ? 1 : 0} look=(${player.yaw().toFixed(1)}, ${player.pitch().toFixed(1)}) held=${held ? "hook" : player.heldItemSlot() + 1} hook=${at ? `${f3(at)}${step !== null ? ` moved ${step.toFixed(3)}` : ""}` : "-"}${hopPhase ? ` hop=${hopPhase}` : ""}`);
      if (now - s.t0 > SAMPLE_MAX_MS) return end("sampling cap");
      if (!s.reelAt && !hook && now - s.t0 > SAMPLE_NO_REEL_MS) return end("hook gone without a reel");
      if (s.reelAt && !player.onGround()) s.flew = true;
      if (s.flew && player.onGround() && !hook) return end("landed");
      if (s.reelAt && now - s.reelAt > SAMPLE_PULL_MS) return end("no landing in 4s");
    },
  };
};
module.exports.topIn = topIn;
