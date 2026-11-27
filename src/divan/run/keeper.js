  function warpable(x, y, z) {
    return !NOT_FULL_BLOCK.test(world.blockAt(x, y, z)) && world.isSolid({ x, y, z }) && !world.isSolid({ x, y: y + 1, z }) && !world.isSolid({ x, y: y + 2, z });
  }

  // nearest warpable block to `p` within LANDING_SEARCH, at the same height first
  function warpableNear(p) {
    for (let r = 0; r <= LANDING_SEARCH; r++) for (const dy of [0, -1, 1, -2, 2]) for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
      if (warpable(p.x + dx, p.y + dy, p.z + dz)) return { x: p.x + dx, y: p.y + dy, z: p.z + dz };
    }
    return null;
  }

  // full blocks inside the mines for the planner, best first; empty until the mines load
  function divanLandings() {
    const c = run.center, out = [], keys = new Set();
    const add = (b) => {
      if (!b || b.y + 1 < minFeetY() || keys.has(solver.key(b))) return;
      keys.add(solver.key(b));
      out.push(b);
    };
    const p = player.pos();
    const nearest = (a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z);
    // nearest first: 15:20 the far side's keeper led the list from the west roof, out of the planner's range
    const floor = TYPES.map((type) => solver.keeperSpot(c, type)).map((k) => warpableNear({ x: k.x, y: k.y - 1, z: k.z }));
    floor.push(warpableNear({ x: c.x, y: c.y - 1, z: c.z }));
    floor.filter(Boolean).sort(nearest).forEach(add);
    solver.treasureBlocks(c)
      .filter((b) => warpable(b.x, b.y, b.z))
      .sort(nearest)
      .forEach(add);
    return out.slice(0, MAX_LANDINGS);
  }

  // ---------------------------------------------------------------------------------------------------------
  function findKeeper(type) {
    const re = new RegExp(`keeper of ${type}`, "i");
    const expect = solver.keeperSpot(run.center, type);
    let best = null;
    for (const e of entity.near(KEEPER_SEARCH)) {
      if (e.player || !re.test(util.stripColor(e.name || ""))) continue;
      if (flatDist(e, expect) > 6) continue;
      // nametag stand floats above the body, so the lowest match is where to walk and click
      if (!best || e.y < best.y) best = e;
    }
    return best;
  }

  // the roof behind emerald and gold is ~7 up and within flat reach (10-22 16:59, 19:03, 19:20; 10-21 05:55)
  const offKeeperFloor = (below) => below > KEEPER_FLOOR_SLACK || -below > KEEPER_ABOVE_SLACK;
  const offFloorWhere = (below) => `${Math.abs(below).toFixed(1)} ${below > 0 ? "below" : "above"}`;

  // walk up onto the keeper's floor (or down off the roof above him), then etherwarp onto a block beside him if the
  // walk ends still off it
  function climbToKeeper(type, spot, below) {
    const c = run.climb;
    if (!offKeeperFloor(below) && player.onGround()) {
      tracer.log("KEEPER", `back on the Keeper of ${type}'s floor at ${fmt(player.pos())} (${c.mode})`);
      walker.stop();
      stopWarps();
      run.climb = null;
      return;
    }
    if (elapsed() > KEEPER_WALK_TIMEOUT_MS || c.mode === "stuck" || c.mode === "warped") return finish(false, `stuck ${offFloorWhere(below)} the Keeper of ${type}'s floor`);
    if (c.mode === "walk") {
      if (!c.at) {
        c.at = Date.now();
        // his own column ends on the roof again when you're above it, so the way down aims beside him
        const stand = below < 0 && keeperFloorStand(spot);
        const target = stand ? { x: stand.x + 0.5, y: stand.y + 1, z: stand.z + 0.5 } : { x: spot.x, y: spot.y, z: spot.z };
        const started = walk(target, { arrivalRange: KEEPER_CLIMB_RANGE, endLook: { x: spot.x, y: spot.y + 1.5, z: spot.z } });
        tracer.log("KEEPER", `walking ${below > 0 ? "up to" : "down off the roof to"} the Keeper of ${type}'s floor at ${fmt(target)}, started=${started}`);
        if (started) return;
      } else if (!walkFailed() && !walkDone() && Date.now() - c.at < KEEPER_CLIMB_WALK_MS) {
        return;
      }
      walker.stop();
      const stand = keeperFloorStand(spot);
      if (!stand || player.etherwarpSlot() < 0) return finish(false, `stuck ${offFloorWhere(below)} the Keeper of ${type}'s floor, ${stand ? "no etherwarp item" : "no block beside him to warp onto"}`);
      c.mode = "warp";
      run.warpTarget = stand;
      // a via leg through another keeper's floor is a 70 block detour for a 2 block climb
      run.warp = { started: 0, viaTried: true };
    }
    const res = warpLeg(() => false);
    if (res === false) return;
    // landed still off the floor, or the planner gave up: the next tick ends it unless he's on the floor by then
    c.mode = res ? "warped" : "stuck";
  }

  // a full block on the keeper's floor next to him, so the warp doesn't land in his own column
  function keeperFloorStand(spot) {
    const p = player.pos(), fx = Math.floor(spot.x), fy = Math.floor(spot.y) - 1, fz = Math.floor(spot.z);
    let best = null;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const x = fx + dx, z = fz + dz;
        if ((!dx && !dz) || !standable(x, fy, z) || NOT_FULL_BLOCK.test(world.blockAt(x, fy, z))) continue;
        // open sky over it first (an IT or warp from afar aims onto it), and never one an IT leg lost this lobby
        const cost = Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) + (covered(x, fy, z) ? COVERED_COST : 0) + (lobbyItBad().has(blockKey({ x, y: fy, z })) ? 100 : 0);
        if (!best || cost < best.cost) best = { x, y: fy, z, cost };
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  // a block above his floor within 2 flat of him (not his own column) whose stand puts the eye in reach of his body
  function keeperRimStand(spot) {
    const p = player.pos(), fx = Math.floor(spot.x), fy = Math.floor(spot.y) - 1, fz = Math.floor(spot.z);
    const body = { x: fx + 0.5, y: fy + 1, z: fz + 0.5 };
    let best = null;
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        if (!dx && !dz) continue;
        for (let dy = 1; dy <= 3; dy++) {
          const x = fx + dx, y = fy + dy, z = fz + dz;
          if (!standable(x, y, z) || NOT_FULL_BLOCK.test(world.blockAt(x, y, z))) continue;
          const eye = { x: x + 0.5, y: y + 1 + 1.62, z: z + 0.5 };
          const c = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
          const n = { x: c(eye.x, body.x - BODY_HALF, body.x + BODY_HALF), y: c(eye.y, body.y, body.y + BODY_HEIGHT), z: c(eye.z, body.z - BODY_HALF, body.z + BODY_HALF) };
          if (Math.hypot(n.x - eye.x, n.y - eye.y, n.z - eye.z) > BODY_REACH - 0.3) continue;
          const cost = Math.hypot(dx, dz) + dy * 0.5 + Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) * 0.01;
          if (!best || cost < best.cost) best = { x, y, z, cost };
        }
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  // 10-25 20:22: no block under the crosshair with the chest in plain sight; the ray may have stopped on an entity
  function entityUnderCrosshair() {
    const e = entity.mouseOver();
    if (!e) return " (no entity either)";
    return ` (entity ${e.type} "${util.stripColor(e.name || "")}"${e.player ? " player" : ""} at ${e.x.toFixed(2)} ${e.y.toFixed(2)} ${e.z.toFixed(2)})`;
  }

  function nearestOnBody(k) {
    const e = world.eyePos();
    const c = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    return { x: c(e.x, k.x - BODY_HALF, k.x + BODY_HALF), y: c(e.y, k.y, k.y + BODY_HEIGHT), z: c(e.z, k.z - BODY_HALF, k.z + BODY_HALF) };
  }

  function bodyGap(k) {
    const e = world.eyePos(), n = nearestOnBody(k);
    return Math.hypot(n.x - e.x, n.y - e.y, n.z - e.z);
  }

  function crosshairOnKeeper(k) {
    const e = entity.mouseOver();
    if (!e) return false;
    const name = util.stripColor(e.name || "");
    if (e.id === k.id || /keeper of/i.test(name)) return true;
    // 11-14: another player stood at his spot and took three right clicks
    if (e.player && !NPC_NAME.test(name)) return false;
    // what's under the crosshair is never his nametag's id or name (0 of 1216 hand-ins 11-20..22): his body is its own entity
    return Math.hypot(e.x - k.x, e.z - k.z) < KEEPER_BODY_NEAR;
  }

  // the first look is polinex's own point; after a miss, a different point on his body each time
  function keeperAim(k) {
    const seen = run.giveMisses ? null : entity.visiblePointOn(k.id);
    if (seen) return seen;
    if (!run.giveMisses) return nearestOnBody(k);
    return { x: k.x + (Math.random() - 0.5) * 0.4, y: k.y + 0.5 + Math.random() * 1.2, z: k.z + (Math.random() - 0.5) * 0.4 };
  }

  function resetHunt(why) {
    // exclusions and readings only hold for one search: the next treasure can respawn on a spot just dug
    run.h = { phase: "settle", candidates: [], excluded: new Set(), revived: {}, revivedFrom: {}, history: [], startedAt: Date.now(), reads: 0, emptyReads: 0, digTries: 0, settled: 0 };
    if (why) tracer.log("HUNT", `new search (${why})`);
  }

  // ---------------------------------------------------------------------------------------------------------
  // in the mines already: straight to deciding, else the trip in
  function setOff() {
    if (atMines(run.center)) decide();
    else enter("travel");
  }

  // with Polinex Detector on, our own detector hunt is never a fallback (user 11-22): what used to hand the hunt to us
  // ends the divan run instead, saying why. off (or switched off mid-run): our hunt as before
  const nativeOnly = () => !!(options.nativeDetector && options.nativeDetector());
  function noHunt(why) {
    if (nativeOnly()) {
      tracer.log("WARN", `Polinex Detector: ${why}; not hunting with our own detector (Polinex Detector is on), ending the run`);
      return finish(false, `Polinex Detector: ${why}`);
    }
    tracer.log("WARN", `${why}: hunting with our own detector`);
    run.nativeOff = true;
    return enter("hunt");
  }

