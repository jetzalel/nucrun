// mines of divan part of the nuc run: finds the mines from its keepers, then the run digs up the four scavenged
// items with the metal detector, hands each to its keeper, claims the Jade crystal
const createTracer = require("./trace");
const createRunner = require("./run");
const solver = require("./solver");
const { createAnchor } = require("./locate");

const SCAN_RADIUS = 128;
// a centre the treasure blocks agree with; below this it's kept but flagged, since those chunks may just be unloaded
const TRUSTED_SCORE = 8;
// polinex's structure scanner reports the mines from anywhere in the lobby; its point sat at centre + (-4, 5, -4)
// (detection 680 96 408, keeper centre 684 91 412), so it stands in for the centre until a keeper loads
const STRUCTURE_NAME = "Mines of Divan";
const STRUCTURE_TO_CENTER = { x: 4, y: -5, z: 4 };
// re-measured whenever the keepers give the centre and saved, so a lobby that disagrees corrects it for good;
// the measured (4, -5, 4) above stands in until then. the scanner's point jumped 7 blocks back and forth in one lobby
// (z 445 / 452, 00:15), which threw the centre away as "another lobby" twice: 8 blocks of slack, like goblin's den
const anchor = createAnchor({ log: (kind, msg) => script.log(`[MOD] ${kind} ${msg}`), match: /^mines of divan$/i, what: "the mines centre", key: "structureOffset", fallback: STRUCTURE_TO_CENTER, slack: 8 });
const argb = (a, rgb) => ((a << 24) | rgb) | 0;
const KEEPER_COLOR = { diamond: 0x55FFFF, lapis: 0x5555FF, emerald: 0x55FF55, gold: 0xFFAA00 };
const CENTER_COLOR = 0xFFFFFF;
const TREASURE_COLOR = 0xFF5555;
const CANDIDATE_COLOR = 0xFFFF55;
const CLAIM_COLOR = 0x55FF55;

module.export(module.create({
  name: "Mines of Divan Waypoints",
  description: "Finds the Mines of Divan from its Keepers in the Crystal Hollows and marks the keepers and the metal detector solution",
  category: "QOL",
}));

const fromStorage = BooleanSetting("Tools From Storage", "Take the four Scavenged tools out of your storage before the run instead of metal-detecting them. Any not found are hunted", false);
const toolStorages = StringSetting("Tool Storages", "Opened in order until all four are taken, e.g. ec 5, ec 6, bp 1", "");
const loadoutSwap = BooleanSetting("Divan Loadout Swap", "Swap to a loadout (e.g. one with the Mole pet: more Scavenged items) before the first treasure hunt, and back after the Jade claim", false);
const huntLoadout = SliderSetting("Divan Loadout", "Loadout to hunt treasure in", 1, 12, 1);
const returnLoadout = SliderSetting("Divan Return Loadout", "Loadout to swap back to after the Jade claim (the same number keeps it on, e.g. the Mole for the nucleus loot)", 1, 12, 1);
const loadoutNo = (setting) => Math.max(1, Math.min(12, Math.round(setting.value)));
const etherwarpHunt = BooleanSetting("Etherwarp Hunt", "Etherwarp to a treasure more than 10 blocks away or on another level when a landing beside it is in sight, instead of walking", false);
const nativeDetector = BooleanSetting("Polinex Detector", "Let Polinex's own metal detector macro dig the four Scavenged items, then hand them to the Keepers as usual. Off: our own detector hunt", true);
const detectorMacro = StringSetting("Detector Macro", "Name of Polinex's metal detector macro. Blank: the first macro with \"metal detector\" (or \"divan\") in its name", "");
const shownWith = [[detectorMacro, nativeDetector], [toolStorages, fromStorage], [huntLoadout, loadoutSwap], [returnLoadout, loadoutSwap]];

const tracer = createTracer();
const runner = createRunner(tracer, () => { checkLobby(); return center; }, () => runModule.toggle(false),
  { fromStorage: () => !!fromStorage.value, storages: () => toolStorages.value, etherwarpHunt: () => !!etherwarpHunt.value,
  loadoutSwap: () => !!loadoutSwap.value, huntLoadout: () => loadoutNo(huntLoadout), returnLoadout: () => loadoutNo(returnLoadout),
  nativeDetector: () => !!nativeDetector.value, detectorMacro: () => detectorMacro.value, handoff: script.handoff });

const runModule = module.create({
  name: "Mines of Divan Run",
  description: "Gets the four Scavenged items (Polinex's metal detector macro, or our own hunt), hands each to its Keeper, and claims the Jade crystal",
  category: "QOL",
  settings: [nativeDetector, detectorMacro, fromStorage, toolStorages, etherwarpHunt, loadoutSwap, huntLoadout, returnLoadout],
  shownWith,
  onEnable: () => runner.start(),
  onDisable: () => { if (runner.running()) runner.abort("toggled off"); },
});
// on nuc run's macro page a dependsOn overrode the section check, so there the governor applies shownWith itself
if (!runModule.internal) for (const [setting, on] of shownWith) setting.dependsOn(on);

// the mines centre survives a script reload, same as the other crystal scripts
const CENTER_KEY = "center";
// the reload may have happened after a lobby change this script never saw, so a restored centre is unverified (score
// -1) until this lobby's structure scanner or keepers confirm it
let center = loadJson(CENTER_KEY);
if (center) center = { ...center, score: -1, from: "restored" };
let tickCount = 0;

if (center) say(`mines restored from before the reload (${center.x}, ${center.y}, ${center.z}), checking it against this lobby`);

function loadJson(key) {
  try {
    return JSON.parse(script.get(key) || "null");
  } catch (e) {
    return null;
  }
}

function say(msg) {
  script.chat(`§aMines of Divan: §f${msg}`);
  script.log(`[MOD] ${msg}`);
}

function setCenter(value) {
  center = value;
  if (value) script.set(CENTER_KEY, JSON.stringify(value));
  else script.remove(CENTER_KEY);
}

function lookForStructure() {
  const s = Array.from(skyblock.chStructures()).find((d) => d.name === STRUCTURE_NAME);
  if (!s) return;
  const o = anchor.offset() || STRUCTURE_TO_CENTER;
  setCenter({ x: s.x + o.x, y: s.y + o.y, z: s.z + o.z, score: -1, from: "structure scanner", detection: { x: s.x, y: s.y, z: s.z } });
  say(`mines detected by the structure scanner at (${s.x}, ${s.y}, ${s.z}), centre estimated (${center.x}, ${center.y}, ${center.z}) until a keeper loads`);
}

function lookForMines() {
  const found = solver.locateCenter(entity.near(SCAN_RADIUS).filter((e) => !e.player));
  if (!found) return;
  const c = found.center;
  // an unverified centre gets replaced once the treasure blocks load and agree on a better one
  if (center && (center.score || 0) >= found.score) return;
  // logged so the structure offset can be checked across lobbies
  if (center && center.detection) {
    const d = center.detection;
    script.log(`[MOD] structure detection ${d.x} ${d.y} ${d.z} is centre + (${d.x - c.x}, ${d.y - c.y}, ${d.z - c.z}) from the keepers`);
  }
  const same = center && center.x === c.x && center.y === c.y && center.z === c.z;
  setCenter({ x: c.x, y: c.y, z: c.z, score: found.score, from: "keepers" });
  // the keepers agreeing with the scanner's estimate still verifies it (and is worth re-checking the offset from)
  if (same) {
    if (found.score >= TRUSTED_SCORE) anchor.learn(c);
    return;
  }
  // only a verified centre is worth measuring the scanner's offset from
  if (found.score >= TRUSTED_SCORE) anchor.learn(c);
  say(`mines found, centre (${c.x}, ${c.y}, ${c.z}), ${found.score}/${solver.TREASURE_OFFSETS.length} treasure spots check out`
    + (found.score < TRUSTED_SCORE ? " §e(not verified yet, will re-check as the area loads)" : ""));
}

// structures move between lobbies: whatever is held gets checked against this lobby's scanner (every second, and
// whenever a run asks for it, so a run started right after a reload never sees another lobby's spot)
let lastCheck = 0;
function checkLobby() {
  if (Date.now() - lastCheck < 250 || skyblock.location() !== "CRYSTAL_HOLLOWS") return;
  lastCheck = Date.now();
  if (center) {
    const st = anchor.stale(center);
    if (st) {
      script.log(`[MOD] ANCHOR held centre (${center.x}, ${center.y}, ${center.z}, ${center.from}) is from another lobby: ${st.why}`);
      setCenter(null);
    }
  }
}

on("worldLoad", () => {
  setCenter(null);
  if (runner.running()) runner.abort("world changed");
});

on("death", (message) => {
  tracer.onDeath(message);
  if (runner.running()) runner.abort("died");
});

on("chatReceive", (message) => tracer.onChat(message));
on("actionBar", (message) => tracer.onActionBar(message));

on("tick", () => {
  tracer.onTick();
  runner.tick();

  if (tickCount++ % 20 !== 0) return;
  if (skyblock.location() !== "CRYSTAL_HOLLOWS") return;
  checkLobby();
  if (!center || (center.score || 0) < TRUSTED_SCORE) lookForMines();
  if (!center) lookForStructure();
});

on("render2d", () => runner.draw());

on("render3d", () => {
  if (!center) return;
  esp.blockOutline(center.x, center.y, center.z, argb(0xFF, CENTER_COLOR));
  for (const type of Object.keys(solver.KEEPER_OFFSETS)) {
    const k = solver.keeperSpot(center, type);
    esp.blockOutline(k.x, k.y, k.z, argb(0xFF, KEEPER_COLOR[type]));
  }
  const hunt = runner.hunt();
  if (hunt) {
    for (const b of hunt.candidates) {
      const color = hunt.candidates.length === 1 ? TREASURE_COLOR : CANDIDATE_COLOR;
      esp.blockFill(b.x, b.y, b.z, argb(0x80, color));
      esp.blockOutline(b.x, b.y, b.z, argb(0xFF, color));
    }
  }
  const c = runner.claimSpot();
  if (c) esp.blockOutline(Math.floor(c.x), Math.floor(c.y) - 1, Math.floor(c.z), argb(0xFF, CLAIM_COLOR));
});
