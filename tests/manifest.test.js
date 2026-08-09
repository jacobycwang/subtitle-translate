const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");

const manifest = JSON.parse(readFileSync(`${__dirname}/../manifest.json`, "utf8"));

test("manifest injects the bridge in MAIN before the isolated content script", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(
    manifest.content_scripts.map(({ js, world, run_at: runAt }) => ({ js, world: world || "ISOLATED", runAt })),
    [
      { js: ["page-bridge.js"], world: "MAIN", runAt: "document_start" },
      { js: ["shared/subtitles.js", "content.js"], world: "ISOLATED", runAt: "document_start" },
    ],
  );
  assert.deepEqual(manifest.content_scripts[1].css, ["tokens.css", "content.css"]);
});

test("manifest grants only Netflix playback and Gemini hosts", () => {
  assert.deepEqual(manifest.host_permissions, [
    "https://www.netflix.com/*",
    "https://*.nflxvideo.net/*",
    "https://generativelanguage.googleapis.com/*",
  ]);
});
