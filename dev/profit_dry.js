// dry run of the governor's profit tracking (governor/profit.js): the nucleus loot bundle is credited to the macro
// profit tracker, keys / apparatus / eggs used on a claim are charged, our own bal pet is credited, the divan's alloy
// rng meter gets a share per run, bal shards are credited, skyhanni history is added once, and run profit is what each run's credits added minus its costs, kept across tracker
// sessions and reloads. usage: node profit_dry.js <governor/profit.js>
require("./fake_polinex");
const fs = require("fs");
let now = 1e6;
Date.now = () => now;
const RULE = "▬".repeat(40);
const ALLOY = 909000;
const PRICES = { JUNGLE_KEY: 2000, PRECURSOR_APPARATUS: 9000, GOBLIN_EGG: 1500 };
global.skyblock = { price: (id) => PRICES[id] || 0, lowestBin: (id) => (id === "DIVAN_ALLOY" ? ALLOY : 0) };
global.util = { formatNumber: (n) => Math.round(n).toLocaleString("en-US") };
global.player = { name: () => "Steve" };
const m = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(process.argv[2], "utf8"))(m, m.exports, () => ({}));
const createProfit = m.exports;

// a tracker like polinex's (probed 11-17): names resolve to ids, shares stack on one row, negative shares and loot are
// dropped, unknown names get no row here so the unpriced check can tell the two apart
const NAMES = {
  "Divan's Alloy": "DIVAN_ALLOY", Treasurite: "TREASURITE", "Jaded Gemstone": "JADED_GEM", "Fine Amber Gemstone": "FINE_AMBER_GEM",
  "Enchanted Book (Lapidary I)": "ENCHANTMENT_LAPIDARY_1", "Prehistoric Egg": "PREHISTORIC_EGG", "Ruby Crystal": "RUBY_CRYSTAL", "Quick Claw": "PET_ITEM_QUICK_CLAW",
};
const SHOWN = { DIVAN_ALLOY: "Divan's Alloy", TREASURITE: "Treasurite", JADED_GEM: "Jaded Gemstone", FINE_AMBER_GEM: "Fine Amber Gemstone", ENCHANTMENT_LAPIDARY_1: "Lapidary I", PREHISTORIC_EGG: "Prehistoric Egg", RUBY_CRYSTAL: "Ruby Crystal", PET_ITEM_QUICK_CLAW: "Quick Claw", "BAL;3": "Bal", "BAL;4": "Bal" };
const VALUE = { DIVAN_ALLOY: ALLOY, TREASURITE: 100, JADED_GEM: 5, FINE_AMBER_GEM: 1000, ENCHANTMENT_LAPIDARY_1: 200000, PREHISTORIC_EGG: 0, RUBY_CRYSTAL: 0, PET_ITEM_QUICK_CLAW: 0, "BAL;3": 50, "BAL;4": 80 };
const rows = new Map();
let trackerCoins = 0;
const credited = [];
const add = (item, n) => {
  if (n <= 0) return;
  const id = NAMES[item] || item;
  credited.push(`${item} x${n}`);
  if (id in VALUE) rows.set(id, (rows.get(id) || 0) + n);
};
const tracker = { addLoot: add, addShare: add, addCoins: (c) => (trackerCoins += c) };
const newSession = () => { rows.clear(); trackerCoins = 0; };
global.macro = {
  profit: () => {
    const items = [...rows].map(([id, count]) => ({ id, name: SHOWN[id], count, value: count * VALUE[id] }));
    return { items, coins: trackerCoins, total: trackerCoins + items.reduce((a, it) => a + it.value, 0) };
  },
};

const logs = [];
const log = (k, msg) => logs.push(`${k} ${msg}`);
const saved = new Map();
const store = { get: (k) => saved.get(k), set: (k, v) => saved.set(k, v) };
let on = true;
let p = createProfit(tracker, log, () => on, store);
const say = (raw) => p.onChat(raw, raw.replace(/§./g, ""));
const bundle = (lines) => { say("  CRYSTAL NUCLEUS LOOT BUNDLE"); for (const x of [" REWARDS", ...lines]) say(x); say(RULE); p.tick(); };
const claim = (name, gap = 500) => { say("✦ CRYSTAL FOUND"); now += gap; say(name); };
const alloyRow = () => +(rows.get("DIVAN_ALLOY") || 0).toFixed(6);
const ok = (name, cond, extra = "") => console.log(`${cond ? "OK " : "BAD"} ${name}${extra !== "" ? ` (${extra})` : ""}`);

p.tick();
// a claim: the found line, then the crystal's name within 2s charges what the claim used up
claim("Amethyst Crystal");
claim("Sapphire Crystal", 3000);
claim("Topaz Crystal");
console.log(`coins after claims: ${trackerCoins}`);
bundle(["Treasurite x12", "Jaded Gemstone x1,234", "Mithril Powder x2,500", "[MVP+] Someone: nice", "Fine Amber Gemstone", "Treasurite x3"]);
console.log(`loot after bundle 1: ${credited.filter((x) => !x.startsWith("DIVAN")).join(", ")}`);
bundle(["Treasurite x1"]);
console.log(`per run after 2 bundles: ${p.perRun()}`);

// 11-17: costs charged, then a reload and a new tracker session before the bundle; the run still pays for them
claim("Amethyst Crystal");
claim("Sapphire Crystal");
p = createProfit(tracker, log, () => on, store);
newSession();
p.tick();
bundle(["Treasurite x1"]);
ok("costs from before a reload and a new tracker session still come off the run", logs.some((x) => x.includes("run profit -9,900 (loot 1,100, costs 11,000)")));

// the tick after a bundle reports items the tracker values at 0 or can't find by name, each once; books match by enchant
bundle(["Treasurite x1", "Ruby Crystal", "Gold Essence x20", "Enchanted Book (Lapidary I)"]);
bundle(["Ruby Crystal", "Gold Essence x5"]);
console.log(logs.filter((x) => x.includes("UNPRICED")).join("\n"));

// the egg goes in as coins at its npc price, not as an item the tracker would price off an empty bin
const eggRow = credited.length;
bundle(["Prehistoric Egg x2"]);
ok("prehistoric egg credited as 2,000 coins at its npc price", logs.some((x) => x.includes("+2 Prehistoric Egg as 2,000 coins")) && !credited.slice(eggRow).some((x) => x.startsWith("Prehistoric")) && logs.some((x) => /run profit 3,000 \(loot 3,000/.test(x)));

// someone else's pet line, then ours (§6 = legendary)
say("§b[MVP+] Other §ehas obtained §6[Lvl 1] §6Bal§e!");
say("§aSteve §ehas obtained §6[Lvl 1] §5Bal§e!");
say("§aSteve §ehas obtained §6[Lvl 1] §6Bal§e!");
console.log(`pets credited: ${credited.filter((x) => x.startsWith("BAL;")).join(", ")}`);

// a new tracker session clears the session average; with the run off nothing is counted
newSession();
p.tick();
console.log(`per run after a tracker reset: ${p.perRun()}`);
on = false;
const before = credited.length;
bundle(["Treasurite x99"]);
console.log(`credited while off: ${credited.length - before}`);
on = true;

// rng meter: a 1/909 alloy share per run; a meter payout tops the shares up to one alloy (the tracker ignores
// negatives), a natural drop adds an alloy and keeps them; lifetime survives a reload
saved.clear();
newSession();
p = createProfit(tracker, log, () => on, store);
p.tick();
bundle(["Treasurite x2"]);
bundle(["Treasurite x1"]);
ok("meter: a share per run", alloyRow() === +(2 / 909).toFixed(6), alloyRow());
p = createProfit(tracker, log, () => on, store);
p.tick();
ok("meter: lifetime back after a reload", p.lifetime().runs === 2, p.lifetime().runs);
// tracker reset: the session's 2 shares are gone from it, lifetime still holds them
newSession();
p.tick();
bundle(["Enchanted Book (Lapidary I)"]);
const beforePayout = p.lifetime().earned;
// meter payout, paused when the reselect line comes (11-05)
bundle(["Divan's Alloy", "Treasurite x1"]);
ok("meter: alloy held back until the meter line", alloyRow() === +(1 / 909).toFixed(6), alloyRow());
on = false;
now += 11000;
say("ALLOY! [MVP+] Steve just found a Divan's Alloy!");
say("RNG METER! Reselected the Divan's Alloy for Crystal Nucleus RNG Meter! CLICK HERE to select a new drop!");
on = true;
ok("meter: payout tops up to exactly one alloy", alloyRow() === 1, alloyRow());
const payoutGain = p.lifetime().earned - beforePayout;
ok("meter: lifetime gains one alloy minus all meter shares since the last payout", Math.abs(payoutGain - (ALLOY + 100 - 3 * 1000)) < 1, payoutGain);
// natural drop: someone else's ALLOY! line doesn't cut the wait, ours does, no meter line comes
bundle(["Divan's Alloy"]);
say("ALLOY! [MVP++] Other just found a Divan's Alloy!");
now += 3000;
p.tick();
ok("meter: other player's alloy line ignored", alloyRow() === 1, alloyRow());
say("ALLOY! [MVP+] Steve just found a Divan's Alloy!");
now += 3100;
p.tick();
ok("meter: natural drop credits the alloy and keeps the meter", alloyRow() === +(2 + 1 / 909).toFixed(6), alloyRow());

// pets as hypixel sends them since 11-17, with the rarity word; bal shards off their own chat line
const petsBefore = credited.length;
say("§b[MVP§r§f+§r§b] Other§r§f §r§ehas obtained §r§a§r§7[Lvl 1] §6§lLEGENDARY §6Bal§r§e!");
say("§b[MVP§r§f+§r§b] Steve§r§f §r§ehas obtained §r§a§r§7[Lvl 1] §5§lEPIC §5Bal§r§e!");
say("§b[MVP§r§f+§r§b] Steve§r§f §r§ehas obtained §r§a§r§7[Lvl 1] §6§lLEGENDARY §6Bal§r§e!");
say("§aYou caught §7x2 §5Bal §aShards§a!");
say("§aYou caught a §5Bal §aShard!");
console.log(`rarity pets and shards credited: ${credited.slice(petsBefore).join(", ")}`);

// history: skyhanni's runs from before the lifetime, added once, priced at import, waiting for prices to load
const HISTORY = {
  player: "Steve", source: "skyhanni test", runs: 10,
  items: [{ ids: ["TREASURITE"], count: 50 }, { ids: ["DIVAN_ALLOY"], count: 1 }, { ids: ["PREHISTORIC_EGG"], count: 3 }, { ids: ["SHARD_BAL", "ATTRIBUTE_SHARD_DEEP_TECHNIQUE;1"], count: 4 }, { ids: ["BAL;4"], count: 1, value: 70000 }],
  costs: { JUNGLE_KEY: 10, PRECURSOR_APPARATUS: 10 },
};
const hstore = (file) => { const m = new Map(); return { m, get: (k) => m.get(k), set: (k, v) => m.set(k, v), readJson: (f) => (f === "nuc_history.json" ? file : null) }; };
const hs = hstore(HISTORY);
newSession();
p = createProfit(tracker, log, () => on, hs);
p.tick();
ok("history: waits while a price is missing", p.lifetime().runs === 0, p.lifetime().runs);
PRICES.TREASURITE = 100;
PRICES["ATTRIBUTE_SHARD_DEEP_TECHNIQUE;1"] = 500;
p.tick();
// 50*100 + 909000 + 3*1000 + 4*500 + 70000 - 10*(2000+9000)
ok("history: added once priced, the alt id and a file value used", p.lifetime().runs === 10 && p.lifetime().earned === 879000, `${p.lifetime().runs} ${p.lifetime().earned}`);
p = createProfit(tracker, log, () => on, hs);
p.tick();
ok("history: not added again after a reload", p.lifetime().runs === 10, p.lifetime().runs);
const other = hstore({ ...HISTORY, player: "Alex" });
p = createProfit(tracker, log, () => on, other);
p.tick();
ok("history: someone else's file isn't added", p.lifetime().runs === 0, p.lifetime().runs);
const unpriced = hstore({ ...HISTORY, items: [{ ids: ["NOTHING"], count: 1 }] });
p = createProfit(tracker, log, () => on, unpriced);
p.tick();
now += 180001;
p.tick();
ok("history: an item with no price after the wait stops the import", p.lifetime().runs === 0 && logs.some((x) => x.includes("not added: no price for NOTHING")), p.lifetime().runs);

// 11-18 03:22, 11-20 15:23: the tracker adds a Quick Claw it has no price for yet at 0 and prices it a moment later
const lateStore = new Map();
p = createProfit(tracker, log, () => on, { get: (k) => lateStore.get(k), set: (k, v) => lateStore.set(k, v) });
newSession();
p.tick();
bundle(["Treasurite x1", "Quick Claw"]);
const beforeLate = p.lifetime().earned;
VALUE.PET_ITEM_QUICK_CLAW = 70000000;
now += 1500;
p.tick();
ok("late price: a claw priced after its run is added to that run and the lifetime", p.lifetime().earned - beforeLate === 70000000 && logs.some((x) => x.includes("late price: 1 Quick Claw worth 70,000,000, added to the last run")), p.lifetime().earned - beforeLate);
p.tick();
now += 1500;
p.tick();
ok("late price: added once", p.lifetime().earned - beforeLate === 70000000, p.lifetime().earned - beforeLate);
VALUE.PET_ITEM_QUICK_CLAW = 0;
bundle(["Divan's Alloy", "Quick Claw"]);
VALUE.PET_ITEM_QUICK_CLAW = 70000000;
now += 1500;
p.tick();
ok("late price: priced while the alloy waits on the meter line goes into that run", logs.some((x) => x.includes("late price: 1 Quick Claw worth 70,000,000, added to this run")));
say("RNG METER! Reselected the Divan's Alloy for Crystal Nucleus RNG Meter!");
ok("late price: and that run's profit has it", /run profit 70,908,000 /.test(logs.filter((x) => x.includes("run profit")).pop()), logs.filter((x) => x.includes("run profit")).pop());
VALUE.PET_ITEM_QUICK_CLAW = 0;
bundle(["Quick Claw"]);
now += 120001;
p.tick();
p.tick();
ok("late price: never priced gives up after the wait, nothing added", !logs.slice(-3).some((x) => x.includes("late price")));

createProfit({}, log, () => true).onChat("✦ CRYSTAL FOUND", "✦ CRYSTAL FOUND");
console.log(logs.join("\n"));
