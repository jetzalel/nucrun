// are we inside the jungle temple, so travel walks there instead of warping. the entry chat line lands the tick we
// cross in; there's no exit line, and the tablist speed only drops a second or so later, so its rise back is the exit
const ENTER = /you are entering the jungle temple/i;
// the no-teleport zone starts a little before the entry line (a warp was refused a second ahead of it)
const NO_WARP = /you cannot use this item here/i;
const SPEED_LINE = /^\s*speed:\D*([\d,]+)/i;
const POLL_TICKS = 5;

let log = () => {};
// chatReceive runs on the network thread: only stamp the time, the tick acts on it
let enteredAt = 0;
let handledAt = 0;
let refusedAt = 0;
let inside = null;
let ticks = 0;

function tabSpeed() {
  for (const line of Array.from(skyblock.tablist() || [])) {
    const m = SPEED_LINE.exec(line);
    if (m) return Number(m[1].replace(/,/g, ""));
  }
  return null;
}

function leave(why) {
  log("TEMPLE", `out of the temple (${why}) at (${player.x().toFixed(0)}, ${player.y().toFixed(0)}, ${player.z().toFixed(0)}), travel may warp again`);
  inside = null;
}

on("chatReceive", (message) => {
  const text = util.stripColor(message || "");
  if (ENTER.test(text)) enteredAt = Date.now();
  else if (NO_WARP.test(text)) refusedAt = Date.now();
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
      inside = { low: speed, at: Date.now() };
      log("TEMPLE", `entered the temple (chat), tablist speed still ${speed === null ? "missing (only a lobby change ends this)" : speed}, travel walks only`);
    }
  }
  if (!inside || ticks % POLL_TICKS !== 0) return;
  const speed = tabSpeed();
  if (speed === null) return;
  // the lowest reading since the entry line is the temple's; anything above it means we walked out
  if (inside.low === null || speed < inside.low) {
    if (inside.low !== null) log("TEMPLE", `tablist caught up: speed ${inside.low} -> ${speed} after ${((Date.now() - inside.at) / 1000).toFixed(1)}s`);
    inside.low = speed;
  } else if (speed > inside.low) {
    leave(`tablist speed back up ${inside.low} -> ${speed}`);
  }
});

module.exports = {
  // since: when the asking trip started. a warp refused after that keeps the trip walking to its end, which also
  // covers a trip that starts inside (the entry line came before the run or the script was there)
  inside(since = Infinity) {
    return inside !== null || enteredAt !== handledAt || refusedAt >= since;
  },
  enteredAt: () => enteredAt,
  attach(fn) {
    log = fn;
  },
};
