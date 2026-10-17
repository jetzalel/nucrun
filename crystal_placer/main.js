// crystal placer: places all five crystals in the crystal nucleus. the governor will start it once all five are
// collected; for now it's a module of its own
const createTracer = require("./trace");
const createRunner = require("./run");
const { findSlots, logEntities, textOf } = require("./run");

const argb = (a, rgb) => ((a << 24) | rgb) | 0;
const COLORS = { Amber: 0xFFAA00, Amethyst: 0xAA00AA, Jade: 0x55FF55, Sapphire: 0x5555FF, Topaz: 0xFFFF55 };
const DONE_COLOR = 0xFFFFFF;
// a slot whose label hasn't loaded yet
const UNKNOWN_COLOR = 0xAAAAAA;
const RECORD_LIMIT_MS = 120000;

module.export(module.create({
  name: "Crystal Placer",
  description: "Marks the five crystal slots around the Crystal Nucleus (needs to be on for the run too)",
  category: "QOL",
  settings: [
    ButtonSetting("Log Nucleus Entities", "Writes every entity around the nucleus to latest.log ([NUC] lines), to check the slot matching", () => {
      const n = logEntities((kind, msg) => script.log(`[NUC] ${kind} ${msg}`));
      script.chat(`§dCrystal Placer: §f${n} entities around the nucleus written to latest.log`);
    }),
  ],
}));

const tracer = createTracer();
const runner = createRunner(tracer, () => runModule.toggle(false));

// manual mode: place a crystal by hand with this on and it logs exactly what you clicked (the block and entity under
// your crosshair, where you stood, what you held) and the chat that came back, so the run can click the same thing
let recordUntil = 0;
const clicks = [];
const recordModule = module.create({
  name: "Crystal Placer Recorder",
  description: "Logs what you right click at the nucleus ([NUC] REC lines in latest.log). Toggle on, place a crystal by hand, toggle off. Stops after 2 min",
  category: "QOL",
  onEnable: () => {
    tracer.start("manual placing recording");
    recordUntil = Date.now() + RECORD_LIMIT_MS;
    for (const s of findSlots()) script.log(`[NUC] REC slot ${s.key} ${s.name || "?"} stands ${s.ids.join(",")} "${s.text}"`);
    script.chat("§dCrystal Placer: §frecording, place a crystal by hand, then toggle the recorder off");
  },
  onDisable: () => {
    if (!tracer.active() || runner.running()) return;
    tracer.stop("recorder toggled off");
    script.chat("§dCrystal Placer: §frecording saved to latest.log ([NUC] REC lines)");
  },
});

function logClick(c) {
  const p = player.pos();
  const block = player.mouseOverBlock();
  const e = entity.mouseOver();
  const near = findSlots().sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
  script.log(`[NUC] REC ${c.name} at ${p.x.toFixed(2)} ${p.y.toFixed(2)} ${p.z.toFixed(2)} look ${player.yaw().toFixed(1)}/${player.pitch().toFixed(1)} held "${util.stripColor(player.heldItemName() || "")}"`
    + ` | block ${block ? `${block.x} ${block.y} ${block.z} ${world.blockAt(block.x, block.y, block.z)}` : "none"}`
    + ` | entity ${e ? `${e.id} ${e.type} at ${e.x.toFixed(2)} ${e.y.toFixed(2)} ${e.z.toFixed(2)} "${textOf(e)}"` : "none"}`
    + ` | nearest slot ${near ? `${near.key} ${near.name || "?"} "${near.text}" ${Math.hypot(near.x - p.x, near.z - p.z).toFixed(1)} out` : "none"}`);
}

const runModule = module.create({
  name: "Crystal Placer Run",
  description: "Walks to each crystal slot at the Crystal Nucleus and places all five crystals",
  category: "QOL",
  onEnable: () => runner.start(),
  onDisable: () => { if (runner.running()) runner.abort("toggled off"); },
});

// outside a run the slots are re-read now and then, just for the outlines
let seen = [];
let tickCount = 0;

on("worldLoad", () => {
  seen = [];
  if (runner.running()) runner.abort("world changed");
});

on("death", (message) => {
  tracer.onDeath(message);
  if (runner.running()) runner.abort("died");
});

on("chatReceive", (message) => tracer.onChat(message));

// clicks are only stamped here and logged from the tick (crosshair reads belong on the client thread)
const CLICK_PACKETS = [packet.SERVERBOUND_USE_ITEM_ON, packet.SERVERBOUND_INTERACT, packet.SERVERBOUND_USE_ITEM];
on("packetSend", (ev) => {
  if (recordModule.enabled() && CLICK_PACKETS.includes(ev.name)) clicks.push({ name: ev.name, ms: Date.now() });
});

on("tick", () => {
  tracer.onTick();
  runner.tick();
  if (clicks.length) {
    // one line per tick is enough: a right click often sends two of these at once
    const c = clicks.splice(0);
    logClick({ name: [...new Set(c.map((x) => x.name))].join("+") });
  }
  if (recordModule.enabled() && Date.now() > recordUntil) {
    recordModule.toggle(false);
    script.chat("§dCrystal Placer: §frecording stopped after 2 min, saved to latest.log");
  }
  if (tickCount++ % 20 !== 0 || runner.running()) return;
  seen = skyblock.location() === "CRYSTAL_HOLLOWS" ? Object.values(findSlots()) : [];
});

on("render2d", () => runner.draw());

// each slot gets a thin outline where its labels float (nothing to click there); the barrier block the run is about
// to click gets the fill
on("render3d", () => {
  const list = runner.running() ? runner.slots() : seen;
  for (const s of list) {
    const color = s.done ? DONE_COLOR : COLORS[s.name] || UNKNOWN_COLOR;
    esp.blockOutline(Math.floor(s.x), Math.floor(s.y), Math.floor(s.z), argb(0x80, color));
  }
  const t = runner.target();
  if (t) {
    esp.blockFill(t.x, t.y, t.z, argb(0x60, 0xFFFFFF));
    esp.blockOutline(t.x, t.y, t.z, argb(0xFF, 0xFFFFFF));
  }
});
