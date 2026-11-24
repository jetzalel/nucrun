// dry run of the jungle's grappling hook hops (jungle_temple/grapple.js) on a straight 80 block walk over flat ground.
// the game side runs the module's own physics: the hook settles where its hookFlight says, the reel sends its pullFor
// pull as a motion packet, and the player flies its fly() path. modes:
// hop: a hop lands along the walk; refused: the server refuses the hook (no hop near there again this lobby);
// nopull: reels with no pull, two in a row turn hops off for the lobby;
// nohook: no grappling hook in the hotbar; slowsearch: search costs enough ticks to move past its start;
// safetolerance: extreme but safe pull variants may miss the route without vetoing the central hop;
// sparsewalk: the same straight walk with its nodes 20 apart (a kept route's), so a landing on the line sits far from
// any node: judged by the line, since travel walks on from the stretch it lands on (11-12);
// aimed: the trip gives a target to shoot at, so the hop is aimed there and cast without stopping the walk;
// refusedkept: a refusal with a target to measure from is kept in the store, and a fresh module keeps out of it;
// aimedfar: the target is 70 out at the start, past the old 45 limit: the first aimed hop goes from the start;
// aimedgate: the walk leaves the straight line at z 20 and runs 8 to the side (through a gate) to the target, so a hop
// that lands on the straight line is off the walk and has to be refused, one along the walk kept;
// flat: no pits, so no hop crosses a gap and none is cast (user 11-12: only big gaps);
// within: hops only where the module says (the temple): the walk is outside it until z 40;
// cliff: see LEDGE below; we stand still on the ledge, the first hop has to look steeply down onto the island;
// kepthop: see the end, a landed hop is kept and cast again by a fresh module from the same spot;
// caught: the game's hook stops on leaves the module reads as open: let go, keep them solid, and plan past them after;
// highnodes: the walk's nodes sit 0.9 over the floor, so a search planned from a point predicted along the walk takes
// its height from the floor under that point, not from the nodes (11-12: a plan from the nodes' height lands 12 off).
// inflight / inflightaimed: the hook flies tick by tick instead of appearing where it settles, and a reel pulls toward
// where the server's hook is, LEAD ticks (default 1.5) on from what the client sees (user 11-18: a flying hook pulls
// too); inflightlate: the same with early reels off, to compare against

// usage: node grapple_dry.js <jungle_temple/grapple.js> <mode>
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const mode = process.argv[3] || "hop";
let now = 1e6;
Date.now = () => {
  if (mode === "slowsearch") now += 5;
  return now;
};
const FLOOR = 60;
const P = { x: 0.5, y: FLOOR + (["cliff", "cliffwater"].includes(process.argv[3]) ? 20 : 0), z: 0.5 };
const logs = [];
const handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
const emit = (e, ...a) => (handlers[e] || []).forEach((h) => h(...a));
global.util = { stripColor: (s) => String(s || "").replace(/§./g, "") };
global.packet = { SERVERBOUND_USE_ITEM: "SERVERBOUND_USE_ITEM" };
// two pits across the walk (z 20-30 and 60-70), so hops have a gap to cross; flat: none, and no hop is taken
const PITS = mode === "flat" ? [] : [[20, 30], [60, 70]];
const inPit = (z) => PITS.some(([a, b]) => z >= a && z < b);
// cliff: we stand on the edge of a ledge 20 up (z < 2), an open pit to z 14, the island beyond at the floor; the walk goes the
// long way round and down (the temple stairs, 11-12): the hook has to look ~35 down to reach the island
const LEDGE = 20;
// cliffwater: the cliff, but the island ends at z 45 in water 4 deep (z 45-60) before the floor goes on, so a stronger
// pull than planned comes down in the water (the temple island, 11-12)
const cliffWater = (p) => (p.z < 2 ? (p.y < FLOOR + LEDGE ? 1 : 0) : p.z < 14 ? 0 : p.z >= 44 && p.z < 60 ? (p.y < FLOOR - 4 ? 1 : p.y < FLOOR ? 3 : 0) : p.y < FLOOR ? 1 : 0);
global.world = { code: (p) => (mode === "cliffwater" ? cliffWater(p) : mode === "cliff" ? ((p.z < 2 && p.y < FLOOR + LEDGE) || (p.z >= 14 && p.y < FLOOR) ? 1 : 0) : p.y < FLOOR && !inPit(p.z) ? 1 : 0) };
let navStops = 0, walkDriven = true;
global.nav = { stop() { navStops++; walkDriven = false; } };
let look = { yaw: 0, pitch: 0 };
// griddrift: the look takes 4 ticks to swing round, and the walk carries us on meanwhile (11-19 14:17/14:20 live)
let turnLeft = 0, driftStops = 0, slideLeft = 0;
global.rotation = { generalRotateToYawPitch: (yaw, pitch) => { if (mode === "griddrift" && (yaw !== look.yaw || pitch !== look.pitch)) turnLeft = +(process.env.TURN_TICKS || 4); look = { yaw, pitch }; }, generalIsDone: () => turnLeft <= 0, generalStopRotation() {}, pathFindStopRotation() {} };

const HOOK_SLOT = 4;
let held = 0, ground = true, hook = null, flight = null, airTicks = 0, keys = {}, v = { x: 0, y: 0, z: 0 };
let casts = 0, reels = 0, castWalked = null, hookWalkMax = 0;
let hookCastAt = 0, prematureReels = 0;
const inflight = /^inflight|^grid/.test(mode), LEAD = +(process.env.LEAD || 1.5);
let hookPath = null, earlyReels = 0;
// the hook's whole flight, one point a tick, by the module's own drag and gravity
function flightPath(eye, yaw, pitch, vel, codeAt) {
  const yr = (yaw * Math.PI) / 180, pr = (pitch * Math.PI) / 180;
  let at = { x: eye.x - Math.cos(yr) * 0.16, y: eye.y - 0.1, z: eye.z - Math.sin(yr) * 0.16 };
  const m0 = { x: -Math.sin(yr) * Math.cos(pr) * 1.5, y: -Math.sin(pr) * 1.5, z: Math.cos(yr) * Math.cos(pr) * 1.5 };
  let move = { x: m0.x / 0.92, y: m0.y / 0.92, z: m0.z / 0.92 };
  const path = [at];
  for (let t = 0; t < 70; t++) {
    const next = physics.hookAhead(at, move, 1, codeAt);
    path.push(next);
    if (next.stopped) break;
    move = { x: next.x - at.x, y: next.y - at.y, z: next.z - at.z };
    at = next;
  }
  // inflightstall (03:19 live): the hook stops 3 ticks in the air at STALL_TICK, then slides down a wall and never settles
  if (mode === "inflightstall") {
    const k = Math.min(+(process.env.STALL_TICK || 5), path.length - 1), q = path[k];
    const out = path.slice(0, k + 1).concat([q, q, q]);
    for (let i = 1; i <= 40; i++) out.push({ x: q.x, y: q.y - 0.4 * i, z: q.z + 0.05 * i });
    return out;
  }
  return path;
}
const pathAt = (k) => {
  const i = Math.min(Math.floor(k), hookPath.length - 1), j = Math.min(i + 1, hookPath.length - 1), f = Math.min(1, k - Math.floor(k));
  const a = hookPath[i], b = hookPath[j];
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f };
};
const hookTicks = () => (now - hookCastAt) / 50;
global.player = {
  pos: () => ({ ...P }),
  onGround: () => ground,
  heldItemSlot: () => held,
  // switching off the rod pulls its hook back in
  setHeldItemSlot: (s) => { if (s !== HOOK_SLOT) hook = null; held = s; return true; },
  itemBySkyblockId: (ids) => (mode !== "nohook" && ids.includes("GRAPPLING_HOOK") ? HOOK_SLOT : -1),
  etherwarpSlot: () => 0,
  fishingHook: () => {
    if (mode === "hookpause" && hook && now - hookCastAt < 250) return { x: P.x, y: FLOOR + 3, z: P.z + 4 };
    if (inflight && hook) return pathAt(hookTicks());
    return hook;
  },
  yaw: () => look.yaw,
  pitch: () => look.pitch,
  motionX: () => v.x, motionY: () => v.y, motionZ: () => v.z,
  setKey: (k, on) => { keys[k] = on; },
  resetWASD() {},
  rightClick() {
    if (held !== HOOK_SLOT) return true;
    if (!hook) {
      casts++;
      hookCastAt = now;
      castWalked = walked;
      // caught: the game has leaves 3 high across z 5 that the module's world.code reads as open
      const grid = physics.blockGrid()(P);
      const gameAt = mode === "caught" ? (x, y, z) => (z === 5 && x >= -2 && x <= 2 && y >= FLOOR && y <= FLOOR + 2 ? 1 : grid(x, y, z)) : grid;
      // the bobber keeps none of our running speed (250 live casts, 11-18)
      const hit = physics.hookFlight({ x: P.x, y: P.y + 1.62, z: P.z }, look.yaw, look.pitch, gameAt, 60);
      const speed = Math.hypot(v.x, v.z);
      logs.push(`${((now - 1e6) / 1000).toFixed(2)}s HOOK cast ${speed > 0.01 ? `while moving ${speed.toFixed(2)} b/t` : "from a standstill"}`);
      // how far the module's own flight model was from where the hook really went
      const said = [...logs].reverse().map((l) => /hook onto \((-?[\d.]+), (-?[\d.]+), (-?[\d.]+)\)/.exec(l)).find(Boolean);
      if (said && hit) {
        const off = Math.hypot(hit.point.x - +said[1], hit.point.y - +said[2], hit.point.z - +said[3]);
        logs.push(`${((now - 1e6) / 1000).toFixed(2)}s HOOK the module said ${said[1]}, ${said[2]}, ${said[3]}; it went ${hit.point.x.toFixed(2)}, ${hit.point.y.toFixed(2)}, ${hit.point.z.toFixed(2)}: off by ${off.toFixed(2)}`);
      }
      // in flight a hook that never settles (into a pit) is still out, and can be reeled in the air
      hook = hit ? { ...hit.point } : /^grid/.test(mode) ? { x: P.x, y: P.y + 1.5, z: P.z } : null;
      if (inflight && hook) hookPath = flightPath({ x: P.x, y: P.y + 1.62, z: P.z }, look.yaw, look.pitch, { x: v.x, z: v.z }, gameAt);
      if (mode === "refusedkept" && !firstRefusal) firstRefusal = { ...P };
      if (mode === "refused" || mode === "refusedkept") emit("chatReceive", "§cA magical force surrounding this area prevents you from using your grappling hook!");
      return true;
    }
    reels++;
    if (mode === "hookpause" && now - hookCastAt < 250) prematureReels++;
    let at = hook;
    if (inflight) {
      const k = hookTicks();
      at = pathAt(k + LEAD);
      if (k + LEAD < hookPath.length - 1) earlyReels++;
      logs.push(`${((now - 1e6) / 1000).toFixed(2)}s HOOK reeled ${(now - hookCastAt)}ms after the cast, the server's hook at ${at.x.toFixed(2)}, ${at.y.toFixed(2)}, ${at.z.toFixed(2)} (${k + LEAD < hookPath.length - 1 ? "still flying" : "settled"})`);
    }
    const pull = physics.pullFor({ x: at.x - P.x, z: at.z - P.z });
    hook = null;
    if (mode === "nopull") return true;
    // velpull: polinex delivered no motion packet for the pull (11-11 live), only the player's velocity shows it
    if (mode === "velpull") Object.assign(v, pull);
    else emit("packetReceive", { name: "CLIENTBOUND_SET_ENTITY_MOTION", data: () => pull });
    const land = physics.fly({ ...P }, pull, physics.blockGrid()(P));
    flight = land ? { land, ticks: land.ticks } : null;
    return true;
  },
};

// KEPTREFUSAL=legacy|fresh|high: a refusal at our start kept from before (no time on it / now / now, 6 up)
const saved = {};
if (process.env.KEPTREFUSAL) saved.hookRefusals = JSON.stringify([{ dx: 0, dy: process.env.KEPTREFUSAL === "high" ? 2 : -4, dz: -44, ...(process.env.KEPTREFUSAL === "legacy" ? {} : { at: Date.now() }) }]);
global.script = { get: (k) => saved[k], set: (k, v) => { saved[k] = v; }, after: (ms, f) => f() };
let src = fs.readFileSync(process.argv[2], "utf8");
// slowsearch tests the refresh after a stale search, so no hop is taken before the sweep ends
if (mode === "slowsearch") src = src.replace("const EARLY_GAIN_S = 3;", "const EARLY_GAIN_S = Infinity;");
if (mode === "inflightlate") src = src.replace("let early = (hop.earlyDrops || 0) >= EARLY_DROPS_MAX ? null :", "let early = true ? null :");
if (mode === "safetolerance") src = src.replace("const PULL_SLACK = [0.8, 1.15];", "const PULL_SLACK = [0.1, 2];");
src += "\nmodule.exports.__physics = { hookFlight, hookAhead, fly, pullFor, blockGrid, edgeDrop, onEdge, badEdge };";
const m = { exports: {} };
new Function("module", "exports", "require", src)(m, m.exports, () => ({}));
const physics = m.exports.__physics;
// cliffwater: a pull off the island's far edge comes down in the water past z 44: the flight ends in it, marked water
if (mode === "cliffwater") {
  const land = physics.fly({ x: 0.5, y: FLOOR, z: 40.5 }, { x: 0, y: 1, z: 1.5 }, physics.blockGrid()({ x: 0.5, y: FLOOR, z: 40.5 }));
  console.log(`flight off the island edge: ${land ? `lands (${land.x.toFixed(2)}, ${land.y.toFixed(2)}, ${land.z.toFixed(2)})${land.water ? " in water" : ""}` : "no landing"}`);
}
// stale: a block read while its chunk was unloaded (-1) is read again once it loads, not kept as unknown
if (mode === "stale") {
  const real = global.world.code;
  let loaded = false;
  global.world.code = (q) => (loaded ? real(q) : -1);
  const grid = physics.blockGrid()({ x: 0.5, y: FLOOR, z: 0.5 });
  const before = grid(0, FLOOR - 1, 10);
  loaded = true;
  console.log(`floor block read unloaded: ${before}, after it loads: ${grid(0, FLOOR - 1, 10)}`);
  global.world.code = real;
}
// edges: a 2 deep step at z 10 and a 5 deep one at x 10: the hop itself refuses both lips, a safety variant only the 5
if (mode === "edges") {
  const codeAt = (x, y, z) => (y < FLOOR - (x >= 10 ? 5 : z >= 10 ? 2 : 0) ? 1 : 0);
  const step = { x: 0.5, y: FLOOR, z: 9.9 }, cliff = { x: 9.9, y: FLOOR, z: 0.5 };
  for (const [name, land, v] of [["2 step", step, { x: 0, z: 1 }], ["5 drop", cliff, { x: 1, z: 0 }]]) {
    console.log(`${name}: drop ${physics.edgeDrop(land, v, codeAt)}, edge for the hop ${physics.onEdge(land, v, codeAt)}, edge for a variant ${physics.badEdge(land, v, codeAt)}`);
  }
}
let shoved = false;
const AIM = { x: 0.5, y: FLOOR + 4, z: mode === "aimedfar" ? 70.5 : 44.5 };
const g = m.exports({
  log: (k, msg) => logs.push(`${((now - 1e6) / 1000).toFixed(2)}s ${k} ${msg}`),
  aimAt: ["aimed", "inflightaimed", "refusedkept", "aimedfar", "aimedgate", "kepthop", "caught", "hookpause"].includes(mode) ? () => AIM : undefined,
  within: mode === "within" ? (q) => q.z >= 40 : undefined,
  // the guardian walk's search: the walk's end stands in for the guardian's floor
  guardian: /^grid/.test(mode) ? () => ({ x: 0.5, y: FLOOR, z: 80.5 }) : undefined,
});

// nodes 20 apart and offset 10, so the hop's own flight lands ~9 from either node: on the line, nowhere travel
// could walk on from
const sparse = mode === "sparsewalk";
const STEP = sparse ? 20 : 1;
const NODE_Y = mode === "highnodes" ? FLOOR + 0.9 : FLOOR;
const gateX = (z) => (mode !== "aimedgate" || z < 20 ? 0.5 : z < 28 ? 0.5 + (z - 20) : 8.5);
function along(pts) {
  const out = [{ ...pts[0], type: "WALK" }];
  for (let k = 1; k < pts.length; k++) {
    const a = pts[k - 1], b = pts[k], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / 2));
    for (let j = 1; j <= n; j++) out.push({ x: a.x + ((b.x - a.x) * j) / n, y: a.y + ((b.y - a.y) * j) / n, z: a.z + ((b.z - a.z) * j) / n, type: "WALK" });
  }
  return out;
}
const CLIFF_WALK = [{ x: 0.5, y: FLOOR + LEDGE, z: 0.5 }, { x: 20.5, y: FLOOR + LEDGE, z: 0.5 }, { x: 20.5, y: FLOOR, z: 18 }, { x: 0.5, y: FLOOR, z: 20 }, { x: 0.5, y: FLOOR, z: 80 }];
const nodes = mode === "cliff" || mode === "cliffwater" ? along(CLIFF_WALK) : Array.from({ length: 81 / STEP + 1 }, (_, i) => ({ x: gateX((sparse ? 10.5 : 0.5) + i * STEP), y: NODE_Y, z: (sparse ? 10.5 : 0.5) + i * STEP, type: "WALK" }));
const results = {};
const logs2 = [];
let firstRefusal = null;
let walked = 0;
for (let i = 0; i < 20 * 20; i++) {
  now += 50;
  // the jump: off the ground a few ticks after jump is held; the flight lands where fly() said
  if (keys.jump && ground) { ground = false; airTicks = 0; }
  if (!ground && !flight && ++airTicks > 12) ground = true;
  if (flight && --flight.ticks <= 0) { P.x = flight.land.x; P.y = flight.land.y; P.z = flight.land.z; flight = null; ground = true; v = { x: 0, y: 0, z: 0 }; }
  const res = g.tick(nodes, { ...P });
  if (res) results[res] = (results[res] || 0) + 1;
  // between hops the walk goes on at walking pace, so each try starts further along
  if (!g.active()) walkDriven = true;
  if (turnLeft > 0) turnLeft--;
  // the walk carries us while a hop aims, until the module stops it
  if (!g.active()) { driftStops = navStops; slideLeft = +(process.env.SLIDE_TICKS || 0); }
  // SHOVE=n: the first hop's aim finds us n blocks to the side (a step down, a push): no look reaches the spot any more
  if (process.env.SHOVE && g.active() && !shoved) { shoved = true; P.x += +process.env.SHOVE; P.z += +(process.env.SHOVEZ || 0); }
  if (mode === "griddrift" && g.active() && navStops === driftStops && !hook && !flight && ground && P.z < 80) { P.z += 0.25; walked += 0.25; v = { x: 0, y: 0, z: 0.25 }; slideLeft = +(process.env.SLIDE_TICKS || 0); }
  // SLIDE_TICKS: after the walk stops we keep sliding that many ticks (0.2 a tick), and the module sees the motion
  else if (mode === "griddrift" && g.active() && slideLeft > 0 && !hook && !flight && ground) { slideLeft--; P.z += 0.2; walked += 0.2; v = { x: 0, y: 0, z: 0.2 }; }
  if (walkDriven && !flight && ground && P.z < 80 && mode !== "cliff" && mode !== "cliffwater") { P.z = Math.min(80.5, P.z + 0.25); walked += 0.25; v = { x: 0, y: 0, z: 0.25 }; }
  else if (ground && !flight) v = { x: 0, y: 0, z: 0 };
  if (hook && castWalked !== null) hookWalkMax = Math.max(hookWalkMax, walked - castWalked);
}
console.log(logs.join("\n"));
// the rule is that no hop starts within REFUSED_RADIUS of a spot the server refused, so measure that, not the gap
// between one start and the next
const refusals = [];
let closest = Infinity;
for (const l of logs) {
  const start = /hop from \(([-\d.]+), [-\d.]+, ([-\d.]+)\)/.exec(l);
  if (start) {
    const p = { x: +start[1], z: +start[2] };
    for (const r of refusals) closest = Math.min(closest, Math.hypot(p.x - r.x, p.z - r.z));
  }
  const refused = /refused the hook at \(([-\d.]+), [-\d.]+, ([-\d.]+)\)/.exec(l);
  if (refused) refusals.push({ x: +refused[1], z: +refused[2] });
}
if (refusals.length) console.log(`closest a hop started to a refused spot: ${closest === Infinity ? "never" : `${closest.toFixed(1)} away`}`);
const first = firstRefusal || { ...P };
if (inflight) {
  const hops = logs.filter((l) => /GRAPPLE landed at/.test(l)).map((l) => +/after (\d+)ms/.exec(l)[1]);
  console.log(`inflight: early reels ${earlyReels}, hop times ${hops.join(", ") || "none"}ms`);
}
if (mode === "hookpause") console.log(`pause check: premature reels ${prematureReels}, false blockers ${JSON.parse(saved.hookBlockers || "[]").length}`);
if (mode === "caught") console.log(`blockers kept: ${JSON.parse(saved.hookBlockers || "[]").length}`);
console.log(`results: ${Object.entries(results).map(([k, n]) => `${k} x${n}`).join(", ") || "none"}; casts ${casts}, reels ${reels}, at z=${P.z.toFixed(1)}, walked ${walked.toFixed(1)}, hook-walk ${hookWalkMax.toFixed(1)}, nav stops ${navStops}`);

// a fresh module, as the next lobby gets it: the spots kept in the store must still be kept out of
// kepthop: the hop that landed is kept in the store; a fresh module (the next trip, or lobby) standing where it was
// cast from casts it again with no search
if (mode === "kepthop") {
  const m3 = { exports: {} };
  new Function("module", "exports", "require", src)(m3, m3.exports, () => ({}));
  const logs3 = [];
  const g3 = m3.exports({ log: (k, msg) => logs3.push(`${k} ${msg}`), aimAt: () => AIM });
  P.x = 0.5; P.y = FLOOR; P.z = 0.5;
  ground = true;
  hook = null;
  for (let i = 0; i < 3; i++) {
    now += 50;
    g3.tick(nodes, { ...P });
  }
  console.log(`kept hops in the store: ${JSON.parse(saved.hookHops || "[]").length}`);
  console.log(logs3.filter((l) => /kept hop|hop from|no hop/.test(l)).join("\n"));
}
if (mode === "worth") {
  const P0 = { x: 0, y: 60, z: 0 }, hop = (o) => ({ gain: 2.4, saves: 22, land: { x: 0, y: 63, z: 20 }, cast: { yaw: 0, pitch: -40 }, ...o });
  const is = (name, plan, t, at) => console.log(`worth ${name}: ${g.worthTaking(plan, P0, t, at) ? "taken" : "not taken"}`);
  const far = { x: 100, y: 60, z: 100 };
  is("good", hop({}), far, 1e6);
  is("saves 15", hop({ saves: 15 }), far, 1e6);
  is("bad take-off", hop({}), { x: 4, y: 66, z: -24 }, 1e6);
  is("weak gain at once", hop({ gain: 1.2 }), far, 2e6);
  is("weak gain 1s on", hop({ gain: 1.2 }), far, 2e6 + 1000);
  is("weak gain 2s on", hop({ gain: 1.2 }), far, 2e6 + 2000);
  is("short flight at once", hop({ land: { x: 0, y: 63, z: 10 } }), far, 3e6);
  is("good after a weak one", hop({}), far, 3e6 + 100);
  is("steep 1.5s", hop({ gain: 1.5, cast: { yaw: 0, pitch: -60 } }), far, 4e6);
  is("steep 2.4s", hop({ cast: { yaw: 0, pitch: -60 } }), far, 5e6);
  is("huge risky 5s", hop({ gain: 5 }), far, 6e6);
}
if (mode === "refusedkept") {
  const kept = JSON.parse(saved.hookRefusals || "[]");
  const m2 = { exports: {} };
  new Function("module", "exports", "require", src)(m2, m2.exports, () => ({}));
  const g2 = m2.exports({ log: (k, msg) => logs2.push(`${k} ${msg}`), aimAt: () => AIM });
  P.x = first.x;
  P.y = first.y;
  P.z = first.z;
  ground = true;
  hook = null;
  for (let i = 0; i < 20; i++) {
    now += 50;
    g2.tick(nodes, { ...P });
  }
  console.log(`kept ${kept.length} refusal offset(s): ${kept.map((o) => `${o.dx},${o.dz}`).join(" ")}`);
  console.log(`a fresh lobby ${logs2.some((l) => /hop from/.test(l)) ? "still hopped there" : "left that spot alone"}`);
}
