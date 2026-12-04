"use strict";

// Locating the base game install, and resolving runtime `/pa/...` paths against it.
//
// The install is not part of this repo and sits somewhere different on every machine -
// and on none at all in CI. Everything here is therefore best-effort: callers get null
// when it cannot be found and are expected to skip, not fail. Checks that need it say
// so out loud when they skip, so a green run never quietly means "we did not look".

const fs = require("node:fs");
const path = require("node:path");
const { UnreadableZip, extractUnitSpecs } = require("./zip.js");

const CANDIDATES = [
  process.env.PA_MEDIA_PATH,
  "C:/Program Files (x86)/Steam/steamapps/common/Planetary Annihilation Titans/media",
  "C:/Program Files/Steam/steamapps/common/Planetary Annihilation Titans/media",
  "/Applications/Planetary Annihilation Titans.app/Contents/Resources/media",
  `${process.env.HOME || ""}/.steam/steam/steamapps/common/Planetary Annihilation Titans/media`,
];

function isMedia(candidate) {
  return (
    !!candidate &&
    fs.existsSync(path.join(candidate, "pa")) &&
    fs.existsSync(path.join(candidate, "pa_ex1"))
  );
}

// Explicit argument wins, then $PA_MEDIA_PATH, then the usual install locations.
function findBaseInstall(explicit) {
  for (const candidate of [explicit, ...CANDIDATES]) {
    if (isMedia(candidate)) {
      return candidate;
    }
  }
  return null;
}

// The PA build number, from `build.txt` beside the media folder. Null when the install
// has none, so a caller that needs it decides whether that is fatal.
function readBuild(mediaPath) {
  const file = path.join(path.dirname(mediaPath), "build.txt");
  if (!fs.existsSync(file)) {
    return null;
  }
  return fs.readFileSync(file, "utf8").trim() || null;
}

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) {
    return out;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

// A spec id is written the way the running game addresses it - "/pa/units/...". The
// TITANS expansion is overlaid onto the same namespace, so a `/pa/x` id can be
// satisfied by either `media/pa/x` or `media/pa_ex1/x`, with the expansion winning.
// Returns the on-disk path, or null.
function resolveSpecPath(mediaPath, specId) {
  const relative = String(specId).replace(/^\//, "");
  const candidates = [
    path.join(mediaPath, "pa_ex1", relative.replace(/^pa\//, "")),
    path.join(mediaPath, relative),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

// PA's user data folders, where `server_mods/` and `download/` sit: the one this repo is
// installed in, as `server_mods/Queller-AI`, then Windows' default one, so that a
// checkout elsewhere on Windows finds the same mods. On another system such a checkout
// needs each faction's variable.
function dataFolders() {
  const folders = [path.resolve(__dirname, "..", "..", "..", "..")];
  if (process.env.LOCALAPPDATA) {
    folders.push(
      path.join(
        process.env.LOCALAPPDATA,
        "Uber Entertainment",
        "Planetary Annihilation"
      )
    );
  }
  return [...new Set(folders)];
}

const hasUnits = (folder) =>
  !!folder && fs.existsSync(path.join(folder, "pa", "units"));

const skippedZips = new Set();

// A zip's specs in a temp folder. A zip that cannot be read, such as one still
// downloading, or that holds no unit specs, is passed to `warn` once and read as no
// install.
function readZip(zip, warn) {
  if (skippedZips.has(zip)) {
    return null;
  }
  let folder;
  try {
    folder = extractUnitSpecs(zip);
  } catch (error) {
    if (!(error instanceof UnreadableZip)) {
      throw error;
    }
    skippedZips.add(zip);
    warn(`${zip} cannot be read (${error.message}), so it is skipped`);
    return null;
  }
  if (!hasUnits(folder)) {
    skippedZips.add(zip);
    warn(`${zip} holds no pa/units specs, so it is skipped`);
    return null;
  }
  return folder;
}

// A mod's specs: its `-dev` folder or its folder in `server_mods/`, else the zip that
// Community Mods keeps in `download/`. Null when none exists.
function findMod(identifier, folders, warn) {
  for (const data of folders) {
    for (const name of [`${identifier}-dev`, identifier]) {
      const folder = path.join(data, "server_mods", name);
      if (hasUnits(folder)) {
        return folder;
      }
    }
    const zip = path.join(data, "download", `${identifier}.zip`);
    const folder = fs.existsSync(zip) && readZip(zip, warn);
    if (folder) {
      return folder;
    }
  }
  return null;
}

// A faction mod's install, for the checks that read its unit specs: `{ faction, roots }`,
// where `roots` holds the mod's own folder and then any companion mod found. The
// faction's variable names its folder and wins over the search. Null when the mod
// itself is not found.
function findFactionInstall(faction, folders = dataFolders(), warn = () => {}) {
  const named = process.env[faction.env];
  const own = hasUnits(named)
    ? named
    : faction.mods.map((id) => findMod(id, folders, warn)).find(Boolean);
  if (!own) {
    return null;
  }
  const companions = faction.companions
    .map((id) => findMod(id, folders, warn))
    .filter(Boolean);
  return { faction, roots: [own, ...companions] };
}

module.exports = {
  findBaseInstall,
  findFactionInstall,
  readBuild,
  walk,
  resolveSpecPath,
};
