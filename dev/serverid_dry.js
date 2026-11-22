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
now += 600;
ok(read() === null, "nothing to read: null");
console.log("serverid: done");
