// jungle temple skip waypoints, ported from Mado's Nucleus Utilities (TempleAutoPlace + MadoBrickWaypoints).
// offsets are from the feet block of whichever Kalhuiki Door Guardian sits higher on X
const createTracer = require("./trace");
const grappleSampler = require("./grapple").createSampler((m) => script.log(`[JTS] GRAPPLE ${m}`));
const createSkip = require("./skip");
const createRunner = require("./run");
const { createAnchor } = require("./locate");
const temple = require("./temple");
// polinex's Instant Rotations off once the run is in the temple's no-ability zone, back on when the jungle module is
// done (the run and the skip it hands over to); blatant mode only (instantrot.js, user 11-22)
const instantRot = require("./instantrot").createInstantRot({ log: (m) => script.log(`[JTS] ROT ${m}`), who: "Jungle", key: "jungleInstantRotations" });

const OFFSETS = [
  [3, 8, 63],
  [29, -32, 65],
  [29, -32, 48],
];
// `| 0` keeps ARGB in signed int range so it converts to a java int
const argb = (a, rgb) => ((a << 24) | rgb) | 0;
const COLORS = [0x55FF55, 0xFFAA00, 0xFF5555];
const SCAN_RADIUS = 128;
// guardian mob and its nametag stand both match by name; 4 blocks apart counts as the same guardian
const SAME_GUARDIAN_DIST_SQ = 16;
// polinex's structure scanner point for the temple is fixed relative to it, so the guardian origin is that point plus
// an offset measured the first time the guardians load (then saved for every lobby)
const STRUCTURE = /jungle temple/i;
const anchor = createAnchor({ log: (kind, msg) => script.log(`[JTS] ${kind} ${msg}`), match: STRUCTURE, what: "the Door Guardian origin", key: "structureOffset" });

const showAnchor = BooleanSetting("Show Anchor", "Outline the guardian feet block the waypoints are measured from", false);

module.export(module.create({
  name: "Jungle Temple Waypoints",
  description: "Renders Mado's 3 jungle temple skip waypoints once both Door Guardians are loaded in the Crystal Hollows",
  category: "QOL",
  settings: [showAnchor],
}));

const tracer = createTracer();
// the run hands over to the skip and stays on through it, so turning the run off stops either one
const skip = createSkip(tracer, () => runModule.toggle(false));
const grabOn = BooleanSetting("Jungle Grabber", "At the nucleus before the run: /gfs the Jungle Key, or insta-buy it from the bazaar if your sacks have none", false);
const grabAmount = SliderSetting("Key Amount", "How many Jungle Keys to take from sacks or buy when you carry none", 1, 64, 1, 1);
const grabSlot = SliderSetting("Key Slot", "Hotbar slot (1-8) the Jungle Key is moved to", 1, 8, 7, 1);
const grab = { item: { label: "Jungle Key", id: "JUNGLE_KEY", name: "Jungle Key" }, on: () => !!grabOn.value, amount: () => grabAmount.value, slot: () => grabSlot.value };
const shownWith = [[grabAmount, grabOn], [grabSlot, grabOn]];
const runner = createRunner(tracer, skip, () => { checkLobby(); return waypoints(); }, (ok) => { if (!ok) runModule.toggle(false); }, { grab });

const runModule = module.create({
  name: "Jungle Temple Run",
  description: "From anywhere in the temple: give the Jungle Key (hotbar) to the door guardian, etherwarp to green then orange, then run the skip and claim the crystal",
  category: "QOL",
  settings: [grabOn, grabAmount, grabSlot],
  shownWith,
  onEnable: () => runner.start(),
  onDisable: () => {
    if (runner.running()) runner.abort("toggled off");
    if (skip.running()) skip.abort("toggled off");
    instantRot.restore("jungle module off");
  },
});
// on nuc run's macro page a dependsOn overrode the section check, so there the governor applies shownWith itself
if (!runModule.internal) for (const [setting, on] of shownWith) setting.dependsOn(on);

// waypoints survive a script reload (user: keep saved spots unless updated). the reload may have
// happened after a lobby change this script never saw, so a restored origin is only a guess until this lobby's
// structure scanner (or the guardians) confirm it
const SAVED_ORIGIN_KEY = "origin";
let origin = loadSavedOrigin();
let tickCount = 0;

function loadSavedOrigin() {
  try {
    const saved = JSON.parse(script.get(SAVED_ORIGIN_KEY) || "null");
    if (!saved) return null;
    script.chat(`§bJungle Temple: §fwaypoints restored from before the reload (${saved.x}, ${saved.y}, ${saved.z}), checking them against this lobby`);
    return { ...saved, from: "restored" };
  } catch (e) {
    return null;
  }
}

function setOrigin(value) {
  origin = value;
  if (value) script.set(SAVED_ORIGIN_KEY, JSON.stringify(value));
  else script.remove(SAVED_ORIGIN_KEY);
}

// from: "guardian" (measured this lobby), "structure" (scanner + saved offset, replaced once the guardians load),
// or "restored" (from before a script reload, may be another lobby's)
function placeFrom(feet, source, from) {
  setOrigin({ x: Math.floor(feet.x), y: Math.floor(feet.y), z: Math.floor(feet.z), from });
  script.chat(`§bJungle Temple: §fwaypoints placed from ${source} (${origin.x}, ${origin.y}, ${origin.z})`);
}

function waypoints() {
  if (!origin) return null;
  const at = ([dx, dy, dz]) => ({ x: origin.x + dx, y: origin.y + dy, z: origin.z + dz });
  return { origin: { ...origin }, green: at(OFFSETS[0]), orange: at(OFFSETS[1]), red: at(OFFSETS[2]) };
}

function findGuardianFeet() {
  const guardians = [];
  for (const e of entity.near(SCAN_RADIUS)) {
    if (e.player || !util.stripColor(e.name || "").toLowerCase().includes("door guardian")) continue;
    const same = guardians.find((g) => (g.x - e.x) ** 2 + (g.z - e.z) ** 2 < SAME_GUARDIAN_DIST_SQ);
    // the nametag stand floats above the mob, so the lowest match is the real feet
    if (!same) guardians.push({ x: e.x, y: e.y, z: e.z });
    else if (e.y < same.y) same.y = e.y;
  }
  if (guardians.length < 2) return null;
  return guardians.reduce((a, b) => (b.x > a.x ? b : a));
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
      script.log(`[JTS] ANCHOR held origin (${origin.x}, ${origin.y}, ${origin.z}, ${origin.from}) is from another lobby: ${st.why}`);
      if (st.estimate) placeFrom(st.estimate, "this lobby's structure scanner (the old ones were from another lobby)", "structure");
      else {
        setOrigin(null);
        script.chat("§bJungle Temple: §ewaypoints were from another lobby, cleared until the guardians load");
      }
    }
  }
}

on("worldLoad", () => {
  setOrigin(null);
  if (runner.running()) runner.abort("world changed");
  if (skip.running()) skip.abort("world changed");
});

on("death", (message) => {
  tracer.onDeath(message);
  if (runner.running()) runner.abort("died");
  if (skip.running()) skip.abort("died");
});

on("packetSend", (ev) => tracer.onPacketSend(ev));
on("packetReceive", (ev) => tracer.onPacketReceive(ev));
on("chatReceive", (message) => tracer.onChat(message));
on("actionBar", (message) => tracer.onActionBar(message));

on("tick", () => {
  grappleSampler.tick();
  tracer.onTick();
  runner.tick();
  skip.tick();
  const busy = runner.running() || skip.running();
  if (busy && temple.inside()) instantRot.off("entered the temple");
  else if (!busy) instantRot.restore("jungle module done");
  if (tickCount++ % 20 !== 0) return;
  if (skyblock.location() !== "CRYSTAL_HOLLOWS") return;
  checkLobby();
  // only a scanner estimate, a restored origin or nothing is worth replacing; the guardians are final
  if (origin && origin.from !== "structure" && origin.from !== "restored") return;
  const feet = findGuardianFeet();
  if (feet) {
    const f = { x: Math.floor(feet.x), y: Math.floor(feet.y), z: Math.floor(feet.z) };
    if (!origin || origin.x !== f.x || origin.y !== f.y || origin.z !== f.z) placeFrom(f, "the Door Guardian", "guardian");
    else setOrigin({ ...origin, from: "guardian" });
    anchor.learn(origin);
    return;
  }
  if (origin) return;
  const e = anchor.estimate();
  if (e) placeFrom(e, `the structure scanner (${e.structure.x}, ${e.structure.y}, ${e.structure.z}) + saved offset`, "structure");
});

on("render2d", () => {
  runner.draw();
  skip.draw();
});

on("render3d", () => {
  if (!origin) return;
  OFFSETS.forEach(([dx, dy, dz], i) => {
    const x = origin.x + dx, y = origin.y + dy, z = origin.z + dz;
    esp.blockFill(x, y, z, argb(0x80, COLORS[i]));
    esp.blockOutline(x, y, z, argb(0xFF, COLORS[i]));
  });
  if (showAnchor.value) esp.blockOutline(origin.x, origin.y, origin.z, argb(0xFF, 0xFFFFFF));
});
