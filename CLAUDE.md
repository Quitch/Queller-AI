# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Queller AI is a **server mod** for Planetary Annihilation: TITANS that replaces the
stock skirmish AI with six difficulty tiers (Casual / Bronze / Silver / Gold /
Platinum / Uber, all displayed with a `Q-` prefix) plus Uber subpersonalities, with
full Legion Expansion support. It is almost entirely **declarative JSON data** —
`pa/ai_queller/**` holds the build orders, platoon templates and unit maps —
plus one small UI script that registers the personalities in the lobby. There is no
build step and no compiled code; the tooling is lint, format, and a set of validators
that resolve the data's cross-references and enum values (see "Validating the AI data").

Queller has been **upstreamed into the base game**: a snapshot of this tree ships in
the install at `media/pa_ex1/ai_queller/`, and the personalities are hard-coded in
`media/ui/main/game/new_game/js/ai.js`. This repo is the live upstream and can ship
ahead of the game, and currently does: the base install's copy is a **frozen
snapshot**, and `develop` has moved on from it. Expect that gap to widen, not close.
It matters because a stock install without this mod runs the old snapshot, bugs and
all: the July 2026 integrity fixes (see "Data integrity") are live only for players
who have the mod installed. See "Relationship to the base install" for how the
shadowing actually works.

The base game install (a `media` folder under Steam's `.../Planetary Annihilation
Titans/`) is not part of this repo and lives at a different path on every
contributor's machine. If it is set up as an additional workspace root it will appear
in the "Additional working directories" list at the start of the session, and its own
`CLAUDE.md` will identify it. Treat it as read-only reference. Never edit anything
there.

**This checkout is the live mod install.** It sits in PA's `server_mods/` directory,
so edits take effect the next time the game loads mods — there is nothing to copy or
package for local testing.

## Commands

```bash
npm ci                        # install pinned tooling (once / after deps change)
npm run verify                # everything CI checks: lint:js + format:check + validate + test
npm run lint:js               # eslint .
npm run format:check          # prettier --check .
npm run format:write          # prettier --write .
npm run validate              # all five validate:* checks below, in sequence
npm run validate:schema       # pa/ai_queller/**: shapes, key whitelists, enum values, duplicate JSON keys, what each condition reads, malformed unit-type expressions, empty placement rules
npm run validate:refs         # cross-references: to_build/builders/condition targets, conditions about another unit than the entry's, tags, unit_map parity
npm run validate:conditions   # build_conditions branches that cannot affect the outcome
npm run validate:docs         # docs/ freshness and cross-references
npm run validate:base-install # spec_ids, unit types, map features, Commander builders, zero-count boolean, placement rules that match no unit, shadow coverage, lobby names - needs the base game, skips without it
npm test                      # node --test (the four AI-data validators, plus unit tests for the scanner, the release edits, the threat table and the match runner)
npm run refresh:vocabulary    # regenerate the engine enum snapshot after a PA patch
npm run refresh:inventory     # regenerate docs/tier-inventory.md after a pa/** change
npm run threat-table -- <log> # per-unit threat values from an --ai-debug server log; nothing is written to the repo
npm run match -- <AI> <AI> --map <name> # play AI against AI on a headless server; needs the base game, nothing is written to the repo
npm run release               # on develop: refresh generated docs, stamp modinfo.json, verify
npm run release:master        # build the next master commit from develop; pushes nothing
```

All of it passes clean on `develop`. Treat any failure as a regression from your own
change. `.github/workflows/ci.yml` runs `npm run verify` on every push to `develop` and
`master` and on every PR, and `release.yml` runs it again at each published release tag.
(`.sonarcloud.properties` was deliberately removed in `bca4f420` and is not coming back;
that is about SonarCloud specifically, not about CI.)

Run a single test by name:
`node --test --test-name-pattern="findDuplicateKeys" test/ai_data.test.js`.

### Validating the AI data

This is the part worth understanding before editing `pa/**`. See "Data integrity" below
for what it is guarding against.

`scripts/validate/*` reads the whole tier tree and checks the things the engine will not
tell you about: every `to_build`, `builders` and unit-map-naming condition resolves
within its own tier; every `CanFindPlaceToBuild` and `CanAffordPotentialDrain` names the
unit that its entry builds; every `test_type`, `task_type`, `squad`, `base_sort`,
`placement_type`, world layer, influence type and comparison operator is one the engine
recognises; every object key is one the engine reads; no JSON object has a duplicate key;
every fabber and factory build entry has a list of builders; every unit-type expression is
well formed, since a mistake in one stops the server from build 124761
(`docs/ai-engine.md`, "Mistakes in an expression"); every placement rule in
`unit_count_rules` has a `unit_type_string` that is not empty, since the engine does not
apply a rule on an empty one; no build entry sits at
`priority` 0 unless `SWITCHED_OFF` in `scripts/validate/ai-schema.js` names it; every
platoon template squad and every `UnitPoolCount` or `UnitPoolRatio` in a platoon build
requires `Mobile`, unless it selects `Structure` and no platoon build other than an
`Artillery`, `Nuke` or `UnitCannon` one uses it, which includes a template that no build
forms (issue #268); every `HasPersonalityTag` string is declared in `new_game.js`; and the
`unit_maps/` files stay identical across tiers.

It also checks each build entry against the PA dev team's build-condition reference
(`scripts/lib/build-contract.js`, from `scripts/lib/condition-reference.js`): a condition
sets every parameter its test reads and none it does not, a yes/no test sets `boolean`,
and a test is not used in a build list where it cannot work. That reference is a reading
of the engine source, not a test. One exception: the missile entries set an unread
`string0` on `FactoryHasOpenSlot` and `FactorySlotsEmpty`, one value for each faction
and kind of silo, so that two kinds of silo in one base do not share a stored result
(`docs/ai-engine.md`, "How conditions are evaluated").

The validation follows the Steam `labs` build that the install is on, not the Default
Public Branch, so it accepts an engine feature before players have it. `docs/ai-engine.md`,
"Which build a claim describes", says how to find the build that players have.

The energy-spot tests came with build 124743. On an older build such a condition is an
unknown test and never passes, so the condition group that holds it never passes there.
The reference says only that each reads `boolean`, so the contract checks that, and
refuses `CanFindEnergySpotToBuild` in a platoon build, where it has no builder to read
(`LABS_ONLY` in `scripts/lib/condition-reference.js`). From build 124761 a metal or energy
spot test judges the spots with the building that its entry builds, so the same test can
give two entries different answers (`docs/ai-engine.md`, "A base's metal and energy spots").

The validator is **stricter than the engine on purpose**, so that each name has one
spelling for greps, for GW-AI-Overhaul's by-name operations and for diffs between tiers.
The header of `scripts/validate/ai-schema.js` lists where. The one to remember: the
engine matches `test_type` and the other names without regard to case, and the validator
does not.

`priority: 0` means the build is never selected — GW-AI-Overhaul's
`gwaio_upgrade_singlelaserdefensetower.js` uses exactly that to switch a Queller entry
off at runtime. In a shipped file it is dead data: either the number is wrong or the
entry should go. `Walker Foundry - Fabbers` sat at 0 in Gold and Platinum until
`f5a55850`, and the base install's frozen snapshot still ships it that way, so a stock
install is running that dead build today. An entry kept at 0 on purpose goes in
`SWITCHED_OFF`, with its reason.

The enum whitelists are not hand-written. `scripts/lib/engine-vocabulary.json` is
extracted from `bin_x64/server.exe` by `npm run refresh:vocabulary`, which walks the
engine's own enum string tables, then unions in whatever the base game's `pa/ai` data
uses — needed because the linker de-duplicates strings, so an enum member spelled the
same as a member of another enum has no separate copy to find. `task_type: "Nuke"`,
`task_type: "Artillery"` and squad `"Artillery"` are all missing from their tables for
that reason and are all valid. The generated file records which values came from where,
and the PA build it was read from. A few values come from neither source and are listed,
each with its reason, under `DOCUMENTED` in the generator; `base_sort` and
`placement_type` share one string run in the binary and are split by a table there,
which the refresh checks against the run and the base game's data.
Re-run it after a PA patch; the extraction asserts its own anchors and fails loudly
rather than emitting a truncated whitelist. It also fails when a table holds a string
that is not a name, until `RUNS` lists that string as `noise`. A string that is a name,
such as a function name, passes. So the refresh lists, by category, each value from the
binary that it adds to the snapshot on disk or removes from it. Read that list from the
first refresh after a patch: the next refresh compares with this one's output and lists
nothing. The anchors are those of Steam's `labs` builds 124750, 124751, 124754, 124755,
124757, 124758, and 124761.

The same command also writes **`docs/engine-vocabulary.md`** — the human-readable half.
Every whitelist, the JSON keys it governs, how often the base game's own AI data uses
each value, and what the value means where a cited source says so. Read it when you need
to know whether the engine has a condition for something before writing one. It has no
counts for `pa/ai_queller/**`: those change with every data edit, and the document is
only regenerated after a PA patch, so they drifted. Grep the tree for those.

Both generated files are written through Prettier by the generator, so regenerating
never breaks `format:check`. Meanings live in `scripts/lib/vocabulary-reference.js`,
which is curated by hand and follows one rule: a note exists only where a cited source
says it, never inferred from a value's name — a blank means nobody has documented it,
not that the value does nothing. Primary sources are the palobby wiki's AI Build
Conditions and AI Build Specs pages and the PA dev team's build-condition reference of
2026-12-01. The Build Specs page has no per-value prose for task types or squads, which
is why those categories carry structural notes only.

`validate:conditions` reports **warnings**, not errors. Nothing it finds is wrong today —
a duplicated OR-branch changes no behaviour — but it is the fingerprint of an edit
applied to one copy of a branch and not the other, so any it reports are worth reading
rather than clearing.

`validate:base-install` needs a PA install and skips without one, saying so in its
output. Point it somewhere specific with an argument or `$PA_MEDIA_PATH`. A faction
mod's specs are read from the mod: its folder in `server_mods/`, else its zip in
`download/`, or the folder that its variable in `scripts/lib/factions.js` names (such as
`$LEGION_SERVER_PATH`). A checkout outside `server_mods/` finds the mods in Windows'
default PA data folder; on another system it needs the variables. A mod that is not
found is skipped and named in the output, and so is a mod whose zip cannot be read or
holds no unit specs, with a warning that names the zip. A spec that only a mod's map
names and that neither the base install nor the installed mod has is an error. A spec
that a base-game map also names is checked against the base install alone. A path in the
base install's snapshot that this repo no longer ships is a **warning**, not an error:
it is the normal state after a file is removed here, until the base game takes the next
copy of this repo. Read each one; see "Relationship to the base install". A placement
rule whose expression matches no unit in a game its entry runs in is a **warning** too:
the engine does not apply it in that game (`docs/ai-engine.md`, section 7), but a
faction's types match only when that mod is found, so the result depends on the machine.

`validate:docs` regenerates `docs/tier-inventory.md` in memory and fails if the committed
copy differs, then checks that every relative link and heading anchor in `docs/`,
`README.md` and this file resolves. It cannot check `docs/engine-vocabulary.md` for
freshness — that one is generated from `bin_x64/server.exe`, which CI does not have — and
it prints that it skipped rather than passing quietly. Refresh that one after a PA patch.

`npm run refresh:vocabulary` does one more thing besides emitting whitelists: it asserts
the `server.exe` string-layout claims that the documentation cites as evidence but that
produce no whitelist, listed in that script's `ADJACENCY` table. Most are in
`docs/ai-engine.md`; an entry names its document when it is another. If a patch moves
them the refresh fails and names the document and section that have become unsourced.
Add an entry there whenever the docs come to rest on a new layout observation. An entry
with `tracking` is expected to fail when a planned engine change lands; its failure
names the issue that says what to do then.

None of this evaluates whether a condition is _sensible_ — a threshold set too high is
still only findable with `--ai-log` and play testing (see "Diagnostics").

`.prettierrc` is two settings and **both are load-bearing** — do not "simplify" it back
to Prettier's defaults:

- `"trailingComma": "es5"`. The default, `"all"`, emits trailing commas in function
  arguments and parameter lists. That is ES2017 syntax; Chrome 40 cannot parse it (it
  landed in Chrome 58), so formatting
  `ui/mods/com.pa.quitch.qquellerai/new_game.js` under the default would ship a mod that
  fails to load. `eslint` does catch it, but only as a bare
  `Parsing error: Unexpected token )` from the `ecmaVersion: 6` ceiling — which aborts
  the parse and silently disables every other rule in the file, so it is a backstop, not
  a diagnosis.
- `"endOfLine": "auto"`. `.gitattributes` sets `* text=auto` and Git for Windows sets
  `core.autocrlf=true`, so the checkout is CRLF on disk while Prettier's default is
  `"lf"`. Without this setting `--check` flags **over 400 files** — effectively the whole
  repo — purely on line endings, and `--write` rewrites every one of them. That churn
  does not actually change anything Git would commit: the `text=auto` clean filter
  normalises CRLF→LF before comparing, so `git diff` stays empty. It does, however, mark
  every file modified in `git status` until the index is refreshed, and touches 400+
  mtimes. Never "fix" the warning by rewriting the repo's line endings.

`.prettierignore` covers only `node_modules` and `package-lock.json`. Unlike the sibling
GW-AI-Overhaul repo, `pa/**` on `develop` is **not** excluded and the JSON is
pretty-printed (2-space, multi-line), not minified. Keep it that way; the AI data is
hand-edited constantly and readable diffs are the point. `master` is the exception:
`npm run release:master` minifies `pa/**` there and adds the ignore entry for it (see
"Release process").

`ui/**` is `var`-only. `2de79d07` converted the last `const` back to `var` because
Chrome 40's handling is not to spec — it accepts sloppy-mode `const` as a legacy
function-scoped extension, so the scoping you write is not the scoping you get, and
`let` is a hard SyntaxError. `es-x/no-block-scoped-variables` enforces this.

Beyond that, the ES5/Chrome 40 rules in `eslint.config.mjs` are the same exhaustive
whitelist used by GW-AI-Overhaul: `es-x/flat/restrict-to-es5` forbids everything
post-ES5 for `ui/**`, and the block below it switches rules **off** one at a time for
what Chrome 40 genuinely has, each annotated with the Chrome release. That list is the
answer to "may I use X?" — no entry means no. `ecmaVersion` is pinned at 6 as a
parse-time backstop.

The `eslint-plugin-lodash` `v3` rules apply to shipped code only, because `_` is a PA runtime global the Node tooling does not have. Every non-`prefer-*` rule is on. Of the `prefer-*` rules only `prefer-get`, `prefer-includes`, and `prefer-startswith` are kept, since there the lodash method stands in for a post-ES5 feature Chrome 40 lacks; the other fourteen are off as style preferences over ES5 equivalents. ESLint is held at **9.x**: `eslint-plugin-lodash` calls `context.getSourceCode`, which ESLint 10 removed. `eslint-plugin-es-x` is held at 9.x for the same reason (its 10.x needs ESLint >= 10.6).

`test/` runs the AI-data validators and unit-tests the duplicate-key scanner, the
release scripts' text edits and the threat-table parser; there is no harness for `ui/**`, which is why lodash is
**not** an npm dependency (removed in `a35eeefe`): `_` is a PA runtime global, declared
in `eslint.config.mjs`'s `globals` block, and nothing local loads a file that uses it.

### Diagnostics

The validators check the data as written; none of them runs the engine. The engine
says what it could not load, but only if asked. Launch PA (or a dedicated server) with:

| flag         | effect                                                                                                             |
| ------------ | ------------------------------------------------------------------------------------------------------------------ |
| `--ai-log`   | "Enables AI logging." Writes AI diagnostics to the server log, including files the AI tried to load and could not. |
| `--ai-debug` | "Enables AI debugging."                                                                                            |
| `--no-ai`    | "Prevents ticking of AI armies."                                                                                   |

(Descriptions are the engine's own, from `bin_x64/server.exe` and `bin_x64/PA.exe`.)

`--ai-log` is the tool that found the missing `ai_config.json`. Reach for it before
concluding that a build entry "works" because the AI did not visibly break. It names the
files that the AI could not load, and the unit-map keys that lead to no unit, or to more
than one, where one is needed. It says nothing about a `to_build` or `builders` name that
is not in the unit map, so for those `validate:refs` is the check (see "Data integrity").

To watch one condition, set `"debug": true` on it and on its build entry and run with both
`--ai-log` and `--ai-debug`: the server log prints the condition's result at every check.
With `--ai-debug` alone it prints nothing. `docs/ai-engine.md`, "Defaults and switched-off
conditions", has the line formats. Do this in a throwaway copy of the mod:
`validate:schema` rejects a `debug` left `true`.

`--ai-debug` also logs what each unit is worth on every influence type, and
`npm run threat-table` prints those lines as a table. Use it when setting or reviewing a
threat threshold; `docs/ai-engine.md`, "What the influence types score", has the recipe.

`npm run match` plays two AIs against each other with no client, with this checkout's
`pa/` mounted. Use it to compare a tier with its last version, or with `--debug` to run a
probe or get the threat lines. `docs/testing.md`, "Matches between two AIs", has the
recipe and the limits. The server scripts that it copies from the install are PA Inc's:
never commit one.

## Relationship to the base install

This is the single most important thing to understand before touching `pa/**`.
`docs/architecture.md` explains the mechanism; these are the rules that follow from it.

The mod's tree at `pa/ai_queller/...` and the install's at `media/pa_ex1/ai_queller/...`
are **the same runtime path** — `/pa/ai_queller/...` — so shipping a file there shadows
the base game's copy. But PA's VFS **unions directory listings across mounts**, so a
file the mod _deletes_ does not disappear; the base install's copy is still listed and
still loaded.

- Removing a build entry: edit the file, do not delete it.
- Deleting a whole file is not a way to remove behaviour from a stock install; it just
  reverts that file to whatever the base game shipped. `validate:base-install` warns
  about each such path. Before deleting, check that the base copy is harmless: inert,
  or duplicated by another file. If it is not, edit the file instead.
- Adding a _new_ file is safe and behaves as expected.

The personalities are in the same position: the base game already defines
`qCasual` … `qUberTurtle` (gated behind `api.content.usingTitans()`, which is why
`modinfo.json` sets `titansOnly: true`), and `new_game.js` supersedes all of them. Any
field you drop from a personality here reverts to the `Absurd` clone the mod builds
from — **not** to the base game's Queller definition.

## Architecture

`docs/ai-engine.md` covers the engine; `docs/architecture.md` covers this mod's data and
walks two real build entries end to end. What follows is only what bites while editing.

### Repository layout

```text
modinfo.json                    entry point; scenes.new_game -> the one UI script
ui/mods/com.pa.quitch.qquellerai/new_game.js
                                registers the qXxx personalities in the lobby
ui/main/_i18n/locales/<lang>/com.pa.quitch.qquellerai.json
                                the names that the game does not translate
                                (see "Localisation")
pa/ai_queller/q_{casual,bronze,silver,gold,platinum,uber}/
                                one complete AI tree per difficulty
images/                         badges used by README.md, plus the mod icon
docs/                           see "Documentation"
```

The tiers are **independent copies**, not a base plus overrides. A fix that applies to
more than one tier has to be applied to each of them separately, and the tiers have
genuinely diverged: Casual/Bronze/Silver keep a single `fabber_builds/*/defense.json`
and a `land.json`, while Gold/Platinum/Uber split those into
`defense_{air,land,naval,orbital,super}.json` plus `bot.json`/`vehicle.json`.
Only `q_uber` has `subpersonalities/` directories. `docs/tier-inventory.md` has the
presence matrix and every count; do not restate a count here.

### How the engine consumes a tier

`docs/ai-engine.md` explains the load pipeline. The parts that bite when editing this
repo:

`ai_config.json` sits at the root of an AI tree and is read **per `ai_path`, with no
fallback**. A fallback to the base game's `/pa/ai/ai_config.json` was intended but never
implemented, so a tier that omits the file simply runs with no unit cap. Every tier now
ships its own copy (`4fe4946b`), currently `{"unit_cap":3000}` — the same value the base
game uses. Treat this as the model for anything else that lives at the tree root: assume
it does not inherit until proven otherwise.

The `mla/`, `legion/` and `subpersonalities/` subdirectories are a Queller organisational
convention, not an engine concept — the engine scans an `ai_path` recursively and merges
every `.json` it finds. So a new filename **adds**, and a filename matching a base-game
file **replaces**.

`neural_networks/` is the one exception. Queller ships none, and the three attack networks
exist only at the base game's `/pa/ai/neural_networks/`. Per the PA dev team (2026-12-01),
the engine looks for a `neural_networks` folder under the `ai_path` and falls back to that
fixed path when there is none, so Queller runs on the trained stock networks. The fallback
is for the folder, not for each file: a tree that ships the folder with a file missing
gets an untrained network of that kind. Do not add the folder without all three files. See
`docs/ai-engine.md`, "Where the networks load from"; `npm run refresh:vocabulary` asserts
the binary layout that agrees with it. Queller otherwise influences the networks only
through the per-personality `neural_data_mod` scalar. **`1.0` is neutral, not the bottom
of a difficulty ramp** — above it handicaps, below it makes the AI more conservative with
its forces, and every tier from Uber up sits at exactly `1.0`. The lone exception,
qUberFFA's `0.85`, is a deliberate FFA behaviour choice rather than a strength increase.
`docs/ai-engine.md`, "`neural_data_mod`", has what the scalar multiplies, from the source.
"What the stock networks answer", there, computes that with the stock networks it changes
next to nothing. So test a change to it in game before relying on it.

### The unit map is the indirection layer

Nothing in a build list names a `.json` unit spec directly — `to_build` and `builders`
name **unit map keys**, resolved by each tier's `unit_maps/` to a `spec_id` or a
`unit_types` expression. That indirection is what makes the faction split work, and the
maps are identical across tiers (`validate:refs` asserts it).

The consequence to hold on to: `UNITTYPE_Custom58` is the MLA/base-game faction tag and
`UNITTYPE_Custom1` is Legion's, so with Legion absent its `spec_id`s do not resolve, its
`Custom1` aggregates match nothing, and the whole `legion/` half of every tree is inert.
That is why `fabber_builds/legion/` and `fabber_builds/mla/` sit side by side under one
`ai_path` with **no gating condition between them** — do not add one. Legion expressions
also reference a `Shield` unit type only Legion defines; expected, not a typo. Exiles
(`Custom6`) works the same way, with one exception: an Exiles army also builds the MLA
orbital units, so it runs some `mla/` entries. `docs/factions.md` has the rules for
writing a faction's folder.

### Build specs

The item schema is in `docs/ai-engine.md`; the legal values of every enum-valued field
are in `docs/engine-vocabulary.md`, generated from the engine's own tables. Three things
specific to this repo:

- `cross_planet_shared_count` is live and load-bearing here, and absent from every
  published doc.
- `task_type` is documented as a platoon-build field, but Queller also puts it on
  **fabber** build specs — `AreaBuild` on the metal-extractor entries in
  `q_uber/fabber_builds/{mla,legion}/economy.json`.
- In `platoon_builds`, `to_build` names a **platoon template**; in `fabber_builds` and
  `factory_builds` it names a **unit map key**, for `AreaBuild` too. Both namespaces are
  in play on the same field, which is why `validate:refs` accepts a hit in either.

### Build conditions

`build_conditions` is an array of **groups**, and a group is an array of conditions:
groups are OR'd, conditions within a group are AND'd. A build with five groups fires if
any one group is fully satisfied. This is the mechanism behind most of Queller's
"one opening when alone on the planet, another when contested" structure — almost every
entry leads with an `AloneOnPlanet` test in each branch.

Note what is **not** used: none of the `Need*Factory` / `Need*Fabber` conditions appear
anywhere in this repo. Those are driven by the personality's `percent_vehicle` /
`percent_bot` / `percent_air` / `percent_naval` / `percent_orbital` and
`fabber_to_factory_ratio_*` fields, which Queller inherits unchanged from `Absurd` and
then bypasses — it drives factory and fabber mix with explicit `UnitRatioOnPlanet` /
`UnitCountOnPlanet` / `UnitCountPerPlanetRadius` conditions instead. Changing a
`percent_*` on a Queller personality will therefore do almost nothing. `min_basic_fabbers`
and `min_advanced_fabbers` _are_ live, via `MetMinBasicFabberCount` and
`MetMinAdvancedFabberCount`.

Per-value usage counts for the base game's own AI data are in
`docs/engine-vocabulary.md`. For this repo, `docs/tier-inventory.md` counts task types,
squad roles and personality tags per tier; grep `pa/ai_queller` for anything else.

### Platoon templates

`{"platoon_templates": {Name: {"units": [ {unit_types, min_count, max_count | percent, squad} ]}}}`.
`units` is the only key any template uses, and those five are the only keys that the
engine reads in a slot. The wiki also has `target_priorities`, which does nothing here:
the AI never reads it.

Template names are the contract between `platoon_templates/` and `platoon_builds/`;
they are plain strings the engine does not validate, so a rename in one place and not
the other fails silently in game. `validate:refs` reports it (see "Data integrity").

### Personalities and subpersonality tags

`docs/architecture.md` has the mechanism. The traps:

Each personality is `_.assign(_.clone(model.aiPersonalities().Absurd), overrides)`, so
**anything not overridden comes from `Absurd`** — including `percent_*` and
`fabber_to_factory_ratio_*`, which Queller then bypasses entirely (see "Build
conditions"). `personality_tags` is an **array replacement, not a merge**, so Queller
personalities deliberately drop `Absurd`'s `Default` and `PreventsWaste`.

Polarity matters as much as presence: most tags are tested **negatively**, to exclude a
subpersonality from a build rather than to enable one. A tag no personality declares
therefore makes its negative tests unconditionally **true**, not false — which is why
`validate:refs` treats an undeclared tag as an error rather than dead weight. The
per-tag table is generated into `docs/tier-inventory.md`.

`qUberTurtle` declares only `"queller"`; its "turtle" behaviour comes entirely from its
lowered `metal_demand_check` / `energy_demand_check`. The README's list of
subpersonalities is written from the player's point of view and does not map one-to-one
onto tags.

`qRandom` and `qUberRandom` are sentinels with no `ai_path` of their own. The mod does
not resolve them: the stock `model.startGame` calls `assignRandomAI()` once its start
checks pass, and that picks from every personality whose `ai_path` starts with
`/pa/ai_queller/`, so it finds every one registered here. `qRandom` samples all non-Uber
difficulties plus _one_ sampled Uber variant, deliberately, so Uber is not oversampled.

### Localisation

`new_game.js` gives each personality a `!LOC:` name. The game looks it up in one table per
language, which it builds from every file in `ui/main/_i18n/locales/<lang>/`. Its own
`queller.json` there translates most of the names. `com.pa.quitch.qquellerai.json`, which
this mod adds to each folder, holds only the names that the game lacks.

- **Only a server mod can do this.** The same files in a client mod, as a folder or as a
  zip, replace the game's whole folder for that language: on labs 124763 the zh-CN table
  went from 3086 names and texts to the mod's own few, and the rest of the UI fell back to
  English. In a server mod, every one of the game's own stayed, as a folder and as a zip.
- **Never give a file the name of one of the game's**, such as `queller.json`. It replaces
  that whole file, and every text in it shows in English, with no error.
- **Never add a name that the game has.** Which of the two then shows is not defined (on
  labs 124763 it was the game's). Report a wrong translation to the developers.

A new or renamed personality needs its name in every folder, unless the game has it.
`validate:base-install` fails on a name with no translation, on two names that show the
same, and on a file that replaces one of the game's. It warns when the game has added a
name that is here too. The wording:

- **The word** is the one in the game's `ai-personalities.json` for the same `AIP` name
  (`AIP Air`), or in GW-AI-Overhaul's translations if that has none (Platoon), so that all
  the mods use one word.
- **The form** is that of the language's `queller.json`: `Q-우버 …`, `Q-超人（…）`. It has
  three forms in Russian, and these files use `Q-Uber: …`. Russian and Polish adjectives
  are masculine, as its `Q-Casual` is in Russian and its `Q-Gold` in Polish.
- **Two words differ on purpose.** Italian Random is `Aleatorio`, because the game's
  `Q-Casual` is `Q-Casuale`, its word for Random. Spanish Orbital is `Orbital`, as in the
  game's unit names, and not the `de órbita` of `AIP Orbital`.

The game has none of the names in Norwegian, Brazilian Portuguese, Swedish, and Turkish.
This repo's community files for them were removed in `2ea66ac6`. They lack some of today's
names and hold three that no longer exist.

## Documentation

`docs/` holds the reference material, and is `export-ignore`d so none of it ships. Read
the one that matches the question rather than loading all of it:

| File                        | Answers                                                  | Generated |
| --------------------------- | -------------------------------------------------------- | --------- |
| `docs/README.md`            | Which document holds which fact; the confidence markers. | no        |
| `docs/ai-engine.md`         | How PA's AI engine works, independent of this mod.       | no        |
| `docs/architecture.md`      | How this mod is built; two end-to-end worked examples.   | no        |
| `docs/engine-vocabulary.md` | Every legal enum value and its meaning.                  | yes       |
| `docs/factions.md`          | How each faction's folder is written; its unit choices.  | no        |
| `docs/releasing.md`         | How to cut a release; how `master` is built.             | no        |
| `docs/testing.md`           | How to watch a condition in game; AI against AI matches. | no        |
| `docs/tier-inventory.md`    | What is in each tier; **every count**.                   | yes       |

**Counts live only in `docs/tier-inventory.md`.** A number written into this file or any
other hand-written document is a bug: the per-tier table that used to sit in
"Repository layout" had already drifted from the data before anyone noticed, and
`docs/engine-vocabulary.md` was separately found to be recording hundreds of uses of a
`base_sort` value that `f6ce9466` had removed entirely. `npm run validate:docs` now
checks the inventory against the data and checks every cross-reference in `docs/`,
`README.md` and this file still resolves.

`docs/architecture.md` is the fastest way into the data for a new contributor; the two
worked examples trace a real build entry from the lobby pick to the placed unit.

### Documentation sources

Three sources, in decreasing order of currency. Where they disagree, the game files win.

1. <https://planetaryannihilation.com/ai/> — the current official page. Covers the AI
   brain, unit maps, economy manager, the full influence-type table, build lists,
   base sort, build-condition types with their real-time/planet/system scoping, placement
   rules, and start-location evaluation. Items marked `(NEW)` there postdate the wiki.
2. The palobby wiki (`wiki.palobby.com/wiki/Planetary_Annihilation_AI_*`) — archived
   2021-09-05, but still the only place with the full enumerations: build conditions by
   category, platoon task types with their default target priorities, platoon/squad types,
   unit-type strings, unit types, world layers, recon types, tool types. Fetch pages with
   `curl` and strip the HTML; `action=raw` 404s on this wiki.
3. `media/ui/main/game/new_game/js/ai.js` — the stock difficulties: its `paAI` object has
   the values of `Easy` … `Absurd`. Its opening comment block describes most personality
   fields and leaves ten out, and a field that a personality leaves out takes the engine's
   own default, not a value from this file. `docs/ai-engine.md`, "Field schema", has every
   field with its default.

### Documented but absent

Per the working rule that anything documented and unfindable was planned rather than
shipped — checked against both this repo and the whole base install:

- Personality fields `min_base_radius`, `max_base_radius`, `min_intel_point_spacing`,
  `max_intel_point_spacing`, `idle_fabber_processing_limit`, `idle_fabber_build_delay`,
  `idle_fabber_pool_delay` — set nowhere, by anything.
- `starting_location_radius` (wiki) does not exist; the real field is
  `starting_location_evaluation_radius`, set to 400 on `Absurd` and inherited by every
  Queller tier.
- Fabber build spec `include_unsafe_bases` — no occurrences anywhere, and the PA dev
  team confirmed on 2026-12-01 that the engine has no such key. The `debug` flag on
  build conditions used to be listed here and does exist: see "Diagnostics".
- Platoon template `target_priorities` — supported per the wiki, used by neither Queller
  nor the base game's AI data, and not read by the AI in builds 124756 and 124762. A
  weapon's `target_priorities` is another key, and the game does read that one.
- The `ai_config.json` fallback to `/pa/ai/` for an AI tree that does not ship one. It
  was intended but never implemented, so a tier without one just runs uncapped. The
  engine does report it — the missing file shows up in the server log under `--ai-log`
  (see "Diagnostics"), which is how it was found. Fixed here by giving every tier its own
  copy; see "How the engine consumes a tier".

Conversely, `cross_planet_shared_count` is used both here and in the base game's AI data
(the base game's count is in `docs/engine-vocabulary.md`) but appears in no published
documentation.

`percent_land` is not absent either, and the wiki is wrong to call it "no longer used". The
engine splits it 50-50 between vehicles and bots when `percent_vehicle` or `percent_bot` is
missing, and stock Galactic War depends on that. Queller inherits both of those from
`Absurd`, so `percent_land` would do nothing here. See `docs/ai-engine.md`, "The
`percent_*` fields".

The wiki's unit-type list is also incomplete. Base TITANS specs additionally use
`UNITTYPE_Amphibious`, `Interplanetary`, `Radar`, `RadarJammer`, `TacticalDefense`,
`Vehicle` and `WaterHover`, and the `Custom*` range goes at least to `Custom58` rather
than the documented `Custom1`–`Custom4`.

## Data integrity

`to_build`, `builders`, `test_type` and template names are plain strings the engine looks
up at load, so a rename in one file and not another is invisible to `eslint`, to
`prettier`, and to a casual read. A sweep in July 2026 found seven such slips, six of them breaks, all of
them years old and all still present in the base install's snapshot. They are fixed here:

| slip                                                                                                                                         | fixed in               |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- |
| `Boom_Attack_Large` template missing its `_Queller` suffix in all six tiers, while three tiers' builds asked for `Boom_Attack_Large_Queller` | `52f5eefd`             |
| `Swarm_Raid_Small` / `Swarm_Raid_Medium` templates absent                                                                                    | `26623b00`, `d845bb09` |
| `Teleporter_Attack_Alone_Queller` referenced by `q_casual` but never defined                                                                 | `d40cd03d`             |
| `AnyLegionBasicFabber` / `AnyLegionAirFactory` — transpositions of `AnyLegionFabberBasic` / `AnyLegionFactoryAir`                            | `9333c932`, `2a65efd9` |
| `UnitCountonPlanet` (lowercase `o`) in `q_casual/factory_builds/*/orbital.json` - a spelling slip, not a break: see below                    | `c800d3cd`             |
| `q_silver` `Teleporter_Attack_Queller.units` a JSON object where every other template uses an array                                          | `235596f8`             |
| `naval` — a `HasPersonalityTag` no personality declared, left over from a deleted `qUberNaval`                                               | `918d70ba`             |

The current tree resolves cleanly: **0** unresolved `to_build`, **0** unresolved
`builders`, no `test_type` casing typos, every template's `units` an array, and all ten
surviving personality tags declared by some personality.

That sweep is now `npm run validate` (see "Validating the AI data"), so it runs on every
push rather than when someone thinks to do it. All seven rows above are in the class it
catches. One of them was never an engine break: the PA dev team's reference (2026-12-01)
says the engine matches `test_type` without regard to case, so `UnitCountonPlanet` worked.
The validator still rejects it, as a second spelling of a name. Run it after any rename.
`--ai-log` (see "Diagnostics") is no second check of this: it says nothing about a
`to_build` or `builders` name that is not in the unit map. What it adds is the engine's
own view of the rest: the files that did not load, and the keys that lead to no unit, or
to more than one where one is needed.

**Templates defined but never built used to be normal here** and no longer are. Each
tier's `platoon_templates/` was a superset it drew from, heaviest in the lower tiers —
Casual shipped the full `Land_Attack_*` set while its `platoon_builds/land.json` only
ever formed `Land_Attack_Max_Queller`. Every unreferenced template has now been removed,
so the inventory's "Templates defined but never built" table reads zero for all six
tiers. Treat a non-zero entry there as a regression: a build entry deleted without its
template, or a rename applied to one side only. Adding a template is fine — add the
`platoon_builds` entry that forms it in the same change.

One thing that looks like a break and is not: **`q_gold` has a
`Swarm_Raid_Medium_Queller` build but no Small**, unlike Platinum and Uber. Deliberate.
Do not "complete the set".

## Conventions

- Shipped UI code must stay Chrome 40 compatible; the `eslint.config.mjs` whitelist is
  the reference (see "Commands").
- `pa/**` JSON stays pretty-printed and Prettier-formatted on `develop`. Do not minify
  it there, and do not add a `.prettierignore` entry for it. Only
  `npm run release:master` minifies it, and only on `master`.
- Two-space indent throughout, camelCase for JS.
- Changes touch only what the request needs — no drive-by reformatting.
- A behaviour change usually has to be replicated across the tiers it applies to; there
  is no inheritance between them. Say explicitly which tiers a change covers.
- `CHANGELOG.md` is player-facing and hand-written, newest first, `## vX.Y.Z - YYYY-MM-DD`,
  one bullet per behaviour change in plain language ("Uber avoids over-investing in
  anti-orbital defence"). Update it for anything a player would notice.
- Licence is CC BY 4.0; the README asks that derivative work credit Quitch's Queller AI.

## Rulings

Decisions already made. Do not raise them as review findings, and do not reverse them
without new evidence and a new ruling.

- **Never reorder the affordability tests.** `CanAffordBuildDemand` and
  `CanAffordPotentialDrain` keep their place in each condition group, even where a
  cheaper test comes after them. A failed `CanAffordPotentialDrain` sets the AI's metal
  or energy desire flag, and a failed `CanAffordBuildDemand` can (`DesireMetal` in
  `docs/engine-vocabulary.md`). Those flags start economy builds that the tiers depend
  on. Moving the tests later is a balance change, not a tidy-up: in same-game A/B
  comparisons, a reordered Q-Gold set `DesireMetal` less often, had fewer extractors and
  units, and lost every decided game. Ruled on #206 (2026-12-02); PRs #247 and #250 were
  closed unmerged.
- **The `threat` placement rules on the metal extractor entries stay.** The engine never
  applies a `threat` rule to metal extractors (`docs/ai-engine.md`, section 7), so they
  look dead. But GW-AI-Overhaul's Planetary Excavation Commander
  (`ui/main/game/galactic_war/cards/nem_start_planetary.js` in that repo) turns those
  entries into ordinary placed structures gated by `CanFindPlaceToBuild`, which reads the
  entry's `placement_rules`. A `threat` rule does stop an extractor that needs no metal
  spot, which is what the card makes of them. That was tested on 2026-12-28 with a spec
  edited in the same way, not with the card (section 7). Ruled 2026-12-01. The card selects
  the entries by
  `to_build` (`BasicMetalExtractor`, `AdvancedMetalExtractor`). It removes a metal-spot
  test only where the whole test object matches,
  `{ "test_type": "CanFindMetalSpotToBuildBasic", "boolean": true }` (or `...Advanced`),
  and it deletes `task_type` only where it is `AreaBuild`. A change to any of those on an extractor entry
  changes what the card does, so grep the whole GW-AI-Overhaul repo before you make one.
- **Bronze's and Casual's fabber transit waits are wide on purpose.** Their "Move Fabber
  To Planet" entries hold while any `Fabber` (Bronze) or any `Orbital` unit (Casual) is
  in celestial transit, not only the fabbers they send (`Fabber - Orbital`, as Silver
  has). The wider wait slows the lower tiers' expansion to other planets. Ruled on #382
  (2026-12-11), whose fix #388 was reverted by #397.
- **The README names the tiers without the `Q-` prefix**: Casual, Bronze, Silver, Gold,
  Platinum, and Uber, in the ratings table under RECOMMENDED DIFFICULTY too. The prefix
  is added in the lobby only (`ui/mods/com.pa.quitch.qquellerai/new_game.js`), to tell
  the tiers apart from the stock difficulties. **The ratings table has no usage hint, by
  choice.** Do not ask for one. Both ruled on PR #261 (2026-12-03).
- **The Unit Cannon's Ant, Dox and Spark entries stay at priority 50**, under
  `Slammer - Unit Cannon` at 100, in Silver to Uber. They are never built while the Unit
  Cannon can build the Slammer, so they look dead. They are a fallback for an army that
  cannot: one with the Slammer disabled in Community Mods' unit restrictions, or a
  Galactic War army that does not hold it. Do not remove them or raise them.
  `docs/architecture.md`, "The Unit Cannon's fallback entries", has the details.
  Ruled on #332 (2026-12-10).
- **The entries in `docs/architecture.md`, "The advanced factories' fallback entries",
  keep their advanced factory builder and their priority of 97.** They are basic-unit
  entries in the Legion lists of Casual, Bronze, Platinum and Uber and in Platinum's
  Exiles bot list. For the advanced factory, an entry at 198 or 199 passes whenever each
  of them does, so it builds them only when it cannot build the higher units. Like the
  Unit Cannon's entries at 50, they are a fallback, for a game whose unit restrictions
  disable the higher units. Do not remove the advanced builder key or raise the
  priority. #331's move of Gold's Kestrel, Basilisk and Gargoyle to 199 is not a
  precedent for them. Ruled on #401 (2026-12-11).
- **Legion has fewer advanced defences at metal extractors than MLA, by choice.** MLA's
  `Advanced Laser Defense Tower - Mex` (Bronze, Silver, and Uber) and `Catapult - Mex`
  (Bronze and Uber) have no Legion twin. Do not add one. The advanced torpedo launcher is
  the exception: Bronze and Uber Legion have `Tsunami - Mex`. Ruled on #404 (2026-12-11).

## Release process

`docs/releasing.md` has the steps. Work happens on `develop`; `master` is the published
state, and `npm run release:master` builds every `master` commit from `develop`'s tree
with these changes only: `pa/**/*.json` minified, the release identity
`com.pa.quitch.qQuellerAI` / `Queller AI` in `modinfo.json` in place of `develop`'s
`com.pa.quitch.qQuellerAI-dev` / `Queller AI DEV` (so a dev build installs alongside the
published mod), and `pa/**` in `.prettierignore`.

- **Never merge between `develop` and `master` by hand.** `develop` into `master`
  conflicts on every data file `develop` changed. `master` into `develop` brings the
  minified data and the release identity with it.
- A hotfix committed straight to `master` is lost at the next release unless `develop`
  has it too. `release:master` refuses to run until it does. A ported data fix never
  matches by patch, so make data fixes on `develop`.

`.gitattributes` marks the tooling files `export-ignore`, so `git archive` produces a
ZIP containing only what the game needs — `modinfo.json`, `pa/`, `ui/`, `README.md`,
`CHANGELOG.md`, `LICENSE`. Any new dev-only file (config, script, docs) should be added
to that list; anything the game loads at runtime must stay out of it. Note `images/` is
export-ignored while `README.md`, which links the badge PNGs, is not — the badges resolve
on GitHub, not in the ZIP.

## Galactic War integration

Galactic War never selects a `qXxx` personality. GW-AI-Overhaul builds its own
personalities and points them at this repo's build data: `shared/referee_ai_paths.js`
resolves `/pa/ai_queller/` + a tier — `q_uber/` for enemies, `q_silver/` with Smart
Subcommanders, `q_bronze/` otherwise — and `gw_play/referee_ai.js` then rewrites those
build files in memory with tech-card-driven descriptors before handing the result to
the server. Consequences worth knowing before editing:

- **Only `q_uber`, `q_silver` and `q_bronze` are reachable from Galactic War.** Changes
  to the other three tiers are skirmish-only.
- GWO supplies the `queller` tag itself (`faction/personalities.js` sets
  `["Default", "GWAlly", "SlowerExpansion", "queller", "GalacticWar"]`), and for
  Guardian/mirror-mode enemies `gw_play/referee_config_setup.js` adds one subpersonality
  tag derived from the highest `percent_*` — `tank`, `bot`, `orbital` or `air`. Its
  `default:` branch adds nothing and carries the comment "Queller has no naval
  personality tag", which independently corroborates the vestigial `naval` tag noted
  above. GW-only tags (`GWAlly`, `GalacticWar`, `SlowerExpansion`) are live in that
  context, though nothing in this repo tests them.
- GWO's `ops` table (`append`, `prepend`, `replace`, `remove`, `new`, `squad`) matches
  build entries by `name` and by unit map key, so renaming a build entry in those three
  tiers is a cross-repo change.
- **An MLA army's unit map in a GW battle is `q_uber`'s `ai_unit_map.json` and
  `ai_unit_map_x1.json`, and nothing else.** GWO builds it from those two files for
  every Queller army, whatever its tier. With GW Server Mods 1.6.3 or later, the battle
  gets this mod's copies of them in place of GWO's. So an MLA key that Queller adds goes
  in `ai_unit_map.json` (`docs/factions.md`, "The factions"), never in a file of its
  own: `validate:schema` rejects one.
