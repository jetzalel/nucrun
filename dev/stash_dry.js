// dry run of governor/stash.js (putting listed items into /ec and /bp) and governor/stash_editor.js with a fake
// inventory, fake storage menus and fake panel clicks.
// usage: node stash_dry.js <governor dir> <spread|full|unread|none|rows|editor>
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
for (let s = 0; s < 36; s++) STORAGES["bp 6"].items[s] = JUNK();
STORAGES["bp 6"].items[4] = stack("Gemstone Mixture", "GEMSTONE_MIXTURE", 50);
delete STORAGES["bp 6"].items[7];
if (which === "full") for (let s = 0; s < 54; s++) STORAGES["ec 2"].items[s] = JUNK();

const inv = new Array(36).fill(null);
inv[0] = stack("Aspect of the Void", "ASPECT_OF_THE_VOID", 1);
inv[12] = stack("Helix Fossil", "HELIX", 1);
inv[13] = stack("Gemstone Mixture", "GEMSTONE_MIXTURE", 64);
inv[20] = stack("Gemstone Mixture", "GEMSTONE_MIXTURE", 30);
inv[3] = stack("Enchanted Book", "ENCHANTED_BOOK", 1);
inv[30] = stack("Jaderald", "JADERALD", 1);

let rows = [
  { item: "Helix Fossil", where: "ec", n: 2 },
  { item: "gemstone mixture", where: "bp", n: 6 },
  { item: "GEMSTONE_MIXTURE", where: "ec", n: 3 },
  { item: "  ", where: "ec", n: 4 },
  { item: "Jaderald", where: "bp", n: 21 },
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
    for (let s = 0; s < st.size && it.count > 0; s++) {
      const there = st.items[s];
      if (there && clean(there) === clean(it) && there.count < 64) {
        const n = Math.min(64 - there.count, it.count);
        there.count += n;
        it.count -= n;
      }
    }
    for (let s = 0; s < st.size && it.count > 0; s++) {
      if (!st.items[s]) {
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
const { createStash, stateRows, NUCLEUS_LOOT } = load("stash.js");

if (which === "rows") {
  const state = { presets: { "Helix Fossil": { on: true, where: "ec", n: 2 }, "Treasurite": { on: false, where: "bp", n: 3 }, "Flawless Jade Gemstone": { on: true, where: "bp", n: 6 } }, custom: [{ item: "Sludge Juice", where: "ec", n: 9 }] };
  console.log(`rows: ${stateRows(state).map((r) => `${r.item}=${r.where} ${r.n}`).join(", ")}`);
  console.log(`loot: ${NUCLEUS_LOOT.length} items, ${NUCLEUS_LOOT.filter((n) => /jasper|ruby/i.test(n)).length} jasper/ruby`);
  process.exit(0);
}

if (which === "editor") {
  const state = { presets: {}, custom: [], collapsed: {} };
  let saves = 0, panelCfg = null, opened = false;
  const W = 1920, H = 1080;
  const rects = [];
  global.render = {
    createColor: () => 0, getTextHeight: () => 9, getTextWidth: (t) => String(t).length * 6, trimToWidth: (t) => t, getWrappedHeight: () => 9,
    drawRect() {}, drawRectRounded() {}, drawHollowRectRounded() {}, drawLine() {}, pushScissor() {}, popScissor() {},
    drawText: (t, x, y) => rects.push({ t: String(t), x, y }), drawTextRight: (t, x, y) => rects.push({ t: String(t), x, y }),
    drawTextCenteredXY: (t, x, y) => rects.push({ t: String(t), x, y }),
  };
  global.gui = { panel: (cfg) => { panelCfg = cfg; return { open: () => { opened = true; }, close: () => { opened = false; cfg.onClose(); }, width: () => W, height: () => H }; } };
  const createEditor = load("stash_editor.js");
  const openEditor = createEditor({ state: () => state, save: () => { saves++; }, subtitle: () => ({ text: "sub", warn: false }) });
  openEditor();
  const draw = () => { rects.length = 0; panelCfg.onDraw(0, 0, 0); };
  const at = (t, nth = 0) => { draw(); const r = rects.filter((x) => x.t === t)[nth]; if (!r) throw new Error(`no "${t}" drawn`); return r; };
  const clickText = (t, dx = 0, nth = 0) => { const r = at(t, nth); panelCfg.onClick(r.x + dx, r.y + 4, 0); };
  draw();
  console.log(`drawn: ${["Stash Items", "Nucleus Loot", "Custom", "Helix Fossil", "+ Add item", "Nothing to stash yet"].map((t) => `${t}=${rects.some((r) => r.t === t)}`).join(" ")}`);
  // tick helix fossil by clicking its name, then send it to backpack 3
  clickText("Helix Fossil", 5);
  const helixY = at("Helix Fossil").y;
  const bp = rects.filter((r) => r.t === "Backpack").find((r) => Math.abs(r.y - helixY) < 20);
  panelCfg.onClick(bp.x, bp.y, 0);
  const num = rects.filter((r) => r.t === "/ec 1").find((r) => Math.abs(r.y - helixY) < 20);
  for (let i = 0; i < 2; i++) panelCfg.onClick(num.x + 136 / 2 - 10, num.y, 0);
  panelCfg.onScroll(num.x, num.y, 1, 0);
  // add a custom row and type into it
  panelCfg.onScroll(960, 540, -1, 0);
  for (let i = 0; i < 40; i++) panelCfg.onScroll(960, 540, -1, 0);
  clickText("+ Add item");
  for (const ch of "Sludge Juicx") panelCfg.onChar(ch);
  panelCfg.onKey(259, 0, 0);
  panelCfg.onChar("e");
  panelCfg.onKey(257, 0, 0);
  // collapse the loot section
  panelCfg.onScroll(960, 540, 1, 0);
  for (let i = 0; i < 40; i++) panelCfg.onScroll(960, 540, 1, 0);
  clickText("Nucleus Loot");
  draw();
  console.log(`collapsed shows helix: ${rects.some((r) => r.t === "Helix Fossil")}`);
  console.log(`state: ${JSON.stringify(state)}`);
  console.log(`rows: ${stateRows(state).map((r) => `${r.item}=${r.where} ${r.n}`).join(", ")}`);
  console.log(`saves>0: ${saves > 0}, open: ${opened}`);
  process.exit(0);
}

const stash = createStash({ log: (k, m) => logs.push(`${k} ${m}`), rows: () => rows });
const started = stash.begin();
let res = null;
for (let i = 0; i < 4000 && !res; i++) {
  now += 50;
  if (opening && now >= opening.at) { open = opening.c; opening = null; }
  res = stash.tick();
}
stash.stop();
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
