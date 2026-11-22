// dry run of the governor planner's per-area leg times. prints "OK <name>" or "BAD <name>"
// usage: node dev/planner_dry.js <planner.js>
const fakePolinex = require("./fake_polinex");
const path = require("path");
const { plan, fromLoot, chooseLeg } = require(path.resolve(process.argv[2]));
const NUC = { x: 513.5, y: 106, z: 526.5 }, LOOT = { x: 513.5, y: 106, z: 551.5 };
const BAL = { x: 653, y: 78, z: 367 }, DIVAN = { x: 753, y: 88, z: 475 };
const model = (legs) => ({ speed: 14, overheadS: 2, nucWarpS: 1, nucleus: NUC, legs });
const balTask = { key: "bal", start: BAL, end: BAL, workS: 48, nucAfter: true };
let bad = 0;
const check = (name, ok, why) => { if (ok) console.log(`OK ${name}`); else { bad++; console.log(`BAD ${name}: ${why}`); } };

let l = fromLoot(model({}), LOOT, balTask);
check("nothing timed yet: the loot spot walks", !l.warp, JSON.stringify(l));

l = fromLoot(model({ "bal@loot": { s: 25, to: BAL }, "bal@nuc": { s: 14, to: BAL } }), LOOT, balTask);
check("bal timed 25s walking, 14s from the warp spot: warps first", l.warp && Math.abs(l.seconds - 15) < 1e-9 && l.direct === 25, JSON.stringify(l));

l = fromLoot(model({ "bal@loot": { s: 16, to: BAL }, "bal@nuc": { s: 14, to: BAL } }), LOOT, balTask);
check("a warp that wins by less than the margin still walks", !l.warp, JSON.stringify(l));

l = fromLoot(model({ "bal@loot": { s: 25, to: { x: 400, y: 60, z: 600 } }, "bal@nuc": { s: 14, to: BAL } }), LOOT, balTask);
check("a loot time to another lobby's bal is ignored", !l.warp && l.direct < 25, JSON.stringify(l));

l = fromLoot(model({ "bal@nuc": { s: 14, to: BAL } }), LOOT, balTask);
check("only the warp spot timed: still walks (no loot time to beat)", !l.warp, JSON.stringify(l));

const c = chooseLeg(model({ "divan@nuc": { s: 30, to: DIVAN } }), NUC, DIVAN, "divan");
check("a nucleus leg uses its timed seconds", Math.abs(c.viaNuc - 31) < 1e-9, JSON.stringify(c));

const p = plan({ model: model({ "bal@loot": { s: 25, to: BAL }, "bal@nuc": { s: 14, to: BAL } }), pos: LOOT, forceWarp: false, directFirst: true, tasks: [balTask], balFirst: true });
check("a run from the loot spot plans bal via the warp", p.leg.warp && p.next.key === "bal", JSON.stringify(p.leg));

// contested: bal shakes in 10s, others likely kill him 43s after that, next shake ~140s after his first
const PREC = { x: 620, y: 112, z: 636 };
const prec = { key: "precursor", start: PREC, end: PREC, workS: 40, nucAfter: true };
const m2 = model({ "bal@nuc": { s: 14, to: BAL }, "precursor@nuc": { s: 6, to: PREC } });
const contestedBal = { ...balTask, workS: 20, fightableAtS: 10, missAtS: 53, nextS: 150 };
let q = plan({ model: m2, pos: NUC, forceWarp: false, tasks: [contestedBal, prec] });
check("contested: bal before a 40s module that would make us late for him", q.next.key === "bal" && q.legs[1].missed === 0, JSON.stringify(q.order));
const balLast = require(path.resolve(process.argv[2])).simulate(m2, [prec, contestedBal], NUC, false, false);
check("late to a contested bal waits for his next chance", balLast.legs[1].missed === 1 && balLast.legs[1].waitS > 80, JSON.stringify(balLast.legs[1]));
const calm = require(path.resolve(process.argv[2])).simulate(m2, [prec, { ...contestedBal, missAtS: undefined, nextS: undefined }], NUC, false, false);
check("an uncontested bal costs nothing for being late", calm.legs[1].missed === 0 && calm.legs[1].waitS === 0, JSON.stringify(calm.legs[1]));

// goblin's den: the guards' kick ~3s after the claim before a straight leg out; a warp goes at once
const JG = { x: 371, y: 115, z: 491 };
const KBAL = { x: 310, y: 62, z: 625 }, KING = { x: 300, y: 121, z: 567 }, DEN = { x: 428, y: 135, z: 645 };
const mk = model({ "bal@nuc": { s: 11, to: KBAL }, "goblin@nuc": { s: 7, to: KING }, "bal@goblin": { s: 9, to: KBAL, from: DEN }, "goblin@bal": { s: 6, to: KING, from: KBAL } });
const mk11 = model({ "bal@nuc": { s: 11, to: KBAL }, "bal@goblin": { s: 11, to: KBAL, from: DEN } });
let k = chooseLeg(mk11, DEN, KBAL, "bal", "goblin", 3.2);
check("kick: bal 11s straight from the den +3.2s loses to the warp (12s, it wins by the margin)", k.warp && Math.abs(k.direct - 14.2) < 1e-9, JSON.stringify(k));
k = chooseLeg(mk11, DEN, KBAL, "bal", "goblin", 0);
check("kick: without it the same leg goes straight", !k.warp, JSON.stringify(k));
k = chooseLeg(mk, DEN, KBAL, "bal", "goblin", 0);
check("kick: once it's past, a 9s straight leg goes at once", !k.warp && k.seconds === 9, JSON.stringify(k));
const kt = (w) => [{ key: "goblin", start: KING, end: DEN, workS: 12, exitWaitS: w }, { key: "bal", start: KBAL, end: KBAL, workS: 20 }];
const k0 = plan({ model: mk, pos: NUC, forceWarp: false, tasks: kt(0) });
const k3 = plan({ model: mk, pos: NUC, forceWarp: false, tasks: kt(3.2) });
check("kick: priced in, goblin moves to the end of the chain (bal > goblin, was goblin > bal)", k0.order.join(">") === "goblin>bal" && k3.order.join(">") === "bal>goblin", `${k0.order} / ${k3.order}`);
const kj = plan({ model: model({ "goblin@nuc": { s: 7, to: KING }, "jungle@nuc": { s: 18, to: JG }, "jungle@goblin": { s: 9, to: JG, from: DEN } }), pos: NUC, forceWarp: false,
  tasks: [{ key: "goblin", start: KING, end: DEN, workS: 12, exitWaitS: 3.2 }, { key: "jungle", start: JG, end: JG, workS: 25, nucAfter: true }] });
check("kick: goblin then straight to a near jungle with the 3.2s in it", kj.order.join(">") === "goblin>jungle" && !kj.legs[1].warp && Math.abs(kj.legs[1].seconds - 12.2) < 1e-9, JSON.stringify(kj.legs));
console.log(bad ? `planner: ${bad} BAD` : "planner: all OK");
