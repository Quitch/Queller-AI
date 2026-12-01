"use strict";

// scripts/lib/threat-table.js: the per-unit lines an --ai-debug server log carries, and
// the table scripts/threat-table.js prints from them.

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  formatThreatTable,
  parseThreatLog,
  parseUnitLine,
} = require("../scripts/lib/threat-table.js");
const { main } = require("../scripts/threat-table.js");

const TYPES =
  "Economy:0, EconomyProduction:0, Commander:100000, Land:12500, Air:0, Naval:0, " +
  "Sub:0, Orbital:0, Artillery:0, Nuke:0, AntiNuke:0, AntiSurface:1145, " +
  "AntiAir:1135.15, AntiSub:250, AntiOrbital:0, AntiPlanet:0";
const COMMANDER =
  "[12:43:28.922] INFO /pa/units/commanders/base_commander/base_commander.json, 160, " +
  TYPES;
const FACTORY =
  "[12:43:28.922] INFO /pa/units/air/air_factory/air_factory.json, 1, Economy:156, " +
  "EconomyProduction:0, Commander:0, Land:0";
const AVATAR =
  "[12:43:28.922] INFO /pa/units/commanders/avatar/avatar.json, 5, " +
  "Economy:2.7e+06, EconomyProduction:0, Commander:0, Land:0";

const OTHER_LINES = [
  "[12:43:27.891] INFO Army: VanTheMan - Loading unit map /pa/ai/unit_maps/ai_unit_map.json",
  '[12:16:58.657] INFO 127.0.0.0:51866: recvCmd msg {"payload":{"files":{"/pa/units/addon/fab_tower/fab_tower.json.player":{"AntiSurface":1, "Land":2}}}}',
  '\t\t\t"commander": "/pa/units/commanders/tank_aeson/tank_aeson.json",',
  "[12:43:28.922] INFO /pa/units/air/air_factory/air_factory.json, 1",
  "[12:43:28.922] INFO /pa/units/air/air_factory/air_factory.json, Economy:156",
  "[12:43:28.922] INFO /pa/units/air/air_factory/air_factory.json, 1 2, Economy:156",
  "[12:43:28.922] INFO /pa/units/air/air_factory/air_factory.json, 1, Economy 156",
  "[12:43:28.922] ERROR /pa/units/air/air_factory/air_factory.json, 1, Economy:156",
  "",
];

describe("parseUnitLine", () => {
  it("reads the spec, the reach and every influence type in the log's order", () => {
    const unit = parseUnitLine(COMMANDER);
    assert.equal(
      unit.spec,
      "/pa/units/commanders/base_commander/base_commander.json"
    );
    assert.equal(unit.reach, "160");
    assert.equal(unit.values.length, 16);
    assert.deepEqual(unit.values[0], { type: "Economy", value: "0" });
    assert.deepEqual(unit.values[12], { type: "AntiAir", value: "1135.15" });
  });

  it("reads a spec path that holds a space or a comma", () => {
    const values = [{ type: "Land", value: "1" }];
    assert.deepEqual(
      parseUnitLine("[12:43:28.922] INFO /pa/units/a b/x.json, 5, Land:1"),
      { spec: "/pa/units/a b/x.json", reach: "5", values }
    );
    assert.deepEqual(
      parseUnitLine("[12:43:28.922] INFO /pa/units/a, b:c/x.json, 5, Land:1"),
      { spec: "/pa/units/a, b:c/x.json", reach: "5", values }
    );
  });

  it("returns null for every other kind of line", () => {
    for (const line of OTHER_LINES) {
      assert.equal(parseUnitLine(line), null, line);
    }
  });
});

describe("parseThreatLog", () => {
  it("picks the unit lines out of a CRLF log", () => {
    const log = [OTHER_LINES[0], FACTORY, COMMANDER, OTHER_LINES[1], ""].join(
      "\r\n"
    );
    assert.deepEqual(
      parseThreatLog(log).map((unit) => unit.spec),
      [
        "/pa/units/air/air_factory/air_factory.json",
        "/pa/units/commanders/base_commander/base_commander.json",
      ]
    );
  });

  it("reads an LF log the same way", () => {
    assert.equal(parseThreatLog(FACTORY + "\n" + COMMANDER + "\n").length, 2);
  });

  it("keeps the last line of a spec the log repeats", () => {
    const later = FACTORY.replace("Economy:156", "Economy:200");
    const units = parseThreatLog([FACTORY, COMMANDER, later].join("\n"));
    assert.equal(units.length, 2);
    assert.equal(units[0].values[0].value, "200");
  });

  it("finds nothing in a log with no unit lines", () => {
    assert.deepEqual(parseThreatLog(OTHER_LINES.join("\n")), []);
  });
});

describe("formatThreatTable", () => {
  it("aligns one row per unit and leaves a zero blank", () => {
    assert.equal(
      formatThreatTable(parseThreatLog(FACTORY + "\n" + AVATAR)),
      [
        "Spec                                        Reach  Economy  EconomyProduction  Commander  Land",
        "/pa/units/air/air_factory/air_factory.json      1      156",
        "/pa/units/commanders/avatar/avatar.json         5  2700000",
      ].join("\n")
    );
  });

  it("gives a unit a blank for a type its line does not name", () => {
    const lines = formatThreatTable(
      parseThreatLog(FACTORY + "\n" + COMMANDER)
    ).split("\n");
    assert.match(lines[0], /Land {2,}Air {2,}Naval/);
    assert.match(lines[1], /air_factory\.json +1 +156$/);
    assert.match(lines[2], / 160 +100000 +12500 +1145 +1135\.15 +250$/);
  });

  it("keeps a value that is not a number as the engine wrote it", () => {
    const line = "[12:43:28.922] INFO /pa/units/x/x.json, inf, Land:nan";
    assert.deepEqual(formatThreatTable(parseThreatLog(line)).split("\n"), [
      "Spec                Reach  Land",
      "/pa/units/x/x.json    inf   nan",
    ]);
  });
});

describe("main", () => {
  function withLog(text, check) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-threat-"));
    try {
      const log = path.join(tmp, "server.txt");
      fs.writeFileSync(log, text);
      check(log, path.join(tmp, "table.txt"));
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  it("writes the table to the output file", () => {
    withLog(FACTORY + "\r\n" + AVATAR + "\r\n", (log, output) => {
      main([log, output]);
      const lines = fs.readFileSync(output, "utf8").split("\n");
      assert.equal(lines.length, 4);
      assert.match(lines[2], /avatar\.json +5 +2700000$/);
      assert.equal(lines[3], "");
    });
  });

  it("replaces a table it wrote before", () => {
    withLog(FACTORY + "\n" + AVATAR + "\n", (log, output) => {
      main([log, output]);
      fs.writeFileSync(log, FACTORY + "\n");
      main([log, output]);
      assert.equal(fs.readFileSync(output, "utf8").split("\n").length, 3);
    });
  });

  it("refuses to replace a log, the same one or another", () => {
    withLog(FACTORY + "\r\n", (log, output) => {
      assert.throws(() => main([log, log]), /is a server log/);
      assert.equal(fs.readFileSync(log, "utf8"), FACTORY + "\r\n");
      fs.writeFileSync(output, AVATAR + "\r\n");
      assert.throws(() => main([log, output]), /is a server log/);
      assert.equal(fs.readFileSync(output, "utf8"), AVATAR + "\r\n");
    });
  });

  it("does not read an output path that is not a file", () => {
    withLog(FACTORY + "\n", (log) => {
      const folder = path.dirname(log);
      assert.throws(
        () => main([log, folder]),
        (error) => error.syscall === "open" && error.message.includes(folder)
      );
    });
  });

  it("refuses a log with no unit lines", () => {
    withLog(OTHER_LINES.join("\r\n"), (log, output) => {
      assert.throws(() => main([log, output]), /no per-unit threat lines/);
      assert.equal(fs.existsSync(output), false);
    });
  });

  it("refuses a missing or extra argument", () => {
    assert.throws(() => main([]), /^Error: usage: /);
    assert.throws(() => main(["a", "b", "c"]), /^Error: usage: /);
  });
});
