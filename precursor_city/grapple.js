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
const REAIM_PITCHES = [0, -2, 2, -4, 4, -6, 6];
const CANDIDATES = 5;
const LAND_FLAT = 5;
const LAND_DY = 1.5;
const PULL_PER_BLOCK = 0.48;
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
const PITCH_STEP = 2;
const PULL_SLACK = [0.8, 1.15];
const YAW_OFFSETS = [0, -8, 8, -16, 16, -24, 24];
const YAW_SAME = 3;
const SEARCH_TICK_MS = 6;
const SEARCH_DRIFT = 4;
const HOOK_STEP = 0.4;
const HOOK_TICKS_MAX = 40;
const STILL = 0.01;
const REFUSED_RADIUS = 5;
const AIM_MS = 1500;
const AIM_TRIES = 3;
const HOOK_SPAWN_MS = 700;
const HOOK_SETTLE_MS = 600;
const HOOK_MS_PER_TICK = 80;
const JUMP_MS = 400;
const PULL_MS = 800;
const LIFTOFF_MS = 150;
const FLIGHT_MS = 4000;
const RETRY_MS = 1000;
const USE_WINDOW_MS = 300;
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

let useUntil = 0;
let refusedAt = 0;
let tooSoonAt = 0;
let motion = null;
let lobbyOff = null;
let useAt = 0;
let hopPhase = null;
let refusedSpots = [];
const motions = [];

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
      if (c === 0) mine[i] = c = world.code({ x, y, z }) + 2;
      return c - 2;
    };
  };
}

let blocksAround = blockGrid();

function hookFlight(eye, yaw, pitch, codeAt, maxTicks = 60) {
  const yr = rad(yaw), pr = rad(pitch);
  let px = eye.x - Math.cos(yr) * SIDE, py = eye.y - 0.1, pz = eye.z - Math.sin(yr) * SIDE;
  let mx = -Math.sin(yr) * Math.cos(pr) * 1.5, my = -Math.sin(pr) * 1.5, mz = Math.cos(yr) * Math.cos(pr) * 1.5;
  for (let tick = 0; tick < maxTicks; tick++) {
    const steps = Math.max(1, Math.ceil(Math.hypot(mx, my, mz) / HOOK_STEP));
    for (let i = 1; i <= steps; i++) {
      const qx = px + (mx * i) / steps, qy = py + (my * i) / steps, qz = pz + (mz * i) / steps;
      const bx = Math.floor(qx), by = Math.floor(qy), bz = Math.floor(qz), up = qy - by;
      if (hookTop(codeAt(bx, by, bz), qx - bx, qz - bz) > up || bodyTop(codeAt(bx, by - 1, bz)) > 1 + up) return { point: { x: qx, y: qy, z: qz }, ticks: tick + i / steps };
    }
    px += mx;
    py += my;
    pz += mz;
    mx *= 0.92;
    my = (my - 0.04) * 0.92;
    mz *= 0.92;
  }
  return null;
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

function onEdge(land, v, codeAt) {
  const speed = Math.hypot(v.x, v.z);
  if (speed < 1e-6) return false;
  const ahead = groundUnder(land.x + (v.x / speed) * EDGE_MARGIN, land.y + 0.01, land.z + (v.z / speed) * EDGE_MARGIN, codeAt);
  return ahead < land.y - EDGE_DROP;
}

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

function fly(feet, v0, codeAt, lift = JUMP_LIFT) {
  let px = feet.x, pz = feet.z;
  let py = sweep(feet.y, lift, (ny) => bodyHits(px, ny, pz, codeAt)).at;
  let vx = v0.x, vy = v0.y, vz = v0.z;
  for (let tick = 0; tick < 60; tick++) {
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
  const { log } = opts;
  let hop = null;
  let nextAt = 0;
  let consideredAt = 0;
  let noPulls = 0;
  let tried = new Set();
  let announced = false;
  let flown = new Map();
  let search = null;

  function cumulative(nodes, p, i0) {
    const cum = new Array(nodes.length).fill(0);
    cum[i0] = d3(p, nodes[i0]);
    for (let i = i0 + 1; i < nodes.length; i++) cum[i] = cum[i - 1] + d3(nodes[i - 1], nodes[i]);
    return cum;
  }

  function nearestIndex(nodes, p) {
    let best = 0;
    for (let i = 1; i < nodes.length; i++) if (d3(nodes[i], p) < d3(nodes[best], p)) best = i;
    return best;
  }

  function landsOnWalk(nodes, i0, cum, land) {
    let best = -1;
    for (let k = i0 + 1; k < nodes.length; k++) {
      const a = nodes[k - 1], b = nodes[k];
      const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((land.x - a.x) * dx + (land.z - a.z) * dz) / len2)) : 1;
      const q = { x: a.x + dx * t, y: a.y + (b.y - a.y) * t, z: a.z + dz * t };
      const level = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), land.y));
      const off = flat(land, q);
      if (off <= LAND_FLAT && Math.abs(land.y - level) <= LAND_DY) best = Math.max(best, cum[k - 1] + d3(a, q) - off);
    }
    return best;
  }

  function landing(p, d, scale, nodes, i0, cum, solid, lift = JUMP_LIFT, thin = false) {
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
    if (!land || flat(land, p) < REACH_MIN || onEdge(land, v, solid)) return null;
    const along = landsOnWalk(nodes, i0, cum, land);
    return along >= MIN_SAVE ? { land, saves: along } : null;
  }

  function secondsSaved(hop) {
    return hop.saves / WALK_BPS - (AIM_S + HOOK_TICK_S * hop.ticks + PULL_S + FLIGHT_TICK_S * hop.land.ticks);
  }

  function hopFrom(p, look, nodes, i0, cum, solid) {
    const hit = hookFlight({ x: p.x, y: p.y + EYE, z: p.z }, look.yaw, look.pitch, solid, HOOK_TICKS_MAX);
    if (!hit || hit.ticks > HOOK_TICKS_MAX) return null;
    const there = landing(p, { x: hit.point.x - p.x, z: hit.point.z - p.z }, 1, nodes, i0, cum, solid);
    if (!there) return null;
    const hop = { anchor: hit.point, ticks: hit.ticks, ...there };
    hop.gain = secondsSaved(hop);
    return hop.gain >= MIN_GAIN_S ? hop : null;
  }

  function liftProof(p, d, nodes, i0, cum, solid) {
    return LIFT_SLACK.every((lift) => landing(p, d, 1, nodes, i0, cum, solid, lift)) && !!landing(p, d, 1, nodes, i0, cum, solid, JUMP_LIFT, true);
  }

  function forgiving(p, anchor, nodes, i0, cum, solid) {
    const d = { x: anchor.x - p.x, z: anchor.z - p.z };
    return PULL_SLACK.every((scale) => landing(p, d, scale, nodes, i0, cum, solid)) && liftProof(p, d, nodes, i0, cum, solid);
  }

  function reaim(p, cast, nodes, solid) {
    const i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    let best = null;
    for (const dy of REAIM_YAWS) {
      for (const dp of REAIM_PITCHES) {
        const look = { yaw: wrap(cast.yaw + dy), pitch: Math.max(PITCH_UP, Math.min(PITCH_DOWN, cast.pitch + dp)) };
        const hop = hopFrom(p, look, nodes, i0, cum, solid);
        if (hop && (!best || hop.gain > best.gain)) best = { key: `${Math.round(look.yaw)},${look.pitch}`, cast: look, ...hop };
      }
    }
    return best && forgiving(p, best.anchor, nodes, i0, cum, solid) ? best : null;
  }

  function startSearch(nodes, p) {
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
    flown = new Map();
    return { nodes, p, i0, cum, solid: blocksAround(p), yaws, next: 0, pitch: PITCH_UP, hops: [], checked: 0 };
  }

  function stepSearch(s) {
    const started = Date.now();
    const busy = (n) => n > 0 && Date.now() - started >= SEARCH_TICK_MS;
    let n = 0;
    while (s.next < s.yaws.length) {
      if (busy(n++)) return undefined;
      const yaw = s.yaws[s.next], pitch = s.pitch;
      const key = `${Math.round(yaw)},${pitch}`;
      if (!tried.has(key)) {
        const hop = hopFrom(s.p, { yaw, pitch }, s.nodes, s.i0, s.cum, s.solid);
        if (hop) s.hops.push({ key, cast: { yaw, pitch }, ...hop });
      }
      s.pitch += PITCH_STEP;
      if (s.pitch > PITCH_DOWN) {
        s.pitch = PITCH_UP;
        s.next++;
        if (s.next === s.yaws.length) s.hops.sort((a, b) => b.gain - a.gain || Math.abs(a.cast.pitch) - Math.abs(b.cast.pitch));
      }
    }
    while (s.checked < s.hops.length) {
      if (busy(n++)) return undefined;
      const h = s.hops[s.checked++];
      if (forgiving(s.p, h.anchor, s.nodes, s.i0, s.cum, s.solid)) return h;
    }
    return null;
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
    log("GRAPPLE", `hop abandoned: ${why}`);
    tried.add(hop.plan.key);
    letGo();
    hop = null;
    nextAt = Math.max(nextAt, Date.now() + retryMs);
    if (!retryMs) consideredAt = 0;
    return "abandoned";
  }

  function heardBack(now) {
    if (refusedAt >= hop.castAt) {
      refusedSpots.push(hop.from || player.pos());
      return abandon(`the server refused the hook at ${fmt(player.pos())}, no hop starts within ${REFUSED_RADIUS} of here again this lobby`);
    }
    if (tooSoonAt >= hop.castAt) {
      nextAt = now + COOLDOWN_MS;
      return abandon("the hook was still on cooldown");
    }
    return null;
  }

  function rightClick() {
    useUntil = Date.now() + USE_WINDOW_MS;
    return player.rightClick();
  }

  function aimStep(now) {
    if (now - hop.at > AIM_MS) return abandon(`never lined up in ${AIM_MS}ms`);
    holdHook(hop.slot);
    if (player.heldItemSlot() !== hop.slot || now - hop.at < 100 || !rotation.generalIsDone()) return "busy";
    const p = player.pos();
    const nodes = hop.nodes, i0 = nearestIndex(nodes, p), solid = blocksAround(p);
    if (!hopFrom(p, { yaw: wrap(player.yaw()), pitch: player.pitch() }, nodes, i0, cumulative(nodes, p, i0), solid)) {
      const better = ++hop.aims <= AIM_TRIES ? reaim(p, hop.plan.cast, nodes, solid) : null;
      if (!better) return abandon(`from ${fmt(p)} no look near (${hop.plan.cast.yaw.toFixed(1)}, ${hop.plan.cast.pitch.toFixed(1)}) still hops onto the walk, looking again`, 0);
      log("GRAPPLE", `re-aimed from ${fmt(p)}: (${better.cast.yaw.toFixed(1)}, ${better.cast.pitch.toFixed(1)}), landing ~${fmt(better.land)}, ${better.gain.toFixed(1)}s quicker than walking`);
      hop.plan = better;
      rotation.generalRotateToYawPitch(better.cast.yaw, better.cast.pitch);
      hop.at = now - 100;
      return "busy";
    }
    if (!rightClick()) return "busy";
    hop.phase = "cast";
    hop.castAt = now;
    hop.last = null;
    hop.still = 0;
    return "busy";
  }

  function castStep(now) {
    const heard = heardBack(now);
    if (heard) return heard;
    const hook = player.fishingHook();
    if (!hook) return now - hop.castAt > HOOK_SPAWN_MS ? abandon("no hook came out") : "busy";
    const at = { x: hook.x, y: hook.y, z: hook.z };
    hop.still = hop.last && d3(at, hop.last) < 0.02 ? hop.still + 1 : 0;
    hop.last = at;
    const late = now - hop.castAt > HOOK_SETTLE_MS + HOOK_MS_PER_TICK * hop.plan.ticks;
    if (hop.still < 2) return late ? abandon(`hook never settled, last at ${fmt(at)}`, 0) : "busy";
    if (Math.hypot(player.motionX(), player.motionZ()) > STILL) return late ? abandon(`still sliding ${fmt(player.pos())} when the hook settled`, 0) : "busy";
    const p = player.pos();
    const v = pullFor({ x: at.x - p.x, z: at.z - p.z });
    const solid = blocksAround(p);
    const land = fly(p, v, solid);
    const nodes = hop.nodes, i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const there = landing(p, { x: at.x - p.x, z: at.z - p.z }, 1, nodes, i0, cum, solid);
    if (!there || !liftProof(p, { x: at.x - p.x, z: at.z - p.z }, nodes, i0, cum, solid)) return abandon(`hook settled at ${fmt(at)}, ${d3(at, hop.plan.anchor).toFixed(1)} from ${fmt(hop.plan.anchor)}: its pull lands ${land ? fmt(land) : "nowhere"}, not safely along the walk`, 0);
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
    if (player.onGround()) return now - hop.jumpAt > JUMP_MS ? abandon(`never left the ground in ${JUMP_MS}ms`) : "busy";
    player.setKey("jump", false);
    if (!rightClick()) return "busy";
    hop.phase = "pull";
    hop.reelAt = now;
    nextAt = now + COOLDOWN_MS;
    return "busy";
  }

  function pullStep(now) {
    const heard = heardBack(now);
    if (heard) return heard;
    if (motion && motion.at >= hop.reelAt && motion.v.y >= PULL_UP - 0.01) {
      noPulls = 0;
      const v = motion.v, e = hop.expect.v;
      hop.actual = fly(hop.from, v, blocksAround(hop.from));
      log("GRAPPLE", `pulled ${fmt(v)} b/t ${now - hop.reelAt}ms after the reel, planned ${fmt(e)}`);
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
    log("GRAPPLE", `landed at ${fmt(p)} after ${ms}ms, ${flat(hop.from, p).toFixed(1)} flat from the jump, planned ${fmt(hop.expect.land)} (${d3(p, hop.expect.land).toFixed(1)} off), from the measured pull ${hop.actual ? `${fmt(hop.actual)} (${d3(p, hop.actual).toFixed(1)} off)` : "no landing"}`);
    hop = null;
    return "landed";
  }

  const STEPS = { aim: aimStep, cast: castStep, jump: jumpStep, pull: pullStep, flight: flightStep };

  return {
    active: () => hop !== null,

    tick(nodes, p, here) {
      const now = Date.now();
      if (hop) {
        if (nodes) hop.nodes = nodes;
        const res = STEPS[hop.phase](now);
        hopPhase = hop ? hop.phase : null;
        return res;
      }
      if (!here || lobbyOff || now < nextAt || !nodes || nodes.length < 2) {
        search = null;
        return null;
      }
      if (search && search.nodes !== nodes) search = null;
      const slot = hookSlot();
      if (!search) {
        if (now - consideredAt < CONSIDER_MS) return null;
        consideredAt = now;
        if (slot < 0 || !player.onGround() || player.fishingHook()) return null;
        if (refusedSpots.some((r) => flat(r, p) <= REFUSED_RADIUS)) return null;
        if (!announced) {
          announced = true;
          log("GRAPPLE", `grappling hook in hotbar slot ${slot + 1}: hopping the walk, pull ${PULL_PER_BLOCK} x the hook's flat offset (max ${PULL_CAP} an axis), ${PULL_UP} up, jump then reel`);
        }
        search = startSearch(nodes, p);
      }
      const plan = stepSearch(search);
      if (plan === undefined) return null;
      const from = search.p;
      search = null;
      if (!plan || slot < 0 || flat(from, p) > SEARCH_DRIFT || !player.onGround() || player.fishingHook()) return null;
      hop = { phase: "aim", plan, nodes, slot, prevSlot: player.heldItemSlot(), at: now, startedAt: now, aims: 0 };
      nav.stop();
      rotation.pathFindStopRotation();
      player.resetWASD();
      holdHook(slot);
      rotation.generalRotateToYawPitch(plan.cast.yaw, plan.cast.pitch);
      log("GRAPPLE", `hop from ${fmt(p)}: hook onto ${fmt(plan.anchor)} (yaw ${plan.cast.yaw.toFixed(1)}, pitch ${plan.cast.pitch.toFixed(1)}), landing ~${fmt(plan.land)} skips ${plan.saves.toFixed(0)} blocks of walk, ${plan.gain.toFixed(1)}s quicker`);
      return "busy";
    },

    stop() {
      if (hop) abandon("trip stopped");
      hopPhase = null;
      search = null;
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
    log(`END ${why} after ${((Date.now() - s.t0) / 1000).toFixed(2)}s at ${f3(p)}: cast from ${f3(s.castFrom)}${s.reelAt ? `, reeled ${((s.reelAt - s.t0) / 1000).toFixed(2)}s from ${f3(s.reelFrom)} with the hook at ${s.hookAtReel ? f3(s.hookAtReel) : "-"}${s.pull ? `, pull ${f3(s.pull)} b/t` : ", no pull seen"}` : ", never reeled"}`);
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

module.exports.letsUseThrough = () => Date.now() < useUntil;
