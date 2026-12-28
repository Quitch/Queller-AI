"use strict";

// The PA build the engine vocabulary snapshot records: where it is read from, and how
// docs/engine-vocabulary.md states it.

const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { REPO_ROOT } = require("../scripts/lib/ai-data.js");
const { readBuild } = require("../scripts/lib/base-install.js");
const {
  renderMarkdown,
  sourceLine,
} = require("../scripts/lib/vocabulary-reference.js");
const {
  LABS_ONLY,
  NOT_IN_REFERENCE,
  TEST_TYPE_REFERENCE,
} = require("../scripts/lib/condition-reference.js");
const {
  generatedFrom,
  vocabulary,
} = require("../scripts/lib/engine-vocabulary.json");

function withInstall(buildText, check) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "queller-build-"));
  try {
    const media = path.join(tmp, "media");
    fs.mkdirSync(media);
    if (buildText !== null) {
      fs.writeFileSync(path.join(tmp, "build.txt"), buildText);
    }
    check(media);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

describe("readBuild", () => {
  it("reads build.txt beside the media folder", () => {
    withInstall("124743", (media) => {
      assert.equal(readBuild(media), "124743");
    });
  });

  it("drops surrounding whitespace", () => {
    withInstall("124743\r\n", (media) => {
      assert.equal(readBuild(media), "124743");
    });
  });

  it("is null when the install has no build.txt", () => {
    withInstall(null, (media) => {
      assert.equal(readBuild(media), null);
    });
  });

  it("is null when build.txt is blank", () => {
    withInstall(" \n", (media) => {
      assert.equal(readBuild(media), null);
    });
  });
});

describe("sourceLine", () => {
  it("names the build", () => {
    assert.equal(
      sourceLine({ server: "server.exe", build: "124743", strings: 67421 }),
      "Extracted from `server.exe` of PA build 124743 (67,421 strings scanned)."
    );
  });

  it("says so when the build is null", () => {
    assert.equal(
      sourceLine({ server: "server.exe", build: null, strings: 67421 }),
      "Extracted from `server.exe` (67,421 strings scanned; the PA build was not recorded)."
    );
  });

  it("reads a snapshot written before the build was recorded", () => {
    assert.equal(
      sourceLine({ server: "server.exe", strings: 67062 }),
      "Extracted from `server.exe` (67,062 strings scanned; the PA build was not recorded)."
    );
  });
});

describe("the committed snapshot", () => {
  const snapshot = JSON.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, "scripts", "lib", "engine-vocabulary.json"),
      "utf8"
    )
  );

  it("has a build key, so a refresh that could not read one is visible", () => {
    assert.ok(Object.hasOwn(snapshot.generatedFrom, "build"));
  });

  it("matches the line docs/engine-vocabulary.md carries", () => {
    const markdown = fs.readFileSync(
      path.join(REPO_ROOT, "docs", "engine-vocabulary.md"),
      "utf8"
    );
    assert.ok(markdown.includes(sourceLine(snapshot.generatedFrom)));
  });
});

// The reference is transcribed by hand and cannot be regenerated, so the whitelist is
// what keeps it honest: a test the engine gains or loses must be put on one list or the
// other, not left to render as a silent dash.
describe("the build-condition reference", () => {
  const whitelisted = vocabulary.test_type.values;
  const conditionKeys = new Set(vocabulary.condition_key.values);

  it("covers every whitelisted test, or names it as missing", () => {
    const uncovered = whitelisted.filter(
      (name) => !TEST_TYPE_REFERENCE[name] && !NOT_IN_REFERENCE.includes(name)
    );
    assert.deepEqual(uncovered, []);
  });

  // NOT_IN_REFERENCE is not checked here: builds before 124743 do not have those tests,
  // so whether the whitelist holds them depends on the install the vocabulary was last
  // extracted from.
  it("describes no test the engine does not have", () => {
    const unknown = Object.keys(TEST_TYPE_REFERENCE).filter(
      (name) => !whitelisted.includes(name)
    );
    assert.deepEqual(unknown, []);
  });

  it("does not both describe a test and name it as missing", () => {
    assert.deepEqual(
      NOT_IN_REFERENCE.filter((name) => TEST_TYPE_REFERENCE[name]),
      []
    );
  });

  it("prints what a game showed of a test that it does not describe", () => {
    const rows = renderMarkdown({
      vocabulary,
      baseCounts: Object.fromEntries(
        Object.keys(vocabulary).map((key) => [key, {}])
      ),
      generatedFrom,
    }).split("\n");
    for (const name of NOT_IN_REFERENCE) {
      if (whitelisted.includes(name)) {
        const row = rows.find((line) => line.startsWith("| `" + name + "`"));
        assert.ok(row, `${name} has no row`);
        assert.ok(LABS_ONLY[name].tested, `${name} has no tested note`);
        assert.ok(row.includes("**Tested:** " + LABS_ONLY[name].tested));
      }
    }
  });

  it("uses only condition keys and known kinds", () => {
    for (const [name, entry] of Object.entries(TEST_TYPE_REFERENCE)) {
      for (const key of entry.reads) {
        assert.ok(conditionKeys.has(key), `${name} reads unknown key ${key}`);
      }
      assert.ok(!entry.reads.includes("boolean"), `${name} lists boolean`);
      for (const key of entry.separators) {
        assert.ok(conditionKeys.has(key), `${name} separator ${key}`);
        assert.ok(!entry.reads.includes(key), `${name} reads ${key}`);
      }
      assert.ok(
        ["expected", "ignored", "special"].includes(entry.boolean),
        `${name} has boolean kind ${entry.boolean}`
      );
      assert.ok(["tick", "2s"].includes(entry.timing), `${name} timing`);
      assert.ok(["base", "planet"].includes(entry.scope), `${name} scope`);
      if (entry.boolean === "special") {
        assert.match(
          entry.note,
          /`boolean`/,
          `${name} does not explain boolean`
        );
      }
    }
  });
});
