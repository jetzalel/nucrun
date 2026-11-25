// another player standing in us at a crystal claim (11-19 16:05 goblin: a script user on our exact spot, the
// crosshair on them, the box never clicked). a flat floor at y 60, the box's barriers at x 0..10 y 61..73 z 0..10, us
// at (12.5, 60, 5.5) 1.5 east of it. the crosshair is on the box unless a player stands within 1 of us
// usage: node claim_crowd_dry.js <module dir> <stays|leaves|follows|turn|early>
// turn: nobody around, looking at the box: the claim needs next to no turn; early: the turn never reports done
require("./fake_polinex");
const path = require("path");
const dir = path.resolve(process.argv[2]);
const mode = process.argv[3] || "stays";
global.on = () => {};
let now = 1e6;
Date.now = () => now;
const logs = [];
let spin = 0;
const inBox = (x, y, z) => x >= 0 && x <= 10 && y >= 61 && y <= 73 && z >= 0 && z <= 10;
global.world = {
  isSolid: (p) => p.y < 60 || inBox(p.x, p.y, p.z),
  blockAt: (x, y, z) => (inBox(x, y, z) ? "minecraft:barrier" : y < 60 ? "minecraft:stone" : "minecraft:air"),
  blockState: (x, y, z) => (inBox(x, y, z) ? "minecraft:barrier" : y < 60 ? "minecraft:stone" : "minecraft:air"),
  eyePos: () => ({ x: me.x, y: me.y + 1.62, z: me.z }),
};
const me = { x: 12.5, y: 60, z: 5.5 };
const other = { name: "dtSanta", x: 12.6, y: 60, z: 5.45 };
let look = { yaw: 90, pitch: 5 }, lastAim = null, walk = null, clicks = 0;
const crowding = () => Math.hypot(other.x - me.x, other.z - me.z) < 1;
global.player = {
  pos: () => ({ ...me }), x: () => me.x, y: () => me.y, z: () => me.z, onGround: () => true, motionY: () => 0,
  predictStop: () => ({ ...me }), isKeyDown: () => false, setKey() {}, setKeysTo: (x, y, z) => { const d = Math.hypot(x - me.x, z - me.z), q = Math.min(0.2, d); if (d) { me.x += (x - me.x) / d * q; me.z += (z - me.z) / d * q; } }, jump() {}, resetWASD() {},
  mouseOverBlock: () => (!crowding() && lastAim && inBox(lastAim.x, lastAim.y, lastAim.z) ? lastAim : null),
  leftClick: () => { clicks++; return true; },
};
global.entity = { players: () => [other] };
global.rotation = { generalRotateToVec: (x, y, z) => { spin++; look = { yaw: Math.atan2(-(x - me.x), z - me.z) * 180 / Math.PI, pitch: -Math.atan2(y - me.y - 1.62, Math.hypot(x - me.x, z - me.z)) * 180 / Math.PI }; lastAim = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }; }, generalRotateToYawPitch() {}, generalIsDone: () => true, generalStopRotation() {} };
global.nav = {
  walkTo: (t) => { walk = { to: { ...t }, ticks: 8 }; return true; },
  finished: () => !walk,
  stop() { walk = null; },
  distances: (from, list) => list.map(() => 4),
};
if (mode === "turn" || mode === "early") other.x = 99;
if (mode === "early") global.rotation.generalIsDone = () => false;
// looking west (yaw 90) and a bit down at the box's near face
global.player.yaw = () => look.yaw;
global.player.pitch = () => look.pitch;
const crystal = require(path.join(dir, "crystal.js"));
const box = { min: { x: 0, y: 61, z: 0 }, max: { x: 10, y: 73, z: 10 }, from: "barriers" };
if (mode === "far") {
  // facing along the box's far corner from 3.2 off it: the least turn is far away
  other.x = 99;
  Object.assign(me, { x: 13.4, z: 9.5 });
  global.player.yaw = () => 175;
  const eye = () => ({ x: me.x, y: me.y + 1.62, z: me.z });
  const c = crystal.createClaimClick({ log: (k, m) => logs.push(m), box });
  const outs = [];
  let second = null;
  for (let n = 0; n < 3; n++) {
    let r = null;
    for (let i = 0; i < 200 && !r; i++) { now += 50; r = c.tick(); }
    outs.push(crystal.blockOut(r.block).toFixed(2));
    if (n === 1) second = crystal.blockOut(r.block) <= Math.min(...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((z) => crystal.blockOut({ x: 10, y: 61, z }))) + 1;
    c.reset();
  }
  console.log(`far: outs ${outs.join(" ")}, second aim nearest ${second}`);
  process.exit(0);
}
const clicker = crystal.createClaimClick({ log: (k, m) => logs.push(`${((now - 1e6) / 1000).toFixed(2)}s ${k} ${m}`), box });
let res = null;
for (let i = 0; i < 400 && !res; i++) {
  now += 50;
  if (walk && --walk.ticks <= 0) { Object.assign(me, { x: walk.to.x, z: walk.to.z }); walk = null; }
  if (mode === "leaves" && now - 1e6 > 200) Object.assign(other, { x: 20.5, z: 9.5 });
  if (mode === "follows" && !walk) Object.assign(other, { x: me.x + 0.1, z: me.z });
  res = clicker.tick();
}
for (const l of logs) console.log(l);
console.log(`${mode}: ${res ? (res.clicked ? `clicked (${res.block.x},${res.block.y},${res.block.z}) from ${me.x.toFixed(1)} ${me.z.toFixed(1)}` : `no click: ${res.why}`) : "still working"} after ${((now - 1e6) / 1000).toFixed(2)}s, clicks ${clicks}, turns ${spin}`);
