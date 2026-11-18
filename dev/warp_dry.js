// jungle warpGreen dry run: etherwarp blocked ("You cannot use this item here!") until the player is past z=unblockZ.
// usage: node warp_dry.js <jungle_temple dir> <unblockZ> [landing]   (999 = never unblocks -> walks the rest)
// landing: taken (a block on green), plannerfail (planner can't land on green), zonly (green and orange walled
// in, the only open blocks nearby on the keeper's side or above), midmiss (the first try at green warps half way there,
// then misses: the cast spot, not the block, is the trouble)
const fakePolinex = require("./fake_polinex");
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
const unblockZ = Number(process.argv[3]);
const landing = process.argv[4] || "";
let now = 1e6; Date.now = () => now;
const logs = [], chat = [];
global.on = () => {};
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")) };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
// shared travel reads the sidebar area and the structure scanner (to keep out of the goblin queen's den)
global.skyblock = Object.assign({ location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => [], scoreboard: () => [], tablist: () => [] }, global.skyblock || {});
const inv = Array(36).fill(null);
inv[0] = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID" };
inv[3] = { name: "Jungle Key", id: "JUNGLE_KEY" };
let held = 0;
global.inventory = { moveToHotbar(from, slot, onDone) { if (player.isGuiOpen() || !inv[from]) return onDone(false); [inv[from], inv[slot]] = [inv[slot], inv[from]]; onDone(true); } };
const P = { x: 9, y: 60, z: 9 };
const G = { id: 5, name: "Kalhuiki Door Guardian", x: 10.5, y: 60, z: 10.5 };
global.player = { pos: () => ({ ...P }), x: () => P.x, y: () => P.y, z: () => P.z, itemInfo: (s) => inv[s], isGuiOpen: () => false, etherwarpSlot: () => 0, fishingRodSlot: () => -1, heldItemSlot: () => held, setHeldItemSlot: (s) => { held = s; return true; },
  heldItemName: () => (inv[held] || {}).name || "", rightClick: () => { later.push(() => chat.push({ ms: now, text: "[NPC] Kalhuiki Door Guardian: A Jungle Key! I will open the door for you." })); return true; },
  resetWASD() {}, health: () => 20, onGround: () => true };
const later = [];
global.entity = { near: () => [{ ...G, player: false }], players: () => [{ ...G, player: true }], byId: () => G, mouseOver: () => G, visiblePointOn: () => ({ x: G.x, y: 61.4, z: G.z }), standingPosOf: () => null, interact: () => true };
global.rotation = { generalRotateToVec() {}, generalIsDone: () => true, generalStopRotation() {}, pathFindStopRotation() {} };
let navT = null;
global.nav = { walkTo: (t) => { navT = { ...t }; return true; }, retarget: (t) => { navT = { ...t }; return true; }, finished: () => !navT, failed: () => false, stop() { navT = null; }, awaitingPath: () => false, remainingNodes: () => 0,
  distances: (f, ts) => ts.map((t) => Math.hypot(t.x - f.x, t.z - f.z) * 1.3), findPathAsync: () => ({ status: () => "found", result: () => [1], error: () => null, cancel() {} }) };
let w = null, failFlag = false, midDone = false;
global.etherwarp = {
  pathfindTo(x, y, z) {
    if (!w) w = { n: 0 };
    w.n++;
    logs.push(`PATHFIND ${x} ${y} ${z}`);
    if (landing === "midmiss" && !midDone && x === 13 && y === 59 && z === 73 && P.z >= unblockZ) { midDone = true; P.x += (x + 0.5 - P.x) / 2; P.z += (z + 0.5 - P.z) / 2; failFlag = true; return false; }
    // orangeblocked (11-04): no planner route ever lands at orange (built over), the walk gets there
    if (landing === "orangeblocked" && Math.hypot(x - 39, z - 75) < 3) { failFlag = true; return false; }
    if (landing === "plannerfail" && x === 13 && y === 59 && z === 73 && P.z >= unblockZ) { failFlag = true; return false; }
    if (P.z < unblockZ) { if (w.n === 2) chat.push({ ms: now, text: "You cannot use this item here!" }); return false; }
    if (w.n < 6) return false;
    P.x = x + 0.5; P.y = y + 1; P.z = z + 0.5; return true;
  },
  failed: () => failFlag, pathfindFailed: () => false, stop() { w = null; failFlag = false; }, range: () => 61,
};
require("./fake_travel")({ pos: () => ({ x: P.x, y: P.y, z: P.z }), setTarget: (t) => { navT = { x: t.x, z: t.z }; P.y = t.y; }, now: () => now });
const walled = (p) => landing === "zonly" && (p.y === 60 || p.y === 61) && ((p.z >= 73 && p.x < 25) || (p.z >= 75 && p.x >= 25));
const solid = (p) => p.y < 60 || (p.x === 13 && p.y === 68 && p.z === 73) || (landing === "taken" && ((p.x === 13 && p.y === 60 && p.z === 73) || (p.x === 39 && p.y === 60 && p.z === 75))) || walled(p);
global.world = { isSolid: solid, blockAt: (x, y, z) => (y < 60 ? "minecraft:stone" : "minecraft:air"), blockState: () => ({}) };
const tracer = { start() {}, stop(r) { logs.push("STOP " + r); }, log: (k, m) => logs.push(`${((now - 1e6) / 1000).toFixed(2)}s ${k} ${m}`), chatSince: (ms, re) => chat.find((c) => c.ms >= ms && re.test(c.text)) || null };
function load(f, cache = {}) { const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {} }; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "") + ".js")); return m.exports; }
const createRunner = load("run.js");
const wp = { origin: { x: 10, y: 60, z: 10 }, green: { x: 13, y: 59, z: 73 }, orange: { x: 39, y: 59, z: 75 }, red: { x: 39, y: 59, z: 58 } };
let ended = null;
const r = createRunner(tracer, { start() { logs.push("SKIP started"); } }, () => wp, (ok) => { ended = ok; });
// AGAIN=1: a second run in the same lobby from the same start, after the first ended
for (let pass = 0; pass < (process.env.AGAIN ? 2 : 1); pass++) {
  if (pass) { logs.push("=== second run ==="); Object.assign(P, { x: 9, y: 60, z: 9 }); ended = null; }
  r.start();
  for (let i = 0; i < 20 * 90 && r.running(); i++) {
    now += 50;
    if (navT) { const d = Math.hypot(navT.x - P.x, navT.z - P.z); if (d <= 0.9) navT = null; else { const s = Math.min(0.28, d); P.x += (navT.x - P.x) / d * s; P.z += (navT.z - P.z) / d * s; } }
    r.tick(); later.splice(0).forEach((f) => f());
  }
}
console.log(logs.filter((l) => /WARP|PATHFIND|step|STOP|SKIP|stopped|arrived|=== second/.test(l)).map((l) => l.slice(0, 200)).join("\n"));
console.log(`=> ended=${ended} at (${P.x.toFixed(1)}, ${P.z.toFixed(1)})`);
