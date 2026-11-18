require("./fake_polinex");
const fs = require("fs"), zlib = require("zlib");
// 11-14 m105AS: the walk comes out of the low basin at y104-106 below the y114 guardian floor (user's screenshot at
// 273,104,502); a hop up onto the y107 patch the walk crosses saves the climb. usage: <grapple.js> [old]
// old: GAP_CLIMB off and no walk aim targets, the code before (no hop from there)
const fixture = JSON.parse(fs.readFileSync(`${__dirname}/fixtures/jungle_grapple_m105AS.json`, "utf8"));
const data = zlib.gunzipSync(Buffer.from(fixture.gzip, "base64"));
global.scan = {
  codes: () => fixture.codes,
  isSolid: c => c > 0 && ![3, 14, 15, 16, 22].includes(c),
  isPassable: c => c === 0 || c === 14 || c === 16 || c === 22 || c === 3,
  blockHeight: c => c === 2 ? 0.5 : c === 4 ? 1.5 : c >= 5 && c <= 13 ? (c - 4) / 8 : 1,
};
global.script = { get: () => null, set() {} };
global.on = () => {};
global.player = { motionX: () => 0, motionZ: () => 0 };
function at(x, y, z) {
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
  const [x0, y0, z0] = fixture.min, [x1, y1, z1] = fixture.max;
  if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) return -1;
  const c = data[((x - x0) * (y1 - y0 + 1) + y - y0) * (z1 - z0 + 1) + z - z0];
  return c === 255 ? -1 : c;
}
const old = process.argv[3] === "old";
let source = fs.readFileSync(process.argv[2], "utf8").replace("  let areaSearch = null;", "  let areaSearch = null; opts.capture({ areas, areaPlan });");
if (old) source = source.replace("const GAP_CLIMB = 3;", "const GAP_CLIMB = 99;").replace("const WALK_AIM_TARGETS = 6;", "const WALK_AIM_TARGETS = 0;");
const m = { exports: {} };
let api;
new Function("module", "exports", "require", source)(m, m.exports, () => ({}));
const [gx, gy, gz] = fixture.guardian, guardian = { x: gx, y: gy, z: gz };
m.exports({ guardian: () => guardian, aimAt: () => guardian, log() {}, capture: a => { api = a; } });
const walk = fixture.walks.basin.map(([x, y, z]) => ({ x, y, z }));
let ready = false;
for (let i = 0; i < 100000 && !ready; i++) ready = api.areas.tick(walk[0], at);
const from = { x: 272.4, y: 106, z: 503.5 };
let i0 = 0;
walk.forEach((n, j) => { if (Math.hypot(n.x - from.x, n.z - from.z) < Math.hypot(walk[i0].x - from.x, walk[i0].z - from.z)) i0 = j; });
const nodes = [from].concat(walk.slice(i0 + 1));
let plan;
for (let k = 0; k < 5000; k++) { plan = api.areaPlan(nodes, from, at, 1e9 + k); if (plan !== undefined) break; }
if (plan) console.log(`hop from (272.4, 106, 503.5): lands (${plan.land.x.toFixed(1)}, ${plan.land.y.toFixed(1)}, ${plan.land.z.toFixed(1)}) on ${plan.area}, gain ${plan.gain.toFixed(1)}s`);
else console.log("no hop from (272.4, 106, 503.5)");
