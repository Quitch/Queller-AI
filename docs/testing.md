# Testing in game

`npm run verify` checks the data. Only a running game shows what the engine does with
it. This document is the recipe for watching one build condition's result, check by
check, in the server log. [The AI engine](ai-engine.md#12-diagnostics) covers the launch
options, and [defaults and switched-off conditions](ai-engine.md#defaults-and-switched-off-conditions)
covers the `debug` key.

Every observation here was made with `--ai-log` and `--ai-debug` between 2026-12-01 and
2026-12-09, on the public release (124731) or a labs build (124743 or later). None of
it is known to differ between those builds.

## Before the game

- Launch `PA.exe` with both `--ai-log` and `--ai-debug`. The local server gets the
  options too. With `--ai-log` alone the log has the `BuildItem ... returned false`
  lines and no condition lines, so a log like that points to the launch options, not to
  the data.
- The probe goes in the mod folder PA loads, not in a separate worktree. After you
  enable the folder mod, restart the client, and check that each game's server log has
  `Loaded remote mod : com.pa.quitch.qQuellerAI-dev`. Without the restart the server
  ran the base install's Queller copy: the Queller armies played normally, and no probe
  printed.
- `modinfo.json` needs an `author` that is not empty. With `"author": ""` Community Mods
  listed the mod and let it be enabled, but the engine never mounted it, and nothing in
  the lobby said so. The client log had `error parsing mod config` and `missing 'author'`
  (build 124757, 2026-12-23).
- A new file needs a client restart. An edit to a file the game has already loaded
  needs only a new lobby.
- Never commit a probe. `npm run validate` rejects a `debug` that is left `true`.

## The probe entry

Put a new file, such as `zz_probe.json`, in the tier's `platoon_builds/`, with one entry
for each value you want to watch:

```json
{
  "build_list": [
    {
      "name": "Probe - enemy surface presence",
      "to_build": "Land_Attack_Max_Queller",
      "instance_count": -1,
      "priority": 10000,
      "debug": true,
      "build_conditions": [
        [
          {
            "test_type": "EnemySurfacePresenceOnPlanet",
            "boolean": true,
            "value0": 9001,
            "debug": true
          },
          {
            "test_type": "UnitCountOnPlanet",
            "unit_type_string0": "Commander",
            "compare0": ">=",
            "value0": 50
          }
        ]
      ],
      "task_type": "LandAttack"
    }
  ]
}
```

- **`debug` on the entry and on the condition.** A platoon build with `debug` on its
  conditions only printed nothing for a whole game.
- **A second condition that never passes**, so the entry never forms a platoon and the
  game plays as it would without the probe.
- **The probed condition first in its group.** A `debug` condition prints only when
  every condition before it in the group passed, so a missing line can mean that an
  earlier condition failed.
- **A field the test does not use, with a value no other condition has** (`value0` 9001
  on a boolean test). Identical conditions are shared
  ([how conditions are evaluated](ai-engine.md#how-conditions-are-evaluated)). A probe
  identical to a condition that loaded first without `debug` printed only its
  `BuildItem` lines, never its condition line. The unique value also stops the probe
  sharing its result with the real entries, so counts of passes in a probed game are not
  what a normal game does.
- **A `to_build` template the pool can fill**, from the tier you probe.
  `Land_Attack_Max_Queller` is in every tier. If the pool cannot fill the template, the
  attack tests such as `CanAttackWithPoolUnitsLand` fail for that reason.
- **What you probe in the entry's `name`.** The log prints the name, not the strings, so
  name the layer, unit type, or threshold there.
- A new probe file in `pa/ai_queller/<tier>/platoon_builds/` makes the server log one
  `Error reading` line for `media\pa\ai_queller\<tier>\platoon_builds\`, a path that
  does not exist: the install keeps that folder under `pa_ex1/`. It is noise. The probes
  still load and print.

Platoon probes start late. On Duelist at 5x the first lines came at sim 1:00 for Q-Gold
and 2:00 for Q-Bronze, when both already had land combat units. A probe cannot see a
state that ends before then.

## Reading the log

- Each check prints `Army: <ai> - <ai> <planet> <entry name> <test_type> true` or
  `false`, about 10 times a sim second for each entry. A `false` also prints
  `BuildItem [<entry name>] condition [<test_type>] returned false`. A `true` prints no
  `BuildItem` line, so count the condition lines. A parser keyed on the `BuildItem`
  lines loses every `true`.
- The printed result is the condition's result, after `boolean`. `AloneOnPlanet` with
  `boolean: false` prints `true` when the AI is not alone.
- `<ai>` is the army's name. `create_unit` and the diplomacy messages use numeric ids.
  The server log's landing response (`Responding to client ...` with
  `"state":"landing"`) has `data.armies[]`, and each entry holds `name`, `id`, and
  `personality`: parse it as JSON to map one to the other.
- Count lines per planet before you count anything else. A probe prints for every planet
  the AI holds, and a tally that matched the entry name alone once mixed in a second
  planet's lines.
- Within one pass, probes at the same priority do not print in file order, and the order
  changed between games. Pair runs by the set of probes in a pass, not by their sequence.
- The server prints `Sim time: h:mm:ss` every sim minute. Use those lines to map the
  log's wall time to sim time.

## Fabber and factory entries

- **A fabber entry is checked only when a fabber's search gets down to its priority.**
  It also prints nothing while no idle fabber fits its `builders`, or while no base has
  room for the unit ([which base an item is measured
  against](ai-engine.md#which-base-an-item-is-measured-against)).
  No lines in one game is not evidence that an entry is dead. To find where searches
  stop, add a ladder: never-passing entries (`PlanetCount >= 50000`, a different value
  on each) with the same `builders`, `to_build`, and `placement_rules` as the real
  entry, one just below each priority level of the real entries, with `debug` on each
  rung and on its condition as in the probe entry above. The line count for each
  rung shows where the searches stop.
- **A `factory_builds` probe prints only when that factory is idle and its search reaches
  the probe's priority.** A busy factory printed two lines or fewer in minutes. For a
  unit count, use a platoon probe.
- **To find which platoon holds a unit,** set `instance_count` 1 on the candidate build
  in the test copy, with `debug` on. While its platoon is active, every pass prints
  `BuildItem [<name>] failed: active count higher than instance count`. A build held
  back by another build's `shared_instance_count` prints `... than shared instance count`
  instead. A pool probe (`UnitPoolCount`) shows only that a unit left the pool, not where
  it went.
