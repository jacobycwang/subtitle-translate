const test = require("node:test");
const assert = require("node:assert/strict");
const { DEFAULT_SETTINGS, mergeSettings } = require("../src/shared/settings.js");

test("defaults to Japanese, Traditional Chinese, dual subtitles, and Gemini 3.7 Flash", () => {
  assert.deepEqual(
    {
      source: DEFAULT_SETTINGS.sourceLanguage,
      target: DEFAULT_SETTINGS.targetLanguage,
      secondary: DEFAULT_SETTINGS.showSecondary,
      model: DEFAULT_SETTINGS.model,
    },
    { source: "ja", target: "zh-TW", secondary: true, model: "gemini-3.7-flash" },
  );
});

test("mergeSettings bounds font size and rejects unsupported models", () => {
  assert.equal(mergeSettings({ fontScale: 3.7 }).fontScale, 1.5);
  assert.equal(mergeSettings({ fontScale: 0.2 }).fontScale, 0.75);
  assert.equal(mergeSettings({ model: "gemini-invented" }).model, "gemini-3.7-flash");
});


test("mergeSettings bounds the vertical subtitle offset", () => {
  assert.equal(DEFAULT_SETTINGS.bottomOffset, 13);
  assert.equal(mergeSettings({ bottomOffset: 47 }).bottomOffset, 40);
  assert.equal(mergeSettings({ bottomOffset: 0.5 }).bottomOffset, 2);
  assert.equal(mergeSettings({ bottomOffset: 26 }).bottomOffset, 26);
  assert.equal(mergeSettings({ bottomOffset: "nope" }).bottomOffset, 13);
});

test("mergeSettings keeps only supported translation engines", () => {
  assert.equal(DEFAULT_SETTINGS.engine, "gemini");
  assert.equal(mergeSettings({ engine: "google" }).engine, "google");
  assert.equal(mergeSettings({ engine: "deepl" }).engine, "gemini");
});
