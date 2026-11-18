require("./fake_polinex");
const fs = require("fs"), assert = require("assert"), zlib = require("zlib");
const fixture = JSON.parse(fs.readFileSync(`${__dirname}/fixtures/jungle_grapple_areas.json`, "utf8"));
const data = zlib.gunzipSync(Buffer.from(fixture.gzip, "base64"));
const codes = fixture.codes;
global.scan = {
  codes: () => codes,
  isSolid: c => c > 0 && ![3, 14, 15, 16, 22].includes(c),
  isPassable: c => c === 0 || c === 14 || c === 16 || c === 22 || c === 3,
  blockHeight: c => c === 2 ? 0.5 : c === 4 ? 1.5 : c >= 5 && c <= 13 ? (c - 4) / 8 : 1,
};
global.script = { get: () => null, set() {} };
global.on = () => {};
const m = { exports: {} };
const source = fs.readFileSync(process.argv[2], "utf8") + "\nmodule.exports.__areas = createLandingAreas;";
new Function("module", "exports", "require", source)(m, m.exports, () => ({}));
function at(x, y, z) {
  const [x0, y0, z0] = fixture.min, [x1, y1, z1] = fixture.max;
  if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) return -1;
  const c = data[((x - x0) * (y1 - y0 + 1) + y - y0) * (z1 - z0 + 1) + z - z0];
  return c === 255 ? -1 : c;
}
const guardian = { x: 377.5, y: 113, z: 493.5 }, from = { x: 390.5, y: 129, z: 550.5 };
const log = [];
function detect(g, p, solid) {
  const areas = m.exports.__areas(() => g, (k, s) => log.push(s));
  let ready = false;
  for (let i = 0; i < 1000 && !ready; i++) ready = areas.tick(p, solid);
  assert(ready, "terrain detection must finish within a bounded number of ticks");
  return areas;
}
const areas = detect(guardian, from, at);
// m105BP's real south walk from the island to the keeper, moved onto this temple: inside ~30 the temple is the same block
// for block in every lobby, only the ground round it differs
const m105 = JSON.parse(fs.readFileSync(`${__dirname}/fixtures/jungle_grapple_m105BP.json`, "utf8"));
const toHere = { x: guardian.x - m105.guardian[0], y: guardian.y - m105.guardian[1], z: guardian.z - m105.guardian[2] };
const templeWalk = [from].concat(m105.walks.south.map(([x, y, z]) => ({ x: x + toHere.x, y: y + toHere.y, z: z + toHere.z })).filter(p => Math.hypot(p.x - guardian.x, p.z - guardian.z) <= 30));
console.log(log.join("\n"));
console.log("targets", JSON.stringify(areas.targets()));
for (const land of [{ x: 375.5, y: 113, z: 498.5 }, { x: 382.4, y: 125.5, z: 502.5 }, { x: 378.5, y: 107, z: 516.5 }, { x: 384.5, y: 110, z: 540.5 }]) console.log("classify", JSON.stringify(land), areas.area(land, templeWalk)?.name);
assert.strictEqual(areas.area({ x: 375.5, y: 113, z: 498.5 }, templeWalk)?.rank, 0);
assert.strictEqual(areas.area({ x: 382.4, y: 125.5, z: 502.5 }, templeWalk)?.rank, 0);
assert.strictEqual(areas.area({ x: 378.5, y: 107, z: 516.5 }, templeWalk)?.rank, 1);
assert.strictEqual(areas.area({ x: 378.5, y: 107, z: 516.5 }, [from, guardian]), null, "an island the walk never crosses is no landing area");
assert.strictEqual(areas.area({ x: 384.5, y: 110, z: 540.5 }, templeWalk), null);
console.log("capture: keeper floor and upper platform preferred; center island fallback; approach rejected");
const delta = { x: 173, y: 7, z: -239 };
const shift = p => ({ x: p.x + delta.x, y: p.y + delta.y, z: p.z + delta.z });
const translated = detect(shift(guardian), shift(from), (x, y, z) => at(x - delta.x, y - delta.y, z - delta.z));
assert.strictEqual(translated.area(shift({ x: 382.4, y: 125.5, z: 502.5 }), templeWalk.map(shift))?.rank, 0);
assert.strictEqual(translated.area(shift({ x: 378.5, y: 107, z: 516.5 }), templeWalk.map(shift))?.rank, 1);
console.log("translated temple: same destination classes without fixed world coordinates");
const unloaded = detect(guardian, from, () => -1);
assert.deepStrictEqual(unloaded.targets(), []);
assert.strictEqual(unloaded.area({ x: 375.5, y: 113, z: 498.5 }, templeWalk), null);
console.log("unloaded terrain: no invented landing areas");
let api;
global.player = { motionX: () => 0, motionZ: () => 0 };
const instrumented = source.replace('  let areaSearch = null;', '  let areaSearch = null; opts.capture({ areas, areaPlan, aimedHop, aimedSettled });');
const m2 = { exports: {} };
new Function("module", "exports", "require", instrumented)(m2, m2.exports, () => ({}));
function planFrom(p) {
  m2.exports({ guardian: () => guardian, aimAt: () => ({ x: 374.5, y: 117, z: 491.5 }), log() {}, capture: a => { api = a; } });
  for (let i = 0; i < 1000 && !api.areas.tick(p, at); i++);
  const nodes = [p, { x: p.x, y: 106, z: 520 }, { x: 375.5, y: 113, z: 498.5 }, guardian];
  let plan;
  for (let i = 0; i < 1000 && plan === undefined; i++) plan = api.areaPlan(nodes, p, at, Date.now());
  assert(plan && plan.areaRank === 0, "real physics must find a keeper-side landing");
  console.log("real physics: keeper-side landing selected");
  return plan;
}
planFrom({ x: 384.4, y: 110, z: 530.6 });
const high = { x: 387.9, y: 127, z: 542.5 };
let preferred = planFrom(high);
const classify = api.areas.area;
api.areas.area = (p, nodes) => { const a = classify(p, nodes); return a && a.rank === 1 ? a : null; };
const fallbackNodes = [high, ...templeWalk.slice(1), guardian];
let fallback;
for (let i = 0; i < 1000 && fallback === undefined; i++) fallback = api.areaPlan(fallbackNodes, high, at, Date.now() + 1000);
assert(fallback && fallback.areaRank === 1);
console.log("keeper unavailable: real physics selects center island");
api.areas.area = () => null;
const noAreaNodes = [...fallbackNodes];
let none;
for (let i = 0; i < 1000 && none === undefined; i++) none = api.areaPlan(noAreaNodes, high, at, Date.now() + 2000);
assert.strictEqual(none, null);
console.log("neither area reachable: no intermediate path hop");

let testNow = 1000000;
const realNow = Date.now;
Date.now = () => testNow;
const tickLogs = [], castLooks = [];
let tickLook = { yaw: 0, pitch: 0 }, heldSlot = 4;
const aim = { x: 374.5, y: 117, z: 491.5 };
const savedHop = { dx: high.x - aim.x, dy: high.y - aim.y, dz: high.z - aim.z, yaw: 180, pitch: 28, gain: 999 };
global.script = { get: key => key === "hookHops" ? JSON.stringify([savedHop]) : null, set() {} };
global.world = { code: p => at(p.x, p.y, p.z) };
global.player = {
  pos: () => high, onGround: () => true, itemBySkyblockId: () => 4,
  heldItemSlot: () => heldSlot, setHeldItemSlot: s => { heldSlot = s; },
  fishingHook: () => null, motionX: () => 0, motionZ: () => 0,
  yaw: () => tickLook.yaw, pitch: () => tickLook.pitch,
  resetWASD() {}, rightClick: () => { castLooks.push({ ...tickLook }); return true; },
};
global.rotation = { pathFindStopRotation() {}, generalRotateToYawPitch: (yaw, pitch) => { tickLook = { yaw, pitch }; }, generalIsDone: () => true };
global.nav = { stop() {} };
const m3 = { exports: {} };
new Function("module", "exports", "require", instrumented)(m3, m3.exports, () => ({}));
const runner = m3.exports({ guardian: () => guardian, aimAt: () => aim, log: (k, s) => tickLogs.push(s), capture: a => { api = a; } });
const tickNodes = [high, { x: 384, y: 106, z: 520 }, guardian];
for (let i = 0; i < 500 && !castLooks.length; i++) { testNow += 50; runner.tick(tickNodes, high); }
assert.strictEqual(castLooks.length, 1, tickLogs.join("\n"));
assert(tickLogs.some(s => /keeper-side ground, chosen from loaded terrain/.test(s)), tickLogs.join("\n"));
assert(!tickLogs.some(s => /casting it, no search/.test(s)));
assert(api.aimedHop(high, castLooks[0], guardian, at, 1, false, false, tickNodes).hop.areaRank === 0);
console.log("normal tick flow: saved path hop cannot bypass keeper-area selection");
Date.now = realNow;

let snapshots = 0, solidCalls = 0;
const realSolid = scan.isSolid;
scan.isSolid = c => { solidCalls++; return realSolid(c); };
const m4 = { exports: {} };
new Function("module", "exports", "require", source)(m4, m4.exports, () => ({ reader: () => { snapshots++; return at; } }));
const bulkAreas = m4.exports.__areas(() => guardian, () => {});
let bulkReady = false;
for (let i = 0; i < 1000 && !bulkReady; i++) bulkReady = bulkAreas.tick(from, () => { throw new Error("per-block native read during area scan"); });
assert(bulkReady);
assert.strictEqual(snapshots, 1);
assert(solidCalls <= Object.keys(codes).length);
assert.strictEqual(bulkAreas.area({ x: 382.4, y: 125.5, z: 502.5 }, templeWalk)?.rank, 0);
console.log("landing scan: bulk snapshot only, block classifications cached once per code");
scan.isSolid = realSolid;
