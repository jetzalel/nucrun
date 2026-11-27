// hypixel knows when one of its menus is open, and a normal client can't turn, walk or cast under one (11-25 report).
// a module mid-route is dropped like a failsafe pause and started again shortly after the menu closes
const AGAIN_MS = [300, 700];
// left open on its own, a menu would hold the run forever
const CLOSE_AFTER_MS = 60000;
// steps that drive menus themselves and never move
const OWN_MENU_STEPS = /^(fetch|moveDetector|huntLoadout|returnLoadout|detector)$/;

// env: up() a menu is open, at() { task, step } of the module running or null, busy() something else drives the menus,
// interrupt(why), close()
module.exports = function createMenuGate(env) {
  let held = false, upAt = 0, until = 0;
  return {
    // before the modules tick
    tick() {
      const now = Date.now();
      const at = env.at();
      if (!env.up()) {
        upAt = 0;
        if (held && now >= until) held = false;
        return;
      }
      until = now + AGAIN_MS[0] + Math.random() * (AGAIN_MS[1] - AGAIN_MS[0]);
      if (!upAt) upAt = now;
      if (held || (at && at.task === "bal" && !OWN_MENU_STEPS.test(at.step))) {
        if (now - upAt > CLOSE_AFTER_MS && !env.busy()) {
          upAt = now;
          env.close();
        }
      }
      // bal holds still in place (bal_starter/main.js): dropped mid-fight he'd be started over
      if (held || !at || at.task === "bal" || !at.step || OWN_MENU_STEPS.test(at.step)) return;
      held = true;
      env.interrupt("a menu is open");
    },
    held: () => held,
    reset() {
      held = false;
    },
  };
};
