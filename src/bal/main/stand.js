// the stand block on an edge, `off` along it, and the claim block in from there
function edgeSpot(edge, off) {
  const landing = {
    x: cage.x + edge.nx * STAND_EDGE + (edge.nx ? 0 : off),
    y: cage.y + STAND_DY - 1,
    z: cage.z + edge.nz * STAND_EDGE + (edge.nz ? 0 : off),
  };
  const along = Math.max(-CLAIM_IN, Math.min(CLAIM_IN, -off));
  const claim = {
    x: landing.x - edge.nx * CLAIM_BACK + (edge.nx ? 0 : along),
    y: landing.y,
    z: landing.z - edge.nz * CLAIM_BACK + (edge.nz ? 0 : along),
  };
  // off the block's exact middle, inward only (the rim's outer half drops into the lava): two scripts picking the
  // same block still don't stand on the same point
  const along2 = rand(-STAND_JITTER, STAND_JITTER), inward = rand(0, STAND_JITTER);
  const stand = {
    x: landing.x + 0.5 - edge.nx * inward + (edge.nx ? 0 : along2),
    y: landing.y + 1,
    z: landing.z + 0.5 - edge.nz * inward + (edge.nz ? 0 : along2),
  };
  return { edge, off, landing, claim, stand };
}

// another player on the roof: 11-17 a dtSanta (script user too) stood on our exact spot and set off the player
// notifier. stands next to anyone count as taken, and on the ledge we step off them after a random wait
const STAND_JITTER = 0.25;
const CROWD_TAKEN = 1.3;
const CROWD_DY = 2.5;
const CROWD_TOO_CLOSE = 1;
const CROWD_WAIT_MS = [600, 2400];
const CROWD_COOLDOWN_MS = 6000;
const CROWD_STEP = [2, 4];
const CROWD_STEPS = ["settle", "wait", "grow", "fight"];

const roofPlayers = () => Array.from(entity.players(FIGHT_PLAYERS_RADIUS)).filter((pl) => Math.abs(pl.y - (cage.y + STAND_DY)) < CROWD_DY);
const takenBy = (spot, others) => others.find((pl) => Math.hypot(pl.x - spot.stand.x, pl.z - spot.stand.z) < CROWD_TAKEN) || null;

// `prefer` if nobody's on it, else the nearest free block along the edge (left as is when the whole edge is taken)
function freeSpot(edge, prefer, others = roofPlayers()) {
  const want = edgeSpot(edge, prefer);
  if (!takenBy(want, others)) return want;
  const offs = [];
  for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) if (o !== prefer) offs.push(o);
  offs.sort((a, b) => Math.abs(a - prefer) - Math.abs(b - prefer) || Math.random() - 0.5);
  for (const o of offs) {
    const spot = edgeSpot(edge, o);
    if (!takenBy(spot, others)) return spot;
  }
  return want;
}

// a player on top of us: wait a random beat (they may be moving off too), then walk 2-4 blocks along the edge away
// from them, onto a block nobody's on
function crowdCheck() {
  if (!CROWD_STEPS.includes(run.step) || run.stepTicks % 5 !== 0 || run.drop) return false;
  const now = Date.now(), me = player.pos();
  const others = roofPlayers();
  const on = others.find((pl) => Math.hypot(pl.x - me.x, pl.z - me.z) < CROWD_TOO_CLOSE);
  if (!on) {
    if (run.crowdSince) log("CROWD", "nobody on top of us any more, staying");
    run.crowdSince = 0;
    return false;
  }
  if (now - (run.crowdMovedAt || 0) < CROWD_COOLDOWN_MS) return false;
  if (!run.crowdSince) {
    run.crowdSince = now;
    run.crowdWait = rand(CROWD_WAIT_MS[0], CROWD_WAIT_MS[1]);
    log("CROWD", `${on.name} is ${Math.hypot(on.x - me.x, on.z - me.z).toFixed(2)} from us at ${fmt(on)}: moving off in ${(run.crowdWait / 1000).toFixed(1)}s unless they do`);
  }
  if (now - run.crowdSince < run.crowdWait) return false;
  const along = (p) => (run.edge.nx ? p.z : p.x);
  const side = Math.sign(along(me) - along(on)) || (Math.random() < 0.5 ? -1 : 1);
  const step = Math.floor(rand(CROWD_STEP[0], CROWD_STEP[1] + 1));
  const offs = [];
  for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) if (Math.abs(o - run.off) >= CROWD_STEP[0]) offs.push(o);
  // their side last, then closest to the step we drew
  offs.sort((a, b) => (Math.sign(a - run.off) === side ? 0 : 1) - (Math.sign(b - run.off) === side ? 0 : 1) || Math.abs(Math.abs(a - run.off) - step) - Math.abs(Math.abs(b - run.off) - step));
  const spot = offs.map((o) => edgeSpot(run.edge, o)).find((s) => !takenBy(s, others) && standable(s.landing));
  run.crowdSince = 0;
  run.crowdMovedAt = now;
  if (!spot) {
    log("CROWD", `${on.name} on top of us and no free block on the ${run.edge.name} edge, staying`);
    return false;
  }
  const from = fmt(run.stand);
  const kept = sideTo(spot, run.step === "settle" ? run.settleNext || afterLedge() : run.step === "fight" ? "fight" : "wait");
  log("CROWD", `moving off ${on.name}: ${from} -> ${fmt(run.stand)} (off ${run.off}) on the ${run.edge.name} edge${kept ? ", look unchanged" : ""}`);
  return true;
}

// the rest of the stand's edge, nearest first: any of it lands us on the ledge, and terrain can hide most of it
function ledgeRow() {
  const offs = [];
  for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) if (o !== run.off) offs.push(o);
  offs.sort((a, b) => Math.abs(a - run.off) - Math.abs(b - run.off));
  return offs.map((o) => edgeSpot(run.edge, o).landing);
}

// arrival counts 1.2 out, but the stand is half a block in from the roof's edge: 11-05 11:04 and 11:09 the kept
// route ended at z +0.6, the walk's drift carried us off and into the lava under it. sneak onto the middle first
const SETTLE_DIST = 0.25;
const SETTLE_STILL = 0.03;
const SETTLE_MS = 2000;
const BY_STAND = 2.5;
const BY_STAND_MS = 1000;
function settleThen(next) {
  run.settleNext = next;
  enter("settle");
}

// fallen into the pit beside the cage (lava, no floor the planners know): cast straight at a roof block we can see
const CLIMB_BELOW = 4;
const CLIMB_FLAT = 24;
const CLIMB_CAST_MS = 1500;
const CLIMB_TRIES = 5;
function inPit() {
  const p = player.pos();
  return p.y < run.stand.y - CLIMB_BELOW && Math.hypot(p.x - run.stand.x, p.z - run.stand.z) < CLIMB_FLAT;
}

// the roof's rim, every edge, our own edge nearest the stand first; only blocks with room on top and an aim from here
function climbTargets() {
  const out = [], seen = new Set();
  for (const e of [run.edge].concat(EDGES.filter((x) => x !== run.edge))) {
    for (let o = -STAND_HALF_WIDTH; o <= STAND_HALF_WIDTH; o++) {
      const b = edgeSpot(e, o).landing, k = `${b.x},${b.z}`;
      if (seen.has(k)) continue;
      seen.add(k);
      if (!standable(b)) continue;
      out.push({ ...b, own: e === run.edge, d: Math.hypot(b.x + 0.5 - run.stand.x, b.z + 0.5 - run.stand.z) });
    }
  }
  out.sort((a, b) => (b.own ? 1 : 0) - (a.own ? 1 : 0) || a.d - b.d);
  return out.filter((b) => {
    try {
      return !!etherwarp.aimPoint(b.x, b.y, b.z);
    } catch (e) {
      return false;
    }
  });
}

const randomOff = () => Math.floor(rand(-STAND_HALF_WIDTH, STAND_HALF_WIDTH + 1));

// mid-fight, the edge he's moved off to once he's been clearly past it for a moment
function shiftCheck(cube) {
  const best = edgeToward(cube);
  const now = Date.now();
  if (run.side || best === run.edge || run.drop || edgeOut(best, cube) - edgeOut(run.edge, cube) < SHIFT_MARGIN || now - (run.shiftedAt || 0) < SHIFT_COOLDOWN_MS) {
    run.shiftSince = 0;
    return false;
  }
  if (!run.shiftSince) run.shiftSince = now;
  if (now - run.shiftSince < SHIFT_HOLD_MS) return false;
  const from = run.edge.name;
  Object.assign(run, { shiftedAt: now, shiftSince: 0 });
  // across the roof on the keys, aim and fire stay on him (user 11-24)
  const kept = sideTo(freeSpot(best, randomOff()), "fight");
  log("SHIFT", `Bal at ${fmt(cube)} is off the ${best.name} edge, moving there from ${from}: stand ${fmt(run.stand)}, claim ${run.claim.x} ${run.claim.y} ${run.claim.z}${kept ? ", on the keys, still aiming at him" : ""}`);
  // else back into the fight, not the wait: a death during the walk still reads as a drop from his fight hp
  return !kept;
}

function diedAfterRestart(cube, dying) {
  const c = run.carried;
  if (!c || Date.now() - c.at > SHOT_CARRY_MS) return false;
  const shrunk = c.fightHp && hpIsSize(cube) && isSizeSquare(cube.health) && sizeOf(cube.health) <= sizeOf(c.fightHp) - 2;
  if (!dying && !shrunk) return false;
  log("BOSS", `dead right after the restart (${dying ? "snapped onto his spawn" : `hp ${c.fightHp} -> ${cube.health}`}): claiming with ${run.shots} hold(s) from the run before`);
  fullSize = sizeOf(c.fightHp) || fullSize;
  run.fightHp = c.fightHp;
  return true;
}

function toClaim() {
  rotation.generalStopRotation();
  hold(false);
  // he's dead: no more uses, or a late retry would switch it on during the claim
  if (run.cloak) run.cloak.wanted = false;
  enter("disengage");
}

// holds or lets go of right click; each new hold counts as a shot (the shortbow fires while it's down)
function hold(on) {
  if (!run) return;
  if (!!run.holding === on) {
    // opening a screen (the /call jax menu, 19:13:37) lets go of every key, so a hold from before it stopped firing
    if (on && !player.isGuiOpen() && !player.isKeyDown("use")) {
      player.setKey("use", true);
      log("SHOOT", "right click was let go while a menu was open, holding it again");
    }
    return;
  }
  player.setKey("use", on);
  run.holding = on;
  if (on) {
    run.shots++;
    if (!run.firstShotAt) run.firstShotAt = Date.now();
    lastShot = { at: Date.now(), shots: run.shots, fightHp: run.fightHp || 0 };
    if (run.shots % 10 === 1) log("SHOOT", `holding right click (#${run.shots})`);
  } else run.releasedAt = Date.now();
}

// true once right click has been up long enough for a swap or a click
function useReleased() {
  hold(false);
  return !run || Date.now() - (run.releasedAt || 0) >= USE_SETTLE_MS;
}

function releaseControls() {
  nav.stop();
  etherwarp.stop();
  rotation.generalStopRotation();
  rotation.pathFindStopRotation();
  player.resetWASD();
  player.setKey("sneak", false);
  player.setKey("use", false);
  if (run) Object.assign(run, { drifting: false, driftThere: 0 });
  if (run && run.holding) {
    run.holding = false;
    run.releasedAt = Date.now();
  }
}

// a failed step goes back to an earlier one instead of ending the run, within runstat.js's budget; stops the player
// or the game caused, and a missing bow, never retry
const RECOVER = {
  travel: { to: "travel", reset: () => ({}) },
  claim: { to: "claim", reset: () => ({ claimClicks: 0, firstClickAt: 0, clickedAt: 0, lookAt: 0, claimRounds: 0, deniedAt: 0 }) },
  fight: { to: "wait", reset: () => ({ cubeId: -1, hp: null, hpAt: Date.now(), fightHp: 0, gone: 0, aim: null }) },
};

function recover(reason) {
  const r = RECOVER[run.step];
  if (!r || run.noRetry || !stats.canRecover(reason)) return false;
  stats.recover(run.step, r.to, reason);
  say(`§e${reason}; retrying from ${r.to} (${stats.recoveries()}/${stats.max})`);
  if (run.trip) run.trip.stop();
  run.trip = null;
  releaseControls();
  Object.assign(run, r.reset());
  enter(r.to);
  return true;
}

function finish(ok, reason) {
  if (run && (run.yog || run.yogHolding)) yogStop("run ended");
  if (!run) return;
  if (!ok && recover(reason)) return;
  if (run.step === "fight") fightSummary(ok ? "run done" : `run ended: ${reason}`);
  if (run.ld) loadout.reset();
  if (run.ld && inventory.isOpen() && !(globalThis.__nucHelper && globalThis.__nucHelper())) inventory.close();
  cloakOff();
  instantRot.restore("Bal run ended");
  if (run.trip) run.trip.stop();
  bobStop();
  if (run.claimStep && run.claimStep.stepper) run.claimStep.stepper.stop();
  if (run.outStep) run.outStep.stop();
  if (run.holding) hold(false);
  releaseControls();
  player.setKey("sprint", false);
  say(ok ? `§a${reason}` : `§cstopped: ${reason}`);
  if (ok) lastShot = { at: 0, shots: 0, fightHp: 0 };
  stats.end(ok, reason);
  run = null;
  if (mod.enabled()) mod.toggle(false);
}

function findBal() {
  return Array.from(skyblock.chStructures()).find((s) => s.name === "Bal") || null;
}

// centre of the cage's barrier footprint at its lowest barrier layer, or why it wasn't accepted
function balCageAnchor(x, y, z) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity, count = 0;
  for (let bx = x - CAGE_REACH; bx <= x + CAGE_REACH; bx++)
    for (let bz = z - CAGE_REACH; bz <= z + CAGE_REACH; bz++)
      for (let by = y - CAGE_BELOW; by <= y + CAGE_ABOVE; by++) {
        if (world.blockAt(bx, by, bz) !== "minecraft:barrier") continue;
        count++;
        minX = Math.min(minX, bx); maxX = Math.max(maxX, bx);
        minY = Math.min(minY, by); maxY = Math.max(maxY, by);
        minZ = Math.min(minZ, bz); maxZ = Math.max(maxZ, bz);
      }
  const box = count ? `${count} barriers x ${minX}..${maxX} y ${minY}..${maxY} z ${minZ}..${maxZ}` : "no barriers";
  if (count < CAGE_MIN_BARRIERS || maxX - minX !== CAGE_SPAN || maxZ - minZ !== CAGE_SPAN) return { anchor: null, box };
  return { anchor: { x: (minX + maxX) / 2, y: minY, z: (minZ + maxZ) / 2 }, box };
}

function watchBal() {
  if (skyblock.location() !== "CRYSTAL_HOLLOWS") return;
  const b = findBal();
  if (!b) return;
  checkRestoredCage(b);
  const key = `${b.x} ${b.y} ${b.z}`;
  if (key !== lastBal) {
    lastBal = key;
    if (!firstBal) {
      firstBal = { x: b.x, y: b.y, z: b.z };
      log("WATCH", `first Bal sighting this lobby at ${key}`);
    } else {
      log("WATCH", `Bal detection moved to ${key} (first sighting ${firstBal.x} ${firstBal.y} ${firstBal.z})`);
    }
  }
  if (cage) return;
  const found = balCageAnchor(b.x, b.y, b.z);
  if (found.anchor) {
    setCage(found.anchor);
    const a = cage;
    log("CAGE", `anchor ${a.x} ${a.y} ${a.z} from detection ${key} (${found.box}), detection rel (${b.x - a.x}, ${b.y - a.y}, ${b.z - a.z})`);
    say(`cage anchor found at ${a.x} ${a.y} ${a.z}`);
  } else if (found.box !== lastCageMiss) {
    lastCageMiss = found.box;
    log("CAGE", `no cage around detection ${key}: ${found.box}`);
  }
}

function fightSample() {
  const f = run.fs || (run.fs = { ticks: 0, holding: 0, blocked: 0, veil: 0, swap: 0, players: 0, shots: run.shots || 0, at: Date.now() });
  f.ticks++;
  if (run.holding) f.holding++;
  if (run.lineBlocked) f.blocked++;
  if (run.cloak && run.cloak.active) f.veil++;
  if (run.cloak && run.cloak.seq) f.swap++;
  if (f.ticks % 20 === 1) f.players = Math.max(f.players, entity.players(FIGHT_PLAYERS_RADIUS).length);
}

function fightSummary(end) {
  const f = run.fs;
  run.fs = null;
  if (!f || !f.ticks) return;
  const pct = (n) => `${Math.round((100 * n) / f.ticks)}%`;
  log("FIGHTSUM", `${((Date.now() - f.at) / 1000).toFixed(1)}s: firing ${pct(f.holding)} (${(run.shots || 0) - f.shots} holds), line blocked ${pct(f.blocked)}, veil up ${pct(f.veil)}, cloak swap ${pct(f.swap)}, up to ${f.players} other player(s) within ${FIGHT_PLAYERS_RADIUS}; ${end}`);
}

