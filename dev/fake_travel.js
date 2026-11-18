// the planner calls shared travel makes, added on top of a harness's own nav / etherwarp fakes:
// nav.findPathAsync({ allowEtherwarp: false }) -> a straight walk of feet nodes, etherwarp.findPathAsync -> one warp
// onto the target, nav.followPath of those nodes -> setTarget(last), etherwarp.etherwarpTo -> the harness's pathfindTo
// (unless the harness has its own; its warp rules still apply). anything else goes to the harness's original functions.
// usage: require("./fake_travel")({ pos: () => P, setTarget: (t) => (navT = t), now: () => now })
module.exports = function patch(o) {
  // the module harnesses model polinex's own nav.walkTo / etherwarp.pathfindTo: the shared walker passes through to them
  globalThis.__nucWalkerLegacy = true;
  const nav = global.nav, ether = global.etherwarp;
  const query = (result, costs) => {
    const ready = o.now() + 100;
    let cancelled = false;
    return { status: () => (cancelled ? "cancelled" : o.now() < ready ? "pending" : result ? "found" : "no_path"), result: () => result, costs: () => costs || null, error: () => null, cancel() { cancelled = true; } };
  };
  const navFind = nav.findPathAsync;
  nav.findPathAsync = function (from, target, opts) {
    if (!(opts && opts.allowEtherwarp === false) || o.ownWalks) return navFind ? navFind.apply(nav, arguments) : query(null);
    const p = o.pos(), d = Math.hypot(target.x - p.x, target.z - p.z), n = Math.max(1, Math.ceil(d / 3));
    const nodes = Array.from({ length: n + 1 }, (_, i) => ({ x: p.x + (target.x - p.x) * i / n, y: p.y + (target.y - p.y) * i / n, z: p.z + (target.z - p.z) * i / n, type: "WALK", travel: true }));
    return query(nodes);
  };
  // the harness's own distances() rules (unreachable spots and so on), answered off-thread
  if (!nav.distancesAsync) nav.distancesAsync = (from, ts, cap) => query([], nav.distances ? nav.distances(from || o.pos(), ts, cap) : ts.map((t) => Math.hypot(t.x - from.x, t.z - from.z) * 1.3));
  const follow = nav.followPath;
  nav.followPath = function (nodes) {
    if (!nodes.length || !nodes[0].travel) return follow ? follow.apply(nav, arguments) : false;
    const last = nodes[nodes.length - 1];
    o.setTarget({ x: last.x, y: last.y, z: last.z });
    return true;
  };
  if (!nav.finished) nav.finished = () => true;
  if (!nav.failed) nav.failed = () => false;
  // o.etherRange: past it the harness's own planner (warps allowed) answers instead of one straight warp, as polinex's does
  ether.findPathAsync = (from, to) => {
    const p = o.pos(), s = from || p;
    if (o.etherRange && Math.hypot(to.x + 0.5 - s.x, to.z + 0.5 - s.z) > o.etherRange) return navFind ? navFind.call(nav, from, to, { allowEtherwarp: true }) : query(null);
    return query([{ x: p.x, y: p.y, z: p.z, type: "WALK" }, { x: to.x + 0.5, y: to.y + 1, z: to.z + 0.5, block: { x: to.x, y: to.y, z: to.z }, type: "ETHERWARP" }]);
  };
  if (!ether.etherwarpTo) ether.etherwarpTo = (x, y, z) => ether.pathfindTo(x, y, z);
};
