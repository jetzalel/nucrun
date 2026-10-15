// metal detector maths for the mines of divan. pure functions over the polinex world api, no state.
//
// layout (from NEU's CrystalMetalDetectorSolver, cross-checked against SkyHanni's repo list: all 39 of theirs are
// in this 42 after the shift between the two reference points):
//  - centre = keeper block + KEEPER_OFFSETS[type], so each keeper stands at centre - its offset
//  - treasure only ever sits at centre + one of TREASURE_OFFSETS
//  - the action bar's "TREASURE: 12.3m" is the distance from your feet to the treasure block + (0, 1, 0), its
//    integer corner, not the middle, rounded to 1 decimal
//  - the jade crystal's barrier hitbox tops out at centre + CRYSTAL_MAX_CORNER (SkyHanni's base point)

const KEEPER_OFFSETS = {
  diamond: { x: 33, y: 0, z: 3 },
  lapis: { x: -33, y: 0, z: -3 },
  emerald: { x: -3, y: 0, z: 33 },
  gold: { x: 3, y: 0, z: -33 },
};

const TREASURE_OFFSETS = [
  [-38, -22, 26], [38, -22, -26], [-40, -22, 18], [-41, -20, 22], [-5, -21, 16], [40, -22, -30],
  [-42, -20, -28], [-43, -22, -40], [42, -19, -41], [43, -21, -16], [-1, -22, -20], [6, -21, 28],
  [7, -21, 11], [7, -21, 22], [-12, -21, -44], [12, -22, 31], [12, -22, -22], [12, -21, 7],
  [12, -21, -43], [-14, -21, 43], [-14, -21, 22], [-17, -21, 20], [-20, -22, 0], [1, -21, 20],
  [19, -22, 29], [20, -22, 0], [20, -21, -26], [-23, -22, 40], [22, -21, -14], [-24, -22, 12],
  [23, -22, 26], [23, -22, -39], [24, -22, 27], [25, -22, 17], [29, -21, -44], [-31, -21, -12],
  [-31, -21, -40], [30, -21, -25], [-32, -21, -40], [-36, -20, 42], [-37, -21, -14], [-37, -21, -22],
];

const CRYSTAL_MAX_CORNER = { x: 5, y: 17, z: 5 };

// blocks the treasure can sit in (NEU's list, modern ids)
const TREASURE_BLOCK = /gold_block|prismarine|chest|stained_glass|wool|terracotta/;
const KEEPER_NAME = /keeper of (diamond|lapis|emerald|gold)/i;

const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const key = (p) => `${p.x},${p.y},${p.z}`;
const round1 = (n) => Math.round(n * 10) / 10;

function treasureBlocks(center) {
  return TREASURE_OFFSETS.map(([x, y, z]) => ({ x: center.x + x, y: center.y + y, z: center.z + z }));
}

// what the detector would read standing at `feet` with the treasure at block `b`
function detectorReading(feet, b) {
  return round1(Math.hypot(feet.x - b.x, feet.y - (b.y + 1), feet.z - b.z));
}

// treasure blocks consistent with one reading. `tolerance` is in tenths: 0 is the exact rounding the mods use,
// 1 allows a reading taken a hair before the position settled
function matching(center, feet, reading, exclude, tolerance) {
  const tol = (tolerance || 0) * 0.1 + 1e-6;
  return treasureBlocks(center).filter((b) => !exclude.has(key(b)) && Math.abs(detectorReading(feet, b) - reading) <= tol);
}

// how many treasure offsets land on a plausible treasure block with air above; ~0 means the centre is wrong
// (or those chunks aren't loaded yet, which world.blockAt reports as void_air/air)
function scoreCenter(center) {
  let score = 0;
  for (const b of treasureBlocks(center)) {
    if (TREASURE_BLOCK.test(world.blockAt(b.x, b.y, b.z)) && !world.isSolid({ x: b.x, y: b.y + 1, z: b.z })) score++;
  }
  return score;
}

// keepers seen nearby -> centre. every match (nametag stand or body) proposes a centre, and a few y shifts cover
// the gap between a hologram stand and the body; the treasure blocks pick the right one
function locateCenter(entities) {
  const proposals = new Map();
  for (const e of entities) {
    const m = KEEPER_NAME.exec(util.stripColor(e.name || ""));
    if (!m) continue;
    const off = KEEPER_OFFSETS[m[1].toLowerCase()];
    const base = { x: Math.floor(e.x) + off.x, y: Math.floor(e.y + 0.01) + off.y, z: Math.floor(e.z) + off.z };
    for (let dy = -3; dy <= 3; dy++) {
      const c = { x: base.x, y: base.y + dy, z: base.z };
      const k = key(c);
      if (!proposals.has(k)) proposals.set(k, { center: c, votes: 0, raw: dy === 0 });
      proposals.get(k).votes++;
    }
  }
  if (!proposals.size) return null;
  let best = null;
  for (const p of proposals.values()) {
    p.score = scoreCenter(p.center);
    if (!best || p.score > best.score || (p.score === best.score && (p.raw && !best.raw || p.votes > best.votes))) best = p;
  }
  return best;
}

module.exports = {
  KEEPER_OFFSETS, TREASURE_OFFSETS, CRYSTAL_MAX_CORNER, KEEPER_NAME,
  add, sub, key, treasureBlocks, detectorReading, matching, scoreCenter, locateCenter,
  keeperSpot: (center, type) => sub(center, KEEPER_OFFSETS[type]),
};
