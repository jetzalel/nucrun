  function startDig(h, why) {
    const t = h.goal;
    h.chestAimedAt = 0;
    h.phase = "dig";
    h.digAt = Date.now();
    h.nextClick = 0;
    h.clicks = 0;
    tracer.log("HUNT", `at the treasure spot ${fmtB(t)} (${why}) at ${fmt(player.pos())}, block ${world.blockAt(t.x, t.y, t.z)}`);
  }

  // every block in the mines consistent with all of this search's readings; only used once the 42 known spots give nothing
  function freeSolve(h) {
    const pts = h.history.slice(-FREE_SOLVE_KEEP);
    if (pts.length < FREE_SOLVE_MIN_READS) return [];
    const spread = pts.some((a) => pts.some((b) => Math.hypot(a.feet.x - b.feet.x, a.feet.z - b.feet.z) >= FREE_SOLVE_SPREAD));
    if (!spread) return [];
    const c = run.center, found = [], seen = new Set(), t0 = Date.now();
    // the answer sits on the closest reading's sphere, so only walk that shell column by column; scanning the whole
    // mines box froze the game ~1.3s per reading
    const r0 = pts.reduce((a, b) => (b.d < a.d ? b : a));
    const R = r0.d + FREE_SOLVE_TOLERANCE + 1;
    for (let x = Math.floor(r0.feet.x - R); x <= Math.ceil(r0.feet.x + R); x++) for (let z = Math.floor(r0.feet.z - R); z <= Math.ceil(r0.feet.z + R); z++) {
      if (Math.hypot(x - c.x, z - c.z) > FREE_SOLVE_RADIUS) continue;
      const flat2 = (r0.feet.x - x) ** 2 + (r0.feet.z - z) ** 2;
      if (flat2 > R * R) continue;
      const dy = Math.sqrt(Math.max(0, r0.d * r0.d - flat2));
      for (const mid of [r0.feet.y - 1 - dy, r0.feet.y - 1 + dy]) {
        for (let y = Math.floor(mid) - 1; y <= Math.ceil(mid) + 1; y++) {
          if (y < c.y + FREE_SOLVE_DY[0] || y > c.y + FREE_SOLVE_DY[1]) continue;
          const k = solver.key({ x, y, z });
          if (seen.has(k) || h.excluded.has(k)) continue;
          seen.add(k);
          let worst = 0;
          for (const r of pts) {
            worst = Math.max(worst, Math.abs(Math.hypot(r.feet.x - x, r.feet.y - (y + 1), r.feet.z - z) - r.d));
            if (worst > FREE_SOLVE_TOLERANCE) break;
          }
          if (worst > FREE_SOLVE_TOLERANCE) continue;
          // a visible chest is the treasure itself; a solid block beats air
          const id = world.blockAt(x, y, z);
          found.push({ x, y, z, worst: worst + (/chest/.test(id) ? -0.2 : world.isSolid({ x, y, z }) ? 0 : 0.1) });
        }
      }
    }
    found.sort((a, b) => a.worst - b.worst);
    const out = found.slice(0, 3).map(({ x, y, z }) => ({ x, y, z }));
    tracer.log("HUNT", `free solve over ${pts.length} readings in ${Date.now() - t0}ms: ${found.length} block(s)${out.length ? ` best ${out.map(fmtB).join(" ")} (offset ${out[0].x - c.x},${out[0].y - c.y},${out[0].z - c.z})` : ""}`);
    return out;
  }

  // etherwarp planner leg toward `support` (the block to stand on): true once there or close enough to walk the rest,
  // false while underway, null when the planner gave up (the caller walks instead)
  function warpLeg(closeEnough) {
    const w = run.warp;
    const t = w.via || run.warpTarget;
    if (closeEnough()) {
      stopWarps();
      return true;
    }
    if (w.it) return itLeg(w, t);
    if (w.blatant) return blatantLeg(w, t);
    if (!w.started) {
      releaseControls();
      w.started = Date.now();
      tracer.log("WARP", `etherwarp planner to ${fmtB(t)} ${world.blockAt(t.x, t.y, t.z)}${w.via ? ` (via the Keeper of ${w.via.type}'s floor, on the way to ${fmtB(run.warpTarget)})` : ""} from ${fmt(player.pos())}`);
    }
    if (walker.ether.pathfindTo(t.x, t.y, t.z)) {
      stopWarps();
      tracer.log("WARP", `arrived at ${fmt(player.pos())} after ${((Date.now() - w.started) / 1000).toFixed(2)}s`);
      if (!w.via) return true;
      w.via = null;
      w.started = 0;
      return false;
    }
    // read before stop(), which clears both flags
    const ef = walker.ether.failed(), pf = walker.ether.pathfindFailed();
    if (ef || pf || Date.now() - w.started > WARP_LEG_TIMEOUT_MS) {
      stopWarps();
      const took = Date.now() - w.started;
      const why = `(failed=${ef}, pathfindFailed=${pf}) after ${took}ms`;
      // "route keeps stalling" can end a fresh route on its first tick; gold -> diamond walked 47 blocks out of the mines that way
      if (took < WARP_QUICK_FAIL_MS && !w.retried) {
        w.retried = true;
        w.started = 0;
        tracer.log("WARN", `etherwarp planner gave up at ${fmt(player.pos())} ${why}, asking once more`);
        return false;
      }
      const via = !w.viaTried && !w.via && viaLanding(run.warpTarget);
      if (via) {
        w.viaTried = true;
        w.via = via;
        w.started = 0;
        tracer.log("WARN", `etherwarp planner gave up at ${fmt(player.pos())} ${why}, going via the Keeper of ${via.type}'s floor`);
        return false;
      }
      tracer.log("WARN", `etherwarp planner gave up at ${fmt(player.pos())} ${why}, walking instead`);
      return null;
    }
    return false;
  }

  function blatantLeg(w, t) {
    if (!w.started) {
      releaseControls();
      w.started = Date.now();
      tracer.log("WARP", `blatant etherwarp onto ${fmtB(t)} ${world.blockAt(t.x, t.y, t.z)} from ${fmt(player.pos())}`);
    }
    if (etherwarp.blatantTo(t.x, t.y, t.z, { budgetMs: BLATANT_BUDGET_MS })) {
      etherwarp.stop();
      player.setKey("sneak", false);
      tracer.log("WARP", `blatant etherwarp arrived at ${fmt(player.pos())} after ${((Date.now() - w.started) / 1000).toFixed(2)}s`);
      return true;
    }
    player.setKey("sneak", true);
    const ef = etherwarp.failed(), pf = etherwarp.pathfindFailed();
    if (!ef && !pf && Date.now() - w.started <= WARP_LEG_TIMEOUT_MS) return false;
    etherwarp.stop();
    player.setKey("sneak", false);
    tracer.log("WARN", `blatant etherwarp gave up at ${fmt(player.pos())} (failed=${ef}, pathfindFailed=${pf}) after ${Date.now() - w.started}ms, etherwarp planner instead`);
    w.blatant = false;
    w.started = 0;
    return false;
  }

  function itLeg(w, t) {
    if (!w.started) {
      releaseControls();
      w.started = Date.now();
      w.from = player.pos();
      w.best = undefined;
      if (!transmission.travelTo(t.x, t.y, t.z)) return itLegFailed(w, "wouldn't start");
      tracer.log("WARP", `instant transmission onto ${fmtB(t)} ${world.blockAt(t.x, t.y, t.z)}${covered(t.x, t.y, t.z) ? " (covered)" : ""} from ${fmt(player.pos())}`);
      return false;
    }
    if (transmission.failed()) return itLegFailed(w, "gave up", t);
    const took = Date.now() - w.started;
    if (!transmission.finished()) {
      if (took > WARP_LEG_TIMEOUT_MS) return itLegFailed(w, "timed out", t);
      const p = player.pos(), feetY = t.y + 1, d = d3(p, { x: t.x + 0.5, y: feetY, z: t.z + 0.5 });
      if (w.best === undefined || d < w.best - IT_LEG_PROGRESS) Object.assign(w, { best: d, bestAt: Date.now() });
      const fromFloor = w.from.y >= feetY - 1;
      if (fromFloor && p.y < feetY - IT_LEG_DIP) return itLegFailed(w, `dropped ${(feetY - p.y).toFixed(0)} under the keepers' floor`, t);
      // its first cast can take ~1.2s to line up (11-18: median 0.5s), so closing in is judged after that
      if (took > IT_LEG_FIRST_MS && Date.now() - w.bestAt > (fromFloor ? IT_LEG_STALL_MS : IT_LEG_STALL_CLIMB_MS)) return itLegFailed(w, `stopped getting closer (${d.toFixed(1)} out)`, t);
      return false;
    }
    if (took > IT_LEG_SLOW_MS) lobbyItBad().add(blockKey(t));
    tracer.log("WARP", `instant transmission arrived at ${fmt(player.pos())} after ${(took / 1000).toFixed(2)}s${took > IT_LEG_SLOW_MS ? `, slow: ${fmtB(t)} not aimed for again this lobby` : ""}`);
    return true;
  }

  function itLegFailed(w, why, t) {
    transmission.stop();
    if (t) lobbyItBad().add(blockKey(t));
    // another block of the same keeper's floor drops us too (11-24: lapis (798, 87, 481), then (798, 87, 480))
    if (t && /^dropped/.test(why)) {
      const type = TYPES.find((k) => flatDist(solver.keeperSpot(run.center, k), { x: t.x + 0.5, z: t.z + 0.5 }) <= IT_DROP_KEEPER);
      if (type) lobbyItBad().add(`keeper ${type}`);
    }
    tracer.log("WARN", `instant transmission ${why} at ${fmt(player.pos())} after ${Date.now() - w.started}ms, etherwarp planner instead${t ? `; ${fmtB(t)} not aimed for again this lobby` : ""}`);
    w.it = false;
    w.started = 0;
    return false;
  }

  // another keeper's floor (a landing every keeper leg already warps onto) that splits the leg, for a planner that
  // won't route the direct one
  function viaLanding(target) {
    const p = player.pos();
    let best = null;
    for (const type of TYPES) {
      const k = solver.keeperSpot(run.center, type);
      const toHere = flatDist(p, k), toTarget = flatDist(k, target);
      if (toHere < WARP_MIN_DIST || toTarget < WARP_MIN_DIST) continue;
      const cost = toHere + toTarget;
      if (!best || cost < best.cost) best = { type, k, cost };
    }
    if (!best) return null;
    const stand = pickStand({ x: Math.floor(best.k.x), y: Math.floor(best.k.y) - 1, z: Math.floor(best.k.z) }, 2);
    return stand && { ...stand, type: best.type };
  }

  // start a warp leg if all four items are carried, there's an etherwarp item and it's far enough to be worth it
  function planWarp(point, dist, preferred, keeperLeg = false) {
    if (!run.allCarried || player.etherwarpSlot() < 0 || dist < (blatant() ? BLATANT_WARP_MIN_DIST : WARP_MIN_DIST)) return false;
    const support = preferred || pickStand({ x: Math.floor(point.x), y: Math.floor(point.y) - 1, z: Math.floor(point.z) }, 2);
    if (!support) return false;
    run.warpTarget = support;
    // the climb off the treasure floor goes by etherwarp (user 11-19): IT fell back between casts on 21 of 22 (2.8s),
    // the planner's few took 1.6s and never fell. keeper to keeper stays IT
    const climb = keeperLeg && support.y + 1 - player.pos().y >= CLIMB_ETHER_DY;
    // a leg kept for the lobby is replayed (walker.ether) only where the planner would run anyway: a keeper to keeper
    // leg that once fell back to the planner stays IT (user 11-22)
    const viaPlanner = !keeperLeg || climb;
    const kept = viaPlanner && walker.ether.remembered && walker.ether.remembered(support.x, support.y, support.z);
    const dropper = keeperLeg && TYPES.find((k) => lobbyItBad().has(`keeper ${k}`) && flatDist(solver.keeperSpot(run.center, k), { x: support.x + 0.5, z: support.z + 0.5 }) <= IT_DROP_KEEPER);
    if (dropper && !climb) tracer.log("WARP", `the Keeper of ${dropper}'s floor dropped an instant transmission this lobby: etherwarp`);
    run.warp = { started: 0, it: !climb && !dropper && !kept && !blatant() && transmission.range() > 0, blatant: !kept && blatant() && typeof etherwarp.blatantTo === "function" };
    if (climb && transmission.range() > 0 && !blatant()) tracer.log("WARP", `${(support.y + 1 - player.pos().y).toFixed(0)} up to ${fmtB(support)}: etherwarp for the climb, not instant transmission`);
    return true;
  }

  // re-plan the stand spot off the chest's column with a clear look at it; past CHEST_SIDE_STEPS give up on the spot
  function sideStep(h, chest, why) {
    h.sideSteps = (h.sideSteps || 0) + 1;
    if (h.sideSteps > CHEST_SIDE_STEPS) {
      tracer.log("WARN", `${why}; ${CHEST_SIDE_STEPS} side steps didn't help, dropping the spot for this search`);
      return dropGoal(h);
    }
    tracer.log("HUNT", `${why}, stepping off to the side (#${h.sideSteps})`);
    // the last side step re-picked the spot it was already on (10-21 19:23); never the same one twice per chest
    const sb = supportBlock();
    h.sideTried = h.sideTried || new Set();
    h.sideTried.add(`${sb.x},${sb.y},${sb.z}`);
    if (h.stand) h.sideTried.add(`${h.stand.x},${h.stand.y},${h.stand.z}`);
    Object.assign(h, { reach: undefined, clicks: 0, offAims: 0, chestAimedAt: 0, reapproaches: 0 });
    moveTo(h, h.goal, "treasure", TREASURE_REACH, SIDE_STAND_FLAT);
  }

  // a treasure we can't get to is dropped for this search; a probe or reposition just re-reads from here
  function dropGoal(h) {
    const b = h.goal;
    if (h.kind === "treasure") h.excluded.add(solver.key(b));
    if (h.kind !== "reposition" && h.kind !== "climb") h.candidates = h.candidates.filter((c) => solver.key(c) !== solver.key(b));
    // re-reading from the same spot can't narrow anything down, so a failed probe reads from somewhere new
    if (h.kind === "probe") return moveTo(h, reposition(), "reposition", 2);
    h.phase = "settle";
  }

  function moveTo(h, b, kind, radius, minFlat) {
    h.goal = b;
    h.kind = kind;
    h.minFlat = minFlat || 0;
    // side steps are per chest; only sideStep() itself passes a minFlat
    if (!h.minFlat) {
      h.sideSteps = 0;
      h.sideTried = new Set();
    }
    h.goalFrom = player.pos();
    h.goAt = Date.now();
    h.goneAt = 0;
    h.goStill = 0;
    h.goLastPos = player.pos();
    releaseControls();
    if (kind === "treasure") learnChestFloor(nearbyChest(b));
    // a walk this hunt already went under the floor: warp / planner only, except the short climbs back
    const p = player.pos();
    const far = flatDist(p, { x: b.x + 0.5, z: b.z + 0.5 }) > HUNT_WARP_MIN || Math.abs(p.y - (b.y + 1)) >= HUNT_WARP_DY;
    const preferWarp = kind === "treasure" && far && !!options.etherwarpHunt && options.etherwarpHunt();
    const noWalk = (h.noWalk && kind !== "climb") || h.walkless === solver.key(b);
    const t0 = Date.now();
    const dropped = h.dropKey === solver.key(b) ? h.dropped : null;
    const top = reachCands(b, radius, kind === "treasure", minFlat, h.minFlat ? h.sideTried : dropped);
    if (!top) return noStand(h, b, kind, radius);
    const warp = preferWarp ? warpReach(top, t0) : null;
    if (warp || noWalk) return startMove(h, b, kind, radius, warp || pickReach(top, null, true, t0));
    // walk prices off the game thread: sync nav.distances waited behind background searches (11-02 freezes)
    const pr = { top, t0, b, kind, radius, done: false, costs: null, status: null };
    h.pricing = pr;
    h.phase = "price";
    pathq.cancel(h, "reach-price");
    pathq.submit({ owner: h, kind: "reach-price", log: tracer.log, maxMs: REACH_PRICE_MS, priority: 1,
      start: () => nav.distancesAsync(supportBlock(), top, REACH_COST_CAP),
      onDone: (status, q) => Object.assign(pr, { done: true, status, costs: status === "found" && q ? Array.from(q.costs() || []) : null }) });
  }

  function noStand(h, b, kind, radius) {
    tracer.log("WARN", `no stand spot within ${radius} of ${fmtB(b)} (${kind})`);
    return dropGoal(h);
  }

  function startMove(h, b, kind, radius, plan) {
    if (!plan) return noStand(h, b, kind, radius);
    const s = plan.stand;
    h.stand = s;
    h.how = plan.how;
    tracer.log("HUNT", `${kind} ${fmtB(b)}: ${plan.how} to ${fmtB(s)}, ${plan.note}, ${flatDist(player.pos(), { x: s.x + 0.5, z: s.z + 0.5 }).toFixed(1)} blocks away`);
    if (plan.how === "walk") {
      const started = walker.walkTo({ x: s.x + 0.5, y: s.y + 1, z: s.z + 0.5 }, { arrivalRange: STAND_ARRIVAL });
      if (!started) {
        tracer.log("WARN", `nav.walkTo ${fmtB(s)} didn't start`);
        return dropGoal(h);
      }
    }
    h.phase = "go";
  }

  // readings still pointing at a spot this search dropped (missed clicks, idle nav): reposition from there wandered
  // off at random until the run gave up, so the spot gets another go with fresh chest counters
  function revivesLeft(h, k, feet) {
    const from = h.revivedFrom[k];
    if (from && Math.hypot(feet.x - from.x, feet.z - from.z) > REVIVE_FRESH_DIST) h.revived[k] = 0;
    return (h.revived[k] || 0) < REVIVE_MAX;
  }

  function reviveDropped(h, feet, d) {
    for (const tol of [0, 1]) {
      const back = solver.matching(run.center, feet, d, new Set(), tol)
        .filter((b) => h.excluded.has(solver.key(b)) && revivesLeft(h, solver.key(b), feet));
      if (!back.length) continue;
      for (const b of back) {
        const k = solver.key(b);
        h.excluded.delete(k);
        h.revived[k] = (h.revived[k] || 0) + 1;
        h.revivedFrom[k] = feet;
      }
      Object.assign(h, { reach: undefined, clicks: 0, totalClicks: 0, stepIns: 0, reapproaches: 0, vanishes: 0, digTries: 0, chestSeenAt: 0, sideSteps: 0 });
      tracer.log("WARN", `reading ${d}m still points at dropped spot(s) ${back.map(fmtB).join(" ")}, trying again (#${h.revived[solver.key(back[0])]})`);
      return back;
    }
    return [];
  }

  // a standable floor block a few blocks off, for a reading from a fresh angle
  function reposition() {
    const p = player.blockPos();
    const a = Math.random() * Math.PI * 2;
    const pt = { x: Math.floor(p.x + Math.cos(a) * REPOSITION), y: Math.floor(p.y) - 1, z: Math.floor(p.z + Math.sin(a) * REPOSITION) };
    return pickStand(pt, 3) || pt;
  }

  // a chest near the treasure that's within click reach of the eye with nothing else in the way
  function openableChest(t, reach) {
    const c = nearbyChest(t);
    if (!c) return null;
    const eye = world.eyePos();
    const aims = chestAims(c, eye).filter((a) => Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z) <= (reach || CHEST_REACH) && clearTo(eye, a, c));
    if (!aims.length) return null;
    const aim = aims[0];
    return { x: c.x, y: c.y, z: c.z, aim, aims, dist: Math.hypot(aim.x - eye.x, aim.y - eye.y, aim.z - eye.z) };
  }

  // its middle, then its top: a gold block beside it hides the middle but not the top (10-21 19:21). the far half of
  // the top clears the block's edge by more than the near half
  function chestAims(c, eye) {
    const flat = Math.max(0.01, Math.hypot(eye.x - c.x - 0.5, eye.z - c.z - 0.5));
    const ux = (eye.x - c.x - 0.5) / flat, uz = (eye.z - c.z - 0.5) / flat;
    return [
      { x: c.x + 0.5, y: c.y + 0.4, z: c.z + 0.5 },
      { x: c.x + 0.5, y: c.y + CHEST_TOP_AIM, z: c.z + 0.5 },
      { x: c.x + 0.5 - ux * 0.3, y: c.y + CHEST_TOP_AIM, z: c.z + 0.5 - uz * 0.3 },
    ];
  }

  // the line and one either side of it: a single line passed a gold block's corner the crosshair then hit (10-21 19:23)
  function clearTo(eye, aim, c) {
    const flat = Math.max(0.01, Math.hypot(aim.x - eye.x, aim.z - eye.z));
    const px = -(aim.z - eye.z) / flat * AIM_MARGIN, pz = (aim.x - eye.x) / flat * AIM_MARGIN;
    return [0, 1, -1].every((k) => !blockedBy(eye, { x: aim.x + px * k, y: aim.y, z: aim.z + pz * k }, c));
  }

  // first solid block on the line before reaching `target`'s block, or null if clear.
  // world.raytraceFrom called a line through a gold block clear, so this samples the line itself
  function blockedBy(from, to, target) {
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) / LOS_STEP);
    for (let i = 1; i <= steps; i++) {
      const k = i / steps;
      const x = Math.floor(from.x + (to.x - from.x) * k), y = Math.floor(from.y + (to.y - from.y) * k), z = Math.floor(from.z + (to.z - from.z) * k);
      if (x === target.x && y === target.y && z === target.z) return null;
      if (world.isSolid({ x, y, z })) return { x, y, z };
    }
    return null;
  }

  function nearbyChest(t) {
    for (let dx = -2; dx <= 2; dx++) for (let dy = -1; dy <= 2; dy++) for (let dz = -2; dz <= 2; dz++) {
      if (/chest/.test(world.blockAt(t.x + dx, t.y + dy, t.z + dz))) return { x: t.x + dx, y: t.y + dy, z: t.z + dz };
    }
    return null;
  }

  // close enough to click the box from here, well inside reach (standing, or by jump when the spot is a jump one)
  function inReachHere() {
    if (!run.box || !player.onGround()) return false;
    const r = crystal.reachNow(run.box, { reach: crystal.STOP_REACH, coasting: true });
    return !!r && (!r.jump || run.claimSpot.jump);
  }

