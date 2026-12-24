"use strict";

// The AI personalities the lobby offers, as the objects the lobby sends to the server.
// The base game's come from the install's `ai.js`, and Queller's from this checkout's
// `new_game.js`. Both are written for the lobby page, so they run here with stand-ins for
// the few page globals they use.

const fs = require("node:fs");
const path = require("node:path");
const { NEW_GAME_JS } = require("./ai-data.js");

// A copy, because `ai.js` declares its function for the page and exports nothing.
function stockScript(mediaPath, tempFolder) {
  const source = path.join(mediaPath, "ui/main/game/new_game/js/ai.js");
  const copy = path.join(tempFolder, "stock-ai.js");
  fs.writeFileSync(
    copy,
    fs.readFileSync(source, "utf8") + "\nmodule.exports = ai_types;\n"
  );
  return copy;
}

function requireFresh(file) {
  delete require.cache[require.resolve(file)];
  return require(file);
}

function loadPersonalities(mediaPath, tempFolder) {
  const lodash = require(
    path.join(path.resolve(mediaPath), "server-script/thirdparty/lodash.js")
  );
  const page = {
    // The deferred call is the greeting in the lobby chat.
    _: Object.assign(Object.create(lodash), { defer: () => {} }),
    api: { content: { usingTitans: () => true } },
    model: {},
  };
  Object.assign(globalThis, page);
  try {
    const personalities = requireFresh(stockScript(mediaPath, tempFolder))();
    page.model.aiPersonalities = Object.assign(() => personalities, {
      valueHasMutated: () => {},
    });
    requireFresh(NEW_GAME_JS);
    return personalities;
  } finally {
    for (const name of Object.keys(page)) {
      delete globalThis[name];
    }
  }
}

module.exports = { loadPersonalities };
