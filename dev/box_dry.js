// crystal.js alone on a voxel world: an 11x13x11 barrier box on a stone floor, found from a fake structure scanner
// point. scenarios (argv[3]): ground (walk spots, standing aims), roof (roof spots + a warp landing), below (a box
// floating 3 up: only spots under it reach, by jump), unloaded (estimate spots), moved (scanner point off by 3),
// high (box 7 up: only a jump reaches), shown (crystal blocks inside), wall (a wall between you and the near face),
// ledge (a raised ledge in front of the box and a pit to its west, priced by a fake nav.distances: the shortest walk
// wins, unreachable spots drop), farair (the box reads as plain air, like the precursor's from the nucleus: an
// estimate, not a search), border (the box straddles a chunk border: barriers on one side, plain air on the
// unloaded side, which only blockState reports as not loaded: an estimate, not a search)
const fakePolinex = require("./fake_polinex");
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
const mode = process.argv[3] || "ground";
const blocks = new Map();
const key = (x, y, z) => `${x},${y},${z}`;
const set = (x, y, z, id) => blocks.set(key(x, y, z), id);
const MIN = { x: 100, y: mode === "below" ? 64 : mode === "high" ? 67 : 61, z: 200 };
const FLOOR_Y = 60;
for (let x = 80; x <= 130; x++) for (let z = 180; z <= 230; z++) set(x, FLOOR_Y, z, "minecraft:stone");
for (let x = 0; x < 11; x++) for (let y = 0; y < 13; y++) for (let z = 0; z < 11; z++) set(MIN.x + x, MIN.y + y, MIN.z + z, "minecraft:barrier");
if (mode === "shown") for (let y = 3; y < 10; y++) set(MIN.x + 5, MIN.y + y, MIN.z + 5, "minecraft:lime_stained_glass");
if (mode === "ledge") {
  for (let x = 100; x <= 110; x++) for (let z = 196; z <= 199; z++) set(x, 61, z, "minecraft:stone");
  for (let x = 80; x <= 99; x++) for (let z = 180; z <= 230; z++) blocks.delete(key(x, FLOOR_Y, z));
  for (let x = 92; x <= 99; x++) for (let z = 196; z <= 214; z++) set(x, 57, z, "minecraft:stone");
}
// walk cost: 1.3 a block flat plus 2 a block of height; the pit west of the box can't be walked to
global.nav = { distances: (from, targets) => targets.map((t) => (t.x < 100 && t.y < FLOOR_Y ? -1 : Math.hypot(t.x - from.x, t.z - from.z) * 1.3 + Math.abs(t.y - from.y) * 2)) };
if (mode === "wall") for (let x = 95; x <= 115; x++) for (let y = 61; y <= 66; y++) set(x, y, 198, "minecraft:stone");
const unloaded = mode === "unloaded";
const farAir = mode === "farair";
const notLoaded = (z) => mode === "border" && z >= 206;
let now = 1e6; Date.now = () => now;
const pos = { x: 105.5, y: 61, z: 190.5 };
let predictedStop = null;
global.world = {
  blockAt: (x, y, z) => (unloaded ? "minecraft:void_air" : farAir || notLoaded(z) ? "minecraft:air" : blocks.get(key(x, y, z)) || "minecraft:air"),
  blockState: (p) => (notLoaded(p.z) ? null : {}),
  isSolid: (p) => !unloaded && !!blocks.get(key(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))),
  eyePos: () => ({ x: pos.x, y: pos.y + 1.62, z: pos.z }),
};
const scannerOff = mode === "moved" ? 3 : 0;
global.skyblock = { chStructures: () => [{ name: "Goblin Queen", x: MIN.x + 2 + scannerOff, y: MIN.y - 4, z: MIN.z + 2 }] };
global.player = { pos: () => ({ ...pos }), x: () => pos.x, y: () => pos.y, z: () => pos.z, onGround: () => true, predictStop: () => predictedStop };
function load(f) { const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {} }; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "") + ".js")); return m.exports; }
const C = load("crystal.js");

const out = [];
const check = (ok, what) => out.push(`${ok ? "ok  " : "BAD "} ${what}`);
const found = C.findBox("Amber");
out.push(`findBox: ${found.box ? C.describeBox(found.box) : "none"} - ${found.why}`);
if (unloaded || farAir || mode === "border") {
  check(found.box && found.box.from === "estimate", "unloaded box comes back as an estimate");
  const plan = C.planSpots(found.box, { roof: true });
  out.push(`spots: ${plan.spots.map(C.describeSpot).join(" | ")}`);
  check(plan.estimate && plan.spots[0].roof && plan.spots[0].support.y === MIN.y + 12, "estimate offers a roof landing first");
} else {
  check(found.box && found.box.min.x === MIN.x && found.box.min.y === MIN.y && found.box.min.z === MIN.z, "box min found");
  check(found.box.from === "barriers", "box checked against the barriers");
  const sh = C.shown(found.box);
  check(sh === (mode === "shown"), `shown() = ${sh}`);
  const plan = C.planSpots(found.box, { roof: mode === "roof", preferRoof: mode === "roof" ? 20 : 0 });
  out.push(`planned ${plan.spots.length} spots in ${plan.ms}ms; best: ${plan.spots.slice(0, 3).map(C.describeSpot).join(" | ")}`);
  const best = plan.spots[0];
  check(!!best, "a spot exists");
  if (mode === "roof") check(best.roof && best.feet.y === MIN.y + 13 && !best.jump, "roof spot first, standing on the box");
  if (mode === "ground" || mode === "shown" || mode === "moved") {
    check(!best.roof && best.feet.z < MIN.z && best.feet.y === FLOOR_Y + 1, "ground spot on our (-z) side");
    check(!best.jump, "reaches standing");
  }
  if (mode === "high") check(best.jump, "high box: claimed with a jump");
  if (mode === "below") check(best.jump || best.feet.y === FLOOR_Y + 1, "below box: reachable spot found");
  if (mode === "ledge") {
    check(plan.priced > 0, `ground spots priced by the walk (${plan.priced})`);
    check(best.feet.y === 62 && best.feet.z >= 196 && best.feet.z < 200, "the ledge in front of the box, not the pit beside it");
    check(!plan.spots.slice(0, plan.priced).some((s) => s.feet.x < 100 && s.feet.y < FLOOR_Y + 1), "no pit spot among the priced ones (unreachable dropped, unpriced behind)");
  }
  if (mode === "wall") check(best.feet.z > 198 || best.feet.x < 95 || best.feet.x > 115, "wall: spot not behind the wall");
  for (const s of plan.spots.slice(0, 20)) {
    if (!s.aim) continue;
    const eye = { x: s.feet.x, y: s.feet.y + 1.62 + (s.jump ? 1.25 : 0), z: s.feet.z };
    if (s.aim.dist > C.REACH + 1e-9) check(false, `spot ${C.describeSpot(s)} past reach`);
    if (!C.inBox(found.box, s.aim.cell.x, s.aim.cell.y, s.aim.cell.z)) check(false, `aim outside the box ${C.describeSpot(s)}`);
    void eye;
  }
  // stand on the best spot: reachNow agrees
  Object.assign(pos, { x: best.feet.x, y: best.feet.y, z: best.feet.z });
  const r = C.reachNow(found.box);
  check(!!r && r.jump === best.jump, `reachNow from the best spot (${r ? (r.jump ? "jump" : "standing") : "none"})`);
  if (mode === "ground") {
    predictedStop = { ...pos };
    check(!!C.reachNow(found.box, { coasting: true }), "settled stop on this floor is in reach");
    predictedStop = null;
    check(!C.reachNow(found.box, { coasting: true }), "unsettled coast is not in reach");
    predictedStop = { ...pos, y: pos.y - 1 };
    check(!C.reachNow(found.box, { coasting: true }), "stop below this floor is not in reach");
  }
  // far away: not in reach
  Object.assign(pos, { x: 105.5, y: 61, z: 185.5 });
  check(!C.reachNow(found.box), "15 out: not in reach");
}
console.log(out.join("\n"));
const bad = out.filter((l) => l.startsWith("BAD")).length;
console.log(bad ? `=> FAIL (${bad})` : "=> PASS");
process.exitCode = bad ? 1 : 0;
