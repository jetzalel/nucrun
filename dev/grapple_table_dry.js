require("./fake_polinex");
const fs = require("fs"), assert = require("assert"), zlib = require("zlib"), path = require("path");
// the shipped hop table against two lobbies' captures: m105BP (its own real walks) and m68CN (56 east, 18 north)
const table = require("../jungle_temple/hoptable.js");
assert(table.hops.length >= 100, `only ${table.hops.length} shipped hops`);
assert(table.lobbies.length >= 3);
const lobbyNames = new Set(table.lobbies.map((l) => l.split("_")[0]));
console.log(`table: ${table.hops.length} hops from ${lobbyNames.size} lobbies (${table.lobbies.length} captures)`);

function fixture(file) {
  const f = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", file), "utf8"));
  const data = zlib.gunzipSync(Buffer.from(f.gzip, "base64"));
  const [x0, y0, z0] = f.min, [x1, y1, z1] = f.max;
  f.at = (x, y, z) => {
    if (x < x0 || x > x1 || y < y0 || y > y1 || z < z0 || z > z1) return -1;
    const c = data[((x - x0) * (y1 - y0 + 1) + y - y0) * (z1 - z0 + 1) + z - z0];
    return c === 255 ? -1 : c;
  };
  return f;
}
const m105 = fixture("jungle_grapple_m105BP.json"), m68 = fixture("jungle_grapple_areas.json");
global.scan = {
  codes: () => m105.codes,
  isSolid: c => c > 0 && ![3, 14, 15, 16, 22].includes(c),
  isPassable: c => c === 0 || c === 14 || c === 16 || c === 22 || c === 3,
  blockHeight: c => c === 2 ? 0.5 : c === 4 ? 1.5 : c >= 5 && c <= 13 ? (c - 4) / 8 : 1,
};
global.script = { get: () => null, set() {} };
global.on = () => {};
global.player = { motionX: () => 0, motionZ: () => 0 };
const source = fs.readFileSync(process.argv[2], "utf8").replace("  let areaSearch = null;", "  let areaSearch = null; opts.capture({ areas, areaPlan, aimedHop });");
let now = 1e6;
Date.now = () => now;

function lobby(guardian, at, withTable = true, scanTicks = 1000) {
  const m = { exports: {} };
  let api, looks = 0;
  const g = { at: guardian };
  new Function("module", "exports", "require", source)(m, m.exports, (n) => (n === "./hoptable" && withTable ? table : {}));
  m.exports({ guardian: () => g.at, aimAt: () => g.at, log() {}, capture: (a) => { api = a; } });
  const aimed = api.aimedHop;
  let ready = false;
  for (let i = 0; i < scanTicks && !ready; i++) ready = api.areas.tick({ x: guardian.x + 40, y: guardian.y, z: guardian.z + 40 }, at);
  return {
    api,
    ready,
    g,
    plan(p, nodes, tableOnly = false) {
      let got;
      for (let k = 0; k < 400 && got === undefined; k++) { now += 50; got = api.areaPlan(nodes, p, at, now, tableOnly); }
      now += 1000;
      return got;
    },
  };
}

const P = (a) => a.map(([x, y, z]) => ({ x, y, z }));
const g105 = { x: m105.guardian[0], y: m105.guardian[1], z: m105.guardian[2] };
const south = P(m105.walks.south);
const L105 = lobby(g105, m105.at);
// the stair foot on the south walk: the table hops from there onto the guardian's floor
const foot = south.findIndex((p) => p.y === 114 && p.x < 338 && p.x > 334);
const fromFoot = L105.plan(south[foot], south.slice(foot).concat([g105]));
assert(fromFoot && fromFoot.key === "table", `stair foot: ${JSON.stringify(fromFoot)}`);
assert(Math.hypot(fromFoot.land.x - g105.x, fromFoot.land.z - g105.z) <= 7 && Math.abs(fromFoot.land.y - g105.y) <= 1);
console.log(`m105BP stair foot: a shipped hop onto the guardian's floor, ~${fromFoot.gain.toFixed(1)}s quicker`);

// the same spot relative to m68CN's guardian, with m68CN's own blocks
const g68 = { x: 377.5, y: 113, z: 493.5 };
const shift = (p) => ({ x: p.x - g105.x + g68.x, y: p.y - g105.y + g68.y, z: p.z - g105.z + g68.z });
const L68 = lobby(g68, m68.at);
const foot68 = shift(south[foot]);
const fromFoot68 = L68.plan(foot68, [foot68, shift({ x: 329.5, y: 112, z: 544.2 }), shift({ x: 321.4, y: 108, z: 528.9 }), shift({ x: 319.6, y: 114.5, z: 522.1 }), g68]);
assert(fromFoot68 && fromFoot68.key === "table", `m68CN stair foot: ${JSON.stringify(fromFoot68)}`);
console.log(`m68CN stair foot: the same shipped hop, ~${fromFoot68.gain.toFixed(1)}s quicker`);

// chained: off the y138 ledge the first hop may land where a shipped hop starts
const start = table.hops.find((h) => !h[9]);
const startAt = { x: Math.floor(g105.x) + start[0] + 0.5, y: g105.y + start[1], z: Math.floor(g105.z) + start[2] + 0.5 };
assert.strictEqual(L105.api.areas.area(startAt, south)?.name, "a shipped hop's start");
const ledge = south.findIndex((p) => p.y === 138 && p.z < 568);
const off = L105.plan(south[ledge], south.slice(ledge).concat([g105]));
// 11-18 table on the fitted physics: the ledge hop's best landing is the island the walk crosses (~9.8s), no start there
assert(off && off.areaRank <= 1 && off.gain >= 6, `ledge: ${off && off.area} ${off && off.gain}`);
console.log(`m105BP ledge: first hop onto ${off.area}, ~${off.gain.toFixed(1)}s quicker counting the second`);

// no table shipped: the search still works as before
const bare = lobby(g105, m105.at, false);
const bareFoot = bare.plan(south[foot], south.slice(foot).concat([g105]));
assert(!bareFoot || bareFoot.key !== "table");
console.log("without the table: no shipped hops, the fan as before");

// before the landing scan is done (9-15s on a lobby's first trip) shipped hops still go, judged by the guardian's floor
const early = lobby(g105, m105.at, true, 1);
assert(!early.ready && early.api.areas.current(), "one tick should leave the scan running");
const earlyFoot = early.plan(south[foot], south.slice(foot).concat([g105]), true);
assert(earlyFoot && earlyFoot.key === "table" && /before the landing scan/.test(earlyFoot.area), `early stair foot: ${JSON.stringify(earlyFoot)}`);
assert(Math.hypot(earlyFoot.land.x - g105.x, earlyFoot.land.z - g105.z) <= 7 && Math.abs(earlyFoot.land.y - g105.y) <= 1.1);
// the 11-18 table has several hops from the stair foot: the same landing is what counts
assert(Math.hypot(earlyFoot.land.x - fromFoot.land.x, earlyFoot.land.z - fromFoot.land.z) <= 1, "early and scanned picks should land the same");
console.log(`m105BP stair foot before the scan: the shipped hop still goes, ~${earlyFoot.gain.toFixed(1)}s quicker`);
const noneNear = early.plan(south[0], south.concat([g105]), true);
assert(noneNear === null, `no shipped hop near the walk's start, got ${JSON.stringify(noneNear)}`);
let fanned = 0;
for (const q of south) { const r = early.plan(q, south.slice(south.indexOf(q)).concat([g105]), true); if (r && r.key !== "table") fanned++; }
assert.strictEqual(fanned, 0, "before the scan only shipped hops may be cast");
console.log("before the scan: nothing but shipped hops, none where the table has none");
// a kept scan from a lobby whose temple sits close by is not this lobby's: no shipped hops off its goal
early.g.at = { x: g105.x + 30, y: g105.y, z: g105.z };
assert.strictEqual(early.api.areas.current(), null);
console.log("a scan kept from another lobby's guardian is not used");

// m29AE (11-13 10:28 live, not one of the table's captures when it was made): the real walk in, before the scan
const m29 = fixture("jungle_grapple_m29AE.json");
const g29 = { x: m29.guardian[0], y: m29.guardian[1], z: m29.guardian[2] };
const north = P(m29.walks.north), cast29 = { x: 258.83, y: 109, z: 579.11 };
const pre29 = lobby(g29, m29.at, true, 1);
assert(!pre29.ready);
let firstAt = -1, first = null;
for (let i = 0; i < north.length - 1 && firstAt < 0; i++) {
  const r = pre29.plan(north[i], north.slice(i), true);
  if (r) { firstAt = i; first = r; }
}
assert(first && first.key === "table", "m29AE: a shipped hop should go on the live walk before the scan finishes");
assert(Math.hypot(first.land.x - g29.x, first.land.z - g29.z) <= 7 && Math.abs(first.land.y - g29.y) <= 1.1);
const ahead = Math.hypot(north[firstAt].x - cast29.x, north[firstAt].z - cast29.z);
console.log(`m29AE live walk before the scan: shipped hop from (${north[firstAt].x.toFixed(1)}, ${north[firstAt].y}, ${north[firstAt].z.toFixed(1)}), ${ahead.toFixed(1)} before the live cast, ~${first.gain.toFixed(1)}s quicker`);

// m79P (11-17 15:03 live, user: "we could grapple from here"): its own outer ground, before the scan and after
const m79 = fixture("jungle_grapple_m79P.json");
const g79 = { x: m79.guardian[0], y: m79.guardian[1], z: m79.guardian[2] };
const east = P(m79.walks.east), here79 = { x: 409.408, y: 117, z: 399.25 };
// the user's screenshot spot, 1.45 off where the macro's walk stopped
east.push(here79);
for (const [what, L] of [["before the scan", lobby(g79, m79.at, true, 1)], ["after the scan", lobby(g79, m79.at)]]) {
  let r = null, at = -1;
  for (let i = 0; i < east.length && !r; i++) { r = L.plan(east[i], east.slice(i).concat([g79]), what === "before the scan"); at = i; }
  // before the scan only shipped hops go and none starts on this walk's line; whatever does go has to chain all the way
  if (!r && what === "before the scan") { console.log(`m79P ${what}: no shipped hop on this walk`); continue; }
  assert(r && r.areaRank === 0, `m79P ${what}: ${JSON.stringify(r)}`);
  console.log(`m79P outer ground ${what}: ${r.key === "table" ? "shipped" : "searched"} hop from (${east[at].x.toFixed(1)}, ${east[at].y}, ${east[at].z.toFixed(1)}) onto ${r.area} ~(${r.land.x.toFixed(1)}, ${r.land.y.toFixed(1)}, ${r.land.z.toFixed(1)}), ~${r.gain.toFixed(1)}s quicker`);
  // the chain goes on: from that landing a shipped hop takes over
  let land = { x: r.land.x, y: Math.round(r.land.y), z: r.land.z };
  for (let hop = 2; hop <= 3 && Math.hypot(land.x - g79.x, land.z - g79.z) > 7; hop++) {
    const next = L.plan(land, [land, g79], what === "before the scan");
    assert(next && next.key === "table" && next.areaRank === 0, `m79P ${what} hop ${hop} from ${JSON.stringify(land)}: ${JSON.stringify(next)}`);
    console.log(`m79P ${what}: hop ${hop} shipped, lands ~(${next.land.x.toFixed(1)}, ${next.land.y.toFixed(1)}, ${next.land.z.toFixed(1)})`);
    land = { x: next.land.x, y: Math.round(next.land.y), z: next.land.z };
  }
  assert(Math.hypot(land.x - g79.x, land.z - g79.z) <= 7, `m79P ${what}: chain ended at ${JSON.stringify(land)}`);
}
