// debug trace for mines of divan runs; grep latest.log for "[MOD]"
const KEYS = [["forward", "W"], ["left", "A"], ["backward", "S"], ["right", "D"], ["jump", "J"], ["sneak", "N"], ["sprint", "R"]];
// hypixel resends the stat bar as overlay chat every few ticks; the detector reading rides on the same line
const OVERLAY_CHAT = /^[\d,]+\/[\d,]+ /;
const TREASURE = /TREASURE:\s*([\d.,]+)\s*m/i;
const FULL_LINE_EVERY = 10;
// the line under "CRYSTAL FOUND", or the placing: either uses up the hand-ins, wherever it happened
const JADE_USED = /^Jade Crystal$|^\W*You placed the Jade Crystal!/i;

const r3 = (n) => (Math.round(n * 1000) / 1000).toFixed(3);
const r1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
// the per-tick lines are most of latest.log; in the nuc_run bundle they only run with its Detailed Trace setting on
const detailed = () => !script.detailedTrace || script.detailedTrace();

module.exports = function createTracer() {
  let label = null;
  let t0 = 0;
  let tickNo = 0;
  let lastLine = "";
  let linesSinceFull = 0;
  let lastReadingLogged = null;
  const recentChat = [];
  // latest detector reading and when it arrived; written from whichever thread posts the event, read in tick
  let reading = null;
  let jadeUsedAt = 0;

  function log(kind, msg) {
    if (!label) return;
    script.log(`[MOD] ${((Date.now() - t0) / 1000).toFixed(2)}s #${tickNo} ${kind} ${msg}`);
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

  function onTreasureText(text) {
    const m = TREASURE.exec(text);
    if (!m) return false;
    const d = parseFloat(m[1].replace(/,/g, ""));
    if (!isNaN(d)) reading = { d, ms: Date.now() };
    return true;
  }

  return {
    start(name) {
      label = name;
      t0 = Date.now();
      lastLine = "";
      lastReadingLogged = null;
      script.log(`[MOD] ===== ${name} started =====`);
    },
    stop(reason) {
      if (!label) return;
      script.log(`[MOD] ===== ${label} stopped after ${((Date.now() - t0) / 1000).toFixed(2)}s: ${reason} =====`);
      label = null;
    },
    active: () => label !== null,
    log,
    chatSince: (ms, re) => recentChat.find((c) => c.ms >= ms && re.test(c.text)) || null,
    reading: () => reading,
    jadeUsedAt: () => jadeUsedAt,

    onTick() {
      tickNo++;
      if (!label) return;
      if (detailed()) traceTick();
      if (reading && reading !== lastReadingLogged) {
        lastReadingLogged = reading;
        const p = player.pos();
        log("DETECTOR", `${reading.d}m at (${r3(p.x)},${r3(p.y)},${r3(p.z)})`);
      }
    },

    // network thread: only record here, the run reads it from tick
    onChat(message) {
      const text = util.stripColor(String(message || "")).trim();
      if (!text) return;
      if (onTreasureText(text) || OVERLAY_CHAT.test(text)) return;
      if (JADE_USED.test(text)) jadeUsedAt = Date.now();
      recentChat.push({ ms: Date.now(), text });
      if (recentChat.length > 30) recentChat.shift();
      log("CHAT", JSON.stringify(text));
    },

    onActionBar(message) {
      onTreasureText(util.stripColor(String(message || "")));
    },

    onDeath(message) {
      log("DEATH", JSON.stringify(String(message || "")));
    },
  };
};
