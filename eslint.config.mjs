import js from "@eslint/js";
import esX from "eslint-plugin-es-x";
// Holds eslint and eslint-plugin-es-x on 9.x: the plugin calls context.getSourceCode,
// which ESLint 10 removed (es-x 10.x in turn needs ESLint >= 10.6).
import lodash from "eslint-plugin-lodash";
import prettier from "eslint-config-prettier/flat";
import globals from "globals";
import { defineConfig } from "eslint/config";

export default defineConfig([
  {
    files: ["**/*.js"],
    languageOptions: {
      // ES2026 is the newest edition PA's CEF (Chromium 150) runs in full, so later
      // syntax fails to parse even where es-x has no rule for it.
      ecmaVersion: 2026,
      parserOptions: {
        ecmaFeatures: {
          impliedStrict: true,
        },
      },
      globals: {
        ...globals.browser,
        ...globals.jquery,
        ...globals.amd,
        model: "writable",
        _: "readonly",
        loc: "readonly",
      },
      sourceType: "script",
    },
    plugins: { js },
    extends: ["js/recommended"],
    rules: {
      curly: ["error", "all"],
      "no-unused-vars": [
        "error",
        {
          caughtErrors: "none",
        },
      ],
    },
  },
  {
    // Shipped game code runs in PA's CEF (Chromium 150), which has all of ES2026.
    // es-x has no restrict-to-es2026, so this bans what came after it instead.
    files: ["ui/**/*.js"],
    plugins: { "es-x": esX },
    rules: {
      ...esX.configs["flat/no-new-in-esnext"].rules,
      ...esX.configs["flat/no-new-in-esnext-intl-api"].rules,
      // es-x 9.x has no esnext rule for Iterator.prototype.chunks, includes, join
      // and windows, which Chromium 150 lacks. This one reports them.
      "es-x/no-nonstandard-iterator-prototype-properties": "error",
      // Scene scripts run in sloppy mode, where a function declared in a block
      // also replaces the enclosing function's variable of that name. ESLint
      // parses them as strict, so it cannot see that.
      "es-x/no-block-scoped-functions": "error",
    },
  },
  {
    // es-x 9.x still files these ES2026 features under esnext.
    files: ["ui/**/*.js"],
    rules: {
      "es-x/no-array-fromasync": "off",
      "es-x/no-error-iserror": "off",
      "es-x/no-iterator-concat": "off",
      "es-x/no-json-israwjson": "off",
      "es-x/no-json-parse-reviver-context-parameter": "off",
      "es-x/no-json-rawjson": "off",
      "es-x/no-map-prototype-getorinsert": "off",
      "es-x/no-map-prototype-getorinsertcomputed": "off",
      "es-x/no-math-sumprecise": "off",
      "es-x/no-uint8array-frombase64": "off",
      "es-x/no-uint8array-fromhex": "off",
      "es-x/no-uint8array-prototype-setfrombase64": "off",
      "es-x/no-uint8array-prototype-setfromhex": "off",
      "es-x/no-uint8array-prototype-tobase64": "off",
      "es-x/no-uint8array-prototype-tohex": "off",
      "es-x/no-weakmap-prototype-getorinsert": "off",
      "es-x/no-weakmap-prototype-getorinsertcomputed": "off",
      "es-x/no-intl-locale-prototype-firstdayofweek": "off",
      "es-x/no-intl-locale-prototype-getcalendars": "off",
      "es-x/no-intl-locale-prototype-getcollations": "off",
      "es-x/no-intl-locale-prototype-gethourcycles": "off",
      "es-x/no-intl-locale-prototype-getnumberingsystems": "off",
      "es-x/no-intl-locale-prototype-gettextinfo": "off",
      "es-x/no-intl-locale-prototype-gettimezones": "off",
      "es-x/no-intl-locale-prototype-getweekinfo": "off",
    },
  },
  {
    // Scene scripts share one global scope. A top-level let, const or class
    // that another script also declares is a SyntaxError, and that script never runs.
    files: ["ui/**/*.js"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "Program > VariableDeclaration[kind!='var']",
          message:
            "Scene scripts share one global scope: use var, or declare it inside a function.",
        },
        {
          selector: "Program > ClassDeclaration",
          message:
            "Scene scripts share one global scope: declare the class inside a function.",
        },
      ],
    },
  },
  {
    // lodash rules for shipped code only: `_` is a PA runtime global that the
    // Node tooling under scripts/ and test/ does not have.
    files: ["ui/**/*.js"],
    plugins: { lodash },
    extends: ["lodash/v3"],
    rules: {
      // Off: each is a style preference over a native equivalent.
      "lodash/prefer-compact": "off",
      "lodash/prefer-constant": "off",
      "lodash/prefer-filter": "off",
      "lodash/prefer-get": "off",
      "lodash/prefer-includes": "off",
      "lodash/prefer-lodash-chain": "off",
      "lodash/prefer-lodash-method": "off",
      "lodash/prefer-lodash-typecheck": "off",
      "lodash/prefer-map": "off",
      "lodash/prefer-matches": "off",
      "lodash/prefer-noop": "off",
      "lodash/prefer-reject": "off",
      "lodash/prefer-some": "off",
      "lodash/prefer-startswith": "off",
      "lodash/prefer-thru": "off",
      "lodash/prefer-times": "off",
      "lodash/prefer-wrapper-method": "off",
    },
  },
  {
    // Node-side test/CI tooling - not shipped to the game, not bound to its CEF
    // constraint, so these get real Node globals instead of the browser/engine ones above.
    files: ["scripts/**/*.js", "test/**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "commonjs",
      globals: {
        ...globals.node,
      },
    },
  },
  // Prettier config last to disable conflicting rules
  prettier,
]);
