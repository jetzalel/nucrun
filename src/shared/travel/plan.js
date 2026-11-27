  function blindBlocker(p) {
    const s = opts.walk, length = d3(p, s);
    for (let k = 0; k <= length + IT_BLIND_STEP; k += IT_BLIND_STEP) {
      const f = Math.min(1, k / Math.max(length, 1));
      const q = { x: p.x + (s.x - p.x) * f, y: p.y + (s.y - p.y) * f, z: p.z + (s.z - p.z) * f };
      const zn = t.zones.find((z) => (z.noCast || z.noLand || z.noWalk) && zones.distance(z, q) <= IT_BLIND_CLEAR);
      if (zn) return zn;
    }
    return null;
  }

  function blindIt(from) {
    const p = from || player.pos(), s = opts.walk;
    if (d3(p, s) < IT_OPEN_MIN || denNear(s)) return null;
    const zn = blindBlocker(p);
    if (zn) {
      if (t.blindBlockedBy !== zn.name) log("PLAN", `no instant transmission for the whole trip: the straight line passes within ${IT_BLIND_CLEAR} of ${zn.name}`);
      t.blindBlockedBy = zn.name;
      return null;
    }
    const route = makeRoute([{ x: s.x, y: s.y, z: s.z, type: "IT" }], { kind: "it", blind: true, label: "the goal (whole trip)", final: true, target: supportAt(s) }, from);
    const walking = route.length / WALK_BPS;
    if (routeCost(route) < walking) return route;
    if (!t.blindSlowLogged) log("PLAN", `instant transmission for the whole trip ~${routeCost(route).toFixed(1)}s (mana waits in) is no quicker than walking the straight line ~${walking.toFixed(1)}s, going leg by leg`);
    t.blindSlowLogged = true;
    return null;
  }

  // short of mana for a warp: walk. back to warps once there's mana for a couple, or straight away (waiting on the
  // mana at each warp) when there was no walk to be had
  const manaTight = () => manaLeft() < manaCost() * MANA_TIGHT_WARPS;

  // seconds a route takes with the wait for its warps' mana in, keeping a couple of warps in hand, plus walking
  // whatever it leaves to the goal
  function manaPrice(route) {
    const end = route.nodes[route.nodes.length - 1];
    const tail = route.final ? 0 : Math.max(d3(end, opts.walk) / WALK_BPS, walkFrom(end));
    const need = route.warps * manaCost() + (route.its || 0) * IT_MANA;
    if (!need) return route.est + tail;
    const spend = Math.max(0, manaLeft() - manaCost() * MANA_RESERVE_WARPS);
    return route.est + tail + Math.max(0, need - spend) / regenRate();
  }

  // cheap only on a live reading with mana in hand; no reading keeps the walk-first price
  const manaInHand = () => !!mana && !manaTight();
  const warpPenalty = () => (blatant() ? BLATANT_WARP_PENALTY_S : manaInHand() ? WARP_PENALTY_FULL_S : WARP_PENALTY_S);
  // an IT route that ends up a climb is priced like one, so a warp route wins it (IT_UP_MAX)
  const itClimb = (route) => (route.kind === "it" && route.nodes.length > 1 && route.nodes[route.nodes.length - 1].y - (route.from || route.nodes[0]).y > IT_UP_MAX ? IT_CLIMB_S : 0);
  const routeCost = (route) => manaPrice(route) + route.warps * warpPenalty() + itClimb(route);

  // seconds of the walk to this goal last planned from near q, 0 when there's none
  function walkFrom(q) {
    const w = WALKS_FROM.find((x) => d3(x.goal, opts.walk) < SAME_GOAL && d3(x.at, q) <= EDGE_REACHED);
    return w ? w.est : 0;
  }
  function noteWalkFrom(route) {
    if (!route.final || route.warps || route.kind === "it" || !route.nodes.length) return;
    const at = route.nodes[0];
    for (let i = WALKS_FROM.length - 1; i >= 0; i--) if (d3(WALKS_FROM[i].goal, opts.walk) < SAME_GOAL && d3(WALKS_FROM[i].at, at) <= EDGE_REACHED) WALKS_FROM.splice(i, 1);
    WALKS_FROM.push({ goal: { x: opts.walk.x, y: opts.walk.y, z: opts.walk.z }, at: { x: at.x, y: at.y, z: at.z }, est: route.est });
    if (WALKS_FROM.length > WALKS_KEPT) WALKS_FROM.shift();
  }

  function* walkFirst(walkAsk, warpAsk, itAsk) {
    const walk = walkAsk ? yield* walkAsk() : null;
    const ys = walk ? walk.nodes.map((n) => n.y) : [];
    const ledgy = walk && walk.length > WALK_OUTRIGHT_MAX && Math.max(...ys) - Math.min(...ys) > WALK_FLAT_SPAN;
    const quickWalk = walk && !walk.dips && !ledgy && (walk.est <= ETHER_S + warpPenalty() || (blatant() && walk.length <= BLATANT_WALK_MAX));
    if (quickWalk && (!itAsk || walk.length <= POSITION_WALK)) return walk;
    const warp = warpAsk && !quickWalk ? yield* warpAsk() : null;
    const best = pickWalkOrWarp(walk, warp);
    const it = itAsk ? yield* itAsk(best) : null;
    if (it && it.chain && best && routeCost(best) <= routeCost(it)) chainSkip(it.chainFrom, opts.walk, "lost to the route in hand");
    if (!it || (best && routeCost(best) <= routeCost(it))) return best;
    log("PLAN", `${it.label}: instant transmission ~${routeCost(it).toFixed(1)}s${best ? ` taken over ${best.warps ? "warping" : "walking"} ~${routeCost(best).toFixed(1)}s` : ", nothing else found"}`);
    return it;
  }

  function pickWalkOrWarp(walk, warp) {
    if (!warp || !walk) return warp || walk;
    // short of mana it walks like the normal mode (user 11-20: walk until the mana is back, then warp again)
    if (blatant() && walk.length > BLATANT_WALK_MAX && !manaTight() && !walk.dips && routeCost(warp) < routeCost(walk)) {
      log("PLAN", `${warp.label}: blatant etherwarp, warping (${warp.warps} warp${warp.warps === 1 ? "" : "s"} ~${manaPrice(warp).toFixed(1)}s) over walking ${walk.length.toFixed(0)} blocks ~${routeCost(walk).toFixed(1)}s`);
      return warp;
    }
    if (walk.dips) {
      log("PLAN", `${warp.label}: the walk dips ${walk.dips.toFixed(0)} under both ends, warping`);
      return warp;
    }
    const a = routeCost(warp), b = routeCost(walk);
    log("PLAN", `${warp.label}: walking ~${b.toFixed(1)}s, warping ~${manaPrice(warp).toFixed(1)}s (+${(warp.warps * warpPenalty()).toFixed(1)} for ${warp.warps} warp${warp.warps === 1 ? "" : "s"}), ${b <= a ? "walking" : "warping"}`);
    return b <= a ? walk : warp;
  }

  // a warp path for a walk between two points: nodes, or null
  // a walk for one short warp or a detour: if it takes longer to find than the warp takes, it isn't worth having
  // (goblin 11-12: 1.35s of these before a 19 block leg near the king)
  function* walkBetween(a, b) {
    const box = { done: false };
    pathq.submit({ owner, kind: "short", log, maxMs: SHORT_WALK_QUERY_MS, priority: 1, start: () => nav.findPathAsync(supportAt(a), { x: b.x, y: b.y, z: b.z }, { allowEtherwarp: false }), onDone: (status, q) => Object.assign(box, { done: true, nodes: status === "found" && q ? Array.from(q.result() || []) : null }) });
    while (!box.done) yield;
    return box.nodes && box.nodes.length ? box.nodes : null;
  }

  function* itBetween(a, landing, maxMs) {
    if (denNear(a) || denNear(landing)) return null;
    const box = { done: false };
    pathq.submit({ owner, kind: "mix", log, maxMs: maxMs || ETHER_QUERY_MS, priority: 1, start: () => transmission.findPathAsync(supportAt(a), landing, { budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q) => Object.assign(box, { done: true, steps: status === "found" && q ? Array.from(q.result() || []) : null }) });
    while (!box.done) yield;
    return box.steps && box.steps.length ? box.steps : null;
  }

  function* warpBetween(a, b) {
    const box = { done: false };
    pathq.submit({ owner, kind: "smooth", log, maxMs: ETHER_QUERY_MS, priority: 1, start: () => etherwarp.findPathAsync(supportAt(a), supportOf(b), { etherOnly: true, budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q) => Object.assign(box, { done: true, nodes: status === "found" && q ? Array.from(q.result() || []) : null }) });
    while (!box.done) yield;
    return box.nodes && box.nodes.length ? box.nodes : null;
  }

  function detourOf(a, b, c) {
    const bounce = d3(a, b) + d3(b, c) > SMOOTH_RATIO * d3(a, c);
    const up = b.y - a.y, down = b.y - c.y;
    const yoyo = (up >= SMOOTH_YOYO && down >= SMOOTH_YOYO) || (up <= -SMOOTH_YOYO && down <= -SMOOTH_YOYO);
    return bounce ? "doubles back" : yoyo ? (up > 0 ? "up and down again" : "down and up again") : null;
  }

  function* smoothDetours(route, from) {
    if (route.warps < 2) return route;
    const nodes = route.nodes.slice();
    const fixed = [];
    let tries = 0;
    for (let i = 1; i + 1 < nodes.length && tries < SMOOTH_TRIES; i++) {
      const a = nodes[i - 1], b = nodes[i], c = nodes[i + 1];
      if (b.type !== "ETHERWARP" || c.type !== "ETHERWARP") continue;
      const why = detourOf(a, b, c);
      if (!why) continue;
      tries++;
      const w = yield* warpBetween(a, c);
      const hops = w ? w.slice(1) : null;
      if (hops && hops.length === 1 && hops[0].type === "ETHERWARP" && d3(hops[0], c) <= NODE_REACHED && !zones.vet(hops, t.zones, a, false)) {
        nodes.splice(i, 2, { ...c, block: hops[0].block || c.block });
        fixed.push(`${why} (one warp)`);
        i = Math.max(0, i - 2);
        continue;
      }
      const walk = yield* walkBetween(a, c);
      const steps = walk ? walk.slice(1).map((m) => ({ ...m, type: m.type === "ETHERWARP" ? "WALK" : m.type })) : null;
      if (!steps || !steps.length || routemem.length([a, ...steps]) > 2 * d3(a, c) || estimate([a, ...steps]) > 2 * ETHER_S + warpPenalty() || zones.vet(steps, t.zones, a, false)) continue;
      nodes.splice(i, 2, ...steps);
      fixed.push(`${why} (walked)`);
      i = Math.max(0, i - 2 + steps.length);
    }
    if (!fixed.length) return route;
    const next = Object.assign({}, route, makeRoute(nodes, { kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label }, from));
    log("PLAN", `smoothing ${route.label}: ${fixed.length} warp(s) that ${fixed.join(", ")} cut to one straight warp; ${describe(next)}`);
    return next;
  }

  function mixCandidate(nodes, i, final) {
    const n = nodes[i], prev = nodes[i - 1];
    if (!prev || n.type !== "ETHERWARP") return false;
    if (final && !nodes.slice(i + 1).some((m) => m.type === "ETHERWARP")) return false;
    return flat(prev, n) <= MIX_HOP_FLAT && n.y - prev.y <= IT_UP_MAX && prev.y - n.y <= MIX_HOP_DY;
  }

  function* mixInIt(route, from) {
    const start = from || player.pos();
    if (route.warps <= MAX_WARP_CHAIN || blatant() || !itAt(start)) return route;
    const nodes = route.nodes;
    const swaps = new Map();
    let spare = Math.max(0, manaLeft()) + regenRate() * route.est - (route.warps + MANA_RESERVE_WARPS) * manaCost();
    let run = [], tries = 0;
    const why = [], mixFrom = Date.now();
    const inBudget = () => tries < MIX_TRIES && Date.now() - mixFrom < MIX_BUDGET_MS;
    for (let i = 1; i < nodes.length && inBudget(); i++) {
      if (nodes[i].type !== "ETHERWARP") {
        run = [];
        continue;
      }
      run.push(i);
      if (run.length <= MAX_WARP_CHAIN) continue;
      const pool = run.filter((k) => mixCandidate(nodes, k, route.final) && !swaps.has(k) && !itPitNear(supportOf(nodes[k])));
      let done = false;
      while (pool.length && !done && inBudget()) {
        const k = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        tries++;
        const steps = yield* itBetween(nodes[k - 1], supportOf(nodes[k]), Math.max(MIX_QUERY_MIN_MS, MIX_BUDGET_MS - (Date.now() - mixFrom)));
        const teleports = steps ? steps.filter((st) => st.type === "TELEPORT" || st.type === "TELEPORT_AIR").length : 0;
        const end = steps && steps[steps.length - 1];
        const cost = teleports * IT_MANA - manaCost();
        const off = end ? flat(end, nodes[k]) : Infinity;
        const back = steps && steps.some((st, j) => j > 0 && flat(st, nodes[k]) > flat(steps[j - 1], nodes[k]) + MIX_BACK);
        if (!steps || !teleports || teleports > MIX_MAX_TELEPORTS || off > MIX_LAND_FLAT || Math.abs(end.y - nodes[k].y) > MIX_LAND_DY || back || cost > spare) {
          why.push(!steps ? "no IT route" : teleports > MIX_MAX_TELEPORTS ? `${teleports} teleports` : cost > spare ? "mana" : back ? "turns back" : "lands off");
          continue;
        }
        const leg = steps.map(itNode);
        if (off > NODE_REACHED) leg.push({ x: nodes[k].x, y: nodes[k].y, z: nodes[k].z, block: nodes[k].block || supportOf(nodes[k]), type: "WALK" });
        const firstIt = leg.findIndex((m) => m.type === "IT");
        leg[firstIt] = { ...leg[firstIt], fallback: nodes[k] };
        if (zones.vet(leg, t.zones, nodes[k - 1], false)) {
          why.push("zone");
          continue;
        }
        swaps.set(k, leg);
        spare -= cost;
        run = run.slice(run.indexOf(k) + 1);
        done = true;
      }
      if (!done) run = run.slice(1);
    }
    if (tries < MIX_TRIES && Date.now() - mixFrom >= MIX_BUDGET_MS) why.push(`out of time after ${tries} ask(s)`);
    if (!swaps.size) {
      if (why.length) log("PLAN", `mixing ${route.label}: no warp swapped for instant transmission (${why.join(", ")})`);
      return route;
    }
    const out = [];
    nodes.forEach((n, i) => out.push(...(swaps.get(i) || [n])));
    const next = Object.assign({}, route, makeRoute(out, { kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label }, from));
    log("PLAN", `mixing ${route.label}: ${swaps.size} of ${route.warps} warps as instant transmission (${next.its} teleports), no more than ${MAX_WARP_CHAIN} warp(s) in a row where it could; ${describe(next)}`);
    return next;
  }

  // 11-12 divan: warped onto (612, 136, 451), walked 9 back to (603, 131, 452) and teleported on to (614, 133, 456),
  // 17 such walks in one evening (a kept route repeated one 5 times). the hop after a landing is cast from the landing
  // when the walk to its planned spot only takes us further from both it and the goal; that spot stays the fallback
  function cutBackWalks(route) {
    const nodes = route.nodes, out = [];
    let cut = 0, back = 0;
    for (let i = 0; i < nodes.length; i++) {
      const L = nodes[i];
      out.push(L);
      if (L.type !== "ETHERWARP" && L.type !== "IT") continue;
      let j = i + 1;
      while (j < nodes.length && nodes[j].type === "WALK") j++;
      if (j === i + 1 || j >= nodes.length) continue;
      const W = nodes[j - 1], H = nodes[j];
      if (H.type !== "ETHERWARP" && H.type !== "IT") continue;
      const reach = H.type === "IT" ? transmission.range() : ETHER_REACH;
      const away = d3(W, H) > d3(L, H) + BACKWALK_SLACK && d3(W, opts.walk) > d3(L, opts.walk) + BACKWALK_SLACK;
      if (!away || d3(L, W) > BACKWALK_MAX || d3(L, H) > reach) continue;
      out.push({ ...H, castAt: W, castBack: d3(L, W) });
      cut++;
      back += d3(L, W);
      i = j;
    }
    if (!cut) return route;
    const next = Object.assign({}, route, makeRoute(out, { kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label }, route.from || undefined));
    log("PLAN", `${route.label}: ${cut} hop(s) cast from the landing before them instead of ${back.toFixed(0)} blocks walked back first`);
    return next;
  }

  // a kept IT leg falls back to a warp onto the same landing when transmission won't take it this time
  // a kept IT node replays as IT with its warp to fall back on; one that climbs past IT_UP_MAX replays as the warp
  const keptJumps = (nodes) => nodes.map((n, i) => {
    const prev = nodes[i - 1];
    // kept before the recording took jumps as warps: a walk piece no walk covers is warped (11-22 a user's den trip)
    if (n.type === "WALK" && prev && jumped(prev, n)) return { ...n, type: "ETHERWARP", block: n.block || floorUnder(n) || supportOf(n) };
    if (n.type !== "IT" || n.fallback) return n;
    // routemem's cuts can turn a hop into IT; by the den it stays warps only
    if (denNear(supportOf(n))) return { ...n, type: "ETHERWARP", block: n.block || supportOf(n) };
    // 11-18 jungle: one kept IT leg failed onto its banned landing on 4 trips running, the replay never asked
    if (prev && d3(prev, n) > IT_CHAIN_HOP_FAR) return n;
    if ((prev && n.y - prev.y > IT_UP_MAX) || itPitNear(supportOf(n))) return { ...n, type: "ETHERWARP", block: n.block || supportOf(n) };
    return { ...n, fallback: { ...n, type: "ETHERWARP" } };
  });

  // blatant routes are warps only (user 11-26): a walk from a warp's landing to the next warp's cast spot goes back to a
  // warp onto where it ended. walkShortWarps made them before 17:48 and every replay kept them again (divan 13.8 blocks
  // ~1s, precursor 16 blocks ~1.2s, each splitting a chain). walks at the start, the end and in walk-only zones stay
  function warpsOnly(nodes) {
    if (!blatant() || nodes.length < 3) return { nodes, changed: 0 };
    const reach = (typeof etherwarp.range === "function" && etherwarp.range()) || 61;
    const out = [nodes[0]];
    let changed = 0;
    for (let i = 1; i < nodes.length; ) {
      if (nodes[i].type !== "WALK") {
        out.push(nodes[i++]);
        continue;
      }
      let j = i;
      while (j < nodes.length && nodes[j].type === "WALK") j++;
      const before = out[out.length - 1], end = nodes[j - 1], after = nodes[j];
      const block = end.block || floorUnder(end) || supportOf(end);
      const mid = before.type === "ETHERWARP" && after && after.type === "ETHERWARP";
      const keep = !mid || d3(before, end) <= CHAIN_STAND || d3(before, end) > reach || castShut(before) || castShut(end) || castBlocked(before) || WALK_KEPT.has(`${serverId()}|${blockKey(block)}`) || !landable({ ...end, block });
      if (keep) out.push(...nodes.slice(i, j));
      else {
        out.push({ x: block.x + 0.5, y: block.y + 1, z: block.z + 0.5, block, type: "ETHERWARP", fromWalk: true });
        changed++;
      }
      i = j;
    }
    return { nodes: out, changed };
  }

  function* walkPastBackWarps(route, from) {
    if (!route.warps) return route;
    const nodes = route.nodes.slice();
    const fixed = [];
    let tries = 0;
    for (let i = 1; i < nodes.length && tries < WARPBACK_TRIES; i++) {
      if (nodes[i].type !== "ETHERWARP") continue;
      const A = nodes[i - 1];
      let walked = 0, best = -1;
      for (let k = i + 1; k < nodes.length && nodes[k].type === "WALK"; k++) {
        walked += d3(nodes[k - 1], nodes[k]);
        const d = d3(A, nodes[k]);
        if (d <= WARPBACK_MAX && d + WARPBACK_SLACK < walked) best = k;
      }
      if (best < 0) continue;
      tries++;
      const target = nodes[best];
      const w = yield* walkBetween(A, target);
      const steps = w ? w.slice(1).map((m) => ({ ...m, type: m.type === "ETHERWARP" ? "WALK" : m.type })) : null;
      if (!steps || !steps.length || d3(steps[steps.length - 1], target) > NODE_REACHED || zones.vet(steps, t.zones, A, false)) continue;
      const before = estimate(nodes.slice(i - 1, best + 1)), after = estimate([A, ...steps]);
      if (after >= before) continue;
      fixed.push(`the warp onto ${fmt(nodes[i])} walked ${(before - after).toFixed(1)}s quicker`);
      nodes.splice(i, best - i + 1, ...steps);
      i += steps.length - 1;
    }
    if (!fixed.length) return route;
    const next = Object.assign({}, route, makeRoute(nodes, { kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label, mem: route.mem }, from));
    log("PLAN", `${route.label}: ${fixed.join(", ")} (its walk came back past where it was cast); ${describe(next)}`);
    return next;
  }

  // the route's short warps walked where a short walk does it
  const midChain = (nodes, i) => i > 0 && nodes[i - 1].type === "ETHERWARP" && !!nodes[i + 1] && nodes[i + 1].type === "ETHERWARP";

  // a route planned in the background, tidied while we stand: past TIDY_MAX_MS the steps left are skipped (11-19 goblin's
  // den route stood 2-5s at the start of the leg on 7-8 short walk asks, smoothing and IT mixing)
  function* tidyPlanned(route) {
    const info = { label: route.label, final: route.final }, t0 = Date.now();
    let cut = false;
    const more = (step) => {
      if (Date.now() - t0 < TIDY_MAX_MS) return true;
      if (!cut) log("PLAN", `${route.label}: tidied for ${Date.now() - t0}ms, taking it as it is from ${step} on`);
      cut = true;
      return false;
    };
    let r = yield* smoothDetours(route, null);
    if (more("walking short warps")) r = yield* walkShortWarps(r, info, null, t0 + TIDY_MAX_MS);
    if (more("walking past back warps")) r = yield* walkPastBackWarps(r, null);
    if (more("mixing in IT")) r = yield* mixInIt(r, null);
    return cutBackWalks(r);
  }

  function* walkShortWarps(route, info, from, until) {
    // blatant warps in a row go as one chain a tick apart: a short one walked only splits it, and its walk queries held
    // the replay's first cast (11-26 17:36 jungle: 614ms)
    if (!route.warps || blatant()) return route;
    const start = from || player.pos();
    const tight = !manaInHand(), warpPrice = ETHER_S + warpPenalty();
    const nodes = route.nodes;
    const hops = nodes
      .map((n, i) => ({ i, from: i ? nodes[i - 1] : start, hop: d3(i ? nodes[i - 1] : start, n) }))
      .filter((h) => nodes[h.i].type === "ETHERWARP" && !denNear(nodes[h.i]) && h.hop < warpPrice * WALK_BPS && (h.hop < MIN_WARP_HOP || (tight && !midChain(nodes, h.i))))
      .sort((x, y) => x.hop - y.hop)
      .slice(0, SHORT_WALK_TRIES);
    const walks = new Map();
    for (const h of hops) {
      if (until && Date.now() >= until) break;
      const w = yield* walkBetween(h.from, nodes[h.i]);
      if (w && estimate([h.from, ...w.slice(1)]) <= warpPrice && !zones.vet(w, t.zones, h.from, false)) walks.set(h.i, w);
    }
    const swapped = walks.size;
    const out = [];
    nodes.forEach((n, i) => {
      const w = walks.get(i);
      if (w) out.push(...w.slice(1).map((m) => ({ ...m, type: m.type === "ETHERWARP" ? "WALK" : m.type })));
      else out.push(n);
    });
    if (!swapped) return route;
    const next = makeRoute(out, { ...info, kind: route.kind, purpose: route.purpose, target: route.target, final: route.final, label: route.label, relaxed: route.relaxed, longWay: route.longWay }, from);
    next.relaxed = route.relaxed;
    log("PLAN", `walking ${swapped} warp(s) of ${route.label} that a walk does in under ${warpPrice.toFixed(1)}s, ${describe(next)}`);
    return next;
  }

  // blocks a second the route left gains warping as the mana comes: its warps' gain over their time at regen pace
  function warpPace(p) {
    const r = t.route;
    const left = r.segs.slice(t.seg).filter((x) => x.kind === "warp");
    if (!left.length) return Infinity;
    const end = r.nodes[r.nodes.length - 1];
    const gain = d3(p, opts.walk) - d3(end, opts.walk);
    const short = Math.max(0, left.length * manaCost() - Math.max(0, manaLeft()));
    return gain / (short / regenRate() + left.length * ETHER_S);
  }

  // waiting on mana: look for a walk in the background, from each spot once
  function lookForManaWalk(p) {
    if (t.planner || (t.manaWalkFrom && d3(t.manaWalkFrom, p) < MANA_WALK_MOVE)) return;
    t.manaWalkFrom = p;
    startPlanner("manawalk");
  }

  // on a walk taken for mana: back to warps once there's mana for a couple and enough walk left to be worth it
  function checkManaBack(sg, p) {
    // inside a no-cast zone (the temple) there's nothing to warp with anyway
    if (!t.route.manaWalk || sg.kind !== "walk" || walkOnly() || manaLeft() < manaCost() * MANA_RESUME_WARPS) return false;
    const end = t.route.nodes[t.route.nodes.length - 1];
    if (d3(p, end) <= MANA_RESUME_LEFT) return false;
    noteWalked();
    log("ROUTE", `${t.route.label} cut short at ${fmt(p)} (${d3(p, end).toFixed(0)} of it left): mana's back (~${manaLeft().toFixed(0)}), planning with warps`);
    t.route = null;
    t.next = null;
    t.mode = "plan";
    t.manaWalkFrom = null;
    stopMoving();
    return true;
  }
  const walkOnly = () => walkOnlyAt(player.pos());
  // the feet spot a plan starts from: here, or (planning the next leg early) where the current leg ends
  const supportAt = (q) => ({ x: Math.floor(q.x), y: Math.floor(q.y - 0.2), z: Math.floor(q.z) });
  // nav.followPath throws on a node without its support block (11-11: every mixed route's walk was dropped)
  const itNode = (st) => ({ x: st.x, y: st.y, z: st.z, block: supportAt(st), type: st.type === "WALK" || st.type === "JUMP" ? "WALK" : "IT" });
  // a snag we stand in is walked out of, never kept out of: from inside it every way on would start in it
  const standingIn = (zn) => zn.snag && zones.contains(zn, player.pos());
  const avoidWalk = (p) => t.zones.some((zn) => (zn.noWalk || zn.noVia) && !standingIn(zn) && zones.contains(zn, p));
  const walkCrosses = (a, b) => t.zones.some((zn) => zn.noWalk && !(zn.snag && zones.contains(zn, a)) && zones.entry(a, b, zn) !== null);

