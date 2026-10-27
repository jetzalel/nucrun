// dry run of travel.js edge cases with fake globals. usage: node travel_dry.js <travel.js> <unreachable|deadend|nowarp|queen|noprice|temple|whole|slowwhole|near|nearfail|zone>
// noprice: walkable but nav.distances gives nothing and no whole-way route, so every hop goes out unpriced
// temple: all walkable, the temple's entry line lands mid-planner (noEtherwarp turns on): no warp after it, walks in
// whole: all walkable, the whole-way check finds a route; slowwhole: same but it answers after 2s
// near: all walkable, the goal 40 out; nearfail: the goal 40 out, nav fails the straight walk once
// zone: all walkable, the goal 50 inside a no-warp range: warps only onto its edge, then a plain walk with the
//   teleport item out of hand and every item use dropped inside (none outside)
// queen: all walkable, the goblin queen's den (scanner point) sits on the straight line and the whole-way route goes through it
const fs = require("fs");
const file = process.argv[2], mode = process.argv[3];
let now = 1e6; Date.now = () => now;
const FLOOR = 60;
const P = { x: 0, y: FLOOR, z: 0 };
const handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
const emit = (e, ...a) => (handlers[e] || []).forEach((h) => h(...a));
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
// shared travel reads the sidebar area and the structure scanner (to keep out of the goblin queen's den)
global.skyblock = Object.assign({ location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => [], scoreboard: () => [], tablist: () => [] }, global.skyblock || {});
global.world = {
  blockAt: (x, y, z) => (Math.hypot(x - P.x, z - P.z) > 96 ? "minecraft:void_air" : y < FLOOR ? "minecraft:stone" : "minecraft:air"),
  blockState: (p) => (Math.hypot(p.x - P.x, p.z - P.z) > 96 ? null : {}),
};
let held = 0;
const HOTBAR = [{ id: "ASPECT_OF_THE_END", name: "§9Warped Aspect of the End" }, { id: "DIAMOND_PICKAXE", name: "§aPickaxe" }];
global.packet = { SERVERBOUND_USE_ITEM: "SERVERBOUND_USE_ITEM" };
global.player = { pos: () => ({ ...P }), x: () => P.x, y: () => P.y, z: () => P.z, onGround: () => true, etherwarpSlot: () => 0, resetWASD() {},
  heldItemSlot: () => held, setHeldItemSlot(i) { held = i; return true; }, itemInfo: (i) => HOTBAR[i] || null };
global.rotation = { generalStopRotation() {}, pathFindStopRotation() {} };
let navT = null, navWalkable = ["nowarp", "queen", "noprice", "temple", "whole", "slowwhole", "near", "nearfail", "zone"].includes(mode), navFailAt = 0, farthestHop = 0;
let pricings = 0, wholeFails = mode === "nearfail" ? 1 : 0;
const QUEEN = { name: "Goblin Queen", x: 150, y: FLOOR, z: 0 };
let closestToQueen = Infinity;
if (mode === "queen") {
  global.skyblock.chStructures = () => [QUEEN];
  global.skyblock.scoreboard = () => [Math.hypot(P.x - QUEEN.x, P.z - QUEEN.z) <= 35 ? "⏣ Goblin Queen's Den" : "⏣ Goblin Holdout"];
}
global.nav = {
  walkTo(t) {
    if (!t.final) farthestHop = Math.max(farthestHop, Math.hypot(t.x - P.x, t.z - P.z));
    navT = { ...t };
    const fail = !navWalkable || (t.final && wholeFails > 0 && wholeFails--);
    navFailAt = fail ? now + 100 : 0;
    return true;
  },
  retarget(t) { return this.walkTo(t); },
  followPath(nodes) { const n = nodes[nodes.length - 1]; navT = { x: n.x, y: n.y, z: n.z }; navFailAt = 0; follows++; return true; },
  finished: () => !navT, failed: () => navFailAt && now >= navFailAt, awaitingPath: () => false, remainingNodes: () => 0,
  stop() { navT = null; navFailAt = 0; },
  distances: (from, ts) => (pricings++, mode === "noprice") ? null : ts.map((t) => (navWalkable ? Math.hypot(t.x - from.x, t.z - from.z) * 1.3 : -1)),
  // ASYNC_PRICE=1: the same prices from nav.distancesAsync, answering 150ms later
  distancesAsync: process.env.ASYNC_PRICE ? (from, ts) => ((askedAt, costs) => ({ status: () => (now - askedAt < 150 ? "pending" : costs ? "found" : "unavailable"), costs: () => (now - askedAt < 150 ? null : costs), cancel() {} }))(now, global.nav.distances(from, ts)) : undefined,
  // the whole-way route is a straight line of nodes (through the den, in queen mode)
  findPathAsync: (from, to) => ((askedAt) => ({ status: () => (mode === "slowwhole" && now - askedAt < 2000 ? "pending" : navWalkable && mode !== "noprice" ? "found" : "no_path"), result: () => Array.from({ length: 21 }, (_, i) => ({ x: P.x + (to.x - P.x) * i / 20, y: FLOOR, z: P.z + (to.z - P.z) * i / 20, type: "WALK" })), error: () => null, cancel() {} }))(now),
};
let warp = null, blockedUntilX = mode === "nowarp" ? 30 : -1;
let inTemple = false, plannerCalls = 0, warpCallsInside = 0;
const ZONE = { name: "the test temple", x0: 250, x1: 400, z0: -50, z1: 50 };
const inZone = () => mode === "zone" && P.x >= ZONE.x0 && P.x <= ZONE.x1 && Math.abs(P.z) <= 50;
let follows = 0, warpLandedX = null, zoneWarps = 0, usesIn = 0, droppedIn = 0, usesOut = 0, droppedOut = 0, heldTeleportInside = 0;
global.etherwarp = {
  pathfindTo(x, y, z) {
    if (inTemple) warpCallsInside++;
    if (inZone()) zoneWarps++;
    if (mode === "temple" && ++plannerCalls === 5) inTemple = true;
    if (mode === "deadend") { warp = { fail: true }; return false; }
    if (!warp || warp.x !== x) warp = { x, z, n: 0 };
    warp.n++;
    if (P.x < blockedUntilX) { if (warp.n === 3) emit("chatReceive", "§cYou cannot use this item here!"); return false; }
    if (warp.n < 10) return false;
    P.x = x + 0.5; P.y = y + 1; P.z = z + 0.5; warp = null; if (warpLandedX === null) warpLandedX = P.x; return true;
  },
  stop() { warp = null; }, failed: () => !!(warp && warp.fail), pathfindFailed: () => false, range: () => 57,
  findPathAsync: () => {
    if (inTemple) warpCallsInside++;
    const notReady = notReadyLeft-- > 0;
    return { status: () => (mode === "deadend" ? "no_path" : notReady ? "unavailable" : "found"), result: () => [{ type: "ETHERWARP" }], error: () => (notReady ? "Native world data along the route is not ready" : null), cancel() {} };
  },
};
let notReadyLeft = Number(process.env.NOTREADY || 0);
const mod = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(mod, mod.exports, () => ({}));
const createTravel = mod.exports;
const goal = mode === "nowarp" ? { x: 60.5, y: FLOOR, z: 0.5 } : /^near/.test(mode) ? { x: 40.5, y: FLOOR, z: 0.5 } : { x: 300.5, y: FLOOR, z: 0.5 };
const logs = [];
const trip = createTravel({
  log: (k, m) => logs.push(`${((now - 1e6) / 1000).toFixed(2)}s ${k} ${m}`),
  walk: goal, walkRange: 3,
  landing: () => ({ x: Math.floor(goal.x), y: FLOOR - 1, z: Math.floor(goal.z) }),
  distance: () => Math.hypot(P.x - goal.x, P.z - goal.z),
  arrived: () => Math.hypot(P.x - goal.x, P.z - goal.z) <= 3,
  noEtherwarp: mode === "temple" ? () => inTemple : undefined,
  noWarpZone: mode === "zone" ? ZONE : undefined,
});
trip.begin();
let res = "moving";
for (let i = 0; i < 20 * 60 && res === "moving"; i++) {
  now += 50;
  if (navT && navWalkable) { const d = Math.hypot(navT.x - P.x, navT.z - P.z); const s = Math.min(0.28, d); if (d > 0.01) { P.x += (navT.x - P.x) / d * s; P.z += (navT.z - P.z) / d * s; } }
  res = trip.tick();
  if (mode === "zone" && i % 10 === 0) {
    let dropped = false;
    emit("packetSend", { name: packet.SERVERBOUND_USE_ITEM, cancel() { dropped = true; } });
    if (inZone()) { usesIn++; droppedIn += dropped; if (held === 0) heldTeleportInside++; } else { usesOut++; droppedOut += dropped; }
  }
  closestToQueen = Math.min(closestToQueen, Math.hypot(P.x - QUEEN.x, P.z - QUEEN.z));
}
console.log(logs.filter((l) => !/ NAV /.test(l)).map((l) => l.slice(0, 200)).join("\n"));
console.log(`hop pricings: ${pricings}`);
console.log(`==> ${mode}: ${res} at x=${P.x.toFixed(1)} after ${((now - 1e6) / 1000).toFixed(1)}s`);
if (mode === "noprice") console.log(`farthest hop walked: ${farthestHop.toFixed(1)}`);
if (mode === "temple") console.log(`planner calls before the temple: ${plannerCalls - warpCallsInside}, warp calls inside: ${warpCallsInside}`);
if (mode === "zone") console.log(`first warp landed at x=${warpLandedX}, warps inside: ${zoneWarps}, plain follows: ${follows}, uses dropped inside ${droppedIn}/${usesIn} outside ${droppedOut}/${usesOut}, teleport item held inside: ${heldTeleportInside}`);
if (mode === "queen") console.log(`closest to the queen: ${closestToQueen.toFixed(1)}`);
