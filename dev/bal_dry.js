// bal dry run: standing on the ledge, a yog (1024 max hp) sits near bal's spawn; bal grows on his spawn block,
// takes arrows, then shrinks (dies). usage: node bal_dry.js <bal_starter dir>
const fakePolinex = require("./fake_polinex");
const fs = require("fs"), path = require("path");
const dir = path.resolve(process.argv[2]);
let now = 1e6; Date.now = () => now;
// RANDOM=1: a seeded random, so offsets really vary
let seed = 7;
Math.random = () => (process.env.RANDOM ? (seed = (seed * 16807) % 2147483647) / 2147483647 : 0.5);
const logs = [], handlers = {};
global.on = (e, h) => (handlers[e] = handlers[e] || []).push(h);
const emit = (e, ...a) => (handlers[e] || []).forEach((h) => h(...a));
// VEILSIGN=chat: an earlier run already saw the veil announce itself in chat (so a silent use is a failed one)
const store = process.env.VEILSIGN ? { veilSign: process.env.VEILSIGN } : {};
if (process.env.INSTANTROT === "left") store.balInstantRotations = "1";
// the switch only runs in blatant mode (the governor sets this; "noblatant" leaves it off)
if (process.env.INSTANTROT && process.env.INSTANTROT !== "noblatant") globalThis.__nucBlatant = () => true;
// polinex's Instant Rotations toggle module (module.get finds toggle modules only); "left" = a run left it off
const instantRotMod = { on: process.env.INSTANTROT !== "left", name: () => "Instant Rotations", isEnabled() { return this.on; }, setEnabled(v) { this.on = !!v; logs.push(`INSTANTROT now ${v ? "on" : "off"}`); }, toggle() { this.setEnabled(!this.on); }, settings: () => [], getSetting: () => null };
global.script = { log: (m) => logs.push(m), chat: (m) => logs.push("CHAT> " + m.replace(/§./g, "")), get: (k) => store[k] ?? null, set: (k, v) => { store[k] = v; }, remove: (k) => { delete store[k]; } };
global.util = { stripColor: (s) => String(s).replace(/§./g, "") };
global.skyblock = { location: () => "CRYSTAL_HOLLOWS", chStructures: () => [{ name: "Bal", x: 699, y: 51, z: 469, bounds: null }] };
// shared travel reads the sidebar area and the structure scanner (to keep out of the goblin queen's den)
global.skyblock = Object.assign({ location: () => "CRYSTAL_HOLLOWS", area: () => "", chStructures: () => [], scoreboard: () => [], tablist: () => [] }, global.skyblock || {});
global.ButtonSetting = (n, d, fn) => ({ n, fn });
const SETTING_VALUES = { "Kill Yogs While Waiting": !!process.env.YOGS, "Weapon Slot": 1, "Wither Cloak": !process.env.NOCLOAKOPT, "Loadout Swap": !!process.env.LOADOUT, "Fight Loadout": 3, "Return Loadout": 1 };
global.SliderSetting = (n, d, a, b, v) => ({ n, value: n in SETTING_VALUES ? SETTING_VALUES[n] : v, dependsOn() { return this; } });
global.BooleanSetting = (n, d, v) => ({ n, value: n in SETTING_VALUES ? SETTING_VALUES[n] : v });
// cage anchor (700, 51, 466): the topaz crystal's 11x13x11 barrier box, x 695..705 y 51..63 z 461..471
const barrier = (x, y, z) => x >= 695 && x <= 705 && z >= 461 && z <= 471 && y >= 51 && y <= 63;
// LAVA=1: knocked off the ledge into lava 5 shots into the fight, back on the ledge the next tick
let fellAt = 0;
global.world = { blockAt: (x, y, z) => (fellAt && P.y < 60 && y === Math.floor(P.y) ? "minecraft:lava" : barrier(x, y, z) ? "minecraft:barrier" : y < 51 ? "minecraft:stone" : "minecraft:air"), blockState: () => ({}), isSolid: (p) => p.y < 51 || barrier(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)), eyePos: () => ({ x: P.x, y: P.y + 1.62, z: P.z }) };
// HOLE=1 (or late): an open shaft beside his spawn down to a floor at 39, below Khazad-dûm (the sidebar reads it under y 46);
// HOLE=khazad: the same shaft, but the sidebar says Khazad-dûm everywhere
// KHAZADSIDE=1: the shaft is 3 wide, and everywhere in it but its own column is Khazad-dûm on the sidebar
// BOB=jump: the line is a block over the shaft's floor, a jump crosses it; BOB=it: only a teleport up does. he only
// comes up after being over it twice and back down; BOB=stray: the teleport's fall lands 3 off
const LINE = process.env.BOB === "jump" ? 41 : 46;
let vy = 0, jumpKey = false, air = false, over = false, crossings = 0, ups = 0;
function bobPhysics() {
  if (!process.env.BOB) return;
  // the travel stub put us on the ledge mid-jump: standing, not still falling
  if (air && P.y >= 64) { air = false; over = false; }
  if (jumpKey && !air && P.y <= 40) { vy = 0.42; air = true; }
  if (air) {
    P.y += vy; vy = (vy - 0.08) * 0.98;
    if (P.y <= 40) { P.y = 40; air = false; if (process.env.BOB === "stray" && ups) { P.x += 3; ups = 0; } if (over) { over = false; crossings++; hp -= process.env.BOB === "it" ? 1 : 0; } }
    if (air && P.y >= LINE) over = true;
  }
}
const shaft = (x, y, z) => !!process.env.HOLE && (process.env.KHAZADSIDE ? Math.abs(x - 702) <= 1 && Math.abs(z - 484) <= 1 : x === 702 && z === 484) && y >= 40 && y <= 50;
if (process.env.HOLE) {
  const { blockAt, isSolid } = global.world;
  Object.assign(global.world, { blockAt: (x, y, z) => (shaft(x, y, z) ? "minecraft:air" : blockAt(x, y, z)), isSolid: (p) => !shaft(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)) && isSolid(p) });
  global.skyblock.scoreboard = () => [process.env.HOLE === "khazad" || P.y >= LINE || (process.env.KHAZADSIDE && (Math.floor(P.x) !== 701 || Math.floor(P.z) !== 483)) ? " ⏣ Khazad-dûm" : " ⏣ Magma Fields"];
}
const P = process.env.COMEIN ? { x: 700.5, y: 64, z: 451.5 } : process.env.INSTANTROT === "far" ? { x: 680.5, y: 64, z: 471.5 } : process.env.SLIP ? { x: 700.6, y: 64, z: 472.24 } : { x: 700.5, y: 64, z: 471.5 };
let yaw = 0, pitch = 0, held = 0;
// MOB=1 (with HOLE): out of Khazad-dûm a zombie turns up 4 off and hits for 4 a second until 15 ticks of shots kill it
// (11-17: stood still outside while a mob took us to 9.8); MOB=behind: it's out of sight
// SLIDE=1: the walk in leaves us moving 0.22 a tick when we settle
let slide = 0, slid = false;
let hp = 40, mob = null, mobShots = 0;
global.player = { pos: () => ({ ...P }), x: () => P.x, y: () => P.y, z: () => P.z, onGround: () => !air, motionX: () => slide, motionZ: () => 0, setKeysTo: (x, y, z) => { P.x += (x - P.x) * 0.5; P.z += (z - P.z) * 0.5; if (process.env.SIDESLIDE && !slid && logs.some((l) => /SHIFT Bal/.test(l)) && Math.hypot(x - P.x, z - P.z) < 0.25) { slid = true; slide = 0.3; logs.push("SIDESLIDE began"); } }, health: () => process.env.ABORTLOADOUT && logs.some((l) => /equipping loadout 3/.test(l)) ? 5 : hp, resetWASD() {}, setKey: (k, v) => { if (k === "use") useDown = v; if (k === "sneak" && !v && slide > 0.05) logs.push(`SLIDE sneak let go at ${slide.toFixed(2)} a tick`); if (k === "jump") jumpKey = v; }, etherwarpSlot: () => 1, isGuiOpen: () => menuOpen, isKeyDown: (k) => k === "use" && useDown,
  heldItemSlot: () => held, setHeldItemSlot: (s) => { held = s; return true; }, itemInfo: (s) => (s === 0 ? { name: "Terminator", id: "TERMINATOR", lore: ["SHORTBOW"] } : s === 3 && process.env.CLOAK ? { name: "Wither Cloak Sword", id: "WITHER_CLOAK", lore: [] } : null),
  // CLOAK=1: a wither cloak in slot 4; a right click with it in hand toggles the creeper veil, which runs out after
  // 10s. CLOAK=lag: the first click does nothing; CLOAK=cd: the first is refused with a 3s cooldown line;
  // CLOAK=drop: the veil runs out of mana 10 shots in; CLOAK=creepers: no chat, its charged creepers show up around
  // you; CLOAK=silent: no sign of it at all. player.useItem on the cloak never worked in game
  useItem: (slot) => { if (slot === 3) logs.push("VIOLATION player.useItem on the cloak (never switched it on in game)"); },
  yaw: () => yaw, pitch: () => pitch, rightClick: () => {
    if (held === 1 && pitch < -85 && process.env.HOLE) { if (process.env.BOB && !air) { P.y += 12; vy = 0; air = true; ups++; logs.push(`UP teleport to ${P.y}`); } return true; }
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
  }, leftClick: () => { if (useDown) logs.push("VIOLATION right click held during the claim"); logs.push("LEFTCLICK"); if ((++leftClicks === 1 && process.env.NOTEARNED) || process.env.NOTEARNED === "1") setTimeout0(() => emit("chatReceive", "You haven't earned this Crystal! Come back when you have! >:-)")); else if (leftClicks > IGNORED_CLICKS) setTimeout0(() => emit("chatReceive", "✦ CRYSTAL FOUND (3/5)")); return true; }, mouseOverBlock: () => process.env.OTHER === "claim" && otherNow().length && Math.hypot(other.x - P.x, other.z - P.z) < 1 ? null : (aimedAt && aimedAt.y > 60 ? aimedAt : null) };
// the crosshair is on whatever block the last rotation aimed at (the claim block on the roof)
let aimedAt = null;
const later = []; const setTimeout0 = (f) => later.push(f);
// a held shortbow fires every tick the use key is down
let shots = 0, useDown = false, heldTicks = 0;
const uses = [];
let veil = false, veilDropped = false, shotsBare = 0, veilOnAt = 0;
// LAG=n: the server ignores the first n claim clicks (skyblock lag); NOTEARNED=1: every claim click is answered (late: only the first)
// "You haven't earned this Crystal!" (someone else did the damage)
const IGNORED_CLICKS = Number(process.env.LAG || 0);
let leftClicks = 0;
// YOGS=1: Kill Yogs While Waiting on and nothing else left (the governor's alone signal); the yog dies after 1s of
// our arrows aimed at it. YOGS=busy: other crystals are still to do, so it's never shot
if (process.env.YOGS) globalThis.__nucBalAlone = () => process.env.YOGS !== "busy";
// (YOGS=again: see the loop)
let yogShots = 0;
const yog = { id: 179792, type: "minecraft:magma_cube", x: 723.84, y: 55, z: 454.63, health: 1024, maxHealth: 1024, name: "" };
const bal = { id: 175855, type: "minecraft:magma_cube", x: 702, y: 51, z: 482, health: 0.1, maxHealth: 0.1, name: "" };
const tag = { id: 175856, type: "minecraft:armor_stand", x: 702, y: 66, z: 482, customName: "§c[Lv263]  Bal ???❤", name: "Bal" };
// NOBAL=1: nothing of bal ever loads (dead in another lobby); TOPAZ=done: the tab list says the topaz is found
if (process.env.TOPAZ === "done") global.skyblock.tablist = () => ["Crystals:", " Topaz: ✔ Found"];
const creepers = () => (veil && process.env.CLOAK === "creepers" ? [0, 1, 2, 3, 4, 5].map((i) => ({ id: 900 + i, type: "minecraft:creeper", x: P.x + 1, y: P.y, z: P.z, health: 20, maxHealth: 20, name: "" })) : []);
// HITS=blocked (11-04 probe): damage events land on his cube for the first 1s of firing, then none, and he's out of
// sight (entity.canSee false): the run aims at a visible point, then moves along the ledge. HITS=always: they keep coming
global.packet = Object.assign(global.packet || {}, { CLIENTBOUND_DAMAGE_EVENT: "CLIENTBOUND_DAMAGE_EVENT", CLIENTBOUND_ADD_ENTITY: "CLIENTBOUND_ADD_ENTITY", CLIENTBOUND_TELEPORT_ENTITY: "CLIENTBOUND_TELEPORT_ENTITY", CLIENTBOUND_ENTITY_POSITION_SYNC: "CLIENTBOUND_ENTITY_POSITION_SYNC", CLIENTBOUND_REMOVE_ENTITIES: "CLIENTBOUND_REMOVE_ENTITIES", CLIENTBOUND_UPDATE_ATTRIBUTES: "CLIENTBOUND_UPDATE_ATTRIBUTES", CLIENTBOUND_SOUND: "CLIENTBOUND_SOUND", CLIENTBOUND_BOSS_EVENT: "CLIENTBOUND_BOSS_EVENT" });
let arrowTicks = 0;
let firstFireAt = 0;
// blocked: out of sight only from the first stand; the stand moved to sees him (and the hits land again)
let stubMoves = 0;
// SHAKE=pit: his cube stays out of sight (as from the ledge, 11-12) until we've stood down by his spawn once
let pitSeen = false;
// with HOLE set he only comes up once we've been out of Khazad-dûm (user 11-14), not for standing on his spawn
// HOLE=late: his cube doesn't load down the shaft either, only once we're back up after being out
const balHidden = () => (process.env.GONE && (now - 1e6) / 1000 > +process.env.GONE && (now - 1e6) / 1000 < +process.env.GROWAT) || (process.env.BOB && process.env.SHAKE === "pit" ? crossings < 2 : false) || process.env.SHAKE === "pit" && (!(pitSeen = pitSeen || (process.env.HOLE ? process.env.HOLE !== "khazad" && P.y < 46 : Math.hypot(P.x - 702.5, P.z - 482.5) < 3)) || (process.env.HOLE === "late" && P.y < 46));
// OTHER=1: another script user already stands on the stand our pick lands on (11-17, dtSanta); OTHER=late: they
// warp onto our exact spot 3s in, after we've settled, and stay
const other = { name: "dtSanta", x: 700.5, y: 64, z: 471.5, player: true };
const otherNow = () => { if (process.env.OTHER === "claim" && !other.landed && logs.some((l) => /STEP claim/.test(l))) { other.landed = true; Object.assign(other, { x: P.x + 0.1, y: P.y, z: P.z }); } if (process.env.OTHER === "late" && !other.landed && now - 1e6 >= 3000) { other.landed = true; Object.assign(other, { x: P.x, y: P.y, z: P.z }); logs.push(`OTHER lands on us at ${P.x} ${P.z}`); } return process.env.OTHER === "1" || other.landed ? [{ ...other }] : []; };
// CROWD=n: n real players stand down the shaft under his spawn
// HOLEJOIN=1: the first of them keeps standing right on us once we're down
const inHole = () => Array.from({ length: Number(process.env.CROWD || 0) }, (_, i) => ({ name: `Player_${i}`, player: true, x: process.env.HOLEJOIN && !i && P.y < 46 ? P.x + 0.1 : 702.5, y: 40, z: process.env.HOLEJOIN && !i && P.y < 46 ? P.z : 484.5 + i }));
// PETTAG=1|unknown: a bal pet (or a Bal of another level) with its tag far off, his own tag never shows (with NOTAG=1)
global.entity = { players: () => [...otherNow(), ...inHole()], mobs: () => (mob && mob.health > 0 ? [{ ...mob, player: false, dist: Math.hypot(mob.x - P.x, mob.y - P.y, mob.z - P.z) }] : []), canSee: (i) => (mob && i === mob.id ? process.env.MOB !== "behind" : !(process.env.HITS === "blocked" && stubMoves < 1)), visiblePointOn: (i) => { const e = [yog, bal, tag, mob].find((x) => x && x.id === i); return e ? { x: e.x, y: e.y + 1, z: e.z } : null; }, near: () => (process.env.NOBAL ? (process.env.PETTAG ? [{ id: 777, type: "minecraft:armor_stand", x: 690, y: 63, z: 480, name: process.env.PETTAG === "real" ? "[Lv263]  Bal ???❤" : process.env.PETTAG === "unknown" ? "[Lv250] Bal" : "[Lv100] Bal" }] : []) : balHidden() ? [yog] : process.env.ONLYYOG ? [yog] : process.env.NOTAG ? [yog, bal] : [yog, bal, tag]).concat(creepers()).map((e) => ({ ...e, player: false })), byId: (i) => (balHidden() && i !== yog.id ? null : [yog, bal, tag].find((e) => e.id === i) || null) };
let lastRot = "", rots = 0, sameRots = 0;
global.rotation = { generalRotateToYawPitch(y, q) { yaw = y; pitch = q; }, generalRotateToVec(x, y, z) { const rk = `${x} ${y} ${z}`; rots++; if (rk === lastRot) sameRots++; lastRot = rk; aimedAt = { x: Math.floor(x), y: Math.floor(y), z: Math.floor(z) }; const dx = x - P.x, dy = y - (P.y + 1.62), dz = z - P.z; yaw = ((Math.atan2(-dx, dz) * 180 / Math.PI) + 360) % 360; pitch = -Math.atan2(dy, Math.hypot(dx, dz)) * 180 / Math.PI; }, generalIsRotating: () => false, generalIsDone: () => true, generalStopRotation() {}, pathFindStopRotation() {} };
global.nav = { stop() {} };
// PIT: the climb's cast lands on the rim block it aims at (PIT=blind: nothing in sight)
let warpTo = null;
global.etherwarp = { stop() { warpTo = null; }, failed: () => false, pathfindFailed: () => false, finished: () => true,
  // polinex's own pathfindTo, for travel's last resort: straight onto the landing
  pathfindTo: (x, y, z) => { Object.assign(P, { x: x + 0.5, y: y + 1, z: z + 0.5 }); logs.push(`WARPED (pathfindTo) onto ${x} ${y} ${z}`); return true; }, aimPoint: (x, y, z) => (process.env.PIT === "blind" ? null : { x: x + 0.5, y: y + 1, z: z + 0.5 }),
  etherwarpTo: (x, y, z) => { if (!warpTo) warpTo = { x, y, z, at: now }; if (now - warpTo.at < 200) return false; Object.assign(P, { x: x + 0.5, y: y + 1, z: z + 0.5 }); logs.push(`WARPED onto ${x} ${y} ${z}`); return true; } };
// LOADOUT=1: Loadout Swap on (fight 3, return 1); LOADOUT=silent: native swap fails
let menuOpen = false, menuT = 0, menuShots = 0, menuAfter = false;
const loadouts = [];
let loadoutStops = 0;
let busyThrows = 0;
// LOADOUT_LATE=ms: hypixel's "You equipped" line lands that long after the swap reports done
const lateChat = [];
global.helper = { loadout(n) {
  // LOADOUT=busy: the return loadout is first asked while a jax refill holds polinex's one helper op (11-18 20:40)
  if (process.env.LOADOUT === "busy" && n === 1 && busyThrows < 6) { busyThrows++; throw new Error("helper.loadout: a Bazaar, auction, deposit, Jax or loadout operation from this script is already running"); }
  loadouts.push(n);
  logs.push(`FAKE helper.loadout ${n}`);
  // LOADOUT=stale: polinex thinks the fight loadout is already on, so the first one "finishes" at once and hypixel says nothing
  const stale = process.env.LOADOUT === "stale" && n === 3 && loadouts.filter((x) => x === 3).length === 1;
  const doneAt = now + (stale ? 0 : process.env.LOADOUT === "lag" ? 1200 : 500);
  let stopped = false, said = false;
  const running = () => {
    const on = !stopped && now < doneAt;
    if (!on && !stopped && !stale && !said && process.env.LOADOUT !== "silent") { said = true; if (process.env.LOADOUT_LATE) lateChat.push({ at: now + Number(process.env.LOADOUT_LATE), text: `You equipped Loadout ${n}!` }); else emit("chatReceive", `You equipped Loadout ${n}!`); }
    return on;
  };
  return { running, successful: () => !stopped && process.env.LOADOUT !== "silent",
    error: () => stopped ? "Loadout stopped" : process.env.LOADOUT === "silent" ? "loadout never confirmed" : null,
    stop() { stopped = true; loadoutStops++; } };
} };
global.inventory = { isOpen: () => menuOpen, name: () => "Loadouts", close() { menuOpen = false; } };
let mods = [];
function load(f, cache) { if (cache[f]) return cache[f].exports; const code = fs.readFileSync(path.join(dir, f), "utf8"); const m = { exports: {}, create: (cfg) => { const mod = { cfg, on: false, enabled() { return this.on; }, toggle(v) { if (v === this.on) return; this.on = v; (v ? cfg.onEnable : cfg.onDisable)?.(); }, setting: (n) => (n === "Weapon Slot" ? 1 : n === "Wither Cloak" ? process.env.NOCLOAKOPT ? false : true : n === "Loadout Swap" ? !!process.env.LOADOUT : n === "Fight Loadout" ? 3 : n === "Return Loadout" ? 1 : 250) }; mods.push(mod); return mod; }, export() {}, get: (n) => (process.env.INSTANTROT && n === "Instant Rotations" ? instantRotMod : null) }; cache[f] = m; new Function("module", "exports", "require", code)(m, m.exports, (p) => load(p.replace("./", "").replace(/\.js$/, "") + ".js", cache)); return m.exports; }
const cache = {};
if (process.env.PIT) cache["travel.js"] = { exports: (opts) => ({ begin() {}, tick: () => (P.y < 60 ? "the etherwarp planner couldn't get there" : (Object.assign(P, opts.walk), "arrived")), stop() {} }) };
// COMEIN=1: the run starts 20 short of the ledge and travel closes at 10 b/s, so his state is read on the way in
if (process.env.COMEIN) cache["travel.js"] = { exports: (opts) => ({ begin() { logs.push(`TRAVEL stub heading for ${opts.walk.x} ${opts.walk.y} ${opts.walk.z}`); }, tick() { const d = Math.hypot(opts.walk.x - P.x, opts.walk.y - P.y, opts.walk.z - P.z); if (d <= 0.5) { Object.assign(P, opts.walk); return "arrived"; } const k = 0.5 / d; P.x += (opts.walk.x - P.x) * k; P.y += (opts.walk.y - P.y) * k; P.z += (opts.walk.z - P.z) * k; return "moving"; }, stop() {} }) };
// ROAM set: travel lands straight on the stand spot it was given (only the roof shuffle is under test)
else if (process.env.ROAM || process.env.HITS || process.env.HOLE || process.env.OTHER || process.env.INSTANTROT === "far") cache["travel.js"] = { exports: (opts) => ({ begin() { stubMoves++; Object.assign(P, opts.walk); logs.push(`TRAVEL stub landed on ${opts.walk.x} ${opts.walk.y} ${opts.walk.z}`); }, tick: () => (opts.arrived() ? "arrived" : "moving"), stop() {} }) };
load("main.js", cache);
cache["runstat.js"].exports.listen((ev) => { if (ev.type === "signal") logs.push(`SIGNAL ${ev.bal} size ${ev.size ?? "-"} ${["fullAt", "killAt", "killBy"].filter((k) => ev[k]).map((k) => `${k} ${((ev[k] - now) / 1000).toFixed(1)}s`).join(" ")}`); });
// LOADOUT_SEEN=1: a loadout line from hypixel already came in before this run
if (process.env.LOADOUT_ON) emit("chatReceive", `You equipped Loadout ${process.env.LOADOUT_ON}!`);
if (process.env.LOADOUT_SEEN) emit("chatReceive", "You equipped Loadout 1!");
for (let i = 0; i < 25; i++) { now += 50; emit("tick"); }
const starter = mods.find((m) => m.cfg.name === "Bal Starter");
starter.toggle(true);
for (let i = 0; i < 20 * (process.env.NOBAL ? 260 : process.env.HOLE ? 260 : process.env.ONLYYOG ? 8 : 60) && starter.on; i++) {
  now += 50;
  bobPhysics();
  while (lateChat.length && lateChat[0].at <= now) emit("chatReceive", lateChat.shift().text);
  const t = (now - 1e6) / 1000;
  if (process.env.MOB && P.y < 46) {
    if (!mob) { mob = { id: 4242, type: "minecraft:zombie", name: "Goblin", x: P.x + 4, y: P.y, z: P.z, health: 20, maxHealth: 20, at: now }; logs.push(`MOB zombie turns up at ${mob.x} ${mob.y} ${mob.z}`); }
    if (mob.health > 0 && (now - mob.at) % 1000 === 0) hp = Math.max(1, hp - 4);
    if (mob.health > 0 && useDown && process.env.MOB !== "behind" && ++mobShots >= 15) { mob.health = 0; logs.push(`MOB zombie killed after ${mobShots} ticks of shots, health ${hp}`); }
  }
  // GROW=1: he respawns on his spawn block one size a second (1 -> 625 over 25s) and only roams once grown;
  // GROW=26: grows to his usual full 676; SHRINK=1: someone else kills him as we arrive (676 down one size a second)
  // GROWAT: from then; GONE: his dormant cube unloads from then until he grows
  if (process.env.GROW) { const g0 = +(process.env.GROWAT || 4); if (t > g0 && shots === 0) { const size = Math.min(process.env.GROW === "1" ? 25 : +process.env.GROW, Math.floor(t - g0) + 1); bal.health = bal.maxHealth = size * size; } }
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
    if ((process.env.SNAP === "fight" || process.env.SNAP === "packet") && t > 4 && !bal.killed) bal.x = 712;
    // ROAM=1: once fighting he wanders off the cage's -x side; ROAM=diag: out by the -x/+z corner, past -x by only 1
    if (process.env.ROAM && t > 7 && !bal.killed) Object.assign(bal, process.env.ROAM === "diag" ? { x: 690, z: 475 } : { x: 680, z: 470 });
  }
  // RESTART=1: the macro is paused and started again 10s after the first hole trip
  if (process.env.RESTART && !global.restarted && logs.some((l) => /PIT trip 1 over/.test(l))) { global.restarted = true; starter.toggle(false); starter.toggle(true); }
  // SHAKE=particles (with NOBAL): a shake at 3s, then particles at his spawn from 4s on and no cube ever seen (11-12);
  // SHAKE=quiet: the same shake, no particles (a dud); SHAKE=dust: only dust there (not his). SHAKEAT=s moves the shake
  // and the particles after it later (the arrival's own hole trip lasting into them)
  const shakeAt = Number(process.env.SHAKEAT || 3);
  if (process.env.SHAKE && Math.abs(t - shakeAt) < 0.026) emit("chatReceive", "The ground starts to shake and the lava bubbles...");
  // his spawn's signature (11-12 log); SHAKE=dust: only the steady dust that sits there with nothing happening
  if (["particles", "pit", "dust"].includes(process.env.SHAKE) && t > shakeAt + 1 && t < shakeAt + 27 && Math.round(t * 20) % 10 === 0) {
    const sp = { x: 702, y: 51, z: 482 }, at = (type, count) => ({ type, x: sp.x + 0.5, y: sp.y + 1, z: sp.z + 0.5, xDist: 1, yDist: 1, zDist: 1, maxSpeed: 0, count });
    emit("particle", process.env.SHAKE === "dust" ? [at("minecraft:dust", 25)] : [at("minecraft:cloud", 400), at("minecraft:flame", 400), at("minecraft:angry_villager", 400)]);
  }
  if (veil && now - veilOnAt >= 10000) veil = false;
  if (process.env.PIT && logs.some((l) => /STEP wait/.test(l)) && !fellAt) { fellAt = now; Object.assign(P, { x: 700.5, y: 49, z: 473.5 }); }
  // SIDESLIDE=1: still moving 0.3 a tick when the key move across the roof reaches its stand
  if (process.env.SIDESLIDE) slide *= 0.546;
  if (process.env.SLIDE) { if (!slid && logs.some((x) => /STEP settle/.test(x))) { slid = true; slide = 0.22; } P.x += slide; slide *= 0.546; }
  // MENU=1: a menu opens 5 shots into the fight, for 3s; MENU=travel: 1s into the run
  if (process.env.MENU) {
    globalThis.__nucMenu = () => menuOpen;
    if (!menuT && (process.env.MENU === "travel" ? t > 1 : shots >= 5)) { menuT = now; menuOpen = true; useDown = false; menuShots = shots; }
    if (menuT && menuOpen && now - menuT > 3000) { menuOpen = false; logs.push(`MENU shots while open: ${shots - menuShots}`); }
    if (menuT && !menuOpen && !menuAfter && now - menuT > 6000) { menuAfter = true; logs.push(`MENU shots after it closed: ${shots - menuShots > 0}`); }
  }
  // FALLSWAP=1: off the ledge as the fight loadout swap starts
  if (process.env.FALLSWAP && !fellAt && logs.some((l) => /equipping loadout 3/.test(l))) { fellAt = now; P.y = 60; }
  if (process.env.LAVA && shots >= 5 && !fellAt) { fellAt = now; P.y = 52; }
  if (process.env.LAVA && fellAt && P.y < 60 && now - fellAt >= 50) P.y = 64;
  if (process.env.CLOAK === "drop" && veil && shots === 10 && !veilDropped) { veilDropped = true; veil = false; emit("chatReceive", "Creeper Veil De-activated!"); }
  // KILLSHOTS (default 20) shots kill him: his hp drops a whole size step
  if (useDown && !veil && process.env.CLOAK && !process.env.NOCLOAKOPT) shotsBare++;
  const shrink = () => { const size = Math.round(Math.sqrt(bal.health)); bal.health = (size - 1) * (size - 1); };
  if (shots >= Number(process.env.KILLSHOTS || 20) && !bal.killed) {
    bal.killed = true;
    // SNAP=fight: our kill teleports him back onto his spawn block before the shrink
    if (process.env.SNAP === "fight" || process.env.SNAP === "packet") Object.assign(bal, { x: 702, z: 482 });
    // SNAP=packet: the server's teleport packet for his cube comes with it (11-22)
    if (process.env.SNAP === "packet") emit("packetReceive", { name: "CLIENTBOUND_TELEPORT_ENTITY", data: () => ({ id: bal.id, x: 702.5, y: 51, z: 482.5, yaw: 0, pitch: 0, onGround: true }) });
    if (process.env.FLAT === "taunt") emit("chatReceive", "The boss looks weak and tired and retreats into the lava..."); else if (process.env.FLAT) {} else if (process.env.KILLLINE) { emit("chatReceive", "The boss looks weak and tired and retreats into the lava..."); bal.shrinkAt = now + 3000; } else shrink();
  }
  if (bal.shrinkAt && now >= bal.shrinkAt) { bal.shrinkAt = 0; shrink(); }
  if (process.env.HITS && useDown && !bal.killed) {
    if (!firstFireAt) firstFireAt = now;
    if (process.env.HITS === "always" || now - firstFireAt < 1000 || stubMoves >= 1) emit("packetReceive", { name: "CLIENTBOUND_DAMAGE_EVENT", data: () => ({ id: bal.id, sourceType: "arrow" }) });
  }
  // PKTS=1 (with NOBAL): a magma cube is sent by his spawn at 2s and removed at 4s; a sound and a boss bar packet at 3s
  if (process.env.PKTS) {
    if (Math.abs(t - 2) < 0.026) emit("packetReceive", { name: "CLIENTBOUND_ADD_ENTITY", data: () => ({ id: 5150, type: "minecraft:magma_cube", x: 702.5, y: 51, z: 482.5 }) });
    if (Math.abs(t - 3) < 0.026) { emit("packetReceive", { name: "CLIENTBOUND_SOUND", data: () => ({ sound: "minecraft:entity.magma_cube.squish", x: 702, y: 51, z: 482 }) }); emit("packetReceive", { name: "CLIENTBOUND_BOSS_EVENT", data: () => ({ operation: "ADD" }) }); }
    if (Math.abs(t - 4) < 0.026) emit("packetReceive", { name: "CLIENTBOUND_REMOVE_ENTITIES", data: () => ({ ids: [5150] }) });
  }
  later.splice(0).forEach((f) => f());
  emit("tick");
  // YOGS: arrows aimed at the yog hit it, not Bal
  const atYog = !!process.env.YOGS && useDown && !!aimedAt && Math.abs(aimedAt.x - Math.floor(yog.x)) <= 1 && Math.abs(aimedAt.z - Math.floor(yog.z)) <= 1;
  if (atYog && yog.health > 0 && ++yogShots >= 20) { yog.health = 0; yog.diedAt = t; console.log(`${t.toFixed(2)}s YOGDEAD yog killed after ${yogShots} ticks of shots`); }
  // YOGS=again: another yog turns up 6s after the first dies (mid-grow), and one more at 27s (under 2s before he's full)
  if (process.env.YOGS === "again" && yog.health === 0 && ((yog.diedAt < 10 && t >= yog.diedAt + 6) || (yog.diedAt >= 10 && t >= 27 && !yog.late))) {
    if (yog.diedAt >= 10) yog.late = true;
    Object.assign(yog, { id: yog.id + 1, health: 1024 }); yogShots = 0; console.log(`${t.toFixed(2)}s YOGBACK yog ${yog.id} turns up`);
  }
  if (useDown && !atYog) { shots++; heldTicks++; }
  // a held Terminator's first arrow spawns at our eyes a few ticks in (ARROWLAG ticks; NOARROW: none ever seen)
  arrowTicks = useDown ? arrowTicks + 1 : 0;
  if (useDown && !process.env.NOARROW && arrowTicks === Number(process.env.ARROWLAG || 3)) emit("packetReceive", { name: "CLIENTBOUND_ADD_ENTITY", data: () => ({ id: 9000 + shots, type: "minecraft:arrow", x: P.x, y: P.y + 1.5, z: P.z }) });
}
console.log(`running=${starter.on} uses=${uses.join(",")} veil=${veil} loadouts=${loadouts.join(",")} menuOpen=${menuOpen} heldTicks=${heldTicks} useDown=${useDown} shotsBare=${shotsBare}`);
console.log(`loadoutStops=${loadoutStops}`);
logs.push(`SAMEROT rotations=${rots} repeated=${sameRots}`);
console.log(logs.filter((l) => /MENU |ARRIVE |WARN|sidebar says|Bal dormant \(hp .*waiting out|dormant cube is gone|BOB |UP teleport|a dud spawn|PIT |STATE |TAG |PKT |SIGNS |SAMEROT|YOG |WAIT glancing|HURT|DEFEND|MOB |out of Khazad|still says Khazad|his cube is here|dud shake|not a dud|PARTICLES|BOSS|STEP|SUMMARY|RETRY|CLAIM|CLOAK|LOADOUT|SHOOT|VIOLATION|stopped|claimed|WAIT past|SIGNAL|PHASE|back to the ledge|SHIFT|SETUP|CROWD|OTHER|TRAVEL stub|FIGHT (no|still|hits)|PROBE|CLIMB|WARPED|settl|SLIDE|INSTANTROT|instant rotations/.test(l)).map((l) => l.replace(/^\[BAL\] /, "").slice(0, 300)).join("\n"));
