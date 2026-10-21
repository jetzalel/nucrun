// picks what the governor runs next: every order of the tasks left is timed (at most 5 tasks, 120 orders) and the
// fastest wins. each leg is either straight from where the last task ended or /warp nucleus first, whichever is quicker
// (the nucleus has to win by NUC_MARGIN_S, like goblin's den route). bal waits for his respawn inside the order

// a warp has more that can go wrong than a walk (same margin as goblin's den route)
const NUC_MARGIN_S = 1.5;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function permutations(items) {
  if (items.length <= 1) return [items.slice()];
  const out = [];
  items.forEach((it, i) => {
    for (const rest of permutations(items.slice(0, i).concat(items.slice(i + 1)))) out.push([it, ...rest]);
  });
  return out;
}

// m: { speed (blocks/s), overheadS (per leg), nucWarpS, nucleus }
function legSeconds(m, from, to) {
  return m.overheadS + dist(from, to) / m.speed;
}

// the faster way from `from` to `to`: { warp, seconds }
function chooseLeg(m, from, to) {
  const direct = legSeconds(m, from, to);
  const viaNuc = m.nucWarpLocked ? Infinity : m.nucWarpS + legSeconds(m, m.nucleus, to);
  return viaNuc + NUC_MARGIN_S < direct ? { warp: true, seconds: viaNuc, direct, viaNuc } : { warp: false, seconds: direct, direct, viaNuc };
}

// times one order. task: { key, start, end, workS, nucAfter, fightableAtS? (bal: seconds from now he can be fought) }
// directFirst: the first leg never warps (a new run starting from the loot spot, where the warp lands a few blocks off)
function simulate(m, order, pos, forceWarp, directFirst) {
  let t = 0;
  let at = pos;
  let mustWarp = forceWarp;
  const legs = [];
  for (const task of order) {
    let leg;
    if (directFirst && !legs.length) {
      const direct = legSeconds(m, at, task.start);
      leg = { warp: false, seconds: direct, direct, viaNuc: chooseLeg(m, at, task.start).viaNuc };
    } else if (mustWarp && !m.nucWarpLocked) {
      const s = m.nucWarpS + legSeconds(m, m.nucleus, task.start);
      leg = { warp: true, forced: true, seconds: s, direct: Infinity, viaNuc: s };
    } else leg = chooseLeg(m, at, task.start);
    t += leg.seconds;
    const wait = task.fightableAtS !== undefined ? Math.max(0, task.fightableAtS - t) : 0;
    t += wait + task.workS;
    legs.push({ key: task.key, ...leg, waitS: wait, doneS: t });
    at = task.end;
    mustWarp = !!task.nucAfter;
  }
  return { totalS: t, legs };
}

// ctx: { model, pos, forceWarp (standing somewhere a warp is a must, i.e. the jungle temple), directFirst, tasks, balFirst }
// returns null when there's nothing left, else { next, leg, order, totalS, legs }
function plan(ctx) {
  const tasks = ctx.tasks;
  if (!tasks.length) return null;
  let orders = permutations(tasks);
  // bal is up or about to be: he goes first (someone else may kill him while we're elsewhere)
  if (ctx.balFirst) {
    const first = orders.filter((o) => o[0].key === "bal");
    if (first.length) orders = first;
  }
  let best = null;
  for (const order of orders) {
    const sim = simulate(ctx.model, order, ctx.pos, ctx.forceWarp, ctx.directFirst);
    if (!best || sim.totalS < best.totalS - 1e-9) best = { order, ...sim };
  }
  return { next: best.order[0], leg: best.legs[0], order: best.order.map((t) => t.key), totalS: best.totalS, legs: best.legs };
}

module.exports = { plan, chooseLeg, simulate, legSeconds, NUC_MARGIN_S };
