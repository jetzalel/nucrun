// shared nuc run locate (identical copy in each module that uses it; edit every copy together).
// a module's own finder (an npc, a block pattern) only works once that thing is loaded near you, but polinex's
// structure scanner keeps every crystal hollows structure it has seen in the lobby. so a run started before its
// anchor is logged travels (travel.js) to the structure the scanner reports until the module's finder logs it,
// then the run starts as usual

const createTravel = require("./travel");

// counts as there once this close (flat) and on the ground; npcs and blocks have normally loaded long before
const NEAR = 12;
// at the structure with nothing logged yet: the finders poll about once a second, so give them a few goes
const ARRIVED_WAIT_MS = 15000;
const FLOOR_SEARCH = 6;
const FLOOR_WINDOW_Y = 12;
// a held anchor further than this from this lobby's scanner estimate is from another lobby (offsets are exact, so
// this only absorbs the odd block of nametag / rounding slack); with no offset yet, only beyond STALE_FAR
const STALE_FLAT = 3;
const STALE_Y = 6;
const STALE_FAR = 120;

const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const isAir = (id) => id === "minecraft:air" || id === "minecraft:cave_air";
const isFloor = (id) => id !== "" && !/air|lava|water|fire/.test(id);
const unloaded = (x, y, z) => world.blockState({ x, y, z }) === null || /void_air/.test(world.blockAt(x, y, z));

// client thread only (chStructures says so)
function structures() {
  return Array.from(skyblock.chStructures());
}

function find(match) {
  return structures().find((s) => match.test(s.name || "")) || null;
}

function names() {
  return structures().map((s) => `"${s.name}" (${s.x}, ${s.y}, ${s.z})`).join(", ") || "none";
}

// a standable floor block near the structure point, nearest first; null while it's unloaded
function floorNear(s) {
  const sx = Math.floor(s.x), sy = Math.floor(s.y), sz = Math.floor(s.z);
  if (unloaded(sx, sy, sz)) return null;
  for (let r = 0; r <= FLOOR_SEARCH; r++) {
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        for (let k = 0; k <= FLOOR_WINDOW_Y; k++) {
          for (const feet of k ? [sy + k, sy - k] : [sy]) {
            const x = sx + dx, z = sz + dz;
            if (isFloor(world.blockAt(x, feet - 1, z)) && isAir(world.blockAt(x, feet, z)) && isAir(world.blockAt(x, feet + 1, z))) {
              return { x, y: feet - 1, z };
            }
          }
        }
      }
    }
  }
  return null;
}

// opts: log(kind, msg), match (regex on the structure name), what (label for messages), ready() -> true once the
// module's own finder has logged its anchor, optional noEtherwarp. tick() returns "moving", "ready" or a reason
function createLocate(opts) {
  const { log, what } = opts;
  let s = null;
  let trip = null;
  let walk = null;
  let landing = null;
  let arrivedAt = 0;

  function stop() {
    if (trip) trip.stop();
    trip = null;
  }

  return {
    structure: () => s,

    // false (and logs what the scanner does have) when there's nothing to travel to
    begin() {
      s = find(opts.match);
      if (!s) {
        log("LOCATE", `structure scanner has no ${what}; it reports: ${names()}`);
        return false;
      }
      walk = { x: s.x + 0.5, y: s.y, z: s.z + 0.5 };
      log("LOCATE", `${what} not logged yet, travelling to the structure scanner's "${s.name}" at (${s.x}, ${s.y}, ${s.z}) from ${fmt(player.pos())}`);
      trip = createTravel({
        log,
        walk,
        walkRange: 3,
        landing: () => landing || { x: Math.floor(s.x), y: Math.floor(s.y) - 1, z: Math.floor(s.z) },
        distance: () => Math.hypot(player.x() - walk.x, player.z() - walk.z),
        arrived: () => player.onGround() && Math.hypot(player.x() - walk.x, player.z() - walk.z) <= NEAR,
        noEtherwarp: opts.noEtherwarp,
      });
      trip.begin();
      return true;
    },

    tick() {
      if (opts.ready()) {
        log("LOCATE", `${what} logged at ${fmt(player.pos())}, handing over to the run`);
        stop();
        return "ready";
      }
      if (arrivedAt) {
        if (Date.now() - arrivedAt > ARRIVED_WAIT_MS) return `at the structure scanner's ${what} but it never got logged (is the structure point right? it's (${s.x}, ${s.y}, ${s.z}))`;
        return "moving";
      }
      // the structure point itself is often inside a wall; aim walking and the planner at real floor once it loads
      if (!landing) {
        const f = floorNear(s);
        if (f) {
          landing = f;
          walk.x = f.x + 0.5;
          walk.y = f.y + 1;
          walk.z = f.z + 0.5;
          log("LOCATE", `floor near the structure: (${f.x}, ${f.y}, ${f.z}) ${world.blockAt(f.x, f.y, f.z)}`);
        }
      }
      const res = trip.tick();
      if (res === "moving") return res;
      stop();
      if (res !== "arrived") return `couldn't get to the structure scanner's ${what}: ${res}`;
      arrivedAt = Date.now();
      log("LOCATE", `at the structure at ${fmt(player.pos())}, waiting for the ${what} to be logged`);
      return "moving";
    },

    stop,
  };
}

// the scanner's point is fixed relative to its structure (every structure but bal, whose point drifts), so a module's
// anchor (an npc's feet, a block) sits at the same offset from it in every lobby. the offset is measured the first
// time both are known and kept for good in the script store; after that the scanner alone gives the anchor.
// opts: log(kind, msg), match (regex on the structure name), what (label), key (script store key), optional
// fallback offset used until one is measured, optional slack (blocks, flat) for a structure whose scanner point
// isn't exact: the goblin queen's point alternated between two spots 6 blocks apart in one lobby, so every check
// called the den stale, rescanned it, re-learned the offset, and did it again a second later
function createAnchor(opts) {
  const slack = opts.slack || 0;
  const { log, what } = opts;
  const load = () => {
    try {
      return JSON.parse(script.get(opts.key) || "null");
    } catch (e) {
      return null;
    }
  };
  let offset = load();
  const point = (s) => ({ x: Math.floor(s.x), y: Math.floor(s.y), z: Math.floor(s.z) });

  // the anchor from the scanner alone (with whatever extra the module saved alongside), or null
  function estimate() {
    const o = offset || opts.fallback;
    if (!o) return null;
    const s = find(opts.match);
    if (!s) return null;
    const p = point(s);
    return { x: p.x + o.x, y: p.y + o.y, z: p.z + o.z, extra: o.extra, structure: p };
  }

  return {
    offset: () => offset || opts.fallback || null,
    estimate,

    // structures move between lobbies, so a held anchor (restored after a script reload, or logged before a lobby
    // change the module never saw) is checked against this lobby's scanner point. null while it agrees or the scanner
    // has nothing yet; otherwise { estimate, why } with the anchor to use instead (null before the first measurement)
    stale(a) {
      if (!a) return null;
      const e = estimate();
      if (e) {
        const off = Math.max(Math.abs(a.x - e.x), Math.abs(a.z - e.z));
        if (off <= STALE_FLAT + slack && Math.abs(a.y - e.y) <= STALE_Y) return null;
        return { estimate: e, why: `${off} blocks from where the scanner puts it this lobby (${e.x}, ${e.y}, ${e.z})` };
      }
      // no offset yet: only a gross mismatch is certain
      const s = find(opts.match);
      if (!s) return null;
      const far = Math.hypot(a.x - s.x, a.z - s.z);
      return far > STALE_FAR ? { estimate: null, why: `${far.toFixed(0)} blocks from the scanner's "${s.name}" this lobby` } : null;
    },

    // the module's own finder logged its anchor: measure (or re-check) the offset from the scanner's point
    learn(anchor, extra) {
      const s = find(opts.match);
      if (!s) return null;
      const p = point(s);
      const o = { x: anchor.x - p.x, y: anchor.y - p.y, z: anchor.z - p.z };
      if (extra !== undefined) o.extra = extra;
      const same = offset && (slack
        ? Math.max(Math.abs(offset.x - o.x), Math.abs(offset.z - o.z)) <= slack && Math.abs(offset.y - o.y) <= STALE_Y
        : offset.x === o.x && offset.y === o.y && offset.z === o.z && JSON.stringify(offset.extra) === JSON.stringify(o.extra));
      log("ANCHOR", `${what} is the scanner's "${s.name}" (${p.x}, ${p.y}, ${p.z}) + (${o.x}, ${o.y}, ${o.z})`
        + (same ? `, ${slack ? "within the slack of" : "same as"} the saved offset` : offset ? `, saved offset was (${offset.x}, ${offset.y}, ${offset.z}), replacing it` : ", first measurement, saved"));
      if (!same) {
        offset = o;
        script.set(opts.key, JSON.stringify(o));
      }
      return o;
    },

    forget() {
      offset = null;
      script.remove(opts.key);
    },
  };
}

module.exports = { createLocate, createAnchor, find, names };
