const STEPS = {
  // shared nuc run travel (travel.js) onto the ledge
  travel() {
    if (!run.trip) {
      run.trip = createTravel({
        log,
        walk: run.stand,
        walkRange: ARRIVED - 0.4,
        landing: () => run.landing,
        landings: ledgeRow,
        distance: distToStand,
        arrived: () => distToStand() <= ARRIVED && player.onGround(),
      });
      run.trip.begin();
    }
    const res = run.trip.tick();
    if (run.stepTicks % 5 === 1) {
      const got = trackBal();
      if (arriveHole(got.tag, got.cube)) return;
    }
    if (res === "moving") {
      // on the roof a step from the stand with no route for it: the settle's keys (11-25 16:01: 2.2 off for 6s)
      const p = player.pos();
      const by = player.onGround() && Math.abs(p.y - run.stand.y) < 0.6 && roofIn(p) > -ROOF_LIP && standable(run.landing) && Math.hypot(p.x - run.stand.x, p.z - run.stand.z) <= BY_STAND;
      if (!by) run.byStandAt = 0;
      else if (!run.byStandAt) run.byStandAt = Date.now();
      if (!by || Date.now() - run.byStandAt < BY_STAND_MS) return;
      run.byStandAt = 0;
      run.trip.stop();
      run.trip = null;
      player.resetWASD();
      log("TRAVEL", `on the roof ${distToStand().toFixed(1)} from the stand at ${fmt(p)}: the rest on the keys`);
      const step = run.resumeStep;
      run.resumeStep = null;
      return settleThen(step || afterLedge());
    }
    run.byStandAt = 0;
    run.trip.stop();
    run.trip = null;
    if (res !== "arrived") {
      if (inPit() && (run.climbs || 0) < CLIMB_TRIES) return enter("climb");
      return finish(false, `couldn't reach the ledge: ${res}`);
    }
    log("TRAVEL", `on the ledge at ${fmt(player.pos())} after ${(elapsed() / 1000).toFixed(2)}s`);
    const back = run.resumeStep;
    run.resumeStep = null;
    settleThen(back || afterLedge());
  },

  settle() {
    const p = player.pos();
    const d = Math.hypot(p.x - run.stand.x, p.z - run.stand.z);
    const timedOut = elapsed() > SETTLE_MS;
    const moved = Math.hypot(player.motionX(), player.motionZ());
    const there = d <= SETTLE_DIST && player.onGround();
    // still sliding from the walk in: off the keys but sneaking, or the slide carries us over the edge
    if (there && moved > SETTLE_STILL && !timedOut) {
      player.resetWASD();
      player.setKey("sneak", true);
      return;
    }
    if (there || timedOut) {
      player.resetWASD();
      player.setKey("sneak", false);
      log("TRAVEL", `${timedOut ? "gave up settling" : "settled"} ${d.toFixed(2)} from the stand's middle at ${fmt(p)} in ${(elapsed() / 1000).toFixed(2)}s`);
      return enter(run.settleNext || afterLedge());
    }
    // sneaking can't walk off an edge
    player.setKeysTo(run.stand.x, run.stand.y, run.stand.z, true);
  },

  // one cast at a time at the rim, then back to travel (on the roof it walks to the stand, still below it plans again)
  climb() {
    if (!run.climb) {
      run.climbs = (run.climbs || 0) + 1;
      const targets = climbTargets();
      if (!targets.length) {
        log("CLIMB", `in the pit at ${fmt(player.pos())}: no roof block of the cage to aim at from here`);
        run.climbs = CLIMB_TRIES;
        return finish(false, "fell into the pit under the ledge and can't see the roof to warp back up");
      }
      const b = targets[Math.min(run.climbs - 1, targets.length - 1)];
      run.climb = { b, at: Date.now(), from: player.pos() };
      log("CLIMB", `in the pit at ${fmt(player.pos())}: warping onto the roof at ${b.x} ${b.y} ${b.z} (${targets.length} in sight, try ${run.climbs}/${CLIMB_TRIES})`);
    }
    const { b, at } = run.climb;
    let landed = false;
    try {
      landed = etherwarp.etherwarpTo(b.x, b.y, b.z);
    } catch (e) {
      log("CLIMB", `etherwarpTo threw (${e})`);
    }
    const p = player.pos();
    const up = p.y >= b.y + 0.9 && player.onGround();
    if (!landed && !up && !etherwarp.failed() && Date.now() - at < CLIMB_CAST_MS) return;
    etherwarp.stop();
    run.climb = null;
    log("CLIMB", up || landed ? `back on the roof at ${fmt(p)}` : `cast onto ${b.x} ${b.y} ${b.z} didn't land (at ${fmt(p)})`);
    enter("travel");
  },

  // lock onto the magma cube under his "Bal" tag and aim at it, holding fire while he's dormant, growing or shrinking
  wait() {
    if (run.cloak) run.cloak.wanted = false;
    if (!holdBow()) return;
    const c = run.cubeId >= 0 ? entity.byId(run.cubeId) : null;
    const hunting = yogTick(c);
    if (!hunting && (c || balSpawn)) waitLook(c);
    if (!run.ledgeAt) run.ledgeAt = Date.now();
    if (run.stepTicks % 5 !== 1 && !attrChanged) return;
    const { tag, cube } = trackBal();
    // the arrival call is made once: him seen, or a few seconds on the ledge without him, and the wait's own rules go on
    if (!run.arriveDecided && (cube || Date.now() - run.ledgeAt > ARRIVE_LEDGE_MS)) run.arriveDecided = true;
    checkDud(cube);
    if (cube) {
      const roaming = balSpawn && Math.hypot(cube.x - balSpawn.x, cube.z - balSpawn.z) > SPAWN_RADIUS;
      const steady = Date.now() - run.hpAt >= GROWN_MS;
      // at his full size on the spawn block (grown, or already full when we got here): no need to wait out steady
      const full = sizeOf(cube.health) >= fullSize;
      const bigEnough = sizeOf(cube.health) >= Math.min(START_SIZE, fullSize);
      let dying = run.snapAt && Date.now() - run.snapAt < SNAP_HOLD_MS;
      if (diedAfterRestart(cube, dying)) return toClaim();
      const spot = run.step === "wait" && !run.outsideGaveUp && hpIsSize(cube) && cube.health < DORMANT_HP ? dormantSpot() : null;
      if (spot) return goOutside(cube, spot);
      if (!hpIsSize(cube)) {
        if (dying && tauntSince(run.snapAt)) {
          log("BOSS", `taunting after the snap onto his spawn: still up, not a death`);
          run.snapAt = 0;
          dying = false;
        }
        if (!run.flatHpLogged) {
          run.flatHpLogged = true;
          log("BOSS", `cube ${cube.id} hp ${cube.health}/${cube.maxHealth} isn't a size^2: going by roaming and his taunts instead of hp`);
        }
        const taunt = recentTaunt();
        if (!dying && (roaming || taunt)) {
          run.fightHp = cube.health;
          log("BOSS", `up: hp ${cube.health} (flat), ${roaming ? `roaming at ${fmt(cube)}` : "taunting in chat"}`);
          run.fightAt = Date.now();
          return enter("fight");
        }
        if (run.ldOwed) return owedLoadout("wait", "he's on his spawn, not moving");
        if (run.stepTicks % 100 === 1) log("WAIT", `Bal on his spawn at flat hp ${cube.health}${dying ? ", snapped onto his spawn (killed)" : ""}, no taunt in ${TAUNT_UP_MS / 1000}s: waiting for him to move`);
        return;
      }
      if (cube.health > DORMANT_HP && bigEnough && !dying && (roaming || steady || full)) {
        run.fightHp = cube.health;
        log("BOSS", `up: hp ${cube.health}, ${roaming ? `roaming at ${fmt(cube)}` : full ? `full size ${fullSize}` : `steady for ${((Date.now() - run.hpAt) / 1000).toFixed(1)}s`}`);
        Object.assign(run, { fightAt: Date.now(), ledgeAt: 0 });
        return enter("fight");
      }
      if (run.ldOwed) return owedLoadout("wait", cube.health <= DORMANT_HP ? "he's dormant" : dying ? "he was just killed" : `he's at hp ${cube.health}, not up yet`);
      if (run.stepTicks % 100 === 1 && cube.health <= DORMANT_HP) log("WAIT", `Bal dormant (hp ${cube.health}), waiting for him to spawn`);
      else if (run.stepTicks % 100 === 1) log("BOSS", `Bal at hp ${cube.health}${dying ? ", snapped onto his spawn (killed), waiting for the respawn" : bigEnough ? "" : `, under size ${START_SIZE}: not starting the fight`}`);
      return;
    }
    // landed before his cube had a chance to load: the same call, from the ledge
    if (!run.arriveDecided && arriveHole(tag, null)) return;
    const down = pitReason(tag);
    if (down) return goPit(down);
    if (run.ldOwed && !tag && elapsed() >= NO_CUBE_LOADOUT_MS) return owedLoadout("wait", "no Bal yet");
    if (run.stepTicks % 100 === 1) {
      const cubes = Array.from(entity.near(BOSS_SEARCH)).filter((e) => MAGMA.test(e.type || ""));
      log("WAIT", `no Bal yet: tag=${!!tag}, spawn ${balSpawn ? fmt(balSpawn) : "unknown"}, magma cubes ${cubes.map((e) => `${e.id}@${fmt(e)} hp ${e.health}/${e.maxHealth}`).join(" ") || "none"}, ${balState.name}, ${cubeHistory()}, ${holePlayers().length} in the hole`);
    }
    // from the first wait: a trip out to the hole and back is still the same wait
    if (!run.waitSince) run.waitSince = run.stepAt;
    if (Date.now() - run.waitSince > WAIT_TIMEOUT_MS) {
      if (!topazNeeded()) return finish(false, "Bal's nametag never showed (Topaz already done)");
      if (!run.waitPastLogged) {
        run.waitPastLogged = true;
        log("WAIT", `past ${WAIT_TIMEOUT_MS / 1000}s with no Bal, still waiting: Topaz is still needed`);
      }
    }
  },

  grow() {
    STEPS.wait();
  },

  outside() {
    if (run.cloak) run.cloak.wanted = false;
    let bobbing = false;
    // a step short of the spot with no route for it: on the keys, once a spot (11-25 15:35)
    if (!run.outsideThereAt && run.trip && run.outKeyFor !== run.outside) {
      const me = player.pos(), to = { x: run.outside.x, y: me.y, z: run.outside.z };
      const by = player.onGround() && Math.abs(run.outside.y - me.y) < 0.6 && Math.hypot(to.x - me.x, to.z - me.z) <= stepOff.FAR && stepOff.lineOpen(me, to);
      if (!by) run.outByAt = 0;
      else if (!run.outByAt) run.outByAt = Date.now();
      else if (Date.now() - run.outByAt > BY_STAND_MS) {
        run.trip.stop();
        run.outKeyFor = run.outside;
        run.outStep = stepOff.createStepper();
        run.outStep.start(to);
        Object.assign(run, { trip: null, outByAt: 0, lastHp: player.health() });
        log("OUTSIDE", `a step short of the spot at ${fmt(me)}: the rest on the keys`);
      }
    }
    if (!run.outsideThereAt && !run.outStep) {
      if (!run.trip) {
        const spot = run.outside;
        run.trip = createTravel({
          log,
          walk: spot,
          walkRange: ARRIVED - 0.4,
          landing: () => spot.landing,
          landings: spot.hole ? () => holeRim(spot) : undefined,
          distance: () => Math.hypot(player.x() - spot.x, player.y() - spot.y, player.z() - spot.z),
          // it's only somewhere to wait: near it and out of Khazad-dûm will do (15:35: 4.2 off for 26.6s, then dropped)
          arrived: () => player.onGround() && (Math.hypot(player.x() - spot.x, player.y() - spot.y, player.z() - spot.z) <= ARRIVED || (!spot.hole && Math.hypot(player.x() - spot.x, player.z() - spot.z) <= OUTSIDE_NEAR && Math.abs(player.y() - spot.y) <= OUTSIDE_NEAR_DY && !inKhazad())),
        });
        run.trip.begin();
      }
      const res = run.trip.tick();
      if (res !== "moving") {
        run.trip.stop();
        run.trip = null;
        if (res !== "arrived") return backIn(`couldn't get there: ${res}`, true);
        run.outsideThereAt = Date.now();
        run.lastHp = player.health();
        player.resetWASD();
        log("OUTSIDE", `there after ${((Date.now() - run.outsideAt) / 1000).toFixed(1)}s at ${fmt(player.pos())}`);
      }
    }
    if (run.outStep) {
      const went = run.outStep.tick();
      if (went !== "moving") run.outStep = null;
      if (went === "there") run.outsideThereAt = Date.now();
      if (went === "stuck") Object.assign(run, { outsideThereAt: 0, trip: null });
    }
    if (run.outsideThereAt) {
      const defending = defendOutside();
      if (!run || run.step !== "outside") return;
      if (defending) bobStop();
      else if (!run.outStep && bobTick()) bobbing = true;
      else if ((run.outside.pit || run.outside.dormant) && run.outsideThereAt) holeLook();
    }
    if (run.outsideThereAt && !bobbing && !run.outStep && outsideCrowd()) return;
    if (run.stepTicks % 5 !== 1 && !attrChanged) return;
    const { tag, cube } = trackBal();
    if (cube) run.outsideSeenAt = Date.now();
    const sign = spawnSign(cube);
    if (run.outside.pit) {
      const done = pitSign(sign, tag, cube);
      if (done) return backIn(done, false);
      if (run.holeTrip.sign) return;
      if (Date.now() - run.outsideAt > PIT_TRIP_MAX_MS) return backIn(`no sign of him in ${PIT_TRIP_MAX_MS / 1000}s`, false);
    } else if (sign) return backIn(sign, false);
    if (!run.outside.pit && Date.now() - run.outsideAt > OUTSIDE_MAX_MS) {
      run.outsideGaveUp = true;
      return backIn(`no spawn in ${OUTSIDE_MAX_MS / 1000}s, waiting on the ledge from now on`, false);
    }
    if (!run.outsideThereAt || bobbing || run.outStep) return;
    if (run.outside.out) {
      if (!inKhazad()) {
        if (!run.outOfKhazadAt) {
          run.outOfKhazadAt = Date.now();
          run.goodY = player.y();
          run.goodSpot = { ...run.outside };
          run.triedBack = false;
          log("OUTSIDE", `out of Khazad-dûm at ${fmt(player.pos())}, waiting for a sign of him (sidebar: ${Array.from(skyblock.scoreboard()).map((l) => util.stripColor(String(l)).trim()).filter(Boolean).slice(0, 8).join(" | ")})`);
        }
        if (run.outside.dormant) {
          if (Date.now() - run.outsideSeenAt > OUTSIDE_BLIND_MS) dormantGone();
          return;
        }
        const t = run.holeTrip, stayed = Date.now() - run.outOfKhazadAt;
        if (stayed < t.stay) return;
        const still = holePlayers();
        if (still.length && stayed < PIT_STAY_MAX_MS) {
          t.stay = Math.min(PIT_STAY_MAX_MS, stayed + rand(PIT_LONGER_MS[0], PIT_LONGER_MS[1]));
          log("PIT", `${still.length} still down here after ${(stayed / 1000).toFixed(0)}s: staying to ${(t.stay / 1000).toFixed(0)}s`);
          return;
        }
        return backIn(`out of Khazad-dûm for ${(stayed / 1000).toFixed(1)}s with no sign of him, back to the ledge`, false);
      }
      if (Date.now() - run.outsideThereAt > OUTSIDE_CHECK_MS) {
        khazadSpots.push({ x: player.x(), y: player.y(), z: player.z() });
        // a spot beside the way out, not the way out itself: back to the one that worked, or its own, once each
        const own = run.outside.ref || null, back = run.goodSpot || (run.outside.moved && own ? { ...own, pit: run.outside.pit, dormant: run.outside.dormant, out: true, ref: own } : null);
        if (back && !run.triedBack) {
          run.triedBack = true;
          if (run.trip) run.trip.stop();
          log("OUTSIDE", `the sidebar says Khazad-dûm at ${fmt(player.pos())}, over to ${run.goodSpot ? "the spot that was out" : "the hole itself"} at ${fmt(back)}`);
          // back where it's known to work, nobody stood in us moves us again this trip
          Object.assign(run, { outside: back, outsideThereAt: 0, trip: null, holeStay: !!run.goodSpot });
          return;
        }
        if (run.outOfKhazadAt) return backIn("in Khazad-dûm again after a move", false);
        return backIn("the sidebar still says Khazad-dûm here", true);
      }
      return;
    }
    if (Date.now() - run.outsideSeenAt > OUTSIDE_BLIND_MS) return backIn("his cube doesn't load from here", true);
    if (!run.outside.pit && Date.now() - run.outsideThereAt > OUTSIDE_CHECK_MS && inKhazad()) return backIn("the sidebar still says Khazad-dûm here", true);
  },

  fight() {
    // our first arrow out first, then the loadout and the cloak
    if (firstShotIn()) {
      if (run.ldOwed) {
        if (!useReleased()) return;
        return owedLoadout("fight", run.firstArrowAt ? "after our first arrow" : "no arrow seen, after the first shot");
      }
      cloakWant();
    }
    const aimed = fightTick();
    if (run && run.step === "fight") keepToStand();
    // fightTick may have moved on (claim, wait) or ended the run: only hold while still fighting and on target
    hold(!!run && run.step === "fight" && aimed === true && Date.now() >= (run.holdAfter || 0) && !cloakDue());
  },

  // right click is up: leave the veil to expire and swap back before the claim (the swap rearranges the hotbar)
  disengage() {
    if (!useReleased()) return;
    // killed before the fight loadout went on: still in the return loadout
    if (!loadoutSwap() || run.ldOwed) return enter("claim");
    cloakOff();
    run.cloak = null;
    enter("returnLoadout");
  },

  // the new loadout's hotbar is different: find the bow and the cloak again
  fightLoadout() {
    if (run.stepTicks % 5 === 1) trackBal();
    // the governor swaps back to the return loadout if it sets us aside or moves on before the claim does it
    const fight = loadoutNo(fightLoadout), back = loadoutNo(returnLoadout);
    if (!run.ld) {
      stats.signal({ loadout: back });
      run.ldAt = Date.now();
    }
    if (run.unstick) {
      return loadoutStep(back, "fightLoadout", () => {
        run.unstick = false;
        run.unstuck = true;
      });
    }
    loadoutStep(fight, "wait", () => {
      loadoutLines.swaps++;
      if (run.unstuck || back === fight || chatSince(run.ldAt, LOADOUT_CONFIRM)) return fightOn();
      // polinex's skip finishes at once (18:18: 0.06s); a swap that took its time with no line, when no line has ever
      // reached us, is a real swap whose line we just don't get
      const took = Date.now() - run.ldAt;
      if (!loadoutLines.seen && took >= LOADOUT_SKIP_MS) {
        log("LOADOUT", `no hypixel loadout line seen after any of ${loadoutLines.swaps} swap(s) since the script loaded and this one took ${(took / 1000).toFixed(2)}s: keeping loadout ${fight}`);
        return fightOn();
      }
      run.ldConfirmFrom = Date.now();
      return "fightConfirm";
    });
  },

  // polinex skips a loadout it thinks is on: 18:18 and 18:21 "equipped loadout 12" in 0.06s with no chat line, then
  // the claim's swap got "Loadout 11 is already equipped!". hypixel's line can also come a moment after the swap
  // reports done, so it gets LOADOUT_CONFIRM_WAIT_MS; still nothing: through the return loadout to really put it on
  fightConfirm() {
    if (run.stepTicks % 5 === 1) trackBal();
    const fight = loadoutNo(fightLoadout), back = loadoutNo(returnLoadout);
    const line = chatSince(run.ldAt, LOADOUT_CONFIRM);
    if (line) {
      log("LOADOUT", `hypixel confirmed loadout ${fight} ${((line.at - run.ldConfirmFrom) / 1000).toFixed(2)}s after the swap reported done`);
      return enter(fightOn() || "wait");
    }
    if (Date.now() - run.ldConfirmFrom < LOADOUT_CONFIRM_WAIT_MS) return;
    log("LOADOUT", `no "You equipped Loadout ${fight}!" from hypixel ${LOADOUT_CONFIRM_WAIT_MS / 1000}s after the swap: polinex took it as already on, going through loadout ${back} to really put it on`);
    run.unstick = true;
    enter("fightLoadout");
  },

  returnLoadout() {
    loadoutStep(loadoutNo(returnLoadout), "claim", () => {
      stats.signal({ loadout: 0 });
    });
  },

  // face a roof barrier picked from where you stand and click it, up to CLAIM_CLICKS times until the claim line shows
  claim() {
    if (run.firstClickAt) {
      const got = chatSince(run.firstClickAt, CRYSTAL_CLAIMED) || chatSince(run.firstClickAt, CRYSTAL_ALREADY);
      if (got) return finish(true, `crystal claimed ("${got.text}") after ${run.claimClicks} click(s), in ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
      const denied = chatSince(run.firstClickAt, NOT_EARNED);
      if (denied) {
        if (!run.deniedAt) {
          run.deniedAt = Date.now();
          log("CLAIM", `"${denied.text}": clicking again every ${NOT_EARNED_RECLICK_MS / 1000}s for up to ${NOT_EARNED_RETRY_MS / 1000}s, the credit can land seconds after the kill`);
        }
        if (Date.now() - run.deniedAt < NOT_EARNED_RETRY_MS) {
          if (Date.now() - run.clickedAt >= NOT_EARNED_RECLICK_MS) Object.assign(run, { claimClicks: 0, firstClickAt: 0, clickedAt: 0, lookAt: 0 });
          return;
        }
        const reason = "kill not credited to us (\"haven't earned this Crystal\")";
        if (run.noRetry || !stats.canRecover(reason)) return finish(false, reason);
        log("CLAIM", `"${denied.text}" for ${NOT_EARNED_RETRY_MS / 1000}s: someone else did the damage, back to the fight loadout to wait for his next spawn`);
        stats.recover("claim", "fightLoadout", reason);
        say(`§e${reason}; waiting for Bal's next spawn (${stats.recoveries()}/${stats.max})`);
        Object.assign(run, RECOVER.claim.reset(), RECOVER.fight.reset());
        return enter("fightLoadout");
      }
      if (run.claimClicks >= CLAIM_CLICKS) {
        if (Date.now() - run.clickedAt <= CLAIM_WAIT_MS) return;
        // the tab list settles it: clicks with no reply aren't a claim (19:51, three clicks that missed, marked done)
        if (!topazNeeded()) return finish(true, `tab list says the Topaz is found (no claim line after ${run.claimClicks} clicks)`);
        if (!run.claimRounds || run.claimRounds < CLAIM_ROUNDS) {
          run.claimRounds = (run.claimRounds || 0) + 1;
          log("CLAIM", `no claim line after ${run.claimClicks} clicks and the tab list still needs the Topaz: another round (${run.claimRounds}/${CLAIM_ROUNDS})`);
          Object.assign(run, { claimClicks: 0, firstClickAt: 0, clickedAt: 0, lookAt: 0 });
          return;
        }
        return finish(false, `crystal never claimed: ${CLAIM_CLICKS * (CLAIM_ROUNDS + 1)} clicks, no claim line, Topaz still not found`);
      }
      if (Date.now() - run.clickedAt < CLAIM_RETRY_MS) return;
    }
    if (!run.lookAt) {
      // the cage is the topaz crystal's box: any barrier of it claims, so take the one needing the least turn
      const eye = world.eyePos();
      const pick = (!run.claimClicks && crystal.aimFrom(cageBox(), eye, { look: crystal.lookNow() })) || crystal.aimFrom(cageBox(), eye);
      if (pick) {
        run.claim = pick.cell;
        run.claimAim = pick.aim;
      } else {
        const c = run.claim;
        run.claimAim = { x: c.x + 0.5, y: c.y + 0.5, z: c.z + 0.5 };
      }
      const b = run.claim, a = run.claimAim;
      const dist = Math.hypot(a.x - eye.x, a.y - eye.y, a.z - eye.z);
      if (!pick) log("WARN", `no roof barrier in reach from ${fmt(player.pos())}, facing the edge's claim block ${b.x} ${b.y} ${b.z} (${dist.toFixed(2)} from the eye)`);
      else if (dist > CLICK_REACH) log("WARN", `claim block is ${dist.toFixed(2)} from the eye, past click reach`);
      rotation.generalRotateToVec(a.x, a.y, a.z);
      run.lookAt = Date.now();
      log("CLAIM", `facing ${b.x} ${b.y} ${b.z} ${world.blockAt(b.x, b.y, b.z)}, ${dist.toFixed(2)} from the eye${run.claimClicks ? ` (no reply to click ${run.claimClicks}, trying again)` : ""}`);
      return;
    }
    const b = run.claim;
    const block = player.mouseOverBlock();
    if (claimCrowd(block)) return;
    // only a click with the crosshair on the box gets a reply: every "on nothing" click went unanswered
    const settled = Date.now() - run.lookAt >= 100 && (rotation.generalIsDone() || Date.now() - run.lookAt >= CLAIM_LOOK_MS);
    const onIt = block && crystal.inBox(cageBox(), block.x, block.y, block.z) && world.blockAt(block.x, block.y, block.z) === "minecraft:barrier" && (settled || crystal.blockOut(block) <= crystal.CLICK_OUT);
    // the crosshair reaching any of the cage is enough, the turn needn't finish
    if (!onIt && (Date.now() - run.lookAt < 100 || (!rotation.generalIsDone() && Date.now() - run.lookAt < CLAIM_LOOK_MS))) return;
    if (onIt && !run.claimReadyAt) run.claimReadyAt = Date.now() + rand(0, 60);
    if (onIt && Date.now() < run.claimReadyAt) return;
    if (!onIt && Date.now() - run.lookAt < CLAIM_LOOK_MS) {
      if (Date.now() - (run.reaimAt || 0) > 250) {
        run.reaimAt = Date.now();
        rotation.generalRotateToVec(run.claimAim.x, run.claimAim.y, run.claimAim.z);
      }
      return;
    }
    if (!onIt) log("WARN", `crosshair never landed on the claim block in ${CLAIM_LOOK_MS / 1000}s (on ${block ? `${block.x} ${block.y} ${block.z}` : "nothing"}), clicking anyway`);
    if (!player.leftClick()) return;
    rotation.generalStopRotation();
    run.claimReadyAt = 0;
    run.claimClicks = (run.claimClicks || 0) + 1;
    run.clickedAt = Date.now();
    if (!run.firstClickAt) run.firstClickAt = run.clickedAt;
    // re-aim before the next click, in case the look drifted
    run.lookAt = 0;
    log("CLAIM", `left click #${run.claimClicks} on ${block ? `(${block.x},${block.y},${block.z}) ${world.blockAt(block.x, block.y, block.z)}` : "nothing"}, claim block ${b.x} ${b.y} ${b.z}`);
  },
};

