# Queller AI architecture

How this mod is built, for someone about to change it.

This document assumes you know how the engine consumes AI data. If you do not, read
[the AI engine](ai-engine.md) first - it explains the load pipeline, the build-list
format and the personality schema that everything below takes for granted.

Counts live in [the tier inventory](tier-inventory.md), which is generated. Nothing
here states a number.

---

## 1. What the mod ships

```text
modinfo.json                                    entry point
ui/mods/com.pa.quitch.qquellerai/new_game.js    registers the personalities in the lobby
ui/main/_i18n/locales/<lang>/                   lobby names that the game does not translate
pa/ai_queller/q_casual/                         one complete AI tree per difficulty
pa/ai_queller/q_bronze/
pa/ai_queller/q_silver/
pa/ai_queller/q_gold/
pa/ai_queller/q_platinum/
pa/ai_queller/q_uber/
images/                                         difficulty badges, used by README.md
```

That is the whole runtime payload. Everything else in the repo - `scripts/`, `test/`,
`docs/`, the tooling dotfiles - is `export-ignore`d in `.gitattributes` and never reaches
a player.

Two properties of that list are load-bearing:

**The mod does not touch the stock AI.** There is no `pa/ai/` here. The vanilla
difficulties run the base game's tree, unmodified, exactly as they would without this
mod installed.

**The locale files only add names.** Each is called `com.pa.quitch.qquellerai.json`. A file
with the name of one of the game's would replace that whole file, and the game would show
every text in it in English. See the Localisation section of `CLAUDE.md`.

## 2. The relationship with the base install

Queller has been **upstreamed into PA: TITANS**. A snapshot of this tree ships in the
game at `media/pa_ex1/ai_queller/`, and the personalities are hard-coded in
`media/ui/main/game/new_game/js/ai.js`.

The TITANS overlay is addressed as `/pa/...` at runtime even though it is stored under
`pa_ex1/` on disk, so `pa/ai_queller/q_uber/...` here and
`media/pa_ex1/ai_queller/q_uber/...` there are **the same runtime path**. Shipping a file
at that path shadows the game's copy.

This repo is the live upstream and ships ahead of the game. The snapshot in the install
is frozen, so a player without the mod is running older data - including bugs fixed here.

**PA's VFS unions directory listings across mounts.** A file the mod ships wins over the
base copy of the same name; a file the mod _deletes_ does not disappear, because the base
install's copy is still listed and still loaded. Therefore:

- To remove a build entry, **edit the file**. Do not delete it.
- Deleting a whole file reverts that path to whatever the base game shipped.
- Adding a new file is safe and behaves as expected.

`npm run validate:base-install` reports the consequence: it warns about every path in the
install's snapshot that is not shipped here, because that path runs the base copy. A
warning rather than an error, because a file removed here stays in the snapshot until the
base game takes the next copy of this repo, and the base copy is often harmless.

The personalities are in the same position. `new_game.js` re-registers all of them with
`_.assign(model.aiPersonalities(), ...)`, wholesale replacing the base game's version of
each key. So the mod's job for personalities is to _supersede_ the upstreamed copy - and
any field dropped from a personality here falls back to the `Absurd` clone the mod builds
from, not to the base game's Queller definition.

## 3. Anatomy of a tier

An `ai_path` points at a tier directory. The engine reads it recursively and flattens
subdirectories away, so the layout below is organisation for humans, not structure the
engine sees.

| Path                            | Contents                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------- |
| `ai_config.json`                | the unit cap; read per `ai_path` with no fallback                                           |
| `unit_maps/ai_unit_map.json`    | base-game units, friendly name to spec, then the MLA faction aggregates, gated `& Custom58` |
| `unit_maps/ai_unit_map_x1.json` | TITANS units, following the base game's additive convention                                 |
| `unit_maps/legion.json`         | Legion faction aggregates, gated `& Custom1`                                                |
| `fabber_builds/mla/`            | what fabbers and the Commander construct, MLA                                               |
| `fabber_builds/legion/`         | the same for Legion                                                                         |
| `factory_builds/mla/`           | what factories produce, MLA                                                                 |
| `factory_builds/legion/`        | the same for Legion                                                                         |
| `platoon_builds/`               | which platoons form and what task each takes                                                |
| `platoon_templates/`            | what those platoons are made of                                                             |
| `*/subpersonalities/`           | `q_uber` only - builds gated on a subpersonality tag                                        |

Within `fabber_builds/` and `factory_builds/` the filenames are by subject - `economy`,
`intel`, `offense`, `orbital`, `titans`, and so on. `platoon_builds/` and
`platoon_templates/` share a filename set by domain: `air`, `hover`, `land`, `naval`,
`orbital`, `scout`, `structure`, `titans`, `transfer`.

The `_commander` suffix (`economy_commander`, `misc_commander`) separates builds whose
`builders` list is the Commander from the general case. That split is convention; the
engine only cares about the `builders` field.

## 4. Tiers are independent copies

**There is no inheritance between tiers.** Each is a complete tree. A fix that applies to
more than one has to be applied to each of them separately, and a change should say
explicitly which tiers it covers.

They have genuinely diverged rather than being copies of one another - the lower tiers
keep a single `defense.json` and `land.json` where the upper tiers split defence five
ways and separate `bot.json` from `vehicle.json`, and only `q_uber` has
`subpersonalities/`. The full presence matrix is in
[the tier inventory](tier-inventory.md#where-the-tiers-diverge); check it before
assuming the file you are editing exists elsewhere.

Some files _are_ identical across every tier, notably the `unit_maps/` files.
`validate:refs` asserts that for the unit maps specifically; for the rest it is only
convention, and [the inventory](tier-inventory.md#files-identical-across-every-tier)
lists what currently holds.

### The Unit Cannon's fallback entries

In Silver, Gold, Platinum and Uber, `factory_builds/mla/unitcannon.json` has
`Slammer - Unit Cannon` at priority 100, and the Ant, Dox and Spark entries at 50. Their
conditions pass at all times. The Unit Cannon builds from its highest passing entry, and
goes down to a lower one when it cannot build that entry's unit
([which item a factory builds](ai-engine.md#which-item-a-factory-builds)). So while the
Unit Cannon can build the Slammer it builds Slammers, and Silver's and Gold's Stitch when
its ratio test passes. The entries at 50 are a fallback for an army whose Unit Cannon
cannot build the Slammer. They were added in `df69c1c4` (2022) for GW-AI-Overhaul,
except Uber's Spark entry, which was added for #362. Casual and Bronze have every entry
at 100, so they build a mix.

Two things take the Slammer away from an army:

- **Community Mods unit restrictions.** A player can disable units for a game. The
  disabled units are not in the `unit_list.json` that the server gets, so a disabled
  Slammer sends every tier that has the entries at 50 to them. The tests behind the
  link above include this case.
- **Galactic War.** GW-AI-Overhaul makes the specs of the player's side from the units
  that the side holds, and appends the army's tag to every `spec_id` in its unit map.
  So a unit that the side does not hold has a `spec_id` that does not load. The player's
  Sub Commanders and the star's ally use `q_silver` with Sub Commander Tactics Tech
  (`q_bronze` without it), and the co-op AI players use `q_uber`. For example, the
  Paratrooper Commander loadout gives the Unit Cannon and a set of basic land units, the
  Ant, Dox and Spark among them, but not the Slammer. That loadout also makes the Unit
  Cannon a builder of some of the vehicle and bot entries, among them Silver's Inferno
  and Drifter at 97 and 96, which are above the entries at 50. So Silver's Unit Cannon
  builds the Stitch while its ratio test passes, then the Inferno or Drifter while one
  of them passes, and from the entries at 50 when none does. The Drifter needs only
  `AloneOnPlanet` false, so the entries at 50 are reached only on a planet that the
  army has to itself. **`Inferred (behaviour).`** The test with a `spec_id` that does
  not load reproduced this state in a skirmish, not in a Galactic War battle. A battle
  in a system of more than one planet, with Paratrooper Commander and Sub Commander
  Tactics Tech, before a card unlocks the Slammer, would settle it: the server log has
  the failed-to-load line for `assault_bot_adv.json.player`, the Sub Commanders' Unit
  Cannons build no Slammer, and a Unit Cannon on a planet with no enemy builds Ants, Dox
  or Sparks while none of the entries above 50 passes.

Gold and Platinum are not used by Galactic War, so only a unit restriction reaches their
fallback entries.

### The advanced factories' fallback entries

The entries in the table below are factory entries for basic units at priority 97 that
name both the basic and the advanced factory in `builders`, and that have a higher entry
for the advanced factory which passes whenever they do. The higher entry is in the same
file, at 198 or 199, with `instance_count` -1 and no shared count, and each condition
group of the entry at 97 holds every test of one of its groups. So the advanced factory
builds the higher unit, and goes down to the entry at 97 only when it cannot build any
passing entry above it
([which item a factory builds](ai-engine.md#which-item-a-factory-builds)). The basic
factory builds these units as usual. Other entries at 97 name both factories and have no
such higher entry, such as the Dauntless in Silver and Gold. An advanced factory builds
those whenever no entry above them passes, and this section does not cover them.

| Tier           | File (`factory_builds/`) | Entries at 97                                         | Advanced builder               | Higher entries that pass whenever they do |
| -------------- | ------------------------ | ----------------------------------------------------- | ------------------------------ | ----------------------------------------- |
| Casual, Bronze | `legion/air.json`        | `Dauntless`                                           | `LegionFactoryAdvancedAir`     | `Firebird`, `Salamander` (199)            |
| Platinum       | `legion/air.json`        | `Dauntless`                                           | `LegionFactoryAdvancedAir`     | `Salamander` (198)                        |
| Platinum       | `exiles/bot.json`        | `Exiles - Hyena - Minesweeper`                        | `ExilesAdvancedBotFactory`     | `Exiles - Rhino`, `Exiles - Torch` (199)  |
| Uber           | `legion/air.json`        | `Scythe`                                              | `LegionFactoryAdvancedAir`     | `Firebird` (198)                          |
| Uber           | `legion/naval.json`      | `Catfish - Amphibious Protection`, `Bowhead`, `Akula` | `LegionFactoryAdvancedNaval`   | `Jaeger` (198)                            |
| Uber           | `legion/vehicle.json`    | `Guardian - Minesweeper`, `Guardian - Suspect Mines`  | `LegionFactoryAdvancedVehicle` | `Scorpion`, `Panzer` (199)                |
| Uber           | `legion/vehicle.json`    | `Shank`, `Maul`, `Stoke - Not Hover`                  | `LegionFactoryAdvancedVehicle` | `Scorpion` (199)                          |
| Uber           | `legion/vehicle.json`    | `Stoke - Hover`                                       | `LegionFactoryAdvancedVehicle` | `Panzer` (199)                            |

Each advanced factory can build its basic units: its `buildable_types` takes them in
(Legion Expansion 1.34.4, Exiles `main`). So the entries can be built there. They are a
fallback for an army whose advanced factory cannot build the higher units: a Community
Mods unit restriction that disables those units sends the advanced factory to the entry at
97 whenever no other entry above it passes. Casual and Platinum are not used by Galactic
War, so only a unit restriction reaches their entries. Bronze and Uber are; whether a
Galactic War army can hold one of these advanced factories without the higher units was
not checked.

**`Read (source).`** An advanced factory goes down to these entries, because that is the
engine's rule for [every factory](ai-engine.md#which-item-a-factory-builds). It was not
played with these entries. A skirmish started with `--ai-log`, with the Scorpion and the
Panzer disabled in the unit restrictions, should show it: a line in the server log for
each time that the advanced vehicle factory passes one of them over, and Guardians,
Shanks, Mauls, Stokes, or a Corsair from that factory whenever none of its other entries
above 97 passes. The Deathmark, Earthshaker, and Havoc entries pass at times.

### The Commander's advanced extractor entries

In every tier, the MLA and Legion entries that let a Commander build an advanced extractor
(`Advanced Metal Extractor - Commander` and `Advanced Mass Extractor - Commander`) begin
each condition group with `BaseThreatened` at `false`. A Commander can drop a part-built
structure when an enemy is near its base, and no unit finishes it
([the engine doc](ai-engine.md#when-a-commander-drops-its-build)). The test prevents a start
while the base is under threat, but not a drop after the start. Until the threat has gone,
that base gets no new advanced extractor: an ordinary fabber build tries Active bases only
([the engine doc](ai-engine.md#which-base-an-item-is-measured-against)).

**Tested:** on build 124758, on 2026-12-28, in four games on Solitude with four Q-Uber MLA
armies each and without the tests. Commanders left 11 of the 12 that they started while the
base was under threat, and 3 of the 6 that they started while it was not.

Remove the tests from both groups when a PA build has the fixes for bugs 1782 and 1500.

## 5. The faction split

Both factions' build data sits side by side under one `ai_path` with **no gating
condition between them**. That works because the gating happens in the unit map instead:

```json
"AnyBasicFabber":       { "unit_types": "(Fabber & (Basic | Debug)) & Custom58 - Orbital" }
"AnyLegionFabberBasic": { "unit_types": "(Fabber & (Basic | Debug) & Custom1) - Orbital" }
```

`Custom58` is the base game's faction marker; `Custom1` is Legion's, supplied by the
Legion Expansion mod. With Legion not installed, its `spec_id`s do not resolve and its
`Custom1` aggregates match nothing, so every `legion/` build is inert. Nothing needs to
detect Legion or switch on it.

Legion's unit-type expressions also reference a `Shield` unit type that only Legion
defines. That is expected, not a typo, and `validate:base-install` whitelists it.

The Exiles folder works the same way with `Custom6`, except that an Exiles army also
builds the MLA orbital units and so runs some `mla/` entries.
[Faction mods](factions.md) explains that, and how a faction's folder is written.

Some units carry types that put them in counts meant for other units. Land mines (the
base game's, the Exiles Hail's and Cape's, and the Bug Faction's eggs), the units that
the Exiles and the Bug Faction use to carry an acid or damage-over-time effect, and the
Bug Faction's Charging Portal are all `Structure`, `Land`, `Naval`, and `Defense`. So the
naval defence counts and spacing rules (`Structure & Naval & Defense`, with `Advanced` or
without) leave out `Land`. No torpedo launcher of the base game, Legion, the Exiles, or
the Bug Faction is `Land`. The sea mines (Jellyfish, Sea Urchin) are not `Land`, so these
counts still take them in. Both kinds of rule count an ally's units too. The Exiles stun
units, which some Exiles shells and missiles leave behind for a few seconds, are
`Naval`, `Sub`, and `Mobile`, and they are the only mobile naval units that are `NoBuild`. So
the naval army in ratio tests (`(Naval & Mobile) - Fabber - Hover`) leaves out `NoBuild`,
as the land army does ([Which squad a land unit joins](#which-squad-a-land-unit-joins)).

Two base tests leave the same units out from the other side. The test that a base holds
no structure typed `Land` before a torpedo launcher is built there (`Structure & Land`
below 1) leaves out `Naval`. Energy plants, metal extractors, and air factories are not
`Land`, so this test looks for land factories, turrets, radars, and the like. Uber's test
that a base holds nothing naval before it builds a Pelter, Theodor, Bug Pelter, or Lilu
Nest there (`Naval` at 0) leaves out `Land` and `NoBuild`. The only other unit these
leave out is the Bug Faction's research structure for its cheap combat fabricator, which
is `Structure`, `Land`, and `Naval`, and which Queller does not build. The first test does
not also leave out `NoBuild`: that would drop structures typed `Land` that a base can
hold, such as Legion's deployed scout radar, the Exiles Ambush Turret, and the Bug
Faction's large turret. The base counts of `Structure` alone and the counts
of enemy structures around a base for artillery still take these units in, by choice: a
base almost always holds other structures, and an enemy's mine near a base is a fair
artillery target (ruled on #357).

## 6. One `ai_path`, many personalities

`new_game.js` registers eighteen personalities. Six are the difficulty tiers, one per
`ai_path`. Ten more are Uber subpersonalities that **all share `q_uber`** and differ only
in `personality_tags` and a few economy scalars. Two - `qRandom` and `qUberRandom` - are
sentinels with no `ai_path` at all.

Every personality is built as:

```js
_.assign(_.clone(model.aiPersonalities().Absurd), overrides);
```

so anything not overridden comes from `Absurd`. Three consequences:

**`personality_tags` is an array replacement, not a merge.** Queller personalities
therefore drop `Absurd`'s `Default` and `PreventsWaste` tags. That is deliberate - the
base game's data gates on those, and Queller supplies a complete tree of its own.

**Inherited fields Queller does not use are still inherited.** `percent_vehicle`,
`percent_bot`, `fabber_to_factory_ratio_*` and friends come from `Absurd` and then go
unused, because none of the `Need*Factory` / `Need*Fabber` conditions they drive appear
anywhere in this repo. Queller drives its factory and fabber mix with explicit
`UnitRatioOnPlanet` / `UnitCountOnPlanet` / `UnitCountPerPlanetRadius` conditions
instead. **Changing a `percent_*` on a Queller personality will do almost nothing.** The
one use left is through the `percent_open_*` fields, which copy them and can move an
army's main base: see [the `percent_*` fields](ai-engine.md#the-percent_-fields).
`min_basic_fabbers` and `min_advanced_fabbers` _are_ live, through
`MetMinBasicFabberCount` and `MetMinAdvancedFabberCount`.

**Tag polarity is the mechanism.** Most `HasPersonalityTag` tests in this data are
_negative_ - they exclude a subpersonality from a build rather than enabling one. So a
tag no personality declares does not switch anything off; it makes every negative test
of it unconditionally **true**. Per-tag polarity and declaring personalities are in
[the inventory](tier-inventory.md#personality-tags), and `validate:refs` fails on any tag
the data gates on that nothing declares - a real break it was written to catch.

`qUberTurtle` is the instructive case: it declares no tag beyond `queller`. Its turtling
comes entirely from lowered `metal_demand_check` and `energy_demand_check`. The README's
subpersonality list is written for players and does **not** map one-to-one onto tags.

`qRandom` and `qUberRandom` are resolved by the base game, not by this mod: the stock
`model.startGame` calls `assignRandomAI()` once its start checks pass, and that rewrites
any slot holding one into a concrete personality whose `ai_path` starts with
`/pa/ai_queller/`.
`qUberRandom` samples the `qUber*` variants; `qRandom` samples all non-Uber difficulties
plus _one_ sampled Uber variant, deliberately, so Uber is not oversampled.

---

## 7. Worked example: a metal extractor

This traces one real build entry end to end. Every path, key and name below is live data
you can open.

**1. The player picks Q-Uber.** `ui/mods/com.pa.quitch.qquellerai/new_game.js` has
already registered `qUber` with `ai_path: "/pa/ai_queller/q_uber"`. The whole personality
object travels to the sim unvalidated, in the army descriptor.

**2. The engine loads the tier.** `/pa/ai_queller/q_uber` resolves through the VFS to
this repo's `pa/ai_queller/q_uber/`. Its five data directories are scanned recursively -
so `fabber_builds/mla/economy.json`, `fabber_builds/legion/economy.json` and
`fabber_builds/subpersonalities/1v1.json` all merge into one flat build list.

**3. A fabber goes idle**, and `FabberManager` looks for the highest-priority item it
satisfies. One candidate, from `pa/ai_queller/q_uber/fabber_builds/mla/economy.json`:

```json
{
  "name": "Metal Extractor - Alone",
  "to_build": "BasicMetalExtractor",
  "instance_count": 3,
  "max_num_assisters": 1,
  "shared_instance_count": "BasicMetal",
  "priority": 600,
  "base_sort": "FromBuilder",
  "builders": ["AnyBasicFabber", "AnyAdvancedFabber", "OrbitalFabber"],
  "build_conditions": [
    [
      { "test_type": "PlanetIsGasGiant", "boolean": false },
      { "test_type": "AloneOnPlanet", "boolean": true },
      { "test_type": "CanFindMetalSpotToBuildBasic", "boolean": true }
    ]
  ],
  "placement_rules": {
    "placement_type": "FromBaseCenter",
    "threat": {
      "influence_type": "AntiSurface",
      "compare_type": "<",
      "radius": 10,
      "value": 50
    }
  },
  "task_type": "AreaBuild"
}
```

**4. Is this fabber eligible?** `builders` names three unit-map keys. Two are sets and
one is a single unit - all resolved in `unit_maps/ai_unit_map.json`:

```json
"AnyBasicFabber":    { "unit_types": "(Fabber & (Basic | Debug)) & Custom58 - Orbital" }
"AnyAdvancedFabber": { "unit_types": "(Fabber & (Advanced | Debug)) & Custom58 - Orbital" }
"OrbitalFabber":     { "spec_id": "/pa/units/orbital/orbital_fabrication_bot/orbital_fabrication_bot.json" }
```

The `& Custom58` is why a Legion fabber will not pick up this MLA entry.

**5. Are the conditions met?** One group, so all three must hold: not a gas giant, alone
on this planet, and a basic metal spot is available. `AloneOnPlanet` is the fork that
splits nearly every Queller opening into an uncontested and a contested branch - here it
is the _uncontested_ variant, which is why it can afford `priority: 600`.

**6. What gets built?** `to_build` is `BasicMetalExtractor`. Because the item is in
`fabber_builds`, this name is a **unit-map key**, not a template - the two-namespace rule
from [the engine doc](ai-engine.md#to_build-spans-two-namespaces). It resolves to:

```json
"BasicMetalExtractor": { "spec_id": "/pa/units/land/metal_extractor/metal_extractor.json" }
```

Before build 124761 the engine also looks this key up by name, to judge
[metal spots](ai-engine.md#a-bases-metal-and-energy-spots), so it must exist in every tier.

**7. Where does it go?** `base_sort: "FromBuilder"` takes the bases closest to the
fabber first, rather than starting from the main base. In step 5,
`CanFindMetalSpotToBuildBasic` already asked whether this fabber can get to an open spot
of the base, which is what stops the AI committing a fabber to a build it cannot place.
The `threat` rule in `placement_rules` adds nothing here, because it does not apply to an
extractor, and a `buffer` can hold the fabber up
([the engine doc](ai-engine.md#placement-rules-on-an-extractor)).

**8. How many at once?** `instance_count: 3` allows three of _this entry_ in flight, but
`shared_instance_count: "BasicMetal"` puts it in a budget shared with every other entry
declaring `BasicMetal` across the tier. That shared name, not the per-entry number, is
what actually paces early expansion. One in flight is one fabber, not one extractor: with
`AreaBuild` the fabber queues every open spot of the base that it can reach
([the engine doc](ai-engine.md#areabuild-and-the-advanced-extractor)).

## 8. Worked example: a suicide-bomber platoon

The combat path, from `pa/ai_queller/q_gold/platoon_builds/land.json`:

```json
{
  "name": "Boom Attack Platoon Medium",
  "to_build": "Boom_Attack_Medium_Queller",
  "instance_count": -1,
  "priority": 114,
  "build_conditions": [
    [
      { "test_type": "EnemySurfacePresenceOnPlanet", "boolean": true },
      {
        "test_type": "PlanetHighestEnemyArmyThreat",
        "string0": "AntiSurface",
        "compare0": "<",
        "value0": 2800
      },
      {
        "test_type": "UnitPoolCount",
        "unit_type_string0": "Bot & SelfDestruct & Mobile",
        "compare0": ">=",
        "value0": 4
      },
      {
        "test_type": "CanAttackWithPoolUnitsLand",
        "string0": "WL_AnySurface",
        "string1": "WL_AnySurface"
      }
    ]
  ],
  "task_type": "LandAttack"
}
```

**The size tiers are separate entries.** Gold also has Large, XLarge, Huge and Max Boom
entries, each with a higher `UnitPoolCount` threshold, a higher threat ceiling (Max has
none) and a lower priority. The highest-priority entry whose conditions pass forms its
platoon.

**The fourth condition consults a neural network.** `CanAttackWithPoolUnitsLand` runs the
`land_attack` network for the pool units at each place they could attack on the given
world layers, and passes if the network's best output at some place is at least 0.5. It
is a build condition that runs inference. The engine doc has
[what the network sees](ai-engine.md#what-the-networks-see) and
[what its outputs do](ai-engine.md#how-an-output-picks-its-targets).

`to_build` here _is_ a platoon template, because the item is in `platoon_builds`. From
`platoon_templates/land.json`:

```json
"Boom_Attack_Medium_Queller": {
  "units": [
    {
      "unit_types": "Bot & SelfDestruct & Mobile",
      "min_count": 0,
      "max_count": 10,
      "squad": "Suicide"
    }
  ]
}
```

**The gate and the slot use the same expression.** `UnitPoolCount` counts exactly the
units the template can hold, so a passing gate always has something to fill the platoon
with. When the two drift apart, the gate can pass on units the platoon cannot take. The
slot is optional (`min_count: 0`), so the platoon forms with whatever matches, up to
`max_count`: see [how a platoon template is
filled](ai-engine.md#how-a-platoon-template-is-filled). `Mobile` keeps out units that
cannot move: a platoon moves at the speed of its slowest unit, and the Bug Faction's
Boomer Mine research token and the Exiles' dead Tin are both `Bot & SelfDestruct` without
it. `validate:schema` fails a template squad or a platoon build's pool count that does not
require `Mobile`, unless it selects `Structure` and no platoon build other than an
`Artillery`, `Nuke` or `UnitCannon` one uses it. A template that no platoon build forms
may therefore select `Structure` (issue #268).

`PlatoonManager` pulls matching units from the unassigned pool, assigns each slot's
`squad` role, and hands the platoon its `LandAttack` task. From there the `land_attack`
network chooses targeting policy. The personality's `neural_data_mod` scales how strong
the AI believes its own side is when the network decides - see
[the engine doc](ai-engine.md#neural_data_mod).

### Which squad a land unit joins

A unit's squad sets how it fights: see [what each squad does in a land
attack](ai-engine.md#what-each-squad-does-in-a-land-attack). That is the dev team's
reading of the code, and it agrees with what the maintainer has seen in play: `Fast` units
weave from side to side, `General` units drive straight away from an enemy that comes too
close, and `Close` units stand and fire. Which squad a unit is in cannot be seen from
outside the engine.

Each unit that Queller builds for a land attack goes to the squad these rules give it,
from its spec. The first rule that matches wins:

1. **Artillery:** `Artillery` or `Tactical`.
2. **Suicide:** `SelfDestruct`, or a death explosion that does damage and reaches at
   least as far as the unit fights from: its main weapon's `max_range` times its
   `attack_range_frac`.
3. **Defense:** `AirDefense`, `OrbitalDefense`, `Radar`, `Recon`, `Scout`, or
   `Construction`.
4. **Fast:** not a `Tank`, stops within one sim tick (100 ms: a `brake` of -1, or at
   least ten times its `move_speed`), and turns at 360 degrees a second or more, so
   that it can reverse before a shell fired from full range lands. A unit that cannot
   dodge does not go here.
5. **Close:** `Heavy`. In Uber, also a unit whose main weapon cannot fire for more than
   3 seconds while the unit turns round, because its turret turns more slowly than its
   body or cannot face backwards. The Drifter (General) and the Leveler (Close) sit on
   either side of that line.
6. **General:** everything else.

The land, amphibious, hover, and land titan templates have rows only for the squads
that the units Queller builds need. Suicide units go to the boom templates (only
silver and gold build them), and `Deconstruction` bots to the swarm raid templates. No
hover unit of the base game or Legion needs `Close` or `Defense`, so the hover templates
have no such row, except Uber's `Close` row for the Exiles Crocodile. A unit that Queller does not build, such as the Ward, can match a row
that these rules would not give it. The land rows and pool counts that name no chassis
type (`Bot`, `Tank`, `Hover`, or `Amphibious`) leave out `NoBuild`, apart from the land
titan counts. They do not take a unit that an army gets without building it, such as
the Bug Faction's Assault Ripper. A ratio or count test that measures the land army,
where its expression would take in a commander, leaves out `NoBuild` too, so it counts
neither the commanders nor the Assault Ripper: neither ever joins a platoon.

The land, amphibious, and hover attack pool counts and the general land scout counts
and rows subtract `AirDefense` and `OrbitalDefense`, as the base game's do. The Tank
Scout count and row subtract them too, though the base game's (`Tank & Scout`) do not:
Queller's take any tank, and an anti-orbital tank such as the Exiles Shah is not one
to send out alone (ruled on #411). The land and amphibious attack templates take those
units in their `Defense` squad, so they do not count towards a platoon's size. The
hover templates have no `Defense` row, so such a hover unit would join `General` there
and count, though no supported faction has one.

A unit-type expression cannot read a spec's `brake`, turn rate, weapons, or death
explosion, so where rules 2, 4, and 5 split units that share their types, the rows
use the unit types and faction tags that pick out the same units:

- The `Fast` row leaves out `Heavy` bots other than the base game's (the Spark passes
  rule 4) and Legion's advanced bots (the Enforcer fails it, and goes to `General`).
- In Uber, the base game's advanced tanks are the ones that go to `Close` by rule 5
  (the Leveler; `Heavy` tanks have a row of their own), and every other advanced tank
  goes to `General`.
- In `Land_Titan_Attack_Queller`, the titans of Legion, the Exiles and the Bug Faction
  have rows of their own (`Custom1`, `Custom6`, `Custom2`), and the other rows are
  written for the base game's titans.
- The rows that pick out an Exiles or a Bug Faction unit (`Custom6`, `Custom2`) are
  listed in [Faction mods](factions.md), under each faction's "Platoon squads".

When a faction adds a unit, or changes one, work out its squad from these rules and check
which row takes it. If a unit lacks the unit type of its role, such as an artillery unit
without `Artillery`, ask its faction for the type rather than writing a row for that one
unit.

### Which land units wait for a land route

`CanDeployLandFromBase` is true when land units can drive from the base to the enemy
([engine vocabulary](engine-vocabulary.md#bases)). The bot and vehicle factory entries
at priority 97 and 199, which build the army, use it by how the unit moves: the
`navigation.type` of its spec, not its unit types. Fabber entries are outside this rule,
with these exceptions. A hover or amphibious fabber does not test it, at any priority: the
Exiles Hover Fabricator and Advanced Hover Fabricator. The Bug Faction's research entries
follow the rule by how the researched unit moves: see
[Faction mods](factions.md#research).
No validator checks it, so keep it by hand when you copy an entry from its MLA twin.

- A unit that moves only on land needs `CanDeployLandFromBase` true in each group that
  builds it to fight on its own planet. A group for a planet held alone, for another
  planet (`OtherPlanetCanReceiveLandUnitAssistance`), or for a base under threat
  (`BaseThreatRatio`, or `BaseThreatened` true) does not: the unit fights at home or
  goes through a teleporter.
- A hover or amphibious unit does not test it, because it can cross water. The Exiles
  Lice and Meerkat move as amphibious units without the `Amphibious` unit type, and
  follow this rule. So does the hover Legion Corsair, although its MLA twin, the
  Grenadier, tests it.
- Uber's "Intel/Minesweeper" entries (priority 98, and 99 for Legion) follow the same
  rule in the group that clears mines: the Meerkat and Investigator do not test it, and
  the land-only Skitter and Runner do. The Lice has no such group, because it gives no
  mine vision: see [Faction mods](factions.md), under Exiles' "Counts of an entry's own
  unit".
- The exceptions test it on purpose:
  - A hover or amphibious unit built two ways, as the Drifter is in Uber: "Drifter - Not
    Hover" builds one at a time while land units can reach the enemy and an enemy
    army's `AntiSurface` threat is above 2800, and "Drifter - Hover" builds them without
    a limit when land units cannot reach the enemy. The Exiles Crocodile has the same
    pair, and so does the amphibious Legion Stoke.
  - A group that tests it false, to build the unit where land units cannot reach the
    enemy: the Legion Stoke in Silver, Gold, and Platinum. The Drifter needs no such
    test there: at priority 96 it builds only when no 97 entry passes, which on MLA is
    mostly where land units cannot reach the enemy. The Stoke stays at 97, because the
    Corsair shares its factory at 97 and passes there too (in Platinum, once the enemy
    army's `AntiSurface` threat reaches 840), so a Stoke at 96 would not be built.
    Platinum also builds the Stoke before it has seen an enemy tank, in a second group
    that does not test it.

---

## 9. Validation

Five checks, run together by `npm run validate`; `npm test` runs the four that read the
AI data again. They exist because none of this data is typed: `to_build`, `builders`,
template names and `test_type` are plain strings the engine looks up at load and
silently drops when they miss. A rename applied to one file and not another produces no
error and no visible symptom beyond a build never firing. A `test_type` that differs
only in case is not a miss - the engine matches it - but the validator rejects it, so
that each name has one spelling.

| Check                   | Catches                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `validate:schema`       | shapes, unknown keys, bad enum values, duplicate JSON keys, `priority: 0`, what each build condition reads, a unit-type expression with a [mistake](ai-engine.md#mistakes-in-an-expression) other than an unknown name, a placement rule whose `unit_type_string` is empty, missing, or not a string, a unit-map key in two map files, and a build entry name used in two faction folders                                                                                                                                                                                                                                                                              |
| `validate:refs`         | unresolvable `to_build` / `builders` / condition targets, a `CanFindPlaceToBuild` or `CanAffordPotentialDrain` that names another unit than its entry builds, undeclared tags, unit-map drift                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `validate:conditions`   | condition groups that cannot affect the outcome                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `validate:docs`         | a generated document gone stale, a broken cross-reference                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `validate:base-install` | unresolvable `spec_id`s, unknown unit types, a `CanFindPlaceToBuild` that names a unit needing a map feature, a fabber build that waits for a threatened base with no builder that can be a Commander, a `UnitCount` or `UnitCountOnPlanet` test for none of a type whose `boolean` does not match whether it counts the unit its entry builds (true only if it does, or for a Bug Faction research token test, by ruling), in each game the entry runs in; warns on shadow-coverage gaps, on a zero count that a game with a faction mod and one without judge differently, and on a placement rule that matches no unit in a game its entry runs in (needs the game) |

A July 2026 sweep found seven such slips, six of them breaks, all years old and all still present in the
base game's snapshot. That sweep is now these checks. `CLAUDE.md` has the detail.

None of it evaluates whether a condition is _sensible_. A threshold set too high is
still only findable with `--ai-log` and play testing.
