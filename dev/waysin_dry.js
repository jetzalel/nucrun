// jungle_temple/waysin.js: the temple's quickest way in, kept per guardian origin and across a reload
// usage: node dev/waysin_dry.js <jungle_temple dir>
const path = require("path");
const fs = require("fs");
const file = path.resolve(process.argv[2], "waysin.js");
const store = {};
global.script = { get: (k) => store[k] ?? null, set: (k, v) => { store[k] = v; } };
let now = 1e6;
Date.now = () => now;
const logs = [];
const ok = (c, what) => console.log(`${c ? "OK " : "BAD"} ${what}`);
const fmt = (b) => `(${b.x}, ${b.y}, ${b.z})`;
let gone = null;
const load = () => {
  const m = { exports: {} };
  new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(m, m.exports, require);
  return m.exports.createWaysIn({ log: (k, msg) => logs.push(`${k} ${msg}`), fmt, floorOk: (b) => !(gone && b.x === gone.x && b.z === gone.z) });
};
const A = { x: 322, y: 117, z: 423 }, B = { x: 600, y: 117, z: 600 };
let w = load();
ok(w.best(A) === null, "nothing kept yet");
w.learn(A, { x: 322, y: 110, z: 494 }, 9000);
now += 1000;
w.learn(A, { x: 399, y: 119, z: 447 }, 24000);
ok(w.best(A).block.z === 494, "the quicker of two ways in is the best");
now += 1000;
w.learn(A, { x: 323, y: 110, z: 495 }, 15000);
ok(w.best(A).ms === 9000, "the same way in walked slower later keeps its quickest time");
w.learn(A, { x: 323, y: 110, z: 495 }, 7000);
ok(w.best(A).ms === 7000 && w.all().filter((x) => x.o.x === 322).length === 2, "and a quicker walk of it updates it, still one entry");
ok(w.best(B) === null, "another temple (another lobby) has none");
w = load();
ok(w.best(A) && w.best(A).ms === 7000, "kept across a reload");
gone = { x: 323, z: 495 };
ok(w.best(A).block.x === 399, "a way in whose floor is gone falls back to the next best");
ok(logs.some((l) => /WAYIN walked in from \(322, 110, 494\) in 9\.0s, the first for this temple/.test(l)), "logs the first");
console.log("waysin: done");
