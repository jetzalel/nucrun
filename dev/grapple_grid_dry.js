require("./fake_polinex");
const fs = require("fs"), assert = require("assert"), zlib = require("zlib");
// the look grid along real walks to the guardian (user 11-19: "we're overcomplicating the grapple hook"): every look
// round the walk's heading, scored by the walk it skips. m193A's two 13:00 walks cast nothing live (no table, and the
// stairs weren't a landing area); m34DP's 02:39 walk passed three hops
// usage: node grapple_grid_dry.js <jungle_temple/grapple.js> <m193A|m34DP> [trip]
const name = process.argv[3], trip = process.argv[4] || "0";
const fixture = JSON.parse(fs.readFileSync(`${__dirname}/fixtures/jungle_grapple_${name}.json`, "utf8"));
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
// SLOW_US: each hook flight costs that much of the clock and each landing flight 8x it, as on the live engine
// (11-19 14:03: ~110-260us a direction where hooks stop at once, ~7ms where most looks fly a landing)
let now = 1e6, tickNow = 1e6;
const SLOW = +(process.env.SLOW_US || 0) / 1000;
globalThis.__slow = (k) => { tickNow += SLOW * k; };
Date.now = () => (SLOW ? tickNow : now);
const g = { x: fixture.guardian[0], y: fixture.guardian[1], z: fixture.guardian[2] };
const source = fs.readFileSync(process.argv[2], "utf8").replace("  let gridSearch = null;", "  let gridSearch = null; opts.capture({ gridPlan });")
  .replace("function hookPath(eye, yaw, pitch, codeAt0, maxTicks, vel = null) {", "function hookPath(eye, yaw, pitch, codeAt0, maxTicks, vel = null) { globalThis.__slow(1);")
  .replace("function fly(feet, v0, codeAt, lift = JUMP_LIFT) {", "function fly(feet, v0, codeAt, lift = JUMP_LIFT) { globalThis.__slow(8);");
assert(source.includes("opts.capture"), "grid search hook");
const m = { exports: {} };
let api;
const lines = [];
new Function("module", "exports", "require", source)(m, m.exports, () => ({}));
m.exports({ guardian: () => g, aimAt: () => g, log: (k, msg) => lines.push(`${k} ${msg}`), capture: (a) => { api = a; } });
// a walk given as bare [x, y, z] points (the older fixtures) is timed at 5 b/s along them, all on the ground
const raw = fixture.walks ? fixture.walks[trip] : fixture.walk;
let walk;
if (raw[0].length === 3) {
  let t = 0;
  walk = raw.map(([x, y, z], i) => ((t += i ? Math.hypot(x - raw[i - 1][0], z - raw[i - 1][2]) / 5 : 0), { t, x, y, z, gr: 1 }));
  // the older walks stop short of the guardian: walk on to it
  const e = walk[walk.length - 1], gd = { x: fixture.guardian[0], y: fixture.guardian[1], z: fixture.guardian[2] }, n = Math.ceil(Math.hypot(gd.x - e.x, gd.z - e.z) / 1);
  for (let k = 1; k <= n; k++) walk.push({ t: e.t + (k * Math.hypot(gd.x - e.x, gd.z - e.z)) / n / 5, x: e.x + ((gd.x - e.x) * k) / n, y: k === n ? gd.y : e.y, z: e.z + ((gd.z - e.z) * k) / n, gr: k === n ? 1 : 0 });
} else walk = raw.map(([t, x, y, z, gr]) => ({ t, x, y, z, gr }));
const tEnd = walk[walk.length - 1].t;
// the walk's nodes: its own path every ~1s, then the guardian
const nodes = walk.filter((w, i) => raw[0].length === 3 ? w.gr : i % Math.max(1, Math.round(1 / (walk[1].t - walk[0].t))) === 0).map((w) => ({ x: w.x, y: w.y, z: w.z })).concat([g]);
// after a hop the walk goes on from the live walk's point nearest the landing, as a fresh walk would from there
const f = (q) => `(${q.x.toFixed(1)}, ${q.y.toFixed(1)}, ${q.z.toFixed(1)})`;
const hops = [];
let worst = 0, prev = walk[0], cpu = 0n, searches = 0, i = 0, shift = 0;
for (; i < walk.length; i++) {
  const w = walk[i];
  now = tickNow = 1e6 + (w.t + shift) * 1000;
  motion = { x: (w.x - prev.x) / 2, z: (w.z - prev.z) / 2 };
  prev = w;
  if (!w.gr) continue;
  const p = { x: w.x, y: Math.round(w.y * 2) / 2, z: w.z };
  // game ticks between the walk's samples (0.1s apart), so a slow search gets the ticks it would live
  const c0 = process.hrtime.bigint();
  let plan;
  for (let k = 0, n = Math.max(1, Math.round((walk[Math.min(i + 1, walk.length - 1)].t - w.t) / 0.05)); k < n && !plan; k++) {
    now = tickNow = 1e6 + (w.t + shift + k * 0.05) * 1000;
    plan = api.gridPlan(nodes, p, at, now);
    worst = Math.max(worst, tickNow - now);
  }
  cpu += process.hrtime.bigint() - c0;
  if (plan === null) searches++;
  if (!plan) continue;
  searches++;
  hops.push({ ...plan, t: w.t, from: p });
  let j = i, best = Infinity;
  for (let k = i; k < walk.length; k++) { const d = Math.hypot(walk[k].x - plan.land.x, walk[k].y - plan.land.y, walk[k].z - plan.land.z); if (d < best) { best = d; j = k; } }
  // the hop itself takes about what the model priced it at
  shift += walk[i].t + (plan.saves / 5 - plan.gain) - walk[j].t;
  i = j;
  prev = walk[j];
}
for (const l of lines) console.log(l);
for (const h of hops) {
  const c = h.cast;
  console.log(`${name} trip ${trip}: hop at ${h.t.toFixed(2)}s (${(tEnd - h.t).toFixed(1)}s of walk left) from ${f(h.from)}, yaw ${c.yaw.toFixed(1)} pitch ${c.pitch.toFixed(1)}${c.reel ? ` reel ${c.reel}` : ""}, lands ${f(h.land)} ${Math.hypot(h.land.x - g.x, h.land.z - g.z).toFixed(1)} from the guardian, skips ${h.saves.toFixed(0)} blocks, ${h.gain.toFixed(1)}s quicker`);
}
console.log(`${name} trip ${trip}: ${hops.length} hop(s) along the ${tEnd.toFixed(1)}s walk, ${hops.reduce((a, h) => a + h.gain, 0).toFixed(1)}s saved; ${searches} searches, ${(Number(cpu) / 1e6 / Math.max(1, searches)).toFixed(0)}ms of cpu each${SLOW ? `; worst tick ${worst.toFixed(1)}ms` : ""}`);
