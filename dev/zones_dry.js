// zones.js on its own: the temple's scanner box as trips see it (bounds from the 11-04 lobby, guardian at z 265)
const path = require("path");
const dir = path.resolve(process.argv[2]);
const bounds = [436, 62, 217, 554, 193, 336];
global.skyblock = { chStructures: () => [{ name: "Jungle Temple", x: 440, y: 120, z: 220, bounds }], scoreboard: () => [], area: () => "" };
const zones = require(path.join(dir, "zones.js"));
const logs = [];
const zs = zones.forTrip({ x: 479.5, y: 115, z: 265.5 }, { log: (tag, msg) => logs.push(`${tag} ${msg}`) });
logs.forEach((l) => console.log(l));
const box = zs.find((z) => /bomb zone/.test(z.name));
const land = (x, y, z) => zones.vet([{ type: "ETHERWARP", x, y, z }], zs, { x: 480, y: 120, z: 400 });
let bad = 0;
const check = (ok, what) => { if (!ok) bad++; console.log(`${ok ? "ok " : "BAD"} ${what}`); };
check(box && box.z1 === 329 && box.z0 === 217, `far z edge pulled 7 toward the keeper: z ${box.z0}..${box.z1}`);
check(!land(482, 120, 330), "orange's row (z 330) is landable");
check(!!land(482, 120, 329), "z 329 is still inside");
check(!!land(482, 115, 323), "the temple (z 323) is still no-land");
check(!land(482, 120, 336), "the old edge (z 336) is landable now");
console.log(bad ? `zones: ${bad} BAD` : "zones: all OK");
