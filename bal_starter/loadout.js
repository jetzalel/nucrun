function createLoadoutSwap(opts) {
  let swap = null;

  return {
    reset() {
      if (swap && swap.running()) swap.stop();
      swap = null;
    },

    tick(target) {
      if (!swap) {
        try {
          swap = helper.loadout(target);
        } catch (e) {
          return { ok: false, why: `loadout ${target} failed: ${e.message || e}` };
        }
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
