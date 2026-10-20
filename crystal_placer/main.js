// crystal placer: places all five crystals in the crystal nucleus. the governor starts it once all five are
// collected; it also works as a module of its own
const createTracer = require("./trace");
const createRunner = require("./run");

const argb = (a, rgb) => ((a << 24) | rgb) | 0;

module.export(module.create({
  name: "Crystal Placer",
  description: "Marks the five crystal slots around the Crystal Nucleus (needs to be on for the run too)",
  category: "QOL",
}));

const tracer = createTracer();
const clickUncollected = BooleanSetting("Click Uncollected", "Test switch: click slots whose crystal isn't collected yet too (the game answers 'You have not found this Crystal yet!')", false);
const runner = createRunner(tracer, () => runModule.toggle(false), { clickUncollected: () => clickUncollected.value });

const runModule = module.create({
  name: "Crystal Placer Run",
  description: "Etherwarps beside each crystal box at the Crystal Nucleus, places all five, then walks onto the loot",
  category: "QOL",
  settings: [clickUncollected],
  onEnable: () => runner.start(),
  onDisable: () => { if (runner.running()) runner.abort("toggled off"); },
});

on("worldLoad", () => {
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
});

on("render2d", () => runner.draw());

// only the barrier block the run is about to click is drawn (outlining the slots' label columns read as a target)
on("render3d", () => {
  const t = runner.target();
  if (t) {
    esp.blockFill(t.x, t.y, t.z, argb(0x60, 0xFFFFFF));
    esp.blockOutline(t.x, t.y, t.z, argb(0xFF, 0xFFFFFF));
  }
});
