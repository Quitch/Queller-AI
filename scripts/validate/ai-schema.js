"use strict";

// Shape and vocabulary check for every file under pa/ai_queller/**.
//
// The engine parses these files leniently: an unknown key is ignored, a misspelled
// enum value falls through to a default or logs to the server log and nowhere else,
// and a duplicate JSON key is silently resolved in favour of the last one. All three
// look exactly like working data from the outside. This check is what makes them
// visible without launching the game.
//
// Every whitelist it enforces comes from scripts/lib/engine-vocabulary.json, which is
// extracted from the engine itself - see scripts/refresh-engine-vocabulary.js. The checks
// on what each build condition reads are in scripts/lib/build-contract.js, and come from
// the PA dev team's build-condition reference.
//
// It is stricter than the engine in five places, on purpose. One spelling per name keeps
// greps, GW-AI-Overhaul's by-name operations and diffs between tiers reliable:
//
//  - a name must be written in the engine's own casing, where the engine matches
//    `test_type`, layers, influence types and the rest without regard to case;
//  - a world layer must carry its `WL_` prefix, where the engine also takes the bare name;
//  - a placement `threat` must name an `influence_type`, where the engine reads a missing
//    one as the sum of every type;
//  - a parameter a test reads must be written out, where the engine would default a
//    missing number to 0;
//  - a parameter a test does not read must not be set, where the engine ignores it. The
//    exception is a key the reference lists as a separator: `string0` on the two factory
//    slot tests, which keeps two entries from sharing one stored result (issue #205).
//    Entries with different builders must not carry the same condition of those tests,
//    unless they are in two faction folders whose armies cannot both own the builders
//    (scripts/lib/factions.js).

const {
  findDuplicateKeys,
  loadTiers,
  runAsScript,
} = require("../lib/ai-data.js");
const {
  MOVER_RULE,
  checkConditionContract,
  checkEntryContract,
  checkSeparatedConditions,
  kindOf,
  selectsMovers,
} = require("../lib/build-contract.js");
const { vocabulary } = require("../lib/engine-vocabulary.json");
const { factionOf, factionOfMap } = require("../lib/factions.js");
const {
  THREAT_RATIO_TESTS,
  THREAT_TESTS,
} = require("../lib/vocabulary-reference.js");

const REQUIRED_BUILD_KEYS = [
  "name",
  "instance_count",
  "priority",
  "build_conditions",
];
const NUMERIC_BUILD_KEYS = [
  "instance_count",
  "priority",
  "min_num_assisters",
  "max_num_assisters",
];
// Entries kept at priority 0 on purpose, by name, with the reason. Remove an entry when
// its reason no longer holds.
const NUKE_HANG =
  "PA bug 1854: the missile has 0 damage, and an AI that loads it hangs the sim";

const SWITCHED_OFF = new Map([
  ["Exiles - NI-2 Chokehold", NUKE_HANG],
  ["Exiles - NI-2 Chokehold - No Antis", NUKE_HANG],
  ["Bugs - Scourge Toxin Impactor", NUKE_HANG],
  ["Bugs - Scourge Toxin Impactor - No Antis", NUKE_HANG],
  [
    "Bugs - Scourge Toxin Launcher",
    "PA bug 1854: the launcher loads its 0-damage missile by itself (initial_build_spec, Continuous stance)",
  ],
  [
    "Bugs - Scourge Toxin Launcher - Alone",
    "PA bug 1854: the launcher loads its 0-damage missile by itself (initial_build_spec, Continuous stance)",
  ],
  [
    "Bugs - Scourge Toxin Launcher - Rush",
    "PA bug 1854: the launcher loads its 0-damage missile by itself (initial_build_spec, Continuous stance)",
  ],
]);

const known = (category) => new Set(vocabulary[category].values);

const KNOWN = {
  buildKey: known("build_spec_key"),
  conditionKey: known("condition_key"),
  placementKey: known("placement_key"),
  templateUnitKey: known("template_unit_key"),
  testType: known("test_type"),
  taskType: known("task_type"),
  squad: known("squad"),
  baseSort: known("base_sort"),
  placementType: known("placement_type"),
  influenceType: known("influence_type"),
  worldLayer: known("world_layer"),
  alliance: known("alliance"),
  compare: known("compare"),
};

// A key in two unit_maps files resolves to whichever file loads last, so one of the two
// definitions is silently lost. Every file belongs to a faction, which is how a spec_id
// is looked up (scripts/validate/ai-base-install.js).
function checkUnitMap(tier, findings) {
  for (const { key, files } of tier.repeatedKeys) {
    findings.error(
      `${tier.name}/${files[1]}`,
      `unit map "${key}" is also defined in ${files[0]} - only one of the two is used`
    );
  }
  const unlisted = new Set();
  for (const [key, { file, entry }] of tier.unitMap) {
    const at = `${tier.name}/${file}`;
    if (!factionOfMap(file) && !unlisted.has(file)) {
      unlisted.add(file);
      findings.error(
        at,
        "is a unit_maps file that no faction in scripts/lib/factions.js lists"
      );
    }
    const has = ["unit_types", "spec_id"].filter((k) => entry[k] !== undefined);
    // Exactly one: an entry with neither resolves to nothing, and an entry with both
    // leaves which one wins up to the engine rather than to the author.
    if (has.length !== 1) {
      findings.error(
        at,
        `unit map "${key}" has ${has.length} of unit_types/spec_id, expected exactly one`
      );
    }
    const extra = Object.keys(entry).filter(
      (k) => k !== "unit_types" && k !== "spec_id"
    );
    if (extra.length) {
      findings.error(at, `unit map "${key}" has unknown key(s): ${extra}`);
    }
  }
}

// The task_type of each platoon build that forms each template.
function formingTasks(tier) {
  const tasks = new Map();
  for (const { file, entry } of tier.builds) {
    if (
      kindOf(file) === "platoon_builds" &&
      entry &&
      typeof entry.to_build === "string"
    ) {
      const forming = tasks.get(entry.to_build) || new Set();
      forming.add(entry.task_type);
      tasks.set(entry.to_build, forming);
    }
  }
  return tasks;
}

function checkTemplateSquad(at, name, squad, findings, tasks) {
  for (const key of Object.keys(squad)) {
    if (!KNOWN.templateUnitKey.has(key)) {
      findings.error(at, `template "${name}" squad has unknown key "${key}"`);
    }
  }
  if (squad.squad !== undefined && !KNOWN.squad.has(squad.squad)) {
    findings.error(at, `template "${name}" has unknown squad "${squad.squad}"`);
  }
  if (!squad.unit_types) {
    findings.error(at, `template "${name}" has a squad without unit_types`);
  } else if (
    typeof squad.unit_types === "string" &&
    !selectsMovers(squad.unit_types, tasks)
  ) {
    findings.error(
      at,
      `template "${name}" squad "${squad.unit_types}" ${MOVER_RULE} (issue #268)`
    );
  }
  // max_count -1 is the engine's "no limit" sentinel, so it is deliberately not
  // compared against min_count.
  const { min_count: min, max_count: max } = squad;
  if (
    typeof min === "number" &&
    typeof max === "number" &&
    max !== -1 &&
    min > max
  ) {
    findings.error(
      at,
      `template "${name}" squad has min_count ${min} above max_count ${max}`
    );
  }
}

function checkTemplates(tier, findings) {
  const tasks = formingTasks(tier);
  for (const [name, { file, definition }] of tier.templates) {
    const at = `${tier.name}/${file}`;
    const extra = Object.keys(definition).filter((k) => k !== "units");
    if (extra.length) {
      findings.error(at, `template "${name}" has unknown key(s): ${extra}`);
    }
    // The engine reads `units` as an array. An object parses as JSON and then supplies
    // no squads at all - the platoon forms empty and nothing is reported.
    if (!Array.isArray(definition.units)) {
      findings.error(
        at,
        `template "${name}".units is ${typeof definition.units}, expected an array`
      );
      continue;
    }
    if (!definition.units.length) {
      findings.error(at, `template "${name}" has no squads`);
    }
    for (const squad of definition.units) {
      checkTemplateSquad(at, name, squad, findings, tasks.get(name) || []);
    }
  }
}

function checkUnitCountRules(at, name, countRules, report, findings) {
  if (countRules !== undefined && !Array.isArray(countRules)) {
    findings.error(at, `"${name}" unit_count_rules is not an array`);
  }
  for (const rule of Array.isArray(countRules) ? countRules : []) {
    if (!rule || typeof rule !== "object") {
      findings.error(
        at,
        `"${name}" has a unit_count_rules member that is not an object`
      );
      continue;
    }
    report(rule);
    if (!KNOWN.alliance.has(rule.alliance)) {
      findings.error(
        at,
        `"${name}" unit_count_rules has unknown alliance "${rule.alliance}"`
      );
    }
    if (!KNOWN.compare.has(rule.compare_type)) {
      findings.error(
        at,
        `"${name}" unit_count_rules has unknown compare_type "${rule.compare_type}"`
      );
    }
  }
}

function checkPlacement(at, name, rules, findings) {
  const report = (object) => {
    for (const key of Object.keys(object)) {
      if (!KNOWN.placementKey.has(key)) {
        findings.error(
          at,
          `"${name}" placement_rules has unknown key "${key}"`
        );
      }
    }
  };
  report(rules);
  if (
    rules.placement_type !== undefined &&
    !KNOWN.placementType.has(rules.placement_type)
  ) {
    findings.error(
      at,
      `"${name}" has unknown placement_type "${rules.placement_type}"`
    );
  }
  if (rules.threat) {
    report(rules.threat);
    if (!KNOWN.influenceType.has(rules.threat.influence_type)) {
      findings.error(
        at,
        `"${name}" threat has unknown influence_type "${rules.threat.influence_type}"`
      );
    }
    if (!KNOWN.compare.has(rules.threat.compare_type)) {
      findings.error(
        at,
        `"${name}" threat has unknown compare_type "${rules.threat.compare_type}"`
      );
    }
  }
  checkUnitCountRules(at, name, rules.unit_count_rules, report, findings);
}

// The threat conditions name an influence type in `string0`, and the ratio forms a
// second one in `string1`. The engine logs an unknown one and the condition then never
// passes, which reads as a threshold that is merely unmet.
function checkThreatInfluence(at, name, condition, findings) {
  const keys = [];
  if (THREAT_TESTS.has(condition.test_type)) {
    keys.push("string0");
  }
  if (THREAT_RATIO_TESTS.has(condition.test_type)) {
    keys.push("string1");
  }
  for (const key of keys) {
    const value = condition[key];
    if (value === undefined) {
      findings.error(
        at,
        `"${name}" has no influence type in ${key} (test_type ${condition.test_type})`
      );
    } else if (!KNOWN.influenceType.has(value)) {
      findings.error(
        at,
        `"${name}" has unknown influence type "${value}" in ${key} (test_type ${condition.test_type})`
      );
    }
  }
}

// `kind` is the build list the entry sits in - see kindOf.
function checkCondition(at, name, condition, findings, kind) {
  if (!condition || typeof condition !== "object") {
    findings.error(at, `"${name}" has a condition that is not an object`);
    return;
  }
  for (const key of Object.keys(condition)) {
    if (!KNOWN.conditionKey.has(key)) {
      findings.error(at, `"${name}" condition has unknown key "${key}"`);
    }
  }
  if (!condition.test_type) {
    findings.error(at, `"${name}" has a condition with no test_type`);
  } else if (!KNOWN.testType.has(condition.test_type)) {
    findings.error(
      at,
      `"${name}" has unknown test_type "${condition.test_type}"`
    );
  }
  for (const key of ["compare0", "compare1"]) {
    if (condition[key] !== undefined && !KNOWN.compare.has(condition[key])) {
      findings.error(
        at,
        `"${name}" has unknown ${key} "${condition[key]}" (test_type ${condition.test_type})`
      );
    }
  }
  // World layers are the one string parameter with a recognisable shape, so they can
  // be checked without knowing each test_type's parameter contract.
  for (const key of ["string0", "string1", "string2"]) {
    const value = condition[key];
    if (
      typeof value === "string" &&
      value.startsWith("WL_") &&
      !KNOWN.worldLayer.has(value)
    ) {
      findings.error(at, `"${name}" has unknown world layer "${value}"`);
    }
  }
  checkThreatInfluence(at, name, condition, findings);
  checkConditionContract(at, name, condition, kind, findings);
}

function checkBuildScalars(at, name, entry, findings) {
  for (const key of NUMERIC_BUILD_KEYS) {
    if (entry[key] !== undefined && typeof entry[key] !== "number") {
      findings.error(
        at,
        `"${name}" has ${key} of type ${typeof entry[key]}, expected number`
      );
    }
  }
  if (
    typeof entry.min_num_assisters === "number" &&
    typeof entry.max_num_assisters === "number" &&
    entry.min_num_assisters > entry.max_num_assisters
  ) {
    findings.error(
      at,
      `"${name}" has min_num_assisters ${entry.min_num_assisters} above ` +
        `max_num_assisters ${entry.max_num_assisters}`
    );
  }
  // Not a number - it is the name of the budget this entry shares with its siblings.
  if (
    entry.shared_instance_count !== undefined &&
    typeof entry.shared_instance_count !== "string"
  ) {
    findings.error(
      at,
      `"${name}" has shared_instance_count of type ` +
        `${typeof entry.shared_instance_count}, expected a group name string`
    );
  }
  // priority 0 is "off". GW-AI-Overhaul's gwaio_upgrade_singlelaserdefensetower.js
  // relies on exactly that, replacing a Queller entry's priority with 0 under the
  // comment "Turn off for Queller" - but it does so at runtime, from outside the data.
  // A 0 sitting in a shipped file has no such intent behind it: the entry is either a
  // build that was meant to be live and silently is not, or a leftover that reads as
  // live to every future editor. Both want the same treatment - fix the number or
  // delete the entry.
  //
  // This is not hypothetical. `Walker Foundry - Fabbers` carried priority 0 in q_gold
  // and q_platinum until f5a55850 ("Gold/Plat should build Walker Foundries with
  // fabs") set it to 376; the base install's frozen snapshot still ships the 0, so a
  // stock install without this mod is still running that dead build today. It is the
  // same class as the breaks in CLAUDE.md's "Data integrity" table.
  //
  // The base game does ship one itself - `Wall` in pa/ai/fabber_builds/
  // fabber_defense_builds.json - which is why the stock AI never builds walls. That is
  // a precedent for the engine accepting it, not for it being intended. SWITCHED_OFF
  // names the entries that carry that intent.
  const switchedOff = SWITCHED_OFF.has(name);
  if (entry.priority === 0 && !switchedOff) {
    findings.error(
      at,
      `"${name}" has priority 0, so it will never be built - either it wants a real ` +
        `priority or the entry is dead and should be deleted`
    );
  }
  if (
    switchedOff &&
    typeof entry.priority === "number" &&
    entry.priority !== 0
  ) {
    findings.error(
      at,
      `"${name}" is in SWITCHED_OFF (${SWITCHED_OFF.get(name)}) but has priority ` +
        `${entry.priority}`
    );
  }
}

function checkBuildKeys(at, name, entry, findings) {
  for (const key of Object.keys(entry)) {
    if (!KNOWN.buildKey.has(key)) {
      findings.error(at, `"${name}" has unknown key "${key}"`);
    }
  }
  for (const key of REQUIRED_BUILD_KEYS) {
    if (entry[key] === undefined) {
      findings.error(at, `"${name}" is missing required key "${key}"`);
    }
  }
  checkBuildScalars(at, name, entry, findings);
  if (entry.task_type !== undefined && !KNOWN.taskType.has(entry.task_type)) {
    findings.error(at, `"${name}" has unknown task_type "${entry.task_type}"`);
  }
  if (entry.base_sort !== undefined && !KNOWN.baseSort.has(entry.base_sort)) {
    findings.error(at, `"${name}" has unknown base_sort "${entry.base_sort}"`);
  }
  checkTargetLayers(at, name, entry.target_layers, findings);
}

function checkTargetLayers(at, name, layers, findings) {
  if (layers === undefined) {
    return;
  }
  if (!Array.isArray(layers) || layers.length === 0) {
    findings.error(
      at,
      `"${name}" has target_layers that is not a non-empty list of world layers`
    );
    return;
  }
  for (const layer of layers) {
    if (!KNOWN.worldLayer.has(layer)) {
      findings.error(at, `"${name}" has unknown target layer "${layer}"`);
    }
  }
}

function checkBuildConditions(at, name, conditions, findings, kind) {
  if (conditions === undefined) {
    return;
  }
  if (!Array.isArray(conditions)) {
    findings.error(at, `"${name}".build_conditions is not an array`);
    return;
  }
  for (const group of conditions) {
    if (!Array.isArray(group)) {
      findings.error(
        at,
        `"${name}" has a build_conditions group that is not an array`
      );
      continue;
    }
    for (const condition of group) {
      checkCondition(at, name, condition, findings, kind);
    }
  }
}

// Issue #245. A fabber or factory build entry names the unit map keys that can build it.
// validate:refs resolves the names it finds. It takes a bare string as a list of one,
// and it has nothing to resolve in a missing key, an empty list, or a member that is
// not a string, so all four passed. A platoon build has no builder and is not checked
// here.
function checkBuilders(at, name, entry, findings) {
  const { builders } = entry;
  if (builders === undefined) {
    findings.error(at, `"${name}" has no builders, so nothing can build it`);
    return;
  }
  if (!Array.isArray(builders)) {
    const type = builders === null ? "null" : typeof builders;
    findings.error(
      at,
      `"${name}" has builders of type ${type}, expected a list of unit map keys`
    );
    return;
  }
  if (!builders.length) {
    findings.error(
      at,
      `"${name}" has an empty builders list, so nothing can build it`
    );
    return;
  }
  if (
    builders.some((builder) => typeof builder !== "string" || !builder.trim())
  ) {
    findings.error(
      at,
      `"${name}" has a builder that is not a unit map key - each one is a ` +
        "string that is not empty"
    );
  }
}

const BUILDER_KINDS = ["fabber_builds", "factory_builds"];

// GW-AI-Overhaul addresses a build entry by name, and its descriptors for one faction
// must not reach another's, so a name belongs to one faction folder in a tier.
function checkFactionNames(tier, findings) {
  const owners = new Map(); // name -> { faction, file }
  for (const { file, entry } of tier.builds) {
    const faction = factionOf(file);
    if (!faction || !entry || typeof entry.name !== "string") {
      continue;
    }
    const owner = owners.get(entry.name);
    if (!owner) {
      owners.set(entry.name, { faction, file });
    } else if (owner.faction !== faction) {
      findings.error(
        `${tier.name}/${file}`,
        `"${entry.name}" is also the name of an entry in ${owner.file} - each ` +
          "faction's entries need names of their own"
      );
    }
  }
}

// A name left here after its entry is renamed or deleted exempts nothing, and would
// exempt any later entry that takes the name.
function checkSwitchedOffUsed(names, findings, switchedOff = SWITCHED_OFF) {
  for (const name of switchedOff.keys()) {
    if (!names.has(name)) {
      findings.error(
        "SWITCHED_OFF",
        `"${name}" names no build entry - remove it, or rename it with its entry`
      );
    }
  }
}

function checkBuild(tier, build, findings) {
  const { file, entry } = build;
  const at = `${tier.name}/${file}`;
  if (entry === null || typeof entry !== "object" || Array.isArray(entry)) {
    findings.error(at, `build_list entry #${build.index} is not an object`);
    return;
  }
  const name = entry.name || `#${build.index}`;

  checkBuildKeys(at, name, entry, findings);
  if (BUILDER_KINDS.includes(kindOf(file))) {
    checkBuilders(at, name, entry, findings);
  }
  // A platoon build with no task_type builds a platoon and gives it nothing to do.
  if (file.startsWith("platoon_builds/") && !entry.task_type) {
    findings.error(at, `"${name}" is a platoon build with no task_type`);
  }
  if (
    entry.target_layers !== undefined &&
    !file.startsWith("platoon_builds/")
  ) {
    findings.error(at, `"${name}" has target_layers outside a platoon build`);
  }
  if (entry.placement_rules) {
    checkPlacement(at, name, entry.placement_rules, findings);
  }
  checkBuildConditions(
    at,
    name,
    entry.build_conditions,
    findings,
    kindOf(file)
  );
  checkEntryContract(tier, build, findings);
}

function run(findings) {
  const tiers = loadTiers();
  let files = 0;
  let builds = 0;
  const names = new Set();

  for (const tier of tiers) {
    for (const { file, message } of tier.parseErrors) {
      findings.error(`${tier.name}/${file}`, `does not parse: ${message}`);
    }
    for (const file of tier.files) {
      files++;
      for (const duplicate of findDuplicateKeys(file.text)) {
        findings.error(
          `${tier.name}/${file.file}:${duplicate.line}`,
          `duplicate key "${duplicate.key}" (first seen on line ` +
            `${duplicate.firstLine}) - the earlier value is silently discarded`
        );
      }
    }
    // Read per ai_path with no fallback: a tier without one runs with no unit cap.
    if (!tier.config) {
      findings.error(tier.name, "has no ai_config.json");
    }
    checkUnitMap(tier, findings);
    checkTemplates(tier, findings);
    for (const build of tier.builds) {
      builds++;
      names.add(build.entry && build.entry.name);
      checkBuild(tier, build, findings);
    }
    checkSeparatedConditions(tier, findings);
    checkFactionNames(tier, findings);
  }
  checkSwitchedOffUsed(names, findings);
  return `${tiers.length} tiers, ${files} files, ${builds} build entries`;
}

// Every check below `run` is exported for test/ai_data.test.js only, which exercises
// it against synthetic entries. The tree is clean, so "run() reports nothing" cannot
// tell a working check from one that never fires. They are not an API: each expects
// the arguments that `run` gives it.
module.exports = {
  run,
  checkBuild,
  checkBuilders,
  checkBuildScalars,
  checkCondition,
  checkFactionNames,
  checkPlacement,
  checkSwitchedOffUsed,
  checkTargetLayers,
  checkTemplates,
  checkUnitMap,
};

if (require.main === module) {
  runAsScript("ai-schema", run);
}
