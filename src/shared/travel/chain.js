  // blatant: the warps from this piece on, in a row, as one 1 Tick chain (CHAIN_MIN). null: cast them one at a time;
  // "hold": wait for the planner to come free first (polinex plans the chain on the same native side)
  function startChain(p) {
    if (t.chainsOff || !hasBlatantTo() || walkOnly() || castBlocked(p)) return null;
    // a route of our own planned where polinex could take the whole trip is handed over whole instead
    if (t.route.kind !== "replay" && !t.blatantOff && nativeAllowed()) {
      toNative(true);
      return "hold";
    }
    const segs = t.route.segs, k = t.seg, ends = [], idx = [];
    let prev = p;
    for (let j = k; j < segs.length; j++) {
      // a walk that stands on the last landing (kept routes keep one there) doesn't end the run
      if (segs[j].kind === "walk" && idx.length && j + 1 < segs.length && segs[j + 1].kind === "warp" && segs[j].nodes.every((n) => d3(n, prev) <= CHAIN_STAND)) continue;
      if (segs[j].kind !== "warp") break;
      const e = supportOf(segs[j].node), top = topOf(e);
      const mid = { x: (prev.x + top.x) / 2, y: (prev.y + top.y) / 2, z: (prev.z + top.z) / 2 };
      if (t.zones.some((zn) => zones.distance(zn, top) < CHAIN_CLEAR || zones.distance(zn, mid) < CHAIN_CLEAR)) break;
      // a landing not loaded or gone: the one-at-a-time cast has its waits and fixes for that
      if (/(^|:)(void_|cave_)?air$/.test(String(world.blockAt(e.x, e.y, e.z)))) break;
      ends.push(e);
      idx.push(j);
      prev = top;
    }
    if (ends.length < CHAIN_MIN) return null;
    const n = ends.length, target = ends[n - 1];
    const key = `${serverId()}|${blockKey(ends[0])}|${blockKey(target)}`;
    // a landing polinex couldn't chain onto is off whatever warp the run starts from (19:20 goblin: (361, 137, 598)
    // tried from 4 different warps in one trip, ~0.65s each, every key new)
    const onto = `${serverId()}|onto|${blockKey(target)}`;
    if (CHAIN_OFF.has(key) || CHAIN_OFF.has(onto) || manaLeft() < n * manaCost()) return null;
    if (zones.vet(idx.map((i) => segs[i].node), t.zones, p)) return null;
    const sg = segs[k];
    if (holdCast(sg)) return "hold";
    nav.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
    for (let i = 0; i < n; i++) segs[idx[i]].support = ends[i];
    sg.startedAt = Date.now();
    sg.castFrom = p;
    castWatchAt = lastCastAt = Date.now();
    t.chain = { route: t.route, k, j: idx[n - 1], idx, n, ends, target, key, at: Date.now(), from: p, fromD: opts.distance(), lastP: p, movedAt: 0, stillAt: 0, onto };
    log("ROUTE", `1t chain: ${n} warps in a row onto ${fmt(target)}, ${d3(p, topOf(target)).toFixed(1)} away, sent to polinex's blatant follower as one cast, ${manaNote()}`);
    return t.chain;
  }

  function chainSeg(p) {
    const c = t.chain;
    if (c.route !== t.route) {
      etherwarp.stop();
      t.chain = null;
      return "moving";
    }
    const sg = t.route.segs[c.k];
    if (noWarpAt >= c.at) {
      etherwarp.stop();
      t.chain = null;
      const noCast = zones.learnRefusal(p, c.target);
      refreshZones(true);
      log("WARN", `server says "You cannot use this item here!" at ${fmt(p)} on a 1t chain onto ${fmt(c.target)}${noCast ? " (refused here before)" : ""}`);
      return fail("teleport refused");
    }
    let landed = false;
    try {
      const t0 = Date.now();
      landed = etherwarp.blatantTo(c.target.x, c.target.y, c.target.z, { budgetMs: BLATANT_BUDGET_MS });
      slowCall(sg, "blatantTo (1t chain)", t0);
    } catch (e) {
      return chainDrop(`blatantTo threw (${e})`, p, true);
    }
    if (!landed && d3(p, topOf(c.target)) <= NEAR_LANDING && d3(p, c.from) > 2 && player.onGround()) landed = true;
    if (landed) {
      etherwarp.stop();
      const ms = Date.now() - c.at, a = t.acct;
      const uses = USES_SENT.filter((u) => u >= c.at);
      const gaps = uses.slice(1).map((u, i) => u - uses[i]);
      for (const i of c.idx) t.executed.push(t.route.segs[i].node);
      t.warps += c.n;
      a.warps += c.n;
      a.warpMs += ms;
      a.warpMax = Math.max(a.warpMax, ms);
      a.chains = (a.chains || 0) + 1;
      a.chainWarps = (a.chainWarps || 0) + c.n;
      a.chainUses = (a.chainUses || 0) + uses.length;
      a.chainGapMax = Math.max(a.chainGapMax || 0, ...gaps);
      log("ROUTE", `1t chain landed on ${fmt(c.target)} after ${ms}ms (${c.n} warps kept): ${uses.length} use(s) sent, the first ${uses.length ? uses[0] - c.at : "?"}ms after the call${gaps.length ? `, then ${gaps.join("/")}ms apart` : ""}`);
      t.chain = null;
      t.seg = c.j;
      return advance();
    }
    const now = Date.now(), ms = now - c.at;
    const step = d3(p, c.lastP);
    if (step > 3) c.movedAt = now;
    if (step > 0.05 || !player.onGround()) c.stillAt = 0;
    else if (!c.stillAt) c.stillAt = now;
    c.lastP = p;
    if (etherwarp.failed() || etherwarp.pathfindFailed()) return chainDrop("polinex gave up", p, true);
    const first = USES_SENT.find((u) => u >= c.at);
    if (!first && ms > CHAIN_FIRST_MS) return chainDrop(`polinex sent no warp in ${ms}ms`, p, true);
    if (first && !c.movedAt && now - first > CHAIN_FIRST_MS) return chainDrop(`nothing landed ${now - first}ms after polinex's first warp`, p, true);
    if (c.movedAt && c.stillAt && now - c.stillAt > CHAIN_STALL_MS) return chainDrop(`stalled ${now - c.stillAt}ms standing after a landing (${now - c.movedAt}ms after it)`, p);
    if (c.movedAt && now - c.movedAt > CHAIN_STALL_CAP_MS) return chainDrop(`no warp ${now - c.movedAt}ms after a landing`, p);
    if (ms > CHAIN_BASE_MS + c.n * CHAIN_PER_WARP_MS) return chainDrop(`no landing on it after ${ms}ms`, p, true);
    if (opts.distance() > c.fromD + NATIVE_BACK_MAX) return chainDrop(`it took us ${(opts.distance() - c.fromD).toFixed(0)} further out`, p, true);
    return "moving";
  }

  // a chain that gave up carries on one warp at a time, no replan: from the furthest of its landings we stand on, or
  // past polinex's own landings, from the first of ours nearer the end than we are (17:34 goblin: started over at
  // the run's first warp, 4 warps behind, and warped back)
  function chainDrop(why, p, off) {
    const c = t.chain, segs = t.route.segs;
    etherwarp.stop();
    t.chain = null;
    const stalls = off ? 0 : (CHAIN_STALLS.get(c.key) || 0) + 1;
    if (!off) CHAIN_STALLS.set(c.key, stalls);
    if (off || stalls >= CHAIN_STALLS_OFF) CHAIN_OFF.add(c.key);
    if (off) CHAIN_OFF.add(c.onto);
    if (off && ++t.chainFails >= CHAIN_TRIP_FAILS && !t.chainsOff) {
      t.chainsOff = true;
      t.blatantOff = true;
      log("ROUTE", `${t.chainFails} chains polinex wouldn't carry this trip: our own warps one at a time for the rest of it`);
    }
    const scope = CHAIN_OFF.has(c.key) ? "this run, for the lobby" : `this trip, stall ${stalls} of ${CHAIN_STALLS_OFF} before it's off`;
    let at = -1;
    for (let w = c.n - 1; w >= 0; w--) {
      if (d3(p, topOf(c.ends[w])) <= NEAR_LANDING) {
        at = w;
        break;
      }
    }
    const end = topOf(c.target), left = d3(p, end);
    const next = at >= 0 ? at + 1 : c.ends.findIndex((e) => d3(topOf(e), end) < left - NEAR_LANDING);
    const from = next < 0 ? c.n - 1 : next;
    log("WARN", `1t chain onto ${fmt(c.target)}: ${why}, ${at >= 0 ? `on its warp ${at + 1} of ${c.n}` : `${left.toFixed(0)} from its end`}: ${from < c.n ? `warps ${from + 1}..${c.n}` : "nothing left"} cast one at a time (${scope})`);
    for (let w = 0; w < from; w++) t.executed.push(segs[c.idx[w]].node);
    t.warps += from;
    if (at === c.n - 1) {
      t.seg = c.j;
      return advance();
    }
    const sg = segs[c.idx[from]];
    sg.startedAt = 0;
    t.seg = c.idx[from];
    return "moving";
  }

