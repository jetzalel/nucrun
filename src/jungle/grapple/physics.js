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

