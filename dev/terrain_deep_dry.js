// dry run of terrain.search on a made-up nucleus: a platform at y 105 with a hole in it, a cave 40 below whose tunnel
// runs 150 out to a goal at y 60, and a walkway on top running out the same way. prints "OK <name>" or "BAD <name>"
// usage: node terrain_deep_dry.js <terrain.js>
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const source = fs.readFileSync(process.argv[2], "utf8");
const PLATFORM = 105, CAVE = 64, TUNNEL = 60;
function solid(x, y, z) {
  if (y <= 30) return true;
  // the platform: a disc r 30 round the origin, a 3x3 hole 20 out east
  if (y === PLATFORM && Math.hypot(x, z) <= 30 && !(x >= 20 && x <= 22 && z >= -1 && z <= 1)) return true;
  // a walkway on top heading east, 60 long, ending in a cliff 45 over the tunnel's far end
  if (y === PLATFORM && x > 30 && x <= 90 && Math.abs(z) <= 1) return true;
  // the cave floor under the platform, and the tunnel running east from it
  if (y === CAVE - 1 && Math.hypot(x, z) <= 30) return true;
  if (y === CAVE - 1 && x > 30 && x <= 60 && Math.abs(z) <= 2) return true;
  if (y === TUNNEL - 1 && x > 60 && x <= 160 && Math.abs(z) <= 2) return true;
  return false;
}
// steps down from the cave floor to the tunnel at x 60
const solidAt = (x, y, z) => solid(x, y, z) || (y >= TUNNEL - 1 && y < CAVE - 1 && x > 56 && x <= 60 && Math.abs(z) <= 2 && y <= TUNNEL - 1 + (60 - x));
const code = (x, y, z) => (solidAt(x, y, z) ? 1 : 0);
global.scan = { codes: () => ({ air: 0, solid: 1, unknown: -1 }), isPassable: (c) => c === 0, isSolid: (c) => c === 1 };
const P = { x: 0.5, y: PLATFORM + 1, z: 0.5 };
global.player = { pos: () => ({ ...P }) };
global.world = {
  code: (p) => code(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)),
  blank: () => ({ recording: () => true, record() {}, chunkCount: () => 100, contains: () => true,
    window: (x0, y0, z0, sx, sy, sz) => { const out = new Array(sx * sy * sz); let i = 0; for (let y = 0; y < sy; y++) for (let z = 0; z < sz; z++) for (let x = 0; x < sx; x++) out[i++] = code(x0 + x, y0 + y, z0 + z); return out; } }),
};
function search(goal) {
  if (globalThis.__nucLobby) delete globalThis.__nucLobby.terrain;
  const m = { exports: {} };
  new Function("module", "exports", "require", source)(m, m.exports, () => ({}));
  m.exports.keep(() => {});
  const job = m.exports.search(P, goal, null, () => {});
  let res;
  while (!(res = job.step(1000)));
  const n = res.nodes;
  return { ...res, drop: n.reduce((mx, q, i) => (i ? Math.max(mx, n[i - 1].y - q.y) : mx), 0), low: Math.min(...n.map((q) => q.y)) };
}
let bad = 0;
const check = (name, ok, why) => { if (ok) console.log(`OK ${name}`); else { bad++; console.log(`BAD ${name}: ${why}`); } };

const deep = search({ x: 150.5, y: TUNNEL, z: 0.5 });
check("a goal 45 under the start is found down the hole and along the tunnel", deep.reached && deep.drop > 3 && deep.low === TUNNEL, JSON.stringify({ reached: deep.reached, drop: deep.drop, low: deep.low }));

// a goal on top, just short of the walkway's end: no reason to go down
const level = search({ x: 85.5, y: PLATFORM + 1, z: 0.5 });
check("a goal level with the start stays on top (no long drops)", level.reached && level.drop <= 3 && level.low === PLATFORM + 1, JSON.stringify({ reached: level.reached, drop: level.drop, low: level.low }));

// 10 under: not deep, so no long drops even though the hole is right there
const shallow = search({ x: 25.5, y: PLATFORM - 9, z: 30.5 });
check("a goal 10 under keeps drops to 3", shallow.drop <= 3, `drop ${shallow.drop}`);

// 25 under but past anything recorded: the deep search only gets as close as the tunnel's end, a guess, so the
// usual search's path along the top is taken (11-05 goblin ended in a pocket under the king this way)
const lost = search({ x: 230.5, y: PLATFORM - 24, z: 0.5 });
check("a deep goal neither search reaches keeps to the top", !lost.reached && !lost.deep && lost.drop <= 3 && lost.low === PLATFORM + 1, JSON.stringify({ reached: lost.reached, deep: lost.deep, drop: lost.drop, low: lost.low }));

// low and past anything recorded: the tunnel's end is 2 under the goal and closer than the top's, so it's taken
const lowLost = search({ x: 230.5, y: TUNNEL + 2, z: 0.5 });
check("a low goal past the recorded blocks takes the deep path toward it", !lowLost.reached && lowLost.deep && lowLost.low === TUNNEL, JSON.stringify({ reached: lowLost.reached, deep: lowLost.deep, low: lowLost.low }));

// cut off before either finishes: still the top path
const cut = (() => {
  if (globalThis.__nucLobby) delete globalThis.__nucLobby.terrain;
  const m = { exports: {} };
  new Function("module", "exports", "require", source)(m, m.exports, () => ({}));
  m.exports.keep(() => {});
  const job = m.exports.search(P, { x: 230.5, y: PLATFORM - 24, z: 0.5 }, null, () => {});
  job.step(1);
  job.stop();
  return job.step(0);
})();
check("stopped part way, a deep goal's answer is the usual search's", !!cut && !cut.deep && cut.nodes.every((q) => q.y >= PLATFORM + 1), JSON.stringify(cut && { deep: cut.deep, n: cut.nodes.length }));

console.log(bad ? `terrain deep: ${bad} BAD` : "terrain deep: all OK");
