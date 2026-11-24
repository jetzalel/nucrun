// dry run of planning ahead at the nucleus: the settle after a warp and a world load, only the areas still to do, none with
// the macro off, recording paused when unused. the search itself is faked
// usage: node ahead_dry.js <travel.js>
require("./fake_polinex");
const fs = require("fs"), path = require("path"), assert = require("assert");
let now = 1e9;
Date.now = () => now;
const hooks = {};
global.on = (n, f) => (hooks[n] = hooks[n] || []).push(f);
const emit = (n) => (hooks[n] || []).forEach((f) => f());
const P = { x: 513.5, y: 106, z: 526.5 };
Object.assign(global.player || (global.player = {}), { pos: () => ({ ...P }), onGround: () => true });
global.skyblock = { location: () => "CRYSTAL_HOLLOWS", mana: () => null, lobby: () => ({ serverId: "m1" }),
  chStructures: () => [{ name: "Mines of Divan", x: 600, y: 90, z: 400 }, { name: "Bal", x: 700, y: 60, z: 360 }] };
global.script = { log() {}, get: () => null, set() {}, remove() {} };
const started = [];
let steps = 0, cost = 3, cancelled = 0, lastMs = 0, paused = 0, recording = true;
const terrain = { keep: () => true, clearLobby() {}, chunks: () => 1, pause: () => (recording ? ((recording = false), paused++, true) : false),
  search: (from, goal) => { started.push(goal.x); return { step(ms) { if (ms) { steps++; lastMs = ms; now += cost; } return this.over ? { nodes: [], reached: false, expanded: 1 } : null; }, stop() { this.over = true; }, cancel() { cancelled++; } }; } };
const dir = path.dirname(process.argv[2]);
const load = (file, req) => { const m = { exports: {} }; new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(m, m.exports, req); return m.exports; };
load(process.argv[2], (n) => (n === "./terrain" ? terrain : n === "./zones" ? { forTrip: () => [], contains: () => false, clearLobby() {}, dens: () => [] } : n === "./pathq" ? { pump() {}, stats: () => ({}) } : load(path.join(dir, n + ".js"), () => ({}))));
const run = (ms) => { const end = now + ms; while (now < end) { now += 50; emit("tick"); } };
let left = null;
globalThis.__nucAreasLeft = () => left;
run(20000);
assert.strictEqual(started.length, 0, "macro off: nothing planned");
assert.strictEqual(paused, 1, "macro off: recording paused once");
left = ["bal"];
recording = true;
run(7000);
assert(started.length && started.every((x) => x > 690), "only bal is left: no search toward divan");
assert.strictEqual(lastMs, 3, "3ms a tick");
assert.strictEqual(paused, 1, "a run on: recording goes on");
left = ["divan"];
run(7000);
assert.strictEqual(cancelled, 1, "bal done: its search is dropped");
P.z = 560;
P.x = 400; emit("tick"); P.x = 513.5; emit("tick");
let before = steps;
run(7500);
assert.strictEqual(steps, before, "8s of nothing after a warp");
run(4000);
assert(steps > before, "then it goes on");
emit("worldLoad");
before = steps;
run(7500);
assert.strictEqual(steps, before, "8s of nothing after a world load");
cost = 100;
run(6500);
before = steps;
run(10000);
assert(steps - before <= 70, "slow ticks are charged what they took");
console.log("ahead: all OK");
