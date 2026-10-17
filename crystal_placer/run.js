// crystal placer: at the crystal nucleus, walk to each of the five crystal slots and right click it until
// "✦ You placed the <name> Crystal!", nearest first. the slots are found from their hologram stands, not fixed
// coordinates, so a layout this script has never seen still works (Log Nucleus Entities shows what it sees)
const createTravel = require("./travel");
const createRunStats = require("./runstat");

const CRYSTALS = ["Amber", "Amethyst", "Jade", "Sapphire", "Topaz"];
const CRYSTAL_NAME = /\b(amber|amethyst|jade|sapphire|topaz)\b/i;
// "/warp nucleus" lands here; the nucleus itself is the middle of the hollows
const NUCLEUS = { x: 513, y: 106, z: 513 };
const WARP_SPOT = { x: 513.5, y: 106, z: 526.5 };
// the user placed all five within 10s of landing, so the slots are close around the nucleus
const NEAR_NUCLEUS = 30;
const SLOT_RADIUS = 40;
const FIND_WAIT_MS = 5000;
const REACH = 3;
const WALK_TIMEOUT_MS = 12000;
const CLICK_TRIES = 3;
const CONFIRM_MS = 1500;
const CROSSHAIR_WAIT_MS = 500;
const AFTER_PLACE_MS = [150, 300];
// see walk() / walkFailed()
const WALK_SETTLE_MS = 250;
const WALK_RETRIES = 1;

// "✦ You placed the Sapphire Crystal!" (seen 23:48 in game); the others are guesses at the refusals, only logged
const placedLine = (name) => new RegExp(`you placed the ${name} crystal`, "i");
const ALREADY = /already placed/i;
const NOT_FOUND = /haven'?t (found|obtained)|don'?t have|need to find/i;
const BUNDLE = /crystal nucleus loot bundle/i;

const rand = (a, b) => a + Math.random() * (b - a);
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const textOf = (e) => util.stripColor([e.name || "", e.customName || "", ...(e.nametagLines || [])].join(" | "));

// every hologram stand near the nucleus that names a crystal, grouped by crystal; the lowest stand of each group is
// the one nearest its pedestal, which is the one clicked
function findSlots() {
  const slots = {};
  for (const e of entity.near(SLOT_RADIUS + NEAR_NUCLEUS)) {
    if (e.player || flatDist(e, NUCLEUS) > SLOT_RADIUS) continue;
    const m = CRYSTAL_NAME.exec(textOf(e));
    if (!m) continue;
    const name = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
    const s = slots[name];
    if (!s || e.y < s.y) slots[name] = { name, id: e.id, x: e.x, y: e.y, z: e.z, text: textOf(e) };
  }
  return slots;
}

// for the button: everything around the nucleus, so the slot matching can be checked against what's really there
function logEntities(log) {
  const list = entity.near(SLOT_RADIUS + NEAR_NUCLEUS).filter((e) => !e.player && flatDist(e, NUCLEUS) <= SLOT_RADIUS);
  log("ENTITIES", `${list.length} non-player entities within ${SLOT_RADIUS} of the nucleus (${NUCLEUS.x}, ${NUCLEUS.z}), you at ${fmt(player.pos())}`);
  for (const e of list) {
    const head = (e.equipment || []).find((q) => q.slot === "head");
    log("ENTITY", `${e.id} ${e.type} at ${fmt(e)} text="${textOf(e)}"${head ? ` head="${util.stripColor(head.name || "")}" ${head.id || ""}` : ""}`);
  }
  return list.length;
}

module.exports = function createRunner(tracer, onEnd) {
  let run = null;
  const stats = createRunStats({ tag: "[NUC]", title: "Crystal Placer" });

  function say(msg) {
    script.chat(`§dCrystal Placer: §f${msg}`);
    tracer.log("RUN", msg);
  }

  function release() {
    if (run && run.trip) run.trip.stop();
    nav.stop();
    rotation.generalStopRotation();
    player.resetWASD();
  }

  function finish(ok, reason) {
    if (!run) return;
    // a failed trip to the nucleus gets another go (runstat.js budget)
    if (!ok && run.step === "travel" && !run.noRetry && stats.canRecover(reason)) {
      stats.recover("travel", "travel", reason);
      say(`§e${reason}; retrying the trip (${stats.recoveries()}/${stats.max})`);
      release();
      run.trip = null;
      return enter("travel");
    }
    release();
    say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
    tracer.stop(reason);
    stats.end(ok, reason);
    run = null;
    onEnd(ok);
  }

  function enter(step) {
    stats.step(step);
    run.step = step;
    run.stepAt = Date.now();
    run.stepTicks = 0;
    tracer.log("RUN", `step ${step}`);
  }

  const elapsed = () => Date.now() - run.stepAt;

  // nav.failed() / finished() can still hold the previous walk's result for a tick or two after a new walkTo, so
  // both only count once the walk has settled, and a failed walk is asked for once more
  function walk(target, options) {
    run.walk = { target, options, at: Date.now(), retries: 0 };
    return nav.walkTo(target, options);
  }
  const walkSettled = () => !run.walk || Date.now() - run.walk.at >= WALK_SETTLE_MS;
  const walkDone = () => !!run.walk && walkSettled() && nav.finished();
  function walkFailed() {
    const w = run.walk;
    if (!w || !walkSettled() || !nav.failed()) return false;
    if (w.retries >= WALK_RETRIES) return true;
    w.retries++;
    w.at = Date.now();
    nav.stop();
    const ok = nav.walkTo(w.target, w.options);
    tracer.log("WARN", `nav failed toward ${fmt(w.target)} from ${fmt(player.pos())}, asking again started=${ok}`);
    return !ok;
  }

  const slot = () => run.slots[run.current];
  const live = (s) => entity.byId(s.id) || s;
  const reachOf = (s) => Math.hypot(player.x() - s.x, player.z() - s.z);

  const STEPS = {
    // shared travel to where /warp nucleus lands
    travel() {
      if (!run.trip) {
        run.trip = createTravel({
          log: tracer.log,
          walk: WARP_SPOT,
          walkRange: 3,
          landing: () => ({ x: Math.floor(WARP_SPOT.x), y: WARP_SPOT.y - 1, z: Math.floor(WARP_SPOT.z) }),
          distance: () => flatDist(player.pos(), WARP_SPOT),
          arrived: () => player.onGround() && flatDist(player.pos(), NUCLEUS) <= NEAR_NUCLEUS,
        });
        run.trip.begin();
      }
      const res = run.trip.tick();
      if (res === "moving") return;
      run.trip.stop();
      run.trip = null;
      if (res !== "arrived") return finish(false, `couldn't get to the nucleus: ${res}`);
      enter("find");
    },

    // the stands load with the chunks; give them a moment, then go with whatever was found
    find() {
      const found = findSlots();
      const names = Object.keys(found);
      if (names.length < CRYSTALS.length && elapsed() < FIND_WAIT_MS) return;
      if (!names.length) {
        logEntities(tracer.log);
        return finish(false, "no crystal slots found around the nucleus (the entity list is in latest.log, [NUC] ENTITY lines)");
      }
      run.slots = found;
      for (const n of names) tracer.log("SLOT", `${n} stand ${found[n].id} at ${fmt(found[n])} "${found[n].text}"`);
      const missing = CRYSTALS.filter((n) => !found[n]);
      if (missing.length) {
        tracer.log("WARN", `no slot found for ${missing.join(", ")}`);
        logEntities(tracer.log);
      }
      run.todo = names;
      enter("next");
    },

    // nearest slot not done yet
    next() {
      if (!run.todo.length) return wrapUp();
      stats.note(`${run.placed.length + run.already.length}/${CRYSTALS.length} placed`);
      const p = player.pos();
      run.todo.sort((a, b) => flatDist(p, run.slots[a]) - flatDist(p, run.slots[b]));
      run.current = run.todo.shift();
      run.tries = 0;
      run.clickedAt = 0;
      run.aimedAt = 0;
      run.walk = null;
      tracer.log("SLOT", `${run.current}: ${reachOf(slot()).toFixed(1)} blocks away`);
      enter(reachOf(slot()) <= REACH ? "click" : "walkTo");
    },

    walkTo() {
      const s = live(slot());
      const d = reachOf(s);
      if (run.stepTicks === 1) {
        const stand = entity.standingPosOf(s.id);
        const target = stand ? { x: stand.x + 0.5, y: stand.y + 1, z: stand.z + 0.5 } : { x: s.x, y: s.y, z: s.z };
        const started = walk(target, { arrivalRange: REACH - 0.6, endLook: { x: s.x, y: s.y + 1, z: s.z } });
        tracer.log("WALK", `to the ${run.current} slot at ${fmt(s)} from ${d.toFixed(1)} blocks, started=${started}`);
        if (!started) return skip("no path to it");
        return;
      }
      if (d <= REACH && (walkDone() || run.stepTicks > 3)) {
        nav.stop();
        player.resetWASD();
        return enter("click");
      }
      if (walkFailed()) return skip(`the path there failed ${d.toFixed(1)} blocks away`);
      if (walkDone() && d > REACH) return skip(`the walk ended ${d.toFixed(1)} blocks away`);
      if (elapsed() > WALK_TIMEOUT_MS) skip(`never got there (${d.toFixed(1)} blocks away)`);
    },

    // face the stand and right click it; entity.interact when the crosshair won't land on it
    click() {
      const name = run.current;
      if (run.clickedAt) {
        const placed = tracer.chatSince(run.clickedAt, placedLine(name));
        if (placed) {
          run.placed.push(name);
          tracer.log("PLACE", `${name} placed after ${run.tries} click(s): "${placed.text}"`);
          run.nextAt = Date.now() + rand(AFTER_PLACE_MS[0], AFTER_PLACE_MS[1]);
          return enter("pause");
        }
        const already = tracer.chatSince(run.clickedAt, ALREADY);
        if (already) {
          run.already.push(name);
          tracer.log("PLACE", `${name} was already placed: "${already.text}"`);
          return enter("next");
        }
        const notFound = tracer.chatSince(run.clickedAt, NOT_FOUND);
        if (notFound) return skip(`not collected yet ("${notFound.text}")`);
        if (Date.now() - run.clickedAt < CONFIRM_MS) return;
      }
      if (run.tries >= CLICK_TRIES) return skip(`no reply after ${run.tries} clicks`);
      const s = live(slot());
      if (!run.aimedAt) {
        const pt = entity.visiblePointOn(s.id) || { x: s.x, y: s.y + 1, z: s.z };
        rotation.generalRotateToVec(pt.x, pt.y, pt.z);
        run.aimedAt = Date.now();
        return;
      }
      if (!rotation.generalIsDone() && Date.now() - run.aimedAt < 1500) return;
      const over = entity.mouseOver();
      const onIt = over && (over.id === s.id || flatDist(over, s) < 1);
      if (!onIt && Date.now() - run.aimedAt < CROSSHAIR_WAIT_MS) return;
      run.tries++;
      run.clickedAt = Date.now();
      run.aimedAt = 0;
      const ok = onIt ? player.rightClick() : entity.interact(s.id);
      tracer.log("CLICK", `${name} #${run.tries} ${onIt ? "right click" : "entity.interact"} ok=${ok} from ${reachOf(s).toFixed(1)} blocks`);
    },

    pause() {
      if (Date.now() >= run.nextAt) enter("next");
    },
  };

  function skip(why) {
    run.skipped.push(`${run.current} (${why})`);
    run.skippedNames.push(run.current);
    tracer.log("WARN", `skipping ${run.current}: ${why}`);
    nav.stop();
    player.resetWASD();
    enter("next");
  }

  function wrapUp() {
    // slots skipped on the first pass get one more (a walk that went wrong, a click that didn't land)
    if (run.skipped.length && !run.secondPass && stats.canRecover("skipped slots")) {
      run.secondPass = true;
      const again = run.skippedNames.filter((n) => !run.placed.includes(n) && !run.already.includes(n));
      if (again.length) {
        stats.recover("next", "next", `skipped ${again.join(", ")}`);
        say(`§eone more go at ${again.join(", ")}`);
        run.todo = again;
        run.skipped = [];
        run.skippedNames = [];
        return enter("next");
      }
    }
    const done = run.placed.length + run.already.length;
    const bundle = tracer.chatSince(run.startedAt, BUNDLE);
    const parts = [`${done}/${CRYSTALS.length} placed`];
    if (run.placed.length) parts.push(`now: ${run.placed.join(", ")}`);
    if (run.already.length) parts.push(`already: ${run.already.join(", ")}`);
    if (run.skipped.length) parts.push(`skipped: ${run.skipped.join(", ")}`);
    if (bundle) parts.push("loot bundle is at the Nucleus Vault");
    finish(done === CRYSTALS.length, `${parts.join("; ")} in ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
  }

  return {
    running: () => run !== null,
    draw: () => stats.draw(),

    start() {
      if (run) return;
      tracer.start("crystal placer");
      if (skyblock.location() !== "CRYSTAL_HOLLOWS") {
        say("§cnot in the Crystal Hollows");
        tracer.stop("not in the crystal hollows");
        return onEnd(false);
      }
      const d = flatDist(player.pos(), NUCLEUS);
      run = { step: null, stepAt: 0, stepTicks: 0, trip: null, slots: {}, todo: [], current: null, tries: 0, clickedAt: 0, aimedAt: 0, nextAt: 0, walk: null,
        placed: [], already: [], skipped: [], skippedNames: [], secondPass: false, startedAt: Date.now() };
      stats.begin();
      tracer.log("SETUP", `${d.toFixed(1)} blocks from the nucleus at ${fmt(player.pos())}`);
      enter(d <= NEAR_NUCLEUS ? "find" : "travel");
    },

    tick() {
      if (!run) return;
      if (player.health() < 10) return finish(false, "health low");
      run.stepTicks++;
      STEPS[run.step]();
    },

    abort(reason) {
      if (run) run.noRetry = true;
      finish(false, reason);
    },

    // for the waypoints: the slots this run found and which are done
    slots: () => (run ? Object.values(run.slots).map((s) => ({ ...s, done: run.placed.includes(s.name) || run.already.includes(s.name), current: s.name === run.current })) : []),
  };
};

module.exports.findSlots = findSlots;
module.exports.logEntities = logEntities;
module.exports.CRYSTALS = CRYSTALS;
