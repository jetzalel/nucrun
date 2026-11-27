// shared nuc run path queries (identical copy in each nuc run module that travels; edit every copy together).
// one native path query in flight for the whole script: queued queries hold polinex's native planner mutex and the
// game thread waited behind them (11-01 20:46: 2 ticks in 2.5s while four hop queries ran)

const NOT_YET = /not ready|at most \d+ path queries/i;
// cancel() can't stop a native call already running: it keeps the mutex for up to its budget (400ms for ours), and
// queries started meanwhile stacked up behind it while the next cast froze the game (11-18: 30 casts, 1.8s each)
const DRAIN_MS = 600;
// a query this far over our 400ms budget: the native side is stuck on something of its own (11-19: for ~5s after /warp
// nucleus a 400ms query took 1.5s and etherwarpTo held the game thread 2-3s). a chain query cut at its own 1s limit
// while instant transmission runs is not that (15:28: counted, casts waited 8.1s on one goblin trip)
const SLOW_MS = 1400;
// a query of ours back this quick says the native side is free again, as a probe does
const FREE_MS = 500;
// it counts as free again once a probe finds its route this quick: an answer like "not standable" comes back at once
// however busy the native side is (15:53: a probe from our own block cleared it, then etherwarpTo held 1.3s)
const PROBE_FAST_MS = 300;
const PROBE_BUDGET_MS = 50;
const PROBE_EVERY_MS = 250;
// a slow spell is over after this whatever the probes say, so nothing waits on it for good
const SLOW_MAX_MS = 5000;

// memory every area's copy of the shared files sees (the bundle loads them once per area), kept for the script's life
const LOBBY = globalThis.__nucLobby || (globalThis.__nucLobby = {});
// shared by every module's copy in the bundle (one script context)
const G = LOBBY.pathq || (LOBBY.pathq = { active: null, waiting: [], seq: 0 });
if (!G.stats) Object.assign(G, { drainUntil: 0, holdUntil: 0, drainKind: null, stats: { started: 0, cancelled: 0, timeouts: 0, kinds: {} } });
if (G.slowSince === undefined) Object.assign(G, { slowSince: 0, slowWhy: null, probe: null });
if (G.probeTarget === undefined) Object.assign(G, { probeTarget: null, probedAt: 0 });
if (G.tripTickAt === undefined) G.tripTickAt = 0;
// an idle-only job (a route studied for later trips) starts only once no trip has ticked for this long, so it never
// holds the planner under a trip's casts. 6s, not 1.5s: a study's native query runs ~3s whatever its budget, and one
// started in goblin's ~2s king hand-in held the den trip's planning 6.8s (11-19 23:06)
const IDLE_MS = 6000;

function drain(job) {
  G.drainUntil = Math.max(G.drainUntil, Date.now() + (job.drainMs || DRAIN_MS));
  G.drainKind = job.kind;
}

// an ask that's long by design (job.long: an IT chain for the whole way, a route study) running to its own limit says
// nothing about the native side: its timeout froze planning a full SLOW_MAX_MS, as no cast was waiting to probe
// (11-20 m75BV: goblin and bal each stood 5s after one; 14x, ~70s since 11-19 00:00)
const overran = (job, ms) => ms >= SLOW_MS && !job.long;

function finish(job, status, query) {
  const ms = Date.now() - job.startedAt;
  if (overran(job, ms) && !G.slowSince) {
    G.slowSince = Date.now();
    G.slowWhy = `${job.kind} took ${ms}ms${status === "timeout" ? " (timed out)" : ""}`;
  } else if (ms <= FREE_MS && status === "found") G.slowSince = 0;
  try {
    job.onDone(status, query, ms);
  } catch (e) {
    if (job.log) job.log("WARN", `path query ${job.kind} callback threw: ${e}`);
  }
}

// polls the query in flight and starts the next; every trip calls it from its tick
// while the native side is slow, a query of our own onto the block a cast is waiting to warp onto says when it's free
// again (a found route, quick); it runs past a hold, as its whole point is to find out when the cast can go
function probe() {
  if (Date.now() - G.slowSince > SLOW_MAX_MS) {
    G.slowSince = 0;
    return;
  }
  const pr = G.probe;
  if (pr) {
    let status;
    try {
      status = pr.query.status();
    } catch (e) {
      status = "error";
    }
    if (status === "pending") return;
    G.probe = null;
    if (status === "found" && Date.now() - pr.at <= PROBE_FAST_MS) G.slowSince = 0;
    return;
  }
  const t = G.probeTarget;
  if (!t || G.active || Date.now() < G.drainUntil || Date.now() - G.probedAt < PROBE_EVERY_MS || typeof etherwarp === "undefined" || typeof etherwarp.findPathAsync !== "function") return;
  G.probedAt = Date.now();
  try {
    G.probe = { at: Date.now(), query: etherwarp.findPathAsync(null, t, { budgetMs: PROBE_BUDGET_MS }) };
  } catch (e) {
    G.slowSince = 0;
  }
}

// the block a cast is waiting to warp onto, for the probe
function probeAt(t) {
  G.probeTarget = t ? { x: t.x, y: t.y, z: t.z } : null;
}

// trip: called from a trip's tick (the default); the idle tick below passes false
function pump(trip = true) {
  if (trip) G.tripTickAt = Date.now();
  if (G.slowSince) probe();
  const a = G.active;
  if (a) {
    let status;
    try {
      status = a.query.status();
    } catch (e) {
      status = "error";
    }
    // one still out past SLOW_MS says as much as one that came back that late
    if (status === "pending" && overran(a, Date.now() - a.startedAt)) markSlow(`${a.kind} still running after ${Date.now() - a.startedAt}ms`);
    if (status === "pending" && Date.now() - a.startedAt <= a.maxMs) return;
    G.active = null;
    if (status === "pending") {
      a.query.cancel();
      drain(a);
      G.stats.timeouts++;
      status = "timeout";
    }
    // the per-script query cap or data not loaded yet: not an answer about the route
    if (status === "unavailable" && NOT_YET.test(a.query.error() || "")) status = "not_ready";
    finish(a, status, a.query);
  }
  if (G.active || !G.waiting.length) return;
  const now = Date.now();
  // nothing new while the native side is slow: it would only queue there, and a cast after it would wait behind it
  if (now < G.drainUntil || now < G.holdUntil || G.slowSince) return;
  G.waiting.sort((x, y) => x.priority - y.priority || x.seq - y.seq);
  const idle = now - G.tripTickAt > IDLE_MS;
  const at = G.waiting.findIndex((j) => !j.idleOnly || idle);
  if (at < 0) return;
  const job = G.waiting.splice(at, 1)[0];
  job.startedAt = Date.now();
  let query = null;
  try {
    query = job.start();
  } catch (e) {
    if (job.log) job.log("WARN", `path query ${job.kind} threw on start: ${e}`);
  }
  if (!query) return finish(job, "error", null);
  job.query = query;
  G.active = job;
  G.stats.started++;
  G.stats.kinds[job.kind] = (G.stats.kinds[job.kind] || 0) + 1;
}

// job: { owner, kind, start() -> PathQuery, onDone(status, query, ms), maxMs, priority (lower first), log }
function submit(job) {
  job.seq = G.seq++;
  job.priority = job.priority || 0;
  job.maxMs = job.maxMs || 5000;
  job.startedAt = Date.now();
  G.waiting.push(job);
  pump();
  return job;
}

// drops an owner's queued and running queries (all of them, or one kind); their callbacks never run
function cancel(owner, kind) {
  const match = (j) => j.owner === owner && (!kind || j.kind === kind);
  G.waiting = G.waiting.filter((j) => !match(j));
  if (G.active && match(G.active)) {
    G.active.query.cancel();
    drain(G.active);
    G.stats.cancelled++;
    G.active = null;
  }
}

// what holds polinex's native planner right now (a query of ours, or one cancelled but still running), or null
function busy() {
  if (G.active) return G.active.kind;
  return Date.now() < G.drainUntil ? `${G.drainKind} (cancelled, still running)` : null;
}

// the native side has been slow since then (a query far over budget), with why, or null once a probe came back quick
const slow = () => (slowSoFar() ? { since: G.slowSince, why: G.slowWhy } : null);

// a native call on the game thread that took far too long: the native side is slow, as a query far over budget says
function markSlow(why) {
  if (!G.slowSince) Object.assign(G, { slowSince: Date.now(), slowWhy: why });
}

const slowSoFar = () => (G.slowSince && Date.now() - G.slowSince > SLOW_MAX_MS ? (G.slowSince = 0) : G.slowSince);

// nothing new starts for ms: a cast about to go on the game thread would wait behind it
function hold(ms) {
  G.holdUntil = Math.max(G.holdUntil, Date.now() + ms);
}

const stats = () => ({ started: G.stats.started, cancelled: G.stats.cancelled, timeouts: G.stats.timeouts, kinds: { ...G.stats.kinds } });

const has = (owner, kind) => (G.active && G.active.owner === owner && (!kind || G.active.kind === kind)) || G.waiting.some((j) => j.owner === owner && (!kind || j.kind === kind));

// idle-only jobs need someone to pump them while no trip runs; every module's copy hooks the tick, pump is idempotent
if (typeof on === "function" && !G.idleHooked) {
  G.idleHooked = true;
  on("tick", () => {
    if ((G.active && G.active.idleOnly) || G.waiting.some((j) => j.idleOnly)) pump(false);
  });
}

module.exports = { submit, pump, cancel, has, busy, hold, stats, slow, markSlow, probeAt };
