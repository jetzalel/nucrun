  // the warp about to be cast, as an IT seg with that warp as its fallback; null when the warp is needed: a climb,
  // a long hop, a closed line or no ground under it, or the exact landing on the goal
  function itInstead(sg, p) {
    if (sg.startedAt || sg.tries || sg.stepTo) return null;
    if (!itAt(p)) return Date.now() < t.itRetryAt && transmission.range() > 0 ? { why: "IT resting after a failure" } : null;
    const n = sg.node, d = d3(p, n), up = n.y - p.y;
    const r = t.route, last = !r.segs.slice(t.seg + 1).some((x) => x.kind === "warp" || x.kind === "it");
    if (r.final && last && d3(n, opts.walk) <= IT_GOAL_KEEP) return { why: "the landing on the goal" };
    if (d < IT_OPEN_MIN) return { why: `${d.toFixed(0)} out, a walk's job` };
    const target = supportOf(n);
    if (denNear(target)) return { why: "by the Goblin Queen's den: warps only" };
    if (itPitNear(target) || blindBadAt(p, target)) return { why: "IT failed onto there this lobby" };
    const keep = (it, how, end, noWalk) => ({ kind: "it", nodes: it, target: end ? supportOf(end) : target, walkOn: end && !noWalk ? { kind: "walk", nodes: [{ x: end.x, y: end.y, z: end.z, type: "WALK" }, { x: n.x, y: n.y, z: n.z, block: target, type: "WALK" }], skipChecked: true, itChecked: true } : null, est: it.filter((m) => m.type === "IT").length * IT_HOP_S * IT_PACE.ratio, how, skipChecked: true, itChecked: true, fallback: { kind: "warp", node: n, castAt: sg.castAt, itChecked: true, skipChecked: true } });
    const flatNode = [{ x: n.x, y: n.y, z: n.z, block: target, type: "IT" }];
    const teleports = Math.ceil(d / Math.max(1, transmission.range()));
    const open = d <= IT_OPEN_MAX && up <= IT_OPEN_UP && -up <= IT_OPEN_DOWN && openHop(p, n);
    if (open && manaLeft() >= teleports * IT_MANA + manaCost() && (!sg.skipWarp || teleports <= 1)) return keep(flatNode, "open ground");
    // priced as one cast against the pieces it cuts: 11-18 22:40 goblin swapped a 55-block skip for 5 teleports
    // (~2.7s), which stalled, and the warp after it froze the game 1.9s
    if (sg.skipWarp) return { why: `skip-ahead's one warp (${teleports} teleport(s) as IT)` };
    // polinex's own IT planner, asked while the piece before it ran: it routes round what a straight line can't
    if (up > IT_UP_MAX) return { why: `${up.toFixed(0)} up, a warp's climb` };
    const pl = sg.itPlan;
    if (!pl) return { why: open ? "mana" : `${d.toFixed(0)} out ${up >= 0 ? "+" : ""}${up.toFixed(0)}, line not open, no IT plan asked`, wait: !open };
    if (!pl.done) return { why: `its IT plan hadn't come back in ${IT_PLAN_WAIT_MS}ms`, wait: true };
    if (pl.why) return { why: `IT plan: ${pl.why}` };
    if (d3(p, pl.from) > WARP_FROM_NEAR) return { why: "IT plan was from elsewhere" };
    if (manaLeft() < pl.teleports * IT_MANA + manaCost()) return { why: "mana" };
    // ending below the landing: no walk climbs back up, so only when the next piece casts from wherever we stand
    if (pl.below) {
      const nx = r.segs[t.seg + 1];
      if (!nx || nx.kind === "walk" || nx.kind === "bare") return { why: `IT plan: lands ${(-pl.below).toFixed(1)} below, a walk on from the landing` };
      // the next warp is cast, and its own IT asked, from where this one ends
      if (nx.kind === "warp" && !nx.startedAt) Object.assign(nx, { castAt: { x: pl.end.x, y: pl.end.y, z: pl.end.z }, itPlan: null });
      return keep(pl.nodes, `planned, ${pl.teleports} teleport(s), ending ${(-pl.below).toFixed(1)} below its landing, the next ${nx.kind === "it" ? "IT" : "warp"} cast from there`, pl.end, true);
    }
    return keep(pl.nodes, `planned, ${pl.teleports} teleport(s)${pl.end ? `, ending ${flat(pl.end, n).toFixed(1)} off and walking the rest` : ""}`, pl.end);
  }

  // asks polinex's IT planner about the warp in seg k while the piece before it runs, so the cast never waits on it
  function prefetchIt(k) {
    const sg = t.route.segs[k];
    if (!sg || sg.kind !== "warp" || sg.itPlan || sg.startedAt) return;
    const from = sg.castAt || t.route.nodes[0], n = sg.node;
    const pl = (sg.itPlan = { done: false, at: Date.now(), from: { x: from.x, y: from.y, z: from.z } });
    const r = t.route;
    const last = !r.segs.slice(k + 1).some((x) => x.kind === "warp" || x.kind === "it");
    if ((r.final && last && d3(n, opts.walk) <= IT_GOAL_KEEP) || d3(from, n) < IT_OPEN_MIN || n.y - from.y > IT_UP_MAX || from.y - n.y > IT_PLAN_DROP || flat(from, n) > MIX_HOP_FLAT) {
      Object.assign(pl, { done: true, why: n.y - from.y > IT_UP_MAX ? `${(n.y - from.y).toFixed(0)} up, a warp's climb` : from.y - n.y > IT_PLAN_DROP ? `${(from.y - n.y).toFixed(0)} down, a warp's drop` : flat(from, n) > MIX_HOP_FLAT ? "too far" : "not asked" });
      return;
    }
    askItPlan(pl, from, n, MIX_MAX_TELEPORTS);
  }

  // polinex's IT planner from `from` onto n's block, checked into pl: { nodes, teleports } or { why }
  function askItPlan(pl, from, n, maxTeleports, onOk) {
    const landing = supportOf(n);
    if (denNear(landing) || denNear(from)) return void Object.assign(pl, { done: true, why: "by the Goblin Queen's den: warps only" });
    pathq.submit({ owner, kind: "itahead", log, maxMs: IT_AHEAD_MS, priority: 1, start: () => transmission.findPathAsync(supportAt(from), landing, { budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q) => {
      const steps = status === "found" && q ? Array.from(q.result() || []) : null;
      pl.done = true;
      if (!steps || !steps.length) return void (pl.why = status === "found" ? "no route" : status);
      const teleports = steps.filter((st) => st.type === "TELEPORT" || st.type === "TELEPORT_AIR").length, end = steps[steps.length - 1];
      const back = steps.some((st, j) => j > 0 && flat(st, n) > flat(steps[j - 1], n) + MIX_BACK);
      if (!teleports) pl.why = "no teleport in it";
      else if (teleports > maxTeleports) pl.why = `${teleports} teleports`;
      else if (flat(end, n) > IT_LAND_LOOSE || end.y - n.y < -IT_LAND_BELOW || end.y - n.y > IT_LAND_ABOVE) pl.why = `lands off (${flat(end, n).toFixed(1)} flat, ${(end.y - n.y).toFixed(1)} up)`;
      else if (back) pl.why = "turns back";
      else {
        const it = steps.map(itNode);
        if (zones.vet(it, t.zones, from, false)) pl.why = "zone";
        // ending a few off the landing: IT to where it ends, then walk the rest (16:59-17:19 goblin's king trip kept 3
        // of its 5 warps for "lands off")
        else Object.assign(pl, { nodes: it, teleports, below: end.y - n.y < -MIX_LAND_DY ? end.y - n.y : 0, end: flat(end, n) > MIX_LAND_FLAT || Math.abs(end.y - n.y) > MIX_LAND_DY ? itNode(end) : null });
        if (!pl.why && onOk) onOk(pl);
      }
    } });
  }

  // where a piece leaves us, so the one after it can be planned from there
  // about how long a piece has left from p: a walk at IT_WALK_BPS along its nodes, a warp ETHER_S, an IT its estimate
  function pieceSecs(sg, p) {
    if (!sg) return 0;
    if (sg.kind === "warp") return ETHER_S;
    if (sg.kind === "it") return sg.est || ETHER_S;
    if (sg.kind !== "walk") return 0;
    let len = 0, prev = p;
    for (const n of sg.nodes) {
      if (len === 0 && flat(n, p) <= NODE_REACHED) continue;
      len += d3(prev, n);
      prev = n;
    }
    return len / IT_WALK_BPS;
  }

  function segEnd(sg) {
    if (!sg) return null;
    if (sg.kind === "walk") return sg.nodes[sg.nodes.length - 1];
    if (sg.kind === "warp") return sg.node;
    if (sg.kind === "it" && sg.target) return { x: sg.target.x + 0.5, y: sg.target.y + 1, z: sg.target.z + 0.5 };
    return null;
  }

  // the walk node an IT would take us to: the walk's end, or on the walk onto the goal the last node still
  // POSITION_WALK out (walking into place stays a walk); -1 when that's under WALK_IT_MIN away
  function walkItEnd(sg, k, from) {
    const r = t.route, onto = r.final && k === r.segs.length - 1;
    for (let j = sg.nodes.length - 1; j >= 0; j--) {
      const n = sg.nodes[j];
      if (onto && d3(n, opts.walk) < POSITION_WALK) continue;
      // a walk on into jungle's bomb zone: IT to its edge, the walk inside stays a walk
      // and into the Goblin Queen's den: IT to its edge, warps and short walks inside
      if (zones.blocking(t.zones, n, "noLand") || castBlocked(n) || denNear(n)) continue;
      return d3(from, n) >= WALK_IT_MIN ? j : -1;
    }
    return -1;
  }

  // a walk stretch (bob-ombed tunnels, open ground) asked of polinex's IT planner while the piece before it runs:
  // 11-18 16:21 jungle walked 50 blocks of open ground in 2.6s before the temple
  function prefetchWalkIt(k, from) {
    const r = t.route, sg = r.segs[k];
    if (!sg || sg.kind !== "walk" || sg.itPlan || sg.startedAt || r.manaWalk) return;
    from = from || segEnd(r.segs[k - 1]);
    if (!from) return;
    const j = walkItEnd(sg, k, from);
    const pl = (sg.itPlan = { done: false, at: Date.now(), from: { x: from.x, y: from.y, z: from.z }, j });
    if (j < 0) return void Object.assign(pl, { done: true, quiet: true, why: "short" });
    const n = sg.nodes[j], d = d3(from, n);
    const walkS = estimate([from, ...sg.nodes.slice(0, j + 1)]);
    pl.walkS = walkS;
    if (walkS - itGuess(d) < WALK_IT_SAVE_S) return void Object.assign(pl, { done: true, quiet: true, why: "walking is about as quick" });
    if (n.y - from.y > IT_UP_MAX || from.y - n.y > IT_PLAN_DROP) return void Object.assign(pl, { done: true, quiet: n.y - from.y > IT_UP_MAX, why: n.y - from.y > IT_UP_MAX ? `${(n.y - from.y).toFixed(0)} up` : `${(from.y - n.y).toFixed(0)} down` });
    askItPlan(pl, from, n, Math.max(MIX_MAX_TELEPORTS, Math.ceil(d / Math.max(1, transmission.range())) + WALK_IT_EXTRA_TELEPORTS));
  }

  // the walk under way as IT onto its node j, the walk kept as the fallback, the rest of it (into place) walked after
  function walkIt(sg, p) {
    const pl = sg.itPlan;
    if (!pl || !pl.done) return null;
    if (pl.why) return pl.quiet ? null : { why: `IT plan: ${pl.why}` };
    if (d3(p, pl.from) > WARP_FROM_NEAR) return { why: "IT plan was from elsewhere" };
    if (!itAt(p)) return null;
    if (manaLeft() < pl.teleports * IT_MANA + manaCost()) return { why: "mana" };
    const n = sg.nodes[pl.j], target = supportOf(n);
    if (itPitNear(target)) return { why: "IT failed onto there this lobby" };
    const head = sg.nodes.slice(0, pl.j + 1), rest = sg.nodes.slice(pl.j + 1);
    const it = { kind: "it", nodes: pl.nodes, target, est: pl.teleports * IT_HOP_S * IT_PACE.ratio, skipChecked: true, itChecked: true, fallback: { kind: "walk", nodes: head, skipChecked: true, itChecked: true } };
    return { segs: rest.length ? [it, { kind: "walk", nodes: rest, skipChecked: true, itChecked: true }] : [it], d: d3(p, n), teleports: pl.teleports, walkS: pl.walkS, rest: rest.length };
  }

  // true while the cast waits for polinex's native planner to come free (nothing new starts meanwhile)
  function holdCast(sg) {
    const now = Date.now();
    const sl = typeof pathq.slow === "function" ? pathq.slow() : null;
    if (typeof pathq.probeAt === "function") pathq.probeAt(sl ? sg.support || sg.target || null : null);
    const what = pathq.busy() || (sl ? `the native planner (slow ${((now - sl.since) / 1000).toFixed(1)}s: ${sl.why})` : null);
    if (what && !sg.holdAt) sg.holdAt = now;
    if (what && now - sg.holdAt < (sl ? CAST_SLOW_MAX_MS : CAST_HOLD_MAX_MS)) {
      sg.holdWhat = what;
      pathq.hold(CAST_HOLD_TICK_MS);
      return true;
    }
    if (sg.holdAt && !sg.holdLogged) {
      sg.holdLogged = true;
      const ms = now - sg.holdAt;
      t.acct.holds = (t.acct.holds || 0) + 1;
      t.acct.holdMs = (t.acct.holdMs || 0) + ms;
      log("ROUTE", `cast ${what ? `went ahead after ${ms}ms, the planner still busy with ${what}` : `waited ${ms}ms for the planner to finish ${sg.holdWhat}`}`);
    }
    return false;
  }

  // a cast call that held the game thread: the landing timeout counts from when it came back
  function slowCall(sg, name, t0) {
    const ms = Date.now() - t0;
    if (ms < SLOW_CALL_MS) return;
    if (sg.startedAt) sg.startedAt += ms;
    t.acct.frozen = (t.acct.frozen || 0) + ms;
    const sl = typeof pathq.slow === "function" ? pathq.slow() : null;
    log("WARN", `${name} held the game thread ${ms}ms (planner: ${pathq.busy() || (sl ? `slow since ${((Date.now() - sl.since) / 1000).toFixed(1)}s ago, ${sl.why}` : "nothing of ours")})`);
    if (ms >= NATIVE_FREEZE_MS && typeof pathq.markSlow === "function") {
      pathq.markSlow(`${name} held the game thread ${ms}ms`);
      pathq.hold(CAST_HOLD_TICK_MS);
    }
  }

  const topOf = (b) => ({ x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 });
  const blockKey = (b) => `${b.x},${b.y},${b.z}`;

