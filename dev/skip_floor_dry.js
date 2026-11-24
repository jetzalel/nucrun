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
new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(mod, mod.exports, (n) => (n === "./runstat" ? stub : {}));
const skip = mod.exports(tracer, () => {});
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
skip.start({ orange, red });
for (const l of lines) if (/^(SETUP|WARN)/.test(l)) console.log(l);
// the corner check: riding 0.39 over the stand floor, 0.2 either way; the 11-13 run stuck at rel y 2.390
const standY = JSON.parse(lines.find((l) => /^SETUP stand=/.test(l)).match(/stand=(\{[^}]*\})/)[1]).y;
const live = red.y + 2.39;
console.log(`live stuck spot rel y 2.390 ${Math.abs(live - standY - 0.39) <= 0.2 ? "counts" : "does not count"} as riding on the floor`);
