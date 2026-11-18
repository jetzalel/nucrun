// crystal walk dry run for precursor_city/run.js: apparatus handed in, then nav walks toward the planned spot beside
// the crystal's barrier box (floor at y 62, box from the robot + the scanner offset) and parks short
const fakePolinex = require("./fake_polinex");
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
const mode = process.argv[3]; // normal (nav finishes) | stuck (parks 0.52 out awaiting a path forever) | far (parks 3 out awaiting a path forever)
global.on = () => {};
let now = 1e6; Date.now = () => now;
const logs = [], chat = [], later = [];
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")) };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.skyblock = { tablist: () => [], chStructures: () => [] };
const inv = Array(36).fill(null);
inv[0] = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID" };
inv[4] = { name: "Precursor Apparatus", id: "PRECURSOR_APPARATUS" };
let held = 0;
const R = { id: 9, name: "Professor Robot", x: 10.5, y: 60, z: 10.5 };
// robot feet block (10, 59, 10) + the sapphire offset puts the box at -11 63 26 .. -1 75 36
const BOX_MIN = { x: -11, y: 63, z: 26 };
const inBoxCell = (x, y, z) => x >= BOX_MIN.x && x < BOX_MIN.x + 11 && y >= BOX_MIN.y && y < BOX_MIN.y + 13 && z >= BOX_MIN.z && z < BOX_MIN.z + 11;
let navTarget = null, lastAim = null;
const PARK = { normal: 0.1, stuck: 0.52, far: 3 }[mode];
const pos = { x: 9, y: 63, z: 9 }, prev = { x: 9, z: 9 };
let motion = 0, onCrystal = false, navOn = false, navDone = false, navStops = 0;
global.player = { pos: () => ({ ...pos }), x: () => pos.x, y: () => pos.y, z: () => pos.z, itemInfo: (s) => inv[s], etherwarpSlot: () => 0, heldItemSlot: () => held, setHeldItemSlot: (s) => { held = s; return true; },
  predictStop: () => process.env.PREDICT_NULL ? null : ({ x: pos.x + motion * 2.2, y: pos.y, z: pos.z }),
  heldItemName: () => (inv[held] || {}).name || "",
  leftClick: () => { later.push(() => chat.push({ ms: now, text: onCrystal ? "✦ CRYSTAL FOUND (3/5)" : "[NPC] Professor Robot: That's not one of the compon-" })); return true; }, rightClick: () => true,
  mouseOverBlock: () => (lastAim && inBoxCell(lastAim.x, lastAim.y, lastAim.z) ? lastAim : null), isKeyDown: () => false, motionY: () => 0,
  resetWASD() {}, setKey() {}, health: () => 20, onGround: () => true, motionX: () => motion, motionZ: () => 0, prevX: () => prev.x, prevZ: () => prev.z, yaw: () => 45 };
global.entity = { near: () => [{ ...R, player: false }], byId: () => R, mouseOver: () => R, visiblePointOn: () => ({ x: R.x, y: 61.4, z: R.z }), interact: () => true };
// the crosshair lands on whatever block the last rotation aimed into
global.rotation = { generalRotateToVec: (x, y, z) => { lastAim = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }; }, generalRotateToYawPitch() {}, generalIsDone: () => true, generalStopRotation() {}, pathFindStopRotation() {} };
global.nav = {
  walkTo: (t) => { if (onCrystal) { navOn = true; navTarget = t; } return true; },
  finished: () => !onCrystal || (navDone && mode === "normal"),
  failed: () => false,
  awaitingPath: () => navOn && navDone && mode !== "normal",
  remainingNodes: () => (navDone ? 0 : 5),
  stop() { if (navOn) navStops++; navOn = false; motion = 0; },
};
global.etherwarp = { pathfindTo: () => false, failed: () => false, pathfindFailed: () => false, stop() {} };
const blockAt = (x, y, z) => (inBoxCell(x, y, z) ? "minecraft:barrier" : y <= 62 ? "minecraft:stone" : "minecraft:air");
global.world = { isSolid: (p) => blockAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) !== "minecraft:air", blockAt, canWalkBetween: () => false,
  eyePos: () => ({ x: pos.x, y: pos.y + 1.62, z: pos.z }) };
const tracer = { start() {}, stop(r) { logs.push("STOP " + r); }, log: (k, m) => logs.push(`${k} ${m}`), chatSince: (ms, re) => chat.find((c) => c.ms >= ms && re.test(c.text)) || null };
function load(f) { const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {} }; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "") + ".js")); return m.exports; }

// walks 0.25 b/tick toward a point PARK short of the stand, then stands there; stuck parks keep a little motion like held keys
function stepNav() {
  prev.x = pos.x; prev.z = pos.z;
  if (!navOn || navDone) { if (navOn && mode !== "normal") motion = 0.02; return; }
  const dx = navTarget.x - pos.x, dz = navTarget.z - pos.z, d = Math.hypot(dx, dz);
  const left = d - PARK;
  if (left <= 0.25) { pos.x += dx / d * left; pos.z += dz / d * left; navDone = true; motion = mode === "normal" ? 0 : 0.02; return; }
  pos.x += dx / d * 0.25; pos.z += dz / d * 0.25; motion = 0.25;
}

const createRunner = load("run.js");
const C = load("crystal.js");
let ended = null, crystalAt = 0;
const r = createRunner(tracer, () => ({ x: 10, y: 60, z: 10 }), () => C.findBox("Sapphire", { anchors: [{ x: 10, y: 59, z: 10, what: "robot" }] }), (ok) => { ended = ok; });
r.start();
for (let i = 0; i < 800 && r.running(); i++) {
  now += 50;
  if (!onCrystal && logs.some((l) => /step toCrystal/.test(l))) { onCrystal = true; crystalAt = now; }
  stepNav();
  r.tick();
  later.splice(0).forEach((f) => f());
}
console.log(logs.filter((l) => /CRYSTAL|CLAIM|step|STOP|WARN|never|retrying/.test(l)).join("\n"));
console.log(`=> ended=${ended} toCrystal took ${((now - crystalAt) / 1000).toFixed(2)}s, nav stops ${navStops}`);
