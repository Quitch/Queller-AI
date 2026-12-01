# Engine vocabulary

Every whitelist `scripts/validate/ai-schema.js` enforces against `pa/ai_queller/**`, what each one governs, and what the values mean where that is documented.

**Generated - do not hand-edit.** Run `npm run refresh:vocabulary` to rebuild this and `scripts/lib/engine-vocabulary.json` together, and do it after a PA patch. Prose lives in `scripts/lib/vocabulary-reference.js`; edit it there.

## How to read these tables

- **Source** - where the value was recovered from. `binary` means it was read out of the engine's own enum string table. `base data` means the binary scan did not yield it, and it is known good because the shipped base game uses it. The usual reason is that the linker merged its storage with another string - an identically spelled member of another enum, or the tail of a longer string, as `Economy` is the tail of `CEconomy`. The comparison operators are the other case: they are too short for the scan to tell from noise. `documented` means neither source yields it and the generator trusts it for a stated reason.
- **Used here** - occurrences in `pa/ai_queller/**`. A `-` means this mod does not use the value; it is still legal.
- **Base AI** - occurrences in the base game's own `pa/ai` and `pa_ex1/ai`.
- **Notes** - only present where a cited source says something. A `-` means no documented meaning was found, not that the value does nothing. Nothing in this column is inferred from the value's name.

Extracted from `server.exe` of PA build 124743 (67,421 strings scanned).

## Build condition types

**Governs:** `build_list[].build_conditions[][].test_type`

The question a single build condition asks. Conditions within a group are AND'd and the groups are OR'd, so a build fires when any one group is fully satisfied.

Evaluation cadence, per the wiki: every 2 seconds for every base by default. Some conditions are real time (every tick), some planet wide (once per planet) and some system fixed (evaluated once at start). The PA dev team's reading of the engine source refines this: most condition results are reused for about two seconds, while platoon builds are checked every sim tick - see [how conditions are evaluated](ai-engine.md#how-conditions-are-evaluated).

### Personality

| Value               | Source | Used here | Base AI | Parameters used here | Notes                                                                                                                                                                         |
| ------------------- | ------ | --------- | ------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `HasPersonalityTag` | binary | 182       | 189     | `boolean`, `string0` | True when the personality declares the tag in `string0`. The wiki names the parameter `string8`, which is a typo - the engine, the base game and this repo all use `string0`. |

### Economy

| Value                            | Source | Used here | Base AI | Parameters used here | Notes |
| -------------------------------- | ------ | --------- | ------- | -------------------- | ----- |
| `PotentialEnergyEfficiency`      | binary | 56        | 4       | `compare0`, `value0` | -     |
| `PotentialMetalEfficiency`       | binary | 50        | 2       | `compare0`, `value0` | -     |
| `CurrentEnergyEfficiency`        | binary | 51        | 26      | `compare0`, `value0` | -     |
| `CurrentMetalEfficiency`         | binary | 44        | 26      | `compare0`, `value0` | -     |
| `DesireMetal`                    | binary | 48        | 14      | -                    | -     |
| `DesireEnergy`                   | binary | 53        | 14      | -                    | -     |
| `MetalStorageFrac`               | binary | 32        | 26      | `compare0`, `value0` | -     |
| `EnergyStorageFrac`              | binary | 4         | -       | `compare0`, `value0` | -     |
| `MetalStorageToProductionRatio`  | binary | 10        | 2       | `compare0`, `value0` | -     |
| `EnergyStorageToProductionRatio` | binary | 10        | 2       | `compare0`, `value0` | -     |
| `HaveEcoForAdvanced`             | binary | 161       | 56      | `boolean`            | -     |

### Unit ratios and counts

| Value                         | Source | Used here | Base AI | Parameters used here                                           | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------- | ------ | --------- | ------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `UnitRatio`                   | binary | -         | -       | -                                                              | Ratio of `unit_type_string0` to `unit_type_string1`. Includes partially built units.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `UnitRatioOnPlanet`           | binary | 402       | 72      | `compare0`, `unit_type_string0`, `unit_type_string1`, `value0` | Ratio of `unit_type_string0` to `unit_type_string1`. Includes partially built units.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `UnitPoolRatio`               | binary | -         | -       | -                                                              | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `UnitCount`                   | binary | 27        | 19      | `compare0`, `unit_type_string0`, `value0`                      | `boolean` restricts the count to fully built units.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `UnitCountOnPlanet`           | binary | 889       | 318     | `compare0`, `unit_type_string0`, `value0`                      | `boolean` restricts the count to fully built units.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `UnitPoolCount`               | binary | 404       | 114     | `compare0`, `unit_type_string0`, `value0`                      | `boolean` restricts the count to fully built units.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `UnitCountPerPlanetRadius`    | binary | 183       | 18      | `compare0`, `unit_type_string0`, `value0`                      | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `AlliedUnitCountOnPlanet`     | binary | 68        | 5       | `boolean`, `compare0`, `unit_type_string0`, `value0`           | `boolean` restricts the count to fully built units.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `UnitCountInCelestialTransit` | binary | 32        | 2       | `compare0`, `unit_type_string0`, `value0`                      | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `UnitCountInBase`             | binary | 705       | 190     | `compare0`, `unit_type_string0`, `value0`                      | Per the PA dev team: uses only the unit types, `compare0` and `value0`. The wiki documents `value1` as an optional alliance, but this condition never reads it, so setting it does nothing. Counts every unit matching `unit_type_string0` within the base's outer radius of the base's location, mobile units included, not only structures. It counts the AI's own and allied units and never enemy or neutral ones. It searches the surface layers only (land and water surface) unless a unit in the filter has an air move type, when it searches every layer; whether orbital units count as air there is unchecked. A unit counts if it is visible, a ghost or a radar blip, which is in practice always true of own and allied units. Counting stops once it passes `value0`, without changing the result. False outright if the platoon has no base to measure from. |
| `UnitCountAroundBase`         | binary | 41        | 15      | `compare0`, `string0`, `unit_type_string0`, `value0`, `value1` | `string0` is the alliance (defaults to allies), `value0` the radius (defaults to the outer base radius) and `value1` the count.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

### Presence

| Value                                 | Source | Used here | Base AI | Parameters used here | Notes                                                                                                                                               |
| ------------------------------------- | ------ | --------- | ------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AloneOnPlanet`                       | binary | 1066      | 154     | `boolean`            | Checks armies on the planet using land, naval and air only - subs, orbital, economy, nuke, anti-nuke and anti-planet units do not count towards it. |
| `EnemyPresenceOnPlanet`               | binary | 25        | 9       | `boolean`            | -                                                                                                                                                   |
| `EnemySurfacePresenceOnPlanet`        | binary | 569       | 70      | `boolean`            | -                                                                                                                                                   |
| `EnemyAirPresenceOnPlanet`            | binary | 211       | 23      | `boolean`            | -                                                                                                                                                   |
| `EnemyOrbitalPresenceOnPlanet`        | binary | 28        | 3       | `boolean`            | -                                                                                                                                                   |
| `HaveFullPlanetIntel`                 | binary | 60        | 15      | `boolean`            | -                                                                                                                                                   |
| `PlanetWithoutPresence`               | binary | 50        | 13      | `boolean`            | -                                                                                                                                                   |
| `SafePlanetWithoutPresence`           | binary | -         | -       | -                    | -                                                                                                                                                   |
| `PlanetOrGasGiantWithoutPresence`     | binary | 30        | 2       | `boolean`            | -                                                                                                                                                   |
| `SafePlanetOrGasGiantWithoutPresence` | binary | 24        | 4       | `boolean`            | -                                                                                                                                                   |
| `PlanetWithoutFabberWithTeleporter`   | binary | 12        | 4       | `boolean`            | -                                                                                                                                                   |
| `PresenceOnOtherPlanet`               | binary | 59        | 6       | `boolean`            | -                                                                                                                                                   |

### Commander

| Value                                | Source | Used here | Base AI | Parameters used here | Notes |
| ------------------------------------ | ------ | --------- | ------- | -------------------- | ----- |
| `WantCommanderOffPlanet`             | binary | 2         | 8       | `boolean`            | -     |
| `WantCommanderOffPlanetByTeleporter` | binary | 12        | 1       | `boolean`            | -     |
| `NoWhereToRun`                       | binary | -         | -       | -                    | -     |

### Planets

| Value                            | Source | Used here | Base AI | Parameters used here | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------- | ------ | --------- | ------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PlanetHasUseablePlanetWeapon`   | binary | 32        | 5       | `boolean`            | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `PlanetCanBeUsedAsKineticWeapon` | binary | 22        | 2       | `boolean`            | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `HaveThrustToMovePlanet`         | binary | 20        | 2       | `boolean`            | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `PlanetCount`                    | binary | 52        | 6       | `compare0`, `value0` | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `SpawnablePlanetCount`           | binary | -         | -       | -                    | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `PlanetIsGasGiant`               | binary | 159       | 24      | `boolean`            | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `PlanetIsMainEcoBase`            | binary | 118       | 3       | `boolean`            | Per the PA dev team: true on at most one planet per AI, the one where the sum of the AI's own `Economy` and `EconomyProduction` influence is highest. Re-evaluated on every AI update across the AI's planets that have terrain, so gas giants are skipped. Only a strictly higher sum takes it, so on an exact tie the planet earlier in the AI's planet list keeps it. False on every planet while no planet's sum is above zero - and because the Commander adds to neither type, that includes the home planet before the first other economy unit exists. Not tied to where the Commander or the factories are. |
| `PlanetIsRespawnable`            | binary | 451       | 4       | `boolean`            | -                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### Metal

| Value                              | Source | Used here | Base AI | Parameters used here | Notes                                                              |
| ---------------------------------- | ------ | --------- | ------- | -------------------- | ------------------------------------------------------------------ |
| `UnableToExpand`                   | binary | 28        | 19      | `boolean`            | -                                                                  |
| `BaseHasEmptyMetalSpotForBasic`    | binary | -         | -       | -                    | -                                                                  |
| `BaseHasEmptyMetalSpotForAdvanced` | binary | -         | -       | -                    | -                                                                  |
| `CanFindMetalSpotToBuildBasic`     | binary | 56        | 32      | `boolean`            | -                                                                  |
| `CanFindMetalSpotToBuildAdvanced`  | binary | 28        | 12      | `boolean`            | -                                                                  |
| `AllMetalSpotsFull`                | binary | 2         | -       | `boolean`            | A planet-wide check of the main base and any non-threatened bases. |

### Catalysts

| Value                        | Source | Used here | Base AI | Parameters used here | Notes |
| ---------------------------- | ------ | --------- | ------- | -------------------- | ----- |
| `CanFindControlPointToBuild` | binary | 12        | 2       | `boolean`            | -     |

### Bases

| Value                        | Source | Used here | Base AI | Parameters used here | Notes                                                                              |
| ---------------------------- | ------ | --------- | ------- | -------------------- | ---------------------------------------------------------------------------------- |
| `IsMainBase`                 | binary | -         | -       | -                    | -                                                                                  |
| `BaseThreatened`             | binary | 252       | 38      | `boolean`            | -                                                                                  |
| `DistFromMainBase`           | binary | 78        | 6       | `compare0`, `value0` | -                                                                                  |
| `DistFromNearestEnemyThreat` | binary | -         | 6       | -                    | Based on economy influence, so per the wiki it may not be a good threat indicator. |

### Building

| Value                     | Source | Used here | Base AI | Parameters used here | Notes                                                                    |
| ------------------------- | ------ | --------- | ------- | -------------------- | ------------------------------------------------------------------------ |
| `CanAffordPotentialDrain` | binary | 725       | 138     | `string0`            | `string0` names the unit whose drain is being tested, as a unit map key. |
| `CanAffordBuildDemand`    | binary | 538       | 340     | -                    | Based on the build arm with tool type `TOOL_BuildArm`.                   |
| `CanFindPlaceToBuild`     | binary | 1186      | 239     | `string0`            | -                                                                        |
| `CanDeployLandFromBase`   | binary | 411       | 65      | `boolean`            | -                                                                        |
| `CanDeployNavalFromBase`  | binary | 290       | 33      | `boolean`            | -                                                                        |

### Factories

| Value                        | Source | Used here | Base AI | Parameters used here | Notes |
| ---------------------------- | ------ | --------- | ------- | -------------------- | ----- |
| `FactoryHasOpenSlot`         | binary | 28        | 3       | -                    | -     |
| `FactorySlotsEmpty`          | binary | 8         | 1       | `boolean`            | -     |
| `NeedBasicLandFactory`       | binary | -         | -       | -                    | -     |
| `NeedAdvancedLandFactory`    | binary | -         | -       | -                    | -     |
| `NeedBasicVehicleFactory`    | binary | -         | 10      | -                    | -     |
| `NeedAdvancedVehicleFactory` | binary | -         | 8       | -                    | -     |
| `NeedBasicBotFactory`        | binary | -         | 10      | -                    | -     |
| `NeedAdvancedBotFactory`     | binary | -         | 8       | -                    | -     |
| `NeedBasicAirFactory`        | binary | -         | 10      | -                    | -     |
| `NeedAdvancedAirFactory`     | binary | -         | 8       | -                    | -     |
| `NeedBasicNavalFactory`      | binary | -         | 10      | -                    | -     |
| `NeedAdvancedNavalFactory`   | binary | -         | 8       | -                    | -     |
| `NeedOrbitalLauncher`        | binary | -         | 15      | -                    | -     |
| `NeedOrbitalFactory`         | binary | -         | 2       | -                    | -     |

### Fabbers

| Value                       | Source | Used here | Base AI | Parameters used here | Notes                                                                                                              |
| --------------------------- | ------ | --------- | ------- | -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `NeedBasicVehicleFabber`    | binary | -         | 2       | -                    | -                                                                                                                  |
| `NeedAdvancedVehicleFabber` | binary | -         | 2       | -                    | -                                                                                                                  |
| `NeedBasicBotFabber`        | binary | -         | 2       | -                    | -                                                                                                                  |
| `NeedAdvancedBotFabber`     | binary | -         | 2       | -                    | -                                                                                                                  |
| `NeedBasicAirFabber`        | binary | -         | 1       | -                    | -                                                                                                                  |
| `NeedAdvancedAirFabber`     | binary | -         | 1       | -                    | -                                                                                                                  |
| `MetMinBasicFabberCount`    | binary | 36        | 5       | `boolean`            | Applies only to tank, bot and air, using `min_basic_fabbers * fabber_alone_on_planet_mod` from the personality.    |
| `MetMinAdvancedFabberCount` | binary | 57        | -       | `boolean`            | Applies only to tank, bot and air, using `min_advanced_fabbers * fabber_alone_on_planet_mod` from the personality. |

### Strategic assistance

| Value                                     | Source | Used here | Base AI | Parameters used here | Notes |
| ----------------------------------------- | ------ | --------- | ------- | -------------------- | ----- |
| `OtherPlanetNeedsReconAssistance`         | binary | 50        | 7       | `boolean`            | -     |
| `OtherPlanetNeedsLandUnitAssistance`      | binary | 292       | 6       | `boolean`            | -     |
| `OtherPlanetNeedsOrbitalUnitAssistance`   | binary | 42        | 2       | `boolean`            | -     |
| `OtherPlanetCanReceiveLandUnitAssistance` | binary | 268       | 38      | `boolean`            | -     |
| `OtherPlanetCanProvideLandUnitAssistance` | binary | -         | 2       | -                    | -     |
| `CanProvideLandUnitAssistance`            | binary | 18        | 4       | `boolean`            | -     |
| `ThisPlanetNeedsLandUnitAssistance`       | binary | 21        | 2       | `boolean`            | -     |
| `ThisPlanetNeedsReconAssistance`          | binary | 45        | 2       | `boolean`            | -     |
| `ThisPlanetNeedsOrbitalUnitAssistance`    | binary | 30        | 2       | `boolean`            | -     |

### Threats

| Value                          | Source | Used here | Base AI | Parameters used here            | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------ | ------ | --------- | ------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GravWellThreat`               | binary | -         | -       | -                               | `string0` is an influence type, `compare0` a comparison and `value0` a number.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `SystemThreat`                 | binary | 107       | 29      | `compare0`, `string0`, `value0` | `string0` is an influence type, `compare0` a comparison and `value0` a number.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `PlanetThreat`                 | binary | 38        | 22      | `compare0`, `string0`, `value0` | `string0` is an influence type, `compare0` a comparison and `value0` a number.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `BaseThreat`                   | binary | 99        | 15      | `compare0`, `string0`, `value0` | `string0` is an influence type, `compare0` a comparison and `value0` a number. Per the PA dev team: sums the AI's remembered hostile threat of that type around one base - for a platoon build, the planet's main base. The area is a circle on the base centre at the base's outer radius, a little larger than the base, and an enemy counts when its longest weapon range overlaps that circle, so a unit standing outside the base whose weapons reach it counts. It reads what the AI has seen, not only what is there now - see [threat memory](ai-engine.md#threat-memory). |
| `FocusTargetThreat`            | binary | 8         | -       | `compare0`, `string0`, `value0` | `string0` is an influence type, `compare0` a comparison and `value0` a number.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `PlanetHighestEnemyArmyThreat` | binary | 291       | -       | `compare0`, `string0`, `value0` | `string0` is an influence type, `compare0` a comparison and `value0` a number.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### Threat ratios

| Value                               | Source | Used here | Base AI | Parameters used here                       | Notes |
| ----------------------------------- | ------ | --------- | ------- | ------------------------------------------ | ----- |
| `GravWellToPlanetThreatRatio`       | binary | -         | -       | -                                          | -     |
| `SystemToPlanetThreatRatio`         | binary | 19        | 11      | `compare0`, `string0`, `string1`, `value0` | -     |
| `PlanetThreatRatio`                 | binary | -         | -       | -                                          | -     |
| `BaseThreatRatio`                   | binary | 13        | 6       | `compare0`, `string0`, `string1`, `value0` | -     |
| `FocusTargetThreatRatio`            | binary | 12        | -       | `compare0`, `string0`, `string1`, `value0` | -     |
| `PlanetHighestEnemyArmyThreatRatio` | binary | 234       | 23      | `compare0`, `string0`, `string1`, `value0` | -     |

### Threat vision

| Value                | Source | Used here | Base AI | Parameters used here           | Notes                      |
| -------------------- | ------ | --------- | ------- | ------------------------------ | -------------------------- |
| `HaveSeenEnemyUnits` | binary | 91        | 22      | `boolean`, `unit_type_string0` | Takes `unit_type_string0`. |
| `HaveHadANukeEvent`  | binary | 20        | 5       | `boolean`                      | -                          |

### Attacks (neural network)

| Value                           | Source | Used here | Base AI | Parameters used here                      | Notes                                                                                                                                                                                                                                                                                                 |
| ------------------------------- | ------ | --------- | ------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CanAttackWithPoolUnitsLand`    | binary | 117       | 47      | `string0`, `string1`, `unit_type_string0` | Neural-network backed. `string0` friendly world layer, `string1` enemy world layer, `string2` optional target layer (defaults to the friendly layer), `boolean` use naval rally point. Max weapon range comes from the target layer; search range is 50% of the platoon radius plus max weapon range. |
| `CanAttackWithPoolUnitsBomber`  | binary | 40        | 17      | `string0`, `string1`, `unit_type_string0` | Neural-network backed. `string0` friendly world layer, `string1` enemy world layer, `string2` optional target layer (defaults to the friendly layer), `boolean` use naval rally point. Max weapon range comes from the target layer; search range is 50% of the platoon radius plus max weapon range. |
| `CanAttackWithPoolUnitsFighter` | binary | 34        | 10      | `string0`, `string1`, `unit_type_string0` | Neural-network backed. `string0` friendly world layer, `string1` enemy world layer, `string2` optional target layer (defaults to the friendly layer), `boolean` use naval rally point. Max weapon range comes from the target layer; search range is 50% of the platoon radius plus max weapon range. |

### Attacks (direct)

| Value                    | Source | Used here | Base AI | Parameters used here | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------ | ------ | --------- | ------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CanAttackWithPoolUnits` | binary | 32        | 8       | `boolean`, `string0` | `string0` filters targets, not the pool units: a spot counts only where a known enemy unit on that layer is present and not reported clear, so `WL_Orbital` waits for a known enemy orbital unit of any kind. The pool units come from the platoon template. `boolean` use naval rally point. Bypasses the neural network the `...Land`/`...Bomber`/`...Fighter` variants go through, and only those variants also use the layer for the pool units' weapons. |

### Assistance

| Value                               | Source | Used here | Base AI | Parameters used here                                 | Notes |
| ----------------------------------- | ------ | --------- | ------- | ---------------------------------------------------- | ----- |
| `CanProvideAirSupportWithPoolUnits` | binary | 34        | 10      | `string0`, `string1`, `string2`, `unit_type_string0` | -     |
| `OnTaskType`                        | binary | -         | -       | -                                                    | -     |

### Ungrouped

Present in the engine but not filed under any heading on the wiki.

| Value                      | Source | Used here | Base AI | Parameters used here | Notes |
| -------------------------- | ------ | --------- | ------- | -------------------- | ----- |
| `AllEnergySpotsFull`       | binary | -         | -       | -                    | -     |
| `BaseHasEmptyEnergySpot`   | binary | -         | -       | -                    | -     |
| `CanFindEnergySpotToBuild` | binary | -         | -       | -                    | -     |

<sub>Meanings: palobby wiki, AI Build Conditions (oldid 3483); the `CanAttackWithPoolUnits` layer per the PA dev team after testing: "The layer is only a target filter" and "WL_Orbital waits for a known enemy orbital unit of any kind" ([first statement](https://discord.com/channels/467998465004273674/1493674807902994463/1575582393476059207); [follow-up](https://discord.com/channels/467998465004273674/1493674807902994463/1575620930254676122)); `BaseThreat`, `UnitCountInBase` and `PlanetIsMainEcoBase` per the PA dev team, reading the engine source (2026-12-01).</sub>

## Build condition keys

**Governs:** `build_list[].build_conditions[][].*`

Every key the engine reads from a condition object. Which of them a given condition uses depends on its `test_type` - see the parameter columns above.

| Value               | Source | Used here | Base AI | Notes |
| ------------------- | ------ | --------- | ------- | ----- |
| `boolean`           | binary | 5424      | 977     | -     |
| `compare0`          | binary | 3959      | 965     | -     |
| `compare1`          | binary | -         | -       | -     |
| `string0`           | binary | 3212      | 779     | -     |
| `string1`           | binary | 503       | 124     | -     |
| `string2`           | binary | 34        | 10      | -     |
| `test_type`         | binary | 12144     | 2800    | -     |
| `unit_type_string0` | binary | 3067      | 859     | -     |
| `unit_type_string1` | binary | 402       | 72      | -     |
| `value0`            | binary | 3959      | 965     | -     |
| `value1`            | binary | 41        | 15      | -     |

<sub>Meanings: engine string table.</sub>

## Build spec keys

**Governs:** `build_list[].*`

Every key the engine reads from a build list entry.

| Value                       | Source    | Used here | Base AI | Notes |
| --------------------------- | --------- | --------- | ------- | ----- |
| `base_sort`                 | binary    | 408       | 65      | -     |
| `build_conditions`          | binary    | 1930      | 405     | -     |
| `builders`                  | binary    | 1681      | 303     | -     |
| `cross_planet_shared_count` | binary    | 45        | 11      | -     |
| `enabled`                   | binary    | -         | -       | -     |
| `instance_count`            | binary    | 1930      | 405     | -     |
| `max_num_assisters`         | binary    | 1426      | 164     | -     |
| `min_num_assisters`         | binary    | 323       | 77      | -     |
| `name`                      | base data | 1930      | 405     | -     |
| `placement_rules`           | binary    | 790       | 177     | -     |
| `priority`                  | base data | 1930      | 405     | -     |
| `shared_instance_count`     | binary    | 714       | 160     | -     |
| `task_type`                 | binary    | 365       | 131     | -     |
| `to_build`                  | binary    | 1854      | 394     | -     |

<sub>Meanings: engine string table, plus the base game's own AI data.</sub>

## Task types

**Governs:** `build_list[].task_type`

What the thing being built is then told to do. On a platoon build, `to_build` names a platoon template; on `AreaBuild` it names a unit map key instead.

| Value                           | Source    | Used here | Base AI | Notes |
| ------------------------------- | --------- | --------- | ------- | ----- |
| `AreaBuild`                     | binary    | 40        | 18      | -     |
| `Artillery`                     | base data | 6         | 1       | -     |
| `BomberAttack`                  | binary    | 26        | 16      | -     |
| `Build`                         | binary    | -         | -       | -     |
| `BuilderAssist`                 | binary    | 14        | 2       | -     |
| `FighterAttack`                 | binary    | 20        | 10      | -     |
| `GiveUp`                        | binary    | -         | -       | -     |
| `LandAttack`                    | binary    | 106       | 47      | -     |
| `NavalAttack`                   | binary    | 6         | 2       | -     |
| `None`                          | binary    | -         | -       | -     |
| `Nuke`                          | base data | 6         | 1       | -     |
| `OrbitalFabberMoveToPlanet`     | binary    | 12        | 2       | -     |
| `OrbitalFabberMoveToSafePlanet` | binary    | 12        | 2       | -     |
| `OrbitalFighterAttack`          | binary    | 6         | 2       | -     |
| `OrbitalLaserAttack`            | binary    | 18        | 3       | -     |
| `OrbitalRecon`                  | binary    | 6         | 2       | -     |
| `Patrol`                        | binary    | -         | -       | -     |
| `Scout`                         | binary    | 25        | 9       | -     |
| `TeleportFabberToPlanet`        | binary    | 24        | 3       | -     |
| `TeleportLandToPlanet`          | binary    | 6         | 4       | -     |
| `ThreatResponse`                | binary    | -         | -       | -     |
| `TransferOrbitalToPlanet`       | binary    | 6         | 2       | -     |
| `TransferReconToPlanet`         | binary    | 6         | 2       | -     |
| `TransportToPlanet`             | binary    | 14        | 2       | -     |
| `TransportToSafePlanet`         | binary    | -         | -       | -     |
| `UnitCannon`                    | binary    | 6         | 1       | -     |

<sub>Meanings: engine string table (the wiki's AI Build Specs page was unreachable).</sub>

## Base sort modes

**Governs:** `build_list[].base_sort`

Which point build locations are ordered from. `FromMainBase` is the default.

**Note:** The engine keeps base sort modes and placement types in a single run of adjacent strings, so the extraction cannot tell which values belong to which field and both whitelists get all seven. The Used columns show which are actually used where.

| Value                   | Source | Used here | Base AI | Notes |
| ----------------------- | ------ | --------- | ------- | ----- |
| `FromBaseCenter`        | binary | -         | -       | -     |
| `FromBasePerimeter`     | binary | -         | -       | -     |
| `FromBuilder`           | binary | 297       | 34      | -     |
| `FromMainBase`          | binary | -         | -       | -     |
| `FromMainBaseCenter`    | binary | -         | -       | -     |
| `FromMainBasePerimeter` | binary | -         | -       | -     |
| `FromPerimeter`         | binary | 111       | 31      | -     |

<sub>Meanings: engine string table; default per this repo's CLAUDE.md.</sub>

## Placement types

**Governs:** `build_list[].placement_rules.placement_type`

What the `buffer` distance in a placement rule is measured from.

**Note:** Shares its string run with base sort modes - see the note there.

| Value                   | Source | Used here | Base AI | Notes |
| ----------------------- | ------ | --------- | ------- | ----- |
| `FromBaseCenter`        | binary | 609       | 20      | -     |
| `FromBasePerimeter`     | binary | 53        | -       | -     |
| `FromBuilder`           | binary | -         | -       | -     |
| `FromMainBase`          | binary | -         | -       | -     |
| `FromMainBaseCenter`    | binary | -         | 64      | -     |
| `FromMainBasePerimeter` | binary | -         | 23      | -     |
| `FromPerimeter`         | binary | -         | -       | -     |

<sub>Meanings: engine string table.</sub>

## Placement rule keys

**Governs:** `build_list[].placement_rules.*`, `...placement_rules.threat.*`, `...placement_rules.unit_count_rules[].*`

Every key the engine reads anywhere under `placement_rules`. The engine keeps the outer keys and both nested blocks' keys in one run, so they are whitelisted as a single set rather than split by nesting level.

| Value              | Source    | Used here | Base AI | Notes |
| ------------------ | --------- | --------- | ------- | ----- |
| `alliance`         | binary    | 443       | 79      | -     |
| `buffer`           | binary    | 588       | 139     | -     |
| `compare_type`     | binary    | 909       | 197     | -     |
| `count`            | base data | 443       | 79      | -     |
| `influence_type`   | binary    | 466       | 118     | -     |
| `placement_type`   | binary    | 662       | 107     | -     |
| `radius`           | base data | 466       | 118     | -     |
| `range`            | binary    | 443       | 79      | -     |
| `threat`           | binary    | 466       | 118     | -     |
| `unit_count_rules` | binary    | 250       | 44      | -     |
| `unit_type_string` | binary    | 443       | 79      | -     |
| `value`            | binary    | 466       | 118     | -     |

<sub>Meanings: engine string table, plus the base game's own AI data.</sub>

## Influence types

**Governs:** `build_list[].placement_rules.threat.influence_type`, `...build_conditions[][].string0` on the threat conditions, `...build_conditions[][].string1` on the threat ratio conditions

Which threat map a threat test or placement rule reads. The engine diagnoses an unknown one - `BuildCondition: Unknown influence type %s` is in the binary.

| Value               | Source    | Used here | Base AI | Notes                                                                                                                                                                                                                                                                                                                           |
| ------------------- | --------- | --------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Air`               | binary    | 238       | 19      | -                                                                                                                                                                                                                                                                                                                               |
| `AntiAir`           | binary    | 104       | 14      | -                                                                                                                                                                                                                                                                                                                               |
| `AntiNuke`          | binary    | 24        | 14      | -                                                                                                                                                                                                                                                                                                                               |
| `AntiOrbital`       | binary    | 54        | 4       | -                                                                                                                                                                                                                                                                                                                               |
| `AntiPlanet`        | binary    | -         | -       | -                                                                                                                                                                                                                                                                                                                               |
| `AntiSub`           | binary    | 41        | 2       | -                                                                                                                                                                                                                                                                                                                               |
| `AntiSurface`       | binary    | 576       | 125     | -                                                                                                                                                                                                                                                                                                                               |
| `Artillery`         | binary    | 14        | -       | -                                                                                                                                                                                                                                                                                                                               |
| `Commander`         | binary    | -         | -       | -                                                                                                                                                                                                                                                                                                                               |
| `Economy`           | base data | 35        | 15      | Scores every non-commander unit that produces resources or has a build arm - fabbers and factories, with unit cannons counted double - scaled by build cost and production. A teleporter is a flat 100. The Commander's build arm and resource production are skipped, so this can be zero on a planet the Commander stands on. |
| `EconomyProduction` | binary    | -         | -       | Scores only non-mobile resource producers - extractors, generators and other producing structures. The Commander is skipped. A planet with only mobile producers can have `Economy` above zero while this stays at zero.                                                                                                        |
| `Land`              | binary    | 54        | 10      | -                                                                                                                                                                                                                                                                                                                               |
| `Naval`             | binary    | 94        | 12      | -                                                                                                                                                                                                                                                                                                                               |
| `Nuke`              | binary    | 36        | 13      | -                                                                                                                                                                                                                                                                                                                               |
| `Orbital`           | binary    | 223       | 34      | -                                                                                                                                                                                                                                                                                                                               |
| `Sub`               | binary    | 72        | 2       | -                                                                                                                                                                                                                                                                                                                               |

<sub>Meanings: engine string table, plus the base game's own AI data; what `Economy` and `EconomyProduction` score per the PA dev team, reading the engine source (2026-12-01).</sub>

## World layers

**Governs:** `build_list[].build_conditions[][].string0`/`string1`/`string2`

Which layer of the world an attack condition looks at. The engine stores these without the prefix and prepends `WL_`, which is why the extraction adds it back.

| Value                                  | Source    | Used here | Base AI | Notes |
| -------------------------------------- | --------- | --------- | ------- | ----- |
| `WL_Air`                               | base data | 176       | 57      | -     |
| `WL_AirOrOrbital`                      | binary    | -         | -       | -     |
| `WL_AnyGround`                         | binary    | -         | -       | -     |
| `WL_AnyGroundOrWater`                  | binary    | -         | -       | -     |
| `WL_AnyHorizontalGround`               | binary    | -         | -       | -     |
| `WL_AnyHorizontalGroundOrWaterSurface` | binary    | -         | -       | -     |
| `WL_AnyLayer`                          | binary    | -         | -       | -     |
| `WL_AnySurface`                        | binary    | 298       | 115     | -     |
| `WL_AnyUnderWater`                     | binary    | -         | -       | -     |
| `WL_AnyWater`                          | binary    | -         | -       | -     |
| `WL_AnyWaterOrSeaFloor`                | binary    | -         | -       | -     |
| `WL_LandHorizontal`                    | binary    | -         | -       | -     |
| `WL_LandVertical`                      | binary    | -         | -       | -     |
| `WL_Lava`                              | binary    | -         | -       | -     |
| `WL_Orbital`                           | base data | 8         | 4       | -     |
| `WL_Seafloor`                          | binary    | -         | -       | -     |
| `WL_Unpathable`                        | binary    | -         | -       | -     |
| `WL_WaterSurface`                      | binary    | -         | -       | -     |

<sub>Meanings: engine string table.</sub>

## Alliance filters

**Governs:** `build_list[].placement_rules.unit_count_rules[].alliance`, `...build_conditions[][].string0` on `UnitCountAroundBase`

Whose units a count includes.

The wiki additionally documents `Self`. It is absent from the engine's alliance string run and unused by the base game, so it is not whitelisted.

| Value   | Source | Used here | Base AI | Notes                       |
| ------- | ------ | --------- | ------- | --------------------------- |
| `Ally`  | binary | 443       | 79      | Also accepted as `Allied`.  |
| `Enemy` | binary | -         | -       | Also accepted as `Hostile`. |

<sub>Meanings: engine string table; spellings per the wiki.</sub>

## Comparison operators

**Governs:** `build_list[].build_conditions[][].compare0`/`compare1`, `...placement_rules.threat.compare_type`, `...placement_rules.unit_count_rules[].compare_type`

How a condition's measured value is compared against its threshold. The engine diagnoses an unknown one - `BuildCondition: Unknown comparison type: %s`.

These are one or two characters, below the minimum length the binary string scanner can tell from noise, so unlike every other whitelist here they cannot be recovered from the executable. The set comes from the base game's own usage.

| Value | Source     | Used here | Base AI | Notes                     |
| ----- | ---------- | --------- | ------- | ------------------------- |
| `!=`  | documented | -         | -       | Not equal to.             |
| `<`   | base data  | 2404      | 506     | Less than.                |
| `<=`  | base data  | 272       | 34      | Less than or equal to.    |
| `==`  | documented | 35        | -       | Equal to.                 |
| `>`   | base data  | 733       | 316     | Greater than.             |
| `>=`  | base data  | 1424      | 306     | Greater than or equal to. |

<sub>Meanings: base game AI data; `==`/`!=` documented in the generator.</sub>

## Squad types

**Governs:** `platoon_templates.<name>.units[].squad`

The role a squad plays inside a platoon.

| Value       | Source    | Used here | Base AI | Notes |
| ----------- | --------- | --------- | ------- | ----- |
| `Artillery` | base data | 47        | 23      | -     |
| `Close`     | binary    | 37        | 23      | -     |
| `Defense`   | binary    | 80        | 130     | -     |
| `Escort`    | binary    | 12        | 23      | -     |
| `Fast`      | binary    | 56        | 28      | -     |
| `General`   | binary    | 92        | 25      | -     |
| `Suicide`   | binary    | 17        | 10      | -     |
| `Transport` | binary    | -         | -       | -     |

<sub>Meanings: engine string table (the wiki's AI Build Specs page was unreachable).</sub>

## Platoon template squad keys

**Governs:** `platoon_templates.<name>.units[].*`

Every key the engine reads from a squad entry in a platoon template.

| Value        | Source | Used here | Base AI | Notes |
| ------------ | ------ | --------- | ------- | ----- |
| `max_count`  | binary | 376       | 155     | -     |
| `min_count`  | binary | 397       | 316     | -     |
| `percent`    | binary | 62        | 178     | -     |
| `squad`      | binary | 341       | 262     | -     |
| `unit_types` | binary | 438       | 333     | -     |

<sub>Meanings: engine string table.</sub>
