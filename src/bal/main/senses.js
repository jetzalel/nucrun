function log(kind, msg) {
  const t = run ? `${((Date.now() - run.startedAt) / 1000).toFixed(2)}s ` : "";
  script.log(`[BAL] ${t}${kind} ${msg}`);
}

function say(msg) {
  script.chat(`§cBal: §f${msg}`);
  log("RUN", msg);
}

// the cage anchor and his spawn block survive a script reload (user: keep saved spots unless updated). a restored
// cage is checked against the first Bal detection and dropped if it's from another lobby
const SAVED_CAGE_KEY = "cage";
const SAVED_SPAWN_KEY = "spawn";
const CAGE_STALE = 40;
function loadJson(key) {
  try {
    return JSON.parse(script.get(key) || "null");
  } catch (e) {
    return null;
  }
}
function setCage(value) {
  cage = value;
  if (value) script.set(SAVED_CAGE_KEY, JSON.stringify(value));
  else script.remove(SAVED_CAGE_KEY);
}
function setSpawn(value) {
  balSpawn = value;
  if (value) script.set(SAVED_SPAWN_KEY, JSON.stringify(value));
  else script.remove(SAVED_SPAWN_KEY);
}
cage = loadJson(SAVED_CAGE_KEY);
balSpawn = loadJson(SAVED_SPAWN_KEY);
if (cage) {
  cage.restored = true;
  script.chat(`§cBal: §fcage restored from before the reload (${cage.x} ${cage.y} ${cage.z}), checking it against this lobby`);
}

// the tab list's crystal widget ("Topaz: ✖ Not Found"); with no topaz line it counts as needed, the run was asked for
// the crystal's own tab entry (" Topaz: ✖ Not Placed"), not a commission; the words decide, "Not Placed" has a ✖ too
function topazNeeded() {
  const lines = Array.from(skyblock.tablist() || []).map(String);
  const i = lines.findIndex((l) => /^\s*topaz\s*:/i.test(l));
  if (i < 0) return true;
  const text = /:\s*\S/.test(lines[i]) ? lines[i] : `${lines[i]} ${lines[i + 1] || ""}`;
  if (/not placed/i.test(text)) return false;
  if (/not found/i.test(text)) return true;
  if (/placed|found/i.test(text)) return false;
  return !/✔|✓/.test(text);
}

// a restored cage far from where bal is detected is from another lobby. 37 flat but 14 down passed the distance alone
// (10-26): detections sit level with the anchor, and a loaded anchor that isn't a barrier is no cage at all
function checkRestoredCage(b) {
  if (!cage || !cage.restored) return;
  const d = Math.hypot(b.x - cage.x, b.z - cage.z), dy = b.y - cage.y;
  const block = world.blockState({ x: cage.x, y: cage.y, z: cage.z }) === null ? null : world.blockAt(cage.x, cage.y, cage.z);
  const noBarrier = block && !/void_air/.test(block) && block !== "minecraft:barrier";
  if (d > CAGE_STALE || Math.abs(dy) > CAGE_BELOW || noBarrier) {
    log("CAGE", `restored cage ${cage.x} ${cage.y} ${cage.z} is ${d.toFixed(0)} blocks from Bal this lobby (${dy} up)${noBarrier ? `, ${block} at it` : ""}, dropped`);
    setCage(null);
    setSpawn(null);
    return;
  }
  log("CAGE", `restored cage ${cage.x} ${cage.y} ${cage.z} checks out (${d.toFixed(0)} blocks from Bal)`);
  setCage({ x: cage.x, y: cage.y, z: cage.z });
}

// network thread: only queue it. the packet.CLIENTBOUND_DAMAGE_EVENT reference is what opts the script into it
on("packetReceive", (ev) => {
  if (ev.name === packet.CLIENTBOUND_ADD_ENTITY) {
    const a = ev.data() || {};
    if (balSpawn && MAGMA.test(String(a.type || "")) && Math.hypot(a.x - balSpawn.x, a.z - balSpawn.z) <= ROAM_RADIUS) cubePackets.push({ at: Date.now(), kind: "sent", id: a.id, x: a.x, y: a.y, z: a.z });
    if (/arrow/.test(String(a.type || "")) && Math.hypot(a.x - player.x(), a.y - player.y() - 1.6, a.z - player.z()) <= ARROW_NEAR) arrowSeenAt = Date.now();
    return;
  }
  // his death teleport straight from the packet (user 11-22): the server moving his cube onto the spawn block, not a
  // jump between two tick reads. both names: hypixel can send a big move as either (ENTITY_POSITION_SYNC is opt-in,
  // this reference is what opts us in)
  if (ev.name === packet.CLIENTBOUND_TELEPORT_ENTITY || ev.name === packet.CLIENTBOUND_ENTITY_POSITION_SYNC) {
    if (balCubeId < 0) return;
    const t = ev.data() || {};
    if (t.id !== balCubeId || typeof t.x !== "number") return;
    balMoves.push({ at: Date.now(), x: t.x, y: t.y, z: t.z, kind: ev.name === packet.CLIENTBOUND_TELEPORT_ENTITY ? "teleport" : "sync" });
    if (balMoves.length > 50) balMoves.shift();
    return;
  }
  if (ev.name === packet.CLIENTBOUND_REMOVE_ENTITIES) {
    for (const id of Array.from((ev.data() || {}).ids || [])) if (id === balCubeId || cubesSent.has(id)) cubePackets.push({ at: Date.now(), kind: "removed", id });
    return;
  }
  if (ev.name === packet.CLIENTBOUND_UPDATE_ATTRIBUTES) {
    if (balCubeId >= 0 && (ev.data() || {}).id === balCubeId) attrChanged = true;
    return;
  }
  // log only until we know whether either says anything about him
  if (ev.name === packet.CLIENTBOUND_SOUND) {
    if (!run || !balSpawn || run.step === "fight") return;
    const q = ev.data() || {};
    if (Math.hypot(q.x - balSpawn.x, q.y - balSpawn.y, q.z - balSpawn.z) <= SOUND_RADIUS) heardNear.push(String(q.sound));
    return;
  }
  if (ev.name === packet.CLIENTBOUND_BOSS_EVENT) {
    if (run) bossEvents.push(String((ev.data() || {}).operation));
    return;
  }
  if (ev.name !== packet.CLIENTBOUND_DAMAGE_EVENT) return;
  const d = ev.data() || {};
  anyHitSeenAt = Date.now();
  if (balCubeId < 0 || d.id !== balCubeId) return;
  balHitSeenAt = Date.now();
  balHits.push({ at: balHitSeenAt, src: String(d.sourceType || "?") });
  if (balHits.length > 300) balHits.shift();
});

const SOUND_RADIUS = 24;
const SIGN_LOG_MS = 5000;
const cubePackets = [], heardNear = [], bossEvents = [];
const cubesSent = new Map();
let attrChanged = false, signLogAt = 0, lastCubePacket = null;

// the queued packets, on the client thread
function readPackets() {
  for (const q of cubePackets.splice(0)) {
    if (q.kind === "sent") cubesSent.set(q.id, q.at);
    else cubesSent.delete(q.id);
    lastCubePacket = q;
    log("PKT", `magma cube ${q.id} ${q.kind}${q.kind === "sent" ? ` at ${fmt(q)}` : ""}${q.id === balCubeId ? " (his)" : ""}`);
  }
  if (Date.now() - signLogAt < SIGN_LOG_MS || !(heardNear.length || bossEvents.length)) return;
  signLogAt = Date.now();
  const count = (list) => Object.entries(list.splice(0).reduce((by, k) => Object.assign(by, { [k]: (by[k] || 0) + 1 }), {})).map(([k, n]) => `${k} x${n}`).join(", ") || "none";
  log("SIGNS", `sounds by his spawn: ${count(heardNear)}; boss bar: ${count(bossEvents)} (${balState.name})`);
}
const cubeHistory = () => (lastCubePacket ? `cube ${lastCubePacket.id} ${lastCubePacket.kind} ${((Date.now() - lastCubePacket.at) / 1000).toFixed(0)}s ago` : "no cube ever sent");

const hitsSince = (at) => balHits.filter((h) => h.at >= at);
// his cube's teleport / position sync packets, queued from the network thread, read in snapped()
const balMoves = [];

// probe: damage on his cube over the last PROBE_LOG_MS, and his tag's lines when they change
function probe(cube, tag) {
  if (!run) return;
  const now = Date.now();
  if (tag) {
    const lines = JSON.stringify({ name: strip(tag.customName || tag.name || ""), lines: (tag.nametagLines || []).map(strip) });
    if (lines !== run.probeTag) {
      run.probeTag = lines;
      log("PROBE", `tag ${tag.id}: ${lines}`);
    }
  }
  if (now - (run.probeAt || 0) < PROBE_LOG_MS) return;
  const from = run.probeAt || now - PROBE_LOG_MS;
  run.probeAt = now;
  const hits = hitsSince(from);
  const kinds = {};
  hits.forEach((h) => (kinds[h.src] = (kinds[h.src] || 0) + 1));
  const seen = (t) => (t ? `${((now - t) / 1000).toFixed(0)}s ago` : "never");
  log("PROBE", `${run.step}: ${hits.length} damage event(s) on cube ${balCubeId} in ${((now - from) / 1000).toFixed(1)}s${hits.length ? ` (${Object.entries(kinds).map(([k, n]) => `${k} x${n}`).join(", ")})` : ""}, holding=${!!run.holding}, hp ${cube ? cube.health : "?"}, any damage event ${seen(anyHitSeenAt)}, on him ${seen(balHitSeenAt)}, tps ${typeof client !== "undefined" && client.tps ? Number(client.tps()).toFixed(1) : "?"}`);
}

// network thread: only queue it
const spawnParticles = [];
let spawnParticlesSaidAt = 0;
on("particle", (packets) => {
  if (!run || !balSpawn || !packets) return;
  const now = Date.now();
  for (const pk of packets) {
    if (Math.hypot(pk.x - balSpawn.x, pk.y - balSpawn.y, pk.z - balSpawn.z) > SPAWN_PARTICLE_RADIUS) continue;
    spawnParticles.push({ at: now, type: String(pk.type), count: pk.count || 1 });
  }
  while (spawnParticles.length && now - spawnParticles[0].at > SPAWN_PARTICLE_KEEP_MS) spawnParticles.shift();
  if (spawnParticles.length && now - spawnParticlesSaidAt >= SPAWN_PARTICLE_LOG_MS && spawnParticles[spawnParticles.length - 1].at === now) {
    spawnParticlesSaidAt = now;
    log("PARTICLES", `at his spawn over ${SPAWN_PARTICLE_LOG_MS / 1000}s: ${particleSummary(now - SPAWN_PARTICLE_LOG_MS)} (step ${run.step}, cube ${run.cubeId >= 0 ? run.cubeId : "none"})`);
  }
});

function particleSummary(since) {
  const by = {};
  for (const q of spawnParticles) if (q.at >= since) by[q.type] = (by[q.type] || 0) + q.count;
  return Object.entries(by).map(([k, n]) => `${k} x${n}`).join(", ") || "none";
}

// swaps finished and hypixel loadout lines seen since the script loaded: with swaps done and never a line, the line
// isn't reaching us (the 3-swap fight, return, fight of 11-21), so a missing one proves nothing
const loadoutLines = { swaps: 0, seen: 0 };
// the loadout hypixel last said is on; null when it never has
let wearing = null;
on("chatReceive", (text) => {
  chat.push({ at: Date.now(), text: strip(text) });
  if (LOADOUT_CONFIRM.test(strip(text))) loadoutLines.seen++;
  const worn = /^you equipped loadout (\d+)/i.exec(strip(text).trim());
  if (worn) wearing = Number(worn[1]);
  if (chat.length > 40) chat.shift();
});

// the action bar too: the veil may only announce itself there
const bar = [];
on("actionBar", (text) => {
  const t = strip(text);
  if (!VEIL_BAR.test(t)) return;
  bar.push({ at: Date.now(), text: t });
  if (bar.length > 20) bar.shift();
});

function chatSince(at, re) {
  return chat.find((c) => c.at >= at && re.test(c.text)) || null;
}

// the newest matching line since `at`, or null
function lastChat(at, re) {
  for (let i = chat.length - 1; i >= 0; i--) if (chat[i].at >= at && re.test(chat[i].text)) return chat[i];
  return null;
}

function findCloakSlot() {
  for (let i = 0; i < 9; i++) {
    const it = player.itemInfo(i);
    if (it && (CLOAK_ITEM.test(it.id || "") || CLOAK_ITEM.test(strip(it.name)))) return i;
  }
  return -1;
}

// the six invisible charged creepers the veil puts around you
function veilCreepers() {
  return Array.from(entity.near(VEIL_CREEPER_RADIUS)).filter((e) => /creeper/i.test(e.type || "")).length;
}

// the cast itself: sword in hand, right click, back to the bow, a few ticks apart (the fight lets go of right click
// and holdBow leaves the slot alone while it runs)
function cloakCastTick(c) {
  const q = c.seq;
  const now = Date.now();
  if (q.phase === "swap") {
    if (player.heldItemSlot() !== c.slot) {
      player.setHeldItemSlot(c.slot);
      return;
    }
    if (now - q.at < CLOAK_SWAP_MS) return;
    player.rightClick();
    q.phase = "clicked";
    q.at = now;
    c.usedAt = now;
    log("CLOAK", `right clicked the Wither Cloak in slot ${c.slot + 1} (#${c.tries}, during ${run.step})`);
    return;
  }
  if (now - q.at < CLOAK_AFTER_CLICK_MS) return;
  if (q.back >= 0 && q.back !== c.slot) player.setHeldItemSlot(q.back);
  c.seq = null;
  run.holdAfter = now + USE_AFTER_CLOAK_MS;
  c.nextUse = now + CLOAK_CONFIRM_MS;
}

// keeps the creeper veil up while run.cloak.wanted; called every tick
function cloakTick() {
  const c = run && run.cloak;
  if (!c || c.gaveUp) return;
  if (c.seq) return cloakCastTick(c);
  const now = Date.now();
  const on = lastChat(run.startedAt, VEIL_ON), off = lastChat(run.startedAt, VEIL_OFF);
  // only a line newer than the last one taken counts (an old "activated" mustn't turn it back on after it ran out)
  const barOn = c.usedAt ? bar.find((b) => b.at >= c.usedAt && b.at > c.lineAt) : null;
  const creepers = c.usedAt && now - c.usedAt < VEIL_MAX_MS ? veilCreepers() : 0;
  let seen = null, how = null;
  if (on && on.at >= (c.usedAt || 0) - 500 && on.at > c.lineAt && (!off || on.at > off.at)) [seen, how] = [`chat "${on.text}"`, "chat"];
  else if (barOn) [seen, how] = [`action bar "${barOn.text}"`, "bar"];
  else if (creepers >= VEIL_CREEPERS) [seen, how] = [`${creepers} creepers around you`, "creepers"];
  if (seen && how !== veilSign) {
    veilSign = how;
    script.set("veilSign", how);
  }
  if (seen && (!c.active || c.assumedFor)) {
    c.assumedFor = 0;
    c.confirmedFor = c.usedAt;
    if (how === "chat") c.lineAt = on.at;
    else if (how === "bar") c.lineAt = barOn.at;
    c.active = true;
    c.everOn = true;
    c.tries = 0;
    c.onAt = c.usedAt || now;
    c.nextUse = c.onAt + CLOAK_RECAST_MS;
    log("CLOAK", `creeper veil on (${seen})`);
  }
  if (c.active && off && off.at > c.onAt) {
    c.active = false;
    c.nextUse = Math.max(now, off.at + CLOAK_COOLDOWN_MS);
    log("CLOAK", `creeper veil off ("${off.text}")`);
  }
  // it runs out after 10s at most: off by then whatever was seen
  if (c.active && now - c.onAt >= VEIL_MAX_MS) {
    c.active = false;
    c.nextUse = Math.max(now, c.onAt + CLOAK_RECAST_MS);
  }
  // nothing to see after a use: when it has shown before, the use failed (cast again, a few times); when it never
  // has, it may simply not show, so take it as on and recast on the 10s cycle
  const silentFor = c.usedAt && !c.active && !c.assumedFor && c.confirmedFor !== c.usedAt ? now - c.usedAt : 0;
  if (veilSign && silentFor >= CLOAK_CONFIRM_MS && c.tries < CLOAK_TRIES) {
    if (now >= c.nextUse && c.loggedRetryFor !== c.usedAt) {
      c.loggedRetryFor = c.usedAt;
      log("CLOAK", `no sign of the veil ${(silentFor / 1000).toFixed(1)}s after the click (it shows by ${veilSign}), clicking again`);
    }
  } else if (silentFor >= CLOAK_CONFIRM_MS && silentFor < VEIL_MAX_MS && c.tries >= 1) {
    c.assumedFor = c.usedAt;
    c.active = true;
    c.everOn = true;
    c.onAt = c.usedAt;
    c.nextUse = c.usedAt + CLOAK_RECAST_MS;
    if (!c.assumedLogged) {
      c.assumedLogged = true;
      log("CLOAK", veilSign ? `no sign of the veil after ${c.tries} clicks: taking it as on and casting again every ${CLOAK_RECAST_MS / 1000}s` : `no chat, action bar or creepers for the veil: taking it as on and casting again every ${CLOAK_RECAST_MS / 1000}s`);
    }
  }
  // a cooldown reply means the use did nothing: wait it out without counting it as a try
  const cd = c.usedAt ? chatSince(c.usedAt, VEIL_COOLDOWN) : null;
  if (cd && cd.at !== c.cdAt) {
    c.cdAt = cd.at;
    c.active = false;
    c.tries = Math.max(0, c.tries - 1);
    const secs = /(\d+(?:\.\d+)?)\s*s/i.exec(cd.text);
    c.nextUse = cd.at + (secs ? parseFloat(secs[1]) * 1000 + 250 : CLOAK_COOLDOWN_WAIT_MS);
    log("CLOAK", `on cooldown ("${cd.text}"), next use in ${((c.nextUse - now) / 1000).toFixed(1)}s`);
  }
  // the cast swaps slots, which would pull the etherwarp item out of hand mid-travel
  if (!c.wanted || c.active || now < c.nextUse || run.step === "travel") return;
  // the fight stops holding while cloakDue(), so this settles within USE_SETTLE_MS
  if (!useReleased()) return;
  c.tries++;
  c.assumedFor = 0;
  c.seq = { phase: "swap", at: now, back: run.bowSlot !== undefined && run.bowSlot >= 0 ? run.bowSlot : player.heldItemSlot() };
  player.setHeldItemSlot(c.slot);
}

// true while the fight should keep right click up for the cloak: until the veil first comes on (capped, so a cloak
// that never answers can't cost the crystal), and after that only for the moment of a re-use
function cloakDue() {
  const c = run && run.cloak;
  if (c && c.seq) return true;
  if (!c || !c.wanted || c.active || c.gaveUp) return false;
  // let go of right click only for the moment a cast is due, never to wait for the veil
  return Date.now() >= c.nextUse;
}

function cloakWant() {
  if (!run.cloak || run.cloak.wanted) return;
  run.cloak.wanted = true;
  log("CLOAK", `fight started: switching the creeper veil on (slot ${run.cloak.slot + 1})`);
}

// set up at the start of a run; null when the option is off or there's no cloak in the hotbar
function cloakSetup() {
  if (!witherCloak.value) return null;
  const slot = findCloakSlot();
  if (slot < 0) {
    log("CLOAK", "Wither Cloak option is on but there's no Wither Cloak Sword in the hotbar, fighting without it");
    return null;
  }
  return { slot, wanted: false, active: false, everOn: false, onAt: 0, tries: 0, usedAt: 0, cdAt: 0, nextUse: 0, gaveUp: false, seq: null, assumedFor: 0, assumedLogged: false, confirmedFor: 0, lineAt: 0, loggedRetryFor: 0 };
}

// not switched off: it runs out within 10s on its own and only costs mana on a blocked hit, and a toggle while it's
// already out (it can't always be seen) would switch it on again
function cloakOff() {
  if (!run.cloak) return;
  run.cloak.wanted = false;
  if (run.cloak.seq && run.cloak.seq.back >= 0) player.setHeldItemSlot(run.cloak.seq.back);
  run.cloak.seq = null;
}

