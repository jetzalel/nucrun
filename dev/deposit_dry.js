// dry run of governor/deposit.js (putting listed items into /ec and /bp through polinex's helper.deposit) and
// governor/deposit_editor.js with a fake inventory, a fake deposit helper and fake panel clicks.
// usage: node deposit_dry.js <governor dir> <spread|full|unread|busy|none|rows|editor>
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const path = require("path");
const dir = path.resolve(process.argv[2]);
const which = process.argv[3];

let now = 1_000_000;
Date.now = () => now;

const stack = (name, id, count) => ({ name: `§9${name}`, id, count, lore: [] });

// free stack slots per storage; bp 6 takes one stack. a page missing here never opens
const ROOM = { "ec 2": 20, "ec 3": 20, "bp 6": 1 };
if (which === "full") ROOM["ec 2"] = 0;

const inv = new Array(36).fill(null);
inv[0] = stack("Aspect of the Void", "ASPECT_OF_THE_VOID", 1);
inv[5] = stack("Helix Fossil", "HELIX", 1);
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
if (which === "unread" || which === "busy") rows = [{ item: "Helix Fossil", where: "bp", n: 7 }, { item: "Jaderald", where: "ec", n: 3 }];
if (which === "none") rows = [{ item: "Divan's Alloy", where: "ec", n: 2 }];

const logs = [];
const calls = [];
let guiOpen = true;
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.math = { randomInt: (a) => a };
const clean = (it) => util.stripColor(it.name);
// fullseen: the deposit shows each page it opens; a page with no room reads as a full ender chest page
let shown = null;
global.inventory = {
  items: () => inv.map((it, slot) => (it ? { slot, ...it } : null)).filter(Boolean),
  isOpen: () => guiOpen || !!shown,
  close: () => { guiOpen = false; shown = null; },
  name: () => (shown ? `Ender Chest (${shown.split(" ")[1]}/9)` : ""),
  openItems: () => (shown && ROOM[shown] === 0 ? Array.from({ length: 45 }, (_, i) => ({ slot: 9 + i, name: "Cobblestone", count: 64 })) : []),
};
// each call runs 1s, then moves matching stacks (hotbar only with hotbar: true) into its pages in order
let busyOnce = which === "busy";
global.helper = {
  deposit(cfg) {
    calls.push(`${cfg.items.join("+")} -> ${cfg.pages.join(", ")}${cfg.hotbar ? " (hotbar too)" : ""}${guiOpen ? " (gui open)" : ""}`);
    if (busyOnce) { busyOnce = false; throw new Error("another helper is running"); }
    const doneAt = now + 1000;
    let n = 0, err = null;
    const run = () => {
      const missing = cfg.pages.filter((pg) => !(pg in ROOM));
      if (missing.length) err = `couldn't open /${missing.join(", /")}`;
      for (let slot = cfg.hotbar ? 0 : 9; slot < 36; slot++) {
        const it = inv[slot];
        if (!it || !cfg.items.includes(it.id)) continue;
        const pg = cfg.pages.find((x) => ROOM[x] > 0);
        if (!pg) { err = err || "storage full"; continue; }
        ROOM[pg]--;
        n += it.count;
        logs.push(`FAKE ${clean(it)} x${it.count} -> /${pg}`);
        inv[slot] = null;
      }
    };
    let ran = false;
    if (which === "fullseen") shown = cfg.pages[0];
    const settle = () => { if (!ran && now >= doneAt) { ran = true; run(); shown = null; } };
    return {
      running: () => (settle(), !ran),
      deposited: () => n,
      successful: () => ran && !err,
      error: () => err,
      stop() { ran = true; },
    };
  },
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

if (which === "fullseen") { ROOM["ec 2"] = 0; guiOpen = false; }
let since = 1;
const deposit = createDeposit({ log: (k, m) => logs.push(`${k} ${m}`), rows: () => rows, since: () => since });
let began = deposit.begin();
let res = null;
for (let i = 0; i < 4000 && !res; i++) {
  now += 50;
  res = deposit.tick();
}
deposit.stop();
// fullseen: two more stores with new helix fossils; the second skips the full page, a restart opens it again
if (which === "fullseen") {
  for (const restart of [false, true]) {
    inv[5] = stack("Helix Fossil", "HELIX", 1);
    if (restart) since = 2;
    logs.push(`-- store again${restart ? " after a restart" : ""}`);
    began = deposit.begin();
    res = null;
    for (let i = 0; i < 4000 && !res; i++) {
      now += 50;
      res = deposit.tick();
    }
    deposit.stop();
  }
}
for (const l of logs) console.log(l);
console.log(`began: ${began}`);
console.log(`deposits: ${calls.join(" | ")}`);
const held = inv.map((it, s) => (it ? `${s}:${clean(it)} x${it.count}` : null)).filter(Boolean);
console.log(`inventory: ${held.join(", ")}`);
console.log(`==> ${which}: ${JSON.stringify(res)}`);
