"use strict";

// What a build entry has to look like for the engine to do what its author meant, where
// that depends on what each build condition reads and on which kind of build list the
// entry sits in. ai-schema.js asks "is this a name the engine has"; this asks "does the
// engine use what is written here".
//
// Every rule comes from the PA dev team's build-condition reference, transcribed in
// condition-reference.js, which is a reading of the engine source and not a test. The
// in-game checks behind individual rules are named where they exist.

const { conditionsOf } = require("./ai-data.js");
const { vocabulary } = require("./engine-vocabulary.json");
const {
  NOT_IN_REFERENCE,
  ON_TASK_TYPE_ONLY,
  TEST_TYPE_REFERENCE,
} = require("./condition-reference.js");
const {
  THREAT_RATIO_TESTS,
  THREAT_TESTS,
} = require("./vocabulary-reference.js");

const WORLD_LAYERS = new Set(vocabulary.world_layer.values);
const ALLIANCES = new Set(vocabulary.alliance.values);
const TASK_NAMES = new Set([
  ...vocabulary.task_type.values,
  ...ON_TASK_TYPE_ONLY,
]);

const PARAMETER_KEYS = [
  "string0",
  "string1",
  "string2",
  "unit_type_string0",
  "unit_type_string1",
  "compare0",
  "compare1",
  "value0",
  "value1",
];
const UNIT_TYPE_KEYS = new Set(["unit_type_string0", "unit_type_string1"]);

// The keys that hold a world layer. `string0` is the layer to attack on all four tests;
// `string1` on the three neural ones picks the enemy data the network reads.
const LAYER_KEYS = {
  CanAttackWithPoolUnits: ["string0"],
  CanAttackWithPoolUnitsLand: ["string0", "string1"],
  CanAttackWithPoolUnitsBomber: ["string0", "string1"],
  CanAttackWithPoolUnitsFighter: ["string0", "string1"],
};

// "AIPlacementSpec: Unit count rule range above max of: " is in the binary; the number
// is the dev team's.
const MAX_UNIT_COUNT_RANGE = 200;

const TELEPORT_TASKS = new Set(["TeleportLandToPlanet"]);

// fabber_builds, factory_builds or platoon_builds.
const kindOf = (file) => file.split("/")[0];

// ai-schema.js already reports a threat test with no influence type.
function isInfluenceKey(test, key) {
  return (
    (key === "string0" && THREAT_TESTS.has(test)) ||
    (key === "string1" && THREAT_RATIO_TESTS.has(test))
  );
}

function checkReads(report, condition, reference) {
  const test = condition.test_type;
  for (const key of reference.reads) {
    const value = condition[key];
    if (value === undefined) {
      if (!isInfluenceKey(test, key)) {
        report(`does not set ${key}, which the test reads`);
      }
    } else if (UNIT_TYPE_KEYS.has(key) && String(value).trim() === "") {
      report(`has an empty ${key}, which matches no unit`);
    }
  }
  if (reference.boolean === "expected" && condition.boolean === undefined) {
    report(
      "does not set boolean - an omitted boolean is false, so the condition " +
        "passes when the fact is false"
    );
  }
}

function checkLayers(report, condition) {
  for (const key of LAYER_KEYS[condition.test_type] || []) {
    const value = condition[key];
    // An unknown name that starts with WL_ is ai-schema.js's to report.
    const prefixed = typeof value === "string" && value.startsWith("WL_");
    if (value !== undefined && !prefixed && !WORLD_LAYERS.has(value)) {
      report(`has "${value}" in ${key}, which is not a world layer`);
    }
  }
}

const SPECIFIC = {
  UnitCountAroundBase(report, condition) {
    const side = condition.string0;
    if (side !== undefined && !ALLIANCES.has(side)) {
      report(`has "${side}" in string0, which is neither Ally nor Enemy`);
    }
  },
  UnitCountPerPlanetRadius(report, condition) {
    const divisor = condition.value0;
    if (typeof divisor === "number" && divisor <= 0) {
      report(
        `has value0 ${divisor} - the planet radius is divided by it, so it must ` +
          "be above 0"
      );
    }
  },
  OnTaskType(report, condition) {
    const task = condition.string0;
    if (task !== undefined && !TASK_NAMES.has(task)) {
      report(`has "${task}" in string0, which is not a task name`);
    }
  },
};

function checkKind(report, condition, reference, kind) {
  if (reference.usesBuilder && kind === "platoon_builds") {
    report(
      "reads the builder, and a platoon build has none - the PA dev team " +
        "reports it can take the server down"
    );
  }
  if (
    condition.test_type === "CanFindPlaceToBuild" &&
    kind === "factory_builds"
  ) {
    report("always fails in a factory build");
  }
}

// `kind` is the build list the entry sits in. Without it the checks that depend on it
// are skipped.
function checkConditionContract(at, name, condition, kind, findings) {
  const test = condition.test_type;
  const report = (message) =>
    findings.error(at, `"${name}" ${message} (test_type ${test})`);

  if (condition.debug === true) {
    report(
      "has debug on, which prints the result at every check - remove it before " +
        "shipping"
    );
  }
  if (NOT_IN_REFERENCE.includes(test)) {
    report(
      "uses a test that only Steam's labs build has, so it is switched off for " +
        "every player on the default branch"
    );
    return;
  }
  const reference = TEST_TYPE_REFERENCE[test];
  if (!reference) {
    return;
  }
  checkReads(report, condition, reference);
  checkLayers(report, condition);
  if (SPECIFIC[test]) {
    SPECIFIC[test](report, condition);
  }
  checkKind(report, condition, reference, kind);
}

// The parameters a condition sets that its test never reads. They do nothing, and
// usually mark a belief about the test that is not true.
function ignoredParameters(condition) {
  const reference = TEST_TYPE_REFERENCE[condition.test_type];
  if (!reference) {
    return [];
  }
  const ignored = PARAMETER_KEYS.filter(
    (key) => condition[key] !== undefined && !reference.reads.includes(key)
  );
  if (reference.boolean === "ignored" && condition.boolean !== undefined) {
    ignored.push("boolean");
  }
  return ignored;
}

// A unit map key that can resolve to a Commander. An unresolved key counts as one:
// ai-refs.js reports it, and this check should not pile on.
function canBeCommander(tier, key) {
  const found = tier.unitMap.get(key);
  if (!found) {
    return true;
  }
  const { unit_types: types, spec_id: spec } = found.entry;
  return /\bCommander\b/.test(types || "") || /\/commanders\//.test(spec || "");
}

// A fabber build tries only bases that are not threatened, with one exception: a
// Commander on a planet it shares with an enemy tries its main base whatever its state.
function checkThreatenedFabberBuild(report, tier, entry) {
  const conditions = Array.isArray(entry.build_conditions)
    ? [...conditionsOf(entry)]
    : [];
  const waits = conditions.some(
    (c) => c.test_type === "BaseThreatened" && c.boolean === true
  );
  const builders = Array.isArray(entry.builders) ? entry.builders : [];
  if (waits && !builders.some((key) => canBeCommander(tier, key))) {
    report(
      "waits for BaseThreatened to be true, which a fabber build sees only when " +
        "the builder is a Commander"
    );
  }
}

// Requires Mobile: names it, and not as something taken away.
const requiresMobile = (expression) =>
  /\bMobile\b/.test(expression || "") && !/-\s*Mobile\b/.test(expression || "");

// Units a platoon cannot use stay with it and never return to the pool. An artillery
// platoon uses one structure; a teleport platoon uses only what can walk through.
function checkTemplateShape(report, tier, entry) {
  const template = tier.templates.get(entry.to_build);
  const squads = template && template.definition.units;
  if (!Array.isArray(squads)) {
    return;
  }
  if (entry.task_type === "Artillery") {
    if (squads.length !== 1 || squads[0].max_count !== 1) {
      report(
        `forms "${entry.to_build}" for an Artillery task, which uses one unit - ` +
          "the template must be one squad with max_count 1"
      );
    }
  } else if (TELEPORT_TASKS.has(entry.task_type)) {
    if (!squads.every((squad) => requiresMobile(squad.unit_types))) {
      report(
        `forms "${entry.to_build}" for a teleport task - every squad must ` +
          "require Mobile"
      );
    }
  }
}

function checkPlacementRange(report, entry) {
  const rules = entry.placement_rules && entry.placement_rules.unit_count_rules;
  for (const rule of Array.isArray(rules) ? rules : []) {
    if (typeof rule.range === "number" && rule.range > MAX_UNIT_COUNT_RANGE) {
      report(
        `has a unit_count_rules range of ${rule.range}, above the engine's ` +
          `maximum of ${MAX_UNIT_COUNT_RANGE}`
      );
    }
  }
}

function checkEntryContract(tier, build, findings) {
  const { file, entry } = build;
  const kind = kindOf(file);
  const name = entry.name || `#${build.index}`;
  const report = (message) =>
    findings.error(`${tier.name}/${file}`, `"${name}" ${message}`);

  if (entry.debug === true) {
    report("has debug on - remove it before shipping");
  }
  if (entry.base_sort !== undefined && kind !== "fabber_builds") {
    report("sets base_sort, which only a fabber build reads");
  }
  checkPlacementRange(report, entry);
  if (kind === "fabber_builds") {
    checkThreatenedFabberBuild(report, tier, entry);
  }
  if (kind === "platoon_builds") {
    checkTemplateShape(report, tier, entry);
  }
}

module.exports = {
  MAX_UNIT_COUNT_RANGE,
  checkConditionContract,
  checkEntryContract,
  ignoredParameters,
  kindOf,
};
