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
  lobbyNames,
  runAsScript,
  toPosix,
  unitTypeExpressions,
} = require("../lib/ai-data.js");
const { matchesExpression, requiresType } = require("../lib/build-contract.js");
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
  byFolder,
  factionOf,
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
// Commander held to the main base tries that base whatever its state. So an entry that
// waits for a threatened base, and that no Commander can take, never builds. Per the PA
// dev team's reference.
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

// A count test for none of a type. Per the PA dev team's reference, `boolean` true makes
// UnitCount and UnitCountOnPlanet count units still being built as well.
const isZeroCount = (c) =>
  ["UnitCount", "UnitCountOnPlanet"].includes(c.test_type) &&
  ((c.compare0 === "<" && c.value0 === 1) ||
    (["==", "<="].includes(c.compare0) && c.value0 === 0));

// The unit types of every unit in one game's unit list.
function unitTypesByUnit(resolve) {
  const file = resolve("/pa/units/unit_list.json");
  const listed = (file && readSpec(file)?.units) || [];
  const units = [];
  for (const specId of Array.isArray(listed) ? listed : []) {
    const types = inherited(specId, "unit_types", resolve);
    if (Array.isArray(types)) {
      units.push(new Set(types.map(stripped)));
    }
  }
  return units;
}

// The games a check is judged in: one with no faction mod, and one with each installed
// mod, whose copy of a unit replaces the base game's. Each is judged on its own, because
// a game need not hold every mod.
function gamesWithUnits(mediaPath, installs) {
  const factions = [null, ...installs.map(({ faction }) => faction)];
  return specResolvers(mediaPath, installs).map((resolve, i) => ({
    faction: factions[i],
    resolve,
    units: unitTypesByUnit(resolve),
  }));
}

// The games an entry runs in: only those with its faction mod, for an entry in a mod's
// folder or one that builds a mod's unit, and every game otherwise.
function gamesFor(file, found, games) {
  const faction = [byFolder(factionOf(file)), factionOfMap(found?.file)].find(
    (f) => MOD_FACTIONS.includes(f)
  );
  return faction ? games.filter((game) => game.faction === faction) : games;
}

const gameName = (game) =>
  game.faction ? `the ${game.faction.name} game` : "the base game";

// The units an entry's key builds in each game the entry runs in and the key resolves.
function ownUnitsByGame(file, found, games) {
  return gamesFor(file, found, games)
    .map((game) => ({ game, own: ownUnits(found, game.units, game.resolve) }))
    .filter(({ own }) => own);
}

// The units a unit map key builds, or null where the key cannot be resolved.
function ownUnits(found, units, resolve) {
  const { spec_id: specId, unit_types: expression } = found.entry;
  if (specId) {
    const types = inherited(specId, "unit_types", resolve);
    return Array.isArray(types) ? [new Set(types.map(stripped))] : null;
  }
  if (typeof expression !== "string") {
    return null;
  }
  const matched = units.filter((types) => matchesExpression(expression, types));
  return matched.length ? matched : null;
}

// Whether a zero count counts the unit its entry builds: true or false, or "partial"
// where it counts only some of the units a key matches, since the unit the entry builds
// then decides.
function countsOwnUnit(condition, own) {
  const covered = own.filter((types) =>
    matchesExpression(condition.unit_type_string0, types)
  ).length;
  return covered && covered < own.length ? "partial" : covered > 0;
}

// Whether a zero count counts its entry's unit in the games the entry runs in: true or
// false where they agree, the names of the games on each side where they do not, or
// "partial" where a game cannot say.
function countsOwnUnitInGames(condition, owns) {
  const verdicts = owns.map(({ game, own }) => ({
    name: gameName(game),
    counts: countsOwnUnit(condition, own),
  }));
  const unsure = verdicts.find(({ counts }) => typeof counts !== "boolean");
  if (unsure) {
    return unsure.counts;
  }
  const names = (side) =>
    verdicts.filter(({ counts }) => counts === side).map(({ name }) => name);
  const [yes, no] = [names(true), names(false)];
  return yes.length && no.length ? { yes, no } : yes.length > 0;
}

// The finding for a zero count whose verdict is known, as [level, message], or null.
function zeroCountFinding(condition, file, toBuild, counts) {
  if (typeof counts === "boolean") {
    const message = conditionError(condition, file, toBuild, counts);
    return message && ["error", message];
  }
  return [
    "warn",
    `${condition.test_type} "${condition.unit_type_string0}" counts the unit this ` +
      `entry builds (${toBuild}) in ${counts.yes.join(" or ")} but not in ` +
      `${counts.no.join(" or ")}, so no "boolean" is right in both`,
  ];
}

function zeroCountError(condition, toBuild, counts) {
  const counted = `${condition.test_type} "${condition.unit_type_string0}"`;
  if (counts && condition.boolean !== true) {
    return (
      `${counted} counts the unit this entry builds (${toBuild}) without ` +
      `"boolean": true, so it misses one still being built and a second can ` +
      `start - set "boolean": true`
    );
  }
  if (!counts && condition.boolean === true) {
    return (
      `${counted} does not count the unit this entry builds (${toBuild}), so ` +
      `the entry stands in for the units it counts, but "boolean": true ends ` +
      `the stand-in as soon as one is started - leave "boolean" at its default`
    );
  }
  return null;
}

function ruledError(condition) {
  return condition.boolean === true
    ? null
    : `${condition.test_type} "${condition.unit_type_string0}" counts a research ` +
        `token, which by the maintainer's ruling counts tokens still being built - ` +
        `set "boolean": true`;
}

function* zeroCountEntries(tiers) {
  for (const tier of tiers) {
    for (const { file, entry } of tier.builds) {
      const zeros = /^(fabber|factory)_builds\//.test(file)
        ? [...conditionsOf(entry)].filter(isZeroCount)
        : [];
      if (zeros.length) {
        yield { tier, file, entry, zeros };
      }
    }
  }
}

// Files whose zero counts of another unit count units still being built, by the
// maintainer's ruling: a Bug Faction research token is a bonus for the whole army, so
// there is never a reason for a second one (docs/factions.md, "Research").
const RULED_STAND_INS = [/^fabber_builds\/bugs\/research\.json$/];

function conditionError(condition, file, toBuild, counts) {
  return !counts && RULED_STAND_INS.some((re) => re.test(file))
    ? ruledError(condition)
    : zeroCountError(condition, toBuild, counts);
}

// A zero count that counts the unit its own entry builds is a guard against a second
// copy, so it counts units still being built: `boolean` true. One that counts some
// other unit lets a stand-in be built until that unit exists, and an unfinished one
// does not do its job yet, so it counts finished units only (a ruling on PR #271),
// except in RULED_STAND_INS. Platoon builds build no unit, so they are not checked.
function checkZeroCountBoolean(tiers, mediaPath, installs, findings) {
  const games = gamesWithUnits(mediaPath, installs);
  const tally = { checked: 0, unresolved: 0, partial: 0 };
  for (const { tier, file, entry, zeros } of zeroCountEntries(tiers)) {
    const found = tier.unitMap.get(entry.to_build);
    const owns = found ? ownUnitsByGame(file, found, games) : [];
    if (!owns.length) {
      tally.unresolved += zeros.length;
      continue;
    }
    for (const condition of zeros) {
      const counts = countsOwnUnitInGames(condition, owns);
      if (typeof counts === "string") {
        tally[counts]++;
        continue;
      }
      tally.checked++;
      const finding = zeroCountFinding(condition, file, entry.to_build, counts);
      if (finding) {
        findings[finding[0]](
          `${tier.name}/${file} ("${entry.name}")`,
          finding[1]
        );
      }
    }
  }
  findings.note(
    `${tally.checked} zero count(s) in fabber and factory builds checked against ` +
      `the unit their entry builds; ${tally.unresolved} skipped, their unit not ` +
      "found" +
      missing(installs) +
      `; ${tally.partial} skipped, they count only some of the units their key matches`
  );
}

function* countRuleExpressions(tiers) {
  for (const tier of tiers) {
    for (const { file, entry } of tier.builds) {
      const rules = entry.placement_rules?.unit_count_rules;
      for (const rule of Array.isArray(rules) ? rules : []) {
        // build-contract.js reports one that is missing, not a string, or empty.
        const expression = rule?.unit_type_string;
        if (typeof expression === "string" && expression.trim()) {
          yield { tier, file, entry, expression };
        }
      }
    }
  }
}

const allOf = (names) =>
  names.length > 2
    ? `${names.slice(0, -1).join(", ")}, and ${names.at(-1)}`
    : names.join(" and ");

// The engine does not apply a placement rule whose expression matches no unit spec:
// tested on `Ally` rules for the expressions section 7 of docs/ai-engine.md lists, and
// on `Enemy` rules for those in its `Enemy` table, and inferred for other expressions
// of real type names that some spec could match. The engine judges each game on its
// own, and a faction's types match only in a game with its mod, so a rule is judged in
// each game its entry runs in. A game whose unit list cannot be read cannot judge, and
// the note names it.
function checkCountRuleMatches(tiers, mediaPath, installs, findings) {
  const all = gamesWithUnits(mediaPath, installs);
  const games = all.filter(({ units }) => units.length);
  const unread = all.filter(({ units }) => !units.length).map(gameName);
  let checked = 0;
  let skipped = 0;
  for (const { tier, file, entry, expression } of countRuleExpressions(tiers)) {
    const runs = gamesFor(file, tier.unitMap.get(entry.to_build), games);
    if (!runs.length) {
      skipped++;
      continue;
    }
    checked++;
    const misses = runs.filter(
      ({ units }) =>
        !units.some((types) => matchesExpression(expression, types))
    );
    if (misses.length) {
      findings.warn(
        `${tier.name}/${file} ("${entry.name}")`,
        `has a unit_count_rules rule on "${expression}", which matches no unit in ` +
          `${allOf(misses.map(gameName))}, so the rule is not applied there`
      );
    }
  }
  findings.note(
    `${checked} placement rule(s) matched against the units of the games their entry ` +
      `runs in; ${skipped} skipped, no unit list found for any game their entry runs in` +
      missing(installs) +
      (unread.length
        ? `; no unit list read for ${allOf(unread)}, so not judged there`
        : "")
  );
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

const LOCALES = "ui/main/_i18n/locales";
const SHIPPED_LOCALES = path.join(__dirname, "..", "..", LOCALES);

// key -> text, over every file in one language's folder.
function messagesIn(folder) {
  const messages = new Map();
  for (const file of walk(folder).filter((f) => f.endsWith(".json"))) {
    const entries = JSON.parse(
      fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "")
    );
    for (const [key, entry] of Object.entries(entries)) {
      messages.set(key, entry.message);
    }
  }
  return messages;
}

// A file that has the name of one of the game's takes its place.
function checkLocaleFileNames(at, stock, shipped, findings) {
  const stockFiles = fs.readdirSync(stock).map((f) => f.toLowerCase());
  for (const file of fs.readdirSync(shipped)) {
    if (stockFiles.includes(file.toLowerCase())) {
      findings.error(
        `${at}/${file}`,
        "replaces the base game's whole file of that name - rename it"
      );
    }
  }
}

function checkTranslatedKeys(at, game, ours, names, findings) {
  for (const key of ours.keys()) {
    if (!names.includes(key)) {
      findings.error(at, `translates "${key}", which is not a lobby name`);
    } else if (game.has(key)) {
      findings.warn(
        at,
        `translates "${key}", which the base game now does - remove it here`
      );
    }
  }
}

function checkShownNames(at, game, ours, names, findings) {
  const shown = new Map();
  for (const name of names) {
    const text = game.get(name) || ours.get(name);
    if (!text) {
      findings.error(at, `has no translation of "${name}"`);
    } else if (shown.has(text)) {
      findings.error(
        at,
        `shows "${shown.get(text)}" and "${name}" as the same name, "${text}"`
      );
    } else {
      shown.set(text, name);
    }
  }
}

// The game merges the files of every mount in a language's folder, so a file of our own
// adds names to the game's. The game reports none of these faults: a name with no
// translation, and every text in a file of the game's that ours replaces, shows in English.
function checkLobbyNames(
  mediaPath,
  findings,
  shippedRoot = SHIPPED_LOCALES,
  names = lobbyNames()
) {
  const languages = fs.readdirSync(shippedRoot);
  let added = 0;
  for (const language of languages) {
    const at = `${LOCALES}/${language}`;
    const stock = path.join(mediaPath, LOCALES, language);
    const shipped = path.join(shippedRoot, language);
    if (!fs.existsSync(stock)) {
      findings.error(at, "is not one of the base game's languages");
      continue;
    }
    const game = messagesIn(stock);
    const ours = messagesIn(shipped);
    added += ours.size;
    checkLocaleFileNames(at, stock, shipped, findings);
    checkTranslatedKeys(at, game, ours, names, findings);
    checkShownNames(at, game, ours, names, findings);
  }
  findings.note(
    `${names.length} lobby name(s) checked in ${languages.length} language(s); ` +
      `${added} translation(s) come from this mod`
  );
}

function run(findings) {
  const mediaPath = findBaseInstall(process.argv[2]);
  if (!mediaPath) {
    findings.note(
      "SKIPPED - no base game install found. Pass its media folder as an argument " +
        "or set $PA_MEDIA_PATH to run the spec_id, unit-type, map-feature, Commander-builder, " +
        "zero-count, placement-rule, shadow-coverage, and lobby-name checks."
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
  checkZeroCountBoolean(tiers, mediaPath, installs, findings);
  checkCountRuleMatches(tiers, mediaPath, installs, findings);
  checkShadowCoverage(mediaPath, findings);
  checkLobbyNames(mediaPath, findings);
  return `against ${mediaPath}`;
}

module.exports = {
  checkCountRuleMatches,
  checkLobbyNames,
  checkPlacementFeatures,
  checkSpecIds,
  checkShadowCoverage,
  checkThreatenedFabberBuilds,
  checkZeroCountBoolean,
  collectUnitTypeTokens,
  run,
};

if (require.main === module) {
  runAsScript("ai-base-install", run);
}
