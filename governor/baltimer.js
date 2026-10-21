// bal respawn timer, ported from Mado's Nucleus Utilities (BalTimer + ChatLines) plus our own signals.
// states: unknown (fresh lobby, nothing seen) -> dead (a kill was seen, respawn shake 60s later) -> up (shake seen or
// our bal run saw him fighting). bal has no sign at a distance (boss bar names and particles never reach scripts, and
// the sidebar has no bal line), so a fresh lobby stays unknown until the first kill we see

const RESPAWN_MS = 60000;
// after the shake he grows for a while before the bal run will fight him; replaced by what runs measure
const GROW_MS_GUESS = 20000;
// the same kill can print its line more than once
const DEBOUNCE_MS = 5000;
const KILL_LINE = /looks weak and tired|retreats into the lava/i;
const SHAKE_LINE = /the ground starts to shake/i;
// mado's failsafe: the kill lines sometimes don't show but a topaz line does. "you placed the topaz crystal" is the
// nucleus placement, not a kill
const TOPAZ_LINE = /topaz crystal/i;
const PLACED_LINE = /you placed/i;
// mado's ChatLines: anything a player could type must never start the timer
const PLAYER_CHAT = /^(\[[^\]]{1,24}\]\s*)*[a-z0-9_]{3,16}:\s/i;
const CHANNEL_CHAT = /^(guild|party|officer|co-op)\s*>/i;
const DM_CHAT = /^(from|to)\b/i;

function isPlayerChat(line) {
  const s = line.trim();
  if (/^\[npc\]/i.test(s)) return false;
  return CHANNEL_CHAT.test(s) || DM_CHAT.test(s) || PLAYER_CHAT.test(s);
}

module.exports = function createBalTimer(log, opts = {}) {
  let state = "unknown";
  let killAt = 0;
  let upAt = 0;
  let shakeAt = 0;
  let growMs = opts.growMs || GROW_MS_GUESS;

  function kill(how, at = Date.now()) {
    if (state === "dead" && at - killAt < DEBOUNCE_MS) return;
    state = "dead";
    killAt = at;
    shakeAt = 0;
    log("BAL", `kill (${how}), respawn shake due in ${((killAt + RESPAWN_MS - Date.now()) / 1000).toFixed(0)}s`);
  }

  function up(how) {
    if (state === "up") return;
    state = "up";
    upAt = Date.now();
    log("BAL", `up (${how})`);
  }

  return {
    // chat is recorded on the network thread and fed here from the tick, color stripped
    onChat(line) {
      if (isPlayerChat(line)) return;
      if (KILL_LINE.test(line)) return kill(`"${line.trim()}"`);
      if (SHAKE_LINE.test(line)) {
        shakeAt = Date.now();
        // the shake is the respawn: measure how long after the kill it came, for the log
        if (state === "dead") log("BAL", `respawn shake ${((shakeAt - killAt) / 1000).toFixed(1)}s after the kill`);
        return up("ground shake");
      }
      if (TOPAZ_LINE.test(line) && !PLACED_LINE.test(line) && state !== "dead") kill(`topaz line "${line.trim()}"`);
    },

    // the bal run's steps: fighting means he's up, a claim means we killed him, going back to waiting after a fight
    // means someone else killed him before we shot
    onBalStep(step, prev) {
      if (step === "fight") up("bal run is fighting");
      else if (step === "grow") up("bal run sees him growing");
      // the run lets go of right click (disengage) as soon as he dies, before any loadout swap or the claim
      else if (step === "disengage") kill("our bal run saw him die");
      else if (step === "wait" && (prev === "fight" || prev === "grow")) kill("he died before we shot");
    },

    // the bal run waited this long from the shake to a fight: that's the growth time
    learnGrow(ms) {
      if (ms < 3000 || ms > 60000) return;
      growMs = growMs * 0.7 + ms * 0.3;
      log("BAL", `growth time now ~${(growMs / 1000).toFixed(1)}s`);
    },

    // the bal run found him dormant on his spawn block since `at`: he died at most 60s before that, so a kill at `at`
    // is the latest his respawn can be. a kill we already know about is better than that guess
    dormantSince(at) {
      if (state === "dead" && killAt > at - RESPAWN_MS) return;
      kill("dormant at his spawn, assuming the latest respawn", at);
    },

    shakeAt: () => shakeAt,
    state: () => state,

    // up, or his respawn shake is at most leadMs away (README: bal jumps the queue within 5s of spawning)
    due: (leadMs) => state === "up" || (state === "dead" && Date.now() >= killAt + RESPAWN_MS - leadMs),

    // when the bal run could start fighting: now for up/unknown, else kill + 60s + growth
    fightableAt() {
      if (state !== "dead") return Date.now();
      return killAt + RESPAWN_MS + growMs;
    },

    upForS: () => (state === "up" ? (Date.now() - upAt) / 1000 : 0),
    respawnLeftS: () => (state === "dead" ? (killAt + RESPAWN_MS - Date.now()) / 1000 : 0),

    describe() {
      if (state === "unknown") return "Bal ???";
      if (state === "up") return `Bal up ${((Date.now() - upAt) / 1000).toFixed(0)}s`;
      const left = killAt + RESPAWN_MS - Date.now();
      return left > 0 ? `Bal ${Math.ceil(left / 1000)}s` : `Bal due (+${Math.floor(-left / 1000)}s)`;
    },

    reset() {
      state = "unknown";
      killAt = 0;
      upAt = 0;
      shakeAt = 0;
    },
  };
};

module.exports.isPlayerChat = isPlayerChat;
module.exports.RESPAWN_MS = RESPAWN_MS;
