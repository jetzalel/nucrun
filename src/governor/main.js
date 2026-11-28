// nuc run: every crystal module in one folder script, run by the governor macro. the module files are copied in by
// dev/build_nuc_run.js (prefixed, wrapped so each gets its own script store); edit the module folders and rebuild.
// grep latest.log for "[GOV]"
const createGovernor = require("./governor");
const createBalTimer = require("./baltimer");
const { createDeposit, stateRows, itemCategories } = require("./deposit");
const createDepositEditor = require("./deposit_editor");
const { createArrowRefill } = require("./arrows");
const createProfit = require("./profit");
const { createDebugLog } = require("./debuglog");

const CATEGORY = "QOL";
// the alpha build (dev/build_nuc_run.js --alpha) renames these two lines so it runs beside the normal copy
const NAME = "Nuc Run";
const PANEL_ID = "nuc_run_panel";
const SUBCATEGORY = NAME;
const MACRO_SUBCATEGORY = "Crystal Hollows";

function toggleNucRun() {
  const ref = macro.get(NAME);
  if (ref) ref.toggle();
}

const showPanel = BooleanSetting("HUD Panel", "Show the run panel (crystals left, Bal, run times) while Nuc Run is running. Move it in the HUD editor", true);
const sessionLimit = BooleanSetting("Session Limit", "Stop the macro after a set time of running: it finishes the loop it's on (all five placed), then stops with a summary in chat and a desktop notification", false);
const sessionHours = DecimalSliderSetting("Session Hours", "How long a session runs before Session Limit stops it, in hours", 0.5, 12, 2, 0.25);
const debugLog = BooleanSetting("Debug Log", "Write a full debug record of each run to latest.log as [DBG] lines: chat in and out, screens, held item, teleports, macro state, a snapshot each second. Cut one run out with node dev/debuglog.js. /nucmark <note> marks a moment", true);
const detailedTrace = BooleanSetting("Detailed Trace", "Log every tick's position, blocks and packets to latest.log (for debugging a run). Run events are always logged", false);
const traceMusic = BooleanSetting("Trace Music", "Also log the area music's sound packets in the Detailed Trace (about 30 lines a second in the Jungle Temple)", false);
// one timer for both: after every nth run's loot pickup the items get stored, then sold, each only if switched on
const betweenEvery = SliderSetting("Sell / Store Every N Runs", "After every Nth run's loot pickup: Store Items first, then Auto Sell, each only when switched on below", 1, 20, 1, 1);
const autoSell = BooleanSetting("Auto Sell", "Run Polinex's Auto Sell helper on those runs (set up what it sells in Polinex's helper settings)", false);
const sellSacks = BooleanSetting("Sell Sacks", "Auto Sell sells your sacks too: Polinex's Auto Sell \"Sell Sacks\" is switched to this while Nuc Run sells, and back to your own setting after", false);
const storeItems = BooleanSetting("Store Items", "Put junk and save items into their ender chest pages and backpacks on those runs, before the sell. Pick them in Edit Storage Items", false);
// travel mode: every module's travel reads it through globalThis.__nucBlatant (shared travel.js)
const blatantEther = BooleanSetting("Blatant Etherwarp", "Travel mode: etherwarp every leg a warp can reach and walk only where none can (or a few blocks). No instant transmission, no limits on warps in a row. Short of mana it walks until there's enough again", false);
globalThis.__nucBlatant = () => !!blatantEther.value;
const noInstantRot = BooleanSetting("No Instant Rotations", "With Blatant Etherwarp on: keep Polinex's Instant Rotations off the whole run instead of on (Bal and the Jungle Temple turn it off anyway). Back to how you had it when the macro stops", false);
const stopOnAlloy = BooleanSetting("Stop On Divan's Alloy", "When you get a Divan's Alloy (the ALLOY! line with your name, or the item landing in your inventory): stop the macro and notify you, in game and on the desktop", true);
const refillArrows = BooleanSetting("Refill Arrows", "On any quiver low or empty message, refill Flint Arrows with /call jax (needs Jax as an Abiphone contact)", true);
const storageEdit = ButtonSetting("Storage Items", "Opens the storage menu: your junk and save storages, then each item marked junk, save or ignore. Also /nucstorage", () => openStorageSoon());

// hooks only run while the gate module is on, so it's the one card the bundle shows under scripts
const gate = module.create({
  name: `${NAME} Watchers`,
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
on("death", (message) => {
  deathAt = Date.now();
  dbg.event("DEATH", message || "died");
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
const RESTART_WAIT_MS = 1500;
const PANIC_KEY_DEFAULT = 80;
const handback = require("./handback")(RESTART_WAIT_MS);
let restarting = false;
// Polinex's "Macro Panic" keybind from its config (P by default): its chat lines never reach chatReceive
const panicKey = (() => {
  try {
    const k = JSON.stringify(script.readJson("../../config.json") || {}).match(/"name":"Macro Panic","keybind":(\d+)/);
    return k ? Number(k[1]) : PANIC_KEY_DEFAULT;
  } catch (e) {
    return PANIC_KEY_DEFAULT;
  }
})();
// a failsafe reacting refuses every claim; the weakest one is held 50ms and let go
function failsafeRunning() {
  try {
    if (!priority.claim("hotbar", { priority: priority.override(99), duration: 50 })) return true;
    priority.release("hotbar");
  } catch (e) {}
  return false;
}
// divan asked for its detector macro again: set once the hand-back's wait passed with no panic or failsafe
let detectorGo = false;
let stopAsked = null;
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
    traceMusic: () => traceMusic.value,
    macroStartedAt: () => macroStartedAt,
    // a new takeover (divan turned the detector macro back on) ends any wait to start Nuc Run again
    handoff: (h) => {
      handoff = h || null;
      if (h) handback.cancel();
    },
    // divan wants its detector macro back on after it switched itself off: same wait and panic/failsafe checks as
    // starting Nuc Run again, then "go"; "wait" meanwhile, "no" when there's nothing to wait on (hunt ourselves)
    detectorAgain: () => handback.wantDetector(),
    // it ended paused or on a failsafe: the whole run stops, nothing turns it or Nuc Run back on. anyway: also with Nuc
    // Run already running again (a pause ended by you starting it isn't stopped)
    detectorStop: (why, anyway) => { stopAsked = { why, anyway }; },
    detectorGate: () => {
      if (detectorGo) {
        detectorGo = false;
        return "go";
      }
      return handback.waiting() ? "wait" : "no";
    },
  };
}

const SHARED = ["travel", "zones", "pathq", "routemem", "terrain", "locate", "runstat", "storage", "loadout", "crystal", "walker", "grab", "instantrot", "serverid", "tracer", "runkit"];
const PACKED = require("./packed");
const handles = {};
const SECTIONS = { jungle: "Jungle Temple", precursor: "Precursor City", goblin: "Goblin Holdout", divan: "Mines of Divan", bal: "Bal", placer: "Crystal Placer" };
const routeMems = {};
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
  };
}

// loads <prefix>_main.js with its own require (files of that module, then the shared ones), store and module shim
function mount(prefix, key) {
  const cache = {};
  const store = storeFor(key);
  function req(path) {
    const name = path.replace(/^\.\//, "").replace(/\.js$/, "");
    if (cache[name]) return cache[name].exports;
    const file = `${SHARED.includes(name) ? "shared" : prefix}_${name}`;
    const factory = PACKED[file] || require(`./${file}`);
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
  routeMems[key] = req("routemem");
}

// a menu or your inventory, not chat, the esc menu or a mod's own screen (hypixel isn't told of those). the class name
// may be obfuscated, the title isn't
const MENU_CLASS = /Container|InventoryScreen|SignEdit|Advancements/;
const MENU_TITLE = /^(Crafting|Advancements|Edit Sign Message)$/;
let menuShown = false;
on("guiOpen", (name, title) => { menuShown = MENU_CLASS.test(String(name)) || MENU_TITLE.test(util.stripColor(String(title || ""))); });
on("guiClose", () => { menuShown = false; });
globalThis.__nucMenu = () => player.isGuiOpen() && (menuShown || inventory.isOpen());
const menuGate = require("./menugate")({
  up: () => globalThis.__nucMenu(),
  at: () => (handingOff() ? null : governor.moving()),
  busy: () => helperRunning(),
  interrupt(why) {
    wasPaused = true;
    governor.interrupt(why);
  },
  close() {
    log("MENU", "open for 60s with the run held: closing it");
    script.chat("§6Nuc Run: §eclosed a menu left open for 60s");
    inventory.close();
  },
});
// ahead of the modules' own ticks (they're mounted below)
on("tick", () => {
  if (governor.running()) menuGate.tick();
  else menuGate.reset();
});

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

const divanAsk = () => globalThis.__nucDivan || (globalThis.__nucDivan = { digOnly: false, leave: null, carried: null });

const balStore = storeFor("baltimer");
const balTimer = createBalTimer(log, { store: balStore });

for (const setting of [showPanel, blatantEther, noInstantRot, betweenEvery, storageEdit, autoSell, sellSacks, storeItems, refillArrows, stopOnAlloy, sessionLimit, sessionHours, debugLog, detailedTrace, traceMusic]) setting.tab("Settings");
traceMusic.visibleWhen(detailedTrace);
sessionHours.visibleWhen(sessionLimit);
noInstantRot.visibleWhen(blatantEther);
sellSacks.visibleWhen(autoSell);
for (const m of movedSettings) {
  m.setting.tab(`Areas/${m.section}`);
  if (m.dep) m.setting.visibleWhen(m.dep);
}

// one setting shown on two tabs: a setting has one tab, so each copy writes the other (onChange is user changes only)
const HELPER_SLOT_DESC = "Hotbar slot (1-8) that holds the Grappling Hook for Jungle and the Wither Cloak for Bal, swapped in from your inventory before each. 0: off";
const helperSlotDefs = [["helperSlotJungle", SECTIONS.jungle, "helperSlotBal"], ["helperSlotBal", SECTIONS.bal, "helperSlotJungle"]].map(([id, section, other]) => ({
  type: "slider", id, name: "Helper Item Slot", description: HELPER_SLOT_DESC, min: 0, max: 8, default: 0, tab: `Areas/${section}`,
  onChange: (v) => mac.setSetting(other, v),
}));
const helperSlot = () => Number(mac.setting("helperSlotJungle")) || 0;

const mac = macro.create({
  name: NAME,
  description: "Claims every crystal in the fastest order, fits Bal in around his respawn, then places all five",
  subcategory: MACRO_SUBCATEGORY,
  location: "CRYSTAL_HOLLOWS",
  settings: [showPanel, blatantEther, noInstantRot, betweenEvery, autoSell, sellSacks, storeItems, storageEdit, refillArrows, stopOnAlloy, sessionLimit, sessionHours, debugLog, detailedTrace, traceMusic, ...movedSettings.map((m) => m.setting), ...helperSlotDefs],
  // profit.js credits bal shards itself, off chat
  profit: { sacks: false, inventory: false, shards: false },
});
const profit = createProfit(mac, log, () => !!governor && governor.running(), storeFor("profit"), {
  onAlloy: (n) => alloySeen.push(`Divan's Alloy${n > 1 ? ` x${n}` : ""} in the loot bundle`),
});

// full debug record per run ([DBG] lines); every read is guarded in debuglog.js, hooks only queue
const dbg = createDebugLog({
  write: (line) => script.log(line),
  enabled: () => !!debugLog.value,
  store: storeFor("debug"),
  read: {
    pos: () => player.pos(),
    yaw: () => player.yaw(),
    pitch: () => player.pitch(),
    onGround: () => player.onGround(),
    health: () => player.health(),
    mana: () => skyblock.mana(),
    heldSlot: () => player.heldItemSlot(),
    heldItem: () => player.heldItemName(),
    gui: () => (player.isGuiOpen() ? player.getInventoryName() || "open" : ""),
    macroState: () => mac.currentState(),
    activeMacro: () => {
      const a = macro.active();
      return a ? a.name() : "";
    },
    location: () => skyblock.location(),
    area: () => skyblock.area(),
    lobby: () => (globalThis.__nucServerId ? globalThis.__nucServerId() : "") || "",
    scoreboard: () => (skyblock.scoreboard() || []).slice(0, 3).join(" | "),
    tps: () => client.tps(),
    fps: () => client.fps(),
    mcVersion: () => client.mcVersion(),
    scriptName: () => script.name(),
    task: () => (governor ? governor.hud() : ""),
    settings: () => Array.from(mac.settings() || []).map((id) => [id, mac.setting(id)]),
    hotbar: () => [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => player.itemInfo(i)),
  },
});
on("chatSend", (text, event) => {
  const m = /^\/?nucmark\b\s*(.*)$/i.exec(String(text || "").trim());
  if (m) {
    event.cancel();
    dbg.mark(m[1]);
    script.chat(dbg.running() ? `§6Nuc Run: §fmarked in debug run #${dbg.run()}` : "§6Nuc Run: §fno run is being logged right now");
    return;
  }
  dbg.chatOut(text);
});
on("guiOpen", (name, title) => dbg.guiOpen(name, title));
on("guiClose", () => dbg.guiClose());
on("actionBar", (text) => dbg.actionBar(text));
on("worldLoad", () => dbg.event("WORLD", "world loaded"));
on("serverDisconnect", (reason) => dbg.event("DISCONNECT", reason || "(no reason)"));
on("itemGain", (id, amount, source) => {
  dbg.event("ITEM", `${id} x${amount} (${source})`);
  if (String(id || "").toUpperCase() === "DIVAN_ALLOY") alloySeen.push(`picked up ${amount > 1 ? `${amount} ` : ""}Divan's Alloy (${source || "?"})`);
});
on("purseChange", (coins, purse, reason) => dbg.event("PURSE", `${coins > 0 ? "+" : ""}${coins} -> ${purse} (${reason})`));

// unbound until set in the polinex keybinds list, which keeps whatever key you pick
keybind.create(`Toggle ${NAME}`, 0, () => {
  if (player.isGuiOpen()) return;
  toggleNucRun();
});

// raised by the governor after every nth run's loot pickup, dropped once the helper takes over (it'd fire again otherwise)
let sellWanted = false;
// Sell Sacks (user 11-22): polinex's Auto Sell module has its own "Sell Sacks"; while our sell runs it's set to ours,
// then put back to what it was (store key, so a crash mid-sell puts it back at the next load)
const SACKS_KEY = "autoSellSacksWas";
let sacksWas = null;
function sacksSetting() {
  try {
    const m = module.get("Auto Sell");
    return m ? m.getSetting("Sell Sacks") : null;
  } catch (e) {
    return null;
  }
}
function sacksForSell(selling) {
  const st = sacksSetting();
  if (!st) {
    if (selling && sellSacks.value) log("SELL", "no \"Sell Sacks\" setting on Polinex's Auto Sell, sacks follow its own settings");
    return;
  }
  try {
    if (selling) {
      if (sacksWas === null) {
        sacksWas = !!st.getValue();
        govStore.set(SACKS_KEY, sacksWas ? "1" : "0");
      }
      if (!!st.getValue() !== !!sellSacks.value) {
        st.setValue(!!sellSacks.value);
        log("SELL", `Auto Sell's Sell Sacks ${sellSacks.value ? "on" : "off"} for this sell (yours: ${sacksWas ? "on" : "off"})`);
      }
    } else if (sacksWas !== null) {
      if (!!st.getValue() !== sacksWas) st.setValue(sacksWas);
      sacksWas = null;
      govStore.remove(SACKS_KEY);
    }
  } catch (e) {
    log("WARN", `couldn't set Auto Sell's Sell Sacks: ${e}`);
  }
}

// set when the helper that took over is the sell the governor asked for; any other helper pauses the run
let sellHelper = false;
const helperRunning = () => /helper/i.test(mac.currentState() || "");
// the fetches hold still and leave the open menu alone meanwhile. not a pause by itself: polinex's player notifier
// shows as a helper for under 0.25s, often
globalThis.__nucHelper = () => helperRunning() && !sellHelper;
mac.addHelper("autoSell", () => sellWanted, true);
mac.onHelperEnd(() => {
  sellWanted = false;
  sacksForSell(false);
  sellHelper = false;
  mac.setState("NUC_RUN");
});

const govStore = storeFor("gov");
// a sell cut off by a crash or reload left it switched: back to yours
try {
  const was = govStore.get(SACKS_KEY);
  const st = was !== null && was !== undefined ? sacksSetting() : null;
  if (st) st.setValue(was === "1");
  if (was !== null && was !== undefined) govStore.remove(SACKS_KEY);
} catch (e) { /* no store yet */ }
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
// dead ends and refusals are learned per lobby and only cleared by a world load; a bad hop can teach one that then
// makes every later trip walk around it (11-11 jungle)
// the saved routes go too, or only one area's: /nucforget divan
const FORGET_AREAS = [["jungle", /^(jungle|temple)/], ["precursor", /^(precursor|robot)/], ["goblin", /^(goblin|king)/], ["divan", /^(divan|mines)/], ["bal", /^bal$/], ["placer", /^(placer|place|crystals?)$/]];
on("chatSend", (text, event) => {
  const said = /^\/?nucforget(?:\s+(.*?))?\s*$/i.exec(String(text || "").trim());
  if (!said) return;
  event.cancel();
  const asked = String(said[1] || "").toLowerCase();
  if (asked && asked !== "all") {
    const area = FORGET_AREAS.find(([, re]) => re.test(asked));
    if (!area) return script.chat(`§6Nuc Run: §cno area called "${asked}". §f/nucforget, or /nucforget ${FORGET_AREAS.map(([k]) => k).join(", ")}`);
    const n = routeMems[area[0]].forgetMine();
    log("PLAN", `/nucforget ${area[0]}: ${n} route(s)`);
    return script.chat(`§6Nuc Run: §fforgot ${n} saved route${n === 1 ? "" : "s"} for ${SECTIONS[area[0]]}`);
  }
  const counts = FORGET_AREAS.map(([k]) => [k, routeMems[k].forgetMine()]).filter(([, n]) => n);
  const total = counts.reduce((sum, [, n]) => sum + n, 0);
  const z = (globalThis.__nucLobby || {}).zones;
  const dead = z && z.dead ? z.dead.length : 0;
  const refused = z && z.refused ? z.refused.length : 0;
  if (z) {
    if (z.dead) z.dead.length = 0;
    if (z.refused) z.refused.length = 0;
  }
  if (globalThis.__nucLobby && globalThis.__nucLobby.exits) globalThis.__nucLobby.exits.length = 0;
  log("PLAN", `/nucforget: ${total} route(s), ${dead} dead end(s), ${refused} refused spot(s)`);
  script.chat(`§6Nuc Run: §fforgot ${total} saved route${total === 1 ? "" : "s"}${total ? ` (${counts.map(([k, n]) => `${k} ${n}`).join(", ")})` : ""}, ${dead} dead end(s) and ${refused} refused teleport spot(s)`);
});
const deposit = createDeposit({ log, rows: () => stateRows(depositSaved()), since: () => macroStartedAt });
// bal's fight loadout left on when the governor moves on without him (same helper bal's loadout.js drives)
let loadoutSwap = null;
let loadoutBusySince = 0;
// a swap asked while another polinex op of ours (a jax refill, a deposit) runs waits for it, up to this
const LOADOUT_BUSY_WAIT_MS = 20000;
const balLoadoutBack = {
  reset() {
    if (loadoutSwap && loadoutSwap.running()) loadoutSwap.stop();
    loadoutSwap = null;
    loadoutBusySince = 0;
  },
  tick(target) {
    if (!loadoutSwap) {
      try {
        loadoutSwap = helper.loadout(target);
      } catch (e) {
        const msg = String(e.message || e);
        if (/already running/i.test(msg) && (!loadoutBusySince || Date.now() - loadoutBusySince < LOADOUT_BUSY_WAIT_MS)) {
          if (!loadoutBusySince) log("LOADOUT", `loadout ${target} waits: another polinex op is running`);
          loadoutBusySince = loadoutBusySince || Date.now();
          return null;
        }
        loadoutBusySince = 0;
        return { ok: false, why: `loadout ${target} failed: ${msg}` };
      }
      loadoutBusySince = 0;
      return null;
    }
    if (loadoutSwap.running()) return null;
    const ok = loadoutSwap.successful();
    const why = ok ? `equipped loadout ${target}` : `loadout ${target} failed: ${loadoutSwap.error() || "unknown error"}`;
    loadoutSwap = null;
    return { ok, why };
  },
};

const HELPER_ITEMS = {
  jungle: { label: "Grappling Hook", is: (it) => it.id === "GRAPPLING_HOOK" },
  bal: { label: "Wither Cloak", is: (it) => /wither[ _]cloak/i.test(it.id || "") || /wither cloak/i.test(util.stripColor(it.name || "")) },
};
const HELPER_CONFIRM_MS = 2000;
let helperMove = null;
const helperItem = {
  // true when a swap was started; false when it's off, already in the hotbar, or there's nothing to swap in
  begin(task) {
    const want = HELPER_ITEMS[task], n = helperSlot();
    if (!want || !n) return false;
    const slot = n - 1;
    const has = (i) => {
      const it = player.itemInfo(i);
      return !!it && it.count > 0 && want.is(it);
    };
    for (let i = 0; i < 9; i++) {
      if (!has(i)) continue;
      if (i !== slot) log("HELPER", `${want.label} already in hotbar slot ${i + 1}, left it there`);
      return false;
    }
    if (slot === player.etherwarpSlot()) {
      log("HELPER", `helper slot ${n} holds your etherwarp item, not swapping the ${want.label} in`);
      return false;
    }
    let from = -1;
    for (let i = 9; i < 36 && from < 0; i++) if (has(i)) from = i;
    if (from < 0) {
      log("HELPER", `no ${want.label} in the inventory for helper slot ${n}, starting ${task} without it`);
      return false;
    }
    const prev = player.itemInfo(slot);
    log("HELPER", `${want.label}: inventory ${from} -> hotbar ${n}${prev && prev.count > 0 ? ` (in place of ${util.stripColor(prev.name || prev.id || "?")})` : ""}`);
    helperMove = { want, from, slot, started: false, done: null, doneAt: 0 };
    return true;
  },
  tick() {
    const m = helperMove;
    if (!m) return { ok: true, why: "nothing to swap" };
    if (!m.started) {
      if (player.isGuiOpen()) {
        inventory.close();
        return null;
      }
      m.started = true;
      inventory.moveToHotbar(m.from, m.slot, (ok) => {
        m.done = ok;
        m.doneAt = Date.now();
      });
      return null;
    }
    if (m.done === null) return null;
    const it = player.itemInfo(m.slot);
    if (m.done && it && m.want.is(it)) {
      helperMove = null;
      return { ok: true, why: `${m.want.label} in hotbar slot ${m.slot + 1}` };
    }
    if (Date.now() - m.doneAt < HELPER_CONFIRM_MS) return null;
    helperMove = null;
    return { ok: false, why: `the ${m.want.label} swap into hotbar slot ${m.slot + 1} didn't take` };
  },
  reset() {
    helperMove = null;
  },
};

governor = createGovernor({
  log,
  // Session Limit: checked as each loop ends (all five placed); the reason it returns stops the macro there
  sessionOver: () => (sessionDue() ? endSession("reached") : null),
  say: (m) => script.chat(`§6Nuc Run: §f${m}`),
  pos: () => player.pos(),
  onGround: () => player.onGround(),
  inHollows: () => /CRYSTAL_(HOLLOWS|NUCLEUS)/.test(skyblock.location()),
  structures: () => Array.from(skyblock.chStructures()),
  tablist: () => Array.from(skyblock.tablist()),
  sendCommand: (c) => player.sendCommand(c),
  health: () => player.health(),
  store: govStore,
  modules,
  balTimer,
  betweenEvery: () => betweenEvery.value,
  sell: {
    on: () => autoSell.value,
    request: () => {
      sellWanted = true;
      sacksForSell(true);
    },
    cancel: () => {
      sellWanted = false;
      sacksForSell(false);
    },
    busy: () => helperRunning(),
  },
  deposit: {
    on: () => storeItems.value,
    begin: () => deposit.begin(),
    tick: () => deposit.tick(),
    stop: () => deposit.stop(),
  },
  // the safety cap tells you on the desktop and in game; the macro carries on (user 11-23)
  notify: (text) => {
    try {
      notification.desktop(String(text).slice(0, 200));
    } catch (e) { /* no desktop notifications */ }
    try {
      notification.error("Nuc Run", text);
    } catch (e) { /* no in-game notifications */ }
  },
  loadout: balLoadoutBack,
  // the placer's side is in crystal_placer/run.js
  placer: { lootOnly: (v, nudge) => { globalThis.__nucPlacer = { lootOnly: v, nudge: nudge || 0 }; } },
  // divan's side is in mines_of_divan/run.js
  divan: {
    digOnly: (v) => { divanAsk().digOnly = !!v; },
    leave: (why) => { divanAsk().leave = why || null; },
    carried: () => (divanAsk().carried ? divanAsk().carried() : null),
  },
  helperItem,
  freeSlots: () => inventory.freeSlots(),
  onStop: (ok, reason) => {
    // stopped by us, not you: anything that turns it straight back on (the detector macro's takeover handing back) is
    // undone (onEnable). after HOLD_STOP_MS a start is yours again
    if (reason && reason !== "macro stopped") holdStop = { reason, until: Date.now() + HOLD_STOP_MS };
    const ref = macro.get(NAME);
    if (ref && ref.isRunning()) ref.stop();
    // stopped by something other than you (a run that can't place, a lobby change...): you may be afk, so say it on
    // the desktop too (user 11-22). the session limit and the alloy stop send their own
    if (!ok && reason && !/^macro stopped$|Divan's Alloy|session limit/.test(reason)) {
      try {
        notification.desktop(`Nuc Run stopped: ${reason}`.slice(0, 200));
      } catch (e) { /* no desktop notifications */ }
      try {
        notification.error("Nuc Run stopped", reason);
      } catch (e) { /* no in-game notifications */ }
    }
  },
});

mac.onEnable(() => {
  if (!gate.enabled()) gate.toggle(true);
  mac.setState("NUC_RUN");
  // started again right after the governor stopped it (11-22 bug report: the alloy stop came during divan's detector
  // takeover, which on hand-back turned Nuc Run back on and it went to Bal): stopped again, once
  if (holdStop && Date.now() < holdStop.until) {
    const why = holdStop.reason;
    holdStop = null;
    log("STOP", `Nuc Run turned back on right after it stopped (${why}): stopping it again`);
    script.chat(`§6Nuc Run: §estopped again (${why}); start it yourself to carry on`);
    script.after(50, () => {
      const ref = macro.get(NAME);
      if (ref && ref.isRunning()) ref.stop();
    });
    return;
  }
  // started again by the detector macro's takeover handing back: the run carries on where it was
  if ((handoff || restarting) && governor.running()) {
    log("HANDOFF", restarting ? "Nuc Run started again after the detector macro gave up" : "Nuc Run back from the detector macro");
    restarting = false;
    return;
  }
  macroStartedAt = Date.now();
  startSession();
  governor.start();
});
mac.onDisable(() => {
  sellWanted = false;
  sellHelper = false;
  sacksForSell(false);
  if (handingOff() && governor.running()) {
    log("HANDOFF", "Nuc Run set aside while Polinex's detector macro digs the Scavenged items");
    return;
  }
  if (governor.running()) governor.stop("macro stopped");
});
mac.onResume(() => governor.resume());
mac.onState("NUC_RUN", () => {});
function hudLine(label, value) {
  mac.hud(() => {
    const st = governor.status();
    const v = st ? value(st) : label === "State" ? "Idle" : null;
    return `${typeof label === "function" ? (st ? label(st) : "Run") : label}: ${v === null ? "—" : v}`;
  });
}
const GOV_STATES = { plan: "Planning", warp: "Warping", start: "Starting", confirm: "Confirming", store: "Storing" };
const words = (s) => s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());
const crystalsFound = (st) => st.crystals.filter((c) => c.state === "done" || c.state === "found" || c.state === "placed").length;
const runStats = (st) => (st.session.runs ? st.session : st.allTime.runs ? st.allTime : null);
hudLine("State", (st) => (st.task ? `${words(st.task)} · ${words(st.step)}` : GOV_STATES[st.step] || words(st.step)));
hudLine("Crystals", (st) => `${crystalsFound(st)}/5`);
hudLine("Bal", (st) => (st.bal.state === "unknown" ? "Unknown" : st.bal.text.replace(/^Bal /, "")));
hudLine((st) => `Run #${st.run}`, (st) => (st.etaS ? `ETA ${clock(st.etaS)}` : clock(st.runS)));
hudLine("Runs / hr", (st) => { const r = runStats(st); return r && r.avgS > 0 ? (3600 / r.avgS).toFixed(1) : null; });
const signed = (n) => (n === null ? null : `${n < 0 ? "-" : ""}${util.formatNumber(Math.abs(n))}`);
hudLine("Profit / Run", () => signed(profit.perRun()));
hudLine("Lifetime Earned", () => (profit.lifetime().runs ? signed(profit.lifetime().earned) : null));
hudLine("Lifetime Runs", () => (profit.lifetime().runs ? String(profit.lifetime().runs) : null));
hudLine("Lifetime / Run", () => signed(profit.lifetime().perRun));

const arrows = createArrowRefill({
  log,
  say: (m) => script.chat(`§6Nuc Run: §f${m}`),
  on: () => refillArrows.value,
  after: (ms, fn) => script.after(Math.ceil(ms / 50), fn),
});
const chat = [];
on("chatReceive", (text) => {
  chat.push(text);
  dbg.chatIn(text);
  arrows.onChat(strip(text));
});

// bal's timer, saved whenever it changes and restored on a reload into the same lobby; older than this it's dropped
const BAL_TIMER_KEEP_MS = 20 * 60 * 1000;
let balSaved = null;
function saveBalTimer() {
  if (!lobbyServer) return;
  const snap = JSON.stringify(balTimer.snapshot());
  if (snap === balSaved) return;
  balSaved = snap;
  balStore.set("timer", JSON.stringify({ lobby: lobbyServer, savedAt: Date.now(), snap: JSON.parse(snap) }));
}
function restoreBalTimer(id) {
  let saved = null;
  try {
    saved = JSON.parse(balStore.get("timer") || "null");
  } catch (e) {}
  if (!saved || saved.lobby !== id || !(Date.now() - saved.savedAt < BAL_TIMER_KEEP_MS)) return;
  if (!balTimer.restore(saved.snap)) return;
  balSaved = JSON.stringify(balTimer.snapshot());
  log("BAL", `timer restored from before the reload (${Math.round((Date.now() - saved.savedAt) / 1000)}s old): ${balTimer.describe()}`);
}

// read once a second; a new id counts after LOBBY_READS same reads in a row, a cut-off read of the current one never
// (11-11: "m74CV -> m74C" for one read while a restart notice redrew the scoreboard reset the bal timer, dropped divan)
const LOBBY_READS = 3;
let lobbyServer = null;
let lobbyCand = null, lobbyCandN = 0;
function lobbyChanged() {
  // the shared travel's reader: polinex's serverId, or the scoreboard's date line when that reads null (11-22)
  const id = globalThis.__nucServerId ? globalThis.__nucServerId() : null;
  if (!id || id === lobbyServer) {
    lobbyCand = null;
    return null;
  }
  if (!lobbyServer) {
    lobbyServer = id;
    restoreBalTimer(id);
    return null;
  }
  if (lobbyServer.startsWith(id)) return null;
  // a server id and a scanner one (scan:...) are never the same kind of name, so a switch between them isn't a new
  // lobby (11-22 bug report: polinex's serverId dropping out would have read as one); moved structures still are,
  // through the structure check
  if (id.startsWith("scan:") !== lobbyServer.startsWith("scan:")) {
    lobbyCand = null;
    return null;
  }
  lobbyCandN = lobbyCand === id ? lobbyCandN + 1 : 1;
  lobbyCand = id;
  if (lobbyCandN < LOBBY_READS) return null;
  const was = lobbyServer;
  lobbyServer = id;
  lobbyCand = null;
  return `server ${was} -> ${id}`;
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

// a divan's alloy for us stops the macro and tells you (user 11-22, Stop On Divan's Alloy). the ALLOY! broadcast names
// whoever found it, so only ours counts; the item landing in the inventory counts too. hooks only queue, the tick acts
const ALLOY_LINE = /^ALLOY! (?:\[[^\]]+\] )?(\S+) just found a Divan's Alloy!/;
const ALLOY_REPEAT_MS = 30000;
const alloySeen = [];
let alloyAt = 0;
function onAlloy(why) {
  if (Date.now() - alloyAt < ALLOY_REPEAT_MS) return;
  alloyAt = Date.now();
  dbg.event("ALLOY", why);
  if (!stopOnAlloy.value) return void log("ALLOY", `${why}; Stop On Divan's Alloy is off, carrying on`);
  const was = governor.running();
  log("ALLOY", `${why}: ${was ? "stopping the macro" : "the macro wasn't running"}`);
  script.chat("§6§lNuc Run: §d§lDIVAN'S ALLOY!§r §f" + (was ? "macro stopped" : "(macro wasn't running)"));
  try {
    notification.success("Divan's Alloy!", was ? "Nuc Run stopped" : "you got a Divan's Alloy");
  } catch (e) { /* no in-game notifications */ }
  try {
    notification.desktop(`Divan's Alloy dropped! ${was ? "Nuc Run stopped." : ""}`);
  } catch (e) { /* no desktop notifications */ }
  if (was) governor.stop("Divan's Alloy dropped");
}

let noLobbyWarned = false;
// a stop of ours not to be undone by an automatic restart right after it
const HOLD_STOP_MS = 15000;
let holdStop = null;

// Bal's Kill Yogs While Waiting asks this (user 11-22): nothing else gets done while we wait for him, either every
// crystal but Topaz is done, found or placed, or the governor chose to stay at his ledge over leaving for the rest
// (it times bal mid-route, so other crystals are nearly always left: 21:34 "staying: ~85s vs ~85s leaving")
globalThis.__nucBalAlone = () => {
  const st = governor && governor.running() ? governor.status() : null;
  if (!st) return false;
  if (st.balStaying) return true;
  return st.crystals.every((c) => c.key === "bal" || c.state === "done" || c.state === "found" || c.state === "placed");
};

// shared travel asks this: which areas are worth planning ahead to, and whether to keep recording terrain
globalThis.__nucAreasLeft = () => {
  const st = governor && governor.running() ? governor.status() : null;
  return st ? st.crystals.filter((c) => c.state === "left" || c.state === "current").map((c) => c.key) : null;
};

// Session Limit (user 11-22): a session is one macro start; at the first loop end past the hours it stops with a summary
// (also in chat and on the desktop). a loop still going SESSION_GRACE_MS past the limit is stopped where it is
const SESSION_GRACE_MS = 15 * 60000;
let session = null;
function startSession() {
  const life = profit.lifetime();
  session = { at: Date.now(), runs0: life.runs, earned0: life.earned, loops0: loopsNow(), reported: false };
}
function loopsNow() {
  const st = governor && governor.status();
  return st ? st.session.runs : 0;
}
const sessionMs = () => sessionHours.value * 3600000;
const sessionDue = () => !!session && sessionLimit.value && Date.now() - session.at >= sessionMs();
function endSession(how) {
  if (!session || session.reported) return null;
  session.reported = true;
  const life = profit.lifetime();
  const hrs = (Date.now() - session.at) / 3600000;
  const loops = Math.max(0, loopsNow() - session.loops0);
  const earned = life.earned - session.earned0;
  const runs = life.runs - session.runs0;
  const h = Math.floor(hrs), m = Math.round((hrs - h) * 60);
  const parts = [`${h}h ${String(m).padStart(2, "0")}m`, `${loops} loop${loops === 1 ? "" : "s"}${hrs > 0 ? ` (${(loops / hrs).toFixed(1)}/h)` : ""}`];
  if (runs > 0) parts.push(`${signed(earned)} coins (${signed(hrs > 0 ? earned / hrs : 0)}/h, ${signed(earned / runs)}/run)`);
  const summary = parts.join(", ");
  const why = `session limit ${how} (${sessionHours.value}h): ${summary}`;
  log("SESSION", why);
  script.chat(`§6§lNuc Run: §esession over§f after ${summary}`);
  try {
    notification.success("Nuc Run session over", summary);
  } catch (e) { /* no in-game notifications */ }
  try {
    notification.desktop(`Nuc Run session over: ${summary}`);
  } catch (e) { /* no desktop notifications */ }
  return why;
}
let tickNo = 0;
let wasPaused = false;
const HELPER_PAUSE_TICKS = 5;
let otherHelperTicks = 0;
on("tick", () => {
  if (tickNo % 20 === 0 && governor.running()) tpsProbe();
  if (tickNo % 20 === 0 && (governor.running() || profit.waiting())) profit.tick();
  while (chat.length) {
    const raw = chat.shift();
    const line = strip(raw);
    const alloy = ALLOY_LINE.exec(line.trim());
    if (alloy && alloy[1] === player.name()) onAlloy(`found a Divan's Alloy ("${line.trim()}")`);
    balTimer.onChat(line);
    governor.onChat(line);
    profit.onChat(raw, line);
  }
  while (alloySeen.length) onAlloy(alloySeen.shift());
  if (governor.running() && sessionDue() && Date.now() - session.at >= sessionMs() + SESSION_GRACE_MS) {
    const why = endSession("passed, the loop ran 15 min over");
    if (why) governor.stop(why);
  }
  // no server id 10s into a run: route memory, leg memory and the lobby check are off. 11-22: polinex's streamer mode
  // (hide server) blanked both polinex's serverId and the scoreboard's date line all session; say so once
  if (!noLobbyWarned && governor.running() && macroStartedAt && Date.now() - macroStartedAt > 10000 && globalThis.__nucServerId && !globalThis.__nucServerId()) {
    noLobbyWarned = true;
    log("WARN", "no server id (polinex's serverId and the scoreboard both blank): route memory is off this session");
    script.chat("§6Nuc Run: §eno server id, so routes aren't remembered. If Polinex's Streamer Mode has §fHide Server§e on, turn it off");
  }
  while (runEvents.length) {
    const e = runEvents.shift();
    dbg.runEvent(e.key, e.ev);
    governor.onRunEvent(e.key, e.ev);
  }
  if (++tickNo % 20 === 0 && /CRYSTAL_(HOLLOWS|NUCLEUS)/.test(skyblock.location())) {
    const moved = lobbyChanged();
    if (moved) {
      log("LOBBY", `${moved}: new lobby, bal timer reset`);
      balTimer.reset();
      if (governor.running()) governor.stop("lobby changed");
    }
    saveBalTimer();
  }
  const ref = macro.get(NAME);
  // the takeover ended without starting Nuc Run again (you or a failsafe stopped the detector macro): end the run too
  try {
    if (client.isKeyDown(panicKey)) handback.panic(Date.now());
  } catch (e) {}
  if (handoff && handoff !== true && !handoff.running()) {
    const result = handoff.result();
    handoff = null;
    detectorGo = false;
    if (result !== "resumed" && governor.running() && !(ref && ref.isRunning())) handback.ended(result, Date.now());
  }
  if (stopAsked) {
    const { why, anyway } = stopAsked;
    stopAsked = null;
    if (governor.running() && (anyway || !(ref && ref.isRunning()))) {
      handback.cancel();
      governor.stop(why);
    }
  }
  if (handback.waiting()) {
    if (failsafeRunning()) handback.failsafe(Date.now());
    if (!governor.running() || (ref && ref.isRunning())) handback.cancel();
    const next = handback.step(Date.now());
    if (next && next.stop) governor.stop(next.stop);
    else if (next && next.detector) {
      log("HANDOFF", next.detector);
      detectorGo = true;
    }
    else if (next && !ref) governor.stop("the detector macro ended without handing back, and Nuc Run isn't listed to start again");
    else if (next) {
      log("HANDOFF", next.start);
      restarting = true;
      ref.start();
    }
  }
  const helper = helperRunning();
  if (sellWanted && helper) {
    sellWanted = false;
    sellHelper = true;
  }
  // the auto sell helper is a pause the governor asked for; others (auto soulflow) need the run off the menus they drive
  otherHelperTicks = helper && !sellHelper ? otherHelperTicks + 1 : 0;
  const otherHelper = otherHelperTicks >= HELPER_PAUSE_TICKS;
  const paused = otherHelper || menuGate.held() || (!!ref && ref.isPaused() && !helper);
  if (paused && !wasPaused) governor.interrupt(otherHelper ? `polinex helper running (${mac.currentState()})` : "macro paused (failsafe or break)");
  if (!paused && wasPaused) governor.resume();
  wasPaused = paused;
  // back on our feet after a death: run the dropped task again
  if (deathAt && Date.now() - deathAt > 3000 && player.health() > 0) {
    deathAt = 0;
    governor.resume();
  }
  if (!paused) governor.tick();
  // blatant mode wants polinex's instant rotations on; bal and jungle still hold it off where they need (instantrot.js)
  // or, with No Instant Rotations on, keeps it off the whole run; each puts back its own when it's no longer asked
  const ir = globalThis.__nucInstantRot;
  if (ir && ir.keepOn) {
    const blat = governor.running() && !!blatantEther.value;
    const opts = { log: (m) => log("ROT", m), store: govStore };
    ir.keepOn(blat && !noInstantRot.value, opts);
    if (ir.keepOff) ir.keepOff(blat && !!noInstantRot.value, opts);
  }
  dbg.tick(governor.running());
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
  if (bal.state === "up" && bal.growLeftS > 0) return { value: `grows ${clock(bal.growLeftS)}`, color: COLORS.due, frac: 1 - bal.growLeftS / bal.growS };
  if (bal.state === "up") return { value: `up ${clock(bal.upS)}`, color: COLORS.done, frac: 1 };
  if (bal.leftS > 0) return { value: clock(bal.leftS), color: COLORS.text, frac: 1 - bal.leftS / 60 };
  return { value: "due", color: COLORS.due, frac: 1 };
}

const panel = gui.hud({
  id: PANEL_ID,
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

