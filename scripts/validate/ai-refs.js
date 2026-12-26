"use strict";

// Cross-reference check for pa/ai_queller/**.
//
// Nothing in this data is typed. `to_build`, `builders`, the unit-map key a
// CanFindPlaceToBuild condition names, a platoon template name and a personality tag
// are all plain strings that the engine looks up at load and quietly drops when they
// miss. A rename applied to one file and not another therefore produces no error, no
// log line a player would see, and no visible symptom beyond the AI never taking that
// build - which is indistinguishable from the build's conditions not being met.
//
// A July 2026 sweep found seven such breaks in this repo, all of them years old and
// all still present in the base game's frozen snapshot. This is that sweep, automated.

const {
  conditionsOf,
  declaredTags,
  loadTiers,
  runAsScript,
} = require("../lib/ai-data.js");

// Conditions whose string0 is a unit map key rather than free text. Verified by
// resolving all 1,906 occurrences against the maps; both name a unit the AI is about
// to try to place or pay for, so a miss silently disables the build that used it.
const UNIT_MAP_CONDITIONS = new Set([
  "CanAffordPotentialDrain",
  "CanFindPlaceToBuild",
]);

// `to_build` addresses two different namespaces depending on what the entry does: a
// platoon-forming task builds a platoon *template*, everything else builds a *unit*.
// AreaBuild is the exception that proves it - it sits on fabber entries and names a
// unit map key. Rather than encode a task_type -> namespace table that would need
// maintaining, accept a hit in either namespace: the failure being caught here is a
// name that resolves in neither.
function resolvesToBuild(tier, name) {
  return tier.unitMap.has(name) || tier.templates.has(name);
}

// The three namespaces a single build entry reaches into, one function each. They share
// nothing but the entry they are looking at, and each one is the whole answer to "what
// does this field have to resolve against".
function checkToBuild(tier, at, name, entry, findings) {
  if (
    typeof entry.to_build === "string" &&
    !resolvesToBuild(tier, entry.to_build)
  ) {
    findings.error(
      at,
      `"${name}" builds "${entry.to_build}", which is neither a unit map key nor ` +
        `a platoon template in ${tier.name}`
    );
  }
}

function checkBuilders(tier, at, name, entry, findings) {
  const builders = Array.isArray(entry.builders)
    ? entry.builders
    : [entry.builders];
  for (const builder of builders) {
    if (typeof builder === "string" && !tier.unitMap.has(builder)) {
      findings.error(
        at,
        `"${name}" names builder "${builder}", which is not in ${tier.name}'s unit maps`
      );
    }
  }
}

// A condition copied from another entry still resolves, but asks about that entry's unit.
// With no `to_build`, or with one that names a platoon template, there is no unit to
// compare it with.
function checkConditionTargets(tier, at, name, entry, findings) {
  const buildsUnit = tier.unitMap.has(entry.to_build);
  for (const condition of conditionsOf(entry)) {
    if (
      !UNIT_MAP_CONDITIONS.has(condition.test_type) ||
      typeof condition.string0 !== "string"
    ) {
      continue;
    }
    const has = `"${name}" has ${condition.test_type} naming "${condition.string0}", `;
    if (!tier.unitMap.has(condition.string0)) {
      findings.error(at, `${has}which is not in ${tier.name}'s unit maps`);
    } else if (buildsUnit && condition.string0 !== entry.to_build) {
      findings.error(at, `${has}but builds "${entry.to_build}"`);
    }
  }
}

function checkTierReferences(tier, findings) {
  for (const { file, entry } of tier.builds) {
    const at = `${tier.name}/${file}`;
    const name = entry.name || "(unnamed)";
    checkToBuild(tier, at, name, entry, findings);
    checkBuilders(tier, at, name, entry, findings);
    checkConditionTargets(tier, at, name, entry, findings);
  }
}

// Two entries in one file sharing a name is what the Stoke break looked like: the
// entry itself is fine, but GW-AI-Overhaul addresses build entries by name, so a
// descriptor aimed at one silently hits both.
function checkDuplicateNames(tier, findings) {
  const perFile = new Map();
  const perTier = new Map();
  const collisions = [];

  for (const { file, entry } of tier.builds) {
    if (typeof entry.name !== "string") {
      continue;
    }
    const fileKey = `${file}\0${entry.name}`;
    if (perFile.has(fileKey)) {
      findings.error(
        `${tier.name}/${file}`,
        `two build entries are both named "${entry.name}"`
      );
    }
    perFile.set(fileKey, true);

    const previous = perTier.get(entry.name);
    if (previous && previous !== file) {
      collisions.push(`${entry.name} (${previous} + ${file})`);
    } else {
      perTier.set(entry.name, file);
    }
  }
  return collisions;
}

// The tags the data gates on have to be declared by some personality, or the gate is
// dead: a positive HasPersonalityTag test for an undeclared tag is never true, and a
// negative one is unconditionally true. `declaredTags` reads new_game.js by pattern
// rather than by executing it - the file expects PA's runtime globals - and lives in
// lib/ because the inventory generator reports the same declarations.
// tag -> the first place it is tested, which is the location a finding points at.
function collectTagUses(tiers) {
  const used = new Map();
  for (const tier of tiers) {
    for (const { file, entry } of tier.builds) {
      for (const condition of conditionsOf(entry)) {
        if (
          condition.test_type === "HasPersonalityTag" &&
          condition.string0 &&
          !used.has(condition.string0)
        ) {
          used.set(condition.string0, `${tier.name}/${file}`);
        }
      }
    }
  }
  return used;
}

function checkPersonalityTags(tiers, findings) {
  const declared = declaredTags();
  if (!declared.size) {
    findings.error(
      "ui/mods/com.pa.quitch.qquellerai/new_game.js",
      "no personality_tags found - the extraction pattern needs updating"
    );
    return 0;
  }
  const used = collectTagUses(tiers);
  for (const [tag, at] of used) {
    if (!declared.has(tag)) {
      findings.error(
        at,
        `HasPersonalityTag tests for "${tag}", which no personality in ` +
          `new_game.js declares - positive tests for it can never pass`
      );
    }
  }
  return used.size;
}

// The unit_maps files are duplicated verbatim in every tier, with no mechanism keeping
// them in step. Asserting they stay identical is cheaper than discovering later that
// one tier's copy drifted.
function checkUnitMapParity(tiers, findings) {
  if (tiers.length < 2) {
    return;
  }
  const signature = (tier) =>
    JSON.stringify(
      [...tier.unitMap.entries()]
        .map(([key, { entry }]) => [key, entry])
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    );
  const [reference, ...rest] = tiers;
  const expected = signature(reference);
  for (const tier of rest) {
    if (signature(tier) !== expected) {
      const keys = new Set([
        ...reference.unitMap.keys(),
        ...tier.unitMap.keys(),
      ]);
      const differing = [...keys].filter(
        (k) =>
          JSON.stringify(reference.unitMap.get(k)?.entry) !==
          JSON.stringify(tier.unitMap.get(k)?.entry)
      );
      findings.error(
        `${tier.name}/unit_maps`,
        `differs from ${reference.name}/unit_maps in ${differing.length} ` +
          `entry/entries: ${differing.slice(0, 5).join(", ")}` +
          (differing.length > 5 ? ", ..." : "")
      );
    }
  }
}

function run(findings) {
  const tiers = loadTiers();
  const collisions = [];

  for (const tier of tiers) {
    checkTierReferences(tier, findings);
    collisions.push(...checkDuplicateNames(tier, findings));
  }
  const tagCount = checkPersonalityTags(tiers, findings);
  checkUnitMapParity(tiers, findings);

  // Reported once with a count rather than one per site: this is a known, deliberate
  // consequence of keeping the legion/ and mla/ trees parallel, and 50-odd warnings a
  // run would train everyone to stop reading them. It stays reported because
  // GW-AI-Overhaul can address entries by name.
  if (collisions.length) {
    findings.warn(
      "pa/ai_queller",
      `${collisions.length} build-entry name(s) are used by two entries in the same ` +
        `tier, in different files - eg ${collisions.slice(0, 3).join("; ")}`
    );
  }

  const templates = tiers.reduce((n, t) => n + t.templates.size, 0);
  const unitMapKeys = tiers.reduce((n, t) => n + t.unitMap.size, 0);
  return `${unitMapKeys} unit map keys, ${templates} templates, ${tagCount} personality tags`;
}

module.exports = { checkConditionTargets, run };

if (require.main === module) {
  runAsScript("ai-refs", run);
}
