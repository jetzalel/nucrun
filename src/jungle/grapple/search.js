  function startSearch(nodes, here, moving) {
    // how long this search will take, from its looks, and how far we'll have walked by then at the pace we're walking
    const expectMs = layout(nodes, here).looks * msPerLook;
    const guess = moving ? aheadOnWalk(nodes, here, Math.min(PREDICT_MAX, (moveBps * expectMs) / 1000)) : null;
    // the nodes' height between two of them is not where our feet will be: 11-12 a descending walk put the plan under
    // the floor, its pull landed 12 from where the settled hook's did and the hop was abandoned after 3s standing
    if (guess) guess.y = walkFeet(guess, here, blocksAround(here));
    const p = guess || here;
    const { i0, cum, order, yaws, pitchDown, step } = layout(nodes, p);
    flown = new Map();
    return { nodes, p, from: here, ahead: guess ? flat(here, p) : 0, i0, cum, solid: blocksAround(p), yaws, next: 0, pitch: pitchDown > PITCH_DOWN ? pitchDown : PITCH_UP, pitchDown, step, hops: [], checked: 0, looks: 0, targets: order.length, st: {}, startedAt: Date.now() };
  }

  function stepSearch(s) {
    const started = Date.now();
    const budget = s.pitchDown > PITCH_DOWN ? SEARCH_TICK_MS_STEEP : SEARCH_TICK_MS;
    const busy = (n) => n > 0 && Date.now() - started >= budget;
    let n = 0;
    // high over the walk the useful looks are the steep ones: those go first
    const steepFirst = s.pitchDown > PITCH_DOWN;
    const first = steepFirst ? s.pitchDown : PITCH_UP;
    while (s.next < s.yaws.length) {
      if (busy(n++)) return undefined;
      const yaw = s.yaws[s.next], pitch = s.pitch;
      s.looks++;
      const key = `${Math.round(yaw)},${pitch}`;
      if (!tried.has(key)) {
        const hop = hopFrom(s.p, { yaw, pitch }, s.nodes, s.i0, s.cum, s.solid, s.st);
        if (hop) {
          const h = { key, cast: { yaw, pitch }, ...hop };
          if (hop.gain >= EARLY_GAIN_S) {
            h.checked = true;
            if (forgiving(s.p, h.anchor, s.nodes, s.i0, s.cum, s.solid, s.st)) return h;
          }
          s.hops.push(h);
        }
      }
      s.pitch += steepFirst ? -s.step : s.step;
      if (steepFirst ? s.pitch < PITCH_UP : s.pitch > s.pitchDown) {
        s.pitch = first;
        s.next++;
        if (s.next === s.yaws.length) s.hops.sort((a, b) => b.gain - a.gain || Math.abs(a.cast.pitch) - Math.abs(b.cast.pitch));
      }
    }
    while (s.checked < s.hops.length) {
      if (busy(n++)) return undefined;
      const h = s.hops[s.checked++];
      if (!h.checked && forgiving(s.p, h.anchor, s.nodes, s.i0, s.cum, s.solid, s.st)) return h;
    }
    searchSummary(s);
    return null;
  }

  // one line per few seconds of empty searches, so a walk that never hops says why
  let summaryAt = 0;
  function searchSummary(s) {
    if (Date.now() - summaryAt < SUMMARY_MS) return;
    summaryAt = Date.now();
    const st = s.st, left = s.nodes.length - 1 - s.i0;
    const why = !s.targets ? `no walk node ${REACH_MIN}-${REACH_MAX} flat away that saves ${MIN_SAVE}+ blocks (${left} nodes left)`
      : `${s.targets} target node(s), ${s.yaws.length} yaws: ${whyNot(st)}, ${s.hops.length} not forgiving enough`;
    log("GRAPPLE", `no hop from ${fmt(s.p)}: ${why}; searched ${Date.now() - s.startedAt}ms while moving ${flat(s.p, player.pos()).toFixed(1)}`);
  }

  function holdHook(slot) {
    if (player.heldItemSlot() !== slot) player.setHeldItemSlot(slot);
  }

  function letGo() {
    if (!hop) return;
    player.setKey("jump", false);
    rotation.generalStopRotation();
    if (player.heldItemSlot() !== hop.slot) return;
    if (hop.prevSlot !== hop.slot) player.setHeldItemSlot(hop.prevSlot);
    else if (player.fishingHook()) player.setHeldItemSlot(player.etherwarpSlot() >= 0 && player.etherwarpSlot() !== hop.slot ? player.etherwarpSlot() : (hop.slot + 1) % 9);
  }

  function abandon(why, retryMs = RETRY_MS) {
    log("GRAPPLE", `hop abandoned: ${why}${hop.earlyWhy && hop.earlyWhy.length ? `; no early reel: ${hop.earlyWhy.join(", ")}` : ""}`);
    tried.add(hop.plan.key);
    letGo();
    hop = null;
    nextAt = Math.max(nextAt, Date.now() + retryMs);
    if (!retryMs) consideredAt = 0;
    return "abandoned";
  }

  function heardBack(now) {
    if (refusedAt >= hop.castAt) {
      const where = hop.from || player.pos();
      refusedSpots.push(where);
      const t = aimTarget ? aimTarget() : null;
      keepRefusal(where, t);
      return abandon(`the server refused the hook at ${fmt(where)}, no hop starts within ${REFUSED_RADIUS} of here again${t ? " (kept for later lobbies too)" : " this lobby"}`);
    }
    if (tooSoonAt >= hop.castAt) {
      nextAt = now + COOLDOWN_MS;
      return abandon("the hook was still on cooldown");
    }
    return null;
  }

  function begin(plan0, p, slot, nodes, now) {
    // every hop is cast on the run (user 11-12: searched and kept hops stopped the walk to cast); the hook is
    // re-modelled with our motion at the cast against the same target the aimed hops use
    const t0 = !plan0.running && aimTarget ? aimTarget() : null;
    const plan = t0 ? { ...plan0, running: true, at: t0, was: plan0.key } : plan0;
    hop = { phase: "aim", plan, nodes, slot, prevSlot: player.heldItemSlot(), at: now, startedAt: now, aims: 0 };
    // an aimed hop keeps the walk running (user 11-11): only the look is taken over. a grid hop stops it for the turn
    // (user 11-19): the 0.7-0.9s turn walked us 2.5 on and 2 down the stairs, and no look reached the spot from there
    if (!plan.running || plan.spot) {
      nav.stop();
      player.resetWASD();
      if (plan.spot) hop.walkHeld = true;
    }
    rotation.pathFindStopRotation();
    holdHook(slot);
    rotation.generalRotateToYawPitch(plan.cast.yaw, plan.cast.pitch);
    const how = plan.area ? `${plan.area}, chosen from loaded terrain` : plan.was ? `${/^kept/.test(plan.was) ? "kept" : "searched"}, cast on the run` : plan.running ? `aimed at ${fmt(plan.at)} on the run` : "searched";
    log("GRAPPLE", `hop from ${fmt(p)} (${how}): hook onto ${fmt(plan.anchor)} (yaw ${plan.cast.yaw.toFixed(1)}, pitch ${plan.cast.pitch.toFixed(1)}${plan.reel ? `, reeled in the air at tick ${plan.reel}` : ""}), landing ~${fmt(plan.land)} skips ${plan.saves.toFixed(0)} blocks of walk, ${plan.gain.toFixed(1)}s quicker`);
    return "busy";
  }

  // the hop from where we are now, with our motion carried by the hook, judged by the walk
  function runHop(p, look, nodes, solid) {
    const hit = hookFlight({ x: p.x, y: p.y + EYE, z: p.z }, look.yaw, look.pitch, solid, HOOK_TICKS_MAX, runVel());
    if (!hit || hit.ticks > HOOK_TICKS_MAX) return null;
    const i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const got = landingResult(p, { x: hit.point.x - p.x, z: hit.point.z - p.z }, 1, nodes, i0, cum, solid, JUMP_LIFT, false, VERIFY_SAVE);
    if (!got.there) return null;
    const hop = { anchor: hit.point, ticks: hit.ticks, ...got.there };
    hop.gain = secondsSaved(hop, p);
    return hop;
  }

  // another safe landing within RESPOT_R of the one planned, nearest first
  function respot(p, spot, nodes, solid) {
    const seen = new Set();
    const spots = aimSpots(nodes, p).filter((q) => d3(q, spot) <= RESPOT_R && !seen.has(fmt(q)) && seen.add(fmt(q)) && pullTo(p, q)).sort((a, b) => d3(a, spot) - d3(b, spot)).slice(0, RESPOT_TRIES);
    const until = Date.now() + RESPOT_MS;
    for (const q of spots) {
      const aim = spotAimer(p, q, nodes, solid, null);
      let got;
      while ((got = aim()) === undefined);
      for (const c of got.hop ? [got, ...(got.alts || [])] : []) {
        if (c.hop.gain >= GRID_MIN_GAIN_S && c.hop.saves >= LOSER_SAVES && gridSafe(p, c.look, c.hop, nodes, solid, {})) return c;
        if (Date.now() > until) return null;
      }
    }
    return null;
  }

