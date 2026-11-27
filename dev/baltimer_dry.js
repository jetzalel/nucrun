// dry run of the governor's bal timer: two kills by others make the lobby contested, which moves the planned arrival
// to 5s before he's grown; a dormant-on-arrival kill then dates near the earliest it can have been
// learn: how fast others kill him once grown, learned per lobby (3 kills) and saved across lobbies and reloads (5)
// usage: node baltimer_dry.js <governor/baltimer.js> [learn]
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
let now = 1e6;
Date.now = () => now;
const logs = [];
const m = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(process.argv[2], "utf8"))(m, m.exports, () => ({}));
const log = (k, msg) => logs.push(`${((now - 1e6) / 1000).toFixed(1)}s ${k} ${msg}`);
// restore: a timer saved mid-respawn comes back the same in a fresh timer (a script reload), an unknown one doesn't
if (process.argv[3] === "restore") {
  const a = m.exports(log);
  a.onChat("The boss looks weak and tired and retreats into the lava...");
  now += 20000;
  const snap = JSON.parse(JSON.stringify(a.snapshot()));
  const b = m.exports(log);
  console.log(`restored: ${b.restore(snap)}, before "${a.describe()}", after "${b.describe()}", fightable same: ${a.fightableAt() === b.fightableAt()}`);
  console.log(`unknown restored: ${m.exports(log).restore(m.exports(log).snapshot())}`);
  process.exit(0);
}
// fast: one kill by others 4s after he was due grown makes the lobby contested on its own (11-26 00:18)
if (process.argv[3] === "fast") {
  const t = m.exports(log);
  t.onChat("The boss looks weak and tired and retreats into the lava...");
  const due = t.fightableAt();
  now = due + 6000;
  t.onBalSignal({ bal: "dead", killAt: due + 4000 });
  console.log(`one kill 4s after he was due: contested=${t.contested()}`);
  console.log(logs.filter((l) => /due grown|contested/.test(l)).join("\n"));
  process.exit(0);
}
if (process.argv[3] === "learn") {
  const disk = {};
  const store = { get: (k) => (k in disk ? disk[k] : null), set: (k, v) => { disk[k] = v; } };
  let t = m.exports(log, { store });
  const s = (ms) => (ms / 1000).toFixed(0);
  // grows for 25s, then someone kills him `after` ms past grown; his respawn comes 60s later
  const otherKill = (after) => {
    const startAt = now;
    t.onBalSignal({ bal: "grow", startAt, fullAt: startAt + 25000 });
    now += 25000 + after;
    t.onBalSignal({ bal: "dead", killAt: now });
    now += 60000;
  };
  for (const after of [10000, 14000, 30000]) otherKill(after);
  // contested: fightable is 5s before he's grown, the miss window the lobby's quick kill time after that
  const grownAt = t.fightableAt() + 5000, w = t.missWindow();
  console.log(`after 3 kills this lobby: contested=${t.contested()}, miss window ${w ? `${s(w.missAt - grownAt)}s after grown` : "none"}`);
  console.log(`before the miss window: ${t.describe()}`);
  now = w.missAt + 2000;
  console.log(`past the miss window: ${t.describe()}`);
  t.reset();
  otherKill(20000);
  otherKill(22000);
  console.log(`saved kills: ${JSON.parse(disk.otherKillsAfterGrown).length}`);
  t = m.exports(log, { store });
  otherKill(16000);
  console.log(`after a reload, saved kills: ${JSON.parse(disk.otherKillsAfterGrown).length}`);
  console.log(logs.filter((l) => /others killed him|contested/.test(l)).join("\n"));
  process.exit(0);
}
const t = m.exports(log);
const at = () => ((t.fightableAt() - now) / 1000).toFixed(0);
t.onChat("The boss looks weak and tired and retreats into the lava...");
console.log(`after a kill line: fightable in ${at()}s, contested=${t.contested()}`);
now += 70000;
t.onBalSignal({ bal: "dead", killAt: now - 10000 });
console.log(`seen shrinking once: fightable in ${at()}s, contested=${t.contested()}`);
now += 90000;
t.onBalStep("wait", "fight");
console.log(`died before we shot: fightable in ${at()}s, contested=${t.contested()}`);
now += 120000;
t.onBalSignal({ bal: "dormant", killBy: now - 25000 });
console.log(`dormant on arrival: fightable in ${at()}s`);
const w = t.missWindow();
console.log(`miss window: ${w ? `missed after ${((w.missAt - now) / 1000).toFixed(0)}s, next chance in ${((w.nextAt - now) / 1000).toFixed(0)}s` : "none"}`);
t.reset();
console.log(`miss window after a reset: ${t.missWindow() ? "set" : "none"}`);
console.log(`after a lobby reset: contested=${t.contested()}`);
console.log(logs.join("\n"));
