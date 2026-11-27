// shared nuc run terrain memory (identical copy in each nuc run module that travels; edit every copy together).
// render distance 6 loads ~96 blocks, so a 200 block leg used to hop blind along a straight line for its first half.
// the hollows get recorded as we move (polinex saved world, in memory only), and a coarse walk search over what's
// been seen picks where the next leg should head. polinex's planners still plan every leg that runs

const RECORD_CHUNKS = 6;
const MIN_Y = 30;
const MAX_Y = 190;
// the search box: this far around start and goal flat, this far above and below (24 was mostly wasted searching)
const PAD = 24;
const PAD_Y = 12;
const MAX_EXPANDED = 120000;
// chunk columns copied out of the saved world are kept for the lobby (16x16x161 bytes each, ~16MB at the cap);
// one that still had unrecorded blocks is copied again after this long
const MAX_COLUMNS = 400;
const STALE_COLUMN_MS = 5000;
const HEIGHT = MAX_Y - MIN_Y + 1;
// weighted A*: a slightly worse path for far fewer blocks looked at
const GREED = 1.6;
// scripts run interpreted (~15 nodes a ms): 200 nodes between looks at the clock made a 6ms slice take 13
const CLOCK_EVERY = 16;
const GOAL_REACHED = 2;
const DROP_MAX = 3;
// a goal this far under the start: the search box goes down to the bottom and long drops count, so a way down through
// the cave under the nucleus into the magma fields can be found (11-04 snapshot: drops of 32-42 off its rim, ~4 hp)
const DEEP_BELOW = 15;
const DEEP_DROP_MAX = 45;
// once the usual search reaches the goal, the deep one gets this many times its blocks looked at to reach it too
const DEEP_SPARE = 2;
// a deep path cut short is only taken ending this close under the goal (11-05 goblin: ended 38 under, no way up)
const DEEP_END_BELOW = 12;

// memory every area's copy of the shared files sees (the bundle loads them once per area), kept for the script's life
const LOBBY = globalThis.__nucLobby || (globalThis.__nucLobby = {});
// shared by every module's copy in the bundle (one script context)
const G = LOBBY.terrain || (LOBBY.terrain = { saved: null, failed: "", logged: false, pass: null, solid: null, cols: new Map() });

function tables() {
  if (G.pass) return;
  const codes = scan.codes();
  G.pass = new Int8Array(256);
  G.solid = new Int8Array(256);
  for (const k of Object.keys(codes)) {
    const c = codes[k];
    if (c < 0 || c > 255) continue;
    G.pass[c] = scan.isPassable(c) ? 1 : 0;
    G.solid[c] = scan.isSolid(c) ? 1 : 0;
  }
}

// keeps the recording going; false (with why) when polinex can't record here
function keep(log) {
  if (G.failed) return false;
  G.usedAt = Date.now();
  try {
    if (!G.saved) {
      tables();
      G.saved = world.blank({ name: "nucrun_travel", minY: MIN_Y, maxY: MAX_Y, blocks: false });
    }
    if (!G.saved.recording()) G.saved.record(RECORD_CHUNKS, 2147483647);
    if (log && !G.logged) {
      G.logged = true;
      log("TERRAIN", `recording the hollows around us (${RECORD_CHUNKS} chunks, y ${MIN_Y}..${MAX_Y}) for route search`);
    }
    return true;
  } catch (e) {
    G.failed = String(e);
    if (log) log("WARN", `terrain recording unavailable (${G.failed}), legs past the loaded area use the straight-line scan`);
    return false;
  }
}

// what's recorded stays; the next keep() carries on from it
function pause(idleMs) {
  if (!G.saved || G.failed || Date.now() - (G.usedAt || 0) < idleMs) return false;
  try {
    if (!G.saved.recording()) return false;
    G.saved.stopRecording(false);
    return true;
  } catch (e) {
    return false;
  }
}

function clearLobby() {
  G.cols.clear();
  if (!G.saved) return;
  try {
    G.saved.stopRecording(false);
    G.saved.clear();
  } catch (e) {
    G.failed = String(e);
  }
}

function fillRows(c, cx, cz, lo, hi) {
  const rows = hi - lo + 1;
  const w = Array.from(G.saved.window(cx * 16, lo, cz * 16, 16, rows, 16));
  const yFirst = G.order === "yzx";
  const codes = c.codes;
  for (let y = 0; y < rows; y++) {
    for (let z = 0; z < 16; z++) {
      const src = (yFirst ? y * 16 + z : z * rows + y) * 16, dst = ((lo - MIN_Y + y) * 16 + z) * 16;
      for (let x = 0; x < 16; x++) {
        const v = w[src + x];
        codes[dst + x] = v;
        if (v < 0) c.unknown = true;
      }
    }
  }
  c.lo = Math.min(c.lo, lo);
  c.hi = Math.max(c.hi, hi);
}

function column(cx, cz, y0, y1) {
  const key = cx * 100000 + cz;
  let c = G.cols.get(key);
  if (c && c.unknown && Date.now() - c.at > STALE_COLUMN_MS) c = null;
  if (!c) c = { codes: new Int8Array(16 * 16 * HEIGHT).fill(-1), lo: Infinity, hi: -Infinity, unknown: false, at: Date.now() };
  const lo = Math.max(MIN_Y, y0), hi = Math.min(MAX_Y, y1);
  if (c.lo === Infinity) fillRows(c, cx, cz, lo, hi);
  else {
    if (lo < c.lo) fillRows(c, cx, cz, lo, c.lo - 1);
    if (hi > c.hi) fillRows(c, cx, cz, c.hi + 1, hi);
  }
  G.cols.delete(key);
  G.cols.set(key, c);
  if (G.cols.size > MAX_COLUMNS) G.cols.delete(G.cols.keys().next().value);
  return c.codes;
}

const chunks = () => (G.saved && !G.failed ? G.saved.chunkCount() : 0);

// window() is documented "x-fastest" only: which of y or z comes next is read off a lopsided box against the live
// world once. "yzx" = index (y * sz + z) * sx + x, "zyx" = (z * sy + y) * sx + x
function detectOrder(log) {
  if (G.order) return G.order;
  const p = player.pos();
  const bx = Math.floor(p.x) - 2, by = Math.floor(p.y) - 3, bz = Math.floor(p.z) - 1;
  const sx = 3, sy = 7, sz = 5;
  let w;
  try {
    if (!G.saved.contains(bx, by, bz) || !G.saved.contains(bx + sx - 1, by + sy - 1, bz + sz - 1)) return null;
    w = Array.from(G.saved.window(bx, by, bz, sx, sy, sz));
  } catch (e) {
    return null;
  }
  const score = { yzx: 0, zyx: 0 };
  let mixed = 0;
  const unknown = scan.codes().unknown;
  for (let y = 0; y < sy; y++) {
    for (let z = 0; z < sz; z++) {
      for (let x = 0; x < sx; x++) {
        const live = world.code({ x: bx + x, y: by + y, z: bz + z });
        if (live === unknown) return null;
        if (w[(y * sz + z) * sx + x] === live) score.yzx++;
        if (w[(z * sy + y) * sx + x] === live) score.zyx++;
        if (live !== w[0]) mixed++;
      }
    }
  }
  // a box of one block type can't tell them apart
  if (!mixed || score.yzx === score.zyx) return null;
  G.order = score.yzx > score.zyx ? "yzx" : "zyx";
  if (log) log("TERRAIN", `saved world window order ${G.order} (${score.yzx} vs ${score.zyx} of ${sx * sy * sz} blocks matched)`);
  return G.order;
}

// a time-sliced search from `from` to `goal` (feet spots) over the recorded blocks. avoid(p) keeps nodes out.
// step(ms) does up to ms of work: null while working, then { nodes, reached, expanded } (nodes empty if none).
// a deep goal runs the deep search beside the usual one: a deep path that doesn't get there is a guess down into
// the fields, kept only if it ends near the goal's height and closer than the usual one
function search(from, goal, avoid, log) {
  if (!G.saved || G.failed || !detectOrder(log)) return null;
  const top = searchBox(from, goal, avoid, false);
  if (!(goal.y < from.y - DEEP_BELOW)) return top;
  const low = searchBox(from, goal, avoid, true);
  let topRes = null, lowRes = null, done = null;
  const gap = (r) => (r.nodes.length ? Math.hypot(r.nodes[r.nodes.length - 1].x - goal.x, r.nodes[r.nodes.length - 1].y - goal.y, r.nodes[r.nodes.length - 1].z - goal.z) : Infinity);
  const lowWins = () => lowRes.reached || (!topRes.reached && lowRes.nodes.length > 0 && lowRes.nodes[lowRes.nodes.length - 1].y >= goal.y - DEEP_END_BELOW && gap(lowRes) < gap(topRes));
  const both = () => (lowWins() ? { ...lowRes, expanded: lowRes.expanded + topRes.expanded, deep: true } : { ...topRes, expanded: topRes.expanded + lowRes.expanded });
  const pick = () => {
    if (lowRes && lowRes.reached) return { ...lowRes, deep: true };
    if (topRes && lowRes) return both();
    if (topRes && topRes.reached && low.expanded() >= DEEP_SPARE * topRes.expanded) return { ...topRes, expanded: topRes.expanded + low.expanded() };
    return null;
  };
  return {
    step(ms) {
      if (done) return done;
      const half = Math.max(1, ms / 2);
      if (!lowRes) lowRes = low.step(half);
      if (!topRes) topRes = top.step(lowRes ? ms : half);
      if (topRes && !lowRes && !topRes.reached) lowRes = low.step(half);
      return (done = pick());
    },
    stop() {
      if (done) return;
      if (!lowRes) {
        low.stop();
        lowRes = low.step(0);
      }
      if (!topRes) {
        top.stop();
        topRes = top.step(0);
      }
      done = both();
    },
    cancel() {
      top.cancel();
      low.cancel();
      done = { nodes: [], reached: false, expanded: 0, why: "cancelled" };
    },
  };
}

function searchBox(from, goal, avoid, deep) {
  const s = G.saved;
  const x0 = Math.floor(Math.min(from.x, goal.x)) - PAD;
  const z0 = Math.floor(Math.min(from.z, goal.z)) - PAD;
  const dropMax = deep ? DEEP_DROP_MAX : DROP_MAX;
  const y0 = deep ? MIN_Y + 1 : Math.max(MIN_Y + 1, Math.floor(Math.min(from.y, goal.y)) - PAD_Y);
  const sx = Math.floor(Math.max(from.x, goal.x)) + PAD - x0 + 1;
  const sz = Math.floor(Math.max(from.z, goal.z)) + PAD - z0 + 1;
  const sy = Math.min(MAX_Y - 1, Math.floor(Math.max(from.y, goal.y)) + PAD_Y) - y0 + 1;

  // the lobby's column cache, with the last column looked at kept at hand
  let lastKey = null, lastCodes = null;
  const at = (ix, iy, iz) => {
    if (ix < 0 || iz < 0 || iy < 0 || ix >= sx || iy >= sy || iz >= sz) return -1;
    const wx = x0 + ix, wy = y0 + iy, wz = z0 + iz;
    const cx = Math.floor(wx / 16), cz = Math.floor(wz / 16);
    const key = cx * 100000 + cz;
    if (key !== lastKey) {
      lastCodes = column(cx, cz, y0, y0 + sy - 1);
      lastKey = key;
    }
    return lastCodes[((wy - MIN_Y) * 16 + (wz - cz * 16)) * 16 + (wx - cx * 16)];
  };
  const pass = (ix, iy, iz) => {
    const c = at(ix, iy, iz);
    return c >= 0 && G.pass[c] === 1;
  };
  const stand = (ix, iy, iz) => {
    const c = at(ix, iy - 1, iz);
    return c >= 0 && G.solid[c] === 1 && pass(ix, iy, iz) && pass(ix, iy + 1, iz);
  };
  const idx = (ix, iy, iz) => (iy * sz + iz) * sx + ix;

  // start / goal snapped to a standable spot within a couple of blocks
  function snap(p) {
    const bx = Math.floor(p.x) - x0, by = Math.floor(p.y) - y0, bz = Math.floor(p.z) - z0;
    for (const dy of [0, -1, 1, -2, 2]) {
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (stand(bx + dx, by + dy, bz + dz)) return [bx + dx, by + dy, bz + dz];
      }
    }
    return null;
  }

  const g = new Map(), parent = new Map();
  const heapF = [], heapI = [];
  const push = (f, i) => {
    let k = heapF.length;
    heapF.push(f);
    heapI.push(i);
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (heapF[up] <= f) break;
      heapF[k] = heapF[up];
      heapI[k] = heapI[up];
      k = up;
    }
    heapF[k] = f;
    heapI[k] = i;
  };
  const pop = () => {
    const top = heapI[0];
    const lastF = heapF.pop(), lastI = heapI.pop();
    if (heapF.length) {
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= heapF.length) break;
        if (c + 1 < heapF.length && heapF[c + 1] < heapF[c]) c++;
        if (heapF[c] >= lastF) break;
        heapF[k] = heapF[c];
        heapI[k] = heapI[c];
        k = c;
      }
      heapF[k] = lastF;
      heapI[k] = lastI;
    }
    return top;
  };

  let start = null, gx = 0, gy = 0, gz = 0, best = -1, bestH = Infinity, expanded = 0, done = null, began = false;
  const h = (ix, iy, iz) => Math.hypot(ix - gx, (iy - gy) * 1.5, iz - gz);
  const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];

  function path(i) {
    const out = [];
    for (let k = i; k !== undefined; k = parent.get(k)) {
      const ix = k % sx, iz = Math.floor(k / sx) % sz, iy = Math.floor(k / (sx * sz));
      out.push({ x: x0 + ix + 0.5, y: y0 + iy, z: z0 + iz + 0.5 });
    }
    return out.reverse();
  }

  function begin() {
    began = true;
    start = snap(from);
    const gs = snap(goal);
    const gp = gs || [Math.floor(goal.x) - x0, Math.floor(goal.y) - y0, Math.floor(goal.z) - z0];
    [gx, gy, gz] = gp;
    if (!start) return (done = { nodes: [], reached: false, expanded: 0, why: "no recorded floor where we stand" });
    const i = idx(...start);
    g.set(i, 0);
    push(h(...start) * GREED, i);
    return null;
  }

  return {
    step(ms) {
      if (done) return done;
      const until = Date.now() + ms;
      if (!began && begin()) return done;
      while (heapF.length && Date.now() < until) {
        for (let n = 0; n < CLOCK_EVERY && heapF.length; n++) {
          const i = pop();
          const ix = i % sx, iz = Math.floor(i / sx) % sz, iy = Math.floor(i / (sx * sz));
          const hi = h(ix, iy, iz);
          if (hi < bestH) {
            bestH = hi;
            best = i;
          }
          if (hi <= GOAL_REACHED) return (done = { nodes: path(i), reached: true, expanded });
          if (++expanded > MAX_EXPANDED) {
            heapF.length = 0;
            break;
          }
          const gi = g.get(i);
          for (const [dx, dz, cost] of DIRS) {
            const nx = ix + dx, nz = iz + dz;
            // no corner cutting on diagonals
            if (dx && dz && !(pass(ix + dx, iy, iz) && pass(ix + dx, iy + 1, iz) && pass(ix, iy, iz + dz) && pass(ix, iy + 1, iz + dz))) continue;
            let ny = -1, extra = 0;
            if (stand(nx, iy, nz)) ny = iy;
            else if (pass(ix, iy + 2, iz) && stand(nx, iy + 1, nz)) {
              ny = iy + 1;
              extra = 1;
            } else if (pass(nx, iy, nz) && pass(nx, iy + 1, nz)) {
              for (let k = 1; k <= dropMax; k++) {
                if (stand(nx, iy - k, nz)) {
                  ny = iy - k;
                  extra = 0.3 * k;
                  break;
                }
                if (!pass(nx, iy - k, nz)) break;
              }
            }
            if (ny < 0) continue;
            if (avoid && avoid({ x: x0 + nx + 0.5, y: y0 + ny, z: z0 + nz + 0.5 })) continue;
            const ni = idx(nx, ny, nz);
            const ng = gi + cost + extra;
            const old = g.get(ni);
            if (old !== undefined && old <= ng) continue;
            g.set(ni, ng);
            parent.set(ni, i);
            push(ng + h(nx, ny, nz) * GREED, ni);
          }
        }
      }
      if (heapF.length) return null;
      return (done = { nodes: best >= 0 ? path(best) : [], reached: false, expanded });
    },
    // out of time: the next step() gives the path to the closest point so far
    stop() {
      if (!done) done = { nodes: best >= 0 ? path(best) : [], reached: false, expanded, why: "out of time" };
    },
    cancel() {
      done = { nodes: [], reached: false, expanded, why: "cancelled" };
    },
    expanded: () => expanded,
  };
}

function reader(minY, maxY, log) {
  if (!keep(log) || !detectOrder(log)) return null;
  const lo = Math.max(MIN_Y, Math.floor(minY)), hi = Math.min(MAX_Y, Math.ceil(maxY));
  const columns = new Map();
  let lastKey = NaN, last = null;
  // the landing scan reads ~170k blocks: no string keys, and the chunk read last is kept to hand
  return (x, y, z) => {
    if (y < lo || y > hi) return -1;
    const cx = x >> 4, cz = z >> 4, key = cx * 100000 + cz;
    if (key !== lastKey) {
      last = columns.get(key);
      if (!last) { last = column(cx, cz, lo, hi); columns.set(key, last); }
      lastKey = key;
    }
    return last[((y - MIN_Y) * 16 + (z & 15)) * 16 + (x & 15)];
  };
}

module.exports = { keep, pause, clearLobby, search, chunks, reader };
