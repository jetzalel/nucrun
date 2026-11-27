  function floorPoint() {
    return { x: run.center.x, y: run.center.y + FLOOR_DY, z: run.center.z };
  }

  // not a chest: 04:27 picked the treasure chest's top as a stand spot and four etherwarps onto it never went
  function standable(x, y, z) {
    return world.isSolid({ x, y, z }) && !/chest/.test(world.blockAt(x, y, z)) && !world.isSolid({ x, y: y + 1, z }) && !world.isSolid({ x, y: y + 2, z });
  }

  // a floor block near `point` with room to stand, closest to you; null if none is loaded
  // (nearly) every side at feet height is solid: a pit no walk leaves
  function boxedIn(p) {
    const x = Math.floor(p.x), y = Math.floor(p.y + 0.01), z = Math.floor(p.z);
    // 3 of 4: one side of the 11-04 emerald pit didn't read solid and the 4-side check never fired
    return [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => world.isSolid({ x: x + dx, y, z: z + dz })).length >= 3;
  }

  // the nearest floor above the pit's floor to cast out onto, toward the mines' middle on a tie
  function rimOut(p) {
    const fx = Math.floor(p.x), fy = Math.floor(p.y + 0.01), fz = Math.floor(p.z);
    let best = null;
    for (let dx = -BOX_OUT_RADIUS; dx <= BOX_OUT_RADIUS; dx++) {
      for (let dz = -BOX_OUT_RADIUS; dz <= BOX_OUT_RADIUS; dz++) {
        if (!dx && !dz) continue;
        for (let dy = 0; dy <= 3; dy++) {
          const x = fx + dx, y = fy + dy, z = fz + dz;
          if (!standable(x, y, z) || boxedIn({ x: x + 0.5, y: y + 1, z: z + 0.5 })) continue;
          const cost = Math.hypot(dx, dz) + Math.hypot(x + 0.5 - run.center.x, z + 0.5 - run.center.z) * 0.01;
          if (!best || cost < best.cost) best = { x, y, z, cost };
          break;
        }
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  // one tick of a step-off (keys forward toward the middle) or of casts out (run.stepOff.rim / .casts): true while
  // under way, false once done (keys and etherwarp let go)
  function stepOffTick() {
    const casts = run.stepOff.casts;
    if (casts) {
      const c = casts[run.stepOff.i];
      if (c && Date.now() < run.stepOff.until && !etherwarp.etherwarpTo(c.x, c.y, c.z)) return true;
      etherwarp.stop();
      const from = run.stepOff.from;
      if (c && Math.hypot(player.x() - from.x, player.y() - from.y, player.z() - from.z) < 1.5 && run.stepOff.i + 1 < casts.length) {
        run.stepOff.i++;
        run.stepOff.until = Date.now() + ESCAPE_CAST_MS;
        tracer.log("KEEPER", `cast onto ${fmtB(c)} didn't move us, trying ${fmtB(casts[run.stepOff.i])}`);
        return true;
      }
    }
    const out = run.stepOff.rim;
    if (out && Date.now() < run.stepOff.until && !etherwarp.etherwarpTo(out.x, out.y, out.z)) return true;
    if (out) etherwarp.stop();
    if (!out && !casts && Date.now() < run.stepOff.until) {
      player.setKey("forward", true);
      return true;
    }
    player.resetWASD();
    run.stepOff = null;
    return false;
  }

  // casts straight out toward `target` (a support block) if none tried for `key` yet: true when started
  function castOut(key, target, why) {
    if (run.escaped === key || player.etherwarpSlot() < 0) return false;
    const casts = escapeCasts(target);
    if (!casts.length) return false;
    run.escaped = key;
    walker.stop();
    stopWarps();
    releaseControls();
    run.stepOff = { casts, i: 0, until: Date.now() + ESCAPE_CAST_MS, from: player.pos() };
    tracer.log("KEEPER", `${why}: casting straight out, onto ${casts.map(fmtB).join(", then ")}`);
    return true;
  }

  // straight casts to get out of somewhere neither planner starts from: the leg's own landing first (it may be in
  // sight), then floors up to 4 above us within ESCAPE_RADIUS, nearest first
  function escapeCasts(target) {
    const p = player.pos(), fx = Math.floor(p.x), fy = Math.floor(p.y + 0.01), fz = Math.floor(p.z);
    const out = [];
    if (target && Math.hypot(target.x + 0.5 - p.x, target.y + 1 - p.y, target.z + 0.5 - p.z) <= 55) out.push({ x: target.x, y: target.y, z: target.z, d: -1 });
    for (let dx = -ESCAPE_RADIUS; dx <= ESCAPE_RADIUS; dx++) {
      for (let dz = -ESCAPE_RADIUS; dz <= ESCAPE_RADIUS; dz++) {
        if (Math.abs(dx) + Math.abs(dz) < 2) continue;
        for (let dy = 4; dy >= 0; dy--) {
          const x = fx + dx, y = fy + dy, z = fz + dz;
          if (!standable(x, y, z) || NOT_FULL_BLOCK.test(world.blockAt(x, y, z))) continue;
          out.push({ x, y, z, d: Math.hypot(dx, dz) - dy * 0.3 });
          break;
        }
      }
    }
    // down a pit the far landing is out of sight (03:25: each far cast failed 1.5s, the rim one worked): rim first
    const pit = boxedIn(p);
    return out.sort((a, b) => (pit ? (a.d < 0) - (b.d < 0) : 0) || a.d - b.d).slice(0, ESCAPE_TRIES);
  }

  function pickStand(point, radius) {
    const p = player.pos();
    let best = null;
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (const dy of [0, -1, 1, -2, 2, -3, 3]) {
          const x = point.x + dx, y = point.y + dy, z = point.z + dz;
          if (!standable(x, y, z)) continue;
          const cost = Math.hypot(dx, dz) * 2 + Math.abs(dy) + Math.hypot(x + 0.5 - p.x, z + 0.5 - p.z) * 0.1;
          if (!best || cost < best.cost) best = { x, y, z, cost };
          break;
        }
      }
    }
    return best && { x: best.x, y: best.y, z: best.z };
  }

  function inMines() {
    const f = floorPoint();
    const y = player.y();
    return flatDist(player.pos(), f) <= MINES_RADIUS && y >= run.center.y - MINES_BELOW && y <= run.center.y + MINES_ABOVE;
  }

  // the hollows sub-zone shows on the sidebar (⏣ Mines of Divan), the tab "Area:" may only say Crystal Hollows;
  // nothing readable counts as inside so a missing sidebar never blocks the run
  function areaLine() {
    const side = Array.from(skyblock.scoreboard() || []).find((l) => /⏣|ф/.test(l));
    return (side || skyblock.area() || "").trim();
  }
  const divanOnSidebar = () => Array.from(skyblock.scoreboard() || []).some((l) => DIVAN_AREA.test(l));
  // the sidebar's area runs well past the building: 15:40 it read Mines of Divan 70 out on the north-west slope. a
  // scanner estimate can be off by more than that, so only a keeper-measured centre caps it
  const atMines = (c) => {
    const d = flatDist(player.pos(), c);
    const capped = (c.from === "keepers" || c.from === "restored") && d > ARRIVE_SIDEBAR_FLAT;
    // 11-06: a kept route ending in the cave at y 62 under the floor counted as here, so the sidebar never said divan
    const underFloor = player.y() < minFeetY() - BELOW_FLOOR_SLACK;
    return player.onGround() && inMines() && !capped && !underFloor && (divanOnSidebar() || d <= ARRIVE_FLAT);
  };

  function inDivanArea() {
    const side = Array.from(skyblock.scoreboard() || []);
    if (!side.length && !skyblock.area()) return true;
    return side.some((l) => DIVAN_AREA.test(l)) || DIVAN_AREA.test(skyblock.area() || "");
  }
  const minFeetY = () => Math.min(run.center.y + MIN_FEET_DY, run.readFloorY);
  // the detector is reading right here, on the ground: this height is inside the mines whatever the floor estimate says
  // (the estimate was 68 and the chest at 67 went unclicked)
  function readsHere() {
    const r = tracer.reading();
    return !!r && player.onGround() && Date.now() - r.ms <= INSIDE_READ_MS && (!r.pos || Math.abs(r.pos.y - player.y()) < 0.5);
  }

  // a treasure chest only spawns inside the mines, so feet level with it are in too. 04:26: floor 70 from the centre,
  // chest at 69, every spot with sight of it was dropped and it stood on a ledge 4.5 off, out of reach, five times
  function learnChestFloor(chest) {
    if (!chest || chest.y <= run.badFloorY || chest.y >= minFeetY()) return false;
    run.readFloorY = chest.y;
    tracer.log("HUNT", `chest at ${fmtB(chest)}, floor now ${minFeetY()} (centre offset gave ${run.center.y + MIN_FEET_DY})`);
    return true;
  }

  // the detector only reads inside the area, so a fresh reading on the ground proves that floor is in.
  // the fixed centre offset was 2 too high once (feet 66 read fine, the chest was clickable from under it)
  // a reading right after a drop can still be from the height above (read at feet 65 on landing, 65 was outside)
  function learnFloor() {
    const y = Math.floor(player.y() + 0.01);
    if (!player.onGround()) run.groundY = null;
    else if (run.groundY !== y) {
      run.groundY = y;
      run.groundSince = Date.now();
    }
    const r = tracer.reading();
    if (!r || r === run.floorReading || run.groundY === null || Date.now() - r.ms > FLOOR_READ_FRESH_MS) return;
    run.floorReading = r;
    if (r.ms - run.groundSince < FLOOR_SETTLE_MS || y <= run.badFloorY || y >= minFeetY()) return;
    run.readFloorY = y;
    tracer.log("HUNT", `detector read at feet y ${y}, floor now ${minFeetY()} (centre offset gave ${run.center.y + MIN_FEET_DY})`);
  }

  // the block under your feet; nav.distances and etherwarp.canReach both work in support-block coordinates
  function supportBlock() {
    const p = player.pos();
    return { x: Math.floor(p.x), y: Math.floor(p.y - 0.2), z: Math.floor(p.z) };
  }

  // closest stand spot to `b` that you can get to: walkable first, then direct etherwarp sight, then the full planner
  // with `wantSight`, spots whose eye can reach `b` over a clear line rank first (the treasure chest gets clicked from there)
  // the candidates are cheap block checks; their walk prices come off the game thread (see moveTo / HUNT.price)
  function reachCands(b, radius, wantSight, minFlat, avoid) {
    const cands = [];
    for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) for (let dy = -REACH_DY; dy <= REACH_DY; dy++) {
      const x = b.x + dx, y = b.y + dy, z = b.z + dz;
      if (y + 1 < minFeetY() || !standable(x, y, z) || Math.hypot(dx, dz) < (minFlat || 0) || (avoid && avoid.has(`${x},${y},${z}`))) continue;
      let score = Math.hypot(dx, dz) + Math.abs(dy) * 0.5;
      if (wantSight) {
        const eye = { x: x + 0.5, y: y + 1 + EYE_HEIGHT, z: z + 0.5 };
        const sight = chestAims(b, eye).some((a) => Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z) <= CHEST_REACH - 0.3 && !blockedBy(eye, a, b));
        if (!sight) score += NO_SIGHT_PENALTY;
      }
      cands.push({ x, y, z, score });
    }
    if (!cands.length) return null;
    cands.sort((a, c) => a.score - c.score);
    return cands.slice(0, REACH_CANDIDATES);
  }

  // a direct etherwarp onto a warpable spot in sight, when warps are preferred; null otherwise
  function warpReach(top, t0) {
    if (player.etherwarpSlot() < 0) return null;
    const warp = top.find((c) => warpable(c.x, c.y, c.z) && etherwarp.canReach(c.x, c.y, c.z));
    return warp ? { stand: warp, how: "warp", note: `etherwarp hunt, ${warp.score.toFixed(1)} from the goal, ${top.length} spots checked in ${Date.now() - t0}ms` } : null;
  }

  // the stand spot from the walk prices (null: unpriced, nothing counts as walkable)
  function pickReach(top, costs, noWalk, t0) {
    let best = null;
    if (costs) top.forEach((c, i) => {
      const cost = costs[i];
      if (cost < 0) return;
      const total = c.score * 4 + cost * REACH_COST_WEIGHT;
      if (!best || total < best.total) best = { ...c, total, cost };
    });
    if (best && !noWalk) return { stand: best, how: "walk", note: `walk cost ${best.cost}, ${best.score.toFixed(1)} from the goal, ${top.length} spots checked in ${Date.now() - t0}ms` };
    if (player.etherwarpSlot() < 0) {
      // no prices and no warps: the closest one is walked to and nav finds out
      if (!costs && !noWalk) return { stand: top[0], how: "walk", note: `walk prices unavailable, closest of ${top.length}` };
      return null;
    }
    const warp = top.find((c) => etherwarp.canReach(c.x, c.y, c.z));
    if (warp) return { stand: warp, how: "warp", note: `${costs ? `none walkable of ${top.length}` : "walk prices unavailable"}, ${warp.score.toFixed(1)} from the goal in etherwarp sight` };
    return { stand: top[0], how: "planner", note: `${costs ? "none walkable" : "walk prices unavailable"} or in etherwarp sight of ${top.length}` };
  }

