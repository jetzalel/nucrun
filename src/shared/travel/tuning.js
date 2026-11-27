// the nucleus to bal trip alone takes ~45s, so only give up once it stops getting closer
const STALL_MS = 20000;
const PROGRESS = 5;
const STILL_PER_TICK = 0.03;
const TRIP_GAP_MS = 1000;
// a stall toward a goal that stalled within STALL_MEMO_MS before, no STUCK_GAIN closer than then: the retry from
// here found no way out, so the reason says so and the run goes back to the nucleus (11-05 goblin: 3 tries, 3m)
const STALL_MEMO_MS = 240000;
const STUCK_GAIN = 10;
const SAME_GOAL = 10;
// stalls this close are about how the end spot counts arrival (bal's ledge at 1.2), not about being trapped
const STUCK_NEAR = 5;
const PLANNER_RANGE = 90;
const EDGE_RANGE_STRETCH = 1.4;
const ALT_LEVEL = 5;
const ALT_NEARER = 0.5;
const ALT_LANDING_TRIES = 6;
// a goal landing the native planner calls not standable from two starts this far apart is swapped, for the lobby, for
// the nearest landable blocks beside it, a few a round (11-19: divan (756, 86, 332) 23x, m197J precursor (656, 117,
// 770) 13x, trips 23-25s while every etherwarp ask failed and a goal ring spot was only tried ~18s in)
const UNSTANDABLE_STARTS = 5;
const BESIDE_R = 2;
const BESIDE_TRIES = 3;
const LANDING_ASKS = 4;
const LANDING_LOOK = 16;
const OPEN_BLOCK = /(^|:)(cave_)?air$/;
// the planner's search time per query (polinex default 75ms); long climbing routes failed in ~0.15s at the default
const PLANNER_BUDGET_MS = 400;
// a walk to the goal itself is only asked for when it's loaded and this close; further out a leg heads part way
const WALK_PLAN_RANGE = 110;
// nav.findPathAsync took 9s to say no_path to the den (goblin); the queue can't wait that long for one answer
const ETHER_QUERY_MS = 3000;
const WALK_QUERY_MS = 5000;
const PRICE_QUERY_MS = 3000;
// a leg part way there ends this far out at most (the loaded area is ~96), and has to gain at least this much
const FRONTIER_MAX = 80;
const FRONTIER_MIN = 20;
const SEARCH_LEG = "terrain search point";
// a terrain search over this little ground, ending this close to its start, says the spot is a pocket (the ledge read
// 255-258); this many are learned per goal and lobby
const POCKET_MAX = 400;
const POCKET_REACH = 4;
const POCKETS_MAX = 3;
const POCKETS = new Map();
// while walking with warps allowed, ask this often whether warping the rest is quicker, and switch only for this much
const BETTER_EVERY_MS = 1500;
const BETTER_SAVES_S = 1.5;
const EXPLORE_EVERY = 5;
// a kept route this quick isn't looked past every EXPLORE_EVERY uses (11-19 m193A: 35 such looks, none beat the kept
// route; goblin king 7.8s kept vs 15-28s fresh, bal 10s vs 20-25s, ~4s a full run)
// 11-25: precursor at 19.6 b/s and divan at 19.5 looked past for 3-5s, given up both times
const EXPLORE_POOL_BPS = 15;
const ASIDE_MIN = 3.5;
const ASIDE_MAX = 5.5;
const ASIDE_TRIES = 6;
const WARP_PENALTY_S = routemem.WARP_COST_S;
// with mana in hand a warp is priced near its own time (user 11-11: walk warps only when mana is tight); the jungle
// walked its 42 and 31 block warps at ~6.6 b/s against the 12 the price assumed, 3-4s slower than main's two warps
const WARP_PENALTY_FULL_S = 1;
// a walk dipping this far under both its ends goes through the caves (11-03: goblin from the nucleus y109 down to 68,
// jungle 106 down to 74 and 59, both lost there 20-30s): turned down by a strict round, never taken without a warp to
// weigh it against, and lost to that warp
const WALK_DIP = 15;
// a walk longer than this that climbs or drops more than WALK_FLAT_SPAN isn't taken without the warp route weighed
// against it: polinex's follower cuts the corners of long sparse walks off ledges (11-03: precursor x3, goblin,
// jungle fell 30-40 off climbing walks out of the nucleus); flat ones stay walked
const WALK_OUTRIGHT_MAX = 40;
const WALK_FLAT_SPAN = 4;
// this far under the walk's nearest node, we fell off it: planned again from here at once
const FALL_DY = 5;
const FALL_LAND_MS = 3000;
const FALL_BACK_MAX = 60;
const EXPLORE_BPS = 12;
// a slow kept route's start studied later (see studyLater): budgets far over a trip's, as no trip waits on it
const STUDY_BUDGET_MS = 1000;
const STUDY_QUERY_MS = 8000;
const STUDY_MIN = 60;
const STUDY_AGAIN_MS = 10 * 60 * 1000;
// a plan's estimate, never run: priced up, and kept only well under the kept way's real time
const STUDY_PESSIMISM = 1.2;
const STUDY_BETTER = 1.15;
// memory every area's copy of the shared files sees (the bundle loads them once per area), kept for the script's life
const LOBBY = globalThis.__nucLobby || (globalThis.__nucLobby = {});
const STUDIED = LOBBY.studied || (LOBBY.studied = new Map());
// with mana in hand (11-11: bal's kept walk ran ~14 b/s, 22s, while a fresh plan with warps and IT did 227 in 9.2s)
const EXPLORE_BPS_FULL = 18;
// fresh looks past a slow kept route, per goal per lobby: the warp price flips 1s/4s with mana, and every flip used to
// look again (11-14: the jungle explored 8 times, its temple walk can never reach 18 b/s; 17:28 one wandered off, +15s)
const EXPLORE_PER_LOBBY = 2;
const EXPLORED = LOBBY.explored || (LOBBY.explored = new Map());
// a trip that can't be kept (part of it by IT) beating the kept route it looked past by this much forgets that route
const KEPT_BEATEN_MS = 3000;
// an exploring trip this far behind the kept route it looked past goes back onto it (11-17 23:47 precursor: the fresh
// plan followed recorded terrain into the tunnels under the robot, no way up: 63s and a failed run)
const EXPLORE_BEHIND_S = 3;
const EXPLORE_CHECK_MS = 500;
const EXPLORE_BACK_MIN = 30;
// a quick kept route is never looked past, so a quicker way it missed is never found (11-25 m10DR: the king trip
// replayed a ledge route at ~7.5s while a dug tunnel beside it was ~6s). every SEED_EVERY uses one trip plans
// afresh with the search kept off the kept route's landings, and keeps what it found if it's priced quicker
const SEED_FIRST_USE = 2;
const SEED_EVERY = 4;
const SEED_PER_LOBBY = 2;
const SEED_MIN = 100;
const SEED_AVOID_R = 6;
const SEED_AVOID_DY = 2;
// landings this near the start or the goal stay usable: every way starts and ends there
const SEED_ENDS = 12;
// a kept route of one long IT chain has no landings to plan around, and its price is far under its time (23:48 bal:
// 1 point, priced ~1.9s for 8.7s, the look cost ~3s)
const SEED_MIN_POINTS = 3;
const SEED_GOAL_KEEP = 40;
// a fresh plan runs slower than its own replay will (11-25 den: 18.2s planned, 14.2s replayed)
const SEED_BEHIND_S = 8;
const SEEDED = LOBBY.seeded || (LOBBY.seeded = new Map());
// warp shortcuts on a walk (user 11-03: walking stays the main thing, but a straight warp that cuts out a good chunk
// of it is taken): while walking, the furthest node of the walk one warp can reach (SHORTCUT_RANGE straight) whose
// walk there costs SHORTCUT_MIN more than the straight line (terrain weighted, see walkCosts) is checked with a
// one-warp plan; taken when it's exactly one warp. a node it couldn't reach isn't asked again this trip
const SHORTCUT_RANGE = 55;
const SHORTCUT_MIN = 20;
const SHORTCUT_SIGHT_CHECKS = 8;
const SHORTCUT_AFTER_CAST_MS = 3000;
const MIN_WARP_HOP = 20;
const SHORTCUT_EVERY_MS = 1000;
// skip-ahead (user 11-17: divan's kept route warps, walks back, ITs and warps past the same spot): as each piece of a
// route starts, the furthest node left on it one warp reaches from here, when going the route's way there costs
// SKIP_MIN_S more than that warp; the route goes on from that node
const SKIP_RANGE = 55;
const SKIP_MIN_HOP = 8;
const SKIP_MIN_S = 0.5;
// each piece cut out also saves its turn and settle, which estimate() leaves out (11-17 divan: IT into the hole at
// (610, 99, 398) then a warp straight back up cost 1.55s, priced 0.5s; one warp from the walk's end did it)
const SKIP_PIECE_S = 0.3;
const SKIP_BACK = 3;
const SKIP_SIGHT_CHECKS = 12;
const SKIP_SIGHT_APART = 2;
// hop spots a walk reaches at most this cost per block gained (straight prices ~1.3) are tried before the warps
const GOOD_HOP_COST = 1.8;
const WALK_BPS = 12;
const ETHER_S = 0.82;
const IT_WALK_BPS = 5.6;
const IT_HOP_S = 0.25;
const IT_MANA = 45;
const IT_PACE_MIN = 0.5;
const IT_PACE_MAX = 4;
const IT_RETRY_MS = 15000;
// the failed target is banned anyway; 3s here kept 17 later warps as warps in the 19:50 lobby
const IT_MIXED_RETRY_MS = 1000;
const IT_BLIND_CLEAR = 12;
const IT_BLIND_STEP = 4;
const IT_SHORT = 40;
// past IT_SHORT the whole trip is still asked of polinex's IT planner, run as one travelTo chain like divan's keeper
// legs (user 11-18: bal's open tunnel "nearly the whole way instant transmissioning"); IT_SHORT only gates blind IT
const IT_CHAIN_RANGE = 400;
const IT_CHAIN_MS = 1500;
// a kept IT leg longer than this replays with no warp onto its landing to fall back on (none could be cast from there)
const IT_CHAIN_HOP_FAR = 60;
const CHAIN_SKIP_FROM = 8;
// a chain asked part way, from where the piece under way ends (11-18 21:20 bal: from the nucleus polinex's chain walked
// 58 steps, ~40.6s, while down the shaft it's an open tunnel): one ask at a time, a few a trip, taken on arrival there
const CHAIN_AHEAD_MS = 1000;
const CHAIN_AHEAD_ASKS = 3;
const CHAIN_AHEAD_NEAR = 4;
const CHAIN_AHEAD_SEGS = 2;
// asked only from a piece expected to run this long: the native side can't be stopped mid-query, and one asked from a
// short piece still held it at the next cast (11-19: 15 casts waited 12.4s on a cancelled chainahead, 10 went ahead)
const CHAIN_AHEAD_MIN_S = 1.2;
// bal's stand moves a few blocks trip to trip (319-326 x): the same chain was asked again every trip at 3
const CHAIN_SKIP_GOAL = 10;
// a hop ending level but a couple off is fine (11-11 goblin: 2.2 off, level, walked on); a block low was the pit
const IT_LAND_FLAT = 4;
const IT_LAND_LOW = 0.6;
// a kept route's landing this far off goes straight on when its next hop is an IT too
const IT_ON_OFF = 4;
const IT_ON_LOW = 2;
// a kept route's long IT leg gave up this often in a row: forgotten
const MEM_IT_FAILS = 2;
// on the target this close mid-flight ends the piece without waiting for polinex's finished()
const IT_THERE_FLAT = 1.5;
const IT_FALL = 6;
const IT_LOSSES_MAX = 2;
const IT_LOST_STEP = 4;
// 3 of 3,747 teleports in a chain came after the look had been still this long in the air (11-23/24 logs)
const IT_QUIET_TICKS = 8;
// nearer over the ground it can be the fall onto the landing
const IT_QUIET_FLAT = 12;
const IT_REASKS = 2;
const IT_SEG_MIN_MS = 1500;
const IT_SEG_SLACK = 3;
// a planned warp onto open ground this close and this level goes as instant transmission (user 11-18: IT mainly,
// etherwarp on major shortcuts). 11-16..18 logs: IT 13 blocks 0.55s, 26 0.81s, 43 1.23s; a warp ~0.6s at any length
const IT_OPEN_MIN = 6;
const IT_OPEN_MAX = 45;
// 11-18 20:02 goblin: a 7-out open-ground hop 3 up ended 2 below its landing and fell 9 off the stairs
const IT_OPEN_UP = 1;
const IT_OPEN_DOWN = 6;
const IT_OPEN_FLOOR = 4;
const IT_OPEN_STEP = 3;
const IT_GOAL_KEEP = 3;
const IT_NO_MOVE = 0.5;
const IT_PLAN_WAIT_MS = 300;
// drops the planner routes go as IT down to this (11-18 19:50 lobby: 24 of 25 IT hops 3+ down worked, median 0.5s,
// while 22 warps stayed warps for being 15-23 down). 50: bal's 45-down drop into the open shaft at (471, 61, 545) was a
// warp polinex couldn't see, routed as 3 warps, 1.7s every trip (20:57-21:03: 0 of 20 IT drops failed)
const IT_PLAN_DROP = 50;
// IT climbs up to this, planner-checked: 2,423 logged hops failed 2% level, 12-13% climbing, but a climb that works is
// as quick as a warp (median 0.5-0.7s) and failures cost ~2-3s only while a stall was waited out on a timer
// 24 (11-18 22:19-22:25): 16 of 35 warps stayed warps for 14-28 up while planned climbs failed 0 of 5; polinex's
// planner still has to route each one, and the warp stays as the fallback
const IT_UP_MAX = 24;
// an IT route to the goal that climbs is priced up this much for its failures, so a warp in hand can still win
const IT_CLIMB_S = 0.2;
// an IT hop that hasn't got this much closer for IT_STALL_MS has stalled; it may run on while it keeps closing,
// up to IT_SEG_MS_PER_BLOCK of its length; a fallback warp onto a landing we're already this much past is skipped
const IT_PROGRESS = 1;
const IT_STALL_MS = 900;
// before its first teleport an IT piece gets this long: polinex plans and turns first (11-19 first teleport median
// 0.53s, p95 0.84s), and 58 of 73 'stopped getting closer' at 0.9s had never moved; a jump this long in a tick is one
const IT_FIRST_MS = 1500;
// a long hop in the air longer: polinex mends its own path there (11-25 precursor: it was cut off 0.15s after the mend,
// then fell 45 into the caves)
const IT_FAR_STALL_MS = 1500;
// a walk that goes into a dead end and back out is cut across where the straight line is open floor (11-25 jungle:
// saved with a 16 block one, walked again every replay)
const SPUR_SAVE = 6;
const SPUR_CHORD = 12;
const SPUR_ARC = 45;
const SPUR_STEP = 1.5;
const SPUR_CHECKS = 12;
const IT_JUMP = 2.5;
// time a query of ours still holds the native side doesn't count against an IT piece before its first teleport, up to
// this: 21:15/21:19 a cancelled next/chainahead ran on ~1.5s past the cast and polinex routed the IT just as we cut it
const IT_BUSY_MAX_MS = 3000;
const IT_SEG_MS_PER_BLOCK = 60;
const IT_PAST_LANDING = 3;
// a walk stretch this long or more is asked of the IT planner; it goes as IT when that saves this much
const WALK_IT_MIN = 12;
const WALK_IT_SAVE_S = 0.5;
const WALK_IT_EXTRA_TELEPORTS = 2;
// a walk this short is the way into place, IT isn't asked over it
const POSITION_WALK = 10;
// mixing's IT asks stop here: 11-18 goblin stood 2.2s and 3.3s on them with a warp route in hand
const MIX_BUDGET_MS = 700;
// a planned IT hop may end this far (flat) off its warp's landing and walk the rest
const IT_LAND_LOOSE = 8;
// and this far above it, dropping onto it in the walk (ending below needs a climb back, still refused)
const IT_LAND_ABOVE = 3;
// and this far below it when the next piece is a warp or IT, cast from wherever we stand (20:35-20:51: 21 warps stayed
// warps for plans ending 2 below, the same 4 spots every trip, each followed by a hop on down)
const IT_LAND_BELOW = 3;
// one mixing ask still gets this long when the budget's nearly gone (its found routes come in ~140ms)
const MIX_QUERY_MIN_MS = 200;
// a background IT ask for a piece ahead: past this it's dropped (95% answer in under 300ms), the queue is one at a time
const IT_AHEAD_MS = 1000;
const MAX_WARP_CHAIN = 1;
// 80: 22:24 goblin's den kept a 61-flat hop a warp ("too far"), it never landed in two casts, 4.4s
const MIX_HOP_FLAT = 80;
// Blatant Etherwarp (Nuc Run's travel mode, user 11-20): etherwarp every leg a warp can reach, walking only where none
// can or for a few blocks; no instant transmission, no warp-chain limits, shortcuts asked as often as they come up.
// the governor sets globalThis.__nucBlatant to its setting's getter (unset: off, as in the dry runs)
const BLATANT_WALK_MAX = 10;
// a blatant warp skips the turn and the sneak tap but still costs a cast: priced this much over its flight, so a walk
// that's about as quick stays a walk (a user 11-22: "etherwarps in places where walking would be faster")
const BLATANT_WARP_PENALTY_S = 0.4;
// warps-only plans that found nothing, by lobby, start and goal (4-block cells): asked as warps and walks straight away
// next time (11-22 m82S bal pit: 15 warps-only no_paths in a row, 36 in one session for a user)
const ETHER_ONLY_NONE = LOBBY.etherOnlyNone || (LOBBY.etherOnlyNone = new Map());
const ETHER_ONLY_NONE_MAX = 400;
const BLATANT_SHORTCUT_EVERY_MS = 250;
// Blatant hands the trip to polinex's own blatant follower (etherwarp.blatantTo: its planner, holding sneak, the
// Etherwarp Engine's Rotate or 1 Tick mode) whenever no zone is near, and plans its own warps only if that gives up
// (user 11-21: our warps tapped sneak every cast, turned before each one and planned slowly)
const BLATANT_BUDGET_MS = 600;
function blatant() {
  try {
    const f = globalThis.__nucBlatant;
    return typeof f === "function" ? !!f() : !!f;
  } catch (e) {
    return false;
  }
}
// blatant: warps in a row on our route go to polinex as one blatantTo onto the run's last landing, so its 1 Tick
// follower sends them a tick apart without waiting on each teleport. one call per warp paid polinex's re-route of that
// warp (~0.3s) and a round trip each (user 11-26: "1t all the way through"; 11-26 jungle replay: 8 warps 0.38s each)
const CHAIN_MIN = 2;
// polinex lands warps up to ~70 out on a 61 reach (19:06: 69.6)
const WARP_REACH_SLACK = 15;
const CHAIN_BASE_MS = 1500;
const CHAIN_PER_WARP_MS = 400;
// polinex picks its own landings toward the run's end: none of ours, nor the straights between, this near a zone
const CHAIN_CLEAR = 12;
const CHAIN_STAND = 2;
// polinex that can't aim the chain retries for ~1s and sends nothing (11-26 17:37 precursor), or lands one warp of it
// and replans after 300ms still, over and over (17:34 goblin: 3.5s for 4 warps): the rest go one at a time sooner
const CHAIN_FIRST_MS = 600;
// counted from standing still on the ground: polinex waits out the fall onto its landing first, ~5 ticks at 14-22 fps
// (18:3x: 15 of 45 chains dropped 450ms after the teleport, mid-fall)
const CHAIN_STALL_MS = 700;
const CHAIN_STALL_CAP_MS = 1500;
const CHAIN_STALLS_OFF = 2;
// a run whose chain polinex couldn't start is cast one warp at a time for the rest of the lobby; a stall only after
// CHAIN_STALLS_OFF of them (18:41: one stall turned jungle's chains off, every later trip cast 4-5 singles)
const CHAIN_OFF = LOBBY.chainOff || (LOBBY.chainOff = new Set());
const CHAIN_STALLS = LOBBY.chainStalls || (LOBBY.chainStalls = new Map());
// chains polinex wouldn't start or gave up on, this many in one trip: the rest of the trip goes one warp at a time
// (11-27 01:35 bal pit: 10 chains, each onto a new end so never off, ~600ms of nothing each)
const CHAIN_TRIP_FAILS = 2;
// a landing etherwarp couldn't land on is out for the trip while we cast from near there; from elsewhere it may land
// (11-27 01:35 bal pit: 20 warps onto the same 4 blocks over the hole floor, from 15 under, none landed)
const LAND_BAN_R = 1.5;
const LAND_BAN_DY = 1.5;
const LAND_BAN_NEAR = 4;
// a walk between warps that went back to a warp and missed: walked again for the lobby (see warpsOnly)
const WALK_KEPT = LOBBY.walkKept || (LOBBY.walkKept = new Set());
// item uses that went out (none we cancelled), so the log shows how far apart a chain's warps were really sent
const USES_SENT = LOBBY.usesSent || (LOBBY.usesSent = []);
const MIX_HOP_DY = 8;
const MIX_MAX_TELEPORTS = 5;
const MIX_LAND_FLAT = 4;
const MIX_LAND_DY = 1.5;
const MIX_BACK = 2;
const MIX_TRIES = 6;
const SMOOTH_RATIO = 1.3;
const SMOOTH_YOYO = 8;
const SMOOTH_TRIES = 4;
// running a route
const NODE_REACHED = 1.5;
// a walk that only leads to where the next warp is cast from: this close (and about level) we warp from here instead
// of walking there first (11-02: 44 of these 1-3 node walks, ~0.3-1s each); polinex finds its own way if it can't see
const WARP_FROM_NEAR = 3;
const WARP_FROM_DY = 1.5;
const END_REACHED = 1.2;
const SEG_SETTLE_MS = 250;
// polinex's walker cuts corners and jumps: only this far off the line flat counts as off it (5 in 3d dropped good walks)
const OFF_ROUTE = 8;
const OFF_ROUTE_MS = 1000;
// off a kept walk but still closing on the goal is the follower taking its own line, not a broken route (00:49
// jungle: 30.9 off a 51-node walk along z 583, arrived anyway, the route was forgotten for it)
const OFF_ROUTE_CLOSING_MS = 1500;
// a follower that falls off a ledge walks back up to the node it missed and falls again: back over the same spot
// LOOP_RETURNS times inside LOOP_WINDOW_MS, no LOOP_GAIN closer (00:46 jungle (351, 98, 534): 20s of 5-block laps
// the 3-in-2s stall check never caught, two trips failed)
const LOOP_SAMPLE_MS = 250;
const LOOP_WINDOW_MS = 8000;
const LOOP_SPAN_MS = 4000;
const LOOP_NEAR = 1.5;
const LOOP_RETURNS = 2;
const LOOP_GAIN = 3;
// a kept warp landing mined away: a standable block this close to it in sight is warped onto instead (00:42 jungle:
// (400, 111, 584) went to air and the whole 22s route was forgotten for it)
const LANDING_SWAP_XZ = 2;
const LANDING_SWAP_DOWN = 3;
const LANDING_SWAP_UP = 1;
const LANDING_SWAP_CHECKS = 12;
// warps land in 0.35-0.6s; a walk that's not moving or a warp that hasn't landed is replanned after these
const SEG_STUCK_MS = 2000;
const HOP_STALL_GRACE_MS = 4000;
const WARP_TIMEOUT_MS = 2000;
// a cast's first call plans on the game thread behind polinex's native mutex: with one of our queries still running
// the game froze 0.6-4.8s (11-18 goblin, 30 casts). the cast waits for it here instead, up to this long
const CAST_HOLD_MAX_MS = 1500;
const CAST_HOLD_TICK_MS = 150;
// a cast waits this long at most for the native side to come back from a slow spell (it froze the game 2-5s instead)
const CAST_SLOW_MAX_MS = 4000;
// a cast call that held the game thread this long says the native side is slow, as a query far over budget does
const NATIVE_FREEZE_MS = 600;
// a call this slow held the game thread: logged, and the landing timeout starts after it
const SLOW_CALL_MS = 150;
// a walk that hasn't got this far from where it was SEG_STUCK_MS ago is stuck: a follower jittering back and forth
// at the nucleus (a player's log 11-03, 19:11: +-1 block for 35s, retried the same kept route) kept a 1 block test happy
const STUCK_RADIUS = 3;
// a stuck walk that didn't move this far at all is frozen (wedged), not just slow
const FROZEN = 0.3;
const NUDGES = 3;
// a walk that froze in place: routes planned from this close keep their warps instead of walking them (11-11 bal:
// the same walk west off (440, 124, 568) froze four times, each replan walked the first warp again)
const FROZEN_KEEP_WARPS = 4;
const FROZEN_KEEP_MS = 60000;
const NUDGE_TURN_MS = 200;
// a walk that hasn't left its start this long after it began is handed to the walker again, from the nodes ahead
// (11-04: a kept route's first walk at the nucleus shuffled in place 2s, then the route was forgotten, divan 19s)
const START_KICK_MS = 1000;
const START_KICK = 0.6;
// a walk pressed still against a block's corner this long steps round it through the block beside us: the walker cuts
// diagonals into corners (11-19 m193A: 13 jungle trips pinned at (399.3, 117, 417.8) on (398, 117, 418), up to 10s)
const PIN_MS = 400;
const PIN_STILL = 0.1;
const PIN_MAX = 2;
// a kept route that dropped us off the same walk this often is forgotten (goblin 11-04: 2 of 3 replays fell at
// (498, 109, 537) by the nucleus, ~4s each to warp back up)
const FALLS_TO_FORGET = 2;
const NUDGE_MS = 900;
// polinex's walker calls a walk done ~1.4 out, short of a 1.2 arrive (bal 11-06: 20s at 1.3 off the ledge spot,
// re-walking a route that ended where we stood). this close and level, sneak straight at it (no slipping off a ledge)
const CREEP_RANGE = 3;
const CREEP_DY = 0.6;
const CREEP_MS = 1500;
const CREEP_STOP = 0.3;
const CREEPS = 3;
// a warp that didn't land is cast again once before the route goes (precursor 21:28: one 51 block warp never landed
// and the kept route was forgotten); one that lands this close to its block counts (goblin 21:26: one block off)
const WARP_TRIES = 2;
const NEAR_LANDING = 2.5;
// a blatant cast's setback lands us 0.05 over the block's top: this near it, the warp's done this tick
const LAND_TICK_R = 0.75;
// low mana: wait before casting instead of casting into nothing (divan 21:23: 18 warps from 250 mana, 4 routes
// dropped). a warp cost ~81 and regen ~39/s on the user's setup (11-02), so a longer wait means the bar is wrong
const MANA_COST_DEFAULT = 80;
const MANA_COST_MAX = 400;
const CAST_SAMPLE_MS = 1500;
const MANA_WAIT_MAX_MS = 6000;
// a trip stopped by its module this close to the goal (jungle: the guardian came into sight) is kept like an arrival
const KEEP_STOPPED = 30;
// kept walk nodes this far apart, or a climb steeper than 1 up in 2 over more than KEEP_WALK_RISE, weren't walked:
// the walk planner's nodes run ~10 apart on open ground
const KEEP_WALK_GAP = 24;
const KEEP_WALK_RISE = 4;
const unwalked = (a, b) => d3(a, b) > KEEP_WALK_GAP || (b.y - a.y > KEEP_WALK_RISE && b.y - a.y > flat(a, b) * 0.5);
// waiting on mana at a warp: a walk is looked for meanwhile and taken when it gains faster than warping as the mana
// comes (user 11-02). a walk taken for mana is cut short for warps again once there's mana for MANA_RESUME_WARPS and
// more than MANA_RESUME_LEFT of it left. one walk query per MANA_WALK_MOVE moved (divan's caves rarely have one)
const MANA_RESUME_WARPS = 2;
const MANA_RESUME_LEFT = 25;
const MANA_WALK_MOVE = 15;
const MANA_TIGHT_WARPS = 6;
const MANA_RESERVE_WARPS = 2;
const SHORT_WALK_TRIES = 8;
// regen when not learnt yet: 39/s on a 1,382 bar (11-02)
const MANA_REGEN_SHARE = 0.028;
// a request that came back empty isn't asked again until we've moved this far or this long has passed
const MISS_MOVE = 12;
const MISS_MS = 8000;
const NOT_READY_MS = 2000;
// nothing found at all: try again after a pause, longer each time (0.75s, 1.5s, ... up to 3s), looking wider
const RETRY_MS = 750;
const RETRY_MAX_MS = 3000;
const MAX_WIDEN = 2;
// polinex's own planner-and-follower (etherwarp.pathfindTo) is the last resort, only after this many empty rounds and
// only with no zone this close to us or the goal: it plans its own route, which nothing can check
const NATIVE_AFTER = 2;
const NATIVE_CLEAR = 40;
const NATIVE_TRIES = 4;
// etherwarp.pathfindTo is stopped once it has us this much further out than where it took over
const NATIVE_BACK_MAX = 15;
// the hop scan when the terrain search has nothing: open floors in a fan of columns along the way (every
// SAMPLE_STEP out to SAMPLE_MAX, SAMPLE_LATERAL to each side) plus rings around the goal, priced together
const SAMPLE_STEP = 15;
const SAMPLE_MAX = 120;
const SAMPLE_LATERAL = [0, -5, 5, -10, 10];
const WIDE_LATERAL = [-20, 20, -30, 30];
const GOAL_RINGS = [8, 16];
const WIDE_RINGS = [24, 32];
const SAMPLE_WINDOW_Y = 12;
const MAX_PRICED = 16;
const HOP_COST_CAP = 400;
// a hop costing more than this per block of real progress is a detour (straight walking prices ~1.3/block)
const MAX_COST_PER_GAIN = 3;
const HOP_TRIES = 2;
const ETHER_HOP_TRIES = 2;
const MIN_ETHER_HOP_GAIN = 25;
// a floor far under the goal led into the area below the mines with no way back up
const MAX_BELOW_GOAL = 20;
const DETOUR_MARGIN = 12;
const SAME_SPOT = 5;
// nothing loaded ahead at all: nav.walkTo a bare point this far out, which it did walk to from the nucleus
const BARE_HOP = 100;
// work per tick for the scans and the terrain search (the old column scan froze the game 150-230ms in one go)
const SLICE_MS = 6;
// the terrain search a trip stands waiting on gets more, searches nobody waits on get less
const WAIT_SLICE_MS = 8;
const IDLE_SLICE_MS = 3;
const PREFETCH_MAX_MS = 4500;
// the terrain search runs while we stand still waiting on it: past this it takes the best it has (it ran 8.6s, 11-02)
const TERRAIN_MAX_MS = 1500;
// a walk this much longer than the straight line is the long way round (11-02: an 81 node walk from 99 out went to
// 184 out first); a running route that takes us this much further from the goal than where it started is dropped
const DETOUR_RATIO = 1.8;
const DETOUR_EXTRA = 40;
// a leg part way gets less slack than a walk to the goal itself (precursor 11-02: a 1.79x walk went down a cave)
const DETOUR_RATIO_PART = 1.5;
// a round where every route only broke a preference is tried again straight away with them relaxed, and long walks
// allowed up to this (divan 21:13: every walk from the warps' landing wound ~1.9x and it stood 7s)
const DETOUR_RATIO_RELAXED = 2.5;
// warps to hop spots aim no further than this (the planner had no route to spots 120 out)
const ETHER_HOP_RANGE = 85;
// the warps before a bad one are taken when they end at least this much closer to the goal
const PREFIX_GAIN = 15;
// a planned route that gets this much further from the goal than its best node so far doubles back: not taken
const DOUBLE_BACK = 20;
// running, this much further from the goal than the closest we got on the route: it turned back on us, and where we
// were closest becomes a dead end for the lobby
const TURN_BACK = 15;
// a spot where a round finds nothing at all (divan 11-03: a one block drop at (707, 128, 374), no route out from it for
// any planner, 4 runs failed; bal then started there): go back to where we stood TRAIL_STEP+ blocks before, within
// RETREAT_MAX, and keep out of here. the trail spans trips (bal started where divan got stuck)
const TRAIL_STEP = 3;
const TRAIL_MAX = 80;
const RETREAT_MIN = 4;
const RETREAT_MAX = 45;
// 22:55 divan: three spent on the first dead spots, then 17s standing still on a hill with none left
const RETREAT_TRIES = 6;
const RETREAT_CLEAR = 8;
// a goal this far above where we stand doesn't take a terrain search point this far below us
const GOAL_ABOVE = 20;
const DOWN_FOR_UP = 3;
const WARP_MISS_KEEP_MS = 30000;
// empty rounds at one spot before going back anyway, though walks were found (all turned down as the long way):
// 11-03 19:02 goblin sat 15s in a cave pocket, 19:06 16s where the warp planner said the start wasn't standable
const STUCK_ROUNDS = 2;
const UNSTANDABLE = /not standable/i;
// the terrain path is reused by later legs of the trip that start within this of it, for this long
const COARSE_JOIN = 8;
const COARSE_KEEP_MS = 30000;
// the next leg is taken when we're this close to where it was planned from (walks hand over this far before the end)
const NEXT_JOIN = 4;
const NEXT_HANDOFF = 3;
const NEXT_TRIGGER = 30;
const STALE_START = 4;
// a "better" warp route planned while we walked on is cast from where we are, not walked back to, within this
// (11-03 15:54: goblin's five switches came back 4-5 behind us; a friend's 8.3, both dropped)
const STALE_WARP = 12;
// 0.1 edged out the whole 4s budget at 0.11 (11-11 bal, then landed): within 0.2 casts at once
const CAST_SPOT_EXACT = 0.2;
const CAST_SPOT_STILL = 0.01;
const CAST_SPOT_MAX = 8;
// a hop whose planned cast spot is a walk back from the landing before it is cast from the landing instead
const BACKWALK_SLACK = 3;
const BACKWALK_MAX = 16;
// 11-14 jungle from the nucleus: warped west onto (465, 115, 517), then walked ~50 back east past where it cast to the
// exit at (487, 111, 492), 48 walked straight. a warp whose walk comes back past its cast spot is walked instead when a
// node of that walk is this much nearer the cast spot than the walk after the landing makes it, within WARPBACK_MAX
const WARPBACK_SLACK = 8;
const WARPBACK_MAX = 60;
const WARPBACK_TRIES = 2;
const LANDING_LOAD_MS = 1500;
const ETHER_REACH = 57;
const CAST_SPOT_REACHED = 0.8;
// a warp cast from the top of a bottom slab: the eye is half a block under the full-block height it was planned
// from, polinex re-routes it as a short hop and stalls (11-26 user log, jungle slab (480, 112, 450), 1-1.5s on 5
// of 7 trips): when its landing is out of sight from there, step onto a full block beside it and move the kept landing
const SLAB = /_slab$/;
const PARTIAL = /_slab$|_stairs$|carpet$|snow$|_trapdoor$|_pane$|fence|_wall$|_bed$|lantern$|chain$|_button$|pressure_plate$/;
const SLAB_STEP_R = 1.5;
const CAST_STEP_MS = 2500;
const CAST_EDGE_MS = 1500;
const WARP_GUARD_MS = 120;
const SOFT_KEEP_MS = 8000;
// bal's stand moves a few blocks between runs: kept routes and terrain paths to a goal this close are reused
const GOAL_SLACK = 10;
const NEXT_RETRY = 12;
// a goal inside a no-landing box: warps aim this far out from its edge (first floor found wins), and only when that
// still saves this much walking; within EDGE_REACHED of that spot we walk on
const EDGE_BACKOFF = [3, 6, 10, 14];
const EDGE_LATERAL = [0, -4, 4, -8, 8];
const MIN_EDGE_WARP = 15;
const EDGE_REACHED = 6;
// instant transmission (pathfinding engine setting) is switched off this close to a zone and back on past IT_RELEASE
const IT_GUARD = 20;
const IT_RELEASE = 30;
const CLIMB_AHEAD = 20;
const CLIMB_DY = 2.5;
const IT_EYE = 1.62;
const TUNNEL_OFF_WALK = 1.75;
const TUNNEL_DY = 1.5;
const TUNNEL_SINK = 0.5;
const TUNNEL_FALL = 3;
const TUNNEL_MIN_GAIN = 4;
const IT_ITEM = /ASPECT_OF_THE_(VOID|END)|aspect of the (void|end)/i;
const ZONE_REFRESH_MS = 1000;
const AREA_CHECK_TICKS = 10;
// a teleport item in hand inside a no-cast zone is swapped for this kind of slot, and every item use there is dropped
const TELEPORT = /aspect of the (void|end)|etherwarp|ether transmission|instant transmission/i;
const NO_WARP = /you cannot use this item here/i;

