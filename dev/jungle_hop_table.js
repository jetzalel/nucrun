// builds jungle_temple/hoptable.js: grapple hops inside the Jungle Temple onto the Door Guardian's floor, relative to
// the guardian, kept only when the real hook physics lands them the same way in every capture given
// usage: node dev/jungle_hop_table.js <scan_codes.json> <capture.pnw>@x,y,z[,outer] [...]   (x,y,z = the guardian's spot)
// ",outer": that lobby's own ground out to R_OUT also gets hops onto the floor or a shared hop's start (a ground there
// is that lobby's alone, so other lobbies can't check it; live, grapple.js rechecks every table hop on real blocks).
// outer captures only add hops, they don't filter the shared ones
const fs = require("fs"), path = require("path"), zlib = require("zlib");
require("./fake_polinex");

const R_IN = 40, R_OUT = 64, DY_LO = -12, DY_HI = 16, WALK_BPS = 5, MIN_SAVE_S = 1.5, LAND_AGREE = 1.0;
const YAW_SPAN = 60, YAW_STEP = 3, PITCHES = [];
for (let p = -12; p <= 48; p += 3) PITCHES.push(p);
// outer ledges sit high over the temple: 11-17 m79P's hop off the east ledge hooks at pitch 51-53
const OUTER_PITCHES = PITCHES.concat([51, 54, 57, 60]);

const [codesFile, ...specs] = process.argv.slice(2);
if (!codesFile || specs.length < 2) throw new Error("usage: node dev/jungle_hop_table.js <scan_codes.json> <capture.pnw>@x,y,z ...");
const codes = JSON.parse(fs.readFileSync(codesFile, "utf8"));
global.scan = {
  codes: () => codes,
  isSolid: c => c > 0 && ![3, 14, 15, 16, 22].includes(c),
  isPassable: c => c === 0 || c === 14 || c === 16 || c === 22 || c === 3,
  blockHeight: c => c === 2 ? 0.5 : c === 4 ? 1.5 : c >= 5 && c <= 13 ? (c - 4) / 8 : 1,
};
global.script = { get: () => null, set() {} };
global.on = () => {};
global.player = { motionX: () => 0, motionZ: () => 0 };

function load(file) {
  const b = zlib.gunzipSync(fs.readFileSync(file));
  let o = 4;
  const i32 = () => { const v = b.readInt32BE(o); o += 4; return v; };
  const str = () => { const n = b.readUInt16BE(o); o += 2; const v = b.toString("utf8", o, o + n); o += n; return v; };
  i32(); str(); str();
  const minY = i32(), maxY = i32(), blocks = b[o++];
  const n = i32();
  for (let i = 0; i < n; i++) str();
  const H = maxY - minY + 1, chunks = new Map(), count = i32();
  for (let i = 0; i < count; i++) {
    const cx = i32(), cz = i32();
    chunks.set(cx * 100000 + cz, b.subarray(o, o + 256 * H));
    o += 256 * H * (blocks ? 3 : 1);
  }
  return (x, y, z) => {
    const c = chunks.get((x >> 4) * 100000 + (z >> 4));
    if (!c || y < minY || y > maxY) return -1;
    return c[((y - minY) * 16 + (z & 15)) * 16 + (x & 15)];
  };
}

const source = fs.readFileSync(path.join(__dirname, "../jungle_temple/grapple.js"), "utf8")
  .replace("  let areaSearch = null;", "  let areaSearch = null; opts.capture({ aimedHop, aimedForgiving, areas });");
// outer hops are judged the way grapple.js judges them live: landing scan done, the shared hops as its table
const liveTable = { hops: [] };
function live(L) {
  const m = { exports: {} };
  let api;
  new Function("module", "exports", "require", source)(m, m.exports, (n) => (n === "./hoptable" ? liveTable : {}));
  m.exports({ guardian: () => L.g, aimAt: () => L.g, log() {}, capture: (a) => { api = a; } });
  let ready = false;
  for (let i = 0; i < 20000 && !ready; i++) ready = api.areas.tick({ x: L.g.x + 40, y: L.g.y, z: L.g.z + 40 }, L.at);
  if (!ready) throw new Error(`${L.name}: landing scan never finished`);
  return api;
}
const JITTER = [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]], NUDGE = [[0, 0], [-2, 0], [2, 0], [0, -3], [0, 3]];
const lobbies = specs.map((spec) => {
  const [file, at] = spec.split("@");
  const [x, y, z, flag] = at.split(",");
  const m = { exports: {} };
  let api;
  new Function("module", "exports", "require", source)(m, m.exports, () => ({}));
  m.exports({ log() {}, capture: (a) => { api = a; } });
  return { name: path.basename(file), g: { x: +x, y: +y, z: +z }, at: load(file), api, outer: flag === "outer" };
});

const solid = (c) => scan.isSolid(c);
function standable(L, dx, dy, dz) {
  const x = Math.floor(L.g.x) + dx, y = L.g.y + dy, z = Math.floor(L.g.z) + dz;
  const below = L.at(x, y - 1, z);
  return below > 0 && solid(below) && !solid(L.at(x, y, z)) && !solid(L.at(x, y + 1, z)) && L.at(x, y, z) !== 14;
}
const key = (dx, dy, dz) => `${dx},${dy},${dz}`;

// walking time to the guardian over each lobby's own floor, the slowest lobby counts
function standCells(group, r) {
  const out = [];
  for (let dx = -r - 5; dx <= r + 5; dx++) for (let dz = -r - 5; dz <= r + 5; dz++) {
    if (Math.hypot(dx, dz) > r + 5) continue;
    for (let dy = DY_LO; dy <= DY_HI; dy++) if (group.every((L) => standable(L, dx, dy, dz))) out.push({ dx, dy, dz });
  }
  return out;
}
const base = lobbies.filter((L) => !L.outer);
const cells = standCells(base, R_IN);
const index = new Map(cells.map((c, i) => [key(c.dx, c.dy, c.dz), i]));
function walkCosts(cells, index) {
  const cost = new Float64Array(cells.length).fill(Infinity), queue = [];
  cells.forEach((c, i) => { if (Math.hypot(c.dx, c.dz) <= 1.5 && Math.abs(c.dy) <= 1) { cost[i] = 0; queue.push(i); } });
  // walking is symmetric here (up 1, down 1 both ways), so a plain relaxation from the goal is enough
  while (queue.length) {
    queue.sort((a, b) => cost[b] - cost[a]);
    const i = queue.pop(), c = cells[i];
    for (let ddx = -1; ddx <= 1; ddx++) for (let ddz = -1; ddz <= 1; ddz++) for (let ddy = -1; ddy <= 1; ddy++) {
      if (!ddx && !ddz) continue;
      const j = index.get(key(c.dx + ddx, c.dy + ddy, c.dz + ddz));
      if (j === undefined) continue;
      const n = cost[i] + (Math.hypot(ddx, ddz) + Math.abs(ddy) * 0.3) / WALK_BPS;
      if (n < cost[j]) { cost[j] = n; queue.push(j); }
    }
  }
  return cost;
}
const walk = walkCosts(cells, index);

const onFloor = (L, land) => Math.hypot(land.x - L.g.x, land.z - L.g.z) <= 7 && land.y >= L.g.y - 0.6 && land.y <= L.g.y + 1.1;
const hops = [];
let tried = 0;
const t0 = Date.now();
for (let i = 0; i < cells.length; i++) {
  const c = cells[i], out = Math.hypot(c.dx, c.dz);
  if (out < 9 || out > R_IN || !Number.isFinite(walk[i]) || walk[i] < MIN_SAVE_S + 1) continue;
  const [A, ...rest] = base;
  const pA = { x: Math.floor(A.g.x) + c.dx + 0.5, y: A.g.y + c.dy, z: Math.floor(A.g.z) + c.dz + 0.5 };
  const toG = Math.atan2(A.g.z - pA.z, A.g.x - pA.x) * 180 / Math.PI - 90;
  let best = null;
  for (let dyaw = -YAW_SPAN; dyaw <= YAW_SPAN; dyaw += YAW_STEP) for (const pitch of PITCHES) {
    tried++;
    const look = { yaw: Math.round((toG + dyaw) * 10) / 10, pitch };
    const r = A.api.aimedHop(pA, look, A.g, A.at);
    if (!r.hop || r.hop.land.water || !onFloor(A, r.hop.land)) continue;
    const land = r.hop.land, rel = { x: land.x - A.g.x, y: land.y - A.g.y, z: land.z - A.g.z };
    const time = 0.4 + 0.075 * r.hop.ticks + 0.35 + 0.05 * (land.ticks || 20) + Math.hypot(rel.x, rel.z) / WALK_BPS;
    const save = walk[i] - time;
    if (save < MIN_SAVE_S || (best && best.save >= save)) continue;
    if (!A.api.aimedForgiving(pA, look, A.g, A.at, null)) continue;
    const agrees = rest.every((L) => {
      const p = { x: Math.floor(L.g.x) + c.dx + 0.5, y: L.g.y + c.dy, z: Math.floor(L.g.z) + c.dz + 0.5 };
      const o = L.api.aimedHop(p, look, L.g, L.at);
      if (!o.hop || o.hop.land.water) return false;
      const d = Math.hypot(o.hop.land.x - L.g.x - rel.x, o.hop.land.y - L.g.y - rel.y, o.hop.land.z - L.g.z - rel.z);
      return d <= LAND_AGREE && L.api.aimedForgiving(p, look, L.g, L.at, null);
    });
    if (agrees) best = { save, look, rel, time };
  }
  if (best) hops.push([c.dx, c.dy, c.dz, best.look.yaw, best.look.pitch, +best.rel.x.toFixed(1), +best.rel.y.toFixed(2), +best.rel.z.toFixed(1), +best.save.toFixed(1), best.time]);
}

// a capture's own outer ground: hops onto the floor, or onto a shared hop's start so that hop finishes the trip
const shared = hops.slice();
liveTable.hops = shared.map((h) => h.slice(0, 9));
const sameLobby = (a, b) => a.name.split("_")[1] === b.name.split("_")[1];
let outerKept = 0;
for (const A of lobbies.filter((L) => L.outer)) {
  const group = lobbies.filter((L) => sameLobby(L, A));
  const own = standCells(group, R_OUT), ownIndex = new Map(own.map((c, i) => [key(c.dx, c.dy, c.dz), i]));
  const ownWalk = walkCosts(own, ownIndex), rest = group.filter((L) => L !== A), api = live(A);
  // from the start and at least one spot 0.6 off it (live casts from up to 1.2 off, nudging the look, and rechecks
  // there; around 11-17 m79P's outer ledge half a block decides between the floor and the water)
  const holdsAt = (pA, look) => ([ox, oz]) => NUDGE.some(([dyaw, dp]) => {
    const p = { x: pA.x + ox, y: pA.y, z: pA.z + oz }, l = { yaw: look.yaw + dyaw, pitch: look.pitch + dp }, walk = [p, A.g];
    const r = api.aimedHop(p, l, A.g, A.at, undefined, false, true, walk);
    return r.hop && r.hop.areaRank === 0 && api.aimedForgiving(p, l, A.g, A.at, null, { nodes: walk, rank: 0 });
  });
  const holds = (pA, look) => holdsAt(pA, look)(JITTER[0]) && JITTER.slice(1).some(holdsAt(pA, look));
  // the shared hop has to work in this lobby too, cast from where the first one lands
  const finishes = (h, land) => NUDGE.some(([dyaw, dp]) => {
    const p = { x: land.x, y: Math.round(land.y), z: land.z }, l = { yaw: h[3] + dyaw, pitch: h[4] + dp };
    const r = api.aimedHop(p, l, A.g, A.at, undefined, false, true, [p, A.g]);
    return r.hop && onFloor(A, r.hop.land) && api.aimedForgiving(p, l, A.g, A.at, null, { nodes: [p, A.g], rank: 0 });
  });
  const startAt = (rel, land) => {
    let got = null;
    for (const h of shared) {
      const sx = Math.floor(A.g.x) + h[0] + 0.5 - A.g.x, sz = Math.floor(A.g.z) + h[2] + 0.5 - A.g.z;
      if (Math.hypot(rel.x - sx, rel.z - sz) > LAND_AGREE || Math.abs(rel.y - h[1]) > LAND_AGREE) continue;
      const j = ownIndex.get(key(h[0], h[1], h[2]));
      if (j !== undefined && (!got || h[9] < got[9]) && finishes(h, land)) got = h;
    }
    return got;
  };
  for (let i = 0; i < own.length; i++) {
    const c = own[i], out = Math.hypot(c.dx, c.dz);
    if (out < 9 || out > R_OUT || (out <= R_IN && index.has(key(c.dx, c.dy, c.dz)))) continue;
    if (!Number.isFinite(ownWalk[i]) || ownWalk[i] < MIN_SAVE_S + 1) continue;
    const pA = { x: Math.floor(A.g.x) + c.dx + 0.5, y: A.g.y + c.dy, z: Math.floor(A.g.z) + c.dz + 0.5 };
    const toG = Math.atan2(A.g.z - pA.z, A.g.x - pA.x) * 180 / Math.PI - 90;
    let best = null;
    for (let dyaw = -YAW_SPAN; dyaw <= YAW_SPAN; dyaw += YAW_STEP) for (const pitch of OUTER_PITCHES) {
      tried++;
      const look = { yaw: Math.round((toG + dyaw) * 10) / 10, pitch };
      const r = A.api.aimedHop(pA, look, A.g, A.at);
      if (!r.hop || r.hop.land.water) continue;
      const land = r.hop.land, rel = { x: land.x - A.g.x, y: land.y - A.g.y, z: land.z - A.g.z };
      const next = onFloor(A, land) ? null : startAt(rel, land);
      if (!next && !onFloor(A, land)) continue;
      const hop = 0.4 + 0.075 * r.hop.ticks + 0.35 + 0.05 * (land.ticks || 20);
      const time = next ? hop + next[9] : hop + Math.hypot(rel.x, rel.z) / WALK_BPS;
      const save = ownWalk[i] - time;
      if (save < MIN_SAVE_S || (best && best.save >= save)) continue;
      if (!A.api.aimedForgiving(pA, look, A.g, A.at, null) || !holds(pA, look)) continue;
      const agrees = rest.every((L) => {
        const p = { x: Math.floor(L.g.x) + c.dx + 0.5, y: L.g.y + c.dy, z: Math.floor(L.g.z) + c.dz + 0.5 };
        const o = L.api.aimedHop(p, look, L.g, L.at);
        return o.hop && !o.hop.land.water && Math.hypot(o.hop.land.x - L.g.x - rel.x, o.hop.land.y - L.g.y - rel.y, o.hop.land.z - L.g.z - rel.z) <= LAND_AGREE;
      });
      if (agrees) best = { save, look, rel, time };
    }
    if (best) { hops.push([c.dx, c.dy, c.dz, best.look.yaw, best.look.pitch, +best.rel.x.toFixed(1), +best.rel.y.toFixed(2), +best.rel.z.toFixed(1), +best.save.toFixed(1), best.time, 1]); outerKept++; }
  }
}
for (const h of hops) h.splice(9, 1);
hops.sort((a, b) => b[8] - a[8]);
const out = path.join(__dirname, "../jungle_temple/hoptable.js");
const body = `// generated by dev/jungle_hop_table.js from ${lobbies.map((L) => L.name).join(", ")}: rerun it with more captures, don't edit
// each hop: from dx,dy,dz (feet, relative to the Door Guardian's spot), look yaw,pitch, lands dx,dy,dz, seconds saved
// (a trailing 1 marks an outer hop: it may land on another hop's start, its saving counts both)
module.exports = {
  lobbies: ${JSON.stringify(lobbies.map((L) => L.name.replace(/^jungle_|\.pnw$/g, "")))},
  hops: [
${hops.map((h) => `    ${JSON.stringify(h)},`).join("\n")}
  ],
};
`;
fs.writeFileSync(out, body);
console.log(`${cells.length} cells standable in all ${base.length} shared captures, ${tried} looks tried, ${hops.length} hops kept (${outerKept} from outer ground) in ${((Date.now() - t0) / 1000).toFixed(0)}s -> ${out}`);
