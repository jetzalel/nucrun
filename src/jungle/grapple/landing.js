  function cumulative(nodes, p, i0) {
    const cum = new Array(nodes.length).fill(0);
    cum[i0] = d3(p, nodes[i0]);
    for (let i = i0 + 1; i < nodes.length; i++) cum[i] = cum[i - 1] + d3(nodes[i - 1], nodes[i]);
    return cum;
  }

  function nearestIndex(nodes, p) {
    let best = 0;
    for (let i = 1; i < nodes.length; i++) if (d3(nodes[i], p) < d3(nodes[best], p)) best = i;
    return best;
  }

  // judged against the walk's line, not its nodes: travel walks on from the stretch we land on (11-12: a kept route's
  // sparse nodes made every landing "over 6 from a walk node", 92 refused in one trip)
  function landsOnWalk(nodes, i0, cum, land, nodeMax = LAND_NODE, fromY = -Infinity) {
    let best = -1;
    const within = Math.min(LAND_FLAT, nodeMax);
    const end = nodes[nodes.length - 1];
    if (nodes.length > i0 + 1 && d3(land, end) <= GOAL_LAND && Math.abs(land.y - end.y) <= GOAL_LAND_DY) best = cum[nodes.length - 1];
    for (let k = i0 + 1; k < nodes.length; k++) {
      const a = nodes[k - 1], b = nodes[k];
      const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((land.x - a.x) * dx + (land.z - a.z) * dz) / len2)) : 1;
      const q = { x: a.x + dx * t, y: a.y + (b.y - a.y) * t, z: a.z + dz * t };
      const level = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), land.y));
      const off = flat(land, q);
      if (off <= within && Math.abs(land.y - level) <= LAND_DY) best = Math.max(best, cum[k - 1] + d3(a, q) - off);
    }
    if (best < 0 && nodes.length > i0 + 1 && fromY - end.y >= GOAL_PROGRESS_ABOVE) {
      const dEnd = d3(land, end);
      if (dEnd <= GOAL_PROGRESS_MAX) best = Math.max(best, cum[nodes.length - 1] - GOAL_WALK_FACTOR * dEnd);
      if (best <= 0) best = -1;
    }
    return best;
  }

  function landingResult(p, d, scale, nodes, i0, cum, solid, lift = JUMP_LIFT, thin = false, minSave = MIN_SAVE, safeOnly = false) {
    const v = pullFor({ x: d.x * scale, z: d.z * scale });
    const key = `${p.x},${p.y},${p.z},${v.x.toFixed(3)},${v.z.toFixed(3)},${lift},${thin}`;
    let land = flown.get(key);
    if (land === undefined) {
      thinFences = thin;
      try {
        land = fly(p, v, solid, lift);
      } finally {
        thinFences = false;
      }
      flown.set(key, land);
    }
    if (!land) return { reason: "no landing" };
    // a safety variant that ends in the water is a slow swim, not a fall: safe (user 11-12, the temple island)
    if (land.water) return safeOnly ? { there: { land, saves: 0 } } : { reason: "lands in water" };
    if (safeOnly ? badEdge(land, v, solid) : onEdge(land, v, solid)) return { reason: "on an edge" };
    if (!safeOnly && flat(land, p) < REACH_MIN) return { reason: `under ${REACH_MIN} flat` };
    const along = landsOnWalk(nodes, i0, cum, land, LAND_NODE, p.y);
    if (along < 0) return { reason: `over ${LAND_NODE} off the walk` };
    if (safeOnly) return { there: { land, saves: Math.max(0, along) } };
    if (along < minSave) return { reason: `under ${minSave} saved` };
    return { there: { land, saves: along } };
  }

  function landing(p, d, scale, nodes, i0, cum, solid, lift = JUMP_LIFT, thin = false, minSave = MIN_SAVE, safeOnly = false) {
    return landingResult(p, d, scale, nodes, i0, cum, solid, lift, thin, minSave, safeOnly).there || null;
  }

  function secondsSaved(hop, p) {
    const guess = AIM_S + (hop.reel ? REEL_TICK_S : HOOK_TICK_S) * hop.ticks + PULL_S + FLIGHT_TICK_S * hop.land.ticks;
    const cost = hopSamples >= HOP_SAMPLES_MIN ? Math.max(guess, hopMs / 1000) : guess;
    const gain = hop.saves / WALK_BPS - cost;
    if (!p || !deepHook(p, hop.anchor, hop.land)) return gain;
    hop.deep = true;
    return gain * DEEP_KEEP - DEEP_FAIL_S;
  }

  // a hop worth taking crosses a gap: the walk goes the long way round it, or the flight is over open air
  function gapReason(p, land, saves, solid) {
    if (saves < GAP_SAVE) return `under ${GAP_SAVE} saved`;
    if (saves >= GAP_RATIO * flat(p, land) || airRun(p, land, solid) >= GAP_AIR || land.y - p.y >= GAP_CLIMB) return null;
    return "no gap crossed";
  }

  function hopFrom(p, look, nodes, i0, cum, solid, st, minSave = MIN_SAVE) {
    const count = (k) => st && (st[k] = (st[k] || 0) + 1);
    const hit = hookFlight({ x: p.x, y: p.y + EYE, z: p.z }, look.yaw, look.pitch, solid, HOOK_TICKS_MAX);
    if (!hit || hit.ticks > HOOK_TICKS_MAX) return count("noHit"), null;
    const got = landingResult(p, { x: hit.point.x - p.x, z: hit.point.z - p.z }, 1, nodes, i0, cum, solid, JUMP_LIFT, false, minSave);
    const there = got.there;
    if (!there) return count(got.reason), null;
    const gap = minSave > 0 ? gapReason(p, there.land, there.saves, solid) : null;
    if (gap) return count(gap), null;
    const hop = { anchor: hit.point, ticks: hit.ticks, ...there };
    hop.gain = secondsSaved(hop, p);
    if (st) st.bestGain = Math.max(st.bestGain || 0, hop.gain);
    if (hop.gain < MIN_GAIN_S) return count("lowGain"), null;
    return hop;
  }

  function liftProof(p, d, nodes, i0, cum, solid) {
    return LIFT_SLACK.every((lift) => landing(p, d, 1, nodes, i0, cum, solid, lift, false, 0, true)) && !!landing(p, d, 1, nodes, i0, cum, solid, JUMP_LIFT, true, 0, true);
  }

  function forgiving(p, anchor, nodes, i0, cum, solid, st) {
    const d = { x: anchor.x - p.x, z: anchor.z - p.z };
    const checks = [
      [`pull ${PULL_SLACK[0]}`, landingResult(p, d, PULL_SLACK[0], nodes, i0, cum, solid, JUMP_LIFT, false, 0, true)],
      [`pull ${PULL_SLACK[1]}`, landingResult(p, d, PULL_SLACK[1], nodes, i0, cum, solid, JUMP_LIFT, false, 0, true)],
      [`lift ${LIFT_SLACK[0]}`, landingResult(p, d, 1, nodes, i0, cum, solid, LIFT_SLACK[0], false, 0, true)],
      [`lift ${LIFT_SLACK[1]}`, landingResult(p, d, 1, nodes, i0, cum, solid, LIFT_SLACK[1], false, 0, true)],
      ["thin fences", landingResult(p, d, 1, nodes, i0, cum, solid, JUMP_LIFT, true, 0, true)],
    ];
    let ok = true;
    for (const [name, result] of checks) {
      if (result.there) continue;
      ok = false;
      if (st) {
        st.tolerance = st.tolerance || {};
        const failure = `${name}: ${result.reason}`;
        st.tolerance[failure] = (st.tolerance[failure] || 0) + 1;
      }
    }
    return ok;
  }

  function reaim(p, cast, nodes, solid, st, running = false) {
    const i0 = nearestIndex(nodes, p), cum = cumulative(nodes, p, i0);
    const candidates = [];
    for (const dy of REAIM_YAWS) {
      for (const dp of REAIM_PITCHES) {
        const look = { yaw: wrap(cast.yaw + dy), pitch: Math.max(PITCH_UP, Math.min(PITCH_DOWN_MAX, cast.pitch + dp)) };
        const hop = running ? runHop(p, look, nodes, solid) : hopFrom(p, look, nodes, i0, cum, solid, st, VERIFY_SAVE);
        if (hop && hop.gain >= MIN_GAIN_S) candidates.push({ key: `${Math.round(look.yaw)},${look.pitch}`, cast: look, ...hop });
      }
    }
    candidates.sort((a, b) => b.gain - a.gain || Math.abs(a.cast.pitch) - Math.abs(b.cast.pitch));
    for (const candidate of candidates) {
      if (forgiving(p, candidate.anchor, nodes, i0, cum, solid, st)) return candidate;
      if (st) st.forgiving = (st.forgiving || 0) + 1;
    }
    return null;
  }

  function whyNot(st) {
    const parts = [];
    for (const [k, n] of Object.entries(st)) {
      if (k === "bestGain") parts.push(`best ${n.toFixed(1)}s`);
      else if (k === "tolerance") for (const [name, c] of Object.entries(n)) parts.push(`${name} x${c}`);
      else parts.push(`${k} x${n}`);
    }
    return parts.join(", ") || "nothing tried";
  }

  // the point `dist` further along the walk, or null when the walk ends before it
  function aheadOnWalk(nodes, p, dist) {
    const i0 = nearestIndex(nodes, p);
    let left = dist, a = { x: p.x, y: p.y, z: p.z };
    for (let i = i0; i < nodes.length - 1; i++) {
      const b = nodes[i + 1];
      const seg = d3(a, b);
      if (seg > 0) {
        if (seg >= left) {
          const k = left / seg;
          return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
        }
        left -= seg;
      }
      a = b;
    }
    return null;
  }

  // the floor under a point ahead on the walk, found from the walk's own height there: from ours instead, a walk down
  // the temple stairs planned 2 over the floor (11-18 02:39, y 119 for 117) and every shipped hop's height missed it
  function walkFeet(at, here, solid) {
    const g = groundUnder(at.x, at.y + 0.6, at.z, solid);
    return g > -Infinity ? g : feetAt(at, Math.max(here.y, at.y), solid);
  }

  // how much closer to the target this pull would put us, and is the landing somewhere to stand
  const runVel = () => null;

  // how far along the walk a landing puts us, judged as tight as a gate: -1 when it's off the walk
  function alongWalk(nodes, p, land, nodeMax) {
    const i0 = nearestIndex(nodes, p);
    return landsOnWalk(nodes, i0, cumulative(nodes, p, i0), land, nodeMax, p.y);
  }

  // where the reel pulls toward: the settled hook, or with look.reel the hook still flying that many ticks on (and at
  // the early and late ends of the reel's timing, in leads)
  function anchorOf(p, look, solid) {
    const eye = { x: p.x, y: p.y + EYE, z: p.z };
    if (!look.reel) {
      const hit = hookFlight(eye, look.yaw, look.pitch, solid, HOOK_TICKS_MAX, runVel());
      return !hit || hit.ticks > HOOK_TICKS_MAX ? { reason: "hooked nothing" } : { point: hit.point, ticks: hit.ticks };
    }
    const path = hookPath(eye, look.yaw, look.pitch, solid, Math.ceil(look.reel + REEL_JIT) + 1, runVel());
    if (path.stop !== undefined && path.stop <= look.reel + REEL_JIT) return { reason: "hook stops before the reel" };
    return { point: hookAt(path, look.reel), ticks: look.reel, reel: look.reel, leads: [hookAt(path, look.reel - REEL_JIT), hookAt(path, look.reel + REEL_JIT)] };
  }

  function aimedHop(p, look, t, solid, lift = JUMP_LIFT, thin = false, margin = false, walk = null) {
    const hit = anchorOf(p, look, solid);
    if (hit.reason) return { reason: hit.reason };
    const anchor = hit.point;
    if (flat(p, anchor) < AIM_ANCHOR_MIN) return { reason: `hook under ${AIM_ANCHOR_MIN} flat` };
    const d = { x: anchor.x - p.x, z: anchor.z - p.z };
    const v = pullFor(d);
    thinFences = thin;
    let land;
    try {
      land = fly(p, v, solid, lift);
    } finally {
      thinFences = false;
    }
    if (!land) return { reason: "no landing" };
    // the safety variants (no walk given) may end in water; the hop itself has to land on the walk
    if (land.water) return walk ? { reason: "lands in water" } : { hop: { anchor, ticks: hit.ticks, land, saves: 0, gain: 0 } };
    if (walk ? onEdge(land, v, solid) : badEdge(land, v, solid)) return { reason: "on an edge" };
    const closer = flat(p, t) - flat(land, t);
    if (closer < AIM_MIN_PROGRESS) return { reason: `only ${closer.toFixed(0)} closer` };
    const along = walk ? alongWalk(walk, p, land, AIM_LAND_NODE) : closer;
    if (along < AIM_MIN_PROGRESS) return { reason: along < 0 ? `lands over ${AIM_LAND_NODE} off the walk` : `only ${along.toFixed(0)} along the walk` };
    const gap = walk && margin ? gapReason(p, land, along, solid) : null;
    if (gap) return { reason: gap };
    const hop = { anchor, ticks: hit.ticks, land, saves: along };
    if (hit.reel) {
      const leads = leadLands(p, hit, solid, lift, walk);
      if (leads.reason) return leads;
      Object.assign(hop, { reel: hit.reel, leadLands: leads.lands });
    }
    hop.gain = secondsSaved(hop, p);
    const need = MIN_GAIN_S + (margin ? AIM_GAIN_MARGIN : 0);
    return hop.gain < need ? { reason: `under ${need.toFixed(1)}s gain` } : { hop };
  }

  // an air reel reeled REEL_JIT early or late lands somewhere safe too, in the same landing area or a better one
  function leadLands(p, hit, solid, lift, walk) {
    const lands = [];
    for (const [i, a] of hit.leads.entries()) {
      const v = pullFor({ x: a.x - p.x, z: a.z - p.z });
      const land = fly(p, v, solid, lift);
      const when = i ? "late" : "early";
      if (!land) return { reason: `reel ${REEL_JIT} ${when}: no landing` };
      if (walk && land.water) return { reason: `reel ${REEL_JIT} ${when}: lands in water` };
      if (walk && onEdge(land, v, solid)) return { reason: `reel ${REEL_JIT} ${when}: on an edge` };
      lands.push(land);
    }
    return { lands };
  }

  // the same pull and lift slack the searched hops prove, but asking only that the variant still lands safely and
  // still gets us closer
  function aimedForgiving(p, look, t, solid, st, area = null) {
    const checks = [
      [`pull ${PULL_SLACK[0]}`, { scale: PULL_SLACK[0] }],
      [`pull ${PULL_SLACK[1]}`, { scale: PULL_SLACK[1] }],
      [`anchor ${ANCHOR_ERR} short`, { shift: -ANCHOR_ERR }],
      [`anchor ${ANCHOR_ERR} long`, { shift: ANCHOR_ERR }],
      [`lift ${LIFT_SLACK[0]}`, { lift: LIFT_SLACK[0] }],
      [`lift ${LIFT_SLACK[1]}`, { lift: LIFT_SLACK[1] }],
      ["thin fences", { thin: true }],
    ];
    let ok = true;
    for (const [name, o] of checks) {
      // lift and thin too: through aimedHop they were held to the gain, which misses a chained landing's second hop
      const got = aimedScaled(p, look, t, solid, o.scale || 1, o.shift || 0, o.shift ? area : null, o.lift || JUMP_LIFT, !!o.thin);
      if (got.hop) continue;
      ok = false;
      if (st) {
        st.tolerance = st.tolerance || {};
        const k = `${name}: ${got.reason}`;
        st.tolerance[k] = (st.tolerance[k] || 0) + 1;
      }
    }
    return ok;
  }

  // area: { nodes, rank } of an area hop, whose settled hook the hop abandons if its pull leaves that landing area
  function aimedScaled(p, look, t, solid, scale, shift = 0, area = null, lift = JUMP_LIFT, thin = false) {
    const hit = anchorOf(p, look, solid);
    if (hit.reason) return { reason: hit.reason };
    const len = Math.hypot(hit.point.x - p.x, hit.point.z - p.z);
    // long hooks were fine live (11-14 m105AS: a 12 out anchor landed 0.7 off), so only short ones are held to it; an
    // air reel's anchor error is its timing, which its early and late reels already cover
    if (shift && (len >= ANCHOR_ERR_UNDER || hit.reel)) return { hop: { land: null } };
    const k = scale * (len > 0 ? Math.max(0, len + shift) / len : 1);
    const d = { x: (hit.point.x - p.x) * k, z: (hit.point.z - p.z) * k };
    const v = pullFor(d);
    thinFences = thin;
    let land;
    try {
      land = fly(p, v, solid, lift);
    } finally {
      thinFences = false;
    }
    if (!land) return { reason: "no landing" };
    if (land.water) return { hop: { land } };
    if (badEdge(land, v, solid)) return { reason: "on an edge" };
    return flat(p, t) - flat(land, t) < 0 ? { reason: "no closer" } : { hop: { land } };
  }

  // the hook is where it is now: all that is left is whether its pull lands somewhere safe and no further off
  function aimedSettled(p, at, t, solid, nodes) {
    const v = pullFor({ x: at.x - p.x, z: at.z - p.z });
    const land = fly(p, v, solid);
    if (!land) return { reason: "its pull lands nowhere" };
    if (onEdge(land, v, solid)) return { reason: "its pull lands on an edge" };
    const closer = flat(p, t) - flat(land, t);
    if (closer < 0) return { reason: `its pull lands ${(-closer).toFixed(0)} further from ${fmt(t)}` };
    if (goalOf && nodes) {
      const saves = walkSaved(p, land, nodes, AIM_SETTLE_NODE);
      return saves < 0 ? { reason: `its pull lands over ${AIM_SETTLE_NODE} off the walk` } : { there: { land, saves } };
    }
    if (nodes && alongWalk(nodes, p, land, AIM_SETTLE_NODE) < 0) return { reason: `its pull lands over ${AIM_SETTLE_NODE} off the walk` };
    return { there: { land, saves: closer } };
  }

  // where a point sits along the walk: arc length to the nearest point of the walk's line (a level apart counts as off).
  // from the nearest node instead, a node 10 behind added 10 (11-19 13:36: "skips 18 blocks" for a 3.7 block hop)
  function walkAt(nodes, p) {
    let run = 0, best = Infinity, at = 0;
    for (let k = 1; k < nodes.length; k++) {
      const a = nodes[k - 1], b = nodes[k];
      const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / len2)) : 0;
      const q = { x: a.x + dx * t, y: a.y + (b.y - a.y) * t, z: a.z + dz * t };
      const d = flat(p, q) + Math.abs(p.y - q.y);
      if (d < best) { best = d; at = run + d3(a, q); }
      run += d3(a, b);
    }
    return at;
  }

  // blocks of walk a landing skips: onto the guardian's floor, or onto the walk's own line further on; -1 off both
  let walkAtFor = null;
  function walkSaved(p, land, nodes, nodeMax = GRID_LAND_NODE) {
    if (!walkAtFor || walkAtFor.nodes !== nodes || walkAtFor.p !== p) walkAtFor = { nodes, p, at: walkAt(nodes, p) };
    const from = walkAtFor.at, last = nodes.length - 1, end = nodes[last];
    let best = -1, run = 0;
    for (let k = 1; k <= last; k++) {
      const a = nodes[k - 1], b = nodes[k];
      const dx = b.x - a.x, dz = b.z - a.z, len2 = dx * dx + dz * dz;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((land.x - a.x) * dx + (land.z - a.z) * dz) / len2)) : 1;
      const q = { x: a.x + dx * t, y: a.y + (b.y - a.y) * t, z: a.z + dz * t };
      const level = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), land.y));
      const off = flat(land, q);
      if (off <= nodeMax && Math.abs(land.y - level) <= LAND_DY) best = Math.max(best, run + d3(a, q) - off - from);
      run += d3(a, b);
    }
    const dy = land.y - end.y;
    if (flat(land, end) <= FLOOR_R && dy >= -FLOOR_DY_LO && dy <= FLOOR_DY_HI) best = Math.max(best, run - flat(land, end) - from);
    return best;
  }

  const countWhy = (st, k) => st && (st[k] = (st[k] || 0) + 1);

