require("./fake_polinex");
const fs = require("fs"), assert = require("assert"), zlib = require("zlib");
// 11-12 m105BP: the temple is 56 west of m68CN's and the walks come in from the east (low, y99) and the south (a y138
// ledge), not down m68CN's stairs; both real walks are in the fixture
const fixture = JSON.parse(fs.readFileSync(`${__dirname}/fixtures/jungle_grapple_m105BP.json`, "utf8"));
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
  const [x0, y0, z0] = fixture.min, [x1, y1, z1] = fixture.max;
  if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) return -1;
  const c = data[((x - x0) * (y1 - y0 + 1) + y - y0) * (z1 - z0 + 1) + z - z0];
  return c === 255 ? -1 : c;
}
const P = a => a.map(([x, y, z]) => ({ x, y, z }));
const [gx, gy, gz] = fixture.guardian, guardian = { x: gx, y: gy, z: gz };
const south = P(fixture.walks.south), east = P(fixture.walks.east);
const source = fs.readFileSync(process.argv[2], "utf8").replace("  let areaSearch = null;", "  let areaSearch = null; opts.capture({ areas, areaPlan });");
const m = { exports: {} };
let api;
new Function("module", "exports", "require", source)(m, m.exports, () => ({}));
m.exports({ guardian: () => guardian, aimAt: () => guardian, log() {}, capture: a => { api = a; } });

const island = { x: 322.5, y: 108, z: 532.5 }, offRoute = { x: 341.5, y: 111, z: 512.5 };
for (const [name, from] of [["east", east[0]], ["south", south[0]]]) {
  let ready = false;
  for (let i = 0; i < 1000 && !ready; i++) ready = api.areas.tick(from, at);
  assert(ready);
  for (const walk of [south, east]) {
    assert.strictEqual(api.areas.area(island, walk)?.rank, 1, `${name}: the island every walk crosses lands`);
    assert.strictEqual(api.areas.area(offRoute, walk), null, `${name}: a patch no walk crosses does not`);
  }
}
console.log("m105BP: the island both walks cross is a landing area from either side; the patch off the walk is not");

let now = 1e6;
const realNow = Date.now;
Date.now = () => now;
function plan(walk, i) {
  const p = walk[i], nodes = walk.slice(i).concat([guardian]);
  let got;
  for (let k = 0; k < 400 && got === undefined; k++) { now += 50; got = api.areaPlan(nodes, p, at, now); }
  now += 1000;
  return got;
}
const ledge = south.findIndex(p => p.y === 138 && p.z < 568);
const fromLedge = plan(south, ledge);
assert(fromLedge && fromLedge.gain >= 6, `the y138 ledge hop: ${JSON.stringify(fromLedge)}`);
console.log(`m105BP south: off the y138 ledge onto ${fromLedge.area}, ~${fromLedge.gain.toFixed(1)}s quicker than the walk`);
let eastHop = null;
for (let i = 0; i < east.length && !eastHop; i++) if (east[i].x < 372 && east[i].x > 360) eastHop = plan(east, i);
assert(eastHop && eastHop.areaRank === 1, `the east walk's hop: ${JSON.stringify(eastHop)}`);
console.log(`m105BP east: up the ramp onto ${eastHop.area}, ~${eastHop.gain.toFixed(1)}s quicker`);
Date.now = realNow;

const m5 = { exports: {} };
new Function("module", "exports", "require", source)(m5, m5.exports, () => ({}));
const tripLogs = [];
let first, second;
m5.exports({ guardian: () => guardian, aimAt: () => guardian, log: (k, s) => tripLogs.push(s), capture: a => { first = a; } });
for (let i = 0; i < 1000 && !first.areas.tick(south[0], at); i++);
m5.exports({ guardian: () => guardian, aimAt: () => guardian, log: (k, s) => tripLogs.push(s), capture: a => { second = a; } });
assert(second.areas.tick(south[0], () => { throw new Error("second trip scanned again"); }));
assert.strictEqual(second.areas.area(island, south)?.rank, 1);
assert(tripLogs.some(s => /landing areas kept from an earlier trip this lobby/.test(s)), tripLogs.join("\n"));
console.log("m105BP: the next trip in the lobby has its landing areas at once");
