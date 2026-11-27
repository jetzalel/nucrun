// debug log (user 11-22): a full record of each Nuc Run in latest.log, tagged [DBG] and numbered per run, so one run
// can be cut out and read on its own (node dev/debuglog.js). polinex gives scripts no file writes, so latest.log is
// the file. it adds what the module traces don't: every chat line in and command out, screens, held item, teleports,
// macro state, a snapshot each second, the module run events, and a settings/hotbar header. module trace lines stay
// as they are and land between these, so the cut-out run reads in order.
// game reads go through env so dev/debuglog_dry.js runs it with fakes. hooks on the network thread only queue (push);
// lines are written from tick()

const SNAP_TICKS = 20;          // a snapshot line a second
const TAIL_MS = 10000;          // keep logging this long after a run ends (hand-backs, the death screen, a restart)
const TELEPORT_BLOCKS = 5;      // a jump this far in one tick is a teleport (warp, setback, etherwarp)
const ACTIONBAR_REPEAT_MS = 2000; // the action bar redraws every second: log a line again only after this
const MAX_LINE = 700;

const r1 = (n) => (typeof n === "number" && isFinite(n) ? Math.round(n * 10) / 10 : n);
const r2 = (n) => (typeof n === "number" && isFinite(n) ? Math.round(n * 100) / 100 : n);
const fmtPos = (p) => (p ? `(${r2(p.x)}, ${r2(p.y)}, ${r2(p.z)})` : "?");
const clean = (s) => String(s === undefined || s === null ? "" : s).replace(/§./g, "").replace(/\s+/g, " ").trim();

function safe(fn, fallback) {
  try {
    const v = fn();
    return v === undefined ? fallback : v;
  } catch (e) {
    return fallback;
  }
}

function createDebugLog(env) {
  const { write, enabled, now = () => Date.now() } = env;
  const read = env.read || {};
  const store = env.store || { get: () => null, set: () => {} };
  const queue = [];
  let run = null;             // { n, startedAt, endedAt, counts, ticks }
  let last = {};              // last values seen, for change lines
  let actionBar = { text: "", at: 0 };

  const t = () => (run ? `${((now() - run.startedAt) / 1000).toFixed(2)}s` : "-");
  function line(kind, msg) {
    if (!run) return;
    run.counts[kind] = (run.counts[kind] || 0) + 1;
    let s = `[DBG] #${run.n} ${t()} ${kind} ${msg}`;
    if (s.length > MAX_LINE) s = s.slice(0, MAX_LINE) + " ...";
    write(s);
  }
  const active = () => !!run && (!run.endedAt || now() - run.endedAt < TAIL_MS);

  function snapshot() {
    const p = safe(read.pos, null);
    const mana = safe(read.mana, null);
    const parts = [
      `pos ${fmtPos(p)}`,
      `look ${r1(safe(read.yaw, "?"))}/${r1(safe(read.pitch, "?"))}`,
      safe(read.onGround, false) ? "ground" : "air",
      `hp ${r1(safe(read.health, "?"))}`,
      mana ? `mana ${Math.round(mana.current)}/${Math.round(mana.max)}` : "mana ?",
      `held ${safe(read.heldSlot, "?")}:${clean(safe(read.heldItem, "")) || "empty"}`,
      `gui ${clean(safe(read.gui, "")) || "none"}`,
      `macro ${clean(safe(read.macroState, "")) || "?"}`,
      `tps ${r1(safe(read.tps, "?"))}`,
      `fps ${safe(read.fps, "?")}`,
    ];
    return parts.join(", ");
  }

  function begin() {
    const n = (Number(store.get("dbgRun")) || 0) + 1;
    store.set("dbgRun", String(n));
    run = { n, startedAt: now(), endedAt: 0, counts: {}, ticks: 0 };
    last = {};
    line("START", `run ${n} at ${new Date(now()).toISOString()}, mc ${safe(read.mcVersion, "?")}, script ${safe(read.scriptName, "?")}`);
    line("WHERE", `${safe(read.location, "?")} / ${clean(safe(read.area, "")) || "?"}, lobby ${safe(read.lobby, "") || "none"}, ${snapshot()}`);
    const board = clean(safe(read.scoreboard, ""));
    if (board) line("BOARD", board);
    const settings = safe(read.settings, []) || [];
    if (settings.length) line("SETTINGS", settings.map(([k, v]) => `${k}=${typeof v === "object" ? JSON.stringify(v) : v}`).join(", "));
    const hotbar = safe(read.hotbar, []) || [];
    if (hotbar.length) line("HOTBAR", hotbar.map((it, i) => `${i}:${it ? `${clean(it.name)}${it.count > 1 ? ` x${it.count}` : ""}` : "-"}`).join(" | "));
    line("TASK", clean(safe(read.task, "")) || "?");
  }

  function end(reason) {
    if (!run || run.endedAt) return;
    const secs = ((now() - run.startedAt) / 1000).toFixed(1);
    const counts = Object.keys(run.counts).sort().map((k) => `${k} ${run.counts[k]}`).join(", ");
    line("END", `after ${secs}s (${reason || "stopped"}); lines: ${counts}`);
    run.endedAt = now();
  }

  // a value that changed since the last tick gets a line
  function changed(key, value, kind, describe) {
    const v = value === undefined || value === null ? "" : String(value);
    if (last[key] === undefined) {
      last[key] = v;
      return;
    }
    if (last[key] === v) return;
    const was = last[key];
    last[key] = v;
    line(kind, describe ? describe(was, v) : `${was || "none"} -> ${v || "none"}`);
  }

  function tick(running) {
    if (!enabled()) {
      if (run && !run.endedAt) end("debug log switched off");
      queue.length = 0;
      return;
    }
    if (running && (!run || run.endedAt)) begin();
    else if (!running && run && !run.endedAt) end("Nuc Run stopped");
    if (!active()) {
      queue.length = 0;
      return;
    }
    while (queue.length) {
      const [kind, msg] = queue.shift();
      line(kind, msg);
    }
    run.ticks++;
    const p = safe(read.pos, null);
    if (p && last.pos) {
      const d = Math.hypot(p.x - last.pos.x, p.y - last.pos.y, p.z - last.pos.z);
      if (d >= TELEPORT_BLOCKS) line("TELEPORT", `${fmtPos(last.pos)} -> ${fmtPos(p)} (${r1(d)} blocks in a tick)`);
    }
    if (p) last.pos = { x: p.x, y: p.y, z: p.z };
    changed("held", `${safe(read.heldSlot, "?")}:${clean(safe(read.heldItem, "")) || "empty"}`, "HELD");
    changed("macro", clean(safe(read.macroState, "")), "MACRO");
    changed("active", clean(safe(read.activeMacro, "")), "ACTIVE");
    changed("where", `${safe(read.location, "?")} / ${clean(safe(read.area, ""))}`, "AREA");
    changed("lobby", safe(read.lobby, ""), "LOBBY");
    // the task line carries bal's countdown, which changes every second: a TASK line only when the rest changes
    const task = clean(safe(read.task, ""));
    if (task.replace(/Bal [^·]*/g, "Bal").replace(/\(\+?\d+s\)/g, "") !== last.taskKey) {
      if (last.taskKey !== undefined) line("TASK", task);
      last.taskKey = task.replace(/Bal [^·]*/g, "Bal").replace(/\(\+?\d+s\)/g, "");
    }
    const hp = safe(read.health, null);
    if (typeof hp === "number" && typeof last.hp === "number" && Math.abs(hp - last.hp) >= Math.max(2, last.hp * 0.1)) line("HP", `${r1(last.hp)} -> ${r1(hp)}`);
    if (typeof hp === "number") last.hp = hp;
    if (run.ticks % SNAP_TICKS === 1) line("SNAP", snapshot());
  }

  // from any thread: queued, written on the next tick
  function event(kind, msg) {
    if (!run && !enabled()) return;
    queue.push([kind, clean(msg)]);
    if (queue.length > 2000) queue.shift();
  }

  return {
    tick,
    event,
    end,
    running: () => !!run && !run.endedAt,
    run: () => (run ? run.n : 0),
    // the stats bar (hp, defense, mana) also comes in as chat twice a second: no letters in it, so it goes with the
    // action bar's repeat filter (seen in game 11-22)
    chatIn(text) {
      const s = clean(text);
      if (!/\p{L}/u.test(s)) return this.actionBar(s);
      event("CHAT<", s);
    },
    chatOut: (text) => event("CHAT>", text),
    // polinex fires an untitled, unnamed open around every screen change: nothing to read in it
    guiOpen(name, title) {
      if (!clean(title) && (!clean(name) || clean(name) === "null")) return;
      event("GUI", `open "${clean(title)}" (${clean(name)})`);
    },
    guiClose: () => event("GUI", "closed"),
    actionBar(text) {
      const s = clean(text);
      if (!s || (s === actionBar.text && now() - actionBar.at < ACTIONBAR_REPEAT_MS)) return;
      actionBar = { text: s, at: now() };
      event("BAR", s);
    },
    runEvent(key, ev) {
      if (!ev) return;
      const rest = Object.keys(ev).filter((k) => k !== "type").map((k) => `${k}=${typeof ev[k] === "object" ? JSON.stringify(ev[k]) : ev[k]}`).join(" ");
      event("RUN", `${key} ${ev.type || "?"}${rest ? " " + rest : ""}`);
    },
    mark: (note) => event("MARK", note || "(marked)"),
  };
}

module.exports = { createDebugLog };
