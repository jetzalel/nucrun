// the jungle temple's way in that worked best (user 11-22): where we last stood outside the no-cast zone before walking
// in, and how long the walk from there to the guardian's spot took. the temple moves per lobby, so ways are kept per
// guardian origin (and in the script store, so a reload keeps them); the quickest one is aimed for next time.
// 11-22: the fixed guess south of the temple was banned as "the long way round" and the trip fell back to the nearest
// edge of the bomb zone, then looped there
const WAYS_KEY = "jungleWaysIn";
const WAYS_MAX = 12;
const WAY_SAME = 4;
// another way in is worth a try when it's this much quicker, what it's further off from here counted
const TRY_GAIN_S = 3;
const TRY_BPS = 20;
// per way and temple: the first may run into ground that goes nowhere, learned for the second
const TRIES_MAX = 2;

function createWaysIn({ log, fmt, floorOk, unloaded }) {
  let cache = null, last = null;
  const tries = new Map();
  function all() {
    if (cache) return cache;
    try {
      cache = JSON.parse(script.get(WAYS_KEY) || "[]");
    } catch (e) {
      cache = [];
    }
    if (!Array.isArray(cache)) cache = [];
    return cache;
  }
  const sameO = (a, b) => Math.abs(a.x - b.x) <= 3 && Math.abs(a.y - b.y) <= 3 && Math.abs(a.z - b.z) <= 3;
  // the quickest kept way in for this temple whose floor is still there (unloaded or gone: skipped)
  // far: one not loaded yet counts too
  function best(o, far) {
    const mine = all().filter((w) => sameO(w.o, o) && (floorOk(w.block) || (far && unloaded && unloaded(w.block))));
    return mine.sort((a, b) => a.ms - b.ms)[0] || null;
  }
  function learn(o, block, ms) {
    last = { o: { ...o }, block, ms };
    const list = all();
    const was = best(o);
    const old = list.find((w) => sameO(w.o, o) && Math.abs(w.block.x - block.x) <= WAY_SAME && Math.abs(w.block.z - block.z) <= WAY_SAME && Math.abs(w.block.y - block.y) <= 3);
    // the same way in keeps its quickest walk, a slower one later doesn't make it worse (lag, someone in the way)
    if (old) {
      if (ms < old.ms) Object.assign(old, { block, ms });
      old.at = Date.now();
    } else list.push({ o: { x: o.x, y: o.y, z: o.z }, block, ms, at: Date.now() });
    list.sort((a, b) => b.at - a.at);
    list.length = Math.min(list.length, WAYS_MAX);
    try {
      script.set(WAYS_KEY, JSON.stringify(list));
    } catch (e) { /* no store */ }
    log("WAYIN", `walked in from ${fmt(block)} in ${(ms / 1000).toFixed(1)}s${was ? `, best for this temple was ${fmt(was.block)} ${(was.ms / 1000).toFixed(1)}s` : ", the first for this temple"}`);
  }
  const same = (a, b) => Math.abs(a.x - b.x) <= WAY_SAME && Math.abs(a.z - b.z) <= WAY_SAME && Math.abs(a.y - b.y) <= 3;
  // the quicker way in to plan to from p instead of the kept route, judged on the last trip's way in; null when there's none
  function tryFrom(o, p) {
    const b = last && sameO(last.o, o) ? best(o, true) : null;
    if (!b || same(b.block, last.block)) return null;
    const off = (q) => Math.hypot(q.x - p.x, q.z - p.z);
    const gain = (last.ms - b.ms) / 1000 - Math.max(0, off(b.block) - off(last.block)) / TRY_BPS;
    const key = `${o.x},${o.y},${o.z}|${b.block.x},${b.block.y},${b.block.z}`, n = tries.get(key) || 0;
    if (gain < TRY_GAIN_S || n >= TRIES_MAX) return null;
    tries.set(key, n + 1);
    log("WAYIN", `trying the way in at ${fmt(b.block)} (${(b.ms / 1000).toFixed(1)}s in) over the last one, ${fmt(last.block)} (${(last.ms / 1000).toFixed(1)}s): ~${gain.toFixed(1)}s quicker, try ${n + 1}/${TRIES_MAX}`);
    return b;
  }
  return { best, learn, all, tryFrom };
}

module.exports = { createWaysIn };
