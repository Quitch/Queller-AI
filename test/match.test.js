"use strict";

// scripts/match.js: the command line, the server's config, the log lines it reads back,
// the personalities it takes from the lobby scripts, and the zip the server mounts.

const { after, before, describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  checkAiFiles,
  describeGame,
  findPersonality,
  findSystem,
  matchConfig,
  mountedFiles,
  parseCommandLine,
  parseLogLine,
  schedule,
  summary,
  winner,
} = require("../scripts/lib/match.js");
const { loadPersonalities } = require("../scripts/lib/personalities.js");
const {
  UnreadableZip,
  entryNames,
  extractUnitSpecs,
} = require("../scripts/lib/zip.js");
const { zip } = require("../scripts/lib/zip-writer.js");

const PERSONALITIES = {
  Idle: { name: "Idle", idle: true },
  Absurd: { name: "Absurd", neural_data_mod: 1 },
  qUber: { name: "qUber", ai_path: "/pa/ai_queller/q_uber" },
  qUberRandom: { name: "qUberRandom" },
};
const SYSTEMS = [
  { name: "Alloy", planets: [{}] },
  { name: "Berg", planets: [{}, { units: [] }] },
  { name: "Coldbox", planets: [{}, { units: [{}] }] },
];

describe("parseCommandLine", () => {
  it("reads two AIs and a map, and fills in the rest", () => {
    assert.deepEqual(parseCommandLine(["qUber", "Absurd", "--map", "Alloy"]), {
      ais: ["qUber", "Absurd"],
      maps: ["Alloy"],
      mods: [],
      out: undefined,
      debug: false,
      games: 2,
      jobs: 1,
      port: 21000,
      speed: 20,
      draw: 3600,
      sample: 60,
    });
  });

  it("keeps every map and mod, in order", () => {
    const options = parseCommandLine(
      "a b --map x --map y --mod 1 --mod 2 --debug".split(" ")
    );
    assert.deepEqual(options.maps, ["x", "y"]);
    assert.deepEqual(options.mods, ["1", "2"]);
    assert.equal(options.debug, true);
  });

  it("refuses a command that names no match", () => {
    assert.throws(() => parseCommandLine(["a", "--map", "x"]), /two AIs/);
    assert.throws(() => parseCommandLine(["a", "b"]), /--map/);
  });

  it("refuses a number that cannot be used", () => {
    const run = (...options) =>
      parseCommandLine(["a", "b", "--map", "x", ...options]);
    assert.throws(() => run("--speed", "fast"), /--speed needs a number/);
    assert.throws(() => run("--games", "0"), /--games needs a whole number/);
    assert.throws(() => run("--jobs", "1.5"), /--jobs needs a whole number/);
    assert.throws(() => run("--draw", "Infinity"), /--draw needs a number/);
    assert.equal(run("--speed", "0.5").speed, 0.5);
  });
});

describe("findPersonality", () => {
  it("finds a personality by its key", () => {
    assert.deepEqual(
      findPersonality("Absurd", PERSONALITIES),
      PERSONALITIES.Absurd
    );
  });

  it("moves a personality to another AI tree, with or without the slashes", () => {
    for (const aiPath of ["pa/ai_x/q_uber", "/pa/ai_x/q_uber/"]) {
      assert.deepEqual(findPersonality(`qUber=${aiPath}`, PERSONALITIES), {
        name: "qUber",
        ai_path: "/pa/ai_x/q_uber",
      });
    }
    assert.equal(PERSONALITIES.qUber.ai_path, "/pa/ai_queller/q_uber");
  });

  it("refuses an unknown, random or idle AI, and names the others", () => {
    for (const name of ["Uber", "qUberRandom", "Idle", "toString"]) {
      assert.throws(
        () => findPersonality(name, PERSONALITIES),
        /Choose from Absurd, qUber$/
      );
    }
  });
});

describe("mountedFiles", () => {
  it("refuses a mod whose files are not under pa/ at the top level", () => {
    const names = ["modinfo.json", "pa/ai/a.json"];
    assert.equal(mountedFiles("mod.zip", names), names);
    const nested = names.map((name) => `mod-main/${name}`);
    assert.throws(() => mountedFiles("mod.zip", nested), /^Error: mod.zip has/);
  });
});

describe("checkAiFiles", () => {
  let media;
  before(() => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), "queller-test-"));
    fs.mkdirSync(path.join(media, "pa/ai/unit_maps"), { recursive: true });
  });
  after(() => fs.rmSync(media, { recursive: true, force: true }));

  const files = ["pa/ai_x/q_uber/unit_maps/a.json", "pa/ai_y/q_uber/a.json"];
  const check = (ai_path) => () =>
    checkAiFiles({ name: "qUber", ai_path }, files, media);

  it("accepts a path that a mod or the game has", () => {
    assert.doesNotThrow(check("/pa/ai_x/q_uber"));
    assert.doesNotThrow(check("/pa/ai"));
    assert.doesNotThrow(check(undefined));
  });

  it("refuses a path with no unit maps", () => {
    for (const aiPath of ["/pa/ai_x/q_ube", "/pa/ai_y/q_uber", "/pa", "/"]) {
      assert.throws(check(aiPath), /qUber: no mounted mod has/);
    }
  });
});

describe("findSystem", () => {
  it("finds a map by its full name", () => {
    assert.equal(findSystem("Berg", SYSTEMS), SYSTEMS[1]);
    assert.throws(() => findSystem("berg", SYSTEMS), /Choose from Alloy, Berg/);
  });

  it("refuses a map with units already on it", () => {
    assert.throws(() => findSystem("Coldbox", SYSTEMS), /units already on it/);
  });
});

describe("schedule", () => {
  it("swaps the seats on each map, and gives every game its own port", () => {
    const games = schedule({ maps: ["A-SAT", "Berg"], games: 2, port: 500 });
    assert.deepEqual(games, [
      { map: "A-SAT", seats: [0, 1], port: 500, id: "01-ASAT" },
      { map: "A-SAT", seats: [1, 0], port: 501, id: "02-ASAT" },
      { map: "Berg", seats: [0, 1], port: 502, id: "03-Berg" },
      { map: "Berg", seats: [1, 0], port: 503, id: "04-Berg" },
    ]);
  });
});

describe("matchConfig", () => {
  const options = { speed: 20, sample: 60, draw: 3600, jobs: 1 };
  const { Absurd, qUber } = PERSONALITIES;
  const config = matchConfig(SYSTEMS[0], [qUber, Absurd], options);

  it("puts each AI in its own army, on the slot and on the army", () => {
    assert.deepEqual(
      config.armies.map((army) => [
        army.personality,
        army.slots[0].personality,
        army.slots[0].ai,
        army.slots[0].army,
      ]),
      [
        [qUber, qUber, true, 0],
        [Absurd, Absurd, true, 1],
      ]
    );
  });

  it("names the armies apart in a match of one AI against itself", () => {
    const { armies } = matchConfig(SYSTEMS[0], [Absurd, Absurd], options);
    assert.deepEqual(
      armies.map((army) => army.slots[0].name),
      ["Absurd_0", "Absurd_1"]
    );
  });

  it("gives ai_match.js the settings it reads, and no others", () => {
    assert.deepEqual(config.match, { speed: 20, sample: 60, draw: 3600 });
    assert.equal(config.game.system, SYSTEMS[0]);
  });
});

describe("parseLogLine", () => {
  it("reads a line that ai_match.js wrote", () => {
    assert.deepEqual(
      parseLogLine(
        '[12:43:28.922] INFO AI_MATCH result {"time":9,"defeated":[true,false]}'
      ),
      { kind: "result", value: { time: 9, defeated: [true, false] } }
    );
  });

  it("passes over every other line", () => {
    assert.equal(parseLogLine("[12:43:28.922] INFO Sim time: 0:01:00"), null);
    assert.equal(parseLogLine("MY_AI_MATCH result {"), null);
  });
});

describe("the result", () => {
  const ais = ["qUber", "Absurd"];

  it("goes to the AI whose army is left, whichever seat it had", () => {
    assert.equal(winner({ defeated: [false, true] }, [0, 1]), 0);
    assert.equal(winner({ defeated: [false, true] }, [1, 0]), 1);
    assert.equal(winner({ defeated: [true, false] }, [1, 0]), 0);
  });

  it("is a draw when both armies are left, or neither", () => {
    assert.equal(winner({ defeated: [false, false] }, [0, 1]), "draw");
    assert.equal(winner({ defeated: [true, true] }, [0, 1]), "draw");
    assert.equal(winner(null, [0, 1]), "none");
  });

  it("is described with the winner's army and the game time", () => {
    const game = { map: "Alloy", seats: [1, 0] };
    assert.equal(
      describeGame({ ...game, outcome: 0, time: 605 }, ais),
      "Alloy: Absurd v qUber: army 1 won at 10:05"
    );
    assert.equal(
      describeGame({ ...game, outcome: "draw", time: 3600 }, ais),
      "Alloy: Absurd v qUber: draw at 60:00"
    );
    assert.equal(
      describeGame({ ...game, outcome: "none", fault: "exit 1" }, ais),
      "Alloy: Absurd v qUber: no result (exit 1)"
    );
  });

  it("is counted for each AI", () => {
    const results = [0, 1, 0, "draw", "none"].map((outcome) => ({ outcome }));
    assert.equal(
      summary(results, ais),
      "qUber 2, Absurd 1, draws 1, no result 1"
    );
  });
});

describe("loadPersonalities", () => {
  let media;

  // Stand-ins for the install's files, with the few lodash calls new_game.js makes.
  before(() => {
    media = fs.mkdtempSync(path.join(os.tmpdir(), "queller-test-"));
    const write = (name, text) => {
      const file = path.join(media, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
    };
    write(
      "ui/main/game/new_game/js/ai.js",
      `function ai_types() {
         return api.content.usingTitans() ? { Absurd: { name: "Absurd", stock: 1 } } : {};
       }`
    );
    write(
      "server-script/thirdparty/lodash.js",
      `exports.assign = Object.assign;
       exports.clone = (value) => ({ ...value });
       exports.mapValues = (object, read) => Object.fromEntries(
         Object.entries(object).map(([key, value]) => [key, read(value, key)]));
       exports.defer = () => { throw new Error("the lobby greeting ran"); };`
    );
  });
  after(() => fs.rmSync(media, { recursive: true, force: true }));

  it("adds this checkout's personalities to the base game's", () => {
    const personalities = loadPersonalities(media, media);
    assert.equal(personalities.Absurd.name, "Absurd");
    assert.equal(personalities.qUber.name, "qUber");
    assert.equal(personalities.qUber.ai_path, "/pa/ai_queller/q_uber");
    assert.equal(personalities.qUber.stock, 1);
  });

  it("leaves no page globals behind, and can run again", () => {
    loadPersonalities(media, media);
    for (const name of ["_", "api", "model"]) {
      assert.equal(Object.hasOwn(globalThis, name), false);
    }
    assert.ok(loadPersonalities(media, media).qGold);
  });
});

describe("zip", () => {
  it("writes files that the zip reader reads back", () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "queller-test-"));
    const files = [
      ["pa/units/land/a/a.json", Buffer.from('{"a":1}')],
      ["pa/units/land/b/b.json", Buffer.from("x".repeat(100000))],
      ["pa/units/land/c/c.json", Buffer.alloc(0)],
    ];
    const file = path.join(folder, "mod.zip");
    fs.writeFileSync(file, zip(files));
    assert.deepEqual(
      entryNames(file),
      files.map(([name]) => name)
    );
    const specs = extractUnitSpecs(file);
    for (const [name, bytes] of files) {
      assert.deepEqual(fs.readFileSync(path.join(specs, name)), bytes);
    }
    fs.writeFileSync(file, zip(files).subarray(0, 200));
    assert.throws(() => entryNames(file), UnreadableZip);
    fs.rmSync(folder, { recursive: true, force: true });
  });
});
