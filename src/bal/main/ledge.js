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
