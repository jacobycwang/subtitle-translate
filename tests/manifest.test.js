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
      { js: ["shared/sites.js", "shared/subtitles.js", "content.js"], world: "ISOLATED", runAt: "document_start" },
    ],
  );
  assert.deepEqual(manifest.content_scripts[1].css, ["tokens.css", "content.css"]);
});

test("manifest grants only supported playback and Gemini hosts", () => {
  assert.deepEqual(manifest.host_permissions, [
    "https://www.netflix.com/*",
    "https://*.nflxvideo.net/*",
    "https://cu.tbs.co.jp/*",
    "https://tver.jp/*",
    "https://tracks.streaks.jp/*",
    "https://arib-vtt.streaks.jp/*",
    "https://translate.googleapis.com/*",
    "https://generativelanguage.googleapis.com/*",
  ]);
});

test("manifest injects every supported site", () => {
  const matches = ["https://www.netflix.com/*", "https://cu.tbs.co.jp/*", "https://tver.jp/*"];
  for (const script of manifest.content_scripts) assert.deepEqual(script.matches, matches);
  assert.deepEqual(manifest.web_accessible_resources[0].matches, matches);
});

test("manifest exposes extension and toolbar icons at Chrome sizes", () => {
  const icons = {
    16: "icons/icon-16.png",
    32: "icons/icon-32.png",
    48: "icons/icon-48.png",
    128: "icons/icon-128.png",
  };
  assert.deepEqual(manifest.icons, icons);
  assert.deepEqual(manifest.action.default_icon, icons);
});
