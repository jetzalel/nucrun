// shared nuc run route memory (identical copy in each nuc run module that travels; edit every copy together).
// legs that arrived are kept for the lobby and replayed from any of their nodes: a lobby sees ~17 bal trips (up to
// 145), each planned from scratch before. a replay is checked again (zones, landings still there) before it runs

const MAX_ROUTES = 60;
// a route is joined at its node nearest to us within this
const JOIN_RANGE = 4;
const SAME_GOAL = 2.5;
// a scanner point that moved this far since the route was kept means another lobby
const WITNESS_SLACK = 3;
const MIN_LENGTH = 12;
const LEADS_SOMEWHERE = 3;

// shared by every module's copy in the bundle (one script context)
const G = globalThis.__nucRoutes || (globalThis.__nucRoutes = { routes: [] });

const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function points() {
  return Array.from(skyblock.chStructures() || []).map((s) => ({ name: s.name, x: s.x, y: s.y, z: s.z }));
}

// same lobby: most structure names both lists share still have a point where they were. scanner estimates firm up
// as chunks load (goblin queen "not loaded yet"), so one point moving doesn't mean a new lobby
function sameLobby(witness) {
  const now = points();
  let shared = 0, moved = 0;
  for (const w of witness) {
    const same = now.filter((s) => s.name === w.name);
    if (!same.length) continue;
    shared++;
    if (!same.some((s) => d3(s, w) <= WITNESS_SLACK)) moved++;
  }
  return shared > 0 && moved * 2 < shared;
}

const length = (nodes) => nodes.reduce((sum, n, i) => sum + (i && nodes[i].type !== "ETHERWARP" ? d3(nodes[i - 1], n) : 0), 0);

// a trip that came back to where it already stood (a leg dropped, then planned again from there): the detour between
// is cut, so a replay doesn't take it again
const LOOP_RANGE = 2;

function cutLoops(nodes) {
  const out = [];
  for (let i = 0; i < nodes.length; i++) {
    out.push(nodes[i]);
    for (let j = nodes.length - 1; j > i + 1; j--) {
      if (d3(nodes[i], nodes[j]) <= LOOP_RANGE && Math.abs(nodes[i].y - nodes[j].y) <= 1) {
        i = j;
        break;
      }
    }
  }
  return out;
}

// a warp that lands back beside a spot the route already walked through: walk only that far, step onto the landing
// and go on from there (11-04 divan: walked 27 past (651, 94, 507), then warped back onto it, every replay)
const BACK_RANGE = 4;
const BACK_DY = 2;
const BACK_MIN_SAVED = 6;
const standOf = (n) => (n.type === "ETHERWARP" && n.block ? { x: n.block.x + 0.5, y: n.block.y + 1, z: n.block.z + 0.5 } : n);

function cutBacktracks(nodes) {
  let out = nodes.slice();
  for (let j = 2; j < out.length; j++) {
    if (out[j].type !== "ETHERWARP") continue;
    const land = standOf(out[j]);
    for (let i = 0; i < j - 1; i++) {
      const n = standOf(out[i]);
      if (d3(n, land) > BACK_RANGE || Math.abs(n.y - land.y) > BACK_DY) continue;
      if (length(out.slice(i, j + 1)) - d3(n, land) < BACK_MIN_SAVED) break;
      out = [...out.slice(0, i + 1), { x: land.x, y: land.y, z: land.z, type: "WALK" }, ...out.slice(j + 1)];
      j = i + 1;
      break;
    }
  }
  return out;
}

// back-to-back walk nodes on the same spot: the trip's start (mid-air off /warp nucleus, y 106.42) then the replayed
// route's own start beside it, one more each time it's kept again; polinex's walker shuffled on them (11-04 bal, divan)
const REPEAT_FLAT = 0.75;
const REPEAT_DY = 1.2;
function cutRepeats(nodes) {
  const out = [];
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i], next = nodes[i + 1];
    const same = next && n.type !== "ETHERWARP" && next.type !== "ETHERWARP" && Math.hypot(n.x - next.x, n.z - next.z) <= REPEAT_FLAT && Math.abs(n.y - next.y) <= REPEAT_DY;
    if (!same) out.push(n);
  }
  return out;
}

// nodes: the run's executed route from start to arrival
function record(goal, nodes, ms) {
  nodes = cutBacktracks(cutLoops(cutRepeats(nodes)));
  if (nodes.length < 2 || d3(nodes[0], nodes[nodes.length - 1]) < MIN_LENGTH) return null;
  const witness = points();
  if (!witness.length) return null;
  const route = { goal: { x: goal.x, y: goal.y, z: goal.z }, nodes: nodes.map((n) => ({ x: n.x, y: n.y, z: n.z, block: n.block || { x: Math.floor(n.x), y: Math.floor(n.y), z: Math.floor(n.z) }, type: n.type })), witness, ms, uses: 0, keptAt: Date.now() };
  // one kept route per start spot and goal: the faster one stays
  const same = G.routes.findIndex((r) => d3(r.goal, goal) <= SAME_GOAL && d3(r.nodes[0], route.nodes[0]) <= JOIN_RANGE);
  if (same >= 0) {
    if (G.routes[same].ms <= ms) return null;
    G.routes.splice(same, 1);
  }
  G.routes.push(route);
  if (G.routes.length > MAX_ROUTES) G.routes.shift();
  return route;
}

// a kept route to this goal that passes within JOIN_RANGE of `from`, cut to start at that node; { route, nodes, at }
// or null. landable(n) checks a warp node's landing in the live world (true when it can't tell)
// slack: how far the kept route's goal may be from this one (bal's stand moves); the nearest goal wins
function find(goal, from, landable, log, slack) {
  let best = null;
  for (const r of G.routes) {
    const off = d3(r.goal, goal);
    if (off > Math.max(SAME_GOAL, slack || 0)) continue;
    // the last stretch of a route is no use: within one node of its end, plan instead
    for (let i = 0; i < r.nodes.length - 1; i++) {
      const n = r.nodes[i];
      const d = d3(n, from);
      if (d > JOIN_RANGE || (n.type === "ETHERWARP" && d > 1.5)) continue;
      // nothing past here takes us anywhere (divan 21:28: a warp onto our own feet, replayed 10 times)
      if (!r.nodes.slice(i + 1).some((m) => d3(m, from) > LEADS_SOMEWHERE)) continue;
      const better = !best || off < best.off - 1 || (Math.abs(off - best.off) <= 1 && (d < best.d || (d === best.d && r.ms < best.route.ms)));
      if (better) best = { route: r, at: i, d, off };
    }
  }
  if (!best) return null;
  const say = (why) => log && log("PLAN", `kept route forgotten: ${why}`);
  if (!sameLobby(best.route.witness)) {
    forget(best.route);
    say("the scanner's structures moved since it was kept (another lobby)");
    return null;
  }
  const nodes = cutBacktracks(cutRepeats(best.route.nodes.slice(best.at)));
  // standing on a warp's landing means that warp is behind us
  if (nodes[0].type === "ETHERWARP") nodes[0] = { ...nodes[0], type: "WALK" };
  const gone = nodes.find((n) => n.type === "ETHERWARP" && !landable(n));
  if (gone) {
    forget(best.route);
    say(`its landing at (${gone.block ? `${gone.block.x}, ${gone.block.y}, ${gone.block.z}` : `${gone.x}, ${gone.y}, ${gone.z}`}) isn't floor any more`);
    return null;
  }
  best.route.uses++;
  return { route: best.route, nodes, at: best.at };
}

function forget(route) {
  const i = G.routes.indexOf(route);
  if (i >= 0) G.routes.splice(i, 1);
}

function clearLobby() {
  G.routes.length = 0;
}

module.exports = { cutLoops, cutBacktracks, cutRepeats, record, find, forget, clearLobby, length, count: () => G.routes.length };
