"use strict";

// The parts of scripts/match.js that need no game: reading the command line, building
// the server's config, and reading the results out of its log.

const { parseArgs } = require("node:util");
const { resolveSpecPath } = require("./base-install.js");

const USAGE = `Usage: npm run match -- <AI> <AI> --map <name> [options]

  <AI>             a personality's key, such as qUber or Absurd; add =<ai_path> to play
                   it on another AI tree, such as qUber=pa/ai_before/q_uber
  --map <name>     a stock system; repeat it to play more than one
  --games <n>      games on each map, the two AIs changing seats each time (2)
  --mod <path>     a server mod's folder or zip to mount after this checkout; repeat it
                   for more. The last one mounted wins a file that two of them ship
  --speed <n>      game speed (20)
  --draw <s>       game seconds after which the match is a draw (3600)
  --sample <s>     game seconds between counts of each army's units (60)
  --jobs <n>       games to run at once (1)
  --port <n>       the first game's port; each later game takes the next one (21000)
  --out <folder>   where the logs and results go (a new folder in the temp directory)
  --debug          run the server with --ai-debug`;

// The base game's default Commander.
const COMMANDER = "/pa/units/commanders/imperial_delta/imperial_delta.json";
const COLOURS = [
  [
    [210, 50, 44],
    [51, 151, 197],
  ],
  [
    [182, 54, 182],
    [219, 217, 37],
  ],
];
const RANDOM_OR_IDLE = /(?:^Idle)|Random/;

function positive(name, text, integer) {
  const value = Number(text);
  const usable = integer ? Number.isInteger(value) : Number.isFinite(value);
  if (!usable || value <= 0) {
    throw new Error(
      `--${name} needs a ${integer ? "whole " : ""}number above 0`
    );
  }
  return value;
}

function parseCommandLine(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      map: { type: "string", multiple: true, default: [] },
      games: { type: "string", default: "2" },
      mod: { type: "string", multiple: true, default: [] },
      speed: { type: "string", default: "20" },
      draw: { type: "string", default: "3600" },
      sample: { type: "string", default: "60" },
      jobs: { type: "string", default: "1" },
      port: { type: "string", default: "21000" },
      out: { type: "string" },
      debug: { type: "boolean", default: false },
    },
  });
  if (positionals.length !== 2) {
    throw new Error("Name two AIs.");
  }
  if (values.map.length === 0) {
    throw new Error("Name at least one map with --map.");
  }
  return {
    ais: positionals,
    maps: values.map,
    mods: values.mod,
    out: values.out,
    debug: values.debug,
    games: positive("games", values.games, true),
    jobs: positive("jobs", values.jobs, true),
    port: positive("port", values.port, true),
    speed: positive("speed", values.speed),
    draw: positive("draw", values.draw),
    sample: positive("sample", values.sample),
  };
}

// `qUber`, or `qUber=pa/ai_before/q_uber` for that personality on another tree. The path
// is taken without its leading slash, which Git Bash would turn into a Windows path.
function findPersonality(text, personalities) {
  const [name, aiPath] = text.split("=");
  if (!Object.hasOwn(personalities, name) || RANDOM_OR_IDLE.test(name)) {
    const names = Object.keys(personalities).filter(
      (key) => !RANDOM_OR_IDLE.test(key)
    );
    throw new Error(`No AI is called ${name}. Choose from ${names.join(", ")}`);
  }
  const personality = { ...personalities[name], name };
  if (aiPath !== undefined) {
    personality.ai_path = "/" + aiPath.replace(/^\/|\/$/g, "");
  }
  return personality;
}

// What a mod mounts, as file names. A zip that keeps its files one folder down, as
// GitHub's "Download ZIP" does, mounts without an error and changes nothing in the game.
function mountedFiles(mod, names) {
  if (!names.some((name) => name.startsWith("pa/"))) {
    throw new Error(`${mod} has no pa/ folder at its top level`);
  }
  return names;
}

// An AI whose `ai_path` holds no unit map builds nothing, and the engine does not say why.
// `files` names what the mods mount.
function checkAiFiles(personality, files, mediaPath) {
  const folder = `${personality.ai_path ?? "/pa/ai"}/unit_maps`;
  if (
    !files.some((name) => `/${name}`.startsWith(`${folder}/`)) &&
    !resolveSpecPath(mediaPath, folder)
  ) {
    throw new Error(
      `${personality.name}: no mounted mod has ${folder}, and neither has the game`
    );
  }
}

function findSystem(name, systems) {
  const system = systems.find((candidate) => candidate.name === name);
  if (!system) {
    const names = systems.map((candidate) => candidate.name);
    throw new Error(
      `No map is called ${name}. Choose from ${names.join(", ")}`
    );
  }
  if (system.planets.some((planet) => planet.units?.length > 0)) {
    throw new Error(
      `${name} has units already on it, which would affect the result`
    );
  }
  return system;
}

// Every game to play. `seats` holds the index of the AI in each army.
function schedule({ maps, games, port }) {
  const list = [];
  for (const map of maps) {
    for (let game = 0; game < games; game++) {
      const number = String(list.length + 1).padStart(2, "0");
      list.push({
        map,
        seats: game % 2 === 0 ? [0, 1] : [1, 0],
        port: port + list.length,
        id: `${number}-${map.replace(/\W+/g, "")}`,
      });
    }
  }
  return list;
}

// What a lobby hands to the `landing` state, with `match` for ai_match.js.
function matchConfig(system, personalities, { speed, sample, draw }) {
  const armies = personalities.map((personality, index) => {
    const shared = { personality, landing_policy: "no_restriction" };
    return {
      ...shared,
      slots: [
        {
          ...shared,
          name: `${personality.name}_${index}`,
          commander: COMMANDER,
          client: null,
          army: index,
          slot: 0,
          ai: true,
          creator: false,
        },
      ],
      alliance_group: 0,
      spec_tag: "",
      color: COLOURS[index],
      color_index: index,
      econ_rate: 1,
    };
  });
  return {
    game: {
      system,
      armies: armies.map(() => ({
        slots: ["player"],
        alliance_group: 0,
        spec_tag: "",
      })),
      players: armies.length,
      spectators: 0,
      enable_lan: false,
      public: false,
      password: "",
      friends: [],
      blocked: [],
      vs_ai: false,
      game_options: {
        game_type: "FreeForAll",
        dynamic_alliances: false,
        dynamic_alliance_victory: false,
        eradication_mode: false,
        eradication_mode_sub_commanders: false,
        eradication_mode_factories: false,
        eradication_mode_fabricators: false,
        bounty_mode: false,
        bounty_value: 0.2,
        sandbox: false,
        listen_to_spectators: false,
        land_anywhere: false,
        sudden_death_mode: false,
        shuffle_landing_zones: false,
      },
    },
    armies,
    players: {},
    ranked: false,
    match: { speed, sample, draw },
  };
}

// An `AI_MATCH <kind> <json>` line from ai_match.js, or null for any other line.
function parseLogLine(line) {
  const match = /\bAI_MATCH (\w+) (.*)$/.exec(line);
  return match && { kind: match[1], value: JSON.parse(match[2]) };
}

// The index of the winning AI, "draw", or "none" when the server gave no result.
function winner(result, seats) {
  if (!result) {
    return "none";
  }
  const [first, second] = result.defeated;
  if (first === second) {
    return "draw";
  }
  return seats[first ? 1 : 0];
}

function clock(seconds) {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, "0")}`;
}

function describeGame({ map, seats, outcome, time, fault }, ais) {
  const teams = seats.map((index) => ais[index]).join(" v ");
  const start = `${map}: ${teams}: `;
  if (outcome === "none") {
    return start + `no result (${fault})`;
  }
  return (
    start +
    (outcome === "draw" ? "draw" : `army ${seats.indexOf(outcome)} won`) +
    ` at ${clock(time)}`
  );
}

function summary(results, ais) {
  const count = (outcome) =>
    results.filter((result) => result.outcome === outcome).length;
  return (
    `${ais[0]} ${count(0)}, ${ais[1]} ${count(1)}, ` +
    `draws ${count("draw")}, no result ${count("none")}`
  );
}

module.exports = {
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
};
