// shared nuc run route memory (identical copy in each nuc run module that travels; edit every copy together).
// legs that arrived are kept for the lobby and replayed from any of their nodes: a lobby sees ~17 bal trips (up to
// 145), each planned from scratch before. a replay is checked again (zones, landings still there) before it runs

const MAX_ROUTES = 60;
// a route is joined at its node nearest to us within this
const JOIN_RANGE = 4;
// or, at a trip's start, this far off with a walk or warp planned onto it first (11-04 goblin: the 5-warp route
// was kept from 25 out of the nucleus drop and never joined; a 10-warp one through precursor was replayed instead)
const FAR_JOIN = 30;
// not much further from the goal than we are
const FAR_JOIN_BACK = 5;
// getting onto a route that far off: planner query plus the way there
const JOIN_BPS = 8;
const FAR_JOIN_EXTRA_S = 1;
const WARP_COST_S = 4;
// travel lowers it while mana is in hand, so a kept walk doesn't beat a quicker warp route on the warp price alone
let warpCost = WARP_COST_S;
const SAME_GOAL = 2.5;
const MIN_LENGTH = 12;
const POOL_MAX = 3;
const POOL_RATIO = 1.1;
const TIME_BLEND = 0.3;
const LEADS_SOMEWHERE = 3;

const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// shared by every module's copy in the bundle (one script context)
const G = globalThis.__nucRoutes || (globalThis.__nucRoutes = { routes: [], owners: [] });
G.owners = G.owners || [];

// kept across a script reload (15:35 divan: the reload took the only routes into the mines, then 4 trips failed). each
// copy has its own store in the bundle, so each saves and restores the routes it kept
const STORE_KEY = "keptRoutes";
const MAX_SAVED = 15;
const OWNER = { save: () => {} };
const store = typeof script !== "undefined" && script && script.get && script.set ? script : null;
const round2 = (v) => Math.round(v * 100) / 100;

function save() {
  if (!store) return;
  try {
    const mine = G.routes.filter((r) => r.owner === OWNER).slice(-MAX_SAVED);
    const slim = mine.map((r) => ({ goal: r.goal, lobby: r.lobby, ms: r.ms, keptAt: r.keptAt, explored: r.explored || false,
      nodes: r.nodes.map((n) => ({ x: round2(n.x), y: round2(n.y), z: round2(n.z), block: n.block, type: n.type })) }));
    store.set(STORE_KEY, JSON.stringify(slim));
  } catch (e) {}
}
const saveFor = (r) => r && r.owner && r.owner.save();

(function restore() {
  if (!store) return;
  let saved = null;
  try {
    saved = JSON.parse(store.get(STORE_KEY) || "null");
  } catch (e) {}
  if (!Array.isArray(saved)) return;
  for (const r of saved) {
    if (!r || !Array.isArray(r.nodes) || r.nodes.length < 2 || typeof r.lobby !== "string") continue;
    if (G.routes.some((q) => q.keptAt === r.keptAt && d3(q.goal, r.goal) < 0.01)) continue;
    G.routes.push({ ...r, uses: 0, owner: OWNER });
  }
  while (G.routes.length > MAX_ROUTES) G.routes.shift();
})();
OWNER.save = save;
G.owners.push(OWNER);

// the lobby's server id: polinex's skyblock.lobby().serverId, or (11-22: it read null all session, so no route was ever
// kept) the scoreboard's date line "11/22/26 m74CV". one reader for every shared file, the scoreboard read at most every 0.5s
const serverId = globalThis.__nucServerId || (globalThis.__nucServerId = (() => {
  let at = 0, id = null;
  return () => {
    try {
      const l = skyblock.lobby && skyblock.lobby();
      if (l && l.serverId) return l.serverId;
    } catch (e) { /* no lobby api */ }
    if (Date.now() - at < 500) return id;
    at = Date.now();
    id = null;
    try {
      for (const line of (skyblock.scoreboard && skyblock.scoreboard()) || []) {
        const m = /\d\d\/\d\d\/\d\d\s+([A-Za-z]+\d+[A-Za-z0-9]*)/.exec(String(line).replace(/[^\x20-\x7E]/g, ""));
        if (m) return (id = m[1]);
      }
    } catch (e) { /* no scoreboard */ }
    return id;
  };
})());
// 11-11: the scoreboard read "m74C" for a tick while the restart notice redrew it (really m74CV). within a world a new
// id only counts once it reads the same for LOBBY_STABLE_MS, and a cut-off read of the current one never does
const LOBBY_STABLE_MS = 2000;
function lobbyId() {
  const id = serverId();
  const L = G.lobbyRead || (G.lobbyRead = { id: null, cand: null, candAt: 0 });
  if (!id || id === L.id) return L.id;
  if (!L.id) return (L.id = id);
  if (L.id.startsWith(id)) return L.id;
  if (L.cand !== id) Object.assign(L, { cand: id, candAt: Date.now() });
  else if (Date.now() - L.candAt >= LOBBY_STABLE_MS) Object.assign(L, { id, cand: null });
  return L.id;
}

// an IT node is a jump like a warp: no walking to it, its landing has to still be there (11-14: IT legs kept)
const jumps = (n) => n.type === "ETHERWARP" || n.type === "IT";
const length = (nodes) => nodes.reduce((sum, n, i) => sum + (i && !jumps(nodes[i]) ? d3(nodes[i - 1], n) : 0), 0);
// ground covered, warps included: how much of a route's time is still ahead of a node
const span = (nodes) => nodes.reduce((sum, n, i) => sum + (i ? d3(nodes[i - 1], n) : 0), 0);
const warpsIn = (nodes) => nodes.filter((n) => n.type === "ETHERWARP").length;

// seconds from joining at node i, `gap` off: its time from there plus each warp's price, plus getting onto it
function cost(r, i, gap) {
  const total = span(r.nodes), ahead = r.nodes.slice(i);
  const part = total > 0 ? span(ahead) / total : 1;
  const join = gap > JOIN_RANGE ? gap / JOIN_BPS + FAR_JOIN_EXTRA_S : 0;
  return (r.ms / 1000) * part + warpsIn(ahead.slice(1)) * warpCost + join;
}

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
const standOf = (n) => (jumps(n) && n.block ? { x: n.block.x + 0.5, y: n.block.y + 1, z: n.block.z + 0.5 } : n);

function cutBacktracks(nodes) {
  let out = nodes.slice();
  for (let j = 2; j < out.length; j++) {
    if (!jumps(out[j])) continue;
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
    const same = next && !jumps(n) && !jumps(next) && Math.hypot(n.x - next.x, n.z - next.z) <= REPEAT_FLAT && Math.abs(n.y - next.y) <= REPEAT_DY;
    if (!same) out.push(n);
  }
  return out;
}

function drop(route) {
  const i = G.routes.indexOf(route);
  if (i < 0) return;
  G.routes.splice(i, 1);
  if (route.owner !== OWNER) saveFor(route);
}

function sameWay(a, b) {
  const wa = a.filter(jumps), wb = b.filter(jumps);
  if (wa.length !== wb.length) return false;
  if (wa.length) return wa.every((n, i) => d3(n.block || n, wb[i].block || wb[i]) <= 1.5);
  const la = span(a), lb = span(b);
  return Math.abs(la - lb) <= Math.max(la, lb) * (POOL_RATIO - 1) && d3(a[a.length >> 1], b[b.length >> 1]) <= JOIN_RANGE * 2;
}

// nodes: the run's executed route from start to arrival
function skip(why) {
  G.skipped = why;
  return null;
}

function record(goal, nodes, ms) {
  nodes = cutBacktracks(cutLoops(cutRepeats(nodes)));
  if (nodes.length < 2 || d3(nodes[0], nodes[nodes.length - 1]) < MIN_LENGTH) return skip(`${nodes.length} node(s) left after cutting loops, under ${MIN_LENGTH} from start to end`);
  const lobby = lobbyId();
  if (!lobby) return skip("no lobby id yet");
  const route = { goal: { x: goal.x, y: goal.y, z: goal.z }, nodes: nodes.map((n) => ({ x: n.x, y: n.y, z: n.z, block: n.block || { x: Math.floor(n.x), y: Math.floor(n.y), z: Math.floor(n.z) }, type: n.type })), lobby, ms, uses: 0, keptAt: Date.now(), owner: OWNER };
  const pool = G.routes.filter((r) => d3(r.goal, goal) <= SAME_GOAL && d3(r.nodes[0], route.nodes[0]) <= JOIN_RANGE);
  for (const old of pool.filter((r) => r.lobby !== lobby)) drop(old);
  const here = pool.filter((r) => r.lobby === lobby);
  const twin = here.find((r) => sameWay(r.nodes, route.nodes));
  if (twin) {
    twin.ms = Math.round(twin.ms * (1 - TIME_BLEND) + ms * TIME_BLEND);
    saveFor(twin);
    return twin;
  }
  const best = here.reduce((b, r) => (!b || cost(r, 0, 0) < cost(b, 0, 0) ? r : b), null);
  if (best && cost(route, 0, 0) > cost(best, 0, 0) * POOL_RATIO) return skip(`one kept in ${best.lobby} from the same start is cheaper (${cost(best, 0, 0).toFixed(1)}s against ${cost(route, 0, 0).toFixed(1)}s)`);
  route.explored = here.some((r) => r.explored);
  const cap = Math.min(cost(route, 0, 0), best ? cost(best, 0, 0) : Infinity) * POOL_RATIO;
  const stay = here.filter((r) => cost(r, 0, 0) <= cap).sort((a, b) => cost(a, 0, 0) - cost(b, 0, 0)).slice(0, POOL_MAX - 1);
  for (const old of here.filter((r) => !stay.includes(r))) drop(old);
  G.routes.push(route);
  const dropped = G.routes.length > MAX_ROUTES ? G.routes.shift() : null;
  if (dropped && dropped.owner !== OWNER) saveFor(dropped);
  save();
  return route;
}

// the cheapest kept route to this goal that passes within JOIN_RANGE of `from` (o.far: FAR_JOIN), cut to start at
// that node; { route, nodes, at, gap, cost } or null. a gap over JOIN_RANGE needs a way onto nodes[0] planned first.
// landable(n) checks a warp node's landing in the live world (true when it can't tell)
// slack: how far the kept route's goal may be from this one (bal's stand moves); the nearest goal wins
// o.skip: routes not to join from far off (getting onto them failed this trip)
function find(goal, from, landable, log, slack, o) {
  const opt = o || {};
  const reach = opt.far ? FAR_JOIN : JOIN_RANGE;
  const fromGoal = d3(from, goal);
  let best = null;
  const picks = [];
  for (const r of G.routes) {
    const off = d3(r.goal, goal);
    if (off > Math.max(SAME_GOAL, slack || 0)) continue;
    // within a route: its nearest node in JOIN_RANGE, else (far) its cheapest one in reach
    let pick = null;
    // the last stretch of a route is no use: within one node of its end, plan instead
    for (let i = 0; i < r.nodes.length - 1; i++) {
      const n = r.nodes[i];
      const d = d3(n, from);
      if (d > reach) continue;
      const near = d <= JOIN_RANGE;
      if (near ? jumps(n) && d > 1.5 : (opt.skip && opt.skip.has(r)) || d3(n, goal) > fromGoal + FAR_JOIN_BACK) continue;
      // nothing past here takes us anywhere (divan 21:28: a warp onto our own feet, replayed 10 times)
      if (!r.nodes.slice(i + 1).some((m) => d3(m, from) > LEADS_SOMEWHERE)) continue;
      const c = cost(r, i, d);
      const better = !pick || (near && !pick.near) || (near === pick.near && (near ? d < pick.d : c < pick.cost));
      if (better) pick = { route: r, at: i, d, off, cost: c, near };
    }
    // across routes: nearest goal, then the cheapest (time, warps priced up, getting onto it)
    if (pick) picks.push(pick);
    if (pick && (!best || off < best.off - 1 || (Math.abs(off - best.off) <= 1 && (pick.cost < best.cost || (pick.cost === best.cost && pick.d < best.d))))) best = pick;
  }
  if (!best) return null;
  const say = (why) => log && log("PLAN", `kept route forgotten: ${why}`);
  const here = lobbyId();
  if (!here) return null;
  if (best.near) {
    const alike = picks.filter((c) => c.near && c.route.lobby === here && Math.abs(c.off - best.off) <= 1 && c.cost <= best.cost * POOL_RATIO);
    const fresh = alike.filter((c) => c.route !== G.lastUsed);
    if (alike.length > 1 && fresh.length) best = fresh[Math.floor(Math.random() * fresh.length)];
  }
  if (best.route.lobby !== here) {
    forget(best.route);
    say(`kept in ${best.route.lobby}, this lobby is ${here}`);
    return null;
  }
  const nodes = cutBacktracks(cutRepeats(best.route.nodes.slice(best.at)));
  // standing on a warp's landing means that warp is behind us
  if (jumps(nodes[0])) nodes[0] = { ...nodes[0], type: "WALK" };
  const gone = nodes.find((n) => jumps(n) && !landable(n));
  if (gone) {
    forget(best.route);
    say(`its landing at (${gone.block ? `${gone.block.x}, ${gone.block.y}, ${gone.block.z}` : `${gone.x}, ${gone.y}, ${gone.z}`}) isn't floor any more`);
    return null;
  }
  best.route.uses++;
  G.lastUsed = best.route;
  return { route: best.route, nodes, at: best.at, gap: best.d, cost: best.cost };
}

function forget(route) {
  const i = G.routes.indexOf(route);
  if (i < 0) return;
  G.routes.splice(i, 1);
  saveFor(route);
}

function clearLobby() {
  G.lobbyRead = null;
  G.routes.length = 0;
  G.owners.forEach((o) => o.save());
}

const poolSize = (route) => G.routes.filter((r) => r.lobby === route.lobby && d3(r.goal, route.goal) <= SAME_GOAL && d3(r.nodes[0], route.nodes[0]) <= JOIN_RANGE).length;

// a kept route for this goal with a node within reach of `from` (no pick, no logging): blatant travel replays its
// memorized warps rather than handing the trip to polinex's own planner
function near(goal, from, slack) {
  return G.routes.some((r) => d3(r.goal, goal) <= Math.max(SAME_GOAL, slack || 0) && r.nodes.slice(0, -1).some((n) => d3(n, from) <= FAR_JOIN));
}

module.exports = { near, POOL_MAX, poolSize, cutLoops, cutBacktracks, cutRepeats, record, find, forget, clearLobby, length, cost, count: () => G.routes.length, skipped: () => G.skipped, setWarpCost: (s) => { warpCost = s; }, JOIN_RANGE, WARP_COST_S };
