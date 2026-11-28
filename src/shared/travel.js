// shared nuc run travel (identical copy in each nuc run module that travels; edit every copy together).
// plan, check, then run it ourselves: every route comes from polinex's background planners (or a replay of a leg
// that arrived earlier this lobby), is checked against the zones (zones.js) before anything moves, and is run one
// piece at a time: walks with nav.followPath, each warp with etherwarp.etherwarpTo. nothing plans on the game thread

const zones = require("./zones");
const pathq = require("./pathq");
const routemem = require("./routemem");
const terrain = require("./terrain");
const serverId = require("./serverid");

// #include travel/tuning.js
// #include travel/world.js
// #include travel/casts.js
// #include travel/memory.js
// #include travel/ahead.js
module.exports = function createTravel(opts) {
  const { log } = opts;
  const owner = {};
  const hops = opts.grapple ? opts.grapple({ log, aimAt: opts.aimAt, within: opts.grappleWithin, guardian: opts.grappleGuardian }) : null;
  let t = null;

  const userWalkOnly = () => (typeof opts.noEtherwarp === "function" ? !!opts.noEtherwarp() : !!opts.noEtherwarp);
  // a move in the bomb zone was walked or grappled, never cast: kept as a warp, the replay check refused the whole route
  // (11-25 jungle: the temple's steep first steps read as a jump, 133 kept routes dropped in one evening)
  const castShut = (q) => t.zones.some((zn) => zn.noCast && zn.noLand && zones.contains(zn, q));
  const jumped = (a, b) => unwalked(a, b) && !castShut(a) && !castShut(b);
  const castBlocked = (p) => zones.blocking(t.zones, p, "noCast");
  const walkOnlyAt = (q) => userWalkOnly() || player.etherwarpSlot() < 0 || !!castBlocked(q);
  // by the Goblin Queen's den it's etherwarps only: 34 of 106 IT pieces there stalled (2-6% elsewhere), 23 IT asks for
  // the goal failed (19s) and 22 walk asks found no path (7s), while 2 of 109 warps missed (11-17..19 logs)
  const denNear = (q) => !!q && (t.dens || []).some((d) => flat(q, d) <= d.r);
  const itAt = (q) => !userWalkOnly() && !blatant() && Date.now() >= t.itRetryAt && transmission.range() > 0 && !castBlocked(q) && !denNear(q);
  const itCheap = (from, feet) => d3(from, feet) <= IT_SHORT || openLine(from, feet);

  // #include travel/plan.js
  // #include travel/stuck.js
  // #include travel/route.js
  // #include travel/kept.js
  // #include travel/rounds.js
  // #include travel/trip.js
  // #include travel/walk.js
  // #include travel/warp.js
  // #include travel/itplan.js
  // #include travel/chain.js
  // #include travel/itrun.js
  // #include travel/tick.js

  return {
    // the nodes of the walk under way; null between walks and while a grapple hop is lined up
    walking() {
      const sg = t && t.mode === "run" && t.route ? t.route.segs[t.seg] : null;
      return sg && sg.kind === "walk" && sg.startedAt && !(hops && hops.wantsGround && hops.wantsGround()) ? sg.nodes : null;
    },
    // the goal moved a little (goblin's claim spot refined on the den): the route under way stays, its end gets there
    retarget(goal) {
      log("TRAVEL", `goal moved ${d3(goal, opts.walk).toFixed(1)} to ${fmt(goal)}: keeping the route under way`);
      Object.assign(opts.walk, { x: goal.x, y: goal.y, z: goal.z });
    },
    begin() {
      release();
      const p = player.pos();
      t = { soft: {}, itRetryAt: 0, farSkip: new Set(), stuckSkip: new Set(), zones: [], zonesAt: 0, zonesKey: null, mode: "plan", planner: null, route: null, seg: 0, rounds: 0, widen: 0, retryAt: 0, misses: {}, chainFails: 0, softRejects: 0, relaxNext: false, edge: null, betterAt: 0, executed: [{ x: p.x, y: p.y, z: p.z, type: "WALK" }], warps: 0, coarse: null, next: null, nextTries: 0, usedNative: false, usedBare: false, bareAheadAt: 0, nativeAt: 0, nativeFails: 0, handFrom: undefined, handSlot: -1, droppedLogged: droppedUses, walkOnly: false, ticks: 0, bestD: Infinity, progressAt: Date.now(), startedAt: Date.now() };
      t.acct = { at: Date.now(), pos: p, ms: {}, routes: 0, noRoute: 0, warps: 0, warpMs: 0, warpMax: 0, fromD: opts.distance(), logged: false, q0: pathq.stats() };
      refreshZones(true);
      t.walkOnly = walkOnly();
      terrain.keep(log);
      log("TRAVEL", `trip toward ${fmt(opts.walk)} from ${fmt(p)}, ${opts.distance().toFixed(1)} blocks, etherwarpSlot=${player.etherwarpSlot()}, ${routemem.count()} kept route(s), ${terrain.chunks()} recorded chunk(s)`);
      // a route the caller planned ahead (goblin's den route from the king): run here, warps and all, not by nav.followPath
      // alone, which can't cast them (11-17: 3 of 3 stood still and failed)
      const planned = opts.planned && Array.from(opts.planned).map((n) => (n.block ? n : { ...n, block: supportOf(n) }));
      if (planned && planned.length > 1 && !t.walkOnly) {
        const end = planned[planned.length - 1];
        const route = makeRoute(planned, { kind: "ether", purpose: "main", target: end.block || supportOf(end), label: "the route planned ahead", final: true });
        const bad = zones.vet(route.nodes, t.zones, p, false);
        if (bad) log("PLAN", `the route planned ahead: ${bad.why}, planning afresh`);
        // through the same tidying as a fresh plan: 11-17 its first warp was 6 over the king, who ate both casts (4.4s)
        else t.planner = { purpose: "main", gen: tidyPlanned(route), startedAt: Date.now(), for: null };
      }
    },

    tick() {
      if (!t) return "moving";
      PRE.tripAt = Date.now();
      t.ticks++;
      readMana();
      account();
      pathq.pump();
      if (refreshZones(false)) recheckRoute();
      guardZone();
      guardInstant();
      if (opts.arrived()) {
        const ms = Date.now() - t.startedAt;
        const sg = t.mode === "run" && t.route && t.route.segs[t.seg];
        if (sg && sg.kind === "it" && sg.startedAt) {
          learnItPace(sg);
          const q = player.pos();
          const landed = sg.itFrom && d3(q, sg.itFrom) > 2 && keptItNode(q, { x: q.x, y: q.y, z: q.z, block: { x: Math.floor(q.x), y: Math.floor(q.y - 0.2), z: Math.floor(q.z) }, type: "IT" });
          if (landed) t.executed.push(landed);
        }
        if (t.mode === "native") noteBlatantMove();
        if (t.creep) endCreep();
        release();
        dropUses = false;
        itOff(owner, false, log, "arrived");
        keepRoute(ms);
        studyLater(ms);
        forgetStalls();
        log("TRAVEL", `arrived at ${fmt(player.pos())} after ${(ms / 1000).toFixed(2)}s`);
        tripLine("arrived");
        return "arrived";
      }
      noteTrail();
      if (t.ticks % AREA_CHECK_TICKS === 0) checkAvoided();
      if (t.mode !== "native") checkWalkOnly();
    // blatant: polinex's follower takes over once the goal's landing is loaded (from the start, or the moment our own
    // warps toward it bring it in), never in the middle of one of our casts
    // a route kept for this lobby is replayed instead (its warps memorized, nothing to plan); the follower's own trips
    // are recorded and kept like ours, so the next trip has one. a kept route near that none replays hands over too, our
    // planner running or not (19:15 goblin from bal's pit: planned 3.5s to no_path, polinex routed it at 19:01)
    if (blatant() && !t.blatantOff && hasBlatantTo() && t.ticks % 2 === 0 && (t.mode === "plan" ? (!t.planner && !routemem.near(opts.walk, player.pos(), GOAL_SLACK)) || t.noReplay : t.mode === "run" && t.route && t.route.kind !== "replay" && !castInFlight()) && nativeAllowed()) toNative(true);
    if (t.mode === "native") noteBlatantMove();
    holdSneak();
      if (t.ticks % 100 === 0) terrain.keep(log);
      stepPlanner();
      if (t.prefetch && !t.planner) stepPrefetch();
      let res = "moving";
      if (t.mode === "run") res = runTick();
      else if (t.mode === "native") res = nativeTick();
      else if (t.mode === "nudge") res = nudgeTick();
      else if (t.mode === "creep") res = creepTick();
      else if (t.mode === "wait" && Date.now() >= t.retryAt) t.mode = "plan";
      // again after the piece ran: a cast or polinex's follower may have let sneak go inside it this tick
      if (res === "moving") holdSneak();
      // planned mid-fall, a round starts from where we were, not where we land (20:30: 19 back, dropped)
      if (t.mode === "plan" && t.planner && t.exploring && Date.now() - (t.exploreCheckAt || 0) > EXPLORE_CHECK_MS) {
        t.exploreCheckAt = Date.now();
        const lost = exploreLost();
        if (lost) {
          pathq.cancel(owner);
          t.planner = null;
          t.exploring = false;
          t.exploreBack = true;
          log("PLAN", `the fresh look ${lost}: planning stopped, back onto the kept route it looked past`);
        }
      }
      if (t.nudgeFrom && Date.now() - t.nudgeFrom.at > NUDGE_FALL_MS) t.nudgeFrom = null;
      // landed, and the route's own warp or IT is on its way: what it goes down to is no fall (11-24 m119BR goblin: landed 35 from
      // the king, was warped back up 62 out, twice, 4-7s each)
      const hopSeg = t.nudgeFrom && t.mode === "run" && t.route ? t.route.segs[t.seg] : null;
      if (hopSeg && player.onGround() && player.pos().y >= t.nudgeFrom.y - FALL_DY && (hopSeg.kind === "it" || hopSeg.kind === "warp") && hopSeg.startedAt > t.nudgeFrom.at) t.nudgeFrom = null;
      if (t.nudgeFrom && t.mode !== "nudge" && player.onGround() && player.pos().y < t.nudgeFrom.y - FALL_DY) nudgeFell();
      const falling = t.fellAt && Date.now() - t.fellAt < FALL_LAND_MS && !player.onGround();
      if (t.mode === "plan" && !t.planner && !falling) startPlanner("main");
      if (res !== "moving") {
        tripLine(res === "arrived" ? "arrived (native)" : `failed (${res})`);
        return res;
      }
      const d = opts.distance();
      if (d < t.bestD - PROGRESS) {
        t.bestD = d;
        t.progressAt = Date.now();
        t.widen = 0;
      }
      if (t.ticks % 20 === 0) log("NAV", `at ${fmt(player.pos())} ${d.toFixed(1)} out, mode ${t.mode}${t.route ? ` (${t.route.label}, piece ${t.seg + 1}/${t.route.segs.length})` : ""}${t.mode === "run" && t.manaWait ? ", waiting for mana" : t.route && t.route.manaWalk ? ", walking for mana" : ""}${t.planner ? `, planning (${t.planner.purpose})` : ""}`);
      if (Date.now() - t.progressAt > STALL_MS) {
        const why = stalled(d);
        tripLine(`failed (${why})`);
        return why;
      }
      return "moving";
    },

    stop() {
      if (t) {
        tripLine("stopped");
        if (t.creep) endCreep();
        if (!t.kept && opts.distance() > KEEP_STOPPED) learnPocket();
        if (!t.kept && opts.distance() <= KEEP_STOPPED) keepRoute(Date.now() - t.startedAt, " (stopped short)");
        release();
        itOff(owner, false, log, "trip over");
      }
      dropUses = false;
      t = null;
    },
  };
};

// for a module picking its own warp spots: is (x, y, z) a floor block with room to stand on it, is b not loaded yet
module.exports.floorAt = floorAt;
module.exports.unloaded = unloaded;
module.exports.tunnelOntoWalk = tunnelOntoWalk;
module.exports.offRoute3 = offRoute3;
