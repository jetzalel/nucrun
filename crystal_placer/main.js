// crystal placer: places all five crystals in the crystal nucleus. the governor starts it once all five are
// collected; it also works as a module of its own
const createTracer = require("./trace");
const createRunner = require("./run");

const argb = (a, rgb) => ((a << 24) | rgb) | 0;

const tracer = createTracer();
const runner = createRunner(tracer, () => runModule.toggle(false));

// one module that runs the placer: a separate marker module turned out to be the one people turned on (its keybind
// did nothing)
const runModule = module.create({
  name: "Crystal Placer",
  description: "Etherwarps beside each crystal box at the Crystal Nucleus, places all five, then walks onto the loot",
  category: "QOL",
  restoreEnabled: false,
  onEnable: () => runner.start(),
  onDisable: () => { if (runner.running()) runner.abort("toggled off"); },
});
module.export(runModule);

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
