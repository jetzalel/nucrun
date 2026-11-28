// dry run of kept routes across a script reload: two module copies with their own stores (like the bundle), a
// reload (fresh globalThis), a lobby change. prints "OK <name>" or "BAD <name>" per case
// usage: node routemem_reload_dry.js <routemem.js>
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
const source = fs.readFileSync(process.argv[2], "utf8");
// routemem's one require is ./serverid, its sibling, evaluated afresh per load as when it was inlined
const serverIdSource = fs.readFileSync(require("path").join(require("path").dirname(process.argv[2]), "serverid.js"), "utf8");
const requireSibling = () => { const m = { exports: {} }; new Function("module", "exports", serverIdSource)(m, m.exports); return m.exports; };
global.on = () => {};
let structs = [{ name: "Goblin King", x: 520, y: 89, z: 643 }, { name: "Mines of Divan", x: 753, y: 88, z: 475 }];
global.skyblock = { chStructures: () => structs };
let now = 1e6;
Date.now = () => now++;

const disk = {};
function storeFor(ns) {
  return { get: (k) => (disk[`${ns}.${k}`] === undefined ? null : disk[`${ns}.${k}`]), set: (k, v) => { disk[`${ns}.${k}`] = v; } };
}
function load(ns) {
  const m = { exports: {} };
  new Function("script", "module", "exports", "require", source)(storeFor(ns), m, m.exports, requireSibling);
  return m.exports;
}
function reload() {
  if (globalThis.__nucLobby) delete globalThis.__nucLobby.routes;
  return { divan: load("divan"), bal: load("bal") };
}

const W = (x, y, z) => ({ x, y, z, type: "WALK" });
const E = (x, y, z) => ({ x: x + 0.5, y: y + 1, z: z + 0.5, block: { x, y, z }, type: "ETHERWARP" });
const DIVAN = { x: 753.5, y: 88, z: 475.5 }, BAL = { x: 653.5, y: 78, z: 367.5 }, START = W(513.5, 106, 526.5);
const divanRoute = [START, W(560, 110, 520), E(696, 128, 546), E(718, 116, 536), W(753.5, 88, 475.5)];
const balRoute = [START, E(542, 123, 496), E(657, 123, 398), E(653, 77, 367), W(653.5, 78, 367.5)];
const yes = () => true;
let bad = 0;
const check = (name, ok) => { if (ok) console.log(`OK ${name}`); else { bad++; console.log(`BAD ${name}`); } };

let s = reload();
s.divan.record(DIVAN, divanRoute, 14000);
s.bal.record(BAL, balRoute, 10000);
check("each copy saves only its own route", JSON.parse(disk["divan.keptRoutes"]).length === 1 && JSON.parse(disk["bal.keptRoutes"]).length === 1);

s = reload();
check("after a reload both routes are back", s.divan.count() === 2);
const hit = s.divan.find(DIVAN, START, yes, null, 0);
check("the restored divan route replays from the nucleus", !!hit && hit.nodes.length >= 4 && hit.nodes[hit.nodes.length - 1].x === 753.5);

// bal's copy forgets divan's route (a landing gone): divan's store follows
s.bal.forget(hit.route);
check("a route forgotten by another copy leaves its owner's store", JSON.parse(disk["divan.keptRoutes"]).length === 0 && JSON.parse(disk["bal.keptRoutes"]).length === 1);
s = reload();
check("and stays gone after the next reload", s.divan.count() === 1 && !s.divan.find(DIVAN, START, yes, null, 0));

// a lobby change without a world load seen (the reload happened in a new lobby): the server id rules the route out
fakePolinex.lobby("mini2B");
s = reload();
check("a restored route from another lobby isn't replayed", !s.bal.find(BAL, START, yes, null, 3));
check("and is dropped from the store", JSON.parse(disk["bal.keptRoutes"]).length === 0);

fakePolinex.lobby("mini1A");
s = reload();
s.divan.record(DIVAN, divanRoute, 14000);
s.bal.clearLobby();
check("a world load clears every copy's store", JSON.parse(disk["divan.keptRoutes"]).length === 0 && JSON.parse(disk["bal.keptRoutes"]).length === 0);

// a slow route looked past once: the cheaper one that replaces it isn't looked past again, after a reload too
s = reload();
s.bal.record(BAL, balRoute, 30000);
s.bal.find(BAL, START, yes, null, 3).route.explored = true;
const better = s.bal.record(BAL, balRoute, 25000);
check("a route replacing an explored one counts as explored", !!better && better.explored === true);
s = reload();
const back = s.bal.find(BAL, START, yes, null, 3);
check("and still does after a reload", !!back && back.route.explored === true);

// the lobby is the server id: none yet means nothing is kept, another server's route is forgotten with both named
fakePolinex.lobby(null);
// past the 2 min a dropped-out server id is kept for
now += 130000;
const allStructs = structs;
structs = [];
s = reload();
check("with no server id and nothing from the scanner yet nothing is kept", s.divan.record(DIVAN, divanRoute, 14000) === null && s.divan.skipped() === "no lobby id yet");
// streamer mode (11-22): no server id, but the scanner's structures name the lobby, so the route is kept
structs = allStructs;
now += 1000;
s = reload();
check("with no server id the scanner's structures name the lobby and the route is kept", s.divan.record(DIVAN, divanRoute, 14000) !== null && !!s.divan.find(DIVAN, START, yes, null, 0));
s = reload();
fakePolinex.lobby("mini1A");
s.divan.record(DIVAN, divanRoute, 14000);
// a cut-off read of the same id mid-world (11-11: "m74CV" read as "m74C") changes nothing
fakePolinex.lobby("mini1");
check("a cut-off read of the server id keeps the route", !!s.divan.find(DIVAN, START, yes, null, 0));
// within a world a new id counts once it has read the same for 2s
fakePolinex.lobby("mini3C");
s.divan.find(DIVAN, START, yes, null, 0);
const realNow = Date.now;
Date.now = () => realNow() + 2500;
const said = [];
check("a route kept on another server isn't replayed", !s.divan.find(DIVAN, START, yes, (k, m) => said.push(m), 0));
Date.now = realNow;
check("and the log names both servers", said.some((m) => m === "kept route forgotten: kept in mini1A, this lobby is mini3C"));
// saves from before the server id (scanner witness points only) are skipped on load
disk["divan.keptRoutes"] = JSON.stringify([{ goal: DIVAN, witness: [{ name: "Goblin King", x: 520, y: 89, z: 643 }], ms: 14000, keptAt: 5, nodes: divanRoute }]);
delete disk["bal.keptRoutes"];
s = reload();
check("an old witness-only save isn't restored", s.divan.count() === 0);
fakePolinex.lobby("mini1A");

if (globalThis.__nucLobby) delete globalThis.__nucLobby.routes;
const plain = { exports: {} };
new Function("module", "exports", "require", source)(plain, plain.exports, requireSibling);
plain.exports.record(DIVAN, divanRoute, 14000);
check("no script store (dev harness): still keeps routes in memory", plain.exports.count() === 1);

console.log(bad ? `routemem reload: ${bad} BAD` : "routemem reload: all OK");
