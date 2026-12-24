"use strict";

// Plays matches between two AIs on the game's own server, with no client, and prints who
// won each one.
//
//     npm run match -- <AI> <AI> --map <name> [options]
//
// Run it without arguments for the options. docs/testing.md, "Matches between two AIs",
// has the recipe and what to watch for.
//
// The server reads its scripts from a folder that the command line names, so each run
// copies the install's `server-script/` to a temp folder and adds ai_match.js there. The
// copy is PA Inc's and is deleted at the end; none of it belongs in this repo.

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { REPO_ROOT, toPosix, walk } = require("./lib/ai-data.js");
const { findBaseInstall } = require("./lib/base-install.js");
const {
  USAGE,
  checkAiFiles,
  describeGame,
  findPersonality,
  findSystem,
  matchConfig,
  mountedFiles,
  parseCommandLine,
  parseLogLine,
  schedule,
  summary,
  winner,
} = require("./lib/match.js");
const { loadPersonalities } = require("./lib/personalities.js");
const { entryNames } = require("./lib/zip.js");
const { zip } = require("./lib/zip-writer.js");

// A server that logs nothing for this long has stopped.
const STALL_MS = 10 * 60 * 1000;

const running = new Set();

// Node does not end through its exit event on Ctrl+C or a stop signal.
function cleanUpOnExit(folder) {
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () =>
      process.exit(128 + os.constants.signals[signal])
    );
  }
  process.on("exit", () => {
    for (const server of running) {
      server.kill();
    }
    fs.rmSync(folder, { recursive: true, force: true });
  });
}

function findServer(mediaPath) {
  const server = path.join(path.dirname(mediaPath), "bin_x64", "server.exe");
  if (!fs.existsSync(server)) {
    throw new Error(`No server at ${server}. This tool runs on Windows only.`);
  }
  return server;
}

function copyServerScripts(mediaPath, folder) {
  const copy = path.join(folder, "server-script");
  fs.cpSync(path.join(mediaPath, "server-script"), copy, { recursive: true });
  fs.copyFileSync(
    path.join(__dirname, "server-script", "ai_match.js"),
    path.join(copy, "states", "ai_match.js")
  );
  return copy;
}

// The zip that mounts a mod. Only a folder's `pa/` goes in: a checkout holds far more.
function modZip(mod, folder, index) {
  if (fs.statSync(mod).isFile()) {
    return path.resolve(mod);
  }
  const files = walk(path.join(mod, "pa")).map((file) => [
    toPosix(path.relative(mod, file)),
    fs.readFileSync(file),
  ]);
  const target = path.join(folder, `mod${index}.zip`);
  fs.writeFileSync(target, zip(files));
  return target;
}

// One server's run: its samples, and its result or what went wrong. The server writes the
// log to `--output-dir` itself.
function runServer(command, args) {
  return new Promise((resolve, reject) => {
    const server = spawn(command, args, {
      cwd: path.dirname(command),
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    });
    running.add(server);
    const seen = { samples: [], result: null, fault: null };
    const watchdog = setTimeout(() => {
      seen.fault = "the server stopped logging";
      server.kill();
    }, STALL_MS);
    readline.createInterface({ input: server.stdout }).on("line", (line) => {
      watchdog.refresh();
      if (line.includes("Failed mounting zip file")) {
        seen.fault = line.slice(line.indexOf("Failed"));
        server.kill();
      }
      const found = parseLogLine(line);
      if (found?.kind === "sample") {
        seen.samples.push(found.value);
      } else if (found) {
        seen[found.kind] = found.value;
      }
    });
    server.on("error", reject);
    server.on("close", (code) => {
      clearTimeout(watchdog);
      running.delete(server);
      seen.fault ??= `the server exited with code ${code}`;
      resolve(seen);
    });
  });
}

async function play(game, setup) {
  const { options, personalities, systems, mods, scripts, server, out } = setup;
  const folder = path.join(out, game.id);
  const downloads = path.join(folder, "download");
  fs.mkdirSync(downloads, { recursive: true });
  const config = matchConfig(
    findSystem(game.map, systems),
    game.seats.map((index) => personalities[index]),
    options
  );
  fs.writeFileSync(path.join(downloads, "match.json"), JSON.stringify(config));
  const mounts = mods.map((mod, index) => {
    fs.copyFileSync(mod, path.join(downloads, `mod${index}.zip`));
    return [`/download/mod${index}.zip`, "/"];
  });
  const args = [
    ["--headless", "--state", "ai_match"],
    ["--port", String(game.port), "--disable-upnp", "--disable-replays"],
    ["--scripturl", toPosix(scripts) + "/"],
    ["--output-dir", folder, "--userdatadir", folder],
    ["--download-dir", downloads + path.sep],
    ["--mount-zips", JSON.stringify(mounts)],
    ["--max-threads", "4", "--mt-enabled"],
    ["--ai-log", "--squelch-messages"],
    options.debug ? ["--ai-debug"] : [],
  ].flat();
  const seen = await runServer(server, args);
  fs.rmSync(downloads, { recursive: true, force: true });
  fs.writeFileSync(
    path.join(folder, "samples.json"),
    JSON.stringify(seen.samples)
  );
  return {
    ...game,
    outcome: winner(seen.result, game.seats),
    time: seen.result?.time ?? null,
    fault: seen.result ? null : seen.fault,
  };
}

async function playAll(games, setup) {
  const { options, out } = setup;
  const waiting = [...games];
  const results = [];
  const lane = async () => {
    while (waiting.length > 0) {
      const result = await play(waiting.shift(), setup);
      results.push(result);
      fs.writeFileSync(
        path.join(out, "results.json"),
        JSON.stringify({ ais: options.ais, results }, null, 2)
      );
      console.log(
        `${results.length}/${games.length} ${result.id} ` +
          describeGame(result, options.ais)
      );
    }
  };
  await Promise.all(Array.from({ length: options.jobs }, lane));
  return results;
}

async function main(args) {
  const options = parseCommandLine(args);
  const found = findBaseInstall();
  if (!found) {
    throw new Error(
      "No PA install found. Set PA_MEDIA_PATH to its media folder."
    );
  }
  // The server runs in its own folder, where a relative path would not be found.
  const mediaPath = path.resolve(found);
  const server = findServer(mediaPath);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-match-"));
  cleanUpOnExit(temp);
  const available = loadPersonalities(mediaPath, temp);
  const systems = JSON.parse(
    fs.readFileSync(
      path.join(mediaPath, "ui/main/shared/default_systems.json"),
      "utf8"
    )
  );
  options.maps.forEach((map) => findSystem(map, systems));
  const personalities = options.ais.map((ai) => findPersonality(ai, available));
  const named = [REPO_ROOT, ...options.mods];
  const mods = named.map((mod, index) => modZip(mod, temp, index));
  const files = mods.flatMap((file, index) =>
    mountedFiles(named[index], entryNames(file))
  );
  personalities.forEach((personality) =>
    checkAiFiles(personality, files, mediaPath)
  );
  const setup = {
    options,
    server,
    systems,
    personalities,
    mods,
    scripts: copyServerScripts(mediaPath, temp),
    out: path.resolve(
      options.out ?? fs.mkdtempSync(path.join(os.tmpdir(), "queller-games-"))
    ),
  };
  console.log(`Logs and results: ${setup.out}`);
  const results = await playAll(schedule(options), setup);
  console.log(summary(results, options.ais));
  if (results.some((result) => result.outcome === "none")) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  if (process.argv.length === 2) {
    console.log(USAGE);
  } else {
    main(process.argv.slice(2)).catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}

module.exports = { main };
