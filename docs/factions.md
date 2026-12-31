# Faction mods

How Queller builds for the faction mods it supports, and why each faction unit was
chosen. Read [architecture](architecture.md) section 5 first: it explains how one tree
serves every faction without a gating condition.

Counts live in [the tier inventory](tier-inventory.md). Nothing here states a number.

---

## 1. The factions

| Folder    | Faction          | Mod                              | Unit maps                                 |
| --------- | ---------------- | -------------------------------- | ----------------------------------------- |
| `mla/`    | MLA (base game)  | none                             | `ai_unit_map.json`, `ai_unit_map_x1.json` |
| `legion/` | Legion Expansion | `com.pa.legion-expansion-server` | `legion.json`                             |
| `exiles/` | Exiles           | `com.pa.nik.exiles`              | `exiles.json`                             |
| `bugs/`   | Bug Faction      | `com.pa.ferretmaster.bugs`       | `bugs.json`                               |

`scripts/lib/factions.js` holds the same table for the validators. Add a faction there
first: `validate:schema` rejects a unit_maps file that no faction lists.

A faction's unit map is the mod author's own file, copied unchanged into every tier, so
that a new release of the mod can be compared with it. Queller's `exiles.json` differs
from the mod's file in two keys (see "The vehicle fabricators"). A key the mod does not
define, and that Queller needs, goes in a separate file named for the faction.

MLA is the exception. Its keys that the base game does not define, such as the
`AnyMLA*Factory` keys, go at the end of `ai_unit_map.json`. GW-AI-Overhaul builds an MLA
army's unit map in Galactic War from `ai_unit_map.json` and `ai_unit_map_x1.json` alone,
so a key in a third file is missing from those battles. The base install's snapshot still
has an `mla.json` with the same keys, and it loads beside them until the base game takes
a new copy of this repo. The values are the same, so this changes nothing, and
`validate:base-install` warns about each copy.

### What each metal costs in energy

**From the unit specs** (build 124758, Legion Expansion, Bug Faction, and Exiles as
published on 2026-12-26): the energy that a builder uses for each metal that it spends.

| Builder                       | MLA        | Legion     | Bugs              | Exiles     |
| ----------------------------- | ---------- | ---------- | ----------------- | ---------- |
| Basic vehicle and bot factory | 25         | 45         | 25, Swarm Hive 37 | 45         |
| Advanced vehicle, bot factory | 33         | 33         | 33                | 21, 25     |
| Basic and advanced air        | 45, 33     | 45, 33     | 45, 33            | 45, 33     |
| Basic and advanced naval      | 40, 29     | 40, 29     | 40, 29            | 40, 60     |
| Basic fabbers: land, air      | 64, 75; 89 | 65, 72; 80 | 67; 89            | 60, 83; 89 |

A basic power plant costs 400 metal and gives 600 energy in all four. So power that is
enough for MLA is not enough for Legion or the Exiles, whose basic land factories need
nearly twice as much for the same army. For those two an advanced land factory saves
power: one advanced Exiles vehicle factory spends as much metal as four basic ones, for
1,250 energy a second against 2,700. For MLA's factories and the Basic Hive it is the
other way round.

Some units use energy all the time, whether they do anything or not:

| Unit             | MLA   | Legion | Bugs  | Exiles     |
| ---------------- | ----- | ------ | ----- | ---------- |
| Basic radar      | 150   | 300    | 300   | 150        |
| Advanced radar   | 4,000 | 4,000  | 6,000 | none       |
| Meerkat, Tremble |       |        |       | 150, 1,200 |

**Seen (build 124758, 2026-12-27)** in 249 headless games of the Exiles against the Exiles
on eight maps with land and water, Q-Uber against Harrow (an AI under development): at 780
seconds Harrow had 4.9 radars and 7.4 Meerkats, which use 1,850 energy a second together,
a fifth of what its 17 power plants gave. Q-Uber had no radar, 1.8 Meerkats, and 16
plants. On six of the maps Harrow spent 89 to 92% of its metal income from 540 seconds on,
and Q-Uber 95% or more. In eight games with probes, Harrow's energy store was empty in half of the checks
from 780 seconds on, while its metal store ran over in up to half of them. That the radars
and the Meerkats are the reason is **`Inferred`**.

## 2. How a faction's builds are written

Each tier's faction folder is a translation of that tier's own `mla/` folder: the same
file names, the same entries in the same order, with the same priorities and conditions.
What changes:

- **Builders and `to_build`.** Each MLA unit-map key becomes the faction's key for the
  unit in the same role (section 4). An entry whose unit has no counterpart is left out.
  A builder with no counterpart is taken off the entry's list.
- **The unit named by `CanFindPlaceToBuild` and `CanAffordPotentialDrain`.** Translated
  the same way: it is always the entry's `to_build`, which `validate:refs` checks.
- **Names.** `<Faction> - <the faction unit's display name> - <the MLA entry's
variant>`. `Exiles - Atropa - Base` is the Exiles twin of `Flak Cannon - Base`. An entry
  with no unit, such as `Fabber Assist`, keeps its name after the prefix. No faction entry
  shares a name with an entry in another faction folder; `validate:schema` checks this,
  because GW-AI-Overhaul finds entries by name.
- **Unit-type expressions.** Kept as they are, except where section 5 says otherwise. A
  condition about the enemy keeps every faction clause, because the enemy can be of any
  faction.
- **Tests for none of a type.** A `UnitCount` or `UnitCountOnPlanet` test for none (`< 1`
  or `== 0`) keeps the MLA entry's `boolean`. A test the faction adds follows the same
  rule as the MLA entries: `boolean` true, which also counts units still being built,
  where the type takes in the entry's own unit, and the default, finished units only,
  where it counts another unit.
- **`CanDeployLandFromBase`.** Follows how the faction unit moves, not the MLA entry, by
  the rule in
  [Which land units wait for a land route](architecture.md#which-land-units-wait-for-a-land-route).
  So the Bug Faction's Ripper and Stealth Ripper and the Exiles Cub and Rhino wait for a
  land route, as the amphibious Dox and Slammer do not, and the amphibious Needler, Fast
  Needler, Scorcher, and Belcher and the hover Gremlin do not wait for one, as the Ant,
  Leveler, and Spark do.

The faction mod's own AI, under its `pa/ai/`, is the reference for what each unit is for,
not a source of entries. Queller personalities never load it.

The subpersonality files are shared by every faction. Each MLA entry in
`fabber_builds/subpersonalities/{1v1,air,bot,tank}.json` and
`factory_builds/subpersonalities/orbital.json` has a faction twin beside it, named
`<Faction> - ` and the MLA entry's name. `ffa.json` holds Legion entries only.
`factory_builds/subpersonalities/bot.json` holds one Exiles entry with no MLA entry
beside it: the Tin's (see "Picks").

## 3. Exiles

### The mixed army

The Exiles orbital launcher builds the MLA orbital fabber, and that fabber builds MLA
orbital structures, including the MLA orbital factory. So an Exiles army runs the
`mla/` entries whose builders are the MLA orbital fabber or orbital factory, unchanged
but for one edit for its sake: MLA's "Anchor - Base" entries leave out the Atropa (see
"Expressions changed"):

- An entry whose builders are only `OrbitalFabber`, `OrbitalFactory` or
  `AnyMLAOrbitalFactory` has no Exiles twin. The `mla/` entry is the one that runs.
- An `AnyMLAOrbitalFactory` entry that builds a unit the launcher can build also gets an
  Exiles twin with `ExilesOrbitalLauncher` as its builder:
  `factory_builds/exiles/orbital.json` holds only these. The Exiles mod's own AI builds
  the same units from its launcher.
- An entry with both kinds of builder keeps only the Exiles ones, and the same
  `shared_instance_count`.

### Unit roles

Evidence, in order of strength:

- **N** - the Exiles mod's AI has an entry with the name of a base-game entry, prefixed
  `Exiles - `, and it builds this unit where the base game built the MLA one.
- **C** - its entry copies a base-game entry's priority and conditions.
- **D** - the unit's spec or description is that of the MLA unit.
- **P** - none of these settles it. The pick is Queller's, and is listed under "Picks".

Every MLA key `X` for which the map has `ExilesX` maps to it (N), with these
exceptions and additions:

| MLA key                                         | MLA unit         | Exiles key                                     | Exiles unit        | Evidence                           |
| ----------------------------------------------- | ---------------- | ---------------------------------------------- | ------------------ | ---------------------------------- |
| `Commander`                                     | Commander        | `ExilesCommander`                              | Commander          | N                                  |
| `AnyBasicFabber`                                | basic fabbers    | `AnyExilesBasicFabber`                         |                    | N                                  |
| `AnyAdvancedFabber`                             | advanced fabbers | `AnyExilesAdvancedFabber`                      |                    | N                                  |
| `SeaScout`                                      | Piranha          | `ExilesGunboat`                                | Skipper            | N (stock `Gunboat` is that spec)   |
| `Sub`                                           | Barracuda        | `ExilesMeleeSub`                               | Scilla             | N                                  |
| `MissileSub`                                    | Kraken           | `ExilesTorpedoSub`                             | Moray              | N                                  |
| `FlakTank`                                      | Storm            | `ExilesAdvancedAAVehicle`                      | Cougar             | N                                  |
| `HeavyBomber`                                   | Wyrm             | `ExilesHeavyBomber`                            | Eagle-Owl          | C                                  |
| `LandScout`                                     | Skitter          | `ExilesLandScout`                              | Lice               | N; a bot, built by the bot factory |
| `FortressVehicle`                               | Ares             | `ExilesHoverTitan`, `ExilesDemitTitan`         | Cyclone, Chimera   | P                                  |
| `LightLaserTank`                                | Ant              | `ExilesLightLaserTank`, `ExilesBasicArmorTank` | Bolt, Hellnew/ball | P                                  |
| `OrbitalFabber` and the other MLA orbital units |                  | the MLA key                                    |                    | the mixed army                     |

No Exiles twin, so the entries are left out: Unit Cannon, Stryker, Mend, Colonel,
Catapult, Locusts, Icarus, Horsefly, Atlas, Zeus, Kaiju, Barnacle, Stinger, Single Laser
Defense Tower, Pelter, Stingray, Bluehawk and Inferno. The Geothermal Plant has no Exiles
twin either. The MLA orbital fabber can build it, so its `mla/` entry lists an Exiles
army's orbital fabber as a builder. `CanFindEnergySpotToBuild` passes for an orbital fabber:
see its note in [engine vocabulary](engine-vocabulary.md#build-condition-types). No Exiles
army was tested.

- **Stinger:** the Exiles mod has no basic anti-air bot.
- **Single Laser Defense Tower:** the Exiles mod has one basic laser turret, which the
  `Laser Defense Tower` entries build. Two entries for one unit at one metal spot would
  build it twice. The Commander's snipe entry goes with it.
- **Pelter:** the Exiles basic artillery (Folga) fires only forward and must be turned
  by hand when placed. The AI does not handle a static unit whose aim depends on its
  facing (maintainer's ruling).
- **Stingray, Bluehawk:** the Brick and the Cyclops are not their twins (maintainer's
  ruling). Each gets entries of its own (see "Faction units with no MLA twin").
- **Atlas:** the Chimera is not its twin (maintainer's ruling). The Chimera and the
  Cyclone both get the Ares's entries (see "The titans").
- **Inferno:** the Hellnew/ball, the Exiles basic armour tank, is built on the Ant's
  entries (maintainer's ruling).

The `Need for Ranged` radar entries are left out too (maintainer's ruling, 2026-12-10):
the advanced radar's in Gold, Platinum and Uber, and the basic radar's in Platinum and
Uber. Each waits for an artillery structure in the base. In an Exiles army the only
artillery structures are the Folga and the Lamya, which Queller does not build (see "What
Queller does not build"), and none of the five tests takes in the Lamya: the advanced
radar's tests and Platinum's basic radar test remove `Factory`, which the Lamya is typed,
and Uber's basic radar test asks for `Basic`. So the Exiles twins could pass only for an
ally's artillery in the base. Uber's Exiles folder now has no basic radar entry, as Uber's
`mla/` folder builds the basic radar only for artillery. **Tested:** in two 2v2 sandboxes
on Clutch (labs build 124750, economy 10, Exiles armies only: Q-Uber and Q-Platinum against
Q-Gold and Q-Uber), with a Lamya spawned near each Commander. In the game with the
entries, a probe of `Advanced & Structure & Artillery - Factory` in the base never passed,
while a probe of `Advanced & Structure & Artillery & Custom6` saw the Lamyas, and Q-Uber's
basic radar entry failed at its artillery test each time it reached it. In the game
without them, the first probe passed only for one Q-Uber army, from the first check after
an MLA Holkins was spawned for its Q-Platinum ally in its base.

### The vehicle fabricators

The Exiles mod's own unit map gives `ExilesBasicVehicleFabber` and
`ExilesAdvancedVehicleFabber` the Fabrication Vehicle and the Advanced Vehicle
Fabricator (`t_tank_fab`, `t_tank_fab_adv`). Since Exiles 0.8 both are `NoBuild`, and
the build bar offers the Hover Fabricator and the Advanced Hover Fabricator
(`battle_fab`, `battle_fab_adv`) in their place. A vehicle factory still builds the old
ones for an AI, because its `buildable_types` does not leave out `NoBuild`. So
Queller's `exiles.json` gives the two keys the hover fabricators (maintainer's ruling).
This is the one place where it differs from the mod's file, until the mod's own map
does the same (NikolaMX/Exiles-Faction#40, fixed by NikolaMX/Exiles-Faction#41). Both
fabricators hover, so their factory entries do not test
`CanDeployLandFromBase`
([Which land units wait for a land route](architecture.md#which-land-units-wait-for-a-land-route)).

### Picks

Ruled by the maintainer, 2026-12-04:

- **Shah** built on the Cougar's conditions with orbital in place of air, one at a time,
  up to a tenth of the army's offensive tanks and bots on the planet (see "Faction units
  with no MLA twin").
- **Folga** (the Pelter's twin) left out, as above.
- **Stinger and Single Laser Defense Tower** (2026-12-05) left out, as above.
- **Lamya** left out (see "The Lamya").
- **Fabrication Complex, Wall and NI-1 missile** left out (see "What Queller does not
  build").
- **Brick** built as a basic Leviathan, not as the Stingray's twin (see "Faction units
  with no MLA twin").
- **Cyclops and Puma** both built on the Puma's entries, one at a time between them, and
  on a planet with enemies only after an enemy advanced unit has been seen. The Cyclops
  is not the Bluehawk's twin. A first step: both may need builds of their own.
- **Chimera and Cyclone** (2026-12-05) both built on the Ares's entries (see "The
  titans"). Their squad is not a pick: the squad rules give it (see "Platoon squads").
- **Hellnew/ball** (2026-12-08) built on the Ant's entries, beside the Bolt, not on the
  Inferno's. Its entries and the Bolt's have the same priority and conditions, so when
  both pass, the engine [picks one at random](ai-engine.md#which-item-a-factory-builds).
  Its entries are named `Exiles - Hellnew/ball`, the spec's display name. Its squad does
  not change: it is a `Heavy` tank, so it joins `Close` (see "Platoon squads").
- **Hardtack** (2026-12-08): no twin of Q-Uber's `Narwhal - Amphibious Protection`. That
  entry adds a ship that can hit units on the seabed, and the Hardtack cannot: it has an
  anti-air weapon and a torpedo interceptor. So `Exiles - Fiend - Beware Subs` has no
  shared count.
- **Tin** (2026-12-08): built only by Q-Uber Bot, although every tier's `mla/` folder
  builds its twin, the Spark. Its one entry, `Exiles - Uber Bot - Tin` in
  `factory_builds/subpersonalities/bot.json`, has the conditions of Q-Uber's Spark entry,
  each group led by the `bot` tag test.
- **Role types.** The Torch, the Brick, the Taipan and the Cyclops should have
  `Artillery`, the Tarantula `AirDefense`, and the Anti Ballistics `SurfaceDefense`:
  for the Cyclops and the Anti Ballistics, the types the Exiles mod's own AI expects.
  Asked of the Exiles mod (see "Counts of an entry's own unit").

### Faction units with no MLA twin

A unit the Exiles mod's AI builds, and that no MLA key maps to, gets entries modelled on
the tier's `mla/` entries for the base-game entry the Exiles mod copied for it: the same
priority and conditions, the Exiles builder, and the faction's name. It is added only
where the tier's `mla/` has that entry: Bronze, Casual and Silver build no Skitter, so
they build no Meerkat, and no tier builds the radar jammer tank, so none builds the Cape.

| Exiles unit     | Key                                   | Modelled on                                   | Builder                  |
| --------------- | ------------------------------------- | --------------------------------------------- | ------------------------ |
| Puma            | `ExilesT3AssaultBot`                  | Slammer, shared with the Cyclops (below)      | advanced bot factory     |
| Cyclops         | `ExilesT3ArtilleryBot`                | the Puma's entries                            | advanced bot factory     |
| Brick           | `ExilesCruiser`                       | Leviathan, at the basic tier (below)          | basic naval factory      |
| Tarantula       | `ExilesAdvancedAABot`                 | Storm                                         | advanced bot factory     |
| Cape            | `ExilesRadarJammerBot`                | the radar jammer tank, where a tier builds it | advanced bot factory     |
| Meerkat         | `ExilesBasicPointDefenceVehicle`      | Skitter                                       | basic vehicle factory    |
| Anti Ballistics | `ExilesAntiBallistics`                | Advanced Laser Defense Tower                  | the advanced fabbers     |
| Aurora Turret   | `ExilesIntermediateAirDefense`        | Flak Cannon, beside the Atropa                | the advanced fabbers     |
| Shah            | `ExilesAdvancedOrbitalDefenceVehicle` | Cougar, with orbital in place of air (below)  | advanced vehicle factory |

The Puma and the Cyclops have the same entries: the Slammer's, with `instance_count` 1
and one `shared_instance_count` (`ExilesT3Bot`), so a planet builds one of the two at a
time. In the group for a planet with enemies (`AloneOnPlanet` false), they also wait
until the army has seen an enemy `Advanced` unit (`HaveSeenEnemyUnits`). Nothing limits
how many are alive. The Slammer's entries have no count of the army's own units.

**Tested** in two Pax games of six Exiles Q-Uber armies (economy 3, labs build 124743):
three armies built both units in the first game (the first Cyclops at 7:10, the first
Puma at 8:03, at most 9 Pumas and 8 Cyclops alive), and two in the second. The
`HaveSeenEnemyUnits` wait changes little in these games: enemy advanced factories and the
MLA orbital factory are typed `Advanced`, and they stand from two to four minutes in.

The Brick is the Exiles basic artillery ship, so it has the Leviathan's entries (by the
maintainer's ruling), with the basic naval factory as builder and the priority of the
other basic naval combat units, not the Leviathan's among the advanced. The
Exiles mod's own AI builds it from the advanced naval factory, on the conditions that the
base game gives both the Leviathan and the Stingray. The Leviathan's count of its own
unit becomes the Brick's (see "Counts of an entry's own unit").

**Tested** in a Pacific game of four Exiles Q-Uber armies (economy 3, labs build 124743):
two armies built Bricks, only from the basic naval factory, the first at 2:30, at most 9
alive. No sample showed two Bricks in production at once on one planet. As the Stingray's
twin, the Brick was built by one army of four, once.

The Aurora Turret has the Flak Cannon's entries, beside the Atropa's. By the
maintainer's ruling, the two are built one at a time. In Gold, Platinum and Uber, where
the Flak Cannon's entries have no `shared_instance_count`, the Atropa and Aurora entries
of one variant share one: `ExilesAdvancedAirDefence` for `- Base`, and
`ExilesAdvancedAirDefenceAirSnipes` for Q-Uber's `- Air Snipes`. In Bronze, Casual and
Silver they already share MLA's count for defences.

**Tested** in two Duelist sandbox games on build 124731 (economy 10, an Exiles Gold army
with two extra advanced fabbers against an Idle army, to about 6 minutes). In the test
copies the Gold base entries had no air-threat tests, so that both could pass at once.
Without the shared count, the two entries were held back only by `CanAffordBuildDemand`
and their base counts. With it, the server log showed the Aurora entry held back 15
times with "active count higher than shared instance count" while an Atropa was being
built. In both games the army built Atropas and Auroras one after another, 4 in each.

Q-Uber's `- Air Snipes` pair was **tested** in a third game of that kind, with an Exiles
Q-Uber army and eight extra advanced fabbers. In the test copy its two entries had no
air-threat tests, no Commander test and no assisters, so that idle fabbers would try
both. The server log showed the Aurora entry held back 25 times with "active count
higher than shared instance count" while an Atropa was being built. The army started 7
Atropas and Auroras on its two planets, and no planet had two in production at once:
the count is per planet, so one planet built an Atropa while the other built an Aurora.

The Shah has no `OrbitalDefense` (NikolaMX/Exiles-Faction#24), so the Exiles mod's own
entry, which limits it with a ratio of `(Tank | Bot) & OrbitalDefense`, never finds a
Shah. By the maintainer's ruling, Queller's entry has the condition groups of the
Cougar's (the advanced anti-air tank's) entry, with `Orbital` in place of `Air`,
`AntiOrbital` in place of `AntiAir`, `EnemyOrbitalPresenceOnPlanet` in place of
`EnemyAirPresenceOnPlanet`, and the same thresholds. In place of the Cougar's count of
its own unit it has the Exiles mod's ratio: the Shahs under a tenth of the army's
`((Tank | Bot) & Offense) - Fabber` on the planet. It builds one at a time
(`instance_count` 1). As in the Cougar's entry, the last group (the base's enemy
`Orbital` threat over its `AntiOrbital` above 1) has no count.

A unit's `Orbital` threat is its health
([what the influence types score](ai-engine.md#what-the-influence-types-score)), so in
Q-Uber the threshold that the Cougar's entry asks of the enemy's `Air` asks, as
`Orbital`, for more than one Omega's health in orbital units, or dozens of Avengers.
Platinum's Cougar entry has no such threshold: with enemy air on the planet it asks that
their threat outweigh the army's anti-air there, and otherwise, when another planet needs
help, for any enemy air in the system. The Shah's entry asks the same of orbital units.

No type of its own tells the Shah apart, but every
other Exiles advanced tank carries at least one type more, so the ratio counts the Shah
by removing those:
`Tank & Advanced & Offense & Custom6 - Heavy - AirDefense - CannonBuildable - Hover - Artillery - Fabber`.
A new Exiles advanced tank with only the Shah's types would be counted with it. Once the
Shah has `OrbitalDefense`, the count can name that type.

**Tested** in Pax games of six Exiles Q-Uber armies (economy 3, labs build 124743):

- `instance_count` limits the Shahs being built, not the Shahs alive. With
  `instance_count` 1 and only a `SystemThreat` test, the Tank army had 32 Shahs at 19:49.
- With the entry as it is (to 25:09), three armies built Shahs, the first at 12:25, and
  had at most 16, 8 and 6. The other three had no advanced vehicle factory for most of
  the game. No build order was refused. The ratio held, except on a planet where one or
  two Shahs stood among fewer than ten offensive tanks and bots: the first Shah on a
  planet always passes the test.

Not added: the Fabrication Complex, Wall, Folga, Lamya and NI-1 missile (see "What
Queller does not build").

The NI-2 and NI-3 missiles each get the MLA nuke missile entries at the same priority,
as the Exiles mod's AI does. The NI-2 has 0 direct damage, and an AI that loads it
divides by that damage and hangs the sim (PA bug 1854). From build 124753 the sim no
longer hangs, but a missile should still have at least 1 direct damage
([the AI engine](ai-engine.md#missiles-with-0-direct-damage)). AI Bugfixes gives the NI-2
that, so Queller lists AI Bugfixes in `dependencies` (maintainer's ruling). The dependency
stays until no public build needs it (maintainer's ruling, 2026-12-15).

### The titans

The Chimera and the Cyclone each get the Ares's entry (maintainer's ruling,
2026-12-05): the same priority and conditions. The Atlas's entry has no Exiles twin.

- Each titan's builder is every Exiles unit that can build it (maintainer's ruling):
  `AnyExilesAdvancedFabber`, the Exiles advanced fabbers (bot, vehicle, air, naval
  and hover). The `buildable_types` of each takes in both titans, so no member of the key
  is ordered to build what it cannot.
- The MLA orbital fabber can also build the Chimera, which is typed `FabOrbBuild`, as the
  base game's titans are. It is not a builder here: an entry runs for every army that
  owns one of its builders, so an MLA army's orbital fabbers could then build Chimeras in
  any game where the Exiles mod is mounted.

The two entries share the `Titan` limit, and they have the same priority and conditions,
so when both pass, the engine [picks one at
random](ai-engine.md#which-base-an-item-is-measured-against).

Their squads in the `Land_Titan_Attack_Queller` platoon template are under "Platoon
squads".

**Tested** in an Amplus game of two Exiles Q-Uber armies (economy 10, labs build
124743), each given 15 advanced vehicle fabbers at 2:10 so that the entries could pass.
In that game the advanced vehicle fabber was each entry's only builder. No build order
was refused.

- The first army finished a Chimera (3:17 to 6:31) and then a Cyclone (to 7:52). A
  second Chimera reached 94% and was then lost. Each finished titan left the base
  within a minute and crossed the planet to the enemy.
- The second army started three Cyclones and finished two. The second one it started
  stopped at 34% at about 7:50, and the third was started beside it, so for about two
  minutes the army had two part-built titans. Its first Cyclone waited about three
  minutes after finishing, then left with the other finished one.

With `AnyExilesAdvancedFabber` as the builder, in a second game set up the same way but
with 15 advanced bot fabbers each in place of the vehicle fabbers, both armies built Cyclones and the
first army began a Chimera, all by advanced bot fabbers (up to six on one titan). In the
second army an advanced vehicle fabber and the Commander also helped. No build order was
refused, and each army built one titan at a time.

### Platoon squads

Each Exiles unit that Queller builds for a land attack goes to the squad that the rules
in [architecture](architecture.md) section 8 ("Which squad a land unit joins") give it,
in every tier. The rows written for the base game's units take in most Exiles units.
These rows are changed or added for the Exiles (`Custom6`):

- **Puma:** `General`. It stops at once but turns at only 180 degrees a second, so it
  cannot dodge (rule 4). The `Fast` rows of the land and amphibious templates remove
  `Important & Custom6`, and the `General` rows take it in.
- **Crocodile:** `Close` in Uber, `General` in the other tiers. Its turret turns only
  45 degrees either way, so it cannot fire while the tank turns round (rule 5). Uber's
  land `Close` row takes in `Tank & Hover & Basic & Offense & Mobile & Custom6`, and
  Uber's hover template has a `Close` row for it, which its `General` row leaves out.
- **Chimera and Cyclone:** `Close` in Uber, `General` in the other tiers. Neither is
  `Heavy`, and neither turret can face backwards (rule 5). Both are typed `Bot & Titan`,
  so without a row of their own the Atlas's `Suicide` row in `Land_Titan_Attack_Queller`
  takes them in. The row `Bot & Titan & Mobile & Custom6` takes both, and the `Suicide`
  row removes `Custom6`.

The Torch, the Taipan and the Cyclops have no row of their own. Each lacks `Artillery`
(see "Counts of an entry's own unit"). With it, rule 1 puts each in `Artillery` through
the rows there are. Until then, the Torch and the Taipan go to `Fast`, and the Cyclops
goes to `General` with the Puma, because both are `Important`.

No unit of the base game, Legion or the Bug Faction changes squad.

Which squad a unit is in cannot be seen from outside the engine. Titans spawned with
`create_unit` never left the base, so they cannot test the platoon (seen for the Exiles
titans, and for the Atlas and the Ares).

### What Queller does not build

Every key in `exiles.json` that no entry in any tier builds or names as a builder, and
why.
A unit that is the twin of an MLA unit is built only in the tiers whose `mla/` folder
builds that MLA unit. A pick can narrow that further: every tier builds the Spark, but
only Q-Uber Bot builds the Tin (see "Picks").

| Exiles unit                                  | Key                                                           | Why                                                                                                                                                                                                    |
| -------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lamya                                        | `ExilesLongRangeArtillery`                                    | Its weapon is secondary fire only, which the AI cannot use (maintainer's ruling; see "The Lamya").                                                                                                     |
| Folga                                        | `ExilesBasicArtillery`                                        | It fires only forward and must be turned by hand when placed. The AI does not handle a static unit whose aim depends on its facing (maintainer's ruling).                                              |
| Fabrication Complex                          | `ExilesFabberTower`                                           | The AI does not handle a fabber that does not move (maintainer's ruling).                                                                                                                              |
| Wall                                         | `ExilesWall`                                                  | Not used (maintainer's ruling). No MLA entry builds walls.                                                                                                                                             |
| NI-1 missile                                 | `ExilesNukeMissileN1`                                         | Left out (maintainer's ruling). The Exiles mod's AI holds it at priority 0. The NI-2 and NI-3 are built.                                                                                               |
| Tweaked and Improved Metal Extractor         | `ExilesTweakedMetalExtractor`, `ExilesImprovedMetalExtractor` | Typed `NoBuild`, and the Exiles mod's AI never builds them.                                                                                                                                            |
| Cape                                         | `ExilesRadarJammerBot`                                        | Modelled on the radar jammer tank, which no tier's `mla/` folder builds.                                                                                                                               |
| every basic or every advanced Exiles factory | `AnyExilesBasicFactory`, `AnyExilesAdvancedFactory`           | Not used as builders. The basic key also takes in the orbital launcher. The advanced key takes in only the advanced factories of a planet, but no `mla/` entry uses its MLA twin `AnyAdvancedFactory`. |

### Counts of an entry's own unit

Exiles units carry fewer role types than MLA ones: the Torch and the Brick have no
`Artillery`, the Tarantula no `AirDefense`. An entry that limits its own unit with a count
of that role would then never see a unit it built, and would never stop. These Exiles
entries count their own unit with another expression:

| Unit      | MLA count                                       | Exiles count                                                               |
| --------- | ----------------------------------------------- | -------------------------------------------------------------------------- |
| Torch     | `Bot & Advanced & Artillery - Titan`            | `Bot & Advanced & CannonBuildable - Titan`                                 |
| Skipper   | `(Naval & WaterHover & Offense & Mobile) - ...` | `(Naval & Hover & Offense & Mobile) - ...`                                 |
| Brick     | `Naval & Mobile & Advanced & Artillery`         | `Naval & Mobile & Offense & Basic - Sub - Hover - WaterHover - AirDefense` |
| Tarantula | `Tank & Mobile & AirDefense & Advanced`         | `Bot & Advanced & CannonBuildable - Titan`                                 |
| Meerkat   | `Land & Scout`, `Scout - Naval`                 | `Land & Mobile & Recon`, `Mobile & Recon - Naval`                          |

Those are Q-Uber's counts. Some MLA counts are shared limits, not counts of one unit: in
Bronze to Platinum the Storm's (all of the army's mobile anti-air), and in every tier
the Advanced Laser Defense Tower's (all of the defences in a base or at a metal spot).
There the Tarantula's and the Anti Ballistics' entries keep the shared limit and add
their own unit to it (`(MLA count) | (unit's count)`), in the Anti Ballistics' placement
rules too. The entries of the other units under that limit, such as the Cougar and the
Exiles laser towers, count it without them, so with Tarantulas or Anti Ballistics
standing, the army can hold more under that limit than an MLA army would.

| Unit            | MLA count                                                                                                                                                      | Added                                                              |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Tarantula       | `Land & Mobile & AirDefense`                                                                                                                                   | `Bot & Advanced & CannonBuildable - Titan`                         |
| Anti Ballistics | `Structure & SurfaceDefense - Shield` (Q-Uber); `Structure & (SurfaceDefense \| Tactical) - Shield`, and its `Advanced` form for the base (Bronze to Platinum) | `Structure & Advanced & CombatFabAdvBuild & Custom6 - NukeDefense` |

No Exiles type tells some units apart, so some of these counts take in a second unit:
the Torch's takes in the Tarantula, and the Brick's the Fiend.
That makes each of those build fewer than an MLA army would.

Q-Uber's Torch ratio errs the other way. It counts the Torch against the Gil-E's other
side, `Bot & Mobile & Advanced - Fabber - AirDefense - ... - Artillery - ... - Titan`,
which leaves out the Gil-E in an MLA army but takes in the Torch and the Tarantula. At
`<= 0.5`, Torches and Tarantulas together may then equal the other advanced combat bots,
where Gil-Es may reach half of them. Until a type tells the Torch apart, its Q-Uber entry
builds one Torch at a time on each planet (`instance_count` 1, #281). That limits the
Torches being built, not the Torches alive.

The Shrike and the Gargoyle have the same types, so no count tells them apart. In Bronze
and Casual, the Hornet is built only while the army has no Kestrel, and the Kestrel only
while it has no Hornet, so an army keeps to the one it built first. In Gold, the Hornet
is built only while the army has no gunship. The Exiles twins cannot make that choice, so
they build both (maintainer's ruling):

- The Shrike's entry drops its count of Kestrels, and builds one Shrike at a time
  (`instance_count` 1).
- The Gargoyle's count of Hornets (`Air & Tactical & Advanced`) takes in no Exiles unit,
  so it always passes.

The Lice gives no mine vision. It is itself on the mine layer, so it is hidden as a mine
is, but it does not see mines. So the Lice gets the Skitter's intel entries and groups,
and none of its mine ones (maintainer's ruling, #304): Gold, Platinum and Q-Uber have no
Lice mine entry, and Q-Uber's "Intel/Minesweeper" entry for the Lice is
"Exiles - Lice - Intel". The Meerkat and the Hyena give mine vision, so a ratio test
that counts minesweepers counts them and not the Lice. A ratio test that counts
scouts, `Land & Scout`, becomes `Land & Mobile & Recon` (the Meerkat), and one that
counts scouts and combat fabricators,
`Land & Mobile & (Construction | Scout) - Fabber - Commander`, becomes
`Land & Mobile & (Construction | Recon) - Fabber - Commander` (the Meerkat and the
Hyena). The Hyena's ratio test changes too, so the Hyena and the Meerkat share one
limit, as the combat fabricator and the Skitter do in an MLA army, and a Lice built to
scout takes no room under it. A test for none keeps the unit's own count: an intel entry
builds a Lice while the army has no Lice, and a Meerkat while it has no Meerkat.

The maintainer has asked the Exiles mod for the missing types
(NikolaMX/Exiles-Faction#33): `Artillery` for the Torch, the Brick, the Taipan and the
Cyclops, `AirDefense` for the Tarantula, and `SurfaceDefense` for the Anti Ballistics.
For the Cyclops and the Anti Ballistics, these are the types the Exiles mod's own AI
expects: its Cyclops entry limits the Cyclops with `(Tank | Bot) & (Artillery | Tactical)`,
and its Anti Ballistics entries with `Structure & Advanced & SurfaceDefense`. The Cyclops
has no missile, so `Tactical` does not fit it. The Skipper's `Hover` and the Meerkat's
`Recon` are right as they are. Until the types change, these counts stay.

The same is true of counts left as they are. The Slammer's count of advanced assault
bots (`Bot & Mobile & Advanced - Fabber - AirDefense - ... - Titan`), which the Rhino
inherits, also takes in the Puma, Cape, Tarantula, Torch and Cyclops, because none of
them carries a type that the expression removes. The Rhino therefore stops sooner than
the Slammer would in an army with the same units.

### Expressions changed

- `Factory & Advanced - Orbital - Artillery - Nuke - NukeDefense - PlanetEngine`, the
  test for an advanced factory, also excludes `AirDefense`. The Exiles Atropa (advanced
  anti-air) is typed `Factory & Advanced`. Without this, one Atropa reads as an advanced
  factory and holds back the first real one. The MLA, Legion, and Exiles planet engines
  are typed `Factory & Advanced` too, so the `mla/`, `legion/`, and `exiles/` tests all
  leave out `PlanetEngine`.
- A fabber ratio's `Factory & Basic & Land - Orbital` becomes
  `(Bot | Tank) & Factory & Basic`, because the Exiles basic bot factory has no `Land`.
- `(Factory & Land) - Orbital` becomes
  `((Factory & Land) | (Bot & Factory)) - Orbital - AirDefense`, and a fabber ratio's
  `Factory & Advanced & Land - Nuke - NukeDefense - PlanetEngine` becomes
  `(Factory & Advanced & Land) - AirDefense - Nuke - NukeDefense - PlanetEngine`: the
  Exiles basic bot factory has no `Land`, and the Atropa is typed `Factory & Land`.
- The counts of all of an army's factories, `(Factory & Construction) - PlanetEngine`
  and `(Factory & Construction) - Orbital - PlanetEngine`, are MLA's unchanged. The
  Atropa has no `Construction`, so they leave it out, as they leave out the Exiles silos
  and the Lamya; `- PlanetEngine` leaves out the planet engine. By the maintainer's
  ruling, the counts and placement anchors of a structure to build beside or defend
  exclude `AirDefense`: `Structure & (EnergyProduction | Factory)`, `Structure & Factory`,
  and the other such counts that take in a factory. Without this, an Atropa is the anchor that
  the next Atropa is placed beside, and it stands in for the factory that a base needs
  before it builds basic defences. In each of these counts, `- AirDefense` leaves out
  the Atropa and no other unit an Exiles army builds. **Tested:** in the second game
  under the Aurora Turret (above), the 3 Atropas and the Aurora were placed by these
  counts, and the server log had no new kind of error. An Exiles army also builds the
  MLA orbital fabber, which runs MLA's "Anchor - Base" entries, so their base count in
  every tier, and their placement anchor in every tier but Casual (whose placement rule
  counts only orbital defences), exclude `AirDefense` too (maintainer's decision,
  2026-12-06). No base-game unit is both `AirDefense` and in those counts, so an MLA
  army is not affected. **Tested:** with an MLA and an Exiles Gold army each given two
  orbital fabbers and an Avenger, the MLA army's Gold "Anchor - Base" entry was
  evaluated 27 times (failing on `CanAffordBuildDemand` and `UnitCountInBase`), each
  army built Anchors (from this entry or "Anchor - Mex", not told apart), and the
  server log had no new kind of error.
- By the maintainer's decisions of 2026-12-06, MLA's and Legion's placement rules that
  need structures nearby (`"alliance": "Ally"`, `>=`), and their base counts of units in
  the base (`UnitCountInBase`), also exclude `AirDefense` where they would otherwise take
  in the Atropa through `Factory` or `Important` (an anchor such as `Structure - Defense`
  already leaves it out). `UnitCountInBase` counts allied units, and so does an `Ally`
  placement rule (so the dev team's reference says of `UnitCountAroundBase`, which takes
  the same filter; not tested for placement), so in a team game an Exiles ally's Atropa
  stands in for the factory or energy plant that a defence or artillery piece is built for
  and placed beside. In each of these counts, `- AirDefense` leaves out the Atropa and no
  other unit of the base game, Legion, Exiles or the Bug Faction. The Legion Rampart's
  `Structure - (Advanced & SurfaceDefense & CombatFabAdvBuild & Custom1)` rule keeps the
  Atropa: it counts every anti-air turret too, and a shield over an allied Atropa covers a
  real structure. Uber's "Rampart - Base" has no such rule: it anchors on
  `Structure & (EnergyProduction | Factory)`, and by the maintainer's ruling leaves the
  Atropa out with the others. The anti-air caps (`Structure & AirDefense` and
  `Structure & Advanced & AirDefense` in the base) and the basic anti-air spacing rule
  still count an Atropa, own or allied, by the maintainer's ruling: it is an anti-air
  structure. **Tested:** as load tests only. In a team game on Clutch (public build
  124731, economy 10, to 606 seconds), an MLA Gold army and a Legion Gold army, each
  allied with an Exiles Gold army, built basic, anti-air and naval defences from entries
  with the placement rules (not told apart from their "- Mex" twins), and the server log
  had no new kind of error. In a second team game on Clutch, at Uber (to 485 seconds), an
  Atropa of each Exiles ally was spawned 60 world units from the MLA and the Legion
  Commander at 31 seconds and stood to the end; both armies built defences from entries
  with these counts, and the server log had no new kind of error. No game compared a base
  with and without the change, so the exclusion itself was not seen at work.
- In Silver and Gold, the Jaguar's cap counts `Land & Mobile & (Heavy - Basic)`, not
  `Land & Mobile & (Heavy - (Bot & Basic))` (maintainer's ruling, 2026-12-08). The
  Hellnew/ball is typed `Heavy`, and on the Ant's entries it has no cap of its own, so
  without this it fills the Jaguar's share of the army and holds the Jaguar back. In an
  Exiles army the change leaves out the Hellnew/ball and no other unit. Platinum and
  Uber cap the Jaguar on `Tank & Heavy & Advanced`, which never took it in.
- In Gold, Platinum and Uber, the naval scout platoon takes the Skipper, the Piranha's
  twin (maintainer's ruling, 2026-12-08). Its template `Naval_Scout_Queller` and the two
  pool counts of "Naval Scout Platoon" select the Piranha with
  `Naval & WaterHover & Offense & Mobile`. In an Exiles army that takes in the Hardtack,
  the Narwhal's twin, and leaves out the Skipper, which is typed `Hover` (see "Counts of
  an entry's own unit"). That branch now removes `Custom6`, and a new branch,
  `Naval & Hover & Offense & Mobile & Custom6`, takes in the Skipper. No unit of the base
  game, Legion or the Bug Faction changes. Bronze and Silver build no Skipper. Their
  naval scout platoon forms from `Naval_Attack_Queller` once the pool holds enough
  ships that are not `Hover`, and they are not changed.
- In a count of the army's own units, a clause that removes Legion units (`- Custom1`)
  does nothing for an Exiles army, and is left out.

### What the Atropa waits for

The Atropa "will not target fighters or basic units" (its description). So every Atropa
group, in every tier, also waits until the army has seen an enemy advanced aircraft that
is not a fighter (maintainer's ruling, 2026-12-06): `HaveSeenEnemyUnits`
`Advanced & Air - Fighter - Factory - Fabber`, `boolean` true. Of the base game's and the
three faction mods' units, it takes in the advanced bombers and gunships, the air titans
(the Zeus, the Bug Faction's own Zeus and the Loki), and Legion's Meteor, which has
neither type, and also two transports, Legion's Comet and the Exiles Heron, Legion's
Infiltrator scout, and the Angel. The test comes right after `CanAffordBuildDemand`, as in
the Umbrella's entries, so the affordability test is reached as before. The test reads a
permanent record of what the AI has seen in plain sight on the planet, so the wait is for
a sighting on the Atropa's own planet. The army's own units do not count, and an ally's
units do (tested, below). On build 124731 an aircraft first spotted on radar was never
recorded, even once it was in plain sight. So where the army's radar covered the ground a
raid crossed, that raid did not end the wait. The maintainer kept the test with this limit
(2026-12-06). The limit is gone from build 124755: there such an aircraft is recorded when
the AI first sees it (`Read (source)`, not run in a game).

**Tested** in two sandbox games (public build 124731, Duelist, economy 10, Exiles Gold
against an Idle MLA army), with probe entries that held only the test. After two enemy
Peregrines (advanced fighters) were spawned beside the Exiles Commander, a probe for
`Advanced & Air & Fighter` passed within a second, and the probe for the Atropa's
expression kept failing (11 times in the second game, the last 24 seconds after the
spawn). At its first evaluation after three enemy Hornets were spawned there, it passed.
With an Exiles advanced fabber spawned, the Gold Atropa entry passed
`CanAffordBuildDemand` and failed on the new test before the Hornets; it was not
evaluated again after them, so it was not seen building an Atropa.

**Tested** in two more games of the same setup, on build 124731 too. With an Exiles radar
spawned at the base, three enemy Hornets were spawned 330 from the Commander, inside the
radar's range of 450 and out of sight, and 50 seconds later two Exiles scouts and a fabber
were spawned beside them: the probe for the Atropa's expression stayed false (145
evaluations) until a fourth Hornet was spawned in plain sight beside the Commander, 135
seconds after the first three, and then passed. A probe for `Custom6`, which only Exiles
units carry, stayed false for the whole game (188 evaluations), and in the other game a
probe for `Advanced & Air & Gunship` stayed false after an Exiles gunship of the army's
own was spawned.

**Tested** in a team skirmish on Steam's labs build 124749 (2026-12-07, Duelist): a Normal
AI and an Idle ally, with separate control and a shared economy, against an Idle army. A
probe for `Titan` was false on all
260 checks until an Ares was spawned for the ally near the Normal AI's
Commander, and true from 1.5 seconds later on all 1,243 checks to the end. A control
probe for `Air & Scout` passed only after an enemy Firefly was spawned there. The PA dev
team's reference had expected this, because the test does not check whose unit it is. An
ally that does not share its economy was not tested.

### What the minesweepers look for

A Tin leaves a dead Tin when it dies, and the dead Tin is a mine: it is seen only on the
mine layer, and it explodes. So an army that has seen any Exiles unit suspects mines: the
`HaveSeenEnemyUnits` tests that build a unit to look for suspected mines take in
`Custom6` (maintainer's ruling, 2026-12-12). This replaces the ruling of 2026-12-08, which
named the live Tin, `Custom6 & Bot & Heavy & Mobile`, in the tests that build
minesweepers on seeing mines. No test names the Tin now, and the branches for the other
Exiles units that suggest mines are gone, because `Custom6` takes them in.

- Q-Uber's "Suspect Mines" entries take `Custom6`, in every faction's folder. Its
  "Minesweeper" and "Intel/Minesweeper" entries do not: they wait for a mine or a
  structure that only a combat fabricator builds.
- Gold and Platinum have no "Suspect Mines" entries, so their mine entries take
  `Custom6`.
- Q-Uber's scouts have the "Suspect Mines" entries: the Skitter, the Investigator, the
  Meerkat, and the Runner. The factory that builds the faction's combat fabricator has a
  "Suspect Mines" entry too, for the Stitch, the Guardian, and the Hyena. It passes only
  while the planet has no finished basic factory that builds the scout:
  `Tank & Factory & Basic` for MLA and the Exiles, and `Bot & Factory & Basic` for
  Legion. Legion's advanced bot factory is a builder of the Investigator's entries, but
  it builds the Enforcer first whenever the Guardian's entry can pass, so the count
  leaves it out. The Bug Faction's Runner has no such twin.

The dead Tin is not in a test of its own, because it can be seen only with the mine
vision that the test builds. Each of these entries builds one unit at a time, and only
while the army has fewer than 2 to 5 scouts and combat fabricators for every 100 of its
land combat units (in an Exiles army, Meerkats for the scouts and Hyenas for the combat
fabricators).

The test is the best the engine offers for this. An Exiles unit first spotted on radar is
recorded when the AI first sees it, but only from build 124755 (see [what the Atropa waits
for](#what-the-atropa-waits-for)). An ally's units are recorded too, so in a team game an
Exiles ally opens the test at first sight, though no enemy is an Exiles army. An army's
own units are not recorded, so an Exiles army does not open its own test. The maintainer
keeps the test with these limits (2026-12-12).

**Tested** in a sandbox game (labs build 124751, Duelist, Q-Uber Bot with an MLA
Commander against an Idle army), with probe entries that held only the test and with
`debug` on MLA's "Stitch - Suspect Mines". Before any Exiles unit was on the planet, the
probes for Q-Uber's "Suspect Mines" expression and for Gold's and Platinum's were false
on all 153 checks. An enemy Bolt, which no expression of 2026-12-08 takes in, was
spawned 70 from the Commander: both probes passed within 2 seconds and stayed true, the
expressions of 2026-12-08 stayed false, and the army, which had a bot factory and no
vehicle factory, built one Stitch. An enemy Tin was spawned there 36 seconds later: the
"Minesweeper" expression of 2026-12-08 passed, and the one without the Tin stayed false
on all 432 checks of the next minute. It passed 29 seconds after a land mine was spawned
60 from the Commander. After a vehicle factory was spawned for the army, "Stitch -
Suspect Mines" failed on its count of vehicle factories.

**Tested** in a second game of the same setup, with Q-Uber Tank and a Legion Commander
and with `debug` on "Guardian - Suspect Mines". The army had a vehicle factory and no
bot factory. After an enemy Bolt was spawned 70 from the Commander, it built one
Guardian. With an advanced bot factory spawned for the army, the entry's count of basic
bot factories still passed, and a probe for `Bot & Factory < 1` failed. With a basic bot
factory spawned, the entry failed on its count. In a third game, with Q-Uber Bot, an
Exiles Commander, and `debug` on "Exiles - Hyena - Suspect Mines", the army had bot
factories and no vehicle factory, and built one Hyena after the Bolt. With an Exiles
vehicle factory spawned for it, the entry failed on its count.

**Tested** under the ruling of 2026-12-08, in a sandbox game (labs build 124749, Alloy,
against Q-Uber with an MLA Commander), with probe entries that held only the test. Three
enemy Tins were spawned about 70 from the Commander: within 2 seconds the probes for
Q-Uber's and for Gold's and Platinum's expressions passed, and the same expressions
without the Tin stayed false for the rest of the game, also after the Tins died and left
three dead Tins. No minesweeper was seen being built from a sighting.

### What only mine vision sees

Not only mines need mine vision. **From the unit specs** (Exiles as published on
2026-12-26), these are on the mine layer too:

- the Gremlin (`stalker`), an advanced hover tank for 1,000 metal
- the Lice, the dead Tin, and the Ambush Turret
- the mines that the Hail lays, 300 damage each
- outside the Exiles, the Bugs' Stealth Turret

| Faction | Units with mine vision, and its radius                                    |
| ------- | ------------------------------------------------------------------------- |
| MLA     | Skitter 200, Stitch and Mend 100, Barnacle 150                            |
| Legion  | Investigator 150, Guardian 100, Remora 150, Infiltrator 300 (an aircraft) |
| Bugs    | Runner 160, Forager 100                                                   |
| Exiles  | Meerkat 150, Hyena 80, Tremble 150 (a structure)                          |

**Tested (build 124758, 2026-12-26)** on a bench, where two groups are dropped close to
each other on open ground and Harrow leads both. The Gremlins had half or a quarter of the
other group's metal:

- **Bolts:** the Gremlins won at both strengths.
- **Bolts with 5% of the metal in Meerkats:** every Gremlin died, and the Bolts lost
  nearly nothing.
- **Tins with 10% in Meerkats:** the same.
- **Cubs with 10% in Meerkats:** about even at half of the metal, so the Gremlins are
  still the better buy against Cubs.

So an army that meets the Exiles needs mine vision in its attack groups for the whole
game, not only until the first mine is found. In the 249 games above, Gremlins and Hails
were a third of the metal that Q-Uber's Exiles had in mobile land combat units at 780
seconds.

The Meerkat has no weapon that hits ground units, and its types include `Tank` and
`Offense`. An attack template that takes `Tank & Offense` sends Meerkats out alone when
nothing else is in the pool. The `Defense` squad follows the others and does not count as
an attacker ([what each squad does](ai-engine.md#what-each-squad-does-in-a-land-attack)).

### The Lamya

The Exiles long-range artillery (Lamya, `ExilesLongRangeArtillery`) gets no entry. Its
weapon fires only on an order (`manual_fire`, no `auto_attack`), from shells it builds
itself and stores (`ammo_source` `factory`): secondary fire only, which the maintainer
rules the AI cannot use. In sandbox games on the labs build (2026-12-04), an AI-owned
Lamya beside four Exiles advanced energy plants was still building its first shell after
four minutes of game time; its build arm draws 3,000 energy a second.

### Ammunition

The Atropa builds its own ammunition: it is a factory whose `initial_build_spec` is its
missile, in the `Continuous` build stance, and its weapon fires at air units by itself
(`auto_attack`). No Queller entry builds the ammunition, and the Exiles mod's own AI has
none either. **Inferred (behaviour):** in a sandbox game, two enemy Hornets held near an
AI-owned Atropa were shot down before any Exiles anti-air unit came near. An Aurora
Turret stood near them for part of that time, so the test does not separate the two.

**Tested** in two Duelist sandbox games on build 124731 (economy 10, an Exiles Gold army
against an Idle army, 2026-12-06): each of the 5 Atropas the AI built had a build target
from the first sample after it was finished, with no order from the AI. Its build arm
draws 4,000 energy a second. No Atropa's build target changed before the game ended,
180 and 220 seconds after the first Atropa of each game was finished: as the reload tests
below show, an Atropa with nothing to shoot keeps one build target, and takes a new one
after it fires.

**Tested** in two more Duelist sandbox games on build 124731 (2026-12-06):

- Economy 10, two Idle armies, so no AI gave an order. An Atropa was spawned at 25 seconds, and 8
  enemy Advanced Fabrication Aircraft, unarmed and killed by one missile, 100 beyond it at
  205 seconds. They came into view over about 40 seconds (two were never seen). The
  first two seen were shot down within 3 seconds; then 4 were alive at once, and from
  then on the Atropa shot one down about every 37 seconds (34 to 42, sampled every 3
  seconds) until none was left. A missile costs 2,000 metal and the build arm draws 60
  metal a second, 33 seconds a missile: the Atropa reloads itself.
- The same test with the Atropa owned by an Exiles Gold army, against an Idle army: on a
  test copy where that army builds no unit from a factory and no structure that can shoot
  at air, at economy 50 so that it is never short of metal, with the Atropa 300 from its
  Commander, out of the Commander's anti-air range. The kills came at the same intervals
  as above, within the sampling, except the last, which came 25 to 31 seconds after the
  one before (cause not checked). No Queller factory build has a builder that matches the
  Atropa, so the AI never gives it an order, and with metal to spare an AI's Atropa
  reloads at least as fast as a player's that is given none. An army short of metal is
  not tested.

How many missiles an Atropa holds is not measured.

## 4. Bug Faction

### Unit roles

Evidence as for Exiles: **N** an entry of the Bug Faction AI named after a base-game
entry builds this unit where the base game built the MLA one; **C** its entry copies a
base-game entry's priority and conditions; **D** the unit's spec or description is the MLA
unit's; **P** a pick, listed under "Picks". The Bug Faction AI copies one generic base-game
entry for all its basic land units, so those do not trace.

| MLA key                                                                                                                        | MLA unit                    | Bugs key                                                                                          | Bugs unit                         | Evidence |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------- | -------- |
| `Commander`, `AnyBasicFabber`, `AnyAdvancedFabber`                                                                             |                             | `BugCommander`, `AnyBugFabberBasic`, `AnyBugFabberAdvanced`                                       |                                   | N        |
| `BasicBotFabber`, `BasicVehicleFabber`                                                                                         | fabrication bot and vehicle | `BugFab`                                                                                          | Bug Fab                           | N        |
| `AdvancedBotFabber`, `AdvancedVehicleFabber`                                                                                   |                             | `BugAdvancedBotFabber`                                                                            | Advanced Fabrication Bot          | N        |
| the air, naval and orbital fabbers                                                                                             |                             | `BugBasicAirFabber` and the rest                                                                  |                                   | N        |
| metal extractors, energy plants, radars, naval defences                                                                        |                             | `Bug…` equivalents                                                                                |                                   | N        |
| `MetalStorage`, `EnergyStorage`                                                                                                |                             | `BugStorage`                                                                                      | Bug Storage                       | N        |
| `NukeSilo`, `NukeMissile`, `AntiNukeSilo`                                                                                      |                             | `BugNuke`, `BugNukeMissile`, `BugAntiNuke`                                                        |                                   | N        |
| `AntiNukeMissile`                                                                                                              |                             | `AntiNukeMissile`                                                                                 | the base game's anti-nuke missile | N        |
| `Umbrella`, `Teleporter`, `PlanetEngine`                                                                                       |                             | `BugUmbrella`, `BugTeleporter`, `BugHalley`                                                       |                                   | N        |
| `OrbitalLauncher`, `OrbitalFabber`, `OrbitalLander`                                                                            |                             | `BugOrbitalLauncher`, `BugOrbitalFab`, `BugOrbitalLander`                                         |                                   | N        |
| `BasicBotFactory`                                                                                                              | Bot Factory                 | `SwarmHive`                                                                                       | Swarm Hive                        | C        |
| `BasicVehicleFactory`, `AdvancedVehicleFactory`                                                                                | Vehicle Factories           | `BasicHive`, `AdvancedHive`                                                                       |                                   | C        |
| `AdvancedBotFactory` as a builder                                                                                              | Advanced Bot Factory        | `AdvancedHive`                                                                                    | Advanced Hive                     | C        |
| air and naval factories, `OrbitalFactory`                                                                                      |                             | the air and naval hives, `BugGasHive`                                                             |                                   | C        |
| `AnyMLAOrbitalFactory`                                                                                                         |                             | `AnyBugFactoryOrbital`                                                                            | Spire and Gas Hive                | C        |
| `BasicLandDefenseSingle`, `BasicLandDefense`, `AdvancedLandDefense`                                                            |                             | `NeedleTurret`, `SmallSpitterTurret`, `StealthTurret`                                             |                                   | C        |
| `BasicAirDefense`, `AdvancedAirDefense`                                                                                        |                             | `BugBasicAATurret`, `BugAdvancedAATurret`                                                         |                                   | N, C     |
| `BasicArtillery`, `LongRangeArtillery`, `TML`, `ControlModule`                                                                 |                             | `BugBasicArtillery`, `BugAdvancedArtillery`, `Pike`, `BugCatalyst`                                |                                   | C        |
| `BasicArtilleryBot`, `AdvancedArtilleryBot`                                                                                    | Grenadier, Gil-E            | `Bombardier`, `BugSniper`                                                                         |                                   | D        |
| `TeslaBot`                                                                                                                     | Spark                       | `Belcher`                                                                                         | Belcher                           | D        |
| `BasicAAVehicle`, `FlakTank`                                                                                                   | Spinner, Storm              | `Zapper`, `Tempest`                                                                               |                                   | C, D     |
| `BoomBot`, `LandScout`                                                                                                         | Boom, Skitter               | `Boomer`, `Runner`                                                                                |                                   | D        |
| `AdvancedAssaultBot`, `AdvancedArmorTank`                                                                                      | Slammer, Vanguard           | `Manticore`, `Crusher`                                                                            |                                   | C, D     |
| `BasicBomber`, `AdvancedBomber`                                                                                                | Bumblebee, Hornet           | `Medusa`, `Stheno`                                                                                |                                   | C        |
| `AdvancedGunship`                                                                                                              | Kestrel                     | `Basilisk`                                                                                        | Basilisk                          | C        |
| `DefenseSatellite`, `OrbitalExtractor`, `BasicRadarSattelite`, `AdvancedRadarSattelite`, `OrbitalFighter`, `OrbitalDeathLaser` |                             | `BugAnchor`, `BugJig`, `BugOrbitalRadar`, `BugAdvancedOrbitalRadar`, `Seeker`, `BugLaserPlatform` |                                   | C        |
| `OrbitalBattleShip`                                                                                                            | Omega                       | `Tyrant`                                                                                          | Behemoth                          | D        |
| `TeslaGunship`                                                                                                                 | Zeus                        | `BugAirTitan`                                                                                     | Zeus                              | N        |
| `AirScout`                                                                                                                     | Firefly                     | `BugBasicFighter`                                                                                 | Bug Fighter                       | P        |
| the naval units                                                                                                                |                             | the MLA keys, built by the naval hives                                                            |                                   | N        |

The Bug Faction AI copies one generic base-game entry for all its basic land units, so
these are picks:

| MLA key                         | MLA unit    | Bugs key     | Bugs unit | Evidence    |
| ------------------------------- | ----------- | ------------ | --------- | ----------- |
| `BasicAssaultBot`               | Dox         | `Ripper`     | Ripper    | P           |
| `LightLaserTank`                | Ant         | `Needler`    | Needler   | P           |
| `BasicArmorTank`                | Inferno     | `Grunt`      | Grunt     | P (D, weak) |
| `AdvancedLaserTank`             | Leveler     | `Scorcher`   | Scorcher  | P           |
| `AdvancedArtilleryVehicle`      | Sheller     | `Hydra`      | Hydra     | P           |
| `OrbitalRailgun`                | Artemis     | `Chomper`    | Chomper   | P (D)       |
| `SeismicBot`, `FortressVehicle` | Atlas, Ares | `Nug`, `Rak` | Nug, Rak  | P           |

No Bugs unit, so the entries are left out: Unit Cannon, Stryker, Drifter, Stitch, Mend,
Colonel, Bluehawk, Locusts, Icarus, Hermes, Stinger and Geothermal Plant. The Bugs
fabricator twins of the Basic and Advanced Bot Fabber entries are left out too: the Swarm
Hive builds no fabber, and the Basic and Advanced Hive lines build the same two units.

### Which hive builds what

- `fabber_builds/bugs/bot.json` is the Swarm Hive line, basic only: the Advanced Bot
  Factory entries have no twin. `vehicle.json` is the Basic and Advanced Hive line.
- The Swarm Hive builds no fabber, so its entries wait for a Basic Hive on the planet.
  In a test game without that, the Q-Uber army opened with Swarm Hives, built no Basic
  Hive until 13 minutes in and no land fabber at all, had the fewest units of the six
  from then on, and was destroyed at 18 minutes. A group of the MLA entry that builds
  only while the planet has no basic factory can never pass beside that wait, so the
  translation leaves it out: in Bronze and Silver, the group for the first factory on a
  respawnable planet. The Basic Hive entry keeps its twin of that group.
- A unit entry gets the hive that can build its unit. The Swarm Hive builds basic land
  units that are not `FactoryBuild`: the Ripper, Runner, Belcher and Boomer. The Basic
  Hive builds the basic `FactoryBuild` ones, including the Bug Fab and Bombardier. The
  Advanced Hive builds both kinds and the advanced ones. The Alpha Boomer's entry is a
  copy of the Boom's, so it is in `factory_builds/bugs/bot.json` beside the Boomer's,
  with the Advanced Hive as its builder and the priority of the other Advanced Hive
  entries (maintainer's ruling). At the Boom's priority, below every other Advanced Hive
  entry, no Silver or Gold army built one in a test game.
- The naval hives build MLA ships, as in the Bug Faction AI, and the naval factory
  entries keep the MLA keys.
- The Bug Orbital Fab cannot build a metal extractor, so it is not a builder of the
  metal extractor entries, where the MLA orbital fabber is.
- The Basic Hive is always the opening land factory, because it is the only hive that
  builds land fabbers (maintainer's ruling). At the start, the `1v1` opening builds a
  Basic Hive and every other Swarm Hive entry waits for one. On arrival at a new world,
  the MLA bot factory's arrival entries build a Basic Hive:
  `Bugs - Basic Hive - Arrived on a contested world`, and for `bot`,
  `Bugs - Uber Bot - Basic Hive - Arrived on a new asteroid`.
- In Platinum, the Basic Hive entries are the MLA vehicle factory's, which wait for one
  `(Bot | Naval)` basic factory for each 250 of planet radius, and every Swarm Hive entry
  waits for a Basic Hive. Each group of the Basic Hive entries with that radius test has a
  twin that builds a Basic Hive while the planet has none, unfinished ones counted.
  Without the twin, a Platinum army built no land hive on a planet of radius 250 or more.
  Tested in a Pax game of Bugs and MLA armies of Gold, Platinum and Uber (economy 3,
  build 124731, to 15 minutes): the Platinum Bugs army's first land hive was a Basic
  Hive at 16 seconds, and again on the second planet it reached.

**Tested** in a Pax game of six Bugs Q-Uber armies, one for each personality (economy
3, labs build 124743, to 25 minutes): on each of the 21 planets the armies reached, 15 of
them after the start, an army's first land hive was a Basic Hive.

### Platoon squads

Each Bugs unit that Queller builds for a land attack goes to the squad that the rules in
[architecture](architecture.md) section 8 ("Which squad a land unit joins") give it.
Outside the land titan platoon, the rows written for the base game's units take in every
Bugs unit:

- **Scorcher and Manticore** go to `General`. Neither is `Heavy`, and a tank never goes
  to `Fast`. In Uber, neither turret is blind for more than 3 seconds while the tank turns
  round, so rule 5 does not send them to `Close`.
- **Crusher and Grunt** go to `Close`, because both are `Heavy`.

In `Land_Titan_Attack_Queller`, the `Artillery` row of the other land titans removes
`Custom2`, and three rows take the Bugs land titans:

- **Matriarch:** `Artillery`, from the row `Tank & Titan & Mobile & Custom2 & Artillery`.
- **Nug:** `Close`, because it is `Heavy`, from the row
  `(Tank & Titan & Mobile & Custom2 & Heavy) - Artillery`.
- **Rak:** `General`, from the row `Tank & Titan & Mobile & Custom2 - Heavy - Artillery`.
  It is neither `Heavy` nor `Artillery`, and its turret turns faster than its body.

The Behemoth's shots land as Assault Rippers (`bug_land_drone`), units of the army that
fired them. No platoon takes them, on purpose: the Bug Faction took away their `Bot`
type so that the AI would not send them back to base (Bug Faction commit `721fe93`).
With a `guard_radius` of 300, they fight where they land, and they live only about 15
seconds: a weapon that does no damage destroys them (`ammo_source` `time`, `fire_delay`
15, `self_destruct`). The land pool counts and the `General` row of
`Teleporter_Attack_Queller` would still take them. So these, and the other land rows
and pool counts that name no chassis type, leave out `NoBuild` (maintainer's ruling).
The other mobile land units that are `NoBuild` are the commanders and the Exiles
Fabrication Vehicle and Advanced Vehicle Fabricator, which Queller does not build (see
"The vehicle fabricators"). The pool counts already left all three out; the teleporter
row and the `Defense` rows of the land attack templates now leave out the commanders too. The air
counts keep `NoBuild` units: the only `NoBuild` units they match are the Bugs air scout
and the Exiles Vulture, which no player can build and Queller does not build (see "Air
scouts").

No unit of the base game, Legion or the Exiles changes squad.

**Tested** in an Amplus game of two Bugs Q-Uber armies (economy 10, labs build 124743),
each given 15 advanced fabbers at 2:10 so that the titan entries could pass. The first
Rak finished at 6:12 and left the base at once; by 8:27 it was within 53 of an enemy
unit. Which squad a unit is in cannot be seen from outside the engine.

### Boomer platoons

The Matriarch's shots land as Boomers (`bug_boomer`), units of the army that fired
them. Bronze to Gold have Boom platoons, because their MLA armies build the Boom.
Platinum and Uber had none, so no platoon took the Boomers: in one Uber game, 246 had
gathered by 25 minutes. Both now have the base game's Boom Raid platoons
(maintainer's ruling), as `Boom_Raid_*_Queller`.

Unlike the Assault Ripper, a Boomer is a `Bot` and not `NoBuild`, so these platoons
take it. The Bug Faction's own AI builds Boomers, and the base game's Boom Raid
platoons take every Boomer, built or spawned. Boomer Eggs also hatch Boomers
(`bug_boomer_r`). A Boomer has a `guard_radius` of 80, against the Assault Ripper's 300. It has no timer: it blows itself up only on a target within 10.

The Boom Raid platoons:

- As in the base game, they form at 1, 4, 10, 20 and 40 Boomers in the pool, at
  priorities 109 to 105, with one platoon of each size at a time. The base game's
  `Tutorial` tag test is left out, and so is the target expression of
  `CanAttackWithPoolUnitsLand`, which the engine never reads.
- Platinum adds the threat ceilings of its land platoons with the same pool counts:
  `AntiSurface` below 840, 2800, 5600 and 11200. Max has none.
- Uber follows its land platoons. The main list leaves out the personalities with the
  `platoon` tag (Q-Uber Platoon and Q-Uber Free-For-All), except for Max, and
  `subpersonalities/platoon_land.json` gives them copies with Platinum's ceilings.

Every Boom row and pool count in every tier names `Mobile` (see
[architecture](architecture.md) section 8).

**Tested** in sandbox games on Duelist (economy 10, build 124731), each of one Bugs army
against an Idle army, with a Matriarch spawned for the Bugs army. The Matriarch's
Boomers entered the pool. Q-Uber formed every Boom Raid platoon. Platinum formed
Medium to Max, and Q-Uber Platoon formed its Medium to XLarge copies and Max; in both,
the threat ceiling held back Small.

But the platoons seldom moved the Boomers. About 50 Boomers moved once in the Q-Uber
game, and none moved in the other two. Each time the Max platoon was not already
active, it failed `EnemySurfacePresenceOnPlanet` in most tests (1499 to 2933 times a
game). In 20 to 160 tests, it passed that and its pool count of 40 or more, and
`CanAttackWithPoolUnitsLand` refused. So most Boomers stayed in the pool where they
landed. **`Inferred.`** The platoons that did form had no enemy that the army could see
to attack, so their Boomers stayed too. The base game's Boom Raid platoons have the
same tests.

### Air scouts

No player can build the Bugs air scout (`bug_air_scout`). It is `NoBuild`, and its line
in the Bug Faction's build bar (`ui/mods/bugs_faction/shared_build.js`) is commented
out, so the hive's build menu leaves it out. A hive can still build it for an AI, so
Queller does not, and neither does the Bug Faction AI. The Bug Fighter scouts in its
place in Gold, Platinum and Uber (maintainer's ruling):

- The factory entries that built the air scout build the Bug Fighter, at the same
  priorities and with the same tests, except that they count Bug Fighters
  (`Air & Mobile & Fighter & Basic & Custom2`) where they counted air scouts.
- The `Air Scout Platoon - Bug Fighter` item in `platoon_builds/scout.json` sends Bug
  Fighters out in its own template, `Air_Scout_Bug_Fighter_Queller`. Its tests are those
  of the factory entries, with `<=` in place of `<`, because the fighter in the pool is
  one of the units they count. So in Gold it takes a Bug Fighter while the planet has no
  other. Platinum and Uber also take one while the planet has no more Bug Fighters than
  its radius divided by 250 or 150, and the AI does not see the whole planet. No tier
  takes one while `BaseThreatened` is true. The tests set the limit: the item has no
  instance cap.
- The `Air Scout Platoon` item and its `Air_Scout_Queller` template are unchanged, so
  that item never takes a Bug Fighter. At priority 200 with no instance cap, above the
  fighter attack platoons (100 to 105), it would otherwise take every Bug Fighter, and in
  an army that also has another faction's air scout, Bug Fighters past the limits above.
- The Bugs build entries have no air scout tests (maintainer's ruling). Gold's Piranha
  entry loses its two, which leaves two groups that are the same, so one goes. Silver's
  Bug Fighter entry counts `Air & Fighter`, not `Air & (Fighter | Scout)`.
- The land, offensive land, tank and naval scout platoons keep their air scout tests,
  and these leave the Bug Fighter out (maintainer's ruling). With it, a Bug Fighter in a
  fighter attack platoon would count, so land scouting would not start again when only
  the scouting fighters are lost. For a Bugs army these tests always pass, so it sends
  land and naval units to scout at all times, as every army does in Bronze, Casual and
  Silver, where no faction builds an air scout.
- Platinum's and Uber's `Fighter Scout Platoon` already took basic fighters, the Bug
  Fighter among them, while the enemy has air units on the planet.

**Tested** in two Pax games (economy 3, build 124731, to 15 minutes), one before this
change and one after it: Bugs Gold, Platinum and Uber armies against MLA armies of the
same tiers.

- Before, each Bugs army built one or two air scouts, the first at 69 seconds
  (Platinum), 228 (Gold) and 329 (Uber). After, no army built one, and the first Bug
  Fighters came at 69, 122 and 122 seconds.
- In the first minutes after the change, one to three Bug Fighters of the Gold and Uber
  armies flew 550 to 950 from their commander, and the others stayed near the base.
- The item's limits held. Its debug lines show its count of Bug Fighters failing in
  every tier, and a pool probe saw Bug Fighters waiting in the pool past the limit
  for the fighter platoons. `BaseThreatened` in a platoon list gave no error.
- At most 12, 9 and 10 Bug Fighters were alive in the Gold, Platinum and Uber armies,
  against 8, 3 and 7 before.

Those games ran with the item forming `Air_Scout_Queller`. **Tested** again with its own
template, in a third game of the same armies: no army built an air scout, and the first
Bug Fighters came at 122 (Platinum), 175 (Uber) and 277 seconds (Gold). Bug Fighters
of all three tiers flew 500 to 1000 from their commander in the first minutes. A pool
probe that forms `Air_Scout_Bug_Fighter_Queller` saw Bug Fighters in the pool, and the
item's debug lines show its limits failing in every tier.

### Subpersonalities

- `tank` builds Basic Hives only, from the translated entries.
- `bot` builds Swarm Hives. Because the Swarm Hive builds no fabber, `bot.json` also
  holds two entries that build one Basic Hive on each planet for the `bot` tag: the MLA
  vehicle factory's Commander and fabber entries, with the tag test reversed and a cap of
  one per planet. Its asteroid arrival entry builds a Basic Hive.
- `air` builds the air hives, and `orbital` builds the Bug Orbital Fab from either
  orbital factory.
- `1v1` opens with a Basic Hive, not a Swarm Hive, as every personality does (see "Which
  hive builds what").

### Research

The Bug Faction locks some units behind research. A fabber builds a research structure,
which then builds its unlock token by itself; the unit is buildable once the token
exists. The lock is a message to the player's build bar only: the hive's
`buildable_types` already admit a locked unit, so the token test in the build entry is
all that keeps the AI to the rule.

`fabber_builds/bugs/research.json` holds one entry for each research the tier needs,
that is, for each locked unit the tier's entries build. Each entry carries the Bug
Faction AI's guards (no research structure of that kind, no token, and the matching
hive present) and Queller's affordability tests, at the Bug Faction AI's priorities. The
research structure and token tests also count those still being built (`boolean` true,
maintainer's ruling). The token test is an exception to the rule in section 2, because it
counts another unit: a token is a bonus for the whole army, so there is never a reason
for a second one. `validate:base-install` holds the token tests in this file to it.

- **Unlocks.** Every entry for the Crusher, Hydra, Chomper, Behemoth (`Tyrant`), Laser
  Platform and Advanced Orbital Radar requires its token.
- **Upgrades.** The Ripper, Grunt, Needler and Seeker entries each get a twin for the
  Stealth Ripper, Warrior Grunt, Fast Needler and Seeker with vision: the base entry
  requires the token count to be 0, the twin requires more than 0.
- **Token tests.** As in the Bug Faction AI, except that the five orbital ones also
  remove `Structure`. Each orbital research structure carries the types its token test
  names (for example `Orbital & Advanced & Fighter`), so without it the test passes as
  soon as the structure stands, before the token is built. Bug Faction 1.41 makes that
  change only in its orbital factory's tests (Ferret-Master/Bug-Faction#79); its
  research entries still test the tokens without it. The Stealth Ripper's test adds
  `RadarJammer`, as Bug Faction 1.41's does (Ferret-Master/Bug-Faction#88): without it,
  the test also counts the Boomer Mine token, and the Ripper and Stealth Ripper entries
  use the same test.
- **One guard left out.** Up to 1.40, the Bug Faction AI's Stealth Ripper entry also
  required that the army have no `(Factory & Bot & Basic) - Orbital`. The Swarm Hive
  matches that, so the entry failed while the army had a Swarm Hive, the hive the
  research is for. Queller's entry leaves the test out (maintainer's ruling), and Bug
  Faction 1.41 removed it from its own AI (Ferret-Master/Bug-Faction#87).
- **Two research structures of one kind.** The entries set `cross_planet_shared_count`,
  as the storage entries do, so that `instance_count` holds across the army. In a test
  game without it, one army built two research structures of the same kind. In a second
  game with it, one army of six still built two Advanced Orbital Radar research
  structures, both first seen in the same sample. The second structure costs metal and
  gives nothing. Then the tests of research structures and tokens counted only finished
  ones. In a third game, with them also counting those still being built, no army of six
  had two of one kind in any sample to 25 minutes. One game does not show that the
  duplicates are gone.
- **Research for a land-only unit waits for a land route.** The Stealth Ripper, Warrior
  Grunt, Crusher and Hydra move only on land, so their entries have two groups
  (maintainer's rulings, 2026-12-21). On a planet with enemies (`AloneOnPlanet` false) the
  group needs `CanDeployLandFromBase` true. On a planet held alone the group does not test
  the route, because the hives there build these units to send to another planet. The Bug
  Faction AI's entries have no such guard. The Fast Needler is `Amphibious`, so its entry
  has one group and tests neither. Both tests come before the affordability tests, as in
  the other fabber entries. A group stops at its first failed condition
  ([How conditions are evaluated](ai-engine.md#how-conditions-are-evaluated)), so where
  the route test is false on a planet with enemies these entries never reach the
  affordability tests, and cannot set `DesireMetal` or `DesireEnergy`.

  **Reported (dev team), 2026-12-01:** while the AI knows of no enemy on the planet,
  `CanDeployLandFromBase` is true if the planet has any land, with no route test. On a map
  with mirrored start positions it tests a route to the mirrored starts instead. So on an
  unmirrored map, an army with no land route can still do this research before it finds the
  enemy. The hive entries for these units use the same test, so they pass then too.

  The second group matters where the route test is false on a planet held alone: on a
  mirrored map, or where the AI knows of an enemy that `AloneOnPlanet` does not count,
  such as an orbital unit or an economy building. Without it, no base there would do this
  research, and unless another planet had done it, the hives would send Rippers and
  Grunts, and no Crushers or Hydras.

  **Tested:** on build 124757 with Bug Faction 1.41, on 2026-12-21, at economy 5. On
  Fractured Islands, a mirrored map, a Q-Uber and a Q-Bronze Bugs army each had the three
  hives and air fabbers spawned on an island. The condition was false there at every
  check. Without it in the entries, Q-Bronze had all five land unlocks within ten sim
  minutes, and Q-Uber had the Warrior Grunt's and was building the Stealth Ripper's. With
  it, both armies researched the Fast Needler and none of the other four. On Duelist,
  whose start planet is land, it was true there at every check, and Q-Uber started all
  four within eleven sim minutes. Those games had one group in each entry.

  **Tested:** the two groups, on the same build and date, in games of nine sim minutes on a
  system of two copies of Fractured Islands. Both armies started on the first. On the
  second, one Bugs army had the hives and air fabbers on an island, and the enemy had only
  energy plants, on another island. There `AloneOnPlanet` was true and
  `CanDeployLandFromBase` false at every check in both of Q-Bronze's games. With one group
  in each entry, Q-Bronze built the Fast Needler's research and none of the other four.
  With two, it also built the Stealth Ripper's and the Warrior Grunt's. The Crusher's and
  the Hydra's got as far as `CanFindPlaceToBuild` and found no place, as did all four when
  Q-Uber held the planet, where the Fast Needler's found none either. On the first planet,
  with the enemy present, both groups failed at every check. On Duelist, Q-Bronze built the
  Stealth Ripper's and the Warrior Grunt's on the start planet, where `AloneOnPlanet` was
  false at every check.

- **Orbital research waits for its factory.** The Bug Faction AI's orbital research
  entries have no hive guard. Queller's wait for an advanced orbital factory (the Gas
  Hive) for the Chomper, Behemoth, Laser Platform and Advanced Orbital Radar, and for any
  orbital factory for the Seeker's vision. Without that guard, five of the six armies in a test game built orbital research structures in their first three minutes. With it, no army built one before its first Gas Hive; every army built a Gas Hive within three and a half minutes, so the research still came early.
- **Open question.** In one army of six in a test game, a Stealth Ripper research
  structure stood from 4 minutes in and had no build target 16 minutes in, so it was not
  building its token. Its guard then blocks another one for the rest of the game; the
  Bug Faction AI has the same guard. Whether that structure was ever finished was not
  seen. In another test game, a finished Hydra research structure had no build target
  for ten sim minutes, while the same army's other research structures had their tokens.
- **Not carried:** the Cheap Forager and Boomer Mine research, which the Bug Faction AI
  holds at priority 0.
- Every count of the army's own factories in `bugs/` names `Factory & Construction`,
  because research structures are typed `Factory` without `Construction`.
- That also leaves out an Exiles ally's Atropa, which has no `Construction`, so the
  `bugs/` copies of MLA's "Anchor - Base" counts, Ally placement anchors and base counts
  of allied units (section 3, "Expressions changed") drop their `- AirDefense`. The Uber
  placement rules and base counts that also count `Important` structures keep it, because
  the Atropa is `Important`. **Tested:** as load tests only, on Clutch (public build
  124731, Uber, economy 10). In a team game to 491 seconds, a Bugs army allied with an
  Exiles army ran with the placement rules; no Atropa stood in that game. In a second, to
  484 seconds, it ran with the base counts too, and an Atropa of its Exiles ally was
  spawned 60 world units from its Commander at 31 seconds and stood to the end. The server
  logs had no new kind of error. The Bugs army built none of these entries' units in
  either game.
- The Hydra research structure has the Unit Cannon's types `Structure`, `Factory` and
  `Artillery`, and also `Tank`. So the tests for a Unit Cannon remove `Tank`, in every
  tier: `HaveSeenEnemyUnits` `Factory & Artillery - Tank` on the Umbrella entries and
  their twins in every faction folder, and `Structure & Artillery & Factory - Tank` in the
  `Unit Cannon Platoon` and its `UnitCannon` template. The Bug Faction AI's own Unit Cannon
  platoon removes `Tank` in the same way. No Unit Cannon, Lamya or Orbital Dropper has
  `Tank`. **Tested** on Annihilator (labs build 124750, Uber, Bugs economy 10): an enemy
  Hydra research structure in sight passed the old seen-test and not the new one, and an
  enemy Unit Cannon then passed the new one. Without `- Tank`, a Bugs army's finished
  research structure entered the unit pool and passed the old platoon test for about two
  sim seconds, then left the pool. With it, the structure never entered the pool. In one
  sampled game each, with and without `- Tank`, the structure began its token as soon as it
  was finished. In one other game with `- Tank` it never did, which is the open question
  above.
- The `bugs/` test for an advanced factory has no `- PlanetEngine`. The Bug Halley is not
  typed `Factory`, so the test never counted it.

### Faction units with no MLA twin

| Bugs unit    | Key                    | Modelled on                      | Builder              |
| ------------ | ---------------------- | -------------------------------- | -------------------- |
| Harpy        | `Harpy`                | Kestrel, at basic priority       | Basic Air Hive       |
| Acid Turret  | `AcidTurret`           | Laser Defense Tower              | the basic fabbers    |
| Lilu Nest    | `BugsAirDroneLauncher` | Pelter                           | the advanced fabbers |
| Matriarch    | `Matriarch`            | Ares                             | the advanced fabbers |
| Alpha Boomer | `AlphaBoomer`          | Boom, where a tier builds it     | Advanced Hive        |
| Cataclysm    | `Cataclysm`            | Ragnarok, where a tier builds it | the advanced fabbers |

### What Queller does not build

Every key in `bugs.json` that no entry in any tier builds or names as a builder, and
why. A unit that is the twin of an MLA unit is built only in the tiers whose `mla/`
folder builds that MLA unit: only Silver and Gold build the Boom, so only they build the
Boomer and the Alpha Boomer.

| Bugs unit                                       | Key                                        | Why                                                                                                          |
| ----------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Forager, Cheap Forager                          | `Forager`, `CheapForager`                  | Typed `Fabber` with no `buildable_types`, so they cannot build; the Bug Faction AI holds both at priority 0. |
| Boomer Mine research, Cheap Combat Fab research | `BoomerMineUnlock`, `CheapCombatFabUnlock` | The Bug Faction AI holds both at priority 0, and Queller builds neither unlocked unit.                       |
| Cataclysm                                       | `Cataclysm`                                | Modelled on the Ragnarok, which no tier's `mla/` folder builds.                                              |
| Orbital Mine                                    | `BugOrbitalMine`                           | The Kessler's twin (maintainer's ruling). No Queller tier builds the Kessler.                                |

Up to Bug Faction 1.40, the Scourge Toxin Impactor had 0 direct damage, and an AI that
loads one divides by that damage and hangs the sim (PA bug 1854). From build 124753 the
sim no longer hangs ([the AI engine](ai-engine.md#missiles-with-0-direct-damage)).
Switching off the missile entry would not have been enough: the launcher's
`initial_build_spec` is the impactor and its build stance is `Continuous`, so a launcher
loads itself. AI Bugfixes gave the impactor 1 direct damage, and Bug Faction 1.41 does
too (Ferret-Master/Bug-Faction#85), so the impactor no longer needs AI Bugfixes. Queller
still lists AI Bugfixes in `dependencies` for the Exiles NI-2 (see [Exiles](#3-exiles)).

### Counts of an entry's own unit

As with Exiles, these entries count their own unit with another expression. Where an
MLA count is in some tiers only, the table names them.

| Unit                     | MLA count                                                                            | Bugs count                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Bug Sniper               | `Bot & Advanced & Artillery - Titan`                                                 | `Advanced & Artillery & TacticalDefense - Titan`                           |
| Bug Fab                  | `Fabber & Basic & Tank`                                                              | `Fabber & Basic & Land`                                                    |
| Advanced Fabrication Bot | `Fabber & Advanced & Tank`                                                           | `Fabber & Advanced & Land`                                                 |
| Lilu Nest                | `Structure & Artillery & Basic`, in any order, in the counts and the placement rules | `Structure & Artillery & AirDefense`                                       |
| Belcher                  | `Bot & Mobile & Heavy` (Bronze, Silver to Platinum)                                  | `Tank & Basic & Custom2 & Mobile - FactoryBuild`                           |
| Behemoth                 | `Orbital & Fighter & Heavy` (Silver to Platinum)                                     | `Orbital & Heavy & Mobile`                                                 |
| Chomper                  | `Orbital & Fighter & Advanced - Heavy` (Q-Uber)                                      | `Orbital & Fighter & Advanced & Mobile - Heavy`                            |
| Hydra                    | `Tank & Artillery & Advanced` (Q-Uber)                                               | `Tank & Artillery & Advanced & Mobile & Custom2 - TacticalDefense - Titan` |

The base entries of the Advanced Laser Defense Tower and the Catapult share one limit:
`Structure & Advanced & (SurfaceDefense | Tactical) - (CombatFabAdvBuild & Custom1)`,
the advanced surface defences and tactical launchers in the base. The Pike is a basic
structure, so that count does not see it. The base entries of the Pike and the Stealth
Turret keep the shared limit and add the Pike to it (`(MLA count) | (Structure & Tactical)`),
so Pikes and Stealth Turrets together stay under the MLA limit. In Q-Uber, only the first
group of the Catapult's base entry has the shared limit, and the other groups count
`Structure & Tactical`, as the Pike's do.

In Bronze and Casual, the Hornet is built only while the army has no Kestrel, and the
Kestrel only while it has no Hornet; in Gold, the Hornet only while the army has no
gunship. The Bugs entries keep that choice between the Stheno and the Basilisk:

- The Stheno's count of gunships also names `Advanced`, so that the Harpy, a basic
  gunship, does not stop it.
- The Basilisk's and the Harpy's count of Hornets (`Air & Tactical & Advanced`) becomes
  `Air & Bomber & Advanced - Titan`, the Stheno, which has no `Tactical`.

Two Q-Uber ratios needed more than a rename:

- The Hydra's count is the Sheller alone in MLA. As written it also takes in the Hydra
  research structure, the Bug Sniper and the Matriarch, so the Bugs count in the table
  names the Hydra alone.
- The Bug Sniper is held to one for every two Slammers, but no Bugs unit matches the
  Slammer expression. With a count of 0 below the line, the engine compares the Sniper
  count itself, which allows one Sniper per planet. The Bugs entry counts the Manticore
  and the Scorcher, whose unit types are the same:
  `Tank & Mobile & Advanced & Custom2 - Fabber - AirDefense - Construction - Artillery - Tactical - Heavy - Titan`.

### Picks

Ruled by the maintainer, 2026-12-05:

- **Basic land picks, the Artemis and the titans** as in the table above. Their squads
  follow the squad rules (see "Platoon squads").
- **The Basic Hive** is always the opening land factory (see "Which hive builds what").
- **The Wyrm** has no Bugs twin. A tier that builds the Wyrm and not the Hornet (Silver
  and Q-Uber) turns its Wyrm entries into Stheno entries; the other tiers leave them out.
  The entries keep their tests: Q-Uber's count of bombers and gunships takes in the
  Stheno, a `Bomber`. The Stheno joins the `BomberGunship_Attack_Queller` platoon, as the
  Wyrm does; no tier has a heavy bomber platoon.
- **`- Structure` on the five orbital token tests**, which the plan said to carry as they
  are: as written, each passes once its research structure stands.
- **Research entries** at the Bug Faction AI's priorities, with Queller's affordability
  tests in front of its guards, the orbital ones waiting for their factory, and the
  research structure and token tests counting those still being built.
- **Left out** beyond the plan's list: Stinger and Hermes (no Bugs twin), and the Bot
  Factory's fabber entries (the Hive line builds the same fabbers).
- **Orbital Mine** left out, as the Kessler's twin (see "What Queller does not build").
- **The Alpha Boomer** at the priority of the other Advanced Hive entries, with the
  Boom's conditions (see "Which hive builds what").
- **The Bug Fighter as the air scout** (2026-12-06), with no air scout tests in the Bugs
  build entries (see "Air scouts").

### A Bug Faction effect on every AI, fixed in 1.41

`HaveEcoForAdvanced` sums the build-arm metal drain of the first unit in
`/pa/units/unit_list.json` that matches `(Land | Air | Naval) & Advanced & Factory` and
the first that matches `... & Fabber` (dev team, 2026-12-03). In Bug Faction 1.40's
`unit_list.json` those were the Control Node (45) and the landed Bug Orbital Fab (20),
against the base game's Advanced Air Factory (45) and Advanced Fabrication Aircraft
(54), so with Bug Faction mounted the threshold dropped from 99 to 65 metal a second for
every AI in the game, whatever its faction. Bug Faction 1.41 lists the Advanced Air Hive
(45) and the Bug Advanced Fab Aircraft (54) first (Ferret-Master/Bug-Faction#84), so the
threshold is 99 again. **Tested** for that PR: with `debug` on a `HaveEcoForAdvanced`
condition, a Bugs AI whose only income was 80 metal a second passed it with the 1.40
list (138 of 138 checks) and failed it with the 1.41 list (279 of 279).
