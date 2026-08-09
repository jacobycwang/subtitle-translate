const test = require("node:test");
const assert = require("node:assert/strict");
const { DEFAULT_SETTINGS, mergeSettings } = require("../src/shared/settings.js");

test("defaults to Japanese, Traditional Chinese, dual subtitles, and Gemini 3.6 Flash", () => {
  assert.deepEqual(
    {
      source: DEFAULT_SETTINGS.sourceLanguage,
      target: DEFAULT_SETTINGS.targetLanguage,
      secondary: DEFAULT_SETTINGS.showSecondary,
      model: DEFAULT_SETTINGS.model,
    },
    { source: "ja", target: "zh-TW", secondary: true, model: "gemini-3.6-flash" },
  );
});

test("mergeSettings bounds font size and rejects unsupported models", () => {
  assert.equal(mergeSettings({ fontScale: 3.7 }).fontScale, 1.5);
  assert.equal(mergeSettings({ fontScale: 0.2 }).fontScale, 0.75);
  assert.equal(mergeSettings({ model: "gemini-invented" }).model, "gemini-3.6-flash");
});

