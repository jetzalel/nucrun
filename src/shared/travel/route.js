  // where warps aim: the goal's landing, or with the goal inside a no-landing box a floor just outside its edge on the
  // way there (marked edge); null when there's nothing worth a warp (inside it, at its edge, or the landing is barred)
  function warpTarget(from) {
    const l = opts.landing();
    const p = from || player.pos(), s = opts.walk;
    const lp = { x: l.x + 0.5, y: l.y + 1, z: l.z + 0.5 };
    const zn = t.zones.find((z) => z.noLand && z.kind === "box" && (zones.contains(z, s) || zones.contains(z, lp)));
    if (!zn) return zones.blocking(t.zones, lp, "noLand") ? null : l;
    if (zones.contains(zn, p)) return null;
    const a0 = opts.approach && opts.approach();
    // the way in reached this trip: walk on from it, as before, rather than aim warps at the zone's edge instead
    if (a0 && t.approachDone && !approachBad(a0)) return null;
    const a = a0 && !approachBad(a0) ? a0 : null;
    if (a) {
      const ap = { x: a.x + 0.5, y: a.y + 1, z: a.z + 0.5 };
      // reached once this trip: never warped back to (the walk on from it went off that way)
      if (!from && d3(ap, p) <= EDGE_REACHED) t.approachDone = true;
      if (!zones.blocking(t.zones, ap, "noLand") && !zones.blocking(t.zones, ap, "noCast")) {
        if (!t.approachLogged) log("TRAVEL", `goal is inside ${zn.name}, warps aim for its approach ${fmt(a)}, then walk`);
        t.approachLogged = true;
        return d3(ap, p) > EDGE_REACHED ? { ...a, label: `approach to ${zn.name}`, edge: true } : null;
      }
    }
    // the way being tried isn't loaded yet: the ground is searched toward it, not the nearest edge warped to
    if (t.wayTry && !a0 && t.rounds === 0) return null;
    // a cached edge spot that's since become a dead end (backed out of it: 11-22 jungle warped onto the same edge spot
    // again after "keeping out of here", twice, 10s) is picked afresh
    const deadAt = (q) => !!zones.blocking(t.zones, { x: q.x + 0.5, y: q.y + 1, z: q.z + 0.5 }, "noVia");
    if (t.edge && flat(p, t.edge.from) < SAME_SPOT && !(t.edge.spot && deadAt(t.edge.spot))) return t.edge.spot && d3(t.edge.spot, p) > EDGE_REACHED ? t.edge.spot : null;
    t.edge = { from: { x: p.x, z: p.z }, spot: null };
    const k = zones.entry(p, s, { ...zn, y0: undefined, y1: undefined });
    const fl = flat(s, p);
    if (k === null || fl < 1) return null;
    const ux = (s.x - p.x) / fl, uz = (s.z - p.z) / fl, along = k * fl;
    for (const back of EDGE_BACKOFF) {
      if (along - back < MIN_EDGE_WARP) break;
      const y0 = Math.floor(p.y + (s.y - p.y) * ((along - back) / fl));
      for (const side of EDGE_LATERAL) {
        const x = Math.floor(p.x + ux * (along - back) - uz * side), z = Math.floor(p.z + uz * (along - back) + ux * side);
        const spot = openFloor(x, z, y0, y0 - SAMPLE_WINDOW_Y);
        if (!spot || zones.blocking(t.zones, spot, "noLand") || zones.blocking(t.zones, spot, "noCast") || zones.blocking(t.zones, spot, "noVia")) continue;
        t.edge.spot = { x: Math.floor(spot.x), y: spot.y - 1, z: Math.floor(spot.z), label: `edge of ${zn.name}`, edge: true };
        log("TRAVEL", `goal is inside ${zn.name}, warps aim for ${fmt(t.edge.spot)} ${back} out from its edge, then walk`);
        return d3(t.edge.spot, p) > EDGE_REACHED ? t.edge.spot : null;
      }
    }
    return null;
  }

  const missKey = (kind, q) => `${kind}:${Math.floor(q.x)},${Math.floor(q.y)},${Math.floor(q.z)}`;
  function markMiss(kind, q, ms, from) {
    const p = from || player.pos();
    t.misses[missKey(kind, q)] = { x: p.x, z: p.z, until: Date.now() + (ms || MISS_MS) };
  }
  function missed(kind, q, from) {
    if (kind === "it" && itPitNear(q)) return true;
    const m = t.misses[missKey(kind, q)];
    return !!m && Date.now() < m.until && flat(m, from || player.pos()) < MISS_MOVE;
  }

  // nodes cut to start at the one nearest to us before the first warp (we kept moving while it was planned)
  function trimToPlayer(nodes) {
    const p = player.pos();
    let firstWarp = nodes.findIndex((n) => n.type === "ETHERWARP");
    if (firstWarp < 0) firstWarp = nodes.length;
    let best = 0, bd = Infinity;
    for (let i = 0; i < firstWarp; i++) {
      const d = d3(nodes[i], p);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return nodes.slice(best);
  }

  function segments(nodes) {
    const segs = [];
    let walk = [], prev = null;
    for (const n of nodes) {
      // an IT hop onto a landing IT already failed onto this lobby goes as its warp
      if (n.type === "IT" && n.fallback && itPitNear(supportOf(n))) {
        if (walk.length) segs.push({ kind: "walk", nodes: walk });
        walk = [];
        segs.push({ kind: "warp", node: n.fallback, castAt: n.castAt || prev });
        prev = n;
        continue;
      }
      if (n.type === "IT") {
        if (walk.length) segs.push({ kind: "walk", nodes: walk });
        walk = [];
        const last = segs[segs.length - 1];
        if (last && last.kind === "it" && last.nodes && prev && prev.type === "IT" && !n.fallback) {
          last.nodes.push(n);
          last.target = supportOf(n);
          last.est += IT_HOP_S * IT_PACE.ratio;
        } else segs.push({ kind: "it", nodes: [n], target: supportOf(n), est: IT_HOP_S * IT_PACE.ratio, fallback: n.fallback ? { kind: "warp", node: n.fallback, castAt: n.castAt || prev } : null });
        prev = n;
        continue;
      }
      if (n.type !== "ETHERWARP") {
        walk.push(n);
        prev = n;
        continue;
      }
      if (walk.length) segs.push({ kind: "walk", nodes: walk });
      walk = [];
      // where the planner cast it from: the node before it, unless the route was moved on from there
      segs.push({ kind: "warp", node: n, castAt: n.castAt || prev });
      prev = n;
    }
    if (walk.length) segs.push({ kind: "walk", nodes: walk });
    return segs;
  }

  // from: where it was planned from when that isn't here (the next leg, planned early); trimmed once it starts
  function makeRoute(nodes, info, from) {
    if (info.kind === "it" && info.blind) {
      const start = from || player.pos(), end = nodes[nodes.length - 1], length = d3(start, end);
      const its = Math.ceil(length / Math.max(1, transmission.range()));
      return { nodes: [{ x: start.x, y: start.y, z: start.z, type: "WALK" }, end], segs: [{ kind: "it", target: info.target }], length, warps: 0, its, est: its * IT_HOP_S * IT_BLIND_PACE.ratio, from: from || null, backoff: 0, ...info };
    }
    if (info.kind === "it") {
      const its = nodes.filter((n) => n.type === "IT").length;
      const est = itEstimate([from || player.pos(), ...nodes]) * IT_PACE.ratio;
      return { nodes, segs: [{ kind: "it", target: info.target }], length: routemem.length(nodes), warps: 0, its, est, from: from || null, backoff: backoff([from || player.pos(), ...nodes]), ...info };
    }
    const cut = from ? nodes : trimToPlayer(nodes);
    const length = routemem.length(cut);
    const warps = cut.filter((n) => n.type === "ETHERWARP").length;
    const its = cut.filter((n) => n.type === "IT").length;
    return { nodes: cut, segs: segments(cut), length, warps, its, est: estimate([from || player.pos(), ...cut]), from: from || null, backoff: backoff([from || player.pos(), ...cut]), ...info };
  }

  function bigWarpsFirst(route) {
    if (!route.final || !route.warps || route.kind === "it" || route.kind === "bare") return route;
    // a kept route's last warp got there before: planned afresh from its cast spot it bounced off the roof and across
    // the mines (11-24 divan, both replays)
    if (route.mem && route.nodes.slice(route.nodes.findIndex((n) => d3(n, opts.walk) <= IT_SHORT) + 1).filter((n) => n.type === "ETHERWARP").length <= 1) return route;
    const nodes = route.nodes, near = nodes.findIndex((n) => d3(n, opts.walk) <= IT_SHORT);
    if (near < 1 || !itAt(nodes[near])) return route;
    const warpAt = (from, to) => nodes.slice(from, to).some((n) => n.type === "ETHERWARP");
    if (!warpAt(1, near + 1) || !warpAt(near + 1)) return route;
    const head = makeRoute(nodes.slice(0, near + 1), { kind: route.kind, purpose: route.purpose, target: nodes[near], final: false, label: `${route.label} (big warps)`, mem: route.mem, longWay: route.longWay });
    head.relaxed = route.relaxed;
    t.finishByIt = true;
    log("PLAN", `${route.label}: ${head.warps} warp(s) to ${fmt(nodes[near])}, ${d3(nodes[near], opts.walk).toFixed(0)} from the goal, then instant transmission priced for the rest instead of its last ${route.warps - head.warps} warp(s)`);
    return head;
  }

  // how far the route's own nodes get from the goal past their best: running, turning back that much is the plan
  // (divan 11-03: a kept 15s route that loops once was dropped as "turned back", then 20-40s of searching)
  function backoff(nodes) {
    let best = Infinity, most = 0;
    for (const n of nodes) {
      const d = d3(n, opts.walk);
      best = Math.min(best, d);
      most = Math.max(most, d - best);
    }
    return most;
  }

  // the planned nodes get DOUBLE_BACK further from the goal than the best one before: { amount, at } or null
  function doublesBack(nodes) {
    let best = Infinity, bestN = null;
    for (const n of nodes) {
      const d = d3(n, opts.walk);
      if (d < best) {
        best = d;
        bestN = n;
      } else if (d - best > DOUBLE_BACK) return { amount: d - best, at: bestN };
    }
    return null;
  }

  const describe = (r) => `${r.label}: ${r.nodes.length} nodes, ${r.warps} warp${r.warps === 1 ? "" : "s"}, ~${r.est.toFixed(1)}s`;

  // a planner query through the shared queue; null, or a checked route
  function* ask(purpose, kind, target, info, from) {
    const box = { done: false };
    const p = from || player.pos();
    const fromArg = from ? supportAt(from) : null;
    // doubling back, dead ends and walks the long way round are preferences: after a round where every route broke
    // one, they're let go (long walks only up to DETOUR_RATIO_RELAXED)
    // the next leg planned early follows what the last main round needed (divan's caves wind the whole way)
    // a walk for mana is weighed on its speed against the warps instead
    const strict = purpose === "main" ? t.rounds === 0 : purpose === "next" ? !t.relaxNext : purpose !== "manawalk";
    // a route that only broke a preference from here a moment ago isn't asked again: a strict round passes it by,
    // a relaxed one takes it as it came (bal 11-02: the same two walks asked twice, ~1.6s standing)
    const softKey = `${kind} ${Math.floor(target.x)},${Math.floor(target.y)},${Math.floor(target.z)}`;
    const soft = t.soft[softKey];
    const known = soft && Date.now() - soft.at < SOFT_KEEP_MS && d3(soft.from, p) <= STALE_START;
    if (known && strict) {
      t.softRejects++;
      return null;
    }
    if (known) Object.assign(box, { done: true, status: "found", ms: 0, nodes: soft.nodes });
    const goal = { x: target.x, y: target.y, z: target.z };
    if (kind === "it" && denNear(goal)) return null;
    if (kind === "walk" && denNear(goal) && denNear(p) && d3(p, goal) > DEN_WALK_MAX) {
      if (!t.denWalkSaid) log("PLAN", `no walk asked to ${info.label} ${fmt(target)}: by the Goblin Queen's den it's warps only`);
      t.denWalkSaid = true;
      return null;
    }
    const dead = kind === "walk" && info.final && !walkOnlyAt(p) && d3(p, target) <= WALK_DEAD_RANGE ? WALK_DEAD.find((w) => d3(w.goal, goal) <= WALK_DEAD_GOAL && w.n >= WALK_DEAD_AFTER) : null;
    if (dead && !known) {
      if (!t.walkDeadSaid) log("PLAN", `no walk asked to ${info.label} ${fmt(target)}: ${dead.n} walks to it found no path this lobby`);
      t.walkDeadSaid = true;
      return null;
    }
    const onlyKey = `${serverId()}|${Math.round(p.x / 4)},${Math.round(p.y / 4)},${Math.round(p.z / 4)}|${Math.round(goal.x / 4)},${Math.round(goal.y / 4)},${Math.round(goal.z / 4)}`;
    const etherOnly = kind === "ether" && blatant() && !ETHER_ONLY_NONE.has(onlyKey);
    const start = kind === "ether"
      ? () => etherwarp.findPathAsync(fromArg, goal, etherOnly ? { etherOnly: true, budgetMs: PLANNER_BUDGET_MS } : { budgetMs: PLANNER_BUDGET_MS })
      : kind === "it"
        ? () => transmission.findPathAsync(fromArg, goal, { budgetMs: PLANNER_BUDGET_MS })
        : () => nav.findPathAsync(fromArg, goal, { allowEtherwarp: false });
    if (!known) pathq.submit({ owner, kind: purpose, log, maxMs: info.maxMs || (kind === "walk" ? WALK_QUERY_MS : ETHER_QUERY_MS), long: !!info.long, priority: purpose === "main" ? 0 : 1, start, onDone: (status, q, ms) => Object.assign(box, { done: true, status, ms, nodes: status === "found" && q ? Array.from(q.result() || []) : null, error: q && status !== "found" ? q.error() : null }) });
    while (!box.done) yield;
    if (etherOnly && !known && !(box.nodes && box.nodes.length)) {
      log("PLAN", `blatant etherwarp: no warps-only route to ${info.label} ${fmt(target)} (${box.status}), asking for warps and walks${box.status === "no_path" || box.status === "timeout" ? ", not asked warps-only from here again this lobby" : ""}`);
      if (box.status === "no_path" || box.status === "timeout") {
        ETHER_ONLY_NONE.set(onlyKey, Date.now());
        if (ETHER_ONLY_NONE.size > ETHER_ONLY_NONE_MAX) ETHER_ONLY_NONE.delete(ETHER_ONLY_NONE.keys().next().value);
      }
      Object.assign(box, { done: false, nodes: null, error: null });
      pathq.submit({ owner, kind: purpose, log, maxMs: info.maxMs || ETHER_QUERY_MS, priority: purpose === "main" ? 0 : 1, start: () => etherwarp.findPathAsync(fromArg, goal, { budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q, ms) => Object.assign(box, { done: true, status, ms, nodes: status === "found" && q ? Array.from(q.result() || []) : null, error: q && status !== "found" ? q.error() : null }) });
      while (!box.done) yield;
    }
    if (kind === "it" && box.nodes && box.nodes.length && !known) box.nodes = [{ x: p.x, y: p.y, z: p.z, block: supportAt(p), type: "WALK" }, ...box.nodes.map(itNode)];
    const what = `${kind === "ether" ? "etherwarp route" : kind === "it" ? "instant transmission route" : "walk"} to ${info.label} ${fmt(target)}`;
    info.status = box.status;
    info.error = box.error || null;
    if (!box.nodes || !box.nodes.length) {
      if (!from && kind === "ether" && UNSTANDABLE.test(String(box.error || ""))) t.unstandable = { x: p.x, y: p.y, z: p.z };
      if (kind === "walk" && info.final && box.status === "no_path" && d3(p, target) <= WALK_DEAD_RANGE) {
        const w = WALK_DEAD.find((q) => d3(q.goal, goal) <= WALK_DEAD_GOAL) || (WALK_DEAD.push({ goal, n: 0 }), WALK_DEAD[WALK_DEAD.length - 1]);
        w.n++;
      }
      markMiss(kind, target, box.status === "not_ready" ? NOT_READY_MS : MISS_MS, from);
      log("PLAN", `no ${what}${from ? " (next leg)" : ""} from ${d3(p, target).toFixed(1)} out (${box.status}${box.error ? `: ${box.error}` : ""}) after ${box.ms}ms`);
      return null;
    }
    // something leads on from here, even if it's turned down: not a pocket to back out of
    if (!from) t.foundFrom = { x: p.x, y: p.y, z: p.z };
    if (kind === "walk" && info.final) for (let i = WALK_DEAD.length - 1; i >= 0; i--) if (d3(WALK_DEAD[i].goal, goal) <= WALK_DEAD_GOAL) WALK_DEAD.splice(i, 1);
    const route = makeRoute(box.nodes, { kind, purpose, target, ...info }, from);
    const straight = d3(p, target);
    const putBack = () => (t.soft[softKey] = { at: Date.now(), from: { x: p.x, y: p.y, z: p.z }, nodes: box.nodes });
    const ratio = !strict ? DETOUR_RATIO_RELAXED : info.final ? DETOUR_RATIO : DETOUR_RATIO_PART;
    if (kind === "walk" && route.length > Math.max(straight * ratio, straight + DETOUR_EXTRA)) {
      // the only way to the goal (jungle: the temple's maze, walk only) is taken however long it is
      const only = info.final && (walkOnlyAt(p) || !warpTarget(p));
      const way = only && !walkOnlyAt(p) && opts.approach && opts.approach();
      const atWay = way && d3({ x: way.x + 0.5, y: way.y + 1, z: way.z + 0.5 }, p) <= EDGE_REACHED ? way : null;
      // a way in the module has proven quick (jungle's kept ways in) is the maze's way in however long the walk reads
      if (atWay && !way.proven && !approachBad(atWay)) {
        APPROACH_BAD.push({ x: atWay.x, y: atWay.y, z: atWay.z });
        log("PLAN", `the way in at ${fmt(atWay)} walks the long way round to the goal (${route.length.toFixed(0)} for ${straight.toFixed(0)} straight): not aimed for again this lobby`);
      }
      if (!only) {
        // too long even for a relaxed round: don't ask again (goblin 21:26: an 8x walk re-asked at ~1s a round)
        const hopeless = route.length > Math.max(straight * DETOUR_RATIO_RELAXED, straight + DETOUR_EXTRA);
        if (strict && !hopeless) {
          t.softRejects++;
          putBack();
        } else markMiss(kind, target, MISS_MS, from);
        log("PLAN", `${what} found in ${box.ms}ms but it's the long way round (${route.length.toFixed(0)} blocks for ${straight.toFixed(0)} straight), not taking it`);
        return null;
      }
      route.longWay = true;
      log("PLAN", `${what} is the long way round (${route.length.toFixed(0)} blocks for ${straight.toFixed(0)} straight), but no warp can do better from there`);
    }
    route.relaxed = !strict;
    if (kind === "walk") {
      const dip = Math.min(p.y, target.y) - Math.min(...route.nodes.map((n) => n.y));
      if (dip > WALK_DIP && !walkOnlyAt(p)) {
        route.dips = dip;
        if (strict) {
          t.softRejects++;
          putBack();
          log("PLAN", `${what} found in ${box.ms}ms but it dips ${dip.toFixed(0)} under both ends (the caves), not taking it`);
          return null;
        }
      }
    }
    // going back up where we fell from is meant to go back (21:42 goblin: turned down as doubling back 28)
    const back = route.longWay || !strict || info.keepWarps ? null : doublesBack(route.nodes);
    if (back) {
      t.softRejects++;
      putBack();
      log("PLAN", `${what} found in ${box.ms}ms but it doubles back ${back.amount.toFixed(0)} blocks after ${fmt(back.at)}, not taking it`);
      return null;
    }
    let bad = zones.vet(route.nodes, t.zones, p, !info.final && strict);
    // a spot walks fell off is kept out of only while there's another way (11-14 m25R: the one walk down to the jungle
    // guardian fell 3x at (392, 110, 530), then every route was refused and the trip went back and forth 90 out):
    // a strict round counts it as a broken preference, the relaxed round after an empty one walks through it
    if (bad && bad.zone.snag) {
      if (strict) {
        t.softRejects++;
        putBack();
        log("PLAN", `${what} found in ${box.ms}ms but ${bad.why} at ${fmt(route.nodes[bad.i])}, not taking it while there may be another way`);
        return null;
      }
      const through = bad;
      bad = zones.vet(route.nodes, t.zones.filter((zn) => !zn.snag), p, !info.final && strict);
      if (!bad) log("PLAN", `${what}: ${through.why} at ${fmt(route.nodes[through.i])}, but no way round it was found, walking through it`);
    }
    // only a later warp lands somewhere it can't (jungle: the 6th warp toward the edge landed in the bomb zone): the
    // warps before it are a leg part way when they get far enough
    const hopType = kind === "it" ? "IT" : "ETHERWARP";
    if (bad && kind !== "walk" && route.nodes[bad.i].type === hopType && bad.i >= 2) {
      const head = route.nodes.slice(0, bad.i);
      const end = head[head.length - 1];
      if (d3(p, opts.walk) - d3(end, opts.walk) >= PREFIX_GAIN) {
        log("PLAN", `${what}: ${bad.why}, taking the ${head.filter((n) => n.type === hopType).length} ${kind === "it" ? "teleports" : "warps"} before it (${(d3(p, opts.walk) - d3(end, opts.walk)).toFixed(0)} closer)`);
        Object.assign(route, makeRoute(head, { kind, purpose, ...info, target: kind === "it" ? supportAt(end) : end, final: false, label: `${info.label} (first ${kind === "it" ? "teleports" : "warps"})` }, from));
        bad = null;
      }
    }
    if (bad) {
      if (bad.zone.noVia) t.softRejects++;
      else markMiss(kind, target, MISS_MS, from);
      log("PLAN", `${what} found in ${box.ms}ms but ${bad.why} at ${fmt(route.nodes[bad.i])}, not taking it`);
      return null;
    }
    log("PLAN", `${what}${from ? " (next leg)" : ""} found in ${box.ms}ms (${describe(route)})${route.relaxed && purpose !== "manawalk" ? ", dead ends, doubling back and long walks allowed after an empty round" : ""}`);
    const frozeHere = t.frozenWalkAt && d3(from || p, t.frozenWalkAt) <= FROZEN_KEEP_WARPS && Date.now() - t.frozenWalkAt.at < FROZEN_KEEP_MS;
    if (frozeHere && kind === "ether" && purpose !== "better" && !info.keepWarps) log("PLAN", `${what}: a walk froze ${d3(from || p, t.frozenWalkAt).toFixed(1)} from here, keeping its warps as planned`);
    if (kind === "ether" && purpose !== "better" && !info.keepWarps && !frozeHere) return cutBackWalks(yield* mixInIt(yield* walkPastBackWarps(yield* walkShortWarps(yield* smoothDetours(route, from), info, from), from), from));
    return route;
  }

  function* price(cands) {
    const p = player.pos();
    const from = { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) };
    const targets = cands.map((c) => ({ x: Math.floor(c.x), y: c.y - 1, z: Math.floor(c.z) }));
    if (typeof nav.distancesAsync !== "function") return null;
    const box = { done: false };
    pathq.submit({ owner, kind: "price", log, maxMs: PRICE_QUERY_MS, start: () => nav.distancesAsync(from, targets, HOP_COST_CAP), onDone: (status, q, ms) => Object.assign(box, { done: true, status, ms, costs: status === "found" && q ? Array.from(q.costs() || []) : null }) });
    while (!box.done) yield;
    log("PLAN", `priced ${cands.length} hop spot(s) in ${box.ms}ms (${box.status})`);
    return box.costs;
  }

  // a stall is the walker snagging a corner, not a way that's gone: forgetting every kept route through one made each
  // later trip plan afresh round the far side (11-17 m143BC guardian stairs, jungle 25s -> 35-47s, then 2 fails)
  function vetKept(nodes, p, mem) {
    const bad = zones.vet(nodes, t.zones, p);
    if (!bad || !bad.zone.stall) return bad;
    const rest = zones.vet(nodes, t.zones.filter((zn) => !zn.stall), p);
    if (!rest) log("PLAN", `kept route (used ${mem.uses}x) ${bad.why} at ${fmt(nodes[bad.i])}: walking through it, a stall there costs seconds`);
    return rest;
  }

  // a kept route from here (checked again: zones, landings still standing)
  // a kept route that starts (or passes) up to FAR_JOIN off: a walk or warp onto it, then the route from there
  function* farJoin(purpose, p, hit) {
    const at = hit.nodes[0], label = `the start of a kept route ${hit.gap.toFixed(0)} off`;
    log("PLAN", `kept route ${hit.gap.toFixed(0)} off (its node ${hit.at}, ~${hit.cost.toFixed(1)}s with warps priced up, ${hit.route.uses}x used): planning the way onto it`);
    const warpTo = !walkOnlyAt(p) && !zones.blocking(t.zones, at, "noLand") ? () => ask(purpose, "ether", supportOf(at), { final: false, label, keepWarps: true }) : null;
    const conn = yield* walkFirst(() => ask(purpose, "walk", at, { final: false, label }), warpTo);
    if (!conn) {
      t.farSkip.add(hit.route);
      log("PLAN", "no way onto that kept route from here, planning instead");
      return null;
    }
    // the way on starts where we stand: a 1-node walk onto it began at its own end, 4 back by staleStart's count, and
    // 22:28 precursor planned the same join again 7 times
    const head = conn.nodes.length && d3(conn.nodes[0], p) > NODE_REACHED ? [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, ...conn.nodes] : conn.nodes;
    const wo = warpsOnly(keptJumps(hit.nodes));
    if (wo.changed) log("PLAN", `blatant: ${wo.changed} walk(s) between warps of the kept route go as warps`);
    const route = makeRoute([...head, ...wo.nodes], { kind: "replay", label: "kept route", final: true, mem: hit.route, joinedFar: true });
    const bad = vetKept(route.nodes, p, hit.route);
    if (bad) {
      routemem.forget(hit.route);
      log("PLAN", `kept route from here dropped: ${bad.why}`);
      return null;
    }
    log("PLAN", `replaying a kept route from its node ${hit.at} after ${conn.nodes.length} nodes onto it (${describe(route)}, arrived in ${(hit.route.ms / 1000).toFixed(1)}s when kept)`);
    // joined from off the route the same warp-then-walk-back can be in it (11-14 17:15 from the loot spot)
    return yield* walkPastBackWarps(route);
  }

  // its next cast is an instant transmission that just never moved us from there
  function keptStuck(r, i, p) {
    if (t.stuckSkip.has(r) || overlong(r.nodes, i)) return true;
    for (let k = i + 1; k < r.nodes.length; k++) {
      const n = r.nodes[k];
      if (n.type === "IT") return itStuckAt(k === i + 1 ? p : r.nodes[k - 1], supportOf(n)) || itStuckAt(r.nodes[k - 1], supportOf(n));
      if (n.type !== "WALK") return false;
    }
    return false;
  }

