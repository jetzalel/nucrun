  function aimStep(now) {
    if (now - hop.at > AIM_MS) return abandon(`never lined up in ${AIM_MS}ms`);
    holdHook(hop.slot);
    // nav keeps forward held while the look swings onto the hook, so a hook far off the walk's heading walks us off
    // the walk (11-17 m143BC: 40 off on the guardian stairs, into a corner the walk then stalled in, 5x)
    if (hop.plan.running && !hop.walkHeld) {
      const vx = player.motionX(), vz = player.motionZ();
      const off = Math.hypot(vx, vz) > 0.05 ? Math.abs(wrap(hop.plan.cast.yaw - wrap((Math.atan2(vz, vx) * 180) / Math.PI - 90))) : 0;
      if (off > AIM_WALK_YAW) {
        nav.stop();
        player.resetWASD();
        hop.walkHeld = true;
        log("GRAPPLE", `hook look ${off.toFixed(0)} off the walk's heading: walk held while aiming`);
      }
    }
    if (player.heldItemSlot() !== hop.slot || now - hop.at < 100 || !rotation.generalIsDone()) return "busy";
    // mid sprint-jump the hook keeps our fall as well, which the flight model does not carry: wait for the ground
    if (hop.plan.running && !player.onGround()) return "busy";
    // a grid hop is cast once we've stopped: still sliding, the look is judged from somewhere we won't be
    if (hop.plan.spot && Math.hypot(player.motionX(), player.motionZ()) > STOP_SLIDE && now - hop.at < STOP_WAIT_MS) return "busy";
    if (hop.respotAt && !player.onGround()) return "busy";
    const p = player.pos();
    const nodes = hop.nodes, i0 = nearestIndex(nodes, p), solid = blocksAround(p);
    const live = { yaw: wrap(player.yaw()), pitch: player.pitch(), ...(hop.plan.cast.reel ? { reel: hop.plan.cast.reel } : {}) };
    // nav steers the look again every tick it drives the walk, so the aim has to be held, not set once
    if (hop.plan.running) {
      rotation.pathFindStopRotation();
      rotation.generalRotateToYawPitch(hop.plan.cast.yaw, hop.plan.cast.pitch);
    }
    // a hop aimed at a landing spot: the walk carries us on while the look swings round (11-19 14:17/14:20: 3 blocks,
    // the hook 4.9 off the planned one), so the look held has to land on that spot from here, else it's aimed again
    if (goalOf && hop.plan.spot) {
      const spot = hop.plan.spot, held = gridHop(p, live, nodes, solid).hop;
      // the look held is cast if it lands on the walk worth the trip, wherever along it: held to its spot, a few degrees
      // off at a steep throw sent it round 6 re-aims and the hop was dropped (11-19 15:02, 16:12, 16:21, 16:33)
      if (!held || held.gain < GRID_MIN_GAIN_S || (flat(held.land, spot) > GRID_LAND_NODE && held.saves < hop.plan.saves - GRID_SAFE_LOSS)) {
        if (++hop.aims > AIM_SPOT_REAIMS) return abandon(`aimed at ${fmt(spot)} ${AIM_SPOT_REAIMS} times and the walk keeps taking the look off it`, 0);
        // chasing the walk with the look never catches up on a slow turn: the walk waits for this one
        if (!hop.walkHeld) {
          nav.stop();
          player.resetWASD();
          hop.walkHeld = true;
        }
        // the walk carried us on while the hop was held for the feet (11-20: 0.5 off, both 1.7s hops dropped): the
        // look planned is kept while it still lands on the walk from here
        const kept = gridHop(p, hop.plan.cast, nodes, solid).hop;
        if (kept && kept.gain >= GRID_MIN_GAIN_S && flat(kept.land, spot) <= GRID_LAND_NODE) {
          rotation.generalRotateToYawPitch(hop.plan.cast.yaw, hop.plan.cast.pitch);
          return "busy";
        }
        const aim = spotAimer(p, spot, nodes, solid, null);
        let got;
        while ((got = aim()) === undefined);
        if (!got.hop || got.hop.gain < GRID_MIN_GAIN_S) {
          // the turn carried us off the one look: stood still, the spot once more, then others on the walk by it, once
          if (!hop.respotAt) {
            hop.respotAt = hop.at = now;
            log("GRAPPLE", `no look lands on ${fmt(spot)} from ${fmt(p)} any more, stopping to aim again`);
            return "busy";
          }
          const near = respot(p, spot, nodes, solid);
          if (!near) return abandon(`from ${fmt(p)} no look lands on ${fmt(spot)} any more, looking again`, 0);
          got = near;
          hop.plan = { ...hop.plan, spot: near.spot };
        }
        log("GRAPPLE", `re-aimed at ${fmt(spot)} from ${fmt(p)}, walk held: (${got.look.yaw.toFixed(1)}, ${got.look.pitch.toFixed(1)}${got.look.reel ? `, reel ${got.look.reel}` : ""}), landing ~${fmt(got.hop.land)}, ${got.hop.gain.toFixed(1)}s quicker than walking`);
        hop.plan = { ...hop.plan, ...got.hop, cast: got.look };
        rotation.generalRotateToYawPitch(got.look.yaw, got.look.pitch);
        hop.at = now - 100;
        return "busy";
      }
      if (d3(held.anchor, hop.plan.anchor) > 0.5) log("GRAPPLE", `hook onto ${fmt(held.anchor)} re-taken at the cast, ${d3(held.anchor, hop.plan.anchor).toFixed(1)} from the planned anchor, still landing ${flat(held.land, spot).toFixed(1)} from ${fmt(spot)}, ${held.saves.toFixed(0)} of the ${hop.plan.saves.toFixed(0)} planned`);
      hop.plan = { ...hop.plan, cast: live, ...held };
    } else {
      // the hook keeps whatever motion we have when it leaves, which is not what we had when the hop was planned:
      // re-model it from here and keep that, or the settle check measures against a stale anchor
      // a searched or kept hop cast on the run is judged by the walk, as it was planned; an aimed one by its target
      const byWalk = hop.plan.running && !!hop.plan.was;
      const fresh = !hop.plan.running ? null : byWalk ? runHop(p, live, nodes, solid) : goalOf ? gridHop(p, live, nodes, solid).hop : aimedHop(p, live, hop.plan.at, solid, JUMP_LIFT, false, false, nodes).hop;
      if (fresh && byWalk && live.pitch > 0 && flat(p, fresh.anchor) < AIM_ANCHOR_MIN * 2) {
        const forward = reaim(p, live, nodes, solid, {}, true);
        if (forward && forward.cast.pitch < live.pitch && forward.gain > fresh.gain + 0.5) {
          hop.plan = { ...hop.plan, ...forward };
          rotation.generalRotateToYawPitch(forward.cast.yaw, forward.cast.pitch);
          log("GRAPPLE", `short downward hook replaced by forward aim (${forward.cast.yaw.toFixed(1)}, ${forward.cast.pitch.toFixed(1)}), ${forward.gain.toFixed(1)}s quicker than walking`);
          return "busy";
        }
      }
      if (fresh) {
        const moved = d3(fresh.anchor, hop.plan.anchor);
        if (moved > 0.5) {
          log("GRAPPLE", `hook onto ${fmt(fresh.anchor)} re-taken at the cast, ${moved.toFixed(1)} from the planned anchor`);
        }
        hop.plan = { ...hop.plan, cast: live, ...fresh };
      }
      const stillOn = hop.plan.running
        ? !!fresh
        : !!hopFrom(p, live, nodes, i0, cumulative(nodes, p, i0), solid, null, VERIFY_SAVE);
      if (!stillOn) {
        const aimSt = {};
        const aimedOnly = hop.plan.running && !byWalk;
        let better = ++hop.aims > AIM_TRIES ? null
          : aimedOnly ? goalOf ? gridReaim(p, hop.plan, nodes, solid) : aimedPlan(nodes, p, solid, now)
          : reaim(p, hop.plan.cast, nodes, solid, aimSt, hop.plan.running);
        if (better && byWalk) better = { ...better, running: true, at: hop.plan.at, was: hop.plan.was };
        if (!better) {
          const why = aimedOnly ? "" : ` (${whyNot(aimSt)})`;
          return abandon(`from ${fmt(p)} no look near (${hop.plan.cast.yaw.toFixed(1)}, ${hop.plan.cast.pitch.toFixed(1)}) still ${aimedOnly ? "gets closer" : "hops onto the walk"}, looking again${why}`, 0);
        }
        log("GRAPPLE", `re-aimed from ${fmt(p)}: (${better.cast.yaw.toFixed(1)}, ${better.cast.pitch.toFixed(1)}), landing ~${fmt(better.land)}, ${better.gain.toFixed(1)}s quicker than walking`);
        hop.plan = better;
        rotation.generalRotateToYawPitch(better.cast.yaw, better.cast.pitch);
        hop.at = now - 100;
        return "busy";
      }
    }
    if (!player.rightClick()) return "busy";
    if (hop.plan.running) {
      nav.stop();
      player.resetWASD();
    }
    // what the samples that follow get measured against when the flight model is fitted again
    log("GRAPPLE", hop.plan.reel ? `cast: an air reel, the model has the hook at ${fmt(hop.plan.anchor)} ${hop.plan.reel} ticks on` : `cast: the model has the hook stopping at ${fmt(hop.plan.anchor)} after ${hop.plan.ticks.toFixed(1)} ticks`);
    hop.phase = "cast";
    hop.castAt = now;
    hop.castFrom = player.pos();
    hop.castLook = { yaw: wrap(player.yaw()), pitch: player.pitch() };
    hop.last = null;
    hop.still = 0;
    hop.steady = null;
    return "busy";
  }

  // what a reel with the hook at `at` does, judged as the settled hook is
  function judgeAt(p, at, nodes, solid) {
    const d = { x: at.x - p.x, z: at.z - p.z };
    if (hop.plan.running && !hop.plan.was) {
      const s = aimedSettled(p, at, hop.plan.at, solid, nodes);
      return s.there ? { ...s.there, v: pullFor(d) } : null;
    }
    const i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const s = landingResult(p, d, 1, nodes, i0, cum, solid, JUMP_LIFT, false, VERIFY_SAVE);
    if (!s.there || !liftProof(p, d, nodes, i0, cum, solid)) return null;
    return { ...s.there, v: pullFor(d) };
  }

  // a reel while the hook still flies: every lead the server's hook may be at has to land safely and save about what
  // waiting for this hook to stop would (11-18 03:03: held to the plan, a hook stopping 1 short was never reeled
  // early, then reeled settled anyway); the middle lead is what we expect. { why } when not
  function earlyPlan(now, at, p, leads) {
    if (!hop.last || now - hop.castAt < EARLY_MIN_MS) return { why: "too soon" };
    const dt = Math.max(1, Math.round((now - hop.lastAt) / TICK_MS));
    const move = { x: (at.x - hop.last.x) / dt, y: (at.y - hop.last.y) / dt, z: (at.z - hop.last.z) / dt };
    const flying = Math.hypot(move.x, move.y, move.z) >= HOOK_STILL_RUN;
    // at the click a hook that has just stopped is judged where it is
    if (!flying && leads === EARLY_LEADS_JUMP) return { why: "hook stopped" };
    if (flying && leads === EARLY_LEADS_REEL && hop.phase === "cast") return { why: "stall moving again" };
    const solid = blocksAround(p);
    const rest = flying ? judgeAt(p, hookAhead(at, move, HOOK_TICKS_MAX, solid), hop.nodes, solid) : null;
    // an air reel's planned landing is the whole point: its hook settling later lands past it. a grid hop was proved
    // safe losing up to GRID_SAFE_LOSS, so its reel may lose that much too
    const need = Math.max(SETTLE_SAVE_MIN, SETTLE_SAVE_SHARE * hop.plan.saves, rest ? rest.saves - EARLY_GIVE : 0, hop.plan.reel ? hop.plan.saves - (hop.plan.key === "grid" ? Math.max(GRID_SAFE_LOSS, hop.plan.saves * GRID_SAFE_LOSS_SHARE) : EARLY_GIVE) : 0);
    // a hook paused in the air may move on: its pull from a tick further on has to land as well
    if (!flying && hop.flyMove && !solidAt(at)) {
      const m = hop.flyMove, on = { x: at.x + m.x * AIR_RESUME_TICKS, y: at.y + m.y * AIR_RESUME_TICKS, z: at.z + m.z * AIR_RESUME_TICKS };
      const j = judgeAt(p, on, hop.nodes, solid);
      if (!j) return { why: `stalled, unsafe if it moves on` };
      if (j.saves < need) return { why: `stalled, saves ${j.saves.toFixed(0)} < ${need.toFixed(0)} if it moves on` };
    }
    // a grid air reel at its planned tick only needs the middle lead to land: its plan proved reel +-1 safe, and asking
    // all three let the hook fly past the window (11-19 14:20: never reeled, never settled, abandoned)
    const planned = flying && hop.plan.key === "grid" && hop.plan.reel && Math.abs((now - hop.castAt) / TICK_MS + leads[1] - hop.plan.reel) <= PLANNED_REEL_WINDOW;
    const use = !flying ? [0] : planned ? [leads[1]] : leads, midAt = planned ? 0 : 1;
    let mid = null;
    for (const [i, lead] of use.entries()) {
      const a = flying ? hookAhead(at, move, lead, solid) : at;
      const j = judgeAt(p, a, hop.nodes, solid);
      if (!j) return { why: `${lead} on: unsafe` };
      if (j.saves < need) return { why: `${lead} on: saves ${j.saves.toFixed(0)} < ${need.toFixed(0)}` };
      if (i === midAt || !flying) mid = { ...j, anchor: a, hook: at, move, lead: flying ? lead : 0, planned };
    }
    return mid;
  }

  function solidAt(at) {
    const here = world.code({ x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) });
    const under = world.code({ x: Math.floor(at.x), y: Math.floor(at.y - 0.05), z: Math.floor(at.z) });
    return scan.isSolid(here) || scan.isSolid(under);
  }

  function trackHook(now, at) {
    if (hop.last) {
      const dt = Math.max(1, Math.round((now - hop.lastAt) / TICK_MS));
      const move = { x: (at.x - hop.last.x) / dt, y: (at.y - hop.last.y) / dt, z: (at.z - hop.last.z) / dt };
      if (Math.hypot(move.x, move.y, move.z) >= HOOK_STILL_RUN) hop.flyMove = move;
    }
    hop.last = at;
    hop.lastAt = now;
  }

  // how many ticks on from our last sample the server's hook was, from the pull it sent (capped axes say nothing)
  function earlyLeadSeen(v) {
    const e = hop.early, m = e.move;
    let num = 0, den = 0;
    for (const k of ["x", "z"]) {
      if (Math.abs(v[k]) >= PULL_CAP - 0.01) continue;
      num += (v[k] / PULL_PER_BLOCK - (e.hook[k] - hop.from[k])) * m[k];
      den += m[k] * m[k];
    }
    return den < 1e-4 ? `pull capped, its lead unseen (expected ${e.lead} ticks)` : `the pull points ${(num / den).toFixed(1)} ticks on from the hook's last sample (expected ${e.lead})`;
  }

  function castStep(now) {
    const heard = heardBack(now);
    if (heard) return heard;
    const hook = player.fishingHook();
    if (!hook) return now - hop.castAt > HOOK_SPAWN_MS ? abandon("no hook came out") : "busy";
    const at = { x: hook.x, y: hook.y, z: hook.z };
    const settleWithin = hop.plan.running ? HOOK_STILL_RUN : HOOK_STILL;
    if (!hop.steady || d3(at, hop.steady.p) >= settleWithin) hop.steady = { p: at, at: now };
    hop.still = hop.last && d3(at, hop.last) < settleWithin ? hop.still + 1 : 0;
    // a hook stopped in the air on something the blocks don't show (03:19: 3 ticks at (311.6, 115.7) over air, then on
    // and down a wall, never settled) is reeled while it's there if its pull from there lands well
    const airStall = hop.still >= AIR_STALL_TICKS && !solidAt(at);
    let early = (hop.earlyDrops || 0) >= EARLY_DROPS_MAX ? null : !player.onGround() ? { why: "in the air" } : earlyPlan(now, at, player.pos(), airStall ? EARLY_LEADS_REEL : EARLY_LEADS_JUMP);
    if (early && !early.why) early.stall = airStall;
    if (early && early.why) {
      (hop.earlyWhy = hop.earlyWhy || []).push(`${now - hop.castAt}ms ${early.why}`);
      if (hop.earlyWhy.length > EARLY_WHY_KEEP) hop.earlyWhy.shift();
      early = null;
    }
    trackHook(now, at);
    if (early) {
      player.setKey("jump", true);
      hop.phase = "jump";
      hop.jumpAt = now;
      hop.from = player.pos();
      hop.expect = { v: early.v, land: early.land };
      hop.early = early;
      log("GRAPPLE", `early reel: hook ${early.stall ? "stopped in the air" : "still flying"} at ${fmt(at)} (${Math.hypot(early.move.x, early.move.z).toFixed(2)} b/t), ${now - hop.castAt}ms after the cast; ${early.lead} ticks on its pull lands ~${fmt(early.land)}, saves ${early.saves.toFixed(0)} of the ${hop.plan.saves.toFixed(0)} planned${hop.plan.reel ? `; planned air reel at tick ${hop.plan.reel}, jumping at ~${((now - hop.castAt) / TICK_MS).toFixed(1)}` : ""}`);
      return "busy";
    }
    const late = now - hop.castAt > HOOK_SETTLE_MS + HOOK_MS_PER_TICK * hop.plan.ticks;
    if (hop.still < 2) return late ? abandon(`hook never settled, last at ${fmt(at)}`, 0) : "busy";
    // an early reel given up on at the click leaves us in the air: the settled reel jumps from the ground again
    if (hop.earlyDrops && !player.onGround()) return late ? abandon(`still in the air from a dropped early reel`, 0) : "busy";
    const hereCode = world.code({ x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) });
    const underCode = world.code({ x: Math.floor(at.x), y: Math.floor(at.y - 0.05), z: Math.floor(at.z) });
    if (!scan.isSolid(hereCode) && !scan.isSolid(underCode) && now - hop.steady.at < HOOK_AIR_STILL_MS) return "busy";
    if (!hop.plan.running && Math.hypot(player.motionX(), player.motionZ()) > STILL) return late ? abandon(`still sliding ${fmt(player.pos())} when the hook settled`, 0) : "busy";
    const p = player.pos();
    const v = pullFor({ x: at.x - p.x, z: at.z - p.z });
    const solid = blocksAround(p);
    const land = fly(p, v, solid);
    const nodes = hop.nodes, i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const aimed = hop.plan.running && !hop.plan.was;
    const settled = aimed
      ? aimedSettled(p, at, hop.plan.at, solid, nodes)
      : landingResult(p, { x: at.x - p.x, z: at.z - p.z }, 1, nodes, i0, cum, solid, JUMP_LIFT, false, VERIFY_SAVE);
    const lifts = aimed || liftProof(p, { x: at.x - p.x, z: at.z - p.z }, nodes, i0, cum, solid);
    // the hook stopped well short of where the model sent it: something it reads as open caught it. let go (the
    // walk is still on), and keep that block solid for the hook from now on
    const from = hop.castFrom || p;
    if (flat(from, at) < flat(from, hop.plan.anchor) - SHORT_HOOK) {
      const t0 = aimTarget ? aimTarget() : null;
      const under = { x: Math.floor(at.x), y: Math.floor(at.y - 0.05), z: Math.floor(at.z) }, here = { x: Math.floor(at.x), y: Math.floor(at.y), z: Math.floor(at.z) };
      const name = (b) => `${typeof world.blockAt === "function" ? world.blockAt(b.x, b.y, b.z) : "?"} (code ${world.code(b)})`;
      // a hook sitting on a solid floor stopped on what's there (a stale read, now dropped); only one held up by nothing
      // the model knows of marks a blocker
      blocksAround = blockGrid();
      const floored = scan.isSolid(world.code(under));
      // a plant, or a second catch on the same spot, is real however solid the floor reads: 11-19 six hops off the
      // ledge at (386, 111, 334) caught at (384, 109, 327) and each was put down to a stale read
      const plant = typeof world.blockAt === "function" && PLANT.test(String(world.blockAt(here.x, here.y, here.z)));
      const again = CATCHES.some((c) => Math.hypot(c.x - at.x, c.y - at.y, c.z - at.z) <= CATCH_SAME);
      CATCHES.push({ x: at.x, y: at.y, z: at.z });
      if (CATCHES.length > CATCHES_MAX) CATCHES.shift();
      const keep = !floored || plant || again;
      if (keep) keepBlocker(here, t0);
      log("GRAPPLE", `hook caught short at ${fmt(at)}, ${flat(from, at).toFixed(1)} out of ${flat(from, hop.plan.anchor).toFixed(1)} planned: ${name(here)} at it, ${name(under)} under it; ${keep ? `kept solid for the hook${floored ? (plant ? " (a plant the hook catches on)" : " (caught here before)") : ""}` : "on a floor the model misread, block reads refreshed"}`);
    }
    const there = settled.there;
    // a pull that only gets us a little way now isn't worth the reel (11-12: 3.5 blocks for 2.8s)
    if (there && there.saves < Math.max(SETTLE_SAVE_MIN, SETTLE_SAVE_SHARE * hop.plan.saves)) return abandon(`hook settled at ${fmt(at)}: its pull now saves ${there.saves.toFixed(0)} of the ${hop.plan.saves.toFixed(0)} planned, letting go`, 0);
    if (!there || !lifts) return abandon(`hook settled at ${fmt(at)}, ${d3(at, hop.plan.anchor).toFixed(1)} from ${fmt(hop.plan.anchor)}: its pull lands ${land ? fmt(land) : "nowhere"}, ${there ? "its lift or fence tolerance isn't safe" : settled.reason} (planned ${hop.plan.saves.toFixed(0)} saved, ${hop.plan.gain.toFixed(1)}s)`, 0);
    if (hop.earlyWhy && hop.earlyWhy.length) log("GRAPPLE", `reeling settled, ${now - hop.castAt}ms after the cast; no early reel: ${hop.earlyWhy.join(", ")}`);
    player.setKey("jump", true);
    hop.phase = "jump";
    hop.jumpAt = now;
    hop.from = p;
    hop.expect = { v, land };
    return "busy";
  }

  function jumpStep(now) {
    const heard = heardBack(now);
    if (heard) return heard;
    if (hop.early) {
      const hook = player.fishingHook();
      const at = hook ? { x: hook.x, y: hook.y, z: hook.z } : null;
      // checked again at the click from where the jump left, with the shorter lead the click alone adds
      let again = at && !player.onGround() ? earlyPlan(now, at, hop.from, EARLY_LEADS_REEL) : null;
      const why = again && again.why;
      if (why) again = null;
      if (at) trackHook(now, at);
      if (!player.onGround() && !again) {
        player.setKey("jump", false);
        log("GRAPPLE", `early reel dropped at the click: ${at ? `hook at ${fmt(at)}, ${why}` : "no hook"}, waiting for it to settle`);
        if (!at) return abandon("hook gone before the early reel");
        Object.assign(hop, { phase: "cast", early: null, earlyDrops: (hop.earlyDrops || 0) + 1, still: 0, steady: null });
        return "busy";
      }
      if (again) Object.assign(hop, { expect: { v: again.v, land: again.land }, early: again });
    }
    if (player.onGround()) return now - hop.jumpAt > JUMP_MS ? abandon(`never left the ground in ${JUMP_MS}ms`) : "busy";
    player.setKey("jump", false);
    if (!player.rightClick()) return "busy";
    hop.phase = "pull";
    hop.reelAt = now;
    nextAt = now + COOLDOWN_MS;
    return "busy";
  }

  function pullStep(now) {
    const heard = heardBack(now);
    if (heard) return heard;
    const packetPull = motion && motion.at >= hop.reelAt && motion.v.y >= PULL_UP - 0.01;
    // 11-11 manual cast: the pull showed in the player's velocity (y 1.00) but no motion packet reached the script
    const vy = player.motionY(), velPull = !packetPull && vy >= PULL_UP - VEL_PULL_SLACK && (hop.lastVy === undefined || hop.lastVy < PULL_UP / 2);
    hop.lastVy = vy;
    if (packetPull || velPull) {
      noPulls = 0;
      const v = packetPull ? motion.v : { x: player.motionX(), y: vy, z: player.motionZ() }, e = hop.expect.v;
      if (velPull) log("GRAPPLE", "pull seen in the player's velocity, no motion packet");
      hop.actual = fly(hop.from, v, blocksAround(hop.from));
      log("GRAPPLE", `pulled ${fmt(v)} b/t ${now - hop.reelAt}ms after the reel, planned ${fmt(e)}`);
      if (hop.early) log("GRAPPLE", `early reel: ${earlyLeadSeen(v)}`);
      letGo();
      hop.phase = "flight";
      hop.flightAt = now;
      return "busy";
    }
    if (now - hop.reelAt <= PULL_MS) return "busy";
    if (++noPulls >= NO_PULLS_TO_STOP) {
      lobbyOff = `${noPulls} reels in a row without a pull`;
      log("GRAPPLE", `${lobbyOff}: off for this lobby`);
    }
    return abandon(`no pull ${PULL_MS}ms after the reel (hook at ${fmt(hop.plan.anchor)})`);
  }

  function flightStep(now) {
    if (now - hop.flightAt < LIFTOFF_MS || (!player.onGround() && now - hop.flightAt < FLIGHT_MS)) return "busy";
    const p = player.pos();
    const ms = now - hop.startedAt;
    hopMs = hopSamples ? Math.round(hopMs * (1 - HOP_MS_BLEND) + ms * HOP_MS_BLEND) : ms;
    hopSamples++;
    const t0 = aimTarget ? aimTarget() : null;
    if (!goalOf && t0 && hop.expect && d3(p, hop.expect.land) <= KEPT_LANDED_OFF && hop.castFrom && keepHop(hop.castFrom, hop.castLook || hop.plan.cast, t0, hop.plan.gain)) {
      log("GRAPPLE", `kept this hop for later trips and lobbies: from ${fmt(hop.castFrom)} (${hop.plan.gain.toFixed(1)}s)`);
    }
    log("GRAPPLE", `landed at ${fmt(p)} after ${ms}ms (hops cost ~${(hopMs / 1000).toFixed(1)}s over ${hopSamples}), ${flat(hop.from, p).toFixed(1)} flat from the jump, planned ${fmt(hop.expect.land)} (${d3(p, hop.expect.land).toFixed(1)} off), from the measured pull ${hop.actual ? `${fmt(hop.actual)} (${d3(p, hop.actual).toFixed(1)} off)` : "no landing"}`);
    hop = null;
    return "landed";
  }

  const STEPS = { aim: aimStep, cast: castStep, jump: jumpStep, pull: pullStep, flight: flightStep };

