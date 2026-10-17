// door-open dry run for jungle_temple/run.js: guardian beside you, the click answers with the door-open line
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
const hasKey = process.argv[3] === "key";
global.on = () => {};
let now = 1e6; Date.now = () => now;
const logs = [], chat = [];
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")) };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
const inv = Array(36).fill(null);
inv[0] = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID" };
if (hasKey) inv[3] = { name: "Jungle Key", id: "JUNGLE_KEY" };
let held = 0;
const G = { id: 5, name: "Kalhuiki Door Guardian", x: 10.5, y: 60, z: 10.5 };
global.player = { pos: () => ({ x: 9, y: 60, z: 9 }), x: () => 9, y: () => 60, z: () => 9, itemInfo: (s) => inv[s], etherwarpSlot: () => 0, heldItemSlot: () => held, setHeldItemSlot: (s) => { held = s; return true; },
  heldItemName: () => (inv[held] || {}).name || "", rightClick: () => { setTimeout0(() => chat.push({ ms: now, text: hasKey ? "[NPC] Kalhuiki Door Guardian: A Jungle Key! I will open the door for you." : "[NPC] Kalhuiki Door Guardian: The door is open, go in! (x3)" })); return true; },
  resetWASD() {}, health: () => 20, onGround: () => true };
const later = []; const setTimeout0 = (f) => later.push(f);
global.entity = { near: () => [{ ...G, player: false }], byId: () => G, mouseOver: () => G, visiblePointOn: () => ({ x: G.x, y: 61.4, z: G.z }), standingPosOf: () => null, interact: () => true };
global.rotation = { generalRotateToVec() {}, generalIsDone: () => true, generalStopRotation() {} };
global.nav = { walkTo: () => true, finished: () => true, failed: () => false, stop() {} };
global.etherwarp = { pathfindTo: () => false, failed: () => false, pathfindFailed: () => false, stop() {}, range: () => 57 };
global.world = { isSolid: () => true, blockAt: () => "minecraft:stone" };
const tracer = { start() {}, stop(r) { logs.push("STOP " + r); }, log: (k, m) => logs.push(`${k} ${m}`), chatSince: (ms, re) => chat.find((c) => c.ms >= ms && re.test(c.text)) || null };
function load(f, cache = {}) { const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {} }; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "") + ".js")); return m.exports; }
const createRunner = load("run.js");
const wp = { origin: { x: 10, y: 60, z: 10 }, green: { x: 13, y: 68, z: 73 }, orange: { x: 39, y: 28, z: 75 }, red: { x: 39, y: 28, z: 58 } };
let ended = null;
const r = createRunner(tracer, { start() {} }, () => wp, (ok) => { ended = ok; });
r.start();
for (let i = 0; i < 200 && r.running(); i++) { now += 50; r.tick(); later.splice(0).forEach((f) => f()); if (logs.some((l) => /step warpGreen/.test(l))) break; }
console.log(logs.filter((l) => /KEY|step|STOP|CHAT/.test(l)).join("\n"));
console.log(`=> ${logs.some((l) => /step warpGreen/.test(l)) ? "reached warpGreen" : "did NOT reach warpGreen"} (ended=${ended})`);
