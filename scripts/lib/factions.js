"use strict";

// The factions whose build data sits side by side in every tier, one folder each under
// `fabber_builds/` and `factory_builds/`. The base game's own faction is `mla`; each
// other one is supplied by a server mod, which is the only place its unit specs exist.
//
// - `maps`: the unit_maps files that hold the faction's keys. A spec_id is looked up in
//   the install of the faction whose map names it.
// - `unitTypes`: the unit types only that mod's specs carry.
// - `mods`: the mod's identifier, searched as a `-dev` folder, a folder and a zip
//   (scripts/lib/base-install.js). `companions` are other mods that ship some of the
//   faction's specs, such as a merged copy of its Commanders.
// - `env`: a variable that names the mod's folder and wins over the search.
// - `ownsMlaBuilders`: the `mla/` builder keys an army of this faction also has. The
//   Exiles orbital launcher builds the MLA orbital fabber, and that fabber builds the
//   MLA orbital factory, so the `mla/` entries those build for are live in an Exiles
//   army too.

// GW-AI-Overhaul builds an MLA army's unit map from these two files alone, so an MLA key
// in any other unit_maps file is missing in Galactic War. Do not add a third.
const BASE_FACTION = {
  name: "MLA",
  folder: "mla",
  maps: ["ai_unit_map.json", "ai_unit_map_x1.json"],
};

const MOD_FACTIONS = [
  {
    name: "Legion Expansion",
    folder: "legion",
    maps: ["legion.json"],
    unitTypes: ["Custom1", "Shield"],
    mods: ["com.pa.legion-expansion-server"],
    companions: [],
    env: "LEGION_SERVER_PATH",
    ownsMlaBuilders: [],
  },
  {
    name: "Exiles",
    folder: "exiles",
    maps: ["exiles.json"],
    unitTypes: ["Custom6", "Custom7"],
    mods: ["com.pa.nik.exiles"],
    companions: ["com.pa.ferretmaster.commander-merge"],
    env: "EXILES_SERVER_PATH",
    ownsMlaBuilders: [
      "OrbitalFabber",
      "OrbitalFactory",
      "AnyMLAOrbitalFactory",
      "AnyAdvancedFactory",
    ],
  },
  {
    name: "Bug Faction",
    folder: "bugs",
    maps: ["bugs.json"],
    unitTypes: ["Custom2"],
    mods: ["com.pa.ferretmaster.bugs"],
    companions: ["com.pa.ferretmaster.commander-merge"],
    env: "BUGS_SERVER_PATH",
    ownsMlaBuilders: [],
  },
];

const FACTIONS = [BASE_FACTION, ...MOD_FACTIONS];

const FACTION_FOLDERS = FACTIONS.map((faction) => faction.folder);

const FACTION_UNIT_TYPES = new Set(
  MOD_FACTIONS.flatMap((faction) => faction.unitTypes)
);

// The faction folder a tier-relative path sits in, or null for a shared folder such as
// `subpersonalities/`.
const factionOf = (file) =>
  String(file)
    .split("/")
    .find((part) => FACTION_FOLDERS.includes(part)) || null;

// The faction whose unit_maps file this is, or undefined for a file no faction lists.
const factionOfMap = (file) => {
  const name = String(file).split("/").at(-1);
  return FACTIONS.find((faction) => faction.maps.includes(name));
};

const byFolder = (folder) =>
  FACTIONS.find((faction) => faction.folder === folder);

module.exports = {
  BASE_FACTION,
  FACTIONS,
  FACTION_FOLDERS,
  FACTION_UNIT_TYPES,
  MOD_FACTIONS,
  byFolder,
  factionOf,
  factionOfMap,
};
