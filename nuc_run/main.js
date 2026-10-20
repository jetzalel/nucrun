// nuc run: every crystal module in one folder script, run by the governor macro. the module files are copied in by
// dev/build_nuc_run.js (prefixed, wrapped so each gets its own script store); edit the module folders and rebuild.
// grep latest.log for "[GOV]"
const createGovernor = require("./governor");
const createBalTimer = require("./baltimer");

// hooks only run while the first module (the gate) is on, so it's made before any mounted module makes its own
const gate = module.create({
  name: "Nuc Run Watchers",
  description: "Keeps every nuc run module's watchers going (bal's cage, the robot, the king, the keepers, the guardians). Needs to be on for the Nuc Run macro",
  category: "QOL",
});
module.export(gate);

const strip = (s) => util.stripColor(s || "");
function log(kind, msg) {
  script.log(`[GOV] ${kind} ${msg}`);
}

// death and pause hooks go in before the modules' own, so the governor knows a run is being dropped before it ends
let governor = null;
let deathAt = 0;
on("death", () => {
  deathAt = Date.now();
  if (governor) governor.interrupt("died");
});

// each module gets its own store keys (they all used "origin", "structureOffset", ... in their own scripts)
function storeFor(ns) {
  const k = (key) => `${ns}.${key}`;
  return {
    name: () => script.name(),
    log: (m) => script.log(m),
    info: (m) => script.info(m),
    warn: (m) => script.warn(m),
    error: (m) => script.error(m),
    chat: (m) => script.chat(m),
    get: (key) => script.get(k(key)),
    getOr: (key, fallback) => script.getOr(k(key), fallback),
    set: (key, value) => script.set(k(key), value),
    has: (key) => script.has(k(key)),
    remove: (key) => script.remove(k(key)),
    keys: () => Array.from(script.keys()).filter((x) => x.startsWith(`${ns}.`)).map((x) => x.slice(ns.length + 1)),
    readJson: (p) => script.readJson(p),
    after: (t, fn) => script.after(t, fn),
    every: (t, fn) => script.every(t, fn),
    clearTimer: (id) => script.clearTimer(id),
  };
}

const SHARED = ["travel", "locate", "runstat"];
const handles = {};
const runEvents = [];

// loads <prefix>_main.js with its own require (files of that module, then the shared ones), store and module shim
function mount(prefix, key) {
  const cache = {};
  const store = storeFor(key);
  function req(path) {
    const name = path.replace(/^\.\//, "").replace(/\.js$/, "");
    if (cache[name]) return cache[name].exports;
    const factory = require(`./${SHARED.includes(name) ? "shared" : prefix}_${name}`);
    const m = {
      exports: {},
      create: (cfg) => (handles[cfg.name] = module.create(cfg)),
      export: () => {},
      get: (n) => module.get(n),
    };
    cache[name] = m;
    m.exports = factory(store, req, m, m.exports);
    if (name === "runstat") m.exports.listen((ev) => runEvents.push({ key, ev }));
    return m.exports;
  }
  req("main");
}

mount("jungle", "jungle");
mount("precursor", "precursor");
mount("goblin", "goblin");
mount("divan", "divan");
mount("bal", "bal");
mount("placer", "placer");

function toggleModule(name) {
  return {
    start: () => handles[name].toggle(true),
    stop: () => handles[name].toggle(false),
    enabled: () => handles[name].enabled(),
  };
}

const modules = {
  jungle: {
    title: "Jungle Skip",
    start: () => handles["Jungle Temple Run"].toggle(true),
    stop() {
      handles["Jungle Temple Run"].toggle(false);
      // the run hands over to the skip and turns itself off; the skip module's off switch aborts a running skip
      const s = handles["Jungle Temple Skip"];
      if (!s.enabled()) s.toggle(true);
      s.toggle(false);
    },
    enabled: () => handles["Jungle Temple Run"].enabled() || handles["Jungle Temple Skip"].enabled(),
  },
  precursor: { title: "Precursor", ...toggleModule("Precursor Run") },
  goblin: { title: "Goblin", ...toggleModule("Goblin Holdout Run") },
  divan: { title: "Mines of Divan", ...toggleModule("Mines of Divan Run") },
  bal: { title: "Bal", ...toggleModule("Bal Starter") },
  placer: { title: "Crystal Placer", ...toggleModule("Crystal Placer Run") },
};

const loop = BooleanSetting("Loop", "After placing all five, start the next run in the same lobby (stops when an item runs out)", true);
const balTimer = createBalTimer(log);

const mac = macro.create({
  name: "Nuc Run",
  description: "Runs every crystal area in the fastest order, warps to the nucleus when that's quicker, fits Bal in around his respawn, then places all five",
  settings: [loop],
});

governor = createGovernor({
  log,
  say: (m) => script.chat(`§6Nuc Run: §f${m}`),
  pos: () => player.pos(),
  onGround: () => player.onGround(),
  inHollows: () => /CRYSTAL_(HOLLOWS|NUCLEUS)/.test(skyblock.location()),
  structures: () => Array.from(skyblock.chStructures()),
  tablist: () => Array.from(skyblock.tablist()),
  sendCommand: (c) => player.sendCommand(c),
  store: storeFor("gov"),
  modules,
  balTimer,
  loop: () => loop.value,
  onStop: () => {
    const ref = macro.get("Nuc Run");
    if (ref && ref.isRunning()) ref.stop();
  },
});

mac.onEnable(() => {
  if (!gate.enabled()) gate.toggle(true);
  mac.setState("NUC_RUN");
  governor.start();
});
mac.onDisable(() => {
  if (governor.running()) governor.stop("macro stopped");
});
mac.onResume(() => governor.resume());
mac.onState("NUC_RUN", () => {});
mac.hud(() => governor.hud() || "Nuc Run idle");

const chat = [];
on("chatReceive", (text) => {
  chat.push(strip(text));
});

// a lobby change shows as the scanner's fixed structures moving (bal's point drifts, so it's left out)
let lobbySig = null;
function lobbySignature() {
  const pts = Array.from(skyblock.chStructures()).filter((s) => s.name !== "Bal").map((s) => `${s.name}@${Math.round(s.x)},${Math.round(s.z)}`).sort();
  return pts.length ? pts.join(";") : null;
}

let tickNo = 0;
let wasPaused = false;
on("tick", () => {
  while (chat.length) balTimer.onChat(chat.shift());
  while (runEvents.length) {
    const e = runEvents.shift();
    governor.onRunEvent(e.key, e.ev);
  }
  if (++tickNo % 20 === 0 && /CRYSTAL_(HOLLOWS|NUCLEUS)/.test(skyblock.location())) {
    const sig = lobbySignature();
    if (sig && lobbySig && sig !== lobbySig) {
      log("LOBBY", "structures moved: new lobby, bal timer reset");
      balTimer.reset();
      if (governor.running()) governor.stop("lobby changed");
    }
    if (sig) lobbySig = sig;
  }
  const ref = macro.get("Nuc Run");
  const paused = !!ref && ref.isPaused();
  if (paused && !wasPaused) governor.interrupt("macro paused (failsafe or break)");
  if (!paused && wasPaused) governor.resume();
  wasPaused = paused;
  // back on our feet after a death: run the dropped task again
  if (deathAt && Date.now() - deathAt > 3000 && player.health() > 0) {
    deathAt = 0;
    governor.resume();
  }
  if (!paused) governor.tick();
});

on("render2d", () => {
  const text = governor.hud();
  if (!text) return;
  render.drawTextCentered(render.trimToWidth(text, render.getScaledWidth() - 20, "BODY_SMALL"), render.getScaledWidth() / 2, 18, "BODY_SMALL", 0xFFFFAA00 | 0, true);
});
