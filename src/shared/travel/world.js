const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const isAir = (id) => id === "minecraft:air" || id === "minecraft:cave_air";
const isFloor = (id) => id !== "" && !/air|lava|water|fire/.test(id);

function unloaded(b) {
  const x = Math.floor(b.x), y = Math.floor(b.y), z = Math.floor(b.z);
  return world.blockState({ x, y, z }) === null || /void_air/.test(world.blockAt(x, y, z));
}

function openLine(fromFeet, toFeet) {
  const a = { x: fromFeet.x, y: fromFeet.y + 0.6, z: fromFeet.z }, b = { x: toFeet.x, y: toFeet.y + 0.6, z: toFeet.z };
  const steps = Math.ceil(d3(a, b) / 0.5);
  let last = null;
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    const x = Math.floor(a.x + (b.x - a.x) * k), y = Math.floor(a.y + (b.y - a.y) * k), z = Math.floor(a.z + (b.z - a.z) * k);
    const key = `${x},${y},${z}`;
    if (key === last) continue;
    last = key;
    for (const c of [{ x, y, z }, { x, y: y + 1, z }]) if (unloaded(c) || world.isSolid(c)) return false;
  }
  return true;
}

// an open line with ground under it the whole way: a teleport along it can't drop into a hole
function openHop(fromFeet, toFeet) {
  if (!openLine(fromFeet, toFeet)) return false;
  const steps = Math.max(1, Math.ceil(d3(fromFeet, toFeet) / IT_OPEN_STEP));
  for (let i = 1; i < steps; i++) {
    const k = i / steps;
    const x = Math.floor(fromFeet.x + (toFeet.x - fromFeet.x) * k), z = Math.floor(fromFeet.z + (toFeet.z - fromFeet.z) * k);
    const y = Math.floor(fromFeet.y + (toFeet.y - fromFeet.y) * k);
    let ground = false;
    for (let dy = 1; dy <= IT_OPEN_FLOOR && !ground; dy++) ground = world.isSolid({ x, y: y - dy, z });
    if (!ground) return false;
  }
  return true;
}

const blocked = (c) => unloaded(c) || world.isSolid(c);

function tunnelLanding(p, yaw, pitch, range) {
  const ry = (yaw * Math.PI) / 180, rp = (pitch * Math.PI) / 180;
  const d = { x: -Math.sin(ry) * Math.cos(rp), y: -Math.sin(rp), z: Math.cos(ry) * Math.cos(rp) };
  const eye = { x: p.x, y: p.y + IT_EYE, z: p.z };
  for (let k = 1; k <= range; k++) {
    const x = Math.floor(eye.x + d.x * k), y = Math.floor(eye.y + d.y * k), z = Math.floor(eye.z + d.z * k);
    if (blocked({ x, y, z }) || blocked({ x, y: y + 1, z })) return null;
  }
  return { x: eye.x + d.x * range, y: eye.y + d.y * range - IT_EYE, z: eye.z + d.z * range };
}

function floorTopUnder(f) {
  const x = Math.floor(f.x), z = Math.floor(f.z);
  for (let y = Math.floor(f.y + TUNNEL_SINK); y >= Math.floor(f.y - TUNNEL_FALL) - 1; y--) if (blocked({ x, y, z })) return blocked({ x, y: y + 1, z }) ? null : y + 1;
  return null;
}

function along(nodes, q) {
  let best = null, walked = 0;
  for (let k = 1; k < nodes.length; k++) {
    const a = nodes[k - 1], b = nodes[k];
    const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz, len = d3(a, b);
    const s = len2 > 0 ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / len2)) : 1;
    const at = { x: a.x + dx * s, y: a.y + (b.y - a.y) * s, z: a.z + dz * s };
    const off = flat(q, at);
    if (!best || off < best.off) best = { off, y: at.y, dist: walked + len * s };
    walked += len;
  }
  return best;
}

function tunnelOntoWalk(p, yaw, pitch, range, nodes) {
  const land = range > 0 && nodes.length > 1 ? tunnelLanding(p, yaw, pitch, range) : null;
  if (!land) return null;
  const floor = floorTopUnder(land);
  if (floor === null || land.y - floor < -TUNNEL_SINK || land.y - floor > TUNNEL_FALL) return null;
  const here = along(nodes, p), there = along(nodes, land);
  if (there.off > TUNNEL_OFF_WALK || Math.abs(floor - there.y) > TUNNEL_DY || there.dist - here.dist < TUNNEL_MIN_GAIN) return null;
  return land;
}

function heldTunnelOntoWalk(nodes) {
  const it = player.itemInfo(player.heldItemSlot());
  if (!it || player.sneaking() || !IT_ITEM.test(`${it.id || ""} ${util.stripColor(it.name || "")}`)) return null;
  return tunnelOntoWalk(player.pos(), player.yaw(), player.pitch(), transmission.range(), nodes);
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

// the block a node stands on (planner nodes carry the feet point; block may be the feet block or the floor)
function supportOf(n) {
  const b = n.block || { x: Math.floor(n.x), y: Math.floor(n.y), z: Math.floor(n.z) };
  if (!world.isSolid(b) && world.isSolid({ x: b.x, y: b.y - 1, z: b.z })) return { x: b.x, y: b.y - 1, z: b.z };
  return { x: b.x, y: b.y, z: b.z };
}

// a kept warp landing that's loaded must still be floor with room above; unloaded ones are checked when reached
function landable(n) {
  const s = supportOf(n);
  if (unloaded(s)) return true;
  return world.isSolid(s) && !world.isSolid({ x: s.x, y: s.y + 1, z: s.z }) && !world.isSolid({ x: s.x, y: s.y + 2, z: s.z });
}

// a kept warp landing that isn't floor any more, moved onto the nearest floor within LANDING_MOVE_R (same height
// or a block either way): { node, block, was } or null
const LANDING_MOVE_R = 2;
function nearLandable(n) {
  const s = supportOf(n);
  let best = null;
  for (let dx = -LANDING_MOVE_R; dx <= LANDING_MOVE_R; dx++) for (let dz = -LANDING_MOVE_R; dz <= LANDING_MOVE_R; dz++) for (let dy = -1; dy <= 1; dy++) {
    const b = { x: s.x + dx, y: s.y + dy, z: s.z + dz };
    if ((!dx && !dz && !dy) || unloaded(b) || !landable({ block: b, x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 })) continue;
    const d = Math.hypot(dx, dz) + Math.abs(dy) * 0.5;
    if (!best || d < best.d) best = { d, b };
  }
  if (!best) return null;
  const b = best.b;
  return { block: b, was: world.blockAt(s.x, s.y, s.z), node: { ...n, x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5, block: b } };
}

// the first floor with room above at or below p, null when there's none within FLOOR_UNDER_MAX
const FLOOR_UNDER_MAX = 6;
function floorUnder(p) {
  const x = Math.floor(p.x), z = Math.floor(p.z), top = Math.floor(p.y - 0.2);
  for (let y = top; y >= top - FLOOR_UNDER_MAX; y--) {
    const c = { x, y, z };
    if (unloaded(c)) return null;
    if (world.isSolid(c) && !world.isSolid({ x, y: y + 1, z }) && !world.isSolid({ x, y: y + 2, z })) return c;
  }
  return null;
}

// an IT landing as kept: its block if that's floor, else the floor under where it stood (11-20 precursor: the goal
// guessed before his area loaded, (661, 109, 782), kept for a landing at y 111; every replay forgot it mid-trip)
function keptItNode(p, n) {
  if (n.block && landable(n)) return n;
  const f = floorUnder(p);
  return f ? { x: p.x, y: f.y + 1, z: p.z, block: f, type: "IT" } : null;
}

// distance from p to the polyline through nodes
function offRoute(nodes, p) {
  let best = nodes.length ? flat(nodes[0], p) : Infinity;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len2 = dx * dx + dy * dy + dz * dz;
    const k = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(a.x + dx * k - p.x, a.z + dz * k - p.z));
  }
  return best;
}

const REJOIN_OFF = 0.4;
const REJOIN_AHEAD = 2;
const REJOIN_LEFT = 4;

function offRoute3(nodes, p) {
  let best = nodes.length ? d3(nodes[0], p) : Infinity;
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len2 = dx * dx + dy * dy + dz * dz;
    const k = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len2)) : 0;
    best = Math.min(best, Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y, a.z + dz * k - p.z));
  }
  return best;
}

// a walk in flat blocks at WALK_BPS, weighted for terrain. 11-03 logs (2.6k one-second samples, both players):
// walking without instant transmission goes ~5.5 b/s whatever the climb (sprint-jumping stairs keeps pace), so a
// stretch where it's held back (a climb or drop near, see climbAhead) costs WALK_BPS / 5.5 per block; drops past 3
// slow it to ~3.9 b/s; a jump node is a guess (nodes weren't logged)
const CLIMB_SLOWDOWN = WALK_BPS / 5.5;
const DROP_FREE = 3;
const DROP_W = 0.3;
const JUMP_W = 1;
function walkCosts(nodes) {
  const out = [0];
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1], b = nodes[i];
    const held = nodes.some((n) => flat(n, a) <= CLIMB_AHEAD && Math.abs(n.y - a.y) > CLIMB_DY);
    const drop = a.y - b.y;
    out.push(out[i - 1] + flat(a, b) * (held ? CLIMB_SLOWDOWN : 1) + (drop > DROP_FREE ? (drop - DROP_FREE) * DROP_W : 0) + (b.type === "JUMP" ? JUMP_W : 0));
  }
  return out;
}
const walkCost = (nodes) => walkCosts(nodes)[nodes.length - 1] || 0;

const IT_PACE = LOBBY.itPace || (LOBBY.itPace = { ratio: 1, runs: 0 });
const IT_BLIND_PACE = LOBBY.itBlindPace || (LOBBY.itBlindPace = { ratio: 1, runs: 0 });
// seconds an IT hop of d blocks really takes, fitted on 2124 casts 11-16..18 (13 blocks 0.55s, 26 0.81s, 43 1.23s)
const itGuess = (d) => 0.26 + 0.022 * d;
// a whole chain by its full length (teleport legs too: routemem.length counts only walking) at the hop rate, times a
// chain pace: 11-18 21:27 bal's chain (25 teleports, 56 walk steps) closed 217 blocks in 7.3s, ~30 b/s, while our
// stitched hops did ~48 b/s, so it starts at 1.6 and is learned from chains that finish
const CHAIN_PACE = LOBBY.chainPace || (LOBBY.chainPace = { ratio: 1.8, runs: 0 });
if (CHAIN_PACE.ratio < 1.4) CHAIN_PACE.ratio = 1.8;
const pathLength = (nodes) => nodes.reduce((sum, n, i) => sum + (i ? d3(nodes[i - 1], n) : 0), 0);
const chainBase = (from, nodes) => itGuess(pathLength([from, ...nodes]));
const chainEst = (from, nodes) => chainBase(from, nodes) * CHAIN_PACE.ratio;
// polinex replans a chain at travelTo (361ms at 21:29) and mid-fall: a chain gets this long before it counts as stalled
const IT_CHAIN_STALL_MS = 2500;
// a chain is ended where its plan turns into a long run of walk steps, the cramped part (user 11-18: bal's chain was
// good through the open tunnel, then crawled and fell 10 at (348, 96, 682) on all 3 tries): the trip plans on from there
const CHAIN_CRAMP_WALKS = 8;
const CHAIN_CRAMP_NEAR = 4;
// or once it has closed under this many blocks over the last CHAIN_SLOW_MS, wherever it is
const CHAIN_SLOW_BPS = 6;
const CHAIN_SLOW_MS = 1500;
// a walk run this close to where the chain starts isn't the cramped part ahead (22:28 goblin's den handed off at once)
const CHAIN_CRAMP_SKIP = 10;
// chains that finished ran 1.7-2.1x the hop rate; hand-offs taught it 0.5 (22:28: chains then looked half price and
// were taken all over the run). it never goes under this, and a hand-off teaches it only by the part it covered
const CHAIN_PACE_MIN = 1.4;
const CHAIN_LEARN_MIN = 0.3;
// polinex's walker takes WALK, JUMP and ETHERWARP only: anything else (an IT node) goes as a walk to it (22:30 jungle's
// near-miss walk began on an IT node, "No enum constant", and the kept route was dropped and forgotten)
const WALKER_TYPES = new Set(["WALK", "JUMP", "ETHERWARP"]);
const walkNodes = (nodes) => nodes.map((n) => (WALKER_TYPES.has(n.type) && n.block ? n : { ...n, type: WALKER_TYPES.has(n.type) ? n.type : "WALK", block: n.block || { x: Math.floor(n.x), y: Math.floor(n.y - 0.2), z: Math.floor(n.z) } }));

function itEstimate(nodes) {
  let s = 0;
  for (let i = 1; i < nodes.length; i++) s += nodes[i].type === "IT" ? IT_HOP_S : d3(nodes[i - 1], nodes[i]) / IT_WALK_BPS;
  return s;
}

function estimate(nodes) {
  let s = 0, run = [nodes[0]];
  const close = () => {
    if (run.length > 1) s += walkCost(run) / WALK_BPS;
  };
  for (let i = 1; i < nodes.length; i++) {
    if (nodes[i].type === "ETHERWARP" || nodes[i].type === "IT") {
      close();
      s += nodes[i].type === "IT" ? IT_HOP_S * IT_PACE.ratio : ETHER_S;
      run = [nodes[i]];
    } else run.push(nodes[i]);
  }
  close();
  return s;
}

