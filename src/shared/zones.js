// shared nuc run travel zones (identical copy in each nuc run module that travels; edit every copy together).
// one list of places a trip keeps out of, checked against every planned route before anything moves:
// noWalk (the goblin queen's crystal), noLand (no warp lands there), noCast (no teleport is cast from there),
// noVia (a dead end a route turned back in: legs part way don't go through it)

const AVOID_AREA = /goblin queen'?s den/i;
const QUEEN = /queen/i;
// guards kicked us 22 out from the queen point with no stench (11-01), 30 leaves room
const AVOID_RADIUS = 30;
const TEMPLE_PASS_INSET = 20;
// and this far up or down from the queen point (user 11-03: warps 25-45 under the den kept every route out)
const AVOID_DY = 30;
// the den's floor stays no-landing on trips off its roof and past it (goblin's own trip in has the stench, user): a
// user's 11-22 m82S landings in it were 16.7-18.6 out at y 115-124 (queen 118), the roof claim spots at y 134-135
const DEN_FLOOR_RADIUS = 25;
const DEN_FLOOR_DY = 12;
// spots where the sidebar said we walked into the den while the scanner had no queen point yet
const LEARNED_RADIUS = 15;
const TEMPLE = /jungle temple/i;
// the scanner's far z edge (green/orange's side) overshoots the server's: warps land on green and orange 6-8 inside it.
// 8 puts the edge on green's own z (user 11-27: m20AE green z 442, scanner edge 450)
const TEMPLE_FAR_Z_INSET = 8;
// "You cannot use this item here!": no casting within this of where it was refused, no landing this near its target
const REFUSED_CAST_RADIUS = 8;
const REFUSED_LAND_RADIUS = 3;
// where a route turned back on us: this far around it, within DEAD_END_Y up or down (caves stack)
const DEAD_END_RADIUS = 10;
const DEAD_END_Y = 8;
// a walk that fell off or stalled here: kept out of once it has gone wrong SNAG_HITS times in the lobby (11-11 m76BG:
// one goblin kept route fell at (520, 120, 580) 31 times, re-kept each time), at once by the nucleus (user 11-12)
const SNAG_RADIUS = 2.5;
const SNAG_DY = 3;
const SNAG_HITS = 2;
const NUCLEUS = { x: 513.5, z: 526.5 };
const SNAG_NUCLEUS_RANGE = 40;

// memory every area's copy of the shared files sees (the bundle loads them once per area), kept for the script's life
const LOBBY = globalThis.__nucLobby || (globalThis.__nucLobby = {});
// shared by every module's copy in the bundle (one script context); cleared on a lobby change
const G = LOBBY.zones || (LOBBY.zones = { den: [], refused: [], dead: [], snags: [], boundsSeen: {} });
G.refusedFirst = G.refusedFirst || [];
G.snags = G.snags || [];

function clearLobby() {
  G.refused.length = 0;
  G.refusedFirst.length = 0;
  G.den.length = 0;
  G.dead.length = 0;
  G.snags.length = 0;
  G.boundsSeen = {};
}

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function contains(zn, p) {
  if (zn.kind === "cyl") return flat(p, zn) <= zn.r && (zn.y === undefined || Math.abs(p.y - zn.y) <= zn.dy);
  if (p.x < zn.x0 || p.x > zn.x1 || p.z < zn.z0 || p.z > zn.z1) return false;
  return zn.y0 === undefined || (p.y >= zn.y0 && p.y <= zn.y1);
}

// flat distance from p to the zone's edge, 0 inside
// how far a cylinder with a height limit is above or below p, 0 within it
const band = (zn, p) => (zn.y === undefined ? 0 : Math.max(0, Math.abs(p.y - zn.y) - zn.dy));

function distance(zn, p) {
  if (zn.kind === "cyl") return Math.hypot(Math.max(0, flat(p, zn) - zn.r), band(zn, p));
  const dx = Math.max(zn.x0 - p.x, 0, p.x - zn.x1), dz = Math.max(zn.z0 - p.z, 0, p.z - zn.z1);
  return Math.hypot(dx, dz);
}

// how far along a -> b (0..1) the line first enters the zone, or null if it never does
function entry(a, b, zn) {
  if (zn.kind === "cyl") {
    // a line wholly above or below its height limit never enters it
    if (zn.y !== undefined && ((a.y > zn.y + zn.dy && b.y > zn.y + zn.dy) || (a.y < zn.y - zn.dy && b.y < zn.y - zn.dy))) return null;
    const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
    if (flat(a, zn) <= zn.r && band(zn, a) === 0) return 0;
    if (len2 < 1e-9) return null;
    const k = Math.max(0, Math.min(1, ((zn.x - a.x) * dx + (zn.z - a.z) * dz) / len2));
    if (Math.hypot(a.x + dx * k - zn.x, a.z + dz * k - zn.z) > zn.r) return null;
    // first crossing of the circle along the line
    const fx = a.x - zn.x, fz = a.z - zn.z;
    const qa = len2, qb = 2 * (fx * dx + fz * dz), qc = fx * fx + fz * fz - zn.r * zn.r;
    const disc = Math.max(0, qb * qb - 4 * qa * qc);
    return Math.max(0, Math.min(1, (-qb - Math.sqrt(disc)) / (2 * qa)));
  }
  let lo = 0, hi = 1;
  const axes = [[a.x, b.x - a.x, zn.x0, zn.x1], [a.z, b.z - a.z, zn.z0, zn.z1]];
  if (zn.y0 !== undefined) axes.push([a.y, b.y - a.y, zn.y0, zn.y1]);
  for (const [p0, d, min, max] of axes) {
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

const queenPoints = () => Array.from(skyblock.chStructures() || []).filter((st) => QUEEN.test(st.name || ""));

function sidebarArea() {
  const side = Array.from(skyblock.scoreboard() || []).find((l) => /⏣|ф/.test(l));
  return (side || skyblock.area() || "").trim();
}

// the temple's native no-bomb box from the structure scanner, logged once per lobby next to the fitted fallback
function templeBoxes(log, fallback) {
  const out = [];
  for (const st of Array.from(skyblock.chStructures() || [])) {
    if (!TEMPLE.test(st.name || "") || !st.bounds) continue;
    const b = Array.from(st.bounds);
    const zn = { kind: "box", name: "the Jungle Temple's bomb zone", noLand: true, noCast: true, x0: b[0], y0: b[1], z0: b[2], x1: b[3], y1: b[4], z1: b[5] - TEMPLE_FAR_Z_INSET };
    const key = b.map((v) => Math.round(v)).join(",");
    if (log && !G.boundsSeen[key]) {
      G.boundsSeen[key] = true;
      log("ZONE", `${st.name} at (${st.x}, ${st.y}, ${st.z}): bomb zone x ${b[0]}..${b[3]} y ${b[1]}..${b[4]} z ${b[2]}..${b[5]} (${b[3] - b[0]}x${b[4] - b[1]}x${b[5] - b[2]}, warps allowed past z ${zn.z1})${fallback ? `, fitted box was x ${fallback.x0}..${fallback.x1} z ${fallback.z0}..${fallback.z1}` : ""}`);
    }
    out.push(zn);
  }
  if (!out.length && fallback) out.push({ kind: "box", name: fallback.name || "the no-warp range", noLand: true, noCast: true, x0: fallback.x0, x1: fallback.x1, z0: fallback.z0, z1: fallback.z1 });
  return out;
}

// the Goblin Queen's den centres (scanner or learned from the sidebar), kept even on goblin's own trips into it
function dens() {
  return G.den.map((d) => ({ x: d.x, z: d.z, r: LEARNED_RADIUS })).concat(queenPoints().map((st) => ({ x: st.x, z: st.z, r: AVOID_RADIUS })));
}

// every zone that applies to a trip to `goal`. the den is dropped for goblin's own trip (allowQueenDen) and when the
// goal is inside it; a no-warp box stays even with the goal inside (warps stop at its edge, then walk)
function forTrip(goal, opts) {
  const o = opts || {};
  const out = [];
  if (!o.allowQueenDen) {
    const den = G.den.map((d) => ({ kind: "cyl", name: "the Goblin Queen's Den", noWalk: true, noLand: true, x: d.x, z: d.z, r: LEARNED_RADIUS }));
    for (const st of queenPoints()) den.push({ kind: "cyl", name: "the Goblin Queen's crystal", noWalk: true, noLand: true, x: st.x, z: st.z, r: AVOID_RADIUS, ...(Number.isFinite(st.y) ? { y: st.y, dy: AVOID_DY } : {}) });
    for (const zn of den) if (!contains(zn, goal)) out.push(zn);
  }
  for (const st of o.denTrip ? [] : queenPoints()) {
    if (!Number.isFinite(st.y)) continue;
    const floor = { kind: "cyl", name: "the Goblin Queen's den floor", noLand: true, x: st.x, z: st.z, r: DEN_FLOOR_RADIUS, y: st.y, dy: DEN_FLOOR_DY };
    if (!contains(floor, goal)) out.push(floor);
  }
  // a trip past the temple keeps to its box shrunk by TEMPLE_PASS_INSET: the scanner's box is far bigger than the
  // temple (11-20 m40AR: divan's way in from the west lands 7-16 inside its edge, every route refused, the run ended).
  // a teleport the server refuses there is learned like any other
  for (const zn of templeBoxes(o.log, o.templeFallback)) {
    if (contains(zn, goal)) out.push(zn);
    else out.push({ ...zn, name: "the Jungle Temple", noWalk: true, x0: zn.x0 + TEMPLE_PASS_INSET, x1: zn.x1 - TEMPLE_PASS_INSET, z0: zn.z0 + TEMPLE_PASS_INSET, z1: zn.z1 - TEMPLE_PASS_INSET });
  }
  for (const r of G.refused) {
    if (r.at) out.push({ kind: "cyl", name: "a refused teleport spot", noCast: true, x: r.at.x, z: r.at.z, r: REFUSED_CAST_RADIUS });
    if (r.landing) out.push({ kind: "cyl", name: "a refused landing", noLand: true, x: r.landing.x + 0.5, z: r.landing.z + 0.5, r: REFUSED_LAND_RADIUS });
  }
  for (const d of G.dead) out.push({ kind: "cyl", name: "a dead end", noVia: true, x: d.x, y: d.y, z: d.z, r: DEAD_END_RADIUS, dy: DEAD_END_Y });
  // a stall away from the nucleus costs a kept route seconds, not the trip: kept routes walk through it
  for (const k of G.snags) if (k.on) out.push({ kind: "cyl", name: `a spot walks ${k.why}`, noWalk: true, snag: true, stall: /stall/.test(k.why) && flat(k, NUCLEUS) > SNAG_NUCLEUS_RANGE, x: k.x, y: k.y, z: k.z, r: SNAG_RADIUS, dy: SNAG_DY });
  return out;
}

const blocking = (zs, p, flag) => zs.find((zn) => zn[flag] && contains(zn, p)) || null;

// a warp past one cast's reach goes in hops along about its line (11-22 m82S: 123 out onto (416, 115, 441), the 4th
// hop landed in jungle's bomb zone at (442, 117, 450) and the route was dropped there every trip)
const ONE_CAST_REACH = 61;
const HOP_LINE_STEP = 2;
function hopsThrough(zs, a, b) {
  const reach = (typeof etherwarp !== "undefined" && typeof etherwarp.range === "function" && etherwarp.range()) || ONE_CAST_REACH;
  const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  if (d <= reach) return null;
  for (let s = HOP_LINE_STEP; s < d - HOP_LINE_STEP; s += HOP_LINE_STEP) {
    const k = s / d;
    const zn = blocking(zs, { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k }, "noCast");
    if (zn) return zn;
  }
  return null;
}

// first problem with a planned route from `from`, or null when it can be run as is. walking out of a noWalk zone
// we're already in is fine; a warp may not be cast from or land in one of its zones
// partWay: a leg part way, which also keeps out of dead ends
function vet(nodes, zs, from, partWay) {
  const inside = new Set(zs.filter((zn) => (zn.noWalk || zn.noVia) && contains(zn, from)));
  let prev = from;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.type === "ETHERWARP" || n.type === "IT") {
      const what = n.type === "IT" ? "teleport" : "warp";
      const c = blocking(zs, prev, "noCast");
      if (c) return { i, zone: c, why: `${what} ${i} would be cast from inside ${c.name}` };
      // a warp may land on a snag (the way back up after a fall lands on the edge it fell from), only not walk on through it
      const l = blocking(zs, n, "noLand") || blocking(zs.filter((zn) => !zn.snag), n, "noWalk");
      if (l) return { i, zone: l, why: `${what} ${i} would land inside ${l.name}` };
      const hop = n.type === "ETHERWARP" ? hopsThrough(zs, prev, n) : null;
      if (hop) return { i, zone: hop, why: `warp ${i} is past one cast and its line crosses ${hop.name}, a hop of it would land inside` };
      inside.clear();
      for (const zn of zs) if (zn.snag && contains(zn, n)) inside.add(zn);
    } else {
      for (const zn of zs) {
        if (!zn.noWalk && !(partWay && zn.noVia)) continue;
        if (inside.has(zn)) {
          if (!contains(zn, n)) inside.delete(zn);
          continue;
        }
        if (contains(zn, n) || (zn.noWalk && entry(prev, n, zn) !== null)) return { i, zone: zn, why: `node ${i} walks into ${zn.name}` };
      }
    }
    prev = n;
  }
  return null;
}

// a refusal keeps its landing out for the lobby, casting near `at` only from a second one there (true then). 11-22
// a user, m82S: one refusal at (377, 125, 555) left no cast within 8 and every walk out ran 500+ round: 40s stood
function learnRefusal(at, landing) {
  const again = !!at && G.refusedFirst.some((f) => flat(f, at) <= REFUSED_CAST_RADIUS);
  if (at) G.refusedFirst.push({ x: at.x, z: at.z });
  G.refused.push({ at: at && again ? { x: at.x, z: at.z } : null, landing: landing ? { x: landing.x, z: landing.z } : null });
  return again;
}

// the sidebar only matters while the scanner has no queen point: with one, the crystal radius alone keeps us out.
// true when this spot got remembered (and the trip should replan)
function learnDen(p, goal) {
  if (!AVOID_AREA.test(sidebarArea()) || queenPoints().length) return false;
  if (flat(goal, p) <= AVOID_RADIUS) return false;
  if (G.den.some((d) => flat(d, p) <= LEARNED_RADIUS)) return false;
  G.den.push({ x: p.x, z: p.z });
  return true;
}

// a route turned back on us here: legs part way keep out of it for the lobby. false if one already covers it
function learnDeadEnd(p) {
  if (G.dead.some((d) => flat(d, p) <= DEAD_END_RADIUS / 2 && Math.abs(d.y - p.y) <= DEAD_END_Y)) return false;
  G.dead.push({ x: p.x, y: p.y, z: p.z });
  return true;
}

const nearSnag = (k, p) => flat(k, p) <= SNAG_RADIUS && Math.abs(k.y - p.y) <= SNAG_DY;

// a walk went wrong at p (why: "fell off at", "stalled at"). { hits, on, fresh } where fresh means it was just
// switched on and the trip should replan; stalls by the nucleus are kept out of from the first one
function learnSnag(p, why) {
  let k = G.snags.find((q) => nearSnag(q, p));
  if (!k) G.snags.push((k = { x: p.x, y: p.y, z: p.z, hits: 0, on: false, why }));
  k.hits++;
  const was = k.on;
  // a loop already went round 3 times: once is proof enough
  k.on = k.hits >= SNAG_HITS || /loop/.test(why) || (/stall/.test(why) && flat(p, NUCLEUS) <= SNAG_NUCLEUS_RANGE);
  if (k.on && !was) k.why = why;
  return { hits: k.hits, on: k.on, fresh: k.on && !was };
}

// a walk from `from` just finished through these spots: whatever was in the way is gone (a tunnel mined out since).
// one that started inside a spot proves nothing, it only walked out (the warp back up after a fall lands there)
function passSnags(nodes, from) {
  let cleared = 0;
  for (let i = G.snags.length - 1; i >= 0; i--) {
    const k = G.snags[i];
    if (nearSnag(k, from)) continue;
    const zn = { kind: "cyl", x: k.x, y: k.y, z: k.z, r: SNAG_RADIUS, dy: SNAG_DY };
    if (!nodes.some((n, j) => entry(j ? nodes[j - 1] : from, n, zn) !== null)) continue;
    if (k.on) cleared++;
    G.snags.splice(i, 1);
  }
  return cleared;
}

module.exports = { dens, learnSnag, passSnags, learnDeadEnd, forTrip, vet, contains, distance, entry, blocking, learnRefusal, learnDen, sidebarArea, clearLobby };
