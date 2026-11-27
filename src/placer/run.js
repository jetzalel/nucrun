// crystal placer: at the crystal nucleus, etherwarp next to each of the five crystal boxes and click it until
// "✦ You placed the <name> Crystal!", nearest first, then walk onto the loot spot. the boxes are skyhanni's
// (NucleusBarriersBox.kt): the same barrier volumes it draws, fixed in every lobby
const createTravel = require("./travel");
// the module's own walks and planner warps, planned off the game thread (see walker.js)
const walker = require("./walker");
const createRunStats = require("./runstat");

const CRYSTALS = ["Amber", "Amethyst", "Jade", "Sapphire", "Topaz"];
const CRYSTAL_NAME = /\b(amber|amethyst|jade|sapphire|topaz)\b/i;
// "/warp nucleus" lands here; the nucleus itself is the middle of the hollows
const NUCLEUS = { x: 513.5, y: 106, z: 513.5 };
const WARP_SPOT = { x: 513.5, y: 106, z: 526.5 };
const NEAR_NUCLEUS = 30;
// skyhanni's boxes, block corners (max is the far edge): each is a 11x13x11 volume of barriers over the slot's pit
const BOXES = [
  { name: "Amber", min: { x: 474, y: 111, z: 524 }, max: { x: 485, y: 124, z: 535 } },
  { name: "Amethyst", min: { x: 474, y: 111, z: 492 }, max: { x: 485, y: 124, z: 503 } },
  { name: "Topaz", min: { x: 508, y: 111, z: 473 }, max: { x: 519, y: 124, z: 484 } },
  { name: "Jade", min: { x: 542, y: 111, z: 492 }, max: { x: 553, y: 124, z: 503 } },
  { name: "Sapphire", min: { x: 542, y: 111, z: 524 }, max: { x: 553, y: 124, z: 535 } },
];
// a slot's hologram stands float over the middle of its box; their text only loads within ~15 blocks
const STAND_MAX_DY = 10;
const CLICK_REACH = 4.5;
// landing spots for the etherwarp: eyes this close to the box (a block closer than 3.8, the user's call; 3.8 only
// where nothing closer is open), at least this far out from it (not in the pit)
const LAND_REACH = 2.8;
const LAND_REACH_FALLBACK = 3.8;
const LAND_MIN_GAP = 1;
const LAND_SEARCH = 5;
const LAND_FLOORS = [112, 104];
// roof landings, bal style: the roof's edge row nearest us, a random block along it, and the claim click on the roof
// block 2 in from there, up to 2 toward the middle along the edge
const ROOF_HALF = 5;
const ROOF_CLAIM_BACK = 2;
const ROOF_CLAIM_IN = 2;
const EDGES = [
  { name: "+z", nx: 0, nz: 1 },
  { name: "-z", nx: 0, nz: -1 },
  { name: "+x", nx: 1, nz: 0 },
  { name: "-x", nx: -1, nz: 0 },
];
const WARP_TIMEOUT_MS = 6000;
const WARP_QUICK_FAIL_MS = 1500;
// aim this far inside the box's face so the crosshair ray lands on a barrier, not the edge between two
const AIM_INSET = 0.3;
const STAND_ARRIVAL = 1.2;
const WALK_TIMEOUT_MS = 12000;
const CLICK_TRIES = 3;
const CONFIRM_MS = [1400, 2300];
const CROSSHAIR_WAIT_MS = [400, 900];
// [usual, least, most] for tailed(): after a placement, and from the crosshair landing to the click
const AFTER_PLACE_MS = [70, 30, 300];
const REACT_MS = [25, 0, 120];
// steps run on in the same tick (a tick was lost at each: 11-23 0.1s landed -> aim, 0.15s placed -> next warp)
const SAME_TICK = /^(next|warp|click)$/;
// the spot on the roof needing the least turn from where we look (11-23: far ones took 0.54s median, one 1.00s)
const AIM_REACH = 3.75;
const AIM_MAX_PITCH = 72;
const AIM_EDGE = 0.14;
const AIM_SAMPLES = 3;
// any of those within this much turn of the least
const AIM_NEAR_DEG = 4;
// see walk() / walkFailed()
const WALK_SETTLE_MS = 250;
const WALK_RETRIES = 1;
// once all five are in, the bundle's loot lands on the floor south of the middle; walking onto it picks a few up and
// the rest goes straight to the inventory (user, 2026-10-20: stood at 513.4, 106, 551.9)
const LOOT_SPOT = { x: 513.5, y: 106, z: 551.5 };
const LOOT_FLOOR = { x: 513, y: 105, z: 551 };
// everyone's macro warps onto that one block: any free one beside it does, the loot is in pickup range from there
const LOOT_SPREAD = 1;
const LOOT_ARRIVAL = 1.5;
const LOOT_TIMEOUT_MS = 15000;
const LOOT_LINGER_MS = 1200;
// a loot retry walks one block off where we stand (forward, then left, then right): 20:14 the widget kept "Placed"
// 100s after the bundle, an item left on the floor, and every crystal of the next run was refused till then
const LOOT_NUDGE_NEAR = 4;
const LOOT_NUDGE_MS = 1000;

// "✦ You placed the Sapphire Crystal!" (seen 23:48 in game); the others are guesses at the refusals, only logged
const PLACED = /you placed the (amber|amethyst|jade|sapphire|topaz) crystal/i;
const ALREADY = /already placed/i;
// "You have not found this Crystal yet! Place it here when you have found it!" (01:07)
const NOT_FOUND = /ha(ve|s)n'?t (found|obtained)|have not found this crystal|don'?t have|need to find/i;
// the slot's own label for a crystal you haven't got yet
const UNCOLLECTED = /find this crystal/i;

const rand = (a, b) => a + Math.random() * (b - a);
const skewed = (a, b) => a + (b - a) * [Math.random(), Math.random(), Math.random(), Math.random()].sort((x, y) => x - y)[1];
// mostly near `mid`, now and then a good deal longer, never under `min`
const tailed = (mid, min, max) => {
  const spread = (Math.random() + Math.random() + Math.random()) * 2 / 3 - 1;
  const slow = Math.random() < 0.07 ? rand(1.8, 4) : 1;
  return Math.max(min * rand(1, 1.15), Math.min(max, mid * Math.exp(spread * 0.9) * slow));
};
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// a stand's own text, without the default "Armor Stand" name the blank ones report
// the tab list's crystal widget: "Sapphire: ✔ Placed", "Sapphire: ✖ Not Placed" (have it)
function tabCrystals() {
  const out = {};
  for (const raw of Array.from(skyblock.tablist() || [])) {
    const m = /^(amber|amethyst|jade|sapphire|topaz):\s*(.*)$/i.exec(String(raw).replace(/§./g, "").trim());
    if (!m) continue;
    const name = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
    if (/not placed/i.test(m[2])) out[name] = "have";
    else if (/placed/i.test(m[2])) out[name] = "placed";
  }
  return out;
}

function textOf(e) {
  const parts = [e.customName || "", ...(e.nametagLines || []), e.name || ""].map((t) => util.stripColor(t).trim());
  return [...new Set(parts.filter((t) => t && t !== "Armor Stand"))].join(" / ");
}

const inBox = (b, x, y, z) => x >= b.min.x && x < b.max.x && y >= b.min.y && y < b.max.y && z >= b.min.z && z < b.max.z;
// distance from a point to the box (0 inside)
function boxDist(b, p) {
  const dx = Math.max(b.min.x - p.x, 0, p.x - b.max.x);
  const dy = Math.max(b.min.y - p.y, 0, p.y - b.max.y);
  const dz = Math.max(b.min.z - p.z, 0, p.z - b.max.z);
  return Math.hypot(dx, dy, dz);
}
const RING_SCAN = 90;
const flatGap = (b, x, z) => Math.hypot(Math.max(b.min.x - x, 0, x - b.max.x), Math.max(b.min.z - z, 0, z - b.max.z));

// the five boxes, each with the text of whatever stands float over it (blank from afar)
function findSlots() {
  const stands = entity.near(RING_SCAN).filter((e) => !e.player && /armor_stand/.test(e.type || ""));
  return BOXES.map((b) => {
    const mine = stands.filter((e) => inBox(b, e.x, b.min.y, e.z) && e.y >= NUCLEUS.y && e.y <= b.min.y + STAND_MAX_DY);
    mine.sort((a, c) => c.y - a.y);
    const text = [...new Set(mine.map(textOf).filter(Boolean))].join(" / ");
    return {
      key: b.name, name: b.name, box: b, x: (b.min.x + b.max.x) / 2, z: (b.min.z + b.max.z) / 2,
      ids: mine.map((e) => e.id), text, uncollected: UNCOLLECTED.test(text),
    };
  });
}

// its roof has loaded: a placer started right after a warp skipped two boxes that weren't there yet (11-23 20:18)
const BOX_LOAD_MS = 2000;
function boxLoaded(s) {
  const b = s.box, y = b.max.y - 1;
  for (let x = b.min.x; x < b.max.x; x += 2) for (let z = b.min.z; z < b.max.z; z += 2) if (world.blockAt(x, y, z) === "minecraft:barrier") return true;
  return false;
}

// where to etherwarp for a slot: an open floor block outside its box, eyes within LAND_REACH of it, nearest the
// middle of the nucleus first (that side always has floor; the outer side is the cave wall)
// another player on a spot (11-19: a script user stood in us at a claim, the crosshair sat on them): spots under
// someone aren't picked, and one standing in us at the click sends us to a free spot after a random beat
const CROWD_TAKEN = 1.0;
// a spot this clear of everyone first
const CROWD_ROOM = 2;
const CROWD_DY = 2;
const CROWD_WAIT_MS = [200, 600];
const CROWD_MOVES = 3;
const others = () => (typeof entity !== "undefined" && typeof entity.players === "function" ? Array.from(entity.players(12) || []) : []);
const takenAt = (x, y, z, list = others(), room = CROWD_TAKEN) => list.find((pl) => Math.hypot(pl.x - (x + 0.5), pl.z - (z + 0.5)) < room && Math.abs(pl.y - (y + 1)) < CROWD_DY) || null;

function landingSpot(s, maxReach) {
  const near = others();
  const b = s.box;
  let best = null;
  for (let x = b.min.x - LAND_SEARCH; x < b.max.x + LAND_SEARCH; x++) {
    for (let z = b.min.z - LAND_SEARCH; z < b.max.z + LAND_SEARCH; z++) {
      if (flatGap(b, x + 0.5, z + 0.5) < LAND_MIN_GAP) continue;
      for (let y = LAND_FLOORS[0]; y >= LAND_FLOORS[1]; y--) {
        if (!world.isSolid({ x, y, z }) || world.blockAt(x, y, z) === "minecraft:barrier") continue;
        if (world.isSolid({ x, y: y + 1, z }) || world.isSolid({ x, y: y + 2, z })) break;
        if (takenAt(x, y, z, near)) break;
        const reach = boxDist(b, { x: x + 0.5, y: y + 1 + 1.62, z: z + 0.5 });
        if (reach > maxReach) break;
        const score = flatDist({ x: x + 0.5, z: z + 0.5 }, NUCLEUS);
        if (!best || score < best.score) best = { x, y, z, reach, score };
        break;
      }
    }
  }
  return best;
}

// the roof is up to 60 off when its spot is picked
const ROOF_SEE = 80;
const roofOthers = (y) => (typeof entity !== "undefined" && typeof entity.players === "function" ? Array.from(entity.players(ROOF_SEE) || []) : []).filter((pl) => Math.abs(pl.y - (y + 1)) < CROWD_DY);

// the top barrier row's edge nearest `from`, a random block along it (the rest nearest that one if it isn't open),
// standing on the barrier with two blocks of air over it
function roofSpot(s, from) {
  const b = s.box, cx = b.min.x + ROOF_HALF, cz = b.min.z + ROOF_HALF, y = b.max.y - 1;
  const out = (e) => (from.x - (cx + 0.5)) * e.nx + (from.z - (cz + 0.5)) * e.nz;
  const edge = EDGES.reduce((best, e) => (out(e) > out(best) ? e : best));
  const pick = Math.floor(rand(-ROOF_HALF, ROOF_HALF + 1));
  const offs = [];
  for (let o = -ROOF_HALF; o <= ROOF_HALF; o++) offs.push(o);
  offs.sort((a, c) => Math.abs(a - pick) - Math.abs(c - pick));
  const near = roofOthers(y);
  for (const room of [CROWD_ROOM, CROWD_TAKEN]) for (const off of offs) {
    const x = cx + edge.nx * ROOF_HALF + (edge.nx ? 0 : off), z = cz + edge.nz * ROOF_HALF + (edge.nz ? 0 : off);
    if (world.blockAt(x, y, z) !== "minecraft:barrier") continue;
    if (world.isSolid({ x, y: y + 1, z }) || world.isSolid({ x, y: y + 2, z })) continue;
    if (takenAt(x, y, z, near, room)) continue;
    const along = clamp(-off, -ROOF_CLAIM_IN, ROOF_CLAIM_IN);
    const claim = { x: x - edge.nx * ROOF_CLAIM_BACK + (edge.nx ? 0 : along), y, z: z - edge.nz * ROOF_CLAIM_BACK + (edge.nz ? 0 : along) };
    return { x, y, z, roof: true, edge: edge.name, off, picked: pick, claim, reach: 1.62 };
  }
  return null;
}

// a floor spot to walk to, for when the roof warp didn't work out
const floorSpot = (s) => landingSpot(s, LAND_REACH) || landingSpot(s, LAND_REACH_FALLBACK);

// angle of a slot around the nucleus; it grows clockwise seen from above (+x east, +z south)
const ringAngle = (s) => Math.atan2(s.z - NUCLEUS.z, s.x - NUCLEUS.x);

// where to aim: the point of the box nearest your eyes, pulled AIM_INSET inside, so the ray meets its near face.
// on the roof, the claim block's top instead of straight down at your feet
function aimPoint(s, spot) {
  if (spot && spot.roof && spot.claim) return { x: spot.claim.x + 0.5, y: spot.claim.y + 1 - AIM_INSET, z: spot.claim.z + 0.5 };
  const b = s.box, eye = world.eyePos();
  return {
    x: clamp(eye.x, b.min.x + AIM_INSET, b.max.x - AIM_INSET),
    y: clamp(eye.y, b.min.y + AIM_INSET, b.max.y - AIM_INSET),
    z: clamp(eye.z, b.min.z + AIM_INSET, b.max.z - AIM_INSET),
  };
}

// the first barrier of the slot along the line from your eyes to its aim point, as the crosshair will meet it
function aimedBarrier(a) {
  const eye = world.eyePos();
  const dx = a.x - eye.x, dy = a.y - eye.y, dz = a.z - eye.z, len = Math.hypot(dx, dy, dz);
  for (let t = 0; t <= Math.min(len, CLICK_REACH + 1); t += 0.05) {
    const x = Math.floor(eye.x + dx / len * t), y = Math.floor(eye.y + dy / len * t), z = Math.floor(eye.z + dz / len * t);
    const id = world.blockAt(x, y, z);
    if (id === "minecraft:barrier") return { x, y, z, d: t };
    if (world.isSolid({ x, y, z })) return null;
  }
  return null;
}

// null when nothing on the roof is in reach (stood beside the box): aimPoint's nearest point then
function nearestAim(s) {
  const b = s.box, eye = world.eyePos(), y = b.max.y - 1;
  if (eye.y < b.max.y) return null;
  const found = [];
  for (let x = Math.max(b.min.x, Math.floor(eye.x - AIM_REACH)); x <= Math.min(b.max.x - 1, Math.floor(eye.x + AIM_REACH)); x++) {
    for (let z = Math.max(b.min.z, Math.floor(eye.z - AIM_REACH)); z <= Math.min(b.max.z - 1, Math.floor(eye.z + AIM_REACH)); z++) {
      for (let i = 0; i < AIM_SAMPLES; i++) {
        const p = { x: x + rand(AIM_EDGE, 1 - AIM_EDGE), y: b.max.y - 0.02, z: z + rand(AIM_EDGE, 1 - AIM_EDGE) };
        const dx = p.x - eye.x, dz = p.z - eye.z, flat = Math.hypot(dx, dz);
        if (Math.hypot(flat, p.y - eye.y) > AIM_REACH) continue;
        const pitch = Math.atan2(eye.y - p.y, flat) * 180 / Math.PI;
        if (pitch > AIM_MAX_PITCH) continue;
        const yaw = Math.abs((((Math.atan2(-dx, dz) * 180 / Math.PI - player.yaw()) % 360) + 540) % 360 - 180);
        found.push({ p, x, z, turn: Math.hypot(yaw, pitch - player.pitch()) });
      }
    }
  }
  found.sort((f, g) => f.turn - g.turn);
  const good = [];
  for (const f of found) {
    if (good.length && f.turn > good[0].turn + AIM_NEAR_DEG) break;
    const hit = aimedBarrier(f.p);
    if (hit && hit.x === f.x && hit.y === y && hit.z === f.z) good.push({ ...f, hit });
  }
  return good.length ? good[Math.floor(Math.random() * good.length)] : null;
}

const eyeReach = (s) => boxDist(s.box, world.eyePos());
const inSlotBox = (blk, s) => !!blk && inBox(s.box, blk.x, blk.y, blk.z);

// a hotbar slot to click with: empty first, else anything but a teleport item (the aspect of the void tried to warp on
// the user's own clicks). anything else is fine, the user said, a terminator shooting included
const TELEPORT = /aspect of the (void|end)|etherwarp|ether transmission|instant transmission/i;
function harmlessSlot() {
  for (let i = 0; i < 8; i++) if (!player.itemInfo(i)) return i;
  const ether = player.etherwarpSlot();
  for (let i = 0; i < 8; i++) {
    const it = player.itemInfo(i);
    if (i === ether || !it) continue;
    const text = [it.id || "", util.stripColor(it.name || ""), ...Array.from(it.lore || []).map((l) => util.stripColor(l))].join(" | ");
    if (!TELEPORT.test(text)) return i;
  }
  return -1;
}

// everything around the nucleus, for checking the boxes against what's really there
function logEntities(log) {
  const list = entity.near(RING_SCAN).filter((e) => !e.player && flatDist(e, NUCLEUS) <= 50);
  log("ENTITIES", `${list.length} non-player entities within 50 of the nucleus (${NUCLEUS.x}, ${NUCLEUS.z}), you at ${fmt(player.pos())}`);
  for (const e of list) log("ENTITY", `${e.id} ${e.type} at ${fmt(e)} text="${textOf(e)}"`);
  return list.length;
}

module.exports = function createRunner(tracer, onEnd) {
  let run = null;
  const stepper = walker.stepOff.createStepper();
  const stats = createRunStats({ tag: "[NUC]", title: "Crystal Placer" });

  function say(msg) {
    script.chat(`§dCrystal Placer: §f${msg}`);
    tracer.log("RUN", msg);
  }

  // everything about a click the server didn't answer (11-23: 2 of 26, no reason found)
  function logNoReply(s) {
    const c = run.lastClick;
    if (!c) return;
    run.lastClick = null;
    const heard = tracer.chatSince(run.clickedAt, /^(?![\d,]+\/[\d,]+ ).*\S/);
    tracer.log("NOREPLY", `${s.name} #${run.tries}: block ${c.block.x} ${c.block.y} ${c.block.z} ${c.blockOut.toFixed(2)} out, box ${c.out.toFixed(2)} out, ${c.turning ? "mid turn" : "turn done"} ${c.sinceAim}ms after the aim, ${c.sinceLand}ms after landing, look ${c.yaw.toFixed(1)}/${c.pitch.toFixed(1)}, ${c.ground ? "on ground" : "in the air"}, label "${s.text || "none"}", first chat since: ${heard ? `"${heard.text}"` : "none"}`);
  }

  // the governor: from here on only the loot is left (11-25 15:25: dropped in the loot step, it placed again and failed)
  function tellAllIn() {
    if (run.placed.length + run.already.length === CRYSTALS.length) stats.signal({ allIn: true });
  }

  function release() {
    if (run && run.trip) run.trip.stop();
    stepper.stop();
    walker.ether.stop();
    walker.stop();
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

  // walker.failed() / finished() can still hold the previous walk's result for a tick or two after a new walkTo, so
  // both only count once the walk has settled, and a failed walk is asked for once more
  function walk(target, options) {
    run.walk = { target, options, at: Date.now(), retries: 0 };
    return walker.walkTo(target, options);
  }
  const walkSettled = () => !run.walk || Date.now() - run.walk.at >= WALK_SETTLE_MS;
  const walkDone = () => !!run.walk && walkSettled() && walker.finished();
  function walkFailed() {
    const w = run.walk;
    if (!w || !walkSettled() || !walker.failed()) return false;
    if (w.retries >= WALK_RETRIES) return true;
    w.retries++;
    w.at = Date.now();
    walker.stop();
    const ok = walker.walkTo(w.target, w.options);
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

  const slot = () => run.slots[run.current];
  const label = (s) => s.name;
  // re-read a slot's label (it only loads up close)
  function refresh(key) {
    const now = findSlots().find((q) => q.key === key);
    if (now && now.text) Object.assign(run.slots[key], { text: now.text, uncollected: now.uncollected, ids: now.ids });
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
      enter(run.allIn ? "loot" : "find");
    },

    // the boxes are fixed, so this only reads whatever labels have loaded
    find() {
      run.slots = {};
      for (const f of findSlots()) {
        run.slots[f.key] = f;
        tracer.log("SLOT", `${f.name} box (${f.box.min.x}, ${f.box.min.y}, ${f.box.min.z})-(${f.box.max.x}, ${f.box.max.y}, ${f.box.max.z}) label "${f.text}"`);
      }
      // placed slots aren't travelled to. "Not Found" isn't trusted: the widget lags, and read in the tick divan
      // claimed jade it still said not found (03:54). the slot's label catches unfound ones up close instead
      const tab = tabCrystals();
      run.todo = Object.keys(run.slots).filter((k) => {
        const name = run.slots[k].name, state = tab[name];
        if (state === "placed") {
          run.already.push(name);
          tellAllIn();
          tracer.log("SLOT", `${name}: tab list says placed, skipping`);
          return false;
        }
        return true;
      });
      run.dir = Math.random() < 0.5 ? 1 : -1;
      tracer.log("SLOT", `going round ${run.dir > 0 ? "clockwise" : "counterclockwise"} from the nearest box`);
      enter("next");
    },

    // nearest slot first, then on round the ring in this run's direction
    next() {
      if (!run.todo.length) return wrapUp();
      const p = player.pos();
      if (run.lastAngle === null) {
        run.todo.sort((a, b) => boxDist(run.slots[a].box, p) - boxDist(run.slots[b].box, p));
      } else {
        const step = (k) => {
          const d = (ringAngle(run.slots[k]) - run.lastAngle) * run.dir;
          return ((d % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        };
        run.todo.sort((a, b) => step(a) - step(b));
      }
      if (!boxLoaded(run.slots[run.todo[0]])) {
        if (!run.loadAt) {
          run.loadAt = Date.now();
          tracer.log("SLOT", `${run.slots[run.todo[0]].name}: no barrier of its roof loaded yet, waiting`);
        }
        if (Date.now() - run.loadAt < BOX_LOAD_MS) return;
      }
      run.loadAt = 0;
      run.current = run.todo.shift();
      run.lastAngle = ringAngle(run.slots[run.current]);
      run.tries = 0;
      run.clickedAt = 0;
      run.aimedAt = 0;
      run.walk = null;
      run.missedAims = 0;
      run.crowdMoves = 0;
      run.crowdSince = 0;
      run.swapTicks = 0;
      run.reapproached = false;
      run.warpRetried = false;
      run.target = null;
      run.spot = null;
      const s = refresh(run.current);
      if (s.uncollected) return skip(`not collected yet (its label: "${s.text}")`, true);
      tracer.log("SLOT", `${label(s)}: eyes ${eyeReach(s).toFixed(1)} blocks from its box`);
      if (eyeReach(s) <= LAND_REACH) return enter("click");
      const roof = player.etherwarpSlot() >= 0 ? roofSpot(s, p) : null;
      if (roof) {
        run.spot = roof;
        tracer.log("SLOT", `${label(s)}: roof ${roof.edge} edge, off ${roof.off} (rolled ${roof.picked}), claim block ${roof.claim.x} ${roof.claim.y} ${roof.claim.z}`);
        return enter("warp");
      }
      run.spot = floorSpot(s);
      if (!run.spot) {
        tracer.log("WARN", `no open floor within ${LAND_REACH_FALLBACK} of ${label(s)}'s box, walking`);
        return enter("walkTo");
      }
      enter(player.etherwarpSlot() >= 0 ? "warp" : "walkTo");
    },

    // etherwarp onto the box's roof (or the floor beside it; polinex aims, picks the etherwarp item and sneaks)
    warp() {
      const s = slot(), l = run.spot;
      if (run.stepTicks === 1) tracer.log("WARP", `to ${label(s)}: ${l.roof ? "roof" : "floor"} landing (${l.x}, ${l.y}, ${l.z}) ${world.blockAt(l.x, l.y, l.z)}, eyes ${l.reach.toFixed(1)} from the box, from ${fmt(player.pos())}`);
      if (walker.ether.pathfindTo(l.x, l.y, l.z)) {
        walker.ether.stop();
        run.landedAt = Date.now();
        tracer.log("WARP", `landed at ${fmt(player.pos())}, eyes ${eyeReach(s).toFixed(1)} from ${label(s)}'s box`);
        return enter("click");
      }
      const failed = walker.ether.failed() || walker.ether.pathfindFailed();
      if (!failed && elapsed() < WARP_TIMEOUT_MS) return;
      walker.ether.stop();
      // "route keeps stalling" can end a fresh route on its first tick (Amber, 16:22)
      if (failed && elapsed() < WARP_QUICK_FAIL_MS && !run.warpRetried) {
        run.warpRetried = true;
        tracer.log("WARN", `etherwarp to ${label(s)} failed after ${elapsed()}ms at ${fmt(player.pos())}, asking once more`);
        return enter("warp");
      }
      // the roof can't be walked onto: a floor spot beside the box gets one warp, then the walk
      if (l.roof) {
        run.spot = floorSpot(s);
        run.warpRetried = false;
        tracer.log("WARN", `etherwarp onto ${label(s)}'s roof ${failed ? "failed" : "timed out"} at ${fmt(player.pos())}, ${run.spot ? "warping beside it instead" : "no floor beside it either"}`);
        if (!run.spot) return skip("no roof landing and no open floor in reach of its box");
        return enter("warp");
      }
      tracer.log("WARN", `etherwarp to ${label(s)} ${failed ? "failed" : "timed out"} at ${fmt(player.pos())}, walking instead`);
      enter("walkTo");
    },

    walkTo() {
      const s = slot();
      if (run.stepTicks === 1) {
        if (run.spot && run.spot.roof) run.spot = floorSpot(s);
        if (!run.spot) return skip("no open floor in reach of its box");
        const to = { x: run.spot.x + 0.5, y: run.spot.y + 1, z: run.spot.z + 0.5 };
        const started = walk(to, { arrivalRange: STAND_ARRIVAL - 0.5, endLook: aimPoint(s) });
        tracer.log("WALK", `to ${label(s)}: ${fmt(to)} from ${fmt(player.pos())}, started=${started}`);
        if (!started) return skip("no path to it");
        return;
      }
      const to = { x: run.spot.x + 0.5, z: run.spot.z + 0.5 };
      const ds = flatDist(player.pos(), to);
      if ((ds <= STAND_ARRIVAL || eyeReach(s) <= LAND_REACH) && player.onGround() && (walkDone() || run.stepTicks > 3)) {
        walker.stop();
        player.resetWASD();
        return enter("click");
      }
      if (walkFailed()) return skip(`the path there failed ${ds.toFixed(1)} blocks away`);
      if (walkDone() && ds > STAND_ARRIVAL) return skip(`the walk ended ${ds.toFixed(1)} blocks from the spot`);
      if (elapsed() > WALK_TIMEOUT_MS) skip(`never got there (${ds.toFixed(1)} blocks away)`);
    },

    // in reach: aim at the box's near face and left click until the server answers
    click() {
      const s = slot();
      if (!run.clickedAt && !run.tries) {
        refresh(run.current);
        if (s.uncollected) return skip(`not collected yet (its label: "${s.text}")`, true);
      }
      if (run.clickedAt) {
        const placed = tracer.chatSince(run.clickedAt, PLACED);
        if (placed) {
          run.placed.push(s.name);
          tellAllIn();
          tracer.log("PLACE", `${s.name} placed after ${run.tries} click(s): "${placed.text}"`);
          run.nextAt = Date.now() + tailed(...AFTER_PLACE_MS);
          return enter("pause");
        }
        const already = tracer.chatSince(run.clickedAt, ALREADY);
        if (already) {
          run.already.push(s.name);
          tellAllIn();
          tracer.log("PLACE", `${s.name} was already placed: "${already.text}"`);
          return enter("next");
        }
        const notFound = tracer.chatSince(run.clickedAt, NOT_FOUND);
        if (notFound) return skip(`not collected yet ("${notFound.text}")`, true);
        if (Date.now() - run.clickedAt < run.confirmMs) return;
        logNoReply(s);
      }
      if (run.tries >= CLICK_TRIES) return skip(`no reply after ${run.tries} clicks (label: "${s.text || "none"}")`);
      // never click with the aspect of the void in hand: a right click there tries to warp
      const crosshair = () => {
        const b = player.mouseOverBlock();
        return b && world.blockAt(b.x, b.y, b.z) === "minecraft:barrier" && inSlotBox(b, s) ? b : null;
      };
      if (!run.aimedAt && run.stepTicks > 1 && crosshair()) {
        const b = crosshair(), eye = world.eyePos();
        run.target = { ...b, d: Math.hypot(b.x + 0.5 - eye.x, b.y + 0.5 - eye.y, b.z + 0.5 - eye.z) };
        Object.assign(run, { aimAt: { x: b.x + 0.5, y: b.y + 0.5, z: b.z + 0.5 }, reactAt: 0, crossWait: CROSSHAIR_WAIT_MS[0], aimStartAt: Date.now(), aimedAt: Date.now() });
        tracer.log("AIM", `${s.name}: crosshair already on its box`);
      }
      // turns and swaps at once: the turn starts on the landing tick
      if (!run.aimedAt) {
        // the last try goes back to the plain point
        const aim = run.missedAims < CLICK_TRIES - 1 ? nearestAim(s) : null;
        run.aimAt = aim ? aim.p : aimPoint(s, run.spot);
        run.target = aim ? aim.hit : aimedBarrier(run.aimAt);
        if (!run.target || run.target.d > CLICK_REACH) {
          if (run.reapproached || !run.spot) return skip(`no barrier of its box in reach from ${fmt(player.pos())}`);
          run.reapproached = true;
          tracer.log("WARN", `no barrier of ${label(s)} in reach from ${fmt(player.pos())}, walking to the landing spot`);
          return enter("walkTo");
        }
        Object.assign(run, { reactAt: 0, aimStartAt: Date.now(), crossWait: rand(CROSSHAIR_WAIT_MS[0], CROSSHAIR_WAIT_MS[1]) });
        rotation.generalRotateToVec(run.aimAt.x, run.aimAt.y, run.aimAt.z);
        run.aimedAt = Date.now();
        tracer.log("AIM", `${s.name}: aiming at ${fmt(run.aimAt)} on its box${aim ? ` (${aim.turn.toFixed(0)} deg)` : ""}, expecting barrier ${run.target.x} ${run.target.y} ${run.target.z}`);
        holdHarmless();
        return;
      }
      if (!holdHarmless()) return;
      const block = player.mouseOverBlock(), onIt = !!crosshair();
      // the crosshair reaching any of its box is enough, the turn needn't finish
      if (!onIt && !rotation.generalIsDone() && Date.now() - run.aimedAt < 1500) return;
      // stepping off someone: a click as soon as the crosshair is on its box
      if (stepper.moving()) {
        const went = onIt ? (stepper.stop(), "there") : stepper.tick();
        if (went === "moving") return;
        tracer.log("CROWD", `stepped to ${fmt(player.pos())}${onIt ? ", crosshair on its box" : went === "stuck" ? " (short of the free spot)" : ""}, look unchanged`);
        run.aimedAt = Date.now();
        run.aimStartAt = Date.now();
      }
      const me = player.pos(), around = onIt ? [] : others();
      const on = onIt ? null : around.find((pl) => Math.hypot(pl.x - me.x, pl.z - me.z) < CROWD_TAKEN && Math.abs(pl.y - me.y) < CROWD_DY) || walker.stepOff.playerInLine(world.eyePos(), walker.stepOff.lookDir(player.yaw(), player.pitch()), around);
      if (on) {
        if (!run.crowdSince) {
          run.crowdSince = Date.now();
          run.crowdWait = skewed(CROWD_WAIT_MS[0], CROWD_WAIT_MS[1]);
          tracer.log("CROWD", `${on.name} is ${Math.hypot(on.x - me.x, on.z - me.z).toFixed(2)} from us at ${fmt(on)}, in the crosshair's way: moving off in ${(run.crowdWait / 1000).toFixed(1)}s unless they do`);
        }
        if (Date.now() - run.crowdSince < run.crowdWait) return;
        run.crowdSince = 0;
        if ((run.crowdMoves || 0) >= CROWD_MOVES) return skip(`${on.name} keeps standing on our spot`);
        run.crowdMoves = (run.crowdMoves || 0) + 1;
        const to = walker.stepOff.clearStep(around, (b) => world.blockAt(b.x, b.y, b.z) === "minecraft:barrier" && inSlotBox(b, s), { yaw: player.yaw(), pitch: player.pitch() });
        if (to) {
          stepper.start(to);
          tracer.log("CROWD", `stepping off ${on.name}, look unchanged: ${fmt(me)} -> ${fmt(to)}`);
          return;
        }
        run.aimedAt = 0;
        const roof = player.etherwarpSlot() >= 0 ? roofSpot(s, me) : null;
        run.spot = roof || floorSpot(s);
        if (!run.spot) return skip(`${on.name} is on our spot and no free one in reach of its box`);
        tracer.log("CROWD", `moving off ${on.name}: ${run.spot.roof ? `roof ${run.spot.edge} edge, off ${run.spot.off}` : "the floor"} at ${run.spot.x} ${run.spot.y} ${run.spot.z}`);
        return enter(player.etherwarpSlot() >= 0 ? "warp" : "walkTo");
      }
      if (run.crowdSince) tracer.log("CROWD", "nobody on our spot any more, staying");
      run.crowdSince = 0;
      if (!onIt && Date.now() - run.aimedAt < run.crossWait) return;
      if (onIt && !run.reactAt) run.reactAt = Date.now() + tailed(...REACT_MS);
      if (onIt && Date.now() < run.reactAt) return;
      if (onIt && !player.leftClick()) return;
      // an unfinished turn would fight the next warp's
      if (onIt) rotation.generalStopRotation();
      run.aimedAt = 0;
      if (!onIt) {
        run.missedAims++;
        tracer.log("WARN", `crosshair not on ${s.name}'s box (${block ? `on ${block.x} ${block.y} ${block.z} ${world.blockAt(block.x, block.y, block.z)}` : "on nothing"}), aimed at ${run.target.x} ${run.target.y} ${run.target.z}`);
        if (run.missedAims >= CLICK_TRIES) return skip("couldn't get the crosshair onto its box");
        return;
      }
      run.tries++;
      run.clickedAt = Date.now();
      run.confirmMs = rand(CONFIRM_MS[0], CONFIRM_MS[1]);
      const eyeAt = world.eyePos();
      run.lastClick = { block, out: boxDist(s.box, eyeAt), blockOut: Math.hypot(...["x", "y", "z"].map((k) => Math.max(block[k] - eyeAt[k], 0, eyeAt[k] - block[k] - 1))), turning: !rotation.generalIsDone(), sinceAim: Date.now() - run.aimStartAt, sinceLand: run.landedAt ? Date.now() - run.landedAt : -1, yaw: player.yaw(), pitch: player.pitch(), ground: player.onGround() };
      tracer.log("CLICK", `${s.name} #${run.tries} left click on barrier ${block.x} ${block.y} ${block.z} (${run.target.d.toFixed(1)} from the eye) from ${fmt(player.pos())}, held slot ${run.handSlot + 1}, label "${s.text || "none"}"`);
    },

    pause() {
      if (Date.now() >= run.nextAt) enter("next");
    },

    // all five in: etherwarp onto the loot spot (walk without an etherwarp item or when the warp fails), picking some
    // up claims the rest
    loot() {
      if (run.stepTicks === 1) {
        run.walk = null;
        if (player.etherwarpSlot() < 0) return lootWalk();
        run.lootWarp = true;
        run.lootFloor = lootFloor();
        tracer.log("LOOT", `etherwarping to (${run.lootFloor.x}, ${run.lootFloor.y}, ${run.lootFloor.z}) by the loot spot ${fmt(LOOT_SPOT)} from ${fmt(player.pos())}`);
        return;
      }
      const d = flatDist(player.pos(), LOOT_SPOT);
      if (run.lootWarp) {
        if (walker.ether.pathfindTo(run.lootFloor.x, run.lootFloor.y, run.lootFloor.z)) {
          walker.ether.stop();
        run.lootWarp = false;
        // someone landed on it as we did: a step to another one, look unchanged
        const p = player.pos(), on = takenAt(Math.floor(p.x), Math.floor(p.y) - 1, Math.floor(p.z));
        const free = on ? lootFloor() : null;
        if (free && walker.stepOff.lineOpen(p, { x: free.x + 0.5, y: p.y, z: free.z + 0.5 })) {
          stepper.start({ x: free.x + 0.5, y: p.y, z: free.z + 0.5 }, 800);
          tracer.log("CROWD", `${on.name} on our loot spot, stepping to ${free.x} ${free.z}`);
        }
        tracer.log("LOOT", `landed at ${fmt(player.pos())}`);
          return;
        }
        const failed = walker.ether.failed() || walker.ether.pathfindFailed();
        if (!failed && elapsed() < WARP_TIMEOUT_MS) return;
        walker.ether.stop();
        if (failed && elapsed() < WARP_QUICK_FAIL_MS && !run.lootRetried) {
          run.lootRetried = true;
          tracer.log("WARN", `etherwarp to the loot spot failed after ${elapsed()}ms at ${fmt(player.pos())}, asking once more`);
          return;
        }
        run.lootWarp = false;
        tracer.log("WARN", `etherwarp to the loot spot ${failed ? "failed" : "timed out"} at ${fmt(player.pos())}, walking instead`);
        return lootWalk();
      }
      if (d <= LOOT_ARRIVAL) {
        if (stepper.moving() && stepper.tick() === "moving" && run.lootAt) return;
        if (!run.lootAt) {
          run.lootAt = Date.now();
          walker.stop();
          if (!stepper.moving()) player.resetWASD();
          tracer.log("LOOT", `on the loot spot at ${fmt(player.pos())}`);
        }
        if (Date.now() - run.lootAt >= LOOT_LINGER_MS) endRun("loot picked up");
        return;
      }
      if (walkFailed()) return endRun(`the path to the loot spot failed ${d.toFixed(1)} blocks away`);
      if (elapsed() > LOOT_TIMEOUT_MS) endRun(`never reached the loot spot (${d.toFixed(1)} blocks away)`);
    },

    lootNudge() {
      if (run.stepTicks === 1) {
        walker.stop();
        const to = nudgeTarget(run.nudge);
        if (!to) return endRun("no open block beside us to step onto for the loot");
        tracer.log("LOOT", `stepping ${to.side} onto ${fmt(to)} for the loot left on the floor`);
        stepper.start(to, LOOT_NUDGE_MS);
        return;
      }
      if (stepper.moving() && stepper.tick() === "moving") return;
      if (!run.lootAt) {
        run.lootAt = Date.now();
        player.resetWASD();
        tracer.log("LOOT", `stepped to ${fmt(player.pos())}`);
      }
      if (Date.now() - run.lootAt >= LOOT_LINGER_MS) endRun("loot picked up");
    },
  };

  // one block forward, left or right of where we stand (by the look, snapped to the grid), by keys, look unchanged
  function nudgeTarget(n) {
    const p = player.pos(), bx = Math.floor(p.x), by = Math.floor(p.y) - 1, bz = Math.floor(p.z);
    const yaw = (Math.round(player.yaw() / 90) * 90 * Math.PI) / 180;
    const fwd = { x: Math.round(-Math.sin(yaw)), z: Math.round(Math.cos(yaw)) };
    const dirs = [fwd, { x: fwd.z, z: -fwd.x }, { x: -fwd.z, z: fwd.x }];
    for (let i = 0; i < dirs.length; i++) {
      const d = dirs[(n - 1 + i) % dirs.length], x = bx + d.x, z = bz + d.z;
      if (!world.isSolid({ x, y: by, z }) || world.isSolid({ x, y: by + 1, z }) || world.isSolid({ x, y: by + 2, z })) continue;
      return { x: x + 0.5, y: p.y, z: z + 0.5, side: ["forward", "left", "right"][(n - 1 + i) % dirs.length] };
    }
    return null;
  }

  // a random free block on or beside the loot spot (the middle when everything's taken)
  function lootFloor() {
    const near = roofOthers(LOOT_FLOOR.y), open = [];
    for (let dx = -LOOT_SPREAD; dx <= LOOT_SPREAD; dx++) for (let dz = -LOOT_SPREAD; dz <= LOOT_SPREAD; dz++) {
      const x = LOOT_FLOOR.x + dx, z = LOOT_FLOOR.z + dz, y = LOOT_FLOOR.y;
      if (!world.isSolid({ x, y, z }) || world.isSolid({ x, y: y + 1, z }) || world.isSolid({ x, y: y + 2, z })) continue;
      const gap = near.reduce((m, pl) => Math.min(m, Math.hypot(pl.x - x - 0.5, pl.z - z - 0.5)), CROWD_ROOM);
      open.push({ x, y, z, gap });
    }
    if (!open.length) return LOOT_FLOOR;
    const most = Math.max(...open.map((o) => o.gap));
    const best = open.filter((o) => o.gap >= Math.min(most, CROWD_TAKEN + 0.3));
    return best[Math.floor(Math.random() * best.length)];
  }

  function lootWalk() {
    const started = walk(LOOT_SPOT, { arrivalRange: LOOT_ARRIVAL - 0.5 });
    tracer.log("LOOT", `walking to the loot spot ${fmt(LOOT_SPOT)} from ${fmt(player.pos())}, started=${started}`);
    if (!started) endRun("couldn't path to the loot spot");
  }

  // final: a crystal you haven't got, which a second pass can't fix
  function skip(why, final) {
    const s = run.slots[run.current];
    if (final) run.uncollected.push(label(s));
    else {
      run.skipped.push(`${label(s)} (${why})`);
      run.skippedNames.push(run.current);
    }
    tracer.log("WARN", `skipping ${label(s)}: ${why}`);
    stepper.stop();
    walker.stop();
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
    const parts = [`${done}/${CRYSTALS.length} placed`];
    if (run.placed.length) parts.push(`now: ${run.placed.join(", ")}`);
    if (run.already.length) parts.push(`already: ${run.already.join(", ")}`);
    if (run.uncollected.length) parts.push(`not collected yet: ${run.uncollected.join(", ")}`);
    if (run.skipped.length) parts.push(`skipped: ${run.skipped.join(", ")}`);
    run.summary = parts.join("; ");
    run.allIn = done === CRYSTALS.length;
    if (run.allIn) return enter("loot");
    endRun();
  }

  function endRun(lootNote) {
    const why = [run.summary, lootNote].filter(Boolean).join("; ");
    finish(run.allIn, `${why} in ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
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
        placed: [], already: [], skipped: [], skippedNames: [], uncollected: [], secondPass: false, dir: 1, lastAngle: null, labelWaitAt: 0, heldBefore: player.heldItemSlot(), startedAt: Date.now() };
      stats.begin();
      const lootOnly = !!(globalThis.__nucPlacer && globalThis.__nucPlacer.lootOnly);
      const nudge = (lootOnly && globalThis.__nucPlacer.nudge) || 0;
      if (globalThis.__nucPlacer) Object.assign(globalThis.__nucPlacer, { lootOnly: false, nudge: 0 });
      if (lootOnly) Object.assign(run, { allIn: true, summary: `${CRYSTALS.length}/${CRYSTALS.length} placed` });
      tracer.log("SETUP", `${d.toFixed(1)} blocks from the nucleus at ${fmt(player.pos())}`);
      if (nudge && flatDist(player.pos(), LOOT_SPOT) <= LOOT_NUDGE_NEAR) {
        run.nudge = nudge;
        tracer.log("LOOT", `loot retry ${nudge}: the tab list still shows crystals placed, stepping a block off ${fmt(player.pos())}`);
        return enter("lootNudge");
      }
      if (lootOnly && d <= NEAR_NUCLEUS) {
        tracer.log("LOOT", "all five already placed, only the loot left");
        return enter("loot");
      }
      enter(d <= NEAR_NUCLEUS ? "find" : "travel");
    },

    tick() {
      if (!run) return;
      if (player.health() < 10) return finish(false, "health low");
      for (let i = 0; i < 4 && run; i++) {
        const was = run.step;
        run.stepTicks++;
        STEPS[was]();
        if (!run || run.step === was || !SAME_TICK.test(run.step)) return;
      }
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
