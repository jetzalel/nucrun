  function warpSeg(sg, p) {
    if (walkOnly()) return fail("walk only here, the route's warps are dropped");
    if (sg.stepTo) {
      const off = flat(p, sg.stepTo), since = Date.now() - sg.stepAt;
      if (!t.castEdging && off > CAST_SPOT_REACHED && since < CAST_STEP_MS && !(since > 250 && nav.finished())) return "moving";
      if (!t.castEdging) {
        nav.stop();
        player.resetWASD();
        t.castEdging = true;
      }
      const level = Math.abs(p.y - sg.stepTo.y) <= CREEP_DY;
      const edging = off <= CAST_SPOT_REACHED && level && since < CAST_STEP_MS + CAST_EDGE_MS && player.onGround();
      if (edging && off > CAST_SPOT_EXACT) {
        player.setKeysTo(sg.stepTo.x, sg.stepTo.y, sg.stepTo.z, true);
        return "moving";
      }
      if (edging && Math.hypot(player.motionX(), player.motionZ()) > CAST_SPOT_STILL) {
        player.resetWASD();
        player.setKey("sneak", true);
        return "moving";
      }
      player.resetWASD();
      player.setKey("sneak", false);
      log("ROUTE", `${off <= CAST_SPOT_EXACT && level ? "at" : "stopped"} ${off.toFixed(2)} from where the warp was planned from, casting again`);
      sg.stepTo = null;
      t.castEdging = false;
    }
    if (!sg.startedAt) {
      // zones may have changed since the route was checked
      const bad = zones.vet([sg.node], t.zones, p);
      if (bad) return fail(bad.why);
      sg.support = supportOf(sg.node);
      // 11-11 divan: a kept route's landing read void_air; two casts and a step back lost ~7s before a fresh plan
      const onto = world.blockAt(sg.support.x, sg.support.y, sg.support.z);
      // void_air is a chunk not loaded yet (11-14: every divan start right after /warp nucleus dropped its kept way out
      // 40 off for this); only real air is a landing gone
      if (!sg.tries && /(^|:)void_air$/.test(String(onto))) {
        if (!sg.voidAt) sg.voidAt = Date.now();
        if (Date.now() - sg.voidAt < LANDING_LOAD_MS) return "moving";
      }
      if (!sg.tries && /(^|:)(void_|cave_)?air$/.test(String(onto))) {
        const gone = `the warp's landing ${fmt(sg.support)} is ${onto} now${sg.voidAt ? ` after ${((Date.now() - sg.voidAt) / 1000).toFixed(1)}s` : ""}`;
        const alt = /void_air/.test(String(onto)) ? null : landingNear(sg.support);
        if (!alt) return fail(gone);
        const old = sg.support;
        const mn = t.route.mem && t.route.mem.nodes.find((n) => n.type === "ETHERWARP" && d3(supportOf(n), old) < 0.5);
        sg.node = { ...sg.node, x: alt.x + 0.5, y: alt.y + 1, z: alt.z + 0.5, block: alt };
        sg.support = alt;
        if (mn) Object.assign(mn, { x: alt.x + 0.5, y: alt.y + 1, z: alt.z + 0.5, block: alt });
        log("ROUTE", `${gone}: landing on ${fmt(alt)} ${world.blockAt(alt.x, alt.y, alt.z)} beside it instead${mn ? ", the kept route moved onto it" : ""}`);
      }
      if (sg.voidAt) log("ROUTE", `the warp's landing ${fmt(sg.support)} loaded after ${((Date.now() - sg.voidAt) / 1000).toFixed(1)}s: ${onto}`);
      nav.stop();
      rotation.generalStopRotation();
      rotation.pathFindStopRotation();
      player.resetWASD();
      const left = manaLeft();
      if (left < manaCost()) {
        if (!sg.manaWaitAt) {
          sg.manaWaitAt = Date.now();
          log("ROUTE", `waiting for mana before warping onto ${fmt(sg.support)}: ~${Math.max(0, left).toFixed(0)} left, a warp takes ~${manaCost()}`);
        }
        t.manaWait = true;
        lookForManaWalk(p);
        if (Date.now() - sg.manaWaitAt > MANA_WAIT_MAX_MS) return fail(`still short of mana after ${MANA_WAIT_MAX_MS / 1000}s`);
        return "moving";
      }
      if (sg.manaWaitAt) log("ROUTE", `mana back after ${((Date.now() - sg.manaWaitAt) / 1000).toFixed(1)}s`);
      sg.manaWaitAt = 0;
      t.manaWait = false;
      if (holdCast(sg)) return "moving";
      sg.startedAt = Date.now();
      sg.castFrom = p;
      sg.tries = (sg.tries || 0) + 1;
      castWatchAt = lastCastAt = Date.now();
      log("ROUTE", `warp onto ${fmt(sg.support)} ${world.blockAt(sg.support.x, sg.support.y, sg.support.z)}, ${d3(p, sg.node).toFixed(1)} away${sg.tries > 1 ? ` (try ${sg.tries})` : ""}, ${manaNote()}`);
    }
    if (noWarpAt >= sg.startedAt) {
      etherwarp.stop();
      const noCast = zones.learnRefusal(p, sg.support);
      refreshZones(true);
      log("WARN", `server says "You cannot use this item here!" at ${fmt(p)}: ${noCast ? "no casting near here (refused here before), nor" : "no"} landing near ${fmt(sg.support)}, for this lobby`);
      return fail("teleport refused");
    }
    let landed = false;
    // blatant: the setback already put us on the landing this tick, so it's landed now and not on the next call
    const sentAt = sg.startedAt ? USES_SENT.find((u) => u >= sg.startedAt) || 0 : 0;
    if (blatant() && sentAt && d3(p, topOf(sg.support)) <= LAND_TICK_R) landed = true;
    else try {
      // a climb ahead of the walk before it only keeps instant transmission off; our own cast goes through
      if (!castBlocked(p)) dropUses = false;
      // nothing of ours starts while a cast is out on a slow native side: after a 2s etherwarpTo, the next tick's waited
      // 3s behind a chain query (11-19)
      if (typeof pathq.slow === "function" && pathq.slow()) pathq.hold(CAST_HOLD_TICK_MS);
      // blatant: polinex's blatant cast (the Etherwarp Engine's Rotate or 1 Tick mode), sneak held between warps
      if (blatant()) {
        player.setKey("sneak", true);
        t.sneakHeld = true;
      }
      const t0 = Date.now();
      landed = blatant() ? etherwarp.etherwarpTo(sg.support.x, sg.support.y, sg.support.z, { blatant: true }) : etherwarp.etherwarpTo(sg.support.x, sg.support.y, sg.support.z);
      slowCall(sg, "etherwarpTo", t0);
    } catch (e) {
      etherwarp.stop();
      return fail(`etherwarpTo threw (${e})`);
    }
    if (landed) {
      etherwarp.stop();
      t.executed.push(sg.node);
      t.warps++;
      noteWarp(sg);
      noteExit(sg);
      const sent = sentAt || USES_SENT.find((u) => u >= sg.startedAt) || 0;
      if (blatant() && sent) {
        const a = t.acct;
        a.sends = (a.sends || 0) + 1;
        a.sendMs = (a.sendMs || 0) + (sent - sg.startedAt);
        a.landMs = (a.landMs || 0) + (Date.now() - sent);
        t.landedTick = true;
      }
      return advance();
    }
    // teleported to right next to the block (the ray hit a neighbouring face): as good as landed
    const top = { x: sg.support.x + 0.5, y: sg.support.y + 1, z: sg.support.z + 0.5 };
    const near = d3(p, top);
    if (near <= NEAR_LANDING && d3(p, sg.castFrom) > 2 && near < d3(sg.castFrom, top) - 1.5 && player.onGround()) {
      etherwarp.stop();
      log("ROUTE", `landed ${near.toFixed(1)} from ${fmt(sg.support)} at ${fmt(p)}, carrying on from there`);
      t.executed.push({ x: p.x, y: p.y, z: p.z, block: { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) }, type: "ETHERWARP" });
      t.warps++;
      noteWarp(sg);
      noteExit(sg);
      return advance();
    }
    if (etherwarp.failed()) {
      etherwarp.stop();
      if (sg.node && sg.node.fromWalk) {
        WALK_KEPT.add(`${serverId()}|${blockKey(sg.node.block)}`);
        log("PLAN", `the warp onto ${fmt(sg.node.block)} was a walk before: it's walked again this lobby`);
      } else banLanding(sg.support, p);
      return fail(`etherwarp couldn't land on ${fmt(sg.node && sg.node.fromWalk ? sg.node.block : sg.support)}`);
    }
    if (Date.now() - sg.startedAt > WARP_TIMEOUT_MS) {
      etherwarp.stop();
      const starved = notEnoughAt >= sg.startedAt || manaLeft() < manaCost();
      // out of mana isn't the route's fault: wait it out and cast again, however many times
      sg.casts = (sg.casts || 0) + 1;
      if ((starved && sg.casts < WARP_TRIES + 3) || sg.tries < WARP_TRIES) {
        sg.startedAt = 0;
        if (starved) sg.tries--;
        // the aim from where we stand is blocked, not from where the planner stood: step there first (11-03 19:06,
        // 19:11: goblin's walk stopped 2.6 short against a wall and both casts onto (388, 92, 715) went nowhere)
        const at = sg.castAt, off = at ? d3(p, at) : 0;
        if (!starved && off > CAST_SPOT_EXACT && off <= Math.max(CAST_SPOT_MAX, (sg.node.castBack || 0) + 1)) {
          sg.stepTo = { x: at.x, y: at.y, z: at.z };
          sg.stepAt = Date.now();
          t.castEdging = false;
          const started = off > CAST_SPOT_REACHED ? nav.walkTo(sg.stepTo, { arrivalRange: 0.5 }) : true;
          log("ROUTE", `no landing on ${fmt(sg.support)} after ${WARP_TIMEOUT_MS / 1000}s (no reason seen), cast from ${off.toFixed(2)} off where it was planned from: stepping to ${fmt(at)} first (started=${started})`);
          noteLandingMiss(sg.support);
          return "moving";
        }
        // cast from where it was planned and still nowhere: a second cast there landed nowhere too (11-20 m40AR goblin,
        // the slab at (535, 129, 740), 4s), so the route plans on
        if (!starved) {
          noteLandingMiss(sg.support);
          return fail(`no landing on ${fmt(sg.support)} after a cast of ${WARP_TIMEOUT_MS / 1000}s from where it was planned (no reason seen)`);
        }
        log("ROUTE", `no landing on ${fmt(sg.support)} after ${WARP_TIMEOUT_MS / 1000}s (out of mana, ~${Math.max(0, manaLeft()).toFixed(0)} left), casting again`);
        return "moving";
      }
      if (!starved) noteLandingMiss(sg.support);
      return fail(`no landing on ${fmt(sg.support)} after ${sg.tries} casts of ${WARP_TIMEOUT_MS / 1000}s`);
    }
    return "moving";
  }

  function bareSeg(sg, p) {
    if (!sg.startedAt) {
      sg.startedAt = Date.now();
      sg.started = nav.walkTo(sg.target, { arrivalRange: 2 });
      t.blatantLast = null;
      sg.moved = { p, at: Date.now() };
      log("ROUTE", `nav.walkTo ${fmt(sg.target)} (nothing loaded ahead to plan onto) started=${sg.started}`);
      if (!sg.started) return fail("nav.walkTo wouldn't start");
      return "moving";
    }
    noteBlatantMove();
    const settled = Date.now() - sg.startedAt > SEG_SETTLE_MS;
    if (settled && nav.failed()) return fail("nav failed toward the bare point");
    if (settled && nav.finished()) return advance();
    if (d3(p, sg.moved.p) > STUCK_RADIUS) sg.moved = { p, at: Date.now() };
    else if (Date.now() - sg.moved.at > SEG_STUCK_MS) return stuckFail(sg, p);
    // once something ahead is loaded, a real route beats walking blind
    if (Date.now() - sg.startedAt > 2000 && !t.planner && Date.now() - t.bareAheadAt > 3000) {
      t.bareAheadAt = Date.now();
      startPlanner("ahead");
    }
    return "moving";
  }

  // the rest of the trip as one IT chain, asked from where the piece under way ends
  function prefetchChain() {
    const r = t.route, k = t.seg + 1;
    if (t.chainAhead || (t.chainAsks || 0) >= CHAIN_AHEAD_ASKS || r.chain || !r.final || k >= r.segs.length) return;
    const hops = r.segs.slice(k).filter((x) => x.kind === "warp" || x.kind === "it").length;
    if (hops < CHAIN_AHEAD_SEGS || r.segs.slice(k).some((x) => x.chain)) return;
    if (pieceSecs(r.segs[t.seg], player.pos()) < CHAIN_AHEAD_MIN_S) return;
    const e = segEnd(r.segs[t.seg]), goal = opts.walk;
    if (!e) return;
    const d = d3(e, goal);
    if (d <= IT_SHORT || d > IT_CHAIN_RANGE || castBlocked(e) || castBlocked(goal) || denNear(goal) || zones.blocking(t.zones, goal, "noLand") || chainSkipAt(e, goal)) return;
    t.chainAsks = (t.chainAsks || 0) + 1;
    const ca = (t.chainAhead = { k, from: { x: e.x, y: e.y, z: e.z }, done: false, at: Date.now() });
    pathq.submit({ owner, kind: "chainahead", log, maxMs: CHAIN_AHEAD_MS, priority: 1, start: () => transmission.findPathAsync(supportAt(e), supportAt(goal), { budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q) => {
      const steps = status === "found" && q ? Array.from(q.result() || []) : null;
      ca.done = true;
      if (!steps || !steps.length) {
        // a timeout or the planner busy says nothing about the route: asked again next trip
        if (status === "found" || status === "no_path" || status === "timeout") chainSkip(ca.from, goal, status);
        ca.why = status;
        return;
      }
      const nodes = steps.map(itNode);
      const bad = zones.vet(nodes, t.zones, ca.from, false);
      if (bad) {
        chainSkip(ca.from, goal, bad.why);
        ca.why = bad.why;
        return;
      }
      ca.nodes = nodes;
      ca.its = nodes.filter((n) => n.type === "IT").length;
      ca.est = chainEst(ca.from, nodes);
    } });
  }

  // at the start of the piece a chain was asked for: the chain replaces the rest of the route when it's quicker
  function takeChainAhead(p) {
    const ca = t.chainAhead;
    t.chainAhead = null;
    if (!ca.done || !ca.nodes) {
      if (!ca.done) log("ROUTE", `IT chain from ${fmt(ca.from)} not back in time, carrying on`);
      return false;
    }
    if (d3(p, ca.from) > CHAIN_AHEAD_NEAR) return false;
    const r = t.route, i0 = r.nodes.reduce((b, n, i) => (d3(n, p) < d3(r.nodes[b], p) ? i : b), 0);
    const rest = r.nodes.slice(i0 + 1);
    const restS = estimate([p, ...rest]) + rest.filter((n) => n.type === "ETHERWARP").length * warpPenalty();
    if (ca.est >= restS) {
      chainSkip(ca.from, opts.walk, "lost to the route in hand");
      log("ROUTE", `IT chain from ${fmt(ca.from)}: ${ca.its} teleport(s) ~${ca.est.toFixed(1)}s, the rest of the route ~${restS.toFixed(1)}s is quicker`);
      return false;
    }
    const goal = supportAt(opts.walk);
    r.segs.splice(t.seg, r.segs.length - t.seg, { kind: "it", nodes: ca.nodes, target: goal, est: ca.est, chain: true, chainFrom: ca.from, skipChecked: true, itChecked: true, fallback: null });
    log("ROUTE", `IT chain from ${fmt(ca.from)}: ${ca.its} teleport(s) ~${ca.est.toFixed(1)}s taken over the rest of the route ~${restS.toFixed(1)}s`);
    return true;
  }

