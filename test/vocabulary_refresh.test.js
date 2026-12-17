"use strict";

// How the vocabulary refresh cuts a run of members out of server.exe's string list.

const path = require("node:path");
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  binaryChanges,
  checkAdjacency,
  describeChanges,
  extractRun,
  MEMBER,
  readSnapshot,
} = require("../scripts/refresh-engine-vocabulary.js");

const SNAPSHOT = path.join(
  __dirname,
  "..",
  "scripts",
  "lib",
  "engine-vocabulary.json"
);
const { generatedFrom, vocabulary } = require(SNAPSHOT);

const KEYS = { first: "to_build", last: "builders", after: "Invalid format" };

describe("extractRun", () => {
  it("returns the members from first to last", () => {
    assert.deepEqual(
      extractRun(
        ["range", "to_build", "task_type", "builders", "Invalid format"],
        "keys",
        KEYS
      ),
      ["to_build", "task_type", "builders"]
    );
  });

  it("puts the prefix on each member", () => {
    assert.deepEqual(
      extractRun(["Air", "Orbital", "WL_"], "layers", {
        first: "Air",
        last: "Orbital",
        after: "WL_",
        prefix: "WL_",
      }),
      ["WL_Air", "WL_Orbital"]
    );
  });

  it("drops the strings a run lists as noise", () => {
    assert.deepEqual(
      extractRun(
        [
          "to_build",
          "target_layers",
          ": unknown target layer ",
          "AIBuildSpec ",
          "builders",
          "Invalid format",
        ],
        "keys",
        { ...KEYS, noise: [": unknown target layer ", "AIBuildSpec "] }
      ),
      ["to_build", "target_layers", "builders"]
    );
  });

  it("fails when a noise string has left the run", () => {
    assert.throws(
      () =>
        extractRun(["to_build", "builders", "Invalid format"], "keys", {
          ...KEYS,
          noise: ["AIBuildSpec "],
        }),
      /keys: RUNS lists "AIBuildSpec " as noise inside the run/
    );
  });

  it("fails when the run holds a string that is not a name", () => {
    assert.throws(
      () =>
        extractRun(
          ["to_build", ": unknown key ", "builders", "Invalid format"],
          "keys",
          KEYS
        ),
      /keys: the run holds ": unknown key ", which is not a name/
    );
  });

  it("fails when another string follows the run", () => {
    assert.throws(
      () =>
        extractRun(
          ["to_build", "builders", "new_key", "Invalid format"],
          "keys",
          KEYS
        ),
      /keys: expected "Invalid format" immediately after "builders", found "new_key"/
    );
  });

  it("fails when another string comes before a run that names one", () => {
    assert.throws(
      () =>
        extractRun(["Economy", "Commander", "Land", "templates"], "types", {
          before: "CEconomy",
          first: "Commander",
          last: "Land",
          after: "templates",
        }),
      /types: expected "CEconomy" immediately before "Commander", found "Economy"/
    );
  });
});

describe("the committed snapshot's values from the binary", () => {
  for (const [name, entry] of Object.entries(vocabulary)) {
    it(`are all names in ${name}`, () => {
      assert.deepEqual(
        entry.fromBinary.filter((value) => !MEMBER.test(value)),
        []
      );
    });
  }
});

// The eleven function names that follow `percent` in labs builds 124749, 124750, and
// 124751.
const FUNCTION_NAMES = [
  "findPlacesToBuild",
  "findMetalSpotsToBuildOn",
  "findEnergySpotsToBuildOn",
  "findControlPointsToBuildOn",
  "validateBuildPosition",
  "mostRestrictiveCommonMoveType",
  "validMoveTypesForGroup",
  "maxWeaponRangeForUnits",
  "maxWeaponRangeForUnitsForLayers",
  "maxSightRangeForUnits",
  "surfaceDistance",
];

const fromBinary = (values) => ({ fromBinary: [...values].sort() });

describe("binaryChanges", () => {
  it("lists the names a run gains when the linker puts them inside it", () => {
    const run = extractRun(
      [
        "unit_types",
        "squad",
        "max_count",
        "min_count",
        ...FUNCTION_NAMES,
        "percent",
        "canSupportUnit",
      ],
      "template_unit_key",
      { first: "unit_types", last: "percent", after: "canSupportUnit" }
    );
    const previous = {
      template_unit_key: fromBinary([
        "unit_types",
        "squad",
        "max_count",
        "min_count",
        "percent",
      ]),
    };
    assert.deepEqual(
      binaryChanges(previous, { template_unit_key: fromBinary(run) }),
      [
        {
          name: "template_unit_key",
          added: [...FUNCTION_NAMES].sort(),
          removed: [],
        },
      ]
    );
  });

  it("lists a value the binary no longer has", () => {
    assert.deepEqual(
      binaryChanges(
        {
          build_spec_key: fromBinary(["builders", "target_layers", "to_build"]),
        },
        { build_spec_key: fromBinary(["builders", "to_build"]) }
      ),
      [{ name: "build_spec_key", added: [], removed: ["target_layers"] }]
    );
  });

  it("leaves out a category that did not change", () => {
    assert.deepEqual(binaryChanges(vocabulary, vocabulary), []);
  });

  it("lists every value of a category the previous snapshot lacks", () => {
    assert.deepEqual(
      binaryChanges({}, { alliance: fromBinary(["Ally", "Enemy"]) }),
      [{ name: "alliance", added: ["Ally", "Enemy"], removed: [] }]
    );
  });

  it("lists every value of a category the new snapshot lacks", () => {
    assert.deepEqual(
      binaryChanges({ alliance: fromBinary(["Ally", "Enemy"]) }, {}),
      [{ name: "alliance", added: [], removed: ["Ally", "Enemy"] }]
    );
  });
});

describe("describeChanges", () => {
  it("names each value added and removed, by category", () => {
    assert.deepEqual(
      describeChanges(
        {
          build: "124750",
          vocabulary: { squad: fromBinary(["Basic", "General"]) },
        },
        { squad: fromBinary(["General", "Support"]) }
      ),
      [
        "  values from server.exe added or removed against the snapshot from build 124750:",
        "    squad               added   Support",
        "    squad               removed Basic",
      ]
    );
  });

  it("marks a value the whitelist keeps from another source", () => {
    assert.deepEqual(
      describeChanges(
        {
          vocabulary: {
            task_type: {
              fromBinary: ["Nuke"],
              values: ["Artillery", "Nuke"],
            },
          },
        },
        {
          task_type: {
            fromBinary: ["Artillery"],
            values: ["Artillery", "Nuke"],
          },
        }
      ),
      [
        "  values from server.exe added or removed against the snapshot on disk:",
        "    task_type           added   Artillery (already allowed)",
        "    task_type           removed Nuke (still allowed)",
      ]
    );
  });

  it("says so when nothing changed", () => {
    assert.deepEqual(describeChanges({ vocabulary }, vocabulary), [
      "  values from server.exe: none added or removed against the snapshot on disk",
    ]);
  });

  it("says why it compared nothing when the snapshot cannot be read", () => {
    assert.deepEqual(
      describeChanges({ error: "Unexpected end of JSON input" }, vocabulary),
      [
        "  values from server.exe not compared: the snapshot on disk could not be read (Unexpected end of JSON input)",
      ]
    );
  });
});

describe("checkAdjacency", () => {
  const RUN = { protects: "A section", sequence: ["first", "second"] };
  const TRACKED = { ...RUN, tracking: "#1" };

  it("counts the claims that hold", () => {
    assert.equal(
      checkAdjacency(["other", "first", "second"], {
        run: RUN,
        string: { protects: "A section", contains: "other" },
      }),
      2
    );
  });

  it("finds a run at a later occurrence of its first string", () => {
    assert.equal(
      checkAdjacency(["first", "other", "first", "second"], { run: RUN }),
      1
    );
  });

  it("names the section when a run is no longer contiguous", () => {
    assert.throws(
      () => checkAdjacency(["first", "other", "second"], { run: RUN }),
      /^Error: run: .* docs\/ai-engine\.md "A section" .* now unsourced$/
    );
  });

  it("names the issue of a run that is expected to fail", () => {
    assert.throws(
      () => checkAdjacency(["first"], { run: TRACKED }),
      /now unsourced - issue #1 expects this and says what to do$/
    );
  });

  it("names the issue of a string that is expected to go", () => {
    assert.throws(
      () =>
        checkAdjacency(["first"], {
          string: { protects: "A section", contains: "gone", tracking: "#1" },
        }),
      /now unsourced - issue #1 expects this and says what to do$/
    );
  });
});

describe("readSnapshot", () => {
  it("reads the committed snapshot and the build it came from", () => {
    const snapshot = readSnapshot(SNAPSHOT);
    assert.equal(snapshot.build, generatedFrom.build);
    assert.deepEqual(snapshot.vocabulary, vocabulary);
  });

  it("gives the reason when there is no snapshot", () => {
    assert.match(
      readSnapshot(path.join(__dirname, "no-such-snapshot.json")).error,
      /ENOENT/
    );
  });
});
