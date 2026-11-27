  // polinex's failsafe state, if this build has one to read
  function failsafeActive() {
    try {
      return typeof failsafe !== "undefined" && failsafe && typeof failsafe.active === "function" && !!failsafe.active();
    } catch (e) {
      return false;
    }
  }

  // a key press or a failsafe pauses it for 30s; what's paused isn't stalled, and one that ends paused was meant to
  function nativePaused() {
    try {
      const ref = macro.get(NATIVE_MACRO);
      return !!ref && !!ref.isPaused && ref.isPaused();
    } catch (e) {
      return false;
    }
  }

  function moveOffCasts() {
    const p = player.pos(), fx = Math.floor(p.x), fy = Math.floor(p.y + 0.01), fz = Math.floor(p.z), out = [];
    for (let dx = -MOVE_OFF_MAX; dx <= MOVE_OFF_MAX; dx++) for (let dz = -MOVE_OFF_MAX; dz <= MOVE_OFF_MAX; dz++) {
      const d = Math.hypot(dx, dz);
      if (d < MOVE_OFF_MIN || d > MOVE_OFF_MAX) continue;
      for (const dy of [0, -1, 1, -2, 2]) {
        const x = fx + dx, y = fy + dy, z = fz + dz;
        if (!warpable(x, y - 1, z)) continue;
        if (etherwarp.canReach && !etherwarp.canReach(x, y - 1, z)) continue;
        out.push({ x, y: y - 1, z, d: d + Math.abs(dy) + Math.random() * 2 });
        break;
      }
    }
    return out.sort((a, b) => a.d - b.d).slice(0, ESCAPE_TRIES);
  }

  // true while stepping off the spot it stalled on
  function moveOffTick() {
    const m = run.moveOff;
    if (!m) return false;
    if (globalThis.__nucMenu && globalThis.__nucMenu()) return true;
    if (!m.started) {
      m.started = true;
      const casts = player.etherwarpSlot() < 0 ? [] : moveOffCasts();
      m.from = player.pos();
      if (casts.length) {
        releaseControls();
        stopWarps();
        run.stepOff = { casts, i: 0, until: Date.now() + ESCAPE_CAST_MS, from: m.from };
        tracer.log("NATIVE", `off ${fmt(m.from)} first, onto ${casts.map(fmtB).join(", then ")}`);
      }
    }
    if (run.stepOff && stepOffTick()) return true;
    run.moveOff = null;
    if (d3(player.pos(), m.from) >= SAME_SPOT) {
      tracer.log("NATIVE", `now at ${fmt(player.pos())}`);
      return false;
    }
    noHunt(`${NATIVE_MACRO} ${m.why}, and there was no getting off that spot`);
    return true;
  }

  function nativeMacro() {
    if (typeof macro === "undefined" || !macro.takeover) return { why: "this Polinex build has no macro.takeover" };
    if (macro.get(NATIVE_MACRO)) return { name: NATIVE_MACRO };
    const names = Array.from(macro.list() || []);
    return { why: `no ${NATIVE_MACRO} (macros: ${names.join(", ") || "none"})` };
  }

  function yawTo(t) {
    const p = player.pos();
    return normYaw(Math.atan2(-(t.x - p.x), t.z - p.z) * 180 / Math.PI);
  }

  // ---------------------------------------------------------------------------------------------------------
  // what to do next, from the inventory and what the keepers have said so far
  function decide() {
    if (!run) return;
    releaseControls();
    // a keeper loading mid-run replaces the structure scanner's estimate
    const exact = getCenter();
    if (exact && exact.from === "keepers" && run.center.from !== "keepers") {
      tracer.log("RUN", `centre refined from ${fmtB(run.center)} to ${fmtB(exact)} by the keepers`);
      run.center = exact;
    }
    if (run.crystalDone && run.loadoutOn) return enter("returnLoadout");
    if (run.crystalDone) return finish(true, `Jade crystal done in ${((Date.now() - run.startedAt) / 1000).toFixed(1)}s (${run.treasures} treasure(s) dug)`);
    if (run.allDone || TYPES.every((t) => run.done[t])) {
      run.allDone = true;
      // the hunt is over (a retry after the last hand-in carries nothing): the claim leg may warp
      run.allCarried = true;
      return enter("toClaim");
    }
    const have = carried();
    const owed = TYPES.filter((t) => !run.done[t]);
    // keepers only once every owed item is carried, then one etherwarp round of hand-ins
    if (ASKED.digOnly && have.length === owed.length) return finish(true, `${have.length} tool(s) dug ahead for the next run`);
    if (have.length && have.length === owed.length) {
      run.allCarried = true;
      // nearest owed keeper first
      const p = player.pos();
      have.sort((a, b) => flatDist(p, solver.keeperSpot(run.center, a)) - flatDist(p, solver.keeperSpot(run.center, b)));
      run.keeper = have[0];
      run.purpose = "item";
      return enter("toKeeper");
    }
    // one keeper left, his item not on us and him close by: he may have it already (11-14: handed in by hand while Nuc
    // Run was off, so its reply was never read, and the run went hunting a Diamond Axe he had)
    if (!ASKED.digOnly && !have.length && owed.length === 1 && !run.asked) {
      const spot = solver.keeperSpot(run.center, owed[0]);
      if (spot && flatDist(player.pos(), spot) <= ASK_RANGE) {
        run.asked = true;
        run.keeper = owed[0];
        run.purpose = "ask";
        tracer.log("KEEPER", `asking the Keeper of ${owed[0]} ${flatDist(player.pos(), spot).toFixed(1)} away whether he has his item before hunting it`);
        return enter("toKeeper");
      }
    }
    const det = detector();
    if (det.anywhere === 0) {
      // the first keeper you talk to hands out the detector
      run.keeper = "lapis";
      run.purpose = "detector";
      return enter("toKeeper");
    }
    if (det.hotbar < 0) {
      run.detectorMoveNext = "decide";
      return enter("moveDetector");
    }
    run.detectorSlot = det.hotbar;
    if (!run.loadoutTried && options.loadoutSwap && options.loadoutSwap()) return enter("huntLoadout");
    return enter(options.nativeDetector && options.nativeDetector() && !run.nativeOff ? "detector" : "hunt");
  }

  function loadoutStep(target, onDone) {
    if (!run.ld) {
      loadout.reset();
      releaseControls();
      run.ld = true;
    }
    const res = loadout.tick(target);
    if (!res) return;
    run.ld = null;
    tracer.log(res.ok ? "LOADOUT" : "WARN", res.ok ? res.why : `${res.why}, carrying on without it`);
    onDone(res.ok);
    decide();
  }

