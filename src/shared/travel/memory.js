// an IT hop that ended in a pit off its target: that target is warped or walked to for the rest of the lobby (11-11
// goblin: every first trip from the nucleus teleported into (502, 108, 561) beside its (502, 108, 559) target)
const IT_PITS = LOBBY.itPits || (LOBBY.itPits = []);
const IT_PIT_NEAR = 3;
const itPitNear = (q) => IT_PITS.some((pt) => d3(pt, q) <= IT_PIT_NEAR);
// a whole-trip IT that gave up: not tried again from near there to that goal this lobby (11-17 goblin: 21 of 28 blind
// ITs after an IT no_path failed, every run from the same spot under the den roof; bal's 13 all worked)
const BLIND_BAD = LOBBY.blindBad || (LOBBY.blindBad = []);
const BLIND_BAD_FROM = 8;
// an IT that never moved us won't a second later either (11-24 divan: three asked from one spot, 5s). only a minute: it
// can be polinex's planner being busy
const IT_STUCK = [];
const IT_STUCK_MS = 60000;
const IT_STUCK_FROM = 2;
const itStuckAt = (from, goal) => IT_STUCK.some((b) => Date.now() - b.at < IT_STUCK_MS && d3(b.from, from) <= IT_STUCK_FROM && d3(b.goal, goal) <= IT_PIT_NEAR);
const BLIND_BAD_GOAL = 3;
const blindBadAt = (from, goal) => BLIND_BAD.find((b) => d3(b.from, from) <= BLIND_BAD_FROM && d3(b.goal, goal) <= BLIND_BAD_GOAL) || null;
const IT_WAIT_WITH_ROUTE_MS = 800;
// a trip that starts in the den lands anywhere in it until this far past its edge
const DEN_LEAVE_MARGIN = 5;
const TIDY_MAX_MS = 700;
const FALL_BACK_RECENT_MS = 10000;
const DEN_WALK_MAX = 10;
// near the goal the wait is shorter: 96% of IT routes that come back do within 300ms (11-17), and the last 35 blocks
// were 29% of goblin's trip time (11-19: stood 0.8s 34 out of the king on a timeout with a warp in hand)
const IT_WAIT_NEAR_MS = 300;
const IT_WAIT_NEAR = 40;
// a start and goal whose IT chain lost to the route in hand, found none, or gave up: not asked again this lobby
const CHAIN_SKIP = LOBBY.chainSkip || (LOBBY.chainSkip = []);
const chainSkipAt = (from, goal) => CHAIN_SKIP.find((b) => d3(b.from, from) <= CHAIN_SKIP_FROM && d3(b.goal, goal) <= CHAIN_SKIP_GOAL) || null;
const chainSkip = (from, goal, why) => {
  if (!chainSkipAt(from, goal)) CHAIN_SKIP.push({ from: { x: from.x, y: from.y, z: from.z }, goal: { x: goal.x, y: goal.y, z: goal.z }, why });
};

// the quickest way out of the nucleus per start and goal, for the lobby: one warp cast straight from where the trip
// began. 11-12 divan walked 9-22 to a wall spot and cast from there every trip (3-4s) while one trip warped 52 straight
// out in 0.6s; trips that used instant transmission are never kept, so nothing remembered it
const EXITS = LOBBY.exits || (LOBBY.exits = []);
// a goal no walk reaches (the goblin king's platform: every walk to it came back no_path after ~0.85s, from 51 out and
// from 19 out, every trip): after WALK_DEAD_AFTER such answers in a lobby its walks aren't asked within WALK_DEAD_RANGE
// a way in whose walk to the goal is the long way round, for the lobby (11-12 m68CN: the low floor south of the temple,
// 150 blocks of walk for 72 straight, while the quick way in is over the top; and walking off it, the trip warped back
// onto it as a "better" route and walked off again, 8s back and forth)
const APPROACH_BAD = LOBBY.approachBad || (LOBBY.approachBad = []);
const WALK_DEAD = LOBBY.walkDead || (LOBBY.walkDead = []);
const GOAL_UNSTANDABLE = LOBBY.goalUnstandable || (LOBBY.goalUnstandable = []);
// a warp landing that's missed this many times in a lobby (2s with no landing each) isn't landed on again there: 11-19
// m197J divan's kept (712, 108, 431) set us back ~30 four times, 2-6s each, from the same cast spots
const LANDING_MISSES = LOBBY.landingMisses || (LOBBY.landingMisses = []);
const LANDING_MISS_MAX = 3;
const WALK_DEAD_AFTER = 2;
const WALK_DEAD_RANGE = 60;
const WALK_DEAD_GOAL = 3;
const SHORT_WALK_QUERY_MS = 450;
const EXIT_CAST = 2;
const EXIT_MIN = 15;
const EXIT_GOAL = 10;
const EXIT_FAILS = 2;

