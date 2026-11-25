// full jungle phase: from anywhere in the temple, hand the Jungle Key to the door guardian the waypoints were
// placed from, etherwarp to green then orange, then hand over to the skip (which ends with the crystal)
const createTravel = require("./travel");
// the module's own walks and planner warps, planned off the game thread (see walker.js)
const walker = require("./walker");
const createRunStats = require("./runstat");
const { createLocate } = require("./locate");
const { createItemGrab } = require("./grab");
const temple = require("./temple");
const zones = require("./zones");
const { createWaysIn } = require("./waysin");
const createGrapple = require("./grapple");
const createStrides = require("./strides");
// polinex's structure scanner name for the temple (feature list: "Jungle Temple")
const STRUCTURE = /jungle temple/i;
const GUARDIAN_SEARCH = 96;
const GUARDIAN_SPOT = 2;
const GUARDIAN_WALK_RANGE = 24;
const GREEN_REACH = 57;
const GREEN_SPOT_SLACK = 3;
const GREEN_SPOT_BELOW = 2;
const KEY_MATCH = /jungle[ _]key/i;
const KEY_ACCEPTED = /jungle key!? ?i will open the door|i will open the door/i;
// the key was already handed in this lobby: "[NPC] Kalhuiki Door Guardian: The door is open, go in!" (chat mods
// may append "(x3)"); counts as accepted, and is the only way through without a key in the hotbar
const DOOR_OPEN = /the door is open,? go in/i;
const NOT_EARNED = /you haven't earned this crystal/i;
const AMETHYST_CLAIMED = /^\s*amethyst crystal\s*$/i;
const GUARDIAN_REACH = 2.8;
const DOOR_BLOCK = "minecraft:emerald_block";
const DOOR_FACE = { x0: -5, x1: -1, y0: 1, y1: 7, z: -2 };
const DOOR_SETTLE_MS = 1000;
const ORANGE_CORRIDOR = 25;
const ORANGE_CORRIDOR_ABOVE = 12;
const GUARDIAN_WALK_TIMEOUT_MS = 20000;
const KEY_TRIES = 3;
const KEY_CONFIRM_MS = 1500;
const KEY_MOVE_TIMEOUT_MS = 2000;
const CROSSHAIR_WAIT_MS = 600;
const WALL_PUSH_AGAIN_MS = 60000;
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
// a waypoint every warp missed and the walk reached is walked to at once for the rest of the lobby (11-04: orange
// built over, 3 failed warps ~4s each run before the same 27 block walk down)
// retried: one miss at 15:08 had orange walked (7s for 1.4) for the rest of the lobby
const WALKED_KEEP_MS = 4 * 60 * 1000;
const WALKED_NEAR = 8;
// green/orange not landable (not open, or the planner can't get onto it): a block nearby instead. z is never nearer
// the keeper than green (orange may be 1 nearer, user); x and y are free within the spread
const LANDING_SPREAD = 3;
const LANDING_Z_SLACK = { green: 0, orange: 1 };
// the skip refuses a start more than 5 from orange
const LANDING_MAX_DIST = 4.5;
const LANDING_TRIES = 3;
// the server won't teleport anyone into the temple. its flat box from the guardian origin, fitted to every entry line
// and refused warp logged over 10 lobbies (temples all face the same way); the trip there walks the last NO_WARP_RANGE
// blocks outside it too, plain walk only, and warps no further than that
const TEMPLE_BOX = { x0: -8, x1: 74, z0: -48, z1: 62 };
const NO_WARP_RANGE = 6;
// the way in is from the south at about the guardian's height: every quick walk in started 66-74 south of it and 10
// below to 1 above (11-03..11-05 logs); 09:30 warped to the low ground by the box's south-east corner, 28 below, and
// its walk in from there was 500 blocks round. the floor warps aim for, nearest the middle, outside the box's range
const APPROACH = { x: 0, y: -2, z: 71, spreadX: 8, z0: 69, z1: 76, below: 8, above: 2 };
const REFUSED_HOP_RADIUS = 2;
const WARP_GAP_MS = [150, 300];

const templeRange = (o) => ({
  name: "the jungle temple",
  x0: o.x + TEMPLE_BOX.x0 - NO_WARP_RANGE, x1: o.x + TEMPLE_BOX.x1 + NO_WARP_RANGE,
  z0: o.z + TEMPLE_BOX.z0 - NO_WARP_RANGE, z1: o.z + TEMPLE_BOX.z1 + NO_WARP_RANGE,
});
// the temple itself (no warp range round it): grapple hops only here (user 11-12)
const inTemple = (o, p) => p.x >= o.x + TEMPLE_BOX.x0 && p.x <= o.x + TEMPLE_BOX.x1 && p.z >= o.z + TEMPLE_BOX.z0 && p.z <= o.z + TEMPLE_BOX.z1;
// or the game says we're in it: walks coming in west of the box (11-23 m101DT, up to 37 west of the guardian) were in the
// temple 13s before a hop was looked for
const HOPS_NEAR = 100;
const hopsAllowed = (o, p) => inTemple(o, p) || (temple.inside() && Math.hypot(p.x - o.x, p.z - o.z) <= HOPS_NEAR);
const skewed = (a, b) => a + (b - a) * [Math.random(), Math.random(), Math.random(), Math.random()].sort((x, y) => x - y)[1];
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// see walk() / walkFailed()
const WALK_SETTLE_MS = 250;
const WALK_RETRIES = 1;

// opts.grab: { item, on(), amount(), slot() }, the Jungle Grabber settings
module.exports = function createRunner(tracer, skip, getWaypoints, onEnd, opts = {}) {
  const stats = createRunStats({ tag: "[JTS]", title: "Jungle Run" });
  temple.attach(tracer.log);
  const strides = createStrides(tracer.log, createGrapple.topIn);
  let run = null;
  let doorOpenedAt = 0;
  on("chatReceive", (message) => {
    const text = util.stripColor(message || "");
    if (KEY_ACCEPTED.test(text) || DOOR_OPEN.test(text)) doorOpenedAt = Date.now();
    else if (AMETHYST_CLAIMED.test(text) || NOT_EARNED.test(text)) doorOpenedAt = 0;
  });
  on("worldLoad", () => {
    doorOpenedAt = 0;
    walkedTo.clear();
    landedOn.clear();
    refusedHops.clear();
  });
  const walkedTo = new Map();
  // per lobby: the block a waypoint's warp really landed on, tried first next time, and the hops the server refused
  // (11-14 m206D: green's own block is air, the first tries chained through refused hops 2-4s, (331, 120, 593) always
  // landed, and every run started over)
  const landedOn = new Map();
  const refusedHops = new Map();
  const landKey = (name, b) => `${name}@${b.x},${b.y},${b.z}`;
  // flat only: a retry after a failed skip read orange a block higher (575, 82, 440 for 81) and warped 3 times again
  const walkKey = (name, b) => `${name}@${b.x},${b.z}`;
  function walkedFrom(name, b, from) {
    return (walkedTo.get(walkKey(name, b)) || []).some((e) => flatDist(e.from, from) <= WALKED_NEAR && Date.now() - e.at < WALKED_KEEP_MS);
  }
  function forgetWalk(name, b, from) {
    const key = walkKey(name, b);
    const kept = (walkedTo.get(key) || []).filter((e) => flatDist(e.from, from) > WALKED_NEAR);
    if (kept.length) walkedTo.set(key, kept);
    else walkedTo.delete(key);
  }
  function rememberWalk(name, b, from) {
    forgetWalk(name, b, from);
    const key = walkKey(name, b);
    walkedTo.set(key, [...(walkedTo.get(key) || []), { from, at: Date.now() }]);
  }
  // started before the guardians were logged: travelling to the structure scanner's temple until they are
  let locating = null;
  // the item grabber at the nucleus, before the run (or its locating trip) starts
  let grabbing = null;
  let movingKey = null;

  function say(msg) {
    script.chat(`§bJungle Run: §f${msg}`);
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
    walker.stop();
    walker.ether.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
    stopHops();
    Object.assign(run, r.reset());
    enter(r.to);
    return true;
  }

  function finish(ok, reason) {
    if (!run) return;
    if (!ok && recover(reason)) return;
    if (run.trip) run.trip.stop();
    stopHops();
    walker.stop();
    walker.ether.stop();
    rotation.generalStopRotation();
    player.resetWASD();
    say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
    if (!ok) tracer.stop(reason);
    stats.end(ok, reason);
    run = null;
    onEnd(ok);
  }

  function stopHops() {
    strides.stop();
    if (run.hops) run.hops.stop();
    run.hops = null;
  }

  function enter(step) {
    strides.stop();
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

  // the floor south of the temple warps aim for, null while it isn't loaded or nothing there is open
  // the way in that worked best for this temple (waysin.js, user 11-22)
  const waysIn = createWaysIn({ log: tracer.log, fmt, floorOk: (b) => !createTravel.unloaded(b) && createTravel.floorAt(b.x, b.y, b.z), unloaded: createTravel.unloaded });
  const bestWay = (o) => waysIn.best(o);
  const learnWay = (o, block, ms) => waysIn.learn(o, block, ms);
  // inside the no-cast zone the trip walks: the zones the trip itself keeps to, read once a second
  let castZones = null;
  function inNoCast(o, p) {
    if (!castZones || Date.now() - castZones.at > 1000) castZones = { at: Date.now(), zs: zones.forTrip({ x: o.x + 0.5, y: o.y, z: o.z + 0.5 }, { templeFallback: templeRange(o) }) };
    return !!zones.blocking(castZones.zs, p, "noCast");
  }

  function approachBlock(o) {
    if (run.approach && run.approach.o === o) return run.approach.b;
    const at = { x: o.x + APPROACH.x, y: o.y + APPROACH.y, z: o.z + APPROACH.z };
    if (createTravel.unloaded({ x: at.x, y: at.y - 1, z: at.z })) return null;
    let best = null, bd = Infinity;
    for (let dx = -APPROACH.spreadX; dx <= APPROACH.spreadX; dx++) {
      for (let z = o.z + APPROACH.z0; z <= o.z + APPROACH.z1; z++) {
        for (let y = o.y - APPROACH.below - 1; y <= o.y + APPROACH.above - 1; y++) {
          const b = { x: at.x + dx, y, z };
          if (!createTravel.floorAt(b.x, b.y, b.z)) continue;
          const d = Math.abs(dx) + Math.abs(z - at.z) + 2 * Math.abs(y + 1 - at.y);
          if (d < bd) { bd = d; best = b; }
        }
      }
    }
    tracer.log("GUARDIAN", best ? `the way in: warps aim for ${fmt(best)} south of the temple` : `no open floor south of the temple round ${fmt(at)}, warps aim for its edge`);
    run.approach = { o, b: best };
    return best;
  }

  // what the hook is pointed at on the way in: the temple entrance in front of the guardian (user 11-11)
  function entranceAim(o) {
    return { x: o.x + (DOOR_FACE.x0 + DOOR_FACE.x1) / 2 + 0.5, y: o.y + 4, z: o.z + DOOR_FACE.z + 0.5 };
  }

  const landable = (b) => world.isSolid(b) && !world.isSolid({ x: b.x, y: b.y + 1, z: b.z }) && !world.isSolid({ x: b.x, y: b.y + 2, z: b.z });

  // open blocks around a waypoint's landing, closest first, none nearer the keeper in z than the slack allows.
  // lower spots go last: 11-04 green's 2-down spot hid orange (every first cast failed), 2 up cast straight onto it
  function landingSpots(block, name, tried) {
    const away = Math.sign(block.z - run.origin.z) || 1;
    const slack = LANDING_Z_SLACK[name] || 0;
    const spots = [];
    for (let dx = -LANDING_SPREAD; dx <= LANDING_SPREAD; dx++) {
      for (let dy = -LANDING_SPREAD; dy <= LANDING_SPREAD; dy++) {
        for (let dz = -slack; dz <= LANDING_SPREAD; dz++) {
          const d = Math.hypot(dx, dy, dz);
          if (!d || d > LANDING_MAX_DIST) continue;
          const b = { x: block.x + dx, y: block.y + dy, z: block.z + dz * away };
          if (tried.some((t) => t.x === b.x && t.y === b.y && t.z === b.z) || !landable(b)) continue;
          spots.push({ b, d });
        }
      }
    }
    const low = (s) => (s.b.y < block.y ? 1 : 0);
    return spots.sort((a, c) => low(a) - low(c) || a.d - c.d).map((s) => s.b);
  }

  function findGuardian(origin) {
    let best = null;
    let bestD = GUARDIAN_SPOT;
    for (const e of entity.players(GUARDIAN_SEARCH)) {
      const d = Math.hypot(e.x - (origin.x + 0.5), e.z - (origin.z + 0.5));
      if (d < bestD && Math.abs(e.y - origin.y) < 1) {
        best = e;
        bestD = d;
      }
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

  function doorState(o) {
    if (temple.enteredAt() < run.startedAt || Date.now() - temple.enteredAt() < DOOR_SETTLE_MS) return "unknown";
    for (let dy = DOOR_FACE.y0; dy <= DOOR_FACE.y1; dy++) {
      for (const dx of [DOOR_FACE.x0 - 1, DOOR_FACE.x1 + 1]) {
        const b = { x: o.x + dx, y: o.y + dy, z: o.z + DOOR_FACE.z };
        if (createTravel.unloaded(b) || !world.isSolid(b)) return "unknown";
      }
    }
    let closed = false;
    for (let dx = DOOR_FACE.x0; dx <= DOOR_FACE.x1; dx++) {
      for (let dy = DOOR_FACE.y0; dy <= DOOR_FACE.y1; dy++) {
        const b = { x: o.x + dx, y: o.y + dy, z: o.z + DOOR_FACE.z };
        if (createTravel.unloaded(b)) return "unknown";
        if (world.blockAt(b.x, b.y, b.z) === DOOR_BLOCK) closed = true;
      }
    }
    return closed ? "closed" : "open";
  }

  function inOrangeCorridor(orange) {
    const p = player.pos();
    return flatDist(p, { x: orange.x + 0.5, z: orange.z + 0.5 }) <= ORANGE_CORRIDOR && p.y < orange.y + ORANGE_CORRIDOR_ABOVE;
  }

  // started inside the skip's wall: no walk or warp plan starts from there (48s of tries, 11-23 21:43). still mounted
  // the skip pushes on, once; loose or stuck again, the run ends at once and the governor warps out
  let wallPushAt = 0, throughAt = 0;
  function wallRecovery(wp) {
    const how = skip.inWall ? skip.inWall(wp) : null;
    // once: a crystal walk that failed from here goes the usual way (and out by the governor)
    if (!how && doorOpenedAt && skip.throughWall && skip.throughWall(wp) && Date.now() - throughAt > WALL_PUSH_AGAIN_MS) {
      throughAt = Date.now();
      say("through the skip's wall already, on to the crystal");
      if (!stats.active()) stats.begin();
      stats.end(true, "handed to the skip");
      onEnd(true);
      skip.resume(wp, "land");
      return true;
    }
    if (!how) return false;
    if (how === "riding" && Date.now() - wallPushAt > WALL_PUSH_AGAIN_MS && player.fishingRodSlot() >= 0) {
      wallPushAt = Date.now();
      say("still mounted in the skip's wall, pushing on");
      if (!stats.active()) stats.begin();
      stats.end(true, "handed to the skip");
      onEnd(true);
      skip.resume(wp);
      return true;
    }
    finishEarly(`stuck in the skip's wall (${how === "riding" ? "the push didn't get through" : "not mounted"}), warping out`);
    return true;
  }

  function skipKeyIfDoorOpen(where) {
    const seen = doorState(run.origin);
    if (seen === "closed") doorOpenedAt = 0;
    // an open door we didn't open is someone else's key: the crystal isn't ours (11-22 m82S: 2/2 "You haven't earned
    // this Crystal!", 6 of 24 such skips since 11-10, ~40s each)
    if (!doorOpenedAt) {
      if (seen === "open" && !run.doorNotOurs) tracer.log("KEY", `door open (no ${DOOR_BLOCK} in its face) ${where} but not by our key: giving ours anyway`);
      if (seen === "open") run.doorNotOurs = true;
      return false;
    }
    const why = `key handed in ${((Date.now() - doorOpenedAt) / 1000).toFixed(0)}s ago, no Amethyst claimed since`;
    // from the nucleus green is 220 out and unloaded: no warp lands and the walk there got stuck (11-14 15:20), so keep
    // the guardian trip (its kept routes) and only skip the key
    // in reach isn't enough: from the y105 basin 60 out no warp onto green ever lands (11-14 16:21, three failed casts,
    // then the walk there dead-ended); green is warped from the guardian's floor, so skip the trip only from as good a spot
    const reach = typeof etherwarp.range === "function" ? etherwarp.range() : GREEN_REACH;
    const greenOut = flatDist(player.pos(), run.green);
    const asGood = greenOut <= Math.min(reach, flatDist(run.origin, run.green) + GREEN_SPOT_SLACK) && player.y() >= run.origin.y - GREEN_SPOT_BELOW;
    if (!inOrangeCorridor(run.orange) && (createTravel.unloaded(run.green) || !asGood)) {
      if (!run.doorOpen) tracer.log("KEY", `door already open (${why}) ${where}, skipping the key; green is ${greenOut.toFixed(0)} out${createTravel.unloaded(run.green) ? " and not loaded" : ""} from ${fmt(player.pos())}, travelling to the guardian's spot first`);
      run.doorOpen = true;
      return false;
    }
    tracer.log("KEY", `door already open (${why}) ${where}, skipping the guardian and the key`);
    if (run.trip) run.trip.stop();
    run.trip = null;
    walker.stop();
    if (inOrangeCorridor(run.orange)) {
      run.warp = { name: "orange", tries: 0, phase: "warp", at: Date.now(), ticks: 0, tried: [], landing: run.orange, walkFirstChecked: true };
      startWalk(run.warp, run.orange, "orange");
      enter("warpOrange");
      return true;
    }
    enter("warpGreen");
    return true;
  }

  function crosshairOnGuardian() {
    const e = entity.mouseOver();
    return !!e && e.id === run.guardian.id;
  }

  const STEPS = {
    findGuardian() {
      if (run.stepTicks % 5 === 1 && skipKeyIfDoorOpen("on the way")) return;
      if (!run.trip) {
        const o = run.origin;
        const target = { x: o.x + 0.5, y: o.y, z: o.z + 0.5 };
        tracer.log("GUARDIAN", `travelling to its spot ${fmt(target)}`);
        run.trip = createTravel({
          log: tracer.log,
          walk: target,
          walkRange: 2,
          landing: () => ({ x: o.x, y: o.y - 1, z: o.z }),
          // a way in that was quick before for this temple first (never banned as the long way round: it's proven)
          approach: () => {
            if (run.tryWay && createTravel.unloaded(run.tryWay.block)) return null;
            const w = run.tryWay || bestWay(o);
            if (w) {
              if (!run.wayLogged) {
                run.wayLogged = true;
                tracer.log("GUARDIAN", `the way in: warps aim for ${fmt(w.block)}, walked in from there in ${(w.ms / 1000).toFixed(1)}s before`);
              }
              return { x: w.block.x, y: w.block.y, z: w.block.z, proven: true };
            }
            return approachBlock(o);
          },
          tryWay: (p) => (run.tryWay = waysIn.tryFrom(o, p)),
          approachPoint: () => run.tryWay ? run.tryWay.block : ({ x: o.x + APPROACH.x, y: o.y + APPROACH.y - 1, z: o.z + APPROACH.z }),
          distance: () => flatDist(player.pos(), target),
          arrived: () => flatDist(player.pos(), target) <= 2 && player.onGround(),
          // blend up to the range around the temple, plain walk inside it (user); green/orange after the key are unaffected
          noWarpZone: templeRange(o),
          grapple: createGrapple,
          aimAt: () => entranceAim(o),
          grappleGuardian: () => run.origin,
          grappleWithin: (p) => hopsAllowed(o, p),
          // the temple walk can't make the 12-18 b/s that sends travel looking past a slow kept route (00:46: the
          // fresh look looped on a ledge and two trips failed); the every-5th-use look still runs
          slowExplore: false,
        });
        run.trip.begin();
      }
      const res = run.trip.tick();
      // where we walked in from: the last floor we stood on outside the no-cast zone, and when we stepped in
      const here = player.pos();
      if (!inNoCast(run.origin, here)) {
        if (player.onGround()) run.outside = { x: Math.floor(here.x), y: Math.floor(here.y - 0.01) , z: Math.floor(here.z) };
        run.walkedInAt = 0;
      } else if (!run.walkedInAt && run.outside) {
        run.walkedInAt = Date.now();
        run.wayIn = run.outside;
      }
      if (res === "moving") {
        strides.tick(inNoCast(run.origin, here) || temple.inside() ? run.trip.walking() : null, here);
        return;
      }
      strides.stop();
      run.trip.stop();
      run.trip = null;
      if (res !== "arrived") return finish(false, `couldn't get to the guardian's spot: ${res}`);
      if (run.walkedInAt && run.wayIn) learnWay(run.origin, run.wayIn, Date.now() - run.walkedInAt);
      if (run.doorOpen) {
        tracer.log("KEY", "at the guardian's spot with the door already open: on to green");
        return enter("warpGreen");
      }
      const g = findGuardian(run.origin);
      if (!g) return finish(false, "reached the guardian's spot but no guardian there");
      run.guardian = g;
      tracer.log("GUARDIAN", `${g.id} stands at ${fmt(g)}, reached from ${fmt(player.pos())}`);
      enter("toGuardian");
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
        run.hops = createGrapple({ log: tracer.log, aimAt: () => entranceAim(run.origin), guardian: () => run.origin, within: (p) => hopsAllowed(run.origin, p) });
        return;
      }
      if (run.hops && run.walk) {
        const hop = run.hops.tick(walker.nodes(), player.pos());
        if (hop === "busy") return void walker.release();
        if (hop) {
          const started = walk(run.walk.target, run.walk.options);
          tracer.log("GUARDIAN", `grapple hop ${hop}, walking on from ${fmt(player.pos())}, ${d.toFixed(1)} from the guardian, started=${started}`);
          if (!started) return finish(false, `no path to the door guardian after the grapple hop`);
          return;
        }
      }
      if (d <= GUARDIAN_REACH && (walkDone() || run.stepTicks > 2)) {
        walker.stop();
        player.resetWASD();
        stopHops();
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
      // the item's slot is read again before each click (11-22 18:00: the grab moved the apparatus into slot 8 as the run
      // started, the run kept the slot it read first and clicked the robot 9 times holding a Divan Fragment)
      if (run.keySlot >= 0) {
        const key = findKey();
        if (key.hotbar !== run.keySlot) {
          tracer.log("KEY", `the key is in hotbar ${key.hotbar} now, not ${run.keySlot}`);
          run.keySlot = key.hotbar;
        }
        if (key.hotbar < 0) return finish(false, "the Jungle Key isn't in the hotbar any more");
      }
      if (run.keySlot >= 0 && player.heldItemSlot() !== run.keySlot) {
        player.setHeldItemSlot(run.keySlot);
        return;
      }
      if (run.keySlot >= 0 && player.heldItemSlot() === run.keySlot && !KEY_MATCH.test(util.stripColor(player.heldItemName() || ""))) return;
      const g = entity.byId(run.guardian.id) || run.guardian;
      if (!run.aimedAt && !(crosshairOnGuardian() && rotation.generalIsDone())) {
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
    const started = walker.walkTo(target, { arrivalRange: 0.5 });
    tracer.log("WARP", `${w.name}: ${why}, walking ${WARP_STEP} blocks toward it to ${fmt(target)} started=${started}`);
    Object.assign(w, { phase: "step", at: Date.now(), ticks: 0, from: { x: p.x, z: p.z }, switchesHere: 0 });
  }

  // false when nothing nearby is left; the current landing stays then
  function nextLanding(w, block, name, why) {
    w.tried.push(w.landing);
    const spot = landingSpots(block, name, w.tried)[0];
    if (!spot) {
      tracer.log("WARP", `${name}: ${why}, no other open block within ${LANDING_MAX_DIST} of it`);
      return false;
    }
    w.landing = spot;
    tracer.log("WARP", `${name}: ${why}, landing on ${fmt(spot)} ${world.blockAt(spot.x, spot.y, spot.z)} instead (offset ${spot.x - block.x}, ${spot.y - block.y}, ${spot.z - block.z})`);
    return true;
  }

  // a hop into the temple box is refused ("You cannot use this item here!"); 11-03 friend's lobby: orange sat out of
  // green's sight and 3 of 13 planned chains from green hopped into the box first
  function noLand(w, b) {
    const o = run.origin;
    if (o && b.x >= o.x + TEMPLE_BOX.x0 && b.x <= o.x + TEMPLE_BOX.x1 && b.z >= o.z + TEMPLE_BOX.z0 && b.z <= o.z + TEMPLE_BOX.z1) return "inside the temple";
    if ((w.refused || []).some((r) => Math.hypot(r.x - b.x, r.y - b.y, r.z - b.z) <= REFUSED_HOP_RADIUS)) return "refused before";
    return null;
  }

  // the whole way on foot (every warp failed, or none landed there earlier this lobby)
  function startWalk(w, block, name) {
    const goal = landable(block) ? block : w.landing;
    const stand = { x: goal.x + 0.5, y: goal.y + 1, z: goal.z + 0.5 };
    walker.ether.stop();
    walker.stop();
    run.trip = createTravel({
      log: tracer.log,
      walk: stand,
      walkRange: 1,
      landing: () => goal,
      distance: () => flatDist(player.pos(), stand),
      arrived: () => player.onGround() && flatDist(player.pos(), stand) < WARP_ARRIVAL && Math.abs(player.y() - stand.y) < 1.2,
      noEtherwarp: true,
    });
    run.trip.begin();
    Object.assign(w, { phase: "walk", at: Date.now(), ticks: 0 });
  }

  // stepFirst: walk WARP_STEP blocks toward the waypoint before the first warp, not only after a failed one (user)
  function warpStep(block, name, next, stepFirst) {
    const w = run.warp && run.warp.name === name ? run.warp : (run.warp = { name, tries: 0, phase: stepFirst ? "first" : "warp", at: Date.now(), ticks: 0 });
    w.ticks++;
    const p = player.pos();
    if (!w.landing) {
      w.tried = [];
      w.landing = block;
      w.refused = (refusedHops.get(landKey(name, block)) || []).slice();
      const before = landedOn.get(landKey(name, block));
      if (before && landable(before)) {
        w.landing = before;
        tracer.log("WARP", `${name}: landing on ${fmt(before)} first, the warp landed there earlier this lobby${w.refused.length ? ` (${w.refused.length} refused hop(s) kept out of)` : ""}`);
      } else if (!landable(block)) nextLanding(w, block, name, `${fmt(block)} ${world.blockAt(block.x, block.y, block.z)} isn't open to land on`);
    }
    if (w.phase !== "walk" && !w.walkFirstChecked) {
      w.walkFirstChecked = true;
      w.startedFrom = { x: p.x, z: p.z };
      if (walkedFrom(name, block, p)) {
        tracer.log("WARP", `${name}: warps from within ${WALKED_NEAR} of here missed it earlier this lobby and the walk made it, walking straight there`);
        return startWalk(w, block, name);
      }
    }
    if (w.phase === "first") return stepToward(w, p, block, `stepping out first (from ${fmt(p)}, ${flatDist(p, block).toFixed(1)} out)`);
    const on = (b) => flatDist(p, { x: b.x + 0.5, z: b.z + 0.5 }) < WARP_ARRIVAL && Math.abs(p.y - (b.y + 1)) < 1.2;
    const onTarget = on(block) || on(w.landing);
    const arrive = (how) => {
      walker.ether.stop();
      walker.stop();
      if (run.trip) run.trip.stop();
      run.trip = null;
      if (w.startedFrom && w.phase !== "walk") forgetWalk(name, block, w.startedFrom);
      if (w.startedFrom && w.phase === "walk" && w.allMissed && !w.refusedAny) rememberWalk(name, block, w.startedFrom);
      const alt = w.landing !== block ? `, on ${fmt(w.landing)} instead of ${fmt(block)}` : "";
      if (how !== "walked") landedOn.set(landKey(name, block), w.landing);
      tracer.log("WARP", `${name}: arrived at ${fmt(player.pos())} (${how}${alt}) after ${(elapsed() / 1000).toFixed(2)}s`);
      run.skipAt = Date.now() + skewed(WARP_GAP_MS[0], WARP_GAP_MS[1]);
      run.warp = null;
      return enter(next);
    };
    if (onTarget && player.onGround()) return arrive(w.phase);

    if (w.phase === "warp") {
      const l = w.landing;
      if (w.ticks === 1) {
        w.tryFrom = { x: p.x, z: p.z };
        tracer.log("WARP", `${name}: try ${w.tries + 1}, etherwarp.pathfindTo landing block ${fmt(l)}${l === block ? "" : ` (${name} is ${fmt(block)})`} from ${fmt(p)}, ${flatDist(p, l).toFixed(1)} out, reach ${etherwarp.range()}`);
      }
      if (walker.ether.pathfindTo(l.x, l.y, l.z, { budgetMs: WARP_BUDGET_MS, noLand: (b) => noLand(w, b) })) return arrive("pathfindTo");
      // read before stop(), which clears both flags
      const failed = walker.ether.failed(), pathfindFailed = walker.ether.pathfindFailed();
      const blocked = tracer.chatSince(w.at, NO_WARP);
      const hop = blocked && walker.ether.lastHop();
      if (hop) {
        (w.refused = w.refused || []).push(hop);
        refusedHops.set(landKey(name, block), w.refused.slice());
        tracer.log("WARP", `${name}: the server refused the hop onto ${fmt(hop)}, no hop lands within ${REFUSED_HOP_RADIUS} of it again`);
      }
      // a refusal is the temple's zone, not the waypoint: those don't make it a walk-only waypoint for the lobby
      if (blocked) w.refusedAny = true;
      const why = blocked ? "server: You cannot use this item here!" : failed || pathfindFailed ? `failed=${failed}, pathfindFailed=${pathfindFailed}` : Date.now() - w.at > WARP_TRY_MS ? `no arrival in ${WARP_TRY_MS / 1000}s` : null;
      if (!why) return;
      walker.ether.stop();
      rotation.pathFindStopRotation();
      player.resetWASD();
      // a refusal is about where we stand, so only a planner miss or a stall moves the landing, and only once per spot:
      // a try that warped us part way and then missed is about where we cast from too (11-03 15:21: orange, three
      // landings tried ~4s each from a mid-route landing beside two players, the step 4 closer landed first time)
      const movedOff = w.tryFrom && flatDist(player.pos(), w.tryFrom) > 2;
      if (!blocked && !movedOff && !(w.switchesHere >= 1) && w.tried.length < LANDING_TRIES && nextLanding(w, block, name, `planner couldn't land on ${fmt(l)} (${why})`)) {
        w.switchesHere = (w.switchesHere || 0) + 1;
        Object.assign(w, { at: Date.now(), ticks: 0 });
        return;
      }
      w.tries++;
      // where the try left us (it may have warped us part way), not where this tick started
      const here = player.pos();
      if (w.tries <= WARP_STEPS) return stepToward(w, here, block, `warp ${w.tries} failed at ${fmt(here)} (${why})`);
      tracer.log("WARP", `${name}: warp ${w.tries} failed at ${fmt(p)} (${why}), walking the rest of the way`);
      w.allMissed = true;
      return startWalk(w, block, name);
    }

    if (w.phase === "step") {
      const moved = flatDist(p, w.from);
      // failed() can still hold the previous walk's result for a tick or two after a new walkTo
      const settled = w.ticks > 3;
      const done = moved >= WARP_STEP - 0.2 || (settled && (walker.finished() || walker.failed())) || Date.now() - w.at > WARP_STEP_MS;
      if (!done) return;
      tracer.log("WARP", `${name}: walked ${moved.toFixed(1)} blocks to ${fmt(p)}${settled && walker.failed() ? " (nav failed, warping from here anyway)" : ""}`);
      walker.stop();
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
      if (wp && wallRecovery(wp)) return;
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
          const hookSlot = player.itemBySkyblockId(["GRAPPLING_HOOK"]);
          let slot = -1;
          for (let i = 0; i < 8; i++) if (!player.itemInfo(i)) { slot = i; break; }
          if (slot < 0) {
            const preferred = opts.grab ? opts.grab.slot() - 1 : 6;
            slot = preferred !== etherSlot && preferred !== rodSlot && preferred !== hookSlot ? preferred : -1;
          }
          if (slot < 0) for (let i = 7; i >= 0; i--) if (i !== etherSlot && i !== rodSlot && i !== hookSlot) { slot = i; break; }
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
      if (skipKeyIfDoorOpen("at the start")) return;
      enter(!run.doorOpen && guardian && guardian.dist <= GUARDIAN_WALK_RANGE ? "toGuardian" : "findGuardian");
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
        if (Date.now() - move.sentAt < 4000 && globalThis.__nucMenu && globalThis.__nucMenu()) return;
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
        // a buy that failed even after its retries: no trip with nothing to hand in, the governor retries from the nucleus
        if (res.buyFailed) return finishEarly(res.why);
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
