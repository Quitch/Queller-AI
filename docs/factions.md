# Faction mods

How Queller builds for the faction mods it supports, and why each faction unit was
chosen. Read [architecture](architecture.md) section 5 first: it explains how one tree
serves every faction without a gating condition.

Counts live in [the tier inventory](tier-inventory.md). Nothing here states a number.

---

## 1. The factions

| Folder    | Faction          | Mod                              | Unit maps                                             |
| --------- | ---------------- | -------------------------------- | ----------------------------------------------------- |
| `mla/`    | MLA (base game)  | none                             | `ai_unit_map.json`, `ai_unit_map_x1.json`, `mla.json` |
| `legion/` | Legion Expansion | `com.pa.legion-expansion-server` | `legion.json`                                         |
| `exiles/` | Exiles           | `com.pa.nik.exiles`              | `exiles.json`                                         |

`scripts/lib/factions.js` holds the same table for the validators. Add a faction there
first: `validate:schema` rejects a unit_maps file that no faction lists.

A faction's unit map is the mod author's own file, copied unchanged into every tier, so
that a new release of the mod can be compared with it. A key the mod does not define, and
that Queller needs, goes in a separate file named for the faction.

## 2. How a faction's builds are written

Each tier's faction folder is a translation of that tier's own `mla/` folder: the same
file names, the same entries in the same order, with the same priorities and conditions.
What changes:

- **Builders and `to_build`.** Each MLA unit-map key becomes the faction's key for the
  unit in the same role (section 4). An entry whose unit has no counterpart is left out.
  A builder with no counterpart is taken off the entry's list.
- **The unit named by `CanFindPlaceToBuild` and `CanAffordPotentialDrain`.** Translated
  the same way.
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

The faction mod's own AI, under its `pa/ai/`, is the reference for what each unit is for,
not a source of entries. Queller personalities never load it.

The subpersonality files are shared by every faction. Each MLA entry in
`fabber_builds/subpersonalities/{1v1,air,bot,tank}.json` and
`factory_builds/subpersonalities/orbital.json` has a faction twin beside it, named
`<Faction> - ` and the MLA entry's name. `ffa.json` holds Legion entries only.

## 3. Exiles

### The mixed army

The Exiles orbital launcher builds the MLA orbital fabber, and that fabber builds MLA
orbital structures, including the MLA orbital factory. So an Exiles army runs the
`mla/` entries whose builders are the MLA orbital fabber or orbital factory, unchanged
but for one edit for its sake: MLA's "Anchor - Base" entries leave out the Atropa (see
"Expressions changed"):

- An entry whose builders are only `OrbitalFabber`, `OrbitalFactory`,
  `AnyMLAOrbitalFactory` or `AnyAdvancedFactory` has no Exiles twin. The `mla/` entry is
  the one that runs.
- An `AnyMLAOrbitalFactory` entry that builds a unit the launcher can build also gets an
  Exiles twin with `ExilesOrbitalLauncher` as its builder:
  `factory_builds/exiles/orbital.json` holds only these. The Exiles mod's own AI builds
  the same units from its launcher.
- An entry with both kinds of builder keeps only the Exiles ones, and the same
  `shared_instance_count`.

`scripts/lib/factions.js` lists those four keys as the builders an Exiles army also owns,
and the `FactoryHasOpenSlot`/`FactorySlotsEmpty` check gives an `mla/` entry with one of
them no pass against an `exiles/` entry.

### Unit roles

Evidence, in order of strength:

- **N** - the Exiles mod's AI has an entry with the name of a base-game entry, prefixed
  `Exiles - `, and it builds this unit where the base game built the MLA one.
- **C** - its entry copies a base-game entry's priority and conditions.
- **D** - the unit's spec or description is that of the MLA unit.
- **P** - none of these settles it. The pick is Queller's, and is listed under "Picks".

Every MLA key `X` for which the map has `ExilesX` maps to it (N), with these
exceptions and additions:

| MLA key                                         | MLA unit         | Exiles key                             | Exiles unit      | Evidence                           |
| ----------------------------------------------- | ---------------- | -------------------------------------- | ---------------- | ---------------------------------- |
| `Commander`                                     | Commander        | `ExilesCommander`                      | Commander        | N                                  |
| `AnyBasicFabber`                                | basic fabbers    | `AnyExilesBasicFabber`                 |                  | N                                  |
| `AnyAdvancedFabber`                             | advanced fabbers | `AnyExilesAdvancedFabber`              |                  | N                                  |
| `SeaScout`                                      | Piranha          | `ExilesGunboat`                        | Skipper          | N (stock `Gunboat` is that spec)   |
| `Sub`                                           | Barracuda        | `ExilesMeleeSub`                       | Scilla           | N                                  |
| `MissileSub`                                    | Kraken           | `ExilesTorpedoSub`                     | Moray            | N                                  |
| `FlakTank`                                      | Storm            | `ExilesAdvancedAAVehicle`              | Cougar           | N                                  |
| `HeavyBomber`                                   | Wyrm             | `ExilesHeavyBomber`                    | Eagle-Owl        | C                                  |
| `LandScout`                                     | Skitter          | `ExilesLandScout`                      | Lice             | N; a bot, built by the bot factory |
| `FortressVehicle`                               | Ares             | `ExilesHoverTitan`, `ExilesDemitTitan` | Cyclone, Chimera | P                                  |
| `OrbitalFabber` and the other MLA orbital units |                  | the MLA key                            |                  | the mixed army                     |

No Exiles twin, so the entries are left out: Unit Cannon, Stryker, Mend, Colonel,
Catapult, Locusts, Icarus, Horsefly, Atlas, Zeus, Kaiju, Barnacle, Stinger, Single Laser
Defense Tower, Pelter, Stingray and Bluehawk.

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
- **Hellball** (2026-12-05): the Exiles basic armour tank's entries are named
  `Exiles - Hellball`. The tank's spec gives its display name as `Hellnew/ball`.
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
as the Exiles mod's AI does. The NI-2 entries stay at priority 0 until PA bug 1854 is
fixed or the missile changes (maintainer's ruling); `validate:schema` lists each of them
in `SWITCHED_OFF`. The NI-2 has 0 direct damage, and an
AI that loads it divides by that damage and hangs the sim.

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
so when both pass, the engine picks one by a rule that is not documented.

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
builds that MLA unit.

| Exiles unit                                  | Key                                                           | Why                                                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lamya                                        | `ExilesLongRangeArtillery`                                    | Its weapon is secondary fire only, which the AI cannot use (maintainer's ruling; see "The Lamya").                                                        |
| Folga                                        | `ExilesBasicArtillery`                                        | It fires only forward and must be turned by hand when placed. The AI does not handle a static unit whose aim depends on its facing (maintainer's ruling). |
| Fabrication Complex                          | `ExilesFabberTower`                                           | The AI does not handle a fabber that does not move (maintainer's ruling).                                                                                 |
| Wall                                         | `ExilesWall`                                                  | Not used (maintainer's ruling). No MLA entry builds walls.                                                                                                |
| NI-1 missile                                 | `ExilesNukeMissileN1`                                         | Left out (maintainer's ruling). The Exiles mod's AI holds it at priority 0. The NI-2 and NI-3 are built.                                                  |
| Tweaked and Improved Metal Extractor         | `ExilesTweakedMetalExtractor`, `ExilesImprovedMetalExtractor` | Typed `NoBuild`, and the Exiles mod's AI never builds them.                                                                                               |
| Cape                                         | `ExilesRadarJammerBot`                                        | Modelled on the radar jammer tank, which no tier's `mla/` folder builds.                                                                                  |
| every basic or every advanced Exiles factory | `AnyExilesBasicFactory`, `AnyExilesAdvancedFactory`           | Not used as builders: they also take in the planet engine, the Atropa, the Lamya, the silos and the orbital launcher.                                     |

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

The Shrike and the Gargoyle have the same types, so no count tells them apart. In Bronze
and Casual, the Hornet is built only while the army has no Kestrel, and the Kestrel only
while it has no Hornet, so an army keeps to the one it built first. In Gold, the Hornet
is built only while the army has no gunship. The Exiles twins cannot make that choice, so
they build both (maintainer's ruling):

- The Shrike's entry drops its count of Kestrels, and builds one Shrike at a time
  (`instance_count` 1).
- The Gargoyle's count of Hornets (`Air & Tactical & Advanced`) takes in no Exiles unit,
  so it always passes.

The Lice and the Meerkat both give mine vision, so a ratio test that counts land scouts
counts both, and the two share the Skitter's limit (maintainer's ruling). In a ratio test,
`Land & Scout` becomes `(Land & Scout) | (Land & Mobile & Recon)`, and
`Land & Mobile & (Construction | Scout) - Fabber` becomes
`Land & Mobile & (Construction | Scout | Recon) - Fabber`. The Hyena's ratio test changes
too, so the Hyena, the Lice and the Meerkat share one limit, as the combat fabricator and
the Skitter do in an MLA army. A test for none keeps the unit's own count: an intel entry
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

- `Factory & Advanced - Orbital - Artillery - Nuke - NukeDefense`, the test for an
  advanced factory, also excludes `AirDefense` and `PlanetEngine`. The Exiles Atropa
  (advanced anti-air) and the Exiles planet engine are typed `Factory & Advanced`. Without
  this, one Atropa reads as an advanced factory and holds back the first real one.
- `Factory & Basic & Land` becomes `(Bot | Tank) & Factory & Basic`, because the Exiles
  orbital launcher is typed `Factory & Basic & Land` and the Exiles basic bot factory
  has no `Land`.
- `(Factory & Land) - Orbital` becomes
  `((Factory & Land) | (Bot & Factory)) - Orbital - AirDefense`, and a fabber ratio's
  `Factory & Advanced & Land` becomes `(Factory & Advanced & Land) - AirDefense`: the
  Exiles basic bot factory has no `Land`, and the Atropa is typed `Factory & Land`.
- `Factory` and `Factory - Orbital`, the counts of all of an army's factories, also
  exclude `AirDefense`, so that an Atropa does not count as a factory. Without this, one
  Atropa on a planet stops the arrival entries from building a factory there, and each
  Atropa raises that planet's limit on air factories. The Exiles silos and planet engine
  still count, as the MLA silos and the Halley do. By the maintainer's ruling, the
  counts and placement anchors of a structure to build beside or defend also exclude
  `AirDefense`: `Structure & (EnergyProduction | Factory)`, `Structure & Factory`, and
  the other such counts that take in a factory. Without this, an Atropa is the anchor that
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
Infiltrator scout, and the Angel. The test comes
right after `CanAffordBuildDemand`, as in the Umbrella's entries, so the affordability
test is reached as before. The test reads a permanent record of what the AI has seen in
plain sight on the planet, so the wait is for a sighting on the Atropa's own planet. The
army's own units do not count; the PA dev team expects an ally's units to count. An
aircraft first spotted on radar is never recorded, even once it is in plain sight, so
where the army's radar covers the ground a raid crosses, that raid does not end the
wait, and the Atropa may never be built. The maintainer keeps the test with this limit
(2026-12-06).

**Tested** in two sandbox games (public build 124731, Duelist, economy 10, Exiles Gold
against an Idle MLA army), with probe entries that held only the test. After two enemy
Peregrines (advanced fighters) were spawned beside the Exiles Commander, a probe for
`Advanced & Air & Fighter` passed within a second, and the probe for the Atropa's
expression kept failing (11 times in the second game, the last 24 seconds after the
spawn). At its first evaluation after three enemy Hornets were spawned there, it passed.
With an Exiles advanced fabber spawned, the Gold Atropa entry passed
`CanAffordBuildDemand` and failed on the new test before the Hornets; it was not
evaluated again after them, so it was not seen building an Atropa.

**Tested** in two more games of the same setup. With an Exiles radar spawned at the base,
three enemy Hornets were spawned 330 from the Commander, inside the radar's range of 450
and out of sight, and 50 seconds later two Exiles scouts and a fabber were spawned beside
them: the probe for the Atropa's expression stayed false (145 evaluations) until a fourth
Hornet was spawned in plain sight beside the Commander, 135 seconds after the first
three, and then passed. A probe for `Custom6`, which only Exiles units carry, stayed
false for the whole game (188 evaluations), and in the other game a probe for
`Advanced & Air & Gunship` stayed false after an Exiles gunship of the army's own was
spawned.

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
