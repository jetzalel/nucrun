// shared instantrot.js: polinex's Instant Rotations held off by modules in blatant mode, one state for the script
// usage: node dev/instantrot_dry.js <module dir>
const path = require("path");
const file = path.resolve(process.argv[2], "instantrot.js");
const logs = [];
const ok = (c, what) => console.log(`${c ? "OK " : "BAD"} ${what}`);
const mod = { on: true, isEnabled() { return this.on; }, setEnabled(v) { this.on = !!v; logs.push(`set ${v ? "on" : "off"}`); } };
const store = {};
// loaded like polinex does: `module` is polinex's module api plus exports
const fs = require("fs");
let getModule = (n) => (n === "Instant Rotations" ? mod : null);
global.script = { get: (k) => store[k] ?? null, set: (k, v) => { store[k] = v; }, remove: (k) => { delete store[k]; } };
let blatant = false;
globalThis.__nucBlatant = () => blatant;
function fresh() {
  delete globalThis.__nucInstantRot;
  const m = { exports: {}, get: (n) => getModule(n) };
  new Function("module", "exports", "require", fs.readFileSync(file, "utf8"))(m, m.exports, require);
  return m.exports.createInstantRot;
}
let create = fresh();
const bal = create({ log: (m) => logs.push(`BAL ${m}`), who: "Bal", key: "bal.k" });
const jungle = create({ log: (m) => logs.push(`JTS ${m}`), who: "Jungle", key: "jungle.k" });

bal.off("reached Bal");
ok(mod.on && !bal.held(), "not blatant: left alone");
blatant = true;
jungle.off("entered the temple");
ok(!mod.on && jungle.held() && store["jungle.k"] === "1", "blatant: jungle switches it off and saves that");
bal.off("reached Bal");
ok(!mod.on && logs.filter((l) => l === "set off").length === 1, "bal holding too doesn't switch it again");
jungle.restore("jungle done");
ok(!mod.on, "still off while bal holds it");
bal.restore("bal done");
ok(mod.on && !store["bal.k"] && !store["jungle.k"], "on again once nobody holds it, store keys gone");
bal.restore("again");
ok(logs.filter((l) => l === "set on").length === 1, "a second restore does nothing");

mod.on = false;
bal.off("reached Bal");
bal.restore("done");
ok(!mod.on, "off before we came: left off");

// a run that never let go: its store key brings it back on at the next load
mod.on = true;
bal.off("reached Bal");
ok(!mod.on && store["bal.k"] === "1", "held off, then the script reloads");
create = fresh();
create({ log: (m) => logs.push(`BAL ${m}`), who: "Bal", key: "bal.k" });
ok(mod.on && !store["bal.k"], "reload: put back on and the key cleared");

// blatant mode keeps it on: forced on when it was off, held off by a module still wins, back off when the macro stops
create = fresh();
const gstore = {};
const gov = { get: (k) => gstore[k] ?? null, set: (k, v) => { gstore[k] = v; }, remove: (k) => { delete gstore[k]; } };
const keep = (active) => globalThis.__nucInstantRot.keepOn(active, { log: (m) => logs.push(`GOV ${m}`), store: gov });
const b2 = create({ log: (m) => logs.push(`BAL ${m}`), who: "Bal", key: "bal.k" });
mod.on = false;
keep(false);
ok(!mod.on, "macro not running: an off Instant Rotations stays off");
keep(true);
ok(mod.on && gstore.instantRotationsForced === "1", "blatant run: switched on and remembered");
b2.off("reached Bal");
keep(true);
ok(!mod.on, "bal holding it off wins over blatant mode");
b2.restore("Bal run ended");
ok(mod.on, "bal lets go: back on");
mod.on = false;
keep(true);
ok(mod.on, "switched off by hand mid-run: blatant mode turns it back on");
keep(false);
ok(!mod.on && !gstore.instantRotationsForced, "macro stops: back off, as it was before the run");
mod.on = true;
keep(true);
keep(false);
ok(mod.on, "it was on to begin with: left on after the run");
// a crash while forced on: the next load (macro off) puts it back off
mod.on = false;
keep(true);
create = fresh();
create({ log: (m) => logs.push(`BAL ${m}`), who: "Bal", key: "bal.k" });
globalThis.__nucInstantRot.keepOn(false, { log: (m) => logs.push(`GOV ${m}`), store: gov });
ok(!mod.on && !gstore.instantRotationsForced, "crash while forced on: back off at the next load");

// No Instant Rotations: kept off the whole blatant run, back on after only if it was on, a hold let go doesn't turn it on
create = fresh();
const off = (active) => globalThis.__nucInstantRot.keepOff(active, { log: (m) => logs.push(`GOV ${m}`), store: gov });
const b3 = create({ log: (m) => logs.push(`BAL ${m}`), who: "Bal", key: "bal.k" });
mod.on = true;
off(true);
ok(!mod.on && gstore.instantRotationsKeptOff === "1", "No Instant Rotations: switched off for the run and remembered");
b3.off("reached Bal");
b3.restore("Bal run ended");
off(true);
ok(!mod.on, "bal letting go doesn't turn it back on mid-run");
mod.on = true;
off(true);
ok(!mod.on, "switched on by hand mid-run: off again");
off(false);
ok(mod.on && !gstore.instantRotationsKeptOff, "macro stops: back on, as it was");
mod.on = false;
off(true);
off(false);
ok(!mod.on, "it was off to begin with: left off after the run");
mod.on = true;
off(true);
create = fresh();
create({ log: (m) => logs.push(`BAL ${m}`), who: "Bal", key: "bal.k" });
globalThis.__nucInstantRot.keepOff(false, { log: (m) => logs.push(`GOV ${m}`), store: gov });
ok(mod.on && !gstore.instantRotationsKeptOff, "crash while kept off: back on at the next load");

getModule = () => null;
create = fresh();
const none = create({ log: (m) => logs.push(`X ${m}`), who: "Bal", key: "x" });
none.off("reached Bal");
ok(logs.some((l) => /no "Instant Rotations" module found/.test(l)), "no such module: says so, does nothing");
console.log(logs.join("\n"));
console.log("instantrot: done");
