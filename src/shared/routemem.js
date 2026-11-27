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
const EXIT_SAME_GOAL = 10;
const MIN_LENGTH = 12;
const POOL_MAX = 3;
const POOL_RATIO = 1.1;
const TIME_BLEND = 0.3;
const LEADS_SOMEWHERE = 3;

const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// memory every area's copy of the shared files sees (the bundle loads them once per area), kept for the script's life
const LOBBY = globalThis.__nucLobby || (globalThis.__nucLobby = {});
// shared by every module's copy in the bundle (one script context)
const G = LOBBY.routes || (LOBBY.routes = { routes: [], owners: [] });
G.owners = G.owners || [];
// MAX_ROUTES per mode, oldest first: one mode's trips don't push the other's routes out
function trimMode(m) {
  let n = G.routes.filter((r) => (r.mode || "normal") === m).length;
  const dropped = [];
  while (n > MAX_ROUTES) {
    const i = G.routes.findIndex((r) => (r.mode || "normal") === m);
    dropped.push(G.routes.splice(i, 1)[0]);
    n--;
  }
  return dropped;
}

// kept across a script reload (15:35 divan: the reload took the only routes into the mines, then 4 trips failed). each
// copy has its own store in the bundle, so each saves and restores the routes it kept
const STORE_KEY = "keptRoutes";
const MAX_SAVED = 15;
const OWNER = { save: () => {} };
const store = typeof script !== "undefined" && script && script.get && script.set ? script : null;
const round2 = (v) => Math.round(v * 100) / 100;

// blatant etherwarp and normal travel keep separate routes (user 11-26): a blatant trip never replays an IT route,
// and a normal one never replays a blatant warp chain. routes from before this have no mode: normal
const modeNow = () => {
  try {
    const f = globalThis.__nucBlatant;
    return (typeof f === "function" ? f() : f) ? "blatant" : "normal";
  } catch (e) {
    return "normal";
  }
};
const modeOf = (r) => r.mode || "normal";
const live = (r) => modeOf(r) === modeNow();

function save() {
  if (!store) return;
  try {
    const own = G.routes.filter((r) => r.owner === OWNER);
    const mine = ["normal", "blatant"].flatMap((m) => own.filter((r) => modeOf(r) === m).slice(-MAX_SAVED));
    const slim = mine.map((r) => ({ goal: r.goal, lobby: r.lobby, mode: modeOf(r), ms: r.ms, keptAt: r.keptAt, explored: r.explored || false, stall: r.stall,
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
  for (const m of ["normal", "blatant"]) trimMode(m);
})();
OWNER.save = save;
G.owners.push(OWNER);

// the lobby's server id: polinex's skyblock.lobby().serverId, or (11-22: it read null all session, so no route was ever
// kept) the scoreboard's date line "11/22/26 m74CV", or failing both the structure scanner's points. one reader for every
// shared file, the scoreboard and scanner read at most every 0.5s
const serverId = globalThis.__nucServerId || (globalThis.__nucServerId = (() => {
  let at = 0, id = null;
  const scan = { pts: {}, id: null, newAt: 0 };
  const SCAN_SAME = 8;
  // polinex's serverId drops out for seconds at a time (11-22 bug report: m1BJ -> none -> m1BJ, 22 times in an hour);
  // the last real one is kept through that, unless the scanner saw the structures move since (a real new lobby)
  const SERVER_HOLD_MS = 120000;
  let lastServer = null;
  return () => {
    try {
      const l = skyblock.lobby && skyblock.lobby();
      if (l && l.serverId) {
        lastServer = { id: l.serverId, at: Date.now() };
        return l.serverId;
      }
    } catch (e) { /* no lobby api */ }
    if (lastServer && Date.now() - lastServer.at < SERVER_HOLD_MS) {
      if (Date.now() - at >= 500) {
        at = Date.now();
        scanId();
      }
      if (!(scan.newAt > lastServer.at)) return lastServer.id;
      lastServer = null;
      return (id = scan.id);
    }
    if (Date.now() - at < 500) return id;
    at = Date.now();
    id = null;
    try {
      for (const line of (skyblock.scoreboard && skyblock.scoreboard()) || []) {
        const m = /\d\d\/\d\d\/\d\d\s+([A-Za-z]+\d+[A-Za-z0-9]*)/.exec(String(line).replace(/[^\x20-\x7E]/g, ""));
        if (m) return (id = m[1]);
      }
    } catch (e) { /* no scoreboard */ }
    // no server id anywhere (11-22: polinex's streamer mode, hide server, blanks both): the structures' places, random
    // per lobby. the id is the first structure seen there; two names moving (or one, with nothing else matching) is a
    // new lobby. bal's point drifts, so it's left out
    return (id = scanId());
  };
  function scanId() {
    let list;
    try {
      list = skyblock.chStructures ? skyblock.chStructures() : null;
    } catch (e) {
      return scan.id;
    }
    const seen = {};
    for (const s of list || []) {
      if (!s || !s.name || /\bbal\b/i.test(s.name) || typeof s.x !== "number") continue;
      (seen[s.name] = seen[s.name] || []).push({ x: s.x, z: s.z });
    }
    const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) <= SCAN_SAME;
    let moved = 0, matched = 0;
    for (const name of Object.keys(seen)) {
      const was = scan.pts[name];
      if (!was) continue;
      if (seen[name].some((p) => was.some((q) => near(p, q)))) matched++;
      else moved++;
    }
    if (scan.id && (moved >= 2 || (moved >= 1 && !matched))) {
      scan.pts = {};
      scan.id = null;
      scan.newAt = Date.now();
    }
    for (const name of Object.keys(seen)) {
      const was = scan.pts[name] || (scan.pts[name] = []);
      for (const p of seen[name]) if (!was.some((q) => near(p, q))) was.push(p);
    }
    if (!scan.id) {
      const first = Object.keys(seen).sort()[0];
      if (first) scan.id = `scan:${first}@${Math.round(seen[first][0].x)},${Math.round(seen[first][0].z)}`;
    }
    return scan.id;
  }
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
const fmtB = (n) => (n.block ? `${n.block.x}, ${n.block.y}, ${n.block.z}` : `${n.x}, ${n.y}, ${n.z}`);
const jumps = (n) => n.type === "ETHERWARP" || n.type === "IT";
const length = (nodes) => nodes.reduce((sum, n, i) => sum + (i && !jumps(nodes[i]) ? d3(nodes[i - 1], n) : 0), 0);
// ground covered, warps included: how much of a route's time is still ahead of a node
const span = (nodes) => nodes.reduce((sum, n, i) => sum + (i ? d3(nodes[i - 1], n) : 0), 0);
const warpsIn = (nodes) => nodes.filter((n) => n.type === "ETHERWARP").length;

// trips running an IT leg stopped casting at the same spot on this route (11-25 bal: 4 of 5 replays, 7s against 5s by
// another one kept); a clean trip takes one off
const STALLS = 2;
const STALL_NEAR = 6;
const STALL_COST_S = 3;
const STALL_OFF = 20;
const stallsAt = (r) => !!r.stall && r.stall.n >= STALLS;
function stalled(r, p) {
  r.stall = r.stall && d3(r.stall, p) <= STALL_NEAR ? { ...r.stall, n: r.stall.n + 1 } : { x: p.x, y: p.y, z: p.z, n: 1 };
  saveFor(r);
  return r.stall.n;
}
function unstalled(r) {
  if (!r.stall) return;
  r.stall.n--;
  if (r.stall.n <= 0) delete r.stall;
  saveFor(r);
}

// seconds from joining at node i, `gap` off: its time from there plus each warp's price, plus getting onto it
function cost(r, i, gap) {
  const total = span(r.nodes), ahead = r.nodes.slice(i);
  const part = total > 0 ? span(ahead) / total : 1;
  const join = gap > JOIN_RANGE ? gap / JOIN_BPS + FAR_JOIN_EXTRA_S : 0;
  return (stallsAt(r) ? STALL_COST_S : 0) + (r.ms / 1000) * part + warpsIn(ahead.slice(1)) * warpCost + join;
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

// hops out and back: a warp or IT that lands within HOP_LOOP_RANGE of an earlier node after HOP_LOOP_SAVED more blocks
// of hops and walks than the straight way is cast from that node instead (11-18 jungle, every replay: IT onto
// (410, 114, 422), IT on to (396, 114, 433), then a warp back onto (413, 116, 417) 6 from the first)
const HOP_LOOP_RANGE = 8;
const HOP_LOOP_SAVED = 15;
// a far one goes as IT, a warp from there may not see it (11-20 precursor, every replay: (573, 126, 659) down to
// (578, 111, 705), then back up onto (572, 116, 681), 24 from the first, 71 blocks of hops between)
const HOP_LOOP_FAR = 30;
const HOP_LOOP_FAR_RATIO = 2;
const HOP_LOOP_FAR_RISE = 8;
const pathLen = (nodes) => nodes.reduce((sum, n, i) => sum + (i ? d3(nodes[i - 1], n) : 0), 0);

function cutHopLoops(nodes) {
  let out = nodes.slice();
  for (let j = 2; j < out.length; j++) {
    if (!jumps(out[j])) continue;
    const land = standOf(out[j]);
    for (let i = 0; i < j - 1; i++) {
      const n = standOf(out[i]);
      // walked out and warped back is cutBacktracks' (walk only that far); this is for hops out
      if (!out.slice(i + 1, j).some(jumps)) continue;
      const d = d3(n, land), between = pathLen(out.slice(i, j + 1).map(standOf));
      if (between - d < HOP_LOOP_SAVED) continue;
      const far = d > HOP_LOOP_RANGE;
      // a far one is hop to hop: a walk on then a warp back down is a level change, not a loop
      if (far && (!jumps(out[i]) || !jumps(out[i + 1]) || d > HOP_LOOP_FAR || between < d * HOP_LOOP_FAR_RATIO || land.y - n.y > HOP_LOOP_FAR_RISE)) continue;
      const hop = { ...out[j] };
      if (far) hop.type = "IT";
      delete hop.castAt;
      out = [...out.slice(0, i + 1), hop, ...out.slice(j + 1)];
      j = i + 1;
      break;
    }
  }
  return out;
}

// a warp past the next warp's cast spot, then a walk back to it: warped onto that spot instead (11-19 goblin, every
// replay: warp 33 out onto (502, 106, 557), walk 8 back to (499.5, 106, 549.5), warp on from there)
const OVERSHOOT_MIN = 5;
function cutOvershoots(nodes, side = true) {
  const out = nodes.slice();
  for (let j = 1; j + 2 < out.length; j++) {
    const a = standOf(out[j - 1]), land = out[j], w = out[j + 1];
    if (!jumps(land) || jumps(w) || !jumps(out[j + 2])) continue;
    if (d3(a, w) > d3(a, standOf(land)) - OVERSHOOT_MIN) continue;
    const block = w.block || { x: Math.floor(w.x), y: Math.floor(w.y - 0.2), z: Math.floor(w.z) };
    out.splice(j, 2, { x: block.x + 0.5, y: block.y + 1, z: block.z + 0.5, block, type: land.type });
  }
  return side ? cutSideWalks(out) : out;
}

// an IT landing, a short walk that gets little closer to the next hop's landing, then that hop: IT onto the walk's
// end instead (11-20 precursor, every trip: the chain stopped at (568, 117, 564), then climbed 8 steps back onto
// (563, 121, 566) to IT on north)
const SIDE_WALK_MAX = 16;
const SIDE_MISS_NEAR = 1.5;
function sideMissed(w) {
  return (G.sideMisses || []).some((m) => m.lobby === (G.lobbyRead && G.lobbyRead.id) && Math.hypot(m.x - w.x, m.y - w.y, m.z - w.z) <= SIDE_MISS_NEAR);
}

// an IT onto a kept route's landing ended off it, on `node`: the route lands there from now on, or (a walk's end the
// replay made into a landing) goes back to walking there. says what it did, null when the route has no such landing
function missedLanding(route, target, node) {
  const feet = { x: target.x + 0.5, y: target.y + 1, z: target.z + 0.5 };
  const i = route.nodes.findIndex((n) => n.type === "IT" && n.block && n.block.x === target.x && n.block.y === target.y && n.block.z === target.z);
  if (i >= 0 && node.block) {
    route.nodes[i] = { x: node.x, y: node.y, z: node.z, block: node.block, type: "IT" };
    saveFor(route);
    return `lands on (${fmtB(node)}) from here on, not (${target.x}, ${target.y}, ${target.z})`;
  }
  if (!route.nodes.some((n) => n.type === "WALK" && d3(n, feet) <= SIDE_MISS_NEAR)) return null;
  G.sideMisses = (G.sideMisses || []).filter((m) => m.lobby === lobbyId()).concat({ ...feet, lobby: lobbyId() });
  return `walks to (${target.x}, ${target.y}, ${target.z}) from here on`;
}

// a trip that began on this route took longer than it's kept at
const SLOWER_BLEND = 0.5;
const SLOWER_BY = 1.15;
function slower(route, ms) {
  if (!G.routes.includes(route) || ms <= route.ms * SLOWER_BY) return false;
  route.ms = Math.round(route.ms * (1 - SLOWER_BLEND) + ms * SLOWER_BLEND);
  saveFor(route);
  return true;
}

function cutSideWalks(nodes) {
  const out = nodes.slice();
  for (let j = 1; j + 2 < out.length; j++) {
    if (out[j].type !== "IT" || jumps(out[j + 1])) continue;
    let k = j + 1;
    while (k + 1 < out.length && !jumps(out[k + 1])) k++;
    if (k + 1 >= out.length) break;
    const land = standOf(out[j]), w = out[k], next = standOf(out[k + 1]);
    const walked = pathLen([land, ...out.slice(j + 1, k + 1)]);
    if (sideMissed(w)) continue;
    if (walked > SIDE_WALK_MAX || d3(land, next) - d3(w, next) >= walked / 2) continue;
    const block = w.block || { x: Math.floor(w.x), y: Math.floor(w.y - 0.2), z: Math.floor(w.z) };
    out.splice(j, k - j + 1, { x: block.x + 0.5, y: block.y + 1, z: block.z + 0.5, block, type: "IT" });
  }
  return out;
}

function cutBacktracks(nodes, side = true) {
  let out = cutOvershoots(cutHopLoops(nodes), side);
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
  if (OWNER.forgotAt && Date.now() - ms < OWNER.forgotAt) return skip("routes were forgotten (/nucforget) during this trip");
  // side walks are cut on replay (find): a cut that turns out not to land is walked again
  nodes = cutBacktracks(cutLoops(cutRepeats(nodes)), false);
  if (nodes.length < 2 || d3(nodes[0], nodes[nodes.length - 1]) < MIN_LENGTH) return skip(`${nodes.length} node(s) left after cutting loops, under ${MIN_LENGTH} from start to end`);
  const lobby = lobbyId();
  if (!lobby) return skip("no lobby id yet");
  const mode = modeNow();
  // blatant turned on part way through a trip that used instant transmission
  if (mode === "blatant" && nodes.some((n) => n.type === "IT")) return skip("an instant transmission trip isn't kept for blatant mode");
  const route = { goal: { x: goal.x, y: goal.y, z: goal.z }, nodes: nodes.map((n) => ({ x: n.x, y: n.y, z: n.z, block: n.block || { x: Math.floor(n.x), y: Math.floor(n.y), z: Math.floor(n.z) }, type: n.type })), lobby, mode, ms, uses: 0, keptAt: Date.now(), owner: OWNER };
  const pool = G.routes.filter((r) => modeOf(r) === mode && d3(r.goal, goal) <= SAME_GOAL && d3(r.nodes[0], route.nodes[0]) <= JOIN_RANGE);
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
  for (const dropped of trimMode(mode)) if (dropped.owner !== OWNER) saveFor(dropped);
  save();
  return route;
}

// the cheapest kept route to this goal that passes within JOIN_RANGE of `from` (o.far: FAR_JOIN), cut to start at
// that node; { route, nodes, at, gap, cost } or null. a gap over JOIN_RANGE needs a way onto nodes[0] planned first.
// landable(n) checks a warp node's landing in the live world (true when it can't tell)
// slack: how far the kept route's goal may be from this one (bal's stand moves); the nearest goal wins
// o.bad(r, i): not from that node now
// o.skip: routes not to join from far off (getting onto them failed this trip)
function find(goal, from, landable, log, slack, o) {
  const opt = o || {};
  const reach = opt.far ? FAR_JOIN : JOIN_RANGE;
  const fromGoal = d3(from, goal);
  let best = null;
  const picks = [];
  for (const r of G.routes) {
    if (!live(r)) continue;
    const off = d3(r.goal, goal);
    if (off > Math.max(SAME_GOAL, slack || 0)) continue;
    // one that stalls doesn't go first for ending a bit nearer
    const rank = off + (stallsAt(r) ? STALL_OFF : 0);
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
      if (opt.bad && opt.bad(r, i)) continue;
      const c = cost(r, i, d);
      const better = !pick || (near && !pick.near) || (near === pick.near && (near ? d < pick.d : c < pick.cost));
      if (better) pick = { route: r, at: i, d, off: rank, cost: c, near };
    }
    // across routes: nearest goal, then the cheapest (time, warps priced up, getting onto it)
    if (pick) picks.push(pick);
    if (pick && (!best || rank < best.off - 1 || (Math.abs(rank - best.off) <= 1 && (pick.cost < best.cost || (pick.cost === best.cost && pick.d < best.d))))) best = pick;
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
  // a landing a block or two off one that's gone (divan's wall regenerates and gets mined out): moved there, the
  // route kept; o.nearLandable(n) -> the node moved onto standable floor nearby, or null
  for (let i = 0; i < nodes.length && o && o.nearLandable; i++) {
    const n = nodes[i];
    if (!jumps(n) || landable(n)) continue;
    const moved = o.nearLandable(n);
    if (!moved) break;
    if (log) log("PLAN", `kept route's landing at (${fmtB(n)}) ${moved.was} isn't floor any more: landing on (${fmtB(moved.block)}) beside it instead`);
    nodes[i] = moved.node;
  }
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

// the cheapest kept route to this goal joined within JOIN_RANGE of `from`, its cost in seconds, or null; nothing counted
// as a use (a route studied in the background is weighed against it)
function bestCost(goal, from, slack) {
  let best = null;
  const here = lobbyId();
  for (const r of G.routes) {
    if (r.lobby !== here || !live(r) || d3(r.goal, goal) > Math.max(SAME_GOAL, slack || 0)) continue;
    for (let i = 0; i < r.nodes.length - 1; i++) {
      if (d3(r.nodes[i], from) > JOIN_RANGE) continue;
      const c = cost(r, i, 0);
      if (best === null || c < best) best = c;
    }
  }
  return best;
}

function forget(route) {
  const i = G.routes.indexOf(route);
  if (i < 0) return;
  G.routes.splice(i, 1);
  saveFor(route);
}

// /nucforget: every route this module kept; a trip already under way isn't kept either
function forgetMine() {
  const mine = G.routes.filter((r) => r.owner === OWNER);
  G.routes = G.routes.filter((r) => r.owner !== OWNER);
  const exits = LOBBY.exits || [];
  for (let i = exits.length - 1; i >= 0; i--) if (mine.some((r) => d3(r.goal, exits[i].goal) <= EXIT_SAME_GOAL)) exits.splice(i, 1);
  OWNER.forgotAt = Date.now();
  save();
  return mine.length;
}

function clearLobby() {
  G.lobbyRead = null;
  G.routes.length = 0;
  G.owners.forEach((o) => o.save());
}

const poolSize = (route) => G.routes.filter((r) => r.lobby === route.lobby && modeOf(r) === modeOf(route) && d3(r.goal, route.goal) <= SAME_GOAL && d3(r.nodes[0], route.nodes[0]) <= JOIN_RANGE).length;

// a kept route for this goal with a node within reach of `from` (no pick, no logging): blatant travel replays its
// memorized warps rather than handing the trip to polinex's own planner
// only this lobby's: the pool keeps other lobbies' routes across reloads
function near(goal, from, slack) {
  const here = lobbyId();
  return G.routes.some((r) => r.lobby === here && live(r) && d3(r.goal, goal) <= Math.max(SAME_GOAL, slack || 0) && r.nodes.slice(0, -1).some((n) => d3(n, from) <= FAR_JOIN));
}

module.exports = { forgetMine, STALLS, stalled, unstalled, missedLanding, slower, near, bestCost, POOL_MAX, poolSize, cutBacktracks, cutRepeats, record, find, forget, clearLobby, length, cost, count: () => G.routes.length, skipped: () => G.skipped, setWarpCost: (s) => { warpCost = s; }, JOIN_RANGE, WARP_COST_S };
