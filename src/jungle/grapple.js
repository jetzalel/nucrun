const HOOK_ID = "GRAPPLING_HOOK";
const COOLDOWN_MS = 2100;
const CONSIDER_MS = 500;
const REACH_MIN = 8;
const REACH_MAX = 45;
const MIN_SAVE = 12;
const WALK_BPS = 5;
const MIN_GAIN_S = 1;
// a hook this far under the feet on a hop that lands as high or higher is a pit hook (the pull out of the pit is all
// the model's guess): 11-18 hooks 0-6 under landed 14/14, these 12/20, the 8 failures settling where the model didn't
// put them. its saving counts at the landing rate, less a failed try. a hop down off a platform isn't one
const HOOK_DEEP = 6;
const DEEP_KEEP = 0.6;
const DEEP_FAIL_S = 1.5;
const deepHook = (p, anchor, land) => p.y - anchor.y > HOOK_DEEP && (!land || land.y >= p.y - 1);
const AIM_S = 0.4;
const HOOK_TICK_S = 0.075;
const PULL_S = 0.35;
const FLIGHT_TICK_S = 0.05;
const WATER_TOP = 0.9;
const EDGE_MARGIN = 0.6;
const EDGE_DROP = 0.6;
const REAIM_YAWS = [0, -4, 4, -8, 8];
const REAIM_PITCHES = [0, -2, 2, -4, 4, -6, 6, -12, -18, -24];
const CANDIDATES = 5;
const SUMMARY_MS = 3000;
const LAND_FLAT = 5;
const FLOOR_R = 7;
const FLOOR_DY_LO = 0.6;
const FLOOR_DY_HI = 1.1;
// travel walks on from the nearest *node* and gives up past OFF_ROUTE=8 from it, so a landing that is close to the
// route's line but far from any node is one travel sets the route aside on (11-11 18:46: 0.2 off its own prediction,
// 9.2 from a node, 47 "saved" blocks thrown away). 2 blocks of that budget are left for flight error
const LAND_NODE = 5;
const LAND_DY = 1.5;
// 135 settled reels 11-14..18 pulled 0.501 a block of offset (p10-p90 0.493-0.508)
const PULL_PER_BLOCK = 0.5;
const PULL_CAP = 3.9;
const PULL_UP = 1.0;
const JUMP_LIFT = 1.0;
const LIFT_SLACK = [0.75, 1.25];
const BODY_STEP = 0.9;
const GRID_XZ = 64;
const GRID_DOWN = 32;
const GRID_UP = 24;
// the sweeps start this far up (a -45 start took the first steep 3s hop over a 4.2s one); air reels look higher
const PITCH_UP = -10;
// an air reel: the hook reeled `reel` ticks after the cast wherever it flies. it has to land the same way reeled this
// many ticks early or late (live early reels hit 0.8-2 ticks on from our last sample)
const REEL_JIT = 1;
const REEL_TICK_S = 0.05;
const PITCH_DOWN = 12;
// standing high over the walk ahead (11-12: the top of the temple stairs, ~23 over the island) the hook has to go
// 35-40 down, past PITCH_DOWN: a search looks as far down as its lowest target node asks, plus a little
const PITCH_DOWN_MAX = 50;
const PITCH_DOWN_EXTRA = 8;
// a hop this good that passes the safety checks is taken without finishing the sweep: with the steep looks a full
// search took 3.4-5.2s while we walked on 6-18 (11-12), and the hops it found were stale by then
const EARLY_GAIN_S = 3;
// a safety variant may land at the lip of a drop this deep or less (user 11-12): a short step down, not a fall
const SMALL_DROP = 3;
// a landing this near the walk's end (the guardian, top of the temple stairs) skips the rest of it (user 11-12)
const GOAL_LAND = 7;
const GOAL_LAND_DY = 3;
// hops that landed, kept relative to the aim target (the temples all face the same way) and cast again from the same
// spot in any lobby without a search (user 11-12: the stair-top search took 3-4s and went stale)
const KEPT_HOPS_KEY = "hookHops";
const KEPT_HOPS_MAX = 8;
const KEPT_HOP_NEAR = 1.5;
const KEPT_HOP_DY = 1;
const KEPT_LANDED_OFF = 2;
// a search's length is predicted from how many looks it will make, at the measured cost of one (11-12: one 3-4s search
// inflated the guess for the next, a 0.3s one, which then planned 8 ahead and missed)
const MS_PER_LOOK_GUESS = 8;
const MS_PER_LOOK_BLEND = 0.3;
const MOVE_BPS_BLEND = 0.2;
const PITCH_STEP = 2;
// live pulls have read within ~3% of the model since the velocity read (11-11/12); 1.15 threw away the 5.6s hops off
// the top of the temple stairs (11-12, "pull 1.15: over 5 off the walk")
const PULL_SLACK = [0.9, 1.1];
// a cast on the run settles its hook ~1 block off the model (11-14 m25R: anchors 3.9 out settled at 2.9, nine hops onto
// the y114 floor all abandoned as landing short): a hop has to land safely with the anchor this much short or long too,
// which only short ground hooks fail
const ANCHOR_ERR = 1;
const ANCHOR_ERR_UNDER = 6;
const YAW_OFFSETS = [0, -8, 8, -16, 16, -24, 24];
const YAW_SAME = 3;
const SEARCH_TICK_MS = 6;
// a steep search (high over the walk) took 4-8.4s at 2 degree steps and 6ms a tick (11-12, top of the temple stairs)
const SEARCH_TICK_MS_STEEP = 10;
const PITCH_STEP_STEEP = 3;
// a safe landing off the walk still counts when it's this near the walk's end (the guardian), by the walk it saves
// against walking on from there at GOAL_WALK_FACTOR x the straight line (travel plans again from where we land)
const GOAL_PROGRESS_MAX = 30;
const GOAL_WALK_FACTOR = 1.6;
// and only from high above the walk's end (the stair top): lower down an off-walk landing near the guardian was the
// one beside the gate that walked back round (11-12 14:41)
const GOAL_PROGRESS_ABOVE = 10;
const SHORT_HOOK = 3;
// what the hook catches on that the block codes call open, and how near a second catch counts as the same spot
const PLANT = /short_grass|tall_grass|fern|flower|bush|sapling|vine|dandelion|poppy|tulip|orchid|allium|azure|daisy|lily|seagrass|kelp|roots|sprouts|moss_carpet/;
const CATCH_SAME = 1.2;
const CATCHES_MAX = 20;
const CATCHES = [];
const SETTLE_SAVE_MIN = 8;
const SETTLE_SAVE_SHARE = 0.4;
const PREDICT_MAX = 16;
const PREDICT_SAME = 0.75;
const AIMED_SAY_MS = 3000;
// a bobber hanging off a line held by a running player never reads dead still (11-11 19:33: 0.4 from where the model
// put it, yet "never settled"), so a hop cast on the run settles on a looser reading
const HOOK_STILL = 0.02;
const HOOK_STILL_RUN = 0.2;
const HOOK_AIR_STILL_MS = 250;
// what a hop really costs, measured from the plan to the landing. the analytic guess came to ~1.3s while live hops
// took 2.8s (11-11 19:37), which let hops that lose a second pass the "1s quicker" test
const HOP_MS_BLEND = 0.3;
const HOP_SAMPLES_MIN = 2;
// travel gives the route up when we are OFF_ROUTE=8 from its nearest node, and it checks that the moment a hop ends:
// starting one from further off than this throws the route away on any abandon, however well the hook flew
const START_ON_WALK = 6;
// closing on the target eats an aimed hop's gain while we line the shot up, so one is only started with enough margin
// to still pay when the cast goes (11-11 19:45: started at 2.7s, refused a moment later for gaining under a second)
const AIM_GAIN_MARGIN = 0.6;
// a plan found mid sprint-jump is held for the feet to come down rather than thrown away (11-11 20:17 dropped a 6.8s
// hop that way); past this it has aged too much to trust
const HOLD_MS = 600;
// an aimed hop is judged by the ground it covers toward the target, not by the walk it leaves: the hook may bite the
// wall on the way in, and landing by the entrance is the point
const AIM_FAN_YAW = [0, -5, 5, -10, 10, -16, 16];
const AIM_FAN_PITCH = [0, -5, 5, -10, 10, 18, 26];
// the guardian walk's search (user 11-19 "we're overcomplicating the grapple hook"): every look in a grid round the
// walk's heading, scored by the walk it skips, kept only if aim, reel and pull errors still land on the walk
// landing spots aimed for along the walk ahead, and how far out
const AIM_SPOT_STEP = 2;
const AIM_SPOT_FROM = 8;
const AIM_SPOT_REACH = 64;
// looks tried onto one spot that land somewhere (each a full flight, ~1.5ms live)
const AIM_SPOT_TRIES = 4;
const AIM_REELS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
const AIM_SETTLE_UP = 4;
const AIM_SETTLE_DOWN = 8;
const AIM_SETTLE_PASSES = 4;
const AIM_SETTLE_NEAR = 0.5;
const AIM_SETTLE_DEG_PER_BLOCK = 2.5;
const AIM_PITCH_DEG_PER_S = 60;
const AIM_CAP_STRETCH = [1.3, 1.7];
// how far up the walk a search plans for: what searches have been taking (11-24: 2-6s live, the 45 block hops they found
// were 10 blocks behind us by then)
const AIM_AHEAD_S = 2;
const AIM_AHEAD_MIN_S = 0.8;
const AIM_AHEAD_MAX_S = 4;
const AIM_AHEAD_BLOCKS = 22;
const AIM_AHEAD_BLEND = 0.5;
// the walk stands behind the planned point: aimed again from where we are, quickly, or it's behind us too
const GRID_RECHECK_MS = 8;
// jumps go on until this near the planned point (a jump lands ~3.4 on)
const ARRIVE_GROUND = 5;
const GRID_TICK_MS = 6;
// the grapple only hops inside the temple, where the other way is walking (11-20 m40AR: 0 hops in 4 trips)
const GRID_MIN_GAIN_S = 1.0;
// 461 hops 11-19..23: landing this much higher 0 of 5, under this much walk saved 7 of 25
const LOSER_UP = 9;
const LOSER_SAVES = 16;
// take-offs from the guardian that never worked (0 of 7)
const LOSER_FROM = [{ dx: -4, dy: -6, dz: 24 }];
const LOSER_FROM_R = 2;
const LOSER_FROM_DY = 1.5;
// about break-even (0.04-0.11s a try): its cooldown can cost a better one ahead, so only after this long with nothing better
const WEAK_GAIN_S = 1.4;
const WEAK_FLAT = 12;
const WEAK_STEEP_PITCH = -55;
const WEAK_STEEP_GAIN_S = 1.8;
const WEAK_WAIT_MS = 2000;
const WEAK_STALE_MS = 4000;
const GRID_KEEP = 2;
const GRID_LAND_NODE = 3;
// a misaimed variant may lose this much of the walk the hop skips (~1s)
const GRID_SAFE_LOSS = 5;
// 302 casts 11-19..24 went -0.7..+1.8 off the model (p5-p95); 3 refused every hop from (379, 117, 487)
const GRID_SAFE_AIM = 2;
// a long hop may lose more of its walk and still be worth it
const GRID_SAFE_LOSS_SHARE = 0.3;
// a plan made for a point ahead waits this long at most for us to get there before it's rechecked from wherever we are
const GRID_ARRIVE_MS = 1500;
const AIM_ANCHOR_MIN = 3;
const AIM_MIN_PROGRESS = 6;
// 11-12: from the top of the temple stairs the entrance is ~64 flat out and the drop gives the pull its full flight,
// but nothing was tried past 45, so the one hop came 7s later at the bottom
const AIM_REACH_MAX = 70;
// an aimed landing has to be on the walk itself: 11-12 one landed 9.8 off it beside the gate, wrong side of the wall,
// and the walk went back round through the gate (~5s)
const AIM_LAND_NODE = 3.5;
const AIM_SETTLE_NODE = 4.5;
// user 11-12: hop only inside the temple, and only where a clear hop crosses a large gap the walk goes round: 20+
// blocks of walk skipped, and either 1.3x the flight in walk or 4+ blocks of flight with no floor under it
const GAP_SAVE = 20;
const GAP_RATIO = 1.3;
const GAP_AIR = 4;
const GAP_DROP = 3;
// user 11-14 (m105AS, out of the low basin at y104 below the y114 floor): a hop that also climbs this much is worth it
// without a gap, since the walk up is the slow part
const GAP_CLIMB = 3;
// walk nodes ahead the area fan also aims at: patch centres alone missed the one look onto the y107 patch (11-14)
const GAP_STEP = 0.5;
// a hop already chosen only has to still land on the walk and still save MIN_GAIN_S; MIN_SAVE is the search's own
// prefilter, and re-demanding it from 5-11 blocks on threw away 20 of 39 refreshed hops (11-11)
const VERIFY_SAVE = 0;
const HOOK_STEP = 0.4;
// a hook dropped from the top of the temple stairs is still falling at 40 ticks ("hooked nothing" x24, 11-12)
const HOOK_TICKS_MAX = 70;
const STILL = 0.01;
// 4 refusals ever seen, the last 11-12; kept for good at 5 (any height) that one blocked 160 of 346 long trips' searches
const REFUSED_RADIUS = 2.5;
const REFUSED_DY = 4;
const REFUSED_KEEP_MS = 3 * 24 * 3600 * 1000;
const AIM_MS = 1500;
const AIM_TRIES = 3;
// ticks either side of a grid air reel's planned tick in which its middle lead alone decides
const PLANNED_REEL_WINDOW = 1.5;
// re-aims at a grid hop's landing spot while the walk carries us on before it's given up
const AIM_SPOT_REAIMS = 6;
const RESPOT_R = 10;
const RESPOT_TRIES = 8;
const RESPOT_MS = 40;
// a grid hop waits this long at most after its turn for the walk's slide to stop (below STOP_SLIDE b/t)
const STOP_WAIT_MS = 600;
const STOP_SLIDE = 0.03;
const AIM_WALK_YAW = 25;
// a reel pulls toward the bobber wherever it is, flying or settled (user 11-18). the first live early reel pulled 0.8
// ticks on from the client's last sample (manual reels 11-14..17: 1.2-2), and the jump adds 1 tick before the click.
// the band is kept narrow: under the pull cap a tick of lead moves the landing ~2 blocks, and 03:19 a 1.75-4.5 band
// over patchy temple ground never agreed while the hook passed three good spots
// 0.45 on from the first guess: 345 reels 11-19..23 pulled 1.7 ticks on from the last sample (median, every day), not 1.25
const EARLY_LEADS_JUMP = [1.95, 2.7, 3.45];
const EARLY_LEADS_REEL = [0.95, 1.7, 2.45];
// walk an early reel may give up against the planned settled hook, for not waiting out the flight and the settle
const EARLY_GIVE = 2;
const EARLY_WHY_KEEP = 14;
// an early reel given up at the click is tried again once back on the ground, this many times a hop
const EARLY_DROPS_MAX = 2;
const EARLY_MIN_MS = 100;
// a hook stopped in the air this many samples is reeled where it is; its pull has to land safely too had it moved
// on this many ticks at its last flying speed (11-19 01:44: a 2 tick pause, then 0.9 on, the pull capped and landed 6
// left of the plan on a ledge the chain never left)
const AIR_STALL_TICKS = 3;
const AIR_RESUME_TICKS = 1;
const TICK_MS = 50;
const HOOK_SPAWN_MS = 700;
const HOOK_SETTLE_MS = 600;
const HOOK_MS_PER_TICK = 80;
const JUMP_MS = 400;
const PULL_MS = 800;
const VEL_PULL_SLACK = 0.05;
const LIFTOFF_MS = 150;
const FLIGHT_MS = 4000;
const RETRY_MS = 1000;
const NO_PULLS_TO_STOP = 2;
const EYE = 1.62;
const SIDE = 0.16;
const MOTION = "CLIENTBOUND_SET_ENTITY_MOTION";
const REFUSED = /^(A magical force surrounding this area prevents you from using your grappling hook!|You cannot use this item here!)/;
const TOO_SOON = /^Whoa! Slow down there!/;

const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const rad = (deg) => (deg * Math.PI) / 180;
const wrap = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;
const clamp = (v, cap) => Math.max(-cap, Math.min(cap, v));

let refusedAt = 0;
let tooSoonAt = 0;
let motion = null;
let lobbyOff = null;
let useAt = 0;
let hopPhase = null;
let refusedSpots = [];
let keptRefusals = null;
const motions = [];
const REFUSED_KEY = "hookRefusals";
const REFUSED_KEPT_MAX = 12;
const store = typeof script !== "undefined" && script && script.get && script.set ? script : null;

// #include grapple/memory.js
// #include grapple/physics.js
module.exports = function createGrapple(opts) {
  const aimTarget = typeof opts.aimAt === "function" ? opts.aimAt : null;
  const within = typeof opts.within === "function" ? opts.within : null;
  let outsideSaid = false;
  const { log } = opts;
  const goalOf = typeof opts.guardian === "function" ? opts.guardian : null;
  let gridSearch = null;
  let weakSince = 0, weakSeenAt = 0;
  let gridSaidCost = false;
  let hop = null;
  let nextAt = 0;
  let consideredAt = 0;
  let noPulls = 0;
  let tried = new Set();
  let announced = false;
  let noHookSaid = false;
  let flown = new Map();
  let msPerLook = MS_PER_LOOK_GUESS;
  let moveBps = WALK_BPS;
  let aimAheadS = AIM_AHEAD_S;
  let lastTickP = null;
  let lastTickAt = 0;
  let aimedSaidAt = 0;
  // why no hop is being looked for, said when it changes and every few seconds (11-14: 17s of silence past a good hop)
  let idleWhy = null, idleSaidAt = 0;
  const idle = (why, now) => {
    if (why !== idleWhy || now - idleSaidAt >= AIMED_SAY_MS) log("GRAPPLE", `not searching: ${why}`);
    if (why !== idleWhy || now - idleSaidAt >= AIMED_SAY_MS) idleSaidAt = now;
    idleWhy = why;
    return null;
  };
  let offWalkSaidAt = 0;
  let held = null;
  let hopMs = 0;
  let hopSamples = 0;
  let search = null;

  // #include grapple/landing.js
  // #include grapple/grid.js
  // #include grapple/search.js
  // #include grapple/steps.js
  return {
    worthTaking,
    active: () => hop !== null,
    // a hop under way or lined up: it's cast from the ground, so no jump is started (strides.js). jumping on while
    // candidates are checked took hops from 17 in 26 trips to 1 in 5, with two falls (11-24 13:52-14:05)
    wantsGround: () => !!(hop || held || search || (gridSearch && gridSearch.phase !== "aim" && !(gridSearch.phase === "arrive" && gridSearch.toGo > ARRIVE_GROUND) && (gridSearch.safe.length || gridSearch.ci < gridSearch.cands.length))),

    tick(nodes, p) {
      const now = Date.now();
      if (aimTarget) placeBlockers(aimTarget());
      const wasAt = lastTickP, wasAtMs = lastTickAt;
      lastTickP = { x: p.x, y: p.y, z: p.z };
      lastTickAt = now;
      // the pace we really walk at (the temple slows us to 144-194): what a search's prediction runs ahead at
      if (!hop && wasAt && now > wasAtMs && player.onGround()) {
        const bps = flat(p, wasAt) / ((now - wasAtMs) / 1000);
        if (bps > 1 && bps < 15) moveBps = moveBps * (1 - MOVE_BPS_BLEND) + bps * MOVE_BPS_BLEND;
      }
      if (!hop && within && !within(p)) {
        search = null;
        held = null;
        if (!outsideSaid) log("GRAPPLE", `outside the temple at ${fmt(p)}: no hops until inside it`);
        outsideSaid = true;
        return null;
      }
      if (hop) {
        if (nodes) hop.nodes = nodes;
        const res = STEPS[hop.phase](now);
        hopPhase = hop ? hop.phase : null;
        return res;
      }
      if (lobbyOff || now < nextAt || !nodes || nodes.length < 2) {
        search = null;
        if (goalOf) idle(lobbyOff ? `off for this lobby (${lobbyOff})` : now < nextAt ? `cooling down ${((nextAt - now) / 1000).toFixed(1)}s` : "no walk", now);
        return null;
      }
      if (search && search.nodes !== nodes) search = null;
      if (gridSearch && gridSearch.nodes !== nodes) gridSearch = null;
      const slot = hookSlot();
      if (held && (now - held.at > HOLD_MS || held.nodes !== nodes || player.fishingHook())) {
        log("GRAPPLE", `hop worth ${held.plan.gain.toFixed(1)}s dropped: ${now - held.at > HOLD_MS ? `still off the ground ${now - held.at}ms on` : "the walk or the hook changed"}`);
        held = null;
      }
      if (held && slot >= 0 && player.onGround()) {
        const take = held.plan;
        const waited = now - held.at;
        held = null;
        log("GRAPPLE", `hop worth ${take.gain.toFixed(1)}s held ${waited}ms for the feet to come down`);
        return begin(take, p, slot, nodes, now);
      }
      if (goalOf) {
        if (slot < 0) return idle("no Grappling Hook in the hotbar", now);
        if (player.fishingHook()) return null;
        // the basin's walk is half jumps (11-14: a 31-look search took 2.1s live): the search runs on in the air, and a
        // hop it finds there is held for the feet to come down like any other
        const airborne = !player.onGround();
        const t0 = aimTarget ? aimTarget() : goalOf();
        const known = keptRefusalOffsets().map(o => ({ x: t0.x + o.dx, y: t0.y + (o.dy || 0), z: t0.z + o.dz }));
        if (refusedSpots.concat(known).some((o) => nearRefusal(o, p))) { gridSearch = null; return idle(`within ${REFUSED_RADIUS} of a spot the server refused the hook`, now); }
        idleWhy = null;
        const plan = worthTaking(gridPlan(nodes, p, blocksAround(p), now), p, t0, now);
        if (plan && airborne) {
          held = { plan, at: now, nodes };
          return null;
        }
        return plan ? begin(plan, p, slot, nodes, now) : null;
      }
      // a hop kept from an earlier trip, cast from (near) the same spot: checked once more here, no search
      if (!search && slot >= 0 && player.onGround() && !player.fishingHook()) {
        const kept = keptFrom(nodes, p, now);
        if (kept) return begin(kept, p, slot, nodes, now);
      }
      if (!search) {
        if (now - consideredAt < CONSIDER_MS) return null;
        consideredAt = now;
        if (slot < 0 && !noHookSaid) {
          noHookSaid = true;
          log("GRAPPLE", "no Grappling Hook in hotbar slots 1-9, no grapple hops this trip");
        }
        if (slot < 0 || !player.onGround() || player.fishingHook()) return null;
        const t0 = aimTarget ? aimTarget() : null;
        const known = t0 ? keptRefusalOffsets().map((o) => ({ x: t0.x + o.dx, y: t0.y + (o.dy || 0), z: t0.z + o.dz })) : [];
        if (refusedSpots.concat(known).some((o) => nearRefusal(o, p))) return null;
        const offWalk = nodes.reduce((m, n, i) => Math.min(m, i ? lineOff(nodes[i - 1], n, p) : d3(n, p)), Infinity);
        if (offWalk > START_ON_WALK) {
          if (now - offWalkSaidAt > AIMED_SAY_MS) {
            offWalkSaidAt = now;
            log("GRAPPLE", `no hop from ${fmt(p)}: ${offWalk.toFixed(1)} off the walk already, an abandon here would cost the route`);
          }
          return null;
        }
        const aimed = aimedPlan(nodes, p, blocksAround(p), now);
        if (aimed) return begin(aimed, p, slot, nodes, now);
        if (!announced) {
          announced = true;
          log("GRAPPLE", `grappling hook in hotbar slot ${slot + 1}: hopping the walk, pull ${PULL_PER_BLOCK} x the hook's flat offset (max ${PULL_CAP} an axis), ${PULL_UP} up, jump then reel`);
        }
        search = startSearch(nodes, p, !!wasAt && flat(wasAt, p) > 0.01);
      }
      let plan = stepSearch(search);
      if (plan === undefined) return null;
      const planned = search.p, startedFrom = search.from, ahead = search.ahead, searchStartedAt = search.startedAt, looks = search.looks;
      search = null;
      const took = Date.now() - searchStartedAt;
      if (looks > 0) msPerLook = msPerLook * (1 - MS_PER_LOOK_BLEND) + (took / looks) * MS_PER_LOOK_BLEND;
      if (plan) {
        const off = flat(planned, p);
        const aim = ahead > 0
          ? `planned ${ahead.toFixed(1)} up the walk from ${fmt(startedFrom)} to ${fmt(planned)}, ${off.toFixed(1)} from where that put us`
          : `planned from ${fmt(planned)}, the walk moved ${off.toFixed(1)}`;
        if (off > PREDICT_SAME) {
          const reaimSt = {};
          const refreshed = reaim(p, plan.cast, nodes, blocksAround(p), reaimSt);
          if (refreshed) {
            log("GRAPPLE", `hop search took ${took}ms, ${aim}: re-aimed from ${fmt(p)}, still ${refreshed.gain.toFixed(1)}s quicker`);
            plan = refreshed;
          } else {
            log("GRAPPLE", `hop search found ${plan.gain.toFixed(1)}s, took ${took}ms, ${aim}: no hop from here now (${whyNot(reaimSt)})`);
            plan = null;
          }
        } else {
          log("GRAPPLE", `hop search took ${took}ms, ${aim}: casting it as planned`);
        }
      }
      if (!plan) return null;
      // a plan that survived the search and the refresh still got dropped here without a word (11-11: trips with two
      // refreshed hops and no cast at all)
      const blocked = slot < 0 ? "no hook in the hotbar" : !player.onGround() ? "not on the ground" : player.fishingHook() ? "a hook is already out" : null;
      if (blocked === "not on the ground") {
        held = { plan, at: now, nodes };
        return null;
      }
      if (blocked) {
        log("GRAPPLE", `hop from ${fmt(p)} worth ${plan.gain.toFixed(1)}s dropped: ${blocked}`);
        return null;
      }
      return begin(plan, p, slot, nodes, now);
    },

    stop() {
      if (hop) abandon("trip stopped");
      gridSearch = null;
      hopPhase = null;
      search = null;
      held = null;
      tried = new Set();
    },
  };
};

const SAMPLE_PULL_MS = 4000;
const SAMPLE_MAX_MS = 15000;
const SAMPLE_NO_REEL_MS = 500;
const f3 = (p) => `(${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)})`;

// the offline hop table judges pit hooks the same way (dev/jungle_hop_table.js)
module.exports.deepSave = (feet, anchor, land, save) => (deepHook(feet, anchor, land) ? save * DEEP_KEEP - DEEP_FAIL_S : save);

module.exports.createSampler = function createSampler(log) {
  let s = null;
  let seenUse = 0;
  let hookWasOut = false;

  function end(why) {
    const p = player.pos();
    log(`END ${why} after ${((Date.now() - s.t0) / 1000).toFixed(2)}s at ${f3(p)}: cast from ${f3(s.castFrom)}${s.reelAt ? `, reeled ${((s.reelAt - s.t0) / 1000).toFixed(2)}s from ${f3(s.reelFrom)} with the hook at ${s.hookAtReel ? f3(s.hookAtReel) : "-"}${s.pull ? `, pull ${f3(s.pull)} b/t${s.pullBy ? ` (${s.pullBy})` : ""}` : ", no pull seen"}` : ", never reeled"}`);
    s = null;
  }

  return {
    tick() {
      const now = Date.now();
      const p = player.pos();
      const held = player.itemId(player.heldItemSlot()) === HOOK_ID;
      const hook = player.fishingHook();
      const used = useAt > seenUse;
      seenUse = useAt;
      if (used && held && !hookWasOut) {
        if (s) end("cast again");
        s = { t0: now, tick: 0, castFrom: p, lastHook: null, motionAt: now };
        log(`CAST from ${f3(p)} look (${player.yaw().toFixed(2)}, ${player.pitch().toFixed(2)})${hopPhase ? ` hop=${hopPhase}` : ""}`);
      } else if (used && held && s && !s.reelAt) {
        s.reelAt = now;
        s.reelFrom = p;
        s.hookAtReel = s.lastHook;
        log(`REEL from ${f3(p)} hook ${s.lastHook ? f3(s.lastHook) : "-"} offset ${s.lastHook ? f3({ x: s.lastHook.x - p.x, y: s.lastHook.y - p.y, z: s.lastHook.z - p.z }) : "-"}`);
      }
      hookWasOut = !!hook;
      if (!s) return;
      for (const m of motions) {
        if (m.at <= s.motionAt) continue;
        s.motionAt = m.at;
        if (s.reelAt && !s.pull && m.at >= s.reelAt) s.pull = m.v;
        log(`MOTION ${f3(m.v)} b/t, ${s.reelAt ? `${m.at - s.reelAt}ms after the reel` : "before any reel"}`);
      }
      if (s.reelAt && !s.pull && player.motionY() >= PULL_UP - VEL_PULL_SLACK) {
        s.pull = { x: player.motionX(), y: player.motionY(), z: player.motionZ() };
        s.pullBy = "velocity";
        log(`PULL ${f3(s.pull)} b/t in the player's velocity ${now - s.reelAt}ms after the reel, no motion packet`);
      }
      const at = hook ? { x: hook.x, y: hook.y, z: hook.z } : null;
      const step = at && s.lastHook ? d3(at, s.lastHook) : null;
      if (at) s.lastHook = at;
      log(`S +${((now - s.t0) / 1000).toFixed(2)}s #${s.tick++} player=${f3(p)} v=${f3({ x: player.motionX(), y: player.motionY(), z: player.motionZ() })} ground=${player.onGround() ? 1 : 0} look=(${player.yaw().toFixed(1)}, ${player.pitch().toFixed(1)}) held=${held ? "hook" : player.heldItemSlot() + 1} hook=${at ? `${f3(at)}${step !== null ? ` moved ${step.toFixed(3)}` : ""}` : "-"}${hopPhase ? ` hop=${hopPhase}` : ""}`);
      if (now - s.t0 > SAMPLE_MAX_MS) return end("sampling cap");
      if (!s.reelAt && !hook && now - s.t0 > SAMPLE_NO_REEL_MS) return end("hook gone without a reel");
      if (s.reelAt && !player.onGround()) s.flew = true;
      if (s.flew && player.onGround() && !hook) return end("landed");
      if (s.reelAt && now - s.reelAt > SAMPLE_PULL_MS) return end("no landing in 4s");
    },
  };
};
module.exports.topIn = topIn;
