// shared nuc run travel (identical copy in each nuc run module that travels; edit every copy together).
// nav hops toward the target onto real standable blocks while it's far or unloaded, then polinex's full planner
// (walk + etherwarp + instant transmission) once it's loaded and in range; after a planner miss, walk closer and ask again

const ARRIVED_HOP = 0.8;
const BRIDGE_RECHECK_TICKS = 5;
// hops get priced with nav.distances before walking: one costing more than this per block of real progress is a
// detour (straight walking prices ~1.3/block), as is one that's beyond the cost cap
const HOP_COST_CAP = 400;
const MAX_COST_PER_GAIN = 3;
// a hop that has carried us this much further from the target than where it started is going the wrong way
const DETOUR_SLACK = 12;
// the next hop gets planned (and nav retargeted mid-walk) once this share of the hop is left, between the two bounds,
// instead of walking all the way onto the spot first
const HOP_HANDOFF = 4;
const HOP_HANDOFF_SHARE = 0.35;
const HOP_HANDOFF_MAX = 25;
// the nucleus to bal trip alone takes ~45s, so only give up once it stops getting closer
const STALL_MS = 20000;
const PROGRESS = 5;
const PLANNER_TRIES = 4;
// from the nucleus the planner had no route 120+ out even with the area cached (bal: missed at 86 and 141, made it from 53 and 127)
const PLANNER_RANGE = 90;
const PLANNER_RETRY_GAIN = 20;
// closer than twice the gain there's no "20 blocks closer" left to walk (under the goblin king it was 3 blocks): the
// planner just gets another go after a pause
const PLANNER_RETRY_MS = 2000;
// the planner's search time per attempt (polinex default 75ms); long climbing routes failed in ~0.15s at the default
const PLANNER_BUDGET_MS = 400;
// hop spots are scanned, not fixed: open floors in a fan of columns along the way (every SAMPLE_STEP out to
// SAMPLE_MAX, SAMPLE_LATERAL to each side) plus rings around the goal, then priced together and the best kept
const SAMPLE_STEP = 15;
const SAMPLE_MAX = 120;
const SAMPLE_LATERAL = [0, -5, 5, -10, 10];
const GOAL_RINGS = [8, 16];
const SAMPLE_WINDOW_Y = 12;
const MAX_PRICED = 16;
// the column scan runs a few ms per tick while still walking instead of freezing the game in one go (it took 150-230ms)
const SLICE_MS = 4;
// nav.walkTo on a long route it can't find froze the game ~1.5s per try, so past this the whole way is only checked
// off-thread (nav.findPathAsync) and taken once found; closer than this it's still tried first directly
const WHOLE_WAY_DIRECT = 60;
// pricing blocks the game (p50 143ms, up to ~1s) and the whole-way check usually answers in ~100ms with a route that
// makes the hops moot, so pricing waits this long for it; once a check of this trip comes back empty it stops waiting
const WHOLE_WAY_WAIT_MS = 1000;
const MAX_HOPS = 5;
// a floor far under the goal led into the area below the mines with no way back up; measured from our height when
// the goal is above us, or a king 50 up dropped every floor near the nucleus
const MAX_BELOW_GOAL = 20;
// etherwarp routes are checked off-thread (findPathAsync) while still walking; a miss on every landing waits until
// this much closer before checking again. etherwarp.scan was dropped: it froze the game ~7s from the nucleus
const ETHER_RETRY_GAIN = 15;
const QUERY_NOT_YET = /not ready|at most \d+ path queries/i;
// nothing loaded to stand on yet: a bare point this far out at our height, which nav did walk to from the nucleus
const BARE_HOP = 100;
const SAME_SPOT = 5;
// nothing walkable left to hop to: the goblin trip quit 0.27s in on that. instead, etherwarp-check the scanned spots
// nav couldn't price, then rescan wider after a pause; only the stall timer ends the trip
// each nav.walkTo blocks the game ~150ms while it plans, so rescans that keep finding nothing back off (1.5s, 3s,
// 4.5s, ... up to 6s) instead of stuttering every 1.5s
const RESCAN_MS = 1500;
const RESCAN_MAX_MS = 6000;
// a warp onto a scanned spot has to be worth it: one 15 blocks out from 229 sent the goblin trip sideways
const MIN_ETHER_HOP_GAIN = 25;
// a walk that failed from here isn't asked for again until we've moved this far
const SAME_START = 4;
const MAX_WIDEN = 2;
const WIDE_LATERAL = [-20, 20, -30, 30];
const WIDE_RINGS = [24, 32];
const ETHER_HOP_TRIES = 3;
// "You cannot use this item here!": the server blocks teleports in that zone (the jungle temple and its door), so walk
// this much closer before the planner gets another go
const NO_WARP = /you cannot use this item here/i;
const NO_WARP_GAIN = 8;
// a no-warp range (opts.noWarpZone): warps toward a goal inside it land this far out from its edge (first floor
// found wins), and only when that still saves this much walking
const EDGE_BACKOFF = [3, 6, 10, 14];
const EDGE_LATERAL = [0, -4, 4, -8, 8];
const MIN_EDGE_WARP = 15;
// polinex's walker blends in instant transmission (its pathfinding engine setting): in a no-warp range every item use
// a trip sends is dropped, and a teleport item in hand is swapped for this kind of slot
const TELEPORT = /aspect of the (void|end)|etherwarp|ether transmission|instant transmission/i;

// the goblin queen's den: walks through it stalled (02:37, stuck at 400 124 571 on the way to the king), so trips
// that aren't going there keep out. the scanner's "Goblin Queen" point is her throne, ~3 blocks from the crystal.
// user: only keep clear of the crystal, not the whole den. pathfinding can't avoid a region, so hops into it are dropped
const AVOID_AREA = /goblin queen'?s den/i;
const AVOID_STRUCTURE = /queen/i;
const AVOID_RADIUS = 25;
// spots where the sidebar said we walked in while the scanner had no queen point yet; kept for the script run
const LEARNED_RADIUS = 15;
const learnedZones = [];
// detour spots this far past the den's edge, on either side of the straight line
const DETOUR_MARGIN = 12;
const AREA_CHECK_TICKS = 10;
const AVOID_RECHECK_MS = 3000;
// a whole-way route that went through the den isn't asked for again until we've moved this far
const WHOLE_AVOID_MOVE = 30;

// distance at which the planner gets its next try after a miss (or a refused warp) `gain` blocks out
const retryDistance = (d, gain) => (d > 2 * gain ? d - gain : Infinity);

const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const isAir = (id) => id === "minecraft:air" || id === "minecraft:cave_air";
const isFloor = (id) => id !== "" && !/air|lava|water|fire/.test(id);

function unloaded(b) {
  return world.blockState({ x: b.x, y: b.y, z: b.z }) === null || /void_air/.test(world.blockAt(b.x, b.y, b.z));
}

// chatReceive runs on the network thread: only stamp the time, every trip reads it from its tick
let noWarpAt = 0;
on("chatReceive", (message) => {
  if (NO_WARP.test(util.stripColor(message || ""))) noWarpAt = Date.now();
});

// set from a trip's tick while it's inside its no-warp range; the send hook only reads it
let dropUses = false;
let droppedUses = 0;
on("packetSend", (ev) => {
  if (dropUses && ev.name === packet.SERVERBOUND_USE_ITEM) {
    ev.cancel();
    droppedUses++;
  }
});

const inBox = (p, b) => !!b && p.x >= b.x0 && p.x <= b.x1 && p.z >= b.z0 && p.z <= b.z1;
// how far along a -> b (0..1) the flat line first enters the box, or null if it never does
function boxEntry(a, b, box) {
  let lo = 0, hi = 1;
  for (const [p0, d, min, max] of [[a.x, b.x - a.x, box.x0, box.x1], [a.z, b.z - a.z, box.z0, box.z1]]) {
    if (Math.abs(d) < 1e-9) {
      if (p0 < min || p0 > max) return null;
      continue;
    }
    let k0 = (min - p0) / d, k1 = (max - p0) / d;
    if (k0 > k1) [k0, k1] = [k1, k0];
    lo = Math.max(lo, k0);
    hi = Math.min(hi, k1);
    if (lo > hi) return null;
  }
  return lo;
}

// empty first, else anything but a teleport item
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

function sidebarArea() {
  const side = Array.from(skyblock.scoreboard() || []).find((l) => /⏣|ф/.test(l));
  return (side || skyblock.area() || "").trim();
}

// the den around the scanner's queen plus any learned spots, minus one the goal is in (goblin's own claim is there)
const queenPoints = () => Array.from(skyblock.chStructures() || []).filter((st) => AVOID_STRUCTURE.test(st.name || ""));
function avoidZones(goal) {
  const zones = learnedZones.slice();
  for (const st of queenPoints()) zones.push({ x: st.x, z: st.z, r: AVOID_RADIUS, name: "the Goblin Queen's crystal" });
  return zones.filter((zn) => Math.hypot(goal.x - zn.x, goal.z - zn.z) > zn.r);
}
const zoneAt = (p, zones) => zones.find((zn) => Math.hypot(p.x - zn.x, p.z - zn.z) <= zn.r) || null;
// the straight line a -> b passes through a zone; one a is already in doesn't count, walking out of it is fine
function zoneCrossed(a, b, zones) {
  for (const zn of zones) {
    if (Math.hypot(a.x - zn.x, a.z - zn.z) <= zn.r) continue;
    const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz || 1;
    const k = Math.max(0, Math.min(1, ((zn.x - a.x) * dx + (zn.z - a.z) * dz) / len2));
    if (Math.hypot(a.x + dx * k - zn.x, a.z + dz * k - zn.z) <= zn.r) return zn;
  }
  return null;
}

const floorAt = (x, y, z) => isFloor(world.blockAt(x, y, z)) && isAir(world.blockAt(x, y + 1, z)) && isAir(world.blockAt(x, y + 2, z));

// open floor in the column with feet closest to y0 (searching outward, first hit wins), never below minFeet
function openFloor(x, z, y0, minFeet, windowY) {
  if (unloaded({ x, y: y0, z })) return null;
  for (let k = 0; k <= (windowY || SAMPLE_WINDOW_Y); k++) {
    for (const feet of k ? [y0 + k, y0 - k] : [y0]) {
      if (feet >= minFeet && floorAt(x, feet - 1, z)) return { x: x + 0.5, y: feet, z: z + 0.5 };
    }
  }
  return null;
}

// opts: log(kind, msg), walk {x,y,z} feet spot nav ends on, walkRange, landing() -> block the planner aims for,
// distance() for progress, arrived() once there, optional nextLanding() -> true if it switched landing() to another
// block worth a planner try, optional noEtherwarp (true, or a function read every tick) to walk, optional allowQueenDen for a trip into the
// goblin queen's den (otherwise it's kept out of), optional noWarpZone { name, x0, x1, z0, z1 } (flat box, the jungle
// temple plus a margin) to cross on a plain walk only, warping no further than its edge; tick() returns "moving",
// "arrived" or a failure reason string
module.exports = function createTravel(opts) {
  const { log } = opts;
  let t = null;
  const zone = opts.noWarpZone || null;
  const inZone = () => inBox(player.pos(), zone);
  const walkOnly = () => inZone() || (typeof opts.noEtherwarp === "function" ? !!opts.noEtherwarp() : !!opts.noEtherwarp);

  // where warps aim: the goal's landing, or with the goal inside the no-warp range a floor just outside its edge on
  // the way there (marked edge); null when that's too close to be worth a warp
  function warpLanding() {
    const l = opts.landing();
    if (!zone || !inBox(l, zone)) return l;
    const p = player.pos(), s = opts.walk;
    if (t.edge && Math.hypot(p.x - t.edge.from.x, p.z - t.edge.from.z) < SAME_SPOT) return t.edge.spot;
    t.edge = { from: { x: p.x, z: p.z }, spot: null };
    const k = boxEntry(p, s, zone);
    const flat = Math.hypot(s.x - p.x, s.z - p.z);
    if (k === null || flat < 1) return null;
    const ux = (s.x - p.x) / flat, uz = (s.z - p.z) / flat, along = k * flat;
    for (const back of EDGE_BACKOFF) {
      if (along - back < MIN_EDGE_WARP) break;
      const y0 = Math.floor(p.y + (s.y - p.y) * ((along - back) / flat));
      for (const side of EDGE_LATERAL) {
        const x = Math.floor(p.x + ux * (along - back) - uz * side), z = Math.floor(p.z + uz * (along - back) + ux * side);
        const spot = openFloor(x, z, y0, y0 - SAMPLE_WINDOW_Y);
        if (!spot || inBox(spot, zone)) continue;
        t.edge.spot = { x: Math.floor(spot.x), y: spot.y - 1, z: Math.floor(spot.z), label: `edge of ${zone.name}`, edge: true };
        log("TRAVEL", `goal is inside ${zone.name}'s no-warp range, warps aim for ${fmt(t.edge.spot)} ${back} out from its edge`);
        return t.edge.spot;
      }
    }
    return null;
  }

  // inside the range: drop every item use and keep teleport items out of hand. the slot we swapped from comes back
  // once we're out, unless something else changed it since
  function guardZone() {
    const on = !!t && inZone();
    dropUses = on;
    if (!on) {
      if (t && t.handFrom !== undefined && player.heldItemSlot() === t.handSlot) player.setHeldItemSlot(t.handFrom);
      if (t) t.handFrom = undefined;
      return;
    }
    if (droppedUses > t.droppedLogged && t.ticks % 20 === 0) {
      log("TRAVEL", `dropped ${droppedUses - t.droppedLogged} item use(s) inside ${zone.name}'s no-warp range`);
      t.droppedLogged = droppedUses;
    }
    if (t.handFrom !== undefined) return;
    const it = player.itemInfo(player.heldItemSlot());
    const text = it ? [it.id || "", util.stripColor(it.name || "")].join(" | ") : "";
    if (player.heldItemSlot() !== player.etherwarpSlot() && !TELEPORT.test(text)) return;
    const slot = harmlessSlot();
    if (slot < 0) return;
    t.handFrom = player.heldItemSlot();
    t.handSlot = slot;
    player.setHeldItemSlot(slot);
    log("TRAVEL", `holding hotbar slot ${slot + 1} instead of the teleport item inside ${zone.name}'s no-warp range`);
  }

  function release() {
    for (const k of ["etherQuery", "wholeQuery", "hopQuery"]) {
      if (t && t[k]) {
        t[k].cancel();
        t[k] = null;
      }
    }
    if (t && t.plan && t.plan.priceQuery) {
      t.plan.priceQuery.cancel();
      t.plan.priceQuery = null;
      t.plan.sampled = null;
    }
    nav.stop();
    etherwarp.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
  }

  const flatToGoal = (a) => Math.hypot(opts.walk.x - a.x, opts.walk.z - a.z);

  // keeps hops whose walk actually heads for the goal, most progress first (so 50 short, then 70, then 90, then the
  // shorter legs); with none like that, the least bad ones
  function priceHops(cands, flatNow, costs) {
    if (!cands.length) return cands;
    const p = player.pos();
    cands.forEach((c, i) => {
      c.cost = costs ? costs[i] : undefined;
      c.gain = flatNow - flatToGoal(c);
    });
    // nav.distances sometimes gives nothing mid-walk; a blind walkTo 115 out with no path froze the game 17s (limbo)
    if (!costs) {
      const near = cands.filter((c) => Math.hypot(c.x - p.x, c.z - p.z) <= WHOLE_WAY_DIRECT && c.gain > 0);
      t.etherCands = cands.filter((c) => !near.includes(c) && c.gain >= MIN_ETHER_HOP_GAIN && !zoneAt(c, t.zones || [])).sort((a, b) => b.gain - a.gain).slice(0, ETHER_HOP_TRIES);
      log("TRAVEL", `hop prices unavailable, walking only the ${near.length} spot(s) within ${WHOLE_WAY_DIRECT}; ${t.etherCands.length} further one(s) left to the warp check`);
      return near.sort((a, b) => b.gain - a.gain);
    }
    const direct = cands.filter((c) => c.cost >= 0 && c.gain > 0 && c.cost <= c.gain * MAX_COST_PER_GAIN);
    // spots walking can't reach may still be a warp away, tried once no walkable hop is left
    t.etherCands = cands.filter((c) => c.cost < 0 && c.gain >= MIN_ETHER_HOP_GAIN && !zoneAt(c, t.zones || [])).sort((a, b) => b.gain - a.gain).slice(0, ETHER_HOP_TRIES);
    const shown = cands.filter((c) => c.cost >= 0).slice(0, 8);
    log("TRAVEL", `hop prices (${cands.length - shown.length} unreachable or not shown): ${shown.map((c) => `${c.label}: cost ${c.cost.toFixed(0)} for ${c.gain.toFixed(0)} closer`).join(", ") || "none reachable"}`);
    if (direct.length) return direct.sort((a, b) => b.gain - a.gain);
    return cands.filter((c) => c.cost >= 0 && c.gain > 0).sort((a, b) => a.cost / a.gain - b.cost / b.gain);
  }

  function wholeDirect() {
    const s = opts.walk, p = player.pos();
    // nav.walkTo is the engine's blend (instant transmission included): inside a no-warp range only a planned plain walk
    if (inZone() || Math.hypot(s.x - p.x, s.z - p.z) > WHOLE_WAY_DIRECT) return false;
    if (t.wholeFailedFrom && Math.hypot(p.x - t.wholeFailedFrom.x, p.z - t.wholeFailedFrom.z) < SAME_START) return false;
    t.zones = opts.allowQueenDen ? [] : avoidZones(s);
    return !zoneCrossed(p, s, t.zones);
  }

  function askWholeWay(p) {
    const s = opts.walk;
    if (t.wholeQuery || (t.wholeAvoidedFrom && Math.hypot(p.x - t.wholeAvoidedFrom.x, p.z - t.wholeAvoidedFrom.z) < WHOLE_AVOID_MOVE)) return;
    t.wholePlain = walkOnly();
    t.wholeQuery = nav.findPathAsync(null, { x: s.x, y: s.y, z: s.z }, { allowEtherwarp: !t.wholePlain });
    t.wholeQueryAt = Date.now();
  }

  // the columns to look at from here: a fan along the way plus rings around the goal
  function startPlan() {
    const s = opts.walk, p = player.pos();
    const dx = s.x - p.x, dz = s.z - p.z, flat = Math.hypot(dx, dz);
    const ux = dx / flat, uz = dz / flat;
    const tasks = [];
    // each rescan after an empty one looks wider (further to the sides, more rings, taller columns)
    const wide = t.widen > 0;
    const laterals = wide ? SAMPLE_LATERAL.concat(WIDE_LATERAL) : SAMPLE_LATERAL;
    const rings = wide ? GOAL_RINGS.concat(WIDE_RINGS) : GOAL_RINGS;
    for (let along = SAMPLE_STEP; along <= Math.min(SAMPLE_MAX, flat - 2 * HOP_HANDOFF); along += SAMPLE_STEP) {
      // heights follow a line from ours to the goal's, so a walk that starts high works down instead of staying up top
      const y0 = p.y + (s.y - p.y) * (along / flat);
      for (const side of laterals) tasks.push({ x: p.x + ux * along - uz * side, z: p.z + uz * along + ux * side, y0, label: `${along} out${side ? ` ${side > 0 ? "+" : ""}${side}` : ""}` });
    }
    // the den in the way: spots past its edge on either side, level with the line there
    t.zones = opts.allowQueenDen ? [] : avoidZones(s);
    const blocking = zoneCrossed(p, s, t.zones);
    if (blocking) {
      const k = Math.max(0, Math.min(1, ((blocking.x - p.x) * ux + (blocking.z - p.z) * uz) / flat));
      const y0 = p.y + (s.y - p.y) * k;
      for (const side of [-1, 1]) {
        for (const extra of [0, DETOUR_MARGIN]) {
          const off = blocking.r + DETOUR_MARGIN + extra;
          tasks.push({ x: blocking.x - uz * side * off, z: blocking.z + ux * side * off, y0, label: `around ${blocking.name} ${side > 0 ? "+" : "-"}${off}` });
        }
      }
    }
    for (const r of rings) {
      if (flat <= r + 2 * HOP_HANDOFF) continue;
      for (let a = 0; a < 8; a++) tasks.push({ x: s.x + Math.cos(a * Math.PI / 4) * r, z: s.z + Math.sin(a * Math.PI / 4) * r, y0: s.y, label: `goal ring ${r}` });
    }
    t.plan = { tasks, i: 0, found: [], avoided: 0, from: p, flat, minFeet: Math.min(Math.floor(s.y), Math.floor(p.y)) - MAX_BELOW_GOAL, windowY: SAMPLE_WINDOW_Y * (1 + t.widen), startedAt: Date.now(), workMs: 0, ticks: 0 };
    if (flat > WHOLE_WAY_DIRECT || inZone()) askWholeWay(p);
    if (wide) log("TRAVEL", `rescan #${t.widen} from ${fmt(p)}, wider: ${tasks.length} columns`);
  }

  // a slice of the column scan; true once the queue is built
  function stepPlan() {
    const pl = t.plan, s = opts.walk, sliceStart = Date.now();
    pl.ticks++;
    while (pl.i < pl.tasks.length && Date.now() - sliceStart < SLICE_MS) {
      const c = pl.tasks[pl.i++];
      const spot = openFloor(Math.floor(c.x), Math.floor(c.z), Math.floor(c.y0), pl.minFeet, pl.windowY);
      // a hop ending right beside the goal is just the goal with an extra stop
      if (!spot || flatToGoal(spot) < 2 * HOP_HANDOFF || pl.found.some((f) => Math.hypot(f.x - spot.x, f.z - spot.z) < SAME_SPOT)) continue;
      if (zoneAt(spot, t.zones) || zoneCrossed(pl.from, spot, t.zones)) {
        pl.avoided++;
        continue;
      }
      pl.found.push({ x: spot.x, y: spot.y, z: spot.z, label: c.label, guess: pl.flat - flatToGoal(spot) });
    }
    pl.workMs += Date.now() - sliceStart;
    if (pl.i < pl.tasks.length) return false;
    if (t.wholeQuery && !t.wholeMissed && Date.now() - t.wholeQueryAt < WHOLE_WAY_WAIT_MS) return false;
    if (!pl.sampled) {
      pl.sampled = pl.found.sort((a, b) => b.guess - a.guess).slice(0, MAX_PRICED);
      pl.priceStart = Date.now();
      const p = player.pos();
      pl.priceFrom = { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) };
      pl.priceTargets = pl.sampled.map((c) => ({ x: Math.floor(c.x), y: c.y - 1, z: Math.floor(c.z) }));
      if (pl.sampled.length && typeof nav.distancesAsync === "function") pl.priceQuery = nav.distancesAsync(pl.priceFrom, pl.priceTargets, HOP_COST_CAP);
    }
    let costs;
    if (pl.priceQuery) {
      if (pl.priceQuery.status() === "pending") return false;
      costs = pl.priceQuery.costs();
      pl.priceQuery = null;
    } else costs = pl.sampled.length ? nav.distances(pl.priceFrom, pl.priceTargets, HOP_COST_CAP) : [];
    t.etherCands = [];
    const out = priceHops(pl.sampled, pl.flat, costs).slice(0, MAX_HOPS);
    log("TRAVEL", `scanned ${pl.found.length} open spot(s) over ${pl.ticks} tick(s) (${pl.workMs}ms of work, pricing ${Date.now() - pl.priceStart}ms), ${out.length} worth walking${pl.avoided ? `, ${pl.avoided} dropped for going near the Goblin Queen's crystal` : ""}`);
    const p = player.pos();
    // a bare point is only a guess for when nothing ahead is loaded; with open spots scanned and none walkable, nav
    // can't walk to a bare point either (it froze ~150ms and failed every time)
    const bare = pl.flat > BARE_HOP && { x: p.x + (s.x - p.x) * (BARE_HOP / pl.flat), z: p.z + (s.z - p.z) * (BARE_HOP / pl.flat) };
    if (!out.length && !pl.found.length && bare && !zoneCrossed(p, bare, t.zones)) {
      const k = BARE_HOP / pl.flat;
      out.push({ x: p.x + (s.x - p.x) * k, y: p.y, z: p.z + (s.z - p.z) * k, label: "bare 100 hop" });
    }
    const whole = { x: s.x, y: s.y, z: s.z, label: "whole way", final: true };
    const wholeFailedHere = t.wholeFailedFrom && Math.hypot(p.x - t.wholeFailedFrom.x, p.z - t.wholeFailedFrom.z) < SAME_START;
    t.queue = pl.flat <= WHOLE_WAY_DIRECT && !inZone() && !wholeFailedHere && !zoneCrossed(p, s, t.zones) ? [whole, ...out] : out;
    t.queueFromHops = true;
    t.plan = null;
    log("TRAVEL", `hop candidates from ${fmt(p)}: ${t.queue.map((h) => `${h.label}->${fmt(h)}`).join(" ") || "none"}${t.wholeQuery ? " (whole way being checked in the background)" : ""}`);
    return true;
  }

  // the next queued hop, PENDING while a scan is still running, or null when nothing is left to try
  const PENDING = "pending";
  function nextTarget() {
    if (t.queue.length) return t.queue.shift();
    if (t.queueFromHops) return null;
    // close enough to walk straight there: hops are only scanned and priced if that walk fails
    if (!t.plan && wholeDirect()) return { ...opts.walk, label: "whole way", final: true };
    if (!t.plan) startPlan();
    return stepPlan() ? t.queue.shift() || null : PENDING;
  }

  // the background whole-way check: once nav says the route exists, walk it instead of hopping
  function checkWholeWay() {
    const q = t.wholeQuery;
    if (!q) return;
    const status = q.status();
    if (status === "pending") return;
    t.wholeQuery = null;
    const ms = Date.now() - t.wholeQueryAt;
    if (status !== "found") {
      t.wholeMissed = true;
      log("TRAVEL", `no walking route the whole way yet (${status}) after ${ms}ms, hopping on`);
      return;
    }
    if (t.target && t.target.final) return;
    const nodes = q.result() || [];
    const through = (t.zones || []).length ? nodes.find((n) => zoneAt(n, t.zones)) : null;
    if (through) {
      t.wholeMissed = true;
      const p = player.pos();
      t.wholeAvoidedFrom = { x: p.x, z: p.z };
      log("TRAVEL", `walking route the whole way (${nodes.length} nodes) goes through ${zoneAt(through, t.zones).name} at ${fmt(through)}, hopping around it instead`);
      return;
    }
    const plain = t.wholePlain && walkOnly() && nodes.length > 0;
    log("TRAVEL", `walking route the whole way found in ${ms}ms (${nodes.length} nodes), taking it${plain ? " as a plain walk" : ""}`);
    t.stuck = false;
    t.rescanAt = 0;
    t.queue = [];
    t.needNext = false;
    t.plan = null;
    startHop({ ...opts.walk, label: "whole way", final: true }, t.navStarted, plain ? nodes : null);
  }

  // no walkable hop left: warp-check the spots nav couldn't reach one by one, then rescan wider after a pause.
  // never fails by itself, the stall timer decides
  function stuckTick(d) {
    // the whole-way check may still come back with a route
    checkWholeWay();
    if (!t.stuck) return "moving";
    const q = t.hopQuery;
    if (q) {
      const status = q.status();
      if (status === "pending") return "moving";
      t.hopQuery = null;
      if (status === "found") {
        t.hopLanding = t.hopCand;
        toPlanner(`etherwarp route to ${t.hopCand.label} spot ${fmt(t.hopLanding)} (walking couldn't reach it), ${d.toFixed(1)} out`);
        return "moving";
      }
      log("TRAVEL", `no etherwarp route to ${t.hopCand.label} spot ${fmt(t.hopCand)} either (${status})`);
    }
    const warpable = !walkOnly() && player.etherwarpSlot() >= 0 && Date.now() - noWarpAt > RESCAN_MS;
    // the goal itself first, when the planner could take it from here
    const wl = warpable && warpLanding();
    // a planner miss further out holds the next try until 20 blocks closer, but with no walkable hop at all and a
    // rescan already empty there's no getting closer: try again from here (bal sat 30.6 out for 20s, 19:50)
    const closeEnough = d <= Math.min(PLANNER_RANGE, t.retryD) || (t.rescans >= 1 && d <= PLANNER_RANGE);
    if (wl && !t.stuckPlanner && closeEnough && Date.now() >= t.plannerRetryAt && !unloaded(wl)) {
      t.stuckPlanner = true;
      if (wl.edge) t.hopLanding = wl;
      toPlanner(`no walkable hop, ${d.toFixed(1)} out, trying the planner on ${wl.edge ? wl.label : "the goal"}`);
      return "moving";
    }
    if (zone) t.etherCands = t.etherCands.filter((e) => !inBox(e, zone));
    const c = warpable && t.etherCands.length ? t.etherCands.shift() : null;
    if (c) {
      t.hopCand = { x: Math.floor(c.x), y: c.y - 1, z: Math.floor(c.z), label: c.label };
      t.hopQuery = etherwarp.findPathAsync(null, { x: t.hopCand.x, y: t.hopCand.y, z: t.hopCand.z }, { budgetMs: PLANNER_BUDGET_MS });
      log("TRAVEL", `no walkable hop, checking an etherwarp route to ${c.label} spot ${fmt(t.hopCand)} instead`);
      return "moving";
    }
    if (!t.rescanAt) {
      const wait = Math.min(RESCAN_MAX_MS, RESCAN_MS * (1 + t.rescans));
      t.rescans++;
      t.rescanAt = Date.now() + wait;
      log("WARN", `nav has no path for any hop (${d.toFixed(1)} blocks away), rescanning wider in ${wait}ms`);
    }
    if (Date.now() < t.rescanAt) return "moving";
    t.rescanAt = 0;
    t.stuck = false;
    t.stuckPlanner = false;
    t.widen = Math.min(MAX_WIDEN, t.widen + 1);
    t.queue = [];
    t.queueFromHops = false;
    t.needNext = true;
    return "moving";
  }

  function toBridge() {
    t.mode = "bridge";
    t.stuck = false;
    t.rescanAt = 0;
    t.navStarted = false;
    t.queue = [];
    t.queueFromHops = false;
    t.needNext = false;
    t.plan = null;
    t.ticks = 0;
  }

  // keepMoving retargets nav mid-walk so a handoff between hops doesn't stop and restart
  // nodes: a route planned without warps, followed as is (nav.walkTo would plan its own, instant transmission included)
  function startHop(target, keepMoving, nodes) {
    const options = { arrivalRange: target.final ? opts.walkRange : ARRIVED_HOP };
    let started;
    if (nodes) {
      nav.stop();
      started = nav.followPath(nodes);
    } else started = keepMoving ? nav.retarget(target, { keepMoving: true }) || nav.walkTo(target, options) : nav.walkTo(target, options);
    log("TRAVEL", `${nodes ? "nav.followPath plain walk to" : keepMoving ? "handoff to" : "nav.walkTo bridge toward"} ${fmt(target)}${target.label ? ` (${target.label}${target.cost >= 0 ? `, cost ${target.cost.toFixed(0)}` : ""})` : ""} started=${started}`);
    t.target = target;
    t.hopFrom = opts.distance();
    t.hopFromFlat = flatToGoal(player.pos());
    const p = player.pos();
    t.handoffAt = Math.min(HOP_HANDOFF_MAX, Math.max(HOP_HANDOFF, Math.hypot(target.x - p.x, target.z - p.z) * HOP_HANDOFF_SHARE));
    t.navStarted = started;
    t.navAt = t.ticks;
    // a whole walk nav won't even start is asked again every tick otherwise, each a ~150ms freeze
    if (!started && target.final) t.wholeFailedFrom = { x: p.x, z: p.z };
  }

  function bridgeTick(d) {
    if (t.stuck) return stuckTick(d);
    const p = player.pos();
    // failed() can still hold the previous walk's result for a tick or two after a new walkTo
    const settled = t.navStarted && t.ticks - t.navAt > 3;
    if (settled && nav.failed()) {
      log("WARN", `nav failed toward ${fmt(t.target)} from ${fmt(p)}`);
      if (t.target.final) t.wholeFailedFrom = { x: p.x, z: p.z };
      nav.stop();
      t.navStarted = false;
      t.needNext = true;
    }
    if (settled && t.navStarted && flatToGoal(p) > t.hopFromFlat + DETOUR_SLACK) {
      log("WARN", `hop toward ${fmt(t.target)} is heading away (${flatToGoal(p).toFixed(1)} from the goal, started at ${t.hopFromFlat.toFixed(1)}), dropping it`);
      nav.stop();
      t.navStarted = false;
      t.needNext = true;
    }
    checkWholeWay();
    const nearHop = t.navStarted && !t.target.final && Math.hypot(p.x - t.target.x, p.z - t.target.z) <= t.handoffAt;
    if (!t.needNext && t.navStarted && settled && (nav.finished() || nearHop)) {
      // plan fresh hops from here while still walking this one; the stall timer catches hops that go nowhere
      log("TRAVEL", `hop ${nav.finished() ? "done" : "nearly done"} at ${fmt(p)}, ${(t.hopFrom - d).toFixed(1)} blocks closer, planning the next`);
      t.widen = 0;
      t.queue = [];
      t.queueFromHops = false;
      t.needNext = true;
    }
    if (t.needNext || !t.navStarted) {
      const next = nextTarget();
      if (next !== PENDING) {
        t.needNext = false;
        if (!next) {
          t.stuck = true;
          return stuckTick(d);
        }
        // still walking the old hop: retarget without stopping
        startHop(next, t.navStarted && !nav.finished());
      }
    }
    if (t.ticks % 20 === 0) {
      log("NAV", `at ${fmt(player.pos())} ${d.toFixed(1)} out, awaitingPath=${nav.awaitingPath()} finished=${nav.finished()} failed=${nav.failed()} nodes=${nav.remainingNodes()}`);
    }
    if (!walkOnly() && player.etherwarpSlot() >= 0 && d <= Math.min(PLANNER_RANGE, t.retryD, t.etherRetryD) && Date.now() - noWarpAt > RESCAN_MS && Date.now() >= t.plannerRetryAt) checkEther(d);
    return "moving";
  }

  // the sidebar only matters while the scanner has no queen point: with one, the crystal radius alone keeps us out,
  // and the rest of the den is fair game. without one, remember the spot, stop and replan from here
  function checkAvoided() {
    if (opts.allowQueenDen || Date.now() - t.avoidedAt < AVOID_RECHECK_MS) return;
    const area = sidebarArea();
    if (!AVOID_AREA.test(area) || queenPoints().length) return;
    const p = player.pos();
    if (zoneAt(opts.walk, [{ x: p.x, z: p.z, r: AVOID_RADIUS }])) return;
    t.avoidedAt = Date.now();
    if (!zoneAt(p, avoidZones(opts.walk))) learnedZones.push({ x: p.x, z: p.z, r: LEARNED_RADIUS, name: "the Goblin Queen's Den" });
    log("WARN", `in ${area} at ${fmt(p)} on the way to ${fmt(opts.walk)}, replanning to keep out of it`);
    if (t.mode !== "bridge") return;
    nav.stop();
    t.wholeAvoidedFrom = { x: p.x, z: p.z };
    toBridge();
  }

  function toPlanner(why) {
    release();
    t.mode = "planner";
    t.stuck = false;
    t.rescanAt = 0;
    t.plannerAt = Date.now();
    log("TRAVEL", `switching to the planner: ${why}`);
  }

  // asks for an etherwarp route off the game thread and keeps walking; only a found route switches to the planner
  function checkEther(d) {
    const q = t.etherQuery;
    if (!q) {
      if (t.ticks % BRIDGE_RECHECK_TICKS !== 0) return;
      const l = warpLanding();
      if (!l || unloaded(l)) return;
      t.etherQuery = etherwarp.findPathAsync(null, { x: l.x, y: l.y, z: l.z }, { budgetMs: PLANNER_BUDGET_MS });
      t.etherQueryAt = Date.now();
      t.etherLanding = l;
      log("TRAVEL", `checking an etherwarp route to ${fmt(l)} ${world.blockAt(l.x, l.y, l.z)} from ${d.toFixed(1)} out, still walking`);
      return;
    }
    const status = q.status();
    if (status === "pending") return;
    t.etherQuery = null;
    const ms = Date.now() - t.etherQueryAt;
    // an edge landing is only a stepping stone: warp onto it, then walk on
    const noAsync = status === "unavailable" && !QUERY_NOT_YET.test(q.error() || "");
    if ((status === "found" || noAsync) && t.etherLanding.edge) t.hopLanding = t.etherLanding;
    if (status === "found") {
      const path = q.result() || [];
      return toPlanner(`etherwarp route found in ${ms}ms (${path.length} nodes, ${path.filter((n) => n.type === "ETHERWARP").length} warps), ${d.toFixed(1)} out`);
    }
    // no async planning on this client: fall back to switching straight over
    if (noAsync) return toPlanner(`async route check unavailable, ${d.toFixed(1)} out`);
    log("TRAVEL", `no etherwarp route to ${fmt(t.etherLanding)} (${status}${q.error() ? `: ${q.error()}` : ""}) after ${ms}ms, still walking`);
    if (status === "unavailable") {
      t.plannerRetryAt = Date.now() + PLANNER_RETRY_MS;
      log("TRAVEL", `planner data not ready yet, checking again in ${PLANNER_RETRY_MS / 1000}s`);
      return;
    }
    if (!(opts.nextLanding && opts.nextLanding())) {
      t.etherRetryD = retryDistance(d, ETHER_RETRY_GAIN);
      t.plannerRetryAt = Date.now() + PLANNER_RETRY_MS;
      log("TRAVEL", `no landing has a route yet, checking again ${ETHER_RETRY_GAIN} blocks closer`);
    }
  }

  function plannerTick(d) {
    const hop = t.hopLanding;
    const l = hop || opts.landing();
    // the server refused the warp here: walk on and let the planner try again further along
    if (noWarpAt > t.plannerAt) {
      log("WARN", `server says "You cannot use this item here!" at ${fmt(player.pos())}, walking ${NO_WARP_GAIN} blocks closer before warping again`);
      t.hopLanding = null;
      t.retryD = Math.min(t.retryD, retryDistance(d, NO_WARP_GAIN));
      t.etherRetryD = Math.min(t.etherRetryD, retryDistance(d, NO_WARP_GAIN));
      t.plannerRetryAt = Date.now() + PLANNER_RETRY_MS;
      release();
      toBridge();
      return "moving";
    }
    if (etherwarp.pathfindTo(l.x, l.y, l.z, { budgetMs: PLANNER_BUDGET_MS })) {
      release();
      if (hop) {
        // only a stepping stone: walk / plan on from here
        log("TRAVEL", `warped onto the ${hop.label} spot, at ${fmt(player.pos())}, ${d.toFixed(1)} out`);
        t.hopLanding = null;
        t.widen = 0;
        toBridge();
        return "moving";
      }
      log("TRAVEL", `planner reports arrival at ${fmt(player.pos())}, ${d.toFixed(1)} out`);
      return "arrived";
    }
    const failed = etherwarp.failed(), pathfindFailed = etherwarp.pathfindFailed();
    if (!failed && !pathfindFailed) return "moving";
    // read before stop(), which clears both flags
    etherwarp.stop();
    if (hop) {
      log("WARN", `planner gave up on the ${hop.label} spot at ${fmt(player.pos())} (failed=${failed}, pathfindFailed=${pathfindFailed}), back to hopping`);
      t.hopLanding = null;
      toBridge();
      return "moving";
    }
    // a different landing (that block may just not be warpable) gets a fresh planner try without counting as a miss
    if (opts.nextLanding && opts.nextLanding()) {
      log("WARN", `planner gave up on that landing at ${fmt(player.pos())} ${d.toFixed(1)} out (failed=${failed}, pathfindFailed=${pathfindFailed}), trying ${fmt(opts.landing())}`);
      return "moving";
    }
    t.plannerFails++;
    log("WARN", `planner gave up at ${fmt(player.pos())} ${d.toFixed(1)} out (failed=${failed}, pathfindFailed=${pathfindFailed}), fail #${t.plannerFails}`);
    if (t.plannerFails >= PLANNER_TRIES) return "the etherwarp planner couldn't get there";
    t.retryD = retryDistance(d, PLANNER_RETRY_GAIN);
    t.plannerRetryAt = Date.now() + PLANNER_RETRY_MS;
    toBridge();
    return "moving";
  }

  // walk-only switched on mid-trip (jungle: the temple entry line): drop every warp in flight and walk from here
  function checkWalkOnly() {
    const on = walkOnly();
    if (on === t.walkOnly) return;
    t.walkOnly = on;
    if (!on) return log("TRAVEL", `etherwarp allowed again at ${fmt(player.pos())}`);
    for (const k of ["etherQuery", "hopQuery", "wholeQuery"]) {
      if (t[k]) t[k].cancel();
      t[k] = null;
    }
    t.hopLanding = null;
    const entered = inZone();
    log("TRAVEL", `walk only from ${fmt(player.pos())}${entered ? ` (inside ${zone.name}'s no-warp range)` : ""}${t.mode === "planner" ? ", leaving the planner" : ""}`);
    // the walk under way is nav.walkTo's blend: replan it as a plain walk, a blended miss outside says nothing here
    if (entered) {
      t.wholeMissed = false;
      t.target = null;
    }
    if (t.mode !== "planner" && !entered) return;
    release();
    toBridge();
  }

  return {
    begin() {
      release();
      t = { zones: [], avoidedAt: 0, wholeAvoidedFrom: null, mode: "bridge", stuck: false, stuckPlanner: false, rescans: 0, wholeFailedFrom: null, plannerRetryAt: 0, widen: 0, rescanAt: 0, etherCands: [], hopQuery: null, hopCand: null, hopLanding: null, plannerAt: 0, plannerFails: 0, retryD: Infinity, etherRetryD: Infinity, etherQuery: null, etherQueryAt: 0, etherLanding: null, wholeQuery: null, wholeQueryAt: 0, wholeMissed: false, wholePlain: false, edge: null, handFrom: undefined, handSlot: -1, droppedLogged: droppedUses, walkOnly: walkOnly(), plan: null, needNext: false, queue: [], queueFromHops: false, navStarted: false, navAt: 0, ticks: 0, target: null, hopFrom: 0, hopFromFlat: 0, handoffAt: HOP_HANDOFF, bestD: Infinity, progressAt: Date.now(), startedAt: Date.now() };
      const d = opts.distance();
      log("TRAVEL", `${t.mode} toward ${fmt(opts.walk)} from ${fmt(player.pos())}, ${d.toFixed(1)} blocks, etherwarpSlot=${player.etherwarpSlot()}`);
    },

    tick() {
      if (!t) return "moving";
      t.ticks++;
      const d = opts.distance();
      guardZone();
      if (opts.arrived()) {
        release();
        dropUses = false;
        t.hopLanding = null;
        log("TRAVEL", `arrived at ${fmt(player.pos())} after ${((Date.now() - t.startedAt) / 1000).toFixed(2)}s`);
        return "arrived";
      }
      if (t.ticks % AREA_CHECK_TICKS === 0) checkAvoided();
      checkWalkOnly();
      const res = t.mode === "bridge" ? bridgeTick(d) : plannerTick(d);
      if (res !== "moving") return res;
      if (d < t.bestD - PROGRESS) {
        t.bestD = d;
        t.progressAt = Date.now();
        t.rescans = 0;
      }
      if (Date.now() - t.progressAt > STALL_MS) return `stopped getting closer (${d.toFixed(1)} blocks away)`;
      return "moving";
    },

    stop() {
      if (t) release();
      dropUses = false;
      t = null;
    },
  };
};
