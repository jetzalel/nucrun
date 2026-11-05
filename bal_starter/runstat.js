// shared nuc run stats (identical copy in each module that runs; edit every copy together).
// times each step, writes one SUMMARY line per run to latest.log, draws a status line on screen, and keeps the
// retry budget: a run that fails a step goes back to an earlier one instead of stopping, up to MAX_RECOVERIES times

const MAX_RECOVERIES = 2;
// failures a retry can't fix: the player stopped it, the game moved on, or an item is missing
const NO_RETRY = /toggled off|died|world changed|health|not in the crystal hollows|hotbar|inventory|out of goblin eggs|no (jungle key|precursor apparatus|goblin egg|metal detector|bow)\b|not earned.*(apparatus|keeper)|no way out from here/i;
// how long the result stays on screen after a run ends
const RESULT_MS = 6000;
const STATUS_Y = 6;
const COLOR_RUN = 0xFFFFFFFF | 0;
const COLOR_OK = 0xFF55FF55 | 0;
const COLOR_FAIL = 0xFFFF5555 | 0;
const COLOR_RETRY = 0xFFFFFF55 | 0;

const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;

// the nuc run governor listens here to hear when a module's run starts, changes step and ends (no-op standalone)
const listeners = [];
const emit = (ev) => { for (const fn of listeners) fn(ev); };

// opts: tag ("[GBH]"), title ("Goblin"), optional slot (status line row, so two modules on screen don't overlap)
module.exports = function createRunStats(opts) {
  let live = null;
  let result = null;

  function closeStep() {
    if (!live || !live.step) return;
    const ms = Date.now() - live.stepAt;
    const s = live.steps.find((x) => x.name === live.step);
    if (s) {
      s.ms += ms;
      s.n++;
    } else live.steps.push({ name: live.step, ms, n: 1 });
  }

  return {
    begin() {
      live = { startedAt: Date.now(), step: null, stepAt: 0, steps: [], recoveries: [], note: null };
      result = null;
      emit({ type: "begin", title: opts.title });
    },

    active: () => live !== null,

    // call from the run's enter(step)
    step(name) {
      if (!live) return;
      closeStep();
      live.step = name;
      live.stepAt = Date.now();
      emit({ type: "step", title: opts.title, step: name });
    },

    // free text shown after the step on the status line (e.g. "Amber 2/5")
    note(text) {
      if (live) live.note = text;
    },

    // readings for the governor that aren't steps (bal's phase from his hp); no listener standalone
    signal(data) {
      if (live) emit({ type: "signal", title: opts.title, ...data });
    },

    recoveries: () => (live ? live.recoveries.length : 0),
    max: MAX_RECOVERIES,

    // true when this failure is worth a retry and the budget has room
    canRecover(reason) {
      return !!live && live.recoveries.length < MAX_RECOVERIES && !NO_RETRY.test(reason || "");
    },

    recover(from, to, reason) {
      if (!live) return;
      live.recoveries.push({ from, to, reason });
      script.log(`${opts.tag} RETRY ${live.recoveries.length}/${MAX_RECOVERIES}: ${from} failed (${reason}), back to ${to}`);
    },

    // ok: true/false; reason: the run's last line. logs the one-line summary and keeps it on screen for a bit
    end(ok, reason) {
      if (!live) return;
      closeStep();
      const total = Date.now() - live.startedAt;
      const steps = live.steps.map((s) => `${s.name} ${secs(s.ms)}${s.n > 1 ? ` (x${s.n})` : ""}`).join(", ") || "no steps";
      const retries = live.recoveries.length ? `, ${live.recoveries.length} retr${live.recoveries.length === 1 ? "y" : "ies"} (${live.recoveries.map((r) => `${r.from}->${r.to}`).join(", ")})` : "";
      script.log(`${opts.tag} SUMMARY ${opts.title}: ${ok ? "ok" : "failed"} in ${secs(total)}: ${steps}${retries}${ok ? "" : `; ${reason}`}`);
      result = { ok, text: `${opts.title} ${ok ? "done" : "stopped"} in ${secs(total)}${ok ? "" : `: ${reason}`}`, at: Date.now() };
      const stepTimes = live.steps;
      live = null;
      emit({ type: "end", title: opts.title, ok, reason, totalMs: total, steps: stepTimes });
    },

    // call from on("render2d")
    draw() {
      let text = null, color = COLOR_RUN;
      if (live) {
        const step = live.step ? `${live.step} ${secs(Date.now() - live.stepAt)}` : "starting";
        text = `${opts.title}: ${step}${live.note ? ` · ${live.note}` : ""} · ${secs(Date.now() - live.startedAt)}`;
        if (live.recoveries.length) {
          text += ` · retry ${live.recoveries.length}/${MAX_RECOVERIES}`;
          color = COLOR_RETRY;
        }
      } else if (result && Date.now() - result.at < RESULT_MS) {
        text = result.text;
        color = result.ok ? COLOR_OK : COLOR_FAIL;
      }
      if (!text) return;
      const y = STATUS_Y + (opts.slot || 0) * 12;
      render.drawTextCentered(render.trimToWidth(text, render.getScaledWidth() - 20, "BODY_SMALL"), render.getScaledWidth() / 2, y, "BODY_SMALL", color, true);
    },
  };
};

module.exports.listen = (fn) => listeners.push(fn);
