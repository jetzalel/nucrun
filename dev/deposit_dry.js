// dry run of governor/deposit.js (putting listed items into /ec and /bp) and governor/deposit_editor.js with a fake
// inventory, fake storage menus and fake panel clicks.
// usage: node deposit_dry.js <governor dir> <spread|full|again|fakefree|lonefossil|unread|none|rows|editor>
const fs = require("fs");
const path = require("path");
const dir = path.resolve(process.argv[2]);
const which = process.argv[3];

let now = 1_000_000;
Date.now = () => now;

const stack = (name, id, count) => ({ name: `§9${name}`, id, count, lore: [] });
const JUNK = () => stack("Cobblestone", "COBBLESTONE", 64);

// title, size, contents by slot; `listsEmpty` = openItems reports the empty slots too (else the title gives the size)
const STORAGES = {
  "ec 2": { title: "Ender Chest (2/9)", size: 54, listsEmpty: true, items: {} },
  "ec 3": { title: "Ender Chest (3/9)", size: 54, listsEmpty: false, items: {} },
  "bp 6": { title: "Large Backpack (Slot #6)", size: 36, listsEmpty: false, items: {} },
};
// bp 6 has one free slot and a part stack of mixture to top up
// storage starts at slot 9, under hypixel's navigation row
for (let s = 9; s < 36; s++) STORAGES["bp 6"].items[s] = JUNK();
STORAGES["bp 6"].items[13] = stack("Gemstone Mixture", "GEMSTONE_MIXTURE", 50);
delete STORAGES["bp 6"].items[16];
if (which === "full" || which === "again") for (let s = 9; s < 54; s++) STORAGES["ec 2"].items[s] = JUNK();
// fakefree: /ec 2 full but slot 53, which reads empty and takes nothing; lonefossil: /ec 2 completely full, one of its
// stacks a helix fossil
if (which === "fakefree" || which === "lonefossil") {
  for (let s = 9; s < (which === "fakefree" ? 53 : 54); s++) STORAGES["ec 2"].items[s] = JUNK();
  STORAGES["ec 2"].items[10] = stack("Helix Fossil", "HELIX", 1);
  if (which === "fakefree") STORAGES["ec 2"].dead = (slot) => slot === 53;
}

const inv = new Array(36).fill(null);
inv[0] = stack("Aspect of the Void", "ASPECT_OF_THE_VOID", 1);
inv[12] = stack("Helix Fossil", "HELIX", 1);
inv[13] = stack("Gemstone Mixture", "GEMSTONE_MIXTURE", 64);
inv[20] = stack("Gemstone Mixture", "GEMSTONE_MIXTURE", 30);
inv[3] = stack("Enchanted Book", "ENCHANTED_BOOK", 1);
inv[30] = stack("Jaderald", "JADERALD", 1);
inv[31] = { name: "§6⸕ Flawless Amber Gemstone", id: "FLAWLESS_AMBER_GEM", count: 1, lore: [] };

let rows = [
  { item: "Helix Fossil", where: "ec", n: 2 },
  { item: "gemstone mixture", where: "bp", n: 6 },
  { item: "GEMSTONE_MIXTURE", where: "ec", n: 3 },
  { item: "  ", where: "ec", n: 4 },
  { item: "Jaderald", where: "bp", n: 21 },
  { item: "Flawless Amber Gemstone", where: "ec", n: 3 },
];
if (which === "unread") rows = [{ item: "Helix Fossil", where: "bp", n: 7 }, { item: "Jaderald", where: "ec", n: 3 }];
if (which === "none") rows = [{ item: "Divan's Alloy", where: "ec", n: 2 }];

let open = null, opening = null;
const logs = [];
const commands = [];
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.math = { randomInt: (a) => a };
global.player = {
  itemInfo: (s) => inv[s],
  sendCommand: (c) => { commands.push(c); if (STORAGES[c]) opening = { c, at: now + 300 }; },
};
const clean = (it) => util.stripColor(it.name);
global.inventory = {
  isOpen: () => !!open,
  name: () => (open ? STORAGES[open].title : ""),
  openItems: () => {
    const st = STORAGES[open];
    const out = [];
    for (let s = 0; s < st.size; s++) {
      // the navigation row: buttons with gaps at 2-4, like a real /ec page (full ones read "free 2-4", 21:06)
      if (s < 9) { if (s < 2 || s > 4) out.push({ slot: s, name: "Next Page", id: "minecraft:arrow", count: 1, lore: [] }); else if (st.listsEmpty) out.push({ slot: s, name: "", id: "", count: 0, lore: [] }); continue; }
      const it = st.items[s];
      if (it) out.push({ slot: s, ...it });
      else if (st.listsEmpty) out.push({ slot: s, name: "", id: "", count: 0, lore: [] });
    }
    return out;
  },
  // shift-click from the player's part of the menu: top up matching stacks, then the first free slot
  clickSlot: (slot, button, action) => {
    const st = STORAGES[open];
    const rel = slot - st.size;
    const invSlot = rel < 27 ? rel + 9 : rel - 27;
    const it = inv[invSlot];
    if (action !== "QUICK_MOVE" || slot < st.size || !it) return;
    const before = it.count;
    for (let s = 9; s < st.size && it.count > 0; s++) {
      const there = st.items[s];
      // fossils don't stack
      const max = /fossil/i.test(clean(it)) ? 1 : 64;
      if (there && clean(there) === clean(it) && there.count < max) {
        const n = Math.min(max - there.count, it.count);
        there.count += n;
        it.count -= n;
      }
    }
    for (let s = 9; s < st.size && it.count > 0; s++) {
      if (!st.items[s] && !(st.dead && st.dead(s))) {
        st.items[s] = { ...it };
        it.count = 0;
      }
    }
    logs.push(`CLICK ${open} menu ${slot} (inv ${invSlot}) ${clean(it)} ${before} -> ${it.count}`);
    if (it.count === 0) inv[invSlot] = null;
  },
  close: () => { open = null; },
};

const files = {};
function load(file) {
  if (files[file]) return files[file].exports;
  const m = { exports: {} };
  files[file] = m;
  new Function("module", "exports", "require", fs.readFileSync(path.join(dir, file), "utf8"))(m, m.exports, (p) => load(p.replace("./", "") + ".js"));
  return m.exports;
}
const { createDeposit, stateRows, NUCLEUS_LOOT } = load("deposit.js");

if (which === "rows") {
  const state = {
    junk: [{ where: "ec", n: 6 }, { where: "ec", n: 7 }],
    save: [{ where: "bp", n: 1 }],
    presets: { "Helix Fossil": "save", "Divan Fragment": "junk", "Jaderald": "ignore", "Quick Claw": { on: true, where: "ec", n: 2 } },
    custom: [{ item: "Sludge Juice", cat: "junk" }, { item: "  ", cat: "save" }, { item: "Old Row", where: "ec", n: 3 }],
  };
  console.log(`rows: ${stateRows(state).map((r) => `${r.item}=${r.where} ${r.n}`).join(", ")}`);
  console.log(`loot: ${NUCLEUS_LOOT.length} items, ${NUCLEUS_LOOT.filter((n) => /jasper|ruby/i.test(n)).length} jasper/ruby`);
  process.exit(0);
}

if (which === "editor") {
  const state = { junk: [], save: [], presets: {}, custom: [], collapsed: {} };
  let saves = 0, panelCfg = null, opened = false;
  const W = 1920, H = 1080;
  const rects = [];
  global.render = {
    createColor: () => 0, getTextHeight: () => 9, getTextWidth: (t) => String(t).length * 6, trimToWidth: (t) => t,
    drawRect() {}, drawRectRounded() {}, drawHollowRectRounded() {}, drawLine() {}, pushScissor() {}, popScissor() {},
    drawText: (t, x, y) => rects.push({ t: String(t), x, y }), drawTextRight: (t, x, y) => rects.push({ t: String(t), x, y }),
    drawTextCenteredXY: (t, x, y) => rects.push({ t: String(t), x, y }),
  };
  global.gui = { panel: (cfg) => { panelCfg = cfg; return { open: () => { opened = true; }, close: () => { opened = false; cfg.onClose(); }, width: () => W, height: () => H }; } };
  const createEditor = load("deposit_editor.js");
  const openEditor = createEditor({ state: () => state, save: () => { saves++; }, subtitle: () => ({ text: "sub", warn: false }) });
  openEditor();
  const draw = () => { rects.length = 0; panelCfg.onDraw(0, 0, 0); };
  const all = (t) => { draw(); return rects.filter((x) => x.t === t); };
  // scrolls from the top until the text is drawn, like a player would
  const find = (t) => {
    for (let i = 0; i < 60; i++) panelCfg.onScroll(960, 540, 1, 0);
    let last = null;
    for (let i = 0; i < 60; i++) {
      const hit = all(t);
      // keep scrolling until it sits in the middle of the screen or the list ends
      if (hit.length && (hit[0].y <= H / 2 || hit[0].y === last)) return hit;
      if (hit.length) last = hit[0].y;
      panelCfg.onScroll(960, 540, -1, 0);
    }
    throw new Error(`"${t}" never drawn`);
  };
  const click = (r, dx = 0) => panelCfg.onClick(r.x + dx, r.y + 4, 0);
  const sameRow = (t, y) => all(t).find((r) => Math.abs(r.y - y) < 20);
  draw();
  console.log(`drawn: ${["Storage", "Junk Storages", "Save Storages", "Nucleus Loot", "Helix Fossil", "+ Add junk storage", "+ Add save storage"].map((t) => `${t}=${rects.some((r) => r.t === t)}`).join(" ")}`);
  // junk: ec 6 then ec 7 (the second add steps one past the first)
  click(all("+ Add junk storage")[0]);
  const first = all("/ec 1")[0];
  for (let i = 0; i < 5; i++) panelCfg.onClick(first.x + 136 / 2 - 10, first.y, 0);
  click(all("+ Add junk storage")[0]);
  // save: backpack 1
  click(all("+ Add save storage")[0]);
  const saveRow = all("/ec 1")[0];
  click(sameRow("Backpack", saveRow.y));
  // mark loot: helix save, treasurite junk, then treasurite back to ignore and to junk again
  click(sameRow("Save", find("Helix Fossil")[0].y));
  click(sameRow("Ignore", find("Divan Fragment")[0].y));
  click(sameRow("Junk", find("Divan Fragment")[0].y));
  // a custom junk item, typed
  click(find("+ Add item")[0]);
  for (const ch of "Sludge Juicx") panelCfg.onChar(ch);
  panelCfg.onKey(259, 0, 0);
  panelCfg.onChar("e");
  panelCfg.onKey(257, 0, 0);
  console.log(`custom section drawn: ${find("Custom Items").length > 0}`);
  click(find("Nucleus Loot")[0]);
  draw();
  console.log(`collapsed shows helix: ${rects.some((r) => r.t === "Helix Fossil")}`);
  console.log(`state: ${JSON.stringify(state)}`);
  console.log(`rows: ${stateRows(state).map((r) => `${r.item}=${r.where} ${r.n}`).join(", ")}`);
  console.log(`saves>0: ${saves > 0}, open: ${opened}`);
  process.exit(0);
}

const deposit = createDeposit({ log: (k, m) => logs.push(`${k} ${m}`), rows: () => rows });
function pass() {
  const began = deposit.begin();
  const t0 = now;
  let out = null;
  for (let i = 0; i < 4000 && !out; i++) {
    now += 50;
    if (opening && now >= opening.at) { open = opening.c; opening = null; }
    out = deposit.tick();
  }
  deposit.stop();
  logs.push(`pass took ${((now - t0) / 1000).toFixed(1)}s`);
  return { began, out };
}
let { began: started, out: res } = pass();
// again: more loot comes in; the chest found full last pass isn't opened, until the macro starts over
if (which === "again" || which === "fakefree" || which === "lonefossil") {
  inv[12] = stack("Helix Fossil", "HELIX", 1);
  logs.push("-- second pass");
  commands.length = 0;
  res = pass().out;
  logs.push(`second pass commands: ${commands.join(" | ")}`);
  deposit.forget();
  inv[12] = stack("Helix Fossil", "HELIX", 1);
  logs.push("-- after the macro restarts");
  commands.length = 0;
  res = pass().out;
  logs.push(`third pass commands: ${commands.join(" | ")}`);
}
for (const l of logs) console.log(l);
console.log(`began: ${started}`);
console.log(`commands: ${commands.join(" | ")}`);
const held = inv.map((it, s) => (it ? `${s}:${clean(it)} x${it.count}` : null)).filter(Boolean);
console.log(`inventory: ${held.join(", ")}`);
for (const [k, st] of Object.entries(STORAGES)) {
  const mine = Object.values(st.items).filter((it) => !/cobblestone/i.test(it.name)).map((it) => `${clean(it)} x${it.count}`);
  console.log(`in ${k}: ${mine.join(", ")}`);
}
console.log(`gui open at end: ${!!open}`);
console.log(`==> ${which}: ${JSON.stringify(res)}`);
