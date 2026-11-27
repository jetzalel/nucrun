function enter(step) {
  // wait <-> grow keeps the yog hunt going: yogTick itself stops it 2s before his full size
  const waiting = (x) => x === "wait" || x === "grow";
  if (run.yog && !(waiting(run.step) && waiting(step))) yogStop(`then ${step}`);
  if (run.step === "fight" && step !== "fight") fightSummary(`then ${step}`);
  if (run.claimStep && run.claimStep.stepper) run.claimStep.stepper.stop();
  run.claimStep = null;
  if (run.defending && step !== "outside") standDown("leaving the outside wait");
  if (run.drifting) stopDriftWalk();
  stats.step(step);
  run.step = step;
  run.stepAt = Date.now();
  run.stepTicks = 0;
  log("STEP", step);
  // off once we've reached him (any step past travel), on again in finish(); travel there keeps them (user 11-22)
  if (step !== "travel") instantRot.off("reached Bal");
}

const elapsed = () => Date.now() - run.stepAt;

function distToStand() {
  return Math.hypot(player.x() - run.stand.x, player.y() - run.stand.y, player.z() - run.stand.z);
}

function findTag() {
  for (const e of entity.near(BOSS_SEARCH)) {
    if (e.player || MAGMA.test(e.type || "")) continue;
    const name = strip(e.customName || e.name);
    if (!BAL_TAG.test(name)) continue;
    const why = /'s\b/i.test(name) ? "a pet's tag" : REAL_TAG.test(name) ? null : PET_TAG.test(name) ? "a pet's tag" : "unknown level, not acted on";
    if (!why) return e;
    if (run && !run.petTags.includes(name)) {
      run.petTags.push(name);
      log("TAG", `ignoring "${name}" at ${fmt(e)}: ${why}`);
    }
  }
  return null;
}

// the cube under the tag; before the tag shows, the biggest-looking one nearest the Bal block
function findCube(tag) {
  const ref = tag || run.bal;
  let best = null;
  for (const e of entity.near(BOSS_SEARCH)) {
    if (e.player || !MAGMA.test(e.type || "") || !couldBeBal(e)) continue;
    const d = Math.hypot(e.x - ref.x, e.z - ref.z);
    if (tag && d > TAG_CUBE_RADIUS) continue;
    if (!best || d < best.d) best = { e, d };
  }
  return best ? best.e : null;
}

// skyblock bows say BOW / SHORTBOW in their rarity line; id and name catch the rest
function isBow(slot) {
  const item = player.itemInfo(slot);
  if (!item) return false;
  const lore = Array.from(item.lore || []).map(strip);
  return /BOW/.test(item.id || "") || /\bbow\b/i.test(strip(item.name)) || lore.some((l) => /\b(SHORT)?BOW\b/.test(l));
}

// the etherwarp item is never a weapon: right clicking it casts instant transmission at bal
function findBowSlot() {
  const ether = player.etherwarpSlot();
  const wanted = Math.round(weaponSlot.value) - 1;
  if (wanted !== ether && isBow(wanted)) return wanted;
  for (let i = 0; i < 9; i++) if (i !== ether && isBow(i)) return i;
  return -1;
}

// the giant cube's visible point sits on an edge, so aim at its middle: the tag floats just over its top
function cubeBySize() {
  if (!balSpawn) return null;
  let best = null;
  const flats = [];
  for (const e of entity.near(BOSS_SEARCH)) {
    if (e.player || !MAGMA.test(e.type || "") || !couldBeBal(e)) continue;
    const d = Math.hypot(e.x - balSpawn.x, e.z - balSpawn.z);
    if (d > ROAM_RADIUS) continue;
    const onSpawn = d <= SPAWN_RADIUS && Math.abs(e.y - balSpawn.y) < 1;
    const max = e.maxHealth || 0;
    if (!onSpawn && !hpIsSize(e)) flats.push(e);
    if (!onSpawn && max < BIG_HP) continue;
    const score = onSpawn ? Infinity : max;
    if (!best || score > best.score) best = { e, score };
  }
  if (best) return best.e;
  // his flat 200 hp says nothing about his size: roaming 26 out with no tag in range he was never locked, and someone
  // else killed him while we waited on the ledge for 75s (11-06 00:34). the only flat cube near his spawn is him
  return flats.length === 1 ? flats[0] : null;
}

// false until the bow is in hand; finishes the run if there's none
function holdBow() {
  // the cloak cast has the sword in hand for a moment
  if (run.cloak && run.cloak.seq) return false;
  if (run.bowSlot === undefined) {
    run.bowSlot = findBowSlot();
    const item = run.bowSlot >= 0 ? player.itemInfo(run.bowSlot) : null;
    log("BOW", `slot ${run.bowSlot + 1}${item ? ` "${strip(item.name)}" ${item.id}` : ""}, etherwarp slot ${player.etherwarpSlot() + 1}`);
    if (run.bowSlot < 0) {
      finish(false, "no bow in the hotbar");
      return false;
    }
  }
  if (player.heldItemSlot() === run.bowSlot) return true;
  player.setHeldItemSlot(run.bowSlot);
  return false;
}

function aimAt(p) {
  if (!run.aim || Math.hypot(p.x - run.aim.x, p.y - run.aim.y, p.z - run.aim.z) > REAIM_MOVE || !rotation.generalIsRotating()) {
    rotation.generalRotateToVec(p.x, p.y, p.z);
    run.aim = p;
  }
}

// Kill Yogs While Waiting (user 11-22, off by default): at the ledge with nothing else left to do (the governor says every
// other crystal is done) and Bal not on his way yet (no cube above dormant, no
// shake since the wait began), the bow shoots the Yogs in sight. its own right click hold, so Bal's shot count (who
// hit him, the crystal's credit) never counts a yog arrow; dropped the moment any of that changes
const YOG_RANGE = 40;
const YOG_REPICK_MS = 1500;
const YOG_ON_TARGET_DEG = 4;
const YOG_FULL_LEAD_MS = 2000;
// null when the hunt may run, else why not (logged once per change, so a quiet log says which)
function yogBlock(cube) {
  if (!killYogs.value) return "the setting is off";
  if (run.step !== "wait" && run.step !== "grow") return `step ${run.step}`;
  let alone = true;
  try {
    if (typeof globalThis.__nucBalAlone === "function") alone = !!globalThis.__nucBalAlone();
  } catch (e) {
    alone = false;
  }
  if (!alone) return "other crystals are still to do and the governor hasn't chosen to wait here";
  // dormant, or the shake / his spawn particles (spawning, no cube yet): keep shooting
  if (!cube || cube.health <= DORMANT_HP) return null;
  if (!(run.growFullAt > 0)) return "Bal is up, no grow step seen yet";
  // growing on his spawn: until 2s before his full size (user 11-22), so the bow is back on him in time
  const left = run.growFullAt - Date.now();
  return left > YOG_FULL_LEAD_MS ? null : `Bal is ${YOG_FULL_LEAD_MS / 1000}s or less from his full size`;
}
function yogAllowed(cube) {
  const why = yogBlock(cube);
  // the setting being off isn't worth a line
  if (why !== run.yogWhy && (why || run.yogWhy) && why !== "the setting is off") log("YOG", why ? `not hunting yogs: ${why}${cube ? ` (hp ${cube.health}${run.growFullAt ? `, full in ${Math.max(0, (run.growFullAt - Date.now()) / 1000).toFixed(1)}s` : ""})` : ""}` : "hunting yogs while Bal isn't up");
  run.yogWhy = why;
  return !why;
}
function isYog(e) {
  if (!MAGMA.test(e.type || "") || !(e.health > 0) || e.id === run.cubeId || e.id === balCubeId) return false;
  // more hp than bal can ever have: a yog (couldBeBal rules it out for the lobby and says so once)
  return !couldBeBal(e);
}
function pickYog() {
  const me = player.pos();
  let best = null;
  for (const e of Array.from(entity.near(YOG_RANGE))) {
    if (!isYog(e)) continue;
    const pt = entity.visiblePointOn(e.id);
    if (!pt) continue;
    const d = Math.hypot(e.x - me.x, e.y - me.y, e.z - me.z);
    if (!best || d < best.d) best = { id: e.id, pt, d };
  }
  return best;
}
function yogHold(on) {
  if (!!run.yogHolding === on) return;
  player.setKey("use", on);
  run.yogHolding = on;
}
function yogStop(why) {
  yogHold(false);
  if (run.yog) log("YOG", `stopped hunting yogs (${why}): ${run.yogKills || 0} gone after our arrows this wait`);
  run.yog = null;
  run.aim = null;
}
// true while it has a yog to shoot (the caller skips its own look)
function yogTick(cube) {
  if (!yogAllowed(cube)) {
    if (run.yog) yogStop(run.yogWhy || "not allowed");
    return false;
  }
  if (!run.yog) run.yog = { id: -1, pickedAt: 0, shotAt: 0 };
  const y = run.yog;
  let e = y.id >= 0 ? entity.byId(y.id) : null;
  if (y.id >= 0 && (!e || !(e.health > 0))) {
    if (y.shotAt) {
      run.yogKills = (run.yogKills || 0) + 1;
      log("YOG", `yog ${y.id} gone after our arrows (${run.yogKills} this wait)`);
    }
    Object.assign(y, { id: -1, shotAt: 0 });
    e = null;
  }
  if (!e || Date.now() - y.pickedAt >= YOG_REPICK_MS) {
    const pick = pickYog();
    if (pick && pick.id !== y.id) {
      log("YOG", `shooting yog ${pick.id} ${pick.d.toFixed(0)} away (hp ${entity.byId(pick.id) ? entity.byId(pick.id).health : "?"})`);
      Object.assign(y, { id: pick.id, shotAt: 0 });
    }
    y.pickedAt = Date.now();
    if (!pick && !y.noneLogged) {
      y.noneLogged = true;
      const cubes = Array.from(entity.near(YOG_RANGE)).filter((x) => MAGMA.test(x.type || "") && x.health > 0);
      log("YOG", `no yog in sight within ${YOG_RANGE}: ${cubes.map((x) => `${x.id} hp ${x.health}${isYog(x) ? " (yog, not visible)" : ""}`).join(", ") || "no magma cubes near"}`);
    }
    if (pick) y.noneLogged = false;
    if (!pick) {
      Object.assign(y, { id: -1, shotAt: 0 });
      yogHold(false);
      return false;
    }
  }
  const pt = entity.visiblePointOn(y.id);
  if (!pt) {
    yogHold(false);
    return false;
  }
  aimAt(pt);
  const eye = player.eyePos ? player.eyePos() : { x: player.pos().x, y: player.pos().y + 1.62, z: player.pos().z };
  const want = Math.atan2(-(pt.x - eye.x), pt.z - eye.z) * 180 / Math.PI;
  const off = Math.abs(((player.yaw() - want) % 360 + 540) % 360 - 180);
  const on = off <= YOG_ON_TARGET_DEG || rotation.generalIsDone();
  yogHold(on);
  if (on && !y.shotAt) y.shotAt = Date.now();
  return true;
}

// the wait's look: near his spawn, never the exact same angle again. 11-22 07:52 the camera sat on one angle for 117 of
// 140s, and aimAt sent the same rotation again every tick it was idle
const LOOK_LOST = 6;
const LOOK_AGAIN_MS = 1500;
const bell = () => (Math.random() + Math.random() + Math.random()) * 2 / 3 - 1;
const restOffset = (r) => ({ x: bell() * r, y: bell() * r * 0.6, z: bell() * r });
function restAt(base, spread, shiftMs) {
  const now = Date.now();
  if (!run.rest || now >= run.rest.until) run.rest = { o: restOffset(spread), until: now + rand(shiftMs[0], shiftMs[1]), fresh: true };
  const o = run.rest.o, p = { x: base.x + o.x, y: base.y + o.y, z: base.z + o.z };
  const moved = run.rest.fresh || !run.aim || Math.hypot(p.x - run.aim.x, p.y - run.aim.y, p.z - run.aim.z) > REAIM_MOVE;
  if (!moved && (rotation.generalIsRotating() || lookError(run.aim) < LOOK_LOST || now - (run.restSentAt || 0) < LOOK_AGAIN_MS)) return;
  run.rest.fresh = false;
  run.restSentAt = now;
  rotation.generalRotateToVec(p.x, p.y, p.z);
  run.aim = p;
}

function waitLook(c) {
  const bal = aimPoint(c || balSpawn);
  if (c && sizeOf(c.health) >= fullSize - 4) return aimAt(bal);
  restAt(bal, 1.8, [20000, 90000]);
}

// down the hole: up at his spawn. straight over us there's no yaw to it, so it's pushed out the way we face
function holeLook() {
  const me = player.pos();
  let dx = balSpawn.x - me.x, dz = balSpawn.z - me.z;
  const flat = Math.hypot(dx, dz);
  if (flat < 1.5) {
    if (run.holeFace == null) run.holeFace = player.yaw() * Math.PI / 180;
    dx = -Math.sin(run.holeFace) * 2.5;
    dz = Math.cos(run.holeFace) * 2.5;
  }
  restAt({ x: me.x + dx, y: balSpawn.y + 1, z: me.z + dz }, 0.9, [15000, 60000]);
}

// bal's hp is always size^2 up to 784; anything bigger, or ruled out before, is another magma cube (a yog)
function couldBeBal(e) {
  if (notBal.has(e.id)) return false;
  if ((e.health || 0) > BAL_MAX_HP || (e.maxHealth || 0) > BAL_MAX_HP) {
    notBal.add(e.id);
    log("BOSS", `cube ${e.id} at ${fmt(e)} hp ${e.health}/${e.maxHealth} is more than Bal can have, ruled out for this lobby`);
    return false;
  }
  return true;
}

// a death in the fight: a second lower size this long after the first drop, or the drop held this long
const DEATH_STEP_MIN_MS = 400;
const DEATH_HOLD_MS = 2500;

const sizeOf = (hp) => (hp <= DORMANT_HP ? 1 : Math.round(Math.sqrt(hp)));

