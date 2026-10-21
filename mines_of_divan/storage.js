// takes items out of /ec pages and /bp slots: the divan tool stash in reverse. storages are opened in order and
// every wanted item one holds is shift-clicked out before moving on; what no storage had is reported back
const STORAGE_ENTRY = /^\/?(ec|bp)\s*#?(\d{1,2})$/;
const OPEN_TIMEOUT_MS = 6000;
const MAX_OPEN_TRIES = 2;
const MOVE_CONFIRM_MS = 700;
// tools never stack, so one that won't shift-click out twice means the inventory has no free slot
const MAX_CLICKS_PER_SLOT = 2;
const GRAB_TIMEOUT_MS = 60000;
// backpack menus spend their top row on navigation, so the size follows the backpack tier
const BACKPACK_SIZES = { small: 18, medium: 27, large: 36, greater: 45, jumbo: 54 };
const ENDER_CHEST_SIZE = 54;

const norm = (text) => util.stripColor(String(text || "")).replace(/ /g, " ").trim().toLowerCase();
const matches = (match, item) => !!item && item.count > 0 && (match.name.test(norm(item.name)) || match.id.test(item.id || ""));

// "ec 5, bp 1" -> ["ec 5", "bp 1"]; bad entries go to warn() and are skipped
function parseStorages(text, warn) {
  const list = [];
  for (const raw of String(text || "").split(/[,;]/)) {
    const entry = raw.trim().toLowerCase();
    if (!entry) continue;
    const m = STORAGE_ENTRY.exec(entry);
    const n = m ? parseInt(m[2], 10) : 0;
    if (!m || n < 1 || n > (m[1] === "ec" ? 9 : 20)) {
      warn(`ignoring storage "${raw.trim()}", use ec 1-9 or bp 1-20`);
      continue;
    }
    const command = `${m[1]} ${n}`;
    if (!list.includes(command)) list.push(command);
  }
  return list;
}

function inInventory(match) {
  for (let slot = 0; slot < 36; slot++) if (matches(match, player.itemInfo(slot))) return true;
  return false;
}

// opts: { log, storages: ["ec 5", ...], items: [{ label, match: { name, id } }] }
// the result's `emptied` lists the storages read that hold none of the items (wanted or not) once they're left
// an item already in the inventory is never taken again, so one of each at most
function createStorageGrab(opts) {
  let g = null;
  const wanted = () => opts.items.filter((it) => !inInventory(it.match));
  const current = () => opts.storages[g.index];

  function closeGui() {
    if (inventory.isOpen()) inventory.close();
  }

  function wait(minMs, maxMs) {
    g.nextAt = Date.now() + math.randomInt(minMs, maxMs);
  }

  function goTo(stage, minMs = 250, maxMs = 450) {
    g.stage = stage;
    g.stageAt = Date.now();
    wait(minMs, maxMs);
  }

  function isTargetOpen() {
    if (!inventory.isOpen()) return false;
    const title = norm(inventory.name());
    return current().startsWith("bp") ? title.includes("backpack") : title.includes("ender chest");
  }

  function containerSize() {
    // trust the menu itself when it lists every slot, otherwise fall back to what the title says
    const slots = inventory.openItems().map((item) => item.slot);
    const top = slots.length > 0 ? Math.max(...slots) + 1 : 0;
    if (top > 0 && top % 9 === 0 && slots.length === top) return top;
    const title = norm(inventory.name());
    if (title.includes("ender chest")) return ENDER_CHEST_SIZE;
    for (const tier of Object.keys(BACKPACK_SIZES)) if (title.startsWith(tier + " backpack")) return BACKPACK_SIZES[tier];
    return -1;
  }

  // checked as a storage is left, so one just cleared out counts too
  function noteEmpty() {
    if (!g.read || !isTargetOpen()) return;
    const menu = inventory.openItems().filter((item) => item.slot < g.size);
    if (!menu.some((m) => opts.items.some((it) => matches(it.match, m)))) g.emptied.push(current());
  }

  function next(why) {
    if (why) opts.log("STORAGE", `/${current()}: ${why}`);
    noteEmpty();
    closeGui();
    g.index++;
    g.opens = 0;
    g.size = -1;
    g.read = false;
    g.clicks = {};
    if (g.index >= opts.storages.length || wanted().length === 0) return end(null);
    goTo("open", 500, 800);
  }

  // a clicked item counts as taken once it shows up in the inventory
  function flush() {
    const want = wanted();
    for (const it of g.pending) {
      if (want.includes(it)) continue;
      g.taken.push(it.label);
      opts.log("STORAGE", `took ${it.label} from /${current()}`);
    }
    g.pending = g.pending.filter((it) => want.includes(it));
    return want;
  }

  function end(why) {
    if (g.index < opts.storages.length) {
      flush();
      noteEmpty();
    }
    closeGui();
    const missing = wanted().map((it) => it.label);
    const unread = g.unread ? `${g.unread} storage(s) couldn't be read` : "not in any storage";
    g.result = { missing, taken: g.taken.slice(), why: why || (missing.length ? unread : ""), emptied: g.emptied.slice() };
    opts.log("STORAGE", `done: took ${g.taken.length ? g.taken.join(", ") : "nothing"}`
      + (missing.length ? `, missing ${missing.join(", ")} (${g.result.why})` : ""));
  }

  function step() {
    const now = Date.now();
    switch (g.stage) {
      case "open":
        if (g.opens >= MAX_OPEN_TRIES) {
          g.unread++;
          return next("never opened, check that page or backpack exists");
        }
        closeGui();
        player.sendCommand(current());
        g.opens++;
        goTo("waitOpen", 0, 0);
        return;
      case "waitOpen":
        if (!isTargetOpen()) {
          if (now - g.stageAt > OPEN_TIMEOUT_MS) goTo("open", 500, 900);
          return;
        }
        // contents arrive a moment after the title, give them time before reading the menu
        goTo("inspect", 400, 700);
        return;
      case "inspect":
        if (!isTargetOpen()) return goTo("open", 300, 500);
        g.size = containerSize();
        if (g.size < 0) {
          g.unread++;
          return next(`couldn't tell the size of "${inventory.name()}"`);
        }
        g.read = true;
        opts.log("STORAGE", `opened "${inventory.name()}" (size ${g.size}), looking for ${wanted().map((it) => it.label).join(", ")}`);
        goTo("take", 0, 0);
        return;
      case "take": {
        if (!isTargetOpen()) return goTo("open", 300, 500);
        const want = flush();
        if (want.length === 0) return end(null);
        const menu = inventory.openItems().filter((item) => item.slot < g.size);
        let pick = null;
        for (const it of want) {
          const item = menu.find((m) => matches(it.match, m));
          if (item) {
            pick = { it, slot: item.slot };
            break;
          }
        }
        if (!pick) {
          // the menu can drop an item a tick before the inventory shows it
          if (Object.values(g.clicks).some((c) => now - c.at < MOVE_CONFIRM_MS)) return;
          return next(Object.keys(g.clicks).length ? null : `none of ${want.map((it) => it.label).join(", ")} here`);
        }
        const tries = g.clicks[pick.slot] || { count: 0, at: 0 };
        if (tries.count > 0 && now - tries.at < MOVE_CONFIRM_MS) return;
        if (tries.count >= MAX_CLICKS_PER_SLOT) return end(`inventory full, ${pick.it.label} stayed in /${current()}`);
        inventory.clickSlot(pick.slot, 0, "QUICK_MOVE");
        g.clicks[pick.slot] = { count: tries.count + 1, at: now };
        if (!g.pending.includes(pick.it)) g.pending.push(pick.it);
        wait(250, 450);
        return;
      }
    }
  }

  return {
    begin() {
      g = { index: -1, stage: null, stageAt: 0, nextAt: 0, opens: 0, size: -1, read: false, clicks: {}, pending: [], taken: [], emptied: [], unread: 0, result: null, startedAt: Date.now() };
      // index starts at -1 so next() lands on the first storage, or ends right away when nothing is wanted
      next(null);
    },

    // null while it works, then { missing: [labels], taken: [labels], why, emptied: ["ec 5", ...] }
    tick() {
      if (!g) return null;
      if (!g.result && Date.now() - g.startedAt > GRAB_TIMEOUT_MS) end("timed out");
      if (g.result) return g.result;
      if (Date.now() < g.nextAt) return null;
      step();
      return g.result;
    },

    stop() {
      if (g && !g.result) closeGui();
      g = null;
    },
  };
}

module.exports = { createStorageGrab, parseStorages };
