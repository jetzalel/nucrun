  function* replay(purpose, from) {
    const p = from || player.pos();
    const lost = exploreLost();
    if (lost) {
      t.exploring = false;
      t.exploreBack = true;
      log("PLAN", `the fresh look ${lost}: back onto the kept route it looked past (${(t.explored.ms / 1000).toFixed(1)}s when kept)`);
    }
    if (t.exploring || missed("replay", opts.walk, from)) return null;
    // far off a kept route only on the trip's first round from where we stand (later rounds are mid-trip), or right
    // after a fresh look gave up
    const far = !from && purpose === "main" && ((t.rounds === 0 && !t.route) || t.exploreBack);
    if (far) t.exploreBack = false;
    routemem.setWarpCost(warpPenalty());
    const hit = routemem.find(opts.walk, p, landable, log, GOAL_SLACK, { far, skip: t.farSkip, bad: (r, i) => keptStuck(r, i, p), nearLandable });
    if (!hit) {
      if (!from && purpose === "main") t.noReplay = true;
      return null;
    }
    // a kept route in by a slow way, a quicker way in known: one trip planned to that instead, whichever arrives sooner is
    // what's kept (11-25 jungle: 15-21s walked in from the east, 9-10s from the south)
    // blatant replays what's kept and never plans past it (user 11-26: "remember routes, rather than replan"): the
    // looks below ran native plans beside the replay, and its casts waited on them (11-26 jungle: 588ms)
    const looks = !blatant();
    if (looks && !from && purpose === "main" && t.rounds === 0 && !t.route && !t.wayTry && opts.tryWay) {
      const way = opts.tryWay(p);
      if (way) {
        t.explored = hit.route;
        t.exploring = true;
        t.wayTry = way;
        return null;
      }
    }
    if (hit.gap > routemem.JOIN_RANGE) return yield* farJoin(purpose, p, hit);
    // a slow kept route is always replayed first, so a faster way is never found: plan afresh once instead, and the
    // faster of the two is what's kept (00:13 divan: a 19-warp 38.6s zigzag replaced the 10.4s one after a reload)
    const straight = d3(hit.nodes[0], opts.walk);
    // explored holds the warp price it was looked past under (true: before 11-11), so a new price looks again once
    const exploreBps = manaInHand() ? EXPLORE_BPS_FULL : EXPLORE_BPS;
    const prices = Array.isArray(hit.route.explored) ? hit.route.explored : typeof hit.route.explored === "number" ? [hit.route.explored] : [];
    const lobby = serverId();
    const exploreKey = `${lobby}|${Math.round(opts.walk.x)},${Math.round(opts.walk.y)},${Math.round(opts.walk.z)}`;
    const explores = EXPLORED.get(exploreKey) || 0;
    if (looks && !from && opts.slowExplore !== false && !prices.includes(warpPenalty()) && explores < EXPLORE_PER_LOBBY && hit.route.ms / 1000 > straight / exploreBps) {
      hit.route.explored = prices.concat(warpPenalty());
      EXPLORED.set(exploreKey, explores + 1);
      // replayed, and studied after the trip: planning afresh first cost 5s and was dropped back onto it (11-20 bal)
      t.studyBps = exploreBps;
      log("PLAN", `kept route took ${(hit.route.ms / 1000).toFixed(1)}s for ${straight.toFixed(0)} blocks, slower than ${exploreBps} b/s: replaying it, a faster one is looked for after the trip`);
    }
    // off where slow is the place, not the route (jungle's walk-only bomb zone: 11-20 two looks, 27-30s trips against ~19s)
    if (looks && !from && purpose === "main" && opts.slowExplore !== false && t.rounds === 0 && hit.at === 0 && hit.route.uses % EXPLORE_EVERY === 0 && routemem.poolSize(hit.route) < routemem.POOL_MAX && hit.route.ms / 1000 > straight / EXPLORE_POOL_BPS) {
      const aside = yield* stepAside(p);
      if (aside) {
        t.explored = hit.route;
        t.exploring = true;
        log("PLAN", `kept route used ${hit.route.uses}x: a few steps aside, then planning afresh for another way to keep`);
        return aside;
      }
    }
    const seeds = SEEDED.get(exploreKey) || 0;
    if (looks && !from && purpose === "main" && opts.slowExplore !== false && t.rounds === 0 && hit.at === 0 && straight >= SEED_MIN && seeds < SEED_PER_LOBBY && hit.route.uses >= SEED_FIRST_USE && (hit.route.uses - SEED_FIRST_USE) % SEED_EVERY === 0 && hit.route.ms / 1000 <= straight / EXPLORE_POOL_BPS) {
      const avoid = hit.route.nodes.filter((n) => d3(n, hit.route.nodes[0]) > SEED_ENDS && d3(n, opts.walk) > SEED_GOAL_KEEP);
      if (avoid.length >= SEED_MIN_POINTS) {
        SEEDED.set(exploreKey, seeds + 1);
        t.explored = hit.route;
        t.exploring = true;
        t.seedLook = { avoid, used: false, est: estimate(hit.route.nodes) };
        log("PLAN", `kept route used ${hit.route.uses}x (${(hit.route.ms / 1000).toFixed(1)}s): planning afresh this trip off its ${avoid.length} point(s), for another way to keep (look ${seeds + 1} of ${SEED_PER_LOBBY} this lobby)`);
        return null;
      }
    }
    const wo = warpsOnly(keptJumps(hit.nodes));
    if (wo.changed) log("PLAN", `blatant: ${wo.changed} walk(s) between warps of the kept route go as warps`);
    const route = makeRoute(wo.nodes, { kind: "replay", label: "kept route", final: true, mem: hit.route }, from);
    const bad = vetKept(route.nodes, p, hit.route);
    if (bad) {
      routemem.forget(hit.route);
      log("PLAN", `kept route from here dropped: ${bad.why}`);
      return null;
    }
    log("PLAN", `replaying a kept route from its node ${hit.at} (${describe(route)}, used ${hit.route.uses}x, arrived in ${(hit.route.ms / 1000).toFixed(1)}s when kept)`);
    return yield* walkPastBackWarps(yield* walkShortWarps(route, { label: "kept route", final: true, mem: hit.route }, from), from);
  }

  function exploreLost() {
    if (!t.exploring || !t.explored || opts.distance() <= EXPLORE_BACK_MIN) return null;
    if (t.rounds > 0) return `found no route from ${fmt(player.pos())}`;
    const s = (Date.now() - t.startedAt) / 1000, out = opts.distance();
    // a way in being tried is further round and quicker inside: lost once its walk in can't make the time up, never once in
    if (t.wayTry) {
      const left = (t.explored.ms - t.wayTry.ms) / 1000 + EXPLORE_BEHIND_S;
      return !t.zoneEntry && s > left ? `is still outside ${s.toFixed(1)}s in, the walk in takes ${(t.wayTry.ms / 1000).toFixed(1)}s` : null;
    }
    const behind = t.seedLook ? SEED_BEHIND_S : EXPLORE_BEHIND_S;
    if (s > t.explored.ms / 1000 + behind) return `is ${s.toFixed(1)}s in and still ${out.toFixed(0)} out`;
    // judged on the way covered too: 11-19 22:00 bal's look stood 8.7s at 142 of 183 out, ran on to 22.3s against 18.9s
    const done = Math.max(0, Math.min(1, (t.acct.fromD - out) / Math.max(1, t.acct.fromD)));
    const due = (t.explored.ms / 1000) * done + behind;
    return s > due ? `is ${(done * 100).toFixed(0)}% of the way ${s.toFixed(1)}s in, where the kept route was by ~${(due - behind).toFixed(1)}s` : null;
  }

  function* stepAside(p) {
    const turn = Math.random() * Math.PI * 2;
    for (let k = 0; k < ASIDE_TRIES; k++) {
      const angle = turn + (k * Math.PI * 2) / ASIDE_TRIES, out = ASIDE_MIN + Math.random() * (ASIDE_MAX - ASIDE_MIN);
      const q = { x: p.x + Math.cos(angle) * out, y: p.y, z: p.z + Math.sin(angle) * out };
      const b = supportAt(q);
      if (!world.isSolid(b) || world.isSolid({ x: b.x, y: b.y + 1, z: b.z }) || world.isSolid({ x: b.x, y: b.y + 2, z: b.z })) continue;
      if (walkOnlyAt(q) || zones.blocking(t.zones, q, "noVia")) continue;
      return yield* ask("main", "walk", q, { final: false, label: "a few steps aside" });
    }
    return null;
  }

  // where along the way the next leg should head, from the recorded terrain: the furthest point of the search's path
  // that's loaded and within FRONTIER_MAX
  // one search per trip: later legs carry on along the same path while they start near it
  function cachedPath(p, goal = opts.walk) {
    const own = t.coarse && Date.now() - t.coarse.at <= COARSE_KEEP_MS && d3(t.coarse.goal || opts.walk, goal) <= GOAL_SLACK ? joinPath(t.coarse, p) : null;
    if (own) return own;
    // an earlier trip's search to the same goal under the same zones
    for (const c of coarseKept) {
      if (c.ahead || c.zonesKey !== t.zonesKey || d3(c.goal, goal) > GOAL_SLACK) continue;
      const rest = joinPath(c, p);
      if (!rest) continue;
      t.coarse = { ...c, at: Date.now() };
      log("TERRAIN", `reusing a search kept this lobby (${rest.length} steps from here)`);
      return rest;
    }
    // planned ahead toward the area's scanner point: only from its start, and only for this leg
    if (goal !== opts.walk) return null;
    for (const c of coarseKept) {
      if (!c.ahead || d3(c.goal, opts.walk) > AHEAD_GOAL_SLACK || flat(c.nodes[0], p) > COARSE_JOIN || Math.abs(c.nodes[0].y - p.y) > 6) continue;
      const rest = joinPath(c, p);
      if (!rest) continue;
      log("TERRAIN", `using a path planned ahead from the nucleus (${rest.length} steps, toward the scanner point ${d3(c.goal, opts.walk).toFixed(0)} from the goal)`);
      return rest;
    }
    return null;
  }

  function keepPath(c, goal = opts.walk) {
    const g = { x: goal.x, y: goal.y, z: goal.z };
    t.coarse = { ...c, goal: g };
    const kept = { ...c, goal: g, zonesKey: t.zonesKey };
    const same = coarseKept.findIndex((k) => !k.ahead && k.zonesKey === kept.zonesKey && d3(k.goal, kept.goal) <= 2.5 && flat(k.nodes[0], c.nodes[0]) <= COARSE_JOIN);
    if (same >= 0) coarseKept.splice(same, 1);
    coarseKept.push(kept);
    if (coarseKept.length > COARSE_KEPT_MAX) coarseKept.shift();
  }

  function forgetPaths() {
    t.coarse = null;
    const way = coarseGoal(player.pos());
    for (let i = coarseKept.length - 1; i >= 0; i--) if (d3(coarseKept[i].goal, opts.walk) <= (coarseKept[i].ahead ? AHEAD_GOAL_SLACK : GOAL_SLACK) || d3(coarseKept[i].goal, way) <= GOAL_SLACK) coarseKept.splice(i, 1);
  }

  function joinPath(c, p) {
    let best = -1, bd = COARSE_JOIN;
    c.nodes.forEach((n, i) => {
      const dd = flat(n, p);
      if (dd <= bd && Math.abs(n.y - p.y) <= 6) {
        bd = dd;
        best = i;
      }
    });
    if (best < 0) return null;
    // near the end of a path that never reached the goal (it ran out of time): search again from here
    const rest = c.nodes.slice(best);
    if (!c.reached && d3(rest[rest.length - 1], p) < FRONTIER_MIN) return null;
    return rest;
  }

  // with the goal inside a no-landing box that has a way in, the recorded blocks are searched toward that way in: 11-12
  // jungle searched toward the guardian, warped onto the temple's walled east side and stood 10-13s with no route
  function coarseGoal(p) {
    const s = opts.walk;
    // the way in isn't loaded from the nucleus (11-12: the first plan then warped onto the walled east side every trip)
    const a = (opts.approach && opts.approach()) || (opts.approachPoint && opts.approachPoint());
    if (!a || approachBad(a) || t.approachDone) return s;
    const lp = { x: opts.landing().x + 0.5, y: opts.landing().y + 1, z: opts.landing().z + 0.5 };
    const zn = t.zones.find((z) => z.noLand && z.kind === "box" && (zones.contains(z, s) || zones.contains(z, lp)));
    const ap = { x: a.x + 0.5, y: a.y + 1, z: a.z + 0.5 };
    if (!zn || zones.contains(zn, p) || d3(ap, p) <= EDGE_REACHED) return s;
    if (!t.coarseApproachLogged) log("TERRAIN", `searching toward the way into ${zn.name} ${fmt(a)}, not the goal inside it`);
    t.coarseApproachLogged = true;
    return ap;
  }

  // a search from a leg's end that ran out of ground right there: a pocket, learned as a dead end once the trip is over
  // (mid-trip the way back out through it would be dropped). 11-25 jungle: the same ledge first, 5 trips of 5
  function notePocket(from, goal, res) {
    if (res.reached || res.why || !res.nodes.length || res.expanded > POCKET_MAX || t.pocket) return;
    const end = res.nodes[res.nodes.length - 1];
    if (d3(end, from) > POCKET_REACH || d3(from, goal) < FRONTIER_MIN || castShut(from) || unloaded(supportOf(from))) return;
    if (t.executed[0] && d3(from, t.executed[0]) < FRONTIER_MIN) return;
    t.pocket = { x: from.x, y: from.y, z: from.z };
  }

  // true when the trip stood in a pocket nothing had learned yet, its route then isn't worth keeping
  function learnPocket() {
    const q = t.pocket;
    t.pocket = null;
    const lobby = serverId(), key = `${lobby}|${Math.round(opts.walk.x)},${Math.round(opts.walk.y)},${Math.round(opts.walk.z)}`;
    // never reached, or enough learned on the way to this goal: some ground is all pockets
    if (!q || !TRAIL.some((n) => d3(n, q) <= POCKET_REACH) || (POCKETS.get(key) || 0) >= POCKETS_MAX || !zones.learnDeadEnd(q)) return false;
    POCKETS.set(key, (POCKETS.get(key) || 0) + 1);
    forgetPaths();
    log("PLAN", `dead end at ${fmt(q)}: the ground there goes nowhere, legs part way keep out of it for the lobby`);
    return true;
  }

  function seedOff(why) {
    log("PLAN", `fresh look given up: ${why}; back onto the kept route`);
    t.exploring = false;
    t.exploreBack = true;
  }

  // the seeded look's search: off the kept route's points, at their height (a tunnel floor under a ledge stays open)
  const offKept = (q) => t.seedLook.avoid.some((n) => Math.hypot(q.x - n.x, q.z - n.z) <= SEED_AVOID_R && Math.abs(q.y - n.y) <= SEED_AVOID_DY);

  function* coarse(from) {
    if (!terrain.keep(log)) return null;
    const p = from || player.pos(), s = coarseGoal(p);
    const seeding = !from && t.seedLook && !t.seedLook.used;
    if (seeding) t.seedLook.used = true;
    let nodes = seeding ? null : cachedPath(p, s);
    if (!nodes) {
      const job = terrain.search(p, s, seeding ? (q) => avoidWalk(q) || offKept(q) : avoidWalk, log);
      if (!job) return null;
      const began = Date.now();
      let res;
      while (!(res = job.step(WAIT_SLICE_MS))) {
        if (Date.now() - began > TERRAIN_MAX_MS) {
          job.stop();
          res = job.step(0);
          break;
        }
        yield;
      }
      log("TERRAIN", `search ${res.reached ? "reached the goal" : "got as close as the recorded blocks go"}: ${res.nodes.length} steps, ${res.expanded} looked at in ${Date.now() - began}ms${res.why ? ` (${res.why})` : ""}`);
      nodes = res.nodes;
      if (t.lastLeg === SEARCH_LEG && !seeding) notePocket(p, s, res);
      if (nodes.length && !seeding) keepPath({ nodes, reached: res.reached, at: Date.now() }, s);
    }
    const res = { nodes };
    let pick = null, walked = 0;
    for (let i = 1; i < res.nodes.length; i++) {
      walked += d3(res.nodes[i - 1], res.nodes[i]);
      if (walked > 2 * FRONTIER_MAX) break;
      const n = res.nodes[i];
      // a point whose straight line clips the den would only get a planner route through it
      if (d3(n, p) <= FRONTIER_MAX && !unloaded({ x: n.x, y: n.y - 1, z: n.z }) && !walkCrosses(p, n)) pick = n;
    }
    if (!pick || d3(pick, p) < FRONTIER_MIN || flat(pick, s) >= flat(p, s)) {
      if (seeding) seedOff("its search found no other point to head for");
      return null;
    }
    if (seeding) log("PLAN", `fresh look heads for ${fmt(pick)}, off the kept route`);
    // the recorded blocks run through the caves: heading down there for a goal far above is the long way (22:53 goblin,
    // king y84 to the den roof y135: search points at y77, 66, 69, then a 9-warp route back out, 25s)
    if (s.y - p.y > GOAL_ABOVE && pick.y < p.y - DOWN_FOR_UP) {
      if (!t.downSkipped) log("TERRAIN", `search point ${fmt(pick)} heads down for a goal ${(s.y - p.y).toFixed(0)} above, hopping toward it instead`);
      t.downSkipped = true;
      return null;
    }
    return { x: pick.x, y: pick.y, z: pick.z, label: SEARCH_LEG };
  }

  // the old hop scan: open floors in a fan along the straight line plus rings around the goal and spots around a
  // den in the way, priced together off-thread. the walkable ones that make progress first
  function* fanScan() {
    const s = opts.walk, p = player.pos();
    const dx = s.x - p.x, dz = s.z - p.z, fl = Math.hypot(dx, dz);
    if (fl < 1) return { walk: [], warp: [], found: 0 };
    const ux = dx / fl, uz = dz / fl;
    const wide = t.widen > 0;
    const laterals = wide ? SAMPLE_LATERAL.concat(WIDE_LATERAL) : SAMPLE_LATERAL;
    const rings = wide ? GOAL_RINGS.concat(WIDE_RINGS) : GOAL_RINGS;
    const tasks = [];
    for (let along = SAMPLE_STEP; along <= Math.min(SAMPLE_MAX, fl - 8); along += SAMPLE_STEP) {
      // heights follow a line from ours to the goal's, so a walk that starts high works down instead of staying up top
      const y0 = p.y + (s.y - p.y) * (along / fl);
      for (const side of laterals) tasks.push({ x: p.x + ux * along - uz * side, z: p.z + uz * along + ux * side, y0, label: `${along} out${side ? ` ${side > 0 ? "+" : ""}${side}` : ""}` });
    }
    // the den or a dead end on the straight line: spots past its edge on either side
    const den = t.zones.filter((zn) => (zn.noWalk || zn.noVia) && zn.kind === "cyl" && zones.entry(p, s, zn) !== null).sort((a, b) => zones.entry(p, s, a) - zones.entry(p, s, b))[0];
    if (den) {
      const k = Math.max(0, Math.min(1, ((den.x - p.x) * ux + (den.z - p.z) * uz) / fl));
      const y0 = p.y + (s.y - p.y) * k;
      for (const side of [-1, 1]) {
        for (const extra of [0, DETOUR_MARGIN]) {
          const off = den.r + DETOUR_MARGIN + extra;
          tasks.push({ x: den.x - uz * side * off, z: den.z + ux * side * off, y0, label: `around ${den.name} ${side > 0 ? "+" : "-"}${off}`, around: true });
        }
      }
    }
    for (const r of rings) {
      if (fl <= r + 8) continue;
      for (let a = 0; a < 8; a++) tasks.push({ x: s.x + Math.cos(a * Math.PI / 4) * r, z: s.z + Math.sin(a * Math.PI / 4) * r, y0: s.y, label: `goal ring ${r}` });
    }
    const minFeet = Math.min(Math.floor(s.y), Math.floor(p.y)) - MAX_BELOW_GOAL, windowY = SAMPLE_WINDOW_Y * (1 + t.widen);
    const found = [];
    let i = 0, avoided = 0, ticks = 0;
    while (i < tasks.length) {
      const until = Date.now() + SLICE_MS;
      while (i < tasks.length && Date.now() < until) {
        const c = tasks[i++];
        const spot = openFloor(Math.floor(c.x), Math.floor(c.z), Math.floor(c.y0), minFeet, windowY);
        if (!spot || flat(spot, s) < 8 || found.some((f) => flat(f, spot) < SAME_SPOT)) continue;
        if (avoidWalk(spot) || walkCrosses(p, spot)) {
          avoided++;
          continue;
        }
        found.push({ x: spot.x, y: spot.y, z: spot.z, label: c.label, gain: fl - flat(spot, s), around: !!c.around });
      }
      ticks++;
      if (i < tasks.length) yield;
    }
    // spots around the den or a dead end gain little but are the way round: always priced
    const around = found.filter((c) => c.around && c.gain > 0);
    const sampled = around.concat(found.filter((c) => !c.around && c.gain > 0).sort((a, b) => b.gain - a.gain).slice(0, MAX_PRICED - around.length));
    log("PLAN", `hop scan from ${fmt(p)}${wide ? ` (wider #${t.widen})` : ""}: ${found.length} open spot(s) over ${ticks} tick(s)${avoided ? `, ${avoided} dropped near ${den ? den.name : "a zone"}` : ""}`);
    if (!sampled.length) return { walk: [], warp: [], found: found.length };
    const costs = yield* price(sampled);
    sampled.forEach((c, k) => (c.cost = costs ? costs[k] : undefined));
    // spots walking can't reach may still be a warp away: the furthest the planner can reach (most progress first)
    const warp = sampled.filter((c) => d3(c, p) <= ETHER_HOP_RANGE && c.gain >= MIN_ETHER_HOP_GAIN && !zones.blocking(t.zones, c, "noLand") && !zones.blocking(t.zones, c, "noVia")).slice(0, ETHER_HOP_TRIES);
    let walk;
    if (!costs) walk = sampled.filter((c) => d3(c, p) <= 60);
    else {
      walk = sampled.filter((c) => c.cost >= 0 && c.cost <= c.gain * MAX_COST_PER_GAIN);
      if (!walk.length) walk = sampled.filter((c) => c.cost >= 0).sort((a, b) => a.cost / a.gain - b.cost / b.gain);
      log("PLAN", `hop prices: ${sampled.filter((c) => c.cost >= 0).slice(0, 8).map((c) => `${c.label}: cost ${c.cost.toFixed(0)} for ${c.gain.toFixed(0)} closer`).join(", ") || "none reachable"}`);
    }
    // with the den or a dead end on the line, the spots around it go first
    walk.sort((a, b) => (b.around ? 1 : 0) - (a.around ? 1 : 0));
    return { walk: walk.slice(0, HOP_TRIES), warp, found: found.length };
  }

  // one planning round from where we are: a kept route, then straight to the goal (walking, warps if it winds), then a leg
  // part way (terrain search, then the hop scan). purpose: main (we're waiting on it), ahead (the current leg is
  // nearly done), better (we're walking: would warping the rest be quicker)
  // from: plan as if standing there (the next leg, from where the current one ends); no hop scan or bare walk then,
  // they look at what's loaded around us
  // a walk from here while we wait on mana at a warp: to the goal, or part way along the terrain search
  function* manaWalkRound() {
    const p = player.pos(), s = opts.walk;
    if (flat(p, s) <= WALK_PLAN_RANGE && !unloaded(s) && !missed("walk", s)) {
      const r = yield* ask("manawalk", "walk", s, { final: true, label: "the goal" });
      if (r) return r;
    }
    const f = yield* coarse();
    if (f && !missed("walk", f)) return yield* ask("manawalk", "walk", f, { final: false, label: f.label });
    return null;
  }

  // other blocks as good as the goal's landing, nearest first, a few a round (misses rotate the rest in). bal 11-04:
  // of the ledge row only 653 77 367 could be warped onto, and runs aiming at 654/655 wandered the roof for 77s
  function* warpAlternates(purpose, from, p) {
    if (!opts.landings) return null;
    let tries = 0;
    for (const L of opts.landings()) {
      if (tries >= ALT_LANDING_TRIES) break;
      if (unloaded(L) || OPEN_BLOCK.test(world.blockAt(L.x, L.y, L.z)) || d3(L, p) > PLANNER_RANGE || missed("ether", L, from)) continue;
      if (zones.blocking(t.zones, { x: L.x + 0.5, y: L.y + 1, z: L.z + 0.5 }, "noLand")) continue;
      // the block we stand on: a route onto it ends where it started
      if (Math.floor(p.x) === L.x && Math.floor(p.z) === L.z && Math.abs(p.y - L.y - 1) < 1) continue;
      // about level with the goal, only one nearer it: 11-25 15:35 and 16:01 bal went between two of them, 428 routes
      if (Math.abs(p.y - opts.walk.y) < ALT_LEVEL && d3({ x: L.x + 0.5, y: L.y + 1, z: L.z + 0.5 }, opts.walk) > d3(p, opts.walk) - ALT_NEARER) continue;
      tries++;
      const r = yield* ask(purpose, "ether", L, { final: false, label: "another landing by the goal" }, from);
      if (r) return r;
    }
    return null;
  }

  function unstandableGoal(L) {
    return GOAL_UNSTANDABLE.find((g) => g.x === L.x && g.y === L.y && g.z === L.z) || null;
  }

  // true once the planner said not standable onto L from two starts UNSTANDABLE_STARTS apart (a bad start fails once)
  function learnUnstandable(L, start) {
    const g = unstandableGoal(L) || (GOAL_UNSTANDABLE.push({ x: L.x, y: L.y, z: L.z, starts: [], on: false }), GOAL_UNSTANDABLE[GOAL_UNSTANDABLE.length - 1]);
    if (!g.starts.some((q) => d3(q, start) < UNSTANDABLE_STARTS)) g.starts.push({ x: start.x, y: start.y, z: start.z });
    if (g.starts.length >= 2) g.on = true;
    return g.on;
  }

  // landable blocks beside an unstandable goal landing, nearest first; the walk on to the goal is the next round's
  function* besideGoal(purpose, L, from, p) {
    const spots = [];
    for (let dx = -BESIDE_R; dx <= BESIDE_R; dx++) for (let dz = -BESIDE_R; dz <= BESIDE_R; dz++) for (let dy = -1; dy <= 1; dy++) {
      const b = { x: L.x + dx, y: L.y + dy, z: L.z + dz };
      if ((!dx && !dz) || unloaded(b) || !landable(b) || !world.isSolid(b) || unstandableGoal(b)) continue;
      if (d3({ x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 }, from ? { x: from.x + 0.5, y: from.y + 1, z: from.z + 0.5 } : p) < 3) continue;
      if (missed("ether", b, from) || zones.blocking(t.zones, { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 }, "noLand")) continue;
      spots.push(b);
    }
    spots.sort((a, b) => d3(a, L) - d3(b, L));
    for (const b of spots.slice(0, BESIDE_TRIES)) {
      const info = { final: false, label: "a block beside the goal" };
      const r = yield* ask(purpose, "ether", b, info, from);
      if (r) return r;
      if (UNSTANDABLE.test(String(info.error || ""))) learnUnstandable(b, from || p);
    }
    return null;
  }

  // the whole trip as one IT chain may be asked from here: in range, IT usable at both ends, not turned down this lobby
  function chainHere(p) {
    return itAt(p) && d3(p, opts.walk) > IT_SHORT && d3(p, opts.walk) <= IT_CHAIN_RANGE && !castBlocked(opts.walk) && !denNear(opts.walk) && !zones.blocking(t.zones, opts.walk, "noLand") && !chainSkipAt(p, opts.walk) && !missed("it", supportAt(opts.walk));
  }

  // polinex's IT planner for the rest of the trip, run as one chain; null and remembered for the lobby when it has none
  function* askChain(purpose, from, best) {
    const p = from || player.pos(), goal = supportAt(opts.walk);
    const info = { final: true, label: "the goal (IT chain)", maxMs: IT_CHAIN_MS, long: true };
    const r = yield* ask(purpose, "it", goal, info, from);
    if (!r) {
      // a timeout counts too: 21:45 goblin's den stood 1.5s on one every trip
      if (info.status === "found" || info.status === "no_path" || info.status === "timeout") chainSkip(p, opts.walk, info.status);
      return null;
    }
    r.chain = true;
    r.chainFrom = { x: p.x, y: p.y, z: p.z };
    r.est = chainEst(p, r.nodes);
    if (best) log("PLAN", `${r.label}: ${r.its} teleport(s), ~${routeCost(r).toFixed(1)}s against ~${routeCost(best).toFixed(1)}s ${best.warps ? "warping" : "walking"}`);
    return r;
  }

