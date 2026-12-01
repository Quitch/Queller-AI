"use strict";

// The per-unit threat lines an --ai-debug server log carries, and the table printed
// from them. A line is the log prefix, then comma-separated fields: the spec path, the
// unit's reach, and a Name:value pair for each influence type.

const LOG_LINE = /^\[[^\]]*\] INFO (\/.*)$/;
const TOKEN = /^\S+$/;
const PAIR = /^([A-Za-z]+):(\S+)$/;

function parseUnitLine(line) {
  const logged = LOG_LINE.exec(line);
  if (!logged) {
    return null;
  }
  const [spec, reach, ...fields] = logged[1].split(", ");
  if (!TOKEN.test(spec) || !TOKEN.test(reach || "") || fields.length === 0) {
    return null;
  }
  const values = [];
  for (const field of fields) {
    const pair = PAIR.exec(field);
    if (!pair) {
      return null;
    }
    values.push({ type: pair[1], value: pair[2] });
  }
  return { spec, reach, values };
}

// One row per spec, in the log's order. A spec the log repeats keeps its last line.
function parseThreatLog(text) {
  const units = new Map();
  for (const line of text.split(/\r?\n/)) {
    const unit = parseUnitLine(line);
    if (unit) {
      units.set(unit.spec, unit);
    }
  }
  return [...units.values()];
}

// Whole numbers and exponents print in full; anything the engine wrote that is not a
// number is kept as written.
function display(value) {
  const number = Number(value);
  return Number.isFinite(number) ? String(number) : value;
}

function formatThreatTable(units) {
  const types = [];
  for (const unit of units) {
    for (const { type } of unit.values) {
      if (!types.includes(type)) {
        types.push(type);
      }
    }
  }
  const rows = units.map((unit) => {
    const byType = new Map(unit.values.map(({ type, value }) => [type, value]));
    const cells = types.map((type) => {
      const value = byType.get(type);
      return value === undefined || Number(value) === 0 ? "" : display(value);
    });
    return [unit.spec, display(unit.reach), ...cells];
  });
  const table = [["Spec", "Reach", ...types], ...rows];
  const widths = table[0].map((_, column) =>
    Math.max(...table.map((row) => row[column].length))
  );
  return table
    .map((row) =>
      row
        .map((cell, column) =>
          column === 0
            ? cell.padEnd(widths[column])
            : cell.padStart(widths[column])
        )
        .join("  ")
        .trimEnd()
    )
    .join("\n");
}

module.exports = { formatThreatTable, parseThreatLog, parseUnitLine };
