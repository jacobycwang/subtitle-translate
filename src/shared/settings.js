(function initSettings(globalScope) {
  "use strict";

  const DEFAULT_SETTINGS = Object.freeze({
    enabled: true,
    sourceLanguage: "ja",
    targetLanguage: "zh-TW",
    model: "gemini-3.6-flash",
    showSecondary: true,
    fontScale: 1,
    apiKey: "",
  });

  function mergeSettings(value = {}) {
    const settings = { ...DEFAULT_SETTINGS, ...value };
    settings.enabled = Boolean(settings.enabled);
    settings.showSecondary = Boolean(settings.showSecondary);
    settings.fontScale = Math.min(1.5, Math.max(0.75, Number(settings.fontScale) || 1));
    if (!new Set(["gemini-3.6-flash", "gemini-3.1-pro-preview"]).has(settings.model)) {
      settings.model = DEFAULT_SETTINGS.model;
    }
    return settings;
  }

  const api = { DEFAULT_SETTINGS, mergeSettings };
  globalScope.SubtitleSettings = api;
  if (typeof module !== "undefined") module.exports = api;
})(typeof globalThis === "undefined" ? self : globalThis);

