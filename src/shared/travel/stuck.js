  function describeZones() {
    return t.zones.map((zn) => `${zn.name} ${zn.kind === "cyl" ? `r${zn.r} at (${Math.round(zn.x)}, ${Math.round(zn.z)})` : `x ${zn.x0}..${zn.x1}${zn.y0 !== undefined ? ` y ${zn.y0}..${zn.y1}` : ""} z ${zn.z0}..${zn.z1}`}`).join(", ") || "none";
  }

  // true when the zone list changed
  function refreshZones(force) {
    if (!force && Date.now() - t.zonesAt < ZONE_REFRESH_MS) return false;
    t.zonesAt = Date.now();
    const dens = typeof zones.dens === "function" ? zones.dens() : [];
    // a trip off the den roof (after goblin's claim) refused every landing there: 11-20 bal stood 3.3s on 2 empty rounds
    const p = player.pos();
    if (t.leavingDen === undefined) t.leavingDen = dens.some((d) => flat(p, d) <= d.r);
    if (t.leavingDen && !dens.some((d) => flat(p, d) <= d.r + DEN_LEAVE_MARGIN)) {
      t.leavingDen = false;
      log("ZONE", `out of the Goblin Queen's den at ${fmt(p)}: keeping out of it again`);
    }
    t.zones = zones.forTrip(opts.walk, { allowQueenDen: opts.allowQueenDen || t.leavingDen, denTrip: !!opts.allowQueenDen, templeFallback: opts.noWarpZone, log });
    if (t.landBans) t.zones = t.zones.concat(t.landBans.filter((b) => d3(p, b.from) <= LAND_BAN_NEAR));
    t.dens = dens;
    const key = describeZones();
    if (key === t.zonesKey) return false;
    t.zonesKey = key;
    log("ZONE", `keeping to: ${key}`);
    return true;
  }

  // not a hair moved, twice at one spot: wedged, and walks planned from here never get going (20:46 goblin: 60s
  // frozen at (444.30, 73.88, 670.30), 15 walks dropped). a jump toward where we came from gets it loose
  function forgetStalls() {
    for (let i = STALLS.length - 1; i >= 0; i--) if (d3(STALLS[i].goal, opts.walk) < SAME_GOAL) STALLS.splice(i, 1);
  }

  function stalled(d) {
    const now = Date.now();
    for (let i = STALLS.length - 1; i >= 0; i--) if (now - STALLS[i].at > STALL_MEMO_MS) STALLS.splice(i, 1);
    const prev = STALLS.find((s) => d3(s.goal, opts.walk) < SAME_GOAL);
    const reason = `stopped getting closer (${d.toFixed(1)} blocks away)`;
    if (!prev) {
      STALLS.push({ goal: { x: opts.walk.x, y: opts.walk.y, z: opts.walk.z }, best: t.bestD, at: now });
      return reason;
    }
    const stuck = d > STUCK_NEAR && t.bestD > prev.best - STUCK_GAIN;
    log("TRAVEL", `stalled again toward ${fmt(opts.walk)}: closest ${t.bestD.toFixed(1)} this time, ${prev.best.toFixed(1)} before${stuck ? ", no way out from here" : ""}`);
    prev.best = Math.min(prev.best, t.bestD);
    prev.at = now;
    return stuck ? `${reason}, no way out from here (no closer than ${prev.best.toFixed(0)} last time)` : reason;
  }

  const approachBad = (a) => APPROACH_BAD.some((b) => Math.abs(b.x - a.x) <= 2 && Math.abs(b.y - a.y) <= 2 && Math.abs(b.z - a.z) <= 2);
  const tripStart = () => (PRE.starts || AHEAD_STARTS).find((st) => flat(st, t.executed[0]) < EXIT_CAST && Math.abs(st.y - t.executed[0].y) < 2) || null;
  const exitFor = (st) => EXITS.find((e) => flat(e.start, st) < EXIT_CAST && d3(e.goal, opts.walk) <= EXIT_GOAL) || null;

  // a first warp cast from the start that landed well out of the nucleus: kept if it's the quickest out so far
  function noteExit(sg) {
    const st = tripStart();
    if (!st || t.warps !== 1 || !sg.castFrom || flat(sg.castFrom, t.executed[0]) > EXIT_CAST) return;
    const land = { x: sg.support.x + 0.5, y: sg.support.y + 1, z: sg.support.z + 0.5 };
    if (flat(land, st) < EXIT_MIN || d3(land, opts.walk) >= d3(st, opts.walk)) return;
    const ms = Date.now() - t.startedAt, old = exitFor(st);
    if (old && old.ms <= ms && !(old.block.x === sg.support.x && old.block.y === sg.support.y && old.block.z === sg.support.z)) return;
    if (old) EXITS.splice(EXITS.indexOf(old), 1);
    EXITS.push({ start: st, goal: { x: opts.walk.x, y: opts.walk.y, z: opts.walk.z }, block: { ...sg.support }, ms: old && old.block.x === sg.support.x && old.block.z === sg.support.z ? Math.min(ms, old.ms) : ms, fails: 0 });
    if (!old) log("PLAN", `kept a way out from ${fmt(st)}: one warp onto ${fmt(sg.support)}, out ${(ms / 1000).toFixed(1)}s into the trip`);
  }

  // the kept way out, if one warp from where we stand still gets there
  function* keptExit(purpose) {
    const st = tripStart(), p = player.pos();
    if (!st || flat(p, t.executed[0]) > EXIT_CAST) return null;
    const e = exitFor(st);
    if (!e) return null;
    const r = yield* ask(purpose, "ether", e.block, { final: false, label: "kept way out", keepWarps: true });
    const k = r ? r.nodes.findIndex((n) => n.type === "ETHERWARP") : -1;
    const one = k > 0 && r.nodes.filter((n) => n.type === "ETHERWARP").length === 1 && r.nodes.slice(0, k).every((n) => flat(n, p) <= EXIT_CAST);
    if (one) {
      t.exitUsed = e;
      log("PLAN", `kept way out: one warp onto ${fmt(e.block)} from here (out ${(e.ms / 1000).toFixed(1)}s in when kept)`);
      return r;
    }
    if (++e.fails >= EXIT_FAILS) EXITS.splice(EXITS.indexOf(e), 1);
    log("PLAN", `kept way out onto ${fmt(e.block)} isn't one warp from here now${e.fails >= EXIT_FAILS ? ", forgotten" : ""}`);
    return null;
  }

  // a fall or a stall on a walk: remembered for the lobby, and once it's a spot to keep out of, the kept routes and
  // walks through it are dropped (zones.vet) and no route through it is kept again
  function snagAt(at, why) {
    // nor at the goal: a slip off the den roof once there would bar the claim spot (11-12 goblin)
    if (flat(at, t.executed[0]) < SNAG_START_CLEAR || d3(at, opts.walk) < SNAG_GOAL_CLEAR) return;
    const k = zones.learnSnag(at, why);
    if (!k.fresh) {
      if (!k.on) log("PLAN", `walk ${why} ${fmt(at)} (${k.hits}x this lobby), kept out of if it happens again`);
      return;
    }
    log("PLAN", `walks ${why} ${fmt(at)} ${k.hits}x this lobby: keeping out of it, kept routes through it are dropped`);
    refreshZones(true);
    forgetPaths();
  }

  function walkedClean(sg) {
    const n = zones.passSnags(sg.nodes, sg.startP || sg.nodes[0]);
    if (!n) return;
    log("PLAN", `walked cleanly through ${n} spot(s) kept out of before: open again`);
    refreshZones(true);
  }

  function stuckFail(sg, p) {
    const why = `not ${STUCK_RADIUS} from (${sg.moved.p.x.toFixed(1)}, ${sg.moved.p.y.toFixed(1)}, ${sg.moved.p.z.toFixed(1)}) in ${SEG_STUCK_MS / 1000}s`;
    // a walk restarted after a grapple hop starts wherever the hop left us: a stall there is the hop's, not the spot's
    if (sg.hopAt && Date.now() - sg.hopAt < HOP_STALL_GRACE_MS) log("PLAN", `walk stalled at ${fmt(p)} right after a grapple hop: not learned as a spot to keep out of`);
    else snagAt(p, "stalled at");
    if (d3(p, sg.moved.p) >= FROZEN) return fail(why);
    t.frozenN = t.frozen && d3(t.frozen, p) < FROZEN ? t.frozenN + 1 : 1;
    t.frozen = { x: p.x, y: p.y, z: p.z };
    t.frozenWalkAt = { x: p.x, y: p.y, z: p.z, at: Date.now() };
    const res = fail(why);
    if (t.frozenN >= 2 && (t.nudges || 0) < NUDGES) startNudge(p);
    return res;
  }

  const NUDGE_ONTO = 3;
  const NUDGE_FALL_MS = 5000;

  function startNudge(p, toward) {
    t.nudges = (t.nudges || 0) + 1;
    const back = toward ? null : TRAIL.slice().reverse().find((n) => d3(n, p) >= 2 && d3(n, p) <= 12);
    const k = t.nudges * 2.1;
    const aim = toward || back || { x: p.x + Math.cos(k) * 4, y: p.y, z: p.z + Math.sin(k) * 4 };
    rotation.generalRotateToVec(aim.x, aim.y + 1.6, aim.z);
    t.mode = "nudge";
    t.nudge = { at: Date.now(), from: { x: p.x, y: p.y, z: p.z }, toward: toward || null };
    if (!toward && t.frozenN >= 2) log("ROUTE", `frozen at ${fmt(p)} for the ${t.frozenN === 2 ? "second" : `${t.frozenN}th`} walk: jumping toward ${fmt(aim)}${back ? " (where we came from)" : ""} to get loose`);
    else log("ROUTE", `nudge ${t.nudges}/${NUDGES} from ${fmt(p)}: jumping toward ${fmt(aim)}${back ? " (where we came from)" : ""}`);
  }

  function nudgeTick() {
    const e = Date.now() - t.nudge.at;
    // jump only once we face it, released once airborne (polinex: a held jump is a real jump, player.jump() isn't)
    player.setKey("forward", e > NUDGE_TURN_MS);
    player.setKey("jump", e > NUDGE_TURN_MS && e < NUDGE_TURN_MS + 250 && player.onGround());
    if (e < NUDGE_MS) return "moving";
    player.setKey("forward", false);
    player.setKey("jump", false);
    rotation.generalStopRotation();
    player.resetWASD();
    log("ROUTE", `nudge done: ${d3(player.pos(), t.nudge.from).toFixed(1)} from where we were frozen`);
    // a jump onto an IT hop's landing that got there carries the route on: re-planning after it cost 1.5-3s a time
    // (11-18 22:08 precursor, 22:00 bal, 22:12 jungle: each landed a block low and off, jumped on, then planned afresh)
    const onto = t.nudge.toward, q = player.pos();
    // a jump that drops us off the edge is a fall: the next round waits to land, then warps back up if it's deep
    // (11-19 22:03 bal: jumped toward an IT landing 2.2 off, fell 16 into a pocket, 19s of no route, twice)
    t.nudgeFrom = { ...t.nudge.from, at: Date.now() };
    if (!player.onGround()) t.fellAt = Date.now();
    t.nudge = null;
    if (onto && t.route && d3(q, onto) <= NUDGE_ONTO) {
      log("ROUTE", `on the landing after the jump (${d3(q, onto).toFixed(1)} off), carrying the route on`);
      t.mode = "run";
      return advance();
    }
    t.mode = "plan";
    return "moving";
  }

  // landed well under where the jump began: whatever route came next is dropped, the round warps back up first
  function nudgeFell() {
    const f = t.nudgeFrom, p = player.pos();
    t.nudgeFrom = null;
    log("PLAN", `fell ${(f.y - p.y).toFixed(0)} off the jump from ${fmt(f)}: warping back up first`);
    if (t.planner) {
      pathq.cancel(owner);
      t.planner = null;
    }
    release();
    t.route = null;
    t.next = null;
    t.fellFrom = f;
    t.mode = "plan";
  }

  function startCreep() {
    const p = player.pos(), s = opts.walk;
    if ((t.creeps || 0) >= CREEPS || flat(p, s) > CREEP_RANGE || Math.abs(p.y - s.y) > CREEP_DY || !player.onGround()) return false;
    t.creeps = (t.creeps || 0) + 1;
    pathq.cancel(owner);
    t.planner = null;
    stopMoving();
    rotation.generalRotateToVec(s.x, p.y + 1.6, s.z);
    t.next = null;
    t.mode = "creep";
    t.creep = { at: Date.now(), best: flat(p, s) };
    return true;
  }

  function endCreep() {
    player.setKey("forward", false);
    player.setKey("sneak", false);
    t.creep = null;
  }

  function creepTick() {
    const c = t.creep, d = flat(player.pos(), opts.walk), e = Date.now() - c.at;
    player.setKey("sneak", true);
    player.setKey("forward", e > NUDGE_TURN_MS);
    // walking away from it means something's in the way: back to planning
    if (e < CREEP_MS && d > CREEP_STOP && d <= c.best + 0.3) {
      c.best = Math.min(c.best, d);
      return "moving";
    }
    endCreep();
    stopMoving();
    log("ROUTE", `creep ${t.creeps}/${CREEPS} over at ${fmt(player.pos())}, ${opts.distance().toFixed(1)} out`);
    t.mode = "plan";
    return "moving";
  }

  function stopMoving() {
    if (hops) hops.stop();
    nav.stop();
    etherwarp.stop();
    transmission.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    if (t && t.castEdging) {
      player.setKey("sneak", false);
      t.castEdging = false;
    }
    player.resetWASD();
  }

  function release(keepSneak) {
    pathq.cancel(owner);
    if (t) t.planner = null;
    if (t && t.sneakHeld && !keepSneak) {
      player.setKey("sneak", false);
      t.sneakHeld = false;
    }
    dropPrefetch();
    stopMoving();
  }

  function dropPrefetch() {
    if (!t || !t.prefetch) return;
    t.prefetch.job.cancel();
    t.prefetch = null;
  }

  function startPrefetch(route) {
    dropPrefetch();
    if (route.final || route.kind === "bare" || !terrain.keep(log)) return;
    const end = route.nodes[route.nodes.length - 1];
    const from = { x: end.x, y: end.y, z: end.z };
    const goal = coarseGoal(from);
    if (cachedPath(from, goal)) return;
    const job = terrain.search(from, goal, avoidWalk, log);
    if (job) t.prefetch = { job, began: Date.now(), from, goal };
  }

  function stepPrefetch() {
    const pf = t.prefetch;
    let res = pf.job.step(IDLE_SLICE_MS);
    if (!res && Date.now() - pf.began > PREFETCH_MAX_MS) {
      pf.job.stop();
      res = pf.job.step(0);
    }
    if (!res) return;
    t.prefetch = null;
    log("TERRAIN", `searched ahead from where this leg ends ${fmt(pf.from)}: ${res.reached ? "reached the goal" : "as close as the recorded blocks go"}, ${res.nodes.length} steps, ${res.expanded} looked at in ${Date.now() - pf.began}ms`);
    if (t.route && t.route.label === SEARCH_LEG) notePocket(pf.from, pf.goal, res);
    if (res.nodes.length) keepPath({ nodes: res.nodes, reached: res.reached, at: Date.now() }, pf.goal);
  }

  // inside a no-cast zone: drop every item use and keep teleport items out of hand. the slot we swapped from comes
  // back once we're out, unless something else changed it since
  function climbAhead() {
    const sg = t && t.mode === "run" && t.route && t.route.segs[t.seg];
    if (!sg || sg.kind !== "walk" || !sg.startedAt) return null;
    const p = player.pos();
    return sg.nodes.some((n) => flat(n, p) <= CLIMB_AHEAD && Math.abs(n.y - p.y) > CLIMB_DY) ? sg.nodes : null;
  }

  function guardZone() {
    const zn = t ? castBlocked(player.pos()) : null;
    const climb = zn ? null : climbAhead();
    if (climb && !t.climbDrop) Object.assign(t, { climbFrom: droppedUses, tunnelFrom: tunnelUses });
    if (!climb && t && t.climbDrop && (droppedUses > t.climbFrom || tunnelUses > t.tunnelFrom)) {
      log("TRAVEL", `on a climb: ${tunnelUses - t.tunnelFrom} instant transmission use(s) through a free tunnel onto the walk, ${droppedUses - t.climbFrom} dropped`);
    }
    if (t) t.climbDrop = !!climb;
    climbWalk = climb;
    dropUses = (!!zn || !!climb) && !(hops && hops.active());
    if (!zn) {
      if (t && t.handFrom !== undefined && player.heldItemSlot() === t.handSlot) player.setHeldItemSlot(t.handFrom);
      if (t) t.handFrom = undefined;
      return;
    }
    if (droppedUses > t.droppedLogged && t.ticks % 20 === 0) {
      log("TRAVEL", `dropped ${droppedUses - t.droppedLogged} item use(s) inside ${zn.name}`);
      t.droppedLogged = droppedUses;
    }
    if (t.handFrom !== undefined) return;
    const it = player.itemInfo(player.heldItemSlot());
    const text = it ? [it.id || "", util.stripColor(it.name || "")].join(" | ") : "";
    if (player.heldItemSlot() !== player.etherwarpSlot() && !TELEPORT.test(text)) return;
    const slot = harmlessSlot();
    if (slot < 0) return;
    t.handFrom = player.heldItemSlot();
    t.handSlot = slot;
    player.setHeldItemSlot(slot);
    log("TRAVEL", `holding hotbar slot ${slot + 1} instead of the teleport item inside ${zn.name}`);
  }

  function guardInstant() {
    const p = player.pos();
    const near = t.zones.reduce((m, zn) => (zn.noVia ? m : Math.min(m, zones.distance(zn, p))), Infinity);
    if (near <= IT_GUARD) itOff(owner, true, log, `${near.toFixed(0)} from a zone`);
    else if (near > IT_RELEASE) itOff(owner, false, log, `${near === Infinity ? "no zone" : `${near.toFixed(0)} from the nearest zone`}`);
  }

