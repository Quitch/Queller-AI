"use strict";

// Prints what each unit is worth on every influence type, from the per-unit lines an
// --ai-debug server log carries.
//
//     node scripts/threat-table.js <server log> [output file]
//
// One row per unit spec: its reach, then its value on each influence type, blank where
// the value is 0. Without an output file the table goes to the terminal. An output file
// that is itself a log with those lines is refused, so a log is never replaced.
//
// Nothing here is committed, by design. The values come from unit specs, so a PA or
// Legion balance patch changes them, and only a running game can produce the log.
// docs/ai-engine.md, "What the influence types score", has the recipe for the log.

const fs = require("node:fs");
const { formatThreatTable, parseThreatLog } = require("./lib/threat-table.js");

// Only a regular file is read: a pipe or a device as the output would be read to its
// end before anything is written.
function holdsUnitLines(file) {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return (
    stat !== undefined &&
    stat.isFile() &&
    parseThreatLog(fs.readFileSync(file, "utf8")).length > 0
  );
}

function main(argv) {
  const [logPath, outputPath] = argv;
  if (!logPath || argv.length > 2) {
    throw new Error(
      "usage: node scripts/threat-table.js <server log> [output file]"
    );
  }
  const units = parseThreatLog(fs.readFileSync(logPath, "utf8"));
  if (units.length === 0) {
    throw new Error(
      logPath +
        " has no per-unit threat lines. It must be the server log of a game " +
        "that had an AI army, from a server started with --ai-debug."
    );
  }
  const table = formatThreatTable(units) + "\n";
  if (outputPath) {
    if (holdsUnitLines(outputPath)) {
      throw new Error(
        outputPath +
          " is a server log with per-unit threat lines. Name another output file."
      );
    }
    fs.writeFileSync(outputPath, table);
    console.log(units.length + " unit specs written to " + outputPath);
  } else {
    process.stdout.write(table);
  }
}

if (require.main === module) {
  // A reader such as `head` closes the pipe before the table ends.
  process.stdout.on("error", (error) => {
    if (error.code !== "EPIPE") {
      throw error;
    }
  });
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { main };
