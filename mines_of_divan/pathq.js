// shared nuc run path queries (identical copy in each nuc run module that travels; edit every copy together).
// one native path query in flight for the whole script: queued queries hold polinex's native planner mutex and the
// game thread waited behind them (11-01 20:46: 2 ticks in 2.5s while four hop queries ran)

const NOT_YET = /not ready|at most \d+ path queries/i;

// shared by every module's copy in the bundle (one script context)
const G = globalThis.__nucPathq || (globalThis.__nucPathq = { active: null, waiting: [], seq: 0 });

function finish(job, status, query) {
  const ms = Date.now() - job.startedAt;
  try {
    job.onDone(status, query, ms);
  } catch (e) {
    if (job.log) job.log("WARN", `path query ${job.kind} callback threw: ${e}`);
  }
}

// polls the query in flight and starts the next; every trip calls it from its tick
function pump() {
  const a = G.active;
  if (a) {
    let status;
    try {
      status = a.query.status();
    } catch (e) {
      status = "error";
    }
    if (status === "pending" && Date.now() - a.startedAt <= a.maxMs) return;
    G.active = null;
    if (status === "pending") {
      a.query.cancel();
      status = "timeout";
    }
    // the per-script query cap or data not loaded yet: not an answer about the route
    if (status === "unavailable" && NOT_YET.test(a.query.error() || "")) status = "not_ready";
    finish(a, status, a.query);
  }
  if (G.active || !G.waiting.length) return;
  G.waiting.sort((x, y) => x.priority - y.priority || x.seq - y.seq);
  const job = G.waiting.shift();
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
    G.active = null;
  }
}

const has = (owner, kind) => (G.active && G.active.owner === owner && (!kind || G.active.kind === kind)) || G.waiting.some((j) => j.owner === owner && (!kind || j.kind === kind));

module.exports = { submit, pump, cancel, has };
