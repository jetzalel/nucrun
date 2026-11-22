// polinex runs one helper op per script at a time: a swap started while another (the governor's /call jax refill
// mid-fight, 11-18 20:40) is going waits for it instead of failing and leaving the fight loadout on
const BUSY = /already running/i;
const BUSY_WAIT_MS = 20000;

function createLoadoutSwap(opts) {
  let swap = null;
  let busySince = 0;

  return {
    reset() {
      if (swap && swap.running()) swap.stop();
      swap = null;
      busySince = 0;
    },

    tick(target) {
      if (!swap) {
        try {
          swap = helper.loadout(target);
        } catch (e) {
          const msg = String(e.message || e);
          if (BUSY.test(msg) && (!busySince || Date.now() - busySince < BUSY_WAIT_MS)) {
            if (!busySince) opts.log("LOADOUT", `loadout ${target} waits: another polinex op is running (${msg})`);
            busySince = busySince || Date.now();
            return null;
          }
          busySince = 0;
          return { ok: false, why: `loadout ${target} failed: ${msg}` };
        }
        busySince = 0;
        opts.log("LOADOUT", `equipping loadout ${target}`);
        return null;
      }
      if (swap.running()) return null;
      const ok = swap.successful();
      const why = ok ? `equipped loadout ${target}` : `loadout ${target} failed: ${swap.error() || "unknown error"}`;
      swap = null;
      return { ok, why };
    },
  };
}

module.exports = { createLoadoutSwap };
