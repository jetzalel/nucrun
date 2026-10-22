// reads an open /ec page or backpack: its size from the title, and which of its storage slots are full or empty.
// every one has a navigation row on top: slots 0-8 are buttons and gaps (full /ec pages read "free 2-4", 21:06), the
// storage is slot 9 to the end. openItems skips empty slots, so the size can't come from the menu (a greater backpack
// read as 9 or 45 depending on what it held, 20:28)
// identical copies in governor/ and mines_of_divan/; dev/build_nuc_run.js refuses to build if they differ
const NAV_ROW = 9;
const MENU_SIZES = [
  [/^ender chest\b/, 54],
  [/^small backpack\b/, 18],
  [/^medium backpack\b/, 27],
  [/^large backpack\b/, 36],
  [/^greater backpack\b/, 45],
  [/^jumbo backpack\b/, 54],
];
const MAX_STACK = 64;

const norm = (text) => util.stripColor(String(text || "")).replace(/ /g, " ").trim().toLowerCase();
const bare = (text) => norm(text).replace(/^[^a-z0-9]+/, "");

// the whole menu's size for a storage title, -1 when it isn't one
function menuSize(title) {
  const t = norm(title);
  for (const [re, size] of MENU_SIZES) if (re.test(t)) return size;
  return -1;
}

const storageKind = (title) => (/^ender chest\b/.test(norm(title)) ? "ec" : /backpack\b/.test(norm(title)) ? "bp" : null);

// "45-53" style ranges, for logs
function ranges(slots) {
  const out = [];
  for (const slot of slots) {
    const last = out[out.length - 1];
    if (last && last[1] === slot - 1) last[1] = slot;
    else out.push([slot, slot]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(",");
}

// the open menu read as a storage, or null when it isn't one we know
function readStorage() {
  if (!inventory.isOpen()) return null;
  const title = inventory.name();
  const size = menuSize(title);
  if (size < 0) return null;
  const items = inventory.openItems().filter((m) => m.slot >= NAV_ROW && m.slot < size && m.count > 0 && norm(m.name));
  const used = new Set(items.map((m) => m.slot));
  const free = [];
  for (let slot = NAV_ROW; slot < size; slot++) if (!used.has(slot)) free.push(slot);
  return {
    title,
    kind: storageKind(title),
    size,
    capacity: size - NAV_ROW,
    items,
    free,
    full: free.length === 0,
    empty: items.length === 0,
    // a stack of this item with room on top; whether the item stacks at all is the caller's to know
    partStack: (name) => items.some((m) => bare(m.name) === bare(name) && m.count < MAX_STACK),
    describe: () => `${size - NAV_ROW - free.length}/${size - NAV_ROW} used${free.length ? `, free ${ranges(free)}` : ", full"}`,
  };
}

module.exports = { readStorage, menuSize, storageKind, ranges, NAV_ROW };
