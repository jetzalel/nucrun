// debug trace for mines of divan runs ("[MOD]"), plus the metal detector's reading and the jade hand-in
const createTracer = require("./tracer");

// the detector reading rides on hypixel's stat bar line, resent as overlay chat every few ticks
const TREASURE = /TREASURE:\s*([\d.,]+)\s*m/i;
// the line under "CRYSTAL FOUND", or the placing: either uses up the hand-ins, wherever it happened
const JADE_USED = /^Jade Crystal$|^\W*You placed the Jade Crystal!/i;

const r3 = (n) => (Math.round(n * 1000) / 1000).toFixed(3);

module.exports = function createDivanTracer() {
  const base = createTracer("[MOD]");
  let lastReadingLogged = null;
  // latest detector reading and when it arrived; written from whichever thread posts the event, read in tick
  let reading = null;
  let jadeUsedAt = 0;

  function onTreasureText(text) {
    const m = TREASURE.exec(text);
    if (!m) return false;
    const d = parseFloat(m[1].replace(/,/g, ""));
    if (!isNaN(d)) reading = { d, ms: Date.now() };
    return true;
  }

  return Object.assign({}, base, {
    start(name) {
      lastReadingLogged = null;
      base.start(name);
    },
    reading: () => reading,
    jadeUsedAt: () => jadeUsedAt,

    onTick() {
      base.onTick();
      if (!base.active()) return;
      if (reading && reading !== lastReadingLogged) {
        lastReadingLogged = reading;
        const p = player.pos();
        base.log("DETECTOR", `${reading.d}m at (${r3(p.x)},${r3(p.y)},${r3(p.z)})`);
      }
    },

    // network thread: only record here, the run reads it from tick
    onChat(message) {
      const text = util.stripColor(String(message || "")).trim();
      if (!text || onTreasureText(text)) return;
      if (JADE_USED.test(text)) jadeUsedAt = Date.now();
      base.onChat(message);
    },

    onActionBar(message) {
      onTreasureText(util.stripColor(String(message || "")));
    },
  });
};
