// dry run of the governor's bal timer: two kills by others make the lobby contested, which moves the planned arrival
// from his grown time to his shake; a dormant-on-arrival kill then dates near the earliest it can have been
// usage: node baltimer_dry.js <governor/baltimer.js>
const fs = require("fs");
let now = 1e6;
Date.now = () => now;
const logs = [];
const m = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(process.argv[2], "utf8"))(m, m.exports, () => ({}));
const t = m.exports((k, msg) => logs.push(`${((now - 1e6) / 1000).toFixed(1)}s ${k} ${msg}`));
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
