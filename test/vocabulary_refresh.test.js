"use strict";

// How the vocabulary refresh cuts a run of members out of server.exe's string list.

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const {
  extractRun,
  MEMBER,
} = require("../scripts/refresh-engine-vocabulary.js");
const { vocabulary } = require("../scripts/lib/engine-vocabulary.json");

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
