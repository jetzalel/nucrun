require("./fake_polinex");
global.script = { get: () => null, set() {} };
const fs = require("fs");
const assert = require("assert");
global.on = () => {};
global.player = { motionX: () => 0, motionZ: () => 0 };
const source = fs.readFileSync(process.argv[2], "utf8")
  .replace('  const aimTarget =', '  opts.capture({ reaim, aimedPlan });\n  const aimTarget =')
  .replace('function hopFrom(p, look, nodes, i0, cum, solid, st, minSave = MIN_SAVE) {', 'function hopFrom(p, look, nodes, i0, cum, solid, st, minSave = MIN_SAVE) { return opts.candidate(look);')
  .replace('function runHop(p, look, nodes, solid) {', 'function runHop(p, look, nodes, solid) { return opts.candidate(look);')
  .replace('function forgiving(p, anchor, nodes, i0, cum, solid, st) {', 'function forgiving(p, anchor, nodes, i0, cum, solid, st) { return anchor.safe;')
  .replace('function aimedHop(p, look, t, solid, lift = JUMP_LIFT, thin = false, margin = false, walk = null) {', 'function aimedHop(p, look, t, solid, lift = JUMP_LIFT, thin = false, margin = false, walk = null) { return { hop: opts.candidate(look) };')
  .replace('function aimedForgiving(p, look, t, solid, st, area = null) {', 'function aimedForgiving(p, look, t, solid, st, area = null) { return opts.candidate(look).anchor.safe;');
const m = { exports: {} };
new Function("module", "exports", "require", source)(m, m.exports, () => ({}));
let api;
let candidate = look => ({ gain: look.pitch === 28 ? 9 : 5, anchor: { safe: look.pitch !== 28 }, land: {}, saves: 30 });
m.exports({ log() {}, aimAt: () => ({ x: 0, y: 60, z: 60 }), capture: value => { api = value; }, candidate: look => candidate(look) });
const p = { x: 0, y: 60, z: 0 };
const nodes = [p, { x: 0, y: 60, z: 30 }, { x: 0, y: 60, z: 60 }];
assert(api.reaim(p, { yaw: 0, pitch: 28 }, nodes, () => 0, {}).anchor.safe);
console.log("unsafe highest gain falls back to safe angle");
candidate = look => look.pitch === 10 ? { gain: 7, anchor: { safe: true }, land: {}, saves: 40 } : null;
assert.strictEqual(api.reaim(p, { yaw: 0, pitch: 28 }, nodes, () => 0, {}, true).cast.pitch, 10);
console.log("running floor shot recovers forward angle 18 degrees shallower");
candidate = look => ({ gain: look.pitch > 0 ? 9 : 5, anchor: { safe: look.pitch <= 0 }, land: {}, saves: 40 });
const aimed = api.aimedPlan(nodes, p, () => 0, 100000);
assert(aimed && aimed.cast.pitch <= 0);
console.log("aimed fan keeps safe runner up after unsafe winner");
