// jungle_temple/strides.js against vanilla sprint-jump physics: a straight, a corner, a low roof, a gap, a lined up
// grapple hop, and a follower that takes the jump key back. prints the pace of each
// usage: node strides_dry.js <jungle_temple>
const path = require("path");
const create = require(path.resolve(process.argv[2], "strides.js"));
function walk({ nodes, top = (c) => (c === 2 ? 0.5 : 1), code, solid = (b) => b.y < 60, ignore = () => false, hold = () => false, ticks = 600 }) {
  const p = { x: nodes[0].x, y: 60, z: nodes[0].z }, keys = { forward: true, jump: false }, logs = [];
  let v = { x: 0, z: 0 }, vy = 0, ground = true, yaw = 0, i = 1, claimed = 0, hits = 0, t = 0, offTurn = 0, jumps = 0;
  const cell = code || ((b) => (solid(b) ? 1 : 0));
  global.scan = { isPassable: (c) => c === 0 };
  global.world = { code: cell,  isSolid: solid, blockState: () => ({}), blockAt: () => "minecraft:air" };
  global.priority = { override: (n) => n, release() {} };
  global.player = { onGround: () => ground, yaw: () => yaw, motionY: () => vy, sprinting: () => true, isKeyDown: (k) => keys[k],
    setKey(k, on, o) { if (o) claimed = 2; keys[k] = on; } };
  const s = create((k, m) => logs.push(`${k} ${m}`), top);
  const floorAt = (y) => {
    let f = -99;
    for (const dx of [-0.3, 0.3]) for (const dz of [-0.3, 0.3]) for (let by = Math.floor(y) - 4; by <= Math.floor(y); by++) {
      const c = cell({ x: Math.floor(p.x + dx), y: by, z: Math.floor(p.z + dz) });
      if (c && by + top(c) <= y + 1e-6) f = Math.max(f, by + top(c));
    }
    return f;
  };
  let fell = 0, peak = 60;
  for (; t < ticks && i < nodes.length; t++) {
    const n = nodes[i];
    if (Math.hypot(n.x - p.x, n.z - p.z) < 0.6) { i++; continue; }
    const a = Math.atan2(n.x - p.x, n.z - p.z), ux = Math.sin(a), uz = Math.cos(a);
    yaw = (-a * 180) / Math.PI;
    if (ignore(claimed)) keys.jump = false;
    if (claimed) claimed--;
    let f = 0.91;
    const acc = ground ? 0.1274 : 0.0255;
    v.x += ux * acc; v.z += uz * acc;
    if (ground) {
      f = 0.546;
      if (keys.jump) { vy = 0.42; v.x += ux * 0.2; v.z += uz * 0.2; jumps++; } 
    }
    p.x += v.x; p.z += v.z;
    const dy = vy;
    p.y += dy;
    if (cell({ x: Math.floor(p.x), y: Math.floor(p.y + 1.8), z: Math.floor(p.z) })) { hits++; vy = 0; }
    const floor = floorAt(p.y - dy);
    ground = dy <= 0 && p.y <= floor;
    peak = Math.max(peak, p.y);
    if (ground) { p.y = floor; vy = 0; fell = Math.max(fell, peak - floor); peak = floor; }
    if (!ground) vy = (vy - 0.08) * 0.98;
    v.x *= f; v.z *= f;
    const a0 = nodes[i - 1];
    const L = Math.hypot(n.x - a0.x, n.z - a0.z);
    if (L) offTurn = Math.max(offTurn, Math.abs((p.x - a0.x) * (n.z - a0.z) - (p.z - a0.z) * (n.x - a0.x)) / L);
    if (p.y < Math.min(...nodes.map((q) => q.y)) - 2) break;
    s.tick(hold(t) ? null : nodes, { ...p });
  }
  s.stop();
  const D = nodes.reduce((q, n, j) => q + (j ? Math.hypot(n.x - nodes[j - 1].x, n.z - nodes[j - 1].z) : 0), 0);
  return { fell, bps: (D / t) * 20, jumps, hits, offTurn, done: i >= nodes.length, jumpKey: keys.jump, logs };
}
const N = (...a) => a.map(([x, z]) => ({ x: x + 0.5, y: 60, z: z + 0.5 }));
// 0.5 down every block, like the guardian stairs (11-24 m119BR: 22 blocks of it walked at 4.9 b/s, not one jump)
const stairs = (b) => { const n = Math.max(0, Math.min(60, b.z)) , h = 60 - n * 0.5; return b.y + 1 <= h ? 1 : b.y < h ? 2 : 0; };
let bad = 0;
function say(name, r, ok) {
  if (!ok || !r.done || r.jumpKey) bad++;
  console.log(`${ok && r.done && !r.jumpKey ? "OK" : "BAD"} ${name}: ${r.bps.toFixed(2)} b/s, ${r.jumps} jumps, ${r.hits} roof hits, ${r.offTurn.toFixed(2)} off; ${r.logs.join(" | ")}`);
}
const long = N([0, 0], [0, 20], [0, 60]);
let r = walk({ nodes: long }); say("straight", r, r.bps > 6.3 && r.jumps >= 10);
r = walk({ nodes: N([0, 0], [20, 0], [20, 20], [40, 20]) }); say("corners", r, r.jumps >= 6 && r.offTurn < 1.6);
r = walk({ nodes: N([0, 0], [14, 34]) }); say("diagonal", r, r.bps > 6.2);
r = walk({ nodes: long, solid: (b) => b.y < 60 || b.y === 62 }); say("low roof", r, r.jumps >= 10 && r.bps > 5.7);
r = walk({ nodes: N([0, 0], [0, 30]), solid: (b) => b.y < 60 && !(b.x === 1 && b.z > 8 && b.z < 12) }); say("hole beside", r, r.jumps > 0);
r = walk({ nodes: N([0, 0], [0, 30]), solid: (b) => b.y < 60 && !(b.y === 59 && b.z > 8 && b.z < 10) }); say("dip", r, r.jumps >= 5);
r = walk({ nodes: N([0, 0], [0, 30]), solid: (b) => b.y < 60 && !(b.z > 8 && b.z < 16) }); r.done = true; say("chasm ahead (the walk itself falls in)", r, r.jumps <= 2);
r = walk({ nodes: long, hold: (t) => t > 30 && t < 400 }); say("hop lined up", r, r.jumps <= 5);
r = walk({ nodes: N([0, 0], [0, 4]) }); say("short", r, r.jumps === 0);
r = walk({ nodes: long, ignore: (c) => !c }); say("key taken back", r, r.jumps > 5 && /claiming movement/.test(r.logs.join()));
r = walk({ nodes: long, ignore: () => true }); say("key never works", r, r.jumps === 0 && /no jumps until a reload/.test(r.logs.join()));
const down = [0, 10, 20, 30, 40, 50].map((z) => ({ x: 0.5, y: 60 - z * 0.5, z: z + 0.5 }));
const walked = walk({ nodes: down, code: stairs, hold: () => true });
r = walk({ nodes: down, code: stairs }); say(`half slabs down (walked ${walked.bps.toFixed(2)})`, r, r.jumps >= 5 && r.bps > walked.bps + 0.5 && r.fell <= 3.8);
r = walk({ nodes: long, code: (b) => (b.y < 59 ? 1 : b.y === 59 ? 2 : 0) }); say("half slab floor", r, r.jumps >= 10);
console.log(bad ? `${bad} bad` : "strides: done");
