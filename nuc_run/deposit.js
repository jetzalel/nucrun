// puts listed items away between runs: each row is an item and the /ec page or /bp slot it goes to. an item with
// several rows spills into the next storage once one is full. what didn't fit stays in the inventory and is reported back
const DEPOSIT_TIMEOUT_MS = 90000;
// a deposit asked while another polinex op of ours runs (11-18 20:40: the jax refill bal's fight started) is asked
// again every BUSY_RETRY_MS instead of failing every storage list at once
const BUSY = /already running/i;
const BUSY_RETRY_MS = 500;
const BUSY_WAIT_MS = 20000;
// polinex's deposit takes bp 1-18
const LIMITS = { ec: 9, bp: 18 };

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

// an open storage menu as the page it is ("ec 7", "bp 13") and whether it can take any of the items: no empty slot and
// no part stack of one. read while polinex's deposit has it open (its handle says only how many went in)
const NAV_ROW = 9;
const MAX_STACK = 64;
const MENU_SIZES = [[/^ender chest\b/, 54], [/^small backpack\b/, 18], [/^medium backpack\b/, 27], [/^large backpack\b/, 36], [/^greater backpack\b/, 45], [/^jumbo backpack\b/, 54]];
function readOpenPage(items) {
  if (!inventory.isOpen() || typeof inventory.name !== "function" || typeof inventory.openItems !== "function") return null;
  const title = norm(inventory.name());
  const ec = /^ender chest \((\d+)\/\d+\)/.exec(title), bp = /backpack \(slot #(\d+)\)/.exec(title);
  const page = ec ? `ec ${ec[1]}` : bp ? `bp ${bp[1]}` : null;
  const size = (MENU_SIZES.find(([re]) => re.test(title)) || [])[1];
  if (!page || !size) return null;
  const held = Array.from(inventory.openItems()).filter((m) => m.slot >= NAV_ROW && m.slot < size && m.count > 0 && norm(m.name));
  // a count of 1 can't tell a part stack from an item that doesn't stack (books), so only 2-63 counts as room
  const part = held.some((m) => m.count > 1 && m.count < MAX_STACK && items.some((it) => it.match(m)));
  return { page, full: held.length >= size - NAV_ROW && !part };
}

// opts: { log, rows: () => [{ item, where, n }], since?: () => when Nuc Run last started }
// polinex's own deposit does the storing: items with the same storage list go in one call, which spills down that list.
// a page seen full isn't listed again until the script reloads or Nuc Run restarts, like divan's empty tool storages
// (11-20: /ec 7 and 8 full, every store opened them first, 6-14s for 1-3 items)
function createDeposit(opts) {
  let s = null;
  const full = new Set();
  let fullSince = null;

  // inventory items (hotbar too) that match a label, as skyblock ids: the deposit takes ids, the lists are typed names
  function idsFor(items) {
    const ids = [];
    for (const info of Array.from(inventory.items())) {
      if (info.id && items.some((it) => it.match(info)) && !ids.includes(info.id)) ids.push(info.id);
    }
    return ids;
  }

  function left() {
    const out = {};
    for (const info of Array.from(inventory.items())) {
      if (!s.items.some((it) => it.match(info))) continue;
      const name = shown(info);
      out[name] = (out[name] || 0) + info.count;
    }
    return Object.entries(out).map(([name, n]) => `${name} x${n}`);
  }

  function end(why) {
    const l = left();
    // a group whose items a later storage list took in after all didn't fail
    const errors = s.errors.filter((e) => idsFor(e.items).length).map((e) => e.text);
    s.errors = errors;
    s.result = { stored: s.stored.slice(), left: l, errors, why: why || "" };
    opts.log("STORE", `done: stored ${s.stored.length ? s.stored.join(", ") : "nothing"}`
      + (l.length ? `; left ${l.join(", ")}` : "")
      + (s.errors.length ? `; ${s.errors.join("; ")}` : "")
      + (why ? ` (${why})` : ""));
  }

  // the next group with something in the inventory, or the end
  function next() {
    s.handle = null;
    while (++s.index < s.groups.length) {
      const grp = s.groups[s.index];
      const ids = idsFor(grp.items);
      if (!ids.length) continue;
      const pages = grp.pages.filter((p) => !full.has(p));
      const skipped = grp.pages.filter((p) => full.has(p)).map((p) => `/${p}`).join(", ");
      if (!pages.length) {
        s.errors.push({ text: `${skipped}: all full (seen full earlier)`, items: grp.items });
        continue;
      }
      const where = pages.map((p) => `/${p}`).join(", ");
      opts.log("STORE", `depositing ${ids.join(", ")} into ${where}${skipped ? ` (skipping ${skipped}: full)` : ""}`);
      if (inventory.isOpen()) inventory.close();
      try {
        s.handle = helper.deposit({ items: ids, pages, hotbar: true });
        s.where = where;
        s.seen = {};
        s.busySince = 0;
        return;
      } catch (e) {
        if (BUSY.test(String(e)) && (!s.busySince || Date.now() - s.busySince < BUSY_WAIT_MS)) {
          if (!s.busySince) opts.log("STORE", `waiting: another polinex op is running (${e})`);
          s.busySince = s.busySince || Date.now();
          s.retryAt = Date.now() + BUSY_RETRY_MS;
          s.index--;
          return;
        }
        s.errors.push({ text: `${where}: ${e}`, items: grp.items });
      }
    }
    end(null);
  }

  function settle() {
    const h = s.handle;
    const grp = s.groups[s.index];
    // the last look at each page wins: one that fills up during the deposit reads full on its way out
    const open = readOpenPage(grp.items);
    if (open && grp.pages.includes(open.page)) s.seen[open.page] = open.full;
    if (h.running()) return;
    for (const [page, isFull] of Object.entries(s.seen || {})) {
      if (isFull && !full.has(page)) opts.log("STORE", `/${page} is full: not opened again until the script reloads or Nuc Run restarts`);
      if (isFull) full.add(page);
      else full.delete(page);
    }
    const n = h.deposited();
    if (n > 0) s.stored.push(`${n} -> ${s.where}`);
    if (!h.successful()) s.errors.push({ text: `${s.where}: ${h.error() || "deposit failed"}`, items: s.groups[s.index].items });
    next();
  }

  return {
    // false when nothing listed is in the inventory (no deposit started)
    begin() {
      const since = opts.since ? opts.since() : null;
      if (since !== fullSince) {
        full.clear();
        fullSince = since;
      }
      const groups = [];
      const items = [];
      // each item's storages in row order; items sharing the same list deposit together
      const pagesOf = new Map();
      for (const r of cleanRows(opts.rows())) {
        let it = items.find((x) => norm(x.label) === norm(r.label));
        if (!it) {
          items.push((it = { label: r.label, match: matcher(r.label) }));
          pagesOf.set(it, []);
        }
        if (!pagesOf.get(it).includes(r.command)) pagesOf.get(it).push(r.command);
      }
      for (const [it, pages] of pagesOf) {
        const grp = groups.find((x) => x.pages.join() === pages.join());
        if (grp) grp.items.push(it);
        else groups.push({ pages, items: [it] });
      }
      s = { groups, items, index: -1, handle: null, where: "", stored: [], errors: [], result: null, startedAt: Date.now() };
      if (!items.length) {
        end("no items set up");
        return false;
      }
      if (!idsFor(items).length) {
        end(null);
        return false;
      }
      next();
      return true;
    },

    // null while it works, then { stored: ["3 -> /ec 2, /ec 3"], left: ["Gemstone Mixture x12"], errors, why }
    tick() {
      if (!s) return null;
      if (!s.result && Date.now() - s.startedAt > DEPOSIT_TIMEOUT_MS) {
        if (s.handle) s.handle.stop();
        end("timed out");
      }
      if (s.result) return s.result;
      if (s.handle) settle();
      else if (s.retryAt && Date.now() >= s.retryAt) {
        s.retryAt = 0;
        next();
      }
      return s.result;
    },

    stop() {
      if (s && s.handle && s.handle.running()) s.handle.stop();
      s = null;
    },
  };
}

module.exports = { createDeposit, cleanRows, stateRows, itemCategories, NUCLEUS_LOOT, CATEGORIES, LIMITS };
