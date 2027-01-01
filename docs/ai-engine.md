# The Planetary Annihilation AI engine

How PA: TITANS runs an AI army, from the moment a personality is picked in the lobby to
the moment a platoon chooses a target.

This document is about the **engine**, not about Queller. It applies equally to the
stock difficulties, to Queller, to Legion Expansion and to any other mod that ships AI
data. Queller appears only as a worked example, and is marked as such when it does. For
Queller's own data, see [architecture](architecture.md).

Claims here are sourced. Anything not directly readable from a cited artefact carries a
confidence marker - see [how to read these documents](README.md#confidence-markers).

---

## 1. Where the AI lives

**The AI is entirely C++.** There is no AI logic in `server-script/`, and none in the
UI. Build planning, base placement, platoon formation, threat evaluation and neural
inference all happen inside `bin_x64/server.exe`.

The entire JavaScript-to-AI surface is a flag and one object. In a new game,
`initArmyState` in `media/server-script/states/playing_shared.js` puts both in the army
descriptor, and the engine makes the brain when that descriptor is added to the sim:

```js
var armyDesc = {
  // ...
  ai: aiArmy,
  personality: army.personality,
  // ...
};
sim.armies.push(armyDesc);
```

A game loaded from a replay or a save has its armies already, so `states/playing.js`
makes the brains itself, with `army.sim.createAIBrain(desc.personality)`. That call never
runs in a new game: both `createAIBrain` calls in that file are in the branch for a loaded
game.

That is it. A personality object goes in, and one thing comes back: the start location
that the AI picks from the zones that the landing script offers it (`Read (source)`).
Everything the AI subsequently does is decided by C++ reading JSON. An empty object is a
valid personality: every field then has [its default](#field-schema), and the AI reads
`/pa/ai`. A loaded sandbox game gives one to every army after the first.

**Tested:** on Steam's `labs` build 124757, on 2026-12-24, in a new game of two AIs on a
headless server, the server log had each AI's first `Loading unit map` line one second
after `Changing state from ... to landing`, and four seconds before
`Changing state from landing to playing`. So an AI is running before the armies land.

**The scriptable surface is therefore exactly:**

| What                   | Where                               |
| ---------------------- | ----------------------------------- |
| Five data directories  | under a personality's `ai_path`     |
| `ai_config.json`       | at the root of that `ai_path`       |
| `neural_networks/`     | see [section 9](#9-neural-networks) |
| The personality object | built in UI JavaScript              |

Nothing else. There is no AI scripting API, no hook, no callback. A mod changes AI
behaviour by changing data, or by changing the personality object that selects which
data is read.

This is the single most important thing to understand before trying to modify PA's AI,
and it is why every other section of this document is about a JSON format.

### Engine components

These class names appear in `server.exe`'s symbol strings, so the components exist and are
named as below. The binary says nothing about which owns which. The hierarchy here follows
the one published source that does: the palobby wiki's "AI Implementation" outline, which
nests the components exactly as drawn below. The source of builds 124756 and 124762 agrees
with it, apart from two points that the table and the text below correct: the networks and
`ReconDatabase` (`Read (source)`).

```text
Game Server --makes--> AIBrain (one per AI army) <.. signals .. Army
                               |-- EconomyManager
                               |-- interplanetary request manager
                               `-- PlanetManager (one per planet)
                                   |-- FabberManager
                                   |-- StrategicManager
                                   |   |-- InfluenceMap
                                   |   `-- IntelManager
                                   |-- PlatoonManager
                                   |   `-- Platoon (one per platoon)
                                   `-- BaseManager (one per base)
                                       `-- FactoryManager
```

The solid edges are ownership. The dashed edge is not: the brain is created by the server
(section 2) and then observes its army, and the outline draws that as signals flowing from
the army into the brain rather than as the brain owning the army.

| Component                          | Scope                                                                       | Consumes                                                               |
| ---------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `AIBrain`                          | One per army                                                                | `ai_path`, everything below                                            |
| `AIPersonality::adjustPersonality` | One per army                                                                | the personality object                                                 |
| `EconomyManager`                   | Per army                                                                    | backs the economy conditions                                           |
| interplanetary request manager     | Per army                                                                    | cross-planet unit and recon requests - see below                       |
| `PlanetManager`                    | Per planet                                                                  | recon and land-unit need, base creation, main-base moves, rally points |
| `FabberManager`                    | Per planet                                                                  | `fabber_builds/`                                                       |
| `StrategicManager`                 | Per planet                                                                  | attack targets, threat, expansion sites, planet weapons                |
| `InfluenceMap`                     | Per planet, under `StrategicManager`                                        | backs every threat condition                                           |
| `IntelManager`                     | Per planet, under `StrategicManager`                                        | backs the intel conditions                                             |
| `PlatoonManager` / `Platoon`       | Per planet / per platoon                                                    | `platoon_builds/`, `platoon_templates/`                                |
| `BaseManager`                      | Per base                                                                    | `placement_rules`, build locations, metal spots                        |
| `FactoryManager`                   | Per base                                                                    | `factory_builds/`                                                      |
| `NeuralNetwork::feedForward`       | Per server, or per army with [its own files](#where-the-networks-load-from) | `neural_networks/*.json`                                               |

The names can mislead. `StrategicManager::chooseFocusTarget` and
`StrategicManager::evaluatePlanetAsKineticWeapon` read as system-wide decisions, but the
manager works for one planet. Likewise `FabberManager` sits beside the base managers, not
inside one: a planet's fabbers are one pool, and `FabberManager::findUnitToAssist` picks
across the planet's bases.

Two boxes in the outline have no class string of their own in the binary. The
**interplanetary request manager** is visible there only through what it carries:
`AVInterplanetaryRequest`, `AVLandUnitRequest`, `AVOrbitalUnitRequest`,
`AVOrbitalReconRequest` and `AVAirSupportRequest` are all present, as are the
recon-assistance signals `ThisPlanetNeedsReconAssistance` and
`OtherPlanetNeedsReconAssistance`. The **recon manager** is `IntelManager`: the AI's list
of [places on one planet](#intel-points), with what it knows of each (`Read (source)`).
`ReconDatabase` is another thing. It is the game's own record of what each army sees, for
people too, and is not part of the AI. The AI's threat picture is [made from
it](#threat-memory).

The JSON parsers are separate and named too: `AIBuildSpecList`, `AIPlacementSpec`,
`UnitMapSpec`, `PlatoonTemplateSpecList`, and `BuildCondition::checkCondition`. Their
error strings are the most useful thing in the list, because they are what you will see
in a server log - see [section 12](#12-diagnostics).

### Supporting server-script files

These handle AI _plumbing_, not AI decisions:

| Path                                     | Role                                                              |
| ---------------------------------------- | ----------------------------------------------------------------- |
| `server-script/states/playing_shared.js` | puts `ai` and `personality` in the sim's army - the entry point   |
| `server-script/states/playing.js`        | `createAIBrain(personality)`, for a game loaded from a file only  |
| `server-script/states/lobby.js`          | owns `player.personality`, `setAIPersonality`, `landing_policy`   |
| `server-script/states/landing.js`        | `selectAISpawnsAndStartGame()`, honours `landing_policy`          |
| `server-script/ai_names_table.js`        | flavour names for AI players                                      |
| `server-script/states/neural_net.js`     | the headless training state - see [section 9](#9-neural-networks) |
| `server-script/states/gw_lobby.js`       | Galactic War AI slot validation and naming                        |

---

## 2. How a personality reaches the sim

A personality is a plain JavaScript object. It is never validated, never filtered, and
never converted on its way to the engine.

1. `ui/main/game/new_game/js/ai.js` - `ai_types()` returns the personality map.
2. `ui/main/game/new_game/new_game.js` - `self.aiPersonalities = ko.observable(ai_types())`.
3. `addAI` sends `add_ai` with `options: {ai: true, personality: <the whole object>}`;
   changing the dropdown sends `set_ai_personality {id, ai_personality: <the whole object>}`.
4. `server-script/states/lobby.js` - `playerMsg_setAIPersonality` stores it verbatim as
   `self.personality`.
5. `lobby.js` `finalize()` puts `personality` into the army descriptor.
6. `server-script/states/playing_shared.js` `initArmyState` copies it into
   `armyDesc.personality`.
7. The same function passes that descriptor to `sim.armies.push`, and the engine makes the
   brain. A game loaded from a replay or a save uses `createAIBrain` instead
   ([section 1](#1-where-the-ai-lives)).
8. C++ `AIPersonality::adjustPersonality` reads the fields it knows.

**Nothing in that chain inspects the object.** Keys the engine does not recognise are
ignored; any field it does recognise is honoured, whoever set it.

That single fact is the whole AI-personality extension mechanism. A mod adds a new AI
difficulty by registering a scene script for `new_game` that mutates the personality map
and points `ai_path` at data it ships. No server-side code is required to _define_ a
personality - though shipping the data under `pa/` is a server mod concern.

---

## 3. The load pipeline

When `AIBrain` starts, it reads seven locations, rooted at `personality.ai_path`. A
personality with no `ai_path` uses `/pa/ai`, which is how every stock difficulty works.

The order is fixed:

1. `<ai_path>/ai_config.json`
2. neural networks `land_attack`, `bomber_attack`, `fighter_attack`
3. `<ai_path>/unit_maps`
4. `<ai_path>/platoon_templates`
5. `<ai_path>/fabber_builds`
6. `<ai_path>/factory_builds`
7. `<ai_path>/platoon_builds`

Before build 124761, a pass follows that settles which unit-map keys stand for the basic
and the advanced metal extractor. They are `BasicMetalExtractor` and
`AdvancedMetalExtractor`, unless the army's Commander spec names others, and then the server
log has a `Found faction replacement` line for each: see
[a base's metal and energy spots](#a-bases-metal-and-energy-spots).

The evidence is a contiguous run of strings in `server.exe`, in exactly that order:
`/ai_config.json`, `Failed to load AI Config file!`, `land_attack`, `bomber_attack`,
`fighter_attack`, `/unit_maps`, `Loading unit map %s`, `/platoon_templates`,
`/fabber_builds`, `/factory_builds`, `/platoon_builds`. `npm run refresh:vocabulary`
asserts the run, so a PA patch that reorders it fails the refresh rather than silently
invalidating this section. In the builds before 124761 that were read, the two
`Found faction replacement '...MetalExtractor' => '` messages came straight after it.

### Three consequences worth internalising

**The five data directories are recursive scans, and every `.json` found is merged.**
There is no index file, no manifest and no load order within a directory. In `unit_maps`
the AI reads every file, whatever its ending, so a backup copy with another ending counts
there too (`Read (source)`). This is why mods add AI data by dropping files in rather than
by editing a registry - and it is unlike `pa/units/unit_list.json`, which _is_ an index a
mod must reproduce wholesale.

**Every subdirectory name is a human convention the loader flattens away.** Queller's
`mla/`, `legion/` and `subpersonalities/` directories mean nothing to the engine; nor
do the base game's `_additional` and `_x1` filename suffixes. A tier is one flat
namespace of unit-map keys, template names and build entries, regardless of which file
or folder each came from.

**Of two definitions with one name, the first one read wins, and it wins whole.** That
holds for a unit-map key and for a platoon template: two of the same name are never
merged. The read order is not alphabetical and not fixed. It depends on the paths, on what
else is mounted, and on the operating system. So a mod with no such name in it can still
change which of two wins. Give each key and each template a name that no other file in the
tree uses. Build entries have no such rule: all of them load. `Read (source).`

**Adding and shadowing are different operations.** Because PA's VFS resolves a path to one
winning file but merges directory _listings_:

- A file at the same relative path as a base-game file **replaces** it.
- A file with a **new name** in the same directory is **added**, and its `build_list`
  concatenates with the others.

`fabber_defense_builds.json` and `fabber_defense_builds_additional.json` both load.
`pa/ai/fabber_builds/fabber_land_builds.json` and its `pa_ex1/` counterpart do not -
the overlay wins. That is the entire reason the `_additional` / `_x1` convention exists.

### What does not inherit

`ai_config.json` is read per `ai_path`, **with no fallback**. A tree that omits it runs
with no unit cap rather than picking up `/pa/ai/ai_config.json`. A fallback appears to
have been intended and was never implemented; the missing file shows up in the server
log under `--ai-log`, which is how it was found.

Generalise from that: **assume nothing at the root of an AI tree inherits until proven
otherwise.** The one known exception is neural networks, which do fall back - see
[section 9](#where-the-networks-load-from).

---

## 4. `ai_config.json`

The whole file, with the engine's default:

```json
{ "unit_cap": 0 }
```

`unit_cap` is the only key the engine reads. Once this AI army has more than that many
mobile units, its factories stop building more. With a `unit_cap` of 0, or without the
key, there is no cap (`Read (source)`). The stock file is `media/pa/ai/ai_config.json`.
TITANS does not override it - there is no `pa_ex1/ai/ai_config.json`.

### What counts, and what stops

- **Mobile units count, structures do not.** Seen in games of Harrow, builds 124757 and
  124758: with a cap of 4,000 the mobile units stop at about 4,000, with 134 to 453
  structures on top.
- **It is not sharp.** In a game of 2026-12-28 on build 124758 with a cap of 300, the
  mobile units moved between 290 and 404. The AI counts its mobile units once in each
  update, unfinished ones and the Commander included, and refuses new orders only while
  the count is above the cap. When it falls back to the cap, every factory that waits gets
  an order in the same update, and a unit that was already ordered is still finished
  (`Read (source)`). So the army can go over by about one unit for each factory. How many
  factories that game had is not known.
- **What stops: a factory whose own `unit_types` have `UNITTYPE_Construction` or
  `UNITTYPE_Artillery`** (`Read (source)`). In the base game that is every factory that
  builds units, the Orbital Launcher and the Unit Cannon among them. A mod's factory with
  neither type goes on at the cap: Replicate's is one. In the test below, 16 more units
  still came out, the last about 5 minutes after the cap was reached, and none in the 14
  minutes after that. Scouts and orbital fabbers stop too, so AIs on separate planets may
  never find each other (PA bug 1499).
- **What goes on: fabbers, so a Titan that a fabber builds is not stopped, and nuke and
  anti-nuke launchers.** A stored missile does not count toward the cap, which counts the
  army's units: a missile is a projectile. A count in a build condition does not see it
  either. The dev team first said that it counts (PA bug 1774). It agreed with the source
  and the second test below on 2027-01-01, and closed the bug. **Tested (build 124758,
  2026-12-28):** a copy of Harrow with a cap of 150 had 165 to 167 mobile units for 15
  minutes, and only two were lost. Two launchers were loaded about 340 seconds after their
  orders, against about 300 with a cap of 4,000. **Tested (build 124763, 2026-12-31):** with
  a cap of 12, a Commander, and 9 Ants, a factory built 3 more Ants in all three games, with
  and without 12 loaded launchers. With 12 more Ants in their place it built none.

**So limit the entries that build army units without end.** The cap is for the whole army, on
all planets and over all entries, so the limits together must stay below it. `UnitCount` on a
type that takes in the whole army tests that directly. `UnitCountOnPlanet` sees one planet, so
with it the limits of all planets and entries add up. That keeps places free for scouts,
fabbers, and transports. What it gains in won games was not measured.

---

## 5. Build lists

`fabber_builds/`, `factory_builds/` and `platoon_builds/` all use **one** format and
**one** parser. What differs is who executes the resulting item. The top level is always:

```json
{ "build_list": [ { ...item... }, { ...item... } ] }
```

### Item fields

| Field                       | Type     | If missing                    | Meaning                                                                                                                                                                                      |
| --------------------------- | -------- | ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                      | string   | empty                         | Label, and what `--ai-log` prints. Not an identifier, and duplicates are legal. One name matters: see the traps below.                                                                       |
| `to_build`                  | string   | empty                         | A unit-map key, or a platoon template name. Optional - an item without one is a pure task.                                                                                                   |
| `instance_count`            | int      | 0: never picked               | How many may be in progress at once on one planet: builders working on this item now, or platoons now on its task. Finished buildings and units do not count. A negative number is no limit. |
| `shared_instance_count`     | string   | none                          | A **named counter**, not a number. Every item declaring the same string competes for one budget.                                                                                             |
| `cross_planet_shared_count` | bool     | false                         | Count the shared counter across all planets rather than per planet.                                                                                                                          |
| `priority`                  | int      | 0: never picked               | Higher wins. Each list is picked from on its own, except that [assisting](#assisters) compares factory items with fabber items.                                                              |
| `builders`                  | string[] | none: never picked            | Unit-map keys naming which units may execute this item. Fabber and factory lists only.                                                                                                       |
| `min_num_assisters`         | int      | 0                             | Below this many assisters, helpers prefer this build, and other fabbers start nothing of the same or a lower priority: see [assisters](#assisters).                                          |
| `max_num_assisters`         | int      | 0                             | The most fabbers that may assist, raised to a higher minimum. `0` or less: none. See [assisters](#assisters).                                                                                |
| `base_sort`                 | enum     | `FromMainBase`                | The order in which a fabber build takes the planet's bases. Fabber lists only.                                                                                                               |
| `task_type`                 | enum     | see the traps                 | What the resulting platoon does, or what kind of construction task this is.                                                                                                                  |
| `placement_rules`           | object   | see [section 7](#7-placement) | Where the thing may go. Fabber lists only.                                                                                                                                                   |
| `build_conditions`          | array    | always passes                 | When the item may fire. See below.                                                                                                                                                           |
| `enabled`                   | bool     | true                          | Parsed by the engine and used by no stock data - a free on/off switch.                                                                                                                       |
| `debug`                     | bool     | false                         | With `--ai-log`, prints why the item failed: see [the probe recipe](testing.md).                                                                                                             |
| `target_layers`             | string[] | every layer                   | World layers a platoon's weapons may target. Platoon lists only: see [`target_layers`](#target_layers).                                                                                      |

**`Read (source).`** These sixteen are every field that the engine reads from an item, and
it ignores any other without a log line.

For the legal values of `base_sort` and `task_type`, see
[engine vocabulary](engine-vocabulary.md).

Traps in that table:

- **`shared_instance_count` is a group name.** Writing a number there does not cap
  anything; it creates a counter group named `"3"`.
- **`priority: 0` means the item is never selected.** It is not "lowest priority". A
  shipped entry at 0 is dead data, except that a fabber item at 0 still keeps the units
  that its `builders` name out of [the unit pool](#the-unit-pool).
- **A factory item takes no `task_type`, `placement_rules` or `base_sort`.** No factory
  item in the base game's data has one.
- **An omitted `max_num_assisters` is `0`, not unlimited:** unless `min_num_assisters` is
  above `0`, no fabber assists the item. See [assisters](#assisters).

**`Read (source).`** More of them:

- **A misspelt `task_type` in a fabber item is an ordinary build,** and so is a missing one,
  with no log line (PA bug 2154). In a platoon item either one forms nothing, and `--ai-log`
  prints `PlatoonManager: Unknown task type`.
- **An empty condition group never passes.** No `build_conditions` at all always passes.
- **`"enabled": false` also frees the units that `builders` names,** which `priority` `0`
  does not.
- **Write `true` and `false` without quotes.** Any text that is not empty counts as true,
  `"false"` included.
- **Each item compares its group's total with its own `instance_count`,** so two items
  that share a counter can have different limits. A counter covers all three lists on one
  planet. An item with a negative `instance_count` is never stopped by its counter, but
  adds to it. `cross_planet_shared_count` adds up the planets only for the items that set
  it.
- **The name `Basic Bot Factory` is looked up,** in any letter case. The `buffer` of the
  fabber item with that name, or 5 if there is none, is the clearance that the AI uses to
  [check a base for factory room](#which-base-an-item-is-measured-against).

### Assisters

**Reported (dev team).** The PA dev team's reading of the AI code on `main`,
2026-12-11. It was not run in a game, and not compared with the public release. Both
keys are `0` when omitted. The sandbox games after the list would test which items are
assisted and by how many fabbers, but not the priority bonus.

- **A `max_num_assisters` of `0` or less, or none, means the item is never assisted,
  unless `min_num_assisters` is above `0`** (see the last point). The assist search
  skips any item whose maximum is `0` or less. So `0` means no assisters, not no
  limit, and `-1` is not unlimited as it is in `instance_count`.
- **A `min_num_assisters` of `0`, or none, gives no priority bonus.** Only a minimum above
  `0` adds the "needs fabbers" bonus: `1000` is added to the item's priority while it has
  fewer assisters than the minimum. The bonus counts only when a fabber chooses whom to
  assist. It does not make the item itself be built sooner.
- **A maximum below the minimum is raised to the minimum.** So an item that sets only
  `min_num_assisters` is assisted up to that number.

**`Read (source).`** What sends a fabber to assist, and what the minimum does to the
others:

- **A `BuilderAssist` item sends it:** one in the fabber list that names the fabber and
  whose conditions pass. No item needs a minimum above `0` for that. The fabber then takes
  the build with the highest priority among those that have a `max_num_assisters` above
  `0`, have fewer helpers than that, and that it can reach. Ties are random. This is why
  fabbers assist an item that sets only a `max_num_assisters`, which Queller's maintainer
  has seen in play.
- **A minimum holds other fabbers back.** While a build has fewer helpers than its
  minimum, the other fabbers on the planet that could help it skip every item of the same
  or a lower priority, except `BuilderAssist` items. Here the priorities of factory items
  and fabber items are compared with each other.
- **So a minimum can leave fabbers idle.** If their `BuilderAssist` item does not pass at
  that time, for example because of its economy conditions, they build nothing. A fabber
  that has no way to the build is held back as well (PA bug 2693). So is one whose build arm
  [can't help with it](#fabbers-that-help-only-with-what-they-can-build). Give a minimum only
  to items for which that is wanted, and make sure that a `BuilderAssist` item can pass at the
  same time. That does nothing for the fabbers that can't help. For them, leave the minimum off.
- **A `BuilderAssist` item should be the lowest item of its builders.** When it passes and
  there is nobody to help, the fabber picks it again at once and never gets to the items
  below (PA bug 2692).
- **Give it an `instance_count` of `-1`.** For fabbers the count does not limit the number
  of helpers: only `max_num_assisters` on the helped builds does. A Commander is the other
  way round. While it helps, it takes one of this item's count, so with a count of `1` no
  fabber gets the item, and `max_num_assisters` does not count it.
- **A helper looks again every 10 seconds,** and leaves for any item above that passes.
- **A helper on the ground stands still while the aircraft that it helps has no work.** Its
  orders to go to the aircraft are refused, because they measure the distance up to it. The
  AI counts it as a helper and keeps it there as long as the aircraft has a build item
  (PA bug 2707, which the dev team measured on 2026-12-31).

**Reported (dev team), 2026-12-25,** read from the code of build 124757 and not run.
**Fabbers can help a factory with a unit, and a launcher with a missile.** It takes both of
these:

- **In the factory build,** a `max_num_assisters` above `0`, or a `min_num_assisters`, which
  raises the maximum as above. Factory builds that still lack their minimum come first.
- **In the fabber builds,** a `BuilderAssist` item whose conditions pass for that fabber. See
  [items with no `to_build`](#items-with-no-to_build).

#### Fabbers that help only with what they can build

A combat fabber can help with neither a missile nor a factory's unit. Its build arm sets
`can_only_assist_with_buildable_items`, and what it can build is a few structures (stock unit
specs, build 124757). A basic fabber works at half its rate on a factory or a launcher.

**The Exiles' basic fabbers have such an arm too** (unit specs, Exiles 0.8.6), so they can't
help with anything from an advanced fabber's list. **Tested:** on Steam's `labs` build 124763,
on 2027-01-01, in a sandbox. Next to an unfinished anti-nuke launcher, one took the order to
assist and did nothing, and a basic bot fabber of the base game helped at once.

**They stand idle beside a build with a minimum.** Seen on the same build and day, in recorded
games of [Harrow](https://github.com/Quitch/Harrow-AI) with Exiles on Annihilator System. In
two games the item for a Catalyst had a `min_num_assisters` of 12. While one was being built,
7% and 9% of the basic fabbers on that planet had a job, against 37% and 35% before. In two
games without the minimum it was 37% and 21%, against 37% and 32%.

### `target_layers`

A platoon build item may list world layers in `target_layers`. The list only narrows what
the platoon's weapons can hit; an item without one is unchanged. **`Read (source).`**
Builds 124756 and 124762 apply it:

- **Who reads it.** The tasks `LandAttack`, `BomberAttack`, `NavalAttack`, and
  `OrbitalLaserAttack`, and the `CanAttackWithPoolUnits` tests in the same item when their
  `string0` is `WL_AnySurface`. The two fighter tasks do not.
- **A bad list.** A name that the engine does not know is left out, and the server log
  says `AIBuildSpec <name>: unknown target layer <layer>`, with or without `--ai-log`. An
  empty list, or one with only unknown names, leaves the platoon with nothing to attack. A
  value that is not a list is ignored.
- **Why it is needed.** Without a list, a single unit whose weapon can hit the seabed
  (Slammer, Recluse, Colonel, Grenadier, Sheller or Skitter) makes its whole land platoon
  look for seabed targets.
- **A merge does not keep it.** Platoons with the same task [merge](#when-platoons-merge)
  without going through the pool, and the stock Amphibious Raid, Land Raid, and Land
  Attack all use `LandAttack`. So an amphibious platoon that a land platoon absorbs
  follows the land platoon's list.

**Tested:** on build 124731, and on Steam's `labs` build 124749, on 2026-12-07, the engine
parses the key and ignores it. In three AI-only games on each build, stock Absurd against
Absurd on Crag, the stock Land Raid and Land Attack items carried no list,
`["WL_Orbital"]` or `["WL_AnySurface"]`, with `debug` on. The land platoons formed about
as often and lasted about as long with each list. A list the engine applied would have
left the `["WL_Orbital"]` platoons with no target.

Stock data has carried lists since build 124750, of 2026-12-10. Whether the 124750 engine
applies them is not known.

### Which base an item is measured against

Per the palobby wiki's AI Build Specs page, `base_sort` belongs to fabber build specs
and has these values: `FromMainBase`, the default; `FromPerimeter`, "furthest from main
base"; and `FromBuilder`, "closest to builder". The same page says platoon conditions
"are always evaluated against the main base unlike fabbers", and warns against the
`...InBase` tests in platoon builds for that reason.

**Reported (dev team).** The rest of this subsection is the PA dev team's reading of the
engine source, 2026-12-01, the same in the public release and on `main`.

| List             | Base its conditions are measured against                            |
| ---------------- | ------------------------------------------------------------------- |
| `fabber_builds`  | Each of the AI's bases on the planet in turn, in `base_sort` order. |
| `factory_builds` | The factory's own base. `base_sort` is ignored.                     |
| `platoon_builds` | The planet's main base. `base_sort` is ignored.                     |

**Fabber builds.** An item goes to the first base where its instance count allows it and
one condition group passes, measured against that base. Then, of all the items that found
a base at the same, highest priority, **one is picked at random**. Each passing item has
the same chance, so two items that build the same factory double its chance. If no place
can be found for the one picked, nothing is built, and a Commander picks again about a
second later. In a new base, the AI works out where bot and vehicle factories fit first,
and air and naval ones about two seconds later, so a pick in between leaves those two out.
The last three sentences are **Reported (dev team), 2026-12-23**. Four things narrow which
bases are tried:

- **Only Active bases.** A base that is Alerted, Threatened or Inactive is skipped.
- **Only bases with room.** A base with no free spot for the unit's footprint is skipped,
  before the item's conditions are read. So where no base has room, an item with `debug`
  on prints nothing. **Tested:** on Steam's `labs` build 124757, on 2026-12-23, in a game
  on Riptide, a map with much water. An AI's bot and vehicle factory items printed no
  line for the first 180 seconds, while its air and naval factory items, with the same
  builders, printed at every pass. The land items first printed in the pass that logged a
  new base. `CanDeployLandFromBase` can be true all that time: it tests for a route, not
  for room.

  **The item's `buffer` is part of the room that it needs.** **Tested:** on the same
  build, on 2026-12-24, on Pacific, with three naval factory items that differed only in
  `buffer`: 0, 2, and 5. In the Commander's first pick, only the items whose base had room
  were logged. From one start point those were 0 and 2, in 2 of 2 games. From the mirrored
  one it was only 5, in 4 of 4. So a larger clearance can have room where a smaller one
  has none. With only one item, at 2 or at 5, the AI opened with an air factory from the
  start point that the clearance did not suit, and the item could stay without room for
  over a minute. So where the first factory matters, write its item two or three times,
  with different clearances and one `shared_instance_count`. Their `CanFindPlaceToBuild`
  conditions can [share a result](#how-conditions-are-evaluated).

  **`Read (source).`** The cause is the grid of [candidate sites](#7-placement), whose
  spacing depends on `buffer`, so each clearance tries places of its own. For the stock
  naval factory, which is 40 by 50, they are 25 by 31 apart at a `buffer` of 0, 27 by 33
  at 2, and 30 by 36 at 5. The ground is tested once for each base, and only structures
  are looked at again. So a clearance that finds no ground at a base finds none there
  later.

  **`Read (source).`** **A new base can't build everything at once.** Room is worked out
  for each pair of footprint and `buffer`: two pairs for a base at a time, about every two
  seconds. The basic factories, at the clearance of the item named `Basic Bot Factory`,
  and the orbital launcher come first. Every other pair joins the queue when an item first
  asks for it, and counts as no room until then. So a power plant at the top of the list
  does not pass at the first picks in a new base, and neither does an extractor, although
  it goes on a spot. A list with many different clearances is slower to start in each new
  base.

  **Confirmed in games, for a teleporter** on a planet that a transport has just reached.
  On build 124761, on 2026-12-31, in 28 recorded games of Harrow with shared starts, the
  teleporter's item stood above those of the basic factories, and all of them asked for
  room. After 41 of 52 landings the fabber began a factory all the same. The teleporter
  came 86 seconds after the landing with a land fabber, and 108 with an air fabber. Then
  the factory item got a condition that asks for a Commander or a teleporter on its
  planet. In nine more games, 1 of 24 landings began with a factory, and 17 with a
  teleporter, after 11 and 16 seconds. So a priority alone puts nothing before the first
  factory of a new base. Give the factory's item a condition.

- **A Commander tries the main base only, unless
  [`AloneOnPlanet`](engine-vocabulary.md#build-condition-types) is true for the planet.**
  This applies whatever `base_sort` says, and that try ignores the base's status.
  **`Read (source).`** On a starting planet that holds the Commander until the AI has
  scouted enough to drop every enemy from its list, also when no enemy is there. On
  another planet with metal it is free from the start, unless the AI knows of an enemy
  there. The test is read again at every pick, so the Commander is held again as soon as
  the AI meets a land, air, or naval unit of an enemy there. The same rule limits whom a
  held Commander assists: only builders at the main base. A Commander that is not held
  follows the ordinary rule. A Colonel has no Commander type, so it is always an ordinary
  fabber.
- **`FromPerimeter` does not always sort.** The base list is sorted once per fabber and
  kept between items. It is re-sorted for a `FromMainBase` or `FromBuilder` item, but
  never for a `FromPerimeter` item once any sort has happened. So `FromPerimeter` gives
  furthest-first only if no higher-priority item with another `base_sort` reached the
  base search first; otherwise it inherits that item's order. The dev team has logged
  this as a bug.

The orders, where they do apply: `FromMainBase` is the main base first and then the rest
nearest to it, not the main base alone. `FromBuilder` is nearest to the fabber first.
Ties have no fixed order, and a missing or unknown `base_sort` means `FromMainBase`.

**Idle builders. `Read (source).`** A Commander with nothing to do goes back to the rally
point of the main economy base on its planet, if it is more than three quarters of a base
radius from it. This holds whether or not there is an enemy on the planet, and is separate
from the main-base rule for builds above. A fabber that finds nothing to do goes to the
planet's rally point: the naval one for a naval fabber, and the land one for any other. A
fabber tries again after five seconds, a Commander after one, and a factory at every
update, ten times a second. So the number of log lines for an item says little about how
long it waited, unless you know the builder.

**Base status.** Every base starts Active. Every five seconds - every thirty when the AI
has no base on the planet that is not Inactive - each base is checked for enemy
`AntiSurface` threat over its outer radius, about 1.4 times the base radius:

| Status     | When                                                                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Active     | No remembered enemy `AntiSurface` threat in the circle.                                                                                      |
| Alerted    | Any amount above zero that does not reach the next two.                                                                                      |
| Threatened | More than twice the allied structures' `AntiSurface` threat there, and more than all allied threat.                                          |
| Inactive   | Threat above zero, and either more than three times the structures' and more than all allied, or no factories and no economy buildings left. |

**Reported (dev team), 2026-12-16:** the enemy threat and the allied threat count each
unit whose [reach](#reach) overlaps the circle. The allied structures' threat counts the
structures that stand inside it.

`BaseThreatened` is true for every status but Active, so it cannot be true for an ordinary
fabber build. A base with an allied teleporter in the circle is never made Inactive by
threat. An Inactive base returns to Active when a new unit the AI takes charge of appears
within twice its radius, at once and with no line in the server log. An Inactive main base
returns to Active when a fabber or Commander comes to the planet through a teleporter. One
that comes by orbital flight or in a transport founds a new main base instead, as it sets
off (below). The dev team has logged one bug: a base that stays in the Threatened band
alternates between Threatened and Alerted on each check, which does not change
`BaseThreatened`.

When the main base is Inactive, the AI moves the main base to the first other base that
is not Inactive; an Alerted or Threatened base qualifies, and keeps its status. Only if
every base on the planet is Inactive is the main base set back to Active (the server log
has `Reactivating main base. Nowhere else to run`). It then stays Active until the next
check five seconds later, where it is rated again and, if still lost, reset again. An
Alerted or Threatened main base is never reset. Two things follow (the dev team's
second correction of 2026-12-03):

- **While every base on a planet is Alerted, Threatened or Inactive, and at least one is
  not Inactive, ordinary fabbers get no build at all.** No key in a build entry and no
  personality value changes which bases a fabber tries. Only factory entries and the
  Commander's try at the main base still build.
- **An overrun planet, whose bases are all Inactive, still gets fabber builds at its
  main base.** So light pressure can stop fabber builds where heavy pressure does not.
  The dev team has put this difference on its tracker.

The stop was seen in a game on the labs build on 2026-12-03, and so was one reset
line in the server log, with two fabber checks after it. The **Tested:** note on
`BaseThreatened` in the engine vocabulary has the counts.

The dev team read that log the same day. Their reading is from the log and the code,
not from a game of their own:

- The reset line names no planet. It was almost certainly for the main base on the
  planet of the test, because every enemy unit was made there. If so, both of the AI's
  bases on that planet were Inactive at that check.
- The two `false` checks after the line are fabbers that tried the main base while it
  was Active.
- The next base check, five seconds later, rated the main base Alerted or Threatened,
  which gets no reset, so the fabber checks stopped. Why the rating changed is not in
  the log.
- The two later raids of that game have spells with no fabber check and no reset line.
  The dev team reads those spells as checks at which at least one base on that planet
  was Alerted or Threatened, and not Inactive. This is inferred from the missing line
  and the missing fabber checks, not measured.

**A planet's first base. Reported (dev team), 2026-12-22 and 2026-12-23,** read from the
code. It described two ways in which the AI makes
its first base on a planet:

- **A new unit appears more than two base radii from every base of the AI's.** The AI
  looks for a spot that is not under more enemy than allied threat. If there is none, from
  build 124761 it puts the base where the unit is: on the surface below a unit in orbit or
  in the air, and at the unit's own position on a gas giant. The dev team said so on
  2026-12-28, from its own tests, and has not confirmed it in a full game. Before that
  build, the base goes to the planet's centre by mistake. The AI plays badly there from
  then on.
- **A unit is sent from another planet.** An orbital fabber, or a transport that carries
  a fabber or the Commander, picks its landing spot first, and gives up the move if it
  finds none. Only then does the AI create the base, at that spot. So the base exists
  before the unit arrives, and a move cannot put it at the planet's centre.

**Where a unit from another planet lands. Reported (dev team), 2026-12-23,** read from the
code, not run. Exactly three moves pick a landing spot:

- an orbital fabber that flies to the planet by itself (`OrbitalFabberMoveToPlanet` or
  `OrbitalFabberMoveToSafePlanet`);
- a fabber that an orbital transport carries there (`TransportToPlanet` or
  `TransportToSafePlanet`);
- the Commander, carried in the same way (`TransportToPlanet` only).

If the AI has a main base on the planet, all three land at it, and nothing checks the
threat there. So a unit can be sent to a main base that is under threat, and at worst the
AI loses its Commander there. The one exception that the dev team gave is a main base that
is at the planet's centre by mistake, before build 124761: the move gives up. The games
below found another, for an orbital fabber: a main base that is Inactive because the AI
has no presence on the planet. **`Read (source).`** The same holds for a fabber or a
Commander in a transport. No item in this mod gives a Commander `TransportToPlanet`: the
items that send one to another planet use `TeleportFabberToPlanet`.

A teleporter does not use the landing spot. The AI links to the teleporter closest to the
main base on the target planet, so that planet must have a teleporter already.

**How the AI ranks the landing places. `Read (source).`** If the main base there is
anything but Inactive, the landing place is that base. Otherwise the AI goes through the
planet's [intel points](#when-the-ai-founds-a-new-base):

- A point in the [reach](#what-reads-reach) of a known enemy's `AntiOrbital` is out.
- Each other point scores 50 for each metal or energy spot within a base radius that
  counts for this army, less the enemy's `AntiSurface` and `AntiAir` threat above the
  allied.
- The AI takes one of the best at random: one for each 50 units of the planet's radius, so
  ten at a radius of 500. On a gas giant it takes any point without a stronger enemy.

**Where Umbrellas reach, the other side hardly ever begins a teleporter.** Counted on
2026-12-31 in 14 recorded games on Steam's `labs` build 124761. Of 266 teleporters that a side began on the other's home
planet, 248 stood more than 350 from the nearest Umbrella, 7 stood nearer, and 11 came
before there was one. Legion's Umbrella has a range of 350. By calculation, 12 of them 200
apart cover about 80% of a home planet with a radius of 500, and 16 cover 85 to 89%. In four
recorded games with 35 to 49 of them they covered 41 to 71% at most, because other items
built theirs side by side. To spread them out, every item that builds them needs [a count
rule and an `instance_count` of 1](#how-a-site-is-chosen). Half of a planet is not enough. In
six more recorded games of Harrow, with 34 to 47 Umbrellas over 46 to 51% of its home planet
in most of them, Q-Uber began about nine teleporters a game there, about as many as without them.

**After it arrives, an orbital fabber can still have a long way to its first site.** Seen on
the same day and build. In 9 of 10 trips the item for a teleporter passed as soon as the fabber was at
the planet. The fabber then flew to the site that it was given, across the enemy's planet,
for up to 100 seconds at its speed of 20. In two games six of eight began nothing, and enemy
fighters in orbit, about 210 away, shot them.

**What builds a teleporter on the enemy's home decides whether it is finished.** It costs
1,000 metal, and the enemy shoots at it from the first seconds. Counted on 2026-12-31 in 14
recorded games of Harrow against Q-Uber on the same build, with Legion on both sides:

| Builder               | Metal a second | Begun | Finished |
| --------------------- | -------------- | ----- | -------- |
| Basic vehicle fabber  | 13             | 33    | 4        |
| Basic bot fabber      | 9              | 19    | 0        |
| Basic aircraft fabber | 10             | 84    | 5        |
| Orbital fabber        | 45             | 79    | 30       |
| Advanced fabber       | 50 to 70       | 11    | 7        |

The table leaves out the fabbers that never began one, as most of the orbital fabbers above did.
So neither a basic fabber in a transport nor an orbital fabber is a good way to a planet that the
enemy defends. An advanced fabber in a transport needs 14 to 20 seconds for a teleporter. In the
games where Harrow tried it, two arrived, and both teleporters were finished.

**A fabber can be lost to the AI when its move fails at the start. `Read (source).`** If
`TransportToPlanet`, `TeleportFabberToPlanet`, or `OrbitalFabberMoveToPlanet` begins and
finds no planet, or no landing place, a fabber that stands still gets no further work (PA
bug 2654). The same goes for `TeleportFabberToPlanet` when the fabber can't use a
teleporter, or the other planet has none. With the first two, the item also goes on
counting it, so an `instance_count` of `1` stays used up on that planet while the fabber
lives. Give each move the condition that [asks the same
question](#settling-another-planet). No condition reads the landing place.

**A transport can stop and never unload, most likely above water or lava. Tested:** on
Steam's `labs` build 124758, on 2026-12-26, in eight games of 1,500 seconds with stock's
Absurd on both sides and no server mod, two each on Demon's Den System, EVAK-TWO,
Experiencia, and Piratical System. 31 transports reached another planet with a fabber aboard.
25 were empty or gone within 60 seconds, or the game ended before that. The other six stood
still with the fabber aboard for 298 to 1,110 seconds, until the game ended or they were gone,
each at a place of its own. Five of them were on planets with ships in these games, 19 to 29
above the height of the ships, and a ship came within 65 of four. The sixth was on a lava
planet. Nobody has looked at the places on the screen.

- **The same places fail again.** In one of those games, a seventh transport stopped where one
  of the six had stood for 843 seconds, 11 seconds before the end. In 132 other recorded games,
  most of them with [Harrow](https://github.com/Quitch/Harrow-AI) or this mod, both armies'
  transports went to a few places on each planet, and a place that failed once failed every
  time.
- **It shuts the planet to the AI.** The loaded transport is presence there, so
  `PlanetWithoutPresence` and `SafePlanetWithoutPresence` stop passing for that planet. That
  also holds back an orbital fabber whose item asks for one of them. Seen on build 124761,
  on 2026-12-30: in whole games `PlanetWithoutPresence` failed in 99% of the checks, because a
  transport with a land fabber was on its way to the planet or hung over it, and the orbital
  fabber never left for the enemy's planet.
- **It can keep an enemy base there on alert.** Seen on the same day and build, in a recorded
  game of Harrow against Q-Uber on Demon's Den System. One of Q-Uber's transports hung over
  the moon Hell Raiser, near the ground, from before 457 seconds to the end at 1,297. The
  known `AntiSurface` there was 1, and any amount above zero in a base's outer radius is
  enough to [stop its ordinary fabber builds](#which-base-an-item-is-measured-against). Nine
  of Harrow's fabbers there had no work from 760 seconds on. While the base was on alert the
  moon's rally points stayed at 0, so [an orbital
  attack](#orbital-units-sent-to-another-planet) did not start there. The alert may not be
  the main reason for the idle fabbers: in another game on that map the base was Active all
  the time, and they had [no room to build](#how-a-site-is-chosen). On a small moon that you
  need late, build the defences early.
- **An Umbrella is slow to bring one down.** Counted on 2026-12-31 in 330 recorded games
  (builds 124757 to 124761), while no orbital fighter was over the planet. With nothing near, one transport went down
  for every 1,300 seconds or so of hanging. With an Umbrella within 350 it was one for every
  198 seconds, and within 150 one for every 90 (15 cases in all). With an air fighter within
  200 it was about 40 seconds (44 cases), and with a mobile anti-air unit within 150 about
  25 (35 cases). None of 18 over Hell Raiser went down, where Harrow had no anti-air near
  them. Its orbital fighters passed above, out of range. So send mobile anti-air or air
  fighters.
- **An air fabber gets out anywhere. Tested** on build 124761, on 2026-12-29, in four recorded
  games of Harrow with a Legion army on Experiencia and EVAK-TWO. By its unit spec the
  transport carries `(Mobile & Land) | (Fabber & (Air | Naval))`. In 17 trips no air fabber
  stayed aboard for more than about 20 seconds, also on the planets where land fabbers do, and
  the first ones built a factory and a teleporter there. In the same games two of Q-Uber's
  transports with land fabbers stood loaded for 400 and 660 seconds and more. So where a
  planet has water or lava, name air fabbers as the builders of the transport item.
- **The pickup can fail.** In one of those four games, the first four pairs of transport and
  air fabber never met. One pair stood still, 5 apart, for 240 seconds. In the others the
  fabber flew round the planet at full speed, with the transport straight above it, for two to
  eight minutes. Later pairs in that game took 20 to 40 seconds, as in the other three games.
  Why is not known. A fabber that is on the move when it is chosen may start it. The task
  [waits for the pickup without limit](#which-planet-and-which-test-fits-which-task).
- **`Inferred`: an orbital fabber avoids it, if the land fabbers then come by teleporter.** It
  does not count as presence, and it puts the teleporter where the placement test allows one. A
  transport sent after it still goes to the main base there, which the orbital fabber's move
  founded, perhaps above the same water.
- **But orbital fabbers are slow and dear.** Seen on 2026-12-29, in one recorded game of
  Harrow on EVAK-TWO. One landed on each of the two other planets, at 400 and 615 seconds,
  for 1,300 metal each and 1,500 energy a second. Harrow had 8 extractors at 314 seconds
  instead of 13. In a series of games it won 18 points in a hundred fewer with them, plus or minus 9.
- **Why. Reported (dev team), 2026-12-26,** from the code, the same in the release of that day
  (124755) and on `main`: the AI picks the landing place by metal and threat, and never checks whether the fabber
  can stand there (PA bug 1493). A transport that can't unload waits forever, and until then the AI
  counts its fabber as on the way and sends no other one to that planet (PA bug 1775).

**An orbital fabber lands at an Alerted main base, but not at one that is Inactive for lack
of presence. Tested:** on Steam's `labs` build 124757, on 2026-12-23, in sandbox games on
two planets of Gaf System, each with a radius of 500. The AI, a stock Normal one, had its
Commander on the first planet and sent an orbital fabber to the second with
`OrbitalFabberMoveToPlanet`:

| The AI's only base on the second planet | Games | New base logged at the start | Where the fabber arrived                           |
| --------------------------------------- | ----- | ---------------------------- | -------------------------------------------------- |
| Alerted                                 | 2     | No                           | 48 from the base's factory, the same point in both |
| Inactive, with no presence              | 2     | Yes                          | 1424 and 1028 from where that factory stood        |
| None                                    | 1     | Yes                          | At a new site                                      |

- **The bases.** Each had an energy plant and three laser towers, with an enemy laser
  tower and an enemy Umbrella in reach. The Alerted ones also had a bot factory. Without
  it the AI had no presence on the planet, so the base check switched the base off, by the
  rule under [`PlanetWithoutPresence`](engine-vocabulary.md#build-condition-types). The
  log had `No presence on planet. Deactivating all bases.`
- **Their status.** Before the trip, `PresenceOnOtherPlanet` on the first planet was true
  in both Alerted games and false in both Inactive ones. `BaseThreatened` was read at the
  base in one Alerted game, which had one bot there for the probe, and was true. That the
  status was Alerted and not Threatened follows from one enemy tower against three of the
  same kind.
- **The arrival point follows the target, not the route.** The two Alerted trips left from
  different points. Distances are along the surface, from the fabber's first position
  over the second planet.

This fits the dev team's answer of 2026-12-16, that the landing site depends on whether
the AI has an active base there. **`Read (source).`** What the games left open:

- **What picks the new site.** The ranking above, and then chance. An Umbrella that the AI
  knows of keeps the site out of its reach. The two Inactive games had the same set-up,
  and their sites were 643 apart, because the pick among the best is random.
- **The other states.** All three moves land at a main base that is Alerted or Threatened,
  and pass over any that is Inactive. In practice that is only a planet with no presence:
  a main base lost to threat is replaced or set back to Active in the same check, as under
  **Base status** above.
- **Why the fabber moved on after it arrived.** In the Alerted games it stopped 78 from
  the factory. In the Inactive games it flew back to the old base's structures, or was on
  its way there when the recording ended. It had nothing to build, and an idle fabber goes
  to the planet's land rally point, which is at the base with the AI's economy.

To repeat them, make the fabber at orbital height, and read its position when it arrives,
not where it comes to rest. Give each structure an `orientation` that is upright at its
`location`, or `create_unit` can put it somewhere else. To keep the AI from building, add a
condition that never passes to each stock entry. Do not empty every `build_list` instead: an
AI needs [one usable fabber entry](#one-usable-fabber-entry).

**Factory builds.** A factory belongs to the AI base nearest to it when the AI first took
charge of it, and stays with that base. Factories build whatever their base's status, so
`BaseThreatened` can be true here. `OnTaskType` is currently broken in a factory build, and
should not be used there.

**Platoon builds.** Every condition is measured against the planet's current main base.
There is no builder, so the tests marked "uses the builder" in
[engine vocabulary](engine-vocabulary.md#build-condition-types) must not be used in a
platoon build: they have no unit to look at. The `Need*Factory`, `NeedOrbitalLauncher`, and
`NeedOrbitalFactory` tests are currently broken in a platoon build, and should not be used
there either. The entries are checked on every planet where the AI has units in its unit
pool; nothing requires a base or a fabber there, and the code does not say whether that is
meant (dev team, 2026-12-03). In the sandbox of PR #253, on the labs build, platoon entries printed
their conditions for a planet where the AI had only three tanks and an energy plant.

### A base's metal and energy spots

Two things decide what an AI knows about metal and energy: which spots each of its bases
keeps, and which building a spot is judged with. Build 124761 changed both. Where a
paragraph here names no build, it holds for that build.

**Reported (dev team)** in this subsection is the dev team's reading of the engine source,
2026-12-16 to 2026-12-28. **Tested** is from headless games on 2026-12-28, on Steam's
`labs` builds 124758 and 124761, with one game for each set-up on each build.
[Testing in game](testing.md#spot-conditions) has the method and its traps.

**The building that a spot is judged with.** A spot condition judges each spot with the
building that its entry builds. If that building does not go on that kind of spot, as a
factory does not, any building that the army can put there counts. **Reported (dev team),
2026-12-26**, and **Tested:** one base, with the army's own finished extractors on all of
its metal spots, and an advanced fabber as the builder:

| The entry builds       | On every spot | Basic tests | Advanced tests | `AllMetalSpotsFull` |
| ---------------------- | ------------- | ----------- | -------------- | ------------------- |
| The basic extractor    | Own basic     | false       | false          | true                |
| The basic extractor    | Own advanced  | false       | false          | true                |
| The advanced extractor | Own basic     | false       | true           | false               |
| The advanced extractor | Own advanced  | false       | false          | true                |
| Anything else          | Own basic     | false       | true           | false               |
| Anything else          | Own advanced  | false       | true           | false               |

The Basic tests are `BaseHasEmptyMetalSpotForBasic` and `CanFindMetalSpotToBuildBasic`, and
the Advanced tests are their twins. "Anything else" was a Geothermal Plant, a power plant,
and an Advanced Air Factory. While every spot was empty, the four tests were true and
`AllMetalSpotsFull` was false on each entry. Legion's own extractors gave a Legion army the
same answers, with a power plant as "anything else". Three things follow:

- **The Basic tests ask only whether a spot is empty.** On an advanced extractor's entry
  they are false over the army's own basic extractors, though the advanced one can go
  there. Give that entry the Advanced tests. **Reported (dev team), 2026-12-28:** that is
  how the code is meant to work. The entry's building decides only whether it would fit on
  the empty spot.
- **The last row is a defect.** Nothing that the army can build there makes more metal.
  **Reported (dev team), 2026-12-26**, on the builds of that day: `AllMetalSpotsFull` counts
  such a spot as open because the stock basic extractor lists the advanced one in
  `replaceable_units` (PA bug 2459). With the planned fix, a spot with the AI's own extractor
  is open only if the army can build one there that makes more. **Reported (dev team),
  2026-12-28:** the Advanced tests run through the same code, and the fix covers them. They
  were false here on 124758.
- **An army with no advanced extractor in its unit list has nothing to upgrade to.** With
  its own basic extractors on every spot, all four tests were false and `AllMetalSpotsFull`
  was true, on every entry. On 124758 the Advanced tests were true and
  `AllMetalSpotsFull` was false.

**Before build 124761, the entry's building made no difference.** The engine read the
unit-map keys `BasicMetalExtractor` and `AdvancedMetalExtractor` by name and judged every
metal spot with the two units they name, and read `GeothermalPlant` in the same way for
energy spots. **Tested** on 124758: every entry above gave the same answers. Over the
army's own basic extractors the Basic tests were false and the Advanced ones true. Over its
own advanced extractors it was the other way round. `AllMetalSpotsFull` was false in both
cases.

On those builds a Commander spec can name two other keys, as Legion Expansion's base
Commander does:

```json
"ai_metal_extractor_names": {
  "basic": "LegionEcoBasicMetalExtractor",
  "advanced": "LegionEcoAdvancedMetalExtractor"
}
```

The server log then has a line for each key, such as
`Found faction replacement 'BasicMetalExtractor' => 'LegionEcoBasicMetalExtractor'`.
Build 124761 ignores `ai_metal_extractor_names` (**Reported (dev team), 2026-12-26**), and
its `server.exe` holds neither that name nor the message. **Tested:** a Legion army under
the stock Absurd AI and one under Q-Uber both built basic and advanced extractors there,
with no such line in the log. No stock spec sets the key. A mod must keep it while players
can have an older build.

**A key that names no unit** stops only the entries that use it. **Tested:** an
`AdvancedMetalExtractor` key named a spec that does not exist, in a four-minute game of
Absurd against Hard. On 124761 each army had 5 basic extractors. On 124758 neither had any,
and the log had 1,410 lines of
`One or both metal extractor names did not resolved to a spec. This is bad!`. Before build
124761, a base keeps no metal spots at all when either key resolves to no spec. That is
about the spec, not about what the army can build: on the labs build 124754, on
2026-12-16, two armies whose unit list lacked the unit, but whose key named a spec that
existed, had 7 and 6 extractors after 6 minutes 20 seconds.

**An army that can build nothing on a kind of spot keeps no spots of that kind.** For metal,
the four tests are then false and `AllMetalSpotsFull` is true. For energy,
`BaseHasEmptyEnergySpot` and `CanFindEnergySpotToBuild` are false and `AllEnergySpotsFull`
is true. **Tested** with unit lists that lacked the extractors or the Geothermal Plant, with
extractors whose `feature_requirements` is `none`, and with a Legion army, whose unit list
holds the plant though no Legion unit can build it. On 124758 only the extractors with no
requirement gave this answer. The rest of these armies had their spots.

**What an army can build follows the units that it has.** **Reported (dev team),
2026-12-26:** that includes what it can reach through its factories and fabbers, and the
list shrinks when the only unit that could reach a building dies. **`Read (source).`** The
list is made from the finished units on every planet, not only on the one in question.
**Tested:** the energy tests of the Legion army turned round when it got one MLA Advanced
Air Fabber, and turned back when that fabber died.

**The kept list.** Each base keeps its own list of the spots in its range ([which build a
claim describes](#which-build-a-claim-describes) says which those are) where the building
that would go there passes the terrain check (**Reported (dev team), 2026-12-28**). Before
build 124761 the basic extractor decided that, whether or not the army could build it.
**`Read (source).`** From build 124761 one building that passes is enough, and the spot is
then open to some buildings and closed to others. A spot is left out if any building that
the army can put there would overlap a control point. Before build 124761 only the
advanced extractor was tested for that.

**When a spot is open.** The check asks the game which structures stand on the spot's box,
then what the AI's army knows of each one. **Reported (dev team)**, read on `main` before
124761:

- A dead unit, which is a wreck, does not block.
- A structure blocks if the army has it in sight, as a radar blip, or as a ghost, which
  is a structure it has seen before. A structure the army has never seen blocks only
  while it is on radar.
- One of the AI's own structures does not block if the unit that the spot is judged with
  lists it in `replaceable_units`. From build 124761 that no longer opens a spot with the AI's
  own advanced extractor to the basic one (the second row of the table above). A structure of
  any other army blocks, ally or enemy, finished or not. So does one of the AI's own
  reservations.

Four things follow:

- **A structure the AI saw once blocks its spot for as long as it stands, with no time
  limit.** The check reads the structures that stand and the army's state for each. It
  does not read the [threat memory](#threat-memory). **`Read (source).`** So a structure
  that is destroyed out of sight stops blocking within about a second, whether or not the
  army saw it die.
- **An open spot can be out of a builder's reach.** `BaseHasEmptyMetalSpotForBasic` does
  not read the builder, and `CanFindMetalSpotToBuildBasic` does. The first true and the
  second false in one group of a fabber item means metal that this fabber cannot get to,
  such as metal under water for a bot. That is a reason to build an air or naval fabber.
- **`replaceable_units` is only a placement permission.** It lets the new building be
  placed over the listed one. Nothing the dev team read removes the old structure. In a
  save from the labs build 124751 (2026-12-13), 47 of the 49 finished advanced
  extractors of a Q-Uber Legion army stood at the position of a finished basic one.
- **`Inferred (behaviour).` Both of such a pair pay.** In 50 late stretches of Harrow's
  games on build 124757 with at least 8 advanced extractors, a side spent 88% of its
  income if both pay, and 114% if only the advanced one does. No side can go on spending
  more than it earns. The source of build 124762 agrees: nothing in it removes the old
  extractor, or switches it off, when the new one is finished. A reading of one army's
  metal income as an upgrade finishes would settle it.

**`Read (source).`** All of this is for metal and energy spots. An ordinary site is
blocked by any structure that stands on it, one that the army has never seen included.

**A spot under water counts as taken for an army of land fabbers.** **Reported (dev team),
2026-12-19 and 2026-12-23:** away from the main base, that is so once the army has a
finished fabber on the planet and none that is air or naval. The rule is in the
`BaseHasEmpty` tests and in the count of how full a base is, not in the `CanFind` tests.
**`Read (source).`** It is also in `AllMetalSpotsFull`, `AllEnergySpotsFull`, and the move
of the main base for spots. A Commander does not count as a fabber here, and an orbital
fabber does not count as one that can reach water. **Tested** on Headwind, at a base that
was not the main one, with the same answers on both builds and for energy spots as for
metal:

| The army's fabbers | The spot                        | `BaseHasEmpty` test | `CanFind` test  |
| ------------------ | ------------------------------- | ------------------- | --------------- |
| Land               | In deep water                   | false               | false           |
| Land               | In water, 8 from a landing zone | false               | true            |
| Land and air       | In deep water                   | true                | false, for land |
| Air                | In deep water                   | true                | true            |

So `BaseHasEmpty` can also be the false one of the two. With the deep spots, the army with
only a land fabber founded four more bases in about a minute, and no spot was open to it at
any of them. **Reported (dev team), 2026-12-28**, for builds 124758 and 124761 and `main`: the
AI picks the place for a base by the number of spots there, and looks at water only once the
base exists. With only land fabbers the new base then counts as full at once, so the AI goes
on to found the next one. The same answer names two known faults of the water rule. Amphibious
and hover fabbers don't count as able to reach water (PA bug 2138), and spots on land count as
free when the army has only naval fabbers (PA bug 2137).

**Energy spots.** Build 124743 is the first one known to have the energy-spot tests.
**`Read (source).`** Builds 124755 to 124758 already count energy spots like metal ones
wherever the AI counts a planet's or a base's spots, as long as the unit map's
`GeothermalPlant` key names a unit. From build 124761 a kind of spot counts for an army
that can build on it. Three of the game's own systems have them placed by hand: Nomad (2),
Pier LE (4), and Shallows LE (2). Generated planets have them from 124761. **Tested:**
each of 31 planets in nine generated systems got one for every full 30 metal spots,
without counting the metal spots at its landing zones. A planet with mirrored metal was
not among them. **`Read (source).`** On such a planet each side gets the same number,
rounded up, so two sides with 30 to 59 metal spots between them get one energy spot each.
A spot that finds no valid place is left out. On 124758, the five planets of two of those
systems got none. With every third metal spot of Duat turned into an energy spot, a stock
Absurd and a Q-Uber army each had one Geothermal Plant after five minutes, on both builds.

**What else reads the kept list.** Besides the spot conditions, three decisions:

- **How full a base is**, which is the share of its kept spots that are taken. A base
  with no kept spots counts as full. A spot that holds only the AI's own advanced extractor
  counts as taken here (**Reported (dev team), 2026-12-19**). The AI's wish to found a base
  for resources reads this figure; the note on `UnableToExpand` in
  [engine vocabulary](engine-vocabulary.md#build-condition-types) has that rule. A kind of
  spot counts only for an army that can build on it. **Tested** with four armies, on a flat
  map whose only spots were four of one kind, far from both starts. With metal, the army
  with every building and the one without the Geothermal Plant founded a base in the first
  minute. The one without extractors and the one with neither did not. With energy, it was
  the army with every building and the one without extractors. On 124758 all four founded
  one, for either kind.
- **A move of the main base for spots.** **Reported (dev team).** While the army has no
  factory and no metal production on the planet, and the main base has no open kept spot,
  the AI moves the main base to the nearest base that has an empty one. If no base has
  one, the main base stays, unless the next rule moves it, which it can do only from build 124761.
  **`Read (source).`** The AI judges this once a second, but only when it wants no new
  base, or has just looked for a place for one and found none. So it is not judged while
  `per_expansion_delay` runs. A factory or an extractor that is still under construction
  already counts, and only a base that is Active or Alerted can take over. Before build
  124761, a spot that holds only the AI's own advanced extractor counted as open here.
  This move is separate from the move of an Inactive main base under [which base an item
  is measured against](#which-base-an-item-is-measured-against).
- **A move of the main base for factories. `Read (source).`** At any time in the game, if
  the main base can't take any of the four basic factories, it moves to the nearest Active
  or Alerted base that can, also when the army already has factories. While the army has
  no factory of its chosen first kind on the planet, finished or not, that kind is judged
  first and in place of this rule: if the main base can't take it, it moves to the nearest
  base that can, or stays if there is none. This also goes for each later planet, and
  again after the last such factory is lost. So a main base that fills up loses its place
  to one with room, and items that ask for `IsMainBase` move with it. This is judged in
  the same seconds as the move for spots. From build 124761 it is judged whenever that
  rule finds no base. In builds 124755 to 124758 it is judged only while that rule does
  not apply. So there, an army with no factory and no metal production, whose main base
  has no open spot, keeps a main base that can't take a factory, as long as no other base
  has an open spot.
- **A new base as the main base.** **Tested** with a Commander that had no factory, and
  three new bases one after the other, far from the start and from each other:

  | The spots, and the army                       | Became the main base on 124758 | On 124761  |
  | --------------------------------------------- | ------------------------------ | ---------- |
  | At the first new base                         | The first                      | The first  |
  | At the second                                 | The first, then the second     | The second |
  | At none of the three                          | Each of the three              | None       |
  | At the second, of a kind the army can't use   | The first, then the second     | None       |
  | At the second, and no basic factory is listed | Each of the three              | Each       |

  So from 124761 a new base takes over for its spots only if it has an open one that the
  army can use. The second row was the same with metal and with energy. In the last row the
  AI's build list had no entry for a basic factory. **Reported (dev team), 2026-12-22:** an
  army with no factory also makes a new base the main one when the main base cannot build
  any of the four basic factories, and that check reads the build list, not what the army's
  builders can make.

**What "can take a basic factory" means. `Read (source).`** The four are the units behind
the unit-map keys `BasicVehicleFactory`, `BasicBotFactory`, `BasicAirFactory`, and
`BasicNavalFactory`, so a unit map without a key never passes for that kind. Three things
must hold:

- The fabber build list has an item for it with a `priority` above 0.
- The base has a free site for it, with the `buffer` of the item named
  `Basic Bot Factory`, or 5 if no item has that name. Until the AI has first scanned a new
  base, the base counts as having one.
- For a vehicle, bot, or naval factory, the base has a route out, as in
  `CanDeployLandFromBase` and `CanDeployNavalFromBase`.

Two more points on the moves are from the dev team's answer of 2026-12-23. An open energy
spot counts like an open metal spot for them. And nothing stops the main base from going
back and forth: in a game on Headwind on the labs build 124757, a Q-Uber 1v1 army's main
base went through bases 0, 8, 0, 9, 0, 25, 0, and 8.

**An army whose main base has no open spot when its first factory starts can go without
metal.** The move for spots needs an army with no factory, and a Commander on a shared
planet builds only at the main base, so it builds no extractors. That is the dev team's
reading. **Tested:** on Steam's `labs` build 124757, on 2026-12-23, 52 stock armies played
two-player games of five minutes or longer on Headwind, where the metal near the starts is
under water.

- 34 armies moved their main base before the Commander's first build check. All of them
  had 3 to 10 extractors at five minutes. All ran without a `per_expansion_delay`.
- 15 armies had not moved it by the end of the game. 12 of them had no extractor at five
  minutes, and the other 3 had opened with an air factory. 12 of the 15 ran with a long
  `per_expansion_delay`, which leaves no second base to move to that early.
- The 3 of the 15 that ran without that delay had founded other bases. They opened with a
  bot factory and had no extractor at five minutes. One of them had `debug` on a probe of
  the metal tests: its main base had no open spot in any of the Commander's 24 checks,
  while another of its bases had one.
- 3 armies moved it later, and had 0 to 2.

The first build check was logged only in the games with probes, and the other games are
assumed to match them. The games repeat a few pairings of difficulty, so the counts are
not rates. They do not show that the factory is what stopped the move.

**One open metal spot can hold back every new base for spots,** so give extractors a high
priority. The AI wants such a base only [while no usable base has half of its spots
free](#when-the-ai-founds-a-new-base), and a small base has one or two. Seen on
2026-12-25, on Steam's `labs` build 124757, in four games of
[Harrow](https://github.com/Quitch/Harrow-AI) against Q-Uber on Gaf System and Zaphod
System, with `debug` on. For one to three minutes between 200 and 450 seconds, one base of
15 to 19 had an open spot (in one game, two to five bases). `CanFindMetalSpotToBuildBasic`
passed for it at every check, no fabber built there, and the AI founded no base. The items
for factories, power, and Umbrellas stood above the extractors and had all the fabbers.

**Tested:** the same day, in 14 games each on seven systems. With the extractor item above
everything except emergency power, Harrow had 38.7 extractors at 510 seconds, against 28.0
before. The longest pause between two new bases fell from 142 to 72 seconds. It takes few
fabbers from other work, because only one or two spots are open at any time.

**An empty energy spot holds back new bases too, even when the AI does not want the energy**
(PA bug 2730). **`Read (source).`** Spots of both kinds [count
together](#when-the-ai-founds-a-new-base), so a base with one extractor and one empty energy
spot has half of its spots free. If the item for the energy building asks for a need of
energy, the spot stays empty until there is one. The spot also counts when only a later unit
of the army can build on it, by the rule under **Energy spots** above. The dev team confirmed
the cause on 2027-01-01. The release of that day (124756) counts the same way, but puts no
energy spots on generated planets.

**Tested:** on Steam's `labs` build 124763, on 2027-01-01, with stock's Absurd and the
Geothermal Plant, for 400 seconds. The last two rows need a mod that changes only who can
build the plant.

| Test planet with 40 places                 | Who can build the plant | Bases, in four games |
| ------------------------------------------ | ----------------------- | -------------------- |
| One metal spot at each                     | As shipped              | 14 to 17             |
| One metal spot and one energy spot at each | As shipped              | 7 to 9               |
| The same                                   | No unit                 | 16 or 17             |
| The same                                   | Only an orbital fabber  | 4                    |

**The spot counts as taken as soon as a fabber has the job,** before it gets there, and the
unfinished building counts too. If the fabber is lost before it starts, the spot is empty again.
**`Read (source).`** So an item that passes soon keeps the wait short. **Tested:** in 12 games with
the stock files, the AI founded 3 to 9 more bases while the plant was being built.

**How much it costs on generated planets.** **Tested:** on the same build and day, with stock's
Absurd on 11 planets of the stock systems, each with one or two energy spots. On seven of them, no
base had an energy spot within 400 seconds. On the other four, with the stock files, the spot was
empty for 21 seconds on average, counted from about 50 seconds on. Bases per game on those four:

| Geothermal Plant                                  | Games | At 200 s | At 300 s | At 400 s |
| ------------------------------------------------- | ----- | -------- | -------- | -------- |
| As shipped                                        | 36    | 6.6      | 9.5      | 14.0     |
| It costs 10 metal                                 | 28    | 7.6      | 11.1     | 15.3     |
| It costs 10 metal and makes nothing               | 20    | 7.2      | 10.2     | 13.9     |
| Only an orbital fabber can build it               | 28    | 6.7      | 8.5      | 9.5      |
| As shipped, with one more condition group (below) | 36    | 6.3      | 8.8      | 13.3     |

- **A spot that stays empty costs about four bases at 400 seconds** (the fourth row against the
  third, standard error 0.7). On one of the planets the AI stopped at five bases, against 14. So
  avoid an item for the energy building that can fail for minutes.
- **The metal for the plant slows the AI too.** With a plant for 10 metal it had 1.6 more bases at
  300 seconds (the second row against the first, standard error 0.5). The shipped plant costs 1,000.
  Whether it pays to build on each spot as soon as it is open was not tried.
- **A condition group for bases whose only open spots are energy spots gave nothing measurable.** It
  had `DesireMetal`, `CanFindEnergySpotToBuild`, and `BaseHasEmptyMetalSpotForBasic` with `boolean`
  false. The spot was not empty for less time with it, probably because another group of the item
  had mostly passed first. For an AI that seldom wants energy it may help, which was not tried.

An AI that can't build the plant at all is no fair measure of the wait. It also had more bases on the
seven planets where no base had an energy spot: 1.4 more at 400 seconds, standard error 0.4. The
cause is not known.

**What counts the planet's spots instead.** Energy spots count here as metal spots do, by
the rule under **Energy spots** above. From build 124761 a planet's metal adds nothing to
its value for an army that can't build on it (**Reported (dev team), 2026-12-26**). The
start location, scouting, the landing site on another planet, the search for where to
found a base, a planet's value, and the checks of whether the AI has intel on the whole
planet count the planet's metal spots, not a base's list. The start location, the planet's
value and the whole-planet intel checks count again at each call (2026-12-19).
`AloneOnPlanet` keeps one yes, though, from before any spot was counted: its note in [the
vocabulary](engine-vocabulary.md#build-condition-types) says on which planets
(2026-12-26). Scouting, the landing site and the search for where to found a base use a
count of the spots at each intel point that is taken once, at the AI's first update, and
never again; the search for a resource expansion skips a point whose count is zero. The
AI's update does not wait for units, and the sim runs from the start of landing. The dev
team inferred, and did not trace, that the first update therefore comes during the landing
phase, that the army has no unit yet at that update, and that it is not marked defeated
then. The source of build 124762 allows for an update before the AI has a Commander, but
does not settle when the first one comes.

### When the AI founds a new base

**`Read (source).`** The rule is the same in builds 124756 and 124762, apart from [which
spots count](#a-bases-metal-and-energy-spots). It was not run as a whole, but the games
above fit it. The AI judges each planet once a second, if it has a base there that is not
Inactive, and a fabber or a Commander, orbital fabbers included. `UnableToExpand` is the
test of the outcome. The usable bases are the Active ones, and the main base whatever its
status.

**It wants a base for space** unless one usable base is not short of space and can hold a
factory. "Can hold a factory" is true once the army has a factory on the planet, finished
or not. Without one, the base must be able to take one of the four basic factories, as
above. On a gas giant that part is not asked.

**A base is short of space as soon as one of its lists of sites has a quarter or less of its
sites free.** There is [one list for each footprint, `buffer`, and layer](#7-placement) that
an item or a check has asked for there. A list with no possible site does not count, nor one
that has not been scanned yet. Two lists are always there: clear areas of 60 by 60 for the
base's rally points, on land and in deep water. So a base that is filling up is soon short
of space by this measure, although small buildings still fit. In the same way, one item with
a large footprint or a large `buffer` can make the AI found bases. Once a crowded base has
no free area on land for a rally point, and no other base has one either,
`CanDeployLandFromBase` is false until one is free (dev team, 2026-12-30, PA bug 2623). That
holds from when the AI knows a place to attack, and on a mirrored map from the start.
Before that, the condition is true on any other planet with land.

**It wants a base for spots** unless one usable base has at least half of its kept spots
free, metal and energy counted together ([also when it has no use for the
energy](#a-bases-metal-and-energy-spots)). This is not asked on a gas giant, or on a planet
with no spot that counts.

**While `NoWhereToRun` is true,** it wants space always, and spots wherever the planet has
some that count.

**Then it waits.** `per_expansion_delay` counts the seconds in which a base is wanted.
They add up over separate spells, and start again after a base is founded this way. After
that the AI looks for a place each second until it finds one. No other personality field
has a part in this.

**Where it founds the base.** The candidates are the planet's intel points, a fixed grid
spread over the planet that the AI also scouts by. Their spacing is the base radius: the
planet's circumference times 0.0325, held between 100 and 200. The AI leaves out a point:

- that is less than one base radius from any of its bases, of any status;
- where the remembered enemy `AntiSurface` and `AntiAir` threat is more than the allied
  one;
- with no spot that counts within one base radius, if spots are all that it wants.

The rest get a score, and the lowest wins. It is three quarters of the distance to the
nearest own base, and one quarter of the distance to the main base. Up to 200 is added for
a point close to a known enemy base. If it wants spots, 35 is taken off for each spot at
the point. Three things follow:

- **A rich place far away can be passed over.** The AI compares a point's distance with
  one and a half times the best score so far, before it takes the spots off.
- **The order of the grid can decide.** Once the best score is under two thirds of the
  base radius, every later point is passed over, because none can be closer than one base
  radius. That comes early when the AI wants spots: with a base radius of 150, a point
  just outside the main base with two spots scores 80.
- **Nothing here asks whether the place has room, is under water, or can be reached**
  (PA bug 2711). **Tested:** on Steam's `labs` build 124763, on 2026-12-31, with four bot
  fabbers on Headwind and a long `per_expansion_delay`, two games each. With free metal only on
  dry land, the first new extractor stood at 207 seconds. With more metal under deep water
  nearby, it stood at 684. Without a delay the difference was 4 seconds. An aircraft fabber on
  the planet avoids it, because it can reach both.

**A new unit can found a base too.** One that is more than two base radii from every base
of its AI gets a base with no wait. The place comes from the same search as a base for
space, measured from the unit. Three quarters of the score is still the distance to the
nearest base that the AI has, so the new base need not be near the unit. A new unit within
two base radii of an Inactive base sets that base back to Active.

### Which item a factory builds

**Tested:** on Steam's `labs` build 124750, on 2026-12-10, with one Unit Cannon. It
built only from the passing items of the highest priority, and went down to a lower item
only when it could not build the unit. In three AI-only skirmishes on Lock, Q-Silver at
economy 5 against an Idle AI, a Unit Cannon made with `create_unit` for Q-Silver was
watched through its `build_target` for 100 to 175 seconds. Its items for the Slammer and
the Stitch share one priority, and those for the Ant, Dox and Spark share a lower one.
Every condition on them passes at all times, except the Stitch's ratio test.

| Game                                                                                        | What the Unit Cannon built           |
| ------------------------------------------------------------------------------------------- | ------------------------------------ |
| Unchanged                                                                                   | 14 Slammers and 2 Stitches           |
| The Slammer disabled in Community Mods' unit restrictions                                   | 6 Sparks, 5 Dox, 4 Ants and 1 Stitch |
| The Slammer still disabled, and `AdvancedAssaultBot` set to a `spec_id` that does not exist | 7 Dox, 5 Ants, 3 Sparks and 1 Stitch |

- **An item whose unit the factory cannot build is passed over, with a log line.**
  Community Mods leaves a disabled unit out of the `unit_list.json` it gives the server,
  so the Unit Cannon could not build the Slammer. The server logged
  `FactoryManager: Attempted to order a factory [<factory spec>] to build [<unit spec>], which it is not able to do.`
  as an `ERROR` 17 times across the 16 builds. 15 of the builds came from the lower items,
  and 1 was a Stitch.
- **An item whose spec does not load is not built, and that log line does not appear for
  it.** In the third game the unit map gave the Slammer's path plus `.player`, a file that
  does not exist, and the Slammer was still disabled. The server logged
  `Error opening struct UnitSpec spec "<path>", file failed to load` once, as the map
  loaded. The cannon's `build_target` never showed a Slammer, and the log has no such line
  for the Slammer under either path. The second game's 17 were all for its plain path.
- **A `builders` key offers the item to every unit it matches.** That includes a unit that
  cannot build the item, and one that builds nothing at all: each such unit gets the log
  line above. Seen on the labs build 124750 on 2026-12-10, issue #373, in AI-only
  skirmishes on Piratical at economy 5. Probe items at priority 1000 named
  `AnyAdvancedFactory`, `AnyLegionFactoryAdvanced` or `AnyExilesAdvancedFactory` as their
  only builder, before those keys left out everything but the advanced factories of a
  planet. The line was logged for the Halley, the Diplomat, the Exiles Halley, the Atropa,
  the Lamya, the Strategic Missile Launcher, and the nuke and anti-nuke launchers. An
  Orbital Factory and a Unit Cannon made with `create_unit` built nothing but probe items:
  47 Hermes and 36 Skitters. With the keys narrowed, the lines named only advanced air,
  bot, and naval factories, so the log lists a key's members.

**`Read (source).`** Every factory, launcher, and Unit Cannon picks its item in this
way. Among the items that name it and that pass, the highest priority wins, and items of
equal priority have equal chances. For an item whose unit the factory can't build, it
writes the line above and goes on to the next item in the same pass, before it reads the
item's count and conditions. So the line is a note about the data, not an order that
failed, and it costs the factory no time. The games of PR #358 fit: a Q-Gold army's
advanced air factories built no Kestrel, Basilisk or Gargoyle from entries one priority
below others that passed whenever they did (for the Basilisk, while no Basilisk
existed).

### How a platoon template is filled

**`Read (source).`** All of this section. A template has one key, `units`: a list of rows.
A row has these keys:

| Key          | If missing            | What it does                                                                                                              |
| ------------ | --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `unit_types` | always write it       | Which units the row takes.                                                                                                |
| `squad`      | `General`             | The squad that they join. A name that the engine does not know is `General` too.                                          |
| `max_count`  | 0                     | The most units that the row takes. A negative number means no limit.                                                      |
| `min_count`  | the row's `max_count` | The fewest units that the row needs. A negative number is read as 0, and one above a positive `max_count` as `max_count`. |
| `percent`    | 0                     | Extra units, as a part of the platoon: 0.25 is 25%.                                                                       |

- **Without `min_count`, a row needs its full `max_count`.** A row with only
  `"max_count": 10` forms nothing until ten such units are free. Write `"min_count": 0`
  for an optional row.
- **Every row must get its minimum, or no platoon forms.** There is no part platoon: the
  units stay in the pool, and the entry tries again at the next update.
- **Rows are filled in file order,** each with the units that have been in the pool
  longest, and a unit goes to the first row that takes it. So put narrow rows before wide
  ones.
- **A row without `max_count` and `percent` adds nothing and still uses up its units.**
  The rows below it don't get them. Remove such a row, or give it a count.
- **Rows with `percent` are filled last,** from what the others left. The engine
  multiplies the number of units that the other rows gave by `percent`, rounds up, and
  takes that many. If fewer are free, it takes those, unless they are fewer than the row's
  `min_count`. A row with both a count and a percent takes both.
- **A template with only `percent` rows never forms,** because there is nothing to take a
  part of.
- **A platoon takes nothing more from the pool once it has formed.** It grows only when it
  [merges](#when-platoons-merge).
- **Two files with the same template name:** the first that loads wins whole. The rows are
  not joined.
- **A `to_build` that names no template** never forms a platoon, and the log has no line
  for it.

Platoon entries are tried ten times a second on each planet, highest `priority` first.
Each forms at most one platoon in an update. An entry without `instance_count` never forms
one, and a negative `instance_count` has no limit.

**An entry can go on forming platoons when its units are gone. `Read (source).`** A new
platoon takes its units out of the pool, but `UnitPoolCount` and the attack tests keep
their last result [for up to two seconds](#how-conditions-are-evaluated). In that time the
entry can form one more platoon at each update, from whatever is left, if that is enough
for the template and its other conditions still pass. So where every row is optional, and
one row takes a support unit by `max_count`, a support unit that is left can become a
platoon of its own. Three things stop that: a `min_count` of 1 or more in a row that every
platoon needs, a `percent` in place of the support row's `max_count`, and an
`instance_count` of 1.

**Tested (build 124763, headless, 2027-01-01):** two teleport entries asked for five units
in the pool, and did not count Wards. Every row of their templates was optional, and one
row took a single Ward. No other row took any. Ten Ants and four Wards were in the pool.

- **The entry with no limit** formed three platoons within two seconds: one with the ten
  Ants and a Ward, and two with one Ward each. The fourth Ward stayed. Another condition
  set that pace: after each platoon, `OtherPlanetNeedsLandUnitAssistance` was false until
  the other planet asked again. Without such a condition there can be a platoon at every
  update.
- **The entry with an `instance_count` of 1** sent the ten Ants and one Ward. The other
  three stayed.

### Units that cannot travel together

**`Read (source).`** All of this section, and none of it was seen in a game. A group needs
one way of moving that all its units share, and the engine takes it from `navigation.type`
in their specs. Without one the AI finds no place for the group to attack. The
`CanAttackWithPoolUnits` tests then fail, a `LandAttack` platoon that has formed goes back
to the pool within seconds, and a Unit Cannon with such a load never fires. These go
together:

| Type                    | Goes with                 | The group then moves as |
| ----------------------- | ------------------------- | ----------------------- |
| `land-small`            | `amphibious`, `hover`     | `land-small`            |
| `amphibious`            | `amphibious-large`        | `amphibious-large`      |
| `hover`                 | `hover-large`             | `hover-large`           |
| `hover`, `water-hover`  | `deepwater`, `underwater` | the ship or submarine   |
| `deepwater`             | `underwater`              | `deepwater`             |
| Aircraft, orbital units | everything                | the other unit          |

No other two different types go together. Three things follow:

- **The big units need templates of their own.** In stock 124762 the Atlas (`titan_bot`)
  and the Manhattan (`tank_nuke`) are `amphibious-large`, and the Ares (`titan_vehicle`)
  is `hover-large`. None of them goes with `land-small` tanks and bots.
- **The order can matter.** The engine combines the units one by one, in the order of the
  pool. `amphibious` and `hover` units don't go together, but with a `land-small` unit
  before them they do, as the group is then `land-small` already.
- **A unit with no `navigation` stops its whole group,** as a unit that can't move does.

### When platoons merge

**`Read (source).`** All of this section. Two platoons on one planet with the same task
join when they are within 65 of each other. That holds for `LandAttack`, `BomberAttack`,
`FighterAttack`, `NavalAttack`, `OrbitalFighterAttack`, and `OrbitalLaserAttack`. `Nuke`
and `UnitCannon` platoons join from anywhere on the planet. An attack platoon looks for a
partner while it travels or picks a place, never in a fight, and as a rule not in its
first minute.

- **The units keep their squads.** No `max_count` limits the result, and the two need not
  have the same template.
- **The entry of the platoon that was taken in is free again** for its `instance_count`.
- **Nothing checks that the two can travel together (PA bug 2657).** If [they
  can't](#units-that-cannot-travel-together), the joined platoon finds no place, and all
  of it goes back to the pool. An `amphibious` raid that joins a `land-small` platoon can
  no longer cross water.

So platoons that must stay apart need different tasks. Different templates or entries do
not keep them apart.

### The unit pool

**Reported (dev team).** The PA dev team's reading of the engine source, 2026-12-01, the
same in the public release and on `main`.

Each planet the AI holds has its own pool. Platoon builds draft from it, and
`UnitPoolCount` and the attack conditions count what is in it.

- **In.** A unit enters when it finishes building, whatever built it, or if the AI
  starts with it - but only if its type matches one of the AI's platoon templates, or it
  is a transport. A structure that matches a template does go in. Teleporters are kept
  out, and so is any unit type named as a builder in a fabber build item, which covers
  fabbers and Commanders. An item at `priority` 0 counts too, and a fabber or Commander
  that no fabber item names is not kept out (dev team, 2026-12-23).
- **A transport that is also a teleporter stays out. Tested** on build 124761, on
  2026-12-29, with Legion's Comet, which has both types. A script put two Comets and an
  orbital transport beside Harrow's Commander. `UnitPoolCount` never counted a Comet in 170 to
  470 seconds of checks, while an entry that asked for a transport in the pool passed. So no
  platoon can take a Comet anywhere: leave it out of the build lists.
- **Out.** A unit leaves when a platoon build drafts it, when a platoon borrows it as a
  transport, when a unit cannon fires it, or when it dies. And when a base is under
  threat, every mobile land and air unit that is not a scout is pulled out into
  threat-response platoons ([below](#the-base-threat-response)).
- **Back.** Only when its platoon disbands; ending a task is not enough. A borrowed
  transport is the exception: it goes straight back once it has unloaded. The attack
  tasks, threat response and the moves to other planets disband when they finish.
  Patrol, scout and orbital recon platoons never finish, so their units never come back.
  A nuke platoon finishes only once it is empty.
- **Transfers.** A unit sent to another planet lands in that planet's pool, so it can
  sit idle there if nothing on that planet drafts it.
- **An idle unit does not turn to fight** (PA bug 2100). It fires only at what its weapon
  can reach from the way it faces. **Tested:** on build 124763, on 2027-01-01, eight
  Grenadiers without orders each had one target in range, in eight directions. Their weapon
  turns 135 degrees to each side, and the same three targets lived in both of two games. A
  Dox, whose weapon turns all the way round, missed none.
- **Counting.** A unit still waiting to roll off a factory is not counted. A unit carried
  in a transport or loaded in a unit cannon is counted, but cannot be drafted.

Three ways a unit ends up in no pool and no platoon, for the rest of the game:

- **A teleport-to-planet platoon drops any unit that cannot teleport.** In the stock AI
  that is the anti-nuke launcher, which the land transfer templates can draft. The dev
  team has logged it.
- **A planet is destroyed.** Its pool and platoons go with it, and a unit that survives,
  such as one still on its way there, is never picked up again.
- **A task that ends without disbanding.** An artillery platoon holding anything but
  exactly one unit, or a unit-cannon platoon whose unit has no factory, ends at once
  with its units stuck. Stock templates avoid both.

**Template rows without `& Mobile`.** The pool takes a structure that matches a template
(above). Stock's `Orbital & Fighter` rows have no `& Mobile`. No stock unit is an immobile
`Orbital & Fighter`, but Bug Faction's orbital research stations and unlock units are. In
a game on 2026-08-30 the stock AI built and stationed Bug Faction's Chomper fighters, and
they never engaged. Bug Faction fixed it by adding `& Mobile` to the rows.
**`Inferred (behaviour).`** Such a row can draft a matching structure: the stations were
drafted into the fighters' platoons, and a platoon moves no faster than its slowest
member, which here cannot move. A group with a member that has no way of moving also
[finds no place to attack](#units-that-cannot-travel-together). A game in which one
template drafts a structure and a mobile unit, with the platoon's position sampled, would
settle it. Add `& Mobile` to every row that should take only units that move.

`Mobile` does not mean "can teleport". The Titans' land specs (`titan_bot`,
`titan_vehicle`) are `Mobile` and set `teleportable` to `null`, where their bases
(`base_bot`, `base_vehicle`) set it to `{}`. So a teleport-to-planet template that must
not draft a Titan needs `- Titan` as well.

**A build that needs few units can starve one that needs more.** Seen on build 124757, on
2026-12-24, with `debug` on, when Harrow, an AI under development, played Q-Uber on
Basilica. From 400 to 900 seconds a teleporter stood on both planets, and
`OtherPlanetCanReceiveLandUnitAssistance` was true at every check. The build that sends the
army across also asked for eight units in the pool. That was true in none of 4,600 checks,
though the army on the planet grew past 40, then 100. An attack build with a minimum of
three took the units as they came, and nothing crossed in the whole game. So a build that
should win units from another needs a higher priority, and a minimum that is no larger. A
count of the units on the planet, not in the pool, can say whether there is an army to
spare. The [base threat response](#the-base-threat-response) empties the pool too.

### The base threat response

**Reported (dev team), 2026-12-24,** from the code of build 124757, and checked against
the source of builds 124756 and 124762, which corrected some details. Not run.

- **It takes the whole pool.** Once a second, every land unit in the pool that is not a
  scout goes into one new platoon, and every such air unit into another. Nothing works out
  how many would be enough (PA bug 2709). The land units go if the enemy at the base has
  land or naval threat, and they can hurt surface targets. The air units go if they can hurt
  what is there.
- **Any base can call it,** when enemy `AntiSurface` is known inside its outer radius. A
  radar contact that the AI has never seen calls it too, and so does a fabber that can
  reclaim units ([damage types](#damage-types-and-marks)). Aircraft with no weapon against
  the ground, and scouts, don't once the AI has seen them. The AI gives two kinds of base
  up, and sends no help unless some is already on its way. Both have no teleporter. One
  has no factory and no metal or energy production. The other faces more than three times
  the `AntiSurface` of the structures there, the AI's and its allies', and more than that
  of everything allied there. The main base is an exception while every other base on the
  planet is Inactive, or there is none: a call that it made earlier stays, and units still
  go. Otherwise one of the others becomes the main base, and the old one is given up like
  any other.
- **The main base is served first, then the others by economy value.** At bases within two
  outer radii of the main base or the main economy base, those two included, the units go
  even if they are too weak to win. Farther away, they go only if they and the defence there
  match the enemy: `AntiSurface` against its `Land` plus `Naval`, and `AntiAir` against its
  `Air`. That compares damage a second with health, so they seldom match (PA bug 2664). Land
  units then go only to a base within two outer radii of the planet's land rally point. At
  every base, the main one too, they need a route from that rally point.
- **It can take platoons that are out on an attack.** When the pool is not enough, it adds
  `LandAttack`, `BomberAttack`, `FighterAttack`, and `NavalAttack` platoons within two outer
  radii of the base that have a route. It leaves out one whose `AntiSurface` or `AntiAir` is
  more than four times what is missing of that kind. So when no `AntiAir` is missing, a
  platoon with even one anti-air unit stays out, and the same goes for `AntiSurface` (PA bug
  2663). A land, bomber, or fighter platoon is left alone while it attacks or runs away, and
  can be taken before that and after it. A naval platoon can be taken at any time, out of a
  fight too. Such a platoon loses its task, and its units go to the pool afterwards, not
  back to the attack.
- **All the land units go into one platoon, whatever they are.** If [they can't travel
  together](#units-that-cannot-travel-together), as with an Atlas or an Ares among tanks,
  it goes to a base only if it already stands within 1.5 base radii of it. Otherwise it
  stands at the rally point, out of the pool, until the threat is gone.
- **It ends when the AI knows of no enemy `AntiSurface` inside the base's outer radius,**
  which it checks every 5 seconds, or every 30 while no base on the planet is active.
  Enemies in the [threat memory](#threat-memory) count, so a response can outlast the enemy
  by minutes. But the army gets orders only against enemies that the AI sees, has on radar,
  or holds as ghosts. A ghost whose structure was destroyed out of sight still counts as a
  threat, but gives no order. So the units wait at the base, out of the pool, until the AI
  sees the place again (PA bug 2665). Scouts end that sooner.
- **Then the units come back within seconds:** about 3 if the platoon was still on its
  way, and about 8 if it was at the base. It is ordered to the planet's rally point, and
  its units are in the pool while they are still walking. They can be taken again before
  they arrive.
- **It goes before the platoon builds, but it runs less often:** once a second, where the
  builds run in every update, ten a second. In the other nine updates a build can take
  what has just come into the pool.
- **Neither takes a unit before it has left its factory.** A platoon build and the
  response both skip a unit that still waits to roll off.

**Tested (build 124757, 2026-12-24):** three 15-minute games of Harrow, an AI under
development, against the stock Absurd AI, on Canyon, Haze, and Castle. Harrow had no land
attack build, so no other platoon could take these units.

- In 178 of the 201 readings with at least 20 land combat units on the planet, the pool
  held none or one of them. In between, the whole army was in the pool.
- In 155 of the readings `BaseThreatened` was false for the main base. In 135 of those the
  pool still held none or one. That fits a threat at another base, but no reading says
  which base it was.

**Tested (builds 124762 and 124763, 2026-12-31):** small scenes, three games for each of the
first three rows, and four for each of the others.

| Scene                                                       | Result                                        |
| ----------------------------------------------------------- | --------------------------------------------- |
| 60 Ants in the pool, one Dox near the main base             | All 60 left the pool, for 10 to 15 seconds    |
| A land attack that needs 40 in the pool, no enemy           | It left at 15 seconds                         |
| The same, with one Dox every 10 seconds                     | It left at 40 to 55 seconds                   |
| 20 Ants on their way to an attack, turrets at the main base | They were called back                         |
| The same with 19 Ants and one Spinner                       | They were not                                 |
| The same with 20 Ants at a base 628 away, one turret        | They were called back                         |
| The same, two turrets                                       | They were not                                 |
| A Pelter in reach of the base, destroyed out of sight       | Six Doxes left the pool until a scout came by |

So a land attack build that waits for many units in the pool can seldom pass once the enemy
raids, however large the army is. A count of the army on the planet, with `UnitCountOnPlanet`,
does not have that problem, but the platoon can still take only what is in the pool.

**Enemy ships near the main base can hold the whole land army at home. `Read (source).`**
This holds for the main economy base and bases near either too. The response goes for
naval threat there, even if the units are too weak to win, and it lasts for as long as a
ship's `AntiSurface` is known inside the outer radius. The platoon checks for a way to the
base, not to the enemy. At the base it is ordered to attack the known enemy with the most
`AntiSurface` that its weapons can hit, whether or not it can get there. So a ship that no
land unit can reach holds the army, and the platoon does not end early. At a base farther
away the units go only if they match the threat and have a route, so a fleet there need
not take them. Seen on build 124758, on 2026-12-28, in two games on Moment, Harrow against
Q-Uber, both with Exiles armies:

- In a game recorded with positions, Harrow had 9,800 metal of land units against 1,600 at
  505 seconds. They stood at home until the game was lost, with enemy ships within reach
  of a base in 90% of the readings.
- In a game with `debug` on, the land attack entries failed on `UnitPoolCount` in nearly
  every check. The units were not in the pool.

The readings do not say which of Harrow's bases the ships could reach, and neither game
rules out that enemy land or air units near a base did a part of it. In 863 games of the
same two sides, most of them on maps with water, Harrow scored 74 to 78% with at least
1.25 times the enemy's land army at 600 seconds when the enemy had fewer ships than Harrow
or hardly any. With the same lead on land it scored 39% when the enemy had up to twice as
many ships, and 16% beyond that. That is a link, and a side that loses at sea can be
losing for other reasons.

Warships of one's own that destroy that fleet should free the land army. No game here has
tried it. `PlanetHighestEnemyArmyThreatRatio` with `Naval` for both strings compares the
strongest enemy army's surface ships with one's own. To a side without any it gives 2 as
soon as the enemy has one, however large the enemy's fleet is, and 0 when neither has any.
Submarines do not count, because they score on `Sub` only.

**An army takes minutes to cross a planet.** Measured on build 124757, on 2026-12-25, in
seven recorded games of Harrow against Q-Uber on planets of radius 400 to 520, with a
reading every 10 to 27 seconds:

- **Land units that moved covered 6.5 to 8 a second at the median,** on both sides, though
  their specs say 10 for tanks and 14 to 20 for bots. A platoon travels as one group, and
  the way is longer than the straight line.
- **An enemy teleporter on the far side of the home planet,** 700 to 950 away, therefore has
  about two minutes before the army is there. Of 32 enemy teleporters on the planet of
  Harrow's Commander, one was reached by eight of its land units within a minute. It stood
  275 from the Commander.

### An army without scouts stays at home

`CanAttackWithPoolUnitsLand` looks at places with enemies on the layer, and the AI has to
know of them. An army that has seen nothing has nowhere to attack, however large it is.

**What the AI has seen must be worth an attack. `Read (source).`** Two rules decide what a
place is:

- **For every group, something of value must be there:** an enemy with `Economy`,
  `EconomyProduction`, `Nuke`, or `AntiNuke`, or a Commander. Fabbers, factories,
  extractors, power plants, radars, scouts, transports, and teleporters have `Economy`.
  Tanks, combat bots, warships, and turrets have none once the AI has seen them, so a
  place with only those is not attacked. There are two exceptions. A radar contact that
  the AI has never seen counts as a very small economy. And while the AI knows of no enemy
  economy on the whole planet, the health of armed units counts instead.
- **For ground groups, a structure or a Commander must be there too.**
  `CanAttackWithPoolUnitsLand` and the `LandAttack` task both ask for it. Enemy units in
  the field don't count, however many the AI has seen. So an army whose scouts have found
  no enemy base stays at home while raiders take its extractors, and an enemy with nothing
  left but mobile units is not attacked. The plain `CanAttackWithPoolUnits` does not have
  this rule.

**A group needs a weapon that can hit something there. `Read (source).`** The attack tests
and the attack tasks take the layers that the group's own weapons can hit, so a group of
only anti-air or anti-nuke units finds no place for a land attack. One unit with the right
weapon is enough for the whole group. In build 124747, any weapon with a range was enough.
Build 124755 has the new rule. **Tested (build 124763, headless, 2027-01-01):** one Ward, or
four, stayed in the pool with undefended enemy buildings in reach. With three Ants or three
Drifters beside them, Wards left with the group.

**An army that can't reach any known enemy does nothing. `Read (source).`** The attack
tests fail for it. A platoon that formed without such a test goes to the land rally point,
or without one to the main base, and disbands. The engine does not send ships, aircraft, a
transport, or a teleport in its place. Each needs an item of its own, and none of the
attack tests says that the way was the reason.

**Tested (build 124758, 2026-12-26):** Harrow, an AI under development, played the Bug
Faction against Q-Uber on Castle. Its only scout entry was for aircraft, and the Bugs' air
scout is `NoBuild`, so the army had no scout.

- The test passed on about 3% of its checks, though `EnemySurfacePresenceOnPlanet`, which
  counts units in the field, passed on nearly all of them. Up to 419 units stood at home
  while groups of two to five enemy units took the army's extractors.
- `neural_data_mod` at 1.5, 2, and 3 changed nothing.
- With two Runners, the Bugs' land scout, and no other change, the test passed on nearly
  every check. Before, Harrow had won 22% of 61 games on six maps. After, it won 83% of
  36 on the same maps.

So give every army a scout that its factories can build, and a second kind for a base
without room for that factory: on two island maps Harrow had no land factory, so no
Runner, and its fleet stayed at home in the same way until two fighters scouted for it.
When an army stays at home, look at its [scouts](#scout) first, then at the [base threat
response](#the-base-threat-response), then at [units that can't travel
together](#units-that-cannot-travel-together).

### `to_build` spans two namespaces

Which of the two it is follows from the list. In `platoon_builds`, `to_build` names a
**platoon template**, whatever the task. In `fabber_builds` and `factory_builds` it names
a **unit-map key**, for `AreaBuild` too. Nothing in the file says so.

### Items with no `to_build`

An item can omit `to_build` entirely and exist only to issue a task. An item that sends
fabbers to assist while the metal store is well filled is the clearest example. Its
`instance_count` follows from [how fabbers assist](#assisters), which also says why the item
must be the lowest of its builders. Its priority and its condition are made up for this
page and come from no AI:

```json
{
  "name": "Example Assist",
  "instance_count": -1,
  "priority": 5,
  "builders": ["AnyBasicFabber"],
  "build_conditions": [
    [{ "test_type": "MetalStorageFrac", "compare0": ">", "value0": 0.6 }]
  ],
  "task_type": "BuilderAssist"
}
```

### What a builder can carry out

**Reported (dev team).** The PA dev team's reading of the AI code, 2026-12-23, the same on
`main` and in a build with unit capture. It was not run in a game. Parts of the first
three points are from the review's own reading, marked `Read (source)`.

- **A fabber or Commander skips an item whose unit it can't build, and tries the next
  one.** The unit must be on the army's unit list and allowed by the builder's
  `buildable_types`. A [factory](#which-item-a-factory-builds) does the same. Each writes
  a line to the server log for an item that it passes over in this way (`Read (source)`).
- **`AreaBuild` is the exception for a fabber: the engine does not check the builder when
  it picks the item.** The build is refused afterwards, and the fabber picks the same item
  again at once (`Read (source)`), so it never reaches the items below. Name only builders
  that can build the target.
- **A Commander carries out only four kinds of item:** a normal build, `BuilderAssist`,
  `TransportToPlanet`, and `TeleportFabberToPlanet`. If its top item is of another kind,
  such as `AreaBuild`, it does nothing for that second, starts over, and does not reach
  the items below (`Read (source)`).
- **Each basic fabber can build only its own kind's advanced factory,** by the stock
  `buildable_types`: the bot fabber the advanced bot factory, and so on. No Commander
  that a player can pick can build one; the Avatar can. An item that no idle builder fits prints nothing, so an AI
  that has filled its fabber limit with one kind can wait for another kind's advanced
  factory with nothing in the log.
- **A Commander that no fabber item names gets no orders** from the behaviours that send
  it home and make it react to danger. They start only when a key in some fabber item's
  `builders` fits it, and then each Commander has its own.
- **A Commander leaves a planet only through a build item.** The stock AI has one,
  `Teleport Commander To Planet`. A faction needs one for its own Commander: TITANS'
  `Commander` key asks for `Custom58`, which no Legion, Exiles, or Bug Faction Commander
  has.

**Tested:** on Steam's `labs` build 124757, on 2026-12-24, for the first two points.
[Harrow](https://github.com/Quitch/Harrow-AI), an AI outside this repo, played an Idle AI
for four minutes on Canyon and on Haze. Two of the three versions had one more item at the
top of the fabber list: the advanced extractor, with bot fabbers as its builders, which
cannot build one, and one condition that always passes. In each game Harrow had six or
seven bot fabbers.

| The item's task | Lines logged for it | Extractors at the end | Energy plants at the end |
| --------------- | ------------------- | --------------------- | ------------------------ |
| No such item    | 0 and 0             | 13 and 16             | 6 and 5                  |
| No `task_type`  | 49 and 45           | 13 and 15             | 6 and 5                  |
| `AreaBuild`     | 0 and 0             | 4 and 4               | 3 and 3                  |

- **With no `task_type`, the builder goes on to the items below.** It does not skip the
  item silently: the server logs
  `FabberManager: Attempted to order a fabber [<fabber spec>] to build [<unit spec>], which it is not able to do.`
  each time. In earlier games of the same day it did the same for an advanced vehicle
  factory, with bot fabbers and with the Commander as the builder.
- **With `AreaBuild`, the builder stops, and the log has no line about it.** That it stops
  is read from the totals: the Commander and the other fabbers can have built those
  extractors. So a wrong builder on an `AreaBuild` item is the harder mistake to find. The
  same happens with a right builder and a building that needs no metal or energy spot
  ([below](#areabuild-and-the-advanced-extractor)).
- **`CanFindPlaceToBuild` does not catch it.** It passes for a unit that the builder
  cannot build.

**Tested:** the third point, on the same build and day. Harrow's factories were kept from
making fabbers, so that only the Commander could build. The item at the top of its list
was for the basic extractor, which a Commander can build. In every game the Commander
built a bot factory first. In repeats with `debug` on, the log has no check of the item
until that factory stood, to within a second. **`Read (source).`** The likely reason is
the [room check](#which-base-an-item-is-measured-against): a new base works out room for
the basic factories by itself, but for an extractor only after an item has asked. So only
the factory items can pass at the Commander's first pick, and it does not pick again until
that factory is finished. From then on:

- **With no `task_type`,** the Commander had built four extractors, a vehicle factory, and
  three energy plants by 130 seconds, on Canyon and on Haze.
- **With `AreaBuild`,** it had built nothing more by 130 seconds on either map. In the
  repeats, which ran for 60 seconds, the item passed at every check, about one a second.

**A fabber does not turn back when enemies appear on its way** (PA bug 2708). **`Read
(source).`** The AI weighs the known threat once, when it plans the route, and only for a site
more than 1.5 base radii away. After that the fabber goes on, whatever the AI sees. `AreaBuild`
and `BuilderAssist` weigh no threat on the way at all. An item's own [`threat`
rule](#the-threat-rule-and-canfindplacetobuild) is a separate check of the site, near or far,
when the site is picked. **Tested:** on Steam's `labs` build 124763, on 2026-12-31, with four
bot fabbers and free metal 474 away, three games each:

- Three laser towers that stood there before the fabbers left cost no fabber. The AI founded
  one base fewer, and built nothing there.
- The same towers, put there at 45 seconds, when the fabbers were on their way and the AI could
  see the place, killed three of the four.

In Queller's data, no item gives a Commander any other kind. Every builder on an
`AreaBuild` item can build the target, except three [Bug
Faction](factions.md#4-bug-faction) units:

- `AnyBugFabberBasic` takes in the Forager and the Cheap Forager, which cannot build
  anything. No tier builds either.
- `AnyBugFabberAdvanced` takes in the landed Bug Orbital Fab, which cannot build the
  advanced extractor. An orbital fab lands with a weapon that is set to `manual_fire`.

### When a Commander drops its build

**Reported (dev team), 2026-12-27,** in two answers from the code of build 124758; the first
says that `main` works the same. Two checks, each made about once a second, can make a
Commander drop the structure that it is building.

| Check  | It drops the build when                                                                                                                                                                                                                                              | Then it                                                                              |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Fight  | The enemy threat near the rally point of the main economy base is 400 or more and below half of the Commander's own `Land`, and the Commander is near that base, above 50% health, and has charged its Uber Cannon at least once.                                    | Attacks. If it finds nothing that it can attack, it goes straight on to a new build. |
| Danger | The enemy `Land` and `Naval` near the Commander is half of its own `Land` or more, or its health is at 45% or less with any of that threat near, or at 35% or less in any case. The AI must also have a factory or another fabber on the planet, not an orbital one. | Moves back to the base, and picks no new build meanwhile.                            |

- **Half of its own `Land` is 6250 for a stock Commander,** which has 12,500 health ([what
  reads reach](#what-reads-reach)). `Read (source).`
- **A Commander that is alone on the planet goes on building at any health,** by the last
  rule for Danger. `Read (source).`
- **In a fight it prefers, in this order:** fabbers on the ground, a Commander, other
  units that don't fly, and structures but walls. It is a preference, as [for orbital
  units](#orbital-units-sent-to-another-planet): a unit of a better class takes the place
  of the current choice only if it is nearer too, so a near tank can come before a farther
  fabber. It looks again every 5 seconds, and stops when nothing is left or when it is
  more than 1.2 outer radii from the base. `Read (source).`
- **It fires its Uber Cannon at anything in range with `Land` or `Naval` value,** an unarmed
  fabber or scout too, when it is idle or fighting. It never captures or reclaims a unit
  (dev team, 2026-12-30, PA bug 2622).
- **400 is very little.** It adds up every influence type of every known enemy unit within the
  radius, so health, damage, and economy, and then `Land` a second time. That second part also
  counts land units outside the radius whose weapons [reach](#what-reads-reach) into it. An
  advanced extractor counts too, and the Commander can't pick it as a target.
- **"Near" is a radius of 141 to 283,** by the size of the planet.
- **The enemy can be long gone.** Both checks read the [threat memory](#threat-memory),
  which keeps a mobile unit that the AI has lost sight of for up to five minutes, at the
  last place where the AI had it.
- **Nobody finishes the structure.** The AI forgets it. The fabbers that helped were assisting
  the Commander, so they stop too. Nothing in the AI looks for its own part-built structures,
  and a new order always starts a new one.
- **Neither check reads the base's status or `enable_commander_danger_responses`.**
- **A condition can prevent a start, but not a drop after it.** `BaseThreatened` reads only
  `AntiSurface`, so it misses aircraft with no weapon against the ground. `BaseThreat` reads
  one type in each condition, so several in one group come closer, but none can add types
  together. The dev team's starting point is `Land` below 200 and `Air` below 200. By the
  logged values of build 124743, that alone still passes with one bomber, one Boom, or two
  Grenadiers near, each enough for Fight. `BaseThreatened` is true for all three, so the two
  tests belong beside it, not in its place. Four games showed no gain from them (see below).

The drop is PA bug 1782, and the structure that nobody finishes is PA bug 1500.

**In TITANS, one basic tank is enough for Fight, and so are two fighters or one advanced
extractor.** By the [scoring rules](#what-the-influence-types-score) and the TITANS specs of
build 124758, a tank (`tank_light_laser`) counts 546, a fighter counts 200, and an advanced
extractor counts 716. The dev team gets the same figures (2026-12-27).

**Tested:** on Steam's `labs` build 124758, on 2026-12-27, in four games of four stock Absurd
AIs on Solitude, 900 seconds each, with no mods. The Commanders finished 37 Advanced Metal
Extractors and lost 39 part-built ones. A 40th was left and still decaying at the end.

- **Most were left, not shot.** 36 of the 39 had no damage when the builders stopped, and then
  decayed. No unit came back to any of the 39.
- **The next one starts on the same spot.** The same army started another there after 35 of the
  39, and in 20 of those the first was still standing.
- **`BaseThreatened` cuts it by almost half.** With the test at `false` on that item, in eight
  more games on the same map, from a server mod that changed only that item, the Commanders
  finished 77 and left 44 part-built, counting those still decaying at the end. That is 5.5 a
  game, against 10 without the test.
- **`BaseThreat` beside it made no difference that we could see.** With `Land` below 200 and
  `Air` below 200 added after `BaseThreatened`, in four games the Commanders finished 44 and
  left 23, or 5.8 a game. The two tests refused the item at 10 checks, and `BaseThreatened` at
  about 209. A few more or fewer a game would not show in so few games.
- **`Inferred (behaviour)`: at least 11 of the 39 were Fight.** The server log does not say
  which check acted. In all 39, the Commander had 96% health or more, so neither health rule of
  Danger did. In 11, it had a new build target within 2 seconds and had moved 4 units at most,
  which fits Fight with nothing to attack. The other 28 can be Fight, or Danger at 6250.
- **`enable_commander_danger_responses` changes nothing here.** In three Galactic War battles
  on the same day, with that key `false` for every AI, Commanders still left 18 of them, at 89%
  health or more.

### `AreaBuild` and the advanced extractor

**Reported (dev team), 2026-12-24,** read from the code of build 124757 and not run.
`AreaBuild` is for buildings that need a metal or energy spot. With any other building the
task ends at once, builds nothing, and logs nothing.

|                       | No `task_type`                                            | `AreaBuild`                                   |
| --------------------- | --------------------------------------------------------- | --------------------------------------------- |
| Spots per task        | one, the nearest that the fabber can reach                | every open spot of the base that it can reach |
| Route                 | asked for a spot more than 1.5 base radii from the fabber | none: the orders go straight to the fabber    |
| The fabber is free    | after one building                                        | after the whole list                          |
| Income it counts with | one building's                                            | the whole list's at once                      |

Both use one fabber, and both use the same test for an open spot that it can reach.
**`Read (source).`** The route is one plain move that avoids no threat, because a spot is
always inside one of the AI's own bases. Its only effect is that the exact middle of the
spot must be reachable. `AreaBuild` takes the spots in the order of the base's own list,
which is not nearest first. An advanced extractor may replace the AI's own basic one with
either, because its spec names it in `replaceable_units`.

**An advanced extractor item with no `task_type` can stall on ground fabbers.** The search
for a spot asks whether the fabber can get close enough to build there, so a spot that
holds the AI's own basic extractor passes, and so do the item's conditions. If the spot is
more than 1.5 base radii from the fabber, the task then asks for a route to the exact
middle of the spot. The basic extractor stands there and blocks the ground, so there is no
such route. The task gives up with no log line, the item passes again, and the fabber
picks the same spot again. A nearer spot needs no route and gets its extractor. The dev
team worked this out from the code and said that flying fabbers should not stall, which
the games below agree with. Two ways round it are `AreaBuild` and flying builders. The dev
team calls the stall a bug (PA bug 2403).

**`Read (source).`** The cause is not special to a spot with an extractor on it. The task
gives up for any site more than 1.5 base radii from the fabber whose exact middle the
fabber can't stand on, though it could build there from the edge. Metal in water close to
the shore is such a site for a land fabber, and a spot on land is one for a ship.
`AreaBuild` avoids it for every building that needs a spot, because it does not ask for
the route. Only the case of the advanced extractor has been tested.

**Tested:** on Steam's `labs` build 124757, on 2026-12-24, in eight 15-minute games of
[Harrow](https://github.com/Quitch/Harrow-AI) against an Idle AI at economy 2. Harrow
had three ground and three flying advanced fabbers, and one kind or the other as the
builders of its `AdvancedMetalExtractor` item. A second item for the Commander, with no
`task_type`, was the same in all eight, and its extractors are in the counts.

| Builders, and the item's `task_type` | Advanced extractors (Canyon, Haze) | Times its conditions passed (Canyon, Haze) |
| ------------------------------------ | ---------------------------------- | ------------------------------------------ |
| Ground, none                         | 9 and 9                            | 1,240 and 655                              |
| Flying, none                         | 23 and 11                          | 33 and 13                                  |
| Ground, `AreaBuild`                  | 16 and 16                          | 11 and 15                                  |
| Flying, `AreaBuild`                  | 19 and 13                          | 16 and 12                                  |

- **Placement rules do not matter.** In five earlier games on Canyon, on 2026-12-23, the
  item with no `task_type` passed 4,200 to 5,700 times and gave 6 to 9 extractors, also
  without placement rules, with `buffer` 0, or without a `threat` rule. With `AreaBuild`
  it passed 18 times and gave 21.
- **On another building it does nothing.** A radar item with `AreaBuild` passed 662 times
  in one game. No radar was built, and the log had no line about it. An advanced vehicle
  factory at the top of the list also stopped its builders, but they could not build one.
- **An item for a Commander must have no `task_type`,** because a Commander cannot carry
  out `AreaBuild` ([above](#what-a-builder-can-carry-out)).

### Settling another planet

The shipped AI data gets a land fabber to another planet in two ways. A transport carries
it, with `TransportToPlanet` ([where a unit from another planet
lands](#which-base-an-item-is-measured-against)). Or it uses a teleporter, which takes
five steps: a launch pad, an orbital fabber, `OrbitalFabberMoveToPlanet`, a teleporter at
each end, and `TeleportFabberToPlanet`. No single condition fits every step of the second
way. A Unit Cannon is no third way: an AI can't use one to settle an empty planet, so
don't give a Unit Cannon land fabbers (`Read (source)`).

**Tested:** on Steam's `labs` build 124757, on 2026-12-24, with probes in four games of
Harrow: two on Basilica against an Idle AI, and one each on Basilica and Experiencia
against Q-Platinum. Each map has three planets. The results are those of the AI's home
planet:

| Step                                                         | `PlanetWithoutPresence` | `PresenceOnOtherPlanet` | `PlanetWithoutFabberWithTeleporter` |
| ------------------------------------------------------------ | ----------------------- | ----------------------- | ----------------------------------- |
| A launch pad stands, and nothing has left                    | true                    | false                   | false                               |
| An orbital fabber is on its way, or there with no teleporter | true                    | true                    | false                               |
| It has finished a teleporter, and stays beside it            | true                    | true                    | true                                |
| A land fabber is on its way to, or on, each other planet     | false                   | true                    | false                               |

- **`PresenceOnOtherPlanet` passes from the moment that the orbital fabber sets off,** as
  the move founds the base there before the fabber arrives. So it can start the teleporter
  at home while the other one is not built yet.
- **An orbital fabber counts for neither `PlanetWithoutPresence` nor
  `PlanetWithoutFabberWithTeleporter`.** One parked beside the new teleporter does not
  keep land fabbers from following. In one of the games no item sent them, and the third
  row held until the game was stopped. The two tests with `OrGasGiant` in their names are
  different: by the dev team's reference, an orbital fabber does hold a planet for them.
- **`PlanetWithoutFabberWithTeleporter` true means that a teleporter stands on another
  planet and no land fabber is there or on its way.** False does not mean that there is
  no teleporter: it also goes false when a fabber sets off, or when a transport has
  brought one first. So true is a good reason to build the home teleporter, as the stock item
  `Teleporter - Other Planet Needs Fabber` does, but false is no reason against one. A
  `UnitCount` of `Teleporter` counts finished ones on every planet, the home planet's
  included, and does not say where they are.

**`TeleportFabberToPlanet` takes a fabber that cannot use a teleporter.** Seen on the same
build and day, with `debug` on, in games of Harrow against Q-Uber on Basilica, Hemlock,
and EVAK. The item passed all its tests, an air fabber took it, and the log said
`PlatoonTeleportFabberToPlanetTask: Un-teleportable unit found.` This happened one to
three times a game, always at once after the pass. Nothing crossed, and the item was free
again a few seconds later. By the unit specs, only the base bot, the base vehicle, the
Commander, the Colonel, and the Kaiju set `teleportable`, so no aircraft can cross. So
name builders whose types include `Land`.

#### Which planet, and which test fits which task

**`Read (source).`** All of this part. The tasks pick a planet with the same search as the
`...WithoutPresence` tests, but each with its own rules. An item whose test and task have
different rules can pass and find no planet, or go to one that the test did not mean:

| Task                            | Same rules as                         |
| ------------------------------- | ------------------------------------- |
| `TransportToPlanet`             | `PlanetWithoutPresence`               |
| `TransportToSafePlanet`         | `SafePlanetWithoutPresence`           |
| `OrbitalFabberMoveToPlanet`     | `PlanetOrGasGiantWithoutPresence`     |
| `OrbitalFabberMoveToSafePlanet` | `SafePlanetOrGasGiantWithoutPresence` |
| `TeleportFabberToPlanet`        | `PlanetWithoutFabberWithTeleporter`   |

- **`TeleportFabberToPlanet` is a little stricter than its test.** It also skips a planet
  that is on a collision course, is the target of a planet or a planet weapon, or has a
  Ragnarok of the AI's on it. Another army's is [always visible](#threat-memory), so the
  AI does not learn of it.
- **For a Commander, two tasks have other rules.** With `TransportToPlanet` and
  `TeleportFabberToPlanet` it also takes a planet that the AI already holds, at half its
  score, and skips one that is probably overrun. That last rule [hardly ever
  applies](engine-vocabulary.md#build-condition-types) (PA bug 2656): see the note on
  `SafePlanetWithoutPresence`.
- **The planet with the highest score wins.** It starts at 1000 and loses the known enemy
  `AntiOrbital` there, and the known enemy `AntiSurface` too if it has ground. It also
  loses 50 for each engine that it needs to move, in a system with more than two planets.
  So the first trip can go to the enemy's home, as long as nothing there is known. On build
  124761, on 2026-12-31, in recorded games on Zaphod, Gaf, Annihilator, and Piratical
  System, 26 of Harrow's 27 first trips did, and 21 of 27 of Q-Uber's.
  If the AI knows of an army there that is not an ally it loses up to about 60 more: 2 for
  each second since the AI's last check for full intel, and that check comes at least
  every 30 seconds (`Read (source)`). Metal, size, and distance play no part.
- **Where a unit lands without a main base there:** at a place with no known enemy
  anti-orbital weapon within a base radius. A place gains 50 for each metal or energy spot
  that the AI can use, and loses the enemy's lead in `AntiSurface` and `AntiAir`. The AI
  takes one of the best at random. If every place has such a weapon near, neither an
  orbital fabber nor a transport goes.
- **`instance_count` counts for each planet,** and a unit that goes to another planet
  takes its count with it: at departure for `OrbitalFabberMoveToPlanet`,
  `TransportToPlanet`, `TransferReconToPlanet`, and `TransferOrbitalToPlanet`, and on
  arrival for `TeleportFabberToPlanet`. So an item with `instance_count` 1 can send the
  next unit as soon as the first has set off. For one limit over the whole system, use
  `shared_instance_count` with `cross_planet_shared_count`.

**Send one orbital fabber at a time, or the later ones stay at home. Tested:** on Steam's
`labs` build 124761, on 2026-12-30, on Annihilator System, which has two planets. A script
put three orbital fabbers over the Commander of Harrow, whose item asked for
`PlanetWithoutPresence`. In five games all three took the task in the same tick, and all
three left. In eight they took it in different ticks, from one tick to 30 seconds apart, and
only one left. The others stood in orbit at home until the game ended, up to 1,300 seconds in
a recorded game. The task with `Safe` in its name did the same.

- **Whole games show the same.** Of six orbital fabbers that took the task within 2.4
  seconds, none left. A second one also stayed when the first had gone to a third planet.
- **`Inferred`: the planet is taken once the first one is under way.** The task looks for a
  planet by the rules of `PlanetOrGasGiantWithoutPresence`, for which an orbital fabber counts.
  So the next one finds no planet, and [a move that finds none strands its
  fabber](#which-base-an-item-is-measured-against). Three things speak against it, or are
  left open: the six, the one with a third planet, and the count. The ones that stayed went
  on using up the item's `instance_count`, which a move that fails at the start should not do
  for this task.
- **`PlanetWithoutPresence` does not prevent it,** because an orbital fabber never counts for
  it. Ask for `PlanetOrGasGiantWithoutPresence` or its `Safe` twin, and also that
  `UnitCountInCelestialTransit` finds no orbital fabber. Neither is enough alone: the transit
  count ends when the first one arrives, and the presence test passes while a third planet is
  free.
- **Helpers do not go along.** With `min_num_assisters` 2, the builder left and its two
  helpers stayed (one game).

What each task takes, and when it gives up:

| Task                        | Units                                           | When it gives up                                                                                                                                                 |
| --------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OrbitalFabberMoveToPlanet` | any fabber                                      | As it starts, without a planet or a landing place. Never after that.                                                                                             |
| `TransportToPlanet`         | one, which a transport can carry                | As it starts, without a planet, a landing place, or an empty `Orbital & Transport & Interplanetary` unit in the pool. It waits without limit to load and unload. |
| `TeleportFabberToPlanet`    | one, `teleportable`                             | When either teleporter is lost, or after 20 seconds of standing still once the link is open. It waits for the link without limit.                                |
| `TeleportLandToPlanet`      | any; those that can't use a teleporter are lost | When either teleporter is missing or lost, or after 20 seconds in which nobody crosses or moves once the link is open. It waits for the link without limit.      |
| `TransferOrbitalToPlanet`   | any number                                      | As it starts, without a request or a main base there.                                                                                                            |
| `TransferReconToPlanet`     | one, `Orbital`, that can move                   | As it starts, without a request.                                                                                                                                 |

Their log lines for a wrong unit are `This task currently only supports 1 unit per task.`,
`Un-transportable unit found.`, `Un-teleportable unit found.`, and
`Unit cannot transfer between planets.`

### A land unit on a planet-move task

`OrbitalFabberMoveToPlanet` sends a builder of its item to another planet. Every stock and
Queller item with this task names only orbital fabbers as builders, so what follows is
about a builder that is not one. The engine did not move the land units tested to another
planet, though one had the three keys that every interplanetary air unit carries, and the
task took them all the same.

**Tested:** on Steam's `labs` build 124754, on 2026-12-16, in two sandbox games on Gaf
System, a human army against a stock Normal AI. No mobile land unit in the base game or
in the Legion, Bugs and Exiles mods has the `Interplanetary` unit type, so the games used
three copies of the Fabrication Bot, each without `Custom58`:

- **No type:** without `Interplanetary`.
- **Type only:** with `Interplanetary`.
- **Travel keys:** with `Interplanetary`, `navigation.inter_planetary_type` set to
  `"system"`, `gravwell_velocity_multiplier` 10 and `system_velocity_multiplier` 30, the
  values of the TITANS Phoenix (`pa_ex1/units/air/fighter_adv`). Every mobile unit in
  those trees that carries the type and is not orbital has these three keys. All of them
  are air units, the Phoenix among them.

| Game | The human army's units                | The AI army's units                                                      |
| ---- | ------------------------------------- | ------------------------------------------------------------------------ |
| 1    | No type, type only, an orbital fabber | No type, type only, an orbital fabber made on the ground                 |
| 2    | Travel keys, type only, a Phoenix     | Travel keys, an orbital fabber made on the ground, one at orbital height |

Every unit was made with `create_unit`. What the games showed:

- **The engine did not move a land copy to another planet.** For a player's `move` order
  to another planet, `sendOrder` returned true for each of the human army's copies, and
  none of them left its planet in more than 5 minutes in either game. Each copy moved on
  an order on its own planet. The same order to another planet sent the Phoenix into
  transit within 8 seconds, and the orbital fabber too once it was in orbit.
- **The task took a land copy and did not move it.** Items with this task, each with one
  copy's unit-map key as its only builder and `PlanetWithoutPresence` as its only
  condition, passed for each of the AI army's copies as soon as it was made. None of them
  left its planet in about 5 minutes. In game 1 the AI's orbital fabber, on an item of
  the same shape, was in transit 13 seconds after it was made, and went on to a third
  planet when it arrived.
- **A start logs a new main base on a planet where the AI has none.** When the task started,
  for a land or an orbital fabber, the server log had
  `Creating a new base with id N on planet <destination>` and then
  `Base id N is now the main base` twice. In game 1 the no-type and type-only items
  started in the same check, and the log has one such set between them. A move creates
  the base before its unit arrives. The AI had no base on any of these destinations. A
  move to an Alerted main base logs no new one:
  [which base an item is measured against](#which-base-an-item-is-measured-against).

**`Inferred (behaviour).`** That no land unit can make the trip. Only a bot was tested.
The same player order to a copy of a vehicle, a hover unit and an amphibious unit with
the travel keys would settle it.

**The task never lets the unit go. `Read (source).`** It gives one move order, then checks
once a second until every unit is on the other planet, with no time limit. A land unit
that can't travel stays on the task, idle, until it dies. The item's `instance_count` does
not show it, because the count goes to the destination planet when the move starts. So the
home planet can start the item again at once.

**The destination counts as held for as long as the task keeps its unit.
`Read (source).`** Its base is active, and the AI counts the unit as on its way there and
among that planet's fabbers. So the `...WithoutPresence` tests and the tasks with the same
rules skip the planet, and a land unit holds it even for the tests that ignore orbital
fabbers. That is why no orbital fabber went there while the land items held. If the unit
dies, the next base check switches the base off, and the planet is free again. So one land
unit on this task can keep the AI off a planet for the whole game.

To repeat these games, make the AI's orbital fabber at orbital height. Made on the ground,
it moved in game 1, but in game 2 it took the task and stayed on the ground for 4 minutes,
while the one made at orbital height was in transit 5 seconds after it was made. In game 1
the human army's orbital fabber, still on the ground, also ignored a player's order to
another planet, then went once a move on its own planet had lifted it into orbit.

### Where three platoon tasks go

`TeleportLandToPlanet`, `UnitCannon`, and `NavalAttack` each pick their own destination
after the platoon has formed. What the item's conditions found is not passed on. So every
condition can pass at every check while the platoon finds nowhere to go. A teleport or
naval platoon then disbands. A `UnitCannon` platoon stays loaded and tries again. None of
the three writes a log line when it gives up or finds no target.

**Reported (dev team).** All of this section but what is marked `Tested` or `Seen` is from
the PA dev team's answers of 2026-12-24, read from the code of build 124757 and not run.
`main` picks targets the same way.

#### `TeleportLandToPlanet`

- **It goes only to a planet with an open land-unit request.** With several, it takes the
  one with the highest focus priority. If its own planet has a request too, only a planet
  with a higher priority counts. The [note on
  `ThisPlanetNeedsLandUnitAssistance`](engine-vocabulary.md#build-condition-types) says what opens a
  request.
- **A planet where the AI is ahead can take every unit, while one that it is losing gets none**
  (PA bug 2700). The [focus priority](engine-vocabulary.md#build-condition-types) puts half of
  a large enemy's strength above a small enemy's whole lead, and the request stays open until
  the AI is far stronger there. **Tested:** on Steam's `labs` build 124763, on 2026-12-31. One
  planet had 20 enemy towers and 32 of the AI's Vanguards, and another had 8 enemy towers and no
  combat unit of the AI's. Both asked, and all 60 Ants went to the first, in three of three
  games.
- **It needs a finished teleporter on both planets,** but it picks the planet once, as the
  platoon forms, without looking for one. If either is missing, the platoon disbands on
  its first step. If both are there, it waits until they are linked and powered, with no
  time limit (PA bug 1503). `Read (source).` If the teleporter that it uses is lost, or
  the other planet has none left, the platoon disbands at whatever step it is.
- **It uses the teleporter nearest to the army,** and at the other end the one nearest to
  the other planet's main base. A link stays open while anyone on either side waits for
  that pair of planets, and then goes to the one that has waited longest. A Commander does
  not wait in line: it takes over a teleporter that is linked elsewhere. `Read (source).`
- **The army waits a long way from a lone teleporter.** Seen on build 124761, on 2026-12-31, in
  32 recorded games of Harrow against Q-Uber. Harrow's army at home waited about 100 from a land
  factory. From the only teleporter there it was 200 away at 400 seconds, and 500 at 2,000. A
  finished teleporter on the enemy's home stood for only 10 seconds more at the median, and the
  army needed 20 to 40 to come. So put a teleporter near the land factories. Whether that wins
  games was not tried.
- **A teleporter has one link at a time, so one planet's army can wait behind another's.**
  **Seen (build 124757, 2026-12-24 and 2026-12-25)** in recorded games of Harrow against
  Q-Uber on Basilica and EVAK. In one of them 866 land units stood on a third planet for
  minutes, because the teleporter at home stayed linked to another planet. A second
  teleporter at home did not help: both armies still went for the one nearest the main base.
  So on a system of three or more planets, do not let two planets send an army to the same
  place at the same time.
- **A finished teleporter makes its own planet ask late.** It scores its
  [health](#health-types), 7000 for the stock one, as the AI's `Land` threat there, and
  the request stays closed while that side is 3 or 10 times the enemy's (PA bug 1492). A
  known enemy Commander opens it whatever the numbers.
- At least one unit in the platoon must be able to teleport. The others are dropped
  ([the unit pool](#the-unit-pool)). The same section shows how an attack build can take the
  army before this one gets it.
- **The request can close while the enemy still holds the planet,** once the landed army is
  strong enough against what the AI has seen there. The rest of the army then stays at home.
- **A landed army can sit still.** **Tested (build 124757, 2026-12-23):** in a game of
  Harrow against Q-Platinum on Hemlock, 80 to 120 landed units sat in the pool for four
  minutes, while `CanAttackWithPoolUnitsLand` was true in at least 96% of its checks. The
  attack build asked for one more thing, `EnemySurfacePresenceOnPlanet`.
  **`Inferred (behaviour).`** That test held the build back, because the others passed.
  Confidence is low: the first test needs a known enemy on the ground there, and one should
  pass the second as well. A `debug` on the second in such a game would settle it.

What the conditions say about it:

| Condition                                 | Request open there | Teleporter there | Teleporter here |
| ----------------------------------------- | ------------------ | ---------------- | --------------- |
| `OtherPlanetNeedsLandUnitAssistance`      | yes                | no               | no              |
| `OtherPlanetCanReceiveLandUnitAssistance` | yes                | yes              | no              |
| `CanProvideLandUnitAssistance`            | no (see below)     | no               | yes             |

`CanProvideLandUnitAssistance` has one more rule. If its own planet has an open request,
it is true only when another planet with a strictly higher focus priority has one too. So
it is false on the planet that needs land units most (`Read (source)`).

So an item with this task needs `OtherPlanetCanReceiveLandUnitAssistance`, and
`CanProvideLandUnitAssistance` or a count of finished teleporters on its own planet. One
gap stays: the first passes if any planet qualifies, but the task takes the request with
the highest priority, which can be on a planet with no teleporter.

**Tested (build 124757, 2026-12-24):** two games on Piratical System against an AI that
builds nothing. On its home planet the AI under test had an entry with this task that asked
for `PresenceOnOtherPlanet`, a finished teleporter, and 20 land units in the pool, but not
for a request.

- In one game every condition of that entry passed at about 3,900 checks between 240 and 630
  seconds, and nothing crossed. For the last three minutes of that a second planet had a
  finished teleporter too, and the home planet had at least 40 land units, then 100. The
  second planet had fewer than 40, and factories of its own. It first asked for land units
  at about 630 seconds, and by 690 seconds it had more than 100.
- In the other game no planet asked in 14 minutes. Nothing crossed, although two planets had
  finished teleporters from 600 seconds on and the home planet had more than 100 land units.

#### `UnitCannon`

The task checks every 10 seconds, and fires when all of this is true:

- **The cannon is full:** 16 units in TITANS and 12 in the base game, all of them
  finished. One that stops loading at 15 never fires.
- **No other cannon in the platoon is nearly full.** One that is at least 55% full, and
  not full, makes the full ones wait, unless there are more full ones than fired last
  time. So after the first shot, one cannon that stops between 55% and full can hold back
  the rest. All the `UnitCannon` platoons on a planet join into one within about 10
  seconds, whatever the item puts in each, so this holds for every cannon on the planet
  (`Read (source)`).
- **Some spot is a target.** The cannon can aim at any planet, its own included, with no
  request, base, teleporter, or full intel there. The spot needs:
  - a known enemy that surface weapons can hit;
  - something of value: economy, nukes, anti-nukes, or a Commander. A spot with only army
    or turrets counts only while the AI knows of no enemy economy on that planet;
  - no known enemy within 200 that can shoot down the pods. In TITANS those are the
    Umbrella and the Stingray, and in the base game also the Catapult and the Bluehawk
    (see below for mods);
  - ground for the units to land on, within their weapon range of the spot;
  - a rating of at least 0.5 from the `land_attack` network, which compares the loaded
    units, scaled by [`neural_data_mod`](#neural_data_mod), with the known enemies there.

Spots with a known enemy Commander come first, then the rest by value, and the best spot
over all the planets wins. If none passes, the cannon stays loaded and tries again. So any
unmet rule above can keep a loaded cannon from ever firing. The dev team's candidates for
one that rarely fires, none of them confirmed, are that it is not quite full, that it
waits for another one, that an Umbrella stands near the targets (a Stingray does the
same), and that the network rates every spot too low. The last is unlikely with [the stock
networks](#what-the-stock-networks-answer): no input that was tried made one say no.

**`Read (source).`** What the units and the pods add to that:

- **The pod decides which defenders count.** An enemy blocks a spot if one of its weapons
  lists the cannon's own pod in `anti_entity_targets`. The pod is the ammo that the cannon
  names in `factory.deploy_projectile`. So a modded defender counts only if it lists that
  pod, and the stock defenders don't hold back a modded cannon with a pod of its own. The
  200 is fixed. A Stingray reaches 225, so one from 200 to 225 away can shoot down pods
  and does not block the shot.
- **All the full cannons of the platoon fire at the same spot.** Their units become one
  `LandAttack` platoon on the target planet, whatever the platoon items say.
- **Units inside a cannon still count for `UnitPoolCount` and `UnitPoolRatio`,** though no
  platoon can take them. So a pool that looks full can be sitting in a cannon.

**Tested (build 124757, 2026-12-25):** games of Harrow against Q-Uber on six systems where
each army has its own planet. A script put three cannons and 20 Jigs at Harrow's home at 290
seconds, and Harrow's item put one cannon in each platoon. All three loads fired and landed:

| Load       | Games in which the enemy Commander was dead by 900 seconds |
| ---------- | ---------------------------------------------------------- |
| 16 Sparks  | 3 of 6                                                     |
| Slammers   | 0 of 6                                                     |
| Dox        | 0 of 6                                                     |
| No cannons | 1 of 6                                                     |

- **No cannon held back another here,** as all three went on loading. By the code the
  three platoons had become one (see above), so one cannon in each platoon is no
  protection.
- **`FactorySlotsEmpty` passes for the first unit of each load only.**
- **The raids do not replace an army.** In 21 whole games with three or six such cannons
  Harrow won 6.

#### `NavalAttack`

- **It searches again, from where the platoon is.** `CanAttackWithPoolUnits` searches from
  a rally point, and from exactly that point the search skips two checks: that there is a
  way to the spot, and that the weapons reach. So the condition can pass where the task
  finds nothing, and the platoon then disbands.
- **It uses strength, not a network.** Twice the known enemy `AntiSurface` and `AntiSub`
  at the spot must not be more than what the platoon and its allies have there. The
  platoon's side is its total health, while the enemy's and the allies' is damage a
  second, a much smaller number. So this hardly ever stops a fleet: ten ships with 3,000
  health each pass against 15,000 damage a second (`Read (source)`).
- **It never picks a base far inland.** The planet is divided into spots 100 to 200 apart,
  by its size. A spot counts only with water within about 1.4 times that distance, and an
  enemy counts at every spot within the same distance of it. So an enemy more than about
  280 to 560 from water is never a target. A nearer one can be, even if no ship can shoot
  that far (`Read (source)`).
- **It can stop out of range.** Where the water near a spot joins the naval rally point's,
  the platoon sails there, and only whether it has a weapon for that layer is checked, not
  how far the weapon reaches (PA bugs 1495 and 1769). Where the two waters do not join, the
  search takes other water within the platoon's longest weapon range, and it can miss water
  that would do (PA bug 1768).
- On the way it attacks what it can reach from the water. By preference it takes land and
  naval fabbers, then Commanders (only with an `Advanced` ship in the group), surface
  defences, mobile units that don't fly, metal and energy structures, and other structures
  but walls. A nearer target can still come before a better one (`Read (source)`). A
  platoon that has stood still for about 20 seconds with nothing in reach searches again.
  If the answer is the same place, it disbands and goes back to the rally point, from
  where it can be sent there again.

**Tested (build 124757, 2026-12-23):** ships that stop out of reach were rare in eight
recorded games between Harrow, an AI under development, and Queller's Platinum tier, on
Fractured Islands, Riptide, Skaro, and Bayrange. Each warship was read every 25 seconds for
the first 16 minutes. Of 3,762 readings more than 200 from its side's naval factories, 76
(2%) had it standing still with no enemy on the surface within its longest weapon range.
Nothing here shows what happens later, when only an inland base is left.

**One hovering ship can keep the whole fleet at home.** **Tested (build 124758,
2026-12-26):** Harrow's Exiles against Q-Uber's on Skaro and Bayrange, with a naval
template that takes `Naval & Offense & Mobile` and `debug` on the attack build.

| Ships in the pool                                      | When `CanAttackWithPoolUnits` failed             |
| ------------------------------------------------------ | ------------------------------------------------ |
| any mix with a Skipper (`Naval` and `Hover`)           | at every check, in all six games of 700 seconds  |
| Fiends, Bricks, and one Hardtack in ten (`WaterHover`) | not at all in one game, 6 to 48 seconds in three |
| Fiends and Bricks only                                 | hardly ever, in four games                       |

The fleets of MLA, Legion, and the Bugs passed at every check on the same two maps, in two
games each. So leave `Hover` out of a naval template (`Naval & Offense & Mobile - Hover`),
and give hovering ships a template of their own.

**`Read (source).`** The source explains a part of it. The Skipper is `hover` and the
Hardtack `water-hover`, and [these two don't go
together](#units-that-cannot-travel-together), though each goes with ordinary ships. If
one of each comes before the first ordinary ship in the pool, every check fails, and the
order does not change by itself. A pool with only hovering ships is also measured from the
land rally point, not the naval one. By the source, Skippers with only Fiends and Bricks
should pass. The games above don't show that case, because the ships in each pool were not
recorded. A pool of Skippers and Fiends with no Hardtack would settle it.

**A land army cannot finish an enemy that is left on the water.** **Tested (build 124757,
2026-12-23):** games of Harrow against Q-Platinum on Shard and Lost Temple. The enemy's land
base was gone and it still had buildings worth 2,000 to 3,000 metal, while Harrow's land
army, worth 70,000 to 260,000, went on for 5 to 10 minutes. One Shard game ended 30 seconds
after Harrow's first dozen ships. Two others were lost, because the enemy came back with a
navy. Where the enemy's Commander stood was not read. So an AI needs a build for ships that
passes when it is well ahead on land and the enemy is still on the planet.

### Orbital units sent to another planet

What follows was seen in games of [Harrow](https://github.com/Quitch/Harrow-AI) on Steam's
`labs` build 124757, unless a passage says that it was read from the code. The notes on
the assistance tests in [engine vocabulary](engine-vocabulary.md#build-condition-types)
say what opens a request for orbital units or for recon.

**A strike group can leave once an orbital fabber is on its way.** Seen on 2026-12-25,
with `debug` on, against an Idle AI on Zaphod System, where each army has its own planet.
`OtherPlanetNeedsOrbitalUnitAssistance` was false at home until Harrow had a unit on its
way to another planet. Two orbital lasers then left by `TransferOrbitalToPlanet` and
attacked by `OrbitalLaserAttack` 30 seconds later, and the enemy Commander was dead at 643
seconds. This fits two things said elsewhere: a planet asks for orbital units only while
the AI has a base there that is not Inactive, and [the trip founds the base
there](#settling-another-planet). So an orbital fabber sent ahead with
`OrbitalFabberMoveToPlanet` is enough to get a strike group to the enemy's planet.

**A gas giant needs such a fabber too** (PA bug 2702). The AI does not ask for orbital units
there until it has a base, and its nukes, launched planets, and planet weapon skip gas giants.
**Tested:** on Steam's `labs` build 124763, on 2026-12-31, with 30 Avengers at home and three
enemy Jigs over a gas giant. With nothing of the AI's there, no Avenger left in five games. With
one orbital fabber on the far side, the Jigs were destroyed in all three. But in three more
games with the fabber, an ally's satellites showed the AI the whole gas giant. `AloneOnPlanet`
then became true, because orbital units and structures do not count for it (PA bug 1797), and no
Avenger left.

**Against an enemy that shoots, the group can hover there and not attack.** Seen on
2026-12-25, against Q-Uber on six systems where each army has its own planet. A script put 12
orbital lasers and 40 Avengers over the enemy's planet at 200 seconds:

| What else Harrow had there                           | Games in which the enemy Commander died |
| ---------------------------------------------------- | --------------------------------------- |
| Nothing                                              | None of about 24                        |
| Two land fabbers on the ground near the lasers       | 10 of 12, within 40 to 150 seconds      |
| One orbital factory, an Anchor, or an orbital fabber | 0 to 3 of 6 each                        |

- **With nothing else there,** the group formed and disbanded again and again,
  `CanAttackWithPoolUnits` stayed false, and the units drifted. The enemy Commander, its
  surface units, and its orbital units were all known.
- **With the two land fabbers,** the Commander also died with three Umbrellas beside it.
- **Another task did not help.** With `BomberAttack`, `LandAttack`, `NavalAttack`,
  `Artillery`, or `ThreatResponse` in place of `OrbitalLaserAttack`, the Commander died in 0
  or 1 of 6 games.
- **Whole games show the same.** In them 20 to 40 lasers hover for 5 to 10 minutes, 200 to
  1,300 from the enemy Commander, while enemy fighters shoot them.

**The base there is not the reason.** An earlier version of this section inferred that the
group needs an active base on that planet, and that the fabbers keep one active. Later the
same day the drop was repeated with 30 Avengers and `debug` on, on the same six systems:

- **Fabbers helped less.** The Commander died in 9 of 24 games with the two land fabbers, and
  in 3 of 30 with nothing.
- **The base was Active.** 36 of these games logged `BaseThreatened` over the enemy's planet.
  It is true for every status but Active. In the 28 of them in which the Commander lived, it
  was true in 268 of 50,476 checks. No log has a base switched off for lack of presence after
  the drop.
- **`CanAttackWithPoolUnits` with `WL_AnySurface` hardly ever passed.** It passed for a moment
  in all eight games in which the Commander died, and in eight of the other 28.
- **The base was on the ground,** not at the planet's centre, where
  [the AI can put one by mistake](#which-base-an-item-is-measured-against). In 12 of the
  games `UnitCountAroundBase` found enemy structures from 200 to 550 away, in steps, on
  planets with a radius of 250 to 510. From the centre they would all be one radius away.

**The group needs something of the AI's own on the ground.** **Reported (dev team),
2026-12-25,** read from the code of build 124757 and not run. On a planet with ground, the
search for a target starts from the base's land rally point, for orbital units too. Without
one it finds nothing, and the platoon disbands (PA bug 1623).

- **When there is a land rally point:** the base needs free building space on land, and
  something of the AI's with economic value within 1.5 base radii of the rally point.
  Fabbers, factories, extractors, power plants, scouts, and radar count. Orbital lasers,
  Avengers, and Anchors do not. The free space is a square of 30 by 30, and with more than
  one base the AI prefers one near its main economy base and near an enemy base
  (`Read (source)`). The AI updates the point about every 10 seconds.
- **Orbital fabbers and orbital factories count too. `Read (source).`** Every builder has
  economic value, and the distance is measured along the ground, so their height does not
  matter. But they must be within the 1.5 base radii, which is not a given. Where units
  are made on a planet without a base of the AI's, as by the script in the games above, it
  does not put the base under them, but at the nearest place where it knows of no stronger
  enemy ground or air threat. Near an enemy Commander that can be out of their range.
  **`Inferred (behaviour).`** That is why one of them helped little in the games above. So
  send land fabbers with the group. An orbital fabber that flies to a planet by itself,
  and a fabber or Commander in a transport, found the base [where they
  land](#settling-another-planet). Orbital combat units found none:
  `TransferOrbitalToPlanet` needs a main base there first (the last two sentences:
  `Read (source)`).
- **Where the search looks:** over the whole planet. Places with a known enemy Commander come
  first, then the rest by value: economy, nukes, and anti-nukes. A laser needs a known enemy
  on a layer that it can hit, and a fighter needs one in orbit. `CanAttackWithPoolUnits`
  starts from the land rally point and the task from the platoon, which makes no difference
  for orbital units while there is a rally point.
- **What it skips:** a place where twice the enemy's anti-orbital damage a second is more than
  the platoon's health plus the AI's own anti-orbital damage there. No other threat counts.
- **What the group shoots on the way,** in this order. Lasers: orbital defence and
  tactical launchers, orbital factories, Commanders, nuke launchers, anti-nukes,
  extractors and power plants, then other factories. Fighters: armed orbital units,
  transports, orbital extractors and power plants, then the rest. The order is a
  preference: while the group goes through what is in reach, a target of a better class
  takes the place of the current one only if it is nearer too. So a near extractor can be
  shot before a far Commander. Naval attacks and the [`Artillery`](#artillery) task choose
  in the same way (`Read (source)`).
- **How it travels.** Its route goes around places with enemy anti-orbital weapons where
  it can. Units in the `Escort` and `Defense` squads patrol around the group's target
  (`Read (source)`).
- **When it disbands:** no place is left, it is already at the place found, or there is no
  route. It then goes to the rally point, or without one to the main base.
- **Avengers can hide targets from lasers.** Avengers that find no target in orbit mark the
  place as free of ground enemies, and lasers then pass over it for up to about 20 seconds
  (PA bug 1772).
- **An Artemis can stop just out of range and not fire** (PA bug 2729). It happens when the
  target is an orbital unit that stands still, such as an Arkyd. The unit stops by a flat
  distance, and its weapon measures along the orbit, which is longer. **Tested:** on Steam's
  `labs` build 124763, on 2027-01-01, two Artemis never destroyed a still Arkyd in eight
  games on planets with a radius of 400 to 1,000. An Omega failed in six of six at 400, and
  did it in three of three at 700. Structures in orbit were destroyed each time. Avengers
  are not affected. Legion's Viper and Paladin have the fault too.

**Build conditions can't get around a missing rally point. Reported (dev team), 2026-12-26,**
from the code of build 124757, the public release of that day (124755), and `main`. It blocks
twice: `CanAttackWithPoolUnits` fails, and a platoon that forms without that test finds
nowhere to go and disbands.

**The server log shows the rally point when the game is paused**, with both `--ai-log` and
`--ai-debug`: see [what a pause writes](#what-a-pause-writes). The games in the next table were
played again that way on build 124758 (labs, 2026-12-26), with up to six pauses after the units
arrived:

- **Commander killed, 10 of the 24 games:** in nine, the AI had a land rally point on that
  planet in at least one pause. In the tenth, the pauses showed none, and the log doesn't show
  whether a group attacked or the waiting Omegas shot what came into range.
- **Commander alive, 14 games:** in 13, no pause showed one. In the last, it was there in two
  pauses of six, and the Omegas kept leaving the unit pool and coming back to it.
- **Piratical System, the exception below:** no pause of its two games with fabbers and power
  plants showed a land rally point. A naval one, as the lasers had there, doesn't help.

**Tested (build 124757, 2026-12-25):** 24 games on six systems where each army starts on its
own planet, against stock's Absurd. A test AI had two `OrbitalLaserAttack` entries: one
asked `CanAttackWithPoolUnits`, and the other only for units in the pool. It sent no land
units to other planets. A script put the group about 500 from the enemy Commander at 200
seconds, and the games ran to 460.

| Over the enemy's planet | Commander killed, nothing on the ground | With three fabbers and three power plants |
| ----------------------- | --------------------------------------- | ----------------------------------------- |
| 6 Omegas                | 1 of 6                                  | 5 of 6                                    |
| 12 orbital lasers       | 0 of 6                                  | 5 of 6                                    |

- **Where nothing was on the ground and the Commander lived,** `CanAttackWithPoolUnits` with
  `WL_AnySurface` was false in each of the 210 to 371 checks a game. The entry without that
  test had units in the pool each time, and still destroyed at most seven structures.
- **Piratical System was the exception.** Both games with fabbers and power plants failed
  there in the same way, although the power plants lived. The AI had no land rally point there
  (see above). Whether that is because the base had no free building space was not checked.

**The dev team counts PA bug 1623 as confirmed by the paused games** (2026-12-26). They add,
from the code:

- **An orbital attack needs the land rally point each time that it looks for a place to
  go.** If at an update the base has no free building space, or nothing with economic
  value is close to the point, the point is gone. A group that is on its way or shooting
  goes on without it. At its next search it goes to the naval rally point, or without one
  to the main base, and goes back to the pool there (`Read (source)`, which corrects the
  dev team's "the whole time"). That fits the last game above, where the point came and
  went.
- **Land and air groups use the same point,** so they could turn back as well when it goes. No
  one has seen that in a game.
- **With the planned fix, orbital groups won't need the point.** It is in no build yet.

**What an orbital fabber builds there gives the point. Tested:** on Steam's `labs` build
124761, on 2026-12-30, with one orbital fabber sent to an Idle AI's planet, and the game
paused four or five times.

- **Extractors do.** In three games where it built only those, two had the point at the first
  pause, 70 to 80 seconds after the fabber was made, and all three from the second pause on,
  at 180 seconds.
- **A finished teleporter does.** In six games it built one alone or before the extractors. In
  the four where it finished it, the point was there from the next pause on.
- **The fabber alone did not,** in seven games in which it had built nothing yet. Radar
  satellites gave none in six games, and orbital probes one in six. The distance of 1.5 base
  radii (above) may be the reason. It was not measured.
- **So build an extractor first.** It stands within seconds, and a teleporter takes 22 seconds
  of the fabber's work.
- **The point alone was not enough for Legion's lasers.** Against Q-Uber's Legion army, two
  orbital fabbers beside 12 of Legion's lasers and 20 fighters gave the point in five of six
  games, at 12 of 30 pauses. Without the fabbers there was none in six games. The enemy
  Commander lived to 520 seconds in all 12. In one game the lasers shot power plants and
  extractors, and in the others next to nothing. Why is not known. The base game's lasers
  killed it in 5 of 6 games with fabbers and power plants on the ground (the table above).

**A scout is enough, and a combat unit is not.** Seen on the same day, with Harrow against
Q-Uber: 12 lasers and 40 Avengers at 200 seconds, with two units of one kind on the ground
nearby, on the same six systems, to 520 seconds. The Commander died in 4 of 6 games with
Skitters, 4 of 6 with land fabbers, 3 of 6 with power plants, 1 of 6 with Dox, and 1 of 6
with nothing. Six games each is too few to rank the first three.

**One scout satellite can spend a whole game between planets.** Seen on 2026-12-24, in six
of eight recorded games against Q-Uber. Harrow had one Arkyd, and a build with
`TransferReconToPlanet` that sends one whenever another planet asks. By the note on
`ThisPlanetNeedsReconAssistance`, one is too few for a planet with a radius above 350, so
there was always a planet that asked. The satellite was in space in most samples from
about 440 to 1,300 seconds. In the same games no request for land units was open on the
planet with the enemy Commander. Whether the first causes the second is not shown.

**`Read (source).`** The code explains the travelling. A planet with ground asks for recon
even if the AI has never been there. When the only satellite leaves, the planet that it
leaves asks again, unless it has a launcher or an orbital factory. On arrival the
satellite goes into the new planet's pool, where the same item can take it at once. An
[`OrbitalRecon`](#orbitalrecon) item with a higher `priority` than the transfer item takes
it on arrival and keeps it there.

That is no advice to keep more satellites. In a series of whole games, Harrow won 13% fewer
games, plus or minus 8, with three of them, sent only from the planet with its Commander,
than without. With a planet asking all the time, the army left home in small groups.

**A strike group stays on the first planet that asks for it.** Seen on 2026-12-25, in six
whole games to 1,700 seconds. Harrow's lasers left for a third planet as soon as it asked,
before the enemy Commander's planet did, and stayed there for the rest of the game. Its item
with `TransferOrbitalToPlanet` asked for ten lasers in the pool, and on the third planet the
attack item also took them. What sent them on was a second such item for planets with neither
Commander on them, which took a single laser and ranked above the attack item. Nearly all
lasers then came to the enemy Commander's planet, which asked in 95 to 100% of the checks.

### Tasks for scouts, artillery, and single units

**`Read (source).`** All of this section, and none of it was run.

#### `Scout`

A `Scout` platoon never ends and never gives its units back.

- **It moves as one group, so ten scouts in one platoon look at one place.** Give each
  platoon one unit, and use `instance_count` for more. Each platoon avoids the places and
  routes that the AI's other scout platoons cover.
- **It goes to the place that has waited longest.** The wait since the last radar counts
  in full, and the wait since the last sight counts half. A place near the AI's own bases
  counts up to twice as much, and a place that it has never seen counts double. With
  `priority_scout_metal_spots`, a place that it has never seen and where an enemy start is
  likely counts four times. Every place that it has never seen, such a start too, then
  counts less when it has fewer than five spots that the AI can use: a fifth for each
  spot, and a tenth with none.
- **So radar near home sends scouts farther out.** Without it, they keep going back to
  places that the AI can already see.
- **It does not fight or flee.** It goes on when it is within 20 of the place, or as soon
  as it stands still. Its route keeps away from enemy defences: `AntiSurface` for
  `land-small` and `amphibious` scouts, `AntiAir` for aircraft, and `AntiSub` for ships
  and submarines. Hovering scouts take the straight way.

#### `OrbitalRecon`

The platoon never ends, so `TransferReconToPlanet` can't take its units later. Every 120
seconds it goes to one of the AI's own active bases, not to the enemy: the one nearest to
the enemy's most valuable places that no other recon platoon covers. With one base, the
first platoon stands over it. A platoon for which no base is left patrols the whole
planet, and that is what sees the enemy. The same happens when the AI has no active base
on the planet, or neither a fabber nor a factory there. So to see the enemy with radar
satellites, use more platoons than the AI has bases.

#### `Artillery`

The platoon must hold exactly one unit, of any type, so its template needs a `max_count`
of 1. With more it logs
`PlatoonArtilleryTask: This task currently only supports 1 unit per task.` and ends, and
[its units are lost to the AI](#the-unit-pool). The task never moves the unit to a place.
It gives a target only to a unit whose spec has `navigation`, so not to a structure: the
stock Holkins, Pelter, and Catapult get none from the AI, and only their weapons' own
aiming is left. For a mobile unit it looks for a target within the unit's longest weapon
range, once a second while it has none and every 5 seconds while it has one. Enemies known
only from radar or as ghosts count. By preference it takes artillery, tactical, and nuke
structures, then anti-nukes, metal and energy structures, other structures but walls, and
mobile units. The task ends only when the unit dies.

#### `GiveUp`

For one unit that walks into the enemy and destroys itself. It goes to the best place to
attack, whatever the threat there, then to the enemy economy unit within 100 of that place
with the most `Economy` around it, and self-destructs near it. A platoon with more than
one unit logs `PlatoonGiveUpTask: Unable to find a singular unit.` and ends, and its units
are lost to the AI. The unit needs a weapon that can hit the surface, because without one
the search finds no place. So for an unarmed fabber, and that is every stock one but the
Colonel, the item does nothing. No stock or Queller item uses the task.

### How a land attack chooses where to go

**`Read (source).`** All of this section. The `CanAttackWithPoolUnitsLand` test and the
`LandAttack` task use the same search. First the group needs:

- [a way of moving](#units-that-cannot-travel-together) that all its units share;
- a base from which land units can get out, if it moves as `land-small`. Amphibious and
  hovering groups don't need that;
- the planet's land rally point, which exists only while the AI has a base with something
  of economic value [close to it](#orbital-units-sent-to-another-planet);
- a weapon that can hit one of the layers.

Then the search goes through the places that the AI knows. Those with an enemy Commander
come first, and the rest follow by value: the enemy's `Economy`, plus 8 times its
`EconomyProduction`, plus 350 times its `Nuke`, plus 50 times its `AntiNuke`, or 200 times
if the AI has a nuke. A tenth of the enemy's damage a second there comes off. Places of
the army that the AI [focuses on](#go_for_the_kill) count double, and production with no
defence counts ten times. The first place that passes all of this is the target:

- it has [something of value, and a structure or a
  Commander](#an-army-without-scouts-stays-at-home);
- an enemy is there on a layer that the group can hit;
- the group can stand there, or within weapon range of it;
- no other platoon that travels the same way is on its way there for the same layers. A
  new group that is closer than three quarters of that platoon's distance goes all the
  same, and places with an enemy Commander have no such limit;
- the best attack output of the `land_attack` network for it is at least 0.5, even if
  `RunAway` is higher.

So several small platoons spread over several places, and only a Commander draws them
together.

With the stock TITANS network, the last test never said no, not even to a few Ants against
40 advanced laser towers: see [what was tested](#what-the-land-network-answered-in-games).

### When a land attack stops, runs, or goes home

**`Read (source).`** All of this section.

- **On its way** the platoon looks around once a second. If it meets a surface enemy, the
  network decides. It compares every allied unit in range, not only the platoon, with
  every enemy in range, aircraft and orbital units too. The range is the larger of two
  distances: the one between two [intel points](#intel-points), and a quarter of the
  platoon's width plus its longest weapon or sight range.
- **It holds a decision for 8 seconds.** If the target dies or goes out of sight before
  that, the same outputs pick another one.
- **It runs** only when its best attack output is below 0.5 and below the `RunAway` output
  too. It goes to the nearest active base with allied `AntiSurface`, or to the main base
  if there is none. The base that it is nearest to when it turns back does not count,
  unless that is the main base. After 8 seconds, or when no enemy is in range, it picks a
  new place at once. It does not go back to the pool.
- **It picks another place** when it has lost more than 15% of the attackers that it had
  when it chose, when the place has no more enemies that it can hit, or when it has not
  moved for 20 seconds. It does not regroup: it goes on with what is left, or
  [merges](#when-platoons-merge).
- **It goes home** when no place passes, or when it has no unit left in an attacking
  squad. Its units are in the pool again when they reach the base, or at once if there is
  no way home.
- **Its route** keeps away from enemy `AntiSurface`.

### What each squad does in a land attack

**Reported (dev team), 2026-12-24,** read from the code of build 124757 and not run.

A `LandAttack` platoon travels as one group. Its squads matter once it fights, and then the
style of the attack decides what they do ([`micro_type`](#micro_type)). Nearly every attack
runs as micro, because of PA bug 1748: only those on the `Weakest` target class do not.

In micro, positions are checked once a second:

| Squad                  | What it does                                                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `General`, `Artillery` | Each holds at its own range. Too far from the target, it moves closer. Too close, it backs straight off.                               |
| `Fast`                 | The same, but it also jumps left or right at random when it backs off.                                                                 |
| `Close`, `Suicide`     | A plain attack order, with no distance kept. A platoon whose only attackers are `Suicide` never runs away.                             |
| `Defense`              | Moves with the first squad present, in the order `General`, `Artillery`, `Fast`, `Close`, `Suicide`. It does not count as an attacker. |
| `Escort`               | No fighting orders: it only finishes its last move. It does not count as an attacker.                                                  |

- **A squad's own range** is 95% of the average of its units' longest surface weapon
  ranges, measured from the squad's centre, and a little less for a big squad. So units
  with a shorter range than the rest of their squad can stand too far away to fire. Units
  with no weapon against the surface don't count in the average. A `General`, `Artillery`,
  or `Fast` squad with no such weapon at all has a range of 1, so it walks right up to the
  target. So put anti-air and repair units in `Defense` or `Escort`, or in a squad with
  armed units (`Read (source)`).
- **In the other two styles,** plain and `Range`: in plain, every attacker gets an attack
  order, and `Defense` holds at the range of the squad it follows. In `Range`, every squad
  holds at the average range of the whole platoon, so units with a shorter range can again
  stand too far away (PA bug 1487).
- **No squad stops to shoot.** The AI marks the target for all weapons, and each unit fires
  on the move if it can.
- **A platoon with only `Defense` or `Escort` units left disbands.**
- **With every unit in `General`,** the platoon holds at one shared range, nothing charges
  or sidesteps, and support units count as attackers, so the platoon does not disband when
  only they are left. A squad name that the engine does not know also becomes `General`.
- The [base threat response](#the-base-threat-response) puts every unit in `General` too,
  but it gives the whole platoon a plain attack order.

### What a bomber or fighter platoon does

**`Read (source).`** All of this section, the same in both builds that were read, and none
of it was run. It covers `BomberAttack` and `FighterAttack`.

- **The place.** A bomber platoon goes through the places in [the same order as a land
  attack](#how-a-land-attack-chooses-where-to-go) and takes the first that its network
  accepts. A place with only mobile units is no obstacle for it. A fighter platoon looks
  for an open [air-support request](#air-support-requests) first, and then for a place
  with enemy aircraft. The place must have an enemy on a layer that the platoon's weapons
  can hit, for bombers within the entry's [`target_layers`](#target_layers).
- **Both need the planet's land rally point for this search,** although they fly. Without
  one the search finds no place and the attack conditions fail, so the AI sends no bomber
  platoons, and fighters only to an air-support request. The rally point exists only while
  the AI has a base with something of economic value [close to
  it](#orbital-units-sent-to-another-planet).
- **Several bomber platoons can go to one place.** They don't mark the place that they are
  heading for, as land and fighter platoons do. So a platoon doesn't turn round when
  another one has cleared its place, and one big platoon loses less by this than several
  small ones.
- **With no place left** it flies to the land rally point, or to the main base if there is
  none, and disbands there.
- **The way.** Only the half of the way nearer to the target bends round known enemy
  `AntiAir`. The first half is a straight line, or the first three base radii if that is
  longer. Anti-air on the way does not make the platoon turn back.
- **Targets on the way.** Once a second it looks for a target in its search range, on the
  way home too, and attacks if there is one, wherever it was going.
- **The search range** is the larger of two distances: the one between two [intel
  points](#intel-points), and a quarter of the platoon's width plus its longest weapon or
  sight range. Radar range does not count. So one unit with a long sight range makes the
  whole platoon turn aside earlier. After the first target, the search goes round that
  target and not round the platoon.
- **The fight.** All attacking squads get one attack order on one target, and `Escort` and
  `Defense` squads patrol round it. The platoon decides again after 8 seconds, or when the
  target dies. With no target left in range it goes on to its place, or picks a new one.
- **Losses.** While it is under way and not in a fight, it stops and picks a new place
  when it has fewer than 85% of the attackers that it set out with. It does not go home
  for repairs or wait for more units.
- **Retreat.** Only if the network says so, which [the stock networks hardly ever
  do](#what-the-stock-networks-answer). It then flies for about 8 seconds to the nearest
  active base with allied `AntiAir`, or to the main base if there is none, and picks a new
  place. The base that it is nearest to when it turns back does not count, unless that is
  the main base. So it flies away from a forward base beside it.
- **Standing still.** A fighter platoon that has not moved for a second starts again at
  once, and a bomber platoon after 20 seconds.
- **With no attacker left,** only `Escort` or `Defense` units, it goes home and disbands.

Two platoons with the same task can [merge](#when-platoons-merge) on the way.

### How a nuke picks its target

**Reported (dev team), 2026-12-24,** read from the code of build 124757 and not run.

- **When it looks:** every 10 seconds while no missile is ready, and 30 seconds after each
  search.
- **What counts as a place:** one with a known enemy unit that has economy value. A
  Commander has none, so a Commander alone is never a target (PA bug 1752).
- **Which place:** on each planet that the missile can reach, those with a known enemy
  Commander come first, then the rest by military value. Only the first is judged (PA bug
  1753). Places inside the full-damage radius of a nuke in flight are skipped. The army
  that the AI [focuses on](#go_for_the_kill) gets no extra value here, unlike in an attack
  (PA bug 2704, `Read (source)`, and tested there on build 124763).
- **What it is worth:** the known enemy buildings and Commanders inside the full-damage
  radius, 125 for the stock nuke. Without a Commander in the sum, that must be at least
  25% of the metal cost of the missiles needed. For the stock missile that is 7,500 for
  each in TITANS, and 12,500 in the base game. A building is worth its metal cost and, a
  very small part, its income (`Read (source)`).
- **Anti-nukes:** it needs more ready missiles than the anti-nukes that it counts. It
  looks for them only within 5 of the point that it aims at, so that count is nearly
  always 0 (PA bugs 1754 and 1780).
- **It learns from its losses, but only on the launcher's own planet. `Read (source).`**
  Where a nuke of the AI's or an ally's was shot down, it remembers one anti-nuke, and a
  target within anti-nuke range of that place then needs one more missile. It takes the
  range from the unit under the `AntiNukeSilo` key of the [unit map](#8-unit-maps), so an
  AI whose map lacks the key learns nothing. It forgets the place when a nuke lands near
  it. Against another planet the next missile goes the same way (PA bug 1780).
- **Commanders:** the AI works out how many missiles a Commander needs, with the ammo's
  `armor_damage_map`. For the stock nuke that is two: 33,000 times 0.33 is 10,890, and a
  Commander has 12,500 health.
  - With enough missiles ready, it fires as many as it needs at once, whatever the metal
    is worth. It aims at the economy unit, not at the Commander. But an aim without a
    Commander still wins if the AI judges it later and it is worth more metal. So a nuke
    that could kill a Commander can go to a rich base (`Read (source)`).
  - With fewer, it leaves the Commander out of the sum and judges the base on its metal
    alone. If the base is worth it, one missile goes. Nothing waits for the second.

**Tested (build 124757, 2026-12-24):** games of Harrow with its land attacks off.

- **A lone Commander:** in three games against an Idle AI on Canyon, launchers with one
  missile and with two stayed loaded for 4 to 8 minutes and never fired.
- **A base:** in two games against stock's Easy AI, on Canyon and Haze, a loaded launcher
  fired within 10 to 40 seconds. One missile took 141 of 188 enemy units on Canyon and 57 of
  81 on Haze. Both Commanders lived. Whether they were in the blast was not seen.
- **Two launchers in one platoon** did not wait for each other: the first missile to finish
  went by itself.

**No platoon condition tells a loaded launcher from an empty one.** **Reported (dev team),
2026-12-25,** read from the code of build 124757 and not run. A missile is a projectile and
not a unit, so no unit count sees it, whatever types it names, and [the unit
cap](#what-counts-and-what-stops) doesn't either. A platoon fires with whatever is loaded as
soon as it finds a target worth it, so a wait for two launchers in the pool does not help,
and two nuke platoons on one planet merge.

**To fire two missiles at once, start them together.** Seen on the same build, on 2026-12-25,
in games of Harrow against Q-Uber:

- **A finished missile in its launcher is not counted.** `UnitCountOnPlanet` with
  `Mobile & Orbital & Interplanetary - Custom58`, the missile's own types, stayed below 1 in
  12 games with two full launchers. The server's list of the army's units does not have the
  missile either. The two slot tests read the launcher, but they are for factory builds.
- **What worked:** the missile build also asks for two finished launchers, with
  `UnitCountOnPlanet` on `Structure & Nuke` `>=` 2. Both missiles then start and finish
  together, and the group fires both.
- **What two missiles did:** with two launchers put at Harrow's home at 290 seconds, Q-Uber's
  Commander was dead by 900 seconds in 6 of 12 games. In 10 of the 12 the first strike took
  31 to 45 of its structures.
- **In whole games it did not pay.** Harrow won 3 of the 21 in which it built the launchers
  itself. The first one stood at 755 to 1,230 seconds, and by the first strike Q-Uber had an
  anti-nuke in 18 of the 21.

**A few anti-nukes stop a large wave. Tested:** on Steam's `labs` build 124761, on
2026-12-30, with Legion's launchers and anti-nukes, one or two games for each case. Everything
of the defender's stood within the anti-nukes' range of 300:

| Anti-nukes, each with four interceptors | Missiles in the wave | Result             |
| --------------------------------------- | -------------------- | ------------------ |
| One                                     | 2 and 4              | Stopped            |
| One                                     | 8                    | The Commander died |
| Two, and four                           | 8 and 16             | Stopped            |

The AI fires all the same. In the games that were logged, every launcher loaded again after
the first wave. So against a covered base each missile is 30,000 metal for nothing, unless the
wave is large enough.

---

## 6. Build conditions

```text
build_conditions : [ AND-group, AND-group, ... ]   // groups are OR'd
AND-group        : [ condition, condition, ... ]   // conditions are AND'd
```

An item fires when **any one group** has **all** its conditions true. This is the
mechanism behind most "one opening when alone on the planet, another when contested"
structures.

**`Read (source).`** An item with no `build_conditions`, or with an empty list, always
passes. An empty group never passes, so `[[]]` stops the item for good. A condition
written straight into the outer list, with no group around it, is dropped without a
message. If nothing else is left in the list, the item always passes.

A condition object uses only these keys:

| Key                                      | Meaning                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `test_type`                              | Required. Which question to ask.                                                                  |
| `boolean`                                | For a yes/no test, the answer the condition passes on.                                            |
| `unit_type_string0`, `unit_type_string1` | Unit-type expressions - see [section 8](#8-unit-maps).                                            |
| `string0`, `string1`, `string2`          | Influence type, unit-map key, world layer, alliance, task name, personality tag, or network name. |
| `compare0`, `compare1`                   | Comparison operators.                                                                             |
| `value0`, `value1`                       | Right-hand side of the comparison.                                                                |

For a yes/no test, negation is `boolean: false`. What each key defaults to, and which
comparison operators exist, is under
[defaults and switched-off conditions](#defaults-and-switched-off-conditions).

**The complete list of condition types, what each one means, and how heavily the stock
AI uses each, is in [engine vocabulary](engine-vocabulary.md#build-condition-types).**
That document is generated from the engine's own enum table, so it is the authority; this
one deliberately does not duplicate it.

Two things about it worth knowing up front:

- The engine supports condition types that no shipped data uses. A `-` in the "Base AI"
  column of that table marks one that the base game's `pa/ai` and `pa_ex1/ai` never use;
  grep `pa/ai_queller` to see whether Queller does.
- An unrecognised `test_type` is not a load error. The engine logs
  `BuildCondition: Unknown condition type: %s` under `--ai-log` and the condition simply
  never passes, which is indistinguishable from a condition that is merely unmet. This
  is why a misspelt name can survive for years. A slip in letter case alone may not be
  one: see [defaults and switched-off conditions](#defaults-and-switched-off-conditions).

### How conditions are evaluated

**Reported (dev team).** Unless a passage is marked otherwise, this subsection is the PA
dev team's reading of the engine source, given on 2026-12-01; the per-test detail is from
the engine's main branch. This mod's maintainers found the order, the timing, and the
sharing the same in the source of builds 124756 and 124762, except as marked. None of it
was measured, and whether any of the cost is noticeable beside the rest of the AI's work
is unknown. Two parts are exceptions. The sources of the bullet on a field the test does
not read are answers of 2026-12-02 and 2026-12-03, and the cases it describes were seen in
games. The **Tested:** note on identical conditions is from games.

- **Order.** Conditions in a group run in file order and the group stops at its first
  failing condition. An item is accepted as soon as any one group passes.
- **Fabber and factory builds check `builders` first.** An AI none of whose units match
  an item's `builders` skips the item after a name check and never evaluates its
  conditions.
- **Platoon builds have no such filter.** Every AI that loads a platoon build checks its
  conditions every sim tick, whatever its faction. **`Read (source).`** It does so once
  for each planet, and only while that planet's [unit pool](#the-unit-pool) holds a unit.
  An entry with a priority of 0 is not checked, and one that has reached its
  `instance_count` is refused before its conditions are read.
- **Results are reused, in one of two ways.** A test is either recomputed every tick,
  with queries at the same simulation time sharing the result, or reused for two seconds
  of game time. Each result is cached per base, or, for a planet-wide test, evaluated
  against the planet's main base and shared by every base on the planet. The Evaluated column in
  [engine vocabulary](engine-vocabulary.md#build-condition-types) says which, per test.
  The dev team's first answer on this said most results are reused for two seconds; the
  per-test reference that followed marks most tests as every-tick, `AloneOnPlanet` and
  `CanFindPlaceToBuild` among them.
- **Identical conditions are shared.** Within one AI, conditions whose fields are all
  equal - strings compared case-insensitively, numbers exactly - are one instance with one
  cached result, even across build entries. A few tests are never shared; the Evaluated
  column marks them. So a count written `> 0` in one entry and `>= 1` in another is two
  instances, though both pass on the same counts.

  **`Read (source).`** What makes two conditions equal:

  - In builds 124755 to 124758, unit-type expressions are compared as text, without letter
    case. In builds 124761 and 124762, they are compared after they are read, so spaces,
    extra brackets, and the `UNITTYPE_` prefix don't separate two conditions either. The
    order of the operands does, in all of them.
  - The other text fields are compared as text without letter case, and their spaces
    count. `<` and `Less` are different.
  - `debug` is not compared. The first condition that loads decides it for all that share
    it.
  - From build 124761, the five metal-spot tests and the three energy-spot tests are
    shared only between entries with the same `to_build`, spelled in the same way, because
    they [judge a spot with that building](#a-bases-metal-and-energy-spots).
  - Two unit-map keys in `string0` that differ only in letter case are shared too, though
    [the key itself is case-sensitive](#defaults-and-switched-off-conditions). The
    spelling that loads first is the one used. So one wrong spelling can switch off the
    right one in another file, also when its own entry could never fire.

  **Tested:** on Steam's `labs` build 124751, on 2026-12-13, a unit-type expression is
  compared as text, so the same expression with its operands in another order is a second
  instance. In two AI-only skirmishes on Pax, a Q-Gold army held pairs of platoon entries.
  Both entries of a pair had `debug` on, but only the first entry's condition did, and
  each entry also held a count that never passes. The second entry printed its condition's
  result only when the two conditions were one instance, whose `debug` the first one
  loaded decides. In both games, two identical `UnitCountOnPlanet` conditions were one
  instance: the second entry printed at every check, 1,271 in the first game and 6,162 in
  the second. `Land & Commander` and `Commander & Land`, with the other fields equal, were
  not: the second entry never printed. In the first game, Gold's radar counts were still
  written `Structure & Recon` in one entry and `Recon & Structure` in another, and a pair
  with those two spellings was not one instance either. In the second, after they were
  written `Recon & Structure` everywhere, a pair with that spelling was. Letter case and
  spaces were not tried in a game.

- **A builder-dependent result can come from another builder.** The cache is per base, not
  per builder. For a test marked "uses the builder", a check at the same base and moment can
  return the result computed for a different builder, or for a different build entry if the
  condition is shared. `CanFindPlaceToBuild` is the one to watch: identical conditions in
  entries with different `placement_rules` can reuse each other's result within one tick at
  the same base (PA bugs 1796 and 2621). **`Read (source).`** Its [list of
  sites](#the-threat-rule-and-canfindplacetobuild) belongs to the entry, not to the unit, so
  name the unit of the entry's own `to_build` in `string0`.
- **A field the test does not read still separates two conditions.** `FactoryHasOpenSlot`
  and `FactorySlotsEmpty` are the case in this mod. A Nuclear Missile Launcher and an
  Anti-Nuke Launcher in one base both reach a missile entry with the bare condition, and
  the one checked first in a tick sets the answer for the other: a full nuke silo
  refuses the anti-nuke launcher its missiles (dev team, 2026-12-02, and seen in a game
  on the labs build, issue #205). The missile entries therefore set `string0` on these
  two tests to a value of their own for each faction and kind of silo, such as
  `mla-nuke`, `bugs-antinuke` or `exiles-nuke`. Entries with the same builder keep one
  value: the variants of one entry (`- Rush`, `- No Antis`), and the Exiles silo's two
  missiles. A value for each missile would change nothing, because each entry would
  still ask the silos of the base in the same order.
  Neither test reads `string0`, and `validate:schema` allows it on these two tests only.
  It also reports two entries that carry the same condition of these tests and have
  different builders, in any folder: an army that shares
  control with a Commander of another faction can own both factions' silos in one base
  (issue #420). Two silos of the same kind in one base still share, because they are
  builders of the same entry. With two full Nuclear Missile Launchers in one base, the
  one that had filled second fired and got no missile order until the other fired too
  (two of two games). When the one that had filled first fired, it got its order at
  once, and the full one got the same answer (one game). Both were seen on the labs
  build on 2026-12-03, issue #205; the **Tested:** note on `FactoryHasOpenSlot` has the
  counts. The dev team read the logs and confirmed the explanation: on each tick a base
  works out the answer for the first launcher it asks and gives that answer to the
  others. In the trials the launcher asked first was the one that had filled first.
- **What a recompute costs.** A unit-count condition walks every unit the AI owns. A
  pool-count condition walks only the pool. A threat condition reads values the AI
  already holds. `HasPersonalityTag` is cheaper than either count.
- **What costs nothing in play.** A platoon template no build forms is never evaluated.
  Its cost is memory and a slower AI start-up, because each AI keeps its own copy of
  everything it loaded.

The ongoing cost therefore follows how many _different_ conditions are actually reached,
not how many are written.

### Defaults and switched-off conditions

**Reported (dev team).** From the build-condition reference the PA dev team wrote on
2026-12-01 and corrected on 2026-12-03. It was read from `main`, the engine's current
development branch, and the dev team then checked it against the source of the public
release: see [which build a claim describes](#which-build-a-claim-describes). The dev
team tested nothing in it in a running game. The correction followed two games on the
labs build that disagreed with its notes on the two base counts and on the four
`WithoutPresence` tests. A second correction the same day, after a game on the labs
build that agreed with the reference (GW-AI-Overhaul issue #774), reworded the base
check and the reset of the main base. Several of the reference's failure cases have a matching message in the
binary the vocabulary is extracted from: the `BuildCondition: Unknown ...` strings in
[section 12](#12-diagnostics), and `Invalid compare type passed into compare()`.
`npm run refresh:vocabulary` asserts each of them.

| Key                                      | If omitted                                                                          |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| `test_type`                              | The condition switches off.                                                         |
| `string0`, `string1`, `string2`          | Empty. Whether that matters depends on the test.                                    |
| `unit_type_string0`, `unit_type_string1` | An empty set: a count is 0, and a "have seen" test never true.                      |
| `compare0`                               | No comparison: a test that compares always fails, and logs an error at every check. |
| `compare1`                               | Nothing. No test reads it.                                                          |
| `value0`, `value1`                       | `0`.                                                                                |
| `boolean`                                | `false`.                                                                            |

- **An omitted `boolean` is `false`.** A yes/no test passes when the measured fact
  equals `boolean`, so `{ "test_type": "AloneOnPlanet" }` passes when the AI is _not_
  alone. Neither the stock AI nor Queller omits `boolean` on a yes/no test, so no
  shipped data shows which way it goes.
- **Some tests ignore `boolean`, and some give it a meaning of their own.** `false`
  does not invert a test that ignores it. On the unit-count tests it selects which
  units count; on the attack tests it selects a rally point. The Reads column in
  [engine vocabulary](engine-vocabulary.md#build-condition-types) lists `boolean` only
  where a test reads it.
- **Names are matched case-insensitively.** That covers `test_type`, the comparison
  operators, influence types, world layers, alliances, task names and personality tags.
  A unit-map key in `string0` is the exception: it is case-sensitive. So a
  condition written `UnitCountonPlanet` works.
- **`==` and `!=` exist**, beside `<`, `<=`, `>` and `>=`. The word forms are in [engine
  vocabulary](engine-vocabulary.md#comparison-operators). **`Read (source).`** Both
  compare the exact numbers, with no tolerance, so don't use them on a ratio or a threat.
- **Write `boolean` and `debug` without quotes. `Read (source).`** Any text that is not
  empty is read as true, `"false"` included. `value0` and `value1` accept a number in
  quotes, but any other text gives 0. The names of the keys themselves are case-sensitive.
- **A test on a base fails on a planet where the AI has no base. `Read (source).`** Only a
  platoon build can meet this. It fails with `boolean` true and with `boolean` false. That
  goes for the unit counts in and around a base, `BaseThreat`, `BaseThreatRatio`,
  `BaseThreatened`, `IsMainBase`, `DistFromMainBase`, `DistFromNearestEnemyThreat`,
  `CanDeployLandFromBase`, `CanDeployNavalFromBase`, and the `BaseHasEmpty` spot tests.
  `AllMetalSpotsFull` and `AllEnergySpotsFull` read as true there.
- **Switched off is permanent.** A condition switches itself off when it holds a name it
  cannot resolve: an unknown test, comparison operator, influence type, world layer,
  alliance or task name, or a unit-map key that does not map to exactly one unit where
  one is needed. It then fails for the rest of the game. Because identical conditions
  are shared, every build entry that uses the same condition fails with it. An
  unrecognised `compare0` or `compare1` switches a condition off even on a test that
  compares nothing.

The reference also lists a `debug` key on a condition, which prints the condition's result
each time it is checked when the build entry's own `debug` is true as well. The dev team
confirmed that the public release reads both, and both were seen working on the labs build
on 2026-12-01. With both `--ai-log` and `--ai-debug` the server log prints
`Army: <ai> - <ai> <planet> <entry name> <test_type> true` or `false` at every check, and
for a false result a second line,
`BuildItem [<entry name>] condition [<test_type>] returned false`. On the labs build on
2026-12-03, a client started with `--ai-log` and without `--ai-debug` printed only the
second line, so a log with `BuildItem` lines and no condition lines points to the launch
options, not to the data. **`Read (source).`** `--ai-debug` alone prints neither line. The
second one needs only `--ai-log` and the entry's own `debug`, so it names each condition
that fails, also one with no `debug`. A condition that has switched itself off prints only
the second line. Neither key is in the binary's key runs that the whitelists are extracted
from, so they are whitelisted as documented values, and `validate:schema` rejects a
`debug` that is left `true`.

### Which build a claim describes

What these documents say about the engine comes from more than one build of it.

| Build                          | What comes from it, or how it differs                                                                                                                                                                                        |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Release, 124731                | What "the release" and "the public release" mean in these documents, unless a                                                                                                                                                |
|                                | passage names another build. The `target_layers` **Tested:** note of                                                                                                                                                         |
|                                | 2026-12-07 is from games on it.                                                                                                                                                                                              |
| CEF beta, 124739               | The same as the release for build conditions.                                                                                                                                                                                |
| Steam `labs`, 124743           | The **Tested:** notes of 2026-12-02 and 2026-12-03 in the engine vocabulary                                                                                                                                                  |
|                                | are from games on it.                                                                                                                                                                                                        |
| Steam `labs`, 124749           | The `target_layers` **Tested:** note of 2026-12-07 is also from games on it.                                                                                                                                                 |
| Steam `labs`, 124750           | The stock `target_layers` lists are read from its data. The operator order                                                                                                                                                   |
|                                | **Tested:** notes of 2026-12-10 for the `unit_type_string0` of                                                                                                                                                               |
|                                | `UnitCountOnPlanet`, unit maps and templates are from games on it, and the                                                                                                                                                   |
|                                | factory item **Tested:** note of 2026-12-10 is from games on it.                                                                                                                                                             |
| Steam `labs`, 124751           | The operator order **Tested:** notes of 2026-12-10 for `unit_type_string1`,                                                                                                                                                  |
|                                | placement rules, the other build-condition fields and `buildable_types`, the                                                                                                                                                 |
|                                | placement and `UnitCountInCelestialTransit` **Tested:** notes, and the                                                                                                                                                       |
|                                | **Tested:** notes of 2026-12-11 on `Enemy`, spaces and transit, and the                                                                                                                                                      |
|                                | **Tested:** note of 2026-12-13 on identical conditions, are from games on it.                                                                                                                                                |
| Steam `labs`, 124753           | The stock threat values that the rules of 2026-12-16 are compared with are                                                                                                                                                   |
|                                | from a server log of it.                                                                                                                                                                                                     |
| Steam `labs`, 124754           | The **Tested:** notes of 2026-12-16 on a land unit on a planet-move task and                                                                                                                                                 |
|                                | on an extractor key that names no unit are from games on it. The dev team read                                                                                                                                               |
|                                | its source, with `main`, for the answers of 2026-12-16 on threat values, the                                                                                                                                                 |
|                                | networks and the expression parser, and for those of 2026-12-16 and 2026-12-17                                                                                                                                               |
|                                | on metal and energy spots.                                                                                                                                                                                                   |
| Steam `labs`, 124755           | The dev team read its source, with that of 124757, for the answer of                                                                                                                                                         |
|                                | 2026-12-23 on a base's metal spots.                                                                                                                                                                                          |
| Default Public Branch, 124756  | One of the two builds that every **`Read (source).`** claim was read from. The AI behaves the same in 124755 and 124757.                                                                                                     |
| Steam `labs`, 124757           | The dev team read its source, with that of 124755, for the answer of                                                                                                                                                         |
|                                | 2026-12-23 on a base's metal spots, and alone for its answers of 2026-12-24 on                                                                                                                                               |
|                                | where three platoon tasks go, on `AreaBuild`, on moving the Commander off a                                                                                                                                                  |
|                                | planet, and on nuke targets. Every **Tested:** note from 2026-12-23 to                                                                                                                                                       |
|                                | 2026-12-25, and all that was seen or measured on those days, is from games on                                                                                                                                                |
|                                | it.                                                                                                                                                                                                                          |
| Steam `labs`, 124758           | Every **Tested:** note from 2026-12-26 to 2026-12-28 that names no other                                                                                                                                                     |
|                                | build, and all that was seen or measured on those days, is from games on it.                                                                                                                                                 |
| Steam `labs`, 124761           | The **Tested:** notes of 2026-12-28 on unit-type expressions, on [one usable fabber entry](#one-usable-fabber-entry), on metal and energy spots, and on placement rules for an extractor are from games on it and on 124758. |
| Steam `labs`, 124762           | The build the whitelists, layout claims, and error strings were last read from, and the other build that every **`Read (source).`** claim was read from. Its AI is the same as that of 124761.                               |
| Steam `labs`, 124763           | Its AI code is the same as that of 124762. The **Tested:** notes that name it are from games on it.                                                                                                                          |
| `main`, the development branch | Every `Reported (dev team)` claim that names no other build.                                                                                                                                                                 |

These documents do not record which build players have now, because each PA update changes
it. To find it, set Steam to the Default Public Branch and read `version.txt`, in the
folder above `media`. To check only whether players have the labs build, compare the
`buildid` of the `public` and `labs` branches at
<https://api.steamcmd.net/v1/info/386070>, a third-party copy of Steam's data. If the two
are the same, players have the labs build; if not, they have another one. A `buildid` is
Steam's own number, not the PA build number.

**Reported (dev team).** The dev team said on 2026-12-01 that their answers were read
from `main`, then checked the build-condition reference against the source of the public
release. For build conditions, the builds of that day differed in the first two of these ways:

- **Metal spots, on `main` that day and in build 124755 and later.** These builds put a
  metal spot on a base's [kept list](#a-bases-metal-and-energy-spots) only if its centre
  is inside the base's radius. The other builds of that day searched a square box around
  that radius, so they could take a spot up to about 1.7 base radii away. The metal-spot
  tests read that list, so a base can count fewer spots on the newer builds and be full
  earlier. The same change decides in the same way which intel points count as having
  metal. So `HaveFullPlanetIntel` is a little easier to reach, and the AI's
  start-location and expansion counts shift. The dev team read 124755 and 124757 for this
  on 2026-12-23. The builds between 124743 and 124755 were not compared.
- **Energy spots, from build 124743.** That labs build is the first one known to have the
  energy-spot tests, and the others of that day did not: `AllEnergySpotsFull`,
  `BaseHasEmptyEnergySpot` and `CanFindEnergySpotToBuild`. Every later build that
  `npm run refresh:vocabulary` has read has them too. On a build without them, a
  condition that uses one is an unrecognised test, so it never passes.
- **The metal and energy tests, from build 124761.** They judge a spot with the building
  that the entry builds, and an army has only the kinds of spot that it can build on. See
  [a base's metal and energy spots](#a-bases-metal-and-energy-spots).

Two more differences of that day change what the AI gets to see, not how a condition
works. An allied radar jammer hides a unit from enemy radar, where the release honoured
only the owner's own jammers. And a unit removed outright, not killed in the normal way,
is remembered until the AI sees it is gone, where the release forgot it at once.
**`Read (source).`** Both hold in builds 124756 and 124762.

How the engine takes a mistake in a unit-type expression has changed since, and is not
part of that comparison. See [mistakes in an expression](#mistakes-in-an-expression).

Everything else in the reference is the same in the release: every test, field and
default, the `debug` key, and the world layers and task name that the binary's runs
lack - see [engine vocabulary](engine-vocabulary.md#world-layers).

Two limits remain. That statement covers build conditions. Of the dev team's other
answers, threat memory, base selection, the unit pool, `micro_type`, `neural_data_mod`,
network loading, and the planet weapon and planet launch were each confirmed the same in
the release; the first answers, on the area `BaseThreat` covers, `PlanetIsMainEcoBase` and
what `Economy` and `EconomyProduction` score, were read from `main` and not compared, as
was the answer of 2026-12-11 on [assisters](#assisters). **`Read (source).`** Builds
124756 and 124762 are the same in nearly all of these. [When the main base
moves](#a-bases-metal-and-energy-spots) is one point that differs. That does not make each
answer right: where the source corrects one, the section on its subject says so, and
[threat memory](#threat-memory) has the most corrections. And the labs binary is the
source of every whitelist only because the install behind `npm run refresh:vocabulary` was
on that branch, so a whitelist can hold a value that the Default Public Branch does not
have yet. The energy-spot tests were such a case until 124755 reached that branch on
2026-12-17.

### Filtering a faction's platoon builds

**Reported (dev team).** The PA dev team's reading of the engine source, 2026-12-01; not
measured.

A mod that adds a faction ships its own build lists into a shared AI tree. Its fabber and
factory builds are fenced off by `builders`, which costs another faction's AI only the
name check. Its platoon builds are not, so every AI in the tree evaluates them. The
advice below is about that cost only: [section 8](#8-unit-maps) still describes how a
faction's content is gated for correctness.

- A filter has to lead **every** group, because any one passing group accepts the item.
- The filter does not need to be a separate condition. If the first condition of each
  group already names the faction's `Custom` type and is written identically in every
  build, it is computed once, shared, and fails as cheaply for another faction's AI as a
  dedicated pre-check would.
- A dedicated pre-check that names only the faction's `Custom` type pays off in two
  cases: when the conditions after it differ from build to build, or when a condition
  that is expensive or recomputed every tick would otherwise run before them.
- Keep the full check even then. Having some of the faction's units in the pool does not
  mean having the right ones.
- Filter on a pool count, not a unit count. A personality-tag test is cheaper than
  either, if the faction's AI personality carries a tag.

### What the influence types score

With `--ai-debug`, the server logs one line for every unit spec when the first AI brain
starts: the spec path, the unit's reach, and its value on each influence type. The rules
below say how the engine works those values out.

**Reported (dev team), 2026-12-16.** The PA dev team's reading of the engine source, the
same on the labs build 124754 and on `main`, and not run. This mod's maintainers found the
same rules in builds 124756 and 124762. The engine works out a unit's values once for each
spec, from its unit types and a few spec keys, so the rules apply to a mod's units as they
do to the base game's. They agree with the logged line of every stock unit: see [the
comparison](#the-rules-against-the-logged-values) below. The dev team's answer of
2026-12-09 on `Artillery`, and the games of 2026-12-08 and 2026-12-11, follow the rules.

#### Health types

`Land`, `Air`, `Naval`, `Sub`, and `Orbital` are health. Each has its own test, and each
test that a unit passes puts the unit's `max_health` on that type, so a unit can score on
more than one.

| Type      | The unit's types must match                                                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Land`    | `Mobile & Land`, or `Structure & Teleporter`, or `Structure & Defense` with none of `Artillery & Advanced`, `Tactical`, `Nuke`, `NukeDefense`, `Orbital` |
| `Air`     | `Mobile & Air`                                                                                                                                           |
| `Naval`   | `(Mobile & Naval) - Sub`                                                                                                                                 |
| `Sub`     | `Mobile & Sub`                                                                                                                                           |
| `Orbital` | `Mobile & Orbital`, or `(Orbital & Structure) - Land`, or a unit cannon                                                                                  |

- **A structure never scores on `Air`, `Naval`, or `Sub`**, and its layer types play no
  part in the `Land` test. The torpedo launchers and the sea mine carry `Naval` and score
  on `Land`. The Pelter, the Lob, the Umbrella, and the teleporter carry no layer type
  and score on `Land` too.
- **A ground structure with neither `Defense` nor `Teleporter` has no health value.**
  That is every factory, the radars, the walls, and the economy structures. The Holkins
  (`Artillery & Advanced`), the Catapult (`Tactical`), and the anti-nuke launcher
  (`NukeDefense`) carry `Defense`, and their other types leave them out.
- **An `Orbital` structure without `Land` always scores**, on `Orbital`, with or without
  `Defense`: the Anchor, the Jig (`mining_platform`), and the Orbital Factory. The test
  goes by the type, not by where the unit is. The Orbital Launcher carries `Land` as
  well, and scores nothing.
- **A unit cannon is any unit with `Factory`, `Artillery`, and `Advanced`.** It scores
  its health on `Orbital`, because it sends units to other planets. The stock Unit Cannon
  has no `Defense`, so it has no `Land` value.
- **A submarine scores on `Sub` only**, because the `Naval` test leaves out every unit
  with `Sub`. The Slammer (`assault_bot_adv`) carries `Land` and `Sub` and scores on
  both.

#### Damage types and marks

- **`AntiSurface`, `AntiAir`, `AntiSub`, and `AntiOrbital` are damage per second** against
  that kind of target: [how a weapon's damage is scored](#how-a-weapons-damage-is-scored)
  has the sum. A weapon scores its full value on each of them that it can hit.
- **The weapon's `target_layers` decide which. `Read (source).`** `WL_Air` gives
  `AntiAir`, `WL_Underwater` gives `AntiSub`, and `WL_Orbital` gives `AntiOrbital`. Any of
  `WL_LandHorizontal`, `WL_LandVertical`, `WL_Structure`, and `WL_WaterSurface` gives
  `AntiSurface`. A combined name counts as what it contains, so `WL_AnyWater` gives
  `AntiSurface` and `AntiSub`. A weapon with only `WL_DeepWater`, `WL_Seafloor`, or
  `WL_Lava` scores nothing.
- **A structure with `Artillery`, `Tactical`, `Nuke`, or `NukeDefense` adds weapon damage
  only if it is `Artillery & Basic` or `Tactical`.** So the Pelter and the Catapult add
  their damage, and the Holkins and the Unit Cannon do not. This test and the health
  test are separate: the Catapult has damage and no health.
- **`Artillery` is 1** for each structure with `Artillery` or `Tactical` and at least one
  weapon with ammo. A mobile unit, mobile artillery included, scores 0.
- **`Nuke` is 1** for a unit with the `Nuke` type and at least one weapon, and
  **`AntiNuke` is 1** for a unit with `NukeDefense` and at least one weapon. `Nuke` is
  checked first, so a unit with both types gets `Nuke` only. The weapons of such a unit
  add no damage and no reach, and a structure with either type has its build arm
  ignored. The Manhattan (`tank_nuke`) has no `Nuke` type and is scored as any other unit
  with a weapon.
- **`AntiPlanet` is not a unit-type test.** It is 1 for each weapon whose first ammo has
  a `planet_impact_spec`. In the base game that is the Ragnarok's weapon. The structures
  whose weapon damage is skipped get none. The Halley and the Catalyst have no weapon and
  score 0.
- **`Commander` is a fixed 100000** for each unit with the `Commander` type.
- **A mobile unit adds 1 to `AntiSurface` for each build arm that can reclaim units**: an
  arm whose `reclaim_layers` include a surface layer and whose `reclaim_types` include
  `Unit` or `Friendly_Commander`. The unit needs no `Fabber` type, so the combat
  fabricators score it. The orbital fabber's arm reclaims only wreckage and features, and
  scores 0. A Commander's arms are skipped.
- **A tool that is neither a weapon nor a build arm is ignored.** That includes the
  capture arm.

#### How a weapon's damage is scored

**`Read (source).`** A weapon scores its `rate_of_fire`, times its `projectiles_per_fire`,
times the damage of one shell. The weapons of a unit add up.

- **The damage of one shell is `damage`, plus a share of the splash**: `splash_damage`
  times `full_damage_splash_radius`, divided by 100. An ammo that sets no
  `full_damage_splash_radius` uses its `splash_radius`. So a splash with a radius of 100
  counts once in full, and one with a radius of 10 counts a tenth.
- **Burn damage counts only for an ammo with no `splash_damage`** that has a
  `damage_volume` and a `full_damage_splash_radius` above 0. It then adds `burn_damage`
  times that radius, divided by 100.
- **A weapon with a `damage` of 0 scores 0**, whatever its splash or burn.
- **`projectiles_per_fire` is 1** unless the unit's entry for the tool sets it, and never
  more than the number of muzzle bones in that entry.
- **A charge or a magazine seldom counts.** A weapon with an `ammo_source` of `energy` or
  `metal` has its rate limited to the larger of two numbers: `ammo_capacity` divided by
  `ammo_per_shot`, and `ammo_capacity` divided by `ammo_demand`. That lowers the rate of
  the Bumblebee and the Icarus. It does not for the Commander's Uber Cannon, which counts
  as one shot a second although it needs 4 seconds to charge. That is 735 of the
  Commander's 1145 `AntiSurface`.
- **Only the first ammo that loads counts**, and these play no part: `reload_rate`,
  `fire_delay`, `armor_damage_map`, `spread_fire`, `carpet_fire`, `manual_fire`,
  `self_destruct`, and `exclude_unit_types`.

**Tested:** on Steam's `labs` build 124762, on 2026-12-30, from the server log of a game
with faction mods. Worked out from the unit specs, these rules gave the logged value of
all 583 units, 208 of them stock.

#### Economy types

`Economy` is the sum of these parts, for a unit that is not a Commander:

- **A build arm** adds its `construction_demand.metal` times 20 for a unit with `Fabber`,
  and times 10 for any other builder, such as a factory or a combat fabricator. Only the
  unit's highest arm counts. A unit cannon's is doubled.
- **Production** of any metal or energy adds the larger of the metal times 25 and the
  energy divided by 100. A structure adds the same amount to `EconomyProduction`. A
  mobile producer adds nothing there.
- **A unit with either** also adds its `build_metal_cost` divided by 100, once. The
  code has one test for it: a build arm or production. The dev team's first answer gave
  this part in both rows, and a second answer the same day corrected it. The one stock
  unit with both, the debug `avatar_factory`, logs it once: its `Economy` is 350006 on
  the labs build 124743 with no mods and on 124753.

One of these types then replaces the sum. Where a unit matches more than one row, the
lowest row in the table wins:

| Types                                                                     | `Economy`                  |
| ------------------------------------------------------------------------- | -------------------------- |
| `Teleporter`                                                              | 100                        |
| `ControlModule`, `PlanetEngine`, or `Structure & Advanced & SelfDestruct` | 15000                      |
| `Transport`                                                               | 10                         |
| `Recon` or `Scout`                                                        | 5 with `Basic`, 10 without |

The third member of the 15000 row is the Ragnarok in the base game. A mod's advanced
structure with `SelfDestruct` gets the same value. A Commander's build arms and
production are skipped, so `Economy` can be zero on a planet the Commander stands on.

#### Reach

- **Reach starts as the longest `max_range` of the unit's weapon tools.** The range is
  read before the ammo is, so a weapon counts whatever its damage, its `self_destruct`
  and `manual_fire` settings, its target layers, and its anti-entity targets. A
  self-destruct timer that deals no damage counts. The weapons of a `Nuke` or
  `NukeDefense` unit are not read. A `death_weapon` is not one of the unit's tools: it
  gives no reach and no value.
- **Reach is then set to 5**, whatever the weapons, for each of these: a unit other than
  a Commander with any `production`, and a unit that matches a row of the `Economy` table
  above. The rule changes only the reach: the unit's other values are scored as they are
  without it. So the Icarus (`solar_drone`) scores its `AntiAir` with a reach of 5, where
  its weapon reaches 105, and the Pelican (`transport`) has a reach of 5, where its
  weapon tool has a range of 75.
- **Reach is never below 1.** A build arm does not change it, so a factory has a reach of
  1, and a fabber has 1 or its weapon range.
- **The Commander exception is in the production rule only.** A Commander has
  `production` and keeps its weapon reach: 160 for the playable Commanders. A Commander
  with `Teleporter`, `Transport`, `Recon`, or `Scout` would get 5.
- **One reach carries all of a unit's values.** The threat memory holds one entry for a
  unit, with one reach and its 16 values. A query tests that reach and then takes the
  value it asked for. So a long reach places the unit's health and `Economy` as far out
  as its damage: `BaseThreat` with `Orbital` counts the 18000 of a remembered enemy Unit
  Cannon at a base 4000 from it.
- **The overlap is all or nothing.** Once the unit's reach circle overlaps the query's
  circle, the query gets the unit's full value. There is no share by distance and no
  falloff inside the circle. Only time lowers a value
  ([threat memory](#threat-memory)).
- **Distances are exact, and measured along the planet's surface.** The memory is a list
  of units, not a grid, and nothing is rounded: a reach of 1 and a reach of 5 differ by 4
  in every query. A unit in orbit is measured from the point below it, with a limit (next
  bullet). A reach longer than about half the planet's circumference, less the query's
  radius, covers the whole planet.
- **A query finds a unit in orbit over a smaller area on the ground. `Read (source).`**
  The radius and the reach must also cover the distance at orbital height, which is 400
  up. So the circle on the ground shrinks by the planet's radius divided by that radius
  plus 400. On a planet of radius 500, a query of 141 finds an orbital unit with a reach
  of 5 up to about 80 from its centre, and a land unit up to 146. On a bigger planet the
  difference is smaller.
- **Why the reach is fixed at 5 is not known.** Asked on 2026-12-16 whether it is
  intended, also for a unit with a weapon that deals damage, the dev team said that no
  statement of intent exists: the code has no comment on those lines, and they have not
  changed since the source came into the team's repository. No change to the reach rules
  is planned or decided.
- **A mod can use `production` to hold a unit's reach at 5.** An energy production of 1,
  `"production": {"energy": 1}`, does it, as on the turret copies below, and the dev team
  says it works on the labs build 124754 and on `main`. It also adds the unit's
  `build_metal_cost` divided by 100, and 0.01, to `Economy`, and on a structure 0.01 to
  `EconomyProduction`.
- **The long reach of a tool that only changes the unit's form is PA bug 2019.** On
  2026-12-16 the dev team said that a rule is feasible, as a small change to the threat
  scoring: a tool with `self_destruct` and zero ammo damage would stop feeding reach.
  The rule is not written, and when it lands is not decided. Keep `production` on such a
  unit until a build has the rule.
- **For that rule, zero damage is to mean no damage of any kind but burn**, on the first
  ammo the tool lists. Burn is left out because an ammo that inherits from
  `/pa/ammo/base_ammo/base_ammo.json` has `burn_damage` 15 and `burn_radius` 2 unless it
  sets its own, and the ammo of the form-change tools in Exiles and Bug Faction does not.
  Set both to 0 on such an ammo unless the burn is wanted.

So a threat ratio such as an enemy's `Land` over the AI's own `AntiSurface` is health
divided by damage per second: roughly the seconds it would take to kill what the enemy
has.

#### What reads reach

**Reported (dev team), 2026-12-16.** From the same reading of the source. The readers are
the same on the labs build 124754 and on `main`. This mod's maintainers found the same
ones in builds 124756 and 124762, and corrected the bullets on the Commander and on path
cost.

The threat memory answers two kinds of query. One counts a unit when its reach circle
overlaps the query's circle, and only this kind uses reach. The other counts a unit when
its position is inside the query's circle. The planet and system totals and the
enemy-presence lists add up whole planets and use neither.

These read by reach:

- **The base status check**: the enemy `AntiSurface` and the allied `AntiSurface` in the
  base's outer circle. The allied structures' figure that it compares them with is by
  position.
- **`BaseThreat` and `BaseThreatRatio`**, over the base's outer circle.
- **The base threat response.** It compares the enemy `Land`, `Naval`, and `Air` in the
  base's outer circle with the allied `AntiSurface` and `AntiAir` there, and orders bases
  by the allied `Economy` there. At a base that is not near the main base or the main
  economy base, the comparison, with the pool's own units counted, decides whether they go.
  It never decides how many: [they all go](#the-base-threat-response). Its target pick takes the enemy
  `AntiSurface` units whose reach overlaps the base outer radius around the destination.
- **The `threat` rule in `placement_rules`**, with the rule's own `radius` and
  `influence_type`, against enemies.
- **The Commander's danger check.** The enemy `Land` and `Naval` within the base outer
  radius of the Commander are compared with half the Commander's own `Land`. At that much
  or more the Commander counts as in danger and keeps closer to its rally point. Its
  attack decision at the rally point adds the enemy `Land` there, by reach, to every
  influence type of the hostile units that stand there. What each makes it do is under
  [when a Commander drops its build](#when-a-commander-drops-its-build).
- **Every platoon's path cost.** Each step of a planned route is charged for the threat
  whose reach overlaps it. A land attack is charged for the enemy `AntiSurface`, and
  bombers and fighters for the enemy `AntiAir`, five times over. Nothing is taken off for
  cover by the AI's own side. The others are charged for the enemy threat less the allied:
  scouts, orbital fighters, and orbital lasers five times over; builders, the give-up
  task, naval attacks, and the base threat response twice over. They are charged for the
  type that hits their way of moving, which is `AntiSub` for every ship, on the surface or
  below. A naval attack is charged for `AntiSurface` too.
- **Where a platoon runs to.** A land platoon retreats to the nearest other Active base
  whose outer circle holds allied `AntiSurface` above 0. Bombers and fighters need allied
  `AntiAir` there. With no such base they go to the main base, whatever its threat.
- **The give-up destination**, for a fabber that self-destructs into the enemy:
  `Economy` within 100 of the attack place, then within 50.
- **The nuke's count of anti-nukes at a target**: the enemy `AntiNuke` whose reach
  overlaps 5 around the target. A `NukeDefense` unit has a reach of 1, so this finds
  only an anti-nuke at the target itself. The AI also estimates likely anti-nukes from
  the anti-nuke spec's weapon range, without the threat memory. For the rest of the
  search, see [how a nuke picks its target](#how-a-nuke-picks-its-target).
- **The landing site on another planet.** Any enemy `AntiOrbital` rules a site out. The
  enemy `AntiSurface` and `AntiAir`, less the allied figure, within the base radius rank
  the sites. A landing at the AI's own main base skips this check:
  [which base an item is measured against](#which-base-an-item-is-measured-against).

Everything that asks for a base's status reads reach through it. Three rules use it:

- **Only an Active base will do** for `BaseThreatened`, a fabber's choice of base, the
  land, bomber, and fighter retreat, and the expansion and factory conditions that look at
  the active bases. The retreat has one exception: with no other base that fits, the main
  base will do in any status.
- **Any base that is not Inactive will do**, so an Alerted or a Threatened one too, for
  the land and orbital help requests, the landing site, the choice of a new main base when
  the old one is Inactive, and `NoWhereToRun`.
- **An Active or an Alerted base will do** for the moves of the main base for spots and
  for a factory.

These do not read reach:

- **`PlanetThreat`, `SystemThreat`, `GravWellThreat`, `PlanetHighestEnemyArmyThreat`,
  the planet threat ratios, and the focus-target threat.** They are whole-planet totals.
- **The enemy-presence tests.** They read lists by unit type for each planet.
- **The figures of the land and orbital help requests.** They are planet totals, plus
  0.1 times the enemy `Economy` on the planet.
- **The places the attack conditions and the attack tasks consider, and the unit
  cannon's target pick.** They read the AI's intel points. Each intel point collects
  the units positioned within about 1.4 times the intel spacing. The expansion site and
  the nuke's military score read the same data.
- **A platoon's decision to run away**, which is made from the units around it, and step
  3 of an [air-support request](#air-support-requests).

The AI's own units and its allies' units are in the same memory, with the same reach
rule. "Allied" in these queries means the AI and its allies.

#### What a mod's unit needs

These follow from the rules above:

- A mobile unit needs `Mobile` and its layer type to have a health value.
- A ground structure needs `Defense` or `Teleporter` to have one. Without either, the
  `Land` threat tests do not see it.
- A nuke launcher needs `Nuke`, an anti-nuke unit needs `NukeDefense`, and each needs a
  weapon.
- **`Read (source).`** A nuke missile needs the `signal_type` `"nuke"` in its ammo.
  Without it the AI does not notice the hit: `HaveHadANukeEvent` stays false, and nothing
  is wiped from [its memory](#threat-memory). The nukes of Legion, Bugs, and Exiles have
  it.
- A weapon's score can be far from what the weapon does: see [how a weapon's damage is
  scored](#how-a-weapons-damage-is-scored). Damage that sits only in the splash or the
  burn scores 0, so give the ammo a `damage` above 0. A weapon that charges for long, or
  empties a small magazine, scores as if it fired all the time. A bonus in
  `armor_damage_map` is not seen.
- A unit with `Factory`, `Artillery`, and `Advanced` is scored as a unit cannon, and a
  structure with `Advanced` and `SelfDestruct` as a Ragnarok, whatever the unit is.
- `Scout`, `Recon`, `Transport`, and `production` each cut the unit's reach to 5, so the
  AI counts every one of its values only within 5 of it.
- A weapon tool with a long `max_range` gives the unit that reach for every value,
  whatever the tool does. On 2026-12-08, on the labs build 124749, the Exiles Ambush
  Turret showed the cost: its self-destruct timer tool has a range of 5000 and the
  turret scores `AntiSurface` 225, and after an AI saw one open turret its main base
  stayed out of Active and its fabbers stopped building. `production`, as above, holds
  such a unit's reach at 5.

#### The rules against the logged values

On 2026-12-16 the rules above were applied to the unit specs of the labs build 124754 and
compared with the unit lines of a server log from the labs build 124753, from a game with
faction mods loaded. For each of the 208 stock unit paths in that log, the rules gave the
logged value on the five health types, on `Commander`, `Nuke`, `AntiNuke`, `Artillery`,
`AntiPlanet`, `Economy`, and `EconomyProduction`, and the logged reach. Every structure
whose weapon damage the rules skip logged no damage, and every unit with no weapon logged
the `AntiSurface` that the reclaim rule gives. The damage values of the other units were
worked out on 2026-12-30, on build 124762, and agree too: see [how a weapon's damage is
scored](#how-a-weapons-damage-is-scored).

This is agreement, not a test of each rule. The stock units cannot tell most of the rules
from a simpler one: no stock structure has both `Defense` and `Nuke`, for example, no
stock unit has both `Nuke` and `NukeDefense`, and no Commander is a `Transport`. A copy
of a unit with one type changed, as in the turret copies below, would test a rule.

**Reported (dev team), 2026-12-09.** The PA dev team's reading of the engine source on
`main`: which units get the `Artillery` mark, which artillery adds to `AntiSurface`, and
that the engine never reads the `Artillery` map back. Only AI files that name
`Artillery` use it, so what it does is up to their rules. The answer also says a mobile
unit, mobile artillery included, gets no mark and adds only its damage, naming
`AntiSurface` and `AntiAir`. It was given about `Artillery` and nuke threat, so those
two are not a full list: the logged values below show mobile units on `AntiSub` and
`AntiOrbital` too.

Tested 2026-12-08 on the labs build 124749, from the `--ai-debug` values with Exiles
loaded:

| Unit                                       | Kind                         | Reach | `Artillery` | `AntiSurface` |
| ------------------------------------------ | ---------------------------- | ----- | ----------- | ------------- |
| Pelter (`artillery_short`)                 | basic Artillery structure    | 240   | 1           | 61.2          |
| Holkins (`artillery_long`)                 | advanced Artillery structure | 600   | 1           | 0             |
| Unit Cannon                                | advanced Artillery structure | 5000  | 1           | 0             |
| Catapult                                   | advanced Tactical structure  | 280   | 1           | 250           |
| Sheller (`tank_heavy_mortar`)              | mobile artillery             | 260   | 0           | 101           |
| Grenadier (`bot_grenadier`)                | mobile artillery             | 140   | 0           | 60            |
| Exiles Ambush Turret (deployed)            | structure                    | 5000  | 0           | 225           |
| Nuclear Missile Launcher (`nuke_launcher`) | nuke structure               | 1     | 0           | 0             |
| Anti-Nuke Launcher (`anti_nuke_launcher`)  | anti-nuke structure          | 1     | 0           | 0             |
| Ward (`tank_anti_nuke`)                    | mobile anti-nuke             | 1     | 0           | 0             |

The Ambush Turret's reach is its zero-damage self-destruct recover tool's `max_range`.
The nuke launcher scores 1 on `Nuke`. The anti-nuke launcher and the Ward score 1 on
`AntiNuke`. Mobile units also score on `AntiSub` and `AntiOrbital`: the Sheller 101 and
the Bumblebee (`bomber`) 429.25 on `AntiSub`, the Avenger (`orbital_fighter`) 40 on
`AntiOrbital`.

The Sheller and the Bumblebee score 100.75 and 427.83 with no mods, by the [damage
rules](#how-a-weapons-damage-is-scored). Exiles replaces their ammo, and that of the heavy
bomber (`bomber_heavy`), which scores 5250 with Exiles and 2625 without. So read the
numbers for a threshold from a log with the mods that it is meant for.

Tested 2026-12-11 on the labs build 124751, with Exiles 0.8.5.4: copies of the deployed
Ambush Turret in the unit list, one unchanged and the others with one change each. The
unchanged copy logged a reach of 5000. `production` of 1, 0.01, or 0.001 energy,
`production` of 1 metal, the `Scout` unit type, and the `Recon` unit type each logged a
reach of 5, with `Land` 1500 and `AntiSurface` 225 as before. Production also added
`Economy` and `EconomyProduction` (2.26 and 0.01 for 1 energy), and `Scout` and `Recon`
added `Economy` 5. These logged 5000 still: `production` of 0 energy, the `Economy`,
`EnergyProduction`, `Radar`, and `SelfDestruct` unit types, a radar observer, and
`storage`. The turret is a `Basic` structure with `Defense`, so each result is what the
rules above give: `Scout` and `Recon` set `Economy` to 5 on a `Basic` unit, and
`SelfDestruct` sets the reach to 5 only on an `Advanced` structure. These copies did not
show why the transports, the teleporter, the Halley (`delta_v_engine`), the Catalyst, and
the Ragnarok log a reach of 5, or what gives a factory, an economy structure, or a radar
on the ground its 0 health. The rules above answer both, from the source: no copy has
tested those rows.

**Reported (dev team), 2026-12-16.** Four stock units take a reach above 1 from a weapon
and score no damage: the Holkins, the Unit Cannon, the Lob (`artillery_unit_launcher`),
and the Typhoon (`drone_carrier/carrier`). The other stock units that score no damage
and have a reach above 1 have the fixed 5. The four units' reach does not affect the
base status, the path costs, the retreat, or the landing site. It carries their other
values:

- **The Unit Cannon's `Orbital` 18000** counts in `BaseThreat` and `BaseThreatRatio`
  with `Orbital` at every base whose outer circle is within 5000 of it. On a small
  enough planet that is every base. The reach comes from its weapon's `max_range`: no
  line sets it. An anti-orbital answer fits the cannon: the Umbrella's second tool,
  `ion_defense_tool_antidrop`, shoots down the cannon's pods (`unit_cannon_deploy`), and
  the Catapult, the Bluehawk, and the Stingray have such a tool too.
- **The Holkins has only its `Artillery` mark**, which counts only where a query asks for
  `Artillery`.
- **The Lob's `Land` 1000** counts as enemy `Land` in the base threat response and in
  the Commander's danger check, up to 340 beyond their circles. The Typhoon's `Naval`
  5000 does the same up to 250, and counts in `BaseThreat` with `Naval`.

None of this was tested in a game. A sandbox game would test the Holkins: place an enemy
one in range of an AI base with no other enemy unit near, and watch a `debug` probe on
`BaseThreatened` there.

The answer does not follow two more values that the same reach carries. On the labs build
124754 the Unit Cannon also logs `Economy` 956, and the Unit Cannon and the Lob each log
the `Artillery` mark. **`Read (source).`** An allied Unit Cannon adds its 956 to the
allied `Economy` that orders the bases in the base threat response, at every base within
5000 of it, and an enemy one counts in the give-up destination's `Economy` search from
5000 beyond that search's circle. The marks count where the Holkins's does. None of this
was tested in a game.

**Inferred (behaviour).** So a remembered enemy Unit Cannon changes three kinds of test
at every base in range. It raises a `BaseThreatRatio` of `Orbital` over `AntiOrbital`:
on an entry for a unit that shoots down pods, that fits the cannon. A `BaseThreat` test
that wants no `Orbital` fails until the AI sees the cannon's spot empty, though the
cannon fires only at the ground. And one that wants some `Orbital` passes, with no
orbital unit there to fight. Not tested in a game: a `debug` probe on each test at a
base far from an enemy Unit Cannon would show it.

#### Getting the numbers for a threshold

The list above says what each value is, not how large it is. To set or review a threat
threshold, print the numbers for the units involved:

1. Enable Legion, or any other mod that adds units, if its units are wanted. The
   engine writes a line for each entry in the server's unit list that loaded, and a
   server mod's units are in that list.
2. Launch `PA.exe` with `--ai-debug` and start a game that has an AI army. A local
   skirmish against one AI is enough, and it can be closed once it reaches the landing
   phase: the lines are written once, as that phase starts. A [match between two
   AIs](testing.md#matches-between-two-ais) with `--debug` writes them too, without the
   client.
3. Find the server log: the newest `server-<timestamp>.txt` in the PA data directory.
   The client log under `log/` does not have the lines.
4. Run `npm run threat-table -- <server log> [output file]`. It prints one row for each
   unit spec: its reach, then its value on each influence type, blank where the value
   is 0. Without an output file the table goes to the terminal. It is wide, so a file
   is easier to read.

No table is kept in this repo. The values come from unit specs, so a balance patch to
PA or to a mod changes them, and only a running game can produce the log. Make a new
log when the numbers are needed.

### Threat memory

**`Read (source).`** All of this section, except where it says otherwise. The PA dev team
gave most of it first, in its answers of 2026-12-01, 2026-12-16, and 2026-12-17. The
source of builds 124756 and 124762 corrects those answers on where a hidden unit counts,
on unfinished units, and on hidden submarines and orbital units. It also differs from the
answers on units first known from radar, because those answers describe builds before 124755.
Of what comes from the source, only one part was run in a game: on build 124731 [a unit
first known from radar](factions.md#what-the-atropa-waits-for) never got into the record of
seen units.

The AI's picture of enemy threat is what it has seen, not only what is there now. It has
one picture for each planet, updated about once a second, with one record for each unit
that it knows of there. The record follows what the AI's army knows of the unit:

| State                    | The record                                                                                                                                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visible, or a radar blip | Moves with the unit, in steps of 4 or more. Full weight, with no timer. A unit that goes from sight to radar stays tracked.                                                                                                                                                                             |
| Hidden, mobile           | Stays at the last place where the AI had the unit. Full weight for 240 seconds from the first update that finds it hidden, then a fade to nothing over 60. Dropped at once if the sight or radar of the AI or an ally covers that place.                                                                |
| Hidden, a structure      | Never fades, even if the structure was destroyed in the meantime. Dropped when sight or radar covers its place. A structure gets this state if its spec leaves no ghost, or if the AI only ever had it on radar. In the second case the record keeps the placeholder values of a radar contact (below). |
| Ghost                    | No timer and no fade. Dropped when the sim clears the ghost, which it does when the army's sight covers the place and the unit is not there; when a ghost that was also a blip loses the blip under radar cover; or when the unit is seen dead.                                                         |

A ghost is a unit that the army saw and that has since left its sight. Only a unit whose
spec sets `show_ghost` in its `recon` block leaves one. In the stock game `base_structure`
and `base_orbital_structure` set it, and no mobile unit does. The sim also keeps a ghost
with a place, which is what a player is shown. The AI does not read that one. It reads the
state for this memory, and wherever it looks at the units themselves: the target search of
the land, bomber, and fighter platoons, the check of [a base's metal and energy
spots](#a-bases-metal-and-energy-spots), the placement rules in `unit_count_rules`, and
conditions such as `UnitCountAroundBase`. There, an enemy unit counts only while it is
visible, a ghost, or a blip.

What the AI knows, and what it misses:

- **A hidden mobile unit counts where the AI last had it**, wherever it has gone since.
  The answer of 2026-12-17 said that the record goes on following the unit, but in these
  builds it does not. **`Inferred (behaviour)`:** at the edge of standing sight or radar,
  a fast unit is mostly forgotten at once, because its last known place is still covered.
  So the memory lasts longest where a scout passed, and where the AI's own cover was
  destroyed. A `debug` probe on `BaseThreat` while a raid leaves radar would show it.
- **Submarines and orbital units are dropped in the same way.** Nearly all sight and radar
  in the base game reaches from the ground up to orbital height. So the last place of a
  hidden submarine is covered by any unit whose sight or radar passes over it. The dev
  team's answer of 2026-12-01 expected both kinds always to get the full five minutes.
- **An army with a living Commander sees every unit in orbit, on every planet, and every
  unit in space.** So do its allies. The reason is a sight item on the `celestial` layer
  in the Commander's spec. The Orbital and Deepspace Radar has one too, and it works while
  it is powered. So units in orbit need no scouting, and their records are up to date. An
  Orbital Launcher or an Umbrella stands on the ground and must be scouted like any other
  structure.
- **A radar contact that was never identified has placeholder values**: `AntiSurface` 5,
  `AntiAir` 5, `Economy` 1, and a reach of 5. When the AI first sees the unit, the record
  gets its real values and its real reach. A unit first known as a ghost has them from the
  start.
- **The AI never learns of another army's unit that is always visible.** That is a unit
  with `always_visible` in the `observable` part of its `recon` block: in the base game
  the Helios, the Ragnarok, the Halley, and the Catalyst. The AI takes note of a unit when
  what it sees of the unit changes, and here nothing changes. So an enemy one adds no
  threat and no presence, and is not in `HaveSeenEnemyUnits`. Don't let the answer to a
  Helios wait for one of those tests alone. `UnitCountAroundBase` with `Enemy` does count
  it, because that test looks at the units themselves, and its radius has no upper limit.
  A game loaded from a save is an exception.
- **A unit that arrives in a transport can be missed.** If it is dropped where the AI
  already has sight, it gets no record until it leaves that sight once.
- **A unit that a factory is still building** does not count in the tests around a place,
  such as `BaseThreat`. In the planet and system totals and in the presence tests it
  counts at its full value. A structure under construction counts at its full value in all
  of them.
- **Neutral armies** count on the enemy's side of the planet and system totals and of the
  presence tests, but not with `AntiSurface`, `AntiAir`, `AntiSub`, `AntiOrbital`,
  `Artillery`, `Nuke`, `AntiNuke`, or `AntiPlanet`. The give-up task's search for enemy
  `Economy` takes them in too. `BaseThreat` and `PlanetHighestEnemyArmyThreat` leave them
  out.
- **A hidden unit that leaves the planet** is dropped at once from `PlanetThreat` and the
  presence tests, although the AI did not see it go. `SystemThreat`, the enemy side of the
  planet ratios, `FocusTargetThreat`, and `PlanetHighestEnemyArmyThreat` keep it until its
  record ends.
- **A nuke wipes every record within the `splash_radius` of its ammo**, the AI's own units
  included, except Commanders. A unit that survives comes back only when what the AI sees
  of it changes. Only a missile whose ammo has the `signal_type` `"nuke"` does this, so
  the Manhattan wipes nothing.

Nearly everything that reads enemy threat reads this memory: `BaseThreat`, `PlanetThreat`,
`SystemThreat`, `PlanetHighestEnemyArmyThreat`, the threat ratios, the `threat` rule in
`placement_rules`, the enemy-presence tests, the land and orbital help requests, the base
status check, and the two checks that make [a Commander drop its
build](#when-a-commander-drops-its-build). Which of them use a unit's reach is in [what
reads reach](#what-reads-reach). Three consequences:

- **A base stays not-Active for up to five minutes when the AI loses sight of attackers
  near it**, for example because they destroyed its radar, or the units that saw them. Any
  leftover amount counts. Attackers that the AI can follow until they have left the base's
  circle no longer count there, even if it loses them after that. A remembered enemy
  structure whose reach touches the base keeps it there until its spot is seen again.
- **The presence tests count harmless units too.** They pass on remembered threat above
  zero or on any remembered enemy unit of a matching type, so a factory counts, and so
  does a radar contact the AI has never identified. An extractor, an energy plant, and
  storage don't: they have `Economy` value only, and none of the types `Land`, `Air`, and
  `Naval`. **Tested (build 124763, headless, 2027-01-01):** one enemy building stood about
  50 from the AI's energy plants, and the AI knew of it. With a metal extractor, a basic
  energy plant, or metal storage, `EnemyPresenceOnPlanet` stayed false. With a teleporter
  or a Bot Factory, it was true.
- **`AloneOnPlanet` uses a separate list of the other armies.** The list holds every army
  that is not friendly, neutral ones too. An army comes off it only when it has nothing
  remembered with land, air or naval value and the AI's intel over the whole planet is
  fresh, or when it is defeated or becomes an ally. An enemy left with only economy
  buildings and factories does not stop the AI being alone. The army goes back on the list
  at once when what the AI sees of one of its `Land`, `Air`, or `Naval` units changes, a
  factory or a unit that flies in from space included. The list is checked only every 30
  seconds, so a true `AloneOnPlanet` can turn false for that long or longer when a unit
  passes through.

**In the first minutes, `AloneOnPlanet` tells a shared starting planet from separate ones. A
missing Commander does not. Tested:** on Steam's `labs` build 124761, on 2026-12-30, in 14
games of 900 seconds against Q-Uber, with probes on the AI's home planet:

| The probe                           | Both start on one planet (9 maps)                                                                                                   | Separate starts (5 maps)                          |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| No enemy Commander remembered there | On 6 maps true most of the time, from some time between 360 and 660 seconds on. On EVAK-TWO true for two minutes.                   | Always true                                       |
| `AloneOnPlanet`                     | On 7 maps never. On Basilica in 1% of the checks of one minute. On EVAK from 633 seconds on, when the enemy had nothing left there. | First true at 247 to 426 seconds, then on and off |

So after some minutes, not knowing of a Commander there proves nothing. `AloneOnPlanet` turns
false with every visitor, so an AI that needs the answer later has to keep it, for example as
a cheap building that its other items count. But on a shared planet the test also passes once
the enemy has nothing left there. In whole games of Harrow that happened on EVAK, and on
Scarred Sands at 931 and 1,231 seconds, while Q-Uber went on landing there. Harrow took that
for a separate start, and lost both games on Scarred Sands. So let an enemy Commander or base
that was seen at home early overrule a later pass.

`HaveSeenEnemyUnits` is not part of this memory: it is a permanent record of what the AI
has ever seen on the planet. It misses a unit that the AI already had in sight when it
arrived, from space or from another planet.

### Intel points

**`Read (source).`** The AI covers each planet with a fixed set of points, spread evenly,
one [base radius](#when-the-ai-founds-a-new-base) apart. A planet of radius 300 has about
114 of them, one of 477 about 290, one of 1200 about 450, and all from 500 to 980 about
300 points. On a gas giant they are at orbital height. Scouts, attacks, nukes, the Unit
Cannon, the search for a new base, the landing place on another planet, and the two tests
that ask whether the AI has seen the planet all read them.

- **Sight and radar are noted once a second**, for each point, at that exact place. The
  AI's allies count.
- **What the enemy has there is added up every 20 seconds**, from the units in the [threat
  memory](#threat-memory) that stand within 1.4 times the spacing. So an attack can go for
  something that left up to 20 seconds ago. Health and economy count for every army that
  is not friendly, and damage for hostile armies only.
- **A look stays fresh for one second for every 10,000 square units of the planet's
  surface**: about 5 minutes at radius 500, and 21 at 1000. `HaveFullPlanetIntel` and
  `AloneOnPlanet` use this. A gas giant gets too little time, because its points lie at
  orbital height and the rule takes the surface (PA bug 2617).

**Tested:** a pause on Steam's `labs` build 124762 wrote 286 points for a planet of radius
477, which is what the rule gives.

### Planet engines and the planet weapon

**Reported (dev team).** The PA dev team's reading of the engine source, 2026-12-01, not
from play, and the same in the public release (124731) and on `main`. The one indirect
difference is in what the AI gets to see: on `main`, and in builds 124756 and 124762, an
allied radar jammer hides a unit, and a unit removed outright is remembered until the AI
sees it is gone - see [which build a claim describes](#which-build-a-claim-describes).
That can change the planet the AI picks to hit and when a base counts as lost, not how the
tests work.

The build lists decide only the building of engines and Catalysts: whether, when and
where. Firing and launching are the engine's own decisions, made outside the build
lists.

- **The planet weapon.** The AI fires it by itself once it holds all the Catalysts. It
  takes its target by the same score and skips the same planets as a launch, but it does
  not look at `respawn`. It waits only while the AI's own Commander is on the target, not
  while it is on the planet with the weapon (`Read (source)`).
  `PlanetHasUseablePlanetWeapon` does not look at who holds them;
  `PlanetCanBeUsedAsKineticWeapon` does.
- **The launch.** On every AI tick, for each planet that is not moving and whose thrust
  the AI controls, the AI runs the `PlanetCanBeUsedAsKineticWeapon` check again and
  looks for a target.
- **Targets it skips.** The planet itself and dead planets; bodies with `respawn` in the
  system file (asteroids), unless the launched one has it too; planets already moving,
  already being launched, or already marked as someone's target, except the AI's current
  choice; gas giants; planets where the AI knows of no army; and planets where the economy
  and Commander value of the AI and its allies is at least the enemy's.
- **The score.** The enemy's economy and Commander value, minus the AI's and its
  allies'. The enemy army the AI is focusing on counts 10 times. The highest score
  wins.
- **The wait.** If the AI's own finished Commander is on the launched planet or on the
  target, the AI waits and marks the planet as pending. Otherwise it launches at once. It
  does not launch a planet while another one is on its way to hit it (`Read (source)`).
- **After the launch.** The game fires that army's engines and sends the planet at the
  target. If the AI loses control of the thrust before impact is imminent, the game
  cancels the move. Both planets are destroyed on impact.

**Tested:** on Steam's `labs` build 124758, on 2026-12-26, with stock's Absurd on both sides
and no mod. A script gave one army the finished Halleys that a planet needs, at 300 seconds,
or at 400 on the army's own home planet. In most games it also put two land scouts beside
the enemy Commander 10 seconds later.

| Planet with the engines, and what the army had seen               | Games                  | Enemy Commander dead             |
| ----------------------------------------------------------------- | ---------------------- | -------------------------------- |
| A third planet, enemy home scouted                                | 20 on five systems     | 17, up to 394 seconds later      |
| A third planet, no scouts, stopped at 465 seconds                 | 5 on the same systems  | 1                                |
| Its own home planet, with its Commander on it, enemy home scouted | 3 on three systems     | 3, from 276 to 443 seconds later |
| A third planet, and both Commanders on one other planet           | 6 on EVAK-TWO and Styx | 1, after 962 seconds             |

- **The AI launches by itself, and one hit wins the game.** No build item said when. The
  engines, two power plants on the launched planet, and the enemy Commander were all gone in
  the same reading, 5 to 20 seconds apart.
- **It has to know the target.** Without scouts only one planet hit the enemy Commander. So a
  build list that pays for engines also needs something that looks at the other planets.
- **It waits for its own Commander.** All three home planets flew only after the Commander had
  left, and it lived.
- **The time in between** depends on the system: under 40 seconds on Demon's Den System, about
  90 to 110 on Monday Night System, and 288 and 394 on Medea, where a third game was stopped
  after 297 seconds with the engines still there.
- **The launched planet can hit something else.** In two other games on Monday Night System the
  engines were gone within 40 seconds, and neither army lost anything else. The logs show the
  moon with the engines, Bacon, and Money Ball, the planet that it circles, destroyed about a
  tenth of a second apart. On EVAK-TWO, where both Commanders shared a planet, the engines were
  gone 117 to 487 seconds later in all three games, both Commanders lived, and two planets were
  destroyed about 0.2 seconds apart. The logs don't say which planet the AI had picked.

**A launched planet can hit the AI's own home.** This mod's maintainer and other players have
seen that in their games. Seen again on Steam's `labs` build 124761, on 2026-12-31, in 112 whole
games of Harrow against Q-Uber on seven systems: in 3 of 19 launches Harrow lost its Commander,
82 to 90 extractors, and 7 to 25 Umbrellas in the last 18 seconds or less of the game. Q-Uber,
which had no engines, lost next to nothing.

- **On Pax,** 2 of 8 launches ended like that. The moon with the engines and both homes circle
  the same gas giant. In one of the two games the log shows the moon and Harrow's own home
  destroyed in the same millisecond, while Q-Uber lived on another planet.
- **On Monday Night System,** it was 1 of 5. There the enemy's home circles Harrow's.

**Reported (dev team), 2026-12-31** (PA bug 2701): a planet in flight collides with every
planet or moon that overlaps its course. The AI looks only at the launched planet and the
target before a launch, and it never cancels the move, as a player can.

**An ally's Commander does not stop a launch** (PA bug 2618, dev team, 2026-12-30, from the
code of `main`). The AI counts only its own army's Commander on both planets, and the planet
weapon looks at the target in the same way. On the target, allies count only through the
value of the AI's side, as above. On the launched planet nothing looks at them.

**The AI does not react to an enemy's engines before the planet flies** (PA bug 2710).
**`Read (source).`** Then it can only leave the target. An engine has a high economy value, but
that alone sends nothing to its planet. Attacks can pick it only on a planet where the units
already are. A nuke can hit it on another planet, if the AI knows of it and its place is the one
that [is judged there](#how-a-nuke-picks-its-target). So an AI that wants to stop an engine
needs units on that planet before, or loaded launchers and a view of the planet.

The wait for the Commander looks only at the launched planet and the target, and none of the
[build condition types](engine-vocabulary.md#build-condition-types) names the course. So where the
AI's own home can lie between the engines and the enemy, a build list can only rule this out by
not building engines there. The other launches on Pax and Monday Night System won the game, so
that has a price too. It was not tried with the stock AI's own files.

**Finished engines may never fire.** Seen in two of the same games of Harrow, with all the engines of a
planet finished: on Zaphod System for 1,500 seconds, to the end, and on Monday Night System
for 180, until the engines were lost. In the first, Harrow had bases of its own on Q-Uber's
home. That fits the rule above that skips a planet where the AI's own side is worth at least
as much as the enemy, but the values were not logged.

On a small moon there may be [no room for an engine](#how-a-site-is-chosen).

On a gas giant, `PlanetHasUseablePlanetWeapon` is false, because control points exist
only on metal planets. `PlanetCanBeUsedAsKineticWeapon` follows the same rules as
anywhere, so it is true only if the system gives the gas giant a required thrust.
`HaveThrustToMovePlanet` is false in practice, because the Halley is a surface
structure. `NoWhereToRun` works as on any planet, for bases the AI has there. A gas giant
is never chosen as the target of a launch or of a planet-weapon shot.

**A gas giant can have a required thrust, but no engine. `Read (source).`** The game takes
`required_thrust_to_move` from the system file for any planet, whatever its biome, and
`PlanetCanBeUsedAsKineticWeapon` can then be true there. A Halley can't be placed on one,
because its spec allows only ground. So the AI would want engines there that it can't
build. Give the key only to planets with ground.

The wording of the four tests' notes in [the vocabulary](engine-vocabulary.md) comes
from these answers, not from the dev team's own table.

---

## 7. Placement

`placement_rules` decides _where_ a structure may go. It sits on fabber build items.

The numbers in this example are made up for this page and come from no AI:

```json
"placement_rules": {
  "buffer": 4,
  "placement_type": "FromBaseCenter",
  "unit_count_rules": [
    { "unit_type_string": "Factory", "alliance": "Ally", "compare_type": ">=", "range": 80, "count": 1 },
    { "unit_type_string": "Structure & Recon", "alliance": "Ally", "compare_type": "<", "range": 150, "count": 1 }
  ],
  "threat": { "influence_type": "AntiSurface", "compare_type": "<", "radius": 60, "value": 200 }
}
```

| Key                | Meaning                                                                                                                                                                                 |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `placement_type`   | What the candidate sites are ordered from, together with the builder's own place, which [weighs three times more](#how-a-site-is-chosen). Optional.                                     |
| `buffer`           | Extra clearance on every side of the footprint. It also widens the step between candidate sites, and counts when a [base is checked for room](#which-base-an-item-is-measured-against). |
| `threat`           | Rejects candidate sites where summed threat inside `radius` fails the comparison.                                                                                                       |
| `unit_count_rules` | Each rule counts allied or enemy units of a type within `range` and rejects sites failing the comparison. `range` has a maximum.                                                        |

**`Read (source).`** Every key that the engine reads, and its default. Any other key is
ignored.

| Key                                   | Type and default         | Notes                                                                                          |
| ------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------- |
| `buffer`                              | number, 0                |                                                                                                |
| `placement_type`                      | string, `FromBaseCenter` | Any letter case. An unknown value gives the default, with no log line.                         |
| `threat.influence_type`               | string, every type       | Any letter case. An unknown value sums every type, with no log line.                           |
| `threat.compare_type`                 | string, none             | Missing or unknown: the `threat` rule is off.                                                  |
| `threat.radius`                       | number, 0                | 0 switches the rule off.                                                                       |
| `threat.value`                        | number, 0                |                                                                                                |
| `unit_count_rules[].unit_type_string` | type expression, empty   | One that no unit in the game matches switches the rule off.                                    |
| `unit_count_rules[].alliance`         | string, `Ally`           | `Ally` is own and allied, `Enemy` is hostile. Any other word gives `Ally`, `Hostile` included. |
| `unit_count_rules[].compare_type`     | string, none             | Missing or unknown: the rule is off.                                                           |
| `unit_count_rules[].range`            | number, 0                | 0 switches the rule off. The maximum is 200.                                                   |
| `unit_count_rules[].count`            | number, 0                | It can be a fraction.                                                                          |

A site must pass the `threat` rule and every count rule. The order of the count rules in
the file does not matter.

The maximum of 200 is a dev team report of 2026-12-01 (**Reported (dev team)**), and the
source has it too. A `range` above it is lowered to 200, and the rule still works. The
server log then has `AIPlacementSpec: Unit count rule range above max of: 200`.

### How a site is chosen

**`Read (source).`** All of this subsection, except where it says otherwise.

- **The candidate sites are a square grid.** For each footprint, `buffer`, and layer, a
  base keeps one list of sites. The grid is centred on the base and reaches one base
  radius each way, so its corners are about 1.4 radii out. The step is 1.25 times half the
  footprint, plus `buffer`. For a building 10 wide at a base of radius 150 that is 2,401
  places with `buffer` 0, and 729 with `buffer` 5.
- **Some places are dropped for good:** those on unsuitable ground, on a control point, or
  on a metal or energy spot. For orbital buildings no place is dropped.
- **The AI scans the rest in turn,** at most two lists for a base at a time, each base
  about every two seconds, and each list again every 30 seconds. An Inactive base is not
  scanned. A list is empty until its first scan, so an item with a new footprint or
  `buffer` finds no room at first.
- **The order is a score, and the lowest is tried first.** The score is three quarters of
  the squared distance to the builder, and one quarter of the squared distance to a
  centre. The centre is the base's for `FromBaseCenter`, and the main base's for
  `FromMainBaseCenter`. With `FromBasePerimeter` and `FromMainBasePerimeter` the second
  part is turned round, so farther from the centre is better.
- **So `FromBaseCenter` does not mean "at the centre".** A building goes near the fabber,
  pulled a little towards the centre. To hold a building to a place, use a rule in
  `unit_count_rules`, not `placement_type`.
- **The AI takes the first site** that the builder can get within build range of and that
  has no structure on it, with its `buffer`. A wreck does not matter. If a ground builder
  stands on that site, the AI looks for one that it does not stand on, and uses the first
  only if there is no other.

**A small moon can have no site for a large building. Tested:** on Steam's `labs` build
124761, on 2026-12-31, with Legion's planet engine, which is 65 by 61, and 18 advanced fabbers
that a script put on the moon, against an idle enemy.

- **It depends on the place.** On Hell Raiser (Demon's Den System, radius 250, lava), five of
  twelve places had room at the usual clearances, and one more at some of them. The place
  where the AI's own transports land had none, or next to none. Clew (Piratical System) and
  Zaphod Beta, of the same size, had room with every `buffer` from 0 to 8.
- **Room for one is not room for two.** At a place with room one engine stood after 260
  seconds. A second one never followed, whatever the `buffer`.
- **Never give a negative `buffer`.** With -25, -30, and -35, `CanFindPlaceToBuild` passes at
  places where it fails otherwise. But no engine was built in 240 seconds, there or at the
  places with room.
- **A smaller `buffer` can make room for a teleporter.** Tested on build 124763, on 2027-01-01,
  with one fabber at each of 12 places on Hell Raiser, once with an aircraft and once with a
  hovering one. With a `buffer` of 4 there was room in none of the 24 cases, and with 2 in 22. So
  give a building that a small moon can't do without a second item with a smaller `buffer`.
- **Room is not enough for a hovering fabber there.** In the same test five of the 12 aircraft
  and three of the 12 hovering fabbers finished a teleporter within 200 seconds. At eight places
  `CanFindPlaceToBuild` passed for the hovering fabber at every check, nothing was begun, and no
  item below got its turn. Why is not known. No aircraft got stuck like that: six more were
  probably still building at 200 seconds, and one had no room. So on such a moon, let an aircraft
  build it.

In whole games this looks like idle fabbers at a base that is Active. So test an item for a
large building on the moon that it is meant for. Where there is no room, everything built
there on the way to it is lost.

**What `unit_count_rules` count. `Read (source).`** A unit counts when its body touches
the area, not only its centre. For a building on the ground or on water the area is a ball
of radius `range` around the site, so units in orbit are normally too high to count. For a
building that can be placed in the air or in orbit it is a column from the ground up to
orbit. Unfinished structures count. Units that a factory is still building do not. An
enemy or allied unit counts only while the army sees it, has it on radar, or remembers it
as a ghost. Units of an army that is neither allied nor hostile count for neither
`alliance`.

**A count rule does not keep apart what is ordered at the same moment.** Seen on build
124761, on 2026-12-31, in recorded games. An item for Umbrellas had an `instance_count` of 3 and a rule for none
within 200, and three were begun at once, side by side. With an `instance_count` of 1 and
helpers they stood apart. So where a rule is to keep buildings apart, use an
`instance_count` of 1, and [`max_num_assisters`](#assisters) for speed.

### The `threat` rule and `CanFindPlaceToBuild`

**Reported (dev team).** How the `threat` rule relates to the Active-base check in
[section 5](#which-base-an-item-is-measured-against), from the PA dev team's reading of
the engine source, 2026-12-01, the same in the public release and on `main`:

- It is checked at each candidate site, separately from the Active-base check. It adds up
  every remembered enemy whose [reach](#what-reads-reach) for that type overlaps a circle
  of `radius` around the site. Each counts at its full value, also when the unit stands
  far outside the circle (both sentences: `Read (source)`).
- It can name any influence type.
- With the engine's defaults it is off. On `AntiSurface` with a small `radius` it rarely
  changes anything for an ordinary fabber, whose base had no such threat seconds ago.
- It does decide the outcome in three cases: a Commander held to the main base, which
  builds there even under threat; a rule on another threat type, such as `AntiAir`; and a
  threat that has just arrived or sits at the base's edge.
- It never applies to metal extractors or control points.
  Nor do count rules ([below](#placement-rules-on-an-extractor)).
- It is used only if `radius` is above 0 and `compare_type` is a known name.
- The filtered list of sites is rebuilt when a fabber asks for it and it is at least five
  to six seconds old. If the entry has `unit_count_rules` it can be older, because only
  one such list on a planet is rebuilt in each sim tick. Threat and unit counts are not
  read again between rebuilds, nor when the site is taken (all of this point:
  `Read (source)`).
- In a factory build `CanFindPlaceToBuild` always fails, so the rule never comes into
  play there.

The example at the top of this section reads: _place this within 80 of a factory, but not
within 150 of an existing radar, and not where anti-surface threat is 200 or more._ On a
radar item, that spreads the radars over the factories instead of stacking them.

`CanFindPlaceToBuild` runs an item's own `placement_rules` speculatively - it asks "is
there anywhere legal to put this?" without committing. It is one of the two most-used
conditions in all of PA's AI data, and it is the reason a build with impossible placement
rules fails silently rather than looping. **`Read (source).`** Without it, the item
passes, the task finds no site, and the fabber is offered the same item again at once,
with no log line. It gets to nothing below that item. So give every item for an ordinary
building this condition. The test does not make the last check for a structure on the
site, so for up to 30 seconds it can pass where the build then finds nothing.

**Tested:** on Steam's `labs` build 124751, on 2026-12-10, a rule in `unit_count_rules`
stops a build when no site meets it, but each rule in the table below whose expression
matched no unit spec in its game was not applied. In AI-only skirmishes on Duelist,
Q-Gold fabber entries for cheap structures each had one rule on `Ally` units within
200, with `FromBaseCenter`. Titan specs exist, but no unit in these games was a
`Titan`. `Commander - Commander` matches nothing, and `Comander` is not a type name. No
stock unit spec carries both `Commander` and `Air`. Two games in the table also ran with
the test factories of [section 8](#unit-type-expressions), as the first and third games
of its test of the server's factory orders: the `Comander` game, which also loaded the
test spec below, and the second `Commander & Air` `>=` 1000 game. Every other game in
the table used the stock specs.

| Rule                                                 | Result                                                                       |
| ---------------------------------------------------- | ---------------------------------------------------------------------------- |
| `Commander` `>=` 1, `Commander` `>` 0, `Titan` `<` 1 | Placed.                                                                      |
| `Commander` `>=` 2, `Titan` `>=` 1                   | Not placed: 2,611 and 2,444 checks to sim 5:03.                              |
| `Titan` `<` 0, `Titan` `>` 0                         | Not placed: 1,171 checks from sim 0:40 to 2:49, and 3,050 from 2:49 to 7:54. |
| `Commander \| Titan` `>=` 1000                       | Not placed: 2,333 checks from sim 2:27 to 6:28, and 2,890 from 0:40 to 5:28. |
| `Commander & Air` `>=` 1, in two games               | Placed by sim 1:10 and 1:09.                                                 |
| `Commander & Air` `>=` 1000, in two games            | Placed by sim 2:46 in each.                                                  |
| `Commander & Air` `<` 0                              | Placed by sim 1:41.                                                          |
| `Commander & Air` `>` 0                              | Placed by sim 2:46.                                                          |
| `""` `>=` 1000                                       | Placed by sim 0:37.                                                          |
| `Commander - Commander` `>=` 1000                    | Placed by sim 1:40.                                                          |
| `Comander` `>=` 1000                                 | Placed by sim 2:14.                                                          |

"Not placed" means that no such structure was in the AI's army at the last unit count,
which came after the last check. No count is below 0, and the AI never had 1,000 units, so
the `Commander & Air` entries with `<` 0 and `>=` 1000, the `""` entry, the
`Commander - Commander` entry, and the `Comander` entry were placed only because their
rule was not applied. So a rule on `""`, on `Commander - Commander`, or on `Comander` does
nothing, and so does a `Commander & Air` rule while no loaded spec carries both types. At
run time nothing reports it, except that the server log has one
`ERROR readToken: Unknown unit type: Comander` line, with the same timestamp as the one
check in which the `Comander` entry's only build condition, a `UnitCountOnPlanet`, passed.
From build 124761, such a name is one of the [mistakes in an
expression](#mistakes-in-an-expression). The table's rules are `Ally` rules on fabber
entries; `Enemy` rules are below. This repo's validators check Queller's own data, not
other mods' files. `validate:schema` reports a rule whose `unit_type_string` is empty,
missing, or not a string. `validate:base-install` reports a name that no base-game spec
carries and no faction mod in `scripts/lib/factions.js` supplies, such as `Comander`. It
also warns on a rule that matches no unit in a game its entry runs in: the base game, or a
game with one of the faction mods that it finds.

**Tested:** on the same build and day, the `Commander & Air` `>=` 1000 rule is skipped
because its expression matches no unit spec. In two more games, the copy of Queller
under test added to the unit list a test spec that carries only `Commander` and `Air`,
copied from the air scout and built by nothing; the AI's threat table in the server log
shows it loaded. A `Commander & Air` `>=` 1000 entry for a teleporter was then never
placed: 318 checks from sim 1:39 to 7:12 in one game, where a `""` `>=` 1000 entry was
placed by sim 1:42, and 399 checks from sim 0:31 to 7:09 in the other, which also had
section 8's test factories but is not one of its games, and where the Commander built an
air factory and then kept trying that entry and built nothing else. The 318-check game,
run again without the test spec, placed the teleporter by sim 2:46: that is the second
`Commander & Air` `>=` 1000 game in the table. The cause rests on that pair of games;
the 399-check game was not run again. The 318-check game and its rerun are the second
and third games of section 8's test of the server's factory orders. The same rule with
`Enemy` is in the `Enemy` pairs below.

**Tested:** on the same build and day, the same holds for a single name, for `-`, and
for `|`. Three more pairs of games each ran one game with a test spec in the unit list
and a game set up the same way without it. Each game had section 8's test factories,
though none is one of its games, a `""` `>=` 1000 entry for a metal storage, placed by
sim 0:37 in every game, and an entry for a teleporter with the rule below at `>=` 1000,
which the Commander tried once a storage existed. The checks counted below are those
after the storage existed. Each test spec is a copy of the air scout, built by nothing, that carries only
the type given below. The threat table shows it loaded in each game with it, and in no
game without it. No game logged a `readToken` error, so the engine knows `Custom1` as a
type.

| Rule                                  | Test spec carries | With the test spec                           | Without it         |
| ------------------------------------- | ----------------- | -------------------------------------------- | ------------------ |
| `Custom1`                             | `Custom1`         | Not placed: 415 checks from sim 0:46 to 7:40 | Placed by sim 1:09 |
| `Commander - Land`                    | `Commander`       | Not placed: 413 checks from sim 0:47 to 7:39 | Placed by sim 1:09 |
| `Commander & Air \| Commander - Land` | `Commander`       | Not placed: 414 checks from sim 0:46 to 7:39 | Placed by sim 1:09 |

On stock specs none of the three rules matches a spec: no stock spec carries `Custom1`,
which a faction mod supplies, and every stock Commander spec carries `Land`. The test
spec that carries `Commander` matches the third rule only through `Commander - Land`.
The game picks the AI's commander at random from `commander_list.json`, and it differed
within the second and third pairs. Every commander in that list carries `Land` and has
the same build arm and `buildable_types`, so that does not change which rules match or
what the Commander can build.

**Tested:** on build 124751, on 2026-12-11, `Enemy` rules are applied, and skipped on
the same terms. In two games set up as above, the teleporter entry with a `Commander`
`>=` 1 rule was placed by sim 1:41 with `Ally`, and never placed with `Enemy`: 287
checks from sim 0:30 to 5:32. So an `Enemy` rule does not count the AI's own Commander.
In four more pairs of games, set up the same way, the teleporter entry's rule was the
one below at `>=` 1000 with `Enemy`, and the `""` storage entry kept its `Ally` rule.
The AI never saw 1,000 enemy units, so with the test spec each rule held its entry, and
without it the rule was skipped. The threat table shows the test spec loaded in each
game with it, and in no game without it, and no game logged a `readToken` error.

| Rule                                  | Test spec carries     | With the test spec                           | Without it         |
| ------------------------------------- | --------------------- | -------------------------------------------- | ------------------ |
| `Commander & Air`                     | `Commander` and `Air` | Not placed: 417 checks from sim 0:30 to 7:41 | Placed by sim 1:08 |
| `Custom1`                             | `Custom1`             | Not placed: 313 checks from sim 2:17 to 7:44 | Placed by sim 1:09 |
| `Commander - Land`                    | `Commander`           | Not placed: 419 checks from sim 0:30 to 7:44 | Placed by sim 1:09 |
| `Commander & Air \| Commander - Land` | `Commander`           | Not placed: 421 checks from sim 0:30 to 7:46 | Placed by sim 1:10 |

**`Read (source).`** The rule behind all of this: the AI skips a count rule when no unit
in the game's unit list matches its expression, whichever operators it has and whichever
`alliance` it names. The list is the whole game's, not the army's. `""` and
`Commander - Commander` are skipped for that same reason, and so was `Comander` on these
builds.

In a game not in the table, three `>=` 1 rules were placed by sim 1:41:
`Commander - Commander & Air`, `Commander - Commander - Commander` and
`Commander - (Air & Commander | Commander | Commander & Air)`. Each matches no unit spec
in the order that [section 8](#unit-type-expressions) settles, so they agree with this
result. In turn, each matches the Commander in the other order it was built to test:
`&` before `-`, `-` grouped from the right, and `|` first. So on their own they show
nothing.

### Placement rules on an extractor

Neither the `threat` rule nor `unit_count_rules` keeps a fabber away from a metal spot, so
only the item's conditions can. The first is the dev team's report, above.

**Tested:** on Steam's `labs` build 124757, on 2026-12-24, in games of Harrow against the
stock Absurd AI.

- **`unit_count_rules` do nothing.** Every extractor item had a rule that asked for two
  allied `Commander` units within 200, which no site can meet. After five minutes Harrow
  had 14 extractors on Canyon, the same as in a game without the rule, and 7 on EVAK.
- **A `buffer` can hold fabbers up.** With `buffer` 1 on its extractor items, there were
  times when an item's conditions passed, no build started, and the fabber checked the
  item again at once, hundreds of times a second. No item below it was reached meanwhile,
  and the log had no line about it. In eight games on four maps with `buffer` 1, the item
  above it was checked 21,800 times on average in the first eight minutes. In eight with
  `buffer` 0 it was 5,500 times. Which spots do this was not found.
- **Leave `buffer` out on an extractor item. `Read (source).`** It has no part in the
  choice of the spot, and `CanFindMetalSpotToBuildBasic` does not read it. It is read only
  when the AI checks a base for room, which asks for a free ordinary site with the
  extractor's footprint and that clearance, although the extractor will go on a spot. So a
  `buffer` can only change which bases are offered the item.

**An extractor that needs no metal spot follows both rules.** **Tested:** on the labs builds
124758 and 124761, on 2026-12-28, with one item for the Commander and a bot fabber, on a flat
map with three metal spots at the start. The basic extractor had `feature_requirements`
`none`, as GW-AI-Overhaul's Planetary Excavation Commander gives it, and the item had
`CanFindPlaceToBuild` for its only condition. In 90 seconds the army had 14 or 15 extractors.
With a `threat` rule that no site meets it had none, and with such a `unit_count_rules` rule
it had none. The stock extractor, on `CanFindMetalSpotToBuildBasic`, went on all three spots
in each case.

---

## 8. Unit maps

A unit map is the **indirection layer between build lists and unit specs**. Every
`to_build`, every entry in `builders`, and the `string0` of `CanFindPlaceToBuild` and
`CanAffordPotentialDrain` is a _friendly name_ resolved here. **Nothing in a build list
ever names a `.json` spec path directly.**

```json
{
  "unit_map": {
    "BasicBotFabber": {
      "spec_id": "/pa/units/land/fabrication_bot/fabrication_bot.json"
    },
    "AnyBasicFabber": { "unit_types": "(Fabber & (Basic | Debug)) - Orbital" }
  }
}
```

Two forms:

| Form         | Resolves to                                                                    |
| ------------ | ------------------------------------------------------------------------------ |
| `spec_id`    | Exactly one unit, also one that `unit_list.json` leaves out.                   |
| `unit_types` | A _set_: every unit on the army's unit list whose own `unit_types` array fits. |

**Reported (dev team), 2026-12-23,** read from the code, not run: the AI turns each key
into a fixed list of units when it starts. If two map files define the same key, the first
one read wins, and the order in which they are read [is not
fixed](#three-consequences-worth-internalising). So define a key in one file only;
`validate:schema` rejects a tier with a key in two.

**`Read (source).`** More on the two forms:

- An entry can hold both. The key then stands for the `spec_id` unit and every unit that
  fits `unit_types`.
- Where the engine needs one unit, a set that holds exactly one works as well. A set with
  none or several does not, and the log says so only with `--ai-log`. A key in `to_build`
  or `builders` that no map defines gives [no line at all](#one-usable-fabber-entry). A
  missing `ControlModule` does give one: see the [error strings](#12-diagnostics). Keys
  are case-sensitive.
- An entry whose `spec_id` file does not exist does not take the name, so a second file
  can still define the key.
- A type expression, here or in a count, matches only units that `unit_list.json` names.
  So no count on a type sees a unit that only a `spec_id` brings in.

That indirection is what lets one build list serve multiple factions. It is also what
lets a faction be _absent_ without breaking anything: an unresolvable `spec_id` and a
`unit_types` expression matching nothing both just mean the builds that used them never
fire. The exception is that an AI must keep at least one fabber entry that resolves (see
[one usable fabber entry](#one-usable-fabber-entry)).

Some keys are **required by the engine**, because C++ looks them up by name. A faction mod
with its own unit map must define them for its own units (`Read (source)`):

| Key                                                                                                 | What the engine does with it                                                                                                                                                                                     |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ControlModule`                                                                                     | Finds control points to build on. Without it `CanFindControlPointToBuild` switches off.                                                                                                                          |
| `BasicVehicleFactory`, `BasicBotFactory`, `BasicAirFactory`, `BasicNavalFactory`, `OrbitalLauncher` | Tests whether a base has room for one, for the `Need*Factory` and `NeedOrbitalLauncher` conditions. Without the key the answer is no. The first three also say whether the army has its preferred first factory. |
| `AntiNukeSilo`                                                                                      | Takes the range of its weapon, to guess where enemy anti-nukes are after one of the AI's nukes was lost.                                                                                                         |
| `BasicMetalExtractor`, `AdvancedMetalExtractor`                                                     | Before build 124761: judges every metal spot with them. A Commander spec can name other keys. See [a base's metal and energy spots](#a-bases-metal-and-energy-spots).                                            |
| `GeothermalPlant`                                                                                   | Before build 124761: the same for energy spots.                                                                                                                                                                  |

Each key must stand for exactly one unit. The room test also looks up one build entry by
its name: it takes the placement `buffer` of the fabber entry named `Basic Bot Factory`,
or 5 if no entry has that name. So renaming that entry, or changing its `buffer`, changes
when the AI thinks that a base has room for any factory or launcher.

### Unit-type expressions

Used by `unit_types` in unit maps and platoon templates, a build condition's
`unit_type_string0` and `unit_type_string1`, the `unit_type_string` of a placement
rule's `unit_count_rules`, and the networks' `outputToTypes`.

| Operator | Meaning              |
| -------- | -------------------- |
| `&`      | AND                  |
| `\|`     | OR                   |
| `-`      | set difference (NOT) |
| `( )`    | grouping             |

Tokens are unit-type names, with or without the `UNITTYPE_` prefix, in upper or lower
case. Put only spaces between them, no tabs or line breaks (`Read (source)`). The source
of truth is each unit spec's own `unit_types` array - for example
`media/pa/units/land/assault_bot/assault_bot.json` carries `UNITTYPE_Bot`,
`UNITTYPE_Mobile`, `UNITTYPE_Offense`, `UNITTYPE_Land`, `UNITTYPE_Basic` and others.

A canonical expression, meaning "raid-capable bots":

```text
(Bot & Mobile) - Fabber - AirDefense - Construction - Artillery - Heavy - SelfDestruct
```

**`&` and `-` apply before `|`, and left to right among themselves.**
`A & B | C & D` is `(A & B) | (C & D)`, `A | B - C` is `A | (B - C)`, `A - B & C` is
`(A - B) & C`, and `A - B - C` is `(A - B) - C`. Brackets are needed where `|` is to
apply first, and where the right side of a `-` is more than one type, as in
`A - (B | C)`, `A - (B & C)` or `A - (B - C)`. Both rules are tested for each
build-condition field that holds an expression, except that of
`CanProvideAirSupportWithPoolUnits`. They are also tested for the `unit_types` of a unit
map and of a platoon template, for a placement rule's `unit_type_string`, and for a
spec's `buildable_types`, both in the factory build lists that the UI shows and in the
orders that the server lets a factory carry out. For the server, `&` before `|` rests on
the stock lists. The evidence for each is below. For that condition and the networks'
`outputToTypes`, the order is the dev team's report below, not a test. Two spaces around
an operator in `UnitCountOnPlanet` change nothing; see below.

The stock `buildable_types` follow this order, and normal play shows that the server
applies their `&` before `|`. The TITANS vehicle factory's, in
`media/pa_ex1/units/land/vehicle_factory/vehicle_factory.json`, is
`(Land & Mobile & Tank & Basic | Tank & Fabber & Basic & Mobile) & FactoryBuild & Custom58`.
Read left to right, or with `|` first, the bracket needs `Fabber`, so the factory could
build only its fabber, but the server lets it build the Ant. The basic bot, vehicle and
air fabbers' lists start `Land & Structure & Basic | Factory & Basic`. Grouped from the
right, everything in such a list would need `Land`, but the server lets every fabber
build the metal extractor, which does not carry it.

**Tested:** on Steam's `labs` build 124751, on 2026-12-10, the factories' build lists
read `buildable_types` in this section's order. In three AI-only skirmishes on Duelist,
the copy of
Queller under test shadowed one or more of the TITANS basic factories with a test
`buildable_types`. 20 seconds after the start, the probe read the factories' build lists
from `model.unitSpecs` in `live_game`, which the UI fills from the engine's `unit_specs`
reply to its `request_spec_data` call (`ui/main/game/live_game/live_game.js`). These
games do not show which process builds that reply, so the lists may be the client's
reading of the expression and not the server's. Each list below differs from the stock
factory's, so the client was using the test spec, and the naval factory, which no game
shadowed, kept its stock list. `L` stands for
`Land & Mobile & Tank & Basic & FactoryBuild & Custom58`.

- **`&` before `|`.** The vehicle factory, with
  `L | Bot & Fabber & Basic & Mobile & FactoryBuild & Custom58`, listed its seven basic
  tanks and the basic bot fabber. Left to right it would list only the two fabbers, with
  `|` first only the vehicle fabber, and grouped from the right no bot fabber.
- **`-` before `|`.** The vehicle factory, with
  `(L - Fabber) | (L - Fabber) - (L - Fabber)`, listed its six basic tanks other than
  the fabber. Left to right, or with `|` first, it would list nothing.
- **`&` and `-` left to right.** The air factory, with `(X) - ((X) - (X) & Fabber)` where
  `X` is `Air & Mobile & Basic & FactoryBuild & Custom58 - Bomber`, listed the five basic
  aircraft other than the bomber, the fabber among them. With `&` first it would list
  only the fabber.
- **`-` grouped from the left.** The bot factory, with
  `Bot & Mobile & Basic & FactoryBuild & Custom58 - Fabber - Fabber`, listed the six
  basic bots other than the basic bot fabber. The combat fabricator, which has no
  `Fabber` type, was among them. Grouped from the right it would list the basic bot
  fabber too.

**Tested:** on the same build and day, the server reads `buildable_types` with `-`
before `|` and with `&` and `-` left to right; the stock lists above show its `&` before
`|`. In three more AI-only skirmishes on Duelist, the copy of Queller under test
shadowed the vehicle, bot, and air factories with the expressions above, emptied every
other factory-build list that names them, and gave each factory one factory-build entry,
capped at three units. A unit count every 30 seconds showed what each factory built, and
the server logs a `FactoryManager` error, `which it is not able to do`, for each order
it refuses. In the second and third games, once the caps were met, a second entry
ordered the vehicle fabber from the vehicle factory and the bomber from the air factory.
The server refused the vehicle fabber 3,611 and 6,606 times and the bomber 3,032 and
3,004 times. Every reading of the test expressions leaves both out, and the stock
factories build them, so the server was using the test specs. The first game had no such
entry. The stock factories also build the Ant and the fighter, so only the second and
third games' Ant and fighter results count. The first game's bot fabber refusals show
that its bot factory used the test spec.

- **Vehicle factory,** `(L - Fabber) | (L - Fabber) - (L - Fabber)`: three Ants built
  in each of the second and third games, with no refusal. Read left to right, or with
  `|` first, the Ant is left out.
- **Air factory,** `(X) - ((X) - (X) & Fabber)`: three fighters built in each of the
  second and third games, with no refusal. With `&` first, or grouped from the right,
  only the fabber is left.
- **Bot factory,** `Bot & Mobile & Basic & FactoryBuild & Custom58 - Fabber - Fabber`:
  the basic bot fabber was refused 3,825, 7,175, and 3,808 times and never built.
  Grouped from the right, it is in.

Of the readings these expressions separate, only this section's order fits all three.

**Tested:** on Steam's `labs` build 124750, on 2026-12-10, the AI reads its own
expressions the same way. In an AI-only skirmish on Duelist, a Q-Gold platoon entry with
`debug` on held a `UnitCountOnPlanet` condition with `> 0` for each expression below. Each
gave the same result at every check from sim minute 1 to sim minute 2:

| Expression                           | Left to right | From the right | `\|` first | `&` and `-` first | Logged  |
| ------------------------------------ | ------------- | -------------- | ---------- | ----------------- | ------- |
| `Commander \| Commander & Air`       | nothing       | Commander      | nothing    | Commander         | `true`  |
| `Commander \| Commander - Commander` | nothing       | Commander      | nothing    | Commander         | `true`  |
| `Air & Commander \| Commander`       | Commander     | nothing        | nothing    | Commander         | `true`  |
| `Commander - Air`                    | Commander     | Commander      | Commander  | Commander         | `true`  |
| `Commander & Air`                    | nothing       | nothing        | nothing    | nothing           | `false` |

Only `&` and `-` first fits every row. The last row shows that an expression that
matches nothing prints `false`, not nothing.

**Tested:** on the same build and day, the unit maps and the platoon templates read `&`
before `|` too. Each probe had Q-Gold entries with `debug` on: one whose expression
matches only with `&` and `-` first, a control that matches in every order, and, in the
template game and the second unit-map game, one that matches nothing.

- **Unit maps.** Fabber entries whose `builders` keys had `unit_types`
  `Air & Commander | Commander | Commander & Air`, `Commander` and `Commander & Air`.
  The first two were checked together every time: 10 times in one game, and 13 times in
  a second game that added the third entry. The third was never checked, so an entry is
  checked only for a builder that its key matches.
- **Platoon templates.** Platoon entries with `instance_count` 1, whose templates take
  one unit of `Air & G | G | G & Air`, of `G`, and of
  `Mobile & Land & Air - Fabber - Commander`, where `G` is
  `(Mobile & Land - Fabber - Commander)`. The `Air & G | G | G & Air` platoon formed at
  sim 2:31 and the `G` platoon at sim 2:51, and both stayed active. The third never
  formed, though its `UnitPoolCount` test passed 1,379 times from sim 3:01 until the
  probe stopped at sim 5:50.

**Tested:** in a later game on the same build and day, the unit maps and the platoon
templates read `-` before `|` as well. `X | X - X` matches `X` with `-` first, and also
grouped from the right, which the `&` probes above rule out in these fields. Read left to
right, or with `|` first, it matches nothing. The probe had the same three kinds of entry
as above:

- **Unit maps.** Fabber entries keyed on `Commander | Commander - Commander` and on
  `Commander` were checked together, 18 times each. One keyed on
  `Commander - Commander` was never checked.
- **Platoon templates.** Platoon entries whose templates take one unit of `G | G - G` and
  of `G` both formed at sim 1:22 and stayed active. One of `G - G` never formed, though
  its `UnitPoolCount` test passed 1,456 times from sim 1:26 until the probe stopped at
  sim 4:46.

**Tested:** in two more games on the same build and day, `&` and `-` apply left to
right among themselves, and a run of `-` groups from the left. `X - X & Air` matches `X`
only with `&` first or with `&` and `-` grouped from the right, and `X - X - X` only
with `-` grouped from the right. With brackets,
`X - (X - X & Air)` and `X - (X - X - X)` turn that round: each matches `X` only in the
order this section gives. Applying `-` before `&` gives the same units as left to right
for every expression, so no probe can tell those two apart.

- **`unit_type_string0`.** Q-Gold platoon entries held `UnitCountOnPlanet` conditions
  with `> 0`, as above. `Commander - Commander & Air` and
  `Commander - Commander - Commander` were `false`, and the controls
  `Commander - Air & Commander` and `Commander - Air - Air` were `true`, at every check:
  942 checks each from sim 1:13 to 3:06 in one game, and 2,164 each from sim 1:16 to
  5:17 in the second.
- **Unit maps** (second game). Fabber entries keyed on
  `Commander - (Commander - Commander & Air)`, on
  `Commander - (Commander - Commander - Commander)` and on `Commander` were checked
  together, 15 times each. Entries keyed on `Commander - Commander & Air` and on
  `Commander - Commander - Commander` were never checked.
- **Platoon templates** (second game). Platoon entries whose templates take one unit of
  `G - (G - G & Air)`, of `G - (G - G - G)` and of `G` formed at sim 1:26, 1:30 and
  1:34, and stayed active. Entries of `G - G & Air` and of `G - G - G`, at a higher
  priority, never formed, though each one's `UnitPoolCount` test passed 1,758 times from
  sim 1:18 until the probe stopped at sim 5:17.

**Tested:** in five more games on the same day, on Steam's `labs` build 124751, the
`unit_type_string1` of `UnitRatioOnPlanet` and a placement rule's `unit_type_string`
read expressions in the same order.

- **`unit_type_string1`.** Q-Gold platoon entries held `UnitRatioOnPlanet` conditions,
  whose value is the count of `unit_type_string0` divided by the count of
  `unit_type_string1`.
  In `unit_type_string1`, `Mobile - Commander & (Mobile - Commander)` and
  `Mobile - Commander - Commander` matched every mobile unit but the Commander, and
  `Mobile - Commander | Mobile & Commander` matched every mobile unit. The first would
  also match the Commander with `&` first, and the second with `-` grouped from the
  right. The third would not match every mobile unit with `|` first, read left to right,
  or grouped from the right. Each divided `Mobile` or `Mobile - Commander` in
  `unit_type_string0`, and the ratio was compared with 1 in ways that show whether it
  matched the Commander, beside controls that give the same result in every order. All
  17 conditions gave the result this section's order predicts at each of 1,441 checks
  from sim 1:13 to 4:06. Only `UnitRatioOnPlanet` was tried in these games; `UnitRatio`
  is tested below.
- **Placement rules.** Q-Gold fabber entries for cheap structures each had one
  `unit_count_rules` rule that needs at least one allied unit of an expression within
  200, with `>=`, `Ally` and `FromBaseCenter`. A rule on `Commander & Air`, which
  matches no unit spec, did not stop a build ([section 7](#7-placement)), so each
  expression ends in `| Titan`, which matches Titan specs but no unit in these games.
  In each pair below, the entry that was built matches the Commander in this section's
  order and not in the other order named, and the entry that was not built does the
  reverse. The entries that were built were for a teleporter, a radar and a teleporter,
  and those that were not for an energy storage, a metal storage and an orbital
  launcher.

| Other order                | Built                                                      | Not built                                                                |
| -------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------ |
| `\|` first                 | `Commander \| Titan - Commander`                           | `Commander - (Air & Commander \| Commander \| Commander & Air) \| Titan` |
| `&` before `-`             | `Commander - (Commander - Commander & Air) \| Titan`       | `Commander - Commander & Air \| Titan`                                   |
| `-` grouped from the right | `Commander - (Commander - Commander - Commander) \| Titan` | `Commander - Commander - Commander \| Titan`                             |

The three that were built were in place by sim 1:11. Of the three that were not, the
first was checked 219 times from sim 1:18 to 4:56 in one game and 2,544 times from 1:01
to 5:30 in another, the second 691 times from 1:01 to 2:25, and the third 1,940 times
from 2:24 to 6:34, and none was built by the last unit count. The probe copy of Q-Gold
had its own entries for these five structures removed, and a control game without these
entries built none of them in 5 minutes. The section 7 entry on `Commander & Air` with
`>=` 1, which built teleporters, ran in two games: one with this table's radar entry,
and one with no entry from this table. Both teleporter entries in this table ran in
games without it.

**Tested:** in four more games on build 124751, on the same day, the other
build-condition fields read expressions in the same order. Q-Gold entries held
conditions with `debug` on, on four expressions that match the Commander only in this
section's order:

- `Air & Commander | Commander | Commander & Air` needs `&` before `|`.
- `Commander | Commander - Commander` needs `-` before `|`.
- `Commander - (Commander - Commander & Air)` needs `&` and `-` left to right.
- `Commander - (Commander - Commander - Commander)` needs `-` grouped from the left.

Each condition was also held on `Commander`, as a control, and on `Commander & Air`,
which matches no unit spec. In three team skirmishes on Duelist, Q-Gold and an Idle ally
against an Idle enemy, the four expressions gave the same result as `Commander` at every
check, and `Commander & Air` the result for no unit. Only the second and third games
had the `Commander | Commander - Commander` conditions, and in the second its
`UnitCountAroundBase` condition asked for the wrong count, so only the third tests that
one.

- **`UnitCount`, `AlliedUnitCountOnPlanet`, and the `unit_type_string0` of `UnitRatio`
  and `UnitRatioOnPlanet`**, the two ratios each divided by `Commander`: 3,826 checks
  each from sim 1:16 to 7:54 in the first game, 3,746 from 1:01 to 7:26 in the second,
  and 1,990 from 0:58 to 4:27 in the third.
- **`UnitCountInBase`, `UnitCountAroundBase` and `UnitCountPerPlanetRadius`:** 449
  checks each from sim 1:06 to 7:53, 90 from 0:32 to 7:26, and 18 from 0:30 to 4:17.
- **The `unit_type_string1` of `UnitRatio`.** `Mobile - Commander` was divided by each
  of the three `unit_type_string1` expressions of the `UnitRatioOnPlanet` test above,
  with the same comparisons, and by two controls, `(Mobile - Commander)` and `Mobile`.
  All five gave the result this section's order predicts at each of 3,826, 3,746 and
  1,990 checks.
- **`UnitPoolCount` and both fields of `UnitPoolRatio`.** The pool holds the mobile
  units, not the Commander, so these used the four expressions with
  `(Mobile & Land - Fabber - Commander)` in place of each `Commander`. They gave the
  same result as that expression at each of 3,826, 3,746 and 1,990 checks. For
  `unit_type_string1`, the test was that expression divided by each of the four,
  compared with 1. A divisor that matched no unit could not give 1 while two or more
  units matched, which was so at 2,543, 3,143 and 1,442 of those checks.
- **`HaveSeenEnemyUnits`**, with `boolean` left out, so the condition passed while no
  such unit had been seen. In the team games every expression but `Commander & Air`
  failed at every check, 449, 90 and 18 checks, and `Commander & Air` passed. In a 1v1
  game, which did not have `Commander | Commander - Commander`, the other three
  expressions and `Commander` passed at the checks at sim 0:30, 0:51 and 1:16, and
  failed at the ten from sim 1:42 to 5:33. `Commander & Air`,
  `Orbital & Land & Commander` and `Titan` passed at all 13.

**Tested:** on build 124751, on 2026-12-11, `UnitCountAroundBase` reads its expression
in the same order with `string0` `Enemy`. In a 1v1 on Duelist, Q-Gold against an Idle
army that had only its Commander, Q-Gold entries held it with `value0` 100000 and `>=` 1
on the four expressions above, `Commander`, `Commander & Air`, and `Factory`, once with
`Enemy` and once with `Ally`. With `Enemy`, the four expressions and `Commander` passed
at 2 of 22 checks, at sim 4:06 and 4:16, and failed at the rest; `Commander & Air` and
`Factory` failed at all 22. The AI's bombers destroyed the Idle Commander by sim 4:57,
which ended the game. With `Ally`, all but `Commander & Air` passed at all 22 checks.
Two passing checks are few, but at each the four expressions agreed with `Commander` and
differed from `Commander & Air`.

**Tested:** in the same game, extra spaces around an operator changed nothing.
`UnitCountOnPlanet` `>=` 1 conditions held `Commander & Land` and `Commander - Air` with
two spaces on one side of the operator, and again with two on both sides,
`Commander - Commander` with two on both sides, and `Commander & Air` with two after the
`&`. Each gave the same result as the expression with single spaces at all 22 checks:
the first four passed and the last two failed. Only the last two show that the name
after the extra spaces was read, since it is what makes them fail.

The validators read expressions in this order: `matchesExpression` and `requiresType` in
`scripts/lib/build-contract.js`.

**Reported (dev team), 2026-12-16.** The `unit_type_string0` of
`CanProvideAirSupportWithPoolUnits`, the networks' `outputToTypes`, and the expressions
built into the engine all go through the same parser as the fields above: `&` and `-`
bind tighter than `|` and apply left to right among themselves, and the operand after
each is one type name or one bracketed group. This is the dev team's reading of the
source, the same on the labs build 124754 and on `main`. Neither field was tested in a
game.

The condition counts only targets around an open air-support request. On 2026-12-10, no
use of it or of `UnitCountInCelestialTransit` in the base game, Queller, AI-Bugfixes,
AI-Personalities, Legion, Exiles, Bug Faction, Commander Merger and GWO depended on the
order. A `debug` condition like those above would test the order for the condition, with
a control such as `Mobile | Structure` for enemies near the request that passes while
`Commander & Air` fails. Without that, an expression read in another order and matching
nothing may give the same result. One attempt, on build 124751 on 2026-12-11, had no
such check. In a 1v1 on Duelist, Q-Gold against Q-Gold at economy 5, entries with the
fields of Q-Gold's fighter platoons, `fighter_attack`, `WL_Air` for both layers and
`Fighter_Attack_Queller` as `to_build`, held the condition on `Mobile | Structure`,
`Commander & Air`, `(Air & Mobile)`, and the four expressions above with `(Air &
Mobile)` in place of each `Commander` and `Commander` in place of each `Air`. Each
failed at every check, 3,423 and 3,627 for the two armies, from sim 0:56 to 7:27, though
each army had bombers by sim 2:46 and fighters by 3:18, and one army was destroyed at
about sim 7:00. The control probably never passed because no request was open: only a
land attack platoon that retreats from enemy air units opens one ([air-support
requests](#air-support-requests)), and with the stock TITANS networks [no platoon seems
to retreat](#what-the-stock-networks-answer). So a probe for this field needs a tree
with a `land_attack.json` of its own, whose attack outputs all stay below 0.5 and below
`RunAway`.

**Tested:** on build 124751, on 2026-12-11, `UnitCountInCelestialTransit` reads its
expression in the same order, and `A - B` keeps the units of A that are not B. In a
sandbox on Ka-Boom Battle (issue #337), a Q-Bronze MLA army at economy 3 against an Idle
army, three orbital fabbers were made with `create_unit`, and the AI's own
`OrbitalFabberMoveToPlanet` entry sent two of them to other planets, one at a time.
Probe entries held the test with `>=` 1 and `debug` on the four expressions above with
`(Orbital & Fabber)` in place of each `Commander`. Each passed and failed exactly as
`(Orbital & Fabber)` did, at all 5,654 checks: it passed while an orbital fabber flew,
from about sim 1:40 to 2:31 and 2:40 to 3:38. No orbital fabber carries `Air`, and
`Commander & Air` never passed. `Fabber - Orbital` passed only from about sim 5:58 to
6:08, while a vehicle fabber went to another planet through a teleporter, and `Orbital -
Fabber` only from about sim 3:28 to 3:34, with `Orbital & Recon`, just after three radar
satellites were made with `create_unit`. Neither counted an orbital fabber: both failed
while one flew, except that the satellites' window fell inside the second flight. Read
the other way, each would have passed in the other's window. The satellites counted,
though they did not leave their planet, because the test counts the units of a platoon
that is on a task to move to another planet, from the moment that the task starts (`Read
(source)`). So a `Fabber - Orbital` transit test counts only fabbers that are not
orbital. The single-operator game of 2026-12-10 is in its **Tested:** note in [engine
vocabulary](engine-vocabulary.md#build-condition-types).

The stock networks' `outputToTypes` do depend on the order, as in
`Mobile - Air - Orbital - Titan`, which the report reads as
`((Mobile - Air) - Orbital) - Titan`. None of those mods ships its own networks. No
probe is known for `outputToTypes`, as no build entry holds them.

**Reported (dev team), 2026-12-16.** Three more details of the parser, from the same
reading of the source. The third is tested, below:

- **An unknown type name logs an error and counts as the empty set.** Section 7 has the
  log line, for `Comander`. From build 124761 it stops the server instead: see
  [mistakes in an expression](#mistakes-in-an-expression).
- **A blank expression is the empty set.**
- **Before build 124761, a top-level `& X` on a type that no unit on the army's unit list
  carries empties the whole expression**, also the part after a later `|` (PA bug 2237).
  The top level is outside brackets and before the first `|`. Inside brackets, or after a
  `|`, such an `&` only makes its own part empty. So `A & B | C` matches nothing for an
  army with no unit that has `B`, and `(A & B) | C` matches `C` there. A faction tag such
  as `Custom1` is a type of that kind in a game without the faction's mod. In Galactic War
  each army has a unit list of its own, so another army's units do not help: a Legion army
  has no `Custom58` unit, even against an MLA army. Put brackets round each side of a `|`.
  From build 124761, only the part with the `&` is empty. Some fields go by the unit lists
  of all armies in the game and not by the army's own: a network's `outputToTypes`, and
  the expressions of `HaveSeenEnemyUnits`, `UnitCountInBase`, `UnitCountAroundBase`, and
  `CanProvideAirSupportWithPoolUnits` (`Read (source)`, build 124756). There a type
  empties the expression only if no army has a unit with it.

On 2026-12-16 no expression in `pa/ai_queller/**`, or in the base game's `pa/ai` and
`pa_ex1/ai`, had a top-level `&` before a top-level `|`, so the third detail changes
nothing there. The base game's fabber `buildable_types` have that shape, as in
`Land & Structure & Basic | Factory & Basic`, on types that stock units always carry. No
validator checks for the shape.

**Tested:** on 2026-12-28, in headless games of two AIs without Legion. A
`UnitCountOnPlanet` condition with `> 0` on `Commander & Custom1 | Commander` was false at
every check on build 124758, and true on 124761, in two games for each build. On
`(Commander & Custom1) | Commander` it was true on both, in one game for each. The same day,
in a Galactic War battle with Legion, four `buildable_types` of this shape gave their units
an empty build list on 124758 and the expected one on 124761.

**Faction tags are just unit types.** `Custom58` marks MLA/base-game units; `Custom1`
marks Legion units. Gating content by faction is done by adding the tag to the unit
map's `unit_types` entries, not by adding conditions to build lists.

#### Mistakes in an expression

**From build 124761,** a mistake in a unit-type expression stops the server as soon as it
reads the file, before the game starts. The dev team reported this on 2026-12-23, when no
published build had it. **Tested:** on Steam's `labs` build 124761, on 2026-12-28, in a unit
map, one headless start for each example below. Each one stopped the server. These are
mistakes:

| Mistake                                   | Example           |
| ----------------------------------------- | ----------------- |
| A type name that the engine does not know | `Comander`        |
| Two types with nothing between them       | `Land Tank`       |
| A missing closing bracket                 | `(Land & Tank`    |
| Something else missing or extra           | `Land &`, `Land)` |

The server log names the file, the field, and the mistake. For `Land &` it has
`Error decoding struct UnitMapSpec spec "/pa/ai/unit_maps/ai_unit_map.json": field "unit_types": missing term in "Land &"`.

**A mistake in a unit or weapon spec stops the server too.** `Land &` and `Comander` in the
`buildable_types` of a stock fabber did, and `Mobile &` in the `target_priorities` of a
stock weapon, in one start each. So a unit mod can stop a game that way without any AI file.

A build without the change reads `Land Tank` as `Land | Tank`, and an unknown name as the
empty set. But the missing `|` does not wait for a later `&`, so `Land Tank & Basic` is
`(Land | Tank) & Basic` there. It reads `(Land & Tank` as if the bracket were closed, and
`Land -` as `Land`. `Land &` and `Land)` log an error and match nothing (`Read (source)`,
build 124756). On 124758 the server ran on with `Comander`, `(Land & Tank`, and `Land &`.
To test the `Land Tank` reading on such a build, put `debug` `UnitCountOnPlanet`
conditions with `> 0` on `Air Commander` and `Commander Air`: both should be true while
the AI has its Commander and no air unit.

The dev team found none of these mistakes in the stock AI files or in Queller's. A scan of
both here on the same day agreed.

Two things are not mistakes. On build 124761 the server ran on with both:

- **A faction's type in a game without its mod.** The engine's own list of type names, in
  `server.exe`, has `Shield` and `Custom1` to `Custom58`, so it knows them whether or not a
  unit carries them.
- **A blank expression,** in a unit map, in `buildable_types`, or in a network's
  `outputToTypes`. The stock networks have blank entries.

`validate:base-install` reports an unknown name in Queller's data. Its rule is stricter
than the engine's: a base-game spec must carry the name, or a faction mod in
`scripts/lib/factions.js` must supply it. `validate:schema` reports the other mistakes, in
every unit map, platoon template, build condition, and placement rule. CI has no game
install, so it finds those but not an unknown name: run `npm run verify` on a computer
with the game to find both.

---

## 9. Neural networks

Three networks, named in the engine and therefore not renameable: `land_attack.json`,
`bomber_attack.json`, `fighter_attack.json`. Each is a few megabytes. One condition can
use another file of the same folder: the `string0` of `CanProvideAirSupportWithPoolUnits`
is its name without `.json` (`Read (source)`).

### What they are

Serialised feed-forward multilayer perceptrons, run by `NeuralNetwork::feedForward`.
The topology is readable from the files' own top-level keys, which makes this the
best-evidenced part of this document:

| Field                  | `land_attack` | `bomber_attack` | `fighter_attack` |
| ---------------------- | ------------- | --------------- | ---------------- |
| `inputNodes`           | 77            | 77              | 77               |
| `hiddenNodes`          | 385           | 385             | 385              |
| `hiddenLayers`         | 2             | 2               | 2                |
| `outputNodes`          | 46            | 14              | 9                |
| `hiddenActivationType` | `Exponential` | `Exponential`   | `Exponential`    |
| `outputActivationType` | `Sigmoid`     | `Sigmoid`       | `Sigmoid`        |

### What they decide

**Attack choices, not strategy.** This is the most commonly misunderstood part of PA's AI:
the networks do not decide what to build or when to expand. They say yes or no to a place
that a platoon could attack, and they choose how the platoon picks its target once it has
targets to pick from. They don't rank the places: the AI goes through them in [its own
order](#how-a-land-attack-chooses-where-to-go) and takes the first one that the network
accepts (`Read (source)`).

Each output is a _targeting policy_, and the parallel `outputToTypes` array gives the
unit-type filter that policy applies. `land_attack`'s 46 outputs are roughly 15 target
classes crossed with three engagement modes (plain, kiting, actively microing), plus
`RunAway`. Representative entries:

| Output                        | `outputToTypes`                                              |
| ----------------------------- | ------------------------------------------------------------ |
| `Attack Weakest`              | `(Mobile - Air - Orbital) \| (Structure - (Orbital - Land))` |
| `Attack Fabber`               | `Fabber - Air - Orbital`                                     |
| `Attack Resource`             | `Structure & (MetalProduction \| EnergyProduction)`          |
| `Attack Anti Surface Defense` | `Structure & SurfaceDefense`                                 |
| `Attack Commander`            | `Commander`                                                  |
| `RunAway`                     | _(empty)_                                                    |

#### How an output picks its targets

**Reported (dev team), 2026-12-16.** The PA dev team's reading of the engine source, not
run. Checked against the source of builds 124756 and 124762, which corrects and adds to it
where a point says `Read (source)`.

- **A platoon that acts on an output takes its target from the units that match that
  output's `outputToTypes` entry.** The candidates are units of the armies it is against,
  within its search range, that it sees, holds as a ghost, or has on radar. They come from
  the units themselves, not from the [threat memory](#threat-memory). The platoon must
  also be able to attack a candidate, and to path to it. The output then ranks the
  candidates in its own way, such as weakest or closest. The candidates come from every
  army that is not friendly, a neutral army included. But the network's enemy figures
  count only armies that the AI is hostile to, so neutral units can be attacked and don't
  add to the enemy's strength (`Read (source)`).
- **An output with no matching target is struck off**, and the platoon takes the
  next-highest output, as it does for an output that [`micro_type`](#micro_type) forbids.
  The land and the bomber network try their Commander outputs first, if one reaches the
  threshold below.
- **A platoon runs away when its best attack output is below both 0.5 and the `RunAway`
  output.** So a high `RunAway` output alone never does it: that output is struck off, and
  the next one is used. A low one does the opposite of what one expects: it lowers the
  bar, and the platoon attacks on a weak output. The retreat is short. After about 8
  seconds, or as soon as no target is in range, the platoon stops and picks a new place. A
  land platoon whose only attackers are `Suicide` never runs away, and goes for an enemy
  Commander in range first (`Read (source)`).
- **A blank entry matches no unit.** In the base game only `RunAway` is blank, and its
  action never reads the entry.
- **The attack conditions do not use the entries as a filter.**
  `CanAttackWithPoolUnitsLand`, `CanAttackWithPoolUnitsBomber`, and
  `CanAttackWithPoolUnitsFighter` run the network over candidate places, and pass if the
  best output at some place is at least 0.5. They read `outputToTypes` only to see whether
  that best output's entry is blank. A blank one is taken to be `RunAway`: it is struck
  off, once, and the next-highest output is used. With two blank entries, the second
  counts like any other output (`Read (source)`). Whether enemies of the output's types
  are at the place is not checked. The unit cannon's target pick and the air-support check
  read the entry in the same way.
- **So a network with every entry blank still lets the conditions pass**, on the
  second-best output, and every target pick finds nothing. The dev team's words for it are
  "a rejected network file (all entries blank)". That is the file whose counts [do not
  match](#where-the-networks-load-from) its node counts: it loads with blank entries and
  random weights. But its outputs stay far below 0.5, so with it the conditions fail
  (`Read (source)`).
- **The ranking does not work as named.** In the target pick, the cases that compare two
  candidates run into each other, so the final choice mixes several rankings. Which units
  are candidates does not change. The dev team tracks this as PA bugs 1741 and 1840, and
  has not checked its effect in a game. The rankings run on in this order: closest,
  highest damage, highest metal cost, highest economy rate, highest build rate, weakest.
  So only the outputs that rank by weakest work as named: `Attack Weakest`,
  `Attack Teleporter`, and the fighters' `Attack Mobile Missile Defense`. `Attack Closest`
  mixes all six, and its target is often not the closest unit (`Read (source)`).

So a mod's unit is a target for an output only if its types match that output's entry. A
defence structure with neither `Defense` nor `SurfaceDefense`, for example, is a target
only for the general outputs, such as `Attack Weakest`, whose entry takes every structure
but the orbital ones.

### What the networks see

**Reported (dev team), 2026-12-16.** The PA dev team's reading of the engine source, not
run. The source of builds 124756 and 124762 agrees, and the last three points of the list
below the table are corrected from it (`Read (source)`).

The engine gathers 77 figures for a group of its own units and the same 77 for a group of
enemy units. Each input is one own-side figure as a ratio, as
[`neural_data_mod`](#neural_data_mod) describes. The engine also works out the 77
enemy-side ratios and never feeds them in: the stock files declare 77 inputs, and the
engine feeds only that many. Only finished, live units count. Most figures are kept apart
for mobile units and for structures, and "mobile" here means any unit without
`Structure`, not a unit with the `Mobile` type.

| Inputs                                                                                     | Count | What defines them                                                                                                                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------ | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Commanders                                                                                 | 1     | `Commander`                                                                                                                                                                                                                                                                                                                                                 |
| Structures: all, anti-air, anti-surface, resource, factory, teleporter                     | 6     | `Structure`, with `AirDefense`, with `SurfaceDefense`, with `MetalProduction` or `EnergyProduction`, with `Construction`, and with `Teleporter`                                                                                                                                                                                                             |
| Mobile units: all, fast, artillery, anti-air, fighters, bombers and gunships, anti-missile | 7     | No `Structure`. Fast is `(Bot & Mobile) - Fabber - AirDefense - Construction - Artillery - Heavy - SelfDestruct - Deconstruction - Titan`. Artillery is `(((Tank \| Bot) & Mobile) & Artillery) - Titan`. Anti-air is `AirDefense`. The last three need `Air`: fighters with `Fighter`, the next with `Bomber` or `Gunship`, the last with `MissileDefense` |
| Fabbers, combat fabricators                                                                | 2     | `Fabber`. A combat fabricator is a unit without `Structure` that has `Construction` and neither `Fabber` nor `Commander`                                                                                                                                                                                                                                    |
| Units in each layer class (air, surface, orbital, sub), mobile and structure               | 8     | The layer class, below                                                                                                                                                                                                                                                                                                                                      |
| Health, average and total, mobile and structure                                            | 4     | Current health                                                                                                                                                                                                                                                                                                                                              |
| Metal value and build rate, mobile and structure                                           | 4     | `build_metal_cost`, with a bonus for `production`. Fabbers and Commanders add their build arm. Build rate is the build arm's `construction_demand.metal`                                                                                                                                                                                                    |
| Lowest and highest speed                                                                   | 2     | The `navigation` move speed                                                                                                                                                                                                                                                                                                                                 |
| Weapon damage, average and total, mobile and structure                                     | 4     | The weapons whose target layers include the network's layer                                                                                                                                                                                                                                                                                                 |
| Range, average and longest, mobile and structure                                           | 4     | The same weapons                                                                                                                                                                                                                                                                                                                                            |
| Unit count, armed mobile units, armed structures                                           | 3     |                                                                                                                                                                                                                                                                                                                                                             |
| Damage of each layer class against air, surface, sub, and orbital, mobile and structure    | 32    | The layer class, and the weapon's target layers                                                                                                                                                                                                                                                                                                             |

- **The layer class** is surface for a unit with `Land` or `Naval` and without `Sub`.
  Otherwise it is air with `Air`, otherwise orbital with `Orbital`, otherwise sub with
  `Sub`, and otherwise none. So the Slammer and the Barracuda count as sub here.
- **The network's layer.** In the attack tasks the land network uses surface for both
  sides, the fighter network uses air for both sides, and the bomber network uses surface
  for its own side and air for the enemy side.
- **A mod's unit that lacks a type drops out of the inputs that the type defines.** A
  unit with none of `Land`, `Naval`, `Air`, `Orbital`, and `Sub` is missing from the 8
  layer counts and the 32 layer damage inputs. It still counts in the unit count, the
  health, the metal value, the speed, and the weapon damage and range for all units. A
  building without `Structure` counts as a mobile unit.
- **A teleporter multiplies the structure metal value counted so far by 10**, its own
  included. Structures counted after it are added plain, and a second teleporter
  multiplies again. The order in which units are counted is not fixed.
- **When the place to attack is picked, the enemy figures of nearby places are blended
  in**, at a quarter, except the structure figures. One figure goes wrong there: the
  lowest speed of the enemy becomes 0 as soon as one neighbouring place has no known
  units. So that input nearly always reads 1 in the pick, and says nothing.
- **Averages and speeds compare one typical unit with another.** Two groups of the same
  unit give 1 there, whatever their size. Only the counts and the totals show numbers.

### Air-support requests

**Reported (dev team), 2026-12-16.** The PA dev team's reading of the engine source, the
same on the labs build 124754 and on `main`, and not run.

Only a land attack platoon opens an air-support request, and only when all of these
happen:

1. The platoon is on its attack and has an enemy target in range that matches
   `(Mobile - Air - Orbital) | (Structure - (Orbital - Land))`, so that it runs its land
   network.
2. The network's action comes out as `RunAway`.
3. Of the hostile `Mobile | Structure` units within its search range that it sees, holds
   as ghosts, or has on radar, one or more have an `Air` health value: they pass the
   `Mobile & Air` test in [what the influence types score](#health-types).

The request is withdrawn when the platoon's next check picks any other action, or when its
task resets or ends. That is soon: a [run-away](#how-an-output-picks-its-targets) lasts
about 8 seconds at most. Fighters on their way to it then drop it and look for something
else (`Read (source)`).

The `CanProvideAirSupportWithPoolUnits` condition passes a network name in `string0`, so
build data can query a network directly. It passes when all of these are true:

- `string0` names a network, normally `fighter_attack`, and `string1` and `string2` name
  the AI's own layer and the enemy's.
- The pool units for the entry all move by air.
- The planet has an open request that no other air platoon is answering, and the
  platoon that opened it still exists.
- The network, fed with the enemy units of the types in `unit_type_string0` around that
  platoon, gives a best output of at least 0.5. A blank best output is struck off, once,
  as [in the attack conditions](#how-an-output-picks-its-targets).

So the condition can pass only while a land attack platoon is retreating from enemy
aircraft near it. With the stock TITANS networks that probably never happens: see [what
the stock networks answer](#what-the-stock-networks-answer).

**Reported (dev team).** From the PA dev team's reading of the engine source,
2026-12-03, the same in the public release and on `main`: the condition decides only
whether the fighter platoon forms. The platoon's `FighterAttack` task then searches again
with fixed values: `fighter_attack`, `WL_Air` for both layers, and `Mobile | Structure`.
What the condition reads is in [`engine-vocabulary.md`](engine-vocabulary.md).
So a condition with other values tests something other than what the platoon then does.

### `neural_data_mod`

**`1.0` is neutral.** The scale is centred, not monotonic - which is the thing to get
right before touching it, because a higher value does not make a better AI, and neither
does a lower one.

| Value   | Effect                                                                                   |
| ------- | ---------------------------------------------------------------------------------------- |
| `> 1.0` | The networks see the AI as stronger than it is. Meant as a handicap: the AI overcommits. |
| `= 1.0` | Neutral, and the engine's default.                                                       |
| `< 1.0` | The networks see the AI as weaker than it is. Meant to hold its forces back.             |

With the stock networks it seems to do very little: see [what the stock networks
answer](#what-the-stock-networks-answer).

**A value below `1.0` is not an extra notch of difficulty.** It is for an AI that should be
more conservative with its forces, for example in a free-for-all, where committing an army
leaves you exposed to a third party.

**Reported (dev team).** The mechanism, from the PA dev team's reading of the engine
source, 2026-12-01, the same in the public release and on `main`: the value multiplies the
AI's _own_ side's strength figures before the network sees them. The enemy's figures are
untouched, and so is how the choice is made. At `2.0` the AI believes it is as strong as
an enemy twice its size, and at `1.0` the picture is honest.

In a fight, "own side" is the platoon and everything else in its search range that belongs
to the AI or its allies, structures too, so a platoon near its own turrets reads as
stronger. When a place is picked, and in the attack conditions, only the platoon's own
units count (`Read (source)`). The figures are counts, health, metal value, damage per
second, range and speed: [what the networks see](#what-the-networks-see) lists them. Each
reaches the network as a ratio, own divided by the larger of own and enemy, so once the
AI's figure is at least the enemy's the input reads 1 however large the lead. Where either
side's figure is 0, the input is 1 if the AI's own figure is above 0, and 0 if it is not.
The value applies to the land, bomber and fighter attack decisions, to the network-based
search behind the attack conditions, and to the unit cannon's target search. It does not
apply to `CanProvideAirSupportWithPoolUnits`.

### What the stock networks answer

Computed on 2026-12-30 and 2026-12-31 from the files of the TITANS install (labs build
124762), with the engine's own formula (`Read (source)`). The TITANS land network was then
[tested in games](#what-the-land-network-answered-in-games). **The answers of the others
have not been seen in a game.** Each network got more than 3,000 random sets of inputs, a
set of zeros, which is an own side of nothing, and a search that changed one input after
the other to push the answer down.

| Network           | Lowest best attack output found | Best output, over the random sets                        |
| ----------------- | ------------------------------- | -------------------------------------------------------- |
| TITANS land       | 0.52                            | `Attack Closest Micro`, always                           |
| TITANS bomber     | 0.52                            | `Attack Closest` mostly, else `Attack Highest DPS`       |
| TITANS fighter    | 0.59                            | `Attack Highest DPS`, always                             |
| Base game land    | 0.505                           | `Attack Highest Value Range`, always                     |
| Base game bomber  | 0.52                            | `Attack Highest DPS` mostly, else `Attack Teleporter`    |
| Base game fighter | 0.61                            | `Attack Highest Value` mostly, else `Attack Highest DPS` |

The two land rows take in every output, as the search for a place does. When a land
platoon meets an enemy, [`micro_type`](#micro_type) can strike some off. At 0 and at 1 the
best TITANS output is then the plain `Attack Closest`, and 0.52 stays the lowest. In the
base game, 1 changes nothing, and at 0 the best is the plain `Attack Highest Value`. Its
lowest was 0.496, still above the `RunAway` output, so the platoon goes on.

A network says no only below 0.5. So, as far as this shows:

- **The stock TITANS networks accept every place that they are asked about, and no platoon
  that uses them runs away.** The other tests of the search still refuse places. The base
  game's bombers can run away in rare cases, when their best output has no target in
  range.
- **`neural_data_mod` decides next to nothing with them.** It can change which output
  comes first, and that hardly changes either. It has its full effect only in a tree with
  networks of its own.
- **No air-support request is opened,** so `CanProvideAirSupportWithPoolUnits` never
  passes. That would explain [the game here in which it never
  passed](#unit-type-expressions).

A search is not a proof, and for land and bombers the margin is small. A cheap game check
for the bombers: with `--ai-log` and `debug` on an attack condition, `neural_data_mod` 0.01
and 2.0 should both pass at the same places. For the land network they did.

**To make a network that refuses a fight,** every attack output must go below 0.5. That
stops the attack conditions and the pick of a place. For a platoon that is already in a
fight, every attack output with a target in range must also be below `RunAway`, so keep
that output at 0.5 or more. The strength inputs that show numbers are the counts and
totals: 8, 26, 29, 36, 43, and 44 for mobile units, in [the order of the
inputs](#a-network-of-your-own).

### What the land network answered in games

**Tested** on 2026-12-31 on a headless server, with the stock TITANS land network and the
Normal personality, on a smooth moon of radius 400. The first table is from build 124762,
the second from 124763. Every test ran three times, and all three runs agreed.

**Strength did not stop an attack.** A group waited in the pool. The enemy base had a
Commander or a radar in the middle and advanced laser towers around it.
`CanAttackWithPoolUnits`, which weighs threat and uses no network, looked at the same units
for comparison. The Ants met both kinds of base, the Levelers and the Dox only the one with
a Commander.

| Group       | Advanced towers | `CanAttackWithPoolUnitsLand` | `CanAttackWithPoolUnits` |
| ----------- | --------------- | ---------------------------- | ------------------------ |
| 5 Ants      | 0 or 2          | passed                       | passed                   |
| 5 Ants      | 5, 10, or 40    | passed                       | failed                   |
| 20 Levelers | 0               | passed                       | passed                   |
| 20 Levelers | 40              | passed                       | failed                   |
| 1 Dox       | 40              | passed                       | failed                   |

- With 40 towers, a `neural_data_mod` of 0.01 and one of 2.0 passed too.
- With a changed network that refuses everything, the first condition failed in all six
  runs. So it does go by the network's answer.

**The network hardly sees towers. `Read (source)`, and computed.** It gets only the group's
own share of each figure, and [never the enemy's](#what-the-networks-see). A land group has
no structures, so its inputs for structures are 0, whether the enemy has no tower or 40.
Only the share of the total number of units changes. Against a group equal to its own, 40
towers lower the best attack output from 0.692 to 0.685, and the network says no only below
0.5.

An item that asks `CanAttackWithPoolUnits` instead does not cure this. The group then forms
when some place is weak enough, but its `LandAttack` task picks the target with the network
all the same (`Read (source)`).

**A base with a Commander came first, then undefended economy.** Four groups of 5 Ants had
an enemy base on one side and an outpost on the other, each as far from the AI's
Commander. The base also had 3 power plants and 1 Dox, the outpost 1 Dox and no towers.
The Ants appeared at 100 seconds, when the AI knew both places.

| Base                 | Outpost                         | What the groups did                                                     |
| -------------------- | ------------------------------- | ----------------------------------------------------------------------- |
| Commander, 40 towers | 6 extractors                    | All 20 Ants died at the base, which lost nothing                        |
| Commander, no towers | 6 extractors                    | Killed the Commander and 2 of 3 power plants, and all 20 died there     |
| Radar, 40 towers     | 6 extractors, or 3 power plants | Destroyed the outpost, then all 20 died at the base, which lost nothing |
| Radar, no towers     | 6 extractors                    | Destroyed the outpost, then the base, and lost no Ant                   |
| Radar, 40 towers     | 6 energy storages               | All 20 died at the base. The outpost lost nothing                       |

- With a Commander in the base, the outpost lost nothing. So a weak group leaves easy
  targets alone and dies at a strong base, but it can also win the game when that base is
  weak.
- Energy storages have no [`Economy`](#economy-types), so they are no target [while the AI
  knows of any other enemy economy](#an-army-without-scouts-stays-at-home).
- With the outpost gone, the groups went on to the 40 towers.

**Not tested:** how often a group attacks a base that is too strong for it in a full game,
and which route it takes. In eight 15-minute games of the stock AI against itself,
`CanAttackWithPoolUnitsLand` passed at every check at which `CanAttackWithPoolUnits` did.
That doesn't settle it, because the second one passes as soon as one weak place is in
reach.

### Where the networks load from

**Reported (dev team).** From the PA dev team's reading of the engine source,
2026-12-01, the same in the public release and on `main`.

The engine looks for a `neural_networks` folder under the personality's `ai_path`. If
there is none, it uses the shared networks in `/pa/ai/neural_networks/`. They are read
when the first AI that needs them starts, and kept for the match. A successful load logs
nothing. Up to build 124757 a game restarted from an earlier point keeps them, and from
build 124758 it reads the files again (`Read (source)`).

So every stock tree, and every mod tree that ships no networks, runs on the trained stock
networks, and all those AIs share one copy. An AI whose tree has its own folder has a copy
of its own (`Read (source)`). This is the one exception to [what does not
inherit](#what-does-not-inherit).

**The fallback is all or nothing.** It applies to the folder, not to each file. A tree
that ships its own `neural_networks` folder with a file missing or rejected has no network
of that kind, and the stock file is not used in its place. Until an attack platoon runs,
the attack conditions then use the plain search and the air-support condition always
fails. The first attack platoon of that kind builds an untrained, random network in its
place and logs `Initializing new land_attack neural network.` (or the bomber or fighter
equivalent) under `--ai-log`; that AI uses the random network for the rest of the match,
in the build conditions too.

**A file whose counts do not match its node counts switches its network off** for the
whole match, and nothing replaces it, if the node counts themselves are the ones that the
engine expects (`Read (source)`). If they are wrong too, the first attack platoon replaces
it with a random one: see [a network of your own](#a-network-of-your-own). It loads with
random weights near 0 and blank entries, and the log has
`Amount of neural network data does not match the expected amount given the number of nodes.`
Its outputs stay far below 0.5: over 40 such networks of each kind, computed and not seen
in a game, the best was 0.22. So the attack conditions that use it never pass. A tree with
its own folder should hold all three files, each with the right counts.

The binary's layout agrees: the literal `ai_path` sits next to a relative
`/neural_networks/`, a separate absolute `/pa/ai/neural_networks/` exists, and the
"Initializing new" messages are present. `npm run refresh:vocabulary` asserts all three.
The order of the pair depends on the build. On Steam's `labs` build 124743, and on each
build the refresh read before it, `ai_path` came immediately before `/neural_networks/`.
On the labs builds 124749, 124750, 124751, 124754, 124755, 124757, and 124758 it comes
immediately after, and that is the order the refresh asserts. Build 124731 was not read
again after that.

### How they are produced

PA ships the scripts of the trainer, not the trainer. `server-script/states/neural_net.js`
is a dedicated headless server state that loads `server-script/neural_net_config.js` - two
commanders on a single small moon at double economy - and hands off to
`neural_net_playing.js`, which marks both armies as AI and lets them fight to a defeat
check. The learning itself is only in special builds of the server that the dev team
trains with. In the server that players have, that state runs a normal game of two AIs:
nothing is learned, no `Saved neural network: ` line or file appears, and
`--neural-learnrate`, `--neural-momentum`, and `--neural-randomrate` do nothing
(`Read (source)`). One option does work: with `--neuralnetdatadir` on the server's command
line, every AI reads all its networks from that folder on the disk and from nowhere else.
That is a quick way to try a network without a mod.

So neither the format nor the load path stops a mod shipping its own networks, but it has
to make them outside the game. The risk is a missing file, or one with wrong counts:
neither gets the stock network.

### A network of your own

**`Read (source).`** All of this section. It is the same in both builds that were read.

**The file.** It is one JSON object. The stock files show the shape.

- **Needed keys:** `inputNodes`, `hiddenNodes`, `outputNodes`, `hiddenActivationType`,
  `outputActivationType`, `inputWeights`, `inputBiasWeights`, `hiddenLayers`, and
  `outputToTypes`. `outputNames` does nothing in a game.
- **The size is fixed for the attack networks:** 77 inputs, 385 hidden nodes, and 46, 14,
  or 9 outputs. The number of hidden layers is free, but not 0. A file of another size
  works in the build conditions until the first attack platoon of that kind starts. Then a
  random network replaces it, with the `Initializing new` line.
- **`inputWeights`** has `inputNodes` times `hiddenNodes` numbers: first all the weights
  from input 1 to each hidden node, then all from input 2, and so on. `inputBiasWeights`
  has one number for each node of the first hidden layer.
- **`hiddenLayers`** has one object for each hidden layer, with the `weights` and the
  `biasWeights` that lead from it to the next layer, and from the last one to the outputs.
  `weights` goes by the node that they leave, as above. `biasWeights` has one number for
  each node that they reach. Every list must have exactly that length.
- **A node's value** is its activation function, applied to the sum of each source value
  times its weight, **minus** the node's bias.
- **Activation types,** in upper or lower case: `Linear` keeps the sum. `Sigmoid` takes it
  to between 0 and 1. `RecLinear` turns a negative sum into 0. `RecLinearLeaky` turns
  every sum of 0 or less into 0.01, which is not the usual function of that name.
  `Exponential` keeps a positive sum and turns a negative sum x into e to the power x,
  minus 1. Another name, or none, rejects the file with no log line.
- **To make a simple one by hand,** use one hidden layer and set most weights to 0. An
  output with only a bias has a fixed value: with `Sigmoid`, a bias of -5 gives 0.99, and
  one of 5 gives 0.01.

**The outputs** go by position, in the order of `outputNames` in the stock files.
`outputToTypes` filters the targets of an output and does not change what it does. In
`land_attack` each class has three outputs in a row: plain, `Range`, and `Micro`. Each
class [ranks its targets](#how-an-output-picks-its-targets) in one way:

| Ranks by     | Land classes                                                                                 | Bomber outputs                               | Fighter outputs                                   |
| ------------ | -------------------------------------------------------------------------------------------- | -------------------------------------------- | ------------------------------------------------- |
| Weakest      | Weakest, Teleporter                                                                          | Weakest, Teleporter                          | Weakest, Mobile Missile Defense                   |
| Closest      | Closest, Commander                                                                           | Closest, Mobile Anti Air, Commander          | Closest                                           |
| Damage       | Highest DPS, Mobile Artillery, Fast Units, Mobile Units, Anti Surface Defense, Other Defense | Highest DPS, Anti Air Defense, Other Defense | Highest DPS, Mobile Anti Air, Mobile Anti Surface |
| Metal cost   | Highest Value                                                                                | Highest Value                                | Highest Value                                     |
| Economy rate | Resource                                                                                     | Resource                                     | -                                                 |
| Build rate   | Combat Fab, Fabber, Factory                                                                  | Fabber, Combat Fab, Factory                  | Fabber                                            |

**The inputs in order.** [What the networks see](#what-the-networks-see) says what defines
each one:

| Inputs   | Figure                                                                                                                                                                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1        | Commanders                                                                                                                                                                                                                                             |
| 2 to 7   | Structures: all, anti-air, anti-surface, resource, factory, teleporter                                                                                                                                                                                 |
| 8 to 14  | Mobile units: all, fast, artillery, anti-air, fighters, bombers and gunships, anti-missile                                                                                                                                                             |
| 15, 16   | Fabbers, combat fabricators                                                                                                                                                                                                                            |
| 17 to 24 | Units of each layer class (air, surface, orbital, sub): 17 to 20 mobile, 21 to 24 structures                                                                                                                                                           |
| 25 to 28 | Health: average and total of mobile units, average and total of structures                                                                                                                                                                             |
| 29 to 32 | Metal value and build rate of mobile units, metal value and build rate of structures                                                                                                                                                                   |
| 33, 34   | Lowest and highest speed                                                                                                                                                                                                                               |
| 35 to 38 | Weapon damage: average and total of mobile units, average and total of structures                                                                                                                                                                      |
| 39 to 42 | Range: average and longest of mobile units, average and longest of structures                                                                                                                                                                          |
| 43 to 45 | Units, armed mobile units, armed structures                                                                                                                                                                                                            |
| 46 to 77 | Damage of a layer class against a layer, each as mobile units and then structures. The classes come in the order air, surface, orbital, sub, and in each the layers in the order air, surface, sub, orbital. So 56 and 57 are surface against surface. |

---

## 10. Personalities

Personalities are **JavaScript object literals, not data files.** The single source for
the stock roster is `media/ui/main/game/new_game/js/ai.js`. Two parts of it look like more
than they are (`Read (source)`):

- **Its opening comment block is not the whole schema.** It leaves out `ai_path`,
  `percent_land`, the five `percent_open_*` fields, `personality_tag`, `intel_spacing`,
  and `starting_location_evaluation_radius`.
- **Its `paAI` object holds the values of the stock difficulties, not the defaults.** A
  field that a personality leaves out takes the engine's own default, which is in the
  table below.

### Field schema

The engine's own list is a contiguous string table in `server.exe`. The table below has
every field on it, and the defaults are `Read (source)`, the same in both builds that were
read.

| Field                                                                               | Default                     | Controls                                                                                                                                 |
| ----------------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `ai_path`                                                                           | `/pa/ai`                    | Root for all seven load locations.                                                                                                       |
| `idle`                                                                              | false                       | AI does nothing at all.                                                                                                                  |
| `percent_vehicle`, `percent_bot`, `percent_air`, `percent_naval`, `percent_orbital` | 0.45, 0.25, 0.2, 0.05, 0.05 | Factory proportions for `Need*Factory` and `NeedOrbital*` - see below. _Reported (dev team), 2026-12-23._                                |
| `percent_land`                                                                      | none                        | Split 50-50 between vehicle and bot when either is missing - see below. _Reported (dev team), 2026-12-23._                               |
| `percent_open_vehicle`, `_bot`, `_air`, `_naval`, `_orbital`                        | the matching `percent_*`    | No longer choose the opening, only where the main base goes - see below. Unused by stock data. _Reported (dev team), 2026-12-23._        |
| `personality_tag`                                                                   | none                        | Singular form. Engine-supported, unused; everything uses the plural.                                                                     |
| `personality_tags`                                                                  | empty                       | Free-form flags read by `HasPersonalityTag`. **The primary hook for swapping behaviour.** It must be a list.                             |
| `metal_drain_check`, `energy_drain_check`                                           | 0.55, 0.65                  | Back `CanAffordPotentialDrain`: the efficiency that must remain once a unit's drain is added. _Reported (dev team), 2026-12-01._         |
| `metal_demand_check`, `energy_demand_check`                                         | 0.72, 0.8                   | Back `CanAffordBuildDemand`. _Reported (dev team), 2026-12-01._                                                                          |
| `micro_type`                                                                        | 2                           | `0` none, `1` platoon, `2` squad, as `ai.js` names them. Land attack platoons only - see below.                                          |
| `go_for_the_kill`                                                                   | true                        | Only which enemy army the AI makes its [focus](#go_for_the_kill).                                                                        |
| `priority_scout_metal_spots`                                                        | true                        | Only the first scouting of places that the AI has never seen: [`Scout`](#scout) has the weights.                                         |
| `enable_commander_danger_responses`                                                 | true                        | Whether `WantCommanderOffPlanet` and its teleporter twin can pass. _Reported (dev team), 2026-12-27._                                    |
| `neural_data_mod`                                                                   | 1.0                         | Multiplies the AI's own strength as the networks see it. `1.0` is neutral - see above.                                                   |
| `adv_eco_mod`, `adv_eco_mod_alone`                                                  | 1.3, 0.85                   | How much economy before teching. Backs `HaveEcoForAdvanced`.                                                                             |
| `factory_build_delay_min`, `factory_build_delay_max`                                | 0, 0                        | [Random stall](#the-delays) between factory builds - the main handicap dial.                                                             |
| `unable_to_expand_delay`, `per_expansion_delay`                                     | 0, 0                        | Seconds of failed attempts before `UnableToExpand` turns true, and the wait before each expansion - see [the delays](#the-delays).       |
| `fabber_to_factory_ratio_basic`, `_advanced`                                        | 1.5, 1.0                    | Back `Need*Fabber`. Also the minimum-fabber step of `NeedBasic*`/`NeedAdvanced*Factory`. _Reported (dev team), 2026-12-03._              |
| `fabber_alone_on_planet_mod`                                                        | 2.0                         | When alone on a planet, multiplies the two ratios above, the minimum in the `MetMin*` tests, and the maximum number of fabbers.          |
| `factory_alone_on_planet_mod`                                                       | 0.5                         | When alone on a planet, multiplies the measured basic-to-advanced ratio that the next field is compared with.                            |
| `basic_to_advanced_factory_ratio`                                                   | 0                           | Applied by every `NeedBasic*Factory` and `NeedAdvanced*Factory` condition when its `boolean` is true. _Reported (dev team), 2026-12-01._ |
| `min_basic_fabbers`, `max_basic_fabbers`                                            | 1, 8                        | Back `MetMinBasicFabberCount`. Also gate `NeedBasic*Factory` and cap `NeedBasic*Fabber`. _Reported (dev team), 2026-12-03._              |
| `min_advanced_fabbers`, `max_advanced_fabbers`                                      | 3, 20                       | Back `MetMinAdvancedFabberCount`. Also gate `NeedAdvanced*Factory` and cap `NeedAdvanced*Fabber`. _Reported (dev team), 2026-12-03._     |
| `intel_spacing`                                                                     | 200                         | Nothing: the engine reads it and never uses it. The planet's size sets the distance between [intel points](#intel-points).               |
| `starting_location_evaluation_radius`                                               | see below                   | How far around a start zone the AI [counts spots](#the-start-zone).                                                                      |

The engine corrects no value that is out of range, except that `micro_type` wraps round.
In a field that is true or false, any text counts as true, `"false"` too.

`display_name` and `name` are UI-only and never reach the engine.

`econ_rate` is **not** a personality field - it is a raw economy multiplier attached to
the army. Galactic War uses it heavily, and the neural-net training config sets it to 2.
An AI whose army has a rate of 0 or less does nothing at all, as with `idle`
(`Read (source)`).

#### `go_for_the_kill`

**`Read (source).`** It changes only which enemy army the AI makes its focus on a planet.
Each planet has a focus of its own. The AI picks one after 5 minutes and again every 5
minutes, while it has a base there that is not Inactive, and at once when the focus is
defeated or becomes an ally.

- **With the field false,** it takes the army with the largest known `Economy` on the
  planet, counted up to double for one that is near, and a quarter more for the present
  focus.
- **With the field true,** it goes for an army whose known `Economy` there is below 65% of
  the average of all enemies. An army that the AI knows of nowhere on the planet has 0, so
  it counts as weak too.
- **It does not stay with a weak army** (PA bug 2703, tested below). At the next pick the
  weak army is the present focus, and a stronger one takes the focus back. The pick after
  that goes to a weak one again. So with a weak enemy in the game, the focus changes about
  every 5 minutes.
- **With one enemy** the field does nothing. Before build 124761 the map's own armies
  counted as enemies with an `Economy` of 0, so there the focus went to them even in a game
  against one enemy.

What the focus does (`Read (source)`):

- **Attacks:** it doubles the value of [places to
  attack](#how-a-land-attack-chooses-where-to-go) where that army is. Every attack platoon
  uses that value, not only those on land, and so do the Unit Cannon and the orbital radar.
  Places with an enemy Commander still come first, whoever owns them.
- **Planets as weapons:** the army counts 10 times in the choice of a planet to [hit or
  fire at](#planet-engines-and-the-planet-weapon).
- **Conditions:** `FocusTargetThreat` and `FocusTargetThreatRatio` read it. With this field
  true, their answer can change at every pick, although nothing on the planet did.
- **Nukes do not use it** (PA bug 2704). They take [their own order of
  places](#how-a-nuke-picks-its-target). So a silo that waits until the focus has no
  anti-nuke can still fire at another army.

With `--ai-log`, each pick writes `Setting focus target to`.

**Tested:** on Steam's `labs` build 124763, on 2026-12-31, with an AI that built nothing
and two enemy armies, one with 20 Energy Plants and one with 4.

- **With the field true,** the focus changed at all 5 picks after the first one, in 3 of 3
  runs. It did the same in 3 of 3 runs with the poor army on a moon that the AI never saw.
  With 20 plants against 18 it never changed.
- **With the field false,** it stayed on the rich army, in one run of each setup.
- **A condition followed it.** The AI saw the rich army's Anti-Nuke Launcher all the time,
  and `FocusTargetThreat` with `AntiNuke`, `<=`, and 0 was true and false by turns.
- **Attacks followed it.** Of two like enemies, one had 20 more plants farther off. With
  the focus on that one, 24 Ants destroyed 8 to 10 of its buildings. With the focus on the
  other, they destroyed no building of either, and where they went was not seen. Three runs
  each.
- **Nukes did not.** The focus had 8 Advanced Energy Plants, 3 of them together, and the
  other enemy had 5 together. With the field false, the nuke destroyed those 5 in 6 of 6
  runs, 3 with the armies on each side. 24 Ants in the same world attacked the focus first
  in 6 of 6 runs, but also in 4 of 6 runs before there was a focus.

#### The delays

**`Read (source).`**

- **`factory_build_delay_min` and `factory_build_delay_max`:** each time a factory
  finishes a unit and goes idle, the AI draws a new random time between the two. The first
  order of a new factory has no delay. It holds for every factory, missile launchers and
  the Unit Cannon too. With a maximum below the minimum there is no delay, so a
  personality that sets only the minimum has none.
- **`per_expansion_delay`** runs only while the AI wants a base on that planet and has a
  fabber or a Commander there. It holds before the first extra base too, and starts again
  after each new base. A search that finds no place does not start it again: the AI
  searches once a second.
- **`unable_to_expand_delay`** counts those failed seconds.

#### The start zone

**`Read (source).`** `starting_location_evaluation_radius` is the distance around a start
zone in which the AI counts metal and energy spots, but only metal spots in builds 124759
and 124760. Without the field, that is the zone's radius plus 30. A set value counts only
if it is larger than that, and it is cut to the planet's radius.

- **From build 124759,** a zone's score is higher with more spots, with spots that are
  closer, and on a planet with more spots for its size. The AI counts only spots that the
  Commander can reach, and from build 124761 every kind that the army can build on. If no
  zone has such a spot in range, it takes the zone nearest to one.
- **In build 124758,** the score is higher with spots that are closer on average, and on a
  planet with more spots for its size. The number of spots in range does not count, and
  neither does whether the Commander can reach them. If no zone has a spot in range, the
  AI takes a random zone on the planet with the most spots for its size.
- **In builds 124755 to 124757,** a defect makes the AI take the last zone in the list
  that has any spot in range. So there the field only decides which zones count.

With both `--ai-log` and `--ai-debug`, the log has a line with `has score` for each zone.

### The `percent_*` fields

**Reported (dev team), 2026-12-23,** read from `main` and not run.

**Factory shares.** The last step of each `Need*Factory` condition passes when:

```text
share of this tier's factories on the planet x sum of the values <= the kind's own value
```

- **Only the proportions count.** A total above or below 1 does no harm, although the
  comment block in `ai.js` gives each field a range of `[0 1]`.
- **The sum holds only the kinds that the AI can build there at that moment.** If it can
  build vehicles or bots but not both, the one it can build gets both values added
  together. The missing one's value is in fact added to the own value of every kind that
  is tested: with the default values and no vehicles, air's limit goes from 20% to 65%. So
  such an AI also builds more air, naval, and orbital factories than its fields say
  (PA bug 2658, `Read (source)`).
- **A kind counts if at least one base has room for it.** The main base always takes part.
  Another base does only while it is Active and the AI has a finished fabber on the
  planet, and a Commander is not one. A vehicle factory also needs a base that land units
  can leave, and a naval factory one that ships can leave. A bot factory needs only room,
  and an advanced orbital factory not even that (`Read (source)`).
- **This step cannot refuse every kind.** A kind at exactly its share passes, and at least
  one kind that can be built always does. The steps before it can still refuse:
  [engine vocabulary](engine-vocabulary.md#build-condition-types) has those, and says
  which factories each kind is measured against.
- **A value of `0` does not rule a kind out.** While the AI has no factory of that kind on
  the planet, its share is 0 and the test passes, so the AI can still build one.
- **Orbital can be left out.** The other kinds also pass if they are within their share of
  a sum without orbital.

**Missing fields.** What vehicles and bots get depends on which fields are set. The dev
team found this the same in the older builds it compared, and did not name them.

| The personality sets                       | Vehicles and bots get                                                         |
| ------------------------------------------ | ----------------------------------------------------------------------------- |
| `percent_vehicle` and `percent_bot`        | Their own values. `percent_land` is ignored.                                  |
| `percent_land`, and at most one of the two | Half of `percent_land` each. A `percent_vehicle` or `percent_bot` is ignored. |
| No `percent_land`                          | Their own values, or the default for one that is missing.                     |

The defaults are vehicle 0.45, bot 0.25, air 0.2, naval 0.05, and orbital 0.05.

The palobby wiki calls `percent_land` "no longer used", which is wrong: stock Galactic
War depends on it. Its faction personalities set `percent_land` and neither of the other
two. When a war is generated, `gw_start.js` adds both to the ordinary enemies, which
then ignore `percent_land`. It does not add them to a boss, so a boss gets half of its
`percent_land` for vehicles and half for bots.

**`percent_open_*`.** These fields no longer choose the opening. They once picked the
first factory in `Need*Factory`. A comment in the code says why that check was removed: an
AI that could not build its preferred first factory never built a second one either. One
side effect is left: the AI may move its main base if the preferred kind of factory does
not fit there. On 2026-12-23 a repair was under discussion and nothing had been built (PA
bug 389). A field that is left out takes the value of its `percent_*` field, after
`percent_land` has been split. So the side effect is there for an AI that sets none of
them too, and with the default values the preferred kind is a vehicle factory. It ends
once the AI has a factory of that kind on the planet. `percent_open_naval` and
`percent_open_orbital` have no effect at all (`Read (source)`).

Two more points are from the dev team's answer of 2026-12-22, read from `main` and the
labs build 124757:

- The preferred kind is picked from `percent_open_vehicle`, `_bot`, and `_air`, so it is
  never a naval factory or an Orbital Launcher. If nothing is picked, this reason for a
  move is skipped.
- The pick has two defects, also in PA bug 389. Air is compared with itself, so it is
  never picked. The bot check reads `percent_bot` where it should read `percent_open_bot`.

### `micro_type`

**Reported (dev team).** From the PA dev team's reading of the engine source, 2026-12-01.

| Value | A land attack platoon may choose                             |
| ----- | ------------------------------------------------------------ |
| `0`   | The plain outputs only, such as `Attack Weakest`.            |
| `1`   | Those, and the `... Range` outputs: "keep at range" attacks. |
| `2`   | Both of those, and the `... Micro` outputs: full micro.      |

Every attack choice goes through that check, so `0` does forbid the `Range` and `Micro`
outputs. Micro still appears at `0`, for these reasons:

- **A bug makes most plain outputs run the micro behaviour** - see the last limit below.
  This is the main one.
- **The setting covers land attack platoons only.** Air, naval and orbital platoons have
  no micro setting at all.
- **An unset `micro_type` is `2`**, full micro. Values above `2` wrap round, so `3`
  behaves as `0`.
- **Some movement belongs to the unit, not the AI** - firing while moving, for example.

The outputs are those of `land_attack` in [section 9](#9-neural-networks), where every
target class has a plain, a `Range` and a `Micro` variant. Its limits:

- **`Range` and `Micro` need a planet with a radius of 300 or more.** The code's only
  stated reason is that keeping range on small planets "doesn't work right". A `Range`
  output also needs at least one unit in a `General`, `Fast`, or `Artillery` squad. It
  does not look at the units' weapons (`Read (source)`).
- **A forbidden output is skipped**, and the platoon takes the next-highest one.
- **It does nothing where no network is used**, and nothing for bombers or fighters,
  whose networks have no such outputs.
- **A long-standing bug blunts it.** For every target class except `Weakest`, the plain
  and `Range` choices run the micro behaviour anyway, so the setting changes much less
  than it should. The dev team has logged it (PA bug 1748).

### The stock roster

Eight vanilla personalities: `Idle`, `Easy`, `Normal`, `NormalPlus`, `Hard`,
`Relentless`, `Absurd`, and `Random` (resolved client-side at game start). Difficulty is
expressed almost entirely through the numeric fields, such as the factory delays and
`micro_type`. What each field does, and its default, is in the [field
schema](#field-schema).

TITANS additionally defines the Queller personalities in the same file, gated behind
`api.content.usingTitans()`. They are the only stock personalities that set `ai_path`.

Galactic War does not use this table. It has its own difficulty schema in
`ui/main/game/galactic_war/shared/js/gw_balance.js`, plus GW-only concepts (economy
scaling by distance from the capital, minion counts, galaxy-size modifiers). Most fields
there have the engine's names, and `gw_start.js` maps the few that are camelCase, such as
`microType` and `goForKill`. In build 124762 it does not copy `percent_orbital` and
`starting_location_evaluation_radius`. So a stock Galactic War AI has the
`percent_orbital` of its faction, and no evaluation radius of its own.

### `personality_tags` and `HasPersonalityTag`

This is how one `ai_path` serves many personalities. A build entry gates itself on a
tag, and a personality declares which tags it has.

The essential and easily-missed property is **polarity**. A tag tested with
`boolean: false` _excludes_; tested with `boolean: true` it _includes_. Because most
tests in practice are negative, **a tag that no personality declares does not disable
anything - it makes every negative test of it unconditionally true.** A deleted
personality can therefore leave live tests behind that now always pass.

Stock data gates on `Tutorial`, `SlowerExpansion`, `PreventsWaste`, `GalacticWar`,
`GWAlly` and the Queller tags. `Default` is tested by nothing - it is inert.

---

## 11. The stock AI tree

`/pa/ai` is a complete, working AI tree and the best reference implementation available.
It is worth reading before writing a new one.

- `media/pa/ai/` - the base game's tree. Files are named `<consumer>_<domain>_builds.json`:
  `fabber_air_builds.json`, `factory_orbital_builds.json`, `platoon_land_builds.json`,
  and so on, plus `platoon_templates.json` and `ai_unit_map.json`.
- `media/pa_ex1/ai/` - the TITANS overlay. Shadows some of the above under identical
  names, and _adds_ alongside them with `_additional` and `_x1` suffixes. It also carries
  `tutorial/` subdirectories gated by the `Tutorial` personality tag.
- `media/pa/ai/neural_networks/` - the three networks. TITANS ships its own copy under
  `media/pa_ex1/ai/neural_networks/`, with the same shape and outputs and slightly
  different weights; at runtime both are `/pa/ai/neural_networks/`, and TITANS loads the
  `pa_ex1` copy.

`ai_unit_map_x1.json` is the clearest illustration of the additive convention: it
contains the TITANS units and nothing else, and because the engine merges every `.json`
in the directory it simply concatenates onto `ai_unit_map.json`.

TITANS' delta to the base unit map is also instructive - beyond adding units, it adds
the `Custom58` faction guard to every set-valued entry, turning `Factory & Basic` into
`Factory & Basic & Custom58`. That change is what makes a second faction possible at all.

**The tutorial templates reuse stock template names.**
`pa_ex1/ai/platoon_templates/tutorial/platoon_tutorial_templates.json` defines templates
under the same names as `platoon_templates.json`, and some of the definitions differ.
The `Tutorial` tag gates build entries, not templates, so both files are read for every
AI that reads the tree. [The definition that is read first wins](#3-the-load-pipeline),
and that order is not fixed, so which one a platoon gets has varied. The test was
whether Hornets left with the Bumblebees, which only the tutorial definition allows:

- 2026-11-27, a skirmish with `--nomods` on build 124739, `/pa/ai/`: the
  `platoon_templates.json` definition. The Hornets stayed at base.
- 2026-11-30, a Galactic War battle under GW-AI-Overhaul on labs build 124743,
  `/pa/ai/`: the `platoon_templates.json` definition. The Hornets stayed at base.
- 2026-12-03, the same mod's `/pa/ai_penchant/` tree: the tutorial definition. The
  Hornets stayed home once the tutorial file there held no duplicate name.
- 2026-12-08, a skirmish on labs build 124749 with another server mod mounted,
  `/pa/ai/`: the tutorial definition.

So give a template a name that no other file in the tree uses.

For per-value usage counts across the stock tree, see the "Base AI" column in
[engine vocabulary](engine-vocabulary.md).

---

## 12. Diagnostics

The engine reports some of the names that do not resolve, and most of those only if asked.

| Flag         | Effect (the engine's own description) |
| ------------ | ------------------------------------- |
| `--ai-log`   | "Enables AI logging."                 |
| `--ai-debug` | "Enables AI debugging."               |
| `--no-ai`    | "Prevents ticking of AI armies."      |

`--ai-log` writes AI diagnostics to the server log, including files the AI tried to load
and could not, and each unit-map key that leads to no unit, or to more than one, where one
is needed. Reach for it before concluding a build entry works because nothing visibly
broke. **It does not report a key that is not in the unit map at all,** in `to_build` or
in `builders`: the AI [skips such an entry without a word](#one-usable-fabber-entry). So a
log without such lines does not prove that every name resolved. Check the names against
the unit map too, as `validate:refs` does in this repo.

`--ai-debug` adds a per-unit threat table to the server log at game start: the spec path,
the unit's reach, and its value on every influence type - see [what the influence types
score](#what-the-influence-types-score). It is written once, for the first AI of the game
only (`Read (source)`).

`PA.exe` passes `--ai-log` and `--ai-debug` on to the local server that it starts, and not
`--no-ai`. That one works only on the server's own command line. With it, the AI also
loads none of its data, and takes the first start zone that it is offered
(`Read (source)`).

#### What a pause writes

**With both flags, the server writes the state of every AI each time the game is paused.**
**Reported (dev team), 2026-12-26,** and **tested** the same day on build 124758 (labs), in 24
headless games paused up to seven times each. For each AI and planet the log then has:

- **`rally points: land ... naval ... orbital ...`** as positions. All three numbers after `land`
  are 0 where there is no land rally point. The AI updates them about every 10 seconds, so pause at
  least that long after the units arrive.
- **`base-radius ... outer-base-radius ... intel ... main ...`:** the base radii there,
  and the position of the main base, or three zeros if the AI has no base there
  (`Read (source)`).
- **`planetEnemyTotals`** and **`planetEnemyTotalsOnPlanet`:** what the AI knows of the
  enemy there, for each influence type. A known enemy Commander adds 100,000 to
  `Commander`. The first also has units on their way to the planet, the second only those
  that are on it now. In both, a unit that the AI has lost sight of counts for [less and
  less](#threat-memory) (`Read (source)`).
- **One line for each place on the planet,** with its number of spots and the known values
  of both sides there. The number takes in spots that something stands on. Build 124762
  writes metal and energy spots as two numbers, and build 124756 writes one, as
  `resource spots` (`Read (source)`).
- **`land-requested`, `recon-requested`, and `orbital-requested`** where the planet has an
  open request, and the number of `teleporters` (`Read (source)`).

The log grows by some thousands of lines at each pause. A headless game has no picture, and the
enemy AI's lines are a way to follow an army in one: they say how much of it that AI knows of, and
on which planet.

Error strings worth grepping a server log for (the second and third columns are
`Read (source)`):

| String                                                         | Means                                                                                                                          | Without `--ai-log` |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------ |
| `Failed to load AI Config file!`                               | no `ai_config.json` at this `ai_path`                                                                                          | nothing            |
| `AIBuildSpecList: Invalid format in `                          | the file is not a JSON object; a `build_list` that is not a list gives no line                                                 | written            |
| `AIBuildSpec ...: unknown target layer`                        | a bad name in `target_layers`                                                                                                  | written            |
| `AIPlacementSpec: Unit count rule range above max of: 200`     | a placement rule's `range` is above 200 and is lowered to that                                                                 | written            |
| `BuildCondition: Unknown condition type: %s`                   | a `test_type` typo                                                                                                             | the general line   |
| `BuildCondition: Unknown comparison type: %s`                  | a bad `compare0`/`compare1`                                                                                                    | the general line   |
| `BuildCondition: Unknown influence type %s`                    | a bad threat layer name                                                                                                        | nothing            |
| `BuildCondition: Unknown alliance type %s`                     | a bad `string0` on `UnitCountAroundBase`; a placement rule logs nothing                                                        | nothing            |
| `Control module name did not resolved to a spec. This is bad!` | the unit map has no `ControlModule`, or that key leads to no unit                                                              | the general line   |
| `Friendly name %s did not resolve to a singlular spec.`        | a unit-map key that leads to no unit, or to more than one, where one is needed                                                 | nothing            |
| `PlatoonManager: Unknown task type %s.`                        | a bad `task_type` in a platoon item, or a bad `string0` on `OnTaskType`; a fabber item logs nothing and runs as a normal build | nothing            |
| `UnitMapSpec: invalid item found for`                          | a unit-map entry that is not an object                                                                                         | written            |
| `PlatoonTemplateSpecList: invalid format!`                     | a malformed `platoon_templates` file                                                                                           | written            |
| `PlatoonTemplateSpecList: invalid item found for `             | a template that is not an object; slots inside a template are not checked                                                      | written            |
| `PlatoonTemplateSpecList: No units specified for `             | a template whose `units` is missing or is not a list; an empty list gives no line                                              | written            |
| `file is not valid JSON`                                       | a build list, a template file, or a unit map that is not JSON: all of the file is skipped                                      | written            |
| `active count higher than instance count`                      | no error: an item with `debug` true has reached its `instance_count`                                                           | nothing            |

"The general line" is one line for each AI, once, whatever goes wrong first:
`The AI has ancountered an error. Please enable AI logging to see more information.` A
[factory order that the factory can't carry out](#which-item-a-factory-builds) gives it
too.

Note the engine's own typos - `singlular`, `ancountered`, and `did not resolved`. Grep for
them as spelled. The builds before 124761 have one more message with the last one:
`One or both metal extractor names did not resolved to a spec. This is bad!` (see [a
base's metal and energy spots](#a-bases-metal-and-energy-spots)).

### Defects the dev team has reported

**Reported (dev team).** Unless this paragraph says otherwise, found by the PA dev team
while reading the engine source on 2026-12-01, and present in 124731, then the release on
Steam's Default Public Branch. "Said logged" means the dev team said in chat that it had
recorded the defect; its written reference describes the defects of 2026-12-01 as possible
bugs, not yet checked or filed. All of them have been filed since: their rows name the PA
bugs, as of 2026-12-31. The rows with PA bugs 1741 and 1840 are from the dev team's answers
of 2026-12-16, read from the labs build 124754 and `main`. Those answers do not say whether
the release has these defects. The row on the opening is from its answers of 2026-12-22 and
2026-12-23, read from `main` and the labs build 124757. The rows on crossing and on naval
attacks are from its answers of 2026-12-24, read from build 124757; it calls all five PA
bugs open, and none was reproduced. The rows on advanced extractors and on nukes are from
its answers of the same day and build. [Tests here](#areabuild-and-the-advanced-extractor)
agree with the first, and [others](#how-a-nuke-picks-its-target) with the row on lone
Commanders. It filed the first as PA bug 2403 and says that the release and `main` have it
too. The rows on orbital attacks are from its answers of 2026-12-25, read from the same
build, and [tests here](#orbital-units-sent-to-another-planet) agree with the first. The bug
number in the row on `micro_type` is from its answer of that day on
[squads](#what-each-squad-does-in-a-land-attack). Data written around one of these needs
revisiting when it is fixed. The rows on transports and on conditions with
`AllMetalSpotsFull` and `AloneOnPlanet` are from its answers of 2026-12-26. All three are in
the release of that day (124755) too. The rows on Commanders are from its answers of
2026-12-27, read from build 124758 and `main`. [Tests
here](#when-a-commander-drops-its-build) show both effects, but not the number 400. The
source of build 124756 has both. The row on the unit cap is from its answer of 2026-12-28,
which does not name a build or say whether the release has it. The row on the Advanced
metal-spot tests, and what the row above it says of build 124761, are from [tests
here](#a-bases-metal-and-energy-spots). The bug number in the former is from the dev team's
answer of the same day, and so are the three rows after it, on spots under water and on
naval fabbers. A row with "read here" in the last column is `Read (source)`, from builds
124756 and 124762, and the dev team has not said whether it is logged, unless the row names
a PA bug. The rows with PA bugs 2654 to 2658, and the row on a nuke that is shot down over
another planet, were found here in the same way, and tests on build 124762 showed all six on
2026-12-31. The dev team confirmed the first five the same day, and had logged the sixth
before. The rows with PA bugs 2703 and 2704, on the focus, were found here too. Tests on
build 124763 showed both on 2026-12-31, and both were reported the same day. The dev team
then found the cause of both on `main` too. The rows after them, and those with PA bugs 2686
and 2711, were found here too, on 2026-12-31 and 2027-01-01, except for PA bugs 2618 and
2707, which the dev team found.

| Area           | Defect                                                                                                                                                                                                                                   | Said logged |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `base_sort`    | `FromPerimeter` inherits the previous item's order unless it is the first sort for that fabber (PA bug 1744).                                                                                                                            | yes         |
| Base status    | A base in the Threatened band alternates between Threatened and Alerted on each check (PA bug 1745).                                                                                                                                     | yes         |
| Unit pool      | A teleport-to-planet platoon drops units that cannot teleport, and they never return to the pool (PA bug 1746).                                                                                                                          | yes         |
| Conditions     | `GravWellThreat` adds this planet's threat once per planet in the well, not each planet's own. On a planet that orbits the sun, only its moons count, so without a moon it is always 0 (PA bug 1747).                                    | yes         |
| `micro_type`   | For every target class but `Weakest`, the plain and `Range` outputs run the `Micro` behaviour (PA bug 1748).                                                                                                                             | yes         |
| Expansion      | The failed-seconds counter behind `UnableToExpand` never resets, so its delay applies once per planet (PA bug 2613).                                                                                                                     | yes         |
| Crossing       | The rule that a planet is probably overrun counts from the last check for full intel, not from the last time the AI had it. So it [never applies](engine-vocabulary.md#build-condition-types) above a radius of about 110 (PA bug 2656). | yes         |
| Economy        | The desire flags never time out, and any economy build clears both resources (PA bug 2614).                                                                                                                                              | yes         |
| Assisting      | A Commander's assist is dropped as soon as it is recorded, so `max_num_assisters` undercounts (PA bug 2615).                                                                                                                             | yes         |
| Neural network | A file with mismatched weight counts loads as a random network that counts as trained, so [nothing replaces it](#where-the-networks-load-from) (PA bug 2610).                                                                            | yes         |
| Neural network | Rebuilding a network of the wrong size stacks new layers on the old ones (PA bug 2611).                                                                                                                                                  | yes         |
| Neural network | A platoon's target pick mixes the rankings its outputs name, such as weakest or closest (PA bugs 1741 and 1840).                                                                                                                         | yes         |
| Opening        | `percent_open_air` is compared with itself, so air is never the preferred first factory, and the bot check reads `percent_bot` instead of `percent_open_bot` (PA bug 389).                                                               | yes         |
| Crossing       | A finished teleporter counts as `Land` strength, so a planet that has one asks for land units late (PA bug 1492).                                                                                                                        | yes         |
| Crossing       | A platoon at a teleporter waits for the link and the power with no time limit (PA bug 1503).                                                                                                                                             | yes         |
| Naval attack   | Ships stop at the water nearest the target and never attack, because the distance to it is not compared with their weapon range (PA bugs 1495 and 1769).                                                                                 | yes         |
| Naval attack   | The search for other water within weapon range can miss water that would do, for example when that range is shorter than the distance between spots (PA bug 1768).                                                                       | yes         |
| Fabber builds  | An advanced extractor item with no `task_type` gives up silently, again and again, when its ground fabber is over 1.5 base radii from a spot with the AI's own basic one (PA bug 2403).                                                  | yes         |
| Fabber builds  | The same happens at any site that far away whose exact middle the fabber can't stand on, such as metal in water close to the shore.                                                                                                      | read here   |
| Crossing       | A fabber whose move to another planet finds no planet or no landing place as it starts gets no further work (PA bug 2654).                                                                                                               | yes         |
| Nukes          | A Commander with no enemy economy unit near it is never a target (PA bug 1752).                                                                                                                                                          | yes         |
| Nukes          | On each planet only one place is judged, so if it is not worth a missile, none goes (PA bug 1753).                                                                                                                                       | yes         |
| Nukes          | The count of anti-nukes at a target is nearly always 0 (PA bugs 1754 and 1780).                                                                                                                                                          | yes         |
| Orbital attack | Orbital units find no target on a planet with ground where the AI has no land rally point, so they stay where they are (PA bug 1623).                                                                                                    | yes         |
| Transports     | A transport's landing place is picked without a check that its fabber can stand there, and a transport that can't unload waits forever (PA bugs 1493 and 1775).                                                                          | yes         |
| Conditions     | `AllMetalSpotsFull` stays false when every spot has the AI's own advanced extractor (PA bug 2459). From build 124761, only on an entry for a building that needs no metal spot.                                                          | yes         |
| Conditions     | From build 124761, the two Advanced metal-spot tests stay true in the same case, on an entry whose building needs no metal spot (PA bug 2459).                                                                                           | yes         |
| Expansion      | The place for a base is picked by its spots, water ones too. With only land fabbers such a base is full at once, so the AI founds one base after the other (PA bug 2711).                                                                | yes         |
| Expansion      | An empty energy spot [holds back new bases](#a-bases-metal-and-energy-spots) as an empty metal spot does, also when the AI does not want the energy (PA bug 2730).                                                                       | yes         |
| Conditions     | Amphibious and hover fabbers don't count as able to reach a spot under water (PA bug 2138).                                                                                                                                              | yes         |
| Conditions     | Spots on land count as free when the army has only naval fabbers (PA bug 2137).                                                                                                                                                          | yes         |
| Commanders     | A Commander drops its build once the threat around its base reaches 400, even with nothing there that it can attack (PA bug 1782).                                                                                                       | yes         |
| Commanders     | No unit goes back to a part-built structure that its builder dropped (PA bug 1500).                                                                                                                                                      | yes         |
| Unit cap       | At the cap the AI stops building scouts and orbital fabbers, so AIs on separate planets may never find each other (PA bug 1499).                                                                                                         | yes         |
| Conditions     | The AI asks once whether it has seen a planet with metal, before it has counted any spot. So `AloneOnPlanet` can pass there without scouting.                                                                                            | no          |
| Orbital attack | Avengers that find no target in orbit mark the place as free of ground enemies, and lasers pass over it for up to about 20 seconds (PA bug 1772).                                                                                        | yes         |
| Conditions     | `NeedAdvancedBotFactory` compares with `min_basic_fabbers`, where the other advanced tests use `min_advanced_fabbers` (PA bug 1784).                                                                                                     | read here   |
| Conditions     | An AI that can build vehicles or bots but not both adds the missing one's share to every kind of factory, [not only to the land one](#the-percent_-fields) (PA bug 2658).                                                                | yes         |
| Platoons       | The engine means to send at most 5 platoons of one kind to the place of an enemy Commander, but the limit never applies. The dev team plans to remove it, not to repair it (PA bug 2655).                                                | yes         |
| Platoons       | Bomber platoons [don't mark the place](#what-a-bomber-or-fighter-platoon-does) that they are heading for, as land and fighter platoons do (PA bug 1973).                                                                                 | read here   |
| Neural network | In the pick of a place, the lowest enemy speed becomes 0 as soon as one neighbouring place [has no known units](#what-the-networks-see), and the averages of its mobile units come out too low (PA bug 2686).                            | yes         |
| Nukes          | A nuke that is shot down over another planet teaches the AI nothing: the next one goes the same way (PA bug 1780).                                                                                                                       | yes         |
| Platoons       | Platoons with the same task merge without a check that their units can travel together. If they can't, the joined platoon goes back to the pool (PA bug 2657).                                                                           | yes         |
| Base threat    | A response platoon whose units can't travel together stands at the rally point, out of the pool, until the threat is gone.                                                                                                               | read here   |
| Focus          | With `go_for_the_kill`, the focus goes back to a stronger army at the next pick, and an army with nothing on the planet counts as weak. So the focus [changes about every 5 minutes](#go_for_the_kill) (PA bug 2703).                    | yes         |
| Focus          | Nukes do not use the focus. [Their order of places](#how-a-nuke-picks-its-target) gives that army no extra value, so nukes and attacks can go to different enemies (PA bug 2704).                                                        | yes         |
| Crossing       | Land units all go to the planet with the highest focus priority, which can be one where the AI is ahead, while a planet that it is losing gets none (PA bug 2700).                                                                       | yes         |
| Orbital attack | The AI asks for no orbital units on a gas giant where it has no base (PA bug 2702).                                                                                                                                                      | yes         |
| Orbital attack | An Artemis, and sometimes an Omega, [stops just out of range](#orbital-units-sent-to-another-planet) of an orbital unit that stands still, and never fires (PA bug 2729).                                                                | yes         |
| Base threat    | One enemy unit at a main base calls every land unit in the pool (PA bug 2709).                                                                                                                                                           | yes         |
| Base threat    | An attack platoon with one anti-air unit is not called back against a ground attack (PA bug 2663), and one near an outer base is called only against a very weak one (PA bug 2664).                                                      | yes         |
| Base threat    | The response waits for a structure that was destroyed out of the AI's sight (PA bug 2665).                                                                                                                                               | yes         |
| Fabber builds  | A fabber [does not turn back](#what-a-builder-can-carry-out) when enemies appear on its way (PA bug 2708).                                                                                                                               | yes         |
| Assisting      | A build that lacks its minimum of helpers holds back fabbers that can't reach it (PA bug 2693), and a fabber whose item fails at once tries the same one again (PA bug 2692).                                                            | yes         |
| Assisting      | A ground fabber that helps an aircraft without work stands still (PA bug 2707).                                                                                                                                                          | yes         |
| Planet engines | The AI checks neither [the course](#planet-engines-and-the-planet-weapon) of a planet that it launches (PA bug 2701) nor for an ally's Commander on it (PA bug 2618).                                                                    | yes         |
| Planet engines | The AI does not react to an enemy's engines before the planet flies (PA bug 2710).                                                                                                                                                       | yes         |

#### Missiles with 0 direct damage

**Reported (dev team), 2026-12-04**, from a server dump of a frozen game: the AI works out
how many nuke missiles it needs to kill a Commander as the Commander's health divided by
the missile's direct `damage`, and with `damage` 0 the result is 0. The dev team did not
say how a division by 0 comes out as 0. The nuke task then waits for ever with a loaded
launcher and a target, and the sim waits on the AI. The sim stops, `server.exe` keeps about
one core busy, and the server log goes silent. This is PA bug 1854. Its answer of
2026-12-24, read from build 124757, adds that the damage in this sum is the direct `damage`
scaled by the ammo's `armor_damage_map`.

`damage` 1 is enough to avoid it: in a game on 2026-12-04, two stock Absurd AIs loaded
and fired faction missiles changed to `damage` 1, and the sim ran on. Health divided by 1
asks for thousands of missiles, so there are never enough ready.
**`Inferred (behaviour).`** The AI then leaves the Commander out of the sum and fires one
missile at a base that is worth it
([how a nuke picks its target](#how-a-nuke-picks-its-target)). A game with several loaded
launchers, a missile with `damage` 1, and a Commander in a base worth less than a quarter
of a missile would settle it: no missile should go.

In the same 2026-12-04 game, Bug Faction's launcher loaded itself with its missile entry
at priority 0. Its spec (`bug_nuke.json`) sets `initial_build_spec` to the missile and
`default_build_stance` to `Continuous`, so it needs no AI order, and a priority-0 entry
does not stop it. [Faction mods](factions.md) says how Queller avoids the hang with
these missiles.

**From build 124753** (tested on 124753, labs, 2026-12-15): the hang no longer occurs. Still
give each missile a direct `damage` of at least 1. In four games on Duelist, with two Absurd
AIs at economy 10, the Bug Faction AI fired the Scourge Toxin Impactor of Bug Faction 1.40,
which has `damage` 0, whenever it had launchers.

#### One usable fabber entry

**Give every AI that has a unit map at least one fabber entry whose `to_build` resolves to a
unit.** One is enough, even if its conditions never pass or its `builders` key does not exist
(tested on Steam's `labs` build 124757, on 2026-12-23). An entry with no `to_build`, or whose
key is not in the unit map, or whose key names or matches no unit, does not count.

The log has no line for a key that is not in the unit map: the AI skips such an entry
without a word (dev team, 2026-12-28, from the code of build 124761; PA bug 2620). A key
whose unit file is missing gives `Error opening struct UnitSpec spec`, and one whose types
match no unit gives `did not resolve to a singlular spec`.

---

## Sources

In decreasing order of currency. Where they disagree, the game files win.

1. `bin_x64/server.exe` string tables - the enum vocabularies, the load order, the
   personality field list, and every error message above. Extracted and re-asserted by
   `npm run refresh:vocabulary`.
2. `media/server-script/**` and `media/ui/main/game/new_game/js/ai.js` - the personality
   schema and the whole UI-to-sim path, readable as source.
3. <https://planetaryannihilation.com/ai/> - the current official page.
4. The palobby wiki (`wiki.palobby.com/wiki/Planetary_Annihilation_AI_*`; the
   `_Implementation` page is the component hierarchy in section 1), archived
   2021-09-05 - still the only published source for some full enumerations. Fetch with
   `curl` and strip the HTML; `action=raw` 404s there.

Outside that ranking, two sources that nobody can re-check from here, because the engine
is closed:

- The PA dev team, answering questions from the engine source. They read `main`, the
  current development branch - see [which build a claim
  describes](#which-build-a-claim-describes). Such claims are marked `Reported (dev team)`
  and dated.
- The AI's source code itself, read by this mod's maintainers with the dev team's
  permission, at builds 124756 and 124762. Such claims are marked `Read (source)`.

See [how to read these documents](README.md#confidence-markers).
