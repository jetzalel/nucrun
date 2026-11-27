// robot -> hand in the Precursor Apparatus -> walk into reach of the crystal's barrier box -> aim at a barrier -> claim
const createTravel = require("./travel");
// the module's own walks and planner warps, planned off the game thread (see walker.js)
const walker = require("./walker");
const crystal = require("./crystal");
const createRunStats = require("./runstat");
const { createLocate } = require("./locate");
const { createItemGrab } = require("./grab");
// polinex's structure scanner name for the city (feature list: "Precursor City")
const STRUCTURE = /precursor/i;
const ROBOT_NAME = /professor robot/i;
const ROBOT_SEARCH = 96;
const SAME_ROBOT_DIST_SQ = 16;
const APPARATUS_MATCH = /precursor[ _]apparatus/i;
// mado's nucleus utilities only trusts this line for the hand-in; his other lines follow it seconds apart
const APPARATUS_TAKEN = /professor robot.*(not one of the compon(?!ents)|this will work just fine|opened its storage compartment)/i;
const PART_TAKEN = /professor robot.*thank(s| you) for bringing/i;
// apparatus already handed in this lobby: "[NPC] Professor Robot: You've already completed the task! Go claim your
// crystal!" (chat mods may append "(x3)"); counts as taken, and is the only way through without an apparatus
const ALREADY_DONE = /professor robot.*(already completed the task|go claim your crystal)/i;
// crystal claimed but not placed: he refuses the apparatus with "You haven't placed the Sapphire Crystal yet!" / "Go to the Crystal Nucleus to place it!"
const CRYSTAL_UNPLACED = /professor robot.*(haven.t placed the|go to the crystal nucleus)/i;
// 11-18 player log 16:26: ~110s after his last hand-in, with the tab list saying Sapphire missing, the robot answered
// these to 9 clicks; nothing is taken until he's ready again, so the run stops at the first one
const ROBOT_NOT_READY = /professor robot.*(already placed the sapphire|come back when you need to collect it)/i;
const ROBOT_REACH = 2.8;
// in reach means near his height too: flat distance alone counted the roof 9 over his spot as there (11-18 player
// log 16:12, 38 aims that never landed on him); hand-ins from 3 over have worked
const ROBOT_REACH_Y = 4;
const RETRAVELS = 2;
const APPROACH_TIMEOUT_MS = 8000;
// the robot's block is taken by his hitbox, so the planner aims for a free floor block within this of him
const STAND_SEARCH = 2;
const NEAR_MISS = 6;
const GIVE_TRIES = 3;
const GIVE_CONFIRM_MS = 1500;
const CROSSHAIR_WAIT_MS = 600;
const AFTER_GIVE_MS = [150, 300];

const COAST_MIN_SPEED = 0.02;
const COAST_RELEASE_WINDOW = 0.3;
const SETTLED_SPEED = 0.01;
const STALL_MOVE = 0.01;
const CRYSTAL_ARRIVAL = 0.3;
// nav can park beside the spot without ever reporting finished (stood 13s at 0.41 once)
const CRYSTAL_NAV_PARKED = 0.6;
// a box that hasn't loaded when the walk starts gets this long before the run gives up on it
const BOX_WAIT_MS = 3000;
// right after the hand-in the robot "opens the giant's storage compartment", and once (11-22 17:12, afk) the box read no
// barriers from the hand-in on, through three tries and a second run: wait this long for them to come back first
const BOX_WAIT_AFTER_GIVE_MS = 20000;
const BOX_READ_LOG_MS = 5000;
const CRYSTAL_STALL_TICKS = 10;
const CRYSTAL_DIRECT_TIMEOUT_MS = 6000;
const CRYSTAL_NAV_TIMEOUT_MS = 15000;
// past this, or with no straight line, nav does the whole walk instead of W
const DIRECT_WALK_MAX = 25;
// pitch held while walking at the box; the claim aim is picked on arrival
const WALK_PITCH = [-12, -4];
const CLAIM_CLICKS = 5;
// the robot talks for a few seconds after the hand-in, so an early refusal gets retried
const CLAIM_PATIENCE_MS = 6000;
const CRYSTAL_REFUSED = /haven'?t earned this crystal/i;
const CRYSTAL_CLAIMED = /crystal found/i;
const MIN_HEALTH = 10;

const rand = (a, b) => a + Math.random() * (b - a);
const skewed = (a, b) => a + (b - a) * [Math.random(), Math.random(), Math.random(), Math.random()].sort((x, y) => x - y)[1];
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function floorAlong(a, b) {
  const steps = Math.ceil(flatDist(a, b) * 2);
  const y = Math.floor(a.y) - 1;
  for (let i = 1; i <= steps; i++) {
    const x = a.x + (b.x - a.x) * i / steps, z = a.z + (b.z - a.z) * i / steps;
    if (!world.isSolid({ x, y, z }) && !world.isSolid({ x, y: y - 1, z })) return false;
  }
  return true;
}
// player.yaw() comes back unwound (-190 for 170)
const normYaw = (a) => ((a % 360) + 360) % 360;
const yawDelta = (to, from) => ((to - from) % 360 + 540) % 360 - 180;
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

// see walk() / walkFailed()
const WALK_SETTLE_MS = 250;
const WALK_RETRIES = 1;

// opts.grab: { item, on(), amount(), slot() }, the Precursor Grabber settings
// the crystal's own tab entry ("Amber: ✖ Not Found" / "✖ Not Placed" / "Placed"); the words decide, "Not Placed"
// has a ✖ too. true while it's still not found (or the tab list doesn't show it)
function crystalStillNeeded(name) {
  const lines = Array.from(skyblock.tablist() || []).map(String);
  const i = lines.findIndex((l) => new RegExp(`^\\s*${name}\\s*:`, "i").test(l));
  if (i < 0) return true;
  const text = /:\s*\S/.test(lines[i]) ? lines[i] : `${lines[i]} ${lines[i + 1] || ""}`;
  if (/not placed/i.test(text)) return false;
  if (/not found/i.test(text)) return true;
  if (/placed|found/i.test(text)) return false;
  return !/✔|✓/.test(text);
}

module.exports = function createRunner(tracer, getOrigin, getCrystal, onEnd, opts = {}) {
  // the last hand-in this script saw, across runs (a retry from the governor comes back to an already handed in robot)
  let lastGiveAt = 0;
  const stats = createRunStats({ tag: "[PCR]", title: "Precursor" });
  let run = null;
  // started before Professor Robot was logged: travelling to the structure scanner's Precursor City until he is
  let locating = null;
  // the item grabber at the nucleus, before the run (or its locating trip) starts
  let grabbing = null;

  function say(msg) {
    script.chat(`§bPrecursor: §f${msg}`);
    tracer.log("RUN", msg);
  }

  // walker.failed() can still hold the previous walk's result for a tick or two after a new walkTo (precursor stopped
  // 0.4s into a slab walk that worked fine the next run), and a real miss often works on a second ask: a failure only
  // counts once the walk has settled, and the same walk is asked for again once before the run gives up
  function walk(target, options) {
    run.walk = { target, options, at: Date.now(), retries: 0 };
    return walker.walkTo(target, options);
  }

  const walkSettled = () => !run.walk || Date.now() - run.walk.at >= WALK_SETTLE_MS;
  // walker.finished() has the same stale tick or two as failed()
  const walkDone = () => !!run.walk && walkSettled() && walker.finished();

  function walkFailed() {
    const w = run && run.walk;
    if (!w || Date.now() - w.at < WALK_SETTLE_MS || !walker.failed()) return false;
    if (w.retries >= WALK_RETRIES) return true;
    w.retries++;
    w.at = Date.now();
    walker.stop();
    const ok = walker.walkTo(w.target, w.options);
    tracer.log("WARN", `nav failed toward ${fmt(w.target)} from ${fmt(player.pos())}, asking again (retry ${w.retries}) started=${ok}`);
    return !ok;
  }

  // a failed step goes back to an earlier one (RECOVER) instead of ending the run, within runstat.js's budget;
  // stops the player or the game caused, and missing items, never retry
  const RECOVER = {
    travel: { to: "travel", reset: () => ({ approachWalk: false }) },
    approach: { to: "travel", reset: () => ({ approachWalk: false, walk: null }) },
    give: { to: "approach", reset: () => ({ approachWalk: false, tries: 0, clickedAt: 0, aimedAt: 0, walk: null }) },
    toCrystal: { to: "toCrystal", reset: () => ({ crystalMode: null, claimLookAt: 0, walk: null, claimSpot: null }) },
    // no barrier in reach where it stopped: plan again from there
    claim: { to: "toCrystal", reset: () => ({ crystalMode: null, claimLookAt: 0, walk: null, claimSpot: null }) },
  };

  function recover(reason) {
    const r = RECOVER[run.step];
    if (!r || run.noRetry || !stats.canRecover(reason)) return false;
    const from = run.step;
    stats.recover(from, r.to, reason);
    say(`§e${reason}; retrying from ${r.to} (${stats.recoveries()}/${stats.max})`);
    if (run.trip) run.trip.stop();
    run.trip = null;
    walker.stop();
    walker.ether.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
    Object.assign(run, r.reset());
    enter(r.to);
    return true;
  }

  function finish(ok, reason) {
    if (!run) return;
    if (!ok && recover(reason)) return;
    if (run.trip) run.trip.stop();
    walker.stop();
    walker.ether.stop();
    rotation.generalStopRotation();
    player.resetWASD();
    player.setKey("sprint", false);
    say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
    tracer.stop(reason);
    stats.end(ok, reason);
    run = null;
    onEnd(ok);
  }

  function finishEarly(reason) {
    script.chat(`§bPrecursor: §c${reason}`);
    tracer.stop(reason);
    if (!stats.active()) stats.begin();
    stats.end(false, reason);
    onEnd(false);
  }

  function enter(step) {
    stats.step(step);
    run.step = step;
    run.stepAt = Date.now();
    run.stepTicks = 0;
    run.stall = 0;
    run.lastPos = player.pos();
    say(`step ${step}`);
  }

  const elapsed = () => Date.now() - run.stepAt;

  // the etherwarp follower aims on its own; a leftover general or nav rotation fights it and no warp ever fires
  function releaseControls() {
    walker.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
  }

  function findRobot(origin) {
    let best = null;
    for (const e of entity.near(ROBOT_SEARCH)) {
      if (e.player || !ROBOT_NAME.test(util.stripColor(e.name || ""))) continue;
      if ((e.x - (origin.x + 0.5)) ** 2 + (e.z - (origin.z + 0.5)) ** 2 >= SAME_ROBOT_DIST_SQ) continue;
      if (!best || e.y < best.y) best = e;
    }
    return best;
  }

  function findApparatus() {
    const found = [];
    for (let slot = 0; slot < 36; slot++) {
      const it = player.itemInfo(slot);
      if (it && (APPARATUS_MATCH.test(util.stripColor(it.name || "")) || APPARATUS_MATCH.test(it.id || ""))) found.push(slot);
    }
    return { hotbar: found.find((s) => s < 9) ?? -1, anywhere: found.length };
  }

  function spotRobot() {
    if (run.robot) return;
    const r = findRobot(run.origin);
    if (!r) return;
    run.robot = r;
    tracer.log("ROBOT", `spotted ${r.id} at ${fmt(r)} from ${fmt(player.pos())}`);
  }

  function distToRobot() {
    return Math.hypot(player.x() - (run.origin.x + 0.5), player.z() - (run.origin.z + 0.5));
  }
  const levelWithRobot = () => Math.abs(player.y() - run.origin.y) < ROBOT_REACH_Y;
  const inReach = () => distToRobot() <= ROBOT_REACH && levelWithRobot();

  // a floor block next to him with room to stand, on the side you're coming from; his own block if none is loaded
  function pickTravelTarget(origin) {
    const air = (x, y, z) => !world.isSolid({ x, y, z });
    const p = player.pos();
    let best = null;
    for (let dx = -STAND_SEARCH; dx <= STAND_SEARCH; dx++) {
      for (let dz = -STAND_SEARCH; dz <= STAND_SEARCH; dz++) {
        if (dx === 0 && dz === 0) continue;
        for (const dy of [-1, -2, 0]) {
          const x = origin.x + dx, y = origin.y + dy, z = origin.z + dz;
          if (!world.isSolid({ x, y, z }) || !air(x, y + 1, z) || !air(x, y + 2, z)) continue;
          const cost = Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) + Math.hypot(dx, dz) * 4 + (dy === -1 ? 0 : 3);
          if (!best || cost < best.cost) best = { x, y, z, cost };
          break;
        }
      }
    }
    if (best) return { x: best.x, y: best.y, z: best.z, fallback: false, unloaded: false };
    const unloaded = [0, -1, -2].every((dy) => /void_air/.test(world.blockAt(origin.x, origin.y + dy, origin.z)));
    return { x: origin.x, y: origin.y - 1, z: origin.z, fallback: true, unloaded };
  }

  // his body is often unnamed under a hologram nameplate, so anything just around his feet counts
  function crosshairOnRobot() {
    const e = entity.mouseOver();
    if (!e) return false;
    if (e.id === run.robot.id || ROBOT_NAME.test(util.stripColor(e.name || ""))) return true;
    return Math.hypot(e.x - (run.origin.x + 0.5), e.z - (run.origin.z + 0.5)) < 1.5;
  }

  // the crystal's box and the cheapest spot in reach of it from here; null while the box isn't loaded
  // what the box's spot reads when its barriers aren't there (11-22: a loaded box read none, nothing said what was in it)
  function logBoxRead() {
    const res = getCrystal();
    const b = res.box || run.knownBox;
    if (!b) return void tracer.log("CRYSTAL", `no box to read yet (${res.why})`);
    const counts = {};
    for (let x = b.min.x; x <= b.max.x; x += 5) for (let y = b.min.y; y <= b.max.y; y += 6) for (let z = b.min.z; z <= b.max.z; z += 5) {
      const id = String(world.blockAt(x, y, z) || "?").replace("minecraft:", "");
      counts[id] = (counts[id] || 0) + 1;
    }
    const mid = String(world.blockAt(Math.floor(b.centre.x), Math.floor(b.centre.y), Math.floor(b.centre.z)) || "?").replace("minecraft:", "");
    tracer.log("CRYSTAL", `the box at ${b.min.x} ${b.min.y} ${b.min.z} reads ${Object.entries(counts).map(([k, n]) => `${k} x${n}`).join(", ")} (centre ${mid}), ${flatDist(player.pos(), b.centre).toFixed(0)} away, ${run.gaveAt ? `${((Date.now() - run.gaveAt) / 1000).toFixed(1)}s after the hand-in` : "no hand-in this run"} (${res.why})`);
  }

  function planClaim() {
    const res = getCrystal();
    if (res.box && res.box.from === "barriers") run.knownBox = res.box;
    if (!res.box || res.box.from !== "barriers") return { why: res.why };
    // walk prices off the game thread (sync ones waited behind background searches, 11-02)
    if (!run.claimPlan) run.claimPlan = crystal.planSpotsLater(res.box, { from: player.pos() }, { owner: run, log: tracer.log });
    if (!run.claimPlan.done) return { why: "pricing the claim spots", pricing: true };
    const plan = run.claimPlan.plan;
    run.claimPlan = null;
    const best = plan.spots[0];
    if (!best) return { why: `no floor in reach of the ${crystal.describeBox(res.box)}` };
    tracer.log("CRYSTAL", `${crystal.describeBox(res.box)} (${res.why}), crystal ${crystal.shown(res.box) ? "showing" : "hidden"}, ${plan.spots.length} spots in ${plan.ms}ms, best ${crystal.describeSpot(best)}`);
    return { box: res.box, spot: best };
  }

  function trackStall() {
    const p = player.pos();
    run.stall = flatDist(p, run.lastPos) < STALL_MOVE ? run.stall + 1 : 0;
    run.lastPos = p;
    return run.stall;
  }

  function yawTo(t) {
    const p = player.pos();
    return normYaw(Math.atan2(-(t.x - p.x), t.z - p.z) * 180 / Math.PI);
  }

  // turns toward the planned barrier while coasting in, so the claim aim has little left to do
  function startClaimLook(why) {
    if (run.claimLookAt) return;
    run.claimLookAt = Date.now();
    const near = run.box && !run.claimSpot.jump ? crystal.aimFrom(run.box, world.eyePos(), { look: crystal.lookNow() }) : null;
    const a = near ? near.aim : run.claimSpot.aim.aim;
    rotation.generalRotateToVec(a.x, a.y, a.z);
    tracer.log("ROTATE", `toward the box (${why})`);
  }

  // in reach already (standing, or by jump when the spot itself is a jump one): no need to park on the exact spot
  function inReachHere() {
    if (!player.onGround() || run.stepTicks % 2) return false;
    const r = crystal.reachNow(run.box, { reach: crystal.STOP_REACH, coasting: true });
    return !!r && (!r.jump || run.claimSpot.jump);
  }

  // releases W on the tick whose predicted coasting stop lands closest to the target; true once released
  function coastRelease(target) {
    const stop = player.predictStop();
    if (!stop) return false;
    const p = player.pos();
    const mx = player.motionX(), mz = player.motionZ(), speed = Math.hypot(mx, mz);
    if (speed <= COAST_MIN_SPEED) return false;
    const stepX = player.x() - player.prevX(), stepZ = player.z() - player.prevZ();
    const stopDist = flatDist(stop, target);
    const nextDist = flatDist({ x: stop.x + stepX, z: stop.z + stepZ }, target);
    if (stopDist >= COAST_RELEASE_WINDOW || nextDist < stopDist) return false;
    tracer.log("WALK", `releasing early at ${fmt(p)} speed=${speed.toFixed(3)}, coasting to (${stop.x.toFixed(3)}, ${stop.z.toFixed(3)})`);
    walker.stop();
    player.resetWASD();
    player.setKey("sprint", false);
    return true;
  }

  function startCrystalNav(why) {
    player.resetWASD();
    const t = run.stand;
    const endLook = run.claimSpot.aim.aim;
    const started = walk({ x: t.x, y: t.y, z: t.z }, { arrivalRange: CRYSTAL_ARRIVAL, endLook });
    tracer.log("CRYSTAL", `nav.walkTo (${why}) ${fmt(t)} started=${started}`);
    if (!started) return finish(false, "no path to the crystal's claim spot");
    run.crystalMode = "nav";
    run.crystalNavAt = Date.now();
    run.stall = 0;
    run.lastPos = player.pos();
  }

  const STEPS = {
    // shared nuc run travel (travel.js) to a floor block beside him; the landing gets re-picked while his area loads
    travel() {
      if (run.stepTicks % 5 === 1) spotRobot();
      if (!run.trip) {
        const o = run.origin;
        const feet = { x: o.x + 0.5, y: o.y, z: o.z + 0.5 };
        run.trip = createTravel({
          log: tracer.log,
          walk: feet,
          walkRange: ROBOT_REACH - 0.5,
          landing: () => run.travelTarget,
          // with height, so standing on the roof over him isn't "0.5 blocks away"
          distance: () => Math.hypot(distToRobot(), player.y() - o.y),
          // a hop that lands short makes the planner recalculate a whole last hop, so walking in from close counts too
          arrived: () => player.onGround() && (inReach()
            || (distToRobot() <= NEAR_MISS && Math.abs(player.y() - o.y) < 2 && world.canWalkBetween(player.pos(), feet))),
        });
        run.trip.begin();
      }
      if (run.stepTicks % 20 === 0 && (run.travelTarget.unloaded || run.travelTarget.fallback)) run.travelTarget = pickTravelTarget(run.origin);
      const res = run.trip.tick();
      if (res === "moving") return;
      run.trip.stop();
      run.trip = null;
      if (res !== "arrived") return finish(false, `couldn't get to the robot: ${res}`);
      tracer.log("TRAVEL", `${distToRobot().toFixed(1)} blocks from the robot at ${fmt(player.pos())} after ${(elapsed() / 1000).toFixed(2)}s`);
      enter("approach");
    },

    // last couple of blocks, and the wait for his entity if it only loads once you're close
    approach() {
      if (run.stepTicks % 5 === 1) spotRobot();
      const d = distToRobot();
      if (inReach() && run.robot) {
        walker.stop();
        player.resetWASD();
        return enter("give");
      }
      // over or under his spot (the roof by the hand-in): a short walk can't fix that, travel again
      if (!levelWithRobot() && player.onGround() && !run.approachWalk) {
        if (run.retravels >= RETRAVELS) return finish(false, `${Math.abs(player.y() - run.origin.y).toFixed(1)} blocks below/above Professor Robot and travel can't get level with him`);
        run.retravels++;
        tracer.log("ROBOT", `${d.toFixed(1)} out but ${(player.y() - run.origin.y).toFixed(1)} off his height, travelling again (#${run.retravels})`);
        return enter("travel");
      }
      if (!inReach() && !run.approachWalk) {
        run.approachWalk = true;
        const target = { x: run.origin.x + 0.5, y: run.origin.y, z: run.origin.z + 0.5 };
        const started = walk(target, { arrivalRange: ROBOT_REACH - 0.5, endLook: { x: target.x, y: run.origin.y + 1.5, z: target.z } });
        tracer.log("ROBOT", `${d.toFixed(1)} blocks out after travel, walking in started=${started}`);
        if (!started) return finish(false, "no path to Professor Robot");
      }
      if (walkFailed()) return finish(false, `path to the robot failed, ${d.toFixed(1)} blocks away`);
      if (run.approachWalk && walkDone() && !inReach()) {
        if (run.retravels >= RETRAVELS) return finish(false, `walk ended ${d.toFixed(1)} blocks from Professor Robot`);
        run.retravels++;
        run.approachWalk = false;
        tracer.log("ROBOT", `walk ended ${d.toFixed(1)} out, ${(player.y() - run.origin.y).toFixed(1)} off his height, travelling again (#${run.retravels})`);
        return enter("travel");
      }
      if (elapsed() > APPROACH_TIMEOUT_MS) finish(false, run.robot ? `never reached the robot (${d.toFixed(1)} blocks away)` : "at his logged spot but Professor Robot isn't there");
    },

    // hold the apparatus if it's in the hotbar, face him, left click (user). entity.interact is a right click, so a
    // crosshair that won't land on him re-aims instead
    give() {
      if (run.clickedAt) {
        const taken = tracer.chatSince(run.clickedAt, APPARATUS_TAKEN);
        if (taken) {
          tracer.log("GIVE", `accepted: "${taken.text}"`);
          lastGiveAt = run.gaveAt = Date.now();
          run.walkAt = Date.now() + skewed(AFTER_GIVE_MS[0], AFTER_GIVE_MS[1]);
          return enter("toCrystal");
        }
        const done = tracer.chatSince(run.clickedAt, ALREADY_DONE);
        if (done) {
          tracer.log("GIVE", `already handed in, skipping the apparatus: "${done.text}"`);
          // handed in by the run before this one: its wait for the barriers carries on from then
          if (lastGiveAt && Date.now() - lastGiveAt < BOX_WAIT_AFTER_GIVE_MS) run.gaveAt = lastGiveAt;
          run.walkAt = Date.now() + skewed(AFTER_GIVE_MS[0], AFTER_GIVE_MS[1]);
          return enter("toCrystal");
        }
        const unplaced = tracer.chatSince(run.clickedAt, CRYSTAL_UNPLACED);
        if (unplaced) return finish(true, `crystal already claimed, waiting to be placed: "${unplaced.text}"`);
        const notReady = tracer.chatSince(run.clickedAt, ROBOT_NOT_READY);
        if (notReady) return finish(false, `Professor Robot isn't taking an apparatus yet ("${notReady.text}"), leaving precursor for later`);
        const part = tracer.chatSince(run.clickedAt, PART_TAKEN);
        if (part && !run.partLogged) {
          run.partLogged = true;
          tracer.log("WARN", `robot took a part, not the apparatus: "${part.text}"`);
        }
        if (Date.now() - run.clickedAt < GIVE_CONFIRM_MS) return;
        // only meaningful if we had one to give
        if (run.hadApparatus && findApparatus().anywhere === 0) {
          tracer.log("GIVE", "apparatus left the inventory with no hand-in line, taking it as given");
          return enter("toCrystal");
        }
      }
      // no apparatus: one click to see whether it was already handed in, nothing to give after that
      if (!run.hadApparatus && run.tries >= 1) return finish(false, "no Precursor Apparatus and Professor Robot didn't say the task is already done");
      if (run.tries >= GIVE_TRIES) return finish(false, `Professor Robot never took the apparatus after ${run.tries} tries`);
      // the item's slot is read again before each click (11-22 18:00: the grab moved the apparatus into slot 8 as the run
      // started, the run kept the slot it read first and clicked the robot 9 times holding a Divan Fragment)
      if (run.hadApparatus) {
        const app = findApparatus();
        if (app.hotbar !== run.apparatusSlot) {
          tracer.log("GIVE", `the apparatus is in hotbar ${app.hotbar} now, not ${run.apparatusSlot}`);
          run.apparatusSlot = app.hotbar;
        }
        if (app.hotbar < 0) return finish(false, app.anywhere ? "the Precursor Apparatus isn't in the hotbar" : "no Precursor Apparatus left to give");
      }
      if (run.apparatusSlot >= 0 && player.heldItemSlot() !== run.apparatusSlot) {
        player.setHeldItemSlot(run.apparatusSlot);
        return;
      }
      if (run.hadApparatus && !APPARATUS_MATCH.test(util.stripColor(player.heldItemName() || ""))) return;
      const r = entity.byId(run.robot.id) || run.robot;
      if (!run.aimedAt && !(crosshairOnRobot() && rotation.generalIsDone())) {
        const pt = entity.visiblePointOn(r.id) || { x: run.origin.x + 0.5, y: run.origin.y + 1.4, z: run.origin.z + 0.5 };
        rotation.generalRotateToVec(pt.x, pt.y, pt.z);
        run.aimedAt = Date.now();
        tracer.log("GIVE", `facing the robot at ${fmt(pt)}`);
        return;
      }
      if (!rotation.generalIsDone() && Date.now() - run.aimedAt < 2000) return;
      const onIt = crosshairOnRobot();
      if (!onIt && Date.now() - run.aimedAt < CROSSHAIR_WAIT_MS) return;
      if (onIt && !player.leftClick()) return;
      run.tries++;
      run.clickedAt = onIt ? Date.now() : 0;
      run.aimedAt = 0;
      if (onIt) tracer.log("GIVE", `left click #${run.tries} on the robot held="${player.heldItemName()}"`);
      else tracer.log("GIVE", `crosshair not on the robot after ${CROSSHAIR_WAIT_MS}ms, aiming again (try #${run.tries})`);
    },

    // straight W at the slab like the jungle crystal walk; nav takes over on a stall, a timeout or a long walk
    toCrystal() {
      if (Date.now() < run.walkAt) return;
      if (!run.claimSpot) {
        const plan = planClaim();
        if (!plan.box) {
          // just handed in (this run or the one before it): the barriers can be gone a while, keep waiting for them
          const wait = run.gaveAt && Date.now() - run.gaveAt < BOX_WAIT_AFTER_GIVE_MS ? BOX_WAIT_AFTER_GIVE_MS - (Date.now() - run.gaveAt) + elapsed() : BOX_WAIT_MS;
          if (!plan.pricing && Date.now() - (run.boxReadAt || 0) >= BOX_READ_LOG_MS) {
            run.boxReadAt = Date.now();
            logBoxRead();
          }
          if (elapsed() > Math.max(BOX_WAIT_MS, wait)) return finish(false, `crystal box not found: ${plan.why}`);
          return;
        }
        run.box = plan.box;
        run.claimSpot = plan.spot;
        run.stand = { ...plan.spot.feet };
      }
      const target = run.stand;
      const d = flatDist(player.pos(), target);
      if (run.crystalMode !== "settle" && inReachHere()) {
        walker.stop();
        tracer.log("CRYSTAL", `in reach of the box at ${fmt(player.pos())}, ${d.toFixed(2)} short of the planned spot`);
        run.crystalMode = "settle";
        startClaimLook("in reach");
      }
      if (!run.crystalMode) {
        const straight = d <= DIRECT_WALK_MAX && world.canWalkBetween(player.pos(), target) && floorAlong(player.pos(), target);
        tracer.log("CRYSTAL", `to ${fmt(target)} dist=${d.toFixed(2)} straight=${straight}`);
        if (straight) run.crystalMode = "direct";
        else return startCrystalNav("no straight walk");
      }

      if (run.crystalMode === "direct") {
        if (d < CRYSTAL_ARRIVAL) {
          run.crystalMode = "settle";
          startClaimLook("arrived");
        } else {
          const yaw = yawTo(target);
          if (run.stepTicks % 3 === 1 && Math.abs(yawDelta(yaw, normYaw(player.yaw()))) > 3) {
            rotation.generalRotateToYawPitch(yaw, run.walkPitch);
          }
          player.setKey("forward", true);
          if (coastRelease(target)) {
            run.crystalMode = "settle";
            startClaimLook("coasting");
          } else {
            const stall = trackStall();
            if (stall >= CRYSTAL_STALL_TICKS || elapsed() > CRYSTAL_DIRECT_TIMEOUT_MS) {
              tracer.log("WARN", `straight walk ${stall >= CRYSTAL_STALL_TICKS ? "stalled" : "timed out"} at ${fmt(player.pos())} dist=${d.toFixed(2)}, falling back to nav`);
              startCrystalNav("fallback");
            }
            return;
          }
        }
      }

      if (run.crystalMode === "nav") {
        if (walkFailed()) return finish(false, `path to the crystal's claim spot failed at ${fmt(player.pos())}`);
        if (!walkSettled()) return;
        if (Date.now() - run.crystalNavAt > CRYSTAL_NAV_TIMEOUT_MS) return finish(false, `never reached the crystal's claim spot (dist ${d.toFixed(2)})`);
        const close = d <= CRYSTAL_NAV_PARKED && player.onGround();
        const stood = trackStall() >= CRYSTAL_STALL_TICKS;
        // nav can sit "awaiting a path" beside the slab until its own ~15s timeout (4 of 136 runs by 2026-10-22)
        if (walker.awaitingPath() && !(close && stood)) return;
        const released = coastRelease(target);
        const parked = close && (stood || Math.hypot(player.motionX(), player.motionZ()) < SETTLED_SPEED);
        if (!released && !walker.finished() && !parked && d > CRYSTAL_ARRIVAL) return;
        if (parked && !released && !walker.finished()) {
          tracer.log("CRYSTAL", `nav parked ${d.toFixed(2)} out without finishing after ${Date.now() - run.crystalNavAt}ms (awaitingPath=${walker.awaitingPath()} nodes=${walker.remainingNodes()} stillTicks=${run.stall}), taking it`);
        }
        if (!released) walker.stop();
        run.crystalMode = "settle";
        startClaimLook(released ? "coasting" : "arrived");
      }

      player.resetWASD();
      player.setKey("sprint", false);
      if (Math.hypot(player.motionX(), player.motionZ()) >= SETTLED_SPEED || !player.onGround()) return;
      const p = player.pos();
      tracer.log("CRYSTAL", `stopped at ${fmt(p)} ${d.toFixed(3)} from the planned spot`);
      // a walk that "finished" somewhere else must not end in clicks at nothing
      if (!crystal.reachNow(run.box)) return finish(false, `stopped ${d.toFixed(1)} blocks from the claim spot with no barrier of the box in reach`);
      run.clicker = crystal.createClaimClick({ log: tracer.log, box: run.box });
      enter("claim");
    },

    claim() {
      if (run.claimedAt) {
        const got = tracer.chatSince(run.claimedAt, CRYSTAL_CLAIMED);
        if (got) return finish(true, `crystal claimed ("${got.text}") in ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
      }
      if (Date.now() < run.nextClick) return;
      const refused = run.claimedAt && tracer.chatSince(run.claimedAt, CRYSTAL_REFUSED);
      if (refused && Date.now() - run.claimedAt > CLAIM_PATIENCE_MS) {
        return finish(false, `crystal not earned ("${refused.text}"), the apparatus hand-in didn't count`);
      }
      // clicks with no reply aren't a claim (bal got marked done that way, 2026-10-21): the tab list settles it
      if (run.clicks >= CLAIM_CLICKS) {
        if (!crystalStillNeeded("Sapphire")) return finish(true, `clicked the crystal ${run.clicks}x, no claim line, but the tab list has the Sapphire`);
        return finish(false, `crystal never claimed: ${run.clicks} clicks, no claim line, the tab list still says Sapphire not found`);
      }
      const res = run.clicker.tick();
      if (!res) return;
      run.clicker.reset();
      if (!res.clicked) return finish(false, res.why);
      run.clicks++;
      if (!run.claimedAt) run.claimedAt = Date.now();
      const b = res.block;
      tracer.log("CLAIM", `${res.jump ? "jump " : ""}left click #${run.clicks} on (${b.x},${b.y},${b.z}) from ${fmt(player.pos())}${refused ? " (after a refusal)" : ""}`);
      // a refusal usually means he's still talking, so wait longer before the next try
      run.nextClick = Date.now() + (refused ? skewed(900, 1200) : skewed(400, 550));
    },
  };

  const api = {
    draw: () => stats.draw(),
    running: () => run !== null || locating !== null || grabbing !== null,

    start() {
      if (run || locating || grabbing) return;
      tracer.start("precursor run");
      // the grab comes before anything moves; the stats go live for it, so a start after it skips it
      if (opts.grab && opts.grab.on() && !stats.active()) {
        const gr = opts.grab;
        grabbing = createItemGrab({ log: tracer.log, item: gr.item, amount: gr.amount(), slot: gr.slot() - 1 });
        stats.begin();
        stats.step("fetch");
        grabbing.begin();
        return;
      }
      const origin = getOrigin();
      if (!origin) {
        const l = createLocate({ log: tracer.log, match: STRUCTURE, what: "Professor Robot", ready: () => getOrigin() !== null });
        if (!l.begin()) return finishEarly("Professor Robot not logged yet and Polinex's structure scanner hasn't found Precursor City (turn its scanner on, or get him loaded)");
        locating = l;
        say("Professor Robot not logged yet, heading for the structure scanner's Precursor City");
        return;
      }
      const app = findApparatus();
      const robot = findRobot(origin);
      const box = getCrystal();
      tracer.log("SETUP", `robot=${JSON.stringify(origin)} crystal ${box.box ? crystal.describeBox(box.box) : "box not found"} (${box.why}) `
        + `apparatusSlot=${app.hotbar} apparatusAnywhere=${app.anywhere} robotEntity=${robot ? `${robot.id}@${fmt(robot)}` : "not in sight"} from ${fmt(player.pos())}`);
      // it may already be handed in this lobby, so no apparatus isn't a reason to stop yet
      if (app.anywhere === 0) say("no Precursor Apparatus, checking whether it was already handed in");
      if (app.hotbar < 0) tracer.log("WARN", "apparatus isn't in the hotbar, clicking the robot without holding it");
      const travelTarget = pickTravelTarget(origin);
      tracer.log("SETUP", `travel to ${fmt(travelTarget)} ${world.blockAt(travelTarget.x, travelTarget.y, travelTarget.z)}`
        + `${travelTarget.unloaded ? " (his area isn't loaded yet)" : travelTarget.fallback ? " (no free block beside him, using his own)" : ""}`);
      run = {
        step: null, origin, robot, stand: null, box: null, claimSpot: null, clicker: null, travelTarget, trip: null, approachWalk: false, apparatusSlot: app.hotbar, hadApparatus: app.anywhere > 0, tries: 0, clickedAt: 0, aimedAt: 0, walkAt: 0,
        crystalMode: null, claimLookAt: 0, claimedAt: 0, clicks: 0, nextClick: 0, startedAt: Date.now(),
        walkPitch: rand(WALK_PITCH[0], WALK_PITCH[1]), retravels: 0,
      };
      if (!stats.active()) stats.begin();
      enter("travel");
    },

    abort(reason) {
      if (grabbing) {
        grabbing.stop();
        grabbing = null;
        return finishEarly(`stopped: ${reason}`);
      }
      if (locating) {
        locating.stop();
        locating = null;
        return finishEarly(`stopped: ${reason}`);
      }
      if (run) run.noRetry = true;
      finish(false, reason);
    },

    tick() {
      if (grabbing) {
        const res = grabbing.tick();
        if (!res) return;
        grabbing.stop();
        grabbing = null;
        // a buy that failed even after its retries: no trip with nothing to hand in, the governor retries from the nucleus
        if (res.buyFailed) return finishEarly(res.why);
        // a failed grab still starts the run: its own item check says what's missing
        if (res.why) say(`§e${res.why}`);
        return api.start();
      }
      if (locating) {
        if (player.health() < MIN_HEALTH) {
          locating.stop();
          locating = null;
          return finishEarly(`stopped: health down to ${player.health().toFixed(1)}`);
        }
        const res = locating.tick();
        if (res === "moving") return;
        locating = null;
        if (res === "ready") return api.start();
        return finishEarly(`stopped: ${res}`);
      }
      if (!run) return;
      run.stepTicks++;
      if (player.health() < MIN_HEALTH) return finish(false, `health down to ${player.health().toFixed(1)}`);
      STEPS[run.step]();
    },
  };
  return api;
};
