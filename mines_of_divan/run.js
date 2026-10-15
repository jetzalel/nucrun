// travel to the mines -> metal detector until a scavenged item drops -> hand it to its keeper -> repeat for all four
// -> claim the Jade crystal -> travel back to the nucleus
const solver = require("./solver");

// keeper type -> the scavenged item it takes (name or skyblock id, colour codes stripped)
const ITEMS = {
  lapis: { name: /scavenged lapis sword/i, id: /^dwarven_lapis_sword$/i, label: "Lapis Sword" },
  gold: { name: /scavenged golden hammer/i, id: /^dwarven_gold_hammer$/i, label: "Golden Hammer" },
  diamond: { name: /scavenged diamond axe/i, id: /^dwarven_diamond_axe$/i, label: "Diamond Axe" },
  emerald: { name: /scavenged emerald hammer/i, id: /^dwarven_emerald_hammer$/i, label: "Emerald Hammer" },
};
const TYPES = Object.keys(ITEMS);
const DETECTOR = { name: /metal detector/i, id: /^dwarven_metal_detector$/i };

// keeper lines (wiki): "Excellent! You have returned the Scavenged Lapis Sword to it's rightful place!",
// "You found all of the items! Behold... the Jade Crystal!", and the already-done replies
const RETURNED = /returned the scavenged (lapis sword|golden hammer|diamond axe|emerald hammer)/i;
const RETURNED_TYPE = { "lapis sword": "lapis", "golden hammer": "gold", "diamond axe": "diamond", "emerald hammer": "emerald" };
const ALREADY_RESTORED = /already restored/i;
const ALL_FOUND = /found all of the items|behold.{0,6}jade crystal/i;
const CRYSTAL_NOT_PLACED = /haven'?t placed the jade crystal/i;
const CRYSTAL_PLACED_ALREADY = /already placed the jade crystal/i;
const DETECTOR_GIVEN = /take this metal detector/i;
// "You found Scavenged Diamond Axe with your Metal Detector!" (also gemstones / powder)
const TREASURE_FOUND = /you found .+ with your metal detector/i;
const CRYSTAL_CLAIMED = /crystal found/i;
const CRYSTAL_ALREADY = /already placed this crystal/i;
const CRYSTAL_REFUSED = /haven'?t earned this crystal/i;

// travel to the mines, same planner/bridge/walk split as the precursor and goblin runs
const MINES_RADIUS = 50;
// treasure offsets sit 19-22 below the centre, so the floor you walk on is about here
const FLOOR_DY = -21;
const STAND_SEARCH = 6;
const TRAVEL_TIMEOUT_MS = 60000;
const PLANNER_TRIES = 2;
const PLANNER_RETRY_MS = 2000;
const ARRIVE_Y = 4;

const KEEPER_SEARCH = 96;
const KEEPER_REACH = 2.8;
const KEEPER_WALK_TIMEOUT_MS = 25000;
const GIVE_TRIES = 3;
const GIVE_CONFIRM_MS = 1500;
const CROSSHAIR_WAIT_MS = 600;
const AFTER_GIVE_MS = [200, 350];

// hunting: stand still, take a reading that arrived after the stop, intersect the candidates
const SETTLED_SPEED = 0.01;
const SETTLED_TICKS = 3;
const READ_DELAY_MS = 250;
const READ_TIMEOUT_MS = 4000;
const TREASURE_ARRIVAL = 0.5;
// with several candidates left, walking toward one prunes the rest; re-read after this many blocks
const PROBE_STEP = 8;
const DIG_WAIT_MS = 2500;
const DIG_CLICK_GAP_MS = [600, 800];
const DIG_TRIES = 2;
const TREASURE_TIMEOUT_MS = 90000;
const AFTER_FIND_MS = [300, 500];
const EMPTY_READS = 3;
const REPOSITION = 5;

const CRYSTAL_REACH = 4.2;
const CLAIM_SEARCH = 4;
const CLAIM_ARRIVAL = 0.4;
const CLAIM_WALK_TIMEOUT_MS = 20000;
const CLAIM_CLICKS = 5;
const CLAIM_PATIENCE_MS = 6000;
const LOOK_JITTER = 0.6;

const NUCLEUS_ARRIVAL = 3;
const NUCLEUS_TIMEOUT_MS = 60000;
const MIN_HEALTH = 10;

const rand = (a, b) => a + Math.random() * (b - a);
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const fmtB = (p) => `(${p.x}, ${p.y}, ${p.z})`;

module.exports = function createRunner(tracer, getCenter, getClaimSpot, getNucleus, onEnd) {
  let run = null;

  function say(msg) {
    script.chat(`§aMines Run: §f${msg}`);
    tracer.log("RUN", msg);
  }

  function finish(ok, reason) {
    if (!run) return;
    releaseControls();
    etherwarp.stop();
    player.setKey("sprint", false);
    say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
    tracer.stop(reason);
    run = null;
    onEnd(ok);
  }

  function finishEarly(reason) {
    script.chat(`§aMines Run: §c${reason}`);
    tracer.stop(reason);
    onEnd(false);
  }

  function enter(step) {
    // per-step counters start clean
    if (step === "toKeeper") {
      run.tries = 0;
      run.clickedAt = 0;
      run.aimedAt = 0;
      run.walkAt = 0;
      run.walkingToEntity = false;
    }
    if (step === "toClaim") {
      run.claimedAt = 0;
      run.clicks = 0;
      run.nextClick = 0;
    }
    if (step === "travel" || step === "toNucleus") run.travel = null;
    if (step === "hunt") run.walkAt = 0;
    run.step = step;
    run.stepAt = Date.now();
    run.stepTicks = 0;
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

  function findItem(match) {
    const found = [];
    for (let slot = 0; slot < 36; slot++) {
      const it = player.itemInfo(slot);
      if (it && (match.name.test(util.stripColor(it.name || "")) || match.id.test(it.id || ""))) found.push(slot);
    }
    return { hotbar: found.find((s) => s < 9) ?? -1, anywhere: found.length };
  }

  const detector = () => findItem(DETECTOR);
  // keepers whose item is in the inventory and still owed
  const carried = () => TYPES.filter((t) => !run.done[t] && findItem(ITEMS[t]).anywhere > 0);

  function floorPoint() {
    return { x: run.center.x, y: run.center.y + FLOOR_DY, z: run.center.z };
  }

  function standable(x, y, z) {
    return world.isSolid({ x, y, z }) && !world.isSolid({ x, y: y + 1, z }) && !world.isSolid({ x, y: y + 2, z });
  }

  // a floor block near `point` with room to stand, closest to you; null if none is loaded
  function pickStand(point, radius) {
    const p = player.pos();
    let best = null;
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (const dy of [0, -1, 1, -2, 2, -3, 3]) {
          const x = point.x + dx, y = point.y + dy, z = point.z + dz;
          if (!standable(x, y, z)) continue;
          const cost = Math.hypot(dx, dz) * 2 + Math.abs(dy) + Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) * 0.1;
          if (!best || cost < best.cost) best = { x, y, z, cost };
          break;
        }
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  const unloaded = (pt) => [0, -1, -2].every((dy) => /void_air/.test(world.blockAt(pt.x, pt.y + dy, pt.z)));

  function inMines() {
    const f = floorPoint();
    return flatDist(player.pos(), f) <= MINES_RADIUS && Math.abs(player.y() - (f.y + 1)) <= ARRIVE_Y + 3;
  }

  // ---------------------------------------------------------------------------------------------------------
  // what to do next, from the inventory and what the keepers have said so far
  function decide() {
    if (!run) return;
    releaseControls();
    if (run.crystalDone) {
      if (run.nucleus) return enter("toNucleus");
      return finish(true, "Jade crystal done; no nucleus spot saved, so staying here (stand in the nucleus and press Nucleus Spot At My Feet once)");
    }
    if (run.allDone || TYPES.every((t) => run.done[t])) {
      run.allDone = true;
      return enter("toClaim");
    }
    const have = carried();
    if (have.length) {
      // nearest owed keeper first
      const p = player.pos();
      have.sort((a, b) => flatDist(p, solver.keeperSpot(run.center, a)) - flatDist(p, solver.keeperSpot(run.center, b)));
      run.keeper = have[0];
      run.purpose = "item";
      return enter("toKeeper");
    }
    const det = detector();
    if (det.anywhere === 0) {
      // the first keeper you talk to hands out the detector
      run.keeper = "lapis";
      run.purpose = "detector";
      return enter("toKeeper");
    }
    if (det.hotbar < 0) return finish(false, "move the Metal Detector into your hotbar");
    run.detectorSlot = det.hotbar;
    return enter("hunt");
  }

  // ---------------------------------------------------------------------------------------------------------
  // travel helpers shared by the trip in and the trip back
  function startWalk(target, why, range) {
    const started = nav.walkTo({ x: target.x + 0.5, y: target.y + 1, z: target.z + 0.5 }, { arrivalRange: range || 2 });
    tracer.log("TRAVEL", `nav.walkTo (${why}) ${fmtB(target)} started=${started}`);
    return started;
  }

  // planner every tick; nav bridges while the destination is unloaded and takes over after two planner failures
  function travelTick(arrived) {
    const t = run.travel;
    if (run.stepTicks === 1) {
      tracer.log("TRAVEL", `${t.mode} toward ${fmtB(t.target)} from ${fmt(player.pos())}, etherwarpSlot=${player.etherwarpSlot()}`);
      if (t.mode !== "planner" && !startWalk(t.target, t.mode === "bridge" ? "destination not loaded yet" : "no etherwarp item")) {
        return finish(false, "no way to get there (no walking path either)");
      }
    }
    if (arrived()) {
      etherwarp.stop();
      nav.stop();
      player.resetWASD();
      tracer.log("TRAVEL", `arrived at ${fmt(player.pos())} after ${(elapsed() / 1000).toFixed(2)}s`);
      return true;
    }
    if (t.mode === "bridge" && run.stepTicks % 10 === 1 && Date.now() >= t.retryAt && !unloaded(t.target)) {
      const better = t.repick ? t.repick() : null;
      if (better) t.target = better;
      releaseControls();
      t.mode = "planner";
      tracer.log("TRAVEL", `destination loaded, switching to the planner for ${fmtB(t.target)} ${world.blockAt(t.target.x, t.target.y, t.target.z)}`);
    }
    if (t.mode === "planner") {
      const ok = etherwarp.pathfindTo(t.target.x, t.target.y, t.target.z);
      if (ok) {
        etherwarp.stop();
        tracer.log("TRAVEL", `planner arrived at ${fmt(player.pos())}`);
        return true;
      }
      const failed = etherwarp.failed(), pathfindFailed = etherwarp.pathfindFailed();
      if (failed || pathfindFailed) {
        t.fails++;
        // read before stop(), which clears both flags
        etherwarp.stop();
        tracer.log("WARN", `planner gave up at ${fmt(player.pos())} (failed=${failed}, pathfindFailed=${pathfindFailed}), fail #${t.fails}`);
        t.mode = t.fails >= PLANNER_TRIES ? "walk" : "bridge";
        t.retryAt = Date.now() + PLANNER_RETRY_MS;
        if (!startWalk(t.target, "planner failed")) return finish(false, "planner failed and there's no walking path");
      }
    } else {
      if (nav.failed()) return finish(false, `walk failed at ${fmt(player.pos())}`);
      if (nav.finished()) {
        // nav stops short when the destination was unloaded at the start; aim again from here
        if (++t.rewalks > 3) return finish(false, `walk ended at ${fmt(player.pos())} without arriving`);
        if (!startWalk(t.target, "nav stopped short")) return finish(false, "no walking path");
      }
    }
    if (elapsed() > t.timeout) finish(false, `travel timed out at ${fmt(player.pos())}`);
    return false;
  }

  function newTravel(target, repick, timeout) {
    const mode = player.etherwarpSlot() < 0 ? "walk" : unloaded(target) ? "bridge" : "planner";
    return { target, repick, mode, fails: 0, retryAt: 0, rewalks: 0, timeout };
  }

  // ---------------------------------------------------------------------------------------------------------
  function findKeeper(type) {
    const re = new RegExp(`keeper of ${type}`, "i");
    const expect = solver.keeperSpot(run.center, type);
    let best = null;
    for (const e of entity.near(KEEPER_SEARCH)) {
      if (e.player || !re.test(util.stripColor(e.name || ""))) continue;
      if (flatDist(e, expect) > 6) continue;
      // nametag stand floats above the body, so the lowest match is where to walk and click
      if (!best || e.y < best.y) best = e;
    }
    return best;
  }

  function crosshairOnKeeper(k) {
    const e = entity.mouseOver();
    if (!e) return false;
    if (e.id === k.id || /keeper of/i.test(util.stripColor(e.name || ""))) return true;
    return Math.hypot(e.x - k.x, e.z - k.z) < 1.5;
  }

  function resetHunt(why) {
    run.h = { phase: "settle", candidates: [], startedAt: Date.now(), reads: 0, emptyReads: 0, digTries: 0, settled: 0 };
    if (why) tracer.log("HUNT", `new search (${why}), ${run.opened.size} spot(s) excluded`);
  }

  // ---------------------------------------------------------------------------------------------------------
  const STEPS = {
    travel() {
      if (run.stepTicks === 1 && !run.travel) {
        const f = floorPoint();
        const stand = pickStand(f, STAND_SEARCH);
        run.travel = newTravel(stand || { x: f.x, y: f.y - 1, z: f.z }, () => pickStand(floorPoint(), STAND_SEARCH), TRAVEL_TIMEOUT_MS);
      }
      const done = travelTick(() => inMines() && player.onGround() && flatDist(player.pos(), { x: run.travel.target.x + 0.5, z: run.travel.target.z + 0.5 }) < 25);
      if (done === true) {
        run.travel = null;
        decide();
      }
    },

    // walk up to the keeper; it may only load once you're close
    toKeeper() {
      const type = run.keeper;
      const k = findKeeper(type);
      const spot = k || { ...solver.keeperSpot(run.center, type) };
      const d = flatDist(player.pos(), spot);
      if (k && d <= KEEPER_REACH && player.onGround()) {
        nav.stop();
        player.resetWASD();
        run.keeperEntity = k;
        return enter("give");
      }
      if (run.stepTicks === 1 || (k && !run.walkingToEntity)) {
        run.walkingToEntity = !!k;
        const target = { x: spot.x, y: spot.y, z: spot.z };
        const started = nav.walkTo(target, { arrivalRange: KEEPER_REACH - 0.6, endLook: { x: target.x, y: target.y + 1.5, z: target.z } });
        tracer.log("KEEPER", `walking to the Keeper of ${type} (${run.purpose}) at ${fmt(target)} ${k ? `entity ${k.id}` : "(not loaded, its usual spot)"}, ${d.toFixed(1)} blocks, started=${started}`);
        if (!started) return finish(false, `no path to the Keeper of ${type}`);
        return;
      }
      if (nav.failed()) return finish(false, `path to the Keeper of ${type} failed ${d.toFixed(1)} blocks away`);
      if (nav.finished() && d > KEEPER_REACH + 1) {
        if (!k) return finish(false, `at the Keeper of ${type}'s spot but he isn't there`);
        run.walkingToEntity = false;
      }
      if (elapsed() > KEEPER_WALK_TIMEOUT_MS) finish(false, `never reached the Keeper of ${type} (${d.toFixed(1)} blocks away)`);
    },

    // hold the item, face him, right click; entity.interact if the crosshair won't land
    give() {
      const type = run.keeper;
      // outcome already read, just waiting out the short pause before moving on
      if (run.walkAt) {
        if (Date.now() < run.walkAt) return;
        run.walkAt = 0;
        return decide();
      }
      if (run.clickedAt) {
        const since = run.clickedAt;
        const returned = tracer.chatSince(since, RETURNED);
        if (returned) {
          const t = RETURNED_TYPE[RETURNED.exec(returned.text)[1].toLowerCase()];
          run.done[t] = true;
          tracer.log("GIVE", `${t} returned: "${returned.text}"`);
        }
        const all = tracer.chatSince(since, ALL_FOUND);
        if (all) {
          run.allDone = true;
          tracer.log("GIVE", `all four in: "${all.text}"`);
        }
        const already = tracer.chatSince(since, ALREADY_RESTORED);
        if (already) {
          run.done[type] = true;
          tracer.log("GIVE", `Keeper of ${type} already has his item: "${already.text}"`);
        }
        const placed = tracer.chatSince(since, CRYSTAL_PLACED_ALREADY) || tracer.chatSince(since, CRYSTAL_NOT_PLACED);
        if (placed) {
          // either it's placed in the nucleus already or it's in your inventory waiting to be; this area is done
          run.crystalDone = true;
          tracer.log("GIVE", `Jade crystal already claimed: "${placed.text}"`);
        }
        const gotDetector = run.purpose === "detector" && (tracer.chatSince(since, DETECTOR_GIVEN) || detector().anywhere > 0);
        if (returned || all || already || placed || gotDetector) {
          if (gotDetector) tracer.log("GIVE", "got the Metal Detector");
          run.walkAt = Date.now() + rand(AFTER_GIVE_MS[0], AFTER_GIVE_MS[1]);
          return;
        }
        if (Date.now() - run.clickedAt < GIVE_CONFIRM_MS) return;
        if (run.purpose === "item" && findItem(ITEMS[type]).anywhere === 0) {
          tracer.log("GIVE", `${ITEMS[type].label} left the inventory with no keeper line, taking it as returned`);
          run.done[type] = true;
          return decide();
        }
      }
      if (run.tries >= GIVE_TRIES) {
        return finish(false, run.purpose === "detector" ? "the Keeper never handed out a Metal Detector" : `the Keeper of ${type} never took the ${ITEMS[type].label}`);
      }
      const slot = run.purpose === "item" ? findItem(ITEMS[type]).hotbar : -1;
      if (slot >= 0 && player.heldItemSlot() !== slot) {
        player.setHeldItemSlot(slot);
        return;
      }
      const k = entity.byId(run.keeperEntity.id) || run.keeperEntity;
      if (!run.aimedAt) {
        const pt = entity.visiblePointOn(k.id) || { x: k.x, y: k.y + 1.4, z: k.z };
        rotation.generalRotateToVec(pt.x, pt.y, pt.z);
        run.aimedAt = Date.now();
        tracer.log("GIVE", `facing the Keeper of ${type} at ${fmt(pt)}`);
        return;
      }
      if (!rotation.generalIsDone() && Date.now() - run.aimedAt < 2000) return;
      const onIt = crosshairOnKeeper(k);
      if (!onIt && Date.now() - run.aimedAt < CROSSHAIR_WAIT_MS) return;
      run.tries++;
      run.clickedAt = Date.now();
      run.aimedAt = 0;
      if (onIt) {
        const ok = player.rightClick();
        tracer.log("GIVE", `right click #${run.tries} on the Keeper of ${type} ok=${ok} held="${player.heldItemName()}"`);
      } else {
        const ok = entity.interact(k.id);
        tracer.log("GIVE", `crosshair not on the keeper, entity.interact #${run.tries} ok=${ok}`);
      }
    },

    // metal detector: stand still, read, narrow the 42 known spots down to one, walk onto it
    hunt() {
      if (run.stepTicks === 1) resetHunt("start");
      const h = run.h;
      const found = tracer.chatSince(h.startedAt, TREASURE_FOUND);
      if (found) {
        if (!run.walkAt) {
          if (h.candidates.length === 1) run.opened.add(solver.key(h.candidates[0]));
          run.treasures++;
          tracer.log("HUNT", `treasure #${run.treasures} after ${((Date.now() - h.startedAt) / 1000).toFixed(1)}s: "${found.text}"`);
          nav.stop();
          player.resetWASD();
          run.walkAt = Date.now() + rand(AFTER_FIND_MS[0], AFTER_FIND_MS[1]);
        }
        if (Date.now() < run.walkAt) return;
        run.walkAt = 0;
        // the item (if any) is in the inventory by now; decide() goes to its keeper or hunts the next one
        if (carried().length) return decide();
        return resetHunt("last treasure had no item we need");
      }
      if (Date.now() - h.startedAt > TREASURE_TIMEOUT_MS) return finish(false, `no treasure after ${TREASURE_TIMEOUT_MS / 1000}s (${h.reads} readings, ${h.candidates.length} candidates)`);
      if (player.heldItemSlot() !== run.detectorSlot) player.setHeldItemSlot(run.detectorSlot);
      HUNT[h.phase](h);
    },

    toClaim() {
      if (run.stepTicks === 1) {
        const crystal = locateCrystal();
        if (!crystal) return finish(false, `no crystal hitbox at ${fmtB(solver.add(run.center, solver.CRYSTAL_MAX_CORNER))}; it should appear once all four items are in`);
        run.crystal = crystal;
        const saved = getClaimSpot();
        if (saved) {
          run.claim = { x: saved.x, y: saved.y, z: saved.z };
          run.claimYaw = saved.yaw + rand(-LOOK_JITTER, LOOK_JITTER);
          run.claimPitch = saved.pitch + rand(-LOOK_JITTER, LOOK_JITTER);
          tracer.log("CLAIM", `saved claim spot ${fmt(run.claim)} look ${run.claimYaw.toFixed(1)}/${run.claimPitch.toFixed(1)}, crystal ${fmt(crystal)}`);
        } else {
          const spot = claimSpotNear(crystal);
          if (!spot) return finish(false, "no spot in reach of the crystal; stand where you claim it, look at it and press Claim Spot At My Feet");
          run.claim = spot;
          const look = lookFrom(spot, crystal);
          run.claimYaw = look.yaw;
          run.claimPitch = look.pitch;
          tracer.log("CLAIM", `picked claim spot ${fmt(spot)} (eye ${look.dist.toFixed(2)} from the crystal ${fmt(crystal)})`);
        }
        const yawR = run.claimYaw * Math.PI / 180, pitchR = run.claimPitch * Math.PI / 180;
        const t = run.claim;
        const endLook = { x: t.x - Math.sin(yawR) * Math.cos(pitchR) * 3, y: t.y + 1.62 - Math.sin(pitchR) * 3, z: t.z + Math.cos(yawR) * Math.cos(pitchR) * 3 };
        const started = nav.walkTo(t, { arrivalRange: CLAIM_ARRIVAL, endLook });
        tracer.log("CLAIM", `nav.walkTo ${fmt(t)} started=${started}`);
        if (!started) return finish(false, "no path to the claim spot");
        return;
      }
      const d = flatDist(player.pos(), run.claim);
      if (nav.failed()) return finish(false, `path to the claim spot failed at ${fmt(player.pos())}`);
      if ((nav.finished() || d < CLAIM_ARRIVAL) && player.onGround() && Math.hypot(player.motionX(), player.motionZ()) < SETTLED_SPEED) {
        nav.stop();
        player.resetWASD();
        if (d > 1.2) return finish(false, `walk to the claim spot ended ${d.toFixed(2)} away`);
        return enter("look");
      }
      if (elapsed() > CLAIM_WALK_TIMEOUT_MS) finish(false, `never reached the claim spot (${d.toFixed(2)} away)`);
    },

    look() {
      if (run.stepTicks === 1) {
        rotation.generalRotateToYawPitch(run.claimYaw, run.claimPitch);
        run.lookAt = Date.now();
      }
      // the rotation engine can report done on the tick a target is set, so give it 0.1s first
      if (Date.now() - run.lookAt < 100 || !rotation.generalIsDone()) {
        if (elapsed() > 3000) finish(false, "claim rotation never finished");
        return;
      }
      enter("claim");
    },

    claim() {
      if (run.claimedAt) {
        const got = tracer.chatSince(run.claimedAt, CRYSTAL_CLAIMED) || tracer.chatSince(run.claimedAt, CRYSTAL_ALREADY);
        if (got) {
          tracer.log("CLAIM", `"${got.text}" after ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
          run.crystalDone = true;
          return decide();
        }
      }
      if (Date.now() < run.nextClick) return;
      const refused = run.claimedAt && tracer.chatSince(run.claimedAt, CRYSTAL_REFUSED);
      if (refused && Date.now() - run.claimedAt > CLAIM_PATIENCE_MS) return finish(false, `crystal not earned ("${refused.text}"), a keeper hand-in didn't count`);
      if (run.clicks >= CLAIM_CLICKS) return finish(false, `clicked the crystal ${run.clicks}x, no claim message (check chat)`);
      const block = player.mouseOverBlock();
      const ok = player.leftClick();
      run.clicks++;
      if (!run.claimedAt) run.claimedAt = Date.now();
      tracer.log("CLAIM", `left click #${run.clicks} ok=${ok} block=${block ? `${fmtB(block)} ${world.blockAt(block.x, block.y, block.z)}` : "none"}${refused ? " (after a refusal)" : ""}`);
      run.nextClick = Date.now() + (refused ? rand(900, 1200) : rand(400, 550));
    },

    toNucleus() {
      if (run.stepTicks === 1) run.travel = newTravel({ ...run.nucleus }, null, NUCLEUS_TIMEOUT_MS);
      const n = run.nucleus;
      const done = travelTick(() => flatDist(player.pos(), { x: n.x + 0.5, z: n.z + 0.5 }) <= NUCLEUS_ARRIVAL && Math.abs(player.y() - (n.y + 1)) < 2 && player.onGround());
      if (done === true) finish(true, `Jade crystal done and back in the nucleus in ${((Date.now() - run.startedAt) / 1000).toFixed(1)}s (${run.treasures} treasure(s) dug)`);
    },
  };

  // hunt phases ------------------------------------------------------------------------------------------------
  const HUNT = {
    settle(h) {
      player.resetWASD();
      const still = player.onGround() && Math.hypot(player.motionX(), player.motionZ()) < SETTLED_SPEED;
      h.settled = still ? h.settled + 1 : 0;
      if (h.settled < SETTLED_TICKS) return;
      h.settledAt = Date.now();
      h.phase = "read";
    },

    read(h) {
      const r = tracer.reading();
      if (!r || r.ms < h.settledAt + READ_DELAY_MS) {
        if (Date.now() - h.settledAt > READ_TIMEOUT_MS) return finish(false, "no TREASURE reading on the action bar (is the Metal Detector held, and are you in the Mines of Divan?)");
        return;
      }
      h.reads++;
      const feet = player.pos();
      let cands = solver.matching(run.center, feet, r.d, run.opened, 0);
      if (!cands.length) cands = solver.matching(run.center, feet, r.d, run.opened, 1);
      const before = h.candidates.length;
      if (before) {
        const keep = new Set(cands.map(solver.key));
        const both = h.candidates.filter((b) => keep.has(solver.key(b)));
        // nothing in common means the treasure moved (or the old set was wrong): start over from this reading
        h.candidates = both.length ? both : cands;
      } else {
        h.candidates = cands;
      }
      tracer.log("HUNT", `reading ${r.d}m at ${fmt(feet)}: ${cands.length} match, ${before} -> ${h.candidates.length} candidate(s)`
        + (h.candidates.length <= 4 ? ` ${h.candidates.map(fmtB).join(" ")}` : ""));
      if (!h.candidates.length) {
        if (++h.emptyReads >= EMPTY_READS) return finish(false, `${h.emptyReads} readings matched none of the known treasure spots (is the mines centre right? centre ${fmtB(run.center)})`);
        return moveTo(h, reposition(), "no match, trying from another spot", 2);
      }
      h.emptyReads = 0;
      const p = player.pos();
      const target = h.candidates.slice().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      moveTo(h, target, h.candidates.length === 1 ? "treasure" : "probe", TREASURE_ARRIVAL);
    },

    go(h) {
      const t = h.goal;
      const d = Math.hypot(player.x() - (t.x + 0.5), player.z() - (t.z + 0.5));
      if (nav.failed()) {
        tracer.log("WARN", `nav to ${fmtB(t)} failed at ${fmt(player.pos())}`);
        if (h.candidates.length === 1) run.opened.add(solver.key(t));
        h.candidates = h.candidates.filter((b) => solver.key(b) !== solver.key(t));
        h.phase = "settle";
        return;
      }
      // several candidates: stop partway and re-read, the next reading usually leaves one
      if (h.candidates.length > 1 && flatDist(player.pos(), h.goalFrom) >= PROBE_STEP) {
        nav.stop();
        h.phase = "settle";
        return;
      }
      if (nav.finished() || d <= TREASURE_ARRIVAL) {
        nav.stop();
        if (h.candidates.length === 1 && d <= TREASURE_ARRIVAL + 1) {
          h.phase = "dig";
          h.digAt = Date.now();
          h.nextClick = 0;
          h.clicks = 0;
          tracer.log("HUNT", `on the treasure spot ${fmtB(t)} at ${fmt(player.pos())}, block ${world.blockAt(t.x, t.y, t.z)}`);
        } else {
          h.phase = "settle";
        }
      }
    },

    // standing on it normally finds it; if a chest shows up instead, click it
    dig(h) {
      player.resetWASD();
      const t = h.goal;
      if (Date.now() >= h.nextClick && h.clicks < 3) {
        const chest = nearbyChest(t);
        if (chest) {
          rotation.generalRotateToVec(chest.x + 0.5, chest.y + 0.5, chest.z + 0.5);
          if (rotation.generalIsDone()) {
            const ok = player.rightClick();
            h.clicks++;
            h.nextClick = Date.now() + rand(DIG_CLICK_GAP_MS[0], DIG_CLICK_GAP_MS[1]);
            tracer.log("HUNT", `right click #${h.clicks} on the chest at ${fmtB(chest)} ok=${ok}`);
          }
        }
      }
      if (Date.now() - h.digAt < DIG_WAIT_MS) return;
      h.digTries++;
      tracer.log("WARN", `no treasure message ${DIG_WAIT_MS}ms after reaching ${fmtB(t)} (try ${h.digTries}), re-reading`);
      if (h.digTries >= DIG_TRIES) {
        run.opened.add(solver.key(t));
        h.candidates = [];
        h.digTries = 0;
      }
      h.phase = "settle";
    },
  };

  function moveTo(h, b, why, range) {
    h.goal = b;
    h.goalFrom = player.pos();
    const target = { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 };
    const started = nav.walkTo(target, { arrivalRange: range });
    tracer.log("HUNT", `walking to ${fmtB(b)} (${why}) ${flatDist(player.pos(), target).toFixed(1)} blocks, started=${started}`);
    if (!started) {
      if (h.candidates.length === 1) run.opened.add(solver.key(b));
      h.candidates = h.candidates.filter((c) => solver.key(c) !== solver.key(b));
      h.phase = "settle";
      return;
    }
    h.phase = "go";
  }

  // a standable floor block a few blocks off, for a reading from a fresh angle
  function reposition() {
    const p = player.blockPos();
    const a = Math.random() * Math.PI * 2;
    const pt = { x: Math.floor(p.x + Math.cos(a) * REPOSITION), y: Math.floor(p.y) - 1, z: Math.floor(p.z + Math.sin(a) * REPOSITION) };
    return pickStand(pt, 3) || pt;
  }

  function nearbyChest(t) {
    for (let dx = -2; dx <= 2; dx++) for (let dy = -1; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) {
      if (/chest/.test(world.blockAt(t.x + dx, t.y + dy, t.z + dz))) return { x: t.x + dx, y: t.y + dy, z: t.z + dz };
    }
    return null;
  }

  // the crystal's hitbox is a cluster of barriers; SkyHanni's base point is its max corner
  function locateCrystal() {
    const top = solver.add(run.center, solver.CRYSTAL_MAX_CORNER);
    let hit = null;
    for (let dx = 0; dx >= -2 && !hit; dx--) for (let dy = 0; dy >= -2 && !hit; dy--) for (let dz = 0; dz >= -2 && !hit; dz--) {
      if (/barrier/.test(world.blockAt(top.x + dx, top.y + dy, top.z + dz))) hit = { x: top.x + dx, y: top.y + dy, z: top.z + dz };
    }
    if (!hit) return null;
    const isB = (x, y, z) => /barrier/.test(world.blockAt(x, y, z));
    const max = { ...hit }, min = { ...hit };
    for (let i = 0; i < 6 && isB(max.x + 1, max.y, max.z); i++) max.x++;
    for (let i = 0; i < 6 && isB(max.x, max.y + 1, max.z); i++) max.y++;
    for (let i = 0; i < 6 && isB(max.x, max.y, max.z + 1); i++) max.z++;
    for (let i = 0; i < 6 && isB(min.x - 1, min.y, min.z); i++) min.x--;
    for (let i = 0; i < 6 && isB(min.x, min.y - 1, min.z); i++) min.y--;
    for (let i = 0; i < 6 && isB(min.x, min.y, min.z - 1); i++) min.z--;
    return { x: (min.x + max.x + 1) / 2, y: (min.y + max.y + 1) / 2, z: (min.z + max.z + 1) / 2, min, max };
  }

  function lookFrom(stand, target) {
    const eye = { x: stand.x, y: stand.y + 1.62, z: stand.z };
    const dx = target.x - eye.x, dy = target.y - eye.y, dz = target.z - eye.z;
    const flat = Math.hypot(dx, dz);
    return {
      yaw: ((Math.atan2(-dx, dz) * 180 / Math.PI) % 360 + 360) % 360,
      pitch: -Math.atan2(dy, flat) * 180 / Math.PI,
      dist: Math.hypot(dx, dy, dz),
    };
  }

  // nearest standable block whose eye is within reach of the crystal centre and sees it
  function claimSpotNear(crystal) {
    const p = player.pos();
    let best = null;
    const cx = Math.floor(crystal.x), cz = Math.floor(crystal.z);
    for (let dx = -CLAIM_SEARCH; dx <= CLAIM_SEARCH; dx++) for (let dz = -CLAIM_SEARCH; dz <= CLAIM_SEARCH; dz++) {
      for (let dy = -6; dy <= 2; dy++) {
        const x = cx + dx, y = Math.floor(crystal.y) + dy, z = cz + dz;
        if (!standable(x, y, z)) continue;
        const spot = { x: x + 0.5, y: y + 1, z: z + 0.5 };
        const look = lookFrom(spot, crystal);
        if (look.dist > CRYSTAL_REACH) continue;
        const hit = world.raytraceFrom({ x: spot.x, y: spot.y + 1.62, z: spot.z }, crystal);
        if (hit && hit.type === "BLOCK" && hit.block && !/barrier/.test(world.blockAt(hit.block.x, hit.block.y, hit.block.z))) continue;
        const cost = look.dist + flatDist(p, spot) * 0.05;
        if (!best || cost < best.cost) best = { ...spot, cost };
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  return {
    running: () => run !== null,
    hunt: () => (run && run.step === "hunt" && run.h ? run.h : null),

    start() {
      if (run) return;
      tracer.start("mines of divan run");
      const center = getCenter();
      if (!center) return finishEarly("Mines of Divan not found yet, get one of its Keepers loaded first");
      const det = detector();
      const items = TYPES.filter((t) => findItem(ITEMS[t]).anywhere > 0);
      const nucleus = getNucleus();
      tracer.log("SETUP", `centre=${JSON.stringify(center)} detectorSlot=${det.hotbar} detectorAnywhere=${det.anywhere} carrying=[${items.join(",")}] `
        + `nucleus=${nucleus ? fmtB(nucleus) : "not saved"} claimSpot=${getClaimSpot() ? "saved" : "auto"} from ${fmt(player.pos())}`);
      if (det.anywhere > 0 && det.hotbar < 0) return finishEarly("move the Metal Detector into your hotbar");
      run = {
        step: null, center, nucleus, done: {}, allDone: false, crystalDone: false, opened: new Set(), treasures: 0,
        keeper: null, keeperEntity: null, purpose: null, walkingToEntity: false, tries: 0, clickedAt: 0, aimedAt: 0, walkAt: 0,
        detectorSlot: det.hotbar, h: null, travel: null, crystal: null, claim: null, claimYaw: 0, claimPitch: 0, lookAt: 0,
        claimedAt: 0, clicks: 0, nextClick: 0, startedAt: Date.now(),
      };
      if (!nucleus) say("§eno nucleus spot saved, the run will stop at the crystal instead of travelling back");
      if (inMines()) decide();
      else enter("travel");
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
