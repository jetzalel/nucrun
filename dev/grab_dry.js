// dry run of a module's grab.js (sacks, then bazaar, then the hotbar swap inside a menu) with a fake inventory.
// usage: node grab_dry.js <grab.js> <sacks|buy|carried|coloured|ether|nomenu|lateav|resume>
const fs = require("fs");
const path = require("path");
const file = path.resolve(process.argv[2]);
const which = process.argv[3];

let now = 1_000_000;
Date.now = () => now;

const EGG = { name: "§fGoblin Egg", id: "GOBLIN_EGG", count: 1, lore: [] };
const YELLOW = { name: "§eYellow Goblin Egg", id: "GOBLIN_EGG_YELLOW", count: 3, lore: [] };
const AOTV = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID", count: 1, lore: [] };
const MENU_SIZE = 54;

const inv = new Array(36).fill(null);
inv[0] = AOTV;
inv[3] = { name: "Pickaxe", id: "PICK", count: 1, lore: [] };
let sackEggs = which === "sacks" ? 5 : 0;
if (which === "carried" || which === "lateav") inv[20] = { ...EGG };
if (which === "coloured") inv[15] = { ...YELLOW };
const menuOpens = which !== "nomenu";

let open = false, opening = null, arrive = null, buyDone = null;
const logs = [];
const commands = [];
const freeSlot = () => [...Array.from({ length: 27 }, (_, i) => i + 9), ...Array.from({ length: 9 }, (_, i) => i)].find((s) => !inv[s]);
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.math = { randomInt: (a, b) => a };
const handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
let gfsAt = 0, sacksReply = null;
global.skyblock = { price: () => 1000 };
global.player = {
  itemInfo: (s) => inv[s],
  etherwarpSlot: () => 0,
  sendCommand: (c) => {
    commands.push(c);
    const m = /^gfs goblin_egg (\d+)$/.exec(c);
    if (m) gfsAt = now;
    if (m && sackEggs > 0) arrive = { at: now + 500, count: Math.min(sackEggs, +m[1]) };
    else if (m && which !== "silentsacks") sacksReply = now + 250;
    // lateav: the first /av is dropped (sent on the heels of /warp nucleus, 21:02:18)
    if (c === "av" && menuOpens && !(which === "lateav" && commands.filter((x) => x === "av").length === 1)) opening = now + 300;
  },
};
global.helper = {
  bazaarBuy: (cfg) => {
    logs.push(`BUY ${cfg.item} x${cfg.amount} max ${cfg.maxCost} (${now - gfsAt}ms after the gfs)`);
    const h = { running: () => !buyDone, successful: () => true, error: () => null, bought: () => cfg.amount, spent: () => 1000 * cfg.amount, stop: () => {} };
    buyDone = { at: now + 2000, h, cfg };
    return h;
  },
};
global.inventory = {
  isOpen: () => open,
  name: () => (open ? "Accessory Bag" : ""),
  items: () => inv.map((it, slot) => (it ? { slot, ...it } : null)).filter(Boolean),
  openItems: () => [{ slot: 0, name: "pane", id: "minecraft:black_stained_glass_pane", count: 1, lore: [] }, { slot: 49, name: "Close", id: "minecraft:barrier", count: 1, lore: [] }],
  clickSlot: (slot, button, action) => {
    const invSlot = slot >= MENU_SIZE + 27 ? slot - MENU_SIZE - 27 : slot - MENU_SIZE + 9;
    logs.push(`CLICK menu ${slot} (inv ${invSlot}) ${action} ${button}`);
    const a = inv[invSlot];
    inv[invSlot] = inv[button];
    inv[button] = a;
  },
  close: () => { open = false; },
};

const { createItemGrab } = (() => {
  const mod = { exports: {} };
  new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(mod, mod.exports, () => ({}));
  return mod.exports;
})();

function pump(g) {
  let res = null;
  for (let i = 0; i < 2000 && !res; i++) {
    now += 50;
    if (opening && now >= opening) { open = true; opening = null; }
    if (sacksReply && now >= sacksReply) { sacksReply = null; for (const h of handlers.chatReceive || []) h("§cYou have no Goblin Egg in your Sacks!"); }
    if (arrive && now >= arrive.at) { inv[freeSlot()] = { ...EGG, count: arrive.count }; sackEggs -= arrive.count; arrive = null; }
    if (buyDone && now >= buyDone.at) { inv[freeSlot()] = { ...EGG, count: buyDone.cfg.amount }; const d = buyDone; buyDone = null; d.cfg.onDone(d.h); }
    res = g.tick();
  }
  return res;
}

const opts = { log: (k, m) => logs.push(`${k} ${m}`), item: { label: "Goblin Egg", id: "GOBLIN_EGG", name: "Goblin Egg" }, amount: 2, slot: which === "ether" ? 0 : 7, menu: "/av" };
let g = createItemGrab(opts);
g.begin();
let res;
if (which === "resume") {
  // the run is dropped mid-buy (a helper paused the macro), then started again
  for (let i = 0; i < 100 && !buyDone; i++) { now += 50; g.tick(); }
  g.stop();
  logs.push("-- run dropped, started again --");
  g = createItemGrab(opts);
  g.begin();
}
res = pump(g);
g.stop();
for (const l of logs) console.log(l);
const eggs = inv.map((it, s) => (it && it.id === "GOBLIN_EGG" ? `${s}:${it.count}` : null)).filter(Boolean);
console.log(`commands: ${commands.join(" | ")}`);
console.log(`eggs at: ${eggs.join(", ") || "none"}`);
console.log(`slot 0: ${inv[0] ? inv[0].id : "empty"}`);
console.log(`gui open at end: ${open}`);
console.log(`==> ${which}: ${JSON.stringify(res)}`);
