// goblin grabber, run by this module only.
// before the run leaves the nucleus: /gfs the item, insta-buy it from the bazaar only if the sacks gave none, then
// swap it into the chosen hotbar slot
// hypixel answers /gfs within ~0.25s, but drops one sent on the heels of /warp nucleus with no reply at all
// (every precursor grab 10-22..10-23): silence means send it again, only buy once every send went unanswered
const GFS_WAIT_MS = 1200;
const GFS_SENDS = 3;
const BUY_TIMEOUT_MS = 30000;
const BUY_ARRIVE_MS = 4000;
const MOVE_CONFIRM_MS = 2000;
const GUI_CLOSE_MS = 2000;
// refuse a buy over this multiple of the bazaar price, in case the book is thin or manipulated
const MAX_COST_FACTOR = 1.5;
const SACKS_EMPTY = /you have no .+ in your sacks/i;
const CANT_AFFORD = /cannot afford/i;
// polinex's buyer backs out on a lag spike (11-22 06:04: "Bazaar confirmation does not match 10 x Precursor
// Apparatus" at 1-2 fps, the run then skipped precursor and ended); tried again this many times, a short pause apart
const BUY_RETRIES = 2;
const BUY_RETRY_MS = [1500, 2500];
const CONFIRM_SCREEN = /confirm/i;
// before these nothing of ours is open
const MENU_STAGES = ["buying", "swap", "moved", "close"];
// another polinex helper (auto soulflow) has the menus: in nuc run only
// a screen of ours still closing as it ends: nothing moves before it has
const CLOSING_MS = 2000;
const closing = (at) => Date.now() - at < CLOSING_MS && !!(globalThis.__nucMenu && globalThis.__nucMenu());
const helperBusy = () => !!(globalThis.__nucHelper && globalThis.__nucHelper());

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

// opts: { log, item: { label, id, name }, amount: n, slot: hotbar 0-8 }
// tick() returns null while it works, then { ok, source: "carried" | "sacks" | "bazaar" | null, why }
function createItemGrab(opts) {
  const item = opts.item;
  let g = null;

  function goTo(stage, minMs = 0, maxMs = minMs) {
    g.stage = stage;
    g.stageAt = Date.now();
    g.nextAt = Date.now() + math.randomInt(minMs, maxMs);
  }

  function end(ok, why) {
    if (inventory.isOpen()) inventory.close();
    g.endedAt = Date.now();
    g.result = { ok, source: g.source, why: why || "", buyFailed: !ok && !!g.buyFailed };
    opts.log("GRAB", `${item.label}: ${ok ? "ready" : "not ready"}${g.source ? ` (${g.source})` : ""}${why ? `, ${why}` : ""}; carrying ${countOf(item)}`);
  }

  function startBuy(amount = opts.amount) {
    const price = skyblock.price(item.id);
    const maxCost = price > 0 ? Math.ceil(price * amount * MAX_COST_FACTOR) : undefined;
    g.buyTries = (g.buyTries || 0) + 1;
    opts.log("GRAB", `${item.label}: ${amount < opts.amount ? "can't afford the stock" : g.buyTries > 1 ? `try ${g.buyTries}` : "none in sacks"}, insta-buying ${amount}${maxCost ? ` (max ${maxCost} coins)` : ""}`);
    g.confirmSeen = null;
    const p = { handle: null, done: null, at: Date.now(), amount };
    p.handle = helper.bazaarBuy({ item: item.name, amount, maxCost, onDone: (h) => { p.done = h; } });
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
        return goTo("gfs");
      case "gfs":
        g.gfsSends++;
        opts.log("GRAB", `${item.label}: /gfs ${item.id.toLowerCase()} ${opts.amount}${g.gfsSends > 1 ? ` #${g.gfsSends}, no sacks reply to the last one` : ""}`);
        player.sendCommand(`gfs ${item.id.toLowerCase()} ${opts.amount}`);
        return goTo("sacks");
      case "sacks":
        if (countOf(item) > 0) {
          g.source = "sacks";
          return goTo("place", 100, 200);
        }
        if (sacksEmptyAt < g.stageAt && now - g.stageAt < GFS_WAIT_MS) return;
        if (sacksEmptyAt < g.stageAt && g.gfsSends < GFS_SENDS) return goTo("gfs", 300, 500);
        startBuy();
        return goTo("buying");
      case "rebuy":
        startBuy(g.rebuyAmount);
        return goTo("buying");
      case "buying": {
        const p = pendingBuy;
        if (!p) return goTo("check");
        // what the confirm screen showed, for when the buyer backs out of it
        if (!g.confirmSeen && inventory.isOpen() && CONFIRM_SCREEN.test(inventory.name() || "")) {
          const items = (inventory.openItems() || []).filter((it) => it && it.name && !/^\s*$/.test(it.name) && !/glass pane/i.test(it.name));
          g.confirmSeen = `"${inventory.name()}": ${items.map((it) => `${util.stripColor(it.name)}${it.count > 1 ? ` x${it.count}` : ""}${it.lore && it.lore.length ? ` [${it.lore.map((l) => util.stripColor(l)).filter(Boolean).slice(0, 4).join(" | ")}]` : ""}`).join("; ") || "nothing"}`;
        }
        if (!p.done && now - p.at < BUY_TIMEOUT_MS) return;
        pendingBuy = null;
        if (!p.done && p.handle && p.handle.running()) p.handle.stop();
        const h = p.done || p.handle;
        if (!h || !h.successful()) {
          // a late sacks reply or a manual /gfs during the buy still leaves us carrying it (17:16:54)
          if (countOf(item) > 0) {
            g.source = "carried";
            return goTo("place", 100, 200);
          }
          const why = h ? h.error() || "timed out" : "timed out";
          // the purse covers one for this run though not the stock of ten (20:44: 10 apparatus ~13.5M, refused)
          if (CANT_AFFORD.test(why) && p.amount > 1) {
            startBuy(1);
            return goTo("buying");
          }
          if (g.confirmSeen) opts.log("GRAB", `${item.label}: the confirm screen showed ${g.confirmSeen}`);
          if (!CANT_AFFORD.test(why) && (g.buyTries || 0) <= BUY_RETRIES) {
            opts.log("GRAB", `${item.label}: bazaar buy failed (${why}), buying again (${g.buyTries}/${BUY_RETRIES})`);
            g.rebuyAmount = p.amount;
            return goTo("rebuy", BUY_RETRY_MS[0], BUY_RETRY_MS[1]);
          }
          // short of coins keeps the old way (the module checks whether it was handed in already); any other failure
          // stops the module before it travels with nothing to hand in, and the governor retries it from the nucleus
          g.buyFailed = !CANT_AFFORD.test(why);
          return end(false, `bazaar buy failed (${why})${CANT_AFFORD.test(why) ? ": not enough coins in your purse" : g.buyTries > 1 ? ` after ${g.buyTries} tries` : ""}`);
        }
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
        if (player.isGuiOpen()) {
          g.guiWaitAt = now;
          inventory.close();
        }
        return goTo("swap", 100, 200);
      }
      case "swap": {
        if (player.isGuiOpen()) {
          if (!g.guiWaitAt) g.guiWaitAt = now;
          if (now - g.guiWaitAt >= GUI_CLOSE_MS) return end(false, "couldn't close the screen for the hotbar swap");
          inventory.close();
          return goTo("swap", 100, 200);
        }
        g.guiWaitAt = 0;
        const from = findSlot(item, opts.slot);
        if (from < 0) return goTo("place");
        opts.log("GRAB", `${item.label}: inventory ${from} -> hotbar ${opts.slot + 1}`);
        const move = { done: null, at: 0 };
        g.move = move;
        goTo("moved");
        inventory.moveToHotbar(from, opts.slot, (ok) => { move.done = ok; move.at = Date.now(); });
        return;
      }
      case "moved":
        if (!g.move || g.move.done === null) return;
        if (!g.move.done) return end(true, `swap into hotbar slot ${opts.slot + 1} didn't take`);
        if (isItem(player.itemInfo(opts.slot), item)) return goTo("close", 100, 200);
        if (now - g.move.at < MOVE_CONFIRM_MS) return;
        return end(true, `swap into hotbar slot ${opts.slot + 1} didn't take`);
      case "close":
        return end(true);
    }
  }

  return {
    begin() {
      g = { stage: null, stageAt: 0, nextAt: 0, move: null, gfsSends: 0, source: null, result: null, guiWaitAt: 0 };
      goTo("check");
    },

    tick() {
      if (!g) return null;
      if (g.result) return closing(g.endedAt) ? null : g.result;
      if (Date.now() < g.nextAt || helperBusy()) return null;
      step();
      return g.result;
    },

    // leaves a bazaar buy running on purpose (see pendingBuy)
    stop() {
      // 11-25 00:27: closing auto soulflow's bazaar failed its buy and polinex stopped the macro
      if (g && !g.result && MENU_STAGES.includes(g.stage) && !helperBusy() && inventory.isOpen()) inventory.close();
      g = null;
    },
  };
}

module.exports = { createItemGrab };
