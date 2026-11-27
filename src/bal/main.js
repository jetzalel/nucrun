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

// #include main/senses.js
// #include main/ledge.js
// #include main/hole.js
// #include main/stand.js
// #include main/aim.js
// #include main/fight.js
// #include main/steps.js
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
