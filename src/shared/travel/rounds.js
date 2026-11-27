  function* round(purpose, from) {
    if (purpose === "manawalk") return yield* manaWalkRound();
    if (purpose === "shortcut") return yield* shortcutRound();
    if (purpose === "main") t.softRejects = 0;
    const p = from || player.pos(), s = opts.walk, d = flat(p, s);
    const warps = !walkOnlyAt(p);
    // 20:30 goblin: a kept route's walk dropped ~30 into a cave by the nucleus, and every plan from the bottom went
    // deeper (y 74, 57, 46, 42) until it stood still at y 45 taking damage. one warp straight back up comes first
    if (purpose === "main" && !from && t.fellFrom && t.fellFrom.at && Date.now() - t.fellFrom.at > FALL_BACK_RECENT_MS) t.fellFrom = null;
    if (purpose === "main" && !from && t.fellFrom) {
      const f = t.fellFrom;
      t.fellFrom = null;
      // 23:29 precursor fell ~41 straight down, past RETREAT_MAX, and wandered the caves 100s
      if (warps && p.y < f.y - FALL_DY && d3(p, f) <= FALL_BACK_MAX) {
        const r = yield* ask(purpose, "ether", supportOf(f), { final: false, label: "back up where we fell from", keepWarps: true });
        if (r) {
          log("PLAN", `fell to ${fmt(p)}: warping back up to ${fmt(f)} first`);
          return r;
        }
      }
    }
    const warpGoal = function* () {
      let edged = false, asked = 0;
      // a landing we can't ask about here goes on to the next, not ends the list (15:20 divan: the first keeper spot
      // was 88-112 out, past range, every round, and the 7 others in range were never asked)
      for (let k = 0; k < LANDING_LOOK && asked < LANDING_ASKS; k++) {
        const L = warpTarget(from);
        edged = !!(L && L.edge);
        if (!L) break;
        // after an empty round the way in is asked a little past the usual range (11-12: stood 18s at 91.2 out of it)
        const range = L.edge && t.rounds >= 1 ? PLANNER_RANGE * EDGE_RANGE_STRETCH : PLANNER_RANGE;
        const bad = !L.edge && unstandableGoal(L);
        if (bad && bad.on) {
          const r = yield* besideGoal(purpose, L, from, p);
          if (r) return r;
        } else if (!(missed("ether", L, from) || (L.edge && (unloaded(L) || d3(L, p) > range)))) {
          asked++;
          const info = { final: !L.edge, label: L.edge ? L.label : "the goal" };
          const r = yield* ask(purpose, "ether", L, info, from);
          if (r) return r;
          // an unloaded goal is not standable to the planner too: 11-19 21:21 divan's centre read void_air 174-225 out
          if (!L.edge && !unloaded(L) && UNSTANDABLE.test(String(info.error || "")) && learnUnstandable(L, from || p)) {
            log("PLAN", `the goal's landing ${fmt(L)} ${world.blockAt(L.x, L.y, L.z)} is not standable to the planner from 2 starts: landing beside it this lobby`);
            const b = yield* besideGoal(purpose, L, from, p);
            if (b) return b;
          }
          if (from) break;
        }
        if (L.edge || !(opts.nextLanding && opts.nextLanding())) break;
      }
      return purpose === "better" || edged ? null : yield* warpAlternates(purpose, from, p);
    };
    if (purpose !== "better" && !t.finishByIt && !(t.route && t.route.kind === "replay" && !from)) {
      const r = yield* replay(purpose, from);
      if (r && r.kind === "replay" && purpose === "main" && !from && chainHere(p) && !r.nodes.some((n, i) => i > 0 && n.type === "IT" && d3(r.nodes[i - 1], n) > IT_CHAIN_HOP_FAR)) {
        const c = yield* askChain(purpose, null, r);
        // the kept route by what it really took when it's quicker than its price: 21:39 precursor's priced ~7.7s
        // (warps priced up) arrived in 2.5s, and an 8s chain was taken over it
        const keptS = r.mem && r.mem.ms > 0 && !r.joinedFar ? Math.min(routeCost(r), r.mem.ms / 1000) : routeCost(r);
        if (c && routeCost(c) < keptS) {
          log("PLAN", `${c.label}: ${c.its} teleport(s) ~${routeCost(c).toFixed(1)}s taken over the kept route ~${keptS.toFixed(1)}s`);
          return c;
        }
        if (c) {
          chainSkip(p, opts.walk, "lost to the kept route");
          log("PLAN", `${c.label}: ${c.its} teleport(s) ~${routeCost(c).toFixed(1)}s, the kept route ~${keptS.toFixed(1)}s is quicker`);
        }
      }
      if (r) return r.kind === "replay" ? cutBackWalks(yield* mixInIt(yield* smoothDetours(r, from), from)) : r;
    }
    if (purpose === "better") return warps ? yield* warpGoal() : null;
    if (purpose === "main" && !from && warps && t.rounds === 0 && !t.exitTried) {
      t.exitTried = true;
      const ex = yield* keptExit(purpose);
      if (ex) return ex;
    }
    const walkable = d <= WALK_PLAN_RANGE && !unloaded(s) && !missed("walk", s, from);
    const goalSupport = supportAt(s);
    const itOpen = itAt(p) && itCheap(p, s);
    // only a trip planned from scratch: 21:35 bal's background look switched a running trip onto a 13s chain it
    // found with "nothing else", which gave up 12.5s later
    const itChain = !itOpen && purpose === "main" && !from && chainHere(p);
    if (itAt(p) && !itOpen && !itChain && !t.itClosedLogged) {
      log("PLAN", `no instant transmission to the goal: ${d3(p, s).toFixed(0)} out, the straight line there isn't open, and no IT chain asked (${d3(p, s) > IT_CHAIN_RANGE ? `over ${IT_CHAIN_RANGE}` : "one from here lost or gave up this lobby"})`);
      t.itClosedLogged = true;
    }
    // with a route already in hand the IT planner gets a short wait: 96% of its routes come in under 300ms, its misses
    // ran the full 3s (goblin den roof 11-17: a 45ms warp route stood 3s behind one, then a blind IT failed 4-6s)
    const itGoal = itOpen ? function* (best) {
      // with nothing in hand it still stops at IT_AHEAD_MS: 21:49 goblin's den roof stood the full 3s on one at 33 out
      const waitMs = best ? (d3(from || player.pos(), opts.walk) <= IT_WAIT_NEAR ? IT_WAIT_NEAR_MS : IT_WAIT_WITH_ROUTE_MS) : IT_AHEAD_MS;
      const info = { final: true, label: "the goal", maxMs: waitMs };
      const planned = missed("it", goalSupport, from) ? null : yield* ask(purpose, "it", goalSupport, info, from);
      if (planned) return planned;
      if (best && info.status === "timeout") {
        log("PLAN", `no instant transmission route to the goal within ${waitMs}ms, taking the ${best.warps ? "warp" : "walk"} in hand`);
        return null;
      }
      const bad = blindBadAt(from || p, goalSupport);
      if (bad) {
        if (!t.blindBadLogged) log("PLAN", `no instant transmission for the whole trip: one from ${fmt(bad.from)} to here gave up this lobby`);
        t.blindBadLogged = true;
        return null;
      }
      return blindIt(from);
    } : itChain ? function* (best) {
      return yield* askChain(purpose, from, best);
    } : null;
    const toGoal = yield* walkFirst(walkable ? () => ask(purpose, "walk", s, { final: true, label: "the goal" }, from) : null, warps ? warpGoal : null, itGoal);
    if (toGoal) return toGoal;
    const f = yield* coarse(from);
    if (f) {
      // a walk that missed there doesn't rule out a warp, nor the other way round
      const fs = { x: Math.floor(f.x), y: Math.floor(f.y) - 1, z: Math.floor(f.z) };
      const walkF = () => (!missed("walk", f, from) ? ask(purpose, "walk", f, { final: false, label: f.label }, from) : (function* () { return null; })());
      const warpF = warps && !missed("ether", fs, from) && !zones.blocking(t.zones, f, "noLand") ? () => ask(purpose, "ether", fs, { final: false, label: f.label }, from) : null;
      const itF = itAt(p) && itCheap(p, f) && !missed("it", fs, from) && !zones.blocking(t.zones, f, "noLand") ? () => ask(purpose, "it", fs, { final: false, label: f.label }, from) : null;
      const r = yield* walkFirst(walkF, warpF, itF);
      if (r) return r;
    }
    if (from) return null;
    // near straight walks, then warps, then walks that wind (goblin 11-03: a 2.4/block walk dived into the caves)
    const hops = yield* fanScan();
    const good = (c) => c.cost === undefined || c.cost <= c.gain * GOOD_HOP_COST;
    const hopWalk = function* (c) {
      return missed("walk", c) ? null : yield* ask(purpose, "walk", c, { final: false, label: `${c.label} spot` });
    };
    for (const c of hops.walk.filter(good)) {
      const r = yield* hopWalk(c);
      if (r) return r;
    }
    for (const c of warps ? hops.warp : []) {
      const cs = { x: Math.floor(c.x), y: c.y - 1, z: Math.floor(c.z) };
      if (itAt(p) && itCheap(p, c) && !missed("it", cs)) {
        const r = yield* ask(purpose, "it", cs, { final: false, label: `${c.label} spot` });
        if (r) return r;
      }
      if (missed("ether", cs)) continue;
      const r = yield* ask(purpose, "ether", cs, { final: false, label: `${c.label} spot` });
      if (r) return r;
    }
    for (const c of hops.walk.filter((c) => !good(c))) {
      const r = yield* hopWalk(c);
      if (r) return r;
    }
    const stuckHere = t.rounds >= STUCK_ROUNDS || (t.unstandable && d3(t.unstandable, p) < 1);
    if (purpose === "main" && t.rounds >= 1 && (stuckHere || !(t.foundFrom && d3(t.foundFrom, p) < RETREAT_MIN))) {
      const r = yield* retreat(p);
      if (r) return r;
    }
    // nothing loaded ahead to stand on: nav.walkTo a bare point, its own planner walks into the unknown
    if (purpose === "main" && !hops.found && d > BARE_HOP) {
      const k = BARE_HOP / d;
      const bare = { x: p.x + (s.x - p.x) * k, y: p.y, z: p.z + (s.z - p.z) * k };
      if (!walkCrosses(p, bare) && !missed("bare", bare)) {
        markMiss("bare", bare);
        return { kind: "bare", label: "bare 100 hop", final: false, nodes: [p, bare], segs: [{ kind: "bare", target: bare }], length: BARE_HOP, warps: 0, est: BARE_HOP / WALK_BPS };
      }
    }
    return null;
  }

  // the walk under way: its furthest node one warp could reach that cuts out SHORTCUT_MIN of weighted walking
  function shortcutCandidate(sg, p) {
    let i0 = 0, bd = Infinity;
    sg.nodes.forEach((n, i) => {
      const d = d3(n, p);
      if (d < bd) {
        bd = d;
        i0 = i;
      }
    });
    const ahead = [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, ...sg.nodes.slice(i0 + 1)];
    const cost = walkCosts(ahead);
    t.shortcutTried = t.shortcutTried || {};
    const open = [];
    for (let k = 2; k < ahead.length; k++) {
      const n = ahead[k], straight = d3(p, n), cut = cost[k] - straight;
      if (straight > SHORTCUT_RANGE || straight < MIN_WARP_HOP || cut < SHORTCUT_MIN) continue;
      const b = supportOf(n);
      if (t.shortcutTried[`${b.x},${b.y},${b.z}`] || unloaded(b) || walkOnlyAt(n) || zones.blocking(t.zones, n, "noLand") || zones.blocking(t.zones, n, "noVia")) continue;
      open.push({ k: i0 + k, node: n, block: b, cut, straight, walked: cost[k] });
    }
    const inSight = typeof etherwarp.canReach === "function" ? open.slice(-SHORTCUT_SIGHT_CHECKS).reverse().find((c) => etherwarp.canReach(c.block.x, c.block.y, c.block.z)) : null;
    return inSight || open[open.length - 1] || null;
  }

  // a warp landing within NEAR_LANDING of a node of the walk ahead that cuts SHORTCUT_MIN: { k, node, cut, ... }
  function onWalkAhead(sg, p, w) {
    let i0 = 0, bd = Infinity;
    sg.nodes.forEach((n, i) => {
      const d = d3(n, p);
      if (d < bd) {
        bd = d;
        i0 = i;
      }
    });
    const ahead = [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, ...sg.nodes.slice(i0 + 1)];
    const cost = walkCosts(ahead);
    let best = null;
    for (let k = 2; k < ahead.length; k++) {
      if (d3(ahead[k], w) > NEAR_LANDING) continue;
      const straight = d3(p, ahead[k]), cut = cost[k] - straight;
      if (straight >= MIN_WARP_HOP && cut >= SHORTCUT_MIN) best = { k: i0 + k, node: ahead[k], block: supportOf(w), cut, straight, walked: cost[k] };
    }
    return best;
  }

  // the route left from the piece under way: its nodes in order, warp and IT landings included
  function restNodes(r) {
    const out = [];
    for (let k = t.seg; k < r.segs.length; k++) {
      const x = r.segs[k];
      if (x.kind === "warp") out.push(x.node);
      else if ((x.kind === "walk" || x.kind === "it") && x.nodes) out.push(...x.nodes);
      else return null;
    }
    return out;
  }

  function skipAhead(p) {
    const r = t.route;
    if (typeof etherwarp.canReach !== "function" || r.kind === "it" || r.kind === "bare" || r.manaWalk || walkOnly()) return false;
    if (manaLeft() < manaCost() * (1 + MANA_RESERVE_WARPS)) return false;
    const left = restNodes(r);
    if (!left || left.length < 2) return false;
    const rest = [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, ...left];
    const warp = ETHER_S + warpPenalty();
    // which piece each node belongs to: a walk's nodes share one, every warp and IT landing starts its own
    const hop = (q) => q.type === "ETHERWARP" || q.type === "IT";
    const piece = [0];
    for (let k = 1; k < rest.length; k++) piece.push(piece[k - 1] + (hop(rest[k]) || k === 1 || hop(rest[k - 1]) ? 1 : 0));
    const checked = [];
    let best = null;
    for (let k = rest.length - 1; k >= 2 && checked.length < SKIP_SIGHT_CHECKS; k--) {
      const n = rest[k], straight = d3(p, n);
      if (straight > SKIP_RANGE || straight < SKIP_MIN_HOP) continue;
      const span = rest.slice(0, k + 1);
      const save = estimate(span) + span.filter((q) => q.type === "ETHERWARP").length * warpPenalty() - warp + Math.max(0, piece[k] - 1) * SKIP_PIECE_S;
      if (save < SKIP_MIN_S) continue;
      const b = n.block || supportOf(n);
      if (unloaded(b) || walkOnlyAt(n) || zones.blocking(t.zones, n, "noLand") || zones.blocking(t.zones, n, "noVia")) continue;
      if (checked.some((q) => d3(q, n) < SKIP_SIGHT_APART)) continue;
      // the route after it walks back toward us: landing there means walking back (11-19 goblin, every trip: a warp
      // 33 out onto (502, 106, 557), then 8 back to the next warp's start at (499.5, 106, 549.5))
      const after = rest[k + 1];
      if (after && !hop(after) && d3(p, after) < straight - SKIP_BACK) continue;
      checked.push(n);
      if (!best || save > best) best = save;
      if (!etherwarp.canReach(b.x, b.y, b.z)) continue;
      const landing = { x: n.x, y: n.y, z: n.z, block: b, type: "ETHERWARP" };
      const route = makeRoute([rest[0], landing, ...rest.slice(k + 1)], { kind: r.kind, purpose: r.purpose, target: r.target, label: r.label, final: r.final, mem: r.mem, longWay: r.longWay, blind: r.blind });
      if (zones.vet(route.nodes, t.zones, p, !route.final)) continue;
      route.relaxed = r.relaxed;
      if (route.segs[0]) route.segs[0].skipChecked = true;
      if (route.segs[0] && route.segs[0].kind === "warp") route.segs[0].skipWarp = true;
      const pieces = r.segs.length - t.seg - (route.segs.length - 1);
      const next = t.next, tries = t.nextTries;
      log("ROUTE", `skip-ahead: one warp onto ${fmt(b)} (${straight.toFixed(0)} straight) instead of ${k - 1} node(s)/${Math.max(1, pieces)} piece(s) of ${r.label}, ~${save.toFixed(1)}s quicker`);
      startRoute(route);
      t.next = next;
      t.nextTries = tries;
      t.acct.skips = (t.acct.skips || 0) + 1;
      return true;
    }
    if (checked.length) log("ROUTE", `skip-ahead from ${fmt(p)}: none of ${checked.length} node(s) worth it (up to ~${best.toFixed(1)}s) in sight`);
    return false;
  }

  // one warp onto the candidate, the rest of the route as it was after it
  function* shortcutRound() {
    const r = t.route, sg = r && r.segs[t.seg];
    if (!sg || sg.kind !== "walk") return null;
    const p = player.pos();
    const c = shortcutCandidate(sg, p);
    if (!c) return null;
    t.shortcutTried[`${c.block.x},${c.block.y},${c.block.z}`] = true;
    const box = { done: false };
    pathq.submit({ owner, kind: "shortcut", log, maxMs: ETHER_QUERY_MS, priority: 1, start: () => etherwarp.findPathAsync(null, c.block, { etherOnly: true, budgetMs: PLANNER_BUDGET_MS }), onDone: (status, q, ms) => Object.assign(box, { done: true, status, ms, nodes: status === "found" && q ? Array.from(q.result() || []) : null }) });
    while (!box.done) yield;
    const warps = (box.nodes || []).filter((n) => n.type === "ETHERWARP");
    let what = `shortcut onto ${fmt(c.block)} (cuts ${c.cut.toFixed(0)} of ${c.walked.toFixed(0)} weighted walking for ${c.straight.toFixed(0)} straight)`;
    if (warps.length !== 1 || d3(warps[0], c.node) > NEAR_LANDING) {
      // more than one warp to get there: its first one still cuts the walk when it lands back on it further along
      // (11-03: 127 of 133 shortcuts turned down as 2-4 warps)
      const on = warps.length ? onWalkAhead(sg, p, warps[0]) : null;
      if (!on) {
        log("PLAN", `no ${what}: ${warps.length ? `${warps.length} warps, the first lands off the walk` : box.status} after ${box.ms}ms`);
        return null;
      }
      const aimed = c.block;
      Object.assign(c, on);
      what = `shortcut onto ${fmt(on.block)}, the first of ${warps.length} warps toward ${fmt(aimed)} (cuts ${on.cut.toFixed(0)} of ${on.walked.toFixed(0)} weighted walking for ${on.straight.toFixed(0)} straight)`;
    }
    const rest = [];
    for (let k = t.seg + 1; k < r.segs.length; k++) {
      const x = r.segs[k];
      if (x.kind === "warp") rest.push(x.node);
      else if (x.kind === "walk") rest.push(...x.nodes);
      else return null;
    }
    const landing = { ...warps[0], block: warps[0].block || supportOf(warps[0]), type: "ETHERWARP" };
    if (zones.vet([landing], t.zones, p)) return null;
    const nodes = [{ x: p.x, y: p.y, z: p.z, type: "WALK" }, landing, ...sg.nodes.slice(c.k + 1), ...rest];
    const route = makeRoute(nodes, { kind: r.kind, purpose: "shortcut", target: r.target, label: r.label, final: r.final, mem: r.mem, longWay: r.longWay });
    route.relaxed = r.relaxed;
    route.cutNote = what;
    return route;
  }

  // back to a spot we stood on a little way back (a warp, else a walk), the spot here kept out of from now on
  function* retreat(p) {
    t.retreats = t.retreats || [];
    // never back to (or near) a spot we were stuck at this trip (20:15 goblin: two spots 6 apart, back and forth 14s)
    t.stuckSpots = t.stuckSpots || [];
    t.stuckSpots.push({ x: p.x, y: p.y, z: p.z });
    for (let i = TRAIL.length - 1; i >= 0 && t.retreats.length < RETREAT_TRIES; i--) {
      const n = TRAIL[i], d = d3(n, p);
      if (d < RETREAT_MIN || d > RETREAT_MAX || t.retreats.some((r) => d3(r, n) < TRAIL_STEP)) continue;
      if (t.stuckSpots.some((q) => d3(q, n) < RETREAT_CLEAR)) continue;
      t.retreats.push(n);
      const label = "back where we stood";
      const sup = supportOf(n);
      const r = (yield* ask("main", "ether", sup, { final: false, label })) || (yield* ask("main", "walk", n, { final: false, label }));
      if (!r) continue;
      // the planner not starting from where we stand says nothing about the place: no dead end for that, unless the
      // rounds here came up empty too (22:03 goblin: the same pocket entered from 10 off a dead end, three trips)
      // nor after a warp that didn't land (22:42 divan: three steps back along the tunnel to (681, 113, 503) kept it out
      // for the lobby, though the first trip there arrived by it in 24.6s)
      const missed = t.warpMiss && Date.now() - t.warpMiss.at < WARP_MISS_KEEP_MS;
      if (missed || (t.unstandable && d3(t.unstandable, p) < 1 && t.rounds < STUCK_ROUNDS)) {
        log("PLAN", `${missed ? `a warp didn't land, nothing on from ${fmt(p)}` : `the warp planner can't start from ${fmt(p)}`}: going back ${d.toFixed(0)} to ${fmt(n)}, where we stood before (no dead end kept)`);
        return r;
      }
      if (zones.learnDeadEnd(p)) {
        refreshZones(true);
        forgetPaths();
      }
      log("PLAN", `nothing on from ${fmt(p)}: going back ${d.toFixed(0)} to ${fmt(n)}, where we stood before, and keeping out of here for the lobby`);
      return r;
    }
    return null;
  }

  function noteTrail() {
    const p = player.pos(), last = TRAIL[TRAIL.length - 1];
    if (!player.onGround() || (last && d3(last, p) < TRAIL_STEP)) return;
    TRAIL.push({ x: p.x, y: p.y, z: p.z });
    if (TRAIL.length > TRAIL_MAX) TRAIL.shift();
  }

  // how far under the walk we are: the lower end of its nearest stretch (flat), so a planned drop isn't a fall
  function belowWalk(nodes, p) {
    if (nodes.length < 2) return 0;
    let low = 0, bd = Infinity;
    for (let i = 1; i < nodes.length; i++) {
      const d = offRoute([nodes[i - 1], nodes[i]], p);
      if (d < bd) {
        bd = d;
        low = Math.min(nodes[i - 1].y, nodes[i].y);
      }
    }
    return low - p.y;
  }

  function startPlanner(purpose, from) {
    t.planner = { purpose, gen: round(purpose, from), startedAt: Date.now(), for: t.route };
  }

  function stepPlanner() {
    const pl = t.planner;
    if (!pl) return;
    const st = pl.gen.next();
    if (!st.done) return;
    t.planner = null;
    deliver(st.value, pl.purpose, Date.now() - pl.startedAt, pl.for);
  }

  // a route planned from where we stood when it was asked: polinex's walker hops ahead with instant transmission
  // meanwhile, and walking back to its start is worse than planning again (jungle 11-02: walked 13 back to warp)
  function staleStart(route, purpose) {
    const d = d3(route.nodes[0], player.pos());
    if (d <= STALE_START) return false;
    log("PLAN", `${route.label} (${purpose}) starts ${d.toFixed(1)} back from where we are now, planning again from here`);
    return true;
  }

