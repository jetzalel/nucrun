// polinex apis newer than most harnesses, filled in under whatever each harness fakes itself. require it first:
// globals assigned afterwards get the members they lack, globals never assigned get the whole default.
// defaults keep the old behaviour: no mana reading, no instant transmission item, one lobby, nobody around.
// a harness changes lobby with fake.lobby("mini2B"), or sets its own skyblock.mana / transmission to test those
const G = globalThis.__fakePolinex || (globalThis.__fakePolinex = { serverId: "mini1A", worldId: 1 });

const noQuery = () => ({ status: () => "no_path", result: () => null, costs: () => null, error: () => null, cancel() {} });
const CODES = { air: 0, solid: 1, slab: 2, water: 3, unknown: -1 };

const DEFAULTS = {
  skyblock: {
    mana: () => null,
    lobby: () => ({ serverId: G.serverId, worldId: G.worldId }),
    price: () => 0,
  },
  transmission: {
    range: () => 0,
    travelTo: () => false,
    finished: () => true,
    failed: () => false,
    stop() {},
    findPath: () => null,
    findPathAsync: noQuery,
  },
  scan: {
    codes: () => ({ ...CODES }),
    codeName: (c) => Object.keys(CODES).find((k) => CODES[k] === c) || "unknown",
    isPassable: (c) => c === 0 || c === 3,
    isSolid: (c) => c === 1 || c === 2,
    blockHeight: (c) => (c === 1 ? 1 : c === 2 ? 0.5 : 0),
    create: () => ({ start() {}, stop() {}, positions: () => [], count: () => 0 }),
  },
  entity: {
    players: () => [],
  },
  player: {
    yaw: () => 0,
    pitch: () => 0,
    sneaking: () => false,
    inWater: () => false,
    inLava: () => false,
    setKey() {},
    setKeysTo() {},
    itemId: () => "",
    itemBySkyblockId: () => -1,
  },
  world: {
    raytraceFrom: () => null,
  },
  util: {
    formatNumber: (n) => Math.round(n).toLocaleString("en-US"),
  },
};

const SETTINGS = ["BooleanSetting", "SliderSetting", "DecimalSliderSetting", "PlusMinusSetting", "RangeSetting", "DecimalRangeSetting",
  "DropdownSetting", "ColorSetting", "StringSetting", "MultiBoolSetting", "ButtonSetting"];

function fillSetting(s) {
  if (!s || typeof s !== "object") return s;
  if (typeof s.tab !== "function") {
    s.tab = function (name) {
      this.tabName = name;
      return this;
    };
  }
  return s;
}

function fill(name, v) {
  if (SETTINGS.includes(name) && typeof v === "function" && !v.__filled) {
    const make = v;
    const wrapped = function (...args) {
      return fillSetting(make.apply(this, args));
    };
    wrapped.__filled = true;
    return wrapped;
  }
  const d = DEFAULTS[name];
  if (d && v && typeof v === "object") for (const k of Object.keys(d)) if (!(k in v)) v[k] = d[k];
  return v;
}

for (const name of [...Object.keys(DEFAULTS), ...SETTINGS]) {
  let value = fill(name, globalThis[name]);
  Object.defineProperty(globalThis, name, {
    configurable: true,
    enumerable: true,
    get: () => (value === undefined && DEFAULTS[name] ? (value = fill(name, {})) : value),
    set: (v) => {
      value = fill(name, v);
    },
  });
}

module.exports = {
  lobby(serverId) {
    G.serverId = serverId;
    G.worldId++;
  },
  serverId: () => G.serverId,
};
