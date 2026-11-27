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

