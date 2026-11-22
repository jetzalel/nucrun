// the jungle temple's way in that worked best (user 11-22): where we last stood outside the no-cast zone before walking
// in, and how long the walk from there to the guardian's spot took. the temple moves per lobby, so ways are kept per
// guardian origin (and in the script store, so a reload keeps them); the quickest one is aimed for next time.
// 11-22: the fixed guess south of the temple was banned as "the long way round" and the trip fell back to the nearest
// edge of the bomb zone, then looped there
const WAYS_KEY = "jungleWaysIn";
const WAYS_MAX = 12;
const WAY_SAME = 4;

function createWaysIn({ log, fmt, floorOk }) {
  let cache = null;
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
  function best(o) {
    const mine = all().filter((w) => sameO(w.o, o) && floorOk(w.block));
    return mine.sort((a, b) => a.ms - b.ms)[0] || null;
  }
  function learn(o, block, ms) {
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
  return { best, learn, all };
}

module.exports = { createWaysIn };
