"use strict";

// Reads the unit specs out of a mod's zip, as Community Mods keeps it in PA's `download/`
// folder, so the spec checks can read a faction that is installed only as a zip. The
// entries are written to a folder under the OS temp directory, which the path-based
// readers in base-install.js and ai-base-install.js then use unchanged. Only stored and
// deflated entries are read, and only from the central directory, whose sizes are right
// even where a local header's are not.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const UNIT_SPEC = /^pa\/units\/(?:[^/]+\/)*[^/]+\.json$/;
const UNSAFE_PART = /^\.+$|[\\:]/;

function endOfDirectory(data) {
  const last = data.length - 22;
  for (let at = last; at >= Math.max(0, last - 65535); at--) {
    if (data.readUInt32LE(at) === END_OF_DIRECTORY) {
      return at;
    }
  }
  throw new Error("no end of central directory record - not a zip file");
}

function* directoryEntries(data) {
  const end = endOfDirectory(data);
  const count = data.readUInt16LE(end + 10);
  let at = data.readUInt32LE(end + 16);
  for (let index = 0; index < count; index++) {
    if (data.readUInt32LE(at) !== DIRECTORY_ENTRY) {
      throw new Error(`central directory entry ${index} is damaged`);
    }
    const nameLength = data.readUInt16LE(at + 28);
    const skip = nameLength + data.readUInt16LE(at + 30);
    const utf8 = (data.readUInt16LE(at + 8) & 0x800) !== 0;
    yield {
      method: data.readUInt16LE(at + 10),
      size: data.readUInt32LE(at + 20),
      name: data.toString(
        utf8 ? "utf8" : "latin1",
        at + 46,
        at + 46 + nameLength
      ),
      offset: data.readUInt32LE(at + 42),
    };
    at += 46 + skip + data.readUInt16LE(at + 32);
  }
}

function contents(data, entry) {
  const at = entry.offset;
  if (data.readUInt32LE(at) !== LOCAL_HEADER) {
    throw new Error(`${entry.name}: local header is damaged`);
  }
  const start =
    at + 30 + data.readUInt16LE(at + 26) + data.readUInt16LE(at + 28);
  const stored = data.subarray(start, start + entry.size);
  if (entry.method === 0) {
    return stored;
  }
  if (entry.method === 8) {
    return zlib.inflateRawSync(stored);
  }
  throw new Error(`${entry.name}: compression method ${entry.method} not read`);
}

// The name of every file and folder in a zip.
function entryNames(zipPath) {
  try {
    return Array.from(
      directoryEntries(fs.readFileSync(zipPath)),
      (entry) => entry.name
    );
  } catch (error) {
    throw new UnreadableZip(`${zipPath} cannot be read: ${error.message}`);
  }
}

const extracted = new Map(); // zip path -> folder
let ending = false;

// The folders go when the process ends. Node does not end through its exit event on
// Ctrl+C or a stop signal, so those end it that way.
function removeOnExit(folder) {
  if (!ending) {
    ending = true;
    for (const signal of ["SIGINT", "SIGTERM"]) {
      process.once(signal, () =>
        process.exit(128 + os.constants.signals[signal])
      );
    }
  }
  process.on("exit", () => fs.rmSync(folder, { recursive: true, force: true }));
}

// The zip itself cannot be read, is not one, or names a file that cannot be written.
// Any other failure to write the temp folder, such as a full disk, is thrown as it is.
class UnreadableZip extends Error {}

// The errors an entry's name can cause: a name used as both a file and a folder, a
// character or length the system refuses, or a NUL.
const NAME_FAULTS = new Set([
  "EEXIST",
  "EINVAL",
  "EISDIR",
  "ENAMETOOLONG",
  "ENOENT",
  "ENOTDIR",
  "ERR_INVALID_ARG_VALUE",
]);

function writeSpec(folder, parts, bytes) {
  const file = path.join(folder, ...parts);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
  } catch (error) {
    if (!NAME_FAULTS.has(error.code)) {
      throw error;
    }
    throw new UnreadableZip(`${parts.join("/")}: ${error.message}`);
  }
}

// The zip's `pa/units` specs, as [path parts, contents]. A name that is not a plain
// relative path below `pa/units/` is passed over.
function unitSpecs(zipPath) {
  try {
    const data = fs.readFileSync(zipPath);
    const specs = [];
    for (const entry of directoryEntries(data)) {
      const parts = entry.name.split("/");
      if (
        UNIT_SPEC.test(entry.name) &&
        !parts.some((p) => UNSAFE_PART.test(p))
      ) {
        specs.push([parts, contents(data, entry)]);
      }
    }
    return specs;
  } catch (error) {
    throw new UnreadableZip(error.message);
  }
}

// The folder that holds the zip's `pa/units` specs.
function extractUnitSpecs(zipPath) {
  if (extracted.has(zipPath)) {
    return extracted.get(zipPath);
  }
  const specs = unitSpecs(zipPath);
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "queller-zip-"));
  removeOnExit(folder);
  for (const [parts, bytes] of specs) {
    writeSpec(folder, parts, bytes);
  }
  extracted.set(zipPath, folder);
  return folder;
}

module.exports = { UnreadableZip, entryNames, extractUnitSpecs };
