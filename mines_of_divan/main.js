// mines of divan part of the nuc run: finds the mines from its keepers, then the run digs up the four scavenged
// items with the metal detector, hands each to its keeper, claims the Jade crystal and travels back to the nucleus
const createTracer = require("./trace");
const createRunner = require("./run");
const solver = require("./solver");

const SCAN_RADIUS = 128;
// a centre the treasure blocks agree with; below this it's kept but flagged, since those chunks may just be unloaded
const TRUSTED_SCORE = 8;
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
  settings: [
    ButtonSetting("Claim Spot At My Feet", "Stand where you claim the Jade crystal, look at it, press this. Saved relative to the mines, so it works in every lobby", () => saveClaimSpot()),
    ButtonSetting("Nucleus Spot At My Feet", "Stand where the run should end in the Crystal Nucleus and press this. Same spot in every lobby", () => saveNucleusSpot()),
    ButtonSetting("Reset", "Forget the mines in this lobby and look for the keepers again", () => setCenter(null)),
  ],
}));

const tracer = createTracer();
const runner = createRunner(tracer, () => center, () => claimSpot(), () => nucleus, () => runModule.toggle(false));

const runModule = module.create({
  name: "Mines of Divan Run",
  description: "Metal-detects the four Scavenged items, hands each to its Keeper, claims the Jade crystal and travels back to the Crystal Nucleus",
  category: "QOL",
  onEnable: () => runner.start(),
  onDisable: () => { if (runner.running()) runner.abort("toggled off"); },
});

// TEMPORARY, same as the other crystal scripts: the mines centre survives a script reload in the same lobby.
// the claim spot (relative to the centre) and the nucleus spot (absolute) hold for every lobby
const CENTER_KEY = "center";
const CLAIM_KEY = "claimOffset";
const NUCLEUS_KEY = "nucleus";
let center = loadJson(CENTER_KEY);
let claimOffset = loadJson(CLAIM_KEY);
let nucleus = loadJson(NUCLEUS_KEY);
let tickCount = 0;

if (center) say(`mines restored from before the reload (${center.x}, ${center.y}, ${center.z})`);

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

function claimSpot() {
  if (!center || !claimOffset) return null;
  const o = claimOffset;
  return { x: center.x + o.dx, y: center.y + o.dy, z: center.z + o.dz, yaw: o.yaw, pitch: o.pitch };
}

function saveClaimSpot() {
  if (!center) return say("§cmines not found yet, get a Keeper loaded first");
  const p = player.pos();
  const r = (n) => Math.round(n * 1000) / 1000;
  claimOffset = { dx: r(p.x - center.x), dy: r(p.y - center.y), dz: r(p.z - center.z), yaw: r(((player.yaw() % 360) + 360) % 360), pitch: r(player.pitch()) };
  script.set(CLAIM_KEY, JSON.stringify(claimOffset));
  say(`claim spot saved: (${claimOffset.dx}, ${claimOffset.dy}, ${claimOffset.dz}) from the centre, look ${claimOffset.yaw}/${claimOffset.pitch}`);
}

function saveNucleusSpot() {
  const b = player.blockPos();
  // the block you stand on, which is what the etherwarp planner aims for
  nucleus = { x: Math.floor(b.x), y: Math.floor(b.y) - 1, z: Math.floor(b.z) };
  script.set(NUCLEUS_KEY, JSON.stringify(nucleus));
  say(`nucleus spot saved: standing on (${nucleus.x}, ${nucleus.y}, ${nucleus.z})`);
}

function lookForMines() {
  const found = solver.locateCenter(entity.near(SCAN_RADIUS).filter((e) => !e.player));
  if (!found) return;
  const c = found.center;
  // an unverified centre gets replaced once the treasure blocks load and agree on a better one
  if (center && (center.score || 0) >= found.score) return;
  if (center && center.x === c.x && center.y === c.y && center.z === c.z) return;
  setCenter({ x: c.x, y: c.y, z: c.z, score: found.score });
  say(`mines found, centre (${c.x}, ${c.y}, ${c.z}), ${found.score}/${solver.TREASURE_OFFSETS.length} treasure spots check out`
    + (found.score < TRUSTED_SCORE ? " §e(not verified yet, will re-check as the area loads)" : ""));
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
  if (!center || (center.score || 0) < TRUSTED_SCORE) lookForMines();
});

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
  const c = claimSpot();
  if (c) esp.blockOutline(Math.floor(c.x), Math.floor(c.y) - 1, Math.floor(c.z), argb(0xFF, CLAIM_COLOR));
});
