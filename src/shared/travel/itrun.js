  function itSeg(sg, p) {
    if (!sg.startedAt) {
      if (itStuckAt(p, sg.target)) {
        const why = `instant transmission onto ${fmt(sg.target)} never moved us from here, not asked again`;
        if (sg.fallback) return itSegFail(sg, why);
        const kept = t.route.mem;
        if (kept) t.stuckSkip.add(kept);
        return fail(why, !!kept);
      }
      if (holdCast(sg)) return "moving";
      sg.startedAt = Date.now();
      sg.itFrom = p;
      const g = sg.target;
      const t0 = Date.now();
      const ok = transmission.travelTo(g.x, g.y, g.z);
      slowCall(sg, "transmission.travelTo", t0);
      if (!ok) return itSegFail(sg, "instant transmission wouldn't start");
      log("ROUTE", `instant transmission onto (${g.x}, ${g.y}, ${g.z}) from ${fmt(p)}: ${sg.nodes ? sg.nodes.filter((m) => m.type === "IT").length : t.route.its} teleport(s), ~${(sg.est || t.route.est).toFixed(1)}s, ${manaNote()}`);
      return "moving";
    }
    if (d3(p, sg.itFrom) > 2) t.usedIt = true;
    if (transmission.failed()) return itSegFail(sg, "instant transmission gave up");
    // nothing of ours starts on the native side until the first teleport: polinex's own IT routing waits behind it
    // (11-19: 14 never-moved IT starts had our chainahead/next query running)
    if (!sg.teleported && sg.lastP && d3(p, sg.lastP) > IT_JUMP) sg.teleported = true;
    if (!sg.teleported) pathq.hold(CAST_HOLD_TICK_MS);
    const tickAt = Date.now(), held = !sg.teleported && pathq.busy() && (sg.busyMs || 0) < IT_BUSY_MAX_MS;
    if (held && sg.lastTickAt) {
      const dt = tickAt - sg.lastTickAt;
      sg.busyMs = (sg.busyMs || 0) + dt;
      sg.startedAt += dt;
      if (sg.bestAt) sg.bestAt += dt;
    }
    sg.lastTickAt = tickAt;
    sg.lastP = p;
    const feet = { x: sg.target.x + 0.5, y: sg.target.y + 1, z: sg.target.z + 0.5 }, off = flat(p, feet), low = feet.y - p.y;
    // judged on getting closer, not the planned teleport count: 11-18 16:36 divan's +7 hop teleported every ~0.25s
    // and was cut off at 2.4s still closing; 16:34 goblin's never teleported, walked off sideways, and took 2.4s to drop
    // closing in over the ground counts too: 11-18 21:24 bal's drop down the shaft rose 14 on its first hop (further
    // away in 3d while 16 nearer flat) and was cut off at 0.9s, then the warp onto the hidden landing took 2.5s
    const dNow = d3(p, feet), fNow = flat(p, feet), now = Date.now();
    if (sg.bestD === undefined || dNow < sg.bestD - IT_PROGRESS || fNow < sg.bestF - IT_PROGRESS) {
      sg.bestD = Math.min(dNow, sg.bestD === undefined ? Infinity : sg.bestD);
      sg.bestF = Math.min(fNow, sg.bestF === undefined ? Infinity : sg.bestF);
      sg.bestAt = now;
    }
    if ((sg.chain || t.route.chain) && !transmission.finished()) {
      const why = chainCramped(sg, p, now);
      if (why) return chainHandOff(sg, p, why);
    }
    // standing on the target is the end: polinex says finished a tick later (11-18 goblin, every piece)
    const there = !sg.chain && !t.route.chain && off <= IT_THERE_FLAT && Math.abs(low) <= IT_LAND_LOW && d3(p, sg.itFrom) >= IT_NO_MOVE;
    if (there && !transmission.finished()) transmission.stop();
    else if (!transmission.finished()) {
      const why = itQuiet(sg, p, off);
      if (why) {
        transmission.stop();
        const ok = transmission.travelTo(sg.target.x, sg.target.y, sg.target.z);
        sg.reasks = (sg.reasks || 0) + 1;
        Object.assign(sg, { bestAt: now, quiet: 0 });
        log("ROUTE", `instant transmission went quiet in the air at ${fmt(p)} (${why}): asked again (${sg.reasks}/${IT_REASKS})`);
        noteItStall(p);
        if (!ok) return itSegFail(sg, "instant transmission wouldn't start again");
        return "moving";
      }
      const farAir = !sg.fallback && sg.teleported && !player.onGround() && d3(sg.itFrom, feet) > IT_CHAIN_HOP_FAR;
      const stallMs = Math.max(sg.chain || t.route.chain ? IT_CHAIN_STALL_MS : farAir ? IT_FAR_STALL_MS : IT_STALL_MS, sg.teleported ? 0 : IT_FIRST_MS);
      if (now - sg.bestAt > stallMs && farAir && !sg.chain && !t.route.chain && (sg.reasks || 0) < IT_REASKS) {
        transmission.stop();
        const ok = transmission.travelTo(sg.target.x, sg.target.y, sg.target.z);
        sg.reasks = (sg.reasks || 0) + 1;
        Object.assign(sg, { bestAt: now, quiet: 0 });
        log("ROUTE", `instant transmission stopped getting closer in the air at ${fmt(p)}: asked again (${sg.reasks}/${IT_REASKS})`);
        noteItStall(p);
        if (!ok) return itSegFail(sg, "instant transmission wouldn't start again");
        return "moving";
      }
      if (now - sg.bestAt > stallMs) return itSegFail(sg, `instant transmission stopped getting closer (${dNow.toFixed(1)} out for ${(stallMs / 1000).toFixed(1)}s)`);
      const limit = IT_SEG_MIN_MS + Math.max((sg.est || t.route.est) * IT_SEG_SLACK * 1000, d3(sg.itFrom, feet) * IT_SEG_MS_PER_BLOCK);
      if (now - sg.startedAt > limit) return itSegFail(sg, `instant transmission still going after ${(limit / 1000).toFixed(1)}s`);
      return "moving";
    }
    // 11-18 bal: 3 short of the stand polinex finished at once without a teleport and the 4-block landing check called
    // it landed, 23 casts in 3.3s
    if (d3(p, sg.itFrom) < IT_NO_MOVE && d3(p, feet) > END_REACHED) return itSegFail(sg, "instant transmission ended without moving");
    learnItPace(sg);
    // kept like a warp: one IT node, replayed by asking transmission for that spot again (11-14: no divan trip was ever
    // kept for its IT legs, every one was planned afresh, 8-24s). one that landed on its target is kept as the target:
    // bal's shaft drop onto (471, 61, 545) took 1.1-1.2s, replayed onto where it stood, (473, 61, 544), 3.8s twice
    const onTarget = off <= IT_LAND_FLAT && low <= IT_LAND_LOW;
    const landed = d3(p, sg.itFrom) > 2 && keptItNode(p, onTarget ? { ...feet, block: { x: sg.target.x, y: sg.target.y, z: sg.target.z }, type: "IT" } : { x: p.x, y: p.y, z: p.z, block: { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) }, type: "IT" });
    if (landed) t.executed.push(landed);
    if (t.route.mem) t.route.mem.itFails = 0;
    // a near-miss plan that landed on its warp's own spot after all: that's arrived, the walk on is dropped (11-18 20:24
    // goblin landed on the warp's block, was judged 2 off the plan's end, jumped toward it and fell 21 into a pit)
    const own = sg.walkOn && sg.walkOn.nodes[sg.walkOn.nodes.length - 1].block;
    if (own && (off > IT_LAND_FLAT || low > IT_LAND_LOW)) {
      const ownFeet = { x: own.x + 0.5, y: own.y + 1, z: own.z + 0.5 };
      if (flat(p, ownFeet) <= IT_LAND_FLAT && ownFeet.y - p.y <= IT_LAND_LOW) {
        if (t.route.segs[t.seg + 1] === sg.walkOn) t.route.segs.splice(t.seg + 1, 1);
        log("ROUTE", `instant transmission landed on its warp's own spot ${fmt(ownFeet)}, not the plan's end: going on from here`);
        return advance();
      }
    }
    if (off > IT_LAND_FLAT || low > IT_LAND_LOW) {
      if (low > IT_LAND_LOW && !itPitNear(sg.target)) IT_PITS.push({ x: sg.target.x, y: sg.target.y, z: sg.target.z });
      // a low landing with its warp in hand warps on, not jumps: 11-20 12:47 bal jumped from 2 off, 1 below by the
      // nucleus and fell 16 (~7s back up); the route keeps the warp, not the short IT
      if (low > IT_LAND_LOW && sg.fallback && sg.fallback.kind === "warp") {
        if (landed && t.executed[t.executed.length - 1] === landed) t.executed.pop();
        if (sg.walkOn && t.route.segs[t.seg + 1] === sg.walkOn) t.route.segs.splice(t.seg + 1, 1);
        log("ROUTE", `instant transmission ended ${off.toFixed(1)} off and ${low.toFixed(1)} below ${fmt(feet)} at ${fmt(p)}: etherwarping onto ${fmt(supportOf(sg.fallback.node))} from here, no instant transmission onto there again this lobby`);
        t.route.segs[t.seg] = { ...sg.fallback, castAt: { x: p.x, y: p.y, z: p.z } };
        return "moving";
      }
      // a kept route's landing that missed isn't aimed at again: where we stand is (11-24 m119BR goblin, every replay:
      // 2.2 off a ledge the first trip had walked onto, not teleported to)
      if (t.route.mem && landed && player.onGround()) {
        const how = routemem.missedLanding(t.route.mem, sg.target, landed);
        if (how) log("ROUTE", `kept route: ${how}`);
      }
      // the next hop is an IT, it plans its own way from here
      const nx = t.route.segs[t.seg + 1];
      if (t.route.mem && nx && nx.kind === "it" && player.onGround() && off <= IT_ON_OFF && low <= IT_ON_LOW) {
        log("ROUTE", `instant transmission ended ${off.toFixed(1)} off and ${low.toFixed(1)} below ${fmt(feet)} at ${fmt(p)}: the next hop goes from here`);
        return advanceIntoIt();
      }
      log("ROUTE", `instant transmission ended ${off.toFixed(1)} off and ${low.toFixed(1)} below ${fmt(feet)} at ${fmt(p)}, jumping toward it${low > IT_LAND_LOW ? "; no instant transmission onto there again this lobby" : ""}`);
      startNudge(p, feet);
      return "moving";
    }
    return advanceIntoIt();
  }

  function banLanding(L, p) {
    (t.landBans || (t.landBans = [])).push({ kind: "cyl", name: "a landing that wouldn't land from here", noLand: true, x: L.x + 0.5, z: L.z + 0.5, r: LAND_BAN_R, y: L.y + 1, dy: LAND_BAN_DY, from: { x: p.x, y: p.y, z: p.z } });
    log("PLAN", `no warp onto ${fmt(L)} or next to it from within ${LAND_BAN_NEAR} of ${fmt(p)} this trip`);
    refreshZones(true);
  }

  function noteLandingMiss(L) {
    const m = LANDING_MISSES.find((q) => q.x === L.x && q.y === L.y && q.z === L.z) || (LANDING_MISSES.push({ x: L.x, y: L.y, z: L.z, n: 0 }), LANDING_MISSES[LANDING_MISSES.length - 1]);
    if (++m.n !== LANDING_MISS_MAX) return;
    zones.learnRefusal(null, L);
    refreshZones(true);
    log("PLAN", `no landing on ${fmt(L)} ${world.blockAt(L.x, L.y, L.z)} ${m.n} times this lobby: not landed on again here`);
  }

  // the next IT piece starts in the tick this one lands, not the one after: each piece waited ~0.5s for its first
  // cast (11-18 log), a tick of it ours
  function advanceIntoIt() {
    const res = advance();
    const nx = res === "moving" && t.mode === "run" && t.route ? t.route.segs[t.seg] : null;
    if (!nx || nx.kind !== "it" || nx.startedAt) return res;
    t.acct.sameTick = (t.acct.sameTick || 0) + 1;
    return runTick();
  }

  // a kept route that stalls at the same spot trip after trip gives way to another one kept, and one is looked for after
  function noteItStall(p) {
    const mem = t.route && t.route.mem;
    if (!mem || (t.stalledOn || (t.stalledOn = new Set())).has(mem)) return;
    t.stalledOn.add(mem);
    const n = routemem.stalled(mem, p);
    if (n < routemem.STALLS) return;
    t.studyBps = Infinity;
    log("PLAN", `kept route stalled at ${fmt(p)} ${n} trips running: another one kept goes first, a new one is looked for after the trip`);
  }

  // falling mid-hop with the look as it is: polinex has stopped casting (11-24 m119BR goblin: 2s of it, 40 down)
  function itQuiet(sg, p, off) {
    const look = `${player.yaw().toFixed(1)} ${player.pitch().toFixed(1)}`;
    const still = sg.quietLook === look && sg.quietP && flat(sg.quietP, p) < 0.1 && p.y < sg.quietP.y;
    sg.quiet = still ? (sg.quiet || 0) + 1 : 0;
    Object.assign(sg, { quietLook: look, quietP: { x: p.x, y: p.y, z: p.z } });
    if (!sg.teleported || player.onGround() || sg.quiet < IT_QUIET_TICKS || off <= IT_QUIET_FLAT || (sg.reasks || 0) >= IT_REASKS) return null;
    return `look still for ${sg.quiet} ticks`;
  }

  // where a chain's plan turns cramped (a long run of walk steps), or how it's going slow: null while it's open
  function chainCramped(sg, p, now) {
    if (sg.crampAt === undefined) {
      const nodes = sg.nodes || t.route.nodes;
      sg.crampAt = null;
      for (let i = 1; i + CHAIN_CRAMP_WALKS <= nodes.length; i++) {
        if (nodes.slice(i, i + CHAIN_CRAMP_WALKS).every((n) => n.type === "WALK") && d3(nodes[i], opts.walk) > IT_SHORT && d3(nodes[i], sg.itFrom || nodes[0]) > CHAIN_CRAMP_SKIP) {
          sg.crampAt = nodes[i];
          break;
        }
      }
      sg.paceMarks = [];
    }
    if (sg.crampAt && d3(p, sg.crampAt) <= CHAIN_CRAMP_NEAR) return `its plan walks ${CHAIN_CRAMP_WALKS}+ steps from ${fmt(sg.crampAt)} (cramped)`;
    const marks = sg.paceMarks, d = d3(p, opts.walk);
    marks.push({ at: now, d });
    while (marks.length > 1 && now - marks[0].at > CHAIN_SLOW_MS) marks.shift();
    if (now - sg.startedAt > CHAIN_SLOW_MS + 500 && now - marks[0].at >= CHAIN_SLOW_MS - 100) {
      const bps = (marks[0].d - d) / ((now - marks[0].at) / 1000);
      if (bps < CHAIN_SLOW_BPS) return `closing ${bps.toFixed(1)} b/s over ${(CHAIN_SLOW_MS / 1000).toFixed(1)}s (cramped)`;
    }
    return null;
  }

  // a chain ended where it got cramped: kept as an IT leg to here, then the trip plans on from here with IT still on
  function chainHandOff(sg, p, why) {
    transmission.stop();
    learnItPace(sg);
    // the chain stops mid-air after a teleport: keep the floor under it, or the next trip forgets the route
    // (11-20 precursor, 4 trips: landing (568, 120, 564) "isn't floor any more", standing at y 120.31)
    const floor = d3(p, sg.itFrom) > 2 ? floorUnder(p) : null;
    if (floor) t.executed.push({ x: p.x, y: floor.y + 1, z: p.z, block: floor, type: "IT" });
    // no chain asked again from the cramped spot this lobby; IT stays on for the hops from here
    chainSkip(p, opts.walk, "cramped");
    log("ROUTE", `IT chain ended at ${fmt(p)}, ${d3(p, opts.walk).toFixed(0)} out: ${why}; planning on from here`);
    return fail(`IT chain handed off at ${fmt(p)}`, true);
  }

  // an IT that gave up part way, on about its own level: kept as an IT to where it left us, the trip goes on from there
  // (11-25 m112AF: 7 routes thrown away for one such hop, goblin's 20.6s one 3 blocks from the goal, the next took 34.8s)
  function keepLostIt(sg, p) {
    const floor = floorUnder(p);
    if (!floor || sg.itFrom.y - (floor.y + 1) > IT_FALL || (t.itLosses || 0) >= IT_LOSSES_MAX) return false;
    const moved = d3(p, sg.itFrom);
    // its walk runs from where it began: a short step off that is covered by the walk, a long one isn't
    if (sg.fallback && sg.fallback.kind === "walk" && moved > IT_LOST_STEP) return false;
    t.itLosses = (t.itLosses || 0) + 1;
    if (moved > IT_LOST_STEP) t.executed.push({ x: floor.x + 0.5, y: floor.y + 1, z: floor.z + 0.5, block: floor, type: "IT" });
    return true;
  }

  function itSegFail(sg, why) {
    const p = player.pos(), fell = sg.itFrom ? sg.itFrom.y - p.y : 0;
    if (sg.itFrom && d3(p, sg.itFrom) > 2 && !keepLostIt(sg, p)) t.itLost = true;
    if (sg.itFrom && !sg.teleported && d3(p, sg.itFrom) < IT_NO_MOVE) IT_STUCK.push({ from: { ...sg.itFrom }, goal: { ...sg.target }, at: Date.now() });
    // 11-11 goblin: the hop toward (476, 114, 575) gave up 36 down in the caves, ~15s to warp back out
    if (fell > IT_FALL && sg.target && !itPitNear(sg.target)) {
      IT_PITS.push({ x: sg.target.x, y: sg.target.y, z: sg.target.z });
      log("ROUTE", `instant transmission fell ${fell.toFixed(0)} on its way to ${fmt(sg.target)}: no instant transmission onto there again this lobby`);
    }
    // a deep drop is a fall: the next round warps back up to where the piece began first (11-20 00:03 precursor fell
    // 11 into a cave at (544, 82, 553) and planned from there for ~20s)
    if (fell > FALL_DY && sg.itFrom) t.fellFrom = { x: sg.itFrom.x, y: sg.itFrom.y, z: sg.itFrom.z, at: Date.now() };
    if (t.route.blind && sg.itFrom && sg.target && !blindBadAt(sg.itFrom, sg.target)) {
      BLIND_BAD.push({ from: { x: sg.itFrom.x, y: sg.itFrom.y, z: sg.itFrom.z }, goal: { x: sg.target.x, y: sg.target.y, z: sg.target.z } });
      log("ROUTE", `whole-trip instant transmission from ${fmt(sg.itFrom)} gave up: not tried from there to ${fmt(sg.target)} again this lobby`);
    }
    const far = sg.itFrom && sg.target && d3(sg.itFrom, sg.target) > IT_CHAIN_HOP_FAR;
    if (!sg.fallback && (t.route.chain || sg.chain || far)) {
      const start = sg.chainFrom || t.route.chainFrom || sg.itFrom;
      if (start) chainSkip(start, opts.walk, "gave up");
      // a kept route whose long IT leg gave up is forgotten; one where the chain was only taken on the way isn't
      // once can be the leg's bad luck (11-24 m119BR goblin: the same 130 block leg landed 4 of 6, fell 40 twice, and each
      // fall threw the route away for a plan from scratch)
      const fails = t.route.mem && !sg.chain ? (t.route.mem.itFails = (t.route.mem.itFails || 0) + 1) : 0;
      const forget = fails >= MEM_IT_FAILS;
      if (fails && !forget) t.memStays = t.route.mem;
      if (forget) routemem.forget(t.route.mem);
      log("ROUTE", `instant transmission chain from ${fmt(start)} gave up: not asked from there again this lobby${forget ? ", its kept route forgotten" : ""}`);
    }
    if (!sg.fallback) return itFail(why);
    transmission.stop();
    // the walk on from where a near-miss IT was to end goes with it: the warp lands on the spot itself
    if (sg.walkOn && t.route.segs[t.seg + 1] === sg.walkOn) t.route.segs.splice(t.seg + 1, 1);
    // the warp is in hand: that one spot is left to warps, not all IT for 15s (11-18 16:15 goblin: one 12-block hop
    // gave up by the den and the next 7 warps all stayed warps)
    t.itRetryAt = Date.now() + IT_MIXED_RETRY_MS;
    const banned = sg.target && !itPitNear(sg.target);
    if (banned) IT_PITS.push({ x: sg.target.x, y: sg.target.y, z: sg.target.z });
    // the hand-off goes on from where the IT left us: past its landing already, the route carries on without the warp;
    // otherwise the warp is cast from here, never walked back to the old cast spot (16:34 goblin stepped back 2.2)
    const here = player.pos(), moved = sg.itFrom && d3(here, sg.itFrom) > 2;
    if (sg.fallback.kind === "warp" && moved && d3(here, opts.walk) + IT_PAST_LANDING < d3(sg.fallback.node, opts.walk)) {
      // the rest of the route starts far from here (a long leg that gave up early): planned again from where we are
      // (11-26 00:18 bal: walked toward a node 215 away, into a dead end, ~1.5s)
      const next = t.route.segs[t.seg + 1], start = next ? (next.kind === "walk" ? next.nodes[0] : segEnd(next)) : null;
      if (start && d3(here, start) > IT_CHAIN_HOP_FAR) return fail(`${why}, ${d3(here, start).toFixed(0)} short of the rest of the route`);
      log("ROUTE", `${why} on a mixed hop, already ${(d3(sg.fallback.node, opts.walk) - d3(here, opts.walk)).toFixed(0)} past its landing: going on from here without the warp${banned ? ", no IT onto there again this lobby" : ""}`);
      return advance();
    }
    const back = sg.fallback.kind === "walk" ? `walking it instead` : `etherwarping onto ${fmt(supportOf(sg.fallback.node))} from here instead`;
    log("ROUTE", `${why} on a mixed hop: ${back}${banned ? ", no IT onto there again this lobby" : ""}`);
    t.route.segs[t.seg] = sg.fallback.kind === "warp" && moved ? { ...sg.fallback, castAt: { x: here.x, y: here.y, z: here.z } } : { ...sg.fallback };
    return "moving";
  }

  function itFail(why) {
    t.itRetryAt = Date.now() + IT_RETRY_MS;
    return fail(`${why}, no instant transmission for ${IT_RETRY_MS / 1000}s`);
  }

  function learnItPace(sg) {
    if (sg.chain || t.route.chain) {
      const nodes = sg.nodes || t.route.nodes, from = sg.itFrom || nodes[0];
      const took = (Date.now() - sg.startedAt) / 1000, here = player.pos();
      const covered = Math.max(0, Math.min(1, (d3(from, opts.walk) - d3(here, opts.walk)) / Math.max(1, d3(from, opts.walk))));
      const base = chainBase(from, nodes) * covered;
      if (covered < CHAIN_LEARN_MIN || base <= 0) return;
      const ratio = Math.max(CHAIN_PACE_MIN, Math.min(IT_PACE_MAX, took / base));
      CHAIN_PACE.ratio = Math.max(CHAIN_PACE_MIN, CHAIN_PACE.runs ? CHAIN_PACE.ratio * 0.7 + ratio * 0.3 : ratio);
      CHAIN_PACE.runs++;
      log("LEARN", `IT chain took ${took.toFixed(1)}s for ~${base.toFixed(1)}s at the hop rate, chain pace x${CHAIN_PACE.ratio.toFixed(2)} over ${CHAIN_PACE.runs} run(s)`);
      return;
    }
    const pace = t.route.blind ? IT_BLIND_PACE : IT_PACE;
    const took = (Date.now() - sg.startedAt) / 1000, planned = (sg.est || t.route.est) / pace.ratio;
    if (planned <= 0) return;
    const ratio = Math.max(IT_PACE_MIN, Math.min(IT_PACE_MAX, took / planned));
    pace.ratio = pace.runs ? pace.ratio * 0.7 + ratio * 0.3 : ratio;
    pace.runs++;
    log("LEARN", `instant transmission${t.route.blind ? " (whole trip)" : ""} took ${took.toFixed(1)}s for ~${planned.toFixed(1)}s planned, pace x${pace.ratio.toFixed(2)} over ${pace.runs} run(s)`);
  }

