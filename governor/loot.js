const BUNDLE_START = /CRYSTAL NUCLEUS LOOT BUNDLE/;
const BUNDLE_END = /^▬{20,}$/;
const LOOT_LINE = /^(.+?)(?: x([\d,]+))?$/;
const CRYSTAL_FOUND = /crystal found/i;
const CRYSTAL_NAME = /^(amethyst|sapphire|amber|jade|topaz) crystal$/i;
const CLAIM_COSTS = { amethyst: "JUNGLE_KEY", sapphire: "PRECURSOR_APPARATUS", amber: "GOBLIN_EGG" };
const BAL_PET = /has obtained (?:§.)*\[Lvl 1\] (?:§.)*§([56])Bal/;

module.exports = function createLoot(mac, log, active) {
  let bundle = null;
  let foundAt = 0;
  let baseline = null;
  let trackerUsed = false;
  const runProfits = [];
  const supported = typeof mac.addLoot === "function";
  if (!supported) log("LOOT", "this Polinex build has no macro profit API (addLoot): loot isn't tracked until you update");

  function credit(item, amount, why) {
    mac.addLoot(item, amount);
    log("LOOT", `+${amount} ${item} (${why})`);
  }

  function charge(id) {
    const price = skyblock.price(id);
    mac.addCoins(-price);
    log("LOOT", `-${Math.round(price)} coins for the ${id} used`);
  }

  function readBundleLine(line) {
    if (BUNDLE_END.test(line)) {
      for (const [item, amount] of bundle) credit(item, amount, "loot bundle");
      bundle = null;
      const p = macro.profit();
      if (p && baseline !== null) {
        runProfits.push(p.total - baseline);
        log("LOOT", `run profit ${util.formatNumber(p.total - baseline)}, ${runProfits.length} run(s) averaging ${util.formatNumber(perRun())}`);
        baseline = p.total;
      }
      return;
    }
    const m = LOOT_LINE.exec(line.replace(/^[^A-Za-z0-9]+/, ""));
    if (!m || m[1] === "REWARDS" || line.startsWith("[") || / Powder$/.test(m[1])) return;
    bundle.set(m[1], (bundle.get(m[1]) || 0) + (m[2] ? Number(m[2].replace(/,/g, "")) : 1));
  }

  function perRun() {
    return runProfits.length ? runProfits.reduce((a, b) => a + b, 0) / runProfits.length : null;
  }

  return {
    tick() {
      if (!supported) return;
      const p = macro.profit();
      if (!p) return;
      const fresh = p.items.length === 0 && p.coins === 0;
      if (fresh && trackerUsed) runProfits.length = 0;
      trackerUsed = !fresh;
      if (baseline === null || fresh) baseline = p.total;
    },

    perRun,

    onChat(raw, line) {
      if (!supported || !active()) return;
      const s = line.trim();
      if (BUNDLE_START.test(s)) return void (bundle = new Map());
      if (bundle) return readBundleLine(s);
      if (CRYSTAL_FOUND.test(s)) return void (foundAt = Date.now());
      const crystal = CRYSTAL_NAME.exec(s);
      if (crystal && Date.now() - foundAt < 2000) {
        foundAt = 0;
        const cost = CLAIM_COSTS[crystal[1].toLowerCase()];
        if (cost) charge(cost);
        return;
      }
      const pet = BAL_PET.exec(raw);
      if (pet && s.includes(`${player.name()} has obtained`)) credit(pet[1] === "6" ? "BAL;4" : "BAL;3", 1, "Bal pet");
    },
  };
};
