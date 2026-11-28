// dry run of jungle_temple/skip.js setup: where it stands and wedges for the usual skip and one set a block high
// usage: node skip_floor_dry.js <skip.js> <usual|high|air|low|wall|wallloose>
// wall / wallloose: dropped inside the wall west of red, still mounted or not (11-23 21:43)
// low: red's block is the ceiling of a skip dug 2 under the usual floor, the block before red open down there too
// usual: the floor block at red. air: red is the air over the floor. high (11-13 live, red 270,85,349): air at
// red with cobblestone over it, so the skip is ridden 2 over red instead of 1
require("./fake_polinex");
const fs = require("fs");
const [file, mode] = process.argv.slice(2);
const red = { x: 270, y: 85, z: 349 }, orange = { x: 270, y: 85, z: 366 };
const solidAt = new Set();
const put = (x, y, z) => solidAt.add(`${x},${y},${z}`);
// usual: the floor block is red itself; air/high: the waypoint is the air over the floor
for (let z = red.z; z <= orange.z; z++) for (let y = red.y - 3; y <= (mode === "usual" || mode === "low" ? red.y : red.y - 1); y++) put(red.x, y, z);
// as logged live: red air with cobblestone over it, and the walk to it rode 2.0 over red (on y+1)
if (mode === "high") {
  // as logged live: 83-85 air under the raised red with something solid at 82, which a downward search stood on
  for (let y = red.y - 3; y <= red.y; y++) solidAt.delete(`${red.x},${y},${red.z}`);
  put(red.x, red.y - 3, red.z);
  put(red.x, red.y + 1, red.z);
  // live a search for 2 free blocks over 86 failed there and fell to 83: something sits at 88 over red
  put(red.x, red.y + 3, red.z);
  for (let z = red.z + 1; z <= red.z + 3; z++) { put(red.x, red.y, z); put(red.x, red.y + 1, z); }
}
if (mode === "low") {
  for (let z = red.z; z <= red.z + 3; z++) solidAt.delete(`${red.x},${red.y - 1},${z}`);
  for (let z = red.z + 1; z <= red.z + 3; z++) solidAt.delete(`${red.x},${red.y},${z}`);
}
const lines = [], says = [];
let riding = false;
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.script = { chat: (m) => says.push(String(m).replace(/§./g, "")), get: () => null, set() {} };
global.skyblock = { tablist: () => [] };
global.rotation = { generalRotateToYawPitch() {}, generalStopRotation() {}, generalRotateToVec() {}, lookTo: () => null };
global.world = {
  isSolid: (b) => solidAt.has(`${Math.floor(b.x)},${Math.floor(b.y)},${Math.floor(b.z)}`),
  blockAt: (x, y, z) => (solidAt.has(`${x},${y},${z}`) ? "minecraft:cobblestone" : "minecraft:air"),
};
const P = { x: orange.x + 0.5, y: orange.y + 1, z: orange.z + 0.5 };
global.player = {
  fishingRodSlot: () => 1, itemId: () => "ROD", itemInfo: () => null, fishingHook: () => null,
  yaw: () => 90, pitch: () => 54, health: () => 40, x: () => P.x, y: () => P.y, z: () => P.z, pos: () => ({ ...P }),
  setKey() {}, setSneaking() {}, resetWASD() {},
};
const tracer = { log: (k, m) => lines.push(`${k} ${m}`), start() {}, stop() {}, setRodOut() {}, pet: () => "Mole", riding: () => riding, rodOut: () => false };
const stub = () => ({ begin() {}, step() {}, end() {} });
const mod = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(mod, mod.exports, (n) => (n === "./runstat" ? stub : n === "./walker" ? { stop() {}, ether: { stop() {} } } : n === "./runkit" ? require(require("path").join(require("path").dirname(file), "runkit.js")) : {}));
const skip = mod.exports(tracer, () => {});
// corner: riding flush with the west wall at the north end (z 0.14, 11-23 m101DT); the armadillo slides along it the way
// we look, 0.1 a tick, slower into the wall. cornerstuck: it never moves
if (mode === "corner" || mode === "cornerstuck" || mode === "cornerok") {
  let t = 1e6, W = false, yaw = 92;
  Date.now = () => t;
  riding = true;
  Object.assign(P, { x: red.x + 0.145, y: red.y + 0.39, z: red.z + (mode === "cornerok" ? 0.55 : 0.14) });
  Object.assign(global.player, { setKey: (k, on) => { if (k === "forward") W = on; }, yaw: () => yaw, heldItemSlot: () => 1, setHeldItemSlot() {}, vehicle: () => ({ id: 1 }) });
  Object.assign(global.rotation, { generalRotateToYawPitch: (y) => { yaw = y; lines.push(`yaw ${y.toFixed(0)}`); }, generalIsDone: () => true });
  Object.assign(global, { entity: { mouseOver: () => null } });
  Object.assign(tracer, { tick() {}, petIs: () => true, chatSince: () => null });
  skip.start({ orange, red }, "corner");
  for (let i = 0; i < 200 && !lines.some((l) => /wedged/.test(l)); i++) {
    t += 50;
    skip.tick();
    if (W && mode !== "cornerstuck") P.z = Math.min(red.z + 0.9, Math.max(red.z + 0.13, P.z + Math.cos((yaw * Math.PI) / 180) * 0.1));
  }
  for (const l of lines) if (/CORNER|yaw|too far/.test(l)) console.log(l);
  if (says.length) console.log(`says: ${says.join(" | ")}`);
  process.exit(0);
}
if (mode === "wall" || mode === "wallloose") {
  const wp = { orange, red };
  lines.push(`at orange inWall=${skip.inWall(wp)}`);
  Object.assign(P, { x: red.x - 0.2, y: red.y + 1.39, z: red.z + 0.14 });
  put(red.x - 1, red.y + 1, red.z);
  put(red.x - 1, red.y + 2, red.z);
  riding = mode === "wall";
  const how = skip.inWall(wp);
  lines.push(`in the wall inWall=${how}`);
  if (how === "riding") skip.resume(wp);
  Object.assign(P, { x: red.x + 0.4, z: red.z + 0.6 });
  lines.push(`in red inWall=${skip.inWall(wp)}`);
  for (const l of lines) if (/inWall|RESUME|WARN/.test(l)) console.log(l);
  console.log(`says: ${says.join(" | ")}`);
  process.exit(0);
}
if (mode === "through") {
  const wp = { orange, red };
  lines.push(`at orange through=${skip.throughWall(wp)}`);
  // 11-24 12:23: dropped on the landing tick
  Object.assign(P, { x: red.x - 3.14, y: red.y - 2, z: red.z + 0.16 });
  lines.push(`in the temple through=${skip.throughWall(wp)}`);
  skip.resume(wp, "land");
  Object.assign(P, { x: red.x + 60, y: red.y + 30, z: red.z });
  lines.push(`away through=${skip.throughWall(wp)}`);
  for (const l of lines) if (/through|RESUME|WARN/.test(l)) console.log(l);
  console.log(`says: ${says.join(" | ")}`);
  process.exit(0);
}
skip.start({ orange, red });
for (const l of lines) if (/^(SETUP|WARN)/.test(l)) console.log(l);
// the corner check: riding 0.39 over the stand floor, 0.2 either way; the 11-13 run stuck at rel y 2.390
const standY = JSON.parse(lines.find((l) => /^SETUP stand=/.test(l)).match(/stand=(\{[^}]*\})/)[1]).y;
const live = red.y + 2.39;
console.log(`live stuck spot rel y 2.390 ${Math.abs(live - standY - 0.39) <= 0.2 ? "counts" : "does not count"} as riding on the floor`);
