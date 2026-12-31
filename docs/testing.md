# Testing in game

`npm run verify` checks the data. Only a running game shows what the engine does with
it. This document has two recipes: watching one build condition's result, check by
check, in the server log, and playing [matches between two
AIs](#matches-between-two-ais) without the client. [The AI engine](ai-engine.md#12-diagnostics) covers the launch
options, and [defaults and switched-off conditions](ai-engine.md#defaults-and-switched-off-conditions)
covers the `debug` key.

Every observation about probes was made with `--ai-log` and `--ai-debug` between
2026-12-01 and 2026-12-09, on the public release (124731) or a labs build (124743 or later). None of
it is known to differ between those builds.

## Before the game

These steps are for a game in the client. A probe also works in a [match between two
AIs](#matches-between-two-ais) with `--debug`, which needs none of them.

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

## Spot conditions

Traps met while testing [a base's metal and energy
spots](ai-engine.md#a-bases-metal-and-energy-spots) on a headless server with its own state
script, on builds 124758 and 124761 (2026-12-28). A system with few spots, set in the lobby
data, and structures made at set times gave one known base and a known answer.

- **The probe's `to_build` matters** from build 124761, because it decides which spots are
  open. The entry's `builders` must be able to build it, or the entry is never checked.
  With `--ai-log` the log then says `Attempted to order a fabber`.
- **An empty `metal_spots` list does not mean no metal.** The server then generates metal, and
  still puts some at the landing zones with `metalDensity` and `metalClusters` at 0. It did
  not when `energy_spots` had an entry. To test a planet with no metal in reach, give it one
  spot at the enemy's start. The log line `distribute...SpotsOnPlanet` shows a generated planet.
- **A new base is not always centred on the structure that caused it.** One spot 20 to 35 from
  that structure was often not on the new base's list. Nine spots around it, 50 apart, were.
- **A unit made in the first seconds can die in the landing.** From about 8 seconds on, none did.

## Which resource holds an AI back

Unit counts do not show whether an AI is short of metal or of energy. Two probes do: one on
`MetalStorageFrac` and one on `EnergyStorageFrac`. The one that is nearly empty while the
other fills up is the one that is short.

- **Tested (build 124757, 2026-12-23):** Harrow, an AI under development, against the stock
  Absurd AI on six maps. By its unit counts it was short of metal. Between 3:00 and 5:00 its
  metal storage was above 25% in 58% to 76% of the checks, and its energy storage was above
  10% in only 11% to 21%. It was short of power.
- **Fabbers need more power for each metal than factories do.** From the build arms in the
  TITANS unit specs, spending 1 metal takes 25 energy in a basic bot or vehicle factory, 40
  in a naval one, and 45 in an air one. With a fabber it takes 64 for a vehicle, 75 for a
  bot, and 89 for an air fabber. An Energy Plant makes 600 energy a second, so it carries 24
  metal a second of bot or vehicle factory work, but only 7 to 9 of fabber work. The base
  game's specs differ.

## Matches between two AIs

`npm run match` plays whole matches between two AIs on the game's own server, with no
client and no window. Use it to see whether a change makes a tier stronger, or to watch a
probe through a whole game. It needs the game install, on Windows, and writes nothing
there. Run it without arguments for its options.

```bash
npm run match -- qUber Absurd --map Alloy --map Berg --games 4 --jobs 2 --mod ../AI-Bugfixes
```

- **The names are the keys in `new_game.js`** (`qUber`) and in the base game's `ai.js`
  (`Absurd`).
- **This checkout's `pa/` is always mounted,** with its uncommitted edits. Queller
  requires AI Bugfixes, so give that mod with `--mod`: its folder, or the zip that
  Community Mods keeps in PA's `download/` folder.
- **The last zip mounted wins a file that two of them ship.** Tested 2026-12-24 on build
  124757: two mods shipped one probe file, and the second one's probe printed in either
  order.
- **The two AIs change seats after each game on a map,** so that a better start position
  helps both. Keep `--games` even.
- The tool refuses a map with units already on it, because those units affect the result.
- Every army is MLA, and only the stock systems can be named.

Each game has a folder with the server's log and `samples.json`, the living units of each
army by spec at every `--sample`. `results.json` has every game's result. With `--debug`
the server runs with `--ai-debug`, so the log has the lines of a probe and those that
`npm run threat-table` reads.

### Comparing two versions of a tier

Two AIs on one `ai_path` read the same files, so the older version needs a path of its
own. Export it to one, and point the personality there:

```bash
before=$(mktemp -d)
mkdir -p "$before/pa/ai_before"
git archive origin/develop pa/ai_queller/q_uber | tar -x -C "$before/pa/ai_before" --strip-components=2
npm run match -- qUber qUber=pa/ai_before/q_uber --map Alloy --mod ../AI-Bugfixes --mod "$before"
```

The log's `Loading unit map` lines name the path each army reads. Both armies take their
personality from this checkout's `new_game.js`, so this compares only the files under
`pa/`. A few games decide nothing between two versions that are close: in 100 games, a
win rate moves by about 10 points either way by chance.

### How far to trust a result

- **A match at `--speed 20` gives the results of a real game, as far as one check
  shows.** Q-Uber beat Absurd in 15 of 17 games, one on each of 17 maps (2026-12-23,
  build 124757). The ratings from an earlier tournament in the client predict 87%, which
  is 15 of 17.
- `--speed` is a limit, not a promise: a busy PC runs the game slower. **`Open question.`**
  Nobody has checked whether that changes a result, so do not run more games at once than
  the PC can keep up with.
- **Do not add the server's `--no-waiting`.** Its own description is "Run the server
  without waiting for any players. (AI only.)", but with it the game also ran as fast as
  the PC could, and the AIs fell behind. **`Inferred (behaviour).`** Provisional: after a
  minute of an Absurd match against itself on Alloy, the armies had 4 and 5 units and
  buildings with the option, against 8 and 8 without it at speeds 3, 10, and 20
  (2026-12-23, build 124757). That is one game at each setting. Several matches on other
  maps, with and without the option, would settle it.

### How the tool works

`server.exe --headless --state ai_match --scripturl <folder>/` starts the server in the
state `states/ai_match.js` of the scripts in that folder. The tool copies the install's
`server-script/` to a temp folder, adds `scripts/server-script/ai_match.js`, and deletes
the copy at the end. Those scripts are PA Inc's: never commit one.

`ai_match.js` hands the match to the same `landing` state a lobby uses, and [that state
makes each AI](ai-engine.md#1-where-the-ai-lives) from its army's `personality`. Traps for
anyone who extends it:

- `sim.units` holds only the units a script made, which here is the two Commanders. Count
  an army with `army.unitsOfAnyType(["Mobile", "Structure"])`.
- A server script sees a unit's spec and whether it is dead. It cannot see where the unit
  is, or an army's metal and energy.
- Give each unit that a script makes an `orientation` that is upright at its place, not only
  [each structure](ai-engine.md#which-base-an-item-is-measured-against) (build 124761,
  2026-12-30).
- Legion's advanced radar satellite shoots at the ground, so don't use it just to give an army
  sight of a place.
