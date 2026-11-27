on("worldLoad", () => {
  APPROACH_BAD.length = 0;
  EXITS.length = 0;
  WALK_DEAD.length = 0;
  GOAL_UNSTANDABLE.length = 0;
  LANDING_MISSES.length = 0;
  IT_PITS.length = 0;
  BLIND_BAD.length = 0;
  IT_STUCK.length = 0;
  CHAIN_SKIP.length = 0;
  TRAIL.length = 0;
  STALLS.length = 0;
  WALKS_FROM.length = 0;
  zones.clearLobby();
  routemem.clearLobby();
  terrain.clearLobby();
  PRE.paths.length = 0;
  PRE.tried = {};
  PRE.job = null;
  PRE.settleUntil = Date.now() + AHEAD_SETTLE_MS;
});

// terrain search paths kept for the lobby, shared by every module's copy: every trip from the nucleus stood ~1.5s
// on the same search (11-02). ahead: paths searched from the nucleus while no trip moves, toward each area's scanner
// point, so the first trip there in a lobby has one waiting
const PRE = LOBBY.coarse || (LOBBY.coarse = { paths: [], tried: {}, job: null, tripAt: 0, driver: null, nextAt: 0 });
const TRIPS = LOBBY.trips || (LOBBY.trips = { trips: 0, ms: {}, warps: 0, warpMs: 0, routes: 0, noRoute: 0 });
const coarseKept = PRE.paths;
const COARSE_KEPT_MAX = 30;
// the governor's /warp nucleus spot and the loot spot trips also start from (11-02 logs); the governor's own copy of
// these and of the areas below can't be called from here (the installed governor isn't changed with travel)
// no snag is learned this near where the trip began: a stall on the spot we start from would keep every walk from it
const SNAG_START_CLEAR = 3;
const SNAG_GOAL_CLEAR = 4;
const AHEAD_STARTS = [{ x: 513.5, y: 106, z: 526.5 }, { x: 513.5, y: 106, z: 551.5 }];
const AHEAD_AREAS = [["jungle", /jungle temple/i], ["precursor", /precursor/i], ["goblin", /yolkar|goblin king|^king\b/i], ["divan", /^mines of divan$/i], ["bal", /^bal$/i]];
// a path planned ahead heads the first leg of a trip to a goal this close to its scanner point (the jungle guardian
// is ~43 from it); later legs search toward the real goal
const AHEAD_GOAL_SLACK = 60;
// one search per area and start spot per lobby, only between runs: no trip for a second and standing still by the
// nucleus. retrying the ones that ran out of recorded blocks every 30s kept 6ms of every tick busy (11-02 22:38)
const AHEAD_WORK_MS = 3000;
const AHEAD_IDLE_MS = 1000;
const AHEAD_CHECK_MS = 5000;
const AHEAD_NEAR = 30;
const AHEAD_STILL = 0.3;
// chunks, polinex's scans and meshing all land in the seconds after a warp or a lobby join (11-23 profile)
const AHEAD_SETTLE_MS = 8000;
const AHEAD_WARP = 30;
const RECORD_IDLE_MS = 60000;
// areas the governor still has to do, null with no run going; undefined without a governor (a module on its own)
function areasLeft() {
  if (typeof globalThis.__nucAreasLeft !== "function") return undefined;
  if (Date.now() - (PRE.leftAt || 0) >= 1000) {
    PRE.leftAt = Date.now();
    PRE.left = globalThis.__nucAreasLeft();
  }
  return PRE.left;
}

// one copy runs it, between trips only, in the same small slices a trip's own search uses
const aheadToken = {};
if (!PRE.driver) PRE.driver = aheadToken;
on("tick", () => {
  if (PRE.driver !== aheadToken) return;
  try {
    planAhead();
  } catch (e) {
    PRE.job = null;
    PRE.nextAt = Date.now() + 60000;
    aheadLog(`planning ahead stopped: ${e}`);
  }
});

// terrain.js logs (kind, message); our own lines are terrain ones
function aheadLog(kind, msg) {
  if (typeof script.log === "function") script.log(`[TRAVEL] ${msg === undefined ? `TERRAIN ${kind}` : `${kind} ${msg}`}`);
}

// between runs: no trip lately, by the nucleus, and standing still for a second (a run's work is away from it)
function betweenRuns(now) {
  const p = player.pos();
  if (PRE.lastPos && d3(PRE.lastPos, p) > AHEAD_WARP) PRE.settleUntil = now + AHEAD_SETTLE_MS;
  PRE.lastPos = { x: p.x, y: p.y, z: p.z };
  const was = PRE.stillFrom;
  if (!was || d3(was.p, p) > AHEAD_STILL) PRE.stillFrom = { p: { x: p.x, y: p.y, z: p.z }, at: now };
  if (now < (PRE.settleUntil || 0)) return false;
  if (now - PRE.tripAt < AHEAD_IDLE_MS || now - PRE.stillFrom.at < AHEAD_IDLE_MS) return false;
  if (skyblock.location() !== "CRYSTAL_HOLLOWS") return false;
  return (PRE.starts || AHEAD_STARTS).some((q) => d3(q, p) <= AHEAD_NEAR);
}

function planAhead() {
  const now = Date.now();
  // a search cut off part way waits here and carries on next time
  const still = betweenRuns(now);
  if (now >= (PRE.pauseCheckAt || 0)) {
    PRE.pauseCheckAt = now + AHEAD_CHECK_MS;
    if (!areasLeft() && terrain.pause(RECORD_IDLE_MS)) aheadLog("recording paused, nothing running");
  }
  if (!still) return;
  const left = areasLeft();
  if (left === null) return;
  if (PRE.job && left && !left.includes(PRE.job.area)) {
    PRE.job.search.cancel();
    PRE.job = null;
  }
  const job = PRE.job;
  if (job) {
    let res = job.search.step(IDLE_SLICE_MS);
    job.work += Math.max(1, Date.now() - now);
    if (!res && job.work >= AHEAD_WORK_MS) {
      job.search.stop();
      res = job.search.step(0);
    }
    if (!res) return;
    PRE.job = null;
    PRE.tried[job.key] = { at: now, reached: res.reached };
    if (res.nodes.length) {
      coarseKept.push({ nodes: res.nodes, reached: res.reached, at: now, goal: job.goal, ahead: true });
      if (coarseKept.length > COARSE_KEPT_MAX) coarseKept.shift();
    }
    aheadLog(`planned ahead toward ${job.name} from (${job.from.x}, ${job.from.z}): ${res.nodes.length} steps, ${res.reached ? "reached it" : "as far as the recorded blocks go"}, ${res.expanded} looked at`);
    return;
  }
  if (now < PRE.nextAt) return;
  PRE.nextAt = now + AHEAD_CHECK_MS;
  const structs = Array.from(skyblock.chStructures() || []);
  for (const [area, re] of AHEAD_AREAS) {
    if (left && !left.includes(area)) continue;
    const st = structs.find((x) => re.test(x.name || ""));
    if (!st) continue;
    const goal = { x: st.x + 0.5, y: st.y, z: st.z + 0.5 };
    for (const from of PRE.starts || AHEAD_STARTS) {
      const key = `${Math.round(from.x)},${Math.round(from.z)}>${Math.round(goal.x)},${Math.round(goal.y)},${Math.round(goal.z)}`;
      if (PRE.tried[key]) continue;
      if (!terrain.keep(null)) return;
      const zs = zones.forTrip(goal, { log: () => {} });
      const search = terrain.search(from, goal, (p) => zs.some((zn) => (zn.noWalk || zn.noVia) && zones.contains(zn, p)), aheadLog);
      if (!search) {
        PRE.tried[key] = { at: now, reached: false };
        continue;
      }
      PRE.job = { search, key, area, from, goal, name: st.name, work: 0 };
      PRE.nextAt = 0;
      return;
    }
  }
}

// the pathfinding engine's instant transmission, switched off near zones (it fired mid-walk and got refused 43
// times). we only ever switch back on what we switched off; a reload after a crash restores it from the store
const IT = LOBBY.it || (LOBBY.it = { ref: undefined, off: false, owner: null });
const IT_KEY = "travelInstantTransmissionOff";
function itRef(log) {
  if (IT.ref !== undefined) return IT.ref;
  IT.ref = null;
  try {
    const engine = typeof module.get === "function" ? module.get("Pathfinding Engine") : null;
    IT.ref = (engine && engine.getSetting("Instant Transmission")) || null;
  } catch (e) {
    IT.ref = null;
  }
  if (!IT.ref) {
    log("WARN", "no Pathfinding Engine \"Instant Transmission\" setting to switch, item uses near zones are only dropped");
    return null;
  }
  try {
    if (script.get(IT_KEY) === "1") {
      IT.ref.setValue(true);
      script.remove(IT_KEY);
      log("TRAVEL", "instant transmission switched back on (left off by a run that didn't finish)");
    }
  } catch (e) {
    // no store in this context
  }
  return IT.ref;
}
function itOff(owner, off, log, why) {
  if (off === (IT.off && IT.owner === owner)) return;
  const ref = itRef(log);
  if (!ref) return;
  if (off) {
    if (IT.off || ref.getValue() !== true) return;
    ref.setValue(false);
    IT.off = true;
    IT.owner = owner;
    try {
      script.set(IT_KEY, "1");
    } catch (e) {
      // no store in this context
    }
    log("TRAVEL", `instant transmission off: ${why}`);
    return;
  }
  ref.setValue(true);
  IT.off = false;
  IT.owner = null;
  try {
    script.remove(IT_KEY);
  } catch (e) {
    // no store in this context
  }
  log("TRAVEL", `instant transmission back on: ${why}`);
}

// empty first, else anything but a teleport item
function harmlessSlot() {
  for (let i = 0; i < 8; i++) if (!player.itemInfo(i)) return i;
  const ether = player.etherwarpSlot();
  for (let i = 0; i < 8; i++) {
    const it = player.itemInfo(i);
    if (i === ether || !it) continue;
    const text = [it.id || "", util.stripColor(it.name || ""), ...Array.from(it.lore || []).map((l) => util.stripColor(l))].join(" | ");
    if (!TELEPORT.test(text)) return i;
  }
  return -1;
}

// opts: log(kind, msg), walk {x,y,z} feet spot to end on, walkRange, landing() -> block warps aim for, distance()
// for progress, arrived() once there, optional nextLanding() -> true if it switched landing() to another block worth
// a try, optional landings() -> other blocks to warp onto when landing() has no route, then walk on, optional
// noEtherwarp (true, or a function read every tick) to walk, optional allowQueenDen for a trip into
// the goblin queen's den, optional noWarpZone { name, x0, x1, z0, z1 }: the jungle temple's fitted box, used when
// the structure scanner has no bomb zone for it, optional approach() -> block outside a no-landing box round the goal
// for warps to aim at instead of the edge on the straight line (null: the edge). tick() returns "moving", "arrived" or a failure reason string
