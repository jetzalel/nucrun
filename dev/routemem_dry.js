// dry run of routemem's trims on recorded routes. prints "OK <name>" or "BAD <name>: why" per case
// usage: node routemem_dry.js <routemem.js>
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
global.on = () => {};
global.skyblock = { chStructures: () => [{ name: "Goblin King", x: 520, y: 89, z: 643 }] };
const m = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(process.argv[2], "utf8"))(m, m.exports, () => ({}));
const { cutBacktracks, cutRepeats, record, find, clearLobby } = m.exports;

const W = (x, y, z) => ({ x, y, z, type: "WALK" });
const E = (x, y, z) => ({ x: x + 0.5, y: y + 1, z: z + 0.5, block: { x, y, z }, type: "ETHERWARP" });
const show = (ns) => ns.map((n) => `${n.type[0]}(${n.x},${n.y},${n.z})`).join(" ");
let bad = 0;
function check(name, got, want) {
  if (show(got) === show(want)) console.log(`OK ${name}`);
  else {
    bad++;
    console.log(`BAD ${name}:\n  got  ${show(got)}\n  want ${show(want)}`);
  }
}

// the 11-04 divan replay: walked 27 past (651, 94, 507), then warped back onto it
check("a warp back onto a spot walked past cuts the walk beyond it",
  cutBacktracks([W(637.5, 100, 506.5), W(645, 96, 508), W(653.15, 95, 510.5), W(658, 96, 508), W(664.5, 96, 506.5), E(651, 94, 507), E(661, 96, 550), W(656.5, 97, 552.5)]),
  [W(637.5, 100, 506.5), W(645, 96, 508), W(653.15, 95, 510.5), W(651.5, 95, 507.5), E(661, 96, 550), W(656.5, 97, 552.5)]);
check("a warp onward, nowhere near the walk behind, stays",
  cutBacktracks([W(0, 60, 0), W(10, 60, 0), W(20, 60, 0), E(60, 59, 0)]),
  [W(0, 60, 0), W(10, 60, 0), W(20, 60, 0), E(60, 59, 0)]);
check("a warp back that saves little stays (a short step past)",
  cutBacktracks([W(0, 60, 0), W(10, 60, 0), W(13, 60, 0), E(10, 59, 2), E(40, 59, 2)]),
  [W(0, 60, 0), W(10, 60, 0), W(13, 60, 0), E(10, 59, 2), E(40, 59, 2)]);
check("a warp back onto the walk but a floor below stays (different level)",
  cutBacktracks([W(0, 60, 0), W(10, 60, 0), W(20, 60, 0), W(30, 60, 0), E(10, 54, 1), E(40, 54, 1)]),
  [W(0, 60, 0), W(10, 60, 0), W(20, 60, 0), W(30, 60, 0), E(10, 54, 1), E(40, 54, 1)]);
// the 11-04 bal replay: the trip's mid-air start off /warp nucleus, then the kept route's own start beside it
check("back-to-back walk nodes on one spot keep only the later one",
  cutRepeats([W(513.5, 106.42, 526.5), W(513.5, 106.27, 526.5), W(513.5, 106, 526.5), W(511.5, 107.5, 521.5), E(506, 72, 491), W(500, 70, 480)]),
  [W(513.5, 106, 526.5), W(511.5, 107.5, 521.5), E(506, 72, 491), W(500, 70, 480)]);
check("a warp landing beside the walk node before it stays",
  cutRepeats([W(0, 60, 0), W(10, 60, 0), E(10, 59, 0), W(20, 60, 0)]),
  [W(0, 60, 0), W(10, 60, 0), E(10, 59, 0), W(20, 60, 0)]);
// the 11-04 goblin king lobby: 5 warps kept from 25 past the nucleus drop, 10 warps kept from the drop itself
const king = { x: 520.5, y: 89, z: 643.5 }, drop = { x: 513.5, y: 106, z: 526.5 };
const west = [W(513.5, 106, 551.5), E(481, 114, 548), E(466, 118, 565), E(486, 108, 596), E(499, 98, 617), E(503, 94, 637), W(518.5, 90, 644.5)];
const east = [W(513.5, 106, 526.5), W(521.5, 106, 548.5), E(546, 115, 551), E(560, 118, 562), W(559.5, 119, 570.5), E(565, 119, 588), W(558.5, 114, 597.5), E(558, 113, 604), E(557, 107, 607), E(549, 102, 625), E(545, 99, 635), E(528, 96, 631), E(523, 92, 637), E(523, 89, 646), W(523.5, 90, 646.5)];
const yes = () => true;
const result = (name, ok, why) => { if (!ok) bad++; console.log(`${ok ? "OK" : "BAD"} ${name}${ok ? "" : `: ${why}`}`); };
clearLobby();
record(king, west, 8870);
record(king, east, 7580);
let h = find(king, drop, yes, null, 10);
result("near join only: the route starting at the drop", h && h.route.nodes.length === east.length && h.gap < 1, h && `${h.route.nodes.length} nodes, gap ${h.gap}`);
h = find(king, drop, yes, null, 10, { far: true });
result("far join: the 5-warp route 25 off beats 10 warps from here", h && h.route.nodes.length === west.length && h.gap > 20 && h.at === 0, h && `${h.route.nodes.length} nodes, gap ${h.gap.toFixed(1)}, at ${h.at}`);
const skip = new Set([h.route]);
h = find(king, drop, yes, null, 10, { far: true, skip });
result("far join skipped after the way onto it failed: back to the near one", h && h.route.nodes.length === east.length, h && `${h.route.nodes.length} nodes`);
h = find(king, { x: 513.5, y: 106, z: 470 }, yes, null, 10, { far: true });
result("nothing joins from 56 off", !h, h && `joined ${h.route.nodes.length} nodes`);
clearLobby();
record(king, east, 7580);
const eastFew = [W(513.5, 106, 526.5), W(513.5, 106, 551.5), E(481, 114, 548), E(486, 108, 596), E(503, 94, 637), W(518.5, 90, 644.5)];
const kept = record(king, eastFew, 9500);
result("same start: 3 warps in 9.5s replaces 10 warps in 7.6s", !!kept && find(king, drop, yes, null, 10).route === kept, "kept the 10-warp one");
const slower = record(king, east, 7000);
result("same start: 10 warps in 7.0s doesn't replace it", !slower, "replaced it");
console.log(bad ? `${bad} BAD` : "routemem: all OK");
