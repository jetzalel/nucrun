// king yolkar -> goblin egg until he covers you in his foul stench -> planner to a spot in reach of the crystal's
// barrier box (its roof when you can etherwarp) -> aim at a barrier -> claim
const createTravel = require("./travel");
// the module's own walks and planner warps, planned off the game thread (see walker.js)
const walker = require("./walker");
const crystal = require("./crystal");
const pathq = require("./pathq");
const createRunStats = require("./runstat");
const { createLocate } = require("./locate");
const { createItemGrab } = require("./grab");
// polinex's structure scanner name for king yolkar (feature list: "Goblin Queen/King"; the queen is the den, ~140 away)
const STRUCTURE = /yolkar|goblin king|^king\b/i;
const KING_NAME = /king yolkar/i;
const NPC_NAME = /^[a-z0-9]{10}$/;
const KING_SEARCH = 96;
const SAME_KING_DIST_SQ = 16;
// the plain egg only; coloured eggs are wasted on him
const EGG_NAME = /^goblin egg$/i;
const EGG_ID = /^goblin_egg$/i;
// the hand-in line; the first click usually only gets "You need my foul stench again? Bring me a Goblin Egg"
const STENCH = /yolkar.*(well done|covering you in my foul stench|stomach my pain)/i;
const KINGS_SCENT = /king'?s scent/i;
// the stench is still on from an earlier hand-in (a run that stopped after it): "You must hurry! Get to the Goblin
// Queen before my stench escapes you!" counts as accepted, same as the jungle door / precursor robot lines
const STENCH_ACTIVE = /yolkar.*(you must hurry|get to the (goblin )?queen before my stench)/i;
const KING_REACH = 2.8;
// in reach means level with him too: the planner gave up 3.2 flat but 8 below him (under his platform), travel called
// that arrived and the egg clicks went into the floor
const KING_REACH_Y = 2;
const APPROACH_TIMEOUT_MS = 8000;
const STAND_SEARCH = 2;
const NEAR_MISS = 6;
// keeps clicking until the stench line; the cap only stops a run that's going nowhere
const GIVE_CLICKS = 12;
// [usual, least, most] for tailed()
const GIVE_GAP_MS = [700, 500, 2200];
const CROSSHAIR_WAIT_MS = 600;
const AFTER_GIVE_MS = [240, 130, 1200];
const CLAIM_AGAIN_MS = [520, 380, 1500];
const CLAIM_REFUSED_MS = [1100, 850, 2200];
const DEN_WAIT_MS = 8000;
const DEN_TRAVEL_TIMEOUT_MS = 45000;
const DEN_ARRIVAL = 1.5;

const COAST_MIN_SPEED = 0.02;
const COAST_RELEASE_WINDOW = 0.3;
const SETTLED_SPEED = 0.01;
const STALL_MOVE = 0.01;
const SPOT_ARRIVAL = 0.3;
const SPOT_CLOSE_ENOUGH = 0.5;
const FACE_BEFORE_WALK = 20;
const SPOT_STALL_TICKS = 10;
const SPOT_DIRECT_TIMEOUT_MS = 6000;
const SPOT_NAV_TIMEOUT_MS = 15000;
const DIRECT_WALK_MAX = 25;
const CLAIM_CLICKS = 5;
// the den is ~140 from the king, so its roof (an etherwarp landing) wins over any ground spot this many blocks closer
const ROOF_PREFERENCE = 20;
// a spot planned on an unloaded box is an estimate, planned again once it loads
const REPLAN_MS = 1000;
// the den route from the king took up to 9s to say no_path (11-01)
const DEN_QUERY_MS = 10000;
const DEN_PLAN_BUDGET_MS = 400;
// a claim with nothing in reach plans a new spot and goes again this many times
const CLAIM_RETARGETS = 2;
const CLAIM_PATIENCE_MS = 4000;
const CRYSTAL_REFUSED = /haven'?t earned this crystal/i;
const CRYSTAL_CLAIMED = /crystal found/i;
// amber already in the nucleus this run: the click reached the crystal, nothing left to claim
const CRYSTAL_ALREADY = /already placed this crystal/i;
const MIN_HEALTH = 10;

const rand = (a, b) => a + Math.random() * (b - a);
const skewed = (a, b) => a + (b - a) * [Math.random(), Math.random(), Math.random(), Math.random()].sort((x, y) => x - y)[1];
// mostly near `mid`, now and then a good deal longer, never under `min`
const tailed = (mid, min, max) => {
  const spread = (Math.random() + Math.random() + Math.random()) * 2 / 3 - 1;
  const slow = Math.random() < 0.07 ? rand(1.8, 4) : 1;
  return Math.max(min * rand(1, 1.15), Math.min(max, mid * Math.exp(spread * 0.9) * slow));
};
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
// times a run goes back to travel after landing out of reach (king or claim spot)
const RETRAVELS = 2;

// route to the den (user's friend): planned off-thread with polinex's blended planner (nav.findPathAsync with
// allowEtherwarp: one route mixing walking and etherwarps, no movement) as soon as the den is known, while the run is
// still travelling to the king and handing in the egg. two plans: from the king, and from where /warp nucleus lands.
// once the stench is on, the faster one is taken (estimated: walk legs at your measured walking speed, ETHER_S per
// etherwarp, plus the measured /warp time for the nucleus one) and followed with nav.followPath; shared travel stays
// the fallback if a plan is missing or the follow fails
const NUCLEUS_LANDING = { x: 513.5, y: 106, z: 526.5 };
const NUCLEUS_SUPPORT = { x: 513, y: 105, z: 526 };
const NUCLEUS_ARRIVAL = 6;
const WARP_COMMAND = "warp nucleus";
const WARP_TIMEOUT_MS = 10000;
// first guesses, replaced by what the runs measure (script store keys walkBps / nucWarpMs)
const WALK_BPS_GUESS = 8;
const NUC_WARP_MS_GUESS = 3500;
const ETHER_S = 0.6;
// the nucleus route has to win by this much: a warp has more that can go wrong than a walk
const NUC_MARGIN_S = 1.5;
// at the den step, wait this long at most for a plan still running
const PLAN_WAIT_MS = 1500;
// the planned den route is walked only this far in; from here the shared travel takes over and etherwarps onto the
// claim spot, like the other scripts' endings (user)
const DEN_ETHER_RANGE = 60;
// shared travel's pace king -> den with the mana waits (11-03 logs: 140 blocks in 13.5-19.3s); the planned walk winds
// (~630 blocks, 14-35s to get within DEN_ETHER_RANGE), so it's only followed when that still comes out ahead
const DEN_TRAVEL_BPS = 8;
const TRAVEL_MARGIN_S = 2;
// a kept den trip is for about the same king and claim spot: further off is another lobby
const DEN_TRIP_SAME = 15;
const DEN_PLAN_NEAR = 30;
// a claim spot planned again mid-route this close to the old one keeps the route
const DEN_KEEP = 12;
const DEN_KEEP_DY = 4;
// walking speed samples: moving on the ground this fast or faster counts
const SPEED_MIN_BPS = 2;
const SPEED_EMA = 0.05;

// opts.grab: { item, on(), amount(), slot() }, the Goblin Grabber settings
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

module.exports = function createRunner(tracer, getKing, getDen, onEnd, opts = {}) {
  const loadNum = (k, d) => { const v = Number(script.get(k)); return v > 0 ? v : d; };
  let walkBps = loadNum("walkBps", WALK_BPS_GUESS);
  let nucWarpMs = loadNum("nucWarpMs", NUC_WARP_MS_GUESS);
  let lastSpeedSave = 0;
  const stats = createRunStats({ tag: "[GBH]", title: "Goblin" });
  let run = null;
  // started before King Yolkar was logged: travelling to the structure scanner's King Yolkar until he is
  let locating = null;
  // the item grabber at the nucleus, before the run (or its locating trip) starts
  let grabbing = null;

  function say(msg) {
    script.chat(`§6Goblin Run: §f${msg}`);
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
    travel: { to: "travel", reset: () => ({ approachWalk: false, travelTarget: pickTravelTarget(run.origin) }) },
    approach: { to: "travel", reset: () => ({ approachWalk: false, walk: null, travelTarget: pickTravelTarget(run.origin) }) },
    give: { to: "approach", reset: () => ({ approachWalk: false, clicks: 0, clickedAt: 0, firstClickAt: 0, aimedAt: 0, walk: null }) },
    findDen: { to: "findDen", reset: () => ({ walkAt: 0 }) },
    toDen: { to: "toDen", reset: () => ({ spotMode: null }) },
    chooseRoute: { to: "toDen", reset: () => ({ spotMode: null }) },
    warpNucleus: { to: "toDen", reset: () => ({ spotMode: null }) },
    toSpot: { to: "toDen", reset: () => ({ spotMode: null, claimLookAt: 0, walk: null }) },
    // "haven't earned this Crystal": the stench wore off on the way, so back to the king for a fresh one
    claim: { to: "travel", reset: () => ({ approachWalk: false, clicks: 0, clickedAt: 0, firstClickAt: 0, aimedAt: 0, walk: null, spotMode: null, claimLookAt: 0, claimedAt: 0, clicks2: 0, travelTarget: pickTravelTarget(run.origin) }) },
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
    cancelPlans();
    if (run.trip) run.trip.stop();
    walker.stop();
    walker.ether.stop();
    rotation.generalStopRotation();
    player.resetWASD();
    player.setKey("sprint", false);
    player.setKey("jump", false);
    say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
    tracer.stop(reason);
    stats.end(ok, reason);
    run = null;
    onEnd(ok);
  }

  function finishEarly(reason) {
    script.chat(`§6Goblin Run: §c${reason}`);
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

  function findKing(origin) {
    let best = null;
    for (const e of entity.near(KING_SEARCH)) {
      if (e.player || !KING_NAME.test(util.stripColor(e.name || ""))) continue;
      if ((e.x - (origin.x + 0.5)) ** 2 + (e.z - (origin.z + 0.5)) ** 2 >= SAME_KING_DIST_SQ) continue;
      if (!best || e.y < best.y) best = e;
    }
    return best;
  }

  function findEgg() {
    const found = [];
    for (let slot = 0; slot < 36; slot++) {
      const it = player.itemInfo(slot);
      if (it && (EGG_NAME.test(util.stripColor(it.name || "").trim()) || EGG_ID.test(it.id || ""))) found.push(slot);
    }
    return { hotbar: found.find((s) => s < 9) ?? -1, anywhere: found.length };
  }

  // the crystal's box and the cheapest spot in reach of it from here; the roof when you can etherwarp onto it
  // the walk prices come later off the game thread (the sync ones froze it up to 1.2s as the den loaded, 11-02): the
  // straight line's best spot until then, swapped for the priced one through denMoved if it differs
  function boxSpot() {
    const res = opts.box ? opts.box() : { box: null, why: "no crystal box finder" };
    if (!res.box) return { why: res.why };
    const plan = crystal.planSpots(res.box, { from: player.pos(), roof: player.etherwarpSlot() >= 0, preferRoof: ROOF_PREFERENCE, walkPrice: "async" });
    if (!plan.spots.length) return { why: `nowhere to stand in reach of the ${crystal.describeBox(res.box)}` };
    if (run && !plan.estimate && plan.ground && plan.ground.length) priceLater(plan, res.box);
    return { box: res.box, spot: plan.spots[0], why: res.why, count: plan.spots.length, ms: plan.ms };
  }

  function priceLater(plan, box) {
    pathq.cancel(run, "spot-price");
    const pr = { plan, box, done: false };
    run.pricing = pr;
    crystal.priceAsync(plan, { owner: run, log: tracer.log, onDone: (_, status) => Object.assign(pr, { done: true, status }) });
  }

  const sameSpot = (a, b) => a && b && a.support.x === b.support.x && a.support.y === b.support.y && a.support.z === b.support.z;

  // a priced plan for the box we're still heading to: its best spot replaces the straight line's when they differ
  function checkPricing() {
    const pr = run.pricing;
    if (!pr || !pr.done) return;
    run.pricing = null;
    const best = pr.plan.spots[0];
    if (!best || !run.claimSpot || !sameBox(pr.box, run.box) || sameSpot(best, run.claimSpot)) return;
    tracer.log("DEN", `claim spot priced by walking (${pr.plan.priced} priced, ${pr.status}): now ${crystal.describeSpot(best)}, was ${fmt(run.claim)}`);
    takeSpot({ box: pr.box, spot: best });
    run.repriced = true;
  }

  // a den route query through the shared queue, so polinex's planner only ever runs one search for the whole script
  function queued(kind, start) {
    const h = { status: "pending", nodes: null };
    pathq.submit({ owner: run, kind, log: tracer.log, maxMs: DEN_QUERY_MS, priority: 1, start, onDone: (status, q) => Object.assign(h, { status, nodes: status === "found" && q ? Array.from(q.result() || []) : null }) });
    return { status: () => h.status, result: () => h.nodes, cancel: () => pathq.cancel(run, kind) };
  }

  function denPlan(from, target) {
    return player.etherwarpSlot() >= 0
      ? () => etherwarp.findPathAsync(from, target, { budgetMs: DEN_PLAN_BUDGET_MS })
      : () => nav.findPathAsync(from, target, { allowEtherwarp: false });
  }

  function takeSpot(t) {
    run.box = t.box;
    run.claimSpot = t.spot;
    run.claim = { ...t.spot.feet };
    run.denTarget = { ...t.spot.support };
  }

  const sameBox = (a, b) => a && b && a.min.x === b.min.x && a.min.y === b.min.y && a.min.z === b.min.z;

  // a spot planned on an estimate (unloaded box) is planned again once the box loads, or when the box itself moved
  function denMoved() {
    if (run.repriced) {
      run.repriced = false;
      return true;
    }
    if (Date.now() < (run.denCheckAt || 0)) return false;
    run.denCheckAt = Date.now() + REPLAN_MS;
    if (run.claimSpot && !run.claimSpot.estimate && run.box.from === "barriers") {
      const res = opts.box();
      if (!res.box || sameBox(res.box, run.box)) return false;
    }
    const t = boxSpot();
    if (!t.spot || (t.spot.estimate && run.claimSpot)) return false;
    tracer.log("DEN", `claim spot now ${crystal.describeSpot(t.spot)} on the ${crystal.describeBox(t.box)} (${t.why}), was ${run.claim ? fmt(run.claim) : "none"}`);
    takeSpot(t);
    return true;
  }

  // nothing of the box in reach where the run stopped: plan a spot from here and go again, a couple of times
  function retarget(why) {
    if (run.retargets >= CLAIM_RETARGETS) return finish(false, why);
    run.retargets++;
    const t = boxSpot();
    if (!t.spot) return finish(false, `${why}; ${t.why}`);
    takeSpot(t);
    tracer.log("SPOT", `${why}: new claim spot ${crystal.describeSpot(t.spot)} (#${run.retargets})`);
    run.spotMode = null;
    run.claimLookAt = 0;
    return enter("toSpot");
  }

  // close enough to click the box from here (standing, or by jump when the spot is a jump one)
  function inReachHere() {
    if (!run.box || run.box.from !== "barriers" || !player.onGround()) return false;
    const r = crystal.reachNow(run.box, { reach: crystal.STOP_REACH, coasting: true });
    return !!r && (!r.jump || run.claimSpot.jump);
  }

  function scentActive() {
    const lines = [...Array.from(skyblock.tablist() || []), skyblock.tablistFooter() || ""];
    return lines.some((l) => KINGS_SCENT.test(util.stripColor(String(l))));
  }

  function spotKing() {
    if (run.king) return;
    const k = findKing(run.origin);
    if (!k) return;
    run.king = k;
    tracer.log("KING", `spotted ${k.id} at ${fmt(k)} from ${fmt(player.pos())}`);
  }

  function distToKing() {
    return Math.hypot(player.x() - (run.origin.x + 0.5), player.z() - (run.origin.z + 0.5));
  }

  const levelWithKing = () => Math.abs(player.y() - run.origin.y) < KING_REACH_Y;
  const inReach = () => distToKing() <= KING_REACH && levelWithKing();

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
    // he's logged from the floor block under his nameplate: one under it is inside the floor, and 11-18 every
    // etherwarp ask from 174 out came back "not standable" until his area loaded at 72
    return { x: origin.x, y: origin.y, z: origin.z, fallback: true, unloaded };
  }

  // his body is often unnamed under a hologram nameplate, so anything just around his feet counts. players too:
  // his body is a fake player with a random name ("29m0luqk43"), and skipping players locked him out
  function crosshairOnKing() {
    const e = entity.mouseOver();
    if (!e) return false;
    if (e.id === run.king.id || KING_NAME.test(util.stripColor(e.name || ""))) return true;
    // someone standing on him: a click opens their profile, not the king (09:51 "JumpingPxl")
    if (realPlayer(e)) return false;
    return Math.hypot(e.x - (run.origin.x + 0.5), e.z - (run.origin.z + 0.5)) < 1.5;
  }

  // a fake player's name is 10 random lowercase letters and digits; anything else with a player body is a person
  function realPlayer(e) {
    return !!e.player && e.id !== run.king.id && !NPC_NAME.test(util.stripColor(e.name || ""));
  }

  function describeMouseOver() {
    const e = entity.mouseOver();
    return e ? `${e.id} "${util.stripColor(e.name || "")}"${e.player ? " (player)" : ""}` : "nothing";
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
    if (run.claimLookAt || !run.claimSpot.aim) return;
    run.claimLookAt = Date.now();
    const near = run.box && !run.claimSpot.jump ? crystal.aimFrom(run.box, world.eyePos(), { look: crystal.lookNow() }) : null;
    const a = near ? near.aim : run.claimSpot.aim.aim;
    rotation.generalRotateToVec(a.x, a.y, a.z);
    tracer.log("ROTATE", `toward the box (${why})`);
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

  function startSpotNav(why) {
    player.resetWASD();
    const t = run.claim;
    const endLook = run.claimSpot.aim ? run.claimSpot.aim.aim : run.box.centre;
    const started = walk({ x: t.x, y: t.y, z: t.z }, { arrivalRange: SPOT_ARRIVAL, endLook });
    tracer.log("SPOT", `nav.walkTo (${why}) ${fmt(t)} started=${started}`);
    if (!started) return finish(false, "no path to the claim spot");
    run.spotMode = "nav";
    run.spotNavAt = Date.now();
  }

  const supportOf = (c) => ({ x: Math.floor(c.x), y: c.y - 1, z: Math.floor(c.z) });

  // seconds a planned route should take: walk/jump legs at the measured walking speed, ETHER_S per etherwarp
  function routeSeconds(nodes) {
    let t = 0;
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i];
      t += b.type === "ETHERWARP" ? ETHER_S : Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / walkBps;
    }
    return t;
  }

  // a den trip from `origin` ("king" or "nuc"): what it took last time to about the same spot, else the plan, else
  // the straight line. the plans are etherwarp-only and fail a lot (11-20: no_path from the king 3 of 4), travel doesn't
  function denLeg(origin, from, nodes) {
    let kept = null;
    try {
      kept = JSON.parse(script.get(`denTrip.${origin}`) || "null");
    } catch (e) {}
    if (kept && kept.s > 0 && flatDist(kept.from, from) < DEN_TRIP_SAME && flatDist(kept.to, run.claim) < DEN_TRIP_SAME) return { s: kept.s, why: "timed" };
    if (nodes) return { s: routeSeconds(nodes), why: "planned" };
    const bps = player.etherwarpSlot() >= 0 ? (Number(script.get("denTripBps")) || DEN_TRAVEL_BPS) : walkBps;
    return { s: flatDist(from, run.claim) / bps, why: `straight line at ${bps.toFixed(1)} b/s` };
  }

  function keepDenTrip(s) {
    const origin = run.route === "nucleus" ? "nuc" : "king";
    const from = origin === "nuc" ? NUCLEUS_LANDING : run.denFrom;
    if (!from || !(s > 0.5 && s < 120)) return;
    let old = null;
    try {
      old = JSON.parse(script.get(`denTrip.${origin}`) || "null");
    } catch (e) {}
    const same = old && old.s > 0 && flatDist(old.from, from) < DEN_TRIP_SAME && flatDist(old.to, run.claim) < DEN_TRIP_SAME;
    const v = same ? old.s + (s - old.s) * 0.4 : s;
    const d = flatDist(from, run.claim);
    if (d > 30) {
      const was = Number(script.get("denTripBps")) || DEN_TRAVEL_BPS;
      script.set("denTripBps", (was + (Math.max(4, Math.min(40, d / s)) - was) * 0.3).toFixed(2));
    }
    script.set(`denTrip.${origin}`, JSON.stringify({ s: Number(v.toFixed(2)), from: { x: from.x, y: from.y, z: from.z }, to: { ...run.claim } }));
    tracer.log("ROUTE", `den trip from the ${origin === "nuc" ? "nucleus" : "king"} took ${s.toFixed(1)}s, ~${v.toFixed(1)}s kept`);
  }

  // walking the planned route until the warp hand-off, then travel the rest
  function followSeconds(nodes) {
    let t = 0;
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i];
      if (flatDist(a, run.claim) <= DEN_ETHER_RANGE) return t + flatDist(a, run.claim) / DEN_TRAVEL_BPS;
      t += b.type === "ETHERWARP" ? ETHER_S : Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / walkBps;
    }
    return t;
  }

  function describe(nodes) {
    const warps = nodes.filter((n) => n.type === "ETHERWARP").length;
    return `${nodes.length} nodes, ${warps} warp${warps === 1 ? "" : "s"}, ~${routeSeconds(nodes).toFixed(1)}s`;
  }

  // walking speed, sampled while moving on the ground (a run's travel has plenty), saved now and then
  function sampleSpeed() {
    if (!player.onGround()) return;
    const v = Math.hypot(player.x() - player.prevX(), player.z() - player.prevZ()) * 20;
    if (v < SPEED_MIN_BPS || v > 40) return;
    walkBps += (v - walkBps) * SPEED_EMA;
    if (Date.now() - lastSpeedSave > 10000) {
      lastSpeedSave = Date.now();
      script.set("walkBps", walkBps.toFixed(2));
    }
  }

  // starts the plans once the den is known; polls them; logs each when it lands. runs every tick of the run
  function planTick() {
    // the den plans run while we stand at the king: not a trip ticking, the idle route studies may go meanwhile
    pathq.pump(false);
    checkPricing();
    const p = run.plan;
    if (!p.started) {
      if (!run.claimSpot) {
        if (Date.now() < (run.denCheckAt || 0)) return;
        run.denCheckAt = Date.now() + REPLAN_MS;
        const t = boxSpot();
        if (!t.spot) return;
        takeSpot(t);
      }
      // the den route heads for the priced spot
      if (run.pricing) return;
      // asked near the king, not at the trip's start: the nucleus plan took 0.7-1.4s on the native planner the trip to
      // the king was waiting on (11-20 m40AR, no_path 4 of 4); they're wanted at the hand-in, ~10s on
      if (run.travelTarget && flatDist(player.pos(), run.travelTarget) > DEN_PLAN_NEAR) return;
      p.target = { ...run.denTarget };
      const kingFrom = supportOf({ x: run.travelTarget.x, y: run.travelTarget.y + 1, z: run.travelTarget.z }), target = p.target;
      p.king = queued("den-king", denPlan(kingFrom, target));
      p.nuc = queued("den-nuc", denPlan(NUCLEUS_SUPPORT, target));
      p.started = Date.now();
      tracer.log("ROUTE", `planning the den route (${p.target.x}, ${p.target.y}, ${p.target.z}) from the king and from the nucleus in the background`);
    }
    for (const k of ["king", "here", "nuc"]) {
      const q = p[k];
      if (!q || p[k + "Done"]) continue;
      const st = q.status();
      if (st === "pending") continue;
      p[k + "Done"] = true;
      p[k + "Nodes"] = st === "found" ? (q.result() || []) : null;
      tracer.log("ROUTE", `${k === "nuc" ? "from the nucleus" : k === "king" ? "from the king" : "from here"}: ${st}${p[k + "Nodes"] ? ` (${describe(p[k + "Nodes"])})` : ""} after ${((Date.now() - p.started) / 1000).toFixed(2)}s`);
    }
  }

  // the plan from where you actually stand once at the king (the king one assumed his stand block)
  function planFromHere() {
    const p = run.plan;
    if (!p.started || p.here) return;
    p.here = queued("den-here", denPlan(null, p.target));
  }

  function cancelPlans() {
    const p = run && run.plan;
    if (!p) return;
    for (const k of ["king", "here", "nuc"]) if (p[k] && !p[k + "Done"]) p[k].cancel();
    pathq.cancel(run, "spot-price");
  }

  // starts following `nodes` with polinex's executor; false if it wouldn't take them
  const STEPS = {
    // shared nuc run travel (travel.js) to a floor block beside him; the landing gets re-picked while his area loads
    travel() {
      if (run.stepTicks % 5 === 1) spotKing();
      // a scanner estimate or restored spot gets replaced once he loads; keep heading for the old one and the trip
      // can end up under his floor (10-27: 6.4 out for 60s)
      const k = run.stepTicks % 20 === 0 ? getKing() : null;
      if (k && (k.x !== run.origin.x || k.y !== run.origin.y || k.z !== run.origin.z)) {
        tracer.log("TRAVEL", `king moved ${fmt(run.origin)} -> ${fmt(k)} (${k.from}), replanning`);
        run.origin = k;
        run.king = null;
        run.travelTarget = pickTravelTarget(k);
        if (run.trip) run.trip.stop();
        run.trip = null;
      }
      if (!run.trip) {
        const o = run.origin;
        const feet = { x: o.x + 0.5, y: o.y, z: o.z + 0.5 };
        run.trip = createTravel({
          log: tracer.log,
          walk: feet,
          walkRange: KING_REACH - 0.5,
          landing: () => run.travelTarget,
          // with height, so standing under his platform isn't "0.1 blocks away"
          distance: () => Math.hypot(distToKing(), player.y() - o.y),
          // a hop that lands short makes the planner recalculate a whole last hop, so walking in from close counts too
          arrived: () => player.onGround() && (inReach()
            || (distToKing() <= NEAR_MISS && levelWithKing() && world.canWalkBetween(player.pos(), feet))),
        });
        run.trip.begin();
      }
      if (run.stepTicks % 20 === 0 && (run.travelTarget.unloaded || run.travelTarget.fallback)) run.travelTarget = pickTravelTarget(run.origin);
      const res = run.trip.tick();
      if (res === "moving") return;
      run.trip.stop();
      run.trip = null;
      if (res !== "arrived") return finish(false, `couldn't get to the king: ${res}`);
      tracer.log("TRAVEL", `${distToKing().toFixed(1)} blocks from the king at ${fmt(player.pos())} after ${(elapsed() / 1000).toFixed(2)}s`);
      enter("approach");
    },

    approach() {
      if (run.stepTicks % 5 === 1) spotKing();
      const d = distToKing();
      if (inReach() && run.king) {
        walker.stop();
        player.resetWASD();
        return enter("give");
      }
      // not level with him (under or over his platform): a short walk can't fix that, travel again
      if (!levelWithKing() && player.onGround() && !run.approachWalk) {
        if (run.retravels >= RETRAVELS) return finish(false, `${Math.abs(player.y() - run.origin.y).toFixed(1)} blocks below/above King Yolkar and travel can't get level with him`);
        run.retravels++;
        tracer.log("KING", `${d.toFixed(1)} out but ${(player.y() - run.origin.y).toFixed(1)} off his height, travelling again (#${run.retravels})`);
        return enter("travel");
      }
      if (!inReach() && !run.approachWalk) {
        run.approachWalk = true;
        const target = { x: run.origin.x + 0.5, y: run.origin.y, z: run.origin.z + 0.5 };
        const started = walk(target, { arrivalRange: KING_REACH - 0.5, endLook: { x: target.x, y: run.origin.y + 1.5, z: target.z } });
        tracer.log("KING", `${d.toFixed(1)} blocks out after travel, walking in started=${started}`);
        if (!started) return finish(false, "no path to King Yolkar");
      }
      if (walkFailed()) return finish(false, `path to the king failed, ${d.toFixed(1)} blocks away`);
      if (run.approachWalk && walkDone() && !inReach()) {
        if (run.retravels >= RETRAVELS) return finish(false, `walk ended ${d.toFixed(1)} blocks from King Yolkar`);
        run.retravels++;
        run.approachWalk = false;
        tracer.log("KING", `walk ended ${d.toFixed(1)} out, ${(player.y() - run.origin.y).toFixed(1)} off his height, travelling again (#${run.retravels})`);
        return enter("travel");
      }
      if (elapsed() > APPROACH_TIMEOUT_MS) finish(false, run.king ? `never reached the king (${d.toFixed(1)} blocks away)` : "at his logged spot but King Yolkar isn't there");
    },

    // hold the egg, face him, keep right clicking until the stench line; entity.interact if the crosshair won't land
    // (a left click got no answer from him, user)
    give() {
      if (run.stepTicks === 1) planFromHere();
      if (run.clickedAt) {
        const stench = tracer.chatSince(run.firstClickAt, STENCH) || tracer.chatSince(run.firstClickAt, STENCH_ACTIVE);
        if (stench) {
          tracer.log("GIVE", `accepted after ${run.clicks} click(s): "${stench.text}"`);
          run.walkAt = Date.now() + tailed(...AFTER_GIVE_MS);
          return enter("findDen");
        }
        if (Date.now() < run.nextClickAt) return;
      }
      if (run.clicks >= GIVE_CLICKS) return finish(false, `no foul stench after ${run.clicks} clicks (eggs left: ${findEgg().anywhere})`);
      // clicking from out of reach does nothing; get back in reach first
      if (!inReach()) {
        tracer.log("GIVE", `out of reach (${distToKing().toFixed(1)} flat, ${(player.y() - run.origin.y).toFixed(1)} off his height), back to the approach`);
        run.approachWalk = false;
        run.aimedAt = 0;
        return enter("approach");
      }
      if (findEgg().anywhere === 0 && !scentActive()) return finish(false, "out of Goblin Eggs before the foul stench line");
      // the item's slot is read again before each click (11-22 18:00: the grab moved the apparatus into slot 8 as the run
      // started, the run kept the slot it read first and clicked the robot 9 times holding a Divan Fragment)
      const eggNow = findEgg();
      if (eggNow.hotbar !== run.eggSlot && (eggNow.hotbar >= 0 || run.eggSlot >= 0)) {
        tracer.log("GIVE", `the egg is in hotbar ${eggNow.hotbar} now, not ${run.eggSlot}`);
        run.eggSlot = eggNow.hotbar;
      }
      if (run.eggSlot >= 0 && player.heldItemSlot() !== run.eggSlot) {
        player.setHeldItemSlot(run.eggSlot);
        return;
      }
      if (run.eggSlot >= 0 && !EGG_NAME.test(util.stripColor(player.heldItemName() || "").trim())) return;
      const k = entity.byId(run.king.id) || run.king;
      if (!run.aimedAt && !(crosshairOnKing() && rotation.generalIsDone())) {
        const pt = entity.visiblePointOn(k.id) || { x: run.origin.x + 0.5, y: run.origin.y + 1.4, z: run.origin.z + 0.5 };
        rotation.generalRotateToVec(pt.x, pt.y, pt.z);
        run.aimedAt = Date.now();
        tracer.log("GIVE", `facing the king at ${fmt(pt)}`);
        return;
      }
      if (!rotation.generalIsDone() && Date.now() - run.aimedAt < 2000) return;
      const onIt = crosshairOnKing();
      if (!onIt && Date.now() - run.aimedAt < CROSSHAIR_WAIT_MS) return;
      if (onIt && !player.rightClick()) return;
      run.clicks++;
      run.clickedAt = Date.now();
      if (!run.firstClickAt) run.firstClickAt = run.clickedAt;
      run.nextClickAt = run.clickedAt + tailed(...GIVE_GAP_MS);
      // stays aimed between clicks; only re-aims after a miss
      if (onIt) {
        tracer.log("GIVE", `right click #${run.clicks} on ${describeMouseOver()} held="${player.heldItemName()}"`);
      } else {
        run.aimedAt = 0;
        const on = describeMouseOver();
        const ok = entity.interact(k.id);
        tracer.log("GIVE", `crosshair not on the king (on ${on}), entity.interact #${run.clicks} ok=${ok}`);
      }
    },

    // the crystal scan runs in the background from main.js; it's usually found long before this
    findDen() {
      if (Date.now() < run.walkAt) return;
      const t = boxSpot();
      if (!t.spot) {
        if (elapsed() > DEN_WAIT_MS) finish(false, `crystal box not found: ${t.why}`);
        return;
      }
      // a spot the background route was planned for stays, unless the box moved or it was only an estimate
      if (!run.claimSpot || !sameBox(t.box, run.box) || (run.claimSpot.estimate && !t.spot.estimate)) takeSpot(t);
      const shown = run.box.from === "barriers" ? crystal.shown(run.box) : null;
      tracer.log("DEN", `${crystal.describeBox(run.box)} (${t.why}), crystal ${shown === null ? "not loaded" : shown ? "showing" : "hidden"}, `
        + `${t.count} spots in ${t.ms}ms, claim spot ${crystal.describeSpot(run.claimSpot)}`);
      releaseControls();
      return enter("chooseRoute");
    },

    // the plans made in the background: take the faster, or shared travel when there's none
    chooseRoute() {
      const p = run.plan;
      planFromHere();
      const direct = p.hereDone ? p.hereNodes : null;
      const waiting = (p.here && !p.hereDone) || (p.nuc && !p.nucDone);
      if (waiting && elapsed() < PLAN_WAIT_MS) return;
      const directNodes = direct || p.kingNodes;
      const here = denLeg("king", player.pos(), directNodes);
      const fromNuc = denLeg("nuc", NUCLEUS_LANDING, p.nucNodes);
      const nucS = fromNuc.s + nucWarpMs / 1000;
      tracer.log("ROUTE", `den route: from here ~${here.s.toFixed(1)}s (${here.why}${directNodes && !direct ? ", planned from the king" : ""}), via /warp nucleus ~${nucS.toFixed(1)}s (warp ~${(nucWarpMs / 1000).toFixed(1)}s + ${fromNuc.s.toFixed(1)}s ${fromNuc.why}), walking ${walkBps.toFixed(1)} b/s`);
      run.denFrom = { ...player.pos() };
      if (nucS + NUC_MARGIN_S < here.s) {
        run.route = "nucleus";
        return enter("warpNucleus");
      }
      const travelS = player.etherwarpSlot() >= 0 ? flatDist(player.pos(), run.claim) / DEN_TRAVEL_BPS : Infinity;
      const followS = directNodes ? followSeconds(directNodes) : Infinity;
      if (directNodes && travelS + TRAVEL_MARGIN_S < followS) {
        tracer.log("ROUTE", `warping there (~${travelS.toFixed(1)}s) beats walking the planned route to ${DEN_ETHER_RANGE} out first (~${followS.toFixed(1)}s)`);
      } else if (directNodes) {
        tracer.log("ROUTE", `taking the planned route from ${direct ? "here" : "the king"} (${describe(directNodes)})`);
        run.route = "direct";
        run.planned = directNodes;
        return enter("toDen");
      }
      run.route = "travel";
      return enter(player.etherwarpSlot() < 0 ? "toSpot" : "toDen");
    },

    // /warp nucleus, then the route planned from where it lands
    warpNucleus() {
      if (run.stepTicks === 1) {
        releaseControls();
        tracer.log("ROUTE", `/${WARP_COMMAND} from ${fmt(player.pos())}`);
        player.sendCommand(WARP_COMMAND);
        return;
      }
      if (flatDist(player.pos(), NUCLEUS_LANDING) <= NUCLEUS_ARRIVAL && player.onGround()) {
        const ms = elapsed();
        // the warp counts from the command to standing at the nucleus (server lag included, that's the point)
        nucWarpMs = nucWarpMs * 0.7 + Math.max(ms, 1000) * 0.3;
        script.set("nucWarpMs", String(Math.round(nucWarpMs)));
        tracer.log("ROUTE", `at the nucleus after ${(ms / 1000).toFixed(2)}s (warp estimate now ${(nucWarpMs / 1000).toFixed(1)}s)`);
        if (run.plan.nucNodes) {
          tracer.log("ROUTE", `taking the planned route from the nucleus (${describe(run.plan.nucNodes)})`);
          run.planned = run.plan.nucNodes;
        }
        return enter("toDen");
      }
      if (elapsed() > WARP_TIMEOUT_MS) {
        tracer.log("WARN", `/${WARP_COMMAND} didn't land in ${WARP_TIMEOUT_MS / 1000}s, travelling from ${fmt(player.pos())}`);
        return enter("toDen");
      }
    },

    // shared travel (walk hops, etherwarp planner once in range) to the claim spot's block; the den is ~170 blocks
    // from the king, past the planner's range, where a bare pathfindTo gave up at once and the long nav walk after it
    // never got there
    toDen() {
      const p = player.pos();
      const near = () => (flatDist(player.pos(), run.claim) < DEN_ARRIVAL && Math.abs(player.y() - run.claim.y) < 1.2) || inReachHere();
      const was = run.claim;
      if (denMoved() && run.trip) {
        // 11-17: a 5 block refinement on the roof restarted the trip 140 out 8 times in a day, dropping warp routes
        if (was && flatDist(was, run.claim) <= DEN_KEEP && Math.abs(was.y - run.claim.y) <= DEN_KEEP_DY) run.trip.retarget(run.claim);
        else {
          run.trip.stop();
          run.trip = null;
        }
      }
      if (!run.trip) {
        const c = run.claim;
        run.trip = createTravel({
          log: tracer.log,
          walk: { x: c.x, y: c.y, z: c.z },
          walkRange: DEN_ARRIVAL - 0.5,
          // the claim is in the queen's den, so this trip is the one allowed in
          allowQueenDen: true,
          planned: run.planned || null,
          landing: () => run.denTarget,
          distance: () => flatDist(player.pos(), run.claim),
          arrived: () => player.onGround() && near(),
        });
        run.trip.begin();
        run.planned = null;
      }
      const res = run.trip.tick();
      if (res === "moving") {
        if (elapsed() > DEN_TRAVEL_TIMEOUT_MS) finish(false, `never got to the den (${flatDist(p, run.claim).toFixed(1)} blocks away)`);
        return;
      }
      run.trip.stop();
      run.trip = null;
      if (res !== "arrived") return finish(false, `couldn't get to the den: ${res}`);
      tracer.log("DEN", `arrived at ${fmt(player.pos())} ${flatDist(player.pos(), run.claim).toFixed(2)} from the spot after ${(elapsed() / 1000).toFixed(2)}s`);
      keepDenTrip(elapsed() / 1000);
      run.spotMode = null;
      return enter("toSpot");
    },

    // straight W onto the exact spot like the jungle crystal walk; nav takes over on a stall, a timeout or a long walk
    toSpot() {
      if (denMoved()) {
        walker.stop();
        player.resetWASD();
        run.spotMode = null;
      }
      const target = run.claim;
      const d = flatDist(player.pos(), target);
      if (!run.spotMode && d <= SPOT_CLOSE_ENOUGH && player.onGround()) {
        run.spotMode = "settle";
        startClaimLook("already there");
      }
      if (run.spotMode !== "settle" && run.stepTicks % 2 === 0 && inReachHere()) {
        walker.stop();
        tracer.log("SPOT", `in reach of the box at ${fmt(player.pos())}, ${d.toFixed(2)} short of the planned spot`);
        run.spotMode = "settle";
        startClaimLook("in reach");
      }
      if (!run.spotMode) {
        const straight = d <= DIRECT_WALK_MAX && world.canWalkBetween(player.pos(), target) && floorAlong(player.pos(), target);
        tracer.log("SPOT", `to ${fmt(target)} dist=${d.toFixed(2)} straight=${straight}`);
        if (straight) run.spotMode = "direct";
        else if (d > DIRECT_WALK_MAX && run.retravels < RETRAVELS) {
          // a long walk is the travel's job
          run.retravels++;
          return enter("toDen");
        } else return startSpotNav("no straight walk");
      }

      if (run.spotMode === "direct") {
        if (d < SPOT_ARRIVAL) {
          run.spotMode = "settle";
          startClaimLook("arrived");
        } else {
          const yaw = yawTo(target);
          if (run.stepTicks % 3 === 1 && Math.abs(yawDelta(yaw, normYaw(player.yaw()))) > 3) {
            rotation.generalRotateToYawPitch(yaw, run.walkPitch);
          }
          // a W press before the turn lands walks off in the old direction (strayed 2.2 blocks from a 0.4 start)
          if (Math.abs(yawDelta(yaw, normYaw(player.yaw()))) > FACE_BEFORE_WALK) {
            player.setKey("forward", false);
            if (elapsed() > SPOT_DIRECT_TIMEOUT_MS) startSpotNav("never turned to face the spot");
            return;
          }
          player.setKey("forward", true);
          if (coastRelease(target)) {
            run.spotMode = "settle";
            startClaimLook("coasting");
          } else {
            const stall = trackStall();
            if (stall >= SPOT_STALL_TICKS || elapsed() > SPOT_DIRECT_TIMEOUT_MS) {
              tracer.log("WARN", `straight walk ${stall >= SPOT_STALL_TICKS ? "stalled" : "timed out"} at ${fmt(player.pos())} dist=${d.toFixed(2)}, falling back to nav`);
              startSpotNav("fallback");
            }
            return;
          }
        }
      }

      if (run.spotMode === "nav") {
        if (walkFailed()) return finish(false, `path to the claim spot failed at ${fmt(player.pos())}`);
        if (walker.awaitingPath() || !walkSettled()) return;
        // nav "finished" far from the spot (it settled 169 blocks out and clicked at nothing): travel there instead
        if (walkDone() && d > DEN_ARRIVAL) {
          if (run.retravels >= RETRAVELS || player.etherwarpSlot() < 0) return finish(false, `nav stopped ${d.toFixed(1)} blocks from the claim spot`);
          run.retravels++;
          tracer.log("SPOT", `nav stopped ${d.toFixed(1)} from the claim spot, travelling there (#${run.retravels})`);
          walker.stop();
          run.spotMode = null;
          return enter("toDen");
        }
        const released = coastRelease(target);
        if (!released && !walker.finished() && d > SPOT_ARRIVAL) {
          if (Date.now() - run.spotNavAt > SPOT_NAV_TIMEOUT_MS) finish(false, `never reached the claim spot (dist ${d.toFixed(2)})`);
          return;
        }
        if (!released) walker.stop();
        run.spotMode = "settle";
        startClaimLook(released ? "coasting" : "arrived");
      }

      player.resetWASD();
      player.setKey("sprint", false);
      if (Math.hypot(player.motionX(), player.motionZ()) >= SETTLED_SPEED || !player.onGround()) return;
      tracer.log("SPOT", `settled at ${fmt(player.pos())} dist=${d.toFixed(3)}`);
      if (!crystal.reachNow(run.box)) {
        if (d > DEN_ARRIVAL) return finish(false, `stopped ${d.toFixed(1)} blocks from the claim spot with no barrier of the box in reach`);
        return retarget("nothing in reach from the claim spot");
      }
      run.clicker = crystal.createClaimClick({ log: tracer.log, box: run.box });
      enter("claim");
    },

    claim() {
      if (run.claimedAt) {
        const got = tracer.chatSince(run.claimedAt, CRYSTAL_CLAIMED);
        if (got) return finish(true, `crystal claimed ("${got.text}") in ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
        const already = tracer.chatSince(run.claimedAt, CRYSTAL_ALREADY);
        if (already) return finish(true, `crystal reached ("${already.text}") in ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
      }
      if (Date.now() < run.nextClick) return;
      const refused = run.claimedAt && tracer.chatSince(run.claimedAt, CRYSTAL_REFUSED);
      if (refused && Date.now() - run.claimedAt > CLAIM_PATIENCE_MS) {
        return finish(false, `crystal not earned ("${refused.text}"), the egg hand-in didn't count`);
      }
      // clicks with no reply aren't a claim (bal got marked done that way, 2026-10-21): the tab list settles it
      if (run.clicks2 >= CLAIM_CLICKS) {
        if (!crystalStillNeeded("Amber")) return finish(true, `clicked the crystal ${run.clicks2}x, no claim line, but the tab list has the Amber`);
        return finish(false, `crystal never claimed: ${run.clicks2} clicks, no claim line, the tab list still says Amber not found`);
      }
      const res = run.clicker.tick();
      if (!res) return;
      run.clicker.reset();
      if (!res.clicked) return retarget(res.why);
      run.clicks2++;
      if (!run.claimedAt) run.claimedAt = Date.now();
      const b = res.block;
      tracer.log("CLAIM", `${res.jump ? `jump click (rise ${res.rise.toFixed(2)})` : "click"} #${run.clicks2} on (${b.x},${b.y},${b.z}) from ${fmt(player.pos())} look=${normYaw(player.yaw()).toFixed(2)}/${player.pitch().toFixed(2)}${refused ? " (after a refusal)" : ""}`);
      run.nextClick = Date.now() + tailed(...(refused ? CLAIM_REFUSED_MS : CLAIM_AGAIN_MS));
    },
  };

  const api = {
    draw: () => stats.draw(),
    running: () => run !== null || locating !== null || grabbing !== null,

    start() {
      if (run || locating || grabbing) return;
      tracer.start("goblin holdout run");
      // the grab comes before anything moves; the stats go live for it, so a start after it skips it
      if (opts.grab && opts.grab.on() && !stats.active() && !scentActive()) {
        const gr = opts.grab;
        grabbing = createItemGrab({ log: tracer.log, item: gr.item, amount: gr.amount(), slot: gr.slot() - 1 });
        stats.begin();
        stats.step("fetch");
        grabbing.begin();
        return;
      }
      const origin = getKing();
      if (!origin) {
        // check what the run will need before a trip across the lobby
        if (findEgg().anywhere === 0 && !scentActive()) return finishEarly("no Goblin Egg in your inventory");
        const l = createLocate({ log: tracer.log, match: STRUCTURE, what: "King Yolkar", ready: () => getKing() !== null });
        if (!l.begin()) return finishEarly("King Yolkar not logged yet and Polinex's structure scanner hasn't found King Yolkar (turn its scanner on, or get him loaded)");
        locating = l;
        say("King Yolkar not logged yet, heading for the structure scanner's King Yolkar");
        return;
      }
      const egg = findEgg();
      const king = findKing(origin);
      const den = getDen();
      const box = opts.box ? opts.box() : { box: null, why: "no crystal box finder" };
      tracer.log("SETUP", `king=${JSON.stringify(origin)} eggSlot=${egg.hotbar} eggsAnywhere=${egg.anywhere} kingEntity=${king ? `${king.id}@${fmt(king)}` : "not in sight"} `
        + `throne=${den ? `${den.transform} seat ${fmt(den.seat)}` : "not found yet"} crystal ${box.box ? crystal.describeBox(box.box) : "box not found"} (${box.why}) from ${fmt(player.pos())}`);
      const scent = scentActive();
      if (egg.anywhere === 0 && !scent) return finishEarly("no Goblin Egg in your inventory");
      if (scent) tracer.log("SETUP", "King's Scent is still on (tab list), the king only needs a click");
      // he never takes one that isn't held: 21:02 clicked him 17 times holding the warped AOTE, a teleport item
      else if (egg.hotbar < 0) return finishEarly("Goblin Egg isn't in the hotbar, the king only takes one held in hand");
      const travelTarget = pickTravelTarget(origin);
      tracer.log("SETUP", `travel to ${fmt(travelTarget)} ${world.blockAt(travelTarget.x, travelTarget.y, travelTarget.z)}`
        + `${travelTarget.unloaded ? " (his area isn't loaded yet)" : travelTarget.fallback ? " (no free block beside him, using his own)" : ""}`);
      run = {
        step: null, origin, king, travelTarget, trip: null, approachWalk: false, eggSlot: egg.hotbar,
        clicks: 0, clickedAt: 0, firstClickAt: 0, nextClickAt: 0, aimedAt: 0, walkAt: 0,
        claim: null, denTarget: null, box: null, claimSpot: null, clicker: null, retargets: 0, spotMode: null, claimLookAt: 0, claimedAt: 0, clicks2: 0, nextClick: 0, startedAt: Date.now(),
        walkPitch: rand(-12, -4), retravels: 0, plan: { started: 0 }, route: null, planned: null,
      };
      if (!stats.active()) stats.begin();
      // the stench is on from before (10 min, user 11-24; the governor leaves for bal between the two): straight to the den
      if (scent && boxSpot().spot) {
        tracer.log("SETUP", "King's Scent is on: straight to the den");
        return enter("findDen");
      }
      // already beside him (the usual case after the previous crystal): skip the planner
      enter(inReach() ? "approach" : "travel");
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
      sampleSpeed();
      planTick();
      STEPS[run.step]();
    },
  };
  return api;
};
