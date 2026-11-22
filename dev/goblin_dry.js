// goblin dry run: start 3 blocks flat from the king but 8 below his platform; the planner fails once, the king answers
// "You must hurry!" (stench already on), the den is ~125 blocks away: the crystal's barrier box (513 123 611 .. 523 135
// 621) beside a floor patch is out of the 96-block loaded range at the start, so the first claim spot is an estimate on
// its roof, planned again once it loads. usage: node goblin_dry.js <goblin_holdout dir>
const fakePolinex = require("./fake_polinex");
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
let now = 1e6; Date.now = () => now;
const logs = [], chat = [];
global.on = () => {};
const store = {};
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")), get: (k) => (k in store ? store[k] : null), set: (k, v) => { store[k] = String(v); } };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
// shared travel reads the sidebar area and the structure scanner (to keep out of the goblin queen's den)
global.skyblock = Object.assign({ location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => [], scoreboard: () => [], tablist: () => [], tablistFooter: () => "" }, global.skyblock || {});
const inv = Array(36).fill(null);
inv[1] = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID" };
if (process.env.GOBLIN_NOEGG) global.skyblock.tablistFooter = () => "§a§lActive Effects\n§6King's Scent I §f18m 2s";
// GOBLIN_EGGINV: the egg is only in the main inventory, not the hotbar
else inv[process.env.GOBLIN_EGGINV ? 20 : 5] = { name: "Goblin Egg", id: "GOBLIN_EGG" };
let held = 0;
// GOBLIN_ROUTE: unset = nav.followPath throws (as it used to), the den is reached by shared travel;
// "follow" = followPath works; "nuc" = followPath works and the planned route from the king makes a long detour, so
// /warp nucleus wins; "kingnone" = only the plan from the nucleus is found
const ROUTE = process.env.GOBLIN_ROUTE || "";
// GOBLIN_SILENT=n: the king ignores the first n clicks (tests the give -> approach retry)
const SILENT = Number(process.env.GOBLIN_SILENT || 0);
let clicksSeen = 0;
const P = { x: 388.5, y: 89, z: 604.5, px: 388.5, pz: 604.5 };
const K = { id: 66490, name: "King Yolkar", x: 385.5, y: 97, z: 605.5 };
const plat = (x, y, z) => y === 96 && x >= 380 && x <= 390 && z >= 600 && z <= 610;
const BOX = { x: 513, y: 123, z: 611 };
const inBox = (x, y, z) => x >= BOX.x && x <= BOX.x + 10 && y >= BOX.y && y <= BOX.y + 12 && z >= BOX.z && z <= BOX.z + 10;
const solid = (x, y, z) => { x = Math.floor(x); y = Math.floor(y); z = Math.floor(z); return y < 89 || plat(x, y, z) || inBox(x, y, z) || (y === 122 && Math.abs(x - 509) < 4 && Math.abs(z - 616) < 4); };
// GOBLIN_DENLATE: the den's chunks load only 6s in, so the spot is refined mid-trip (11-17 live: 5 off, 8.5s in)
const denLate = (x, z) => process.env.GOBLIN_DENLATE && now < 1e6 + 6000 && x >= 500 && x <= 535 && z >= 600 && z <= 630;
const loaded = (x, z) => Math.hypot(x - P.x, z - P.z) <= 96 && !denLate(x, z);
global.world = {
  blockAt: (x, y, z) => (!loaded(x, z) ? "minecraft:void_air" : inBox(x, y, z) ? "minecraft:barrier" : solid(x, y, z) ? "minecraft:stone" : "minecraft:air"),
  blockState: (p) => (loaded(p.x, p.z) ? {} : null),
  isSolid: (p) => loaded(p.x, p.z) && solid(p.x, p.y, p.z), canWalkBetween: () => true,
  eyePos: () => ({ x: P.x, y: P.y + 1.62, z: P.z }),
};
// the crosshair lands on the block the last rotation aimed into
let lastAim = null;
const level = () => Math.abs(P.y - 97) < 2;
global.player = { pos: () => ({ x: P.x, y: P.y, z: P.z }), x: () => P.x, y: () => P.y, z: () => P.z, prevX: () => P.px, prevZ: () => P.pz, motionX: () => 0, motionZ: () => 0, yaw: () => 270, pitch: () => 0,
  predictStop: () => process.env.GOBLIN_PREDICT_NULL ? null : ({ x: P.x, y: P.y, z: P.z }),
  itemInfo: (s) => inv[s], etherwarpSlot: () => 1, heldItemSlot: () => held, setHeldItemSlot: (s) => { held = s; return true; }, heldItemName: () => (inv[held] || {}).name || "",
  mouseOverBlock: () => (lastAim && inBox(lastAim.x, lastAim.y, lastAim.z) ? lastAim : null), isKeyDown: () => false, motionY: () => 0,
  leftClick: () => { if (lastAim && inBox(lastAim.x, lastAim.y, lastAim.z)) chat.push({ ms: now + 150, text: "✦ CRYSTAL FOUND (2/5)" }); logs.push(`FAKE left click on ${JSON.stringify(lastAim)}`); return true; },
  rightClick: () => { if (level() && ++clicksSeen > SILENT) chat.push({ ms: now + 200, text: "[NPC] King Yolkar: You must hurry! Get to the Goblin Queen before my stench escapes you!" }); return true; },
  resetWASD() {}, setKey() {}, health: () => 40, onGround: () => true };
// GOBLIN_PLAYER: another player stands on the king, so the crosshair lands on him (a click would open his profile)
const OTHER = { id: 999, name: "JumpingPxl", player: true, x: K.x, y: K.y, z: K.z };
global.entity = { near: () => [{ ...K, player: false }], byId: () => K, mouseOver: () => (level() ? (process.env.GOBLIN_PLAYER ? OTHER : K) : null), visiblePointOn: () => ({ x: K.x, y: 98.4, z: K.z }), standingPosOf: () => null,
  interact: (id) => { if (process.env.GOBLIN_PLAYER && id === K.id && level()) chat.push({ ms: now + 200, text: "[NPC] King Yolkar: You must hurry! Get to the Goblin Queen before my stench escapes you!" }); return true; } };
global.rotation = { generalRotateToVec: (x, y, z) => { lastAim = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }; }, generalRotateToYawPitch() {}, generalIsDone: () => true, generalStopRotation() {}, pathFindStopRotation() {}, generalIsRotating: () => false, etherwarpIsRotating: () => false, pathFindIsRotating: () => false };
let navT = null;
global.nav = { walkTo: (t) => { navT = { ...t }; return true; }, retarget: (t) => { navT = { ...t }; return true; }, finished: () => !navT, failed: () => false, stop() { navT = null; }, awaitingPath: () => false, remainingNodes: () => 0,
  // sync pricing on the game thread waited on polinex's planner (11-02 freezes): goblin must use distancesAsync
  distances: (f, ts) => { console.log("SYNC nav.distances CALLED"); return ts.map((t) => Math.hypot(t.x - f.x, t.z - f.z) * 1.3); },
  distancesAsync: (f, ts) => ({ status: () => "found", costs: () => ts.map((t) => Math.hypot(t.x - f.x, t.z - f.z) * 1.3), result: () => null, error: () => null, cancel() {} }),
  findPathAsync: (from, target, opts) => {
    if (!opts || !("allowEtherwarp" in opts)) return { status: () => "found", result: () => [1], error: () => null, cancel() {} };
    const start = from || { x: Math.floor(P.x), y: Math.floor(P.y) - 1, z: Math.floor(P.z) };
    const nucleus = start.x === 513 && start.z === 526;
    const legs = [start, ...(ROUTE.startsWith("nuc") && !nucleus ? [{ x: 450, y: 97, z: 720 }] : []), target];
    const nodes = [{ ...start, type: "WALK" }];
    for (let i = 1; i < legs.length; i++) {
      const a = legs[i - 1], b = legs[i], n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 5);
      for (let k = 1; k <= n; k++) nodes.push({ x: Math.round(a.x + (b.x - a.x) * k / n), y: Math.round(a.y + (b.y - a.y) * k / n), z: Math.round(a.z + (b.z - a.z) * k / n), type: "WALK" });
    }
    const ready = now + 300;
    const none = ROUTE === "kingnone" && !nucleus;
    return { status: () => (now < ready ? "pending" : none ? "no_path" : "found"), result: () => (now < ready || none ? null : nodes), error: () => null, cancel() {} };
  },
  followPath: (nodes) => {
    if (!ROUTE) throw new Error("is not an enum class");
    const last = nodes[nodes.length - 1];
    navT = { x: last.x + 0.5, z: last.z + 0.5 };
    P.y = last.y + 1;
    logs.push(`FAKE followPath ${nodes.length} nodes to (${last.x}, ${last.y}, ${last.z})`);
    return true;
  } };
global.player.sendCommand = (c) => { logs.push(`FAKE /${c}`); if (c === "warp nucleus") { P.x = 513.5; P.y = 106; P.z = 526.5; navT = null; } };
let w = null, plannerFailsLeft = 1;
global.etherwarp = {
  pathfindTo(x, y, z) {
    if (!w || w.x !== x || w.z !== z) w = { x, z, n: 0 };
    w.n++;
    if (plannerFailsLeft > 0 && w.n === 4) { plannerFailsLeft--; w.fail = true; return false; }
    if (w.fail) return false;
    if (w.n < 8) return false;
    P.x = x + 0.5; P.y = y + 1; P.z = z + 0.5; navT = null; return true;
  },
  failed: () => !!(w && w.fail), pathfindFailed: () => !!(w && w.fail), stop() { w = null; }, range: () => 61,
  findPathAsync: () => ({ status: () => "found", result: () => [{ type: "ETHERWARP" }], error: () => null, cancel() {} }),
};
require("./fake_travel")({ etherRange: 61, pos: () => ({ x: P.x, y: P.y, z: P.z }), setTarget: (t) => { navT = { x: t.x, z: t.z }; P.y = t.y; }, now: () => now });
const tracer = { start() {}, stop(r) { logs.push("STOP " + r); }, log: (k, m) => logs.push(`${((now - 1e6) / 1000).toFixed(2)}s ${k} ${m}`), chatSince: (ms, re) => chat.find((c) => c.ms >= ms && c.ms <= now && re.test(c.text)) || null };
function load(f) { const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {} }; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "").replace(/\.js$/, "") + ".js")); return m.exports; }
const createRunner = load("run.js");
const C = load("crystal.js");
const den = { transform: "rot 0", seat: { x: 518, y: 125, z: 616 }, aim: { x: 518.5, y: 126.5, z: 616.5 }, from: "scan" };
let ended = null;
const box = () => C.findBox("Amber", { min: BOX, what: "test den" });
const r = createRunner(tracer, () => ({ x: 385, y: 97, z: 605, from: "king" }), () => den, (ok) => { ended = ok; }, { box });
r.start();
for (let i = 0; i < 20 * 120 && r.running(); i++) {
  now += 50; P.px = P.x; P.pz = P.z;
  if (navT) { const d = Math.hypot(navT.x - P.x, navT.z - P.z); if (d <= 0.25) navT = null; else { const s = Math.min(0.28, d); P.x += (navT.x - P.x) / d * s; P.z += (navT.z - P.z) / d * s; } }
  r.tick();
}
console.log(logs.filter((l) => /SUMMARY|RETRY|RUN step|KING|GIVE|ROUTE|FAKE|TRAVEL (arrived|switching|planner|goal moved)|WARN planner|DEN|SPOT|STOP|stopped|CLAIM/.test(l)).map((l) => l.slice(0, 220)).join("\n"));
console.log(`=> ended=${ended} at (${P.x.toFixed(1)}, ${P.y.toFixed(1)}, ${P.z.toFixed(1)})`);
