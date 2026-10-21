// precursor city part of the nuc run: logs where Professor Robot stands, then the run hands him the
// Precursor Apparatus, walks to the slab in front of the Sapphire crystal and claims it
const createTracer = require("./trace");
const createRunner = require("./run");
const { createAnchor } = require("./locate");

const ROBOT_NAME = /professor robot/i;
const SCAN_RADIUS = 128;
// the nameplate is usually a hologram stand above an unnamed body; bodies this close under it belong to him
const BODY_RADIUS = 1.2;
const BODY_BELOW = 3.5;
// the crystal slab the user gave (648 114 764) in the lobby where the city sat at 658 112 749. city placement
// changes per lobby, so it's stored as an offset from the robot, measured the first time he's seen near it
const REFERENCE_CRYSTAL = { x: 648, y: 114, z: 764 };
const CALIBRATE_RANGE = 40;
// polinex's structure scanner point for the city is fixed relative to it, so the robot's spot is that point plus an
// offset measured the first time he loads (then saved for every lobby)
const STRUCTURE = /precursor/i;
const anchor = createAnchor({ log: (kind, msg) => script.log(`[PCR] ${kind} ${msg}`), match: STRUCTURE, what: "Professor Robot", key: "structureOffset" });
const argb = (a, rgb) => ((a << 24) | rgb) | 0;
const ROBOT_COLOR = 0x55FFFF;
const CRYSTAL_COLOR = 0x5555FF;

module.export(module.create({
  name: "Precursor Waypoints",
  description: "Logs where Professor Robot stands in the Crystal Hollows and marks the Sapphire crystal spot",
  category: "QOL",
}));

const tracer = createTracer();
const grabOn = BooleanSetting("Precursor Grabber", "At the nucleus before the run: /gfs the Precursor Apparatus, or insta-buy it from the bazaar if your sacks have none", false);
const grabAmount = SliderSetting("Apparatus Amount", "How many Precursor Apparatuss to take from sacks or buy when you carry none", 1, 10, 1, 1);
const grabSlot = SliderSetting("Apparatus Slot", "Hotbar slot (1-9) the Precursor Apparatus is moved to", 1, 9, 9, 1);
const grab = { item: { label: "Precursor Apparatus", id: "PRECURSOR_APPARATUS", name: "Precursor Apparatus" }, on: () => !!grabOn.value, amount: () => grabAmount.value, slot: () => grabSlot.value };
const shownWith = [[grabAmount, grabOn], [grabSlot, grabOn]];
const runner = createRunner(tracer, () => { checkLobby(); return origin; }, () => crystalSpot(), () => runModule.toggle(false), { grab });

const runModule = module.create({
  name: "Precursor Run",
  description: "Gives Professor Robot the Precursor Apparatus, walks to the crystal slab and claims the Sapphire crystal",
  category: "QOL",
  settings: [grabOn, grabAmount, grabSlot],
  shownWith,
  onEnable: () => runner.start(),
  onDisable: () => { if (runner.running()) runner.abort("toggled off"); },
});
// on nuc run's macro page a dependsOn overrode the section check, so there the governor applies shownWith itself
if (!runModule.internal) for (const [setting, on] of shownWith) setting.dependsOn(on);

// the robot spot survives a script reload, same as the jungle waypoints
const SAVED_ORIGIN_KEY = "origin";
const OFFSET_KEY = "crystalOffset";
// the reload may have happened after a lobby change this script never saw, so a restored spot is only a guess until
// this lobby's structure scanner (or the robot) confirms it
let origin = loadJson(SAVED_ORIGIN_KEY);
if (origin) origin = { ...origin, from: "restored" };
let crystalOffset = loadJson(OFFSET_KEY);
let tickCount = 0;

if (origin) script.chat(`§bPrecursor: §frobot spot restored from before the reload (${origin.x}, ${origin.y}, ${origin.z}), checking it against this lobby`);

function loadJson(key) {
  try {
    return JSON.parse(script.get(key) || "null");
  } catch (e) {
    return null;
  }
}

function setOrigin(value) {
  origin = value;
  if (value) script.set(SAVED_ORIGIN_KEY, JSON.stringify(value));
  else script.remove(SAVED_ORIGIN_KEY);
}

function setCrystalOffset(offset, how) {
  crystalOffset = offset;
  script.set(OFFSET_KEY, JSON.stringify(offset));
  const msg = `crystal offset from the robot (${offset.x}, ${offset.y}, ${offset.z}) ${how}`;
  script.chat(`§bPrecursor: §f${msg}`);
  script.log(`[PCR] ${msg}`);
}

function crystalSpot() {
  if (!origin || !crystalOffset) return null;
  return { x: origin.x + crystalOffset.x, y: origin.y + crystalOffset.y, z: origin.z + crystalOffset.z };
}

function findRobotFeet() {
  const all = entity.near(SCAN_RADIUS).filter((e) => !e.player);
  const named = all.filter((e) => ROBOT_NAME.test(util.stripColor(e.name || "")));
  if (!named.length) return null;
  const tag = named.reduce((a, b) => (b.y < a.y ? b : a));
  let feet = tag;
  for (const e of all) {
    if (Math.hypot(e.x - tag.x, e.z - tag.z) > BODY_RADIUS) continue;
    if (e.y < feet.y && e.y >= tag.y - BODY_BELOW) feet = e;
  }
  return { feet, tag, named: named.length };
}

function placeFromRobot(found) {
  const f = found.feet;
  setOrigin({ x: Math.floor(f.x), y: Math.floor(f.y + 0.01), z: Math.floor(f.z), from: "robot" });
  anchor.learn(origin);
  const msg = `Professor Robot logged at (${origin.x}, ${origin.y}, ${origin.z})`;
  script.chat(`§bPrecursor: §f${msg}`);
  script.log(`[PCR] ${msg}: feet ${f.id}:"${util.stripColor(f.name || "")}" (${f.x.toFixed(2)}, ${f.y.toFixed(2)}, ${f.z.toFixed(2)}), `
    + `nameplate ${found.tag.id} y ${found.tag.y.toFixed(2)}, ${found.named} name matches`);
  const ref = REFERENCE_CRYSTAL;
  if (!crystalOffset && Math.hypot(ref.x - origin.x, ref.z - origin.z) <= CALIBRATE_RANGE) {
    setCrystalOffset({ x: ref.x - origin.x, y: ref.y - origin.y, z: ref.z - origin.z }, "measured from 648 114 764 in this lobby");
  } else if (!crystalOffset) {
    script.chat("§bPrecursor: §ccrystal spot not measured yet (it's measured once from 648 114 764's lobby)");
  }
}

// structures move between lobbies: whatever is held gets checked against this lobby's scanner (every second, and
// whenever a run asks for it, so a run started right after a reload never sees another lobby's spot)
let lastCheck = 0;
function checkLobby() {
  if (Date.now() - lastCheck < 250 || skyblock.location() !== "CRYSTAL_HOLLOWS") return;
  lastCheck = Date.now();
  if (origin) {
    const st = anchor.stale(origin);
    if (st) {
      script.log(`[PCR] ANCHOR held robot spot (${origin.x}, ${origin.y}, ${origin.z}, ${origin.from}) is from another lobby: ${st.why}`);
      setOrigin(st.estimate ? { x: st.estimate.x, y: st.estimate.y, z: st.estimate.z, from: "structure" } : null);
      script.chat(st.estimate ? `§bPrecursor: §frobot spot was from another lobby, now (${origin.x}, ${origin.y}, ${origin.z}) from the structure scanner`
        : "§bPrecursor: §erobot spot was from another lobby, cleared until he loads");
    }
  }
}

on("worldLoad", () => {
  setOrigin(null);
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
  // only a scanner estimate, a restored spot or nothing is worth replacing; a robot logged this lobby is final
  if (origin && origin.from !== "structure" && origin.from !== "restored") return;
  const found = findRobotFeet();
  if (found) return placeFromRobot(found);
  if (origin) return;
  const e = anchor.estimate();
  if (!e) return;
  setOrigin({ x: e.x, y: e.y, z: e.z, from: "structure" });
  const msg = `Professor Robot placed from the structure scanner (${e.structure.x}, ${e.structure.y}, ${e.structure.z}) + saved offset: (${e.x}, ${e.y}, ${e.z})`;
  script.chat(`§bPrecursor: §f${msg}`);
  script.log(`[PCR] ${msg}`);
});

on("render2d", () => runner.draw());

on("render3d", () => {
  if (!origin) return;
  esp.blockOutline(origin.x, origin.y, origin.z, argb(0xFF, ROBOT_COLOR));
  const c = crystalSpot();
  if (!c) return;
  esp.blockFill(c.x, c.y, c.z, argb(0x80, CRYSTAL_COLOR));
  esp.blockOutline(c.x, c.y, c.z, argb(0xFF, CRYSTAL_COLOR));
});
