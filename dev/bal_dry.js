// bal dry run: standing on the ledge, a yog (1024 max hp) sits near bal's spawn; bal grows on his spawn block,
// takes arrows, then shrinks (dies). usage: node bal_dry.js <bal_starter dir>
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
let now = 1e6; Date.now = () => now;
Math.random = () => 0.5;
const logs = [], handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
const emit = (e, ...a) => (handlers[e] || []).forEach((h) => h(...a));
// VEILSIGN=chat: an earlier run already saw the veil announce itself in chat (so a silent use is a failed one)
const store = process.env.VEILSIGN ? { veilSign: process.env.VEILSIGN } : {};
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")), get: (k) => store[k] ?? null, set: (k, v) => { store[k] = v; }, remove: (k) => { delete store[k]; } };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.skyblock = { location: () => "CRYSTAL_HOLLOWS", chStructures: () => [{ name: "Bal", x: 699, y: 51, z: 469, bounds: null }] };
// shared travel reads the sidebar area and the structure scanner (to keep out of the goblin queen's den)
global.skyblock = Object.assign({ location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => [], scoreboard: () => [], tablist: () => [] }, global.skyblock || {});
global.ButtonSetting = (n, d, fn) => ({ n, fn });
const SETTING_VALUES = { "Weapon Slot": 1, "Wither Cloak": !process.env.NOCLOAKOPT, "Loadout Swap": !!process.env.LOADOUT, "Fight Loadout": 3, "Return Loadout": 1 };
global.SliderSetting = (n, d, a, b, v) => ({ n, value: n in SETTING_VALUES ? SETTING_VALUES[n] : v, dependsOn() { return this; } });
global.BooleanSetting = (n, d, v) => ({ n, value: n in SETTING_VALUES ? SETTING_VALUES[n] : v });
// cage anchor (700, 51, 466): the topaz crystal's 11x13x11 barrier box, x 695..705 y 51..63 z 461..471
const barrier = (x, y, z) => x >= 695 && x <= 705 && z >= 461 && z <= 471 && y >= 51 && y <= 63;
// LAVA=1: knocked off the ledge into lava 5 shots into the fight, back on the ledge the next tick
let fellAt = 0;
global.world = { blockAt: (x, y, z) => (fellAt && P.y < 60 && y === Math.floor(P.y) ? "minecraft:lava" : barrier(x, y, z) ? "minecraft:barrier" : y < 51 ? "minecraft:stone" : "minecraft:air"), blockState: () => ({}), isSolid: (p) => p.y < 51 || barrier(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)), eyePos: () => ({ x: P.x, y: P.y + 1.62, z: P.z }) };
const P = process.env.SLIP ? { x: 700.6, y: 64, z: 472.24 } : { x: 700.5, y: 64, z: 471.5 };
let yaw = 0, pitch = 0, held = 0;
global.player = { pos: () => ({ ...P }), x: () => P.x, y: () => P.y, z: () => P.z, onGround: () => true, setKeysTo: (x, y, z) => { P.x += (x - P.x) * 0.5; P.z += (z - P.z) * 0.5; }, health: () => process.env.ABORTLOADOUT && logs.some((l) => /equipping loadout 3/.test(l)) ? 5 : 40, resetWASD() {}, setKey: (k, v) => { if (k === "use") useDown = v; }, etherwarpSlot: () => 1, isGuiOpen: () => menuOpen, isKeyDown: (k) => k === "use" && useDown,
  heldItemSlot: () => held, setHeldItemSlot: (s) => { held = s; return true; }, itemInfo: (s) => (s === 0 ? { name: "Terminator", id: "TERMINATOR", lore: ["SHORTBOW"] } : s === 3 && process.env.CLOAK ? { name: "Wither Cloak Sword", id: "WITHER_CLOAK", lore: [] } : null),
  // CLOAK=1: a wither cloak in slot 4; a right click with it in hand toggles the creeper veil, which runs out after
  // 10s. CLOAK=lag: the first click does nothing; CLOAK=cd: the first is refused with a 3s cooldown line;
  // CLOAK=drop: the veil runs out of mana 10 shots in; CLOAK=creepers: no chat, its charged creepers show up around
  // you; CLOAK=silent: no sign of it at all. player.useItem on the cloak never worked in game
  useItem: (slot) => { if (slot === 3) logs.push("VIOLATION player.useItem on the cloak (never switched it on in game)"); },
  yaw: () => yaw, pitch: () => pitch, rightClick: () => {
    if (held !== 3 || !process.env.CLOAK) { logs.push("VIOLATION single right click"); return true; }
    if (useDown) logs.push("VIOLATION right click held during a cloak use");
    if (bal.killed && !veil) logs.push("VIOLATION cloak switched on after Bal died");
    uses.push(3);
    if (process.env.CLOAK === "lag" && uses.length === 1) return true;
    if (process.env.CLOAK === "cd" && uses.length === 1) { setTimeout0(() => emit("chatReceive", "§cThis ability is on cooldown for 3s.")); return true; }
    if (veil && now - veilOnAt < 10000) logs.push("VIOLATION cloak clicked while the veil was still on (switches it off)");
    veil = true; veilOnAt = now;
    if (process.env.CLOAK !== "creepers" && process.env.CLOAK !== "silent") setTimeout0(() => emit("chatReceive", "Creeper Veil Activated!"));
    return true;
  }, leftClick: () => { if (useDown) logs.push("VIOLATION right click held during the claim"); logs.push("LEFTCLICK"); if (++leftClicks === 1 && process.env.NOTEARNED) setTimeout0(() => emit("chatReceive", "You haven't earned this Crystal! Come back when you have! >:-)")); else if (leftClicks > IGNORED_CLICKS) setTimeout0(() => emit("chatReceive", "✦ CRYSTAL FOUND (3/5)")); return true; }, mouseOverBlock: () => (aimedAt && aimedAt.y > 60 ? aimedAt : null) };
// the crosshair is on whatever block the last rotation aimed at (the claim block on the roof)
let aimedAt = null;
const later = []; const setTimeout0 = (f) => later.push(f);
// a held shortbow fires every tick the use key is down
let shots = 0, useDown = false, heldTicks = 0;
const uses = [];
let veil = false, veilDropped = false, shotsBare = 0, veilOnAt = 0;
// LAG=n: the server ignores the first n claim clicks (skyblock lag); NOTEARNED=1: the first claim click is answered
// "You haven't earned this Crystal!" (someone else did the damage)
const IGNORED_CLICKS = Number(process.env.LAG || 0);
let leftClicks = 0;
const yog = { id: 179792, type: "minecraft:magma_cube", x: 723.84, y: 55, z: 454.63, health: 1024, maxHealth: 1024, name: "" };
const bal = { id: 175855, type: "minecraft:magma_cube", x: 702, y: 51, z: 482, health: 0.1, maxHealth: 0.1, name: "" };
const tag = { id: 175856, type: "minecraft:armor_stand", x: 702, y: 66, z: 482, customName: "§c[Lv200] Bal", name: "Bal" };
// NOBAL=1: nothing of bal ever loads (dead in another lobby); TOPAZ=done: the tab list says the topaz is found
if (process.env.TOPAZ === "done") global.skyblock.tablist = () => ["Crystals:", " Topaz: ✔ Found"];
const creepers = () => (veil && process.env.CLOAK === "creepers" ? [0, 1, 2, 3, 4, 5].map((i) => ({ id: 900 + i, type: "minecraft:creeper", x: P.x + 1, y: P.y, z: P.z, health: 20, maxHealth: 20, name: "" })) : []);
// HITS=blocked (11-04 probe): damage events land on his cube for the first 1s of firing, then none, and he's out of
// sight (entity.canSee false): the run aims at a visible point, then moves along the ledge. HITS=always: they keep coming
global.packet = Object.assign(global.packet || {}, { CLIENTBOUND_DAMAGE_EVENT: "CLIENTBOUND_DAMAGE_EVENT" });
let firstFireAt = 0;
// blocked: out of sight only from the first stand; the stand moved to sees him (and the hits land again)
let stubMoves = 0;
global.entity = { canSee: () => !(process.env.HITS === "blocked" && stubMoves < 1), visiblePointOn: (i) => { const e = [yog, bal, tag].find((x) => x.id === i); return e ? { x: e.x, y: e.y + 1, z: e.z } : null; }, near: () => (process.env.NOBAL ? [] : process.env.ONLYYOG ? [yog] : process.env.NOTAG ? [yog, bal] : [yog, bal, tag]).concat(creepers()).map((e) => ({ ...e, player: false })), byId: (i) => [yog, bal, tag].find((e) => e.id === i) || null };
global.rotation = { generalRotateToVec(x, y, z) { aimedAt = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }; const dx = x - P.x, dy = y - (P.y + 1.62), dz = z - P.z; yaw = ((Math.atan2(-dx, dz) * 180 / Math.PI) + 360) % 360; pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI; }, generalIsRotating: () => false, generalIsDone: () => true, generalStopRotation() {}, pathFindStopRotation() {} };
global.nav = { stop() {} };
// PIT: the climb's cast lands on the rim block it aims at (PIT=blind: nothing in sight)
let warpTo = null;
global.etherwarp = { stop() { warpTo = null; }, failed: () => false, aimPoint: (x, y, z) => (process.env.PIT === "blind" ? null : { x: x + 0.5, y: y + 1, z: z + 0.5 }),
  etherwarpTo: (x, y, z) => { if (!warpTo) warpTo = { x, y, z, at: now }; if (now - warpTo.at < 200) return false; Object.assign(P, { x: x + 0.5, y: y + 1, z: z + 0.5 }); logs.push(`WARPED onto ${x} ${y} ${z}`); return true; } };
// LOADOUT=1: Loadout Swap on (fight 3, return 1); LOADOUT=silent: native swap fails
let menuOpen = false;
const loadouts = [];
let loadoutStops = 0;
global.helper = { loadout(n) {
  loadouts.push(n);
  logs.push(`FAKE helper.loadout ${n}`);
  const doneAt = now + (process.env.LOADOUT === "lag" ? 1200 : 500);
  let stopped = false;
  return { running: () => !stopped && now < doneAt, successful: () => !stopped && process.env.LOADOUT !== "silent",
    error: () => stopped ? "Loadout stopped" : process.env.LOADOUT === "silent" ? "loadout never confirmed" : null,
    stop() { stopped = true; loadoutStops++; } };
} };
global.inventory = { isOpen: () => menuOpen, name: () => "Loadouts", close() { menuOpen = false; } };
let mods = [];
function load(f, cache) { if (cache[f]) return cache[f].exports; const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {}, create: (cfg) => { const mod = { cfg, on: false, enabled() { return this.on; }, toggle(v) { if (v === this.on) return; this.on = v; (v ? cfg.onEnable : cfg.onDisable)?.(); }, setting: (n) => (n === "Weapon Slot" ? 1 : n === "Wither Cloak" ? process.env.NOCLOAKOPT ? false : true : n === "Loadout Swap" ? !!process.env.LOADOUT : n === "Fight Loadout" ? 3 : n === "Return Loadout" ? 1 : 250) }; mods.push(mod); return mod; }, export() {} }; cache[f] = m; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "").replace(/\.js$/, "") + ".js", cache)); return m.exports; }
const cache = {};
if (process.env.PIT) cache["travel.js"] = { exports: (opts) => ({ begin() {}, tick: () => (P.y < 60 ? "the etherwarp planner couldn't get there" : (Object.assign(P, opts.walk), "arrived")), stop() {} }) };
// ROAM set: travel lands straight on the stand spot it was given (only the roof shuffle is under test)
if (process.env.ROAM || process.env.HITS) cache["travel.js"] = { exports: (opts) => ({ begin() { stubMoves++; Object.assign(P, opts.walk); logs.push(`TRAVEL stub landed on ${opts.walk.x} ${opts.walk.y} ${opts.walk.z}`); }, tick: () => (opts.arrived() ? "arrived" : "moving"), stop() {} }) };
load("main.js", cache);
cache["runstat.js"].exports.listen((ev) => { if (ev.type === "signal") logs.push(`SIGNAL ${ev.bal} size ${ev.size ?? "-"} ${["fullAt", "killAt", "killBy"].filter((k) => ev[k]).map((k) => `${k} ${((ev[k] - now) / 1000).toFixed(1)}s`).join(" ")}`); });
for (let i = 0; i < 25; i++) { now += 50; emit("tick"); }
const starter = mods.find((m) => m.cfg.name === "Bal Starter");
starter.toggle(true);
for (let i = 0; i < 20 * (process.env.NOBAL ? 200 : process.env.ONLYYOG ? 8 : 60) && starter.on; i++) {
  now += 50;
  const t = (now - 1e6) / 1000;
  // GROW=1: he respawns on his spawn block one size a second (1 -> 625 over 25s) and only roams once grown;
  // GROW=26: grows to his usual full 676; SHRINK=1: someone else kills him as we arrive (676 down one size a second)
  if (process.env.GROW) { if (t > 4 && shots === 0) { const size = Math.min(process.env.GROW === "1" ? 25 : +process.env.GROW, Math.floor(t - 4) + 1); bal.health = bal.maxHealth = size * size; } }
  // ARRIVE=one: he's at size 1 when we get there and grows from it; ARRIVE=full: already full and sitting on his spawn
  else if (process.env.ARRIVE === "one") { const size = Math.min(26, Math.max(1, Math.floor(t - 1))); if (shots === 0) bal.health = bal.maxHealth = size * size; }
  else if (process.env.ARRIVE === "full") { if (shots === 0) bal.health = bal.maxHealth = 676; }
  // HIT=1: alive and up, someone's hit knocks him down a size (529 -> 484 0.25s apart) on the way in (2026-10-21)
  else if (process.env.HIT) { if (shots === 0) bal.health = bal.maxHealth = t < 2.75 ? 529 : 484; }
  // SNAP=arrive: others are fighting him as we get there (roaming, knocked down to size 24, so not ours to start on),
  // then their kill: his death teleport onto the spawn block (702 51 482) and a shrink there one size a second
  else if (process.env.SNAP === "arrive") {
    if (t < 3) Object.assign(bal, { x: 712, z: 482, health: 576, maxHealth: 576 });
    else { const size = Math.max(1, 24 - Math.floor(t - 3)); Object.assign(bal, { x: 702, z: 482, health: size <= 1 ? 0.1 : size * size }); }
  }
  // FLAT=roam: his cube reads a flat 200/200 (2026-11-02) and he roams off his spawn at 5s; FLAT=taunt: stays on his
  // spawn but taunts in chat at 5s; FLAT=idle: sits on his spawn at 200, never taunts (dormant, never fight)
  else if (process.env.FLAT) {
    if (shots === 0 && process.env.FLAT !== "swap") Object.assign(bal, { health: 200, maxHealth: 200 });
    if (process.env.FLAT === "roam" && t > 5 && !bal.killed) bal.x = 708;
    if (process.env.FLAT === "taunt" && t > 5 && !bal.taunted) { bal.taunted = true; emit("chatReceive", "[BOSS] Bal: Grrrr! You won't be able to hit my Fire Bats!"); }
    // FLAT=roamed (11-06 00:34): already roaming 26 out when we get there, his tag out of range (with NOTAG=1)
    if (process.env.FLAT === "roamed" && !bal.killed) bal.x = 728;
    if ((process.env.FLAT === "roam" || process.env.FLAT === "roamed") && bal.killed && !bal.home) { bal.home = true; bal.x = 702; }
    // FLAT=swap (11-04 01:30, his 676 was seen while we travelled): roaming 10 out too small to start on, then the lock lands on a new cube id on his spawn at a flat
    // 200 (no death), and he taunts: still up, so fight
    if (process.env.FLAT === "swap") {
      if (t < 2.5) { Object.assign(bal, { x: 712, health: 16, maxHealth: 16 }); tag.x = 712; }
      else if (!bal.swapped) { bal.swapped = true; Object.assign(bal, { id: 175999, x: 702, health: 200, maxHealth: 200 }); tag.x = 702; }
      if (t > 4 && !bal.taunted) { bal.taunted = true; emit("chatReceive", "[BOSS] Bal: Bah! Come forth my minions! Fly above, take them out!"); }
    }
  }
  else if (process.env.SHRINK) { const size = Math.max(1, 26 - Math.floor(t)); bal.health = size <= 1 ? 0.1 : size * size; }
  else {
    if (t > 4 && bal.health < 625 && shots === 0) { bal.health = 625; bal.maxHealth = 625; }
    if (t > 6 && !bal.killed) { bal.x = 705; }
    // SNAP=fight: he roams 10 out while we fight, so our kill's teleport onto the spawn block is a real jump
    if (process.env.SNAP === "fight" && t > 4 && !bal.killed) bal.x = 712;
    // ROAM=1: once fighting he wanders off the cage's -x side; ROAM=diag: out by the -x/+z corner, past -x by only 1
    if (process.env.ROAM && t > 7 && !bal.killed) Object.assign(bal, process.env.ROAM === "diag" ? { x: 690, z: 475 } : { x: 680, z: 470 });
  }
  if (veil && now - veilOnAt >= 10000) veil = false;
  if (process.env.PIT && logs.some((l) => /STEP wait/.test(l)) && !fellAt) { fellAt = now; Object.assign(P, { x: 700.5, y: 49, z: 473.5 }); }
  if (process.env.LAVA && shots >= 5 && !fellAt) { fellAt = now; P.y = 52; }
  if (process.env.LAVA && fellAt && P.y < 60 && now - fellAt >= 50) P.y = 64;
  if (process.env.CLOAK === "drop" && veil && shots === 10 && !veilDropped) { veilDropped = true; veil = false; emit("chatReceive", "Creeper Veil De-activated!"); }
  // KILLSHOTS (default 20) shots kill him: his hp drops a whole size step
  if (useDown && !veil && process.env.CLOAK && !process.env.NOCLOAKOPT) shotsBare++;
  const shrink = () => { const size = Math.round(Math.sqrt(bal.health)); bal.health = (size - 1) * (size - 1); };
  if (shots >= Number(process.env.KILLSHOTS || 20) && !bal.killed) {
    bal.killed = true;
    // SNAP=fight: our kill teleports him back onto his spawn block before the shrink
    if (process.env.SNAP === "fight") Object.assign(bal, { x: 702, z: 482 });
    if (process.env.FLAT === "taunt") emit("chatReceive", "The boss looks weak and tired and retreats into the lava..."); else if (process.env.FLAT) {} else if (process.env.KILLLINE) { emit("chatReceive", "The boss looks weak and tired and retreats into the lava..."); bal.shrinkAt = now + 3000; } else shrink();
  }
  if (bal.shrinkAt && now >= bal.shrinkAt) { bal.shrinkAt = 0; shrink(); }
  if (process.env.HITS && useDown && !bal.killed) {
    if (!firstFireAt) firstFireAt = now;
    if (process.env.HITS === "always" || now - firstFireAt < 1000 || stubMoves >= 1) emit("packetReceive", { name: "CLIENTBOUND_DAMAGE_EVENT", data: () => ({ id: bal.id, sourceType: "arrow" }) });
  }
  later.splice(0).forEach((f) => f());
  emit("tick");
  if (useDown) { shots++; heldTicks++; }
}
console.log(`running=${starter.on} uses=${uses.join(",")} veil=${veil} loadouts=${loadouts.join(",")} menuOpen=${menuOpen} heldTicks=${heldTicks} useDown=${useDown} shotsBare=${shotsBare}`);
console.log(`loadoutStops=${loadoutStops}`);
console.log(logs.filter((l) => /BOSS|STEP|SUMMARY|RETRY|CLAIM|CLOAK|LOADOUT|SHOOT|VIOLATION|stopped|claimed|WAIT past|SIGNAL|PHASE|back to the ledge|SHIFT|SETUP|TRAVEL stub|FIGHT (no|still|hits)|PROBE|CLIMB|WARPED|settl/.test(l)).map((l) => l.replace(/^\[BAL\] /, "").slice(0, 170)).join("\n"));
