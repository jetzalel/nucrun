// picks what the governor runs next: every order of the tasks left is timed (at most 5 tasks, 120 orders) and the
// fastest wins. each leg is either straight from where the last task ended (only to a near area) or /warp nucleus first,
// whichever is quicker (the nucleus has to win by NUC_MARGIN_S). jungle's nucAfter ends a straight chain: the temple
// can't be walked out of, so a near jungle is planned after the area it's near. bal waits for his respawn in the order

// a warp has more that can go wrong than a walk (same margin as goblin's den route)
const NUC_MARGIN_S = 1.5;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
// a learned leg is to the area as it was then: one to a spot this far off is another lobby's
const LEG_SAME_TO = 15;
// straight from one area to the next only when it's this close; an untimed one is priced at DIRECT_DETOUR times the
// straight line (the straight line walked into precursor city's maze, #16)
const DIRECT_NEAR = 150;
const DIRECT_DETOUR = 1.6;
// stood anywhere else (a run dropped part way) is the same guess, not a timed leg: 11-23 18:50 jungle from 75 off bal
// was priced 9.9s by the straight line and took 50.7s. by the warp spot its learned times count
const AT_NUC = 40;
// inside an area still to do, it goes next unless another order beats it by more than this
const HERE_NEAR = 60;
const HERE_S = 10;

function permutations(items) {
  if (items.length <= 1) return [items.slice()];
  const out = [];
  items.forEach((it, i) => {
    for (const rest of permutations(items.slice(0, i).concat(items.slice(i + 1)))) out.push([it, ...rest]);
  });
  return out;
}

// m: { speed (blocks/s), overheadS (per leg), nucWarpS, nucleus, legs? }
function legSeconds(m, from, to) {
  return m.overheadS + dist(from, to) / m.speed;
}

// what the trip to `key` took from `origin` ("nuc": the warp spot, "loot": the loot spot) to the same spot, or null.
// one speed for every trip had bal from the loot spot at ~15s, it took 21-28s; from the warp spot 13-15s
function learnedLeg(m, key, origin, to, from) {
  const l = key && m.legs && m.legs[`${key}@${origin}`];
  return l && dist(l.to, to) < LEG_SAME_TO && (!from || (l.from && dist(l.from, from) < LEG_SAME_TO)) ? l.s : null;
}

// straight from the end of area `fromKey`: the time it took before from about there, else the detoured straight line
// when it's near, else never
function areaLeg(m, from, to, key, fromKey) {
  const learned = learnedLeg(m, key, fromKey, to, from);
  if (learned !== null) return { s: learned, timed: true };
  return { s: dist(from, to) <= DIRECT_NEAR ? m.overheadS + dist(from, to) * DIRECT_DETOUR / m.speed : Infinity, timed: false };
}

function nucLeg(m, to, key) {
  if (m.nucWarpLocked) return Infinity;
  const learned = learnedLeg(m, key, "nuc", to);
  return m.nucWarpS + (learned === null ? legSeconds(m, m.nucleus, to) : learned);
}

// the faster way from `from` to `to`: { warp, seconds }. fromKey: `from` is where that area's task ended
// an untimed straight leg from an area has to win by the margin instead (11-20: goblin -> bal priced 9.2s against 8.0s
// warping went straight, 16.2s; the model's speed is learned on legs that mostly teleport)
// exitS: the wait before a straight leg can start (goblin's den: the guards' kick 3s after the claim); a warp goes at once
function chooseLeg(m, from, to, key, fromKey, exitS = 0) {
  const viaNuc = nucLeg(m, to, key);
  let a;
  if (!fromKey && dist(from, m.nucleus) <= AT_NUC) {
    const learned = learnedLeg(m, key, "nuc", to);
    a = { s: learned === null ? legSeconds(m, from, to) : learned, timed: true };
  } else if (fromKey && m.noDirect && m.noDirect[`${key}@${fromKey}`] > Date.now()) a = { s: Infinity, timed: true };
  else a = areaLeg(m, from, to, key, fromKey);
  // no warp to fall back on: far or not, it's the only way there
  if (a.s === Infinity && viaNuc === Infinity) a = { s: m.overheadS + dist(from, to) * DIRECT_DETOUR / m.speed, timed: false };
  const direct = a.s + exitS;
  const warp = a.timed ? viaNuc + NUC_MARGIN_S < direct : viaNuc <= direct + NUC_MARGIN_S;
  return warp ? { warp: true, seconds: viaNuc, direct, viaNuc } : { warp: false, seconds: direct, direct, viaNuc, exitS };
}

// from the loot spot the warp lands a few blocks off, so straight-line pricing always walks: it warps only when both
// ways there have been timed and the warp's is quicker
function fromLoot(m, from, task) {
  const walked = learnedLeg(m, task.key, "loot", task.start);
  const warped = learnedLeg(m, task.key, "nuc", task.start);
  const direct = walked === null ? legSeconds(m, from, task.start) : walked;
  const viaNuc = nucLeg(m, task.start, task.key);
  const warp = walked !== null && warped !== null && viaNuc + NUC_MARGIN_S < direct;
  return { warp, seconds: warp ? viaNuc : direct, direct, viaNuc, learned: walked !== null && warped !== null };
}

// times one order. task: { key, start, end, workS, nucAfter, fightableAtS? (bal: seconds from now he can be fought),
// missAtS?, nextS? (bal, contested lobby: there after missAtS finds him killed by others, next fightable at nextS) }
// directFirst: the first leg never warps (a new run starting from the loot spot, where the warp lands a few blocks off)
// exitS: the wait a straight first leg has before it can start (task.exitWaitS for the legs after a task)
function simulate(m, order, pos, forceWarp, directFirst, fromKey, exitS = 0) {
  let t = 0;
  let at = pos;
  let prev = fromKey || null;
  let mustWarp = forceWarp;
  let exit = exitS;
  const legs = [];
  for (const task of order) {
    let leg;
    if (directFirst && !legs.length) leg = fromLoot(m, at, task);
    else if (mustWarp && !m.nucWarpLocked) {
      const s = nucLeg(m, task.start, task.key);
      leg = { warp: true, forced: true, seconds: s, direct: Infinity, viaNuc: s };
    } else leg = chooseLeg(m, at, task.start, task.key, prev, exit);
    t += leg.seconds;
    let fightable = task.fightableAtS, missed = 0;
    if (fightable !== undefined && task.missAtS !== undefined && task.nextS > task.missAtS) {
      const cycle = task.nextS - fightable;
      for (let miss = task.missAtS; t > miss && missed < 5; miss += cycle) {
        fightable += cycle;
        missed++;
      }
    }
    const wait = fightable !== undefined ? Math.max(0, fightable - t) : 0;
    t += wait + task.workS;
    legs.push({ key: task.key, ...leg, waitS: wait, doneS: t, missed });
    at = task.end;
    prev = task.key;
    mustWarp = !!task.nucAfter;
    exit = task.exitWaitS || 0;
  }
  return { totalS: t, legs };
}

// the best order starting with an area we already stand in, walked to; never bal, his respawn decides when he's next
function hereFirst(ctx, best, sims) {
  const here = sims.filter((s) => s.order[0].key !== "bal" && !s.legs[0].warp && dist(ctx.pos, s.order[0].start) <= HERE_NEAR);
  const pick = here.reduce((a, b) => (!a || b.totalS < a.totalS ? b : a), null);
  return pick && pick.totalS <= best.totalS + HERE_S ? pick : best;
}

// ctx: { model, pos, forceWarp (standing somewhere a warp is a must, i.e. the jungle temple), directFirst, tasks, balFirst, balNotFirst,
// fromKey (pos is where that area's task ended), exitWaitS (what's left of that area's wait before a straight leg) }
// returns null when there's nothing left, else { next, leg, order, totalS, legs }
function plan(ctx) {
  const tasks = ctx.tasks;
  if (!tasks.length) return null;
  let orders = permutations(tasks);
  // bal is up or about to be: he goes first (someone else may kill him while we're elsewhere)
  if (ctx.balFirst) {
    const first = orders.filter((o) => o[0].key === "bal");
    if (first.length) orders = first;
  } else if (ctx.balNotFirst) {
    // bal further off than the priority window: something else first (when there's anything else)
    const later = orders.filter((o) => o[0].key !== "bal");
    if (later.length) orders = later;
  }
  let best = null;
  const sims = [];
  for (const order of orders) {
    const sim = simulate(ctx.model, order, ctx.pos, ctx.forceWarp, ctx.directFirst, ctx.fromKey, ctx.exitWaitS || 0);
    sims.push({ order, ...sim });
    if (!best || sim.totalS < best.totalS - 1e-9) best = { order, ...sim };
  }
  if (!ctx.balFirst && !ctx.forceWarp && !ctx.directFirst) best = hereFirst(ctx, best, sims);
  return { next: best.order[0], leg: best.legs[0], order: best.order.map((t) => t.key), totalS: best.totalS, legs: best.legs };
}

module.exports = { plan, chooseLeg, fromLoot, simulate, NUC_MARGIN_S, LEG_SAME_TO };
