// sprint jumps on the temple's straights. the temple holds us to a vanilla sprint (5.6 b/s, 11-24 trace), jumps in a row
// do ~6.9; polinex's follower keeps steering, this only presses jump. outside, at 500+ speed, a jump is slower: run.js gates it

const REACH = 4.6;
// walk left past the take-off: never a jump onto the walk's end
const LEFT_MIN = 6;
// short hops up a stair are no faster than walking it
const FAR_MIN = 2.6;
// under a low roof: 3 ticks of it are still quicker than 3 of sprinting
const FAR_BUMP = 1;
const RISE_MAX = 0.5;
// a 3.75 fall off the top: 1 point in vanilla like any fall over 3 (11-24: 13 down took 5 of 40)
const DROP_MAX = 2.5;
// the walk's own height where we land: nodes are sparse on stairs
const WALK_DY = 1.5;
// the floor this far past the landing has to be there, for the slide
const SLIDE = 0.8;
const SLIDE_DROP = 1.6;
const BODY = 1.8;
const BOOST = 0.2;
const GROUND_STEP = 0.1274;
const AIR_STEP = 0.0255;
// the walk ahead may bend this far off our heading: the air can't be steered round a corner
const BEND = 0.8;
const ON_WALK = 1;
// and land this near it: the follower walks on straight from where we land (12:16-14:01: 1 off, over a hole's corner, 5x)
const LAND_ON = 0.7;
// past this off it, only with floor straight on from the landing: 0.4 alone refused 11-63 ticks a trip (11-24 14:29-14:41)
const LAND_CLOSE = 0.4;
const RUN_ON = 2.5;
const RUN_ON_STEP = 0.5;
const YAW_OFF = 15;
// blocks a tick, sprinting at the temple's speed; after a landing a bit over
const PACE_MIN = 0.22;
const PACE_MAX = 0.34;
const PACE_CHAIN = 0.4;
// a take-off tick with the boost: 0.48, 0.6 in a row
const PACE_AIR = 0.75;
const HALF = 0.3;
const PRESS_TICKS = 4;
const MISSES = 2;
const CLAIM_MS = 100;
const CLAIM_PRIORITY = 50;
// the key for the next jump goes down this close above the floor
const CHAIN_HEIGHT = 0.8;
const CATCH = /water|lava|cobweb|vine|ladder|powder_snow/;

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const fmt = (p) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;

// does the walk go straight on along (ux, uz) from p for reach, with LEFT_MIN of it left: its height there, or null
function straight(nodes, p, u, reach = REACH) {
  let at = null;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
    const k = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2)) : 0;
    const q = { x: a.x + dx * k, y: a.y + (b.y - a.y) * k, z: a.z + dz * k };
    const off = Math.hypot(q.x - p.x, q.z - p.z) + Math.abs(q.y - p.y);
    if (!at || off < at.off) at = { i, q, off };
  }
  if (!at || flat(at.q, p) > ON_WALK) return null;
  let left = 0, from = at.q, y = null;
  for (let i = at.i; i < nodes.length; i++) {
    const to = nodes[i], len = flat(from, to);
    // each stretch is straight, so its end (or where reach cuts it) is its furthest off our heading
    if (left < reach) {
      const k = len ? Math.min(1, (reach - left) / len) : 0;
      const x = from.x + (to.x - from.x) * k - at.q.x, z = from.z + (to.z - from.z) * k - at.q.z;
      if (Math.abs(x * u.z - z * u.x) > BEND || x * u.x + z * u.z < 0) return null;
      y = from.y + (to.y - from.y) * k;
    }
    left += len;
    if (left >= LEFT_MIN && left >= reach) return y;
    from = to;
  }
  return null;
}

function offWalk(nodes, p) {
  let best = Infinity;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], dx = nodes[i].x - a.x, dz = nodes[i].z - a.z, len2 = dx * dx + dz * dz;
    const k = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(a.x + dx * k - p.x, a.z + dz * k - p.z));
  }
  return best;
}

// the jump flown tick by tick through the blocks' own heights (slabs, stairs): where it lands, null when anything is hit
function fly(p, u, v0, cell, topIn) {
  let bumped = false;
  let x = p.x, y = p.y, z = p.z, v = v0 + GROUND_STEP + BOOST, vy = 0.42;
  const spans = (cx, cz, lo, hi, each) => {
    for (let bx = Math.floor(cx - HALF); bx <= Math.floor(cx + HALF); bx++) {
      for (let bz = Math.floor(cz - HALF); bz <= Math.floor(cz + HALF); bz++) {
        for (let by = Math.floor(lo); by <= Math.floor(hi); by++) {
          const c = cell(bx, by, bz);
          if (c < 0) return false;
          if (c === 0) continue;
          const top = by + topIn(c, cx - HALF - bx, cx + HALF - bx, cz - HALF - bz, cz + HALF - bz);
          if (top > by && each(by, top) === false) return false;
        }
      }
    }
    return true;
  };
  for (let t = 1; t <= 20; t++) {
    const was = y, rising = vy > 0;
    let roof = null;
    x += u.x * v;
    z += u.z * v;
    y += vy;
    let floor = null;
    // a fence's top is in the block above its own
    const ok = spans(x, z, y - 0.5, y + BODY, (by, top) => {
      if (by >= Math.max(was, y) + BODY || top <= y) return;
      // a low roof only cuts the jump short: the head stops under it
      if (rising && by >= was + BODY - 1e-6) roof = roof === null ? by : Math.min(roof, by);
      else if (!rising && top <= was + 1e-6) floor = floor === null ? top : Math.max(floor, top);
      else return false;
    });
    if (!ok) return null;
    if (roof !== null) {
      y = roof - BODY;
      vy = 0;
      bumped = true;
    }
    if (floor !== null) {
      const land = { x, y: floor, z };
      const rest = { x: x + u.x * SLIDE, z: z + u.z * SLIDE };
      let held = false, blocked = false;
      const read = spans(rest.x, rest.z, floor - SLIDE_DROP, floor + BODY, (by, top) => {
        if (top > floor + 0.6 && by < floor + BODY) blocked = true;
        else if (top >= floor - SLIDE_DROP) held = true;
      });
      return read && held && !blocked ? { ...land, ticks: t, far: flat(p, land), rise: floor - p.y, bumped } : null;
    }
    if (y < p.y - DROP_MAX - 1) return null;
    v = v * (t === 1 ? 0.546 : 0.91) + AIR_STEP;
    vy = (vy - 0.08) * 0.98;
  }
  return null;
}

module.exports = function createStrides(log, topIn) {
  let cells = new Map(), why = {};
  let last = null, down = false, pressed = 0, misses = 0, claim = false, off = false, said = false;
  let jump = null, plan = null, airborne = false, count = 0, dist = 0, ticks = 0;

  // the block's code, -1 when it's unloaded or would catch us (a vine, a ladder, a liquid)
  function cell(x, y, z) {
    const k = `${x},${y},${z}`;
    let c = cells.get(k);
    if (c !== undefined) return c;
    c = world.code({ x, y, z });
    if (c < 0) return -1;
    if (scan.isPassable(c) && CATCH.test(world.blockAt(x, y, z))) c = -1;
    if (cells.size > 4000) cells = new Map();
    cells.set(k, c);
    return c;
  }

  // a floor under the whole body at each step straight on from the landing
  function runsOn(l, u) {
    for (let s = RUN_ON_STEP; s <= RUN_ON; s += RUN_ON_STEP) {
      const x = l.x + u.x * s, z = l.z + u.z * s;
      for (const dx of [-HALF, HALF]) {
        for (const dz of [-HALF, HALF]) {
          const bx = Math.floor(x + dx), bz = Math.floor(z + dz);
          let held = false;
          for (let by = Math.floor(l.y) + 1; by >= Math.floor(l.y - SLIDE_DROP) - 1 && !held; by--) held = cell(bx, by, bz) > 0 && !scan.isPassable(cell(bx, by, bz));
          if (!held) return false;
        }
      }
    }
    return true;
  }

  // the jump from feet along u: its landing, when it stays on the walk and is worth it
  function landing(nodes, feet, u, v0) {
    const no = (k) => {
      why[k] = (why[k] || 0) + 1;
      return null;
    };
    const ry = (player.yaw() * Math.PI) / 180;
    if (-Math.sin(ry) * u.x + Math.cos(ry) * u.z < Math.cos((YAW_OFF * Math.PI) / 180)) return no("turning");
    if (straight(nodes, feet, u, FAR_BUMP) === null) return no("bend");
    const l = fly(feet, u, v0, cell, topIn);
    if (!l) return no("blocked");
    if (l.far < (l.bumped ? FAR_BUMP : FAR_MIN) || l.rise > RISE_MAX) return no("climb");
    if (l.rise < -DROP_MAX) return no("drop");
    const y = straight(nodes, feet, u, l.far + 0.3);
    const off = offWalk(nodes, l);
    if (off > LAND_ON || (off > LAND_CLOSE && !runsOn(l, u))) return no("lands off");
    return y === null ? no("bend") : Math.abs(y - l.y) > WALK_DY ? no("off walk") : l;
  }

  function key(on) {
    if (on && claim) player.setKey("jump", true, { priority: priority.override(CLAIM_PRIORITY), duration: CLAIM_MS });
    else if (on || down) player.setKey("jump", on);
    if (!on && down && claim) priority.release("movement");
    if (!on) pressed = 0;
    down = on;
  }

  function land(p) {
    count++;
    dist += flat(jump.from, p);
    ticks += jump.ticks;
    jump = null;
  }

  function missed() {
    const read = player.isKeyDown("jump");
    key(false);
    misses++;
    if (misses < MISSES) return;
    misses = 0;
    if (!claim) {
      claim = true;
      log("STRIDE", `jump pressed and never left the ground (key read ${read ? "down" : "up"}): claiming movement for the press from here`);
    } else {
      off = true;
      log("STRIDE", `jump still does nothing with movement claimed (key read ${read ? "down" : "up"}): no jumps until a reload`);
    }
  }

  return {
    // nodes: the walk under way, null when there's none to jump along (or a grapple hop is lined up)
    tick(nodes, p) {
      const was = last;
      last = { x: p.x, y: p.y, z: p.z };
      if (off) return;
      const ground = player.onGround();
      // a step down or a jump just landed keeps its air speed for the take-off tick
      const landed = ground && airborne;
      airborne = !ground;
      if (jump) {
        jump.ticks++;
        if (ground) land(p);
        else if (p.y < jump.floor - 0.5 || jump.ticks > 20) jump = null;
      }
      if (!nodes && was && ground) why["hop or no walk"] = (why["hop or no walk"] || 0) + 1;
      if (!nodes || !was) return key(false);
      const step = flat(was, p);
      if (step < PACE_MIN || step > PACE_AIR) return key(false);
      const u = { x: (p.x - was.x) / step, z: (p.z - was.z) / step };
      if (!ground) {
        if (down && pressed) {
          pressed = 0;
          misses = 0;
          jump = { from: { ...was }, plan, floor: plan ? plan.y : was.y, ticks: 1 };
          if (!said) log("STRIDE", `first jump from ${fmt(was)}, ${claim ? "movement claimed" : "plain key"}`);
          said = true;
        }
        if (!jump) return key(false);
        // held through the landing, the next jump leaves on the very tick we touch down
        if (player.motionY() >= 0 || p.y - jump.floor > CHAIN_HEIGHT) return key(false);
        const rest = jump.plan ? Math.max(0, jump.plan.far - flat(jump.from, p)) : 0;
        plan = landing(nodes, { x: p.x + u.x * rest, y: jump.floor, z: p.z + u.z * rest }, u, step * 0.91);
        return key(plan !== null);
      }
      if (step > (down ? PACE_CHAIN : PACE_MAX) || !player.isKeyDown("forward") || !player.sprinting()) return key(false);
      plan = landing(nodes, p, u, step * (landed ? 0.91 : 0.546));
      if (!plan) return key(false);
      key(true);
      if (++pressed > PRESS_TICKS) missed();
    },

    stop() {
      key(false);
      if (count) log("STRIDE", `${count} jump(s), ${dist.toFixed(0)} blocks at ${((dist / ticks) * 20).toFixed(1)} b/s in the air (a sprint does 5.6)`);
      const said = Object.entries(why).sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} x${n}`);
      if (said.length) log("STRIDE", `ticks not jumped: ${said.join(", ")}`);
      why = {};
      cells = new Map();
      last = jump = null;
      count = dist = ticks = 0;
    },
  };
};
module.exports.straight = straight;
module.exports.fly = fly;
