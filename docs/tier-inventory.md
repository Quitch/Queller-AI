# Tier inventory

What each Queller difficulty tier contains, how the tiers differ, and how heavily each one uses the engine's vocabulary.

**Generated - do not hand-edit.** Run `npm run refresh:inventory` to rebuild it. Prose lives in `scripts/lib/tier-inventory-reference.js`; edit it there.

This file is the only place in the repo that states a count of files, build entries, templates or tag uses. Prose elsewhere - `CLAUDE.md`, `docs/architecture.md`, `docs/ai-engine.md` - links here instead of repeating a number, because a number in hand-written text goes stale on the next data edit and nothing catches it.

For what the values in these tables _mean_, see [engine vocabulary](engine-vocabulary.md). For why the data is shaped this way, see [architecture](architecture.md).

## Tier summary

One row per tier. `Build entries` counts every item across `fabber_builds/`, `factory_builds/` and `platoon_builds/`; `Templates` counts platoon templates defined, not templates used.

| Tier         | Files | Build entries | Templates | Unit map keys | Config            |
| ------------ | ----- | ------------- | --------- | ------------- | ----------------- |
| `q_casual`   | 64    | 270           | 19        | 427           | {"unit_cap":3000} |
| `q_bronze`   | 64    | 284           | 21        | 427           | {"unit_cap":3000} |
| `q_silver`   | 64    | 271           | 30        | 427           | {"unit_cap":3000} |
| `q_gold`     | 74    | 335           | 40        | 427           | {"unit_cap":3000} |
| `q_platinum` | 74    | 347           | 40        | 427           | {"unit_cap":3000} |
| `q_uber`     | 128   | 750           | 42        | 427           | {"unit_cap":3000} |

## Files by directory

The engine scans an `ai_path` recursively and merges every `.json` it finds, so the subdirectory names below are a Queller organisational convention that the loader flattens away - `mla/`, `legion/` and `subpersonalities/` mean nothing to the engine. They matter to a human deciding where an edit goes.

| Directory                         | q_casual | q_bronze | q_silver | q_gold | q_platinum | q_uber |
| --------------------------------- | -------- | -------- | -------- | ------ | ---------- | ------ |
| `fabber_builds/legion`            | 12       | 12       | 12       | 17     | 17         | 17     |
| `fabber_builds/mla`               | 12       | 12       | 12       | 17     | 17         | 17     |
| `platoon_builds`                  | 9        | 9        | 9        | 9      | 9          | 9      |
| `platoon_templates`               | 9        | 9        | 9        | 9      | 9          | 9      |
| `factory_builds/mla`              | 7        | 7        | 7        | 7      | 7          | 7      |
| `unit_maps`                       | 7        | 7        | 7        | 7      | 7          | 7      |
| `factory_builds/legion`           | 7        | 7        | 7        | 7      | 7          | 6      |
| `fabber_builds/bugs`              | -        | -        | -        | -      | -          | 18     |
| `fabber_builds/exiles`            | -        | -        | -        | -      | -          | 17     |
| `(tier root)`                     | 1        | 1        | 1        | 1      | 1          | 1      |
| `factory_builds/bugs`             | -        | -        | -        | -      | -          | 6      |
| `factory_builds/exiles`           | -        | -        | -        | -      | -          | 6      |
| `fabber_builds/subpersonalities`  | -        | -        | -        | -      | -          | 5      |
| `platoon_builds/subpersonalities` | -        | -        | -        | -      | -          | 2      |
| `factory_builds/subpersonalities` | -        | -        | -        | -      | -          | 1      |

## Build entries by consumer

Which of the three build-list consumers each tier's entries belong to. All three share one parser and one item schema; what differs is who executes the item.

| Consumer         | q_casual | q_bronze | q_silver | q_gold | q_platinum | q_uber |
| ---------------- | -------- | -------- | -------- | ------ | ---------- | ------ |
| `fabber_builds`  | 114      | 124      | 121      | 151    | 161        | 397    |
| `factory_builds` | 135      | 133      | 118      | 135    | 135        | 282    |
| `platoon_builds` | 21       | 27       | 32       | 49     | 51         | 71     |

## Where the tiers diverge

Tiers are independent copies with no inheritance, and they have genuinely drifted apart. Only files that are _not_ present in every tier are listed - a file shipped by all of them says nothing about divergence.

A behaviour change usually has to be applied to each tier separately. This table is where to check whether the file you are about to edit even exists in the other five.

| File                                                 | q_casual | q_bronze | q_silver | q_gold | q_platinum | q_uber |
| ---------------------------------------------------- | -------- | -------- | -------- | ------ | ---------- | ------ |
| `fabber_builds/bugs/air.json`                        | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/bot.json`                        | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/defense_air.json`                | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/defense_land.json`               | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/defense_naval.json`              | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/defense_orbital.json`            | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/defense_super.json`              | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/economy.json`                    | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/economy_commander.json`          | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/intel.json`                      | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/misc.json`                       | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/misc_commander.json`             | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/naval.json`                      | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/offense.json`                    | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/orbital.json`                    | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/research.json`                   | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/titans.json`                     | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/bugs/vehicle.json`                    | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/air.json`                      | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/bot.json`                      | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/defense_air.json`              | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/defense_land.json`             | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/defense_naval.json`            | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/defense_orbital.json`          | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/defense_super.json`            | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/economy.json`                  | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/economy_commander.json`        | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/intel.json`                    | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/misc.json`                     | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/misc_commander.json`           | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/naval.json`                    | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/offense.json`                  | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/orbital.json`                  | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/titans.json`                   | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/exiles/vehicle.json`                  | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/legion/bot.json`                      | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/legion/defense.json`                  | yes      | yes      | yes      | -      | -          | -      |
| `fabber_builds/legion/defense_air.json`              | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/legion/defense_land.json`             | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/legion/defense_naval.json`            | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/legion/defense_orbital.json`          | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/legion/defense_super.json`            | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/legion/land.json`                     | yes      | yes      | yes      | -      | -          | -      |
| `fabber_builds/legion/vehicle.json`                  | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/mla/bot.json`                         | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/mla/defense.json`                     | yes      | yes      | yes      | -      | -          | -      |
| `fabber_builds/mla/defense_air.json`                 | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/mla/defense_land.json`                | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/mla/defense_naval.json`               | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/mla/defense_orbital.json`             | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/mla/defense_super.json`               | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/mla/land.json`                        | yes      | yes      | yes      | -      | -          | -      |
| `fabber_builds/mla/vehicle.json`                     | -        | -        | -        | yes    | yes        | yes    |
| `fabber_builds/subpersonalities/1v1.json`            | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/subpersonalities/air.json`            | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/subpersonalities/bot.json`            | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/subpersonalities/ffa.json`            | -        | -        | -        | -      | -          | yes    |
| `fabber_builds/subpersonalities/tank.json`           | -        | -        | -        | -      | -          | yes    |
| `factory_builds/bugs/air.json`                       | -        | -        | -        | -      | -          | yes    |
| `factory_builds/bugs/bot.json`                       | -        | -        | -        | -      | -          | yes    |
| `factory_builds/bugs/launcher.json`                  | -        | -        | -        | -      | -          | yes    |
| `factory_builds/bugs/naval.json`                     | -        | -        | -        | -      | -          | yes    |
| `factory_builds/bugs/orbital.json`                   | -        | -        | -        | -      | -          | yes    |
| `factory_builds/bugs/vehicle.json`                   | -        | -        | -        | -      | -          | yes    |
| `factory_builds/exiles/air.json`                     | -        | -        | -        | -      | -          | yes    |
| `factory_builds/exiles/bot.json`                     | -        | -        | -        | -      | -          | yes    |
| `factory_builds/exiles/launcher.json`                | -        | -        | -        | -      | -          | yes    |
| `factory_builds/exiles/naval.json`                   | -        | -        | -        | -      | -          | yes    |
| `factory_builds/exiles/orbital.json`                 | -        | -        | -        | -      | -          | yes    |
| `factory_builds/exiles/vehicle.json`                 | -        | -        | -        | -      | -          | yes    |
| `factory_builds/legion/starcannon.json`              | yes      | yes      | yes      | yes    | yes        | -      |
| `factory_builds/subpersonalities/orbital.json`       | -        | -        | -        | -      | -          | yes    |
| `platoon_builds/subpersonalities/platoon_hover.json` | -        | -        | -        | -      | -          | yes    |
| `platoon_builds/subpersonalities/platoon_land.json`  | -        | -        | -        | -      | -          | yes    |

## Files identical across every tier

Same relative path, byte-identical JSON, in all tiers. Nothing keeps these in step - `validate:refs` asserts it for `unit_maps/`, and the rest is convention - so a file dropping off this list is either a deliberate divergence or a mistake.

- `ai_config.json`
- `platoon_builds/structure.json`
- `platoon_builds/titans.json`
- `platoon_templates/air.json`
- `platoon_templates/structure.json`
- `platoon_templates/titans.json`
- `platoon_templates/transfer.json`
- `unit_maps/ai_unit_map.json`
- `unit_maps/ai_unit_map_x1.json`
- `unit_maps/bugs.json`
- `unit_maps/bugs_queller.json`
- `unit_maps/exiles.json`
- `unit_maps/legion.json`
- `unit_maps/mla.json`

## Task types in use

Set on a build item to say what the resulting platoon does, or - on a fabber item - what kind of construction task it is. See [engine vocabulary](engine-vocabulary.md#task-types) for the full legal set, including the ones nothing here uses.

| Task type                       | q_casual | q_bronze | q_silver | q_gold | q_platinum | q_uber |
| ------------------------------- | -------- | -------- | -------- | ------ | ---------- | ------ |
| `LandAttack`                    | 5        | 9        | 14       | 21     | 20         | 39     |
| `AreaBuild`                     | -        | -        | 4        | 8      | 14         | 28     |
| `BomberAttack`                  | 2        | 2        | 2        | 6      | 7          | 7      |
| `TeleportFabberToPlanet`        | 2        | 4        | 4        | 4      | 4          | 8      |
| `Scout`                         | 1        | 3        | 3        | 5      | 6          | 7      |
| `FighterAttack`                 | 1        | 1        | 1        | 5      | 6          | 6      |
| `BuilderAssist`                 | 2        | 2        | 2        | 2      | 2          | 8      |
| `OrbitalLaserAttack`            | 3        | 3        | 3        | 3      | 3          | 3      |
| `TransportToPlanet`             | 2        | 2        | 2        | 2      | 2          | 4      |
| `OrbitalFabberMoveToPlanet`     | 2        | 2        | 2        | 2      | 2          | 3      |
| `OrbitalFabberMoveToSafePlanet` | 2        | 2        | 2        | 2      | 2          | 3      |
| `Artillery`                     | 1        | 1        | 1        | 1      | 1          | 1      |
| `NavalAttack`                   | 1        | 1        | 1        | 1      | 1          | 1      |
| `Nuke`                          | 1        | 1        | 1        | 1      | 1          | 1      |
| `OrbitalFighterAttack`          | 1        | 1        | 1        | 1      | 1          | 1      |
| `OrbitalRecon`                  | 1        | 1        | 1        | 1      | 1          | 1      |
| `TeleportLandToPlanet`          | 1        | 1        | 1        | 1      | 1          | 1      |
| `TransferOrbitalToPlanet`       | 1        | 1        | 1        | 1      | 1          | 1      |
| `TransferReconToPlanet`         | 1        | 1        | 1        | 1      | 1          | 1      |
| `UnitCannon`                    | 1        | 1        | 1        | 1      | 1          | 1      |

## Squad roles in use

The role a slot's units take inside a platoon. See [engine vocabulary](engine-vocabulary.md#squad-types) for the legal set.

| Squad       | q_casual | q_bronze | q_silver | q_gold | q_platinum | q_uber |
| ----------- | -------- | -------- | -------- | ------ | ---------- | ------ |
| `General`   | 6        | 7        | 13       | 18     | 22         | 26     |
| `Defense`   | 7        | 9        | 15       | 15     | 17         | 17     |
| `Fast`      | 2        | 3        | 9        | 12     | 15         | 15     |
| `Artillery` | 3        | 4        | 7        | 9      | 11         | 13     |
| `Close`     | 2        | 3        | 6        | 6      | 7          | 13     |
| `Suicide`   | 2        | 2        | 5        | 6      | 1          | 1      |
| `Escort`    | 2        | 2        | 2        | 2      | 2          | 2      |

## Personality tags

The subpersonality mechanism: one `ai_path` serves many personalities, and `HasPersonalityTag` conditions select between them.

**Polarity is the thing to read here.** A tag tested with `boolean: false` _excludes_ a subpersonality from a build; tested with `boolean: true` it enables one. Because most tests are negative, a tag that no personality declares does not disable anything - it makes every negative test of it unconditionally true. `Declared by` is read from `ui/mods/com.pa.quitch.qquellerai/new_game.js`; a tag with no declaring personality is one `validate:refs` will fail on.

| Tag           | Declared by                | Positive | Negative | q_casual | q_bronze | q_silver | q_gold | q_platinum | q_uber |
| ------------- | -------------------------- | -------- | -------- | -------- | -------- | -------- | ------ | ---------- | ------ |
| `queller`     | 16 personalities           | 61       | -        | 23       | 20       | 5        | 5      | 5          | 3      |
| `platoon`     | `qUberFFA`, `qUberPlatoon` | 22       | 22       | -        | -        | -        | -      | -          | 44     |
| `air`         | `qUberAir`                 | 8        | 28       | -        | -        | -        | -      | -          | 36     |
| `bot`         | `qUberBot`                 | 8        | 26       | -        | -        | -        | -      | -          | 34     |
| `tank`        | `qUberTank`                | 6        | 28       | -        | -        | -        | -      | -          | 34     |
| `land`        | `qUberLand`                | -        | 28       | -        | -        | -        | -      | -          | 28     |
| `ffa`         | `qUberFFA`                 | 3        | 9        | -        | -        | -        | -      | -          | 12     |
| `orbital`     | `qUberOrbital`             | 8        | 4        | -        | -        | -        | -      | -          | 12     |
| `lateorbital` | `qUber1v1`, `qUberRush`    | -        | 8        | -        | -        | -        | -      | -          | 8      |
| `1v1`         | `qUber1v1`                 | 3        | -        | -        | -        | -        | -      | -          | 3      |

## Templates defined but never built

A platoon template that no `platoon_builds` entry names. Every tier should read zero: the templates files used to be a superset each tier drew from, and the unreferenced remainder was removed. A name appearing here now is a template that stopped being referenced - either the build entry that formed it was deleted or a rename landed on one side only.

| Tier         | Defined | Never built |
| ------------ | ------- | ----------- |
| `q_casual`   | 19      | 0           |
| `q_bronze`   | 21      | 0           |
| `q_silver`   | 30      | 0           |
| `q_gold`     | 40      | 0           |
| `q_platinum` | 40      | 0           |
| `q_uber`     | 42      | 0           |

- `q_casual` - none
- `q_bronze` - none
- `q_silver` - none
- `q_gold` - none
- `q_platinum` - none
- `q_uber` - none
