"use strict";

// The prose half of the engine vocabulary: what each whitelist governs, and what the
// individual values mean where that is actually documented somewhere.
//
// Kept apart from scripts/refresh-engine-vocabulary.js because the two halves have
// different provenance and different reasons to change. That script extracts *which
// values exist* from the engine binary and the base game's data - facts, regenerated
// after a PA patch. This file records *what they mean* - curated prose that only
// changes when someone learns something new.
//
// SOURCING RULE, and the reason this file is worth trusting: nothing here is inferred
// from a value's name. A note exists only where a cited source says it, and the source
// is named per category in `sources`. A value with no documented meaning gets no note
// rather than a plausible guess - the tables still carry its usage count in the base
// game's AI, which is a fact derived from the data.
//
// Primary source is the palobby wiki, archived 2021-09-05:
//   https://wiki.palobby.com/wiki/Planetary_Annihilation_AI_Build_Conditions (oldid 3483)
// Its sibling page, .../Planetary_Annihilation_AI_Build_Specs, was unreachable when this
// was compiled (HTTP 500), which is why the build-spec-side categories below carry
// structural notes rather than per-value prose. It was back on 2026-12-01 (oldid 3485)
// and gave the base sort and placement type notes; it has no per-value prose for task
// types or squads.

const {
  LABS_ONLY,
  NOT_IN_REFERENCE,
  TEST_TYPE_REFERENCE,
} = require("./condition-reference.js");

// Section headings the wiki files each build condition under. Reproduced because "which
// part of the AI does this ask about" is most of what a reader needs, and the engine's
// own string table has no such grouping.
const TEST_TYPE_GROUPS = {
  Personality: ["HasPersonalityTag"],
  Economy: [
    "PotentialEnergyEfficiency",
    "PotentialMetalEfficiency",
    "CurrentEnergyEfficiency",
    "CurrentMetalEfficiency",
    "DesireMetal",
    "DesireEnergy",
    "MetalStorageFrac",
    "EnergyStorageFrac",
    "MetalStorageToProductionRatio",
    "EnergyStorageToProductionRatio",
    "HaveEcoForAdvanced",
  ],
  "Unit ratios and counts": [
    "UnitRatio",
    "UnitRatioOnPlanet",
    "UnitPoolRatio",
    "UnitCount",
    "UnitCountOnPlanet",
    "UnitPoolCount",
    "UnitCountPerPlanetRadius",
    "AlliedUnitCountOnPlanet",
    "UnitCountInCelestialTransit",
    "UnitCountInBase",
    "UnitCountAroundBase",
  ],
  Presence: [
    "AloneOnPlanet",
    "EnemyPresenceOnPlanet",
    "EnemySurfacePresenceOnPlanet",
    "EnemyAirPresenceOnPlanet",
    "EnemyOrbitalPresenceOnPlanet",
    "HaveFullPlanetIntel",
    "PlanetWithoutPresence",
    "SafePlanetWithoutPresence",
    "PlanetOrGasGiantWithoutPresence",
    "SafePlanetOrGasGiantWithoutPresence",
    "PlanetWithoutFabberWithTeleporter",
    "PresenceOnOtherPlanet",
  ],
  Commander: [
    "WantCommanderOffPlanet",
    "WantCommanderOffPlanetByTeleporter",
    "NoWhereToRun",
  ],
  Planets: [
    "PlanetHasUseablePlanetWeapon",
    "PlanetCanBeUsedAsKineticWeapon",
    "HaveThrustToMovePlanet",
    "PlanetCount",
    "SpawnablePlanetCount",
    "PlanetIsGasGiant",
    "PlanetIsMainEcoBase",
    "PlanetIsRespawnable",
  ],
  Metal: [
    "UnableToExpand",
    "BaseHasEmptyMetalSpotForBasic",
    "BaseHasEmptyMetalSpotForAdvanced",
    "CanFindMetalSpotToBuildBasic",
    "CanFindMetalSpotToBuildAdvanced",
    "AllMetalSpotsFull",
  ],
  Catalysts: ["CanFindControlPointToBuild"],
  Bases: [
    "IsMainBase",
    "BaseThreatened",
    "DistFromMainBase",
    "DistFromNearestEnemyThreat",
  ],
  Building: [
    "CanAffordPotentialDrain",
    "CanAffordBuildDemand",
    "CanFindPlaceToBuild",
    "CanDeployLandFromBase",
    "CanDeployNavalFromBase",
  ],
  Factories: [
    "FactoryHasOpenSlot",
    "FactorySlotsEmpty",
    "NeedBasicLandFactory",
    "NeedAdvancedLandFactory",
    "NeedBasicVehicleFactory",
    "NeedAdvancedVehicleFactory",
    "NeedBasicBotFactory",
    "NeedAdvancedBotFactory",
    "NeedBasicAirFactory",
    "NeedAdvancedAirFactory",
    "NeedBasicNavalFactory",
    "NeedAdvancedNavalFactory",
    "NeedOrbitalLauncher",
    "NeedOrbitalFactory",
  ],
  Fabbers: [
    "NeedBasicVehicleFabber",
    "NeedAdvancedVehicleFabber",
    "NeedBasicBotFabber",
    "NeedAdvancedBotFabber",
    "NeedBasicAirFabber",
    "NeedAdvancedAirFabber",
    "MetMinBasicFabberCount",
    "MetMinAdvancedFabberCount",
  ],
  "Strategic assistance": [
    "OtherPlanetNeedsReconAssistance",
    "OtherPlanetNeedsLandUnitAssistance",
    "OtherPlanetNeedsOrbitalUnitAssistance",
    "OtherPlanetCanReceiveLandUnitAssistance",
    "OtherPlanetCanProvideLandUnitAssistance",
    "CanProvideLandUnitAssistance",
    "ThisPlanetNeedsLandUnitAssistance",
    "ThisPlanetNeedsReconAssistance",
    "ThisPlanetNeedsOrbitalUnitAssistance",
  ],
  Threats: [
    "GravWellThreat",
    "SystemThreat",
    "PlanetThreat",
    "BaseThreat",
    "FocusTargetThreat",
    "PlanetHighestEnemyArmyThreat",
  ],
  "Threat ratios": [
    "GravWellToPlanetThreatRatio",
    "SystemToPlanetThreatRatio",
    "PlanetThreatRatio",
    "BaseThreatRatio",
    "FocusTargetThreatRatio",
    "PlanetHighestEnemyArmyThreatRatio",
  ],
  "Threat vision": ["HaveSeenEnemyUnits", "HaveHadANukeEvent"],
  "Attacks (neural network)": [
    "CanAttackWithPoolUnitsLand",
    "CanAttackWithPoolUnitsBomber",
    "CanAttackWithPoolUnitsFighter",
  ],
  "Attacks (direct)": ["CanAttackWithPoolUnits"],
  Assistance: ["CanProvideAirSupportWithPoolUnits", "OnTaskType"],
};

// The conditions that name an influence type: `string0` on all of them, and `string1`
// as well on the ratio forms. The usage tally and the schema check both read these, so
// the document's counts and the validator's whitelist cover the same fields.
const THREAT_RATIO_TESTS = new Set(TEST_TYPE_GROUPS["Threat ratios"]);
const THREAT_TESTS = new Set([
  ...TEST_TYPE_GROUPS.Threats,
  ...THREAT_RATIO_TESTS,
]);

const THREAT_NOTE =
  "`string0` is an influence type, `compare0` a comparison and `value0` a number.";
const NEURAL_ATTACK_NOTE =
  "Neural-network backed. The wiki calls `string0` the friendly world layer and " +
  "`string1` the enemy world layer, and documents `string2` as an optional target " +
  "layer that defaults to the friendly layer; it says max weapon range comes from " +
  "the target layer, and search range is 50% of the platoon radius plus max weapon " +
  "range. The dev team's reference below gives what the engine does with them.";

// What `--ai-debug` prints for each unit at game start, and the rules behind it per the
// PA dev team's answer of 2026-12-16 - see docs/ai-engine.md, "What the influence types
// score".
const health = (types) =>
  "The unit's `max_health`, for a unit whose types match " +
  types +
  " A unit can score on more than one of the health types - see " +
  "[health types](ai-engine.md#health-types).";
const DAMAGE_NOTE =
  "Damage per second against that kind of target: see [how a weapon's damage is " +
  "scored](ai-engine.md#how-a-weapons-damage-is-scored). A structure with `Artillery`, `Tactical`, `Nuke` or `NukeDefense` " +
  "adds its weapon damage only if it is `Artillery & Basic` or `Tactical`.";
const COUNT_NOTE = "A count, not a strength.";

const OWN_DESTINATION =
  "Picks its own destination after the platoon forms, and logs nothing when it finds " +
  "none: see [where three platoon tasks " +
  "go](ai-engine.md#where-three-platoon-tasks-go).";
const ORBITAL_AWAY =
  "What games showed is under [orbital units sent to another " +
  "planet](ai-engine.md#orbital-units-sent-to-another-planet).";
const ORBITAL_ATTACK =
  "On a planet with ground, finds a target only while the base there has a land rally point, " +
  "which needs a unit or structure with economic value near it (Reported, dev team): see " +
  "[orbital units sent to another planet](ai-engine.md#orbital-units-sent-to-another-planet).";

const PLANET_TASK =
  "Pair it with the test that has the same rules: see [which planet, and which " +
  "test fits which task](ai-engine.md#which-planet-and-which-test-fits-which-task).";

const NOTES = {
  test_type: {
    HasPersonalityTag:
      "True when the personality declares the tag in `string0`. The wiki names the " +
      "parameter `string8`, which is a typo - the engine, the base game and this repo " +
      "all use `string0`.",
    CanAffordPotentialDrain:
      "`string0` names the unit whose drain is being tested, as a unit map key.",
    CanAffordBuildDemand:
      "Based on the build arm with tool type `TOOL_BuildArm`.",
    UnitRatio:
      "Ratio of `unit_type_string0` to `unit_type_string1`. Includes partially built units.",
    UnitRatioOnPlanet:
      "Ratio of `unit_type_string0` to `unit_type_string1`. Includes partially built units.",
    UnitCountInBase:
      "Per the PA dev team: uses only `unit_type_string0`, `compare0` and `value0`. " +
      "The wiki documents `value1` as an optional alliance, but this condition never " +
      "reads it, so setting it does nothing. Counts every unit matching " +
      "`unit_type_string0` within the base's outer radius of the base's location, " +
      "mobile units included, not only structures. It counts the AI's own and " +
      "allied units and never enemy or neutral ones. " +
      "A unit counts if it is visible, a ghost or a radar blip, which " +
      "is in practice always true of own and allied units. Counting stops once it " +
      "passes `value0`, without changing the result. False outright if the platoon " +
      "has no base to measure from.",
    AloneOnPlanet:
      "Checks armies on the planet using land, naval and air only - subs, orbital, " +
      "economy, nuke, anti-nuke and anti-planet units do not count towards it.",
    PlanetIsRespawnable:
      "A planet in a system spec carries a `respawn` flag. The stock system editor " +
      "sets it on every asteroid of an asteroid belt, with `start_destroyed` and " +
      "spawn delays beside it, and on a planet given the asteroid biome. In the maps " +
      "the game ships, every planet with the flag is an asteroid, though some " +
      "asteroid-biome planets do not have it, and a map maker can set it on any " +
      "planet.",
    PlanetIsMainEcoBase:
      "Per the PA dev team: true on at most one planet per AI, the one where the sum " +
      "of the AI's own `Economy` and `EconomyProduction` influence is highest. " +
      "Re-evaluated on every AI update across the AI's planets that have terrain, so " +
      "gas giants are skipped. Only a strictly higher sum takes it, so on an exact " +
      "tie the planet earlier in the AI's planet list keeps it. False on every " +
      "planet while no planet's sum is above zero - and because the Commander adds " +
      "to neither type, that includes the home planet before the first other economy " +
      "unit exists. Not tied to where the Commander or the factories are.",
    AllMetalSpotsFull:
      "A planet-wide check of the main base, whatever its status, and of every " +
      "other base that is Active.",
    DistFromNearestEnemyThreat:
      "Based on economy influence, so per the wiki it may not be a good threat indicator.",
    MetMinBasicFabberCount:
      "Uses `min_basic_fabbers * fabber_alone_on_planet_mod` from the personality.",
    MetMinAdvancedFabberCount:
      "Uses `min_advanced_fabbers * fabber_alone_on_planet_mod` from the personality.",
    GravWellThreat: THREAT_NOTE,
    SystemThreat: THREAT_NOTE,
    PlanetThreat: THREAT_NOTE,
    BaseThreat:
      THREAT_NOTE +
      " Per the PA dev team: sums the AI's remembered hostile threat of that type " +
      "around one base - for a platoon build, the planet's main base. The area is a " +
      "circle on the base centre at the base's outer radius, a little larger than " +
      "the base, and an enemy counts, at its full value, when its reach circle " +
      "overlaps that circle, so a unit standing outside the base whose weapons reach " +
      "it counts. One reach serves every type, health and `Economy` included: the " +
      "unit's longest weapon range, or a fixed 5 for some units - see " +
      "[reach](ai-engine.md#reach). " +
      "It reads what the AI remembers, not only what is there now - see " +
      "[threat memory](ai-engine.md#threat-memory).",
    FocusTargetThreat: THREAT_NOTE,
    PlanetHighestEnemyArmyThreat: THREAT_NOTE,
    CanAttackWithPoolUnitsLand: NEURAL_ATTACK_NOTE,
    CanAttackWithPoolUnitsBomber: NEURAL_ATTACK_NOTE,
    CanAttackWithPoolUnitsFighter: NEURAL_ATTACK_NOTE,
    CanAttackWithPoolUnits:
      "`string0` filters targets, not the pool units: a spot counts only where a " +
      "known enemy unit on that layer is present and not reported clear, so " +
      "`WL_Orbital` waits for a known enemy orbital unit of any kind. The pool units " +
      "come from the platoon template. `boolean` use naval rally point. Bypasses the " +
      "neural network the `...Land`/`...Bomber`/`...Fighter` variants go through.",
  },
  influence_type: {
    Land: health(
      "`Mobile & Land`, `Structure & Teleporter`, or `Structure & Defense` with none " +
        "of `Artillery & Advanced`, `Tactical`, `Nuke`, `NukeDefense` and `Orbital`. " +
        "A ground or sea structure scores on no other health type, so a torpedo " +
        "launcher scores here, and one with neither `Defense` nor `Teleporter`, such " +
        "as a factory, has no health value."
    ),
    Air: health("`Mobile & Air`."),
    Naval: health("`(Mobile & Naval) - Sub`."),
    Sub: health("`Mobile & Sub`."),
    Orbital: health(
      "`Mobile & Orbital` or `(Orbital & Structure) - Land`, or for a unit cannon: " +
        "a unit with `Factory`, `Artillery` and `Advanced`."
    ),
    AntiSurface:
      DAMAGE_NOTE +
      " So an advanced Artillery structure adds nothing here, only its `Artillery` " +
      "mark. A mobile unit also adds 1 for each build arm that can reclaim units, " +
      "with or without the `Fabber` type; a Commander's arms are skipped.",
    AntiAir: DAMAGE_NOTE,
    AntiSub: DAMAGE_NOTE,
    AntiOrbital: DAMAGE_NOTE,
    Artillery:
      "1 for each Artillery or Tactical structure with a weapon, and 0 for every mobile unit, " +
      "mobile artillery included: a count, not a strength. The engine never reads " +
      "this type itself. Only AI files that name it use it.",
    Nuke:
      "1 for a unit with the `Nuke` type and at least one weapon, and 0 otherwise. " +
      COUNT_NOTE +
      " The weapons of such a unit add no damage and no reach.",
    AntiNuke:
      "1 for a unit with the `NukeDefense` type and at least one weapon, unless it " +
      "also has `Nuke`, and 0 otherwise. " +
      COUNT_NOTE +
      " The weapons of such a unit add no damage and no reach.",
    AntiPlanet:
      "1 for each of the unit's weapons whose first ammo has a " +
      "`planet_impact_spec`, whatever the unit's types. " +
      COUNT_NOTE,
    Commander:
      "A fixed 100000 for each unit with the `Commander` type, and 0 for everything " +
      "else. `PlanetThreat` can use it to ask where the enemy Commander is: see the note " +
      "on that test.",
    Economy:
      "For a unit that is not a Commander: a build arm adds its metal demand times 20 " +
      "with the `Fabber` type and times 10 without, doubled for a unit cannon; " +
      "production adds the larger of the metal times 25 and the energy divided by " +
      "100; and a unit with either adds its build cost divided by 100. One of these " +
      "types then replaces the sum: `Teleporter` 100; `ControlModule`, " +
      "`PlanetEngine` or `Structure & Advanced & SelfDestruct` 15000; `Transport` 10; " +
      "`Recon` or `Scout` 5 with `Basic` and 10 without. The Commander's build arm " +
      "and resource production are skipped, so this can be zero on a planet the " +
      "Commander stands on. See [economy types](ai-engine.md#economy-types).",
    EconomyProduction:
      "Scores only non-mobile resource producers - extractors, generators and other " +
      "producing structures: the larger of the metal times 25 and the energy divided " +
      "by 100. The Commander is skipped. A planet with only mobile " +
      "producers can have `Economy` above zero while this stays at zero.",
  },
  task_type: {
    Artillery:
      "Exactly one unit in each platoon. See [`Artillery`](ai-engine.md#artillery).",
    GiveUp:
      "Exactly one unit in each platoon, and it destroys itself. See " +
      "[`GiveUp`](ai-engine.md#giveup).",
    LandAttack:
      "Picks its own destination: see [how a land attack chooses where to " +
      "go](ai-engine.md#how-a-land-attack-chooses-where-to-go).",
    None:
      "Don't use it on a platoon build: the platoon gets no task, its units stand " +
      "where they are, and they never come back to the pool.",
    Nuke: "See [how a nuke picks its target](ai-engine.md#how-a-nuke-picks-its-target).",
    OrbitalFabberMoveToPlanet: PLANET_TASK,
    OrbitalFabberMoveToSafePlanet: PLANET_TASK,
    Patrol:
      "**Broken:** This task is currently broken for ground, naval, and hover units, " +
      "and should not be used for them.",
    OrbitalRecon:
      "Watches the AI's own bases first, not the enemy. See " +
      "[`OrbitalRecon`](ai-engine.md#orbitalrecon).",
    Scout:
      "One unit in each platoon: it moves and sees as one group. See " +
      "[`Scout`](ai-engine.md#scout).",
    TransportToPlanet: PLANET_TASK,
    TransportToSafePlanet: PLANET_TASK,
    AreaBuild:
      "Only for buildings that need a metal or energy spot: one fabber builds on " +
      "every open spot of a base that it can reach. With any other building it does " +
      "nothing. See [`AreaBuild` and the advanced " +
      "extractor](ai-engine.md#areabuild-and-the-advanced-extractor).",
    NavalAttack: OWN_DESTINATION,
    OrbitalFighterAttack: ORBITAL_ATTACK,
    OrbitalLaserAttack: ORBITAL_ATTACK,
    TeleportFabberToPlanet:
      "Name only builders that can use a teleporter, so no aircraft: see " +
      "[settling another planet](ai-engine.md#settling-another-planet).",
    TeleportLandToPlanet: OWN_DESTINATION,
    TransferOrbitalToPlanet: ORBITAL_AWAY,
    TransferReconToPlanet: ORBITAL_AWAY,
    UnitCannon: OWN_DESTINATION,
  },
  base_sort: {
    FromMainBase:
      "The default. Per the PA dev team: the main base first, then the rest nearest " +
      "to it, not the main base alone.",
    FromPerimeter:
      "Furthest from the main base. Per the PA dev team, a bug: it sorts " +
      "furthest-first only if it is the first sorting entry for that fabber, and " +
      "otherwise inherits the previous entry's order.",
    FromBuilder:
      "Closest to the builder. Per the PA dev team: ties have no fixed order.",
  },
  placement_type: {
    FromBaseCenter: "The default.",
  },
  world_layer: {
    WL_AnyLand:
      "Not in the binary's layer run. Listed by the PA dev team's reference, and " +
      "used by the base game's unit specs, though not by its AI data.",
    WL_DeepWater:
      "Not in the binary's layer run. Listed by the PA dev team's reference, and " +
      "used by the base game's unit specs, though not by its AI data.",
    WL_Underwater:
      "Not in the binary's layer run. Listed by the PA dev team's reference, and " +
      "used by the base game's unit specs, though not by its AI data.",
    WL_Structure:
      "Not in the binary's layer run. Listed by the PA dev team's reference only: " +
      "no base game file uses it, and it is untested in an AI condition.",
  },
  condition_key: {
    debug:
      "With the build entry's own `debug` also true, the server log prints the " +
      "condition's result at every check, under `--ai-log` and `--ai-debug` together. `validate:schema` " +
      "rejects a shipped `true`.",
  },
  build_spec_key: {
    debug:
      "With `--ai-log`, prints why the entry failed: a count that is used " +
      "up, or the condition that failed, which needs no `debug` of its own " +
      "for that. Conditions that have one also print their result at every " +
      "check, under `--ai-debug` as well. `validate:schema` rejects a shipped " +
      "`true`.",
    max_num_assisters:
      "The most fabbers that may assist the item. `0` or less, or omitted: the " +
      "item is never assisted, unless `min_num_assisters` is above `0`, which " +
      "raises it. See [assisters](ai-engine.md#assisters).",
    min_num_assisters:
      "While the item has fewer assisters than this, a fabber that looks for " +
      "someone to assist ranks it `1000` higher, and other fabbers skip " +
      "builds of the same or a lower priority. The item's own turn in the " +
      "list does not change. `0` or omitted: neither. A lower " +
      "`max_num_assisters` is raised to it. See " +
      "[assisters](ai-engine.md#assisters).",
    target_layers:
      "World layers a platoon's weapons may target; it narrows what the weapons " +
      "can hit and never widens it. Without it, one unit that can hit the seabed " +
      "makes its whole land platoon look for seabed targets. Builds 124756 " +
      "and 124762 apply it, and builds 124731 and 124749 ignore it. See " +
      "[`target_layers`](ai-engine.md#target_layers).",
  },
  alliance: {
    Ally: "The AI's own units and its allies' units. `Allied` is not accepted.",
    Enemy: "`Hostile` is not accepted.",
  },
  compare: {
    "<": "Less than.",
    "<=": "Less than or equal to.",
    ">": "Greater than.",
    ">=": "Greater than or equal to.",
    "==": "Equal to.",
    "!=": "Not equal to.",
  },
};

// One entry per whitelist. `fields` is the whole point of the document: which JSON keys
// the whitelist actually governs.
const CATEGORIES = [
  {
    key: "test_type",
    title: "Build condition types",
    fields: ["`build_list[].build_conditions[][].test_type`"],
    summary:
      "The question a single build condition asks. Conditions within a group are " +
      "AND'd and the groups are OR'd, so a build fires when any one group is fully " +
      "satisfied.",
    grouped: TEST_TYPE_GROUPS,
    extra:
      "Evaluation cadence, per the wiki: every 2 seconds for every base by default. " +
      "Some conditions are real time (every tick), some planet wide (once per planet) " +
      "and some system fixed (evaluated once at start). The Evaluated column gives the " +
      "PA dev team's per-test reading, which has two kinds and no evaluated-once kind: " +
      "recomputed every tick, or reused for two seconds of game time - see " +
      "[how conditions are evaluated](ai-engine.md#how-conditions-are-evaluated). Per " +
      "the same reference, names are matched case-insensitively and no test has an " +
      "alias.",
    // Only said when the extracted whitelist holds one of those tests, which depends on
    // the build the refresh ran against.
    extraFor: (entry) => {
      const present = NOT_IN_REFERENCE.filter((name) =>
        entry.values.includes(name)
      );
      if (!present.length) {
        return "";
      }
      return (
        "The reference does not describe " +
        present.map((name) => "`" + name + "`").join(", ") +
        ", which sit under Ungrouped. They are the energy-spot counterparts of the " +
        "metal-spot tests, each reading only `boolean`, and came with build 124743. " +
        "Their Evaluated cells are read from the engine source of builds 124756 and " +
        "124762. " +
        "On an older build a condition that uses one never passes."
      );
    },
    source:
      "palobby wiki, AI Build Conditions (oldid 3483); the `CanAttackWithPoolUnits` " +
      'layer per the PA dev team after testing: "The layer is only a target filter" ' +
      'and "WL_Orbital waits for a known enemy orbital unit of any kind" ' +
      "([first statement](https://discord.com/channels/467998465004273674/1493674807902994463/1575582393476059207); " +
      "[follow-up](https://discord.com/channels/467998465004273674/1493674807902994463/1575620930254676122)); " +
      "`BaseThreat`, `UnitCountInBase` and `PlanetIsMainEcoBase` per the PA dev team, " +
      "reading the engine source (2026-12-01); the `respawn` flag per " +
      "`ui/main/game/system_editor/system_editor.js` and the maps in " +
      "`ui/main/shared/systems`; the Reads and Evaluated columns and " +
      "every **Reference:** note per the PA dev team's build-condition reference, read " +
      "from the engine's main branch (2026-12-01), except the notes on " +
      "`PlanetHasUseablePlanetWeapon`, `PlanetCanBeUsedAsKineticWeapon`, " +
      "`HaveThrustToMovePlanet` and `NoWhereToRun`, " +
      "which are worded from the dev team's answers of the same day " +
      "to further questions; the last sentence on `PlanetCanBeUsedAsKineticWeapon`, " +
      "on a destroyed body, is from the reference; all of these notes were checked, and " +
      "many corrected, against the engine source of builds 124756 and 124762 (2026-12-30)",
  },
  {
    key: "condition_key",
    title: "Build condition keys",
    fields: ["`build_list[].build_conditions[][].*`"],
    summary:
      "Every key the engine reads from a condition object. Which of them a given " +
      "condition uses depends on its `test_type` - see the Reads column above.",
    source:
      "engine string table; `debug` per the PA dev team's build-condition reference " +
      "(2026-12-01), and seen working on the labs build 124743 the same day",
  },
  {
    key: "build_spec_key",
    title: "Build spec keys",
    fields: ["`build_list[].*`"],
    summary: "Every key the engine reads from a build list entry.",
    source:
      "engine string table, plus the base game's own AI data; `debug` per the PA " +
      "dev team's build-condition reference (2026-12-01), and seen working on the " +
      "labs build 124743 the same day; `target_layers` per the PA dev team's change " +
      "#1952 (2026-12-07), and seen ignored on the public release 124731 and the labs " +
      "build 124749 the same day; `max_num_assisters` and `min_num_assisters` per " +
      "the PA dev team's reading of `main` (2026-12-11), checked and corrected against the " +
      "engine source of builds 124756 and 124762 (2026-12-30), not tested",
  },
  {
    key: "task_type",
    title: "Task types",
    fields: ["`build_list[].task_type`"],
    summary:
      "What the thing being built is then told to do. In `platoon_builds`, `to_build` " +
      "names a platoon template; in `fabber_builds` and `factory_builds` it names a " +
      "unit map key, whatever the task.",
    extra:
      "The PA dev team's build-condition reference (2026-12-01) lists the task names " +
      "`OnTaskType` accepts: this table's values plus `Commander`, which the dev team " +
      "confirmed the public release accepts. `Commander` is not in the binary's run. " +
      "The engine reads a build entry's `task_type` with the same list, so it would " +
      "accept `Commander` there too (read in the source of builds 124756 and " +
      "124762), but every Commander gets that task without an entry. So it is " +
      "not in this whitelist; `validate:schema` accepts it as the argument of " +
      "`OnTaskType` only.",
    source:
      "engine string table (the wiki's AI Build Specs page, oldid 3485, has no " +
      "per-value prose for these); the notes on `AreaBuild`, `NavalAttack`, " +
      "`TeleportLandToPlanet`, and `UnitCannon` per the PA dev team's reading of build " +
      "124757 (2026-12-24); the notes on the orbital attack and transfer tasks and on " +
      "`TeleportFabberToPlanet` point to what games on that build showed " +
      "(2026-12-24 and 2026-12-25); the others per the source of builds 124756 and " +
      "124762 (2026-12-30 and 2026-12-31)",
  },
  {
    key: "base_sort",
    title: "Base sort modes",
    fields: ["`build_list[].base_sort`"],
    summary:
      "The order in which a fabber build takes the planet's bases. The wiki lists it " +
      "under fabber build specs only, and factory and platoon builds ignore it - see " +
      "[which base an item is measured against](ai-engine.md#which-base-an-item-is-measured-against).",
    shareNote:
      "The engine keeps base sort modes and placement types in a single run of " +
      "adjacent strings, so the extraction cannot tell which values belong to which " +
      "field. The wiki does: it lists `FromMainBase`, `FromPerimeter` and " +
      "`FromBuilder` under `base_sort` and the other four under `placement_type`, " +
      "and the base game's own data uses each value only in its own field. The " +
      "whitelists are split that way, and the refresh fails if the run or the base " +
      "game's data stops agreeing. Per the PA dev team's reference, the engine reads " +
      "an unknown `base_sort` as `FromMainBase` and says nothing.",
    source:
      "engine string table; meanings per the palobby wiki, AI Build Specs (oldid " +
      "3485), and the PA dev team, reading the engine source (2026-12-01)",
  },
  {
    key: "placement_type",
    title: "Placement types",
    fields: ["`build_list[].placement_rules.placement_type`"],
    summary:
      "What the candidate build sites are ordered from, together with the " +
      "builder's own place, which weighs three times more. The build is " +
      "always placed in the base that passed; with `FromMainBaseCenter` or " +
      "`FromMainBasePerimeter` the sites are still inside that base. The two " +
      "`Perimeter` values prefer sites farther from the centre. An unknown " +
      "value gives the default and logs nothing. See [how a site is " +
      "chosen](ai-engine.md#how-a-site-is-chosen).",
    shareNote:
      "Shares its string run with base sort modes, and is split from them as the " +
      "note there describes.",
    source:
      "engine string table; default per the palobby wiki, AI Build Specs (oldid " +
      "3485); what it orders per the PA dev team's reference (2026-12-01)",
  },
  {
    key: "placement_key",
    title: "Placement rule keys",
    fields: [
      "`build_list[].placement_rules.*`",
      "`...placement_rules.threat.*`",
      "`...placement_rules.unit_count_rules[].*`",
    ],
    summary:
      "Every key the engine reads anywhere under `placement_rules`. The engine keeps " +
      "the outer keys and both nested blocks' keys in one run, so they are whitelisted " +
      "as a single set rather than split by nesting level.",
    source: "engine string table, plus the base game's own AI data",
  },
  {
    key: "influence_type",
    title: "Influence types",
    fields: [
      "`build_list[].placement_rules.threat.influence_type`",
      "`...build_conditions[][].string0` on the threat conditions",
      "`...build_conditions[][].string1` on the threat ratio conditions",
    ],
    summary:
      "Which threat map a threat test or placement rule reads. The engine diagnoses an " +
      "unknown one - `BuildCondition: Unknown influence type %s` is in the binary.",
    extra:
      "Per the PA dev team's build-condition reference (2026-12-01), the names are " +
      "matched case-insensitively, the engine accepts exactly the names in " +
      "this table, and an unknown or empty one switches the condition off " +
      "for the rest of the game. That message and that rule are for " +
      "conditions. In a placement rule an unknown or missing name sums every " +
      "type, and nothing is logged.",
    source:
      "engine string table, plus the base game's own AI data; which unit types and " +
      "spec keys give each value per the PA dev team, reading the engine source of " +
      "the labs build 124754 and `main` (2026-12-16), not run, and agreeing with the " +
      "stock units' values logged under `--ai-debug` on the labs build 124753 " +
      "(2026-12-15); which units carry the `Artillery` mark and what artillery adds to " +
      "`AntiSurface` per the PA dev team, reading the engine source on `main` " +
      "(2026-12-09), and matching the values logged on the labs build 124749 " +
      "(2026-12-08)",
  },
  {
    key: "world_layer",
    title: "World layers",
    fields: ["`build_list[].build_conditions[][].string0`/`string1`/`string2`"],
    summary:
      "Which layer of the world an attack condition looks at. The engine stores these " +
      "without the prefix and prepends `WL_`, which is why the extraction adds it back.",
    extra:
      "Per the PA dev team's build-condition reference (2026-12-01), the `WL_` prefix " +
      "is optional and the names are matched case-insensitively; `validate:schema` " +
      "wants the prefix and the casing below, so that each layer has one spelling. " +
      "The reference also lists `AnyLand`, `Land`, `DeepWater`, `Underwater` and " +
      "`Structure`, and the dev team confirmed that the public release accepts them. " +
      "They are not in the binary's run. `AnyLand` sits just after it; `DeepWater` " +
      "and `Underwater` sit together elsewhere, and `Structure` among the unit " +
      "types, all of which the refresh asserts. Four are whitelisted as documented " +
      "values; the refresh also asserts that the base game's unit specs still use " +
      "the three whose notes say so. " +
      "`Land` is not: the reference gives it as a second spelling of " +
      "`LandHorizontal`. The reference does not list `Unpathable`.",
    source:
      "engine string table; the documented values per the PA dev team's " +
      "build-condition reference (2026-12-01) and the base game's unit specs",
  },
  {
    key: "alliance",
    title: "Alliance filters",
    fields: [
      "`build_list[].placement_rules.unit_count_rules[].alliance`",
      "`...build_conditions[][].string0` on `UnitCountAroundBase`",
    ],
    summary: "Whose units a count includes.",
    extra:
      "The wiki additionally documents `Self`. It is absent from the engine's alliance " +
      "string run and unused by the base game, so it is not whitelisted. The " +
      "engine accepts only `Ally` and `Enemy`, in any letter case (read in " +
      "the source of builds 124756 and 124762). In `unit_count_rules` any " +
      "other word counts as `Ally`, with no log line, so `Hostile` counts " +
      "the AI's own side. In `UnitCountAroundBase` any other word switches " +
      "the condition off.",
    source: "engine string table; spellings per the wiki",
  },
  {
    key: "compare",
    title: "Comparison operators",
    fields: [
      "`build_list[].build_conditions[][].compare0`/`compare1`",
      "`...placement_rules.threat.compare_type`",
      "`...placement_rules.unit_count_rules[].compare_type`",
    ],
    summary:
      "How a condition's measured value is compared against its threshold. The engine " +
      "diagnoses an unknown one in a condition - `BuildCondition: Unknown " +
      "comparison type: %s`. In a placement rule an unknown or missing one " +
      "switches that rule off, and nothing is logged.",
    extra:
      "These are one or two characters, below the minimum length the binary string " +
      "scanner can tell from noise, so unlike every other whitelist here they cannot be " +
      "recovered from the executable. The set comes from the base game's own usage. " +
      "The PA dev team's build-condition reference (2026-12-01) lists all six, and the " +
      "word forms `Greater`, `GreaterOrEqual`, `Equal`, `LessOrEqual`, `Less` and " +
      "`NotEqual`, matched case-insensitively; the word forms are not whitelisted " +
      "because no data uses them. Per the same reference, a comparing test with no " +
      "`compare0` always fails, and an unrecognised `compare0` or `compare1` switches " +
      "the whole condition off, even on a test that compares nothing.",
    source:
      "base game AI data; `==`/`!=` documented in the generator and listed by the PA " +
      "dev team's reference",
  },
  {
    key: "squad",
    title: "Squad types",
    fields: ["`platoon_templates.<name>.units[].squad`"],
    summary: "The role a squad plays inside a platoon.",
    extra:
      "What each squad but `Transport` does once its platoon fights is in [the AI " +
      "engine](ai-engine.md#what-each-squad-does-in-a-land-attack).",
    source:
      "engine string table (the wiki's AI Build Specs page, oldid 3485, has no " +
      "per-value prose for these)",
  },
  {
    key: "template_unit_key",
    title: "Platoon template squad keys",
    fields: ["`platoon_templates.<name>.units[].*`"],
    summary:
      "Every key the engine reads from a squad entry in a platoon template.",
    source: "engine string table",
  },
];

const escape = (text) => String(text).replace(/\|/g, String.raw`\|`);
const code = (text) => "`" + String(text).replace(/`/g, "") + "`";

function provenance(entry, value) {
  if (entry.fromBaseDataOnly.includes(value)) {
    return "base data";
  }
  if (entry.documentedOnly.includes(value)) {
    return "documented";
  }
  return "binary";
}

// The reference's two columns, and its note, for one build condition type. A test the
// reference does not list gets a dash, not a guess.
function readsCell(value) {
  const reference = TEST_TYPE_REFERENCE[value] || LABS_ONLY[value];
  if (!reference) {
    return "-";
  }
  const fields = reference.reads.map((field) => code(field));
  if (reference.boolean === "expected") {
    fields.push(code("boolean"));
  }
  if (reference.boolean === "special") {
    fields.push(code("boolean") + " (own meaning)");
  }
  return fields.length ? fields.join(", ") : "none";
}

function evaluatedCell(value) {
  const reference = TEST_TYPE_REFERENCE[value] || LABS_ONLY[value];
  if (!reference) {
    return "-";
  }
  const parts = [
    (reference.timing === "tick" ? "every tick" : "reused 2 s") +
      ", " +
      (reference.scope === "base" ? "per base" : "planet-wide"),
  ];
  if (reference.neverShared) {
    parts.push("never shared");
  }
  if (reference.usesBuilder) {
    parts.push("uses the builder");
  }
  return parts.join("; ");
}

function noteCell(category, notes, value) {
  const parts = [];
  if (notes[value]) {
    parts.push(notes[value]);
  }
  const reference =
    category.key === "test_type"
      ? TEST_TYPE_REFERENCE[value] || LABS_ONLY[value]
      : null;
  if (reference && reference.broken) {
    parts.push("**Broken:** " + reference.broken);
  }
  if (reference && reference.note) {
    parts.push("**Reference:** " + reference.note);
  }
  if (reference && reference.tested) {
    parts.push("**Tested:** " + reference.tested);
  }
  return parts.length ? parts.join(" ") : "-";
}

function renderRows(category, entry, baseCounts, notes, values) {
  const rows = [];
  const withReference = category.key === "test_type";
  for (const value of values) {
    const base = baseCounts[value] || 0;
    const cells = [
      code(value),
      provenance(entry, value),
      base ? String(base) : "-",
    ];
    if (withReference) {
      cells.push(readsCell(value), evaluatedCell(value));
    }
    cells.push(escape(noteCell(category, notes, value)));
    rows.push(`| ${cells.join(" | ")} |`);
  }
  return rows;
}

function renderCategory(category, entry, baseCounts) {
  const notes = NOTES[category.key] || {};
  const withReference = category.key === "test_type";
  const header = withReference
    ? "| Value | Source | Base AI | Reads | Evaluated | Notes |"
    : "| Value | Source | Base AI | Notes |";
  const divider = withReference
    ? "| --- | --- | --- | --- | --- | --- |"
    : "| --- | --- | --- | --- |";

  const out = [
    `## ${category.title}`,
    "",
    `**Governs:** ${category.fields.join(", ")}`,
    "",
    category.summary,
    "",
  ];
  if (category.shareNote) {
    out.push(`**Note:** ${category.shareNote}`, "");
  }
  if (category.extra) {
    out.push(category.extra, "");
  }
  const extraForEntry = category.extraFor ? category.extraFor(entry) : "";
  if (extraForEntry) {
    out.push(extraForEntry, "");
  }

  const rowFor = (values) =>
    renderRows(category, entry, baseCounts, notes, values);

  if (category.grouped) {
    const grouped = new Set();
    for (const [groupName, values] of Object.entries(category.grouped)) {
      const present = values.filter((v) => entry.values.includes(v));
      if (!present.length) {
        continue;
      }
      present.forEach((v) => grouped.add(v));
      out.push(`### ${groupName}`, "", header, divider, ...rowFor(present), "");
    }
    const ungrouped = entry.values.filter((v) => !grouped.has(v));
    if (ungrouped.length) {
      out.push(
        "### Ungrouped",
        "",
        "Present in the engine but not filed under any heading on the wiki.",
        "",
        header,
        divider,
        ...rowFor(ungrouped),
        ""
      );
    }
  } else {
    out.push(header, divider, ...rowFor(entry.values), "");
  }
  out.push(`<sub>Meanings: ${category.source}.</sub>`, "");
  return out;
}

const AIR_SUPPORT_SOURCE =
  "In the note on `CanProvideAirSupportWithPoolUnits`, the parts on an empty " +
  "layer, on requests that another fighter group already answers, on what the " +
  "network sees with an empty `unit_type_string0`, and on the second search of " +
  "the `FighterAttack` task are also later: they are the dev team's answer of " +
  "2026-12-03 to a question on that test. The parts on what makes it pass, on " +
  "which platoon opens a request and on the parser, and the last part of the " +
  "notes on the three `CanAttackWithPoolUnits` network tests, on when they pass, " +
  "are the dev team's answer of 2026-12-16, read from the labs build 124754 and " +
  "`main`. ";

const NEED_SOURCE =
  "In the notes on `HaveEcoForAdvanced` and the `Need` tests, the unit types, the " +
  "order of the unit list, the build-arm drain and its stock sum, the room check, " +
  "the order of the factory checks, the shares compared with `percent_*` and the " +
  "fabber ratio are also later: they are the dev team's two answers of 2026-12-03 " +
  "to questions from Legion-Expansion issue #805. In the note on " +
  "`CanFindMetalSpotToBuildBasic`, the part on where the path starts and on the " +
  "shared answer is their answer of 2026-12-23, read from `main` and the labs build " +
  "124757. ";

const LAND_HELP_SOURCE =
  "In the note on `OtherPlanetCanReceiveLandUnitAssistance`, that the teleporter " +
  "must be finished and which planet the task takes, and in the note on " +
  "`CanProvideLandUnitAssistance`, what the planet must have, are their answer of " +
  "2026-12-24, read from build 124757. ";

const COMMANDER_OFF_PLANET_SOURCE =
  "The notes on the two `WantCommanderOffPlanet` tests, but for the part on danger " +
  "responses, and how close the builder must get in the notes on the two " +
  "`CanFindMetalSpotToBuild` tests, are their answer of the same day, read from the " +
  "same build. ";

function sourceLine(generatedFrom) {
  const scanned =
    generatedFrom.strings.toLocaleString("en-GB") + " strings scanned";
  return generatedFrom.build
    ? `Extracted from \`${generatedFrom.server}\` of PA build ` +
        `${generatedFrom.build} (${scanned}).`
    : `Extracted from \`${generatedFrom.server}\` (${scanned}; ` +
        "the PA build was not recorded).";
}

function renderMarkdown({ vocabulary, baseCounts, generatedFrom }) {
  const lines = [
    "# Engine vocabulary",
    "",
    "Every whitelist `scripts/validate/ai-schema.js` enforces against " +
      "`pa/ai_queller/**`, what each one governs, and what the values mean where that " +
      "is documented.",
    "",
    "**Generated - do not hand-edit.** Run `npm run refresh:vocabulary` to rebuild " +
      "this and `scripts/lib/engine-vocabulary.json` together, and do it after a PA " +
      "patch. Prose lives in `scripts/lib/vocabulary-reference.js`, and the per-test " +
      "reference in `scripts/lib/condition-reference.js`; edit them there.",
    "",
    "## How to read these tables",
    "",
    "- **Source** - where the value was recovered from. `binary` means it was read out " +
      "of the engine's own enum string table. `base data` means the binary scan did " +
      "not yield it, and it is known good because the shipped base game uses it. The " +
      "usual reason is that the linker merged its storage with another string - an " +
      "identically spelled member of another enum, or the tail of a longer string, as " +
      "`Economy` is the tail of `CEconomy`. The comparison operators are the other " +
      "case: they are too short for the scan to tell from noise. " +
      "`documented` means neither source yields it and the generator trusts it for a " +
      "stated reason.",
    "- **Base AI** - occurrences in the base game's own `pa/ai` and `pa_ex1/ai`. A `-` " +
      "means neither uses the value; it is still legal. Queller is not counted, neither " +
      "the base game's copy in `pa_ex1/ai_queller` nor `pa/ai_queller/**` here: this " +
      "repo's count would change with every edit to its data, and this document is " +
      "only regenerated after a PA patch.",
    "- **Notes** - only present where a cited source says something. A `-` means no " +
      "documented meaning was found, not that the value does nothing. Nothing in this " +
      "column is inferred from the value's name.",
    "- **Reads** and **Evaluated** - build condition types only. Which keys the engine " +
      "uses for that test, and when it recomputes the result: every tick, or reused " +
      "for two seconds of game time; cached per base, or planet-wide, which means " +
      "evaluated against the planet's main base and shared by every base on the " +
      "planet. `none` means the test " +
      "reads no parameter. This mod's data never sets a key that is missing " +
      "from Reads: the engine would ignore it, and `validate:schema` rejects it. " +
      "The one exception is `string0` on `FactoryHasOpenSlot` and " +
      "`FactorySlotsEmpty`: the missile entries set it so that two kinds of silo do " +
      "not share one stored result. " +
      "`boolean` marked own meaning is " +
      "read, but not as the expected answer; the note says how. A `-` means the " +
      "reference below does not list the test.",
    "- **Reference:** - in a note, and in both columns above, the source is the " +
      "build-condition reference the PA dev team wrote on 2026-12-01 and corrected " +
      "on 2026-12-03, or, for the " +
      "four planet tests named in the source line, their answers of 2026-12-01 to " +
      "further questions, with the one exception the source line gives. It was read from " +
      "`main`, the engine's current development branch, and then checked by the dev " +
      "team against the source of the public release. They differed only in the " +
      "metal-spot search, and the notes on the metal-spot tests and on " +
      "`HaveFullPlanetIntel` name the builds. Build 124761 changed how the metal-spot " +
      "tests judge a spot: their Tested notes say how. The dev team tested nothing in " +
      "the reference in a running game - " +
      "see [which build a claim describes](ai-engine.md#which-build-a-claim-describes). " +
      "The correction of 2026-12-03 followed two games on the labs build that " +
      "disagreed with the notes on the two base counts and on the four " +
      "`WithoutPresence` tests. Those notes are the corrected text, and the dev " +
      "team said the code behind them is the same in the release, on the labs " +
      "build and on `main`. " +
      "A second correction of 2026-12-03 followed a game on the labs build that " +
      "agreed with the reference (GW-AI-Overhaul issue #774). It reworded how " +
      "often the base check runs, in the notes on the presence tests, and when the " +
      "main base is set back to Active, in the note on `NoWhereToRun`, and it added " +
      "that a Colonel is an ordinary fabber, in the note on `BaseThreatened`. " +
      "The sentences on shared results in the notes of the two factory slot tests " +
      "are later: they are the dev team's answers of 2026-12-02 and 2026-12-03, and the refusal they " +
      "describe was seen in a game on the labs build. " +
      AIR_SUPPORT_SOURCE +
      NEED_SOURCE +
      LAND_HELP_SOURCE +
      COMMANDER_OFF_PLANET_SOURCE +
      "On 2026-12-30 this mod's maintainers checked these notes against the engine " +
      "source of builds 124756 and 124762. They corrected or extended many of them, " +
      "without marking the sentences: such a sentence is `Read (source)` in the " +
      "terms of [the docs' README](README.md#confidence-markers). " +
      "Where a note disagrees with a tested fact, the tested " +
      "fact wins. It is transcribed in `scripts/lib/condition-reference.js` and, " +
      "unlike the whitelists, cannot be regenerated after a PA patch.",
    "- **Tested:** - in a note, what a running game showed, where that adds to the " +
      "note before it or disagrees with it. It is not from the dev team. Each note " +
      "names the build and the day of its game, and says what was not tested. Where " +
      "two tests share a reference note and one was tested, the other points to it. " +
      "The notes are in the same file as the reference.",
    "- **Broken:** - in a note, something that is currently broken and should not be " +
      "used in the way that the note names. It applies to builds 124756 and 124762. It " +
      "is not from the dev team's reference.",
    "",
    sourceLine(generatedFrom),
    "",
  ];
  for (const category of CATEGORIES) {
    const entry = vocabulary[category.key];
    if (!entry) {
      continue;
    }
    lines.push(...renderCategory(category, entry, baseCounts[category.key]));
  }
  return lines.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
}

module.exports = {
  CATEGORIES,
  NOT_IN_REFERENCE,
  TEST_TYPE_REFERENCE,
  NOTES,
  TEST_TYPE_GROUPS,
  THREAT_RATIO_TESTS,
  THREAT_TESTS,
  renderMarkdown,
  sourceLine,
};
