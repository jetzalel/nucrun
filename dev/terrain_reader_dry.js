require("./fake_polinex");
const fs = require("fs"), assert = require("assert");
let bulkCalls = 0, liveCalls = 0, recording = false;
const value = (x, y, z) => y < 60 + ((x + z) % 3 + 3) % 3 ? 1 : 0;
global.player = { pos: () => ({ x: 0.5, y: 61, z: 0.5 }) };
const saved = {
  recording: () => recording, record() { recording = true; }, contains: () => true,
  window(x, y, z, sx, sy, sz) {
    bulkCalls++;
    return Array.from({ length: sx * sy * sz }, (_, i) => value(x + i % sx, y + Math.floor(i / (sx * sz)), z + Math.floor(i / sx) % sz));
  },
};
global.world = { blank: () => saved, code: p => { liveCalls++; return value(p.x, p.y, p.z); } };
const m = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(process.argv[2], "utf8"))(m, m.exports, () => ({}));
const read = m.exports.reader(40, 80, () => {});
assert(read);
for (let x = -16; x < 32; x++) for (let y = 40; y <= 80; y++) for (let z = -16; z < 32; z++) assert.strictEqual(read(x, y, z), value(x, y, z));
assert.strictEqual(read(0, 39, 0), -1);
assert.strictEqual(read(0, 81, 0), -1);
assert.strictEqual(bulkCalls, 10);
assert(liveCalls <= 105);
console.log("94464 block reads use 9 chunk windows and one order probe, with no per-block native reads");
