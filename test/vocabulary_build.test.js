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
const { sourceLine } = require("../scripts/lib/vocabulary-reference.js");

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
