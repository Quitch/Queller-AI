// A server state that plays one match between two AIs, with no client. scripts/match.js
// puts this file beside the game's own states and writes /download/match.json, which
// holds the config a lobby would hand to the `landing` state, plus `match`, the settings
// read here. Each result goes to the server log as an `AI_MATCH <kind> <json>` line.
//
// This runs in the game server, not in Node: `require` finds the server's own modules.

/* global file, server, sim */

var _ = require("thirdparty/lodash");
var console = require("console");
var content_manager = require("content_manager");
var main = require("main");
var sim_utils = require("sim_utils");
var utils = require("utils");

function say(kind, value) {
  console.log("AI_MATCH " + kind + " " + JSON.stringify(value));
}

// A pause, because the server can exit before the last line reaches the log.
function exitSoon() {
  setTimeout(function () {
    server.exit();
  }, 200);
}

function refuse(fault) {
  say("fault", String(fault));
  exitSoon();
}

function perArmy(read) {
  return _.map(_.range(sim.armies.length), function (index) {
    return read(sim.armies[index]);
  });
}

function unitCounts(army) {
  // `sim.units` holds only the units a script made, which here is the Commanders.
  var living = _.reject(army.unitsOfAnyType(["Mobile", "Structure"]), "dead");
  return _.countBy(living, "spec");
}

function watch(match) {
  var start = null;
  var nextSample = 0;
  var timer = setInterval(function () {
    if (start === null) {
      if (sim.units.length < sim.armies.length) {
        return;
      }
      start = sim.time;
      sim.speed = match.speed;
    }
    var time = sim.time - start;
    if (time >= nextSample) {
      nextSample = (Math.floor(time / match.sample) + 1) * match.sample;
      say("sample", {
        time: Math.round(time),
        units: perArmy(unitCounts),
        stats: perArmy(function (army) {
          return army.stats;
        }),
      });
    }
    var defeated = perArmy(function (army) {
      return !!army.defeated;
    });
    if (_.some(defeated) || time >= match.draw) {
      clearInterval(timer);
      say("result", { time: Math.round(time), defeated: defeated });
      exitSoon();
    }
  }, 500);
}

function start(config) {
  utils.pushCallback(sim.planets, "onReady", function (next) {
    sim.create();
    return next;
  });
  utils.pushCallback(sim, "onReady", function (next) {
    sim.onReady.pop();
    main.setState(main.states.landing, _.omit(config, "match"));
    watch(config.match);
    return next;
  });
  sim.shutdown(false);
  sim.systemName = config.game.system.name;
  sim.planets = config.game.system.planets;
}

exports.url = "coui://ui/main/game/live_game/live_game.html";

exports.enter = function () {
  content_manager.setRequiredContent(["PAExpansion1"]);
  server.maxClients = 0;
  file.load("/download/match.json", function (data) {
    var config = JSON.parse(data);
    // A string is a fault, and a promise means that the checks go on.
    var checked = sim_utils.validateSystemConfig(config.game.system);
    if (_.isString(checked)) {
      refuse(checked);
      return;
    }
    checked.then(function () {
      start(config);
    }, refuse);
  });
};
