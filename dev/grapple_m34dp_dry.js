require("./fake_polinex");
const fs = require("fs"), assert = require("assert"), zlib = require("zlib");
// 11-18 02:39 m34DP: the walk to the guardian passed three spots the shipped table hops from (16.6s 337,122,528;
// 19.5s 323,119,522, the user's screenshot; 20.9-22.4s 316..310) and cast none: the search looked hops up ~5 ahead of
// us and planned from 2 over the stair floor. this drives the module's own search along that live walk, tick by tick
// usage: node grapple_m34dp_dry.js <jungle_temple/grapple.js> [scanned]
const fixture = JSON.parse(fs.readFileSync(`${__dirname}/fixtures/jungle_grapple_m34DP.json`, "utf8"));
const data = zlib.gunzipSync(Buffer.from(fixture.gzip, "base64"));
const [x0, y0, z0] = fixture.min, [x1, y1, z1] = fixture.max;
const at = (x, y, z) => (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1 ? -1 : ((c) => (c === 255 ? -1 : c))(data[((x - x0) * (y1 - y0 + 1) + y - y0) * (z1 - z0 + 1) + z - z0]));
global.scan = {
  codes: () => fixture.codes,
  isSolid: c => c > 0 && ![3, 14, 15, 16, 22].includes(c),
  isPassable: c => c === 0 || c === 14 || c === 16 || c === 22 || c === 3,
  blockHeight: c => c === 2 ? 0.5 : c === 4 ? 1.5 : c >= 5 && c <= 13 ? (c - 4) / 8 : 1,
};
global.script = { get: () => null, set() {} };
global.on = () => {};
let motion = { x: 0, z: 0 };
global.player = { motionX: () => motion.x, motionZ: () => motion.z };
let now = 1e6;
Date.now = () => now;
const scanned = process.argv[3] === "scanned";
const g = { x: fixture.guardian[0], y: fixture.guardian[1], z: fixture.guardian[2] };
const source = fs.readFileSync(process.argv[2], "utf8").replace("  let areaSearch = null;", "  let areaSearch = null; opts.capture({ areas, areaPlan });");
const m = { exports: {} };
let api;
new Function("module", "exports", "require", source)(m, m.exports, (n) => (n === "./hoptable" ? require("../jungle_temple/hoptable.js") : {}));
m.exports({ guardian: () => g, aimAt: () => g, log() {}, capture: (a) => { api = a; } });
let ready = false;
for (let i = 0; i < (scanned ? 50000 : 1) && !ready; i++) ready = api.areas.tick({ x: 340, y: 120, z: 530 }, at);
assert(scanned ? ready : !ready, "scan state");
const walk = fixture.walk.map(([t, x, y, z, gr]) => ({ t, x, y, z, gr }));
// the walk's nodes: its own path every ~1s, then the guardian
const nodes = walk.filter((w, i) => i % 20 === 0).map((w) => ({ x: w.x, y: w.y, z: w.z })).concat([g]);
let got = null, prev = walk[0];
for (const w of walk) {
  now = 1e6 + w.t * 1000;
  motion = { x: w.x - prev.x, z: w.z - prev.z };
  prev = w;
  if (!w.gr) continue;
  const p = { x: w.x, y: Math.round(w.y * 2) / 2, z: w.z };
  const plan = api.areaPlan(nodes, p, at, now, !scanned);
  if (plan) { got = { ...plan, t: w.t, from: p }; break; }
}
const f = (q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
console.log(got ? `${scanned ? "scanned" : "before the scan"}: hop at ${got.t.toFixed(2)}s from ${f(got.from)} (${got.area}), lands ${f(got.land)}, ${got.gain.toFixed(1)}s quicker` : `${scanned ? "scanned" : "before the scan"}: no hop along the walk`);
