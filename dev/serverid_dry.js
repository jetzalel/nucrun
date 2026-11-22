// the shared server id reader (routemem.js, walker.js, travel.js): polinex's serverId, else the scoreboard's date line
// usage: node dev/serverid_dry.js <module dir>
const path = require("path");
require("./fake_polinex");
let lobby = { serverId: null, worldId: 1 };
let board = ["11/22/26 m74CV", "", "Winter 3rd"];
global.skyblock = Object.assign(global.skyblock || {}, { lobby: () => lobby, scoreboard: () => board });
let now = 1795300000000;
Date.now = () => now;
require(path.resolve(process.argv[2], "routemem.js"));
const read = globalThis.__nucServerId;
const ok = (c, what) => console.log(`${c ? "OK " : "BAD"} ${what}`);
ok(read() === "m74CV", "null serverId reads the scoreboard's date line");
board = ["11/22/26 m\u{1F3B2}12AB", "x"];
ok(read() === "m74CV", "the scoreboard is read again only after 0.5s");
now += 600;
ok(read() === "m12AB", "a new scoreboard id after 0.5s, emoji Hypixel puts in the line stripped");
lobby = { serverId: "mini9Z", worldId: 2 };
ok(read() === "mini9Z", "polinex's serverId wins when it has one");
lobby = null;
board = ["no date here"];
now += 1000;
ok(read() === "mini9Z", "serverId dropping out a moment: the last one is kept");
now += 130000;
ok(read() === null, "nothing to read for over 2 min: null");

// streamer mode: no serverId, the scoreboard shows the nick. the structure scanner's points stand in
let structs = [{ name: "Mines of Divan", x: 639, y: 91, z: 484 }, { name: "Jungle Temple", x: 322, y: 117, z: 423 }, { name: "Bal", x: 500, y: 70, z: 800 }];
global.skyblock.chStructures = () => structs;
board = ["SKYBLOCK", "11/21/26 yar", "Early Autumn 9th"];
now += 600;
const first = read();
ok(first === "scan:Jungle Temple@322,423", `streamer mode: the scanner's first structure names the lobby (${first})`);
structs = structs.concat([{ name: "Precursor City", x: 700, y: 80, z: 300 }]);
structs[2] = { name: "Bal", x: 530, y: 70, z: 790 };
now += 600;
ok(read() === first, "more structures loading and bal's point drifting: same lobby");
structs = [{ name: "Mines of Divan", x: 639, y: 91, z: 484 }];
now += 600;
ok(read() === first, "only some structures loaded: same lobby");
structs = [{ name: "Mines of Divan", x: 400, y: 91, z: 300 }, { name: "Jungle Temple", x: 600, y: 117, z: 600 }];
now += 600;
const second = read();
ok(second && second !== first && second === "scan:Jungle Temple@600,600", `two structures moved: a new lobby (${second})`);
structs = [{ name: "Goblin Holdout", x: 300, y: 100, z: 700 }, { name: "Jungle Temple", x: 601, y: 117, z: 599 }];
now += 600;
ok(read() === second, "one new name, one matching: same lobby");
structs = [{ name: "Mines of Divan", x: 100, y: 91, z: 100 }];
now += 600;
ok(read() !== second, "one moved with nothing else matching: a new lobby");
lobby = { serverId: "m12AB", worldId: 3 };
ok(read() === "m12AB", "a real server id still wins over the scanner");

// 11-22 bug report: polinex's serverId flickering m1BJ -> none -> m1BJ must not read as another lobby
structs = [{ name: "Mines of Divan", x: 100, y: 91, z: 100 }, { name: "Jungle Temple", x: 300, y: 117, z: 300 }];
lobby = { serverId: "m1BJ", worldId: 4 };
ok(read() === "m1BJ", "flicker: the server id");
lobby = null;
const flick = [];
for (let i = 0; i < 40; i++) { now += 1000; flick.push(read()); }
ok(flick.every((x) => x === "m1BJ"), `flicker: 40s without it, still m1BJ (${[...new Set(flick)].join(", ")})`);
lobby = { serverId: "m1BJ", worldId: 4 };
ok(read() === "m1BJ", "flicker: back");
lobby = null;
now += 1000;
read();
structs = [{ name: "Mines of Divan", x: 700, y: 91, z: 700 }, { name: "Jungle Temple", x: 900, y: 117, z: 900 }];
now += 1000;
const moved = read();
ok(moved === "scan:Jungle Temple@900,900", `while it's out, the structures moving is a new lobby: the scanner names it (${moved})`);
console.log("serverid: done");
