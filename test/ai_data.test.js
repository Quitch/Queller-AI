"use strict";

// Runs every AI-data validator as a test, so `node --test` and `npm run validate` are
// the same gate reached two ways - one for a contributor's editor, one for CI.
//
// Also unit-tests findDuplicateKeys directly. It is the only check here that reads raw
// text rather than parsed JSON, because by the time JSON.parse has run the evidence is
// gone - the second value has already overwritten the first. A scanner that is subtly
// wrong would silently stop catching the thing it exists to catch, so it gets fixtures
// rather than only being exercised against data that happens to be clean.

const test = require("node:test");
const assert = require("node:assert");
const { Findings, findDuplicateKeys } = require("../scripts/lib/ai-data.js");
const {
  checkBuild,
  checkBuilders,
  checkBuildScalars,
  checkCondition,
  checkSwitchedOffUsed,
  checkTargetLayers,
} = require("../scripts/validate/ai-schema.js");
const { checkConditionTargets } = require("../scripts/validate/ai-refs.js");

const VALIDATORS = [
  ["ai-schema", require("../scripts/validate/ai-schema.js")],
  ["ai-refs", require("../scripts/validate/ai-refs.js")],
  ["ai-conditions", require("../scripts/validate/ai-conditions.js")],
  ["ai-base-install", require("../scripts/validate/ai-base-install.js")],
];

for (const [name, validator] of VALIDATORS) {
  test(`${name} reports no errors`, () => {
    const findings = new Findings(name);
    const summary = validator.run(findings);
    assert.deepStrictEqual(
      findings.errors.map((e) => `${e.location}: ${e.message}`),
      [],
      `${name} (${summary})`
    );
  });
}

// The tree has priority 0 only on SWITCHED_OFF entries, if any, so the "run() reports nothing"
// tests above cannot distinguish a working check from one that never fires. These drive the check
// directly. See f5a55850 for the real case: q_gold and q_platinum shipped
// `Walker Foundry - Fabbers` at priority 0, and the base install still does.
const switchedOff = new Map([["Switched Off", "a reason"]]);
const scalars = (entry) => {
  const findings = new Findings("test");
  checkBuildScalars("tier/file.json", entry.name, entry, findings, switchedOff);
  return findings.errors.map((e) => e.message);
};

test("priority 0 is flagged as a build that can never fire", () => {
  const errors = scalars({ name: "Walker Foundry - Fabbers", priority: 0 });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /priority 0, so it will never be built/);
});

test("a real priority is not flagged", () => {
  assert.deepStrictEqual(
    scalars({ name: "Walker Foundry - Fabbers", priority: 376 }),
    []
  );
});

test("an entry switched off on purpose may have priority 0", () => {
  assert.deepStrictEqual(scalars({ name: "Switched Off", priority: 0 }), []);
});

test("an entry switched off on purpose must have priority 0", () => {
  const errors = scalars({ name: "Switched Off", priority: 152 });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /is in SWITCHED_OFF .* but has priority 152/);
});

test("a SWITCHED_OFF name that no build entry has is an error", () => {
  const findings = new Findings("test");
  const switchedOff = new Map([
    ["Kept", "a reason"],
    ["Renamed", "a reason"],
  ]);
  checkSwitchedOffUsed(new Set(["Kept", "Other"]), findings, switchedOff);
  const errors = findings.errors.map((e) => e.message);
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /"Renamed" names no build entry/);
});

test("priority 0 is distinguished from an absent priority", () => {
  // A missing priority is checkBuildKeys' business (required key), not this check's -
  // reporting it here too would double-report every malformed entry.
  assert.deepStrictEqual(scalars({ name: "No priority at all" }), []);
});

test("min_num_assisters above max_num_assisters is flagged", () => {
  const errors = scalars({
    name: "Backwards",
    priority: 1,
    min_num_assisters: 4,
    max_num_assisters: 2,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /min_num_assisters 4 above max_num_assisters 2/);
});

test("shared_instance_count is a group name, not a count", () => {
  const errors = scalars({
    name: "Miscounted",
    priority: 1,
    shared_instance_count: 3,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /expected a group name string/);
});

// Every influence type in the tree is legal, so run() cannot show this check fires.
const conditionErrors = (condition) => {
  const findings = new Findings("test");
  checkCondition("tier/file.json", "Threat check", condition, findings);
  return findings.errors.map((e) => e.message);
};

test("an unknown influence type on a threat condition is flagged", () => {
  const errors = conditionErrors({
    test_type: "BaseThreat",
    string0: "Orbitall",
    compare0: ">",
    value0: 0,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /unknown influence type "Orbitall" in string0/);
});

test("a threat ratio condition has both influence types checked", () => {
  const errors = conditionErrors({
    test_type: "BaseThreatRatio",
    string0: "Air",
    string1: "AntiAirr",
    compare0: "<",
    value0: 1,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /unknown influence type "AntiAirr" in string1/);
});

test("a threat condition with no influence type is flagged", () => {
  const errors = conditionErrors({
    test_type: "BaseThreatRatio",
    string0: "Air",
    compare0: "<",
    value0: 1,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /no influence type in string1/);
});

test("Economy and EconomyProduction are legal influence types", () => {
  for (const type of ["Economy", "EconomyProduction"]) {
    assert.deepStrictEqual(
      conditionErrors({
        test_type: "PlanetThreat",
        string0: type,
        compare0: ">",
        value0: 0,
      }),
      []
    );
  }
});

test("string0 is not read as an influence type on other conditions", () => {
  assert.deepStrictEqual(
    conditionErrors({
      test_type: "HasPersonalityTag",
      string0: "queller",
      boolean: true,
    }),
    []
  );
});

test("findDuplicateKeys finds a repeated key in the same object", () => {
  const found = findDuplicateKeys('{\n  "a": 1,\n  "b": 2,\n  "a": 3\n}');
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].key, "a");
  assert.strictEqual(found[0].line, 4);
  assert.strictEqual(found[0].firstLine, 2);
});

test("findDuplicateKeys allows the same key in sibling objects", () => {
  // The whole reason this is a scanner and not a regex: "name" appearing once per
  // build entry is the norm, not a defect.
  const text = '{"build_list": [{"name": "a"}, {"name": "b"}]}';
  assert.deepStrictEqual(findDuplicateKeys(text), []);
});

test("findDuplicateKeys allows the same key at different nesting levels", () => {
  const text = '{"value": 1, "threat": {"value": 2}}';
  assert.deepStrictEqual(findDuplicateKeys(text), []);
});

test("findDuplicateKeys is not fooled by a colon inside a string value", () => {
  // A line-based scanner reads `"a"` here as a second key and reports a duplicate.
  const text = '{"a": "test_type: something", "b": "x"}';
  assert.deepStrictEqual(findDuplicateKeys(text), []);
});

test("findDuplicateKeys is not fooled by an escaped quote", () => {
  const text = '{"a": "say \\"a\\": no", "b": 1}';
  assert.deepStrictEqual(findDuplicateKeys(text), []);
});

test("findDuplicateKeys reports a duplicate nested inside an array element", () => {
  const text =
    '{\n "build_list": [\n  {\n   "name": "x",\n   "priority": 1,\n   "name": "y"\n  }\n ]\n}';
  const found = findDuplicateKeys(text);
  assert.strictEqual(found.length, 1);
  assert.strictEqual(found[0].key, "name");
  assert.strictEqual(found[0].line, 6);
});

// A file removed here stays in the base install's snapshot until the base game takes the
// next copy of this repo, so the gap is reported but does not fail the run.
test("a snapshot path not shipped here is a warning, not an error", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const {
    checkShadowCoverage,
  } = require("../scripts/validate/ai-base-install.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-shadow-"));
  try {
    const snapshot = path.join(tmp, "media", "pa_ex1", "ai_queller", "q_uber");
    const shipped = path.join(tmp, "shipped");
    fs.mkdirSync(snapshot, { recursive: true });
    fs.mkdirSync(path.join(shipped, "q_uber"), { recursive: true });
    for (const name of ["kept.json", "removed.json"]) {
      fs.writeFileSync(path.join(snapshot, name), "{}");
    }
    fs.writeFileSync(path.join(shipped, "q_uber", "kept.json"), "{}");
    const findings = new Findings("test");
    checkShadowCoverage(path.join(tmp, "media"), findings, shipped);
    assert.deepStrictEqual(findings.errors, []);
    assert.deepStrictEqual(
      findings.warnings.map((w) => w.location),
      ["pa/ai_queller/q_uber/removed.json"]
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

const LOCALES = "ui/main/_i18n/locales";

test("the locale files add lobby names and replace none of the game's files", () => {
  const fs = require("node:fs");
  const path = require("node:path");
  const { REPO_ROOT, lobbyNames } = require("../scripts/lib/ai-data.js");
  const names = lobbyNames();
  const folder = path.join(REPO_ROOT, LOCALES);
  const languages = fs.readdirSync(folder);
  assert.notStrictEqual(languages.length, 0);
  for (const language of languages) {
    const files = fs.readdirSync(path.join(folder, language));
    assert.deepStrictEqual(files, ["com.pa.quitch.qquellerai.json"], language);
    const entries = Object.entries(
      JSON.parse(fs.readFileSync(path.join(folder, language, files[0]), "utf8"))
    );
    for (const [key, entry] of entries) {
      assert.ok(names.includes(key), `${language} ${key}`);
      assert.match(entry.message, /^Q-\S/, `${language} ${key}`);
    }
  }
});

test("lobby names with no translation, or the same one, are flagged", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { checkLobbyNames } = require("../scripts/validate/ai-base-install.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-names-"));
  const names = ["Q-Casual", "Q-Random", "Q-Uber"];
  const write = (root, language, file, texts) => {
    const folder = path.join(tmp, root, language);
    fs.mkdirSync(folder, { recursive: true });
    const entries = Object.entries(texts).map(([k, message]) => [
      k,
      { message },
    ]);
    fs.writeFileSync(
      path.join(folder, file),
      JSON.stringify(Object.fromEntries(entries))
    );
  };
  const check = (shipped) => {
    const findings = new Findings("test");
    checkLobbyNames(
      path.join(tmp, "media"),
      findings,
      path.join(tmp, shipped),
      names
    );
    const text = (f) => `${f.location.replace(LOCALES + "/", "")} ${f.message}`;
    return {
      errors: findings.errors.map(text),
      warnings: findings.warnings.map(text),
    };
  };
  try {
    write(`media/${LOCALES}`, "it", "queller.json", {
      "Q-Casual": "Q-Casuale",
      "Q-Uber": "Q-Uber",
    });
    write("good", "it", "own.json", { "Q-Random": "Q-Aleatorio" });
    assert.deepStrictEqual(check("good"), { errors: [], warnings: [] });

    write("same", "it", "own.json", { "Q-Random": "Q-Casuale" });
    assert.deepStrictEqual(check("same").errors, [
      'it shows "Q-Casual" and "Q-Random" as the same name, "Q-Casuale"',
    ]);

    write("replaces", "it", "Queller.json", { "Q-Random": "Q-Aleatorio" });
    assert.match(check("replaces").errors.join(), /^it\/Queller.json replaces/);

    write("missing", "it", "own.json", { "Q-Uber Naval": "Q-Uber Navale" });
    assert.deepStrictEqual(check("missing").errors, [
      'it translates "Q-Uber Naval", which is not a lobby name',
      'it has no translation of "Q-Random"',
    ]);

    write("stale", "it", "own.json", {
      "Q-Random": "Q-Aleatorio",
      "Q-Uber": "Q-Uber",
    });
    assert.deepStrictEqual(check("stale").errors, []);
    assert.match(
      check("stale").warnings.join(),
      /"Q-Uber", which the base game/
    );

    write("unknown", "zz", "own.json", { "Q-Random": "Q-Zz" });
    assert.match(check("unknown").errors.join(), /^zz is not one of/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// The build-contract checks. The tree passes all of them, so each is driven directly:
// a clean run cannot tell a working check from one that never fires.
const {
  checkConditionContract,
  checkEntryContract,
  checkSeparatedConditions,
  ignoredParameters,
} = require("../scripts/lib/build-contract.js");
const { vocabulary } = require("../scripts/lib/engine-vocabulary.json");

const contractErrors = (condition, kind) => {
  const findings = new Findings("test");
  checkConditionContract("tier/file.json", "Entry", condition, kind, findings);
  return findings.errors.map((e) => e.message);
};

test("a parameter the test reads has to be set", () => {
  const errors = contractErrors({
    test_type: "UnitCountOnPlanet",
    unit_type_string0: "Tank",
    value0: 1,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /does not set compare0, which the test reads/);
});

test("an empty unit type expression is flagged", () => {
  const errors = contractErrors({
    test_type: "UnitCountOnPlanet",
    unit_type_string0: " ",
    compare0: "<",
    value0: 1,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /empty unit_type_string0/);
});

test("a yes/no test has to set boolean", () => {
  const errors = contractErrors({ test_type: "AloneOnPlanet" });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /does not set boolean/);
  assert.deepStrictEqual(
    contractErrors({ test_type: "AloneOnPlanet", boolean: false }),
    []
  );
});

test("an attack test needs a world layer in each key it reads", () => {
  const bare = contractErrors({
    test_type: "CanAttackWithPoolUnitsLand",
    string0: "AnySurface",
    string1: "WL_AnySurface",
  });
  assert.strictEqual(bare.length, 1);
  assert.match(bare[0], /"AnySurface" in string0, which is not a world layer/);

  const missing = contractErrors({
    test_type: "CanAttackWithPoolUnitsFighter",
    string0: "WL_Air",
  });
  assert.strictEqual(missing.length, 1);
  assert.match(missing[0], /does not set string1/);

  assert.deepStrictEqual(
    contractErrors({ test_type: "CanAttackWithPoolUnits", string0: "WL_Air" }),
    []
  );
});

test("UnitCountAroundBase takes Ally or Enemy", () => {
  const errors = contractErrors({
    test_type: "UnitCountAroundBase",
    string0: "Self",
    unit_type_string0: "Tank",
    compare0: "<",
    value0: 1,
    value1: 100,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /neither Ally nor Enemy/);
});

test("UnitCountPerPlanetRadius cannot divide by zero or less", () => {
  const errors = contractErrors({
    test_type: "UnitCountPerPlanetRadius",
    unit_type_string0: "Tank",
    compare0: "<",
    value0: 0,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /must be above 0/);
});

test("OnTaskType takes a task name, Commander included", () => {
  const onTask = (task) =>
    contractErrors({ test_type: "OnTaskType", string0: task, boolean: true });
  assert.deepStrictEqual(onTask("Commander"), []);
  assert.deepStrictEqual(onTask("LandAttack"), []);
  assert.match(onTask("Commandr")[0], /not a task name/);
  // It is an argument of the test only: a build entry may not carry it.
  assert.ok(!vocabulary.task_type.values.includes("Commander"));
});

test("a test that reads the builder is an error in a platoon build", () => {
  const condition = { test_type: "CanAffordBuildDemand" };
  assert.match(
    contractErrors(condition, "platoon_builds")[0],
    /a platoon build has none/
  );
  assert.deepStrictEqual(contractErrors(condition, "fabber_builds"), []);
});

test("CanFindPlaceToBuild is an error in a factory build", () => {
  const condition = { test_type: "CanFindPlaceToBuild", string0: "Wall" };
  assert.match(
    contractErrors(condition, "factory_builds")[0],
    /always fails in a factory build/
  );
  assert.deepStrictEqual(contractErrors(condition, "fabber_builds"), []);
});

test("labs-only tests set only boolean, and need a builder", () => {
  assert.deepStrictEqual(
    contractErrors({ test_type: "CanFindEnergySpotToBuild", boolean: true }),
    []
  );
  const unset = contractErrors({ test_type: "AllEnergySpotsFull" });
  assert.strictEqual(unset.length, 1);
  assert.match(unset[0], /does not set boolean/);
  const extra = contractErrors({
    test_type: "BaseHasEmptyEnergySpot",
    boolean: true,
    string0: "Geothermal",
  });
  assert.strictEqual(extra.length, 1);
  assert.match(extra[0], /sets string0, which the test does not read/);
  assert.match(
    contractErrors(
      { test_type: "CanFindEnergySpotToBuild", boolean: true },
      "platoon_builds"
    )[0],
    /a platoon build has none/
  );
});

test("debug is a known key that may not ship switched on", () => {
  assert.ok(vocabulary.condition_key.values.includes("debug"));
  assert.ok(vocabulary.build_spec_key.values.includes("debug"));
  const condition = { test_type: "AloneOnPlanet", boolean: true };
  assert.match(contractErrors({ ...condition, debug: true })[0], /debug on/);
  assert.deepStrictEqual(contractErrors({ ...condition, debug: false }), []);
});

test("target_layers takes a non-empty list of known world layers", () => {
  assert.ok(vocabulary.build_spec_key.values.includes("target_layers"));
  const layerErrors = (layers) => {
    const findings = new Findings("test");
    checkTargetLayers("tier/file.json", "Raid", layers, findings);
    return findings.errors.map((e) => e.message);
  };
  assert.deepStrictEqual(layerErrors(undefined), []);
  assert.deepStrictEqual(layerErrors(["WL_AnySurface"]), []);
  assert.match(layerErrors("WL_AnySurface")[0], /not a non-empty list/);
  assert.match(layerErrors([])[0], /not a non-empty list/);
  assert.match(
    layerErrors(["AnySurface"])[0],
    /unknown target layer "AnySurface"/
  );
  assert.match(
    layerErrors(["WL_Seabed"])[0],
    /unknown target layer "WL_Seabed"/
  );

  const buildErrors = (file) => {
    const findings = new Findings("test");
    const entry = {
      name: "Raid",
      priority: 1,
      builders: ["Commander"],
      task_type: "LandAttack",
      target_layers: ["WL_AnySurface"],
    };
    checkBuild(
      { name: "q_test", templates: new Map() },
      { file, entry, index: 0 },
      findings
    );
    return findings.errors.map((e) => e.message).join("\n");
  };
  assert.doesNotMatch(buildErrors("platoon_builds/land.json"), /target_layers/);
  assert.match(
    buildErrors("fabber_builds/land.json"),
    /"Raid" has target_layers outside a platoon build/
  );
});

test("a parameter the test does not read is an error", () => {
  const errors = contractErrors({
    test_type: "CanAttackWithPoolUnitsLand",
    string0: "WL_AnySurface",
    string1: "WL_AnySurface",
    unit_type_string0: "Mobile | Structure",
  });
  assert.strictEqual(errors.length, 1);
  assert.match(
    errors[0],
    /sets unit_type_string0, which the test does not read/
  );

  assert.deepStrictEqual(
    ignoredParameters({
      test_type: "CanAttackWithPoolUnitsLand",
      string0: "WL_AnySurface",
      string1: "WL_AnySurface",
      unit_type_string0: "Mobile",
    }),
    ["unit_type_string0"]
  );
  assert.deepStrictEqual(
    ignoredParameters({
      test_type: "UnitCountInBase",
      unit_type_string0: "Tank",
      compare0: "<",
      value0: 1,
      value1: 2,
      boolean: true,
    }),
    ["value1", "boolean"]
  );
  assert.deepStrictEqual(
    ignoredParameters({ test_type: "AloneOnPlanet", boolean: true }),
    []
  );
});

test("an unread string0 is allowed on the factory slot tests", () => {
  // Issue #205: it keeps the nuke and anti-nuke entries from sharing a stored result.
  for (const test_type of ["FactoryHasOpenSlot", "FactorySlotsEmpty"]) {
    const condition =
      test_type === "FactorySlotsEmpty"
        ? { test_type, string0: "antinuke", boolean: true }
        : { test_type, string0: "nuke" };
    assert.deepStrictEqual(contractErrors(condition, "factory_builds"), []);
    assert.deepStrictEqual(ignoredParameters(condition), []);

    const errors = contractErrors(
      { ...condition, string1: "nuke" },
      "factory_builds"
    );
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /sets string1, which the test does not read/);
  }

  const elsewhere = contractErrors({
    test_type: "AloneOnPlanet",
    string0: "nuke",
    boolean: true,
  });
  assert.strictEqual(elsewhere.length, 1);
  assert.match(elsewhere[0], /sets string0, which the test does not read/);
});

test("entries with different builders cannot share a factory slot condition", () => {
  // Issue #205: the shared result of a full nuke silo refuses the anti-nuke launcher.
  const inFile = (file, name, builder, ...conditions) => ({
    file,
    index: 0,
    entry: { name, builders: [builder], build_conditions: [conditions] },
  });
  const missile = (...args) =>
    inFile("factory_builds/mla/launcher.json", ...args);
  const sharedErrors = (...builds) => {
    const findings = new Findings("test");
    checkSeparatedConditions({ name: "q_test", builds }, findings);
    return findings.errors.map((e) => e.message);
  };
  const slot = (string0) =>
    string0 === undefined
      ? { test_type: "FactoryHasOpenSlot" }
      : { test_type: "FactoryHasOpenSlot", string0 };

  assert.deepStrictEqual(
    sharedErrors(
      missile("Nuke Missile", "NukeSilo", slot("nuke")),
      missile("Nuke Missile - No Antis", "NukeSilo", slot("nuke")),
      missile("Anti Nuke Missile", "AntiNukeSilo", slot("antinuke"))
    ),
    []
  );

  const bare = sharedErrors(
    missile("Nuke Missile", "NukeSilo", slot()),
    missile("Anti Nuke Missile", "AntiNukeSilo", slot())
  );
  assert.strictEqual(bare.length, 2);
  assert.match(bare[0], /"Nuke Missile" has the same FactoryHasOpenSlot/);
  assert.match(bare[0], /"Anti Nuke Missile", which has other builders/);

  // An empty value, another case, and a debug flag do not separate two conditions.
  for (const [one, two] of [
    [slot(""), slot()],
    [slot("Nuke"), slot("nuke")],
    [{ ...slot("nuke"), debug: true }, slot("nuke")],
  ]) {
    assert.strictEqual(
      sharedErrors(
        missile("Nuke Missile", "NukeSilo", one),
        missile("Anti Nuke Missile", "AntiNukeSilo", two)
      ).length,
      2
    );
  }

  // Issue #420: a base can hold silos of two factions, so a faction folder gets no pass.
  for (const [file, builder] of [
    ["factory_builds/legion/launcher.json", "LegionDefenseAdvancedNukeSilo"],
    ["factory_builds/bugs/launcher.json", "BugNuke"],
    ["factory_builds/exiles/launcher.json", "ExilesNukeSilo"],
    ["factory_builds/subpersonalities/launcher.json", "BugNuke"],
  ]) {
    const twin = (string0) =>
      inFile(file, "Faction Nuke Missile", builder, slot(string0));
    const shared = sharedErrors(
      missile("Nuke Missile", "NukeSilo", slot("mla-nuke")),
      twin("mla-nuke")
    );
    assert.strictEqual(shared.length, 2, file);
    assert.match(shared[0], /which has other builders/);
    assert.deepStrictEqual(
      sharedErrors(
        missile("Nuke Missile", "NukeSilo", slot("mla-nuke")),
        twin("faction-nuke")
      ),
      [],
      file
    );
  }

  // One silo's two missiles share one value: the builder decides the result.
  const exiles = (name) =>
    inFile(
      "factory_builds/exiles/launcher.json",
      name,
      "ExilesNukeSilo",
      slot("exiles-nuke")
    );
  assert.deepStrictEqual(
    sharedErrors(
      exiles("Exiles - NI-2 Chokehold"),
      exiles("Exiles - NI-3 Scalpel")
    ),
    []
  );

  // A builder listed twice is still one builder, and a null entry is skipped.
  assert.deepStrictEqual(
    sharedErrors(
      missile("Nuke Missile", "NukeSilo", slot("nuke")),
      {
        file: "factory_builds/mla/launcher.json",
        index: 1,
        entry: {
          name: "Nuke Missile - No Antis",
          builders: ["NukeSilo", "NukeSilo"],
          build_conditions: [[slot("nuke")]],
        },
      },
      { file: "factory_builds/mla/launcher.json", index: 2, entry: null }
    ),
    []
  );

  // Values of the wrong type are skipped, not turned into strings.
  const hostile = { toString: 1 };
  assert.deepStrictEqual(
    sharedErrors(
      missile("Nuke Missile", hostile, slot()),
      missile("Anti Nuke Missile", "AntiNukeSilo", { test_type: hostile }),
      missile("Anti Nuke Missile - Rush", "AntiNukeSilo", null, 7)
    ),
    []
  );
  const unnamed = sharedErrors(
    missile(hostile, "NukeSilo", slot()),
    missile(hostile, "AntiNukeSilo", slot())
  );
  assert.strictEqual(unnamed.length, 2);
  assert.match(unnamed[0], /"#0" has the same FactoryHasOpenSlot/);

  // A test with no separator is shared on purpose.
  assert.deepStrictEqual(
    sharedErrors(
      missile("A", "NukeSilo", { test_type: "AloneOnPlanet", boolean: true }),
      missile("B", "AntiNukeSilo", {
        test_type: "AloneOnPlanet",
        boolean: true,
      })
    ),
    []
  );
});

const fakeTier = () => ({
  name: "tier",
  unitMap: new Map([
    ["Commander", { entry: { unit_types: "Commander & Custom58" } }],
    ["AnyBasicFabber", { entry: { unit_types: "Fabber & Basic" } }],
  ]),
  templates: new Map([
    [
      "One_Gun",
      { definition: { units: [{ unit_types: "Artillery", max_count: 1 }] } },
    ],
    [
      "Two_Guns",
      { definition: { units: [{ unit_types: "Artillery", max_count: 2 }] } },
    ],
  ]),
});

const entryErrors = (file, entry) => {
  const findings = new Findings("test");
  checkEntryContract(fakeTier(), { file, entry, index: 0 }, findings);
  return findings.errors.map((e) => e.message);
};

test("base_sort is flagged outside a fabber build", () => {
  const entry = { name: "Sorted", base_sort: "FromBuilder" };
  assert.match(
    entryErrors("factory_builds/a.json", entry)[0],
    /only a fabber build reads/
  );
  assert.deepStrictEqual(entryErrors("fabber_builds/a.json", entry), []);
});

test("base sort modes and placement types are separate whitelists", () => {
  assert.deepStrictEqual(vocabulary.base_sort.values, [
    "FromBuilder",
    "FromMainBase",
    "FromPerimeter",
  ]);
  for (const value of vocabulary.placement_type.values) {
    assert.ok(!vocabulary.base_sort.values.includes(value), value);
  }
});

test("the layers the binary's run lacks are whitelisted, except the alias", () => {
  for (const layer of ["AnyLand", "DeepWater", "Underwater", "Structure"]) {
    assert.ok(vocabulary.world_layer.values.includes("WL_" + layer), layer);
  }
  assert.ok(!vocabulary.world_layer.values.includes("WL_Land"));
});

test("a unit_count_rules range above the engine's maximum is flagged", () => {
  const entry = (range) => ({
    name: "Spaced",
    placement_rules: {
      unit_count_rules: [{ unit_type_string: "Tank", range }],
    },
  });
  assert.match(
    entryErrors("fabber_builds/a.json", entry(250))[0],
    /range of 250, above the engine's maximum of 200/
  );
  assert.deepStrictEqual(entryErrors("fabber_builds/a.json", entry(200)), []);
});

// Issue #381. The engine does not apply a rule on an empty expression.
test("a unit_count_rules rule needs a unit_type_string", () => {
  const errors = (rule) =>
    entryErrors("fabber_builds/a.json", {
      name: "Spread",
      placement_rules: { unit_count_rules: [rule] },
    });
  assert.match(errors({ range: 50 })[0], /does not set unit_type_string/);
  assert.match(
    errors({ unit_type_string: 5 })[0],
    /unit_type_string of type number, expected string/
  );
  assert.match(
    errors({ unit_type_string: null })[0],
    /unit_type_string of type null, expected string/
  );
  for (const empty of ["", "  "]) {
    assert.match(
      errors({ unit_type_string: empty })[0],
      /empty unit_count_rules unit_type_string, which matches no unit/
    );
  }
  assert.deepStrictEqual(errors({ unit_type_string: "Tank" }), []);
  assert.deepStrictEqual(
    entryErrors("fabber_builds/a.json", {
      name: "Spread",
      placement_rules: { unit_count_rules: [null, "Tank"] },
    }),
    []
  );
});

test("a platoon pool count must take only units that can move", () => {
  const pool = (
    test,
    expression,
    task = "LandAttack",
    file = "platoon_builds/a.json"
  ) =>
    entryErrors(file, {
      name: "Platoon",
      task_type: task,
      build_conditions: [
        [
          {
            test_type: test,
            unit_type_string0: expression,
            ...(test === "UnitPoolRatio"
              ? { unit_type_string1: "Bot & Mobile" }
              : {}),
            compare0: ">=",
            value0: 1,
          },
        ],
      ],
    });
  assert.match(
    pool("UnitPoolCount", "Bot & SelfDestruct")[0],
    /"Bot & SelfDestruct" in unit_type_string0 of UnitPoolCount, which must require Mobile, or Structure for an Artillery, Nuke or UnitCannon platoon/
  );
  assert.strictEqual(pool("UnitPoolRatio", "Land & Titan").length, 1);
  const ratio = entryErrors("platoon_builds/a.json", {
    name: "Platoon",
    task_type: "LandAttack",
    build_conditions: [
      [
        {
          test_type: "UnitPoolRatio",
          unit_type_string0: "Bot & Mobile",
          unit_type_string1: "Land & Titan",
          compare0: ">=",
          value0: 1,
        },
      ],
    ],
  });
  assert.strictEqual(ratio.length, 1);
  assert.match(ratio[0], /in unit_type_string1 of UnitPoolRatio/);
  assert.deepStrictEqual(
    pool("UnitPoolCount", "Bot & Mobile & SelfDestruct"),
    []
  );
  for (const task of ["Artillery", "Nuke", "UnitCannon"]) {
    assert.deepStrictEqual(pool("UnitPoolCount", "Structure & Nuke", task), []);
  }
  // Only a structure platoon counts buildings.
  assert.strictEqual(pool("UnitPoolCount", "Land & Structure").length, 1);
  // Only a platoon build forms platoons, and only the pool tests count the pool.
  assert.deepStrictEqual(
    pool(
      "UnitPoolCount",
      "Orbital & Transport",
      undefined,
      "fabber_builds/a.json"
    ),
    []
  );
  assert.deepStrictEqual(pool("UnitCountOnPlanet", "Air & Scout"), []);
});

test("a platoon template squad must take only units that can move", () => {
  const { checkTemplates } = require("../scripts/validate/ai-schema.js");
  const errors = (unitTypes, ...tasks) => {
    const findings = new Findings("test");
    const units = [{ unit_types: unitTypes, min_count: 1, max_count: 1 }];
    checkTemplates(
      {
        name: "tier",
        templates: new Map([["T", { file: "t.json", definition: { units } }]]),
        builds: tasks.map((task, index) => ({
          file: "platoon_builds/a.json",
          entry: { name: `P${index}`, to_build: "T", task_type: task },
          index,
        })),
      },
      findings
    );
    return findings.errors.map((e) => e.message);
  };
  assert.match(errors("Bot & SelfDestruct")[0], /must require Mobile/);
  assert.match(errors("Bot & Mobile | Bot & SelfDestruct")[0], /must require/);
  assert.deepStrictEqual(errors("(Bot & Offense & Mobile) - Titan"), []);
  // A teleport platoon drops what cannot walk through.
  assert.strictEqual(errors("Land - Mobile", "TeleportLandToPlanet").length, 1);
  assert.deepStrictEqual(errors("Land & Mobile", "TeleportLandToPlanet"), []);
  // Structure is for templates that only structure platoons form, or that none forms.
  assert.deepStrictEqual(errors("Structure & Nuke"), []);
  assert.deepStrictEqual(errors("Structure & Nuke", "Nuke"), []);
  assert.strictEqual(errors("Land & Structure", "LandAttack").length, 1);
  assert.strictEqual(
    errors("Structure & Nuke", "Nuke", "LandAttack").length,
    1
  );
});

test("an artillery platoon needs a template it can use up", () => {
  const platoon = (task, template) =>
    entryErrors("platoon_builds/a.json", {
      name: "Platoon",
      task_type: task,
      to_build: template,
    });
  assert.deepStrictEqual(platoon("Artillery", "One_Gun"), []);
  assert.match(
    platoon("Artillery", "Two_Guns")[0],
    /one squad with max_count 1/
  );
});

test("debug left on a build entry is flagged", () => {
  assert.match(
    entryErrors("fabber_builds/a.json", { name: "Loud", debug: true })[0],
    /debug on/
  );
});

// No condition in the tree names another unit than its entry builds, so run() cannot show
// this check fires.
const targetErrors = (entry, keys, test_type = "CanFindPlaceToBuild") => {
  const tier = {
    name: "tier",
    unitMap: new Map([
      ["Wall", {}],
      ["Gate", {}],
    ]),
  };
  const build_conditions = keys.map((string0) => [{ test_type, string0 }]);
  const findings = new Findings("test");
  checkConditionTargets(
    tier,
    "tier/file.json",
    "Copied",
    { ...entry, build_conditions },
    findings
  );
  return findings.errors.map((e) => e.message);
};

test("a condition about another unit than the entry builds is flagged", () => {
  for (const test_type of ["CanFindPlaceToBuild", "CanAffordPotentialDrain"]) {
    assert.deepStrictEqual(
      targetErrors({ to_build: "Wall" }, ["Wall", "Gate"], test_type),
      [`"Copied" has ${test_type} naming "Gate", but builds "Wall"`]
    );
  }
});

test("an AreaBuild entry's conditions are held to its unit too", () => {
  const entry = { to_build: "Wall", task_type: "AreaBuild" };
  assert.deepStrictEqual(targetErrors(entry, ["Wall"]), []);
  assert.strictEqual(targetErrors(entry, ["Gate"]).length, 1);
});

test("a condition's unit is not compared where the entry builds none", () => {
  const task = { task_type: "BuilderAssist" };
  assert.deepStrictEqual(targetErrors(task, ["Gate"]), []);
  const platoon = { to_build: "Patrol_Template" };
  assert.deepStrictEqual(targetErrors(platoon, ["Gate"]), []);
});

test("string0 is not read as a unit on other conditions", () => {
  assert.deepStrictEqual(
    targetErrors({ to_build: "Wall" }, ["Gate"], "HasPersonalityTag"),
    []
  );
});

test("a condition that names no unit is not also reported as another unit", () => {
  const errors = targetErrors({ to_build: "Wall" }, ["Gaet"]);
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /not in tier's unit maps/);
});

test("CanFindPlaceToBuild may not name a unit that needs a map feature", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const {
    checkPlacementFeatures,
  } = require("../scripts/validate/ai-base-install.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-feature-"));
  try {
    const write = (relative, json) => {
      const file = path.join(tmp, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(json));
    };
    // The requirement is inherited, which is the case a shallow check would miss.
    write("pa/units/base_mex/base_mex.json", {
      feature_requirements: ["metal_spot"],
    });
    write("pa/units/mex/mex.json", {
      base_spec: "/pa/units/base_mex/base_mex.json",
    });
    write("pa/units/wall/wall.json", {});
    const condition = (key) => ({
      test_type: "CanFindPlaceToBuild",
      string0: key,
    });
    const tier = {
      name: "tier",
      unitMap: new Map([
        ["Mex", { entry: { spec_id: "/pa/units/mex/mex.json" } }],
        ["Wall", { entry: { spec_id: "/pa/units/wall/wall.json" } }],
      ]),
      builds: [
        {
          file: "fabber_builds/a.json",
          entry: {
            name: "Both",
            build_conditions: [[condition("Mex"), condition("Wall")]],
          },
        },
      ],
    };
    const findings = new Findings("test");
    checkPlacementFeatures([tier], tmp, [], findings);
    assert.strictEqual(findings.errors.length, 1);
    assert.match(
      findings.errors[0].message,
      /needs a map feature \(metal_spot\)/
    );
    assert.match(findings.errors[0].message, /mex\.json/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("the air-support test has its two layers checked", () => {
  const support = (friendly, enemy) =>
    contractErrors({
      test_type: "CanProvideAirSupportWithPoolUnits",
      string0: "fighter_attack",
      string1: friendly,
      string2: enemy,
      unit_type_string0: "Air",
    });
  assert.deepStrictEqual(support("WL_Air", "WL_Air"), []);
  const errors = support("AnySurfac", "air");
  assert.strictEqual(errors.length, 2);
  assert.match(errors[0], /"AnySurfac" in string1, which is not a world layer/);
  assert.match(errors[1], /"air" in string2, which is not a world layer/);
});

test("a test_type named after an inherited property is not looked up", () => {
  for (const name of ["constructor", "toString", "__proto__"]) {
    assert.deepStrictEqual(contractErrors({ test_type: name }), []);
    assert.deepStrictEqual(ignoredParameters({ test_type: name }), []);
  }
});

test("a parameter of the wrong JSON type is flagged", () => {
  const errors = contractErrors({
    test_type: "UnitCountOnPlanet",
    unit_type_string0: "Tank",
    compare0: "<",
    value0: "0",
    boolean: "false",
    debug: 1,
  });
  assert.deepStrictEqual(
    errors.map((message) => /has (\w+) of type (\w+)/.exec(message).slice(1)),
    [
      ["value0", "string"],
      ["boolean", "string"],
      ["debug", "number"],
    ]
  );
  assert.match(
    contractErrors({
      test_type: "UnitCountOnPlanet",
      unit_type_string0: "Tank",
      compare0: "<",
      value0: null,
    })[0],
    /value0 of type null, expected number/
  );
  assert.match(
    entryErrors("fabber_builds/a.json", {
      name: "Spaced",
      debug: "true",
      placement_rules: {
        unit_count_rules: [{ unit_type_string: "Tank", range: "250" }],
      },
    }).join("\n"),
    /debug of type string[\s\S]*range of type string/
  );
});

const {
  expressionMistake,
  matchesExpression,
  requiresType,
} = require("../scripts/lib/build-contract.js");

// `|` applies last, and `&` and `-` left to right.
test("requiresType says yes only where every unit matched carries the type", () => {
  const cases = [
    ["Land & Mobile - Fabber - Titan", true],
    ["(Land & Mobile)", true],
    ["Orbital & (Recon | Scout) & Mobile", true],
    ["((Naval & Mobile) | (Naval & Custom1 & Mobile - Sub)) - Fabber", true],
    ["Mobile & Bot | Mobile & Tank", true],
    ["Mobile - Fabber | Air & Mobile", true],
    ["Mobile & Bot | Tank - Mobile", false],
    ["Mobile | Structure", false],
    ["Land - (Air | Mobile)", false],
    ["Land - Fabber & Mobile", true],
    ["Land - Mobile & Fabber", false],
    ["Land - (Fabber & Mobile)", false],
    ["Land | Air & Mobile", false],
    ["Land - Mobile", false],
    ["", false],
  ];
  for (const [expression, expected] of cases) {
    assert.strictEqual(
      requiresType(expression, "Mobile"),
      expected,
      expression
    );
  }
});

// For a Commander, the probe expressions in docs/ai-engine.md, "Unit-type expressions",
// and one with `|` in brackets.
test("matchesExpression applies | last, and & and - left to right", () => {
  const commander = new Set(["Commander"]);
  const cases = [
    ["Commander | Commander & Air", true],
    ["Commander | Commander - Commander", true],
    ["Air & Commander | Commander", true],
    ["Commander - Air", true],
    ["Commander & Air", false],
    ["Commander - Commander & Air", false],
    ["Commander - (Commander - Commander & Air)", true],
    ["Commander - Commander - Commander", false],
    ["Commander - (Commander - Commander - Commander)", true],
    ["Commander - Air & Commander", true],
    ["Commander - Air - Air", true],
    ["(Commander | Air) & Air", false],
  ];
  for (const [expression, expected] of cases) {
    assert.strictEqual(
      matchesExpression(expression, commander),
      expected,
      expression
    );
  }
});

// The mistakes in docs/ai-engine.md, "Mistakes in an expression", except an unknown type
// name, which validate:base-install reports.
test("expressionMistake names what is wrong with an expression", () => {
  const cases = [
    ["Land Tank", 'has nothing between "Land" and "Tank"'],
    ["Land & Mobile Tank", 'has nothing between "Mobile" and "Tank"'],
    ["Land (Tank | Bot)", 'has nothing between "Land" and "("'],
    ["(Land) (Tank)", 'has nothing between ")" and "("'],
    ["(Land & Tank", 'has a "(" that is never closed'],
    ["Mobile - ((Land | Air) & Tank", 'has a "(" that is never closed'],
    ["Land &", 'has no type after the last "&"'],
    ["Land & (", 'has no type after the last "("'],
    ["& Land", 'has no type before a "&"'],
    ["Land & | Tank", 'has no type before a "|"'],
    ["(Land -) & Tank", 'has no type before a ")"'],
    ["Land & ()", 'has no type before a ")"'],
    ["Land)", 'has a ")" that closes no bracket'],
    ["(Land & Tank)) | (Air", 'has a ")" that closes no bracket'],
    ["Land + Tank", 'has a "+", which is not part of any expression'],
    ["Land, Tank", 'has a ",", which is not part of any expression'],
  ];
  for (const [expression, expected] of cases) {
    assert.strictEqual(expressionMistake(expression), expected, expression);
  }
});

test("expressionMistake accepts a well-formed expression", () => {
  for (const expression of [
    "Tank",
    "Custom58",
    "(Land & Mobile)",
    "Land & Mobile - Fabber | Air",
    "((Naval & Mobile) | (Naval & Custom1 & Mobile - Sub)) - Fabber",
    "Commander - (Commander - (Commander - (Air | Land)))",
    // Extra spaces were tested in a game and change nothing.
    "Commander  &  Air",
    // No type at all is another check's to report.
    "",
    "  ",
  ]) {
    assert.strictEqual(expressionMistake(expression), null, expression);
  }
});

test("a malformed expression is reported in each field that holds one", () => {
  const { checkExpressions } = require("../scripts/validate/ai-schema.js");
  const errors = (expression) => {
    const findings = new Findings("test");
    const build = (file, name, entry) => ({ file, entry: { name, ...entry } });
    checkExpressions(
      {
        name: "tier",
        unitMap: new Map([
          [
            "Key",
            { file: "unit_maps/a.json", entry: { unit_types: expression } },
          ],
          [
            "Spec",
            { file: "unit_maps/a.json", entry: { spec_id: "/pa/a.json" } },
          ],
        ]),
        templates: new Map([
          [
            "Squads",
            {
              file: "platoon_templates/a.json",
              definition: {
                units: [{ unit_types: "Tank" }, { unit_types: expression }],
              },
            },
          ],
          // Other checks report the shapes below, so this one must get past them.
          [
            "Object",
            { file: "platoon_templates/a.json", definition: { units: {} } },
          ],
        ]),
        builds: [
          { file: "fabber_builds/a.json", entry: null },
          build("fabber_builds/a.json", "Rule", {
            placement_rules: {
              unit_count_rules: [null, { unit_type_string: expression }],
            },
          }),
          build("platoon_builds/a.json", "Conditions", {
            build_conditions: [
              [{ test_type: "UnitCount", unit_type_string0: expression }],
              // The engine has no such test, and the field is checked all the same.
              [{ test_type: "NoSuchTest", unit_type_string1: expression }],
              [{ test_type: "UnitCount", unit_type_string0: 5 }],
            ],
          }),
        ],
      },
      findings
    );
    return findings.errors.map((e) => `${e.location}: ${e.message}`);
  };
  const everywhere = (expression, mistake) =>
    [
      ["unit_maps/a.json", "Key", "unit_types"],
      ["platoon_templates/a.json", "Squads", "unit_types"],
      ["fabber_builds/a.json", "Rule", "unit_type_string"],
      ["platoon_builds/a.json", "Conditions", "unit_type_string0"],
      ["platoon_builds/a.json", "Conditions", "unit_type_string1"],
    ].map(
      ([file, name, field]) =>
        `tier/${file} ("${name}"): ${field} "${expression}" ${mistake}`
    );
  // Both passed every validator before this check.
  assert.deepStrictEqual(
    errors("Air Mobile"),
    everywhere("Air Mobile", 'has nothing between "Air" and "Mobile"')
  );
  assert.deepStrictEqual(
    errors("Air &"),
    everywhere("Air &", 'has no type after the last "&"')
  );
  assert.deepStrictEqual(errors("Air & (Mobile | (Land - Tank))"), []);
});

test("an empty feature_requirements clears the one a base spec sets", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const {
    checkPlacementFeatures,
  } = require("../scripts/validate/ai-base-install.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-feature-"));
  try {
    const write = (root, relative, json) => {
      const file = path.join(tmp, root, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(json));
    };
    write("media", "pa/units/mex/mex.json", {
      feature_requirements: ["metal_spot"],
    });
    write("media", "pa/units/free/free.json", {
      base_spec: "/pa/units/mex/mex.json",
      feature_requirements: [],
    });
    // A mod's copy of a spec wins over the base game's at the same path.
    write("legion", "pa/units/mex/mex.json", {});
    const tier = (key, spec) => ({
      name: "tier",
      unitMap: new Map([[key, { entry: { spec_id: spec } }]]),
      builds: [
        {
          file: "fabber_builds/a.json",
          entry: {
            name: "Entry",
            build_conditions: [
              [{ test_type: "CanFindPlaceToBuild", string0: key }],
            ],
          },
        },
      ],
    });
    const errors = (key, spec, installs) => {
      const findings = new Findings("test");
      checkPlacementFeatures(
        [tier(key, spec)],
        path.join(tmp, "media"),
        installs,
        findings
      );
      return findings.errors.length;
    };
    assert.strictEqual(errors("Free", "/pa/units/free/free.json", []), 0);
    assert.strictEqual(errors("Mex", "/pa/units/mex/mex.json", []), 1);
    // Legion's copy needs no feature, but a game without Legion loads the base copy.
    assert.strictEqual(
      errors("Mex", "/pa/units/mex/mex.json", [
        { roots: [path.join(tmp, "legion")] },
      ]),
      1
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a wrong type is reported once, and null by name", () => {
  const errors = contractErrors({
    test_type: "UnitCountAroundBase",
    string0: ["Ally"],
    unit_type_string0: "Tank",
    compare0: "<",
    value0: 1,
    value1: 100,
  });
  assert.strictEqual(errors.length, 1);
  assert.match(errors[0], /string0 of type object, expected string/);
  for (const value of [[], [""], [" "]]) {
    const wrong = contractErrors({
      test_type: "UnitCount",
      unit_type_string0: value,
      compare0: ">",
      value0: 1,
    });
    assert.strictEqual(wrong.length, 1);
    assert.match(wrong[0], /unit_type_string0 of type object/);
  }
  assert.match(
    entryErrors("fabber_builds/a.json", {
      name: "Nulls",
      debug: null,
      placement_rules: {
        unit_count_rules: [{ unit_type_string: "Tank", range: null }, null],
      },
    }).join("\n"),
    /debug of type null[\s\S]*range of type null/
  );
});

test("a unit_count_rules member that is not an object is reported", () => {
  const { checkPlacement } = require("../scripts/validate/ai-schema.js");
  const messages = (rules) => {
    const findings = new Findings("test");
    checkPlacement("tier/file.json", "Entry", rules, findings);
    return findings.errors.map((e) => e.message);
  };
  assert.match(
    messages({ unit_count_rules: [null] })[0],
    /unit_count_rules member that is not an object/
  );
  assert.match(
    messages({ unit_count_rules: {} })[0],
    /unit_count_rules is not an array/
  );
});

// Decided from unit specs, not from the words in a key's expression: a Commander
// carries more types than `Commander`, so `Custom58` alone can be one.
test("a fabber build that waits for a threatened base needs a Commander", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const {
    checkThreatenedFabberBuilds,
  } = require("../scripts/validate/ai-base-install.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-commander-"));
  try {
    const write = (relative, json) => {
      const file = path.join(tmp, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(json));
    };
    write("pa/units/commanders/base_commander/base_commander.json", {
      unit_types: [
        "UNITTYPE_Commander",
        "UNITTYPE_Custom58",
        "UNITTYPE_Construction",
        "UNITTYPE_Mobile",
      ],
    });
    write("pa/units/commanders/one/one.json", {
      base_spec: "/pa/units/commanders/base_commander/base_commander.json",
    });
    write("pa/units/land/fabber/fabber.json", {
      unit_types: ["UNITTYPE_Fabber", "UNITTYPE_Mobile"],
    });
    // The base game keeps a spec that is not a Commander in its commanders folder.
    write("pa/units/commanders/avatar/avatar.json", {
      unit_types: ["UNITTYPE_Fabber", "UNITTYPE_Air", "UNITTYPE_Debug"],
    });
    // Files that are not a readable spec are passed over.
    write("pa/units/commanders/broken/null.json", null);
    write("pa/units/commanders/broken/base.json", { unit_types: "Commander" });
    write("pa/units/commanders/broken/child.json", {
      base_spec: "/pa/units/commanders/broken/base.json",
    });
    write("pa/units/commanders/broken/orphan.json", {
      base_spec: "/pa/units/commanders/broken/null.json",
    });
    const keys = {
      LegionFabber: { unit_types: "(Fabber & Basic & Custom1) - Orbital" },
      LegionCommander: { unit_types: "Commander & Custom1" },
      AnyFabber: { unit_types: "(Fabber & (Basic | Debug)) & Custom58" },
      Faction: { unit_types: "Custom58" },
      Builders: { unit_types: "Construction & Mobile" },
      NotCommander: { unit_types: "Construction - (Air - Commander)" },
      FabberSpec: { spec_id: "/pa/units/land/fabber/fabber.json" },
      CommanderSpec: { spec_id: "/pa/units/commanders/one/one.json" },
      LegionSpec: { spec_id: "/pa/units/land/l_fabber/l_fabber.json" },
    };
    const errors = (builders, file = "fabber_builds/a.json") => {
      const tier = {
        name: "tier",
        unitMap: new Map(
          Object.entries(keys).map(([key, entry]) => [key, { entry }])
        ),
        builds: [
          {
            file,
            entry: {
              name: "Bunker",
              builders,
              build_conditions: [
                [{ test_type: "BaseThreatened", boolean: true }],
              ],
            },
          },
        ],
      };
      const findings = new Findings("test");
      checkThreatenedFabberBuilds([tier], tmp, [], findings);
      return findings.errors.length;
    };
    assert.strictEqual(errors(["AnyFabber"]), 1);
    assert.strictEqual(errors(["AnyFabber", "FabberSpec"]), 1);
    assert.strictEqual(errors(["LegionFabber"]), 1);
    // Each of these can be a Commander, or cannot be shown not to be one.
    for (const key of [
      "LegionCommander",
      "Faction",
      "Builders",
      "NotCommander",
      "CommanderSpec",
      "LegionSpec",
      "Unmapped",
    ]) {
      assert.strictEqual(errors(["AnyFabber", key]), 0, key);
    }
    // A factory builds whatever its base's state, so the test can pass there.
    assert.strictEqual(errors(["AnyFabber"], "factory_builds/a.json"), 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// A zero count's `boolean` is set by whether it counts the unit its own entry builds,
// decided from unit specs.
test("a zero count is checked in each game its entry runs in", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const {
    checkZeroCountBoolean,
  } = require("../scripts/validate/ai-base-install.js");
  const { byFolder } = require("../scripts/lib/factions.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-zero-games-"));
  try {
    const write = (relative, json) => {
      const file = path.join(tmp, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(json));
    };
    const factory = "/pa/units/bot_factory/bot_factory.json";
    const types = (...names) => ({
      unit_types: names.map((name) => `UNITTYPE_${name}`),
    });
    write(factory, types("Factory", "Structure", "Basic", "Bot"));
    write("pa/units/unit_list.json", { units: [factory] });
    // Legion ships its own copy of the factory, without `Bot`; Exiles lists the base
    // game's factory and ships no copy, so it reads the base game's.
    write(`legion${factory}`, types("Factory", "Structure", "Basic"));
    write("legion/pa/units/unit_list.json", { units: [factory] });
    write("exiles/pa/units/unit_list.json", { units: [factory] });
    const installs = ["legion", "exiles"].map((folder) => ({
      faction: byFolder(folder),
      roots: [path.join(tmp, folder)],
    }));
    const run = (file, condition, mods = installs) => {
      const tier = {
        name: "tier",
        unitMap: new Map([
          [
            "BotFactory",
            { file: "unit_maps/ai_unit_map.json", entry: { spec_id: factory } },
          ],
        ]),
        builds: [
          {
            file,
            entry: {
              name: "Entry",
              to_build: "BotFactory",
              build_conditions: [[condition]],
            },
          },
        ],
      };
      const findings = new Findings("test");
      checkZeroCountBoolean([tier], tmp, mods, findings);
      return {
        errors: findings.errors.map((e) => e.message),
        warnings: findings.warnings.map((w) => w.message),
        notes: findings.notes,
      };
    };
    const count = (type, extra = {}) => ({
      test_type: "UnitCountOnPlanet",
      unit_type_string0: type,
      compare0: "<",
      value0: 1,
      ...extra,
    });
    // An MLA entry runs with and without each mod. Where they agree, the verdict
    // stands; where Legion's copy decides otherwise, no boolean is right in both.
    assert.strictEqual(
      run("fabber_builds/mla/a.json", count("Factory & Basic")).errors.length,
      1
    );
    const split = run("fabber_builds/mla/a.json", count("Bot & Factory"));
    assert.deepStrictEqual(split.errors, []);
    assert.match(
      split.warnings[0],
      /in the base game or the Exiles game but not in the Legion Expansion game/
    );
    // A Legion entry runs only with Legion, so Legion's copy decides, whatever order
    // the mods are installed in and whichever other mod lists the same unit.
    for (const mods of [installs, [...installs].reverse()]) {
      const legion = (extra) =>
        run("fabber_builds/legion/a.json", count("Bot & Factory", extra), mods);
      assert.deepStrictEqual(legion().errors, []);
      assert.match(
        legion({ boolean: true }).errors[0],
        /does not count the unit this entry builds/
      );
    }
    // An entry for a mod that is not installed is not checked, and the note says so.
    const bugs = run("fabber_builds/bugs/a.json", count("Factory & Basic"));
    assert.deepStrictEqual(bugs.errors, []);
    assert.match(
      bugs.notes.join("\n"),
      /1 skipped, their unit not found \(not installed here: Bug Faction\)/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// Issue #381. A placement rule that matches no unit is not applied.
test("a placement rule must match a unit in a game its entry runs in", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const {
    checkCountRuleMatches,
  } = require("../scripts/validate/ai-base-install.js");
  const { byFolder } = require("../scripts/lib/factions.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-rule-match-"));
  try {
    const write = (relative, json) => {
      const file = path.join(tmp, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        typeof json === "string" ? json : JSON.stringify(json)
      );
    };
    const spec = (name) => `/pa/units/${name}/${name}.json`;
    const types = (...names) => ({
      unit_types: names.map((name) => `UNITTYPE_${name}`),
    });
    write(spec("tank"), types("Tank", "Mobile", "Land"));
    write(spec("aa"), types("Structure", "AirDefense"));
    write("pa/units/unit_list.json", { units: [spec("tank"), spec("aa")] });
    write(`legion${spec("shield")}`, types("Structure", "Shield"));
    write("legion/pa/units/unit_list.json", {
      units: [spec("tank"), spec("aa"), spec("shield")],
    });
    write("exiles/pa/units/unit_list.json", {
      units: [spec("tank"), spec("aa")],
    });
    // A unit list that cannot be read leaves its game unable to judge.
    write("bugs/pa/units/unit_list.json", "{");
    const installs = ["legion", "exiles", "bugs"].map((folder) => ({
      faction: byFolder(folder),
      roots: [path.join(tmp, folder)],
    }));
    const run = (file, rules, toBuild = "Turret", mods = installs) => {
      const tier = {
        name: "tier",
        unitMap: new Map([
          [
            "Turret",
            {
              file: "unit_maps/ai_unit_map.json",
              entry: { spec_id: spec("aa") },
            },
          ],
          [
            "Shield",
            {
              file: "unit_maps/legion.json",
              entry: { spec_id: spec("shield") },
            },
          ],
        ]),
        builds: [
          {
            file,
            entry: {
              name: "Entry",
              to_build: toBuild,
              placement_rules: {
                unit_count_rules: rules.map((unit_type_string) => ({
                  unit_type_string,
                })),
              },
            },
          },
        ],
      };
      const findings = new Findings("test");
      checkCountRuleMatches([tier], tmp, mods, findings);
      return {
        warnings: findings.warnings.map((w) => w.message),
        errors: findings.errors,
        notes: findings.notes.join("\n"),
      };
    };
    const mla = "fabber_builds/mla/a.json";
    const legion = "fabber_builds/legion/a.json";
    // A rule that matches a unit passes, in the base game or only in the game of the
    // faction that runs the entry.
    assert.deepStrictEqual(run(mla, ["Structure & AirDefense"]).warnings, []);
    assert.deepStrictEqual(run(legion, ["Structure & Shield"]).warnings, []);
    // An MLA entry also runs in every game without Legion, where the rule matches
    // nothing.
    assert.match(
      run(mla, ["Structure & Shield"]).warnings[0],
      /"Structure & Shield", which matches no unit in the base game and the Exiles game, so/
    );
    // `&` and `-` apply left to right, so this is (Shield - Structure) & AirDefense.
    assert.strictEqual(
      run(legion, ["Shield - Structure & AirDefense"]).warnings.length,
      1
    );
    const none = run(mla, ["Commander & Air"]);
    assert.strictEqual(none.warnings.length, 1);
    assert.match(
      none.warnings[0],
      /rule on "Commander & Air", which matches no unit in the base game, the Legion Expansion game, and the Exiles game, so the rule is not applied there/
    );
    assert.deepStrictEqual(none.errors, []);
    assert.match(
      run(mla, ["Commander & Air"], "Turret", installs.slice(0, 1)).warnings[0],
      /no unit in the base game and the Legion Expansion game, so/
    );
    // A Legion entry runs only with Legion, and a shared folder's entry only with the
    // faction of the unit it builds.
    assert.match(
      run(legion, ["Tank & Structure"]).warnings[0],
      /matches no unit in the Legion Expansion game, so/
    );
    assert.match(
      run("fabber_builds/subpersonalities/a.json", ["Tank & Shield"], "Shield")
        .warnings[0],
      /matches no unit in the Legion Expansion game, so/
    );
    assert.match(
      run(legion, ["Tank & Structure"], "Unmapped").warnings[0],
      /matches no unit in the Legion Expansion game, so/
    );
    // build-contract.js reports a rule that is missing, not a string, or empty.
    assert.deepStrictEqual(run(mla, [undefined, 5, "", " "]).warnings, []);
    // Not judged: an entry whose game's unit list cannot be read, and one whose mod is
    // not installed.
    const skipped = (mods) =>
      run("fabber_builds/bugs/a.json", ["Commander & Air"], "Turret", mods);
    const note =
      "0 placement rule(s) matched against the units of the games their entry runs " +
      "in; 1 skipped, no unit list found for any game their entry runs in";
    assert.deepStrictEqual(skipped(installs).warnings, []);
    assert.strictEqual(
      skipped(installs).notes,
      `${note}; no unit list read for the Bug Faction game, so not judged there`
    );
    assert.deepStrictEqual(skipped(installs.slice(0, 2)).warnings, []);
    assert.strictEqual(
      skipped(installs.slice(0, 2)).notes,
      `${note} (not installed here: Bug Faction)`
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a zero count sets boolean true only where it counts its entry's unit", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const {
    checkZeroCountBoolean,
  } = require("../scripts/validate/ai-base-install.js");
  const { byFolder } = require("../scripts/lib/factions.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-zero-"));
  try {
    const write = (relative, json) => {
      const file = path.join(tmp, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(json));
    };
    const spec = (name) => `/pa/units/${name}/${name}.json`;
    write("pa/units/base_factory/base_factory.json", {
      unit_types: ["UNITTYPE_Factory", "UNITTYPE_Structure", "UNITTYPE_Basic"],
    });
    write("pa/units/bot_factory/bot_factory.json", {
      base_spec: spec("base_factory"),
    });
    write("pa/units/air_factory/air_factory.json", {
      unit_types: [
        "UNITTYPE_Factory",
        "UNITTYPE_Structure",
        "UNITTYPE_Basic",
        "UNITTYPE_Air",
      ],
    });
    write("pa/units/scout/scout.json", {
      unit_types: ["UNITTYPE_Scout", "UNITTYPE_Mobile", "UNITTYPE_Land"],
    });
    write("pa/units/unit_list.json", {
      units: ["bot_factory", "air_factory", "scout"].map(spec),
    });
    const keys = {
      BotFactory: { spec_id: spec("bot_factory") },
      AnyScout: { unit_types: "Scout & Mobile" },
      AnyBasicFactory: { unit_types: "Factory & Basic" },
      ScoutOrAirScout: { unit_types: "Scout | Scout & Air" },
      LegionUnit: { spec_id: "/pa/units/l_unit/l_unit.json" },
    };
    const errors = (
      toBuild,
      condition,
      file = "fabber_builds/a.json",
      installs = []
    ) => {
      const tier = {
        name: "tier",
        unitMap: new Map(
          Object.entries(keys).map(([key, entry]) => [key, { entry }])
        ),
        builds: [
          {
            file,
            entry: {
              name: "Entry",
              to_build: toBuild,
              build_conditions: [[condition]],
            },
          },
        ],
      };
      const findings = new Findings("test");
      checkZeroCountBoolean([tier], tmp, installs, findings);
      return findings.errors.map((e) => e.message);
    };
    const count = (type, extra = {}) => ({
      test_type: "UnitCountOnPlanet",
      unit_type_string0: type,
      compare0: "<",
      value0: 1,
      ...extra,
    });
    const own = count("Factory & Basic - Air");
    assert.match(errors("BotFactory", own)[0], /counts the unit this entry/);
    assert.deepStrictEqual(errors("BotFactory", { ...own, boolean: true }), []);
    const zero = { ...own, test_type: "UnitCount", compare0: "==", value0: 0 };
    assert.strictEqual(errors("BotFactory", zero).length, 1);
    const standIn = count("Air & Factory");
    assert.deepStrictEqual(errors("BotFactory", standIn), []);
    assert.deepStrictEqual(
      errors("BotFactory", { ...standIn, boolean: false }),
      []
    );
    assert.match(
      errors("BotFactory", { ...standIn, boolean: true })[0],
      /does not count the unit this entry builds/
    );
    // By ruling, the Bug Faction's research token tests count tokens being built. A
    // Bug Faction entry runs only in a game with the mod, so the mod is installed.
    const research = (condition) =>
      errors("BotFactory", condition, "fabber_builds/bugs/research.json", [
        { faction: byFolder("bugs"), roots: [tmp] },
      ]);
    assert.deepStrictEqual(research({ ...standIn, boolean: true }), []);
    assert.match(research(standIn)[0], /counts a research token/);
    assert.match(research(own)[0], /counts the unit this entry/);
    // A key named by unit types builds every unit in the unit list that matches.
    assert.strictEqual(
      errors("AnyScout", count("Scout"), "factory_builds/a.json").length,
      1
    );
    // `|` applies last, in the key and in the count.
    assert.strictEqual(
      errors("ScoutOrAirScout", count("Scout"), "factory_builds/a.json").length,
      1
    );
    assert.strictEqual(
      errors("BotFactory", count("Factory | Scout & Air")).length,
      1
    );
    // `&` and `-` apply left to right: this is (Factory - Air) & Scout.
    const leftToRight = count("Factory - Air & Scout");
    assert.deepStrictEqual(errors("BotFactory", leftToRight), []);
    assert.match(
      errors("BotFactory", { ...leftToRight, boolean: true })[0],
      /does not count the unit this entry builds/
    );
    // Not checked: a count that is not for none, a test that counts allies, a
    // platoon build, a unit not found, and one that covers only some of the units a
    // key matches.
    assert.deepStrictEqual(errors("BotFactory", { ...own, value0: 2 }), []);
    assert.deepStrictEqual(
      errors("BotFactory", { ...own, test_type: "AlliedUnitCountOnPlanet" }),
      []
    );
    assert.deepStrictEqual(
      errors("BotFactory", own, "platoon_builds/a.json"),
      []
    );
    assert.deepStrictEqual(errors("LegionUnit", own), []);
    assert.deepStrictEqual(errors("Unmapped", own), []);
    assert.deepStrictEqual(errors("AnyBasicFactory", count("Air")), []);
    assert.deepStrictEqual(
      errors("AnyBasicFactory", count("Air", { boolean: true })),
      []
    );
    assert.strictEqual(errors("AnyBasicFactory", count("Factory")).length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a wrong type does not hide what the other checks find", () => {
  const errors = contractErrors(
    { test_type: "CanFindPlaceToBuild", string0: 5, debug: true },
    "platoon_builds"
  );
  assert.strictEqual(errors.length, 3);
  assert.match(errors[0], /string0 of type number/);
  assert.match(errors[1], /debug on/);
  assert.match(errors[2], /a platoon build has none/);
});

test("malformed conditions and count rules do not stop the token scan", () => {
  const { conditionsOf } = require("../scripts/lib/ai-data.js");
  const {
    collectUnitTypeTokens,
  } = require("../scripts/validate/ai-base-install.js");
  assert.deepStrictEqual([...conditionsOf({ build_conditions: 5 })], []);
  const tier = (rules) => ({
    name: "tier",
    unitMap: new Map(),
    templates: new Map(),
    builds: [
      {
        file: "fabber_builds/a.json",
        entry: {
          name: "Entry",
          build_conditions: 5,
          placement_rules: { unit_count_rules: rules },
        },
      },
    ],
  });
  assert.strictEqual(collectUnitTypeTokens([tier([null])]).size, 0);
  assert.strictEqual(collectUnitTypeTokens([tier({})]).size, 0);
  assert.deepStrictEqual(
    [...collectUnitTypeTokens([tier([{ unit_type_string: "Tank" }])]).keys()],
    ["Tank"]
  );
});

test("a fabber or factory build entry needs a list of builders", () => {
  // Issue #245.
  const errors = (builders) => {
    const findings = new Findings("test");
    const entry = builders === undefined ? {} : { builders };
    checkBuilders("tier/factory_builds/a.json", "Entry", entry, findings);
    return findings.errors.map((e) => e.message);
  };
  assert.deepStrictEqual(errors(["NukeSilo"]), []);
  assert.deepStrictEqual(errors(["Commander", "AnyBasicFabber"]), []);

  assert.match(errors(undefined)[0], /has no builders/);
  assert.match(errors("NukeSilo")[0], /builders of type string/);
  assert.match(errors(null)[0], /builders of type null/);
  assert.match(errors({ 0: "NukeSilo" })[0], /builders of type object/);
  assert.match(errors([])[0], /empty builders list/);
  for (const bad of [[5], ["NukeSilo", null], [""], [" "], [["NukeSilo"]]]) {
    const found = errors(bad);
    assert.strictEqual(found.length, 1);
    assert.match(found[0], /a builder that is not a unit map key/);
  }
});

test("only fabber and factory builds are checked for builders", () => {
  const errors = (file, entry) => {
    const findings = new Findings("test");
    checkBuild(
      { name: "q_test", templates: new Map() },
      { file, entry, index: 3 },
      findings
    );
    return findings.errors.map((e) => e.message);
  };
  const noBuilders = { name: "Entry", priority: 1 };
  assert.match(
    errors("fabber_builds/a.json", noBuilders).join("\n"),
    /has no builders/
  );
  assert.match(
    errors("factory_builds/mla/a.json", noBuilders).join("\n"),
    /has no builders/
  );
  assert.doesNotMatch(
    errors("platoon_builds/a.json", {
      ...noBuilders,
      task_type: "Scout",
    }).join("\n"),
    /builders/
  );

  // An entry that is not an object is reported, not read.
  for (const entry of [null, "Entry", 7, []]) {
    assert.deepStrictEqual(errors("fabber_builds/a.json", entry), [
      "build_list entry #3 is not an object",
    ]);
  }
});

// A zip as Community Mods keeps it: built here, because CI has no faction mod.
function zipOf(files) {
  const zlib = require("node:zlib");
  const locals = [];
  const directory = [];
  let offset = 0;
  for (const [name, text, deflate] of files) {
    const nameBytes = Buffer.from(name, "latin1");
    const raw = Buffer.from(text);
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    locals.push(local, nameBytes, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(deflate ? 8 : 0, 10);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    directory.push(entry, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const size = directory.reduce((n, part) => n + part.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...directory, end]);
}

test("a faction zip yields its unit specs and nothing else", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { extractUnitSpecs } = require("../scripts/lib/zip.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-zip-test-"));
  try {
    const zip = path.join(tmp, "mod.zip");
    fs.writeFileSync(
      zip,
      zipOf([
        ["modinfo.json", "{}", true],
        ["pa/units/land/a/a.json", '{"stored":true}', false],
        ["pa/units/land/b/b.json", '{"deflated":true}', true],
        ["pa/units/land/b/b.papa", "model", true],
        ["pa/units/../escape.json", "{}", false],
        ["pa/units/land/c\\..\\..\\escape.json", "{}", false],
        ["pa/ai/unit_maps/x.json", "{}", true],
      ])
    );
    const folder = extractUnitSpecs(zip);
    assert.strictEqual(extractUnitSpecs(zip), folder);
    const read = (relative) =>
      fs.readFileSync(path.join(folder, relative), "utf8");
    assert.strictEqual(read("pa/units/land/a/a.json"), '{"stored":true}');
    assert.strictEqual(read("pa/units/land/b/b.json"), '{"deflated":true}');
    const { walk } = require("../scripts/lib/base-install.js");
    assert.strictEqual(walk(folder).length, 2);
    assert.ok(!fs.existsSync(path.join(path.dirname(folder), "escape.json")));

    const { UnreadableZip } = require("../scripts/lib/zip.js");
    // A name that is a file in one entry and a folder in another cannot be written.
    fs.writeFileSync(
      path.join(tmp, "clash.zip"),
      zipOf([
        ["pa/units/a.json", "{}", false],
        ["pa/units/a.json/b.json", "{}", false],
      ])
    );
    assert.throws(
      () => extractUnitSpecs(path.join(tmp, "clash.zip")),
      (error) =>
        error instanceof UnreadableZip &&
        /^pa\/units\/a\.json\/b\.json: /.test(error.message)
    );

    fs.writeFileSync(path.join(tmp, "bad.zip"), "not a zip");
    assert.throws(
      () => extractUnitSpecs(path.join(tmp, "bad.zip")),
      (error) =>
        error instanceof UnreadableZip && /not a zip file/.test(error.message)
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a faction install is a -dev folder, a folder, a zip or its variable", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { findFactionInstall } = require("../scripts/lib/base-install.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-install-"));
  const faction = {
    mods: ["com.test.faction"],
    companions: ["com.test.merge"],
    env: "QUELLER_TEST_FACTION_PATH",
  };
  const units = (folder) =>
    fs.mkdirSync(path.join(folder, "pa", "units"), { recursive: true });
  try {
    const data = path.join(tmp, "data");
    assert.strictEqual(findFactionInstall(faction, [data]), null);

    // A zip that cannot be read, or that holds no unit specs, is no install.
    const warnings = [];
    const warn = (message) => warnings.push(message);
    const other = path.join(tmp, "other");
    fs.mkdirSync(path.join(other, "download"), { recursive: true });
    fs.writeFileSync(
      path.join(other, "download", "com.test.faction.zip"),
      "half a download"
    );
    assert.strictEqual(findFactionInstall(faction, [other], warn), null);
    assert.match(warnings[0], /com\.test\.faction\.zip cannot be read/);
    // Said once, though a companion is searched for each faction that has it.
    assert.strictEqual(findFactionInstall(faction, [other], warn), null);
    assert.strictEqual(warnings.length, 1);
    const nested = path.join(tmp, "nested");
    fs.mkdirSync(path.join(nested, "download"), { recursive: true });
    fs.writeFileSync(
      path.join(nested, "download", "com.test.faction.zip"),
      zipOf([["mod/pa/units/u/u.json", "{}", true]])
    );
    assert.strictEqual(findFactionInstall(faction, [nested], warn), null);
    assert.match(
      warnings[1],
      /com\.test\.faction\.zip holds no pa\/units specs/
    );
    assert.strictEqual(warnings.length, 2);

    fs.mkdirSync(path.join(data, "download"), { recursive: true });
    fs.writeFileSync(
      path.join(data, "download", "com.test.faction.zip"),
      zipOf([["pa/units/u/u.json", "{}", true]])
    );
    const zipped = findFactionInstall(faction, [data]);
    assert.strictEqual(zipped.roots.length, 1);
    assert.ok(fs.existsSync(path.join(zipped.roots[0], "pa/units/u/u.json")));

    units(path.join(data, "server_mods", "com.test.faction"));
    assert.deepStrictEqual(findFactionInstall(faction, [data]).roots, [
      path.join(data, "server_mods", "com.test.faction"),
    ]);
    units(path.join(data, "server_mods", "com.test.faction-dev"));
    units(path.join(data, "server_mods", "com.test.merge"));
    assert.deepStrictEqual(findFactionInstall(faction, [data]), {
      faction,
      roots: [
        path.join(data, "server_mods", "com.test.faction-dev"),
        path.join(data, "server_mods", "com.test.merge"),
      ],
    });

    const named = path.join(tmp, "named");
    units(named);
    process.env.QUELLER_TEST_FACTION_PATH = named;
    assert.strictEqual(findFactionInstall(faction, [data]).roots[0], named);
  } finally {
    delete process.env.QUELLER_TEST_FACTION_PATH;
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a spec_id is looked up in the install of the faction whose map names it", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { checkSpecIds } = require("../scripts/validate/ai-base-install.js");
  const { byFolder } = require("../scripts/lib/factions.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-specs-"));
  try {
    const write = (relative) => {
      const file = path.join(tmp, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, "{}");
    };
    write("media/pa/units/fabber/fabber.json");
    write("media/pa_ex1/units/orbital/orbital.json");
    write("exiles/pa/units/t_fab/t_fab.json");
    const tier = (map) => ({
      name: "tier",
      unitMap: new Map(
        Object.entries(map).map(([key, [file, spec]]) => [
          key,
          { file: `unit_maps/${file}`, entry: { spec_id: spec } },
        ])
      ),
    });
    const run = (map, installs) => {
      const findings = new Findings("test");
      checkSpecIds([tier(map)], path.join(tmp, "media"), installs, findings);
      return {
        errors: findings.errors.map((e) => `${e.location}: ${e.message}`),
        notes: findings.notes,
      };
    };
    const exiles = {
      faction: byFolder("exiles"),
      roots: [path.join(tmp, "exiles")],
    };
    const map = {
      Fabber: ["ai_unit_map.json", "/pa/units/fabber/fabber.json"],
      Orbital: ["ai_unit_map_x1.json", "/pa/units/orbital/orbital.json"],
      ExilesFab: ["exiles.json", "/pa/units/t_fab/t_fab.json"],
      ExilesAmmo: ["exiles.json", "/pa/units/fabber/fabber.json"],
    };
    assert.deepStrictEqual(run(map, [exiles]).errors, []);

    // Without Exiles installed its own specs are skipped, and said so.
    const skipped = run(map, []);
    assert.deepStrictEqual(skipped.errors, []);
    assert.match(skipped.notes.join("\n"), /not installed: 1 Exiles/);

    // With it installed, a spec neither the base game nor the mod has is an error.
    const missing = run(
      { ExilesGone: ["exiles.json", "/pa/units/gone/gone.json"] },
      [exiles]
    );
    assert.match(
      missing.errors[0],
      /does not exist in the base install or Exiles/
    );
    // A spec a base-game map names is the base game's, whichever map is read first.
    const both = run(
      {
        BugGone: ["bugs.json", "/pa/units/gone/gone.json"],
        Gone: ["ai_unit_map_x1.json", "/pa/units/gone/gone.json"],
      },
      []
    );
    assert.strictEqual(both.errors.length, 1);
    assert.match(
      both.errors[0],
      /ai_unit_map_x1\.json \("Gone"\).*does not exist in the base install -/
    );
    // A base-game key is never looked up in a mod.
    assert.match(
      run({ Gone: ["ai_unit_map_x1.json", "/pa/units/t_fab/t_fab.json"] }, [
        exiles,
      ]).errors[0],
      /does not exist in the base install -/
    );
    // A file no faction lists is reported, even where a base-game map names the spec.
    for (const map of [
      { Stray: ["stray.json", "/pa/units/fabber/fabber.json"] },
      {
        Stray: ["stray.json", "/pa/units/fabber/fabber.json"],
        Fabber: ["ai_unit_map.json", "/pa/units/fabber/fabber.json"],
      },
    ]) {
      assert.match(
        run(map, []).errors[0],
        /unit_maps\/stray\.json \("Stray"\): is in a unit_maps file that no faction/
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("a unit map key defined in two map files is reported", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { loadTier } = require("../scripts/lib/ai-data.js");
  const { checkUnitMap } = require("../scripts/validate/ai-schema.js");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-maps-"));
  try {
    const write = (file, map) => {
      const full = path.join(tmp, "q_test", "unit_maps", file);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, JSON.stringify({ unit_map: map }));
    };
    write("bugs.json", { BugFab: { spec_id: "/a.json" } });
    write("exiles.json", { BugFab: { spec_id: "/b.json" } });
    write("stray.json", { Stray: { unit_types: "Tank" } });
    const tier = loadTier("q_test", tmp);
    assert.deepStrictEqual(tier.repeatedKeys, [
      {
        key: "BugFab",
        files: ["unit_maps/bugs.json", "unit_maps/exiles.json"],
      },
    ]);
    const findings = new Findings("test");
    checkUnitMap(tier, findings);
    const messages = findings.errors.map((e) => `${e.location}: ${e.message}`);
    assert.strictEqual(messages.length, 2);
    assert.match(
      messages[0],
      /exiles\.json: unit map "BugFab" is also defined in unit_maps\/bugs\.json/
    );
    assert.match(
      messages[1],
      /stray\.json: is a unit_maps file that no faction/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("only the two maps GW-AI-Overhaul reads are MLA maps, and mla.json is not", () => {
  const { factionOfMap } = require("../scripts/lib/factions.js");
  assert.strictEqual(factionOfMap("unit_maps/ai_unit_map.json").folder, "mla");
  assert.strictEqual(
    factionOfMap("unit_maps/ai_unit_map_x1.json").folder,
    "mla"
  );
  assert.strictEqual(factionOfMap("unit_maps/mla.json"), undefined);
});

test("a build entry name belongs to one faction folder", () => {
  const { checkFactionNames } = require("../scripts/validate/ai-schema.js");
  const errors = (...builds) => {
    const findings = new Findings("test");
    checkFactionNames(
      {
        name: "q_test",
        builds: builds.map(([file, name]) => ({ file, entry: { name } })),
      },
      findings
    );
    return findings.errors.map((e) => `${e.location}: ${e.message}`);
  };
  assert.deepStrictEqual(
    errors(
      ["fabber_builds/mla/bot.json", "Basic Bot Factory"],
      ["fabber_builds/exiles/bot.json", "Exiles - Bot Factory"],
      // Twice in one faction is validate:refs' finding, not this one.
      ["fabber_builds/mla/vehicle.json", "Basic Bot Factory"],
      // A shared folder may reuse a name.
      ["fabber_builds/subpersonalities/bot.json", "Basic Bot Factory"]
    ),
    []
  );
  const found = errors(
    ["fabber_builds/mla/bot.json", "Basic Bot Factory"],
    ["fabber_builds/bugs/bot.json", "Basic Bot Factory"]
  );
  assert.strictEqual(found.length, 1);
  assert.match(
    found[0],
    /q_test\/fabber_builds\/bugs\/bot\.json: "Basic Bot Factory" is also the name of an entry in fabber_builds\/mla\/bot\.json/
  );
});
