// crystal placer: at the crystal nucleus, walk to each of the five crystal slots and right click it until
// "✦ You placed the <name> Crystal!", nearest first. the slots are found from their hologram stands, not fixed
// coordinates, so a layout this script has never seen still works (Log Nucleus Entities shows what it sees)
const createTravel = require("./travel");
const createRunStats = require("./runstat");

const CRYSTALS = ["Amber", "Amethyst", "Jade", "Sapphire", "Topaz"];
const CRYSTAL_NAME = /\b(amber|amethyst|jade|sapphire|topaz)\b/i;
// "/warp nucleus" lands here; the nucleus itself is the middle of the hollows
const NUCLEUS = { x: 513.5, y: 106, z: 513.5 };
const WARP_SPOT = { x: 513.5, y: 106, z: 526.5 };
const NEAR_NUCLEUS = 30;
// the five slots (seen 00:55 in game): a column of 3 hologram stands each, ~110-111 high, 35-38 blocks out from the
// middle, at (547.5, 529.5), (547.5, 497.5), (513.5, 478.5), (479.5, 497.5), (479.5, 529.5). their text only loads
// up close (from 14 blocks one read "Sapphire Crystal / Find this Crystal in the Precursor Remnants / and place it
// here!", the rest were blank "Armor Stand"), so slots are found by that shape and named once their text shows
const RING_MIN = 25;
const RING_MAX = 45;
const SLOT_MIN_DY = 2;
const SLOT_MAX_DY = 10;
const SLOT_MIN_STANDS = 2;
const SAME_COLUMN = 0.6;
const FIND_WAIT_MS = 1500;
const LABEL_WAIT_MS = 1200;
// placing is a right click on the slot's barrier blocks (recorded 01:07: every manual click hit a barrier at y 111-112
// ~4-5 blocks in from the slot, from where the user stood ~7-8 blocks in from it toward the middle, at y 109). the
// floating stands themselves don't take clicks ("CLICK TO PLACE" Topaz ignored 6 clicks on them)
const STAND_IN = 6.5;
// a second approach when no barrier was in reach from the first spot
const STAND_IN_CLOSER = 4.5;
const STAND_ARRIVAL = 1.2;
const BARRIER_BOX = 6;
const BARRIER_Y = [108, 115];
const CLICK_REACH = 4.5;
const WALK_TIMEOUT_MS = 12000;
const CLICK_TRIES = 3;
const CONFIRM_MS = 1500;
const CROSSHAIR_WAIT_MS = 500;
const AFTER_PLACE_MS = [150, 300];
// see walk() / walkFailed()
const WALK_SETTLE_MS = 250;
const WALK_RETRIES = 1;

// "✦ You placed the Sapphire Crystal!" (seen 23:48 in game); the others are guesses at the refusals, only logged
const PLACED = /you placed the (amber|amethyst|jade|sapphire|topaz) crystal/i;
const ALREADY = /already placed/i;
// "You have not found this Crystal yet! Place it here when you have found it!" (01:07)
const NOT_FOUND = /ha(ve|s)n'?t (found|obtained)|have not found this crystal|don'?t have|need to find/i;
// the slot's own label for a crystal you haven't got yet
const UNCOLLECTED = /find this crystal/i;
const BUNDLE = /crystal nucleus loot bundle/i;

const rand = (a, b) => a + Math.random() * (b - a);
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const cap = (w) => w[0].toUpperCase() + w.slice(1).toLowerCase();
// a stand's own text, without the default "Armor Stand" name the blank ones report
function textOf(e) {
  const parts = [e.customName || "", ...(e.nametagLines || []), e.name || ""].map((t) => util.stripColor(t).trim());
  return [...new Set(parts.filter((t) => t && t !== "Armor Stand"))].join(" / ");
}

// every column of hologram stands in the slot ring, nearest the middle first; name/state filled from their text
function findSlots() {
  const cols = [];
  for (const e of entity.near(RING_MAX + NEAR_NUCLEUS + 10)) {
    if (e.player || !/armor_stand/.test(e.type || "")) continue;
    const r = flatDist(e, NUCLEUS);
    if (r < RING_MIN || r > RING_MAX || e.y < NUCLEUS.y + SLOT_MIN_DY || e.y > NUCLEUS.y + SLOT_MAX_DY) continue;
    let c = cols.find((q) => flatDist(q, e) < SAME_COLUMN);
    if (!c) cols.push(c = { x: e.x, z: e.z, stands: [] });
    c.stands.push({ id: e.id, y: e.y, text: textOf(e) });
  }
  return cols.filter((c) => c.stands.length >= SLOT_MIN_STANDS).map((c) => {
    c.stands.sort((a, b) => a.y - b.y);
    const text = c.stands.slice().reverse().map((s) => s.text).filter(Boolean).join(" / ");
    const m = CRYSTAL_NAME.exec(text);
    return {
      key: `${c.x.toFixed(1)},${c.z.toFixed(1)}`, x: c.x, z: c.z, y: c.stands[0].y, topY: c.stands[c.stands.length - 1].y,
      id: c.stands[0].id, ids: c.stands.map((s) => s.id), text, name: m ? cap(m[1]) : null, uncollected: UNCOLLECTED.test(text),
    };
  });
}

// block ids under a slot's column, for working out what the clickable part is
function columnBlocks(s) {
  const x = Math.floor(s.x), z = Math.floor(s.z);
  const out = [];
  for (let y = Math.floor(s.topY) + 1; y >= Math.floor(s.y) - 5; y--) out.push(`${y}:${world.blockAt(x, y, z).replace("minecraft:", "")}`);
  return out.join(" ");
}

// where to stand for a slot: on the line from it to the middle, STAND_IN blocks in, on the first open floor near y 109
function standSpot(s, standIn) {
  const dx = NUCLEUS.x - s.x, dz = NUCLEUS.z - s.z, d = Math.hypot(dx, dz) || 1;
  const x = s.x + dx / d * standIn, z = s.z + dz / d * standIn;
  const bx = Math.floor(x), bz = Math.floor(z);
  const air = (y) => !world.isSolid({ x: bx, y, z: bz });
  for (const feet of [109, 110, 108, 111, 107, 112, 106]) {
    if (world.isSolid({ x: bx, y: feet - 1, z: bz }) && air(feet) && air(feet + 1)) return { x: bx + 0.5, y: feet, z: bz + 0.5 };
  }
  return { x: bx + 0.5, y: 109, z: bz + 0.5 };
}

// where a player aims to place: the slot's column just above its floating labels (the user's screenshot, 01:45: the
// crosshair on the label column, with minecraft outlining the barrier box there). looking at it from the standing
// spot, the crosshair ray meets the slot's barrier wall first, which is the block every manual click hit
const aimPoint = (s) => ({ x: s.x, y: Math.floor(s.topY) + 1.5, z: s.z });

// the first barrier of the slot along the line from your eyes to its aim point, as the crosshair will meet it
function aimedBarrier(s) {
  const eye = world.eyePos(), a = aimPoint(s);
  const dx = a.x - eye.x, dy = a.y - eye.y, dz = a.z - eye.z, len = Math.hypot(dx, dy, dz);
  for (let t = 0; t <= Math.min(len, CLICK_REACH + 1); t += 0.05) {
    const x = Math.floor(eye.x + dx / len * t), y = Math.floor(eye.y + dy / len * t), z = Math.floor(eye.z + dz / len * t);
    const id = world.blockAt(x, y, z);
    if (id === "minecraft:barrier") return { x, y, z, d: t };
    if (world.isSolid({ x, y, z })) return null;
  }
  return null;
}

// the slot's barrier block nearest your eyes, in click reach, or null
function nearestBarrier(s) {
  const eye = world.eyePos();
  let best = null;
  for (let x = Math.floor(s.x - BARRIER_BOX); x <= Math.floor(s.x + BARRIER_BOX); x++) {
    for (let z = Math.floor(s.z - BARRIER_BOX); z <= Math.floor(s.z + BARRIER_BOX); z++) {
      for (let y = BARRIER_Y[0]; y <= BARRIER_Y[1]; y++) {
        if (world.blockAt(x, y, z) !== "minecraft:barrier") continue;
        const d = Math.hypot(x + 0.5 - eye.x, y + 0.5 - eye.y, z + 0.5 - eye.z);
        if (d <= CLICK_REACH && (!best || d < best.d)) best = { x, y, z, d };
      }
    }
  }
  return best;
}

// roughly where the slot's barrier wall faces the middle (the user's clicks hit it 4.5-5.5 blocks in, y 111-112):
// something to look at while walking up, instead of the empty air the stands float in
function wallPoint(s) {
  const dx = NUCLEUS.x - s.x, dz = NUCLEUS.z - s.z, d = Math.hypot(dx, dz) || 1;
  return { x: s.x + dx / d * 4.5, y: 111.5, z: s.z + dz / d * 4.5 };
}

const inSlotBox = (b, s) => !!b && Math.abs(b.x + 0.5 - s.x) <= BARRIER_BOX + 0.5 && Math.abs(b.z + 0.5 - s.z) <= BARRIER_BOX + 0.5;

// a hotbar slot to click with: empty first, else anything but a teleport item (the aspect of the void tried to warp on
// the user's own clicks). anything else is fine, the user said, a terminator shooting included
const TELEPORT = /aspect of the (void|end)|etherwarp|ether transmission|instant transmission/i;
function harmlessSlot() {
  for (let i = 0; i < 9; i++) if (!player.itemInfo(i)) return i;
  const ether = player.etherwarpSlot();
  for (let i = 0; i < 9; i++) {
    const it = player.itemInfo(i);
    if (i === ether || !it) continue;
    const text = [it.id || "", util.stripColor(it.name || ""), ...Array.from(it.lore || []).map((l) => util.stripColor(l))].join(" | ");
    if (!TELEPORT.test(text)) return i;
  }
  return -1;
}

// for the button: everything around the nucleus, so the slot matching can be checked against what's really there
function logEntities(log) {
  const list = entity.near(RING_MAX + NEAR_NUCLEUS + 10).filter((e) => !e.player && flatDist(e, NUCLEUS) <= RING_MAX + 5);
  log("ENTITIES", `${list.length} non-player entities within ${RING_MAX + 5} of the nucleus (${NUCLEUS.x}, ${NUCLEUS.z}), you at ${fmt(player.pos())}`);
  for (const e of list) {
    const head = (e.equipment || []).find((q) => q.slot === "head");
    log("ENTITY", `${e.id} ${e.type} at ${fmt(e)} text="${textOf(e)}"${head ? ` head="${util.stripColor(head.name || "")}" ${head.id || ""}` : ""}`);
  }
  for (const s of findSlots()) log("COLUMN", `slot ${s.key} ${s.name || "?"}: ${columnBlocks(s)}`);
  return list.length;
}

// opts.clickUncollected(): test switch, click slots whose label says the crystal isn't collected yet (the server
// answers "You have not found this Crystal yet!", which shows the click works)
module.exports = function createRunner(tracer, onEnd, opts = {}) {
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
    // back to what was held before the run (it switches to an empty slot to click)
    if (run.handSlot !== undefined && run.handSlot >= 0 && run.heldBefore >= 0 && player.heldItemSlot() === run.handSlot) player.setHeldItemSlot(run.heldBefore);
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

  // true once an empty (or harmless) hotbar slot is in hand; switches to it otherwise. the aspect of the void tried to
  // warp on every manual click ("There are blocks in the way!")
  function holdHarmless() {
    if (run.handSlot === undefined) {
      run.handSlot = harmlessSlot();
      if (run.handSlot < 0) {
        finish(false, "every hotbar slot holds a teleport item, nothing to click with (free one up)");
        return false;
      }
      tracer.log("HAND", `clicking with hotbar slot ${run.handSlot + 1} (${player.itemInfo(run.handSlot) ? `"${util.stripColor(player.itemInfo(run.handSlot).name || "")}"` : "empty"}), was slot ${player.heldItemSlot() + 1}`);
    }
    if (player.heldItemSlot() === run.handSlot) {
      run.swapTicks = 0;
      return true;
    }
    if (++run.swapTicks > 20) {
      finish(false, `couldn't switch to hotbar slot ${run.handSlot + 1}`);
      return false;
    }
    player.setHeldItemSlot(run.handSlot);
    return false;
  }

  const testing = () => !!(opts.clickUncollected && opts.clickUncollected());
  const slot = () => run.slots[run.current];
  const reachOf = (s) => Math.hypot(player.x() - s.x, player.z() - s.z);
  const label = (s) => s.name || `the slot at (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`;
  // re-read a slot's text (it only loads up close)
  function refresh(key) {
    const now = findSlots().find((q) => q.key === key);
    if (now && now.text) Object.assign(run.slots[key], { text: now.text, name: now.name, uncollected: now.uncollected, ids: now.ids, id: now.id });
    return run.slots[key];
  }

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
      if (found.length < CRYSTALS.length && elapsed() < FIND_WAIT_MS) return;
      if (!found.length) {
        logEntities(tracer.log);
        return finish(false, "no crystal slots found around the nucleus (the entity list is in latest.log, [NUC] ENTITY lines)");
      }
      run.slots = {};
      for (const f of found) {
        run.slots[f.key] = f;
        tracer.log("SLOT", `${f.key} ${f.name || "?"} stands ${f.ids.join(",")} y ${f.y.toFixed(2)}-${f.topY.toFixed(2)} "${f.text}" column ${columnBlocks(f)}`);
      }
      if (found.length < CRYSTALS.length) {
        tracer.log("WARN", `only ${found.length} of ${CRYSTALS.length} slots found`);
        logEntities(tracer.log);
      }
      run.todo = found.map((f) => f.key);
      enter("next");
    },

    // nearest slot not done yet
    next() {
      if (!run.todo.length) return wrapUp();
      // never walk up to a slot with the aspect of the void (or a rod/bow) in hand: a right click there tries to warp.
      // switched before a slot is picked, so the tick spent switching doesn't skip one
      if (!holdHarmless()) return;
      stats.note(`${run.placed.length + run.already.length}/${CRYSTALS.length} placed`);
      const p = player.pos();
      run.todo.sort((a, b) => flatDist(p, run.slots[a]) - flatDist(p, run.slots[b]));
      run.current = run.todo.shift();
      run.tries = 0;
      run.clickedAt = 0;
      run.aimedAt = 0;
      run.walk = null;
      run.labelWaitAt = 0;
      run.missedAims = 0;
      run.swapTicks = 0;
      run.reapproached = false;
      run.target = null;
      run.spot = null;
      const s = refresh(run.current);
      if (s.uncollected && !testing()) return skip(`not collected yet (its label: "${s.text}")`, true);
      tracer.log("SLOT", `${label(s)}: ${reachOf(s).toFixed(1)} blocks away`);
      enter(aimedBarrier(s) && aimedBarrier(s).d <= CLICK_REACH ? "click" : "walkTo");
    },

    walkTo() {
      const s = slot();
      const d = reachOf(s);
      if (run.stepTicks === 1) {
        // the stands float over a pit in the slot: stand where a player does, a few blocks in toward the middle
        run.spot = standSpot(s, run.reapproached ? STAND_IN_CLOSER : STAND_IN);
        const started = walk(run.spot, { arrivalRange: STAND_ARRIVAL - 0.5, endLook: wallPoint(s) });
        tracer.log("WALK", `to ${label(s)}: standing spot ${fmt(run.spot)} from ${d.toFixed(1)} blocks, started=${started}`);
        if (!started) return skip("no path to it");
        return;
      }
      const ds = flatDist(player.pos(), run.spot);
      if (ds <= STAND_ARRIVAL && player.onGround() && (walkDone() || run.stepTicks > 3)) {
        nav.stop();
        player.resetWASD();
        return enter("click");
      }
      if (walkFailed()) return skip(`the path there failed ${ds.toFixed(1)} blocks away`);
      if (walkDone() && ds > STAND_ARRIVAL) return skip(`the walk ended ${ds.toFixed(1)} blocks from the standing spot`);
      if (elapsed() > WALK_TIMEOUT_MS) skip(`never got there (${d.toFixed(1)} blocks away)`);
    },

    // up close: read the slot's label (skip a crystal you haven't got), then face its lowest stand and click it
    click() {
      const s = run.slots[run.current];
      if (!run.clickedAt && !run.tries) {
        refresh(run.current);
        if (s.uncollected && !testing()) return skip(`not collected yet (its label: "${s.text}")`, true);
        if (!s.text && !run.labelWaitAt) run.labelWaitAt = Date.now();
        if (!s.text && Date.now() - run.labelWaitAt < LABEL_WAIT_MS) return;
      }
      if (run.clickedAt) {
        const placed = tracer.chatSince(run.clickedAt, PLACED);
        if (placed) {
          const name = cap(PLACED.exec(placed.text)[1]);
          s.name = name;
          run.placed.push(name);
          tracer.log("PLACE", `${name} placed at ${s.key} after ${run.tries} click(s): "${placed.text}"`);
          run.nextAt = Date.now() + rand(AFTER_PLACE_MS[0], AFTER_PLACE_MS[1]);
          return enter("pause");
        }
        const already = tracer.chatSince(run.clickedAt, ALREADY);
        if (already) {
          run.already.push(label(s));
          tracer.log("PLACE", `${label(s)} was already placed: "${already.text}"`);
          return enter("next");
        }
        const notFound = tracer.chatSince(run.clickedAt, NOT_FOUND);
        if (notFound) {
          if (testing()) tracer.log("PLACE", `${label(s)}: the click worked, the server answered "${notFound.text}"`);
          return skip(`not collected yet ("${notFound.text}")`, true);
        }
        if (Date.now() - run.clickedAt < CONFIRM_MS) return;
      }
      if (run.tries >= CLICK_TRIES) return skip(`no reply after ${run.tries} clicks (label: "${s.text || "none"}")`);
      if (!holdHarmless()) return;
      if (!run.aimedAt) {
        // aim where a player does (the label column); only if that line is blocked or out of reach, the nearest barrier
        const viaLabel = aimedBarrier(s);
        run.target = viaLabel && viaLabel.d <= CLICK_REACH ? viaLabel : nearestBarrier(s);
        run.aimAt = viaLabel && viaLabel.d <= CLICK_REACH ? aimPoint(s) : run.target && { x: run.target.x + 0.5, y: run.target.y + 0.5, z: run.target.z + 0.5 };
        if (!run.target) {
          if (run.reapproached) return skip("no barrier block of it in reach");
          run.reapproached = true;
          tracer.log("WARN", `no barrier of ${label(s)} within ${CLICK_REACH} blocks from ${fmt(player.pos())}, walking ${STAND_IN_CLOSER} blocks in from it`);
          return enter("walkTo");
        }
        rotation.generalRotateToVec(run.aimAt.x, run.aimAt.y, run.aimAt.z);
        run.aimedAt = Date.now();
        tracer.log("AIM", `${label(s)}: aiming at ${fmt(run.aimAt)} (${viaLabel && viaLabel.d <= CLICK_REACH ? "its label column, like a player" : "nearest barrier, the label column was blocked or out of reach"}), expecting barrier ${run.target.x} ${run.target.y} ${run.target.z}`);
        return;
      }
      if (!rotation.generalIsDone() && Date.now() - run.aimedAt < 1500) return;
      const block = player.mouseOverBlock();
      const onIt = !!block && world.blockAt(block.x, block.y, block.z) === "minecraft:barrier" && inSlotBox(block, s);
      if (!onIt && Date.now() - run.aimedAt < CROSSHAIR_WAIT_MS) return;
      run.aimedAt = 0;
      if (!onIt) {
        run.missedAims = (run.missedAims || 0) + 1;
        tracer.log("WARN", `crosshair not on ${label(s)}'s barrier (${block ? `on ${block.x} ${block.y} ${block.z} ${world.blockAt(block.x, block.y, block.z)}` : "on nothing"}), aimed at ${run.target.x} ${run.target.y} ${run.target.z}`);
        if (run.missedAims >= CLICK_TRIES) return skip("couldn't get the crosshair onto its barrier");
        return;
      }
      run.tries++;
      run.clickedAt = Date.now();
      // a plain left click on the barrier (the user's call: no right click needed)
      const ok = player.leftClick();
      tracer.log("CLICK", `${label(s)} #${run.tries} left click ok=${ok} on barrier ${block.x} ${block.y} ${block.z} (${run.target.d.toFixed(1)} from the eye) from ${fmt(player.pos())}, held slot ${run.handSlot + 1}, label "${s.text || "none"}"`);
    },

    pause() {
      if (Date.now() >= run.nextAt) enter("next");
    },
  };

  // final: a crystal you haven't got, which a second pass can't fix
  function skip(why, final) {
    const s = run.slots[run.current];
    if (final) run.uncollected.push(label(s));
    else {
      run.skipped.push(`${label(s)} (${why})`);
      run.skippedNames.push(run.current);
    }
    tracer.log("WARN", `skipping ${label(s)}: ${why}`);
    nav.stop();
    player.resetWASD();
    enter("next");
  }

  function wrapUp() {
    // slots skipped on the first pass get one more (a walk that went wrong, a click that didn't land)
    if (run.skipped.length && !run.secondPass && stats.canRecover("skipped slots")) {
      run.secondPass = true;
      const again = run.skippedNames.slice();
      if (again.length) {
        const names = again.map((k) => label(run.slots[k])).join(", ");
        stats.recover("next", "next", `skipped ${names}`);
        say(`§eone more go at ${names}`);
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
    if (run.uncollected.length) parts.push(`not collected yet: ${run.uncollected.join(", ")}`);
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
        placed: [], already: [], skipped: [], skippedNames: [], uncollected: [], secondPass: false, labelWaitAt: 0, heldBefore: player.heldItemSlot(), startedAt: Date.now() };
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
    target: () => (run && run.step === "click" && run.target ? run.target : null),
    slots: () => (run ? Object.values(run.slots).map((s) => ({ ...s, done: !!s.name && (run.placed.includes(s.name) || run.already.includes(s.name)), current: s.key === run.current })) : []),
  };
};

module.exports.findSlots = findSlots;
module.exports.logEntities = logEntities;
module.exports.CRYSTALS = CRYSTALS;
module.exports.textOf = textOf;
module.exports.NUCLEUS = NUCLEUS;
