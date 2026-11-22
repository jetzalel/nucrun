// polinex's Instant Rotations, switched off while a module needs smooth aim and back on after (user 11-22): bal once
// it reaches him, jungle once it's in the temple's no-ability zone. only in blatant mode (governor's Blatant Etherwarp,
// read through globalThis.__nucBlatant), so standalone modules never touch it. it's a toggle module of its own
// (polinex/config.json), so module.get finds it. shared, identical in every module that has it: one state for the
// whole script, so two modules holding it off keep it off until both let go, and only what we switched goes back.
// a run that ends without letting go (reload, crash) leaves its store key; the next load switches it back on
const NAME = "Instant Rotations";
const G = globalThis.__nucInstantRot || (globalThis.__nucInstantRot = { ref: undefined, holders: {}, switched: false });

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
      if (Object.keys(G.holders).length || !G.switched) return;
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

module.exports = { createInstantRot };
