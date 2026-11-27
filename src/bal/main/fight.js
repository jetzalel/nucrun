// his hp on the spawn block says where he is in his cycle: growing (full at fullAt), shrinking (died at killAt) or
// already dormant when we got here (died by killBy at the latest, since shrinking from full takes that long).
// a first reading mid-size (or size 1, which he passes both ways) says nothing until the next step, ~1s later
function readPhase(prevHp, hp, prevAt) {
  const now = Date.now();
  const s = sizeOf(hp);
  if (prevHp != null && Math.abs(s - sizeOf(prevHp)) === 1 && now - prevAt >= 600 && now - prevAt <= 2000) {
    stepMs = stepMs * 0.8 + (now - prevAt) * 0.2;
  }
  let sig = null;
  if (prevHp != null && hp > prevHp) {
    if (s > fullSize) fullSize = s;
    sig = { bal: "grow", size: s, startAt: now - (s - 1) * stepMs, fullAt: now + (fullSize - s) * stepMs };
    run.growFullAt = sig.fullAt;
  } else if (prevHp != null && hp < prevHp) {
    // one size step down isn't a death: hits from other players knock him down a size while he's alive (529 -> 484
    // 0.26s apart, alive and fightable, read as dead and left, 2026-10-21). a death shrinks him one size every step
    // time, so it takes two drops in a row at that pace
    const gap = prevAt ? now - prevAt : 0;
    const timed = gap >= stepMs * 0.5 && gap <= stepMs * 2.5;
    run.downSteps = timed ? (run.downSteps || 0) + 1 : 0;
    if (run.downSteps >= 2) run.growFullAt = 0;
    if (run.downSteps >= 2) sig = { bal: "dead", size: s, killAt: now - Math.max(0, fullSize - s) * stepMs };
    else log("PHASE", `down a size (hp ${prevHp} -> ${hp}${gap ? `, ${(gap / 1000).toFixed(2)}s after the last` : ""}): not called dead until he keeps shrinking at his step pace`);
  }
  if (prevHp != null && hp > prevHp) run.downSteps = 0; else if (prevHp == null && hp < DORMANT_HP) {
    sig = { bal: "dormant", killBy: now - (fullSize - 1) * stepMs };
  }
  if (!sig) return;
  if (sig.bal !== run.phase) {
    run.phase = sig.bal;
    const secs = (t) => `${(Math.abs(t - now) / 1000).toFixed(1)}s`;
    log("PHASE", sig.bal === "grow" ? `growing: size ${s}/${fullSize}, full in ${secs(sig.fullAt)}`
      : sig.bal === "dead" ? `shrinking: size ${s}, died ~${secs(sig.killAt)} ago`
        : `dormant on arrival: died at least ${secs(sig.killBy)} ago`);
  }
  stats.signal(sig);
}

// true on the read where his cube jumps onto the spawn block (his death teleport)
function snapped(cube) {
  const now = Date.now();
  const prev = run.lastCube;
  run.lastCube = { id: cube.id, x: cube.x, z: cube.z, at: now };
  if (!prev || !balSpawn || Math.hypot(cube.x - balSpawn.x, cube.z - balSpawn.z) > SNAP_SPAWN_RADIUS) return false;
  // the lock moved to another cube: no jump of his (11-04 01:30: 676 hp roaming, then a new flat-200 cube on the
  // spawn read as his death; he was up and taunting, we waited 15s and left him)
  if (prev.id !== undefined && prev.id !== cube.id) return false;
  // a teleport packet for his cube since the last read, landing on the spawn block from SNAP_DIST or more away
  const pkt = balMoves.filter((m) => m.at > prev.at && m.at <= now).pop();
  balMoves.length = 0;
  if (pkt) {
    const onSpawn = Math.hypot(pkt.x - balSpawn.x, pkt.z - balSpawn.z) <= SNAP_SPAWN_RADIUS;
    const from = Math.hypot(pkt.x - prev.x, pkt.z - prev.z);
    log("PKT", `${pkt.kind} packet for cube ${cube.id}: (${pkt.x.toFixed(1)}, ${pkt.y.toFixed(1)}, ${pkt.z.toFixed(1)}), ${from.toFixed(1)} from the last read${onSpawn ? ", onto his spawn block" : ""}`);
    if (onSpawn && from >= SNAP_DIST && !(run.roseAt && now - run.roseAt < SNAP_GROW_MS && !(cube.health < run.hp))) {
      run.snapAt = now;
      log("BOSS", `snapped onto his spawn block (${pkt.kind} packet) from ${from.toFixed(1)} away (hp ${cube.health}): killed`);
      return true;
    }
  }
  const jump = Math.hypot(cube.x - prev.x, cube.z - prev.z);
  const secs = Math.max(0.05, (now - prev.at) / 1000);
  if (jump < SNAP_DIST || jump / secs < SNAP_SPEED) return false;
  if (run.roseAt && now - run.roseAt < SNAP_GROW_MS && !(cube.health < run.hp)) {
    log("BOSS", `hopped onto his spawn block from ${jump.toFixed(1)} away (hp ${cube.health}) ${((now - run.roseAt) / 1000).toFixed(2)}s after growing: a respawn, not a death`);
    return false;
  }
  run.snapAt = now;
  log("BOSS", `snapped onto his spawn block from ${jump.toFixed(1)} away in ${secs.toFixed(2)}s (hp ${cube.health}): killed`);
  return true;
}

// false when his hp isn't his size^2 (the flat 200 since 2026-11-02): no phase or size reading off it then
function hpIsSize(cube) {
  const max = cube.maxHealth || 0;
  return max <= DORMANT_HP ? isSizeSquare(cube.health || 0) : isSizeSquare(max);
}

// "You cannot best me!" comes with his death as well as his fights; anything else after the snap means he's still up
const DEATH_TAUNT = /cannot best me/i;
function tauntSince(at) {
  return chat.some((c) => c.at > at && BAL_TAUNT.test(c.text) && !BAL_KILLED.test(c.text) && !DEATH_TAUNT.test(c.text));
}

function recentTaunt() {
  const since = Date.now() - TAUNT_UP_MS;
  return chat.some((c) => c.at >= since && BAL_TAUNT.test(c.text) && !BAL_KILLED.test(c.text));
}

function isSizeSquare(hp) {
  if (hp <= DORMANT_HP) return true;
  const r = Math.round(Math.sqrt(hp));
  return Math.abs(r * r - hp) < 0.01;
}

function aimPoint(cube) {
  return { x: cube.x, y: cube.y + run.tagRise / 2, z: cube.z };
}

function lookError(p) {
  const eye = world.eyePos();
  const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
  const yaw = normYaw(Math.atan2(-dx, dz) * 180 / Math.PI);
  const pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI;
  return Math.max(Math.abs(yawDelta(yaw, normYaw(player.yaw()))), Math.abs(pitch - player.pitch()));
}

// one fight tick: tracks his hp and aims; true when the aim is on him (the caller holds right click then)
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });

function entryAt(a, b, box) {
  let lo = 0, hi = 1;
  for (const [k, min, max] of [["x", box.minX, box.maxX], ["y", box.minY, box.maxY], ["z", box.minZ, box.maxZ]]) {
    const d = b[k] - a[k];
    if (Math.abs(d) < 1e-9) {
      if (a[k] < min || a[k] > max) return null;
      continue;
    }
    let t1 = (min - a[k]) / d, t2 = (max - a[k]) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    lo = Math.max(lo, t1);
    hi = Math.min(hi, t2);
    if (lo > hi) return null;
  }
  return lo;
}

function playerBoxes() {
  const c = ARROW_CLEARANCE;
  return entity.players(FIGHT_PLAYERS_RADIUS).map((pl) => ({
    name: pl.name, minX: pl.x - 0.3 - c, maxX: pl.x + 0.3 + c, minY: pl.y - c, maxY: pl.y + 1.8 + c, minZ: pl.z - 0.3 - c, maxZ: pl.z + 0.3 + c,
  }));
}

const blockerOf = (from, to, boxes) => boxes.find((b) => entryAt(from, to, b) !== null) || null;

function clearShot(cube, eye = world.eyePos(), spots = AIM_SPOTS) {
  const w = 0.52 * sizeOf(cube.health || run.fightHp);
  const box = { minX: cube.x - w / 2, maxX: cube.x + w / 2, minY: cube.y, maxY: cube.y + w, minZ: cube.z - w / 2, maxZ: cube.z + w / 2 };
  const dx = cube.x - eye.x, dz = cube.z - eye.z, len = Math.hypot(dx, dz) || 1;
  const boxes = playerBoxes();
  let why = null;
  for (const [side, up] of spots) {
    const spot = { x: cube.x - (dz / len) * side * w / 2, y: cube.y + up * w, z: cube.z + (dx / len) * side * w / 2 };
    const enter = entryAt(eye, spot, box);
    if (enter === null) continue;
    const reach = Math.hypot(spot.x - eye.x, spot.y - eye.y, spot.z - eye.z);
    const hit = lerp(eye, spot, Math.min(1, enter + 0.3 / reach));
    const blocker = blockerOf(eye, hit, boxes);
    if (blocker) {
      why = why || `${blocker.name} in the way`;
      continue;
    }
    const r = world.raytraceFrom(eye, hit);
    if (r && r.type === "BLOCK") {
      why = why || "blocks in the way";
      continue;
    }
    return { p: hit, why: null };
  }
  return { p: null, why: why || "no aim spot on him" };
}

function lookBlocker(reach) {
  const eye = world.eyePos();
  const yaw = player.yaw() * Math.PI / 180, pitch = player.pitch() * Math.PI / 180;
  const end = { x: eye.x - Math.sin(yaw) * Math.cos(pitch) * reach, y: eye.y - Math.sin(pitch) * reach, z: eye.z + Math.cos(yaw) * Math.cos(pitch) * reach };
  return blockerOf(eye, end, playerBoxes());
}

function standable(b) {
  const solidAt = (dy) => world.isSolid({ x: b.x, y: b.y + dy, z: b.z });
  return (world.blockAt(b.x, b.y, b.z) === "minecraft:barrier" || solidAt(0)) && !solidAt(1) && !solidAt(2);
}

function clearStand(cube) {
  const me = player.pos();
  const eyeUp = world.eyePos().y - me.y;
  const others = roofPlayers();
  let best = null;
  for (const e of [run.edge].concat(EDGES.filter((x) => x !== run.edge))) {
    for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) {
      if (e === run.edge && o === run.off) continue;
      const spot = edgeSpot(e, o);
      if (takenBy(spot, others)) continue;
      const cost = Math.hypot(spot.stand.x - me.x, spot.stand.z - me.z) + (e === run.edge ? 0 : OTHER_EDGE_COST);
      if ((best && cost >= best.cost) || !standable(spot.landing)) continue;
      if (clearShot(cube, { x: spot.stand.x, y: spot.stand.y + eyeUp, z: spot.stand.z }, AIM_SPOTS.slice(0, 5)).p) best = { spot, cost };
    }
  }
  return best && best.spot;
}

function lineBlockedCheck(why, cube) {
  const now = Date.now();
  if (!why) {
    if (run.lineBlockedSince) log("FIGHT", `line of fire clear again after ${((now - run.lineBlockedSince) / 1000).toFixed(1)}s`);
    run.lineBlockedSince = 0;
    return false;
  }
  if (!run.lineBlockedSince) {
    run.lineBlockedSince = now;
    log("FIGHT", `holding fire: ${why}`);
  }
  if (run.shot.p || now - run.lineBlockedSince < LINE_REPOSITION_MS || now - (run.lineMovedAt || 0) < LINE_MOVE_COOLDOWN_MS) return false;
  run.lineMovedAt = now;
  const spot = clearStand(cube);
  if (!spot) {
    log("FIGHT", `no spot on the roof has a clear shot (${why}), holding fire`);
    return false;
  }
  const from = fmt(run.stand), otherEdge = spot.edge !== run.edge;
  Object.assign(run, { lineBlockedSince: 0, shiftedAt: otherEdge ? now : run.shiftedAt });
  const kept = sideTo(spot, "fight");
  log("FIGHT", `no clear shot from ${from} (${why}): moving to ${fmt(run.stand)} on the ${run.edge.name} edge, clear from there${kept ? ", on the keys" : ""}`);
  return !kept;
}

function fightTick() {
  if (!holdBow()) return false;
  const killed = run.shots && run.fightAt ? chat.find((c) => c.at >= run.fightAt && BAL_KILLED.test(c.text) && !PLAYER_LINE.test(c.text)) : null;
  if (killed) {
    log("BOSS", `dead: "${killed.text}" after ${run.shots} shots`);
    if (run.fightHp) fullSize = sizeOf(run.fightHp);
    return toClaim();
  }
  const tag = findTag();
  const cube = entity.byId(run.cubeId);
  if (cube && !couldBeBal(cube)) {
    log("BOSS", `locked cube ${cube.id} isn't Bal (hp ${cube.health}), back to waiting for him`);
    balCubeId = -1;
    Object.assign(run, { cubeId: -1, hp: null, hpAt: Date.now(), fightHp: 0, gone: 0, aim: null, shots: 0 });
    return enter("wait");
  }
  if (cube && cube.health > run.fightHp) run.fightHp = cube.health;
  // the death teleport onto his spawn block ends the fight at once, before the shrink steps confirm it
  if (cube && snapped(cube)) {
    run.drop = null;
    if (!run.shots) {
      log("BOSS", "killed before we shot, waiting for the respawn");
      run.hp = null;
      run.fightHp = 0;
      return enter("wait");
    }
    log("BOSS", `dead: cube ${run.cubeId} snapped onto his spawn block after ${run.shots} shots`);
    fullSize = sizeOf(run.fightHp);
    return toClaim();
  }
  // shrink steps are whole size^2 values; arrow damage leaves fractions like 565.09. one whole step down can also be
  // a hit from someone else while he's alive, so a death needs a second, lower step, or the same low size held for
  // DEATH_HOLD_MS; a rise or a fraction (he's taking damage, so alive) calls it off
  if (cube && cube.health !== null && run.drop) {
    const d = run.drop;
    if (cube.health > d.hp || !isSizeSquare(cube.health)) {
      log("BOSS", `hp ${d.hp} -> ${cube.health} after the drop: still alive, fighting on`);
      run.drop = null;
    } else if (cube.health < d.hp && Date.now() - d.at >= DEATH_STEP_MIN_MS) d.confirmed = `shrank again to ${cube.health}`;
    else if (Date.now() - d.at >= DEATH_HOLD_MS) d.confirmed = `held at ${cube.health} for ${(DEATH_HOLD_MS / 1000).toFixed(1)}s`;
  } else if (cube && cube.health !== null && cube.health < run.fightHp && isSizeSquare(cube.health) && hpIsSize(cube)) {
    run.drop = { hp: cube.health, from: run.fightHp, at: Date.now() };
    log("BOSS", `hp ${run.fightHp} -> ${cube.health}, a whole size down: checking it's a death before leaving him`);
  }
  if (cube && run.drop && run.drop.confirmed) {
    const d = run.drop;
    run.drop = null;
    log("BOSS", `death confirmed: ${d.confirmed}`);
    // the crystal only goes to players who hit him, so a death we never shot at means waiting for the respawn
    if (!run.shots) {
      log("BOSS", `shrinking (hp ${d.from} -> ${cube.health}) before we shot, waiting for the respawn`);
      run.downSteps = 1;
      readPhase(d.hp, cube.health, d.at);
      run.hp = null;
      run.fightHp = 0;
      return enter("wait");
    }
    log("BOSS", `dead: cube ${run.cubeId} shrinking (hp ${d.from} -> ${cube.health}) at ${fmt(cube)} after ${run.shots} shots`);
    fullSize = sizeOf(run.fightHp);
    return toClaim();
  }
  if (tag && cube && tag.y > cube.y) run.tagRise = tag.y - cube.y;
  if (tag || cube) run.gone = 0;
  else if (++run.gone >= GONE_TICKS) {
    if (!run.shots) return finish(false, "lost Bal before shooting him");
    log("BOSS", `nametag and cube ${run.cubeId} gone after ${run.shots} shots`);
    return toClaim();
  }
  if (!cube) {
    if (run.stepTicks % 20 === 0) log("FIGHT", `cube ${run.cubeId} not loaded, tag=${!!tag}, holding fire`);
    return;
  }
  if (run.stepTicks % 5 === 0 && shiftCheck(cube)) return false;
  probe(cube, tag);
  if (!run.shot || run.stepTicks % 2 === 0) run.shot = clearShot(cube);
  const p = run.shot.p || aimPoint(cube);
  aimAt(p);
  const err = lookError(p);
  const inLine = run.shot.p ? lookBlocker(Math.hypot(p.x - world.eyePos().x, p.y - world.eyePos().y, p.z - world.eyePos().z)) : null;
  const why = run.shot.why || (inLine ? `${inLine.name} in front of the aim` : null);
  run.lineBlocked = !!why;
  if (lineBlockedCheck(why, cube)) return false;
  if (run.stepTicks % 20 === 0) log("FIGHT", `${run.shots} holds, ${run.holding ? "holding" : "not holding"}, aim error ${err.toFixed(1)}${why ? `, ${why}` : ""}, tag=${!!tag} cube ${cube.id} at ${fmt(cube)} hp=${cube.health}`);
  return !why && err <= AIM_TOLERANCE;
}

// a shake that brings no growing cube: the governor hears the next shake is the one that spawns him
function checkDud(cube) {
  const shake = chat.filter((c) => SHAKE_LINE.test(c.text) && !PLAYER_LINE.test(c.text)).pop();
  if (!shake || shake.at <= run.dudShakeAt) return;
  const age = Date.now() - shake.at;
  if ((cube && cube.health > DORMANT_HP) || age > DUD_LOOK_MS) {
    run.dudShakeAt = shake.at;
    return;
  }
  if (age < DUD_SHAKE_MS) return;
  // particles at his spawn since the shake: he's coming, even with no cube in sight yet
  if (spawnParticles.some((q) => q.at >= shake.at && isSignature(q))) {
    if (!run.particleShakeSaid || run.particleShakeSaid !== shake.at) {
      run.particleShakeSaid = shake.at;
      log("WAIT", `no cube ${(age / 1000).toFixed(1)}s after "${shake.text}", but particles at his spawn since (${particleSummary(shake.at)}): not a dud, still watching`);
    }
    if (age < DUD_LOOK_MS) return;
  }
  run.dudShakeAt = shake.at;
  log("WAIT", `dud shake: ${(age / 1000).toFixed(1)}s after "${shake.text}" there's ${cube ? `only a dormant cube (hp ${cube.health})` : "no cube"} at his spawn; the next shake is the one that spawns him`);
  stats.signal({ bal: "dud", shakeAt: shake.at });
}

// finds and tracks his cube and reads his phase off each hp step; from the wait too, and on the way in (travel,
// loadout swap) as soon as his cube loads, so the governor hears he's dead or growing before we're even there
function setState(name, source) {
  const now = Date.now();
  if (balState.name === name) return;
  const age = (k) => (signAt[k] ? `${k} ${((now - signAt[k]) / 1000).toFixed(0)}s` : null);
  log("STATE", `${balState.name} -> ${name} (${source}) after ${balState.since ? ((now - balState.since) / 1000).toFixed(1) : "?"}s; last seen: ${["cube", "tag", "shake", "particles", "taunt"].map(age).filter(Boolean).join(", ") || "nothing"}`);
  balState = { name, source, since: now };
}

// on his spawn block or under his own tag; a lone flat cube roaming nearby isn't sure to be him
const trusted = (cube, tag) => (balSpawn && Math.hypot(cube.x - balSpawn.x, cube.z - balSpawn.z) <= SNAP_SPAWN_RADIUS) || (!!tag && Math.hypot(cube.x - tag.x, cube.z - tag.z) <= TAG_CUBE_RADIUS);

function readState(tag, cube) {
  const now = Date.now();
  const shake = chat.filter((c) => SHAKE_LINE.test(c.text) && !PLAYER_LINE.test(c.text)).pop();
  const taunt = chat.filter((c) => BAL_TAUNT.test(c.text)).pop();
  const seen = spawnParticles.filter(isSignature).pop();
  Object.assign(signAt, shake && { shake: shake.at }, taunt && { taunt: taunt.at }, seen && { particles: seen.at }, tag && { tag: now }, cube && { cube: now });
  if (cube) {
    if (run.snapAt && now - run.snapAt < SNAP_HOLD_MS) return setState("dead", "snapped onto his spawn");
    if (run.phase === "dead" && cube.health > DORMANT_HP) return setState("dead", "shrinking");
    if (cube.health <= DORMANT_HP) return setState("dormant", `hp ${cube.health}`);
    // a flat or steady hp sends no phase: without this the governor called him a dud and left (11-25 22:45, 22:48)
    if (!run.presentSent && trusted(cube, tag)) {
      run.presentSent = true;
      stats.signal({ bal: "present" });
    }
    if (!hpIsSize(cube)) return setState(run.step === "fight" ? "up" : "size unknown", `flat hp ${cube.health}`);
    if (run.step === "fight" || sizeOf(cube.health) >= Math.min(START_SIZE, fullSize)) return setState("up", `hp ${cube.health}`);
    return setState(run.roseAt && now - run.roseAt < 5000 ? "growing" : "present", `hp ${cube.health}`);
  }
  const sign = tag ? "his tag" : [["particles", seen], ["shake", shake]].filter(([, q]) => q && now - q.at < DUD_LOOK_MS).map(([k]) => k)[0];
  setState(sign ? "signs, no cube" : "absent", sign || "nothing of him");
}

function trackBal() {
  const got = lockBal();
  attrChanged = false;
  readState(got.tag, got.cube);
  // the hole trips start over once he's really been seen, but not while one is still deciding
  if (got.cube && trusted(got.cube, got.tag) && run.step !== "outside" && (pit.trips || pit.endAt)) resetPit("his cube is up here");
  return got;
}

function lockBal() {
  // his tag only loads close up; once his cube is known it's tracked by id at any range
  const tag = findTag();
  let cube = balCubeId >= 0 ? entity.byId(balCubeId) : null;
  if (cube && !couldBeBal(cube)) {
    cube = null;
    balCubeId = -1;
    run.cubeId = -1;
  }
  let how = "remembered id";
  if (!cube && tag) { cube = findCube(tag); how = `under tag at ${fmt(tag)}`; }
  if (!cube) { cube = cubeBySize(); how = `by size near spawn ${fmt(balSpawn || { x: 0, y: 0, z: 0 })}`; }
  if (!cube) return { tag, cube: null };
  if (cube.id !== run.cubeId) {
    run.cubeId = cube.id;
    balCubeId = cube.id;
    log("BOSS", `locked cube ${cube.id} ${cube.type} at ${fmt(cube)} hp ${cube.health} (${how}) during ${run.step}`);
  }
  if (tag && tag.y > cube.y) run.tagRise = tag.y - cube.y;
  probe(cube, tag);
  snapped(cube);
  if (cube.health !== run.hp) {
    log("WAIT", `cube hp ${run.hp} -> ${cube.health} (max ${cube.maxHealth}), rise ${run.tagRise.toFixed(1)}`);
    const rising = run.hp != null && cube.health > run.hp;
    // growing again is a respawn: the snap is history
    if (rising) {
      run.snapAt = 0;
      run.roseAt = Date.now();
    }
    const onSpawn = !balSpawn || Math.hypot(cube.x - balSpawn.x, cube.z - balSpawn.z) <= SPAWN_RADIUS;
    // the first reading isn't a step, so its gap to the next one says nothing about his step time
    if (onSpawn && isSizeSquare(cube.health)) readPhase(run.hp, cube.health, run.hpStepped ? run.hpAt : 0);
    run.hpStepped = run.hp != null;
    run.hp = cube.health;
    run.hpAt = Date.now();
    // a growing bal has respawned: off the wait step so the governor doesn't leave him for dormant mid-grow
    if (rising && run.step === "wait") enter("grow");
    else if (!rising && run.step === "grow") enter("wait");
  }
  if (cube.health <= DORMANT_HP && (!balSpawn || !balSpawn.seen)) {
    if (balSpawn) log("BOSS", `seen dormant at ${fmt(cube)}, predicted spawn was ${fmt(balSpawn)}`);
    setSpawn({ x: cube.x, y: cube.y, z: cube.z, seen: true });
  }
  return { tag, cube };
}

