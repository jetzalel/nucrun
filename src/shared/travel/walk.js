  function walkSeg(sg, p) {
    const last = sg.nodes[sg.nodes.length - 1];
    const more = t.seg + 1 < t.route.segs.length;
    const dl = d3(p, last);
    const toWarp = more && t.route.segs[t.seg + 1].kind === "warp" && dl <= WARP_FROM_NEAR && Math.abs(p.y - last.y) <= WARP_FROM_DY;
    if (!sg.startedAt) {
      // a one-node start right before a warp, or a leg we're already at the end of
      if (dl <= NODE_REACHED && (more || sg.nodes.length === 1)) return advance();
      if (toWarp && sg.nodes.length <= 2) {
        log("ROUTE", `warping from here, ${dl.toFixed(1)} from where the route casts it`);
        return advance();
      }
      etherwarp.stop();
      if (t.route.mem) cutSpur(sg, p);
      let ok = false;
      try {
        nav.stop();
        ok = nav.followPath(walkNodes(sg.nodes));
      } catch (e) {
        log("WARN", `nav.followPath threw (${e})`);
      }
      sg.startedAt = Date.now();
      sg.moved = { p, at: Date.now() };
      sg.startP = p;
      log("ROUTE", `walking ${sg.nodes.length} nodes to ${fmt(last)}, ${dl.toFixed(1)} away, started=${ok}`);
      if (!ok) return fail("nav.followPath wouldn't take the walk");
      return "moving";
    }
    const hop = hops ? hops.tick(sg.nodes, p) : null;
    if (hop === "busy") return "moving";
    if (hop) return walkOnAfterHop(sg, hop === "landed" ? "grapple hop landed" : "grapple hop abandoned");
    if (dl <= (more ? NODE_REACHED : END_REACHED) || toWarp) {
      t.executed.push(...sg.nodes);
      walkedClean(sg);
      return advance();
    }
    // the next leg is ready and starts where this walk ends: carry straight on into it
    if (!more && t.next && dl <= NEXT_HANDOFF && d3(last, t.next.from) <= 1.5) {
      noteWalked();
      t.route = null;
      if (takeNext()) return "moving";
      t.mode = "plan";
      return "moving";
    }
    const settled = Date.now() - sg.startedAt > SEG_SETTLE_MS;
    if (settled && nav.failed()) return fail(`nav failed ${dl.toFixed(1)} from the walk's end`);
    if (settled && nav.finished()) {
      if (dl <= 3) {
        t.executed.push(...sg.nodes);
        walkedClean(sg);
        return advance();
      }
      return fail(`the walk stopped ${dl.toFixed(1)} short of its end`);
    }
    const dNow = opts.distance();
    if (dNow < t.routeBestD) {
      t.routeBestD = dNow;
      t.routeBestP = p;
    } else if (!t.route.longWay && dNow > t.routeBestD + TURN_BACK + (t.route.backoff || 0)) {
      const bp = t.routeBestP;
      if (zones.learnDeadEnd(bp)) {
        refreshZones(true);
        forgetPaths();
        log("PLAN", `dead end at ${fmt(bp)}: legs part way keep out of it for the lobby`);
      }
      return fail(`turned back (${dNow.toFixed(1)} from the goal, was ${t.routeBestD.toFixed(1)} at ${fmt(bp)})`);
    }
    const pin = cornerPin(sg, p);
    if (pin) {
      let ok = false;
      try {
        nav.stop();
        ok = nav.followPath(walkNodes(pin.nodes));
      } catch (e) {
        log("WARN", `nav.followPath threw (${e})`);
      }
      sg.moved = { p, at: Date.now() };
      log("ROUTE", `pinned on a corner at ${fmt(p)}: stepping round through ${fmt(pin.via)}, then the walk on (${pin.nodes.length - 2} nodes), started=${ok}`);
      return "moving";
    }
    if (!sg.kicked && Date.now() - sg.startedAt > START_KICK_MS && d3(p, sg.startP) < START_KICK) {
      sg.kicked = true;
      let at = 0;
      while (at < sg.nodes.length - 1 && d3(sg.nodes[at], p) <= NODE_REACHED) at++;
      const ahead = sg.nodes.slice(at);
      let ok = false;
      try {
        nav.stop();
        ok = nav.followPath(walkNodes(ahead));
      } catch (e) {
        log("WARN", `nav.followPath threw (${e})`);
      }
      sg.moved = { p, at: Date.now() };
      log("ROUTE", `walk hasn't left its start after ${START_KICK_MS / 1000}s: walking it again from its node ${at} (${ahead.length} nodes), started=${ok}`);
      return "moving";
    }
    const under = belowWalk(sg.nodes, p);
    if (under > FALL_DY) {
      const mem = t.route.mem;
      // off the walk right after a grapple hop let go is the hop's doing, not the walk's (19:04 jungle: twice at (360,
      // 103, 311), the spot was kept out of and every kept route in was dropped, the trips after planned afresh 17-21s)
      if (sg.hopAt && Date.now() - sg.hopAt < HOP_STALL_GRACE_MS) {
        t.fellFrom = sg.nodes.reduce((b, n) => (flat(n, p) < flat(b, p) ? n : b));
        t.fellAt = Date.now();
        log("PLAN", `fell ${under.toFixed(0)} under the walk right after a grapple hop: the route and the spot aren't blamed`);
        return fail(`fell ${under.toFixed(0)} under the walk after a grapple hop`, true);
      }
      // a kept walk that climbs off its fall: the next replay climbs the same way and falls again (11-22 a user's den
      // trip, walked into the hole under the roof twice), so it goes on the first fall
      const ns = sg.nodes, climbs = ns.length > 1 && (ns[ns.length - 1].y - ns[0].y > KEEP_WALK_RISE || ns.some((n, i) => i && unwalked(ns[i - 1], n)));
      if (mem && ((mem.falls = (mem.falls || 0) + 1) >= FALLS_TO_FORGET || climbs)) {
        routemem.forget(mem);
        log("PLAN", `kept route forgotten: dropped us off its walk ${mem.falls} time(s)${climbs && mem.falls < FALLS_TO_FORGET ? ", a walk that climbs" : ""}`);
      }
      // the walk node we fell from: the next round warps back up onto it first, rather than plan on from the bottom
      t.fellFrom = sg.nodes.reduce((b, n) => (flat(n, p) < flat(b, p) ? n : b));
      t.fellAt = Date.now();
      snagAt(t.fellFrom, "fell off at");
      // set aside, not dropped: the follower slipped off an edge, the route is fine once we're back up on it (23:25
      // divan: its kept 10.4s route was forgotten on a fall by the nucleus, the trip then took 93s)
      return fail(`fell ${under.toFixed(0)} under the walk`, true);
    }
    const off = offRoute(sg.nodes, p);
    if (off <= OFF_ROUTE) sg.offAt = 0;
    else if (!sg.offAt) sg.offAt = Date.now();
    else if (Date.now() - sg.offAt > OFF_ROUTE_MS) {
      const closing = Date.now() - t.progressAt < OFF_ROUTE_CLOSING_MS;
      return fail(`${off.toFixed(1)} off the route${closing && t.route.mem ? ", still getting closer" : ""}`, closing && !!t.route.mem);
    }
    const loop = loopedAt(sg, p);
    if (loop) return loopFail(loop);
    if (d3(p, sg.moved.p) > STUCK_RADIUS) sg.moved = { p, at: Date.now() };
    else if (Date.now() - sg.moved.at > SEG_STUCK_MS) return stuckFail(sg, p);
    return "moving";
  }

  // level, loaded, solid floor and two air the whole way, as wide as us
  function openWalk(a, b) {
    const len = flat(a, b), fy = Math.floor(a.y + 0.01);
    if (Math.abs(a.y - b.y) > 0.1 || len < 0.5) return false;
    const ux = (b.x - a.x) / len, uz = (b.z - a.z) / len;
    for (let s = 0; s <= len; s += 0.5) {
      for (const w of [-0.4, 0.4]) {
        const c = { x: Math.floor(a.x + ux * s - uz * w), y: fy, z: Math.floor(a.z + uz * s + ux * w) };
        const floor = { x: c.x, y: fy - 1, z: c.z };
        if (unloaded(floor) || !world.isSolid(floor) || !isFloor(world.blockAt(floor.x, floor.y, floor.z))) return false;
        for (const up of [0, 1]) {
          const id = world.blockAt(c.x, fy + up, c.z);
          if (blocked({ ...c, y: fy + up }) || /lava|water|fire|web/.test(id)) return false;
        }
      }
    }
    return true;
  }

  function cutSpur(sg, p) {
    const pts = [{ x: p.x, y: p.y, z: p.z, s: 0, i: -1 }];
    sg.nodes.forEach((n, i) => {
      const a = pts[pts.length - 1], d = d3(a, n), steps = Math.max(1, Math.ceil(d / SPUR_STEP));
      for (let k = 1; k <= steps; k++) pts.push({ x: a.x + ((n.x - a.x) * k) / steps, y: a.y + ((n.y - a.y) * k) / steps, z: a.z + ((n.z - a.z) * k) / steps, s: a.s + (d * k) / steps, i });
    });
    const cuts = [];
    for (let a = 0; a < pts.length; a++) {
      for (let b = a + 2; b < pts.length && pts[b].s - pts[a].s <= SPUR_ARC; b++) {
        const arc = pts[b].s - pts[a].s;
        if (arc < SPUR_SAVE || Math.abs(pts[a].y - pts[b].y) > 0.1) continue;
        const d = flat(pts[a], pts[b]);
        if (d <= SPUR_CHORD && arc - d >= SPUR_SAVE && arc >= 2 * d) cuts.push({ a, b, save: arc - d });
      }
    }
    cuts.sort((x, y) => y.save - x.save);
    // neighbours of a cut that isn't open aren't either, mostly
    const tried = [];
    for (const c of cuts) {
      if (tried.length >= SPUR_CHECKS) break;
      if (tried.some((q) => Math.abs(q.a - c.a) + Math.abs(q.b - c.b) < 2)) continue;
      tried.push(c);
      const A = pts[c.a], B = pts[c.b], end = { x: B.x, y: B.y, z: B.z, type: "WALK" };
      if (!openWalk(A, B) || zones.vet([end], t.zones, A)) continue;
      const head = sg.nodes.slice(0, Math.max(0, A.i));
      if (c.a) head.push({ x: A.x, y: A.y, z: A.z, type: "WALK" });
      sg.nodes = [...head, end, ...sg.nodes.slice(B.i)];
      log("ROUTE", `kept walk goes into a dead end and back: straight from ${fmt(A)} to ${fmt(B)}, ${c.save.toFixed(0)} blocks less`);
      return;
    }
  }

  // still for PIN_MS on the ground with the next node more than a block off: our block's middle, then the open block
  // beside it that gets nearest that node (no diagonal past a solid side), then the walk ahead; null otherwise
  function cornerPin(sg, p) {
    const now = Date.now();
    if (!sg.pinAt || d3(p, sg.pinP) > PIN_STILL) {
      sg.pinAt = now;
      sg.pinP = p;
      return null;
    }
    if (now - sg.pinAt < PIN_MS || now - sg.startedAt < PIN_MS || (sg.pins || 0) >= PIN_MAX || !player.onGround()) return null;
    let at = sg.nodes.reduce((b, n, i) => (flat(n, p) < flat(sg.nodes[b], p) ? i : b), 0);
    while (at < sg.nodes.length - 1 && (flat(sg.nodes[at], p) <= NODE_REACHED || flat(sg.nodes[at], sg.nodes[sg.nodes.length - 1]) > flat(p, sg.nodes[sg.nodes.length - 1]))) at++;
    const next = sg.nodes[at];
    if (flat(next, p) <= 1.5) return null;
    const cur = { x: Math.floor(p.x), y: Math.floor(p.y + 0.01), z: Math.floor(p.z) };
    const open = (x, z) => !blocked({ x, y: cur.y, z }) && !blocked({ x, y: cur.y + 1, z }) && world.isSolid({ x, y: cur.y - 1, z });
    const mid = (x, z) => ({ x: x + 0.5, y: cur.y, z: z + 0.5 });
    const here = mid(cur.x, cur.z);
    let best = null;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      if (!open(cur.x + dx, cur.z + dz)) continue;
      if (dx && dz && (!open(cur.x + dx, cur.z) || !open(cur.x, cur.z + dz))) continue;
      const c = mid(cur.x + dx, cur.z + dz), gain = flat(here, next) - flat(c, next);
      if (gain > 0.5 && (!best || gain > best.gain)) best = { c, gain };
    }
    sg.pinAt = now;
    if (!best) return null;
    sg.pins = (sg.pins || 0) + 1;
    t.acct.pins = (t.acct.pins || 0) + 1;
    return { via: best.c, nodes: [here, best.c, ...sg.nodes.slice(at)] };
  }

  // the spot the walk keeps coming back over, or null: samples every LOOP_SAMPLE_MS over the last LOOP_WINDOW_MS
  function loopedAt(sg, p) {
    const now = Date.now(), d = opts.distance();
    const trail = sg.trail || (sg.trail = []);
    if (trail.length && now - trail[trail.length - 1].at < LOOP_SAMPLE_MS) return null;
    trail.push({ x: p.x, y: p.y, z: p.z, at: now, d });
    while (trail.length && now - trail[0].at > LOOP_WINDOW_MS) trail.shift();
    if (now - trail[0].at < LOOP_SPAN_MS) return null;
    // a lap swings closer and further every time: progress is a new best in the later half of the window
    const split = (trail[0].at + now) / 2;
    const best = (pick) => Math.min(...trail.filter(pick).map((q) => q.d));
    if (best((q) => q.at < split) - best((q) => q.at >= split) > LOOP_GAIN) return null;
    let returns = 0, away = false;
    for (const q of trail) {
      const dq = d3(q, p);
      if (dq > STUCK_RADIUS) away = true;
      else if (away && dq <= LOOP_NEAR) {
        returns++;
        away = false;
      }
    }
    if (returns < LOOP_RETURNS) return null;
    const n = trail.length;
    const mid = { x: trail.reduce((a, q) => a + q.x, 0) / n, y: trail.reduce((a, q) => a + q.y, 0) / n, z: trail.reduce((a, q) => a + q.z, 0) / n };
    return { at: mid, returns, secs: (now - trail[0].at) / 1000 };
  }

  function loopFail(loop) {
    snagAt(loop.at, "looped back and forth at");
    return fail(`back over the same spot ${loop.returns + 1}x in ${loop.secs.toFixed(1)}s, no closer to the goal`);
  }

  // a standable block in sight beside a mined-away landing, nearest first
  function landingNear(old) {
    const out = [];
    for (let dx = -LANDING_SWAP_XZ; dx <= LANDING_SWAP_XZ; dx++) {
      for (let dz = -LANDING_SWAP_XZ; dz <= LANDING_SWAP_XZ; dz++) {
        for (let dy = -LANDING_SWAP_DOWN; dy <= LANDING_SWAP_UP; dy++) {
          const b = { x: old.x + dx, y: old.y + dy, z: old.z + dz };
          if (unloaded(b) || !landable({ x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5, block: b })) continue;
          if (!world.isSolid(b) || zones.blocking(t.zones, { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 }, "noLand")) continue;
          out.push({ b, d: Math.hypot(dx, dy, dz) });
        }
      }
    }
    out.sort((a, c) => a.d - c.d);
    const reach = typeof etherwarp.canReach === "function" ? etherwarp.canReach : null;
    for (const c of out.slice(0, LANDING_SWAP_CHECKS)) if (!reach || reach(c.b.x, c.b.y, c.b.z)) return c.b;
    return null;
  }

  // on a bottom slab with the next warp's landing out of sight: a step onto a full block beside it first, and the kept
  // landing moved there for later trips. true while stepping
  function slabOff(sg, p) {
    if (sg.slabChecked || typeof etherwarp.canReach !== "function" || !player.onGround()) return false;
    sg.slabChecked = true;
    if (Math.abs(p.y - Math.floor(p.y) - 0.5) > 0.06) return false;
    const slab = { x: Math.floor(p.x), y: Math.floor(p.y), z: Math.floor(p.z) };
    if (!SLAB.test(String(world.blockAt(slab.x, slab.y, slab.z)))) return false;
    const to = supportOf(sg.node);
    if (etherwarp.canReach(to.x, to.y, to.z)) return false;
    const b = fullBeside(slab, to);
    if (!b) {
      log("ROUTE", `on a slab at ${fmt(slab)} with ${fmt(to)} out of sight, no full block beside it to step onto: casting from here`);
      return false;
    }
    const moved = moveKeptLanding(slab, b);
    sg.stepTo = { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 };
    sg.stepAt = Date.now();
    t.castEdging = false;
    const off = flat(p, sg.stepTo), started = off > CAST_SPOT_REACHED ? nav.walkTo(sg.stepTo, { arrivalRange: 0.5 }) : true;
    log("ROUTE", `on a slab at ${fmt(slab)}: ${fmt(to)} is out of sight from its top, stepping onto ${fmt(b)} ${world.blockAt(b.x, b.y, b.z)} to cast (started=${started})${moved ? `, the kept landing moved there (${moved})` : ""}`);
    return true;
  }

  // a full block to stand on within SLAB_STEP_R of the slab, level with it or one under (a half step either way),
  // nearest first, then nearest the warp's landing
  function fullBeside(slab, to) {
    const out = [];
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (let dy = 0; dy >= -1; dy--) {
      if (!dx && !dz) continue;
      const b = { x: slab.x + dx, y: slab.y + dy, z: slab.z + dz };
      if (Math.hypot(dx, dz) > SLAB_STEP_R || unloaded(b) || !world.isSolid(b) || PARTIAL.test(String(world.blockAt(b.x, b.y, b.z)))) continue;
      if (world.isSolid({ x: b.x, y: b.y + 1, z: b.z }) || world.isSolid({ x: b.x, y: b.y + 2, z: b.z })) continue;
      // a diagonal step mustn't cut a corner at head height
      if (dx && dz && (world.isSolid({ x: slab.x + dx, y: slab.y + 2, z: slab.z }) || world.isSolid({ x: slab.x, y: slab.y + 2, z: slab.z + dz }))) continue;
      const top = { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5 };
      if (zones.blocking(t.zones, top, "noLand")) continue;
      out.push({ b, d: Math.hypot(dx, dz), g: d3(top, topOf(to)) });
    }
    out.sort((a, c) => a.d - c.d || a.g - c.g);
    return out.length ? out[0].b : null;
  }

  // the warp landing on that slab, in the route being replayed and in what this trip keeps: moved onto b
  function moveKeptLanding(slab, b) {
    const onSlab = (n) => n && n.type === "ETHERWARP" && blockKey(supportOf(n)) === blockKey(slab);
    const to = { x: b.x + 0.5, y: b.y + 1, z: b.z + 0.5, block: { ...b } };
    const where = [];
    const mn = t.route && t.route.mem && t.route.mem.nodes.find(onSlab);
    if (mn) {
      Object.assign(mn, to, { block: { ...b } });
      where.push("kept route");
    }
    for (let i = t.executed.length - 1; i >= 0; i--) {
      if (!onSlab(t.executed[i])) continue;
      t.executed[i] = { ...t.executed[i], ...to, block: { ...b } };
      where.push("this trip");
      break;
    }
    return where.join(", ");
  }

  // back onto the stretch a little further on, when we're off it: straight for its far end cut a hole's corner beside it
  // and fell 10 (11-24 15:04, 15:19, 15:21)
  function rejoin(a, b, p) {
    if (!a || !b) return null;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return null;
    const s = Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / len);
    if (flat({ x: a.x + (dx * s) / len, z: a.z + (dz * s) / len }, p) < REJOIN_OFF || len - s < REJOIN_LEFT) return null;
    const k = (s + REJOIN_AHEAD) / len;
    return { x: a.x + dx * k, y: a.y + dy * k, z: a.z + dz * k, type: "WALK" };
  }

  // walked on from the stretch of the walk we came down on, not the nearest node: a kept route's nodes can sit 20
  // apart on the flat, so a hop onto the middle of one read 10 off (11-12 jungle)
  function walkOnAfterHop(sg, p0) {
    const why = p0;
    const p = player.pos();
    let at = 0, off = d3(sg.nodes[0], p);
    const all = sg.nodes;
    for (let i = 1; i < sg.nodes.length; i++) {
      const d = offRoute3([sg.nodes[i - 1], sg.nodes[i]], p);
      if (d < off - 1e-6) {
        off = d;
        at = i;
      }
    }
    if (off > OFF_ROUTE) return fail(`${why} ${off.toFixed(1)} off the walk`, true);
    if (at < sg.nodes.length - 1 && d3(sg.nodes[at], p) <= NODE_REACHED) at++;
    let ok = false;
    try {
      nav.stop();
      const on = rejoin(all[at - 1], all[at], p);
      ok = nav.followPath(walkNodes((on ? [on] : []).concat(all.slice(at))));
    } catch (e) {
      log("WARN", `nav.followPath threw (${e})`);
    }
    sg.startedAt = Date.now();
    sg.hopAt = Date.now();
    sg.moved = { p, at: Date.now() };
    sg.startP = p;
    sg.offAt = 0;
    log("ROUTE", `${why}: walking on from its node ${at} (${sg.nodes.length - at} nodes), started=${ok}`);
    return ok ? "moving" : fail(`nav.followPath wouldn't take the walk after the ${why}`);
  }

