  function askedToLeave() {
    if (!ASKED.leave) return false;
    if (run.native) {
      if (!run.native.handBack && !nativePaused()) Object.assign(run.native, { handBack: true, left: true, why: ASKED.leave });
      return false;
    }
    if (!LEAVE_STEPS.includes(run.step) || run.nativeAgain) return false;
    leaveNow();
    return true;
  }
  function leaveNow() {
    const why = ASKED.leave || "asked to leave", have = carried().length;
    ASKED.leave = null;
    run.noRetry = true;
    finish(ASKED.digOnly, `${why} (${have} tool(s) carried)`);
  }
  let traps = { centre: null, spots: [] };
  let itBad = { centre: null, keys: new Set() };

  function lobbyItBad() {
    if (!itBad.centre || flatDist(itBad.centre, run.center) > HANDED_SAME_CENTRE) itBad = { centre: run.center, keys: new Set() };
    return itBad.keys;
  }
  const blockKey = (b) => `${b.x},${b.y},${b.z}`;
  const covered = (x, y, z) => { for (let dy = 3; dy <= COVER_UP; dy++) if (world.isSolid({ x, y: y + dy, z })) return true; return false; };

  function lobbyTraps() {
    if (!traps.centre || flatDist(traps.centre, run.center) > HANDED_SAME_CENTRE) traps = { centre: run.center, spots: [] };
    traps.spots = traps.spots.filter((t) => Date.now() - t.at < TRAP_KEEP_MS);
    return traps.spots;
  }

  const trappedHere = (p) => lobbyTraps().some((t) => Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z) <= TRAP_RANGE);

  function forgetHanded() {
    handedIn = { centre: null, types: new Set(), at: 0 };
  }

  function markDone(type) {
    run.done[type] = true;
    run.remembered.delete(type);
    if (tracer.jadeUsedAt() > handedIn.at) forgetHanded();
    if (!handedIn.centre || flatDist(handedIn.centre, run.center) > HANDED_SAME_CENTRE) handedIn = { centre: run.center, types: new Set(), at: 0 };
    handedIn.types.add(type);
    handedIn.at = Date.now();
  }

  // 11-06: an etherwarp cast with the crosshair on the Keeper of diamond handed his axe in mid-flight; unseen, the
  // detector macro dug 287s for an item already returned
  function noticeReturns() {
    let ms = run.returnScanMs;
    for (let m = tracer.chatSince(ms, RETURNED); m; m = tracer.chatSince(ms, RETURNED)) {
      ms = m.ms + 1;
      const t = RETURNED_TYPE[RETURNED.exec(m.text)[1].toLowerCase()];
      if (run.done[t]) continue;
      markDone(t);
      tracer.log("GIVE", `${t} returned outside a give (step ${run.step}): "${m.text}"`);
    }
    run.returnScanMs = ms;
  }

  function crystalClaimed() {
    run.crystalDone = true;
    forgetHanded();
  }

  // refused with keepers only remembered as done (11-22 bug report: claimed by hand, so the next runs never dug)
  function huntAgain(why) {
    if (!run.remembered.size) return false;
    say(`§e"${why}": forgetting the earlier hand-ins (${[...run.remembered].join(", ")}), getting the tools`);
    for (const t of run.remembered) run.done[t] = false;
    run.remembered.clear();
    forgetHanded();
    stopWarps();
    releaseControls();
    Object.assign(run, { allDone: false, allCarried: false, keeper: null, keeperMode: null, claimMode: null, claimSpot: null, claimPlan: null, clicker: null, roofFailed: false, warp: null, walk: null });
    if (options && options.fromStorage() && TYPES.some((t) => !run.done[t] && !findItem(ITEMS[t]).anywhere)) enter("fetch");
    else decide();
    return true;
  }

  function say(msg) {
    script.chat(`§aMines Run: §f${msg}`);
    tracer.log("RUN", msg);
  }

  // walker.failed() can still hold the previous walk's result for a tick or two after a new walkTo (precursor stopped
  // 0.4s into a slab walk that worked fine the next run), and a real miss often works on a second ask: a failure only
  // counts once the walk has settled, and the same walk is asked for again once before the run gives up
  function walk(target, options) {
    run.walk = { target, options, at: Date.now(), retries: 0 };
    return walker.walkTo(target, options);
  }

  const walkSettled = () => !run.walk || Date.now() - run.walk.at >= WALK_SETTLE_MS;
  // walker.finished() has the same stale tick or two as failed()
  const walkDone = () => !!run.walk && walkSettled() && walker.finished();

  function walkFailed() {
    const w = run && run.walk;
    if (!w || Date.now() - w.at < WALK_SETTLE_MS || !walker.failed()) return false;
    if (w.retries >= WALK_RETRIES) return true;
    w.retries++;
    w.at = Date.now();
    walker.stop();
    const ok = walker.walkTo(w.target, w.options);
    tracer.log("WARN", `nav failed toward ${fmt(w.target)} from ${fmt(player.pos())}, asking again (retry ${w.retries}) started=${ok}`);
    return !ok;
  }

  // a failed step goes back to an earlier one (RECOVER) instead of ending the run, within runstat.js's budget;
  // stops the player or the game caused, and missing items, never retry
  const RECOVER = {
    // the treasure hunt and the hand-ins are left alone: their own retries already cover what's safe to redo
    travel: { to: "travel", reset: () => ({ warp: null }) },
    toKeeper: { to: "toKeeper", reset: () => ({ warp: null, walk: null }) },
    toClaim: { to: "toClaim", reset: () => ({ warp: null, walk: null }) },
    // nothing in reach or the crosshair never on the box: plan the spot again
    claim: { to: "toClaim", reset: () => ({ warp: null, walk: null }) },
  };

  function recover(reason) {
    const r = RECOVER[run.step];
    if (!r || run.noRetry || !stats.canRecover(reason)) return false;
    const from = run.step;
    stats.recover(from, r.to, reason);
    say(`§e${reason}; retrying from ${r.to} (${stats.recoveries()}/${stats.max})`);
    if (run.travel) run.travel.stop();
    run.travel = null;
    walker.stop();
    stopWarps();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
    Object.assign(run, r.reset());
    enter(r.to);
    return true;
  }

  function finish(ok, reason) {
    if (!run) return;
    if (!ok && recover(reason)) return;
    // handing back mid-hunt (death, world change, toggled off) starts nuc run again, which drops or retries us
    if (run.native && run.native.t && run.native.t.running()) {
      tracer.log("NATIVE", `handing back from ${run.native.name}: ${reason}`);
      run.native.t.stop();
    }
    if (run.fetch) run.fetch.stop();
    if (run.ld) {
      loadout.reset();
      if (inventory.isOpen() && !(globalThis.__nucHelper && globalThis.__nucHelper())) inventory.close();
    }
    if (run.travel) run.travel.stop();
    releaseControls();
    stopWarps();
    player.setKey("sprint", false);
    player.setKey("sneak", false);
    player.setKey("jump", false);
    player.setKey("attack", false);
    say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
    tracer.stop(reason);
    stats.end(ok, reason);
    run = null;
    onEnd(ok);
  }

  function finishEarly(reason) {
    script.chat(`§aMines Run: §c${reason}`);
    tracer.stop(reason);
    if (!stats.active()) stats.begin();
    stats.end(false, reason);
    onEnd(false);
  }

  function enter(step) {
    // per-step counters start clean
    if (step === "toKeeper") {
      run.tries = 0;
      run.clickedAt = 0;
      run.aimedAt = 0;
      run.walkAt = 0;
      run.walkingToEntity = false;
      run.keeperMode = null;
      run.climb = null;
      run.walkPending = true;
    }
    if (step === "toClaim") {
      run.claimMode = null;
      run.walkPending = false;
      run.claimedAt = 0;
      run.clicks = 0;
      run.nextClick = 0;
      run.claimSpot = null;
      run.clicker = null;
    }
    if (step === "travel") run.travel = null;
    if (step === "hunt") run.walkAt = 0;
    stats.step(step);
    run.step = step;
    run.stepAt = Date.now();
    run.stepTicks = 0;
    say(`step ${step}`);
  }

  const elapsed = () => Date.now() - run.stepAt;

  // the etherwarp follower aims on its own; a leftover general or nav rotation fights it and no warp ever fires
  function releaseControls() {
    walker.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
  }

  function stopWarps() {
    walker.ether.stop();
    transmission.stop();
    if (run && run.warp && run.warp.blatant && run.warp.started) {
      etherwarp.stop();
      player.setKey("sneak", false);
    }
  }

  function findItem(match) {
    const found = [];
    for (let slot = 0; slot < 36; slot++) {
      const it = player.itemInfo(slot);
      if (it && (match.name.test(util.stripColor(it.name || "")) || match.id.test(it.id || ""))) found.push(slot);
    }
    return { hotbar: found.find((s) => s < 9) ?? -1, inventory: found.find((s) => s >= 9) ?? -1, anywhere: found.length };
  }

  const detector = () => findItem(DETECTOR);
  // keepers whose item is in the inventory and still owed
  const carried = () => TYPES.filter((t) => !run.done[t] && findItem(ITEMS[t]).anywhere > 0);

