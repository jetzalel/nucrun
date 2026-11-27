// governor dry run: fake modules that "travel" to their area and finish after a while, a fake clock, the real
// governor/planner/bal timer. usage: node dev/governor_dry.js <scenario> (see SCENARIOS at the bottom);
// `mount` loads the built nuc_run/ folder with stub polinex globals instead
const fakePolinex = require("./fake_polinex");
const path = require("path");
const fs = require("fs");

const repo = path.join(__dirname, "..");
let now = 1_000_000;
let profileClosed = false;
Date.now = () => now;

const createGovernor = require(path.join(repo, "src/governor/governor.js"));
const createBalTimer = require(path.join(repo, "src/governor/baltimer.js"));

const NUC = { x: 513.5, y: 106, z: 526.5 };
const LOBBY = [
  { name: "Jungle Temple", x: 300, y: 110, z: 300 },
  { name: "Precursor City", x: 720, y: 110, z: 720 },
  { name: "Mines of Divan", x: 690, y: 95, z: 330 },
  { name: "King Yolkar", x: 320, y: 120, z: 700 },
  { name: "Goblin Queen", x: 350, y: 115, z: 760 },
  { name: "Bal", x: 690, y: 45, z: 670 },
];
const AREA = { jungle: LOBBY[0], precursor: LOBBY[1], divan: LOBBY[2], goblin: LOBBY[4], bal: LOBBY[5], placer: NUC };
const SPEED = 14;
const dist3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

function run(scenario) {
  const out = [];
  let looped = false, restarted = false, loops = 0;
  const log = (k, m) => { if (k === "LOOP") { looped = true; restarted = false; loops++; } if (looped && k === "START") restarted = true; out.push(`${((now - 1_000_000) / 1000).toFixed(1)}s [GOV] ${k} ${m}`); };
  let pos = { ...NUC };
  let tab = [];
  let tabAt = 0;
  let lootNudged = false;
  let deaths = 0, deathAt = 0;
  const WIDGET = ["Crystals:", " Jade: ✖ Not Found", " Amber: ✖ Not Found", " Amethyst: ✖ Not Found", " Sapphire: ✖ Not Found", " Topaz: ✖ Not Found"];
  const timer = createBalTimer(log);
  const store = {};
  const chatQ = [];
  let gov = null;
  let hurtAt = 0;
  const emit = (key, ev) => gov.onRunEvent(key, ev);

  // a fake module: travels at SPEED to its area, works `work` seconds, ends ok (or as the scenario says)
  function fakeModule(key, title, work) {
    let live = null;
    return {
      title,
      start() {
        const start = now;
        const d = Math.hypot(pos.x - AREA[key].x, pos.y - AREA[key].y, pos.z - AREA[key].z);
        live = { key, start, arriveAt: start + (2 + d / SPEED) * 1000, work, step: null };
        emit(key, { type: "begin", title });
        // divan taking its tools out of storage for 6s before it sets off
        live.step = scenario === "divanfetch" && key === "divan" ? "fetch" : "travel";
        emit(key, { type: "step", title, step: live.step });
      },
      stop() {
        if (!live) return;
        live = null;
        if (key === "bal") fakeModule.leftOnce = true;
        emit(key, { type: "end", title, ok: false, reason: "toggled off" });
      },
      enabled: () => !!live,
      tick() {
        if (!live) return;
        // stuckbal: Bal never comes, the run waits forever (11-23 video, 28 min); stuckgoblin: goblin never ends
        if ((scenario === "stuckgoblin" && key === "goblin" && live.step === "work")) return;
        if (live.step === "fetch" && now - live.start >= 6000) {
          live.arriveAt += 6000;
          live.step = "travel";
          emit(key, { type: "step", title, step: "travel" });
        }
        // on the way: a straight line. stuckleg: the first straight leg to precursor has no route and stands where it is
        if (live.step === "travel" && !live.from) live.from = { ...pos, at: now };
        const noRoute = scenario === "stuckleg" && key === "precursor" && dist3(live.from, NUC) > 30;
        if (noRoute) return;
        if (live.step === "travel" && now < live.arriveAt && key !== "placer") {
          const f = Math.min(1, (now - live.from.at) / Math.max(1, live.arriveAt - live.from.at)), to = AREA[key];
          pos = { x: live.from.x + (to.x - live.from.x) * f, y: live.from.y + (to.y - live.from.y) * f, z: live.from.z + (to.z - live.from.z) * f };
        }
        if (live.step === "travel" && now >= live.arriveAt) {
          pos = { ...AREA[key] };
          live.step = key === "bal" ? "wait" : "work";
          live.workAt = now;
          // balshrinkloadout / balloadout: the fight loadout goes on as he lands on the ledge
          if (key === "bal" && (scenario === "balshrinkloadout" || scenario === "balloadout")) emit(key, { type: "signal", title, loadout: 1 });
          emit(key, { type: "step", title, step: live.step });
        }
        // balgrow: he starts growing 5s into the wait and takes 26s (one size a second), past the old 15s cutoff
        if (scenario === "balgrow" && key === "bal" && live.step === "wait" && !live.fought) {
          if (now - live.workAt < 5000) return;
          live.step = "grow";
          emit(key, { type: "step", title, step: "grow" });
          return;
        }
        // baltravel: his shrinking cube loads while we're still on the way: turn around before the ledge
        if (scenario === "baltravel" && key === "bal" && live.step === "travel" && !fakeModule.balRead && now - live.start >= 1000) {
          fakeModule.balRead = true;
          emit(key, { type: "signal", title, bal: "dead", size: 20, killAt: now - 6000 });
        }
        // balshrink: someone killed him 10s before we got there; baldormantsig: he's dormant on arrival
        if ((scenario === "balshrink" || scenario === "predigledge" || scenario === "balshrinkloadout" || scenario === "baldormantsig") && key === "bal" && live.step === "wait" && !fakeModule.balRead) {
          fakeModule.balRead = true;
          emit(key, scenario !== "baldormantsig" ? { type: "signal", title, bal: "dead", size: 16, killAt: now - 10000 }
            : { type: "signal", title, bal: "dormant", killBy: now - 25000 });
        }
        if (key === "bal" && live.step === "grow") {
          const size = Math.min(26, Math.floor((now - live.workAt - 5000) / 1000) + 1);
          if (size !== live.size) {
            live.size = size;
            emit(key, { type: "signal", title, bal: "grow", size, startAt: live.workAt + 5000, fullAt: live.workAt + 5000 + 25000 });
          }
          if (now - live.workAt < 31000) return;
          live.step = "fight";
          live.fought = true;
          live.workAt = now;
          emit(key, { type: "step", title, step: "fight" });
          return;
        }
        // baldormant: no reading of him at all; two hole trips, 25s and 60s in, 10s each, and still nothing
        if (scenario === "baldormant" && key === "bal" && !fakeModule.tripped && (live.step === "wait" || live.step === "outside")) {
          const t = now - live.workAt, want = (t >= 25000 && t < 35000) || (t >= 60000 && t < 70000) ? "outside" : "wait";
          if (live.step !== want) { live.step = want; emit(key, { type: "step", title, step: want }); }
          if (t >= 75000) fakeModule.tripped = true;
          if (live.step === "outside") return;
        }
        // balpresent: his cube is found on a long hole trip with a flat hp (one "present", no phase), back on the
        // ledge 60s in, then fought (11-25 22:45, 22:48: left as a dud on getting back)
        if (scenario === "balpresent" && key === "bal" && !live.fought && (live.step === "wait" || live.step === "outside")) {
          const t = now - live.workAt, want = t >= 15000 && t < 60000 ? "outside" : "wait";
          if (t >= 50000 && !fakeModule.presentSent && !process.env.NOPRESENT) {
            fakeModule.presentSent = true;
            emit(key, { type: "signal", title, bal: "present" });
          }
          if (live.step !== want) { live.step = want; emit(key, { type: "step", title, step: want }); }
          if (t < 66000) return;
          live.step = "fight";
          live.fought = true;
          live.workAt = now;
          emit(key, { type: "step", title, step: "fight" });
          return;
        }
        // balgrown: he's nearly full when his first reading comes
        if (scenario === "balgrown" && key === "bal" && live.step === "wait" && !fakeModule.balRead) {
          fakeModule.balRead = true;
          emit(key, { type: "signal", title, bal: "grow", size: 24, startAt: now - 23000, fullAt: now + 2000 });
        }
        if (key === "bal" && live.step === "wait") {
          if (scenario === "stuckbal") return;
          if (scenario === "balgrown" && now - live.workAt < 3000) return;
          if (now < timer.fightableAt() - 20000 || ((scenario === "baldormant" || scenario === "balnotrip") && !live.fought && !fakeModule.leftOnce && now - live.workAt < 120000)) return;
          live.step = "fight";
          live.workAt = now;
          emit(key, { type: "step", title, step: "fight" });
          return;
        }
        if (scenario === "failfar" && key === "precursor" && !fakeModule.failedOnce && live.step === "travel" && now - live.start >= 2000) {
          fakeModule.failedOnce = true;
          live = null;
          emit(key, { type: "end", title, ok: false, reason: "couldn't get to the structure scanner's Precursor City: stopped getting closer" });
          return;
        }
        if (live.step !== "travel" && now - live.workAt >= live.work * 1000) {
          if (key === "bal") {
            emit(key, { type: "step", title, step: "disengage" });
            // loadout swap on: the return swap comes between letting go and the claim
            if (scenario === "balloadout") emit(key, { type: "step", title, step: "returnLoadout" });
            if (scenario === "balloadout" || scenario === "balshrinkloadout") emit(key, { type: "signal", title, loadout: 0 });
            emit(key, { type: "step", title, step: "claim" });
          }
          // boxlate (11-22 17:12): precursor's box reads no barriers on both tries, then works after the others are done
          const boxFail = scenario === "boxlate" && key === "precursor" && (fakeModule.boxFails || 0) < 2;
          if (boxFail) fakeModule.boxFails = (fakeModule.boxFails || 0) + 1;
          const fail = boxFail || ((scenario === "fail" || scenario.startsWith("stall")) && key === "precursor" && !fakeModule.failedOnce);
          // a travel stall right at the area: trapped (31 out) or just short of the spot (1.2 out)
          const failWhy = scenario === "stall" ? "couldn't get to the robot: stopped getting closer (31.0 blocks away), no way out from here (no closer than 27 last time)"
            : scenario === "stallspot" ? "Polinex Detector: Metal Detector Macro stood at (758.50, 66.00, 403.50) reading 20.5m for 15s, again"
            : scenario === "stallnear" ? "couldn't get to the robot: stopped getting closer (1.2 blocks away)"
            : scenario === "boxlate" ? "crystal box not found: robot (737, 110, 761), not loaded yet" : "the robot never took it";
          if (fail) fakeModule.failedOnce = true;
          const unproven = scenario.startsWith("claim") && key === "precursor" && !fakeModule.unprovenOnce;
          if (unproven) fakeModule.unprovenOnce = true;
          live = null;
          if (key === "jungle") {
            emit(key, { type: "end", title: "Jungle Run", ok: true, reason: "handed to the skip" });
            emit(key, { type: "begin", title: "Jungle Skip" });
            if (scenario === "skipjungle") emit(key, { type: "end", title: "Jungle Skip", ok: false, reason: "never wedged into the corner, at (0.246, 1.390, 0.229)" });
            else emit(key, { type: "end", title: "Jungle Skip", ok: true, reason: "crystal claimed" });
          } else emit(key, { type: "end", title, ok: !fail, reason: fail ? failWhy : unproven ? "clicked the crystal 5x, no claim message seen (check chat)" : "crystal claimed" });
          if (unproven && scenario === "claimchat") chatQ.push("✦ CRYSTAL FOUND (2/5)", "Sapphire Crystal");
          if (unproven && scenario === "claimtab") tabAt = now + 3000;
          if (key === "placer") {
            if (!(scenario === "lootleft" && lootNudged)) tab = [];
            // staletab: the widget keeps all five "Placed" for 60s after our placement (20:09:33)
            if (scenario === "staletab") { tab = WIDGET.map((l) => l.replace("✖ Not Found", "✔ Placed")); tabAt = now + 60000; }
            // lootleft: an item left on the floor keeps "Placed" until a loot retry steps a block off (11-26 20:14)
            if (scenario === "lootleft" && !lootNudged) tab = WIDGET.map((l) => l.replace("✖ Not Found", "✔ Placed"));
            // the run ends on the loot spot, 25 south of where /warp nucleus lands
            pos = { x: 513.5, y: 106, z: 551.5 };
          }
        }
      },
    };
  }

  const modules = {
    jungle: fakeModule("jungle", "Jungle Skip", 30),
    precursor: fakeModule("precursor", "Precursor", 10),
    goblin: fakeModule("goblin", "Goblin", 25),
    divan: fakeModule("divan", "Mines of Divan", 60),
    bal: fakeModule("bal", "Bal", 20),
    placer: fakeModule("placer", "Crystal Placer", 15),
  };
  // predig / predigledge / divancut / goblincut: divan's hunt (the detector step) finds a tool every 6s
  const DIG = /^(predigmiss|predig|predigledge|divancut|divanstale)$/.test(scenario);
  const dig = { only: false, leave: null, tools: 0 };
  if (DIG) {
    let live = null;
    modules.divan = { title: "Mines of Divan", enabled: () => !!live,
      start() { live = { at: now, step: "travel", toolAt: 0 }; out.push(`FAKE divan start digOnly=${dig.only} tools=${dig.tools}`); emit("divan", { type: "begin", title: "Mines of Divan" }); emit("divan", { type: "step", title: "Mines of Divan", step: "travel" }); },
      stop() { if (!live) return; live = null; emit("divan", { type: "end", title: "Mines of Divan", ok: false, reason: "toggled off" }); },
      tick() {
        if (!live) return;
        const end = (ok, reason) => { live = null; emit("divan", { type: "end", title: "Mines of Divan", ok, reason }); };
        const step = (x) => { live.step = x; live.at = now; emit("divan", { type: "step", title: "Mines of Divan", step: x }); };
        if (live.step === "travel" && now - live.at >= 6000) { pos = { ...AREA.divan }; return step("detector"); }
        if (live.step === "detector") {
          if (dig.leave) { const why = dig.leave; dig.leave = null; return end(dig.only, `${why} (${dig.tools} tool(s) carried)`); }
          if (now - live.at >= (scenario === "divancut" ? 25000 : 6000) * (live.n = live.n || 1)) { live.n++; dig.tools++; }
          if (dig.tools >= 4) { if (dig.only) return end(true, "4 tool(s) dug ahead for the next run"); return step("toKeeper"); }
        }
        if (live.step === "toKeeper" && now - live.at >= 13000) { dig.tools = 0; end(true, "crystal claimed"); }
      } };
  }
  let warpUntil = 0;
  let dropped = false;
  // sell: polinex's auto sell helper picks the request up a second later and sells for 4s; sellnone: it never starts;
  // sellevery2: sells every 2nd run only
  // deposit: deposit and sell both every run, deposit first; depositevery2: deposit every 2nd run, no sell; depositnothing: nothing to put away
  const storeScenario = scenario === "store" || scenario === "storeevery2" || scenario === "storenothing";
  const sellScenario = scenario === "sell" || scenario === "sellnone" || scenario === "sellevery2" || scenario === "bothoff" || storeScenario;
  let depositTicks = -1;
  const deposit = {
    on: () => storeScenario,
    begin: () => { out.push("FAKE deposit begin"); depositTicks = 0; return scenario !== "storenothing"; },
    tick: () => (++depositTicks >= 40 ? { stored: ["1 -> /ec 2"], left: ["Gemstone Mixture x3"], errors: ["/bp 6: storage full"], why: "" } : null),
    stop: () => { out.push("FAKE deposit stop"); },
  };
  let sellWanted = false, sellAt = 0, selling = false;
  const sell = {
    on: () => scenario !== "storeevery2" && scenario !== "bothoff",
    request: () => { sellWanted = true; sellAt = now; out.push("FAKE sell requested"); },
    cancel: () => { sellWanted = false; },
    busy: () => selling,
  };
  let loadoutTicks = 0;
  const loadout = {
    reset() { loadoutTicks = 0; },
    tick: (n) => (++loadoutTicks < 10 ? null : (out.push(`FAKE loadout ${n} equipped`), loadoutTicks = 0, { ok: true, why: `equipped loadout ${n}` })),
  };
  // helperslot: the helper slot swap runs before jungle and bal start (fake: 5 ticks), nothing for the others
  let helperTicks = 0;
  const helperItem = scenario === "helperslot" ? {
    begin: (task) => { const go = task === "jungle" || task === "bal"; out.push(`FAKE helper begin ${task}: ${go ? "swapping" : "nothing"}`); return go; },
    tick: () => (++helperTicks < 5 ? null : (helperTicks = 0, out.push("FAKE helper swapped"), { ok: true, why: "item in hotbar slot 4" })),
    reset() { helperTicks = 0; },
  } : undefined;
  gov = createGovernor({
    log,
    // session: the limit is up once the first loop has ended
    sessionOver: scenario === "session" ? () => "session limit reached (2h): 2h 00m, 1 loop" : undefined,
    loadout,
    helperItem,
    say: (m) => out.push(`CHAT ${m}`),
    notify: (m) => out.push(`NOTIFY ${m}`),
    pos: () => pos,
    onGround: () => true,
    health: () => (hurtAt ? Math.max(1, 40 - (now - hurtAt) / 400) : 40),
    inHollows: () => !((scenario === "tabflicker" && now >= 1_020_000 && now < 1_021_000) || (scenario === "lefthollows" && now >= 1_020_000)),
    structures: () => LOBBY,
    tablist: () => tab,
    sendCommand: (c) => {
      out.push(`FAKE /${c}`);
      if (scenario === "warplocked") return chatQ.push("You haven't unlocked this fast travel destination!");
      if (scenario === "warpdropped" && !dropped) return void (dropped = true);
      // warphurt: the first warp says Warping... but leaves us suffocating (the skip's wall)
      if (scenario === "warphurt" && !dropped) { dropped = true; hurtAt = now; return void chatQ.push("Warping..."); }
      hurtAt = 0;
      chatQ.push("Warping...");
      warpUntil = now + 3000;
    },
    store: { get: (k) => store[k] || null, set: (k, v) => { store[k] = v; } },
    // profile: a click opens another player's profile 20s in, left open until closed
    screen: { title: () => (scenario === "profile" && now >= 1_020_000 && !profileClosed ? "§fJumpingPxl's Profile" : null), close: () => { profileClosed = true; out.push(`FAKE screen closed at ${((now - 1_000_000) / 1000).toFixed(1)}s`); } },
    modules,
    placer: { lootOnly: (v, nudge) => {
      if (v) out.push(`FAKE placer loot only${nudge ? `, nudge ${nudge}` : ""}`);
      if (nudge && scenario === "lootleft") { lootNudged = true; tabAt = now + 300; }
    } },
    divan: DIG ? { digOnly: (v) => { dig.only = v; }, leave: (w) => { if (w) out.push(`FAKE leave asked: ${w}`); dig.leave = w; }, carried: () => dig.tools } : undefined,
    balTimer: timer,
    sell,
    deposit,
    betweenEvery: () => (scenario === "sellevery2" || scenario === "storeevery2" ? 2 : sellScenario ? 1 : 0),
    onStop: (ok) => out.push(`==> stopped ok=${ok}`),
  });

  if (scenario === "baldead") timer.onChat("Bal looks weak and tired and retreats into the lava...");
  if (scenario === "balup") timer.onChat("The ground starts to shake and the lava bubbles...");
  if (scenario === "playerchat") timer.onChat("[MVP+] someone: Bal looks weak and tired");
  if (scenario === "tabnotplaced") tab = ["Crystals:", " Jade: ✖ Not Found", " Amber: ✖ Not Found", " Amethyst: ✖ Not Found", " Sapphire: ✖ Not Placed", " Topaz: ✖ Not Found", " Mining Speed Boost: Available", " Jade Gemstone Collector: 12/300"];
  if (scenario === "tab") tab = ["Crystals:", " Amethyst: ✔ Found", " Sapphire: ✖ Not Found", " Jade: ✔ Placed", " Amber: ✖ Not Found", " Topaz: ✖ Not Found"];
  if (scenario === "startjungle") pos = { x: 305, y: 100, z: 310 };
  // stuckbal: 4/5 found, only Bal left (the 11-23 video)
  if (/^predig/.test(scenario)) tab = WIDGET.map((l) => (/Topaz/.test(l) ? l : l.replace("✖ Not Found", "✔ Found")));
  if (scenario === "divancut" || scenario === "divanstale") tab = WIDGET.map((l) => (/Topaz|Jade/.test(l) ? l : l.replace("✖ Not Found", "✔ Found")));
  if (scenario === "predig" || scenario === "divancut" || scenario === "divanstale") timer.onChat("Bal looks weak and tired and retreats into the lava...");
  // predigmiss: others killed him twice, and he's been grown past the time they take (11-25 15:54)
  if (scenario === "predigmiss") {
    timer.restore({ state: "dead", killAt: now - 125000 });
    for (let k = 0; k < 2; k++) timer.onBalStep("fightLoadout", "claim");
  }
  if (scenario === "balhelper") { pos = { ...AREA.bal }; }
  if (scenario === "stuckbal") tab = WIDGET.map((l) => (/Topaz/.test(l) ? l : l.replace("✖ Not Found", "✔ Found")));
  if (scenario === "claimnone" || scenario === "claimtab" || scenario === "staletab" || scenario === "lootleft") tab = WIDGET.slice();
  // every leg after the first warps to the nucleus, so bal only goes first (and gets left dormant) when we start at him
  if (["stuckbal", "balnotrip", "baldormant", "balpresent", "balgrown", "balgrow", "balshrink", "balshrinkloadout", "baldormantsig", "baltravel", "predigledge"].includes(scenario)) pos = { x: 690, y: 45, z: 670 };

  let midShown = false;
  gov.start();
  let g_lastStaying = false;
  for (let i = 0; i < 20 * 900 && gov.running(); i++) {
    now += 50;
    if (warpUntil && now >= warpUntil) { pos = { ...NUC }; warpUntil = 0; }
    if (scenario !== "sellnone" && sellWanted && now - sellAt >= 1000) { sellWanted = false; selling = true; out.push("FAKE auto sell started"); }
    if (selling && now - sellAt >= 5000) { selling = false; out.push("FAKE auto sell ended"); }
    if (tabAt && now >= tabAt) { tab = scenario === "staletab" || scenario === "lootleft" ? WIDGET.slice() : WIDGET.map((l) => (/Sapphire/.test(l) ? " Sapphire: ✖ Not Placed" : l)); tabAt = 0; }
    // balgrow: the governor says when it's chosen to wait at bal (Kill Yogs While Waiting reads it, user 11-22)
    if (scenario === "balgrow") {
      const staying = !!(gov.status() && gov.status().balStaying);
      if (staying !== !!g_lastStaying) out.push(`STAYING ${staying} (task ${gov.status() && gov.status().task})`);
      g_lastStaying = staying;
    }
    if (scenario === "deathloop") {
      const st = gov.status();
      if (st && st.task === "goblin" && !deathAt && deaths < 3 && modules.goblin.enabled()) {
        deaths++;
        deathAt = now;
        gov.interrupt("died");
      }
      if (deathAt && now - deathAt > 3000) {
        deathAt = 0;
        gov.resume();
      }
    }
    // divanstale: the hunt starts, then the timer reads a bal grown 50s ago
    if (scenario === "divanstale" && !fakeModule.stale && modules.divan.enabled() && pos.x === AREA.divan.x) { fakeModule.stale = true; timer.restore({ state: "dead", killAt: now - 140000 }); }
    // placerdrop / placerdropfail: a menu drops the placer with all five in, back 2s later (failing: the loot walk does)
    if (/^placerdrop/.test(scenario) && modules.placer.enabled()) {
      if (!fakeModule.allIn && gov.status() && gov.status().step === "work") {
        fakeModule.allIn = now;
        gov.onRunEvent("placer", { type: "signal", title: "Crystal Placer", allIn: true });
        gov.interrupt("a menu is open");
      } else if (scenario === "placerdropfail" && fakeModule.allIn && !fakeModule.lootFailed) {
        fakeModule.lootFailed = true;
        gov.onRunEvent("placer", { type: "end", title: "Crystal Placer", ok: false, reason: "couldn't path to the loot spot" });
      }
    }
    if (fakeModule.allIn && !fakeModule.allBack && now - fakeModule.allIn > 2000) { fakeModule.allBack = true; gov.resume(); }
    // balhelper: a helper's menus drop him mid grow for 8s
    if (scenario === "balhelper" && !fakeModule.dropAt && modules.bal.enabled()) {
      timer.onBalSignal({ bal: "grow", size: 1, startAt: now, fullAt: now + 22000 });
      fakeModule.dropAt = now;
      pos = { ...AREA.bal };
      gov.interrupt("polinex helper running (HELPER)");
    }
    if (fakeModule.dropAt && !fakeModule.dropBack && now - fakeModule.dropAt > 8000) { fakeModule.dropBack = true; gov.resume(); }
    for (const m of Object.values(modules)) m.tick();
    while (chatQ.length) {
      const line = chatQ.shift();
      timer.onChat(line);
      gov.onChat(line);
    }
    gov.tick();
    // the governor always loops; one placed run is the whole scenario
    if (looped && scenario !== "loopstats" && scenario !== "staletab" && scenario !== "lootleft" && !sellScenario) break;
    if (scenario === "lootleft" && looped && /START (?!placer)\w+ from/.test(out.slice(out.findIndex((l) => /LOOP placed/.test(l))).join("\n"))) break;
    if (scenario === "staletab" && looped && /TAB crystal widget reset/.test(out.join("\n"))) break;
    // sell scenarios: up to the next run's first task
    if (sellScenario && restarted && loops >= (scenario === "sellevery2" || scenario === "storeevery2" ? 2 : 1)) break;
    // two full runs back to back, then the panel's numbers
    const mid = scenario === "loopstats" && !midShown && gov.status();
    if (mid && mid.crystals.filter((c) => c.state === "done").length === 2 && mid.task) {
      midShown = true;
      out.push(`MID ${mid.crystals.map((c) => `${c.key}=${c.state}${c.seconds ? `(${c.seconds.toFixed(0)}s)` : ""}`).join(" ")} eta ${mid.etaS.toFixed(0)}s`);
    }
    if (scenario === "loopstats" && gov.status() && gov.status().session.runs === 2) {
      const st = gov.status();
      out.push(`STATUS run ${st.run}, session ${st.session.runs} runs avg ${st.session.avgS.toFixed(1)}s best ${st.session.bestS.toFixed(1)}s, all time ${st.allTime.runs}, crystals ${st.crystals.map((c) => `${c.key}=${c.state}`).join(" ")}`);
      break;
    }
  }
  out.push(`model ${store.model}`);
  out.push(`runStats ${store.runStats}`);
  console.log(out.join("\n"));
}

// loads the built folder script with stub globals: every module mounts, the gate comes first, the macro is made
function mount(lobbyTest) {
  const dir = path.join(repo, "nuc_run");
  const created = [];
  const hooks = {};
  // anything not stubbed below answers every property and call with itself
  const any = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "length" ? 0 : any), apply: () => any });
  // SEED: store keys from before a "reload" (JSON), to check saved spots come back
  const huds = [], enableFns = [];
  let panelOpens = 0;
  const store = JSON.parse(process.env.SEED || "{}");
  const chats = [];
  let structs = [];
  let serverId = "mini1A";
  // records visibleWhen/dependsOn so which section shows what can be checked
  const allSettings = [];
  const setting = (n, v) => { const x = { name: n, value: v, vis: null, deps: [], onChange(fn) { this.change = fn; return this; }, set(v) { this.value = v; return true; }, visibleWhen(fn) { this.vis = typeof fn === "function" ? fn : () => !!(fn && fn.value); return this; }, dependsOn(other) { this.deps.push(other); return this; }, tab(name) { this.tabName = name; return this; } }; allSettings.push(x); return x; };
  const g = {
    on: (name, fn) => { (hooks[name] = hooks[name] || []).push(fn); },
    script: { name: () => "nuc_run", log() {}, info() {}, warn() {}, error() {}, chat: (m) => chats.push(String(m).replace(/§./g, "")), get: (k) => store[k] ?? null, getOr: (k, f) => store[k] ?? f,
      set: (k, v) => { store[k] = v; }, has: (k) => k in store, remove: (k) => { delete store[k]; }, keys: () => Object.keys(store), after: (t, fn) => fn(), every() {}, clearTimer() {}, readJson: () => null },
    util: { stripColor: (s) => String(s || "").replace(/§./g, ""), formatNumber: (n) => Math.round(n).toLocaleString("en-US") },
    skyblock: { location: () => "CRYSTAL_HOLLOWS", lobby: () => ({ serverId, worldId: 1 }), mana: () => null, price: () => 0, chStructures: () => structs, tablist: () => [], scoreboard: () => [], pet: () => null },
    keybind: { create: (name, key) => { created.push(`keybind ${name} (key ${key})`); return any; } },
    macro: { create: (cfg) => {
      created.push(`macro ${cfg.name} [${cfg.subcategory}] settings: ${(cfg.settings || []).map((x) => x.name).join(", ")}`);
      // object-form settings ({ type, id, tab, ... }) are read and written by id through the macro handle
      const defs = (cfg.settings || []).filter((x) => typeof x.type === "string");
      for (const d of defs) allSettings.push({ name: d.name, id: d.id, value: d.default, vis: null, deps: [], tabName: d.tab, change: d.onChange });
      const byId = (id) => allSettings.find((x) => x.id === id);
      const own = { onEnable: (fn) => { enableFns.push(fn); }, setting: (id) => (byId(id) ? byId(id).value : null), setSetting: (id, v) => { const x = byId(id); if (!x) return false; x.value = v; return true; } };
      return new Proxy({}, { get: (t, k) => own[k] || (() => {}) });
    }, get: () => null, active: () => null, profit: () => null, export() {} },
    packet: any, player: new Proxy({}, { get: (t, k) => (k === "name" ? () => "Yar" : any) }), world: any, entity: any, nav: any, etherwarp: any, rotation: any, esp: any, scan: any, mining: any, routes: any, client: any, inventory: any,
    BooleanSetting: (n, d, v) => setting(n, v), ButtonSetting: (n, d, fn) => Object.assign(setting(n, null), { click: fn }), MultiBoolSetting: (n, d, opts) => setting(n, []),
    SliderSetting: (n, d, a, b, v) => setting(n, v),
    DecimalSliderSetting: (n, d, a, b, v) => setting(n, v),
    StringSetting: (n, d, v) => setting(n, v),
    render: { getTextHeight: () => 9, getTextWidth: (t) => String(t).length * 5, trimToWidth: (t) => t, drawRect() {}, drawRectRounded() {}, drawHollowRectRounded() {}, drawCircle() {}, drawCircleOutline() {}, drawText() {}, drawTextRight() {}, drawTextCentered() {} },
    gui: { hud: (cfg) => { created.push(`hud ${cfg.id}`); huds.push(cfg); return any; }, panel: () => { let isOpen = false; return { open: () => { panelOpens++; isOpen = true; }, isOpen: () => isOpen, close: () => { isOpen = false; }, width: () => 1920, height: () => 1080 }; } },
    TextSetting: (n) => ({ name: n }), DropdownSetting: (n, d, opts, v) => { const x = setting(`${n} (${opts.join("/")})`, v); x.options = opts; return x; }, ColorSetting: (n) => ({ name: n }),
  };
  let exported = null;
  const moduleGlobal = {
    create: (cfg) => { created.push(`module ${cfg.name}${cfg.subcategory === "Nuc Run" ? "" : " (not under Nuc Run)"}${cfg.settings && cfg.settings.length && cfg.name !== "Nuc Run Watchers" ? " (settings left on module)" : ""}`); let on = false; return { cfg, enabled: () => on, toggle(v) { if (v === on) return; on = v; (v ? cfg.onEnable : cfg.onDisable)?.(); }, setting: () => 1 }; },
    export: (h) => { exported = h.cfg.name; },
    // polinex's Auto Sell with its Sell Sacks setting (off: yours)
    get: (n) => (n === "Auto Sell" ? { name: () => "Auto Sell", getSetting: (k) => (/^sell sacks$/i.test(k) ? { name: () => "Sell Sacks", getValue: () => autoSellSacks, setValue: (v) => { autoSellSacks = !!v; } } : null) } : null),
  };
  let autoSellSacks = false;
  const cache = {};
  function load(file) {
    if (cache[file]) return cache[file].exports;
    const match = /^(jungle|precursor|goblin|divan|bal|placer)_main\.js$/.exec(file);
    const source = file === "main.js" ? path.join(repo, "src", "governor", "main.js") : match ? path.join(repo, "src", match[1], "main.js") : path.join(dir, file);
    let code = require("./includes").expand(source);
    if (match) code = `module.exports = function (script, require, module, exports) {\n${code}\nreturn module.exports;\n};`;
    const m = file === "main.js" ? Object.assign(moduleGlobal, { exports: {} }) : { exports: {} };
    cache[file] = m;
    const names = Object.keys(g);
    new Function("module", "exports", "require", ...names, code)(m, m.exports, (p) => load(p.replace("./", "").replace(/\.js$/, "") + ".js"), ...names.map((n) => g[n]));
    return m.exports;
  }
  if (lobbyTest) g.script.log = (m) => { if (/\[GOV\] LOBBY/.test(m)) console.log(m); };
  load("main.js");
  if (lobbyTest) {
    // the lobby is the server id: structures moving under it (a second pete, scanner estimates firming up) or a world
    // load on the same server don't change it, a new id does
    const S = (name, x, z) => ({ name, x, y: 100, z });
    const phase = (label, id, list) => { console.log(`-- ${label}`); serverId = id; structs = list; for (let i = 0; i < 60; i++) for (const h of hooks.tick || []) h(); };
    phase("lobby A", "mini1A", [S("Pete", 300, 600), S("Jungle Temple", 400, 300), S("Goblin King", 254, 606)]);
    phase("second pete", "mini1A", [S("Pete", 446, 681), S("Jungle Temple", 400, 300), S("Goblin King", 254, 606)]);
    // one cut-off read of the id mid-world (11-11: "m74CV" read as "m74C" while a restart notice redrew it)
    console.log("-- cut-off read");
    serverId = "mini1";
    for (let i = 0; i < 20; i++) for (const h of hooks.tick || []) h();
    phase("lobby B", "mini2B", [S("Pete", 600, 300), S("Jungle Temple", 700, 700), S("Goblin King", 300, 300)]);
    for (const h of hooks.worldLoad || []) h();
    phase("world load, same server", "mini2B", [S("Jungle Temple", 200, 200)]);
    phase("no server id yet", null, []);
    phase("back to lobby A", "mini1A", []);
    return;
  }
  for (const fn of enableFns) fn();
  const drawn = [];
  g.render.drawText = g.render.drawTextRight = (t) => { drawn.push(t); };
  for (const h of huds) if (h.visible()) h.onDraw();
  console.log(created.join("\n"));
  console.log(`panel: ${drawn.join(" | ")}`);
  console.log(`exported gate: ${exported}`);
  console.log(`hooks: ${Object.entries(hooks).map(([k, v]) => `${k} x${v.length}`).join(", ")}`);
  const keys = Object.keys(store);
  console.log(`store keys: ${keys.join(", ") || "none"}`);
  for (const c of chats) console.log(`CHAT ${c}`);
  const byName = (n) => allSettings.find((x) => x.name === n || x.name.startsWith(`${n} (`));
  const edit = byName("Storage Items");
  edit.click();
  let cancelled = 0;
  for (const h of hooks.chatSend || []) h("/nucstorage", { cancel: () => { cancelled++; } });
  for (const h of hooks.chatSend || []) h("/warp nucleus", { cancel: () => { cancelled++; } });
  if (process.env.FORGET) {
    const from = chats.length;
    let took = 0;
    for (const cmd of process.env.FORGET.split("|")) for (const h of hooks.chatSend || []) h(cmd, { cancel: () => { took++; } });
    console.log(`forget cancelled: ${took}`);
    for (const c of chats.slice(from)) console.log(`FORGET ${c}`);
    for (const k of Object.keys(store).filter((x) => x.endsWith("keptRoutes"))) console.log(`left ${k}: ${JSON.parse(store[k]).length}`);
  }
  console.log(`storage menu opens: ${panelOpens}, commands cancelled: ${cancelled}`);
  // settings sit on macro tabs ("Settings", "Areas/<area>"); a row shows on its tab while its condition holds
  const tabs = [...new Set(allSettings.map((x) => x.tabName).filter(Boolean))];
  console.log(`untabbed: ${allSettings.filter((x) => !x.tabName).map((x) => x.name).join(", ") || "none"}`);
  for (const toggles of [false, true]) {
    byName("Jungle Grabber").value = toggles;
    byName("Precursor Grabber").value = toggles;
    byName("Goblin Grabber").value = toggles;
    byName("Tools From Storage").value = toggles;
    byName("Loadout Swap").value = toggles;
    byName("Divan Loadout Swap").value = toggles;
    byName("Detailed Trace").value = toggles;
    for (const tab of tabs) {
      const shown = allSettings.filter((x) => x.tabName === tab && (!x.vis || x.vis()) && x.deps.every((dep) => !!dep.value)).map((x) => x.name);
      console.log(`VISIBLE toggles=${toggles} [${tab}]: ${shown.join(", ")}`);
    }
  }
  const hj = allSettings.find((x) => x.id === "helperSlotJungle"), hb = allSettings.find((x) => x.id === "helperSlotBal");
  if (hj && hb) {
    hj.value = 4;
    hj.change(4);
    hb.value = 6;
    hb.change(6);
    console.log(`helper slot copies: jungle tab ${hj.tabName}, bal tab ${hb.tabName}; set jungle 4 then bal 6 -> jungle ${hj.value}, bal ${hb.value}`);
  }
  console.log(`dependsOn calls: ${allSettings.reduce((a, x) => a + x.deps.length, 0)}`);
  // stop on divan's alloy: someone else's ALLOY! line is ignored, ours tells you, a repeat inside 30s doesn't
  const fire = (name, ...args) => (hooks[name] || []).forEach((fn) => fn(...args));
  const tick = () => fire("tick");
  const alloyChats = () => chats.filter((c) => /DIVAN'S ALLOY/.test(c)).length;
  if (process.env.ALLOY === "bundle") {
    // 11-22 bug report: the alloy came in the loot bundle and the stop only fired 100s later on the ALLOY! line; then
    // the detector macro's hand-back turned Nuc Run straight back on
    for (const l of ["CRYSTAL NUCLEUS LOOT BUNDLE", "Divan's Alloy", "Jaderald x2", "▬".repeat(30)]) fire("chatReceive", l);
    tick();
    console.log(`bundle alloy chats: ${alloyChats()}: ${chats.filter((c) => /DIVAN'S ALLOY/.test(c)).join(" | ")}`);
    for (const fn of enableFns) fn();
    tick();
    console.log(`turned back on right after: ${chats.filter((c) => /stopped again/.test(c)).join(" | ") || "carried on"}`);
    return;
  }
  fire("chatReceive", "ALLOY! [MVP+] Someone just found a Divan's Alloy!");
  tick();
  console.log(`alloy chats after someone else's: ${alloyChats()}`);
  fire("chatReceive", "ALLOY! [MVP+] Yar just found a Divan's Alloy!");
  tick();
  console.log(`alloy chats after ours: ${alloyChats()}: ${chats.filter((c) => /DIVAN'S ALLOY/.test(c)).join(" | ")}`);
  fire("itemGain", "DIVAN_ALLOY", 1, "sack");
  tick();
  console.log(`alloy chats after the item lands too: ${alloyChats()}`);
  // Sell Sacks: a sell cut off by a crash left Auto Sell's Sell Sacks switched (SEED gov.autoSellSacksWas): back at load
  console.log(`auto sell sell sacks after load: ${autoSellSacks ? "on" : "off"}, kept key: ${store["gov.autoSellSacksWas"] ?? "none"}`);
}

const scenario = process.argv[2] || "flow";
if (scenario === "mount") mount();
else if (scenario === "lobby") mount(true);
else run(scenario);
