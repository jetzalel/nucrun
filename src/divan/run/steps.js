  const STEPS = {
    moveDetector() {
      if (!run.detectorMove) {
        const det = detector();
        let slot = -1;
        for (let i = 0; i < 8; i++) if (!player.itemInfo(i)) { slot = i; break; }
        if (slot < 0) {
          const needed = [player.etherwarpSlot(), ...TYPES.map((t) => findItem(ITEMS[t]).hotbar)];
          for (let i = 7; i >= 0; i--) if (!needed.includes(i)) { slot = i; break; }
        }
        if (det.inventory < 0 || slot < 0) return finish(false, "move the Metal Detector into your hotbar");
        tracer.log("SETUP", `moving Metal Detector from inventory ${det.inventory} to hotbar ${slot}`);
        const move = { ok: null, from: det.inventory, slot, at: Date.now(), closedAt: 0, sentAt: 0 };
        run.detectorMove = move;
      }
      const move = run.detectorMove;
      if (!move.sentAt) {
        if (Date.now() - move.at >= 2000) return finish(false, "move the Metal Detector into your hotbar (screen stayed open)");
        if (player.isGuiOpen()) {
          inventory.close();
          move.closedAt = Date.now();
          return;
        }
        if (move.closedAt && Date.now() - move.closedAt < 100) return;
        move.sentAt = Date.now();
        inventory.moveToHotbar(move.from, move.slot, (ok) => { move.ok = ok; });
        return;
      }
      if (move.ok === null && Date.now() - move.sentAt >= 2000) move.ok = false;
      if (run.detectorMove.ok === null) return;
      if (Date.now() - move.sentAt < 4000 && globalThis.__nucMenu && globalThis.__nucMenu()) return;
      if (!run.detectorMove.ok || detector().hotbar < 0) return finish(false, "move the Metal Detector into your hotbar");
      run.detectorMove = null;
      if (run.detectorMoveNext === "setOff") setOff();
      else decide();
    },

    // Polinex's own metal detector macro digs the Scavenged items; once every owed one is carried it hands back and
    // the keepers go as before. a takeover stops whatever macro runs (nuc run) and starts it again afterwards
    detector() {
      const owed = TYPES.filter((t) => !run.done[t]);
      const have = carried();
      if (!run.native) {
        if (run.nativeAgain && options.detectorGate) {
          const gate = options.detectorGate();
          if (gate === "wait") return;
          run.nativeAgain = false;
          // "no" with Nuc Run started again (the hand-back missed our ask): with Polinex Detector on, on again anyway; a
          // panic key or failsafe stops the whole macro, which ends this run before we get here
          if (gate !== "go" && !nativeOnly()) {
            tracer.log("NATIVE", "not turning the detector macro back on (the hand-back said no): hunting the rest with our own detector");
            run.nativeOff = true;
            return enter("hunt");
          }
          if (gate !== "go") tracer.log("NATIVE", "the hand-back said no, but Polinex Detector is on: turning the detector macro back on");
        }
        if (moveOffTick()) return;
        if (!run) return;
        if (!inDivanArea()) {
          if (!run.sidebarWaitAt) {
            run.sidebarWaitAt = Date.now();
            tracer.log("NATIVE", `waiting for the sidebar to say Mines of Divan before the handoff (it says "${areaLine() || "nothing"}")`);
          }
          if (Date.now() - run.sidebarWaitAt < SIDEBAR_WAIT_MS) return;
          run.sidebarWaitAt = 0;
          run.sidebarOff = true;
          return noHunt(`the sidebar still says "${areaLine() || "nothing"}" after ${SIDEBAR_WAIT_MS / 1000}s, and Polinex's macro won't start outside Mines of Divan`);
        }
        if (run.sidebarWaitAt) tracer.log("NATIVE", `sidebar says Mines of Divan after ${((Date.now() - run.sidebarWaitAt) / 1000).toFixed(1)}s`);
        run.sidebarWaitAt = 0;
        const m = nativeMacro();
        if (!m.name) {
          say(`§ePolinex Detector: ${m.why}`);
          return noHunt(m.why);
        }
        releaseControls();
        walker.stop();
        player.setKey("attack", false);
        const n = { name: m.name, t: null, startedAt: Date.now(), handBack: false, why: "", have: have.length };
        run.native = n;
        tracer.log("NATIVE", `handing the hunt to ${m.name}: ${have.length}/${owed.length} owed items carried (${have.join(",") || "none"})`);
        if (options.handoff) options.handoff(true);
        try {
          n.t = macro.takeover(m.name, { until: () => n.handBack });
        } catch (e) {
          n.t = null;
          tracer.log("WARN", `${m.name} didn't take over: ${e}`);
        }
        if (options.handoff) options.handoff(n.t);
        if (!n.t) {
          run.native = null;
          return noHunt(`${m.name} didn't take over`);
        }
        return;
      }
      const n = run.native;
      if (have.length !== n.have) {
        tracer.log("NATIVE", `${have.length}/${owed.length} owed items carried (${have.join(",") || "none"}) after ${((Date.now() - n.startedAt) / 1000).toFixed(1)}s`);
        n.have = have.length;
        n.still = null;
      }
      if (!n.handBack && have.length && have.length === owed.length) {
        n.handBack = true;
        n.why = "all owed items carried";
      }
      const paused = n.t.running() && !n.handBack && nativePaused();
      if (paused) {
        if (!n.pausedAt) tracer.log("NATIVE", `${n.name} is paused (you, or a failsafe): waiting for it`);
        n.pausedAt = Date.now();
        n.still = null;
        return;
      }
      if (n.t.running() && n.pausedAt) {
        tracer.log("NATIVE", `${n.name} resumed`);
        n.pausedAt = 0;
      }
      if (!n.handBack && Date.now() - n.startedAt > NATIVE_TIMEOUT_MS) {
        n.handBack = true;
        n.why = `not done after ${NATIVE_TIMEOUT_MS / 1000}s`;
      }
      // it can stand by a treasure and never dig it (11-20 02:33: 45s at (757.5, 73, 377.5) reading 3.5m): taken back
      const r = tracer.reading(), p = player.pos(), d = r ? r.d : null;
      if (!n.still || d3(p, n.still.p) > NATIVE_STILL_MOVE || d !== n.still.d) n.still = { p, d, at: Date.now() };
      else if (!n.handBack && Date.now() - n.still.at > NATIVE_STALL_MS) {
        n.handBack = true;
        n.stalled = true;
        n.why = `stood at ${fmt(p)} reading ${d === null ? "nothing" : `${d}m`} for ${NATIVE_STALL_MS / 1000}s`;
        tracer.log("WARN", `${n.name} ${n.why}: taking the hunt back`);
      }
      if (n.t.running()) return;
      const result = n.t.result();
      run.native = null;
      releaseControls();
      tracer.log("NATIVE", `${n.name} ended: ${result || "?"}${n.why ? ` (${n.why})` : ""}, ${have.length}/${owed.length} owed items carried`);
      if (have.length && have.length === owed.length) {
        // only the keepers left: not worth leaving for
        ASKED.leave = null;
        return decide();
      }
      if (n.pausedAt && result !== "resumed") {
        if (options.detectorStop) options.detectorStop("the detector macro was paused and not resumed", false);
        run.noRetry = true;
        return finish(false, `${n.name} was paused and not resumed`);
      }
      if (n.left) return leaveNow();
      // it switched itself off part way: on again from here, up to NATIVE_RESTARTS times
      const ran = Date.now() - n.startedAt;
      const failsafe = tracer.chatSince(Date.now() - FAILSAFE_RECENT_MS, FAILSAFE_LINE) || failsafeActive();
      // with Polinex Detector on a stall by a treasure is turned back on too (our hunt would have dug it)
      const again = !n.handBack || (n.stalled && nativeOnly());
      if (again && result !== "start failed" && !failsafe && ran >= NATIVE_RESTART_MIN_MS && (run.nativeRestarts || 0) < NATIVE_RESTARTS) {
        if (n.stalled) {
          run.stuckSpots = run.stuckSpots || [];
          if (run.stuckSpots.some((q) => d3(q, p) < SAME_SPOT)) return noHunt(`${n.name} ${n.why}, again`);
          run.stuckSpots.push({ x: p.x, y: p.y, z: p.z });
          run.moveOff = { why: n.why };
        }
        run.nativeRestarts = (run.nativeRestarts || 0) + 1;
        const how = n.stalled ? "stood still by a treasure" : "switched itself off";
        tracer.log("NATIVE", `${n.name} ${how} (${result || "?"}) after ${(ran / 1000).toFixed(1)}s with ${have.length}/${owed.length} items: turning it back on (${run.nativeRestarts}/${NATIVE_RESTARTS})`);
        say(`§e${n.name} ${how} with ${have.length}/${owed.length} items, turning it back on`);
        // a self-off, your stop and a failsafe all read "interrupted": the governor's hand-back wait (panic key, claim
        // probe) says whether it may go on again
        if (options.detectorAgain) {
          options.detectorAgain();
          run.nativeAgain = true;
        }
        return;
      }
      if (failsafe && !n.handBack) tracer.log("NATIVE", `${n.name} stopped (${result || "?"}) right after a failsafe: not turning it back on`);
      if (failsafe && options.detectorStop && again) options.detectorStop("the detector macro stopped after a failsafe", true);
      if (failsafe && nativeOnly()) return noHunt(`${n.name} stopped (${result || "?"}) right after a failsafe`);
      // it never got going: our own hunt rather than a failed run (and a skipped divan after the retry)
      if (result === "start failed") return noHunt(`${n.name} wouldn't start (sidebar "${areaLine() || "nothing"}")`);
      // it gave up on its own ("no IT route, giving up", "no progress for 5 s"; 11-19 17:53, 18:09, 22:46 each ended the
      // whole run): we take the hunt back with what it dug, and Nuc Run is started again by the governor (a PANIC stops it)
      // only the stuck treasure is ours: it digs about twice as fast as our hunt (11-20 03:52: we kept the hunt and
      // took 32 treasures, 238s, ~7s each against its ~3.6s)
      if (n.stalled && nativeOnly()) return noHunt(`${n.name} ${n.why}, and it was turned back on ${run.nativeRestarts || 0} time(s) already`);
      if (n.stalled) {
        run.nativeStalls = (run.nativeStalls || 0) + 1;
        run.nativeResume = run.nativeStalls <= NATIVE_RESUME_MAX;
        say(`§e${n.name} stood still by a treasure with ${have.length}/${owed.length} items, ${run.nativeResume ? "digging that one ourselves, then handing back" : "hunting the rest ourselves"}`);
        run.nativeOff = true;
        return enter("hunt");
      }
      if (!n.handBack) {
        say(`§e${n.name} gave up with ${have.length}/${owed.length} items${nativeOnly() ? "" : ", hunting the rest ourselves"}`);
        return noHunt(`${n.name} ended (${result || "?"}) with ${have.length}/${owed.length} items before handing back${ran < NATIVE_RESTART_MIN_MS ? `, ${(ran / 1000).toFixed(1)}s after starting` : `, turned back on ${run.nativeRestarts || 0} time(s) already`}`);
      }
      return finish(false, n.why && n.handBack ? `${n.name} ${n.why} (${have.length}/${owed.length} items)` : `${n.name} stopped (${result || "?"}) with ${have.length}/${owed.length} items`);
    },

    huntLoadout() {
      loadoutStep(options.huntLoadout(), (ok) => {
        run.loadoutTried = true;
        run.loadoutOn = ok;
      });
    },

    returnLoadout() {
      loadoutStep(options.returnLoadout(), () => {
        run.loadoutOn = false;
      });
    },

    // tools from storage instead of the hunt: whatever no storage has is still hunted for afterwards
    fetch() {
      if (!run.fetch) {
        const listed = parseStorages(options.storages(), (m) => say(`§e${m}`));
        if (!listed.length) {
          say("§eTools From Storage is on but no Tool Storages are set, hunting instead");
          return setOff();
        }
        const storages = listed.filter((st) => !emptyStorages.has(st));
        if (storages.length < listed.length) tracer.log("STORAGE", `skipping ${listed.filter((st) => emptyStorages.has(st)).map((st) => `/${st}`).join(", ")}: empty earlier this macro run`);
        if (!storages.length) {
          tracer.log("STORAGE", "skipped: every tool storage was empty earlier this macro run");
          return setOff();
        }
        releaseControls();
        run.fetch = createStorageGrab({ log: tracer.log, storages, items: TYPES.filter((t) => !run.done[t]).map((t) => ({ label: ITEMS[t].label, match: ITEMS[t] })) });
        run.fetch.begin();
      }
      const res = run.fetch.tick();
      if (!res) return;
      run.fetch.stop();
      run.fetch = null;
      res.emptied.forEach((st) => emptyStorages.add(st));
      if (res.emptied.length) say(`§e${res.emptied.map((st) => `/${st}`).join(", ")} ${res.emptied.length === 1 ? "has" : "have"} no Scavenged tools left, not opening ${res.emptied.length === 1 ? "it" : "them"} again until ${script.macroStartedAt ? "Nuc Run is restarted" : "the script reloads"}`);
      if (res.missing.length) say(`§e${res.missing.join(", ")} not taken (${res.why}), hunting for ${res.missing.length === 1 ? "it" : "them"}`);
      setOff();
    },

    // shared nuc run travel (nav hops while far or unloaded, then the etherwarp planner) to a stand spot at keeper
    // level in the middle of the mines; the centre may still be the structure scanner's estimate at this point
    travel() {
      const c = run.center;
      const middle = { x: c.x, y: c.y - 1, z: c.z };
      if (!run.travel) {
        const stand = pickStand(middle, STAND_SEARCH) || middle;
        run.landings = divanLandings();
        // the middle is never standable to the planners (11-20 m40AR: 8x "not standable", every trip in pieces from
        // 240 out): the landings seen loaded on an earlier trip this lobby are aimed at until these load
        const lobby = lobbyNow();
        if (!run.landings.length && LANDINGS_SEEN.lobby === lobby && LANDINGS_SEEN.list.length && flatDist(LANDINGS_SEEN.center, c) < LANDINGS_SAME) {
          // nearest from here, like divanLandings(): the list kept was sorted from wherever it was seen (11-20 06:45 a
          // west-first list kept while stuck west of the mines sent the retry round the temple, and the run ended)
          const p = player.pos();
          run.landings = LANDINGS_SEEN.list.slice().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
          tracer.log("TRAVEL", `landings from an earlier trip this lobby: ${run.landings.map((b) => fmtB(b)).join(" ")}`);
        }
        run.landingIdx = 0;
        run.travel = createTravel({
          log: tracer.log,
          walk: { x: stand.x + 0.5, y: stand.y + 1, z: stand.z + 0.5 },
          walkRange: 2,
          landing: () => run.landings[run.landingIdx] || middle,
          // after the last one, back to the top of the list for the next (closer) planner try
          nextLanding: () => {
            if (++run.landingIdx < run.landings.length) return true;
            run.landingIdx = 0;
            return false;
          },
          distance: () => flatDist(player.pos(), c),
          arrived: () => atMines(c),
        });
        run.travel.begin();
      }
      // landings only show up once the mines load; refill the list while none has been tried yet
      if (run.stepTicks % LANDING_REFRESH_TICKS === 0 && run.landingIdx === 0) {
        const fresh = divanLandings();
        if (fresh.length && fresh.length !== run.landings.length) tracer.log("TRAVEL", `landings: ${fresh.map((b) => `${fmtB(b)} ${world.blockAt(b.x, b.y, b.z).replace("minecraft:", "")}`).join(" ")}`);
        if (fresh.length) {
          run.landings = fresh;
          if (flatDist(player.pos(), c) <= LANDINGS_KEEP_NEAR) Object.assign(LANDINGS_SEEN, { lobby: lobbyNow(), center: { x: c.x, z: c.z }, list: fresh.map((b) => ({ x: b.x, y: b.y, z: b.z })) });
        }
      }
      const res = run.travel.tick();
      if (res === "moving") return;
      run.travel.stop();
      run.travel = null;
      if (res !== "arrived") return finish(false, `couldn't get to the Mines of Divan: ${res}`);
      // keepers in sight by now usually pin the exact centre
      const exact = getCenter();
      if (exact && (exact.x !== c.x || exact.y !== c.y || exact.z !== c.z)) {
        tracer.log("TRAVEL", `centre refined from ${fmtB(c)} to ${fmtB(exact)} (${exact.from || "keepers"})`);
        run.center = exact;
      }
      decide();
    },

    // walk up to the keeper; it may only load once you're close
    toKeeper() {
      const type = run.keeper;
      const k = findKeeper(type);
      const spot = k || { ...solver.keeperSpot(run.center, type) };
      const d = flatDist(player.pos(), spot);
      // gold's ledge has a pit beside it (10-22 18:44): from 2 below, a wall ate every click and interact
      const below = spot.y - player.pos().y;
      if (run.climb) return climbToKeeper(type, spot, below);
      // stepping off or casting out of somewhere no planner leaves from, before anything plans the leg
      if (run.stepOff) {
        if (stepOffTick()) return;
        run.keeperMode = null;
        run.warp = null;
        run.walk = null;
        // a walk from here has to be asked for again: the one that failed still counts as under way otherwise
        run.walkPending = true;
        run.walkingToEntity = false;
        tracer.log("KEEPER", `stepped off to ${fmt(player.pos())}, planning the leg to the Keeper of ${type} again`);
        return;
      }
      if (k && d <= KEEPER_REACH && player.onGround()) {
        // only from above: from the pit beside gold, 2 below, a wall ate every click (10-22 18:44)
        const gap = offKeeperFloor(below) && below < 0 ? bodyGap(k) : Infinity;
        if (gap <= BODY_REACH && entity.visiblePointOn(k.id)) {
          tracer.log("KEEPER", `${offFloorWhere(below)} the Keeper of ${type}'s floor at ${fmt(player.pos())}, but his body is ${gap.toFixed(1)} away and in sight: handing in from here`);
        } else if (offKeeperFloor(below)) {
          tracer.log("KEEPER", `in reach of the Keeper of ${type} but ${offFloorWhere(below)} his floor at ${fmt(player.pos())}, ${below > 0 ? "climbing back up" : "walking off the roof"}`);
          walker.stop();
          stopWarps();
          run.climb = { mode: "walk", at: 0 };
          return climbToKeeper(type, spot, below);
        }
        walker.stop();
        stopWarps();
        player.resetWASD();
        run.keeperEntity = k;
        run.giveMisses = 0;
        return enter("give");
      }
      // his own floor block lands you on the roof behind him now and then; a block beside him on your side doesn't
      if (run.keeperMode === null && !run.stepOff && run.escaped !== type && player.etherwarpSlot() >= 0 && trappedHere(player.pos())) {
        const casts = escapeCasts(keeperFloorStand(spot) || keeperRimStand(spot));
        if (casts.length) {
          run.escaped = type;
          run.steppedOff = type;
          releaseControls();
          run.stepOff = { casts, i: 0, until: Date.now() + ESCAPE_CAST_MS, from: player.pos() };
          tracer.log("KEEPER", `no planner left from here earlier this lobby: casting straight out toward the Keeper of ${type}, onto ${casts.map(fmtB).join(", then ")}`);
          return;
        }
      }
      if (run.keeperMode === null) {
        // walled in on his floor (11-04 emerald pit): no block beside him there, so the rim above him, in reach of his head
        const floor = keeperFloorStand(spot);
        const rim = !floor && keeperRimStand(spot);
        if (rim) tracer.log("KEEPER", `no open block beside the Keeper of ${type} on his floor: warping onto the rim at ${fmtB(rim)}, in reach of him`);
        run.keeperMode = planWarp(spot, d, floor || rim, true) ? "warp" : "walk";
      }
      if (run.keeperMode === "warp") {
        if (warpLeg(() => d <= KEEPER_REACH + 1.5 && (!offKeeperFloor(below) || (below < 0 && k && bodyGap(k) <= BODY_REACH)) && player.onGround()) === false) return;
        run.keeperMode = "walk";
        run.walkPending = true;
        run.stepAt = Date.now();
      }
      if (run.walkPending || (k && !run.walkingToEntity)) {
        run.walkPending = false;
        run.walkingToEntity = !!k;
        const target = { x: spot.x, y: spot.y, z: spot.z };
        const started = walk(target, { arrivalRange: KEEPER_REACH - 0.6, endLook: { x: target.x, y: target.y + 1.5, z: target.z } });
        tracer.log("KEEPER", `walking to the Keeper of ${type} (${run.purpose}) at ${fmt(target)} ${k ? `entity ${k.id}` : "(not loaded, its usual spot)"}, ${d.toFixed(1)} blocks, started=${started}`);
        if (!started) return finish(false, `no path to the Keeper of ${type}`);
        return;
      }
      if (walkFailed()) {
        if (run.steppedOff !== type) {
          run.steppedOff = type;
          const here = player.pos();
          if (!trappedHere(here)) lobbyTraps().push({ x: here.x, y: here.y, z: here.z, at: Date.now() });
          walker.stop();
          stopWarps();
          const rim = boxedIn(player.pos()) && player.etherwarpSlot() >= 0 ? rimOut(player.pos()) : null;
          if (rim) {
            releaseControls();
            run.stepOff = { until: Date.now() + BOX_OUT_MS, rim };
            tracer.log("KEEPER", `no way to the Keeper of ${type} from ${fmt(player.pos())}, walled in on every side: warping out onto ${fmtB(rim)} first`);
            return;
          }
          rotation.generalRotateToYawPitch(yawTo(run.center), 0);
          run.stepOff = { until: Date.now() + STEP_OFF_MS };
          tracer.log("KEEPER", `no way to the Keeper of ${type} from ${fmt(player.pos())}: stepping toward the middle first`);
          return;
        }
        const casts = run.escaped !== type && player.etherwarpSlot() >= 0 ? escapeCasts(run.warpTarget || keeperFloorStand(spot)) : [];
        if (casts.length) {
          run.escaped = type;
          walker.stop();
          stopWarps();
          releaseControls();
          run.stepOff = { casts, i: 0, until: Date.now() + ESCAPE_CAST_MS, from: player.pos() };
          tracer.log("KEEPER", `still no way to the Keeper of ${type} from ${fmt(player.pos())}: casting straight out, onto ${casts.map(fmtB).join(", then ")}`);
          return;
        }
        return finish(false, `path to the Keeper of ${type} failed ${d.toFixed(1)} blocks away`);
      }
      if (walkDone() && d > KEEPER_REACH + 1) {
        if (!k) return finish(false, `at the Keeper of ${type}'s spot but he isn't there`);
        run.walkingToEntity = false;
      }
      if (elapsed() > KEEPER_WALK_TIMEOUT_MS) finish(false, `never reached the Keeper of ${type} (${d.toFixed(1)} blocks away)`);
    },

    // hold the item, face him, right click; entity.interact if the crosshair won't land
    give() {
      const type = run.keeper;
      // outcome already read, just waiting out the short pause before moving on
      if (run.walkAt) {
        if (Date.now() < run.walkAt) return;
        run.walkAt = 0;
        return decide();
      }
      if (run.clickedAt) {
        const since = run.clickedAt;
        const returned = tracer.chatSince(since, RETURNED);
        if (returned) {
          const t = RETURNED_TYPE[RETURNED.exec(returned.text)[1].toLowerCase()];
          markDone(t);
          tracer.log("GIVE", `${t} returned: "${returned.text}"`);
        }
        const all = tracer.chatSince(since, ALL_FOUND) || tracer.chatSince(since, CRYSTAL_WAITING);
        if (all) {
          run.allDone = true;
          // the last keeper says this instead of his "returned" line: a retry must know he has his item too
          TYPES.forEach((t) => markDone(t));
          tracer.log("GIVE", `all four in: "${all.text}"`);
        }
        const already = tracer.chatSince(since, ALREADY_RESTORED);
        if (already) {
          markDone(type);
          tracer.log("GIVE", `Keeper of ${type} already has his item: "${already.text}"`);
        }
        const placed = tracer.chatSince(since, CRYSTAL_PLACED_ALREADY) || tracer.chatSince(since, CRYSTAL_NOT_PLACED);
        if (placed) {
          // either it's placed in the nucleus already or it's in your inventory waiting to be; this area is done
          crystalClaimed();
          tracer.log("GIVE", `Jade crystal already claimed: "${placed.text}"`);
        }
        const gotDetector = run.purpose === "detector" && (tracer.chatSince(since, DETECTOR_GIVEN) || detector().anywhere > 0);
        if (returned || all || already || placed || gotDetector) {
          if (gotDetector) tracer.log("GIVE", "got the Metal Detector");
          run.walkAt = Date.now() + skewed(AFTER_GIVE_MS[0], AFTER_GIVE_MS[1]);
          return;
        }
        if (Date.now() - run.clickedAt < GIVE_CONFIRM_MS) return;
        if (run.purpose === "ask") {
          tracer.log("GIVE", `the Keeper of ${type} still wants his item: hunting it`);
          return decide();
        }
        if (run.purpose === "item" && findItem(ITEMS[type]).anywhere === 0) {
          tracer.log("GIVE", `${ITEMS[type].label} left the inventory with no keeper line, taking it as returned`);
          markDone(type);
          return decide();
        }
      }
      if (run.tries >= GIVE_TRIES) {
        if (run.purpose === "ask") return decide();
        return finish(false, run.purpose === "detector" ? "the Keeper never handed out a Metal Detector" : `the Keeper of ${type} never took the ${ITEMS[type].label}`);
      }
      const slot = run.purpose === "item" ? findItem(ITEMS[type]).hotbar : -1;
      if (slot >= 0 && player.heldItemSlot() !== slot) {
        player.setHeldItemSlot(slot);
        return;
      }
      // walked to while he wasn't loaded: his spot stands in for him until he is
      if (!run.keeperEntity.id) run.keeperEntity = findKeeper(type) || run.keeperEntity;
      const k = entity.byId(run.keeperEntity.id) || run.keeperEntity;
      if (!run.aimedAt && !(crosshairOnKeeper(k) && rotation.generalIsDone())) {
        const pt = keeperAim(k);
        rotation.generalRotateToVec(pt.x, pt.y, pt.z);
        run.aimedAt = Date.now();
        run.giveWait = skewed(CROSSHAIR_WAIT_MS[0], CROSSHAIR_WAIT_MS[1]);
        tracer.log("GIVE", `facing the Keeper of ${type} at ${fmt(pt)}`);
        return;
      }
      if (!rotation.generalIsDone() && Date.now() - run.aimedAt < 2000) return;
      const onIt = crosshairOnKeeper(k);
      if (!onIt && Date.now() - run.aimedAt < run.giveWait) return;
      if (!onIt && k.id && (run.giveMisses || 0) < GIVE_MISSES) {
        run.giveMisses = (run.giveMisses || 0) + 1;
        run.aimedAt = 0;
        tracer.log("GIVE", `crosshair not on the keeper${entityUnderCrosshair()}, aiming again (#${run.giveMisses})`);
        return;
      }
      if (onIt && !player.rightClick()) return;
      run.giveMisses = 0;
      run.tries++;
      run.clickedAt = Date.now();
      run.aimedAt = 0;
      if (onIt) {
        tracer.log("GIVE", `right click #${run.tries} on the Keeper of ${type} held="${player.heldItemName()}"`);
      } else if (!k.id) {
        tracer.log("GIVE", `the Keeper of ${type} isn't loaded at his spot ${fmt(k)}, try #${run.tries} skipped`);
      } else {
        const ok = entity.interact(k.id);
        tracer.log("GIVE", `crosshair not on the keeper${entityUnderCrosshair()}, entity.interact #${run.tries} ok=${ok}`);
      }
    },

    // metal detector: stand still, read, narrow the 42 known spots down to one, walk onto it
    hunt() {
      if (run.stepTicks === 1) resetHunt("start");
      const h = run.h;
      // 11-06: our hunt ran 60-157s and failed where polinex's macro, started from the same spot, took 15s
      if (run.sidebarOff && h.phase !== "dig" && run.stepTicks % 20 === 0 && inDivanArea()) {
        tracer.log("NATIVE", `sidebar says Mines of Divan now, handing the hunt back to Polinex's macro`);
        run.sidebarOff = false;
        run.nativeOff = false;
        walker.stop();
        stopWarps();
        releaseControls();
        return enter("detector");
      }
      const found = tracer.chatSince(h.startedAt, TREASURE_FOUND);
      if (found) {
        if (!run.walkAt) {
          run.treasures++;
          run.keyTicks = 0;
          player.setKey("attack", false);
          tracer.log("HUNT", `treasure #${run.treasures}${h.lastMethod ? ` (answered ${h.lastMethod} after ${h.totalClicks} click(s))` : ""} after ${((Date.now() - h.startedAt) / 1000).toFixed(1)}s: "${found.text}"`);
          walker.stop();
          player.resetWASD();
          run.walkAt = Date.now() + skewed(AFTER_FIND_MS[0], AFTER_FIND_MS[1]);
        }
        if (Date.now() < run.walkAt) return;
        run.walkAt = 0;
        // the item (if any) is in the inventory by now; the keepers wait until every owed item is carried
        const owed = TYPES.filter((t) => !run.done[t]), have = carried();
        if (have.length && have.length === owed.length) return decide();
        if (run.nativeResume && inDivanArea()) {
          tracer.log("NATIVE", `dug the treasure it stood by, handing the hunt back (${have.length}/${owed.length} owed items carried)`);
          run.nativeResume = false;
          run.nativeOff = false;
          walker.stop();
          stopWarps();
          releaseControls();
          return enter("detector");
        }
        return resetHunt(`${have.length}/${owed.length} owed items carried (${have.join(",") || "none"})`);
      }
      if (Date.now() - h.startedAt > TREASURE_TIMEOUT_MS) return finish(false, `no treasure after ${TREASURE_TIMEOUT_MS / 1000}s (${h.reads} readings, ${h.candidates.length} candidates)`);
      // fell below the floor into the next area: climb back before anything else. only at or below the floor: arriving
      // at y 91 (02:14), above the mines, the sidebar hadn't switched yet, and taking that for "fell below" marked 91 as
      // outside, which blocked learning the real floor (67), so the chest there was never clicked
      // a walk can route under the floor too (00:34, nav took a tunnel at y 64 through magma fields toward a
      // treasure for 50 blocks): that one is stopped, and the rest of this hunt goes by warp
      const walkingUnder = h.phase === "go" && h.how === "walk" && h.kind !== "climb" && player.y() < minFeetY() - 1;
      const out = (h.phase !== "go" || walkingUnder) && player.onGround() && player.y() < minFeetY() + BELOW_FLOOR_SLACK && !inDivanArea();
      if (!out) h.outSince = 0;
      else if (!h.outSince) h.outSince = Date.now();
      if (out && Date.now() - h.outSince >= OUT_CONFIRM_MS) {
        h.outSince = 0;
        const p = player.pos();
        if (walkingUnder) {
          walker.stop();
          h.noWalk = true;
          tracer.log("WARN", `the walk to ${fmtB(h.stand)} went under the mines floor at ${fmt(p)}, warping for the rest of this hunt`);
        }
        h.climbs = (h.climbs || 0) + 1;
        if (h.climbs > CLIMB_TRIES) return finish(false, `stuck outside the Mines of Divan ("${areaLine()}") at ${fmt(p)}`);
        // standing here proves this height is outside, so the climb has to aim above it
        const outY = Math.floor(p.y + 0.01);
        run.badFloorY = Math.max(run.badFloorY, outY);
        if (run.readFloorY <= outY) run.readFloorY = outY + 1;
        tracer.log("WARN", `out of the Mines of Divan ("${areaLine()}") at ${fmt(p)}, climbing back to feet y >= ${minFeetY()} (#${h.climbs})`);
        player.setKey("attack", false);
        // each failed climb looks further out for a floor back inside
        return moveTo(h, { x: Math.floor(p.x), y: minFeetY() - 1, z: Math.floor(p.z) }, "climb", CLIMB_REACH + (h.climbs - 1) * CLIMB_WIDEN);
      }
      // etherwarp swaps to its own item while warping
      const warping = h.phase === "go" && h.how !== "walk";
      if (!warping && player.heldItemSlot() !== run.detectorSlot) player.setHeldItemSlot(run.detectorSlot);
      HUNT[h.phase](h);
    },

    toClaim() {
      if (run.stepOff) {
        if (stepOffTick()) return;
        run.claimSpot = null;
        run.claimPlan = null;
        run.warp = null;
        run.walk = null;
        run.walkPending = false;
        tracer.log("CLAIM", `out at ${fmt(player.pos())}, planning the claim spot again`);
        return;
      }
      if (!run.claimSpot && trappedHere(player.pos()) && castOut("claim", null, `no planner left from here earlier this lobby, on the way to the crystal from ${fmt(player.pos())}`)) return;
      if (!run.claimSpot) {
        const res = crystal.findBox("Jade", { hint: { x: run.center.x, y: run.center.y + BOX_HINT_DY, z: run.center.z } });
        if (!res.box || res.box.from !== "barriers") {
          if (elapsed() > BOX_WAIT_MS) return finish(false, `crystal box not found: ${res.why}`);
          return;
        }
        // a roof warp the planner wouldn't do leaves the ground spots
        const roof = !run.roofFailed && run.allCarried && player.etherwarpSlot() >= 0;
        // walk prices off the game thread (sync ones waited behind background searches, 11-02)
        if (!run.claimPlan) run.claimPlan = crystal.planSpotsLater(res.box, { from: player.pos(), roof, preferRoof: ROOF_PREFERENCE }, { owner: run, log: tracer.log });
        if (!run.claimPlan.done) return;
        const plan = run.claimPlan.plan;
        run.claimPlan = null;
        const spot = plan.spots[0];
        if (!spot) return finish(false, `nowhere to stand in reach of the ${crystal.describeBox(res.box)}`);
        run.box = res.box;
        run.claimSpot = spot;
        run.claim = { ...spot.feet };
        tracer.log("CLAIM", `${crystal.describeBox(res.box)} (${res.why}), crystal ${crystal.shown(res.box) ? "showing" : "hidden"}, ${plan.spots.length} spots in ${plan.ms}ms, `
          + `claim spot ${crystal.describeSpot(spot)}`);
        if (spot.roof) {
          run.warpTarget = { ...spot.support };
          run.warp = { started: 0 };
          run.claimMode = "warp";
        } else run.claimMode = planWarp(run.claim, flatDist(player.pos(), run.claim)) ? "warp" : "walk";
        run.walkPending = run.claimMode === "walk";
      }
      if (run.claimMode === "warp") {
        const res = warpLeg(() => (flatDist(player.pos(), run.claim) <= (run.claimSpot.roof ? 1.5 : 3) || inReachHere()) && player.onGround());
        if (res === false) return;
        if (res === null && run.claimSpot.roof) {
          run.roofFailed = true;
          tracer.log("CLAIM", "no etherwarp onto the box's roof, planning a ground spot");
          run.claimSpot = null;
          return;
        }
        run.claimMode = "walk";
        run.walkPending = !inReachHere();
        run.stepAt = Date.now();
      }
      if (run.walkPending) {
        run.walkPending = false;
        const t = run.claim;
        const endLook = run.claimSpot.aim ? run.claimSpot.aim.aim : run.box.centre;
        const started = walk(t, { arrivalRange: CLAIM_ARRIVAL, endLook });
        tracer.log("CLAIM", `nav.walkTo ${fmt(t)} started=${started}`);
        if (!started) return finish(false, "no path to the claim spot");
        return;
      }
      const d = flatDist(player.pos(), run.claim);
      const here = inReachHere();
      if (!here && walkFailed()) {
        const p = player.pos();
        if (!trappedHere(p)) lobbyTraps().push({ x: p.x, y: p.y, z: p.z, at: Date.now() });
        if (castOut("claim", run.claimSpot && run.claimSpot.support ? run.claimSpot.support : null, `no way to the claim spot from ${fmt(p)}`)) return;
        return finish(false, `path to the claim spot failed at ${fmt(player.pos())}`);
      }
      if ((walkDone() || d < CLAIM_ARRIVAL || here) && player.onGround() && Math.hypot(player.motionX(), player.motionZ()) < SETTLED_SPEED) {
        walker.stop();
        player.resetWASD();
        if (!crystal.reachNow(run.box)) return finish(false, `walk to the claim spot ended ${d.toFixed(2)} away with no barrier of the box in reach`);
        tracer.log("CLAIM", `in reach of the box at ${fmt(player.pos())}, ${d.toFixed(2)} from the claim spot`);
        run.clicker = crystal.createClaimClick({ log: tracer.log, box: run.box });
        return enter("claim");
      }
      if (here) {
        walker.stop();
        player.resetWASD();
        return;
      }
      if (elapsed() > CLAIM_WALK_TIMEOUT_MS) finish(false, `never reached the claim spot (${d.toFixed(2)} away)`);
    },

    claim() {
      if (run.claimedAt) {
        const got = tracer.chatSince(run.claimedAt, CRYSTAL_CLAIMED) || tracer.chatSince(run.claimedAt, CRYSTAL_ALREADY);
        if (got) {
          tracer.log("CLAIM", `"${got.text}" after ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
          crystalClaimed();
          return decide();
        }
      }
      if (Date.now() < run.nextClick) return;
      const refused = run.claimedAt && tracer.chatSince(run.claimedAt, CRYSTAL_REFUSED);
      if (refused && Date.now() - run.claimedAt > CLAIM_PATIENCE_MS) {
        if (huntAgain(refused.text)) return;
        return finish(false, `crystal not earned ("${refused.text}"), a keeper hand-in didn't count`);
      }
      // a refusal has its own limit, the patience above: the last hand-in can take seconds to count
      if (!refused && run.clicks >= CLAIM_CLICKS) return finish(false, `clicked the crystal ${run.clicks}x, no claim message (check chat)`);
      const res = run.clicker.tick();
      if (!res) return;
      run.clicker.reset();
      if (!res.clicked) return finish(false, res.why);
      run.clicks++;
      if (!run.claimedAt) run.claimedAt = Date.now();
      const b = res.block;
      tracer.log("CLAIM", `${res.jump ? `jump click (rise ${res.rise.toFixed(2)})` : "click"} #${run.clicks} on ${fmtB(b)} from ${fmt(player.pos())} look=${normYaw(player.yaw()).toFixed(1)}/${player.pitch().toFixed(1)}${refused ? " (after a refusal)" : ""}`);
      run.nextClick = Date.now() + (refused ? skewed(900, 1200) : skewed(400, 550));
    },
  };

  // hunt phases ------------------------------------------------------------------------------------------------
  const HUNT = {
    // waiting on moveTo's walk prices; the spot is picked and the move started once they're in
    price(h) {
      const pr = h.pricing;
      if (!pr || !pr.done) return;
      h.pricing = null;
      if (!pr.costs) tracer.log("WARN", `walk prices for ${fmtB(pr.b)} unavailable (${pr.status})`);
      startMove(h, pr.b, pr.kind, pr.radius, pickReach(pr.top, pr.costs, false, pr.t0));
    },

    settle(h) {
      player.resetWASD();
      const still = player.onGround() && Math.hypot(player.motionX(), player.motionZ()) < SETTLED_SPEED;
      h.settled = still ? h.settled + 1 : 0;
      if (h.settled < SETTLED_TICKS) return;
      h.settledAt = Date.now();
      h.phase = "read";
    },

    read(h) {
      const r = tracer.reading();
      if (!r || r.ms < h.settledAt + READ_DELAY_MS) {
        if (Date.now() - h.settledAt > READ_TIMEOUT_MS) {
          h.readTimeouts = (h.readTimeouts || 0) + 1;
          tracer.log("WARN", `no TREASURE reading for ${READ_TIMEOUT_MS / 1000}s at ${fmt(player.pos())}, area "${areaLine()}" (#${h.readTimeouts})`);
          if (h.readTimeouts >= READ_TIMEOUTS) return finish(false, "no TREASURE reading on the action bar (is the Metal Detector held, and are you in the Mines of Divan?)");
          return moveTo(h, reposition(), "reposition", 2);
        }
        return;
      }
      h.reads++;
      const feet = player.pos();
      h.history.push({ feet, d: r.d });
      let cands = solver.matching(run.center, feet, r.d, h.excluded, 0);
      if (!cands.length) cands = solver.matching(run.center, feet, r.d, h.excluded, 1);
      if (!cands.length && h.excluded.size) cands = reviveDropped(h, feet, r.d);
      const before = h.candidates.length;
      const keptOld = before > 0 && !cands.length && (h.misses || 0) < MISSES_KEPT;
      if (keptOld) {
        h.misses = (h.misses || 0) + 1;
      } else if (before) {
        h.misses = 0;
        const keep = new Set(cands.map(solver.key));
        const both = h.candidates.filter((b) => keep.has(solver.key(b)));
        // nothing in common means the treasure moved (or the old set was wrong): start over from this reading
        h.candidates = both.length ? both : cands;
      } else {
        h.misses = 0;
        h.candidates = cands;
      }
      tracer.log("HUNT", `reading ${r.d}m at ${fmt(feet)}: ${cands.length} match, ${before} -> ${h.candidates.length} candidate(s)`
        + (keptOld ? ` (matched no spot, kept the old set, ${h.misses} in a row)` : "")
        + (h.candidates.length <= 4 ? ` ${h.candidates.map(fmtB).join(" ")}` : ""));
      if (!h.candidates.length) {
        const solved = freeSolve(h);
        // a tight cluster is one treasure (the chest search covers its neighbours), so go straight for the best fit
        h.candidates = solved.length && solved.every((b) => Math.hypot(b.x - solved[0].x, b.y - solved[0].y, b.z - solved[0].z) <= FREE_SOLVE_CLUSTER) ? [solved[0]] : solved;
      }
      if (!h.candidates.length) {
        if (++h.emptyReads >= EMPTY_READS) return finish(false, `${h.emptyReads} readings matched none of the known treasure spots (is the mines centre right? centre ${fmtB(run.center)})`);
        return moveTo(h, reposition(), "reposition", 2);
      }
      h.emptyReads = 0;
      const p = player.pos();
      const target = h.candidates.slice().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
      if (h.candidates.length === 1) moveTo(h, target, "treasure", TREASURE_REACH);
      else moveTo(h, target, "probe", PROBE_REACH);
    },

    go(h) {
      const s = h.stand;
      const feet = { x: s.x + 0.5, y: s.y + 1, z: s.z + 0.5 };
      const p = player.pos();
      // a side step must actually leave the chest's column: the loose arrival let it count from on top
      const offChest = !h.minFlat || flatDist(p, { x: h.goal.x + 0.5, z: h.goal.z + 0.5 }) >= h.minFlat - STAND_ARRIVAL - 0.1;
      // and leave the block it stepped off: the crosshair missed from 2 flat while sight said clear, so the shortcut
      // re-dug from the same spot six times (10-25 20:22)
      const sb = supportBlock();
      const moved = !h.minFlat || !h.sideTried || !h.sideTried.has(`${sb.x},${sb.y},${sb.z}`);
      // on top of the chest it's always "in reach", so this shortcut re-dug before the side step took a single step
      if (h.kind === "treasure" && offChest && moved && openableChest(h.goal, h.reach)) {
        releaseControls();
        stopWarps();
        return startDig(h, "chest in reach and sight on the way");
      }
      // several candidates: stop partway and re-read, the next reading usually leaves one
      if (h.how === "walk" && h.kind === "probe" && flatDist(p, h.goalFrom) >= PROBE_STEP) {
        walker.stop();
        h.phase = "settle";
        return;
      }
      const close = player.onGround() && flatDist(p, feet) <= STAND_ARRIVAL + 0.5 && Math.abs(p.y - feet.y) < 1.2 && offChest;
      let arrived = false, failed = null;
      if (h.how === "walk") {
        // failed()/finished() can still hold the previous walk's result for a tick or two after a new walkTo
        const settled = Date.now() - h.goAt > 200;
        if (settled && walker.failed()) failed = "nav failed";
        else if (close || (settled && walker.finished())) arrived = close || null;
        if (arrived === null) failed = `nav finished ${flatDist(p, feet).toFixed(1)} short`;
        // nav can stop short without finishing or failing (stood 8s 2.9 from a treasure once): near the goal, carry on from here
        h.goStill = player.onGround() && Math.hypot(p.x - h.goLastPos.x, p.y - h.goLastPos.y, p.z - h.goLastPos.z) < STALL_MOVE ? h.goStill + 1 : 0;
        h.goLastPos = p;
        if (!arrived && !failed && h.goStill >= GO_STALL_TICKS) {
          const toGoal = flatDist(p, { x: h.goal.x + 0.5, z: h.goal.z + 0.5 });
          tracer.log("WARN", `nav idle ${h.goStill} ticks at ${fmt(p)}, ${flatDist(p, feet).toFixed(1)} from ${fmtB(s)} and ${toGoal.toFixed(1)} from ${fmtB(h.goal)} (chest nearby ${nearbyChest(h.goal) ? fmtB(nearbyChest(h.goal)) : "none"})`);
          if (h.kind !== "treasure" || toGoal <= TREASURE_REACH) arrived = true;
          else failed = "nav idle";
        }
      } else {
        const ok = h.how === "warp" ? etherwarp.etherwarpTo(s.x, s.y, s.z) : walker.ether.pathfindTo(s.x, s.y, s.z);
        // read before stop(), which clears both flags
        const ef = walker.ether.failed(), pf = walker.ether.pathfindFailed();
        if (ok || (close && h.goneAt && Date.now() - h.goneAt > 300)) arrived = true;
        else if (ef || pf) failed = `${h.how} failed (failed=${ef}, pathfindFailed=${pf})`;
        if (!h.goneAt) h.goneAt = Date.now();
      }
      if (!arrived && !failed && Date.now() - h.goAt > GO_TIMEOUT_MS) failed = "timed out";
      if (failed) {
        releaseControls();
        stopWarps();
        tracer.log("WARN", `${h.kind} move to ${fmtB(s)} for ${fmtB(h.goal)} ${failed} at ${fmt(p)}`);
        // a long walk nav never set off on (75 out, three tries, 10-21 19:26): the planner's warps get there instead
        const k = solver.key(h.goal);
        if (failed === "nav idle" && h.how === "walk" && flatDist(p, h.goalFrom) < 1 && h.walkless !== k) {
          h.walkless = k;
          tracer.log("HUNT", `walk to ${fmtB(h.goal)} never moved, warping instead`);
          return moveTo(h, h.goal, h.kind, h.kind === "treasure" ? TREASURE_REACH : h.kind === "probe" ? PROBE_REACH : 2, h.minFlat);
        }
        return dropGoal(h);
      }
      if (!arrived) return;
      releaseControls();
      stopWarps();
      const at = player.pos();
      tracer.log("HUNT", `reached ${fmtB(s)} (${h.how}) at ${fmt(at)}, ${flatDist(at, { x: h.goal.x + 0.5, z: h.goal.z + 0.5 }).toFixed(2)} from ${fmtB(h.goal)}`);
      if (h.kind !== "treasure") {
        h.phase = "settle";
        return;
      }
      h.phase = "approach";
      h.approachTicks = 0;
      h.stall = 0;
      h.lastPos = at;
      // the chest loaded on the way in and sits under the floor guess: the spot was picked without the ones beside it
      if (learnChestFloor(nearbyChest(h.goal))) return moveTo(h, h.goal, "treasure", TREASURE_REACH);
      tracer.log("HUNT", `approaching ${fmtB(h.goal)}: block ${world.blockAt(h.goal.x, h.goal.y, h.goal.z)}, chest nearby ${nearbyChest(h.goal) ? fmtB(nearbyChest(h.goal)) : "none"}`);
    },

    // treasure is found by standing on it: face it from the reached spot and walk straight on
    approach(h) {
      const t = h.goal;
      const c = { x: t.x + 0.5, z: t.z + 0.5 };
      const p = player.pos();
      const d = flatDist(p, c);
      const rise = t.y + 1 - p.y;
      const stopWalking = () => {
        player.resetWASD();
        player.setKey("jump", false);
        player.setKey("sneak", false);
      };
      if (openableChest(t, h.reach)) {
        stopWalking();
        return startDig(h, "chest in reach and sight");
      }
      // stepping down below the floor leaves the area and the chest vanishes, so back off and re-plan instead
      if (p.y < minFeetY() - FLOOR_SLACK) {
        stopWalking();
        tracer.log("WARN", `approach dropped to feet y ${p.y.toFixed(2)} (floor ${minFeetY()}), re-planning from inside`);
        // 11-06: the same spot was re-picked 78 times in 48s, each "reached" without moving
        if (h.dropKey !== solver.key(t)) {
          h.dropKey = solver.key(t);
          h.dropped = new Set();
        }
        if (h.stand) h.dropped.add(`${h.stand.x},${h.stand.y},${h.stand.z}`);
        if (h.dropped.size >= DROP_WALKS) h.walkless = solver.key(t);
        return moveTo(h, t, "treasure", TREASURE_REACH);
      }
      const canStandOn = t.y + 1 >= minFeetY();
      const onTop = Math.abs(p.x - c.x) < ON_TREASURE && Math.abs(p.z - c.z) < ON_TREASURE;
      if (canStandOn && onTop && Math.abs(rise) < 0.6 && player.onGround()) {
        stopWalking();
        return startDig(h, "standing on it");
      }
      h.approachTicks++;
      h.stall = flatDist(p, h.lastPos) < STALL_MOVE ? h.stall + 1 : 0;
      h.lastPos = p;
      if (h.approachTicks % 20 === 0) tracer.log("HUNT", `approach ${d.toFixed(2)} from ${fmtB(t)}, rise ${rise.toFixed(2)}, stall ${h.stall}`);
      if (h.approachTicks > APPROACH_MAX_TICKS || h.stall > APPROACH_STALL_TICKS || d > APPROACH_MAX_DIST) {
        stopWalking();
        tracer.log("WARN", `couldn't step onto ${fmtB(t)}: ${d.toFixed(2)} away, rise ${rise.toFixed(2)}, ${h.approachTicks} ticks, stall ${h.stall}`);
        return startDig(h, "next to it");
      }
      const yaw = yawTo(c);
      if (h.approachTicks % 3 === 1 && Math.abs(yawDelta(yaw, normYaw(player.yaw()))) > 4) rotation.generalRotateToYawPitch(yaw, APPROACH_PITCH);
      player.setKey("sneak", true);
      // a treasure below the floor is clicked from the edge, never stood on
      player.setKey("forward", d > (canStandOn ? APPROACH_RELEASE : 1.0));
      // pressed against a block in front of a treasure two out leaves you exactly 1.8 away
      player.setKey("jump", rise > 0.5 && rise < 1.3 && d < APPROACH_JUMP_DIST && player.onGround());
    },

    // standing on it normally finds it; if a chest shows up instead, click it
    // aim at the chest and click it only once the crosshair is on it
    dig(h) {
      player.resetWASD();
      const t = h.goal;
      const chest = openableChest(t, h.reach);
      const seen = nearbyChest(t);
      if (chest && h.clicks >= CHEST_CLICKS && (h.stepIns || 0) < CHEST_STEP_INS && Date.now() - h.digAt > CHEST_NO_REPLY_MS) {
        h.stepIns = (h.stepIns || 0) + 1;
        h.reach = Math.max(CHEST_MIN_REACH, chest.dist - CHEST_STEP_IN);
        tracer.log("HUNT", `${h.clicks} clicks from ${chest.dist.toFixed(2)} got no reply, walking in to ${h.reach.toFixed(2)} (#${h.stepIns})`);
        h.clicks = 0;
        h.phase = "approach";
        h.approachTicks = 0;
        h.stall = 0;
        h.lastPos = player.pos();
        return;
      }
      if (!chest && seen && h.clicks < CHEST_CLICKS) {
        // went out of reach or behind a block while aiming: walk in again
        const eye = world.eyePos();
        const wall = blockedBy(eye, { x: seen.x + 0.5, y: seen.y + CHEST_TOP_AIM, z: seen.z + 0.5 }, seen) || blockedBy(eye, { x: seen.x + 0.5, y: seen.y + 0.4, z: seen.z + 0.5 }, seen);
        h.reapproaches = (h.reapproaches || 0) + 1;
        tracer.log("HUNT", `chest at ${fmtB(seen)} not openable from ${fmt(player.pos())}: ${wall ? `blocked by ${fmtB(wall)} ${world.blockAt(wall.x, wall.y, wall.z)}` : "out of reach"} (#${h.reapproaches})`);
        if (h.reapproaches > REAPPROACH_DROP) return dropGoal(h);
        if (h.reapproaches > REAPPROACH_REPLAN) return moveTo(h, t, "treasure", TREASURE_REACH);
        h.phase = "approach";
        h.approachTicks = 0;
        h.stall = 0;
        h.lastPos = player.pos();
        return;
      }
      if (chest && (h.totalClicks || 0) >= CHEST_MAX_CLICKS && Date.now() - h.digAt > CHEST_NO_REPLY_MS) {
        tracer.log("WARN", `${h.totalClicks} clicks on the chest at ${fmtB(chest)} got no reply, dropping the spot for this search`);
        h.excluded.add(solver.key(t));
        h.candidates = [];
        h.phase = "settle";
        return;
      }
      if (chest && inDivanArea() && (player.y() >= minFeetY() - FLOOR_SLACK || readsHere()) && Date.now() >= h.nextClick && h.clicks < CHEST_CLICKS && (h.totalClicks || 0) < CHEST_MAX_CLICKS) {
        const eyeFlat = flatDist(world.eyePos(), { x: chest.x + 0.5, z: chest.z + 0.5 });
        if (eyeFlat < CHEST_MIN_FLAT) return sideStep(h, chest, `eye ${eyeFlat.toFixed(2)} flat from the chest (over it)`);
        if (!h.chestAimedAt) {
          // each off aim moves on to the chest's next clear point before a side step
          const aim = chest.aims[(h.offAims || 0) % chest.aims.length];
          rotation.generalRotateToVec(aim.x, aim.y, aim.z);
          h.chestAimedAt = Date.now();
          return;
        }
        const mo = player.mouseOverBlock();
        const onChest = mo && mo.x === chest.x && mo.y === chest.y && mo.z === chest.z;
        const settled = rotation.generalIsDone() && Date.now() - h.chestAimedAt > CHEST_CLICK_FALLBACK_MS;
        if (!onChest && settled) {
          h.offAims = (h.offAims || 0) + 1;
          h.chestAimedAt = 0;
          const why = `crosshair on ${mo ? `${fmtB(mo)} ${world.blockAt(mo.x, mo.y, mo.z)}` : `nothing${entityUnderCrosshair()}`} after aiming at the chest at ${fmtB(chest)} (look ${normYaw(player.yaw()).toFixed(1)}/${player.pitch().toFixed(1)}, eye ${chest.dist.toFixed(2)} away, ${eyeFlat.toFixed(2)} flat)`;
          if (h.offAims >= Math.max(CHEST_OFF_AIMS, chest.aims.length)) return sideStep(h, chest, why);
          tracer.log("WARN", `${why}, aiming again (#${h.offAims})`);
          return;
        }
        if (onChest) {
          const n = h.totalClicks || 0;
          const method = n < CLICK_ORDER.length ? CLICK_ORDER[n]
            : CLICK_ORDER[CLICK_REPEAT_FROM + (n - CLICK_REPEAT_FROM) % (CLICK_ORDER.length - CLICK_REPEAT_FROM)];
          let ok = true;
          if (method === "attackKey") {
            player.setKey("attack", true);
            run.keyTicks = KEY_TAP_TICKS;
          } else if (method === "rightClick") {
            ok = player.rightClick();
          } else if (method === "legitLeft") {
            player.legitLeftClick();
          } else {
            ok = player.leftClick();
          }
          if (!ok) return;
          h.lastMethod = method;
          h.totalClicks = (h.totalClicks || 0) + 1;
          h.clicks++;
          h.chestAimedAt = 0;
          h.digAt = Date.now();
          h.nextClick = Date.now() + skewed(DIG_CLICK_GAP_MS[0], DIG_CLICK_GAP_MS[1]);
          const rd = tracer.reading();
          tracer.log("HUNT", `click #${h.totalClicks} (${method}) on the chest at ${fmtB(chest)} ok=${ok} area "${areaLine()}" feet y ${player.y().toFixed(2)} detector ${rd ? rd.d : "?"}m crosshair ${mo ? `${fmtB(mo)} ${world.blockAt(mo.x, mo.y, mo.z)}` : "none"}, eye ${chest.dist.toFixed(2)} away`);
        }
      }
      if (!seen && h.chestSeenAt) {
        h.chestSeenAt = 0;
        h.vanishes = (h.vanishes || 0) + 1;
        if (h.vanishes >= VANISH_LIMIT) {
          tracer.log("WARN", `chest at ${fmtB(t)} vanished ${h.vanishes} times, dropping the spot for this search`);
          h.excluded.add(solver.key(t));
          h.candidates = [];
          h.phase = "settle";
          return;
        }
        tracer.log("WARN", `chest at ${fmtB(t)} vanished after ${h.totalClicks || 0} clicks (now ${world.blockAt(t.x, t.y, t.z)}), stepping back to read again`);
        const p = player.pos(), a = Math.atan2(p.z - (t.z + 0.5), p.x - (t.x + 0.5));
        return moveTo(h, { x: Math.floor(t.x + 0.5 + Math.cos(a) * VANISH_STEP_BACK), y: t.y, z: Math.floor(t.z + 0.5 + Math.sin(a) * VANISH_STEP_BACK) }, "reposition", 2);
      }
      if (seen) h.chestSeenAt = Date.now();
      const waitMs = seen ? DIG_WAIT_MS : NO_CHEST_WAIT_MS;
      if (Date.now() - h.digAt < waitMs) return;
      h.digTries++;
      tracer.log("WARN", `no treasure message ${waitMs}ms after reaching ${fmtB(t)} (try ${h.digTries}, ${seen ? `chest at ${fmtB(seen)}` : "no chest near"}, ${world.blockAt(t.x, t.y, t.z)}), re-reading`);
      if (h.digTries >= DIG_TRIES || !seen) {
        h.excluded.add(solver.key(t));
        h.candidates = [];
        h.digTries = 0;
      }
      h.phase = "settle";
    },
  };

