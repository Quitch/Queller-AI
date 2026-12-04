"use strict";

// The checks that need the base game on disk.
//
// Kept apart from the other validators because the install is not in this repo and is
// not in CI, so these have to be skippable. When the game cannot be found the run says
// so and passes - a skipped check must never be mistaken for a passing one, so the
// reason is always printed.
//
// Point it at a specific install with an argument or $PA_MEDIA_PATH:
//     node scripts/validate/ai-base-install.js "C:\...\Planetary Annihilation Titans\media"

const fs = require("node:fs");
const path = require("node:path");
const {
  conditionsOf,
  loadTiers,
  runAsScript,
  toPosix,
} = require("../lib/ai-data.js");
const { requiresType } = require("../lib/build-contract.js");
const {
  findBaseInstall,
  findFactionInstall,
  resolveSpecPath,
  walk,
} = require("../lib/base-install.js");
const {
  BASE_FACTION,
  FACTION_UNIT_TYPES,
  MOD_FACTIONS,
  factionOfMap,
} = require("../lib/factions.js");

function baseUnitTypes(mediaPath) {
  const types = new Set();
  for (const dir of ["pa/units", "pa_ex1/units"]) {
    for (const file of walk(path.join(mediaPath, dir))) {
      if (!file.endsWith(".json")) {
        continue;
      }
      let json;
      try {
        json = JSON.parse(fs.readFileSync(file, "utf8"));
      } catch {
        continue;
      }
      for (const type of json.unit_types || []) {
        types.add(String(type).replace(/^UNITTYPE_/, ""));
      }
    }
  }
  return types;
}

// The file a spec resolves to in the first of these roots that has it, or null.
const resolveIn = (roots, specId) =>
  roots.reduce((found, root) => found || resolveSpecPath(root, specId), null);

// Every spec_id a tier's maps name, with the place it is named and the faction whose
// map names it: spec id -> { at, faction }. A spec that a base-game map also names is
// the base game's, whichever file is read first.
function namedSpecIds(tiers) {
  const seen = new Map();
  for (const tier of tiers) {
    for (const [key, { file, entry }] of tier.unitMap) {
      const faction = factionOfMap(file);
      const known = entry.spec_id && seen.get(entry.spec_id);
      const baseOverMod =
        known &&
        faction === BASE_FACTION &&
        MOD_FACTIONS.includes(known.faction);
      if (entry.spec_id && (!known || baseOverMod)) {
        seen.set(entry.spec_id, {
          at: `${tier.name}/${file} ("${key}")`,
          faction,
        });
      }
    }
  }
  return seen;
}

// "resolved", "skipped", or the error for one spec_id.
function specIdOutcome(specId, faction, mediaPath, installs) {
  if (!faction) {
    return "is in a unit_maps file that no faction in scripts/lib/factions.js lists";
  }
  const install = installs.find((i) => i.faction === faction);
  if (
    resolveSpecPath(mediaPath, specId) ||
    (install && resolveIn(install.roots, specId))
  ) {
    return "resolved";
  }
  const modded = MOD_FACTIONS.includes(faction);
  if (modded && !install) {
    return "skipped";
  }
  const where = modded
    ? `the base install or ${faction.name}`
    : "the base install";
  return (
    `spec_id "${specId}" does not exist in ${where} - a patch may have moved or ` +
    "removed the unit"
  );
}

// A faction mod's units are not in the base install and are not meant to be, so a
// spec_id is looked up in the install of the faction whose unit_maps file names it: the
// base install first, since a faction can name a base-game spec, then the mod. A mod
// that is not installed here is skipped and counted, and its spec_ids with it - in a
// game without the mod they resolve to nothing, and the mod's folder of every build tree
// is inert, which is the documented design.
function checkSpecIds(tiers, mediaPath, installs, findings) {
  const counts = { resolved: new Map(), skipped: new Map() };
  for (const [specId, { at, faction }] of namedSpecIds(tiers)) {
    const outcome = specIdOutcome(specId, faction, mediaPath, installs);
    const tally = counts[outcome];
    if (tally) {
      tally.set(faction.name, (tally.get(faction.name) || 0) + 1);
    } else {
      findings.error(at, outcome);
    }
  }
  const list = (tally) =>
    [...tally].map(([name, n]) => `${n} ${name}`).join(", ") || "none";
  findings.note(
    `spec_id(s) resolved: ${list(counts.resolved)}; skipped, their mod not ` +
      `installed: ${list(counts.skipped)}`
  );
}

// Every place a unit-type expression can appear in a tier, paired with the location a
// finding about it should point at. Four unrelated shapes - unit map entries, platoon
// template squads, placement rules and build conditions - and the caller cares about
// none of that, only that it has seen all of them.
function* unitTypeExpressions(tier) {
  for (const [key, { file, entry }] of tier.unitMap) {
    yield [entry.unit_types, `${tier.name}/${file} ("${key}")`];
  }
  for (const [name, { file, definition }] of tier.templates) {
    for (const squad of definition.units || []) {
      yield [squad.unit_types, `${tier.name}/${file} ("${name}")`];
    }
  }
  for (const { file, entry } of tier.builds) {
    const at = `${tier.name}/${file} ("${entry.name}")`;
    // ai-schema.js reports rules that are not an array of objects.
    const rules = entry.placement_rules?.unit_count_rules;
    for (const rule of Array.isArray(rules) ? rules : []) {
      yield [rule?.unit_type_string, at];
    }
    for (const condition of conditionsOf(entry)) {
      yield [condition.unit_type_string0, at];
      yield [condition.unit_type_string1, at];
    }
  }
}

function collectUnitTypeTokens(tiers) {
  const tokens = new Map(); // token -> first place it was used
  for (const tier of tiers) {
    for (const [expression, at] of unitTypeExpressions(tier)) {
      if (typeof expression !== "string") {
        continue;
      }
      for (const token of expression.split(/[()&|\-+!\s,]+/)) {
        if (token && !tokens.has(token)) {
          tokens.set(token, at);
        }
      }
    }
  }
  return tokens;
}

function checkUnitTypes(tiers, mediaPath, findings) {
  const known = baseUnitTypes(mediaPath);
  const tokens = collectUnitTypeTokens(tiers);
  let unknown = 0;
  for (const [token, at] of tokens) {
    if (known.has(token) || FACTION_UNIT_TYPES.has(token)) {
      continue;
    }
    unknown++;
    findings.error(
      at,
      `unit type "${token}" is carried by no unit spec in the base install and is ` +
        `not one a faction mod supplies (${[...FACTION_UNIT_TYPES].join(", ")}) - an ` +
        `expression naming it matches nothing`
    );
  }
  findings.note(
    `${tokens.size - unknown} of ${tokens.size} unit-type token(s) resolve against ` +
      `${known.size} types carried by base-game unit specs`
  );
}

// How a spec path resolves in a game without a faction mod and, for each one found, in a
// game with it: a mod's file wins over the base game's at the same path. One resolver
// per mod, because a game need not hold them all.
function specResolvers(mediaPath, installs) {
  const base = (specId) => resolveSpecPath(mediaPath, specId);
  return [
    base,
    ...installs.map(
      ({ roots }) =>
        (specId) =>
          resolveIn(roots, specId) || base(specId)
    ),
  ];
}

// A spec file's object. Undefined for a file that cannot be read as one.
function readSpec(file) {
  try {
    const spec = JSON.parse(fs.readFileSync(file, "utf8"));
    return spec !== null && typeof spec === "object" ? spec : undefined;
  } catch {
    return undefined;
  }
}

// The value of a key for a spec: the nearest spec up the `base_spec` chain that sets
// it. Undefined when the chain cannot be read.
function inherited(specId, key, resolve, seen = new Set()) {
  const file = resolve(specId);
  if (!file || seen.has(specId)) {
    return undefined;
  }
  seen.add(specId);
  const spec = readSpec(file);
  if (!spec) {
    return undefined;
  }
  if (spec[key] !== undefined) {
    return spec[key];
  }
  return spec.base_spec
    ? inherited(spec.base_spec, key, resolve, seen)
    : undefined;
}

const stripped = (type) => String(type).replace(/^UNITTYPE_/, "");

// Every unit type a Commander carries, in the base game and in each faction mod found,
// plus the tags the faction mods give theirs: a faction's Commander is a Commander
// whether or not that faction is installed here. The `commanders` folders also hold
// specs that are not Commanders, so each spec is asked, against the game it loads in.
function commanderTypes(mediaPath, installs) {
  const types = new Set();
  const [base, ...modded] = specResolvers(mediaPath, installs);
  const folders = [
    [path.join(mediaPath, "pa", "units", "commanders"), base],
    [path.join(mediaPath, "pa_ex1", "units", "commanders"), base],
    ...installs.flatMap(({ roots }, index) =>
      roots.map((root) => [
        path.join(root, "pa", "units", "commanders"),
        modded[index],
      ])
    ),
  ];
  const files = folders.flatMap(([folder, resolve]) =>
    walk(folder).map((file) => [file, resolve])
  );
  for (const [file, resolve] of files) {
    if (!file.endsWith(".json")) {
      continue;
    }
    const spec = readSpec(file);
    if (!spec) {
      continue;
    }
    const listed = Array.isArray(spec.unit_types)
      ? spec.unit_types
      : inherited(spec.base_spec, "unit_types", resolve);
    const carried = (Array.isArray(listed) ? listed : []).map(stripped);
    if (carried.includes("Commander")) {
      carried.forEach((type) => types.add(type));
    }
  }
  if (types.size) {
    FACTION_UNIT_TYPES.forEach((type) => types.add(type));
  }
  return types;
}

// Whether a unit map key can never resolve to a Commander. Yes for a type expression
// that requires a type no Commander carries, and for a spec that is not one. A key
// that cannot be read counts as one that can.
function cannotBeCommander(found, types, resolvers) {
  if (!found) {
    return false;
  }
  const { unit_types: expression, spec_id: specId } = found.entry;
  if (typeof expression === "string") {
    return expression
      .split(/[()&|\-\s]+/)
      .some(
        (type) => type && !types.has(type) && requiresType(expression, type)
      );
  }
  const carried = resolvers
    .map((resolve) => inherited(specId, "unit_types", resolve))
    .filter(Array.isArray);
  return (
    carried.length > 0 &&
    carried.every((list) => !list.map(stripped).includes("Commander"))
  );
}

// A fabber build tries only bases that are not threatened, with one exception: a
// Commander on a planet it shares with an enemy tries its main base whatever its
// state. So an entry that waits for a threatened base, and that no Commander can take,
// never builds. Per the PA dev team's reference.
function checkThreatenedFabberBuilds(tiers, mediaPath, installs, findings) {
  const types = commanderTypes(mediaPath, installs);
  if (!types.has("Commander")) {
    findings.note(
      "no Commander spec found in the install - BaseThreatened in fabber builds " +
        "not checked"
    );
    return;
  }
  const resolvers = specResolvers(mediaPath, installs);
  let waiting = 0;
  for (const tier of tiers) {
    for (const { file, entry } of tier.builds) {
      const waits =
        file.startsWith("fabber_builds/") &&
        [...conditionsOf(entry)].some(
          (c) => c.test_type === "BaseThreatened" && c.boolean === true
        );
      if (!waits) {
        continue;
      }
      waiting++;
      const builders = Array.isArray(entry.builders) ? entry.builders : [];
      if (
        builders.every((key) =>
          cannotBeCommander(tier.unitMap.get(key), types, resolvers)
        )
      ) {
        findings.error(
          `${tier.name}/${file} ("${entry.name}")`,
          "waits for BaseThreatened to be true, which a fabber build sees only " +
            "when the builder is a Commander, and none of its builders can be one"
        );
      }
    }
  }
  findings.note(
    `${waiting} fabber build(s) wait for a threatened base; each needs a builder ` +
      "that can be a Commander"
  );
}

// Whether a unit can only be built on a map feature - a metal spot or a control point.
// The requirement can sit anywhere up the `base_spec` chain, and the nearest spec that
// sets the key decides: an array in a spec replaces its base's, so an empty one clears
// the requirement.
function neededFeature(specId, resolve) {
  const features = inherited(specId, "feature_requirements", resolve);
  return Array.isArray(features) && features.length
    ? features.join(", ")
    : null;
}

function* placementConditions(tiers) {
  for (const tier of tiers) {
    for (const { file, entry } of tier.builds) {
      for (const condition of conditionsOf(entry)) {
        if (condition.test_type === "CanFindPlaceToBuild") {
          yield { tier, file, entry, key: condition.string0 };
        }
      }
    }
  }
}

// `CanFindPlaceToBuild` looks for open ground. Per the PA dev team's reference, naming
// a unit that needs a feature switches the condition off for the whole game; the
// metal-spot and control-point tests are the ones that look for a feature.
function checkPlacementFeatures(tiers, mediaPath, installs, findings) {
  const named = new Map(); // spec id -> first place a condition named it
  let expressions = 0;
  for (const { tier, file, entry, key } of placementConditions(tiers)) {
    const found = tier.unitMap.get(key);
    const specId = found && found.entry.spec_id;
    if (specId && !named.has(specId)) {
      named.set(specId, `${tier.name}/${file} ("${entry.name}", ${key})`);
    } else if (found && !specId) {
      expressions++;
    }
  }
  // A game without a faction mod loads the base game's copy of a spec, and a game with
  // it loads the mod's copy where the mod ships one. Each is checked.
  const resolvers = specResolvers(mediaPath, installs);
  let checked = 0;
  let skipped = 0;
  for (const [specId, at] of named) {
    const loads = resolvers.filter((resolve) => resolve(specId));
    if (!loads.length) {
      skipped++;
      continue;
    }
    checked++;
    const feature = loads
      .map((resolve) => neededFeature(specId, resolve))
      .find(Boolean);
    if (feature) {
      findings.error(
        at,
        `CanFindPlaceToBuild names a unit that needs a map feature (${feature}), ` +
          `which switches the condition off - "${specId}"`
      );
    }
  }
  findings.note(
    `${checked} unit(s) named by CanFindPlaceToBuild checked for a map feature; ` +
      `${skipped} skipped, their specs not found` +
      missing(installs) +
      `; ${expressions} use(s) of a unit-type key not checked`
  );
}

// The faction mods a check could not read, for its note.
function missing(installs) {
  const names = MOD_FACTIONS.filter(
    (faction) => !installs.some((install) => install.faction === faction)
  ).map((faction) => faction.name);
  return names.length ? ` (not installed here: ${names.join(", ")})` : "";
}

const SHIPPED_ROOT = path.join(__dirname, "..", "..", "pa", "ai_queller");

// PA's VFS unions directory listings across mounts. A file this mod ships wins over the
// base copy of the same name - but a file it stops shipping does not disappear, it
// reverts to whatever the base install froze. That is a warning, not an error: a file
// removed here stays in the snapshot until the base game takes the next copy of this
// repo, and the base copy is often inert or duplicated by another file.
function checkShadowCoverage(mediaPath, findings, shippedRoot = SHIPPED_ROOT) {
  const snapshot = path.join(mediaPath, "pa_ex1", "ai_queller");
  if (!fs.existsSync(snapshot)) {
    findings.note(
      "the base install has no pa_ex1/ai_queller snapshot - shadow coverage not checked"
    );
    return;
  }
  const shipped = new Set(
    walk(shippedRoot).map((f) => toPosix(path.relative(shippedRoot, f)))
  );
  let covered = 0;
  for (const file of walk(snapshot)) {
    const relative = toPosix(path.relative(snapshot, file));
    if (shipped.has(relative)) {
      covered++;
    } else {
      findings.warn(
        `pa/ai_queller/${relative}`,
        `is in the base install's snapshot but not shipped here, so the base ` +
          `install's frozen copy loads in its place until the base game drops it - ` +
          `check that copy is harmless`
      );
    }
  }
  findings.note(
    `${covered} base-snapshot file(s) still overridden; ${shipped.size - covered} ` +
      `file(s) here are new`
  );
}

function run(findings) {
  const mediaPath = findBaseInstall(process.argv[2]);
  if (!mediaPath) {
    findings.note(
      "SKIPPED - no base game install found. Pass its media folder as an argument " +
        "or set $PA_MEDIA_PATH to run the spec_id, unit-type, map-feature, Commander-builder and " +
        "shadow-coverage checks."
    );
    return "skipped";
  }
  const tiers = loadTiers();
  const warn = (message) => findings.warn("download", message);
  const installs = MOD_FACTIONS.map((faction) =>
    findFactionInstall(faction, undefined, warn)
  ).filter(Boolean);
  checkSpecIds(tiers, mediaPath, installs, findings);
  checkUnitTypes(tiers, mediaPath, findings);
  checkPlacementFeatures(tiers, mediaPath, installs, findings);
  checkThreatenedFabberBuilds(tiers, mediaPath, installs, findings);
  checkShadowCoverage(mediaPath, findings);
  return `against ${mediaPath}`;
}

module.exports = {
  checkPlacementFeatures,
  checkSpecIds,
  checkShadowCoverage,
  checkThreatenedFabberBuilds,
  collectUnitTypeTokens,
  run,
};

if (require.main === module) {
  runAsScript("ai-base-install", run);
}
