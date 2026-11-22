// credits nuc run loot to polinex's macro hud profit tracker: the loot bundle, claim costs, our bal pet, a divan's alloy
// rng meter share per run, bal shards, and profit per run plus a lifetime total kept in the script store
// util.formatNumber leaves negatives raw ("-742136.3455926849", 11-14)
const coins = (n) => `${n < 0 ? "-" : ""}${util.formatNumber(Math.abs(n))}`;
const BUNDLE_START = /CRYSTAL NUCLEUS LOOT BUNDLE/;
const BUNDLE_END = /^▬{20,}$/;
const LOOT_LINE = /^(.+?)(?: x([\d,]+))?$/;
const CRYSTAL_FOUND = /crystal found/i;
const CRYSTAL_NAME = /^(amethyst|sapphire|amber|jade|topaz) crystal$/i;
const CLAIM_COSTS = { amethyst: "JUNGLE_KEY", sapphire: "PRECURSOR_APPARATUS", amber: "GOBLIN_EGG" };
// hypixel added the rarity word ("[Lvl 1] §5§lEPIC §5Bal", 11-17): the old pattern missed every pet since
const BAL_PET = /has obtained (?:§.)*\[Lvl 1\] (?:§.)*(?:(?:EPIC|LEGENDARY) (?:§.)*)?§([56])Bal/;
const BAL_SHARD = /^You caught (?:a|x([\d,]+)) Bal Shards?!$/;
const METER_ITEM = { id: "DIVAN_ALLOY", name: "Divan's Alloy", runs: 909 };
const METER_PAID = /RNG METER! Reselected the Divan's Alloy for Crystal Nucleus RNG Meter/;
const ALLOY_FOUND = /^ALLOY! (?:\[[^\]]+\] )?(\S+) just found a Divan's Alloy!/;
// the reselect line came 11s after the bundle on 11-05, right behind our ALLOY! line
const METER_AFTER_FOUND_MS = 3000;
const METER_WAIT_MS = 60000;
const BOOK = /^Enchanted Book \((.+)\)$/;
// credited as coins at hypixel's npc sell price (items api, 11-17): the egg's bin often has no listings at all
const NPC_VALUE = { "Prehistoric Egg": 1000 };
const NPC_IDS = { PREHISTORIC_EGG: "Prehistoric Egg" };
// runs from before this lifetime (skyhanni's tracker, 11-17 17:41 cutoff), added once from a file only the owner's
// install has; priced like the tracker at the time of the import, waiting a while for prices to load
const HISTORY_FILE = "nuc_history.json";
const HISTORY_PRICE_WAIT_MS = 180000;
// the tracker adds an item it has no price for yet at 0 and prices it a moment later: a credit that added nothing is
// read again until its row has a price (11-18 03:22, 11-20 15:23: Quick Claw counted 0, ~72M short each)
const LATE_PRICE_MS = 120000;
const LATE_PRICE_EVERY_MS = 1000;

function createProfit(mac, log, active, store, opts = {}) {
  let bundle = null;
  let foundAt = 0;
  let trackerUsed = false;
  let unpricedCheck = null;
  const unpricedSeen = new Set();
  const runProfits = [];
  let alloyWait = null;
  let history = null;
  let historyFrom = 0;
  let latePrices = [];
  let latePriceAt = 0;
  const supported = typeof mac.addLoot === "function";
  if (!supported) log("LOOT", "this Polinex build has no macro profit API (addLoot): loot isn't tracked until you update");

  // costs since the last bundle are kept here, not read off the tracker: a new tracker session (a reload, or a stop
  // past polinex's 30s resume) mid-run starts at 0 and dropped them from the run (17:19 and 17:27 on 11-17)
  const saved = { earned: 0, runs: 0, meterValue: 0, runCosts: 0, runValue: 0 };
  try {
    Object.assign(saved, JSON.parse((store && store.get("lifetime")) || "{}"));
  } catch (e) {
    log("LOOT", `lifetime profit unreadable, starting over: ${e}`);
  }
  const save = () => store && store.set("lifetime", JSON.stringify(saved));
  if (!saved.imported && store && store.readJson) {
    try {
      history = store.readJson(HISTORY_FILE);
      historyFrom = Date.now();
    } catch (e) {
      log("LOOT", `${HISTORY_FILE} unreadable: ${e}`);
    }
  }

  const total = () => {
    const p = macro.profit();
    return p ? p.total : 0;
  };

  // what a credit added to the tracker, measured around it so a session change in between can't leak in
  function valued(fn) {
    const before = total();
    fn();
    const got = total() - before;
    saved.runValue += got;
    return got;
  }

  function credit(item, amount, why) {
    const got = valued(() => mac.addLoot(item, amount));
    log("LOOT", `+${amount} ${item} (${why})`);
    if (!(got > 0)) latePrices.push({ item, amount, run: saved.runs, until: Date.now() + LATE_PRICE_MS });
  }

  // the tracker names books by their enchant alone ("Lapidary I")
  const rowKey = (n) => String(n).replace(/§./g, "").replace(BOOK, "$1").toLowerCase();
  const rowFor = (p, item) => p.items.find((it) => it.id === item || rowKey(it.name) === rowKey(item));

  // a credit priced after the fact goes into its run if that's still open, else into the run it ended and the lifetime
  function checkLatePrices(p) {
    if (!latePrices.length || Date.now() - latePriceAt < LATE_PRICE_EVERY_MS) return;
    latePriceAt = Date.now();
    latePrices = latePrices.filter((c) => {
      const row = rowFor(p, c.item);
      const unit = row && row.count > 0 ? row.value / row.count : 0;
      if (!(unit > 0)) return Date.now() < c.until;
      const add = unit * c.amount;
      // finishRun counts the run, so a credit made under the current count is in a run not yet finished
      if (c.run === saved.runs) {
        saved.runValue += add;
        log("LOOT", `late price: ${c.amount} ${c.item} worth ${coins(add)}, added to this run`);
      } else {
        saved.earned += add;
        if (runProfits.length) runProfits[runProfits.length - 1] += add;
        log("LOOT", `late price: ${c.amount} ${c.item} worth ${coins(add)}, added to the last run (now ${runProfits.length ? coins(runProfits[runProfits.length - 1]) : "?"}); lifetime ${coins(saved.earned)} over ${saved.runs} run(s)`);
      }
      save();
      return false;
    });
  }

  function creditNpc(item, amount) {
    const value = NPC_VALUE[item] * amount;
    valued(() => mac.addCoins(value));
    log("LOOT", `+${amount} ${item} as ${coins(value)} coins (npc sell price)`);
  }

  function charge(id) {
    const price = skyblock.price(id);
    mac.addCoins(-price);
    saved.runCosts += price;
    save();
    log("LOOT", `-${coins(price)} coins for the ${id} used`);
  }

  // the tracker drops negative shares and loot, so the meter can't be taken back out, only topped up to a whole alloy
  function meterFraction() {
    const p = macro.profit();
    const row = p && p.items.find((it) => it.id === METER_ITEM.id);
    if (!row) return 0;
    const frac = row.count - Math.floor(row.count + 1e-6);
    return frac > 1e-6 ? frac : 0;
  }

  function meterShare() {
    valued(() => mac.addShare(METER_ITEM.id, 1 / METER_ITEM.runs));
    const value = skyblock.lowestBin(METER_ITEM.id) / METER_ITEM.runs;
    saved.meterValue += value;
    log("LOOT", `+1/${METER_ITEM.runs} ${METER_ITEM.name} RNG meter share (${value ? coins(value) : "price not loaded"}), ${(meterFraction() * METER_ITEM.runs).toFixed(0)}/${METER_ITEM.runs} on the meter this session`);
  }

  function meterPayout() {
    const frac = meterFraction();
    const price = skyblock.lowestBin(METER_ITEM.id);
    valued(() => (frac > 0 ? mac.addShare(METER_ITEM.id, 1 - frac) : mac.addLoot(METER_ITEM.id, 1)));
    // lifetime held every share since the last payout, earlier sessions too; the top-up only covered this one's
    const adjust = frac * price - saved.meterValue;
    saved.earned += adjust;
    saved.meterValue = 0;
    log("LOOT", `+1 ${METER_ITEM.name} through the RNG meter: topped up ${(frac * METER_ITEM.runs).toFixed(0)} share(s) to one alloy, lifetime ${coins(adjust)} for meter share before this session`);
  }

  function finishRun() {
    const made = saved.runValue - saved.runCosts;
    runProfits.push(made);
    saved.earned += made;
    saved.runs++;
    log("LOOT", `run profit ${coins(made)} (loot ${coins(saved.runValue)}, costs ${coins(saved.runCosts)}), ${runProfits.length} run(s) averaging ${coins(perRun())}; lifetime ${coins(saved.earned)} over ${saved.runs} run(s)`);
    saved.runValue = 0;
    saved.runCosts = 0;
    save();
  }

  function settleAlloy(meterPaid) {
    const amount = alloyWait.amount;
    alloyWait = null;
    if (meterPaid) {
      meterPayout();
      if (amount > 1) credit(METER_ITEM.name, amount - 1, "loot bundle");
    } else {
      credit(METER_ITEM.name, amount, "loot bundle, not from the meter");
      meterShare();
    }
    finishRun();
  }

  function readBundleLine(line) {
    if (BUNDLE_END.test(line)) {
      const alloy = bundle.get(METER_ITEM.name);
      for (const [item, amount] of bundle) {
        if (item === METER_ITEM.name) continue;
        if (NPC_VALUE[item]) creditNpc(item, amount);
        else credit(item, amount, "loot bundle");
      }
      unpricedCheck = [...bundle.keys()].filter((n) => n !== METER_ITEM.name && !NPC_VALUE[n]);
      bundle = null;
      if (!alloy) {
        meterShare();
        return finishRun();
      }
      alloyWait = { amount: alloy, until: Date.now() + METER_WAIT_MS };
      save();
      // the alloy is ours the moment the bundle lists it: Stop On Divan's Alloy hears it now, not when the item or the
      // ALLOY! line turns up (11-22 bug report: 100s later, a run and a half on)
      if (opts.onAlloy) opts.onAlloy(alloy);
      log("LOOT", `${METER_ITEM.name} in the bundle: waiting for the RNG meter line to tell a meter drop from a natural one`);
      return;
    }
    const m = LOOT_LINE.exec(line.replace(/^[^A-Za-z0-9]+/, ""));
    if (!m || m[1] === "REWARDS" || line.startsWith("[") || / Powder$/.test(m[1])) return;
    bundle.set(m[1], (bundle.get(m[1]) || 0) + (m[2] ? Number(m[2].replace(/,/g, "")) : 1));
  }

  // an item worth 0 (no price source, or a name addLoot couldn't turn into an id) silently undercounts the run
  function reportUnpriced(p, names) {
    const key = rowKey;
    const byName = new Map(p.items.map((it) => [key(it.name), it]));
    const wanted = new Set(names.map(key));
    for (const name of names) {
      const it = byName.get(key(name));
      const seen = it ? it.id : `?${name}`;
      if (unpricedSeen.has(seen) || (it && it.value > 0)) continue;
      unpricedSeen.add(seen);
      if (it) {
        log("LOOT", `UNPRICED ${name} (${it.id}) x${it.count} is worth 0 in the tracker`);
        continue;
      }
      const others = p.items.filter((x) => !wanted.has(key(x.name))).map((x) => `${x.name} (${x.id})`);
      log("LOOT", `UNPRICED ${name}: not in the tracker's item list by that name; unmatched there: ${others.join(", ") || "none"}`);
    }
  }

  function unitPrice(entry) {
    if (entry.value > 0) return { id: entry.ids[0], unit: entry.value };
    for (const id of entry.ids) {
      const unit = NPC_IDS[id] ? NPC_VALUE[NPC_IDS[id]] : id === METER_ITEM.id ? skyblock.lowestBin(id) : skyblock.price(id) || skyblock.lowestBin(id);
      if (unit > 0) return { id, unit };
    }
    return { id: entry.ids[0], unit: 0 };
  }

  function importHistory() {
    const h = history;
    if (h.player !== player.name()) {
      history = null;
      return log("LOOT", `${HISTORY_FILE} is ${h.player}'s history, not ${player.name()}'s: not added`);
    }
    const items = h.items.map((e) => ({ count: e.count, ...unitPrice(e) }));
    const costs = Object.entries(h.costs).map(([id, count]) => ({ id, count, unit: skyblock.price(id) }));
    const missing = [...items, ...costs].filter((x) => !(x.unit > 0)).map((x) => x.id);
    if (missing.length) {
      if (Date.now() - historyFrom < HISTORY_PRICE_WAIT_MS) return;
      history = null;
      return log("LOOT", `${HISTORY_FILE} not added: no price for ${missing.join(", ")} (give the item a "value" there)`);
    }
    const sum = (xs) => xs.reduce((a, x) => a + x.count * x.unit, 0);
    const loot = sum(items);
    const cost = sum(costs);
    saved.imported = { runs: h.runs, earned: loot - cost, loot, costs: cost, at: new Date().toISOString(), source: h.source };
    saved.earned += loot - cost;
    saved.runs += h.runs;
    save();
    history = null;
    for (const x of [...items].sort((a, b) => b.count * b.unit - a.count * a.unit)) log("LOOT", `history ${x.id} x${x.count} at ${coins(x.unit)} = ${coins(x.count * x.unit)}`);
    for (const x of costs) log("LOOT", `history cost ${x.id} x${x.count} at ${coins(x.unit)} = -${coins(x.count * x.unit)}`);
    log("LOOT", `history added: ${h.runs} run(s) from ${h.source}, ${coins(loot - cost)} (loot ${coins(loot)}, costs ${coins(cost)}); lifetime ${coins(saved.earned)} over ${saved.runs} run(s)`);
  }

  function perRun() {
    return runProfits.length ? runProfits.reduce((a, b) => a + b, 0) / runProfits.length : null;
  }

  return {
    tick() {
      if (!supported) return;
      if (alloyWait && Date.now() >= alloyWait.until) settleAlloy(false);
      if (history) importHistory();
      const p = macro.profit();
      if (!p) return;
      if (unpricedCheck) {
        reportUnpriced(p, unpricedCheck);
        unpricedCheck = null;
      }
      // the session average follows the tracker's session, like its own coins/hr
      checkLatePrices(p);
      const fresh = p.items.length === 0 && p.coins === 0;
      if (fresh && trackerUsed) runProfits.length = 0;
      trackerUsed = !fresh;
    },

    perRun,
    // an alloy waiting on the meter line is settled even while the run is paused or stopped
    waiting: () => !!alloyWait,
    lifetime: () => ({ earned: saved.earned, runs: saved.runs, perRun: saved.runs ? saved.earned / saved.runs : null }),

    onChat(raw, line) {
      if (!supported) return;
      const s = line.trim();
      if (alloyWait) {
        if (METER_PAID.test(s)) return void settleAlloy(true);
        const found = ALLOY_FOUND.exec(s);
        if (found && found[1] === player.name()) alloyWait.until = Math.min(alloyWait.until, Date.now() + METER_AFTER_FOUND_MS);
      }
      if (!active()) return;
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
      const shard = BAL_SHARD.exec(s);
      if (shard) {
        credit("Bal Shard", shard[1] ? Number(shard[1].replace(/,/g, "")) : 1, "Bal shards");
        unpricedCheck = ["Bal Shard"];
        return;
      }
      const pet = BAL_PET.exec(raw);
      if (pet && s.includes(`${player.name()} has obtained`)) credit(pet[1] === "6" ? "BAL;4" : "BAL;3", 1, "Bal pet");
    },
  };
}

module.exports = createProfit;
