// what the areas' runs share: random waits, flat distance and yaw, the tab's crystal state, and (createRunKit) the
// module's own walks retried once, coasting and stall checks. the kit takes the area's walker and tracer, not require

const COAST_MIN_SPEED = 0.02;
const COAST_RELEASE_WINDOW = 0.3;
const STALL_MOVE = 0.01;
// see walk() / walkFailed()
const WALK_SETTLE_MS = 250;
const WALK_RETRIES = 1;

const rand = (a, b) => a + Math.random() * (b - a);
const skewed = (a, b) => a + (b - a) * [Math.random(), Math.random(), Math.random(), Math.random()].sort((x, y) => x - y)[1];
// mostly near `mid`, now and then a good deal longer, never under `min`
const tailed = (mid, min, max) => {
  const spread = (Math.random() + Math.random() + Math.random()) * 2 / 3 - 1;
  const slow = Math.random() < 0.07 ? rand(1.8, 4) : 1;
  return Math.max(min * rand(1, 1.15), Math.min(max, mid * Math.exp(spread * 0.9) * slow));
};
const flatDist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

function floorAlong(a, b) {
  const steps = Math.ceil(flatDist(a, b) * 2);
  const y = Math.floor(a.y) - 1;
  for (let i = 1; i <= steps; i++) {
    const x = a.x + (b.x - a.x) * i / steps, z = a.z + (b.z - a.z) * i / steps;
    if (!world.isSolid({ x, y, z }) && !world.isSolid({ x, y: y - 1, z })) return false;
  }
  return true;
}
// player.yaw() comes back unwound (-190 for 170)
const normYaw = (a) => ((a % 360) + 360) % 360;
const yawDelta = (to, from) => ((to - from) % 360 + 540) % 360 - 180;
const fmt = (p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`;

function yawTo(t) {
  const p = player.pos();
  return normYaw(Math.atan2(-(t.x - p.x), t.z - p.z) * 180 / Math.PI);
}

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

function createRunKit(walker, tracer, getRun) {
  // walker.failed() can still hold the previous walk's result for a tick or two after a new walkTo (precursor stopped
  // 0.4s into a slab walk that worked fine the next run), and a real miss often works on a second ask: a failure only
  // counts once the walk has settled, and the same walk is asked for again once before the run gives up
  function walk(target, options) {
    getRun().walk = { target, options, at: Date.now(), retries: 0 };
    return walker.walkTo(target, options);
  }

  const walkSettled = () => { const run = getRun(); return !run.walk || Date.now() - run.walk.at >= WALK_SETTLE_MS; };
  // walker.finished() has the same stale tick or two as failed()
  const walkDone = () => !!getRun().walk && walkSettled() && walker.finished();

  function walkFailed() {
    const run = getRun();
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

  const elapsed = () => Date.now() - getRun().stepAt;

  function trackStall() {
    const run = getRun();
    const p = player.pos();
    run.stall = flatDist(p, run.lastPos) < STALL_MOVE ? run.stall + 1 : 0;
    run.lastPos = p;
    return run.stall;
  }

  // releases W on the tick whose predicted coasting stop lands closest to the target; true once released
  function coastRelease(target) {
    const stop = player.predictStop();
    if (!stop) return false;
    const p = player.pos();
    const mx = player.motionX(), mz = player.motionZ(), speed = Math.hypot(mx, mz);
    if (speed <= COAST_MIN_SPEED) return false;
    const stepX = player.x() - player.prevX(), stepZ = player.z() - player.prevZ();
    const stopDist = flatDist(stop, target);
    const nextDist = flatDist({ x: stop.x + stepX, z: stop.z + stepZ }, target);
    if (stopDist >= COAST_RELEASE_WINDOW || nextDist < stopDist) return false;
    tracer.log("WALK", `releasing early at ${fmt(p)} speed=${speed.toFixed(3)}, coasting to (${stop.x.toFixed(3)}, ${stop.z.toFixed(3)})`);
    walker.stop();
    player.resetWASD();
    player.setKey("sprint", false);
    return true;
  }

  // the etherwarp follower aims on its own; a leftover general or nav rotation fights it and no warp ever fires
  function releaseControls() {
    walker.stop();
    rotation.generalStopRotation();
    rotation.pathFindStopRotation();
    player.resetWASD();
  }

  return { walk, walkSettled, walkDone, walkFailed, elapsed, trackStall, coastRelease, releaseControls };
}

module.exports = { rand, skewed, tailed, flatDist, floorAlong, normYaw, yawDelta, fmt, yawTo, crystalStillNeeded, createRunKit };
