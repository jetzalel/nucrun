// crystal placer: places all five crystals in the crystal nucleus. the governor will start it once all five are
// collected; for now it's a module of its own
const createTracer = require("./trace");
const createRunner = require("./run");
const { findSlots, logEntities } = require("./run");

const argb = (a, rgb) => ((a << 24) | rgb) | 0;
const COLORS = { Amber: 0xFFAA00, Amethyst: 0xAA00AA, Jade: 0x55FF55, Sapphire: 0x5555FF, Topaz: 0xFFFF55 };
const DONE_COLOR = 0xFFFFFF;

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

on("tick", () => {
  tracer.onTick();
  runner.tick();
  if (tickCount++ % 20 !== 0 || runner.running()) return;
  seen = skyblock.location() === "CRYSTAL_HOLLOWS" ? Object.values(findSlots()) : [];
});

on("render2d", () => runner.draw());

on("render3d", () => {
  const list = runner.running() ? runner.slots() : seen;
  for (const s of list) {
    const x = Math.floor(s.x), y = Math.floor(s.y), z = Math.floor(s.z);
    const color = s.done ? DONE_COLOR : COLORS[s.name];
    esp.blockOutline(x, y, z, argb(0xFF, color));
    if (s.current) esp.blockFill(x, y, z, argb(0x60, color));
  }
});
