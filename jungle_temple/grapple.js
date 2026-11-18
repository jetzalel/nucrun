const terrainMemory = require("./terrain");
let HOP_TABLE = null;
try {
  HOP_TABLE = require("./hoptable");
} catch (e) {
  HOP_TABLE = null;
}
const HOOK_ID = "GRAPPLING_HOOK";
const COOLDOWN_MS = 2100;
const CONSIDER_MS = 500;
const REACH_MIN = 8;
const REACH_MAX = 45;
const MIN_SAVE = 12;
const WALK_BPS = 5;
const MIN_GAIN_S = 1;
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
const AREA_R = 34;
// a shipped hop is tried from within this of its spot, its look nudged by these
const TABLE_NEAR = 1.2;
const TABLE_DY = 1;
const TABLE_YAW = [0, -2, 2];
const TABLE_PITCH = [0, -3, 3];
// a shipped hop's few looks take ~0.2-0.4s live: its spot is looked for from that far up the walk, a few blocks on
const TABLE_LOOK_S = 0.4;
const TABLE_AHEAD_MAX = 4;
const TABLE_AHEAD_SPAN = 4;
const TABLE_LAND = 1.0;
const FLOOR_R = 7;
const FLOOR_DY_LO = 0.6;
const FLOOR_DY_HI = 1.1;
const ISLAND_DY = 2;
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
const PITCH_UP = -10;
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
// live the area search checks ~40 looks a second: 413 looks took 10.5s and finished 25 blocks past the one good hop
// (11-14 m105AS). so every target's likeliest looks go first (the m105AS hops all hooked 18-26 under the aim), the
// look phase stops after AREA_LOOK_MS with what it has, and a search we've walked away from starts again from here
const AREA_FAN_ORDER = [[0, 18], [0, 26], [-5, 26], [5, 18], [-5, 18], [5, 26], [10, 18], [0, 10], [0, 0]];
const AREA_LOOK_MS = 2000;
const AREA_DRIFT = 6;
// looks a second the area search gets through live while it runs (11-14: 147 in 1.1s, 266 in 1.8s)
const AREA_LOOKS_PER_S = 140;
// a plan made for a point ahead waits this long at most for us to get there before it's rechecked from wherever we are
const AREA_ARRIVE_MS = 1500;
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
const REFUSED_RADIUS = 5;
const AIM_MS = 1500;
const AIM_TRIES = 3;
const AIM_WALK_YAW = 25;
// a reel pulls toward the bobber wherever it is, flying or settled (user 11-18). the first live early reel pulled 0.8
// ticks on from the client's last sample (manual reels 11-14..17: 1.2-2), and the jump adds 1 tick before the click.
// the band is kept narrow: under the pull cap a tick of lead moves the landing ~2 blocks, and 03:19 a 1.75-4.5 band
// over patchy temple ground never agreed while the hook passed three good spots
const EARLY_LEADS_JUMP = [1.5, 2.25, 3];
const EARLY_LEADS_REEL = [0.5, 1.25, 2];
// walk an early reel may give up against the planned settled hook, for not waiting out the flight and the settle
const EARLY_GIVE = 2;
const EARLY_WHY_KEEP = 14;
// an early reel given up at the click is tried again once back on the ground, this many times a hop
const EARLY_DROPS_MAX = 2;
const EARLY_MIN_MS = 100;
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
    if (Array.isArray(saved)) keptRefusals = saved.filter((o) => o && typeof o.dx === "number" && typeof o.dz === "number");
  } catch (e) {}
  return keptRefusals;
}

function keepRefusal(p, t) {
  if (!store || !t) return;
  const off = { dx: +(p.x - t.x).toFixed(2), dy: +(p.y - t.y).toFixed(2), dz: +(p.z - t.z).toFixed(2) };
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
  const h = { dx: +(from.x - t.x).toFixed(2), dy: +(from.y - t.y).toFixed(2), dz: +(from.z - t.z).toFixed(2), yaw: +cast.yaw.toFixed(1), pitch: +cast.pitch.toFixed(1), gain: +gain.toFixed(1) };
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

// the temple is the same block for block round the Door Guardian in every lobby (11-12: m68CN, m87AN, m105BP), so its
// hops onto the guardian's floor ship as a table made offline from captures (dev/jungle_hop_table.js)
let tableFor = null;
function tableHops(goal) {
  if (!HOP_TABLE || !HOP_TABLE.hops || !goal) return [];
  if (tableFor && tableFor.x === goal.x && tableFor.y === goal.y && tableFor.z === goal.z) return tableFor.hops;
  const bx = Math.floor(goal.x), bz = Math.floor(goal.z);
  const hops = HOP_TABLE.hops.map(([dx, dy, dz, yaw, pitch, lx, ly, lz, save, outer]) => ({
    from: { x: bx + dx + 0.5, y: goal.y + dy, z: bz + dz + 0.5 },
    look: { yaw, pitch },
    land: { x: goal.x + lx, y: goal.y + ly, z: goal.z + lz },
    save,
    outer: !!outer,
  }));
  tableFor = { x: goal.x, y: goal.y, z: goal.z, hops };
  return hops;
}
const tableNear = (goal, p, near = TABLE_NEAR, dy = TABLE_DY) => tableHops(goal).filter(h => flat(h.from, p) <= near && Math.abs(h.from.y - p.y) <= dy);
// an outer hop (one lobby's own ledge) can swing by half a block, so landing near its start doesn't promise the next hop
const tableLandings = (goal, land) => tableNear(goal, land, TABLE_LAND, TABLE_LAND).filter(h => !h.outer);

// the scan is ~10s live, too slow for one trip: a lobby's temple doesn't change, so later trips start from the last one's
let keptAreaState = null;

function createLandingAreas(guardian, log, inside, keep = false) {
  let state = keep ? keptAreaState : null;
  let keptSaid = false;
  const floorCodes = new Uint8Array(CODE_SLOTS);
  for (const code of Object.values(CODES)) if (code >= 0 && code < CODE_SLOTS) floorCodes[code] = scan.isSolid(code) ? 1 : 0;
  // numbers, not strings: Polinex runs this ~20x slower than node, string keys made the scan take 9s live (11-12 19:12)
  const columnKey = (x, z) => Math.floor(x) * 65536 + Math.floor(z);
  const near = (a, b) => Math.abs(a.y - b.y) <= 1.01;
  const STEPS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const STEPS8 = STEPS4.concat([[2, 0], [-2, 0], [0, 2], [0, -2]]);
  function snapshot(goal) {
    if (typeof terrainMemory.reader !== "function") return undefined;
    return terrainMemory.reader(goal.y - 13, goal.y + 27, log) || null;
  }
  function begin(goal, from) {
    const solid = snapshot(goal);
    if (solid === null) { state = null; return; }
    // a disc round the guardian, not a strip toward where we stand: the temple sits the same way round in every lobby
    // but the walk comes in from any side (11-12 m105BP from the east, then the south)
    const columns = [];
    for (let x = Math.floor(goal.x - AREA_R); x <= Math.ceil(goal.x + AREA_R); x++) {
      for (let z = Math.floor(goal.z - AREA_R); z <= Math.ceil(goal.z + AREA_R); z++) {
        if (Math.hypot(x + 0.5 - goal.x, z + 0.5 - goal.z) <= AREA_R && (!inside || inside({ x: x + 0.5, y: goal.y, z: z + 0.5 }))) columns.push({ x, z });
      }
    }
    state = { solid, goal: { ...goal }, from: { ...from }, columns, next: 0, floors: new Map(), unknown: [], phase: "scan", partial: false, low: Math.floor(goal.y - 10), high: Math.ceil(goal.y + 16), started: Date.now() };
    if (keep) keptAreaState = state;
  }
  // chunks still loading: scan again only the columns that came back unknown, keep the rest
  function rescanUnknown() {
    const s = state, solid = snapshot(s.goal);
    if (solid === null) return;
    if (solid) s.solid = solid;
    s.columns = s.unknown;
    s.unknown = [];
    s.next = 0;
    s.partial = false;
    s.phase = "scan";
  }
  function hasNeighbor(p, dx, dz) {
    const qs = state.floors.get(columnKey(p.x + dx, p.z + dz));
    if (qs) for (const q of qs) if (near(p, q)) return true;
    return false;
  }
  function finish() {
    const s = state;
    const substantial = s.components.filter(c => c.points.length >= 16);
    const keepers = substantial.filter(c => c.points.some(p => flat(p, s.goal) <= 6 && p.y >= s.goal.y - 3));
    const keeperIds = new Set(keepers.map(c => c.id));
    s.islands = substantial.filter(c => !keeperIds.has(c.id) && flat(c.center, s.goal) > 8).map(c => {
      const cols = new Map();
      for (const p of c.points) {
        const k = columnKey(p.x, p.z);
        if (!cols.has(k)) cols.set(k, []);
        cols.get(k).push(p.y);
      }
      return { ...c, cols, rank: 1, name: "island on the walk" };
    });
    s.areas = keepers.map(c => ({ ...c, rank: 0, name: "keeper-side ground" }));
    s.regionOf = new Map();
    for (const region of s.areas.concat(s.islands)) for (const p of region.points) s.regionOf.set(p, region);
    s.crossed = new WeakMap();
    s.phase = "ready";
    s.updatedAt = Date.now();
    keptSaid = true;
    const took = ((Date.now() - s.started) / 1000).toFixed(1);
    log("GRAPPLE", `landing areas from loaded terrain${s.partial ? " (some still unloaded)" : ""} after ${took}s: ${keepers.length} keeper-side patch(es), ${s.islands.length} other patch(es) that count once the walk crosses them; ${s.points.length} standing surfaces checked`);
  }
  // the patches the walk still has to cross: those are the islands between us and the keeper, whatever side we came in
  function islandsOn(nodes) {
    const s = state;
    if (!nodes || !nodes.length) return [];
    if (s.crossed.has(nodes)) return s.crossed.get(nodes);
    const hit = new Set();
    for (let i = 0; i + 1 < nodes.length; i++) {
      const a = nodes[i], b = nodes[i + 1], n = Math.max(1, Math.ceil(d3(a, b)));
      for (let k = 0; k <= n; k++) {
        const x = a.x + (b.x - a.x) * k / n, y = a.y + (b.y - a.y) * k / n, z = a.z + (b.z - a.z) * k / n;
        for (const c of s.islands) {
          if (hit.has(c)) continue;
          for (let dx = -1; dx <= 1 && !hit.has(c); dx++) for (let dz = -1; dz <= 1; dz++) {
            const ys = c.cols.get(columnKey(x + dx, z + dz));
            if (ys && ys.some(py => Math.abs(py - y) <= ISLAND_DY)) { hit.add(c); break; }
          }
        }
      }
    }
    const got = s.islands.filter(c => hit.has(c));
    s.crossed.set(nodes, got);
    return got;
  }
  function tick(from, solid, refresh = true) {
    const goal = guardian();
    if (!goal || flat(goal, from) < AIM_MIN_PROGRESS || flat(goal, from) > 110) return false;
    if (!state || d3(goal, state.goal) > 2) begin(goal, from);
    else if (refresh && state.phase === "ready" && state.unknown.length && Date.now() - state.updatedAt > 3000) rescanUnknown();
    if (!state) return false;
    if (!keptSaid && state.regionOf) {
      keptSaid = true;
      log("GRAPPLE", `landing areas kept from an earlier trip this lobby: ${state.areas.length} keeper-side patch(es), ${state.islands.length} other patch(es)`);
    }
    const s = state, until = Date.now() + 3;
    solid = s.solid || solid;
    let work = 0;
    while (s.phase !== "ready" && work++ < 1024 && Date.now() <= until) {
      if (s.phase === "scan") {
        const c = s.columns[s.next++];
        if (!c) {
          s.phase = "core";
          s.points = [];
          for (const fs of s.floors.values()) for (const p of fs) s.points.push(p);
          s.next = 0;
          s.core = new Set();
          continue;
        }
        const floors = [];
        let unknown = false;
        // a body stood at the column's middle only touches that column: read it once, check it from the copy
        const base = s.low - 2, col = s.col || (s.col = new Int16Array(s.high - s.low + 6));
        for (let i = 0; i < col.length; i++) col[i] = solid(c.x, base + i, c.z);
        const inColumn = (bx, by, bz) => (bx === c.x && bz === c.z && by >= base && by < base + col.length ? col[by - base] : solid(bx, by, bz));
        for (let y = s.low; y <= s.high; y++) {
          const code = col[y - 1 - base];
          if (code < 0) { unknown = true; continue; }
          if (!floorCodes[code]) continue;
          const height = bodyTop(code);
          if (height <= 0 || height > 1) continue;
          const p = { x: c.x + 0.5, y: y - 1 + height, z: c.z + 0.5 };
          if (!bodyHits(p.x, p.y, p.z, inColumn)) floors.push(p);
        }
        if (unknown) { s.partial = true; s.unknown.push(c); }
        s.floors.set(columnKey(c.x, c.z), floors);
      } else if (s.phase === "core") {
        const p = s.points[s.next++];
        if (!p) {
          s.phase = "components";
          s.components = [];
          s.queue = [];
          s.head = 0;
          s.component = null;
          continue;
        }
        if (STEPS8.every(([dx, dz]) => hasNeighbor(p, dx, dz))) s.core.add(p);
      } else {
        if (s.head >= s.queue.length) {
          if (s.component) {
            const points = s.component.points;
            const mean = points.reduce((a, p) => ({ x: a.x + p.x / points.length, y: a.y + p.y / points.length, z: a.z + p.z / points.length }), { x: 0, y: 0, z: 0 });
            s.component.center = points.reduce((a, p) => d3(p, mean) < d3(a, mean) ? p : a);
            s.components.push(s.component);
            s.component = null;
          }
          if (!s.core.size) { finish(); continue; }
          const seed = s.core.values().next().value;
          s.core.delete(seed);
          s.queue = [seed]; s.head = 0;
          s.component = { id: s.components.length, points: [] };
        }
        const p = s.queue[s.head++];
        s.component.points.push(p);
        for (const [dx, dz] of STEPS4) {
          const qs = s.floors.get(columnKey(p.x + dx, p.z + dz));
          if (qs) for (const q of qs) if (near(p, q) && s.core.delete(q)) s.queue.push(q);
        }
      }
    }
    return s.phase === "ready" && !!s.regionOf;
  }
  function area(land, nodes) {
    if (!state || !land || land.water) return null;
    if (!state.regionOf) return preScanArea(land);
    const crossed = new Set(islandsOn(nodes));
    let found = null;
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      const qs = state.floors.get(columnKey(land.x + dx, land.z + dz));
      if (!qs) continue;
      for (const p of qs) {
        if (flat(p, land) > 2 || Math.abs(p.y - land.y) > 1.5) continue;
        const region = state.regionOf.get(p);
        if (!region || (region.rank === 1 && !crossed.has(region))) continue;
        if (!found || region.rank < found.rank) found = region;
      }
    }
    if (found && found.rank === 0) return found;
    // a landing a shipped hop starts from is as good as the guardian's floor: the second hop takes it from there
    const starts = tableLandings(state.goal, land);
    if (starts.length) {
      const start = starts.reduce((a, b) => (b.save > a.save ? b : a));
      return { rank: 0, name: "a shipped hop's start", start, points: [start.from], center: start.from };
    }
    return found;
  }
  // before the scan is done only shipped hops run, and the captures proved where those land: the guardian's floor
  // (the same box the table generator checks) or another shipped hop's start
  function preScanArea(land) {
    const g = state.goal;
    if (flat(land, g) <= FLOOR_R && land.y >= g.y - FLOOR_DY_LO && land.y <= g.y + FLOOR_DY_HI) return { rank: 0, name: "the guardian's floor" };
    const starts = tableLandings(g, land);
    if (!starts.length) return null;
    const start = starts.reduce((a, b) => (b.save > a.save ? b : a));
    return { rank: 0, name: "a shipped hop's start", start, points: [start.from], center: start.from };
  }
  return {
    tick,
    area,
    // the scan's goal only while it is still this lobby's guardian: a kept scan from another lobby can sit close by
    current: () => {
      const g = guardian();
      return g && state && d3(g, state.goal) <= 2 ? state.goal : null;
    },
    targets: (nodes) => state && state.regionOf ? state.areas.concat(islandsOn(nodes)).map(a => ({ ...a.center, rank: a.rank, name: a.name })) : [],
    goal: () => state && state.goal,
  };
}

module.exports = function createGrapple(opts) {
  const aimTarget = typeof opts.aimAt === "function" ? opts.aimAt : null;
  const within = typeof opts.within === "function" ? opts.within : null;
  let outsideSaid = false;
  const { log } = opts;
  const areas = typeof opts.guardian === "function" ? createLandingAreas(opts.guardian, log, within, true) : null;
  let areaSearch = null;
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
  let lastTickP = null;
  let lastTickAt = 0;
  let aimedSaidAt = 0;
  // why no hop is being looked for, said when it changes and every few seconds (11-14: 17s of silence past a good hop)
  let idleWhy = null, idleSaidAt = 0;
  // what the area search did since the last line: 11-14 16:57 the basin went 11s with no search finishing and no word why
  const areaStats = { started: 0, finished: 0, drifted: 0, waited: 0, nodes: 0, saidAt: 0 };
  function areaStatus(now) {
    if (now - areaStats.saidAt < AIMED_SAY_MS || (now - aimedSaidAt < AIMED_SAY_MS && now - idleSaidAt < AIMED_SAY_MS)) return;
    if (!areaStats.saidAt) { areaStats.saidAt = now; return; }
    const s = areaSearch;
    const at = s ? `${s.checking ? `checking candidate ${s.at}/${s.candidates.length}` : `look ${s.next}/${s.looks.length}`} from ${fmt(s.p)}, ${((Date.now() - s.startedAt) / 1000).toFixed(1)}s in` : "no search open";
    log("GRAPPLE", `area search since last: ${areaStats.started} started, ${areaStats.finished} finished, ${areaStats.drifted} restarted on drift, ${areaStats.nodes} on a new walk, ${areaStats.waited} tick(s) waiting for the planned spot; ${at}`);
    Object.assign(areaStats, { started: 0, finished: 0, drifted: 0, waited: 0, nodes: 0, saidAt: now });
  }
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

  function secondsSaved(hop) {
    const guess = AIM_S + HOOK_TICK_S * hop.ticks + PULL_S + FLIGHT_TICK_S * hop.land.ticks;
    const cost = hopSamples >= HOP_SAMPLES_MIN ? Math.max(guess, hopMs / 1000) : guess;
    return hop.saves / WALK_BPS - cost;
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
    hop.gain = secondsSaved(hop);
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

  // an area hop the walk carried us off while aiming (11-14 m25R: a 6.3s hop dropped 1.6 blocks on): looks around the
  // planned one from here, onto the same landing area or a better one, safe as a search's would have to be
  function areaReaim(p, plan, nodes, solid) {
    const goal = areas.goal(), out = [];
    for (const dy of REAIM_YAWS) {
      for (const dp of REAIM_PITCHES) {
        const look = { yaw: wrap(plan.cast.yaw + dy), pitch: Math.max(PITCH_UP, Math.min(PITCH_DOWN_MAX, plan.cast.pitch + dp)) };
        const got = aimedHop(p, look, goal, solid, JUMP_LIFT, false, true, nodes);
        if (got.hop && got.hop.areaRank <= plan.areaRank) out.push({ look, hop: got.hop });
      }
    }
    out.sort((a, b) => a.hop.areaRank - b.hop.areaRank || b.hop.gain - a.hop.gain);
    for (const c of out) {
      if (aimedForgiving(p, c.look, goal, solid, {}, { nodes, rank: c.hop.areaRank })) return { ...plan, ...c.hop, cast: c.look };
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

  // the first shipped hop spot the walk passes far enough on that its few looks are done by then (11-18 02:39 m34DP:
  // the search looked hops up 5 ahead of us, where the walk passes none, and walked past three of 3.4-5.1s)
  function tableAhead(goal, nodes, here, moving) {
    if (!goal || !nodes) return null;
    const from = moving ? Math.min(TABLE_AHEAD_MAX, moveBps * TABLE_LOOK_S) : 0;
    for (let d = from; d <= from + TABLE_AHEAD_SPAN; d += 0.5) {
      const q = d > 0 ? aheadOnWalk(nodes, here, d) : here;
      if (!q) return null;
      const hs = tableNear(goal, q);
      if (hs.length) return hs.reduce((a, b) => (b.save > a.save ? b : a));
    }
    return null;
  }

  // how much closer to the target this pull would put us, and is the landing somewhere to stand
  const runVel = () => null;

  // how far along the walk a landing puts us, judged as tight as a gate: -1 when it's off the walk
  function alongWalk(nodes, p, land, nodeMax) {
    const i0 = nearestIndex(nodes, p);
    return landsOnWalk(nodes, i0, cumulative(nodes, p, i0), land, nodeMax, p.y);
  }

  function aimedHop(p, look, t, solid, lift = JUMP_LIFT, thin = false, margin = false, walk = null) {
    const hit = hookFlight({ x: p.x, y: p.y + EYE, z: p.z }, look.yaw, look.pitch, solid, HOOK_TICKS_MAX, runVel());
    if (!hit || hit.ticks > HOOK_TICKS_MAX) return { reason: "hooked nothing" };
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
    const region = areas && walk ? areas.area(land, walk) : null;
    if (areas && walk && !region) return { reason: "outside keeper-side ground and the islands on the walk" };
    const along = walk ? areas ? areaProgress(p, land, walk) : alongWalk(walk, p, land, AIM_LAND_NODE) : closer;
    if (along < AIM_MIN_PROGRESS) return { reason: along < 0 ? `lands over ${AIM_LAND_NODE} off the walk` : `only ${along.toFixed(0)} along the walk` };
    const gap = walk && margin ? gapReason(p, land, along, solid) : null;
    if (gap) return { reason: gap };
    const hop = { anchor, ticks: hit.ticks, land, saves: along, ...(region ? { area: region.name, areaRank: region.rank } : {}) };
    hop.gain = secondsSaved(hop);
    const need = MIN_GAIN_S + (margin ? AIM_GAIN_MARGIN : 0);
    return hop.gain < need ? { reason: `under ${need.toFixed(1)}s gain` } : { hop };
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
    const hit = hookFlight({ x: p.x, y: p.y + EYE, z: p.z }, look.yaw, look.pitch, solid, HOOK_TICKS_MAX, runVel());
    if (!hit) return { reason: "hooked nothing" };
    const len = Math.hypot(hit.point.x - p.x, hit.point.z - p.z);
    // long hooks were fine live (11-14 m105AS: a 12 out anchor landed 0.7 off), so only short ones are held to it
    if (shift && len >= ANCHOR_ERR_UNDER) return { hop: { land: null } };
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
    if (area && areas) {
      const region = areas.area(land, area.nodes);
      if (!region || region.rank > area.rank) return { reason: "leaves the landing area" };
    }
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
    const region = areas ? areas.area(land, nodes) : null;
    if (areas && (!region || region.rank > hop.plan.areaRank)) return { reason: "its pull leaves the selected landing area" };
    if (!areas && nodes && alongWalk(nodes, p, land, AIM_SETTLE_NODE) < 0) return { reason: `its pull lands over ${AIM_SETTLE_NODE} off the walk` };
    return { there: { land, saves: areas && nodes ? areaProgress(p, land, nodes) : closer } };
  }

  function areaProgress(p, land, nodes) {
    const goal = areas.goal();
    const i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const end = nodes[nodes.length - 1];
    const walk = cum[nodes.length - 1] + GOAL_WALK_FACTOR * d3(end, goal);
    const region = areas.area(land, nodes);
    // a chained landing: walking on from there is what the shipped hop saves, less the second cast's wait
    const after = region && region.start ? Math.max(0, GOAL_WALK_FACTOR * d3(land, goal) - (region.start.save - 1) * WALK_BPS) : GOAL_WALK_FACTOR * d3(land, goal);
    return Math.min(walk, GOAL_WALK_FACTOR * d3(p, goal)) - after;
  }

  function areaPlan(nodes, p, solid, now, tableOnly = false) {
    if (areaSearch && areaSearch.tableOnly !== tableOnly) areaSearch = null;
    const drifted = areaSearch && !areaSearch.checking && flat(p, areaSearch.from) > areaSearch.ahead + AREA_DRIFT;
    if (!areaSearch || areaSearch.nodes !== nodes || drifted) {
      if (!drifted && now - consideredAt < CONSIDER_MS) return null;
      if (drifted) areaStats.drifted++;
      else if (areaSearch) areaStats.nodes++;
      areaStats.started++;
      consideredAt = now;
      const here = p;
      // planned for where the walk will have us when the looks are done, as the walk's own search does (11-14: a search
      // planned 25 blocks short of the hop finished past it)
      const moving = Math.hypot(player.motionX(), player.motionZ()) > 0.05;
      const guess = moving ? aheadOnWalk(nodes, here, Math.min(PREDICT_MAX, (moveBps * AREA_LOOK_MS) / 2000)) : null;
      if (guess) guess.y = walkFeet(guess, here, solid);
      // a shipped hop the walk is about to pass is planned for its own spot, the fan with it
      const shipped = tableAhead(areas.goal(), nodes, here, moving);
      p = shipped ? { ...shipped.from } : guess || here;
      const looks = [], seen = new Set();
      const add = (look, table = false) => {
        const key = `${look.yaw.toFixed(1)},${look.pitch.toFixed(1)}`;
        if (!seen.has(key)) { seen.add(key); looks.push(table ? { ...look, table } : look); }
      };
      // shipped hops from here first: a few looks instead of a ~200 look fan, which takes seconds live
      const near = tableNear(areas.goal(), p).sort((a, b) => flat(a.from, p) - flat(b.from, p) || b.save - a.save).slice(0, 3);
      for (const h of near) for (const dy of TABLE_YAW) for (const dp of TABLE_PITCH) add({ yaw: wrap(h.look.yaw + dy), pitch: h.look.pitch + dp }, true);
      const tableLooks = looks.length;
      if (tableOnly && !tableLooks) return null;
      const t = aimTarget();
      for (const h of tableOnly ? [] : keptHopList()) {
        const from = { x: t.x + h.dx, y: t.y + h.dy, z: t.z + h.dz };
        if (flat(from, p) <= KEPT_HOP_NEAR && Math.abs(from.y - p.y) <= KEPT_HOP_DY) add({ yaw: h.yaw, pitch: h.pitch });
      }
      const aims = (tableOnly ? [] : areas.targets(nodes).concat(walkAimTargets(nodes, p))).map(t => ({
        yaw: wrap(Math.atan2(t.z - p.z, t.x - p.x) * 180 / Math.PI - 90),
        pitch: -Math.atan2(t.y - p.y - EYE, flat(p, t)) * 180 / Math.PI,
      }));
      // on the move only the likeliest offsets, so a search covers the walk every few blocks; standing, the whole fan
      const fan = moving ? AREA_FAN_ORDER : AREA_FAN_ORDER.concat(AIM_FAN_YAW.flatMap(dy => AIM_FAN_PITCH.map(dp => [dy, dp])));
      for (const [dy, dp] of fan) for (const a of aims) add({ yaw: wrap(a.yaw + dy), pitch: Math.max(PITCH_UP, Math.min(PITCH_DOWN_MAX, a.pitch + dp)) });
      areaSearch = { nodes, p: { ...p }, from: { ...here }, ahead: flat(here, p), solid, looks, tableLooks, tableOnly, next: 0, candidates: [], checking: false, at: 0, why: {}, startedAt: Date.now(), ticks: 0 };
      p = here;
    }
    const s = areaSearch, until = Date.now() + SEARCH_TICK_MS;
    s.ticks++;
    let work = 0;
    if (s.next < s.looks.length && Date.now() - s.startedAt > AREA_LOOK_MS) {
      s.cutAt = s.next;
      s.next = s.looks.length;
    }
    while (work++ < 8 && Date.now() <= until) {
      if (s.next < s.looks.length) {
        const look = s.looks[s.next++];
        const got = aimedHop(s.p, look, areas.goal(), s.solid, JUMP_LIFT, false, true, nodes);
        if (got.hop) s.candidates.push({ look, hop: got.hop });
        else s.why[got.reason] = (s.why[got.reason] || 0) + 1;
        if (s.next === s.tableLooks && s.candidates.some(c => c.look.table && c.hop.areaRank === 0)) s.next = s.looks.length;
        continue;
      }
      if (!s.checking) {
        s.candidates.sort((a, b) => a.hop.areaRank - b.hop.areaRank || b.hop.gain - a.hop.gain);
        s.checking = true;
        s.checkingAt = Date.now();
      }
      // planned for a point ahead: let the walk bring us there (closest approach) before rechecking from where we are
      if (s.candidates.length && s.ahead > PREDICT_SAME) {
        const d = flat(p, s.p);
        if (d > PREDICT_SAME && Date.now() - s.checkingAt < AREA_ARRIVE_MS && !(s.closest !== undefined && d > s.closest + 0.3)) {
          s.closest = Math.min(s.closest === undefined ? d : s.closest, d);
          areaStats.waited++;
          return undefined;
        }
      }
      if (s.at >= s.candidates.length) {
        areaSearch = null;
        areaStats.finished++;
        // a quick search on the move found nothing: the next one starts straight away from further on
        if (s.ahead > 0) consideredAt = 0;
        if (now - aimedSaidAt >= AIMED_SAY_MS) {
          aimedSaidAt = now;
          const top = Object.entries(s.why).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k} x${v}`).join(", ");
          const took = `${s.cutAt !== undefined ? `${s.cutAt} of ` : ""}${s.looks.length} looks from ${fmt(s.p)} in ${((Date.now() - s.startedAt) / 1000).toFixed(1)}s over ${s.ticks} ticks, ${s.candidates.length} candidate(s) failed the recheck from ${fmt(p)}`;
          const tol = s.tol ? Object.entries(s.tol).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} x${v}`).join(", ") : "";
          log("GRAPPLE", `${s.tableOnly ? "no shipped hop from here lands safely, the landing scan isn't done yet" : "no safe worthwhile landing on keeper-side ground or an island on the walk"}; walking on (${took}${top ? `; ${top}` : ""}${tol ? `; safety: ${tol}` : ""})`);
        }
        return null;
      }
      const candidate = s.candidates[s.at++];
      // a shipped hop is half-block sensitive: from where the walk really brought us its nudged looks are tried again
      const tries = candidate.look.table ? TABLE_YAW.flatMap((dy) => TABLE_PITCH.map((dp) => ({ ...candidate.look, yaw: wrap(candidate.look.yaw + dy), pitch: candidate.look.pitch + dp }))) : [candidate.look];
      let fresh = null, look = null;
      for (const l of tries) {
        const h = aimedHop(p, l, areas.goal(), solid, JUMP_LIFT, false, true, nodes).hop;
        if (h && h.areaRank === candidate.hop.areaRank && aimedForgiving(p, l, areas.goal(), solid, s.tol || (s.tol = {}), { nodes, rank: h.areaRank })) { fresh = h; look = l; break; }
      }
      if (!fresh) continue;
      areaSearch = null;
      const cast = { yaw: look.yaw, pitch: look.pitch };
      return { key: candidate.look.table ? "table" : "area", cast, running: true, at: areas.goal(), ...fresh, ...(candidate.look.table ? { area: s.tableOnly ? "the shipped hop table, before the landing scan finished" : "the shipped hop table" } : {}) };
    }
    return undefined;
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
    // an aimed hop keeps the walk running (user 11-11): only the look is taken over
    if (!plan.running) {
      nav.stop();
      player.resetWASD();
    }
    rotation.pathFindStopRotation();
    holdHook(slot);
    rotation.generalRotateToYawPitch(plan.cast.yaw, plan.cast.pitch);
    const how = plan.area ? `${plan.area}, chosen from loaded terrain` : plan.was ? `${/^kept/.test(plan.was) ? "kept" : "searched"}, cast on the run` : plan.running ? `aimed at ${fmt(plan.at)} on the run` : "searched";
    log("GRAPPLE", `hop from ${fmt(p)} (${how}): hook onto ${fmt(plan.anchor)} (yaw ${plan.cast.yaw.toFixed(1)}, pitch ${plan.cast.pitch.toFixed(1)}), landing ~${fmt(plan.land)} skips ${plan.saves.toFixed(0)} blocks of walk, ${plan.gain.toFixed(1)}s quicker`);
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
    hop.gain = secondsSaved(hop);
    return hop;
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
    const p = player.pos();
    const nodes = hop.nodes, i0 = nearestIndex(nodes, p), solid = blocksAround(p);
    const live = { yaw: wrap(player.yaw()), pitch: player.pitch() };
    // nav steers the look again every tick it drives the walk, so the aim has to be held, not set once
    if (hop.plan.running) {
      rotation.pathFindStopRotation();
      rotation.generalRotateToYawPitch(hop.plan.cast.yaw, hop.plan.cast.pitch);
    }
    // the hook keeps whatever motion we have when it leaves, which is not what we had when the hop was planned:
    // re-model it from here and keep that, or the settle check measures against a stale anchor
    // a searched or kept hop cast on the run is judged by the walk, as it was planned; an aimed one by its target
    const byWalk = hop.plan.running && !!hop.plan.was;
    let fresh = !hop.plan.running ? null : byWalk ? runHop(p, live, nodes, solid) : aimedHop(p, live, hop.plan.at, solid, JUMP_LIFT, false, false, nodes).hop;
    if (fresh && areas && fresh.areaRank > hop.plan.areaRank) fresh = null;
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
        : aimedOnly ? areas ? areaReaim(p, hop.plan, nodes, solid) : aimedPlan(nodes, p, solid, now)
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
    if (!player.rightClick()) return "busy";
    if (hop.plan.running) {
      nav.stop();
      player.resetWASD();
    }
    // what the samples that follow get measured against when the flight model is fitted again
    log("GRAPPLE", `cast: the model has the hook stopping at ${fmt(hop.plan.anchor)} after ${hop.plan.ticks.toFixed(1)} ticks`);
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
    const need = Math.max(SETTLE_SAVE_MIN, SETTLE_SAVE_SHARE * hop.plan.saves, rest ? rest.saves - EARLY_GIVE : 0);
    let mid = null;
    for (const [i, lead] of (flying ? leads : [0]).entries()) {
      const a = flying ? hookAhead(at, move, lead, solid) : at;
      const j = judgeAt(p, a, hop.nodes, solid);
      if (!j) return { why: `${lead} on: unsafe` };
      if (j.saves < need) return { why: `${lead} on: saves ${j.saves.toFixed(0)} < ${need.toFixed(0)}` };
      if (i === 1 || !flying) mid = { ...j, anchor: a, hook: at, move, lead: flying ? lead : 0 };
    }
    return mid;
  }

  function solidAt(at) {
    const here = world.code({ x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) });
    const under = world.code({ x: Math.floor(at.x), y: Math.floor(at.y - 0.05), z: Math.floor(at.z) });
    return scan.isSolid(here) || scan.isSolid(under);
  }

  function trackHook(now, at) {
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
    const airStall = hop.still >= 2 && !solidAt(at);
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
      log("GRAPPLE", `early reel: hook ${early.stall ? "stopped in the air" : "still flying"} at ${fmt(at)} (${Math.hypot(early.move.x, early.move.z).toFixed(2)} b/t), ${now - hop.castAt}ms after the cast; ${early.lead} ticks on its pull lands ~${fmt(early.land)}, saves ${early.saves.toFixed(0)} of the ${hop.plan.saves.toFixed(0)} planned`);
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
      if (!floored) keepBlocker(here, t0);
      log("GRAPPLE", `hook caught short at ${fmt(at)}, ${flat(from, at).toFixed(1)} out of ${flat(from, hop.plan.anchor).toFixed(1)} planned: ${name(here)} at it, ${name(under)} under it; ${floored ? "on a floor the model misread, block reads refreshed" : "kept solid for the hook"}`);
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
    if (t0 && hop.expect && d3(p, hop.expect.land) <= KEPT_LANDED_OFF && hop.castFrom && keepHop(hop.castFrom, hop.castLook || hop.plan.cast, t0, hop.plan.gain)) {
      log("GRAPPLE", `kept this hop for later trips and lobbies: from ${fmt(hop.castFrom)} (${hop.plan.gain.toFixed(1)}s)`);
    }
    log("GRAPPLE", `landed at ${fmt(p)} after ${ms}ms (hops cost ~${(hopMs / 1000).toFixed(1)}s over ${hopSamples}), ${flat(hop.from, p).toFixed(1)} flat from the jump, planned ${fmt(hop.expect.land)} (${d3(p, hop.expect.land).toFixed(1)} off), from the measured pull ${hop.actual ? `${fmt(hop.actual)} (${d3(p, hop.actual).toFixed(1)} off)` : "no landing"}`);
    hop = null;
    return "landed";
  }

  const STEPS = { aim: aimStep, cast: castStep, jump: jumpStep, pull: pullStep, flight: flightStep };

  return {
    active: () => hop !== null,

    tick(nodes, p) {
      const now = Date.now();
      if (aimTarget) placeBlockers(aimTarget());
      const areasReady = areas && hookSlot() >= 0 ? areas.tick(p, blocksAround(p), !hop) : false;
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
        if (areas) idle(lobbyOff ? `off for this lobby (${lobbyOff})` : now < nextAt ? `cooling down ${((nextAt - now) / 1000).toFixed(1)}s` : "no walk", now);
        return null;
      }
      if (search && search.nodes !== nodes) search = null;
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
      if (areas) {
        if (slot < 0) return idle("no Grappling Hook in the hotbar", now);
        if (player.fishingHook()) return null;
        // the basin's walk is half jumps (11-14: a 31-look search took 2.1s live): the search runs on in the air, and a
        // hop it finds there is held for the feet to come down like any other
        const airborne = !player.onGround();
        // the scan takes 9-15s on a lobby's first trip (11-13 m29AE); shipped hops were proved offline, so they go now
        const goalNow = areasReady ? null : areas.current();
        if (!areasReady && !(goalNow && (tableNear(goalNow, p).length || tableAhead(goalNow, nodes, p, Math.hypot(player.motionX(), player.motionZ()) > 0.05)))) return idle("landing scan not ready and no shipped hop from here", now);
        const t0 = aimTarget();
        const known = keptRefusalOffsets().map(o => ({ x: t0.x + o.dx, y: t0.y + (o.dy || 0), z: t0.z + o.dz }));
        if (refusedSpots.concat(known).some(r => flat(r, p) <= REFUSED_RADIUS)) { areaSearch = null; return idle(`within ${REFUSED_RADIUS} of a spot the server refused the hook`, now); }
        idleWhy = null;
        const plan = areaPlan(nodes, p, blocksAround(p), now, !areasReady);
        if (!plan) areaStatus(now);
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
        if (refusedSpots.concat(known).some((r) => flat(r, p) <= REFUSED_RADIUS)) return null;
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
      areaSearch = null;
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

