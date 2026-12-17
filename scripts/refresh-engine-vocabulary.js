"use strict";

// Regenerates scripts/lib/engine-vocabulary.json - the whitelists scripts/validate/*
// check the AI data's enum-valued fields against.
//
// Run this after a PA patch:
//     node scripts/refresh-engine-vocabulary.js ["<path to>\Planetary Annihilation Titans\media"]
//
// Why a snapshot rather than reading the game live: the validators have to run on a
// machine with no PA install (CI, a contributor who only has the repo). The snapshot is
// committed, the validators read it, and this script is the documented way to refresh it.
//
// Where the values come from, in order of authority:
//
//  1. `bin_x64/server.exe`. The engine's enum tables are laid out as runs of adjacent
//     NUL-terminated strings, each run bounded by a landmark this script anchors on -
//     the build-condition run, for instance, ends at "IsMainBase" and is immediately
//     followed by "BuildCondition: Unknown condition type: %s". Extracting the run gives
//     the enumeration the engine actually switches on.
//
//  2. The base game's own AI data (`pa/ai`, `pa_ex1/ai`). Needed because step 1
//     under-reports: the linker de-duplicates identical strings, so an enum member that
//     is spelled the same as a member of some *other* enum does not get its own copy in
//     the run. `task_type: "Nuke"` and `"Artillery"` and squad `"Artillery"` are all
//     missing from their runs for exactly this reason - they are shared with the
//     influence-type table - yet the stock AI uses all three, which settles it. Anything
//     the shipped base game does is by definition valid, so its values are unioned in
//     and recorded under `fromBaseDataOnly` so the gap stays visible.
//
//  3. DOCUMENTED below - a hand-maintained list for values that neither source yields.
//     Kept deliberately tiny; every entry carries its justification.
//
// The output records which values came from where, and the PA build they were read
// from, so a reviewer can audit the whitelist without re-running the extraction.
//
// Each run also prints, by category, each value from the binary that it adds to the
// snapshot on disk or removes from it. A name the linker puts inside a run passes every
// check, so that list is the only place it shows. The next run compares with this run's
// output, so read the list from the first refresh after a patch.

const fs = require("node:fs");
const path = require("node:path");
const { findBaseInstall, readBuild, walk } = require("./lib/base-install.js");
const prettier = require("prettier");
const {
  renderMarkdown,
  THREAT_RATIO_TESTS,
  THREAT_TESTS,
} = require("./lib/vocabulary-reference.js");

const REPO_ROOT = path.join(__dirname, "..");
const OUTPUT = path.join(__dirname, "lib", "engine-vocabulary.json");
const MARKDOWN_OUTPUT = path.join(REPO_ROOT, "docs", "engine-vocabulary.md");

// Values that are genuinely valid but appear in neither the binary runs nor the base
// game's own AI data. Each needs a reason - this list is where a wrong entry would hide.
const DOCUMENTED = {
  influence_type: {
    // Listed in the influence-type table on planetaryannihilation.com/ai/ and used by
    // this repo. It is absent from the binary's influence run only because of linker
    // tail-merging: "CEconomy" sits immediately before that run, and a pointer one byte
    // into it yields exactly "Economy", so the enum entry shares storage with a longer
    // string instead of getting its own. The engine does diagnose a bad value
    // ("BuildCondition: Unknown influence type %s" is in the binary), so this is worth
    // re-confirming with --ai-log if it is ever in doubt.
    //
    // The base game's threat conditions use it too, so the tally below now recovers it
    // as base data and this entry is only the fallback: it keeps the value whitelisted
    // if a patch ever takes those uses away.
    Economy: "docs + tail-merged in binary with CEconomy",
  },
  compare: {
    // Comparison operators are 1-2 characters, below the minimum length the string
    // scanner can distinguish from binary noise, so they cannot be recovered from the
    // executable at all. The base game uses <, <=, > and >=; == is used by this repo
    // and != is included for symmetry. The engine diagnoses a bad one
    // ("BuildCondition: Unknown comparison type: %s").
    "==": "engine diagnoses unknown operators; used by this repo",
    "!=": "symmetry with ==; unused today",
  },
  // Layer names the PA dev team's build-condition reference lists (2026-12-01) that the
  // binary's layer run lacks. server.exe stores `DeepWater` and `Underwater` together
  // away from that run, and `Structure` among the unit types - ADJACENCY asserts both -
  // so the linker's de-duplication is the likely reason. Three are also used by the
  // base game's unit specs, which UNIT_SPEC_LAYERS asserts.
  // `Land` is left out: per the reference it is a second spelling of `LandHorizontal`.
  world_layer: {
    WL_AnyLand:
      "PA dev team's reference; used by the base game's unit specs; sits just " +
      "after the binary's layer run",
    WL_DeepWater: "PA dev team's reference; used by the base game's unit specs",
    WL_Underwater:
      "PA dev team's reference; used by the base game's unit specs",
    WL_Structure:
      "PA dev team's reference only - no base game file uses it, and it is " +
      "untested in an AI condition",
  },
  // In neither key run and in no shipped data. The reference lists it on a condition
  // and on a build entry, and with both set the server log printed every check of the
  // condition under --ai-debug (labs build 124743, 2026-12-01).
  condition_key: {
    debug: "PA dev team's reference; seen working under --ai-debug",
  },
  build_spec_key: {
    debug: "PA dev team's reference; seen working under --ai-debug",
  },
};

// The DOCUMENTED layers whose evidence is "the base game's unit specs use it". Checked
// at every refresh, so the claim cannot outlive the data it rests on.
const UNIT_SPEC_LAYERS = ["WL_AnyLand", "WL_DeepWater", "WL_Underwater"];

// The binary keeps base sort modes and placement types in one run, which cannot say
// which value belongs to which field. The palobby wiki's AI Build Specs page (oldid
// 3485) does, and the PA dev team's reference agrees: an unknown `base_sort` silently
// means FromMainBase. The split is asserted against the run and against the base game's
// own data, so a value that turns up in the other field fails the refresh.
const PLACEMENT_RUN_FIELDS = {
  base_sort: ["FromBuilder", "FromMainBase", "FromPerimeter"],
  placement_type: [
    "FromBaseCenter",
    "FromBasePerimeter",
    "FromMainBaseCenter",
    "FromMainBasePerimeter",
  ],
};

// Each run is a contiguous slice of the extracted string list, [first .. last]
// inclusive. `before`, where a run gives one, is a string that must immediately precede
// it. `after` is a string that must immediately follow the run - a cheap
// assertion that the layout has not shifted under a patch. If any anchor stops
// matching, this script fails loudly rather than emitting a truncated whitelist.
//
// `noise`, where a run gives one, lists the strings inside the run that are not members
// of it: the linker can put another literal of the same function between two members.
// Each is dropped, and each must be there. Any other string in a run must be a name
// (MEMBER below), so a literal that arrives with a patch stops the refresh until it is
// listed here. A literal that is a name, such as a function name, passes, and only the
// list of added values shows it. The anchors and the noise are those of Steam's labs
// builds 124750 and 124751.
const RUNS = {
  test_type: {
    first: "PotentialEnergyEfficiency",
    last: "IsMainBase",
    after: "BuildCondition: Unknown condition type: %s",
  },
  task_type: { first: "None", last: "GiveUp", after: "Platoon::position" },
  squad: { first: "General", last: "Suicide", after: "None" },
  placement_and_sort: {
    first: "FromBaseCenter",
    last: "FromPerimeter",
    after: "Ally",
  },
  // The run starts one string earlier than it looks: "EconomyProduction" sits between
  // the tail-merged "Economy" (see DOCUMENTED) and "Commander". The PA dev team name it
  // as an influence type - PlanetIsMainEcoBase sums it with Economy - and no shipped
  // data uses it, so the binary is the only place to recover it from.
  influence_type: {
    before: "CEconomy",
    first: "EconomyProduction",
    last: "AntiPlanet",
    after: "platoon_templates",
  },
  world_layer: {
    first: "LandHorizontal",
    last: "AnyLayer",
    after: "WL_",
    prefix: "WL_",
  },
  alliance: { first: "Ally", last: "Enemy", after: "buffer" },
  // The two noise strings are the halves of the message for a `target_layers` value
  // that is not a world layer. They arrived with that key, in the labs build 124750.
  build_spec_key: {
    first: "to_build",
    last: "build_conditions",
    after: "AIBuildSpecList: Invalid format in ",
    noise: [": unknown target layer ", "AIBuildSpec "],
  },
  condition_key: {
    first: "test_type",
    last: "boolean",
    after: "FromBaseCenter",
  },
  // One run covering `placement_rules` and both of its nested blocks - the engine keeps
  // the keys of `threat` and of a `unit_count_rules` element adjacent to the outer ones,
  // so they are checked as a single "known anywhere under placement_rules" set rather
  // than split by nesting level, which the layout gives no basis for.
  placement_key: {
    first: "buffer",
    last: "range",
    after: "AIPlacementSpec: Unit count rule range above max of: ",
  },
  template_unit_key: {
    first: "unit_types",
    last: "percent",
    after: "findPlacesToBuild",
  },
};

// What a run member looks like: an enum value or a JSON key.
const MEMBER = /^\w+$/;

// Layout claims that the documentation states as evidence but that produce no
// whitelist. They are asserted here, and only here, because this script already reads
// server.exe and already fails loudly when the layout moves - so the documentation's
// evidence is re-checked by the same command that refreshes the vocabulary, rather than
// being a screenshot of a binary somebody looked at once.
//
// `sequence` is a run of strings that must appear in this order, each immediately
// following the last. `contains` is a string that must exist somewhere. Every entry
// names the documentation section whose claim it protects, so a failure says what is now
// unsourced rather than just what moved. The section is in docs/ai-engine.md unless the
// entry names another `document`. An entry that is expected to fail when a planned
// engine change lands names the issue that tracks the change as `tracking`, and the
// failure names that issue.
const ADJACENCY = {
  // docs/ai-engine.md "The load pipeline" - the order the engine reads an AI tree in.
  // This is the whole basis for saying ai_config comes first and the neural nets load
  // before the five data directories.
  ai_tree_load_order: {
    protects: "The load pipeline",
    sequence: [
      "/ai_config.json",
      "Failed to load AI Config file!",
      "land_attack",
      "bomber_attack",
      "fighter_attack",
      "/unit_maps",
      "Loading unit map %s",
      "/platoon_templates",
      "/fabber_builds",
      "/factory_builds",
      "/platoon_builds",
    ],
  },
  // docs/ai-engine.md "Where the networks load from" - the layout that agrees with what
  // the PA dev team reported. `ai_path` next to a *relative* "/neural_networks/" fits a
  // lookup under the ai_path; the absolute default is asserted separately below. If
  // either stops holding, the doc cites layout that is no longer there. The order is
  // that of the labs builds 124749, 124750, and 124751. On 124743, and on each build
  // read before it, `ai_path` came first. The doc gives the order for each build, so
  // it changes with this entry.
  neural_path_relative: {
    protects: "Where the networks load from",
    sequence: ["/neural_networks/", "ai_path"],
  },
  neural_path_default: {
    protects: "Where the networks load from",
    contains: "/pa/ai/neural_networks/",
  },
  // The message a tree gets when it ships a neural_networks folder with a missing or
  // broken file, and an attack platoon builds an untrained network in its place.
  neural_untrained_log: {
    protects: "Where the networks load from",
    contains: "Initializing new land_attack neural network.",
  },
  // docs/engine-vocabulary.md "World layers" - the layer name the reference lists that
  // sits immediately after the run the whitelist is extracted from.
  world_layer_after_run: {
    document: "docs/engine-vocabulary.md",
    protects: "World layers",
    sequence: ["AnyLayer", "WL_", "AnyLand"],
  },
  // docs/engine-vocabulary.md "World layers" - where the binary keeps three of the
  // documented layer names that its layer run lacks.
  world_layer_water_names: {
    document: "docs/engine-vocabulary.md",
    protects: "World layers",
    sequence: ["DeepWater", "Underwater"],
  },
  world_layer_structure_name: {
    document: "docs/engine-vocabulary.md",
    protects: "World layers",
    sequence: ["Teleporter", "Structure", "Hover"],
  },
  // docs/ai-engine.md "ai_config.json" - unit_cap is the only key the engine reads.
  ai_config_key: {
    protects: "ai_config.json",
    contains: "unit_cap",
  },
  // docs/ai-engine.md "Defaults and switched-off conditions" - the messages behind the
  // failure cases in the dev team's build-condition reference that the binary can be
  // seen to support. The unknown-condition message is asserted by the test_type run.
  compare_missing_log: {
    protects: "Defaults and switched-off conditions",
    contains: "Invalid compare type passed into compare()",
  },
  unknown_comparison_log: {
    protects: "Defaults and switched-off conditions",
    contains: "BuildCondition: Unknown comparison type: %s",
  },
  unknown_influence_log: {
    protects: "Defaults and switched-off conditions",
    contains: "BuildCondition: Unknown influence type %s",
  },
  unknown_alliance_log: {
    protects: "Defaults and switched-off conditions",
    contains: "BuildCondition: Unknown alliance type %s",
  },
  // docs/ai-engine.md "A base's metal and energy spots" - the strings behind the
  // engine's read of the extractor and Geothermal Plant keys by name, and behind the
  // commander key that renames the extractors. These four entries are expected to fail
  // one day: the PA dev team plans to remove that read and the key (issue #427). A
  // failure here on a new build is the sign that the build has the change. Do the
  // checks in that issue before you edit the section or these entries. The key run is
  // that of the labs builds, which alone have `GeothermalPlant`.
  extractor_replacement_log: {
    protects: "A base's metal and energy spots",
    tracking: "#427",
    sequence: [
      "/platoon_builds",
      "Found faction replacement 'BasicMetalExtractor' => '",
      "Found faction replacement 'AdvancedMetalExtractor' => '",
    ],
  },
  extractor_unresolved_log: {
    protects: "A base's metal and energy spots",
    tracking: "#427",
    sequence: [
      "BaseManager::updateSpotData",
      "One or both metal extractor names did not resolved to a spec. This is bad!",
    ],
  },
  extractor_names_key: {
    protects: "A base's metal and energy spots",
    tracking: "#427",
    sequence: ["ai_metal_extractor_names", "basic", "advanced"],
  },
  spot_keys_read_by_name: {
    protects: "A base's metal and energy spots",
    tracking: "#427",
    sequence: [
      "BasicMetalExtractor",
      "AdvancedMetalExtractor",
      "GeothermalPlant",
    ],
  },
};

function splitPlacementRun(run, observed) {
  const assigned = new Set(Object.values(PLACEMENT_RUN_FIELDS).flat());
  const unassigned = run.filter((value) => !assigned.has(value));
  const missing = [...assigned].filter((value) => !run.includes(value));
  if (unassigned.length || missing.length) {
    throw new Error(
      "placement_and_sort: the run no longer matches PLACEMENT_RUN_FIELDS " +
        `(new: ${unassigned.join(", ") || "none"}; gone: ` +
        `${missing.join(", ") || "none"}) - assign each value to a field`
    );
  }
  // A value outside the run is not this function's business: `merge` takes it as
  // base data, which is how a member the linker de-duplicated is recovered.
  for (const [field, values] of Object.entries(PLACEMENT_RUN_FIELDS)) {
    const stray = [...observed[field]].filter(
      (v) => assigned.has(v) && !values.includes(v)
    );
    if (stray.length) {
      throw new Error(
        `${field}: the base game uses ${stray.join(", ")}, which ` +
          "PLACEMENT_RUN_FIELDS gives to the other field - the split is wrong"
      );
    }
  }
  return PLACEMENT_RUN_FIELDS;
}

function assertUnitSpecLayers(mediaPath) {
  const specs = ["pa", "pa_ex1"]
    .flatMap((root) => walk(path.join(mediaPath, root, "units")))
    .filter((file) => file.endsWith(".json"))
    .map((file) => fs.readFileSync(file, "utf8"));
  for (const layer of UNIT_SPEC_LAYERS) {
    if (!specs.some((text) => text.includes(`"${layer}"`))) {
      throw new Error(
        `${layer}: no base-game unit spec uses it any more - DOCUMENTED.world_layer ` +
          "cites that use as evidence and is now unsourced"
      );
    }
  }
}

// Minimum run of printable ASCII treated as a string. 3 is low enough to catch short
// enum members ("Air", "Sub", "Nuke") and high enough to keep the noise manageable.
const MIN_STRING = 3;

// Only NUL-terminated runs count. Every string the engine's tables hold is a C string
// literal, so it ends in 0x00; a printable run ending in anything else is a fragment of
// non-string data. Build 124739 put a pointer, 0x1405b2640, between "percent" and
// "canSupportUnit", and its little-endian bytes begin with the printable "@&[@".
function extractStrings(buffer) {
  const strings = [];
  let start = -1;
  for (let i = 0; i < buffer.length; i++) {
    const c = buffer[i];
    if (c >= 0x20 && c < 0x7f) {
      if (start < 0) {
        start = i;
      }
      continue;
    }
    if (start >= 0 && c === 0 && i - start >= MIN_STRING) {
      strings.push(buffer.toString("latin1", start, i));
    }
    start = -1;
  }
  return strings;
}

function extractRun(strings, name, spec) {
  const from = strings.indexOf(spec.first);
  if (from < 0) {
    throw new Error(
      `${name}: run start "${spec.first}" not found in server.exe - the layout has ` +
        `changed, re-anchor RUNS before trusting anything this script emits`
    );
  }
  if (spec.before !== undefined && strings[from - 1] !== spec.before) {
    throw new Error(
      `${name}: expected "${spec.before}" immediately before "${spec.first}", found ` +
        `"${strings[from - 1]}" - the run has grown or moved`
    );
  }
  const to = strings.indexOf(spec.last, from);
  if (to < 0) {
    throw new Error(
      `${name}: run end "${spec.last}" not found after "${spec.first}"`
    );
  }
  if (strings[to + 1] !== spec.after) {
    throw new Error(
      `${name}: expected "${spec.after}" immediately after "${spec.last}", found ` +
        `"${strings[to + 1]}" - the run has grown or moved`
    );
  }
  const run = strings.slice(from, to + 1);
  const noise = spec.noise || [];
  const quote = (list) => list.map((value) => `"${value}"`).join(", ");
  const absent = noise.filter((value) => !run.includes(value));
  if (absent.length) {
    throw new Error(
      `${name}: RUNS lists ${quote(absent)} as noise inside the run, and the run ` +
        "no longer holds it - the layout has changed, read the run again"
    );
  }
  const values = run.filter((value) => !noise.includes(value));
  const strangers = values.filter((value) => !MEMBER.test(value));
  if (strangers.length) {
    throw new Error(
      `${name}: the run holds ${quote(strangers)}, which is not a name - another ` +
        "string now sits inside the run. List it under `noise` in RUNS if the " +
        "engine does not read it as a member"
    );
  }
  return spec.prefix ? values.map((v) => spec.prefix + v) : values;
}

// True when `sequence` sits somewhere in `strings` as one contiguous run. The first
// string can occur many times over (`ai_path` and `land_attack` both do), so every
// occurrence is tried - only one of them is the one the claim is about.
function holdsRun(strings, sequence) {
  const [first, ...rest] = sequence;
  let from = strings.indexOf(first);
  while (from >= 0) {
    if (rest.every((value, i) => strings[from + 1 + i] === value)) {
      return true;
    }
    from = strings.indexOf(first, from + 1);
  }
  return false;
}

// Checks every ADJACENCY claim. Emits nothing; throws on the first one that no longer
// holds, with the documentation section named so the failure is actionable.
function checkAdjacency(strings, claims = ADJACENCY) {
  for (const [name, spec] of Object.entries(claims)) {
    const document = spec.document || "docs/ai-engine.md";
    const tracking = spec.tracking
      ? ` - issue ${spec.tracking} expects this and says what to do`
      : "";
    if (spec.contains) {
      if (!strings.includes(spec.contains)) {
        throw new Error(
          `${name}: "${spec.contains}" is no longer in server.exe - ` +
            `${document} "${spec.protects}" cites it as evidence and is now ` +
            `unsourced${tracking}`
        );
      }
      continue;
    }
    if (!holdsRun(strings, spec.sequence)) {
      const run = spec.sequence.map((s) => '"' + s + '"').join(" -> ");
      throw new Error(
        `${name}: the string run ${run} is no longer contiguous in server.exe - ` +
          `${document} "${spec.protects}" cites this layout as evidence and is ` +
          `now unsourced${tracking}`
      );
    }
  }
  return Object.keys(claims).length;
}

const CATEGORY_KEYS = [
  "test_type",
  "task_type",
  "squad",
  "base_sort",
  "placement_type",
  "influence_type",
  "world_layer",
  "alliance",
  "compare",
  "build_spec_key",
  "condition_key",
  "placement_key",
  "template_unit_key",
];

// Tallies every vocabulary value an AI tree uses.
//
// Run over the base game's data it serves two purposes: the value set recovers enum
// members the binary scan missed (everything the shipped game does is valid by
// construction), and the counts go into the reference document. It is not run over this
// repo: those counts would change with every data edit, and the document is only
// regenerated after a PA patch.
function tallyTree(roots) {
  const counts = {};
  CATEGORY_KEYS.forEach((key) => {
    counts[key] = new Map();
  });

  const bump = (map, value) => map.set(value, (map.get(value) || 0) + 1);
  const add = (category, value) => {
    if (value !== undefined && value !== null) {
      bump(counts[category], value);
    }
  };
  const addKeys = (category, object) => {
    if (object && typeof object === "object") {
      Object.keys(object).forEach((k) => bump(counts[category], k));
    }
  };
  const addLayer = (value) => {
    if (typeof value === "string" && value.startsWith("WL_")) {
      bump(counts.world_layer, value);
    }
  };

  const addInfluence = (value) => {
    if (typeof value === "string") {
      bump(counts.influence_type, value);
    }
  };

  const observePlacement = (rules) => {
    if (!rules) {
      return;
    }
    addKeys("placement_key", rules);
    add("placement_type", rules.placement_type);
    if (rules.threat) {
      addKeys("placement_key", rules.threat);
      add("influence_type", rules.threat.influence_type);
      add("compare", rules.threat.compare_type);
    }
    for (const rule of rules.unit_count_rules || []) {
      addKeys("placement_key", rule);
      add("alliance", rule.alliance);
      add("compare", rule.compare_type);
    }
  };

  const observeCondition = (condition) => {
    addKeys("condition_key", condition);
    add("test_type", condition.test_type);
    add("compare", condition.compare0);
    add("compare", condition.compare1);
    addLayer(condition.string0);
    addLayer(condition.string1);
    addLayer(condition.string2);
    // Without this the influence-type tally sees only `placement_rules.threat`, and
    // reports a type as unused that the threat conditions use throughout: `Economy`
    // appears in no placement rule in either tree.
    if (THREAT_TESTS.has(condition.test_type)) {
      addInfluence(condition.string0);
    }
    if (THREAT_RATIO_TESTS.has(condition.test_type)) {
      addInfluence(condition.string1);
    }
  };

  const observeBuild = (entry) => {
    addKeys("build_spec_key", entry);
    add("task_type", entry.task_type);
    add("base_sort", entry.base_sort);
    observePlacement(entry.placement_rules);
    for (const group of entry.build_conditions || []) {
      if (Array.isArray(group)) {
        group.forEach(observeCondition);
      }
    }
  };

  const observeTemplate = (template) => {
    if (!Array.isArray(template.units)) {
      return;
    }
    for (const unit of template.units) {
      addKeys("template_unit_key", unit);
      add("squad", unit.squad);
    }
  };

  for (const root of roots) {
    for (const file of walk(root)) {
      let json;
      try {
        json = JSON.parse(fs.readFileSync(file, "utf8"));
      } catch {
        continue;
      }
      (json.build_list || []).forEach(observeBuild);
      Object.values(json.platoon_templates || {}).forEach(observeTemplate);
    }
  }
  return { counts };
}

// Applies the repo's own Prettier settings to generated output, so a regenerated file
// never lands the repo in a state where `npm run format:check` fails. Prettier is
// already a dev dependency and this script is dev-only tooling, so the coupling costs
// nothing that is not already paid.
function format(text, file, parser) {
  return prettier
    .resolveConfig(file)
    .then((config) => prettier.format(text, { ...config, parser }));
}

// The merge step wants sets, not counts.
function valueSets(tally) {
  const sets = {};
  CATEGORY_KEYS.forEach((key) => {
    sets[key] = new Set(tally.counts[key].keys());
  });
  return sets;
}

// Plain codepoint order. Not localeCompare: the output is committed and diffed, so it
// has to sort identically on every contributor's machine regardless of locale.
function byText(a, b) {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
}

function merge(binaryValues, observedSet, documented) {
  const binary = new Set(binaryValues);
  const reasons = documented || {};
  const fromBaseDataOnly = [...observedSet]
    .filter((v) => !binary.has(v))
    .sort(byText);
  const documentedOnly = Object.keys(reasons)
    .filter((v) => !binary.has(v) && !observedSet.has(v))
    .sort(byText);
  return {
    values: [
      ...new Set([...binary, ...observedSet, ...Object.keys(reasons)]),
    ].sort(byText),
    fromBinary: [...binary].sort(byText),
    fromBaseDataOnly,
    documentedOnly,
    documentedReasons: reasons,
  };
}

// The snapshot on disk that this refresh replaces, or why it cannot be read.
function readSnapshot(file) {
  try {
    const snapshot = JSON.parse(fs.readFileSync(file, "utf8"));
    return {
      vocabulary: snapshot.vocabulary,
      build: snapshot.generatedFrom?.build,
    };
  } catch (error) {
    return { error: error.message };
  }
}

// For each category in either snapshot, the values from the binary that `vocabulary`
// has and `previous` lacks, and the reverse. Categories with neither are left out.
function binaryChanges(previous, vocabulary) {
  const names = new Set([
    ...Object.keys(vocabulary),
    ...Object.keys(previous ?? {}),
  ]);
  const changes = [];
  for (const name of names) {
    const before = new Set(previous?.[name]?.fromBinary ?? []);
    const after = new Set(vocabulary[name]?.fromBinary ?? []);
    const added = [...after].filter((value) => !before.has(value));
    const removed = [...before].filter((value) => !after.has(value));
    if (added.length || removed.length) {
      changes.push({
        name,
        added: added.toSorted(byText),
        removed: removed.toSorted(byText),
      });
    }
  }
  return changes;
}

function describeChanges(previous, vocabulary) {
  if (previous.error) {
    return [
      "  values from server.exe not compared: the snapshot on disk could not be " +
        `read (${previous.error})`,
    ];
  }
  const against = previous.build
    ? `the snapshot from build ${previous.build}`
    : "the snapshot on disk";
  const changes = binaryChanges(previous.vocabulary, vocabulary);
  if (!changes.length) {
    return [
      `  values from server.exe: none added or removed against ${against}`,
    ];
  }
  const lines = [
    `  values from server.exe added or removed against ${against}:`,
  ];
  // The whitelist also takes values from the base data and DOCUMENTED, so a value
  // the scan gains or loses is not always one the whitelist gains or loses.
  const allowed = (entry, value) => (entry?.values ?? []).includes(value);
  for (const { name, added, removed } of changes) {
    added.forEach((value) =>
      lines.push(
        `    ${name.padEnd(19)} added   ${value}` +
          (allowed(previous.vocabulary?.[name], value)
            ? " (already allowed)"
            : "")
      )
    );
    removed.forEach((value) =>
      lines.push(
        `    ${name.padEnd(19)} removed ${value}` +
          (allowed(vocabulary[name], value) ? " (still allowed)" : "")
      )
    );
  }
  return lines;
}

async function main() {
  const mediaPath = findBaseInstall(process.argv[2]);
  if (!mediaPath) {
    console.error(
      "Could not find the base game. Pass its media folder as an argument:\n" +
        String.raw`    node scripts/refresh-engine-vocabulary.js "C:\...\Planetary Annihilation Titans\media"`
    );
    process.exit(1);
  }
  const exe = path.join(path.dirname(mediaPath), "bin_x64", "server.exe");
  if (!fs.existsSync(exe)) {
    console.error(`No server.exe at ${exe}`);
    process.exit(1);
  }

  const strings = extractStrings(fs.readFileSync(exe));
  // Before extracting anything: re-check the layout claims the documentation cites but
  // that yield no whitelist. Throws rather than warns - a patch that moved these has
  // invalidated prose somebody will otherwise keep trusting.
  const adjacencyChecked = checkAdjacency(strings);
  const runs = {};
  for (const [name, spec] of Object.entries(RUNS)) {
    runs[name] = extractRun(strings, name, spec);
  }

  assertUnitSpecLayers(mediaPath);
  const baseTally = tallyTree([
    path.join(mediaPath, "pa", "ai"),
    path.join(mediaPath, "pa_ex1", "ai"),
  ]);
  const observed = valueSets(baseTally);
  const placementRun = splitPlacementRun(runs.placement_and_sort, observed);

  const vocabulary = {
    test_type: merge(runs.test_type, observed.test_type, null),
    task_type: merge(runs.task_type, observed.task_type, null),
    squad: merge(runs.squad, observed.squad, null),
    base_sort: merge(placementRun.base_sort, observed.base_sort, null),
    placement_type: merge(
      placementRun.placement_type,
      observed.placement_type,
      null
    ),
    influence_type: merge(
      runs.influence_type,
      observed.influence_type,
      DOCUMENTED.influence_type
    ),
    world_layer: merge(
      runs.world_layer,
      observed.world_layer,
      DOCUMENTED.world_layer
    ),
    alliance: merge(runs.alliance, observed.alliance, null),
    compare: merge([], observed.compare, DOCUMENTED.compare),
    build_spec_key: merge(
      runs.build_spec_key,
      observed.build_spec_key,
      DOCUMENTED.build_spec_key
    ),
    condition_key: merge(
      runs.condition_key,
      observed.condition_key,
      DOCUMENTED.condition_key
    ),
    placement_key: merge(runs.placement_key, observed.placement_key, null),
    template_unit_key: merge(
      runs.template_unit_key,
      observed.template_unit_key,
      null
    ),
  };

  const output = {
    _comment:
      "Generated by scripts/refresh-engine-vocabulary.js - do not hand-edit. " +
      "`fromBaseDataOnly` are values the binary scan did not yield, valid because " +
      "the shipped base game uses them. Usually the linker merged their storage with " +
      "another string - an identically spelled member of another enum, or the tail " +
      "of a longer string; the comparison operators are instead too short to scan " +
      "for. `documentedOnly` are " +
      "values neither source yields - see DOCUMENTED in the generator for why each " +
      "is trusted.",
    generatedFrom: {
      server: path.basename(exe),
      build: readBuild(mediaPath),
      strings: strings.length,
    },
    vocabulary,
  };

  const previous = readSnapshot(OUTPUT);

  // Both outputs go through Prettier before being written. JSON.stringify puts every
  // array element on its own line; Prettier keeps short arrays inline. Writing the
  // stringify form would leave two generated files that fail `npm run format:check`
  // the moment anyone regenerated them.
  const json = await format(JSON.stringify(output), OUTPUT, "json");

  // The same whitelists as prose, for people rather than for the validator: what each
  // one governs, how heavily the base game uses each value, and what it means where that
  // is documented. See scripts/lib/vocabulary-reference.js for the curated half.
  const baseCounts = {};
  for (const key of CATEGORY_KEYS) {
    baseCounts[key] = Object.fromEntries(baseTally.counts[key]);
  }
  const markdown = renderMarkdown({
    vocabulary,
    baseCounts,
    generatedFrom: output.generatedFrom,
  });
  fs.mkdirSync(path.dirname(MARKDOWN_OUTPUT), { recursive: true });
  fs.writeFileSync(
    MARKDOWN_OUTPUT,
    await format(markdown, MARKDOWN_OUTPUT, "markdown")
  );
  // The snapshot is written last because the next run compares with it: a run that
  // fails before this point lists the same changes again.
  fs.writeFileSync(OUTPUT, json);

  console.log(`Wrote ${path.relative(process.cwd(), OUTPUT)}`);
  console.log(`Wrote ${path.relative(process.cwd(), MARKDOWN_OUTPUT)}`);
  console.log(
    output.generatedFrom.build
      ? `  read from PA build ${output.generatedFrom.build}`
      : "  no PA build number in build.txt beside the media folder - not recorded"
  );
  // Printed rather than silent: a check that passed and a check that never ran look the
  // same otherwise, which is the same reasoning as Findings.note in the validators.
  console.log(
    `  ${adjacencyChecked} documentation layout claim(s) still hold in server.exe`
  );
  for (const [name, entry] of Object.entries(vocabulary)) {
    const extras = [];
    if (entry.fromBaseDataOnly.length) {
      extras.push(`+${entry.fromBaseDataOnly.length} from base data`);
    }
    if (entry.documentedOnly.length) {
      extras.push(`+${entry.documentedOnly.length} documented`);
    }
    console.log(
      `  ${name.padEnd(19)} ${String(entry.values.length).padStart(3)} values` +
        (extras.length ? `  (${extras.join(", ")})` : "")
    );
  }
  describeChanges(previous, vocabulary).forEach((line) => console.log(line));
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}

module.exports = {
  binaryChanges,
  checkAdjacency,
  describeChanges,
  extractRun,
  MEMBER,
  readSnapshot,
};
