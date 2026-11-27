// bal respawn timer, ported from Mado's Nucleus Utilities (BalTimer + ChatLines) plus our own signals.
// states: unknown (fresh lobby, nothing seen) -> dead (a kill was seen, respawn ~60s later) -> up (shake seen, or
// our bal run saw him growing or fighting). bal has no sign at a distance (boss bar names and particles never reach scripts, and
// the sidebar has no bal line), so a fresh lobby stays unknown until the first kill we see

// kill to the start of his growth; replaced by what the bal run measures
const RESPAWN_MS = 60000;
// 25 size steps at about 1s each; replaced by what runs measure
const GROW_MS_GUESS = 25000;
// the same kill can print its line more than once
const DEBOUNCE_MS = 5000;
const KILL_LINE = /looks weak and tired|retreats into the lava/i;
const SHAKE_LINE = /the ground starts to shake/i;
// a dud shake (no bal) is followed by the real one 15-100s later, ~40s typically (2026-10-20..25 logs)
const DUD_NEXT_MS = 45000;
// mado's failsafe: the kill lines sometimes don't show but a topaz line does. "you placed the topaz crystal" is the
// nucleus placement, not a kill
const TOPAZ_LINE = /topaz crystal/i;
const PLACED_LINE = /you placed/i;
// mado's ChatLines: anything a player could type must never start the timer
const PLAYER_CHAT = /^(\[[^\]]{1,24}\]\s*)*[a-z0-9_]{3,16}:\s/i;
const CHANNEL_CHAT = /^(guild|party|officer|co-op)\s*>/i;
const DM_CHAT = /^(from|to)\b/i;
// a lobby where other players keep killing him: they finish a grown bal in a median 38s (18s at the quick quarter,
// 11-04 logs). this many kills not ours within the window turn it on
const CONTEST_KILLS = 2;
const CONTEST_EARLY_MS = 5000;
const CONTEST_WINDOW_MS = 20 * 60 * 1000;
// one kill by others this close to when he was due grown is enough: they're waiting on him (11-26 00:18: died 4s after
// he was due; the lobby only counted as contested 4 min later, after the next one went to them as well)
const CONTEST_FAST_MS = 10000;
const CONTEST_FAST_EARLY_MS = 5000;
// dormant on arrival in a contested lobby: date the kill this much after the earliest it can have been, so the next
// visit comes early (waiting at the ledge) rather than late (him dead again)
const CONTEST_DORMANT_SLACK_MS = 5000;
// from those same kills: on the ledge later than this past his growth, he's most likely dead again; the next chance
// is a median kill and a respawn after that
const CONTEST_QUICK_KILL_MS = 18000;
const CONTEST_MEDIAN_KILL_MS = 38000;
const LOBBY_KILLS_TO_TRUST = 3;
const SAVED_KILLS_TO_TRUST = 5;
const SAVED_KILLS_KEPT = 40;

function isPlayerChat(line) {
  const s = line.trim();
  if (/^\[npc\]/i.test(s)) return false;
  return CHANNEL_CHAT.test(s) || DM_CHAT.test(s) || PLAYER_CHAT.test(s);
}

// the server's tps on his kill and up lines (user's theory: it dips while he's fought)
const tpsNote = () => (typeof client !== "undefined" && client.tps ? `, tps ${Number(client.tps()).toFixed(1)}` : "");

module.exports = function createBalTimer(log, opts = {}) {
  let state = "unknown";
  let killAt = 0;
  let upAt = 0;
  let shakeAt = 0;
  let growMs = opts.growMs || GROW_MS_GUESS;
  let respawnMs = RESPAWN_MS;
  // when he's grown, while up; 0 when he's already out (or nothing said)
  let fullAt = 0;
  // the kill time is a real reading, not the latest-possible bound from finding him dormant
  let killExact = false;
  // the dud shake that put him back to dead, 0 otherwise
  let dudAt = 0;
  // when kills by someone else were seen (shrinking or dormant on arrival, died before we shot, kill not credited)
  let others = [];
  let fast = [];
  let contestedLogged = false;
  let lobbyKills = [];
  const store = opts.store || null;
  let savedKills = (() => {
    try {
      return JSON.parse((store && store.get("otherKillsAfterGrown")) || "[]");
    } catch (e) {
      return [];
    }
  })();

  function quantile(xs, q) {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.round(q * (s.length - 1)))];
  }

  function killSpeed() {
    const xs = lobbyKills.length >= LOBBY_KILLS_TO_TRUST ? lobbyKills : savedKills.length >= SAVED_KILLS_TO_TRUST ? savedKills : null;
    if (!xs) return { quick: CONTEST_QUICK_KILL_MS, median: CONTEST_MEDIAN_KILL_MS, from: "default" };
    return { quick: quantile(xs, 0.25), median: quantile(xs, 0.5), from: xs === lobbyKills ? `this lobby, ${xs.length} kills` : `saved, ${xs.length} kills` };
  }

  function learnOtherKill(at) {
    if (state !== "up" || !fullAt || at <= fullAt) return;
    const ms = at - fullAt;
    lobbyKills.push(ms);
    savedKills = [...savedKills, ms].slice(-SAVED_KILLS_KEPT);
    if (store) store.set("otherKillsAfterGrown", JSON.stringify(savedKills));
    const k = killSpeed();
    log("BAL", `others killed him ${(ms / 1000).toFixed(1)}s after he was grown; kill speed now quick ~${(k.quick / 1000).toFixed(0)}s, typical ~${(k.median / 1000).toFixed(0)}s (${k.from})`);
  }

  function contested() {
    others = others.filter((t) => Date.now() - t < CONTEST_WINDOW_MS);
    fast = fast.filter((t) => Date.now() - t < CONTEST_WINDOW_MS);
    const on = others.length >= CONTEST_KILLS || fast.length > 0;
    if (on !== contestedLogged) {
      contestedLogged = on;
      const why = others.length >= CONTEST_KILLS ? `${others.length} kills by other players in ${CONTEST_WINDOW_MS / 60000} min` : "a kill by other players as soon as he was grown";
      log("BAL", on ? `${why}: contested lobby, aiming to be at his ledge just before he's grown` : "no recent kills by other players: aiming for when he's grown again");
    }
    return on;
  }

  function missWindow() {
    if (!contested() || state === "unknown") return null;
    const grownAt = state === "up" ? fullAt || upAt + growMs : killAt + respawnMs + growMs;
    const k = killSpeed();
    const missAt = grownAt + k.quick;
    return { missAt, nextAt: grownAt + k.median + respawnMs + growMs - CONTEST_EARLY_MS };
  }

  function nextChanceAfterMiss() {
    const w = missWindow();
    if (!w || Date.now() <= w.missAt) return 0;
    let next = w.nextAt;
    while (next < Date.now()) next += killSpeed().median + respawnMs + growMs;
    return next;
  }

  // when he was, or was due to be, grown; 0 when there's nothing to go by
  function grownDue() {
    if (state === "up") return fullAt || upAt;
    return state === "dead" && killAt ? killAt + respawnMs + growMs : 0;
  }

  function otherKill(at = Date.now()) {
    const due = grownDue();
    if (due && at >= due - CONTEST_FAST_EARLY_MS && at <= due + CONTEST_FAST_MS) {
      fast.push(Date.now());
      log("BAL", `others killed him ${((at - due) / 1000).toFixed(0)}s from when he was due grown`);
    }
    others.push(Date.now());
    learnOtherKill(at);
    contested();
  }

  function kill(how, at = Date.now(), exact = true) {
    if (state === "dead" && Math.abs(at - killAt) < DEBOUNCE_MS) return;
    state = "dead";
    killAt = at;
    killExact = exact;
    shakeAt = 0;
    fullAt = 0;
    dudAt = 0;
    log("BAL", `kill (${how}), respawn due in ${((killAt + respawnMs - Date.now()) / 1000).toFixed(0)}s${tpsNote()}`);
  }

  function learnRespawn(ms, what) {
    const learnt = killExact && ms >= 40000 && ms <= 100000;
    if (learnt) respawnMs = respawnMs * 0.7 + ms * 0.3;
    log("BAL", `${what} ${(ms / 1000).toFixed(1)}s after the kill${learnt ? `, respawn delay now ~${(respawnMs / 1000).toFixed(1)}s` : ""}`);
  }

  function up(how, full = 0) {
    if (full) fullAt = full;
    if (state === "up") return;
    state = "up";
    upAt = Date.now();
    log("BAL", `up (${how})${tpsNote()}`);
  }

  return {
    // chat is recorded on the network thread and fed here from the tick, color stripped
    onChat(line) {
      if (isPlayerChat(line)) return;
      if (KILL_LINE.test(line)) return kill(`"${line.trim()}"`);
      if (SHAKE_LINE.test(line)) {
        shakeAt = Date.now();
        // the shake is the respawn: measure how long after the kill it came, for the log
        if (state === "dead" && dudAt) log("BAL", `shake again ${((shakeAt - dudAt) / 1000).toFixed(1)}s after the dud`);
        else if (state === "dead") learnRespawn(shakeAt - killAt, "respawn shake");
        return up("ground shake", shakeAt + growMs);
      }
      if (TOPAZ_LINE.test(line) && !PLACED_LINE.test(line) && state !== "dead") kill(`topaz line "${line.trim()}"`);
    },

    // the bal run's steps: fighting means he's up, a claim means we killed him, going back to waiting after a fight
    // means someone else killed him before we shot
    onBalStep(step, prev) {
      if (step === "fight") up("bal run is fighting");
      // the run lets go of right click (disengage) as soon as he dies, before any loadout swap or the claim
      else if (step === "disengage") kill("our bal run saw him die");
      else if (step === "wait" && prev === "fight") {
        otherKill();
        kill("he died before we shot");
      }
      // the claim said someone else did the damage ("haven't earned this crystal") and the run went back to wait
      else if (step === "fightLoadout" && prev === "claim") otherKill();
    },

    // the bal run's reading of his hp on the spawn block (bal_starter readPhase)
    onBalSignal(sig) {
      if (sig.bal === "grow") {
        // his growth started at startAt: with a kill we really saw, that's the respawn delay
        if (state === "dead") learnRespawn(sig.startAt - killAt, "growing");
        if (!fullAt && sig.fullAt - sig.startAt >= 3000) growMs = growMs * 0.7 + (sig.fullAt - sig.startAt) * 0.3;
        return up(`growing, full in ${Math.max(0, (sig.fullAt - Date.now()) / 1000).toFixed(0)}s`, sig.fullAt);
      }
      if (sig.bal === "dead") {
        otherKill(sig.killAt);
        return kill("seen shrinking", sig.killAt);
      }
      // he never came out of that shake: back to waiting for the next one, timed like a respawn due then
      if (sig.bal === "dud") {
        state = "dead";
        dudAt = sig.shakeAt;
        killAt = sig.shakeAt + DUD_NEXT_MS - respawnMs;
        killExact = false;
        shakeAt = 0;
        fullAt = 0;
        log("BAL", `dud shake, the next one due in ~${((killAt + respawnMs - Date.now()) / 1000).toFixed(0)}s`);
        return;
      }
      // dormant when we got there: he died between a respawn ago and killBy. a kill we already know of that fits beats
      // the guess; otherwise the middle of that window (the latest would leave a bal about to grow)
      if (sig.bal === "dormant") {
        const earliest = Date.now() - respawnMs;
        if (state === "dead" && killAt <= sig.killBy + DEBOUNCE_MS && killAt > earliest) return;
        otherKill();
        if (contested()) return kill("dormant on arrival, near the earliest he can have died (contested lobby)", Math.min(sig.killBy, earliest + CONTEST_DORMANT_SLACK_MS), false);
        kill("dormant on arrival, middle of when he can have died", (earliest + sig.killBy) / 2, false);
      }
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
      if (state === "dead" && killAt > at - respawnMs) return;
      kill("dormant at his spawn, assuming the latest respawn", at, false);
    },

    shakeAt: () => shakeAt,
    state: () => state,

    // up, or his respawn shake is at most leadMs away (README: bal jumps the queue within 5s of spawning)
    due: (leadMs) => state === "up" || (state === "dead" && Date.now() >= killAt + respawnMs - leadMs),

    // when the bal run could start fighting: when he's grown while up, now when unknown, else kill + respawn + growth
    fightableAt() {
      if (state === "up") return Math.max(Date.now(), fullAt);
      if (state !== "dead") return Date.now();
      return killAt + respawnMs + growMs - (contested() ? CONTEST_EARLY_MS : 0);
    },

    contested,

    missWindow,

    upForS: () => (state === "up" ? (Date.now() - upAt) / 1000 : 0),
    growLeftS: () => (state === "up" ? Math.max(0, (fullAt - Date.now()) / 1000) : 0),
    growS: () => growMs / 1000,
    respawnLeftS: () => (state === "dead" ? (killAt + respawnMs - Date.now()) / 1000 : 0),

    describe() {
      if (state === "unknown") return "Bal ???";
      if (state === "up") return fullAt > Date.now() ? `Bal grown in ${Math.ceil((fullAt - Date.now()) / 1000)}s` : `Bal up ${((Date.now() - upAt) / 1000).toFixed(0)}s`;
      const left = killAt + respawnMs - Date.now();
      if (left > 0) return `Bal ${Math.ceil(left / 1000)}s`;
      const next = nextChanceAfterMiss();
      return next ? `Bal ~${Math.ceil((next - Date.now()) / 1000)}s (likely killed)` : `Bal due (+${Math.floor(-left / 1000)}s)`;
    },

    reset() {
      state = "unknown";
      killAt = 0;
      upAt = 0;
      shakeAt = 0;
      fullAt = 0;
      killExact = false;
      dudAt = 0;
      others = [];
      fast = [];
      contestedLogged = false;
      lobbyKills = [];
    },

    // kept across a script reload, which otherwise leaves him unknown (11-20: 57-88s waited at his ledge per reload)
    snapshot: () => ({ state, killAt, upAt, shakeAt, fullAt, killExact, dudAt, others: others.slice(), fast: fast.slice(), lobbyKills: lobbyKills.slice(), growMs, respawnMs }),
    restore(snap) {
      if (!snap || !["dead", "up"].includes(snap.state)) return false;
      const num = (v, d) => (typeof v === "number" && isFinite(v) ? v : d);
      state = snap.state;
      killAt = num(snap.killAt, 0);
      upAt = num(snap.upAt, 0);
      shakeAt = num(snap.shakeAt, 0);
      fullAt = num(snap.fullAt, 0);
      killExact = !!snap.killExact;
      dudAt = num(snap.dudAt, 0);
      growMs = num(snap.growMs, growMs);
      respawnMs = num(snap.respawnMs, respawnMs);
      others = Array.isArray(snap.others) ? snap.others.slice() : [];
      fast = Array.isArray(snap.fast) ? snap.fast.slice() : [];
      lobbyKills = Array.isArray(snap.lobbyKills) ? snap.lobbyKills.slice() : [];
      return true;
    },
  };
};

module.exports.isPlayerChat = isPlayerChat;
module.exports.RESPAWN_MS = RESPAWN_MS;
