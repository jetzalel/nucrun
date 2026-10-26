// full jungle phase: from anywhere in the temple, hand the Jungle Key to the door guardian the waypoints were
// placed from, etherwarp to green then orange, then hand over to the skip (which ends with the crystal)
const createTravel = require("./travel");
const createRunStats = require("./runstat");
const { createLocate } = require("./locate");
const { createItemGrab } = require("./grab");
const temple = require("./temple");
// polinex's structure scanner name for the temple (feature list: "Jungle Temple")
const STRUCTURE = /jungle temple/i;
const GUARDIAN_NAME = /door guardian/i;
const GUARDIAN_SEARCH = 96;
// guardian mob and its nametag stand both match by name; 4 blocks apart counts as the same guardian
const SAME_GUARDIAN_DIST_SQ = 16;
const KEY_MATCH = /jungle[ _]key/i;
const KEY_ACCEPTED = /jungle key!? ?i will open the door|i will open the door/i;
// the key was already handed in this lobby: "[NPC] Kalhuiki Door Guardian: The door is open, go in!" (chat mods
// may append "(x3)"); counts as accepted, and is the only way through without a key in the hotbar
const DOOR_OPEN = /the door is open,? go in/i;
const GUARDIAN_REACH = 2.8;
const GUARDIAN_WALK_TIMEOUT_MS = 20000;
const KEY_TRIES = 3;
const KEY_CONFIRM_MS = 1500;
const KEY_MOVE_TIMEOUT_MS = 2000;
const CROSSHAIR_WAIT_MS = 600;
const WARP_ARRIVAL = 1.5;
// green and orange sit just outside the temple's no-teleport border, but standing inside it (at the guardian) the
// server answers every warp with "You cannot use this item here!". so a failed warp walks WARP_STEP blocks toward the
// waypoint and tries again, WARP_STEPS times, then walks the whole way there
const NO_WARP = /you cannot use this item here/i;
const WARP_TRY_MS = 8000;
const WARP_STEP = 4;
const WARP_STEPS = 2;
const WARP_STEP_MS = 3000;
const WARP_BUDGET_MS = 400;
const WALK_TIMEOUT_MS = 30000;
// the server won't teleport anyone into the temple. its flat box from the guardian origin, fitted to every entry line
// and refused warp logged over 10 lobbies (temples all face the same way); the trip there walks the last NO_WARP_RANGE
// blocks outside it too, plain walk only, and warps no further than that
const TEMPLE_BOX = { x0: -8, x1: 74, z0: -48, z1: 62 };
const NO_WARP_RANGE = 6;
const WARP_GAP_MS = [150, 300];

const templeRange = (o) => ({
  name: "the jungle temple",
  x0: o.x + TEMPLE_BOX.x0 - NO_WARP_RANGE, x1: o.x + TEMPLE_BOX.x1 + NO_WARP_RANGE,
  z0: o.z + TEMPLE_BOX.z0 - NO_WARP_RANGE, z1: o.z + TEMPLE_BOX.z1 + NO_WARP_RANGE,
});
const rand = (a, b) => a + Math.random() * (b - a);
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// see walk() / walkFailed()
const WALK_SETTLE_MS = 250;
const WALK_RETRIES = 1;

// opts.grab: { item, on(), amount(), slot() }, the Jungle Grabber settings
module.exports = function createRunner(tracer, skip, getWaypoints, onEnd, opts = {}) {
  const stats = createRunStats({ tag: "[JTS]", title: "Jungle Run" });
  temple.attach(tracer.log);
  let run = null;
  // started before the guardians were logged: travelling to the structure scanner's temple until they are
  let locating = null;
  // the item grabber at the nucleus, before the run (or its locating trip) starts
  let grabbing = null;
  let movingKey = null;

  function say(msg) {
    script.chat(`§bJungle Run: §f${msg}`);
    tracer.log("RUN", msg);
  }

  // nav.failed() can still hold the previous walk's result for a tick or two after a new walkTo (precursor stopped
  // 0.4s into a slab walk that worked fine the next run), and a real miss often works on a second ask: a failure only
  // counts once the walk has settled, and the same walk is asked for again once before the run gives up
  function walk(target, options) {
    run.walk = { target, options, at: Date.now(), retries: 0 };
    return nav.walkTo(target, options);
  }

  const walkSettled = () => !run.walk || Date.now() - run.walk.at >= WALK_SETTLE_MS;
  // nav.finished() has the same stale tick or two as failed()
  const walkDone = () => !!run.walk && walkSettled() && nav.finished();

  function walkFailed() {
    const w = run && run.walk;
    if (!w || Date.now() - w.at < WALK_SETTLE_MS || !nav.failed()) return false;
    if (w.retries >= WALK_RETRIES) return true;
    w.retries++;
    w.at = Date.now();
    nav.stop();
    const ok = nav.walkTo(w.target, w.options);
    tracer.log("WARN", `nav failed toward ${fmt(w.target)} from ${fmt(player.pos())}, asking again (retry ${w.retries}) started=${ok}`);
    return !ok;
  }

  // a failed step goes back to an earlier one (RECOVER) instead of ending the run, within runstat.js's budget;
  // stops the player or the game caused, and missing items, never retry
  const RECOVER = {
    findGuardian: { to: "findGuardian", reset: () => ({}) },
    toGuardian: { to: "findGuardian", reset: () => ({ walk: null }) },
    giveKey: { to: "toGuardian", reset: () => ({ keyTries: 0, keyClickedAt: 0, aimedAt: 0, walk: null }) },
    warpGreen: { to: "warpGreen", reset: () => ({ warp: null }) },
    warpOrange: { to: "warpOrange", reset: () => ({ warp: null }) },
  };

  function recover(reason) {
    const r = RECOVER[run.step];
    if (!r || run.noRetry || !stats.canRecover(reason)) return false;
    const from = run.step;
    stats.recover(from, r.to, reason);
    say(`§e${reason}; retrying from ${r.to} (${stats.recoveries()}/${stats.max})`);
    if (run.trip) run.trip.stop();
    run.trip = null;
    nav.stop();
    etherwarp.stop();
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
    nav.stop();
    etherwarp.stop();
    rotation.generalStopRotation();
    player.resetWASD();
    say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
    if (!ok) tracer.stop(reason);
    stats.end(ok, reason);
    run = null;
    onEnd(ok);
  }

  function enter(step) {
    stats.step(step);
    run.step = step;
    run.stepAt = Date.now();
    run.stepTicks = 0;
    say(`step ${step}`);
  }

  const elapsed = () => Date.now() - run.stepAt;
  const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

  // the waypoint may be the block to land on or the air above it, same as the skip's red check
  function landingBlock(wp) {
    return world.isSolid(wp) ? wp : { x: wp.x, y: wp.y - 1, z: wp.z };
  }

  // the mob itself, not its nametag stand: lowest match near the guardian the waypoints were measured from
  function findGuardian(origin) {
    let best = null;
    for (const e of entity.near(GUARDIAN_SEARCH)) {
      if (e.player || !GUARDIAN_NAME.test(util.stripColor(e.name || ""))) continue;
      if ((e.x - (origin.x + 0.5)) ** 2 + (e.z - (origin.z + 0.5)) ** 2 >= SAME_GUARDIAN_DIST_SQ) continue;
      if (!best || e.y < best.y) best = e;
    }
    return best;
  }

  // name or skyblock id, any colour codes; slots 0-8 are the hotbar
  function findKey() {
    const found = [];
    for (let slot = 0; slot < 36; slot++) {
      const it = player.itemInfo(slot);
      if (it && (KEY_MATCH.test(util.stripColor(it.name || "")) || KEY_MATCH.test(it.id || ""))) found.push(slot);
    }
    return { hotbar: found.find((s) => s < 9) ?? -1, inventory: found.find((s) => s >= 9) ?? -1, anywhere: found.length };
  }

  function hotbarNames() {
    const names = [];
    for (let slot = 0; slot < 9; slot++) {
      const it = player.itemInfo(slot);
      names.push(`${slot}:${it ? `"${util.stripColor(it.name || "")}"/${it.id || "-"}` : "empty"}`);
    }
    return names.join(" ");
  }

  function crosshairOnGuardian() {
    const e = entity.mouseOver();
    return e && (e.id === run.guardian.id || GUARDIAN_NAME.test(util.stripColor(e.name || "")));
  }

  const STEPS = {
    // 1. walk next to the guardian
    // 0. guardian out of sight (entities only load nearby): shared nuc run travel (travel.js) toward where it stands
    // until it shows up, which also covers starting from the nucleus
    findGuardian() {
      if (run.stepTicks % 5 === 1) {
        const g = findGuardian(run.origin);
        if (g) {
          if (run.trip) run.trip.stop();
          run.trip = null;
          nav.stop();
          run.guardian = g;
          tracer.log("GUARDIAN", `spotted ${g.id} at ${fmt(g)} from ${fmt(player.pos())}`);
          return enter("toGuardian");
        }
      }
      if (!run.trip) {
        const o = run.origin;
        const target = { x: o.x + 0.5, y: o.y, z: o.z + 0.5 };
        tracer.log("GUARDIAN", `not in sight, travelling toward its spot ${fmt(target)}`);
        run.trip = createTravel({
          log: tracer.log,
          walk: target,
          walkRange: 2,
          landing: () => ({ x: o.x, y: o.y - 1, z: o.z }),
          distance: () => flatDist(player.pos(), target),
          arrived: () => flatDist(player.pos(), target) <= 2 && player.onGround(),
          // blend up to the range around the temple, plain walk inside it (user); green/orange after the key are unaffected
          noWarpZone: templeRange(o),
        });
        run.trip.begin();
      }
      const res = run.trip.tick();
      if (res === "moving") return;
      run.trip.stop();
      run.trip = null;
      finish(false, res === "arrived" ? "reached the guardian's spot but no guardian there" : `couldn't get to the guardian's spot: ${res}`);
    },

    toGuardian() {
      const g = entity.byId(run.guardian.id) || run.guardian;
      const d = Math.hypot(player.x() - g.x, player.z() - g.z);
      if (run.stepTicks === 1) {
        const stand = entity.standingPosOf(g.id);
        const target = stand ? { x: stand.x + 0.5, y: stand.y + 1, z: stand.z + 0.5 } : { x: g.x, y: g.y, z: g.z };
        const started = d <= GUARDIAN_REACH || walk(target, { arrivalRange: GUARDIAN_REACH - 0.5, endLook: { x: g.x, y: g.y + 1.5, z: g.z } });
        tracer.log("GUARDIAN", `${g.id}:"${util.stripColor(g.name || "")}" at ${fmt(g)}, walking from ${d.toFixed(1)} blocks, started=${started}`);
        if (!started) return finish(false, "no path to the door guardian");
        return;
      }
      if (d <= GUARDIAN_REACH && (walkDone() || run.stepTicks > 2)) {
        nav.stop();
        player.resetWASD();
        return enter("giveKey");
      }
      if (walkFailed()) return finish(false, `path to the guardian failed, ${d.toFixed(1)} blocks away`);
      if (walkDone() && d > GUARDIAN_REACH) return finish(false, `nav stopped ${d.toFixed(1)} blocks from the guardian`);
      if (elapsed() > GUARDIAN_WALK_TIMEOUT_MS) finish(false, `never reached the guardian (${d.toFixed(1)} blocks away)`);
    },

    // 2. hold the key, face the guardian, right click it; entity.interact if the crosshair won't land on it
    giveKey() {
      if (run.keyClickedAt && tracer.chatSince(run.keyClickedAt, KEY_ACCEPTED)) {
        tracer.log("KEY", `accepted: "${tracer.chatSince(run.keyClickedAt, KEY_ACCEPTED).text}"`);
        return enter("warpGreen");
      }
      const open = run.keyClickedAt && tracer.chatSince(run.keyClickedAt, DOOR_OPEN);
      if (open) {
        tracer.log("KEY", `door already open, skipping the key: "${open.text}"`);
        return enter("warpGreen");
      }
      if (run.keyClickedAt && Date.now() - run.keyClickedAt < KEY_CONFIRM_MS) return;
      // no key: one click to see whether the door is already open, nothing to hand over after that
      if (run.keySlot < 0 && run.keyTries >= 1) return finish(false, "no Jungle Key in the hotbar and the guardian didn't say the door is open");
      if (run.keyTries >= KEY_TRIES) return finish(false, `guardian never took the key after ${run.keyTries} tries`);
      if (run.keySlot >= 0 && player.heldItemSlot() !== run.keySlot) {
        player.setHeldItemSlot(run.keySlot);
        return;
      }
      const g = entity.byId(run.guardian.id) || run.guardian;
      if (!run.aimedAt) {
        const pt = entity.visiblePointOn(g.id) || { x: g.x, y: g.y + 1.4, z: g.z };
        rotation.generalRotateToVec(pt.x, pt.y, pt.z);
        run.aimedAt = Date.now();
        tracer.log("KEY", `facing guardian at ${fmt(pt)}`);
        return;
      }
      if (!rotation.generalIsDone() && Date.now() - run.aimedAt < 2000) return;
      const onIt = crosshairOnGuardian();
      if (!onIt && Date.now() - run.aimedAt < CROSSHAIR_WAIT_MS) return;
      if (onIt && !player.rightClick()) return;
      run.keyTries++;
      run.keyClickedAt = Date.now();
      run.aimedAt = 0;
      if (onIt) {
        tracer.log("KEY", `right click #${run.keyTries} on the guardian held="${player.heldItemName()}"`);
      } else {
        const ok = entity.interact(g.id);
        tracer.log("KEY", `crosshair not on the guardian, entity.interact #${run.keyTries} ok=${ok}`);
      }
    },

    // 3/4. polinex etherwarp pathfinder to green, then orange; pathfindTo is called every tick until it reports arrival
    warpGreen() {
      // the guardian stands inside the temple's no-teleport zone, so green always starts with a 4-block step out
      warpStep(run.green, "green", "warpOrange", true);
    },
    warpOrange() {
      warpStep(run.orange, "orange", "skip");
    },

    // 5. hand over to the skip, which starts from the orange block
    skip() {
      if (Date.now() < run.skipAt) return;
      const wp = getWaypoints();
      say(`at orange after ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s, starting the skip`);
      stats.end(true, "handed to the skip");
      run = null;
      onEnd(true);
      skip.start(wp);
    },
  };

  // a few blocks toward the waypoint, at our height (nav finds the floor), then warp
  function stepToward(w, p, block, why) {
    const d = Math.max(flatDist(p, { x: block.x + 0.5, z: block.z + 0.5 }), 0.001);
    // aimed a little past the step so nav's arrival range doesn't stop it short
    const k = Math.min(WARP_STEP + 0.5, d) / d;
    const target = { x: p.x + (block.x + 0.5 - p.x) * k, y: p.y, z: p.z + (block.z + 0.5 - p.z) * k };
    const started = nav.walkTo(target, { arrivalRange: 0.5 });
    tracer.log("WARP", `${w.name}: ${why}, walking ${WARP_STEP} blocks toward it to ${fmt(target)} started=${started}`);
    Object.assign(w, { phase: "step", at: Date.now(), ticks: 0, from: { x: p.x, z: p.z } });
  }

  // stepFirst: walk WARP_STEP blocks toward the waypoint before the first warp, not only after a failed one (user)
  function warpStep(block, name, next, stepFirst) {
    const w = run.warp && run.warp.name === name ? run.warp : (run.warp = { name, tries: 0, phase: stepFirst ? "first" : "warp", at: Date.now(), ticks: 0 });
    w.ticks++;
    const p = player.pos();
    if (w.phase === "first") return stepToward(w, p, block, `stepping out first (from ${fmt(p)}, ${flatDist(p, block).toFixed(1)} out)`);
    const onTarget = flatDist(p, { x: block.x + 0.5, z: block.z + 0.5 }) < WARP_ARRIVAL && Math.abs(p.y - (block.y + 1)) < 1.2;
    const arrive = (how) => {
      etherwarp.stop();
      nav.stop();
      if (run.trip) run.trip.stop();
      run.trip = null;
      tracer.log("WARP", `${name}: arrived at ${fmt(player.pos())} (${how}) after ${(elapsed() / 1000).toFixed(2)}s`);
      run.skipAt = Date.now() + rand(WARP_GAP_MS[0], WARP_GAP_MS[1]);
      run.warp = null;
      return enter(next);
    };
    if (onTarget && player.onGround()) return arrive(w.phase);

    if (w.phase === "warp") {
      if (w.ticks === 1) {
        tracer.log("WARP", `${name}: try ${w.tries + 1}, etherwarp.pathfindTo landing block ${fmt(block)} from ${fmt(p)}, ${flatDist(p, block).toFixed(1)} out, reach ${etherwarp.range()}`);
      }
      if (etherwarp.pathfindTo(block.x, block.y, block.z, { budgetMs: WARP_BUDGET_MS })) return arrive("pathfindTo");
      // read before stop(), which clears both flags
      const failed = etherwarp.failed(), pathfindFailed = etherwarp.pathfindFailed();
      const blocked = tracer.chatSince(w.at, NO_WARP);
      const why = blocked ? "server: You cannot use this item here!" : failed || pathfindFailed ? `failed=${failed}, pathfindFailed=${pathfindFailed}` : Date.now() - w.at > WARP_TRY_MS ? `no arrival in ${WARP_TRY_MS / 1000}s` : null;
      if (!why) return;
      etherwarp.stop();
      rotation.pathFindStopRotation();
      player.resetWASD();
      w.tries++;
      if (w.tries <= WARP_STEPS) return stepToward(w, p, block, `warp ${w.tries} failed at ${fmt(p)} (${why})`);
      tracer.log("WARP", `${name}: warp ${w.tries} failed at ${fmt(p)} (${why}), walking the rest of the way`);
      const stand = { x: block.x + 0.5, y: block.y + 1, z: block.z + 0.5 };
      run.trip = createTravel({
        log: tracer.log,
        walk: stand,
        walkRange: 1,
        landing: () => block,
        distance: () => flatDist(player.pos(), stand),
        arrived: () => player.onGround() && flatDist(player.pos(), stand) < WARP_ARRIVAL && Math.abs(player.y() - stand.y) < 1.2,
        noEtherwarp: true,
      });
      run.trip.begin();
      Object.assign(w, { phase: "walk", at: Date.now(), ticks: 0 });
      return;
    }

    if (w.phase === "step") {
      const moved = flatDist(p, w.from);
      // failed() can still hold the previous walk's result for a tick or two after a new walkTo
      const settled = w.ticks > 3;
      const done = moved >= WARP_STEP - 0.2 || (settled && (nav.finished() || nav.failed())) || Date.now() - w.at > WARP_STEP_MS;
      if (!done) return;
      tracer.log("WARP", `${name}: walked ${moved.toFixed(1)} blocks to ${fmt(p)}${settled && nav.failed() ? " (nav failed, warping from here anyway)" : ""}`);
      nav.stop();
      player.resetWASD();
      Object.assign(w, { phase: "warp", at: Date.now(), ticks: 0 });
      return;
    }

    // walk: the whole way on foot after every warp failed
    const res = run.trip.tick();
    if (res === "arrived") return arrive("walked");
    if (res !== "moving") return finish(false, `couldn't warp or walk to ${name} from ${fmt(p)}: ${res}`);
    if (Date.now() - w.at > WALK_TIMEOUT_MS) finish(false, `walking to ${name} timed out at ${fmt(p)}`);
  }

  const api = {
    draw: () => stats.draw(),
    running: () => run !== null || locating !== null || grabbing !== null || movingKey !== null,

    start() {
      if (run || locating || grabbing || movingKey) return;
      const wp = getWaypoints();
      tracer.start("jungle run", wp ? wp.red : null);
      // the grab comes before anything moves; the stats go live for it, so a start after it skips it
      if (opts.grab && opts.grab.on() && !stats.active()) {
        const gr = opts.grab;
        grabbing = createItemGrab({ log: tracer.log, item: gr.item, amount: gr.amount(), slot: gr.slot() - 1 });
        stats.begin();
        stats.step("fetch");
        grabbing.begin();
        return;
      }
      if (!wp) {
        // check what the run will need before a trip across the lobby
        if (player.etherwarpSlot() < 0) return finishEarly("no etherwarp item in your hotbar");
        const tripAt = Date.now();
        const l = createLocate({ log: tracer.log, match: STRUCTURE, what: "the Door Guardians", ready: () => getWaypoints() !== null, noEtherwarp: () => temple.inside(tripAt) });
        if (!l.begin()) return finishEarly("no waypoints placed yet and Polinex's structure scanner hasn't found the Jungle Temple (turn its scanner on, or get near the guardians)");
        locating = l;
        say("guardians not logged yet, heading for the temple the structure scanner found");
        return;
      }
      const key = findKey();
      const keySlot = key.hotbar;
      const etherSlot = player.etherwarpSlot();
      const guardian = findGuardian(wp.origin);
      tracer.log("SETUP", `origin=${JSON.stringify(wp.origin)} green=${JSON.stringify(wp.green)} orange=${JSON.stringify(wp.orange)} keySlot=${keySlot} keysAnywhere=${key.anywhere} etherwarpSlot=${etherSlot} guardian=${guardian ? `${guardian.id}@${fmt(guardian)}` : "not in sight"} from ${fmt(player.pos())}`);
      // the door may already be open (key handed in earlier this lobby), so no key isn't a reason to stop yet
      if (keySlot < 0) {
        tracer.log("SETUP", `hotbar: ${hotbarNames()}`);
        if (key.inventory >= 0) {
          const rodSlot = player.fishingRodSlot();
          let slot = -1;
          for (let i = 0; i < 9; i++) if (!player.itemInfo(i)) { slot = i; break; }
          if (slot < 0) {
            const preferred = opts.grab ? opts.grab.slot() - 1 : 6;
            slot = preferred !== etherSlot && preferred !== rodSlot ? preferred : -1;
          }
          if (slot < 0) for (let i = 8; i >= 0; i--) if (i !== etherSlot && i !== rodSlot) { slot = i; break; }
          if (slot < 0) return finishEarly("move the Jungle Key into your hotbar");
          tracer.log("SETUP", `moving Jungle Key from inventory ${key.inventory} to hotbar ${slot}`);
          const move = { ok: null, from: key.inventory, slot, at: Date.now(), closedAt: 0, sentAt: 0 };
          movingKey = move;
          if (player.isGuiOpen()) {
            inventory.close();
            move.closedAt = Date.now();
          } else {
            move.sentAt = Date.now();
            inventory.moveToHotbar(move.from, move.slot, (ok) => { if (movingKey === move) move.ok = ok; });
          }
          return;
        }
        say("no Jungle Key in the hotbar, checking whether the door is already open");
      }
      if (etherSlot < 0) return finishEarly("no etherwarp item in your hotbar");
      run = {
        step: null, keySlot, guardian, origin: wp.origin, trip: null, keyTries: 0, keyClickedAt: 0, aimedAt: 0, skipAt: 0, startedAt: Date.now(),
        green: landingBlock(wp.green), orange: landingBlock(wp.orange),
      };
      if (!stats.active()) stats.begin();
      tracer.log("SETUP", `landing blocks green=${fmt(run.green)} ${world.blockAt(run.green.x, run.green.y, run.green.z)}, orange=${fmt(run.orange)} ${world.blockAt(run.orange.x, run.orange.y, run.orange.z)}`);
      enter(guardian ? "toGuardian" : "findGuardian");
    },

    abort(reason) {
      if (movingKey) {
        movingKey = null;
        return finishEarly(`stopped: ${reason}`);
      }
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
      if (movingKey) {
        const move = movingKey;
        if (!move.sentAt) {
          if (Date.now() - move.at >= KEY_MOVE_TIMEOUT_MS) {
            movingKey = null;
            return finishEarly("move the Jungle Key into your hotbar (screen stayed open)");
          }
          if (player.isGuiOpen()) {
            inventory.close();
            move.closedAt = Date.now();
            return;
          }
          if (Date.now() - move.closedAt < 100) return;
          move.sentAt = Date.now();
          inventory.moveToHotbar(move.from, move.slot, (ok) => { if (movingKey === move) move.ok = ok; });
          return;
        }
        if (move.ok === null && Date.now() - move.sentAt >= KEY_MOVE_TIMEOUT_MS) move.ok = false;
        if (movingKey.ok === null) return;
        const ok = movingKey.ok;
        movingKey = null;
        if (!ok || findKey().hotbar < 0) return finishEarly("move the Jungle Key into your hotbar");
        return api.start();
      }
      if (grabbing) {
        const res = grabbing.tick();
        if (!res) return;
        grabbing.stop();
        grabbing = null;
        // a failed grab still starts the run: its own item check says what's missing
        if (res.why) say(`§e${res.why}`);
        return api.start();
      }
      if (locating) {
        if (player.health() < 10) {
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
      if (player.health() < 10) return finish(false, `health down to ${player.health().toFixed(1)}`);
      STEPS[run.step]();
    },
  };
  return api;

  function finishEarly(reason) {
    script.chat(`§bJungle Run: §c${reason}`);
    tracer.stop(reason);
    if (!stats.active()) stats.begin();
    stats.end(false, reason);
    onEnd(false);
  }
};
