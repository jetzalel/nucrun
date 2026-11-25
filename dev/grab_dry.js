// dry run of a module's grab.js (sacks, then bazaar, then the native hotbar swap) with a fake inventory.
// usage: node grab_dry.js <grab.js> <sacks|buy|carried|coloured|ether|resume|screen|clickgui|stuckgui|movefail>
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const path = require("path");
const file = path.resolve(process.argv[2]);
const which = process.argv[3];

let now = 1_000_000;
Date.now = () => now;

const EGG = { name: "§fGoblin Egg", id: "GOBLIN_EGG", count: 1, lore: [] };
const YELLOW = { name: "§eYellow Goblin Egg", id: "GOBLIN_EGG_YELLOW", count: 3, lore: [] };
const AOTV = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID", count: 1, lore: [] };
const inv = new Array(36).fill(null);
inv[0] = AOTV;
inv[3] = { name: "Pickaxe", id: "PICK", count: 1, lore: [] };
let sackEggs = which === "sacks" ? 5 : 0;
if (["carried", "screen", "clickgui", "stuckgui", "movefail"].includes(which)) inv[20] = { ...EGG };
if (which === "coloured") inv[15] = { ...YELLOW };

let open = ["screen", "clickgui", "stuckgui"].includes(which), arrive = null, buyDone = null, moveDone = null;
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
  isGuiOpen: () => open,
  etherwarpSlot: () => 0,
  sendCommand: (c) => {
    commands.push(c);
    const m = /^gfs goblin_egg (\d+)$/.exec(c);
    if (m) gfsAt = now;
    if (m && sackEggs > 0) arrive = { at: now + 500, count: Math.min(sackEggs, +m[1]) };
    else if (m && which !== "silentsacks") sacksReply = now + 250;
  },
};
let buys = 0;
global.helper = {
  bazaarBuy: (cfg) => {
    logs.push(`BUY ${cfg.item} x${cfg.amount} max ${cfg.maxCost} (${now - gfsAt}ms after the gfs)`);
    // poor: the purse covers one, not more; broke: not even one
    const cant = (which === "poor" && cfg.amount > 1) || which === "broke";
    // mismatch: polinex's buyer backs out of the confirm screen the first time; mismatchall: every time
    buys++;
    const backs = (which === "mismatch" && buys === 1) || which === "mismatchall";
    const bad = cant || backs;
    const why = cant ? "[Bazaar] You cannot afford this!" : backs ? "Bazaar confirmation does not match 2 x Goblin Egg" : null;
    const h = { running: () => !buyDone, successful: () => !bad, error: () => why, bought: () => (bad ? 0 : cfg.amount), spent: () => (bad ? 0 : 1000 * cfg.amount), stop: () => {} };
    buyDone = { at: now + 2000, h, cfg };
    return h;
  },
};
global.inventory = {
  isOpen: () => (open && which === "screen") || (/^mismatch/.test(which) && !!buyDone),
  name: () => (/^mismatch/.test(which) && buyDone ? "Confirm Instant Buy" : ""),
  openItems: () => (/^mismatch/.test(which) && buyDone ? [{ slot: 13, name: "Goblin Egg", id: "GOBLIN_EGG", count: 1, lore: ["Amount: 1x", "Price: 1,000 coins"] }] : []),
  moveToHotbar: (from, slot, onDone) => {
    logs.push(`MOVE inventory ${from} -> hotbar ${slot} (open: ${open})`);
    if (moveDone || open || !inv[from] || which === "movefail") return onDone(false);
    moveDone = { at: now + 300, from, slot, onDone };
  },
  close: () => { logs.push("CLOSE inventory"); if (which !== "stuckgui") open = false; },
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
    if (moveDone && now >= moveDone.at) {
      const d = moveDone;
      moveDone = null;
      const old = inv[d.from];
      inv[d.from] = inv[d.slot];
      inv[d.slot] = old;
      d.onDone(true);
    }
    if (sacksReply && now >= sacksReply) { sacksReply = null; for (const h of handlers.chatReceive || []) h("§cYou have no Goblin Egg in your Sacks!"); }
    if (arrive && now >= arrive.at) { inv[freeSlot()] = { ...EGG, count: arrive.count }; sackEggs -= arrive.count; arrive = null; }
    if (buyDone && now >= buyDone.at) { if (buyDone.h.successful()) inv[freeSlot()] = { ...EGG, count: buyDone.cfg.amount }; const d = buyDone; buyDone = null; d.cfg.onDone(d.h); }
    res = g.tick();
  }
  return res;
}

const opts = { log: (k, m) => logs.push(`${k} ${m}`), item: { label: "Goblin Egg", id: "GOBLIN_EGG", name: "Goblin Egg" }, amount: 2, slot: which === "ether" ? 0 : 7 };
let g = createItemGrab(opts);
g.begin();
let res;
// helper: auto soulflow's bazaar opens under the fetch, which is dropped; helperflick: player notifier, gone in 0.2s
if (/^helper/.test(which)) {
  let busy = true;
  globalThis.__nucHelper = () => busy;
  inventory.isOpen = () => busy;
  const n = commands.length;
  for (let i = 0; i < 4; i++) { now += 50; g.tick(); }
  logs.push(`HELD ${commands.length - n} command(s) while the helper was up`);
  if (which === "helper") {
    g.stop();
    console.log(logs.join("\n"));
    process.exit(0);
  }
  busy = false;
}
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
