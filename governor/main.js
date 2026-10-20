// nuc run: every crystal module in one folder script, run by the governor macro. the module files are copied in by
// dev/build_nuc_run.js (prefixed, wrapped so each gets its own script store); edit the module folders and rebuild.
// grep latest.log for "[GOV]"
const createGovernor = require("./governor");
const createBalTimer = require("./baltimer");

// every module the bundle makes goes under one header instead of 13 loose cards in QOL
const CATEGORY = "QOL";
const SUBCATEGORY = "Nuc Run";

function toggleNucRun() {
  const ref = macro.get("Nuc Run");
  if (ref) ref.toggle();
}

// the macro's own settings only show under Macros, so they live on the gate, where the script's settings are
const loop = BooleanSetting("Loop", "Start another run in the same lobby after placing all five. Stops when an item runs out", true);
const showPanel = BooleanSetting("HUD Panel", "Show the run panel (crystals left, Bal, run times) while Nuc Run is running. Move it in the HUD editor", true);
const startStop = ButtonSetting("Start / Stop", "Starts the Nuc Run macro, or stops it if it's running. Bind it to a key: Toggle Nuc Run in the Polinex keybinds list", toggleNucRun);

// hooks only run while the first module (the gate) is on, so it's made before any mounted module makes its own
const gate = module.create({
  name: "Nuc Run Watchers",
  description: "Nuc Run's settings. Keeps every crystal area's watchers going; must be on for the Nuc Run macro",
  category: CATEGORY,
  subcategory: SUBCATEGORY,
  settings: [loop, showPanel, startStop],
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
      create: (cfg) => (handles[cfg.name] = module.create({ ...cfg, category: CATEGORY, subcategory: SUBCATEGORY })),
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
  // jungle's run stays on through the skip it hands over to; turning it off stops either
  jungle: { title: "Jungle Skip", ...toggleModule("Jungle Temple Run") },
  precursor: { title: "Precursor", ...toggleModule("Precursor Run") },
  goblin: { title: "Goblin", ...toggleModule("Goblin Holdout Run") },
  divan: { title: "Mines of Divan", ...toggleModule("Mines of Divan Run") },
  bal: { title: "Bal", ...toggleModule("Bal Starter") },
  placer: { title: "Crystal Placer", ...toggleModule("Crystal Placer") },
};

const balTimer = createBalTimer(log);

const mac = macro.create({
  name: "Nuc Run",
  description: "Claims every crystal in the fastest order, fits Bal in around his respawn, then places all five. Settings are on Nuc Run Watchers",
  subcategory: SUBCATEGORY,
});

// unbound until set in the polinex keybinds list, which keeps whatever key you pick
keybind.create("Toggle Nuc Run", 0, () => {
  if (player.isGuiOpen()) return;
  toggleNucRun();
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

// script macros get a "Show in main GUI" setting that starts off, which kept Nuc Run out of the macro list; turned
// on once, then left to the user
const SHOWN_KEY = "gov.shownInMainGui";
if (!script.get(SHOWN_KEY)) {
  const ok = mac.setSetting("Show in main GUI", true);
  log("GUI", `Show in main GUI turned on for Nuc Run: ${ok}`);
  if (ok) script.set(SHOWN_KEY, true);
}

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

// a lobby change shows as a structure seen before turning up far away (the scanner adds structures as you explore,
// and some points jump a few blocks in the same lobby: divan's moved 7, the queen's 6). bal's point drifts, so it's out
const LOBBY_MOVE = 40;
let lobbySeen = new Map();
function lobbyChanged() {
  let moved = null;
  const now = new Map();
  for (const st of Array.from(skyblock.chStructures())) {
    if (st.name === "Bal") continue;
    now.set(st.name, st);
    const was = lobbySeen.get(st.name);
    if (was && Math.hypot(st.x - was.x, st.z - was.z) > LOBBY_MOVE) moved = `${st.name} moved ${Math.hypot(st.x - was.x, st.z - was.z).toFixed(0)} blocks`;
  }
  if (moved) lobbySeen = now;
  else for (const [k, v] of now) lobbySeen.set(k, v);
  return moved;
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
    const moved = lobbyChanged();
    if (moved) {
      log("LOBBY", `${moved}: new lobby, bal timer reset`);
      balTimer.reset();
      if (governor.running()) governor.stop("lobby changed");
    }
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

const COLORS = {
  bg: 0xE00B0F1A | 0,
  line: 0x33FFFFFF | 0,
  title: 0xFFFFFFFF | 0,
  text: 0xFFD0D4DC | 0,
  dim: 0xFF6B7280 | 0,
  done: 0xFF55FF55 | 0,
  current: 0xFFFFD75E | 0,
  bad: 0xFFFF5555 | 0,
  due: 0xFFFFAA00 | 0,
};
const CRYSTAL_COLORS = { Amethyst: 0xFFAA55FF | 0, Sapphire: 0xFF55FFFF | 0, Amber: 0xFFFFAA00 | 0, Jade: 0xFF55FF55 | 0, Topaz: 0xFFFFFF55 | 0 };
const AREA_NAMES = { jungle: "Jungle", precursor: "Precursor", goblin: "Goblin", divan: "Divan", bal: "Bal" };
const PANEL_W = 230, PAD = 8, BODY = "BODY_SMALL", LABEL = "LABEL_SMALL";

function clock(s) {
  s = Math.max(0, Math.round(s));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function crystalRow(c, st) {
  if (c.state === "current") return { icon: "▶", color: COLORS.current, right: `${st.step} · ${clock(st.taskS)}` };
  if (c.state === "done") return { icon: "✔", color: COLORS.done, right: c.seconds ? clock(c.seconds) : "done" };
  if (c.state === "placed") return { icon: "✔", color: COLORS.dim, right: "placed already" };
  if (c.state === "found") return { icon: "✔", color: COLORS.dim, right: "found already" };
  if (c.state === "skipped") return { icon: "✖", color: COLORS.bad, right: "skipped" };
  return { icon: "·", color: COLORS.dim, right: "" };
}

function balColor(bal) {
  if (bal.state === "up") return COLORS.done;
  if (bal.state === "unknown") return COLORS.dim;
  return /due/.test(bal.text) ? COLORS.due : COLORS.text;
}

const panel = gui.hud({
  id: "nuc_run_panel",
  width: PANEL_W,
  height: 160,
  x: 20,
  y: 220,
  visible: () => showPanel.value && governor.running(),
  onDraw: () => {
    const st = governor.status();
    if (!st) return;
    const lh = render.getTextHeight(BODY) + 4;
    let y = PAD;
    const rows = st.crystals.length + (st.task === "placer" ? 1 : 0);
    const h = PAD + lh + 4 + lh * rows + 3 + lh * 3 + PAD;
    render.drawRectRounded(0, 0, PANEL_W, h, COLORS.bg, 8);

    render.drawText("Nuc Run", PAD, y, "LABEL_MEDIUM", COLORS.title, false);
    render.drawTextRight(`run ${st.run} · ${clock(st.runS)}`, PANEL_W - PAD, y, BODY, COLORS.text, false);
    y += lh + 4;
    render.drawRect(PAD, y - 3, PANEL_W - PAD * 2, 1, COLORS.line);

    for (const c of st.crystals) {
      const r = crystalRow(c, st);
      render.drawText(r.icon, PAD, y, BODY, r.color, false);
      const name = AREA_NAMES[c.key];
      render.drawText(name, PAD + 14, y, BODY, c.state === "left" || c.state === "current" ? COLORS.text : COLORS.dim, false);
      render.drawText(c.crystal, PAD + 14 + render.getTextWidth(name, BODY) + 5, y + 1, LABEL, CRYSTAL_COLORS[c.crystal], false);
      if (r.right) render.drawTextRight(render.trimToWidth(r.right, 80, BODY), PANEL_W - PAD, y, BODY, r.color, false);
      y += lh;
    }
    if (st.task === "placer") {
      render.drawText("▶", PAD, y, BODY, COLORS.current, false);
      render.drawText("Placing", PAD + 14, y, BODY, COLORS.text, false);
      render.drawTextRight(`${st.step} · ${clock(st.taskS)}`, PANEL_W - PAD, y, BODY, COLORS.current, false);
      y += lh;
    }

    y += 3;
    render.drawRect(PAD, y - 3, PANEL_W - PAD * 2, 1, COLORS.line);
    render.drawText("Bal", PAD, y, BODY, COLORS.text, false);
    render.drawTextRight(st.bal.text.replace(/^Bal /, ""), PANEL_W - PAD, y, BODY, balColor(st.bal), false);
    y += lh;
    render.drawText("ETA", PAD, y, BODY, COLORS.text, false);
    render.drawTextRight(st.etaS ? `~${clock(st.etaS)} left` : "-", PANEL_W - PAD, y, BODY, COLORS.text, false);
    y += lh;

    // run averages only mean something once a full run is in
    const avg = st.session.runs ? st.session : st.allTime;
    if (avg.runs) {
      render.drawText(st.session.runs ? `avg (${avg.runs} this session)` : `avg (${avg.runs} all time)`, PAD, y, BODY, COLORS.text, false);
      render.drawTextRight(`${clock(avg.avgS)} · best ${clock(avg.bestS)} · ${(3600 / avg.avgS).toFixed(1)}/h`, PANEL_W - PAD, y, BODY, COLORS.text, false);
    } else render.drawText("avg after the first full run", PAD, y, BODY, COLORS.dim, false);
    y += lh;
    panel.setSize(PANEL_W, h);
  },
});

