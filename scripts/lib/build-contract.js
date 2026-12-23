"use strict";

// What a build entry has to look like for the engine to do what its author meant, where
// that depends on what each build condition reads and on which kind of build list the
// entry sits in. ai-schema.js asks "is this a name the engine has"; this asks "does the
// engine use what is written here".
//
// Every rule comes from the PA dev team's build-condition reference, transcribed in
// condition-reference.js, which is a reading of the engine source and not a test. The
// in-game checks behind individual rules are named where they exist.

const { byName } = require("./ai-data.js");
const { vocabulary } = require("./engine-vocabulary.json");
const {
  LABS_ONLY,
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

// The JSON type each condition key holds. How the engine reads a value of another type
// is not known, so one is an error and not a guess.
const KEY_TYPES = {
  string0: "string",
  string1: "string",
  string2: "string",
  unit_type_string0: "string",
  unit_type_string1: "string",
  compare0: "string",
  compare1: "string",
  value0: "number",
  value1: "number",
  boolean: "boolean",
  debug: "boolean",
};

// The keys that hold a world layer. On the attack tests `string0` is the layer to
// attack, and `string1` on the three neural ones picks the enemy data the network
// reads. On the air-support test `string1` is the friendly layer and `string2` the
// enemy one; its `string0` names a network.
const LAYER_KEYS = {
  CanAttackWithPoolUnits: ["string0"],
  CanAttackWithPoolUnitsLand: ["string0", "string1"],
  CanAttackWithPoolUnitsBomber: ["string0", "string1"],
  CanAttackWithPoolUnitsFighter: ["string0", "string1"],
  CanProvideAirSupportWithPoolUnits: ["string1", "string2"],
};

// A test_type comes from a data file, so it can be the name of something every object
// inherits, such as "constructor".
const own = (table, key) =>
  Object.hasOwn(table, key) ? table[key] : undefined;

const referenceFor = (test) =>
  own(TEST_TYPE_REFERENCE, test) || own(LABS_ONLY, test);

// "AIPlacementSpec: Unit count rule range above max of: " is in the binary; the number
// is the dev team's.
const MAX_UNIT_COUNT_RANGE = 200;

// Issue #268. A platoon moves no faster than its slowest unit, so a unit that cannot move
// must not join one or count towards one. Only these platoons take buildings, on purpose.
const STRUCTURE_TASKS = new Set(["Artillery", "Nuke", "UnitCannon"]);
const POOL_COUNT_TESTS = new Set(["UnitPoolCount", "UnitPoolRatio"]);
const MOVER_RULE =
  "must require Mobile, or Structure for an Artillery, Nuke or UnitCannon platoon";

// Whether an expression takes only units that a platoon of each of `tasks` can use. A
// template that no platoon build forms has no task, and may select Structure.
const selectsMovers = (expression, tasks) =>
  requiresType(expression, "Mobile") ||
  ([...tasks].every((task) => STRUCTURE_TASKS.has(task)) &&
    requiresType(expression, "Structure"));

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
    } else if (
      UNIT_TYPE_KEYS.has(key) &&
      typeof value === "string" &&
      value.trim() === ""
    ) {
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

const typeName = (value) => (value === null ? "null" : typeof value);

// Returns whether every key holds its type. The checks that read a value as a name or
// a number are skipped for a condition that fails this one.
function checkTypes(report, condition) {
  let sound = true;
  for (const [key, type] of Object.entries(KEY_TYPES)) {
    const value = condition[key];
    if (value !== undefined && typeof value !== type) {
      report(`has ${key} of type ${typeName(value)}, expected ${type}`);
      sound = false;
    }
  }
  return sound;
}

function checkLayers(report, condition) {
  for (const key of own(LAYER_KEYS, condition.test_type) || []) {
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

  const sound = checkTypes(report, condition);
  if (condition.debug === true) {
    report(
      "has debug on, which prints the result at every check - remove it before " +
        "shipping"
    );
  }
  const reference = referenceFor(test);
  if (!reference) {
    return;
  }
  checkReads(report, condition, reference);
  for (const key of ignoredParameters(condition)) {
    // A key of the wrong type already has its error.
    if (typeof condition[key] === KEY_TYPES[key]) {
      report(`sets ${key}, which the test does not read`);
    }
  }
  checkKind(report, condition, reference, kind);
  if (!sound) {
    return;
  }
  checkLayers(report, condition);
  const specific = own(SPECIFIC, test);
  if (specific) {
    specific(report, condition);
  }
}

// The parameters a condition sets that its test never reads. They do nothing, and
// usually mark a belief about the test that is not true. The tree had one: the neural
// attack tests carried a `unit_type_string0` that probes in a running game showed to
// change no result (labs build 124743, 2026-12-01).
//
// A key the reference lists under `separators` is not reported: the data sets it so that
// two entries do not share one stored result (issue #205). checkSeparatedConditions
// checks that it does that.
function ignoredParameters(condition) {
  const reference = referenceFor(condition.test_type);
  if (!reference) {
    return [];
  }
  const ignored = PARAMETER_KEYS.filter(
    (key) =>
      condition[key] !== undefined &&
      !reference.reads.includes(key) &&
      !reference.separators.includes(key)
  );
  if (reference.boolean === "ignored" && condition.boolean !== undefined) {
    ignored.push("boolean");
  }
  return ignored;
}

// A unit-type expression split at its outermost level: the operands, and the operators
// between them. A parenthesised operand keeps its brackets.
function topLevel(expression) {
  const operands = [];
  const operators = [];
  let depth = 0;
  let current = "";
  for (const char of String(expression || "")) {
    if (depth === 0 && "&|-".includes(char)) {
      operands.push(current.trim());
      operators.push(char);
      current = "";
      continue;
    }
    if (char === "(") {
      depth++;
    } else if (char === ")") {
      depth--;
    }
    current += char;
  }
  operands.push(current.trim());
  return { operands, operators };
}

const unwrapped = (operand) =>
  operand.startsWith("(") && operand.endsWith(")")
    ? operand.slice(1, -1)
    : null;

// An expression split at its outermost `|`: one list of operands and operators for each
// side. `|` applies after `&` and `-` (docs/ai-engine.md, "Unit-type expressions").
function orChains(expression) {
  const { operands, operators } = topLevel(expression);
  const chains = [{ operands: [operands[0]], operators: [] }];
  operators.forEach((operator, index) => {
    const operand = operands[index + 1];
    if (operator === "|") {
      chains.push({ operands: [operand], operators: [] });
    } else {
      chains.at(-1).operands.push(operand);
      chains.at(-1).operators.push(operator);
    }
  });
  return chains;
}

// Whether every unit an expression matches carries `type`: every side of an `|` has an
// operand that requires it and is the side's first operand or joined by `&`. An operand
// after a `-` is taken away, so it requires nothing.
function requiresType(expression, type) {
  const requires = (operand) => {
    const inner = unwrapped(operand);
    return inner === null ? operand === type : requiresType(inner, type);
  };
  return orChains(expression).every(({ operands, operators }) =>
    operands.some(
      (operand, index) =>
        requires(operand) && (index === 0 || operators[index - 1] === "&")
    )
  );
}

// Whether a unit that carries `types` matches an expression: `|` last, and `&` and `-`
// left to right, the engine's order in every field tested (docs/ai-engine.md,
// "Unit-type expressions").
function matchesExpression(expression, types) {
  const value = (operand) => {
    const inner = unwrapped(operand);
    return inner === null
      ? types.has(operand)
      : matchesExpression(inner, types);
  };
  return orChains(expression).some(({ operands, operators }) =>
    operators.reduce((left, operator, index) => {
      const right = value(operands[index + 1]);
      return left && (operator === "&" ? right : !right);
    }, value(operands[0]))
  );
}

// Whether the next token of an expression has to be a type name or an opening bracket.
const wantsOperand = (previous) =>
  previous === null || "&|-(".includes(previous);

// What is wrong with one token, given the token before it and how many brackets are open.
function tokenMistake(token, previous, depth) {
  if (token === "(" || /^\w/.test(token)) {
    return wantsOperand(previous)
      ? null
      : `has nothing between "${previous}" and "${token}"`;
  }
  if (!"&|-)".includes(token)) {
    return `has a "${token}", which is not part of any expression`;
  }
  if (wantsOperand(previous)) {
    return `has no type before a "${token}"`;
  }
  return token === ")" && depth === 0
    ? 'has a ")" that closes no bracket'
    : null;
}

// The first mistake in how an expression is written, or null (docs/ai-engine.md,
// "Mistakes in an expression"). It reads the tokens itself, because topLevel accepts
// anything. A type name that the engine does not have is ai-base-install.js's to report:
// only the game's files say which names exist. A blank expression is not a mistake to the
// engine, and the checks of the fields that must not be blank report it there.
function expressionMistake(expression) {
  let previous = null;
  let depth = 0;
  for (const token of expression.match(/\w+|[^\s\w]/gu) || []) {
    const mistake = tokenMistake(token, previous, depth);
    if (mistake) {
      return mistake;
    }
    if (token === "(") {
      depth++;
    } else if (token === ")") {
      depth--;
    }
    previous = token;
  }
  if (previous !== null && wantsOperand(previous)) {
    return `has no type after the last "${previous}"`;
  }
  return depth > 0 ? 'has a "(" that is never closed' : null;
}

// Units a platoon cannot use stay with it and never return to the pool. An artillery
// platoon uses one structure. A teleport platoon uses only what can walk through, which
// ai-schema.js checks with every other platoon's squads (issue #268).
function checkTemplateShape(report, tier, entry) {
  const template = tier.templates.get(entry.to_build);
  const squads = template && template.definition.units;
  if (!Array.isArray(squads)) {
    return;
  }
  if (
    entry.task_type === "Artillery" &&
    (squads.length !== 1 || squads[0].max_count !== 1)
  ) {
    report(
      `forms "${entry.to_build}" for an Artillery task, which uses one unit - ` +
        "the template must be one squad with max_count 1"
    );
  }
}

function checkPoolMovers(report, entry) {
  const groups = Array.isArray(entry.build_conditions)
    ? entry.build_conditions
    : [];
  for (const condition of groups.flat()) {
    if (!condition || !POOL_COUNT_TESTS.has(condition.test_type)) {
      continue;
    }
    for (const key of UNIT_TYPE_KEYS) {
      const expression = condition[key];
      if (
        typeof expression === "string" &&
        !selectsMovers(expression, [entry.task_type])
      ) {
        report(
          `counts "${expression}" in ${key} of ${condition.test_type}, which ` +
            MOVER_RULE
        );
      }
    }
  }
}

// The engine does not apply a rule on an empty expression, and says nothing
// (docs/ai-engine.md, section 7).
function checkRuleExpression(report, rule) {
  const expression = rule.unit_type_string;
  if (expression === undefined) {
    report("has a unit_count_rules rule that does not set unit_type_string");
  } else if (typeof expression !== "string") {
    report(
      `has a unit_count_rules unit_type_string of type ${typeName(expression)}, ` +
        "expected string"
    );
  } else if (expression.trim() === "") {
    report(
      "has an empty unit_count_rules unit_type_string, which matches no unit, so " +
        "the rule is not applied"
    );
  }
}

function checkRuleRange(report, rule) {
  if (rule.range !== undefined && typeof rule.range !== "number") {
    report(
      `has a unit_count_rules range of type ${typeName(rule.range)}, ` +
        "expected number"
    );
  } else if (rule.range > MAX_UNIT_COUNT_RANGE) {
    report(
      `has a unit_count_rules range of ${rule.range}, above the engine's ` +
        `maximum of ${MAX_UNIT_COUNT_RANGE}`
    );
  }
}

function checkCountRules(report, entry) {
  const rules = entry.placement_rules && entry.placement_rules.unit_count_rules;
  for (const rule of Array.isArray(rules) ? rules : []) {
    // ai-schema.js reports a rule that is not an object.
    if (rule && typeof rule === "object") {
      checkRuleExpression(report, rule);
      checkRuleRange(report, rule);
    }
  }
}

function checkEntryContract(tier, build, findings) {
  const { file, entry } = build;
  const kind = kindOf(file);
  const name = entry.name || `#${build.index}`;
  const report = (message) =>
    findings.error(`${tier.name}/${file}`, `"${name}" ${message}`);

  if (entry.debug !== undefined && typeof entry.debug !== "boolean") {
    report(`has debug of type ${typeName(entry.debug)}, expected boolean`);
  } else if (entry.debug === true) {
    report("has debug on - remove it before shipping");
  }
  if (entry.base_sort !== undefined && kind !== "fabber_builds") {
    report("sets base_sort, which only a fabber build reads");
  }
  checkCountRules(report, entry);
  if (kind === "platoon_builds") {
    checkTemplateShape(report, tier, entry);
    checkPoolMovers(report, entry);
  }
}

// What the engine compares when it merges identical conditions: every field but
// `debug`, strings without regard to case. An empty string counts as a missing one.
function conditionIdentity(condition) {
  const fields = Object.keys(condition)
    .filter((key) => key !== "debug" && condition[key] !== "")
    .sort(byName)
    .map((key) => {
      const value = condition[key];
      return [key, typeof value === "string" ? value.toLowerCase() : value];
    });
  return JSON.stringify(fields);
}

// Issue #205. A test with a separator key stores one result for each base, and that
// result depends on the builder. So entries with different builders must not carry
// the same condition: a full nuke silo then answers for an anti-nuke launcher beside
// it. This is what the separator is for, and nothing else checks that it is used.
//
// The engine reads a tier as one flat list, so every entry is compared with every other,
// in every folder. An army that shares control with a Commander of another faction can
// own any mix of factions' silos in one base (issue #420).
//
// Not checked: one entry that lists several builders. An entry builds one unit, so its
// builders are silos of one kind, and those share by the ruling on the issue.

// An entry of another shape is skipped: this check compares builder names, and it is
// not the place to report a wrong type. Nothing here turns a value into a string,
// because a JSON object can hold a `toString` key.
const hasComparableShape = (entry) =>
  Boolean(entry) &&
  Array.isArray(entry.builders) &&
  entry.builders.every((builder) => typeof builder === "string") &&
  Array.isArray(entry.build_conditions);

// The conditions of one entry whose test has a separator key: identity -> test name.
function separatedConditions(entry) {
  const found = new Map();
  for (const condition of entry.build_conditions.flat()) {
    const reference =
      condition &&
      typeof condition.test_type === "string" &&
      own(TEST_TYPE_REFERENCE, condition.test_type);
    if (reference && reference.separators.length) {
      found.set(conditionIdentity(condition), condition.test_type);
    }
  }
  return found;
}

function reportShared(tier, group, findings) {
  for (const user of group) {
    const other = group.find((item) => item.builders !== user.builders);
    if (other) {
      const keys = own(TEST_TYPE_REFERENCE, user.test).separators;
      findings.error(
        `${tier.name}/${user.file}`,
        `"${user.name}" has the same ${user.test} condition as "${other.name}", ` +
          `which has other builders (${other.builders}), so the two share one ` +
          `stored result - give each kind of entry its own ${keys.join(" or ")}`
      );
    }
  }
}

function checkSeparatedConditions(tier, findings) {
  const users = new Map();
  for (const build of tier.builds) {
    const { file, entry } = build;
    if (!hasComparableShape(entry)) {
      continue;
    }
    const builderList = [...new Set(entry.builders)].sort(byName);
    const user = {
      file,
      name:
        typeof entry.name === "string" && entry.name
          ? entry.name
          : `#${build.index}`,
      builders: builderList.join(", "),
    };
    for (const [identity, test] of separatedConditions(entry)) {
      if (!users.has(identity)) {
        users.set(identity, []);
      }
      users.get(identity).push({ ...user, test });
    }
  }
  for (const group of users.values()) {
    reportShared(tier, group, findings);
  }
}

module.exports = {
  MAX_UNIT_COUNT_RANGE,
  MOVER_RULE,
  checkConditionContract,
  checkEntryContract,
  checkSeparatedConditions,
  expressionMistake,
  ignoredParameters,
  kindOf,
  matchesExpression,
  requiresType,
  selectsMovers,
};
