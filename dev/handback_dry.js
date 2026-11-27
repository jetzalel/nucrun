// handback dry run: what happens after a detector-macro takeover ends without handing back.
// usage: node dev/handback_dry.js (prints one line per case)
const path = require("path");
const createHandback = require(path.join(__dirname, "..", "src", "governor", "handback.js"));

function play(label, events) {
  const h = createHandback(1500);
  let out = "still waiting";
  for (let t = 0; t <= 5000; t += 50) {
    for (const e of events) if (e.at === t) { if (e.kind === "ended") h.ended("interrupted", t); else if (e.kind === "detector") h.wantDetector(); else h[e.kind](t); }
    const r = h.step(t);
    if (r) {
      out = r.stop ? `stop: ${r.stop} at ${t}ms` : r.detector ? `detector: ${r.detector} at ${t}ms` : `start: ${r.start} at ${t}ms`;
      break;
    }
  }
  console.log(`${label}: ${out}`);
}

play("gave up", [{ kind: "ended", at: 100 }]);
play("panic before", [{ kind: "panic", at: 50 }, { kind: "ended", at: 100 }]);
play("panic after", [{ kind: "ended", at: 100 }, { kind: "panic", at: 600 }]);
play("old panic", [{ kind: "panic", at: 50 }, { kind: "ended", at: 2000 }]);
play("failsafe", [{ kind: "ended", at: 100 }, { kind: "failsafe", at: 400 }]);
// divan asks for its detector macro again (it switched itself off): same wait and checks, then the detector, not nuc run
play("detector again", [{ kind: "ended", at: 100 }, { kind: "detector", at: 100 }]);
play("detector again, panic", [{ kind: "ended", at: 100 }, { kind: "detector", at: 100 }, { kind: "panic", at: 300 }]);
play("detector again, failsafe", [{ kind: "ended", at: 100 }, { kind: "detector", at: 100 }, { kind: "failsafe", at: 400 }]);
