const EQUIPPED = /equipped/i;
const EQUIPPED_LOADOUT = /equipped loadout (\d{1,2})\b/i;
const OPEN_TIMEOUT_MS = 6000;
const CONFIRM_RETRY_MS = 600;
const MAX_CLICKS = 3;

let equipped = -1;
const lines = [];
on("chatReceive", (text) => {
  const t = util.stripColor(text || "");
  lines.push({ at: Date.now(), text: t });
  if (lines.length > 20) lines.shift();
  const m = EQUIPPED_LOADOUT.exec(t);
  if (m) equipped = parseInt(m[1], 10);
});

const since = (at, re) => lines.find((l) => l.at >= at && re.test(l.text)) || null;
const menuSlot = (n) => 14 + Math.floor((n - 1) / 3) * 9 + (n - 1) % 3;

function createLoadoutSwap(opts) {
  let s = null;

  function end(ok, why) {
    if (inventory.isOpen()) inventory.close();
    s = null;
    return { ok, why };
  }

  return {
    reset() {
      s = null;
    },

    tick(target) {
      const now = Date.now();
      if (!s) {
        if (equipped === target) return { ok: true, why: `loadout ${target} is already on` };
        player.sendCommand("loadout");
        opts.log("LOADOUT", `/loadout to equip loadout ${target} (was ${equipped < 0 ? "unknown" : equipped})`);
        s = { stage: "open", sentAt: now, clicks: 0, clickAt: 0, clickAfter: 0 };
        return null;
      }
      if (s.stage === "open") {
        if (!inventory.isOpen() || !/loadout/i.test(inventory.name())) {
          return now - s.sentAt > OPEN_TIMEOUT_MS ? end(false, "loadout menu never opened") : null;
        }
        if (!s.clickAfter) {
          s.clickAfter = now + 300 + Math.random() * 300;
          return null;
        }
        if (now < s.clickAfter) return null;
        s.stage = "confirm";
      }
      const got = since(s.sentAt, EQUIPPED);
      if (got) {
        const m = EQUIPPED_LOADOUT.exec(got.text);
        equipped = m ? parseInt(m[1], 10) : target;
        return end(true, `equipped loadout ${target} ("${got.text}") after ${s.clicks} click(s)`);
      }
      if (s.clicks && now - s.clickAt < CONFIRM_RETRY_MS) return null;
      if (s.clicks >= MAX_CLICKS) {
        const clicks = s.clicks;
        equipped = -1;
        opts.say(`§eno confirmation for loadout ${target}, carrying on`);
        return end(true, `no "equipped" line after ${clicks} clicks on loadout ${target}, carrying on`);
      }
      if (!inventory.isOpen()) return null;
      const slot = menuSlot(target);
      inventory.clickSlot(slot, 0, "PICKUP");
      s.clicks++;
      s.clickAt = now;
      opts.log("LOADOUT", `clicked loadout ${target} (menu slot ${slot}) #${s.clicks}`);
      return null;
    },
  };
}

module.exports = { createLoadoutSwap };
