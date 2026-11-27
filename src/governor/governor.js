// the nuc run governor: decides which crystal module runs next and whether to /warp nucleus before it, schedules bal
// around his respawn timer, then places all five at the nucleus. modules travel on their own; the governor only picks
// the order, the warps, and handles failures. everything it touches in the game comes in through `env` (dev harness)
const { plan, chooseLeg, fromLoot: lootLeg, LEG_SAME_TO } = require("./planner");

const NUCLEUS = { x: 513.5, y: 106, z: 526.5 };
const NUCLEUS_ARRIVAL = 6;
const WARP_COMMAND = "warp nucleus";
const WARP_TIMEOUT_MS = 10000;
const WARP_RETRIES = 2;
// hurt while a warp hasn't moved us (it dropped us off the mount in the skip's wall, 40 -> 8 hp in 10s, 11-23 21:44):
// again this soon, not counted as a retry
const WARP_HURT_MS = 2000;
const WARP_HURT_HP = 1;
const WARP_HURT_MAX = 5;
// first guesses, replaced by what runs measure (saved in the script store)
const GUESS = { speed: 14, overheadS: 2, nucWarpS: 3.5 };
const WORK_GUESS_S = { jungle: 30, precursor: 10, goblin: 25, divan: 60, bal: 30 };
const EMA = 0.3;
// steps that are the trip to the area, not the work there (their time teaches the travel speed)
// jungle's trip to the guardian is its findGuardian step: without it every jungle leg was 0.0s (269 of 269, 11-20..22)
// and its ~23s trip counted as work, so straight vs warp to it was two straight-line guesses
const LEG_TRAVEL = /^(travel|findGuardian)$/;
const TRAVEL_STEPS = /^(travel|findGuardian|toGuardian|settle|climb)$/;
// bal's time on the ledge before his fight: the planner adds it from the timer, so it's kept out of his work time
const BAL_IDLE_STEPS = /^(wait|grow|outside)$/;
// done standing where the module started (divan taking its tools out of storage): kept out of the leg's travel speed
const PREP_STEPS = /^fetch$/;
const CYCLE_CATS = [["travel", /^(travel|findGuardian|toGuardian|settle|climb|toDen|toKeeper|toClaim)$/], ["fetch", /^(fetch|moveDetector)$/],
  ["bal wait", BAL_IDLE_STEPS], ["fight", /^fight$/], ["dig", /^(detector|hunt)$/]];
const cycleCat = (step) => (CYCLE_CATS.find(([, re]) => re.test(step)) || ["work"])[0];
const cycleSecs = (ms) => `${(ms / 1000).toFixed(1)}s`;
const tripTotals = () => { const t = (globalThis.__nucLobby || {}).trips; return t ? JSON.parse(JSON.stringify(t)) : null; };
// a module turned off with no run of its own going for this long ended without a summary (stopped before starting)
const SILENT_END_MS = 1500;
// a straight leg stood still this long, this far from its area, before it got going: no route from there (11-23 22:30:
// precursor from bal's ledge, 10s of no routes, 33s in all), so it's done from the nucleus, once a task
const LEG_STUCK_MS = 3500;
const LEG_STUCK_MOVE = 4;
const LEG_STUCK_FAR = 60;
const NO_DIRECT_MS = 10 * 60 * 1000;
// safety cap (user 11-23, someone was banned after a run sat 28 min waiting on a Bal that never came): no module, and
// no other step (sell, store, placing), runs longer than this. a crystal module is stopped and skipped for this loop
// (no late retry), and we warp to the nucleus; anything else warps to the nucleus and stops the macro
const MODULE_MAX_MS = 7 * 60 * 1000;
const CAP_REASON = "ran over 7 min (safety cap)";
// no reading of bal at all after this long at his ledge (his cube never loaded): assume he died as we got there
// nothing of him at all (no cube read): one hole trip of the bal run's and back, 90s at most, before he's left
// for later (11-23 20:38: left after 15s as "dormant" with no cube ever seen, he came up 32s into the trip)
const BAL_DUD_TRIPS = 1;
// a trip that never got anywhere isn't one
const BAL_DUD_MIN_MS = 45000;
const BAL_DUD_MS = 90000;
const BAL_DUD_AGO_MS = 15000;
// this near his fight he's never left
const BAL_NEAR_S = 10;
const BAL_RETHINK_STEPS = /^(travel|wait|grow|outside)$/;
// up, or his respawn shake comes before we'd get there (at least this early): bal goes next, someone else may
// kill him while we're elsewhere
const BAL_LEAD_MS = 5000;
// between modules, bal goes next when he's fightable within this long of us getting
// there, and isn't gone to (other crystals first) when he's further off than that. never cuts a running module short
const BAL_WINDOW_S = 10;
const MAX_ATTEMPTS = 2;
const MAX_DEATHS = 3;
const LOOP_TAB_WAIT_MS = 15000;
// 3s after placing, a widget still on "Placed" means loot left on the floor (user 11-26, 20:14: every crystal of the
// next run refused for 100s): the placer steps a block off for it, up to LOOT_RETRIES times
const LOOT_CHECK_MS = 3000;
const LOOT_RETRIES = 3;
// failures a nucleus warp and a retry can't fix
const HOPELESS = /safety cap|hotbar|inventory|out of goblin eggs|no (jungle key|precursor apparatus|goblin egg|metal detector|bow|etherwarp)\b|not earned|structure scanner hasn't found|turn on polinex's structure scanner|not in the crystal hollows/i;
const CLAIM_PROVEN = /crystal (claimed|reached)|crystal already claimed|jade crystal done/i;
const CONFIRM_MS = 8000;
const CRYSTAL_FOUND = /crystal found/i;
const CRYSTAL_NAME = /\b(amethyst|sapphire|amber|jade|topaz) crystal\b/i;
const WARP_LOCKED = /haven't unlocked this fast travel destination/i;
const WARP_REFUSED = /couldn't warp you|can't fast travel|can't use this while in combat/i;
const WARPING = /^warping\.\.\./i;
// still by the goblin queen's den 3.0-3.2s after the claim, the guards teleport you out ("Whew! That was a close
// one", 34 of 36 straight exits 11-20..22, to (417, 121, 619) or (446, 109, 668)); a warp before then never was
const GOBLIN_KICK_S = 3.2;
const GOBLIN_KICK_MAX_MS = 4000;
const GOBLIN_KICKED = /^whew! that was a close one/i;
const GOBLIN_KICK_MOVE = 12;
const WARP_UNHEARD_MS = 3000;
const WARP_REFUSED_WAIT_MS = 2000;
const RETRY_WARP_DIST = 60;
// divan's detector macro stuck on a spot: the same spot sticks it again (11-25 00:56)
const SPOT_STALL = /stood at \(/;
const TRAVEL_STALL = /stopped getting closer \(([\d.]+) blocks away\)/;
const STALL_NEAR = 5;
const OUT_OF_HOLLOWS_MS = 3000;
const LOADOUT_BACK_MS = 8000;
const HELPER_ITEM_MS = 5000;
// a right click that lands on another player opens their profile (09:51 goblin: the king's egg went to a player
// standing on him, the profile stayed open and every later click went nowhere)
const PROFILE_SCREEN = /'s profile$/i;
const PROFILE_CLOSE_MS = 300;
// polinex polls a helper's trigger about once a second; one that hasn't started by then isn't coming
const SELL_START_MS = 5000;
const LOOT_NEAR = 40;
// the bundle drops a handful of stacks that no sack takes (flawless gems, fossils, books)
const LOOT_FREE_SLOTS = 4;

// where each crystal is: scanner name, and the quadrant to fall back on when the scanner has nothing yet
const AREAS = {
  jungle: { crystal: "Amethyst", scan: /jungle temple/i, guess: { x: 300, y: 110, z: 300 }, nucAfter: true },
  precursor: { crystal: "Sapphire", scan: /precursor/i, guess: { x: 720, y: 110, z: 720 } },
  goblin: { crystal: "Amber", scan: /yolkar|goblin king|^king\b/i, endScan: /queen/i, guess: { x: 300, y: 110, z: 720 }, exitWaitS: GOBLIN_KICK_S },
  divan: { crystal: "Jade", scan: /^mines of divan$/i, guess: { x: 720, y: 90, z: 300 } },
  bal: { crystal: "Topaz", scan: /^bal$/i, guess: { x: 512, y: 50, z: 512 } },
};
// the claim spot can be this far off the scanner point an area's task ends at (precursor's crystal, bal's ledge)
const AREA_END_NEAR = 60;
// tools dug ahead while only bal is left (user 11-24: 24 of 103 runs waited ~27s on him with nothing else to do), and
// divan's hunt left for him between treasures. to be at his ledge this long before he's fightable
const BAL_DIG_LEAD_S = 6;
const BAL_NEAR_LEG_S = 12;
const BAL_STALE_S = 5;
const PREDIG_MIN_S = 15;
// a hunt and its hand-ins still to come, per tool and after the last (11-23/24 logs), and what leaving has to beat
const TOOL_S = 9;
const KEEPERS_S = 13;
const DIVAN_LEAVE_MIN_S = 20;
const DIVAN_LEAVE_MS = 8000;
const LOADOUT_TRIP_S = 5;
const TASK_KEYS = ["jungle", "precursor", "goblin", "divan", "bal"];
// the jungle temple's no-teleport zone reaches about this far from the scanner point
const JUNGLE_ZONE = 40;

const fmt = (p) => `(${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)})`;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

// env: { log, say, pos, onGround, inHollows, structures, tablist, sendCommand, store, modules, balTimer, betweenEvery, sell, deposit, freeSlots }
// freeSlots (optional) = () => empty inventory slots, checked after each loot pickup
// betweenEvery (optional) = () => n: after every nth run the items get stored, then sold (0 = never)
// sell (optional) = { on(), request(), cancel(), busy() (polinex's auto sell helper running) }
// deposit (optional) = { on(), begin() (false: nothing to put away), tick() (null, then a result), stop() }
// modules[key] = { title (the run's runstat title that ends the task), start(), stop(), enabled() }
module.exports = function createGovernor(env) {
  const log = env.log;
  // env.screen (optional) = { title() (null when no container is open), close() }; polinex's inventory otherwise
  const screen = env.screen || (typeof inventory !== "undefined"
    ? { title: () => (inventory.isOpen() ? String(inventory.name() || "") : null), close: () => inventory.close() } : null);
  const model = loadModel();
  const allTime = loadRunStats();
  let g = null;
  // the session survives stopping and starting the macro, not a script reload
  const session = { runTimes: [] };

  function loadRunStats() {
    try {
      return { count: 0, totalS: 0, bestS: 0, ...JSON.parse(env.store.get("runStats") || "{}") };
    } catch (e) {
      return { count: 0, totalS: 0, bestS: 0 };
    }
  }

  // only runs that went for all five count: one that started with crystals already found would drag the average down
  function recordRun() {
    const s = (Date.now() - g.runStartedAt) / 1000;
    if (g.runTasks !== TASK_KEYS.length) return log("RUN", `run took ${s.toFixed(1)}s (started with ${g.runTasks} left, not counted)`);
    session.runTimes.push(s);
    allTime.count++;
    allTime.totalS += s;
    allTime.bestS = allTime.bestS ? Math.min(allTime.bestS, s) : s;
    env.store.set("runStats", JSON.stringify(allTime));
    log("RUN", `run took ${s.toFixed(1)}s; session avg ${(session.runTimes.reduce((a, b) => a + b, 0) / session.runTimes.length).toFixed(1)}s over ${session.runTimes.length}`);
  }

  let tabCache = null, tabAt = 0;
  // after our own 5/5 placement the widget kept "Placed" on all five for 15s+ (20:09:33, reset by 20:11:14) and the
  // loop ended with nothing left to run: "placed" means missing until the widget shows it reset
  function tabCached() {
    if (Date.now() - tabAt > 1000) {
      tabCache = tabCrystals();
      tabAt = Date.now();
      if (g && g.stalePlaced && tabCache && !Object.values(tabCache).includes("placed")) {
        g.stalePlaced = false;
        log("TAB", `crystal widget reset ${((Date.now() - g.placedAt) / 1000).toFixed(1)}s after placing`);
      }
    }
    if (!tabCache || !g || !g.stalePlaced) return tabCache;
    const out = {};
    for (const [k, v] of Object.entries(tabCache)) out[k] = v === "placed" ? "missing" : v;
    return out;
  }

  function loadModel() {
    const m = { ...GUESS, workS: { ...WORK_GUESS_S } };
    try {
      Object.assign(m, JSON.parse(env.store.get("model") || "{}"));
    } catch (e) {}
    m.workS = { ...WORK_GUESS_S, ...m.workS };
    if (!m.legs || typeof m.legs !== "object") m.legs = {};
    m.nucleus = NUCLEUS;
    // legs that stood still and were warped round this session (not saved): see legStuck
    m.noDirect = {};
    return m;
  }

  function saveModel() {
    env.store.set("model", JSON.stringify({ speed: model.speed, overheadS: model.overheadS, nucWarpS: model.nucWarpS, workS: model.workS, legs: model.legs }));
  }

  function enter(state) {
    g.state = state;
    g.stateAt = Date.now();
    g.stateTicks = 0;
    log("STATE", state + (g.task ? ` (${g.task})` : ""));
  }

  const elapsed = () => Date.now() - g.stateAt;

  function structurePoint(re) {
    for (const s of env.structures()) if (re.test(s.name)) return { x: s.x, y: s.y, z: s.z };
    return null;
  }

  function areaOf(key) {
    const a = AREAS[key];
    const start = structurePoint(a.scan);
    const end = a.endScan ? structurePoint(a.endScan) : null;
    if (!start) log("WARN", `structure scanner has nothing for ${key}, planning with its quadrant ${fmt(a.guess)}`);
    return { start: start || a.guess, end: end || start || a.guess, guessed: !start };
  }

  // crystals from the tab list's crystal widget: "Jade: ✖ Not Found", "Sapphire: ✖ Not Placed" (found, so skip it),
  // "✔ Placed". only "<name>:" lines, so a commission naming a gemstone can't count. null when it shows none
  function tabCrystals() {
    const out = {};
    let any = false;
    for (const raw of env.tablist()) {
      const line = String(raw).replace(/§./g, "").trim();
      for (const key of TASK_KEYS) {
        if (!new RegExp(`^${AREAS[key].crystal}:`, "i").test(line)) continue;
        any = true;
        if (/not placed/i.test(line)) out[key] = "found";
        else if (/placed/i.test(line)) out[key] = "placed";
        else if (/not found/i.test(line)) out[key] = "missing";
        else if (/found|✔|✓/i.test(line)) out[key] = "found";
      }
    }
    return any ? out : null;
  }

  // true while waiting on the widget or sending the placer back for the loot
  function lootCheck() {
    const c = g.lootCheck;
    if (!c) return false;
    tabAt = 0;
    const tab = tabCached();
    if (!g.stalePlaced || !tabCache) {
      g.lootCheck = null;
      if (c.tries) log("LOOT", `crystal widget reset after ${c.tries} loot retr${c.tries === 1 ? "y" : "ies"}`);
      return false;
    }
    if (Date.now() - c.at < LOOT_CHECK_MS) return true;
    if (c.tries >= LOOT_RETRIES) {
      g.lootCheck = null;
      log("WARN", `the tab list still shows crystals placed after ${LOOT_RETRIES} loot retries, carrying on`);
      return false;
    }
    c.tries++;
    const still = TASK_KEYS.filter((k) => tabCache[k] === "placed").join(", ");
    log("LOOT", `${((Date.now() - g.placedAt) / 1000).toFixed(1)}s after placing the tab list still shows ${still || "crystals"} placed: loot left on the floor, placer back for it (${c.tries}/${LOOT_RETRIES})`);
    g.lootRetry = c.tries;
    g.task = "placer";
    enter("start");
    return true;
  }

  // the tasks still to do: not done this run, not skipped, and the tab list doesn't say it's found or placed
  function needed() {
    const tab = tabCached();
    if (tab && !g.tabLogged) {
      g.tabLogged = true;
      log("TAB", `crystals: ${TASK_KEYS.map((k) => `${k} ${tab[k] || "?"}`).join(", ")}`);
    }
    return TASK_KEYS.filter((k) => !g.done[k] && !g.skipped[k] && !(tab && (tab[k] === "found" || tab[k] === "placed")));
  }

  function nextStep() {
    if (lootCheck()) return;
    const keys = needed();
    if (!keys.length) {
      // right after placing, the tab list can still say "placed" for a moment: wait for it before placing again
      if (g.loopAt) {
        if (Date.now() - g.loopAt < LOOP_TAB_WAIT_MS) return;
        return stop(true, "the tab list still shows every crystal placed, nothing left to run");
      }
      const skipped = Object.keys(g.skipped);
      // one more try at a crystal skipped for a reason that can pass (11-22 17:12, afk: precursor's box read no
      // barriers twice right after the hand-in, and the run stopped though the rest were done): after the others
      const late = skipped.find((k) => !g.lateTried[k] && !HOPELESS.test(g.skipped[k]));
      if (late) {
        g.lateTried[late] = true;
        log("LATE", `one more try at ${late} before placing (skipped: ${g.skipped[late]})`);
        delete g.skipped[late];
        g.attempts[late] = MAX_ATTEMPTS - 1;
        return nextStep();
      }
      // capped: never left standing where the module gave up (user 11-23)
      if (skipped.length && g.capWarp && dist(env.pos(), NUCLEUS) > NUCLEUS_ARRIVAL) {
        log("CAP", `/${WARP_COMMAND} before stopping`);
        env.sendCommand(WARP_COMMAND);
      }
      if (skipped.length) return stop(false, `can't place: skipped ${skipped.map((k) => `${k} (${g.skipped[k]})`).join(", ")}`);
      g.task = "placer";
      return leaveFor(dist(env.pos(), NUCLEUS) > 30 && !model.nucWarpLocked ? "warp" : "start");
    }
    g.loopAt = 0;
    if (g.runTasks === undefined) g.runTasks = keys.length;
    // still by the loot spot (auto sell can take you anywhere): the warp would land a few blocks away
    const fromLoot = g.fromLoot && dist(env.pos(), NUCLEUS) <= LOOT_NEAR;
    g.fromLoot = false;
    // still by where the last area's task ended: legs straight from there are priced as from that area
    const lastEnd = g.lastDone && areaOf(g.lastDone).end;
    const fromKey = !fromLoot && lastEnd && dist(env.pos(), lastEnd) < AREA_END_NEAR ? g.lastDone : null;
    g.lastDone = null;
    if (predig(keys, fromKey)) return;
    // just set bal aside: planned the way the leave was weighed (bal by his respawn), or the plan can pick him again
    const aside = !!g.balAside;
    g.balAside = false;
    g.balWhy = "";
    const balBack = g.balResume && keys.includes("bal");
    g.balResume = false;
    const p = balBack ? planFrom(keys, false, true) : planFrom(keys, !fromLoot && (g.forceWarp || inJungleZone()), false, aside, fromLoot, fromKey, true);
    const l = p.leg;
    log("PLAN", `next ${p.next.key}${l.warp ? " via /warp nucleus" : fromLoot ? " direct from the loot spot" : " direct"} (direct ~${l.direct === Infinity ? "-" : l.direct.toFixed(1)}s${l.exitS ? ` with ${l.exitS.toFixed(1)}s for the guards' kick` : ""}, nucleus ~${l.viaNuc.toFixed(1)}s${l.forced ? ", warp forced" : ""}${l.waitS ? `, bal wait ~${l.waitS.toFixed(0)}s` : ""}); `
      + `order ${p.order.join(" > ")} ~${p.totalS.toFixed(0)}s; ${env.balTimer.describe()}${balNote(p)}${g.balWhy ? `; bal ${g.balWhy}` : ""}`);
    g.task = p.next.key;
    g.lastStep = null;
    g.planTotalS = p.totalS;
    g.planAt = Date.now();
    g.legFrom = l.warp ? NUCLEUS : env.pos();
    g.legTo = p.next.start;
    g.legDirect = !l.warp;
    // where the leg starts, for the per-area times: the warp spot, the loot spot, or anywhere else (not kept)
    g.legOrigin = l.warp ? "nuc" : fromLoot ? "loot" : dist(env.pos(), NUCLEUS) <= NUCLEUS_ARRIVAL ? "nuc" : fromKey;
    g.forceWarp = false;
    // straight out of the den: the guards teleport us out ~3s after the claim, the trip starts from where they put us
    if (!l.warp && l.exitS > 0) {
      g.kickFrom = env.pos();
      g.kickUntil = (g.claimedAt[fromKey] || Date.now()) + GOBLIN_KICK_MAX_MS;
      return enter("kickWait");
    }
    leaveFor(l.warp && !model.nucWarpLocked ? "warp" : "start");
  }

  // when he can be fought, there in `legS`: his next time round when others have likely killed him by then
  function balAt(legS) {
    const w = env.balTimer.missWindow && env.balTimer.missWindow();
    if (!w || Date.now() + legS * 1000 <= w.missAt) return env.balTimer.fightableAt();
    const cycle = w.nextAt - env.balTimer.fightableAt();
    let at = w.nextAt;
    while (cycle > 0 && at < Date.now()) at += cycle;
    return at;
  }

  // s until he's grown and the way to him from here, or null when nothing's known of him
  function balClock() {
    const st = env.balTimer.state();
    if (st !== "dead" && st !== "up") return null;
    const now = Date.now();
    const here = dist(env.pos(), areaOf("divan").end) < AREA_END_NEAR ? "divan" : null;
    const back = chooseLeg(model, env.pos(), areaOf("bal").start, "bal", here).seconds;
    const w = env.balTimer.missWindow && env.balTimer.missWindow();
    const left = (balAt(back) - now) / 1000;
    // grown a while ago with nothing heard since: no reason to drop anything (14:26:29: the contested window ran out
    // mid hunt, divan was left with 0 tools for a bal due 78s ago, dormant when we got there)
    const late = st === "up" ? env.balTimer.upForS() - env.balTimer.growS() : (now - env.balTimer.fightableAt()) / 1000;
    return { left, back, stale: late > BAL_STALE_S, go: left <= back + BAL_DIG_LEAD_S, missed: !!w && now + back * 1000 > w.missAt };
  }

  // dropped (a helper's menus, a pause) by a bal that's up and not likely killed meanwhile: back to him, whatever the
  // window says (11-25 15:21: 8s of supercraft, 14s from grown and 3s away, jungle went first)
  function balStillThere() {
    if (env.balTimer.state() !== "up" || dist(env.pos(), areaOf("bal").end) > AREA_END_NEAR) return false;
    const w = env.balTimer.missWindow && env.balTimer.missWindow();
    return !w || Date.now() <= w.missAt;
  }

  // only bal left and a while off: the time there'd be for the next run's tools, or null
  function predigPlan(keys, fromKey) {
    if (!env.divan || g.predigTried || keys.length !== 1 || keys[0] !== "bal" || !/^(dead|up)$/.test(env.balTimer.state())) return null;
    const have = env.divan.carried();
    if (have === null || have >= 4) return null;
    const a = areaOf("divan"), legS = chooseLeg(model, env.pos(), areaOf("bal").start, "bal", fromKey).seconds;
    // "likely killed" is a guess: 11-25 15:54 and 15:58 he was alive while we dug, ~90s more each. go and look instead
    const w = env.balTimer.missWindow && env.balTimer.missWindow();
    if (w && Date.now() + legS * 1000 > w.missAt) return null;
    const left = (balAt(legS) - Date.now()) / 1000;
    const must = g.forceWarp || inJungleZone();
    const leg = chooseLeg(model, env.pos(), a.start, "divan", fromKey);
    const warp = !model.nucWarpLocked && (must || leg.warp), there = must ? leg.viaNuc : leg.seconds;
    const back = chooseLeg(model, a.end, areaOf("bal").start, "bal", "divan").seconds;
    // the fight loadout comes off first and goes on again
    const dig = left - there - back - BAL_DIG_LEAD_S - (g.balLoadoutBack ? LOADOUT_TRIP_S : 0);
    return dig >= PREDIG_MIN_S ? { have, left, warp, there, back, dig } : null;
  }

  function predig(keys, fromKey) {
    const p = predigPlan(keys, fromKey);
    if (!p) return false;
    const { have, left, warp, there, back, dig } = p;
    log("PREDIG", `only bal left, fightable in ~${left.toFixed(0)}s: ~${dig.toFixed(0)}s to dig tools for the next run (there ~${there.toFixed(0)}s, back ~${back.toFixed(0)}s, ${have} carried)`);
    env.divan.digOnly(true);
    Object.assign(g, { task: "divan", predig: { have, at: Date.now(), until: Date.now() + (there + dig) * 1000, asked: 0 }, predigTried: true, lastStep: null, planTotalS: 0, planAt: Date.now(), legFrom: null, legDirect: false, forceWarp: false, lastDone: null });
    leaveFor(warp ? "warp" : "start");
    return true;
  }

  function endPredig(why) {
    const n = env.divan.carried();
    log("PREDIG", `over after ${((Date.now() - g.predig.at) / 1000).toFixed(0)}s: ${why}; ${g.predig.have} -> ${n} tool(s) carried`);
    clearDivanAsk();
    g.task = null;
    g.lastDone = "divan";
    enter("plan");
  }

  function clearDivanAsk() {
    if (!env.divan) return;
    env.divan.leave(null);
    env.divan.digOnly(false);
    g.predig = null;
    g.divanAsked = 0;
  }

  function predigTick(mod) {
    const p = g.predig;
    if (g.result) {
      const r = g.result;
      g.result = null;
      return endPredig(r.reason);
    }
    if (!mod.enabled() && g.live === 0) {
      if (!g.silentAt) g.silentAt = Date.now();
      if (Date.now() - g.silentAt > SILENT_END_MS) {
        g.silentAt = 0;
        endPredig("stopped without a result");
      }
      return;
    }
    g.silentAt = 0;
    const c = balClock();
    // stale: nothing heard of him since, so the hunt goes on for the time it was given (15:02: ended after 2s, 0 tools)
    if (!p.asked && (!c || (c.stale ? Date.now() >= p.until : c.go))) {
      p.asked = Date.now();
      env.divan.leave(c ? `Bal is fightable in ~${Math.max(0, c.left).toFixed(0)}s` : "nothing known of Bal any more");
    }
    if (p.asked && Date.now() - p.asked > DIVAN_LEAVE_MS) {
      g.expectAbort = true;
      mod.stop("the tool hunt didn't let go");
      endPredig("the tool hunt didn't let go");
    }
  }

  // divan's tool hunt, or goblin between the king and the den (the stench lasts 10 min, user): left for him when he'd
  // otherwise stand grown. once each a run
  function leaveForBal(key, mod) {
    if (g.leftFor && g.leftFor[key]) return false;
    if (!needed().includes("bal")) return false;
    if (key === "divan") {
      if (!env.divan || g.lastStep !== "detector") return false;
      const c = balClock(), have = env.divan.carried();
      if (!c || !c.go || c.missed || c.stale || have === null || have >= 4) return false;
      const rest = (4 - have) * TOOL_S + KEEPERS_S;
      if (rest - Math.max(0, c.left - c.back) < DIVAN_LEAVE_MIN_S) return false;
      g.leftFor = { ...g.leftFor, divan: true };
      g.divanAsked = Date.now();
      log("BAL", `fightable in ~${Math.max(0, c.left).toFixed(0)}s, ~${c.back.toFixed(0)}s away: leaving the tool hunt (~${rest.toFixed(0)}s to go, ${have} carried) for him`);
      env.divan.leave(`Bal is fightable in ~${Math.max(0, c.left).toFixed(0)}s`);
      return false;
    }
    if (key !== "goblin" || !/^(findDen|chooseRoute)$/.test(g.lastStep || "") || !g.arrivedAt) return false;
    const c = balClock();
    if (!c || !c.go || c.missed || c.stale) return false;
    g.leftFor = { ...g.leftFor, goblin: true };
    log("BAL", `fightable in ~${Math.max(0, c.left).toFixed(0)}s, ~${c.back.toFixed(0)}s away: to him before the Goblin Queen, the stench stays on`);
    g.expectAbort = true;
    mod.stop("Bal first, the stench stays on");
    g.task = null;
    g.lastDone = null;
    enter("plan");
    return true;
  }

  // bal set aside (or failed) after his fight loadout went on: 18:17 it stayed on through jungle, precursor and
  // goblin. swap back before going anywhere but bal
  function leaveFor(state) {
    if (!g.balLoadoutBack || g.task === "bal") return enter(state);
    g.afterLoadout = state;
    enter("loadoutBack");
  }

  // when the plan has us at bal against when he's fightable, and whether others are likely to have killed him by then
  function balNote(p) {
    const i = p.order.indexOf("bal");
    if (i < 0 || env.balTimer.state() === "unknown") return "";
    const l = p.legs[i], at = l.doneS - l.waitS - model.workS.bal;
    const f = (env.balTimer.fightableAt() - Date.now()) / 1000;
    return `, at bal in ~${at.toFixed(0)}s (fightable ${f > 0 ? `in ~${f.toFixed(0)}s` : "now"})${l.missed ? `, likely killed by others by then: next chance waited for` : ""}`;
  }

  // what's left of an area's wait before a straight leg out of it: goblin's from its claim to the guards' kick
  function kickLeftS(key) {
    if (!AREAS[key] || !AREAS[key].exitWaitS) return 0;
    const at = g.claimedAt[key] || 0;
    if (!at || (g.kickedAt || 0) >= at) return 0;
    return Math.max(0, AREAS[key].exitWaitS - (Date.now() - at) / 1000);
  }

  // priority: the plan between modules, with the window (bal first once he's in it, never next before)
  function planFrom(keys, forceWarp, balFirst = false, balByRespawn = false, directFirst = false, fromKey = null, priority = false) {
    const tasks = keys.map((k) => {
      const a = areaOf(k);
      const t = { key: k, start: a.start, end: a.end, workS: model.workS[k], nucAfter: !!AREAS[k].nucAfter, exitWaitS: AREAS[k].exitWaitS || 0 };
      if (k === "bal") {
        t.fightableAtS = (env.balTimer.fightableAt() - Date.now()) / 1000;
        const w = env.balTimer.missWindow && env.balTimer.missWindow();
        if (w) Object.assign(t, { missAtS: (w.missAt - Date.now()) / 1000, nextS: (w.nextAt - Date.now()) / 1000 });
      }
      return t;
    });
    const bal = tasks.find((t) => t.key === "bal");
    const balLegMs = !bal ? 0 : (directFirst ? lootLeg(model, env.pos(), bal).seconds
      : forceWarp ? chooseLeg(model, NUCLEUS, bal.start, "bal").viaNuc : chooseLeg(model, env.pos(), bal.start, "bal").seconds) * 1000;
    const fightableInMs = env.balTimer.fightableAt() - Date.now();
    const goneBeforeWeArrive = !!bal && bal.missAtS !== undefined && balLegMs / 1000 > bal.missAtS;
    const known = env.balTimer.state() === "up" || env.balTimer.state() === "dead";
    const inWindow = known && fightableInMs <= balLegMs + BAL_WINDOW_S * 1000;
    const balSoon = !goneBeforeWeArrive && (priority ? inWindow : balByRespawn ? env.balTimer.due(Math.max(BAL_LEAD_MS, balLegMs))
      : env.balTimer.state() === "up" || (env.balTimer.state() === "dead" && fightableInMs <= balLegMs + BAL_LEAD_MS));
    // further off than the window with something else to do: not next (31 trips 16:00-22:00 went, waited ~25s or left)
    const balNotFirst = priority && !!bal && known && !balSoon && !balFirst;
    if (priority && bal) g.balWhy = known ? (balSoon ? `fightable in ~${Math.max(0, fightableInMs / 1000).toFixed(0)}s, there in ~${(balLegMs / 1000).toFixed(0)}s: within the ${BAL_WINDOW_S}s window, bal first` : balNotFirst ? `fightable in ~${Math.max(0, fightableInMs / 1000).toFixed(0)}s, there in ~${(balLegMs / 1000).toFixed(0)}s: past the ${BAL_WINDOW_S}s window, not next` : "") : "";
    return plan({ model, pos: env.pos(), forceWarp, directFirst, tasks, balFirst: !!bal && (balFirst || balSoon), balNotFirst, fromKey, exitWaitS: fromKey ? kickLeftS(fromKey) : 0 });
  }

  // at bal before the fight, with a fresh reading of him: staying (bal first from his ledge) against leaving the way
  // the next plan would (warp, other crystals, back for him). leaving only pays when that plan doesn't start with bal
  // by bal's ledge: legs straight out of there are priced from his area (his learned `x@bal` times)
  function balHere() {
    const a = areaOf("bal");
    return dist(env.pos(), a.end) < AREA_END_NEAR ? "bal" : null;
  }

  // leaving prices straight legs from where we stand too, not only the warp: the King is ~60 from his ledge (11-22:
  // all 6 set-asides warped, "warp forced", goblin still in the order)
  function balRethink(mod) {
    const keys = needed();
    const stay = planFrom(keys, false, true);
    const here = balHere();
    const go = planFrom(keys, inJungleZone(), false, true, false, here);
    const left = Math.max(0, (env.balTimer.fightableAt() - Date.now()) / 1000);
    // seen, grown or nearly, and we're at his ledge: 11-23 20:23 a grown bal was left over "likely killed"
    // on the way as well (14:05:36: 3s into the trip, grown in 2s, left as "likely killed": he lived another 51s, then a
    // 61s wait for him)
    const near = here || chooseLeg(model, env.pos(), areaOf("bal").start, "bal", null).seconds <= BAL_NEAR_LEG_S;
    if (near && g.balSeenUp && env.balTimer.state() === "up" && left <= BAL_NEAR_S) {
      if (!g.balStayLogged) log("BAL", `fightable in ~${left.toFixed(0)}s and seen growing: staying (${env.balTimer.describe()})`);
      g.balStayLogged = true;
      return false;
    }
    if (go.next.key === "bal" || stay.totalS <= go.totalS) {
      if (!g.balStayLogged) log("BAL", `fightable in ~${left.toFixed(0)}s, staying: ~${stay.totalS.toFixed(0)}s vs ~${go.totalS.toFixed(0)}s leaving (${env.balTimer.describe()})`);
      g.balStayLogged = true;
      return false;
    }
    log("BAL", `fightable in ~${left.toFixed(0)}s (${env.balTimer.describe()}): doing the rest first, ~${go.totalS.toFixed(0)}s vs ~${stay.totalS.toFixed(0)}s staying`);
    g.expectAbort = true;
    mod.stop(`Bal is fightable in ~${left.toFixed(0)}s, doing the rest first`);
    g.forceWarp = false;
    g.lastDone = here;
    g.balAside = true;
    g.task = null;
    enter("plan");
    return true;
  }

  // only while a module runs: storing and selling open their own menus
  function closeProfile() {
    if (!screen || g.state !== "running") return;
    const title = screen.title();
    const name = title === null ? "" : title.replace(/§./g, "").trim();
    if (!PROFILE_SCREEN.test(name)) return void (g.profileAt = 0);
    if (!g.profileAt) g.profileAt = Date.now();
    if (Date.now() - g.profileAt < PROFILE_CLOSE_MS || g.profileClosedAt > Date.now() - 1000) return;
    g.profileClosedAt = Date.now();
    log("SCREEN", `closing "${name}" (a click landed on a player) during ${g.task}`);
    screen.close();
  }

  function inJungleZone() {
    const j = structurePoint(AREAS.jungle.scan);
    return !!j && dist(env.pos(), j) < JUNGLE_ZONE;
  }

  function newCycle() {
    return { at: Date.now(), cats: {}, failedMs: 0, failedN: 0, pausedMs: 0, pauseAt: 0, trips: tripTotals() };
  }

  function cycleRun(ev) {
    const c = g.cyc;
    if (!ev.ok) {
      c.failedMs += ev.totalMs || 0;
      c.failedN++;
      return;
    }
    for (const s of ev.steps || []) c.cats[cycleCat(s.name)] = (c.cats[cycleCat(s.name)] || 0) + s.ms;
  }

  function tripsSince(before) {
    const now = tripTotals();
    if (!now) return "";
    const b = before || { trips: 0, ms: {}, warps: 0, warpMs: 0, noRoute: 0 };
    const parts = Object.entries(now.ms).map(([k, ms]) => [k, ms - (b.ms[k] || 0)]).filter(([, ms]) => ms >= 50).sort((x, y) => y[1] - x[1]);
    const warps = now.warps - b.warps;
    const avg = warps ? `, ${warps} warp(s) avg ${((now.warpMs - b.warpMs) / warps / 1000).toFixed(2)}s` : "";
    return `; ${now.trips - b.trips} trip(s): ${parts.map(([k, ms]) => `${k} ${cycleSecs(ms)}`).join(", ") || "no time"}${avg}, ${now.noRoute - b.noRoute} no-route round(s)`;
  }

  function cycleLine(kind) {
    const c = g.cyc, now = Date.now();
    if (c.pauseAt) {
      c.pausedMs += now - c.pauseAt;
      c.pauseAt = now;
    }
    const wall = now - c.at;
    const work = Object.values(c.cats).reduce((a, b) => a + b, 0);
    const cats = Object.entries(c.cats).sort((x, y) => y[1] - x[1]).map(([k, ms]) => `${k} ${cycleSecs(ms)}`).join(", ");
    log("CYCLE", `${kind} ${g.runs + 1} in ${cycleSecs(wall)}: ${cats || "no module finished"}; failed or dropped ${cycleSecs(c.failedMs)} (${c.failedN}), between modules ${cycleSecs(wall - work - c.failedMs - c.pausedMs)}, paused ${cycleSecs(c.pausedMs)}${tripsSince(c.trips)}`);
  }

  function stop(ok, reason) {
    if (!g) return;
    clearDivanAsk();
    cycleLine("partial");
    const live = g.task && env.modules[g.task] && env.modules[g.task].enabled();
    if (g.state === "store") env.deposit.stop();
    g.expectAbort = true;
    if (live) env.modules[g.task].stop(reason);
    const secs = ((Date.now() - g.startedAt) / 1000).toFixed(1);
    log("END", `${ok ? "ok" : "stopped"} after ${secs}s: ${reason}; done ${Object.keys(g.done).join(", ") || "none"}`);
    env.say(ok ? `§a${reason} (${secs}s)` : `§c${reason}`);
    g = null;
    if (env.onStop) env.onStop(ok, reason);
  }

  // one task failed for good or for now: hopeless reasons skip it, others retry once from the nucleus
  function failed(reason) {
    const key = g.task;
    // a loot retry that fails never stops the loop: the next run starts as it would have
    if (key === "placer" && g.lootRetry) {
      log("LOOT", `loot retry ${g.lootRetry} failed: ${reason}`);
      g.lootRetry = 0;
      g.task = null;
      if (g.lootCheck) g.lootCheck.at = Date.now();
      return enter("plan");
    }
    g.attempts[key] = (g.attempts[key] || 0) + 1;
    if (key === "placer" && g.allIn && !/health/.test(reason)) return placed(`all five in, ${reason}`);
    if (key === "placer" && g.allIn) recordRun();
    if (key === "placer") return stop(false, `placing failed: ${reason}`);
    const doorWasShut = key === "jungle" && /crystal not earned yet/.test(reason);
    if ((HOPELESS.test(reason) && !doorWasShut) || g.attempts[key] >= MAX_ATTEMPTS) {
      g.skipped[key] = reason;
      // from where it gave up, as after a claim (11-17 23:29: a jungle skip stuck in the temple, goblin "direct" from
      // there found no way out of the temple zone, 40s and a failed goblin)
      g.forceWarp = true;
      log("SKIP", `${key} skipped after ${g.attempts[key]} attempt(s): ${reason}`);
      env.say(`§e${key} skipped: ${reason}`);
    } else {
      const a = areaOf(key);
      // travel stalled: trying again from the spot it stalled in failed every time (05:15 divan, 00:08 goblin), from
      // the nucleus it worked every time (bal 10:41 + 15:10, divan 15:06 + 15:21)
      const stall = TRAVEL_STALL.exec(reason);
      g.forceWarp = SPOT_STALL.test(reason) || (stall && Number(stall[1]) > STALL_NEAR) || Math.min(dist(env.pos(), a.start), dist(env.pos(), a.end)) > RETRY_WARP_DIST;
      log("RETRY", `${key} failed (${reason}), ${g.forceWarp ? "warping to the nucleus to retry" : "retrying from here"}`);
    }
    g.task = null;
    enter("plan");
  }

  // the safety cap: true when it acted (this tick is over)
  function overCap() {
    const now = Date.now();
    const inTask = g.task && g.taskAt && (g.state === "running" || g.state === "confirm");
    const ms = inTask ? now - g.taskAt : g.state === "plan" ? 0 : now - g.stateAt;
    if (ms <= MODULE_MAX_MS) return false;
    const what = inTask ? g.task : g.state;
    const mins = (ms / 60000).toFixed(1);
    log("CAP", `${what} has run ${mins} min (cap ${MODULE_MAX_MS / 60000} min): stopping it${g.lastStep ? ` (at ${g.lastStep})` : ""}`);
    if (env.notify) env.notify(`Nuc Run: ${what} ran ${mins} min, stopped it (safety cap)`);
    const mod = g.task && env.modules[g.task];
    g.expectAbort = true;
    if (mod && mod.enabled()) mod.stop(CAP_REASON);
    if (g.state === "store") env.deposit.stop();
    if (g.state === "sell") env.sell.cancel();
    g.capWarp = true;
    if (inTask && g.task !== "placer") {
      const key = g.task;
      g.skipped[key] = CAP_REASON;
      g.lateTried[key] = true;
      g.forceWarp = true;
      log("SKIP", `${key} skipped: ${CAP_REASON}, warping to the nucleus`);
      env.say(`§c${key} skipped: ${CAP_REASON}`);
      g.task = null;
      enter("plan");
      return true;
    }
    if (dist(env.pos(), NUCLEUS) > NUCLEUS_ARRIVAL) env.sendCommand(WARP_COMMAND);
    stop(false, `${what} ${CAP_REASON}`);
    return true;
  }

  function taskDone(key) {
    g.done[key] = true;
    g.forceWarp = !!AREAS[key].nucAfter;
    g.lastDone = key;
    g.warpWaitUntil = Date.now() + 100 + Math.random() * 150;
    g.task = null;
    enter("plan");
  }

  function claimSeen(key) {
    return (g.claimedAt[key] || 0) >= g.taskAt;
  }

  function onChat(line) {
    if (!g) return;
    const now = Date.now();
    if (CRYSTAL_FOUND.test(line)) g.foundLineAt = now;
    const name = CRYSTAL_NAME.exec(line);
    if (name && g.foundLineAt && now - g.foundLineAt < 2000) {
      const key = TASK_KEYS.find((k) => AREAS[k].crystal.toLowerCase() === name[1].toLowerCase());
      g.claimedAt[key] = now;
    }
    if (WARPING.test(line)) g.warpHeardAt = now;
    if (GOBLIN_KICKED.test(line)) g.kickedAt = now;
    if (WARP_LOCKED.test(line)) g.warpError = { at: now, locked: true, text: line };
    else if (WARP_REFUSED.test(line)) g.warpError = { at: now, locked: false, text: line };
  }

  // a module's runstat events (begin/step/end), tagged with the task key whose files raised them
  function onRunEvent(key, ev) {
    // bal's fight loadout went on (the loadout to go back to) or came off (0)
    if (key === "bal" && ev.type === "signal" && ev.loadout !== undefined) {
      if (g) g.balLoadoutBack = ev.loadout;
      return;
    }
    if (key === "placer" && ev.type === "signal" && ev.allIn) {
      if (g && g.task === "placer") g.allIn = true;
      return;
    }
    // his cube is there: a reading for the dud rule, but nothing to replan on
    if (key === "bal" && ev.type === "signal" && ev.bal === "present") {
      if (g && g.task === "bal") g.balRead = true;
      return;
    }
    if (key === "bal" && ev.type === "signal") {
      env.balTimer.onBalSignal(ev);
      if (g && g.task === "bal") {
        g.balRead = true;
        g.balRethink = true;
        g.balSeenUp = ev.bal === "grow" || (g.balSeenUp && ev.bal !== "dead" && ev.bal !== "dormant");
      }
      return;
    }
    if (key === "bal" && ev.type === "step") {
      env.balTimer.onBalStep(ev.step, g && g.balPrevStep);
      if (g) {
        if (ev.step === "fight" && g.balWaitAt && env.balTimer.shakeAt() > g.balWaitAt) env.balTimer.learnGrow(Date.now() - env.balTimer.shakeAt());
        g.balPrevStep = ev.step;
        // grow keeps the wait's start so learnGrow still measures from it
        g.balWaitAt = ev.step === "wait" ? Date.now() : ev.step === "grow" ? g.balWaitAt : 0;
        if (ev.step === "wait" && !g.balFirstWaitAt) g.balFirstWaitAt = Date.now();
        if (ev.step === "outside") g.balTrips++;
      }
    }
    if (!g || key !== g.task) return;
    if (key === "bal" && ev.type === "step") balIdle(ev.step);
    if (ev.type === "begin") g.live++;
    if (ev.type === "step") {
      if (g.lastStep && PREP_STEPS.test(g.lastStep) && !g.arrivedAt) {
        g.prepS += (Date.now() - g.legAt) / 1000;
        g.legAt = Date.now();
      }
      g.lastStep = ev.step;
      if (key === "bal" && ev.step === "fight") g.balFought = true;
      if (!TRAVEL_STEPS.test(ev.step) && !PREP_STEPS.test(ev.step) && !g.arrivedAt) {
        g.arrivedAt = Date.now();
        if (key === "bal") balArrival();
      }
    }
    if (ev.type !== "end") return;
    cycleRun(ev);
    g.live = Math.max(0, g.live - 1);
    const mod = env.modules[key];
    if (g.expectAbort) return;
    if (!ev.ok) return g.result = { ok: false, reason: ev.reason };
    // jungle's run hands over to its skip: only the skip's end finishes the task
    if (ev.title === mod.title) g.result = { ok: true, reason: ev.reason };
  }

  // time spent waiting on the ledge this bal run, the current stretch included
  function balIdle(step) {
    const now = Date.now();
    if (g.balIdleAt) g.balIdleS += (now - g.balIdleAt) / 1000;
    g.balIdleAt = step && BAL_IDLE_STEPS.test(step) ? now : 0;
  }

  // how close the timer had it: on the ledge against when the plan expected him fightable (and when he's due now)
  function balArrival() {
    if (!g.balAimAt) return;
    const off = (Date.now() - g.balAimAt) / 1000, now = (env.balTimer.fightableAt() - Date.now()) / 1000;
    log("BAL", `on the ledge ${Math.abs(off).toFixed(0)}s ${off <= 0 ? "before" : "after"} he was expected fightable, now ${now > 0 ? `fightable in ~${now.toFixed(0)}s` : "fightable"} (${env.balTimer.describe()}${env.balTimer.contested() ? ", contested" : ""})`);
  }

  function learn(key) {
    const now = Date.now();
    const arrived = g.arrivedAt || now;
    const legS = (arrived - g.legAt) / 1000;
    const d = g.legFrom && g.legTo ? dist(g.legFrom, g.legTo) : 0;
    if (d > 30 && legS > model.overheadS + 1) {
      const v = Math.max(4, Math.min(40, d / (legS - model.overheadS)));
      model.speed += (v - model.speed) * EMA;
    }
    let idle = 0;
    if (key === "bal") {
      balIdle(null);
      idle = g.balIdleS;
    }
    const work = (now - arrived) / 1000 + g.prepS - idle;
    if (work > 1 && work < 300) model.workS[key] += (work - model.workS[key]) * EMA;
    let legNote = "";
    if (g.legOrigin && g.legTo && g.arrivedAt && legS > 0.5 && legS < 120) {
      const id = `${key}@${g.legOrigin}`, old = model.legs[id];
      const area = g.legOrigin !== "nuc" && g.legOrigin !== "loot";
      const same = old && dist(old.to, g.legTo) < LEG_SAME_TO && (!area || (old.from && g.legFrom && dist(old.from, g.legFrom) < LEG_SAME_TO));
      const s = same ? old.s + (legS - old.s) * EMA : legS;
      model.legs[id] = { s, to: { x: g.legTo.x, y: g.legTo.y, z: g.legTo.z }, from: g.legFrom ? { x: g.legFrom.x, y: g.legFrom.y, z: g.legFrom.z } : null };
      legNote = `, from the ${g.legOrigin === "nuc" ? "warp spot" : g.legOrigin === "loot" ? "loot spot" : `end of ${g.legOrigin}`} ~${s.toFixed(1)}s`;
    }
    log("LEARN", `${key}: leg ${legS.toFixed(1)}s over ${d.toFixed(0)} blocks, work ${work.toFixed(1)}s${idle ? ` (+${idle.toFixed(1)}s waiting on him, not counted)` : ""}; speed now ${model.speed.toFixed(1)} b/s, ${key} work ~${model.workS[key].toFixed(1)}s${legNote}`);
    saveModel();
  }

  const STATES = {
    plan() {
      nextStep();
    },

    warp() {
      if (Date.now() < g.warpWaitUntil) {
        g.stateTicks = 0;
        g.stateAt = Date.now();
        return;
      }
      if (g.stateTicks === 1) {
        if (dist(env.pos(), NUCLEUS) <= NUCLEUS_ARRIVAL) {
          log("WARP", `already at the nucleus, no /${WARP_COMMAND}`);
          g.warpTries = 0;
          return enter("start");
        }
        g.warpAt = Date.now();
        g.warpHeardAt = 0;
        g.warpError = null;
        g.warpHp = env.health ? env.health() : null;
        log("WARP", `/${WARP_COMMAND} from ${fmt(env.pos())}`);
        env.sendCommand(WARP_COMMAND);
        return;
      }
      if (dist(env.pos(), NUCLEUS) <= NUCLEUS_ARRIVAL && env.onGround()) {
        const s = (Date.now() - g.warpAt) / 1000;
        // command to standing at the nucleus, server lag included (that's the point)
        model.nucWarpS = model.nucWarpS * (1 - EMA) + Math.max(1, s) * EMA;
        saveModel();
        log("WARP", `at the nucleus after ${s.toFixed(2)}s (estimate now ${model.nucWarpS.toFixed(1)}s)`);
        g.warpTries = 0;
        g.hurtWarps = 0;
        return enter("start");
      }
      const err = g.warpError;
      if (err && err.at >= g.warpAt) {
        g.warpError = null;
        if (err.locked) {
          model.nucWarpLocked = true;
          log("WARN", `/${WARP_COMMAND} isn't unlocked ("${err.text}"): every leg walks this session, starting ${g.task} from ${fmt(env.pos())}`);
          env.say("§e/warp nucleus isn't unlocked, walking every leg");
          g.warpTries = 0;
          return enter("start");
        }
        return retryWarp(`refused ("${err.text}")`, WARP_REFUSED_WAIT_MS);
      }
      if (!g.warpHeardAt && elapsed() > WARP_UNHEARD_MS) return retryWarp(`got no "Warping..." in ${WARP_UNHEARD_MS / 1000}s`, 0);
      const lost = g.warpHp === null || g.warpHp === undefined ? 0 : g.warpHp - env.health();
      if (lost >= WARP_HURT_HP && elapsed() > WARP_HURT_MS && (g.hurtWarps || 0) < WARP_HURT_MAX) {
        g.hurtWarps = (g.hurtWarps || 0) + 1;
        log("WARN", `/${WARP_COMMAND} hasn't moved us and we've lost ${lost.toFixed(1)} hp, again now (${g.hurtWarps}/${WARP_HURT_MAX})`);
        g.warpWaitUntil = 0;
        return enter("warp");
      }
      if (elapsed() > WARP_TIMEOUT_MS) return retryWarp(`didn't land in ${WARP_TIMEOUT_MS / 1000}s`, 0);
    },

    kickWait() {
      const moved = g.kickFrom && dist(env.pos(), g.kickFrom) > GOBLIN_KICK_MOVE;
      const kicked = (g.kickedAt || 0) >= g.stateAt;
      if (!moved && !kicked && Date.now() < g.kickUntil) return;
      log("PLAN", moved || kicked ? `the guards put us at ${fmt(env.pos())} after ${((Date.now() - g.stateAt) / 1000).toFixed(1)}s: on to ${g.task} from here` : `no kick by ${GOBLIN_KICK_MAX_MS / 1000}s after the claim: on to ${g.task} from here`);
      g.kickFrom = null;
      leaveFor("start");
    },

    loadoutBack() {
      const n = g.balLoadoutBack;
      if (g.stateTicks === 1) {
        log("LOADOUT", `Bal's fight loadout is still on: back to loadout ${n} before ${g.task}`);
        env.loadout.reset();
      }
      const res = env.loadout.tick(n);
      if (!res && elapsed() < LOADOUT_BACK_MS) return;
      if (!res) env.loadout.reset();
      log("LOADOUT", res ? res.why : `loadout ${n} didn't finish in ${LOADOUT_BACK_MS / 1000}s, carrying on in the fight loadout`);
      if (res && !res.ok) env.say(`§e${res.why}, carrying on in Bal's fight loadout`);
      g.balLoadoutBack = 0;
      enter(g.afterLoadout);
    },

    helperItem() {
      const res = env.helperItem.tick();
      if (!res && elapsed() < HELPER_ITEM_MS) return;
      if (!res) env.helperItem.reset();
      log("HELPER", res ? res.why : `helper item swap didn't finish in ${HELPER_ITEM_MS / 1000}s, starting ${g.task} anyway`);
      if (res && !res.ok) env.say(`§e${res.why}`);
      enter("start");
    },

    // listed items into their /ec pages and /bp slots between runs, before the sell so none of them get sold
    store() {
      if (g.stateTicks === 1) {
        log("STORE", "putting junk and save items into storage");
        if (!env.deposit.begin()) {
          log("STORE", "no junk or save items in the inventory");
          return afterStore();
        }
        return;
      }
      const res = env.deposit.tick();
      if (!res) return;
      env.deposit.stop();
      log("STORE", `done after ${(elapsed() / 1000).toFixed(1)}s`);
      if (res.left.length) env.say(`§eno room left in storage, kept ${res.left.join(", ")} in your inventory`);
      for (const e of res.errors) env.say(`§estoring: ${e}`);
      afterStore();
    },

    // polinex's auto sell helper between runs: the macro sits in its HELPER state while it sells
    sell() {
      if (g.stateTicks === 1) {
        g.sellSeen = false;
        log("SELL", "asking polinex's auto sell helper to run");
        env.sell.request();
        return;
      }
      if (env.sell.busy()) {
        if (!g.sellSeen) log("SELL", "auto sell running");
        g.sellSeen = true;
        return;
      }
      if (g.sellSeen) {
        log("SELL", `auto sell done after ${(elapsed() / 1000).toFixed(1)}s, starting the next run`);
        return enter("plan");
      }
      if (elapsed() < SELL_START_MS) return;
      env.sell.cancel();
      log("WARN", `auto sell didn't start in ${SELL_START_MS / 1000}s (is it set up in polinex?), starting the next run`);
      enter("plan");
    },

    confirm() {
      const key = g.task;
      const tab = tabCached();
      const shown = !!tab && (tab[key] === "found" || tab[key] === "placed");
      if (claimSeen(key) || shown) {
        log("CONFIRM", `${key} ${claimSeen(key) ? "chat" : "tab"}: crystal found`);
        return taskDone(key);
      }
      if (elapsed() < CONFIRM_MS) return;
      if (!tab) {
        log("WARN", `${key}: no crystal widget in the tab list to confirm the claim with, counting it done`);
        return taskDone(key);
      }
      log("CONFIRM", `${key} not confirmed after ${CONFIRM_MS / 1000}s`);
      failed("claim not confirmed: no crystal line in chat and the tab list doesn't show it found");
    },

    start() {
      // the helper item slot holds the grappling hook for jungle, the wither cloak for bal: put the right one in first
      const helperFor = `${g.task}@${g.planAt}`;
      if (env.helperItem && g.helperFor !== helperFor) {
        g.helperFor = helperFor;
        if (env.helperItem.begin(g.task)) return enter("helperItem");
      }
      const mod = env.modules[g.task];
      g.result = null;
      g.live = 0;
      g.lastStep = null;
      g.arrivedAt = 0;
      g.expectAbort = false;
      g.taskAt = Date.now();
      g.legAt = g.taskAt;
      g.prepS = 0;
      g.balRead = false;
      g.balRethink = false;
      Object.assign(g, { balTrips: 0, balFirstWaitAt: 0, balSeenUp: false, legMark: null });
      g.balStayLogged = false;
      g.balFought = false;
      g.balIdleS = 0;
      g.balIdleAt = 0;
      g.balAimAt = g.task === "bal" && env.balTimer.state() !== "unknown" ? env.balTimer.fightableAt() : 0;
      if (g.task === "placer") g.legFrom = null;
      log("START", `${g.task} from ${fmt(env.pos())}`);
      env.say(`§f${g.task}`);
      if (g.task === "placer" && env.placer) env.placer.lootOnly(!!g.allIn || !!g.lootRetry, g.lootRetry || 0);
      mod.start();
      enter("running");
    },

    running() {
      const key = g.task;
      const mod = env.modules[key];
      if (g.predig) return predigTick(mod);
      if (g.result) {
        const r = g.result;
        g.result = null;
        const asked = key === "divan" && g.divanAsked;
        if (asked) clearDivanAsk();
        if (!r.ok && asked && /^Bal is fightable/.test(r.reason)) {
          log("BAL", `divan left for him: ${r.reason}`);
          g.task = null;
          g.lastDone = "divan";
          return enter("plan");
        }
        if (key === "placer" && g.lootRetry) {
          log("LOOT", `loot retry ${g.lootRetry}: ${r.reason}`);
          g.lootRetry = 0;
          g.task = null;
          if (g.lootCheck) g.lootCheck.at = Date.now();
          return enter("plan");
        }
        if (!r.ok) return failed(r.reason);
        log("DONE", `${key}: ${r.reason}`);
        g.taskS[key] = (Date.now() - g.taskAt) / 1000;
        if (key === "placer") return placed(r.reason);
        learn(key);
        if (CLAIM_PROVEN.test(r.reason) || claimSeen(key)) return taskDone(key);
        log("CONFIRM", `${key}: "${r.reason}" doesn't prove the claim, checking chat and the tab list`);
        return enter("confirm");
      }
      if (!mod.enabled() && g.live === 0) {
        if (!g.silentAt) g.silentAt = Date.now();
        if (Date.now() - g.silentAt > SILENT_END_MS) {
          g.silentAt = 0;
          return failed(`${key} stopped without a result (it said why in chat)`);
        }
      } else g.silentAt = 0;
      if (leaveForBal(key, mod)) return;
      if (legStuck(key, mod)) return;
      // on the way to bal or waiting on him with other crystals left: every reading of him (and the no-reading
      // fallback) replans. never mid loadout swap: its menu may be open, the reading waits for the wait step
      const balFightOn = g.balFought && env.balTimer.state() === "up";
      // nothing else left: the wait goes into the next run's tools
      if (key === "bal" && !balFightOn && g.balRead && BAL_RETHINK_STEPS.test(g.lastStep || "") && predigPlan(needed(), balHere())) {
        log("PREDIG", "leaving his ledge for it");
        g.expectAbort = true;
        mod.stop("digging the next run's tools while he's away");
        g.lastDone = balHere();
        g.task = null;
        return enter("plan");
      }
      if (key === "bal" && !balFightOn && BAL_RETHINK_STEPS.test(g.lastStep || "") && needed().some((k) => k !== "bal")) {
        const dudMs = g.balFirstWaitAt ? Date.now() - g.balFirstWaitAt : 0;
        const tripped = g.lastStep === "wait" && g.balTrips >= BAL_DUD_TRIPS && dudMs > BAL_DUD_MIN_MS;
        if (!g.balRead && /^(wait|outside)$/.test(g.lastStep || "") && (tripped || dudMs > BAL_DUD_MS)) {
          log("BAL", `nothing of him after ${g.balTrips} trip(s) and ${(dudMs / 1000).toFixed(0)}s`);
          // counted from now, or a long wait has him due again already and we'd stay
          env.balTimer.dormantSince(Date.now() - BAL_DUD_AGO_MS);
          g.balRead = true;
          g.balRethink = true;
        }
        if (g.balRethink) {
          g.balRethink = false;
          if (balRethink(mod)) return;
        }
      }
    },
  };

  function legStuck(key, mod) {
    if (!g.legDirect || g.arrivedAt || model.nucWarpLocked || g.stuckWarped[key] || !LEG_TRAVEL.test(g.lastStep || "")) return false;
    const p = env.pos(), now = Date.now();
    if (!g.legMark || dist(p, g.legMark.p) > LEG_STUCK_MOVE) {
      g.legMark = { p: { ...p }, at: now };
      return false;
    }
    if (now - g.legMark.at < LEG_STUCK_MS || dist(p, NUCLEUS) < 30 || !g.legTo || dist(p, g.legTo) < LEG_STUCK_FAR) return false;
    g.stuckWarped[key] = true;
    // the next runs went straight again on the learned ~2.9s and stood 3.5s every time (19:09-19:28 bal -> goblin, 5
    // runs): that leg goes by the nucleus for a while, then gets one more try
    const area = g.legOrigin && g.legOrigin !== "nuc" && g.legOrigin !== "loot";
    if (area) model.noDirect[`${key}@${g.legOrigin}`] = now + NO_DIRECT_MS;
    log("STUCK", `${key}: ${((now - g.legMark.at) / 1000).toFixed(1)}s stood at ${fmt(p)} with ${dist(p, g.legTo).toFixed(0)} to go, warping to the nucleus for it${area ? ` (${g.legOrigin} -> ${key} by the nucleus for ${NO_DIRECT_MS / 60000} min)` : ""}`);
    g.expectAbort = true;
    mod.stop("no way there from here, going by the nucleus");
    g.forceWarp = true;
    g.lastDone = null;
    g.task = null;
    enter("plan");
    return true;
  }

  function retryWarp(why, waitMs) {
    if (++g.warpTries > WARP_RETRIES) {
      log("WARN", `/${WARP_COMMAND} ${why}, giving up on it: starting ${g.task} from ${fmt(env.pos())}`);
      g.warpTries = 0;
      return enter("start");
    }
    log("WARN", `/${WARP_COMMAND} ${why}, again (${g.warpTries}/${WARP_RETRIES})`);
    g.warpWaitUntil = Date.now() + waitMs;
    enter("warp");
  }

  function placed(reason) {
    recordRun();
    cycleLine("done");
    g.cyc = newCycle();
    log("LOOP", `placed (${reason}); done ${Object.keys(g.done).join(", ") || "none"}; starting the next run`);
    g.done = {};
    g.attempts = {};
    g.deaths = {};
    g.lateTried = {};
    g.stuckWarped = {};
    g.leftFor = {};
    g.predigTried = false;
    g.allIn = false;
    g.forceWarp = false;
    g.tabLogged = false;
    g.runs++;
    // session limit: stop here, as the loop ends, before the next one starts
    const over = env.sessionOver ? env.sessionOver() : null;
    if (over) return stop(true, over);
    g.runStartedAt = Date.now();
    g.runTasks = undefined;
    g.taskS = {};
    g.loopAt = Date.now();
    g.stalePlaced = true;
    g.placedAt = g.loopAt;
    g.lootCheck = { at: g.loopAt, tries: 0 };
    g.fromLoot = true;
    g.task = null;
    const every = env.betweenEvery ? Math.round(env.betweenEvery()) : 0;
    const store = !!env.deposit && env.deposit.on();
    const sell = !!env.sell && env.sell.on();
    const free = env.freeSlots ? env.freeSlots() : Infinity;
    const low = free < LOOT_FREE_SLOTS;
    if (low && !store && !g.lowWarned) {
      g.lowWarned = true;
      env.say(`§eonly ${free} free inventory slot${free === 1 ? "" : "s"} and Store Items is off: the next loot may not fit`);
    }
    // storing jumps the timer when the next loot wouldn't fit; the sell keeps its own count
    if (low && store && (every <= 0 || g.sinceBetween + 1 < every)) {
      if (every > 0) g.sinceBetween++;
      log("BETWEEN", `only ${free} free inventory slots, storing items now`);
      g.sellDue = false;
      return enter("store");
    }
    if (every <= 0 || (!store && !sell)) return enter("plan");
    const what = [store && "store items", sell && "auto sell"].filter(Boolean).join(" + ");
    if (++g.sinceBetween < every) {
      const more = every - g.sinceBetween;
      log("BETWEEN", `${what} after ${more} more run${more === 1 ? "" : "s"}`);
      return enter("plan");
    }
    g.sinceBetween = 0;
    g.sellDue = sell;
    enter(store ? "store" : "sell");
  }

  function afterStore() {
    const free = env.freeSlots ? env.freeSlots() : Infinity;
    if (free < LOOT_FREE_SLOTS) env.say(`§eonly ${free} free inventory slot${free === 1 ? "" : "s"} after storing: the next loot may not fit`);
    enter(g.sellDue ? "sell" : "plan");
  }

  return {
    start() {
      if (g) return;
      if (!env.inHollows()) {
        env.say("§cnot in the Crystal Hollows");
        if (env.onStop) env.onStop(false);
        return;
      }
      g = { state: null, stateAt: 0, stateTicks: 0, startedAt: Date.now(), task: null, done: {}, skipped: {}, attempts: {}, forceWarp: false,
        live: 0, result: null, expectAbort: false, warpTries: 0, runs: 0, runStartedAt: Date.now(), runTasks: undefined, taskS: {}, planTotalS: 0, planAt: 0, loopAt: 0, balPrevStep: null, balWaitAt: 0, silentAt: 0,
        deaths: {}, lateTried: {}, stuckWarped: {}, sinceBetween: 0, sellDue: false, claimedAt: {}, foundLineAt: 0, warpAt: 0, warpHeardAt: 0, warpError: null, warpWaitUntil: 0, outAt: 0, cyc: newCycle() };
      log("BEGIN", `model: speed ${model.speed.toFixed(1)} b/s, leg overhead ${model.overheadS}s, nucleus warp ${model.nucWarpS.toFixed(1)}s, work ${JSON.stringify(model.workS)}`);
      clearDivanAsk();
      enter("plan");
    },

    stop: (reason) => stop(false, reason),

    // failsafe pause / death / world change: drop the module's run; resume() starts the same task again
    interrupt(reason) {
      if (!g) return;
      if (reason === "died" && g.task && g.task !== "placer") g.deaths[g.task] = (g.deaths[g.task] || 0) + 1;
      if (env.divan) clearDivanAsk();
      log("PAUSE", `${reason}${g.task ? `, dropping ${g.task}` : ""}`);
      if (g.task && env.modules[g.task] && env.modules[g.task].enabled()) {
        g.expectAbort = true;
        env.modules[g.task].stop(reason);
      }
      // storing is left for the next due run, the menu it had open is closed
      if (g.state === "store") env.deposit.stop();
      if (!g.cyc.pauseAt) g.cyc.pauseAt = Date.now();
      g.paused = true;
    },

    resume() {
      if (!g || !g.paused) return;
      g.paused = false;
      if (g.cyc.pauseAt) {
        g.cyc.pausedMs += Date.now() - g.cyc.pauseAt;
        g.cyc.pauseAt = 0;
      }
      const key = g.task;
      if (key && (g.deaths[key] || 0) >= MAX_DEATHS) {
        g.skipped[key] = `died ${g.deaths[key]} times`;
        log("SKIP", `${key} skipped: ${g.skipped[key]}`);
        env.say(`§e${key} skipped: ${g.skipped[key]}`);
      }
      g.balResume = key === "bal" && balStillThere();
      log("RESUME", g.task ? `starting ${g.task} again` : "planning");
      g.task = null;
      enter("plan");
    },

    tick() {
      if (!g || g.paused) return;
      if (!env.inHollows() && !(g.state === "sell" && env.sell.busy())) {
        if (!g.outAt) g.outAt = Date.now();
        if (Date.now() - g.outAt > OUT_OF_HOLLOWS_MS) return stop(false, "left the Crystal Hollows");
        return;
      }
      g.outAt = 0;
      closeProfile();
      g.stateTicks++;
      if (overCap()) return;
      STATES[g.state]();
    },

    onRunEvent,
    onChat,
    running: () => !!g,
    // the module that may be moving us now
    moving: () => (g && !g.paused && g.task && env.modules[g.task] && env.modules[g.task].enabled() ? { task: g.task, step: g.lastStep } : null),

    hud() {
      if (!g) return null;
      const left = needed();
      return `${g.task || "planning"} · ${g.lastStep || g.state} · ${left.length} left · ${env.balTimer.describe()} · run ${g.runs + 1}`;
    },

    // everything the hud panel draws; null while stopped
    status() {
      if (!g) return null;
      const now = Date.now();
      const tab = tabCached() || {};
      const crystals = TASK_KEYS.map((k) => {
        let state = "left";
        if (g.task === k) state = "current";
        else if (g.done[k]) state = "done";
        else if (g.skipped[k]) state = "skipped";
        else if (tab[k] === "found" || tab[k] === "placed") state = tab[k];
        return { key: k, crystal: AREAS[k].crystal, state, seconds: g.taskS[k], reason: g.skipped[k] };
      });
      const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
      return {
        task: g.task,
        // on bal and its rethink chose to wait there (nothing else gets done until he's fought)
        balStaying: g.task === "bal" && !!g.balStayLogged,
        step: g.lastStep || g.state,
        taskS: g.task && g.taskAt ? (now - g.taskAt) / 1000 : 0,
        crystals,
        bal: { state: env.balTimer.state(), text: env.balTimer.describe(), upS: env.balTimer.upForS(), growLeftS: env.balTimer.growLeftS(), growS: env.balTimer.growS(), leftS: env.balTimer.respawnLeftS() },
        run: g.runs + 1,
        runS: (now - g.runStartedAt) / 1000,
        etaS: g.planAt ? Math.max(0, g.planTotalS - (now - g.planAt) / 1000) : 0,
        session: { runs: session.runTimes.length, avgS: avg(session.runTimes), bestS: session.runTimes.length ? Math.min(...session.runTimes) : 0 },
        allTime: { runs: allTime.count, avgS: allTime.count ? allTime.totalS / allTime.count : 0, bestS: allTime.bestS },
      };
    },
  };
};

module.exports.AREAS = AREAS;
module.exports.NUCLEUS = NUCLEUS;
