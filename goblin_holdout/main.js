// goblin holdout part of the nuc run: logs where King Yolkar stands, finds the Amber crystal by scanning for the
// cauldron braziers under it (the crystal itself doesn't always render), and the run hands over the egg and claims the Amber crystal
const createTracer = require("./trace");
const createRunner = require("./run");
const { createAnchor } = require("./locate");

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
const SAVED_DEN_KEY = "den";
// polinex's structure scanner points are fixed relative to their structures: king yolkar's feet and the den's throne
// anchor (plus its rotation) are each that point plus an offset measured the first time they load, then saved for
// every lobby. feature list names them "Goblin Queen/King"; the queen is the den
const KING_STRUCTURE = /yolkar|goblin king|^king\b/i;
const QUEEN_STRUCTURE = /queen/i;
const slog = (kind, msg) => script.log(`[GBH] ${kind} ${msg}`);
const kingAnchor = createAnchor({ log: slog, match: KING_STRUCTURE, what: "King Yolkar", key: "kingStructureOffset" });
const denAnchor = createAnchor({ log: slog, match: QUEEN_STRUCTURE, what: "the den's throne", key: "denStructureOffset", slack: 8 });

module.export(module.create({
  name: "Goblin Holdout Waypoints",
  description: "Logs King Yolkar's spot and finds the Amber crystal from the blocks under it by block scan",
  category: "QOL",
}));

const tracer = createTracer();
const nucleusShortcut = BooleanSetting("Nucleus Shortcut", "Take /warp nucleus to the den when the planned route from there is faster than from the king", true);
const grabOn = BooleanSetting("Goblin Grabber", "At the nucleus before the run: /gfs the Goblin Egg, or insta-buy it from the bazaar if your sacks have none", false);
const grabAmount = SliderSetting("Egg Amount", "How many Goblin Eggs to take from sacks or buy when you carry none", 1, 10, 1, 1);
const grabSlot = SliderSetting("Egg Slot", "Hotbar slot (1-9) the Goblin Egg is moved to", 1, 9, 8, 1);
const grab = { item: { label: "Goblin Egg", id: "GOBLIN_EGG", name: "Goblin Egg" }, on: () => !!grabOn.value, amount: () => grabAmount.value, slot: () => grabSlot.value };
const shownWith = [[grabAmount, grabOn], [grabSlot, grabOn]];
const runner = createRunner(tracer, () => { checkLobby(); return king; }, () => { checkLobby(); return den; }, () => runModule.toggle(false), { nucleusShortcut: () => nucleusShortcut.value, grab });

const runModule = module.create({
  name: "Goblin Holdout Run",
  description: "Gives King Yolkar a Goblin Egg until he covers you in his foul stench, then travels to the Amber crystal and claims it",
  category: "QOL",
  settings: [nucleusShortcut, grabOn, grabAmount, grabSlot],
  shownWith,
  onEnable: () => runner.start(),
  onDisable: () => { if (runner.running()) runner.abort("toggled off"); },
});
// on nuc run's macro page a dependsOn overrode the section check, so there the governor applies shownWith itself
if (!runModule.internal) for (const [setting, on] of shownWith) setting.dependsOn(on);

// the king's spot and the den survive a script reload (user: keep saved spots unless updated)
// the reload may have happened after a lobby change this script never saw, so a restored king is only a guess until
// this lobby's structure scanner (or the king himself) confirms it
let king = loadJson(SAVED_KING_KEY);
if (king) king = { ...king, from: "restored" };
let den = null;
let scanner = null;
let tickCount = 0;

if (king) script.chat(`§6Goblin Holdout: §fKing Yolkar restored from before the reload (${king.x}, ${king.y}, ${king.z}), checking it against this lobby`);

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

// the den is saved as its throne anchor and transform, and rebuilt on load; a restored den keeps the block scan going
// until the scan confirms or replaces it
function setDen(value) {
  den = value;
  if (value) script.set(SAVED_DEN_KEY, JSON.stringify({ anchor: value.anchor, t: TRANSFORMS.indexOf(value.t), from: value.from }));
  else script.remove(SAVED_DEN_KEY);
}

const savedDen = loadJson(SAVED_DEN_KEY);
if (savedDen && TRANSFORMS[savedDen.t]) {
  den = buildDen(savedDen.anchor, TRANSFORMS[savedDen.t]);
  den.from = "restored";
  script.chat(`§6Goblin Holdout: §fden restored from before the reload (${den.anchor.x}, ${den.anchor.y}, ${den.anchor.z}, ${den.transform}), checking it against this lobby`);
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
  setKing({ x: Math.floor(f.x), y: Math.floor(f.y + 0.01), z: Math.floor(f.z), from: "king" });
  kingAnchor.learn(king);
  say(`King Yolkar logged at (${king.x}, ${king.y}, ${king.z})`);
  script.log(`[GBH] king feet ${f.id}:"${util.stripColor(f.name || "")}" (${f.x.toFixed(2)}, ${f.y.toFixed(2)}, ${f.z.toFixed(2)}), `
    + `nameplate ${found.tag.id} y ${found.tag.y.toFixed(2)}, ${found.named} name matches`);
}

// structures move between lobbies: whatever is held gets checked against this lobby's scanner (every second, and
// whenever a run asks for it, so a run started right after a reload never sees another lobby's spot)
let lastCheck = 0;
function checkLobby() {
  if (Date.now() - lastCheck < 250 || skyblock.location() !== "CRYSTAL_HOLLOWS") return;
  lastCheck = Date.now();
  if (king) {
    const st = kingAnchor.stale(king);
    if (st) {
      slog("ANCHOR", `held king (${king.x}, ${king.y}, ${king.z}, ${king.from}) is from another lobby: ${st.why}`);
      setKing(st.estimate ? { x: st.estimate.x, y: st.estimate.y, z: st.estimate.z, from: "structure" } : null);
      say(king ? `King Yolkar was from another lobby, now (${king.x}, ${king.y}, ${king.z}) from the structure scanner` : "§eKing Yolkar was from another lobby, cleared until he loads");
    }
  }
  if (den) {
    const st = denAnchor.stale(den.anchor);
    if (st) {
      slog("ANCHOR", `held den (${den.anchor.x}, ${den.anchor.y}, ${den.anchor.z}, ${den.from}) is from another lobby: ${st.why}`);
      setDen(null);
      stopScanner();
    }
  }
}

on("worldLoad", () => {
  setKing(null);
  setDen(null);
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
  checkLobby();
  // a scanner estimate or a restored king is replaced as soon as the real thing loads; one logged this lobby is final
  if (!king || king.from === "structure" || king.from === "restored") {
    const found = findKingFeet();
    if (found) placeFromKing(found);
    else if (!king) {
      const e = kingAnchor.estimate();
      if (e) {
        setKing({ x: e.x, y: e.y, z: e.z, from: "structure" });
        say(`King Yolkar placed from the structure scanner (${e.structure.x}, ${e.structure.y}, ${e.structure.z}) + saved offset: (${e.x}, ${e.y}, ${e.z})`);
      }
    }
  }
  if (den && den.from === "scan") return;
  ensureScanner();
  const scanned = locateDen();
  if (!scanned) {
    if (den) return;
    const e = denAnchor.estimate();
    const t = e && TRANSFORMS[e.extra];
    if (!t) return;
    const built = buildDen({ x: e.x, y: e.y, z: e.z }, t);
    built.from = "structure";
    setDen(built);
    say(`amber crystal placed from the structure scanner (${e.structure.x}, ${e.structure.y}, ${e.structure.z}) + saved offset (${den.transform}), claim spot (${den.claim.x.toFixed(2)}, ${den.claim.y}, ${den.claim.z.toFixed(2)})`);
    return;
  }
  scanned.from = "scan";
  setDen(scanned);
  denAnchor.learn(den.anchor, TRANSFORMS.indexOf(den.t));
  const { seat, aim } = den;
  const c = den.claim;
  say(`amber crystal found: seat at (${seat.x}, ${seat.y}, ${seat.z}), claim spot (${c.x.toFixed(2)}, ${c.y}, ${c.z.toFixed(2)}) look ${c.yaw.toFixed(1)}/${c.pitch} (${den.transform}), ${scanner.count()} cauldron(s) scanned`);
  stopScanner();
});

on("render2d", () => runner.draw());

on("render3d", () => {
  if (king) esp.blockOutline(king.x, king.y, king.z, argb(0xFF, KING_COLOR));
  if (!den) return;
  for (const m of den.markers) esp.blockOutline(m.x, m.y, m.z, argb(0xFF, MARKER_COLOR));
  esp.blockFill(Math.floor(den.claim.x), den.claim.y - 1, Math.floor(den.claim.z), argb(0x80, AIM_COLOR));
});
