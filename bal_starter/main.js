// bal part of the nuc run: etherwarp onto bal's barrier cage (offset from the cage anchor, not the drifting detection),
// wait out the spawn growth, shoot the magma cube once his "Bal" nametag is up, then click the cage roof once
// grep latest.log for "[BAL]"
const createTravel = require("./travel");
const createRunStats = require("./runstat");
const { createLoadoutSwap } = require("./loadout");
const crystal = require("./crystal");
const { stepOff } = require("./walker");

// stand on the cage roof's edge row closest to bal, any block from -5 to +5 along it (user's lobby: anchor 692 41 673,
// +z edge 687..697 54 678): shooting across the roof, the topaz crystal on it eats arrows
const STAND_HALF_WIDTH = 5;
const STAND_DY = 13;
const STAND_EDGE = 5;
// outward normals; +z is his spawn side
const EDGES = [
  { name: "+z", nx: 0, nz: 1 },
  { name: "-z", nx: 0, nz: -1 },
  { name: "+x", nx: 1, nz: 0 },
  { name: "-x", nx: -1, nz: 0 },
];
// he roams the arena mid-fight: move edges once he's this much further out past another edge than ours, for this
// long, so a walk along the corner diagonal doesn't flip back and forth
const SHIFT_MARGIN = 3;
const SHIFT_HOLD_MS = 1500;
const SHIFT_COOLDOWN_MS = 5000;
// probe (11-04): every damage event on his cube (anyone's hit), and his tag's lines, logged while we're at him
const PROBE_LOG_MS = 5000;
// firing this long with no damage event on his cube (once they're known to arrive for it): aim at a raytraced
// visible point; the same again with him out of sight moves along the ledge (01:13: 74s of firing, never credited)
const NO_HIT_MS = 8000;
const NO_HIT_STEP = 4;
// claim clicks the roof block 2 in from the stand block's edge and up to 2 toward the middle along it
const CLAIM_BACK = 2;
const CLAIM_IN = 2;
const ARRIVED = 1.2;
// bal's arena is below the ledge; the boss and his nametag stay well inside this
const BOSS_SEARCH = 128;
// his tag only loads close up, and yogs are small magma cubes too; without the tag bal is the cube on his spawn block
// (cage anchor +2 0 +16 in both lobbies measured) or a grown one (size 20+, hp 400+) roaming near it
const SPAWN_OFFSET = { dx: 2, dy: 0, dz: 16 };
const ROAM_RADIUS = 40;
const BIG_HP = 400;
// bal tops out at 784 (size 28). a yog near his spawn was locked at 1024 max hp (size 32), then read 34949 (its
// skyblock hp), and the remembered id re-locked it the next run too: a cube over this is never bal
const BAL_MAX_HP = 900;
const BAL_TAG = /\bbal\b/i;
// his own tag reads "[Lv263] Bal ???❤"; a bal pet's reads "[Lv100] Bal" or "[Lvl 100] Bal" (420 of 1775 tag reads)
const REAL_TAG = /\[lv\s*263\]|❤/i;
const PET_TAG = /\[lvl\s*\d+\]|\[lv\s*100\]|'s\b/i;
// the cube under his tag is right below it; past this it's some other cube
const TAG_CUBE_RADIUS = 6;
// a real shake has his cube growing on the spawn block within 0-7s (50 shakes, 2026-10-20..25); about 1 in 4 brings
// nothing and hypixel shakes again 15-100s later, which is the one that spawns him
const SHAKE_LINE = /the ground starts to shake/i;
const DUD_SHAKE_MS = 10000;
// older than this, a shake with no bal is one he already spawned from and died after, not a dud
const DUD_LOOK_MS = 30000;
const MAGMA = /magma/i;
// particles at his spawn (user 11-12: they showed after a shake, no cube was ever seen from the ledge, 100s waited):
// a shake followed by them isn't a dud; logged by type until we know which ones are his
const SPAWN_PARTICLE_RADIUS = 8;
const SPAWN_PARTICLE_KEEP_MS = 30000;
const SPAWN_PARTICLE_LOG_MS = 3000;
// particles at his spawn and no cube: a dud spawn, and he only comes up with someone down in the hole by his spawn
// (user 11-12: 100s waited on the ledge, his cube was there the moment the user stood at (389.9, 64.7, 398.9))
const PIT_AFTER_MS = 3000;
// his spawn's particles (11-12 log): cloud, flame and angry_villager by the thousand while he comes up; a steady dust
// x150 per 3s sat there the whole time nothing happened, so only these count
const SPAWN_SIGNATURE = /(^|:)(angry_villager|cloud|flame)$/;
const isSignature = (q) => SPAWN_SIGNATURE.test(q.type);
// nothing of him at all on the ledge this long (no cube, no tag, no shake, none of his particles) is the dud too
// (user 11-14 19:17: 108s waited 100s past due with nothing, he came once the user went down the hole)
const PIT_GAPS_MS = [[20000, 45000], [25000, 40000], [50000, 75000], [75000, 110000]];
// a real sign (players down there, a shake, his particles) goes sooner, but never bounces straight back
const PIT_MIN_GAP_MS = [10000, 20000];
const PIT_PARTICLE_MS = [2500, 5000];
const PIT_SHAKE_MS = [6000, 10000];
const PIT_PLAYERS = 1;
const PIT_PLAYERS_R = 4;
const PIT_PLAYERS_MS = [4000, 8000];
// the dud only clears once we've been out of Khazad-dûm (user 11-14: stood on his spawn, still in it, he never came);
// out there we wait for a sign of him, not a timer: back after 5s the same dud particles were still going (user 11-14)
const PIT_STAY_MS = [45000, 75000];
const PIT_LONGER_MS = [15000, 30000];
const PIT_STAY_MAX_MS = 150000;
const PIT_LEAVE_MS = [500, 2000];
// his flat 200 hp says nothing of his size: this long for growth, movement, a taunt or his tag, then up anyway
const PIT_UNSURE_MS = 4000;
const PIT_TRIP_MAX_MS = 240000;
// grown this recently, a cube that stopped loading is still him coming up, never a dud
const PIT_GREW_MS = 30000;
// only once the topaz crystal is done: while it's still needed the wait has no limit (user)
const WAIT_TIMEOUT_MS = 180000;
// bal is one persistent magma cube whose vanilla hp is its size^2: 0.1 while dormant on his spawn block (tag still there),
// grows to 676-784 after "the ground starts to shake", stays full all fight, then shrinks back to 0.1 on his spawn block when he dies
const DORMANT_HP = 1;
// he grows and shrinks one size step every 1-1.25s on his spawn block, so 2s with no change means he's settled;
// away from that block he's out fighting and the fight starts at once
const GROWN_MS = 2000;
// one size step every 1-1.25s; replaced by the gaps measured between steps
const SIZE_STEP_MS = 1000;
// his full size (676 hp) until a fight shows it; one spawn read 841 (size 29)
const FULL_SIZE_GUESS = 26;
const SPAWN_RADIUS = 1;
// shooting only starts at this size (hp size^2 = 625) or more: arriving as someone else's kill shrinks him from 676
// through 625 to 576 got the run shooting at 576 and claiming a kill that wasn't ours (2026-10-22, user)
const START_SIZE = 25;
// killed anywhere, he teleports onto his spawn block and shrinks there: a jump this far this fast onto it is a death
// (he sat 1.6 off the predicted spawn while shrinking, so the spawn check is looser than SPAWN_RADIUS)
const SNAP_DIST = 3;
const SNAP_SPEED = 10;
const SNAP_SPAWN_RADIUS = 2;
// a snap seen this recently (with no regrowth since) means he's dead or dying, never a fight to start
const SNAP_HOLD_MS = 30000;
// a respawn ends with the same hop onto the spawn block, at full size (17:23:37, 676 0.28s after growing from 625);
// a death hops already a size down, so a hop that hasn't shrunk him is the respawn
const SNAP_GROW_MS = 3000;
// fallback end if his cube unloads: the entity and the tag both gone for a while
const GONE_TICKS = 60;
const TAG_RISE_DEFAULT = 15;
const AIM_TOLERANCE = 6;
// right click is held while aimed at him (a shortbow fires on its own while held) and let go for anything else; the
// cloak waits this long after letting go so its swap doesn't happen with the key still down
const USE_SETTLE_MS = 150;
// after a cloak use, wait this long before holding again (it swaps slots and back)
const USE_AFTER_CLOAK_MS = 300;
const REAIM_MOVE = 0.75;
const CLAIM_LOOK_MS = 3000;
// rounds of CLAIM_CLICKS clicks while the tab list still needs the topaz, before the run fails (and gets retried)
const CLAIM_ROUNDS = 1;
const CLAIM_WAIT_MS = 4000;
// skyblock lag ate the first click once (user): up to 3 clicks, the next one after CLAIM_RETRY_MS with no reply. a late
// reply to an earlier click still counts
const CLAIM_CLICKS = 3;
const CLAIM_RETRY_MS = 2500;
const NOT_EARNED_RETRY_MS = 15000;
const NOT_EARNED_RECLICK_MS = 2500;
const CRYSTAL_CLAIMED = /crystal found/i;
const CRYSTAL_ALREADY = /already (obtained|placed) this crystal/i;
// someone else did most of the damage: no claim this spawn (11-03 15:17, 9 more clicks and a trip back after it)
const NOT_EARNED = /haven't earned this crystal/i;
const BAL_KILLED = /looks weak and tired|retreats into the lava/i;
const PLAYER_LINE = /^(\[[^\]]{1,24}\]\s*)*[a-z0-9_]{3,16}:\s|^(guild|party|officer|co-op)\s*>/i;
// since 2026-11-02 18:10 his cube reads a flat 200/200 (not size^2), so hp can't tell up from dormant; his taunts
// ("[BOSS] Bal: Grrrr!...") only come while he's up and fighting, so a recent one plus roaming is the signal then
const BAL_TAUNT = /^\[BOSS\] Bal:/i;
const TAUNT_UP_MS = 20000;
// wither cloak (user's friend): its creeper veil gets around bal's hit cooldown, so with the option on it's kept up
// from the ledge until he dies. how the item works (wiki): a right click with the sword IN HAND toggles the veil; it
// lasts 10s at most, switching it on costs nothing and has a 10s cooldown from switching it on, swapping away keeps it
// on, and it spawns six invisible charged creepers around you. player.useItem's swap-use-swap in one tick never got
// it on (2026-10-21: three uses, no sign of it), so the run holds the sword for a moment, right clicks, then goes back
// to the bow, and casts again once the 10s are up. "on" is read from chat or the action bar if either says so, or
// from the creepers; with no sign at all it's taken as on (it can't be checked) and recast on the same 10s cycle
const CLOAK_ITEM = /wither[ _]cloak/i;
const VEIL_ON = /creeper veil activated/i;
const VEIL_OFF = /creeper veil de-?activated/i;
const VEIL_COOLDOWN = /on cooldown/i;
const VEIL_BAR = /creeper veil/i;
const VEIL_CREEPERS = 2;
const VEIL_CREEPER_RADIUS = 6;
// a silent use only counts as failed once the veil has been seen announcing itself (kept in the store as how)
const CLOAK_TRIES = 3;
let veilSign = script.get("veilSign");
// sword in hand this long before the right click, and after it before going back to the bow
const CLOAK_SWAP_MS = 120;
const CLOAK_AFTER_CLICK_MS = 120;
// nothing seen this long after a use: taken as on (no way to check), recast on the 10s cycle
const CLOAK_CONFIRM_MS = 1500;
const VEIL_MAX_MS = 10000;
const CLOAK_COOLDOWN_MS = 10250;
const CLOAK_RECAST_MS = VEIL_MAX_MS + CLOAK_COOLDOWN_MS;
const CLOAK_COOLDOWN_WAIT_MS = 2000;
const CLICK_REACH = 4.5;
const MIN_HEALTH = 10;
// waiting outside Khazad-dûm only: hit with a mob this close, we shoot it (11-17: stood still there while a mob took
// us from 40 to 9.8 and the run stopped)
const DEFEND_RADIUS = 8;
const DEFEND_HURT_MS = 4000;
const DEFEND_SKIP = /armor_stand|villager|item|experience|arrow|bat/i;
const FIGHT_PLAYERS_RADIUS = 48;
const ARROW_CLEARANCE = 0.45;
const LINE_REPOSITION_MS = 600;
const LINE_MOVE_COOLDOWN_MS = 4000;
const OTHER_EDGE_COST = 6;
const AIM_SPOTS = [[0, 0.5], [0.4, 0.5], [-0.4, 0.5], [0, 0.3], [0, 0.7], [0.75, 0.5], [-0.75, 0.5], [0.4, 0.25], [-0.4, 0.25], [0.4, 0.75], [-0.4, 0.75]];
// polinex's bal detection drifts with the boss, but his barrier cage is 11x11 and fixed (dev's anchor until bal gets a fixed loc)
const CAGE_REACH = 12;
const CAGE_BELOW = 2;
const CAGE_ABOVE = 16;
const CAGE_MIN_BARRIERS = 100;
const CAGE_SPAN = 10;
const KHAZAD_LINE = /khazad/i;
const OUTSIDE_RANGE = 80;
const OUTSIDE_BETTER = 3;
const OUTSIDE_BLIND_MS = 10000;
const OUTSIDE_CHECK_MS = 3000;
const OUTSIDE_MAX_MS = 120000;
const OUTSIDE_BELOW_CAGE = 5;
const OUTSIDE_NEAR = 5;
const OUTSIDE_NEAR_DY = 3;
const THIN_FLOOR = /pane|fence|wall|bars|chain|end_rod|lightning_rod/;
const DIG_HALF_WIDTH = 1;
const HOLE_REACH = 3;
const HOLE_DEPTH = 12;
const DIG_OUTLINE = 0xFFFF8800 | 0;
const DIG_FILL = 0x40FF8800 | 0;

// main module: hooks only run while it's on, so it stays on to catch the first sighting before Bal moves
const watcher = module.create({
  name: "Bal Waypoints",
  description: "Finds Bal's barrier cage in each lobby (the Bal Starter's anchor)",
  category: "QOL",
});
module.export(watcher);

const weaponSlot = SliderSetting("Weapon Slot", "Hotbar slot of your shortbow (Terminator, Juju). Falls back to the first bow in the hotbar", 1, 8, 1);
const witherCloak = BooleanSetting("Wither Cloak", "Keep Creeper Veil up while fighting Bal to skip his hit cooldown. Needs the Wither Cloak", true);
const swapSetting = BooleanSetting("Loadout Swap", "Swap loadouts for the fight and back before claiming", false);
const fightLoadout = SliderSetting("Fight Loadout", "Loadout to fight Bal in", 1, 12, 1);
const returnLoadout = SliderSetting("Return Loadout", "Loadout to swap back to before the claim", 1, 12, 1);
const killYogs = BooleanSetting("Kill Yogs While Waiting", "While waiting at the ledge for Bal to spawn, and only once every other crystal is done: shoot the Yogs in sight with the bow. Stops as soon as Bal starts spawning", false);
const shownWith = [[fightLoadout, swapSetting], [returnLoadout, swapSetting]];

const mod = module.create({
  name: "Bal Starter",
  description: "Etherwarps above Bal, shoots the magma cube once his nametag shows, then claims the crystal",
  category: "QOL",
  settings: [weaponSlot, witherCloak, swapSetting, fightLoadout, returnLoadout, killYogs],
  shownWith,
  onEnable: () => start(),
  onDisable: () => {
    if (!run) return;
    run.noRetry = true;
    finish(false, "toggled off");
  },
});
// on nuc run's macro page a dependsOn overrode the section check, so there the governor applies shownWith itself
if (!mod.internal) for (const [setting, on] of shownWith) setting.dependsOn(on);

let run = null;
// polinex's Instant Rotations off once the run reaches Bal, back on when it ends; blatant mode only (instantrot.js)
const instantRot = require("./instantrot").createInstantRot({ log: (m) => log("ROT", m), who: "Bal", key: "balInstantRotations" });
let firstBal = null;
let lastBal = null;
let cage = null;
let lastCageMiss = null;
let balSpawn = null;
let balCubeId = -1;
let outsideSpot = null;
let hole = null;
let dig = [];
let digSaid = false;
const badHoles = new Set();
// spots down there the sidebar called Khazad-dûm (the way out itself can still be fine)
const khazadSpots = [];
const SHOT_CARRY_MS = 30000;
let lastShot = { at: 0, shots: 0, fightHp: 0 };
// damage events: on his cube (network thread pushes, the tick reads), and when one on him was ever seen
const balHits = [];
let balHitSeenAt = 0;
let anyHitSeenAt = 0;
// an arrow entity spawning this close to our eyes is one of ours leaving the bow
const ARROW_NEAR = 3;
let arrowSeenAt = 0;
let stepMs = SIZE_STEP_MS;
let fullSize = FULL_SIZE_GUESS;
// the once a second scans start apart so they don't land on one tick
let tickNo = 16;
const chat = [];
// cubes ruled out as bal this lobby (a yog with more hp than bal can have)
const notBal = new Set();
// hole trips this lobby, kept over macro pauses and restarts: a restart used to hand the trips back (11-22 07:57)
let pit = { trips: 0, endAt: 0, gap: 0, minGap: 0, shakeAt: 0 };
const resetPit = (why) => {
  if (pit.trips) log("PIT", `trip count back to 0 (${why})`);
  pit = { trips: 0, endAt: 0, gap: 0, minGap: 0, shakeAt: pit.shakeAt };
};
let balState = { name: "absent", source: "start", since: 0 };
// when each sign of him was last seen
const signAt = {};
const stats = createRunStats({ tag: "[BAL]", title: "Bal" });
const loadout = createLoadoutSwap({ log: (k, m) => log(k, m), say: (m) => script.chat(`§cBal: ${m}`) });

const rand = (a, b) => a + Math.random() * (b - a);
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const normYaw = (a) => ((a % 360) + 360) % 360;
const yawDelta = (to, from) => ((to - from) % 360 + 540) % 360 - 180;
const strip = (s) => util.stripColor(s || "");

function log(kind, msg) {
  const t = run ? `${((Date.now() - run.startedAt) / 1000).toFixed(2)}s ` : "";
  script.log(`[BAL] ${t}${kind} ${msg}`);
}

function say(msg) {
  script.chat(`§cBal: §f${msg}`);
  log("RUN", msg);
}

// the cage anchor and his spawn block survive a script reload (user: keep saved spots unless updated). a restored
// cage is checked against the first Bal detection and dropped if it's from another lobby
const SAVED_CAGE_KEY = "cage";
const SAVED_SPAWN_KEY = "spawn";
const CAGE_STALE = 40;
function loadJson(key) {
  try {
    return JSON.parse(script.get(key) || "null");
  } catch (e) {
    return null;
  }
}
function setCage(value) {
  cage = value;
  if (value) script.set(SAVED_CAGE_KEY, JSON.stringify(value));
  else script.remove(SAVED_CAGE_KEY);
}
function setSpawn(value) {
  balSpawn = value;
  if (value) script.set(SAVED_SPAWN_KEY, JSON.stringify(value));
  else script.remove(SAVED_SPAWN_KEY);
}
cage = loadJson(SAVED_CAGE_KEY);
balSpawn = loadJson(SAVED_SPAWN_KEY);
if (cage) {
  cage.restored = true;
  script.chat(`§cBal: §fcage restored from before the reload (${cage.x} ${cage.y} ${cage.z}), checking it against this lobby`);
}

// the tab list's crystal widget ("Topaz: ✖ Not Found"); with no topaz line it counts as needed, the run was asked for
// the crystal's own tab entry (" Topaz: ✖ Not Placed"), not a commission; the words decide, "Not Placed" has a ✖ too
function topazNeeded() {
  const lines = Array.from(skyblock.tablist() || []).map(String);
  const i = lines.findIndex((l) => /^\s*topaz\s*:/i.test(l));
  if (i < 0) return true;
  const text = /:\s*\S/.test(lines[i]) ? lines[i] : `${lines[i]} ${lines[i + 1] || ""}`;
  if (/not placed/i.test(text)) return false;
  if (/not found/i.test(text)) return true;
  if (/placed|found/i.test(text)) return false;
  return !/✔|✓/.test(text);
}

// a restored cage far from where bal is detected is from another lobby. 37 flat but 14 down passed the distance alone
// (10-26): detections sit level with the anchor, and a loaded anchor that isn't a barrier is no cage at all
function checkRestoredCage(b) {
  if (!cage || !cage.restored) return;
  const d = Math.hypot(b.x - cage.x, b.z - cage.z), dy = b.y - cage.y;
  const block = world.blockState({ x: cage.x, y: cage.y, z: cage.z }) === null ? null : world.blockAt(cage.x, cage.y, cage.z);
  const noBarrier = block && !/void_air/.test(block) && block !== "minecraft:barrier";
  if (d > CAGE_STALE || Math.abs(dy) > CAGE_BELOW || noBarrier) {
    log("CAGE", `restored cage ${cage.x} ${cage.y} ${cage.z} is ${d.toFixed(0)} blocks from Bal this lobby (${dy} up)${noBarrier ? `, ${block} at it` : ""}, dropped`);
    setCage(null);
    setSpawn(null);
    return;
  }
  log("CAGE", `restored cage ${cage.x} ${cage.y} ${cage.z} checks out (${d.toFixed(0)} blocks from Bal)`);
  setCage({ x: cage.x, y: cage.y, z: cage.z });
}

// network thread: only queue it. the packet.CLIENTBOUND_DAMAGE_EVENT reference is what opts the script into it
on("packetReceive", (ev) => {
  if (ev.name === packet.CLIENTBOUND_ADD_ENTITY) {
    const a = ev.data() || {};
    if (balSpawn && MAGMA.test(String(a.type || "")) && Math.hypot(a.x - balSpawn.x, a.z - balSpawn.z) <= ROAM_RADIUS) cubePackets.push({ at: Date.now(), kind: "sent", id: a.id, x: a.x, y: a.y, z: a.z });
    if (/arrow/.test(String(a.type || "")) && Math.hypot(a.x - player.x(), a.y - player.y() - 1.6, a.z - player.z()) <= ARROW_NEAR) arrowSeenAt = Date.now();
    return;
  }
  // his death teleport straight from the packet (user 11-22): the server moving his cube onto the spawn block, not a
  // jump between two tick reads. both names: hypixel can send a big move as either (ENTITY_POSITION_SYNC is opt-in,
  // this reference is what opts us in)
  if (ev.name === packet.CLIENTBOUND_TELEPORT_ENTITY || ev.name === packet.CLIENTBOUND_ENTITY_POSITION_SYNC) {
    if (balCubeId < 0) return;
    const t = ev.data() || {};
    if (t.id !== balCubeId || typeof t.x !== "number") return;
    balMoves.push({ at: Date.now(), x: t.x, y: t.y, z: t.z, kind: ev.name === packet.CLIENTBOUND_TELEPORT_ENTITY ? "teleport" : "sync" });
    if (balMoves.length > 50) balMoves.shift();
    return;
  }
  if (ev.name === packet.CLIENTBOUND_REMOVE_ENTITIES) {
    for (const id of Array.from((ev.data() || {}).ids || [])) if (id === balCubeId || cubesSent.has(id)) cubePackets.push({ at: Date.now(), kind: "removed", id });
    return;
  }
  if (ev.name === packet.CLIENTBOUND_UPDATE_ATTRIBUTES) {
    if (balCubeId >= 0 && (ev.data() || {}).id === balCubeId) attrChanged = true;
    return;
  }
  // log only until we know whether either says anything about him
  if (ev.name === packet.CLIENTBOUND_SOUND) {
    if (!run || !balSpawn || run.step === "fight") return;
    const q = ev.data() || {};
    if (Math.hypot(q.x - balSpawn.x, q.y - balSpawn.y, q.z - balSpawn.z) <= SOUND_RADIUS) heardNear.push(String(q.sound));
    return;
  }
  if (ev.name === packet.CLIENTBOUND_BOSS_EVENT) {
    if (run) bossEvents.push(String((ev.data() || {}).operation));
    return;
  }
  if (ev.name !== packet.CLIENTBOUND_DAMAGE_EVENT) return;
  const d = ev.data() || {};
  anyHitSeenAt = Date.now();
  if (balCubeId < 0 || d.id !== balCubeId) return;
  balHitSeenAt = Date.now();
  balHits.push({ at: balHitSeenAt, src: String(d.sourceType || "?") });
  if (balHits.length > 300) balHits.shift();
});

const SOUND_RADIUS = 24;
const SIGN_LOG_MS = 5000;
const cubePackets = [], heardNear = [], bossEvents = [];
const cubesSent = new Map();
let attrChanged = false, signLogAt = 0, lastCubePacket = null;

// the queued packets, on the client thread
function readPackets() {
  for (const q of cubePackets.splice(0)) {
    if (q.kind === "sent") cubesSent.set(q.id, q.at);
    else cubesSent.delete(q.id);
    lastCubePacket = q;
    log("PKT", `magma cube ${q.id} ${q.kind}${q.kind === "sent" ? ` at ${fmt(q)}` : ""}${q.id === balCubeId ? " (his)" : ""}`);
  }
  if (Date.now() - signLogAt < SIGN_LOG_MS || !(heardNear.length || bossEvents.length)) return;
  signLogAt = Date.now();
  const count = (list) => Object.entries(list.splice(0).reduce((by, k) => Object.assign(by, { [k]: (by[k] || 0) + 1 }), {})).map(([k, n]) => `${k} x${n}`).join(", ") || "none";
  log("SIGNS", `sounds by his spawn: ${count(heardNear)}; boss bar: ${count(bossEvents)} (${balState.name})`);
}
const cubeHistory = () => (lastCubePacket ? `cube ${lastCubePacket.id} ${lastCubePacket.kind} ${((Date.now() - lastCubePacket.at) / 1000).toFixed(0)}s ago` : "no cube ever sent");

const hitsSince = (at) => balHits.filter((h) => h.at >= at);
// his cube's teleport / position sync packets, queued from the network thread, read in snapped()
const balMoves = [];

// probe: damage on his cube over the last PROBE_LOG_MS, and his tag's lines when they change
function probe(cube, tag) {
  if (!run) return;
  const now = Date.now();
  if (tag) {
    const lines = JSON.stringify({ name: strip(tag.customName || tag.name || ""), lines: (tag.nametagLines || []).map(strip) });
    if (lines !== run.probeTag) {
      run.probeTag = lines;
      log("PROBE", `tag ${tag.id}: ${lines}`);
    }
  }
  if (now - (run.probeAt || 0) < PROBE_LOG_MS) return;
  const from = run.probeAt || now - PROBE_LOG_MS;
  run.probeAt = now;
  const hits = hitsSince(from);
  const kinds = {};
  hits.forEach((h) => (kinds[h.src] = (kinds[h.src] || 0) + 1));
  const seen = (t) => (t ? `${((now - t) / 1000).toFixed(0)}s ago` : "never");
  log("PROBE", `${run.step}: ${hits.length} damage event(s) on cube ${balCubeId} in ${((now - from) / 1000).toFixed(1)}s${hits.length ? ` (${Object.entries(kinds).map(([k, n]) => `${k} x${n}`).join(", ")})` : ""}, holding=${!!run.holding}, hp ${cube ? cube.health : "?"}, any damage event ${seen(anyHitSeenAt)}, on him ${seen(balHitSeenAt)}, tps ${typeof client !== "undefined" && client.tps ? Number(client.tps()).toFixed(1) : "?"}`);
}

// network thread: only queue it
const spawnParticles = [];
let spawnParticlesSaidAt = 0;
on("particle", (packets) => {
  if (!run || !balSpawn || !packets) return;
  const now = Date.now();
  for (const pk of packets) {
    if (Math.hypot(pk.x - balSpawn.x, pk.y - balSpawn.y, pk.z - balSpawn.z) > SPAWN_PARTICLE_RADIUS) continue;
    spawnParticles.push({ at: now, type: String(pk.type), count: pk.count || 1 });
  }
  while (spawnParticles.length && now - spawnParticles[0].at > SPAWN_PARTICLE_KEEP_MS) spawnParticles.shift();
  if (spawnParticles.length && now - spawnParticlesSaidAt >= SPAWN_PARTICLE_LOG_MS && spawnParticles[spawnParticles.length - 1].at === now) {
    spawnParticlesSaidAt = now;
    log("PARTICLES", `at his spawn over ${SPAWN_PARTICLE_LOG_MS / 1000}s: ${particleSummary(now - SPAWN_PARTICLE_LOG_MS)} (step ${run.step}, cube ${run.cubeId >= 0 ? run.cubeId : "none"})`);
  }
});

function particleSummary(since) {
  const by = {};
  for (const q of spawnParticles) if (q.at >= since) by[q.type] = (by[q.type] || 0) + q.count;
  return Object.entries(by).map(([k, n]) => `${k} x${n}`).join(", ") || "none";
}

// swaps finished and hypixel loadout lines seen since the script loaded: with swaps done and never a line, the line
// isn't reaching us (the 3-swap fight, return, fight of 11-21), so a missing one proves nothing
const loadoutLines = { swaps: 0, seen: 0 };
// the loadout hypixel last said is on; null when it never has
let wearing = null;
on("chatReceive", (text) => {
  chat.push({ at: Date.now(), text: strip(text) });
  if (LOADOUT_CONFIRM.test(strip(text))) loadoutLines.seen++;
  const worn = /^you equipped loadout (\d+)/i.exec(strip(text).trim());
  if (worn) wearing = Number(worn[1]);
  if (chat.length > 40) chat.shift();
});

// the action bar too: the veil may only announce itself there
const bar = [];
on("actionBar", (text) => {
  const t = strip(text);
  if (!VEIL_BAR.test(t)) return;
  bar.push({ at: Date.now(), text: t });
  if (bar.length > 20) bar.shift();
});

function chatSince(at, re) {
  return chat.find((c) => c.at >= at && re.test(c.text)) || null;
}

// the newest matching line since `at`, or null
function lastChat(at, re) {
  for (let i = chat.length - 1; i >= 0; i--) if (chat[i].at >= at && re.test(chat[i].text)) return chat[i];
  return null;
}

function findCloakSlot() {
  for (let i = 0; i < 9; i++) {
    const it = player.itemInfo(i);
    if (it && (CLOAK_ITEM.test(it.id || "") || CLOAK_ITEM.test(strip(it.name)))) return i;
  }
  return -1;
}

// the six invisible charged creepers the veil puts around you
function veilCreepers() {
  return Array.from(entity.near(VEIL_CREEPER_RADIUS)).filter((e) => /creeper/i.test(e.type || "")).length;
}

// the cast itself: sword in hand, right click, back to the bow, a few ticks apart (the fight lets go of right click
// and holdBow leaves the slot alone while it runs)
function cloakCastTick(c) {
  const q = c.seq;
  const now = Date.now();
  if (q.phase === "swap") {
    if (player.heldItemSlot() !== c.slot) {
      player.setHeldItemSlot(c.slot);
      return;
    }
    if (now - q.at < CLOAK_SWAP_MS) return;
    player.rightClick();
    q.phase = "clicked";
    q.at = now;
    c.usedAt = now;
    log("CLOAK", `right clicked the Wither Cloak in slot ${c.slot + 1} (#${c.tries}, during ${run.step})`);
    return;
  }
  if (now - q.at < CLOAK_AFTER_CLICK_MS) return;
  if (q.back >= 0 && q.back !== c.slot) player.setHeldItemSlot(q.back);
  c.seq = null;
  run.holdAfter = now + USE_AFTER_CLOAK_MS;
  c.nextUse = now + CLOAK_CONFIRM_MS;
}

// keeps the creeper veil up while run.cloak.wanted; called every tick
function cloakTick() {
  const c = run && run.cloak;
  if (!c || c.gaveUp) return;
  if (c.seq) return cloakCastTick(c);
  const now = Date.now();
  const on = lastChat(run.startedAt, VEIL_ON), off = lastChat(run.startedAt, VEIL_OFF);
  // only a line newer than the last one taken counts (an old "activated" mustn't turn it back on after it ran out)
  const barOn = c.usedAt ? bar.find((b) => b.at >= c.usedAt && b.at > c.lineAt) : null;
  const creepers = c.usedAt && now - c.usedAt < VEIL_MAX_MS ? veilCreepers() : 0;
  let seen = null, how = null;
  if (on && on.at >= (c.usedAt || 0) - 500 && on.at > c.lineAt && (!off || on.at > off.at)) [seen, how] = [`chat "${on.text}"`, "chat"];
  else if (barOn) [seen, how] = [`action bar "${barOn.text}"`, "bar"];
  else if (creepers >= VEIL_CREEPERS) [seen, how] = [`${creepers} creepers around you`, "creepers"];
  if (seen && how !== veilSign) {
    veilSign = how;
    script.set("veilSign", how);
  }
  if (seen && (!c.active || c.assumedFor)) {
    c.assumedFor = 0;
    c.confirmedFor = c.usedAt;
    if (how === "chat") c.lineAt = on.at;
    else if (how === "bar") c.lineAt = barOn.at;
    c.active = true;
    c.everOn = true;
    c.tries = 0;
    c.onAt = c.usedAt || now;
    c.nextUse = c.onAt + CLOAK_RECAST_MS;
    log("CLOAK", `creeper veil on (${seen})`);
  }
  if (c.active && off && off.at > c.onAt) {
    c.active = false;
    c.nextUse = Math.max(now, off.at + CLOAK_COOLDOWN_MS);
    log("CLOAK", `creeper veil off ("${off.text}")`);
  }
  // it runs out after 10s at most: off by then whatever was seen
  if (c.active && now - c.onAt >= VEIL_MAX_MS) {
    c.active = false;
    c.nextUse = Math.max(now, c.onAt + CLOAK_RECAST_MS);
  }
  // nothing to see after a use: when it has shown before, the use failed (cast again, a few times); when it never
  // has, it may simply not show, so take it as on and recast on the 10s cycle
  const silentFor = c.usedAt && !c.active && !c.assumedFor && c.confirmedFor !== c.usedAt ? now - c.usedAt : 0;
  if (veilSign && silentFor >= CLOAK_CONFIRM_MS && c.tries < CLOAK_TRIES) {
    if (now >= c.nextUse && c.loggedRetryFor !== c.usedAt) {
      c.loggedRetryFor = c.usedAt;
      log("CLOAK", `no sign of the veil ${(silentFor / 1000).toFixed(1)}s after the click (it shows by ${veilSign}), clicking again`);
    }
  } else if (silentFor >= CLOAK_CONFIRM_MS && silentFor < VEIL_MAX_MS && c.tries >= 1) {
    c.assumedFor = c.usedAt;
    c.active = true;
    c.everOn = true;
    c.onAt = c.usedAt;
    c.nextUse = c.usedAt + CLOAK_RECAST_MS;
    if (!c.assumedLogged) {
      c.assumedLogged = true;
      log("CLOAK", veilSign ? `no sign of the veil after ${c.tries} clicks: taking it as on and casting again every ${CLOAK_RECAST_MS / 1000}s` : `no chat, action bar or creepers for the veil: taking it as on and casting again every ${CLOAK_RECAST_MS / 1000}s`);
    }
  }
  // a cooldown reply means the use did nothing: wait it out without counting it as a try
  const cd = c.usedAt ? chatSince(c.usedAt, VEIL_COOLDOWN) : null;
  if (cd && cd.at !== c.cdAt) {
    c.cdAt = cd.at;
    c.active = false;
    c.tries = Math.max(0, c.tries - 1);
    const secs = /(\d+(?:\.\d+)?)\s*s/i.exec(cd.text);
    c.nextUse = cd.at + (secs ? parseFloat(secs[1]) * 1000 + 250 : CLOAK_COOLDOWN_WAIT_MS);
    log("CLOAK", `on cooldown ("${cd.text}"), next use in ${((c.nextUse - now) / 1000).toFixed(1)}s`);
  }
  // the cast swaps slots, which would pull the etherwarp item out of hand mid-travel
  if (!c.wanted || c.active || now < c.nextUse || run.step === "travel") return;
  // the fight stops holding while cloakDue(), so this settles within USE_SETTLE_MS
  if (!useReleased()) return;
  c.tries++;
  c.assumedFor = 0;
  c.seq = { phase: "swap", at: now, back: run.bowSlot !== undefined && run.bowSlot >= 0 ? run.bowSlot : player.heldItemSlot() };
  player.setHeldItemSlot(c.slot);
}

// true while the fight should keep right click up for the cloak: until the veil first comes on (capped, so a cloak
// that never answers can't cost the crystal), and after that only for the moment of a re-use
function cloakDue() {
  const c = run && run.cloak;
  if (c && c.seq) return true;
  if (!c || !c.wanted || c.active || c.gaveUp) return false;
  // let go of right click only for the moment a cast is due, never to wait for the veil
  return Date.now() >= c.nextUse;
}

function cloakWant() {
  if (!run.cloak || run.cloak.wanted) return;
  run.cloak.wanted = true;
  log("CLOAK", `fight started: switching the creeper veil on (slot ${run.cloak.slot + 1})`);
}

// set up at the start of a run; null when the option is off or there's no cloak in the hotbar
function cloakSetup() {
  if (!witherCloak.value) return null;
  const slot = findCloakSlot();
  if (slot < 0) {
    log("CLOAK", "Wither Cloak option is on but there's no Wither Cloak Sword in the hotbar, fighting without it");
    return null;
  }
  return { slot, wanted: false, active: false, everOn: false, onAt: 0, tries: 0, usedAt: 0, cdAt: 0, nextUse: 0, gaveUp: false, seq: null, assumedFor: 0, assumedLogged: false, confirmedFor: 0, lineAt: 0, loggedRetryFor: 0 };
}

// not switched off: it runs out within 10s on its own and only costs mana on a blocked hit, and a toggle while it's
// already out (it can't always be seen) would switch it on again
function cloakOff() {
  if (!run.cloak) return;
  run.cloak.wanted = false;
  if (run.cloak.seq && run.cloak.seq.back >= 0) player.setHeldItemSlot(run.cloak.seq.back);
  run.cloak.seq = null;
}

// the fight loadout is on: find the bow and the cloak in its hotbar, then where the swap was owed from
function fightOn() {
  run.bowSlot = undefined;
  run.cloak = cloakSetup();
  run.ldOwed = false;
  const next = run.ldNext;
  run.ldNext = null;
  return next || null;
}

function loadoutStep(target, next, onDone) {
  if (!run.ld) {
    loadout.reset();
    releaseControls();
    run.ld = true;
    run.ldSince = Date.now();
  }
  const res = loadout.tick(target);
  if (!res) return;
  run.ld = null;
  log("LOADOUT", res.why);
  if (!res.ok) return finish(false, res.why);
  const to = onDone ? onDone() : null;
  enter(to || next);
}
const LOADOUT_CONFIRM = /you equipped loadout \d+|loadout \d+ is already equipped/i;
// hypixel's "You equipped Loadout N!" can land after polinex's swap reports done: wait this long for it before
// calling the swap skipped and going through the return loadout (user 11-21: bal, mining, bal again for no reason)
const LOADOUT_CONFIRM_WAIT_MS = 1500;
const LOADOUT_SKIP_MS = 200;

const loadoutSwap = () => !!swapSetting.value;
const loadoutNo = (setting) => Math.max(1, Math.min(12, Math.round(setting.value)));
// the fight loadout is owed from the start and put on while he isn't up yet, or once our first arrow is out when he
// is: swapping on arrival let others kill a fightable Bal before we hit him (user 11-17)
const afterLedge = () => "wait";
// a couple more volleys after the first arrow; with no arrow of ours seen at all, swap anyway after the wait
const FIRST_ARROW_AFTER_MS = 150;
const FIRST_ARROW_WAIT_MS = 2500;
const NO_CUBE_LOADOUT_MS = 1000;
function firstShotIn() {
  if (!run.firstShotAt) return false;
  const now = Date.now();
  if (arrowSeenAt >= run.firstShotAt) {
    if (!run.firstArrowAt) {
      run.firstArrowAt = arrowSeenAt;
      log("SHOOT", `first arrow out ${((arrowSeenAt - run.firstShotAt) / 1000).toFixed(2)}s after the first press`);
    }
    return now - run.firstArrowAt >= FIRST_ARROW_AFTER_MS;
  }
  if (now - run.firstShotAt < FIRST_ARROW_WAIT_MS) return false;
  if (!run.noArrowLogged) {
    run.noArrowLogged = true;
    log("SHOOT", `no arrow of ours seen ${(FIRST_ARROW_WAIT_MS / 1000).toFixed(1)}s after the first press: going on without it`);
  }
  return true;
}
function owedLoadout(next, why) {
  log("LOADOUT", `fight loadout now (${why})`);
  run.ldNext = next;
  enter("fightLoadout");
}

// knocked or slipped off the ledge mid-fight (into the lava, 2026-10-21: it kept aiming and shooting from there).
// the steps that need the ledge check it every tick: in lava, below it or wandered off means travel back first
const LEDGE_STEPS = ["settle", "fightLoadout", "fightConfirm", "wait", "grow", "fight", "claim"];
const LEDGE_DROP = 1.5;
const LEDGE_WANDER = 3;
const LEDGE_FALLS = 4;
const LD_FINISH_MS = 5000;
function offLedge() {
  const p = player.pos();
  const feet = String(world.blockAt(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) || "");
  if (/lava/.test(feet)) return "in lava";
  if (p.y < run.stand.y - LEDGE_DROP) return `${(run.stand.y - p.y).toFixed(1)} below the ledge`;
  const flat = Math.hypot(p.x - run.stand.x, p.z - run.stand.z);
  // on the way across the roof to another stand
  if (flat > LEDGE_WANDER && !(run.side && roofIn(p) > -ROOF_LIP)) return `${flat.toFixed(1)} off the ledge`;
  return null;
}

// another menu open (the arrow refill's, or yours): hold still in place until a moment after it closes. a module drop
// would start the fight over
const MENU_AGAIN_MS = [250, 600];
const menuUp = () => !!(globalThis.__nucMenu && globalThis.__nucMenu());
function menuHold() {
  const now = Date.now();
  if (menuUp()) {
    run.menuUntil = now + rand(MENU_AGAIN_MS[0], MENU_AGAIN_MS[1]);
    if (!run.menuAt) {
      run.menuAt = now;
      log("MENU", `a menu is open during ${run.step}: holding still`);
      if (run.defending) standDown("a menu is open");
      bobStop();
      yogHold(false);
      hold(false);
      if (run.trip) run.trip.stop();
      if (run.outStep) run.outStep.stop();
      if (run.claimStep && run.claimStep.stepper) run.claimStep.stepper.stop();
      if (run.climb) run.climbs--;
      stopDriftWalk();
      releaseControls();
      Object.assign(run, { trip: null, outStep: null, claimStep: null, climb: null, aim: null, lookAt: 0 });
    }
  } else if (!run.menuAt) return false;
  if (now < run.menuUntil) {
    if (run.stepTicks % 5 === 1) trackBal();
    return true;
  }
  log("MENU", `closed, carrying on after ${((now - run.menuAt) / 1000).toFixed(1)}s`);
  run.stepAt += now - run.menuAt;
  if (run.side) run.side.at += now - run.menuAt;
  run.menuAt = 0;
  return false;
}

function checkLedge() {
  if (!LEDGE_STEPS.includes(run.step)) return false;
  // the swap's menu is open or about to be: it finishes first (11-22, 11-23, 11-24: routes started under it)
  if (run.ld && Date.now() - run.ldSince < LD_FINISH_MS) return false;
  const why = offLedge();
  if (!why) return false;
  run.ledgeFalls = (run.ledgeFalls || 0) + 1;
  if (run.ledgeFalls > LEDGE_FALLS) {
    finish(false, `kept leaving the ledge (${why})`);
    return true;
  }
  log("WARN", `${why} at ${fmt(player.pos())} during ${run.step}: going back to the ledge first (${run.ledgeFalls}/${LEDGE_FALLS})`);
  // back to the same step once there: the fight starts over from wait (he's re-checked), a claim carries on
  toTravel(run.step === "claim" ? "claim" : run.step === "fightLoadout" || run.step === "fightConfirm" ? "fightLoadout" : run.step === "settle" ? run.settleNext : "wait");
  return true;
}

// a move along the roof on the keys alone (off a player, to a clear shot), yaw and pitch left to the step's own aim;
// travel only when it gets stuck
const SIDE_MS = 6000;
const SLIDE_MS = 1000;
// a body still has the roof under it this far past its outer row's edge
const ROOF_LIP = 0.3;
// no sneaking this far in from the rim, with this much of the way left
const ROOF_INSIDE = 1.2;
const SIDE_SNEAK = 2;
// how far in from the roof's rim a point is (under 0: out past it)
const roofIn = (p) => STAND_EDGE + 0.5 - Math.max(Math.abs(p.x - cage.x - 0.5), Math.abs(p.z - cage.z - 0.5));
function sideTo(spot, resume) {
  const p = player.pos();
  Object.assign(run, spot);
  if (!(Math.abs(p.y - run.stand.y) < 0.6 && roofIn(p) > -ROOF_LIP && standable(run.landing))) {
    toTravel(resume);
    return false;
  }
  if (run.step === "settle") {
    run.stepAt = Date.now();
    return true;
  }
  Object.assign(run, { side: { at: Date.now(), resume }, drifting: true });
  return true;
}

// the keys let go but sneak held till we've stopped: sneaking is ~5 b/s here, and 11-25 16:01 letting go of it on the
// stand slid us 0.5 on, over the roof's corner
function stillSliding(since) {
  if (Math.hypot(player.motionX(), player.motionZ()) <= SETTLE_STILL || Date.now() - since > SLIDE_MS) return false;
  player.resetWASD();
  player.setKey("sneak", true);
  return true;
}

// true while a claim has to wait for it
function sideTick() {
  if (!run.side) return false;
  if (run.side.there || Math.hypot(player.x() - run.stand.x, player.z() - run.stand.z) <= SETTLE_DIST) {
    if (!run.side.there) run.side.there = Date.now();
    if (stillSliding(run.side.there)) return true;
    run.side = null;
    stopDriftWalk();
    return false;
  }
  if (Date.now() - run.side.at > SIDE_MS) {
    const resume = run.side.resume;
    run.side = null;
    stopDriftWalk();
    log("CROWD", `not at ${fmt(run.stand)} after ${SIDE_MS / 1000}s on the keys: travelling there`);
    toTravel(resume);
    return true;
  }
  run.drifting = true;
  const p = player.pos();
  const sneak = roofIn(p) < ROOF_INSIDE || Math.hypot(p.x - run.stand.x, p.z - run.stand.z) < SIDE_SNEAK;
  if (!sneak) player.setKey("sneak", false);
  player.setKeysTo(run.stand.x, run.stand.y, run.stand.z, sneak);
  return true;
}

const FIGHT_DRIFT = 0.8;
// someone in the claim's way: a short beat, then a step to where the same look still meets the cage
const CLAIM_CROWD_MS = [150, 400];
const CLAIM_MOVES = 4;
function claimCrowd(block) {
  const on = block && crystal.inBox(cageBox(), block.x, block.y, block.z) && crystal.blockOut(block) <= crystal.CLICK_OUT;
  const st = run.claimStep;
  if (st && st.stepper) {
    const res = on ? (st.stepper.stop(), "there") : st.stepper.tick();
    if (res === "moving") return true;
    log("CROWD", `stepped to ${fmt(player.pos())}${on ? ", crosshair on the cage" : ""}, look unchanged`);
    run.claimStep = { moves: st.moves };
    run.lookAt = Date.now() - 100;
    return false;
  }
  if (on || !rotation.generalIsDone() || Date.now() - run.lookAt < 100) return false;
  const around = roofPlayers().filter((pl) => Math.hypot(pl.x - player.x(), pl.z - player.z()) < 6);
  const look = crystal.lookNow();
  const who = stepOff.playerInLine(world.eyePos(), stepOff.lookDir(look.yaw, look.pitch), around);
  if (!who) {
    if (st) st.since = 0;
    return false;
  }
  const s = st || (run.claimStep = { moves: 0 });
  if (!s.since) Object.assign(s, { since: Date.now(), wait: rand(CLAIM_CROWD_MS[0], CLAIM_CROWD_MS[1]) });
  if (Date.now() - s.since < s.wait) return true;
  s.since = 0;
  if (s.moves >= CLAIM_MOVES) return false;
  s.moves++;
  const to = stepOff.clearStep(around, (q) => crystal.inBox(cageBox(), q.x, q.y, q.z) && world.blockAt(q.x, q.y, q.z) === "minecraft:barrier", look);
  if (!to) {
    log("CROWD", `${who.name} in the claim's way and no step clears it with this look: aiming again`);
    run.lookAt = 0;
    return true;
  }
  s.stepper = stepOff.createStepper();
  s.stepper.start(to);
  log("CROWD", `${who.name} in the claim's way: stepping ${fmt(player.pos())} -> ${fmt(to)}, look unchanged`);
  return true;
}

function keepToStand() {
  if (run.side) return;
  const p = player.pos();
  const d = Math.hypot(p.x - run.stand.x, p.z - run.stand.z);
  if (!run.drifting) {
    if (d <= FIGHT_DRIFT || !player.onGround()) return;
    run.drifting = true;
    log("FIGHT", `pushed ${d.toFixed(1)} off the stand to ${fmt(p)}: walking back while shooting`);
  }
  if (d > SETTLE_DIST && !run.driftThere) return player.setKeysTo(run.stand.x, run.stand.y, run.stand.z, true);
  if (!run.driftThere) run.driftThere = Date.now();
  if (stillSliding(run.driftThere)) return;
  stopDriftWalk();
}

function stopDriftWalk() {
  run.drifting = false;
  run.driftThere = 0;
  player.resetWASD();
  player.setKey("sneak", false);
}

function toTravel(resume) {
  run.resumeStep = resume;
  if (run.ld) loadout.reset();
  run.ld = null;
  hold(false);
  releaseControls();
  if (run.cloak && run.cloak.seq) {
    if (run.cloak.seq.back >= 0) player.setHeldItemSlot(run.cloak.seq.back);
    run.cloak.seq = null;
  }
  Object.assign(run, { aim: null, lookAt: 0, drop: null, side: null });
  enter("travel");
}

const inKhazad = () => Array.from(skyblock.scoreboard()).some((l) => KHAZAD_LINE.test(l));

function noteOutside() {
  if (!balSpawn || !player.onGround() || player.inLava() || player.inWater()) return;
  const p = player.pos();
  const d = Math.hypot(p.x - balSpawn.x, p.z - balSpawn.z);
  if (d > OUTSIDE_RANGE || (outsideSpot && d > outsideSpot.d - OUTSIDE_BETTER)) return;
  const bounds = run.bal.bounds;
  if ((bounds && skyblock.inArea(Array.from(bounds))) || inKhazad()) return;
  const landing = { x: Math.floor(p.x), y: Math.floor(p.y - 0.1), z: Math.floor(p.z) };
  // the native planner can't stand on these, so a trip back there never ends (11-19 15:35: 26.6s round 304, 85, 400)
  if (THIN_FLOOR.test(String(world.blockAt(landing.x, landing.y, landing.z)))) return;
  outsideSpot = { x: landing.x + 0.5, y: p.y, z: landing.z + 0.5, d, landing };
  log("OUTSIDE", `spot outside Khazad-dûm at ${fmt(outsideSpot)}, ${d.toFixed(0)} from his spawn`);
}

const openAt = (x, y, z) => !world.isSolid({ x, y, z }) && world.blockAt(x, y, z) !== "minecraft:lava";
const holeKey = (spot) => `${spot.landing.x} ${spot.landing.y} ${spot.landing.z}`;

function findHole() {
  const sx = Math.floor(balSpawn.x), sz = Math.floor(balSpawn.z);
  let best = null;
  for (let x = sx - HOLE_REACH; x <= sx + HOLE_REACH; x++)
    for (let z = sz - HOLE_REACH; z <= sz + HOLE_REACH; z++)
      for (let y = cage.y - OUTSIDE_BELOW_CAGE - 1; y >= cage.y - HOLE_DEPTH; y--) {
        if (!world.isSolid({ x, y, z })) continue;
        let open = true;
        for (let k = y + 1; k < cage.y && open; k++) open = openAt(x, k, z);
        const d = Math.hypot(x + 0.5 - balSpawn.x, z + 0.5 - balSpawn.z);
        if (open && (!best || d < best.d)) best = { x: x + 0.5, y: y + 1, z: z + 0.5, d, landing: { x, y, z }, hole: true };
        break;
      }
  return best;
}

function holeRim(spot) {
  const out = [], y = cage.y - 1;
  for (let x = spot.landing.x - HOLE_REACH; x <= spot.landing.x + HOLE_REACH; x++)
    for (let z = spot.landing.z - HOLE_REACH; z <= spot.landing.z + HOLE_REACH; z++) if (standable({ x, y, z })) out.push({ x, y, z });
  return out.sort((a, b) => Math.hypot(a.x - spot.landing.x, a.z - spot.landing.z) - Math.hypot(b.x - spot.landing.x, b.z - spot.landing.z));
}

function digArea() {
  const sx = Math.floor(balSpawn.x), sz = Math.floor(balSpawn.z), out = [];
  for (let y = cage.y - 1; y >= cage.y - OUTSIDE_BELOW_CAGE; y--)
    for (let x = sx - DIG_HALF_WIDTH; x <= sx + DIG_HALF_WIDTH; x++)
      for (let z = sz - DIG_HALF_WIDTH; z <= sz + DIG_HALF_WIDTH; z++) if (world.isSolid({ x, y, z })) out.push({ x, y, z });
  return out;
}

function watchHole() {
  if (!cage || !balSpawn || skyblock.location() !== "CRYSTAL_HOLLOWS") {
    hole = null;
    dig = [];
    return;
  }
  hole = findHole();
  dig = hole ? [] : digArea();
  if (!dig.length || digSaid) return;
  digSaid = true;
  const x = Math.floor(balSpawn.x), z = Math.floor(balSpawn.z), top = cage.y - 1, low = cage.y - OUTSIDE_BELOW_CAGE;
  script.chat(`§cBal: §fno hole under his spawn in this lobby: dig out the outlined 3x3 at ${x} ${z}, y ${top} down to ${low}, so the run waits out his spawn below Khazad-dûm`);
  log("OUTSIDE", `no hole under his spawn: asked for the 3x3 at ${x} ${z} y ${top}..${low} (${dig.length} block(s)) to be dug`);
}

// every user waiting out a dud spawn stood on the one same block (the hole's nearest column, the nearest spot seen
// outside Khazad-dûm, 11-22 user): a random free block within SPREAD_R, never nearer his spawn, off its middle
const SPREAD_R = 3;
const SPREAD_JITTER = 0.25;
const SPREAD_SEE = OUTSIDE_RANGE + 10;
// the hole is small and full: only someone stood in us for a while is worth a move, and not back and forth
// (11-23 20:38: three moves between the same two spots in 15s)
const HOLE_CLOSE = 0.6;
const HOLE_CROWD_MS = [3500, 7000];
const HOLE_REST_MS = [20000, 40000];
const holeColumn = (b) => {
  for (let k = b.y + 1; k < cage.y; k++) if (!openAt(b.x, k, b.z)) return false;
  return true;
};
function spreadSpot(spot, avoid, before = []) {
  if (!spot.landing || !balSpawn) return spot;
  const others = Array.from(entity.players(SPREAD_SEE)).filter((pl) => Math.abs(pl.y - spot.y) < CROWD_DY);
  const L = spot.landing, cands = [];
  for (let dx = -SPREAD_R; dx <= SPREAD_R; dx++)
    for (let dz = -SPREAD_R; dz <= SPREAD_R; dz++)
      for (const dy of [0, 1, -1]) {
        const b = { x: L.x + dx, y: L.y + dy, z: L.z + dz };
        if (!standable(b) || !openAt(b.x, b.y + 1, b.z) || THIN_FLOOR.test(String(world.blockAt(b.x, b.y, b.z)))) continue;
        if (spot.hole && !holeColumn(b)) continue;
        const c = { x: b.x + 0.5, z: b.z + 0.5 };
        const d = Math.hypot(c.x - balSpawn.x, c.z - balSpawn.z);
        // nearer his spawn than the spot seen outside can be inside Khazad-dûm again
        if (!spot.hole && d < spot.d - 0.5) break;
        if (avoid && Math.hypot(c.x - avoid.x, c.z - avoid.z) < CROWD_TAKEN) break;
        if (khazadSpots.some((p) => Math.hypot(c.x - p.x, c.z - p.z) < 1 && b.y + 1 >= p.y - 0.5)) break;
        // down the hole only as low as where we know the sidebar changed (11-23 22:30: one block up was Khazad-dûm again)
        if ((spot.pit || spot.dormant) && run.goodY !== undefined && b.y + 1 > run.goodY + 0.1) continue;
        if (before.some((p) => Math.hypot(c.x - p.x, c.z - p.z) < 0.9)) break;
        if (!others.some((pl) => Math.hypot(pl.x - c.x, pl.z - c.z) < CROWD_TAKEN)) cands.push({ b, d });
        break;
      }
  if (!cands.length) return spot;
  const pick = cands[Math.floor(Math.random() * cands.length)];
  return { ...spot, x: pick.b.x + 0.5 + rand(-SPREAD_JITTER, SPREAD_JITTER), y: pick.b.y + 1, z: pick.b.z + 0.5 + rand(-SPREAD_JITTER, SPREAD_JITTER), landing: pick.b, d: pick.d, ref: spot.ref || spot, spread: true, moved: pick.b.x !== L.x || pick.b.y !== L.y || pick.b.z !== L.z };
}

// a player on top of us while we wait: a random beat, then another free block near it
function outsideCrowd() {
  if (run.stepTicks % 5 !== 0) return false;
  const now = Date.now(), me = player.pos();
  const inHole = run.outside.pit || run.outside.dormant;
  if (inHole && run.holeStay) return false;
  const on = Array.from(entity.players(CROWD_DY + 2)).find((pl) => Math.hypot(pl.x - me.x, pl.z - me.z) < (inHole ? HOLE_CLOSE : CROWD_TOO_CLOSE) && Math.abs(pl.y - me.y) < CROWD_DY);
  if (!on) {
    if (run.outCrowdSince) log("CROWD", "nobody on top of us any more, waiting here");
    run.outCrowdSince = 0;
    return false;
  }
  if (now - (run.outCrowdMovedAt || 0) < (inHole ? run.outCrowdRest || 0 : CROWD_COOLDOWN_MS)) return false;
  if (!run.outCrowdSince) {
    run.outCrowdSince = now;
    run.outCrowdWait = inHole ? rand(HOLE_CROWD_MS[0], HOLE_CROWD_MS[1]) : rand(CROWD_WAIT_MS[0], CROWD_WAIT_MS[1]);
    log("CROWD", `${on.name} is ${Math.hypot(on.x - me.x, on.z - me.z).toFixed(2)} from us at ${fmt(on)} while we wait out his spawn: moving off in ${(run.outCrowdWait / 1000).toFixed(1)}s unless they do`);
  }
  if (now - run.outCrowdSince < run.outCrowdWait) return false;
  run.outCrowdSince = 0;
  run.outCrowdMovedAt = now;
  run.outCrowdRest = rand(HOLE_REST_MS[0], HOLE_REST_MS[1]);
  run.holeSpots = (run.holeSpots || []).concat({ x: me.x, z: me.z }).slice(-4);
  const next = spreadSpot(run.outside, me, inHole ? run.holeSpots : []);
  if (!next.moved) {
    log("CROWD", `${on.name} on top of us and no free block within ${SPREAD_R}, staying`);
    return false;
  }
  log("CROWD", `moving off ${on.name} while waiting out his spawn: ${fmt(me)} -> ${fmt(next)}`);
  if (run.trip) run.trip.stop();
  const to = { x: next.x, y: me.y, z: next.z };
  if (Math.abs(next.y - me.y) < 0.6 && Math.hypot(to.x - me.x, to.z - me.z) <= stepOff.FAR && stepOff.lineOpen(me, to)) {
    run.outStep = stepOff.createStepper();
    run.outStep.start(to);
    Object.assign(run, { outside: next, trip: null });
  } else Object.assign(run, { outside: next, outsideThereAt: 0, trip: null });
  return true;
}

function waitSpot() {
  return outsideSpot && !outsideSpot.dropped ? outsideSpot : null;
}
// his dormant cube waited out down the hole (user 11-24), the far spot only without one: that's ~65 off, his cube unloads
// and 4 of 11 waits there on 11-24 ended blind. one found to be inside Khazad-dûm isn't used again
function dormantSpot() {
  return hole && !badHoles.has(holeKey(hole)) ? { ...hole, out: true, dormant: true, ref: hole } : waitSpot();
}

const NPC_NAME = /^[a-z0-9]{10}$/;
// players down the hole under his spawn (below his spawn block, close to its column)
function holePlayers() {
  if (!hole || !balSpawn) return [];
  return Array.from(entity.players(BOSS_SEARCH)).filter((pl) => !NPC_NAME.test(strip(pl.name)) && pl.y < balSpawn.y - 1 && pl.y > hole.y - 3 && Math.hypot(pl.x - hole.x, pl.z - hole.z) <= PIT_PLAYERS_R);
}

function pitEnded(why, forget) {
  const now = Date.now(), t = run.holeTrip || {};
  run.rest = null;
  const gaps = PIT_GAPS_MS[Math.min(pit.trips, PIT_GAPS_MS.length - 1)];
  // a way out that turned out to be inside Khazad-dûm: try the next one straight away
  const again = forget && run.outside.out;
  Object.assign(pit, { endAt: again ? 0 : now, gap: again ? 0 : rand(gaps[0], gaps[1]), minGap: again ? 0 : rand(PIT_MIN_GAP_MS[0], PIT_MIN_GAP_MS[1]), again });
  const down = run.outOfKhazadAt || run.outsideThereAt;
  log("PIT", `trip ${pit.trips} over: ${down ? `${((now - down) / 1000).toFixed(1)}s down` : "never got there"}, players ${t.from} -> ${holePlayers().length}, ${t.sign ? `first sign "${t.sign}" ${down ? ((t.signAt - down) / 1000).toFixed(1) : "?"}s in, hp ${t.hp}` : "no sign"}, trigger "${t.why}", ${cubeHistory()}, result "${why}", next idle trip after ${(pit.gap / 1000).toFixed(0)}s`);
}

// why to go down the hole now, or null. only asked with no cube of his in sight
function pitReason(tag) {
  const now = Date.now();
  const wayOut = (hole && !badHoles.has(holeKey(hole))) || waitSpot();
  if (!balSpawn || (run.roseAt && now - run.roseAt < PIT_GREW_MS)) return null;
  if (pit.again) return (pit.again = false), "the last way out was still Khazad-dûm";
  if (pit.endAt && now - pit.endAt < pit.minGap) return null;
  const secs = (t) => `${((now - t) / 1000).toFixed(1)}s`;
  const recent = spawnParticles.filter((q) => isSignature(q) && now - q.at <= PIT_AFTER_MS + 2000);
  if (!run.particleWait) run.particleWait = rand(PIT_PARTICLE_MS[0], PIT_PARTICLE_MS[1]);
  if (recent.length && now - recent[0].at >= run.particleWait) {
    const why = `particles at his spawn for ${secs(recent[0].at)} (${particleSummary(recent[0].at)}) and no cube`;
    run.particleWait = 0;
    return why;
  }
  const people = wayOut && hole ? holePlayers() : [];
  if (people.length < PIT_PLAYERS) run.peopleAt = 0;
  else if (!run.peopleAt) Object.assign(run, { peopleAt: now, peopleWait: rand(PIT_PLAYERS_MS[0], PIT_PLAYERS_MS[1]) });
  else if (now - run.peopleAt >= run.peopleWait) {
    run.peopleAt = 0;
    return `${people.length} player(s) in the hole under his spawn and no cube`;
  }
  const shake = chat.filter((c) => SHAKE_LINE.test(c.text) && !PLAYER_LINE.test(c.text)).pop();
  if (wayOut && shake && shake.at > pit.shakeAt && now - shake.at < DUD_LOOK_MS) {
    if (run.shakeFor !== shake.at) Object.assign(run, { shakeFor: shake.at, shakeWait: rand(PIT_SHAKE_MS[0], PIT_SHAKE_MS[1]) });
    if (now - shake.at >= run.shakeWait) {
      pit.shakeAt = shake.at;
      return `a shake ${secs(shake.at)} ago and no cube`;
    }
  }
  if (!pit.gap) pit.gap = rand(PIT_GAPS_MS[0][0], PIT_GAPS_MS[0][1]);
  const lastSeen = spawnParticles.reduce((m, q) => (isSignature(q) && q.at > m ? q.at : m), shake ? shake.at : 0);
  const quiet = Math.max(run.ledgeAt, lastSeen, signAt.cube || 0);
  if (wayOut && now - quiet > pit.gap) return `nothing of him for ${secs(quiet)} on the ledge (no cube${tag ? ", only his tag" : ", tag"}, shake or spawn particles)`;
  return null;
}

// the trip's own state, for a spot down the hole or out of Khazad-dûm
const freshTrip = () => ({ rest: null, holeFace: null, holeSpots: [], goodSpot: null, goodY: undefined, triedBack: false, holeStay: false, bob: null, bobOff: false, bobCrossed: 0, outCrowdSince: 0, outOfKhazadAt: 0 });

function goOutside(cube, picked) {
  hold(false);
  releaseControls();
  run.holeTrip = null;
  Object.assign(run, freshTrip());
  const spot = spreadSpot(picked);
  Object.assign(run, { aim: null, lookAt: 0, ledgeAt: 0, outside: spot, outsideAt: Date.now(), outsideSeenAt: Date.now(), outsideThereAt: 0 });
  log("OUTSIDE", `Bal dormant (hp ${cube.health}): waiting out his spawn ${spot.hole ? "in the hole under his spawn" : "outside Khazad-dûm"} at ${fmt(spot)}${spot.moved ? ` (spread from ${fmt(picked)})` : ""}, ${spot.d.toFixed(0)} from his spawn`);
  enter("outside");
}

// out of Khazad-dûm: down the hole under his spawn (it reaches below the cage), else the nearest spot seen outside it;
// his spawn block only when neither is known
function goPit(why) {
  hold(false);
  releaseControls();
  const out = hole && !badHoles.has(holeKey(hole)) ? hole : waitSpot();
  const spot = out
    ? { ...out, pit: true, out: true, ref: out }
    : { x: balSpawn.x, y: balSpawn.y, z: balSpawn.z, landing: { x: Math.floor(balSpawn.x), y: Math.floor(balSpawn.y) - 1, z: Math.floor(balSpawn.z) }, pit: true, d: 0, noSpread: true };
  const spread = spot.noSpread ? spot : spreadSpot(spot);
  pit.trips++;
  Object.assign(run, { aim: null, lookAt: 0, ...freshTrip(), ledgeAt: 0, outside: spread, outsideAt: Date.now(), outsideSeenAt: Date.now(), outsideThereAt: 0 });
  run.holeTrip = { why, from: holePlayers().length, stay: rand(PIT_STAY_MS[0], PIT_STAY_MS[1]), sign: null, signAt: 0, hp: null, leaveAt: 0, unsureAt: 0 };
  const where = !out ? "no way out of Khazad-dûm known, standing on his spawn" : out.hole ? "going down the hole under his spawn, out of Khazad-dûm" : "leaving Khazad-dûm";
  log("OUTSIDE", `${why}: a dud spawn, ${where} at ${fmt(spread)}${spread.moved ? ` (spread from ${fmt(spot)})` : ""}, ${spread.d.toFixed(0)} from his spawn (trip ${pit.trips})`);
  enter("outside");
}

// his dormant cube gone while we wait down the hole: no need to leave, the wait for a sign goes on from here
function dormantGone() {
  pit.trips++;
  Object.assign(run, { outside: { ...run.outside, pit: true, dormant: false } });
  if (run.goodSpot) run.goodSpot = { ...run.goodSpot, pit: true, dormant: false };
  run.holeTrip = { why: "his dormant cube went", from: holePlayers().length, stay: Date.now() - run.outOfKhazadAt + rand(PIT_STAY_MS[0], PIT_STAY_MS[1]), sign: null, signAt: 0, hp: null, leaveAt: 0, unsureAt: 0 };
  log("OUTSIDE", `his dormant cube is gone (${((Date.now() - run.outsideSeenAt) / 1000).toFixed(1)}s): staying down the hole for a sign of him (trip ${pit.trips})`);
}

function backIn(why, forget) {
  if (run.trip) run.trip.stop();
  run.trip = null;
  if (forget && run.outside.hole) badHoles.add(holeKey(run.outside.ref || run.outside));
  else if (forget) (run.outside.ref || run.outside).dropped = true;
  bobStop();
  if (run.outStep) run.outStep.stop();
  run.outStep = null;
  if (run.bobCrossed) log("BOB", `${run.bobCrossed} crossing(s) this trip`);
  if (run.outside.pit) pitEnded(why, forget);
  log("OUTSIDE", `back to the ledge after ${((Date.now() - run.outsideAt) / 1000).toFixed(1)}s: ${why}${forget ? ", spot dropped" : ""}`);
  toTravel("wait");
}

function defendTarget() {
  let best = null;
  for (const e of entity.mobs(DEFEND_RADIUS)) {
    if (e.player || e.id === run.cubeId || DEFEND_SKIP.test(e.type || "") || !(e.health > 0) || !entity.canSee(e.id)) continue;
    if (!best || e.dist < best.dist) best = e;
  }
  return best;
}

function standDown(why) {
  hold(false);
  rotation.generalStopRotation();
  run.defending = null;
  log("DEFEND", `standing down: ${why}`);
}

// true while shooting back, so the outside wait's own looking stays out of it
function defendOutside() {
  const hp = player.health();
  // our own fall back down the hole, no mob did it
  const b = run.bob;
  if (b && (b.phase === "air" || (b.phase === "land" && b.how !== "jump" && Date.now() - b.landAt < BOB_FALL_HURT_MS))) run.lastHp = hp;
  if (run.lastHp !== undefined && hp < run.lastHp - 0.01) {
    run.hurtAt = Date.now();
    const t = defendTarget();
    log("HURT", `health ${run.lastHp.toFixed(1)} -> ${hp.toFixed(1)} at ${fmt(player.pos())}; ${t ? `nearest mob ${t.type} "${strip(t.name)}" ${t.dist.toFixed(1)} off` : `no mob in sight within ${DEFEND_RADIUS}`}`);
  }
  run.lastHp = hp;
  const t = run.hurtAt && Date.now() - run.hurtAt < DEFEND_HURT_MS ? defendTarget() : null;
  if (!t) {
    if (run.defending) standDown(run.hurtAt && Date.now() - run.hurtAt < DEFEND_HURT_MS ? "no mob in sight" : "no hits for a while");
    return false;
  }
  if (run.bowSlot === undefined && findBowSlot() < 0) {
    if (!run.noBowSaid) log("DEFEND", "hit, but no bow in the hotbar to shoot back with");
    run.noBowSaid = true;
    return false;
  }
  if (run.defending !== t.id) {
    run.defending = t.id;
    run.defendAt = Date.now();
    log("DEFEND", `shooting ${t.type} "${strip(t.name)}" ${t.dist.toFixed(1)} off (health ${hp.toFixed(1)})`);
  }
  if (!holdBow()) return true;
  aimAt(entity.visiblePointOn(t.id) || { x: t.x, y: t.y + 0.9, z: t.z });
  hold(rotation.generalIsDone() || Date.now() - run.defendAt > 400);
  return true;
}

// out of Khazad-dûm down the hole, the dud only clears by going back in and out (user 11-24): a jump up over the line
// and down again, over and over; where a jump is too short, instant transmission straight up and the fall back down
const BOB_FIRST_MS = [800, 1800];
// after a crossing, and after a jump the sidebar never showed
const BOB_REST_MS = [1000, 2200];
const BOB_RETRY_MS = [300, 700];
const BOB_JUMP_TRIES = 3;
// 13:05: up and back twice, the sidebar never said so, his cube came anyway
const BOB_IT_TRIES = 6;
const BOB_STRAYS = 2;
// the sidebar can be a second behind
const BOB_SEE_MS = 1200;
const BOB_OUT_MS = 4000;
const BOB_AIM_MS = 900;
const BOB_CAST_MS = 900;
const BOB_AIR_MS = 4000;
const BOB_UP = 3;
const BOB_PITCH = -89;
// a 12 block fall takes ~4 of 40 (11-24: 13 took 5)
const BOB_HP = 25;
// its damage can come a few ticks after the landing
const BOB_FALL_HURT_MS = 600;
// blocks a jump never got over the line from this lobby (13:05: a 2 high ceiling over one, y 48 jumps fine beside it)
const bobDeep = new Set();

function bobStop() {
  if (!run || !run.bob) return;
  run.bobCrossed = run.bob.crossed;
  player.setKey("jump", false);
  if (run.bob.phase === "aim" || run.bob.phase === "cast" || run.bob.phase === "air") rotation.generalStopRotation();
  run.bob = null;
}

function bobRest(range, seen) {
  player.setKey("jump", false);
  Object.assign(run.bob, { phase: "rest", at: Date.now(), next: Date.now() + rand(range[0], range[1]), seen: seen || 0 });
}

// true while it has the controls (off the ground, aiming up, or the sidebar still catching up)
function bobTick() {
  if (!run.outside.hole || !(run.outside.pit || run.outside.dormant) || !run.outOfKhazadAt || (run.holeTrip && run.holeTrip.sign) || run.bobOff) {
    bobStop();
    return false;
  }
  const now = Date.now(), p = player.pos(), ground = player.onGround(), khazad = inKhazad();
  const b = run.bob || (run.bob = { phase: "rest", at: now, next: now + rand(BOB_FIRST_MS[0], BOB_FIRST_MS[1]), jumps: 0, its: 0, crossed: run.bobCrossed || 0, strays: 0 });
  const off = (why) => {
    log("BOB", `${why}: staying put this trip (${b.crossed} crossing(s))`);
    bobStop();
    run.bobOff = true;
    return false;
  };
  if (b.phase !== "rest" && khazad && !b.seen) b.seen = now;
  if (b.phase === "rest") {
    if (now < b.next || !ground || khazad || player.inLava()) return false;
    const floor = Math.round(p.y);
    const spot = `${Math.floor(p.x)},${floor},${Math.floor(p.z)}`;
    const it = bobDeep.has(spot);
    if (it && player.health() < BOB_HP) return false;
    Object.assign(b, { from: p, floor, spot, at: now, seen: 0, up: false });
    if (it) {
      const slot = player.etherwarpSlot();
      if (slot < 0) return off("a jump doesn't reach Khazad-dûm from here and there's no teleport item in the hotbar");
      if (!holeColumn({ x: Math.floor(p.x), y: floor - 1, z: Math.floor(p.z) })) return off(`a jump doesn't reach Khazad-dûm from here and it isn't open above ${fmt(p)}`);
      b.phase = "aim";
      player.setHeldItemSlot(slot);
      rotation.generalRotateToYawPitch(player.yaw() + rand(-2, 2), BOB_PITCH - rand(0, 0.8));
      return true;
    }
    b.phase = "jump";
    player.setKey("jump", true);
    return true;
  }
  if (now - b.at > BOB_AIR_MS + BOB_OUT_MS) return off("never settled back down");
  if (b.phase === "jump") {
    if (p.y > b.from.y + 0.3) b.up = true;
    if (b.up) player.setKey("jump", false);
    if (b.up && ground) return bobLand(b, p, khazad, "jump");
    if (!b.up && now - b.at > BOB_SEE_MS) {
      b.jumps = BOB_JUMP_TRIES;
      return bobLand(b, p, khazad, "jump");
    }
    return true;
  }
  if (b.phase === "aim") {
    const slot = player.etherwarpSlot();
    if (slot < 0) return off("the teleport item left the hotbar");
    if (player.heldItemSlot() !== slot) player.setHeldItemSlot(slot);
    const steady = player.heldItemSlot() === slot && player.pitch() <= BOB_PITCH + 2 && rotation.generalIsDone();
    if (steady) {
      player.setKey("sneak", false);
      if (player.rightClick()) Object.assign(b, { phase: "cast", castAt: now });
    } else if (now - b.at > BOB_AIM_MS * 2) {
      b.its++;
      if (b.its >= BOB_IT_TRIES) return off("couldn't look straight up");
      bobRest(BOB_RETRY_MS);
    }
    return true;
  }
  if (b.phase === "cast") {
    if (p.y > b.from.y + BOB_UP) {
      b.phase = "air";
      b.up = true;
    } else if (now - b.castAt > BOB_CAST_MS) return bobLand(b, p, khazad, "instant transmission");
    return true;
  }
  if (b.phase === "air") {
    if (ground) return bobLand(b, p, khazad, "instant transmission");
    return true;
  }
  // landed: the sidebar still has to show it
  if (b.phase === "land") {
    if (!b.seen && now - b.landAt < BOB_SEE_MS) return true;
    if (b.seen && khazad) {
      if (now - b.landAt < BOB_OUT_MS) return true;
      bobRest(BOB_REST_MS);
      return false;
    }
    if (b.seen) {
      b.crossed++;
      b.jumps = b.how === "jump" ? 0 : b.jumps;
      b.its = 0;
      log("BOB", `${b.how} #${b.crossed}: Khazad-dûm ${((b.seen - b.at) / 1000).toFixed(1)}s in, out again ${((now - b.landAt) / 1000).toFixed(1)}s after landing at ${fmt(p)}`);
      bobRest(BOB_REST_MS);
      return false;
    }
    if (b.how === "jump") {
      b.jumps++;
      if (b.jumps >= BOB_JUMP_TRIES) {
        bobDeep.add(b.spot);
        log("BOB", `${b.up ? `${BOB_JUMP_TRIES} jumps from y ${b.floor} and the sidebar never said Khazad-dûm` : `can't jump at ${fmt(p)}`}: instant transmission up from here`);
      }
    } else {
      log("BOB", `up by ${b.how} and back at ${fmt(p)}, the sidebar never said Khazad-dûm`);
      if (++b.its >= BOB_IT_TRIES) return off(b.up ? "up there the sidebar never said Khazad-dûm either" : "instant transmission up didn't go anywhere");
    }
    bobRest(BOB_RETRY_MS);
    return false;
  }
  return false;
}

function bobLand(b, p, khazad, how) {
  player.setKey("jump", false);
  Object.assign(b, { phase: "land", landAt: Date.now(), how });
  const stray = Math.hypot(p.x - b.from.x, p.z - b.from.z) > 1.5 || p.y > b.from.y + 1.5 || p.y < b.from.y - 1.5;
  if (!stray) return true;
  if (khazad && b.up) b.crossed++;
  log("BOB", `${how} came down at ${fmt(p)}, not ${fmt(b.from)}: back to the hole`);
  if (++b.strays >= BOB_STRAYS) {
    run.bobOff = true;
    log("BOB", "missed the hole twice: staying put this trip");
  }
  const back = run.goodSpot || run.outside;
  bobRest(BOB_REST_MS);
  Object.assign(run, { outside: back, outsideThereAt: 0, trip: null });
  return true;
}

// the sign to leave the hole on, a beat after it's seen; a flat-hp cube gets a moment to show what he is first
function pitSign(sign, tag, cube) {
  const t = run.holeTrip, now = Date.now();
  if (sign && !t.sign) {
    const unsure = cube && !hpIsSize(cube);
    if (unsure && !t.unsureAt) {
      t.unsureAt = now;
      t.at200 = { x: cube.x, z: cube.z, hp: cube.health };
    }
    const proof = !unsure ? "his cube's size" : tag ? "his tag" : tauntSince(run.outsideAt) ? "a taunt" : cube.health !== t.at200.hp ? "his hp changing" : Math.hypot(cube.x - t.at200.x, cube.z - t.at200.z) > SPAWN_RADIUS ? "him moving" : null;
    if (proof || now - t.unsureAt >= PIT_UNSURE_MS) {
      Object.assign(t, { sign, signAt: t.unsureAt || now, hp: cube ? cube.health : null, leaveAt: now + rand(PIT_LEAVE_MS[0], PIT_LEAVE_MS[1]) });
      if (unsure) log("PIT", `flat hp ${cube.health}: ${proof ? `sure by ${proof}` : `nothing more in ${PIT_UNSURE_MS / 1000}s, going up anyway`}`);
    }
  }
  return t.sign && now >= t.leaveAt ? t.sign : null;
}

function spawnSign(cube) {
  if (cube && run.roseAt >= run.outsideAt) return `he's growing (hp ${cube.health})`;
  // down in the pit only to bring him up: any cube of his is the sign, dormant or not
  if (cube && run.outside && run.outside.pit) return `his cube is here (hp ${cube.health})`;
  if (chat.some((c) => c.at >= run.outsideAt && SHAKE_LINE.test(c.text) && !PLAYER_LINE.test(c.text))) return "the ground shook";
  if (tauntSince(run.outsideAt)) return "he's taunting";
  return null;
}

// the cage anchor is the middle of the box's bottom layer
const cageBox = () => crystal.boxAt({ x: cage.x - 5, y: cage.y, z: cage.z - 5 }, "barriers");

// how far past an edge's row a point is, outward
const edgeOut = (e, p) => (p.x - cage.x) * e.nx + (p.z - cage.z) * e.nz;
const edgeToward = (p) => EDGES.reduce((best, e) => (edgeOut(e, p) > edgeOut(best, p) ? e : best));

// the stand block on an edge, `off` along it, and the claim block in from there
function edgeSpot(edge, off) {
  const landing = {
    x: cage.x + edge.nx * STAND_EDGE + (edge.nx ? 0 : off),
    y: cage.y + STAND_DY - 1,
    z: cage.z + edge.nz * STAND_EDGE + (edge.nz ? 0 : off),
  };
  const along = Math.max(-CLAIM_IN, Math.min(CLAIM_IN, -off));
  const claim = {
    x: landing.x - edge.nx * CLAIM_BACK + (edge.nx ? 0 : along),
    y: landing.y,
    z: landing.z - edge.nz * CLAIM_BACK + (edge.nz ? 0 : along),
  };
  // off the block's exact middle, inward only (the rim's outer half drops into the lava): two scripts picking the
  // same block still don't stand on the same point
  const along2 = rand(-STAND_JITTER, STAND_JITTER), inward = rand(0, STAND_JITTER);
  const stand = {
    x: landing.x + 0.5 - edge.nx * inward + (edge.nx ? 0 : along2),
    y: landing.y + 1,
    z: landing.z + 0.5 - edge.nz * inward + (edge.nz ? 0 : along2),
  };
  return { edge, off, landing, claim, stand };
}

// another player on the roof: 11-17 a dtSanta (script user too) stood on our exact spot and set off the player
// notifier. stands next to anyone count as taken, and on the ledge we step off them after a random wait
const STAND_JITTER = 0.25;
const CROWD_TAKEN = 1.3;
const CROWD_DY = 2.5;
const CROWD_TOO_CLOSE = 1;
const CROWD_WAIT_MS = [600, 2400];
const CROWD_COOLDOWN_MS = 6000;
const CROWD_STEP = [2, 4];
const CROWD_STEPS = ["settle", "wait", "grow", "fight"];

const roofPlayers = () => Array.from(entity.players(FIGHT_PLAYERS_RADIUS)).filter((pl) => Math.abs(pl.y - (cage.y + STAND_DY)) < CROWD_DY);
const takenBy = (spot, others) => others.find((pl) => Math.hypot(pl.x - spot.stand.x, pl.z - spot.stand.z) < CROWD_TAKEN) || null;

// `prefer` if nobody's on it, else the nearest free block along the edge (left as is when the whole edge is taken)
function freeSpot(edge, prefer, others = roofPlayers()) {
  const want = edgeSpot(edge, prefer);
  if (!takenBy(want, others)) return want;
  const offs = [];
  for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) if (o !== prefer) offs.push(o);
  offs.sort((a, b) => Math.abs(a - prefer) - Math.abs(b - prefer) || Math.random() - 0.5);
  for (const o of offs) {
    const spot = edgeSpot(edge, o);
    if (!takenBy(spot, others)) return spot;
  }
  return want;
}

// a player on top of us: wait a random beat (they may be moving off too), then walk 2-4 blocks along the edge away
// from them, onto a block nobody's on
function crowdCheck() {
  if (!CROWD_STEPS.includes(run.step) || run.stepTicks % 5 !== 0 || run.drop) return false;
  const now = Date.now(), me = player.pos();
  const others = roofPlayers();
  const on = others.find((pl) => Math.hypot(pl.x - me.x, pl.z - me.z) < CROWD_TOO_CLOSE);
  if (!on) {
    if (run.crowdSince) log("CROWD", "nobody on top of us any more, staying");
    run.crowdSince = 0;
    return false;
  }
  if (now - (run.crowdMovedAt || 0) < CROWD_COOLDOWN_MS) return false;
  if (!run.crowdSince) {
    run.crowdSince = now;
    run.crowdWait = rand(CROWD_WAIT_MS[0], CROWD_WAIT_MS[1]);
    log("CROWD", `${on.name} is ${Math.hypot(on.x - me.x, on.z - me.z).toFixed(2)} from us at ${fmt(on)}: moving off in ${(run.crowdWait / 1000).toFixed(1)}s unless they do`);
  }
  if (now - run.crowdSince < run.crowdWait) return false;
  const along = (p) => (run.edge.nx ? p.z : p.x);
  const side = Math.sign(along(me) - along(on)) || (Math.random() < 0.5 ? -1 : 1);
  const step = Math.floor(rand(CROWD_STEP[0], CROWD_STEP[1] + 1));
  const offs = [];
  for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) if (Math.abs(o - run.off) >= CROWD_STEP[0]) offs.push(o);
  // their side last, then closest to the step we drew
  offs.sort((a, b) => (Math.sign(a - run.off) === side ? 0 : 1) - (Math.sign(b - run.off) === side ? 0 : 1) || Math.abs(Math.abs(a - run.off) - step) - Math.abs(Math.abs(b - run.off) - step));
  const spot = offs.map((o) => edgeSpot(run.edge, o)).find((s) => !takenBy(s, others) && standable(s.landing));
  run.crowdSince = 0;
  run.crowdMovedAt = now;
  if (!spot) {
    log("CROWD", `${on.name} on top of us and no free block on the ${run.edge.name} edge, staying`);
    return false;
  }
  const from = fmt(run.stand);
  const kept = sideTo(spot, run.step === "settle" ? run.settleNext || afterLedge() : run.step === "fight" ? "fight" : "wait");
  log("CROWD", `moving off ${on.name}: ${from} -> ${fmt(run.stand)} (off ${run.off}) on the ${run.edge.name} edge${kept ? ", look unchanged" : ""}`);
  return true;
}

// the rest of the stand's edge, nearest first: any of it lands us on the ledge, and terrain can hide most of it
function ledgeRow() {
  const offs = [];
  for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) if (o !== run.off) offs.push(o);
  offs.sort((a, b) => Math.abs(a - run.off) - Math.abs(b - run.off));
  return offs.map((o) => edgeSpot(run.edge, o).landing);
}

// arrival counts 1.2 out, but the stand is half a block in from the roof's edge: 11-05 11:04 and 11:09 the kept
// route ended at z +0.6, the walk's drift carried us off and into the lava under it. sneak onto the middle first
const SETTLE_DIST = 0.25;
const SETTLE_STILL = 0.03;
const SETTLE_MS = 2000;
const BY_STAND = 2.5;
const BY_STAND_MS = 1000;
function settleThen(next) {
  run.settleNext = next;
  enter("settle");
}

// fallen into the pit beside the cage (lava, no floor the planners know): cast straight at a roof block we can see
const CLIMB_BELOW = 4;
const CLIMB_FLAT = 24;
const CLIMB_CAST_MS = 1500;
const CLIMB_TRIES = 5;
function inPit() {
  const p = player.pos();
  return p.y < run.stand.y - CLIMB_BELOW && Math.hypot(p.x - run.stand.x, p.z - run.stand.z) < CLIMB_FLAT;
}

// the roof's rim, every edge, our own edge nearest the stand first; only blocks with room on top and an aim from here
function climbTargets() {
  const out = [], seen = new Set();
  for (const e of [run.edge].concat(EDGES.filter((x) => x !== run.edge))) {
    for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) {
      const b = edgeSpot(e, o).landing, k = `${b.x},${b.z}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (!standable(b)) continue;
      out.push({ ...b, own: e === run.edge, d: Math.hypot(b.x + 0.5 - run.stand.x, b.z + 0.5 - run.stand.z) });
    }
  }
  out.sort((a, b) => (b.own ? 1 : 0) - (a.own ? 1 : 0) || a.d - b.d);
  return out.filter((b) => {
    try {
      return !!etherwarp.aimPoint(b.x, b.y, b.z);
    } catch (e) {
      return false;
    }
  });
}

const randomOff = () => Math.floor(rand(-STAND_HALF_WIDTH, STAND_HALF_WIDTH + 1));

// mid-fight, the edge he's moved off to once he's been clearly past it for a moment
function shiftCheck(cube) {
  const best = edgeToward(cube);
  const now = Date.now();
  if (run.side || best === run.edge || run.drop || edgeOut(best, cube) - edgeOut(run.edge, cube) < SHIFT_MARGIN || now - (run.shiftedAt || 0) < SHIFT_COOLDOWN_MS) {
    run.shiftSince = 0;
    return false;
  }
  if (!run.shiftSince) run.shiftSince = now;
  if (now - run.shiftSince < SHIFT_HOLD_MS) return false;
  const from = run.edge.name;
  Object.assign(run, { shiftedAt: now, shiftSince: 0 });
  // across the roof on the keys, aim and fire stay on him (user 11-24)
  const kept = sideTo(freeSpot(best, randomOff()), "fight");
  log("SHIFT", `Bal at ${fmt(cube)} is off the ${best.name} edge, moving there from ${from}: stand ${fmt(run.stand)}, claim ${run.claim.x} ${run.claim.y} ${run.claim.z}${kept ? ", on the keys, still aiming at him" : ""}`);
  // else back into the fight, not the wait: a death during the walk still reads as a drop from his fight hp
  return !kept;
}

// firing with no hits landing on him: aim at a visible point, then if he's out of sight move along the ledge. only
// once damage events on his cube are known to arrive, so a server that doesn't send them changes nothing
function noHitCheck(cube) {
  const now = Date.now();
  if (!run.holding) {
    run.holdSince = 0;
    return false;
  }
  if (!run.holdSince) run.holdSince = now;
  if (!balHitSeenAt) return false;
  const lastHit = balHits.length ? balHits[balHits.length - 1].at : 0;
  if (run.visibleAim && lastHit > run.noHitAt) {
    log("FIGHT", "hits landing on him again");
    Object.assign(run, { visibleAim: false, noHitAt: 0 });
  }
  // quiet: since the last hit, firing the whole time (and since the last step taken about it)
  const quietSince = Math.max(lastHit, run.holdSince, run.noHitAt || 0);
  if (now - quietSince < NO_HIT_MS) return false;
  if (!run.visibleAim) {
    Object.assign(run, { visibleAim: true, noHitAt: now });
    log("FIGHT", `no damage on cube ${cube.id} in ${(NO_HIT_MS / 1000).toFixed(0)}s of firing: aiming at a visible point on him${entity.canSee(cube.id) ? "" : " (out of sight)"}`);
    return false;
  }
  if (run.noHitMoved || entity.canSee(cube.id)) {
    run.noHitAt = now;
    return false;
  }
  run.noHitMoved = true;
  const off = run.off + (run.off >= 0 ? -NO_HIT_STEP : NO_HIT_STEP);
  Object.assign(run, { visibleAim: false, noHitAt: 0, holdSince: 0 });
  const kept = sideTo(freeSpot(run.edge, Math.max(-STAND_HALF_WIDTH, Math.min(STAND_HALF_WIDTH, off))), "fight");
  log("FIGHT", `still no damage on him and he's out of sight from here: moving along the ${run.edge.name} edge to ${fmt(run.stand)}${kept ? ", on the keys" : ""}`);
  return !kept;
}

function diedAfterRestart(cube, dying) {
  const c = run.carried;
  if (!c || Date.now() - c.at > SHOT_CARRY_MS) return false;
  const shrunk = c.fightHp && hpIsSize(cube) && isSizeSquare(cube.health) && sizeOf(cube.health) <= sizeOf(c.fightHp) - 2;
  if (!dying && !shrunk) return false;
  log("BOSS", `dead right after the restart (${dying ? "snapped onto his spawn" : `hp ${c.fightHp} -> ${cube.health}`}): claiming with ${run.shots} hold(s) from the run before`);
  fullSize = sizeOf(c.fightHp) || fullSize;
  run.fightHp = c.fightHp;
  return true;
}

function toClaim() {
  rotation.generalStopRotation();
  hold(false);
  // he's dead: no more uses, or a late retry would switch it on during the claim
  if (run.cloak) run.cloak.wanted = false;
  enter("disengage");
}

// holds or lets go of right click; each new hold counts as a shot (the shortbow fires while it's down)
function hold(on) {
  if (!run) return;
  if (!!run.holding === on) {
    // opening a screen (the /call jax menu, 19:13:37) lets go of every key, so a hold from before it stopped firing
    if (on && !player.isGuiOpen() && !player.isKeyDown("use")) {
      player.setKey("use", true);
      log("SHOOT", "right click was let go while a menu was open, holding it again");
    }
    return;
  }
  player.setKey("use", on);
  run.holding = on;
  if (on) {
    run.shots++;
    if (!run.firstShotAt) run.firstShotAt = Date.now();
    lastShot = { at: Date.now(), shots: run.shots, fightHp: run.fightHp || 0 };
    if (run.shots % 10 === 1) log("SHOOT", `holding right click (#${run.shots})`);
  } else run.releasedAt = Date.now();
}

// true once right click has been up long enough for a swap or a click
function useReleased() {
  hold(false);
  return !run || Date.now() - (run.releasedAt || 0) >= USE_SETTLE_MS;
}

function releaseControls() {
  nav.stop();
  etherwarp.stop();
  rotation.generalStopRotation();
  rotation.pathFindStopRotation();
  player.resetWASD();
  player.setKey("sneak", false);
  player.setKey("use", false);
  if (run) Object.assign(run, { drifting: false, driftThere: 0 });
  if (run && run.holding) {
    run.holding = false;
    run.releasedAt = Date.now();
  }
}

// a failed step goes back to an earlier one instead of ending the run, within runstat.js's budget; stops the player
// or the game caused, and a missing bow, never retry
const RECOVER = {
  travel: { to: "travel", reset: () => ({}) },
  claim: { to: "claim", reset: () => ({ claimClicks: 0, firstClickAt: 0, clickedAt: 0, lookAt: 0, claimRounds: 0, deniedAt: 0 }) },
  fight: { to: "wait", reset: () => ({ cubeId: -1, hp: null, hpAt: Date.now(), fightHp: 0, gone: 0, aim: null }) },
};

function recover(reason) {
  const r = RECOVER[run.step];
  if (!r || run.noRetry || !stats.canRecover(reason)) return false;
  stats.recover(run.step, r.to, reason);
  say(`§e${reason}; retrying from ${r.to} (${stats.recoveries()}/${stats.max})`);
  if (run.trip) run.trip.stop();
  run.trip = null;
  releaseControls();
  Object.assign(run, r.reset());
  enter(r.to);
  return true;
}

function finish(ok, reason) {
  if (run && (run.yog || run.yogHolding)) yogStop("run ended");
  if (!run) return;
  if (!ok && recover(reason)) return;
  if (run.step === "fight") fightSummary(ok ? "run done" : `run ended: ${reason}`);
  if (run.ld) loadout.reset();
  if (run.ld && inventory.isOpen() && !(globalThis.__nucHelper && globalThis.__nucHelper())) inventory.close();
  cloakOff();
  instantRot.restore("Bal run ended");
  if (run.trip) run.trip.stop();
  bobStop();
  if (run.claimStep && run.claimStep.stepper) run.claimStep.stepper.stop();
  if (run.outStep) run.outStep.stop();
  if (run.holding) hold(false);
  releaseControls();
  player.setKey("sprint", false);
  say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
  if (ok) lastShot = { at: 0, shots: 0, fightHp: 0 };
  stats.end(ok, reason);
  run = null;
  if (mod.enabled()) mod.toggle(false);
}

function findBal() {
  return Array.from(skyblock.chStructures()).find((s) => s.name === "Bal") || null;
}

// centre of the cage's barrier footprint at its lowest barrier layer, or why it wasn't accepted
function balCageAnchor(x, y, z) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity, count = 0;
  for (let bx = x - CAGE_REACH; bx <= x + CAGE_REACH; bx++)
    for (let bz = z - CAGE_REACH; bz <= z + CAGE_REACH; bz++)
      for (let by = y - CAGE_BELOW; by <= y + CAGE_ABOVE; by++) {
        if (world.blockAt(bx, by, bz) !== "minecraft:barrier") continue;
        count++;
        minX = Math.min(minX, bx); maxX = Math.max(maxX, bx);
        minY = Math.min(minY, by); maxY = Math.max(maxY, by);
        minZ = Math.min(minZ, bz); maxZ = Math.max(maxZ, bz);
      }
  const box = count ? `${count} barriers x ${minX}..${maxX} y ${minY}..${maxY} z ${minZ}..${maxZ}` : "no barriers";
  if (count < CAGE_MIN_BARRIERS || maxX - minX !== CAGE_SPAN || maxZ - minZ !== CAGE_SPAN) return { anchor: null, box };
  return { anchor: { x: (minX + maxX) / 2, y: minY, z: (minZ + maxZ) / 2 }, box };
}

function watchBal() {
  if (skyblock.location() !== "CRYSTAL_HOLLOWS") return;
  const b = findBal();
  if (!b) return;
  checkRestoredCage(b);
  const key = `${b.x} ${b.y} ${b.z}`;
  if (key !== lastBal) {
    lastBal = key;
    if (!firstBal) {
      firstBal = { x: b.x, y: b.y, z: b.z };
      log("WATCH", `first Bal sighting this lobby at ${key}`);
    } else {
      log("WATCH", `Bal detection moved to ${key} (first sighting ${firstBal.x} ${firstBal.y} ${firstBal.z})`);
    }
  }
  if (cage) return;
  const found = balCageAnchor(b.x, b.y, b.z);
  if (found.anchor) {
    setCage(found.anchor);
    const a = cage;
    log("CAGE", `anchor ${a.x} ${a.y} ${a.z} from detection ${key} (${found.box}), detection rel (${b.x - a.x}, ${b.y - a.y}, ${b.z - a.z})`);
    say(`cage anchor found at ${a.x} ${a.y} ${a.z}`);
  } else if (found.box !== lastCageMiss) {
    lastCageMiss = found.box;
    log("CAGE", `no cage around detection ${key}: ${found.box}`);
  }
}

function fightSample() {
  const f = run.fs || (run.fs = { ticks: 0, holding: 0, blocked: 0, veil: 0, swap: 0, players: 0, shots: run.shots || 0, at: Date.now() });
  f.ticks++;
  if (run.holding) f.holding++;
  if (run.lineBlocked) f.blocked++;
  if (run.cloak && run.cloak.active) f.veil++;
  if (run.cloak && run.cloak.seq) f.swap++;
  if (f.ticks % 20 === 1) f.players = Math.max(f.players, entity.players(FIGHT_PLAYERS_RADIUS).length);
}

function fightSummary(end) {
  const f = run.fs;
  run.fs = null;
  if (!f || !f.ticks) return;
  const pct = (n) => `${Math.round((100 * n) / f.ticks)}%`;
  log("FIGHTSUM", `${((Date.now() - f.at) / 1000).toFixed(1)}s: firing ${pct(f.holding)} (${(run.shots || 0) - f.shots} holds), line blocked ${pct(f.blocked)}, veil up ${pct(f.veil)}, cloak swap ${pct(f.swap)}, up to ${f.players} other player(s) within ${FIGHT_PLAYERS_RADIUS}; ${end}`);
}

function enter(step) {
  // wait <-> grow keeps the yog hunt going: yogTick itself stops it 2s before his full size
  const waiting = (x) => x === "wait" || x === "grow";
  if (run.yog && !(waiting(run.step) && waiting(step))) yogStop(`then ${step}`);
  if (run.step === "fight" && step !== "fight") fightSummary(`then ${step}`);
  if (run.claimStep && run.claimStep.stepper) run.claimStep.stepper.stop();
  run.claimStep = null;
  if (run.defending && step !== "outside") standDown("leaving the outside wait");
  if (run.drifting) stopDriftWalk();
  stats.step(step);
  run.step = step;
  run.stepAt = Date.now();
  run.stepTicks = 0;
  log("STEP", step);
  // off once we've reached him (any step past travel), on again in finish(); travel there keeps them (user 11-22)
  if (step !== "travel") instantRot.off("reached Bal");
}

const elapsed = () => Date.now() - run.stepAt;

function distToStand() {
  return Math.hypot(player.x() - run.stand.x, player.y() - run.stand.y, player.z() - run.stand.z);
}

function findTag() {
  for (const e of entity.near(BOSS_SEARCH)) {
    if (e.player || MAGMA.test(e.type || "")) continue;
    const name = strip(e.customName || e.name);
    if (!BAL_TAG.test(name)) continue;
    const why = /'s\b/i.test(name) ? "a pet's tag" : REAL_TAG.test(name) ? null : PET_TAG.test(name) ? "a pet's tag" : "unknown level, not acted on";
    if (!why) return e;
    if (run && !run.petTags.includes(name)) {
      run.petTags.push(name);
      log("TAG", `ignoring "${name}" at ${fmt(e)}: ${why}`);
    }
  }
  return null;
}

// the cube under the tag; before the tag shows, the biggest-looking one nearest the Bal block
function findCube(tag) {
  const ref = tag || run.bal;
  let best = null;
  for (const e of entity.near(BOSS_SEARCH)) {
    if (e.player || !MAGMA.test(e.type || "") || !couldBeBal(e)) continue;
    const d = Math.hypot(e.x - ref.x, e.z - ref.z);
    if (tag && d > TAG_CUBE_RADIUS) continue;
    if (!best || d < best.d) best = { e, d };
  }
  return best ? best.e : null;
}

// skyblock bows say BOW / SHORTBOW in their rarity line; id and name catch the rest
function isBow(slot) {
  const item = player.itemInfo(slot);
  if (!item) return false;
  const lore = Array.from(item.lore || []).map(strip);
  return /BOW/.test(item.id || "") || /\bbow\b/i.test(strip(item.name)) || lore.some((l) => /\b(SHORT)?BOW\b/.test(l));
}

// the etherwarp item is never a weapon: right clicking it casts instant transmission at bal
function findBowSlot() {
  const ether = player.etherwarpSlot();
  const wanted = Math.round(weaponSlot.value) - 1;
  if (wanted !== ether && isBow(wanted)) return wanted;
  for (let i = 0; i < 9; i++) if (i !== ether && isBow(i)) return i;
  return -1;
}

// the giant cube's visible point sits on an edge, so aim at its middle: the tag floats just over its top
function cubeBySize() {
  if (!balSpawn) return null;
  let best = null;
  const flats = [];
  for (const e of entity.near(BOSS_SEARCH)) {
    if (e.player || !MAGMA.test(e.type || "") || !couldBeBal(e)) continue;
    const d = Math.hypot(e.x - balSpawn.x, e.z - balSpawn.z);
    if (d > ROAM_RADIUS) continue;
    const onSpawn = d <= SPAWN_RADIUS && Math.abs(e.y - balSpawn.y) < 1;
    const max = e.maxHealth || 0;
    if (!onSpawn && !hpIsSize(e)) flats.push(e);
    if (!onSpawn && max < BIG_HP) continue;
    const score = onSpawn ? Infinity : max;
    if (!best || score > best.score) best = { e, score };
  }
  if (best) return best.e;
  // his flat 200 hp says nothing about his size: roaming 26 out with no tag in range he was never locked, and someone
  // else killed him while we waited on the ledge for 75s (11-06 00:34). the only flat cube near his spawn is him
  return flats.length === 1 ? flats[0] : null;
}

// false until the bow is in hand; finishes the run if there's none
function holdBow() {
  // the cloak cast has the sword in hand for a moment
  if (run.cloak && run.cloak.seq) return false;
  if (run.bowSlot === undefined) {
    run.bowSlot = findBowSlot();
    const item = run.bowSlot >= 0 ? player.itemInfo(run.bowSlot) : null;
    log("BOW", `slot ${run.bowSlot + 1}${item ? ` "${strip(item.name)}" ${item.id}` : ""}, etherwarp slot ${player.etherwarpSlot() + 1}`);
    if (run.bowSlot < 0) {
      finish(false, "no bow in the hotbar");
      return false;
    }
  }
  if (player.heldItemSlot() === run.bowSlot) return true;
  player.setHeldItemSlot(run.bowSlot);
  return false;
}

function aimAt(p) {
  if (!run.aim || Math.hypot(p.x - run.aim.x, p.y - run.aim.y, p.z - run.aim.z) > REAIM_MOVE || !rotation.generalIsRotating()) {
    rotation.generalRotateToVec(p.x, p.y, p.z);
    run.aim = p;
  }
}

// Kill Yogs While Waiting (user 11-22, off by default): at the ledge with nothing else left to do (the governor says every
// other crystal is done; standalone, the toggle is the say) and Bal not on his way yet (no cube above dormant, no
// shake since the wait began), the bow shoots the Yogs in sight. its own right click hold, so Bal's shot count (who
// hit him, the crystal's credit) never counts a yog arrow; dropped the moment any of that changes
const YOG_RANGE = 40;
const YOG_REPICK_MS = 1500;
const YOG_ON_TARGET_DEG = 4;
const YOG_FULL_LEAD_MS = 2000;
// null when the hunt may run, else why not (logged once per change, so a quiet log says which)
function yogBlock(cube) {
  if (!killYogs.value) return "the setting is off";
  if (run.step !== "wait" && run.step !== "grow") return `step ${run.step}`;
  let alone = true;
  try {
    if (typeof globalThis.__nucBalAlone === "function") alone = !!globalThis.__nucBalAlone();
  } catch (e) {
    alone = false;
  }
  if (!alone) return "other crystals are still to do and the governor hasn't chosen to wait here";
  // dormant, or the shake / his spawn particles (spawning, no cube yet): keep shooting
  if (!cube || cube.health <= DORMANT_HP) return null;
  if (!(run.growFullAt > 0)) return "Bal is up, no grow step seen yet";
  // growing on his spawn: until 2s before his full size (user 11-22), so the bow is back on him in time
  const left = run.growFullAt - Date.now();
  return left > YOG_FULL_LEAD_MS ? null : `Bal is ${YOG_FULL_LEAD_MS / 1000}s or less from his full size`;
}
function yogAllowed(cube) {
  const why = yogBlock(cube);
  // the setting being off isn't worth a line
  if (why !== run.yogWhy && (why || run.yogWhy) && why !== "the setting is off") log("YOG", why ? `not hunting yogs: ${why}${cube ? ` (hp ${cube.health}${run.growFullAt ? `, full in ${Math.max(0, (run.growFullAt - Date.now()) / 1000).toFixed(1)}s` : ""})` : ""}` : "hunting yogs while Bal isn't up");
  run.yogWhy = why;
  return !why;
}
function isYog(e) {
  if (!MAGMA.test(e.type || "") || !(e.health > 0) || e.id === run.cubeId || e.id === balCubeId) return false;
  // more hp than bal can ever have: a yog (couldBeBal rules it out for the lobby and says so once)
  return !couldBeBal(e);
}
function pickYog() {
  const me = player.pos();
  let best = null;
  for (const e of Array.from(entity.near(YOG_RANGE))) {
    if (!isYog(e)) continue;
    const pt = entity.visiblePointOn(e.id);
    if (!pt) continue;
    const d = Math.hypot(e.x - me.x, e.y - me.y, e.z - me.z);
    if (!best || d < best.d) best = { id: e.id, pt, d };
  }
  return best;
}
function yogHold(on) {
  if (!!run.yogHolding === on) return;
  player.setKey("use", on);
  run.yogHolding = on;
}
function yogStop(why) {
  yogHold(false);
  if (run.yog) log("YOG", `stopped hunting yogs (${why}): ${run.yogKills || 0} gone after our arrows this wait`);
  run.yog = null;
  run.aim = null;
}
// true while it has a yog to shoot (the caller skips its own look)
function yogTick(cube) {
  if (!yogAllowed(cube)) {
    if (run.yog) yogStop(run.yogWhy || "not allowed");
    return false;
  }
  if (!run.yog) run.yog = { id: -1, pickedAt: 0, shotAt: 0 };
  const y = run.yog;
  let e = y.id >= 0 ? entity.byId(y.id) : null;
  if (y.id >= 0 && (!e || !(e.health > 0))) {
    if (y.shotAt) {
      run.yogKills = (run.yogKills || 0) + 1;
      log("YOG", `yog ${y.id} gone after our arrows (${run.yogKills} this wait)`);
    }
    Object.assign(y, { id: -1, shotAt: 0 });
    e = null;
  }
  if (!e || Date.now() - y.pickedAt >= YOG_REPICK_MS) {
    const pick = pickYog();
    if (pick && pick.id !== y.id) {
      log("YOG", `shooting yog ${pick.id} ${pick.d.toFixed(0)} away (hp ${entity.byId(pick.id) ? entity.byId(pick.id).health : "?"})`);
      Object.assign(y, { id: pick.id, shotAt: 0 });
    }
    y.pickedAt = Date.now();
    if (!pick && !y.noneLogged) {
      y.noneLogged = true;
      const cubes = Array.from(entity.near(YOG_RANGE)).filter((x) => MAGMA.test(x.type || "") && x.health > 0);
      log("YOG", `no yog in sight within ${YOG_RANGE}: ${cubes.map((x) => `${x.id} hp ${x.health}${isYog(x) ? " (yog, not visible)" : ""}`).join(", ") || "no magma cubes near"}`);
    }
    if (pick) y.noneLogged = false;
    if (!pick) {
      Object.assign(y, { id: -1, shotAt: 0 });
      yogHold(false);
      return false;
    }
  }
  const pt = entity.visiblePointOn(y.id);
  if (!pt) {
    yogHold(false);
    return false;
  }
  aimAt(pt);
  const eye = player.eyePos ? player.eyePos() : { x: player.pos().x, y: player.pos().y + 1.62, z: player.pos().z };
  const want = Math.atan2(-(pt.x - eye.x), pt.z - eye.z) * 180 / Math.PI;
  const off = Math.abs(((player.yaw() - want) % 360 + 540) % 360 - 180);
  const on = off <= YOG_ON_TARGET_DEG || rotation.generalIsDone();
  yogHold(on);
  if (on && !y.shotAt) y.shotAt = Date.now();
  return true;
}

// the wait's look: near his spawn, never the exact same angle again. 11-22 07:52 the camera sat on one angle for 117 of
// 140s, and aimAt sent the same rotation again every tick it was idle
const LOOK_LOST = 6;
const LOOK_AGAIN_MS = 1500;
const bell = () => (Math.random() + Math.random() + Math.random()) * 2 / 3 - 1;
const restOffset = (r) => ({ x: bell() * r, y: bell() * r * 0.6, z: bell() * r });
function restAt(base, spread, shiftMs) {
  const now = Date.now();
  if (!run.rest || now >= run.rest.until) run.rest = { o: restOffset(spread), until: now + rand(shiftMs[0], shiftMs[1]), fresh: true };
  const o = run.rest.o, p = { x: base.x + o.x, y: base.y + o.y, z: base.z + o.z };
  const moved = run.rest.fresh || !run.aim || Math.hypot(p.x - run.aim.x, p.y - run.aim.y, p.z - run.aim.z) > REAIM_MOVE;
  if (!moved && (rotation.generalIsRotating() || lookError(run.aim) < LOOK_LOST || now - (run.restSentAt || 0) < LOOK_AGAIN_MS)) return;
  run.rest.fresh = false;
  run.restSentAt = now;
  rotation.generalRotateToVec(p.x, p.y, p.z);
  run.aim = p;
}

function waitLook(c) {
  const bal = aimPoint(c || balSpawn);
  if (c && sizeOf(c.health) >= fullSize - 4) return aimAt(bal);
  restAt(bal, 1.8, [20000, 90000]);
}

// down the hole: up at his spawn. straight over us there's no yaw to it, so it's pushed out the way we face
function holeLook() {
  const me = player.pos();
  let dx = balSpawn.x - me.x, dz = balSpawn.z - me.z;
  const flat = Math.hypot(dx, dz);
  if (flat < 1.5) {
    if (run.holeFace == null) run.holeFace = player.yaw() * Math.PI / 180;
    dx = -Math.sin(run.holeFace) * 2.5;
    dz = Math.cos(run.holeFace) * 2.5;
  }
  restAt({ x: me.x + dx, y: balSpawn.y + 1, z: me.z + dz }, 0.9, [15000, 60000]);
}

// bal's hp is always size^2 up to 784; anything bigger, or ruled out before, is another magma cube (a yog)
function couldBeBal(e) {
  if (notBal.has(e.id)) return false;
  if ((e.health || 0) > BAL_MAX_HP || (e.maxHealth || 0) > BAL_MAX_HP) {
    notBal.add(e.id);
    log("BOSS", `cube ${e.id} at ${fmt(e)} hp ${e.health}/${e.maxHealth} is more than Bal can have, ruled out for this lobby`);
    return false;
  }
  return true;
}

// a death in the fight: a second lower size this long after the first drop, or the drop held this long
const DEATH_STEP_MIN_MS = 400;
const DEATH_HOLD_MS = 2500;

const sizeOf = (hp) => (hp <= DORMANT_HP ? 1 : Math.round(Math.sqrt(hp)));

// his hp on the spawn block says where he is in his cycle: growing (full at fullAt), shrinking (died at killAt) or
// already dormant when we got here (died by killBy at the latest, since shrinking from full takes that long).
// a first reading mid-size (or size 1, which he passes both ways) says nothing until the next step, ~1s later
function readPhase(prevHp, hp, prevAt) {
  const now = Date.now();
  const s = sizeOf(hp);
  if (prevHp != null && Math.abs(s - sizeOf(prevHp)) === 1 && now - prevAt >= 600 && now - prevAt <= 2000) {
    stepMs = stepMs * 0.8 + (now - prevAt) * 0.2;
  }
  let sig = null;
  if (prevHp != null && hp > prevHp) {
    if (s > fullSize) fullSize = s;
    sig = { bal: "grow", size: s, startAt: now - (s - 1) * stepMs, fullAt: now + (fullSize - s) * stepMs };
    run.growFullAt = sig.fullAt;
  } else if (prevHp != null && hp < prevHp) {
    // one size step down isn't a death: hits from other players knock him down a size while he's alive (529 -> 484
    // 0.26s apart, alive and fightable, read as dead and left, 2026-10-21). a death shrinks him one size every step
    // time, so it takes two drops in a row at that pace
    const gap = prevAt ? now - prevAt : 0;
    const timed = gap >= stepMs * 0.5 && gap <= stepMs * 2.5;
    run.downSteps = timed ? (run.downSteps || 0) + 1 : 0;
    if (run.downSteps >= 2) run.growFullAt = 0;
    if (run.downSteps >= 2) sig = { bal: "dead", size: s, killAt: now - Math.max(0, fullSize - s) * stepMs };
    else log("PHASE", `down a size (hp ${prevHp} -> ${hp}${gap ? `, ${(gap / 1000).toFixed(2)}s after the last` : ""}): not called dead until he keeps shrinking at his step pace`);
  }
  if (prevHp != null && hp > prevHp) run.downSteps = 0; else if (prevHp == null && hp < DORMANT_HP) {
    sig = { bal: "dormant", killBy: now - (fullSize - 1) * stepMs };
  }
  if (!sig) return;
  if (sig.bal !== run.phase) {
    run.phase = sig.bal;
    const secs = (t) => `${(Math.abs(t - now) / 1000).toFixed(1)}s`;
    log("PHASE", sig.bal === "grow" ? `growing: size ${s}/${fullSize}, full in ${secs(sig.fullAt)}`
      : sig.bal === "dead" ? `shrinking: size ${s}, died ~${secs(sig.killAt)} ago`
        : `dormant on arrival: died at least ${secs(sig.killBy)} ago`);
  }
  stats.signal(sig);
}

// true on the read where his cube jumps onto the spawn block (his death teleport)
function snapped(cube) {
  const now = Date.now();
  const prev = run.lastCube;
  run.lastCube = { id: cube.id, x: cube.x, z: cube.z, at: now };
  if (!prev || !balSpawn || Math.hypot(cube.x - balSpawn.x, cube.z - balSpawn.z) > SNAP_SPAWN_RADIUS) return false;
  // the lock moved to another cube: no jump of his (11-04 01:30: 676 hp roaming, then a new flat-200 cube on the
  // spawn read as his death; he was up and taunting, we waited 15s and left him)
  if (prev.id !== undefined && prev.id !== cube.id) return false;
  // a teleport packet for his cube since the last read, landing on the spawn block from SNAP_DIST or more away
  const pkt = balMoves.filter((m) => m.at > prev.at && m.at <= now).pop();
  balMoves.length = 0;
  if (pkt) {
    const onSpawn = Math.hypot(pkt.x - balSpawn.x, pkt.z - balSpawn.z) <= SNAP_SPAWN_RADIUS;
    const from = Math.hypot(pkt.x - prev.x, pkt.z - prev.z);
    log("PKT", `${pkt.kind} packet for cube ${cube.id}: (${pkt.x.toFixed(1)}, ${pkt.y.toFixed(1)}, ${pkt.z.toFixed(1)}), ${from.toFixed(1)} from the last read${onSpawn ? ", onto his spawn block" : ""}`);
    if (onSpawn && from >= SNAP_DIST && !(run.roseAt && now - run.roseAt < SNAP_GROW_MS && !(cube.health < run.hp))) {
      run.snapAt = now;
      log("BOSS", `snapped onto his spawn block (${pkt.kind} packet) from ${from.toFixed(1)} away (hp ${cube.health}): killed`);
      return true;
    }
  }
  const jump = Math.hypot(cube.x - prev.x, cube.z - prev.z);
  const secs = Math.max(0.05, (now - prev.at) / 1000);
  if (jump < SNAP_DIST || jump / secs < SNAP_SPEED) return false;
  if (run.roseAt && now - run.roseAt < SNAP_GROW_MS && !(cube.health < run.hp)) {
    log("BOSS", `hopped onto his spawn block from ${jump.toFixed(1)} away (hp ${cube.health}) ${((now - run.roseAt) / 1000).toFixed(2)}s after growing: a respawn, not a death`);
    return false;
  }
  run.snapAt = now;
  log("BOSS", `snapped onto his spawn block from ${jump.toFixed(1)} away in ${secs.toFixed(2)}s (hp ${cube.health}): killed`);
  return true;
}

// false when his hp isn't his size^2 (the flat 200 since 2026-11-02): no phase or size reading off it then
function hpIsSize(cube) {
  const max = cube.maxHealth || 0;
  return max <= DORMANT_HP ? isSizeSquare(cube.health || 0) : isSizeSquare(max);
}

// "You cannot best me!" comes with his death as well as his fights; anything else after the snap means he's still up
const DEATH_TAUNT = /cannot best me/i;
function tauntSince(at) {
  return chat.some((c) => c.at > at && BAL_TAUNT.test(c.text) && !BAL_KILLED.test(c.text) && !DEATH_TAUNT.test(c.text));
}

function recentTaunt() {
  const since = Date.now() - TAUNT_UP_MS;
  return chat.some((c) => c.at >= since && BAL_TAUNT.test(c.text) && !BAL_KILLED.test(c.text));
}

function isSizeSquare(hp) {
  if (hp <= DORMANT_HP) return true;
  const r = Math.round(Math.sqrt(hp));
  return Math.abs(r * r - hp) < 0.01;
}

function aimPoint(cube) {
  return { x: cube.x, y: cube.y + run.tagRise / 2, z: cube.z };
}

function lookError(p) {
  const eye = world.eyePos();
  const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
  const yaw = normYaw(Math.atan2(-dx, dz) * 180 / Math.PI);
  const pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI;
  return Math.max(Math.abs(yawDelta(yaw, normYaw(player.yaw()))), Math.abs(pitch - player.pitch()));
}

// one fight tick: tracks his hp and aims; true when the aim is on him (the caller holds right click then)
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

function entryAt(a, b, box) {
  let lo = 0, hi = 1;
  for (const [k, min, max] of [["x", box.minX, box.maxX], ["y", box.minY, box.maxY], ["z", box.minZ, box.maxZ]]) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-9) {
      if (a[k] < min || a[k] > max) return null;
      continue;
    }
    let t1 = (min - a[k]) / d, t2 = (max - a[k]) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    lo = Math.max(lo, t1);
    hi = Math.min(hi, t2);
    if (lo > hi) return null;
  }
  return lo;
}

function playerBoxes() {
  const c = ARROW_CLEARANCE;
  return entity.players(FIGHT_PLAYERS_RADIUS).map((pl) => ({
    name: pl.name, minX: pl.x - 0.3 - c, maxX: pl.x + 0.3 + c, minY: pl.y - c, maxY: pl.y + 1.8 + c, minZ: pl.z - 0.3 - c, maxZ: pl.z + 0.3 + c,
  }));
}

const blockerOf = (from, to, boxes) => boxes.find((b) => entryAt(from, to, b) !== null) || null;

function clearShot(cube, eye = world.eyePos(), spots = AIM_SPOTS) {
  const w = 0.52 * sizeOf(cube.health || run.fightHp);
  const box = { minX: cube.x - w / 2, maxX: cube.x + w / 2, minY: cube.y, maxY: cube.y + w, minZ: cube.z - w / 2, maxZ: cube.z + w / 2 };
  const dx = cube.x - eye.x, dz = cube.z - eye.z, len = Math.hypot(dx, dz) || 1;
  const boxes = playerBoxes();
  let why = null;
  for (const [side, up] of spots) {
    const spot = { x: cube.x - (dz / len) * side * w / 2, y: cube.y + up * w, z: cube.z + (dx / len) * side * w / 2 };
    const enter = entryAt(eye, spot, box);
    if (enter === null) continue;
    const reach = Math.hypot(spot.x - eye.x, spot.y - eye.y, spot.z - eye.z);
    const hit = lerp(eye, spot, Math.min(1, enter + 0.3 / reach));
    const blocker = blockerOf(eye, hit, boxes);
    if (blocker) {
      why = why || `${blocker.name} in the way`;
      continue;
    }
    const r = world.raytraceFrom(eye, hit);
    if (r && r.type === "BLOCK") {
      why = why || "blocks in the way";
      continue;
    }
    return { p: hit, why: null };
  }
  return { p: null, why: why || "no aim spot on him" };
}

function lookBlocker(reach) {
  const eye = world.eyePos();
  const yaw = player.yaw() * Math.PI / 180, pitch = player.pitch() * Math.PI / 180;
  const end = { x: eye.x - Math.sin(yaw) * Math.cos(pitch) * reach, y: eye.y - Math.sin(pitch) * reach, z: eye.z + Math.cos(yaw) * Math.cos(pitch) * reach };
  return blockerOf(eye, end, playerBoxes());
}

function standable(b) {
  const solidAt = (dy) => world.isSolid({ x: b.x, y: b.y + dy, z: b.z });
  return (world.blockAt(b.x, b.y, b.z) === "minecraft:barrier" || solidAt(0)) && !solidAt(1) && !solidAt(2);
}

function clearStand(cube) {
  const me = player.pos();
  const eyeUp = world.eyePos().y - me.y;
  const others = roofPlayers();
  let best = null;
  for (const e of [run.edge].concat(EDGES.filter((x) => x !== run.edge))) {
    for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) {
      if (e === run.edge && o === run.off) continue;
      const spot = edgeSpot(e, o);
      if (takenBy(spot, others)) continue;
      const cost = Math.hypot(spot.stand.x - me.x, spot.stand.z - me.z) + (e === run.edge ? 0 : OTHER_EDGE_COST);
      if ((best && cost >= best.cost) || !standable(spot.landing)) continue;
      if (clearShot(cube, { x: spot.stand.x, y: spot.stand.y + eyeUp, z: spot.stand.z }, AIM_SPOTS.slice(0, 5)).p) best = { spot, cost };
    }
  }
  return best && best.spot;
}

function lineBlockedCheck(why, cube) {
  const now = Date.now();
  if (!why) {
    if (run.lineBlockedSince) log("FIGHT", `line of fire clear again after ${((now - run.lineBlockedSince) / 1000).toFixed(1)}s`);
    run.lineBlockedSince = 0;
    return false;
  }
  if (!run.lineBlockedSince) {
    run.lineBlockedSince = now;
    log("FIGHT", `holding fire: ${why}`);
  }
  if (run.shot.p || now - run.lineBlockedSince < LINE_REPOSITION_MS || now - (run.lineMovedAt || 0) < LINE_MOVE_COOLDOWN_MS) return false;
  run.lineMovedAt = now;
  const spot = clearStand(cube);
  if (!spot) {
    log("FIGHT", `no spot on the roof has a clear shot (${why}), holding fire`);
    return false;
  }
  const from = fmt(run.stand), otherEdge = spot.edge !== run.edge;
  Object.assign(run, { lineBlockedSince: 0, shiftedAt: otherEdge ? now : run.shiftedAt });
  const kept = sideTo(spot, "fight");
  log("FIGHT", `no clear shot from ${from} (${why}): moving to ${fmt(run.stand)} on the ${run.edge.name} edge, clear from there${kept ? ", on the keys" : ""}`);
  return !kept;
}

function fightTick() {
  if (!holdBow()) return false;
  const killed = run.shots && run.fightAt ? chat.find((c) => c.at >= run.fightAt && BAL_KILLED.test(c.text) && !PLAYER_LINE.test(c.text)) : null;
  if (killed) {
    log("BOSS", `dead: "${killed.text}" after ${run.shots} shots`);
    if (run.fightHp) fullSize = sizeOf(run.fightHp);
    return toClaim();
  }
  const tag = findTag();
  const cube = entity.byId(run.cubeId);
  if (cube && !couldBeBal(cube)) {
    log("BOSS", `locked cube ${cube.id} isn't Bal (hp ${cube.health}), back to waiting for him`);
    balCubeId = -1;
    Object.assign(run, { cubeId: -1, hp: null, hpAt: Date.now(), fightHp: 0, gone: 0, aim: null, shots: 0 });
    return enter("wait");
  }
  if (cube && cube.health > run.fightHp) run.fightHp = cube.health;
  // the death teleport onto his spawn block ends the fight at once, before the shrink steps confirm it
  if (cube && snapped(cube)) {
    run.drop = null;
    if (!run.shots) {
      log("BOSS", "killed before we shot, waiting for the respawn");
      run.hp = null;
      run.fightHp = 0;
      return enter("wait");
    }
    log("BOSS", `dead: cube ${run.cubeId} snapped onto his spawn block after ${run.shots} shots`);
    fullSize = sizeOf(run.fightHp);
    return toClaim();
  }
  // shrink steps are whole size^2 values; arrow damage leaves fractions like 565.09. one whole step down can also be
  // a hit from someone else while he's alive, so a death needs a second, lower step, or the same low size held for
  // DEATH_HOLD_MS; a rise or a fraction (he's taking damage, so alive) calls it off
  if (cube && cube.health !== null && run.drop) {
    const d = run.drop;
    if (cube.health > d.hp || !isSizeSquare(cube.health)) {
      log("BOSS", `hp ${d.hp} -> ${cube.health} after the drop: still alive, fighting on`);
      run.drop = null;
    } else if (cube.health < d.hp && Date.now() - d.at >= DEATH_STEP_MIN_MS) d.confirmed = `shrank again to ${cube.health}`;
    else if (Date.now() - d.at >= DEATH_HOLD_MS) d.confirmed = `held at ${cube.health} for ${(DEATH_HOLD_MS / 1000).toFixed(1)}s`;
  } else if (cube && cube.health !== null && cube.health < run.fightHp && isSizeSquare(cube.health) && hpIsSize(cube)) {
    run.drop = { hp: cube.health, from: run.fightHp, at: Date.now() };
    log("BOSS", `hp ${run.fightHp} -> ${cube.health}, a whole size down: checking it's a death before leaving him`);
  }
  if (cube && run.drop && run.drop.confirmed) {
    const d = run.drop;
    run.drop = null;
    log("BOSS", `death confirmed: ${d.confirmed}`);
    // the crystal only goes to players who hit him, so a death we never shot at means waiting for the respawn
    if (!run.shots) {
      log("BOSS", `shrinking (hp ${d.from} -> ${cube.health}) before we shot, waiting for the respawn`);
      run.downSteps = 1;
      readPhase(d.hp, cube.health, d.at);
      run.hp = null;
      run.fightHp = 0;
      return enter("wait");
    }
    log("BOSS", `dead: cube ${run.cubeId} shrinking (hp ${d.from} -> ${cube.health}) at ${fmt(cube)} after ${run.shots} shots`);
    fullSize = sizeOf(run.fightHp);
    return toClaim();
  }
  if (tag && cube && tag.y > cube.y) run.tagRise = tag.y - cube.y;
  if (tag || cube) run.gone = 0;
  else if (++run.gone >= GONE_TICKS) {
    if (!run.shots) return finish(false, "lost Bal before shooting him");
    log("BOSS", `nametag and cube ${run.cubeId} gone after ${run.shots} shots`);
    return toClaim();
  }
  if (!cube) {
    if (run.stepTicks % 20 === 0) log("FIGHT", `cube ${run.cubeId} not loaded, tag=${!!tag}, holding fire`);
    return;
  }
  if (run.stepTicks % 5 === 0 && shiftCheck(cube)) return false;
  probe(cube, tag);
  if (noHitCheck(cube)) return false;
  if (!run.shot || run.stepTicks % 2 === 0) run.shot = clearShot(cube);
  const p = run.shot.p || (run.visibleAim ? entity.visiblePointOn(cube.id) : null) || aimPoint(cube);
  aimAt(p);
  const err = lookError(p);
  const inLine = run.shot.p ? lookBlocker(Math.hypot(p.x - world.eyePos().x, p.y - world.eyePos().y, p.z - world.eyePos().z)) : null;
  const why = run.shot.why || (inLine ? `${inLine.name} in front of the aim` : null);
  run.lineBlocked = !!why;
  if (lineBlockedCheck(why, cube)) return false;
  if (run.stepTicks % 20 === 0) log("FIGHT", `${run.shots} holds, ${run.holding ? "holding" : "not holding"}, aim error ${err.toFixed(1)}${why ? `, ${why}` : ""}, tag=${!!tag} cube ${cube.id} at ${fmt(cube)} hp=${cube.health}`);
  return !why && err <= AIM_TOLERANCE;
}

// a shake that brings no growing cube: the governor hears the next shake is the one that spawns him
function checkDud(cube) {
  const shake = chat.filter((c) => SHAKE_LINE.test(c.text) && !PLAYER_LINE.test(c.text)).pop();
  if (!shake || shake.at <= run.dudShakeAt) return;
  const age = Date.now() - shake.at;
  if ((cube && cube.health > DORMANT_HP) || age > DUD_LOOK_MS) {
    run.dudShakeAt = shake.at;
    return;
  }
  if (age < DUD_SHAKE_MS) return;
  // particles at his spawn since the shake: he's coming, even with no cube in sight yet
  if (spawnParticles.some((q) => q.at >= shake.at && isSignature(q))) {
    if (!run.particleShakeSaid || run.particleShakeSaid !== shake.at) {
      run.particleShakeSaid = shake.at;
      log("WAIT", `no cube ${(age / 1000).toFixed(1)}s after "${shake.text}", but particles at his spawn since (${particleSummary(shake.at)}): not a dud, still watching`);
    }
    if (age < DUD_LOOK_MS) return;
  }
  run.dudShakeAt = shake.at;
  log("WAIT", `dud shake: ${(age / 1000).toFixed(1)}s after "${shake.text}" there's ${cube ? `only a dormant cube (hp ${cube.health})` : "no cube"} at his spawn; the next shake is the one that spawns him`);
  stats.signal({ bal: "dud", shakeAt: shake.at });
}

// finds and tracks his cube and reads his phase off each hp step; from the wait too, and on the way in (travel,
// loadout swap) as soon as his cube loads, so the governor hears he's dead or growing before we're even there
function setState(name, source) {
  const now = Date.now();
  if (balState.name === name) return;
  const age = (k) => (signAt[k] ? `${k} ${((now - signAt[k]) / 1000).toFixed(0)}s` : null);
  log("STATE", `${balState.name} -> ${name} (${source}) after ${balState.since ? ((now - balState.since) / 1000).toFixed(1) : "?"}s; last seen: ${["cube", "tag", "shake", "particles", "taunt"].map(age).filter(Boolean).join(", ") || "nothing"}`);
  balState = { name, source, since: now };
}

// on his spawn block or under his own tag; a lone flat cube roaming nearby isn't sure to be him
const trusted = (cube, tag) => (balSpawn && Math.hypot(cube.x - balSpawn.x, cube.z - balSpawn.z) <= SNAP_SPAWN_RADIUS) || (!!tag && Math.hypot(cube.x - tag.x, cube.z - tag.z) <= TAG_CUBE_RADIUS);

function readState(tag, cube) {
  const now = Date.now();
  const shake = chat.filter((c) => SHAKE_LINE.test(c.text) && !PLAYER_LINE.test(c.text)).pop();
  const taunt = chat.filter((c) => BAL_TAUNT.test(c.text)).pop();
  const seen = spawnParticles.filter(isSignature).pop();
  Object.assign(signAt, shake && { shake: shake.at }, taunt && { taunt: taunt.at }, seen && { particles: seen.at }, tag && { tag: now }, cube && { cube: now });
  if (cube) {
    if (run.snapAt && now - run.snapAt < SNAP_HOLD_MS) return setState("dead", "snapped onto his spawn");
    if (run.phase === "dead" && cube.health > DORMANT_HP) return setState("dead", "shrinking");
    if (cube.health <= DORMANT_HP) return setState("dormant", `hp ${cube.health}`);
    if (!hpIsSize(cube)) return setState(run.step === "fight" ? "up" : "size unknown", `flat hp ${cube.health}`);
    if (run.step === "fight" || sizeOf(cube.health) >= Math.min(START_SIZE, fullSize)) return setState("up", `hp ${cube.health}`);
    return setState(run.roseAt && now - run.roseAt < 5000 ? "growing" : "present", `hp ${cube.health}`);
  }
  const sign = tag ? "his tag" : [["particles", seen], ["shake", shake]].filter(([, q]) => q && now - q.at < DUD_LOOK_MS).map(([k]) => k)[0];
  setState(sign ? "signs, no cube" : "absent", sign || "nothing of him");
}

function trackBal() {
  const got = lockBal();
  attrChanged = false;
  readState(got.tag, got.cube);
  // the hole trips start over once he's really been seen, but not while one is still deciding
  if (got.cube && trusted(got.cube, got.tag) && run.step !== "outside" && (pit.trips || pit.endAt)) resetPit("his cube is up here");
  return got;
}

function lockBal() {
  // his tag only loads close up; once his cube is known it's tracked by id at any range
  const tag = findTag();
  let cube = balCubeId >= 0 ? entity.byId(balCubeId) : null;
  if (cube && !couldBeBal(cube)) {
    cube = null;
    balCubeId = -1;
    run.cubeId = -1;
  }
  let how = "remembered id";
  if (!cube && tag) { cube = findCube(tag); how = `under tag at ${fmt(tag)}`; }
  if (!cube) { cube = cubeBySize(); how = `by size near spawn ${fmt(balSpawn || { x: 0, y: 0, z: 0 })}`; }
  if (!cube) return { tag, cube: null };
  if (cube.id !== run.cubeId) {
    run.cubeId = cube.id;
    balCubeId = cube.id;
    log("BOSS", `locked cube ${cube.id} ${cube.type} at ${fmt(cube)} hp ${cube.health} (${how}) during ${run.step}`);
  }
  if (tag && tag.y > cube.y) run.tagRise = tag.y - cube.y;
  probe(cube, tag);
  snapped(cube);
  if (cube.health !== run.hp) {
    log("WAIT", `cube hp ${run.hp} -> ${cube.health} (max ${cube.maxHealth}), rise ${run.tagRise.toFixed(1)}`);
    const rising = run.hp != null && cube.health > run.hp;
    // growing again is a respawn: the snap is history
    if (rising) {
      run.snapAt = 0;
      run.roseAt = Date.now();
    }
    const onSpawn = !balSpawn || Math.hypot(cube.x - balSpawn.x, cube.z - balSpawn.z) <= SPAWN_RADIUS;
    // the first reading isn't a step, so its gap to the next one says nothing about his step time
    if (onSpawn && isSizeSquare(cube.health)) readPhase(run.hp, cube.health, run.hpStepped ? run.hpAt : 0);
    run.hpStepped = run.hp != null;
    run.hp = cube.health;
    run.hpAt = Date.now();
    // a growing bal has respawned: off the wait step so the governor doesn't leave him for dormant mid-grow
    if (rising && run.step === "wait") enter("grow");
    else if (!rising && run.step === "grow") enter("wait");
  }
  if (cube.health <= DORMANT_HP && (!balSpawn || !balSpawn.seen)) {
    if (balSpawn) log("BOSS", `seen dormant at ${fmt(cube)}, predicted spawn was ${fmt(balSpawn)}`);
    setSpawn({ x: cube.x, y: cube.y, z: cube.z, seen: true });
  }
  return { tag, cube };
}

const STEPS = {
  // shared nuc run travel (travel.js) onto the ledge
  travel() {
    if (!run.trip) {
      run.trip = createTravel({
        log,
        walk: run.stand,
        walkRange: ARRIVED - 0.4,
        landing: () => run.landing,
        landings: ledgeRow,
        distance: distToStand,
        arrived: () => distToStand() <= ARRIVED && player.onGround(),
      });
      run.trip.begin();
    }
    const res = run.trip.tick();
    if (run.stepTicks % 5 === 1) trackBal();
    if (res === "moving") {
      // on the roof a step from the stand with no route for it: the settle's keys (11-25 16:01: 2.2 off for 6s)
      const p = player.pos();
      const by = player.onGround() && Math.abs(p.y - run.stand.y) < 0.6 && roofIn(p) > -ROOF_LIP && standable(run.landing) && Math.hypot(p.x - run.stand.x, p.z - run.stand.z) <= BY_STAND;
      if (!by) run.byStandAt = 0;
      else if (!run.byStandAt) run.byStandAt = Date.now();
      if (!by || Date.now() - run.byStandAt < BY_STAND_MS) return;
      run.byStandAt = 0;
      run.trip.stop();
      run.trip = null;
      player.resetWASD();
      log("TRAVEL", `on the roof ${distToStand().toFixed(1)} from the stand at ${fmt(p)}: the rest on the keys`);
      const step = run.resumeStep;
      run.resumeStep = null;
      return settleThen(step || afterLedge());
    }
    run.byStandAt = 0;
    run.trip.stop();
    run.trip = null;
    if (res !== "arrived") {
      if (inPit() && (run.climbs || 0) < CLIMB_TRIES) return enter("climb");
      return finish(false, `couldn't reach the ledge: ${res}`);
    }
    log("TRAVEL", `on the ledge at ${fmt(player.pos())} after ${(elapsed() / 1000).toFixed(2)}s`);
    const back = run.resumeStep;
    run.resumeStep = null;
    settleThen(back || afterLedge());
  },

  settle() {
    const p = player.pos();
    const d = Math.hypot(p.x - run.stand.x, p.z - run.stand.z);
    const timedOut = elapsed() > SETTLE_MS;
    const moved = Math.hypot(player.motionX(), player.motionZ());
    const there = d <= SETTLE_DIST && player.onGround();
    // still sliding from the walk in: off the keys but sneaking, or the slide carries us over the edge
    if (there && moved > SETTLE_STILL && !timedOut) {
      player.resetWASD();
      player.setKey("sneak", true);
      return;
    }
    if (there || timedOut) {
      player.resetWASD();
      player.setKey("sneak", false);
      log("TRAVEL", `${timedOut ? "gave up settling" : "settled"} ${d.toFixed(2)} from the stand's middle at ${fmt(p)} in ${(elapsed() / 1000).toFixed(2)}s`);
      return enter(run.settleNext || afterLedge());
    }
    // sneaking can't walk off an edge
    player.setKeysTo(run.stand.x, run.stand.y, run.stand.z, true);
  },

  // one cast at a time at the rim, then back to travel (on the roof it walks to the stand, still below it plans again)
  climb() {
    if (!run.climb) {
      run.climbs = (run.climbs || 0) + 1;
      const targets = climbTargets();
      if (!targets.length) {
        log("CLIMB", `in the pit at ${fmt(player.pos())}: no roof block of the cage to aim at from here`);
        run.climbs = CLIMB_TRIES;
        return finish(false, "fell into the pit under the ledge and can't see the roof to warp back up");
      }
      const b = targets[Math.min(run.climbs - 1, targets.length - 1)];
      run.climb = { b, at: Date.now(), from: player.pos() };
      log("CLIMB", `in the pit at ${fmt(player.pos())}: warping onto the roof at ${b.x} ${b.y} ${b.z} (${targets.length} in sight, try ${run.climbs}/${CLIMB_TRIES})`);
    }
    const { b, at } = run.climb;
    let landed = false;
    try {
      landed = etherwarp.etherwarpTo(b.x, b.y, b.z);
    } catch (e) {
      log("CLIMB", `etherwarpTo threw (${e})`);
    }
    const p = player.pos();
    const up = p.y >= b.y + 0.9 && player.onGround();
    if (!landed && !up && !etherwarp.failed() && Date.now() - at < CLIMB_CAST_MS) return;
    etherwarp.stop();
    run.climb = null;
    log("CLIMB", up || landed ? `back on the roof at ${fmt(p)}` : `cast onto ${b.x} ${b.y} ${b.z} didn't land (at ${fmt(p)})`);
    enter("travel");
  },

  // lock onto the magma cube under his "Bal" tag and aim at it, holding fire while he's dormant, growing or shrinking
  wait() {
    if (run.cloak) run.cloak.wanted = false;
    if (!holdBow()) return;
    const c = run.cubeId >= 0 ? entity.byId(run.cubeId) : null;
    const hunting = yogTick(c);
    if (!hunting && (c || balSpawn)) waitLook(c);
    if (!run.ledgeAt) run.ledgeAt = Date.now();
    if (run.stepTicks % 5 !== 1 && !attrChanged) return;
    const { tag, cube } = trackBal();
    checkDud(cube);
    if (cube) {
      const roaming = balSpawn && Math.hypot(cube.x - balSpawn.x, cube.z - balSpawn.z) > SPAWN_RADIUS;
      const steady = Date.now() - run.hpAt >= GROWN_MS;
      // at his full size on the spawn block (grown, or already full when we got here): no need to wait out steady
      const full = sizeOf(cube.health) >= fullSize;
      const bigEnough = sizeOf(cube.health) >= Math.min(START_SIZE, fullSize);
      let dying = run.snapAt && Date.now() - run.snapAt < SNAP_HOLD_MS;
      if (diedAfterRestart(cube, dying)) return toClaim();
      const spot = run.step === "wait" && !run.outsideGaveUp && hpIsSize(cube) && cube.health < DORMANT_HP ? dormantSpot() : null;
      if (spot) return goOutside(cube, spot);
      if (!hpIsSize(cube)) {
        if (dying && tauntSince(run.snapAt)) {
          log("BOSS", `taunting after the snap onto his spawn: still up, not a death`);
          run.snapAt = 0;
          dying = false;
        }
        if (!run.flatHpLogged) {
          run.flatHpLogged = true;
          log("BOSS", `cube ${cube.id} hp ${cube.health}/${cube.maxHealth} isn't a size^2: going by roaming and his taunts instead of hp`);
        }
        const taunt = recentTaunt();
        if (!dying && (roaming || taunt)) {
          run.fightHp = cube.health;
          log("BOSS", `up: hp ${cube.health} (flat), ${roaming ? `roaming at ${fmt(cube)}` : "taunting in chat"}`);
          run.fightAt = Date.now();
          return enter("fight");
        }
        if (run.ldOwed) return owedLoadout("wait", "he's on his spawn, not moving");
        if (run.stepTicks % 100 === 1) log("WAIT", `Bal on his spawn at flat hp ${cube.health}${dying ? ", snapped onto his spawn (killed)" : ""}, no taunt in ${TAUNT_UP_MS / 1000}s: waiting for him to move`);
        return;
      }
      if (cube.health > DORMANT_HP && bigEnough && !dying && (roaming || steady || full)) {
        run.fightHp = cube.health;
        log("BOSS", `up: hp ${cube.health}, ${roaming ? `roaming at ${fmt(cube)}` : full ? `full size ${fullSize}` : `steady for ${((Date.now() - run.hpAt) / 1000).toFixed(1)}s`}`);
        Object.assign(run, { fightAt: Date.now(), ledgeAt: 0 });
        return enter("fight");
      }
      if (run.ldOwed) return owedLoadout("wait", cube.health <= DORMANT_HP ? "he's dormant" : dying ? "he was just killed" : `he's at hp ${cube.health}, not up yet`);
      if (run.stepTicks % 100 === 1 && cube.health <= DORMANT_HP) log("WAIT", `Bal dormant (hp ${cube.health}), waiting for him to spawn`);
      else if (run.stepTicks % 100 === 1) log("BOSS", `Bal at hp ${cube.health}${dying ? ", snapped onto his spawn (killed), waiting for the respawn" : bigEnough ? "" : `, under size ${START_SIZE}: not starting the fight`}`);
      return;
    }
    const down = pitReason(tag);
    if (down) return goPit(down);
    if (run.ldOwed && !tag && elapsed() >= NO_CUBE_LOADOUT_MS) return owedLoadout("wait", "no Bal yet");
    if (run.stepTicks % 100 === 1) {
      const cubes = Array.from(entity.near(BOSS_SEARCH)).filter((e) => MAGMA.test(e.type || ""));
      log("WAIT", `no Bal yet: tag=${!!tag}, spawn ${balSpawn ? fmt(balSpawn) : "unknown"}, magma cubes ${cubes.map((e) => `${e.id}@${fmt(e)} hp ${e.health}/${e.maxHealth}`).join(" ") || "none"}, ${balState.name}, ${cubeHistory()}, ${holePlayers().length} in the hole`);
    }
    // from the first wait: a trip out to the hole and back is still the same wait
    if (!run.waitSince) run.waitSince = run.stepAt;
    if (Date.now() - run.waitSince > WAIT_TIMEOUT_MS) {
      if (!topazNeeded()) return finish(false, "Bal's nametag never showed (Topaz already done)");
      if (!run.waitPastLogged) {
        run.waitPastLogged = true;
        log("WAIT", `past ${WAIT_TIMEOUT_MS / 1000}s with no Bal, still waiting: Topaz is still needed`);
      }
    }
  },

  grow() {
    STEPS.wait();
  },

  outside() {
    if (run.cloak) run.cloak.wanted = false;
    let bobbing = false;
    // a step short of the spot with no route for it: on the keys, once a spot (11-25 15:35)
    if (!run.outsideThereAt && run.trip && run.outKeyFor !== run.outside) {
      const me = player.pos(), to = { x: run.outside.x, y: me.y, z: run.outside.z };
      const by = player.onGround() && Math.abs(run.outside.y - me.y) < 0.6 && Math.hypot(to.x - me.x, to.z - me.z) <= stepOff.FAR && stepOff.lineOpen(me, to);
      if (!by) run.outByAt = 0;
      else if (!run.outByAt) run.outByAt = Date.now();
      else if (Date.now() - run.outByAt > BY_STAND_MS) {
        run.trip.stop();
        run.outKeyFor = run.outside;
        run.outStep = stepOff.createStepper();
        run.outStep.start(to);
        Object.assign(run, { trip: null, outByAt: 0, lastHp: player.health() });
        log("OUTSIDE", `a step short of the spot at ${fmt(me)}: the rest on the keys`);
      }
    }
    if (!run.outsideThereAt && !run.outStep) {
      if (!run.trip) {
        const spot = run.outside;
        run.trip = createTravel({
          log,
          walk: spot,
          walkRange: ARRIVED - 0.4,
          landing: () => spot.landing,
          landings: spot.hole ? () => holeRim(spot) : undefined,
          distance: () => Math.hypot(player.x() - spot.x, player.y() - spot.y, player.z() - spot.z),
          // it's only somewhere to wait: near it and out of Khazad-dûm will do (15:35: 4.2 off for 26.6s, then dropped)
          arrived: () => player.onGround() && (Math.hypot(player.x() - spot.x, player.y() - spot.y, player.z() - spot.z) <= ARRIVED || (!spot.hole && Math.hypot(player.x() - spot.x, player.z() - spot.z) <= OUTSIDE_NEAR && Math.abs(player.y() - spot.y) <= OUTSIDE_NEAR_DY && !inKhazad())),
        });
        run.trip.begin();
      }
      const res = run.trip.tick();
      if (res !== "moving") {
        run.trip.stop();
        run.trip = null;
        if (res !== "arrived") return backIn(`couldn't get there: ${res}`, true);
        run.outsideThereAt = Date.now();
        run.lastHp = player.health();
        player.resetWASD();
        log("OUTSIDE", `there after ${((Date.now() - run.outsideAt) / 1000).toFixed(1)}s at ${fmt(player.pos())}`);
      }
    }
    if (run.outStep) {
      const went = run.outStep.tick();
      if (went !== "moving") run.outStep = null;
      if (went === "there") run.outsideThereAt = Date.now();
      if (went === "stuck") Object.assign(run, { outsideThereAt: 0, trip: null });
    }
    if (run.outsideThereAt) {
      const defending = defendOutside();
      if (!run || run.step !== "outside") return;
      if (defending) bobStop();
      else if (!run.outStep && bobTick()) bobbing = true;
      else if ((run.outside.pit || run.outside.dormant) && run.outsideThereAt) holeLook();
    }
    if (run.outsideThereAt && !bobbing && !run.outStep && outsideCrowd()) return;
    if (run.stepTicks % 5 !== 1 && !attrChanged) return;
    const { tag, cube } = trackBal();
    if (cube) run.outsideSeenAt = Date.now();
    const sign = spawnSign(cube);
    if (run.outside.pit) {
      const done = pitSign(sign, tag, cube);
      if (done) return backIn(done, false);
      if (run.holeTrip.sign) return;
      if (Date.now() - run.outsideAt > PIT_TRIP_MAX_MS) return backIn(`no sign of him in ${PIT_TRIP_MAX_MS / 1000}s`, false);
    } else if (sign) return backIn(sign, false);
    if (!run.outside.pit && Date.now() - run.outsideAt > OUTSIDE_MAX_MS) {
      run.outsideGaveUp = true;
      return backIn(`no spawn in ${OUTSIDE_MAX_MS / 1000}s, waiting on the ledge from now on`, false);
    }
    if (!run.outsideThereAt || bobbing || run.outStep) return;
    if (run.outside.out) {
      if (!inKhazad()) {
        if (!run.outOfKhazadAt) {
          run.outOfKhazadAt = Date.now();
          run.goodY = player.y();
          run.goodSpot = { ...run.outside };
          run.triedBack = false;
          log("OUTSIDE", `out of Khazad-dûm at ${fmt(player.pos())}, waiting for a sign of him (sidebar: ${Array.from(skyblock.scoreboard()).map((l) => util.stripColor(String(l)).trim()).filter(Boolean).slice(0, 8).join(" | ")})`);
        }
        if (run.outside.dormant) {
          if (Date.now() - run.outsideSeenAt > OUTSIDE_BLIND_MS) dormantGone();
          return;
        }
        const t = run.holeTrip, stayed = Date.now() - run.outOfKhazadAt;
        if (stayed < t.stay) return;
        const still = holePlayers();
        if (still.length && stayed < PIT_STAY_MAX_MS) {
          t.stay = Math.min(PIT_STAY_MAX_MS, stayed + rand(PIT_LONGER_MS[0], PIT_LONGER_MS[1]));
          log("PIT", `${still.length} still down here after ${(stayed / 1000).toFixed(0)}s: staying to ${(t.stay / 1000).toFixed(0)}s`);
          return;
        }
        return backIn(`out of Khazad-dûm for ${(stayed / 1000).toFixed(1)}s with no sign of him, back to the ledge`, false);
      }
      if (Date.now() - run.outsideThereAt > OUTSIDE_CHECK_MS) {
        khazadSpots.push({ x: player.x(), y: player.y(), z: player.z() });
        // a spot beside the way out, not the way out itself: back to the one that worked, or its own, once each
        const own = run.outside.ref || null, back = run.goodSpot || (run.outside.moved && own ? { ...own, pit: run.outside.pit, dormant: run.outside.dormant, out: true, ref: own } : null);
        if (back && !run.triedBack) {
          run.triedBack = true;
          if (run.trip) run.trip.stop();
          log("OUTSIDE", `the sidebar says Khazad-dûm at ${fmt(player.pos())}, over to ${run.goodSpot ? "the spot that was out" : "the hole itself"} at ${fmt(back)}`);
          // back where it's known to work, nobody stood in us moves us again this trip
          Object.assign(run, { outside: back, outsideThereAt: 0, trip: null, holeStay: !!run.goodSpot });
          return;
        }
        if (run.outOfKhazadAt) return backIn("in Khazad-dûm again after a move", false);
        return backIn("the sidebar still says Khazad-dûm here", true);
      }
      return;
    }
    if (Date.now() - run.outsideSeenAt > OUTSIDE_BLIND_MS) return backIn("his cube doesn't load from here", true);
    if (!run.outside.pit && Date.now() - run.outsideThereAt > OUTSIDE_CHECK_MS && inKhazad()) return backIn("the sidebar still says Khazad-dûm here", true);
  },

  fight() {
    // our first arrow out first, then the loadout and the cloak
    if (firstShotIn()) {
      if (run.ldOwed) {
        if (!useReleased()) return;
        return owedLoadout("fight", run.firstArrowAt ? "after our first arrow" : "no arrow seen, after the first shot");
      }
      cloakWant();
    }
    const aimed = fightTick();
    if (run && run.step === "fight") keepToStand();
    // fightTick may have moved on (claim, wait) or ended the run: only hold while still fighting and on target
    hold(!!run && run.step === "fight" && aimed === true && Date.now() >= (run.holdAfter || 0) && !cloakDue());
  },

  // right click is up: leave the veil to expire and swap back before the claim (the swap rearranges the hotbar)
  disengage() {
    if (!useReleased()) return;
    // killed before the fight loadout went on: still in the return loadout
    if (!loadoutSwap() || run.ldOwed) return enter("claim");
    cloakOff();
    run.cloak = null;
    enter("returnLoadout");
  },

  // the new loadout's hotbar is different: find the bow and the cloak again
  fightLoadout() {
    if (run.stepTicks % 5 === 1) trackBal();
    // the governor swaps back to the return loadout if it sets us aside or moves on before the claim does it
    const fight = loadoutNo(fightLoadout), back = loadoutNo(returnLoadout);
    if (!run.ld) {
      stats.signal({ loadout: back });
      run.ldAt = Date.now();
    }
    if (run.unstick) {
      return loadoutStep(back, "fightLoadout", () => {
        run.unstick = false;
        run.unstuck = true;
      });
    }
    loadoutStep(fight, "wait", () => {
      loadoutLines.swaps++;
      if (run.unstuck || back === fight || chatSince(run.ldAt, LOADOUT_CONFIRM)) return fightOn();
      // polinex's skip finishes at once (18:18: 0.06s); a swap that took its time with no line, when no line has ever
      // reached us, is a real swap whose line we just don't get
      const took = Date.now() - run.ldAt;
      if (!loadoutLines.seen && took >= LOADOUT_SKIP_MS) {
        log("LOADOUT", `no hypixel loadout line seen after any of ${loadoutLines.swaps} swap(s) since the script loaded and this one took ${(took / 1000).toFixed(2)}s: keeping loadout ${fight}`);
        return fightOn();
      }
      run.ldConfirmFrom = Date.now();
      return "fightConfirm";
    });
  },

  // polinex skips a loadout it thinks is on: 18:18 and 18:21 "equipped loadout 12" in 0.06s with no chat line, then
  // the claim's swap got "Loadout 11 is already equipped!". hypixel's line can also come a moment after the swap
  // reports done, so it gets LOADOUT_CONFIRM_WAIT_MS; still nothing: through the return loadout to really put it on
  fightConfirm() {
    if (run.stepTicks % 5 === 1) trackBal();
    const fight = loadoutNo(fightLoadout), back = loadoutNo(returnLoadout);
    const line = chatSince(run.ldAt, LOADOUT_CONFIRM);
    if (line) {
      log("LOADOUT", `hypixel confirmed loadout ${fight} ${((line.at - run.ldConfirmFrom) / 1000).toFixed(2)}s after the swap reported done`);
      return enter(fightOn() || "wait");
    }
    if (Date.now() - run.ldConfirmFrom < LOADOUT_CONFIRM_WAIT_MS) return;
    log("LOADOUT", `no "You equipped Loadout ${fight}!" from hypixel ${LOADOUT_CONFIRM_WAIT_MS / 1000}s after the swap: polinex took it as already on, going through loadout ${back} to really put it on`);
    run.unstick = true;
    enter("fightLoadout");
  },

  returnLoadout() {
    loadoutStep(loadoutNo(returnLoadout), "claim", () => {
      stats.signal({ loadout: 0 });
    });
  },

  // face a roof barrier picked from where you stand and click it, up to CLAIM_CLICKS times until the claim line shows
  claim() {
    if (run.firstClickAt) {
      const got = chatSince(run.firstClickAt, CRYSTAL_CLAIMED) || chatSince(run.firstClickAt, CRYSTAL_ALREADY);
      if (got) return finish(true, `crystal claimed ("${got.text}") after ${run.claimClicks} click(s), in ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
      const denied = chatSince(run.firstClickAt, NOT_EARNED);
      if (denied) {
        if (!run.deniedAt) {
          run.deniedAt = Date.now();
          log("CLAIM", `"${denied.text}": clicking again every ${NOT_EARNED_RECLICK_MS / 1000}s for up to ${NOT_EARNED_RETRY_MS / 1000}s, the credit can land seconds after the kill`);
        }
        if (Date.now() - run.deniedAt < NOT_EARNED_RETRY_MS) {
          if (Date.now() - run.clickedAt >= NOT_EARNED_RECLICK_MS) Object.assign(run, { claimClicks: 0, firstClickAt: 0, clickedAt: 0, lookAt: 0 });
          return;
        }
        const reason = "kill not credited to us (\"haven't earned this Crystal\")";
        if (run.noRetry || !stats.canRecover(reason)) return finish(false, reason);
        log("CLAIM", `"${denied.text}" for ${NOT_EARNED_RETRY_MS / 1000}s: someone else did the damage, back to the fight loadout to wait for his next spawn`);
        stats.recover("claim", "fightLoadout", reason);
        say(`§e${reason}; waiting for Bal's next spawn (${stats.recoveries()}/${stats.max})`);
        Object.assign(run, RECOVER.claim.reset(), RECOVER.fight.reset());
        return enter("fightLoadout");
      }
      if (run.claimClicks >= CLAIM_CLICKS) {
        if (Date.now() - run.clickedAt <= CLAIM_WAIT_MS) return;
        // the tab list settles it: clicks with no reply aren't a claim (19:51, three clicks that missed, marked done)
        if (!topazNeeded()) return finish(true, `tab list says the Topaz is found (no claim line after ${run.claimClicks} clicks)`);
        if (!run.claimRounds || run.claimRounds < CLAIM_ROUNDS) {
          run.claimRounds = (run.claimRounds || 0) + 1;
          log("CLAIM", `no claim line after ${run.claimClicks} clicks and the tab list still needs the Topaz: another round (${run.claimRounds}/${CLAIM_ROUNDS})`);
          Object.assign(run, { claimClicks: 0, firstClickAt: 0, clickedAt: 0, lookAt: 0 });
          return;
        }
        return finish(false, `crystal never claimed: ${CLAIM_CLICKS * (CLAIM_ROUNDS + 1)} clicks, no claim line, Topaz still not found`);
      }
      if (Date.now() - run.clickedAt < CLAIM_RETRY_MS) return;
    }
    if (!run.lookAt) {
      // the cage is the topaz crystal's box: any barrier of it claims, so take the one needing the least turn
      const eye = world.eyePos();
      const pick = (!run.claimClicks && crystal.aimFrom(cageBox(), eye, { look: crystal.lookNow() })) || crystal.aimFrom(cageBox(), eye);
      if (pick) {
        run.claim = pick.cell;
        run.claimAim = pick.aim;
      } else {
        const c = run.claim;
        run.claimAim = { x: c.x + 0.5, y: c.y + 0.5, z: c.z + 0.5 };
      }
      const b = run.claim, a = run.claimAim;
      const dist = Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z);
      if (!pick) log("WARN", `no roof barrier in reach from ${fmt(player.pos())}, facing the edge's claim block ${b.x} ${b.y} ${b.z} (${dist.toFixed(2)} from the eye)`);
      else if (dist > CLICK_REACH) log("WARN", `claim block is ${dist.toFixed(2)} from the eye, past click reach`);
      rotation.generalRotateToVec(a.x, a.y, a.z);
      run.lookAt = Date.now();
      log("CLAIM", `facing ${b.x} ${b.y} ${b.z} ${world.blockAt(b.x, b.y, b.z)}, ${dist.toFixed(2)} from the eye${run.claimClicks ? ` (no reply to click ${run.claimClicks}, trying again)` : ""}`);
      return;
    }
    const b = run.claim;
    const block = player.mouseOverBlock();
    if (claimCrowd(block)) return;
    // only a click with the crosshair on the box gets a reply: every "on nothing" click went unanswered
    const settled = Date.now() - run.lookAt >= 100 && (rotation.generalIsDone() || Date.now() - run.lookAt >= CLAIM_LOOK_MS);
    const onIt = block && crystal.inBox(cageBox(), block.x, block.y, block.z) && world.blockAt(block.x, block.y, block.z) === "minecraft:barrier" && (settled || crystal.blockOut(block) <= crystal.CLICK_OUT);
    // the crosshair reaching any of the cage is enough, the turn needn't finish
    if (!onIt && (Date.now() - run.lookAt < 100 || (!rotation.generalIsDone() && Date.now() - run.lookAt < CLAIM_LOOK_MS))) return;
    if (onIt && !run.claimReadyAt) run.claimReadyAt = Date.now() + rand(0, 60);
    if (onIt && Date.now() < run.claimReadyAt) return;
    if (!onIt && Date.now() - run.lookAt < CLAIM_LOOK_MS) {
      if (Date.now() - (run.reaimAt || 0) > 250) {
        run.reaimAt = Date.now();
        rotation.generalRotateToVec(run.claimAim.x, run.claimAim.y, run.claimAim.z);
      }
      return;
    }
    if (!onIt) log("WARN", `crosshair never landed on the claim block in ${CLAIM_LOOK_MS / 1000}s (on ${block ? `${block.x} ${block.y} ${block.z}` : "nothing"}), clicking anyway`);
    if (!player.leftClick()) return;
    rotation.generalStopRotation();
    run.claimReadyAt = 0;
    run.claimClicks = (run.claimClicks || 0) + 1;
    run.clickedAt = Date.now();
    if (!run.firstClickAt) run.firstClickAt = run.clickedAt;
    // re-aim before the next click, in case the look drifted
    run.lookAt = 0;
    log("CLAIM", `left click #${run.claimClicks} on ${block ? `(${block.x},${block.y},${block.z}) ${world.blockAt(block.x, block.y, block.z)}` : "nothing"}, claim block ${b.x} ${b.y} ${b.z}`);
  },
};

function start() {
  if (run) return;
  if (skyblock.location() !== "CRYSTAL_HOLLOWS") return stopEarly("not in the Crystal Hollows");
  const live = findBal();
  if (!live) return stopEarly("Bal not detected yet, turn on Polinex's structure scanner for Bal and get near him");
  checkRestoredCage(live);
  if (!cage) {
    const found = balCageAnchor(live.x, live.y, live.z);
    if (!found.anchor) return stopEarly(`couldn't find Bal's barrier cage (${found.box}), get closer so it loads`);
    setCage(found.anchor);
  }
  if (!balSpawn) setSpawn({ x: cage.x + SPAWN_OFFSET.dx, y: cage.y + SPAWN_OFFSET.dy, z: cage.z + SPAWN_OFFSET.dz, seen: false });
  // his cube is tracked by id at any range once seen, so a roaming bal picks the edge before we're there
  const seen = balCubeId >= 0 ? entity.byId(balCubeId) : null;
  const offPick = randomOff();
  const spot = freeSpot(edgeToward(seen || balSpawn), offPick);
  const { stand, landing, claim } = spot;
  run = {
    bal: live, ...spot, trip: null, cubeId: -1, tagRise: TAG_RISE_DEFAULT, hp: null, hpAt: Date.now(), fightHp: 0, step: null, stepAt: 0, stepTicks: 0, startedAt: Date.now(),
    gone: 0, aim: null, shots: 0, holding: false, releasedAt: 0, holdAfter: 0, lookAt: 0, clickedAt: 0, firstClickAt: 0, claimClicks: 0,
    petTags: [], dudShakeAt: 0,
  };
  if (Date.now() - lastShot.at <= SHOT_CARRY_MS) {
    Object.assign(run, { shots: lastShot.shots, carried: lastShot });
    log("SHOOT", `${run.shots} hold(s) from the run before, ${((Date.now() - lastShot.at) / 1000).toFixed(1)}s ago: a death now still counts as ours`);
  }
  run.cloak = cloakSetup();
  // a run restarted mid spawn swapped three times with it on already, 9s of a grown bal (11-23 20:23)
  run.ldOwed = loadoutSwap() && wearing !== loadoutNo(fightLoadout);
  if (loadoutSwap() && !run.ldOwed) {
    log("LOADOUT", `fight loadout ${wearing} is on already`);
    stats.signal({ loadout: loadoutNo(returnLoadout) });
  }
  stats.begin();
  const bounds = live && live.bounds ? Array.from(live.bounds).join(",") : "null";
  log("SETUP", `cage anchor ${cage.x} ${cage.y} ${cage.z}, Bal detection ${live.x} ${live.y} ${live.z} bounds=${bounds}, stand ${spot.edge.name} edge off ${spot.off}${spot.off !== offPick ? ` (off ${offPick} has a player on it)` : ""}${seen ? ` (Bal at ${fmt(seen)})` : ""} ${fmt(stand)}, `
    + `landing ${landing.x} ${landing.y} ${landing.z} ${world.blockAt(landing.x, landing.y, landing.z)}, claim ${claim.x} ${claim.y} ${claim.z} ${world.blockAt(claim.x, claim.y, claim.z)}`);
  if (distToStand() <= ARRIVED) settleThen(afterLedge());
  else enter("travel");
}

function stopEarly(reason) {
  script.chat(`§cBal: §c${reason}`);
  script.log(`[BAL] stopped before starting: ${reason}`);
  stats.begin();
  stats.end(false, reason);
  if (mod.enabled()) mod.toggle(false);
}

on("worldLoad", () => {
  lastShot = { at: 0, shots: 0, fightHp: 0 };
  firstBal = null;
  lastBal = null;
  setCage(null);
  lastCageMiss = null;
  setSpawn(null);
  balCubeId = -1;
  outsideSpot = null;
  hole = null;
  dig = [];
  digSaid = false;
  badHoles.clear();
  bobDeep.clear();
  khazadSpots.length = 0;
  notBal.clear();
  resetPit("new lobby");
  balState = { name: "absent", source: "new lobby", since: 0 };
  for (const k of Object.keys(signAt)) delete signAt[k];
  cubesSent.clear();
  cubePackets.length = heardNear.length = bossEvents.length = 0;
  lastCubePacket = null;
  if (run) {
    run.noRetry = true;
    finish(false, "world changed");
  }
});

on("render2d", () => stats.draw());

on("render3d", () => {
  for (const b of dig) {
    esp.blockFill(b.x, b.y, b.z, DIG_FILL);
    esp.blockOutline(b.x, b.y, b.z, DIG_OUTLINE);
  }
});

on("tick", () => {
  if (++tickNo % 20 === 0) {
    watchBal();
    watchHole();
  }
  readPackets();
  if (!run) return;
  run.stepTicks++;
  if (player.health() < MIN_HEALTH) return finish(false, `health down to ${player.health().toFixed(1)}`);
  // the swap drives its own menu and moves nothing meanwhile
  if (run.ld && menuUp()) return STEPS[run.step]();
  if (menuHold()) return;
  if (!run) return;
  if (checkLedge()) return;
  if (!run) return;
  if (run.side && run.step !== "travel") {
    if (!["wait", "grow", "fight", "claim"].includes(run.step)) run.side = null;
    else sideTick();
    if (!run) return;
  }
  if (!run.side && crowdCheck()) return;
  cloakTick();
  if (!run) return;
  if (run.step === "fight") fightSample();
  if (run.step === "travel" && run.stepTicks % 2 === 0) noteOutside();
  STEPS[run.step]();
});
