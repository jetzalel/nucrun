// jungle temple skip waypoints, ported from Mado's Nucleus Utilities (TempleAutoPlace + MadoBrickWaypoints).
// offsets are from the feet block of whichever Kalhuiki Door Guardian sits higher on X
const createTracer = require("./trace");
const createSkip = require("./skip");
const createRunner = require("./run");
const { createAnchor } = require("./locate");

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
const RECORD_LIMIT_MS = 90_000;
// polinex's structure scanner point for the temple is fixed relative to it, so the guardian origin is that point plus
// an offset measured the first time the guardians load (then saved for every lobby)
const STRUCTURE = /jungle temple/i;
const anchor = createAnchor({ log: (kind, msg) => script.log(`[JTS] ${kind} ${msg}`), match: STRUCTURE, what: "the Door Guardian origin", key: "structureOffset" });

const showAnchor = BooleanSetting("Show Anchor", "Outline the guardian feet block the waypoints are measured from", false);

module.export(module.create({
  name: "Jungle Temple Waypoints",
  description: "Renders Mado's 3 jungle temple skip waypoints once both Door Guardians are loaded in the Crystal Hollows",
  category: "QOL",
  settings: [
    showAnchor,
    ButtonSetting("Place At My Feet", "Manual mode: use your feet as the origin instead of the guardian", () => placeFrom(player.blockPos(), "your feet", "manual")),
    ButtonSetting("Reset", "Clear the waypoints and look for the guardians again", () => setOrigin(null)),
  ],
}));

const tracer = createTracer();
const highPing = BooleanSetting("High Ping Retry", "For high ping: on the armadillo but not moving at all, get off and mount again (up to 2 times)", false);
const skip = createSkip(tracer, () => skipModule.toggle(false), { highPing: () => highPing.value });

// both need the waypoints module on too, since its toggle gates every hook in this script
const skipModule = module.create({
  name: "Jungle Temple Skip",
  description: "Start on the orange waypoint with your rod in the hotbar. Runs the armadillo clip into the temple, then turns itself off",
  category: "QOL",
  settings: [highPing],
  onEnable: () => {
    const wp = waypoints();
    if (!wp) {
      script.chat("§bJungle Skip: §cno waypoints placed yet");
      skipModule.toggle(false);
      return;
    }
    skip.start(wp);
  },
  onDisable: () => { if (skip.running()) skip.abort("toggled off"); },
});

const runner = createRunner(tracer, skip, () => { checkLobby(); return waypoints(); }, () => runModule.toggle(false));

const runModule = module.create({
  name: "Jungle Temple Run",
  description: "From anywhere in the temple: give the Jungle Key (hotbar) to the door guardian, etherwarp to green then orange, then run the skip and claim the crystal",
  category: "QOL",
  onEnable: () => runner.start(),
  onDisable: () => { if (runner.running()) runner.abort("toggled off"); },
});

let recordUntil = 0;
const recordModule = module.create({
  name: "Jungle Skip Recorder",
  description: "Logs a manual skip tick by tick to latest.log ([JTS] lines). Toggle on, do the skip, toggle off. Stops itself after 90s",
  category: "QOL",
  onEnable: () => {
    const wp = waypoints();
    tracer.start("manual recording", wp ? wp.red : null);
    if (wp) tracer.log("SETUP", `orange=${JSON.stringify(wp.orange)} red=${JSON.stringify(wp.red)} distToOrange=${Math.hypot(player.x() - wp.orange.x, player.z() - wp.orange.z).toFixed(2)}`);
    recordUntil = Date.now() + RECORD_LIMIT_MS;
    script.chat("§bJungle Skip: §frecording, toggle the recorder off when you're in the temple");
  },
  onDisable: () => {
    if (!tracer.active() || skip.running()) return;
    tracer.stop("recorder toggled off");
    script.chat("§bJungle Skip: §frecording saved to latest.log");
  },
});

// TEMPORARY (user asked, remove when told): waypoints survive a script reload in the same lobby. the reload may have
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
    return saved.from === "manual" ? saved : { ...saved, from: "restored" };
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
// "restored" (from before a script reload, may be another lobby's) or "manual" (Place At My Feet, never replaced)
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
  if (origin && origin.from !== "manual") {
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
  tracer.onTick();
  runner.tick();
  skip.tick();
  if (recordModule.enabled() && !skip.running() && Date.now() > recordUntil) {
    tracer.stop("recording hit the 90s limit");
    recordModule.toggle(false);
    script.chat("§bJungle Skip: §frecording stopped after 90s, saved to latest.log");
  }

  if (tickCount++ % 20 !== 0) return;
  if (skyblock.location() !== "CRYSTAL_HOLLOWS") return;
  checkLobby();
  // only a scanner estimate, a restored origin or nothing is worth replacing; the guardians or your feet are final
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
