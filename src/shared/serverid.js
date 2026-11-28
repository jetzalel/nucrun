// the lobby's server id: polinex's skyblock.lobby().serverId, or (11-22: it read null all session, so no route was ever
// kept) the scoreboard's date line "11/22/26 m74CV", or failing both the structure scanner's points. one reader for every
// file (also globalThis.__nucServerId for the governor), the scoreboard and scanner read at most every 0.5s
const serverId = globalThis.__nucServerId || (globalThis.__nucServerId = (() => {
  let at = 0, id = null;
  const scan = { pts: {}, id: null, newAt: 0 };
  const SCAN_SAME = 8;
  // polinex's serverId drops out for seconds at a time (11-22 bug report: m1BJ -> none -> m1BJ, 22 times in an hour);
  // the last real one is kept through that, unless the scanner saw the structures move since (a real new lobby)
  const SERVER_HOLD_MS = 120000;
  let lastServer = null;
  return () => {
    try {
      const l = skyblock.lobby && skyblock.lobby();
      if (l && l.serverId) {
        lastServer = { id: l.serverId, at: Date.now() };
        return l.serverId;
      }
    } catch (e) { /* no lobby api */ }
    if (lastServer && Date.now() - lastServer.at < SERVER_HOLD_MS) {
      if (Date.now() - at >= 500) {
        at = Date.now();
        scanId();
      }
      if (!(scan.newAt > lastServer.at)) return lastServer.id;
      lastServer = null;
      return (id = scan.id);
    }
    if (Date.now() - at < 500) return id;
    at = Date.now();
    id = null;
    try {
      for (const line of (skyblock.scoreboard && skyblock.scoreboard()) || []) {
        const m = /\d\d\/\d\d\/\d\d\s+([A-Za-z]+\d+[A-Za-z0-9]*)/.exec(String(line).replace(/[^\x20-\x7E]/g, ""));
        if (m) return (id = m[1]);
      }
    } catch (e) { /* no scoreboard */ }
    // no server id anywhere (11-22: polinex's streamer mode, hide server, blanks both): the structures' places, random
    // per lobby. the id is the first structure seen there; two names moving (or one, with nothing else matching) is a
    // new lobby. bal's point drifts, so it's left out
    return (id = scanId());
  };
  function scanId() {
    let list;
    try {
      list = skyblock.chStructures ? skyblock.chStructures() : null;
    } catch (e) {
      return scan.id;
    }
    const seen = {};
    for (const s of list || []) {
      if (!s || !s.name || /\bbal\b/i.test(s.name) || typeof s.x !== "number") continue;
      (seen[s.name] = seen[s.name] || []).push({ x: s.x, z: s.z });
    }
    const near = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) <= SCAN_SAME;
    let moved = 0, matched = 0;
    for (const name of Object.keys(seen)) {
      const was = scan.pts[name];
      if (!was) continue;
      if (seen[name].some((p) => was.some((q) => near(p, q)))) matched++;
      else moved++;
    }
    if (scan.id && (moved >= 2 || (moved >= 1 && !matched))) {
      scan.pts = {};
      scan.id = null;
      scan.newAt = Date.now();
    }
    for (const name of Object.keys(seen)) {
      const was = scan.pts[name] || (scan.pts[name] = []);
      for (const p of seen[name]) if (!was.some((q) => near(p, q))) was.push(p);
    }
    if (!scan.id) {
      const first = Object.keys(seen).sort()[0];
      if (first) scan.id = `scan:${first}@${Math.round(seen[first][0].x)},${Math.round(seen[first][0].z)}`;
    }
    return scan.id;
  }
})());

module.exports = serverId;
