// dry run of the structure-scanner anchor + locate path with fake polinex globals (flat world, straight walking).
// usage: node locate_dry.js <repo dir> <jungle|precursor|goblin|divan>
// lobby 1: no saved offset -> run started far away travels to the scanner's structure, npc loads, offset learned.
// lobby 2: same store, structure moved -> anchor placed from the scanner alone before any npc loads.
// DIVAN_STORAGE=empty|tools: Tools From Storage on with /ec 6 holding nothing, or all four tools
// BUNDLE=1: run as in nuc run (script.macroStartedAt); RESTART=1 also restarts the macro before lobby 2
// HUNT=idle (divan): keep hunting after the locate with a floor at treasure level and detector readings; nav goes
// idle on the first walk to the treasure, so the spot gets dropped and later readings point back at it
// HUNT=overchest (divan): the treasure is a chest flush with the floor and the run starts standing on it (10-21 14:06);
// only a click from off its column opens it
// HUNT=walled (divan): the chest sits on the floor behind a gold block at feet height, the run pressed against the
// block (10-21 19:21); the line to the chest's middle hits the gold, only its top shows over it
// NATIVE=1|stopped|none (divan): Polinex Detector on with a fake "Metal Detector Macro" takeover that adds one
// Scavenged item every 2s (1); is stopped by hand after the first (stopped); or no such macro (none); lag = as 1, but
// the sidebar says Divan's Gateway until 2s into the detector step; startfail = the takeover ends at once, "start failed";
// ghost = the diamond is handed in by a keeper line alone, never carried; stall = stands still after the first item
// JADE=kept|placed|found|refused|late|obtained (divan): all four handed in, the run switched off, then started again:
// kept as is, after the crystal was placed or found elsewhere, or into a claim that answers that way
// KEEPLEG=pit|pitwarp (divan): the first keeper leg lands in a pit 2 below his floor, 2.2 flat from him (10-22 18:44);
// pit = a walk that ends within 1.5 of him climbs out, pitwarp = no walk climbs out, only a warp does
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const path = require("path");
const repo = path.resolve(process.argv[2]);
const which = process.argv[3];
const DIRS = { jungle: "jungle_temple", precursor: "precursor_city", goblin: "goblin_holdout", divan: "mines_of_divan" };
const dir = path.join(repo, DIRS[which]);

let now = 1_000_000;
Date.now = () => now;
let seed = 7;
Math.random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

const FLOOR = 60;
const store = process.argv[4] ? JSON.parse(process.argv[4]) : {};
let lobby;
// npc/anchor offsets from each structure point (the "truth" the module should learn)
const TRUTH = {
  jungle: { name: "Jungle Temple", npcName: "Kalhuiki Door Guardian", off: { x: -14, y: -9, z: 6 } },
  precursor: { name: "Precursor City", npcName: "Professor Robot", off: { x: 9, y: -4, z: -12 } },
  goblin: { name: "Goblin King", npcName: "King Yolkar", off: { x: 3, y: -2, z: 7 } },
  divan: { name: "Mines of Divan", npcName: null, off: null },
};
const T = TRUTH[which];

function makeLobby(sx, sz) {
  const s = { name: T.name, x: sx, y: FLOOR + 10, z: sz };
  const ents = [];
  if (which === "jungle") {
    // two guardians, the higher-x one is the origin
    const o = { x: s.x + T.off.x, y: s.y + T.off.y, z: s.z + T.off.z };
    ents.push({ id: 1, name: "§cKalhuiki Door Guardian", x: o.x + 0.5, y: o.y, z: o.z + 0.5 });
    ents.push({ id: 2, name: "§cKalhuiki Door Guardian", x: o.x - 6.5, y: o.y, z: o.z + 0.5 });
  } else if (which !== "divan") {
    const o = { x: s.x + T.off.x, y: s.y + T.off.y, z: s.z + T.off.z };
    ents.push({ id: 1, name: T.npcName, x: o.x + 0.5, y: o.y, z: o.z + 0.5 });
  } else {
    // keepers around centre = structure + (4,-5,4)
    const c = { x: s.x + 4, y: s.y - 5, z: s.z + 4 };
    const K = { diamond: [33, 0, 3], lapis: [-33, 0, -3], emerald: [-3, 0, 33], gold: [3, 0, -33] };
    let id = 1;
    for (const [t, o] of Object.entries(K)) ents.push({ id: id++, name: `Keeper of ${t[0].toUpperCase()}${t.slice(1)}`, x: c.x - o[0] + 0.5, y: c.y - o[1], z: c.z - o[2] + 0.5 });
    lobby = { s, ents, center: c };
    return;
  }
  lobby = { s, ents };
}

const blockAt = (x, y, z) => {
  x = Math.floor(x); y = Math.floor(y); z = Math.floor(z);
  const oc = overChest();
  if (oc && x === oc.x && z === oc.z && (y === oc.y || y === oc.y + 1)) return y === oc.y ? "minecraft:chest" : "minecraft:air";
  if (oc && walled() && x === oc.x && y === oc.y && z === oc.z + 1) return "minecraft:gold_block";
  if (lobby && lobby.center) {
    // divan treasure blocks so the centre verifies
    const src = fs.readFileSync(path.join(dir, "solver.js"), "utf8");
    if (!blockAt.offs) blockAt.offs = JSON.parse(src.match(/const TREASURE_OFFSETS = (\[[\s\S]*?\]);/)[1].replace(/\s/g, "").replace(",]", "]"));
    const c = lobby.center;
    for (const [a, b, d] of blockAt.offs) if (c.x + a === x && c.y + b === y && c.z + d === z) return "minecraft:gold_block";
    for (const [a, b, d] of blockAt.offs) if (c.x + a === x && c.y + b < y && y < c.y + b + 3 && c.z + d === z) return "minecraft:air";
  }
  if (process.env.HUNT && lobby && lobby.center && Math.hypot(x - lobby.center.x, z - lobby.center.z) < 60) return y < lobby.center.y - 21 ? "minecraft:stone" : "minecraft:air";
  // NATIVE=stallmove|stallagain: floor all round where the detector macro stalls; stallagain: it goes back and stalls there again
  if (/^stall(move|again)$/.test(process.env.NATIVE || "") && native && Math.hypot(x - P.x, z - P.z) < 12) return y < Math.floor(P.y) ? "minecraft:stone" : "minecraft:air";
  if (pit && x === pit.x && z === pit.z && y >= pit.y && y < lobby.center.y) return "minecraft:air";
  // KEEPLEG=walled: every keeper stands in a 1x1 pit, the floor 2 out round him built up 2 high (11-04 emerald, a player's build)
  if (process.env.KEEPLEG === "walled" && lobby && lobby.ents && (y === lobby.center.y || y === lobby.center.y + 1)
    && lobby.ents.some((e) => /keeper/i.test(e.name || "") && (d => d >= 1 && d <= 2)(Math.max(Math.abs(x - Math.floor(e.x)), Math.abs(z - Math.floor(e.z)))))) return "minecraft:cobblestone";
  // KEEPLEG=boxed: the leg's start spot is a pit walled in 2 high on every side (11-04 emerald keeper)
  if (process.env.KEEPLEG === "boxed" && legStart && lobby && lobby.center && (y === lobby.center.y || y === lobby.center.y + 1)
    && Math.abs(x - lobby.center.x) + Math.abs(z - lobby.center.z) === 1) return "minecraft:cobblestone";
  // the keepers' floor, so their legs can be warped
  if (process.env.KEEPLEG && lobby && lobby.center && Math.hypot(x - lobby.center.x, z - lobby.center.z) < 40) return y < lobby.center.y ? "minecraft:smooth_stone" : "minecraft:air";
  // only chunks within 96 blocks are loaded
  if (Math.hypot(x - P.x, z - P.z) > 96) return "minecraft:void_air";
  return y < FLOOR ? "minecraft:stone" : "minecraft:air";
};

const P = { x: 0, y: FLOOR, z: 0, px: 0, pz: 0 };
const walled = () => process.env.HUNT === "walled";
const overChest = () => (hunt && (process.env.HUNT === "overchest" || walled()) ? { x: hunt.b.x, y: hunt.b.y - (walled() ? 0 : 1), z: hunt.b.z } : null);
const chestClick = () => {
  const c = overChest();
  if (!c || hunt.found) return;
  const flat = Math.hypot(P.x - c.x - 0.5, P.z - c.z - 0.5);
  logs.push(`FAKE chest click ${flat.toFixed(2)} flat`);
  if (flat >= 1) { hunt.found = true; emit("chatReceive", "You found Scavenged Diamond Axe with your Metal Detector!"); }
};
const logs = [];
const handlers = {};
global.on = (e, h) => { (handlers[e] = handlers[e] || []).push(h); };
const emit = (e, ...a) => (handlers[e] || []).forEach((h) => h(...a));
const modules = [];
let mainModule = null;
const makeModule = (cfg) => { const m = { cfg, on: false, enabled() { return this.on; }, toggle(v) { if (v === this.on) return; this.on = v; (v ? cfg.onEnable : cfg.onDisable)?.(); } }; modules.push(m); return m; };
global.script = {
  log: (m) => logs.push(m), info: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push(m), chat: (m) => logs.push(`CHAT> ${m.replace(/§./g, "")}`),
  get: (k) => store[k] ?? null, set: (k, v) => { store[k] = v; }, remove: (k) => { delete store[k]; }, has: (k) => k in store,
};
let macroStartedAt = 1;
if (process.env.BUNDLE) global.script.macroStartedAt = () => macroStartedAt;
global.util = { stripColor: (s) => String(s).replace(/§./g, ""), setClipboard() {} };
global.skyblock = { location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => [{ ...lobby.s, pos: { ...lobby.s }, bounds: null }], tablist: () => [], tablistFooter: () => "", scoreboard: () => (process.env.NATIVE === "lag" && !(detectorAt && now - detectorAt >= 2000) ? ["⏣ Divan's Gateway"] : ["Mines of Divan"]), scoreboardContains: () => true, pet: () => null };
global.ButtonSetting = (n, d, fn) => ({ n, fn });
const fetchOn = !!process.env.DIVAN_STORAGE;
const loadoutOn = !!process.env.DIVAN_LOADOUT;
global.BooleanSetting = (n, d, v) => ({ n, value: n === "Polinex Detector" ? !!process.env.NATIVE : (fetchOn && n === "Tools From Storage") || (!!process.env.EWHUNT && n === "Etherwarp Hunt") || (loadoutOn && n === "Divan Loadout Swap") ? true : v });
global.SliderSetting = (n, d, a, b, v) => ({ n, value: loadoutOn && n === "Divan Loadout" ? 4 : v, dependsOn() { return this; } });
global.StringSetting = (n, d, v) => ({ n, value: fetchOn && n === "Tool Storages" ? "ec 6" : v, dependsOn() { return this; } });
const ec6 = {};
if (process.env.DIVAN_STORAGE === "tools") ["Lapis Sword", "Golden Hammer", "Diamond Axe", "Emerald Hammer"].forEach((t, i) => { ec6[9 + i * 2] = { name: `Scavenged ${t}`, id: "", count: 1, lore: [] }; });
let ecOpen = false;
let guiOpen = !!process.env.DETECTOR_GUI;
global.helper = { loadout(n) {
  logs.push(`FAKE helper.loadout ${n}`);
  const doneAt = now + 500;
  let stopped = false;
  return { running: () => !stopped && now < doneAt, successful: () => !stopped,
    error: () => stopped ? "Loadout stopped" : null, stop() { stopped = true; } };
} };
global.math = { randomInt: (a) => a };
let native = null, detectorAt = 0;
if (process.env.NATIVE) {
  const names = process.env.NATIVE === "none" ? ["Gemstone Macro", "Commission Macro"] : ["Gemstone Macro", "Metal Detector Macro"];
  global.macro = {
    list: () => names,
    get: (n) => (names.find((x) => x.toLowerCase() === n.toLowerCase()) ? { name: () => n, isPaused: () => !!(native && native.paused) } : null),
    takeover(name, cfg) {
      logs.push(`FAKE takeover ${name}`);
      // a takeover again (selfoff) carries on from the items the last one dug
      const before = native ? native.added : 0;
      native = { name, cfg, at: now - 2000 * before, added: before, result: "", running: process.env.NATIVE !== "startfail", starts: (native ? native.starts : 0) + 1 };
      if (!native.running) { native.result = "start failed"; logs.push("FAKE takeover start failed"); }
      return { running: () => native.running, result: () => native.result, previous: () => "", stop() { native.running = false; native.result = "done"; } };
    },
  };
}
// the fake detector macro: one Scavenged item every 2s into the inventory until handed back
function nativeTick() {
  if (!detectorAt && logs.some((l) => /RUN step detector/.test(l))) detectorAt = now;
  if (!native || !native.running) return;
  if (native.cfg.until && native.cfg.until()) { native.running = false; native.result = "done"; logs.push("FAKE takeover handed back"); return; }
  // ghost: the diamond axe goes in by an etherwarp click on his keeper mid-flight (11-06), only his chat line shows it
  const tools = process.env.NATIVE === "ghost" ? ["Lapis Sword", "Golden Hammer", "Emerald Hammer"] : ["Lapis Sword", "Golden Hammer", "Diamond Axe", "Emerald Hammer"];
  if (process.env.NATIVE === "ghost" && native.added === 1 && !native.ghost) {
    native.ghost = true;
    emit("chatReceive", "[NPC] Keeper of Diamond: Excellent! You have returned the Scavenged Diamond Axe to its rightful place!");
  }
  // paused: a pause after the first item runs out 20s later; unpaused: it's resumed instead and finishes
  if (/paused$/.test(process.env.NATIVE) && native.added === 1 && !native.was) {
    native.paused = native.paused || now;
    if (now - native.paused < 20000) return;
    native.paused = 0;
    native.was = true;
    if (process.env.NATIVE === "paused") { native.paused = 1; native.running = false; native.result = "interrupted"; logs.push("FAKE resume window expired"); return; }
    native.at = now - 2000;
  }
  if (process.env.NATIVE === "stallagain" && native.added >= 1) { const q = (nativeTick.q = nativeTick.q || { ...P }); if (native.starts > 1) Object.assign(P, { x: q.x, y: q.y, z: q.z }); }
  // stall: stands still by the next treasure after the first item and never digs it (11-20 02:33, 45s at 3.5m)
  if (/^stall/.test(process.env.NATIVE) && native.added >= 1 && !(process.env.NATIVE === "stallmove" && native.starts > 1)) return;
  if (now - native.at >= 2000 * (native.added + 1) && native.added < tools.length) {
    inv[20 + native.added] = { name: `Scavenged ${tools[native.added]}`, id: "", count: 1, lore: [] };
    native.added++;
    if (process.env.NATIVE === "stopped") { native.running = false; native.result = "interrupted"; logs.push("FAKE detector macro stopped by hand"); }
    // selfoff: it switches itself off after the second item on its first start (no drill in the hotbar, 11-21)
    if ((process.env.NATIVE === "selfoff" || process.env.NATIVE === "selfoffsafe") && native.added === 2 && native.starts === 1) {
      if (process.env.NATIVE === "selfoffsafe") emit("chatReceive", "[Cerberus] » INCORRECT ETHERWARP");
      native.running = false; native.result = "interrupted"; logs.push("FAKE detector macro switched itself off");
    }
  }
}
global.inventory = {
  moveToHotbar(from, slot, onDone) {
    logs.push(`FAKE move inventory ${from} -> hotbar ${slot} (gui: ${ecOpen || guiOpen})`);
    if (process.env.DETECTOR_MOVE === "fail" || ecOpen || guiOpen || !inv[from]) return onDone(false);
    [inv[from], inv[slot]] = [inv[slot], inv[from]];
    onDone(true);
  },
  freeSlots: () => inv.filter((x) => !x).length,
  items: () => inv.map((it, slot) => (it ? { slot, ...it } : null)).filter(Boolean),
  isOpen: () => ecOpen, name: () => (ecOpen ? "Ender Chest (6/9)" : ""), close() { logs.push("FAKE close screen"); ecOpen = false; guiOpen = false; },
  openItems: () => Object.entries(ec6).map(([slot, it]) => ({ slot: +slot, ...it })),
  clickSlot(slot) {
    const to = inv.indexOf(null); if (to < 0 || !ec6[slot]) return; inv[to] = ec6[slot]; delete ec6[slot]; logs.push(`FAKE took ${inv[to].name}`); },
};
global.esp = { blockOutline() {}, blockFill() {} };
global.client = { tps: () => 20, fps: () => 120 };
global.packet = new Proxy({}, { get: (t, k) => String(k) });
global.scan = { create: () => ({ start() {}, stop() {}, positions: () => [], count: () => 0 }) };
const heldNames = { jungle: ["Jungle Key", "JUNGLE_KEY"], precursor: ["Precursor Apparatus", "PRECURSOR_APPARATUS"], goblin: ["Goblin Egg", "GOBLIN_EGG"], divan: ["Metal Detector", "DWARVEN_METAL_DETECTOR"] };
const inv = new Array(36).fill(null);
inv[0] = { name: "Aspect of the Void", id: "ASPECT_OF_THE_VOID", count: 1, lore: [] };
inv[process.env.DETECTOR_MOVE && which === "divan" ? 12 : 1] = { name: heldNames[which][0], id: heldNames[which][1], count: 1, lore: [] };
inv[2] = { name: "Fishing Rod", id: "ROD", count: 1, lore: [] };
if (process.env.DETECTOR_MOVE === "full" && which === "divan") for (let i = 1; i < 9; i++) if (!inv[i]) inv[i] = { name: `Hotbar item ${i}`, id: `ITEM_${i}`, count: 1, lore: [] };
global.player = {
  pos: () => ({ x: P.x, y: P.y, z: P.z }), blockPos: () => ({ x: Math.floor(P.x), y: Math.floor(P.y), z: Math.floor(P.z) }),
  x: () => P.x, y: () => P.y, z: () => P.z, prevX: () => P.px, prevZ: () => P.pz, motionX: () => 0, motionY: () => 0, motionZ: () => 0,
  yaw: () => 0, pitch: () => 0, onGround: () => true, health: () => 20, vehicle: () => null, fishingHook: () => null, heldItemSlot: () => heldSlot, setHeldItemSlot(n) { if (process.env.KEEPCLICK) heldSlot = n; return true; },
  heldItemName: () => "", itemInfo: (s) => inv[s], isGuiOpen: () => ecOpen || guiOpen, etherwarpSlot: () => 0, fishingRodSlot: () => 2, resetWASD() {}, setKey: (k, on) => { if (k === "attack" && on) chestClick(); if (k === "forward" && on && /^(stuck|enclosed)$/.test(process.env.KEEPLEG || "")) P.z += 0.1; }, isKeyDown: () => false,
  rightClick: () => (process.env.KEEPCLICK && logs.push("FAKE right click"), chestClick(), true), leftClick: () => (chestClick(), true), legitLeftClick: () => chestClick(), mouseOverBlock: () => { const c = overChest(); if (c && walled() && (!aimedAt || aimedAt.y < c.y + 0.6)) return { x: c.x, y: c.y, z: c.z + 1 }; return c; },
  sendCommand: (c) => { logs.push(`FAKE /${c}`); if (c === "ec 6") ecOpen = true; },
};
const loadedEnts = () => (lobby.ents || []).filter((e) => Math.hypot(e.x - P.x, e.z - P.z) <= 64);
let heldSlot = 0;
// KEEPCLICK=body|player|none (divan): what's under the crosshair at a keeper once aimed: his own body entity (a fake
// player, not his nametag's id), a real player stood on him, or nothing
const keepUnder = () => {
  const how = process.env.KEEPCLICK;
  if (!how || how === "none" || !aimedAt) return null;
  const k = loadedEnts().find((e) => /keeper/i.test(e.name || "") && Math.hypot(e.x - aimedAt.x, e.z - aimedAt.z) < 1);
  return k ? { id: 99999, type: "minecraft:player", player: true, name: how === "body" ? "a1b2c3d4e5" : "SomePlayer", x: k.x, y: k.y, z: k.z } : null;
};
global.entity = {
  near: (r) => loadedEnts().filter((e) => Math.hypot(e.x - P.x, e.y - P.y, e.z - P.z) <= r).map((e) => ({ ...e, player: false, dist: Math.hypot(e.x - P.x, e.z - P.z) })),
  players: (r) => loadedEnts().filter((e) => Math.hypot(e.x - P.x, e.y - P.y, e.z - P.z) <= r).map((e) => ({ ...e, player: true, dist: Math.hypot(e.x - P.x, e.z - P.z) })),
  byId: (id) => loadedEnts().find((e) => e.id === id) || null,
  mouseOver: () => keepUnder(), visiblePointOn: (id) => { const k = /^(rim|walled)$/.test(process.env.KEEPLEG || "") && (lobby.ents || []).find((e) => e.id === id); return k ? { x: k.x, y: k.y + 1.7, z: k.z } : null; }, standingPosOf: () => null, interact: (id) => { logs.push(`FAKE interact ${id}`); return true; },
};
global.world = {
  blockAt, blockState: (p) => (/void_air/.test(blockAt(p.x, p.y, p.z)) ? null : { id: blockAt(p.x, p.y, p.z), properties: {} }),
  isSolid: (p) => !/air/.test(blockAt(p.x, p.y, p.z)),
  eyePos: () => ({ x: P.x, y: P.y + 1.62, z: P.z }),
};
let navT = null, navRange = 1, hunt = null, pit = null;
const pitClimb = () => pit && process.env.KEEPLEG === "pit" && navT.y > P.y && Math.hypot(navT.x - P.x, navT.z - P.z) <= 1.5;
global.nav = {
  walkTo(t, o) {
    if (hunt && process.env.HUNT === "idle" && !hunt.idled && Math.hypot(t.x - hunt.b.x - 0.5, t.z - hunt.b.z - 0.5) < 4) { hunt.idled = true; hunt.stuck = true; navT = { x: t.x, y: t.y, z: t.z }; navRange = 1; return true; }
    navT = { x: t.x, y: t.y, z: t.z }; navRange = (o && o.arrivalRange) || 1; return true; },
  retarget(t) { navT = { x: t.x, y: t.y, z: t.z }; return true; },
  finished: () => !navT, failed: () => stuckHere() && !!navT, awaitingPath: () => false, remainingNodes: () => (navT ? 5 : 0), stop() { navT = null; },
  distances: (from, ts) => ts.map((t) => Math.hypot(t.x - from.x, t.z - from.z) * 1.3),
  findPathAsync: (from, to) => ({ status: () => "found", result: () => [{ x: to.x, y: to.y, z: to.z, type: "WALK" }], error: () => null, cancel() {} }),
  followPath(nodes) { const n = nodes[nodes.length - 1]; navT = { x: n.x, y: n.y, z: n.z }; navRange = 1; return true; },
};
let warp = null;
// KEEPLEG: the first keeper leg (started from the mines centre) has a planner that gives up on its first tick: retry = once, via = twice, walk = always
let legTarget = null, legFails = 0, warpFail = false, legStart = false;
const LEG_FAILS = { retry: 1, via: 2, walk: Infinity, stuck: Infinity, boxed: Infinity, enclosed: Infinity }[process.env.KEEPLEG] || 0;
// KEEPLEG=stuck (11-04 emerald keeper): warp planner and walk both fail while we're on the leg's start spot; a step
// forward off it and both work
// KEEPLEG=enclosed (11-04 lapis): the same, but anywhere within 3 of the start, so a step-off doesn't get out
const stuckHere = () => /^(stuck|boxed|enclosed)$/.test(process.env.KEEPLEG || "") && legStart && lobby && Math.hypot(P.x - lobby.center.x - 0.5, P.z - lobby.center.z - 0.5) < (process.env.KEEPLEG === "enclosed" ? 3 : 1);
global.etherwarp = {
  pathfindTo(x, y, z) {
    if (LEG_FAILS && !legTarget && logs.some((l) => /step toKeeper/.test(l))) legTarget = `${x},${y},${z}`;
    if (stuckHere()) { warpFail = true; return false; }
    if (legTarget === `${x},${y},${z}` && legFails < LEG_FAILS && (process.env.KEEPLEG !== "stuck" || stuckHere())) { if (!warpFail) legFails++; warpFail = true; return false; }
    if (!warp || warp.x !== x || warp.z !== z) warp = { x, y, z, n: 0 }; if (++warp.n < 10) return false; P.x = x + 0.5; P.y = y + 1; P.z = z + 0.5;
    // KEEPLEG=rim: the first keeper leg lands on a player-built rim 2 above his floor, 1 flat from him (11-04 emerald)
    if (process.env.KEEPLEG === "rim" && !pit && logs.some((l) => /step toKeeper/.test(l))) {
      const k = lobby.ents.reduce((a, e) => (Math.hypot(e.x - P.x, e.z - P.z) < Math.hypot(a.x - P.x, a.z - P.z) ? e : a));
      pit = { rim: true };
      P.x = k.x; P.y = k.y + 2; P.z = k.z + 1;
      logs.push(`FAKE warp landed on the rim at ${P.x} ${P.y} ${P.z}, ${k.name} at ${k.x} ${k.y} ${k.z}`);
    }
    if (/^pit/.test(process.env.KEEPLEG || "") && !pit && logs.some((l) => /step toKeeper/.test(l))) {
      const k = lobby.ents.reduce((a, e) => (Math.hypot(e.x - P.x, e.z - P.z) < Math.hypot(a.x - P.x, a.z - P.z) ? e : a));
      pit = { x: Math.floor(k.x) + 2, y: k.y - 2, z: Math.floor(k.z) + 1 };
      P.x = pit.x + 0.5; P.y = pit.y; P.z = pit.z + 0.5;
      logs.push(`FAKE warp landed in the pit at ${P.x} ${P.y} ${P.z}, ${k.name} at ${k.x} ${k.y} ${k.z}`);
    }
    return true; },
  etherwarpTo(x, y, z) { if (!warp || warp.x !== x || warp.z !== z) warp = { x, y, z, n: 0 }; if (++warp.n < 4) return false; P.x = x + 0.5; P.y = y + 1; P.z = z + 0.5; logs.push(`FAKE etherwarp landed on ${x} ${y} ${z}`); return true; },
  canReach: () => !!process.env.EWHUNT || /^stall/.test(process.env.NATIVE || ""),
  stop() { warp = null; warpFail = false; }, failed: () => false, pathfindFailed: () => warpFail, range: () => 57,
  findPathAsync: () => ({ status: () => "found", result: () => [{ type: "ETHERWARP" }], error: () => null, cancel() {} }),
};
// BLATANT=1: Nuc Run's Blatant Etherwarp on, polinex's blatantTo lands like pathfindTo
if (process.env.BLATANT) {
  globalThis.__nucBlatant = () => true;
  etherwarp.blatantTo = (x, y, z) => { return etherwarp.pathfindTo(x, y, z); };
}

require("./fake_travel")({ pos: () => ({ x: P.x, y: P.y, z: P.z }), setTarget: (t) => { navT = { x: t.x, y: t.y, z: t.z }; navRange = 1; }, now: () => now });
let aimedAt = null;
global.rotation = { generalRotateToVec(x, y, z) { aimedAt = { x, y, z }; }, generalRotateToYawPitch() {}, generalIsDone: () => true, generalStopRotation() {}, pathFindStopRotation() {}, lookTo: () => ({ yaw: 0, pitch: 0 }) };

// a claim box in reach from anywhere, each click answered in chat (late: the fourth one counts)
let jadeClicks = 0;
const fakeClaim = {
  findBox: () => ({ box: { from: "barriers", centre: { x: P.x, y: P.y + 2, z: P.z } }, why: "fake" }), shown: () => false, describeBox: () => "fake box", describeSpot: () => "fake spot", reachNow: () => ({}),
  planSpotsLater: () => ({ done: true, plan: { ms: 0, spots: [{ x: P.x, y: P.y, z: P.z, stand: { x: P.x, y: P.y, z: P.z }, pos: { x: P.x, y: P.y, z: P.z }, feet: { x: P.x, y: P.y, z: P.z }, support: { x: Math.floor(P.x), y: P.y - 1, z: Math.floor(P.z) } }] } }),
  createClaimClick: () => ({ reset() {}, stop() {}, tick() {
    jadeClicks++;
    const how = process.env.JADE;
    if (how === "obtained") emit("chatReceive", "You have already obtained this Crystal!");
    else if (how === "late" && jadeClicks >= 5) emit("chatReceive", "    \u2726 CRYSTAL FOUND (1/5)");
    else emit("chatReceive", "You haven't earned this Crystal! Come back when you have! >:-)");
    return { clicked: true, block: { x: 0, y: 0, z: 0 } };
  } }),
};

function load(file, cache = {}) {
  const key = file;
  if (cache[key]) return cache[key].exports;
  const code = fs.readFileSync(path.join(dir, file), "utf8");
  // the area's first module is its waypoint watcher, the one the governor keeps on
  const mod = { exports: {}, create: (cfg) => { const h = makeModule(cfg); if (!mainModule) mainModule = h; return h; } };
  cache[key] = mod;
  const req = (p) => load(p.replace("./", "").replace(/\.js$/, "") + ".js", cache);
  new Function("module", "exports", "require", code)(mod, mod.exports, req);
  if (file === "crystal.js" && process.env.JADE) Object.assign(mod.exports, fakeClaim);
  return mod.exports;
}

function tick(n) {
  for (let i = 0; i < n; i++) {
    now += 50;
    nativeTick();
    P.px = P.x; P.pz = P.z;
    if (navT && !(hunt && hunt.stuck) && !stuckHere()) {
      const d = Math.hypot(navT.x - P.x, navT.z - P.z);
      if (d <= navRange) { if (pitClimb()) P.y = navT.y; navT = null; }
      else { const s = Math.min(0.28, d); P.x += (navT.x - P.x) / d * s; P.z += (navT.z - P.z) / d * s; }
    }
    // no stepping up in the fake: the gold block in front holds you 0.3 off its face
    if (walled() && hunt && Math.abs(P.x - hunt.b.x - 0.5) < 0.8) P.z = Math.max(P.z, hunt.b.z + 2.3);
    if (hunt && i % 10 === 0) {
      const b = hunt.b;
      const d = Math.round(Math.hypot(P.x - b.x, P.y - (b.y + 1), P.z - b.z) * 10) / 10;
      const bad = process.env.HUNT === "noise" && logs.filter((l) => /HUNT reading/.test(l)).length === 1;
      emit("actionBar", `TREASURE: ${bad ? (d + 9.3).toFixed(1) : d}m`);
      if (d < 1.6 && !hunt.found && !overChest()) { hunt.found = true; emit("chatReceive", "You found Scavenged Diamond Axe with your Metal Detector!"); }
    }
    emit("tick");
  }
}

// keeps the run going in its hunt from a spot ~12 out, like the 10-20 04:21 log
function huntReplay(runMod) {
  const c = lobby.center;
  hunt = { b: { x: c.x - 12, y: c.y - 21, z: c.z - 44 } };
  navT = null;
  P.x = hunt.b.x - 7 + 0.15; P.y = c.y - 21; P.z = hunt.b.z + 10 + 0.05;
  if (process.env.HUNT === "noise") { P.x = c.x + 0.5; P.z = c.z + 0.5; }
  if (overChest()) { P.x = hunt.b.x + 0.5; P.z = hunt.b.z + (walled() ? 2.3 : 0.55); }
  logs.length = 0;
  for (let i = 0; i < 20 * 60 && runMod.on && !hunt.found; i++) {
    if (hunt.stuck && logs.some((l) => /nav idle/.test(l))) { hunt.stuck = false; navT = null; }
    tick(1);
  }
  console.log(logs.filter((l) => /HUNT|WARN|stopped|LOADOUT/.test(l)).map((l) => l.slice(0, 200)).join("\n"));
  console.log(`-> hunt ${hunt.found ? "found the treasure" : "did NOT find the treasure"}, ${logs.filter((l) => /HUNT reposition/.test(l)).length} reposition(s)`);
}

function runLobby(label, sx, sz) {
  logs.length = 0;
  makeModule.reset;
  P.x = 0; P.z = 0; P.y = FLOOR; navT = null; warp = null;
  makeLobby(sx, sz);
  emit("worldLoad");
  tick(60);
  const runMod = modules.find((m) => /Run$/.test(m.cfg.name) && m !== mainModule);
  runMod.toggle(true);
  if (process.env.JADE) {
    // far from the mines until the hand-ins are in, then in the middle of them
    tick(40);
    for (const [k, t] of [["Lapis", "Lapis Sword"], ["Gold", "Golden Hammer"], ["Diamond", "Diamond Axe"], ["Emerald", "Emerald Hammer"]]) {
      emit("chatReceive", `[NPC] Keeper of ${k}: Excellent! You have returned the Scavenged ${t} to its rightful place!`);
      tick(1);
    }
    tick(2);
    runMod.toggle(false);
    tick(20);
    if (process.env.JADE === "placed") emit("chatReceive", "\u2726 You placed the Jade Crystal!");
    if (process.env.JADE === "found") { emit("chatReceive", "    \u2726 CRYSTAL FOUND (1/5)"); emit("chatReceive", "          Jade Crystal"); }
    tick(20);
    navT = null; P.x = lobby.center.x + 0.5; P.y = lobby.center.y; P.z = lobby.center.z + 0.5;
    logs.length = 0;
    runMod.toggle(true);
    for (let i = 0; i < 20 * 30 && runMod.on && !logs.some((l) => /RUN step (hunt|detector|toKeeper)\b/.test(l)); i++) tick(1);
    console.log(logs.filter((l) => /CHAT>|SETUP|step |CLAIM|stopped/.test(l)).map((l) => l.slice(0, 200)).join("\n"));
    console.log(`-> ${jadeClicks} claim click(s)`);
    process.exit(0);
  }
  let lastStep = "";
  for (let i = 0; i < 20 * 120 && runMod.on; i++) {
    tick(1);
    if (process.env.KEEPLEG && !legStart && logs.some((l) => /step toKeeper/.test(l))) { legStart = true; navT = null; P.x = lobby.center.x + 0.5; P.y = lobby.center.y; P.z = lobby.center.z + 0.5; }
    const st = logs.filter((l) => /step |LOCATE|ANCHOR|placed|logged|found/.test(l)).pop();
    // the give step can be logged mid-tick with other lines after it, so a keeper leg looks through them all
    const gave = process.env.KEEPLEG && logs.find((l) => /step give/.test(l));
    if (gave) { lastStep = gave; if (process.env.KEEPCLICK) tick(200); break; }
    if (st && !process.env.KEEPLEG && /step (toGuardian|giveKey|give|approach|warpGreen|hunt|toKeeper)\b/.test(st)) { lastStep = st; break; }
  }
  if (process.env.KEEPLEG) {
    console.log(logs.filter((l) => /WARP|WARN|KEEPER|FAKE|step |stopped/.test(l) || (process.env.KEEPCLICK && /GIVE/.test(l))).map((l) => l.slice(0, 220)).join("\n"));
    console.log(`-> ${lastStep ? "reached " + lastStep.replace(/.*step /, "step ") : "did NOT reach a give"}, leg planner fails ${legFails}, feet y ${P.y} (keeper floor ${lobby.center.y})`);
    process.exit(0);
  }
  if (process.env.HUNT && /step hunt/.test(lastStep)) { if (process.env.SHOWSTEPS) console.log(logs.filter((l) => /step |TRAVEL|ROUTE|LOCATE/.test(l)).slice(0, 60).join("\n")); huntReplay(runMod); process.exit(0); }
  console.log(`===== ${which} ${label}: structure at (${sx}, ${FLOOR + 10}, ${sz}), player at ${P.x.toFixed(1)},${P.z.toFixed(1)}`);
  console.log(logs.filter((l) => /CHAT>|LOCATE|ANCHOR|step |SETUP|stopped|STORAGE|FAKE|NATIVE (waiting|sidebar)|wouldn't start/.test(l)).slice(0, 30).map((l) => l.slice(0, 220)).join("\n"));
  console.log(`-> ${lastStep ? "reached " + lastStep.replace(/.*step /, "step ") : "DID NOT reach the run's next step"}; saved store keys: ${Object.keys(store).filter((k) => /ffset/.test(k)).map((k) => `${k}=${store[k]}`).join(" ")}`);
  if (process.env.DETECTOR_MOVE && which === "divan") console.log(`-> detector hotbar=${inv.findIndex((it, i) => i < 9 && it && it.id === "DWARVEN_METAL_DETECTOR")}, source=${inv[12]?.id || "empty"}, etherwarp=${inv[0]?.id || "empty"}, rod=${inv[2]?.id || "empty"}`);
  runMod.toggle(false);
  tick(5);
  if (which === 'divan') { navT = null; P.x = lobby.center.x; P.z = lobby.center.z; tick(200); console.log(logs.filter((l) => /ANCHOR|mines found/.test(l)).join('\n')); }
}

makeLobby(400, 300);
load("main.js");
mainModule.toggle(true);
runLobby("lobby 1 (nothing saved)", 400, 300);
if (process.env.STALE) {
  // warp to another lobby while the scripts aren't listening (no worldLoad), then reload them
  P.x = 0; P.z = 0; navT = null;
  makeLobby(-350, 420);
  for (const k of Object.keys(handlers)) delete handlers[k];
  modules.length = 0; mainModule = null; logs.length = 0;
  load("main.js");
  mainModule.toggle(true);
  tick(1);
  const runMod = modules.find((m) => /Run$/.test(m.cfg.name) && m !== mainModule);
  runMod.toggle(true);   // started right away, before the per-second check
  tick(3);
  console.log(`===== ${which} reload after an unseen lobby change: structure now at (-350, 70, 420)`);
  console.log(logs.filter((l) => /restored|ANCHOR|another lobby|placed from|SETUP|mines detected|mines found/.test(l)).map((l) => l.slice(0, 230)).join("\n"));
  runMod.toggle(false);
} else {
  if (process.env.RESTART) macroStartedAt++;
  runLobby("lobby 2 (offset saved, structure elsewhere)", -350, 420);
}
