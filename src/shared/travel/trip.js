  function deliver(route, purpose, ms, forRoute) {
    if (purpose === "next") {
      // its leg ended while it was being planned: taken now if it starts where we stand, not thrown away for a fresh
      // round to plan the same thing again (goblin 11-12: 1.4s of next leg, then 0.8s planning it again)
      if (route && forRoute && !t.route && forRoute === t.endedRoute && t.mode === "plan") {
        t.next = route;
        if (takeNext()) return log("PLAN", `${route.label} (next leg) came in just after the last leg ended, taking it`);
        t.next = null;
        return;
      }
      // only for the leg it was planned after, and kept until that leg ends
      if (route && forRoute && forRoute === t.route) t.next = route;
      else if (!route && forRoute === t.route) log("PLAN", `no next leg from where this one ends yet (${ms}ms)`);
      return;
    }
    if (purpose === "main") {
      if (route && staleStart(route, purpose)) return;
      if (route) {
        t.relaxNext = !!route.relaxed;
        t.rounds = 0;
        return startRoute(route);
      }
      t.rounds++;
      const p = player.pos();
      if (t.rounds === 1 && t.softRejects > 0) {
        t.mode = "plan";
        log("PLAN", `${t.softRejects} route(s) found from ${fmt(p)} but each broke a preference (long way round, doubling back, a dead end), trying again now with those relaxed`);
        return;
      }
      if (t.rounds >= NATIVE_AFTER && nativeAllowed()) return toNative();
      // an empty round from a spot the planners call unstandable (an IT hop landing in a pit) only ends by moving
      // 11-11: inside the temple's bomb zone right after a reload every round is empty too; jumping there helps nothing
      const pitHere = t.unstandable && d3(t.unstandable, p) < 2 && !castBlocked(p);
      if (pitHere && t.rounds >= 2 && (t.nudges || 0) < NUDGES) {
        t.acct.noRoute++;
        log("WARN", `no route from ${fmt(p)} for ${t.rounds} rounds, jumping loose before looking again`);
        return startNudge(p);
      }
      const wait = Math.min(RETRY_MAX_MS, RETRY_MS * t.rounds);
      t.widen = Math.min(MAX_WIDEN, t.widen + 1);
      t.mode = "wait";
      t.retryAt = Date.now() + wait;
      t.acct.noRoute++;
      log("WARN", `no route from ${fmt(p)} (${opts.distance().toFixed(1)} away, round took ${ms}ms), looking again wider in ${wait}ms`);
      return;
    }
    if (route && purpose === "better") {
      const first = route.nodes.findIndex((n) => n.type === "ETHERWARP");
      const d = d3(route.nodes[0], player.pos());
      if (d > STALE_START && first > 0 && d <= STALE_WARP) {
        log("PLAN", `${route.label} (better) was planned ${d.toFixed(1)} back, casting its first warp from here`);
        const head = { ...player.pos(), type: "WALK" };
        if (route.nodes[first - 1]) route.nodes[first].castAt = route.nodes[first - 1];
        route = Object.assign(makeRoute([head, ...route.nodes.slice(first)], { kind: route.kind, purpose: route.purpose, target: route.target, label: route.label, final: route.final }), { relaxed: route.relaxed });
      }
    }
    if (route && purpose !== "next" && staleStart(route, purpose)) return;
    if (purpose === "manawalk") return takeManaWalk(route, ms, forRoute);
    if (purpose === "shortcut") {
      if (!route || !t.route || forRoute !== t.route || t.mode !== "run") return;
      if (manaLeft() < manaCost() * (1 + MANA_RESERVE_WARPS)) {
        log("PLAN", `${route.cutNote}: short of mana, staying on the walk`);
        return;
      }
      const next = t.next, tries = t.nextTries;
      log("PLAN", `taking a ${route.cutNote}`);
      startRoute(route);
      t.next = next;
      t.nextTries = tries;
      return;
    }
    if (!route) return;
    if (purpose === "better" && t.route) {
      const left = remainingEst();
      // with the wait for its mana in, and each warp priced up (walking first)
      const warpS = routeCost(route);
      if (warpS + BETTER_SAVES_S > left) {
        log("PLAN", `warping the rest (~${warpS.toFixed(1)}s with the mana and warps priced up) isn't worth it over walking it (~${left.toFixed(1)}s), staying on the walk`);
        return;
      }
      log("PLAN", `warping the rest (~${warpS.toFixed(1)}s with the mana and warps priced up) beats walking it (~${left.toFixed(1)}s), switching`);
    }
    startRoute(route);
  }

  function takeManaWalk(route, ms, forRoute) {
    if (!t.route || forRoute !== t.route || t.mode !== "run") return;
    if (!route) {
      log("PLAN", `no walk from ${fmt(player.pos())} while waiting on mana (${ms}ms), warping as it comes`);
      return;
    }
    const p = player.pos();
    const end = route.nodes[route.nodes.length - 1];
    const walkRate = (d3(p, opts.walk) - d3(end, opts.walk)) / Math.max(0.5, route.est);
    const warpRate = warpPace(p);
    if (walkRate <= warpRate) {
      log("PLAN", `walking gains ${walkRate.toFixed(1)}/s, warping as the mana comes ${warpRate.toFixed(1)}/s (regen ~${regenRate().toFixed(0)}/s): staying on the warps`);
      return;
    }
    log("PLAN", `walking gains ${walkRate.toFixed(1)}/s, warping as the mana comes ${warpRate.toFixed(1)}/s (regen ~${regenRate().toFixed(0)}/s): walking until the mana's back`);
    route.manaWalk = true;
    startRoute(route);
  }

  function remainingEst() {
    const r = t.route;
    if (!r) return 0;
    let rest = [];
    for (let k = t.seg; k < r.segs.length; k++) {
      const sg = r.segs[k];
      if (sg.kind === "warp") rest.push(sg.node);
      else if (sg.kind === "walk") rest = rest.concat(sg.nodes);
      else rest.push({ ...sg.target, type: "WALK" });
    }
    // a leg part way still leaves the walk from its end to the goal
    const end = rest.length ? rest[rest.length - 1] : player.pos();
    return estimate([player.pos(), ...rest]) + (r.final ? 0 : d3(end, opts.walk) / WALK_BPS);
  }

  // the next leg planned early, started once we're where it was planned from (cut to start at the node nearest us)
  // the next leg comes back past where we are (jungle 11-03: the leg into the temple's maze ran on 4s down a corridor
  // the walk to the goal then came back up, ~8s): join it here, at its furthest node near us
  function shortcutNext(p) {
    const n = t.next;
    if (!n || d3(p, n.from) <= NEXT_JOIN) return false;
    let at = -1;
    for (let i = 1; i < n.nodes.length; i++) if (d3(n.nodes[i], p) <= NEXT_JOIN) at = i;
    if (at < 0) return false;
    const nodes = n.nodes.slice(at);
    if (nodes[0].type === "ETHERWARP") nodes[0] = { ...nodes[0], type: "WALK" };
    const route = makeRoute(nodes, { kind: n.kind, purpose: "next", target: n.target, final: n.final, label: n.label, mem: n.mem, longWay: n.longWay, blind: n.blind });
    if (zones.vet(route.nodes, t.zones, p, !route.final)) return false;
    t.next = null;
    log("ROUTE", `the next leg comes back past here (its node ${at}): joining it now instead of going on to ${fmt(n.from)}`);
    startRoute(route);
    return true;
  }

  function takeNext() {
    const n = t.next;
    if (!n || d3(player.pos(), n.from) > NEXT_JOIN) return false;
    t.next = null;
    const route = makeRoute(n.nodes, { kind: n.kind, purpose: "next", target: n.target, final: n.final, label: n.label, mem: n.mem, longWay: n.longWay, blind: n.blind });
    const bad = zones.vet(route.nodes, t.zones, player.pos(), !route.final);
    if (bad) {
      log("PLAN", `next leg dropped: ${bad.why}`);
      return false;
    }
    startRoute(route);
    return true;
  }

  function startRoute(planned) {
    const route = bigWarpsFirst(planned);
    // asks for the old route's pieces would only hold the one-at-a-time queue
    pathq.cancel(owner, "itahead");
    pathq.cancel(owner, "chainahead");
    t.chainAhead = null;
    startPrefetch(route);
    if (t.creep) endCreep();
    const swapping = !!t.route;
    if (swapping) noteWalked();
    if (t.planner && t.planner.purpose === "next") {
      pathq.cancel(owner, "next");
      t.planner = null;
    }
    t.next = null;
    t.nextTries = 0;
    noteWalkFrom(route);
    if (route.mem && !t.acct.routes && !route.joinedFar) t.replayed = route.mem;
    t.route = route;
    t.lastLeg = route.label;
    t.seg = 0;
    t.mode = "run";
    t.manaWait = false;
    t.acct.routes++;
    t.betterAt = Date.now();
    t.routeBestD = opts.distance();
    t.routeBestP = player.pos();
    if (!swapping) stopMoving();
    log("ROUTE", `${swapping ? "switching to" : "taking"} ${describe(route)}${route.final ? "" : ", part way"} from ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out`);
  }

  // the part of the walk under way that's behind us, so a kept route has no gap where a leg was cut short
  function noteWalked() {
    const sg = t.route && t.route.segs[t.seg];
    if (!sg || sg.kind !== "walk" || !sg.startedAt) return;
    const p = player.pos();
    let best = -1, bd = Infinity;
    sg.nodes.forEach((n, i) => {
      if (d3(n, p) < bd) {
        bd = d3(n, p);
        best = i;
      }
    });
    t.executed.push(...sg.nodes.slice(0, best + 1));
  }

  // soft: nothing wrong with the route itself (we're out of mana), so a kept route stays and its target isn't a miss
  function fail(why, soft) {
    dropPrefetch();
    const r = t.route, p = player.pos();
    // a warp that wouldn't land says the warp is flaky, not that the walk here leads nowhere
    if (/no landing on|couldn't land on/.test(why)) t.warpMiss = { x: p.x, y: p.y, z: p.z, at: Date.now() };
    noteWalked();
    log(soft ? "ROUTE" : "WARN", `route (${r.label}) ${soft ? "set aside" : "dropped"} at ${fmt(p)} ${opts.distance().toFixed(1)} out: ${why}`);
    if (r.label === "kept way out" && t.exitUsed && ++t.exitUsed.fails >= EXIT_FAILS && EXITS.includes(t.exitUsed)) EXITS.splice(EXITS.indexOf(t.exitUsed), 1);
    // the way onto a far-off kept route broke, not the route: set it aside for this trip
    const onMem = r.mem && r.mem.nodes.some((n) => d3(n, p) <= routemem.JOIN_RANGE * 2);
    if (r.mem && !soft && r.joinedFar && !onMem) {
      t.farSkip.add(r.mem);
      log("PLAN", "kept route set aside for this trip (the way onto it broke)");
    } else if (r.mem && !soft && r.mem === t.memStays) {
      t.memStays = null;
      log("PLAN", `kept route stays: its long instant transmission gave up ${r.mem.itFails}x in a row, forgotten at ${MEM_IT_FAILS}`);
    } else if (r.mem && !soft) {
      routemem.forget(r.mem);
      log("PLAN", "kept route forgotten");
    }
    if (r.target && r.kind !== "replay" && !soft) markMiss(r.kind, r.target);
    t.route = null;
    t.chain = null;
    t.next = null;
    t.mode = "plan";
    stopMoving();
    return "moving";
  }

  function advance() {
    t.seg++;
    if (t.seg < t.route.segs.length) return "moving";
    const r = t.route;
    t.route = null;
    t.endedRoute = r;
    t.mode = "plan";
    if (!opts.arrived() && startCreep()) {
      log("ROUTE", `${r.label} done at ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out: creeping the rest`);
      return "moving";
    }
    // the planner calls this the end but arrived() doesn't: the same request from here would only end here again
    if (r.final && r.target && !opts.arrived()) markMiss(r.kind, r.target);
    // a kept route that ends short of arriving would only be joined again here (divan 21:28: 10 replays in 0.9s)
    if (r.kind === "replay" && !opts.arrived()) markMiss("replay", opts.walk);
    log("ROUTE", `${r.label} done at ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out${t.next ? ", next leg ready" : ""}`);
    takeNext();
    return "moving";
  }

