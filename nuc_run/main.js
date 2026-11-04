// nuc run: every crystal module in one folder script, run by the governor macro. the module files are copied in by
// dev/build_nuc_run.js (prefixed, wrapped so each gets its own script store); edit the module folders and rebuild.
// grep latest.log for "[GOV]"
const createGovernor = require("./governor");
const createBalTimer = require("./baltimer");
const { createDeposit, stateRows, itemCategories } = require("./deposit");
const createDepositEditor = require("./deposit_editor");
const { createArrowRefill } = require("./arrows");

const CATEGORY = "QOL";
const SUBCATEGORY = "Nuc Run";
const MACRO_SUBCATEGORY = "Crystal Hollows";

function toggleNucRun() {
  const ref = macro.get("Nuc Run");
  if (ref) ref.toggle();
}

const showPanel = BooleanSetting("HUD Panel", "Show the run panel (crystals left, Bal, run times) while Nuc Run is running. Move it in the HUD editor", true);
const detailedTrace = BooleanSetting("Detailed Trace", "Log every tick's position, blocks and packets to latest.log (for debugging a run). Run events are always logged", false);
// one timer for both: after every nth run's loot pickup the items get stored, then sold, each only if switched on
const betweenEvery = SliderSetting("Sell / Store Every N Runs", "After every Nth run's loot pickup: Store Items first, then Auto Sell, each only when switched on below", 1, 20, 1, 1);
const autoSell = BooleanSetting("Auto Sell", "Run Polinex's Auto Sell helper on those runs (set up what it sells in Polinex's helper settings)", false);
const storeItems = BooleanSetting("Store Items", "Put junk and save items into their ender chest pages and backpacks on those runs, before the sell. Pick them in Edit Storage Items", false);
const refillArrows = BooleanSetting("Refill Arrows", "On any quiver low or empty message, refill Flint Arrows with /call jax (needs Jax as an Abiphone contact)", true);
const storageEdit = ButtonSetting("Storage Items", "Opens the storage menu: your junk and save storages, then each item marked junk, save or ignore. Also /nucstorage", () => openStorageSoon());

// hooks only run while the gate module is on, so it's the one card the bundle shows under scripts
const gate = module.create({
  name: "Nuc Run Watchers",
  description: "Keeps every crystal area's watchers going; must be on for the Nuc Run macro",
  category: CATEGORY,
  subcategory: SUBCATEGORY,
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

// while the governor switches a module off on purpose (bal left for later, a pause, the run ending), the module's own
// "stopped: toggled off" lines say why instead: it read like an error in chat (user, 2026-10-21)
let parking = null;
function parked(m) {
  if (!parking) return m;
  return String(m).replace(/§cstopped: toggled off/g, `§eset aside by Nuc Run: ${parking}`).replace(/(stopped: )?toggled off/g, `set aside by Nuc Run: ${parking}`);
}

// a fresh start, not a resume, is when modules forget what they learned for the macro run (divan's empty storages)
let macroStartedAt = 0;

// divan's Polinex Detector hands the hunt to polinex's metal detector macro with macro.takeover: that stops Nuc Run
// and starts it again once divan hands back. true while the takeover starts, then its handle until it has ended
let handoff = null;
function handingOff() {
  return handoff === true || (!!handoff && handoff.running());
}

// each module gets its own store keys (they all used "origin", "structureOffset", ... in their own scripts)
function storeFor(ns) {
  const k = (key) => `${ns}.${key}`;
  return {
    name: () => script.name(),
    log: (m) => script.log(parked(m)),
    info: (m) => script.info(m),
    warn: (m) => script.warn(m),
    error: (m) => script.error(m),
    chat: (m) => script.chat(parked(m)),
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
    detailedTrace: () => detailedTrace.value,
    macroStartedAt: () => macroStartedAt,
    handoff: (h) => { handoff = h || null; },
  };
}

const SHARED = ["travel", "zones", "pathq", "routemem", "terrain", "locate", "runstat", "storage", "loadout", "crystal", "walker", "grab"];
const handles = {};
// every module's settings go on the macro's page instead of their own cards, one section shown at a time
const SECTIONS = { jungle: "Jungle Temple", precursor: "Precursor City", goblin: "Goblin Holdout", divan: "Mines of Divan", bal: "Bal", placer: "Crystal Placer" };
const movedSettings = [];
const runEvents = [];

// polinex lists every module.create under scripts, so the areas' modules are plain toggles the governor flips instead
function internalModule(cfg) {
  let on = false;
  const settings = cfg.settings || [];
  const find = (id) => settings.find((x) => x.name() === id);
  return {
    internal: true,
    enabled: () => on,
    toggle(v) {
      if (v === on) return;
      on = v;
      const fn = v ? cfg.onEnable : cfg.onDisable;
      if (fn) fn();
    },
    setting: (id) => (find(id) ? find(id).value : null),
    setSetting: (id, value) => !!find(id) && find(id).set(value),
    settings: () => settings.map((x) => x.name()),
    addSettings: () => {},
  };
}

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
      create: (cfg) => {
        const deps = new Map(cfg.shownWith || []);
        for (const setting of cfg.settings || []) movedSettings.push({ section: SECTIONS[key], setting, dep: deps.get(setting) });
        return (handles[cfg.name] = internalModule(cfg));
      },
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
    // reason: why the governor is switching it off, shown in place of "toggled off"
    stop: (reason) => {
      parking = reason || null;
      try {
        handles[name].toggle(false);
      } finally {
        parking = null;
      }
    },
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

const GENERAL = "Nuc Run";
const sectionNames = [GENERAL, ...new Set(movedSettings.map((m) => m.section))];
const section = DropdownSetting("Section", "Which part of Nuc Run's settings to show", sectionNames, GENERAL);
const shownIn = (name) => () => section.value === name;
showPanel.visibleWhen(shownIn(GENERAL));
betweenEvery.visibleWhen(shownIn(GENERAL));
storageEdit.visibleWhen(shownIn(GENERAL));
autoSell.visibleWhen(shownIn(GENERAL));
storeItems.visibleWhen(shownIn(GENERAL));
refillArrows.visibleWhen(shownIn(GENERAL));
detailedTrace.visibleWhen(shownIn(GENERAL));
// a setting's own dependsOn would override this check (Tool Storages showed in every section), so modules hand
// their dependencies over as shownWith and both go in one predicate
for (const m of movedSettings) {
  const inSection = shownIn(m.section);
  m.setting.visibleWhen(m.dep ? () => inSection() && !!m.dep.value : inSection);
}

const mac = macro.create({
  name: "Nuc Run",
  description: "Claims every crystal in the fastest order, fits Bal in around his respawn, then places all five",
  subcategory: MACRO_SUBCATEGORY,
  location: "CRYSTAL_HOLLOWS",
  settings: [section, showPanel, betweenEvery, autoSell, storeItems, storageEdit, refillArrows, detailedTrace, ...movedSettings.map((m) => m.setting)],
});

// unbound until set in the polinex keybinds list, which keeps whatever key you pick
keybind.create("Toggle Nuc Run", 0, () => {
  if (player.isGuiOpen()) return;
  toggleNucRun();
});

// raised by the governor after every nth run's loot pickup, dropped once the helper takes over (it'd fire again otherwise)
let sellWanted = false;
// set when the helper that took over is the sell the governor asked for; any other helper pauses the run
let sellHelper = false;
const helperRunning = () => /helper/i.test(mac.currentState() || "");
mac.addHelper("autoSell", () => sellWanted, true);
mac.onHelperEnd(() => {
  sellWanted = false;
  sellHelper = false;
  mac.setState("NUC_RUN");
});

const govStore = storeFor("gov");
let depositState = null;
function depositSaved() {
  if (depositState) return depositState;
  try {
    // saved as "stash" before the rename
    depositState = JSON.parse(govStore.get("storage") || govStore.get("stash") || "{}");
  } catch (e) {
    depositState = {};
  }
  depositState = { junk: depositState.junk || [], save: depositState.save || [], presets: depositState.presets || {}, custom: depositState.custom || [], collapsed: depositState.collapsed || {} };
  return depositState;
}
const openDepositEditor = createDepositEditor({
  state: depositSaved,
  save: () => govStore.set("storage", JSON.stringify(depositSaved())),
  subtitle: () => {
    const state = depositSaved();
    const marked = itemCategories(state).filter((x) => x.cat !== "ignore" && x.item.trim());
    // a list with items but no storage would silently store nothing
    for (const cat of ["junk", "save"]) {
      if (marked.some((x) => x.cat === cat) && !state[cat].length) return { text: `items marked ${cat} but no ${cat} storage yet`, warn: true };
    }
    if (!storeItems.value) return { text: "Store Items is off on the Nuc Run page, nothing is stored yet", warn: true };
    return { text: `${marked.length} item${marked.length === 1 ? "" : "s"}, stored after every ${betweenEvery.value === 1 ? "run" : `${betweenEvery.value} runs`}`, warn: false };
  },
});
function openStorageEditor() {
  try {
    openDepositEditor();
  } catch (e) {
    script.error(`Nuc Run: the storage menu didn't open: ${e}`);
  }
}

// opens at once; the screen it was clicked from (settings, chat box) can still close it, so it tries once more after
function openStorageSoon() {
  openStorageEditor();
  script.after(50, () => {
    if (!openDepositEditor.isOpen()) openStorageEditor();
  });
}
on("chatSend", (text, event) => {
  if (!/^\/?nucstorage\s*$/i.test(String(text || "").trim())) return;
  event.cancel();
  openStorageSoon();
});
const deposit = createDeposit({ log, rows: () => stateRows(depositSaved()) });

governor = createGovernor({
  log,
  say: (m) => script.chat(`§6Nuc Run: §f${m}`),
  pos: () => player.pos(),
  onGround: () => player.onGround(),
  inHollows: () => /CRYSTAL_(HOLLOWS|NUCLEUS)/.test(skyblock.location()),
  structures: () => Array.from(skyblock.chStructures()),
  tablist: () => Array.from(skyblock.tablist()),
  sendCommand: (c) => player.sendCommand(c),
  store: govStore,
  modules,
  balTimer,
  betweenEvery: () => betweenEvery.value,
  sell: {
    on: () => autoSell.value,
    request: () => { sellWanted = true; },
    cancel: () => { sellWanted = false; },
    busy: () => helperRunning(),
  },
  deposit: {
    on: () => storeItems.value,
    begin: () => deposit.begin(),
    tick: () => deposit.tick(),
    stop: () => deposit.stop(),
  },
  freeSlots: () => inventory.freeSlots(),
  onStop: () => {
    const ref = macro.get("Nuc Run");
    if (ref && ref.isRunning()) ref.stop();
  },
});

mac.onEnable(() => {
  if (!gate.enabled()) gate.toggle(true);
  mac.setState("NUC_RUN");
  // started again by the detector macro's takeover handing back: the run carries on where it was
  if (handoff && governor.running()) {
    log("HANDOFF", "Nuc Run back from the detector macro");
    return;
  }
  macroStartedAt = Date.now();
  governor.start();
});
mac.onDisable(() => {
  sellWanted = false;
  sellHelper = false;
  if (handingOff() && governor.running()) {
    log("HANDOFF", "Nuc Run set aside while Polinex's detector macro digs the Scavenged items");
    return;
  }
  if (governor.running()) governor.stop("macro stopped");
});
mac.onResume(() => governor.resume());
mac.onState("NUC_RUN", () => {});
mac.hud(() => governor.hud() || "Nuc Run idle");

const arrows = createArrowRefill({
  log,
  say: (m) => script.chat(`§6Nuc Run: §f${m}`),
  on: () => refillArrows.value,
  after: (ms, fn) => script.after(Math.ceil(ms / 50), fn),
});
const chat = [];
on("chatReceive", (text) => {
  chat.push(strip(text));
  arrows.onChat(strip(text));
});

// a lobby change shows as structures seen before turning up far away (the scanner adds structures as you explore,
// and some points jump a few blocks in the same lobby: divan's moved 7, the queen's 6). bal's point drifts, so it's out.
// one name can stand for several structures in a lobby (two fairy grottos 531 apart; "Pete" kept reading "moved 153
// blocks" near king yolkar, 2026-10-21, and ended runs), so every point seen under a name is kept, a name only counts
// as moved when none of its points is near any it had, and it takes two names moving to call a new lobby. a world
// load in the hollows is a new lobby on its own (the scanner check is for a script that missed the warp)
const LOBBY_MOVE = 40;
const LOBBY_NAMES = 2;
let lobbySeen = new Map();
let worldLoaded = false;
on("worldLoad", () => {
  worldLoaded = true;
});
const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) <= LOBBY_MOVE;
function lobbyChanged() {
  const now = new Map();
  for (const st of Array.from(skyblock.chStructures())) {
    if (st.name === "Bal") continue;
    const pts = now.get(st.name) || [];
    if (!pts.some((q) => near(q, st))) pts.push({ x: st.x, z: st.z });
    now.set(st.name, pts);
  }
  if (worldLoaded) {
    worldLoaded = false;
    const had = lobbySeen.size;
    lobbySeen = now;
    if (had) return "the world reloaded in the hollows";
  }
  const moved = [];
  for (const [name, pts] of now) {
    const was = lobbySeen.get(name);
    if (was && !pts.some((p) => was.some((q) => near(p, q)))) {
      const d = Math.min(...pts.map((p) => Math.min(...was.map((q) => Math.hypot(p.x - q.x, p.z - q.z)))));
      moved.push(`${name} moved ${d.toFixed(0)} blocks`);
    }
  }
  if (moved.length >= LOBBY_NAMES) {
    lobbySeen = now;
    return moved.join(", ");
  }
  if (moved.length) log("LOBBY", `${moved[0]}, but no other structure moved: same lobby (a second spot under that name)`);
  // keep every point seen under each name this lobby
  for (const [name, pts] of now) {
    const was = lobbySeen.get(name) || [];
    for (const p of pts) if (!was.some((q) => near(p, q))) was.push(p);
    lobbySeen.set(name, was);
  }
  return null;
}

// tps probe (user, 11-04): the server is said to slow while bal is fought. a sample every second, a line every 5s
// while a run is going, with bal's timer state and what we're doing, to check it against his phases from afar
const TPS_LOG_MS = 5000;
const tpsNow = () => (typeof client !== "undefined" && client.tps ? client.tps() : null);
let tpsSamples = [];
let tpsLogAt = 0;
function tpsProbe() {
  const t = tpsNow();
  if (t === null || t === undefined) return;
  tpsSamples.push(t);
  if (Date.now() - tpsLogAt < TPS_LOG_MS) return;
  tpsLogAt = Date.now();
  const s = tpsSamples;
  tpsSamples = [];
  const avg = s.reduce((a, b) => a + b, 0) / s.length;
  log("TPS", `${avg.toFixed(1)} avg, ${Math.min(...s).toFixed(1)} min over ${s.length}s; ${balTimer.describe()} (${balTimer.state()}${balTimer.contested() ? ", contested" : ""}); ${governor.hud()}`);
}

let tickNo = 0;
let wasPaused = false;
on("tick", () => {
  if (tickNo % 20 === 0 && governor.running()) tpsProbe();
  while (chat.length) {
    const line = chat.shift();
    balTimer.onChat(line);
    governor.onChat(line);
  }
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
  // the takeover ended without starting Nuc Run again (you or a failsafe stopped the detector macro): end the run too
  if (handoff && handoff !== true && !handoff.running()) {
    const result = handoff.result();
    handoff = null;
    if (result !== "resumed" && governor.running() && !(ref && ref.isRunning())) governor.stop(`the detector macro ended (${result || "?"}) without handing back`);
  }
  const helper = helperRunning();
  if (sellWanted && helper) {
    sellWanted = false;
    sellHelper = true;
  }
  // the auto sell helper is a pause the governor asked for; others (auto soulflow) need the run off the menus they drive
  const otherHelper = helper && !sellHelper;
  const paused = otherHelper || (!!ref && ref.isPaused() && !helper);
  if (paused && !wasPaused) governor.interrupt(otherHelper ? `polinex helper running (${mac.currentState()})` : "macro paused (failsafe or break)");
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
  bg: 0xF20B0F1A | 0,
  edge: 0x1FFFFFFF | 0,
  track: 0x26FFFFFF | 0,
  title: 0xFFFFFFFF | 0,
  text: 0xFFD0D4DC | 0,
  dim: 0xFF6B7280 | 0,
  faint: 0xFF4B5563 | 0,
  done: 0xFF55FF55 | 0,
  current: 0xFFFFD75E | 0,
  currentBg: 0x1FFFD75E | 0,
  bad: 0xFFFF5555 | 0,
  due: 0xFFFFAA00 | 0,
};
const CRYSTAL_COLORS = { Amethyst: 0xFFAA55FF | 0, Sapphire: 0xFF55FFFF | 0, Amber: 0xFFFFAA00 | 0, Jade: 0xFF55FF55 | 0, Topaz: 0xFFFFFF55 | 0 };
const AREA_NAMES = { jungle: "Jungle", precursor: "Precursor", goblin: "Goblin", divan: "Divan", bal: "Bal" };
const PAD = 10, GAP = 8, DOT = 3.5, MIN_W = 220, STEP_MAX_W = 120;
const BODY = "BODY_SMALL", LABEL = "LABEL_SMALL", TINY = "LABEL_TINY", BIG = "BODY_MEDIUM";

function clock(s) {
  s = Math.max(0, Math.round(s));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
}

function withAlpha(color, a) {
  return ((Math.round(a * 255) << 24) | (color & 0xFFFFFF)) | 0;
}

// mixed font sizes on one row only line up when each is centred on the row, not top-aligned
function textMid(text, x, rowY, rowH, size, color) {
  render.drawText(text, x, rowY + (rowH - render.getTextHeight(size)) / 2, size, color, false);
}
function textMidRight(text, x, rowY, rowH, size, color) {
  render.drawTextRight(text, x, rowY + (rowH - render.getTextHeight(size)) / 2, size, color, false);
}

function rowRight(c, st) {
  if (c.state === "current") return { text: clock(st.taskS), color: COLORS.current };
  if (c.state === "done") return { text: c.seconds ? clock(c.seconds) : "done", color: COLORS.done };
  if (c.state === "placed") return { text: "placed", color: COLORS.dim };
  if (c.state === "found") return { text: "found", color: COLORS.dim };
  if (c.state === "skipped") return { text: "skipped", color: COLORS.bad };
  return { text: "", color: COLORS.dim };
}

function balCell(bal) {
  if (bal.state === "unknown") return { value: "?", color: COLORS.dim, frac: 0 };
  if (bal.state === "up") return { value: `up ${clock(bal.upS)}`, color: COLORS.done, frac: 1 };
  if (bal.leftS > 0) return { value: clock(bal.leftS), color: COLORS.text, frac: 1 - bal.leftS / 60 };
  return { value: "due", color: COLORS.due, frac: 1 };
}

const panel = gui.hud({
  id: "nuc_run_panel",
  width: MIN_W,
  height: 180,
  x: 20,
  y: 220,
  visible: () => showPanel.value && governor.running(),
  onDraw: () => {
    const st = governor.status();
    if (!st) return;
    const tw = (t, s) => render.getTextWidth(t, s);
    const rowH = render.getTextHeight(BODY) + 6;
    const pulse = 0.55 + 0.45 * Math.sin(Date.now() / 250);

    // size every column from what it holds this frame, so nothing is trimmed or overlaps at any hud scale
    const rows = st.crystals.map((c) => ({ c, name: AREA_NAMES[c.key], right: rowRight(c, st) }));
    if (st.task === "placer") rows.push({ c: { key: "placer", state: "current" }, name: "Placing", right: rowRight({ state: "current" }, st) });
    const nameW = Math.max(...rows.map((r) => tw(r.name, BODY)));
    const crystalW = Math.max(...st.crystals.map((c) => tw(c.crystal, LABEL)));
    const step = st.step ? String(st.step) : "";
    const stepW = Math.min(STEP_MAX_W, tw(step, LABEL));
    const rightW = Math.max(...rows.map((r) => tw(r.right.text, BODY) + (r.c.state === "current" && step ? stepW + 6 : 0)));
    const nameX = PAD + DOT * 2 + 8;
    const crystalX = nameX + nameW + 6;

    const avg = st.session.runs ? st.session : st.allTime;
    const sub = avg.runs
      ? `best ${clock(avg.bestS)}  ·  ${(3600 / avg.avgS).toFixed(1)}/h  ·  ${avg.runs} run${avg.runs === 1 ? "" : "s"} ${st.session.runs ? "this session" : "all time"}`
      : "averages after the first full run";
    const bal = balCell(st.bal);
    const cells = [
      { label: "BAL", value: bal.value, color: bal.color },
      { label: "ETA", value: st.etaS ? clock(st.etaS) : "-", color: COLORS.text },
      { label: "AVG", value: avg.runs ? clock(avg.avgS) : "-", color: COLORS.text },
    ];
    const cellW = Math.max(...cells.map((c) => Math.max(tw(c.label, TINY), tw(c.value, BODY)))) + GAP * 2;

    const W = Math.ceil(Math.max(
      MIN_W,
      crystalX + crystalW + GAP * 2 + rightW + PAD,
      tw("NUC RUN", LABEL) + tw(`#${st.run}`, TINY) + tw(clock(st.runS), BIG) + 40 + PAD * 2,
      cellW * 3 + PAD * 2,
      tw(sub, TINY) + PAD * 2,
    ));
    const headH = render.getTextHeight(BIG) + 4;
    const cellH = render.getTextHeight(TINY) + render.getTextHeight(BODY) + 12;
    const H = Math.ceil(PAD + headH + 10 + rowH * rows.length + 8 + cellH + 4 + render.getTextHeight(TINY) + PAD);

    render.drawRectRounded(0, 0, W, H, COLORS.bg, 8);
    render.drawHollowRectRounded(0, 0, W, H, 1, COLORS.edge, 8);

    // header: title + run number left, run clock right
    let y = PAD;
    textMid("NUC RUN", PAD, y, headH, LABEL, COLORS.title);
    const pillX = PAD + tw("NUC RUN", LABEL) + 6, pillW = tw(`#${st.run}`, TINY) + 8, pillH = render.getTextHeight(TINY) + 4;
    render.drawRectRounded(pillX, y + (headH - pillH) / 2, pillW, pillH, COLORS.track, pillH / 2);
    textMid(`#${st.run}`, pillX + 4, y, headH, TINY, COLORS.text);
    textMidRight(clock(st.runS), W - PAD, y, headH, BIG, COLORS.title);
    y += headH + 4;

    // one segment per crystal, filled in its colour once it's in
    const segGap = 3, segW = (W - PAD * 2 - segGap * (st.crystals.length - 1)) / st.crystals.length;
    st.crystals.forEach((c, i) => {
      const x = PAD + i * (segW + segGap);
      const col = CRYSTAL_COLORS[c.crystal];
      let fill = COLORS.track;
      if (c.state === "done") fill = col;
      else if (c.state === "found" || c.state === "placed") fill = withAlpha(col, 0.4);
      else if (c.state === "current") fill = withAlpha(col, pulse);
      else if (c.state === "skipped") fill = withAlpha(COLORS.bad, 0.5);
      render.drawRectRounded(x, y, segW, 3, fill, 1.5);
    });
    y += 3 + 6;

    for (const r of rows) {
      const c = r.c;
      const current = c.state === "current";
      if (current) render.drawRectRounded(PAD - 4, y, W - PAD * 2 + 8, rowH, COLORS.currentBg, 4);
      const col = c.crystal ? CRYSTAL_COLORS[c.crystal] : COLORS.current;
      const cx = PAD + DOT, cy = y + rowH / 2;
      if (c.state === "done") render.drawCircle(cx, cy, DOT, col);
      else if (c.state === "found" || c.state === "placed") render.drawCircle(cx, cy, DOT, withAlpha(col, 0.4));
      else if (current) render.drawCircle(cx, cy, DOT, withAlpha(col, pulse));
      else if (c.state === "skipped") textMid("✖", PAD, y, rowH, TINY, COLORS.bad);
      else render.drawCircleOutline(cx, cy, DOT, 1, COLORS.faint);

      const settled = c.state === "found" || c.state === "placed" || c.state === "skipped";
      textMid(r.name, nameX, y, rowH, BODY, current ? COLORS.title : settled ? COLORS.dim : COLORS.text);
      if (c.crystal) textMid(c.crystal, crystalX, y, rowH, LABEL, settled ? withAlpha(col, 0.45) : col);
      textMidRight(r.right.text, W - PAD, y, rowH, BODY, r.right.color);
      if (current && step) {
        const stepX = W - PAD - tw(r.right.text, BODY) - 6;
        textMidRight(render.trimToWidth(step, STEP_MAX_W, LABEL), stepX, y, rowH, LABEL, withAlpha(COLORS.current, 0.75));
      }
      y += rowH;
    }

    y += 4;
    render.drawRect(PAD, y, W - PAD * 2, 1, COLORS.track);
    y += 5;

    // bal / eta / avg as three equal cells so long values never run into each other
    const colW = (W - PAD * 2) / 3;
    cells.forEach((cell, i) => {
      const x = PAD + colW * i;
      render.drawText(cell.label, x, y, TINY, COLORS.dim, false);
      render.drawText(cell.value, x, y + render.getTextHeight(TINY) + 3, BODY, cell.color, false);
    });
    // bal's respawn as a bar under its cell: fills over the 60s, full when he's up
    if (st.bal.state !== "unknown") {
      const barY = y + cellH - 2, barW = colW - GAP * 2;
      render.drawRectRounded(PAD, barY, barW, 2, COLORS.track, 1);
      render.drawRectRounded(PAD, barY, Math.max(2, barW * Math.min(1, bal.frac)), 2, bal.color, 1);
    }
    y += cellH + 4;
    render.drawText(sub, PAD, y, TINY, COLORS.dim, false);

    panel.setSize(W, H);
  },
});

