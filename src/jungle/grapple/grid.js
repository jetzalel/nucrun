  function gridHop(p, look, nodes, solid) {
    const hit = anchorOf(p, look, solid);
    return hit.reason ? { reason: hit.reason } : gridLand(p, hit.point, hit.ticks, hit.reel, nodes, solid);
  }

  // flown: a search's landings by pull, since every hook past ~8 out on an axis pulls the same
  function gridLand(p, anchor, ticks, reel, nodes, solid, flown = null) {
    if (flat(p, anchor) < AIM_ANCHOR_MIN) return { reason: `hook under ${AIM_ANCHOR_MIN} flat` };
    const v = pullFor({ x: anchor.x - p.x, z: anchor.z - p.z });
    const key = flown ? `${v.x.toFixed(2)},${v.z.toFixed(2)}` : null;
    let land = key ? flown.get(key) : undefined;
    if (land === undefined) {
      land = fly(p, v, solid);
      if (key) flown.set(key, land);
    }
    if (!land) return { reason: "no landing" };
    if (land.water) return { reason: "lands in water" };
    if (onEdge(land, v, solid)) return { reason: "on an edge" };
    const saves = walkSaved(p, land, nodes);
    if (saves < 0) return { reason: "lands off the walk" };
    if (saves < AIM_MIN_PROGRESS) return { reason: `under ${AIM_MIN_PROGRESS} along the walk` };
    if (land.y - p.y >= LOSER_UP) return { reason: `lands ${LOSER_UP}+ up` };
    const hop = { anchor, ticks, land, saves, ...(reel ? { reel } : {}) };
    hop.gain = secondsSaved(hop, p);
    return hop.gain < GRID_MIN_GAIN_S ? { reason: `under ${GRID_MIN_GAIN_S}s gain` } : { hop };
  }

  // the hop still lands on the walk, losing at most GRID_SAFE_LOSS of it, aimed 3 off either way, reeled a tick early
  // or late, or pulled 10% short or long
  // as steps, one flight each, so a search can spread a check over ticks (one check is ~8 flights, ~14ms live)
  function gridSafeSteps(p, look, hop, nodes, solid, st) {
    const need = Math.min(hop.saves - GRID_SAFE_LOSS, hop.saves * (1 - GRID_SAFE_LOSS_SHARE));
    const lands = (name, anchor) => {
      const v = pullFor({ x: anchor.x - p.x, z: anchor.z - p.z });
      const land = fly(p, v, solid);
      const why = !land ? "no landing" : land.water ? "water" : badEdge(land, v, solid) ? "edge" : walkSaved(p, land, nodes, AIM_SETTLE_NODE) < need ? "loses the walk" : null;
      if (why) countWhy(st, `${name}: ${why}`);
      return !why;
    };
    const looks = [["yaw +3", { yaw: look.yaw + GRID_SAFE_AIM }], ["yaw -3", { yaw: look.yaw - GRID_SAFE_AIM }], ["pitch +3", { pitch: look.pitch + GRID_SAFE_AIM }], ["pitch -3", { pitch: look.pitch - GRID_SAFE_AIM }]];
    if (look.reel) looks.push(["reel early", { reel: look.reel - REEL_JIT }], ["reel late", { reel: look.reel + REEL_JIT }]);
    const steps = looks.map(([name, change]) => () => {
      const hit = anchorOf(p, { ...look, ...change }, solid);
      if (hit.reason) return countWhy(st, `${name}: ${hit.reason}`), false;
      return lands(name, hit.point);
    });
    for (const k of PULL_SLACK) steps.push(() => lands(`pull ${k}`, { x: p.x + (hop.anchor.x - p.x) * k, y: hop.anchor.y, z: p.z + (hop.anchor.z - p.z) * k }));
    return steps;
  }

  const gridSafe = (p, look, hop, nodes, solid, st) => gridSafeSteps(p, look, hop, nodes, solid, st).every((f) => f());

  // landing spots to aim for: the walk's line every AIM_SPOT_STEP from AIM_SPOT_FROM ahead of us, and the guardian's
  // floor, furthest along first
  function aimSpots(nodes, p) {
    const from = walkAt(nodes, p), out = [];
    let run = 0;
    for (let k = 1; k < nodes.length; k++) {
      const a = nodes[k - 1], b = nodes[k], len = d3(a, b);
      for (let s = Math.ceil((run - from) / AIM_SPOT_STEP) * AIM_SPOT_STEP; s <= run + len - from; s += AIM_SPOT_STEP) {
        if (s < AIM_SPOT_FROM) continue;
        const t = len > 0 ? (s + from - run) / len : 0;
        const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
        if (flat(p, q) <= AIM_SPOT_REACH) out.push(q);
      }
      run += len;
    }
    const end = nodes[nodes.length - 1];
    if (flat(p, end) <= AIM_SPOT_REACH) out.push({ x: end.x, y: end.y, z: end.z });
    return out.reverse();
  }

  // the pull whose flight comes down at t: the pull up is always PULL_UP, so the height to fall sets the ticks and
  // the ticks set the pull across; null when that is past the cap or t is over the flight's top
  function pullTo(p, t) {
    let y = p.y + JUMP_LIFT, vy = PULL_UP, carry = 0, drag = 1;
    for (let tick = 0; tick < 60; tick++) {
      if (vy < 0 && y + vy <= t.y) {
        if (!carry) return null;
        const v = { x: (t.x - p.x) / carry, y: PULL_UP, z: (t.z - p.z) / carry };
        return Math.abs(v.x) <= PULL_CAP && Math.abs(v.z) <= PULL_CAP ? v : null;
      }
      y += vy;
      vy = (vy - 0.08) * 0.98;
      carry += drag;
      drag *= 0.91;
    }
    return null;
  }

  // the looks whose hook is at the anchor for pull v when reeled at tick k: the yaw points along it, the pitch gives
  // the flat distance (hook flat travel is HOOK_SPEED cos(pitch) (1 - drag^k) / (1 - drag)); thrown up or down. an
  // axis pulled at the cap takes any anchor further out along it too, which the walk's trees may let through
  function looksFor(p, v) {
    const base = { x: v.x / PULL_PER_BLOCK, z: v.z / PULL_PER_BLOCK };
    const capX = Math.abs(v.x) >= PULL_CAP - 0.05, capZ = Math.abs(v.z) >= PULL_CAP - 0.05;
    const ds = [base];
    for (const k of AIM_CAP_STRETCH) if (capX || capZ) ds.push({ x: base.x * (capX ? k : 1), z: base.z * (capZ ? k : 1) });
    const out = [];
    for (const reel of AIM_REELS) {
      for (const d of ds) {
        const r = Math.hypot(d.x, d.z), yaw = wrap((Math.atan2(-d.x, d.z) * 180) / Math.PI);
        const c = (r * (1 - HOOK_DRAG)) / (HOOK_SPEED * (1 - Math.pow(HOOK_DRAG, reel)));
        if (c > 1) continue;
        const pitch = (Math.acos(c) * 180) / Math.PI;
        out.push({ yaw, pitch: -pitch, reel, d }, { yaw, pitch, reel, d });
      }
    }
    // flattest first: a steep throw moves its landing ~0.5 a degree of aim (11-19: every hop reeled at tick 6 at pitch
    // -36..-60, and 4 lost to a look that never held within 3 of the spot)
    return out.sort((a, b) => Math.abs(a.pitch) - Math.abs(b.pitch));
  }

  // hooks that settle on a floor at the anchor's column, any height from AIM_SETTLE_DOWN under our feet to
  // AIM_SETTLE_UP over them: no reel timing to get wrong, the look solved onto it in aimLook
  function settledLooks(p, v, solid) {
    const d = { x: v.x / PULL_PER_BLOCK, z: v.z / PULL_PER_BLOCK };
    const ax = p.x + d.x, az = p.z + d.z, bx = Math.floor(ax), bz = Math.floor(az), out = [];
    for (let y = Math.floor(p.y) + AIM_SETTLE_UP; y >= Math.floor(p.y) - AIM_SETTLE_DOWN; y--) {
      if (!scan.isSolid(solid(bx, y, bz)) || scan.isSolid(solid(bx, y + 1, bz))) continue;
      out.push({ settle: { x: ax, y: y + 1, z: az }, d });
    }
    return out;
  }

  // a settled hook's look: aimed straight at the floor point, then the pitch walked until the hook stops at its column
  function settleLook(p, want, solid) {
    const eye = { x: p.x, y: p.y + EYE, z: p.z }, tg = want.settle;
    const rw = Math.hypot(tg.x - p.x, tg.z - p.z);
    let look = { yaw: wrap((Math.atan2(-(tg.x - p.x), tg.z - p.z) * 180) / Math.PI), pitch: (-Math.atan2(tg.y - eye.y, rw) * 180) / Math.PI };
    for (let pass = 0; pass < AIM_SETTLE_PASSES; pass++) {
      const hit = anchorOf(p, look, solid);
      if (hit.reason) return { reason: hit.reason };
      const got = { x: hit.point.x - p.x, z: hit.point.z - p.z }, rg = Math.hypot(got.x, got.z);
      if (Math.hypot(hit.point.x - tg.x, hit.point.z - tg.z) <= AIM_SETTLE_NEAR) return { look, hit };
      const turn = wrap(((Math.atan2(-want.d.x, want.d.z) - Math.atan2(-got.x, got.z)) * 180) / Math.PI);
      look = { yaw: wrap(look.yaw + turn), pitch: Math.max(-89, Math.min(89, look.pitch + (rg - rw) * AIM_SETTLE_DEG_PER_BLOCK)) };
    }
    return { reason: "settled hook never stopped at its column" };
  }

  // a look's real hook (its path through the blocks), nudged once so its anchor lands on the one wanted: the hook
  // leaves from beside the eye, not from it
  function aimLook(p, want, solid) {
    if (want.settle) return settleLook(p, want, solid);
    let look = { yaw: want.yaw, pitch: want.pitch, reel: want.reel };
    for (let pass = 0; pass < 2; pass++) {
      const hit = anchorOf(p, look, solid);
      if (hit.reason) return { reason: hit.reason };
      const got = { x: hit.point.x - p.x, z: hit.point.z - p.z };
      if (pass) return { look, hit };
      const turn = wrap(((Math.atan2(-want.d.x, want.d.z) - Math.atan2(-got.x, got.z)) * 180) / Math.PI);
      const rw = Math.hypot(want.d.x, want.d.z), rg = Math.hypot(got.x, got.z);
      const c = Math.cos((look.pitch * Math.PI) / 180) * (rg > 0 ? rw / rg : 1);
      if (c > 1) return { look, hit };
      look = { ...look, yaw: wrap(look.yaw + turn), pitch: (Math.sign(look.pitch) || 1) * (Math.acos(c) * 180) / Math.PI };
    }
    return null;
  }

  // the best hop from p onto spot t, one look a step: step() is undefined while working, then { look, hop, spot } or
  // { reason } (counted in st)
  function spotAimer(p, t, nodes, solid, st) {
    const v = pullTo(p, t), looks = v ? settledLooks(p, v, solid).concat(looksFor(p, v)) : [];
    let i = 0, tries = 0, best = null, why = v ? "no look reaches its hook point" : "out of reach";
    const all = [];
    // flatter beats a little quicker: AIM_PITCH_DEG_PER_S of pitch costs a second
    const score = (c) => c.hop.gain - Math.abs(c.look.pitch) / AIM_PITCH_DEG_PER_S;
    return () => {
      if (i < looks.length && tries < AIM_SPOT_TRIES) {
        const a = aimLook(p, looks[i++], solid);
        if (!a || a.reason) { if (a) why = a.reason; return undefined; }
        tries++;
        const got = gridLand(p, a.hit.point, a.hit.ticks, a.hit.reel, nodes, solid);
        if (!got.hop) why = got.reason;
        else all.push({ look: a.look, hop: got.hop, spot: t });
        return undefined;
      }
      if (!all.length) return countWhy(st, why), { reason: why };
      // the rest in order, for the safety check to fall back on (a flatter reel 5 that fails it lost the whole spot)
      all.sort((a, b) => score(b) - score(a));
      best = { ...all[0], alts: all.slice(1) };
      return best;
    };
  }

  // aimed at landing spots on the walk from where the walk will have us when it's done, the best few checked for
  // safety, then aimed again from where we really are; each phase held to GRID_TICK_MS a tick. a brute-force look grid
  // was ~7ms a direction live on the stairs (11-19 14:03), so the search starts from the landing instead
  // null for a clear loser, and for a weak hop until nothing better has come for a while
  function worthTaking(plan, p, t, now) {
    if (!plan) return plan;
    const loser = plan.saves < LOSER_SAVES ? `saves ${plan.saves.toFixed(0)} blocks` : t && LOSER_FROM.some((o) => Math.hypot(p.x - t.x - o.dx, p.z - t.z - o.dz) <= LOSER_FROM_R && Math.abs(p.y - t.y - o.dy) <= LOSER_FROM_DY) ? "a take-off that never works" : null;
    if (loser) {
      log("GRAPPLE", `hop passed over from ${fmt(p)}: ${loser} (${plan.gain.toFixed(1)}s)`);
      return null;
    }
    const weak = plan.gain < WEAK_GAIN_S || flat(p, plan.land) < WEAK_FLAT || (plan.cast.pitch < WEAK_STEEP_PITCH && plan.gain < WEAK_STEEP_GAIN_S);
    if (!weak) {
      weakSince = 0;
      return plan;
    }
    if (!weakSince || now - weakSeenAt > WEAK_STALE_MS) weakSince = now;
    weakSeenAt = now;
    if (now - weakSince >= WEAK_WAIT_MS) {
      weakSince = 0;
      log("GRAPPLE", `weak hop (${plan.gain.toFixed(1)}s) taken: nothing better for ${WEAK_WAIT_MS / 1000}s`);
      return plan;
    }
    log("GRAPPLE", `weak hop (${plan.gain.toFixed(1)}s) from ${fmt(p)} kept back for a better one`);
    return null;
  }

  function gridPlan(nodes, here, solid, now) {
    if (!gridSearch || gridSearch.nodes !== nodes) {
      if (now - consideredAt < CONSIDER_MS) return null;
      consideredAt = now;
      const moving = Math.hypot(player.motionX(), player.motionZ()) > 0.05;
      const guess = moving ? aheadOnWalk(nodes, here, Math.min(AIM_AHEAD_BLOCKS, moveBps * aimAheadS)) : null;
      if (guess) guess.y = walkFeet(guess, here, solid);
      const p = guess || here;
      gridSearch = { phase: "aim", nodes, p: { ...p }, from: { ...here }, ahead: flat(here, p), solid, spots: aimSpots(nodes, p), next: 0, cands: [], ci: 0, safe: [], ri: 0, why: {}, tol: {}, recheck: {}, ms: 0, aimMs: 0, startedAt: Date.now(), ticks: 0 };
    }
    const s = gridSearch;
    s.ticks++;
    const t0 = Date.now(), until = t0 + GRID_TICK_MS;
    const byGain = (a, b) => b.hop.gain - a.hop.gain;
    if (s.phase === "aim") {
      while (s.next < s.spots.length && Date.now() < until) {
        if (!s.aimer) s.aimer = spotAimer(s.p, s.spots[s.next], nodes, s.solid, s.why);
        const got = s.aimer();
        if (got === undefined) continue;
        s.aimer = null;
        s.next++;
        if (got.hop) s.cands.push(got);
      }
      s.aimMs += Date.now() - t0;
      if (s.next >= s.spots.length) {
        s.phase = "safe";
        s.cands.sort(byGain);
        if (!gridSaidCost) {
          gridSaidCost = true;
          log("GRAPPLE", `aim search cost: ${s.spots.length} landing spots in ${s.aimMs}ms over ${s.ticks} ticks, ${s.spots.length ? Math.round((s.aimMs * 1000) / s.spots.length) : 0}us a spot, ${s.cands.length} hop(s) onto the walk`);
        }
      }
    }
    if (s.phase === "safe") {
      while (s.ci < s.cands.length && s.safe.length < GRID_KEEP && Date.now() < until) {
        const c = s.cands[s.ci];
        if (!c.steps) { c.steps = gridSafeSteps(s.p, c.look, c.hop, nodes, s.solid, s.tol); c.si = 0; }
        if (!c.steps[c.si++]()) {
          const alt = c.alts && c.alts.shift();
          if (alt) Object.assign(c, { look: alt.look, hop: alt.hop, steps: null });
          else s.ci++;
        } else if (c.si === c.steps.length) { s.safe.push(c); s.ci++; }
      }
      if (s.ci >= s.cands.length || s.safe.length >= GRID_KEEP) {
        aimAheadS = Math.max(AIM_AHEAD_MIN_S, Math.min(AIM_AHEAD_MAX_S, aimAheadS + (s.ticks * 0.05 - aimAheadS) * AIM_AHEAD_BLEND));
        s.phase = "arrive";
        s.checkingAt = Date.now();
      }
    }
    // planned for a point ahead: let the walk bring us there (closest approach) before aiming again from where we are
    if (s.phase === "arrive" && s.safe.length && s.ahead > PREDICT_SAME) {
      const d = flat(here, s.p);
      s.toGo = d;
      if (d > PREDICT_SAME && Date.now() - s.checkingAt < GRID_ARRIVE_MS + (s.ahead / WALK_BPS) * 1000 && !(s.closest !== undefined && d > s.closest + 0.3)) {
        s.closest = Math.min(s.closest === undefined ? d : s.closest, d);
        s.ms += Date.now() - t0;
        return undefined;
      }
    }
    if (s.phase === "arrive") s.phase = "recheck";
    // each safe hop's spot aimed at again from wherever the walk has us by then, one at least a tick
    let did = 0;
    while (s.phase === "recheck" && s.ri < s.safe.length && (!did || Date.now() < t0 + GRID_RECHECK_MS)) {
      did++;
      const c = s.safe[s.ri];
      if (!s.re) s.re = { aim: spotAimer(here, c.spot, nodes, solid, s.recheck), got: null, steps: null, si: 0 };
      const r = s.re;
      if (!r.got) {
        const got = r.aim();
        if (got === undefined) continue;
        if (!got.hop) { s.re = null; s.ri++; continue; }
        r.got = got;
        r.steps = gridSafeSteps(here, got.look, got.hop, nodes, solid, s.recheck);
        continue;
      }
      if (!r.steps[r.si++]()) {
        const alt = r.got.alts && r.got.alts.shift();
        if (alt) Object.assign(r, { got: { ...alt, alts: r.got.alts }, steps: gridSafeSteps(here, alt.look, alt.hop, nodes, solid, s.recheck), si: 0 });
        else { s.re = null; s.ri++; }
        continue;
      }
      if (r.si < r.steps.length) continue;
      gridSearch = null;
      return { key: "grid", cast: r.got.look, running: true, at: goalOf(), spot: c.spot, area: `aimed at ${fmt(c.spot)} on the walk`, ...r.got.hop };
    }
    s.ms += Date.now() - t0;
    if (s.phase !== "recheck" || s.ri < s.safe.length) return undefined;
    gridSearch = null;
    // nothing on the move: the next search starts straight away from further on
    if (s.ahead > 0) consideredAt = 0;
    if (now - aimedSaidAt >= AIMED_SAY_MS) {
      aimedSaidAt = now;
      const top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => `${k} x${v}`).join(", ");
      const lost = s.safe.length ? `; ${s.safe.length} safe from ${fmt(s.p)} failed again from ${fmt(here)} (${top(s.recheck, 3)})` : "";
      log("GRAPPLE", `no safe hop worth ${GRID_MIN_GAIN_S}s+ on the walk; walking on (${s.spots.length} landing spots from ${fmt(s.p)}, ${s.aimMs}ms of ${s.ms}ms over ${s.ticks} ticks, ${s.cands.length} hop(s) onto the walk${s.ci ? `, ${s.ci} safety-checked, unsafe: ${top(s.tol, 3) || "none"}` : ""}; ${top(s.why, 4)}${lost})`);
    }
    return null;
  }

  // a grid hop the walk carried us off while aiming: looks around the planned one from here, safe as the grid's
  function gridReaim(p, plan, nodes, solid) {
    let best = null;
    for (const dy of REAIM_YAWS) {
      for (const dp of REAIM_PITCHES) {
        const look = { yaw: wrap(plan.cast.yaw + dy), pitch: plan.cast.pitch + dp, ...(plan.cast.reel ? { reel: plan.cast.reel } : {}) };
        const got = gridHop(p, look, nodes, solid);
        if (!got.hop || (best && got.hop.gain <= best.gain) || !gridSafe(p, look, got.hop, nodes, solid, null)) continue;
        best = { ...plan, ...got.hop, cast: look };
      }
    }
    return best;
  }

  function aimedPlan(nodes, p, solid, now) {
    const t = aimTarget ? aimTarget() : null;
    if (!t) return null;
    const eye = { x: p.x, y: p.y + EYE, z: p.z };
    const dx = t.x - eye.x, dy = t.y - eye.y, dz = t.z - eye.z;
    const out = Math.hypot(dx, dz);
    const say = (why) => {
      if (now - aimedSaidAt < AIMED_SAY_MS) return null;
      aimedSaidAt = now;
      log("GRAPPLE", `no aimed hop at ${fmt(t)} from ${fmt(p)}, ${out.toFixed(1)} away: ${why}`);
      return null;
    };
    if (out > AIM_REACH_MAX || out < AIM_MIN_PROGRESS) return null;
    // the walk has to still be running toward the target: at or past its end, aiming back there hops backwards
    if (flat(p, nodes[nodes.length - 1]) <= AIM_MIN_PROGRESS) return null;
    const ahead = nodes[Math.min(nearestIndex(nodes, p) + 1, nodes.length - 1)];
    if (flat(ahead, t) >= out) return null;
    const at = wrap((Math.atan2(dz, dx) * 180) / Math.PI - 90);
    const atPitch = (-Math.atan2(dy, out) * 180) / Math.PI;
    const st = {};
    const candidates = [];
    for (const dyaw of AIM_FAN_YAW) {
      for (const dpitch of AIM_FAN_PITCH) {
        const look = { yaw: wrap(at + dyaw), pitch: Math.max(PITCH_UP, Math.min(PITCH_DOWN_MAX, atPitch + dpitch)) };
        const got = aimedHop(p, look, t, solid, JUMP_LIFT, false, true, nodes);
        if (!got.hop) {
          st[got.reason] = (st[got.reason] || 0) + 1;
          continue;
        }
        candidates.push({ look, hop: got.hop });
      }
    }
    candidates.sort((a, b) => b.hop.gain - a.hop.gain || Math.abs(a.look.pitch) - Math.abs(b.look.pitch));
    if (!candidates.length) return say(`nothing in the fan around (${at.toFixed(1)}, ${atPitch.toFixed(1)}) works: ${whyNot(st)}`);
    for (const candidate of candidates) {
      if (aimedForgiving(p, candidate.look, t, solid, st)) return { key: "aimed", cast: candidate.look, running: true, at: t, ...candidate.hop };
    }
    const best = candidates[0];
    return say(`its hook onto ${fmt(best.hop.anchor)} would get ${best.hop.saves.toFixed(0)} closer (${best.hop.gain.toFixed(1)}s) but ${whyNot(st)}`);
  }

  // which walk nodes a search from p aims at, the yaws and how far down it looks
  function layout(nodes, p) {
    const i0 = nearestIndex(nodes, p);
    const cum = cumulative(nodes, p, i0);
    const order = [];
    for (let j = i0 + 1; j < nodes.length; j++) {
      const r = flat(p, nodes[j]);
      if (r >= REACH_MIN && r <= REACH_MAX && cum[j] >= MIN_SAVE) order.push(j);
    }
    order.sort((x, y) => cum[y] - cum[x]);
    const yaws = [];
    for (const j of order.slice(0, CANDIDATES)) {
      const toward = wrap((Math.atan2(nodes[j].z - p.z, nodes[j].x - p.x) * 180) / Math.PI - 90);
      for (const off of YAW_OFFSETS) {
        const yaw = wrap(toward + off);
        if (!yaws.some((y) => Math.abs(wrap(y - yaw)) < YAW_SAME)) yaws.push(yaw);
      }
    }
    let steep = 0;
    for (const j of order.slice(0, CANDIDATES)) steep = Math.max(steep, (Math.atan2(p.y + EYE - nodes[j].y, flat(p, nodes[j])) * 180) / Math.PI);
    const pitchDown = Math.max(PITCH_DOWN, Math.min(PITCH_DOWN_MAX, Math.ceil(steep + PITCH_DOWN_EXTRA)));
    const step = pitchDown > PITCH_DOWN ? PITCH_STEP_STEEP : PITCH_STEP;
    return { i0, cum, order, yaws, pitchDown, step, looks: yaws.length * (Math.floor((pitchDown - PITCH_UP) / step) + 1) };
  }

  let keptTriedAt = new Map();
  function keptFrom(nodes, p, now) {
    const t0 = aimTarget ? aimTarget() : null;
    if (!t0) return null;
    for (const h of keptHopList()) {
      const from = { x: t0.x + h.dx, y: t0.y + h.dy, z: t0.z + h.dz };
      if (flat(from, p) > KEPT_HOP_NEAR || Math.abs(from.y - p.y) > KEPT_HOP_DY) continue;
      const key = `${h.dx},${h.dz}`;
      if (now - (keptTriedAt.get(key) || 0) < CONSIDER_MS) continue;
      keptTriedAt.set(key, now);
      const i0 = nearestIndex(nodes, p), solid = blocksAround(p), st = {};
      const got = hopFrom(p, { yaw: h.yaw, pitch: h.pitch }, nodes, i0, cumulative(nodes, p, i0), solid, st, MIN_SAVE);
      if (!got) {
        log("GRAPPLE", `kept hop from ${fmt(from)} doesn't land on this walk from ${fmt(p)} (${whyNot(st)})`);
        continue;
      }
      log("GRAPPLE", `kept hop from ${fmt(from)}, ${flat(from, p).toFixed(1)} off: casting it, no search`);
      return { key: `kept ${key}`, cast: { yaw: h.yaw, pitch: h.pitch }, ...got };
    }
    return null;
  }

