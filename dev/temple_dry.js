// dry run of jungle_temple/temple.js (is travel inside the temple) with fake globals.
// usage: node temple_dry.js <temple.js> <walk|nospeed|startinside|warp>
// walk: entry line, tablist drops a second later, rises again on the way out
// nospeed: no speed line in the tablist, only walking well away from the temple ends it
// startinside: a trip starts next to the temple with no entry line seen
// warp: a lobby change clears it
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
  chStructures: () => [{ name: "Jungle Temple", x: 0, y: 100, z: 0 }],
};
global.player = { x: () => P.x, y: () => P.y, z: () => P.z };
const mod = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(mod, mod.exports, () => ({}));
const temple = mod.exports;
temple.attach((k, m) => console.log(`${((now - 1e6) / 1000).toFixed(2)}s ${k} ${m}`));
const ticks = (n) => { for (let i = 0; i < n; i++) { now += 50; emit("tick"); } };
const state = (label) => console.log(`${label}: inside=${temple.inside()}`);

if (mode === "startinside") {
  P.x = 20;
  temple.checkStart();
  state("trip start");
  P.x = 80;
  ticks(40);
  state("walked off");
} else {
  P.x = 45;
  ticks(10);
  state("before the line");
  emit("chatReceive", "§cYou are entering the jungle temple, your speed is reduced and your jump boost will not work!");
  state("line, before a tick");
  ticks(1);
  state("line");
  if (mode === "walk") {
    ticks(20);
    speed = 120;
    ticks(20);
    state("tablist dropped");
    speed = 300;
    ticks(10);
    state("tablist back");
  } else if (mode === "nospeed") {
    ticks(100);
    state("still near");
    P.x = 80;
    ticks(40);
    state("walked off");
  } else if (mode === "warp") {
    emit("worldLoad");
    state("lobby change");
  }
}
