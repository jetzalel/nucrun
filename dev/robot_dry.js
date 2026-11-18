// already-completed dry run for precursor_city/run.js: robot beside you, the click answers with one of his lines
const fakePolinex = require("./fake_polinex");
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
const mode = process.argv[3]; // done (no apparatus, already done) | give (apparatus, normal) | none (no apparatus, not done) | unplaced (apparatus, crystal claimed not placed)
global.on = () => {};
let now = 1e6; Date.now = () => now;
const logs = [], chat = [], later = [];
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")) };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
const inv = Array(36).fill(null);
inv[0] = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID" };
if (mode === "give" || mode === "unplaced" || mode === "refused") inv[4] = { name: "Precursor Apparatus", id: "PRECURSOR_APPARATUS" };
let held = 0;
const R = { id: 9, name: "Professor Robot", x: 10.5, y: 60, z: 10.5 };
const reply = { done: "[NPC] Professor Robot: You've already completed the task! Go claim your crystal! (x3)", give: "[NPC] Professor Robot: That's not one of the compon-", none: "[NPC] Professor Robot: Bring me the parts!", unplaced: "[NPC] Professor Robot: You haven't placed the Sapphire Crystal yet!", refused: "[NPC] Professor Robot: That's not one of the components I need! Bring me one of the missing components:" }[mode];
global.player = { pos: () => ({ x: 9, y: 60, z: 9 }), x: () => 9, y: () => 60, z: () => 9, itemInfo: (s) => inv[s], etherwarpSlot: () => 0, heldItemSlot: () => held, setHeldItemSlot: (s) => { held = s; return true; },
  predictStop: () => ({ x: 9, y: 60, z: 9 }),
  heldItemName: () => (inv[held] || {}).name || "", leftClick: () => { later.push(() => chat.push({ ms: now, text: reply })); return true; }, rightClick: () => true,
  resetWASD() {}, setKey() {}, health: () => 20, onGround: () => true, motionX: () => 0, motionZ: () => 0, prevX: () => 9, prevZ: () => 9, yaw: () => 0 };
global.entity = { near: () => [{ ...R, player: false }], byId: () => R, mouseOver: () => R, visiblePointOn: () => ({ x: R.x, y: 61.4, z: R.z }), interact: () => true };
global.rotation = { generalRotateToVec() {}, generalRotateToYawPitch() {}, generalIsDone: () => true, generalStopRotation() {}, pathFindStopRotation() {} };
// shared travel reads the structure scanner and the sidebar when a trip begins
global.skyblock = Object.assign({ location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => [], scoreboard: () => [], tablist: () => [] }, global.skyblock || {});
global.nav = { walkTo: () => true, finished: () => true, failed: () => false, awaitingPath: () => false, stop() {} };
global.etherwarp = { pathfindTo: () => false, failed: () => false, pathfindFailed: () => false, stop() {} };
global.world = { isSolid: () => true, blockAt: () => "minecraft:stone", canWalkBetween: () => true };
const tracer = { start() {}, stop(r) { logs.push("STOP " + r); }, log: (k, m) => logs.push(`${k} ${m}`), chatSince: (ms, re) => chat.find((c) => c.ms >= ms && re.test(c.text)) || null };
function load(f) { const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {} }; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "") + ".js")); return m.exports; }
const createRunner = load("run.js");
let ended = null;
const r = createRunner(tracer, () => ({ x: 10, y: 60, z: 10 }), () => ({ x: 0, y: 62, z: 25 }), (ok) => { ended = ok; });
r.start();
for (let i = 0; i < 200 && r.running(); i++) { now += 50; r.tick(); later.splice(0).forEach((f) => f()); if (logs.some((l) => /step toCrystal/.test(l))) break; }
console.log(logs.filter((l) => /GIVE|step|STOP|CHAT/.test(l)).join("\n"));
console.log(`=> ${logs.some((l) => /step toCrystal/.test(l)) ? "reached toCrystal" : "did NOT reach toCrystal"} (ended=${ended})`);
