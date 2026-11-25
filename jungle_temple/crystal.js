// shared crystal box: every crystal sits in an 11x13x11 barrier box, and a left click on any of its barriers claims it
// (crystal_scan probe, 2026-10-22: all five boxes, jungle/precursor/goblin/divan claimed that way). this file finds
// the box, picks where to stand to reach it (on its roof too, for etherwarps), and aims + clicks from wherever you
// stand. identical in every module that claims, like travel.js
const SIZE = { x: 11, y: 13, z: 11 };
// box min corner from polinex's structure scanner point (measured in one lobby; the points are fixed per structure)
const BOXES = {
  Amethyst: { match: /jungle temple/i, offset: { x: 50, y: -42, z: 15 } },
  Sapphire: { match: /precursor/i, offset: { x: -21, y: 4, z: 16 } },
  Amber: { match: /queen/i, offset: { x: -2, y: 4, z: -2 } },
  Jade: { match: /^mines of divan$/i, offset: { x: -1, y: 0, z: -1 } },
  // bal's point drifts with him: bal_starter passes its cage instead
  Topaz: { match: /^bal$/i, offset: { x: -5, y: 0, z: -5 } },
};
// eye to aim point; the client's own reach is 4.5, so a jittered aim still lands
const REACH = 4.2;
const COMFY_REACH = 3;
// a walk toward a spot stops this close to the box
const STOP_REACH = 3.5;
const EYE = 1.62;
// a held jump tops out 1.25 up
const JUMP_RISE = 1.25;
// stand cells looked at around the box (flat, and below it), plus its roof
const AROUND = 4;
const BELOW = 6;
// looks steeper than this are skipped, so a roof claim faces a block ahead instead of straight down
const MAX_PITCH = 70;
const AIM_JITTER = 0.3;
const AIM_INSET = 0.1;
const FACE_WINDOW = 3;
// the least turn (user 11-23, as the placer): points tried per cell, and a random one within this much of the least
const TURN_SAMPLES = 3;
const TURN_NEAR_DEG = 4;
// the server refused three claim clicks aimed 4.19 out (jungle 11-23 20:34); 303 before it were 3.72 at most
const CLAIM_REACH = 3.6;
const CLICK_OUT = 3.75;
const VERIFY_MIN = 20;
const JUMP_COST = 3;
// ground spots priced by nav's walk (nav.distances costs ~1.3 per block of straight walking)
const PRICE_TOP = 16;
const PRICE_CAP = 200;
const WALK_COST_PER_BLOCK = 1.3;
const PRICE_QUERY_MS = 3000;
const LOOK_SETTLE_MS = 100;
const LOOK_TIMEOUT_MS = 2500;
const REAIM_MS = 400;
// another player on our claim spot (11-19 16:05 goblin: a script user stood in us, the crosshair sat on them and the
// box was never clicked; divan before): spots under someone aren't planned, and on one we wait a random beat (they
// may be moving off too), then walk to the nearest free spot. as bal's ledge does (11-17)
const CROWD_TAKEN = 1.0;
const CROWD_DY = 2;
const CROWD_WAIT_MS = [250, 700];
const CROWD_STEP_MAX = 5;
// far enough from them that their hitbox is out of the crosshair's line
const CROWD_CLEAR = 1.5;
const CROWD_WALK_MS = 4000;
const CROWD_MOVES = 2;
const otherPlayers = (r) => (typeof entity !== "undefined" && typeof entity.players === "function" ? Array.from(entity.players(r) || []) : []);
const standingOn = (feet, others) => others.find((pl) => Math.hypot(pl.x - feet.x, pl.z - feet.z) < CROWD_TAKEN && Math.abs(pl.y - feet.y) < CROWD_DY) || null;
const JUMP_PEAK_MIN_RISE = 0.5;
const JUMP_PEAK_MAX_MS = 800;
const JUMP_KEY_MAX_TICKS = 3;

const rand = (a, b) => a + Math.random() * (b - a);
// planSpots and searchNear read the same few thousand cells over and over, and every world read crosses into java
// on the game thread (planSpots froze 150-720ms per claim, 2026-10-22). they fill this for one call only
let memo = null;
const memoRead = (k, read) => {
  if (!memo) return read();
  let v = memo.get(k);
  if (v === undefined) {
    v = read();
    memo.set(k, v);
  }
  return v;
};
const blockId = (x, y, z) => memoRead(`b${x},${y},${z}`, () => world.blockAt(x, y, z));
const solid = (x, y, z) => memoRead(`s${x},${y},${z}`, () => world.isSolid({ x, y, z }));
const isBarrier = (x, y, z) => blockId(x, y, z) === "minecraft:barrier";
const unloadedId = (id) => !id || /void_air/.test(id);
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

function boxAt(min, from) {
  const max = { x: min.x + SIZE.x - 1, y: min.y + SIZE.y - 1, z: min.z + SIZE.z - 1 };
  return { min: { ...min }, max, centre: { x: min.x + SIZE.x / 2, y: min.y + SIZE.y / 2, z: min.z + SIZE.z / 2 }, from };
}

const inBox = (b, x, y, z) => x >= b.min.x && x <= b.max.x && y >= b.min.y && y <= b.max.y && z >= b.min.z && z <= b.max.z;

// corners, edge middles and face middles: "box" when nearly all are barriers (the crystal model replaces a few face
// cells once it shows), "unloaded" when none of them has loaded yet
function verify(min) {
  const xs = [min.x, min.x + 5, min.x + 10], ys = [min.y, min.y + 6, min.y + 12], zs = [min.z, min.z + 5, min.z + 10];
  let hits = 0, unloaded = 0, n = 0;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) {
    if (i === 1 && j === 1 && k === 1) continue;
    n++;
    const id = blockId(xs[i], ys[j], zs[k]);
    if (id === "minecraft:barrier") hits++;
    else if (unloadedId(id) || (world.blockState && world.blockState({ x: xs[i], y: ys[j], z: zs[k] }) === null)) unloaded++;
  }
  if (hits >= VERIFY_MIN) return "box";
  // far off, the client can read plain air where nothing has loaded, and the precursor box straddles a chunk border:
  // half its samples barrier, half not loaded from the nucleus. only a fully loaded partial match is a box that's off
  if (unloaded > 0 || hits === 0) return "unloaded";
  return "no";
}

// a barrier near `p`, then its box from the barrier runs through it (13 is the longest side)
function searchNear(p, radius) {
  if (memo) return searchNearNow(p, radius);
  memo = new Map();
  try {
    return searchNearNow(p, radius);
  } finally {
    memo = null;
  }
}

function searchNearNow(p, radius) {
  const cx = Math.floor(p.x), cy = Math.floor(p.y), cz = Math.floor(p.z);
  for (let r = 0; r <= radius; r++) {
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
      const x = cx + dx, y = cy + dy, z = cz + dz;
      if (!isBarrier(x, y, z)) continue;
      const run = (ax) => {
        const step = (s) => {
          let n = 0;
          while (n < 13) {
            const q = { x, y, z };
            q[ax] += s * (n + 1);
            if (!isBarrier(q.x, q.y, q.z)) break;
            n++;
          }
          return n;
        };
        return { lo: step(-1), hi: step(1) };
      };
      const rx = run("x"), ry = run("y"), rz = run("z");
      if (rx.lo + rx.hi + 1 !== SIZE.x || ry.lo + ry.hi + 1 !== SIZE.y || rz.lo + rz.hi + 1 !== SIZE.z) continue;
      const min = { x: x - rx.lo, y: y - ry.lo, z: z - rz.lo };
      if (verify(min) === "box") return min;
    }
  }
  return null;
}

// the crystal's box: scanner point + offset, checked against the barriers; a barrier search around `hint` (or the
// estimate) when the check fails. { box, why }; box.from is "barriers" once checked, "estimate" while unloaded
function findBox(name, opts = {}) {
  const spec = BOXES[name];
  if (!spec) return { box: null, why: `no box known for ${name}` };
  // opts.anchors: points from the module's own finder (the robot's feet block...) that the scanner offset applies to
  const cands = [];
  const add = (p, what) => cands.push({ min: { x: Math.floor(p.x) + spec.offset.x, y: Math.floor(p.y) + spec.offset.y, z: Math.floor(p.z) + spec.offset.z }, what });
  if (opts.min) cands.push({ min: opts.min, what: opts.what || "given anchor" });
  else {
    for (const a of opts.anchors || []) add(a, a.what || "module anchor");
    let list = [];
    try { list = skyblock.chStructures() || []; } catch (e) { /* off thread or none */ }
    for (const s of list) if (spec.match.test(String(s.name))) add(s, `scanner "${s.name}" (${s.x}, ${s.y}, ${s.z})`);
  }
  const ref = opts.hint || player.pos();
  cands.sort((a, b) => Math.hypot(a.min.x - ref.x, a.min.z - ref.z) - Math.hypot(b.min.x - ref.x, b.min.z - ref.z));
  let estimate = null;
  for (const c of cands) {
    const v = verify(c.min);
    if (v === "box") return { box: boxAt(c.min, "barriers"), why: `${c.what}, barriers check out` };
    if (v === "unloaded" && !estimate) estimate = c;
    if (v === "no") {
      const found = searchNear(boxAt(c.min).centre, 9);
      if (found) return { box: boxAt(found, "barriers"), why: `${c.what} was off by (${found.x - c.min.x}, ${found.y - c.min.y}, ${found.z - c.min.z}), found by barriers` };
    }
  }
  if (opts.hint) {
    const found = searchNear(opts.hint, opts.hintRadius || 12);
    if (found) return { box: boxAt(found, "barriers"), why: "found by barriers near the module's own finder" };
  }
  if (estimate) return { box: boxAt(estimate.min, "estimate"), why: `${estimate.what}, not loaded yet` };
  return { box: null, why: cands.length ? `no barrier box at ${cands.map((c) => c.what).join(" / ")}` : `structure scanner has no ${spec.match}` };
}

// the crystal shows as blocks inside the box (lime glass for jade...); a hidden one leaves the box solid barrier
function shown(box) {
  const x = Math.floor(box.centre.x), z = Math.floor(box.centre.z);
  for (let y = box.min.y + 1; y < box.max.y; y++) {
    const id = world.blockAt(x, y, z);
    if (unloadedId(id)) return null;
    if (id !== "minecraft:barrier") return true;
  }
  return false;
}

// first solid block on the line from the eye to the aim point (just inside its barrier) has to be one of the box's
// barriers, sampled like the jungle's lines (raytraceFrom called a line through a gold block clear)
function clearTo(box, eye, aim) {
  const dx = aim.x - eye.x, dy = aim.y - eye.y, dz = aim.z - eye.z;
  const len = Math.hypot(dx, dy, dz);
  const steps = Math.ceil(len / 0.1);
  let last = null;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = Math.floor(eye.x + dx * t), y = Math.floor(eye.y + dy * t), z = Math.floor(eye.z + dz * t);
    const k = `${x},${y},${z}`;
    if (k === last) continue;
    last = k;
    if (!solid(x, y, z)) continue;
    return inBox(box, x, y, z) && isBarrier(x, y, z);
  }
  return false;
}

// the barrier to click from an eye position: the box face nearest the eye, cells around the nearest point first,
// skipping looks steeper than MAX_PITCH, past REACH, or with something in the way. null when none works.
// opts.look { yaw, pitch }: the point needing the least turn from it instead, on any face in sight
function aimFrom(box, eye, opts = {}) {
  const lo = box.min, hi = { x: box.max.x + 1, y: box.max.y + 1, z: box.max.z + 1 };
  const inside = eye.x > lo.x && eye.x < hi.x && eye.y > lo.y && eye.y < hi.y && eye.z > lo.z && eye.z < hi.z;
  if (inside) return null;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const near = { x: clamp(eye.x, lo.x, hi.x), y: clamp(eye.y, lo.y, hi.y), z: clamp(eye.z, lo.z, hi.z) };
  // the face the eye is furthest outside of
  const out = [
    { ax: "x", n: -1, d: lo.x - eye.x }, { ax: "x", n: 1, d: eye.x - hi.x },
    { ax: "y", n: -1, d: lo.y - eye.y }, { ax: "y", n: 1, d: eye.y - hi.y },
    { ax: "z", n: -1, d: lo.z - eye.z }, { ax: "z", n: 1, d: eye.z - hi.z },
  ].filter((f) => f.d >= 0).sort((a, b) => b.d - a.d);
  const jitter = opts.jitter === undefined ? AIM_JITTER : opts.jitter;
  const reach = opts.reach || (opts.look ? CLAIM_REACH : REACH);
  const found = [];
  for (const face of out) {
    const plane = face.n > 0 ? box.max[face.ax] : box.min[face.ax];
    const axes = ["x", "y", "z"].filter((a) => a !== face.ax);
    const base = {};
    for (const a of axes) base[a] = clamp(Math.floor(near[a] - (near[a] === hi[a] ? 1e-6 : 0)), box.min[a], box.max[a]);
    const w = opts.window || FACE_WINDOW + (face.ax === "y" ? 2 : 0);
    for (let i = -w; i <= w; i++) for (let j = -w; j <= w; j++) {
      const cell = { [face.ax]: plane };
      cell[axes[0]] = base[axes[0]] + i;
      cell[axes[1]] = base[axes[1]] + j;
      if (!inBox(box, cell.x, cell.y, cell.z) || !isBarrier(cell.x, cell.y, cell.z)) continue;
      // a hair inside the barrier, so the look can't end on the air in front of the face
      for (let n = opts.look ? TURN_SAMPLES : 1; n > 0; n--) {
        const aim = { x: cell.x + 0.5, y: cell.y + 0.5, z: cell.z + 0.5 };
        aim[face.ax] = face.n > 0 ? plane + 1 - AIM_INSET : plane + AIM_INSET;
        for (const a of axes) aim[a] += rand(-jitter, jitter);
        const dist = Math.hypot(aim.x - eye.x, aim.y - eye.y, aim.z - eye.z);
        if (dist > reach) continue;
        const pitch = -Math.atan2(aim.y - eye.y, Math.hypot(aim.x - eye.x, aim.z - eye.z)) * 180 / Math.PI;
        if (Math.abs(pitch) > MAX_PITCH) continue;
        const hit = { cell, aim, dist, pitch, face: `${face.n > 0 ? "+" : "-"}${face.ax}` };
        if (opts.look) {
          const yaw = Math.atan2(-(aim.x - eye.x), aim.z - eye.z) * 180 / Math.PI;
          hit.turn = Math.hypot(((yaw - opts.look.yaw) % 360 + 540) % 360 - 180, pitch - opts.look.pitch);
        }
        found.push(hit);
      }
    }
    if (found.length && !opts.look) break;
  }
  if (opts.look) {
    found.sort((a, b) => a.turn - b.turn);
    const good = [];
    for (const f of found) {
      if (good.length && f.turn > good[0].turn + TURN_NEAR_DEG) break;
      if (clearTo(box, eye, f.aim)) good.push(f);
    }
    return good.length ? good[Math.floor(Math.random() * good.length)] : null;
  }
  found.sort((a, b) => a.dist - b.dist);
  for (const f of found.slice(0, 6)) if (clearTo(box, eye, f.aim)) return f;
  return null;
}

const boxDist = (box, p) => Math.hypot(
  Math.max(box.min.x - p.x, 0, p.x - box.max.x - 1),
  Math.max(box.min.y - p.y, 0, p.y - box.max.y - 1),
  Math.max(box.min.z - p.z, 0, p.z - box.max.z - 1),
);

// stand spots in reach of the box, cheapest first: { feet, support, jump, roof, aim, cost }. opts.roof adds the roof
// (an etherwarp landing); opts.from prices them (default: where you are). an unloaded box gives estimate spots only
function planSpots(box, opts = {}) {
  const from = opts.from || player.pos();
  const t0 = Date.now();
  const spots = [];
  if (box.from === "estimate") return { spots: estimateSpots(box, from, opts), ms: Date.now() - t0, estimate: true };
  // a roof spot is an etherwarp landing, so its height costs nothing; aims near the edge of reach cost extra, a
  // jittered aim from there can fall out of it. ground spots get their real walk priced below
  const extra = (jump, aim) => (jump ? JUMP_COST : 0) + Math.max(0, aim.dist - COMFY_REACH) * 3;
  const price = (feet, jump, aim, roof) => Math.hypot(feet.x - from.x, feet.z - from.z)
    + (roof && opts.preferRoof ? -opts.preferRoof : Math.abs(feet.y - from.y)) + extra(jump, aim);
  const others = otherPlayers(AROUND + SIZE.x);
  const consider = (x, y, z, roof) => {
    const feet = { x: x + 0.5, y, z: z + 0.5 };
    if (standingOn(feet, others)) return;
    const eye = { x: feet.x, y: y + EYE, z: feet.z }, peak = { x: feet.x, y: y + EYE + JUMP_RISE, z: feet.z };
    // every aim is on the box, so a cell out of reach of it standing and jumping can't have one
    if (boxDist(box, eye) > REACH && boxDist(box, peak) > REACH) return;
    if (solid(x, y, z) || solid(x, y + 1, z)) return;
    if (!roof && !solid(x, y - 1, z)) return;
    let aim = aimFrom(box, eye, { jitter: 0 });
    let jump = false;
    if (!aim && !solid(x, y + 2, z)) {
      aim = aimFrom(box, peak, { jitter: 0 });
      jump = !!aim;
    }
    if (!aim) return;
    spots.push({ feet, support: { x, y: y - 1, z }, jump, roof, aim, cost: price(feet, jump, aim, roof), extra: extra(jump, aim) });
  };
  memo = new Map();
  try {
    for (let x = box.min.x - AROUND; x <= box.max.x + AROUND; x++)
      for (let z = box.min.z - AROUND; z <= box.max.z + AROUND; z++) {
        const over = x >= box.min.x && x <= box.max.x && z >= box.min.z && z <= box.max.z;
        if (over) {
          if (opts.roof) consider(x, box.max.y + 1, z, true);
          for (let y = box.min.y - BELOW; y < box.min.y - 1; y++) consider(x, y, z, false);
          continue;
        }
        for (let y = box.min.y - BELOW; y <= box.max.y + 1; y++) consider(x, y, z, false);
      }
  } finally {
    memo = null;
  }
  spots.sort((a, b) => a.cost - b.cost);
  // the straight line picked a lower floor beside the precursor slab over the slab in front (2026-10-22): the
  // closest ground spots are priced by nav's real walk instead, the shortest walk into reach wins
  const ground = spots.filter((s) => !s.roof).slice(0, PRICE_TOP);
  const plan = { spots, ms: 0, estimate: false, priced: 0, ground, from };
  // "async": priced later by priceAsync, off the game thread (sync nav.distances waits on polinex's planner while a
  // background query holds it: goblin 11-02 froze up to 1.2s as the den loaded in)
  if (ground.length && opts.walkPrice !== false && opts.walkPrice !== "async") {
    let costs = null;
    try {
      costs = nav.distances(supportOf(from), ground.map((s) => s.support), PRICE_CAP);
    } catch (e) { /* no pricing: keep the straight line */ }
    if (costs) applyPrices(plan, costs);
  }
  plan.ms = Date.now() - t0;
  return plan;
}

const supportOf = (p) => ({ x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) });

function applyPrices(plan, costs) {
  const spots = plan.spots;
  plan.ground.forEach((s, i) => {
    s.walk = costs[i];
    s.cost = costs[i] >= 0 ? costs[i] / WALK_COST_PER_BLOCK + s.extra : Infinity;
  });
  plan.priced = plan.ground.filter((s) => s.walk >= 0).length;
  // unpriced ground spots go behind every priced one; unreachable ones are dropped
  for (const s of spots) if (!s.roof && s.walk === undefined && plan.priced) s.cost += PRICE_CAP;
  spots.splice(0, spots.length, ...spots.filter((s) => s.cost !== Infinity));
  spots.sort((a, b) => a.cost - b.cost);
}

// planSpots with its walk prices coming off the game thread: poll .done, then read .plan (spots best first)
function planSpotsLater(box, opts, job) {
  const plan = planSpots(box, { ...opts, walkPrice: "async" });
  const out = { plan, done: false, status: null };
  priceAsync(plan, { owner: job.owner, log: job.log, onDone: (_, status) => Object.assign(out, { done: true, status }) });
  return out;
}

// prices a plan made with walkPrice "async" through the shared query queue; onDone(plan) once its spots are re-sorted
// (or left on the straight line when nav had no answer). job: { owner, log, onDone }
function priceAsync(plan, job) {
  if (!plan.ground || !plan.ground.length || plan.estimate) {
    job.onDone(plan);
    return;
  }
  const pathq = require("./pathq");
  pathq.submit({
    owner: job.owner, kind: "spot-price", log: job.log, maxMs: PRICE_QUERY_MS, priority: 1,
    start: () => nav.distancesAsync(supportOf(plan.from), plan.ground.map((s) => s.support), PRICE_CAP),
    onDone: (status, q) => {
      const costs = status === "found" && q ? q.costs() : null;
      if (costs) applyPrices(plan, Array.from(costs));
      job.onDone(plan, status);
    },
  });
}

// before the box loads: a roof block on the side you're coming from (a warp target), or the ground in front of the
// nearest face at the box's floor; replaced by planSpots once it loads
function estimateSpots(box, from, opts) {
  const c = box.centre;
  const dx = from.x - c.x, dz = from.z - c.z;
  const alongX = Math.abs(dx) >= Math.abs(dz);
  const out = [];
  if (opts.roof) {
    const x = alongX ? (dx > 0 ? box.max.x - 1 : box.min.x + 1) : Math.floor(c.x);
    const z = alongX ? Math.floor(c.z) : (dz > 0 ? box.max.z - 1 : box.min.z + 1);
    out.push({ feet: { x: x + 0.5, y: box.max.y + 1, z: z + 0.5 }, support: { x, y: box.max.y, z }, jump: false, roof: true, aim: null, cost: 0, estimate: true });
  }
  const x = alongX ? (dx > 0 ? box.max.x + 2 : box.min.x - 2) : Math.floor(c.x);
  const z = alongX ? Math.floor(c.z) : (dz > 0 ? box.max.z + 2 : box.min.z - 2);
  out.push({ feet: { x: x + 0.5, y: box.min.y, z: z + 0.5 }, support: { x, y: box.min.y - 1, z }, jump: false, roof: false, aim: null, cost: 1, estimate: true });
  return out;
}

// only use a settled stop on this floor when deciding whether a barrier will be in reach
function coastStop() {
  const p = player.pos();
  const stop = player.predictStop();
  return stop && Math.abs(stop.y - p.y) < 0.2 && solid(Math.floor(stop.x), Math.floor(p.y - 0.2), Math.floor(stop.z)) ? stop : null;
}

// can you click the box from where you stand right now (standing, or at a jump's peak). opts.reach tightens it:
// a walk stops early only well inside reach. opts.coasting judges it from where letting go now would stop you
// (a stop at 0.76 short of the precursor spot coasted on and dropped off its ledge)
function reachNow(box, opts = {}) {
  let eye = world.eyePos();
  if (opts.coasting) {
    const stop = coastStop();
    if (!stop) return null;
    const p = player.pos();
    eye = { x: eye.x + stop.x - p.x, y: eye.y, z: eye.z + stop.z - p.z };
  }
  const stand = aimFrom(box, eye, { jitter: 0, reach: opts.reach });
  if (stand) return { jump: false, aim: stand };
  if (!player.onGround() || solid(Math.floor(player.x()), Math.floor(player.y()) + 2, Math.floor(player.z()))) return null;
  const peak = aimFrom(box, { x: eye.x, y: eye.y + JUMP_RISE, z: eye.z }, { jitter: 0, reach: opts.reach });
  return peak ? { jump: true, aim: peak } : null;
}

const describeBox = (b) => `box ${b.min.x} ${b.min.y} ${b.min.z}..${b.max.x} ${b.max.y} ${b.max.z} (${b.from})`;
const describeSpot = (s) => `${fmt(s.feet)}${s.roof ? " on the roof" : ""}${s.jump ? " jump" : ""}${s.estimate ? " (estimate)" : ""}`
  + (s.aim ? ` -> ${s.aim.cell.x} ${s.aim.cell.y} ${s.aim.cell.z} ${s.aim.face} ${s.aim.dist.toFixed(2)} out` : "");

// one claim click: face a barrier picked from where you stand (re-picked if the crosshair isn't on the box), jump
// first when only the jump's peak reaches, click only with the crosshair on one of the box's barriers.
// tick() -> null while working, { clicked: true, block, jump } once the click went out, { clicked: false, why }
// eye to the nearest point of a block
const blockOut = (b) => {
  const e = world.eyePos();
  const gap = (v, lo) => Math.max(lo - v, 0, v - lo - 1);
  return Math.hypot(gap(e.x, b.x), gap(e.y, b.y), gap(e.z, b.z));
};
const lookNow = () => ({ yaw: player.yaw(), pitch: player.pitch() });

let stepOff = null;
function steps() {
  if (!stepOff) stepOff = require("./walker").stepOff;
  return stepOff;
}

function createClaimClick({ log, box, react = () => rand(0, 60) }) {
  let pick = null, clicks = 0, readyAt = 0, lookAt = 0, startedAt = 0, reaimAt = 0, jumpAt = 0, jumpTicks = 0, jumpFromY = 0, jumps = 0;
  let crowd = null, moves = 0;
  // someone standing in us with the crosshair off the box: wait, then walk to a free spot; null when nobody is, else
  // the tick's answer (null while it works, or { clicked: false, why } when there's nowhere to go)
  function crowded() {
    const me = player.pos();
    if (crowd && crowd.stepper) {
      const res = crowd.stepper.tick();
      if (res === "moving") return null;
      log("CROWD", `${res === "there" ? "on" : "stopped short of"} the free spot at ${fmt(me)}, same look`);
      crowd = null;
      startedAt = lookAt = Date.now();
      return null;
    }
    if (crowd && crowd.walking) {
      const arrived = Math.hypot(me.x - crowd.to.x, me.z - crowd.to.z) <= 0.4 && player.onGround();
      if (!arrived && (typeof nav.finished !== "function" || !nav.finished()) && Date.now() - crowd.walkAt < CROWD_WALK_MS) return null;
      nav.stop();
      player.resetWASD();
      log("CROWD", `${arrived ? "on" : "stopped short of"} the free spot at ${fmt(me)}, aiming again`);
      crowd = null;
      pick = null;
      startedAt = Date.now();
      return null;
    }
    const around = otherPlayers(5), look = lookNow();
    const on = standingOn(me, around) || steps().playerInLine(world.eyePos(), steps().lookDir(look.yaw, look.pitch), around);
    if (!on) {
      if (crowd) log("CROWD", "nobody on our spot any more, staying");
      crowd = null;
      return undefined;
    }
    if (!crowd) {
      crowd = { since: Date.now(), wait: CROWD_WAIT_MS[0] + Math.random() * (CROWD_WAIT_MS[1] - CROWD_WAIT_MS[0]) };
      log("CROWD", `${on.name} is ${Math.hypot(on.x - me.x, on.z - me.z).toFixed(2)} from us at ${fmt(on)}, in the crosshair's way: moving off in ${(crowd.wait / 1000).toFixed(1)}s unless they do`);
    }
    if (Date.now() - crowd.since < crowd.wait) return null;
    if (moves >= CROWD_MOVES) return { clicked: false, why: `${on.name} keeps standing on our claim spot (moved off ${moves}x)` };
    // moved on the keys with the look as it is; a walk that turns us only when there's no such spot
    const to = rotation.generalIsDone() ? steps().clearStep(around, (b) => inBox(box, b.x, b.y, b.z) && isBarrier(b.x, b.y, b.z), look) : null;
    if (to) {
      moves++;
      crowd.stepper = steps().createStepper();
      crowd.stepper.start(to);
      log("CROWD", `stepping off ${on.name}, look unchanged: ${fmt(me)} -> ${fmt(to)}`);
      return null;
    }
    const plan = planSpots(box, { from: me, walkPrice: false });
    const free = plan.spots.find((sp) => !sp.roof && !sp.jump && Math.hypot(sp.feet.x - on.x, sp.feet.z - on.z) >= CROWD_CLEAR && Math.hypot(sp.feet.x - me.x, sp.feet.z - me.z) <= CROWD_STEP_MAX && Math.abs(sp.feet.y - me.y) <= 1);
    if (!free) return { clicked: false, why: `${on.name} is on our claim spot and no free one within ${CROWD_STEP_MAX}` };
    moves++;
    rotation.generalStopRotation();
    if (!nav.walkTo(free.feet, { arrivalRange: 0.4 })) return { clicked: false, why: `${on.name} is on our claim spot and the walk to ${fmt(free.feet)} wouldn't start` };
    Object.assign(crowd, { walking: true, to: free.feet, walkAt: Date.now() });
    log("CROWD", `moving off ${on.name}: ${fmt(me)} -> ${fmt(free.feet)}`);
    return null;
  }
  const onBox = () => {
    const b = player.mouseOverBlock();
    return b && inBox(box, b.x, b.y, b.z) && isBarrier(b.x, b.y, b.z) ? b : null;
  };
  // on the box and near enough for the server; when nothing nearer is in reach the finished aim has to do
  const near = () => {
    const b = onBox();
    return b && blockOut(b) <= CLICK_OUT ? b : null;
  };
  function choose() {
    readyAt = 0;
    pick = reachNow(box);
    if (!pick) return false;
    if (!pick.jump && !clicks && near()) {
      log("CLAIM", "crosshair already on the box, no second aim");
      return true;
    }
    // the jitter goes on now, once per aim
    const eye = world.eyePos();
    const peak = { x: eye.x, y: eye.y + JUMP_RISE, z: eye.z };
    const again = pick.jump ? aimFrom(box, peak) : (!clicks && aimFrom(box, eye, { look: lookNow() })) || aimFrom(box, eye);
    if (again) pick.aim = again;
    const a = pick.aim;
    // a jump claim never turns mid-air (user), so the look is set now for the line from the peak's eye
    if (pick.jump) {
      const dx = a.aim.x - peak.x, dy = a.aim.y - peak.y, dz = a.aim.z - peak.z;
      rotation.generalRotateToYawPitch(Math.atan2(-dx, dz) * 180 / Math.PI, -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI);
    } else rotation.generalRotateToVec(a.aim.x, a.aim.y, a.aim.z);
    lookAt = Date.now();
    log("CLAIM", `aiming at ${a.cell.x} ${a.cell.y} ${a.cell.z} (${a.face} face, ${a.dist.toFixed(2)} out, pitch ${a.pitch.toFixed(1)}${a.turn === undefined ? "" : `, ${a.turn.toFixed(0)} deg turn`})${pick.jump ? ", clicking at the jump's peak" : ""}`);
    return true;
  }
  return {
    reset() { if (crowd && crowd.stepper) crowd.stepper.stop(); pick = null; readyAt = 0; lookAt = 0; startedAt = 0; jumpAt = 0; jumps = 0; crowd = null; },
    tick() {
      if (!startedAt) startedAt = Date.now();
      if (crowd && crowd.stepper && near()) {
        crowd.stepper.stop();
        crowd = null;
      }
      if (crowd || (pick && !onBox() && (rotation.generalIsDone() || standingOn(player.pos(), otherPlayers(4))))) {
        const c = crowded();
        if (c !== undefined) return c;
      }
      if (!pick && !choose()) return { clicked: false, why: `no barrier of the crystal box in reach from ${fmt(player.pos())}` };
      if (!pick.jump) {
        // the crosshair reaching any of the box is enough, the turn needn't finish
        const settled = Date.now() - lookAt >= LOOK_SETTLE_MS && (rotation.generalIsDone() || Date.now() - lookAt >= LOOK_TIMEOUT_MS);
        const b = near() || (settled ? onBox() : null);
        if (!b) {
          if (Date.now() - lookAt < LOOK_SETTLE_MS || (!rotation.generalIsDone() && Date.now() - lookAt < LOOK_TIMEOUT_MS)) return null;
          if (Date.now() - startedAt > LOOK_TIMEOUT_MS * 2) return { clicked: false, why: "crosshair never landed on the crystal box" };
          if (Date.now() - reaimAt > REAIM_MS) { reaimAt = Date.now(); pick = null; }
          return null;
        }
        // react: how long the crosshair rests on it first
        if (!readyAt) readyAt = Date.now() + react();
        if (Date.now() < readyAt) return null;
        if (!player.leftClick()) return null;
        rotation.generalStopRotation();
        // no reply to this one: the next goes for the nearest point
        clicks++;
        return { clicked: true, block: b, jump: false };
      }
      // jump claim: face it standing, then click on the first tick the jump stops rising (goblin's claim)
      if (!jumpAt) {
        if (Date.now() - lookAt < LOOK_SETTLE_MS || (!rotation.generalIsDone() && Date.now() - lookAt < LOOK_TIMEOUT_MS)) return null;
        if (!player.onGround()) return null;
        if (jumps >= 3) return { clicked: false, why: "3 jumps without the crosshair on the crystal box" };
        jumps++;
        jumpAt = Date.now();
        jumpTicks = 0;
        jumpFromY = player.y();
        // a real key press: player.jump() moved feet +1.02 in one tick and back, which the server set back
        player.setKey("jump", true);
        return null;
      }
      if (player.isKeyDown("jump") && (!player.onGround() || ++jumpTicks >= JUMP_KEY_MAX_TICKS)) player.setKey("jump", false);
      const rise = player.y() - jumpFromY;
      const atPeak = rise >= JUMP_PEAK_MIN_RISE && player.motionY() <= 0;
      if (!atPeak && Date.now() - jumpAt < JUMP_PEAK_MAX_MS) return null;
      jumpAt = 0;
      player.setKey("jump", false);
      const b = onBox();
      if (!b) {
        log("CLAIM", `jump peak rise=${rise.toFixed(2)} with the crosshair off the box, jumping again`);
        return null;
      }
      if (!player.leftClick()) return null;
      return { clicked: true, block: b, jump: true, rise };
    },
  };
}

module.exports = { BOXES, SIZE, REACH, STOP_REACH, findBox, boxAt, verify, shown, aimFrom, lookNow, blockOut, CLICK_OUT, planSpots, planSpotsLater, priceAsync, reachNow, inBox, createClaimClick, describeBox, describeSpot };
