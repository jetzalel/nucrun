// debug trace for an area's runs, every line tagged (goblin "[GBH]", precursor "[PCR]", placer "[NUC]", divan "[MOD]")
const KEYS = [["forward", "W"], ["left", "A"], ["backward", "S"], ["right", "D"], ["jump", "J"], ["sneak", "N"], ["sprint", "R"]];
// hypixel resends the stat bar as overlay chat every few ticks
const OVERLAY_CHAT = /^[\d,]+\/[\d,]+ /;
const FULL_LINE_EVERY = 10;

const r3 = (n) => (Math.round(n * 1000) / 1000).toFixed(3);
const r1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
// the per-tick lines are most of latest.log; in the nuc_run bundle they only run with its Detailed Trace setting on
const detailed = () => !script.detailedTrace || script.detailedTrace();

module.exports = function createTracer(tag) {
  let label = null;
  let t0 = 0;
  let tickNo = 0;
  let lastLine = "";
  let linesSinceFull = 0;
  const recentChat = [];

  function log(kind, msg) {
    if (!label) return;
    script.log(`${tag} ${((Date.now() - t0) / 1000).toFixed(2)}s #${tickNo} ${kind} ${msg}`);
  }

  function traceTick() {
    const p = player.pos();
    const keys = KEYS.filter(([k]) => player.isKeyDown(k)).map(([, c]) => c).join("") || "-";
    const line = `pos=(${r3(p.x)},${r3(p.y)},${r3(p.z)}) look=${r1(player.yaw())}/${r1(player.pitch())} `
      + `mot=(${r3(player.motionX())},${r3(player.motionZ())}) ground=${player.onGround()} keys=${keys} held=${player.heldItemSlot()}`;
    // only log a tick when something moved, plus a reminder line now and then
    if (line === lastLine && ++linesSinceFull < FULL_LINE_EVERY) return;
    linesSinceFull = 0;
    lastLine = line;
    log("T", line);
  }

  return {
    start(name) {
      label = name;
      t0 = Date.now();
      lastLine = "";
      script.log(`${tag} ===== ${name} started =====`);
    },
    stop(reason) {
      if (!label) return;
      script.log(`${tag} ===== ${label} stopped after ${((Date.now() - t0) / 1000).toFixed(2)}s: ${reason} =====`);
      label = null;
    },
    active: () => label !== null,
    log,
    chatSince: (ms, re) => recentChat.find((c) => c.ms >= ms && re.test(c.text)) || null,

    onTick() {
      tickNo++;
      if (label && detailed()) traceTick();
    },

    // network thread: only record here, the run reads it from tick
    onChat(message) {
      const text = util.stripColor(String(message || "")).trim();
      if (!text || OVERLAY_CHAT.test(text)) return;
      recentChat.push({ ms: Date.now(), text });
      if (recentChat.length > 30) recentChat.shift();
      log("CHAT", JSON.stringify(text));
    },

    onDeath(message) {
      log("DEATH", JSON.stringify(String(message || "")));
    },
  };
};
