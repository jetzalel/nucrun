// dry run of jungle_temple/temple.js (is travel inside the temple) with fake globals.
// usage: node temple_dry.js <temple.js> <walk|nospeed|refused|warp>
// walk: entry line 100+ blocks from the scanner point (in game it sits at the temple's edge), tablist drops a
//   second later, rises again on the way out
// nospeed: no speed line in the tablist, stays inside until a lobby change
// refused: "You cannot use this item here!" keeps a trip that started before it walking, not one started after
// warp: a lobby change clears it
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const file = process.argv[2], mode = process.argv[3];
let now = 1e6; Date.now = () => now;
const handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
const emit = (e, ...a) => (handlers[e] || []).forEach((h) => h(...a));
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
const P = { x: 0, y: 100, z: 0 };
let speed = mode === "nospeed" ? null : 300;
global.skyblock = {
  tablist: () => ["Area: Crystal Hollows", " Mining Speed Boost: Available", ...(speed === null ? [] : [` Speed: ✦${speed}`])],
  chStructures: () => [{ name: "Jungle Temple", x: -110, y: 100, z: 0 }],
};
global.player = { x: () => P.x, y: () => P.y, z: () => P.z };
const mod = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(mod, mod.exports, () => ({}));
const temple = mod.exports;
temple.attach((k, m) => console.log(`${((now - 1e6) / 1000).toFixed(2)}s ${k} ${m}`));
const ticks = (n) => { for (let i = 0; i < n; i++) { now += 50; emit("tick"); } };
const state = (label, since) => console.log(`${label}: inside=${temple.inside(since)}`);

if (mode === "refused") {
  const tripAt = now;
  ticks(10);
  state("trip, before a refusal", tripAt);
  emit("chatReceive", "§cYou cannot use this item here!");
  state("trip after a refusal", tripAt);
  ticks(100);
  state("trip, later", tripAt);
  state("a trip started after the refusal", now);
} else {
  ticks(10);
  state("before the line");
  emit("chatReceive", "§cYou are entering the jungle temple, your speed is reduced and your jump boost will not work!");
  state("line, before a tick");
  ticks(1);
  state("line");
  if (mode === "walk") {
    ticks(20);
    speed = 120;
    ticks(200);
    state("tablist dropped, 10s inside");
    speed = 300;
    ticks(10);
    state("tablist back");
  } else if (mode === "nospeed") {
    ticks(400);
    state("20s later");
    emit("worldLoad");
    state("lobby change");
  } else if (mode === "warp") {
    emit("worldLoad");
    state("lobby change");
  }
}
