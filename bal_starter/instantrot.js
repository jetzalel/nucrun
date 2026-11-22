// polinex's Instant Rotations, switched off while a module needs smooth aim and back on after (user 11-22): bal once
// it reaches him, jungle once it's in the temple's no-ability zone. only in blatant mode (governor's Blatant Etherwarp,
// read through globalThis.__nucBlatant), so standalone modules never touch it. it's a toggle module of its own
// (polinex/config.json), so module.get finds it. shared, identical in every module that has it: one state for the
// whole script, so two modules holding it off keep it off until both let go, and only what we switched goes back.
// a run that ends without letting go (reload, crash) leaves its store key; the next load switches it back on
const NAME = "Instant Rotations";
const G = globalThis.__nucInstantRot || (globalThis.__nucInstantRot = { ref: undefined, holders: {}, switched: false, forced: false });

const blatant = () => {
  try {
    return !!(globalThis.__nucBlatant && globalThis.__nucBlatant());
  } catch (e) {
    return false;
  }
};

function moduleRef(log) {
  if (G.ref !== undefined) return G.ref;
  let ref = null;
  try {
    ref = typeof module.get === "function" ? module.get(NAME) : null;
  } catch (e) {
    ref = null;
  }
  G.ref = ref && typeof ref.isEnabled === "function" && typeof ref.setEnabled === "function" ? ref : null;
  if (!G.ref) log(`no "${NAME}" module found, rotations stay as they are`);
  return G.ref;
}

// who: the module's name in logs; key: its script store key for a run that never let go
function createInstantRot({ log, who, key }) {
  const save = (on) => {
    try {
      if (on) script.set(key, "1");
      else script.remove(key);
    } catch (e) { /* no store */ }
  };
  // left off by a run that didn't finish: back on now
  try {
    if (script.get(key)) {
      const ref = moduleRef(log);
      if (ref && !ref.isEnabled()) {
        ref.setEnabled(true);
        log("instant rotations put back on (left off by a run that didn't finish)");
      }
      save(false);
    }
  } catch (e) { /* no store */ }

  return {
    // hold it off for this module; a no-op outside blatant mode or when it's already held
    off(why) {
      if (G.holders[who] || !blatant()) return;
      const ref = moduleRef(log);
      if (!ref) return;
      try {
        G.holders[who] = true;
        save(true);
        if (!G.switched && ref.isEnabled()) {
          ref.setEnabled(false);
          G.switched = true;
          log(`instant rotations off for ${who} (${why}): now ${ref.isEnabled() ? "on" : "off"}`);
        } else log(`instant rotations held off for ${who} (${why})${G.switched ? "" : ", it was already off"}`);
      } catch (e) {
        log(`instant rotations couldn't be switched: ${e}`);
      }
    },
    // let go; back on once no module holds it, if we were the ones who switched it off
    restore(why) {
      if (!G.holders[who]) return;
      delete G.holders[who];
      save(false);
      // No Instant Rotations keeps it off the whole run: its own end puts it back (G.switched stays for that)
      if (Object.keys(G.holders).length || !G.switched || G.keepOffNow) return;
      const ref = moduleRef(log);
      if (!ref) return;
      try {
        ref.setEnabled(true);
        G.switched = false;
        log(`instant rotations back on after ${who} (${why}): now ${ref.isEnabled() ? "on" : "off"}`);
      } catch (e) {
        log(`instant rotations couldn't be switched back: ${e}`);
      }
    },
    held: () => !!G.holders[who],
  };
}

// blatant mode wants it on (user 11-22): while the macro runs blatant and no module holds it off, it's switched on if
// it was off, and that's remembered (forced) so it goes back off once the macro stops or blatant mode ends. a module
// holding it off always wins; letting go turns it back on as before. the governor calls this every tick (store: its
// script store, so a crash while forced switches it back off at the next load)
const FORCED_KEY = "instantRotationsForced";
G.keepOn = function keepOn(active, { log, store }) {
  if (G.forcedLoaded === undefined) {
    G.forcedLoaded = true;
    try {
      if (store.get(FORCED_KEY) && !active) {
        const ref = moduleRef(log);
        if (ref && ref.isEnabled()) ref.setEnabled(false);
        store.remove(FORCED_KEY);
        log("instant rotations back off (turned on for blatant mode by a run that didn't finish)");
      }
    } catch (e) { /* no store */ }
  }
  if (Object.keys(G.holders).length) return;
  const ref = moduleRef(log);
  if (!ref) return;
  try {
    if (active && !ref.isEnabled()) {
      ref.setEnabled(true);
      if (!G.forced) {
        G.forced = true;
        store.set(FORCED_KEY, "1");
        log("instant rotations on for blatant mode (it was off)");
      }
    } else if (!active && G.forced) {
      G.forced = false;
      store.remove(FORCED_KEY);
      if (ref.isEnabled()) ref.setEnabled(false);
      log("instant rotations back off (only on for blatant mode)");
    }
  } catch (e) {
    log(`instant rotations couldn't be switched: ${e}`);
  }
};

// No Instant Rotations (user 11-22, governor setting, off by default): in blatant mode it's kept off the whole run
// instead, switched off if it's on and back on once the macro stops or blatant mode ends, only if it was on before
// (ours, or a module's hold let go meanwhile). called every tick with keepOn, each for its own setting; a crash while
// off puts it back on at the next load
const OFF_KEY = "instantRotationsKeptOff";
G.keepOff = function keepOff(active, { log, store }) {
  if (G.offLoaded === undefined) {
    G.offLoaded = true;
    try {
      if (store.get(OFF_KEY) && !active) {
        const ref = moduleRef(log);
        if (ref && !ref.isEnabled()) ref.setEnabled(true);
        store.remove(OFF_KEY);
        log("instant rotations back on (kept off by a run that didn't finish)");
      }
    } catch (e) { /* no store */ }
  }
  G.keepOffNow = !!active;
  const ref = moduleRef(log);
  if (!ref) return;
  try {
    if (active && ref.isEnabled()) {
      ref.setEnabled(false);
      if (!G.forcedOff) {
        G.forcedOff = true;
        store.set(OFF_KEY, "1");
        log("instant rotations off for the whole run (No Instant Rotations)");
      }
    } else if (!active && (G.forcedOff || (G.switched && !Object.keys(G.holders).length))) {
      G.forcedOff = false;
      G.switched = false;
      store.remove(OFF_KEY);
      if (!ref.isEnabled()) ref.setEnabled(true);
      log("instant rotations back on (only kept off for the run)");
    }
  } catch (e) {
    log(`instant rotations couldn't be switched: ${e}`);
  }
};

module.exports = { createInstantRot };
