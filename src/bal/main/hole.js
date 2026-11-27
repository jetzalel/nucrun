function spreadSpot(spot, avoid, before = []) {
  if (!spot.landing || !balSpawn) return spot;
  const others = Array.from(entity.players(SPREAD_SEE)).filter((pl) => Math.abs(pl.y - spot.y) < CROWD_DY);
  const L = spot.landing, cands = [];
  for (let dx = -SPREAD_R; dx <= SPREAD_R; dx++)
    for (let dz = -SPREAD_R; dz <= SPREAD_R; dz++)
      for (const dy of [0, 1, -1]) {
        const b = { x: L.x + dx, y: L.y + dy, z: L.z + dz };
        if (!standable(b) || !openAt(b.x, b.y + 1, b.z) || THIN_FLOOR.test(String(world.blockAt(b.x, b.y, b.z)))) continue;
        if (spot.hole && !holeColumn(b)) continue;
        const c = { x: b.x + 0.5, z: b.z + 0.5 };
        const d = Math.hypot(c.x - balSpawn.x, c.z - balSpawn.z);
        // nearer his spawn than the spot seen outside can be inside Khazad-dûm again
        if (!spot.hole && d < spot.d - 0.5) break;
        if (avoid && Math.hypot(c.x - avoid.x, c.z - avoid.z) < CROWD_TAKEN) break;
        if (khazadSpots.some((p) => Math.hypot(c.x - p.x, c.z - p.z) < 1 && b.y + 1 >= p.y - 0.5)) break;
        // down the hole only as low as where we know the sidebar changed (11-23 22:30: one block up was Khazad-dûm again)
        if ((spot.pit || spot.dormant) && run.goodY !== undefined && b.y + 1 > run.goodY + 0.1) continue;
        if (before.some((p) => Math.hypot(c.x - p.x, c.z - p.z) < 0.9)) break;
        if (!others.some((pl) => Math.hypot(pl.x - c.x, pl.z - c.z) < CROWD_TAKEN)) cands.push({ b, d });
        break;
      }
  if (!cands.length) return spot;
  const pick = cands[Math.floor(Math.random() * cands.length)];
  return { ...spot, x: pick.b.x + 0.5 + rand(-SPREAD_JITTER, SPREAD_JITTER), y: pick.b.y + 1, z: pick.b.z + 0.5 + rand(-SPREAD_JITTER, SPREAD_JITTER), landing: pick.b, d: pick.d, ref: spot.ref || spot, spread: true, moved: pick.b.x !== L.x || pick.b.y !== L.y || pick.b.z !== L.z };
}

// a player on top of us while we wait: a random beat, then another free block near it
function outsideCrowd() {
  if (run.stepTicks % 5 !== 0) return false;
  const now = Date.now(), me = player.pos();
  const inHole = run.outside.pit || run.outside.dormant;
  if (inHole && run.holeStay) return false;
  const on = Array.from(entity.players(CROWD_DY + 2)).find((pl) => Math.hypot(pl.x - me.x, pl.z - me.z) < (inHole ? HOLE_CLOSE : CROWD_TOO_CLOSE) && Math.abs(pl.y - me.y) < CROWD_DY);
  if (!on) {
    if (run.outCrowdSince) log("CROWD", "nobody on top of us any more, waiting here");
    run.outCrowdSince = 0;
    return false;
  }
  if (now - (run.outCrowdMovedAt || 0) < (inHole ? run.outCrowdRest || 0 : CROWD_COOLDOWN_MS)) return false;
  if (!run.outCrowdSince) {
    run.outCrowdSince = now;
    run.outCrowdWait = inHole ? rand(HOLE_CROWD_MS[0], HOLE_CROWD_MS[1]) : rand(CROWD_WAIT_MS[0], CROWD_WAIT_MS[1]);
    log("CROWD", `${on.name} is ${Math.hypot(on.x - me.x, on.z - me.z).toFixed(2)} from us at ${fmt(on)} while we wait out his spawn: moving off in ${(run.outCrowdWait / 1000).toFixed(1)}s unless they do`);
  }
  if (now - run.outCrowdSince < run.outCrowdWait) return false;
  run.outCrowdSince = 0;
  run.outCrowdMovedAt = now;
  run.outCrowdRest = rand(HOLE_REST_MS[0], HOLE_REST_MS[1]);
  run.holeSpots = (run.holeSpots || []).concat({ x: me.x, z: me.z }).slice(-4);
  const next = spreadSpot(run.outside, me, inHole ? run.holeSpots : []);
  if (!next.moved) {
    log("CROWD", `${on.name} on top of us and no free block within ${SPREAD_R}, staying`);
    return false;
  }
  log("CROWD", `moving off ${on.name} while waiting out his spawn: ${fmt(me)} -> ${fmt(next)}`);
  if (run.trip) run.trip.stop();
  const to = { x: next.x, y: me.y, z: next.z };
  if (Math.abs(next.y - me.y) < 0.6 && Math.hypot(to.x - me.x, to.z - me.z) <= stepOff.FAR && stepOff.lineOpen(me, to)) {
    run.outStep = stepOff.createStepper();
    run.outStep.start(to);
    Object.assign(run, { outside: next, trip: null });
  } else Object.assign(run, { outside: next, outsideThereAt: 0, trip: null });
  return true;
}

function waitSpot() {
  return outsideSpot && !outsideSpot.dropped ? outsideSpot : null;
}
// his dormant cube waited out down the hole (user 11-24), the far spot only without one: that's ~65 off, his cube unloads
// and 4 of 11 waits there on 11-24 ended blind. one found to be inside Khazad-dûm isn't used again
function dormantSpot() {
  return hole && !badHoles.has(holeKey(hole)) ? { ...hole, out: true, dormant: true, ref: hole } : waitSpot();
}

const NPC_NAME = /^[a-z0-9]{10}$/;
// players down the hole under his spawn (below his spawn block, close to its column)
function holePlayers() {
  if (!hole || !balSpawn) return [];
  return Array.from(entity.players(BOSS_SEARCH)).filter((pl) => !NPC_NAME.test(strip(pl.name)) && pl.y < balSpawn.y - 1 && pl.y > hole.y - 3 && Math.hypot(pl.x - hole.x, pl.z - hole.z) <= PIT_PLAYERS_R);
}

function pitEnded(why, forget) {
  const now = Date.now(), t = run.holeTrip || {};
  run.rest = null;
  const gaps = PIT_GAPS_MS[Math.min(pit.trips, PIT_GAPS_MS.length - 1)];
  // a way out that turned out to be inside Khazad-dûm: try the next one straight away
  const again = forget && run.outside.out;
  Object.assign(pit, { endAt: again ? 0 : now, gap: again ? 0 : rand(gaps[0], gaps[1]), minGap: again ? 0 : rand(PIT_MIN_GAP_MS[0], PIT_MIN_GAP_MS[1]), again });
  const down = run.outOfKhazadAt || run.outsideThereAt;
  log("PIT", `trip ${pit.trips} over: ${down ? `${((now - down) / 1000).toFixed(1)}s down` : "never got there"}, players ${t.from} -> ${holePlayers().length}, ${t.sign ? `first sign "${t.sign}" ${down ? ((t.signAt - down) / 1000).toFixed(1) : "?"}s in, hp ${t.hp}` : "no sign"}, trigger "${t.why}", ${cubeHistory()}, result "${why}", next idle trip after ${(pit.gap / 1000).toFixed(0)}s`);
}

// why to go down the hole now, or null. only asked with no cube of his in sight
function pitReason(tag) {
  const now = Date.now();
  const wayOut = (hole && !badHoles.has(holeKey(hole))) || waitSpot();
  if (!balSpawn || (run.roseAt && now - run.roseAt < PIT_GREW_MS)) return null;
  if (pit.again) return (pit.again = false), "the last way out was still Khazad-dûm";
  if (pit.endAt && now - pit.endAt < pit.minGap) return null;
  const secs = (t) => `${((now - t) / 1000).toFixed(1)}s`;
  const recent = spawnParticles.filter((q) => isSignature(q) && now - q.at <= PIT_AFTER_MS + 2000);
  if (!run.particleWait) run.particleWait = rand(PIT_PARTICLE_MS[0], PIT_PARTICLE_MS[1]);
  if (recent.length && now - recent[0].at >= run.particleWait) {
    const why = `particles at his spawn for ${secs(recent[0].at)} (${particleSummary(recent[0].at)}) and no cube`;
    run.particleWait = 0;
    return why;
  }
  const people = wayOut && hole ? holePlayers() : [];
  if (people.length < PIT_PLAYERS) run.peopleAt = 0;
  else if (!run.peopleAt) Object.assign(run, { peopleAt: now, peopleWait: rand(PIT_PLAYERS_MS[0], PIT_PLAYERS_MS[1]) });
  else if (now - run.peopleAt >= run.peopleWait) {
    run.peopleAt = 0;
    return `${people.length} player(s) in the hole under his spawn and no cube`;
  }
  const shake = chat.filter((c) => SHAKE_LINE.test(c.text) && !PLAYER_LINE.test(c.text)).pop();
  if (wayOut && shake && shake.at > pit.shakeAt && now - shake.at < DUD_LOOK_MS) {
    if (run.shakeFor !== shake.at) Object.assign(run, { shakeFor: shake.at, shakeWait: rand(PIT_SHAKE_MS[0], PIT_SHAKE_MS[1]) });
    if (now - shake.at >= run.shakeWait) {
      pit.shakeAt = shake.at;
      return `a shake ${secs(shake.at)} ago and no cube`;
    }
  }
  if (!pit.gap) pit.gap = rand(PIT_GAPS_MS[0][0], PIT_GAPS_MS[0][1]);
  const lastSeen = spawnParticles.reduce((m, q) => (isSignature(q) && q.at > m ? q.at : m), shake ? shake.at : 0);
  const quiet = Math.max(run.ledgeAt, lastSeen, signAt.cube || 0);
  if (wayOut && now - quiet > pit.gap) return `nothing of him for ${secs(quiet)} on the ledge (no cube${tag ? ", only his tag" : ", tag"}, shake or spawn particles)`;
  return null;
}

// the trip's own state, for a spot down the hole or out of Khazad-dûm
const freshTrip = () => ({ rest: null, holeFace: null, holeSpots: [], goodSpot: null, goodY: undefined, triedBack: false, holeStay: false, bob: null, bobOff: false, bobCrossed: 0, outCrowdSince: 0, outOfKhazadAt: 0 });

function goOutside(cube, picked) {
  hold(false);
  releaseControls();
  run.holeTrip = null;
  Object.assign(run, freshTrip());
  const spot = spreadSpot(picked);
  Object.assign(run, { aim: null, lookAt: 0, ledgeAt: 0, outside: spot, outsideAt: Date.now(), outsideSeenAt: Date.now(), outsideThereAt: 0 });
  log("OUTSIDE", `Bal dormant (hp ${cube.health}): waiting out his spawn ${spot.hole ? "in the hole under his spawn" : "outside Khazad-dûm"} at ${fmt(spot)}${spot.moved ? ` (spread from ${fmt(picked)})` : ""}, ${spot.d.toFixed(0)} from his spawn`);
  enter("outside");
}

// out of Khazad-dûm: down the hole under his spawn (it reaches below the cage), else the nearest spot seen outside it;
// his spawn block only when neither is known
function goPit(why) {
  hold(false);
  releaseControls();
  const out = hole && !badHoles.has(holeKey(hole)) ? hole : waitSpot();
  const spot = out
    ? { ...out, pit: true, out: true, ref: out }
    : { x: balSpawn.x, y: balSpawn.y, z: balSpawn.z, landing: { x: Math.floor(balSpawn.x), y: Math.floor(balSpawn.y) - 1, z: Math.floor(balSpawn.z) }, pit: true, d: 0, noSpread: true };
  const spread = spot.noSpread ? spot : spreadSpot(spot);
  pit.trips++;
  Object.assign(run, { aim: null, lookAt: 0, ...freshTrip(), ledgeAt: 0, outside: spread, outsideAt: Date.now(), outsideSeenAt: Date.now(), outsideThereAt: 0 });
  run.holeTrip = { why, from: holePlayers().length, stay: rand(PIT_STAY_MS[0], PIT_STAY_MS[1]), sign: null, signAt: 0, hp: null, leaveAt: 0, unsureAt: 0 };
  const where = !out ? "no way out of Khazad-dûm known, standing on his spawn" : out.hole ? "going down the hole under his spawn, out of Khazad-dûm" : "leaving Khazad-dûm";
  log("OUTSIDE", `${why}: a dud spawn, ${where} at ${fmt(spread)}${spread.moved ? ` (spread from ${fmt(spot)})` : ""}, ${spread.d.toFixed(0)} from his spawn (trip ${pit.trips})`);
  enter("outside");
}

// his dormant cube gone while we wait down the hole: no need to leave, the wait for a sign goes on from here
function dormantGone() {
  pit.trips++;
  Object.assign(run, { outside: { ...run.outside, pit: true, dormant: false } });
  if (run.goodSpot) run.goodSpot = { ...run.goodSpot, pit: true, dormant: false };
  run.holeTrip = { why: "his dormant cube went", from: holePlayers().length, stay: Date.now() - run.outOfKhazadAt + rand(PIT_STAY_MS[0], PIT_STAY_MS[1]), sign: null, signAt: 0, hp: null, leaveAt: 0, unsureAt: 0 };
  log("OUTSIDE", `his dormant cube is gone (${((Date.now() - run.outsideSeenAt) / 1000).toFixed(1)}s): staying down the hole for a sign of him (trip ${pit.trips})`);
}

function backIn(why, forget) {
  if (run.trip) run.trip.stop();
  run.trip = null;
  if (forget && run.outside.hole) badHoles.add(holeKey(run.outside.ref || run.outside));
  else if (forget) (run.outside.ref || run.outside).dropped = true;
  bobStop();
  if (run.outStep) run.outStep.stop();
  run.outStep = null;
  if (run.bobCrossed) log("BOB", `${run.bobCrossed} crossing(s) this trip`);
  if (run.outside.pit) pitEnded(why, forget);
  log("OUTSIDE", `back to the ledge after ${((Date.now() - run.outsideAt) / 1000).toFixed(1)}s: ${why}${forget ? ", spot dropped" : ""}`);
  toTravel("wait");
}

// not spawned as we come in (user 11-26): his dormant cube, or nothing of him this near his spawn, sends the run on
// down the hole instead of onto the ledge. spawned (hp 1 is his first growth step), the ledge as before
const ARRIVE_LOOK_R = 40;
const ARRIVE_ABSENT_MS = 1000;
const ARRIVE_LEDGE_MS = 4000;
function arriveHole(tag, cube) {
  if (run.resumeStep || run.arriveDecided || run.outsideGaveUp || !balSpawn) return false;
  const p = player.pos();
  if (Math.hypot(p.x - balSpawn.x, p.y - balSpawn.y, p.z - balSpawn.z) > ARRIVE_LOOK_R) return false;
  const leave = () => {
    if (run.trip) run.trip.stop();
    run.trip = null;
    run.byStandAt = 0;
    player.resetWASD();
  };
  if (cube) {
    if (!trusted(cube, tag)) return false;
    const dormant = hpIsSize(cube) && cube.health < DORMANT_HP;
    if (!dormant) return (run.arriveDecided = true), false;
    // the hole is worked out once its blocks load: asked again next look until then
    const spot = dormantSpot();
    if (!spot) return false;
    run.arriveDecided = true;
    leave();
    log("ARRIVE", `Bal not spawned (dormant, hp ${cube.health}) as we come in: on down the hole, not onto the ledge`);
    goOutside(cube, spot);
    return true;
  }
  // his tag, or his cube seen lately, is him out of sight, not him missing
  if (tag || (signAt.cube && Date.now() - signAt.cube < PIT_GREW_MS)) {
    run.absentSince = 0;
    return false;
  }
  if (!run.absentSince) run.absentSince = Date.now();
  if (Date.now() - run.absentSince < ARRIVE_ABSENT_MS) return false;
  if (!((hole && !badHoles.has(holeKey(hole))) || waitSpot())) return false;
  run.arriveDecided = true;
  leave();
  goPit(`nothing of him ${Math.hypot(p.x - balSpawn.x, p.z - balSpawn.z).toFixed(0)} from his spawn as we come in (not spawned)`);
  return true;
}

function defendTarget() {
  let best = null;
  for (const e of entity.mobs(DEFEND_RADIUS)) {
    if (e.player || e.id === run.cubeId || DEFEND_SKIP.test(e.type || "") || !(e.health > 0) || !entity.canSee(e.id)) continue;
    if (!best || e.dist < best.dist) best = e;
  }
  return best;
}

function standDown(why) {
  hold(false);
  rotation.generalStopRotation();
  run.defending = null;
  log("DEFEND", `standing down: ${why}`);
}

// true while shooting back, so the outside wait's own looking stays out of it
function defendOutside() {
  const hp = player.health();
  // our own fall back down the hole, no mob did it
  const b = run.bob;
  if (b && (b.phase === "air" || (b.phase === "land" && b.how !== "jump" && Date.now() - b.landAt < BOB_FALL_HURT_MS))) run.lastHp = hp;
  if (run.lastHp !== undefined && hp < run.lastHp - 0.01) {
    run.hurtAt = Date.now();
    const t = defendTarget();
    log("HURT", `health ${run.lastHp.toFixed(1)} -> ${hp.toFixed(1)} at ${fmt(player.pos())}; ${t ? `nearest mob ${t.type} "${strip(t.name)}" ${t.dist.toFixed(1)} off` : `no mob in sight within ${DEFEND_RADIUS}`}`);
  }
  run.lastHp = hp;
  const t = run.hurtAt && Date.now() - run.hurtAt < DEFEND_HURT_MS ? defendTarget() : null;
  if (!t) {
    if (run.defending) standDown(run.hurtAt && Date.now() - run.hurtAt < DEFEND_HURT_MS ? "no mob in sight" : "no hits for a while");
    return false;
  }
  if (run.bowSlot === undefined && findBowSlot() < 0) {
    if (!run.noBowSaid) log("DEFEND", "hit, but no bow in the hotbar to shoot back with");
    run.noBowSaid = true;
    return false;
  }
  if (run.defending !== t.id) {
    run.defending = t.id;
    run.defendAt = Date.now();
    log("DEFEND", `shooting ${t.type} "${strip(t.name)}" ${t.dist.toFixed(1)} off (health ${hp.toFixed(1)})`);
  }
  if (!holdBow()) return true;
  aimAt(entity.visiblePointOn(t.id) || { x: t.x, y: t.y + 0.9, z: t.z });
  hold(rotation.generalIsDone() || Date.now() - run.defendAt > 400);
  return true;
}

// out of Khazad-dûm down the hole, the dud only clears by going back in and out (user 11-24): a jump up over the line
// and down again, over and over; where a jump is too short, instant transmission straight up and the fall back down
const BOB_FIRST_MS = [800, 1800];
// after a crossing, and after a jump the sidebar never showed
const BOB_REST_MS = [1000, 2200];
const BOB_RETRY_MS = [300, 700];
const BOB_JUMP_TRIES = 3;
// 13:05: up and back twice, the sidebar never said so, his cube came anyway
const BOB_IT_TRIES = 6;
const BOB_STRAYS = 2;
// the sidebar can be a second behind
const BOB_SEE_MS = 1200;
const BOB_OUT_MS = 4000;
const BOB_AIM_MS = 900;
const BOB_CAST_MS = 900;
const BOB_AIR_MS = 4000;
const BOB_UP = 3;
const BOB_PITCH = -89;
// a 12 block fall takes ~4 of 40 (11-24: 13 took 5)
const BOB_HP = 25;
// its damage can come a few ticks after the landing
const BOB_FALL_HURT_MS = 600;
// blocks a jump never got over the line from this lobby (13:05: a 2 high ceiling over one, y 48 jumps fine beside it)
const bobDeep = new Set();

function bobStop() {
  if (!run || !run.bob) return;
  run.bobCrossed = run.bob.crossed;
  player.setKey("jump", false);
  if (run.bob.phase === "aim" || run.bob.phase === "cast" || run.bob.phase === "air") rotation.generalStopRotation();
  run.bob = null;
}

function bobRest(range, seen) {
  player.setKey("jump", false);
  Object.assign(run.bob, { phase: "rest", at: Date.now(), next: Date.now() + rand(range[0], range[1]), seen: seen || 0 });
}

// true while it has the controls (off the ground, aiming up, or the sidebar still catching up)
function bobTick() {
  if (!run.outside.hole || !(run.outside.pit || run.outside.dormant) || !run.outOfKhazadAt || (run.holeTrip && run.holeTrip.sign) || run.bobOff) {
    bobStop();
    return false;
  }
  const now = Date.now(), p = player.pos(), ground = player.onGround(), khazad = inKhazad();
  const b = run.bob || (run.bob = { phase: "rest", at: now, next: now + rand(BOB_FIRST_MS[0], BOB_FIRST_MS[1]), jumps: 0, its: 0, crossed: run.bobCrossed || 0, strays: 0 });
  const off = (why) => {
    log("BOB", `${why}: staying put this trip (${b.crossed} crossing(s))`);
    bobStop();
    run.bobOff = true;
    return false;
  };
  if (b.phase !== "rest" && khazad && !b.seen) b.seen = now;
  if (b.phase === "rest") {
    if (now < b.next || !ground || khazad || player.inLava()) return false;
    const floor = Math.round(p.y);
    const spot = `${Math.floor(p.x)},${floor},${Math.floor(p.z)}`;
    const it = bobDeep.has(spot);
    if (it && player.health() < BOB_HP) return false;
    Object.assign(b, { from: p, floor, spot, at: now, seen: 0, up: false });
    if (it) {
      const slot = player.etherwarpSlot();
      if (slot < 0) return off("a jump doesn't reach Khazad-dûm from here and there's no teleport item in the hotbar");
      if (!holeColumn({ x: Math.floor(p.x), y: floor - 1, z: Math.floor(p.z) })) return off(`a jump doesn't reach Khazad-dûm from here and it isn't open above ${fmt(p)}`);
      b.phase = "aim";
      player.setHeldItemSlot(slot);
      rotation.generalRotateToYawPitch(player.yaw() + rand(-2, 2), BOB_PITCH - rand(0, 0.8));
      return true;
    }
    b.phase = "jump";
    player.setKey("jump", true);
    return true;
  }
  if (now - b.at > BOB_AIR_MS + BOB_OUT_MS) return off("never settled back down");
  if (b.phase === "jump") {
    if (p.y > b.from.y + 0.3) b.up = true;
    if (b.up) player.setKey("jump", false);
    if (b.up && ground) return bobLand(b, p, khazad, "jump");
    if (!b.up && now - b.at > BOB_SEE_MS) {
      b.jumps = BOB_JUMP_TRIES;
      return bobLand(b, p, khazad, "jump");
    }
    return true;
  }
  if (b.phase === "aim") {
    const slot = player.etherwarpSlot();
    if (slot < 0) return off("the teleport item left the hotbar");
    if (player.heldItemSlot() !== slot) player.setHeldItemSlot(slot);
    const steady = player.heldItemSlot() === slot && player.pitch() <= BOB_PITCH + 2 && rotation.generalIsDone();
    if (steady) {
      player.setKey("sneak", false);
      if (player.rightClick()) Object.assign(b, { phase: "cast", castAt: now });
    } else if (now - b.at > BOB_AIM_MS * 2) {
      b.its++;
      if (b.its >= BOB_IT_TRIES) return off("couldn't look straight up");
      bobRest(BOB_RETRY_MS);
    }
    return true;
  }
  if (b.phase === "cast") {
    if (p.y > b.from.y + BOB_UP) {
      b.phase = "air";
      b.up = true;
    } else if (now - b.castAt > BOB_CAST_MS) return bobLand(b, p, khazad, "instant transmission");
    return true;
  }
  if (b.phase === "air") {
    if (ground) return bobLand(b, p, khazad, "instant transmission");
    return true;
  }
  // landed: the sidebar still has to show it
  if (b.phase === "land") {
    if (!b.seen && now - b.landAt < BOB_SEE_MS) return true;
    if (b.seen && khazad) {
      if (now - b.landAt < BOB_OUT_MS) return true;
      bobRest(BOB_REST_MS);
      return false;
    }
    if (b.seen) {
      b.crossed++;
      b.jumps = b.how === "jump" ? 0 : b.jumps;
      b.its = 0;
      log("BOB", `${b.how} #${b.crossed}: Khazad-dûm ${((b.seen - b.at) / 1000).toFixed(1)}s in, out again ${((now - b.landAt) / 1000).toFixed(1)}s after landing at ${fmt(p)}`);
      bobRest(BOB_REST_MS);
      return false;
    }
    if (b.how === "jump") {
      b.jumps++;
      if (b.jumps >= BOB_JUMP_TRIES) {
        bobDeep.add(b.spot);
        log("BOB", `${b.up ? `${BOB_JUMP_TRIES} jumps from y ${b.floor} and the sidebar never said Khazad-dûm` : `can't jump at ${fmt(p)}`}: instant transmission up from here`);
      }
    } else {
      log("BOB", `up by ${b.how} and back at ${fmt(p)}, the sidebar never said Khazad-dûm`);
      if (++b.its >= BOB_IT_TRIES) return off(b.up ? "up there the sidebar never said Khazad-dûm either" : "instant transmission up didn't go anywhere");
    }
    bobRest(BOB_RETRY_MS);
    return false;
  }
  return false;
}

function bobLand(b, p, khazad, how) {
  player.setKey("jump", false);
  Object.assign(b, { phase: "land", landAt: Date.now(), how });
  const stray = Math.hypot(p.x - b.from.x, p.z - b.from.z) > 1.5 || p.y > b.from.y + 1.5 || p.y < b.from.y - 1.5;
  if (!stray) return true;
  if (khazad && b.up) b.crossed++;
  log("BOB", `${how} came down at ${fmt(p)}, not ${fmt(b.from)}: back to the hole`);
  if (++b.strays >= BOB_STRAYS) {
    run.bobOff = true;
    log("BOB", "missed the hole twice: staying put this trip");
  }
  const back = run.goodSpot || run.outside;
  bobRest(BOB_REST_MS);
  Object.assign(run, { outside: back, outsideThereAt: 0, trip: null });
  return true;
}

// the sign to leave the hole on, a beat after it's seen; a flat-hp cube gets a moment to show what he is first
function pitSign(sign, tag, cube) {
  const t = run.holeTrip, now = Date.now();
  if (sign && !t.sign) {
    const unsure = cube && !hpIsSize(cube);
    if (unsure && !t.unsureAt) {
      t.unsureAt = now;
      t.at200 = { x: cube.x, z: cube.z, hp: cube.health };
    }
    const proof = !unsure ? "his cube's size" : tag ? "his tag" : tauntSince(run.outsideAt) ? "a taunt" : cube.health !== t.at200.hp ? "his hp changing" : Math.hypot(cube.x - t.at200.x, cube.z - t.at200.z) > SPAWN_RADIUS ? "him moving" : null;
    if (proof || now - t.unsureAt >= PIT_UNSURE_MS) {
      Object.assign(t, { sign, signAt: t.unsureAt || now, hp: cube ? cube.health : null, leaveAt: now + rand(PIT_LEAVE_MS[0], PIT_LEAVE_MS[1]) });
      if (unsure) log("PIT", `flat hp ${cube.health}: ${proof ? `sure by ${proof}` : `nothing more in ${PIT_UNSURE_MS / 1000}s, going up anyway`}`);
    }
  }
  return t.sign && now >= t.leaveAt ? t.sign : null;
}

function spawnSign(cube) {
  if (cube && run.roseAt >= run.outsideAt) return `he's growing (hp ${cube.health})`;
  // down in the pit only to bring him up: any cube of his is the sign, dormant or not
  if (cube && run.outside && run.outside.pit) return `his cube is here (hp ${cube.health})`;
  if (chat.some((c) => c.at >= run.outsideAt && SHAKE_LINE.test(c.text) && !PLAYER_LINE.test(c.text))) return "the ground shook";
  if (tauntSince(run.outsideAt)) return "he's taunting";
  return null;
}

// the cage anchor is the middle of the box's bottom layer
const cageBox = () => crystal.boxAt({ x: cage.x - 5, y: cage.y, z: cage.z - 5 }, "barriers");

// how far past an edge's row a point is, outward
const edgeOut = (e, p) => (p.x - cage.x) * e.nx + (p.z - cage.z) * e.nz;
const edgeToward = (p) => EDGES.reduce((best, e) => (edgeOut(e, p) > edgeOut(best, p) ? e : best));

