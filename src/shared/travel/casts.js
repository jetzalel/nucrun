// chatReceive runs on the network thread: only stamp the time, every trip reads it from its tick
let noWarpAt = 0;
on("chatReceive", (message) => {
  if (NO_WARP.test(util.stripColor(message || ""))) noWarpAt = Date.now();
});

let mana = null;
let notEnoughAt = 0;
let castCost = 0;
let castWatchAt = 0;
let lastCastAt = 0;
const bars = [];
const regenSamples = [];
function readMana() {
  const now = Date.now();
  if (mana && mana.at === now) return;
  const m = skyblock.mana();
  if (!m || !m.live || m.max < 50) {
    mana = null;
    return;
  }
  if (mana && now - castWatchAt < CAST_SAMPLE_MS && mana.now - m.current > 10) {
    castCost = Math.min(MANA_COST_MAX, mana.now - m.current);
    castWatchAt = 0;
  }
  const changed = !mana || mana.now !== m.current;
  mana = { now: m.current, max: m.max, at: now };
  if (!changed) return;
  bars.push(mana);
  while (bars.length && bars[0].at < now - 4000) bars.shift();
  const old = bars.find((b) => now - b.at >= 2000);
  if (old && m.current < m.max && m.current > old.now && lastCastAt < old.at) regenSamples.push({ v: (m.current - old.now) / ((now - old.at) / 1000), at: now });
  while (regenSamples.length && regenSamples[0].at < now - 60000) regenSamples.shift();
}
function regenRate() {
  const max = mana ? mana.max : 1382;
  const best = regenSamples.reduce((m, x) => Math.max(m, x.v), 0);
  return Math.max(max * 0.02, best || max * MANA_REGEN_SHARE);
}
on("tick", readMana);
on("actionBar", (text) => {
  if (/NOT ENOUGH MANA/.test(util.stripColor(text || ""))) notEnoughAt = Date.now();
});
const manaCost = () => castCost || MANA_COST_DEFAULT;
const manaLeft = () => (mana ? mana.now : Infinity);
const manaNote = () => (mana ? `mana ${mana.now}/${mana.max}, a warp ~${manaCost()}${castCost ? "" : " (default)"}` : "no mana reading");
let notEnoughLogged = 0;

// set from a trip's tick while it's inside a no-cast zone; the send hook only reads it
let dropUses = false;
let climbWalk = null;
let droppedUses = 0;
let tunnelUses = 0;
let warpTickAt = 0;
let uncrouchedUses = 0;
on("packetSend", (ev) => {
  if (ev.name !== packet.SERVERBOUND_USE_ITEM) return;
  const tunnel = dropUses && climbWalk && heldTunnelOntoWalk(climbWalk);
  if (dropUses && !tunnel) {
    ev.cancel();
    droppedUses++;
    return;
  }
  if (Date.now() - warpTickAt < WARP_GUARD_MS && !player.sneaking()) {
    ev.cancel();
    uncrouchedUses++;
    return;
  }
  if (tunnel) tunnelUses++;
  // every module's copy of this hook sees the same packet (11-26 17:34: 6 entries a warp): one entry a millisecond
  const now = Date.now();
  if (USES_SENT[USES_SENT.length - 1] === now) return;
  USES_SENT.push(now);
  if (USES_SENT.length > 64) USES_SENT.shift();
});

// everything kept for a lobby goes with it (hooks only fire while the main module is on, so routemem also checks
// the scanner points it was kept with)
const TRAIL = LOBBY.trail || (LOBBY.trail = []);
const STALLS = LOBBY.stalls || (LOBBY.stalls = []);
// walks to a goal and where they started: a warp route ending there is priced with that walk, not the straight line
// (09:30 jungle warped back to the temple's edge every 3s, its walk in from there being 500 blocks round)
const WALKS_FROM = LOBBY.walksFrom || (LOBBY.walksFrom = []);
const WALKS_KEPT = 12;

