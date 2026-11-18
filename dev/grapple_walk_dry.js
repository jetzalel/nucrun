// 11-14 m105AS live: a 413-look search planned 25 blocks short of the basin hop finished past it. walking the fixture
// walk at BPS (default 5) with 50ms ticks and 8 looks a call (as live), the area search has to cast on the way up
require("./fake_polinex");
const fs = require("fs"), zlib = require("zlib");
const repo = `${__dirname}/..`;
const fixture = JSON.parse(fs.readFileSync(`${repo}/dev/fixtures/jungle_grapple_m105AS.json`, "utf8"));
const data = zlib.gunzipSync(Buffer.from(fixture.gzip, "base64"));
global.scan = { codes: () => fixture.codes, isSolid: c => c > 0 && ![3, 14, 15, 16, 22].includes(c), isPassable: c => c === 0 || c === 14 || c === 16 || c === 22 || c === 3, blockHeight: c => c === 2 ? 0.5 : c === 4 ? 1.5 : c >= 5 && c <= 13 ? (c - 4) / 8 : 1 };
global.script = { get: () => null, set() {} }; global.on = () => {};
let vel = { x: 0, z: 0 };
global.player = { motionX: () => vel.x, motionZ: () => vel.z };
const at = (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); const [x0, y0, z0] = fixture.min, [x1, y1, z1] = fixture.max; if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) return -1; const c = data[((x - x0) * (y1 - y0 + 1) + y - y0) * (z1 - z0 + 1) + z - z0]; return c === 255 ? -1 : c; };
let src = fs.readFileSync(process.argv[2] || `${repo}/jungle_temple/grapple.js`, "utf8").replace("  let areaSearch = null;", "  let areaSearch = null; opts.capture({ areas, areaPlan });");
const m = { exports: {} }; let api;
new Function("module", "exports", "require", src)(m, m.exports, () => ({}));
const [gx, gy, gz] = fixture.guardian, guardian = { x: gx, y: gy, z: gz };
const logs = [];
m.exports({ guardian: () => guardian, aimAt: () => guardian, log: (k, s) => logs.push(`${k} ${s}`), capture: a => { api = a; } });
const walk = fixture.walks.basin.map(([x, y, z]) => ({ x, y, z }));
let ready = false; for (let i = 0; i < 100000 && !ready; i++) ready = api.areas.tick(walk[0], at);
let now = 5e9; const realNow = Date.now; Date.now = () => now;
const BPS = Number(process.env.BPS || 5);
// position along the walk
let seg = 0, p = { ...walk[0] };
for (let tick = 0; tick < 2000 && seg < walk.length - 1; tick++) {
  now += 50;
  let left = BPS * 0.05;
  const before = { ...p };
  while (left > 0 && seg < walk.length - 1) { const b = walk[seg + 1], d = Math.hypot(b.x - p.x, b.y - p.y, b.z - p.z); if (d <= left) { p = { ...b }; left -= d; seg++; } else { const k = left / d; p = { x: p.x + (b.x - p.x) * k, y: p.y + (b.y - p.y) * k, z: p.z + (b.z - p.z) * k }; left = 0; } }
  vel = { x: (p.x - before.x), z: (p.z - before.z) };
  const nodes = walk; // same array, like a travel segment
  const plan = api.areaPlan(nodes, { ...p, y: Math.floor(p.y + 0.01) }, at, now);
  if (plan) { console.log(`t=${(tick * 0.05).toFixed(2)}s at (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}): HOP lands (${plan.land.x.toFixed(1)}, ${plan.land.y.toFixed(1)}, ${plan.land.z.toFixed(1)}) gain ${plan.gain.toFixed(1)}s ${plan.area || ""}`); break; }
}
Date.now = realNow;
console.log(logs.filter(l => /no safe|not searching/.test(l)).slice(-6).join("\n"));
