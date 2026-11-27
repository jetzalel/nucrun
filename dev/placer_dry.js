// crystal placer dry run: five slot stands around the nucleus, Jade already placed. usage: node placer_dry.js <crystal_placer dir> [far]
const fakePolinex = require("./fake_polinex");
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
if (process.env.LOOTONLY) globalThis.__nucPlacer = { lootOnly: true, nudge: +(process.env.NUDGE || 0) };
const far = process.argv[3] === "far";
let now = 1e6; Date.now = () => now;
// RAND=0.1: clockwise round the ring (0.9: counterclockwise), and a fixed roof edge offset
if (process.env.RAND) Math.random = () => +process.env.RAND;
const logs = [];
const handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
const emit = (e, ...a) => (handlers[e] || []).forEach((h) => h(...a));
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")), get: () => null, set() {}, remove() {} };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.skyblock = { location: () => "CRYSTAL_HOLLOWS" };
// shared travel reads the sidebar area and the structure scanner (to keep out of the goblin queen's den)
global.skyblock = Object.assign({ location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => [], scoreboard: () => [],
  // TAB=1: the crystal widget as seen in game: Jade placed, and a stale "Not Found" for Amber, which is placeable
  tablist: () => (process.env.TAB ? ["Crystals:", " §aJade: §a✔ Placed", " §6Amber: §c✖ Not Found", " §5Amethyst: §e✖ Not Placed", " §bSapphire: §c✖ Not Found", " §eTopaz: §e✖ Not Placed"] : []) }, global.skyblock || {});
global.ButtonSetting = (n, d, fn) => ({ n, fn });
global.BooleanSetting = (n, d, v) => ({ n, value: v });
global.esp = { blockOutline() {}, blockFill() {} };
global.packet = new Proxy({}, { get: (t, k) => String(k) });
// NUDGE=n: a loot retry from on the loot spot (the dry floor is y 108 here)
const P = far ? { x: 513.5, y: 106, z: 640 } : process.env.NUDGE ? { x: 513.5, y: 109, z: 551.5 } : { x: 533.02, y: 109, z: 528.84 };
// the real layout (00:55 in game): five columns of 3 stands at y 110.15/110.52/110.89 over skyhanni's boxes; the text
// only loads within 15 blocks. Sapphire isn't collected (its label says so), Jade is already placed
const SLOTS = [["Sapphire", 547, 529], ["Jade", 547, 497], ["Topaz", 513, 478], ["Amethyst", 479, 497], ["Amber", 479, 529]];
let id = 100;
const ents = [];
for (const [n, x, z] of SLOTS) {
  // ALL=1: every crystal collected, so the run ends on the loot spot
  const lines = n === "Sapphire" && !process.env.ALL ? ["and place it here!", "Find this Crystal in the Precursor Remnants", "Sapphire Crystal"]
    : n === "Jade" ? ["", "", "Jade Crystal"] : ["", "CLICK TO PLACE", `${n} Crystal`];
  [110.15, 110.52, 110.89].forEach((y, i) => ents.push({ id: id++, slot: n, label: lines[i], type: "minecraft:armor_stand", x: x + 0.5, y, z: z + 0.5, nametagLines: [] }));
}
// the vault-ish column at y ~106 that isn't a slot
[106.25, 106, 105.75].forEach((y) => ents.push({ id: id++, label: "", type: "minecraft:armor_stand", x: 475.5, y, z: 513.5, nametagLines: [] }));
const chatLater = [];
const clicked = [];
// the stands ignore clicks (as in game); each slot is skyhanni's 11x13x11 barrier box, y 111-123
const slotOfBarrier = (x, y, z) => y >= 111 && y <= 123 && SLOTS.find(([, sx, sz]) => x >= sx - 5 && x <= sx + 5 && z >= sz - 5 && z <= sz + 5);
const clickStand = () => true;
let yaw = 0, pitch = 0;
// CROWD=1: another player stands in us on the first spot we aim from and stays there (11-19 16:05 live, goblin)
let other = null;
function crosshairBlock() {
  if (process.env.CROWD && !other && P.y >= 120) other = { name: "dtSanta", x: P.x + 0.1, y: P.y, z: P.z };
  if (process.env.CROWD === "follow" && other) Object.assign(other, { x: P.x + 0.1, z: P.z });
  if (other && Math.hypot(other.x - P.x, other.z - P.z) < 1) return null;
  const eye = { x: P.x, y: P.y + 1.62, z: P.z };
  const yr = yaw * Math.PI / 180, pr = pitch * Math.PI / 180;
  const d = { x: -Math.sin(yr) * Math.cos(pr), y: -Math.sin(pr), z: Math.cos(yr) * Math.cos(pr) };
  for (let t = 0; t <= 4.5; t += 0.05) {
    const x = Math.floor(eye.x + d.x * t), y = Math.floor(eye.y + d.y * t), z = Math.floor(eye.z + d.z * t);
    if (world.isSolid({ x, y, z })) return { x, y, z };
  }
  return null;
}
let heldSlot = 0, ignored = false;
function click() {
  const b = crosshairBlock();
  const slot = b && slotOfBarrier(b.x, b.y, b.z);
  if (heldSlot === 0) chatLater.push({ at: now + 100, text: "There are blocks in the way!" });
  if (!slot) return true;
  const n = slot[0];
  // IGNORE=1: the server never answers the first click
  if (process.env.IGNORE && !ignored) { ignored = true; return true; }
  clicked.push(n);
  chatLater.push({ at: now + 250, text: n === "Sapphire" && !process.env.ALL ? "You have not found this Crystal yet! Place it here when you have found it!" : n === "Jade" ? "You have already placed this Crystal!" : `✦ You placed the ${n} Crystal!` });
  return true;
}
const FLOOR = far ? 106 : 109;
// floor everywhere except the pits under the boxes
const inPit = (x, z) => SLOTS.some(([, sx, sz]) => Math.abs(x - sx) <= 5 && Math.abs(z - sz) <= 5);
const blockAt = (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); return slotOfBarrier(x, y, z) && !(process.env.LATEBOX && now - 1e6 - 5000 < +process.env.LATEBOX) ? "minecraft:barrier" : y < FLOOR && !inPit(x, z) ? "minecraft:stone" : "minecraft:air"; };
global.world = { blockAt, blockState: () => ({}), isSolid: (p) => blockAt(p.x, p.y, p.z) !== "minecraft:air", eyePos: () => ({ x: P.x, y: P.y + 1.62, z: P.z }) };
global.player = { pos: () => ({ ...P }), x: () => P.x, y: () => P.y, z: () => P.z, onGround: () => true, health: () => 40, resetWASD() {}, setKeysTo: (x, y, z) => { const d = Math.hypot(x - P.x, z - P.z), s = Math.min(0.2, d); if (d) { P.x += (x - P.x) / d * s; P.z += (z - P.z) / d * s; } }, etherwarpSlot: () => (process.env.NO_ETHER ? -1 : 0),
  rightClick: () => { chatLater.push({ at: now + 100, text: "(right click)" }); return true; }, leftClick: click, heldItemName: () => "", mouseOverBlock: () => crosshairBlock(), heldItemSlot: () => heldSlot, setHeldItemSlot: (i) => { heldSlot = i; return true; },
  itemInfo: (i) => (i === 0 ? { name: "Heroic Aspect of the Void", id: "ASPECT_OF_THE_VOID" } : null), yaw: () => yaw, pitch: () => pitch, motionX: () => 0, motionZ: () => 0, isKeyDown: () => false };
const near = () => ents.map((e) => ({ ...e, name: Math.hypot(e.x - P.x, e.z - P.z) <= 15 && e.label ? e.label : "Armor Stand", customName: null, player: false, dist: Math.hypot(e.x - P.x, e.z - P.z), equipment: [] }));
global.entity = { players: () => (other ? [other] : []), near, byId: (i) => near().find((e) => e.id === i) || null, mouseOver: () => null, visiblePointOn: () => null, standingPosOf: () => null, interact: clickStand };
global.rotation = { generalRotateToVec(x, y, z) { const dx = x - P.x, dy = y - (P.y + 1.62), dz = z - P.z; yaw = Math.atan2(-dx, dz) * 180 / Math.PI; pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI; }, generalIsDone: () => true, generalStopRotation() {}, pathFindStopRotation() {} };
let navT = null;
global.nav = { walkTo: (t) => { navT = { ...t }; return true; }, retarget: (t) => { navT = { ...t }; return true; }, finished: () => !navT, failed: () => false, stop() { navT = null; }, awaitingPath: () => false, remainingNodes: () => 0,
  distances: (f, ts) => ts.map((t) => Math.hypot(t.x - f.x, t.z - f.z) * 1.3), findPathAsync: () => ({ status: () => "found", result: () => [1], error: () => null, cancel() {} }) };
// a warp lands 4 ticks after it's asked for, on top of the asked block
// QUICKFAIL=n: the first n plans give up on their first tick ("route keeps stalling"); LOOTFAIL=1 only the loot spot's
let warpReq = null, quickFails = +(process.env.QUICKFAIL || 0), warpFail = false;
const warps = [];
global.etherwarp = { stop() { warpReq = null; warpFail = false; }, failed: () => false, pathfindFailed: () => warpFail,
  pathfindTo(x, y, z) { if (warpFail) return false; if (quickFails > 0 && (!process.env.LOOTFAIL || z === 551)) { quickFails--; warpFail = true; return false; } if (!warpReq || warpReq.k !== `${x},${y},${z}`) warpReq = { k: `${x},${y},${z}`, at: now + 200 }; if (now < warpReq.at) return false;
    if (Math.floor(P.x) !== x || Math.floor(P.z) !== z) { P.x = x + 0.5; P.y = y + 1; P.z = z + 0.5; warps.push(`${x},${y},${z}`); } return true; }, findPathAsync: () => ({ status: () => "no_path", result: () => null, error: () => null, cancel() {} }) };
require("./fake_travel")({ pos: () => ({ x: P.x, y: P.y, z: P.z }), setTarget: (t) => { navT = { x: t.x, z: t.z }; P.y = t.y; }, now: () => now });
let mainH = null, mods = [];
global.module = undefined;
function load(f, cache) { if (cache[f]) return cache[f].exports; const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {}, create: (cfg) => { const mod = { cfg, on: false, enabled() { return this.on; }, toggle(v) { if (v === this.on) return; this.on = v; (v ? cfg.onEnable : cfg.onDisable)?.(); } }; mods.push(mod); return mod; }, export: (h) => { mainH = h; } }; cache[f] = m; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "").replace(/\.js$/, "") + ".js", cache)); return m.exports; }
load("main.js", {});
// RESTORED=1: a saved on state only enables the module when restoreEnabled allows it
const runMod = mods.find((m) => m.cfg.name === "Crystal Placer");
if (process.env.RESTORED) {
  if (runMod.cfg.restoreEnabled !== false) runMod.toggle(true);
} else {
  if (!process.env.EARLY) now += 5000;
  runMod.toggle(true);
}
for (let i = 0; i < 20 * 90 && runMod.on; i++) {
  now += 50;
  for (const c of chatLater.splice(0).filter((c) => { if (c.at <= now) return true; chatLater.push(c); return false; })) emit("chatReceive", c.text);
  if (navT) { const d = Math.hypot(navT.x - P.x, navT.z - P.z); if (d <= 1) navT = null; else { const s = Math.min(0.28, d); P.x += (navT.x - P.x) / d * s; P.z += (navT.z - P.z) / d * s; } }
  emit("tick");
}
// aim variety over the run: every click's block offset from the feet
const offs = logs.map((l) => /CLICK .*barrier (\d+) \d+ (\d+) .*from \((\S+), \S+, (\S+)\)/.exec(l)).filter(Boolean).map((m) => `${+m[1] + 0.5 - m[3]},${+m[2] + 0.5 - m[4]}`);
const middles = logs.filter((l) => /AIM \w+: aiming at \(\d+\.50, \S+, \d+\.50\)/.test(l)).length;
logs.push(`CLICK offsets ${offs.length} distinct ${new Set(offs).size}, block middles ${middles}`);
logs.push(`module on: ${runMod.on}`);
logs.push(`warps: ${warps.length}, ended at ${P.x.toFixed(1)} ${P.y} ${P.z.toFixed(1)}`);
console.log(logs.filter((l) => /NOREPLY|SUMMARY|RETRY|SETUP|HAND|AIM|WALK|WARP|LOOT|SLOT|PLACE|CLICK|WARN|RUN|CHAT>|=====|TRAVEL arrived|warps:|module on|saved as on|CROWD/.test(l) && !/ T /.test(l)).map((l) => l.replace(/^\[NUC\] /, "").slice(0, 330)).join("\n"));
