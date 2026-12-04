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
| `bugs/`   | Bug Faction      | `com.pa.ferretmaster.bugs`       | `bugs.json`, `bugs_queller.json`                      |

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
`mla/` entries whose builders are the MLA orbital fabber or orbital factory, unchanged:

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

| MLA key                                         | MLA unit         | Exiles key                | Exiles unit | Evidence                           |
| ----------------------------------------------- | ---------------- | ------------------------- | ----------- | ---------------------------------- |
| `Commander`                                     | Commander        | `ExilesCommander`         | Commander   | N                                  |
| `AnyBasicFabber`                                | basic fabbers    | `AnyExilesBasicFabber`    |             | N                                  |
| `AnyAdvancedFabber`                             | advanced fabbers | `AnyExilesAdvancedFabber` |             | N                                  |
| `SeaScout`                                      | Piranha          | `ExilesGunboat`           | Skipper     | N (stock `Gunboat` is that spec)   |
| `Sub`                                           | Barracuda        | `ExilesMeleeSub`          | Scilla      | N                                  |
| `MissileSub`                                    | Kraken           | `ExilesTorpedoSub`        | Moray       | N                                  |
| `FlakTank`                                      | Storm            | `ExilesAdvancedAAVehicle` | Cougar      | N                                  |
| `HeavyBomber`                                   | Wyrm             | `ExilesHeavyBomber`       | Eagle-Owl   | C                                  |
| `LandScout`                                     | Skitter          | `ExilesLandScout`         | Lice        | N; a bot, built by the bot factory |
| `MissleShip`                                    | Stingray         | `ExilesCruiser`           | Brick       | P                                  |
| `TMLBot`                                        | Bluehawk         | `ExilesT3ArtilleryBot`    | Cyclops     | P                                  |
| `SeismicBot`                                    | Atlas            | `ExilesDemitTitan`        | Chimera     | P                                  |
| `FortressVehicle`                               | Ares             | `ExilesHoverTitan`        | Cyclone     | P                                  |
| `OrbitalFabber` and the other MLA orbital units |                  | the MLA key               |             | the mixed army                     |

No Exiles unit, so the entries are left out: Unit Cannon, Stryker, Mend, Colonel,
Catapult, Locusts, Icarus, Zeus, Kaiju, Barnacle, Stinger, Single Laser Defense Tower,
and Pelter.

- **Stinger:** the Exiles mod has no basic anti-air bot.
- **Single Laser Defense Tower:** the Exiles mod has one basic laser turret, which the
  `Laser Defense Tower` entries build. Two entries for one unit at one metal spot would
  build it twice. The Commander's snipe entry goes with it.
- **Pelter:** the Exiles basic artillery (Folga) fires only forward and must be turned
  by hand when placed, and the Exiles mod's own AI holds it at priority 0.

### Picks

For the maintainer to rule on, with the evidence for each:

- **Stingray to Brick.** The Exiles mod's Brick entry copies the conditions that the base
  game gives both the Leviathan and the Stingray; the Leviathan maps to the Fangtooth by
  name. The Brick is typed `Basic` and has no `Tactical` type, unlike the Stingray (see
  "Counts of an entry's own unit").
- **Bluehawk to Cyclops.** Its entry copies the conditions the base game gives both the
  Gil-E and the Bluehawk; the Gil-E maps to the Torch by name.
- **Atlas to Chimera, Ares to Cyclone.** Both entries copy the base game's titan entry.
  The Chimera is the advanced bot titan; the Cyclone is a basic hover titan that the
  advanced vehicle fabber can build.
- **Stinger, Single Laser Defense Tower, Pelter** left out, as above.
- **Shah** not added (see "Faction units with no MLA twin").
- **Lamya** held back (see "The Lamya is held back").
- **Hellnew/ball.** The Exiles basic armour tank's spec gives its display name as
  `Hellnew/ball`, and its entries use that name as it is. It looks like a slip for
  "Hellball"; renaming the entries changes the names GW-AI-Overhaul would match.

### Faction units with no MLA twin

A unit the Exiles mod's AI builds, and that no MLA key maps to, gets entries modelled on
the tier's `mla/` entries for the base-game entry the Exiles mod copied for it: the same
priority and conditions, the Exiles builder, and the faction's name. It is added only
where the tier's `mla/` has that entry.

| Exiles unit     | Key                              | Modelled on                                   | Builder               |
| --------------- | -------------------------------- | --------------------------------------------- | --------------------- |
| Puma            | `ExilesT3AssaultBot`             | Slammer                                       | advanced bot factory  |
| Tarantula       | `ExilesAdvancedAABot`            | Storm                                         | advanced bot factory  |
| Cape            | `ExilesRadarJammerBot`           | the radar jammer tank, where a tier builds it | advanced bot factory  |
| Meerkat         | `ExilesBasicPointDefenceVehicle` | Skitter                                       | basic vehicle factory |
| Anti Ballistics | `ExilesAntiBallistics`           | Advanced Laser Defense Tower                  | the advanced fabbers  |
| Aurora Turret   | `ExilesIntermediateAirDefense`   | Flak Cannon, beside the Atropa                | the advanced fabbers  |

Not added: the Shah (`ExilesAdvancedOrbitalDefenceVehicle`). The Exiles mod builds it
from a generic basic land entry, and no unit type tells it apart from the other advanced
tanks, so no condition could ask for it or limit it. Also not added: the units the Exiles
mod's own AI holds at priority 0 (Fabber Tower, Wall, Folga, the NI-1 missile).

The NI-2 and NI-3 missiles each get the MLA nuke missile entries at the same priority,
as the Exiles mod's AI does.

### What Queller does not build

Every key in `exiles.json` that no Q-Uber entry builds or names as a builder, and why.
A unit that is the twin of an MLA unit is built only in the tiers whose `mla/` folder
builds that MLA unit.

| Exiles unit                                  | Key                                                           | Why                                                                                                                   |
| -------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Lamya                                        | `ExilesLongRangeArtillery`                                    | Held back until it is shown to fire (see "The Lamya is held back").                                                   |
| Folga                                        | `ExilesBasicArtillery`                                        | It fires only forward and must be turned by hand when placed. The Exiles mod's AI holds it at priority 0.             |
| Shah                                         | `ExilesAdvancedOrbitalDefenceVehicle`                         | No unit type tells it apart from the other advanced tanks, so no condition could ask for it or limit it.              |
| Fabrication Complex                          | `ExilesFabberTower`                                           | The Exiles mod's AI holds it at priority 0.                                                                           |
| Wall                                         | `ExilesWall`                                                  | The Exiles mod's AI holds it at priority 0, and no MLA entry builds walls.                                            |
| NI-1 missile                                 | `ExilesNukeMissileN1`                                         | The Exiles mod's AI holds it at priority 0. The NI-2 and NI-3 are built.                                              |
| Tweaked and Improved Metal Extractor         | `ExilesTweakedMetalExtractor`, `ExilesImprovedMetalExtractor` | Typed `NoBuild`, and the Exiles mod's AI never builds them.                                                           |
| Shrike                                       | `ExilesAdvancedBomber`                                        | The Hornet's twin. Q-Uber's `mla/` folder builds no Hornet.                                                           |
| Cape                                         | `ExilesRadarJammerBot`                                        | Modelled on the radar jammer tank, which Q-Uber's `mla/` folder does not build.                                       |
| every basic or every advanced Exiles factory | `AnyExilesBasicFactory`, `AnyExilesAdvancedFactory`           | Not used as builders: they also take in the planet engine, the Atropa, the Lamya, the silos and the orbital launcher. |

### Counts of an entry's own unit

Exiles units carry fewer role types than MLA ones: the Torch has no `Artillery`, the
Tarantula no `AirDefense`, the Brick no `Tactical`. An entry that limits its own unit with
a count of that role would then never see a unit it built, and would never stop. These
Exiles entries count their own unit with another expression:

| Unit            | MLA count                                       | Exiles count                                                               |
| --------------- | ----------------------------------------------- | -------------------------------------------------------------------------- |
| Torch           | `Bot & Advanced & Artillery - Titan`            | `Bot & Advanced & CannonBuildable - Titan`                                 |
| Cyclops         | `Bot & Advanced & Tactical - Titan`             | `Bot & Advanced & Amphibious - Titan`                                      |
| Skipper         | `(Naval & WaterHover & Offense & Mobile) - ...` | `(Naval & Hover & Offense & Mobile) - ...`                                 |
| Brick           | `Naval & Mobile & Tactical`                     | `Naval & Mobile & Offense & Basic - Sub - Hover - WaterHover - AirDefense` |
| Tarantula       | `Tank & Mobile & AirDefense & Advanced`         | `Bot & Advanced & CannonBuildable - Titan`                                 |
| Meerkat         | `Land & Scout`, `Scout - Naval`                 | `Land & Mobile & Recon`, `Mobile & Recon - Naval`                          |
| Anti Ballistics | `Structure & SurfaceDefense - Shield`           | `Structure & Advanced & CombatFabAdvBuild`                                 |

No Exiles type tells some units apart, so some of these counts take in a second unit:
the Torch's takes in the Tarantula, the Cyclops's the Puma, and the Brick's the Fiend.
That makes each of them build fewer than an MLA army would, never more.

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
- `Factory & Basic & Land` and `(Factory & Land) - Orbital` become
  `(Bot | Tank) & Factory & Basic`, because the Exiles orbital launcher is typed
  `Factory & Basic & Land`.
- In a count of the army's own units, a clause that removes Legion units (`- Custom1`)
  does nothing for an Exiles army, and is left out.

**Inferred (behaviour).** Other counts still take in the Atropa, which is typed `Factory`
because it builds its own ammunition (as would the Lamya, section "The Lamya is held
back"):
for example the `Factory - Orbital` test of whether a planet has a factory yet. An MLA
army's count takes in its silos and the Unit Cannon the same way. Settled by an Exiles
game where an Atropa stands on a planet before its first factory does.

### The Lamya is held back

The Exiles long-range artillery (Lamya, `ExilesLongRangeArtillery`) has no entry yet: the
Holkins entries have no Exiles twin until it is known that an AI-owned Lamya fires.

- Its weapon fires only on an order (`manual_fire`, no `auto_attack`), from shells it
  builds itself and stores (`ammo_source` `factory`, `Continuous` build stance). The Unit
  Cannon's weapon is the same kind, on the same base spec, so the `UnitCannon` platoon
  task is the one known to give such an order. The stock `UnitCannon` template,
  `Structure & Artillery & Factory`, takes the Lamya, and so does Queller's: that is
  where the Exiles mod's own AI puts it. The Holkins and the Catapult, which the
  `Artillery` platoon takes, fire by themselves.
- Its build arm draws 3,000 energy a second, and a shell needs vision or radar of its
  target.
- **Tested** in sandbox games on the labs build, 2026-12-04, with an AI-owned Lamya
  beside an idle enemy's energy plants: none was destroyed before other units of the
  Lamya's army came within weapon range. With four Exiles advanced energy plants and a
  radar beside it, the Lamya's first shell was still being built after four minutes of
  game time (its build target did not change), so no game reached the question of
  which platoon fires it.

Settled by a game in which an AI army that can feed the build arm owns a Lamya, with
radar over enemy structures in its range. If it fires from the `UnitCannon` platoon, the
Lamya gets the Holkins entries and no platoon file changes. Moving it to the `Artillery`
platoon (`- Custom6` on the `UnitCannon` template and its build, and
`- (Factory - Custom6)` on the `Artillery` ones) is right only if the `Artillery` task is
shown to fire it.

### Ammunition

The Atropa builds its own ammunition: it is a factory whose `initial_build_spec` is its
missile, in the `Continuous` build stance, and its weapon fires at air units by itself
(`auto_attack`). No Queller entry builds the ammunition, and the Exiles mod's own AI has
none either. **Inferred (behaviour):** in a sandbox game, two enemy Hornets held near an
AI-owned Atropa were shot down before any Exiles anti-air unit came near. An Aurora
Turret stood near them for part of that time, so the test does not separate the two.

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
| `BasicBomber`, `AdvancedBomber`, `HeavyBomber`                                                                                 | Bumblebee, Hornet, Wyrm     | `Medusa`, `Stheno`, `Stheno`                                                                      |                                   | C        |
| `AdvancedGunship`                                                                                                              | Kestrel                     | `Basilisk`                                                                                        | Basilisk                          | C        |
| `DefenseSatellite`, `OrbitalExtractor`, `BasicRadarSattelite`, `AdvancedRadarSattelite`, `OrbitalFighter`, `OrbitalDeathLaser` |                             | `BugAnchor`, `BugJig`, `BugOrbitalRadar`, `BugAdvancedOrbitalRadar`, `Seeker`, `BugLaserPlatform` |                                   | C        |
| `OrbitalBattleShip`                                                                                                            | Omega                       | `Tyrant`                                                                                          | Behemoth                          | D        |
| `TeslaGunship`                                                                                                                 | Zeus                        | `BugAirTitan`                                                                                     | Zeus                              | N        |
| `AirScout`                                                                                                                     | Firefly                     | `BugAirScout`                                                                                     | Bug Air Scout                     | D        |
| the naval units                                                                                                                |                             | the MLA keys, built by the naval hives                                                            |                                   | N        |

`BugAirScout` is not in the Bug Faction map. It is in `unit_maps/bugs_queller.json`, the
one Queller file for the faction.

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
Colonel, Bluehawk, Locusts, Icarus, Hermes and Stinger. The Bugs fabricator twins of
the Basic and Advanced Bot Fabber entries are left out too: the Swarm Hive builds no
fabber, and the Basic and Advanced Hive lines build the same two units.

### Which hive builds what

- `fabber_builds/bugs/bot.json` is the Swarm Hive line, basic only: the Advanced Bot
  Factory entries have no twin. `vehicle.json` is the Basic and Advanced Hive line.
- The Swarm Hive builds no fabber, so its entries wait for a Basic Hive on the planet.
  In a test game without that, the Q-Uber army opened with Swarm Hives, built no Basic
  Hive until 13 minutes in and no land fabber at all, had the fewest units of the six
  from then on, and was destroyed at 18 minutes.
- A unit entry gets the hive that can build its unit. The Swarm Hive builds basic land
  units that are not `FactoryBuild`: the Ripper, Runner, Belcher and Boomer. The Basic
  Hive builds the basic `FactoryBuild` ones, including the Bug Fab and Bombardier. The
  Advanced Hive builds both kinds and the advanced ones.
- The naval hives build MLA ships, as in the Bug Faction AI, and the naval factory
  entries keep the MLA keys.
- The Bug Orbital Fab cannot build a metal extractor, so it is not a builder of the
  metal extractor entries, where the MLA orbital fabber is.

### Subpersonalities

- `tank` builds Basic Hives only, from the translated entries.
- `bot` builds Swarm Hives. Because the Swarm Hive builds no fabber, `bot.json` also
  holds two entries that build one Basic Hive on each planet for the `bot` tag: the MLA
  vehicle factory's Commander and fabber entries, with the tag test reversed and a cap of
  one per planet.
- `air` builds the air hives, and `orbital` builds the Bug Orbital Fab from either
  orbital factory.
- `1v1` opens with a Basic Hive, not a Swarm Hive (P): the opening factory has to make
  fabbers.

### Research

The Bug Faction locks some units behind research. A fabber builds a research structure,
which then builds its unlock token by itself; the unit is buildable once the token
exists. The lock is a message to the player's build bar only: the hive's
`buildable_types` already admit a locked unit, so the token test in the build entry is
all that keeps the AI to the rule.

`fabber_builds/bugs/research.json` holds one entry for each research the tier needs,
that is, for each locked unit the tier's entries build. Each entry carries the Bug
Faction AI's guards (no research structure of that kind, no token, and the matching
hive present) and Queller's affordability tests, at the Bug Faction AI's priorities.

- **Unlocks.** Every entry for the Crusher, Hydra, Chomper, Behemoth (`Tyrant`), Laser
  Platform and Advanced Orbital Radar requires its token.
- **Upgrades.** The Ripper, Grunt, Needler and Seeker entries each get a twin for the
  Stealth Ripper, Warrior Grunt, Fast Needler and Seeker with vision: the base entry
  requires the token count to be 0, the twin requires more than 0.
- **Token tests.** As in the Bug Faction AI, except that the five orbital ones also
  remove `Structure`. Each orbital research structure carries the types its token test
  names (for example `Orbital & Advanced & Fighter`), so without it the test passes as
  soon as the structure stands, before the token is built.
- **Two research structures of one kind.** **Open question.** The entries set
  `cross_planet_shared_count`, as the storage entries do, so that `instance_count` holds
  across the army. In a test game without it, one army built two research structures of
  the same kind. In a second game with it, one army of six still built two Advanced
  Orbital Radar research structures, both first seen in the same sample. The second
  structure costs metal and gives nothing. What lets two start together was not found.
- **Orbital research waits for its factory.** The Bug Faction AI's orbital research
  entries have no hive guard. Queller's wait for an advanced orbital factory (the Gas
  Hive) for the Chomper, Behemoth, Laser Platform and Advanced Orbital Radar, and for any
  orbital factory for the Seeker's vision. Without that guard, five of the six armies in a test game built orbital research structures in their first three minutes. With it, no army built one before its first Gas Hive; every army built a Gas Hive within three and a half minutes, so the research still came early.
- **Open question.** In one army of six in a test game, a Stealth Ripper research
  structure stood from 4 minutes in and had no build target 16 minutes in, so it was not
  building its token. Its guard then blocks another one for the rest of the game; the
  Bug Faction AI has the same guard. Whether that structure was ever finished was not
  seen.
- **Not carried:** the Cheap Forager and Boomer Mine research, which the Bug Faction AI
  holds at priority 0.
- Every count of the army's own factories in `bugs/` names `Factory & Construction`,
  because research structures are typed `Factory` without `Construction`.

### Faction units with no MLA twin

| Bugs unit    | Key                    | Modelled on                      | Builder              |
| ------------ | ---------------------- | -------------------------------- | -------------------- |
| Harpy        | `Harpy`                | Kestrel, at basic priority       | Basic Air Hive       |
| Acid Turret  | `AcidTurret`           | Laser Defense Tower              | the basic fabbers    |
| Lilu Nest    | `BugsAirDroneLauncher` | Pelter                           | the advanced fabbers |
| Matriarch    | `Matriarch`            | Ares                             | the advanced fabbers |
| Alpha Boomer | `AlphaBoomer`          | Boom, where a tier builds it     | Advanced Hive        |
| Cataclysm    | `Cataclysm`            | Ragnarok, where a tier builds it | the advanced fabbers |
| Orbital Mine | `BugOrbitalMine`       | Anchor                           | Bug Orbital Fab      |

The Orbital Mine is not a `Structure`, so its Beachhead entry counts its own kind with
`Defense - Mobile - Artillery - SurfaceDefense - AirDefense - Naval - NukeDefense`, where
the Anchor's counts `Structure & Defense - ...`.

### What Queller does not build

Every key in `bugs.json` that no Q-Uber entry builds or names as a builder, and why. A
unit that is the twin of an MLA unit is built only in the tiers whose `mla/` folder
builds that MLA unit.

| Bugs unit                                       | Key                                        | Why                                                                                                          |
| ----------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Forager, Cheap Forager                          | `Forager`, `CheapForager`                  | Typed `Fabber` with no `buildable_types`, so they cannot build; the Bug Faction AI holds both at priority 0. |
| Boomer Mine research, Cheap Combat Fab research | `BoomerMineUnlock`, `CheapCombatFabUnlock` | The Bug Faction AI holds both at priority 0, and Queller builds neither unlocked unit.                       |
| Boomer                                          | `Boomer`                                   | The Boom's twin. Q-Uber's `mla/` folder builds no Boom.                                                      |
| Alpha Boomer                                    | `AlphaBoomer`                              | Modelled on the Boom, so built only where a tier builds the Boom and has Boom templates.                     |
| Cataclysm                                       | `Cataclysm`                                | Modelled on the Ragnarok, which Q-Uber's `mla/` folder does not build.                                       |

### Counts of an entry's own unit

As with Exiles, these entries count their own unit with another expression:

| Unit                     | MLA count                                                                             | Bugs count                                       |
| ------------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Bug Sniper               | `Bot & Advanced & Artillery - Titan`                                                  | `Advanced & Artillery & TacticalDefense - Titan` |
| Bug Fab                  | `Fabber & Basic & Tank`                                                               | `Fabber & Basic & Land`                          |
| Advanced Fabrication Bot | `Fabber & Advanced & Tank`                                                            | `Fabber & Advanced & Land`                       |
| Pike                     | `Structure & Advanced & (SurfaceDefense \| Tactical) - (CombatFabAdvBuild & Custom1)` | `Structure & Tactical`                           |
| Lilu Nest                | `Basic & Structure & Artillery`                                                       | `Structure & Artillery & AirDefense`             |

### Picks

For the maintainer to rule on:

- The basic land picks in the table above, the Artemis to Chomper and the titans.
- The `1v1` opening with a Basic Hive, the `bot` personality's one Basic Hive on each
  planet, and every other army's Swarm Hives waiting for a Basic Hive.
- `- Structure` on the five orbital token tests, which the plan said to carry as they
  are: as written, each passes once its research structure stands.
- The research entries at the Bug Faction AI's priorities, with Queller's affordability
  tests in front of its guards, and the orbital ones waiting for their factory.
- The units left out beyond the plan's list: Stinger and Hermes (no Bugs twin), and the
  Bot Factory's fabber entries (the Hive line builds the same fabbers).
- The Orbital Mine, added as a unit with no MLA twin: the Bug Faction AI builds it from
  the Bug Orbital Fab with its Anchor entry's priority and conditions.
- Kept, though the plan did not list them: the Barnacle and Kaiju, MLA ships the naval
  hives can build, as the Bug Faction AI builds them.

### A Bug Faction effect on every AI

**Inferred (behaviour).** `HaveEcoForAdvanced` sums the build-arm metal drain of the
first unit in `/pa/units/unit_list.json` that matches `(Land | Air | Naval) & Advanced &
Factory` and the first that matches `... & Fabber` (dev team, 2026-12-03). In the Bug
Faction's `unit_list.json` those are the Control Node (45) and the landed Bug Orbital Fab
(20), against the base game's Advanced Air Factory (45) and Advanced Fabrication Aircraft
(54). If that list is the one a game reads, the threshold drops from 99 to 65 metal a
second for every AI in the game, whatever its faction, so every AI goes to advanced tech
sooner. Settled by an `--ai-debug` game with Bug Faction mounted and `debug` on a
`HaveEcoForAdvanced` condition, compared with one without it.
