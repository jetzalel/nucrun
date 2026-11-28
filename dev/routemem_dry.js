// dry run of routemem's trims on recorded routes. prints "OK <name>" or "BAD <name>: why" per case
// usage: node routemem_dry.js <routemem.js>
const fakePolinex = require("./fake_polinex");
const fs = require("fs");
global.on = () => {};
global.skyblock = { chStructures: () => [{ name: "Goblin King", x: 520, y: 89, z: 643 }] };
const m = { exports: {} };
new Function("module", "exports", "require", fs.readFileSync(process.argv[2], "utf8"))(m, m.exports, (p) => require(require("path").resolve(require("path").dirname(process.argv[2]), p)));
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

// 11-19 goblin, every replay off /warp nucleus: a warp 33 out onto (502, 106, 557), a walk 8 back to the next warp's
// cast spot (499.5, 106, 549.5), then that warp onto (480, 114, 548)
check("a warp past the next warp's cast spot, then a walk back to it, warps onto the cast spot instead",
  cutBacktracks([W(513.5, 106, 526.5), E(502, 105, 556), W(499.5, 106, 549.5), E(480, 113, 547), W(470.5, 117.5, 567.5)]),
  [W(513.5, 106, 526.5), { x: 499.5, y: 106, z: 549.5, block: { x: 499, y: 105, z: 549 }, type: "ETHERWARP" }, E(480, 113, 547), W(470.5, 117.5, 567.5)]);
check("a warp on, then a walk further on to the next warp's cast spot, stays",
  cutBacktracks([W(0, 60, 0), E(30, 59, 0), W(36, 60, 0), E(70, 59, 0), W(75, 60, 0)]),
  [W(0, 60, 0), E(30, 59, 0), W(36, 60, 0), E(70, 59, 0), W(75, 60, 0)]);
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
const I = (x, y, z) => ({ x: x + 0.5, y: y + 1, z: z + 0.5, block: { x, y, z }, type: "IT" });
// 11-18 jungle, every replay: IT onto (410, 114, 422), on to (396, 114, 433), then a warp back onto (413, 116, 417)
check("hops out and a warp back beside where they started are cut to the warp from there",
  cutBacktracks([I(477, 114, 482), I(410, 114, 422), I(396, 114, 433), E(413, 116, 417), W(412.5, 117, 409.5), I(379, 101, 399)]),
  [I(477, 114, 482), I(410, 114, 422), E(413, 116, 417), W(412.5, 117, 409.5), I(379, 101, 399)]);
check("hops on that only pass near an earlier node stay",
  cutBacktracks([I(0, 59, 0), I(30, 59, 0), I(36, 59, 4), I(70, 59, 0)]),
  [I(0, 59, 0), I(30, 59, 0), I(36, 59, 4), I(70, 59, 0)]);
// 11-20 precursor, every replay: down to (578, 111, 705) and on through the caves, then back up onto (572, 116, 681)
const pcrTail = [E(576, 125, 681), E(581, 129, 697), E(592, 136, 741), E(624, 133, 767), E(642, 133, 761), E(661, 110, 781)];
const IE = (x, y, z) => ({ ...E(x, y, z), type: "IT" });
check("a far hop back beside an earlier node after a long way round goes as IT from that node",
  cutBacktracks([W(513.5, 106, 551.5), I(563, 120, 566), I(563, 121, 616), I(573, 117, 626), I(573, 126, 659), E(578, 111, 705), W(576.5, 110, 708.5), I(576, 109, 720), E(603, 98, 744), I(628, 88, 766), I(651, 85, 795), E(609, 94, 754), E(577, 108, 715), E(572, 116, 681), W(572.5, 118, 676.5), ...pcrTail]),
  [W(513.5, 106, 551.5), I(563, 120, 566), I(563, 121, 616), I(573, 117, 626), I(573, 126, 659), IE(572, 117, 676), ...pcrTail]);
check("a far hop that's no long way round stays",
  cutBacktracks([I(0, 59, 0), I(12, 59, 10), I(24, 59, 0), I(70, 59, 0)]),
  [I(0, 59, 0), I(12, 59, 10), I(24, 59, 0), I(70, 59, 0)]);
check("a far hop back that climbs more than IT likes stays",
  cutBacktracks([I(0, 59, 0), I(30, 59, 0), I(30, 59, 30), I(0, 75, 20), I(-40, 75, 20)]),
  [I(0, 59, 0), I(30, 59, 0), I(30, 59, 30), I(0, 75, 20), I(-40, 75, 20)]);
// 11-20 precursor, every trip: the IT chain stopped at (568, 117, 564), then a climb back onto the ledge to IT on north
check("an IT landing, a short walk sideways, then a hop: IT onto the walk's end",
  cutBacktracks([W(513.5, 106, 526.5), I(568, 116, 564), W(567.5, 118, 565.5), W(565.5, 119, 565.5), W(563.5, 121, 566.5), I(563, 121, 616), I(573, 117, 626)]),
  [W(513.5, 106, 526.5), I(563, 120, 566), I(563, 121, 616), I(573, 117, 626)]);
check("an IT landing, then a walk on toward the next hop's landing, stays",
  cutBacktracks([W(0, 60, 0), I(20, 59, 0), W(26, 60, 0), W(32, 60, 0), I(70, 59, 0)]),
  [W(0, 60, 0), I(20, 59, 0), W(26, 60, 0), W(32, 60, 0), I(70, 59, 0)]);
check("a warp landing, then a short walk sideways, stays (warps need sight)",
  cutBacktracks([W(0, 60, 0), E(20, 59, 0), W(20.5, 60, 6), I(20, 59, 50)]),
  [W(0, 60, 0), E(20, 59, 0), W(20.5, 60, 6), I(20, 59, 50)]);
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
// 11-24 m119BR goblin: IT, 4 walked onto a ledge, IT on. replayed as an IT onto the ledge that lands 2 off every time
clearLobby();
const { missedLanding, slower: timeSlower } = m.exports;
const ledge = [W(513.5, 106, 526.5), I(397, 84, 567), W(395.5, 85, 563.5), W(393.5, 85, 559.5), I(369, 79, 567), I(340, 83, 547)];
const gk = { x: 331.5, y: 84, z: 548.5 };
const lr = record(gk, ledge, 10600);
h = find(gk, drop, yes, null, 10);
result("the walk onto the ledge is replayed as an IT onto it", h && h.nodes.some((n) => n.type === "IT" && n.block.x === 393), h && show(h.nodes));
const said = missedLanding(lr, { x: 393, y: 84, z: 559 }, { x: 392.5, y: 83.5, z: 561.5, block: { x: 392, y: 83, z: 561 } });
h = find(gk, drop, yes, null, 10);
result("missed, it's walked onto again", /^walks to/.test(said) && h && h.nodes.some((n) => n.type === "WALK" && n.x === 393.5) && !h.nodes.some((n) => n.type === "IT" && n.block.x === 393), `${said} ${h && show(h.nodes)}`);
const said2 = missedLanding(lr, { x: 369, y: 79, z: 567 }, { x: 367.5, y: 79, z: 566.5, block: { x: 367, y: 78, z: 566 } });
result("a real landing that missed moves to where it landed", /^lands on/.test(said2) && lr.nodes.some((n) => n.block.x === 367), said2);
result("a slow replay re-times the route, a quick one doesn't", !timeSlower(lr, 11000) && timeSlower(lr, 16200) && lr.ms === 13400, `${lr.ms}`);
// 11-26: blatant replayed IT routes kept with it off (every trip but goblin's IT'd). each mode keeps its own routes
clearLobby();
const modeGoal = { x: 600.5, y: 80, z: 600.5 }, modeFrom = { x: 513.5, y: 106, z: 526.5 };
globalThis.__nucBlatant = () => false;
const normalR = record(modeGoal, [W(513.5, 106, 526.5), I(560, 100, 560), I(600, 79, 600)], 6000);
globalThis.__nucBlatant = () => true;
result("blatant doesn't replay a route kept with it off", !!normalR && !find(modeGoal, modeFrom, yes, null, 10) && !m.exports.near(modeGoal, modeFrom), "found it");
result("blatant doesn't keep a trip that used IT", !record(modeGoal, [W(513.5, 106, 526.5), I(560, 100, 560), I(600, 79, 600)], 6000) && /instant transmission/.test(m.exports.skipped()), m.exports.skipped());
const blatR = record(modeGoal, [W(513.5, 106, 526.5), E(550, 100, 550), E(600, 79, 600)], 4000);
const bHit = find(modeGoal, modeFrom, yes, null, 10);
result("blatant keeps and replays its own warps", !!blatR && blatR.mode === "blatant" && bHit && bHit.route === blatR, bHit && show(bHit.nodes));
globalThis.__nucBlatant = () => false;
const nHit = find(modeGoal, modeFrom, yes, null, 10);
result("off again, the IT route is still there and the warp one isn't used", nHit && nHit.route === normalR && m.exports.count() === 2, nHit && show(nHit.nodes));
globalThis.__nucBlatant = () => true;
for (let i = 0; i < 65; i++) record({ x: 1000 + i * 20, y: 80, z: 600.5 }, [W(900 + i * 20, 106, 526.5), E(950 + i * 20, 100, 560), E(1000 + i * 20, 79, 600)], 4000);
globalThis.__nucBlatant = () => false;
const modeKept = find(modeGoal, modeFrom, yes, null, 10);
result("a full blatant pool doesn't push the normal routes out", modeKept && modeKept.route === normalR, `${m.exports.count()} kept`);
delete globalThis.__nucBlatant;
clearLobby();
// 11-25 bal: the way from the drop stalled on 4 of 5 replays, the one that warps first didn't
clearLobby();
const { stalled, unstalled } = m.exports;
const balStand = { x: 591.5, y: 76, z: 661.5 }, balNear = { x: 595, y: 76, z: 661.5 };
const direct = record(balNear, [W(513.5, 106, 526.5), I(591, 75, 661)], 5000);
const viaWarp = record(balStand, [W(513.5, 106, 526.5), E(514, 105, 550), I(596, 75, 661)], 5200);
result("the route ending nearest the goal goes first", find(balNear, drop, yes, null, 10).route === direct, "took the other");
stalled(direct, { x: 545.5, y: 116, z: 551.5 });
result("one stall changes nothing", find(balNear, drop, yes, null, 10).route === direct, "took the other");
stalled(direct, { x: 545.5, y: 117, z: 552 });
result("stalled at the same spot two trips running: the other one goes first", !!viaWarp && find(balNear, drop, yes, null, 10).route === viaWarp, "took the stalled one");
unstalled(direct);
result("a clean trip puts it back", find(balNear, drop, yes, null, 10).route === direct, "took the other");
stalled(direct, { x: 530, y: 116, z: 530 });
result("a stall somewhere else starts the count again", direct.stall.n === 1, `${direct.stall.n}`);
// /nucforget
const forgotN = m.exports.forgetMine();
result("every route kept is forgotten", forgotN > 0 && m.exports.count() === 0 && !find(balNear, drop, yes, null, 10), `${forgotN}`);
result("a trip under way when they were isn't kept", !record(balNear, [W(513.5, 106, 526.5), I(591, 75, 661)], 5000) && /nucforget/.test(m.exports.skipped()), m.exports.skipped());
console.log(bad ? `${bad} BAD` : "routemem: all OK");
