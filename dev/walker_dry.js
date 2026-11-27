// dry run of the shared walker (walker.js + pathq) against a fake async planner: the contract the modules rely on
// when they swap nav.walkTo / etherwarp.pathfindTo for it. prints "OK <name>" or "BAD <name>: why" per scenario.
// usage: node walker_dry.js <module dir>
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const path = require("path");
const dir = process.argv[2];
let now = 1e6; Date.now = () => now;
const handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
const tick = () => { now += 50; move(); (handlers.tick || []).forEach((h) => h()); };
const logs = [];
global.script = { log: (m) => logs.push(m) };
global.world = { isSolid: (b) => b.y < 60 };
global.rotation = { looked: null, generalRotateToVec(x, y, z) { this.looked = { x, y, z }; }, generalStopRotation() {}, pathFindStopRotation() {} };

const P = { x: 0, y: 60, z: 0 };
let F = {};
global.player = { pos: () => ({ ...P }), resetWASD() {} };
// planner fakes: answers 100ms later; F holds the scenario's rules
let queries = 0, inflight = 0, maxInflight = 0;
function query(result, costs) {
  queries++; inflight++; maxInflight = Math.max(maxInflight, inflight);
  const at = now; let st = "pending";
  const settle = () => { if (st === "pending" && now - at >= 100) { st = result ? "found" : "no_path"; inflight--; } };
  return { status() { settle(); return st; }, result: () => result, costs: () => costs || null, error: () => null, cancel() { if (st === "pending") inflight--; st = "cancelled"; } };
}
const line = (a, b, type) => { const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3)); return Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + (b.x - a.x) * i / n, y: 60, z: a.z + (b.z - a.z) * i / n, type: i ? type : "WALK" })); };
let follow = null, followCalls = 0, walkToCalls = 0, stops = 0;
global.nav = {
  findPathAsync: (from, to) => query(F.noWalk ? null : line(P, to, "WALK")),
  followPath(nodes) { followCalls++; if (F.followThrows) throw new Error("not an enum class"); follow = { nodes, i: 0 }; return true; },
  walkTo(t) { walkToCalls++; follow = { nodes: [{ ...t }], i: 0 }; return true; },
  finished: () => !follow, failed: () => !!F.navFailed, stop() { stops++; follow = null; }, remainingNodes: () => (follow ? follow.nodes.length - follow.i : 0), awaitingPath: () => false,
};
let warpCalls = 0, legacyPathfind = 0;
global.etherwarp = {
  findPathAsync: (from, to) => query(F.noWarp ? null : F.badNodes ? [{ type: "ETHERWARP" }] : [{ x: P.x, y: 60, z: P.z, type: "WALK" }, { x: P.x + 5, y: 60, z: P.z, type: "WALK" },
    ...(F.hops || []).filter((h) => h.x > P.x).map((h) => ({ x: h.x + 0.5, y: h.y + 1, z: h.z + 0.5, block: h, type: "ETHERWARP" })),
    { x: to.x + 0.5, y: to.y + 1, z: to.z + 0.5, block: { x: to.x, y: to.y, z: to.z }, type: "ETHERWARP" }]),
  etherwarpTo(x, y, z) { warpCalls++; if (F.neverLand) return false; P.x = x + 0.5; P.y = y + 1; P.z = z + 0.5; return true; },
  onBlock: (x, y, z) => Math.floor(P.x) === x && Math.floor(P.z) === z && Math.abs(P.y - (y + 1)) < 0.6,
  failed: () => !!F.etherFailed, pathfindFailed: () => !!F.etherPathfindFailed, stop() {},
  pathfindTo(x, y, z) { legacyPathfind++; P.x = x + 0.5; P.y = y + 1; P.z = z + 0.5; return true; },
};
function move() {
  if (!follow || F.stuck) return;
  let step = 0.6;
  while (step > 0 && follow && follow.i < follow.nodes.length) {
    const n = follow.nodes[follow.i], d = Math.hypot(n.x - P.x, n.z - P.z);
    if (d <= step) { P.x = n.x; P.z = n.z; step -= d; follow.i++; } else { P.x += (n.x - P.x) / d * step; P.z += (n.z - P.z) / d * step; step = 0; }
  }
  if (follow && follow.i >= follow.nodes.length) follow = null;
}

const cache = {};
function req(p) {
  const name = p.replace(/^\.\//, "").replace(/\.js$/, "");
  if (cache[name]) return cache[name].exports;
  const m = { exports: {} };
  cache[name] = m;
  new Function("module", "exports", "require", fs.readFileSync(path.join(dir, `${name}.js`), "utf8"))(m, m.exports, req);
  return m.exports;
}
const walker = req("./walker");

let bad = 0;
function scenario(name, rules, fn) {
  Object.assign(P, { x: 0, y: 60, z: 0 });
  F = rules; follow = null; if (globalThis.__nucLobby.legMem && !rules.keepLegs) { globalThis.__nucLobby.legMem.legs = []; globalThis.__nucLobby.legMem.last = {}; } queries = 0; maxInflight = 0; followCalls = 0; walkToCalls = 0; warpCalls = 0; legacyPathfind = 0; rotation.looked = null;
  walker.stop(); walker.ether.stop(); logs.length = 0;
  const why = fn();
  if (why) { bad++; console.log(`BAD ${name}: ${why}`); console.log(logs.map((l) => `    ${l}`).join("\n")); } else console.log(`OK ${name}`);
}
const until = (cond, ticks = 400) => { for (let i = 0; i < ticks && !cond(); i++) tick(); return cond(); };

scenario("a walk is planned off-thread, followed, and finishes in arrival range with its end look", {}, () => {
  if (!walker.walkTo({ x: 30, y: 60, z: 0 }, { arrivalRange: 2, endLook: { x: 31, y: 61, z: 0 } })) return "walkTo said no";
  if (!walker.awaitingPath()) return "not awaiting its plan";
  if (!until(() => walker.finished())) return "never finished";
  if (Math.abs(P.x - 30) > 2.1) return `finished ${Math.abs(P.x - 30).toFixed(1)} out`;
  if (followCalls !== 1 || walkToCalls !== 0) return `follow ${followCalls}, walkTo ${walkToCalls}`;
  if (!rotation.looked) return "end look not turned to";
  return null;
});
scenario("asking again for the walk under way doesn't plan it again", {}, () => {
  walker.walkTo({ x: 30, y: 60, z: 0 });
  for (let i = 0; i < 5; i++) { walker.walkTo({ x: 30, y: 60, z: 0 }); tick(); }
  return queries === 1 ? null : `${queries} queries`;
});
scenario("a short walk the planner turns down gets nav.walkTo's own try", { noWalk: true }, () => {
  walker.walkTo({ x: 12, y: 60, z: 0 });
  if (!until(() => walker.finished() || walker.failed())) return "nothing happened";
  return walkToCalls === 1 && walker.finished() ? null : `walkTo ${walkToCalls}, failed ${walker.failed()}`;
});
scenario("a long walk the planner turns down fails without nav.walkTo", { noWalk: true }, () => {
  walker.walkTo({ x: 80, y: 60, z: 0 });
  if (!until(() => walker.failed())) return "never failed";
  return walkToCalls === 0 ? null : "nav.walkTo was asked";
});
scenario("a follower that throws hands the walk to nav.walkTo", { followThrows: true }, () => {
  walker.walkTo({ x: 30, y: 60, z: 0 });
  until(() => walker.finished() || walker.failed());
  return walkToCalls === 1 ? null : `walkTo ${walkToCalls}`;
});
scenario("idle, finished and failed are nav's own (a module's own followPath)", { navFailed: true }, () => {
  walker.release();
  follow = { nodes: [{ x: 5, y: 60, z: 0 }], i: 0 };
  return !walker.finished() && walker.failed() ? null : `finished ${walker.finished()} failed ${walker.failed()}`;
});
scenario("a planner warp walks its walk piece, warps, and arrives", {}, () => {
  let ok = false;
  for (let i = 0; i < 200 && !ok; i++) { ok = walker.ether.pathfindTo(40, 59, 0); tick(); }
  if (!ok) return "never arrived";
  if (warpCalls < 1 || followCalls < 1) return `warps ${warpCalls}, follows ${followCalls}`;
  return legacyPathfind === 0 ? null : "used polinex's pathfindTo";
});
scenario("a warp leg that got there is kept for the lobby and run from memory next time, nothing planned (user 11-22)", { hops: [{ x: 20, y: 59, z: 0 }] }, () => {
  let ok = false;
  for (let i = 0; i < 200 && !ok; i++) { ok = walker.ether.pathfindTo(40, 59, 0); tick(); }
  if (!ok) return "first leg never arrived";
  if (!logs.some((l) => /kept this warp leg to/.test(l))) return "first leg not kept";
  walker.ether.stop();
  Object.assign(P, { x: 1, y: 60, z: 0 });
  const before = queries;
  ok = false;
  for (let i = 0; i < 200 && !ok; i++) { ok = walker.ether.pathfindTo(40, 59, 0); tick(); }
  if (!ok) return "second leg never arrived";
  if (!logs.some((l) => /warp leg to .* from memory: 2 warp/.test(l))) return "second leg not from memory";
  return queries === before ? null : `${queries - before} planner queries on the second leg`;
});
scenario("a kept leg is per start: from 20 away it plans afresh", { hops: [{ x: 20, y: 59, z: 0 }] }, () => {
  let ok = false;
  for (let i = 0; i < 200 && !ok; i++) { ok = walker.ether.pathfindTo(40, 59, 0); tick(); }
  walker.ether.stop();
  Object.assign(P, { x: -20, y: 60, z: 0 });
  const before = queries;
  ok = false;
  for (let i = 0; i < 200 && !ok; i++) { ok = walker.ether.pathfindTo(40, 59, 0); tick(); }
  return ok && queries > before && !logs.some((l) => /from memory/.test(l)) ? null : `arrived ${ok}, queries ${queries - before}`;
});
scenario("no etherwarp route: pathfindFailed, not failed", { noWarp: true }, () => {
  for (let i = 0; i < 20; i++) { walker.ether.pathfindTo(40, 59, 0); tick(); }
  return walker.ether.pathfindFailed() && !walker.ether.failed() ? null : `pathfindFailed ${walker.ether.pathfindFailed()} failed ${walker.ether.failed()}`;
});
scenario("a warp that never lands is cast twice, then failed", { neverLand: true }, () => {
  for (let i = 0; i < 200 && !walker.ether.failed(); i++) { walker.ether.pathfindTo(40, 59, 0); tick(); }
  return walker.ether.failed() ? null : "never failed";
});
scenario("a plan without positions runs polinex's pathfindTo", { badNodes: true }, () => {
  let ok = false;
  for (let i = 0; i < 20 && !ok; i++) { ok = walker.ether.pathfindTo(40, 59, 0); tick(); }
  return ok && legacyPathfind > 0 ? null : `arrived ${ok}, legacy ${legacyPathfind}`;
});
scenario("idle, the warp flags are polinex's own (a plain etherwarpTo)", { etherFailed: true, etherPathfindFailed: true }, () => {
  walker.ether.stop();
  return walker.ether.failed() && walker.ether.pathfindFailed() ? null : "not delegated";
});
scenario("stop() leaves a planner warp under way running", {}, () => {
  walker.ether.pathfindTo(40, 59, 0);
  for (let i = 0; i < 3; i++) tick();
  walker.stop();
  let ok = false;
  for (let i = 0; i < 200 && !ok; i++) { ok = walker.ether.pathfindTo(40, 59, 0); tick(); }
  return ok ? null : "the warp was dropped";
});
scenario("a walk and a planner warp never plan at the same time", {}, () => {
  walker.walkTo({ x: 30, y: 60, z: 0 });
  walker.ether.pathfindTo(40, 59, 0);
  for (let i = 0; i < 40; i++) tick();
  return maxInflight === 1 ? null : `${maxInflight} at once`;
});
scenario("a plan opening with a hop it may not land on fails without casting", { hops: [{ x: 20, y: 59, z: 0 }] }, () => {
  const noLand = (b) => (b.x === 20 ? "inside the temple" : null);
  for (let i = 0; i < 40 && !walker.ether.pathfindFailed(); i++) { walker.ether.pathfindTo(40, 59, 0, { noLand }); tick(); }
  if (!walker.ether.pathfindFailed()) return "never failed";
  if (warpCalls) return `${warpCalls} warp(s) cast`;
  return logs.some((l) => /opens with a hop onto \(20\.0, 59\.0, 0\.0\) \(inside the temple\)/.test(l)) ? null : "no log of the hop";
});
scenario("a plan with a bad later hop runs the hops before it, then plans again", { hops: [{ x: 15, y: 59, z: 0 }, { x: 25, y: 59, z: 0 }] }, () => {
  const noLand = (b) => (b.x === 25 ? "refused before" : null);
  for (let i = 0; i < 200 && !walker.ether.pathfindFailed() && !walker.ether.failed(); i++) { if (walker.ether.pathfindTo(40, 59, 0, { noLand })) break; tick(); }
  if (warpCalls !== 1) return `${warpCalls} warps`;
  const last = walker.ether.lastHop();
  if (!last || last.x !== 15) return `last hop ${JSON.stringify(last)}`;
  return queries >= 2 ? null : `${queries} plan(s)`;
});
console.log(bad ? `${bad} BAD` : "walker: all OK");
