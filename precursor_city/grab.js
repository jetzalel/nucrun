// precursor grabber, run by this module only.
// before the run leaves the nucleus: /gfs the item, insta-buy it from the bazaar only if the sacks gave none, then
// swap it into the chosen hotbar slot from inside a menu opened by command (/av), the way a player would
// hypixel answers /gfs within ~0.25s; this only runs out when it stays silent (16:02 jungle key)
const GFS_WAIT_MS = 1200;
const BUY_TIMEOUT_MS = 30000;
const BUY_ARRIVE_MS = 4000;
// a /av sent right after /warp nucleus got no menu and no reply (21:02:18): sent again while nothing opens
const OPEN_WAIT_MS = 2000;
const OPEN_SENDS = 3;
const MOVE_CONFIRM_MS = 2000;
// refuse a buy over this multiple of the bazaar price, in case the book is thin or manipulated
const MAX_COST_FACTOR = 1.5;
const DEFAULT_MENU = "av";
const SACKS_EMPTY = /you have no .+ in your sacks/i;

// a buy outlives the run that started it: a helper can pause the macro, which drops the run mid-buy, and the next
// start waits for this one instead of buying again
let pendingBuy = null;
let sacksEmptyAt = 0;
on("chatReceive", (text) => {
  if (SACKS_EMPTY.test(util.stripColor(text))) sacksEmptyAt = Date.now();
});

// exact id, or the exact name when there's no id: "Yellow Goblin Egg" never counts as "Goblin Egg"
const isItem = (it, item) => !!it && it.count > 0 && (it.id ? it.id === item.id : util.stripColor(it.name || "").trim() === item.name);

function countOf(item) {
  let n = 0;
  for (let slot = 0; slot < 36; slot++) {
    const it = player.itemInfo(slot);
    if (isItem(it, item)) n += it.count;
  }
  return n;
}

function findSlot(item, notSlot) {
  for (let slot = 0; slot < 36; slot++) if (slot !== notSlot && isItem(player.itemInfo(slot), item)) return slot;
  return -1;
}

// a container menu lists its own N slots first, then main inventory 9-35 at N..N+26 and the hotbar at N+27..N+35
const menuSlot = (n, invSlot) => (invSlot < 9 ? n + 27 + invSlot : n + invSlot - 9);

// openItems may or may not include the player's slots: take the size whose mapping matches what we carry, else
// round the highest container slot up to a full row
function containerSize() {
  const open = new Map(inventory.openItems().map((s) => [s.slot, s]));
  const carried = inventory.items();
  for (const n of [9, 18, 27, 36, 45, 54]) {
    if (carried.length && carried.every((c) => { const o = open.get(menuSlot(n, c.slot)); return o && o.id === c.id && o.count === c.count; })) return n;
  }
  return Math.ceil((Math.max(-1, ...open.keys()) + 1) / 9) * 9;
}

// opts: { log, item: { label, id, name }, amount: n, slot: hotbar 0-8, menu: "av" }
// tick() returns null while it works, then { ok, source: "carried" | "sacks" | "bazaar" | null, why }
function createItemGrab(opts) {
  const item = opts.item;
  const menu = String(opts.menu || DEFAULT_MENU).trim().replace(/^\//, "") || DEFAULT_MENU;
  let g = null;

  function goTo(stage, minMs = 0, maxMs = minMs) {
    g.stage = stage;
    g.stageAt = Date.now();
    g.nextAt = Date.now() + math.randomInt(minMs, maxMs);
  }

  function end(ok, why) {
    if (inventory.isOpen()) inventory.close();
    g.result = { ok, source: g.source, why: why || "" };
    opts.log("GRAB", `${item.label}: ${ok ? "ready" : "not ready"}${g.source ? ` (${g.source})` : ""}${why ? `, ${why}` : ""}; carrying ${countOf(item)}`);
  }

  function startBuy() {
    const price = skyblock.price(item.id);
    const maxCost = price > 0 ? Math.ceil(price * opts.amount * MAX_COST_FACTOR) : undefined;
    opts.log("GRAB", `${item.label}: none in sacks, insta-buying ${opts.amount}${maxCost ? ` (max ${maxCost} coins)` : ""}`);
    const p = { handle: null, done: null, at: Date.now() };
    p.handle = helper.bazaarBuy({ item: item.name, amount: opts.amount, maxCost, onDone: (h) => { p.done = h; } });
    pendingBuy = p;
  }

  function step() {
    const now = Date.now();
    switch (g.stage) {
      case "check":
        if (pendingBuy) return goTo("buying");
        if (countOf(item) > 0) {
          g.source = "carried";
          return goTo("place", 300, 600);
        }
        opts.log("GRAB", `${item.label}: /gfs ${item.id.toLowerCase()} ${opts.amount}`);
        player.sendCommand(`gfs ${item.id.toLowerCase()} ${opts.amount}`);
        return goTo("sacks");
      case "sacks":
        if (countOf(item) > 0) {
          g.source = "sacks";
          return goTo("place", 100, 200);
        }
        if (sacksEmptyAt < g.stageAt && now - g.stageAt < GFS_WAIT_MS) return;
        startBuy();
        return goTo("buying");
      case "buying": {
        const p = pendingBuy;
        if (!p) return goTo("check");
        if (!p.done && now - p.at < BUY_TIMEOUT_MS) return;
        pendingBuy = null;
        if (!p.done && p.handle && p.handle.running()) p.handle.stop();
        const h = p.done || p.handle;
        if (!h || !h.successful()) return end(false, `bazaar buy failed (${h ? h.error() || "timed out" : "timed out"})`);
        opts.log("GRAB", `${item.label}: bought ${h.bought()} for ${Math.round(h.spent())} coins`);
        g.source = "bazaar";
        return goTo("arrive");
      }
      case "arrive":
        if (countOf(item) > 0) return goTo("place", 100, 200);
        if (now - g.stageAt < BUY_ARRIVE_MS) return;
        return end(false, `the bazaar said bought but no ${item.id} arrived`);
      case "place": {
        if (isItem(player.itemInfo(opts.slot), item)) return end(true);
        if (opts.slot === player.etherwarpSlot()) return end(true, `hotbar slot ${opts.slot + 1} holds your etherwarp item, left it where it is`);
        if (findSlot(item, opts.slot) < 0) return end(false, `no ${item.label} to move`);
        if (inventory.isOpen()) inventory.close();
        player.sendCommand(menu);
        g.opens++;
        return goTo("menu");
      }
      case "menu":
        if (inventory.isOpen()) return goTo("swap", 150, 300);
        if (now - g.stageAt < OPEN_WAIT_MS) return;
        if (g.opens < OPEN_SENDS) {
          opts.log("GRAB", `${item.label}: no menu ${OPEN_WAIT_MS / 1000}s after /${menu} #${g.opens}, sending it again`);
          return goTo("place", 300, 500);
        }
        return end(true, `/${menu} didn't open a menu (${g.opens} tries), ${item.label} not moved to slot ${opts.slot + 1}`);
      case "swap": {
        if (!inventory.isOpen()) return goTo("place");
        const from = findSlot(item, opts.slot);
        if (from < 0) return goTo("place");
        const n = containerSize();
        opts.log("GRAB", `${item.label}: /${menu} "${inventory.name()}" (${n} slots), inventory ${from} -> hotbar ${opts.slot + 1}`);
        // a swap click with the hotbar index as the button is pressing that number key over the item
        inventory.clickSlot(menuSlot(n, from), opts.slot, "SWAP");
        return goTo("moved");
      }
      case "moved":
        if (isItem(player.itemInfo(opts.slot), item)) return goTo("close", 100, 200);
        if (now - g.stageAt < MOVE_CONFIRM_MS) return;
        return end(true, `swap into hotbar slot ${opts.slot + 1} didn't take`);
      case "close":
        return end(true);
    }
  }

  return {
    begin() {
      g = { stage: null, stageAt: 0, nextAt: 0, opens: 0, source: null, result: null };
      goTo("check");
    },

    tick() {
      if (!g) return null;
      if (g.result) return g.result;
      if (Date.now() < g.nextAt) return null;
      step();
      return g.result;
    },

    // leaves a bazaar buy running on purpose (see pendingBuy)
    stop() {
      if (g && !g.result && inventory.isOpen()) inventory.close();
      g = null;
    },
  };
}

module.exports = { createItemGrab };
