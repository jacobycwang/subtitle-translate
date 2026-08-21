(function initSettings(globalScope) {
  "use strict";

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    sourceLanguage: "ja",
    targetLanguage: "zh-TW",
    engine: "gemini",
    model: "gemini-3.7-flash",
    showSecondary: true,
    fontScale: 1,
    bottomOffset: 13,
    apiKey: "",
  });

  function mergeSettings(value = {}) {
    const settings = { ...DEFAULT_SETTINGS, ...value };
    settings.enabled = Boolean(settings.enabled);
    settings.showSecondary = Boolean(settings.showSecondary);
    settings.fontScale = Math.min(1.5, Math.max(0.75, Number(settings.fontScale) || 1));
    settings.bottomOffset = Math.min(40, Math.max(2, Number(settings.bottomOffset) || DEFAULT_SETTINGS.bottomOffset));
    if (!new Set(["gemini", "google"]).has(settings.engine)) {
      settings.engine = DEFAULT_SETTINGS.engine;
    }
    if (!new Set(["gemini-3.7-flash", "gemini-3.1-pro-preview"]).has(settings.model)) {
      settings.model = DEFAULT_SETTINGS.model;
    }
    return settings;
  }

  const api = { DEFAULT_SETTINGS, mergeSettings };
  globalScope.SubtitleSettings = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof globalThis === "undefined" ? self : globalThis);

