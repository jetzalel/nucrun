// automated jungle temple skip: orange waypoint -> armadillo clip through the red block's corner -> temple.
// numbers come from a successful manual run recorded 2026-10-13 (rel = offset from the red floor block)
//
// rod mechanics seen in that run: every rod cast fires the autopet rule and swaps mole <-> armadillo,
// reeling in does nothing, and a click with the armadillo under the crosshair rides it (INTERACT, no rod use)

// near the back of the block before red; the manual run stood at rel (0.307, 1.685), shifted right after
// the first automated run's ride clicks all missed the armadillo
const STAND_X = 0.42;
const STAND_Z = 1.685;
// no sneak nudge (it stuttered back and forth): wherever nav stops within this is the stand point. nav releases
// W at walking speed and momentum carries ~0.3 further; a re-path from there no-ops, and mounts worked from
// x 0.31-0.48 and z 1.46-1.82, so just take it
const STAND_TOLERANCE = 0.3;
const NAV_RETRIES = 0;
// release nav once the predicted stop lands on the stand point instead of overshooting it
const COAST_MIN_SPEED = 0.02;
const COAST_RELEASE_WINDOW = 0.3;
const NAV_ARRIVAL = 0.15;
const NAV_TIMEOUT_MS = 10000;
const WALK_STUCK_TICKS = 20;
// "nearly stopped" is enough to cast: waiting for dead still for 4 ticks cost ~0.3s at the end of the coast
const SETTLED_TICKS = 2;
const SETTLED_SPEED = 0.01;
// the armadillo pet spawns as an unnamed zombie (rideable hitbox) plus an armor stand; in the wall the crosshair
// sat on the armor stand and a manual click there still mounted, so any of the three counts
const RIDE_TARGET = /^(zombie|armor stand|\[lv\d+\] armadillo)$/i;
// clicks have to be rapid: the manual run went reel -> cast in 340ms and cast -> ride in 260ms
const RIDE_WAIT_MS = 260;
const MOUNT_CONFIRM_MS = 450;
const MAX_PITCH_NUDGE = 25;
const PITCH_NUDGE_WAIT_MS = 450;
const SWAP_GAP_MS = [150, 250];
const RIDE_RETRY_GAP_MS = [150, 230];
const MIN_HEALTH = 10;
const MAX_START_FROM_ORANGE = 5;
// past the walk everything happens within ~1.5 blocks of red (the fall ends ~5 west), so further means the
// player took over (a paused run kept holding W and jump 25 blocks away)
const MAX_DRIFT_FROM_RED = 4;
const DRIFT_FREE_STEPS = ["mole", "walk", "mole2", "finish", "land", "toCrystal", "claim"];
// look used for the first mount; the crosshair has to land on the armadillo for the ride click
const MOUNT_YAW = 170.6;
const MOUNT_PITCH = 55.8;
// the wedge ended at frac (0.139, 0.141) of the red block, same as the reference screenshot. the last few
// hundredths of z crawl at the server's ~3s resync pace, and the clip has worked with the in-wall z off by 0.4
const CORNER_FRAC = 0.16;
// TRIAL (2026-10-14, user's idea): no need to be wedged fully in the corner, just against the west wall (the one
// pushed through next) and past halfway along red. the wall-swap setback has always landed at (0.15, 0.15) no matter
// where you were. clips worked at 0.21; revert to 0.21 at the first "never slipped into the wall" on an intact temple
// end on west-wall contact once far enough along red: clips worked from z 0.31-0.705, but a wedge at 0.87 slipped
// south into the wall block beside the block before red. 0.6 keeps a margin under the last good one (user's call)
const CORNER_FRAC_Z = 0.6;
// steer at a point on the west wall just inside that cutoff (user: aim closer, keep the trigger): the run aimed at
// 0.5 ended at 0.479, so aiming right at the trigger shortens the path without ending past it
const CORNER_AIM_Z = 0.58;
// and not up the north end: the setback at the swap carried 7 of 8 wedges under 0.32 a block too far north (11-23 m101DT),
// 0 of 68 at 0.44-0.6. flush there, slide back south along the wall first; still there after a while it's taken as it is
const CORNER_MIN_Z = 0.4;
const CORNER_SOUTH_Z = 0.44;
const CORNER_SOUTH_YAW = 55;
const CORNER_SOUTH_MS = 1200;
// riding height on the red floor; a run on a broken temple "wedged" 2.8 blocks up mid-jump and carried on
const RIDE_ABOVE_FLOOR = 0.39;
const RIDE_Y_TOLERANCE = 0.2;
// the wedge itself only on the floor: both "slipped into the wrong wall block" (11-20 15:06, 15:09) wedged mid-jump
// at 1.453 / 1.484 over red; all 411 wedges at 1.390 got through the swap
const WEDGE_Y_TOLERANCE = 0.03;
// the skip's floor can sit up to this far over or under red's usual one (user 11-20: dug a block or two off red)
const FLOOR_SHIFT = 2;
// at the wall: yaw 89.9, pitch 54.8 in the recording; the user moved it lower after the wall mount kept missing
const WALL_YAW = 90;
const WALL_PITCH_MIN = 48;
const WALL_PITCH_MAX = 54;
// the armadillo sat still for ~30 ticks after the second mount, then stopped at frac 0.235 of the wall block.
// in the manual run the rod was reeled right after mounting and the push ran at pitch 54.8; the run that skipped
// both sat at frac 0.86 for 9s and never went west
const PUSH_STALL_TICKS = 20;
const PUSH_DONE_FRAC = 0.35;
const PUSH_PITCH = [54.3, 55.3];
// what got it through in the first full run: the user holding W and spamming space right after the wall mount
const PUSH_TIMEOUT_MS = 12000;
// every run's push ends pinned at rel x -0.861 (the next wall); waiting out the 1s stall check plus a 0.3-0.6s
// swap delay there was ~1.5s of standing still, so reaching it ends the push after a 2-tick confirm
// some pushes pin at -0.765 instead (the manual run did, and the swap worked from there); mid-push pauses
// have been seen down to -0.736 and at -0.757 one tick before moving on, so -0.76 separates them
const IN_WALL_DEEP = 3;
const IN_WALL_DY = 2.5;
// the ledge under the hole and the crystal floor, the crystal ~10.6 west and 9 down
const THROUGH_DOWN = -10;
const THROUGH_NEAR = 13;
const PUSH_END_REL_X = -0.76;
const PUSH_END_CONFIRM_TICKS = 2;
// the wall mount's armadillo can come out in red and carry us back east (11-20: 5 of 5 push fails, rel x 0.26-0.6,
// another player's armadillo at the corner each time; 407 good pushes never went past 0.11): wedge again from there
const PUSH_OUT_FRAC = 0.2;
const PUSH_OUT_TICKS = 2;
const REWEDGE_MAX = 2;
const FINAL_SWAP_DELAY_MS = [60, 150];
// out of the wall block for real: west of it or dropped into the temple
const TEMPLE_DROP = 2;
// a point by the crystal inside the temple, relative to the red block (a manual claim stood at (384.352, 76, 575.361)
// with red at (395, 85, 576)): where to look while falling in, and where to search for its barrier box if the
// structure scanner has none. temples face the same way in every lobby, so the offset carries over
const CRYSTAL_OFFSET = { x: -10.648, y: -9, z: -0.639 };
const CRYSTAL_ARRIVAL = 0.3;
const CRYSTAL_REPLANS = 2;
const CRYSTAL_CLICKS = 3;
// straight walk to the crystal; no progress for this long (or the timeout) hands over to polinex's pathfinder
const CRYSTAL_STALL_TICKS = 10;
const CRYSTAL_DIRECT_TIMEOUT_MS = 6000;
// the crystal's hitbox is a barrier block; clicking it before it's earned replies "You haven't earned this Crystal!"
const CRYSTAL_REFUSED = /haven'?t earned this crystal/i;
// confirmed reply on a successful claim: "✦ CRYSTAL FOUND (1/5)"
const CRYSTAL_CLAIMED = /crystal found/i;
const CRYSTAL_ALREADY = /already (obtained|placed) this crystal/i;
const FALLING_BELOW_FLOOR = 0.5;
const CORNER_STALL_TICKS = 6;
const CORNER_TURN_STEP = 12;
const CORNER_MIN_YAW = 92;
// turning west too early hits the west wall far up (z 0.40), and the slide then has to lean back north,
// which looks like rotating backwards; stay diagonal until z is close
const CORNER_FAR_Z = CORNER_FRAC_Z + 0.1;
const CORNER_FAR_MIN_YAW = 125;
// sliding north along the west wall: yaw ~94 is nearly straight into the wall and crept 0.02 per server resync,
// so lean north by how far is left (0.44 left -> ~154), easing to 94 at the corner, at most 15 deg per update
const SLIDE_BASE_YAW = 94;
const SLIDE_YAW_PER_BLOCK = 200;
const SLIDE_MAX_LEAN = 60;
const SLIDE_MAX_STEP = 15;
const SLIDE_UPDATE_TICKS = 6;
// one-way west meant a slide that hit the wall at z 0.42 pushed at yaw ~100 and crept for 4.5s; while still far
// from the corner, allow a small slow lean back north (user ok'd: max +15 total, a few degrees per update)
const SLIDE_NORTH_LEAN_Z = CORNER_FRAC_Z;
const SLIDE_NORTH_LEAN_MAX = 15;
const SLIDE_NORTH_LEAN_STEP = 4;
const STALL_MOVE = 0.01;
// pressed flush into the west wall short of CORNER_FRAC: 11-18 21:11 sat at x 0.171 (z 0.148, past the cutoff) for
// 8s pushing west, never moving, and ran out the 25s. a stall this long at most this far out is flush. 0.25 since
// 11-20: 3 runs gave up stuck at 0.205-0.246 (crowded corner); flush wedges at 0.183 / 0.198 clipped fine
const CORNER_FLUSH_FRAC = 0.25;
const CORNER_FLUSH_TICKS = 20;
// flush on the wall at red's south end and not moving: 11-18 15:57, 20:05, 20:06 hit the wall at z 0.93-0.96, leaned
// north to the +15 cap and sat 23s. back off north-east for a few ticks, then steer at the corner again
const UNSTICK_TICKS = 30;
const UNSTICK_HOLD_TICKS = 6;
const UNSTICK_YAW = 215;
const UNSTICK_AFTER_YAW = 150;
const CORNER_NORTH_YAW = 168;
const UNSTICK_MAX = 2;
// stuck past every unstick: give up here, not at 25s
const CORNER_GIVE_UP_TICKS = 60;
const MAX_CLICKS_PER_STEP = 12;

const rand = (a, b) => a + Math.random() * (b - a);
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const frac = (n) => n - Math.floor(n);
// player.yaw() comes back unwound (-190 for 170), so every comparison goes through these
const normYaw = (a) => ((a % 360) + 360) % 360;
const yawDelta = (to, from) => ((to - from) % 360 + 540) % 360 - 180;

const createRunStats = require("./runstat");
// the module's own walks and planner warps, planned off the game thread (see walker.js)
const walker = require("./walker");
const crystal = require("./crystal");

// the crystal's own tab entry ("Amber: ✖ Not Found" / "✖ Not Placed" / "Placed"); the words decide, "Not Placed"
// has a ✖ too. true while it's still not found (or the tab list doesn't show it)
function crystalStillNeeded(name) {
  const lines = Array.from(skyblock.tablist() || []).map(String);
  const i = lines.findIndex((l) => new RegExp(`^\\s*${name}\\s*:`, "i").test(l));
  if (i < 0) return true;
  const text = /:\s*\S/.test(lines[i]) ? lines[i] : `${lines[i]} ${lines[i + 1] || ""}`;
  if (/not placed/i.test(text)) return false;
  if (/not found/i.test(text)) return true;
  if (/placed|found/i.test(text)) return false;
  return !/✔|✓/.test(text);
}

module.exports = function createSkip(tracer, onEnd) {
  // no retries from inside the wall (not safe); only a wall mount that put us back in red wedges again
  const stats = createRunStats({ tag: "[JTS]", title: "Jungle Skip" });
  let run = null;

  function say(msg) {
    script.chat(`§bJungle Skip: §f${msg}`);
    tracer.log("STEP", msg);
  }

  function petIs(name) {
    return new RegExp(name, "i").test(tracer.pet() || "");
  }

  function releaseAll() {
    player.setKey("forward", false);
    player.setKey("jump", false);
    player.setKey("sprint", false);
    player.setKey("sneak", false);
    player.setSneaking(false);
    player.resetWASD();
    walker.stop();
    rotation.generalStopRotation();
  }

  function finish(ok, reason) {
    if (!run) return;
    releaseAll();
    say(ok ? `§adone: ${reason}` : `§cstopped: ${reason}`);
    tracer.stop(reason);
    stats.end(ok, reason);
    run = null;
    onEnd();
  }

  function enter(step) {
    stats.step(step);
    run.step = step;
    run.stepAt = Date.now();
    run.stepTicks = 0;
    run.nextClick = 0;
    run.clicks = 0;
    run.stall = 0;
    run.lastPos = player.pos();
    run.stepStartPos = player.pos();
    say(`step ${step}`);
  }

  function elapsed() {
    return Date.now() - run.stepAt;
  }

  // red's floor top: the usual one first, then nearest up or down within FLOOR_SHIFT. one free block over red is
  // enough (the ride clips into the wall anyway), but the block before red has to be open there too: a skip set
  // high has air under it, and red alone found a floor down there (11-13: block at 88 over red, it fell to 83)
  function pickFloor(red, usual) {
    const solid = (x, y, z) => world.isSolid({ x, y, z });
    const open = (z, y) => solid(red.x, y - 1, z) && !solid(red.x, y, z);
    const standOpen = (y) => open(red.z + 1, y) && !solid(red.x, y + 1, red.z + 1);
    const order = [0];
    for (let d = 1; d <= FLOOR_SHIFT; d++) order.push(d, -d);
    for (const d of order) if (open(red.z, usual + d) && standOpen(usual + d)) return { y: usual + d, standOpen: true };
    for (let d = 0; d <= FLOOR_SHIFT; d++) if (open(red.z, usual + d)) return { y: usual + d, standOpen: false };
    return { y: usual, standOpen: false };
  }

  function relRed(p) {
    return `(${(p.x - run.red.x).toFixed(3)}, ${(p.y - run.red.y).toFixed(3)}, ${(p.z - run.red.z).toFixed(3)})`;
  }

  function look(yaw, pitch, why) {
    rotation.generalRotateToYawPitch(yaw, pitch);
    tracer.log("ROTATE", `${why} yaw=${yaw.toFixed(2)} pitch=${pitch.toFixed(2)}`);
  }

  function underCrosshair() {
    const e = entity.mouseOver();
    return e ? { id: e.id, name: util.stripColor(e.name || "") } : null;
  }

  function click(why, ride) {
    if (player.heldItemSlot() !== run.rodSlot) {
      player.setHeldItemSlot(run.rodSlot);
      tracer.log("ROD", `switched to rod slot ${run.rodSlot}`);
      run.nextClick = Date.now() + 100;
      return;
    }
    const aimed = underCrosshair();
    const legit = ride && run.useLegitClick;
    const before = { uses: tracer.uses(), interacts: tracer.interacts() };
    const ok = legit ? (player.legitRightClick(), true) : player.rightClick();
    if (!ok) return;
    run.clicks++;
    run.lastClickAt = Date.now();
    // the click's packets can go out on the next tick, so what it turned into is resolved then
    run.pendingClick = { why, ride, legit, aimed, ok, ...before };
  }

  function resolveClick() {
    const c = run.pendingClick;
    if (!c) return;
    run.pendingClick = null;
    const interacted = tracer.interacts() > c.interacts;
    const used = tracer.uses() > c.uses;
    const kind = interacted ? "interact" : used ? (tracer.rodOut() ? "cast" : "reel") : "nothing sent";
    run.lastClickCast = used && tracer.rodOut();
    tracer.log("CLICK", `${c.why} #${run.clicks} via ${c.via || (c.legit ? "legitRightClick" : "rightClick")} -> ${kind} ok=${c.ok} `
      + `crosshair=${c.aimed ? `${c.aimed.id}:"${c.aimed.name}"` : "none"} pet=${tracer.pet() || "?"} ride=${tracer.riding() ? 1 : 0}`);
    // a mount shows up ~0.25s after the INTERACT; don't retry inside that window or the extra click reels the rod
    if (interacted) run.nextClick = Math.max(run.nextClick, Date.now() + MOUNT_CONFIRM_MS);
    // the armadillo was under the crosshair but the click still used the rod: that click call skips entity interaction
    // (not when already riding: that was a click after a mount that hadn't registered yet)
    if (c.ride && !interacted && c.aimed && RIDE_TARGET.test(c.aimed.name) && !run.useLegitClick && !tracer.riding()) {
      run.useLegitClick = true;
      tracer.log("WARN", "rightClick() used the rod with the armadillo under the crosshair, switching ride clicks to legitRightClick()");
    }
  }

  // a cast swaps the pet ~70ms later; clicking again before the swap lands would reel instead of riding
  function waitingOnSwap() {
    return run.pendingClick || (run.lastClickCast && tracer.petChangedAt() < run.lastClickAt && Date.now() - run.lastClickAt < 700);
  }

  function clickReady() {
    return Date.now() >= run.nextClick && !waitingOnSwap();
  }

  // cast until the wanted pet is out; a cast with the rod already out reels first, so this can take two clicks
  function swapTo(petName, why) {
    if (petIs(petName) || !clickReady()) return;
    click(`${why} (want ${petName})`);
    run.nextClick = Date.now() + rand(SWAP_GAP_MS[0], SWAP_GAP_MS[1]);
  }

  function rideTarget() {
    return entity.near(3).filter((e) => !e.player && RIDE_TARGET.test(util.stripColor(e.name || "")))
      .sort((a, b) => (/zombie/i.test(a.name) ? 0 : 1) - (/zombie/i.test(b.name) ? 0 : 1) || a.dist - b.dist)[0] || null;
  }

  // reel/cast until the armadillo is out, then click it to ride; same loop for both mounts.
  // never turns to chase the pet: yaw stays put, and each fresh armadillo gets a new pitch inside `pitchRange`
  function mountLoop(why, yaw, pitchRange) {
    if (tracer.riding() || !clickReady()) return;
    if (run.clicks >= MAX_CLICKS_PER_STEP) return finish(false, `${why}: never mounted after ${run.clicks} clicks`);
    if (!petIs("armadillo")) {
      run.repitched = false;
      run.pitchNudged = false;
      return swapTo("armadillo", why);
    }
    if (pitchRange && !run.repitched && run.clicks > 2) {
      run.repitched = true;
      look(yaw + rand(-0.3, 0.3), rand(pitchRange[0], pitchRange[1]), `${why} retry pitch`);
    }
    const aimed = underCrosshair();
    if (!(aimed && RIDE_TARGET.test(aimed.name))) {
      // give the fresh pet a moment to land under the crosshair, then click where we look
      const sincePet = Date.now() - tracer.petChangedAt();
      if (sincePet < RIDE_WAIT_MS) return;
      // a blind click reels the rod and costs a whole reel/cast/click cycle (1.1s in one run), so first tilt the
      // pitch only (yaw untouched, the user doesn't want turning) toward the pet's hitbox and give it a bit longer
      if (!run.pitchNudged) {
        run.pitchNudged = true;
        const target = rideTarget();
        const point = target && (entity.visiblePointOn(target.id) || { x: target.x, y: target.y + 0.4, z: target.z });
        const wanted = point ? rotation.lookTo(point.x, point.y, point.z) : null;
        const dp = wanted ? wanted.pitch - player.pitch() : 0;
        if (wanted && Math.abs(dp) <= MAX_PITCH_NUDGE) {
          tracer.log("AIM", `crosshair on ${aimed ? `"${aimed.name}"` : "nothing"}, tilting pitch ${dp.toFixed(1)} deg toward ${target.id}:"${util.stripColor(target.name || "")}"@${target.dist.toFixed(2)}`);
          look(normYaw(player.yaw()), wanted.pitch, `${why} pitch nudge`);
          return;
        }
      }
      if (sincePet < RIDE_WAIT_MS + PITCH_NUDGE_WAIT_MS) return;
      // another entity in front of the pet (11-14 16:20: a player "azwp" on the skip spot took all 12 clicks): click
      // the pet itself through entity.interact instead of whatever is under the crosshair
      const target = aimed ? rideTarget() : null;
      if (target && player.heldItemSlot() === run.rodSlot) {
        tracer.log("AIM", `crosshair on "${aimed.name}", not the pet, after ${sincePet}ms: interacting with ${target.id}:"${util.stripColor(target.name || "")}" directly`);
        const before = { uses: tracer.uses(), interacts: tracer.interacts() };
        const ok = entity.interact(target.id);
        run.clicks++;
        run.lastClickAt = Date.now();
        run.pendingClick = { why: `${why} ride`, ride: true, legit: false, via: "entity.interact", aimed, ok, ...before };
        run.nextClick = Date.now() + rand(RIDE_RETRY_GAP_MS[0], RIDE_RETRY_GAP_MS[1]);
        return;
      }
      tracer.log("AIM", `crosshair on ${aimed ? `"${aimed.name}"` : "nothing"} after ${sincePet}ms, clicking anyway`);
    }
    click(`${why} ride`, true);
    run.nextClick = Date.now() + rand(RIDE_RETRY_GAP_MS[0], RIDE_RETRY_GAP_MS[1]);
  }

  // jump taps: 2-3 ticks down, 1-2 up
  function tapJump() {
    if (--run.jumpTimer > 0) return;
    run.jumpDown = !run.jumpDown;
    player.setKey("jump", run.jumpDown);
    run.jumpTimer = run.jumpDown ? 2 + Math.floor(Math.random() * 2) : 1 + Math.floor(Math.random() * 2);
  }

  function trackStall() {
    const p = player.pos();
    run.stall = flatDist(p, run.lastPos) < STALL_MOVE ? run.stall + 1 : 0;
    run.lastPos = p;
    return run.stall;
  }

  function cornerHeading() {
    return run.heading ?? normYaw(player.yaw());
  }

  function setHeading(yaw, why) {
    run.heading = Math.max(CORNER_MIN_YAW, normYaw(yaw));
    look(run.heading, rand(54, 57), why);
  }

  // corner turns only ever go west (lower yaw) and never past CORNER_MIN_YAW: below 90 is south, and once the
  // armadillo slid past the corner point, re-aiming at it swung a run round to yaw 2
  function headWest(yaw, why) {
    const from = cornerHeading();
    const next = Math.max(CORNER_MIN_YAW, Math.min(from, normYaw(yaw)));
    if (why.includes("stalled")) run.stalledOnce = true;
    if (run.heading !== undefined && from - next < 0.5) return;
    run.heading = next;
    look(next, rand(54, 57), why);
  }

  // a point along the mount look from the stand point's eye, so nav arrives already turning into it
  function mountLookPoint() {
    const yaw = run.mountYaw * Math.PI / 180, pitch = run.mountPitch * Math.PI / 180;
    const t = run.standPoint;
    return { x: t.x - Math.sin(yaw) * Math.cos(pitch) * 3, y: t.y + 1.62 - Math.sin(pitch) * 3, z: t.z + Math.cos(yaw) * Math.cos(pitch) * 3 };
  }

  // walk and aim blend: the mount turn starts the moment the keys release, while still coasting
  function startMountLook(why) {
    if (run.mountLookStarted) return;
    run.mountLookStarted = true;
    // rod in hand while coasting, so the first cast doesn't spend a tick + 100ms switching slots
    if (player.heldItemSlot() !== run.rodSlot) {
      player.setHeldItemSlot(run.rodSlot);
      tracer.log("ROD", `switched to rod slot ${run.rodSlot} while ${why}`);
    }
    run.mountLookStartedAt = run.stepTicks;
    look(run.mountYaw, run.mountPitch, `mount (${why})`);
  }

  // nav's path goes through block centres and once swung a block east in a straight corridor, losing sprint speed
  // on the swerve; skip every node that has a clear straight walk past it so open ground becomes one line
  function yawTo(t) {
    const p = player.pos();
    return normYaw(Math.atan2(-(t.x - p.x), t.z - p.z) * 180 / Math.PI);
  }

  // turns toward the planned barrier while coasting in, so the claim aim has little left to do
  function startCrystalLook(why) {
    if (run.crystalLookIssued) return;
    run.crystalLookIssued = true;
    run.crystalLookAt = Date.now();
    const near = run.box && !run.crystalSpot.jump ? crystal.aimFrom(run.box, world.eyePos(), { look: crystal.lookNow() }) : null;
    const a = near ? near.aim : run.crystalSpot.aim.aim;
    rotation.generalRotateToVec(a.x, a.y, a.z);
    tracer.log("ROTATE", `toward the crystal box (${why})`);
  }

  function startNav(why) {
    const target = run.standPoint;
    // always nav: its "curve" routes around a step ~1.2 blocks in front of the orange block. a direct straight walk
    // (world.canWalkBetween ignores height) caught that step, slid west along it and fell 8 blocks off the corridor
    let started = false;
    {
      // polinex's own walkTo, not the shared walker: it walks to the exact point (the walker's planned path ends on a
      // block centre ~1.2 short, 11-03; the mount missed every click from there in a new lobby)
      walker.release();
      started = nav.walkTo(target, { arrivalRange: NAV_ARRIVAL, endLook: mountLookPoint() });
      tracer.log("WALK", `nav.walkTo (${why}) ${JSON.stringify(target)} started=${started} dist=${flatDist(player.pos(), target).toFixed(3)}`);
    }
    run.walkMode = started ? "pathing" : "manual";
    run.walkModeAt = Date.now();
    if (!started) look(180 + rand(-1, 1), rand(38, 42), "manual walk");
  }

  // releases the walk on the tick whose predicted coasting stop lands closest to the target; true once released.
  function coastRelease(target) {
    const mx = player.motionX(), mz = player.motionZ(), speed = Math.hypot(mx, mz);
    const stepX = player.x() - player.prevX(), stepZ = player.z() - player.prevZ();
    if (speed <= COAST_MIN_SPEED) return false;
    const stop = player.predictStop();
    if (!stop) return false;
    const p = player.pos();
    const stopDist = flatDist(stop, target);
    const nextDist = flatDist({ x: stop.x + stepX, z: stop.z + stepZ }, target);
    // a sprint moves the prediction ~0.28/tick, so the window has to be wider than one step
    if (stopDist >= COAST_RELEASE_WINDOW || nextDist < stopDist) return false;
    run.predictedStop = stop;
    tracer.log("WALK", `releasing early at ${relRed(p)} speed=${speed.toFixed(3)} step=${Math.hypot(stepX, stepZ).toFixed(3)}, coasting to (${(stop.x - run.red.x).toFixed(3)}, ${(stop.z - run.red.z).toFixed(3)})`);
    walker.stop();
    player.resetWASD();
    player.setKey("sprint", false);
    startMountLook("coasting");
    run.walkMode = "settling";
    return true;
  }

  // still riding, back in red by the corner: the same state as after the first mount, so wedge and clip again
  function rewedge(p) {
    run.rewedges = (run.rewedges || 0) + 1;
    player.setKey("jump", false);
    tracer.log("PUSH", `the wall mount put us back in red at ${relRed(p)}, wedging again (${run.rewedges}/${REWEDGE_MAX})`);
    Object.assign(run, {
      heading: undefined, sliding: false, slideStartYaw: undefined, stalledOnce: false, still: 0, stillPos: null, stillX: 0, lastX: undefined, southAt: 0, southDone: false, souths: 0,
      unstick: 0, unsticks: 0, farFloorStalls: 0, moleAt: 0, preReeled: false, reelAfterMount: false, pushedOut: 0, atEnd: 0,
    });
    enter("corner");
    run.reelDuringCorner = tracer.rodOut();
    run.nextClick = Date.now() + rand(150, 250);
  }

  const STEPS = {
    // 1. mole out before walking
    mole() {
      if (petIs("mole")) return enter("walk");
      if (elapsed() > 15000 || run.clicks >= MAX_CLICKS_PER_STEP) return finish(false, `mole never equipped (pet=${tracer.pet() || "?"})`);
      swapTo("mole", "start");
    },

    // 2. polinex pathfinder to the back of the block before red; wherever it stops within STAND_TOLERANCE is fine
    walk() {
      const target = run.standPoint;
      const d = flatDist(player.pos(), target);
      if (run.stepTicks === 1) return startNav("start");

      if (run.walkMode === "pathing") {
        if (walker.failed()) {
          tracer.log("WARN", `nav failed at ${relRed(player.pos())}, falling back to the manual walk`);
          walker.stop();
          run.walkMode = "manual";
          run.walkModeAt = Date.now();
          look(180 + rand(-1, 1), rand(38, 42), "manual walk");
          return;
        }
        if (walker.awaitingPath()) return;
        if (coastRelease(target)) return;
        if (!walker.finished() && d > NAV_ARRIVAL) {
          if (Date.now() - run.walkModeAt > NAV_TIMEOUT_MS) finish(false, `nav never arrived (dist ${d.toFixed(2)}, at ${relRed(player.pos())})`);
          return;
        }
        tracer.log("WALK", `nav arrived at ${relRed(player.pos())} dist=${d.toFixed(3)}`);
        walker.stop();
        startMountLook("arrived");
        run.walkMode = "settling";
      }

      if (run.walkMode === "settling") {
        // no keys while momentum dies down; then take wherever it landed if it's close enough
        player.resetWASD();
        run.settled = Math.hypot(player.motionX(), player.motionZ()) < SETTLED_SPEED ? (run.settled || 0) + 1 : 0;
        if (run.settled < SETTLED_TICKS) return;
        run.settled = 0;
        if (d < STAND_TOLERANCE) {
          const pr = run.predictedStop;
          tracer.log("WALK", `in place ${relRed(player.pos())} dist=${d.toFixed(3)}`
            + (pr ? `, predicted (${(pr.x - run.red.x).toFixed(3)}, ${(pr.z - run.red.z).toFixed(3)}) off by ${flatDist(pr, player.pos()).toFixed(3)}` : ", no early release"));
          return enter("aim");
        }
        if ((run.navRetries || 0) < NAV_RETRIES) {
          run.navRetries = (run.navRetries || 0) + 1;
          return startNav(`retry, settled ${d.toFixed(3)} away`);
        }
        tracer.log("WARN", `settled ${d.toFixed(3)} from the stand point, going with it`);
        return enter("aim");
      }

      // direct walk (clear straight line) and the manual fallback (nav can't path): face the stand point and walk
      // straight at it. the old lane strafing overshot into the west wall over and over
      if (d < STAND_TOLERANCE) {
        player.resetWASD();
        startMountLook("arrived");
        run.walkMode = "settling";
        return;
      }
      const p = player.pos();
      const yaw = normYaw(Math.atan2(-(target.x - p.x), target.z - p.z) * 180 / Math.PI);
      if (run.stepTicks % 4 === 0 && Math.abs(yawDelta(yaw, normYaw(player.yaw()))) > 2) look(yaw, rand(30, 40), "manual walk");
      // don't move until roughly facing it, or the first steps go sideways toward a wall
      if (Math.abs(yawDelta(yaw, normYaw(player.yaw()))) > 20) {
        player.setKey("forward", false);
        return;
      }
      // never walk off an edge: the corridor has an 8-block drop on its west side
      const ahead = { x: p.x - Math.sin(normYaw(player.yaw()) * Math.PI / 180) * 0.6, y: p.y, z: p.z + Math.cos(normYaw(player.yaw()) * Math.PI / 180) * 0.6 };
      const floorY = Math.floor(p.y) - 1;
      if (!world.isSolid({ x: Math.floor(ahead.x), y: floorY, z: Math.floor(ahead.z) }) && !world.isSolid({ x: Math.floor(ahead.x), y: floorY - 1, z: Math.floor(ahead.z) })) {
        player.setKey("forward", false);
        return finish(false, `manual walk stopped at an edge at ${relRed(p)}`);
      }
      player.setKey("forward", true);
      if (coastRelease(target)) return;
      if (trackStall() === WALK_STUCK_TICKS) tracer.log("WARN", `walk stuck at ${relRed(p)} (manual)`);
      if (elapsed() > 15000) finish(false, `could not reach the stand point (dist ${d.toFixed(2)}, at ${relRed(p)}, manual)`);
    },

    // 3. turn to the recorded mount look
    aim() {
      if (run.stepTicks === 1) {
        player.resetWASD();
        startMountLook("standing");
      }
      // the engine can report done on the same tick it was handed a target, so give a fresh look a couple of ticks
      if (run.stepTicks < 3 && run.mountLookStartedAt === undefined) return;
      if (!rotation.generalIsDone()) {
        if (elapsed() > 3000) finish(false, "mount rotation never finished");
        return;
      }
      // the look usually finished during the coast, so no extra beat then; a fresh turn gets a short one
      if (!run.settleAt) run.settleAt = Date.now() + (run.mountLookStartedAt !== undefined && run.stepTicks <= 2 ? 0 : rand(60, 140));
      if (Date.now() >= run.settleAt) {
        run.settleAt = 0;
        enter("mount");
      }
    },

    // 4. cast (mole -> armadillo) then click the armadillo to ride it
    mount() {
      if (tracer.riding()) {
        tracer.log("MOUNT", `riding at ${relRed(player.pos())}`);
        enter("corner");
        // the mount cast leaves the rod out; reeling during the corner makes the wall swap a single cast
        run.reelDuringCorner = tracer.rodOut();
        run.nextClick = Date.now() + rand(250, 400);
        return;
      }
      mountLoop("first mount", MOUNT_YAW, [MOUNT_PITCH - 1.5, MOUNT_PITCH + 1.5]);
    },

    // 5. W + jump spam into the red block's north-west corner; jump spam keeps it working deeper in
    corner() {
      player.setKey("forward", true);
      tapJump();
      // only with no pet under the crosshair: a click on the armadillo being ridden would interact, not reel
      const aimedAtPet = (() => { const a = underCrosshair(); return a && RIDE_TARGET.test(a.name); })();
      if (run.reelDuringCorner && Date.now() >= run.nextClick && !run.pendingClick && !aimedAtPet) {
        run.reelDuringCorner = false;
        click("reel during corner");
      }

      const p = player.pos();
      const inRed = Math.floor(p.x) === run.red.x && Math.floor(p.z) === run.red.z
        && Math.abs(p.y - run.standPoint.y - RIDE_ABOVE_FLOOR) <= RIDE_Y_TOLERANCE;
      if (run.unstick > 0) {
        if (--run.unstick === 0) {
          Object.assign(run, { sliding: false, slideStartYaw: undefined, stalledOnce: false, stall: 0, still: 0, stillPos: null });
          // still flush: leaning on from the back-off's 215 slid us off east (11-24 14:33, 9.7s)
          if (inRed && frac(p.x) <= CORNER_FRAC) setHeading(UNSTICK_AFTER_YAW, "corner again");
          tracer.log("CORNER", `backed off to ${relRed(p)}, steering at the corner again`);
        }
        return;
      }
      // its own count: the turning-west stall below resets run.stall every few ticks
      run.still = run.stillPos && flatDist(p, run.stillPos) < STALL_MOVE ? (run.still || 0) + 1 : 0;
      run.stillPos = p;
      // against the wall while still sliding along it: x alone (14:47: 0.236 for 2s, slid past the mark and back)
      run.stillX = run.lastX !== undefined && Math.abs(p.x - run.lastX) < STALL_MOVE ? (run.stillX || 0) + 1 : 0;
      run.lastX = p.x;
      const stalled = run.still;
      const onFloor = Math.abs(p.y - run.standPoint.y - RIDE_ABOVE_FLOOR) <= WEDGE_Y_TOLERANCE;
      const flushNow = inRed && frac(p.x) <= CORNER_FLUSH_FRAC;
      if (run.southAt && (frac(p.z) >= CORNER_SOUTH_Z || !inRed || Date.now() - run.southAt > CORNER_SOUTH_MS)) {
        tracer.log("CORNER", `${frac(p.z) >= CORNER_MIN_Z ? "slid back south" : "still at the north end"} at ${relRed(p)} after ${((Date.now() - run.southAt) / 1000).toFixed(2)}s`);
        run.southDone = run.southDone || frac(p.z) < CORNER_MIN_Z;
        run.southAt = 0;
        Object.assign(run, { still: 0, stillPos: null, stall: 0, sliding: false, slideStartYaw: undefined });
        run.heading = CORNER_MIN_YAW;
        look(run.heading, rand(54, 57), "west again");
      }
      if (run.southAt) return;
      if (flushNow && onFloor && frac(p.z) < CORNER_MIN_Z && !run.southDone && (run.souths || 0) < 3) {
        run.souths = (run.souths || 0) + 1;
        run.southAt = Date.now();
        // under CORNER_MIN_YAW on purpose: west-south-west, along the wall we're flush with
        run.heading = CORNER_SOUTH_YAW;
        look(run.heading, rand(54, 57), `corner too far north at ${relRed(p)}, sliding back south`);
        return;
      }
      if (inRed && onFloor && frac(p.z) <= CORNER_FRAC_Z && (frac(p.z) >= CORNER_MIN_Z || run.southDone || (run.souths || 0) >= 3) && (frac(p.x) <= CORNER_FRAC || (frac(p.x) <= CORNER_FLUSH_FRAC && Math.max(stalled, run.stillX) >= CORNER_FLUSH_TICKS))) {
        tracer.log("CORNER", `wedged at ${relRed(p)} frac=(${frac(p.x).toFixed(3)}, ${frac(p.z).toFixed(3)})${frac(p.x) > CORNER_FRAC ? `, flush (still ${stalled} ticks)` : ""}, recorded run had (0.139, 0.141)`);
        return enter("face");
      }
      // anywhere it stands still, not only at red's south end: 21:45 sat 9s south of red at (0.77, 1.48, 1.13),
      // turned fully west, before it slid on by itself
      if (stalled >= UNSTICK_TICKS) {
        if ((run.unsticks || 0) < UNSTICK_MAX) {
          run.unsticks = (run.unsticks || 0) + 1;
          run.unstick = UNSTICK_HOLD_TICKS;
          setHeading(UNSTICK_YAW, `corner stuck at ${relRed(p)}, backing off north-east (${run.unsticks}/${UNSTICK_MAX})`);
          return;
        }
        if (stalled >= CORNER_GIVE_UP_TICKS) return finish(false, `never wedged into the corner, stuck at ${relRed(p)} after ${UNSTICK_MAX} back-offs`);
      }
      // steer at the corner until it stalls on the wall, then keep turning west like the manual run did
      // (165 -> 142 -> 124 -> 112 -> 100). every heading change is one-way west: re-aiming at the corner or
      // leaning north on the slide used to swing it back east, which read as rotating backwards
      const flushWest = inRed && frac(p.x) <= CORNER_FRAC;
      const stall = trackStall();
      if (flushWest) {
        if (!run.sliding || run.stepTicks - run.slideAt >= SLIDE_UPDATE_TICKS) {
          const lean = Math.min(SLIDE_MAX_LEAN, Math.max(0, (frac(p.z) - CORNER_AIM_Z) * SLIDE_YAW_PER_BLOCK));
          const from = cornerHeading();
          if (run.slideStartYaw === undefined) run.slideStartYaw = from;
          if (frac(p.z) > SLIDE_NORTH_LEAN_Z) {
            const cap = run.slideStartYaw + SLIDE_NORTH_LEAN_MAX;
            const want = Math.min(cap, from + SLIDE_NORTH_LEAN_STEP + rand(-0.5, 0.5));
            if (want - from > 0.5) setHeading(want, `corner slide leaning north at ${relRed(p)}`);
          } else {
            headWest(Math.max(SLIDE_BASE_YAW + lean + rand(-0.5, 0.5), from - SLIDE_MAX_STEP), `corner slide at ${relRed(p)}`);
          }
          run.sliding = true;
          run.slideAt = run.stepTicks;
        }
      } else if (stall >= CORNER_STALL_TICKS) {
        const from = cornerHeading();
        // three stalls pinned at the far floor means diagonal isn't getting anywhere, so let it turn on west
        run.farFloorStalls = from <= CORNER_FAR_MIN_YAW + 1 ? (run.farFloorStalls || 0) + 1 : 0;
        const far = frac(p.z) > CORNER_FAR_Z && run.farFloorStalls < 3;
        run.stall = 0;
        // flush with the west wall short of red: west only pushes into it (15:08: 5s at z 2.1, yaw 170 -> 92)
        if (frac(p.x) <= CORNER_FRAC && Math.floor(p.x) === run.red.x && p.z >= run.red.z + 1) {
          if (from < CORNER_NORTH_YAW) setHeading(CORNER_NORTH_YAW, `corner stalled flush at ${relRed(p)}, north along the wall`);
          return;
        }
        headWest(Math.max(far ? CORNER_FAR_MIN_YAW : CORNER_MIN_YAW, from - CORNER_TURN_STEP + rand(-1, 1)), `corner stalled at ${relRed(p)}, turning west`);
      } else if (!run.stalledOnce && run.stepTicks % 4 === 1 && p.z > run.cornerPoint.z + 0.05) {
        headWest(normYaw(Math.atan2(-(run.cornerPoint.x - p.x), run.cornerPoint.z - p.z) * 180 / Math.PI), "corner steer");
      }
      if (elapsed() > 25000) finish(false, `never wedged into the corner, at ${relRed(p)}`);
    },

    // 6. face the wall, still holding W
    face() {
      player.setKey("forward", true);
      player.setKey("jump", false);
      if (run.stepTicks === 1) look(WALL_YAW + rand(-0.3, 0.3), rand(WALL_PITCH_MIN, WALL_PITCH_MAX), "wall");
      if (run.stepTicks >= 3 && rotation.generalIsDone()) {
        if (!run.settleAt) run.settleAt = Date.now() + rand(0, 60);
        if (Date.now() >= run.settleAt) {
          run.settleAt = 0;
          run.cornerBlockX = Math.floor(player.x());
          return enter("swapMole");
        }
      }
      if (elapsed() > 3000) finish(false, "wall rotation never finished");
    },

    // 7. reel + cast to the mole; the armadillo vanishes and you slip into the wall block
    swapMole() {
      player.setKey("forward", true);
      const moved = Math.floor(player.x()) < run.cornerBlockX;
      // the clip has to land in the wall block beside red; anywhere else the rest of the skip just suffocates you
      if (moved && Math.floor(player.z()) !== run.red.z) return finish(false, `slipped into the wrong wall block at ${relRed(player.pos())}`);
      if (moved && petIs("mole")) {
        tracer.log("CLIP", `in the wall block at ${relRed(player.pos())}`);
        // the clip's setback has landed by the time the slip is seen; 0.4-0.7s here was dead time
        run.rideAfter = Date.now() + rand(150, 250);
        return enter("ride");
      }
      if (petIs("mole")) {
        if (!run.moleAt) run.moleAt = Date.now();
        if (Date.now() - run.moleAt > 3000) return finish(false, `mole out but never slipped into the wall, at ${relRed(player.pos())}`);
        // the swap cast left the rod out; reel now so the wall mount is just cast + ride. the cast itself still
        // waits for the clip, since the armadillo spawns where you stand
        if (tracer.rodOut() && !run.preReeled && clickReady()) {
          run.preReeled = true;
          click("reel while slipping into the wall");
        }
        return;
      }
      if (elapsed() > 10000 || run.clicks >= MAX_CLICKS_PER_STEP) return finish(false, "mole never came out at the wall");
      swapTo("mole", "wall");
    },

    // 8. reel, cast (armadillo), click it: ride again inside the wall
    ride() {
      player.setKey("forward", true);
      if (Date.now() < run.rideAfter) return;
      if (tracer.riding()) {
        tracer.log("MOUNT", `riding in the wall at ${relRed(player.pos())}`);
        enter("push");
        run.reelAfterMount = tracer.rodOut();
        run.nextClick = Date.now() + rand(120, 200);
        look(WALL_YAW + rand(-0.3, 0.3), rand(PUSH_PITCH[0], PUSH_PITCH[1]), "push");
        return;
      }
      mountLoop("wall mount", WALL_YAW, [WALL_PITCH_MIN, WALL_PITCH_MAX]);
    },

    // 9. reel in like the manual run did, then hold W and spam space until it stops deep in the wall
    push() {
      player.setKey("forward", true);
      tapJump();
      if (run.reelAfterMount && Date.now() >= run.nextClick && !run.pendingClick) {
        run.reelAfterMount = false;
        click("reel after mount");
      }
      const p = player.pos();
      const travelled = flatDist(p, run.stepStartPos);
      const deepInWall = p.x <= run.red.x - 1 + PUSH_DONE_FRAC;
      run.atEnd = p.x - run.red.x <= PUSH_END_REL_X ? (run.atEnd || 0) + 1 : 0;
      const backInRed = Math.floor(p.x) === run.red.x && frac(p.x) >= PUSH_OUT_FRAC;
      run.pushedOut = backInRed ? (run.pushedOut || 0) + 1 : 0;
      if (run.pushedOut >= PUSH_OUT_TICKS) {
        if ((run.rewedges || 0) >= REWEDGE_MAX) return finish(false, `the wall mount put us back in red ${REWEDGE_MAX + 1}x (at ${relRed(p)})`);
        return rewedge(p);
      }
      const stalledDeep = trackStall() >= PUSH_STALL_TICKS && deepInWall;
      if (run.atEnd >= PUSH_END_CONFIRM_TICKS || stalledDeep) {
        player.setKey("jump", false);
        tracer.log("PUSH", `${run.atEnd >= PUSH_END_CONFIRM_TICKS ? "reached the end" : "stalled deep"} at ${relRed(p)} after ${travelled.toFixed(3)} blocks`);
        run.moleAfter = Date.now() + rand(FINAL_SWAP_DELAY_MS[0], FINAL_SWAP_DELAY_MS[1]);
        return enter("mole2");
      }
      // swapping before the push lands snaps you back into the wall block to suffocate, so stay mounted and stop
      if (elapsed() > PUSH_TIMEOUT_MS) finish(false, `push never got deep into the wall (at ${relRed(p)}), still mounted, not swapping`);
    },

    // 10. back to the mole
    mole2() {
      player.setKey("forward", true);
      if (Date.now() < run.moleAfter) return;
      if (petIs("mole")) return enter("finish");
      if (elapsed() > 10000 || run.clicks >= MAX_CLICKS_PER_STEP) return finish(false, "mole never came back at the end");
      swapTo("mole", "final");
    },

    // 12. let go of W once dropping and wait to touch down inside the temple
    land() {
      player.resetWASD();
      player.setKey("jump", false);
      // no keys held mid-fall, so turning now doesn't change where you land; it just saves the turn later
      if (run.stepTicks === 1) look(yawTo(run.crystalPoint) + rand(-1, 1), rand(15, 25), "toward the crystal spot while falling");
      run.grounded = player.onGround() ? (run.grounded || 0) + 1 : 0;
      if (run.grounded >= 1) {
        tracer.log("LAND", `landed at ${relRed(player.pos())}`);
        return enter("toCrystal");
      }
      if (elapsed() > 4000) finish(false, `never landed in the temple, at ${relRed(player.pos())}`);
    },

    // 13. pathfind to the crystal spot, coasting in like the opening walk
    toCrystal() {
      if (!run.crystalTarget) {
        const res = crystal.findBox("Amethyst", { hint: run.crystalPoint });
        if (!res.box || res.box.from !== "barriers") return finish(false, `crystal box not found: ${res.why}`);
        // walk prices off the game thread (sync ones waited behind background searches, 11-02); ~0.1s here
        if (!run.crystalPlan) run.crystalPlan = crystal.planSpotsLater(res.box, { from: player.pos() }, { owner: run, log: tracer.log });
        if (!run.crystalPlan.done) return;
        const plan = run.crystalPlan.plan;
        run.crystalPlan = null;
        if (!plan.spots.length) return finish(false, `nowhere to stand in reach of the ${crystal.describeBox(res.box)}`);
        run.box = res.box;
        run.crystalSpot = plan.spots[0];
        run.crystalTarget = { ...run.crystalSpot.feet };
        run.crystalMode = "direct";
        tracer.log("CRYSTAL", `${crystal.describeBox(res.box)} (${res.why}), crystal ${crystal.shown(res.box) ? "showing" : "hidden"}, ${plan.spots.length} spots in ${plan.ms}ms, `
          + `walking straight to ${crystal.describeSpot(run.crystalSpot)} dist=${flatDist(player.pos(), run.crystalTarget).toFixed(2)}`);
      }
      const target = run.crystalTarget;
      const d = flatDist(player.pos(), target);
      // in reach on the way (well inside it): stop there instead of parking on the exact spot
      if (run.crystalMode !== "settle" && run.stepTicks % 2 === 0 && player.onGround()) {
        const r = crystal.reachNow(run.box, { reach: crystal.STOP_REACH, coasting: true });
        if (r && (!r.jump || run.crystalSpot.jump)) {
          walker.stop();
          tracer.log("CRYSTAL", `in reach of the box at ${relRed(player.pos())}, ${d.toFixed(2)} short of the planned spot`);
          run.crystalMode = "settle";
          startCrystalLook("in reach");
        }
      }

      if (run.crystalMode === "direct") {
        // straight at it with W, re-aiming the yaw as it goes; the ~3 block drop to the crystal floor is expected
        if (d < CRYSTAL_ARRIVAL) {
          run.crystalMode = "settle";
          startCrystalLook("arrived");
        } else {
          const yaw = yawTo(target);
          if (run.stepTicks % 3 === 1 && Math.abs(yawDelta(yaw, normYaw(player.yaw()))) > 3) look(yaw, rand(15, 25), "crystal walk");
          player.setKey("forward", true);
          if (coastRelease(target)) {
            run.crystalMode = "settle";
            startCrystalLook("coasting");
          } else {
            const stall = trackStall();
            if (stall >= CRYSTAL_STALL_TICKS || elapsed() > CRYSTAL_DIRECT_TIMEOUT_MS) {
              player.resetWASD();
              tracer.log("WARN", `straight walk to the crystal ${stall >= CRYSTAL_STALL_TICKS ? "stalled" : "timed out"} at ${relRed(player.pos())} dist=${d.toFixed(2)}, falling back to nav`);
              if (!walker.walkTo(target, { arrivalRange: CRYSTAL_ARRIVAL, endLook: run.crystalSpot.aim.aim })) return finish(false, "no path to the crystal");
              run.crystalMode = "nav";
              run.crystalNavAt = Date.now();
            }
            return;
          }
        }
      }

      if (run.crystalMode === "nav") {
        if (walker.failed()) return finish(false, `path to the crystal failed at ${relRed(player.pos())}`);
        if (walker.awaitingPath()) return;
        const released = coastRelease(target);
        if (!released && !walker.finished() && d > CRYSTAL_ARRIVAL) {
          if (Date.now() - run.crystalNavAt > 12000) finish(false, `never reached the crystal (dist ${d.toFixed(2)})`);
          return;
        }
        if (!released) walker.stop();
        run.crystalMode = "settle";
        startCrystalLook(released ? "coasting" : "arrived");
      }

      player.resetWASD();
      player.setKey("sprint", false);
      if (Math.hypot(player.motionX(), player.motionZ()) >= SETTLED_SPEED) return;
      tracer.log("CRYSTAL", `stopped at ${relRed(player.pos())} dist=${d.toFixed(3)} from the planned spot`);
      if (!player.onGround()) return;
      if (!crystal.reachNow(run.box)) {
        // a server setback as we got there (11-05 11:04: put back 4 up and 2.9 off) leaves the box out of reach
        if ((run.crystalReplans || 0) < CRYSTAL_REPLANS) {
          run.crystalReplans = (run.crystalReplans || 0) + 1;
          tracer.log("CRYSTAL", `no barrier of the box in reach from ${relRed(player.pos())}, planning the walk again from here (${run.crystalReplans}/${CRYSTAL_REPLANS})`);
          Object.assign(run, { crystalTarget: null, crystalSpot: null, crystalMode: null, crystalPlan: null, crystalLookIssued: false });
          return enter("toCrystal");
        }
        return finish(false, `stopped ${d.toFixed(2)} from the claim spot with no barrier of the crystal box in reach`);
      }
      run.clicker = crystal.createClaimClick({ log: tracer.log, box: run.box });
      enter("claim");
    },

    // 14. click a barrier of the crystal box; stop once a claim message shows up or after a few clicks
    claim() {
      const refused = run.claimClickedAt && tracer.chatSince(run.claimClickedAt, CRYSTAL_REFUSED);
      if (refused) return finish(false, `crystal not earned yet ("${refused.text}"), give the Jungle Key to the door guardian first (Jungle Temple Run does that)`);
      if (run.claimClickedAt && tracer.chatSince(run.claimClickedAt, CRYSTAL_CLAIMED)) {
        return finish(true, `crystal claimed ("${tracer.chatSince(run.claimClickedAt, CRYSTAL_CLAIMED).text}") in ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s`);
      }
      const already = run.claimClickedAt && tracer.chatSince(run.claimClickedAt, CRYSTAL_ALREADY);
      if (already) return finish(true, `crystal already claimed ("${already.text}")`);
      if (Date.now() < run.nextClick) return;
      // clicks with no reply aren't a claim (bal got marked done that way, 2026-10-21): the tab list settles it
      if (run.clicks >= CRYSTAL_CLICKS) {
        if (!crystalStillNeeded("Amethyst")) return finish(true, `clicked the crystal ${run.clicks}x, no claim line, but the tab list has the Amethyst`);
        return finish(false, `crystal never claimed: ${run.clicks} clicks, no claim line, the tab list still says Amethyst not found`);
      }
      const res = run.clicker.tick();
      if (!res) return;
      run.clicker.reset();
      if (!res.clicked) return finish(false, res.why);
      run.clicks++;
      if (!run.claimClickedAt) run.claimClickedAt = Date.now();
      const b = res.block;
      tracer.log("CLAIM", `${res.jump ? "jump " : ""}left click #${run.clicks} on (${b.x},${b.y},${b.z}) from ${relRed(player.pos())}`);
      run.nextClick = Date.now() + rand(400, 550);
    },

    // 11. W with one jump drops you into the temple
    finish() {
      player.setKey("forward", true);
      player.setKey("jump", run.stepTicks >= 2 && run.stepTicks <= 4);
      const p = player.pos();
      // dropping below the floor means you're over the edge into the temple; W stays held until then
      const through = p.y < run.standPoint.y - FALLING_BELOW_FLOOR || (elapsed() > 1000 && (p.x < run.red.x - 1 || p.y < run.standPoint.y - TEMPLE_DROP));
      if (through) {
        tracer.log("SKIP", `through the wall at ${relRed(p)} after ${((Date.now() - run.startedAt) / 1000).toFixed(2)}s, heading for the crystal`);
        return enter("land");
      }
      if (elapsed() > 2500) finish(false, `still in the wall at ${relRed(p)} after the final swap`);
    },
  };

  return {
    running: () => run !== null,
    draw: () => stats.draw(),

    // where the skip leaves us inside the wall west of red (a polinex helper dropped it mid push, 11-23 21:43):
    // "riding", "loose" (suffocating), or null when we aren't in it
    inWall(wp) {
      const p = player.pos(), x = Math.floor(p.x), z = Math.floor(p.z);
      if (x >= wp.red.x || x < wp.red.x - IN_WALL_DEEP || z !== wp.red.z || Math.abs(p.y - wp.red.y) > IN_WALL_DY) return null;
      if (!world.isSolid({ x, y: Math.floor(p.y + 0.05), z }) && !world.isSolid({ x, y: Math.floor(p.y + 1), z })) return null;
      return tracer.riding() ? "riding" : "loose";
    },

    // through the wall and into the temple already, near the crystal with no way back but a warp out (11-24 12:23: a
    // helper dropped the skip on its landing tick, the retry spent 44s trying to warp to orange, then did it all again)
    throughWall(wp) {
      const p = player.pos(), c = { x: wp.red.x + CRYSTAL_OFFSET.x, z: wp.red.z + CRYSTAL_OFFSET.z };
      const dy = p.y - wp.red.y;
      return p.x < wp.red.x - 1 && dy <= 1 && dy >= THROUGH_DOWN && flatDist(p, c) <= THROUGH_NEAR && flatDist(p, { x: wp.red.x, z: wp.red.z }) <= THROUGH_NEAR
        && !this.inWall(wp) && !tracer.riding();
    },

    // still mounted in there: straight on with the push
    resume(wp, from = "push") {
      this.start(wp, from);
    },

    start(wp, from) {
      if (run) return;
      const firstRod = player.fishingRodSlot();
      let rodSlot = firstRod;
      if (firstRod >= 0 && player.itemId(firstRod) === "GRAPPLING_HOOK") {
        rodSlot = -1;
        for (let i = 0; i < 9 && rodSlot < 0; i++) {
          const it = player.itemInfo(i);
          if (it && it.id !== "GRAPPLING_HOOK" && /\brod\b/i.test(util.stripColor(it.name || ""))) rodSlot = i;
        }
      }
      const red = wp.red;
      // the waypoint may be the floor block itself or the air above it
      const redSolid = world.isSolid(red);
      const usualTopY = redSolid ? red.y + 1 : red.y;
      // lobbies where whoever set the skip placed it a block high (11-13: air at red, cobblestone over it) work the
      // same one up, so stand and wedge on the floor that is really there
      const floor = pickFloor(red, usualTopY);
      const topY = floor.y;
      run = {
        red, rodSlot, step: null, jumpTimer: 0, jumpDown: false, settleAt: 0, lastClickAt: 0, lastClickCast: false,
        standPoint: { x: red.x + STAND_X, y: topY, z: red.z + STAND_Z },
        mountYaw: MOUNT_YAW + rand(-0.3, 0.3), mountPitch: MOUNT_PITCH + rand(-0.4, 0.4),
        cornerPoint: { x: red.x + 0.139, y: topY, z: red.z + CORNER_AIM_Z },
        crystalPoint: { x: red.x + CRYSTAL_OFFSET.x, y: red.y + CRYSTAL_OFFSET.y, z: red.z + CRYSTAL_OFFSET.z },
        startedAt: Date.now(),
      };
      tracer.start("automated skip", red);
      tracer.setRodOut(player.fishingHook() !== null, "hook at start");
      tracer.log("SETUP", `orange=${JSON.stringify(wp.orange)} red=${JSON.stringify(red)} redBlock=${world.blockAt(red.x, red.y, red.z)} `
        + `above=${world.blockAt(red.x, red.y + 1, red.z)} redSolid=${redSolid} topY=${topY}`
        + (topY > usualTopY ? ` (set high: its floor is ${topY - red.y} over red, usually 1)` : "")
        + (topY < usualTopY ? ` (set low: its floor is ${usualTopY - topY} under the usual one)` : ""));
      if (!floor.standOpen) tracer.log("WARN", `the block before red isn't open at red's floor ${topY}`);
      for (let y = topY - 1; y <= topY + 2; y++) {
        const rows = [];
        for (let z = red.z - 1; z <= red.z + 1; z++) {
          const row = [];
          for (let x = red.x - 1; x <= red.x + 1; x++) row.push(String(world.blockAt(x, y, z)).replace("minecraft:", ""));
          rows.push(`z${z}[${row.join(" ")}]`);
        }
        tracer.log("SETUP", `blocks y${y} x${red.x - 1}..${red.x + 1}: ${rows.join(" ")}`);
      }
      tracer.log("SETUP", `stand=${JSON.stringify(run.standPoint)} corner=${JSON.stringify(run.cornerPoint)} rodSlot=${rodSlot} `
        + `distToOrange=${flatDist(player.pos(), wp.orange).toFixed(2)}`);
      if (rodSlot < 0 && from !== "land") return finish(false, "no fishing rod in the hotbar");
      if (from === "corner") {
        stats.begin();
        return enter("corner");
      }
      if (from === "land") {
        tracer.log("RESUME", `through the wall already at ${relRed(player.pos())}, on to the crystal`);
        stats.begin();
        return enter("land");
      }
      if (from === "push") {
        tracer.log("RESUME", `still mounted in the wall at ${relRed(player.pos())}, pushing on`);
        stats.begin();
        enter("push");
        run.reelAfterMount = tracer.rodOut();
        run.nextClick = Date.now() + rand(120, 200);
        return look(WALL_YAW + rand(-0.3, 0.3), rand(PUSH_PITCH[0], PUSH_PITCH[1]), "push");
      }
      const fromOrange = Math.hypot(player.x() - (wp.orange.x + 0.5), player.y() - (wp.orange.y + 1), player.z() - (wp.orange.z + 0.5));
      // the walk only knows the corridor; started 50 blocks away and 32 up it pathed into a wall until the timeout
      if (fromOrange > MAX_START_FROM_ORANGE) return finish(false, `start on the orange block (you're ${fromOrange.toFixed(1)} blocks from it)`);
      if (fromOrange > 2.5) tracer.log("WARN", `${fromOrange.toFixed(1)} blocks from the orange waypoint`);
      stats.begin();
      enter("mole");
    },

    abort(reason) {
      finish(false, reason);
    },

    tick() {
      if (!run) return;
      run.stepTicks++;
      resolveClick();
      if (!run) return;
      // suffocating inside the wall costs ~2 hp/s, so bail before a stuck step kills you
      if (player.health() < MIN_HEALTH) return finish(false, `health down to ${player.health().toFixed(1)}`);
      const drift = Math.hypot(player.x() - (run.red.x + 0.5), player.z() - (run.red.z + 0.5));
      if (!DRIFT_FREE_STEPS.includes(run.step) && drift > MAX_DRIFT_FROM_RED) {
        return finish(false, `${drift.toFixed(1)} blocks from the red block during ${run.step}, assuming you took over`);
      }
      STEPS[run.step]();
    },
  };
};
