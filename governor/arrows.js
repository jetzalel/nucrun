// refills the quiver with flint arrows over the abiphone (/call jax, so the hollows are never left) whenever hypixel
// says it's low or empty, whatever arrow type the line names (user, 2026-10-25)
const LOW_LINES = [
  /^QUIVER! You only have \d+ .+ Arrows? left!/,
  /^QUIVER! You have run out of .+ Arrows?!/,
  /^Your quiver is now completely empty!/,
];
// the 50 / 10 / out lines can arrive back to back: once a refill ends, lines this soon after are its own leftovers
const AFTER_REFILL_MS = 5000;
// a failed refill (no jax contact, no coins) waits this long before a new line may try again
const RETRY_AFTER_FAIL_MS = 30000;
// helper.jax throws while another polinex helper op (a loadout swap, a deposit) is busy
const START_RETRY_MS = 2000;
const MAX_START_TRIES = 5;

// opts: { log, say, on: () => bool, after: (ms, fn) }
function createArrowRefill(opts) {
  let handle = null;
  let pending = false;
  let blockedUntil = 0;
  let tries = 0;

  function start() {
    pending = false;
    if (!opts.on()) return;
    try {
      handle = helper.jax({ call: true, explosive: false, onDone: done });
    } catch (e) {
      if (++tries >= MAX_START_TRIES) {
        opts.log("JAX", `couldn't start a refill after ${tries} tries: ${e}`);
        opts.say(`§ecouldn't refill arrows: ${e}`);
        tries = 0;
        blockedUntil = Date.now() + RETRY_AFTER_FAIL_MS;
        return;
      }
      opts.log("JAX", `refill not started (${e}), trying again in ${START_RETRY_MS / 1000}s`);
      pending = true;
      opts.after(START_RETRY_MS, start);
      return;
    }
    tries = 0;
    opts.log("JAX", "quiver low, refilling flint arrows via /call jax");
    opts.say("§fquiver low, refilling Flint Arrows via /call jax");
  }

  function done(j) {
    handle = null;
    if (j.successful()) {
      opts.log("JAX", "quiver refilled");
      blockedUntil = Date.now() + AFTER_REFILL_MS;
      return;
    }
    const why = j.error() || "refill failed";
    opts.log("JAX", `refill failed: ${why}`);
    opts.say(`§ecouldn't refill arrows: ${why}`);
    blockedUntil = Date.now() + RETRY_AFTER_FAIL_MS;
  }

  return {
    // plain (color-stripped) chat lines
    onChat(text) {
      if (!LOW_LINES.some((re) => re.test(text))) return;
      if (!opts.on() || pending || (handle && handle.running()) || Date.now() < blockedUntil) return;
      start();
    },

    stop() {
      if (handle && handle.running()) handle.stop();
      handle = null;
    },
  };
}

module.exports = { createArrowRefill, LOW_LINES };
