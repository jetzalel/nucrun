// crystal placer dry run: five slot stands around the nucleus, Jade already placed. usage: node placer_dry.js <crystal_placer dir> [far]
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
const far = process.argv[3] === "far";
let now = 1e6; Date.now = () => now;
const logs = [];
const handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
const emit = (e, ...a) => (handlers[e] || []).forEach((h) => h(...a));
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")), get: () => null, set() {}, remove() {} };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.skyblock = { location: () => "CRYSTAL_HOLLOWS" };
global.ButtonSetting = (n, d, fn) => ({ n, fn });
global.esp = { blockOutline() {}, blockFill() {} };
const P = far ? { x: 513.5, y: 106, z: 640 } : { x: 513.5, y: 106, z: 526.5 };
const SLOTS = [["Amber", 503, 518], ["Amethyst", 523, 518], ["Jade", 526, 507], ["Sapphire", 513, 500], ["Topaz", 500, 507]];
let id = 100;
const ents = [];
for (const [n, x, z] of SLOTS) {
  ents.push({ id: id++, name: `§6${n} Crystal`, type: "armor_stand", x: x + 0.5, y: 107.5, z: z + 0.5, nametagLines: [] });
  ents.push({ id: id++, name: n === "Jade" ? "§a✔ Placed" : "§c✖ Not Placed", type: "armor_stand", x: x + 0.5, y: 107.2, z: z + 0.5, nametagLines: [] });
  ents.push({ id: id++, name: "", type: "armor_stand", x: x + 0.5, y: 106, z: z + 0.5, nametagLines: [], customName: `${n} Crystal` });
}
ents.push({ id: 999, name: "Nucleus Vault", type: "armor_stand", x: 513.5, y: 107, z: 513.5, nametagLines: [] });
const chatLater = [];
function clickStand(eid) {
  const e = ents.find((q) => q.id === eid);
  if (!e || Math.hypot(e.x - P.x, e.z - P.z) > 4.5) return true;
  const n = SLOTS.find(([nm, x, z]) => Math.abs(x + 0.5 - e.x) < 0.1 && Math.abs(z + 0.5 - e.z) < 0.1)[0];
  chatLater.push({ at: now + 250, text: n === "Jade" ? "You have already placed this Crystal!" : `✦ You placed the ${n} Crystal!` });
  return true;
}
global.world = { blockAt: (x, y, z) => (y < 106 ? "minecraft:stone" : "minecraft:air"), blockState: () => ({}), isSolid: (p) => p.y < 106 };
global.player = { pos: () => ({ ...P }), x: () => P.x, y: () => P.y, z: () => P.z, onGround: () => true, health: () => 40, resetWASD() {}, etherwarpSlot: () => -1,
  rightClick: () => true, yaw: () => 0, pitch: () => 0, motionX: () => 0, motionZ: () => 0, isKeyDown: () => false, heldItemSlot: () => 0 };
const near = () => ents.map((e) => ({ ...e, player: false, dist: Math.hypot(e.x - P.x, e.z - P.z), equipment: [] }));
global.entity = { near, byId: (i) => near().find((e) => e.id === i) || null, mouseOver: () => null, visiblePointOn: () => null, standingPosOf: () => null, interact: clickStand };
global.rotation = { generalRotateToVec() {}, generalIsDone: () => true, generalStopRotation() {}, pathFindStopRotation() {} };
let navT = null;
global.nav = { walkTo: (t) => { navT = { ...t }; return true; }, retarget: (t) => { navT = { ...t }; return true; }, finished: () => !navT, failed: () => false, stop() { navT = null; }, awaitingPath: () => false, remainingNodes: () => 0,
  distances: (f, ts) => ts.map((t) => Math.hypot(t.x - f.x, t.z - f.z) * 1.3), findPathAsync: () => ({ status: () => "found", result: () => [1], error: () => null, cancel() {} }) };
global.etherwarp = { stop() {}, failed: () => false, pathfindFailed: () => false, findPathAsync: () => ({ status: () => "no_path", result: () => null, error: () => null, cancel() {} }) };
let mainH = null, mods = [];
global.module = undefined;
function load(f, cache) { if (cache[f]) return cache[f].exports; const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {}, create: (cfg) => { const mod = { cfg, on: false, enabled() { return this.on; }, toggle(v) { if (v === this.on) return; this.on = v; (v ? cfg.onEnable : cfg.onDisable)?.(); } }; mods.push(mod); return mod; }, export: (h) => { mainH = h; } }; cache[f] = m; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "").replace(/\.js$/, "") + ".js", cache)); return m.exports; }
load("main.js", {});
mainH.toggle(true);
const runMod = mods.find((m) => /Run$/.test(m.cfg.name));
runMod.toggle(true);
for (let i = 0; i < 20 * 90 && runMod.on; i++) {
  now += 50;
  for (const c of chatLater.splice(0).filter((c) => { if (c.at <= now) return true; chatLater.push(c); return false; })) emit("chatReceive", c.text);
  if (navT) { const d = Math.hypot(navT.x - P.x, navT.z - P.z); if (d <= 1) navT = null; else { const s = Math.min(0.28, d); P.x += (navT.x - P.x) / d * s; P.z += (navT.z - P.z) / d * s; } }
  emit("tick");
}
console.log(logs.filter((l) => /SUMMARY|RETRY|SETUP|SLOT|PLACE|CLICK|WARN|RUN|CHAT>|=====|TRAVEL arrived/.test(l) && !/ T /.test(l)).map((l) => l.replace(/^\[NUC\] /, "").slice(0, 170)).join("\n"));
