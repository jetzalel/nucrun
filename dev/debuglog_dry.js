// dry run for governor/debuglog.js: a fake clock and player, one run start to end, then the extractor on the lines
// usage: node dev/debuglog_dry.js <governor dir>
const path = require("path");
const fs = require("fs");
const os = require("os");
const { createDebugLog } = require(path.resolve(process.argv[2], "debuglog.js"));

let now = 1795300000000;
const out = [];
const store = {};
const P = { x: 513.5, y: 106, z: 526.5 };
let held = [0, "Aspect of the Void"];
let gui = "";
let on = true;
let hp = 100;
const dbg = createDebugLog({
  write: (l) => out.push(l),
  enabled: () => on,
  now: () => now,
  store: { get: (k) => store[k] ?? null, set: (k, v) => { store[k] = v; } },
  read: {
    pos: () => ({ ...P }), yaw: () => 90, pitch: () => 10, onGround: () => true, health: () => hp,
    mana: () => ({ current: 800, max: 1000 }), heldSlot: () => held[0], heldItem: () => held[1], gui: () => gui,
    macroState: () => "NUC_RUN", activeMacro: () => "Nuc Run", location: () => "CRYSTAL_HOLLOWS", area: () => "Crystal Nucleus",
    lobby: () => "m74CV", tps: () => 19.8,
    // a read that throws must not break the log
    fps: () => { throw new Error("boom"); }, mcVersion: () => "26.2", scriptName: () => "nuc_run",
    task: () => "Jungle: travel", settings: () => [["Debug Log", true], ["Fight Loadout", 3]],
    hotbar: () => [{ name: "§5Aspect of the Void", count: 1 }, null, { name: "Flint Arrow", count: 64 }],
  },
});
const tick = (running) => { now += 50; dbg.tick(running); };

tick(false);
dbg.chatIn("before any run");
tick(false);
let ok = (c, what) => console.log(`${c ? "OK " : "BAD"} ${what}`);
ok(out.length === 0, "nothing logged before a run");

for (let i = 0; i < 5; i++) tick(true);
dbg.chatIn("§aYou have entered the Jungle!");
dbg.chatOut("/warp nucleus");
dbg.guiOpen("class_476", "§8Ender Chest (1/9)");
dbg.actionBar("§c1000/1000❤ 800/1000✎");
dbg.actionBar("§c1000/1000❤ 800/1000✎");
dbg.chatIn("5,275/4,975 2⁑ 1,202 2,727/2,727 122/122");
dbg.chatIn("5,275/4,975 2⁑ 1,202 2,727/2,727 122/122");
dbg.guiOpen("", "");
dbg.guiOpen(null, null);
dbg.runEvent("jungle", { type: "step", step: "travel" });
dbg.mark("stuck here?");
tick(true);
gui = "Ender Chest (1/9)";
held = [3, "Grappling Hook"];
Object.assign(P, { x: 560, y: 120, z: 400 });
hp = 40;
tick(true);
for (let i = 0; i < 30; i++) tick(true);
tick(false);
dbg.chatIn("in the tail");
tick(false);
now += 11000;
dbg.chatIn("after the tail");
tick(false);
for (let i = 0; i < 3; i++) tick(true);
on = false;
tick(true);

const text = out.join("\n");
console.log(text);
console.log("----");
ok(/\[DBG\] #1 \S+ START run 1 /.test(text), "run 1 starts");
ok(/#1 \S+ SETTINGS Debug Log=true, Fight Loadout=3/.test(text), "settings header");
ok(/#1 \S+ HOTBAR 0:Aspect of the Void \| 1:- \| 2:Flint Arrow x64/.test(text), "hotbar header, colour codes stripped");
ok(/CHAT< You have entered the Jungle!/.test(text) && /CHAT> \/warp nucleus/.test(text), "chat in and out");
ok(/GUI open "Ender Chest \(1\/9\)"/.test(text), "screen opened");
ok((text.match(/\ds BAR /g) || []).length === 2, "action bar repeat dropped, the stats bar sent as chat goes with it");
ok(!/CHAT< 5,275/.test(text), "the stats bar is not logged as chat");
ok(!/GUI open "" /.test(text), "untitled screen opens dropped");
ok(/RUN jungle step step=travel/.test(text), "module run event");
ok(/MARK stuck here\?/.test(text), "mark");
ok(/TELEPORT \(513\.5, 106, 526\.5\) -> \(560, 120, 400\)/.test(text), "teleport");
ok(/HELD 0:Aspect of the Void -> 3:Grappling Hook/.test(text), "held item change");
ok(/HP 100 -> 40/.test(text), "hp drop");
ok((text.match(/#1 \S+ SNAP /g) || []).length >= 2, "snapshot each second");
ok(/SNAP [^\n]*tps 19\.8, fps \?/.test(text), "a read that throws shows as ?");
ok(/#1 \S+ END after [\d.]+s \(Nuc Run stopped\); lines: /.test(text), "end line with counts");
ok(/CHAT< in the tail/.test(text), "tail after the end still logged");
ok(!/after the tail/.test(text), "nothing past the tail");
ok(!/before any run/.test(text), "nothing queued before a run leaks in");
ok(/#2 \S+ START run 2 /.test(text) && store.dbgRun === "2", "next run numbered 2, kept in the store");
ok(/#2 \S+ END after [\d.]+s \(debug log switched off\)/.test(text), "switching it off ends the run");

// extractor: a fake latest.log with polinex lines around two runs, cut run 1 and the last run
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dbg-"));
const logFile = path.join(dir, "latest.log");
const lines = ["[00:00:01] [Render thread/INFO]: unrelated before"];
for (const l of out) {
  lines.push(`[00:00:02] [Render thread/INFO]: [Script: nuc_run] ${l}`);
  if (/#1 \S+ START/.test(l)) lines.push("[00:00:02] [Render thread/INFO]: [Script: nuc_run] [JTS] STEP travel", "[00:00:02] [Render thread/WARN]: [Ether] route failed, replanning");
}
lines.push("[00:00:09] [Render thread/INFO]: unrelated after");
fs.writeFileSync(logFile, lines.join("\n") + "\n");
const { cut } = require(path.resolve(process.argv[2], "../dev/debuglog.js"));
const one = cut(fs.readFileSync(logFile, "utf8"), 1);
ok(one.run === 1 && /\[JTS\] STEP travel/.test(one.text) && /\[Ether\] route failed/.test(one.text), "cut run 1 keeps the module and polinex lines inside it");
ok(!/unrelated before/.test(one.text) && !/#2 /.test(one.text), "cut run 1 stops at its tail");
const last = cut(fs.readFileSync(logFile, "utf8"));
ok(last.run === 2, "no run given cuts the last run");
ok(cut("nothing here").run === 0, "no run in the log");
