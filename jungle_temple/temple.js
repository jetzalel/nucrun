// are we inside the jungle temple, so travel walks there instead of warping. the entry chat line lands the tick we
// cross in; there's no exit line, and the tablist speed only drops a second or so later, so its rise back is the exit
const ENTER = /you are entering the jungle temple/i;
const SPEED_LINE = /^\s*speed:\D*([\d,]+)/i;
const STRUCTURE = /jungle temple/i;
// well past the no-teleport zone (~40 from the scanner point): covers a tablist without the speed line, or leaving
// before the tablist ever dropped
const OUT_OF_ZONE = 60;
// a trip that starts this close is already inside: the entry line came before the run (or the script) was there
const IN_ZONE = 40;
const POLL_TICKS = 5;
const ZONE_TICKS = 20;

let log = () => {};
// chatReceive runs on the network thread: only stamp the time, the tick acts on it
let enteredAt = 0;
let handledAt = 0;
let inside = null;
let ticks = 0;

function tabSpeed() {
  for (const line of Array.from(skyblock.tablist() || [])) {
    const m = SPEED_LINE.exec(line);
    if (m) return Number(m[1].replace(/,/g, ""));
  }
  return null;
}

function templeDistance() {
  const st = Array.from(skyblock.chStructures() || []).find((s) => STRUCTURE.test(s.name || ""));
  return st ? Math.hypot(player.x() - st.x, player.z() - st.z) : null;
}

function leave(why) {
  log("TEMPLE", `out of the temple (${why}) at (${player.x().toFixed(0)}, ${player.y().toFixed(0)}, ${player.z().toFixed(0)}), travel may warp again`);
  inside = null;
}

on("chatReceive", (message) => {
  if (ENTER.test(util.stripColor(message || ""))) enteredAt = Date.now();
});

on("worldLoad", () => {
  if (inside) leave("world changed");
});

on("tick", () => {
  ticks++;
  if (enteredAt !== handledAt) {
    handledAt = enteredAt;
    if (!inside) {
      const speed = tabSpeed();
      inside = { entry: speed, low: speed, at: Date.now() };
      log("TEMPLE", `entered the temple (chat), tablist speed still ${speed === null ? "missing" : speed}, travel walks only`);
    }
  }
  if (!inside) return;
  if (ticks % POLL_TICKS === 0 && inside.entry !== null) {
    const speed = tabSpeed();
    if (speed !== null && speed < inside.low) {
      inside.low = speed;
      log("TEMPLE", `tablist caught up: speed ${inside.entry} -> ${speed} after ${((Date.now() - inside.at) / 1000).toFixed(1)}s`);
    } else if (speed !== null && inside.low < inside.entry && speed > inside.low) {
      return leave(`tablist speed back up ${inside.low} -> ${speed}`);
    }
  }
  if (ticks % ZONE_TICKS === 0) {
    const d = templeDistance();
    if (d !== null && d > OUT_OF_ZONE) leave(`${d.toFixed(0)} blocks from the temple`);
  }
});

module.exports = {
  // an entry line the tick hasn't picked up yet already counts
  inside: () => inside !== null || enteredAt !== handledAt,
  // call when a trip starts, on the client thread
  checkStart() {
    if (inside) return;
    const d = templeDistance();
    if (d === null || d > IN_ZONE) return;
    const speed = tabSpeed();
    // no entry reading to compare against: only the distance check lets us out
    inside = { entry: null, low: speed, at: Date.now() };
    log("TEMPLE", `starting ${d.toFixed(0)} blocks from the temple, counting as inside, travel walks only`);
  },
  attach(fn) {
    log = fn;
  },
};
