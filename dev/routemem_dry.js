// dry run of routemem's trims on recorded routes. prints "OK <name>" or "BAD <name>: why" per case
// usage: node routemem_dry.js <routemem.js>
const fs = require("fs");
global.on = () => {};
global.skyblock = { chStructures: () => [] };
const m = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(process.argv[2], "utf8"))(m, m.exports, () => ({}));
const { cutBacktracks, cutRepeats } = m.exports;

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
console.log(bad ? `${bad} BAD` : "routemem: all OK");
