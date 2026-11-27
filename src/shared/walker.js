// shared nuc run walker (identical copy in each nuc run module that walks; edit every copy together).
// the modules' own walks and planner warps, planned off the game thread: nav.walkTo and etherwarp.pathfindTo plan
// on it, and wait behind any background search holding polinex's planner (11-02: up to 1.2s frozen). the same
// method names as nav / etherwarp, so a module swaps nav.walkTo for walker.walkTo, etherwarp.pathfindTo for
// walker.ether.pathfindTo. plans go through pathq with travel's, one native search at a time for the whole script

const pathq = require("./pathq");

const WALK_QUERY_MS = 5000;
const ETHER_QUERY_MS = 3000;
const ETHER_BUDGET_MS = 400;
const DEFAULT_ARRIVAL = 1.5;
const NODE_REACHED = 1.5;
const SETTLE_MS = 250;
const WARP_TIMEOUT_MS = 2000;
const WARP_TRIES = 2;
// a plan that ends here and still isn't on the block is planned once more from where it ended
const LANDED = 1.5;
const REPLANS = 1;
// a short walk the async planner turned down still gets nav.walkTo's own try; a long one would freeze on it
const LEGACY_SHORT = 20;
const STALL_MS = 1500;

const owner = {};
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const fmt = (p) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
const valid = (nodes) => !!nodes && nodes.length > 0 && nodes.every((n) => n && Number.isFinite(n.x) && Number.isFinite(n.y) && Number.isFinite(n.z));

function say(msg) {
  if (typeof script !== "undefined" && typeof script.log === "function") script.log(`[WALK] ${msg}`);
}

// a harness or an old polinex without the async planner or the follower: the old synchronous calls
// (dev harnesses that model polinex's own walkTo / pathfindTo set __nucWalkerLegacy; walker_dry tests this file)
const legacy = () => !!globalThis.__nucWalkerLegacy;
const asyncWalks = () => !legacy() && typeof nav.findPathAsync === "function" && typeof nav.followPath === "function";
const asyncWarps = () => !legacy() && typeof etherwarp.findPathAsync === "function" && typeof etherwarp.etherwarpTo === "function" && typeof nav.followPath === "function";

function supportOf(n) {
  const b = n.block || { x: Math.floor(n.x), y: Math.floor(n.y), z: Math.floor(n.z) };
  if (!world.isSolid(b) && world.isSolid({ x: b.x, y: b.y - 1, z: b.z })) return { x: b.x, y: b.y - 1, z: b.z };
  return { x: b.x, y: b.y, z: b.z };
}

function follow(nodes) {
  try {
    nav.stop();
    return !!nav.followPath(nodes);
  } catch (e) {
    say(`nav.followPath threw (${e})`);
    return false;
  }
}

// ---- walks -----------------------------------------------------------------------------------------------------
// state: idle | planning | following | done | failed | legacy (nav.walkTo itself is running it)
const W = { state: "idle", target: null, options: null, startedAt: 0, nodes: null };

function walkTo(target, options) {
  const t = { x: target.x, y: target.y, z: target.z };
  // asked again for the walk already under way: carry on with it
  if ((W.state === "planning" || W.state === "following") && W.target && d3(W.target, t) < 0.5) return true;
  stopWalk();
  W.target = t;
  W.options = options || {};
  W.startedAt = Date.now();
  if (!asyncWalks()) return legacyWalk();
  const range = W.options.arrivalRange || DEFAULT_ARRIVAL;
  if (d3(player.pos(), t) <= range) {
    W.state = "done";
    return true;
  }
  W.state = "planning";
  const mine = W;
  const asked = { ...t };
  pathq.submit({
    owner, kind: "walk", priority: 0, maxMs: WALK_QUERY_MS,
    start: () => nav.findPathAsync(null, asked, { allowEtherwarp: false }),
    onDone: (status, q) => {
      if (mine.state !== "planning" || !mine.target || d3(mine.target, asked) >= 0.5) return;
      const nodes = status === "found" && q ? Array.from(q.result() || []) : null;
      if (!valid(nodes)) {
        if (d3(player.pos(), asked) <= LEGACY_SHORT) {
          say(`no walk planned to ${fmt(asked)} (${status}), nav.walkTo tries it`);
          return void legacyWalk();
        }
        say(`no walk to ${fmt(asked)} (${status})`);
        mine.state = "failed";
        return;
      }
      if (!follow(nodes)) {
        say(`nav.followPath wouldn't take the walk to ${fmt(asked)}, nav.walkTo tries it`);
        return void legacyWalk();
      }
      mine.nodes = nodes;
      mine.state = "following";
      mine.followAt = Date.now();
    },
  });
  return true;
}
function legacyWalk() {
  W.state = "legacy";
  let ok = false;
  try {
    ok = !!nav.walkTo(W.target, W.options);
  } catch (e) {
    say(`nav.walkTo threw (${e})`);
  }
  if (!ok) W.state = "failed";
  return ok;
}

function stepWalk() {
  if (W.state !== "following") return;
  const p = player.pos();
  const range = W.options.arrivalRange || DEFAULT_ARRIVAL;
  if (d3(p, W.target) <= range) return arrive();
  if (Date.now() - W.followAt < SETTLE_MS) return;
  if (nav.failed()) W.state = "failed";
  else if (nav.finished()) arrive();
}

function arrive() {
  if (W.state === "following") nav.stop();
  W.state = "done";
  const look = W.options && W.options.endLook;
  if (look) {
    try {
      rotation.generalRotateToVec(look.x, look.y, look.z);
    } catch (e) { /* no rotation here: the module aims on its own */ }
  }
}

function stopWalk() {
  pathq.cancel(owner, "walk");
  if (W.state === "following" || W.state === "legacy") nav.stop();
  W.state = "idle";
  W.nodes = null;
}

// ---- planner warps (etherwarp.pathfindTo) ---------------------------------------------------------------------
// state: idle | planning | running | arrived | failed | legacy
const E = { key: null, state: "idle", target: null, segs: null, seg: 0, planFail: false, warpFail: false, replans: 0, budget: ETHER_BUDGET_MS };

function segments(nodes) {
  const segs = [];
  let walk = [];
  for (const n of nodes) {
    if (n.type !== "ETHERWARP") {
      walk.push(n);
      continue;
    }
    if (walk.length) segs.push({ kind: "walk", nodes: walk });
    walk = [];
    segs.push({ kind: "warp", node: n });
  }
  if (walk.length) segs.push({ kind: "walk", nodes: walk });
  return segs;
}

const onTarget = () => {
  const t = E.target;
  try {
    if (etherwarp.onBlock(t.x, t.y, t.z)) return true;
  } catch (e) { /* older build: distance below */ }
  return d3(player.pos(), { x: t.x + 0.5, y: t.y + 1, z: t.z + 0.5 }) <= LANDED;
};

function planEther() {
  E.state = "planning";
  const t = E.target, key = E.key;
  pathq.submit({
    owner, kind: "ether", priority: 0, maxMs: ETHER_QUERY_MS,
    start: () => etherwarp.findPathAsync(null, { x: t.x, y: t.y, z: t.z }, { budgetMs: E.budget }),
    onDone: (status, q) => {
      if (E.key !== key || E.state !== "planning") return;
      const nodes = status === "found" && q ? Array.from(q.result() || []) : null;
      if (status === "found" && !valid(nodes)) {
        say(`etherwarp plan to ${fmt(t)} came back without positions, etherwarp.pathfindTo runs it`);
        E.state = "legacy";
        return;
      }
      if (!nodes) {
        E.planFail = true;
        E.state = "failed";
        say(`no etherwarp route to ${fmt(t)} (${status})`);
        return;
      }
      E.segs = segments(nodes);
      E.seg = 0;
      if (!E.planNodes) E.planNodes = nodes.map((n) => ({ x: n.x, y: n.y, z: n.z, type: n.type, block: n.block }));
      // options.noLand(block) names why a hop may not land there: run the hops before it, then plan again from there
      const noLand = E.options && typeof E.options.noLand === "function" ? E.options.noLand : null;
      const bad = noLand ? E.segs.findIndex((s) => s.kind === "warp" && noLand(supportOf(s.node))) : -1;
      if (bad >= 0) {
        const hop = supportOf(E.segs[bad].node);
        if (E.segs.slice(0, bad).every((s) => s.kind === "walk")) {
          E.planFail = true;
          E.state = "failed";
          say(`etherwarp plan to ${fmt(t)} opens with a hop onto ${fmt(hop)} (${noLand(hop)}), not casting it`);
          return;
        }
        say(`etherwarp plan to ${fmt(t)} hops onto ${fmt(hop)} (${noLand(hop)}), running the ${bad} piece(s) before it and planning again`);
        E.segs = E.segs.slice(0, bad);
        E.partial = true;
      }
      E.state = "running";
    },
  });
}

// ---- leg memory --------------------------------------------------------------------------------------------------
// the planner warp legs that got there, kept per lobby (user 11-22: memorize routes everywhere, not only travel's
// trips): a leg to the same block from within LEG_FROM of where one started is run from memory with nothing to plan,
// up to LEG_POOL per target, a different one from last time when there's a choice. a memorized leg that fails is
// dropped. shared on globalThis so every module's walker copy uses the same memory
const LEG_FROM = 6;
const LEG_POOL = 3;
const LEG_MAX = 120;
// memory every area's copy of the shared files sees (the bundle loads them once per area), kept for the script's life
const LOBBY = globalThis.__nucLobby || (globalThis.__nucLobby = {});
const LEGMEM = LOBBY.legMem || (LOBBY.legMem = { lobby: null, legs: [], last: {} });

// the lobby's server id: polinex's skyblock.lobby().serverId, or (11-22: it read null all session, so no route was ever
// kept) the scoreboard's date line "11/22/26 m74CV", or failing both the structure scanner's points. one reader for every
// shared file, the scoreboard and scanner read at most every 0.5s
const serverId = globalThis.__nucServerId || (globalThis.__nucServerId = (() => {
  let at = 0, id = null;
  const scan = { pts: {}, id: null, newAt: 0 };
  const SCAN_SAME = 8;
  // polinex's serverId drops out for seconds at a time (11-22 bug report: m1BJ -> none -> m1BJ, 22 times in an hour);
  // the last real one is kept through that, unless the scanner saw the structures move since (a real new lobby)
  const SERVER_HOLD_MS = 120000;
  let lastServer = null;
  return () => {
    try {
      const l = skyblock.lobby && skyblock.lobby();
      if (l && l.serverId) {
        lastServer = { id: l.serverId, at: Date.now() };
        return l.serverId;
      }
    } catch (e) { /* no lobby api */ }
    if (lastServer && Date.now() - lastServer.at < SERVER_HOLD_MS) {
      if (Date.now() - at >= 500) {
        at = Date.now();
        scanId();
      }
      if (!(scan.newAt > lastServer.at)) return lastServer.id;
      lastServer = null;
      return (id = scan.id);
    }
    if (Date.now() - at < 500) return id;
    at = Date.now();
    id = null;
    try {
      for (const line of (skyblock.scoreboard && skyblock.scoreboard()) || []) {
        const m = /\d\d\/\d\d\/\d\d\s+([A-Za-z]+\d+[A-Za-z0-9]*)/.exec(String(line).replace(/[^\x20-\x7E]/g, ""));
        if (m) return (id = m[1]);
      }
    } catch (e) { /* no scoreboard */ }
    // no server id anywhere (11-22: polinex's streamer mode, hide server, blanks both): the structures' places, random
    // per lobby. the id is the first structure seen there; two names moving (or one, with nothing else matching) is a
    // new lobby. bal's point drifts, so it's left out
    return (id = scanId());
  };
  function scanId() {
    let list;
    try {
      list = skyblock.chStructures ? skyblock.chStructures() : null;
    } catch (e) {
      return scan.id;
    }
    const seen = {};
    for (const s of list || []) {
      if (!s || !s.name || /\bbal\b/i.test(s.name) || typeof s.x !== "number") continue;
      (seen[s.name] = seen[s.name] || []).push({ x: s.x, z: s.z });
    }
    const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) <= SCAN_SAME;
    let moved = 0, matched = 0;
    for (const name of Object.keys(seen)) {
      const was = scan.pts[name];
      if (!was) continue;
      if (seen[name].some((p) => was.some((q) => near(p, q)))) matched++;
      else moved++;
    }
    if (scan.id && (moved >= 2 || (moved >= 1 && !matched))) {
      scan.pts = {};
      scan.id = null;
      scan.newAt = Date.now();
    }
    for (const name of Object.keys(seen)) {
      const was = scan.pts[name] || (scan.pts[name] = []);
      for (const p of seen[name]) if (!was.some((q) => near(p, q))) was.push(p);
    }
    if (!scan.id) {
      const first = Object.keys(seen).sort()[0];
      if (first) scan.id = `scan:${first}@${Math.round(seen[first][0].x)},${Math.round(seen[first][0].z)}`;
    }
    return scan.id;
  }
})());
function legLobby() {
  return serverId();
}

function legs() {
  const lobby = legLobby();
  if (lobby && lobby !== LEGMEM.lobby) {
    LEGMEM.lobby = lobby;
    LEGMEM.legs = [];
    LEGMEM.last = {};
  }
  return LEGMEM.legs;
}

on("worldLoad", () => {
  // no lobby id in this build: a world change is a new lobby
  if (!legLobby()) {
    LEGMEM.legs = [];
    LEGMEM.last = {};
  }
});

function legsFor(key, p) {
  return legs().filter((l) => l.key === key && d3(l.from, p) <= LEG_FROM);
}

function pickLeg(key, p) {
  const all = legsFor(key, p);
  if (!all.length) return null;
  const fresh = all.length > 1 ? all.filter((l) => l !== LEGMEM.last[key]) : all;
  const leg = fresh[Math.floor(Math.random() * fresh.length)];
  LEGMEM.last[key] = leg;
  leg.uses++;
  return leg;
}

function keepLeg() {
  if (!E.planNodes || E.partial || !E.from) return;
  const ms = Date.now() - E.startedAt;
  const all = legs();
  if (E.replay) {
    E.replay.ms = ms;
    return;
  }
  all.push({ key: E.key, from: E.from, nodes: E.planNodes, ms, uses: 0, warps: E.planNodes.filter((n) => n.type === "ETHERWARP").length });
  // the slowest past LEG_POOL for this target and start goes, and the oldest past LEG_MAX overall
  const same = legsFor(E.key, E.from).sort((a, b) => a.ms - b.ms);
  if (same.length > LEG_POOL) all.splice(all.indexOf(same[same.length - 1]), 1);
  if (all.length > LEG_MAX) all.shift();
  say(`kept this warp leg to ${fmt(E.target)} for the lobby (${same.length > LEG_POOL ? LEG_POOL : same.length} kept for it from here, ${(ms / 1000).toFixed(1)}s)`);
}

function dropLeg() {
  if (!E.replay || E.replayDropped) return;
  E.replayDropped = true;
  const all = legs(), i = all.indexOf(E.replay);
  if (i >= 0) all.splice(i, 1);
  say(`the kept warp leg to ${fmt(E.target)} failed, forgotten`);
}

// Nuc Run's Blatant Etherwarp (globalThis.__nucBlatant, set by the governor): polinex's blatant casts, sneak held
// through warps in a row and let go on the first walk (user 11-21: divan's keeper legs tapped sneak every warp)
function blatant() {
  try {
    const f = globalThis.__nucBlatant;
    return typeof f === "function" ? !!f() : !!f;
  } catch (e) {
    return false;
  }
}

function sneakOff() {
  if (!E.sneak) return;
  player.setKey("sneak", false);
  E.sneak = false;
}

function stepEther() {
  if (E.state === "failed") dropLeg();
  if (E.state !== "running") return sneakOff();
  if (onTarget()) {
    E.state = "arrived";
    etherwarp.stop();
    sneakOff();
    keepLeg();
    return;
  }
  const sg = E.segs[E.seg];
  if (!sg) {
    // the plan ran out without putting us on the block: once more from here
    E.partial = true;
    if (E.replay) dropLeg();
    if (E.replans++ < REPLANS) return planEther();
    E.planFail = true;
    E.state = "failed";
    return;
  }
  const p = player.pos();
  if (sg.kind === "walk") {
    const last = sg.nodes[sg.nodes.length - 1];
    const more = E.seg + 1 < E.segs.length;
    if (!sg.at) sneakOff();
    if (!sg.at) {
      if (d3(p, last) <= NODE_REACHED) return next();
      sg.at = Date.now();
      sg.refollows = 0;
      if (!follow(sg.nodes)) {
        E.warpFail = true;
        E.state = "failed";
      }
      return;
    }
    if (d3(p, last) <= (more ? NODE_REACHED : 1.2)) return next();
    if (Date.now() - sg.at < SETTLE_MS) return;
    // something stopped nav under us (a module's own stop): follow again rather than stand there
    if (!sg.moved || d3(p, sg.moved.p) > 1) sg.moved = { p, at: Date.now() };
    else if (Date.now() - sg.moved.at > STALL_MS) {
      if (sg.refollows++ >= 1) {
        E.warpFail = true;
        E.state = "failed";
        return;
      }
      sg.moved = null;
      if (!follow(sg.nodes)) {
        E.warpFail = true;
        E.state = "failed";
      }
      return;
    }
    if (nav.failed()) {
      E.warpFail = true;
      E.state = "failed";
    } else if (nav.finished()) next();
    return;
  }
  if (!sg.at) {
    nav.stop();
    try {
      rotation.generalStopRotation();
      rotation.pathFindStopRotation();
    } catch (e) { /* not in this build */ }
    player.resetWASD();
    sg.support = supportOf(sg.node);
    E.lastHop = sg.support;
    sg.at = Date.now();
    sg.tries = (sg.tries || 0) + 1;
  }
  let landed = false;
  try {
    if (blatant()) {
      player.setKey("sneak", true);
      E.sneak = true;
    }
    landed = blatant() ? etherwarp.etherwarpTo(sg.support.x, sg.support.y, sg.support.z, { blatant: true }) : etherwarp.etherwarpTo(sg.support.x, sg.support.y, sg.support.z);
  } catch (e) {
    say(`etherwarpTo threw (${e})`);
  }
  if (landed) {
    etherwarp.stop();
    return next();
  }
  const failed = etherwarp.failed();
  if (!failed && Date.now() - sg.at <= WARP_TIMEOUT_MS) return;
  etherwarp.stop();
  if (sg.tries < WARP_TRIES) {
    sg.at = 0;
    return;
  }
  say(`etherwarp hop onto ${fmt(sg.support)} didn't land after ${sg.tries} cast(s)`);
  E.warpFail = true;
  E.state = "failed";
}

function next() {
  E.seg++;
}

// call every tick until true, or until failed() / pathfindFailed(); read those before stop(), which clears them
function pathfindTo(x, y, z, options) {
  const key = `${x},${y},${z}`;
  if (E.key !== key) {
    stopEther();
    E.key = key;
    E.target = { x, y, z };
    E.planFail = false;
    E.warpFail = false;
    E.replans = 0;
    E.lastHop = null;
    E.budget = (options && typeof options === "object" && options.budgetMs) || ETHER_BUDGET_MS;
    E.options = options;
    E.from = player.pos();
    E.startedAt = Date.now();
    E.planNodes = null;
    E.partial = false;
    E.replay = null;
    E.replayDropped = false;
    if (!asyncWarps()) E.state = "legacy";
    else if (onTarget()) E.state = "arrived";
    else {
      const leg = pickLeg(key, E.from);
      if (leg) {
        E.replay = leg;
        E.planNodes = leg.nodes;
        E.segs = segments(leg.nodes);
        E.seg = 0;
        E.state = "running";
        say(`warp leg to ${fmt(E.target)} from memory: ${leg.warps} warp(s), ${(leg.ms / 1000).toFixed(1)}s last time, used ${leg.uses}x`);
      } else planEther();
    }
  }
  if (E.state === "legacy") return etherwarp.pathfindTo(x, y, z, E.options);
  stepEther();
  return E.state === "arrived";
}

function stopEther() {
  sneakOff();
  pathq.cancel(owner, "ether");
  if (E.state === "running" || E.state === "legacy") nav.stop();
  etherwarp.stop();
  E.key = null;
  E.state = "idle";
  E.segs = null;
}

// ours while a planner warp is ours, else polinex's own (a plain etherwarpTo's)
const ether = {
  pathfindTo,
  failed: () => (E.key && E.state !== "legacy" ? E.warpFail : etherwarp.failed()),
  pathfindFailed: () => (E.key && E.state !== "legacy" ? E.planFail : etherwarp.pathfindFailed()),
  stop: stopEther,
  // the landing of the last hop cast (kept through stop(), for a refusal read after it)
  lastHop: () => E.lastHop || null,
  // a leg to this block kept for the lobby from near here
  remembered: (x, y, z) => legsFor(`${x},${y},${z}`, player.pos()).length > 0,
};

on("tick", () => {
  // only a walk or warp of ours under way counts as a trip ticking: every tick did, and the idle-only route studies
  // never started (11-19 16:32-16:48: 6 queued, none ran)
  pathq.pump(W.state === "planning" || W.state === "following" || E.state !== "idle");
  stepWalk();
  stepEther();
});

// idle (no walk of ours: travel's or a module's own nav.followPath is moving us) answers with nav's own state
const idle = () => W.state === "idle";
const navHas = (name) => typeof nav[name] === "function";

module.exports = {
  walkTo,
  finished: () => {
    if (idle()) return nav.finished();
    stepWalk();
    return W.state === "done" || (W.state === "legacy" && nav.finished());
  },
  failed: () => {
    if (idle()) return nav.failed();
    stepWalk();
    return W.state === "failed" || (W.state === "legacy" && nav.failed());
  },
  awaitingPath: () => (idle() || W.state === "legacy" ? navHas("awaitingPath") && nav.awaitingPath() : W.state === "planning"),
  nodes: () => (W.state === "following" ? W.nodes : null),
  remainingNodes: () => (idle() || W.state === "following" || W.state === "legacy" ? (navHas("remainingNodes") ? nav.remainingNodes() : 0) : W.state === "planning" ? 1 : 0),
  // stops our walk and nav's own movement; a planner warp under way is stopped with ether.stop() only, like polinex's
  stop() {
    stopWalk();
    nav.stop();
  },
  // the module moves us with nav itself from here (goblin's den route): our finished walk mustn't answer for it
  release() {
    pathq.cancel(owner, "walk");
    W.state = "idle";
    W.nodes = null;
  },
  ether,
};

// off another player on the walk keys alone, yaw and pitch left as they are (user 11-24)
const STEP_CLEAR = 1.3;
const STEP_FAR = 3;
const STEP_RADII = [1, 1.5, 2, 2.5, 3];
const STEP_REACH = 3.75;
const STEP_HALF = 0.3;
const STEP_THERE = 0.25;
const STEP_MS = 3000;
// a player's hitbox, a bit over
const BODY_HALF = 0.4;
const BODY_UP = 1.9;
const EYE_UP = 1.62;
const gapFlat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function lookDir(yaw, pitch) {
  const y = yaw * Math.PI / 180, p = pitch * Math.PI / 180;
  return { x: -Math.sin(y) * Math.cos(p), y: -Math.sin(p), z: Math.cos(y) * Math.cos(p) };
}

// the player the look's line meets within `reach` of the eye (stood in one counts), or null
function playerInLine(eye, dir, players, reach = STEP_REACH) {
  for (const pl of players) {
    let t0 = 0, t1 = reach;
    for (const [k, lo, hi] of [["x", pl.x - BODY_HALF, pl.x + BODY_HALF], ["y", pl.y, pl.y + BODY_UP], ["z", pl.z - BODY_HALF, pl.z + BODY_HALF]]) {
      if (Math.abs(dir[k]) < 1e-6) {
        if (eye[k] < lo || eye[k] > hi) t1 = -1;
        continue;
      }
      const a = (lo - eye[k]) / dir[k], b = (hi - eye[k]) / dir[k];
      t0 = Math.max(t0, Math.min(a, b));
      t1 = Math.min(t1, Math.max(a, b));
    }
    if (t0 <= t1) return pl;
  }
  return null;
}

// floor under the whole body and room for it, all along the straight line
function lineOpen(from, to) {
  const y = Math.floor(from.y + 0.01), d = gapFlat(from, to), n = Math.max(1, Math.ceil(d / 0.4));
  for (let i = 1; i <= n; i++) {
    const x = from.x + (to.x - from.x) * i / n, z = from.z + (to.z - from.z) * i / n;
    for (const dx of [-STEP_HALF, STEP_HALF]) for (const dz of [-STEP_HALF, STEP_HALF]) {
      const bx = Math.floor(x + dx), bz = Math.floor(z + dz);
      if (!world.isSolid({ x: bx, y: y - 1, z: bz }) || world.isSolid({ x: bx, y, z: bz }) || world.isSolid({ x: bx, y: y + 1, z: bz })) return false;
    }
  }
  return true;
}

// the first solid block along the look from the eye, or null past reach
function lookBlock(eye, dir, reach) {
  for (let t = 0; t <= reach; t += 0.1) {
    const b = { x: Math.floor(eye.x + dir.x * t), y: Math.floor(eye.y + dir.y * t), z: Math.floor(eye.z + dir.z * t) };
    if (world.isSolid(b)) return b;
  }
  return null;
}

// the nearest spot around us, nobody on it, from where the same look meets isTarget(block) with nobody in the way
function clearStep(players, isTarget, look) {
  const me = player.pos(), dir = lookDir(look.yaw, look.pitch), turn = Math.random() * Math.PI * 2;
  for (const r of STEP_RADII) {
    for (let i = 0; i < 12; i++) {
      const a = turn + i * Math.PI / 6;
      const to = { x: me.x + Math.cos(a) * r, y: me.y, z: me.z + Math.sin(a) * r };
      if (players.some((pl) => gapFlat(pl, to) < STEP_CLEAR && Math.abs(pl.y - to.y) < 2)) continue;
      const eye = { x: to.x, y: to.y + EYE_UP, z: to.z };
      if (playerInLine(eye, dir, players)) continue;
      const b = lookBlock(eye, dir, STEP_REACH);
      if (!b || !isTarget(b) || !lineOpen(me, to)) continue;
      return to;
    }
  }
  return null;
}

// sneaking (no walking off an edge) to a spot; tick(): "moving", "there" or "stuck"
function createStepper() {
  let to = null, at = 0;
  const stop = () => {
    if (!to) return;
    to = null;
    player.resetWASD();
    player.setKey("sneak", false);
  };
  return {
    start(p, ms) {
      to = { x: p.x, y: p.y, z: p.z };
      at = Date.now() + (ms || STEP_MS);
    },
    moving: () => to !== null,
    stop,
    tick() {
      if (!to) return "there";
      const d = gapFlat(player.pos(), to);
      if (d <= STEP_THERE || Date.now() > at) {
        stop();
        return d <= STEP_THERE * 2 ? "there" : "stuck";
      }
      player.setKeysTo(to.x, to.y, to.z, true);
      return "moving";
    },
  };
}

module.exports.stepOff = { clearStep, createStepper, playerInLine, lookDir, lineOpen, FAR: STEP_FAR };
