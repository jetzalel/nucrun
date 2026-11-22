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

getModule = () => null;
create = fresh();
const none = create({ log: (m) => logs.push(`X ${m}`), who: "Bal", key: "x" });
none.off("reached Bal");
ok(logs.some((l) => /no "Instant Rotations" module found/.test(l)), "no such module: says so, does nothing");
console.log(logs.join("\n"));
console.log("instantrot: done");
