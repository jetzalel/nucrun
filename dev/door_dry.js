// door-open dry run for jungle_temple/run.js: guardian beside you, the click answers with the door-open line
const fakePolinex = require("./fake_polinex");
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
const mode = process.argv[3];
const hasKey = ["key", "trip", "inventory", "clickgui", "movefail", "fullhotbar"].includes(mode);
// FAROPEN: the key was handed in earlier this lobby (chat), and we start far from green
const onHandlers = {};
global.on = (e, h) => (onHandlers[e] = onHandlers[e] || []).push(h);
global.scan = { codes: () => ({ air: 0, solid: 1, unknown: -1 }), isPassable: (c) => c === 0, isSolid: (c) => c === 1 };
let now = 1e6; Date.now = () => now;
const logs = [], chat = [];
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")) };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
const inv = Array(36).fill(null);
inv[0] = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID" };
if (mode === "fullhotbar") {
  for (let i = 1; i < 9; i++) inv[i] = { name: `Item ${i}`, id: `ITEM_${i}` };
  inv[2] = { name: "Fishing Rod", id: "ROD" };
}
if (hasKey) inv[["inventory", "clickgui", "movefail", "fullhotbar"].includes(mode) ? 12 : 3] = { name: "Jungle Key", id: "JUNGLE_KEY" };
let held = 0;
let guiOpen = mode === "clickgui";
const later = []; const setTimeout0 = (f) => later.push(f);
global.inventory = { isOpen: () => false, close() { logs.push("CLOSE ClickGUI"); guiOpen = false; }, moveToHotbar(from, slot, onDone) { logs.push(`MOVE inventory ${from} -> hotbar ${slot} (gui: ${guiOpen})`); if (mode === "movefail" || guiOpen || !inv[from]) return onDone(false); setTimeout0(() => { [inv[from], inv[slot]] = [inv[slot], inv[from]]; onDone(true); }); } };
const G = { id: 5, name: "c4m2kq0x1z", x: 10.5, y: 60, z: 10.5, dist: mode === "trip" || mode === "faropen" ? 40 : 2.1, player: true };
const NEAR = [{ id: 6, name: "Kalhuiki Door Guardian", x: 10.5, y: 62.1, z: 10.5, player: false }, { id: 7, name: "Steve", x: 11.2, y: 60, z: 10.9, player: true }, G];
global.player = { pos: () => ({ x: 9, y: 60, z: 9 }), x: () => 9, y: () => 60, z: () => 9, itemInfo: (s) => inv[s], isGuiOpen: () => guiOpen, etherwarpSlot: () => 0, fishingRodSlot: () => mode === "fullhotbar" ? 2 : -1, itemBySkyblockId: () => -1, heldItemSlot: () => held, setHeldItemSlot: (s) => { held = s; return true; },
  heldItemName: () => (inv[held] || {}).name || "", rightClick: () => { setTimeout0(() => chat.push({ ms: now, text: hasKey ? "[NPC] Kalhuiki Door Guardian: A Jungle Key! I will open the door for you." : "[NPC] Kalhuiki Door Guardian: The door is open, go in! (x3)" })); return true; },
  resetWASD() {}, health: () => 20, onGround: () => true };
global.entity = { near: () => NEAR, players: () => NEAR.filter((e) => e.player), byId: () => G, mouseOver: () => G, visiblePointOn: () => ({ x: G.x, y: 61.4, z: G.z }), standingPosOf: () => null, interact: () => true };
global.rotation = { generalRotateToVec() {}, generalIsDone: () => true, generalStopRotation() {} };
// shared travel reads the structure scanner and the sidebar when a trip begins
global.skyblock = Object.assign({ location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => [], scoreboard: () => [], tablist: () => [] }, global.skyblock || {});
global.nav = { walkTo: () => true, finished: () => true, failed: () => false, stop() {} };
global.etherwarp = { pathfindTo: () => false, failed: () => false, pathfindFailed: () => false, stop() {}, range: () => 57 };
global.world = { isSolid: () => true, blockAt: () => "minecraft:stone" };
const tracer = { start() {}, stop(r) { logs.push("STOP " + r); }, log: (k, m) => logs.push(`${k} ${m}`), chatSince: (ms, re) => chat.find((c) => c.ms >= ms && re.test(c.text)) || null };
const fakeTravel = Object.assign((o) => ({ begin() { logs.push(`TRIP to ${o.walk.x}, ${o.walk.z}`); }, tick: () => "arrived", stop() {} }), { unloaded: () => false });
function load(f, cache = {}) { const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {} }; new Function("module", "exports", "require", code)(m, m.exports, (p) => ((mode === "trip" || mode === "faropen") && p === "./travel" ? fakeTravel : load(p.replace("./", "") + ".js"))); return m.exports; }
const createRunner = load("run.js");
const wp = { origin: { x: 10, y: 60, z: 10 }, green: { x: 13, y: 68, z: 73 }, orange: { x: 39, y: 28, z: 75 }, red: { x: 39, y: 28, z: 58 } };
let ended = null;
const r = createRunner(tracer, { start() {} }, () => wp, (ok) => { ended = ok; });
if (mode === "faropen") (onHandlers.chatReceive || []).forEach((h) => h("[NPC] Kalhuiki Door Guardian: A Jungle Key! I will open the door for you."));
r.start();
for (let i = 0; i < 200 && r.running(); i++) { now += 50; r.tick(); later.splice(0).forEach((f) => f()); if (logs.some((l) => /step warpGreen/.test(l))) break; }
console.log(logs.filter((l) => /KEY|GUARDIAN|TRIP|SETUP moving|step|STOP|CHAT|MOVE|CLOSE/.test(l)).join("\n"));
console.log(`=> ${logs.some((l) => /step warpGreen/.test(l)) ? "reached warpGreen" : "did NOT reach warpGreen"} (ended=${ended})`);
if (["inventory", "clickgui", "movefail", "fullhotbar"].includes(mode)) console.log(`=> key hotbar=${inv.findIndex((it, i) => i < 9 && it && it.id === "JUNGLE_KEY")}, etherwarp=${inv[0].id}, rod=${mode === "fullhotbar" ? inv[2].id : "none"}`);
