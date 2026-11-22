// cuts one Nuc Run out of latest.log into its own file: everything in the log from that run's [DBG] START to its END
// (plus the 10s tail), so the module traces, polinex's own lines and any errors stay in order next to the [DBG] lines.
// usage (from the scripts folder):
//   node dev/debuglog.js                 the last run in ../logs/latest.log (relative to the minecraft folder)
//   node dev/debuglog.js 12              run #12
//   node dev/debuglog.js 12 path\to\latest.log
// writes logs/nuc_debug_<run>.log next to latest.log and prints its path
const fs = require("fs");
const path = require("path");

const START = /\[DBG\] #(\d+) \S+ START /;
const TAIL_MS = 10000;
const stamp = (line) => {
  const m = /^\[(\d\d):(\d\d):(\d\d)\]/.exec(line);
  return m ? (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 : null;
};

// returns { run, text } for run n (or the last run), run 0 when the log has none
function cut(log, n) {
  const lines = log.split(/\r?\n/);
  const starts = [];
  lines.forEach((l, i) => {
    const m = START.exec(l);
    if (m) starts.push({ run: Number(m[1]), i });
  });
  if (!starts.length) return { run: 0, text: "" };
  const pick = n ? starts.filter((s) => s.run === Number(n)).pop() : starts[starts.length - 1];
  if (!pick) return { run: 0, text: "" };
  const endRe = new RegExp(`\\[DBG\\] #${pick.run} \\S+ (END|START) `);
  let end = lines.length - 1;
  for (let i = pick.i + 1; i < lines.length; i++) {
    const next = START.exec(lines[i]);
    if (next && Number(next[1]) !== pick.run) {
      end = i - 1;
      break;
    }
    if (endRe.test(lines[i]) && /\bEND\b/.test(lines[i])) {
      // keep the tail: lines up to TAIL_MS after the END by their [hh:mm:ss] stamp, stopping at the next run
      const at = stamp(lines[i]);
      end = i;
      for (let j = i + 1; j < lines.length; j++) {
        if (START.test(lines[j])) break;
        const s = stamp(lines[j]);
        if (at !== null && s !== null && (s - at + 86400000) % 86400000 > TAIL_MS) break;
        end = j;
      }
      break;
    }
  }
  return { run: pick.run, text: lines.slice(pick.i, end + 1).join("\n") + "\n" };
}

if (require.main === module) {
  const n = process.argv[2] && /^\d+$/.test(process.argv[2]) ? Number(process.argv[2]) : 0;
  const file = process.argv[n ? 3 : 2] || path.resolve(__dirname, "../../../logs/latest.log");
  if (!fs.existsSync(file)) {
    console.error(`no log at ${file}; pass the path to latest.log`);
    process.exit(1);
  }
  const { run, text } = cut(fs.readFileSync(file, "utf8"), n);
  if (!run) {
    console.error(n ? `no debug run #${n} in ${file}` : `no debug run in ${file} (is Debug Log on in the Nuc Run settings?)`);
    process.exit(1);
  }
  const outFile = path.join(path.dirname(file), `nuc_debug_${run}.log`);
  fs.writeFileSync(outFile, text);
  console.log(`run #${run}: ${text.split("\n").length - 1} lines -> ${outFile}`);
}

module.exports = { cut };
