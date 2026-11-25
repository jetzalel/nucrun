// governor/menugate.js: a module is dropped on the first tick a menu is up, held until after it closes
// usage: node menugate_dry.js <repo>
const create = require(require("path").resolve(process.argv[2], "governor/menugate.js"));
let now = 1e6, up = false, at = { task: "goblin", step: "travel" }, busy = false;
Date.now = () => now;
const out = [];
const gate = create({ up: () => up, at: () => at, busy: () => busy, interrupt: (w) => { out.push(`INT ${w}`); }, close: () => { out.push("CLOSE"); up = false; } });
const run = (label, ms, set) => { set(); out.length = 0; let first = -1; const t0 = now; for (let t = 0; t < ms; t += 50) { now += 50; gate.tick(); if (first < 0 && gate.held()) first = now - t0; } console.log(`${label}: held=${gate.held()} first=${first} out=${out.join(",")}`); };
run("route", 1000, () => { up = true; });
run("closed early", 250, () => { up = false; });
run("closed", 800, () => {});
run("fetch", 1000, () => { up = true; at = { task: "goblin", step: "fetch" }; });
run("no module", 1000, () => { at = null; });
run("bal", 1000, () => { at = { task: "bal", step: "fight" }; });
run("left open", 62000, () => { at = { task: "divan", step: "toKeeper" }; });
run("gone", 2000, () => { up = false; });
run("helper's", 62000, () => { up = true; busy = true; });
