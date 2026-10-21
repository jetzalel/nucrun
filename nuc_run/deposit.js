// puts listed items away between runs: each row is an item and the /ec page or /bp slot it goes to. storages open in
// list order and every matching stack is shift-clicked in; an item with several rows spills into the next storage once
// one is full. what didn't fit stays in the inventory and is reported back
const OPEN_TIMEOUT_MS = 6000;
const MAX_OPEN_TRIES = 2;
const MOVE_CONFIRM_MS = 700;
// a stack that doesn't shrink after two shift-clicks means the storage has no room left for it
const MAX_CLICKS_PER_SLOT = 2;
const DEPOSIT_TIMEOUT_MS = 90000;
// backpack menus spend their top row on navigation, so the size follows the backpack tier
const BACKPACK_SIZES = { small: 18, medium: 27, large: 36, greater: 45, jumbo: 54 };
const ENDER_CHEST_SIZE = 54;
const MAX_STACK = 64;
const LIMITS = { ec: 9, bp: 20 };

const norm = (text) => util.stripColor(String(text || "")).replace(/ /g, " ").trim().toLowerCase();
// logs and chat use the item's own name, not however it was typed in the list
const shown = (info) => util.stripColor(String(info.name || "")).trim();
const idOf = (text) => String(text || "").trim().toUpperCase().replace(/[\s-]+/g, "_");

// nucleus loot no sack takes; flawless jasper and ruby left out on purpose, treasurite goes in the mining sack (user
// 2026-10-21). "Enchanted Book" is every book, whatever the enchant
const NUCLEUS_LOOT = [
  "Flawless Amethyst Gemstone", "Flawless Jade Gemstone", "Flawless Amber Gemstone", "Flawless Sapphire Gemstone",
  "Flawless Topaz Gemstone", "Divan's Alloy", "Divan Fragment", "Quick Claw", "Recall Potion", "Precious Pearl",
  "Claw Fossil", "Helix Fossil", "Prehistoric Egg", "Gemstone Mixture", "Enchanted Book", "Jaderald",
  "Dwarven O's Gemstone Grahams", "Pickonimbus 2000",
];

const CATEGORIES = ["junk", "save", "ignore"];

// what each item is: a preset's saved pick (ignore until set), a custom row's own
function itemCategories(state) {
  const presets = (state && state.presets) || {};
  const out = [];
  for (const name of NUCLEUS_LOOT) out.push({ item: name, cat: CATEGORIES.includes(presets[name]) ? presets[name] : "ignore" });
  for (const r of (state && state.custom) || []) out.push({ item: String((r && r.item) || ""), cat: CATEGORIES.includes(r && r.cat) ? r.cat : "ignore" });
  return out;
}

// saved editor state { junk: [{ where, n }], save: [...], presets: { name: cat }, custom: [{ item, cat }] } -> one row
// per item and storage of its list, storage by storage, so each list fills in order and spills into its next storage
function stateRows(state) {
  const items = itemCategories(state).filter((x) => x.cat !== "ignore" && x.item.trim());
  const rows = [];
  for (const cat of ["junk", "save"]) {
    for (const st of (state && state[cat]) || []) {
      for (const x of items) if (x.cat === cat) rows.push({ item: x.item, where: st.where, n: st.n });
    }
  }
  return rows;
}

// rows -> [{ label, where, n, command }], blank or out of range rows dropped
function cleanRows(rows) {
  const out = [];
  for (const r of rows || []) {
    const label = String((r && r.item) || "").trim();
    const where = r && r.where === "bp" ? "bp" : "ec";
    const n = Math.round(Number(r && r.n));
    if (!label || !(n >= 1 && n <= LIMITS[where])) continue;
    out.push({ label, where, n, command: `${where} ${n}` });
  }
  return out;
}

// gemstones carry their symbol in the name ("⸕ Flawless Amber Gemstone"), so leading symbols never count
const bare = (text) => norm(text).replace(/^[^a-z0-9]+/, "");

// typed text matches the item's name, or its skyblock id ("gemstone mixture" or GEMSTONE_MIXTURE)
function matcher(label) {
  const name = bare(label);
  const id = idOf(label);
  return (item) => !!item && item.count > 0 && (bare(item.name) === name || (!!item.id && item.id.toUpperCase() === id));
}

// opts: { log, rows: () => [{ item, where, n }] }
function createDeposit(opts) {
  let s = null;
  // storages left with no empty slot aren't opened again until forget() (the macro starting over)
  const knownFull = new Set();
  const current = () => s.stops[s.index];

  function closeGui() {
    if (inventory.isOpen()) inventory.close();
  }

  function wait(minMs, maxMs) {
    s.nextAt = Date.now() + math.randomInt(minMs, maxMs);
  }

  function goTo(stage, minMs = 250, maxMs = 450) {
    s.stage = stage;
    s.stageAt = Date.now();
    wait(minMs, maxMs);
  }

  // inventory slots (0-35) holding any of these items, skipping ones already found not to fit here
  function slotsFor(items) {
    const slots = [];
    for (let slot = 0; slot < 36; slot++) {
      if (s.stuck[slot]) continue;
      const info = player.itemInfo(slot);
      const it = items.find((x) => x.match(info));
      if (it) slots.push({ slot, it, name: shown(info), count: info.count });
    }
    return slots;
  }

  function isTargetOpen() {
    if (!inventory.isOpen()) return false;
    const title = norm(inventory.name());
    return current().where === "bp" ? title.includes("backpack") : title.includes("ender chest");
  }

  function containerSize() {
    // the title first: openItems skips empty slots, so an /ec page full to slot 44 read as size 45 (19:48) and every
    // shift-click landed 9 slots off
    const title = norm(inventory.name());
    if (title.includes("ender chest")) return ENDER_CHEST_SIZE;
    for (const tier of Object.keys(BACKPACK_SIZES)) if (title.startsWith(tier + " backpack")) return BACKPACK_SIZES[tier];
    const slots = inventory.openItems().map((item) => item.slot);
    const top = slots.length > 0 ? Math.max(...slots) + 1 : 0;
    if (top > 0 && top % 9 === 0 && slots.length === top) return top;
    return -1;
  }

  const menuSlot = (slot) => (slot < 9 ? s.size + 27 + slot : s.size + slot - 9);

  // the storage's own slots that hold something (empty ones are either unlisted or listed blank)
  const filled = () => inventory.openItems().filter((m) => m.slot < s.size && m.count > 0 && norm(m.name));
  const freeSlots = () => s.size - filled().length;
  // the empty slots as ranges ("45-53"), for the log
  const freeList = () => {
    const used = new Set(filled().map((m) => m.slot));
    const out = [];
    for (let slot = 0; slot < s.size; slot++) {
      if (used.has(slot)) continue;
      const last = out[out.length - 1];
      if (last && last[1] === slot - 1) last[1] = slot;
      else out.push([slot, slot]);
    }
    return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`));
  };
  const roomy = () => !s.noEmpty && freeSlots() > 0;

  // fossils, pickonimbus and the like never stack: a lone one in the storage isn't a part stack to top up (that sent
  // helix fossils at full /ec pages every run, 19:15-19:48)
  function stackable(name) {
    for (let slot = 0; slot < 36; slot++) {
      const info = player.itemInfo(slot);
      if (info && info.count > 1 && bare(info.name) === bare(name)) return true;
    }
    return filled().some((m) => m.count > 1 && bare(m.name) === bare(name));
  }

  // read from the menu before clicking: a stack only goes in with an empty slot or a part stack of the same item
  function fits(name) {
    if (roomy()) return true;
    return stackable(name) && filled().some((m) => bare(m.name) === bare(name) && m.count < MAX_STACK);
  }

  function noRoom(name, it) {
    for (let slot = 0; slot < 36; slot++) if (it.match(player.itemInfo(slot))) s.stuck[slot] = true;
    const what = `/${current().command}`;
    if (!s.full.includes(what)) s.full.push(what);
    opts.log("STORE", `${what} has no room for ${name}`);
  }

  function next(why) {
    if (why) opts.log("STORE", `/${current().command}: ${why}`);
    if (s.size > 0 && isTargetOpen() && !roomy()) knownFull.add(current().command);
    closeGui();
    s.index++;
    s.opens = 0;
    s.size = -1;
    s.noEmpty = false;
    s.clicks = {};
    s.stuck = {};
    while (s.index < s.stops.length && (knownFull.has(current().command) || slotsFor(current().items).length === 0)) {
      if (knownFull.has(current().command) && !s.skipped.includes(`/${current().command}`)) s.skipped.push(`/${current().command}`);
      s.index++;
    }
    if (s.index >= s.stops.length) return end(null);
    goTo("open", 250, 400);
  }

  function end(why) {
    closeGui();
    const left = [];
    for (const it of s.items) {
      let count = 0;
      let name = it.label;
      for (let slot = 0; slot < 36; slot++) {
        const info = player.itemInfo(slot);
        if (!it.match(info)) continue;
        count += info.count;
        name = shown(info);
      }
      if (count > 0) left.push(`${name} x${count}`);
    }
    const stored = Object.entries(s.stored).map(([k, n]) => `${k} x${n}`);
    s.result = { stored, left, full: [...s.full, ...s.skipped.filter((x) => !s.full.includes(x))], unread: s.unread.slice(), why: why || "" };
    opts.log("STORE", `done: stored ${stored.length ? stored.join(", ") : "nothing"}`
      + (left.length ? `; left ${left.join(", ")}` : "")
      + (s.full.length ? `; full ${s.full.join(", ")}` : "")
      + (s.unread.length ? `; couldn't open ${s.unread.join(", ")}` : "")
      + (s.skipped.length ? `; skipped ${s.skipped.join(", ")} (full earlier this macro run)` : "")
      + (why ? ` (${why})` : ""));
  }

  // a clicked stack that shrank went in; one that didn't after two clicks has no room here
  function settle(now) {
    for (const [slot, c] of Object.entries(s.clicks)) {
      if (now - c.at < MOVE_CONFIRM_MS) continue;
      const info = player.itemInfo(Number(slot));
      const count = c.it.match(info) ? info.count : 0;
      if (count < c.count) {
        const key = `${c.name} -> /${current().command}`;
        s.stored[key] = (s.stored[key] || 0) + (c.count - count);
        if (count === 0) delete s.clicks[slot];
        else s.clicks[slot] = { ...c, count, tries: 0 };
      } else if (c.tries >= MAX_CLICKS_PER_SLOT) {
        s.stuck[slot] = true;
        delete s.clicks[slot];
        const what = `/${current().command}`;
        if (!s.full.includes(what)) s.full.push(what);
        // /ec 2 and 3 read free slots every run yet took nothing: once a stack sent at an empty slot stays put,
        // the rest only try part stacks, and the storage counts as full for the macro run
        if (c.viaEmpty && !s.noEmpty) {
          s.noEmpty = true;
          opts.log("STORE", `${what} has no room for ${c.name}: its ${freeSlots()} free-looking slot(s) (${freeList().join(",")}) took nothing, treating it as full`);
        } else opts.log("STORE", `${what} has no room for ${c.name}`);
      }
    }
  }

  function step() {
    const now = Date.now();
    switch (s.stage) {
      case "open":
        if (s.opens >= MAX_OPEN_TRIES) {
          s.unread.push(`/${current().command}`);
          return next("never opened, check that page or backpack exists");
        }
        closeGui();
        player.sendCommand(current().command);
        s.opens++;
        goTo("waitOpen", 0, 0);
        return;
      case "waitOpen":
        if (!isTargetOpen()) {
          if (now - s.stageAt > OPEN_TIMEOUT_MS) goTo("open", 500, 900);
          return;
        }
        // contents arrive a moment after the title, give them time before reading the menu
        goTo("inspect", 400, 700);
        return;
      case "inspect":
        if (!isTargetOpen()) return goTo("open", 300, 500);
        s.size = containerSize();
        if (s.size < 0) {
          s.unread.push(`/${current().command}`);
          return next(`couldn't tell the size of "${inventory.name()}"`);
        }
        opts.log("STORE", `opened "${inventory.name()}" (size ${s.size}, free ${freeList().join(",") || "none"}) for ${current().items.map((it) => it.label).join(", ")}`);
        goTo("move", 0, 0);
        return;
      case "move": {
        if (!isTargetOpen()) return goTo("open", 300, 500);
        settle(now);
        const pending = Object.keys(s.clicks).map(Number);
        let pick = null;
        for (const x of slotsFor(current().items)) {
          if (pending.includes(x.slot) && now - s.clicks[x.slot].at < MOVE_CONFIRM_MS) continue;
          if (fits(x.name)) {
            pick = x;
            break;
          }
          delete s.clicks[x.slot];
          noRoom(x.name, x.it);
        }
        if (!pick) {
          if (pending.length) return;
          return next(null);
        }
        const c = s.clicks[pick.slot] || { it: pick.it, name: pick.name, count: pick.count, tries: 0, at: 0 };
        inventory.clickSlot(menuSlot(pick.slot), 0, "QUICK_MOVE");
        s.clicks[pick.slot] = { ...c, tries: c.tries + 1, at: now, viaEmpty: roomy() };
        wait(200, 350);
        return;
      }
    }
  }

  return {
    // false when nothing listed is in the inventory (no menu opened)
    begin() {
      const rows = cleanRows(opts.rows());
      const items = [];
      const stops = [];
      for (const r of rows) {
        let it = items.find((x) => norm(x.label) === norm(r.label));
        if (!it) items.push((it = { label: r.label, match: matcher(r.label) }));
        let stop = stops.find((x) => x.command === r.command);
        if (!stop) stops.push((stop = { command: r.command, where: r.where, items: [] }));
        if (!stop.items.includes(it)) stop.items.push(it);
      }
      s = { stops, items, index: -1, stage: null, stageAt: 0, nextAt: 0, opens: 0, size: -1, noEmpty: false, clicks: {}, stuck: {}, stored: {}, full: [], unread: [], skipped: [], result: null, startedAt: Date.now() };
      if (!rows.length) {
        end("no items set up");
        return false;
      }
      // index starts at -1 so next() lands on the first storage that has something to take
      next(null);
      return !s.result;
    },

    // null while it works, then { stored: ["Helix Fossil -> /ec 2 x3"], left: ["Gemstone Mixture x12"], full, unread, why }
    tick() {
      if (!s) return null;
      if (!s.result && Date.now() - s.startedAt > DEPOSIT_TIMEOUT_MS) end("timed out");
      if (s.result) return s.result;
      if (Date.now() < s.nextAt) return null;
      step();
      return s.result;
    },

    stop() {
      if (s && !s.result) closeGui();
      s = null;
    },

    forget() {
      knownFull.clear();
    },
  };
}

module.exports = { createDeposit, cleanRows, stateRows, itemCategories, NUCLEUS_LOOT, CATEGORIES, LIMITS };
