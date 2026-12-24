"use strict";

// Writes a zip in memory, for the game server, which mounts mods only as zips.

const zlib = require("node:zlib");

const VERSION = 20;
const UTF8_NAMES = 0x800;
const DEFLATED = 8;
const FIRST_DAY_OF_1980 = 0x21; // The format cannot hold an earlier date.

// The fields that a file's local header and its directory entry share.
function commonFields(name, bytes, packed) {
  const fields = Buffer.alloc(26);
  fields.writeUInt16LE(VERSION, 0);
  fields.writeUInt16LE(UTF8_NAMES, 2);
  fields.writeUInt16LE(DEFLATED, 4);
  fields.writeUInt16LE(FIRST_DAY_OF_1980, 8);
  fields.writeUInt32LE(zlib.crc32(bytes), 10);
  fields.writeUInt32LE(packed.length, 14);
  fields.writeUInt32LE(bytes.length, 18);
  fields.writeUInt16LE(name.length, 22);
  return fields;
}

// `files` is [[name, bytes], ...], each name relative, with forward slashes.
function zip(files) {
  const bodies = [];
  const directory = [];
  let at = 0;
  for (const [fileName, bytes] of files) {
    const name = Buffer.from(fileName, "utf8");
    const packed = zlib.deflateRawSync(bytes, { level: 1 });
    const fields = commonFields(name, bytes, packed);
    const offset = Buffer.alloc(14);
    offset.writeUInt32LE(at, 10);
    const body = [Buffer.from("PK\x03\x04"), fields, name, packed];
    bodies.push(...body);
    directory.push(
      Buffer.from("PK\x01\x02"),
      Buffer.from([VERSION, 0]),
      fields,
      offset,
      name
    );
    at += body.reduce((total, part) => total + part.length, 0);
  }
  const entries = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.write("PK\x05\x06", "latin1");
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(entries.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...bodies, entries, end]);
}

module.exports = { zip };
