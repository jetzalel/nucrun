// dry run of storage.js (taking the divan tools out of /ec and /bp) with a fake inventory and fake storage menus.
// usage: node storage_dry.js <storage.js> <spread|full|none|have|unread>
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const path = require("path");
const file = path.resolve(process.argv[2]);
const which = process.argv[3];

let now = 1_000_000;
Date.now = () => now;

const tool = (label, id) => ({ name: `§9Scavenged ${label}`, id, count: 1, lore: [] });
const LAPIS = tool("Lapis Sword", "DWARVEN_LAPIS_SWORD");
const GOLD = tool("Golden Hammer", "DWARVEN_GOLD_HAMMER");
const DIAMOND = tool("Diamond Axe", "DWARVEN_DIAMOND_AXE");
const EMERALD = tool("Emerald Hammer", "DWARVEN_EMERALD_HAMMER");
const JUNK = { name: "Cobblestone", id: "COBBLESTONE", count: 64, lore: [] };

// title, size, contents by slot (storage starts at 9, under hypixel's navigation row); `listsEmpty` = openItems
// reports the empty slots too
const STORAGES = {
  "ec 5": { title: "Ender Chest (5/9)", size: 54, listsEmpty: true, items: { 13: { ...JUNK }, 10: { ...LAPIS }, 20: { ...GOLD } } },
  "ec 6": { title: "Ender Chest (6/9)", size: 54, listsEmpty: false, items: { 9: { ...JUNK } } },
  "bp 1": { title: "Greater Backpack (Slot #1)", size: 45, listsEmpty: false, items: { 9: { ...DIAMOND }, 12: { ...LAPIS }, 30: { ...EMERALD } } },
  "bp 2": { title: "Greater Backpack (Slot #2)", size: 45, listsEmpty: false, items: {} },
};
let list = ["ec 5", "ec 6", "bp 1"];
const inv = new Array(36).fill(null);
inv[0] = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID", count: 1, lore: [] };
if (which === "full") for (let i = 1; i < 36; i++) if (i !== 20) inv[i] = { ...JUNK };
if (which === "none") list = ["ec 6", "bp 2"];
if (which === "have") inv[5] = { ...DIAMOND };
if (which === "unread") list = ["bp 7", "ec 6"];

let open = null, opening = null;
const logs = [];
const commands = [];
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.math = { randomInt: (a, b) => a };
global.player = {
  itemInfo: (s) => inv[s],
  sendCommand: (c) => { commands.push(c); if (STORAGES[c]) opening = { c, at: now + 300 }; },
};
global.inventory = {
  freeSlots: () => inv.filter((x) => !x).length,
  items: () => inv.map((it, slot) => (it ? { slot, ...it } : null)).filter(Boolean),
  isOpen: () => !!open,
  name: () => (open ? STORAGES[open].title : ""),
  openItems: () => {
    const st = STORAGES[open];
    const out = [];
    for (let s = 0; s < st.size; s++) {
      // the navigation row: buttons with gaps at 2-4 (as on a real /ec page)
      if (s < 9) { if (s < 2 || s > 4) out.push({ slot: s, name: "Next Page", id: "minecraft:arrow", count: 1, lore: [] }); else if (st.listsEmpty) out.push({ slot: s, name: "", id: "", count: 0, lore: [] }); continue; }
      const it = st.items[s];
      if (it) out.push({ slot: s, ...it });
      else if (st.listsEmpty) out.push({ slot: s, name: "", id: "", count: 0, lore: [] });
    }
    return out;
  },
  clickSlot: (slot, button, action) => {
    const st = STORAGES[open];
    const it = st.items[slot];
    if (action !== "QUICK_MOVE" || !it) return;
    let to = -1;
    for (const s of [...Array.from({ length: 27 }, (_, i) => i + 9), ...Array.from({ length: 9 }, (_, i) => i)]) if (!inv[s]) { to = s; break; }
    logs.push(`CLICK ${open} slot ${slot} -> ${to < 0 ? "no room" : `inv ${to}`}`);
    if (to < 0) return;
    inv[to] = it;
    delete st.items[slot];
  },
  close: () => { open = null; },
};

const { createStorageGrab, parseStorages } = (() => {
  const mod = { exports: {} };
  const check = { exports: {} };
  new Function("module", "exports", fs.readFileSync(path.join(path.dirname(file), "storage_check.js"), "utf8"))(check, check.exports);
  new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(mod, mod.exports, () => check.exports);
  return mod.exports;
})();

const warns = [];
const parsed = parseStorages("ec 5, bp 99, /bp 1, nope, ec 5", (m) => warns.push(m));
console.log(`parse: ${JSON.stringify(parsed)} warns=${warns.length}`);

const ITEMS = [
  { label: "Lapis Sword", match: { name: /scavenged lapis sword/i, id: /^dwarven_lapis_sword$/i } },
  { label: "Golden Hammer", match: { name: /scavenged golden hammer/i, id: /^dwarven_gold_hammer$/i } },
  { label: "Diamond Axe", match: { name: /scavenged diamond axe/i, id: /^dwarven_diamond_axe$/i } },
  { label: "Emerald Hammer", match: { name: /scavenged emerald hammer/i, id: /^dwarven_emerald_hammer$/i } },
];
const grab = createStorageGrab({ log: (k, m) => logs.push(`${k} ${m}`), storages: list, items: ITEMS });
grab.begin();
let res = null;
// helper: auto soulflow takes over while a storage is open, and the fetch is dropped
if (which === "helper") {
  for (let i = 0; i < 200 && !open; i++) { now += 50; if (opening && now >= opening.at) { open = opening.c; opening = null; } grab.tick(); }
  globalThis.__nucHelper = () => true;
  for (let i = 0; i < 5; i++) { now += 50; grab.tick(); }
  open = "bp 1";
  grab.stop();
  console.log(`helper's menu open after the drop: ${!!open}`);
  process.exit(0);
}
for (let i = 0; i < 2000 && !res; i++) {
  now += 50;
  if (opening && now >= opening.at) { open = opening.c; opening = null; }
  res = grab.tick();
}
grab.stop();
for (const l of logs) console.log(l);
const held = inv.filter(Boolean).map((it) => util.stripColor(it.name)).filter((n) => /scavenged/i.test(n));
console.log(`commands: ${commands.join(" | ")}`);
console.log(`held: ${held.join(", ")}`);
console.log(`left in bp 1: ${Object.values(STORAGES["bp 1"].items).map((it) => util.stripColor(it.name)).join(", ")}`);
console.log(`gui open at end: ${!!open}`);
console.log(`==> ${which}: ${JSON.stringify(res)}`);
