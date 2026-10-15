// robot -> hand in the Precursor Apparatus -> straight walk onto the crystal slab -> face the crystal -> claim
const ROBOT_NAME = /professor robot/i;
const ROBOT_SEARCH = 96;
const SAME_ROBOT_DIST_SQ = 16;
const APPARATUS_MATCH = /precursor[ _]apparatus/i;
// mado's nucleus utilities only trusts this line for the hand-in; his other lines follow it seconds apart
const APPARATUS_TAKEN = /professor robot.*not one of the compon/i;
const PART_TAKEN = /professor robot.*thank(s| you) for bringing/i;
const ROBOT_REACH = 2.8;
// from the nucleus it's ~200 blocks, several hops plus walking
const TRAVEL_TIMEOUT_MS = 45000;
const APPROACH_TIMEOUT_MS = 8000;
// the robot's block is taken by his hitbox, so the planner aims for a free floor block within this of him
const STAND_SEARCH = 2;
const NEAR_MISS = 6;
const PLANNER_TRIES = 2;
const PLANNER_RETRY_MS = 2000;
const GIVE_TRIES = 3;
const GIVE_CONFIRM_MS = 1500;
const CROSSHAIR_WAIT_MS = 600;
const AFTER_GIVE_MS = [150, 300];

// released keys keep ~2.2x the per-tick motion while coasting (measured on the jungle walks)
const COAST_FACTOR = 1 + (0.6 * 0.91) / (1 - 0.6 * 0.91);
const COAST_MIN_SPEED = 0.02;
const COAST_RELEASE_WINDOW = 0.3;
const SETTLED_SPEED = 0.01;
const STALL_MOVE = 0.01;
const CRYSTAL_ARRIVAL = 0.3;
const CRYSTAL_STALL_TICKS = 10;
const CRYSTAL_DIRECT_TIMEOUT_MS = 6000;
const CRYSTAL_NAV_TIMEOUT_MS = 15000;
// past this, or with no straight line, nav does the whole walk instead of W
const DIRECT_WALK_MAX = 25;
// user's look for the claim, which is also roughly the walking direction from the robot
const CLAIM_YAW = [44, 47];
const CLAIM_PITCH = [-16, -7];
const CLAIM_CLICKS = 5;
// the robot talks for a few seconds after the hand-in, so an early refusal gets retried
const CLAIM_PATIENCE_MS = 6000;
const CRYSTAL_REFUSED = /haven'?t earned this crystal/i;
const CRYSTAL_CLAIMED = /crystal found/i;
const MIN_HEALTH = 10;

const rand = (a, b) => a + Math.random() * (b - a);
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
// player.yaw() comes back unwound (-190 for 170)
const normYaw = (a) => ((a % 360) + 360) % 360;
const yawDelta = (to, from) => ((to - from) % 360 + 540) % 360 - 180;
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

module.exports = function createRunner(tracer, getOrigin, getCrystal, onEnd) {
  let run = null;

  function say(msg) {
    script.chat(`§bPrecursor: §f${msg}`);
    tracer.log("RUN", msg);
  }

  function finish(ok, reason) {
    if (!run) return;
    nav.stop();
    etherwarp.stop();
    rotation.generalStopRotation();
    player.resetWASD();
    player.setKey("sprint", false);
    say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
    tracer.stop(reason);
    run = null;
    onEnd(ok);
  }

  function finishEarly(reason) {
    script.chat(`§bPrecursor: §c${reason}`);
    tracer.stop(reason);
    onEnd(false);
  }

  function enter(step) {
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
    nav.stop();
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

  function startWalk(why) {
    const t = { x: run.origin.x + 0.5, y: run.origin.y, z: run.origin.z + 0.5 };
    const started = nav.walkTo(t, { arrivalRange: ROBOT_REACH - 0.5, endLook: { x: t.x, y: run.origin.y + 1.5, z: t.z } });
    tracer.log("TRAVEL", `nav.walkTo (${why}) ${fmt(t)} started=${started}`);
    if (!started) finish(false, `no way to the robot (${why}, no walking path either)`);
  }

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

  // a bottom slab tops out half a block up, so you stand at y + 0.5; full blocks (or the air above a slab) get + 1
  function standPoint(spot) {
    for (const y of [spot.y, spot.y - 1]) {
      const id = world.blockAt(spot.x, y, spot.z);
      if (/slab/.test(id)) return { x: spot.x + 0.5, y: y + 0.5, z: spot.z + 0.5, block: id, blockY: y };
    }
    const solid = world.isSolid(spot);
    const y = solid ? spot.y + 1 : spot.y;
    return { x: spot.x + 0.5, y, z: spot.z + 0.5, block: world.blockAt(spot.x, solid ? spot.y : spot.y - 1, spot.z), blockY: y - 1 };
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

  function startClaimLook(why) {
    if (run.claimLookAt) return;
    run.claimLookAt = Date.now();
    rotation.generalRotateToYawPitch(run.claimYaw, run.claimPitch);
    tracer.log("ROTATE", `claim look (${why}) yaw=${run.claimYaw.toFixed(2)} pitch=${run.claimPitch.toFixed(2)}`);
  }

  // releases W on the tick whose predicted coasting stop lands closest to the target; true once released
  function coastRelease(target) {
    const mx = player.motionX(), mz = player.motionZ(), speed = Math.hypot(mx, mz);
    if (speed <= COAST_MIN_SPEED) return false;
    const stepX = player.x() - player.prevX(), stepZ = player.z() - player.prevZ();
    const p = player.pos();
    const stop = { x: p.x + mx * COAST_FACTOR, z: p.z + mz * COAST_FACTOR };
    const stopDist = flatDist(stop, target);
    const nextDist = flatDist({ x: stop.x + stepX, z: stop.z + stepZ }, target);
    if (stopDist >= COAST_RELEASE_WINDOW || nextDist < stopDist) return false;
    tracer.log("WALK", `releasing early at ${fmt(p)} speed=${speed.toFixed(3)}, coasting to (${stop.x.toFixed(3)}, ${stop.z.toFixed(3)})`);
    nav.stop();
    player.resetWASD();
    player.setKey("sprint", false);
    return true;
  }

  function startCrystalNav(why) {
    player.resetWASD();
    const yawR = run.claimYaw * Math.PI / 180, pitchR = run.claimPitch * Math.PI / 180;
    const t = run.stand;
    const endLook = { x: t.x - Math.sin(yawR) * Math.cos(pitchR) * 3, y: t.y + 1.62 - Math.sin(pitchR) * 3, z: t.z + Math.cos(yawR) * Math.cos(pitchR) * 3 };
    const started = nav.walkTo({ x: t.x, y: t.y, z: t.z }, { arrivalRange: CRYSTAL_ARRIVAL, endLook });
    tracer.log("CRYSTAL", `nav.walkTo (${why}) ${fmt(t)} started=${started}`);
    if (!started) return finish(false, "no path to the crystal slab");
    run.crystalMode = "nav";
    run.crystalNavAt = Date.now();
  }

  const STEPS = {
    // polinex's full planner (walk + etherwarp + instant transmission) to a block beside him, called every tick until
    // it arrives. from the nucleus his area isn't loaded and the planner has no route, so nav (which does IT) bridges
    // until it loads. without an etherwarp item, or after the planner fails twice, it's nav the whole way
    travel() {
      if (run.stepTicks % 5 === 1) spotRobot();
      const d = distToRobot();
      if (run.stepTicks === 1) {
        tracer.log("TRAVEL", `${run.travelMode} toward ${fmt(run.travelTarget)} from ${fmt(player.pos())}, ${d.toFixed(1)} blocks, etherwarpSlot=${player.etherwarpSlot()}`);
        if (run.travelMode !== "planner") startWalk(run.travelMode === "bridge" ? "his area isn't loaded yet" : "no etherwarp item");
      }
      if (run.travelMode === "bridge" && run.stepTicks % 10 === 1 && Date.now() >= run.plannerRetryAt) {
        const t = pickTravelTarget(run.origin);
        if (!t.unloaded) {
          releaseControls();
          run.travelTarget = t;
          run.travelMode = "planner";
          tracer.log("TRAVEL", `his area loaded ${d.toFixed(1)} blocks out, switching to the planner for ${fmt(t)} ${world.blockAt(t.x, t.y, t.z)}`);
        }
      }
      if (run.travelMode === "planner") {
        const t = run.travelTarget;
        const arrived = etherwarp.pathfindTo(t.x, t.y, t.z);
        if (arrived || (d <= ROBOT_REACH && player.onGround())) {
          etherwarp.stop();
          tracer.log("TRAVEL", `planner arrived at ${fmt(player.pos())} (pathfindTo=${arrived}) ${distToRobot().toFixed(1)} blocks from the robot after ${(elapsed() / 1000).toFixed(2)}s`);
          return enter("approach");
        }
        // a hop that lands short in the hard stone makes the planner recalculate a whole last hop; walking in is quicker
        if (d <= NEAR_MISS && player.onGround() && Math.abs(player.y() - run.origin.y) < 2 && world.canWalkBetween(player.pos(), { x: run.origin.x + 0.5, y: run.origin.y, z: run.origin.z + 0.5 })) {
          etherwarp.stop();
          tracer.log("TRAVEL", `landed ${d.toFixed(1)} blocks out at ${fmt(player.pos())}, walking in instead of another hop`);
          return enter("approach");
        }
        const failed = etherwarp.failed(), pathfindFailed = etherwarp.pathfindFailed();
        if (failed || pathfindFailed) {
          run.plannerFails++;
          // read before stop(), which clears both flags
          etherwarp.stop();
          tracer.log("WARN", `planner gave up at ${fmt(player.pos())} (failed=${failed}, pathfindFailed=${pathfindFailed}), fail #${run.plannerFails}`);
          run.travelMode = run.plannerFails >= PLANNER_TRIES ? "walk" : "bridge";
          run.plannerRetryAt = Date.now() + PLANNER_RETRY_MS;
          return startWalk("planner failed");
        }
      } else {
        if (d <= ROBOT_REACH && player.onGround()) {
          nav.stop();
          player.resetWASD();
          tracer.log("TRAVEL", `walked to ${fmt(player.pos())} after ${(elapsed() / 1000).toFixed(2)}s`);
          return enter("approach");
        }
        if (nav.failed()) return finish(false, `walk to the robot failed ${d.toFixed(1)} blocks away`);
        if (nav.finished()) return enter("approach");
      }
      if (elapsed() > TRAVEL_TIMEOUT_MS) finish(false, `never got to the robot (${d.toFixed(1)} blocks away)`);
    },

    // last couple of blocks, and the wait for his entity if it only loads once you're close
    approach() {
      if (run.stepTicks % 5 === 1) spotRobot();
      const d = distToRobot();
      if (d <= ROBOT_REACH && run.robot) {
        nav.stop();
        player.resetWASD();
        return enter("give");
      }
      if (d > ROBOT_REACH && !run.approachWalk) {
        run.approachWalk = true;
        const target = { x: run.origin.x + 0.5, y: run.origin.y, z: run.origin.z + 0.5 };
        const started = nav.walkTo(target, { arrivalRange: ROBOT_REACH - 0.5, endLook: { x: target.x, y: run.origin.y + 1.5, z: target.z } });
        tracer.log("ROBOT", `${d.toFixed(1)} blocks out after travel, walking in started=${started}`);
        if (!started) return finish(false, "no path to Professor Robot");
      }
      if (nav.failed()) return finish(false, `path to the robot failed, ${d.toFixed(1)} blocks away`);
      if (elapsed() > APPROACH_TIMEOUT_MS) finish(false, run.robot ? `never reached the robot (${d.toFixed(1)} blocks away)` : "at his logged spot but Professor Robot isn't there");
    },

    // hold the apparatus if it's in the hotbar, face him, right click; entity.interact if the crosshair won't land
    give() {
      if (run.clickedAt) {
        const taken = tracer.chatSince(run.clickedAt, APPARATUS_TAKEN);
        if (taken) {
          tracer.log("GIVE", `accepted: "${taken.text}"`);
          run.walkAt = Date.now() + rand(AFTER_GIVE_MS[0], AFTER_GIVE_MS[1]);
          return enter("toCrystal");
        }
        const part = tracer.chatSince(run.clickedAt, PART_TAKEN);
        if (part && !run.partLogged) {
          run.partLogged = true;
          tracer.log("WARN", `robot took a part, not the apparatus: "${part.text}"`);
        }
        if (Date.now() - run.clickedAt < GIVE_CONFIRM_MS) return;
        if (findApparatus().anywhere === 0) {
          tracer.log("GIVE", "apparatus left the inventory with no hand-in line, taking it as given");
          return enter("toCrystal");
        }
      }
      if (run.tries >= GIVE_TRIES) return finish(false, `Professor Robot never took the apparatus after ${run.tries} tries`);
      if (run.apparatusSlot >= 0 && player.heldItemSlot() !== run.apparatusSlot) {
        player.setHeldItemSlot(run.apparatusSlot);
        return;
      }
      const r = entity.byId(run.robot.id) || run.robot;
      if (!run.aimedAt) {
        const pt = entity.visiblePointOn(r.id) || { x: run.origin.x + 0.5, y: run.origin.y + 1.4, z: run.origin.z + 0.5 };
        rotation.generalRotateToVec(pt.x, pt.y, pt.z);
        run.aimedAt = Date.now();
        tracer.log("GIVE", `facing the robot at ${fmt(pt)}`);
        return;
      }
      if (!rotation.generalIsDone() && Date.now() - run.aimedAt < 2000) return;
      const onIt = crosshairOnRobot();
      if (!onIt && Date.now() - run.aimedAt < CROSSHAIR_WAIT_MS) return;
      run.tries++;
      run.clickedAt = Date.now();
      run.aimedAt = 0;
      if (onIt) {
        const ok = player.rightClick();
        tracer.log("GIVE", `right click #${run.tries} on the robot ok=${ok} held="${player.heldItemName()}"`);
      } else {
        const ok = entity.interact(r.id);
        tracer.log("GIVE", `crosshair not on the robot, entity.interact #${run.tries} ok=${ok}`);
      }
    },

    // straight W at the slab like the jungle crystal walk; nav takes over on a stall, a timeout or a long walk
    toCrystal() {
      if (Date.now() < run.walkAt) return;
      if (!run.crystalMode) run.stand = standPoint(run.spot);
      const target = run.stand;
      const d = flatDist(player.pos(), target);
      if (!run.crystalMode) {
        const straight = d <= DIRECT_WALK_MAX && world.canWalkBetween(player.pos(), target);
        tracer.log("CRYSTAL", `to ${fmt(target)} on ${run.stand.block} dist=${d.toFixed(2)} straight=${straight}`);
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
            rotation.generalRotateToYawPitch(yaw, run.claimPitch);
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
        if (nav.failed()) return finish(false, `path to the crystal slab failed at ${fmt(player.pos())}`);
        if (nav.awaitingPath()) return;
        const released = coastRelease(target);
        if (!released && !nav.finished() && d > CRYSTAL_ARRIVAL) {
          if (Date.now() - run.crystalNavAt > CRYSTAL_NAV_TIMEOUT_MS) finish(false, `never reached the crystal slab (dist ${d.toFixed(2)})`);
          return;
        }
        if (!released) nav.stop();
        run.crystalMode = "settle";
        startClaimLook(released ? "coasting" : "arrived");
      }

      player.resetWASD();
      player.setKey("sprint", false);
      if (Math.hypot(player.motionX(), player.motionZ()) >= SETTLED_SPEED || !player.onGround()) return;
      const p = player.pos();
      tracer.log("CRYSTAL", `on the slab at ${fmt(p)} dist=${d.toFixed(3)} feetY-standY=${(p.y - target.y).toFixed(3)}`);
      enter("look");
    },

    look() {
      startClaimLook("standing");
      // the rotation engine can report done on the tick a target is set, so give it 0.1s first
      if (Date.now() - run.claimLookAt < 100 || !rotation.generalIsDone()) {
        if (elapsed() > 3000) finish(false, "claim rotation never finished");
        return;
      }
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
      if (run.clicks >= CLAIM_CLICKS) return finish(true, `clicked the crystal ${run.clicks}x, no claim message seen (check chat)`);
      const block = player.mouseOverBlock();
      const ent = entity.mouseOver();
      const ok = player.leftClick();
      run.clicks++;
      if (!run.claimedAt) run.claimedAt = Date.now();
      tracer.log("CLAIM", `left click #${run.clicks} ok=${ok} block=${block ? `(${block.x},${block.y},${block.z}) ${world.blockAt(block.x, block.y, block.z)}` : "none"} entity=${ent ? `${ent.id}:"${util.stripColor(ent.name || "")}"` : "none"}${refused ? " (after a refusal)" : ""}`);
      // a refusal usually means he's still talking, so wait longer before the next try
      run.nextClick = Date.now() + (refused ? rand(900, 1200) : rand(400, 550));
    },
  };

  return {
    running: () => run !== null,

    start() {
      if (run) return;
      tracer.start("precursor run");
      const origin = getOrigin();
      const spot = getCrystal();
      if (!origin) return finishEarly("Professor Robot not logged yet, get him loaded first");
      if (!spot) return finishEarly("crystal spot not measured, stand on its slab and press Crystal Spot At My Feet");
      const app = findApparatus();
      const robot = findRobot(origin);
      const stand = standPoint(spot);
      tracer.log("SETUP", `robot=${JSON.stringify(origin)} crystal=${JSON.stringify(spot)} stand=${fmt(stand)} on ${stand.block}@y${stand.blockY} `
        + `apparatusSlot=${app.hotbar} apparatusAnywhere=${app.anywhere} robotEntity=${robot ? `${robot.id}@${fmt(robot)}` : "not in sight"} from ${fmt(player.pos())}`);
      if (app.anywhere === 0) return finishEarly("no Precursor Apparatus in your inventory");
      if (app.hotbar < 0) tracer.log("WARN", "apparatus isn't in the hotbar, clicking the robot without holding it");
      const travelTarget = pickTravelTarget(origin);
      const travelMode = player.etherwarpSlot() < 0 ? "walk" : travelTarget.unloaded ? "bridge" : "planner";
      tracer.log("SETUP", `travel ${travelMode} to ${fmt(travelTarget)} ${world.blockAt(travelTarget.x, travelTarget.y, travelTarget.z)}`
        + `${travelTarget.unloaded ? " (his area isn't loaded yet)" : travelTarget.fallback ? " (no free block beside him, using his own)" : ""}`);
      run = {
        step: null, origin, robot, stand, spot, travelTarget, travelMode, approachWalk: false, plannerFails: 0, plannerRetryAt: 0, apparatusSlot: app.hotbar, tries: 0, clickedAt: 0, aimedAt: 0, walkAt: 0,
        crystalMode: null, claimLookAt: 0, claimedAt: 0, clicks: 0, nextClick: 0, startedAt: Date.now(),
        claimYaw: rand(CLAIM_YAW[0], CLAIM_YAW[1]), claimPitch: rand(CLAIM_PITCH[0], CLAIM_PITCH[1]),
      };
      enter("travel");
    },

    abort(reason) {
      finish(false, reason);
    },

    tick() {
      if (!run) return;
      run.stepTicks++;
      if (player.health() < MIN_HEALTH) return finish(false, `health down to ${player.health().toFixed(1)}`);
      STEPS[run.step]();
    },
  };
};
