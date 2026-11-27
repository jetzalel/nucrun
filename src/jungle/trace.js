// shared debug trace for manual recordings and automated runs; grep latest.log for "[JTS]"
const PET_CHAT = [
  /autopet equipped your \[lvl \d+\] (.+?)!/i,
  /you summoned your (?:\[lvl \d+\] )?(.+?)!/i,
];
const PET_DESPAWN = /you despawned your/i;
const KEYS = [["forward", "W"], ["left", "A"], ["backward", "S"], ["right", "D"], ["jump", "J"], ["sneak", "N"], ["sprint", "R"], ["use", "U"], ["attack", "K"]];
const SENT_LOGGED = [
  packet.SERVERBOUND_USE_ITEM, packet.SERVERBOUND_USE_ITEM_ON, packet.SERVERBOUND_SWING, packet.SERVERBOUND_INTERACT,
  packet.SERVERBOUND_PLAYER_ACTION, packet.SERVERBOUND_SET_CARRIED_ITEM, packet.SERVERBOUND_PLAYER_COMMAND,
  packet.SERVERBOUND_PLAYER_INPUT, packet.SERVERBOUND_MOVE_VEHICLE, packet.SERVERBOUND_CHAT_COMMAND,
];
const NEAR_EVENT_RANGE = 8;
// hypixel resends the stat bar and armadillo energy as overlay chat every few ticks
const OVERLAY_CHAT = /^[\d,]+\/[\d,]+ |^armadillo energy:/i;
const NOISE_ENTITIES = /^(text display|armor stand)$/i;
const NOISE_ADDS = /text_display|armor_stand/;
const FULL_LINE_EVERY = 10;

const r3 = (n) => (Math.round(n * 1000) / 1000).toFixed(3);
const r1 = (n) => (Math.round(n * 10) / 10).toFixed(1);
// the per-tick lines are most of latest.log; in the nuc_run bundle they only run with its Detailed Trace setting on
const detailed = () => !script.detailedTrace || script.detailedTrace();

module.exports = function createTracer() {
  let label = null;
  let ref = null;
  let t0 = 0;
  let tickNo = 0;
  let lastLine = "";
  let linesSinceFull = 0;
  let lastBlocks = "";
  let lastEntities = "";
  let lastHealth = -1;
  const queue = [];

  let lastVehicle = null;
  let lastHook = false;
  let lastPet = null;
  let hookSteady = 0;
  let chatPet = null;
  let chatPetSeen = false;
  let petChangedAt = 0;
  // rod packets decide cast/reel before the server's hook entity catches up
  let rodOut = false;
  let lastRodUseAt = 0;
  let uses = 0;
  let interacts = 0;
  const lastOverlay = {};
  const recentChat = [];

  function stamp() {
    return `${((Date.now() - t0) / 1000).toFixed(2)}s #${tickNo}`;
  }

  function log(kind, msg) {
    if (!label) return;
    script.log(`[JTS] ${stamp()} ${kind} ${msg}`);
  }

  function relPos(p) {
    if (!ref) return "";
    return `rel=(${r3(p.x - ref.x)},${r3(p.y - ref.y)},${r3(p.z - ref.z)}) `;
  }

  function pet() { return chatPetSeen ? chatPet : skyblock.pet(); }

  function crosshair() {
    const e = entity.mouseOver();
    return e ? `${e.id}:"${util.stripColor(e.name || "")}"` : "-";
  }

  function keyString() {
    return KEYS.map(([k, c]) => (player.isKeyDown(k) ? c : ".")).join("");
  }

  function traceTick() {
    const p = player.pos();
    const body = `${relPos(p)}abs=(${r3(p.x)},${r3(p.y)},${r3(p.z)}) yp=(${r1(player.yaw())},${r1(player.pitch())}) `
      + `v=(${r3(player.motionX())},${r3(player.motionY())},${r3(player.motionZ())}) g=${player.onGround() ? 1 : 0} `
      + `vehicle=${player.vehicle()?.id ?? "-"} hook=${player.fishingHook()?.id ?? "-"} keys=${keyString()} slot=${player.heldItemSlot()} held="${player.heldItemName()}" `
      + `hp=${r1(player.health())} pet=${pet() || "?"} xh=${crosshair()}`;
    if (body !== lastLine || ++linesSinceFull >= FULL_LINE_EVERY) {
      script.log(`[JTS] ${stamp()} T ${body}`);
      lastLine = body;
      linesSinceFull = 0;
    }

    const fx = Math.floor(p.x), fy = Math.floor(p.y), fz = Math.floor(p.z);
    const blocks = `feet=${world.blockAt(fx, fy, fz)} head=${world.blockAt(fx, fy + 1, fz)} below=${world.blockAt(fx, fy - 1, fz)} at=(${fx},${fy},${fz})`;
    if (blocks !== lastBlocks) {
      log("BLOCKS", blocks);
      lastBlocks = blocks;
    }

    if (tickNo % 5 === 0) {
      const near = entity.near(6).filter((e) => !e.player && !NOISE_ENTITIES.test(util.stripColor(e.name || "")))
        .map((e) => `${e.id}:"${util.stripColor(e.name || "")}"@${r1(e.dist)}`).sort().join(" ");
      if (near !== lastEntities) {
        log("ENTITIES", near || "(none)");
        lastEntities = near;
      }
    }
  }

  return {
    start(name, refPos) {
      label = name;
      ref = refPos;
      t0 = Date.now();
      lastLine = lastBlocks = lastEntities = "";
      script.log(`[JTS] ===== ${name} started, positions rel= are from the red waypoint ${ref ? `(${ref.x},${ref.y},${ref.z})` : "(none placed)"} =====`);
      log("STATE", `pet=${pet() || "?"} vehicle=${player.vehicle()?.id ?? "-"} hook=${player.fishingHook()?.id ?? "-"} rodSlot=${player.fishingRodSlot()} tps=${r1(client.tps())} fps=${client.fps()}`);
    },
    stop(reason) {
      if (!label) return;
      script.log(`[JTS] ===== ${label} stopped after ${((Date.now() - t0) / 1000).toFixed(2)}s: ${reason} =====`);
      label = null;
    },
    active: () => label !== null,
    log,
    pet,
    riding: () => player.vehicle() !== null,
    rodOut: () => rodOut,
    setRodOut(out, why) {
      rodOut = out;
      log("ROD", `rod ${out ? "out" : "in"} (${why})`);
    },
    uses: () => uses,
    interacts: () => interacts,
    petChangedAt: () => petChangedAt,
    chatSince: (ms, re) => recentChat.find((c) => c.ms >= ms && re.test(c.text)) || null,

    onTick() {
      tickNo++;
      const vehicle = player.vehicle();
      const vehicleId = vehicle?.id ?? null;
      const hook = player.fishingHook() !== null;
      const activePet = pet();
      if (vehicleId !== lastVehicle) queue.push({ ms: Date.now(), kind: "RIDING", msg: vehicle ? `mounted ${vehicleId}` : "dismounted" });
      if (hook !== lastHook) {
        hookSteady = 1;
        queue.push({ ms: Date.now(), kind: "ROD", msg: hook ? "hook out" : "hook in" });
      } else hookSteady++;
      if (hookSteady >= 5 && Date.now() - lastRodUseAt >= 500 && hook !== rodOut) {
        rodOut = hook;
        queue.push({ ms: Date.now(), kind: "ROD", msg: `steady hook ${hook ? "out" : "in"}, tracking resynced` });
      }
      if (activePet !== lastPet) {
        if (activePet && !chatPetSeen) petChangedAt = Date.now();
        queue.push({ ms: Date.now(), kind: "PET", msg: activePet || "none" });
      }
      lastVehicle = vehicleId;
      lastHook = hook;
      lastPet = activePet;
      while (queue.length) {
        const ev = queue.shift();
        if (label) script.log(`[JTS] ${((ev.ms - t0) / 1000).toFixed(2)}s #${tickNo} ${ev.kind} ${ev.msg}`);
      }
      if (label && detailed()) traceTick();
    },

    onPacketSend(ev) {
      if (ev.name === packet.SERVERBOUND_USE_ITEM && /rod/i.test(player.heldItemName())) {
        uses++;
        rodOut = !rodOut;
        lastRodUseAt = Date.now();
      } else if (ev.name === packet.SERVERBOUND_INTERACT) {
        interacts++;
      }
      if (label && detailed() && SENT_LOGGED.includes(ev.name)) {
        const rod = ev.name === packet.SERVERBOUND_USE_ITEM ? ` rod=${rodOut ? "cast" : "reeled"}` : "";
        queue.push({ ms: Date.now(), kind: "SEND", msg: `${ev.name} ${JSON.stringify(ev.data())}${rod}` });
      }
    },

    onPacketReceive(ev) {
      if (!label) return;
      if (ev.name !== packet.CLIENTBOUND_PLAYER_POSITION && !detailed()) return;
      const d = ev.data();
      switch (ev.name) {
        case packet.CLIENTBOUND_SET_PASSENGERS:
        case packet.CLIENTBOUND_MOVE_VEHICLE:
          queue.push({ ms: Date.now(), kind: "RECV", msg: `${ev.name} ${JSON.stringify(d)}` });
          break;
        case packet.CLIENTBOUND_PLAYER_POSITION:
          queue.push({ ms: Date.now(), kind: "SETBACK", msg: `server moved you to ${JSON.stringify(d)}` });
          break;
        case packet.CLIENTBOUND_SET_HEALTH:
          if (d.health !== lastHealth) queue.push({ ms: Date.now(), kind: "RECV", msg: `${ev.name} ${JSON.stringify(d)}` });
          lastHealth = d.health;
          break;
        case packet.CLIENTBOUND_ADD_ENTITY:
        case packet.CLIENTBOUND_SOUND:
          if (NOISE_ADDS.test(d.type || "") || d.source === "WEATHER" || d.source === "AMBIENT") break;
          if (d.source === "RECORDS" && !(script.traceMusic && script.traceMusic())) break;
          if (d && typeof d.x === "number" && Math.hypot(d.x - player.x(), d.y - player.y(), d.z - player.z()) <= NEAR_EVENT_RANGE) {
            queue.push({ ms: Date.now(), kind: "RECV", msg: `${ev.name} ${JSON.stringify(d)}` });
          }
          break;
      }
    },

    onChat(message) {
      const text = util.stripColor(String(message || "")).trim();
      if (!text) return;
      if (PET_DESPAWN.test(text)) {
        chatPet = null;
        chatPetSeen = true;
      } else {
        for (const re of PET_CHAT) {
          const m = re.exec(text);
          if (m) {
            chatPet = m[1].trim();
            chatPetSeen = true;
            petChangedAt = Date.now();
            if (!rodOut) {
              rodOut = true;
              if (label) queue.push({ ms: Date.now(), kind: "ROD", msg: "pet swapped, so the rod is out (tracking resynced)" });
            }
            break;
          }
        }
      }
      if (!OVERLAY_CHAT.test(text)) {
        recentChat.push({ ms: Date.now(), text });
        if (recentChat.length > 30) recentChat.shift();
      }
      if (OVERLAY_CHAT.test(text)) {
        const key = text.slice(0, 8);
        if (lastOverlay[key] === text) return;
        lastOverlay[key] = text;
      }
      if (label) queue.push({ ms: Date.now(), kind: "CHAT", msg: JSON.stringify(text) });
    },

    onActionBar() {
      // the action bar duplicates the overlay chat lines already logged
    },

    onDeath(message) {
      queue.push({ ms: Date.now(), kind: "DEATH", msg: JSON.stringify(String(message || "")) });
    },
  };
};
