// goblin holdout part of the nuc run: logs where King Yolkar stands, finds the Amber crystal by scanning for the
// cauldron braziers under it (the crystal itself doesn't always render), and the run hands over the egg and claims the Amber crystal
const createTracer = require("./trace");
const createRunner = require("./run");

const KING_NAME = /king yolkar/i;
const SCAN_RADIUS = 128;
// the nameplate is usually a hologram stand above an unnamed body; bodies this close under it belong to him
const BODY_RADIUS = 1.2;
const BODY_BELOW = 3.5;
// the den sits ~140 blocks from the king, so the scan reaches well past that
const SCAN_CHUNKS = 10;
const SCAN_HEIGHT = 64;
// blocks under the Amber crystal as dumped by the probe (lobby 16:46): fire-topped cauldrons either side of a cyan
// terracotta seat, clay behind. only cauldrons are scanned, the rest confirms the match and its orientation
const THRONE = [
  { x: 305, y: 126, z: 629, id: "minecraft:cauldron" },
  { x: 305, y: 126, z: 635, id: "minecraft:cauldron" },
  { x: 305, y: 127, z: 629, id: "minecraft:fire" },
  { x: 305, y: 127, z: 635, id: "minecraft:fire" },
  { x: 305, y: 126, z: 632, id: "minecraft:cyan_terracotta" },
  { x: 307, y: 127, z: 632, id: "minecraft:clay" },
  { x: 308, y: 127, z: 631, id: "minecraft:clay" },
];
const ANCHOR = THRONE[0];
const SEAT = THRONE[4];
// user's claim spot and look (F3 in the 17:10 lobby, seat 250 119 599, unrotated): offset from the seat block's
// centre, feet two below the seat, facing the throne
const CLAIM = { dx: -2.8, dy: -2, dz: -0.354, yaw: 269.8, pitch: -26.8 };
const argb = (a, rgb) => ((a << 24) | rgb) | 0;
const KING_COLOR = 0xFFAA00;
const MARKER_COLOR = 0xFFFFFF;
const AIM_COLOR = 0xFF8000;

const SAVED_KING_KEY = "king";

module.export(module.create({
  name: "Goblin Holdout Waypoints",
  description: "Logs King Yolkar's spot and finds the Amber crystal from the blocks under it by block scan",
  category: "QOL",
  settings: [
    ButtonSetting("Find Throne Again", "Rescan for the Goblin Queen's throne and report it in chat", () => { den = null; stopScanner(); say("rescanning for the throne"); }),
    ButtonSetting("Reset", "Forget King Yolkar and the found den, look for both again", () => { setKing(null); den = null; stopScanner(); }),
  ],
}));

const tracer = createTracer();
const runner = createRunner(tracer, () => king, () => den, () => runModule.toggle(false));

const runModule = module.create({
  name: "Goblin Holdout Run",
  description: "Gives King Yolkar a Goblin Egg until he covers you in his foul stench, then travels to the Amber crystal and claims it",
  category: "QOL",
  onEnable: () => runner.start(),
  onDisable: () => { if (runner.running()) runner.abort("toggled off"); },
});

// TEMPORARY, same as the jungle waypoints: the king's spot survives a script reload in the same lobby
let king = loadJson(SAVED_KING_KEY);
let den = null;
let scanner = null;
let tickCount = 0;

if (king) script.chat(`§6Goblin Holdout: §fKing Yolkar restored from before the reload (${king.x}, ${king.y}, ${king.z})`);

function loadJson(key) {
  try {
    return JSON.parse(script.get(key) || "null");
  } catch (e) {
    return null;
  }
}

function say(msg) {
  script.chat(`§6Goblin Holdout: §f${msg}`);
  script.log(`[GBH] ${msg}`);
}

function setKing(value) {
  king = value;
  if (value) script.set(SAVED_KING_KEY, JSON.stringify(value));
  else script.remove(SAVED_KING_KEY);
}

const normYaw = (a) => ((a % 360) + 360) % 360;

// 4 rotations x mirror, applied to flat offsets
const TRANSFORMS = [];
for (const mirror of [false, true]) {
  for (let rot = 0; rot < 4; rot++) {
    TRANSFORMS.push({
      mirror, rot,
      apply(dx, dz) {
        const z = mirror ? -dz : dz;
        if (rot === 0) return [dx, z];
        if (rot === 1) return [-z, dx];
        if (rot === 2) return [-dx, -z];
        return [z, -dx];
      },
    });
  }
}

function stopScanner() {
  if (scanner) scanner.stop();
  scanner = null;
}

function ensureScanner() {
  if (scanner) return;
  scanner = scan.create({ name: "goblin holdout throne", blocks: [ANCHOR.id], range: SCAN_CHUNKS, height: SCAN_HEIGHT });
  scanner.start();
  script.log(`[GBH] scanning for ${ANCHOR.id}`);
}

// every throne block must sit at its transformed offset from a scanned cauldron
function locateDen() {
  for (const hit of scanner.positions()) {
    for (const t of TRANSFORMS) {
      const ok = THRONE.every((m) => {
        const [dx, dz] = t.apply(m.x - ANCHOR.x, m.z - ANCHOR.z);
        return world.blockAt(hit.x + dx, hit.y + (m.y - ANCHOR.y), hit.z + dz) === m.id;
      });
      if (ok) return buildDen(hit, t);
    }
  }
  return null;
}

function buildDen(hit, t) {
  const at = (m) => {
    const [dx, dz] = t.apply(m.x - ANCHOR.x, m.z - ANCHOR.z);
    return { x: hit.x + dx, y: hit.y + (m.y - ANCHOR.y), z: hit.z + dz, id: m.id };
  };
  const seat = at(SEAT);
  // the crystal sits on top of these blocks; it's big, so the middle of the block above the seat is inside it
  const aim = { x: seat.x + 0.5, y: seat.y + 1.5, z: seat.z + 0.5 };
  const [cx, cz] = t.apply(CLAIM.dx, CLAIM.dz);
  const yawR = CLAIM.yaw * Math.PI / 180;
  const [lx, lz] = t.apply(-Math.sin(yawR), Math.cos(yawR));
  const claim = {
    x: seat.x + 0.5 + cx, y: seat.y + CLAIM.dy, z: seat.z + 0.5 + cz,
    yaw: normYaw(Math.atan2(-lx, lz) * 180 / Math.PI), pitch: CLAIM.pitch,
  };
  return { anchor: { x: hit.x, y: hit.y, z: hit.z }, t, markers: THRONE.map(at), seat, aim, claim, transform: `rot ${t.rot * 90}${t.mirror ? " mirrored" : ""}` };
}

function findKingFeet() {
  const all = entity.near(SCAN_RADIUS).filter((e) => !e.player);
  const named = all.filter((e) => KING_NAME.test(util.stripColor(e.name || "")));
  if (!named.length) return null;
  const tag = named.reduce((a, b) => (b.y < a.y ? b : a));
  let feet = tag;
  for (const e of all) {
    if (Math.hypot(e.x - tag.x, e.z - tag.z) > BODY_RADIUS) continue;
    if (e.y < feet.y && e.y >= tag.y - BODY_BELOW) feet = e;
  }
  return { feet, tag, named: named.length };
}

function placeFromKing(found) {
  const f = found.feet;
  setKing({ x: Math.floor(f.x), y: Math.floor(f.y + 0.01), z: Math.floor(f.z) });
  say(`King Yolkar logged at (${king.x}, ${king.y}, ${king.z})`);
  script.log(`[GBH] king feet ${f.id}:"${util.stripColor(f.name || "")}" (${f.x.toFixed(2)}, ${f.y.toFixed(2)}, ${f.z.toFixed(2)}), `
    + `nameplate ${found.tag.id} y ${found.tag.y.toFixed(2)}, ${found.named} name matches`);
}

on("worldLoad", () => {
  setKing(null);
  den = null;
  stopScanner();
  if (runner.running()) runner.abort("world changed");
});

on("death", (message) => {
  tracer.onDeath(message);
  if (runner.running()) runner.abort("died");
});

on("chatReceive", (message) => tracer.onChat(message));

on("tick", () => {
  tracer.onTick();
  runner.tick();

  if (tickCount++ % 20 !== 0) return;
  if (skyblock.location() !== "CRYSTAL_HOLLOWS") return;
  if (!king) {
    const found = findKingFeet();
    if (found) placeFromKing(found);
  }
  if (den) return;
  ensureScanner();
  den = locateDen();
  if (!den) return;
  const { seat, aim } = den;
  const c = den.claim;
  say(`amber crystal found: seat at (${seat.x}, ${seat.y}, ${seat.z}), claim spot (${c.x.toFixed(2)}, ${c.y}, ${c.z.toFixed(2)}) look ${c.yaw.toFixed(1)}/${c.pitch} (${den.transform}), ${scanner.count()} cauldron(s) scanned`);
  stopScanner();
});

on("render3d", () => {
  if (king) esp.blockOutline(king.x, king.y, king.z, argb(0xFF, KING_COLOR));
  if (!den) return;
  for (const m of den.markers) esp.blockOutline(m.x, m.y, m.z, argb(0xFF, MARKER_COLOR));
  esp.blockFill(Math.floor(den.claim.x), den.claim.y - 1, Math.floor(den.claim.z), argb(0x80, AIM_COLOR));
});
