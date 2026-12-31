"use strict";

// What each build condition reads and when the engine recomputes it.
//
// Transcribed from a reference the PA dev team wrote on 2026-12-01 by reading the engine
// source, and corrected on 2026-12-03. Three limits on it, which
// docs/engine-vocabulary.md repeats:
//
//  - It describes `main`, the engine's current development branch, as of 2026-12-01.
//    The dev team checked it against the source of the public release, 124731, and
//    found one difference for build conditions, held in SPOT_RADIUS below. The rest of the
//    vocabulary is extracted from whatever install the refresh runs against, which at
//    the time was Steam's `labs` build, 124743, the first build known to have the tests
//    in NOT_IN_REFERENCE.
//  - The dev team tested nothing in it in a running game.
//  - It is a snapshot. Unlike the whitelists it cannot be regenerated after a PA patch.
//
// On 2026-12-30 this mod's maintainers checked these notes against the engine source of
// builds 124756 and 124762, and corrected or extended many of them. The sentences that
// changed carry no mark of their own: docs/engine-vocabulary.md says so where it explains
// **Reference:**.
//
// The notes on PlanetHasUseablePlanetWeapon, PlanetCanBeUsedAsKineticWeapon,
// HaveThrustToMovePlanet and NoWhereToRun are
// not from that reference. They are worded from the dev team's answers of the same day
// to the questions in issue #231, which the same limits apply to. The one exception is
// the last sentence on PlanetCanBeUsedAsKineticWeapon, on a destroyed body, which is
// from the corrected reference.
//
// SLOT_SHARING, in the notes on FactoryHasOpenSlot and FactorySlotsEmpty, is not from
// that reference either. It is the dev team's answer of 2026-12-02 on issue #205, and
// the refusal it describes was seen in a game on the labs build. That answer also gives
// the order of the checks: advanced factories first, with no order among them. The
// corrected reference of 2026-12-03 added that a launcher that is still building can be
// checked, and that the order is not predictable with many idle factories.
//
// IDLE_LIST, in the note on FactoryHasOpenSlot only, is the dev team's reading of the
// logs of the issue #205 games together with the code, given on 2026-12-03. The log
// names no launcher, so the order of the list comes from the line counts and the code.
// On a new launcher it differs from the corrected reference, which has the launcher in
// the list while its first missile builds; the note follows the later answer.
//
// The correction of 2026-12-03 is the dev team's answer to two of our games on the labs
// build (issue #215 and PR #253). It rewrote BASE_SEARCH and the notes on the four
// WithoutPresence tests, and the dev team said the code behind both is the same in the
// release 124731, the labs build 124743 and `main`. The same file brought the detail in
// the notes on HaveEcoForAdvanced, the two MetMin tests, FactoryHasOpenSlot and
// PlanetCanBeUsedAsKineticWeapon, and the alone-on-planet sentences of the Need tests.
//
// The second correction of 2026-12-03 is the dev team's answer to a game on the labs
// build (GW-AI-Overhaul issue #774). It reworded the cadence of the base check in
// OTHER_PLANET_SEARCH's sentence on it and the rescue of the main base in the note on
// NoWhereToRun, and added that a Colonel is an ordinary fabber.
//
// In the note on CanProvideAirSupportWithPoolUnits, the parts on an empty layer, on
// requests that another fighter group already answers, on what the network sees with an
// empty `unit_type_string0`, and on the second search of the FighterAttack task are not
// from that reference. They are the dev team's answer of 2026-12-03 to a question on
// that test, read from the release 124731 and `main`, which the same limits apply to.
// The parts on what makes it pass, on which platoon opens a request, and on the parser
// are the dev team's answer of 2026-12-16, read from the labs build 124754 and `main`.
// So is NETWORK_PASS, in the notes on the three CanAttackWithPoolUnits network tests.
//
// ECO_FIRST, in the note on HaveEcoForAdvanced, and NEED_FACTORY, NEED_FABBER, ROOM_CHECK
// and the orbital notes, in the notes on the Need tests, are not from that reference
// either. They are the dev team's two answers of 2026-12-03 to questions from
// Legion-Expansion issue #805, read from the release 124731 and `main`, which the same
// limits apply to. The first said that an army which cannot build the units the room
// check names fails it. Games on the labs build disagreed (the tested note on the bot
// and vehicle factory tests), and the second answer withdrew that reading and described
// the check that ROOM_CHECK now holds.
//
// FROM_BUILDER, in the note on CanFindMetalSpotToBuildBasic, is not from that reference
// either. It is the dev team's answer of 2026-12-23 to questions on PA bug 389, read from
// `main` and the labs build 124757.
//
// In the note on OtherPlanetCanReceiveLandUnitAssistance, that the teleporter must be
// finished and which planet the task takes, and in the note on
// CanProvideLandUnitAssistance, what the planet must have, are not from that reference
// either. They are the dev team's answer of 2026-12-24, read from build 124757.
//
// The notes on WantCommanderOffPlanet and WantCommanderOffPlanetByTeleporter, but for the
// part on danger responses, are not from that reference either. Nor is the part on how
// close the builder must get in the notes on the two CanFindMetalSpotToBuild tests. They
// are a second answer of 2026-12-24, read from the same build.
//
// TESTED, below, is not from the dev team at all. It holds what a running game showed
// where that adds to a note or disagrees with it, and each entry names its build. The
// document prints it after the note as **Tested:**, and where the two disagree the
// tested fact wins.
//
// Kept as data, apart from the prose in vocabulary-reference.js, so that the document
// and any later check of the AI data read one table.

// `reads` lists the condition keys the test uses, other than `boolean`.
//
// `boolean` is one of:
//   "expected"  the condition passes when the measured fact equals `boolean`, which
//               defaults to false
//   "ignored"   the test never reads it, so `false` does not invert the result
//   "special"   the test reads it with a meaning of its own, given in `note`
//
// `timing` is "tick" (recomputed each time it is queried at a new simulation time) or
// "2s" (reused for two seconds of game time). `scope` is "base" (one cached result per
// base) or "planet" (evaluated against the planet's main base, one result shared by
// every base on the planet).
//
// `neverShared` marks a test whose conditions always get their own instance, where
// identical conditions of other tests are merged into one. `usesBuilder` marks a test
// whose result depends on the builder; the cache is per base, not per builder, so a
// check at the same base and moment can return the result computed for another builder.
//
// `separators` lists keys the test does not read that the data may set all the same.
// Identical conditions are merged into one, which stores one result for each base, so a
// key the test ignores is the only way to give two entries a condition of their own.
const TEST_TYPE_REFERENCE = {};

const COMPARE = ["compare0", "value0"];
const UNITS = ["unit_type_string0"];
const RATIO_UNITS = ["unit_type_string0", "unit_type_string1"];
const INFLUENCE = ["string0", ...COMPARE];
const INFLUENCE_RATIO = ["string0", "string1", ...COMPARE];

// What a running game showed. Each entry names the build and the day of its game, and
// says what was set up and what was not tested, because one game is not the engine
// source.
const LABS_BUILD = "On Steam's `labs` build, 124743, on ";
const LABS = LABS_BUILD + "2026-12-02: ";

// The reference notes on the base counts and the presence tests were rewritten after
// these games, so each of those tested notes says so.
const CORRECTED =
  " The dev team corrected the reference on 2026-12-03 after this game, and the " +
  "note before this one is the corrected text.";

const PRESENCE_SETUP =
  "in a sandbox on Pax (PR #253), the AI had its base on one planet, with its " +
  "Commander, a factory and a fabber. Three tanks, an energy plant and then one bot " +
  "fabber were made for it on each of two more planets, and three tanks and an " +
  "energy plant on the fourth.";

const PRESENCE_TESTED =
  LABS +
  PRESENCE_SETUP +
  " The fourth planet then answered false and the other three true in the same " +
  "ticks. So the planet the test is evaluated for is left out: the test asks " +
  "whether another planet has no presence of the AI's. One bot fabber on the fourth " +
  "planet made all four false within a tick. So presence is not any unit: the tanks " +
  "and the energy plant did not count, and the fabber did. A Commander alone, a " +
  "factory alone and an advanced fabber were not tested." +
  CORRECTED;

const GAS_GIANT_PRESENCE_TESTED =
  LABS +
  "in a sandbox on Pax (PR #253), the test was true on all four planets while the " +
  "AI had nothing at the gas giant, also when each of the four had a fabber of the " +
  "AI's. Three orbital fighters were then made for the AI at the gas giant. " +
  "Evaluated there, the test was false, and it stayed true on the four planets. So " +
  "the body the test is evaluated for is left out, as the `PlanetWithoutPresence` " +
  "note describes, and orbital fighters are not presence. What does count as " +
  "presence at a gas giant was not tested." +
  CORRECTED;

// Seen in games run to test Legion-Expansion issue #352, whose results are in #812,
// not in a test made for this.
const SETTLING_BUILD =
  "On Steam's `labs` build, 124757, on 2026-12-24: in four AI-only games, ";
const SETTLING_LINK =
  "[Settling another planet](ai-engine.md#settling-another-planet) has the results " +
  "at each step.";

const LAND_FACTORY_NEED_TESTED =
  LABS_BUILD +
  "2026-12-03: in three sandbox games on Duelist, a stock Normal AI with a Legion " +
  "Commander, with Legion 1.34.1 loaded, had or had started a bot factory in all " +
  "three and a vehicle factory in two, one of them started on a second planet. " +
  "Nothing but a lander, fabbers and an orbital launcher was made for it. Legion's " +
  "unit maps " +
  "define none of the names the room check uses, so those names map only to the " +
  "MLA factories, which a Legion army cannot build. The only entries that build " +
  "the two Legion factories have a bot or a vehicle `Need*Factory` test, basic or " +
  "advanced, in every group, so the test passed for that army. No `debug` was on " +
  "these tests, so which of the basic and advanced tests passed is not known. Air, " +
  "naval and orbital factories were not checked. The dev team had read the room " +
  "check to mean that such an army fails it; after these games they withdrew that " +
  "reading the same day, and the note before this one is their corrected answer.";
const LAND_FACTORY_NEED_POINTER =
  "Not tested itself. " +
  LABS_BUILD +
  "2026-12-03: the bot and vehicle factory tests passed for an army that cannot " +
  "build the MLA factories: see the note on `NeedBasicBotFactory`.";

// Seen with probe entries in games run for PR #271.
const RELEASE_BUILD = "On the public release, build 124731, on ";
const UNIT_COUNT_BOOLEAN_SETUP =
  RELEASE_BUILD +
  "2026-12-05: in two AI-only games (PR #271), Q-Uber MLA against Q-Uber Legion " +
  "on Duelist and on Pax, a platoon build made for the test held entries that " +
  "could never be built, with `debug` on. They came in pairs that counted one " +
  "unit type with `< 0.99`, one with `boolean` true and one without.";

const COMMANDER_OFF_PLANET_TESTED =
  "On Steam's `labs` build 124757, on 2026-12-24, with probes that " +
  "printed each check, in games of Harrow, an AI under development, against " +
  "Queller's Uber tier. On Canyon, which has one planet, it was never true in " +
  "10,889 checks, although `PlanetHighestEnemyArmyThreatRatio` was above 1 in 184 " +
  "of them. On Hemlock, which has two, it was first true at about 480 seconds, " +
  "and came and went with that ratio: true in 2,786 of the 3,215 checks with the " +
  "ratio above 1, and in 48 of the other 3,489. On the second planet, where " +
  "Harrow had no Commander, it was never true. The teleporter test gave the same " +
  "answers. Harrow had finished its first teleporter at about 395 seconds and a " +
  "second at about 543. Which planet each stood on was not read, so this does not " +
  "test the rule on a teleporter on the safer planet. In two repeats, one stood " +
  "finished on the second planet by the first check there, at 451 and 378 " +
  "seconds. Harrow stayed the stronger side in both, and neither test was ever " +
  "true. Planet weapons were not tested.";

// The metal and energy spot tests, on both builds, on 2026-12-28 (issue #427).
const SPOT_BUILDS =
  "On Steam's `labs` builds 124758 and 124761, on 2026-12-28: ";
const SPOT_LINK =
  "[A base's metal and energy spots](ai-engine.md#a-bases-metal-and-energy-spots) has " +
  "the results.";
const NO_EXTRACTOR = "An army that can build no extractor gets false there. ";
const SPOT_BASIC =
  SPOT_BUILDS +
  "on 124758 a spot with only the AI's own advanced extractor was open to this test. On " +
  "124761 only an empty spot was, whatever the entry built. " +
  NO_EXTRACTOR +
  SPOT_LINK;
const SPOT_ADVANCED =
  SPOT_BUILDS +
  "a spot with only the AI's own basic extractor was open to this test, but on 124761 not " +
  "on an entry for the basic extractor. One with its own advanced extractor was not, but " +
  "on 124761 it was open on an entry for a building that needs no metal spot (PA bug " +
  "2459). " +
  NO_EXTRACTOR +
  SPOT_LINK;
const SPOT_BUILDER =
  " An orbital, an advanced air, and an advanced bot fabber and the Commander all passed " +
  "it on open ground, on both builds, so the test does not refuse an orbital fabber.";
const NO_PLATOON =
  " Do not use it in a platoon build: there is no builder for it to read.";

const TESTED = {
  FocusTargetThreat:
    "On Steam's `labs` build 124763, on 2026-12-31, with `AntiNuke`, `<=`, and 0, for an " +
    "AI with `go_for_the_kill` true and two enemy armies. The AI saw the Anti-Nuke " +
    "Launcher of the richer one all the time. The answer changed at every pick, between " +
    "true and false. With the field false it stayed false after the first pick. " +
    "[`go_for_the_kill`](ai-engine.md#go_for_the_kill) has the test.",
  BaseHasEmptyMetalSpotForBasic: SPOT_BASIC,
  BaseHasEmptyMetalSpotForAdvanced: SPOT_ADVANCED,
  CanFindMetalSpotToBuildAdvanced: SPOT_ADVANCED,
  AllMetalSpotsFull:
    SPOT_BUILDS +
    "with the AI's own advanced extractor on every spot, it was false on an Advanced Air " +
    "Factory's entry on both builds, and true on an extractor's entry on 124761. An army " +
    "that can build no extractor gets true on 124761. " +
    SPOT_LINK,
  BaseHasEmptyEnergySpot:
    SPOT_BUILDS +
    "true while one of a base's two energy spots was free, and false with the AI's own " +
    "Geothermal Plant on both. On 124761 an army that can't build the plant gets false. " +
    "It worked in a platoon build. " +
    SPOT_LINK,
  CanFindEnergySpotToBuild:
    SPOT_BUILDS +
    "as `BaseHasEmptyEnergySpot`, but it reads the builder: at a spot in deep water it was " +
    "false for a land fabber and true for an air fabber." +
    SPOT_BUILDER +
    NO_PLATOON +
    " " +
    SPOT_LINK,
  AllEnergySpotsFull:
    SPOT_BUILDS +
    "false while one of a base's two energy spots was free, and true with the AI's own " +
    "Geothermal Plant on both. On 124761 an army that can't build the plant gets true. " +
    "It worked in a platoon build. " +
    SPOT_LINK,
  UnableToExpand:
    "The bases that an AI founds, not the test itself. " +
    SPOT_BUILDS +
    "on 124761 an AI founded a base for metal or energy only if its army could build on " +
    "that kind of spot. On 124758 each army founded one. " +
    SPOT_LINK,
  PotentialEnergyEfficiency:
    "On Steam's `labs` build 124757, on 2026-12-23, as the only rule for power plants " +
    "in Harrow, an AI under development. On Skaro it had 9 plants and 6 extractors by " +
    "4:37, with its energy storage full. A ratio of plants to extractors, with a check " +
    "of the energy storage, did not do that.",
  WantCommanderOffPlanet: COMMANDER_OFF_PLANET_TESTED,
  WantCommanderOffPlanetByTeleporter:
    "See the note on `WantCommanderOffPlanet`.",
  NeedBasicVehicleFactory: LAND_FACTORY_NEED_TESTED,
  NeedAdvancedVehicleFactory: LAND_FACTORY_NEED_TESTED,
  NeedBasicBotFactory: LAND_FACTORY_NEED_TESTED,
  NeedAdvancedBotFactory: LAND_FACTORY_NEED_TESTED,
  NeedBasicAirFactory: LAND_FACTORY_NEED_POINTER,
  NeedAdvancedAirFactory: LAND_FACTORY_NEED_POINTER,
  NeedBasicNavalFactory: LAND_FACTORY_NEED_POINTER,
  NeedAdvancedNavalFactory: LAND_FACTORY_NEED_POINTER,
  BaseThreatened:
    LABS_BUILD +
    "2026-12-03: in a sandbox on Duelist, a stock Normal AI got three entries " +
    "that could never pass, each with `debug` on this test and `boolean` true: a " +
    "factory entry for the Basic Bot Factory, a fabber entry for the Basic Bot " +
    "Fabber, and the same fabber entry for the Commander. Levelers on hold fire " +
    "were made for the enemy inside the AI's base three times. In 16 minutes of " +
    "game time the factory entry was true 223 times and the Commander entry 7 " +
    "times. The fabber entry was true 0 times in 319 checks. In the first raid " +
    "the fabber entry printed nothing for 23 seconds, and then the server log " +
    "had `Reactivating main base. Nowhere else to run`. That line names no " +
    "planet; the AI had two bases on this planet and one on the moon. The fabber " +
    "entry was false twice in the next three seconds and then printed nothing " +
    "for 34 seconds, in which the factory and Commander entries were true. In " +
    "the second raid it printed no check for about four minutes, while the " +
    "factory entry was true in every check; at two samples 93 seconds apart in " +
    "that spell the AI's Commander and two bot fabbers had no build target. In " +
    "the third it printed no check for about two minutes, and then false three " +
    "times. The AI had made a new base 30 seconds before those three, but two " +
    "bases that it made during the second raid brought no fabber check. The log " +
    "does not name the base of a check. So an ordinary fabber is not tried at a " +
    "base that is not Active, a factory is, and a Commander on a shared planet " +
    "is. The dev team read the report and confirmed these three the same day. " +
    "The reset line was found in the log after their answer: the two fabber " +
    "checks after it fit a main base set back to Active, and the Commander entry " +
    "was true again 9 seconds after the line. The dev team's reading of that " +
    "part of the log is under Base status in " +
    "[which base an item is measured against](ai-engine.md#which-base-an-item-is-measured-against); " +
    "it is a reading, not a tested fact. A Colonel, a planet the AI has to " +
    "itself, a planet whose bases all stay Inactive, and how long a base stays " +
    "not Active after its attackers die were not tested.",
  UnitCountInBase:
    LABS +
    "at a gas giant (issue #215), an expression that matches only structures " +
    "counted structures in orbit: `Structure & MetalProduction` counted Jigs, " +
    "`Structure & OrbitalDefense` counted Anchors, and `Structure & Factory` " +
    "counted Orbital Factories. A planet with a surface was not tested. The " +
    "reference said then that such a search kept to the surface." +
    CORRECTED,
  UnitCountAroundBase:
    "Not tested itself. " +
    LABS +
    "`UnitCountInBase`, which searches the same way, counted structures in orbit " +
    "at a gas giant: see its note.",
  UnitCountOnPlanet:
    UNIT_COUNT_BOOLEAN_SETUP +
    " In all 18 cases where a unit was built on the planet and both conditions " +
    "of a pair went from true to false, the one with `boolean` true went " +
    "first, 16 to 142 seconds of game time " +
    "before the other. The units were Fighters (4), a basic fabber (1) and " +
    "advanced fabbers (4) still in their factory, and basic (4) and advanced (5) " +
    "factories under construction, in both armies. For fabbers, both went " +
    "false in the same tick three times, which fits a finished fabber " +
    "arriving from another planet, and four more times within one gap in the " +
    "log. Twice, a " +
    "basic factory begun on the enemy's planet was destroyed before it was " +
    "finished: the condition with `boolean` true was false while it stood and " +
    "true again when it was gone, and the other never went false. So `boolean` " +
    "true counts units still being built, as the note says. The same day, in a " +
    "sandbox, an Advanced Vehicle Factory left at 84% with no builder decayed " +
    "to nothing in about 52 seconds of game time. Only `< 0.99` was probed: " +
    "no other comparison, and no count above one.",
  UnitCount:
    UNIT_COUNT_BOOLEAN_SETUP +
    " For `Factory & Orbital`, the condition with `boolean` true went false 32 " +
    "and 37 seconds of game time before the other, once in each army, while " +
    "its first Orbital Factory was under construction. So `boolean` true " +
    "counts units still being built, as the note says. Only this type was " +
    "probed, with `< 0.99`.",
  AlliedUnitCountOnPlanet:
    "Not tested itself. " +
    RELEASE_BUILD +
    "2026-12-05: `UnitCountOnPlanet` and `UnitCount` with `boolean` true counted " +
    "units still being built: see the note on `UnitCountOnPlanet`.",
  UnitCountInCelestialTransit:
    "On Steam's `labs` build, 124751, on 2026-12-10: in a sandbox on Ka-Boom " +
    "Battle (issue #382), a Q-Bronze MLA army at economy 3 played against an Idle " +
    "army, and probe entries held this test with `>= 1`. The AI's own " +
    "`OrbitalFabberMoveToPlanet` entry sent two orbital fabbers to other planets, " +
    "one at a time. While each flew, `Fabber`, `Orbital` and `Orbital & Fabber` " +
    "passed, and `Fabber - Orbital` and `Orbital & Transport` did not. Its " +
    "`TransportToPlanet` entry then sent an Astraeus from the unit pool with a " +
    "fabber four times, three bot fabbers and one vehicle fabber. On each trip " +
    "`Fabber - Orbital` and `Orbital & Transport` passed, " +
    "`Mobile | Structure >= 2` passed, and `Orbital & Fabber` did not: the " +
    "carried fabber and the transport both count. The count began in the check " +
    "where the entry passed, before the Astraeus had picked the fabber up, and " +
    "ended about 8 seconds of game time after an in-page sampler of the units' " +
    "planets showed the pair on the other planet. " +
    "`Commander & Air` never passed. `Orbital - Fabber` passed and failed " +
    "exactly as `Fabber - Orbital` did, so that game does not show which operand " +
    "`-` removes. On the same build, on 2026-12-11, a game of the same design " +
    "(issue #337) settled it: `Fabber - Orbital` passed only while a vehicle " +
    "fabber went to another planet through a teleporter, and `Orbital - Fabber` " +
    "only, with `Orbital & Recon`, for radar satellites just made that did not " +
    "leave their planet, so `A - B` keeps the units of A that are not B. The source " +
    "of builds 124756 and 124762 explains the satellites: a platoon counts from the " +
    "moment that it forms, and the transfer tasks look 5 seconds after their move " +
    "order whether the unit is on any planet, its old one included. So a satellite " +
    "that never leaves counts for about 5 seconds. In that game, expressions with two or more " +
    "operators read `&` and `-` before `|`, left to right: see " +
    "[unit-type expressions](ai-engine.md#unit-type-expressions).",
  FactoryHasOpenSlot:
    LABS_BUILD +
    "2026-12-03: in a sandbox on Pax (issue #205), two Nuclear Missile Launchers 20 " +
    "apart were both full, and `debug` was on the `Nuke Missile` entry. When the " +
    "one that had filled second fired, it got no missile order while the other " +
    "stayed full: every check was false, 4,688 checks in 231 seconds of game time " +
    "in one game and 3,462 in 175 in another. In the pass after the other one " +
    "fired, both got true and both started a missile. When the one that had " +
    "filled first fired, in a third game, both got true in one pass, and the full " +
    "one started no missile. So two builders of one entry share the result, and " +
    "no `string0` separates them. In one game a nuke silo that the AI built, about " +
    "70 from the nearer of the two, got true in a pass in which they both got " +
    "false, which fits a silo in another base. The log does not name a " +
    "launcher or its base. The dev " +
    "team read these logs and confirmed the explanation the same day. The " +
    "launchers that fired were made with `create_unit` for one Q-Bronze AI; no " +
    "launcher that the AI built itself was fired. On " +
    "2026-12-02, before the entries had a " +
    "`string0`, an Anti-Nuke Launcher with three empty sockets beside a full " +
    "Nuclear Missile Launcher was refused in 5,129 of 5,129 checks.",
  HaveSeenEnemyUnits:
    "On Steam's `labs` build, 124749, on 2026-12-07: in a team skirmish on " +
    "Duelist with armies that do not share control, a Normal AI and an Idle ally " +
    "played against an Idle enemy, and a probe entry held only this test, for " +
    "`Titan`. It was false " +
    "on all 260 checks until an Ares was made with `create_unit` about 30 from " +
    "the Normal AI's Commander, for the ally, and true from 1.5 seconds later on " +
    "all 1,243 checks to the end of the log. A control probe for `Air & Scout` " +
    "passed only after an enemy Firefly was made there. The armies in the log " +
    "give each army's name and number: the probe ran for the Normal AI, and the " +
    "Ares was made for the Idle ally's number. The two were allied with a shared " +
    "economy. So an ally's units are recorded, as the note expects. This game had " +
    "no Queller personality, no ally that does not share its economy, and no " +
    "army that shares control with its ally. " +
    RELEASE_BUILD +
    "2026-12-06: in sandbox games on Duelist, a Q-Gold AI with an Exiles " +
    "Commander against an Idle MLA army, a probe for `Custom6`, which only Exiles " +
    "units carry, stayed false all game, and a probe for " +
    "`Advanced & Air & Gunship` stayed false after a gunship of the army's own " +
    "was made. So the army's own units are not recorded, although the note says " +
    "the test does not check whose unit it is. The games are described under " +
    "[what the Atropa waits for](factions.md#what-the-atropa-waits-for). " +
    "On Steam's `labs` build, 124750, on 2026-12-10 (PR #369): in a sandbox on " +
    "Fractured Islands, a Q-Gold MLA army against an Idle army, with Exiles " +
    "0.8.5.4, Bug Faction 1.40, and Commander-Merger 1.9, units were made for " +
    "the Idle army with `create_unit`. An Exiles Taser field, `stun_huge`, has " +
    "no `ignore_sight`. Probes for `Naval - Land` and `Naval & NoBuild - Land`, " +
    "which both match it, stayed false on all 9 checks while one was alive, 5 " +
    "of them with one 63 to 88 from the AI's Commander, inside the Commander's " +
    "sight. An Orca made 101 from the Commander was recorded by the " +
    "`Naval - Land` probe at the next check. So `stun_huge` was not recorded " +
    "although it was in plain sight. The games don't show why: it differs from the " +
    "units that were recorded (the Orca, a Charging Portal, and a land mine) in " +
    "`always_visible`, `usable: false`, and the `NoBuild` type. The source of builds " +
    "124756 and 124762 points to `always_visible`: the AI takes note of another " +
    "army's unit only when what it sees of the unit changes, and it sees such a " +
    "unit from the start. The Helios, the Ragnarok, the Halley, and the Catalyst " +
    "have it too, so the test should never record one. Not tried with any of the " +
    "four, or with a `stun_huge` from a real Taser missile. " +
    "On Steam's `labs` build 124757, on 2026-12-25, in games of Harrow, an AI under " +
    "development, against Q-Uber: where the enemy lives on another planet, the test " +
    "misses its orbital units, because they arrive from space. All of Harrow's Umbrella " +
    "entries asked for `Orbital & Mobile & Offense`. On seven maps where each army starts " +
    "on its own planet, Harrow built no Umbrella in any of 14 games, with up to 185 " +
    "Avengers and 46 orbital lasers on the enemy's side at the end. On maps where both " +
    "start on one planet it built them in all 47 games, because it sees the enemy's units " +
    "leave. With `EnemyOrbitalPresenceOnPlanet` as a second condition group, it built " +
    "them on the seven maps too, from about 300 seconds. So use this test alone only for " +
    "what is built on the same planet, and add `EnemyOrbitalPresenceOnPlanet` for an " +
    "answer to an enemy from orbit.",
  CanFindMetalSpotToBuildBasic:
    SPOT_BASIC +
    SPOT_BUILDER +
    NO_PLATOON +
    " On Steam's `labs` build, 124757, on 2026-12-23: 30 games between stock AIs on " +
    "Headwind, where the metal near the starts is under water, had `debug` on probe " +
    "entries for this test and `BaseHasEmptyMetalSpotForBasic`. In some of them the " +
    "starts were moved closer to the metal. The test never passed for a bot or vehicle " +
    "fabber, also in the 1,208 checks that the log pairs with a base that had an open " +
    "spot. It did pass for the Commander and for air and naval fabbers. So metal under " +
    "water counts as an open spot of the base, and a land fabber cannot reach it. The " +
    "shared answer in the note was not tested.",
  CanDeployNavalFromBase:
    "On Steam's `labs` build 124757, on 2026-12-24: the answer can change while the first " +
    "base is set up. Seen in logged openings of Harrow, an AI under development, on " +
    "Pacific, a planet that is all water. From one of the two start points the test " +
    "was true on the first two checks, false on the next four or so, and true again once " +
    "the base stood. That was about 2.6 seconds of real time, in a game that runs at up " +
    "to 20 times normal speed. It happened in all four games from that start point, in " +
    "two runs of six games. An opening that waited for the test built an air factory " +
    "first. The cause was not tested. It is probably that the route starts at the base's " +
    "rally spot, which moves while the first base is set up. So do not put this test on " +
    "the first naval factory. `CanDeployLandFromBase` false and `CanFindPlaceToBuild` for " +
    "the naval factory were enough without it: with those, on three copies of the item " +
    "with `buffer` 0, 2, and 5, six of six games opened with a naval factory. One copy is " +
    "not enough, as [each start point has room for another " +
    "clearance](ai-engine.md#which-base-an-item-is-measured-against).",
  PlanetThreat:
    "On Steam's `labs` build 124757, on 2026-12-24: with `Commander` and `> 0` it says " +
    "whether the enemy Commander is on this planet, as far as the AI knows. Seen on " +
    "Basilica, which has three planets, with `debug` on, when Harrow, an AI under " +
    "development, played Q-Uber. While the enemy Commander was known to be at home, the " +
    "test was true on the home planet and false on the other two, and `SystemThreat` with " +
    "`Commander` was above 0 on all three. In that time " +
    "`OtherPlanetNeedsOrbitalUnitAssistance` was true on the other two at every check, " +
    "about 1,200 a minute. From about 1,200 seconds both threats were at times 0 on every " +
    "planet, because nobody had seen where the Commander went: see " +
    "[threat memory](ai-engine.md#threat-memory). So a strike group can go to the enemy " +
    "Commander's planet and attack only there, but it needs another rule for when the " +
    "Commander is not known.",
  SystemThreat: "For `Commander`, see the note on `PlanetThreat`.",
  PlanetWithoutPresence: PRESENCE_TESTED,
  PlanetWithoutFabberWithTeleporter:
    SETTLING_BUILD +
    "in two of which an orbital fabber stayed beside a finished teleporter on each " +
    "of the two other planets, it passed on the home planet all that time. So an " +
    "orbital fabber does not count. " +
    SETTLING_LINK,
  PresenceOnOtherPlanet:
    SETTLING_BUILD +
    "it passed on the home planet from the moment that an orbital fabber set off " +
    "for a planet where the AI had nothing. " +
    SETTLING_LINK,
  SafePlanetWithoutPresence:
    PRESENCE_TESTED +
    " The test answered as `PlanetWithoutPresence` did in every check. For 23 " +
    "checks (about two seconds), between the first and the second bot fabber, the " +
    "only other planet without presence was the start planet of an idle enemy, " +
    "which had its Commander there. The AI's three tanks and energy plant were on " +
    "that planet too, and the test was still true for the fourth planet. So that " +
    "planet did not count as unsafe; what makes a planet unsafe was not tested.",
  PlanetOrGasGiantWithoutPresence: GAS_GIANT_PRESENCE_TESTED,
  SafePlanetOrGasGiantWithoutPresence:
    GAS_GIANT_PRESENCE_TESTED +
    " The test answered as `PlanetOrGasGiantWithoutPresence` did in every check; " +
    "no case separated a safe body from an unsafe one.",
};

// BROKEN, below, is not from the dev team's reference either. It names tests that should
// not be used in one kind of build list, in builds 124756 and 124762. The document prints
// it before the note as **Broken:**.
const BROKEN_IN_PLATOON_BUILDS =
  "This test is currently broken in platoon builds, and should not be used there.";
const BROKEN = {
  NeedBasicLandFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedAdvancedLandFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedBasicVehicleFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedAdvancedVehicleFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedBasicBotFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedAdvancedBotFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedBasicAirFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedAdvancedAirFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedBasicNavalFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedAdvancedNavalFactory: BROKEN_IN_PLATOON_BUILDS,
  NeedOrbitalLauncher: BROKEN_IN_PLATOON_BUILDS,
  NeedOrbitalFactory: BROKEN_IN_PLATOON_BUILDS,
  OnTaskType:
    "This test is currently broken in factory builds, and should not be used there.",
};

function add(names, spec, notes = {}) {
  for (const name of names) {
    if (TEST_TYPE_REFERENCE[name]) {
      throw new Error(`condition-reference: ${name} is listed twice`);
    }
    TEST_TYPE_REFERENCE[name] = {
      reads: spec.reads || [],
      boolean: spec.boolean,
      timing: spec.timing,
      scope: spec.scope,
      neverShared: Boolean(spec.neverShared),
      usesBuilder: Boolean(spec.usesBuilder),
      separators: spec.separators || [],
      note: notes[name] || spec.note || "",
      tested: TESTED[name] || "",
      broken: BROKEN[name] || "",
    };
  }
}

// The one difference the dev team found on 2026-12-01 between `main` and the release of
// that day, 124731. On 2026-12-23 it said that 124755 has the change too. The same change
// alters which intel points count as having metal, which the HaveFullPlanetIntel note
// describes.
const SPOT_RADIUS =
  " Only the spots inside the base's radius count in build 124755 and later. Build " +
  "124743 and older take a base's spots from a square box around that radius, so a " +
  "spot up to about 1.7 times the radius away can count.";

const FROM_BUILDER =
  " The path starts where the builder stands, not at the base. Two builders that reach " +
  "the condition at one base in one tick share the answer (PA bug 1796), so a land " +
  "fabber that cannot reach a spot can refuse the Commander one that it could reach.";

// Economy

const POTENTIAL =
  "Production divided by potential drain, compared with `value0`. Potential drain " +
  "is a worst case in which every builder runs flat out: every finished fabber and " +
  "Commander, busy or idle, at 85% of its build-arm rate for air units and 78% for " +
  "the rest; every finished factory at 90%, but only on planets where the AI has " +
  "enemies or could send land units to a planet that asked; and the energy of each " +
  "pair of finished teleporters, so a single one adds nothing. The energy that " +
  "other finished units use all the time, such as radars, radar jammers, and radar " +
  "satellites, is not in it. With no potential drain the value is 2, and with no production it is 0. " +
  "It is then adjusted for builds assigned but not finished: a pending structure " +
  "adds its production and subtracts its upkeep and build arm.";
const CURRENT =
  "Production divided by what all builders and buildings ask for now, compared with " +
  "`value0`. In a stall that is more than what is spent, so the value falls below 1. " +
  "It reads 2 when nothing is asked for, and 0 when nothing is produced.";
const NO_STORAGE =
  " With no storage at all it has no value, and only `!=` passes.";
const DESIRE =
  "The desire is one flag for the whole AI, not a reading of the economy. A failed " +
  "`CanAffordPotentialDrain` sets it for the resource that was short, and a failed " +
  "`CanAffordBuildDemand` can. Only one thing clears it: assigning a build that " +
  "changes the economy, which clears both resources whatever was built. A " +
  "factory's order for a unit with a build arm, such as a fabber, does it too. It never " +
  "times out. So which entries run those two checks, and in what order, decides " +
  "whether it ever turns on.";

add(
  [
    "PotentialEnergyEfficiency",
    "PotentialMetalEfficiency",
    "CurrentEnergyEfficiency",
    "CurrentMetalEfficiency",
    "MetalStorageFrac",
    "EnergyStorageFrac",
  ],
  { reads: COMPARE, boolean: "ignored", timing: "tick", scope: "base" },
  {
    PotentialEnergyEfficiency: POTENTIAL,
    PotentialMetalEfficiency: POTENTIAL,
    CurrentEnergyEfficiency: CURRENT,
    CurrentMetalEfficiency: CURRENT,
    MetalStorageFrac:
      "The fraction of metal storage that is full." + NO_STORAGE,
    EnergyStorageFrac:
      "The fraction of energy storage that is full." + NO_STORAGE,
  }
);
add(
  ["DesireMetal", "DesireEnergy"],
  { boolean: "ignored", timing: "tick", scope: "base" },
  {
    DesireMetal: "Passes while the AI's metal desire is set. " + DESIRE,
    DesireEnergy: "Passes while the AI's energy desire is set. " + DESIRE,
  }
);
add(["CanAffordPotentialDrain"], {
  reads: ["string0"],
  boolean: "ignored",
  timing: "tick",
  scope: "base",
  note:
    "Passes if energy and metal efficiency are both at or above the " +
    "personality's `energy_drain_check` and `metal_drain_check` with that " +
    "unit added to what is already planned, as if it were finished. What is " +
    "added is its running cost and the drain of its own build arm, at 78% of its " +
    "rate for a mobile unit, 85% for an air unit, and 90% for a structure. The " +
    "cost to build it and what it will produce are not. So for a " +
    "building with no build arm and no upkeep, the test only asks whether " +
    "the present plans can be paid for. The unit map key is case-sensitive, " +
    "and the check is on what it resolves to: a type expression that matches " +
    "exactly one unit counts as that unit. A key that is missing, or that " +
    "matches no unit or more than one, switches the condition off.",
});
add(["CanAffordBuildDemand"], {
  boolean: "ignored",
  timing: "tick",
  scope: "base",
  neverShared: true,
  usesBuilder: true,
  note:
    "Uses the builder's build arm and the entry's `to_build`, against the " +
    "personality's `energy_demand_check` and `metal_demand_check`. It compares " +
    "production with current demand plus the build arms of fabbers that have an " +
    "order but have not reached their target, anything assigned earlier in the " +
    "same update, and the new build arm; storage may then cover the gap: " +
    "what would be stored at the end of the build may fall below 0 by at " +
    "most the part of the storage that the check leaves, so a tenth of it " +
    "with a check of 0.9. With spare metal income and enough energy it " +
    "passes outright. Fails if the builder has no build arm.",
});
add(
  ["MetalStorageToProductionRatio", "EnergyStorageToProductionRatio"],
  { reads: COMPARE, boolean: "ignored", timing: "tick", scope: "planet" },
  {
    MetalStorageToProductionRatio:
      "The size of the AI's metal storage, full or not, divided by its metal " +
      "production per second. How much is stored is not read: " +
      "`MetalStorageFrac` reads that. With zero production the ratio is " +
      "infinite or undefined.",
    EnergyStorageToProductionRatio:
      "The size of the AI's energy storage, full or not, divided by its " +
      "energy production per second. How much is stored is not read: " +
      "`EnergyStorageFrac` reads that. With zero production the ratio is " +
      "infinite or undefined.",
  }
);
const ECO_FIRST =
  " The first of each is the first unit in `/pa/units/unit_list.json`, in file " +
  "order, that matches `(Land | Air | Naval) & Advanced & Factory` or " +
  "`(Land | Air | Naval) & Advanced & Fabber`, and its drain is its build arm's " +
  "`construction_demand.metal`, not its build cost. In a normal game every army of " +
  "every faction uses that one list, so the result does not depend on the AI's " +
  "faction. In the stock list the two are the Advanced Air Factory and the Advanced " +
  "Fabrication Aircraft, 45 + 54 = 99 metal per second. With the engine's default " +
  "multipliers the test then needs about 129 metal per second, or about 84 when " +
  "alone. Energy is not tested. A mod changes the sum by " +
  "changing which unit comes first in the list, for example by reordering it, or " +
  "by changing those units' build arms.";
add(["HaveEcoForAdvanced"], {
  boolean: "expected",
  timing: "tick",
  scope: "planet",
  note:
    "True when metal income is at least the drain of the first advanced factory plus " +
    "the first advanced fabber, times the personality's `adv_eco_mod`, or its " +
    "`adv_eco_mod_alone` when the AI is alone on the planet." +
    ECO_FIRST +
    " Every Queller " +
    "personality sets `adv_eco_mod_alone` to 0, so the test always passes when " +
    "alone. False if the AI has no advanced factory type.",
});

// Unit counts

// Shared by the two base counts, which search the same way.
const BASE_SEARCH =
  "A structure still under construction counts. A dead unit does not, and neither " +
  "does a unit that a factory is still building. There is no layer filter: every " +
  "unit of the listed types inside the search shape counts, whether it is on the " +
  "ground, on or under water, in the air or in orbit. How the unit types move sets " +
  "the shape, and it goes by movement, not by the `Air` unit type. If any type in " +
  "the expression moves by air or in orbit, the shape is a column of the search " +
  "radius, from the planet's lowest ground up to orbital height above the base's " +
  "centre. Otherwise it is a ball of the search radius around the base's centre. " +
  "On a planet with a surface the base's centre is on the ground and the orbital " +
  "layer is 400 above the planet's radius, so the ball reaches air units and " +
  "submerged units there. At " +
  "a gas giant the AI's bases are at orbital height, so the ball finds orbital " +
  "structures with any expression. In TITANS the Kessler moves in orbit and has " +
  "the `Structure` and `OrbitalDefense` types, so an expression that matches it " +
  "uses the column.";

const UNFINISHED =
  "`boolean` false, the default, counts finished units only; true also counts units " +
  "still being built. The wiki says the reverse.";

add(
  ["UnitCount", "UnitCountOnPlanet", "AlliedUnitCountOnPlanet"],
  {
    reads: [...UNITS, ...COMPARE],
    boolean: "special",
    timing: "2s",
    scope: "planet",
  },
  {
    UnitCount: "Counts the AI's own units anywhere. " + UNFINISHED,
    UnitCountOnPlanet:
      "Counts the AI's own units on this planet. " + UNFINISHED,
    AlliedUnitCountOnPlanet:
      "Counts allies' units on this planet, not the AI's own. " + UNFINISHED,
  }
);
add(
  ["UnitRatio", "UnitRatioOnPlanet"],
  {
    reads: [...RATIO_UNITS, ...COMPARE],
    boolean: "ignored",
    timing: "2s",
    scope: "planet",
  },
  {
    UnitRatio:
      "The AI's own units anywhere, unfinished ones included. If the denominator " +
      "count is 0, the result is the numerator count.",
    UnitRatioOnPlanet:
      "The AI's own units on this planet, unfinished ones included. If the " +
      "denominator count is 0, the result is the numerator count.",
  }
);
add(["UnitPoolCount"], {
  reads: [...UNITS, ...COMPARE],
  boolean: "special",
  timing: "2s",
  scope: "base",
  note:
    "Counts units in this planet's unit pool - see " +
    "[the unit pool](ai-engine.md#the-unit-pool) for what enters and leaves it. " +
    "A unit carried in a transport or loaded in a unit cannon is counted, though " +
    "it cannot be drafted. `boolean` true counts idle units only; " +
    "the wiki says it restricts the count to fully built units. Units still waiting " +
    "to roll off a factory are never counted.",
});
add(["UnitPoolRatio"], {
  reads: [...RATIO_UNITS, ...COMPARE],
  boolean: "special",
  timing: "2s",
  scope: "base",
  note:
    "Pool counts as a ratio. If the denominator count is 0, the result is the " +
    "numerator count. `boolean` true counts idle units only, for both counts.",
});
add(["UnitCountInBase"], {
  reads: [...UNITS, ...COMPARE],
  boolean: "ignored",
  timing: "2s",
  scope: "base",
  note:
    "The unit types are looked up against every army's units. `string0` is " +
    "ignored, as `value1` is. The search radius is the base's outer radius, at " +
    "most about 283, so on a planet with a surface the ball never reaches the " +
    "orbital layer. " +
    BASE_SEARCH,
});
add(["UnitCountAroundBase"], {
  reads: ["string0", "value0", "value1", "compare0", ...UNITS],
  boolean: "ignored",
  timing: "2s",
  scope: "base",
  note:
    "`string0` is the alliance: `Ally` counts the AI's own and allied units, `Enemy` " +
    "counts hostile armies' units, and any other value, or none, switches the " +
    "condition off; the wiki says it defaults to allies. `value0` is the radius from " +
    "the base centre, with no upper limit, unlike the `range` of a placement rule. " +
    "The count is compared with `value1` using `compare0`. The unit types are looked " +
    "up against every army's units. A unit counts if the AI can see it or holds it " +
    "as a ghost or radar blip. The search radius is `value0`, so on a planet with " +
    "a surface a `value0` above about 400 makes the ball reach the orbital layer. " +
    BASE_SEARCH,
});
add(["UnitCountPerPlanetRadius"], {
  reads: [...UNITS, ...COMPARE],
  boolean: "ignored",
  timing: "2s",
  scope: "base",
  note:
    "Compares the number of the AI's finished units on the planet with the planet " +
    "radius divided by `value0`, rounded down. `value0` must be above 0; 0 or a " +
    "negative number gives an undefined result.",
});
add(["UnitCountInCelestialTransit"], {
  reads: [...UNITS, ...COMPARE],
  boolean: "ignored",
  timing: "tick",
  scope: "planet",
  note:
    "Counts the units of the AI's platoons that are on a task to move to another " +
    "planet, from the start of the task to its end. A unit that has not left yet, or " +
    "that waits at a teleporter, counts.",
});
add(
  ["MetMinBasicFabberCount", "MetMinAdvancedFabberCount"],
  { boolean: "expected", timing: "tick", scope: "base" },
  {
    MetMinBasicFabberCount:
      "True when the AI's units on this planet that match " +
      "`Fabber & Basic & (Tank | Bot | Air | Naval)`, finished or not, number at " +
      "least the personality's `min_basic_fabbers`, times its " +
      "`fabber_alone_on_planet_mod` when the AI is alone on the planet. The wiki " +
      "leaves out naval. The stock matches are the Fabrication Vehicle, Bot, " +
      "Aircraft and Ship. The Orbital Fabrication Bot, the Stitch and the Barnacle " +
      "do not match.",
    MetMinAdvancedFabberCount:
      "True when the AI's units on this planet that match " +
      "`Fabber & Advanced & (Tank | Bot | Air | Naval)`, finished or not, number at " +
      "least the personality's `min_advanced_fabbers`, times its " +
      "`fabber_alone_on_planet_mod` when the AI is alone on the planet. The wiki " +
      "leaves out naval. The stock matches are the advanced vehicle, bot, aircraft " +
      "and ship fabbers and the TITANS Colonel.",
  }
);

// Threat and enemy knowledge

const RATIO_RULE =
  "`string0` is the enemy's influence type and `string1` the friendly one. The " +
  "result is the enemy threat divided by the friendly threat; if the friendly threat " +
  "is 0 or less, it is 2 when there is any enemy threat and 0 otherwise. ";
const ALLIED_SIDE =
  " The allied threat is this planet's total for every friendly unit the AI " +
  "tracks: its own army's and its allies'.";

add(
  [
    "GravWellThreat",
    "SystemThreat",
    "PlanetThreat",
    "FocusTargetThreat",
    "PlanetHighestEnemyArmyThreat",
  ],
  { reads: INFLUENCE, boolean: "ignored", timing: "2s", scope: "planet" },
  {
    GravWellThreat:
      "Meant to total the enemy threat across the planets in the same gravity well. " +
      "As written, it adds this planet's enemy threat once for each matching live " +
      "planet the AI tracks, and never reads the other planets' own threat. Which " +
      "planets match: on a planet that orbits the sun, only its moons, so with no " +
      "moon the result is always 0; on a moon, the moon itself, its planet, and that " +
      "planet's other moons.",
    SystemThreat:
      "The enemy threat summed over every live planet the AI tracks. A " +
      "hidden unit that has left its planet counts until the AI forgets it.",
    PlanetThreat:
      "The enemy threat on this planet, from remembered enemy units that are on " +
      "it. The other planet totals also count enemy units in space that the AI has " +
      "seen heading there.",
    FocusTargetThreat:
      "The focus-target army's threat on this planet. The AI picks its first " +
      "focus target about 5 minutes into the game, so until then this test " +
      "passes, without reading `string0` or comparing. It picks again every " +
      "5 minutes while it has a base on the planet that is not Inactive, and at " +
      "once when that army is defeated or becomes an ally. It takes the army with " +
      "the most known `Economy` there, counted up to double for a near one, " +
      "and a quarter more for the present target. With `go_for_the_kill`, it " +
      "goes for an army with less than 65% of the average, or none there at " +
      "all, but a stronger one takes the focus back at the next pick. So the " +
      "answer can change every 5 minutes although nothing on the planet did " +
      "([`go_for_the_kill`](ai-engine.md#go_for_the_kill)). Before build 124761 it can " +
      "pick a neutral army of the map, whose damage types then read as 0.",
    PlanetHighestEnemyArmyThreat:
      "The highest threat of any single enemy army on this planet. A neutral " +
      "army doesn't count here, though it does in `PlanetThreat`.",
  }
);
add(["BaseThreat"], {
  reads: INFLUENCE,
  boolean: "ignored",
  timing: "2s",
  scope: "base",
});
add(
  [
    "GravWellToPlanetThreatRatio",
    "SystemToPlanetThreatRatio",
    "PlanetThreatRatio",
  ],
  { reads: INFLUENCE_RATIO, boolean: "ignored", timing: "2s", scope: "planet" },
  {
    GravWellToPlanetThreatRatio:
      RATIO_RULE +
      "Here: the enemy threat summed over the planets in the same gravity " +
      "well, divided by the allied threat on this planet. Each planet's own " +
      "threat is read. On a planet that orbits the sun, the sum takes in its " +
      "moons and leaves out the planet itself, so with no moon the enemy " +
      "side is 0. On a moon, it takes in the moon, its planet, and that " +
      "planet's other moons." +
      ALLIED_SIDE,
    SystemToPlanetThreatRatio:
      RATIO_RULE +
      "Here: the enemy threat over every tracked planet, divided by the allied " +
      "threat on this planet." +
      ALLIED_SIDE,
    PlanetThreatRatio:
      RATIO_RULE +
      "Here: the enemy threat divided by the allied threat, both on this " +
      "planet. Unlike `PlanetThreat`, the enemy side also counts units in " +
      "space that the AI has seen heading here." +
      ALLIED_SIDE,
  }
);
add(
  [
    "BaseThreatRatio",
    "FocusTargetThreatRatio",
    "PlanetHighestEnemyArmyThreatRatio",
  ],
  { reads: INFLUENCE_RATIO, boolean: "ignored", timing: "2s", scope: "base" },
  {
    BaseThreatRatio:
      RATIO_RULE +
      "Here: the hostile threat divided by the friendly threat, both within the " +
      "base's outer radius.",
    FocusTargetThreatRatio:
      RATIO_RULE +
      "Here: the focus target's threat divided by the AI's own army's threat on " +
      "this planet. With no focus target, as in the first 5 minutes, the " +
      "enemy threat counts as 0. How the AI picks one is in the note on " +
      "`FocusTargetThreat`.",
    PlanetHighestEnemyArmyThreatRatio:
      RATIO_RULE +
      "Here: the strongest enemy army's threat divided by the AI's own army's " +
      "threat on this planet.",
  }
);
add(["BaseThreatened"], {
  boolean: "expected",
  timing: "tick",
  scope: "base",
  note:
    "True when the base's status is anything but Active. The statuses are Active, " +
    "Alerted, Threatened and Inactive, the last meaning overrun, or left with no " +
    "factories and no economy. Every five seconds a base with no enemy " +
    "`AntiSurface` threat in its outer radius, about 1.4 times the base radius, " +
    "becomes Active; any amount above zero makes it Alerted or worse. An ordinary " +
    "fabber build only tries Active bases, so this cannot be true there. It can be " +
    "true for a Commander held to the main base, which tries that base whatever " +
    "its status, and in a factory build, which measures the " +
    "factory's own base. A Colonel has no Commander type, so it is an ordinary " +
    "fabber here.",
});
add(["DistFromNearestEnemyThreat"], {
  reads: COMPARE,
  boolean: "ignored",
  timing: "2s",
  scope: "base",
  note:
    "The distance from the base to the nearest known enemy on the " +
    "`EconomyProduction` threat layer, neutral armies included. Infinite " +
    "when none is known.",
});
add(["HaveSeenEnemyUnits"], {
  reads: UNITS,
  boolean: "expected",
  timing: "2s",
  scope: "base",
  note:
    "True when the AI has ever seen units of those types on this planet. It " +
    "is a permanent record, not current memory. A unit first known from " +
    "radar is recorded when the AI first sees it. In build 124731 and older it never " +
    "was, and a game on that build [showed it]" +
    "(factions.md#what-the-atropa-waits-for). A unit that the AI already " +
    "had in sight when it arrived is missed, until it leaves that sight and " +
    "the AI then sees it again on the planet. That is a unit that flies in through " +
    "space by itself while the AI or an ally has a living Commander, because " +
    "such an army [sees everything in space](ai-engine.md#threat-memory). A " +
    "unit that a transport or a Unit Cannon brings through space is missed for the same " +
    "reason, if it is put down where the AI or an ally has sight. A unit that " +
    "uses a teleporter is missed only if it was in such sight on both " +
    "planets. One that comes out or is put " +
    "down unseen is recorded when the AI first sees it. A unit that is " +
    "always visible, such as a Helios or a " +
    "Ragnarok, is never recorded. The test does not check whose unit it is, " +
    "so the dev team expects an ally's units to be recorded too. The types " +
    "are looked up against every army's units. An empty expression is never " +
    "true.",
});
add(["HaveHadANukeEvent"], {
  boolean: "expected",
  timing: "2s",
  scope: "base",
  note:
    "True once an enemy's nuke has hit this planet, for the rest of the game. The " +
    "nukes of the AI and its allies don't count, and neither does an enemy nuke " +
    "that was shot down. A missile is a nuke here only if its ammo has the " +
    '`signal_type` `"nuke"`.',
});

// Planets and presence

const PRESENCE =
  " Reads the AI's remembered picture of the enemy. It passes on remembered threat " +
  "of those kinds above zero, or on any remembered enemy unit of a matching type, " +
  "so a unit with no threat value, such as a factory, counts, and so does a " +
  "radar-only contact the AI has never identified.";

add(
  ["AloneOnPlanet", "EnemyPresenceOnPlanet"],
  { boolean: "expected", timing: "tick", scope: "planet" },
  {
    AloneOnPlanet:
      "True only if the AI has had sight or radar over every [intel " +
      "point](ai-engine.md#intel-points) - every one with a metal or energy spot, on " +
      "a planet that has spots - and its list of armies on the planet is empty. " +
      "Every army that is not friendly can be on that list, neutral ones too. On a " +
      "starting planet they all start on it. An army comes off at most every 30 " +
      "seconds, while intel over the whole " +
      "planet is fresh, when it has nothing remembered with land, air or naval " +
      "value: mobile units, ground defences and teleporters. So an enemy left with " +
      "only economy buildings and factories does not stop it. An army goes back on " +
      "at once when what the AI sees of one of its land, air, or naval units " +
      "changes, so the test can turn false for 30 seconds or longer when a unit " +
      "passes through. **Reported (dev " +
      "team), 2026-12-26:** on a planet with metal that the army doesn't start on, " +
      "the first of those two needs no scouting. The AI asks it once, in its first " +
      "update, before it has counted any metal spot, and the yes stays for the " +
      "whole game, in the release of that day (124755) too. **Tested** on build " +
      "124758, in nine headless games, while the AI knew of no enemy and had not " +
      "seen the whole planet: true on arrival on planets with metal that are not " +
      "marked as starting planets, and false on starting planets and on two " +
      "unmarked planets without metal. `HaveFullPlanetIntel` asks for scouting, but " +
      "it goes false again once the intel gets old.",
    EnemyPresenceOnPlanet: "Enemy land, air or naval presence." + PRESENCE,
  }
);
add(
  [
    "EnemySurfacePresenceOnPlanet",
    "EnemyAirPresenceOnPlanet",
    "EnemyOrbitalPresenceOnPlanet",
  ],
  { boolean: "expected", timing: "tick", scope: "base" },
  {
    EnemySurfacePresenceOnPlanet:
      "Enemy land, naval or sub presence." + PRESENCE,
    EnemyAirPresenceOnPlanet: "Enemy air presence." + PRESENCE,
    EnemyOrbitalPresenceOnPlanet:
      "Enemy orbital presence; a unit cannon counts as orbital. An army with a " +
      "living Commander [sees every unit in orbit](ai-engine.md#threat-memory), so " +
      "those need no scouting. An Orbital Launcher or a unit cannon stands on the " +
      "ground and does need it. The test misses a Helios, which is always visible." +
      PRESENCE,
  }
);
add(
  [
    "HaveFullPlanetIntel",
    "PlanetHasUseablePlanetWeapon",
    "PlanetIsGasGiant",
    "PlanetIsMainEcoBase",
    "PlanetIsRespawnable",
  ],
  { boolean: "expected", timing: "2s", scope: "planet" },
  {
    HaveFullPlanetIntel:
      "True when every [intel point](ai-engine.md#intel-points) that matters " +
      "has been seen recently by radar or vision, the AI's or an ally's. On " +
      "a planet with spots, only points with a spot that counts within one " +
      "base radius matter; on one with none, and on a gas giant, every point " +
      "does. Recently is one second for every 10,000 square units of " +
      "surface: about 5 minutes at radius 500 and about 21 at radius 1000. " +
      "In build 124755 and later, a spot counts for a point only if its " +
      "centre is inside that radius; build 124743 and older count spots up " +
      "to about 1.7 base radii away. Which spots count: in builds 124755 to " +
      "124758, metal spots, and energy spots if the AI's unit map names a " +
      "unit under `GeothermalPlant`, as the stock TITANS map and this mod's " +
      "do. From build 124761, each kind of spot that the army has a building " +
      "for.",
    PlanetHasUseablePlanetWeapon:
      "True when the planet has control points and every one it started with " +
      "still exists. Free points, built Catalysts, who controls the weapon and " +
      "whether it is ready to fire are not checked, and nothing about the AI " +
      "enters into it. Control points cannot be damaged or reclaimed, so in " +
      "practice it means a metal planet of radius 500 or more, which is where the " +
      "game places them. The fact is refreshed once a second. False on a gas giant.",
    PlanetIsGasGiant: "True when this planet has no terrain.",
    PlanetIsRespawnable:
      "Reads only the planet's `respawn` setting from the system file.",
  }
);
// Corrected by the dev team on 2026-12-03 (PR #253 has the game). The four tests share
// one planet search and differ in two rules.
const OTHER_PLANET_SEARCH =
  " The planet the test is evaluated for is never looked at. The test runs the " +
  "same planet search as the tasks which move a fabber, an orbital fabber or a " +
  "transport to another planet, and it is true when that search finds a planet. " +
  "Each task matches one test: see [which planet, and which test fits which " +
  "task](ai-engine.md#which-planet-and-which-test-fits-which-task). Only live " +
  "planets count, and not one that is on a collision course, is the target of a " +
  "planet or a planet weapon, or has a Ragnarok of the AI's on it. The AI does not " +
  "learn of another army's Ragnarok, which is always visible. The AI " +
  "holds a planet " +
  "when it has an active base there, one whose status is not Inactive, and a " +
  "fabber of its own on the planet or on its way there. The Commander never " +
  "counts as that fabber. At the planet's base check - every 5 s while any base " +
  "on the planet is Active, Alerted or Threatened, and every 30 s while all of " +
  "them are Inactive - the AI switches off every base on a " +
  "planet where it has no fabber, no Commander, fewer than 10 units of the kinds " +
  "platoons use, no teleporter and no factory in an active base. Any new unit of " +
  "the AI's switches its nearest base back on at once, so a base can be active " +
  "for a few seconds and then go off again. So tanks, energy plants or a factory " +
  "with no fabber do not hold a planet. A base is also switched off when enemy " +
  "surface threat near it is more than 3 times the threat of the structures of " +
  "the AI and its allies there and more than all allied threat there, or when it is under " +
  "any enemy surface threat with no factory and no metal or energy producer, " +
  "unless it has a teleporter.";
const PROBABLY_OVERRUN =
  "a planet that is probably overrun is not one to occupy: the AI has seen " +
  "an army there that is not an ally, has no active base there, and has not had " +
  "full intel of it for longer than its surface area divided by 5000, in seconds. " +
  "On a planet marked as a starting planet, every army that is not an ally counts " +
  "as seen from the start of the game. Current threat is not checked. " +
  "**`Read (source).`** That is what the rule is for, but it never applies on a " +
  "planet with a radius above about 110 (PA bug 2656). The time runs from the AI's " +
  "last check for " +
  "full intel, whatever the answer was, or from the first such army there if that is " +
  "later, and the check comes at least every 30 seconds. So where every other planet is " +
  "that large, this test passes whenever the one without `Safe` does.";

add(
  [
    "PlanetWithoutPresence",
    "SafePlanetWithoutPresence",
    "PlanetOrGasGiantWithoutPresence",
    "SafePlanetOrGasGiantWithoutPresence",
    "PlanetWithoutFabberWithTeleporter",
    "PresenceOnOtherPlanet",
    "WantCommanderOffPlanet",
    "WantCommanderOffPlanetByTeleporter",
    "PlanetCanBeUsedAsKineticWeapon",
    "HaveThrustToMovePlanet",
    "NoWhereToRun",
    "UnableToExpand",
  ],
  { boolean: "expected", timing: "tick", scope: "planet" },
  {
    PlanetWithoutPresence:
      "True when another live planet is not held by the AI. Gas giants are " +
      "excluded, and an orbital fabber does not hold a planet." +
      OTHER_PLANET_SEARCH,
    SafePlanetWithoutPresence:
      "The `PlanetWithoutPresence` note applies, with one more rule: " +
      PROBABLY_OVERRUN,
    PlanetOrGasGiantWithoutPresence:
      "The `PlanetWithoutPresence` note applies, with two differences: gas giants " +
      "are included, and an orbital fabber counts as the fabber that holds a planet.",
    SafePlanetOrGasGiantWithoutPresence:
      "The `PlanetOrGasGiantWithoutPresence` note applies, with one more rule: " +
      PROBABLY_OVERRUN,
    PlanetWithoutFabberWithTeleporter:
      "True when another live planet has a finished teleporter of the AI's, " +
      "but no fabber on it or on its way through a teleporter. Air and naval " +
      "fabbers count, orbital fabbers and the Commander don't. A fabber in a " +
      "transport doesn't count while it is in space, so the test can be true " +
      "until it arrives.",
    PresenceOnOtherPlanet:
      "True when another live planet has an active base. With `boolean` false it " +
      "passes only if other planets exist and none of them has an active base.",
    WantCommanderOffPlanet:
      "False whenever the personality disables commander danger responses, or the " +
      "AI has no Commander on this planet. True at once if the planet is a weapon or " +
      "the target of one, or if the AI has chosen it as either and waits. Otherwise " +
      "all of these must hold. The AI " +
      "knows of another army here. The enemy's `AntiSurface` on the whole planet is " +
      "more than that of the AI's own side. Another planet is safer: 1.25 times its " +
      "threat, worked out in the same way, is less than the threat here, it is not a " +
      "gas giant, a planet weapon, or a target of one, and it is not probably overrun, " +
      "a rule that hardly ever applies (see the `SafePlanetWithoutPresence` note). It " +
      "needs no base of the AI's. How " +
      "close the enemy is to the Commander, the Commander's health, and the state of " +
      "the main base are not read. Nothing is remembered, so it turns false as soon " +
      "as one of these stops holding.",
    WantCommanderOffPlanetByTeleporter:
      "The `WantCommanderOffPlanet` note applies, with one more rule: the safer " +
      "planet has a finished teleporter of the AI's. That rule does not apply when " +
      "this planet is used as a weapon or is the target of one. It does not check for " +
      "a teleporter on this planet.",
    PlanetCanBeUsedAsKineticWeapon:
      "True when all of these hold. The system gives the planet a required thrust " +
      "above 0. More than two planets are alive, counting this one, gas giants and " +
      "asteroids. The planet is not on a collision course, is not the target of one " +
      "or of a planet-weapon shot, and has no Ragnarok on it that the AI knows of. " +
      "In practice that is only its own: another army's is always visible, and [the " +
      "AI takes no note of such a unit](ai-engine.md#threat-memory). If the planet has control points, an enemy " +
      "controls all of them: on a metal planet nobody holds, or one the AI or an " +
      "ally holds, it is false. Apart from who holds the Catalysts and that " +
      "Ragnarok, nothing on the planet is looked at: not the AI's Commander, its " +
      "bases, allies or enemies. Size, being a starting planet and having a target " +
      "to hit play no part. Building engines does not change it, nor does a move to " +
      "a new orbit that is not a collision course. An asteroid is treated the same, " +
      "and so is a gas giant: true only if the system gives it a required thrust. A " +
      "destroyed body stops counting about 2 s after the impact, or about 0.67 s " +
      "for the body that was launched, and a body that starts destroyed or waits " +
      "to respawn counts only while it exists.",
    HaveThrustToMovePlanet:
      "True when the AI's army controls the planet's thrust: its own finished " +
      "engines reach the required thrust, no other army, ally or enemy, has more " +
      "(on a tie the army listed first in the game wins), and it leads every " +
      "non-allied army by at least the required thrust. Allies' engines do not add " +
      "to the AI's, and an engine under construction does not count. Each Halley " +
      "gives 1 thrust.",
    NoWhereToRun:
      "Set at the planet's base check, every 5 s, or every 30 s when every base on " +
      "the planet is Inactive. It becomes true when the main base is Inactive and " +
      "either every other base on the planet is Inactive too, so the AI sets the " +
      "main base back to Active, or the " +
      "main base was lost before, within 3 minutes of the first loss in a series; " +
      "in that case it is true even if another base takes over as main. A base that " +
      "is Alerted or Threatened can take over as main, and keeps its status; a main " +
      "base that is Alerted or Threatened is never set back to Active (the dev " +
      "team's second correction of 2026-12-03). It " +
      "becomes false at the first check that finds the main base anything but " +
      "Inactive, or when " +
      "the AI has no presence left on the planet: no fabbers, no Commander, fewer " +
      "than 10 army units, no teleporters, no factories. The Commander evacuation " +
      "checks do not read it. It works the same on a gas giant, for bases the AI " +
      "has there.",
    UnableToExpand:
      "True when the AI wants a new base on this planet, finds no place for " +
      "it, and has failed for `unable_to_expand_delay` seconds in all. Those " +
      "seconds add up over the game and never go back to 0. The wait of " +
      "`per_expansion_delay` comes first. It counts only the seconds in " +
      "which a base is wanted, and starts again only after a base is founded " +
      "this way. Updated once a second, while the AI has a base on the " +
      "planet that is not Inactive and a fabber or Commander there, orbital " +
      "fabbers included; otherwise it keeps its last value. When a base is " +
      "wanted, and where it goes: [when the AI founds a new " +
      "base](ai-engine.md#when-the-ai-founds-a-new-base).",
  }
);
add(["PlanetCount"], {
  reads: COMPARE,
  boolean: "ignored",
  timing: "tick",
  scope: "planet",
  note: "The number of live planets in the system.",
});
add(["SpawnablePlanetCount"], {
  reads: COMPARE,
  boolean: "ignored",
  timing: "tick",
  scope: "base",
  note: "The number of live starting planets.",
});

// Interplanetary help

const HELP_REQUEST =
  "Each planet holds at most one request of each kind. They are evaluated about " +
  "once a second, in every system with more than one live planet. The AI does not " +
  "have to be on more than one. A land or orbital request needs a base of the AI's " +
  "on the planet that asks, and one that is not Inactive. A recon request needs " +
  "nothing there: every planet with terrain can ask from the start, even one that " +
  "the AI has never been to. A request is " +
  "dropped when the need has gone, and counts as fulfilled as soon as another " +
  "planet sends help, not when the help arrives; a fresh one is raised if the need " +
  "remains. None times out.";
const OTHER_PLANET =
  " Every planet that asks sees the same request at once, and distance plays no " +
  "part. The test checks nothing about whether this planet can help, so the other " +
  "conditions in the group must.";
const FOCUS =
  "the open request from the planet with the highest focus priority. The " +
  "enemy's strength here is its `Land` plus a tenth of its non-orbital " +
  "`Economy`, and the AI's is the `Land` of its side. From the top: (1) a " +
  "Commander of the AI's or an ally's is there, and the enemy is stronger; " +
  "(2) an enemy Commander is known there, the planet with the weaker enemy " +
  "first; (3) the enemy has more than 1.25 times the AI's strength on a " +
  "planet with a planet weapon, or on one that engines can move; (4) all " +
  "others, by one number. Where the enemy has more than 1.25 times the AI's " +
  "strength, it is the number of spots that the AI can use plus the enemy's " +
  "lead. Elsewhere it is half of the enemy's strength, or 10 if neither side " +
  "has any. So a large, even fight can come before a small one that the AI " +
  "loses. A planet where the AI is alone has 0, the lowest. On a tie the " +
  "older request wins. A planet with its own request of that kind sees " +
  "another's only if that planet's priority is strictly higher.";

add(
  [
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
  { boolean: "expected", timing: "tick", scope: "planet" },
  {
    OtherPlanetNeedsReconAssistance:
      "True when another planet has an open recon request; it sees the oldest." +
      OTHER_PLANET,
    OtherPlanetNeedsLandUnitAssistance:
      "True when another planet has an open land-unit request. It sees " +
      FOCUS +
      OTHER_PLANET,
    OtherPlanetNeedsOrbitalUnitAssistance:
      "True when another planet has an open orbital-unit request. It sees " +
      FOCUS +
      OTHER_PLANET,
    OtherPlanetCanReceiveLandUnitAssistance:
      "True when another live planet has an unfulfilled land-unit request and a " +
      "finished teleporter. It passes if any planet qualifies, but the " +
      "`TeleportLandToPlanet` task takes the request with the highest focus " +
      "priority, which can be on a planet with no teleporter.",
    OtherPlanetCanProvideLandUnitAssistance:
      "True when another live planet can provide land units: the " +
      "`CanProvideLandUnitAssistance` note says when. One is enough.",
    CanProvideLandUnitAssistance:
      "True when this planet has an active base and a finished teleporter. " +
      "If it has an open request for land units itself, another planet with " +
      "a strictly higher focus priority must have one too. So it is false on " +
      "the planet that needs land units most.",
    ThisPlanetNeedsLandUnitAssistance:
      "True while this planet has an open request for land units. " +
      HELP_REQUEST +
      " This one needs a base on the planet that is not Inactive, and " +
      "`AloneOnPlanet` false. It is raised unless the AI's and its allies' `Land` " +
      "threat is at least 3 times the enemy's, or 10 times when another of the " +
      "AI's planets can feed units: one with an active base, a factory, and terrain, " +
      "where the AI is alone. The AI's units on their way count toward the 3 times, " +
      "but not toward the 10 times, so a request with such a planet stays open " +
      "whatever is coming. While the AI's side has no `Land` there at all, any known " +
      "enemy `Land` or `Economy` raises the request, and units on their way don't " +
      "close it. The enemy's side is its `Land` total, units " +
      "heading in included, plus a tenth of the `Economy` of its non-orbital units " +
      "that the AI has seen. A remembered enemy Commander always raises it. " +
      "`AntiSurface` plays no part, and a gas giant never asks.",
    ThisPlanetNeedsOrbitalUnitAssistance:
      "True while this planet has an open request for orbital units. " +
      HELP_REQUEST +
      " This one works as the land request does, with `Orbital` threat, a tenth " +
      "of the `Economy` of the enemy's orbital units, and a margin of 3 " +
      "times. Units on their way count once the AI's side has some `Orbital` " +
      "there. A gas giant can ask.",
    ThisPlanetNeedsReconAssistance:
      "True while this planet has an open request for recon. " +
      HELP_REQUEST +
      "This one uses no threat. It is raised on a planet with terrain unless " +
      "the AI has an `Orbital & Factory` structure there, has enough orbital " +
      "recon or scout units there, or has one on the way. An orbital " +
      "launcher counts as that structure, and so does one that is still " +
      "being built. The units are enough when the planet's radius divided by " +
      "their number is below 350. So a home planet with a launcher does not " +
      "ask, and a planet that the AI has never visited does.",
  }
);

// Pool units and attacks. The pool units are the units in this planet's unit pool that
// fit the platoon template the entry's `to_build` names.

const POOL =
  "The pool units are the ones that the platoon of the `to_build` template would " +
  "take from this planet's unit pool right now, so no more of a kind than the " +
  "template's `max_count`; the condition fails if the template does not exist or the " +
  "pool cannot fill it, or if the units have [no way of moving in " +
  "common](ai-engine.md#units-that-cannot-travel-together). ";
// Read from the source of builds 124756 and 124762.
const ANY_SURFACE =
  "`WL_AnySurface` does not mean the surface only: the test then looks for enemies " +
  "on every layer below the air that the pool units' weapons can hit, less what " +
  "the entry's [`target_layers`](ai-engine.md#target_layers) leaves out. So one " +
  "unit that can hit the seabed makes seabed targets count. Any other name is " +
  "read as written. ";
const RALLY =
  "`boolean` true starts from the naval rally point, false from the land one.";
// The dev team's answer of 2026-12-16, read from the labs build 124754 and `main`.
const NETWORK_PASS =
  " With the network, the condition passes if the network's best output at some " +
  "candidate place is at least 0.5. If that output's `outputToTypes` entry is " +
  "blank, as the stock `RunAway` entry is, it is struck off once and the " +
  "next-highest output is used. The entry is not used as a filter: whether enemies " +
  "of its types are at the place is not checked. A place needs [something of " +
  "value](ai-engine.md#an-army-without-scouts-stays-at-home), and for a group that " +
  "moves on the ground also a known enemy structure or Commander.";
const neuralAttack = (network) =>
  POOL +
  "Uses the `" +
  network +
  "` network. `string0` is the layer to attack, as on the plain test: only places " +
  "with enemies on that layer are considered, and only the platoon's weapons that " +
  "can hit that layer count, both for its range and for what the network sees of " +
  "its own strength. So bombers take `WL_AnySurface`, not `WL_Air`. It is " +
  "required: a missing, empty or unknown one switches the condition off, with no " +
  "default. " +
  ANY_SURFACE +
  "`string1` picks which of the enemy's data the network reads about the " +
  "target: `WL_Air` gives the enemy's air strength around it, which for bombers " +
  "is what they would fly into, and any other valid layer gives the enemy's " +
  "surface strength. It is read only when the network is loaded, and an unknown " +
  "or empty one then switches the condition off. Without the network the test " +
  "falls back to the plain `CanAttackWithPoolUnits` search and `string1` is not " +
  "used. " +
  "`unit_type_string0` is never used, but a mistake in it still counts as [a " +
  "mistake in an expression](ai-engine.md#mistakes-in-an-expression). `string2` is " +
  "not read, though the wiki documents it. " +
  RALLY +
  NETWORK_PASS;

add(["CanAttackWithPoolUnits"], {
  reads: ["string0"],
  boolean: "special",
  timing: "2s",
  scope: "planet",
  neverShared: true,
  note:
    POOL +
    "`string0` is the enemy layer to look for: only places where an enemy occupies " +
    "that layer are considered, and where a weapon of the pool units can hit it. An " +
    "unknown or empty one switches the condition " +
    "off. " +
    ANY_SURFACE +
    "`string1` and `unit_type_string0` are ignored. A place needs [something of " +
    "value](ai-engine.md#an-army-without-scouts-stays-at-home), but no structure. " +
    "It is refused when twice the enemy's damage a second there is more than the " +
    "group's own health plus the damage a second of the AI's side there: " +
    "`AntiSurface` for land units and ships, `AntiSub` too for ships, `AntiAir` for " +
    "aircraft, and `AntiOrbital` for orbital units. A group that holds only `hover`, " +
    "`hover-large`, `amphibious-large`, or `water-hover` units is not weighed: it " +
    "passes at any place that it can hit, however strong the enemy is. In stock " +
    "that is a template with nothing but Drifters, Locusts, Kaijus, Piranhas, an " +
    "Atlas, a Manhattan, or an Ares. " +
    RALLY,
});
add(
  [
    "CanAttackWithPoolUnitsLand",
    "CanAttackWithPoolUnitsBomber",
    "CanAttackWithPoolUnitsFighter",
  ],
  {
    reads: ["string0", "string1"],
    boolean: "special",
    timing: "2s",
    scope: "planet",
    neverShared: true,
  },
  {
    CanAttackWithPoolUnitsLand: neuralAttack("land_attack"),
    CanAttackWithPoolUnitsBomber: neuralAttack("bomber_attack"),
    CanAttackWithPoolUnitsFighter: neuralAttack("fighter_attack"),
  }
);
add(["CanProvideAirSupportWithPoolUnits"], {
  reads: ["string0", "string1", "string2", ...UNITS],
  boolean: "ignored",
  timing: "2s",
  scope: "planet",
  neverShared: true,
  note:
    POOL +
    "They must all move by air. `string0` names a neural network, such as " +
    "`fighter_attack`; if it is empty or names no loaded network the condition " +
    "fails without switching off. `string1` is the friendly layer and `string2` the " +
    "enemy layer, read only once the network is found; an unknown or empty one " +
    "switches the condition off. `unit_type_string0` filters the targets, not the " +
    "pool units: around each of the AI's platoons with an open air-support request " +
    "that no other fighter group is already answering, it selects the hostile units " +
    "of those types that the AI can see or holds as a ghost or radar blip. They are " +
    "the network's enemy input. An empty expression counts none, so the network " +
    "sees an empty enemy side. Every figure of the fighters that is above 0 then " +
    "reads 1, and the stock fighter networks give about 0.9 for that (computed), so " +
    "it passes whenever a request is open. The " +
    "condition passes if the network's best output is at least 0.5, with a blank " +
    "best output struck off once, and the platoon that opened the request must " +
    "still exist. Only a land " +
    "attack platoon opens a request, while it runs away from enemy units that " +
    "include aircraft - see [air-support requests](ai-engine.md#air-support-requests). " +
    "The expression goes through the same parser, with the same operator order, as " +
    "the other unit-type fields. The " +
    "condition decides only whether the platoon forms. The platoon's " +
    "`FighterAttack` task then searches again with fixed values: `fighter_attack`, " +
    "`WL_Air` for both layers, and `Mobile | Structure`. So a different " +
    "`unit_type_string0` changes when the AI forms the fighter platoon, not which " +
    "request the fighters answer.",
});

// Bases, build sites and factories

add(
  ["IsMainBase", "CanDeployLandFromBase", "CanDeployNavalFromBase"],
  { boolean: "expected", timing: "2s", scope: "base" },
  {
    IsMainBase: "True when this base is the planet's main base.",
    CanDeployLandFromBase:
      "A route test: true when land units (the small land movement class) can get from the base's rally spot to " +
      "any place the AI knows has enemy threat or economy. Before the AI knows " +
      "where any enemy is, it is true when the planet has land, except that on a " +
      "mirrored map it then tests a route to the mirrored start positions. The " +
      "route is recomputed at most every ten seconds.",
    CanDeployNavalFromBase:
      "A route test: true when naval units (the deep-water movement class) can get from the base's rally spot to " +
      "any place the AI knows has enemy threat or economy. Before the AI knows " +
      "where any enemy is, it is true when the planet has water, except that on a " +
      "mirrored map it then tests a route to the mirrored start positions. The " +
      "route is recomputed at most every ten seconds.",
  }
);
add(["DistFromMainBase"], {
  reads: COMPARE,
  boolean: "ignored",
  timing: "2s",
  scope: "base",
  note:
    "The surface distance from this base to the main base. Fails if there is no " +
    "main base.",
});
add(
  ["BaseHasEmptyMetalSpotForBasic", "BaseHasEmptyMetalSpotForAdvanced"],
  { boolean: "expected", timing: "tick", scope: "base" },
  {
    BaseHasEmptyMetalSpotForBasic:
      "True when the base has an open metal spot for a basic extractor." +
      SPOT_RADIUS,
    BaseHasEmptyMetalSpotForAdvanced:
      "True when the base has an open metal spot for an advanced extractor." +
      SPOT_RADIUS,
  }
);
add(
  ["CanFindMetalSpotToBuildBasic", "CanFindMetalSpotToBuildAdvanced"],
  { boolean: "expected", timing: "tick", scope: "base", usesBuilder: true },
  {
    CanFindMetalSpotToBuildBasic:
      "True when the builder can path close enough to one of the base's open basic " +
      "metal spots to build there. " +
      "Fails if the builder does not move by pathing." +
      SPOT_RADIUS +
      FROM_BUILDER,
    CanFindMetalSpotToBuildAdvanced:
      "True when the builder can path close enough to one of the base's open " +
      "advanced metal spots to build there. Fails if the builder does not move by " +
      "pathing." +
      SPOT_RADIUS,
  }
);

// Issue #205: a nuke silo and an anti-nuke silo in one base are both builders of a
// condition that carries one of these tests, and the first one checked in a tick sets
// the answer for the other. The dev team's workaround (2026-12-02) is a `string0` that
// differs between the two kinds of entry. Neither test reads it.
const SLOT_SHARING =
  " Identical conditions are shared, and the result is stored for each base and not " +
  "for each builder, so two factories in one base that reach the same condition in " +
  "one tick get the answer of the one checked first. A `string0`, which the test " +
  "does not read, keeps the conditions of two kinds of entry apart. Two factories " +
  "that are builders of the same entry still share. A base asks the factories " +
  "in its idle list, advanced ones first; the code sets no order among those, " +
  "and with many idle factories the order is not predictable.";

// The dev team's reading of the logs of the issue #205 games and of the code
// (2026-12-03). It is about Nuclear Missile Launchers and this test only.
const IDLE_LIST =
  " In the games of issue #205, by the dev team's reading of the logs and the " +
  "code, a base asked each Nuclear Missile Launcher in its idle list, and the " +
  "list, with two launchers in it, kept its order from pass to pass. A new launcher " +
  "is in the list until the AI's first missile order, and comes back when that " +
  "missile is finished. A launcher that fires and goes straight back to the " +
  "list keeps its place. If the AI's missile order reaches a launcher while its " +
  "attack order is still running, the launcher goes back in the list when the " +
  "attack order ends, and is then in the list while it builds. In the trials " +
  "the launcher asked first was the one that had filled first.";

add(["FactorySlotsEmpty"], {
  boolean: "expected",
  timing: "tick",
  scope: "base",
  usesBuilder: true,
  separators: ["string0"],
  note:
    "True when the builder holds no completed factory object and has no build " +
    "target." +
    SLOT_SHARING,
});
add(["CanFindControlPointToBuild"], {
  boolean: "expected",
  timing: "tick",
  scope: "planet",
  usesBuilder: true,
  note:
    "True when the builder can reach an open control point. Needs a `ControlModule` " +
    "unit map key, or the condition switches off.",
});
add(["AllMetalSpotsFull"], {
  boolean: "expected",
  timing: "tick",
  scope: "planet",
  note:
    "True when the main base, whatever its status, and every other base that is " +
    "Active have no open metal spot. An Alerted, Threatened, or Inactive base is not " +
    "read. Up to build 124758 a spot counts as open if it is open for the basic or " +
    "the advanced extractor. From build 124761 it is judged with the building that " +
    "the entry builds." +
    SPOT_RADIUS +
    " **Reported (dev team), 2026-12-26:** with the stock extractors, a spot with " +
    "the AI's own advanced extractor still counts as open here, because the basic " +
    "one lists it in `replaceable_units`. So it stays false when every spot in " +
    "those bases has one, in the release of that day (124755), build 124758, and " +
    "`main` (PA bug 2459). With the planned fix, a spot with the AI's own extractor is " +
    "open only if the army can build one there that makes more metal.",
});
add(["CanFindPlaceToBuild"], {
  reads: ["string0"],
  boolean: "ignored",
  timing: "tick",
  scope: "base",
  usesBuilder: true,
  note:
    "Passes if the builder can path to a build location for the unit `string0` " +
    "names, at this base, under the entry's `placement_rules`. The unit map key is " +
    "case-sensitive and must map to exactly one unit that needs no feature such as " +
    "a metal spot, or the condition switches off. Name the unit of the entry's own " +
    "`to_build`: the test reads the entry's own [list of " +
    "sites](ai-engine.md#the-threat-rule-and-canfindplacetobuild), which is made for " +
    "that unit and made again every 5 to 6 seconds at most. Fails if the planet's build " +
    "restrictions forbid the unit. It works in fabber builds only: in a factory " +
    "build it always fails, because a factory cannot path, and in a platoon build " +
    "there is no builder, so it must not be used there. Identical conditions are shared, so entries with " +
    "different `placement_rules` can reuse each other's result within one tick at " +
    "the same base.",
});
add(["FactoryHasOpenSlot"], {
  boolean: "ignored",
  timing: "tick",
  scope: "base",
  usesBuilder: true,
  separators: ["string0"],
  note:
    "Passes if the builder, a factory, has an open slot: an empty missile socket, " +
    "one for each of the unit's `factory.spawn_points`, so 1 on the Nuclear Missile " +
    "Launcher and 3 on the Anti-Nuke Launcher. A missile takes its socket as soon " +
    "as its construction starts." +
    SLOT_SHARING +
    IDLE_LIST,
});

// Fabbers and factories needed

const WANTS = "Passes when the AI's strategy logic wants another one.";
const FABBER_ALONE =
  " When the AI is alone on the planet, the fabber-to-factory ratio target and " +
  "the maximum fabber counts are multiplied by the personality's " +
  "`fabber_alone_on_planet_mod`.";
const NEED_FABBER =
  " The kinds are unit types: `Fabber & Tank`, `Fabber & Bot` or `Fabber & Air`, " +
  "with `Basic` or `Advanced`, so a modded fabber counts if its `unit_types` have " +
  "them. The test passes while the AI's fabbers of the kind divided by its factories " +
  "of the kind is below the fabber-to-factory ratio, both on this planet and with " +
  "unfinished ones. It fails while the planet has no factory of the kind. " +
  "`max_basic_fabbers` or `max_advanced_fabbers` limits the vehicle, bot, and air " +
  "fabbers of the tier together, not each kind. The first fabber of each kind may go " +
  "over it.";
const FACTORY_SHARES =
  " The formula is in " +
  "[the `percent_*` fields](ai-engine.md#the-percent_-fields).";
// The room check of NeedBasic*Factory, NeedAdvanced*Factory and NeedOrbitalLauncher.
const ROOM_CHECK =
  " Before the test passes, a base must have room for the factory. That check goes " +
  "by a unit-map name, not by the types. The name must resolve to exactly one unit " +
  "through the AI's unit maps, some loaded fabber build entry with a priority above " +
  "0 must have that unit as its `to_build`, and the unit's footprint must fit at the " +
  "base: half its `placement_size` and its `mesh_bounds` z, rounded up, its " +
  "`spawn_layers`, and the `buffer` of the entry named `Basic Bot Factory` (5 if " +
  "there is none). `area_build_separation` is not read. The check never asks whether " +
  "the army can build the unit, and the AI loads every fabber build file with no " +
  "faction filter. So where a faction mod's unit maps leave the names on the stock " +
  "units, as Legion's do, its army is measured with the stock unit's footprint. " +
  "The spot itself is chosen later, with the entry's own unit, by " +
  "`CanFindPlaceToBuild`. The check counts as passed until the base's first " +
  "placement scan for that footprint finishes.";
// The step on other planets, in the factory tests and in the two orbital ones.
const DEFER =
  "while this planet has both a factory and a fabber, no other planet may have a base " +
  "of the AI and a fabber but no factory (a Commander counts as a fabber here, an " +
  "orbital fabber does not, and missile launchers are not factories)";
const NEED_FACTORY =
  " The kinds are unit types: `(Factory & Construction & Tank & Basic) - Orbital` " +
  "for a basic vehicle factory (`Tank`, not `Vehicle`), the same with `Bot` for a " +
  "bot factory, and `Factory & Construction & Air & Basic` or `Naval`, without " +
  "`- Orbital`; the advanced tests have `Advanced`. A modded factory counts if its " +
  "`unit_types` have them." +
  ROOM_CHECK +
  " The names are `BasicVehicleFactory`, `BasicBotFactory`, `BasicAirFactory` and " +
  "`BasicNavalFactory`, and the advanced tests use the basic names. Room is not " +
  "enough for two kinds: a vehicle factory needs a base with room that land units " +
  "can leave, and a naval factory one that ships can leave, as " +
  "`CanDeployLandFromBase` and `CanDeployNavalFromBase` judge it. Without a finished " +
  "naval or air fabber on the planet, the main base must also have room for the " +
  "naval factory. The main base is judged whatever its status. Another base counts " +
  "only while it is Active and the AI has a finished fabber on the planet, and a " +
  "Commander is not one. All of these steps must pass, in this order: " +
  DEFER +
  "; the minimum fabbers; with `boolean` true, the basic-to-advanced ratio; the room " +
  "check; and this kind's share of the factories of its tier against " +
  "`percent_vehicle`, `percent_bot`, `percent_air` or `percent_naval`. The " +
  "minimum-fabber step is not in the two naval tests, and never refuses the first " +
  "factory of a kind on a planet. After that it refuses one while two things are " +
  "true. The AI's vehicle, bot, and air fabbers of the tier on the planet, counted " +
  "together and with unfinished ones, are fewer than `min_basic_fabbers` or " +
  "`min_advanced_fabbers`. And that number divided by the factories of the kind is " +
  "below the fabber-to-factory ratio. `NeedAdvancedBotFactory` compares with " +
  "`min_basic_fabbers`, which looks like a slip." +
  FACTORY_SHARES;
const NEED_ORBITAL =
  " There is no `boolean` ratio and no minimum-fabber step, but the test has the " +
  "same step for other planets as the other factory tests: " +
  DEFER +
  ".";
const FACTORY_RATIO =
  " `boolean` does not invert the result: true also applies the personality's " +
  "basic-to-advanced factory ratio, which refuses a basic factory once the ratio is " +
  "above the personality's value and an advanced one while it is below. The ratio is " +
  "the basic factories on the planet divided by the advanced ones, missile launchers " +
  "left out, or the number of basic ones while there is no advanced one. With the " +
  "engine's default of 0, true refuses every basic factory after the first on a " +
  "planet, and never an advanced one.";

add(
  [
    "NeedBasicVehicleFabber",
    "NeedAdvancedVehicleFabber",
    "NeedBasicBotFabber",
    "NeedAdvancedBotFabber",
    "NeedBasicAirFabber",
    "NeedAdvancedAirFabber",
  ],
  {
    boolean: "ignored",
    timing: "tick",
    scope: "planet",
    note: WANTS + NEED_FABBER + FABBER_ALONE,
  }
);
add(
  ["NeedOrbitalLauncher", "NeedOrbitalFactory"],
  {
    boolean: "ignored",
    timing: "tick",
    scope: "planet",
  },
  {
    NeedOrbitalLauncher:
      WANTS +
      " It counts launchers as `Orbital & Factory & Land`." +
      ROOM_CHECK +
      " The name is `OrbitalLauncher`." +
      NEED_ORBITAL +
      " Last, it compares launchers divided by all basic factories with " +
      "`percent_orbital`." +
      FACTORY_SHARES,
    NeedOrbitalFactory:
      WANTS +
      " It counts orbital factories as `Orbital & Factory - Land`, and needs both " +
      "that and `Orbital & Factory & Land` to match some unit. It has no room " +
      "check." +
      NEED_ORBITAL +
      " Last, it compares orbital factories divided by all advanced factories with " +
      "`percent_orbital`." +
      FACTORY_SHARES,
  }
);
add(
  [
    "NeedBasicVehicleFactory",
    "NeedAdvancedVehicleFactory",
    "NeedBasicBotFactory",
    "NeedAdvancedBotFactory",
    "NeedBasicAirFactory",
    "NeedAdvancedAirFactory",
    "NeedBasicNavalFactory",
    "NeedAdvancedNavalFactory",
  ],
  {
    boolean: "special",
    timing: "tick",
    scope: "planet",
    note:
      WANTS +
      NEED_FACTORY +
      FACTORY_RATIO +
      " When the AI is alone on the planet, the ratio is multiplied by the " +
      "personality's `factory_alone_on_planet_mod`, and the minimum-fabber ratio " +
      "check uses the ratio times `fabber_alone_on_planet_mod`.",
  }
);
add(["NeedBasicLandFactory", "NeedAdvancedLandFactory"], {
  boolean: "special",
  timing: "2s",
  scope: "base",
  note: "Passes on a vehicle need or a bot need." + FACTORY_RATIO,
});

// Miscellaneous

add(["OnTaskType"], {
  reads: ["string0"],
  boolean: "expected",
  timing: "tick",
  scope: "base",
  usesBuilder: true,
  note:
    "True when the builder's platoon is on the task type `string0` names. An " +
    "unknown name switches the condition off.",
});
add(["HasPersonalityTag"], {
  reads: ["string0"],
  boolean: "expected",
  timing: "2s",
  scope: "planet",
  note: "The tag is matched case-insensitively.",
});

// Tests that came with build 124743, so the whitelist holds them only when the vocabulary
// was last extracted from that build or a later one: the energy-spot counterparts of the
// metal-spot tests, each reading only `boolean`. The reference names them and gives no
// timing or scope, so they carry no entry; LABS_ONLY, below, holds what build-contract.js
// checks for them instead, the timing and scope read from the engine source of builds
// 124756 and 124762, and what a game showed. On an older build a condition that uses
// one is an unknown test, which never passes.
const NOT_IN_REFERENCE = [
  "AllEnergySpotsFull",
  "BaseHasEmptyEnergySpot",
  "CanFindEnergySpotToBuild",
];

// A tested note for a name that neither an add() call nor
// NOT_IN_REFERENCE lists would never be printed.
for (const name of Object.keys(TESTED)) {
  if (!TEST_TYPE_REFERENCE[name] && !NOT_IN_REFERENCE.includes(name)) {
    throw new Error(
      `condition-reference: TESTED names ${name}, which has no entry`
    );
  }
}
for (const name of Object.keys(BROKEN)) {
  if (!TEST_TYPE_REFERENCE[name]) {
    throw new Error(
      `condition-reference: BROKEN names ${name}, which has no entry`
    );
  }
}

// Task names `OnTaskType` accepts that the task-type whitelist lacks. The reference
// lists `Commander` for that test, and the dev team confirmed the public release accepts
// it. Nothing says a build entry may carry it as its own `task_type`, so it stays out of
// that whitelist.
const ON_TASK_TYPE_ONLY = ["Commander"];

// What the build contract checks for the tests in NOT_IN_REFERENCE, in the shape of a
// TEST_TYPE_REFERENCE entry. Games showed that CanFindEnergySpotToBuild reads the
// builder: see its TESTED note.
const LABS_ONLY = Object.fromEntries(
  NOT_IN_REFERENCE.map((name) => [
    name,
    {
      reads: [],
      boolean: "expected",
      timing: "tick",
      scope: name === "AllEnergySpotsFull" ? "planet" : "base",
      separators: [],
      usesBuilder: name === "CanFindEnergySpotToBuild",
      tested: TESTED[name],
    },
  ])
);

module.exports = {
  LABS_ONLY,
  NOT_IN_REFERENCE,
  ON_TASK_TYPE_ONLY,
  TEST_TYPE_REFERENCE,
};
