  function tripBucket() {
    if (t.mode === "wait") return "backoff";
    if (t.mode === "native") return "native";
    if (t.mode === "nudge") return "nudge";
    const sg = t.mode === "run" && t.route ? t.route.segs[t.seg] : null;
    if (!sg) return "plan";
    if (sg.kind === "warp") return t.manaWait ? "mana" : "warp";
    if (sg.kind === "bare") return "bare";
    if (sg.kind === "it") return "it";
    return t.route.manaWalk ? "manawalk" : "walk";
  }

  function account() {
    const a = t.acct, now = Date.now(), p = player.pos(), ms = now - a.at;
    let bucket = tripBucket();
    if (ms > TRIP_GAP_MS) bucket = "gap";
    else if ((bucket === "walk" || bucket === "manawalk") && a.pos && Math.hypot(p.x - a.pos.x, p.z - a.pos.z) < STILL_PER_TICK) bucket += "-still";
    a.ms[bucket] = (a.ms[bucket] || 0) + ms;
    a.at = now;
    a.pos = p;
  }

  function noteWarp(sg) {
    const a = t.acct, ms = Date.now() - sg.startedAt;
    a.warps++;
    a.warpMs += ms;
    a.warpMax = Math.max(a.warpMax, ms);
  }

  // native queries started since q0 (every owner's: goblin's den route runs beside the trip), by kind
  function queryNote(q0) {
    const q = pathq.stats();
    if (!q0) return `${q.started} native queries`;
    const kinds = Object.entries(q.kinds).map(([k, n]) => [k, n - (q0.kinds[k] || 0)]).filter(([, n]) => n > 0).sort((x, y) => y[1] - x[1]);
    const cut = q.cancelled - q0.cancelled, late = q.timeouts - q0.timeouts;
    return `${q.started - q0.started} native queries${kinds.length ? ` (${kinds.map(([k, n]) => `${k} ${n}`).join(", ")})` : ""}${cut ? `, ${cut} cancelled running` : ""}${late ? `, ${late} timed out` : ""}`;
  }

  function tripLine(result) {
    if (!t || t.acct.logged) return;
    account();
    const a = t.acct;
    a.logged = true;
    const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
    const parts = Object.entries(a.ms).filter(([, ms]) => ms >= 50).sort((x, y) => y[1] - x[1]).map(([k, ms]) => `${k} ${secs(ms)}`);
    const warps = a.warps ? `; ${a.warps} warp(s) avg ${(a.warpMs / a.warps / 1000).toFixed(2)}s, longest ${(a.warpMax / 1000).toFixed(2)}s` : "";
    log("TRIP", `${result} after ${secs(Date.now() - t.startedAt)}, ${a.fromD.toFixed(0)} -> ${opts.distance().toFixed(0)} out: ${parts.join(", ") || "no time"}${warps}; ${a.routes} route(s), ${a.noRoute} no-route round(s)${a.skips ? `, ${a.skips} skip-ahead(s)` : ""}${a.pins ? `, ${a.pins} corner step(s)` : ""}${a.sameTick ? `, ${a.sameTick} IT hand-off(s) in the landing tick` : ""}${a.frozen ? `; game thread held ${secs(a.frozen)} in casts` : ""}${a.holds ? `; ${a.holds} cast(s) waited ${secs(a.holdMs)} for the planner` : ""}${a.chains ? `; ${a.chainWarps} warp(s) in ${a.chains} 1t chain(s), ${a.chainUses} use(s) sent, widest gap ${a.chainGapMax}ms` : ""}${a.sends ? `; ${a.sends} single blatant cast(s) sent avg ${Math.round(a.sendMs / a.sends)}ms after the call, landed ${Math.round(a.landMs / a.sends)}ms after sending` : ""}; ${queryNote(a.q0)}`);
    TRIPS.trips++;
    for (const [k, ms] of Object.entries(a.ms)) TRIPS.ms[k] = (TRIPS.ms[k] || 0) + ms;
    TRIPS.warps += a.warps;
    TRIPS.warpMs += a.warpMs;
    TRIPS.routes += a.routes;
    TRIPS.noRoute += a.noRoute;
  }

  function runTick() {
    const sg = t.route.segs[t.seg];
    const p = player.pos();
    // a fresh look running long gives up while it moves, not only when it next plans (17:24 goblin: a 35-block walk
    // started 0.1s short of the cutoff, and the look ran 22.7s against the kept route's 9.3s)
    if (t.exploring && Date.now() - (t.exploreCheckAt || 0) > EXPLORE_CHECK_MS) {
      t.exploreCheckAt = Date.now();
      const lost = exploreLost();
      if (lost) {
        // off for the rest of the trip: still on, every route planned after it was dropped too, 0.5s apart for 5s
        // (11-19 15:26, 16:14 goblin)
        t.exploring = false;
        t.exploreBack = true;
        return fail(`the fresh look ${lost}, behind the kept route`);
      }
    }
    if (checkManaBack(sg, p)) return "moving";
    if (!sg.startedAt && !sg.skipChecked) {
      sg.skipChecked = true;
      if (skipAhead(p)) return "moving";
    }
    // matched by where we stand, not the index: a near-miss hop's walk dropped on a failure shifts the pieces after it
    if (!sg.startedAt && t.chainAhead && t.seg >= t.chainAhead.k && takeChainAhead(p)) return "moving";
    if (sg.kind === "warp" && !sg.itChecked) {
      let it = itInstead(sg, p);
      // a route's first warp had nothing before it to ask during: its IT plan gets a short wait (~140ms typical)
      if (it && it.wait) {
        if (!sg.itPlan) prefetchIt(t.seg);
        if (sg.itPlan && !sg.itPlan.done && Date.now() - sg.itPlan.at < IT_PLAN_WAIT_MS) return "moving";
        it = itInstead(sg, p);
      }
      sg.itChecked = true;
      if (it && it.kind) {
        t.route.segs.splice(t.seg, 1, it, ...(it.walkOn ? [it.walkOn] : []));
        log("ROUTE", `instant transmission instead of the warp onto ${fmt(it.target)}: ${d3(p, sg.node).toFixed(0)} out, ${it.how}, the warp kept in case it gives up`);
        return "moving";
      }
      if (it) log("ROUTE", `staying a warp, ${fmt(supportOf(sg.node))}: ${it.why}`);
    }
    if (sg.kind === "walk" && !sg.itChecked && !sg.startedAt && itAt(p)) {
      if (!sg.itPlan) prefetchWalkIt(t.seg, t.seg === 0 ? p : null);
      if (sg.itPlan && !sg.itPlan.done && Date.now() - sg.itPlan.at < IT_PLAN_WAIT_MS) return "moving";
      sg.itChecked = true;
      const w = walkIt(sg, p);
      if (w && w.segs) {
        t.route.segs.splice(t.seg, 1, ...w.segs);
        log("ROUTE", `instant transmission instead of walking ${w.d.toFixed(0)} (~${w.walkS.toFixed(1)}s walk): ${w.teleports} teleport(s) onto ${fmt(w.segs[0].target)}${w.rest ? `, then ${w.rest} node(s) walked into place` : ""}, the walk kept in case it gives up`);
        return "moving";
      }
      if (w) log("ROUTE", `staying a walk to ${fmt(sg.nodes[sg.nodes.length - 1])}: ${w.why}`);
    }
    if (itAt(p)) {
      prefetchIt(t.seg + 1);
      prefetchWalkIt(t.seg + 1);
      prefetchChain();
    }
    if (sg.kind === "walk" && shortcutNext(p)) return "moving";
    if (sg.kind === "warp") warpTickAt = Date.now();
    if (notEnoughAt > notEnoughLogged) {
      notEnoughLogged = notEnoughAt;
      log("ROUTE", `action bar said NOT ENOUGH MANA ${Date.now() - notEnoughAt}ms ago while the reading was ${manaNote()}, last cast ${lastCastAt ? `${Date.now() - lastCastAt}ms` : "never"} ago`);
    }
    if (uncrouchedUses) {
      log("ROUTE", `dropped ${uncrouchedUses} uncrouched item use(s) while casting a warp: they'd have cast instant transmission`);
      uncrouchedUses = 0;
    }
    if (t.chain) return chainSeg(p);
    if (sg.kind === "warp" && !sg.startedAt && !sg.stepTo && slabOff(sg, p)) return "moving";
    if (sg.kind === "warp" && !sg.startedAt && !sg.stepTo && blatant()) {
      const ch = startChain(p);
      if (ch === "hold") return "moving";
      if (ch) return chainSeg(p);
    }
    const res = sg.kind === "walk" ? walkSeg(sg, p) : sg.kind === "warp" ? warpSeg(sg, p) : sg.kind === "it" ? itSeg(sg, p) : bareSeg(sg, p);
    // blatant: a warp landed in this tick and the next piece is a warp: it goes out in this tick too, not the next
    if (t.landedTick) {
      t.landedTick = false;
      const nx = res === "moving" && t.mode === "run" && t.route && t.route.segs[t.seg];
      if (nx && nx.kind === "warp" && !nx.startedAt && !t.again) {
        t.again = true;
        try {
          return runTick();
        } finally {
          t.again = false;
        }
      }
    }
    if (res !== "moving" || t.mode !== "run" || t.planner) return res;
    const r = t.route;
    // a leg part way: plan the one after it from where it ends, once that's close enough for what's beyond it to be
    // loaded (polinex can't plan into unloaded chunks), or on its last warp
    const end = r.nodes[r.nodes.length - 1];
    const toEnd = d3(player.pos(), end);
    const lastWarp = sg.kind === "warp" && t.seg === r.segs.length - 1;
    // a second try closer in: more of what's past the end has loaded by then
    const due = t.nextTries === 0 ? toEnd <= NEXT_TRIGGER || lastWarp : t.nextTries === 1 && toEnd <= NEXT_RETRY;
    if (!r.final && r.kind !== "bare" && !t.next && due) {
      t.nextTries++;
      startPlanner("next", { x: end.x, y: end.y, z: end.z });
    } else if (sg.kind === "walk" && !r.manaWalk && !walkOnly() && !r.cutNote && (blatant() || Date.now() - lastCastAt > SHORTCUT_AFTER_CAST_MS) && Date.now() - (t.shortcutAt || 0) > (blatant() ? BLATANT_SHORTCUT_EVERY_MS : SHORTCUT_EVERY_MS) && (t.shortcutAt = Date.now()) && shortcutCandidate(sg, player.pos())) {
      startPlanner("shortcut");
    } else if (r.kind !== "replay" && r.kind !== "it" && !r.manaWalk && r.segs.slice(t.seg).every((x) => x.kind !== "warp") && !walkOnly() && Date.now() - t.betterAt > BETTER_EVERY_MS) {
      t.betterAt = Date.now();
      startPlanner("better");
    }
    return res;
  }

  function nativeAllowed() {
    if (walkOnly()) return false;
    const l = opts.landing(), p = player.pos();
    if (unloaded(l) || (!blatant() && d3(l, p) > PLANNER_RANGE)) return false;
    // polinex's follower only gets dropped once within the margin, and one blatant warp reaches past 40: around the
    // den and the temple it's kept a warp's reach off (small learned spots keep the old margin)
    const reach = Math.max(NATIVE_CLEAR, (typeof etherwarp.range === "function" && etherwarp.range()) || 61);
    const clear = (zn) => (blatant() && !zn.snag && !zn.noVia && zn.kind !== "cyl" ? reach : blatant() && /queen/i.test(zn.name) ? reach : NATIVE_CLEAR);
    return !t.zones.some((zn) => zones.distance(zn, p) < clear(zn) || zones.distance(zn, opts.walk) < clear(zn));
  }

  const hasBlatantTo = () => typeof etherwarp.blatantTo === "function";
  // blatant: sneak pressed every tick while warping (polinex's follower, or our warp pieces and the warp right after a
  // landing), so the casts in a row never let it go in between (user 11-21: it tapped sneak on every warp); let go on
  // the first walk and at the trip's end
  function holdSneak() {
    const segs = t.route && t.route.segs, sg = segs && segs[t.seg], nx = segs && segs[t.seg + 1];
    const warping = blatant() && ((t.mode === "native" && t.nativeBlatant) || (t.mode === "run" && sg && (sg.kind === "warp" || (nx && nx.kind === "warp" && !sg.startedAt))));
    // planning the next leg between two warps keeps it held too: only a walk under way lets go
    const walking = !blatant() || t.mode === "creep" || t.mode === "nudge" || (t.mode === "run" && sg && sg.kind !== "warp" && !!sg.startedAt);
    if (warping || (t.sneakHeld && !walking)) {
      player.setKey("sneak", true);
      t.sneakHeld = true;
    } else if (t.sneakHeld) {
      player.setKey("sneak", false);
      t.sneakHeld = false;
    }
  }
  const castInFlight = () => {
    const sg = t.route && t.route.segs[t.seg];
    return !!(sg && sg.kind !== "walk" && sg.startedAt);
  };

  // a trip polinex moves us on (blatantTo, pathfindTo, nav.walkTo with nothing loaded ahead) as executed nodes, so it's
  // kept for the lobby like our own routes: a jump of more than BLATANT_JUMP in a tick is a warp landing, walking is
  // recorded every BLATANT_WALK_STEP blocks (user 11-22: memorize routes in every case, blatant or not)
  const BLATANT_JUMP = 3, BLATANT_WALK_STEP = 4;
  // a fall is fast too: one that drops more than a tick's jump straight down is no warp landing (11-22 a user's
  // precursor: 8 warps kept for 4 casts, the replay walked off a treetop 5 of 8 trips)
  const BLATANT_FALL_FLAT = 1.5;
  // dropped this far in one go on polinex's trip: the edge it went off counts like one of our walks falling there
  const BLATANT_FALL_LEARN = 8;
  function noteBlatantMove() {
    const p = player.pos(), last = t.blatantLast || p;
    t.blatantLast = p;
    const node = (type) => ({ x: p.x, y: p.y, z: p.z, block: { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) }, type });
    const falling = flat(p, last) <= BLATANT_FALL_FLAT && p.y < last.y;
    if (d3(p, last) > BLATANT_JUMP && !falling) {
      // a warp down onto lower ground is no fall: the drop counts from its landing (11-22 20:44 a user: "fell 11")
      t.blatantGround = null;
      // a landing as kept: the floor it stood on, nothing when it isn't floor (mid-air reads came back as air landings)
      const n = keptItNode(p, node("ETHERWARP"));
      if (n) {
        t.executed.push({ ...n, type: "ETHERWARP" });
        t.warps++;
      }
      return;
    }
    if (player.onGround()) {
      const g = t.blatantGround;
      if (g && g.y - p.y >= BLATANT_FALL_LEARN) {
        const k = zones.learnSnag(g, "fell off at");
        log("TRAVEL", `fell ${(g.y - p.y).toFixed(0)} on ${t.nativeBlatant ? "etherwarp.blatantTo" : "polinex"}'s trip from ${fmt(g)}${k.on ? ": kept out of from now on" : " (1x this lobby)"}`);
        if (k.on) refreshZones(true);
      }
      t.blatantGround = { x: p.x, y: p.y, z: p.z };
      if (d3(p, t.executed[t.executed.length - 1]) >= BLATANT_WALK_STEP) t.executed.push(node("WALK"));
    }
  }


  function toNative(asBlatant) {
    release(asBlatant);
    t.mode = "native";
    t.blatantLast = null;
    t.blatantGround = null;
    t.nativeAt = Date.now();
    t.nativeFromD = opts.distance();
    t.nativeBlatant = !!asBlatant;
    if (asBlatant) log("TRAVEL", `blatant etherwarp: handing the trip to etherwarp.blatantTo ${opts.distance().toFixed(1)} out`);
    else log("TRAVEL", `no route of our own after ${t.rounds} rounds and no zone near, handing over to etherwarp.pathfindTo ${opts.distance().toFixed(1)} out`);
  }

  function nativeTick() {
    const l = opts.landing();
    if (walkOnly() || !nativeAllowed()) {
      log("TRAVEL", "leaving etherwarp.pathfindTo: walk only or a zone is near");
      release();
      t.mode = "plan";
      return "moving";
    }
    if (noWarpAt > t.nativeAt) {
      const noCast = zones.learnRefusal(player.pos(), l);
      refreshZones(true);
      release();
      t.mode = "plan";
      log("WARN", `server says "You cannot use this item here!" at ${fmt(player.pos())} during etherwarp.pathfindTo${noCast ? ": no casting near here (refused here before)" : ""}`);
      return "moving";
    }
    const how = t.nativeBlatant ? "etherwarp.blatantTo" : "etherwarp.pathfindTo";
    // 11-20 06:44 divan: it took us from 57 out back to 103 out (aimed at a far landing), and the trip never recovered
    if (opts.distance() > t.nativeFromD + NATIVE_BACK_MAX) {
      etherwarp.stop();
      release();
      t.nativeFails++;
      log("WARN", `${how} took us ${(opts.distance() - t.nativeFromD).toFixed(0)} further out (${opts.distance().toFixed(1)}, from ${t.nativeFromD.toFixed(1)}): stopped, planning again here`);
      if (t.nativeBlatant) {
        t.blatantOff = true;
        t.nativeBlatant = false;
      }
      if (t.nativeFails >= NATIVE_TRIES) return "the etherwarp planner couldn't get there";
      t.mode = "plan";
      t.rounds = 0;
      return "moving";
    }
    if (t.nativeBlatant ? etherwarp.blatantTo(l.x, l.y, l.z, { budgetMs: BLATANT_BUDGET_MS }) : etherwarp.pathfindTo(l.x, l.y, l.z, { budgetMs: PLANNER_BUDGET_MS })) {
      release();
      log("TRAVEL", `${how} reports arrival at ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out after ${((Date.now() - t.nativeAt) / 1000).toFixed(2)}s`);
      noteBlatantMove();
      keepRoute(Date.now() - t.startedAt);
      return "arrived";
    }
    const failed = etherwarp.failed(), pathfindFailed = etherwarp.pathfindFailed();
    if (!failed && !pathfindFailed) return "moving";
    // read before stop(), which clears both flags
    etherwarp.stop();
    if (t.nativeBlatant) {
      // its follower gave up: our own blatant warp routes for the rest of this trip
      t.blatantOff = true;
      t.nativeBlatant = false;
      log("WARN", `etherwarp.blatantTo gave up at ${fmt(player.pos())} ${opts.distance().toFixed(1)} out (failed=${failed}, pathfindFailed=${pathfindFailed}): our own warp routes for the rest of the trip`);
      t.mode = "plan";
      t.rounds = 0;
      return "moving";
    }
    if (opts.nextLanding && opts.nextLanding()) {
      log("WARN", `etherwarp.pathfindTo gave up on that landing (failed=${failed}, pathfindFailed=${pathfindFailed}), trying ${fmt(opts.landing())}`);
      t.nativeFromD = Math.min(t.nativeFromD, opts.distance());
      return "moving";
    }
    t.nativeFails++;
    log("WARN", `etherwarp.pathfindTo gave up at ${fmt(player.pos())} ${opts.distance().toFixed(1)} out (failed=${failed}, pathfindFailed=${pathfindFailed}), fail #${t.nativeFails}`);
    if (t.nativeFails >= NATIVE_TRIES) return "the etherwarp planner couldn't get there";
    t.mode = "plan";
    t.rounds = 0;
    return "moving";
  }

  // walk-only switched on mid-trip (jungle: the temple entry line): a route with warps left is dropped
  function checkWalkOnly() {
    const on = walkOnly();
    if (on === t.walkOnly) return;
    t.walkOnly = on;
    if (on && !t.zoneEntry) {
      const cur = t.mode === "run" && t.route ? t.route.segs[t.seg] : null;
      t.zoneEntry = { at: cur && cur.kind === "walk" && cur.startedAt ? cur.startedAt : Date.now(), n: t.executed.length };
    }
    const zn = castBlocked(player.pos());
    log("TRAVEL", on ? `walk only from ${fmt(player.pos())}${zn ? ` (inside ${zn.name})` : ""}` : `etherwarp allowed again at ${fmt(player.pos())}`);
    if (!on) return;
    if (t.planner) {
      pathq.cancel(owner);
      t.planner = null;
    }
    if (t.mode === "native") {
      release();
      t.mode = "plan";
    }
    if (t.mode !== "run") return;
    const p = player.pos(), cur = t.route.segs[t.seg];
    // polinex's IT plan can end in a long walk (11-22 m82S: 7 teleports, then 70 blocks walked into the bomb zone):
    // with its teleports all behind us that walk carries on, only later pieces count
    const walkingOut = cur && cur.kind === "it" && cur.startedAt && !itTeleportsAhead(cur, p);
    if (walkingOut) log("TRAVEL", `the instant transmission's teleports are done, its walk carries on into ${zn ? zn.name : "the walk-only zone"}`);
    if (t.route.segs.slice(t.seg + (walkingOut ? 1 : 0)).some((x) => x.kind === "warp" || (x.kind === "it" && !itAt(p)))) {
      t.walkOnlyDrop = true;
      fail("walk only now");
    }
  }

  function itTeleportsAhead(sg, p) {
    const ns = sg.nodes || [];
    if (!ns.length) return true;
    const i0 = ns.reduce((b, n, i) => (d3(n, p) < d3(ns[b], p) ? i : b), 0);
    return ns.slice(i0 + 1).some((n) => n.type === "IT");
  }

  // the zones changed (scanner found the queen, a refusal, the sidebar): the route left is checked again
  function recheckRoute() {
    if (t.mode !== "run") return;
    const r = t.route;
    const left = [];
    for (let k = t.seg; k < r.segs.length; k++) {
      const sg = r.segs[k];
      if (sg.kind === "warp") left.push(sg.node);
      else if (sg.kind === "walk") left.push(...sg.nodes);
      else if (sg.kind === "it" && !r.blind) left.push(...r.nodes.slice(1));
      else if (sg.kind === "it") {
        const zn = blindBlocker(player.pos());
        if (zn) return fail(`the zones changed: the whole-trip instant transmission now passes within ${IT_BLIND_CLEAR} of ${zn.name}`);
      }
    }
    // a kept route got through its dead ends once, and vetKept let them pass: 11-18 goblin dropped one cut to its big
    // warps for that 3s in, then spent ~10s finding a way
    const bad = zones.vet(left, t.zones, player.pos(), !r.final && r.kind !== "replay");
    if (bad) fail(`the zones changed: ${bad.why}`);
  }

  function checkAvoided() {
    if (opts.allowQueenDen || t.leavingDen) return;
    const p = player.pos();
    // the queen's circle now stops 30 above and below her point: say so if that lets a route into her den
    if (!t.denSeen && /goblin queen'?s den/i.test(zones.sidebarArea())) {
      t.denSeen = true;
      log("WARN", `sidebar says ${zones.sidebarArea()} at ${fmt(p)} on the way to ${fmt(opts.walk)}`);
    }
    if (!zones.learnDen(p, opts.walk)) return;
    log("WARN", `in ${zones.sidebarArea()} at ${fmt(p)} on the way to ${fmt(opts.walk)}, keeping out of it from now on`);
    refreshZones(true);
    recheckRoute();
  }

  // a trip that arrived slowly on a kept route gets its start studied for later trips: the planners asked with a far
  // bigger budget while no trip runs (11-19 goblin: off /warp nucleus every 400ms query timed out in the native slow
  // spell, so the kept 300-block zigzag for 196 straight always won and was kept again). a route found that beats
  // the kept one is kept beside it; replayed and failed, it's forgotten like any kept route
  function studyLater(ms) {
    const from = t.executed[0], goal = { x: opts.walk.x, y: opts.walk.y, z: opts.walk.z };
    if (!from) return;
    // a trip that ends in a walk-only zone (the Jungle Temple's bomb zone) is studied up to where the zone began, the
    // walk inside kept as walked: whole-trip studies always cast into the zone (11-19: every jungle study refused)
    const w = t.zoneEntry && t.zoneEntry.n > 1 ? t.zoneEntry : null;
    const edge = w ? t.executed[w.n - 1] : null;
    const tail = w ? t.executed.slice(w.n) : null, tailMs = w ? Date.now() - w.at : 0;
    const to = edge ? { x: edge.x, y: edge.y, z: edge.z } : goal;
    const headMs = ms - tailMs;
    const straight = d3(from, to);
    if (straight < STUDY_MIN || headMs / 1000 <= straight / (t.studyBps || EXPLORE_BPS)) return;
    const lobby = serverId();
    const key = `${lobby}|${Math.round(from.x / 4)},${Math.round(from.y / 4)},${Math.round(from.z / 4)}|${Math.round(goal.x)},${Math.round(goal.y)},${Math.round(goal.z)}${edge ? "|edge" : ""}`;
    if (Date.now() - (STUDIED.get(key) || 0) < STUDY_AGAIN_MS) return;
    STUDIED.set(key, Date.now());
    const zonesNow = t.zones.slice(), start = { x: from.x, y: from.y, z: from.z };
    log("PLAN", `study queued: the kept way from ${fmt(start)} took ${(headMs / 1000).toFixed(1)}s for ${straight.toFixed(0)} straight${edge ? ` to where the walk-only zone began ${fmt(edge)}` : ""}, asking the planners again while no trip runs`);
    const rest = edge ? { nodes: tail, ms: tailMs } : null;
    for (const kind of ["it", "ether"]) {
      pathq.submit({ owner: "study", kind: `study ${kind}`, log, idleOnly: true, long: true, priority: 5, maxMs: STUDY_QUERY_MS,
        start: () => (kind === "it" ? transmission : etherwarp).findPathAsync(supportAt(start), supportAt(to), { budgetMs: STUDY_BUDGET_MS }),
        onDone: (status, q, qms) => studied(kind, status, status === "found" && q ? Array.from(q.result() || []) : null, qms, start, goal, zonesNow, rest) });
    }
  }

  // a study ends after its trip, when the module's own log may be shut: its lines go straight to the script log
  const studyLog = (kind, msg) => {
    try {
      script.log(`[STUDY] ${kind} ${msg}`);
    } catch (e) {}
  };

  function studied(kind, status, raw, qms, start, goal, zonesNow, rest) {
    const log = studyLog;
    if (!raw || !raw.length) return log("PLAN", `study (${kind === "it" ? "instant transmission" : "etherwarp"}) from ${fmt(start)}: ${status} after ${qms}ms`);
    const head = kind === "it" ? [{ x: start.x, y: start.y, z: start.z, block: supportAt(start), type: "WALK" }, ...raw.map(itNode)] : [{ x: start.x, y: start.y, z: start.z, block: supportAt(start), type: "WALK" }, ...raw];
    const nodes = rest ? head.concat(rest.nodes) : head;
    const route = makeRoute(nodes, { kind, purpose: "study", target: goal, final: true, label: "studied route" }, start);
    const bad = zones.vet(route.nodes, zonesNow, start, false);
    // the walk inside the zone is priced at what it took, not the planner's estimate
    const est = rest ? makeRoute(head, { kind, purpose: "study", target: goal, final: false, label: "studied route" }, start).est * STUDY_PESSIMISM + rest.ms / 1000 : route.est * STUDY_PESSIMISM;
    const keptCost = routemem.bestCost(goal, start, GOAL_SLACK);
    routemem.setWarpCost(warpPenalty());
    const mine = routemem.cost({ nodes: route.nodes, ms: est * 1000 }, 0, 0);
    const what = `study (${kind === "it" ? "instant transmission" : "etherwarp"}) from ${fmt(start)}: ${route.nodes.length} nodes, ${route.warps} warps, ${route.its} teleports, ~${est.toFixed(1)}s in ${qms}ms`;
    if (bad) return log("PLAN", `${what}, not kept: ${bad.why}`);
    if (keptCost !== null && mine * STUDY_BETTER >= keptCost) return log("PLAN", `${what}, not kept: ${mine.toFixed(1)}s against the kept way's ${keptCost.toFixed(1)}s`);
    // only a run's last teleport lands: the ones before it end mid-air, and a replay forgot the route for it
    // (11-24: 2 of 2 kept studies, "its landing at (506, 115, 528) isn't floor any more")
    const landings = route.nodes.filter((n, i, all) => n.type !== "IT" || !all[i + 1] || all[i + 1].type !== "IT");
    const kept = routemem.record(goal, landings, Math.round(est * 1000));
    log("PLAN", `${what}: ${kept ? `kept for later trips (${mine.toFixed(1)}s against ${keptCost === null ? "none kept" : `the kept way's ${keptCost.toFixed(1)}s`})` : `not kept: ${routemem.skipped()}`}`);
  }

  // walk nodes no walk joins (a climb, or far apart): the move between them was a jump the recording missed
  function jumpGaps(nodes) {
    let n = 0;
    for (let i = 1; i < nodes.length; i++) {
      const a = nodes[i - 1], b = nodes[i];
      if (b.type !== "WALK" || !jumped(a, b)) continue;
      nodes[i] = { ...b, block: b.block || floorUnder(b) || { x: Math.floor(b.x), y: Math.floor(b.y - 0.2), z: Math.floor(b.z) }, type: "ETHERWARP" };
      n++;
    }
    return n;
  }

  // a warp past etherwarp's reach can't be cast (19:09: a 126 block "warp" from a chain's arrival was replayed)
  function overlong(nodes, from) {
    const reach = ((typeof etherwarp.range === "function" && etherwarp.range()) || 61) + WARP_REACH_SLACK;
    for (let k = Math.max(1, (from || 0) + 1); k < nodes.length; k++) if (nodes[k].type === "ETHERWARP" && d3(nodes[k - 1], nodes[k]) > reach) return true;
    return false;
  }

  function keepRoute(ms, note) {
    if (t.kept) return;
    t.kept = true;
    const pocketed = learnPocket();
    noteWalked();
    // a replay that broke on the way says how long that route really takes (11-24 goblin: kept at 10.6s, replayed in
    // 16.3s and 13.0s, every other way was still weighed against 10.6s)
    if (t.replayed && !(t.stalledOn && t.stalledOn.has(t.replayed))) routemem.unstalled(t.replayed);
    if (t.replayed && routemem.slower(t.replayed, ms)) log("PLAN", `the kept route replayed this trip is timed at ${(t.replayed.ms / 1000).toFixed(1)}s from here on (this trip ${(ms / 1000).toFixed(1)}s)`);
    const used = t.usedNative ? "etherwarp.pathfindTo" : t.usedBare ? "nav.walkTo" : t.usedIt && t.itLost ? "an instant transmission that gave up part way" : "";
    if (used) {
      const old = t.lookedPast;
      if (old && ms < old.ms - KEPT_BEATEN_MS) {
        routemem.forget(old);
        return log("PLAN", `route not kept (part of it went by ${used}), but it beat the kept one ${(ms / 1000).toFixed(1)}s to ${(old.ms / 1000).toFixed(1)}s: that one is forgotten, later trips plan afresh`);
      }
      return log("PLAN", `route not kept: part of it went by ${used}`);
    }
    // a warp that lands on the goal ends the trip before its piece does: unrecorded, the replay walks the gap (goblin roof)
    // replayed, it breaks where this one did and is kept again, every trip (11-22 m82S jungle, 03:32-03:49)
    if (pocketed) return log("PLAN", "route not kept: it went by a dead end, the next trip plans past it");
    if (t.walkOnlyDrop) return log("PLAN", "route not kept: a route this trip was dropped on entering the walk-only zone, later trips plan afresh");
    const sg = t.route && t.route.segs[t.seg], p = player.pos();
    // a chain onto the goal arrives before its landing is seen: kept as 1 warp from the start, 126 out, it never landed
    // (19:01 bal -> goblin king, replayed 19:09 and dropped)
    const c = t.chain;
    if (c && c.route === t.route) {
      for (const i of c.idx) t.executed.push(t.route.segs[i].node);
      t.warps += c.n;
      t.chain = null;
    } else if (sg && sg.kind === "warp" && sg.startedAt && sg.support && d3(p, { x: sg.support.x + 0.5, y: sg.support.y + 1, z: sg.support.z + 0.5 }) <= NEAR_LANDING) {
      t.executed.push(sg.node);
      t.warps++;
    }
    // a jump that ended the trip on the goal (an IT, polinex's warp) goes in as a warp, not a walk up to it (11-22 a
    // user's den trip: a walk 43 out and 18 up kept, replayed into the hole under it twice)
    const tail = t.executed[t.executed.length - 1];
    const tailJump = tail && jumped(tail, p);
    t.executed.push(tailJump ? { ...p, block: floorUnder(p) || { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) }, type: "ETHERWARP" } : { ...p, type: "WALK" });
    if (tailJump) t.warps++;
    const gaps = jumpGaps(t.executed);
    if (gaps || tailJump) log("PLAN", `kept with ${gaps + (tailJump ? 1 : 0)} walk gap(s) no walk covers as warps`);
    const wo = warpsOnly(t.executed);
    if (wo.changed) {
      t.executed = wo.nodes;
      t.warps += wo.changed;
      log("PLAN", `blatant: ${wo.changed} walk(s) between warps kept as warps`);
    }
    if (overlong(t.executed)) return log("PLAN", "route not kept: a warp in it is past etherwarp's reach");
    const snag = t.zones.length ? zones.vet(t.executed.slice(1), t.zones.filter((zn) => zn.snag && !zn.stall), t.executed[0]) : null;
    if (snag) return log("PLAN", `route not kept: ${snag.why}`);
    routemem.setWarpCost(warpPenalty());
    // a seeded look is timed by its plan against the kept route's: its own trip ran slow for the planning in it
    if (t.seedLook && t.exploring && t.explored && t.seedLook.est > 0) {
      const est = estimate(t.executed), ratio = est / t.seedLook.est;
      if (ratio >= 1) return log("PLAN", `fresh look not kept: priced ~${est.toFixed(1)}s against the kept route's ~${t.seedLook.est.toFixed(1)}s (this trip ${(ms / 1000).toFixed(1)}s)`);
      const at = Math.round(t.explored.ms * ratio);
      log("PLAN", `fresh look priced ~${est.toFixed(1)}s against the kept route's ~${t.seedLook.est.toFixed(1)}s: kept at ${(at / 1000).toFixed(1)}s (this trip ${(ms / 1000).toFixed(1)}s), its replays time it from here`);
      ms = Math.min(ms, at);
    }
    if (routemem.record(opts.walk, t.executed, ms)) log("PLAN", `kept this route for the lobby${note || ""} (${t.executed.length} nodes, ${t.warps} warps)`);
    else log("PLAN", `route not kept: ${routemem.skipped()}`);
  }
