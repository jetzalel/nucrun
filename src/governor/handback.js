// a takeover that ends without handing back: the detector macro gave up on its own ("no IT route, giving up", "no
// progress for 5 s"; 11-19 17:53, 18:09, 22:46 each ended the whole run). after waitMs Nuc Run is started again and the
// run carries on, unless Polinex's panic key went down or a failsafe reacted around then (22:38 was a PANIC)
module.exports = function createHandback(waitMs) {
  let pending = null;
  let panicAt = null;
  let failsafeAt = 0;
  // divan can ask before the governor has seen the takeover end (11-22 16:19: it asked at the self-off, the end was
  // seen a tick later and the ask was lost, so nuc run was started instead and divan hunted with our own detector)
  let wanted = false;
  return {
    panic(at) {
      panicAt = at;
    },
    failsafe(at) {
      if (pending) failsafeAt = at;
    },
    // divan turns the detector macro back on itself instead of Nuc Run being started again
    wantDetector() {
      if (pending) pending.detector = true;
      else wanted = true;
    },
    ended(result, at) {
      pending = { result, at, detector: wanted };
      wanted = false;
      failsafeAt = 0;
    },
    waiting: () => !!pending,
    cancel() {
      pending = null;
      wanted = false;
    },
    // null while it waits, else { stop: why } or { start: why }
    step(at) {
      if (!pending) return null;
      const p = pending, what = `the detector macro ended (${p.result || "?"})`;
      if (panicAt !== null && panicAt >= p.at - waitMs) {
        pending = null;
        return { stop: `${what} on the panic key` };
      }
      if (failsafeAt) {
        pending = null;
        return { stop: `${what} while a failsafe reacted` };
      }
      if (at - p.at < waitMs) return null;
      pending = null;
      if (p.detector) return { detector: `${what} part way: turning it back on` };
      return { start: `${what} without handing back: starting Nuc Run again, the run carries on` };
    },
  };
};
